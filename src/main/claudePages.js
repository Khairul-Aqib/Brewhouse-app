// Claude's browser. Each chat gets one page of its own, in a window nobody sees, drawn off screen so that it keeps working
// (and can be photographed) whatever Brewhouse's own window is doing. It has no saved logins: its storage lives in memory
// and goes when the Claude session ends. It may only open pages on this computer. The browser part can show it live and pass
// your clicks and typing to it, so you can look or log in by hand.
import { BrowserWindow, session } from 'electron';
import { randomUUID } from 'node:crypto';
import { localAddress, READ_SCRIPT, FIND_SCRIPT, readText, keyName, cleanInput, PAGE_WIDTH, PAGE_HEIGHT } from '../core/browserTools.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const short = (text, n = 300) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const LEVELS = { error: 3, warning: 2 };

export class ClaudePages {
  // frame: (key, { data, width, height }) a picture of the page for the browser part. info: (key, state | null) what the page is doing.
  constructor({ frame = () => {}, info = () => {} } = {}) {
    this.frame = frame;
    this.info = info;
    this.pages = new Map(); // chat key -> page
  }

  // What the Claude session is given: it can use the page, and says when it is done.
  begin(key) {
    return { call: (tool, args) => this.call(key, tool, args), end: () => this.end(key) };
  }

  state(key) {
    const page = this.pages.get(key);
    if (!page) return { open: false };
    const c = page.win.webContents;
    const url = c.getURL();
    return { open: true, url: url === 'about:blank' ? '' : url, title: c.getTitle(), loading: c.isLoading(), busy: page.busy, back: c.navigationHistory.canGoBack(), forward: c.navigationHistory.canGoForward() };
  }

  push(key) { this.info(key, this.state(key)); }

  note(page, text) {
    page.errors.push(short(text));
    if (page.errors.length > 100) page.errors.shift();
  }

  // The page for this chat. It is made the first time anything needs it.
  page(key) {
    const had = this.pages.get(key);
    if (had) return had;
    const partition = `claude-${randomUUID()}`; // no "persist:" in front: nothing is kept on disk
    const ses = session.fromPartition(partition);
    ses.setPermissionRequestHandler((_c, _p, answer) => answer(false));
    ses.setPermissionCheckHandler(() => false);
    ses.on('will-download', (event) => event.preventDefault());
    const win = new BrowserWindow({
      show: false, width: PAGE_WIDTH, height: PAGE_HEIGHT, useContentSize: true, frame: false, skipTaskbar: true,
      webPreferences: { partition, offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false },
    });
    const c = win.webContents;
    c.setFrameRate(8);
    const page = { win, ses, partition, errors: [], busy: false, viewers: 0, last: 0, failure: null, queue: Promise.resolve(), dialogs: [] };
    this.pages.set(key, page);

    ses.webRequest.onCompleted((d) => { if (d.statusCode >= 400) this.note(page, `Request failed: ${d.method} ${d.url} answered ${d.statusCode}`); });
    ses.webRequest.onErrorOccurred((d) => { if (d.error !== 'net::ERR_ABORTED') this.note(page, `Request failed: ${d.method} ${d.url} (${d.error})`); });
    c.on('console-message', (event, level, message, line, source) => {
      const d = typeof event?.message === 'string' ? event : { level, message, lineNumber: line, sourceId: source };
      const rank = typeof d.level === 'string' ? LEVELS[d.level] : d.level;
      if (/Electron Security Warning/.test(d.message)) return; // Electron's own note about pages without a security policy, which says nothing about the page
      if (rank === 3 || rank === 2) this.note(page, `${rank === 3 ? 'Error' : 'Warning'}: ${d.message}${d.sourceId ? ` (${String(d.sourceId).split('/').pop()}:${d.lineNumber})` : ''}`);
    });
    c.on('did-fail-load', (_e, code, why, address, main) => { if (main && code !== -3) page.failure = `${why} (${address})`; });
    c.on('render-process-gone', (_e, details) => { this.note(page, `The page crashed (${details.reason}).`); this.end(key); });
    // Alerts would stop the page and open a window nobody can see, so they are answered here and reported: alert is closed, confirm says no.
    c.on('dom-ready', () => c.executeJavaScript(`(() => { const say = (k, m) => console.warn('[page dialog] ' + k + ': ' + String(m)); window.alert = (m) => say('alert', m); window.confirm = (m) => { say('confirm answered No', m); return false; }; window.prompt = (m) => { say('prompt answered with nothing', m); return null; }; })()`).catch(() => {}));
    // Only pages on this computer, also after a redirect or a link.
    const only = (event, url) => { if (!localAddress(url)) { event.preventDefault(); this.note(page, `Blocked: the page tried to go to ${short(url, 120)}, which is not on this computer.`); } };
    c.on('will-navigate', only);
    c.on('will-redirect', only);
    c.setWindowOpenHandler(({ url }) => { const to = localAddress(url); if (to) c.loadURL(to).catch(() => {}); else this.note(page, `Blocked: a link tried to open ${short(url, 120)}, which is not on this computer.`); return { action: 'deny' }; });
    for (const name of ['did-navigate', 'did-navigate-in-page', 'page-title-updated', 'did-start-loading', 'did-stop-loading']) c.on(name, () => this.push(key));
    // A picture for the browser part, only while it is looking.
    c.on('paint', (_e, _dirty, image) => {
      const now = Date.now();
      if (!page.viewers || now - page.last < 90) return;
      page.last = now;
      try { const size = image.getSize(); this.frame(key, { data: image.toJPEG(70).toString('base64'), width: size.width, height: size.height }); } catch { /* a frame is skipped */ }
    });
    win.on('closed', () => { if (this.pages.get(key) === page) { this.pages.delete(key); this.info(key, { open: false }); } });
    return page;
  }

  // The browser part starts or stops looking.
  watch(key, on) {
    const page = this.page(key);
    page.viewers = on ? 1 : 0;
    page.win.webContents.setFrameRate(on ? 15 : 8);
    if (on) { page.last = 0; page.win.webContents.invalidate(); }
    this.push(key);
    return this.state(key);
  }

  // Your clicks and typing, from the browser part.
  input(key, event) {
    const page = this.pages.get(key);
    const clean = cleanInput(event);
    if (!page || !clean || page.win.isDestroyed()) return;
    page.win.webContents.sendInputEvent(clean);
  }

  async go(key, address) {
    const to = localAddress(address);
    if (!to) return { error: 'Only pages on this computer can be opened here, such as localhost:5173.' };
    const page = this.page(key);
    page.failure = null;
    await page.win.webContents.loadURL(to).catch(() => {});
    this.push(key);
    return this.state(key);
  }

  nav(key, action) {
    const c = this.pages.get(key)?.win.webContents;
    if (!c) return;
    if (action === 'back') c.navigationHistory.goBack();
    else if (action === 'forward') c.navigationHistory.goForward();
    else if (action === 'reload') c.reload();
    else if (action === 'stop') c.stop();
  }

  // Ends the Claude session's page: its window, its pages and everything it stored.
  async end(key) {
    const page = this.pages.get(key);
    if (!page) return;
    this.pages.delete(key);
    try { if (!page.win.isDestroyed()) page.win.destroy(); } catch { /* already gone */ }
    try { await page.ses.clearStorageData(); await page.ses.clearCache(); } catch { /* the session is gone with the window */ }
    this.info(key, { open: false });
  }

  closeAll() { for (const key of [...this.pages.keys()]) this.end(key); }

  // One tool call from Claude. Calls to one page wait their turn, so two never act at once.
  call(key, tool, args = {}) {
    const page = this.page(key);
    const run = page.queue.then(async () => {
      page.busy = true; this.push(key);
      try { return await this.run(page, tool, args ?? {}); } catch (e) { return { error: `That did not work: ${short(e.message, 200)}` }; } finally { page.busy = false; this.push(key); }
    });
    page.queue = run.catch(() => {});
    return run;
  }

  // Waits for the page to stop loading, then a moment for it to draw what the load asked for.
  async settle(page, ms = 10000) {
    const c = page.win.webContents;
    await wait(350);
    const until = Date.now() + ms;
    while (c.isLoading() && Date.now() < until) await wait(100);
    await wait(250);
  }

  where(page) {
    const c = page.win.webContents;
    return `${c.getTitle() || '(no title)'} (${c.getURL()})`;
  }

  // What the page said about itself (alerts) while a step ran.
  said(page, from) {
    const fresh = page.errors.slice(from).filter((e) => e.includes('[page dialog]'));
    return fresh.length ? '\n' + fresh.map((e) => e.replace('Warning: [page dialog]', 'The page showed a dialog:')).join('\n') : '';
  }

  async find(page, n) {
    if (!Number.isInteger(n) || n < 1) return { error: 'Give the [number] shown by read_page.' };
    return page.win.webContents.executeJavaScript(FIND_SCRIPT(n));
  }

  async run(page, tool, args) {
    const c = page.win.webContents;
    const blank = c.getURL() === '' || c.getURL() === 'about:blank';
    const from = page.errors.length;
    if (tool === 'open_page') {
      const to = localAddress(args.url);
      if (!to) return { error: 'Only pages on this computer can be opened, such as http://localhost:5173.' };
      page.failure = null;
      await Promise.race([c.loadURL(to).catch(() => {}), wait(20000)]);
      await this.settle(page);
      if (page.failure) return { error: `Could not open ${to}: ${page.failure}. If it is a dev server, it may not be running.` };
      return { text: readText(await c.executeJavaScript(READ_SCRIPT(false))) };
    }
    if (blank && tool !== 'console_errors' && tool !== 'wait_for') return { error: 'No page is open yet. Use open_page first.' };
    if (tool === 'read_page') return { text: readText(await c.executeJavaScript(READ_SCRIPT(args.more_text === true))) };
    if (tool === 'screenshot') {
      const image = await c.capturePage();
      if (image.isEmpty()) return { error: 'The page has nothing to show yet.' };
      return { text: `Screenshot of ${this.where(page)}`, image: { data: image.toJPEG(70).toString('base64'), mime: 'image/jpeg' } };
    }
    if (tool === 'console_errors') {
      const lines = page.errors.filter((e) => !e.includes('[page dialog]'));
      page.errors = page.errors.filter((e) => e.includes('[page dialog]'));
      return { text: lines.length ? lines.join('\n') : 'No errors or warnings since the last check.' };
    }
    if (tool === 'click') {
      const at = await this.find(page, args.ref);
      if (at.error) return at;
      c.focus();
      c.sendInputEvent({ type: 'mouseMove', x: at.x, y: at.y });
      c.sendInputEvent({ type: 'mouseDown', x: at.x, y: at.y, button: 'left', clickCount: 1 });
      c.sendInputEvent({ type: 'mouseUp', x: at.x, y: at.y, button: 'left', clickCount: 1 });
      await this.settle(page);
      return { text: `Clicked [${args.ref}] ${at.tag}${at.name ? ` "${at.name}"` : ''}. Now on: ${this.where(page)}${this.said(page, from)}` };
    }
    if (tool === 'type_text') {
      const at = await this.find(page, args.ref);
      if (at.error) return at;
      const text = String(args.text ?? '');
      c.focus();
      const ready = await c.executeJavaScript(`(() => { const el = window.__brewhouseRefs[${args.ref - 1}]; el.focus();
        try { if (${args.append === true}) { if (el.setSelectionRange) el.setSelectionRange(el.value.length, el.value.length); } else if (el.select) el.select(); } catch (e) {}
        return { editable: el.isContentEditable || /^(input|textarea)$/i.test(el.tagName), focused: document.activeElement === el }; })()`);
      if (!ready.editable) return { error: `[${args.ref}] is not something that can be typed into.` };
      await c.insertText(text);
      // If the page did not take it, set it the way a page's own script would.
      const took = await c.executeJavaScript(`(() => { const el = window.__brewhouseRefs[${args.ref - 1}]; const v = el.isContentEditable ? el.innerText : el.value;
        if (${JSON.stringify(text)} && !String(v).includes(${JSON.stringify(text)})) {
          if (el.isContentEditable) { el.innerText = ${JSON.stringify(text)}; } else { const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set; set.call(el, ${args.append === true ? 'el.value + ' : ''}${JSON.stringify(text)}); }
          el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return 'set'; }
        return 'typed'; })()`);
      if (args.submit === true) await this.press(c, 'Enter');
      await this.settle(page, 5000);
      return { text: `Typed ${text.length} character${text.length === 1 ? '' : 's'} into [${args.ref}]${took === 'set' ? ' (set directly)' : ''}${args.submit === true ? ' and pressed Enter' : ''}. Now on: ${this.where(page)}${this.said(page, from)}` };
    }
    if (tool === 'select_option') {
      const at = await this.find(page, args.ref);
      if (at.error) return at;
      const picked = await c.executeJavaScript(`(() => { const el = window.__brewhouseRefs[${args.ref - 1}]; if (!el || el.tagName !== 'SELECT') return null;
        const want = ${JSON.stringify(String(args.option ?? ''))}.toLowerCase(); const opts = [...el.options];
        const o = opts.find((x) => x.text.trim().toLowerCase() === want || x.value.toLowerCase() === want) || opts.find((x) => x.text.toLowerCase().includes(want));
        if (!o) return ''; el.value = o.value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return o.text.trim(); })()`);
      if (picked === null) return { error: `[${args.ref}] is not a drop-down list.` };
      if (picked === '') return { error: `No option in [${args.ref}] matches "${short(args.option, 60)}". Use read_page to see the options.` };
      await this.settle(page, 5000);
      return { text: `Chose "${picked}" in [${args.ref}].${this.said(page, from)}` };
    }
    if (tool === 'press_key') {
      const key = keyName(args.key);
      if (!key) return { error: 'That key is not one Claude can press. Use Enter, Tab, Escape, Backspace, Delete, Space, the arrow keys, Home, End, PageUp or PageDown.' };
      c.focus();
      await this.press(c, key);
      await this.settle(page, 5000);
      return { text: `Pressed ${key}. Now on: ${this.where(page)}${this.said(page, from)}` };
    }
    if (tool === 'scroll') {
      const at = await c.executeJavaScript(`(() => { const to = ${JSON.stringify(String(args.to))}; const h = innerHeight * 0.85;
        if (to === 'top') scrollTo(0, 0); else if (to === 'bottom') scrollTo(0, document.documentElement.scrollHeight); else scrollBy(0, to === 'up' ? -h : h);
        return { y: Math.round(scrollY), of: Math.round(document.documentElement.scrollHeight - innerHeight) }; })()`);
      await wait(200);
      return { text: `Scrolled to ${at.y} of ${Math.max(0, at.of)}.` };
    }
    if (tool === 'wait_for') {
      const seconds = Math.max(0, Math.min(30, Number(args.seconds) || 0));
      if (typeof args.text === 'string' && args.text) {
        const until = Date.now() + (seconds || 10) * 1000;
        while (Date.now() < until) {
          if (await c.executeJavaScript(`document.body ? document.body.innerText.includes(${JSON.stringify(args.text)}) : false`).catch(() => false)) return { text: `The text "${short(args.text, 60)}" is on the page.` };
          await wait(250);
        }
        return { error: `"${short(args.text, 60)}" did not appear within ${seconds || 10} seconds.` };
      }
      await wait(seconds * 1000);
      return { text: `Waited ${seconds} seconds.` };
    }
    return { error: 'Unknown browser tool.' };
  }

  async press(c, key) {
    c.sendInputEvent({ type: 'keyDown', keyCode: key });
    if (key === 'Enter') c.sendInputEvent({ type: 'char', keyCode: '\r' });
    c.sendInputEvent({ type: 'keyUp', keyCode: key });
  }
}

