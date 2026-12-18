import { Themes, PRESETS, cleanTheme, themeCss, mapper } from '../core/themes.js';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { app, BrowserWindow, ipcMain, dialog, Menu, Tray, shell, clipboard, Notification, powerSaveBlocker, powerMonitor } from 'electron';
import { basename, join } from 'node:path';
import { watch, statSync, readFileSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { startRun, beat, endRun, logTail } from '../core/lastExit.js';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { fileMarks } from '../core/changes.js';
import { findServers } from '../core/servers.js';
import { previewAddress, serverPorts } from '../core/preview.js';
import { PreviewViews } from './previewView.js';
import { ClaudePages } from './claudePages.js';
import { MusicPlayer } from './musicView.js';
import { Companion } from './companion.js';
import { PageServers, isPage } from '../core/pageServer.js';
import { gitInfo, gitSet, githubAccounts, githubLogin, githubLogout } from '../core/github.js';
import { REMOTE, browseFolders } from '../core/desk.js';
import { Shells } from '../core/shells.js';
import { confirmOwner } from '../core/hello.js';
import { allFiles, searchFiles, committedText, fileStamp, inside, listFolder, readProjectFile, writeProjectFile } from '../core/projectFiles.js';
import { Workspace } from '../core/workspace.js';
import { PhoneAccess, tailscaleCertificate } from '../core/phone.js';
import { keepUpdated } from './updates.js';
import { releasePage, releaseStatus } from '../core/releaseStatus.js';
import { Publisher } from '../core/publish.js';
import { buildHelper, jobLauncher, terminalLauncher } from '../core/launcher.js';
import { openSignInWindow } from '../core/signIn.js';
import { isWebLink } from '../core/links.js';
import { fileAction } from '../core/fileLinks.js';
import { zoomFactor } from '../core/zoom.js';
import { TraySettings, hidesOnClose, trayItems } from '../core/tray.js';
import { OutsideFiles } from '../core/outsideFiles.js';
import { DiscordPresence } from '../core/discord.js';
import { ReleaseNotes } from '../core/releaseNotes.js';
import { createEntry, entryInfo, moveBack, moveEntries, pasteEntries, placeIn, renameEntry } from '../core/fileActions.js';
import { restoreFromBin } from '../core/recycleBin.js';
import { clearClipboard, readClipboardFiles, writeClipboardFiles } from '../core/clipboardFiles.js';

const root = fileURLToPath(new URL('../..', import.meta.url));
const PAGE = pathToFileURL(join(root, 'src/ui/index.html')).href;
const CRASH = pathToFileURL(join(root, 'src/ui/crash.html')).href; // shown in place of the window when its process stops
let win = null;
let companion = null; // working on another of your computers, from this one
let workspace; // every open project; workspace.active is the one on screen
let quitting = false;
let exiting = false; // Exit or Quit was chosen, or Windows is shutting down: closing the window closes Brewhouse
let tray = null;
let traySettings = null;
let discord = null;
let releaseNotes = null;
let outside = null; // text files Windows handed to Brewhouse from outside a project
let restarting = false;
let closing = false;
let crashed = false; // the window's process stopped and the error card is showing
let lastExit = null; // { at, lines } when Brewhouse was cut off last time and has not said so yet
let runDir = null; // set once this run is marked, so only that run marks its own end
let phone; // your own phone, over Tailscale
let updates = null; // new versions of the installed app
let updating = false; // Restart was pressed on the update: install it once Brewhouse has closed
let awake = null; // keeps the PC from sleeping while phone access is on
const questions = new Map(); // waiting for an answer from the window, by id

// A yes or no question, drawn by the window in Brewhouse's own style. The first button cancels.
function ask(question) {
  if (!win || win.isDestroyed() || win.webContents.isCrashed()) return Promise.resolve({ response: 0 });
  const id = randomUUID();
  return new Promise((resolve) => {
    questions.set(id, (response) => resolve({ response }));
    win.webContents.send('ask', { ...question, id });
    phone?.pushEvent('ask', { ...question, id });
  });
}
function cancelQuestions() {
  for (const answer of questions.values()) answer(0);
  questions.clear();
}
const shown = new Set(); // notifications still on screen, so that clicking one works
// A Windows notification and a flashing taskbar button, unless you are already looking at that project.
// Neither carries anything from the chat.
// Brings Brewhouse back on screen, wherever it went: by the clock, minimized or behind other windows.
function reveal() {
  const shown = companion?.visible ?? win;
  if (!shown || shown.isDestroyed()) return;
  if (shown.isMinimized()) shown.restore();
  shown.show();
  shown.focus();
}

function quit() {
  exiting = true;
  companion?.showLocal(); // a question about closing is asked in this computer's own window
  if (win && !win.isDestroyed()) win.close();
}

// True when a press of X was turned into hiding the window.
function hideInstead(window) {
  if (!tray || !hidesOnClose({ keep: traySettings.keep, quitting, restarting, updating, exiting })) return false;
  window.hide();
  if (!traySettings.told && Notification.isSupported()) {
    traySettings.set({ told: true });
    const note = new Notification({ title: 'Brewhouse is still running', body: 'It’s by the clock. Right-click the icon to quit, or turn this off in Profile → Devices.', icon: join(root, 'assets', 'icon.png') });
    const forget = () => shown.delete(note);
    note.on('click', () => { forget(); reveal(); });
    note.on('close', forget);
    shown.add(note);
    note.show();
  }
  return true;
}

function syncTray() {
  if (!traySettings.keep) { tray?.destroy(); tray = null; return; }
  if (tray) return;
  tray = new Tray(join(root, 'assets', 'icon.ico'));
  tray.setToolTip('Brewhouse');
  tray.on('click', reveal);
  tray.on('right-click', async () => {
    const now = music.view ? await music.read() : null;
    tray?.popUpContextMenu(Menu.buildFromTemplate(trayItems(now, { open: reveal, toggle: () => music.act('toggle'), next: () => music.act('next'), quit })));
  });
}

function alertUser({ kind, agent, project, folder, active, projectId, chatId }) {
  const who = { claude: 'Latte', codex: 'Mocha', agy: 'Matcha' }[agent] ?? 'Latte';
  const body = { needs: `${who} is waiting for you.`, done: `${who} has replied.`, failed: `${who}'s run did not finish.` }[kind];
  const watching = win && !win.isDestroyed() && win.isFocused() && active;
  phone?.pushEvent('alert', { title: project, body, chatId }); // browsers on other computers, which decide for themselves
  // The phone is told unless you are at the PC looking at that project. A window left in front while you are
  // away does not count: it takes a mouse or key in the last minute.
  if (!watching || powerMonitor.getSystemIdleTime() >= 60) phone?.alert({ title: project, body, tag: chatId, url: `/#c/${chatId}/${projectId}` }).catch(() => {});
  if (!win || win.isDestroyed() || watching) return;
  if (!win.isFocused()) win.flashFrame(true);
  if (!Notification.isSupported()) return;
  const note = new Notification({ title: project, body, icon: join(root, 'assets', 'icon.png') });
  const forget = () => shown.delete(note);
  note.on('click', () => {
    forget();
    if (win.isDestroyed()) return;
    companion?.showLocal(); // the reply is on this computer
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    try { workspace.openFolder(folder); } catch (e) { workspace.active.error = e.message; workspace.changed(); }
  });
  note.on('close', forget);
  shown.add(note);
  note.show();
}
const pty = createRequire(import.meta.url)('node-pty');
// Screen text goes to the window only for the project it is showing; the rest waits to be redrawn.
// A terminal is named by its project and a number, so one project can have several.
const MAX_SHELLS = 6;
const shellKey = (p, n) => (Number.isInteger(n) && n >= 1 && n <= MAX_SHELLS ? `${p.key}#${n}` : null);
const shells = new Shells((...args) => pty.spawn(...args), (key, data) => {
  const p = workspace?.active.project;
  const at = key.lastIndexOf('#');
  const main = win; // not getAllWindows()[0]: Claude's browser has windows of its own
  if (p && key.slice(0, at) === p.key) {
    if (main && !main.isDestroyed()) main.webContents.send('shell', p.id, Number(key.slice(at + 1)), data);
    phone?.pushEvent('shell', { id: p.id, n: Number(key.slice(at + 1)), data });
  }
});

const pages = new PageServers();
// The preview beside the editor: one web page for each project, drawn by this process over the window.
const previews = new PreviewViews(() => (win && !win.isDestroyed() ? win : null),
  (chatId, info) => { if (win && !win.isDestroyed()) win.webContents.send('preview', chatId, info); },
  (address) => shell.openExternal(address),
  (chatId, name) => { if (win && !win.isDestroyed()) win.webContents.send('preview-key', chatId, name); });

// Claude's browser: one page for each chat, drawn off screen. The window can look at it and pass your clicks to it.
const claudePages = new ClaudePages({
  frame: (chatId, frame) => { if (win && !win.isDestroyed()) win.webContents.send('claude-browser-frame', chatId, frame); },
  info: (chatId, info) => { if (win && !win.isDestroyed()) win.webContents.send('claude-browser-info', chatId, info); },
});

const toThere = (channel, ...args) => { const w = companion?.win; if (w && !w.isDestroyed()) w.webContents.send(`companion-host-${channel}`, ...args); };
// The browser while working on another computer. That computer's page decides what it opens, so it has cookies of
// its own: nothing you are signed in to in this PC's own browser is signed in there.
const hostPreviews = new PreviewViews(() => (companion?.win && !companion.win.isDestroyed() ? companion.win : null),
  (chatId, info) => toThere('preview', chatId, info),
  (address) => shell.openExternal(address),
  (chatId, name) => toThere('preview-key', chatId, name),
  'persist:brewhouse-companion-browser');

// YouTube Music, played out of sight and controlled from the player bar. It is this PC's, whichever computer is shown.
const music = new MusicPlayer(() => companion?.visible ?? win,
  (now) => { if (win && !win.isDestroyed()) win.webContents.send('music', now); toThere('music', now); },
  () => previews.secure(),
  (name) => { if (companion?.win) toThere('preview-key', null, name); else if (win && !win.isDestroyed()) win.webContents.send('preview-key', null, name); });

// The app was first called RelayDesk. Its data folder keeps the old name, so saved chats and locks are not lost.
app.setName('Brewhouse');
app.setPath('userData', join(app.getPath('appData'), 'relaydesk'));
if (process.platform === 'win32') app.setAppUserModelId('Brewhouse.Desktop');

// Why a window or helper process went away (out of memory, killed, crashed), for when Brewhouse restarts or
// goes blank and nothing else says why. One line each in crash.log in the data folder.
function noteExit(what, details) {
  try {
    const file = join(app.getPath('userData'), 'crash.log');
    if (existsSync(file) && statSync(file).size > 200_000) return;
    appendFileSync(file, `${new Date().toISOString()} ${what} ${JSON.stringify(details)}\n`);
  } catch { /* a log that cannot be written is not worth a second problem */ }
}

// Only one copy of the app may run, so one lock manager owns all locks.
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('child-process-gone', (_event, details) => noteExit(`${details.type} process gone`, details));
  app.on('second-instance', (_event, argv, cwd) => {
    if (outside?.handed(argv.slice(1), cwd)) {
      companion?.showLocal(); // the file is on this computer
      if (win && !win.isDestroyed()) win.webContents.send('outside-open');
    }
    reveal();
  });
  app.on('before-quit', () => { exiting = true; });
  app.whenReady().then(start).catch((e) => { dialog.showErrorBox('Brewhouse could not start', e.message); app.exit(1); });
}

function start() {
  if (process.platform !== 'win32') throw new Error('This first version runs on Windows only.');
  const dataDir = app.getPath('userData');
  const cutOff = startRun(dataDir);
  if (cutOff) lastExit = { at: cutOff, lines: logTail(dataDir) };
  runDir = dataDir;
  setInterval(() => beat(dataDir), 30000).unref();
  const helper = buildHelper(join(root, 'src/core/jobrun.cs'), join(dataDir, 'helper'));
  workspace = new Workspace({
    dataDir,
    launch: jobLauncher(helper, join(dataDir, 'runs')),
    launchTerminal: terminalLauncher(helper, join(dataDir, 'runs'), pty),
    onScreen: (d) => { if (win && !win.isDestroyed()) win.webContents.send('screen', d); phone?.pushEvent('screen', { data: d }); },
    nodePath: process.execPath,
    nodeEnv: { ELECTRON_RUN_AS_NODE: '1' },
    browserPages: claudePages,
    openSignIn: openSignInWindow,
    notify: (s) => { if (win && !win.isDestroyed()) win.webContents.send('state', s); phone?.pushState(s); },
    onAlert: alertUser,
  });
  phone = new PhoneAccess({ dir: dataDir, root, source: workspace, restart: restartForPhone, music: { call: (op, args) => music.call(op, args), act: (action, value) => music.act(action, value), now: () => music.read(), picture: (url) => music.picture(url) }, desk: { call: (action, args) => remote.get(action)?.(...args) ?? Promise.reject(new Error('That works only on your laptop.')), state: () => workspace.state() }, certificate: () => tailscaleCertificate(dataDir), onChange: () => { keepAwake(); workspace.changed(); } });
  workspace.phone = phone;
  try { workspace.openRecent(); } catch (e) { workspace.active.error = e.message; }
  phone.listen().catch((e) => { workspace.active.error = e.message; });
  updates = keepUpdated(app, (version) => new Notification({ title: 'Brewhouse', body: `Version ${version} is ready. Click Restart now in Brewhouse to install it.`, icon: join(root, 'assets', 'icon.png') }).show());
  registerIpc();
  Menu.setApplicationMenu(null);
  // The app draws its own title bar. Windows still provides the three window buttons.
  // Their area stops one pixel short of the bar, so the bar's bottom line shows all the way across.
  const windowOptions = { width: 1240, height: 780, title: 'Brewhouse',
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#17100e', symbolColor: '#f6e9d8', height: 47 }, icon: join(root, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'), backgroundColor: '#211815' };
  traySettings = new TraySettings(dataDir);
  syncTray();
  outside = new OutsideFiles(dataDir);
  const notesFile = join(dataDir, 'release-notes.json');
  releaseNotes = new ReleaseNotes({ read: () => readFileSync(notesFile, 'utf8'), write: (text) => writeFileSync(notesFile, text) });
  discord = new DiscordPresence({ dir: dataDir, read: () => music.listening() });
  const startedWithFile = outside.handed(process.argv.slice(1), process.cwd()) > 0;
  companion = new Companion({ dir: dataDir, root, hideInstead, local: () => win, windowOptions, music, previews: hostPreviews, updates: {
    status: () => updates?.status() ?? null,
    check: () => { updates?.check(); },
    // This computer's own window comes back first, as any question about closing is asked there.
    restart: () => { if (!updates?.ready()) return; companion.showLocal(); updating = true; win.close(); },
  } });
  win = new BrowserWindow({
    ...windowOptions,
    webPreferences: { preload: join(root, 'src/main/preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  // A clicked artifact link opens in your browser. Brewhouse itself never opens another window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isWebLink(url)) shell.openExternal(url); // in your usual browser
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('close', (e) => {
    if (quitting || crashed) return; // the error card cannot answer a question about closing
    if (hideInstead(win)) return e.preventDefault();
    const roots = shells.roots();
    if (!workspace.running && !roots.length) return;
    e.preventDefault();
    if (closing) return; // the question is already on screen
    closing = true;
    // A server started from a terminal, such as npm run dev, stops with Brewhouse. A terminal that only sits at a prompt does not hold it up.
    findServers(roots).then((servers) => {
      const ai = Boolean(workspace.running);
      if (!ai && !servers.length) { quitting = true; win.close(); return null; }
      const where = ({ key, port }) => {
        const at = key.lastIndexOf('#');
        return `localhost:${port}  (${basename(key.slice(0, at))}, terminal ${key.slice(at + 1)})`;
      };
      const detail = [
        servers.length ? `${servers.length === 1 ? 'This server is' : 'These servers are'} running in your terminals:\n${servers.slice(0, 6).map(where).join('\n')}${servers.length > 6 ? `\nand ${servers.length - 6} more` : ''}\n\nClosing Brewhouse stops ${servers.length === 1 ? 'it' : 'them'}.` : '',
        ai ? 'An AI run is active. Closing stops it too.' : '',
      ].filter(Boolean).join('\n\n');
      reveal(); // the question is asked in the window, which may be by the clock
      return ask({ message: servers.length ? 'A local server is running.' : 'An AI run is active.', detail: servers.length ? detail : 'Stop it and close Brewhouse?', buttons: ['Keep open', ai ? 'Stop and close' : 'Close anyway'] }).then(({ response }) => {
        if (response !== 1) { closing = restarting = updating = exiting = false; return; }
        if (!ai) { quitting = true; win.close(); return; }
        workspace.stop();
        const started = Date.now();
        const wait = setInterval(() => {
          if (workspace.running && Date.now() - started < 15000) return;
          clearInterval(wait);
          quitting = true;
          win.close();
        }, 200);
      });
    }).catch(() => { closing = restarting = updating = exiting = false; });
  });
  // A window that reloads or stops working cannot answer, so its questions count as cancelled.
  win.webContents.on('did-start-loading', cancelQuestions);
  // The window's process stopped. An error card takes its place, with a button to bring the window back.
  win.webContents.on('render-process-gone', (_event, details) => {
    noteExit('window process gone', details);
    cancelQuestions();
    crashed = true;
    const info = { reason: details.reason, exitCode: details.exitCode, at: Date.now(), version: app.getVersion(), electron: process.versions.electron, lines: logTail(app.getPath('userData')) };
    win.loadURL(CRASH + '#' + encodeURIComponent(JSON.stringify(info)));
  });
  win.on('unresponsive', () => noteExit('window not responding', {}));
  win.on('responsive', () => noteExit('window responding again', {}));
  win.on('focus', () => win.flashFrame(false));
  win.on('query-session-end', () => { exiting = true; }); // Windows is shutting down or signing you out
  win.maximize(); // fills the screen; the title bar and taskbar stay
  win.loadURL(PAGE);
  if (!process.argv.includes('--startup') && !startedWithFile) win.webContents.once('did-finish-load', () => companion.resume());
  if (process.argv.includes('--shell-dev')) reloadOnChange();
}

// Live mode (npm run dev). Only the window reloads, so a running AI is not interrupted.
// Changes in src/main or src/core still need Brewhouse to be closed and started again.
function reloadOnChange() {
  let timer = null;
  const reload = (_event, name) => {
    if (!/\.(js|html|css)$/.test(name ?? '')) return;
    clearTimeout(timer);
    timer = setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.reloadIgnoringCache(); }, 200);
  };
  const watchers = ['dist', 'src/ui'].map((dir) => watch(join(root, dir), reload));
  win.on('closed', () => watchers.forEach((w) => w.close()));
}

// The screen may still turn off; the PC stays awake so the phone can reach it.
function keepAwake() {
  const wanted = Boolean(phone.server?.listening);
  if (wanted && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension');
  else if (!wanted && awake !== null) { powerSaveBlocker.stop(awake); awake = null; }
}

// What a browser may ask for, by action name; see desk.js. Each is the same function the window's own request runs.
const remote = new Map();

// Nobody at the phone can answer the closing question, so it restarts only when there is nothing to lose.
async function restartForPhone() {
  if (workspace.running) throw new Error('An AI is still working. Wait for it or stop it, then restart.');
  if ((await findServers(shells.roots())).length) throw new Error('A local server is running in a terminal. Stop it first.');
  setTimeout(() => { restarting = true; quitting = true; win.close(); }, 500); // after the phone has its answer
}

function registerIpc() {
  const run = async (fn, args) => {
    const controller = workspace.active; // problems are shown in the project the action was for
    try { await fn(...args); } catch (e) { controller.error = e.message; controller.changed(); }
  };
  const handle = (name, fn) => {
    ipcMain.handle(name, async (event, ...args) => {
      if (event.senderFrame?.url !== PAGE) throw new Error('Unknown sender.');
      await run(fn, args);
      return workspace.state();
    });
    if (REMOTE.has(name)) remote.set(name, async (...args) => { await run(fn, args); return { state: true }; });
  };
  handle('restart', () => { restarting = true; win.close(); });
  handle('phone-on', async (on) => {
    if (on !== true) return phone.turnOff();
    if (phone.data.on) return phone.listen(); // trying again, already agreed to
    const r = await ask({
      message: 'Let other devices reach Brewhouse?',
      detail: 'A device you pair from now on can use all of Brewhouse from a browser, over your Tailscale network: read your chats, send messages to your AIs and approve their requests, edit your project files, run commands in terminals, trust folders, turn on Auto, unlock, and open or change projects.\n\n' +
        'Devices already paired keep their old limits: chat and board only. Remove any device you lose or no longer use.\n\n' +
        'The PC is kept awake while this is on. If Windows Firewall asks, allow it on private networks only.',
      buttons: ['Cancel', 'Turn on'],
    });
    if (r.response === 1) await phone.turnOn();
  });
  // A new device can do a lot, so Windows first checks that it is you at the PC.
  let confirming = false;
  handle('phone-code', async () => {
    if (confirming) return;
    confirming = true;
    try {
      const handleBytes = win.getNativeWindowHandle();
      const window = handleBytes.length >= 8 ? handleBytes.readBigUInt64LE() : BigInt(handleBytes.readUInt32LE());
      if (!(await confirmOwner(window, 'Make a code to pair a new device with Brewhouse.'))) return;
      await phone.listen();
      phone.newCode();
    } finally { confirming = false; }
  });
  handle('phone-remove', (id) => phone.remove(String(id)));
  handle('state', () => {});
  // The open project's own folder, and nothing the window names.
  handle('open-folder', async () => {
    const folder = workspace.active.project?.folder;
    const problem = folder ? await shell.openPath(folder) : '';
    if (problem) throw new Error(problem);
  });
  handle('set-helpers', (on) => workspace.active.setHelpers(on === true));
  handle('set-browser', (on) => workspace.active.setBrowser(on === true));
  handle('set-auto', async (on) => {
    const controller = workspace.active;
    if (!controller.project || controller.run) return;
    if (on !== true) return controller.setAuto(false);
    const chatId = controller.project.id;
    const r = await ask({
      message: 'Switch this chat to Auto?',
      detail: 'Claude will run many actions, including editing files and running commands, without asking you first. ' +
        'Claude Code checks each one and may still ask or refuse, but that check can be wrong.\n\nThis applies to Claude in this chat only.',
      buttons: ['Cancel', 'Use Auto'],
    });
    if (r.response === 1 && controller.project?.id === chatId) controller.setAuto(true);
  });
  const fromPage = (name, fn) => {
    ipcMain.handle(name, (event, ...args) => {
      if (event.senderFrame?.url !== PAGE) throw new Error('Unknown sender.');
      return fn(...args);
    });
    if (REMOTE.has(name)) remote.set(name, async (...args) => ({ value: await fn(...args) }));
  };
  fromPage('companion-list', () => companion.list());
  fromPage('companion-pair', (id, code) => companion.pair(String(id), String(code)).catch((e) => ({ error: e.message })));
  fromPage('companion-switch', (id) => companion.switchTo(String(id)).catch((e) => ({ error: e.message })));
  fromPage('asked', (id, response) => {
    const answer = questions.get(id);
    questions.delete(id);
    answer?.(response === 1 ? 1 : 0);
  });
  // Both are answered to the error card as well, which is a page of its own.
  ipcMain.handle('reload-window', (event) => {
    const from = event.senderFrame?.url ?? '';
    if (from !== PAGE && !from.startsWith(CRASH)) throw new Error('Unknown sender.');
    crashed = false;
    win.loadURL(PAGE);
  });
  fromPage('last-exit', () => lastExit);
  fromPage('dismiss-last-exit', () => { lastExit = null; });
  fromPage('copy', (text) => { if (typeof text === 'string' && text.length <= 200000) clipboard.writeText(text); });
  fromPage('search', (query) => workspace.active.search(String(query)));
  handle('open-hit', (chatId) => workspace.openHit(String(chatId)));
  fromPage('screen-history', () => workspace.active.screen());
  fromPage('terminal-input', (data) => { if (typeof data === 'string' && data.length < 100000) workspace.active.typeInTerminal(data); });
  fromPage('terminal-resize', (cols, rows) => { if (Number.isInteger(cols) && Number.isInteger(rows) && cols > 1 && rows > 1 && cols < 1000 && rows < 500) workspace.active.resizeTerminal(cols, rows); });
  handle('choose-folder', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Choose a project folder', properties: ['openDirectory'] });
    if (!r.canceled) workspace.openFolder(r.filePaths[0]);
  });
  // Choosing a folder from a browser, which cannot use this PC's own folder window.
  fromPage('browse', (path) => browseFolders(path ? String(path) : ''));
  handle('open-folder-at', (path) => {
    if (typeof path !== 'string' || !path || !statSync(path).isDirectory()) throw new Error('That is not a folder.');
    workspace.openFolder(path);
  });
  // Starting with Windows, so the laptop comes back by itself after an update or a restart.
  const startup = () => ({ path: process.execPath, args: app.isPackaged ? ['--startup'] : [app.getAppPath(), '--startup'] });
  fromPage('startup', () => app.getLoginItemSettings(startup()).openAtLogin);
  fromPage('set-startup', (on) => { app.setLoginItemSettings({ openAtLogin: on === true, ...startup() }); return app.getLoginItemSettings(startup()).openAtLogin; });
  handle('open-project', (id) => workspace.openProject(String(id)));
  handle('quick-chat', () => workspace.quickChat(join(app.getPath('documents'), 'Brewhouse Quick Chat')));
  handle('new-chat', () => workspace.active.newChat());
  handle('open-chat', (id) => workspace.active.openChat(id));
  handle('pin-chat', (id, pinned) => workspace.active.pinChat(id, pinned));
  handle('rename-chat', (id, title) => workspace.active.renameChat(id, title));
  handle('archive-chat', (id, archived) => workspace.active.archiveChat(String(id), archived));
  handle('delete-chat', async (id) => {
    const controller = workspace.active;
    const chat = controller.chats.find((c) => c.id === id);
    if (!chat || controller.run) return;
    const r = await ask({
      message: 'Delete this chat for good?',
      detail: `${chat.title}\n\nIts messages and pictures are removed and cannot be brought back. Your project files are not touched. To only hide it, use Archive.`,
      buttons: ['Cancel', 'Delete'], danger: true,
    });
    if (r.response === 1) controller.deleteChat(chat.id);
  });
  handle('rename-project', (id, name) => workspace.active.renameProject(id, name));
  handle('remove-project', (id, withChats) => workspace.removeProject(String(id), withChats === true));
  handle('set-name', (name) => workspace.active.setYourName(name));
  handle('save-rail', (items) => workspace.active.saveRail(items));
  handle('choose-project-picture', async (id) => {
    const r = await dialog.showOpenDialog(win, { title: 'Choose a picture for this project', properties: ['openFile'],
      filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }] });
    if (r.canceled) return;
    if (statSync(r.filePaths[0]).size > 5 * 1024 * 1024) throw new Error('A project picture can be up to 5 MB.');
    workspace.active.setProjectPicture(String(id), readFileSync(r.filePaths[0]));
  });
  handle('remove-project-picture', (id) => workspace.active.setProjectPicture(String(id), null));
  // Only these fixed web pages can be opened, in your browser.
  const PAGES = { 'claude-usage': 'https://claude.ai/settings/usage', 'claude-plans': 'https://claude.com/pricing',
    'codex-usage': 'https://chatgpt.com/codex/settings/usage', 'codex-plans': 'https://chatgpt.com/pricing' };
  handle('open-page', (key) => { if (Object.hasOwn(PAGES, key)) shell.openExternal(PAGES[key]); });
  fromPage('changes', () => workspace.active.changes());
  // GitHub. Git is only run in a folder you trust, and the window names a project by its id, never a folder.
  const said = async (fn) => { try { return await fn(); } catch (e) { return { error: e.message }; } };
  const accounts = async () => ({ accounts: await githubAccounts() });
  fromPage('git-projects', () => said(async () => ({ projects: await workspace.gitProjects() })));
  fromPage('git-set', (id, fields) => said(async () => { await workspace.gitChange(String(id), fields, await githubAccounts()); return {}; }));
  fromPage('gh-accounts', () => said(accounts));
  fromPage('gh-login', () => said(async () => { await githubLogin(); return accounts(); }));
  fromPage('gh-logout', (name) => said(async () => {
    const r = await ask({ message: `Sign ${name} out on this PC?`, detail: 'Other programs that use this Git sign-in, such as VS Code, are signed out too. Nothing on GitHub is deleted.', buttons: ['Cancel', 'Sign out'] });
    if (r.response === 1) await githubLogout(String(name));
    return accounts();
  }));
  fromPage('replay', () => workspace.active.edits);
  // The editor names a chat and a path inside its folder, never a folder.
  const inProject = (fn) => async (chatId, ...args) => {
    const p = workspace.active.project;
    if (!p || p.id !== chatId) return { error: 'That project is no longer open.' };
    try { return await fn(p, ...args); } catch (e) { return { error: e.code === 'ENOENT' ? 'That file is no longer there.' : ['EBUSY', 'EPERM', 'EACCES'].includes(e.code) ? 'Windows would not allow that. Another program, such as a terminal, may be using it.' : e.message }; }
  };
  fromPage('files-list', inProject((p, path) => listFolder(p.folder, String(path))));
  fromPage('files-read', inProject((p, path) => readProjectFile(p.folder, String(path))));
  fromPage('discord', () => discord.on);
  fromPage('set-discord', (on) => discord.set(on));
  fromPage('outside-take', () => outside.take());
  fromPage('outside-read', (path) => outside.read(String(path)));
  fromPage('outside-stamp', (path) => outside.stamp(String(path)));
  fromPage('outside-write', (path, file) => outside.write(String(path), file));
  fromPage('outside-reveal', (path) => { shell.showItemInFolder(outside.check(String(path))); });
  fromPage('files-write', inProject((p, path, file) => writeProjectFile(p.folder, String(path), file ?? {})));
  // Themes. The stylesheet is recoloured here, and the window shows the result in place of style.css.
  const themes = new Themes(app.getPath('userData'));
  const themeState = () => {
    const active = themes.activeId();
    const list = [...PRESETS.map((p) => ({ ...cleanTheme(p), id: p.id, own: false })), ...themes.own().map((t) => ({ ...t, own: true }))];
    const theme = list.find((t) => t.id === active);
    const pictures = themes.pictures(active);
    const css = active === 'espresso' ? '' : themeCss(readFileSync(join(root, 'src/ui/style.css'), 'utf8'), theme, pictures);
    const map = mapper(theme.colours);
    win.setTitleBarOverlay?.({ color: map('#17100e'), symbolColor: theme.colours.text });
    return { active, list, pictures, css };
  };
  const themeActions = {
    get() {},
    use(id) { themes.use(id); },
    new(from) {
      const preset = PRESETS.find((p) => p.id === from);
      themes.use(preset ? themes.create({ ...preset, name: 'My theme' }) : themes.imported(themes.exported(from)));
    },
    save(id, fields) { themes.save(id, fields); },
    remove(id) { themes.remove(id); },
    clear(id, key) { themes.clearPicture(id, key); },
    async picture(id, key) {
      const r = await dialog.showOpenDialog(win, { title: 'Choose a picture', properties: ['openFile'], filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }] });
      if (!r.canceled && r.filePaths[0]) themes.setPicture(id, key, readFileSync(r.filePaths[0]));
    },
    async export(id) {
      const r = await dialog.showSaveDialog(win, { title: 'Export theme', defaultPath: join(app.getPath('downloads'), 'theme.brewtheme'), filters: [{ name: 'Brewhouse theme', extensions: ['brewtheme'] }] });
      if (!r.canceled && r.filePath) writeFileSync(r.filePath, themes.exported(id));
    },
    async import() {
      const r = await dialog.showOpenDialog(win, { title: 'Import a theme', properties: ['openFile'], filters: [{ name: 'Brewhouse theme', extensions: ['brewtheme'] }] });
      if (!r.canceled && r.filePaths[0]) themes.use(themes.imported(readFileSync(r.filePaths[0], 'utf8')));
    },
  };
  fromPage('theme', async (action, ...args) => {
    if (!Object.hasOwn(themeActions, action)) return { error: 'Unknown theme action.' };
    try { await themeActions[action](...args); return themeState(); }
    catch (e) { return { error: e.message }; }
  });
  fromPage('update-ready', () => updates?.ready() ?? '');
  fromPage('update-status', () => updates?.status() ?? null);
  fromPage('update-check', () => { updates?.check(); });
  fromPage('update-history', () => releaseNotes.list());
  // An ordinary close, with its question about a running AI or server. The installer starts only if that goes ahead.
  fromPage('update-restart', () => { if (!updates?.ready()) return; updating = true; win.close(); });
  fromPage('files-stamp', inProject((p, path) => fileStamp(p.folder, String(path))));
  const publisher = new Publisher();
  fromPage('release-status', inProject((p) => {
    const build = releaseStatus(p.folder);
    return build && { ...build, publish: publisher.status(p.folder, build) };
  }));
  // Only ever started by the Publish button on the release card, in this computer's own window.
  fromPage('release-publish', inProject(async (p, notes) => {
    if (!p.chat.trusted) return { error: 'Trust this folder first.' };
    publisher.publish(p.folder, String(notes ?? '')).catch(() => {});
    return {};
  }));
  fromPage('release-cancel', inProject((p) => { publisher.cancel(p.folder); return {}; }));
  // Opens only the project's release folder, or its own release page on GitHub. The window says which, not where.
  fromPage('release-open', inProject((p, what) => {
    if (what === 'folder' && releaseStatus(p.folder)) return void shell.openPath(join(p.folder, 'release'));
    const page = what === 'page' ? releasePage(p.folder) : what === 'published' ? publisher.status(p.folder, releaseStatus(p.folder))?.page : null;
    if (page) shell.openExternal(page);
  }));
  // Your terminals are kept by folder; the window only names the chat that is open.
  fromPage('shell-open', inProject((p, n, cols, rows) => (!shellKey(p, n) ? { error: 'There can be up to six terminals.' }
    : p.chat.trusted ? shells.open(shellKey(p, n), p.folder, cols, rows) : { error: 'Trust this folder first, then open the terminal.' })));
  fromPage('shell-list', inProject((p) => shells.numbers(p.key)));
  fromPage('shell-input', inProject((p, n, data) => { if (shellKey(p, n)) shells.input(shellKey(p, n), data); }));
  fromPage('shell-resize', inProject((p, n, cols, rows) => { if (shellKey(p, n)) shells.resize(shellKey(p, n), cols, rows); }));
  fromPage('shell-close', inProject((p, n) => { if (shellKey(p, n)) shells.close(shellKey(p, n)); }));
  // The preview names a chat and an address you typed. Only plain web addresses are opened.
  fromPage('preview-show', inProject((p, address, box, tab) => {
    const to = address == null ? null : previewAddress(address);
    if (address != null && !to) return { error: 'That is not a web address. Try localhost:5173 or https://example.com.' };
    return { info: previews.show(typeof tab === 'string' && /^[\w-]{1,80}$/.test(tab) ? tab : p.id, to, box) };
  }));
  fromPage('quit', () => quit());
  fromPage('keep-running', () => traySettings.keep);
  fromPage('set-keep-running', (on) => { traySettings.set({ keep: on === true }); syncTray(); return traySettings.keep; });
  fromPage('window-zoom', (value) => {
    if (!win || win.isDestroyed()) return;
    const factor = zoomFactor(value);
    win.webContents.setZoomFactor(factor);
    // Windows draws its three buttons itself, at a set height, so they follow the title bar.
    win.setTitleBarOverlay({ height: Math.round(48 * factor) - 1 });
  });
  fromPage('preview-bounds', (box) => previews.setBounds(box));
  fromPage('preview-hide', () => previews.hide());
  fromPage('preview-nav', (action) => previews.nav(String(action)));
  fromPage('preview-outside', () => previews.openOutside());
  // Claude's page for this chat: look at it, pass it your clicks and typing, and send it to a page on this computer.
  fromPage('claude-browser-state', inProject((p) => claudePages.state(p.id)));
  fromPage('claude-browser-watch', inProject((p, on) => claudePages.watch(p.id, on === true)));
  fromPage('claude-browser-input', inProject((p, event) => { claudePages.input(p.id, event); }));
  fromPage('claude-browser-go', inProject((p, address) => claudePages.go(p.id, String(address))));
  fromPage('claude-browser-nav', inProject((p, action) => { claudePages.nav(p.id, String(action)); }));
  fromPage('music-show', (box) => music.show(box));
  fromPage('music-bounds', (box) => music.setBounds(box));
  fromPage('music-hide', () => music.hide());
  fromPage('music-call', async (op, args) => {
    try { return { value: await music.call(String(op), args ?? {}) }; }
    catch (e) { return { error: e.message }; }
  });
  fromPage('music-act', (action, value) => music.act(String(action), value));
  // A picture of the page, shown in its place while one of Brewhouse's own menus or questions is open over it.
  fromPage('preview-still', () => previews.still());
  fromPage('preview-clear', async () => {
    try { await previews.clearData(); music.reload(); return {}; } catch (e) { return { error: e.message }; }
  });
  // An HTML file you clicked. It gets a localhost address; the browser part itself still refuses file: addresses.
  fromPage('preview-file', async (path) => {
    const action = fileAction(path, workspace.active.project?.folder);
    if (!action?.open || !isPage(action.path)) return { error: `That page was not found: ${String(path).slice(0, 300)}` };
    return { address: await pages.address(action.path) };
  });
  fromPage('preview-servers', inProject(async (p) => {
    const mine = shells.roots().filter((r) => r.key.slice(0, r.key.lastIndexOf('#')) === p.key);
    return { ports: serverPorts(await findServers(mine)) };
  }));
  fromPage('git-info', inProject((p) => (p.chat.trusted ? gitInfo(p.folder) : null)));
  fromPage('files-search', inProject((p, query) => searchFiles(p.folder, String(query))));
  // For a browser on another computer: whether this one is plugged in, and its battery.
  fromPage('power', async () => {
    try {
      const percent = await win.webContents.executeJavaScript('navigator.getBattery().then((b) => Math.round(b.level * 100))');
      return { plugged: !powerMonitor.isOnBatteryPower(), percent };
    } catch { return null; }
  });
  fromPage('files-all', inProject((p) => ({ files: allFiles(p.folder) })));
  // The file tree's right-click menu. These act on this PC, so a browser is not offered them.
  fromPage('entry-reveal', inProject((p, path) => { shell.showItemInFolder(inside(p.folder, String(path))); return {}; }));
  // Windows' own "Open with" list. It reads the rest of the line as the path, so the path is passed unquoted.
  fromPage('entry-open-with', inProject((p, path) => {
    const system = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
    spawn(join(system, 'rundll32.exe'), ['shell32.dll,OpenAs_RunDLL', inside(p.folder, String(path))], { windowsVerbatimArguments: true })
      .on('error', () => {});
    return {};
  }));
  const paths = (value) => [].concat(value ?? []).slice(0, 1000).map(String);
  fromPage('entry-create', inProject((p, dir, name, isFolder) => createEntry(p.folder, String(dir), name, isFolder === true)));
  fromPage('entry-move', inProject((p, list, dir) => moveEntries(p.folder, paths(list), String(dir))));
  fromPage('entry-copy', inProject(async (p, list, cut) => { await writeClipboardFiles(paths(list).map((path) => inside(p.folder, path)), cut === true); return {}; }));
  // Whether what was cut is still waiting on the clipboard, so the tree knows whether to keep it dimmed.
  fromPage('entry-still-cut', inProject(async (p, list) => {
    const clip = await readClipboardFiles();
    const held = new Set(clip.paths.map((path) => path.toLowerCase()));
    return { still: clip.cut && paths(list).every((path) => { try { return held.has(inside(p.folder, path).toLowerCase()); } catch { return false; } }) };
  }));
  fromPage('entry-paste', inProject(async (p, dir) => {
    const clip = await readClipboardFiles();
    if (!clip.paths.length) return { error: 'There are no files on the clipboard. Cut or copy one first.' };
    const done = await pasteEntries(p.folder, String(dir), clip.paths, clip.cut);
    if (clip.cut && done.count) await clearClipboard();
    return done;
  }));
  fromPage('entry-rename', inProject((p, path, name) => renameEntry(p.folder, String(path), name)));
  // To the Recycle Bin, so it can be brought back. The window asks first.
  fromPage('entry-delete', inProject(async (p, list) => {
    const deleted = [];
    for (const path of paths(list)) {
      try { await shell.trashItem(inside(p.folder, path)); } catch { return { deleted, problem: `Could not delete ${path}. Another program may be using it.` }; }
      deleted.push(path);
    }
    return { deleted };
  }));
  // Ctrl+Z in the file tree.
  fromPage('entry-move-back', inProject((p, moves) => moveBack(p.folder, [].concat(moves ?? []).slice(0, 1000).map((m) => ({ from: String(m?.from), to: String(m?.to) })))));
  fromPage('entry-restore', inProject(async (p, list, since) => { await restoreFromBin(paths(list).map((path) => placeIn(p.folder, path)), Number(since) || 0); return {}; }));
  fromPage('entry-info', inProject((p, path) => entryInfo(p.folder, String(path))));
  fromPage('files-changed', inProject(async (p) => (p.chat.trusted ? fileMarks(p.folder) : { files: [], ignored: [] })));
  // Comparing runs Git, which follows the folder's own settings, so the folder must be trusted.
  fromPage('files-committed', inProject(async (p, path) => (p.chat.trusted ? { text: await committedText(p.folder, String(path)) } : { error: 'Trust this folder first.' })));
  handle('load-plugins', () => workspace.active.loadPlugins());
  handle('set-plugin', (id, on) => workspace.setPlugin(String(id), on === true));
  handle('set-guard', (guard) => workspace.active.setGuard(String(guard)));
  handle('keep-warm', (hours) => workspace.active.setKeepWarm(Number(hours)));
  handle('save-board', (chatId, cards) => workspace.active.saveBoard(String(chatId), cards));
  handle('save-checkin', (chatId, fields) => workspace.active.saveCheckin(String(chatId), fields));
  handle('save-preferences', (text) => workspace.active.savePreferences(text));
  handle('save-preference-cards', (fields) => workspace.active.savePreferenceCards(fields));
  handle('save-saved', (list) => workspace.active.saveSaved(list));
  // Starting every new chat on Auto is agreed to once, like switching a single chat.
  handle('save-defaults', async (fields) => {
    if (fields?.auto !== true || workspace.active.defaults.auto) return workspace.active.saveDefaults(fields);
    const r = await ask({
      message: 'Start new chats on Auto?',
      detail: 'In new chats, including new tasks from your phone, Claude will run many actions, including editing files and running commands, without asking you first. ' +
        'Claude Code checks each one and may still ask or refuse, but that check can be wrong.',
      buttons: ['Cancel', 'Use Auto'],
    });
    if (r.response === 1) workspace.active.saveDefaults({ ...workspace.active.defaults, auto: true });
  });
  // The same is agreed to for one project's new chats. False leaves the window open.
  handle('save-project-settings', async (fields) => {
    const controller = workspace.active;
    const key = controller.project?.key;
    if (!key) return false;
    if (fields?.auto === true && controller.state().projectSettings?.auto !== true && !controller.defaults.auto) {
      const r = await ask({
        message: 'Start new chats in this project on Auto?',
        detail: 'In new chats here, including new tasks from your phone, Claude will run many actions, including editing files and running commands, without asking you first. ' +
          'Claude Code checks each one and may still ask or refuse, but that check can be wrong.',
        buttons: ['Cancel', 'Use Auto'],
      });
      if (r.response !== 1 || controller.project?.key !== key) return false;
    }
    controller.saveProjectSettings(fields);
    return true;
  });
  handle('stop-background', () => workspace.active.stopBackground());
  handle('save-notes', (chatId, text) => workspace.active.saveNotes(String(chatId), text));
  handle('load-models', (agent) => { const controller = workspace.active; controller.loadModels(String(agent)).catch((e) => { controller.error = e.message; controller.changed(); }); });
  handle('choose-model', (agent, id) => workspace.active.chooseModel(String(agent), String(id)));
  handle('choose-effort', (agent, level) => workspace.active.chooseEffort(String(agent), String(level)));
  handle('add-account', (agent, name, label) => workspace.active.addAccount(String(agent), name, label));
  handle('rename-account', (agent, id, name) => workspace.active.renameAccount(String(agent), String(id), name));
  handle('label-account', (agent, id, label) => workspace.active.labelAccount(String(agent), String(id), label));
  handle('check-account', (agent, id) => { const controller = workspace.active; controller.checkAccount(String(agent), String(id)).catch((e) => { controller.error = e.message; controller.changed(); }); });
  handle('sign-in', (agent, id) => { const controller = workspace.active; controller.signIn(String(agent), String(id)).catch((e) => { controller.error = e.message; controller.changed(); }); });
  handle('choose-account', (agent, id) => workspace.active.chooseAccount(String(agent), String(id)));
  handle('confirm-switch', () => workspace.active.confirmSwitch());
  handle('cancel-switch', () => workspace.active.cancelSwitch());
  handle('trust', async () => {
    const controller = workspace.active;
    if (!controller.project || controller.run) return;
    const r = await ask({
      message: 'Do you trust this folder?',
      detail: `${controller.project.folder}\n\nProject settings in this folder can run commands (hooks) or allow tools without asking you. ` +
        'Only trust folders whose contents you know. Approve and Deny do not make an untrusted folder safe.',
      buttons: ['Cancel', 'Trust this folder'],
    });
    if (r.response === 1) controller.trust();
  });
  handle('open-path', async (address) => {
    const action = fileAction(address, workspace.active.project?.folder);
    if (!action) throw new Error(`That file was not found: ${String(address).slice(0, 300)}`);
    if (!action.open) return shell.showItemInFolder(action.path);
    const problem = await shell.openPath(action.path);
    if (problem) throw new Error(problem);
  });
  handle('send', (agent, text, images) => { const controller = workspace.active; controller.send(agent, text, images).catch((e) => { controller.error = e.message; controller.changed(); }); });
  handle('stop', () => workspace.active.stop());
  // These can start a whole run, so the window is not kept waiting for it.
  const report = (controller) => (e) => { controller.error = e.message; controller.changed(); };
  handle('queue', (agent, text) => { const controller = workspace.active; Promise.resolve(controller.queue(agent, text)).catch(report(controller)); });
  handle('unqueue', () => workspace.active.unqueue());
  handle('send-queued', () => { const controller = workspace.active; Promise.resolve(controller.sendQueuedNow()).catch(report(controller)); });
  handle('send-later', (index) => workspace.active.sendLater(Number(index)));
  handle('edit-later', (text) => workspace.active.editLater(text));
  handle('cancel-later', () => workspace.active.cancelLater());
  handle('send-later-now', () => { const controller = workspace.active; controller.sendLaterNow().catch(report(controller)); });
  handle('answer', (id, allow) => workspace.active.answer(String(id), allow === true));
  handle('fresh-session', (agent) => workspace.active.freshSession(agent));
  handle('unlock', async () => {
    const controller = workspace.active;
    if (!controller.project || controller.run) return;
    const first = await ask({
      message: 'Old processes may still be writing in this folder.',
      detail: 'Unlocking does not stop processes or undo changes.\n\n1. In Task Manager, check for leftover claude, codex or node processes from that run.\n' +
        '2. Stop only ones you know belong to it.\n3. If unsure, save your other work and restart the computer. Background services can start again.\n' +
        '4. After unlocking, run git status, git diff and git diff --staged, and open new untracked files, before starting an AI.',
      buttons: ['Cancel', 'Continue'], danger: true,
    });
    if (first.response !== 1) return;
    const second = await ask({ message: 'Unlock this folder anyway?', buttons: ['Cancel', 'Unlock'], danger: true });
    if (second.response === 1) controller.manualUnlock();
  });
}

app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => { if (runDir) endRun(runDir); });
app.on('will-quit', () => { shells.closeAll(); previews.closeAll(); hostPreviews.closeAll(); claudePages.closeAll(); music.close(); pages.closeAll(); });
app.on('will-quit', () => { if (updating) updates.install(); });
// Restart is an ordinary close, with its question about a running AI, followed by a new start.
// Without --startup, which is only for when Windows starts Brewhouse.
app.on('will-quit', () => { if (restarting) app.relaunch({ args: process.argv.slice(1).filter((arg) => arg !== '--startup' && !/\.(md|txt)$/i.test(arg)) }); });
