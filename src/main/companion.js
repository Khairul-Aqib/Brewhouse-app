// Working on another of your computers from this one. Its Brewhouse is shown in a window of its own, with its own
// cookies and a preload that can only switch computers: that page must never get this PC's own connection.
// One of the two windows is visible at a time, so it feels like one.
import { BrowserWindow, ipcMain, session, shell } from 'electron';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { Paired, finder } from '../core/companion.js';
import { isWebLink } from '../core/links.js';
import { previewAddress } from '../core/preview.js';

const PARTITION = 'persist:brewhouse-companion';

export class Companion {
  constructor({ dir, root, hideInstead, local, windowOptions, music, previews, updates }) {
    Object.assign(this, { root, hideInstead, local, windowOptions, music, previews });
    this.paired = new Paired(dir);
    this.found = [];
    this.looked = 0;
    this.win = null; // the other computer's window, while it is shown
    this.on = 'local';
    const fromThere = (name, fn) => ipcMain.handle(name, (event, ...args) => {
      if (!this.win || event.sender !== this.win.webContents || event.senderFrame !== event.sender.mainFrame || !this.isThere(event.senderFrame.url)) throw new Error('Unknown sender.');
      return fn(...args);
    });
    fromThere('companion-host-list', () => this.list());
    // That page may ask to come back here or go to a computer already paired with. Pairing is done from this PC's own window.
    fromThere('companion-host-switch', (id) => this.switchTo(String(id)));
    // Music and the browser run on this PC. These are all it can ask of them: there is no picture of the page,
    // no files and no terminals.
    const tools = {
      'music-show': (box) => music.show(box),
      'music-bounds': (box) => music.setBounds(box),
      'music-hide': () => music.hide(),
      'music-act': (action, value) => music.act(String(action), value),
      'music-call': async (op, args) => {
        try { return { value: await music.call(String(op), args ?? {}) }; } catch (e) { return { error: e.message }; }
      },
      'music-listen': () => music.resend(),
      'update-status': () => updates.status(),
      'update-check': () => updates.check(),
      'update-restart': () => updates.restart(),
      'preview-show': (chatId, address, box) => {
        if (typeof chatId !== 'string' || !/^[\w-]{1,80}$/.test(chatId)) return { error: 'That chat is not known.' };
        const to = address == null ? null : previewAddress(address);
        if (address != null && !to) return { error: 'That is not a web address.' };
        return { info: previews.show(chatId, to, box) };
      },
      'preview-bounds': (box) => previews.setBounds(box),
      'preview-hide': () => previews.hide(),
      'preview-nav': (action) => previews.nav(String(action)),
      'preview-outside': () => previews.openOutside(),
      'preview-clear': async () => {
        try { await previews.clearData(); return {}; } catch (e) { return { error: e.message }; }
      },
    };
    for (const [name, fn] of Object.entries(tools)) fromThere(`companion-host-${name}`, fn);
  }

  // Takes this PC's music page and browser off the other computer's window, before that window goes or starts over.
  clear() {
    this.music.hide();
    this.previews.hide();
  }

  get session() { return session.fromPartition(PARTITION); }
  get visible() { return this.win && !this.win.isDestroyed() ? this.win : this.local(); }

  isThere(address) {
    const c = this.paired.computers.find((x) => x.id === this.on);
    try { return Boolean(c) && new URL(address).origin === new URL(c.url).origin; } catch { return false; }
  }

  async list(fresh = false) {
    if (fresh || Date.now() - this.looked > 20000) {
      this.looked = Date.now();
      this.looking = finder.find().then((found) => { this.found = found; });
    }
    await this.looking;
    const label = /^desktop-/i.test(hostname()) ? 'This PC' : 'This laptop';
    return { current: this.on, here: label, computers: this.paired.list(this.found) };
  }

  async pair(id, code) {
    const c = this.found.find((x) => x.id === id) ?? this.paired.computers.find((x) => x.id === id);
    if (!c) return { error: 'That computer is no longer there.' };
    if (!/^\d{6}$/.test(code)) return { error: 'The code is six digits.' };
    let res;
    try {
      res = await this.session.fetch(`${c.url}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }), credentials: 'include', signal: AbortSignal.timeout(10000) });
    } catch { return { error: `Cannot reach your ${c.label}.` }; }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { error: body.error || 'That did not work. Make a new code and try again.' };
    this.paired.add(c);
    return this.switchTo(id);
  }

  async switchTo(id) {
    if (id === 'local') { this.showLocal(); this.paired.use('local'); return {}; }
    const c = this.paired.computers.find((x) => x.id === id);
    if (!c) return { error: 'Connect to that computer first.' };
    if (this.opening) return {};
    this.opening = true;
    try {
      let me;
      try {
        me = await this.session.fetch(`${c.url}/api/me`, { credentials: 'include', signal: AbortSignal.timeout(6000) });
      } catch { return { error: `Cannot reach your ${c.label}. Check that it is on, with Brewhouse open.` }; }
      if (me.status === 401) return { needsCode: true };
      if (!me.ok || (await me.json().catch(() => ({}))).access !== 'full') return { error: `This PC is not allowed to use the whole window on your ${c.label}. Remove it there in Profile, Devices, and connect again.` };
      await this.show(c);
      this.paired.use(id);
      return {};
    } finally { this.opening = false; }
  }

  async show(c) {
    const before = this.win;
    const from = this.visible;
    const win = new BrowserWindow({
      ...this.windowOptions, show: false, ...from.getBounds(),
      webPreferences: { partition: PARTITION, preload: join(this.root, 'src/main/preload-companion.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    const origin = new URL(c.url).origin;
    const web = win.webContents;
    web.setWindowOpenHandler(({ url }) => {
      if (isWebLink(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    const stay = (e, url) => { try { if (new URL(url).origin === origin) return; } catch { /* refused below */ } e.preventDefault(); };
    web.on('will-navigate', stay);
    web.on('will-redirect', stay);
    web.on('did-start-navigation', (details) => { if (this.win === win && details.isMainFrame && !details.isSameDocument) this.clear(); });
    web.on('render-process-gone', () => { if (this.win === win) this.clear(); });
    const allowed = (permission) => ['notifications', 'clipboard-sanitized-write', 'fullscreen'].includes(permission);
    this.session.setPermissionRequestHandler((_web, permission, done) => done(allowed(permission)));
    this.session.setPermissionCheckHandler((_web, permission) => allowed(permission));
    // A way back that does not depend on the other computer's page, in case that is older or will not draw.
    web.on('before-input-event', (e, input) => {
      if (input.type !== 'keyDown' || !input.control || !input.shift || input.key.toLowerCase() !== 'l') return;
      e.preventDefault();
      this.switchTo('local');
    });
    // Closing this window is closing Brewhouse, with the same questions about anything still running here.
    win.on('close', (e) => {
      if (this.win !== win) return;
      e.preventDefault();
      if (this.hideInstead?.(win)) return; // by the clock, still connected
      this.showLocal();
      this.local().close();
    });
    this.clear();
    this.win = win;
    this.on = c.id;
    try {
      await win.loadURL(`${c.url}/desk`);
    } catch {
      this.win = before;
      this.on = 'local';
      win.destroy();
      throw new Error(`Your ${c.label} did not answer. Try again in a moment.`);
    }
    win.maximize();
    win.show();
    from.hide();
    if (before && !before.isDestroyed()) before.destroy();
  }

  showLocal() {
    const win = this.win;
    if (win) this.clear();
    this.win = null;
    this.on = 'local';
    const local = this.local();
    if (!local || local.isDestroyed()) return;
    local.show();
    local.focus();
    if (win && !win.isDestroyed()) setImmediate(() => win.destroy());
  }

  // When Brewhouse starts, it goes back to the computer it was last on, if that one answers.
  resume() {
    if (this.paired.last === 'local') return;
    const id = this.paired.last;
    this.switchTo(id).catch(() => {});
  }
}
