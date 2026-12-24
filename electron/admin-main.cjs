const { app, BrowserWindow, Menu, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

function getSharedStoreFilePath() {
  const sharedDir = path.join(app.getPath('appData'), 'NexBill-Shared-Store');
  return path.join(sharedDir, 'nexbill-store.json');
}

function readStoreSync() {
  const filePath = getSharedStoreFilePath();
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeStoreAtomic(stateObj) {
  const filePath = getSharedStoreFilePath();
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, JSON.stringify(stateObj, null, 2), 'utf8');
  try {
    fs.renameSync(tmpPath, filePath);
  } catch {
    fs.copyFileSync(tmpPath, filePath);
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup
    }
  }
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
    backgroundColor: '#F6F3EE',
    icon: fs.existsSync(iconPng) ? iconPng : undefined,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#071226',
      symbolColor: '#e6dfd6',
      height: 36,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  adminWindow.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'F11') {
      event.preventDefault();
      adminWindow.setFullScreen(!adminWindow.isFullScreen());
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

  adminWindow.on('closed', () => {
    fs.unwatchFile(storeFile);
    adminWindow = null;
  });

  const devUrl = process.env.NEXBILL_ADMIN_DEV_URL;
  if (devUrl) {
    adminWindow.loadURL(devUrl);
  } else {
    adminWindow.loadFile(path.join(__dirname, '..', 'dist-admin-site', 'index.html'));
  }
}

ipcMain.on('nexbill:load-state-sync', (event) => {
  event.returnValue = readStoreSync();
});

ipcMain.handle('nexbill:save-state', async (_event, stateObj) => {
  try {
    writeStoreAtomic(stateObj);
    return { ok: true };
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

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createStandaloneAdminWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createStandaloneAdminWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
