// The browser: a part of its own, like the editor, for a web page such as your dev server.
// The page itself is drawn by the main process over the empty box under the address bar.
import { useEffect, useRef, useState } from 'react';
import { previewAddress, previewKey } from '../core/preview.js';
import { confirmHere, tell } from './dialog.jsx';
import { FileMenu } from './fileMenu.jsx';

const api = window.relaydesk;
const STORE = 'previewAddress'; // chat id -> the address you were on
const readStore = () => { try { return JSON.parse(localStorage.getItem(STORE)) ?? {}; } catch { return {}; } };
const remember = (chatId, url) => { try { localStorage.setItem(STORE, JSON.stringify({ ...readStore(), [chatId]: url })); } catch { /* the storage is full */ } };

// close: what Ctrl+Shift+Q does (back to where you came from). toChat: the Chat button.
export function Browser({ s, shown, goto, close, toChat, toEditor, toTerminal }) {
  const chatId = s.chatId;
  const box = useRef(null);
  const field = useRef(null);
  const typing = useRef(false);
  const [typed, setTyped] = useState('');
  const [info, setInfo] = useState(null); // what the page is doing; null until one is open
  const [ports, setPorts] = useState(null); // servers found in your terminals; null while looking
  const [note, setNote] = useState('');
  const open = Boolean(info?.url);
  // The page is drawn over this window, so while a menu or question is open a picture of it stands in.
  const [cover, setCover] = useState(null); // { still, menu: where the menu is, or null while the question is open }
  const picture = useRef('');
  const more = async (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const still = open ? await api.previewStill() : null;
    picture.current = typeof still === 'string' ? still : '';
    setCover({ still: picture.current, menu: { x: r.right - 200, y: r.bottom + 4 } });
  };
  const clear = async () => {
    setCover({ still: picture.current, menu: null }); // the menu has closed itself by now
    if (await confirmHere('Clear browsing data?', 'You will be signed out of every site in Brewhouse’s browser. Chrome and your chats are not affected.', 'Clear')) {
      const r = await api.clearPreviewData();
      if (r?.error) tell('Could not clear the browsing data', r.error);
    }
    setCover(null);
  };
  const menuGone = useRef(() => {});
  menuGone.current = () => setCover((c) => (c?.menu ? null : c));

  const rect = () => { const r = box.current.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
  const go = async (text) => {
    if (!previewAddress(text)) return setNote('That is not a web address. Try localhost:5173 or https://example.com.');
    const r = await api.showPreview(chatId, text, rect());
    if (r?.error) return setNote(r.error);
    setNote('');
    typing.current = false;
    if (r?.info) setInfo(r.info);
  };
  const look = () => { setPorts(null); api.previewServers(chatId).then((r) => setPorts(Array.isArray(r?.ports) ? r.ports : [])); };
  const focusAddress = () => { field.current?.focus(); field.current?.select(); };

  // Open the page you were on, and look for servers.
  useEffect(() => {
    const was = readStore()[chatId];
    if (was && !goto) go(was);
    look();
    return api.onPreview((id, d) => { if (id === chatId) setInfo(d); });
  }, [chatId]);
  useEffect(() => { if (goto) go(goto.address); }, [goto?.n]); // a link or file that was clicked
  useEffect(() => {
    if (!info?.url) return;
    if (!typing.current) setTyped(info.url);
    remember(chatId, info.url);
  }, [info?.url]);

  // Keys given to the page itself arrive from the main process (Ctrl+Shift+Q closes, Ctrl+L goes to the address).
  // Keys given to this window are handled here; Ctrl+Shift+Q is the menu's, so it is not handled twice.
  useEffect(() => {
    const stop = api.onPreviewKey((id, name) => { if (id !== chatId || !shown) return; if (name === 'toggle') close(); else if (name === 'address') focusAddress(); });
    return stop;
  }, [chatId, shown, close]);
  useEffect(() => {
    if (!shown) return undefined;
    const press = (e) => {
      const name = previewKey({ key: e.key, control: e.ctrlKey, shift: e.shiftKey, alt: e.altKey, meta: e.metaKey });
      if (!name || name === 'toggle' || name === 'music' || name === 'chat' || e.repeat || document.querySelector('.overlay')) return;
      e.preventDefault();
      if (name === 'address') focusAddress(); else if (open) api.navPreview(name);
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [shown, open]);
  useEffect(() => { if (shown && !open) focusAddress(); }, [shown, open]);

  // The music player's panel drops over this part too.
  useEffect(() => {
    if (!shown || !open) return undefined;
    let wanted = false;
    const panel = async (e) => {
      wanted = e.detail;
      if (!wanted) return setCover((now) => (now?.panel ? null : now));
      const still = await api.previewStill();
      if (wanted) setCover((now) => now ?? { still: typeof still === 'string' ? still : '', menu: null, panel: true });
    };
    window.addEventListener('music-panel', panel);
    return () => { wanted = false; window.removeEventListener('music-panel', panel); setCover((now) => (now?.panel ? null : now)); };
  }, [shown, open]);
  // The page is drawn only while this part is on screen, and follows the box when the window changes size.
  useEffect(() => {
    if (!shown || !open || cover) { api.hidePreview(); return undefined; }
    api.showPreview(chatId, null, rect());
    const move = () => api.boundsPreview(rect());
    const watch = new ResizeObserver(move);
    watch.observe(box.current);
    window.addEventListener('resize', move);
    return () => { watch.disconnect(); window.removeEventListener('resize', move); };
  }, [shown, open, chatId, Boolean(cover)]);
  useEffect(() => () => { api.hidePreview(); }, []); // closing the browser takes its page off the window

  const title = info?.title || (open ? info.url : '');
  return (
    <div className="browser" hidden={!shown}>
      <div className="browser-top">
        <button className="switch" title="Back to the chat" onClick={toChat}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5m6-6-6 6 6 6" /></svg>Chat
        </button>
        <span className="divide" aria-hidden="true" />
        {s.approval ? <button className="needs" onClick={toChat}>An AI needs your answer</button> : s.running ? <span className="muted">An AI is working…</span> : null}
        <span className="browser-title" title={title}>{title}</span>
        <button disabled={!s.folder} title="Files and editor (Ctrl+Shift+E)" onClick={toEditor}>Editor</button>
        <button disabled={!s.folder} title="Terminal (Ctrl+`)" onClick={toTerminal}>Terminal</button>
      </div>
      <div className="browser-bar">
        <button disabled={!info?.back} title="Back (Alt+Left)" aria-label="Back" onClick={() => api.navPreview('back')}>←</button>
        <button disabled={!info?.forward} title="Forward (Alt+Right)" aria-label="Forward" onClick={() => api.navPreview('forward')}>→</button>
        <button disabled={!open} title={info?.loading ? 'Stop' : 'Reload (Ctrl+R)'} aria-label={info?.loading ? 'Stop' : 'Reload'} onClick={() => api.navPreview(info?.loading ? 'stop' : 'reload')}>{info?.loading ? '✕' : '⟳'}</button>
        <form onSubmit={(e) => { e.preventDefault(); if (typed.trim()) go(typed); }}>
          <input ref={field} value={typed} spellCheck={false} placeholder="localhost:5173 or a web address (Ctrl+L)" aria-label="Address"
            onChange={(e) => { typing.current = true; setTyped(e.target.value); }}
            onFocus={(e) => e.target.select()} onBlur={() => { typing.current = false; if (info?.url) setTyped(info.url); }} />
        </form>
        <button disabled={!open} title="Open in your browser" aria-label="Open in your browser" onClick={() => api.outsidePreview()}>↗</button>
        <button title="More" aria-label="More" aria-haspopup="menu" onClick={more}>⋯</button>
      </div>
      <div className="browser-servers">
        <span>Servers in your terminals:</span>
        {ports === null ? <span>looking…</span> : ports.length ? ports.map((port) => (
          <button key={port} className={info?.url?.startsWith(`http://localhost:${port}`) ? 'on' : ''} onClick={() => go(`localhost:${port}`)}>localhost:{port}</button>
        )) : <span>none found. Start one in a terminal, such as <code>npm run dev</code>.</span>}
        <span className="grow" />
        <button className="plain" onClick={look}>Look again</button>
      </div>
      {note && <p className="browser-note">{note}</p>}
      {cover?.menu && <FileMenu at={cover.menu} items={[['Clear browsing data…', clear]]} close={() => menuGone.current()} />}
      <div className="browser-box" ref={box}>
        {cover?.still && <img className="browser-still" src={cover.still} alt="" />}
        {!open && (
          <div className="browser-empty">
            <b>Nothing open yet</b>
            <span className="muted">Type an address above, or pick a server running in your terminals.</span>
          </div>
        )}
      </div>
      <div className="browser-status"><span>Open or close: Ctrl+Shift+Q · address: Ctrl+L · reload: Ctrl+R · back and forward: Alt+Left and Alt+Right</span><span>Browser</span></div>
    </div>
  );
}
