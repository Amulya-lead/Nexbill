const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nexbillDesktop', {
  isDesktopApp: true,
  platform: process.platform,
  loadStateSync: () => ipcRenderer.sendSync('nexbill:load-state-sync'),
  saveState: (stateObj, scope) => ipcRenderer.invoke('nexbill:save-state', stateObj, scope),
  onStateUpdated: (callback) => {
    const listener = (_event, stateObj) => callback(stateObj);
    ipcRenderer.on('nexbill:state-updated', listener);
    return () => ipcRenderer.removeListener('nexbill:state-updated', listener);
  },
  getAppInfo: () => ipcRenderer.invoke('nexbill:get-app-info'),
  exportBackup: (stateObj) => ipcRenderer.invoke('nexbill:export-backup', stateObj),
  importBackup: () => ipcRenderer.invoke('nexbill:import-backup'),
  listBackups: () => ipcRenderer.invoke('nexbill:list-backups'),
  createBackupSnapshot: (kind, stateObj) => ipcRenderer.invoke('nexbill:create-backup', kind, stateObj),
  downloadBackupFile: (kind, fileName) => ipcRenderer.invoke('nexbill:download-backup-file', kind, fileName),
  printThermalReceipt: (receiptHtml) => ipcRenderer.invoke('nexbill:print-receipt', receiptHtml),
  saveHtmlAsPdf: (html, defaultFileName) => ipcRenderer.invoke('nexbill:save-pdf', html, defaultFileName),
  syncCloudNow: () => ipcRenderer.invoke('nexbill:sync-cloud'),
  reloadApp: () => ipcRenderer.invoke('nexbill:reload-app'),
  findProductPhoto: (opts) => ipcRenderer.invoke('nexbill:find-product-photo', opts),
});
