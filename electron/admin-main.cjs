const { app, BrowserWindow, Menu, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const {
  getSharedStoreFilePath: resolveSharedStorePath,
  readStoreSafe,
  mergeSafeCloudSnapshot,
  writeStoreScopedAtomic,
  ensureDailyBackup,
  migrateStateSecretsNode,
  sanitizeStateForScope,
} = require('../server/store-persistence.cjs');
const {
  loadOrCreateServerSecret,
  issueSessionToken,
  verifySessionToken,
  revokeSessionToken,
  clearAllAuthFailures,
  authenticateAdminRequest,
  changeAdminPasswordRequest,
  getPublicLoginDirectory,
} = require('../server/auth-session.cjs');
const {
  getSupabaseEnvConfig,
  pullSupabaseSnapshot,
  pushSupabaseSnapshot,
} = require('../server/supabase-bridge.cjs');

function getSharedStoreFilePath() {
  return resolveSharedStorePath(app.getPath('appData'));
}

const serverSecret = loadOrCreateServerSecret(resolveSharedStorePath(app.getPath('appData')));
let activeAdminToken = '';

function readStoreSync() {
  return readStoreSafe(getSharedStoreFilePath());
}

function writeStoreAtomic(stateObj, scope = 'admin') {
  return writeStoreScopedAtomic(getSharedStoreFilePath(), stateObj, scope);
}

function authorizeAdminToken(token) {
  const diskState = readStoreSync();
  return verifySessionToken(serverSecret, token, 'admin', diskState);
}

function buildEmptyAdminBootstrap() {
  return {
    networkMode: 'ONLINE',
    activeTenantId: '',
    activeBranchId: '',
    activeCounterId: 'CTR-01',
    activeEmployeeId: '',
    activeRole: 'SUPER_ADMIN',
    platformAdmin: {
      name: 'Platform Super Admin',
      email: 'superadmin@nexbill.app',
      password: '__ENCRYPTED__',
      createdAt: new Date().toISOString(),
    },
    tenants: [],
    branches: [],
    employees: [],
    products: [],
    suppliers: [],
    purchaseOrders: [],
    invoices: [],
    returns: [],
    refundApplications: [],
    damagedReports: [],
    stockLedger: [],
    approvalRequests: [],
    riskAlerts: [],
    auditEvents: [],
    syncOutbox: [],
    sequenceCounters: {},
  };
}

let adminWindow = null;

function createStandaloneAdminWindow() {
  const iconPng = path.join(__dirname, '..', 'build', 'icon.png');
  adminWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 360,
    minHeight: 600,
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

  const syncAdminFromCloud = async (token = '') => {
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
          if (!local || !local.tenants?.length) {
            writeStoreAtomic(mergedState, 'retail');
          }
        }
      }
    } catch {
      // ignore offline sync error
    }

    const latest = readStoreSync();
    const check = authorizeAdminToken(token || activeAdminToken);
    if (check.ok) {
      const sanitized = latest ? sanitizeStateForScope(latest, 'admin') : buildEmptyAdminBootstrap();
      if (adminWindow && !adminWindow.isDestroyed()) {
        adminWindow.webContents.send('nexbill:state-updated', sanitized);
      }
      return sanitized;
    }
    return null;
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
    if (!adminWindow || adminWindow.isDestroyed() || !activeAdminToken) return;
    const check = authorizeAdminToken(activeAdminToken);
    if (check.ok) {
      const latest = readStoreSync();
      adminWindow.webContents.send(
        'nexbill:state-updated',
        latest ? sanitizeStateForScope(latest, 'admin') : buildEmptyAdminBootstrap(),
      );
    }
  };

  adminWindow.on('focus', pushLatest);

  const storeFile = getSharedStoreFilePath();
  fs.watchFile(storeFile, { interval: 700 }, (curr, prev) => {
    if (curr.mtimeMs !== prev.mtimeMs) pushLatest();
  });

  if (!devUrl && fs.existsSync(distHtml)) {
    let reloadTimer = null;
    fs.watchFile(distHtml, { interval: 1000 }, (curr, prev) => {
      if (
        curr.mtimeMs !== prev.mtimeMs &&
        curr.mtimeMs > 0 &&
        fs.existsSync(distHtml) &&
        adminWindow &&
        !adminWindow.isDestroyed()
      ) {
        if (reloadTimer) clearTimeout(reloadTimer);
        reloadTimer = setTimeout(() => {
          if (fs.existsSync(distHtml) && adminWindow && !adminWindow.isDestroyed()) {
            adminWindow.webContents.reloadIgnoringCache();
          }
        }, 350);
      }
    });
  }

  ipcMain.removeHandler('nexbill:sync-cloud');
  ipcMain.handle('nexbill:sync-cloud', async (_event, token) => syncAdminFromCloud(token));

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
    void adminWindow.webContents.session
      .clearCache()
      .catch(() => {})
      .finally(() => {
        if (adminWindow && !adminWindow.isDestroyed()) {
          adminWindow.loadFile(distHtml);
        }
      });
  }
}

ipcMain.handle('nexbill:auth-directory', async () => {
  const disk = readStoreSync();
  return { ok: true, ...getPublicLoginDirectory(disk, true) };
});

ipcMain.handle('nexbill:auth-admin-login', async (_event, payload) => {
  const disk = readStoreSync();
  const res = authenticateAdminRequest(disk, payload || {}, 'desktop-admin', serverSecret);
  if (!res.ok) {
    return { ok: false, error: res.error };
  }
  activeAdminToken = res.token;
  if (res.upgradedState) {
    const saved = writeStoreAtomic(res.upgradedState, 'admin');
    const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
    if (sbCfg) void pushSupabaseSnapshot(sbCfg, saved);
  }
  return {
    ok: true,
    token: res.token,
    session: res.session,
    state: res.sanitizedState || buildEmptyAdminBootstrap(),
  };
});

ipcMain.handle('nexbill:auth-verify-session', async (_event, token) => {
  const check = authorizeAdminToken(token);
  if (!check.ok) {
    if (token === activeAdminToken) activeAdminToken = '';
    return { ok: false, error: check.error };
  }
  activeAdminToken = token;
  const disk = readStoreSync();
  return {
    ok: true,
    session: check.session,
    state: disk ? sanitizeStateForScope(disk, 'admin') : buildEmptyAdminBootstrap(),
  };
});

ipcMain.handle('nexbill:auth-logout', async (_event, token) => {
  if (token) revokeSessionToken(serverSecret, token);
  activeAdminToken = '';
  return { ok: true };
});

ipcMain.handle('nexbill:auth-admin-change-password', async (_event, token, currentPassword, newPassword) => {
  const check = authorizeAdminToken(token || activeAdminToken);
  if (!check.ok) return { ok: false, error: check.error };
  const current = readStoreSync() || buildEmptyAdminBootstrap();
  const res = changeAdminPasswordRequest(current, currentPassword, newPassword);
  if (!res.ok) return { ok: false, error: res.error };
  const saved = writeStoreAtomic(res.nextState, 'admin');
  const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
  if (sbCfg) void pushSupabaseSnapshot(sbCfg, saved);
  const refreshed = issueSessionToken(serverSecret, {
    scope: 'admin',
    email: saved.platformAdmin?.email || check.session.email,
    role: 'SUPER_ADMIN',
  });
  activeAdminToken = refreshed.token;
  return {
    ok: true,
    token: refreshed.token,
    state: sanitizeStateForScope(saved, 'admin'),
  };
});

ipcMain.on('nexbill:load-state-sync', (event, token) => {
  const check = authorizeAdminToken(token || activeAdminToken);
  if (!check.ok) {
    event.returnValue = null;
    return;
  }
  const disk = readStoreSync();
  event.returnValue = disk ? sanitizeStateForScope(disk, 'admin') : buildEmptyAdminBootstrap();
});

ipcMain.handle('nexbill:save-state', async (_event, stateObj, _scope, token) => {
  const check = authorizeAdminToken(token || activeAdminToken);
  if (!check.ok) {
    return { ok: false, error: check.error || 'Admin authentication required.' };
  }
  try {
    const saved = writeStoreAtomic(stateObj, 'admin');
    clearAllAuthFailures();
    const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
    if (sbCfg) {
      void pushSupabaseSnapshot(sbCfg, saved);
    }
    return { ok: true, state: sanitizeStateForScope(saved, 'admin') };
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

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  const initialLocal = readStoreSync();
  if (initialLocal) {
    ensureDailyBackup(getSharedStoreFilePath(), migrateStateSecretsNode(initialLocal), false);
  }
  const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
  if (sbCfg) {
    void pullSupabaseSnapshot(sbCfg).then((remote) => {
      const local = readStoreSync();
      if (!remote?.state || !Array.isArray(remote.state.tenants) || !remote.state.tenants.length) {
        return;
      }
      const { mergedState, hasAdminUpdates } = mergeSafeCloudSnapshot(local, remote.state);
      const shouldMergeRetail =
        !local ||
        !local.tenants?.length ||
        (remote.state.products?.length || 0) > (local.products?.length || 0) ||
        (remote.state.invoices?.length || 0) > (local.invoices?.length || 0) ||
        (remote.state.auditEvents?.length || 0) > (local.auditEvents?.length || 0) ||
        (remote.state.riskAlerts?.length || 0) > (local.riskAlerts?.length || 0);

      let merged = local;
      if (hasAdminUpdates) {
        merged = writeStoreAtomic(mergedState, 'admin');
      }
      if (shouldMergeRetail) {
        merged = writeStoreAtomic(mergedState, 'retail');
      }
      if (hasAdminUpdates || shouldMergeRetail) {
        const check = authorizeAdminToken(activeAdminToken);
        if (check.ok && adminWindow && !adminWindow.isDestroyed()) {
          adminWindow.webContents.send('nexbill:state-updated', sanitizeStateForScope(merged, 'admin'));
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
