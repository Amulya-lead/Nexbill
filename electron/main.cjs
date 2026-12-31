const { app, BrowserWindow, Menu, dialog, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const {
  getSharedStoreFilePath: resolveSharedStorePath,
  readStoreSafe,
  mergeSafeCloudSnapshot,
  writeStoreScopedAtomic,
  ensureDailyBackup,
  migrateStateSecretsNode,
  sanitizeStateForTenant,
  registerDesktopBackupIpc,
} = require('../server/store-persistence.cjs');
const {
  loadOrCreateServerSecret,
  verifySessionToken,
  revokeSessionToken,
  authenticateRetailRequest,
  verifyManagerPinRequest,
  getPublicLoginDirectory,
} = require('../server/auth-session.cjs');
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

const serverSecret = loadOrCreateServerSecret(resolveSharedStorePath(app.getPath('appData')));
let activeDesktopToken = '';

function readStoreSync() {
  return readStoreSafe(getSharedStoreFilePath());
}

function writeStoreAtomic(stateObj, scope = 'retail', authorizedTenantId = null) {
  return writeStoreScopedAtomic(getSharedStoreFilePath(), stateObj, scope, authorizedTenantId);
}

let mainWindow = null;

function authorizeRetailToken(token) {
  const diskState = readStoreSync();
  return verifySessionToken(serverSecret, token, 'retail', diskState);
}

function createRetailMainWindow() {
  const iconPng = path.join(__dirname, '..', 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 360,
    minHeight: 600,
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

  const syncFromSupabaseSafe = async (token = '') => {
    try {
      const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
      if (sbCfg) {
        const remote = await Promise.race([
          pullSupabaseSnapshot(sbCfg),
          new Promise((resolve) => setTimeout(() => resolve(null), 3000)),
        ]);
        const local = readStoreSync();
        if (remote?.state && Array.isArray(remote.state.tenants) && remote.state.tenants.length > 0) {
          const { mergedState, hasAdminUpdates } = mergeSafeCloudSnapshot(local, remote.state);
          if (hasAdminUpdates) {
            writeStoreAtomic(mergedState, 'admin');
          }
          if (
            !local ||
            !local.tenants?.length ||
            ((remote.state.products?.length || 0) >= (local.products?.length || 0) &&
              ((remote.state.products?.length || 0) > (local.products?.length || 0) ||
                (remote.state.invoices?.length || 0) > (local.invoices?.length || 0) ||
                (remote.state.stockLedger?.length || 0) > (local.stockLedger?.length || 0)))
          ) {
            writeStoreAtomic(mergedState, 'retail');
          }
        }
      }
    } catch {
      // fall through cleanly when offline
    }

    const latest = readStoreSync();
    const check = authorizeRetailToken(token || activeDesktopToken);
    if (check.ok && latest) {
      const sanitized = sanitizeStateForTenant(latest, check.session.tenantId, check.session);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('nexbill:state-updated', sanitized);
      }
      return sanitized;
    }
    return null;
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
    if (!mainWindow || mainWindow.isDestroyed() || !activeDesktopToken) return;
    const latest = readStoreSync();
    const check = verifySessionToken(serverSecret, activeDesktopToken, 'retail', latest);
    if (check.ok && latest) {
      mainWindow.webContents.send(
        'nexbill:state-updated',
        sanitizeStateForTenant(latest, check.session.tenantId, check.session),
      );
    }
  };

  mainWindow.on('focus', pushLatestToWindow);

  const storeFile = getSharedStoreFilePath();
  fs.watchFile(storeFile, { interval: 700 }, (curr, prev) => {
    if (curr.mtimeMs !== prev.mtimeMs) pushLatestToWindow();
  });

  if (!devUrl && fs.existsSync(distHtml)) {
    let reloadTimer = null;
    fs.watchFile(distHtml, { interval: 1000 }, (curr, prev) => {
      if (
        curr.mtimeMs !== prev.mtimeMs &&
        curr.mtimeMs > 0 &&
        fs.existsSync(distHtml) &&
        mainWindow &&
        !mainWindow.isDestroyed()
      ) {
        if (reloadTimer) clearTimeout(reloadTimer);
        reloadTimer = setTimeout(() => {
          if (fs.existsSync(distHtml) && mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.reloadIgnoringCache();
          }
        }, 350);
      }
    });
  }

  ipcMain.removeHandler('nexbill:sync-cloud');
  ipcMain.handle('nexbill:sync-cloud', async (_event, token) => syncFromSupabaseSafe(token));

  ipcMain.removeHandler('nexbill:reload-app');
  ipcMain.handle('nexbill:reload-app', async () => {
    reloadDesktopWindowNow();
    return { ok: true };
  });

  ipcMain.removeHandler('nexbill:find-product-photo');
  ipcMain.handle('nexbill:find-product-photo', async (_event, opts, token) => {
    const check = authorizeRetailToken(token || activeDesktopToken);
    if (!check.ok) return { ok: false, error: 'Authentication required.' };
    return lookupRealProductPhoto(opts || {});
  });

  mainWindow.on('closed', () => {
    fs.unwatchFile(storeFile);
    fs.unwatchFile(distHtml);
    mainWindow = null;
  });

  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.webContents.session
      .clearCache()
      .catch(() => {})
      .finally(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadFile(distHtml);
        }
      });
  }
}

ipcMain.handle('nexbill:auth-directory', async (_event, scope) => {
  const disk = readStoreSync();
  return { ok: true, ...getPublicLoginDirectory(disk, scope === 'admin') };
});

ipcMain.handle('nexbill:auth-login', async (_event, payload) => {
  const disk = readStoreSync();
  const res = authenticateRetailRequest(disk, payload || {}, 'desktop-local', serverSecret);
  if (!res.ok) {
    return { ok: false, error: res.error };
  }
  activeDesktopToken = res.token;
  if (res.upgradedState) {
    const saved = writeStoreAtomic(res.upgradedState, 'admin');
    const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
    if (sbCfg) void pushSupabaseSnapshot(sbCfg, saved);
  }
  return {
    ok: true,
    token: res.token,
    session: res.session,
    state: res.sanitizedState,
  };
});

ipcMain.handle('nexbill:auth-verify-session', async (_event, token, expectedScope) => {
  const disk = readStoreSync();
  const check = verifySessionToken(serverSecret, token, expectedScope || 'retail', disk);
  if (!check.ok) {
    if (token === activeDesktopToken) activeDesktopToken = '';
    return { ok: false, error: check.error };
  }
  activeDesktopToken = token;
  return {
    ok: true,
    session: check.session,
    state: sanitizeStateForTenant(disk, check.session.tenantId, check.session),
  };
});

ipcMain.handle('nexbill:auth-logout', async (_event, token) => {
  if (token) revokeSessionToken(serverSecret, token);
  activeDesktopToken = '';
  return { ok: true };
});

ipcMain.handle('nexbill:verify-manager-pin', async (_event, token, pin) => {
  const check = authorizeRetailToken(token || activeDesktopToken);
  if (!check.ok) return { ok: false, error: check.error };
  const disk = readStoreSync();
  return verifyManagerPinRequest(disk, check.session.tenantId, pin, 'desktop-local');
});

ipcMain.on('nexbill:load-state-sync', (event, token) => {
  const check = authorizeRetailToken(token || activeDesktopToken);
  if (!check.ok) {
    event.returnValue = null;
    return;
  }
  const disk = readStoreSync();
  event.returnValue = disk
    ? sanitizeStateForTenant(disk, check.session.tenantId, check.session)
    : null;
});

ipcMain.handle('nexbill:save-state', async (_event, stateObj, _scope, token) => {
  const check = authorizeRetailToken(token || activeDesktopToken);
  if (!check.ok) {
    return { ok: false, error: check.error || 'Authentication required.' };
  }
  try {
    const saved = writeStoreAtomic(stateObj, 'retail', check.session.tenantId);
    const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
    if (sbCfg) {
      void pushSupabaseSnapshot(sbCfg, saved);
    }
    return {
      ok: true,
      state: sanitizeStateForTenant(saved, check.session.tenantId, check.session),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Write failed' };
  }
});

ipcMain.handle('nexbill:get-app-info', async () => ({
  isDesktopApp: true,
  appVersion: app.getVersion(),
  platform: process.platform,
  dataPath: '',
}));

registerDesktopBackupIpc({
  ipcMain,
  dialog,
  getWindow: () => mainWindow,
  getStoreFilePath: getSharedStoreFilePath,
  authorizeRetailToken: (token) => authorizeRetailToken(token || activeDesktopToken),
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
      title: 'Save PDF Backup',
      defaultPath: defaultFileName || 'NexBill-Backup.pdf',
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
  if (initialLocal) {
    const secured = migrateStateSecretsNode(initialLocal);
    ensureDailyBackup(getSharedStoreFilePath(), secured, false);
  }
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
        const secured = migrateStateSecretsNode(remote.state);
        writeStoreAtomic(secured, 'admin');
        const merged = writeStoreAtomic(secured, 'retail');
        const check = authorizeRetailToken(activeDesktopToken);
        if (check.ok && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send(
            'nexbill:state-updated',
            sanitizeStateForTenant(merged, check.session.tenantId, check.session),
          );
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
