// The page Claude is using, shown live. Your clicks and typing are passed to it, so you can watch, or log in by hand.
// The page itself is drawn off screen by the main process (src/main/claudePages.js); what is shown here is a picture of it.
import { useEffect, useRef, useState } from 'react';
import { PAGE_WIDTH, PAGE_HEIGHT } from '../core/browserTools.js';

import { here as api } from './here.js';
const short = (url) => String(url ?? '').replace(/^http:\/\//, '').replace(/^([^/?#]+)\/$/, '$1');
const svg = (d) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
// Keys that are pressed, rather than typed. Anything else with one character is typed.
const PRESSED = { Enter: 'Enter', Backspace: 'Backspace', Tab: 'Tab', Escape: 'Escape', Delete: 'Delete', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown' };
const BUTTONS = ['left', 'middle', 'right'];

// active: this tab is the one showing. info: what the page is doing now. name: what the AI is called here. trailing: the buttons that end the toolbar.
export function ClaudePane({ chatId, active, info, name, trailing }) {
  const box = useRef(null);
  const view = useRef(null);
  const field = useRef(null);
  const last = useRef(0);
  const [frame, setFrame] = useState(null);
  const [fit, setFit] = useState({ width: 0, height: 0 });
  const [typed, setTyped] = useState('');
  const [focused, setFocused] = useState(false);
  const [note, setNote] = useState('');

  // The page is photographed only while this is on screen.
  useEffect(() => {
    if (!active) return undefined;
    const off = api.onClaudeBrowserFrame((id, f) => { if (id === chatId) setFrame(f); });
    api.watchClaudeBrowser(chatId, true);
    return () => { off(); api.watchClaudeBrowser(chatId, false); };
  }, [active, chatId]);
  useEffect(() => { if (!info?.open) setFrame(null); }, [info?.open]);
  useEffect(() => { if (!focused) setTyped(info?.url ?? ''); }, [info?.url, focused]);

  // The page is drawn at one size. It is shown as large as fits, never larger.
  useEffect(() => {
    if (!active || !box.current) return undefined;
    const measure = () => {
      const r = box.current.getBoundingClientRect();
      const scale = Math.min(1, r.width / PAGE_WIDTH, r.height / PAGE_HEIGHT);
      setFit({ width: Math.floor(PAGE_WIDTH * scale), height: Math.floor(PAGE_HEIGHT * scale) });
    };
    const watch = new ResizeObserver(measure);
    watch.observe(box.current);
    measure();
    return () => watch.disconnect();
  }, [active]);

  const open = Boolean(info?.open && (info.url || frame));
  const viewing = open && Boolean(frame); // the picture is on screen, so there is something to click
  const send = (event) => api.inputClaudeBrowser(chatId, event);
  const at = (e) => {
    const r = view.current.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * PAGE_WIDTH, y: ((e.clientY - r.top) / r.height) * PAGE_HEIGHT };
  };
  // A wheel turn must not also scroll Brewhouse, so it is taken before the window sees it.
  useEffect(() => {
    const el = view.current;
    if (!el) return undefined;
    const wheel = (e) => { e.preventDefault(); send({ type: 'mouseWheel', ...at(e), deltaX: -e.deltaX, deltaY: -e.deltaY }); }; // the page's wheel counts the other way
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [viewing, active, fit.width]);

  const mouse = (type) => (e) => {
    if (type === 'mouseDown') view.current.focus({ preventScroll: true });
    e.preventDefault();
    send({ type, ...at(e), button: BUTTONS[e.button] ?? 'left', clickCount: e.detail || 1 });
  };
  const move = (e) => {
    const now = Date.now();
    if (!e.buttons && now - last.current < 80) return; // a mouse that is only passing over costs nothing worth sending
    last.current = now;
    send({ type: 'mouseMove', ...at(e) });
  };
  const key = (type) => (e) => {
    if (e.ctrlKey || e.metaKey) return; // Brewhouse's own keys, and paste, are not for the page
    const pressed = PRESSED[e.key];
    if (pressed) {
      e.preventDefault();
      send({ type, keyCode: pressed });
      if (type === 'keyDown' && pressed === 'Enter') send({ type: 'char', keyCode: '\r' });
    } else if (type === 'keyDown' && e.key.length === 1 && !e.altKey) {
      e.preventDefault();
      send({ type: 'char', keyCode: e.key });
    }
  };
  const paste = (e) => {
    e.preventDefault();
    for (const ch of String(e.clipboardData.getData('text')).replace(/[\r\n\t]+/g, ' ').slice(0, 500)) send({ type: 'char', keyCode: ch });
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!typed.trim()) return;
    const r = await api.goClaudeBrowser(chatId, typed);
    setNote(r?.error ?? '');
    if (!r?.error) field.current?.blur();
  };
  const nav = (action) => api.navClaudeBrowser(chatId, action);

  return (
    <>
      <div className="browser-bar">
        <button className="nav" disabled={!info?.back} title="Back" aria-label="Back" onClick={() => nav('back')}>{svg('M19 12H5m6-6-6 6 6 6')}</button>
        <button className="nav" disabled={!info?.forward} title="Forward" aria-label="Forward" onClick={() => nav('forward')}>{svg('M5 12h14m-6-6 6 6-6 6')}</button>
        <button className="nav" disabled={!info?.url} title={info?.loading ? 'Stop' : 'Reload'} aria-label={info?.loading ? 'Stop' : 'Reload'} onClick={() => nav(info?.loading ? 'stop' : 'reload')}>{svg(info?.loading ? 'M6 6l12 12M18 6 6 18' : 'M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5')}</button>
        <form onSubmit={submit}>
          {open && <i className="dot" aria-hidden="true" />}
          <input ref={field} value={focused ? typed : short(typed)} spellCheck={false} placeholder={`${name} has not opened a page yet. Pages on this computer only.`} aria-label="Address"
            onChange={(e) => setTyped(e.target.value)}
            onFocus={(e) => { setFocused(true); const el = e.target; requestAnimationFrame(() => el.select()); }}
            onBlur={() => { setFocused(false); setTyped(info?.url ?? ''); }} />
        </form>
        {info?.busy ? <span className="muted">{name} is using this page…</span> : null}
        {trailing}
      </div>
      {note && <p className="browser-note">{note}</p>}
      <div className="browser-box claude-box" ref={box}>
        {viewing ? (
          <div className="claude-view" ref={view} tabIndex={0} style={{ width: fit.width, height: fit.height }} aria-label={`The page ${name} is using. Click it to take over.`}
            onMouseDown={mouse('mouseDown')} onMouseUp={mouse('mouseUp')} onMouseMove={move} onMouseLeave={(e) => { if (e.buttons) send({ type: 'mouseUp', ...at(e), button: 'left', clickCount: 1 }); }} onContextMenu={(e) => e.preventDefault()}
            onKeyDown={key('keyDown')} onKeyUp={key('keyUp')} onPaste={paste}>
            <img src={`data:image/jpeg;base64,${frame.data}`} alt="" draggable={false} />
          </div>
        ) : (
          <div className="browser-empty">
            <b>{name}’s browser</b>
            <span className="muted">{info?.url ? 'Loading the page…' : 'A fresh browser for this session: no saved logins, and it only opens pages on this computer. Log in here by hand if you like, or give a test account in the chat.'}</span>
          </div>
        )}
      </div>
    </>
  );
}
