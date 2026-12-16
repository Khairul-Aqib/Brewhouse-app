// What the file tree's right-click menu does to a project's files. Nothing is ever written over, and nothing
// is removed here: deleting goes to the Recycle Bin, which main.js does.
import { existsSync, realpathSync, statSync } from 'node:fs';
import { cp, lstat, mkdir, readdir, realpath, rename, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, sep } from 'node:path';
import { inside } from './projectFiles.js';

const WALK_LIMIT = 50000; // files and folders counted for a folder's size
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

const within = (parent, child) => {
  const a = parent.toLowerCase();
  const b = child.toLowerCase();
  return b === a || b.startsWith(a.endsWith(sep) ? a : a + sep);
};

function checkName(name) {
  if (typeof name !== 'string' || !name.trim() || name.length > 255) throw new Error('Type a name.');
  if (/[\\/:*?"<>|\x00-\x1f]/.test(name)) throw new Error('A name cannot contain \\ / : * ? " < > |');
  if (name === '.' || name === '..' || /[. ]$/.test(name)) throw new Error('A name cannot end with a dot or a space.');
  if (name.toLowerCase() === '.git' || RESERVED.test(name)) throw new Error('That name is reserved.');
}

// The path inside the project afterwards, with forward slashes, as the tree writes it.
export async function renameEntry(folder, path, name) {
  checkName(name);
  const from = inside(folder, path);
  const to = join(dirname(from), name);
  // Changing only the capitals names the same file, which is fine.
  if (to.toLowerCase() !== from.toLowerCase() && existsSync(to)) throw new Error(`There is already something called ${name} there.`);
  if (to !== from) await rename(from, to);
  const slash = path.lastIndexOf('/');
  return { path: slash < 0 ? name : `${path.slice(0, slash)}/${name}` };
}

// "notes - Copy.txt", then "notes - Copy (2).txt", as File Explorer names them.
function freeName(dir, name, isFolder) {
  if (!existsSync(join(dir, name))) return name;
  const ext = isFolder ? '' : extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let n = 1; ; n++) {
    const next = `${stem} - Copy${n > 1 ? ` (${n})` : ''}${ext}`;
    if (!existsSync(join(dir, next))) return next;
  }
}

// A new empty file or folder inside `dir` ('' is the project folder).
export async function createEntry(folder, dir, name, isFolder) {
  checkName(name);
  const into = dir ? inside(folder, dir) : await realpath(folder);
  const full = join(into, name);
  if (existsSync(full)) throw new Error(`There is already something called ${name} there.`);
  if (isFolder) await mkdir(full);
  else await writeFile(full, '', { flag: 'wx' });
  return { path: dir ? `${dir}/${name}` : name };
}

// Pastes into the folder `dir` ('' is the project folder). The sources come from the clipboard, so they may be
// anywhere on this PC. Everything is checked before anything is touched. Returns what moved inside the project,
// so open tabs can follow it. With refuseClash, a name already taken stops it instead of adding " - Copy".
export async function pasteEntries(folder, dir, sources, cut, { refuseClash = false } = {}) {
  const root = await realpath(folder);
  const into = dir ? inside(folder, dir) : root;
  if (!statSync(into).isDirectory()) throw new Error('Paste into a folder.');
  const planned = [];
  const names = new Set();
  for (const source of sources) {
    const name = basename(source);
    if (!name || name.toLowerCase() === '.git') throw new Error('That cannot be pasted here.');
    let info;
    try { info = await lstat(source); } catch { throw new Error(`${name} is no longer there.`); }
    const from = join(await realpath(dirname(source)), name);
    if (info.isDirectory() && within(from, into)) throw new Error(`${name} cannot be pasted inside itself.`);
    if (cut && dirname(from).toLowerCase() === into.toLowerCase()) continue; // already there
    if (refuseClash && (existsSync(join(into, name)) || names.has(name.toLowerCase()))) throw new Error(`There is already something called ${name} there.`);
    names.add(name.toLowerCase());
    planned.push({ from, name, isFolder: info.isDirectory() });
  }
  const moved = [];
  const kept = []; // cut, but on another drive: copied, with the original left alone
  const made = []; // new copies inside the project, so Undo can take them away again
  let count = 0;
  for (const { from, name, isFolder } of planned) {
    const target = join(into, freeName(into, name, isFolder));
    const copy = () => cp(from, target, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true });
    try {
      const inProject = () => relative(root, target).split(sep).join('/');
      if (!cut) { await copy(); made.push(inProject()); }
      else {
        try {
          await rename(from, target);
          if (within(root, from)) moved.push({ from: relative(root, from).split(sep).join('/'), to: relative(root, target).split(sep).join('/') });
        } catch (e) {
          if (e.code !== 'EXDEV') throw e;
          await copy();
          kept.push(name);
          made.push(inProject());
        }
      }
    } catch (e) {
      if (!count) throw e;
      return { count, moved, kept, made, problem: `Stopped at ${name}. ${e.message}` };
    }
    count++;
  }
  return { count, moved, kept, made };
}

// Dragging inside the tree. The paths are the project's own, and nothing is ever renamed to make room.
export const moveEntries = async (folder, paths, dir) => pasteEntries(folder, dir, paths.map((p) => inside(folder, p)), true, { refuseClash: true });

// Where a path the tree names would be, whether or not anything is there now. Its folder must exist.
export function placeIn(folder, path) {
  const slash = String(path).lastIndexOf('/');
  const name = String(path).slice(slash + 1);
  checkName(name);
  return join(slash < 0 ? realpathSync.native(folder) : inside(folder, path.slice(0, slash)), name);
}

// Undoes a rename or a move: each item goes back from `to` to `from`. All are checked before any is moved.
export async function moveBack(folder, moves) {
  const planned = moves.map(({ from, to }) => ({ from, to, now: inside(folder, to), back: placeIn(folder, from) }));
  for (const { now, back, from } of planned) {
    if (now.toLowerCase() !== back.toLowerCase() && existsSync(back)) throw new Error(`There is already something at ${from}.`);
  }
  const moved = [];
  for (const { from, to, now, back } of planned.reverse()) {
    await rename(now, back);
    moved.push({ from: to, to: from });
  }
  return { moved };
}

// For the Properties window. A large folder is only counted up to a limit.
export async function entryInfo(folder, path) {
  const full = inside(folder, path);
  const info = await stat(full);
  const out = { name: basename(full), full, dir: info.isDirectory(), size: info.size, modified: info.mtime.toISOString(), created: info.birthtime.toISOString() };
  if (!out.dir) return out;
  let size = 0;
  let files = 0;
  let folders = 0;
  const waiting = [full];
  while (waiting.length && files + folders < WALK_LIMIT) {
    const at = waiting.pop();
    let entries = [];
    try { entries = await readdir(at, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (files + folders >= WALK_LIMIT) break;
      if (e.isDirectory()) { folders++; waiting.push(join(at, e.name)); continue; }
      files++;
      try { size += (await lstat(join(at, e.name))).size; } catch { /* gone while counting */ }
    }
  }
  return { ...out, size, files, folders, partial: files + folders >= WALK_LIMIT };
}
