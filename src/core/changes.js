// What changed in a project folder since its last commit, as Git sees it. Nothing is written.
import { execFile } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readMarks } from './gitMarks.js';

const FILE_LIMIT = 200;
const LINE_LIMIT = 400; // per file
const SIZE_LIMIT = 200 * 1024; // a larger new file is only named
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'; // for a repository with no commit yet

// -C instead of a working folder, so a program planted in the project is never picked up as "git".
// The settings and options stop a repository from having Git run another program.
export const git = (folder, args) => new Promise((ok, no) => {
  execFile('git', ['-C', folder, '-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', ...args],
    { maxBuffer: 20 * 1024 * 1024, windowsHide: true, timeout: 30000 }, (error, out) => (error ? no(error) : ok(out)));
});

const file = (path, status) => ({ path, status, added: 0, removed: 0, lines: [], cut: false });
const push = (f, line) => { if (f.lines.length < LINE_LIMIT) f.lines.push(line); else f.cut = true; };

function parseDiff(text) {
  const files = [];
  let f = null;
  let inHunk = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('diff --git ')) {
      f = file(line.slice(line.lastIndexOf(' b/') + 3), 'changed');
      inHunk = false;
      files.push(f);
    } else if (!f) continue;
    else if (line.startsWith('@@')) { inHunk = true; push(f, line); }
    else if (!inHunk) {
      if (line.startsWith('new file')) f.status = 'new';
      else if (line.startsWith('deleted file')) f.status = 'deleted';
      else if (line.startsWith('rename to ')) f.status = 'renamed';
      else if (line.startsWith('Binary files')) f.status = 'binary';
    } else if (line) {
      if (line[0] === '+') f.added++;
      else if (line[0] === '-') f.removed++;
      push(f, line.replace(/\r$/, ''));
    }
  }
  return files;
}

// A file Git does not track yet: all of it is new.
function untracked(folder, path) {
  const f = file(path, 'new');
  try {
    const full = join(folder, path);
    const info = lstatSync(full); // a link could point outside the project, so it is not followed
    if (!info.isFile() || info.size > SIZE_LIMIT) return f;
    const data = readFileSync(full);
    if (data.includes(0)) { f.status = 'binary'; return f; }
    const lines = data.toString('utf8').split(/\r?\n/);
    if (lines.at(-1) === '') lines.pop();
    f.added = lines.length;
    for (const line of lines) push(f, '+' + line);
  } catch { /* it went away while being read */ }
  return f;
}

// Only the state of each file, for the editor's marks. Far cheaper than reading every difference.
export async function fileMarks(folder) {
  try {
    const prefix = (await git(folder, ['rev-parse', '--show-prefix'])).trim();
    // "matching" names an ignored folder such as node_modules once, not every file in it.
    const status = await git(folder, ['--no-optional-locks', 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored=matching', '--', '.']);
    // A branch with no remote branch to compare with has nothing to call unpushed.
    const unpushed = await git(folder, ['diff', '@{upstream}...HEAD', '--relative', '--name-only', '--no-renames', '--no-ext-diff', '--no-textconv', '-z']).catch(() => '');
    return readMarks(status, unpushed, prefix);
  } catch { return { files: [], ignored: [] }; }
}

export async function projectChanges(folder) {
  try { await git(folder, ['rev-parse', '--is-inside-work-tree']); }
  catch (e) {
    return { error: e.code === 'ENOENT' ? 'Git is not installed, so Brewhouse cannot compare the files.'
      : 'This folder is not a Git repository, so there is nothing to compare against.' };
  }
  try {
    const base = await git(folder, ['rev-parse', '--verify', '-q', 'HEAD']).then(() => 'HEAD', () => EMPTY_TREE);
    const tracked = parseDiff(await git(folder, ['diff', base, '--relative', '--no-ext-diff', '--no-textconv', '--no-color']));
    const fresh = (await git(folder, ['ls-files', '--others', '--exclude-standard', '-z'])).split('\0').filter(Boolean);
    const files = [...tracked, ...fresh.slice(0, FILE_LIMIT).map((path) => untracked(folder, path))];
    return {
      files: files.slice(0, FILE_LIMIT),
      more: Math.max(0, tracked.length + fresh.length - FILE_LIMIT),
      added: files.reduce((n, f) => n + f.added, 0),
      removed: files.reduce((n, f) => n + f.removed, 0),
    };
  } catch (e) { return { error: 'Git could not read the changes. ' + String(e.message).slice(0, 300) }; }
}
