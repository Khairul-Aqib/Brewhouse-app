// @ts-check
// The task board and the "last time" note of each project. Mixed into Controller.
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { hashKey, readJson, writeJson } from './files.js';
import { cleanCheckin } from './checkin.js';

const STAGES = ['todo', 'doing', 'review', 'done'];
const BOARD_LIMIT = 500;

/** @type {Record<string, Function> & ThisType<import('./controller.js').Controller & Record<string, any>>} */
export const boardMethods = {
  boardOf(key) {
    const id = hashKey(key);
    if (!this.boards.has(id)) {
      // A damaged file shows an empty board, and is not written over until you change something.
      let saved = null;
      try { saved = readJson(join(this.boardDir, id + '.json'), null); } catch { this.error = 'This project\'s board file is damaged, so it shows empty.'; }
      this.boards.set(id, Array.isArray(saved) ? saved : []);
    }
    return this.boards.get(id);
  },

  checkinOf(key) {
    const id = hashKey(key);
    if (!this.checkins.has(id)) {
      let saved = null;
      try { saved = readJson(join(this.checkinDir, id + '.json'), null); } catch { /* a damaged note is the same as none */ }
      this.checkins.set(id, saved && typeof saved.at === 'number' ? saved : null);
    }
    return this.checkins.get(id);
  },

  writeCheckin(key, note) {
    this.checkins.set(hashKey(key), note);
    try { mkdirSync(this.checkinDir, { recursive: true }); writeJson(join(this.checkinDir, hashKey(key) + '.json'), note); }
    catch { /* kept until Brewhouse closes */ }
  },

  // Your edit of the note, or "null" to put it away. The chat ID guards against another project's.
  saveCheckin(chatId, fields) {
    const p = this.project;
    const note = p && p.id === chatId ? this.checkinOf(p.key) : null;
    if (!note) return;
    const edited = fields && cleanCheckin(fields);
    this.writeCheckin(p.key, edited ? { ...edited, at: note.at } : { ...note, dismissed: true });
    this.changed();
  },

  // The chat ID guards against saving one project's board over another's.
  saveBoard(chatId, cards) {
    const p = this.project;
    if (!p || p.id !== chatId || !Array.isArray(cards)) return;
    if (cards.length > BOARD_LIMIT) throw new Error(`A board holds up to ${BOARD_LIMIT} cards.`);
    const before = new Map(this.boardOf(p.key).map((c) => [c.id, c]));
    const clean = cards.map((c) => {
      const title = String(c?.title ?? '').trim().slice(0, 200);
      if (!title || !STAGES.includes(c.stage) || !/^[\w-]{1,40}$/.test(c.id)) throw new Error('That card could not be saved.');
      const saved = { id: c.id, title, note: String(c.note ?? '').slice(0, 2000), stage: c.stage };
      // The day a card was completed is noted here. One that was already completed without a date stays without.
      const was = before.get(c.id);
      if (c.stage === 'done') {
        const doneAt = was?.stage === 'done' ? was.doneAt : Date.now();
        if (doneAt) saved.doneAt = doneAt;
      }
      return saved;
    });
    this.writeBoard(p.key, clean);
    this.error = null;
    this.changed();
  },

  writeBoard(key, cards) {
    mkdirSync(this.boardDir, { recursive: true });
    writeJson(join(this.boardDir, hashKey(key) + '.json'), cards);
    this.boards.set(hashKey(key), cards);
  },

  // What an AI asked to change on its project's board. It can add and move cards, never remove one.
  // Returns lines saying what was done.
  changeBoard(key, changes) {
    // A damaged file is left for you to look at, not written over by an AI.
    try { readJson(join(this.boardDir, hashKey(key) + '.json'), null); } catch { return ['Nothing: the board file is damaged.']; }
    this.boards.delete(hashKey(key)); // read again, in case it changed a moment ago
    const cards = this.boardOf(key).map((c) => ({ ...c }));
    const done = [];
    const place = (card, stage) => {
      card.stage = stage;
      if (stage === 'done') card.doneAt = Date.now();
      else delete card.doneAt;
    };
    for (const change of changes) {
      const stage = STAGES.includes(change?.stage) ? change.stage : null;
      if (typeof change?.add === 'string') {
        const title = change.add.trim().slice(0, 200);
        const there = cards.some((c) => c.stage !== 'done' && c.title.toLowerCase() === title.toLowerCase());
        if (!title || there || cards.length >= BOARD_LIMIT) continue;
        const card = { id: randomUUID(), title, note: String(change.note ?? '').slice(0, 2000) };
        place(card, stage ?? 'todo');
        cards.push(card);
        done.push(`Added to ${card.stage}: ${title}`);
      } else if (stage) {
        const card = cards.find((c) => c.id === change?.move);
        if (!card || card.stage === stage) continue;
        place(card, stage);
        done.push(`Moved to ${stage}: ${card.title}`);
      }
    }
    if (done.length) this.writeBoard(key, cards);
    return done;
  },
};
