// Finds a risky shell command and says what it would change, before it runs.
// Adapted from the Blast Radius mod (Copyright 2026 Anthropic PBC, Apache-2.0): the same command checks,
// with PowerShell deletes added. Unlike the mod, it never runs the project's own code to list migrations.
import { readdirSync, lstatSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, relative, isAbsolute, dirname, basename } from 'node:path';
import { git } from './changes.js';

const LIST_MAX = 10;
const COUNT_MAX = 20000; // counting stops here, so a huge folder does not hold up the question
const PREFIXES = new Set(['command', 'exec', 'env', 'nohup', 'time', 'then', 'do', 'else', '!', '&']);
const READ_ONLY = new Set(['ls', 'cat', 'echo', 'printf', 'grep', 'rg', 'find', 'less', 'head', 'tail', 'cd', 'git']);
const POWERSHELL_DELETE = new Set(['remove-item', 'ri', 'rm', 'del', 'erase', 'rd', 'rmdir']);

const tokenize = (text) => [...text.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
const joinDir = (dir, arg) => (arg === undefined || arg === '~' || /^([\/~]|[A-Za-z]:)/.test(arg) ? arg ?? '~' : dir ? `${dir}/${arg}` : arg);

function segment(text, dir, powershell) {
  const words = tokenize(text.trim().replace(/^[({]+\s*/, '').replace(/\s*[)}]+$/, ''));
  while (words.length && (/^[A-Za-z_]\w*=/.test(words[0]) || PREFIXES.has(words[0]) || words[0] === 'sudo')) words.shift();
  const [first, ...args] = words;
  if (first === undefined) return null;
  const cmd = first.replace(/^\\/, '');
  const lower = cmd.toLowerCase();
  if (['cd', 'pushd', 'set-location', 'push-location'].includes(lower)) {
    const target = args.find((a) => !/^(-|\/d$)/i.test(a));
    return { cd: args[0] === '-' ? '-' : joinDir(dir, target) };
  }
  const flags = args.filter((a) => a.startsWith('-'));
  if (powershell && POWERSHELL_DELETE.has(lower)) {
    // PowerShell accepts any unique start of a parameter name, such as -r or -fo.
    if (flags.some((f) => /^-(r(e(c(u(r(se?)?)?)?)?)?|fo(r(ce?)?)?|rf|fr)$/i.test(f)) || args.some((a) => /^\/[sq]$/i.test(a))) {
      const targets = args.filter((a) => !/^[-\/]\w{0,12}$/.test(a)).flatMap((a) => a.split(',')).filter(Boolean);
      return { kind: 'rm', label: [cmd, ...flags].join(' '), targets, dir };
    }
  } else if (cmd === 'rm' || cmd.endsWith('/rm')) {
    if (flags.some((f) => f === '--recursive' || f === '--force' || /^-[^-]*[rRf]/.test(f))) {
      return { kind: 'rm', label: `rm ${flags.join(' ')}`, targets: args.filter((a) => !a.startsWith('-')), dir };
    }
  }
  if (lower === 'git' || lower === 'git.exe') {
    let gitDir = dir;
    let i = 0;
    while (i < args.length && args[i].startsWith('-')) {
      if (args[i] === '-C') { gitDir = joinDir(gitDir, args[i + 1]); i += 2; } else i += args[i] === '-c' ? 2 : 1;
    }
    const sub = args[i];
    const rest = args.slice(i + 1);
    const risk = (kind, label) => ({ kind, label, args: rest, dir: gitDir });
    if (sub === 'reset' && rest.includes('--hard')) return risk('git-reset', 'git reset --hard');
    if (sub === 'clean' && !rest.some((a) => a === '--dry-run' || /^-[a-zA-Z]*n/.test(a))) return risk('git-clean', 'git clean');
    if (sub === 'push' && rest.some((a) => a === '--force' || /^-[a-zA-Z]*f/.test(a) || a.startsWith('--force-with-lease') || a.startsWith('+'))) {
      return risk('git-push-force', 'git push --force');
    }
    const stagedOnly = sub === 'restore' && rest.includes('--staged') && !rest.includes('--worktree') && !rest.includes('-W');
    if ((sub === 'checkout' || sub === 'restore') && rest.includes('.') && !stagedOnly) return risk('git-checkout', `git ${sub} .`);
  }
  const joined = words.join(' ');
  if (/\balembic\s+upgrade\b|\bdb:migrate(?!:status\b)|\bprisma\s+migrate\s+(?!status\b)|\bmanage\.py\s+migrate\b/.test(joined)
    || (!READ_ONLY.has(lower) && args.includes('migrate'))) return { kind: 'migrate', label: 'database migration', dir };
  return null;
}

// The first risky part of a command line, or null.
export function classify(command, powershell = false) {
  let dir = null; // where a "cd" earlier on the line moved to
  for (const raw of String(command).split(/&&|\|\||;|\||\n/)) {
    const found = segment(raw, dir, powershell);
    if (!found) continue;
    if (found.cd === undefined) return found;
    dir = found.cd;
  }
  return null;
}

// Git Bash writes C:\ as /c/. Variables cannot be known, so such a path is not resolved.
function locate(base, path) {
  if (!path || path === '-' || /[$`%]/.test(path)) return null;
  let p = path.replace(/^~(?=$|[\/\\])/, homedir());
  if (process.platform === 'win32') p = p.replace(/^\/([A-Za-z])(\/|$)/, '$1:/');
  return resolve(base, p);
}

const size = (n) => {
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, n ? Math.floor(Math.log2(n) / 10) : 0);
  return `${(n / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`;
};

// Links are counted, never followed.
function walk(path, tally) {
  if (tally.files >= COUNT_MAX) return;
  let info;
  try { info = lstatSync(path); } catch { return; }
  if (info.isDirectory()) {
    let names = [];
    try { names = readdirSync(path); } catch {}
    for (const name of names) walk(join(path, name), tally);
    return;
  }
  tally.files++;
  tally.bytes += info.size;
  if (tally.list.length < LIST_MAX) tally.list.push(relative(tally.base, path) || path);
}

// Only * and ? in the last part of a path are expanded.
function expand(path) {
  const name = basename(path);
  if (!/[*?]/.test(name)) return [path];
  const test = new RegExp(`^${name.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');
  try { return readdirSync(dirname(path)).filter((n) => test.test(n)).map((n) => join(dirname(path), n)); } catch { return []; }
}

function measureDelete(risk, cwd) {
  const tally = { files: 0, bytes: 0, list: [], base: cwd };
  const unknown = [];
  let found = 0;
  for (const target of risk.targets) {
    const path = locate(cwd, target);
    if (!path) { unknown.push(target); continue; }
    for (const one of expand(path)) {
      try { lstatSync(one); } catch { continue; }
      found++;
      walk(one, tally);
    }
  }
  const note = `Paths: ${risk.targets.join(' ') || 'none given'}` + (unknown.length ? `. Could not work out: ${unknown.join(' ')}` : '');
  if (!found) return { summary: unknown.length ? 'delete files Brewhouse could not count' : 'delete nothing: no file matches', lines: [], note };
  return { summary: `delete ${tally.files >= COUNT_MAX ? 'over ' : ''}${tally.files} file${tally.files === 1 ? '' : 's'} (about ${size(tally.bytes)})`,
    lines: tally.list, more: Math.max(0, tally.files - tally.list.length), note };
}

const listed = (summary, rows, note) => ({ summary, lines: rows.slice(0, LIST_MAX), more: Math.max(0, rows.length - LIST_MAX), note });

async function measureGit(risk, cwd) {
  const out = async (...args) => (await git(cwd, args)).split('\n').filter(Boolean);
  if (risk.kind === 'git-clean') {
    const flags = risk.args.filter((a) => /^-[a-zA-Z]+$/.test(a)).map((a) => a.replace(/[finqe]/g, '')).filter((a) => a !== '-');
    const gone = (await out('clean', '-n', ...flags)).map((l) => l.replace(/^Would remove /, ''));
    return listed(`remove ${gone.length} untracked path${gone.length === 1 ? '' : 's'}`, gone, 'Untracked files are not in Git, so they cannot be recovered.');
  }
  if (risk.kind === 'git-push-force') {
    const [remote = 'origin', spec = ''] = risk.args.filter((a) => !a.startsWith('-'));
    const [source, target] = spec.replace(/^\+/, '').split(':');
    const branch = (target ?? source) && (target ?? source) !== 'HEAD' ? (target ?? source).replace(/^refs\/heads\//, '') : (await out('rev-parse', '--abbrev-ref', 'HEAD'))[0];
    const dropped = await out('log', '--oneline', '--no-decorate', `${source || 'HEAD'}..${remote}/${branch}`, '--');
    return listed(`force-push to ${remote}/${branch}: drops ${dropped.length} commit${dropped.length === 1 ? '' : 's'}`, dropped, 'As of the last fetch.');
  }
  const rows = (await out('status', '--porcelain')).filter((l) => !l.startsWith('??'));
  const lost = risk.kind === 'git-reset' ? rows : rows.filter((l) => l[1] !== ' ');
  return listed(`discard uncommitted changes in ${lost.length} file${lost.length === 1 ? '' : 's'}`, lost, 'Uncommitted changes cannot be recovered.');
}

// Never throws: a failed check is said, not hidden.
export async function measure(risk, project) {
  try {
    const cwd = risk.dir ? locate(project, risk.dir) : project;
    if (!cwd) return { summary: risk.label, lines: [], note: 'Brewhouse could not work out which folder this runs in.' };
    if (risk.kind === 'rm') return measureDelete(risk, cwd);
    if (risk.kind === 'migrate') return { summary: 'change the database', lines: [], note: 'Brewhouse does not run the project to list the pending migrations.' };
    // Git follows a repository's own settings, so only the trusted project is asked.
    const inside = relative(realpathSync(project), realpathSync(cwd));
    if (inside.startsWith('..') || isAbsolute(inside)) return { summary: risk.label, lines: [], note: `It runs outside this project (${cwd}), so Brewhouse did not check it.` };
    return await measureGit(risk, cwd);
  } catch (e) { return { summary: risk.label, lines: [], note: 'Could not check what it would change: ' + String(e.message).slice(0, 200) }; }
}

export const describe = (command, report) => [
  `This would ${report.summary}.`,
  ...(report.lines.length ? ['', ...report.lines.map((l) => '  ' + l), ...(report.more ? [`  + ${report.more} more`] : [])] : []),
  '', report.note ?? '', '', 'Command:', command,
].join('\n');
