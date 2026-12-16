// What "npm run release" in a project says about itself, for the card in the chat. The files are in the project
// folder, so they are read as untrusted: only the expected fields, in the expected shapes, are passed on.
import { openSync, readSync, closeSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const STAGES = ['tests', 'app', 'installer', 'check'];
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}
function tail(path, bytes = 20000) {
  let file = null;
  try {
    const { size } = statSync(path);
    const buffer = Buffer.alloc(Math.min(size, bytes));
    file = openSync(path, 'r');
    readSync(file, buffer, 0, buffer.length, size - buffer.length);
    return buffer.toString().replace(/\x1b\[[0-9;]*m/g, '');
  } catch { return ''; } finally { if (file !== null) closeSync(file); }
}

// The release notes an AI wrote for this build. Notes left over from an earlier build are older than it and not shown.
function notesFor(dir, startedAt) {
  try {
    const { size, mtimeMs } = statSync(join(dir, '.notes.md'));
    return size <= 20000 && mtimeMs >= startedAt ? readFileSync(join(dir, '.notes.md'), 'utf8').replace(/^\uFEFF/, '').trim() : '';
  } catch { return ''; }
}

// The page where a release is published, from the project's own package.json. Only ever a GitHub address.
export function releasePage(folder) {
  try {
    const [to] = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')).build.publish;
    const part = /^[\w.-]{1,100}$/;
    return to.provider === 'github' && part.test(to.owner) && part.test(to.repo) ? `https://github.com/${to.owner}/${to.repo}/releases/new` : null;
  } catch { return null; }
}

export function releaseStatus(folder, isAlive = alive) {
  const dir = join(folder, 'release');
  let raw;
  try {
    const path = join(dir, '.progress.json');
    if (statSync(path).size > 20000) return null;
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch { return null; }
  const time = (v) => (Number.isFinite(v) && v > 0 ? v : null);
  if (!raw || !['running', 'done', 'failed'].includes(raw.state) || !STAGES.includes(raw.stage)) return null;
  if (!VERSION.test(raw.version) || !VERSION.test(raw.previous) || !time(raw.startedAt)) return null;
  // A build whose program has gone was stopped before it could say so.
  const gone = raw.state === 'running' && !(Number.isInteger(raw.pid) && raw.pid > 0 && isAlive(raw.pid));
  const state = gone ? 'failed' : raw.state;
  let size = 0;
  if (state === 'done') { try { size = statSync(join(dir, 'Brewhouse-Setup.exe')).size; } catch { /* moved since */ } }
  return {
    state, stage: raw.stage, version: raw.version, previous: raw.previous, size,
    startedAt: raw.startedAt, stageAt: time(raw.stageAt) ?? raw.startedAt, endedAt: time(raw.endedAt),
    expected: Object.fromEntries(STAGES.map((s) => [s, Math.min(3600, time(raw.expected?.[s]) ?? 10)])),
    error: gone ? 'The build was stopped before it finished.' : String(raw.error ?? '').slice(0, 1500),
    log: state === 'failed' ? tail(join(dir, '.release.log')) : '',
    folder: dir,
    notes: state === 'done' ? notesFor(dir, raw.startedAt) : '',
  };
}
