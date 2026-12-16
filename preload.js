const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('native', {
  hostStart: (opts) => ipcRenderer.invoke('host-start', opts),
  hostStop: () => ipcRenderer.invoke('host-stop'),
  lanIps: () => ipcRenderer.invoke('lan-ips'),
  quit: () => ipcRenderer.invoke('quit'),
  toggleFullscreen: () => ipcRenderer.invoke('toggle-fullscreen'),
  confineCursor: (on) => ipcRenderer.invoke('confine-cursor', !!on),
  onDevDetected: (cb) => ipcRenderer.on('dev-detected', (_e, reason) => cb(String(reason || ''))),
  // auto-update (updater.js): status, hot-load assets now (on the menu), restart to apply, open the releases page
  update: {
    status: () => ipcRenderer.invoke('update-status'),
    onStatus: (cb) => ipcRenderer.on('update-status', (_e, s) => cb(s)),
    apply: () => ipcRenderer.invoke('update-apply'),
    restart: () => ipcRenderer.invoke('update-restart'),
    openPage: () => ipcRenderer.invoke('update-open-page'),
  },
});
