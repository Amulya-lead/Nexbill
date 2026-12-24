const { app, BrowserWindow, Menu, dialog, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const {
  getSharedStoreFilePath: resolveSharedStorePath,
  readStoreSafe,
  writeStoreScopedAtomic,
  ensureDailyBackup,
  registerDesktopBackupIpc,
} = require('../server/store-persistence.cjs');
const {
  getSupabaseEnvConfig,
  pullSupabaseSnapshot,
  pushSupabaseSnapshot,
} = require('../server/supabase-bridge.cjs');

function getSharedStoreFilePath() {
  return resolveSharedStorePath(app.getPath('appData'));
}

function readStoreSync() {
  return readStoreSafe(getSharedStoreFilePath());
}

function writeStoreAtomic(stateObj, scope = 'admin') {
  return writeStoreScopedAtomic(getSharedStoreFilePath(), stateObj, scope);
}

let adminWindow = null;

function createStandaloneAdminWindow() {
  const iconPng = path.join(__dirname, '..', 'build', 'icon.png');
  adminWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 980,
    minHeight: 680,
    title: 'NexBill Admin Portal',
    backgroundColor: '#FCFAF7',
    icon: fs.existsSync(iconPng) ? iconPng : undefined,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#FAF6F0',
      symbolColor: '#0A1428',
      height: 36,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const devUrl = process.env.NEXBILL_ADMIN_DEV_URL;
  const distHtml = path.join(__dirname, '..', 'dist-admin-site', 'index.html');

  const syncAdminFromCloud = async () => {
    try {
      const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
      if (!sbCfg) return readStoreSync();
      const remote = await Promise.race([
        pullSupabaseSnapshot(sbCfg),
        new Promise((resolve) => setTimeout(() => resolve(null), 3000)),
      ]);
      const local = readStoreSync();
      if (remote?.state && Array.isArray(remote.state.tenants) && remote.state.tenants.length > 0) {
        if (!local || !local.tenants?.length) {
          writeStoreAtomic(remote.state, 'admin');
          writeStoreAtomic(remote.state, 'retail');
        } else {
          writeStoreAtomic(remote.state, 'retail');
        }
        const merged = readStoreSync();
        if (merged && adminWindow && !adminWindow.isDestroyed()) {
          adminWindow.webContents.send('nexbill:state-updated', merged);
        }
        return merged;
      }
      return local;
    } catch {
      return readStoreSync();
    }
  };

  const reloadAdminWindowNow = () => {
    if (adminWindow && !adminWindow.isDestroyed()) {
      adminWindow.webContents.reloadIgnoringCache();
    }
  };

  adminWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11' || input.code === 'F11') {
      event.preventDefault();
      adminWindow.setFullScreen(!adminWindow.isFullScreen());
      return;
    }
    const isRefresh =
      input.key === 'F5' ||
      input.code === 'F5' ||
      ((input.control || input.meta) &&
        (input.key.toLowerCase() === 'r' || input.code === 'KeyR'));
    if (isRefresh) {
      event.preventDefault();
      reloadAdminWindowNow();
    }
  });

  const pushLatest = () => {
    if (adminWindow && !adminWindow.isDestroyed()) {
      const latest = readStoreSync();
      if (latest) adminWindow.webContents.send('nexbill:state-updated', latest);
    }
  };

  adminWindow.on('focus', pushLatest);

  const storeFile = getSharedStoreFilePath();
  fs.watchFile(storeFile, { interval: 700 }, (curr, prev) => {
    if (curr.mtimeMs !== prev.mtimeMs) pushLatest();
  });

  if (!devUrl && fs.existsSync(distHtml)) {
    fs.watchFile(distHtml, { interval: 1000 }, (curr, prev) => {
      if (curr.mtimeMs !== prev.mtimeMs && adminWindow && !adminWindow.isDestroyed()) {
        adminWindow.webContents.reloadIgnoringCache();
      }
    });
  }

  ipcMain.removeHandler('nexbill:sync-cloud');
  ipcMain.handle('nexbill:sync-cloud', async () => syncAdminFromCloud());

  ipcMain.removeHandler('nexbill:reload-app');
  ipcMain.handle('nexbill:reload-app', async () => {
    reloadAdminWindowNow();
    return { ok: true };
  });

  adminWindow.on('closed', () => {
    fs.unwatchFile(storeFile);
    fs.unwatchFile(distHtml);
    adminWindow = null;
  });

  if (devUrl) {
    adminWindow.loadURL(devUrl);
  } else {
    adminWindow.loadFile(distHtml);
  }
}

ipcMain.on('nexbill:load-state-sync', (event) => {
  event.returnValue = readStoreSync();
});

ipcMain.handle('nexbill:save-state', async (_event, stateObj, scope) => {
  try {
    const saved = writeStoreAtomic(stateObj, scope === 'retail' ? 'retail' : 'admin');
    const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
    if (sbCfg) {
      void pushSupabaseSnapshot(sbCfg, saved);
    }
    return { ok: true, state: saved };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Write failed' };
  }
});

ipcMain.handle('nexbill:get-app-info', async () => ({
  isDesktopApp: true,
  appVersion: app.getVersion(),
  platform: process.platform,
  dataPath: getSharedStoreFilePath(),
}));

registerDesktopBackupIpc({
  ipcMain,
  dialog,
  getWindow: () => adminWindow,
  getStoreFilePath: getSharedStoreFilePath,
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  const initialLocal = readStoreSync();
  if (initialLocal) ensureDailyBackup(getSharedStoreFilePath(), initialLocal, false);
  const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
  if (sbCfg) {
    void pullSupabaseSnapshot(sbCfg).then((remote) => {
      const local = readStoreSync();
      const shouldHydrate =
        remote?.state &&
        (!local ||
          !local.tenants?.length ||
          (remote.state.products?.length || 0) > (local.products?.length || 0) ||
          (remote.state.invoices?.length || 0) > (local.invoices?.length || 0) ||
          (remote.state.employees?.length || 0) > (local.employees?.length || 0) ||
          (remote.state.auditEvents?.length || 0) > (local.auditEvents?.length || 0) ||
          (remote.state.riskAlerts?.length || 0) > (local.riskAlerts?.length || 0));
      if (shouldHydrate) {
        writeStoreAtomic(remote.state, 'admin');
        const merged = writeStoreAtomic(remote.state, 'retail');
        if (adminWindow && !adminWindow.isDestroyed()) {
          adminWindow.webContents.send('nexbill:state-updated', merged);
        }
      }
    });
  }
  createStandaloneAdminWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createStandaloneAdminWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
