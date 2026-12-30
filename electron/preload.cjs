const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nexbillDesktop', {
  isDesktopApp: true,
  platform: process.platform,
  getAuthDirectory: (scope) => ipcRenderer.invoke('nexbill:auth-directory', scope),
  authLogin: (payload) => ipcRenderer.invoke('nexbill:auth-login', payload),
  authAdminLogin: (payload) => ipcRenderer.invoke('nexbill:auth-admin-login', payload),
  authVerifySession: (token, expectedScope) =>
    ipcRenderer.invoke('nexbill:auth-verify-session', token, expectedScope),
  authLogout: (token) => ipcRenderer.invoke('nexbill:auth-logout', token),
  verifyManagerPin: (token, pin) =>
    ipcRenderer.invoke('nexbill:verify-manager-pin', token, pin),
  changeAdminPassword: (token, currentPassword, newPassword) =>
    ipcRenderer.invoke('nexbill:auth-admin-change-password', token, currentPassword, newPassword),
  loadStateSync: (token) => ipcRenderer.sendSync('nexbill:load-state-sync', token),
  saveState: (stateObj, scope, token) =>
    ipcRenderer.invoke('nexbill:save-state', stateObj, scope, token),
  onStateUpdated: (callback) => {
    const listener = (_event, stateObj) => callback(stateObj);
    ipcRenderer.on('nexbill:state-updated', listener);
    return () => ipcRenderer.removeListener('nexbill:state-updated', listener);
  },
  getAppInfo: () => ipcRenderer.invoke('nexbill:get-app-info'),
  exportBackup: (stateObj, token) => ipcRenderer.invoke('nexbill:export-backup', stateObj, token),
  importBackup: (token) => ipcRenderer.invoke('nexbill:import-backup', token),
  listBackups: (token) => ipcRenderer.invoke('nexbill:list-backups', token),
  createBackupSnapshot: (kind, stateObj, token) =>
    ipcRenderer.invoke('nexbill:create-backup', kind, stateObj, token),
  downloadBackupFile: (kind, fileName, token) =>
    ipcRenderer.invoke('nexbill:download-backup-file', kind, fileName, token),
  printThermalReceipt: (receiptHtml) => ipcRenderer.invoke('nexbill:print-receipt', receiptHtml),
  saveHtmlAsPdf: (html, defaultFileName) =>
    ipcRenderer.invoke('nexbill:save-pdf', html, defaultFileName),
  syncCloudNow: (token) => ipcRenderer.invoke('nexbill:sync-cloud', token),
  reloadApp: () => ipcRenderer.invoke('nexbill:reload-app'),
  findProductPhoto: (opts, token) =>
    ipcRenderer.invoke('nexbill:find-product-photo', opts, token),
});
