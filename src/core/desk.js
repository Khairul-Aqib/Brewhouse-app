// Brewhouse's whole window in a browser, for a device paired with full access. The browser runs the same window
// as the PC; a small script (src/ui/bridge.js) stands in for the PC's own connection and sends each action here.
import { readdirSync, statSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, parse, resolve } from 'node:path';

// The actions a browser may ask for, by the name the window uses. Anything not listed here is refused, so a
// new action stays on the PC until it is added on purpose.
export const REMOTE = new Set([
  'state', 'search', 'open-hit', 'asked', 'restart', 'quick-chat', 'open-project', 'new-chat', 'open-chat', 'pin-chat',
  'rename-chat', 'archive-chat', 'delete-chat', 'rename-project', 'remove-project-picture', 'set-name', 'save-rail',
  'changes', 'replay', 'load-plugins', 'set-plugin', 'set-guard', 'keep-warm', 'save-board', 'save-checkin',
  'save-preferences', 'save-preference-cards', 'save-saved', 'save-defaults', 'save-project-settings', 'stop-background', 'save-notes', 'load-models', 'choose-model', 'choose-effort', 'label-account', 'check-account',
  'choose-account', 'confirm-switch', 'cancel-switch', 'trust', 'send', 'stop', 'queue', 'unqueue', 'send-queued', 'send-later', 'edit-later', 'cancel-later', 'send-later-now', 'answer',
  'unlock', 'fresh-session', 'screen-history', 'terminal-input', 'terminal-resize', 'set-helpers', 'set-auto',
  'shell-open', 'shell-list', 'shell-input', 'shell-resize', 'shell-close',
  'files-list', 'files-read', 'files-write', 'files-stamp', 'files-committed', 'files-changed', 'files-all', 'files-search', 'power',
  'release-status', 'update-status', 'browse', 'open-folder-at', 'git-info', 'git-projects', 'git-set', 'gh-accounts',
]);

// These need the PC itself: its clipboard, its file windows, its sign-in windows, or the phone settings.
// The browser's own script handles the ones it can, such as copying and opening a web page.
export const LOCAL = new Set([
  'copy', 'open-page', 'window-zoom', 'discord', 'set-discord', 'outside-take', 'outside-read', 'outside-stamp', 'outside-write', 'outside-reveal', 'quit', 'keep-running', 'set-keep-running', 'open-folder', 'choose-folder', 'choose-project-picture', 'remove-project', 'companion-list', 'companion-pair', 'companion-switch', 'open-path', 'add-account', 'rename-account', 'sign-in',
  'theme', 'update-ready', 'update-restart', 'update-check', 'update-history', 'release-open', 'release-publish', 'release-cancel', 'preview-file', 'music-show', 'music-bounds', 'music-hide', 'music-act', 'music-call', 'preview-still', 'preview-clear', 'preview-show', 'preview-bounds', 'preview-hide', 'preview-nav', 'preview-outside', 'preview-servers',
  'phone-on', 'phone-code', 'phone-remove', 'startup', 'set-startup', 'gh-login', 'gh-logout', 'reload-window', 'last-exit', 'dismiss-last-exit',
  'set-browser', 'claude-browser-state', 'claude-browser-watch', 'claude-browser-input', 'claude-browser-go', 'claude-browser-nav',
  'entry-reveal', 'entry-open-with', 'entry-copy', 'entry-paste', 'entry-rename', 'entry-delete', 'entry-info',
  'entry-create', 'entry-move', 'entry-still-cut', 'entry-move-back', 'entry-restore',
]);

// Each method of the window's connection (preload.cjs) and the action it sends. Methods written in another shape,
// such as the ones that listen, are not listed.
export function channelsOf(preload) {
  const found = [];
  for (const line of preload.split('\n')) {
    const m = /^\s*(\w+): \(([^)]*)\) => ipcRenderer\.invoke\('([^']+)'((?:, \w+)*)\),?\s*$/.exec(line);
    if (!m) continue;
    const [, name, params, channel, args] = m;
    // Arguments must pass straight through, in order, so one script can serve them all.
    const given = args.split(', ').filter(Boolean).join(',');
    if (given !== params.split(',').map((p) => p.trim()).filter(Boolean).join(',')) throw new Error(`${name} does not pass its arguments straight through`);
    found.push({ name, channel });
  }
  return found;
}

// The script that stands in for the PC's connection: the template with the lists filled in.
export function bridgeSource(template, preload) {
  const all = channelsOf(preload);
  const remote = Object.fromEntries(all.filter((m) => REMOTE.has(m.channel)).map((m) => [m.name, m.channel]));
  const local = all.filter((m) => !REMOTE.has(m.channel)).map((m) => m.name);
  return template.replace('/*CHANNELS*/{}', JSON.stringify(remote)).replace('/*LOCAL*/[]', JSON.stringify(local));
}

// The state as a browser should see it: pictures come from this server, not from files on the PC.
export function deskState(s) {
  const out = { ...s };
  if (s.chatId) out.imageBase = `/api/desk/img/${s.chatId}/`;
  if (Array.isArray(s.projects)) {
    out.projects = s.projects.map((p) => {
      if (!p.picture) return p;
      const file = decodeURIComponent(String(p.picture).split('/').pop() ?? '');
      return { ...p, picture: `/api/logo/${p.id}?v=${encodeURIComponent(file)}` };
    });
  }
  return out;
}

// What changed since this browser was last sent the state: a part is sent again only when its text differs.
// parts is the state's own parts, each as text, made once for every browser.
export function changedParts(last, parts) {
  const changed = {};
  for (const key of Object.keys(parts)) if (last[key] !== parts[key]) changed[key] = parts[key];
  for (const key of Object.keys(last)) if (!(key in parts)) changed[key] = 'null';
  return changed;
}
export const partsOf = (state) => Object.fromEntries(Object.entries(state).map(([key, value]) => [key, JSON.stringify(value ?? null)]));
export const messageOf = (changed) => `{${Object.entries(changed).map(([key, text]) => `${JSON.stringify(key)}:${text}`).join(',')}}`;

// Folders on this PC, for choosing a project from the browser. Names only; no file is read.
const HIDDEN = /^(\$|System Volume Information$|\.git$)/i;
export function browseFolders(path) {
  const places = () => {
    const home = homedir();
    const drives = process.platform === 'win32'
      ? 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => `${l}:\\`).filter((d) => existsSync(d))
      : ['/'];
    const nice = ['Desktop', 'Documents', 'Downloads'].map((n) => join(home, n)).filter((d) => existsSync(d));
    return { path: '', parent: null, entries: [home, ...nice, ...drives].map((p) => ({ name: p === home ? 'Your user folder' : p, path: p })) };
  };
  if (!path) return places();
  if (typeof path !== 'string' || path.includes('\0')) throw new Error('That is not a folder.');
  const full = resolve(path);
  if (!statSync(full).isDirectory()) throw new Error('That is not a folder.');
  const entries = [];
  let more = 0;
  for (const e of readdirSync(full, { withFileTypes: true })) {
    if (!e.isDirectory() || HIDDEN.test(e.name)) continue;
    if (entries.length < 500) entries.push({ name: e.name, path: join(full, e.name) }); else more++;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  const up = dirname(full);
  return { path: full, parent: up === full || parse(full).root === full ? '' : up, entries, more };
}

// A browser sends files as { __bytes: text }; they become bytes again here.
export function revive(value) {
  if (Array.isArray(value)) return value.map(revive);
  if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    if (keys.length === 1 && keys[0] === '__bytes' && typeof value.__bytes === 'string') return Buffer.from(value.__bytes, 'base64');
    return Object.fromEntries(keys.map((k) => [k, revive(value[k])]));
  }
  return value;
}

// The page itself, and the page shown to a device that may not use it.
export const DESK_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Brewhouse</title><meta name="theme-color" content="#171010">
<link rel="manifest" href="/desk/manifest.json"><link rel="icon" href="/icon-192.png">
<link rel="stylesheet" href="/dist/app.css"><link rel="stylesheet" href="/src/ui/style.css"></head>
<body><div id="root"></div><script src="/desk/bridge.js"></script><script src="/dist/app.js"></script></body></html>`;

export const deskNotice = (title, text, link) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Brewhouse</title><link rel="stylesheet" href="/style.css"></head><body><main style="padding:24px;max-width:520px;margin:0 auto;font:16px system-ui,sans-serif;color:#f7ead8">
<h1 style="font-size:20px">${title}</h1><p>${text}</p><p><a style="color:#e2a56c" href="${link}">Open the phone page</a></p></main></body></html>`;

export const DESK_MANIFEST = JSON.stringify({
  id: '/desk', name: 'Brewhouse', short_name: 'Brewhouse', start_url: '/desk', scope: '/', display: 'standalone',
  background_color: '#171010', theme_color: '#171010',
  icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }],
});
