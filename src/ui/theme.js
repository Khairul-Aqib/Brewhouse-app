// The theme in use, as the window applies it. Read once at the start and again whenever it is changed.
import { useSyncExternalStore } from 'react';
import { NAME } from './labels.js';

const api = window.relaydesk;
const USUAL = { claude: NAME.claude, codex: NAME.codex, agy: NAME.agy };
let state = null; // { active, list, pictures, css }
const listeners = new Set();

export function applyTheme(next) {
  state = next;
  const theme = next.list.find((t) => t.id === next.active);
  for (const who of Object.keys(USUAL)) NAME[who] = theme?.names?.[who]?.trim() || USUAL[who];
  let style = document.getElementById('theme');
  if (!style) { style = document.createElement('style'); style.id = 'theme'; document.head.append(style); }
  style.textContent = next.css;
  // A themed stylesheet stands in for the usual one.
  const usual = document.querySelector('link[href="style.css"]');
  if (usual) usual.disabled = Boolean(next.css);
  for (const fn of listeners) fn();
}

const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const useTheme = () => useSyncExternalStore(subscribe, () => state);
export const themePicture = (key) => state?.pictures[key] ?? null;
export const userPicture = () => themePicture('avatar') ?? '../../assets/avatars/user.png';

if (!api.remote) api.theme('get').then((r) => { if (r && !r.error) applyTheme(r); });
