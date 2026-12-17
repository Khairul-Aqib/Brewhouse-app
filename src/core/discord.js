// Shows the song that is playing on your Discord profile. It talks to the Discord app on this computer over its
// local pipe: no Discord sign-in or token. Off unless it was turned on in Profile, Devices.
import { readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';

const CLIENT_ID = '1583177007464980493'; // Brewhouse in the Discord Developer Portal. Public.
const pipes = () => Array.from({ length: 10 }, (_, n) => `\\\\.\\pipe\\discord-ipc-${n}`);

// Discord refuses text shorter than 2 characters or longer than 128.
const text = (value) => String(value).slice(0, 128).padEnd(2, ' ');

// What Discord is told for what is playing, or null when there should be no status.
export function activityFor(now, at) {
  if (!now || !now.playing || now.ad || !now.title) return null;
  const activity = { type: 2, details: text(now.title) };
  if (now.artist) activity.state = text(now.artist);
  if (now.artUrl && now.artUrl.length <= 256) activity.assets = { large_image: now.artUrl };
  if (now.duration > 0) {
    const start = at - now.time * 1000;
    activity.timestamps = { start, end: start + now.duration * 1000 };
  }
  if (now.videoId) activity.buttons = [{ label: 'Listen on YouTube Music', url: `https://music.youtube.com/watch?v=${now.videoId}` }];
  return activity;
}

// Whether Discord already shows this. The clock is read in whole seconds, so it may wobble; a seek moves it further.
export function same(a, b) {
  if (!a || !b) return a === b;
  const { timestamps: ta, ...ra } = a, { timestamps: tb, ...rb } = b;
  if (JSON.stringify(ra) !== JSON.stringify(rb) || Boolean(ta) !== Boolean(tb)) return false;
  return !ta || (Math.abs(ta.start - tb.start) < 3000 && Math.abs(ta.end - tb.end) < 3000);
}

function frame(op, data) {
  const body = Buffer.from(JSON.stringify(data));
  const head = Buffer.alloc(8);
  head.writeInt32LE(op, 0);
  head.writeInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

// A connection that Discord has answered, or null.
function open(path) {
  return new Promise((done) => {
    const socket = net.createConnection(path);
    let buffer = Buffer.alloc(0), ready = false;
    const fail = () => { clearTimeout(timer); socket.destroy(); done(null); };
    const timer = setTimeout(fail, 3000);
    socket.on('error', fail);
    socket.on('close', fail);
    socket.once('connect', () => socket.write(frame(0, { v: 1, client_id: CLIENT_ID })));
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 8 && buffer.length >= 8 + buffer.readInt32LE(4)) {
        const op = buffer.readInt32LE(0), end = 8 + buffer.readInt32LE(4);
        let message = null;
        try { message = JSON.parse(buffer.subarray(8, end).toString()); } catch { /* not ours to read */ }
        buffer = buffer.subarray(end);
        if (op === 2) return socket.destroy();
        if (op === 3) socket.write(frame(4, message));
        if (op === 1 && !ready && message?.evt === 'READY') { ready = true; clearTimeout(timer); done(socket); }
      }
    });
  });
}

export class DiscordPresence {
  // read: async () => what is playing, or null.
  constructor({ dir, read, paths = pipes, every = 2000, gap = 4000, retry = 15000 }) {
    Object.assign(this, { read, paths, every, gap, retry });
    this.file = join(dir, 'discord.json');
    this.on = false;
    try { this.on = JSON.parse(readFileSync(this.file, 'utf8')).on === true; } catch { /* never turned on */ }
    this.socket = null;
    this.shown = null;
    this.sentAt = 0;
    this.triedAt = 0;
    this.busy = false;
    this.timer = null;
    if (this.on) this.start();
  }

  set(on) {
    this.on = on === true;
    try { writeFileSync(this.file, JSON.stringify({ on: this.on })); } catch { /* kept for this run only */ }
    if (this.on) this.start(); else this.stop();
    return this.on;
  }

  start() {
    if (this.timer) return;
    this.triedAt = 0;
    this.timer = setInterval(() => this.tick(), this.every);
    this.timer.unref?.();
  }

  // Discord takes the status down by itself when the connection closes.
  stop() {
    clearInterval(this.timer);
    this.timer = null;
    this.socket?.destroy();
    this.socket = null;
    this.shown = null;
  }

  async connect() {
    if (Date.now() - this.triedAt < this.retry) return;
    this.triedAt = Date.now();
    for (const path of this.paths()) {
      const socket = await open(path);
      if (!socket) continue;
      if (!this.timer) return void socket.destroy(); // turned off while connecting
      socket.on('close', () => { if (this.socket === socket) { this.socket = null; this.shown = null; } });
      this.socket = socket;
      this.shown = null;
      return;
    }
  }

  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      const now = await this.read().catch(() => null);
      let activity = activityFor(now, Date.now());
      if (!this.timer) return;
      if (!this.socket) {
        if (!activity) return;
        await this.connect();
        if (!this.socket) return;
        activity = activityFor(now, Date.now());
      }
      if (same(activity, this.shown) || Date.now() - this.sentAt < this.gap) return; // Discord allows 5 changes in 20 seconds
      this.socket.write(frame(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity }, nonce: String(Date.now()) }));
      this.shown = activity;
      this.sentAt = Date.now();
    } finally { this.busy = false; }
  }
}
