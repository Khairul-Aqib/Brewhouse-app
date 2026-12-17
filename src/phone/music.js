// The music remote: what is playing on your computer, search and your playlists. The sound stays on the computer.
// Uses the helpers from app.js. Everything from YouTube is put in as text, never as HTML.
const music = (() => {
  const DRAW = {
    prev: 'M6 5h2v14H6zM20 5v14L9 12z', next: 'M16 5h2v14h-2zM4 5v14l11-7z', pause: 'M7 5h4v14H7zM13 5h4v14h-4z', play: 'M8 5v14l11-7z',
    shuffle: 'M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5', repeat: 'm17 2 4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3',
    volume: 'M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7', muted: 'M11 5 6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6',
    down: 'm6 9 6 6 6-6', back: 'm15 18-6-6 6-6', check: 'm5 12 5 5L20 7', PC: 'M3 4h18v12H3zM8 20h8M12 16v4', Laptop: 'M5 5h14v10H5zM2 19h20',
  };
  // Set when this page was opened from another of your computers, to control the music here.
  const from = (() => {
    try {
      const url = new URL(new URLSearchParams(location.search).get('back'));
      return /^https?:$/.test(url.protocol) && (url.hostname.endsWith('.ts.net') || /^(100|127)(\.\d+){3}$/.test(url.hostname)) ? url.origin : null;
    } catch { return null; }
  })();
  async function goBack() {
    await post('/api/music', { op: 'pause' });
    location.href = `${from}/?phone`;
  }
  const FILLED = new Set(['prev', 'next', 'pause', 'play']);
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    if (!FILLED.has(name)) svg.setAttribute('class', 'line');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', DRAW[name] ?? DRAW.Laptop);
    svg.append(path);
    return svg;
  }
  function button(label, kind, run, ...children) {
    const node = make('button', { type: 'button', class: kind, 'aria-label': label }, ...children);
    node.onclick = run;
    return node;
  }
  const art = (url, kind = 'm-art') => (url ? make('img', { class: kind, src: `/api/music/art?u=${encodeURIComponent(url)}`, alt: '', loading: 'lazy' }) : make('span', { class: kind }));
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  let root = null, body, chip, mini, player, p = {};
  let now = null, computers = [], timer = null, offline = false;
  let view = { kind: 'home' }, asked = 0, typing = null;
  let tab = 'lyrics', words = { id: '', lines: [], plain: '' }, queue = { id: '', items: [], at: -1, when: 0 };
  let sheet = null, dragging = { seek: false, volume: false };

  const label = () => computers.find((c) => c.here)?.label ?? 'your computer';

  async function call(op, args, value) {
    const { data, error } = await post('/api/music', { op, args, value });
    if (error) throw new Error(error);
    return data.value;
  }
  function say(text) {
    const note = make('p', { class: 'm-toast', role: 'status' }, text);
    root.append(note);
    setTimeout(() => note.remove(), 3500);
  }
  async function act(op, value) {
    try { await call(op, undefined, value); } catch (e) { say(e.message); }
    look();
  }
  async function play(args) {
    say(`Starting on ${label()}…`);
    try { await call('play', args); } catch (e) { say(e.message); }
    look();
  }

  async function look() {
    clearTimeout(timer);
    if (!root || root.hidden) return;
    try {
      const answer = await fetch('/api/music');
      if (answer.status === 401) { leave(); return musicOnly ? load() : go(''); }
      if (!answer.ok) throw new Error();
      now = (await answer.json()).now;
      offline = false;
    } catch { offline = true; }
    paintPlaying();
    clearTimeout(timer);
    if (!document.hidden && root && !root.hidden) timer = setTimeout(look, 1000);
  }

  function build() {
    chip = button('Choose where music plays', 'm-chip', pickComputer);
    body = make('div', { class: 'm-body' });
    mini = make('div', { class: 'm-mini', hidden: '' });
    p.title = make('b', { class: 'm-title' });
    p.artist = make('span', { class: 'm-artist' });
    p.record = make('div', { class: 'm-record' }, make('img', { alt: '' }));
    p.seek = make('input', { type: 'range', min: '0', max: '0', value: '0', 'aria-label': 'Position in the song' });
    p.time = make('span', {}, '0:00');
    p.total = make('span', {}, '0:00');
    p.seek.oninput = () => { dragging.seek = true; p.time.textContent = mmss(p.seek.value); fill(p.seek); };
    p.seek.onchange = async () => { await act('seek', Number(p.seek.value)); dragging.seek = false; };
    p.volume = make('input', { type: 'range', min: '0', max: '1', step: '0.02', value: '1', 'aria-label': 'Volume' });
    p.volume.oninput = () => { dragging.volume = true; fill(p.volume); };
    p.volume.onchange = async () => { await act('volume', Number(p.volume.value)); dragging.volume = false; };
    p.mute = button('Mute', 'm-icon', () => act('mute'));
    p.shuffle = button('Shuffle', 'm-icon', () => act('shuffle'), icon('shuffle'));
    p.repeat = button('Repeat', 'm-icon', () => act('repeat'), icon('repeat'));
    p.play = button('Play or pause', 'm-play big', () => act('toggle'));
    p.tabs = make('div', { class: 'm-tabs' },
      ...[['lyrics', 'Lyrics'], ['next', 'Up next']].map(([key, name]) => { const b = button(name, '', () => { tab = key; queue.when = 0; paintTab(); }, name); b.dataset.tab = key; return b; }));
    p.tab = make('div', { class: 'm-tab' });
    p.chip = button('Choose where music plays', 'm-chip', pickComputer);
    player = make('section', { class: 'm-player', hidden: '', 'aria-label': 'Now playing' },
      make('div', { class: 'm-top' }, button('Close the player', 'm-icon', () => showPlayer(false), icon('down')), p.chip, make('i')),
      make('div', { class: 'm-stage' }, p.record), p.title, p.artist,
      p.seek, make('div', { class: 'm-times' }, p.time, p.total),
      make('div', { class: 'm-controls' }, p.shuffle, button('Previous', 'm-icon', () => act('previous'), icon('prev')), p.play, button('Next', 'm-icon', () => act('next'), icon('next')), p.repeat),
      make('div', { class: 'm-volume' }, p.mute, p.volume), p.tabs, p.tab);
    root = make('section', { id: 'music', hidden: '' }, make('div', { class: 'm-top' }, button('Back', 'm-icon', back, icon('back')), chip, make('i')), from && button('Back to your laptop’s chats', 'm-home', goBack, '‹ Back to your laptop’s chats'), body, mini, player);
    document.body.append(root);
  }
  const fill = (input) => input.style.setProperty('--f', `${(Number(input.value) / (Number(input.max) || 1)) * 100}%`);

  function back() {
    if (view.kind === 'list') return show(view.from);
    if (from) return goBack();
    go('');
  }
  function showPlayer(open) {
    player.hidden = !open;
    closable('music-player', open, () => showPlayer(false));
    paintPlaying();
  }

  function paintChip(node) {
    const key = `${label()}|${offline}`;
    if (node.dataset.key === key) return;
    node.dataset.key = key;
    node.replaceChildren(icon(label()), offline ? `Can’t reach ${label()}` : `Playing on ${label()}`, icon('down'));
  }
  function paintIcon(node, name) {
    if (node.dataset.icon === name) return;
    node.dataset.icon = name;
    node.replaceChildren(icon(name));
  }
  let miniKey = '';
  function paintPlaying() {
    paintChip(chip);
    paintChip(p.chip);
    mini.hidden = !now;
    const key = JSON.stringify(now && [now.title, now.artist, now.playing, now.videoId, Boolean(now.art), label()]);
    if (now && key !== miniKey) {
      miniKey = key;
      const cover = make('span', { class: now.playing ? 'm-record small spin' : 'm-record small' }, now.art ? make('img', { src: now.art, alt: '' }) : null);
      mini.replaceChildren(
        button('Open the player', 'm-mini-open', () => showPlayer(true), cover, make('span', { class: 'm-words' }, make('b', {}, now.title), make('small', {}, `${now.artist} · on ${label()}`))),
        button(now.playing ? 'Pause' : 'Play', 'm-play', () => act('toggle'), icon(now.playing ? 'pause' : 'play')),
        button('Next', 'm-icon', () => act('next'), icon('next')));
    }
    if (player.hidden) return;
    p.title.textContent = now ? now.title : 'Nothing playing';
    p.artist.textContent = now ? (now.ad ? 'Ad' : now.artist) : `Pick something to play on ${label()}`;
    const image = p.record.firstChild;
    if (image.getAttribute('src') !== (now?.art || null)) { if (now?.art) image.setAttribute('src', now.art); else image.removeAttribute('src'); }
    p.record.classList.toggle('spin', Boolean(now?.playing));
    paintIcon(p.play, now?.playing ? 'pause' : 'play');
    paintIcon(p.mute, now?.muted ? 'muted' : 'volume');
    p.mute.setAttribute('aria-label', now?.muted ? 'Unmute' : 'Mute');
    p.shuffle.classList.toggle('on', Boolean(now?.shuffle));
    p.repeat.classList.toggle('on', Boolean(now?.repeat));
    p.repeat.classList.toggle('one', now?.repeat === 'one');
    p.seek.max = String(now?.duration ?? 0);
    if (!dragging.seek) { p.seek.value = String(now?.time ?? 0); p.time.textContent = mmss(now?.time ?? 0); }
    p.total.textContent = mmss(now?.duration ?? 0);
    if (!dragging.volume) p.volume.value = String(now?.muted ? 0 : now?.volume ?? 1);
    fill(p.seek);
    fill(p.volume);
    paintTab();
  }

  let tabKey = '';
  function paintTab() {
    for (const b of p.tabs.children) b.classList.toggle('on', b.dataset.tab === tab);
    const id = now?.videoId ?? '';
    if (tab === 'lyrics') {
      if (id && words.id !== id && now.duration && !now.ad) {
        const mine = words = { id, lines: [], plain: '', loading: true };
        call('lyrics', { videoId: id, title: now.title, artist: now.artist, duration: now.duration })
          .then((found) => Object.assign(mine, found, { loading: false }), () => Object.assign(mine, { loading: false }))
          .then(() => { if (words === mine) paintTab(); });
      }
      const at = words.lines.findLastIndex((l) => l.at <= (now?.time ?? 0) + 0.5);
      const key = `l|${words.id}|${words.loading}|${words.lines.length}|${words.plain.length}|${Boolean(now)}`;
      if (key !== tabKey) {
        tabKey = key;
        p.tab.replaceChildren(...(words.lines.length ? words.lines.map((l) => make('p', { class: 'm-line' }, l.text || '♪'))
          : [make('p', { class: words.plain ? 'm-plain' : 'note' }, words.plain || (words.loading ? 'Looking for lyrics…' : now ? 'No lyrics for this song.' : ''))]));
      }
      if (words.lines.length) [...p.tab.children].forEach((node, i) => {
        const on = i === at;
        if (on && !node.classList.contains('on')) p.tab.scrollTo({ top: node.offsetTop - p.tab.offsetTop - p.tab.clientHeight / 3, behavior: 'smooth' });
        node.classList.toggle('on', on);
      });
      return;
    }
    if (now && (queue.id !== id || Date.now() - queue.when > 5000)) {
      const mine = queue = { ...queue, id, when: Date.now() };
      call('queue').then((found) => { if (queue === mine) { Object.assign(mine, found); paintTab(); } }, () => {});
    }
    const key = `q|${queue.at}|${JSON.stringify(queue.items.map((i) => i?.videoId))}`;
    if (key === tabKey) return;
    tabKey = key;
    p.tab.replaceChildren(...queue.items.flatMap((item, index) => (item ? [row(item, async () => {
      try { await call('jump', { index }); } catch (e) { say(e.message); }
      queue.when = 0;
    }, index === queue.at, false)] : [])));
  }

  function row(item, run, on = false, menu = item.kind === 'song') {
    const open = button(item.title, 'm-row-open', run, art(item.art, item.kind === 'artist' ? 'm-art round' : 'm-art'),
      make('span', { class: 'm-words' }, make('b', {}, item.title), make('small', {}, item.subtitle)), item.duration && make('em', {}, item.duration));
    const node = make('div', { class: on ? 'm-row on' : 'm-row' }, open, menu && button(`More for ${item.title}`, 'm-icon m-more', () => songMenu(item), '⋮'));
    if (menu) open.oncontextmenu = (e) => { e.preventDefault(); songMenu(item); }; // holding down, on Android
    return node;
  }
  const pick = (item) => {
    if (item.kind === 'song') return play(item.play ?? { videoId: item.videoId });
    show({ kind: 'list', item, from: view });
  };

  function close() {
    sheet?.remove();
    sheet = null;
    closable('music-sheet', false);
  }
  function openSheet(...children) {
    close();
    const card = make('div', { class: 'm-sheet' }, make('i', { class: 'm-grab' }), ...children);
    sheet = make('div', { class: 'm-dim' }, card);
    sheet.onclick = (e) => { if (e.target === sheet) close(); };
    root.append(sheet);
    closable('music-sheet', true, close);
  }
  function songMenu(item) {
    if (sheet) return;
    const option = (name, run) => button(name, 'm-option', async () => { close(); try { await run(); } catch (e) { say(e.message); } }, name);
    openSheet(make('div', { class: 'm-sheet-song' }, art(item.art), make('span', { class: 'm-words' }, make('b', {}, item.title), make('small', {}, item.subtitle))),
      option('Play now', () => play(item.play ?? { videoId: item.videoId })),
      ...[['Play next', true], ['Add to queue', false]].map(([name, next]) => option(name, async () => {
        if (!now) throw new Error('Nothing is playing yet. Play a song first.');
        await call('enqueue', { videoId: item.videoId, next });
        say(next ? 'Playing next' : 'Added to the queue');
        queue.when = 0;
      })));
  }

  async function findComputers() {
    try {
      const answer = await fetch('/api/music/computers');
      if (answer.ok) computers = (await answer.json()).computers;
    } catch { /* asked again when the picker opens */ }
    paintPlaying();
  }
  function pickComputer() {
    const list = make('div', {});
    const fillList = () => list.replaceChildren(...computers.map((c) => {
      const node = button(c.label, c.here ? 'm-computer on' : 'm-computer', async () => {
        if (c.here) return close();
        // Music plays on one at a time, so this one is paused before going to the other.
        await post('/api/music', { op: 'pause' });
        location.href = c.url === from ? `${c.url}/?phone#music` : `${c.url}/?phone&music&back=${encodeURIComponent(location.origin)}#music`;
      }, icon(c.label), make('span', { class: 'm-words' }, make('b', {}, c.label),
        make('small', {}, c.here ? (now?.playing ? `${now.title} · ${now.artist}` : 'Not playing') : !c.online ? 'Off or asleep' : c.ready === false ? 'Brewhouse isn’t answering' : 'On · tap to switch')), c.here && icon('check'));
      node.disabled = !c.online || c.ready === false;
      return node;
    }));
    fillList();
    openSheet(make('b', { class: 'm-sheet-title' }, 'Play music on'), list, make('p', { class: 'note' }, 'Music plays on one at a time. Switching pauses the other.'));
    findComputers().then(fillList);
  }

  async function show(next) {
    view = next;
    const mine = ++asked;
    closable('music-list', view.kind === 'list', () => show(view.from));
    if (view.kind === 'home') {
      const input = make('input', { type: 'search', class: 'm-search', placeholder: 'Search songs, artists…', 'aria-label': 'Search songs, artists', maxlength: '300' });
      const results = make('div', { class: 'm-results' });
      input.value = view.query ?? '';
      input.oninput = () => {
        clearTimeout(typing);
        view.query = input.value;
        view.params = view.chip = undefined;
        typing = setTimeout(() => fillHome(results), 450);
      };
      input.onkeydown = (e) => { if (e.key === 'Enter') input.blur(); };
      body.replaceChildren(make('h2', {}, 'Music'), input, results);
      return fillHome(results);
    }
    const songs = make('div', { class: 'm-results' }, make('p', { class: 'note' }, 'Loading…'));
    body.replaceChildren(make('h2', {}, view.item.title), songs);
    try {
      const page = await call('browse', { browseId: view.item.browseId, params: view.item.params });
      if (mine !== asked) return;
      const all = page.header?.play && view.item.kind !== 'artist' ? [button('Play all', 'm-all', () => play(page.header.play), icon('play'), 'Play all')] : [];
      const found = page.sections.flatMap((s) => [s.title && make('h3', {}, s.title), ...s.items.filter((i) => i.kind !== 'category').map((i) => row(i, () => pick(i)))]).filter(Boolean);
      songs.replaceChildren(...all, ...(found.length ? found : [make('p', { class: 'note' }, 'Nothing here.')]));
    } catch (e) {
      if (mine === asked) songs.replaceChildren(make('p', { class: 'bad' }, e.message));
    }
  }

  async function fillHome(results) {
    const mine = ++asked;
    const query = view.query?.trim();
    const note = (text, kind = 'note') => results.replaceChildren(make('p', { class: kind }, text));
    note(query ? 'Searching…' : `Connecting to YouTube Music on ${label()}…`);
    try {
      if (!query) {
        const signedIn = await call('account');
        if (mine !== asked) return;
        if (!signedIn) return note(`Sign in to YouTube Music on ${label()} to see your playlists here. Search works without it.`);
        const page = await call('browse', { browseId: 'FEmusic_liked_playlists' });
        if (mine !== asked) return;
        const lists = page.sections.flatMap((s) => s.items).filter((i) => i.kind === 'playlist');
        return results.replaceChildren(make('h3', {}, 'YOUR PLAYLISTS'), ...(lists.length ? lists.map((i) => row(i, () => pick(i))) : [make('p', { class: 'note' }, 'No playlists yet.')]));
      }
      const page = await call('search', { query, ...(view.params && { params: view.params }) });
      if (mine !== asked) return;
      if (!view.params) view.chips = page.chips;
      const chips = ['Songs', 'Artists', 'Albums', 'Playlists'].flatMap((name) => {
        const found = view.chips?.find((c) => c.title === name || (name === 'Playlists' && c.title === 'Community playlists'));
        return found ? [button(name, view.chip === name ? 'on' : '', () => { view.params = view.chip === name ? undefined : found.params; view.chip = view.chip === name ? undefined : name; fillHome(results); }, name)] : [];
      });
      const items = page.sections.flatMap((s) => s.items).filter((i) => i.kind !== 'category');
      results.replaceChildren(make('div', { class: 'm-chips' }, ...chips), ...(items.length ? items.map((i) => row(i, () => pick(i))) : [make('p', { class: 'note' }, 'Nothing found.')]));
    } catch (e) {
      if (mine === asked) note(e.message, 'bad');
    }
  }

  function enter() {
    if (!root) build();
    if (!root.hidden) return;
    root.hidden = false;
    findComputers().then(() => { if (!root.hidden && view.kind === 'home' && !view.query) show(view); });
    show({ kind: 'home' });
    look();
  }
  function leave() {
    if (!root || root.hidden) return;
    root.hidden = true;
    clearTimeout(timer);
    close();
    closable('music-player', false);
    closable('music-list', false);
    player.hidden = true;
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && root && !root.hidden) look(); });
  return { enter, leave };
})();
