// Saved messages: ones you send often. The chat shows /name, and the AI is sent the whole message.
export const SAVED = { name: 40, text: 4000, count: 30 };

// Keeps only what the page can make. A name is one line, and no two are the same.
export function cleanSaved(list) {
  const kept = [];
  for (const item of Array.isArray(list) ? list : []) {
    const name = typeof item?.name === 'string' ? item.name.replace(/\s+/g, ' ').replace(/^[\s/]+/, '').trim().slice(0, SAVED.name) : '';
    const text = typeof item?.text === 'string' ? item.text.trim().slice(0, SAVED.text) : '';
    if (!name || !text || kept.some((s) => s.name.toLowerCase() === name.toLowerCase())) continue;
    kept.push({ name, text });
    if (kept.length === SAVED.count) break;
  }
  return kept;
}

// A line that is exactly /name, in any capitals, stands for that saved message. Other lines are left as typed.
export const expandSaved = (list, text) => text.split('\n')
  .map((line) => list.find((s) => `/${s.name}`.toLowerCase() === line.trimEnd().toLowerCase())?.text ?? line).join('\n');

// What the list above the message box shows: null when it stays shut. Only a box holding / and part of a name
// opens it, so a message that merely starts with / can still be sent.
export function savedFor(list, typed) {
  if (!typed.startsWith('/') || typed.includes('\n')) return null;
  const query = typed.slice(1).toLowerCase();
  // A name typed in full shuts it, so that Enter sends.
  if (list.some((s) => s.name.toLowerCase() === query.trimEnd())) return null;
  const found = list.filter((s) => s.name.toLowerCase().includes(query));
  return found.length || !query ? found : null;
}
