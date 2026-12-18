// Claude's browser: what Claude is told it can do, and the rules for where it may go.
// The page itself is driven by src/main/claudePages.js. This file has no Electron in it, so it can be tested alone.

// Claude may only open pages on this computer, such as a dev server. Anything else stays closed.
// Returns the address to open, or null if it is not a plain http(s) page on this computer.
export function localAddress(input) {
  let text = String(input ?? '').trim();
  if (!text) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text) || /^localhost:\d/i.test(text)) text = 'http://' + text; // "localhost:5173" has no scheme
  let url;
  try { url = new URL(text); } catch { return null; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null; // a login typed into the address is how a page gets disguised
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const local = host === 'localhost' || host.endsWith('.localhost') || host === '::1' || /^127(\.\d{1,3}){3}$/.test(host);
  return local ? url.href : null;
}

export const SERVER_NAME = 'brewhouse-browser';
// Claude Code names an MCP tool mcp__<server>__<tool>. This allows all of this server's tools without asking each time.
export const ALLOW_RULE = `mcp__${SERVER_NAME}`;

const ref = { type: 'integer', description: 'The [number] shown for the element by read_page.' };
export const TOOLS = [
  { name: 'open_page', description: 'Open a page on this computer, such as http://localhost:5173, and return what is on it. Only localhost addresses open.',
    inputSchema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] } },
  { name: 'read_page', description: 'List the text and the clickable things on the page now. Each element has a [number] to use in click, type_text and select_option. Numbers change when the page does, so read again after a change.',
    inputSchema: { type: 'object', properties: { more_text: { type: 'boolean', description: 'Return far more of the page text.' } } } },
  { name: 'click', description: 'Click an element, as a mouse would.',
    inputSchema: { type: 'object', properties: { ref }, required: ['ref'] } },
  { name: 'type_text', description: 'Type into an input or text box. The old text is replaced unless append is true.',
    inputSchema: { type: 'object', properties: { ref, text: { type: 'string' }, append: { type: 'boolean' }, submit: { type: 'boolean', description: 'Press Enter afterwards.' } }, required: ['ref', 'text'] } },
  { name: 'select_option', description: 'Choose an option in a drop-down list, by its text or value.',
    inputSchema: { type: 'object', properties: { ref, option: { type: 'string' } }, required: ['ref', 'option'] } },
  { name: 'press_key', description: 'Press a key, such as Enter, Tab, Escape, ArrowDown or Backspace, in the element that has the focus.',
    inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] } },
  { name: 'scroll', description: 'Scroll the page by about one screen, or to its top or bottom.',
    inputSchema: { type: 'object', properties: { to: { type: 'string', enum: ['down', 'up', 'top', 'bottom'] } }, required: ['to'] } },
  { name: 'screenshot', description: 'A picture of what the page looks like now.',
    inputSchema: { type: 'object', properties: {} } },
  { name: 'console_errors', description: 'Errors and warnings from the page since the last time they were read: script errors, console messages and failed requests.',
    inputSchema: { type: 'object', properties: {} } },
  { name: 'wait_for', description: 'Wait until some text appears on the page, or for a number of seconds (up to 30).',
    inputSchema: { type: 'object', properties: { text: { type: 'string' }, seconds: { type: 'number' } } } },
];
export const TOOL_NAMES = new Set(TOOLS.map((t) => t.name));

// A step in everyday words, for the list of what Claude did.
export function browserStep(tool) {
  const words = { open_page: 'opening a page in the browser', read_page: 'reading the page', click: 'clicking in the browser', type_text: 'typing in the browser',
    select_option: 'choosing from a list', press_key: 'pressing a key', scroll: 'scrolling the page', screenshot: 'looking at the page', console_errors: 'checking the page for errors', wait_for: 'waiting for the page' };
  const prefix = `mcp__${SERVER_NAME}__`;
  return String(tool).startsWith(prefix) ? words[String(tool).slice(prefix.length)] ?? null : null;
}

// Runs inside the page. Lists what can be clicked or typed into, and keeps the elements so a number can find one again.
// It only reads: nothing on the page is changed, and nothing is added to it.
export const READ_SCRIPT = (moreText) => `(() => {
  const clean = (s, n) => String(s ?? '').replace(/\\s+/g, ' ').trim().slice(0, n);
  const shown = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0'; };
  const nameOf = (el) => {
    const labelled = el.getAttribute('aria-label') || (el.labels && el.labels[0] && el.labels[0].innerText) || '';
    if (labelled) return clean(labelled, 60);
    if (el.tagName === 'INPUT' && /^(submit|button|reset)$/.test(el.type)) return clean(el.value, 60);
    return clean(el.innerText || el.placeholder || el.title || el.alt || el.name || el.getAttribute('data-testid') || el.value, 60);
  };
  const picks = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=switch], [role=option], [contenteditable=""], [contenteditable=true], [onclick]';
  const found = [...document.querySelectorAll(picks)].filter(shown);
  const list = found.filter((el, i) => found.indexOf(el) === i).slice(0, 150);
  window.__brewhouseRefs = list;
  const rows = list.map((el, i) => {
    const tag = el.tagName.toLowerCase();
    let kind = el.getAttribute('role') || tag;
    if (tag === 'input') kind = el.type === 'checkbox' || el.type === 'radio' ? el.type : 'input ' + el.type;
    if (tag === 'a') kind = 'link';
    let extra = '';
    if (tag === 'a') extra = ' -> ' + clean(el.getAttribute('href'), 70);
    if (tag === 'input' || tag === 'textarea') {
      if (el.type === 'checkbox' || el.type === 'radio') extra = el.checked ? ' [checked]' : ' [unchecked]';
      else if (el.type === 'password') extra = el.value ? ' (filled)' : ' (empty)'; // what is in a password box is not shown
      else extra = el.value ? ' value="' + clean(el.value, 40) + '"' : ' (empty)';
    }
    if (tag === 'select') extra = ' value="' + clean(el.selectedOptions[0] && el.selectedOptions[0].text, 40) + '" options: ' + clean([...el.options].map((o) => o.text).join(' | '), 160);
    if (el.disabled) extra += ' [disabled]';
    return '[' + (i + 1) + '] ' + kind + ' "' + nameOf(el) + '"' + extra;
  });
  const total = found.length;
  return { url: location.href, title: document.title, text: clean(document.body ? document.body.innerText : '', ${moreText ? 30000 : 4000}), rows, more: Math.max(0, total - list.length) };
})()`;

// The same, as the text Claude reads.
export function readText(r) {
  const lines = [`Page: ${r.title || '(no title)'}`, `Address: ${r.url}`, '', 'Text on the page:', r.text || '(none)', '', 'Things to click or type into:'];
  lines.push(...(r.rows.length ? r.rows : ['(none found)']));
  if (r.more) lines.push(`(${r.more} more are not listed)`);
  return lines.join('\n');
}

// Runs inside the page. Finds the element for a number from the last read_page, and says if it is gone.
export const FIND_SCRIPT = (n) => `(() => {
  const el = (window.__brewhouseRefs || [])[${Number(n) - 1}];
  if (!el || !el.isConnected) return { error: 'There is no element [${Number(n)}] on the page now. Use read_page again.' };
  el.scrollIntoView({ block: 'center', inline: 'center' });
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), tag: el.tagName.toLowerCase(), type: el.type || '', name: (el.getAttribute('aria-label') || el.innerText || el.value || el.placeholder || '').replace(/\\s+/g, ' ').trim().slice(0, 50) };
})()`;

// Keys Claude may press, and how the page's input system names them.
export const KEYS = { enter: 'Enter', tab: 'Tab', escape: 'Escape', esc: 'Escape', backspace: 'Backspace', delete: 'Delete', space: 'Space', arrowdown: 'Down', arrowup: 'Up', arrowleft: 'Left', arrowright: 'Right',
  down: 'Down', up: 'Up', left: 'Left', right: 'Right', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown' };
export const keyName = (key) => KEYS[String(key ?? '').trim().toLowerCase()] ?? null;

// The size Claude's page is drawn at, whatever size the browser part shows it.
export const PAGE_WIDTH = 1280;
export const PAGE_HEIGHT = 800;

// Only these reach a page from the browser part. The numbers are kept inside the page.
const INPUTS = new Set(['mouseDown', 'mouseUp', 'mouseMove', 'mouseWheel', 'keyDown', 'keyUp', 'char']);
const MODIFIERS = new Set(['shift', 'control', 'alt', 'meta']);
const within = (n, max) => Math.max(0, Math.min(max, Math.round(Number(n) || 0)));
export function cleanInput(event) {
  if (!event || !INPUTS.has(event.type)) return null;
  const out = { type: event.type };
  if (event.type.startsWith('mouse')) {
    out.x = within(event.x, PAGE_WIDTH - 1); out.y = within(event.y, PAGE_HEIGHT - 1);
    if (event.type !== 'mouseMove' && event.type !== 'mouseWheel') { out.button = ['left', 'middle', 'right'].includes(event.button) ? event.button : 'left'; out.clickCount = within(event.clickCount || 1, 3); }
    if (event.type === 'mouseWheel') { out.deltaX = Math.max(-3000, Math.min(3000, Math.round(Number(event.deltaX) || 0))); out.deltaY = Math.max(-3000, Math.min(3000, Math.round(Number(event.deltaY) || 0))); }
  } else {
    if (typeof event.keyCode !== 'string' || !event.keyCode || event.keyCode.length > 20) return null;
    out.keyCode = event.keyCode;
  }
  if (Array.isArray(event.modifiers)) out.modifiers = event.modifiers.filter((m) => MODIFIERS.has(m));
  return out;
}
