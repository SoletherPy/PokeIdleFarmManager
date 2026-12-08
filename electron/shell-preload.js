'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pokeidleClient', {
  getState: () => ipcRenderer.invoke('client:get-state'),
  setViewMode: (mode) => ipcRenderer.invoke('client:set-view-mode', mode),
  setViewportBounds: (rect) => ipcRenderer.invoke('client:set-viewport-bounds', rect),
  setOverlayOpen: (open) => ipcRenderer.invoke('client:set-overlay-open', Boolean(open)),
  slotAction: (slotId, action) => ipcRenderer.invoke('client:slot-action', { slotId, action }),
  startAllSlots: () => ipcRenderer.invoke('client:start-all-slots'),
  hibernateFarmSlots: () => ipcRenderer.invoke('client:hibernate-farm-slots'),
  saveConfig: (partialConfig) => ipcRenderer.invoke('client:save-config', partialConfig),
  resetConfig: () => ipcRenderer.invoke('client:reset-config'),
  openPath: (target) => ipcRenderer.invoke('client:open-path', target),
  evaluateScout: (params) => ipcRenderer.invoke('client:evaluate-scout', params),
  onStateChanged: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('client:state-changed', listener);
    return () => ipcRenderer.removeListener('client:state-changed', listener);
  },
});
