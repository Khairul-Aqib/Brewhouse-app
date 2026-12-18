// Shown in place of the window when its process has stopped (out of memory, killed, crashed). The main process
// loads this page and puts what it knows after the # as JSON. Reload goes back to the window.
const api = window.relaydesk;
let info = {};
try { info = JSON.parse(decodeURIComponent(location.hash.slice(1))) ?? {}; } catch { /* the page is still useful without it */ }

const WHY = {
  oom: 'it ran out of memory',
  killed: 'it was stopped from outside Brewhouse',
  crashed: 'it crashed',
  'abnormal-exit': 'it closed in an unexpected way',
  'memory-eviction': 'Windows needed the memory back',
  'launch-failed': 'it could not start',
  'integrity-failure': 'it failed a safety check',
};
const why = WHY[info.reason] ?? 'it stopped for an unknown reason';
const details = [
  `window process gone · reason: ${info.reason ?? 'unknown'} · exit code ${info.exitCode ?? '?'}`,
  info.at ? new Date(info.at).toLocaleString() : '',
  `Brewhouse ${info.version ?? '?'} · Electron ${info.electron ?? '?'}`,
  ...(info.lines?.length ? ['', 'crash.log:', ...info.lines] : []),
].filter((line, i) => line !== '' || i > 2).join('\n');

const make = (tag, className, text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
};
const card = make('div', 'crash-card');
card.setAttribute('role', 'alert');
const pre = make('pre', 'crash-details', details);
const reload = make('button', 'go', 'Reload');
const copy = make('button', '', 'Copy details');
const toggle = make('button', '', 'Hide details');
reload.type = copy.type = toggle.type = 'button';
reload.onclick = () => api.reloadWindow();
copy.onclick = async () => {
  try { await navigator.clipboard.writeText(details); }
  catch { const range = document.createRange(); range.selectNodeContents(pre); getSelection().removeAllRanges(); getSelection().addRange(range); document.execCommand('copy'); }
  copy.textContent = 'Copied';
  setTimeout(() => { copy.textContent = 'Copy details'; }, 1500);
};
toggle.onclick = () => { pre.hidden = !pre.hidden; toggle.textContent = pre.hidden ? 'Show details' : 'Hide details'; };
card.append(
  make('div', 'crash-icon', '⚠'),
  make('h2', '', 'Brewhouse hit a problem'),
  make('p', '', `The window stopped working: ${why}. Your chats and projects are saved.`),
  Object.assign(make('div', 'crash-buttons'), {}),
  pre,
  make('small', '', 'Details are also saved in crash.log in your data folder.'),
);
card.querySelector('.crash-buttons').append(reload, copy, toggle);
document.getElementById('crash').append(card);
reload.focus();
