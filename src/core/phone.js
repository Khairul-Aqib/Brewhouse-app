// Brewhouse on your phone: a small web page served from this PC, for your own phone over Tailscale.
// Off until turned on. It listens only on the Tailscale address, a phone is paired once with a code shown on
// the PC. With HTTPS turned on in Tailscale it is served securely, so the phone can install it as an app.
// A paired phone can read chats, send messages, stop a reply and answer requests. Folder paths, accounts and
// settings are never sent, and nothing here can trust a folder, turn on Auto or unlock.
// A device paired with full access (the pairing text says so) can also use Brewhouse's whole window in a browser:
// see desk.js. Devices paired before that existed keep the limits above.
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { pipeline } from 'node:stream';
import { hostname, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { readJson, writeJson } from './files.js';
import { kind as pictureKind } from './images.js';
import { pushKeys, sendPush, subscriptionOf } from './push.js';
import { computers, musicRequest } from './phoneMusic.js';
import { DESK_MANIFEST, DESK_PAGE, REMOTE, bridgeSource, changedParts, deskNotice, deskState, partsOf, revive } from './desk.js';

export const PHONE_PORT = 47821;
const CODE_LIFE = 5 * 60 * 1000;
const TRIES = 5;
const UPLOAD_LIMIT = 18 * 1024 * 1024; // 12 MB of attachments, as text
const DESK_LIMIT = 24 * 1024 * 1024; // the same, plus the rest of a message

// Tailscale gives each device an address in 100.64.0.0/10. The adapter's name is checked too, because some
// internet providers use the same range.
export function tailscaleAddress(interfaces = networkInterfaces()) {
  for (const [name, list] of Object.entries(interfaces)) {
    if (!/tailscale/i.test(name)) continue;
    const found = list.find((a) => a.family === 'IPv4' && /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(a.address));
    if (found) return found.address;
  }
  return null;
}

const TAILSCALE = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Tailscale', 'tailscale.exe');
const DAY = 24 * 60 * 60 * 1000;
// At startup Brewhouse can be up before Tailscale has its address, so it looks again for a while before giving up.
const TAILSCALE_RETRY = 5000;
const TAILSCALE_WAIT = 5 * 60 * 1000;

// The certificate Tailscale issues for this PC's name, or nothing while HTTPS is off in the Tailscale
// admin console. Tailscale renews it when it is due; the key stays in Brewhouse's data folder.
export async function tailscaleCertificate(dir) {
  const run = (args) => promisify(execFile)(TAILSCALE, args, { windowsHide: true, timeout: 90000 });
  const domain = JSON.parse((await run(['status', '--json'])).stdout).CertDomains?.[0];
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/.test(domain ?? '')) return null;
  const certFile = join(dir, 'phone-cert.pem');
  const keyFile = join(dir, 'phone-key.pem');
  await run(['cert', `--cert-file=${certFile}`, `--key-file=${keyFile}`, domain]);
  return { domain, cert: readFileSync(certFile), key: readFileSync(keyFile) };
}

const hash = (token) => createHash('sha256').update(token).digest('hex');
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
};
// The whole window needs more than the phone page: its own styles, and the pictures CodeMirror and the terminal draw.
const DESK_HEADERS = {
  ...HEADERS,
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self'; font-src 'self' data:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
const ACTIONS = new Map([['/api/send', 'phoneSend'], ['/api/answer', 'phoneAnswer'], ['/api/stop', 'phoneStop'], ['/api/board', 'phoneBoard'], ['/api/checkin', 'phoneDismiss'], ['/api/later', 'phoneLater']]);
const PICTURES = ['latte', 'mocha', 'matcha', 'espresso'].flatMap((who) => ['idle', 'working', 'waiting'].map((mood) => `${who}-${mood}.png`));

// The only files that can be asked for. Nothing in a request is ever used as a path.
function filesIn(root) {
  const page = (name, type) => [join(root, 'src/phone', name), type];
  return new Map([
    ['/', page('index.html', 'text/html; charset=utf-8')],
    ['/app.js', page('app.js', 'text/javascript; charset=utf-8')],
    ['/style.css', page('style.css', 'text/css; charset=utf-8')],
    ['/manifest.json', page('manifest.json', 'application/manifest+json')],
    ['/sw.js', page('sw.js', 'text/javascript; charset=utf-8')],
    ['/music.js', page('music.js', 'text/javascript; charset=utf-8')],
    ['/music.css', page('music.css', 'text/css; charset=utf-8')],
    ['/icon.png', [join(root, 'assets/icon.png'), 'image/png']],
    ['/icon-192.png', page('icon-192.png', 'image/png')],
    ['/icon-512.png', page('icon-512.png', 'image/png')],
    ['/icon-maskable.png', page('icon-maskable.png', 'image/png')],
    ...PICTURES.map((name) => [`/characters/${name}`, [join(root, 'assets/characters', name), 'image/png']]),
  ]);
}

export class PhoneAccess {
  // "desk" is { call(action, args), state() }, for devices with full access. "source" is all the others can reach: home(), project(id), chat(id), picture, logo, phoneSend, phoneAnswer, phoneStop, phoneBoard and phoneDismiss.
  constructor({ dir, root, source, desk = null, music = null, listComputers = computers, restart = null, address = tailscaleAddress, port = PHONE_PORT, now = Date.now, onChange = () => {}, certificate = null, push = fetch, retry = TAILSCALE_RETRY, wait = TAILSCALE_WAIT }) {
    this.restart = restart;
    Object.assign(this, { music, listComputers });
    Object.assign(this, { source, desk, root, address, port, now, onChange, certificate, push, retry, wait, files: filesIn(root) });
    this.streams = new Set(); // browsers watching for changes
    this.path = join(dir, 'phone.json');
    this.data = readJson(this.path, { on: false, devices: [] });
    this.server = null;
    this.host = null;
    this.code = null; // { digits, until, tries }
    this.error = null;
    this.domain = null; // set while served over HTTPS
    this.starting = null;
    this.renew = null;
    this.waiting = null; // { since, timer } while looking for Tailscale again
  }

  // The address to open on the phone.
  get url() { return this.domain ? `https://${this.domain}:${this.port}` : `http://${this.host}:${this.port}`; }

  // For the window on the PC.
  status() {
    const listening = Boolean(this.server?.listening);
    const code = this.code && this.code.until > this.now() ? this.code : null;
    return {
      on: this.data.on, listening, error: this.error,
      url: listening ? this.url : null, secure: Boolean(this.domain),
      code: code?.digits ?? null,
      devices: this.data.devices.map(({ id, name, added, access }) => ({ id, name, added, access: ['full', 'music'].includes(access) ? access : 'basic' })),
    };
  }

  save() { writeJson(this.path, this.data); }

  async turnOn() {
    this.data.on = true;
    this.save();
    await this.listen();
  }

  turnOff() {
    this.data.on = false;
    this.save();
    this.code = null;
    this.error = null;
    this.close();
    this.onChange();
  }

  // Also called when Brewhouse starts. Tailscale may not be ready yet, so this can be tried again.
  listen() {
    this.starting ??= this.start().finally(() => { this.starting = null; });
    return this.starting;
  }

  async start() {
    if (!this.data.on || this.server) return;
    this.error = null;
    const host = this.address();
    if (!host) {
      const since = this.waiting?.since ?? this.now();
      clearTimeout(this.waiting?.timer);
      this.waiting = null;
      if (this.now() - since < this.wait) {
        this.error = 'Waiting for Tailscale to start…';
        const timer = setTimeout(() => { if (this.waiting?.timer === timer) this.listen(); }, this.retry);
        timer.unref?.();
        this.waiting = { since, timer };
      } else {
        this.error = 'Tailscale was not found on this PC. Check that it is on and signed in.';
      }
      return this.onChange();
    }
    this.stopWaiting();
    let secure = null;
    try { secure = await this.certificate?.(); }
    catch (e) { this.error = `No secure certificate, so the plain address is used. ${String(e.stderr || e.message).trim().slice(0, 200)}`; }
    if (!this.data.on) return; // turned off while the certificate was being fetched
    const answer = (req, res) => this.answer(req, res);
    const server = secure ? createSecureServer({ cert: secure.cert, key: secure.key }, answer) : createServer(answer);
    server.requestTimeout = 120000; // an upload over mobile data takes a while
    server.maxConnections = 40;
    this.server = server;
    this.host = host;
    this.domain = secure?.domain ?? null;
    await new Promise((done) => {
      server.once('error', (e) => {
        this.error = e.code === 'EADDRINUSE' ? `Port ${this.port} is already in use.` : e.message;
        this.server = null;
        done();
      });
      server.listen(this.port, host, () => { this.port = server.address().port; done(); });
    });
    if (secure) {
      // Brewhouse may stay open for months, longer than a certificate lasts.
      this.renew = setInterval(() => this.certificate().then((next) => { if (next) this.server?.setSecureContext({ cert: next.cert, key: next.key }); }, () => {}), DAY);
      this.renew.unref();
    }
    this.onChange();
  }

  stopWaiting() {
    clearTimeout(this.waiting?.timer);
    this.waiting = null;
  }

  close() {
    this.stopWaiting();
    clearInterval(this.renew);
    this.server?.close();
    this.server?.closeAllConnections();
    this.server = null;
  }

  newCode() {
    if (!this.server?.listening) return;
    this.code = { digits: String(randomInt(1000000)).padStart(6, '0'), until: this.now() + CODE_LIFE, tries: 0 };
    this.onChange();
  }

  remove(id) {
    this.data.devices = this.data.devices.filter((d) => d.id !== id);
    for (const stream of this.streams) if (stream.device === id) stream.res.end();
    this.save();
    this.onChange();
  }

  // A notification for every phone that asked for them. A phone the push service has forgotten is dropped.
  async alert(message) {
    if (!this.data.on || !this.data.vapid) return;
    await Promise.all(this.data.devices.filter((d) => d.push).map(async (device) => {
      const status = await sendPush(device.push, this.data.vapid, JSON.stringify(message), this.push);
      if (status === 404 || status === 410) { delete device.push; this.save(); }
    }));
  }

  // A paired phone turning its notifications on or off.
  subscribe(req, reply) {
    if (!this.deviceOf(req)) return reply(401, { error: 'This phone is not paired.' });
    this.posted(req, reply, 3000, (body) => {
      const device = this.deviceOf(req);
      if (!device) return reply(401, { error: 'This phone is not paired.' });
      const subscription = body.off === true ? null : subscriptionOf(body);
      if (body.off !== true && !subscription) return reply(400, { error: 'This browser’s notification service is not one Brewhouse knows.' });
      if (subscription) device.push = subscription;
      else delete device.push;
      this.save();
      return reply(200, { ok: true });
    });
  }

  // The address typed on the phone: the number, or this PC's Tailscale name. Anything else is another website
  // pointing its own name at this PC.
  knownHost(value) {
    const name = hostname().toLowerCase();
    const [asked, port] = String(value ?? '').toLowerCase().split(':');
    if (this.domain) return port === String(this.port) && asked === this.domain; // the only name the certificate is for
    return port === String(this.port) && (asked === this.host || asked === name || (asked.startsWith(`${name}.`) && asked.endsWith('.ts.net')));
  }

  deviceOf(req) {
    const token = /(?:^|;\s*)phone=([A-Za-z0-9_-]{20,100})/.exec(req.headers.cookie ?? '')?.[1];
    return token ? this.data.devices.find((d) => d.token === hash(token)) ?? null : null;
  }

  // A device with full access may use the whole window. One paired before that existed has no such mark.
  deskOf(req) {
    const device = this.deviceOf(req);
    return this.desk && device?.access === 'full' ? device : null;
  }

  // A browser's window: its page, and the live changes that follow.
  deskPage(req, reply) {
    const device = this.deviceOf(req);
    if (!device) return reply(200, deskNotice('This device is not paired', 'Pair it first, with the code shown on your laptop in Profile, then Devices.', '/'), 'text/html; charset=utf-8', DESK_HEADERS);
    if (device.access !== 'full') {
      return reply(200, deskNotice('This device was paired for chat only', 'To use the whole window here, remove this device in Brewhouse on your laptop (Profile, then Devices) and pair it again. The pairing text explains what that allows.', '/'), 'text/html; charset=utf-8', DESK_HEADERS);
    }
    return reply(200, DESK_PAGE, 'text/html; charset=utf-8', DESK_HEADERS);
  }

  // Sends the state to every browser watching. Each is sent only the parts that changed since its last message.
  pushState(state = this.desk?.state()) {
    if (!this.streams.size || !state) return;
    const parts = partsOf(deskState(state));
    for (const stream of this.streams) this.sendState(stream, parts);
  }

  sendState(stream, parts) {
    const changed = changedParts(stream.last, parts);
    stream.last = parts;
    stream.seq += 1;
    const rest = Object.entries(changed).map(([key, text]) => `${JSON.stringify(key)}:${text}`).join(',');
    stream.res.write(`event: state\ndata: {"seq":${stream.seq}${rest ? ',' : ''}${rest}}\n\n`);
  }

  // Something other than the state, such as a question or terminal text, for every browser watching.
  pushEvent(name, data) {
    if (!this.streams.size) return;
    const text = `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const stream of this.streams) stream.res.write(text);
  }

  events(req, res) {
    const device = this.deskOf(req);
    if (!device) return res.writeHead(401, HEADERS) && res.end();
    const id = /^[a-f0-9]{8,64}$/.exec(new URL(req.url, 'http://phone').searchParams.get('c') ?? '')?.[0] ?? randomUUID();
    res.writeHead(200, { ...DESK_HEADERS, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform' });
    const stream = { id, device: device.id, res, last: {}, seq: 0 };
    this.streams.add(stream);
    res.write('retry: 3000\n\n');
    // New at every start, so that a page left open knows Brewhouse was restarted under it.
    this.boot ??= randomUUID();
    res.write(`event: boot\ndata: ${JSON.stringify(this.boot)}\n\n`);
    this.sendState(stream, partsOf(deskState(this.desk.state())));
    const beat = setInterval(() => res.write(': ping\n\n'), 20000);
    req.on('close', () => { clearInterval(beat); this.streams.delete(stream); });
  }

  // One action from a browser's window. Only the listed actions are done; a change is answered with the number of the
  // state message that follows it, which the browser waits for.
  deskCall(req, reply) {
    if (!this.deskOf(req)) return reply(401, { error: 'This device is not paired for the whole window.' });
    this.posted(req, reply, DESK_LIMIT, async (body) => {
      if (!this.deskOf(req)) return reply(401, { error: 'This device is not paired for the whole window.' });
      const action = String(body.channel);
      if (!REMOTE.has(action)) return reply(403, { error: 'That works only on your laptop.' });
      try {
        const result = await this.desk.call(action, Array.isArray(body.args) ? revive(body.args) : []);
        if (!this.deskOf(req)) return reply(401, { error: 'This device is not paired for the whole window.' });
        if (!result?.state) return reply(200, { value: result?.value ?? null });
        this.pushState();
        const mine = [...this.streams].find((s) => s.id === body.client);
        return reply(200, { seq: mine?.seq ?? 0 });
      } catch (e) {
        return reply(409, { error: String(e.message).slice(0, 400) });
      }
    });
  }

  // The window's own files, which only a device with full access is sent.
  deskFile(pathname) {
    const fixed = { '/dist/app.js': ['dist/app.js', 'text/javascript; charset=utf-8'], '/dist/app.css': ['dist/app.css', 'text/css; charset=utf-8'],
      '/src/ui/style.css': ['src/ui/style.css', 'text/css; charset=utf-8'], '/assets/icon.png': ['assets/icon.png', 'image/png'] }[pathname];
    if (fixed) return [join(this.root, fixed[0]), fixed[1]];
    const picture = /^\/assets\/(avatars|characters)\/([\w-]{1,60}\.png)$/.exec(pathname);
    return picture ? [join(this.root, 'assets', picture[1], picture[2]), 'image/png'] : null;
  }

  answer(req, res) {
    const reply = (status, body, type = 'application/json', more = {}) => {
      res.writeHead(status, { ...HEADERS, 'Content-Type': type, ...more });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    try {
      if (!this.knownHost(req.headers.host)) return reply(403, { error: 'Unknown address.' });
      const { pathname } = new URL(req.url, 'http://phone');
      if (req.method === 'POST' && pathname === '/api/pair') return this.pair(req, reply);
      // A phone paired for music gets the music and nothing else: no chats, no boards, no notifications about them.
      if (pathname.startsWith('/api/') && !/^\/api\/(me|music|music\/computers|music\/art)$/.test(pathname) && this.deviceOf(req)?.access === 'music') return reply(403, { error: 'This phone was paired for music only.' });
      if (req.method === 'POST' && pathname === '/api/push') return this.subscribe(req, reply);
      if (req.method === 'POST' && pathname === '/api/desk/rpc') return this.deskCall(req, reply);
      if (req.method === 'POST' && pathname === '/api/restart') return this.restartCall(req, reply);
      if (req.method === 'POST' && pathname === '/api/music') return this.musicCall(req, reply);
      const action = req.method === 'POST' && ACTIONS.get(pathname);
      if (action) return this.act(req, reply, action);
      if (req.method !== 'GET') return reply(405, { error: 'Not allowed.' });
      const file = this.files.get(pathname);
      if (file) return reply(200, readFileSync(file[0]), file[1]);
      if (pathname === '/desk/manifest.json') return reply(200, DESK_MANIFEST, 'application/manifest+json'); // a browser asks for this without a cookie
      if (pathname === '/desk' || pathname === '/desk/') return this.deskPage(req, reply);
      if (!this.deviceOf(req)) return reply(401, { error: 'This phone is not paired.' });
      if (pathname === '/api/me') return reply(200, { access: this.deskOf(req) ? 'full' : this.deviceOf(req).access === 'music' ? 'music' : 'basic', name: hostname() });
      if (pathname === '/api/desk/events') return this.events(req, res);
      if (pathname.startsWith('/api/music')) return this.musicRead(req, reply);
      if (pathname === '/desk/bridge.js' || pathname === '/dist/app.js' || pathname === '/dist/app.css' || pathname === '/src/ui/style.css' || pathname.startsWith('/assets/')) {
        if (!this.deskOf(req)) return reply(403, { error: 'This device was paired for chat only.' });
        if (pathname === '/desk/bridge.js') {
          const script = bridgeSource(readFileSync(join(this.root, 'src/ui/bridge.js'), 'utf8'), readFileSync(join(this.root, 'src/main/preload.cjs'), 'utf8'));
          return reply(200, script, 'text/javascript; charset=utf-8', DESK_HEADERS);
        }
        const found = this.deskFile(pathname);
        try { return found ? reply(200, readFileSync(found[0]), found[1], DESK_HEADERS) : reply(404, { error: 'Not found.' }); } catch { return reply(404, { error: 'Not found.' }); }
      }
      const shown = /^\/api\/desk\/img\/([0-9a-f]{32})\/([\w.-]{1,160})$/.exec(pathname);
      if (shown) return this.deskOf(req) ? this.sendPicture(this.source.imageFile?.(shown[1], shown[2]), reply) : reply(403, { error: 'This device was paired for chat only.' });
      const asked = /^\/api\/picture\/([0-9a-f]{32})\/(\d{1,6})\/(a|r)\/(\d{1,2})$/.exec(pathname);
      if (asked) return this.sendPicture(this.source.picture(asked[1], Number(asked[2]), asked[3], Number(asked[4])), reply);
      const video = /^\/api\/video\/([0-9a-f]{32})\/(\d{1,6})\/(\d)$/.exec(pathname);
      if (video) return this.sendVideo(this.source.video?.(video[1], Number(video[2]), Number(video[3])), req, res, reply);
      const logo = /^\/api\/logo\/([0-9a-f]{1,64})$/.exec(pathname);
      if (logo) return this.sendPicture(this.source.logo(logo[1]), reply);
      if (pathname === '/api/push-key') {
        if (!this.data.vapid) { this.data.vapid = pushKeys(); this.save(); }
        return reply(200, { key: this.data.vapid.publicKey });
      }
      const [, kind, id] = /^\/api\/(home|project|chat)(?:\/([0-9a-f]{1,64}))?$/.exec(pathname) ?? [];
      const found = kind === 'home' ? this.source.home() : kind && id ? this.source[kind](id) : null;
      // A project also says its repository and branch, which Git takes a moment over.
      if (found && kind === 'project' && this.source.repoLine) return this.source.repoLine(id).catch(() => null).then((repo) => reply(200, { ...found, repo }));
      return found ? reply(200, found) : reply(404, { error: 'Not found.' });
    } catch {
      return reply(500, { error: 'Brewhouse could not answer.' });
    }
  }

  // Only a file that really is a picture is sent, whatever its name says.
  sendPicture(path, reply) {
    let bytes = null;
    try { if (path && statSync(path).size <= 10 * 1024 * 1024) bytes = readFileSync(path); } catch { /* moved or deleted */ }
    const ext = bytes && pictureKind(bytes);
    if (!ext) return reply(404, { error: 'That picture is no longer there.' });
    return reply(200, bytes, `image/${ext === 'jpg' ? 'jpeg' : ext}`, { 'Cache-Control': 'private, max-age=600' });
  }

  // Sent in the pieces the player asks for, so it can jump to any moment without fetching the whole file.
  sendVideo(path, req, res, reply) {
    let size = 0;
    try { if (path) size = statSync(path).size; } catch { /* moved or deleted */ }
    if (!size) return reply(404, { error: 'That video is no longer there.' });
    let start = 0;
    let end = size - 1;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    const partly = Boolean(range && (range[1] || range[2]));
    if (partly) {
      if (range[1]) { start = Number(range[1]); if (range[2]) end = Math.min(Number(range[2]), end); }
      else start = Math.max(size - Number(range[2]), 0);
      if (start > end || start >= size) { res.writeHead(416, { ...HEADERS, 'Content-Range': `bytes */${size}` }); return res.end(); }
    }
    res.writeHead(partly ? 206 : 200, { ...HEADERS, 'Content-Type': /\.webm$/i.test(path) ? 'video/webm' : 'video/mp4', 'Content-Length': end - start + 1,
      'Accept-Ranges': 'bytes', ...(partly && { 'Content-Range': `bytes ${start}-${end}/${size}` }) });
    pipeline(createReadStream(path, { start, end }), res, () => {}); // a player often stops part way
  }

  // Reads what a page of ours posted. A page on another website cannot send this type without being allowed
  // to, and is never allowed.
  posted(req, reply, limit, done) {
    const { origin } = req.headers;
    if (req.headers['content-type'] !== 'application/json' || (origin && origin !== `${this.domain ? 'https' : 'http'}://${req.headers.host}`)) return reply(403, { error: 'Not allowed.' });
    const parts = [];
    let size = 0;
    req.on('data', (d) => {
      size += d.length;
      if (size > limit) req.destroy();
      else parts.push(d);
    });
    req.on('end', () => {
      let body;
      try { body = JSON.parse(Buffer.concat(parts).toString()); } catch { body = null; }
      done(body && typeof body === 'object' ? body : {});
    });
  }

  // The music remote. Any paired phone may use it; phoneMusic.js says for what.
  musicCall(req, reply) {
    if (!this.deviceOf(req)) return reply(401, { error: 'This phone is not paired.' });
    this.posted(req, reply, 10000, async (body) => {
      if (!this.deviceOf(req)) return reply(401, { error: 'This phone is not paired.' });
      const run = this.music && musicRequest(this.music, body);
      if (!run) return reply(403, { error: 'That works only on your computer.' });
      try { reply(200, { value: (await run()) ?? null }); }
      catch (e) { reply(409, { error: String(e.message).slice(0, 300) }); }
    });
  }

  async musicRead(req, reply) {
    try {
      const { pathname, searchParams } = new URL(req.url, 'http://phone');
      if (!this.music) return reply(404, { error: 'Not found.' });
      if (pathname === '/api/music') return reply(200, { now: await this.music.now() });
      if (pathname === '/api/music/computers') return reply(200, { computers: await this.listComputers({ secure: Boolean(this.domain), port: this.port }) });
      if (pathname === '/api/music/art') {
        const found = /^data:(image\/(?:png|jpeg|webp))[^,]*;base64,(.+)$/.exec(await this.music.picture(searchParams.get('u') ?? ''));
        return found ? reply(200, Buffer.from(found[2], 'base64'), found[1], { 'Cache-Control': 'private, max-age=86400' }) : reply(404, { error: 'Not found.' });
      }
      return reply(404, { error: 'Not found.' });
    } catch {
      return reply(500, { error: 'Brewhouse could not answer.' });
    }
  }

  // Restarting from the phone page, for full access only. The app refuses while something is running.
  restartCall(req, reply) {
    if (!this.deviceOf(req)) return reply(401, { error: 'This phone is not paired.' });
    if (!this.deskOf(req)) return reply(403, { error: 'This device was paired for chat only.' });
    this.posted(req, reply, 1000, async () => {
      if (!this.deskOf(req) || !this.restart) return reply(403, { error: 'Restarting is not possible from here.' });
      try { await this.restart(); reply(200, {}); }
      catch (e) { reply(409, { error: e.message }); }
    });
  }

  act(req, reply, action) {
    if (!this.deviceOf(req)) return reply(401, { error: 'This phone is not paired.' });
    // Only a message can carry attachments.
    this.posted(req, reply, action === 'phoneSend' ? UPLOAD_LIMIT : 100000, async (body) => {
      // A phone removed while it was sending gets nothing done.
      if (!this.deviceOf(req)) return reply(401, { error: 'This phone is not paired.' });
      try { reply(200, await this.source[action](body)); }
      catch (e) { reply(409, { error: String(e.message).replace(/[A-Za-z]:\\[^\n]*/g, 'a folder on your PC') }); }
    });
  }

  pair(req, reply) {
    this.posted(req, reply, 1000, (body) => {
      const given = String(body.code);
      const code = this.code;
      if (!code || code.until <= this.now()) return reply(403, { error: 'No code is waiting. Make a new one on your PC.' });
      if (given !== code.digits) {
        code.tries += 1;
        if (code.tries >= TRIES) this.code = null;
        this.onChange();
        return reply(403, { error: this.code ? 'That code is not right.' : 'Too many tries. Make a new code on your PC.' });
      }
      this.code = null; // each code works once
      const token = randomBytes(32).toString('base64url');
      const agent = String(req.headers['user-agent'] ?? '');
      // Enough to tell two computers apart in the list.
      const browser = /Edg\//.test(agent) ? 'Edge' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'Browser';
      const system = /Windows/.test(agent) ? ' on Windows' : /Macintosh/.test(agent) ? ' on a Mac' : /Linux/.test(agent) ? ' on Linux' : '';
      const name = /Android/i.test(agent) ? 'Android phone' : /iPhone|iPad/i.test(agent) ? 'iPhone or iPad' : `${browser}${system}`;
      this.data.devices.push({ id: randomUUID(), name, added: new Date(this.now()).toISOString(), token: hash(token), access: body.music === true ? 'music' : 'full' });
      this.save();
      this.onChange();
      return reply(200, { ok: true }, 'application/json', { 'Set-Cookie': `phone=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000${this.domain ? '; Secure' : ''}` });
    });
  }
}
