// Gets a new version ready to publish: tests, version bump, app, installer, check. Nothing is uploaded or committed.
//   npm run release            0.5.0 -> 0.5.1
//   npm run release -- minor   0.5.0 -> 0.6.0
// Progress is written to release/.progress.json, which Brewhouse shows as a card in the chat.
import { spawn } from 'node:child_process';
import { copyFileSync, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

if (process.platform !== 'win32') throw new Error('The installer is made on Windows.');
const bump = process.argv[2] ?? 'patch';
if (!['patch', 'minor', 'major'].includes(bump)) throw new Error('Say patch, minor or major.');

const root = join(import.meta.dirname, '..');
const out = join(root, 'release');
mkdirSync(join(out, '.node'), { recursive: true });
const read = (path, fallback) => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return fallback; } };
const version = () => read(join(root, 'package.json')).version;

const expected = { tests: 25, app: 4, installer: 95, check: 1, ...read(join(out, '.timings.json'), {}) };
const previous = version();
const [major, minor, patch] = previous.split('.').map(Number);
const next = { patch: [major, minor, patch + 1], minor: [major, minor + 1, 0], major: [major + 1, 0, 0] }[bump].join('.');
const progress = { id: Date.now(), pid: process.pid, state: 'running', version: next, previous, stage: 'tests', startedAt: Date.now(), stageAt: Date.now(), endedAt: null, expected, error: '' };
const save = () => {
  writeFileSync(join(out, '.progress.tmp'), JSON.stringify(progress));
  try { renameSync(join(out, '.progress.tmp'), join(out, '.progress.json')); } catch { /* being read right now; the next save lands */ }
};
const log = createWriteStream(join(out, '.release.log'));

function run(command) {
  return new Promise((done, fail) => {
    let text = '';
    const child = spawn(command, { cwd: root, shell: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const take = (d) => { text = (text + d).slice(-200000); log.write(d); };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('close', (code) => {
      if (code === 0) return done();
      const lines = text.replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/).filter((l) => l.trim());
      const failed = [...new Set(lines.filter((l) => /^\s*✖/.test(l) && !/failing tests/.test(l)))];
      fail(new Error((failed.length ? failed.slice(0, 4) : lines.slice(-6)).join('\n')));
    });
  });
}

const kept = new Map(); // package files as they were, put back if a later step fails
const stages = {
  tests: () => run('npm run build && npm test'), // some tests read the built window
  app: async () => {
    for (const name of ['package.json', 'package-lock.json']) kept.set(name, readFileSync(join(root, name)));
    await run(`npm version ${bump} --no-git-tag-version`);
    await run('npm run build');
  },
  installer: async () => {
    copyFileSync(process.execPath, join(out, '.node', 'node.exe'));
    await run('npx electron-builder --win --publish never');
  },
  check: async () => {
    const latest = readFileSync(join(out, 'latest.yml'), 'utf8');
    if (!latest.split(/\r?\n/).includes(`version: ${next}`)) throw new Error(`latest.yml does not say ${next}.`);
    for (const name of ['Brewhouse-Setup.exe', 'Brewhouse-Setup.exe.blockmap']) if (!existsSync(join(out, name))) throw new Error(`${name} was not made.`);
    if (!latest.includes(`size: ${statSync(join(out, 'Brewhouse-Setup.exe')).size}`)) throw new Error('latest.yml does not match Brewhouse-Setup.exe.');
  },
};

const took = {};
try {
  for (const [name, work] of Object.entries(stages)) {
    Object.assign(progress, { stage: name, stageAt: Date.now() });
    save();
    console.log(`${name}…`);
    await work();
    took[name] = Math.max(1, Math.round((Date.now() - progress.stageAt) / 1000));
  }
  Object.assign(progress, { state: 'done', endedAt: Date.now() });
  writeFileSync(join(out, '.timings.json'), JSON.stringify(took));
  console.log(`\nBrewhouse ${next} is ready to publish.\nTag: v${next}\nFolder: ${out}`);
} catch (e) {
  for (const [name, content] of kept) writeFileSync(join(root, name), content);
  Object.assign(progress, { state: 'failed', endedAt: Date.now(), error: e.message.slice(0, 1500) });
  console.error(`\nStopped at ${progress.stage}. Still on ${previous}.\n${e.message}\nFull log: ${join(out, '.release.log')}`);
  process.exitCode = 1;
}
save();
log.end();
