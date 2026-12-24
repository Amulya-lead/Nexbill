const { app, BrowserWindow, Menu, dialog, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

function getSharedStoreFilePath() {
  const sharedDir = path.join(app.getPath('appData'), 'NexBill-Shared-Store');
  const sharedFile = path.join(sharedDir, 'nexbill-store.json');
  const legacyFile = path.join(app.getPath('userData'), 'nexbill-store.json');
  try {
    if (!fs.existsSync(sharedFile) && fs.existsSync(legacyFile)) {
      fs.mkdirSync(sharedDir, { recursive: true });
      fs.copyFileSync(legacyFile, sharedFile);
    }
  } catch {
    // ignore migration fallback failure
  }
  return sharedFile;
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

let mainWindow = null;

function createRetailMainWindow() {
  const iconPng = path.join(__dirname, '..', 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1080,
    minHeight: 700,
    title: 'NexBill Retail OS',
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

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'F11') {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
  });

  const pushLatestToWindow = () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      const latest = readStoreSync();
      if (latest) mainWindow.webContents.send('nexbill:state-updated', latest);
    }
  };

  mainWindow.on('focus', pushLatestToWindow);

  const storeFile = getSharedStoreFilePath();
  fs.watchFile(storeFile, { interval: 700 }, (curr, prev) => {
    if (curr.mtimeMs !== prev.mtimeMs) pushLatestToWindow();
  });

  mainWindow.on('closed', () => {
    fs.unwatchFile(storeFile);
    mainWindow = null;
  });

  const devUrl = process.env.NEXBILL_DEV_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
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

ipcMain.handle('nexbill:export-backup', async (_event, stateObj) => {
  const today = new Date().toISOString().slice(0, 10);
  const res = await dialog.showSaveDialog(mainWindow, {
    title: 'Export NexBill Store Backup',
    defaultPath: `NexBill-Backup-${today}.nexbill.json`,
    filters: [{ name: 'NexBill Backup', extensions: ['json'] }],
  });
  if (res.canceled || !res.filePath) return { canceled: true };
  fs.writeFileSync(res.filePath, JSON.stringify(stateObj, null, 2), 'utf8');
  return { ok: true, filePath: res.filePath };
});

ipcMain.handle('nexbill:import-backup', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Restore NexBill Store Backup',
    filters: [{ name: 'NexBill Backup', extensions: ['json'] }],
    properties: ['openFile'],
  });
  if (res.canceled || !res.filePaths.length) return { canceled: true };
  const raw = fs.readFileSync(res.filePaths[0], 'utf8');
  return { ok: true, data: JSON.parse(raw) };
});

ipcMain.handle('nexbill:print-receipt', async (_event, receiptHtml) => {
  const printWin = new BrowserWindow({
    show: false,
    width: 380,
    height: 600,
    webPreferences: { sandbox: true },
  });
  await printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(receiptHtml)}`);
  return new Promise((resolve) => {
    printWin.webContents.print({ silent: false, printBackground: true }, (success, failureReason) => {
      printWin.close();
      resolve({ ok: success, error: failureReason || undefined });
    });
  });
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createRetailMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createRetailMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
