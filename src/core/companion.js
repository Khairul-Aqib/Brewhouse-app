// Your other computers that run Brewhouse, so this one can show their window. They are looked for on Tailscale and
// paired with the same code a phone or a browser uses; nothing new is opened up on the other computer.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { readJson, writeJson } from './files.js';
import { computersIn } from './phoneMusic.js';
import { PHONE_PORT } from './phone.js';

async function tailscaleStatus() {
  const exe = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Tailscale', 'tailscale.exe');
  const { stdout } = await promisify(execFile)(exe, ['status', '--json'], { windowsHide: true, timeout: 8000 });
  return JSON.parse(stdout);
}

async function isBrewhouse(url, ask) {
  try {
    const res = await ask(`${url}/desk/manifest.json`, { redirect: 'error', signal: AbortSignal.timeout(2500) });
    return res.ok && (await res.json()).id === '/desk';
  } catch {
    return false;
  }
}

// The others that answer as Brewhouse, each at the address that answered: its secure name first, then its number.
export async function findComputers({ status = tailscaleStatus, ask = fetch, port = PHONE_PORT } = {}) {
  let found;
  try { found = await status(); } catch { return []; } // no Tailscale here
  const secure = computersIn(found, { secure: true, port });
  const plain = computersIn(found, { secure: false, port });
  const names = [...new Set([...secure, ...plain].filter((c) => !c.here && c.online).map((c) => c.name))];
  const all = await Promise.all(names.map(async (name) => {
    for (const c of [secure, plain].map((list) => list.find((x) => x.name === name)).filter(Boolean)) {
      if (await isBrewhouse(c.url, ask)) return { id: name.toLowerCase(), label: c.label, url: c.url };
    }
    return null;
  }));
  return all.filter(Boolean);
}

// Replaced by tests.
export const finder = { find: findComputers };

// Which computers were paired with, and which one the window was last on.
export class Paired {
  constructor(dir) {
    this.path = join(dir, 'companion.json');
    let saved = null;
    try { saved = readJson(this.path, null); } catch { /* damaged: the same as none */ }
    this.computers = (Array.isArray(saved?.computers) ? saved.computers : [])
      .filter((c) => typeof c?.id === 'string' && typeof c.label === 'string' && /^https?:\/\/[^/]+$/.test(c.url));
    this.last = this.computers.some((c) => c.id === saved?.last) ? saved.last : 'local';
  }

  save() { writeJson(this.path, { computers: this.computers, last: this.last }); }

  add({ id, label, url }) {
    this.computers = [...this.computers.filter((c) => c.id !== id), { id, label, url }];
    this.save();
  }

  use(id) {
    this.last = id;
    this.save();
  }

  // For the switcher: paired ones whether they are on or not, then any that were found and could be paired.
  list(found) {
    const on = new Map(found.map((c) => [c.id, c]));
    return [
      ...this.computers.map((c) => ({ id: c.id, label: c.label, online: on.has(c.id), paired: true })),
      ...found.filter((c) => !this.computers.some((p) => p.id === c.id)).map((c) => ({ id: c.id, label: c.label, online: true, paired: false })),
    ];
  }
}
