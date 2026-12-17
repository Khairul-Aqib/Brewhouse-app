// YouTube Music, for the whole app rather than one chat. Its page is drawn only while the music part is open;
// the rest of the time it plays out of sight and the player bar in the window controls it.
import { WebContentsView, clipboard, session } from 'electron';
import { previewBounds, previewKey } from '../core/preview.js';
import { isWebLink } from '../core/links.js';
import { HOME, READ, actionScript, cleanMusic, isArt, isId, isMusicPage, pageScript } from '../core/music.js';
import { parsePage, parsePlainLyrics, parseTabs, queueItem } from '../core/musicParse.js';
import { findLyrics } from '../core/lyrics.js';

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const remember = (map, key, value, most) => { map.set(key, value); if (map.size > most) map.delete(map.keys().next().value); return value; };

const PARTITION = 'persist:brewhouse-preview'; // the browser's, so you are signed in once for both

export class MusicPlayer {
  // window: () => the main window. send: (state or null) tells the window what is playing. secure: limits the session.
  constructor(window, send, secure, keys = () => {}) {
    Object.assign(this, { window, send, secure, keys });
    this.view = null;
    this.attached = false;
    this.on = null; // the window its page is drawn on
    this.timer = null;
    this.busy = false;
    this.last = 'null';
    this.art = { from: '', data: '' };
    this.pictures = new Map();
    this.lyricsFor = new Map();
  }

  // The page, once it can answer. It is opened, out of sight, the first time anything is asked of it.
  async ready() {
    if (!this.view) this.make();
    for (let i = 0; i < 80 && this.view; i++) {
      const c = this.page();
      if (c && !c.isLoadingMainFrame()) {
        const ok = await c.executeJavaScript(`Boolean(document.querySelector('ytmusic-app')?.networkManager)`).catch(() => false);
        if (ok) return c;
      }
      await wait(250);
    }
    throw new Error('YouTube Music did not load. Check your connection, or open it to see why.');
  }

  async run(op, args) {
    const code = pageScript(op, args);
    if (!code) throw new Error('That is not something the music page can do.');
    const c = await this.ready();
    return c.executeJavaScript(code, true);
  }

  async json(op, args) { return JSON.parse(await this.run(op, args)); }

  // Everything our music page asks for.
  async call(op, args = {}) {
    switch (op) {
      case 'start': return void (await this.ready());
      case 'account': return this.run(op);
      case 'browse': case 'search': {
        const page = parsePage(await this.json(op, args));
        // A long playlist arrives a hundred songs at a time.
        for (let i = 0; page.more && op === 'browse' && /^VL/.test(args.browseId ?? '') && i < 15; i++) {
          const next = parsePage(await this.json('browse', { continuation: page.more }));
          page.more = next.more;
          const songs = next.sections.flatMap((s) => s.items);
          if (!songs.length || !page.sections.length) break;
          page.sections[0].items.push(...songs);
        }
        return page;
      }
      case 'related': {
        const { related } = parseTabs(await this.json('tabs', args));
        return related ? parsePage(await this.json('browse', { browseId: related })) : { sections: [] };
      }
      case 'lyrics': return this.lyrics(args);
      case 'queue': {
        const q = JSON.parse(await this.run(op));
        return { at: q.at, items: q.items.map(queueItem) };
      }
      case 'play': case 'move': case 'jump': case 'enqueue': return void (await this.run(op, args));
      case 'rate': return void (await this.json(op, args));
      case 'add': {
        const answer = await this.json(op, args);
        if (answer.status !== 'STATUS_SUCCEEDED') throw new Error('YouTube Music did not add the song to that playlist.');
        return;
      }
      case 'art': return this.picture(args.url);
      case 'copy':
        if (isId(args.videoId)) clipboard.writeText(`https://music.youtube.com/watch?v=${args.videoId}`);
        return;
      default: throw new Error('That is not something the music page can do.');
    }
  }

  async lyrics({ videoId, title, artist, duration }) {
    if (!isId(videoId) || typeof title !== 'string' || !title || typeof artist !== 'string' || !(duration > 0)) return { lines: [], plain: '' };
    if (this.lyricsFor.has(videoId)) return this.lyricsFor.get(videoId);
    let found = { lines: [], plain: '' }, failed = false;
    try { found = await findLyrics({ title: title.slice(0, 300), artist: artist.slice(0, 300), duration: Math.round(duration) }, fetch); } catch { failed = true; }
    try {
      const { lyrics } = parseTabs(await this.json('tabs', { videoId }));
      const plain = lyrics ? parsePlainLyrics(await this.json('browse', { browseId: lyrics })) : '';
      if (plain) found.plain = plain;
    } catch { failed = true; }
    return failed ? found : remember(this.lyricsFor, videoId, found, 100);
  }

  // A picture from Google, as data, so the window itself never loads anything from the web.
  async picture(address) {
    if (!isArt(address)) return '';
    if (this.pictures.has(address)) return this.pictures.get(address);
    try {
      const res = await session.fromPartition(PARTITION).fetch(address);
      const type = res.headers.get('content-type') ?? '';
      if (!res.ok || !/^image\/(png|jpeg|webp)/.test(type)) return '';
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length > 3 * 1024 * 1024) return '';
      return remember(this.pictures, address, `data:${type};base64,${bytes.toString('base64')}`, 300);
    } catch { return ''; }
  }

  make() {
    this.secure();
    const view = new WebContentsView({ webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false } });
    view.setBounds({ x: 0, y: 0, width: 1280, height: 800 }); // with no size their page never draws its player bar, whose buttons the phone needs
    view.setBackgroundColor('#030303');
    const c = view.webContents;
    c.setWindowOpenHandler(({ url }) => { if (isWebLink(url)) c.loadURL(url).catch(() => {}); return { action: 'deny' }; });
    const only = (event, url) => { if (!isWebLink(url)) event.preventDefault(); };
    c.on('will-navigate', only);
    c.on('will-redirect', only);
    // Their page would otherwise keep Ctrl+M to itself while it has the keyboard.
    c.on('before-input-event', (event, input) => {
      const name = previewKey(input);
      if (name !== 'music' && name !== 'chat') return;
      event.preventDefault();
      this.window()?.webContents.focus();
      if (!input.isAutoRepeat) this.keys(name);
    });
    c.loadURL(HOME).catch(() => {});
    this.view = view;
    this.timer = setInterval(() => this.poll(), 500);
  }

  show(box) {
    const win = this.window();
    if (!win) return;
    if (!this.view) this.make();
    if (this.attached && this.on !== win) this.hide();
    if (!this.attached) { win.contentView.addChildView(this.view); this.attached = true; this.on = win; }
    this.setBounds(box);
  }

  setBounds(box) {
    const win = this.on;
    if (!win || win.isDestroyed() || !this.attached) return;
    const [width, height] = win.getContentSize();
    const bounds = previewBounds(box, win.webContents.getZoomFactor(), { width, height });
    this.view.setVisible(Boolean(bounds));
    if (bounds) this.view.setBounds(bounds);
  }

  hide() {
    const win = this.on;
    if (win && !win.isDestroyed() && this.attached) { try { win.contentView.removeChildView(this.view); } catch { /* already removed */ } }
    this.attached = false;
    this.on = null;
  }

  // For a window that has only just started listening: the next look is sent even if nothing changed.
  resend() { this.last = ''; }

  // Scripts are run only while the page really is YouTube Music, not a sign-in page or anywhere a link led.
  page() {
    const c = this.view?.webContents;
    return c && !c.isDestroyed() && isMusicPage(c.getURL()) ? c : null;
  }

  async read() {
    const c = this.page();
    if (!c) return null;
    let raw;
    try { raw = await c.executeJavaScript(READ); } catch { return null; }
    const now = cleanMusic(raw);
    if (!now) return null;
    if (raw.art !== this.art.from) {
      this.art = { from: raw.art, data: '' };
      if (isArt(raw.art)) this.fetchArt(raw.art);
    }
    return { ...now, art: this.art.data };
  }

  // What is playing, with the cover's own address: Discord fetches the picture itself.
  async listening() {
    const now = await this.read();
    return now && { ...now, artUrl: isArt(this.art.from) ? this.art.from : '' };
  }

  async fetchArt(address) {
    const data = await this.picture(address);
    if (this.art.from === address) this.art.data = data;
  }

  async poll() {
    if (this.busy) return;
    this.busy = true;
    try {
      const state = await this.read();
      const text = JSON.stringify(state);
      if (text !== this.last && this.view) { this.last = text; this.send(state); }
    } finally { this.busy = false; }
  }

  async act(action, value) {
    if (action === 'stop') return this.close();
    const code = actionScript(action, value);
    const c = this.page();
    if (!code || !c) return;
    try { await c.executeJavaScript(code, true); } catch { /* the page is between loads */ }
  }

  reload() { this.view?.webContents.reload(); }

  close() {
    this.hide();
    clearInterval(this.timer);
    try { this.view?.webContents.close(); } catch { /* already gone */ }
    this.view = null;
    this.art = { from: '', data: '' };
    this.last = 'null';
    this.send(null);
  }
}
