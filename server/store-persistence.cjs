const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SECRET_PREFIX = 'nbsec$v1$';
const PBKDF2_ITERATIONS = 2048;

function isHashedSecretNode(val) {
  return typeof val === 'string' && val.startsWith(SECRET_PREFIX);
}

function hashSecretNode(plainText) {
  if (!plainText || typeof plainText !== 'string') return '';
  if (isHashedSecretNode(plainText)) return plainText;
  const salt = crypto.randomBytes(16);
  const dk = crypto.pbkdf2Sync(plainText, salt, PBKDF2_ITERATIONS, 32, 'sha256');
  return `${SECRET_PREFIX}${salt.toString('hex')}$${dk.toString('hex')}`;
}

function migrateStateSecretsNode(stateObj) {
  if (!stateObj || typeof stateObj !== 'object') return stateObj;
  const nextAdmin = stateObj.platformAdmin
    ? {
        ...stateObj.platformAdmin,
        password: isHashedSecretNode(stateObj.platformAdmin.password)
          ? stateObj.platformAdmin.password
          : hashSecretNode(stateObj.platformAdmin.password || ''),
      }
    : undefined;

  const nextTenants = Array.isArray(stateObj.tenants)
    ? stateObj.tenants.map((t) => ({
        ...t,
        managerApprovalPin: isHashedSecretNode(t.managerApprovalPin)
          ? t.managerApprovalPin
          : hashSecretNode(t.managerApprovalPin || '0000'),
      }))
    : [];

  const nextEmployees = Array.isArray(stateObj.employees)
    ? stateObj.employees.map((e) => ({
        ...e,
        password: e.password
          ? isHashedSecretNode(e.password)
            ? e.password
            : hashSecretNode(e.password)
          : undefined,
        shiftPin: e.shiftPin
          ? isHashedSecretNode(e.shiftPin)
            ? e.shiftPin
            : hashSecretNode(e.shiftPin)
          : undefined,
      }))
    : [];

  return {
    ...stateObj,
    platformAdmin: nextAdmin,
    tenants: nextTenants,
    employees: nextEmployees,
  };
}

function sanitizeStateForScope(stateObj, scope = 'retail') {
  if (!stateObj || typeof stateObj !== 'object') return stateObj;
  if (scope === 'admin') return stateObj;
  // Never expose platformAdmin credentials hash to Retail OS / public web clients
  return {
    ...stateObj,
    platformAdmin: stateObj.platformAdmin
      ? {
          name: stateObj.platformAdmin.name,
          email: stateObj.platformAdmin.email,
          password: '__REDACTED__',
          createdAt: stateObj.platformAdmin.createdAt,
        }
      : undefined,
  };
}

function getSharedStoreFilePath(appDataOverride) {
  const baseAppData =
    appDataOverride ||
    process.env.APPDATA ||
    path.join(process.env.USERPROFILE || process.env.HOME || process.cwd(), 'AppData', 'Roaming');
  return path.join(baseAppData, 'NexBill-Shared-Store', 'nexbill-store.json');
}

function getBackupDirs(storeFilePath) {
  const baseDir = path.dirname(storeFilePath);
  return {
    dailyDir: path.join(baseDir, 'daily-backups'),
    manualDir: path.join(baseDir, 'manual-backups'),
  };
}

function getLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getLocalTimestampKey(date = new Date()) {
  const datePart = getLocalDateKey(date);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${datePart}_${hh}${mm}${ss}`;
}

function writeJsonAtomic(targetPath, dataObj, withRecoveryBackup = false) {
  const dir = path.dirname(targetPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const jsonText = JSON.stringify(dataObj, null, 2);
  const checksum = crypto.createHash('sha256').update(jsonText, 'utf8').digest('hex');

  if (withRecoveryBackup && fs.existsSync(targetPath)) {
    try {
      const existingRaw = fs.readFileSync(targetPath, 'utf8');
      const existingParsed = JSON.parse(existingRaw);
      if (existingParsed && Array.isArray(existingParsed.tenants)) {
        const bakPath = targetPath.replace(/\.json$/i, '.bak.json');
        fs.writeFileSync(bakPath, existingRaw, 'utf8');
      }
    } catch {
      // Do not overwrite good .bak.json with a corrupted primary file
    }
  }

  const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}`;
  const fd = fs.openSync(tmpPath, 'w');
  try {
    fs.writeFileSync(fd, jsonText, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  try {
    fs.renameSync(tmpPath, targetPath);
  } catch {
    fs.copyFileSync(tmpPath, targetPath);
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup
    }
  }

  if (withRecoveryBackup) {
    try {
      const shaPath = targetPath.replace(/\.json$/i, '.sha256');
      fs.writeFileSync(shaPath, checksum, 'utf8');
    } catch {
      // non-fatal sidecar write
    }
  }
}

function tryParseValidStoreFile(candidatePath) {
  try {
    if (!fs.existsSync(candidatePath)) return null;
    const raw = fs.readFileSync(candidatePath, 'utf8');
    const parsed = JSON.parse(raw);
    const extracted =
      parsed && parsed.state && Array.isArray(parsed.state.tenants) ? parsed.state : parsed;
    if (!extracted || !Array.isArray(extracted.tenants) || !Array.isArray(extracted.products)) {
      return null;
    }
    return extracted;
  } catch {
    return null;
  }
}

function readStoreSafe(filePath) {
  const primary = tryParseValidStoreFile(filePath);
  if (primary) {
    return primary;
  }

  // Crash-recovery fallback 1: rolling .bak.json
  const bakPath = filePath.replace(/\.json$/i, '.bak.json');
  const fromBak = tryParseValidStoreFile(bakPath);
  if (fromBak) {
    console.warn('[store-persistence] Primary store unreadable; recovered from .bak.json');
    try {
      writeJsonAtomic(filePath, fromBak, false);
    } catch {
      // ignore restore write failure
    }
    return fromBak;
  }

  // Crash-recovery fallback 2: newest daily backup
  try {
    const { dailyDir } = getBackupDirs(filePath);
    if (fs.existsSync(dailyDir)) {
      const files = fs
        .readdirSync(dailyDir)
        .filter((f) => f.endsWith('.json'))
        .sort()
        .reverse();
      for (const f of files) {
        const recovered = tryParseValidStoreFile(path.join(dailyDir, f));
        if (recovered) {
          console.warn(`[store-persistence] Recovered store from daily backup ${f}`);
          try {
            writeJsonAtomic(filePath, recovered, false);
          } catch {
            // ignore restore write failure
          }
          return recovered;
        }
      }
    }
  } catch {
    // ignore recovery scan error
  }

  return null;
}

function mergeArrayByKey(primaryList, secondaryList, keyField = 'id', preferReviewedStatus = false) {
  const a = Array.isArray(primaryList) ? primaryList : [];
  const b = Array.isArray(secondaryList) ? secondaryList : [];
  const map = new Map();
  for (const item of b) {
    if (item && item[keyField]) map.set(item[keyField], item);
  }
  for (const item of a) {
    if (!item || !item[keyField]) continue;
    const prev = map.get(item[keyField]);
    if (preferReviewedStatus && prev && prev.status === 'REVIEWED' && item.status === 'OPEN') {
      map.set(item[keyField], { ...item, status: 'REVIEWED' });
    } else {
      map.set(item[keyField], item);
    }
  }
  return Array.from(map.values()).sort((x, y) => {
    const tx = x?.createdAt ? Date.parse(x.createdAt) || 0 : 0;
    const ty = y?.createdAt ? Date.parse(y.createdAt) || 0 : 0;
    return ty - tx;
  });
}

function mergeScopedState(diskState, incomingState, scope) {
  if (!diskState || !Array.isArray(diskState.tenants) || !Array.isArray(diskState.products)) {
    return incomingState;
  }

  const mergedAuditEvents = mergeArrayByKey(incomingState.auditEvents, diskState.auditEvents, 'id');
  const mergedRiskAlerts = mergeArrayByKey(incomingState.riskAlerts, diskState.riskAlerts, 'id', true);
  const mergedDamaged = mergeArrayByKey(
    incomingState.damagedReports,
    diskState.damagedReports,
    'id',
  );
  const mergedInvoices = mergeArrayByKey(
    scope === 'retail' ? incomingState.invoices : diskState.invoices,
    scope === 'retail' ? diskState.invoices : incomingState.invoices,
    'id',
  );
  const mergedReturns = mergeArrayByKey(
    scope === 'retail' ? incomingState.returns : diskState.returns,
    scope === 'retail' ? diskState.returns : incomingState.returns,
    'id',
  );
  const mergedRefundApps = mergeArrayByKey(
    scope === 'retail' ? incomingState.refundApplications : diskState.refundApplications,
    scope === 'retail' ? diskState.refundApplications : incomingState.refundApplications,
    'id',
  );

  if (scope === 'admin') {
    const mergedSeq = { ...(diskState.sequenceCounters || {}) };
    const incSeq = incomingState.sequenceCounters || {};
    for (const key of Object.keys(incSeq)) {
      if (typeof mergedSeq[key] !== 'number') {
        mergedSeq[key] = incSeq[key];
      }
    }
    return {
      ...diskState,
      platformAdmin: incomingState.platformAdmin ?? diskState.platformAdmin,
      tenants: Array.isArray(incomingState.tenants) ? incomingState.tenants : diskState.tenants,
      branches: Array.isArray(incomingState.branches) ? incomingState.branches : diskState.branches,
      employees: Array.isArray(incomingState.employees) ? incomingState.employees : diskState.employees,
      invoices: mergedInvoices,
      returns: mergedReturns,
      refundApplications: mergedRefundApps,
      riskAlerts: mergedRiskAlerts,
      auditEvents: mergedAuditEvents,
      damagedReports: mergedDamaged,
      sequenceCounters: mergedSeq,
    };
  }

  // scope === 'retail': preserve Admin's latest store/branch/employee directory on disk
  const hasDiskDirectory = Array.isArray(diskState.tenants) && diskState.tenants.length > 0;
  return {
    ...incomingState,
    platformAdmin: diskState.platformAdmin ?? incomingState.platformAdmin,
    tenants: hasDiskDirectory ? diskState.tenants : incomingState.tenants,
    branches: hasDiskDirectory ? diskState.branches : incomingState.branches,
    employees: hasDiskDirectory ? diskState.employees : incomingState.employees,
    invoices: mergedInvoices,
    returns: mergedReturns,
    refundApplications: mergedRefundApps,
    riskAlerts: mergedRiskAlerts,
    auditEvents: mergedAuditEvents,
    damagedReports: mergedDamaged,
  };
}

function computeSnapshotMetrics(stateObj) {
  const invoices = Array.isArray(stateObj?.invoices) ? stateObj.invoices : [];
  const riskAlerts = Array.isArray(stateObj?.riskAlerts) ? stateObj.riskAlerts : [];
  const auditEvents = Array.isArray(stateObj?.auditEvents) ? stateObj.auditEvents : [];
  const totalRevenuePaise = invoices.reduce((sum, inv) => sum + (Number(inv?.grandTotalPaise) || 0), 0);
  const deletionsCount =
    riskAlerts.filter((a) => a?.category === 'DELETION_REPORTED').length +
    auditEvents.filter((a) => String(a?.action || '').includes('DELETED')).length;

  return {
    billsCount: invoices.length,
    totalRevenuePaise,
    storesCount: Array.isArray(stateObj?.tenants) ? stateObj.tenants.length : 0,
    deletionsCount,
  };
}

let lastAutoDailyStamp = 0;

function ensureDailyBackup(storeFilePath, stateObj, force = false) {
  if (!stateObj || !Array.isArray(stateObj.tenants)) return null;
  const now = Date.now();
  const { dailyDir } = getBackupDirs(storeFilePath);
  const dateLabel = getLocalDateKey();
  const fileName = `nexbill-daily-${dateLabel}.json`;
  const targetPath = path.join(dailyDir, fileName);

  const exists = fs.existsSync(targetPath);
  if (exists && !force && now - lastAutoDailyStamp < 3000) {
    return null;
  }

  lastAutoDailyStamp = now;
  const metrics = computeSnapshotMetrics(stateObj);
  const createdAt = new Date().toISOString();
  const payload = {
    backupKind: 'daily',
    dateLabel,
    createdAt,
    metrics,
    state: stateObj,
  };
  writeJsonAtomic(targetPath, payload);
  const stat = fs.statSync(targetPath);
  return {
    fileName,
    kind: 'daily',
    dateLabel,
    createdAt,
    sizeBytes: stat.size,
    ...metrics,
  };
}

function createManualBackupSnapshot(storeFilePath, stateObj) {
  const targetState = stateObj && Array.isArray(stateObj.tenants) ? stateObj : readStoreSafe(storeFilePath);
  if (!targetState) return null;
  const { manualDir } = getBackupDirs(storeFilePath);
  const dateLabel = getLocalDateKey();
  const tsKey = getLocalTimestampKey();
  const fileName = `nexbill-backup-${tsKey}.json`;
  const targetPath = path.join(manualDir, fileName);
  const metrics = computeSnapshotMetrics(targetState);
  const createdAt = new Date().toISOString();
  writeJsonAtomic(targetPath, {
    backupKind: 'manual',
    dateLabel,
    createdAt,
    metrics,
    state: targetState,
  });
  const stat = fs.statSync(targetPath);
  return {
    fileName,
    kind: 'manual',
    dateLabel,
    createdAt,
    sizeBytes: stat.size,
    ...metrics,
  };
}

function readDirectoryBackups(dirPath, kind) {
  try {
    if (!fs.existsSync(dirPath)) return [];
    const entries = fs.readdirSync(dirPath).filter((f) => f.endsWith('.json'));
    const metas = [];
    for (const fileName of entries) {
      const fullPath = path.join(dirPath, fileName);
      try {
        const stat = fs.statSync(fullPath);
        const raw = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
        const wrappedState = raw && raw.state && Array.isArray(raw.state.tenants) ? raw.state : raw;
        const metrics = raw?.metrics || computeSnapshotMetrics(wrappedState);
        metas.push({
          fileName,
          kind,
          dateLabel: raw?.dateLabel || fileName.slice(0, 10),
          createdAt: raw?.createdAt || stat.mtime.toISOString(),
          sizeBytes: stat.size,
          billsCount: Number(metrics.billsCount) || 0,
          totalRevenuePaise: Number(metrics.totalRevenuePaise) || 0,
          storesCount: Number(metrics.storesCount) || 0,
          deletionsCount: Number(metrics.deletionsCount) || 0,
        });
      } catch {
        // skip unreadable archive entry
      }
    }
    return metas.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  } catch {
    return [];
  }
}

function listBackupCatalog(storeFilePath) {
  const { dailyDir, manualDir } = getBackupDirs(storeFilePath);
  return {
    dailyDir,
    manualDir,
    daily: readDirectoryBackups(dailyDir, 'daily'),
    manual: readDirectoryBackups(manualDir, 'manual'),
  };
}

function readBackupSnapshot(storeFilePath, kind, fileName) {
  const safeName = path.basename(String(fileName || ''));
  if (!safeName.endsWith('.json')) return null;
  const { dailyDir, manualDir } = getBackupDirs(storeFilePath);
  const baseDir = kind === 'manual' ? manualDir : dailyDir;
  const target = path.join(baseDir, safeName);
  if (!fs.existsSync(target)) return null;
  return fs.readFileSync(target, 'utf8');
}

function writeStoreScopedAtomic(filePath, incomingState, scope = 'retail') {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const diskState = readStoreSafe(filePath);
  const mergedState = mergeScopedState(diskState, incomingState, scope);
  const finalState = migrateStateSecretsNode(mergedState);

  writeJsonAtomic(filePath, finalState, true);
  try {
    ensureDailyBackup(filePath, finalState, false);
  } catch {
    // non-fatal if backup dir fails temporarily
  }
  return finalState;
}

function registerDesktopBackupIpc({ ipcMain, dialog, getWindow, getStoreFilePath }) {
  ipcMain.removeHandler('nexbill:export-backup');
  ipcMain.handle('nexbill:export-backup', async (_event, stateObj) => {
    const targetWin = getWindow();
    const storePath = getStoreFilePath();
    const meta = createManualBackupSnapshot(storePath, stateObj);
    const today = getLocalDateKey();
    const res = await dialog.showSaveDialog(targetWin, {
      title: 'Export NexBill Store Backup',
      defaultPath: `NexBill-Backup-${today}.nexbill.json`,
      filters: [{ name: 'NexBill Backup', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) {
      return { canceled: true, meta };
    }
    fs.writeFileSync(res.filePath, JSON.stringify(stateObj, null, 2), 'utf8');
    return { ok: true, filePath: res.filePath, meta };
  });

  ipcMain.removeHandler('nexbill:import-backup');
  ipcMain.handle('nexbill:import-backup', async () => {
    const targetWin = getWindow();
    const res = await dialog.showOpenDialog(targetWin, {
      title: 'Restore NexBill Store Backup',
      filters: [{ name: 'NexBill Backup', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const raw = JSON.parse(fs.readFileSync(res.filePaths[0], 'utf8'));
    const restoredState = raw && raw.state && Array.isArray(raw.state.tenants) ? raw.state : raw;
    return { ok: true, data: restoredState };
  });

  ipcMain.removeHandler('nexbill:list-backups');
  ipcMain.handle('nexbill:list-backups', async () => {
    const fp = getStoreFilePath();
    const current = readStoreSafe(fp);
    if (current) ensureDailyBackup(fp, current, false);
    return { ok: true, ...listBackupCatalog(fp) };
  });

  ipcMain.removeHandler('nexbill:create-backup');
  ipcMain.handle('nexbill:create-backup', async (_event, kind, stateObj) => {
    const fp = getStoreFilePath();
    const resolvedState =
      stateObj && Array.isArray(stateObj.tenants) ? stateObj : readStoreSafe(fp);
    if (!resolvedState) return { ok: false, error: 'Store data is empty.' };
    const meta =
      kind === 'daily'
        ? ensureDailyBackup(fp, resolvedState, true)
        : createManualBackupSnapshot(fp, resolvedState);
    return { ok: true, meta, catalog: listBackupCatalog(fp) };
  });

  ipcMain.removeHandler('nexbill:download-backup-file');
  ipcMain.handle('nexbill:download-backup-file', async (_event, kind, fileName) => {
    const fp = getStoreFilePath();
    const rawJson = readBackupSnapshot(fp, kind, fileName);
    if (!rawJson) return { ok: false, error: 'Backup file not found.' };
    const targetWin = getWindow();
    const res = await dialog.showSaveDialog(targetWin, {
      title: 'Save Backup Copy',
      defaultPath: path.basename(fileName),
      filters: [{ name: 'NexBill Backup', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    fs.writeFileSync(res.filePath, rawJson, 'utf8');
    return { ok: true, filePath: res.filePath };
  });
}

module.exports = {
  getSharedStoreFilePath,
  readStoreSafe,
  mergeScopedState,
  writeStoreScopedAtomic,
  ensureDailyBackup,
  createManualBackupSnapshot,
  listBackupCatalog,
  readBackupSnapshot,
  registerDesktopBackupIpc,
  hashSecretNode,
  migrateStateSecretsNode,
  sanitizeStateForScope,
};
