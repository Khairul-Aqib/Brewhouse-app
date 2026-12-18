import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ClaudeTerminal } from './terminal.jsx';
import { Panel } from './panel.jsx';
import { Board } from './board.jsx';
import { cacheState, coldText, GUARD_FROM } from './cache.jsx';
import { Character } from './characters.jsx';
import { MenuBar } from './menubar.jsx';
import { Profile } from './profile.jsx';
import { showSaved } from './saved.jsx';
import { Files } from './fileRef.jsx';
import { addressed } from '../core/addressed.js';
import { Laptop } from './laptop.jsx';
import { Computers } from './computers.jsx';
import { here } from './here.js';
import { Browser } from './preview.jsx';
import { setPageOpener } from './openPage.js';
import { useZoom, ZoomBox } from './zoom.jsx';
import { MusicPage, Pill, useMusic } from './music.jsx';
import { Editor } from './editor.jsx';
import { CheckIn } from './checkin.jsx';
import { Message } from './message.jsx';
import { Steps, Working, Background } from './steps.jsx';
import { Release } from './release.jsx';
import { UpdateReady } from './update.jsx';
import { CrashBoundary, ExitNote } from './crash.jsx';
import { useTheme, userPicture } from './theme.js';
import { Sidebar } from './sidebar.jsx';
import { Projects } from './rail.jsx';
import { ProjectPicker } from './picker.jsx';
import { Dialog, Questions, tell, confirmHere } from './dialog.jsx';
import { Accounts } from './accounts.jsx';
import { Notes, Changes, Replay, Models, Efforts } from './dialogs.jsx';
import { Composer } from './composer.jsx';
import { useDropFiles } from './dropFiles.js';
import { IMAGE_LIMIT } from '../core/attachLimit.js';
import { Search } from './search.jsx';
import { AI, NAME } from './labels.js';
import { withQuote } from './quote.js';

const api = window.relaydesk;
const SHOWN = 60; // messages drawn at once

// Whether a side of the window is open, remembered for the next time Brewhouse starts.
function useRemembered(side) {
  const [open, setOpen] = useState(() => localStorage.getItem(side) !== 'closed');
  useEffect(() => { localStorage.setItem(side, open ? 'open' : 'closed'); }, [open]);
  return [open, setOpen];
}

// A chat nothing was sent in yet may not be there after a restart, so its draft is kept for the project.
const draftKey = (s) => (s.messages.length ? s.chatId : `new:${s.folder}`);
const readDrafts = () => { try { return JSON.parse(localStorage.getItem('drafts')) ?? {}; } catch { return {}; } };

function App() {
  const [s, setS] = useState(null);
  const look = useTheme(); // a new theme redraws names and pictures, also on messages already shown
  const [agent, setAgent] = useState('claude');
  const [text, setText] = useState('');
  const [images, setImages] = useState([]); // pasted pictures waiting to be sent: { data, url }
  const dropRef = useRef(null); // what takes files dragged onto the window
  const dropping = useDropFiles(dropRef);
  const sentImages = useRef([]); // kept so a message that was not sent gets its pictures back
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [accountsFor, setAccountsFor] = useState(null); // opened from the profile page for this AI
  const [profileOpen, setProfileOpen] = useState(false);
  const [shortcutsAsked, setShortcutsAsked] = useState(0); // asked for again, the profile goes back to them
  const [profileTab, setProfileTab] = useState('Profile'); // the tab the profile opens on
  const [fileNames, setFileNames] = useState({ chat: null, files: [] }); // for highlighting the files replies name
  const [goto, setGoto] = useState(null); // a file, and perhaps a line, the editor is asked to show
  const [findAsked, setFindAsked] = useState(0); // when Search in files was last asked for
  const [, setAlertsChanged] = useState(0); // so the menu shows the new tick
  const [outgoing, setOutgoing] = useState(null); // your message, shown while the sign-in is still being checked
  const [notesOpen, setNotesOpen] = useState(false);
  const [changesOpen, setChangesOpen] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false); // the editor, in place of the chat
  const [termIn, setTermIn] = useState({}); // folder -> whether your own terminal is open under the editor
  const [browserOpen, setBrowserOpen] = useState(false); // the browser, in place of the chat; laptop only
  const [browserUsed, setBrowserUsed] = useState(null); // the chat it was opened for; its page then stays loaded
  const [musicOpen, setMusicOpen] = useState(false); // YouTube Music, in place of the chat; laptop only
  const nowPlaying = useMusic();
  const [pageGoto, setPageGoto] = useState(null); // a page to open in it: { chat, address, n }
  const [filesUsed, setFilesUsed] = useState(null); // the chat it was opened for; it then stays loaded
  const [replayOpen, setReplayOpen] = useState(false);
  const [boardOpen, setBoardOpen] = useState(false);
  const [coldAsk, setColdAsk] = useState(false);
  const [modelsOpen, setModelsOpen] = useState(false);
  const [effortsOpen, setEffortsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const zooming = useZoom();
  const [noteAsked, setNoteAsked] = useState(false); // the "last time" note, opened from the menu
  const [noteUsed, setNoteUsed] = useState(null); // its next step was put in the box
  const [found, setFound] = useState(null); // the message a search asked for: { chatId, index }
  const [replyTo, setReplyTo] = useState(null); // the message your next one answers
  const end = useRef(null);
  const chatBox = useRef(null);
  const atEnd = useRef(true); // false once you scroll up to read, so nothing pulls you back down
  const toEnd = () => { if (atEnd.current && chatBox.current) chatBox.current.scrollTop = chatBox.current.scrollHeight; };
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useRemembered('panel');
  const [panelSmooth, setPanelSmooth] = useState(false); // off until the first toggle, so opening a chat does not animate the panel
  useEffect(() => { api.onState(setS); api.getState().then(setS); }, []);
  // A chat with nothing in it yet starts with the AI chosen on the Defaults page.
  useEffect(() => { if (s?.chatId && !s.messages.length) setAgent(s.defaults.agent); }, [s?.chatId, s?.defaults.agent]);
  // Starting a message with @Mocha picks Mocha, so you can see where it will go before you send it.
  const named = addressed(text);
  useEffect(() => { if (named && !s?.running) setAgent(named); }, [named, s?.chatId, Boolean(s?.running)]);
  // A reply that finishes while you are scrolled up is announced instead.
  const [finished, setFinished] = useState(null); // who finished
  const working = s?.running?.startedAt ?? s?.background?.since ?? null;
  const worked = useRef({});
  useEffect(() => {
    const was = worked.current;
    worked.current = { chat: s?.chatId, key: working, agent: s?.running?.agent ?? 'claude' };
    if (was.chat !== s?.chatId) setFinished(null);
    else if (was.key && was.key !== working && !atEnd.current) setFinished(was.agent);
  }, [s?.chatId, working]);
  // Glides down, unless Windows is set to show less movement. Reaching the end is what starts following again.
  const showReply = () => {
    const box = chatBox.current;
    box.scrollTo({ top: box.scrollHeight, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    setFinished(null);
  };
  // News follows you to the end only if you are already there.
  useEffect(() => { if (atEnd.current) end.current?.scrollIntoView(); }, [s?.messages.length, s?.activity.length, Boolean(s?.running), Boolean(s?.background), outgoing]);
  // A chat opens at its newest message, and as it already is: what was there before does not animate in again.
  useLayoutEffect(() => {
    // The rail's ring is left to slide to the new project.
    for (const a of document.getAnimations()) if (a.effect.getComputedTiming().endTime !== Infinity && !a.effect.target?.closest?.('.rail-ring')) a.finish();
    atEnd.current = true;
    toEnd();
  }, [s?.chatId]);
  // The room for messages shrinks as the message box grows or a panel opens.
  useEffect(() => {
    if (!chatBox.current) return undefined;
    const watch = new ResizeObserver(toEnd);
    watch.observe(chatBox.current);
    return () => watch.disconnect();
  }, [Boolean(s?.folder)]);
  // Only the latest messages are drawn. Earlier ones are added when you ask, or when a search points at one.
  const [first, setFirst] = useState(null); // { chat, at }
  const total = s?.messages.length ?? 0;
  const from = first && first.chat === s?.chatId ? Math.min(first.at, total) : Math.max(0, total - SHOWN);
  const above = useRef(null); // where you were, while earlier messages are added above
  useLayoutEffect(() => {
    const box = chatBox.current;
    if (above.current === null || !box) return;
    box.scrollTop = box.scrollHeight - above.current;
    above.current = null;
  }, [from]);
  const showEarlier = () => {
    const box = chatBox.current;
    above.current = box.scrollHeight - box.scrollTop;
    atEnd.current = false;
    setFirst({ chat: s.chatId, at: Math.max(0, from - SHOWN) });
  };
  const replyRef = useRef(null);
  const onReply = useCallback((m) => replyRef.current(m), []); // the same function every time, so messages stay as drawn
  // Comments on a video are sent like a message; cancelling the event says they were taken.
  const commentsRef = useRef(null);
  useEffect(() => {
    const take = (e) => { if (commentsRef.current?.(e.detail.text)) e.preventDefault(); };
    window.addEventListener('video-comments', take);
    return () => window.removeEventListener('video-comments', take);
  }, []);
  const kept = useRef(new Map()); // per chat: what was left in the message box
  const shownChat = useRef(null);
  const restored = useRef(new Set()); // unsent messages already put back
  const seen = useRef(new Map()); // per chat: how often its terminal has asked for you
  const [chatsOpen, setChatsOpen] = useRemembered('chats');
  const [chatsSmooth, setChatsSmooth] = useState(false);
  useEffect(() => {
    if (shownChat.current) kept.current.set(shownChat.current, { text, images, sent: sentImages.current, replyTo });
    shownChat.current = s?.chatId ?? null;
    const back = kept.current.get(s?.chatId) ?? (s && readDrafts()[draftKey(s)]);
    setText(back?.text ?? ''); setImages(back?.images ?? []); sentImages.current = back?.sent ?? []; setReplyTo(back?.replyTo ?? null);
    setOutgoing(null); setTerminalOpen(false);
    setAccountsOpen(false); setProfileOpen(false); setNotesOpen(false); setChangesOpen(false); setReplayOpen(false); setBoardOpen(false); setColdAsk(false); setModelsOpen(false); setEffortsOpen(false); setSearchOpen(false); setNoteAsked(false); setNoteUsed(null); }, [s?.chatId]);
  // What you have typed is also saved, so closing Brewhouse does not lose it. Pictures are not.
  useEffect(() => {
    if (!s?.chatId || shownChat.current !== s.chatId) return;
    const drafts = readDrafts();
    if (text.trim()) drafts[draftKey(s)] = { text, replyTo };
    else delete drafts[draftKey(s)];
    localStorage.setItem('drafts', JSON.stringify(drafts));
  }, [text, replyTo]);
  // Brings the searched-for message into view. This comes after the jump to the end, so it wins.
  useEffect(() => {
    if (!found || found.chatId !== s?.chatId) return;
    if (found.index < from) return setFirst({ chat: s.chatId, at: Math.max(0, found.index - 5) });
    const line = chatBox.current?.querySelector(`[data-index="${found.index}"]`);
    setFound(null);
    if (!line) return;
    atEnd.current = false;
    line.scrollIntoView({ block: 'center' });
    line.classList.add('found');
    setTimeout(() => line.classList.remove('found'), 2500);
  }, [found, s?.chatId, from]);
  useEffect(() => { if (!s?.running || s.running.shown) setOutgoing(null); }, [s]);
  // The mouse's back button closes what is on top, and leaves the editor for the chat.
  useEffect(() => {
    const back = (e) => {
      if (e.button !== 3) return;
      e.preventDefault();
      if (document.querySelector('.overlay, .profile, .board, .dropdown, .rail-pop')) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      else setFilesOpen(false);
    };
    window.addEventListener('mouseup', back);
    return () => window.removeEventListener('mouseup', back);
  });
  useEffect(() => {
    if (!s?.attention || s.attention <= (seen.current.get(s.chatId) ?? 0)) return;
    seen.current.set(s.chatId, s.attention);
    setTerminalOpen(true);
  }, [s?.chatId, s?.attention]);
  // Put an unsent message back in the box.
  useEffect(() => {
    if (!s?.draft || restored.current.has(s.draft.id)) return;
    restored.current.add(s.draft.id);
    setText((t) => t || s.draft.text);
    setImages((now) => (now.length ? now : sentImages.current));
  }, [s?.draft?.id]);
  useEffect(() => { if (filesOpen && s?.chatId) setFilesUsed(s.chatId); }, [filesOpen, s?.chatId]);
  useEffect(() => { if (browserOpen && s?.chatId) setBrowserUsed(s.chatId); }, [browserOpen, s?.chatId]);
  useEffect(() => { if (filesOpen) setBrowserOpen(false); }, [filesOpen]); // the editor and the browser each take the whole window
  useEffect(() => { if (filesOpen || browserOpen) setMusicOpen(false); }, [filesOpen, browserOpen]);
  useEffect(() => { if (boardOpen || profileOpen) setBrowserOpen(false); }, [boardOpen, profileOpen]); // both open where the chat is
  useEffect(() => { setMusicOpen(false); }, [s?.chatId]);
  // These open where the chat is, so the music page makes way for them.
  const overChat = [boardOpen, profileOpen, searchOpen, modelsOpen, effortsOpen, changesOpen, replayOpen, notesOpen, accountsOpen].some(Boolean);
  useEffect(() => { if (overChat) setMusicOpen(false); }, [overChat]);
  // Read again when a reply ends, as it may have made new files.
  useEffect(() => {
    if (!s?.folder) return undefined;
    let current = true;
    window.relaydesk.allFiles(s.chatId).then((r) => { if (current) setFileNames({ chat: s.chatId, files: r?.files ?? [] }); });
    return () => { current = false; };
  }, [s?.chatId, s?.folder, Boolean(s?.running)]);
  // One object for as long as nothing changed, so that old messages are not drawn again.
  const projectFiles = useMemo(() => ({
    files: fileNames.chat === s?.chatId ? fileNames.files : [], folder: s?.folder,
    open: (path, line) => { setGoto({ chat: s?.chatId, path, line, n: Date.now() }); setFilesOpen(true); },
  }), [fileNames, s?.chatId, s?.folder]);
  // A file double-clicked in File Explorer opens in the editor of the open project, or waits until one is open.
  const [handed, setHanded] = useState([]);
  useEffect(() => {
    const api = window.relaydesk;
    if (api.remote || !api.takeOutside) return undefined;
    const take = () => api.takeOutside().then((paths) => { if (paths.length) setHanded((h) => [...h, ...paths]); });
    take();
    return api.onOutside(take);
  }, []);
  useEffect(() => {
    if (!handed.length || goto || !s?.folder || !s?.chatId) return;
    setProfileOpen(false); setBoardOpen(false);
    setGoto({ chat: s.chatId, path: handed[0], n: Date.now() });
    setFilesOpen(true);
    setHanded(handed.slice(1));
  }, [handed, goto, s?.folder, s?.chatId]);
  // Anything else that opens belongs to the chat side, so the editor steps aside for it.
  const elsewhere = [accountsOpen, profileOpen, notesOpen, changesOpen, replayOpen, boardOpen, searchOpen, modelsOpen, effortsOpen, noteAsked];
  useEffect(() => { if (elsewhere.some(Boolean)) setFilesOpen(false); }, elsewhere);
  const fromEditor = useRef(false);
  // A clicked HTML file or Claude link opens in the browser part.
  useEffect(() => {
    if (!s?.chatId) return undefined;
    const chat = s.chatId;
    setPageOpener(async ({ file, address, fresh }) => {
      if (file) {
        const r = await window.relaydesk.previewFile(file);
        if (!r?.address) return window.relaydesk.openPath(file); // not a page it can show, so it opens as it used to
        address = r.address;
      }
      setPageGoto({ chat, address, fresh, n: Date.now() });
      fromEditor.current = filesOpen;
      setFilesOpen(false);
      setBrowserOpen(true);
    });
    return () => setPageOpener(null);
  }, [s?.chatId, filesOpen]);
  // These two hooks must stay above the early return below: hooks have to run in the same order on every draw.
  const toggleNow = useRef(() => {}); // set to the current toggleBrowser further down
  // Ctrl+Shift+Q works wherever the cursor is, including in a terminal, which the menu leaves its keys to.
  useEffect(() => {
    if (!here) return undefined;
    const press = (e) => {
      if (!e.ctrlKey || !e.shiftKey || e.altKey || e.metaKey || e.key.toLowerCase() !== 'q' || document.querySelector('.overlay')) return;
      e.preventDefault();
      e.stopPropagation(); // the menu would otherwise run it a second time
      if (!e.repeat) toggleNow.current();
    };
    window.addEventListener('keydown', press, true);
    return () => window.removeEventListener('keydown', press, true);
  }, []);
  // Ctrl+M too, and from a web page that has the keyboard.
  const musicNow = useRef(() => {}); // set to the current toggleMusic further down
  const fromMusic = useRef({ files: false, browser: false });
  useEffect(() => {
    if (!here) return undefined;
    const press = (e) => {
      if (!e.ctrlKey || e.shiftKey || e.altKey || e.metaKey || e.key.toLowerCase() !== 'm' || document.querySelector('.overlay')) return;
      e.preventDefault();
      e.stopPropagation(); // the menu would otherwise run it a second time
      if (!e.repeat) musicNow.current();
    };
    window.addEventListener('keydown', press, true);
    const stop = here.onPreviewKey((_id, name) => { if (name === 'music' && !document.querySelector('.overlay')) musicNow.current(); });
    return () => { window.removeEventListener('keydown', press, true); stop(); };
  }, []);
  // And Ctrl+Shift+W goes to the chat, from wherever you are.
  const chatNow = useRef(() => {}); // set to the current showChat further down
  useEffect(() => {
    if (!here) return undefined;
    const press = (e) => {
      if (!e.ctrlKey || !e.shiftKey || e.altKey || e.metaKey || e.key.toLowerCase() !== 'w' || document.querySelector('.overlay')) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) chatNow.current();
    };
    window.addEventListener('keydown', press, true);
    const stop = here.onPreviewKey((_id, name) => { if (name === 'chat' && !document.querySelector('.overlay')) chatNow.current(); });
    return () => { window.removeEventListener('keydown', press, true); stop(); };
  }, []);
  if (!s) return null;
  NAME.user = s.yourName || 'You';

  const busy = Boolean(s.running);
  // The finished steps go inside the last reply to your last message. With no reply, they stand on their own.
  const lastReply = s.messages.findLastIndex((m) => AI[m.from]);
  const answered = lastReply > s.messages.findLastIndex((m) => m.from === 'user') ? lastReply : -1;
  const done = !s.running && s.activity.length > 0 && <Steps activity={s.activity} dropped={s.activityDropped ?? 0} />;
  const inChat = Boolean(s.folder);
  const recent = (s.projects ?? []).slice(0, 8).map((p) => ({
    label: p.name, checked: p.folder.toLowerCase() === s.folder?.toLowerCase(), disabled: p.missing, run: () => api.openProject(p.id),
  }));
  const fileMenu = { name: 'File', items: [
    { label: 'Quick chat', key: 'Ctrl+Q', run: api.quickChat },
    { label: 'Open folder…', key: 'Ctrl+O', run: api.chooseFolder },
    ...(recent.length ? [null, ...recent] : []),
    null,
    { label: 'New chat', key: 'Ctrl+N', disabled: !inChat || busy, run: api.newChat },
    null,
    { label: 'Restart Brewhouse', key: 'Ctrl+Shift+R', run: api.restart },
    { label: 'Exit', run: () => (window.relaydesk.remote || !window.relaydesk.quit ? window.close() : window.relaydesk.quit()) },
  ] };
  const shortcutsItem = { label: 'Keyboard shortcuts', key: 'Ctrl+/', run: () => { setBoardOpen(false); setProfileTab('Shortcuts'); setShortcutsAsked((n) => n + 1); setProfileOpen(true); } };
  const profilePages = (
    <>
      {profileOpen && <Profile key={profileTab + shortcutsAsked} s={s} start={profileTab} close={() => { setProfileOpen(false); setProfileTab('Profile'); }} manage={(who) => { setAccountsFor(who); setAccountsOpen(true); }} />}
      {accountsOpen && <Accounts s={s} agent={accountsFor ?? agent} close={() => { setAccountsOpen(false); setAccountsFor(null); }} />}
    </>
  );
  // In a browser, Ctrl+T, Ctrl+N and the like belong to the browser. Chrome and Edge hand them to a page that is
  // full screen and asks for them; holding Esc leaves. Firefox cannot.
  const fullScreen = window.relaydesk.remote && navigator.keyboard?.lock ? [{
    label: 'Full screen with all shortcuts', checked: Boolean(document.fullscreenElement),
    run: async () => {
      if (document.fullscreenElement) return document.exitFullscreen();
      await document.documentElement.requestFullscreen();
      return navigator.keyboard.lock();
    },
  }] : [];
  const { alerts } = window.relaydesk; // only in a browser
  const inBrowser = [
    ...(alerts ? [{ label: 'Notifications on this computer', checked: alerts.on(), run: async () => { await alerts.toggle(); setAlertsChanged((n) => n + 1); } }] : []),
    ...fullScreen,
  ];
  const laptop = window.relaydesk.remote ? <Laptop /> : null;
  // The project page has no chat, so it shows your normal Claude sign-in.
  if (!inChat) {
    const mine = s.accounts?.claude?.find((a) => a.id === 'default');
    const viewMenu = { name: 'View', items: [{ label: 'Your profile', checked: profileOpen, run: () => setProfileOpen((open) => !open) }, shortcutsItem, ...zooming.items, ...inBrowser] };
    return (
      <div className="window">
        <MenuBar menus={[fileMenu, viewMenu]} right={<>{here && <Pill now={nowPlaying} />}{laptop}<Computers /></>} />
        <ExitNote />
        <ProjectPicker s={s} />
        {mine && (
          <div className="home-account">
            <button className="account-bar" onClick={() => setProfileOpen(true)} title="Your profile">
              <img className="me-small" src={userPicture()} alt="" />
              <span className="grow"><b>{mine.name}</b><small>Claude · {mine.label}</small></span>
            </button>
          </div>
        )}
        {profilePages}
        <ZoomBox {...zooming} />
      </div>
    );
  }

  // Opening the board puts your profile page away, which would otherwise cover it.
  const toggleBoard = () => { setProfileOpen(false); setBoardOpen((open) => !open); };
  const toggleFiles = () => { if (s?.folder) setFilesOpen((open) => !open); };
  const filesShown = filesOpen && Boolean(s?.folder) && filesUsed === s.chatId;
  // Ctrl+Shift+Q opens the browser, and pressing it again goes back to where you were: the editor or the chat.
  const toggleBrowser = () => {
    if (!s?.chatId) return;
    if (browserOpen) { setBrowserOpen(false); if (fromEditor.current) setFilesOpen(true); return; }
    fromEditor.current = filesOpen;
    setFilesOpen(false);
    setBrowserOpen(true);
  };
  toggleNow.current = toggleBrowser;
  const browserShown = browserOpen && Boolean(s?.chatId) && browserUsed === s.chatId;
  const openMusic = () => { fromMusic.current = { files: filesOpen, browser: browserOpen }; setBoardOpen(false); setProfileOpen(false); setFilesOpen(false); setBrowserOpen(false); setMusicOpen(true); };
  // Closing the music puts back what it took the place of.
  const closeMusic = () => { setMusicOpen(false); if (fromMusic.current.files) setFilesOpen(true); if (fromMusic.current.browser) setBrowserOpen(true); };
  const toggleMusic = () => (musicOpen ? closeMusic() : openMusic());
  musicNow.current = () => { if (inChat) toggleMusic(); };
  const showChat = () => {
    setMusicOpen(false); setFilesOpen(false); setBrowserOpen(false); setBoardOpen(false); setProfileOpen(false);
    requestAnimationFrame(() => document.querySelector('.composer textarea')?.focus());
  };
  chatNow.current = () => { if (inChat) showChat(); };
  const termOpen = Boolean(termIn[s.folder]); // each project opens and hides its own
  const setTermOpen = (open) => setTermIn((all) => ({ ...all, [s.folder]: open }));
  const idle = (label, run) => ({ label, disabled: busy, run });
  const menus = [
    fileMenu,
    { name: 'Chat', items: [
      ...(s.trusted ? [] : [idle('Trust this folder…', api.trust), null]),
      idle(`${AI[agent]} account…`, () => setAccountsOpen(true)),
      idle(`${AI[agent]} model…`, () => setModelsOpen(true)),
      ...(agent === 'agy' ? [] : [idle(`${AI[agent]} effort…`, () => setEffortsOpen(true))]),
      idle('Handoff notes…', () => setNotesOpen(true)),
      { label: 'Last time note', run: () => { setNoteUsed(null); setNoteAsked(true); } },
      null,
      { label: 'Auto mode for Latte', checked: s.auto, disabled: busy, run: () => api.setAuto(!s.auto) },
      { label: `Fresh session for ${NAME[agent]}`, disabled: busy || !s.sessions[agent], run: () => api.freshSession(agent) },
      null,
      { label: 'Stop the current run', disabled: !busy || s.running.stopping, run: api.stop },
    ] },
    { name: 'View', items: [
      { label: 'Your profile', checked: profileOpen, run: () => { setBoardOpen(false); setProfileOpen((open) => !open); } },
      ...(!here ? [] : [{ label: 'Chat', key: 'Ctrl+Shift+W', run: () => chatNow.current() }]),
      { label: 'Type a message', key: 'Ctrl+T', run: () => document.querySelector('.composer textarea')?.focus() },
      { label: 'Chat list', key: 'Ctrl+S', checked: chatsOpen, run: () => { setChatsSmooth(true); setChatsOpen((open) => !open); } },
      { label: 'Usage and agents panel', key: 'Ctrl+B', checked: panelOpen, run: () => { setPanelSmooth(true); setPanelOpen((open) => !open); } },
      { label: 'Project board', key: 'Ctrl+G', checked: boardOpen, run: toggleBoard },
      { label: 'Search chats…', key: 'Ctrl+F', run: () => setSearchOpen(true) },
      { label: 'Search in files…', key: 'Ctrl+Shift+F', disabled: !s.folder, run: () => { setFindAsked(Date.now()); setFilesOpen(true); } },
      { label: 'Files and editor', key: 'Ctrl+Shift+E', checked: filesOpen, disabled: !s.folder, run: toggleFiles },
      ...(!here ? [] : [{ label: 'Browser', key: 'Ctrl+Shift+Q', checked: browserOpen, disabled: !s.chatId, run: toggleBrowser }]),
      ...(!here ? [] : [{ label: 'Music', key: 'Ctrl+M', checked: musicOpen, run: () => musicNow.current() }]),
      { label: 'Terminal', key: 'Ctrl+`', checked: filesShown && termOpen, disabled: !s.folder, run: () => { const showing = filesShown && termOpen; setFilesOpen(true); setTermOpen(!showing); } },
      { label: 'Changes…', key: 'Ctrl+D', run: () => setChangesOpen(true) },
      { label: 'Replay edits…', key: 'Ctrl+E', disabled: !s.edits, run: () => setReplayOpen(true) },
      { label: 'Latte’s terminal', checked: terminalOpen && s.terminal, disabled: !s.terminal, run: () => setTerminalOpen((open) => !open) },
      shortcutsItem,
      ...zooming.items,
      ...inBrowser,
    ] },
  ];
  const locked = s.lock && !s.running;
  const canSend = s.folder && s.trusted && !s.running && !s.lock && !s.damagedLocks && (text.trim() || images.length > 0);
  const cold = agent === 'claude' ? cacheState(s) : null;
  const coldSend = cold?.cold && cold.tokens >= GUARD_FROM;
  // A big chat with a cold cache asks first, unless you turned that off.
  const send = () => { if (!canSend) return; if (coldSend && s.guard === 'ask' && !coldAsk) return setColdAsk(true); sendNow(); };
  const sendNow = () => {
    setColdAsk(false);
    if (!canSend) return;
    atEnd.current = true; // your own message is always brought into view
    const words = text.trim() ? text : images.every((i) => i.url) ? 'See the attached picture.' : 'See the attached file.';
    const message = withQuote(replyTo, words);
    setOutgoing({ from: 'user', text: message, at: new Date().toISOString(), images: images.filter((i) => i.url).map((i) => i.url), files: images.filter((i) => !i.url).map((i) => i.name) });
    api.send(agent, message, images.map((i) => (i.url ? i.data : { name: i.name, data: i.data })));
    sentImages.current = images;
    setText(''); setImages([]); setReplyTo(null);
  };
  commentsRef.current = (words) => {
    if (!s.folder || !s.trusted || s.damagedLocks) return false;
    if (s.running) {
      if (s.running.stopping) return false;
      api.queue(s.running.agent, words);
      return true;
    }
    if (s.lock) return false;
    setOutgoing({ from: 'user', text: words, at: new Date().toISOString(), images: [], files: [] });
    api.send(agent, words, []);
    return true;
  };
  // Answering an AI also picks it, unless one is working.
  const reply = replyRef.current = (m) => {
    setReplyTo(m);
    if (AI[m.from] && !s.running) setAgent(m.from);
    document.querySelector('.composer textarea')?.focus();
  };
  // Adds pasted or chosen files. A picture shows itself; any other file shows its name.
  const attach = (files) => {
    if (images.length + files.length > IMAGE_LIMIT) tell(`Only ${IMAGE_LIMIT} attachments fit`, 'The rest were left out.');
    for (const file of files) {
      const add = (data, url) => setImages((now) => (now.length < IMAGE_LIMIT ? [...now, { data, url, name: file.name }] : now));
      const picture = /^image\/(png|jpeg|gif|webp)$/.test(file.type);
      if (file.size > (picture ? 5 : 10) * 1024 * 1024) { tell(`${file.name} is too large`, 'Pictures can be up to 5 MB, other files up to 10 MB.'); continue; }
      file.arrayBuffer().then((buffer) => {
        if (!picture) return add(new Uint8Array(buffer), null);
        const reader = new FileReader();
        reader.onload = () => add(new Uint8Array(buffer), reader.result);
        reader.readAsDataURL(file);
      }, () => tell(`${file.name} could not be attached`, 'A folder cannot be attached, only files.'));
    }
  };
  const paste = (e) => {
    const files = [...e.clipboardData.items].filter((i) => i.kind === 'file' && /^image\/(png|jpeg|gif|webp)$/.test(i.type)).map((i) => i.getAsFile());
    if (!files.length) return; // ordinary text pastes as usual
    e.preventDefault();
    attach(files);
  };
  dropRef.current = attach;
  // Pictures cannot be queued; they stay in the box until the reply finishes.
  const queue = () => { if (!s.running || s.running.stopping || !text.trim() || images.length) return; api.queue(s.running.agent, withQuote(replyTo, text)); setText(''); setReplyTo(null); };
  return (
    <div className={`window${chatsOpen ? '' : ' chats-hidden'}${filesShown ? ' files-open' : ''}${browserShown ? ' browser-open' : ''}${musicOpen ? ' music-open' : ''}`}>
    <MenuBar menus={menus} right={<>{here && !musicOpen && <Pill now={nowPlaying} open={openMusic} />}{laptop}<Computers /></>} />
    <ExitNote />
    <div className="layout">
    <Projects s={s} agent={agent} music={{ open: musicOpen, toggle: toggleMusic, close: () => setMusicOpen(false) }} openProfile={() => { setBoardOpen(false); setProfileOpen(true); }} toggleChats={() => { setChatsSmooth(true); setChatsOpen((open) => !open); }} />
    <Sidebar s={s} open={chatsOpen} smooth={chatsSmooth} hide={() => { setChatsSmooth(true); setChatsOpen(false); }} boardOpen={boardOpen} toggleBoard={toggleBoard} search={() => setSearchOpen(true)} toChat={() => setBrowserOpen(false)} />
    <div className="app">
      {s.damagedLocks && <div className="banner bad">A lock record is damaged, so sending is blocked: {s.damagedLocks.join(', ')}</div>}
      {s.folder && !s.trusted && <div className="banner"><span>Trust this folder before using an AI in it.</span><button onClick={api.trust}>Trust folder</button></div>}
      {locked && (
        <div className="banner bad">
          <span><b>{s.lock.state === 'recovered' ? "Recovered lock: couldn't confirm the old run stopped" : "Locked: couldn't confirm the last run stopped"}</b><br />{s.lock.folder}</span>
          {s.lock.folder === s.folder ? <button onClick={api.unlock}>Manual unlock</button> : <span>Open that folder to unlock it.</span>}
        </div>
      )}
      {/* Pictures get their height only once loaded, which would otherwise leave the end out of sight. */}
      <main ref={chatBox} onLoadCapture={toEnd}
        onScroll={(e) => { const box = e.currentTarget; atEnd.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40; if (atEnd.current) setFinished(null); }}>
        {s.messages.length === 0 && <p className="empty">No messages yet.</p>}
        {from > 0 && <button type="button" className="earlier" onClick={showEarlier}>Show earlier messages ({from})</button>}
        <Files.Provider value={projectFiles}>
        {s.messages.slice(from).map((m, j) => <Message look={look} key={from + j} index={from + j} m={m} imageBase={s.imageBase} reply={onReply} steps={from + j === answered ? done : null}
          live={Boolean(m.limit) && !s.running && !s.later && s.messages.slice(from + j + 1).every((x) => x.from === 'app')} />)}
        {outgoing && !s.running?.shown && <Message look={look} m={outgoing} imageBase="" />}
        </Files.Provider>

        {s.running?.shown && <Working running={s.running} waiting={Boolean(s.approval)} activity={s.activity} dropped={s.activityDropped ?? 0} />}
        {s.background && !s.running && <Background background={s.background}
          stop={async () => { if (await confirmHere('Stop the background work?', 'Latte’s window closes, and the job ends with it.', 'Stop')) api.stopBackground(); }} />}
        {answered < 0 && done}
        <Release chatId={s.chatId} messages={s.messages} running={s.running} busy={Boolean(s.running || s.background)} />
        <div ref={end} />
      </main>
      {finished && (
        <div className="reply-ready">
          <button type="button" onClick={showReply}><Character who={finished} />{NAME[finished]} is done <b aria-hidden="true">↓</b></button>
        </div>
      )}
      {terminalOpen && s.terminal && <ClaudeTerminal key={`terminal-${s.chatId}`} close={() => setTerminalOpen(false)} />}
      {s.error && <div className="banner bad">{s.error}</div>}
      {s.approval && (
        <section className="approval">
          <div className="row">{s.running && <Character who={s.running.agent} mood="waiting" />}<b>{s.approval.title}</b></div>
          <pre key={s.approval.id}>{s.approval.detail}</pre>
          <button onClick={() => api.answer(s.approval.id, false)}>Deny</button>
          <button className="primary" onClick={() => api.answer(s.approval.id, true)}>Approve</button>
        </section>
      )}
      {(noteAsked || (!s.running && !s.approval && noteUsed !== s.checkin?.at)) && (
        <CheckIn key={`checkin-${s.chatId}`} note={s.checkin} asked={noteAsked} close={() => setNoteAsked(false)}
          dismiss={() => { setNoteAsked(false); api.saveCheckin(s.chatId, null); }} save={(fields) => api.saveCheckin(s.chatId, fields)}
          use={(step) => { setText((t) => (t ? `${t}\n\n${step}` : step)); setNoteAsked(false); setNoteUsed(s.checkin.at); }} />
      )}
      <Composer s={s} replyTo={replyTo} cancelReply={() => setReplyTo(null)} agent={agent} setAgent={setAgent} text={text} setText={setText} images={images} setImages={setImages} attach={attach} dropping={dropping}
        paste={paste} send={send} queue={queue} canSend={canSend} cold={cold} coldSend={coldSend}
        terminalOpen={terminalOpen} toggleTerminal={() => setTerminalOpen((open) => !open)}
        open={(name) => ({ accounts: setAccountsOpen, models: setModelsOpen, efforts: setEffortsOpen, notes: setNotesOpen,
          saved: () => { showSaved(); setBoardOpen(false); setProfileTab('Preferences'); setProfileOpen(true); } })[name](true)} />
      {searchOpen && <Search close={() => setSearchOpen(false)} pick={async (hit) => {
        setSearchOpen(false); setBoardOpen(false); setProfileOpen(false);
        const next = await api.openHit(hit.chatId);
        if (next.chatId === hit.chatId) setFound({ chatId: hit.chatId, index: hit.index });
      }} />}
      {modelsOpen && <Models s={s} agent={agent} close={() => setModelsOpen(false)} />}
      {effortsOpen && <Efforts s={s} agent={agent} close={() => setEffortsOpen(false)} />}
      {changesOpen && <Changes chatId={s.chatId} close={() => setChangesOpen(false)} />}
      {replayOpen && <Replay close={() => setReplayOpen(false)} />}
      {coldAsk && (
        <Dialog close={() => setColdAsk(false)} title="Send to a cold cache?">
          <p>{cold && coldText(cold)} Handoff notes and a fresh session are cheaper for a long chat.</p>
          <div className="row"><span className="grow" /><button onClick={() => setColdAsk(false)}>Don't send</button><button className="primary" onClick={sendNow}>Send anyway</button></div>
        </Dialog>
      )}
      {notesOpen && <Notes s={s} close={() => setNotesOpen(false)} />}
      {profilePages}
      {boardOpen && <Board s={s} close={() => setBoardOpen(false)}
        toChat={(card) => { const words = card.note ? `${card.title}\n\n${card.note}` : card.title; setText((t) => (t ? `${t}\n\n${words}` : words)); setBoardOpen(false); }} />}
    </div>
    <Panel s={s} open={panelOpen} smooth={panelSmooth} toggle={() => { setPanelSmooth(true); setPanelOpen((open) => !open); }} showChanges={() => setChangesOpen(true)} showReplay={() => setReplayOpen(true)} showFiles={toggleFiles} openGitHub={() => { setBoardOpen(false); setProfileTab('GitHub'); setProfileOpen(true); }} />
    {filesUsed === s.chatId && s.folder && <Editor key={`editor:${s.chatId}`} s={s} shown={filesShown} close={() => setFilesOpen(false)} term={termOpen} setTerm={setTermOpen} goto={goto?.chat === s.chatId ? goto : null} gone={() => setGoto(null)}
      findAsked={findAsked} findDone={() => setFindAsked(0)} />}
    {here && browserUsed === s.chatId && <Browser key={`browser:${s.chatId}`} s={s} shown={browserShown} goto={pageGoto?.chat === s.chatId ? pageGoto : null} close={toggleBrowser} chatsOpen={chatsOpen} toChat={() => setBrowserOpen(false)}
      toEditor={() => setFilesOpen(true)} toTerminal={() => { setFilesOpen(true); setTermOpen(true); }} />}
    {musicOpen && here && <MusicPage now={nowPlaying} />}
    </div>
    <ZoomBox {...zooming} />
    </div>
  );
}

createRoot(document.getElementById('root')).render(<CrashBoundary><App /><UpdateReady /><Questions /></CrashBoundary>);
