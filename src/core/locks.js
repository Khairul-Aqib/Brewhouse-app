import { readdirSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { writeJson, readJson, hashKey, overlaps } from './files.js';

// One manager per app. A lock is saved to disk before anything is launched and never expires.
export class Locks {
  constructor(dir) {
    this.dir = dir;
    this.locks = new Map();
    mkdirSync(dir, { recursive: true });
    for (const name of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
      const path = join(dir, name);
      let lock;
      try { lock = readJson(path, null); } catch { lock = null; }
      if (!lock?.key) {
        // An unreadable record could belong to any folder, so everything stays locked.
        this.damaged = [...(this.damaged ?? []), path];
        continue;
      }
      // Anything left from an earlier session is unconfirmed. Old process IDs are not trusted.
      lock.state = 'recovered';
      writeJson(path, lock);
      this.locks.set(lock.key, lock);
    }
  }

  path(key) { return join(this.dir, hashKey(key) + '.json'); }

  find(key) {
    return [...this.locks.values()].find((l) => overlaps(l.key, key)) ?? null;
  }

  acquire(key, info) {
    if (this.damaged) throw new Error('A lock record is damaged: ' + this.damaged.join(', '));
    if (this.find(key)) throw new Error('This folder is locked.');
    const lock = { ...info, key, state: 'active', savedAt: new Date().toISOString() };
    writeJson(this.path(key), lock); // throws before launch if it cannot be saved
    this.locks.set(key, lock);
    return lock;
  }

  update(key, changes) {
    const lock = this.locks.get(key);
    if (!lock) return;
    Object.assign(lock, changes);
    writeJson(this.path(key), lock);
  }

  release(key) {
    rmSync(this.path(key), { force: true });
    this.locks.delete(key);
  }
}
