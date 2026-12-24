const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nexbillDesktop', {
  isDesktopApp: true,
  platform: process.platform,
  loadStateSync: () => ipcRenderer.sendSync('nexbill:load-state-sync'),
  saveState: (stateObj) => ipcRenderer.invoke('nexbill:save-state', stateObj),
  onStateUpdated: (callback) => {
    const listener = (_event, stateObj) => callback(stateObj);
    ipcRenderer.on('nexbill:state-updated', listener);
    return () => ipcRenderer.removeListener('nexbill:state-updated', listener);
  },
  getAppInfo: () => ipcRenderer.invoke('nexbill:get-app-info'),
  exportBackup: (stateObj) => ipcRenderer.invoke('nexbill:export-backup', stateObj),
  importBackup: () => ipcRenderer.invoke('nexbill:import-backup'),
  printThermalReceipt: (receiptHtml) => ipcRenderer.invoke('nexbill:print-receipt', receiptHtml),
});
