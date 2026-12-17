// Publishes a build from "npm run release" to GitHub, when the Publish button on the release card is pressed.
// The release is a draft until every file is up, so nobody is offered half an update.
import { execFile } from 'node:child_process';
import { createReadStream, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { githubAccounts } from './github.js';
import { releasePage, releaseStatus } from './releaseStatus.js';

// latest.yml is what installed apps look at, so it goes last.
const FILES = ['Brewhouse-Setup.exe.blockmap', 'Brewhouse-Setup.exe', 'latest.yml'];

// The GitHub sign-in already saved on this PC for that account. Git is run from the home folder, so that a
// project's own Git settings have no say in it.
function savedToken(account) {
  return new Promise((ok, no) => {
    const child = execFile('git', ['credential', 'fill'], { cwd: homedir(), windowsHide: true, timeout: 20000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' } }, (error, out) => {
      const token = error ? null : /^password=(.+)$/m.exec(out)?.[1]?.trim();
      if (token) ok(token);
      else no(new Error(`Could not use the GitHub sign-in for ${account}. Sign in again in Profile, GitHub.`));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(`protocol=https\nhost=github.com\nusername=${account}\n\n`);
  });
}

// Replaced by tests.
export const github = { api: 'https://api.github.com', uploads: 'https://uploads.github.com', accounts: githubAccounts, token: savedToken };

function target(folder) {
  const found = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/releases\/new$/.exec(releasePage(folder) ?? '');
  return found && { owner: found[1], repo: found[2] };
}

export class Publisher {
  constructor() { this.jobs = new Map(); } // project folder -> the publish under way, or how the last one ended

  // What the release card shows about publishing, or null when this build cannot be published from here.
  status(folder, build) {
    const to = build?.state === 'done' && target(folder);
    if (!to) return null;
    const page = `https://github.com/${to.owner}/${to.repo}/releases`;
    const links = { page: `${page}/tag/v${build.version}`, download: `${page}/latest/download/Brewhouse-Setup.exe` };
    const job = this.jobs.get(folder);
    if (job?.version === build.version) {
      const { state, files, error, finishing } = job;
      return { state, files: files.map((f) => ({ ...f })), error, finishing, ...links };
    }
    try {
      if (JSON.parse(readFileSync(join(folder, 'release', '.published.json'), 'utf8')).version === build.version) return { state: 'published', ...links };
    } catch { /* not published */ }
    return { state: 'ready', ...links };
  }

  cancel(folder) {
    const job = this.jobs.get(folder);
    if (job?.state === 'uploading' && !job.finishing) job.stop.abort();
  }

  // Resolves once it is over, however it went; how it went is in status().
  async publish(folder, notes) {
    if (this.jobs.get(folder)?.state === 'uploading') return;
    const build = releaseStatus(folder);
    const to = target(folder);
    if (build?.state !== 'done' || !to) throw new Error('There is no finished build to publish.');
    const job = { version: build.version, state: 'uploading', finishing: false, error: '', stop: new AbortController(), files: [] };
    this.jobs.set(folder, job);
    try {
      await this.run(folder, to, job, String(notes ?? '').slice(0, 20000));
      job.state = 'published';
      try { writeFileSync(join(folder, 'release', '.published.json'), JSON.stringify({ version: job.version })); } catch { /* the card forgets after a restart */ }
    } catch (e) {
      if (job.stop.signal.aborted) return void this.jobs.delete(folder);
      job.state = 'failed';
      job.error = String(e.message).slice(0, 600);
    }
  }

  async run(folder, to, job, notes) {
    if (!notes.trim()) throw new Error('There are no release notes. Wait for them to be written, or press Edit and write some.');
    const dir = join(folder, 'release');
    const tag = `v${job.version}`;
    job.files = FILES.map((name) => {
      try { return { name, sent: 0, size: statSync(join(dir, name)).size }; } catch { throw new Error(`${name} is not in the release folder. Run /release again.`); }
    });
    const latest = readFileSync(join(dir, 'latest.yml'), 'utf8');
    const setup = job.files.find((f) => f.name === 'Brewhouse-Setup.exe');
    if (!latest.split(/\r?\n/).includes(`version: ${job.version}`) || !latest.includes(`size: ${setup.size}`)) throw new Error(`The files in the release folder are not the ${job.version} build. Run /release again.`);

    const account = (await github.accounts()).find((a) => a.toLowerCase() === to.owner.toLowerCase());
    if (!account) throw new Error(`${to.owner} is not signed in to GitHub on this computer. Sign in from Profile, GitHub.`);
    const token = await github.token(account);
    const headers = { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'Brewhouse' };
    const repo = `${github.api}/repos/${to.owner}/${to.repo}`;
    const call = async (method, url, body, signal) => {
      let res;
      try {
        res = await fetch(url, { method, headers: { ...headers, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body), signal: signal ?? AbortSignal.timeout(30000) });
      } catch { throw new Error('Could not reach GitHub. Check your connection and try again.'); }
      const data = res.status === 204 ? null : await res.json().catch(() => null);
      if (res.ok) return data;
      if (res.status === 401) throw new Error(`GitHub did not accept the sign-in for ${account}. Sign in again in Profile, GitHub.`);
      throw Object.assign(new Error(`GitHub said no (${res.status}${data?.message ? `: ${data.message}` : ''}).`), { status: res.status });
    };
    const signal = job.stop.signal;

    // Drafts are only visible in the list, not by their tag.
    const there = (await call('GET', `${repo}/releases?per_page=100`)).find((r) => r.tag_name === tag);
    if (there) throw new Error(there.draft ? `There is already a draft for ${tag} on GitHub. Delete it there, then try again.` : `${tag} is already published.`);
    signal.throwIfAborted();
    // Not cancellable: if the answer were thrown away, a draft would be left behind that nothing knows about.
    const draft = await call('POST', `${repo}/releases`, { tag_name: tag, name: `Brewhouse ${job.version}`, body: notes, draft: true });
    const one = `${repo}/releases/${Number(draft.id)}`;
    try {
      for (const file of job.files) {
        signal.throwIfAborted();
        const reader = createReadStream(join(dir, file.name));
        async function* counted() {
          for await (const chunk of reader) { yield chunk; file.sent += chunk.length; }
        }
        let res;
        try {
          res = await fetch(`${github.uploads}/repos/${to.owner}/${to.repo}/releases/${Number(draft.id)}/assets?name=${encodeURIComponent(file.name)}`, {
            method: 'POST', headers: { ...headers, 'content-type': 'application/octet-stream', 'content-length': String(file.size) },
            body: counted(), duplex: 'half', signal,
          });
        } catch { throw new Error(`The upload of ${file.name} was interrupted. Check your connection and try again.`); }
        finally { reader.destroy(); }
        const data = await res.json().catch(() => null);
        if (!res.ok || data?.size !== file.size) throw new Error(`GitHub did not take ${file.name}${res.ok ? ' completely' : ` (${res.status})`}.`);
        file.sent = file.size;
      }
      signal.throwIfAborted();
    } catch (e) {
      await call('DELETE', one).catch(() => {});
      throw e;
    }
    job.finishing = true;
    try {
      await call('PATCH', one, { draft: false, make_latest: 'true' });
    } catch (e) {
      // The answer can be lost after GitHub has already made it public. Only something still a draft is removed.
      let now;
      try { now = await call('GET', one); } catch { throw new Error(`All files are up, but GitHub did not confirm that ${tag} is public. Look at the release page before trying again.`); }
      if (now?.draft === false) return;
      if (now?.draft === true) await call('DELETE', one).catch(() => {});
      throw e;
    }
  }
}
