// The browser: a part of its own, like the editor, for web pages such as your dev server. Each project has its own tabs.
// A page itself is drawn by the main process over the empty box under the address bar.
import { useEffect, useRef, useState } from 'react';
import { MAX_TABS, addTab, dropTab, previewAddress, previewKey, savedTabs, tabFor } from '../core/preview.js';
import { confirmHere, tell } from './dialog.jsx';
import { FileMenu } from './fileMenu.jsx';
import { ClaudePane } from './claudeBrowser.jsx';
import { NAME } from './labels.js';

import { here as api } from './here.js';
const hosted = Boolean(window.relaydesk.remote);
const read = (name) => { try { return JSON.parse(localStorage.getItem(name)) ?? {}; } catch { return {}; } };
const STORE = 'previewTabs'; // project -> its tabs
const keep = (project, state) => { try { localStorage.setItem(STORE, JSON.stringify({ ...read(STORE), [project]: state })); } catch { /* the storage is full */ } };
const newId = () => 't' + [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
const hash = (text) => { let n = 2166136261; for (const c of String(text).toLowerCase()) n = Math.imul(n ^ c.codePointAt(0), 16777619); return (n >>> 0).toString(36); };
const COLOURS = ['#e2a56c', '#7fcfa5', '#7db7e8', '#e89a8e', '#b9a8d6', '#d9c18f'];
const short = (url) => String(url).replace(/^http:\/\//, '').replace(/^([^/?#]+)\/$/, '$1');
const nameOf = (tab) => tab.title || (tab.url ? short(tab.url) : 'New tab');
const svg = (d) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;

// close: what Ctrl+Shift+Q does (back to where you came from). chatsOpen: with the chat list hidden, a Chat button is shown.
export function Browser({ s, shown, goto, close, chatsOpen, toChat, toEditor, toTerminal }) {
  const chatId = s.chatId;
  const project = hash(s.folder || chatId);
  const box = useRef(null);
  const field = useRef(null);
  const typing = useRef(false);
  const [state, setState] = useState(() => savedTabs(read(STORE)[project], newId, read('previewAddress')[chatId] ?? ''));
  const now = useRef(state);
  const change = (make) => { const next = make(now.current); now.current = next; setState(next); keep(project, next); return next; };
  const tab = state.tabs.find((t) => t.id === state.active);
  const active = state.active;
  // A tab that appears pops in; one that was closed stays drawn for a moment while it collapses. Restored tabs do neither.
  const known = useRef(null);
  known.current ??= new Set(state.tabs.map((t) => t.id));
  const born = useRef(new Set());
  for (const t of state.tabs) if (!known.current.has(t.id)) { known.current.add(t.id); born.current.add(t.id); }
  const [leaving, setLeaving] = useState([]); // [{ tab, at }]
  const strip = state.tabs.map((t) => ({ t, gone: false }));
  for (const { tab: t, at } of leaving) strip.splice(Math.min(at, strip.length), 0, { t, gone: true });
  // What a page is called where pages are kept. On another computer's window this is all the PC is told.
  const keyOf = (id) => `p${project}-${id}`;
  const asked = useRef(new Set()); // tabs whose page has been asked for, so a page still loading is not asked for again
  const show = (id, address) => api.showPreview(hosted ? keyOf(id) : chatId, address, rect(), keyOf(id));
  const [typed, setTyped] = useState('');
  const [focused, setFocused] = useState(false);
  const [infos, setInfos] = useState({}); // tab id -> what its page is doing
  const info = infos[active] ?? null;
  const [ports, setPorts] = useState(null); // servers found in your terminals; null while looking
  const [note, setNote] = useState('');
  const open = Boolean(info?.url || tab.url);
  // The AI's own browser: a tab of its own after yours, there only while this project has it turned on.
  // While it is showing, your page is taken off the window and your keys are left alone.
  const claudeOn = !hosted && s.browserAvailable === true && s.browserAllowed === true;
  const [claude, setClaude] = useState(null); // what its page is doing
  const [onClaude, setOnClaude] = useState(false);
  const claudeShown = claudeOn && onClaude;
  const inClaude = useRef(false);
  inClaude.current = claudeShown;
  // The page is drawn over this window, so while a menu or question is open a picture of it stands in.
  const [cover, setCover] = useState(null); // { still, menu: where this part's menu is, or null }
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
  const go = async (text, id = now.current.active) => {
    const to = previewAddress(text);
    if (!to) return setNote('That is not a web address. Try localhost:5173 or https://example.com.');
    asked.current.add(id);
    const r = await show(id, text);
    if (r?.error) return setNote(r.error);
    setNote('');
    typing.current = false;
    change((st) => ({ ...st, tabs: st.tabs.map((t) => (t.id === id ? { ...t, url: to } : t)) }));
    if (r?.info?.url) setInfos((all) => ({ ...all, [id]: r.info }));
    return r;
  };
  const look = () => { setPorts(null); api.previewServers(chatId).then((r) => setPorts(Array.isArray(r?.ports) ? r.ports : [])); };
  const focusAddress = () => { field.current?.focus(); field.current?.select(); };
  const newTab = () => {
    if (now.current.tabs.length >= MAX_TABS) return setNote(`${MAX_TABS} tabs is the most one project can have. Close one first.`);
    setNote('');
    setOnClaude(false);
    change((st) => addTab(st, newId));
  };
  const shut = (id) => {
    api.navPreview(`close:${keyOf(id)}`);
    const at = now.current.tabs.findIndex((t) => t.id === id);
    if (at < 0) return;
    const closed = now.current.tabs[at];
    setLeaving((all) => [...all, { tab: closed, at }]);
    setTimeout(() => setLeaving((all) => all.filter((x) => x.tab.id !== id)), 140);
    setNote('');
    change((st) => dropTab(st, id, newId));
    setInfos((all) => { const { [id]: gone, ...rest } = all; return rest; });
  };

  useEffect(() => {
    look();
    keep(project, now.current);
    return api.onPreview((key, d) => {
      const t = now.current.tabs.find((x) => keyOf(x.id) === key);
      if (!t) return;
      setInfos((all) => ({ ...all, [t.id]: d }));
      if (d.url && !d.url.startsWith('data:')) change((st) => ({ ...st, tabs: st.tabs.map((x) => (x.id === t.id ? { ...x, url: d.url, title: d.title && d.title !== d.url ? d.title : (x.url === d.url ? x.title : '') } : x)) }));
    });
  }, [chatId]);
  useEffect(() => {
    if (!claudeOn) { setClaude(null); setOnClaude(false); return undefined; }
    let gone = false;
    api.stateClaudeBrowser(chatId).then((r) => { if (!gone && r && !r.error) setClaude(r); });
    const off = api.onClaudeBrowserInfo((id, st) => { if (id === chatId) setClaude(st); });
    return () => { gone = true; off(); };
  }, [claudeOn, chatId]);
  useEffect(() => { // a link or file that was clicked
    if (!goto) return;
    setOnClaude(false); // it opens in your own tab
    const url = previewAddress(goto.address) ?? goto.address;
    const next = change((st) => tabFor(st, url, newId));
    // A file that was open already is read again, as it may have been edited since.
    go(goto.address, next.active).then((r) => { if (goto.fresh && r?.info && !r.info.loading && now.current.active === next.active) api.navPreview('reload'); });
  }, [goto?.n]);
  useEffect(() => { typing.current = false; }, [active]);
  useEffect(() => { if (!typing.current) setTyped(info?.url || tab.url); }, [active, info?.url, tab.url]);

  // Keys given to the page itself arrive from the main process. Keys given to this window are handled here;
  // Ctrl+Shift+Q is the menu's, so it is not handled twice.
  const act = useRef(() => {});
  act.current = (name) => {
    if (inClaude.current) return; // these are for your own tabs
    if (name === 'address') focusAddress();
    else if (name === 'newtab') newTab();
    else if (name === 'closetab') shut(now.current.active);
    else if (open) api.navPreview(name);
  };
  useEffect(() => api.onPreviewKey((key, name) => {
    if (!shown || !now.current.tabs.some((t) => keyOf(t.id) === key)) return;
    if (name === 'toggle') close(); else if (['address', 'newtab', 'closetab'].includes(name)) act.current(name);
  }), [chatId, shown, close]);
  useEffect(() => {
    if (!shown) return undefined;
    const press = (e) => {
      const name = previewKey({ key: e.key, control: e.ctrlKey, shift: e.shiftKey, alt: e.altKey, meta: e.metaKey });
      if (!name || name === 'toggle' || name === 'music' || name === 'chat' || document.querySelector('.overlay')) return;
      e.preventDefault();
      e.stopPropagation(); // Ctrl+T is "Type a message" everywhere else
      if (!e.repeat) act.current(name);
    };
    window.addEventListener('keydown', press, true);
    return () => window.removeEventListener('keydown', press, true);
  }, [shown]);
  useEffect(() => { if (shown && !open && !claudeShown) focusAddress(); }, [shown, open, active, claudeShown]);

  // The music player's panel, and Brewhouse's own menus and questions, drop over this part too.
  useEffect(() => {
    if (!shown || !open) return undefined;
    let music = false, menus = false, wanted = false, gone = false;
    const settle = async () => {
      const want = music || menus;
      if (want === wanted) return;
      wanted = want;
      if (!want) return setCover((c) => (c?.panel ? null : c));
      const still = await api.previewStill();
      if (wanted && !gone) setCover((c) => c ?? { still: typeof still === 'string' ? still : '', menu: null, panel: true });
    };
    const panel = (e) => { music = e.detail; settle(); };
    const scan = () => { menus = Boolean(document.querySelector('.overlay, .menubar .dropdown, aside .menu, .rail-menu, .computers-menu')); settle(); };
    const watch = new MutationObserver(scan);
    watch.observe(document.body, { childList: true, subtree: true });
    scan();
    window.addEventListener('music-panel', panel);
    return () => { gone = true; watch.disconnect(); window.removeEventListener('music-panel', panel); setCover((c) => (c?.panel ? null : c)); };
  }, [shown, open]);
  // The page is drawn only while this part is on screen, and follows the box when the window or the chat list changes size.
  useEffect(() => {
    if (!shown || !open || cover || claudeShown) { api.hidePreview(); return undefined; }
    show(active, asked.current.has(active) ? null : tab.url);
    asked.current.add(active);
    const move = () => api.boundsPreview(rect());
    const watch = new ResizeObserver(move);
    watch.observe(box.current);
    window.addEventListener('resize', move);
    return () => { watch.disconnect(); window.removeEventListener('resize', move); };
  }, [shown, open, chatId, active, Boolean(cover), claudeShown]);
  useEffect(() => () => { api.hidePreview(); }, []); // closing the browser takes its page off the window

  // Back to the chat, the editor and the terminal: at the end of both toolbars.
  const goButtons = (
    <div className="browser-go">
      {!chatsOpen && <button title="Back to the chat" aria-label="Back to the chat" onClick={toChat}>{svg('M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z')}</button>}
      <button disabled={!s.folder} title="Files and editor (Ctrl+Shift+E)" aria-label="Files and editor" onClick={toEditor}>&lt;/&gt;</button>
      <button disabled={!s.folder} title={'Terminal (Ctrl+`)'} aria-label="Terminal" onClick={toTerminal}>&gt;_</button>
    </div>
  );

  return (
    <div className="browser" hidden={!shown}>
      <div className="browser-tabs" role="tablist">
        {strip.map(({ t, gone }) => (
          <div key={t.id} inert={gone} className={`browser-tab${t.id === active && !claudeShown ? ' on' : ''}${gone ? ' out' : born.current.has(t.id) ? ' in' : ''}`}
            onAnimationEnd={() => born.current.delete(t.id)} onAuxClick={(e) => { if (e.button === 1) shut(t.id); }}>
            <button className="pick" role="tab" aria-selected={t.id === active && !claudeShown} title={t.url || 'New tab'} onClick={() => { setNote(''); setOnClaude(false); change((st) => ({ ...st, active: t.id })); }}>
              <b className="fav" aria-hidden="true" style={{ background: COLOURS[parseInt(hash(short(t.url).split('/')[0]), 36) % COLOURS.length] }}>{t.url ? nameOf(t)[0].toUpperCase() : ''}</b>
              <span>{nameOf(t)}</span>
            </button>
            <button className="shut" title="Close tab (Ctrl+W)" aria-label={`Close ${nameOf(t)}`} onClick={() => shut(t.id)}>✕</button>
          </div>
        ))}
        {claudeOn && (
          <div className={`browser-tab claude${claudeShown ? ' on' : ''}`}>
            <button className="pick" role="tab" aria-selected={claudeShown} title={`${NAME.claude}’s own browser`} onClick={() => { setNote(''); setOnClaude(true); }}>
              <b className="fav" aria-hidden="true">☕</b>
              <span>{NAME.claude}’s browser</span>
              {claude?.busy && <i className="live" title={`${NAME.claude} is using it`} />}
            </button>
          </div>
        )}
        <button className="add" title="New tab (Ctrl+T)" aria-label="New tab" onClick={newTab}>+</button>
      </div>
      <div className="browser-bar" hidden={claudeShown}>
        <button className="nav" disabled={!info?.back} title="Back (Alt+Left)" aria-label="Back" onClick={() => api.navPreview('back')}>{svg('M19 12H5m6-6-6 6 6 6')}</button>
        <button className="nav" disabled={!info?.forward} title="Forward (Alt+Right)" aria-label="Forward" onClick={() => api.navPreview('forward')}>{svg('M5 12h14m-6-6 6 6-6 6')}</button>
        <button className="nav" disabled={!open} title={info?.loading ? 'Stop' : 'Reload (Ctrl+R)'} aria-label={info?.loading ? 'Stop' : 'Reload'} onClick={() => api.navPreview(info?.loading ? 'stop' : 'reload')}>{svg(info?.loading ? 'M6 6l12 12M18 6 6 18' : 'M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5')}</button>
        <form onSubmit={(e) => { e.preventDefault(); if (typed.trim()) { go(typed); field.current.blur(); } }}>
          {open && <i className="dot" aria-hidden="true" />}
          <input ref={field} value={focused ? typed : short(typed)} spellCheck={false} placeholder="localhost:5173 or a web address (Ctrl+L)" aria-label="Address"
            onChange={(e) => { typing.current = true; setTyped(e.target.value); }}
            onFocus={(e) => { setFocused(true); const el = e.target; requestAnimationFrame(() => el.select()); }}
            onBlur={() => { setFocused(false); typing.current = false; setTyped(info?.url || tab.url); }} />
          {open && info?.zoom && info.zoom !== 100 ? <button type="button" className="zoomed" title="Reset this page’s zoom" onClick={() => api.navPreview('zoom-reset')}>{info.zoom}% ✕</button> : null}
          <button type="button" className="out" disabled={!open} title="Open in your browser" aria-label="Open in your browser" onClick={() => api.outsidePreview()}>↗</button>
        </form>
        {s.approval ? <button className="needs" onClick={toChat}>An AI needs your answer</button> : s.running ? <span className="muted">An AI is working…</span> : null}
        <button className="nav" title="More" aria-label="More" aria-haspopup="menu" onClick={more}>{svg('M5 12h.01M12 12h.01M19 12h.01')}</button>
        {goButtons}
      </div>
      {!hosted && <div className="browser-servers" hidden={claudeShown}>
        <span>Servers in your terminals:</span>
        {ports === null ? <span>looking…</span> : ports.length ? ports.map((port) => (
          <button key={port} className={info?.url?.startsWith(`http://localhost:${port}`) ? 'on' : ''} onClick={() => go(`localhost:${port}`)}>localhost:{port}</button>
        )) : <span>none found. Start one in a terminal, such as <code>npm run dev</code>.</span>}
        <span className="grow" />
        <button className="plain" onClick={look}>Look again</button>
      </div>}
      {note && <p className="browser-note" hidden={claudeShown}>{note}</p>}
      {cover?.menu && <FileMenu at={cover.menu} items={[['Clear browsing data…', clear]]} close={() => menuGone.current()} />}
      <div className="browser-box" ref={box} hidden={claudeShown}>
        {cover?.still && <img className="browser-still" src={cover.still} alt="" />}
        {!open && (
          <div className="browser-empty">
            <b>Nothing open yet</b>
            <span className="muted">{hosted ? 'Type an address above. This browser runs on the computer you’re sitting at.' : 'Type an address above, or pick a server running in your terminals.'}</span>
          </div>
        )}
      </div>
      {claudeShown && <ClaudePane chatId={chatId} active={shown} info={claude} name={NAME.claude} trailing={goButtons} />}
    </div>
  );
}
