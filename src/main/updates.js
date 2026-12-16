// Updates for the installed app. A new version is downloaded in the background, and put in place only when Restart is
// pressed. The installer removes the old app before it copies the new one, so it must never run without its window:
// someone who sees nothing happening opens Brewhouse again halfway through. Run from the source folder, there is nothing to update.
import { createRequire } from 'node:module';

const EVERY = 4 * 60 * 60 * 1000;

export function keepUpdated(app, notify = () => {}) {
  // What the Updates page shows. state: source, idle, checking, current, downloading, ready or error.
  let now = { state: 'source', version: app.getVersion(), next: '', percent: 0, transferred: 0, total: 0, checkedAt: null };
  if (!app.isPackaged) return { status: () => now, ready: () => '', check: () => {}, install: () => {} };
  const { autoUpdater } = createRequire(import.meta.url)('electron-updater');
  let downloaded = '';
  const set = (more) => { now = { ...now, ...more }; };
  set({ state: 'idle' });
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on('checking-for-update', () => { if (!downloaded) set({ state: 'checking' }); });
  autoUpdater.on('update-not-available', () => { if (!downloaded) set({ state: 'current', checkedAt: Date.now() }); });
  autoUpdater.on('update-available', (info) => { if (info.version !== downloaded) set({ state: 'downloading', next: info.version, percent: 0, transferred: 0, total: 0, checkedAt: Date.now() }); });
  autoUpdater.on('download-progress', (p) => set({ state: 'downloading', percent: Math.floor(p.percent), transferred: p.transferred, total: p.total }));
  autoUpdater.on('error', (e) => {
    console.error('Update check failed:', e?.message ?? e);
    set(downloaded ? { state: 'ready', next: downloaded } : { state: 'error' });
  });
  autoUpdater.on('update-downloaded', (info) => {
    set({ state: 'ready', next: info.version });
    if (info.version === downloaded) return;
    downloaded = info.version;
    notify(info.version);
  });
  const check = () => {
    if (now.state === 'checking' || now.state === 'downloading') return;
    autoUpdater.checkForUpdates().then((r) => r?.downloadPromise?.catch(() => {}), () => { /* offline; shown on the page and tried again later */ });
  };
  check();
  setInterval(check, EVERY).unref();
  return {
    status: () => now,
    ready: () => downloaded,
    check,
    // For when Brewhouse is already quitting: shows the installer's progress window, which opens the new version when done.
    install: () => autoUpdater.quitAndInstall(false, true),
  };
}
