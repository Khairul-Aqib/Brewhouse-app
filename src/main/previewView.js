// The built-in preview's pages. Each project has its own page, drawn by the main process over the editor.
// A page can only be a plain web address, has no access to Brewhouse, and cannot ask for permissions or download files.
import { WebContentsView, session } from 'electron';
import { isWebLink } from '../core/links.js';
import { previewBounds, previewKey } from '../core/preview.js';
import { zoomKey, zoomed } from '../core/zoom.js';

const PARTITION = 'persist:brewhouse-preview'; // its own cookies and storage, apart from the window's
const escape = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Shown when a page cannot be reached, such as a dev server that is not running yet.
const failed = (address, why) => 'data:text/html;charset=utf-8,' + encodeURIComponent(
  `<body style="margin:0;display:grid;place-items:center;height:100vh;background:#211815;color:#f6e9d8;font:14px 'Segoe UI',sans-serif">` +
  `<div style="max-width:420px;padding:24px"><h2 style="margin:0 0 8px;font-size:18px">This page did not open</h2>` +
  `<p style="color:#c4aa97;margin:0 0 6px;word-break:break-all">${escape(address)}</p><p style="color:#c4aa97;margin:0">${escape(why)}. ` +
  `If it is a dev server, start it in a terminal, then press reload.</p></div></body>`);

export class PreviewViews {
  // window: () => the main window. send: (chatId, info) tells the window what the page is doing. outside: (address) opens it in your browser.
  // keys: (chatId, name) hands the window a key the page was given, such as 'toggle' (Ctrl+Shift+Q) to close the browser part.
  constructor(window, send, outside, keys, partition = PARTITION) {
    this.partition = partition;
    this.window = window;
    this.send = send;
    this.outside = outside;
    this.keys = keys;
    this.views = new Map(); // chat id -> { view, shownAddress }
    this.current = null; // the one drawn now
    this.secured = false;
  }

  secure() {
    if (this.secured) return;
    this.secured = true;
    const ses = session.fromPartition(this.partition);
    ses.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
    ses.setPermissionCheckHandler(() => false);
    ses.on('will-download', (event) => event.preventDefault());
  }

  info(entry) {
    const c = entry.view.webContents;
    return {
      url: entry.failedAddress ?? c.getURL(), title: entry.failedAddress ? '' : c.getTitle(), loading: c.isLoading(),
      back: c.navigationHistory.canGoBack(), forward: c.navigationHistory.canGoForward(),
      zoom: Math.round(c.getZoomFactor() * 100),
    };
  }

  make(chatId) {
    this.secure();
    const view = new WebContentsView({ webPreferences: { partition: this.partition, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false } });
    view.setBackgroundColor('#ffffff');
    const entry = { view, failedAddress: null };
    const c = view.webContents;
    const push = () => { if (!c.isDestroyed()) this.send(chatId, this.info(entry)); };
    for (const name of ['did-navigate', 'did-navigate-in-page', 'page-title-updated', 'did-start-loading', 'did-stop-loading']) c.on(name, push);
    c.on('did-start-navigation', (details) => { if (details.isMainFrame && !details.isSameDocument && !details.url.startsWith('data:')) entry.failedAddress = null; });
    c.on('did-fail-load', (_event, code, why, address, isMainFrame) => {
      if (!isMainFrame || code === -3) return; // -3: the load was replaced by another
      entry.failedAddress = address;
      c.loadURL(failed(address, why)).catch(() => {});
    });
    // A page can only go to plain web addresses. A link that asks for a new window opens in this one.
    c.setWindowOpenHandler(({ url }) => { if (isWebLink(url)) c.loadURL(url).catch(() => {}); return { action: 'deny' }; });
    const only = (event, url) => { if (!isWebLink(url) && !url.startsWith('data:text/html;charset=utf-8,')) event.preventDefault(); };
    c.on('will-navigate', only);
    c.on('will-redirect', only);
    // A page that has the keyboard would swallow the browser part's keys, so they are taken before it sees them.
    c.on('before-input-event', (event, input) => {
      const zoom = zoomKey(input);
      if (zoom) { event.preventDefault(); return this.zoom(entry, chatId, zoom); }
      const name = previewKey(input);
      if (!name) return;
      event.preventDefault();
      if (name === 'reload' || name === 'back' || name === 'forward') return this.nav(name, entry);
      this.window()?.webContents.focus(); // the address bar and the window's own keys are in the window, not the page
      this.keys(chatId, name);
    });
    c.on('zoom-changed', (_event, direction) => this.zoom(entry, chatId, direction)); // Ctrl+wheel over the page
    entry.key = chatId;
    this.views.set(chatId, entry);
    return entry;
  }

  // A page's own zoom. Brewhouse's stays as it is.
  zoom(entry, key, action) {
    const c = entry.view.webContents;
    if (c.isDestroyed()) return;
    c.setZoomFactor(action === 'reset' ? 1 : zoomed(c.getZoomFactor(), action));
    this.send(key, this.info(entry));
  }

  // Draws this project's page in the box (the window's own measurements). With an address, opens it unless it is already open.
  show(chatId, address, box) {
    const win = this.window();
    if (!win) return null;
    const entry = this.views.get(chatId) ?? this.make(chatId);
    if (this.current?.view !== entry.view) {
      this.hide();
      win.contentView.addChildView(entry.view);
      this.current = entry;
    }
    this.setBounds(box);
    const c = entry.view.webContents;
    if (address && address !== (entry.failedAddress ?? c.getURL())) c.loadURL(address).catch(() => {});
    return this.info(entry);
  }

  setBounds(box) {
    const win = this.window();
    if (!win || !this.current) return;
    const [width, height] = win.getContentSize();
    const bounds = previewBounds(box, win.webContents.getZoomFactor(), { width, height });
    this.current.view.setVisible(Boolean(bounds));
    if (bounds) this.current.view.setBounds(bounds);
  }

  hide() {
    const win = this.window();
    if (win && this.current) { try { win.contentView.removeChildView(this.current.view); } catch { /* already removed */ } }
    this.current = null;
  }

  close(key) {
    const entry = this.views.get(key);
    if (!entry) return;
    if (this.current === entry) this.hide();
    this.views.delete(key);
    try { entry.view.webContents.close(); } catch { /* already gone */ }
  }

  nav(action, which = this.current) {
    if (action.startsWith('close:')) return this.close(action.slice(6)); // a tab that was closed
    const entry = which;
    if (!entry) return;
    const c = entry.view.webContents;
    if (action === 'back') c.navigationHistory.goBack();
    else if (action === 'forward') c.navigationHistory.goForward();
    else if (action === 'stop') c.stop();
    else if (action === 'zoom-reset') this.zoom(entry, entry.key, 'reset');
    else if (action === 'reload') { if (entry.failedAddress) c.loadURL(entry.failedAddress).catch(() => {}); else c.reload(); }
  }

  // Opens the page in your usual browser.
  openOutside() {
    const address = this.current ? this.info(this.current).url : '';
    if (isWebLink(address)) this.outside(address);
  }

  async still() {
    const c = this.current?.view.webContents;
    if (!c || c.isDestroyed()) return null;
    try { return (await c.capturePage()).toDataURL(); } catch { return null; }
  }

  // Signs you out of every site: cookies, what sites stored, the cache and remembered passwords for this session.
  async clearData() {
    const ses = session.fromPartition(this.partition);
    await ses.clearStorageData();
    await ses.clearCache();
    await ses.clearAuthCache();
    for (const { view } of this.views.values()) {
      const c = view.webContents;
      if (c.isDestroyed()) continue;
      c.navigationHistory.clear();
      c.reload();
    }
  }

  closeAll() {
    this.hide();
    for (const { view } of this.views.values()) { try { view.webContents.close(); } catch { /* already gone */ } }
    this.views.clear();
  }
}
