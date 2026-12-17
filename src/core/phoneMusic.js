// The music remote for a paired phone: what it may ask of the player on this computer, and which other computers
// of yours it can switch to. Everything not listed here is refused, so a phone can play music but cannot rate songs,
// change playlists or otherwise touch the YouTube account.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { hostname } from 'node:os';

const ACTS = new Set(['toggle', 'pause', 'next', 'previous', 'shuffle', 'repeat', 'mute', 'seek', 'volume']);
const only = (args, keys) => Object.fromEntries(keys.filter((k) => args?.[k] !== undefined).map((k) => [k, args[k]]));
const CALLS = {
  account: () => ({}),
  search: (a) => only(a, ['query', 'params']),
  browse: (a) => (/^(FEmusic_liked_playlists$|VL|MPRE|UC)/.test(String(a?.browseId)) ? only(a, ['browseId', 'params']) : null),
  play: (a) => only(a, ['videoId', 'playlistId', 'params']),
  enqueue: (a) => ({ videoId: a?.videoId, next: a?.next === true }),
  jump: (a) => only(a, ['index']),
  queue: () => ({}),
  lyrics: (a) => only(a, ['videoId', 'title', 'artist', 'duration']),
};

// One request from the phone, checked: the function that does it, or null if it is not allowed.
export function musicRequest(music, body) {
  const { op, args, value } = body ?? {};
  if (typeof op !== 'string') return null;
  if (ACTS.has(op)) return () => music.act(op, value);
  if (!Object.hasOwn(CALLS, op)) return null;
  const given = CALLS[op](args);
  return given ? () => music.call(op, given) : null;
}

// What the phone calls a computer. Windows names a desktop DESKTOP-something unless it was renamed.
const labelOf = (name) => (/^desktop-/i.test(name) ? 'PC' : 'Laptop');

// Your Windows computers on Tailscale, this one first, from "tailscale status --json".
export function computersIn(status, { secure, port }) {
  const of = (node, here) => {
    const dns = String(node.DNSName ?? '').replace(/\.$/, '').toLowerCase();
    const ip = (node.TailscaleIPs ?? []).find((a) => /^100\.[\d.]+$/.test(a));
    const host = secure ? (/^[a-z0-9.-]+\.ts\.net$/.test(dns) ? dns : null) : ip;
    if (!host || node.OS !== 'windows') return null;
    return { name: String(node.HostName), here, online: here || node.Online === true, url: `${secure ? 'https' : 'http'}://${host}:${port}` };
  };
  const found = [status.Self && of(status.Self, true), ...Object.values(status.Peer ?? {}).map((p) => of(p, false))].filter(Boolean);
  const labels = found.map((c) => labelOf(c.name));
  return found.map((c, i) => ({ ...c, label: labels.indexOf(labels[i]) === labels.lastIndexOf(labels[i]) ? labels[i] : c.name }));
}

// Being on in Tailscale is not the same as Brewhouse answering there, so each of the others is asked.
export async function withReady(list, ask = fetch) {
  return Promise.all(list.map(async (c) => {
    if (c.here || !c.online) return { ...c, ready: c.here };
    try {
      const res = await ask(`${c.url}/desk/manifest.json`, { redirect: 'error', signal: AbortSignal.timeout(2500) });
      return { ...c, ready: res.ok && (await res.json()).id === '/desk' };
    } catch { return { ...c, ready: false }; }
  }));
}

export async function computers(options) {
  const exe = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Tailscale', 'tailscale.exe');
  try {
    const { stdout } = await promisify(execFile)(exe, ['status', '--json'], { windowsHide: true, timeout: 8000 });
    return await withReady(computersIn(JSON.parse(stdout), options));
  } catch {
    return [{ name: hostname(), label: labelOf(hostname()), here: true, online: true, url: '' }];
  }
}
