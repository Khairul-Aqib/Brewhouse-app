// Finds words in saved chats. Only reads; Brewhouse's own notes are not searched.
import { readJson } from './files.js';
import { chatPath } from './chatList.js';

const LIMIT = 50;

// "chats" comes newest first, so the newest matches are found first.
export function searchChats(dir, chats, query) {
  const wanted = String(query ?? '').trim().toLowerCase().slice(0, 100);
  const hits = [];
  if (wanted.length < 2) return hits;
  for (const chat of chats) {
    if (chat.missing) continue; // it could not be opened
    let messages;
    try { messages = readJson(chatPath(dir, chat.id), null).messages; } catch { continue; }
    for (let index = messages.length - 1; index >= 0; index--) {
      const m = messages[index];
      if (m.from === 'app') continue;
      const text = m.text.replace(/\s+/g, ' ');
      const at = text.toLowerCase().indexOf(wanted);
      if (at < 0) continue;
      const end = at + wanted.length;
      hits.push({ chatId: chat.id, projectId: chat.projectId, folder: chat.folder, title: chat.title, index, from: m.from, at: m.at ?? '',
        before: (at > 40 ? '…' : '') + text.slice(Math.max(0, at - 40), at), match: text.slice(at, end), after: text.slice(end, end + 60) + (text.length > end + 60 ? '…' : '') });
      if (hits.length === LIMIT) return hits;
    }
  }
  return hits;
}
