// The phone page. Everything from chats is put in as text, never as HTML.
const NAMES = { user: 'You', claude: 'Latte', codex: 'Mocha', agy: 'Matcha', app: 'Espresso' };
const AI = { claude: 'Claude', codex: 'Codex', agy: 'Gemini' };
const PICTURE = { claude: 'latte', codex: 'mocha', agy: 'matcha' };
const $ = (id) => document.getElementById(id);

function make(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  node.append(...children.filter(Boolean));
  return node;
}
const picture = (who, mood = 'idle') => make('img', { src: `/characters/${PICTURE[who] ?? 'espresso'}-${mood}.png`, alt: '' });
const time = (at) => (at ? new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const minutes = (since) => { const s = Math.max(0, Math.round((Date.now() - since) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

let shown = ''; // what is on screen, so that it is only redrawn when something changed
let timer = null;
let turn = 0; // a reply that arrives after you moved on is thrown away
let writing = null; // where the message box sends: { key, project, chat, agent, running }
let asked = ''; // the request in the sheet
const drafts = new Map(readDrafts()); // half-written messages, per chat, kept when the app closes
// Kept apart from the whole window's drafts, which share this browser's storage on a computer and are shaped
// differently. Drafts saved under the old shared name are read once, if they are the phone's.
function readDrafts() {
  try {
    const kept = JSON.parse(localStorage.getItem('phone-drafts') ?? localStorage.getItem('drafts'));
    return Array.isArray(kept) ? kept : [];
  } catch { return []; }
}
const keepDraft = (key, text) => {
  if (text) drafts.set(key, text);
  else drafts.delete(key);
  localStorage.setItem('phone-drafts', JSON.stringify([...drafts]));
};
const picked = new Map(); // who each chat asks
const held = new Map(); // attachments waiting to be sent, per chat: { name, data (base64), size }

function header(title, sub, back) {
  $('title').textContent = title;
  $('sub').textContent = sub;
  $('back').hidden = back === undefined;
  $('logo').hidden = back !== undefined;
  $('back').onclick = () => go(back);
  $('ring').hidden = true;
  $('checkin').hidden = true;
  $('refresh').hidden = true;
  // What only the home screen has.
  $('more').hidden = true;
  $('open-music').hidden = true;
  $('dock').hidden = true;
  $('logo').src = '/characters/espresso-idle.png';
  $('sub').className = '';
}

// Loads the page again, so it also picks up a newer version of the app without closing it.
$('refresh').onclick = () => { $('refresh').classList.add('spin'); location.reload(); };

// ----- How much of each AI's limits is used: a ring at the top of a chat, as on the PC. -----

const HIGH = 60;
let usage = {};
function paintUsage() {
  const agent = writing?.agent;
  if (!agent) return;
  const percent = usage[agent]?.[0]?.[1];
  const ring = $('ring');
  ring.hidden = false;
  ring.textContent = percent === undefined ? '–' : `${Math.round(percent)}%`;
  ring.style.setProperty('--p', `${percent ?? 0}%`);
  ring.classList.toggle('high', percent >= HIGH);
  ring.title = `${NAMES[agent]}: usage limits`;
  fillUsage();
}
function fillUsage() {
  $('usage').replaceChildren(...Object.keys(AI).map((who) => make('div', {},
    make('p', { class: 'who' }, picture(who), make('b', {}, NAMES[who])),
    ...(usage[who]?.length ? usage[who].map(([label, used, resets]) => make('p', { class: used >= HIGH ? 'meter high' : 'meter' },
      make('span', {}, label.replace(/ limit$/, '')), make('progress', { max: '100', value: String(used), 'aria-label': label }), make('span', {}, `${Math.round(used)}%`),
      resets && make('small', {}, resets)))
      : [make('p', { class: 'meter' }, 'Not known yet.')]))));
}
function showUsage(open) {
  $('usage').hidden = !open;
  closable('usage', open, () => showUsage(false));
  $('ring').setAttribute('aria-expanded', String(open));
}
$('ring').onclick = () => showUsage($('usage').hidden);
const showMenu = (open) => { $('menu').hidden = !open; closable('menu', open, () => showMenu(false)); $('more').setAttribute('aria-expanded', String(open)); };
$('more').onclick = () => { showUsage(false); showMenu($('menu').hidden); };
// A tap elsewhere closes what is open. The path is used, as a tapped button may have been redrawn by now.
document.addEventListener('click', (e) => {
  const on = (test) => e.composedPath().some((node) => node instanceof Element && node.matches(test));
  if (!on('#usage, #ring, .barista')) showUsage(false);
  if (!on('#menu, #more')) showMenu(false);
});
window.addEventListener('hashchange', () => { showUsage(false); showMenu(false); });

// ----- Going back. Chat → its project's chats → home, however you got there. -----

const level = (hash) => { const [kind, id] = hash.split('/'); return !kind ? 0 : kind === 'c' || (kind === 'n' && id) ? 2 : 1; };
const above = (hash) => { const [kind, id, project] = hash.split('/'); return level(hash) < 2 ? '' : `p/${kind === 'c' ? project : id}`; };
const address = (hash) => (hash ? `#${hash}` : location.pathname + location.search);
const here = () => location.hash.slice(1);
let at = here(); // the screen you are on
let afterBack = null; // what to do once a step back has happened

function arrived() {
  at = here();
  dispatchEvent(new HashChangeEvent('hashchange'));
}
// Keeps the history as the way back: home, then a project, then a chat. Going sideways replaces the last step.
function go(hash) {
  if (afterBack) return; // still stepping back from the last press; a second one would go too far
  const from = history.state?.level ?? 0;
  const to = level(hash);
  if (to < from) {
    afterBack = () => { history.replaceState({ level: to }, '', address(hash)); at = hash; };
    return history.go(to - from);
  }
  if (to === from) history.replaceState({ level: to }, '', address(hash));
  else {
    if (to - from > 1) history.pushState({ level: 1 }, '', address(above(hash)));
    history.pushState({ level: to }, '', address(hash));
  }
  arrived();
}
window.addEventListener('popstate', (e) => {
  if (afterBack) { const next = afterBack; afterBack = null; return next(); }
  if (!e.state) { // something else changed the address, such as a tapped notification
    const wanted = here();
    afterBack = () => go(wanted);
    return history.back();
  }
  // The phone's back button: land one step up from where you were, not on whatever you happened to see before.
  if (e.state.level < level(at)) {
    const want = e.state.level ? above(at) : '';
    if (here() !== want) history.replaceState(e.state, '', address(want));
  }
  at = here();
});
document.addEventListener('click', (e) => {
  const link = e.target.closest?.('a[href^="#"]');
  if (!link) return;
  e.preventDefault();
  go(link.getAttribute('href').slice(1));
});
// The phone's back button shuts an open picture or menu first, where the browser can tell us.
const closers = new Map();
function closable(name, open, shut) {
  if (!window.CloseWatcher || (open && closers.has(name))) return;
  closers.get(name)?.destroy();
  closers.delete(name);
  if (!open) return;
  const watcher = new CloseWatcher();
  watcher.onclose = () => { closers.delete(name); shut(); };
  closers.set(name, watcher);
}

// Opened straight on a chat or a project: put the screens above it underneath.
if (!history.state) {
  const start = here();
  history.replaceState({ level: 0 }, '', address(''));
  if (start) go(start);
}

// ----- Movement. It plays when you go somewhere or something arrives, never for a redraw of the same thing. -----

const still = matchMedia('(prefers-reduced-motion: reduce)');
const EASE = 'cubic-bezier(.23, 1, .32, 1)';
function arrive(node, x, y, delay = 0, duration = 240) {
  node.animate([{ opacity: 0, transform: still.matches ? 'none' : `translate(${x}px, ${y}px)` }, { opacity: 1, transform: 'none' }],
    { duration, delay, easing: EASE, fill: 'backwards' });
}
const depth = (name) => (name === 'home' ? 0 : name.startsWith('c') ? 2 : 1);
let screen = ''; // the screen last drawn; unlike "shown" it is kept when a redraw is forced
const messages = () => $('main').querySelectorAll('.turn, .msg.me');

// The first part of "key" names the screen. A chat opens at its end and stays there while you are at the end.
function draw(key, nodes, toEnd) {
  if (key === shown) return;
  const main = $('main');
  const name = key.split('|')[0];
  const sameScreen = screen === name;
  const had = sameScreen && name.startsWith('c') ? messages().length : null;
  const atEnd = main.scrollHeight - main.scrollTop - main.clientHeight < 60;
  const was = main.scrollTop;
  shown = key;
  if (!sameScreen) { stick = true; touched = false; $('down').classList.remove('new'); }
  main.replaceChildren(...nodes.filter(Boolean));
  main.scrollTop = toEnd && (!sameScreen || atEnd) ? main.scrollHeight : sameScreen ? was : 0;
  if (had !== null) [...messages()].slice(had).forEach((node) => arrive(node, 0, 14));
  if (had !== null && messages().length > had && !atEnd) $('down').classList.add('new'); // something came in below
  paintDown();
  if (sameScreen) return;
  const from = screen;
  screen = name;
  if (name === 'home') {
    // The parts of the home screen settle in one after another, and the usage rings fill.
    [...main.children].forEach((node, i) => arrive(node, 0, 14, Math.min(i, 7) * 45, 300));
    if (!still.matches) for (const ring of main.querySelectorAll('.gauge')) ring.animate([{ '--p': '0%' }, { '--p': ring.style.getPropertyValue('--p') }], { duration: 700, delay: 120, easing: EASE, fill: 'backwards' });
  } else if (from) arrive(main, depth(name) < depth(from) ? -28 : 28, 0); // forwards from the right, back from the left
}

// A chat stays on its newest message while you are there, also when a picture finishes loading or the
// keyboard takes part of the screen.
let stick = true;
let touched = false; // until you move it yourself, a chat you have just opened stays at the bottom
const below = () => { const m = $('main'); return m.scrollHeight - m.scrollTop - m.clientHeight; };
// The arrow that takes you back to the latest message, once you have scrolled up.
function paintDown() {
  $('down').hidden = !/^c[^|]*\|/.test(shown) || below() < 200;
  if (below() < 60) $('down').classList.remove('new');
}
const toLatest = () => { if (stick && shown.startsWith('c')) $('main').scrollTop = $('main').scrollHeight; paintDown(); };
$('main').addEventListener('scroll', () => { if (touched) stick = below() < 60; paintDown(); });
for (const event of ['touchstart', 'wheel', 'mousedown']) $('main').addEventListener(event, () => { touched = true; }, { passive: true });
$('down').onclick = () => {
  stick = true;
  touched = false;
  $('main').scrollTo({ top: $('main').scrollHeight, behavior: still.matches ? 'auto' : 'smooth' });
};
$('main').addEventListener('load', toLatest, true);
new ResizeObserver(toLatest).observe($('main'));

async function post(path, body) {
  const answer = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  const data = await answer?.json().catch(() => null);
  return answer?.ok ? { data } : { error: data?.error ?? 'Your PC did not answer.' };
}

// ----- The message box. It stays put while the chat above it is redrawn. -----

// A text box cannot colour part of its words, so while a name is mentioned the same words are drawn behind it.
function paintText() {
  const box = $('text');
  const parts = mentions(box.value);
  const coloured = parts.some((part) => typeof part !== 'string');
  $('behind').hidden = !coloured;
  box.classList.toggle('see-through', coloured);
  if (!coloured) return;
  $('behind').replaceChildren(...parts, '\n');
  $('behind').style.width = `${box.clientWidth}px`;
  $('behind').scrollTop = box.scrollTop;
}
function paintComposer(notice = '', bad = false) {
  if (!writing) return;
  paintText();
  const { agent, running, blocked } = writing;
  $('chip').replaceChildren(picture(agent), `${NAMES[agent]}${running ? '' : ' ▾'}`);
  $('chip').disabled = running || Boolean(blocked);
  $('text').placeholder = running ? `Queue a message for ${NAMES[agent]}` : `Message ${NAMES[agent]}`;
  $('text').disabled = Boolean(blocked);
  $('send').disabled = Boolean(blocked) || !canSend();
  $('attach').disabled = Boolean(blocked);
  showHeld();
  paintSaved();
  $('stop').hidden = !running;
  $('send').hidden = running && !canSend();
  $('said').textContent = blocked || notice;
  $('said').className = bad ? 'bad' : '';
}

// Saved messages, listed above the box while it holds / and part of a name. A tap puts /name in the box, and the
// PC sends the whole message in its place. A name typed in full shuts the list, as on the PC.
let listed = ''; // what the list shows, so that looking again for news does not redraw it under your finger
function paintSaved() {
  const typed = $('text').value;
  const query = typed.slice(1).toLowerCase();
  const all = writing?.saved ?? [];
  const found = !writing || writing.blocked || !typed.startsWith('/') || typed.includes('\n') || all.some((s) => s.name.toLowerCase() === query.trimEnd())
    ? [] : all.filter((s) => s.name.toLowerCase().includes(query));
  $('slash').hidden = !found.length;
  const next = JSON.stringify(found);
  if (next === listed) return;
  listed = next;
  $('slash').replaceChildren(...found.map((s) => {
    const row = make('button', { type: 'button' }, make('b', {}, `/${s.name}`), make('span', {}, s.text));
    row.onmousedown = (e) => e.preventDefault(); // the keyboard stays up
    row.onclick = () => { $('text').value = `/${s.name}`; $('text').oninput(); };
    return row;
  }));
}

const heldNow = () => held.get(writing?.key) ?? [];
const canSend = () => Boolean($('text').value.trim() || heldNow().length);
function showHeld() {
  $('attached').replaceChildren(...heldNow().map((file, i) => {
    const drop = () => { held.set(writing.key, heldNow().filter((_, n) => n !== i)); paintComposer(writing.problem, Boolean(writing.problem)); };
    // A picture shows as itself, to check it is the right one. Other files show their name.
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
      const remove = make('button', { type: 'button', class: 'named', 'aria-label': `Remove ${file.name}` }, `${file.name} ✕`);
      remove.onclick = drop;
      return remove;
    }
    const src = `data:${file.type};base64,${file.data}`;
    const look = make('button', { type: 'button', class: 'look', 'aria-label': `View ${file.name}` }, make('img', { src, alt: file.name }));
    look.onclick = () => view(src, file.name);
    const remove = make('button', { type: 'button', class: 'drop', 'aria-label': `Remove ${file.name}` }, '✕');
    remove.onclick = drop;
    return make('span', { class: 'thumb' }, look, remove);
  }));
}

// A photo straight from the camera is bigger than the AIs take, so large pictures are made smaller here.
async function smaller(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size < 3 * 1024 * 1024) return file;
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 2200 / Math.max(image.width, image.height));
  const canvas = make('canvas', { width: String(Math.round(image.width * scale)), height: String(Math.round(image.height * scale)) });
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
  return new File([blob], file.name.replace(/\.\w+$/, '.jpg'), { type: 'image/jpeg' });
}
const base64 = (file) => new Promise((done, fail) => {
  const reader = new FileReader();
  reader.onload = () => done(String(reader.result).split(',')[1]);
  reader.onerror = fail;
  reader.readAsDataURL(file);
});

$('attach').onclick = () => $('files').click();
$('files').onchange = async () => {
  const to = writing;
  const chosen = [...$('files').files];
  $('files').value = '';
  to.problem = '';
  for (const original of chosen) {
    const list = held.get(to.key) ?? [];
    try {
      const file = await smaller(original);
      if (list.length >= 10) to.problem = 'A message can have up to 10 attachments.'; // the same as core/attachLimit.js
      else if (list.reduce((n, f) => n + f.size, file.size) > 12 * 1024 * 1024) to.problem = 'Attachments can be up to 12 MB together from the phone.';
      else held.set(to.key, [...list, { name: file.name, type: file.type, size: file.size, data: await base64(file) }]);
    } catch { to.problem = `${original.name} could not be read.`; }
  }
  if (writing === to) paintComposer(to.problem, Boolean(to.problem));
};

function openComposer(next) {
  const moved = writing?.key !== next.key;
  if (moved) {
    if (writing) drafts.set(writing.key, $('text').value);
    $('text').value = drafts.get(next.key) ?? '';
    closePicker();
    writing = { problem: '' };
  }
  Object.assign(writing, next);
  $('composer').hidden = false;
  paintComposer(writing.problem || next.notice, Boolean(writing.problem));
}

function hideComposer() {
  if (writing) drafts.set(writing.key, $('text').value);
  writing = null;
  $('composer').hidden = true;
  $('later').hidden = true;
}

function closePicker() {
  $('picker').hidden = true;
  closable('picker', false);
  $('chip').setAttribute('aria-expanded', 'false');
}

$('chip').onclick = () => {
  if (!$('picker').hidden) return closePicker();
  $('picker').replaceChildren(...Object.keys(AI).map((who) => {
    const row = make('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(writing.agent === who) },
      picture(who), make('span', {}, make('b', {}, NAMES[who]), make('small', {}, AI[who])), writing.agent === who && make('i', {}, '✓'));
    row.onclick = () => { picked.set(writing.key, who); writing.agent = who; closePicker(); paintComposer(); paintUsage(); load(); };
    return row;
  }));
  $('picker').hidden = false;
  closable('picker', true, closePicker);
  $('chip').setAttribute('aria-expanded', 'true');
};
$('text').onscroll = () => { $('behind').scrollTop = $('text').scrollTop; };
// "@latte " becomes "@Latte " once something follows the name. The cursor stays where it was.
function capitalise(box) {
  const next = box.value.replace(/(?<![\w@.`])@(latte|mocha|mat?cha)(?=[^\w-])/gi, (_, who) => ({ latte: '@Latte', mocha: '@Mocha' }[who.toLowerCase()] ?? '@Matcha'));
  if (next === box.value) return;
  const at = box.selectionStart + next.length - box.value.length;
  box.value = next;
  box.setSelectionRange(at, at);
}
$('text').oninput = (event) => {
  if (!event?.isComposing) capitalise($('text'));
  // Starting with @Mocha picks Mocha, so you can see where it will go.
  const name = /^\s*@(latte|mocha|mat?cha)(?![\w-])/i.exec($('text').value)?.[1].toLowerCase();
  const who = name && { latte: 'claude', mocha: 'codex', matcha: 'agy', macha: 'agy' }[name];
  if (who && !writing.running && writing.agent !== who) { picked.set(writing.key, who); writing.agent = who; paintComposer(); paintUsage(); }
  writing.problem = ''; keepDraft(writing.key, $('text').value); paintText(); paintSaved(); $('send').disabled = !canSend(); $('send').hidden = writing.running && !canSend();
};
$('send').onclick = async () => {
  const to = writing;
  const text = $('text').value;
  const files = heldNow().map(({ name, data }) => ({ name, data }));
  if (!canSend()) return;
  $('send').disabled = true;
  to.problem = '';
  stick = true;
  const { data, error } = await post('/api/send', { project: to.project, chat: to.chat, agent: to.agent, text, files });
  if (error) { to.problem = error; return paintComposer(error, true); }
  if (writing === to) { $('text').value = ''; paintText(); paintSaved(); $('send').hidden = to.running; }
  keepDraft(to.key, '');
  held.delete(to.key);
  if (writing === to) showHeld();
  if (to.chat) load(); else go(`c/${data.chat}/${to.project}`);
};
$('stop').onclick = async () => { await post('/api/stop', { chat: writing.chat }); load(); };

// ----- A request waiting for your answer, shown whole before you can answer it. -----

function sheet(chatId, running, approval) {
  const box = $('sheet');
  box.hidden = !approval;
  if (!approval) { asked = ''; return; }
  $('composer').hidden = true;
  if (asked === approval.id) return;
  asked = approval.id;
  const problem = make('p', { class: 'bad' });
  const answer = (allow, label, kind) => {
    const button = make('button', { type: 'button', class: kind }, label);
    button.onclick = async () => {
      for (const b of box.querySelectorAll('button')) b.disabled = true;
      const { error } = await post('/api/answer', { chat: chatId, id: approval.id, allow });
      if (error) { problem.textContent = error; for (const b of box.querySelectorAll('button')) b.disabled = false; }
      load();
    };
    return button;
  };
  box.replaceChildren(
    make('div', { class: 'line' }, picture(running?.agent, 'waiting'), make('b', {}, approval.title)),
    make('pre', {}, approval.detail), make('p', {}, approval.cut ? 'Too long to show here. Approve it on your PC.' : ''), problem,
    make('div', { class: 'answers' }, answer(false, 'Deny', 'no'), !approval.cut && answer(true, 'Approve', 'yes')));
}

// ----- Screens. -----

const STATUS = { needs: 'Waiting', working: 'Working', done: 'New reply', failed: 'Did not finish' };
// The project's own logo, or its first letter.
function badge({ id, name, logo }) {
  const letter = () => make('span', { class: 'badge' }, name.slice(0, 1).toUpperCase());
  if (!logo) return letter();
  const image = make('img', { class: 'logo', src: `/api/logo/${id}?v=${encodeURIComponent(logo)}`, alt: '' });
  image.onerror = () => image.replaceWith(letter());
  return image;
}
function projectRow(p) {
  const who = NAMES[p.agent];
  const says = { needs: `${who} is waiting for you`, working: `${who} is working…`, done: `${who} has replied`, failed: `${who}’s run did not finish` }[p.status]
    ?? (p.updatedAt ? time(p.updatedAt) : 'Resting');
  return make('a', { class: p.status === 'needs' ? 'row needs' : 'row', href: `#p/${p.id}` },
    badge(p), make('div', {}, make('b', {}, p.name), make('small', {}, says)), p.status && make('span', { class: 'pill' }, STATUS[p.status]));
}

// Chrome offers to install the page when it is served securely.
let install = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); install = e; shown = ''; load(); });
window.addEventListener('appinstalled', () => { install = null; shown = ''; load(); });
function installButton() {
  if (!install) return null;
  const button = make('button', { type: 'button', class: 'install' }, 'Install Brewhouse on this phone');
  button.onclick = () => { install.prompt(); install = null; };
  return button;
}

// ----- Notifications. The phone asks for them with a tap, and they arrive even with the app closed. -----

const canPush = window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
let pushing = null; // null until known
let pushProblem = '';

const publicKey = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

// Also tells the PC again about notifications already on, in case it was paired anew since.
async function checkPush() {
  const sub = Notification.permission === 'granted' ? await (await navigator.serviceWorker.ready).pushManager.getSubscription() : null;
  pushing = Boolean(sub) && !(await post('/api/push', sub.toJSON())).error;
}

async function setPush(on) {
  pushProblem = '';
  try {
    const registration = await navigator.serviceWorker.ready;
    if (!on) {
      await (await registration.pushManager.getSubscription())?.unsubscribe();
      await post('/api/push', { off: true });
      pushing = false;
    } else {
      if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked for Brewhouse. Allow them in your phone’s settings.');
      const { key } = await (await fetch('/api/push-key')).json();
      const sub = await registration.pushManager.getSubscription() ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey(key) });
      const { error } = await post('/api/push', sub.toJSON());
      if (error) throw new Error(error);
      pushing = true;
    }
  } catch (e) { pushProblem = e.message || 'Notifications could not be turned on.'; }
  load();
}

function pushButton() {
  if (!canPush) return null;
  if (pushing === null) { pushing = false; checkPush().then(load, () => {}); }
  const button = make('button', { type: 'button', class: pushing ? 'quiet' : 'install' }, pushing ? 'Notifications are on · Turn off' : 'Turn on notifications');
  button.onclick = () => { button.disabled = true; setPush(!pushing); };
  return button;
}

// A device paired with full access can use the whole window. A computer is sent straight there; add ?phone to stay.
let fullAccess = false;
let pcName = ''; // the computer this page is talking to
let askedAccess = false; // once is enough; a device's level only changes by pairing again
async function checkAccess() {
  try {
    const me = await (await fetch('/api/me')).json();
    fullAccess = me.access === 'full';
    pcName = me.name ?? '';
    if (fullAccess && !location.search.includes('phone') && matchMedia('(min-width: 900px) and (pointer: fine)').matches) location.replace('/desk');
    else { shown = ''; }
  } catch { /* tried again with the next look */ }
}

// Two taps, so that it is not done by a slip. The page finds the PC again by itself.
let restart = ''; // '', 'sure', 'going'
let restartProblem = '';
function restartButton() {
  const button = make('button', { type: 'button', class: 'quiet' }, restart === 'going' ? 'Restarting…' : restart === 'sure' ? 'Tap again to restart' : 'Restart Brewhouse');
  const to = (next, problem = '') => { restart = next; restartProblem = problem; shown = ''; load(); };
  button.disabled = restart === 'going';
  button.onclick = async () => {
    if (restart !== 'sure') {
      to('sure');
      setTimeout(() => { if (restart === 'sure') to(''); }, 5000);
      return;
    }
    to('going');
    const { error } = await post('/api/restart', {});
    if (error) to('', error);
    else setTimeout(() => to(''), 10000);
  };
  return button;
}

// One of the three at the top: a ring of how much is used, and whether it is free. Tap for all the limits.
function barista(who, projects) {
  const mine = projects.filter((p) => p.agent === who);
  const state = mine.some((p) => p.status === 'needs') ? 'Waiting' : mine.some((p) => p.status === 'working') ? 'Working' : 'Free';
  const percent = usage[who]?.[0]?.[1];
  const ring = make('span', { class: percent >= HIGH ? 'gauge high' : 'gauge' }, picture(who, { Waiting: 'waiting', Working: 'working' }[state] ?? 'idle'));
  ring.style.setProperty('--p', `${percent ?? 0}%`);
  const button = make('button', { type: 'button', class: state === 'Free' ? 'barista' : 'barista busy' }, ring,
    make('b', {}, NAMES[who]), make('small', {}, state), make('small', {}, percent === undefined ? 'Usage unknown' : `${Math.round(percent)}% used`));
  button.onclick = () => { showMenu(false); fillUsage(); showUsage($('usage').hidden); };
  return button;
}
const needsCard = (p) => make('div', { class: 'need' },
  make('div', {}, badge(p), make('div', {}, make('b', {}, p.name), make('small', {}, `${NAMES[p.agent] ?? 'An AI'} is waiting for you`))),
  make('a', { href: p.chat ? `#c/${p.chat}/${p.id}` : `#p/${p.id}` }, 'See what it wants'));
const STATE = { working: 'Working…', done: 'New reply', failed: 'Did not finish' };
const tile = (p) => make('a', { class: p.status ? 'tile news' : 'tile', href: `#p/${p.id}` },
  badge(p), make('b', {}, p.name), p.status && make('small', {}, STATE[p.status]));

let menuShown = '';
// What is used now and then: notifications, the whole window and restarting.
function paintMenu() {
  const key = `${pushing}|${pushProblem}|${fullAccess}|${restart}|${restartProblem}|${Boolean(install)}`;
  if (key === menuShown) return;
  menuShown = key;
  $('menu').replaceChildren(...[
    installButton(),
    pushButton(),
    fullAccess && make('a', { class: 'quiet', href: '/desk' }, 'Open the whole window'),
    fullAccess && restartButton(),
    fullAccess && restartProblem && make('p', { class: 'bad' }, restartProblem),
    !canPush && !fullAccess && !install && make('p', { class: 'note' }, 'Nothing more here.'),
  ].filter(Boolean));
}

function home({ projects, usage: used = {} }) {
  if (!askedAccess) { askedAccess = true; checkAccess(); }
  usage = used;
  header('Brewhouse', `Connected to ${pcName || 'your PC'}`);
  $('sub').className = 'live';
  $('logo').src = '/characters/latte-idle.png';
  $('refresh').hidden = false;
  $('more').hidden = false;
  $('open-music').hidden = typeof music !== 'object'; // not served until Brewhouse has restarted after an update
  $('dock').hidden = false;
  paintMenu();
  if (!$('usage').hidden) fillUsage();
  const needs = projects.filter((p) => p.status === 'needs');
  const rest = projects.filter((p) => p.status !== 'needs');
  // Your own projects, the latest first; each group of the side bar as icons under its name.
  const loose = rest.filter((p) => !p.group).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const groups = [...new Set(rest.map((p) => p.group).filter(Boolean))];
  draw(`home|${JSON.stringify(projects)}|${JSON.stringify(used)}|${Boolean(install)}|${pushing}|${pushProblem}`, [
    // Until notifications are set up they are offered here; after that they live in the menu.
    installButton(),
    pushing === false && pushButton(),
    pushProblem && make('p', { class: 'bad' }, pushProblem),
    make('div', { class: 'crew' }, ...Object.keys(AI).map((who) => barista(who, projects))),
    ...needs.map(needsCard),
    loose.length && make('h3', {}, 'RECENT'), loose.length && make('div', { class: 'plist' }, ...loose.map(projectRow)),
    ...groups.flatMap((name) => [make('h3', { class: 'group' }, name), make('div', { class: 'tiles' }, ...rest.filter((p) => p.group === name).map(tile))]),
    !projects.length && make('p', { class: 'note' }, 'No projects yet. Open a folder on your PC first.'),
  ]);
}

// The Board button: each project has its own.
function chooseBoard({ projects }) {
  header('Board', 'Which project?', '');
  draw(`boards|${JSON.stringify(projects)}`, projects.map((p) => make('a', { class: 'row', href: `#p/${p.id}/board` }, badge(p), make('div', {}, make('b', {}, p.name)))));
}

function chooseProject({ projects }) {
  header('New task', 'Which project?', '');
  draw(`n|${JSON.stringify(projects)}`, projects.map((p) => make('a', { class: 'row', href: `#n/${p.id}` }, badge(p), make('div', {}, make('b', {}, p.name)))));
}

function newTask(id, { name, trusted, first, saved }) {
  header(name, 'New task', '');
  draw(`n${id}|`, [make('p', { class: 'note' }, 'This starts a new chat in this project.')]);
  const key = `n${id}`;
  openComposer({ key, project: id, chat: null, agent: picked.get(key) ?? first ?? 'claude', running: false, saved, blocked: trusted ? '' : 'Trust this folder on your PC first.' });
}

// ----- A project: its chats, or its board. -----

const opened = new Set(); // cards and the completed list left open
let newCard = ''; // a to-do being typed
let boardProblem = '';

async function changeCard(project, change) {
  const { error } = await post('/api/board', { project, ...change });
  boardProblem = error ?? '';
  if (!error && change.add !== undefined) newCard = '';
  shown = `${shown.split('|')[0]}|`; // draw again, also when nothing changed
  load();
}

function card(project, c) {
  const to = (label, stage) => {
    const button = make('button', { type: 'button' }, label);
    button.onclick = () => { button.disabled = true; opened.delete(c.id); changeCard(project, { move: c.id, stage }); };
    return button;
  };
  const ask = make('button', { type: 'button', class: 'ask' }, 'Ask an AI');
  // Starts a new task with the card written in, for you to send.
  ask.onclick = () => { keepDraft(`n${project}`, c.note ? `${c.title}\n\n${c.note}` : c.title); go(`n/${project}`); };
  const box = make('details', { class: `card ${c.stage}` },
    make('summary', {}, make('b', {}, c.title), c.stage === 'review' && make('em', {}, 'to try')),
    c.note && make('p', {}, c.note),
    make('div', { class: 'moves' },
      c.stage !== 'todo' && to('To do', 'todo'),
      (c.stage === 'todo' || c.stage === 'done') && to('Ongoing', 'doing'),
      c.stage !== 'done' && to('Done', 'done'),
      c.stage !== 'done' && ask));
  box.open = opened.has(c.id);
  box.ontoggle = () => opened[box.open ? 'add' : 'delete'](c.id);
  return box;
}

function board(project, cards) {
  const section = (label, mine, none) => [make('h3', {}, `${label} · ${mine.length}`), ...(mine.length ? mine.map((c) => card(project, c)) : [make('p', { class: 'note' }, none)])];
  const input = make('input', { maxlength: '200', placeholder: 'Add a to-do', 'aria-label': 'Add a to-do' });
  input.value = newCard;
  input.oninput = () => { newCard = input.value; };
  const form = make('form', { class: 'add' }, input, make('button', { type: 'submit' }, 'Add'));
  form.onsubmit = (e) => { e.preventDefault(); if (newCard.trim()) changeCard(project, { add: newCard }); };
  const done = cards.filter((c) => c.stage === 'done');
  const folded = done.length > 0 && make('details', { class: 'completed' }, make('summary', {}, `Completed · ${done.length}`), ...done.map((c) => card(project, c)));
  if (folded) {
    folded.open = opened.has('done');
    folded.ontoggle = (e) => { if (e.target === folded) opened[folded.open ? 'add' : 'delete']('done'); };
  }
  return [boardProblem && make('p', { class: 'bad' }, boardProblem),
    ...section('ONGOING', cards.filter((c) => c.stage === 'doing' || c.stage === 'review'), 'Nothing ongoing.'),
    ...section('TO DO', cards.filter((c) => c.stage === 'todo'), 'Nothing waiting.'), form, folded];
}

function project(id, { name, chats, board: cards = [], repo }, view) {
  header(name, `${chats.length} ${chats.length === 1 ? 'chat' : 'chats'}`, '');
  const onBoard = view === 'board';
  const left = cards.filter((c) => c.stage !== 'done').length;
  const tabs = make('nav', { class: 'tabs' },
    make('a', { href: `#p/${id}`, class: onBoard ? '' : 'on' }, 'Chats'),
    make('a', { href: `#p/${id}/board`, class: onBoard ? 'on' : '' }, left ? `Board · ${left}` : 'Board'));
  // The part before "|" names the screen, so each tab keeps its own place.
  if (onBoard) return draw(`b${id}|${JSON.stringify(cards)}|${boardProblem}`, [tabs, ...board(id, cards)]);
  const where = repo && make('p', { class: 'note' }, [repo.repo || 'Only on this PC', `⎇ ${repo.branch}`,
    repo.changes ? `${repo.changes} not committed` : 'all committed', repo.ahead ? `${repo.ahead} not uploaded` : null, repo.account || null].filter(Boolean).join(' · '));
  draw(`p${id}|${JSON.stringify(chats)}|${left}|${JSON.stringify(repo)}`, [tabs, where, ...chats.map((c) => make('a', { class: 'row', href: `#c/${c.id}/${id}` },
    picture(c.lastAgent), make('div', {}, make('b', {}, c.title), make('small', {}, time(c.updatedAt))))),
  make('a', { class: 'big', href: `#n/${id}` }, '+ New task')]);
}

// ----- Formatting in replies: code, bold, headings, lists and tables. Built as elements, never as HTML. -----

const ARTIFACT = /^https:\/\/claude\.ai\/(code\/artifact|public\/artifacts)\/[\w-]+/;
// @Latte, @Mocha and @Matcha in their own colour.
function mentions(text) {
  return text.split(/((?<![\w@.])@(?:latte|mocha|mat?cha)(?![\w-]))/i).map((part, i) => (i % 2 ? make('span', { class: `mention ${part.slice(1).toLowerCase().replace(/^macha$/, 'matcha')}` }, part) : part));
}
function inline(text) {
  return text.split(/(`[^`\n]+`|\*\*(?:`[^`\n]*`|[^*\n`])+\*\*|\[[^\]\n]+\]\([^)\n]+\))/).flatMap((part, i) => {
    if (i % 2 === 0) return mentions(part);
    if (part[0] === '`') return make('code', {}, part.slice(1, -1));
    if (part[0] === '*') return make('strong', {}, ...inline(part.slice(2, -2)));
    // A link shows its words; only artifact links open. The others point at files on your PC.
    const [, words, address] = /^\[([^\]]+)\]\(<?([^)>]+)>?\)$/.exec(part);
    return ARTIFACT.test(address) ? make('a', { href: address, target: '_blank', rel: 'noreferrer' }, words) : words;
  });
}

const PICTURE_LINE = /^\s*(?:!\[([^\]\n]*)\]\([^)\n]+\)|<img\s[^<>\n]*>)\s*$/i;
const ITEM = /^(\s*)(?:([-*])|(\d{1,9})[.)])\s+(.*)$/;
const ROW = /^\s*\|.*\|\s*$/;
const DIVIDER = /^\s*\|(\s*:?-+:?\s*\|)+\s*$/;
const cells = (line) => line.trim().slice(1, -1).split('|').map((c) => c.trim());

// The same lines the PC shows as pictures; the PC finds the file from the message and the picture's number.
const LOCAL_PICTURE = /^\s*(?:!\[[^\]\n]*\]\((?:<([A-Za-z]:[\\/][^<>:\n]+\.(?:png|jpe?g|gif|webp))>|([A-Za-z]:[\\/][^():\n]+\.(?:png|jpe?g|gif|webp)))\)|<img\s+src="([A-Za-z]:[\\/][^"<>:\n]+\.(?:png|jpe?g|gif|webp))"[^<>\n]*>)\s*$/i;
function pictureOf(src, name) {
  const image = make('img', { class: 'shot', src, alt: name });
  image.onerror = () => image.replaceWith(make('p', { class: 'on-pc' }, `${name} (picture, only on your PC)`));
  image.onclick = () => view(src, name);
  return image;
}
// The picture on its own above the chat, until you tap anywhere.
function view(src, name) {
  const viewer = make('button', { type: 'button', class: 'viewer', 'aria-label': 'Close the picture' }, make('img', { src, alt: name }), make('span', { 'aria-hidden': 'true' }, '✕ Close'));
  const shut = () => { viewer.remove(); closable('viewer', false); };
  viewer.onclick = shut;
  document.body.append(viewer);
  closable('viewer', true, shut);
}

// ----- A video in a reply: watch it, pin comments to moments, comment on all of it, send them as one message. -----

const clock = (s) => `${Math.floor((s || 0) / 60)}:${String(Math.floor((s || 0) % 60)).padStart(2, '0')}`;
let videoChat = null; // the chat on screen: where comments are sent

function videoThumb(src, name) {
  const about = make('em', {}, name);
  const preview = make('video', { src: `${src}#t=0.5`, preload: 'metadata', playsinline: '' });
  preview.muted = true;
  preview.onloadedmetadata = () => { about.textContent = `${name} · ${clock(preview.duration)}`; };
  const open = make('button', { type: 'button', class: 'video-thumb', 'aria-label': `Watch ${name}` }, preview, make('i', { 'aria-hidden': 'true' }, '▶'), about);
  open.onclick = () => watchVideo(src, name, videoChat);
  return open;
}

function watchVideo(src, name, to) {
  const key = `video-comments:${to?.chat}:${name}`;
  let kept = {};
  try { kept = JSON.parse(localStorage.getItem(key)) ?? {}; } catch { /* nothing kept */ }
  let notes = kept.notes ?? [];
  const video = make('video', { src, playsinline: '', autoplay: '' });
  const fill = make('i');
  const dots = make('span');
  const range = make('input', { type: 'range', min: '0', max: '0', step: '0.05', value: '0', 'aria-label': 'Position in the video' });
  const now = make('span', {}, '0:00');
  const total = make('span', {}, '0:00');
  const list = make('div', { class: 'video-notes' });
  const add = make('button', { type: 'button', class: 'video-add' }, '+ Note at 0:00');
  const whole = make('textarea', { rows: '2', maxlength: '3000', 'aria-label': 'Comment on the whole video', placeholder: 'Whole video: anything about all of it' });
  whole.value = kept.whole ?? '';
  const said = make('p', { role: 'status' });
  const send = make('button', { type: 'button', class: 'video-send' }, 'Send');
  const close = make('button', { type: 'button', 'aria-label': 'Close the video' }, '✕');
  const view = make('div', { class: 'video-view', role: 'dialog', 'aria-label': name },
    make('header', {}, close, make('b', {}, name)),
    make('div', { class: 'video-stage' }, video, make('div', { class: 'video-bar' }, fill, dots, range), make('div', { class: 'video-time' }, now, total)),
    make('div', { class: 'video-side' }, list, whole, said),
    make('div', { class: 'video-actions' }, add, send));

  const written = () => {
    const lines = [...notes].sort((a, b) => a.at - b.at).filter((n) => n.text.trim()).map((n) => `- at ${clock(n.at)}: ${n.text.trim()}`);
    if (whole.value.trim()) lines.push(`- whole video: ${whole.value.trim()}`);
    return lines;
  };
  const keep = () => {
    if (notes.length || whole.value) localStorage.setItem(key, JSON.stringify({ notes, whole: whole.value }));
    else localStorage.removeItem(key);
    const count = written().length;
    send.textContent = count ? `Send ${count} ${count === 1 ? 'comment' : 'comments'}` : 'Send';
    send.disabled = !count;
  };
  const seek = (s) => { video.currentTime = s; };
  const paintDots = () => dots.replaceChildren(...(video.duration ? notes.map((n) => { const dot = make('u'); dot.style.left = `${(n.at / video.duration) * 100}%`; return dot; }) : []));
  const paintNotes = () => {
    list.replaceChildren(...notes.map((n) => {
      const jump = make('button', { type: 'button' }, clock(n.at));
      jump.onclick = () => seek(n.at);
      const box = make('input', { type: 'text', maxlength: '500', placeholder: 'What to change here', 'aria-label': `Comment at ${clock(n.at)}` });
      box.value = n.text;
      box.oninput = () => { n.text = box.value; keep(); };
      const remove = make('button', { type: 'button', 'aria-label': `Remove the comment at ${clock(n.at)}` }, '✕');
      remove.onclick = () => { notes = notes.filter((x) => x !== n); paintNotes(); };
      return make('div', { class: 'video-note' }, jump, box, remove);
    }));
    paintDots();
    keep();
  };
  const shut = () => { video.pause(); view.remove(); closable('video', false); };

  video.onloadedmetadata = () => { range.max = String(video.duration); total.textContent = clock(video.duration); paintDots(); };
  video.ontimeupdate = () => {
    range.value = String(video.currentTime);
    fill.style.width = `${video.duration ? (video.currentTime / video.duration) * 100 : 0}%`;
    now.textContent = `${video.paused ? '▶' : '❚❚'} ${clock(video.currentTime)}`;
    add.textContent = `+ Note at ${clock(video.currentTime)}`;
  };
  video.onplay = video.onpause = video.ontimeupdate;
  video.onclick = () => (video.paused ? video.play().catch(() => {}) : video.pause());
  video.onerror = () => { said.textContent = 'This video cannot be played here. It may be still being made, or use a format this browser does not know.'; };
  range.oninput = () => seek(Number(range.value));
  add.onclick = () => {
    video.pause();
    const note = { at: video.currentTime, text: '' };
    notes = [...notes, note].sort((a, b) => a.at - b.at);
    paintNotes();
    list.children[notes.indexOf(note)].querySelector('input').focus();
  };
  whole.oninput = keep;
  close.onclick = shut;
  send.onclick = async () => {
    if (!to) return;
    send.disabled = true;
    const { error } = await post('/api/send', { project: to.project, chat: to.chat, agent: to.agent, text: `Comments on ${name}:\n${written().join('\n')}`, files: [] });
    if (error) { said.textContent = error; return keep(); }
    localStorage.removeItem(key);
    shut();
    load();
  };
  paintNotes();
  document.body.append(view);
  closable('video', true, shut);
}

const QUOTE = /^ {0,3}> ?/;

function formatted(text, base) {
  let shot = 0;
  return blocksOf(text.replace(/\r\n/g, '\n').split('\n'), () => `${base}/r/${shot++}`);
}

// `from` gives each picture its address. Inside a quote it is null and a picture stays as text,
// because the PC does not count quoted pictures when it numbers them.
function blocksOf(lines, from) {
  const blocks = [];
  const plain = (l) => l.trim() && !/^\s*```/.test(l) && !ITEM.test(l) && !/^#{1,6}\s/.test(l) && !QUOTE.test(l) && !(from && PICTURE_LINE.test(l)) && !ROW.test(l);
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      const code = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
      i++;
      blocks.push(make('pre', {}, code.join('\n')));
    } else if (!line.trim()) i++;
    else if (QUOTE.test(line)) {
      const quoted = [];
      for (; i < lines.length && QUOTE.test(lines[i]); i++) quoted.push(lines[i].replace(QUOTE, ''));
      blocks.push(make('blockquote', {}, ...blocksOf(quoted, null)));
    } else if (from && PICTURE_LINE.test(line)) {
      const name = PICTURE_LINE.exec(line)[1] || /\balt="([^"]*)"/i.exec(line)?.[1] || 'Picture';
      blocks.push(LOCAL_PICTURE.test(line) ? pictureOf(from(), name) : make('p', { class: 'on-pc' }, `${name} (picture, not shown)`));
      i++;
    } else if (/^#{1,6}\s/.test(line)) { blocks.push(make('h4', {}, ...inline(line.replace(/^#+\s+/, '')))); i++; }
    else if (ROW.test(line) && DIVIDER.test(lines[i + 1] ?? '')) {
      const row = (tag, l) => make('tr', {}, ...cells(l).map((c) => make(tag, {}, ...inline(c))));
      const rows = [row('th', line)];
      for (i += 2; i < lines.length && ROW.test(lines[i]); i++) rows.push(row('td', lines[i]));
      blocks.push(make('div', { class: 'table' }, make('table', {}, ...rows)));
    } else if (ITEM.test(line)) {
      const items = [];
      for (; i < lines.length && ITEM.test(lines[i]); i++) {
        const [, indent, , number, words] = ITEM.exec(lines[i]);
        items.push(make('div', { class: indent.length > 1 ? 'item deeper' : 'item' }, make('span', {}, number ? `${number}.` : '•'), make('p', {}, ...inline(words))));
      }
      blocks.push(make('div', { class: 'list' }, ...items));
    } else {
      const paragraph = [line];
      for (i++; i < lines.length && plain(lines[i]); i++) paragraph.push(lines[i]);
      blocks.push(make('p', {}, ...inline(paragraph.join('\n'))));
    }
  }
  return blocks;
}

// An AI's turn: who and when on one line, then the reply across the whole width.
const turnOf = (who, mood, when, ...body) => make('div', { class: 'turn' },
  make('div', { class: 'from' }, picture(who, mood), make('b', {}, NAMES[who] ?? who), make('small', {}, when)), make('div', { class: 'msg' }, ...body));

// ----- A usage limit was reached: the card in the chat, and the message waiting for the reset, as on the PC. -----

const DAY = 86400000;
const hourOf = (at) => new Date(at * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const day = (at) => `${new Date(at * 1000).toLocaleDateString([], { weekday: 'short' })} ${clock(at)}`;
const timeLeft = (at) => {
  const minutes = Math.ceil((at * 1000 - Date.now()) / 60000);
  return minutes < 60 ? `in ${minutes}m` : `in ${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};
const soon = (resets) => resets * 1000 > Date.now() && resets * 1000 - Date.now() < DAY;
const resetWords = (resets) => (!resets ? 'The reset time is not known.' : resets * 1000 <= Date.now() ? 'It has reset.'
  : soon(resets) ? `Resets at ${hourOf(resets)}, ${timeLeft(resets)}.` : `Resets ${day(resets)}.`) + ' The reply stopped partway.';

// Says what went wrong under the message box, then looks for what changed.
async function press(path, body) {
  const to = writing;
  const { error } = await post(path, body);
  if (error && to) { to.problem = error; if (writing === to) paintComposer(error, true); }
  load();
}
const action = (label, kind, run) => {
  const button = make('button', { type: 'button', class: kind }, label);
  button.onclick = () => { button.disabled = true; run(); };
  return button;
};

function limitCard(m, chatId, project) {
  const { agent, label, resets, live } = m.limit;
  const name = NAMES[agent];
  const other = agent === 'codex' ? 'claude' : 'codex';
  const ahead = resets * 1000 > Date.now();
  const send = (who, text) => press('/api/send', { project, chat: chatId, agent: who, text, files: [] });
  const wait = ahead && action(soon(resets) ? `Continue at ${hourOf(resets)}` : `Continue on ${day(resets)}`, soon(resets) ? 'go' : '',
    () => press('/api/later', { project, chat: chatId, action: 'set', index: m.index }));
  const hand = action(`Hand to ${NAMES[other]} now`, soon(resets) ? '' : 'go', () => send(other, `Continue where ${name} left off.`));
  const again = !ahead && action(resets ? 'Continue now' : 'Try again', '', () => send(agent, 'Continue where you left off.'));
  return make('div', { class: 'limit-card' },
    make('b', {}, label ? `${name}'s ${label === '7 day limit' ? 'weekly limit' : label} is used up` : `${name} reached a usage limit`),
    make('i', {}), make('small', { 'data-resets': String(resets ?? '') }, resetWords(resets)),
    live && make('div', { class: 'acts' }, ...(soon(resets) ? [wait, hand, again] : [hand, wait, again]).filter(Boolean)));
}

let laterShown = ''; // left alone while you are changing its words
function paintLater(later, project, chat) {
  const box = $('later');
  box.hidden = !later;
  const next = later ? JSON.stringify([chat, later, Math.floor(Date.now() / 60000)]) : '';
  if (next === laterShown || (box.querySelector('textarea') && box.dataset.chat === chat && later)) return;
  laterShown = next;
  box.dataset.chat = chat;
  if (!later) return box.replaceChildren();
  const name = NAMES[later.agent];
  const at = later.at && (later.at * 1000 - Date.now() < DAY ? `at ${hourOf(later.at)}` : `on ${day(later.at)}`);
  const title = make('b', {}, later.at ? `Sends to ${name} ${at}${later.at * 1000 > Date.now() ? ` \u00b7 ${timeLeft(later.at)}` : ''}` : `Scheduled for ${name}, waiting for you`);
  const act = (what, extra) => press('/api/later', { project, chat, action: what, ...extra });
  const change = () => {
    const words = make('textarea', { rows: '3', 'aria-label': 'Scheduled message' });
    words.value = later.text;
    const shut = () => { words.remove(); laterShown = ''; paintLater(later, project, chat); };
    box.replaceChildren(title, words, make('div', { class: 'acts' },
      action('Save', 'go', () => { const text = words.value; shut(); if (text.trim()) act('edit', { text }); }), action('Discard', 'quiet', shut)));
    words.focus();
  };
  box.replaceChildren(title, make('p', {}, later.text), make('div', { class: 'acts' },
    action('Send now', '', () => act('now')), action('Edit', '', change), action('Cancel', 'quiet', () => act('cancel'))));
}

function message(m, chatId, steps, project) {
  const base = `/api/picture/${chatId}/${m.index}`;
  if (m.from === 'app') {
    if (m.limit) return limitCard(m, chatId, project);
    const [first, ...more] = m.text.split('\n');
    return more.length ? make('details', { class: 'record' }, make('summary', {}, first), make('p', {}, more.join('\n'))) : make('p', { class: 'record' }, first);
  }
  if (m.from === 'user') {
    const [, quoted, words, rest] = /^> Replying to (?:Claude|Codex|Gemini|my message): ()(.*)\n\n([\s\S]*)$/.exec(m.text) ?? [null, null, null, m.text];
    return make('div', { class: 'msg me' }, words && make('blockquote', {}, words), make('p', {}, ...mentions(quoted === null ? m.text : rest)),
      ...Array.from({ length: m.pictures }, (_, i) => pictureOf(`${base}/a/${i}`, 'Attached picture')),
      m.files?.length > 0 && make('small', {}, `Attached: ${m.files.join(', ')}`), make('small', {}, m.sending ? 'Sending…' : time(m.at)));
  }
  return turnOf(m.from, 'idle', time(m.at), ...formatted(m.text, base), ...(m.videos ?? []).map((v, n) => videoThumb(`/api/video/${chatId}/${m.index}/${n}`, v.name, chatId)), steps);
}

// ----- What an AI is doing, shown as on the PC: one line, a bar, and the rest on request. -----

const SAID = { failed: ' (failed)', denied: ' (denied)', unknown: ' (outcome unknown)' }; // not by colour alone
const MARKS = {
  finished: ['M5 11h11v3a5.5 5.5 0 0 1-11 0z', 'M4 10h13v4a6.5 6.5 0 0 1-13 0zM17 11.5h1.5a2.5 2.5 0 0 1 0 5H16.5'],
  failed: ['', 'M8.5 8.5l7 7M15.5 8.5l-7 7'], denied: ['', 'M8.5 8.5l7 7M15.5 8.5l-7 7'],
  unknown: ['', 'M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 16.5v.1'],
};
const svg = (tag, attributes, ...children) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  node.append(...children.filter(Boolean));
  return node;
};
// A loyalty card stamp for each step.
function stamp(status) {
  if (!status) return make('span', { class: 'stamp note', 'aria-hidden': 'true' });
  const [fill, line] = MARKS[status] ?? ['', ''];
  const turned = status === 'finished' ? { transform: 'rotate(-12 12 12) translate(4.2 3.6) scale(.65)' } : {};
  return svg('svg', { class: `stamp ${status}`, viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('circle', { cx: 12, cy: 12, r: 10 }),
    svg('g', turned, fill && svg('path', { d: fill, class: 'coffee' }), line && svg('path', { d: line })));
}
let stepsDropped = 0; // steps that scrolled off the end of the list: only the last ones are kept
const count = (n) => `${n} ${n === 1 ? 'step' : 'steps'}`;
const stepList = (steps) => make('div', { class: 'steps' }, ...steps.map((s) => make('details', { class: `step ${s.status ?? 'note'}` },
  make('summary', {}, stamp(s.status), make('span', {}, `${s.words}${SAID[s.status] ?? ''}`)), make('pre', {}, s.text))));
function foldedSteps(steps) {
  const problems = steps.filter((s) => s.status === 'failed' || s.status === 'denied').length;
  return make('details', { class: 'activity' }, make('summary', {}, make('span', { class: 'pill-steps' }, count(steps.length + stepsDropped)), problems > 0 && make('em', {}, `${problems} failed or denied`)), stepList(steps));
}

let stepsOpen = false; // the steps of the reply being written
let drawnWork = '';
function workingTurn(running, steps, approval) {
  const name = NAMES[running.agent];
  const current = !running.stopping && !running.waiting ? steps.findLast((s) => s.status === 'waiting') : null;
  const says = running.stopping ? 'Stopping…' : running.waiting ? `${name} is waiting for you` : current ? `${current.words}…` : 'Working on it…';
  const button = steps.length > 0 && make('button', { type: 'button', class: 'pill-steps', 'aria-expanded': String(stepsOpen) }, count(steps.length + stepsDropped));
  const popped = steps.length > 0 && make('div', { class: 'popped' }, stepList(steps));
  if (popped) popped.hidden = !stepsOpen;
  if (button) button.onclick = () => { stepsOpen = !stepsOpen; popped.hidden = !stepsOpen; button.setAttribute('aria-expanded', String(stepsOpen)); };
  const turn = turnOf(running.agent, running.waiting ? 'waiting' : 'working', minutes(running.startedAt),
    make('div', { class: 'now' }, stamp('waiting'), make('span', { class: 'doing' }, says), button),
    steps.length > 0 && make('div', { class: 'bar', 'aria-hidden': 'true' }, ...steps.map((s) => make('i', { class: s.status ?? 'finished' }))),
    running.waiting && !approval && make('small', {}, 'Answer this one on your PC.'));
  if (popped) turn.append(popped);
  return turn;
}

// The "last time" card above the message box, after some hours away.
let noteGone = null; // dismissed or used here, before the PC has said so
let noteShown = '';
function checkIn(project, note) {
  const box = $('checkin');
  box.hidden = !note || note.at === noteGone;
  if (box.hidden || noteShown === JSON.stringify(note)) return;
  noteShown = JSON.stringify(note);
  const gone = () => { noteGone = note.at; box.hidden = true; };
  const close = make('button', { type: 'button', class: 'x', 'aria-label': 'Dismiss' }, '✕');
  close.onclick = () => { gone(); post('/api/checkin', { project }); };
  const use = make('button', { type: 'button', class: 'use' }, 'Do the next step');
  use.onclick = () => {
    const text = $('text');
    text.value = text.value ? `${text.value}\n\n${note.next}` : note.next;
    text.oninput();
    gone();
  };
  box.replaceChildren(make('div', { class: 'top' }, picture('app'), make('b', {}, 'Last time'), make('small', {}, time(note.at)), close),
    ...[['left', 'Where you left off'], ['next', 'Next step'], ['question', 'Open question']].filter(([key]) => note[key])
      .map(([key, label]) => make('p', {}, make('span', {}, label), note[key])),
    ...(note.next ? [use] : []));
}

function chat(id, projectId, data) {
  const { project: name, title, messages, running, approval, queued } = data;
  header(name, title, `p/${projectId}`);
  const steps = data.steps ?? [];
  stepsDropped = data.stepsDropped ?? 0;
  // Finished steps go inside the last reply to your last message. With no reply, they stand on their own.
  const lastReply = messages.findLastIndex((m) => AI[m.from]);
  const answered = lastReply > messages.findLastIndex((m) => m.from === 'user') ? lastReply : -1;
  const done = !running && steps.length > 0;
  videoChat = { project: projectId, chat: id, agent: picked.get(`c${id}`) ?? data.lastAgent ?? 'claude' };
  // The replies are only redrawn when they change, so anything you opened stays open while the clock runs.
  draw(`c${id}|${JSON.stringify(messages)}|${done ? JSON.stringify(steps) : ''}`,
    [...messages.map((m, i) => message(m, id, done && i === answered ? foldedSteps(steps) : null, projectId)), done && answered < 0 && foldedSteps(steps), make('div', { class: 'slot' })], true);
  const main = $('main');
  // The time left is brought up to date without drawing the chat again.
  for (const node of main.querySelectorAll('.limit-card small')) node.textContent = resetWords(Number(node.dataset.resets) || null);
  const atEnd = main.scrollHeight - main.scrollTop - main.clientHeight < 60;
  const slot = main.querySelector('.slot');
  const key2 = running ? JSON.stringify([id, running, steps, approval?.id]) : `${id}|${messages.length}`;
  if (!running) stepsOpen = false;
  if (key2 !== drawnWork || !slot.firstChild) {
    drawnWork = key2;
    slot.replaceChildren(...[running ? workingTurn(running, steps, approval) : !messages.length && make('p', { class: 'note' }, 'No messages yet.')].filter(Boolean));
  } else if (running) slot.querySelector('.from small').textContent = minutes(running.startedAt);
  if (atEnd) main.scrollTop = main.scrollHeight;
  requestAnimationFrame(toLatest); // once the message box and anything above it have taken their room
  const key = `c${id}`;
  const agent = running?.agent ?? picked.get(key) ?? data.lastAgent ?? 'claude';
  const notice = queued ? `${queued.held ? 'Queued, waiting on your PC' : 'Queued'}: ${queued.text.slice(0, 80)}`
    : data.error ? data.error
      : data.auto && agent === 'claude' ? 'Auto is on for this chat: Latte may act without asking you.' : '';
  openComposer({ key, project: projectId, chat: id, agent, running: Boolean(running), notice, saved: data.saved,
    blocked: !data.trusted ? 'Trust this folder on your PC first.' : data.busy ? 'Another chat in this project is working.' : '' });
  usage = data.usage ?? {};
  checkIn(projectId, running || approval ? null : data.checkin);
  paintUsage();
  sheet(id, running, approval);
  paintLater(approval ? null : data.later, projectId, id);
}

// Opened from another computer's "Play music on": this page is only the music, and pairs for only that.
const musicOnly = new URLSearchParams(location.search).has('music');

function pairing(problem) {
  header('Pair this device', 'Do this once');
  if (shown.startsWith('pair|') && !problem) return; // a half-typed code is left alone
  const input = make('input', { inputmode: 'numeric', maxlength: '6', autocomplete: 'one-time-code', 'aria-label': 'Code shown on your PC' });
  const button = make('button', {}, 'Pair');
  button.onclick = async () => {
    button.disabled = true;
    const { error } = await post('/api/pair', { code: input.value.trim(), ...(musicOnly && { music: true }) });
    shown = '';
    if (error) pairing(error); else load();
  };
  shown = '';
  draw(`pair|${problem ?? ''}`, [make('div', { class: 'pair' }, picture('app'), make('b', {}, 'Enter the code shown on your PC'), input, button,
    problem ? make('p', { class: 'bad' }, problem) : make('p', { class: 'note' }, 'On the PC: your picture → Devices → Make a pairing code'),
    musicOnly && make('p', { class: 'note' }, 'This phone will only be able to control the music there.'))]);
}

async function load() {
  clearTimeout(timer);
  const mine = ++turn;
  const [kind, id, projectId] = location.hash.slice(1).split('/');
  if (musicOnly && typeof music === 'object') {
    const me = await fetch('/api/me').catch(() => null);
    if (mine !== turn) return;
    hideComposer(); sheet(null, null, null);
    if (me?.status === 401) { music.leave(); return pairing(); }
    if (location.hash !== '#music') history.replaceState(history.state, '', `${location.pathname}${location.search}#music`);
    return music.enter();
  }
  if (kind === 'music' && typeof music === 'object') { hideComposer(); sheet(null, null, null); return music.enter(); }
  if (typeof music === 'object') music.leave();
  const path = kind === 'p' || (kind === 'n' && id) ? `/api/project/${id}` : kind === 'c' ? `/api/chat/${id}` : '/api/home';
  try {
    const answer = await fetch(path);
    const data = await answer.json();
    if (mine !== turn) return;
    if (!(kind === 'c' || (kind === 'n' && id)) || !answer.ok) hideComposer();
    if (kind !== 'c' || !answer.ok) sheet(null, null, null);
    if (answer.status === 401) pairing();
    else if (answer.status === 404) go('');
    else if (!answer.ok) throw new Error(data.error);
    else if (kind === 'p') project(id, data, projectId);
    else if (kind === 'c') chat(id, projectId, data);
    else if (kind === 'n' && id) newTask(id, data);
    else if (kind === 'n') chooseProject(data);
    else if (kind === 'boards') chooseBoard(data);
    else home(data);
  } catch {
    if (mine !== turn) return;
    $('sub').textContent = 'Can’t reach your PC. Trying again…';
    $('sub').className = '';
  }
  // Looks again while the page is on screen.
  if (!document.hidden) timer = setTimeout(load, 3000);
}

// Needs a secure address; keeps the app opening when the PC cannot be reached.
if (window.isSecureContext) navigator.serviceWorker?.register('/sw.js').catch(() => {});
window.addEventListener('hashchange', load);
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
load();
