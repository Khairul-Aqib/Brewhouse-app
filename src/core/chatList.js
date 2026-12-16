// @ts-check
// A project is a folder. Each project can have many chats. The window uses ids, never paths.
import { join, basename } from 'node:path';
import { readdirSync, existsSync, statSync } from 'node:fs';
import { readJson, folderKey, hashKey } from './files.js';

export const isChatId = (id) => typeof id === 'string' && /^[0-9a-f]{32}$/.test(id);
export const chatPath = (dir, id) => join(dir, id + '.json');

// Falls back to the saved path when the folder is gone, so its chats are still listed.
function projectOf(folder) {
  try { return { projectId: hashKey(folderKey(folder)), missing: false }; }
  catch { return { projectId: hashKey(process.platform === 'win32' ? folder.toLowerCase() : folder), missing: true }; }
}

// What the list needs from each chat file, so that only files that changed are read and parsed again.
const summaries = new Map();

function summaryOf(path) {
  const { mtimeNs, size } = statSync(path, { bigint: true });
  const kept = summaries.get(path);
  if (kept?.mtimeNs === mtimeNs && kept.size === size) return kept.summary;
  const chat = readJson(path, null);
  // A reply's quote is not what the chat is about.
  const first = chat.messages.find((m) => m.from === 'user')?.text.replace(/^> Replying to .*\n+/, '').trim().split('\n')[0].slice(0, 80);
  const summary = { folder: chat.folder, title: chat.title || first || 'New chat',
    empty: chat.messages.length === 0 && !chat.notes?.text, trusted: chat.trusted === true, pinned: chat.pinned === true, archived: chat.archived === true,
    updatedAt: chat.messages.at(-1)?.at ?? chat.notes?.at ?? '',
    lastAgent: chat.messages.findLast((m) => ['claude', 'codex', 'agy'].includes(m.from))?.from ?? null };
  summaries.set(path, { mtimeNs, size, summary });
  return summary;
}

// Every saved chat, newest first. Only reads. A damaged record is left out and is not changed.
export function listChats(dir) {
  if (!existsSync(dir)) return [];
  const list = [];
  for (const file of readdirSync(dir)) {
    const id = file.replace(/\.json$/, '');
    if (!file.endsWith('.json') || !isChatId(id)) continue;
    try {
      const summary = summaryOf(chatPath(dir, id));
      list.push({ id, ...projectOf(summary.folder), ...summary });
    } catch { /* damaged record */ }
  }
  return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function listProjects(chats) {
  const projects = new Map();
  for (const c of chats) {
    const p = projects.get(c.projectId) ??
      { id: c.projectId, name: basename(c.folder) || c.folder, folder: c.folder, missing: c.missing, chatCount: 0, updatedAt: c.updatedAt };
    if (!c.empty && !c.archived) {
      p.chatCount += 1;
      if (!p.lastTitle) Object.assign(p, { lastTitle: c.title, lastAgent: c.lastAgent }); // chats come newest first
    }
    projects.set(c.projectId, p);
  }
  return [...projects.values()];
}
