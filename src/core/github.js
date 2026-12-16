// Which repository, branch and GitHub account a project uses, and changing them. Git and the Git Credential
// Manager that comes with it do the work, so no password or token passes through Brewhouse. Nothing is uploaded.
import { execFile } from 'node:child_process';
import { git } from './changes.js';

export const isAccount = (name) => typeof name === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,38}$/.test(name);

// A web address of a repository, without any name or token written into it.
export function parseRemote(address) {
  const text = String(address ?? '').trim();
  const web = /^(https?):\/\/(?:([^@/]*)@)?([^/]+)\/(.+?)(?:\.git)?\/?$/i.exec(text);
  const ssh = web ? null : /^(?:ssh:\/\/)?(?:[\w.-]+)@([\w.-]+)[:/](.+?)(?:\.git)?\/?$/i.exec(text);
  if (!web && !ssh) return text ? { host: '', repo: '', url: '', ssh: false, user: '' } : null;
  const host = (web ? web[3] : ssh[1]).toLowerCase();
  const repo = web ? web[4] : ssh[2];
  const user = web?.[2] && !web[2].includes(':') && isAccount(web[2]) ? web[2] : '';
  return { host, repo, url: web ? `${web[1]}://${web[3]}/${repo}` : `git@${host}:${repo}`, ssh: Boolean(ssh), user };
}

// What may be set as a repository address: GitHub only. Git also accepts addresses that run programs.
export function githubAddress(input) {
  const text = String(input ?? '').trim();
  const m = /^(?:https:\/\/github\.com\/|git@github\.com:|github\.com\/)?([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([\w.-]{1,100}?)(?:\.git)?\/?$/i.exec(text);
  if (!m || m[2] === '.' || m[2] === '..') return null;
  return text.startsWith('git@') ? `git@github.com:${m[1]}/${m[2]}.git` : `https://github.com/${m[1]}/${m[2]}.git`;
}

const read = (folder, args) => git(folder, args).then((out) => out.trim(), () => '');

// The counts from `git status --porcelain=v2 --branch`.
export function parseStatus(text) {
  const out = { branch: '', changes: 0, ahead: null, behind: 0, started: true };
  for (const line of text.split('\n')) {
    if (line.startsWith('# branch.head ')) out.branch = line.slice(14).trim();
    else if (line.startsWith('# branch.oid (initial)')) out.started = false;
    else if (line.startsWith('# branch.ab ')) {
      const m = /\+(\d+) -(\d+)/.exec(line);
      if (m) { out.ahead = Number(m[1]); out.behind = Number(m[2]); }
    } else if (line && !line.startsWith('#')) out.changes++;
  }
  return out;
}

export async function gitInfo(folder) {
  let status;
  // Without optional locks, so this never gets in the way of a commit being made at the same moment.
  try { status = parseStatus(await git(folder, ['--no-optional-locks', 'status', '--porcelain=v2', '--branch', '--untracked-files=all'])); }
  catch (e) { return /not a git repository/i.test(String(e.stderr ?? e.message)) ? { git: false } : { error: 'Git could not read this folder.' }; }
  const origin = parseRemote(await read(folder, ['config', '--get', 'remote.origin.url']));
  // With a repository but no branch followed yet, the commits that are on no remote are the ones not uploaded.
  if (origin && status.ahead === null && status.started) {
    const count = await read(folder, ['rev-list', '--count', 'HEAD', '--not', '--remotes']);
    if (count) status.ahead = Number(count);
  }
  const github = origin?.host === 'github.com';
  const set = github && !origin.ssh ? origin.user || await read(folder, ['config', '--get-urlmatch', 'credential.username', origin.url]) : '';
  return {
    git: true, branch: status.branch, changes: status.changes, ahead: origin ? status.ahead : null, behind: status.behind,
    remote: Boolean(origin), host: origin?.host ?? '', repo: origin?.repo ?? '', url: origin?.url ?? '', ssh: origin?.ssh ?? false,
    github, account: set,
    commitName: await read(folder, ['config', '--get', 'user.name']), commitEmail: await read(folder, ['config', '--get', 'user.email']),
    ownName: await read(folder, ['config', '--local', '--get', 'user.name']), ownEmail: await read(folder, ['config', '--local', '--get', 'user.email']),
  };
}

const plain = (value) => value.length <= 100 && !/[\r\n\0]/.test(value) && !value.startsWith('-');
// Removing a setting that is not there is not a problem.
const unset = (folder, key) => git(folder, ['config', '--local', '--unset-all', key]).catch((e) => { if (e.code !== 5) throw e; });
const put = (folder, key, value) => (value ? git(folder, ['config', '--local', '--replace-all', key, value]) : unset(folder, key));

// Changes one project's own settings. A field left out stays as it is; an empty name, email or account goes back
// to your usual one. Everything is checked before anything is written.
export async function gitSet(folder, fields, accounts) {
  const { account, url, name, email } = fields ?? {};
  const info = await gitInfo(folder);
  if (!info.git) throw new Error(info.error ?? 'This folder is not a Git folder yet. Run "git init" in a terminal first.');
  const address = url?.trim() && url.trim() !== info.url ? githubAddress(url) : '';
  if (address === null) throw new Error('Use a GitHub address, such as https://github.com/you/project');
  if (account && !accounts.includes(account)) throw new Error('That account is not signed in on the laptop.');
  for (const value of [name, email]) if (value !== undefined && !plain(String(value).trim())) throw new Error('Keep the name and email on one line, up to 100 characters.');
  if (address) await git(folder, info.remote ? ['remote', 'set-url', 'origin', address] : ['remote', 'add', 'origin', address]);
  if (account !== undefined) {
    // A name written into the address would win over the setting, so it is taken out.
    const now = parseRemote(await read(folder, ['config', '--get', 'remote.origin.url']));
    if (now?.user) await git(folder, ['remote', 'set-url', 'origin', now.url]);
    await put(folder, 'credential.https://github.com.username', account);
  }
  if (name !== undefined) await put(folder, 'user.name', String(name).trim());
  if (email !== undefined) await put(folder, 'user.email', String(email).trim());
}

const manager = (args, timeout = 30000) => new Promise((ok, no) => {
  execFile('git', ['credential-manager', 'github', ...args], { windowsHide: true, timeout }, (error, out) => (error ? no(error) : ok(out)));
});

export const githubAccounts = async (run = manager) => (await run(['list'])).split('\n').map((l) => l.trim()).filter(isAccount);
// Opens GitHub's own sign-in window on this PC.
export const githubLogin = (run = manager) => run(['login'], 5 * 60 * 1000);
export async function githubLogout(account, run = manager) {
  if (!isAccount(account)) throw new Error('That is not an account name.');
  await run(['logout', account]);
}
