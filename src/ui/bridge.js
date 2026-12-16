// Runs in a browser instead of the PC's window. It gives the window the same connection it has on the PC
// (window.relaydesk), but every action goes to the laptop over the network. The server fills in the two lists below.
(() => {
  const CHANNELS = /*CHANNELS*/{}; // method name -> action name
  const LOCAL = /*LOCAL*/[]; // methods that only work on the laptop
  const PAGES = { 'claude-usage': 'https://claude.ai/settings/usage', 'claude-plans': 'https://claude.com/pricing',
    'codex-usage': 'https://chatgpt.com/codex/settings/usage', 'codex-plans': 'https://chatgpt.com/pricing' };

  // Names this page for the laptop, so a change is answered on this page's own stream.
  const me = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  let state = null; // the latest state, put together from the parts sent
  let upTo = 0; // the number of the last state message applied
  const listeners = { state: new Set(), ask: new Set(), screen: new Set(), shell: new Set() };
  const waiting = []; // { n, ok, no }: calls that return the state once the message with their number has arrived
  const firstState = [];

  // ---- a note over the top of the page
  let note = null;
  function say(text, link) {
    if (!text) { note?.remove(); note = null; return; }
    if (!note) {
      note = document.createElement('div');
      note.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:9999;padding:8px 16px;border-radius:999px;background:#e2a56c;color:#2a1710;font:600 13px system-ui,sans-serif;box-shadow:0 6px 24px #000a';
      document.body.append(note);
    }
    note.textContent = text;
    if (link) { const a = document.createElement('a'); a.href = link.href; a.textContent = ' ' + link.text; a.style.color = 'inherit'; note.append(a); }
  }

  // ---- sending actions
  function toBase64(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(out);
  }
  const encode = (key, value) => (value instanceof Uint8Array ? { __bytes: toBase64(value) } : value);

  async function rpc(channel, args) {
    let res;
    try {
      res = await fetch('/api/desk/rpc', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel, args, client: me }, encode) });
    } catch { throw new Error('Cannot reach your laptop.'); }
    if (res.status === 401) { say('This device is not paired.', { href: '/', text: 'Pair it' }); throw new Error('This device is not paired.'); }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'Your laptop could not do that.');
    if (typeof body.seq === 'number') return afterMessage(body.seq);
    return body.value;
  }

  // A call that changes things is answered with the number of the state message that follows it, so the answer
  // is the state as it is after the call, however the two travel.
  function afterMessage(n) {
    if (upTo >= n) return Promise.resolve({ ...state });
    return new Promise((ok, no) => waiting.push({ n, ok, no }));
  }

  // The keys typed into a terminal go one after another, so they cannot arrive out of order.
  const lines = new Map();
  function ordered(key, channel, before, text) {
    let line = lines.get(key);
    if (!line) lines.set(key, (line = { text: '', busy: false }));
    line.text += text;
    if (line.busy) return Promise.resolve();
    line.busy = true;
    (async () => {
      while (line.text) {
        const send = line.text;
        line.text = '';
        try { await rpc(channel, [...before, send]); } catch { /* a closed terminal */ }
      }
      line.busy = false;
    })();
    return Promise.resolve();
  }

  // ---- what the laptop sends
  function applyState(message) {
    const { seq, ...parts } = message;
    state = { ...(state ?? {}), ...parts };
    upTo = seq;
    for (let i = waiting.length - 1; i >= 0; i--) if (waiting[i].n <= seq) { waiting[i].ok({ ...state }); waiting.splice(i, 1); }
    while (firstState.length) firstState.pop()({ ...state });
    for (const fn of listeners.state) fn({ ...state });
  }

  let source = null;
  let lost = false;
  let boot = null; // which start of Brewhouse this page was loaded from
  function connect() {
    source = new EventSource(`/api/desk/events?c=${me}`);
    source.onopen = () => { upTo = 0; if (lost) { lost = false; say(''); } };
    source.onerror = () => {
      if (!lost) { lost = true; say('Reconnecting to your laptop…'); }
      for (const w of waiting.splice(0)) w.no(new Error('Lost touch with your laptop.'));
      // A browser gives up on a stream after some errors, such as being signed out.
      if (source.readyState !== EventSource.CLOSED) return;
      // A device removed on the laptop would only ever see an empty window, so it goes to where it can pair again.
      fetch('/api/me').then((res) => { if (res.status === 401) location.replace('/'); else setTimeout(connect, 3000); }, () => setTimeout(connect, 3000));
    };
    // After a restart the page may be older than the app, so it loads itself again. Unsaved text is kept.
    source.addEventListener('boot', (e) => { if (boot && boot !== e.data) location.reload(); boot = e.data; });
    source.addEventListener('state', (e) => applyState(JSON.parse(e.data)));
    source.addEventListener('alert', (e) => {
      const { title, body, chatId } = JSON.parse(e.data);
      // Not for the chat you are looking at.
      if (document.visibilityState === 'visible' && document.hasFocus() && state?.chatId === chatId) return;
      alerts.show(title, body, chatId);
    });
    source.addEventListener('ask', (e) => { const q = JSON.parse(e.data); for (const fn of listeners.ask) fn(q); });
    source.addEventListener('screen', (e) => { const { data } = JSON.parse(e.data); for (const fn of listeners.screen) fn(data); });
    source.addEventListener('shell', (e) => { const { id, n, data } = JSON.parse(e.data); for (const fn of listeners.shell) fn(id, n, data); });
  }

  const listen = (kind) => (fn) => { listeners[kind].add(fn); return () => listeners[kind].delete(fn); };

  // A notice in the window's own dialog rather than the browser's pop-up.
  const notice = (message, detail) => window.dispatchEvent(new CustomEvent('brewhouse-say', { detail: { message, detail } }));

  // ---- notifications on this computer, when an AI replies or waits for you
  const alerts = {
    on: () => typeof Notification !== 'undefined' && Notification.permission === 'granted' && localStorage.getItem('alerts') !== 'off',
    show: (title, body, chatId) => {
      if (!alerts.on()) return;
      const note = new Notification(title, { body, tag: chatId || title, icon: '/assets/icon.png' });
      note.onclick = () => { window.focus(); if (chatId) rpc('open-hit', [chatId]).catch(() => {}); note.close(); };
    },
    toggle: async () => {
      if (alerts.on()) { localStorage.setItem('alerts', 'off'); return; }
      if (typeof Notification === 'undefined' || (await Notification.requestPermission()) !== 'granted') {
        notice('Notifications are blocked', 'This browser is blocking them for Brewhouse. Allow them in the site settings, next to the address.');
        return;
      }
      localStorage.setItem('alerts', 'on');
      alerts.show('Brewhouse', 'Notifications are on for this computer.');
    },
  };

  // ---- choosing a folder on the laptop
  function chooseFolder() {
    return new Promise((done) => {
      const overlay = document.createElement('div');
      overlay.className = 'overlay';
      const box = document.createElement('div');
      box.className = 'dialog';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', 'Choose a project folder on your laptop');
      overlay.append(box);
      const close = (value) => { overlay.remove(); done(value); };
      overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(state ?? {}); });
      const press = (e) => { if (e.key === 'Escape') { window.removeEventListener('keydown', press, true); close(state ?? {}); } };
      window.addEventListener('keydown', press, true);
      const show = async (path) => {
        box.replaceChildren();
        const head = document.createElement('header');
        head.className = 'dialog-head';
        const title = document.createElement('div');
        title.className = 'grow';
        const h = document.createElement('h2');
        h.textContent = 'Choose a project folder';
        const sub = document.createElement('p');
        sub.textContent = 'Folders on your laptop';
        title.append(h, sub);
        head.append(title);
        box.append(head);
        let listing;
        try { listing = await rpc('browse', [path]); } catch (e) { listing = { error: e.message }; }
        if (listing.error) {
          const p = document.createElement('p');
          p.className = 'question';
          p.textContent = listing.error;
          box.append(p);
          if (path) { const back = document.createElement('button'); back.textContent = 'Back'; back.onclick = () => show(''); box.append(back); }
          return;
        }
        const here = document.createElement('p');
        here.className = 'question';
        here.textContent = listing.path || 'Pick a place to start';
        box.append(here);
        const list = document.createElement('div');
        list.style.cssText = 'max-height:340px;overflow:auto;display:flex;flex-direction:column;gap:2px;margin:6px 0 10px';
        const row = (label, to) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = label;
          b.style.cssText = 'text-align:left;border:0;background:transparent;padding:6px 10px;border-radius:8px;color:inherit;font:inherit';
          b.onmouseenter = () => { b.style.background = 'var(--card, #31231f)'; };
          b.onmouseleave = () => { b.style.background = 'transparent'; };
          b.onclick = () => show(to);
          list.append(b);
        };
        if (listing.path) row('↑  Up', listing.parent);
        for (const e of listing.entries) row((listing.path ? '📁  ' : '') + e.name, e.path);
        if (listing.more) { const m = document.createElement('p'); m.className = 'muted'; m.textContent = `${listing.more} more not listed`; list.append(m); }
        box.append(list);
        const bar = document.createElement('div');
        bar.className = 'row end';
        const cancel = document.createElement('button');
        cancel.textContent = 'Cancel';
        cancel.onclick = () => close(state ?? {});
        const use = document.createElement('button');
        use.className = 'primary';
        use.textContent = 'Open this folder';
        use.disabled = !listing.path;
        use.onclick = async () => {
          use.disabled = true;
          try { close(await rpc('open-folder-at', [listing.path])); } catch (e) { here.textContent = e.message; use.disabled = false; }
        };
        bar.append(cancel, use);
        box.append(bar);
      };
      document.body.append(overlay);
      show('');
    });
  }

  // ---- the connection the window uses
  const api = { remote: true, alerts };
  // A button hands its click to the action. In the app preload.cjs leaves that behind; here it is dropped too, as it
  // cannot be sent.
  const isClick = (value) => Boolean(value?.nativeEvent) || (typeof Event !== 'undefined' && value instanceof Event);
  for (const [name, channel] of Object.entries(CHANNELS)) api[name] = (...args) => rpc(channel, isClick(args[0]) ? [] : args);
  const nope = async () => { notice('Only on your laptop', 'Pairing, phone settings, sign-ins and picking pictures are done on the laptop itself.'); return state ? { ...state } : {}; };
  for (const name of LOCAL) api[name] = nope;
  Object.assign(api, {
    getState: () => (state ? rpc('state', []) : new Promise((ok) => firstState.push(ok))),
    onState: (fn) => { listeners.state.add(fn); },
    onAsk: (fn) => { listeners.ask.add(fn); },
    onScreen: listen('screen'),
    onShell: listen('shell'),
    copy: async (text) => { try { await navigator.clipboard.writeText(String(text)); } catch { /* not allowed */ } },
    openPage: async (key) => { if (Object.hasOwn(PAGES, key)) window.open(PAGES[key], '_blank', 'noopener'); },
    chooseFolder,
    shellInput: (chatId, n, data) => ordered(`shell:${chatId}:${n}`, 'shell-input', [chatId, n], data),
    terminalInput: (data) => ordered('terminal', 'terminal-input', [], data),
  });
  window.relaydesk = Object.freeze(api);
  connect();
})();
