// The "last time" note on a project: where you left off, the next step and any open question. The AI writes
// it in its reply, the same way it changes the board, so it costs no extra message.
export const AWAY = 3 * 60 * 60 * 1000; // away this long, and the note shows again

export function cleanCheckin(value) {
  const line = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 240) : '');
  const note = { left: line(value?.left), next: line(value?.next), question: line(value?.question) };
  return note.left || note.next || note.question ? note : null;
}

// Not while you are in the middle of working: some hours after it was written and after your last message.
export const checkinDue = (note, now = Date.now()) => Boolean(note) && !note.dismissed && now - Math.max(note.at ?? 0, note.sent ?? 0) >= AWAY;
