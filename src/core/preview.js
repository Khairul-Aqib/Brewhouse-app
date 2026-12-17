// The built-in preview: which addresses it opens, and where on the window its page sits.
import { isWebLink } from './links.js';

const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|0\.0\.0\.0)(?=[:/?#]|$)/i;
const HOST_PORT = /^([\w.-]+|\[[\da-f:]+\]):\d+(?=[/?#]|$)/i;

// What was typed in the address bar, as a web address, or null when it is not one the preview may open.
// "5173" and ":5173" mean that port on this PC; "localhost:3000" is http; "example.com" is https.
// javascript:, file:, data: and anything with a name or password in it are refused.
export function previewAddress(text) {
  const typed = String(text ?? '').trim();
  if (!typed || /\s/.test(typed)) return null;
  let address = typed;
  if (/^:?\d{2,5}$/.test(typed)) address = `http://localhost:${typed.replace(':', '')}`;
  else if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(typed)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(typed) && !HOST_PORT.test(typed)) return null; // javascript:, file:, mailto: ...
    address = `${LOCAL_HOST.test(typed) ? 'http' : 'https'}://${typed}`;
  }
  try { address = new URL(address).href; } catch { return null; }
  return isWebLink(address) ? address : null;
}

// Where the page goes, as the window measured it (in its own pixels). Whole numbers inside the window, or null.
export function previewBounds(box, zoom = 1, limit = { width: Infinity, height: Infinity }) {
  if (!box || ![box.x, box.y, box.width, box.height].every(Number.isFinite)) return null;
  const k = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const x = Math.max(0, Math.round(box.x * k));
  const y = Math.max(0, Math.round(box.y * k));
  const width = Math.min(Math.round(box.width * k), limit.width - x);
  const height = Math.min(Math.round(box.height * k), limit.height - y);
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

// The ports of the servers found in a project's terminals, each once and in order.
export const serverPorts = (servers) => [...new Set(servers.map((s) => s.port))].sort((a, b) => a - b);

// What a key press means in the browser part, or null. input has the shape of Electron's before-input-event
// (control, shift, alt, meta, key, type) and of a page's keyboard event (without type).
export function previewKey(input) {
  if (!input || (input.type && input.type !== 'keyDown')) return null;
  const key = String(input.key ?? '');
  const letter = key.toLowerCase();
  const ctrl = Boolean(input.control) && !input.alt && !input.meta;
  if (ctrl && input.shift && letter === 'q') return 'toggle'; // Ctrl+Shift+Q opens and closes the browser part
  if (ctrl && !input.shift && letter === 'm') return 'music'; // Ctrl+M opens and closes the music page
  if (ctrl && input.shift && letter === 'w') return 'chat'; // Ctrl+Shift+W goes to the chat
  if (ctrl && !input.shift && letter === 'l') return 'address';
  if (ctrl && !input.shift && letter === 't') return 'newtab';
  if (ctrl && !input.shift && letter === 'w') return 'closetab';
  if (ctrl && !input.shift && letter === 'r') return 'reload';
  if (key === 'F5' && !input.control && !input.alt && !input.meta) return 'reload';
  if (input.alt && !input.control && !input.shift && !input.meta) return key === 'ArrowLeft' ? 'back' : key === 'ArrowRight' ? 'forward' : null;
  return null;
}

// The browser's tabs for one project: { tabs: [{ id, url, title }], active }. There is always at least one.
export const MAX_TABS = 8;
export function savedTabs(saved, newId, url = '') {
  const tabs = (Array.isArray(saved?.tabs) ? saved.tabs : [])
    .filter((t) => t && typeof t.id === 'string' && /^[\w-]{1,80}$/.test(t.id))
    .filter((t, i, all) => all.findIndex((x) => x.id === t.id) === i).slice(0, MAX_TABS)
    .map((t) => ({ id: t.id, url: typeof t.url === 'string' ? t.url : '', title: typeof t.title === 'string' ? t.title : '' }));
  if (!tabs.length) tabs.push({ id: newId(), url, title: '' });
  return { tabs, active: tabs.some((t) => t.id === saved?.active) ? saved.active : tabs[0].id };
}
export function addTab(state, newId, url = '') {
  if (state.tabs.length >= MAX_TABS) return state;
  const tab = { id: newId(), url, title: '' };
  return { tabs: [...state.tabs, tab], active: tab.id };
}
export function dropTab(state, id, newId) {
  const at = state.tabs.findIndex((t) => t.id === id);
  if (at < 0) return state;
  const tabs = state.tabs.filter((t) => t.id !== id);
  if (!tabs.length) return savedTabs(null, newId);
  return { tabs, active: state.active === id ? tabs[Math.min(at, tabs.length - 1)].id : state.active };
}
// A link clicked in a chat: the tab that already has it, else an empty tab, else a new one. With no room left, the tab in front.
export function tabFor(state, url, newId) {
  const has = state.tabs.find((t) => t.url === url);
  if (has) return { ...state, active: has.id };
  const front = state.tabs.find((t) => t.id === state.active);
  const empty = front && !front.url ? front : state.tabs.find((t) => !t.url);
  if (empty) return { ...state, active: empty.id };
  return addTab(state, newId);
}
