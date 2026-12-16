// The Git letters beside file names, worked out from Git's own output. No Node here, so the window can use it too.

const CONFLICTS = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU']);
const WORDS = { M: 'Modified', A: 'New', R: 'Renamed', D: 'Deleted' };

// The two status letters of `git status --porcelain`: the first is what is staged, the second what is not.
function markOf(staged, unstaged) {
  if (staged === '?') return { mark: 'U', note: 'Untracked' };
  if (CONFLICTS.has(staged + unstaged)) return { mark: '!', note: 'Merge conflict' };
  const mark = staged === 'D' || unstaged === 'D' ? 'D'
    : staged === 'R' || unstaged === 'R' ? 'R'
      : 'AC'.includes(staged) || unstaged === 'A' ? 'A' : 'M';
  const where = staged === ' ' ? 'not staged' : unstaged === ' ' ? 'staged' : 'staged, with newer changes';
  return { mark, note: `${WORDS[mark]} · ${where}` };
}

// `status` is `git status --porcelain -z`, and `unpushed` is `git diff --name-only -z` against the remote branch.
// Git names files from the top of the repository, so `prefix` is taken off when the project is a folder inside it.
export function readMarks(status, unpushed = '', prefix = '') {
  const files = new Map();
  const ignored = [];
  const rows = status.split('\0');
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i]) continue;
    const staged = rows[i][0];
    const unstaged = rows[i][1];
    const full = rows[i].slice(3);
    if ('RC'.includes(staged) || 'RC'.includes(unstaged)) i++; // the next row is the old name
    if (!full.startsWith(prefix)) continue;
    const path = full.slice(prefix.length).replace(/\/$/, '');
    if (!path) continue;
    if (staged === '!') ignored.push(path);
    else files.set(path, { path, ...markOf(staged, unstaged) });
  }
  // These are already named from the project folder. A file with newer changes keeps that letter.
  for (const path of unpushed.split('\0')) {
    if (path && !files.has(path)) files.set(path, { path, mark: '↑', note: 'Committed · not pushed' });
  }
  return { files: [...files.values()], ignored };
}

// Which dot a folder gets when several kinds of change are inside it: the highest here.
const RANK = { '!': 4, M: 3, D: 3, U: 2, A: 2, R: 2, '↑': 1 };

export function folderMarks(files) {
  const folders = new Map();
  for (const { path, mark } of files) {
    const shown = mark === 'D' ? 'M' : mark; // a folder that lost a file has changed
    const parts = path.split('/');
    for (let n = 1; n < parts.length; n++) {
      const dir = parts.slice(0, n).join('/');
      if (!(RANK[folders.get(dir)] >= RANK[shown])) folders.set(dir, shown);
    }
  }
  return folders;
}
