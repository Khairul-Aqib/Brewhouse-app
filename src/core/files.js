// @ts-check
import { mkdirSync, openSync, writeSync, fsyncSync, closeSync, renameSync, readFileSync, existsSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';

// All-or-nothing write: temp file, flush, rename over the old file.
export function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const temp = path + '.tmp';
  const fd = openSync(temp, 'w');
  try { writeSync(fd, JSON.stringify(value, null, 2)); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(temp, path);
}

// A missing file gives the fallback. A damaged file throws, so it is never silently replaced.
export function readJson(path, fallback) {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, 'utf8'));
}

// One key per real folder, however the path was spelled or linked.
export function folderKey(path) {
  const real = realpathSync.native(resolve(path));
  return process.platform === 'win32' ? real.toLowerCase() : real;
}
export const hashKey = (key) => createHash('sha256').update(key).digest('hex').slice(0, 32);
export function overlaps(a, b) {
  const withSep = (p) => (p.endsWith(sep) ? p : p + sep);
  return a === b || withSep(a).startsWith(withSep(b)) || withSep(b).startsWith(withSep(a));
}
