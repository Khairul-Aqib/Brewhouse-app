// Tells whether Brewhouse closed properly last time. A small file is written when it starts, touched every half
// minute while it runs and removed when it closes on purpose. Finding it at the next start means the app was cut
// off: a crash of the whole app, a kill from Task Manager, or the power going.
import { readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const FILE = 'running.json';
const LOG = 'crash.log';

// Starts a run. Returns when the last one was last seen alive, or null if it ended properly.
export function startRun(dir, now = Date.now()) {
  let left = null;
  try {
    const at = JSON.parse(readFileSync(join(dir, FILE), 'utf8'))?.at;
    if (Number.isFinite(at)) left = at;
  } catch { /* no file, or a damaged one: nothing is claimed */ }
  beat(dir, now);
  return left;
}

export function beat(dir, now = Date.now()) {
  try { writeFileSync(join(dir, FILE), JSON.stringify({ at: now })); } catch { /* the folder is not writable */ }
}

export function endRun(dir) {
  try { rmSync(join(dir, FILE), { force: true }); } catch { /* left for the next start to find */ }
}

// The newest lines of crash.log, for the details of a card.
export function logTail(dir, lines = 8) {
  try {
    const file = join(dir, LOG);
    if (!existsSync(file)) return [];
    return readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-lines);
  } catch { return []; }
}
