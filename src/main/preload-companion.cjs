const { contextBridge, ipcRenderer } = require('electron');
// All that another computer's Brewhouse gets from this one: switching computers, this PC's music and browser, and its Brewhouse version.
const ask = (name) => (...args) => ipcRenderer.invoke(`companion-host-${name}`, ...args);
const listen = (name) => (fn) => {
  const heard = (_event, ...args) => fn(...args);
  ipcRenderer.on(`companion-host-${name}`, heard);
  return () => ipcRenderer.removeListener(`companion-host-${name}`, heard);
};
contextBridge.exposeInMainWorld('brewhouseHost', {
  computers: ask('list'),
  switchTo: ask('switch'),
  updates: { status: ask('update-status'), check: ask('update-check'), restart: ask('update-restart') },
  local: {
    showMusic: ask('music-show'),
    boundsMusic: ask('music-bounds'),
    hideMusic: ask('music-hide'),
    musicAct: ask('music-act'),
    musicCall: ask('music-call'),
    onMusic: (fn) => { const stop = listen('music')(fn); ipcRenderer.invoke('companion-host-music-listen'); return stop; },
    showPreview: ask('preview-show'),
    boundsPreview: ask('preview-bounds'),
    hidePreview: ask('preview-hide'),
    navPreview: ask('preview-nav'),
    outsidePreview: ask('preview-outside'),
    clearPreviewData: ask('preview-clear'),
    previewStill: async () => null,
    previewServers: async () => ({ ports: [] }),
    onPreview: listen('preview'),
    onPreviewKey: listen('preview-key'),
  },
});
