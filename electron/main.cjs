const { app, BrowserWindow, Menu, dialog, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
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
const { lookupRealProductPhoto } = require('../server/product-image-service.cjs');

function getSharedStoreFilePath() {
  const sharedFile = resolveSharedStorePath(app.getPath('appData'));
  const sharedDir = path.dirname(sharedFile);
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
  return readStoreSafe(getSharedStoreFilePath());
}

function writeStoreAtomic(stateObj, scope = 'retail') {
  return writeStoreScopedAtomic(getSharedStoreFilePath(), stateObj, scope);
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

  const devUrl = process.env.NEXBILL_DEV_URL;
  const distHtml = path.join(__dirname, '..', 'dist', 'index.html');

  const syncFromSupabaseSafe = async () => {
    try {
      const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
      if (!sbCfg) return readStoreSync();
      const remote = await Promise.race([
        pullSupabaseSnapshot(sbCfg),
        new Promise((resolve) => setTimeout(() => resolve(null), 3000)),
      ]);
      const local = readStoreSync();
      if (remote?.state && Array.isArray(remote.state.tenants) && remote.state.tenants.length > 0) {
        writeStoreAtomic(remote.state, 'admin');
        if (
          !local ||
          !local.tenants?.length ||
          (remote.state.products?.length || 0) >= (local.products?.length || 0) &&
            ((remote.state.products?.length || 0) > (local.products?.length || 0) ||
              (remote.state.invoices?.length || 0) > (local.invoices?.length || 0) ||
              (remote.state.stockLedger?.length || 0) > (local.stockLedger?.length || 0))
        ) {
          writeStoreAtomic(remote.state, 'retail');
        }
        const merged = readStoreSync();
        if (merged && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('nexbill:state-updated', merged);
        }
        return merged;
      }
      return local;
    } catch {
      return readStoreSync();
    }
  };

  const reloadDesktopWindowNow = () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.reloadIgnoringCache();
    }
  };

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11' || input.code === 'F11') {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
      return;
    }
    const isRefresh =
      input.key === 'F5' ||
      input.code === 'F5' ||
      ((input.control || input.meta) &&
        (input.key.toLowerCase() === 'r' || input.code === 'KeyR'));
    if (isRefresh) {
      event.preventDefault();
      reloadDesktopWindowNow();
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

  if (!devUrl && fs.existsSync(distHtml)) {
    fs.watchFile(distHtml, { interval: 1000 }, (curr, prev) => {
      if (curr.mtimeMs !== prev.mtimeMs && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.reloadIgnoringCache();
      }
    });
  }

  ipcMain.removeHandler('nexbill:sync-cloud');
  ipcMain.handle('nexbill:sync-cloud', async () => syncFromSupabaseSafe());

  ipcMain.removeHandler('nexbill:reload-app');
  ipcMain.handle('nexbill:reload-app', async () => {
    reloadDesktopWindowNow();
    return { ok: true };
  });

  ipcMain.removeHandler('nexbill:find-product-photo');
  ipcMain.handle('nexbill:find-product-photo', async (_event, opts) =>
    lookupRealProductPhoto(opts || {}),
  );

  mainWindow.on('closed', () => {
    fs.unwatchFile(storeFile);
    fs.unwatchFile(distHtml);
    mainWindow = null;
  });

  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(distHtml);
  }
}

ipcMain.on('nexbill:load-state-sync', (event) => {
  event.returnValue = readStoreSync();
});

ipcMain.handle('nexbill:save-state', async (_event, stateObj, scope) => {
  try {
    const saved = writeStoreAtomic(stateObj, scope === 'admin' ? 'admin' : 'retail');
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
  getWindow: () => mainWindow,
  getStoreFilePath: getSharedStoreFilePath,
});

ipcMain.handle('nexbill:print-receipt', async (_event, receiptHtml) => {
  const printWin = new BrowserWindow({
    show: false,
    width: 460,
    height: 860,
    backgroundColor: '#ffffff',
    webPreferences: { sandbox: true },
  });
  await printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(receiptHtml)}`);
  try {
    await printWin.webContents.executeJavaScript(
      `(async () => {
        if (document.fonts && document.fonts.ready) {
          await document.fonts.ready;
        }
        await new Promise((r) => setTimeout(r, 180));
        return true;
      })()`,
    );
  } catch {
    // Proceed even if font readiness telemetry fails
  }
  return new Promise((resolve) => {
    printWin.webContents.print({ silent: false, printBackground: true }, (success, failureReason) => {
      if (!printWin.isDestroyed()) {
        printWin.close();
      }
      resolve({ ok: success, error: failureReason || undefined });
    });
  });
});

ipcMain.handle('nexbill:save-pdf', async (_event, htmlContent, defaultFileName) => {
  const pdfWin = new BrowserWindow({
    show: false,
    width: 820,
    height: 1120,
    backgroundColor: '#ffffff',
    webPreferences: { sandbox: true },
  });
  try {
    await pdfWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(htmlContent)}`);
    await pdfWin.webContents.executeJavaScript(
      `(async () => {
        if (document.fonts && document.fonts.ready) {
          await document.fonts.ready;
        }
        await new Promise((r) => setTimeout(r, 140));
        return true;
      })()`,
    );
    const pdfBuffer = await pdfWin.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 },
    });
    const targetWin = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const saveRes = await dialog.showSaveDialog(targetWin, {
      title: 'Save Stock Activity PDF Backup',
      defaultPath: defaultFileName || 'NexBill-Stock-Activity.pdf',
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
    });
    if (saveRes.canceled || !saveRes.filePath) {
      return { ok: false, canceled: true, error: 'Save cancelled' };
    }
    fs.writeFileSync(saveRes.filePath, pdfBuffer);
    return { ok: true, filePath: saveRes.filePath };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to generate PDF document.',
    };
  } finally {
    if (!pdfWin.isDestroyed()) {
      pdfWin.close();
    }
  }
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
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('nexbill:state-updated', merged);
        }
      }
    });
  }
  createRetailMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createRetailMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
