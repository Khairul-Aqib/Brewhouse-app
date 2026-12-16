// The files of one project, for the built-in editor. Nothing outside the folder, or inside .git, can be reached.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { readFile } from 'node:fs/promises';
import { git } from './changes.js';

export const EDIT_LIMIT = 2 * 1024 * 1024;
const LIST_LIMIT = 500; // per folder
const BOM = '﻿';

const stampOf = (data) => createHash('sha1').update(data).digest('hex');

// The real place of a file the window named. Links are followed first, so one cannot lead outside.
export function inside(folder, path) {
  if (typeof path !== 'string' || !path || path.includes('\0')) throw new Error('That is not a file in this project.');
  const root = realpathSync.native(folder);
  const full = realpathSync.native(resolve(root, path));
  const rel = relative(root, full);
  if (!rel || rel === '..' || rel.startsWith('..' + sep) || resolve(root, rel) !== full) throw new Error('That file is outside this project.');
  if (rel.split(sep).some((part) => part.toLowerCase() === '.git')) throw new Error('Git’s own files cannot be opened here.');
  return full;
}

// One folder's files and folders, folders first. '' is the project folder itself.
export function listFolder(folder, path = '') {
  const full = path ? inside(folder, path) : folder;
  const entries = readdirSync(full, { withFileTypes: true })
    .filter((e) => e.name !== '.git' && (e.isFile() || e.isDirectory()))
    .map((e) => ({ name: e.name, path: path ? `${path}/${e.name}` : e.name, dir: e.isDirectory() }))
    .sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name));
  return { entries: entries.slice(0, LIST_LIMIT), more: Math.max(0, entries.length - LIST_LIMIT) };
}

// Every file's path, for finding the ones a reply names. Downloaded packages are left out.
export function allFiles(folder, limit = 8000) {
  const found = [];
  const waiting = [''];
  while (waiting.length && found.length < limit) {
    const dir = waiting.shift(); // near files first, so the limit cuts off the deepest ones
    let entries = [];
    try { entries = readdirSync(dir ? join(folder, dir) : folder, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const path = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) { if (e.name !== '.git' && e.name !== 'node_modules') waiting.push(path); }
      else if (e.isFile() && found.length < limit) found.push(path);
    }
  }
  return found;
}

// Built and generated folders, which would bury the real matches.
const BUILT = /(^|\/)(dist|build|out|coverage|\.next)\//;

// The lines that hold the words, without minding capitals, file by file.
export async function searchFiles(folder, query, { limit = 200, perFile = 20 } = {}) {
  const wanted = String(query ?? '').toLowerCase();
  if (wanted.trim().length < 2 || wanted.length > 200) return { files: [], more: false };
  const files = [];
  let count = 0;
  for (const path of allFiles(folder)) {
    if (BUILT.test(path)) continue;
    let data;
    try {
      if (statSync(join(folder, path)).size > 1024 * 1024) continue;
      data = await readFile(join(folder, path)); // one at a time, so the app stays responsive
    } catch { continue; }
    if (data.includes(0)) continue; // not text
    const lines = [];
    const text = data.toString('utf8');
    if (!text.toLowerCase().includes(wanted)) continue;
    for (const [i, line] of text.split('\n').entries()) {
      const at = line.toLowerCase().indexOf(wanted);
      if (at < 0) continue;
      lines.push({ line: i + 1, text: line.slice(Math.max(0, at - 80), at + 160).trim() });
      if (++count >= limit || lines.length >= perFile) break;
    }
    files.push({ path, lines });
    if (count >= limit) return { files, more: true };
  }
  return { files, more: false };
}

// { text, stamp, crlf, bom }, or { error } for a file that is not editable text.
export function readProjectFile(folder, path) {
  const full = inside(folder, path);
  const info = statSync(full);
  if (!info.isFile()) return { error: 'That is not a file.' };
  if (info.size > EDIT_LIMIT) return { error: 'This file is over 2 MB, which is too large to edit here.' };
  const data = readFileSync(full);
  const raw = data.toString('utf8');
  // Saving a file that is not UTF-8 text would damage it.
  if (data.includes(0) || !Buffer.from(raw, 'utf8').equals(data)) return { error: 'This is not a text file, so it cannot be edited here.' };
  const bom = raw.startsWith(BOM);
  const body = bom ? raw.slice(1) : raw;
  return { text: body.replace(/\r\n/g, '\n'), stamp: stampOf(data), crlf: body.includes('\r\n'), bom };
}

// The fingerprint of what is on disk now, or null when the file is gone.
export function fileStamp(folder, path) {
  try {
    const full = inside(folder, path);
    return statSync(full).size > EDIT_LIMIT ? 'large' : stampOf(readFileSync(full));
  } catch { return null; }
}

// Saves only over the version that was opened. Anything newer is left alone and reported as a conflict.
export function writeProjectFile(folder, path, { text, stamp, crlf, bom }) {
  if (typeof text !== 'string') throw new Error('There is nothing to save.');
  if (fileStamp(folder, path) !== stamp) return { conflict: true };
  const data = Buffer.from((bom ? BOM : '') + (crlf ? text.replace(/\n/g, '\r\n') : text), 'utf8');
  if (data.length > EDIT_LIMIT) throw new Error('The file would be over 2 MB, which is too large to save here.');
  writeFileSync(inside(folder, path), data);
  return { stamp: stampOf(data) };
}

// The file as it was at the last commit, to compare against. null when there is no such version.
export async function committedText(folder, path) {
  const full = inside(folder, path);
  const rel = relative(realpathSync.native(folder), full).split(sep).join('/');
  try {
    const text = await git(folder, ['show', '--no-textconv', `HEAD:./${rel}`]);
    return text.startsWith(BOM) ? text.slice(1).replace(/\r\n/g, '\n') : text.replace(/\r\n/g, '\n');
  } catch { return null; }
}
