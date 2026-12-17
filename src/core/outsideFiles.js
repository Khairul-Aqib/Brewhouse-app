// Text files from outside any project, opened because Windows handed them to Brewhouse (Open with, or a
// double-click). The window can read and save these files and no others: not their neighbours, and not a path it names itself.
import { readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileStamp, readProjectFile, writeProjectFile } from './projectFiles.js';

const TYPES = new Set(['.md', '.txt']);
const DRIVE = /^[A-Za-z]:[\\/]/;

function real(path) {
  try {
    const full = realpathSync.native(path);
    return DRIVE.test(full) && TYPES.has(extname(full).toLowerCase()) && statSync(full).isFile() ? full : null;
  } catch { return null; }
}

export class OutsideFiles {
  constructor(dir) {
    this.file = join(dir, 'outside-files.json');
    let saved = [];
    try { saved = JSON.parse(readFileSync(this.file, 'utf8')); } catch { /* none yet */ }
    this.allowed = new Set(Array.isArray(saved) ? saved.filter((p) => typeof p === 'string') : []);
    this.waiting = []; // handed over, and not yet taken by the window
  }

  // The files among what Brewhouse was started with. Returns how many there were.
  handed(argv, cwd) {
    const found = argv.filter((a) => !a.startsWith('-') && TYPES.has(extname(a).toLowerCase())).map((a) => real(resolve(cwd, a))).filter(Boolean);
    if (!found.length) return 0;
    for (const path of found) this.allowed.add(path);
    this.waiting.push(...found);
    try { writeFileSync(this.file, JSON.stringify([...this.allowed])); } catch { /* allowed for this run only */ }
    return found.length;
  }

  take() { return this.waiting.splice(0); }

  check(path) {
    // A link put where the file used to be must not lead the window to another file.
    if (!this.allowed.has(path) || real(path) !== path) throw new Error('That file is no longer there. Open it again from File Explorer.');
    return path;
  }

  read(path) { try { this.check(path); return readProjectFile(dirname(path), basename(path)); } catch (e) { return { error: e.message }; } }
  stamp(path) { try { this.check(path); return fileStamp(dirname(path), basename(path)); } catch { return null; } }
  write(path, file) { try { this.check(path); return writeProjectFile(dirname(path), basename(path), file ?? {}); } catch (e) { return { error: e.message }; } }
}
