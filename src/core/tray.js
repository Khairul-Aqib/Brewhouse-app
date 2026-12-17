// @ts-check
// Keeping Brewhouse running by the clock when its window is closed: the setting, and what the icon's menu says.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export class TraySettings {
  /** @param {string} dir */
  constructor(dir) {
    this.file = join(dir, 'tray.json');
    let saved = null;
    try { saved = JSON.parse(readFileSync(this.file, 'utf8')); } catch { /* never saved */ }
    this.keep = saved?.keep !== false; // on unless it was turned off
    this.told = saved?.told === true; // whether the "still running" notification has been shown
  }

  /** @param {{ keep?: boolean, told?: boolean }} change */
  set(change) {
    if (typeof change.keep === 'boolean') this.keep = change.keep;
    if (typeof change.told === 'boolean') this.told = change.told;
    try { writeFileSync(this.file, JSON.stringify({ keep: this.keep, told: this.told })); } catch { /* kept for this run only */ }
  }
}

// Only a plain press of X hides the window. Anything that means to close Brewhouse does close it.
/** @param {{ keep: boolean, quitting: boolean, restarting: boolean, updating: boolean, exiting: boolean }} now */
export const hidesOnClose = (now) => now.keep && !now.quitting && !now.restarting && !now.updating && !now.exiting;

/**
 * @param {{ playing: boolean } | null} music
 * @param {{ open: () => void, toggle: () => void, next: () => void, quit: () => void }} act
 */
export function trayItems(music, act) {
  const line = { type: /** @type {const} */ ('separator') };
  return [
    { label: 'Open Brewhouse', click: act.open },
    ...(music ? [line, { label: music.playing ? 'Pause' : 'Play', click: act.toggle }, { label: 'Next song', click: act.next }] : []),
    line,
    { label: 'Quit Brewhouse', click: act.quit },
  ];
}
