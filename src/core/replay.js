// One file edit Claude made, as lines to step through. Adapted from the Easy Replay mod.
import { readFileSync, statSync } from 'node:fs';

const LINE_LIMIT = 300;
const lines = (text) => (text ? String(text).replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n') : []);

// Where the new text now starts in the file, so the lines can be numbered.
function startLine(path, text) {
  try {
    if (!text || statSync(path).size > 2 * 1024 * 1024) return 1;
    const body = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
    const at = body.indexOf(String(text).replace(/\r\n/g, '\n'));
    return at < 0 ? 1 : body.slice(0, at).split('\n').length;
  } catch { return 1; }
}

// Lines the old and new text share at the start and end are shown as context.
function diff(before, after, from) {
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < before.length - head && tail < after.length - head && before.at(-1 - tail) === after.at(-1 - tail)) tail++;
  let n = from + head;
  return [
    ...before.slice(Math.max(0, head - 3), head).map((text, i, all) => ({ n: from + head - all.length + i, mark: ' ', text })),
    ...before.slice(head, before.length - tail).map((text, i) => ({ n: from + head + i, mark: '-', text })),
    ...after.slice(head, after.length - tail).map((text) => ({ n: n++, mark: '+', text })),
    ...after.slice(after.length - tail, after.length - tail + 3).map((text) => ({ n: n++, mark: ' ', text })),
  ];
}

export function editOf(name, input) {
  const path = input?.file_path;
  if (typeof path !== 'string') return null;
  const changes = name === 'Write' ? [['', input.content]] : name === 'Edit' ? [[input.old_string, input.new_string]]
    : name === 'MultiEdit' ? (input.edits ?? []).map((e) => [e.old_string, e.new_string]) : null;
  if (!changes) return null;
  const all = changes.flatMap(([before, after]) => diff(lines(before), lines(after), name === 'Write' ? 1 : startLine(path, after)));
  return {
    path, kind: name === 'Write' ? 'written' : 'edited',
    added: all.filter((l) => l.mark === '+').length, removed: all.filter((l) => l.mark === '-').length,
    lines: all.slice(0, LINE_LIMIT), cut: all.length > LINE_LIMIT,
  };
}
