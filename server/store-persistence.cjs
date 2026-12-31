const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SECRET_PREFIX_SCRYPT = 'nbsec$scrypt$';
const SECRET_PREFIX_V1 = 'nbsec$v1$';
const SECRET_PREFIX_V2 = 'nbsec$v2$';
const PBKDF2_V1_ITERATIONS = 2048;
const SCRYPT_OPTS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const PLACEHOLDER_SECRETS = new Set([
  '__REDACTED__',
  '__ENCRYPTED__',
  '__SERVER_VERIFIED__',
]);

function isPlaceholderSecret(val) {
  return typeof val === 'string' && PLACEHOLDER_SECRETS.has(val);
}

function isHashedSecretNode(val) {
  return (
    typeof val === 'string' &&
    (val.startsWith(SECRET_PREFIX_SCRYPT) ||
      val.startsWith(SECRET_PREFIX_V2) ||
      val.startsWith(SECRET_PREFIX_V1))
  );
}

function isStrongSecretNode(val) {
  return typeof val === 'string' && val.startsWith(SECRET_PREFIX_SCRYPT);
}

function hashSecretNode(plainText) {
  if (!plainText || typeof plainText !== 'string' || isPlaceholderSecret(plainText)) return '';
  if (isHashedSecretNode(plainText)) return plainText;
  const salt = crypto.randomBytes(16);
  const dk = crypto.scryptSync(plainText, salt, 32, SCRYPT_OPTS);
  return `${SECRET_PREFIX_SCRYPT}${salt.toString('hex')}$${dk.toString('hex')}`;
}

function safeEqualHexOrUtf8(aBuf, bBuf) {
  if (!aBuf || !bBuf || aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function verifySecretNode(plainInput, storedSecret) {
  if (!storedSecret || typeof plainInput !== 'string' || isPlaceholderSecret(storedSecret)) {
    return false;
  }
  try {
    if (storedSecret.startsWith(SECRET_PREFIX_SCRYPT)) {
      const rest = storedSecret.slice(SECRET_PREFIX_SCRYPT.length);
      const parts = rest.split('$');
      if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
      const salt = Buffer.from(parts[0], 'hex');
      const expected = Buffer.from(parts[1], 'hex');
      const derived = crypto.scryptSync(plainInput, salt, 32, SCRYPT_OPTS);
      return safeEqualHexOrUtf8(derived, expected);
    }
    if (storedSecret.startsWith(SECRET_PREFIX_V2)) {
      const parts = storedSecret.slice(SECRET_PREFIX_V2.length).split('$');
      if (parts.length !== 3 || !parts[1] || !parts[2]) return false;
      const iters = Math.max(1000, Number.parseInt(parts[0], 10) || 10000);
      const salt = Buffer.from(parts[1], 'hex');
      const expected = Buffer.from(parts[2], 'hex');
      const derived = crypto.pbkdf2Sync(plainInput, salt, iters, 32, 'sha256');
      return safeEqualHexOrUtf8(derived, expected);
    }
    if (storedSecret.startsWith(SECRET_PREFIX_V1)) {
      const parts = storedSecret.slice(SECRET_PREFIX_V1.length).split('$');
      if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
      const salt = Buffer.from(parts[0], 'hex');
      const expected = Buffer.from(parts[1], 'hex');
      const derived = crypto.pbkdf2Sync(plainInput, salt, PBKDF2_V1_ITERATIONS, 32, 'sha256');
      return safeEqualHexOrUtf8(derived, expected);
    }
    const a = Buffer.from(plainInput, 'utf8');
    const b = Buffer.from(String(storedSecret), 'utf8');
    return safeEqualHexOrUtf8(a, b);
  } catch {
    return false;
  }
}

function migrateStateSecretsNode(stateObj) {
  if (!stateObj || typeof stateObj !== 'object') return stateObj;
  const nextAdmin = stateObj.platformAdmin
    ? {
        ...stateObj.platformAdmin,
        password:
          isHashedSecretNode(stateObj.platformAdmin.password) ||
          isPlaceholderSecret(stateObj.platformAdmin.password)
            ? stateObj.platformAdmin.password
            : hashSecretNode(stateObj.platformAdmin.password || ''),
      }
    : undefined;

  const nextTenants = Array.isArray(stateObj.tenants)
    ? stateObj.tenants.map((t) => ({
        ...t,
        managerApprovalPin:
          isHashedSecretNode(t.managerApprovalPin) || isPlaceholderSecret(t.managerApprovalPin)
            ? t.managerApprovalPin
            : hashSecretNode(t.managerApprovalPin || '0000'),
      }))
    : [];

  const nextEmployees = Array.isArray(stateObj.employees)
    ? stateObj.employees.map((e) => {
        const cleaned = { ...e };
        delete cleaned.hasPassword;
        delete cleaned.hasShiftPin;
        return {
          ...cleaned,
          password:
            e.password && !isPlaceholderSecret(e.password)
              ? isHashedSecretNode(e.password)
                ? e.password
                : hashSecretNode(e.password)
              : undefined,
          shiftPin:
            e.shiftPin && !isPlaceholderSecret(e.shiftPin)
              ? isHashedSecretNode(e.shiftPin)
                ? e.shiftPin
                : hashSecretNode(e.shiftPin)
              : undefined,
        };
      })
    : [];

  return {
    ...stateObj,
    platformAdmin: nextAdmin,
    tenants: nextTenants,
    employees: nextEmployees,
  };
}

function sanitizeEmployees(employees) {
  return (Array.isArray(employees) ? employees : []).map((e) => ({
    ...e,
    password: undefined,
    shiftPin: undefined,
    hasPassword: Boolean(e.password && !isPlaceholderSecret(e.password)),
    hasShiftPin: Boolean(e.shiftPin && !isPlaceholderSecret(e.shiftPin)),
  }));
}

function sanitizeStateForScope(stateObj, scope = 'retail', tenantId = null, sessionMeta = null) {
  if (!stateObj || typeof stateObj !== 'object') return stateObj;
  if (scope === 'admin') {
    return {
      ...stateObj,
      platformAdmin: stateObj.platformAdmin
        ? {
            name: stateObj.platformAdmin.name,
            email: stateObj.platformAdmin.email,
            password: '__ENCRYPTED__',
            passwordUpdatedAt: stateObj.platformAdmin.passwordUpdatedAt,
            createdAt: stateObj.platformAdmin.createdAt,
          }
        : undefined,
      tenants: (stateObj.tenants || []).map((t) => ({
        ...t,
        managerApprovalPin: '__ENCRYPTED__',
      })),
      employees: sanitizeEmployees(stateObj.employees),
      // Keep admin dashboard strictly isolated from confidential store financial & stock data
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
      darkStoreChannels: [],
      darkStoreOrders: [],
    };
  }

  return sanitizeStateForTenant(stateObj, tenantId, sessionMeta);
}

function sanitizeStateForTenant(stateObj, tenantId, sessionMeta = null) {
  if (!stateObj || typeof stateObj !== 'object') return stateObj;
  const resolvedTenantId =
    tenantId ||
    stateObj.activeTenantId ||
    (Array.isArray(stateObj.tenants) && stateObj.tenants[0]?.id) ||
    '';

  const tenantFilter = (arr) =>
    (Array.isArray(arr) ? arr : []).filter((item) => item && item.tenantId === resolvedTenantId);

  const scopedTenants = (stateObj.tenants || [])
    .filter((t) => t && t.id === resolvedTenantId)
    .map((t) => ({
      ...t,
      managerApprovalPin: '__SERVER_VERIFIED__',
    }));

  const scopedBranches = tenantFilter(stateObj.branches);
  const scopedBranchIds = new Set(scopedBranches.map((b) => b.id));
  const scopedSeq = {};
  if (stateObj.sequenceCounters && typeof stateObj.sequenceCounters === 'object') {
    for (const [k, v] of Object.entries(stateObj.sequenceCounters)) {
      if (scopedBranchIds.has(k)) scopedSeq[k] = v;
    }
  }

  const desiredBranchId = sessionMeta?.branchId || stateObj.activeBranchId;
  const validBranch = scopedBranches.find((b) => b.id === desiredBranchId) || scopedBranches[0];
  const scopedEmployees = sanitizeEmployees(tenantFilter(stateObj.employees));
  const desiredEmpId = sessionMeta?.employeeId || stateObj.activeEmployeeId;
  const validEmp = scopedEmployees.find((e) => e.id === desiredEmpId) || scopedEmployees[0];

  return {
    ...stateObj,
    platformAdmin: null,
    activeTenantId: resolvedTenantId,
    activeBranchId: validBranch?.id || '',
    activeCounterId: sessionMeta?.counterId || stateObj.activeCounterId || 'CTR-01',
    activeEmployeeId: validEmp?.id || '',
    activeRole: sessionMeta?.role || validEmp?.role || stateObj.activeRole || 'CASHIER',
    tenants: scopedTenants,
    branches: scopedBranches,
    employees: scopedEmployees,
    products: tenantFilter(stateObj.products),
    suppliers: tenantFilter(stateObj.suppliers),
    purchaseOrders: tenantFilter(stateObj.purchaseOrders),
    invoices: tenantFilter(stateObj.invoices),
    returns: tenantFilter(stateObj.returns),
    refundApplications: tenantFilter(stateObj.refundApplications),
    damagedReports: tenantFilter(stateObj.damagedReports),
    stockLedger: tenantFilter(stateObj.stockLedger),
    approvalRequests: tenantFilter(stateObj.approvalRequests),
    riskAlerts: tenantFilter(stateObj.riskAlerts),
    auditEvents: tenantFilter(stateObj.auditEvents),
    syncOutbox: tenantFilter(stateObj.syncOutbox),
    darkStoreChannels: tenantFilter(stateObj.darkStoreChannels),
    darkStoreOrders: tenantFilter(stateObj.darkStoreOrders),
    sequenceCounters: scopedSeq,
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

function getWalFilePath(filePath) {
  return filePath.replace(/\.json$/i, '.wal.ndjson');
}

function writeJsonAtomic(targetPath, dataObj, withRecoveryBackup = false) {
  const dir = path.dirname(targetPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const jsonText = JSON.stringify(dataObj);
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

async function writeJsonAtomicAsync(targetPath, dataObj, withRecoveryBackup = false) {
  const dir = path.dirname(targetPath);
  await fs.promises.mkdir(dir, { recursive: true });
  const jsonText = JSON.stringify(dataObj);
  const checksum = crypto.createHash('sha256').update(jsonText, 'utf8').digest('hex');

  if (withRecoveryBackup) {
    try {
      const existingRaw = await fs.promises.readFile(targetPath, 'utf8');
      const existingParsed = JSON.parse(existingRaw);
      if (existingParsed && Array.isArray(existingParsed.tenants)) {
        const bakPath = targetPath.replace(/\.json$/i, '.bak.json');
        await fs.promises.writeFile(bakPath, existingRaw, 'utf8');
      }
    } catch {
      // Preserve last valid .bak.json if primary missing or invalid
    }
  }

  const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}`;
  const handle = await fs.promises.open(tmpPath, 'w');
  try {
    await handle.writeFile(jsonText, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await fs.promises.rename(tmpPath, targetPath);
  } catch {
    await fs.promises.copyFile(tmpPath, targetPath);
    await fs.promises.unlink(tmpPath).catch(() => {});
  }

  if (withRecoveryBackup) {
    const shaPath = targetPath.replace(/\.json$/i, '.sha256');
    await fs.promises.writeFile(shaPath, checksum, 'utf8').catch(() => {});
  }
}

let walSequence = 0;

async function appendWalRecordAsync(storeFilePath, incomingState, scope = 'retail', authorizedTenantId = null) {
  const walPath = getWalFilePath(storeFilePath);
  await fs.promises.mkdir(path.dirname(walPath), { recursive: true });
  const entryCore = {
    seq: ++walSequence,
    ts: Date.now(),
    scope,
    tenantId: authorizedTenantId || null,
    state: incomingState,
  };
  const bodyJson = JSON.stringify(entryCore);
  const sha256 = crypto.createHash('sha256').update(bodyJson, 'utf8').digest('hex');
  const line = `${JSON.stringify({ ...entryCore, sha256 })}\n`;
  await fs.promises.appendFile(walPath, line, 'utf8');
}

async function clearWalFileAsync(storeFilePath) {
  const walPath = getWalFilePath(storeFilePath);
  try {
    await fs.promises.unlink(walPath);
  } catch {
    // ignore ENOENT
  }
}

function replayWalRecords(storeFilePath, baseState) {
  const walPath = getWalFilePath(storeFilePath);
  if (!fs.existsSync(walPath)) return { state: baseState, replayed: 0 };
  let current = baseState;
  let replayed = 0;
  try {
    const raw = fs.readFileSync(walPath, 'utf8');
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed);
        if (!parsed || typeof parsed.sha256 !== 'string' || !parsed.state) continue;
        const { sha256, ...rest } = parsed;
        const expected = crypto.createHash('sha256').update(JSON.stringify(rest), 'utf8').digest('hex');
        if (sha256 !== expected) continue; // Ignore torn/incomplete crash tail lines cleanly
        current = mergeScopedState(current, rest.state, rest.scope || 'retail', rest.tenantId || null);
        current = migrateStateSecretsNode(current);
        replayed += 1;
      } catch {
        // Ignore truncated last WAL line on crash recovery
      }
    }
    if (replayed > 0 && current) {
      writeJsonAtomic(storeFilePath, current, true);
    }
    try {
      fs.unlinkSync(walPath);
    } catch {
      // ignore cleanup
    }
  } catch {
    // ignore unreadable WAL
  }
  return { state: current, replayed };
}

function tryParseValidStoreFile(candidatePath, verifySidecarSha = false) {
  try {
    if (!fs.existsSync(candidatePath)) return null;
    const raw = fs.readFileSync(candidatePath, 'utf8');
    if (verifySidecarSha) {
      const shaPath = candidatePath.replace(/\.json$/i, '.sha256');
      if (fs.existsSync(shaPath)) {
        const expectedSha = fs.readFileSync(shaPath, 'utf8').trim().toLowerCase();
        const actualSha = crypto.createHash('sha256').update(raw, 'utf8').digest('hex').toLowerCase();
        if (expectedSha && /^[a-f0-9]{64}$/.test(expectedSha) && actualSha !== expectedSha) {
          return null; // Integrity mismatch -> trigger .bak.json recovery
        }
      }
    }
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
  let recovered = tryParseValidStoreFile(filePath, true);

  if (!recovered) {
    // Crash-recovery fallback 1: rolling .bak.json
    const bakPath = filePath.replace(/\.json$/i, '.bak.json');
    const fromBak = tryParseValidStoreFile(bakPath, false);
    if (fromBak) {
      console.warn('[store-persistence] Primary store unreadable or checksum failed; recovered from .bak.json');
      try {
        writeJsonAtomic(filePath, fromBak, false);
      } catch {
        // ignore restore write failure
      }
      recovered = fromBak;
    }
  }

  if (!recovered) {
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
          const fromDaily = tryParseValidStoreFile(path.join(dailyDir, f), false);
          if (fromDaily) {
            console.warn(`[store-persistence] Recovered store from daily backup ${f}`);
            try {
              writeJsonAtomic(filePath, fromDaily, false);
            } catch {
              // ignore restore write failure
            }
            recovered = fromDaily;
            break;
          }
        }
      }
    } catch {
      // ignore recovery scan error
    }
  }

  // Crash-recovery step 3: replay any un-checkpointed WAL entries
  const walOut = replayWalRecords(filePath, recovered);
  if (walOut.replayed > 0) {
    console.info(`[store-persistence] Replayed ${walOut.replayed} WAL transaction(s) cleanly after restart`);
    recovered = walOut.state;
  }

  return recovered;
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

function mergeTenantPartition(
  diskArr,
  incomingArr,
  authorizedTenantId,
  opts = {},
) {
  const {
    allowDeletes = false,
    deletedProductKeys = null,
    allowDirectTenantSync = false,
  } = opts;
  const disk = Array.isArray(diskArr) ? diskArr : [];
  const inc = Array.isArray(incomingArr) ? incomingArr : [];

  // System/cloud-wide retail write (no specific tenant lock): NEVER wipe all tenants with partial arrays
  if (!authorizedTenantId) {
    return mergeArrayByKey(inc, disk, 'id');
  }

  const untouchedOtherTenants = disk.filter((item) => item && item.tenantId !== authorizedTenantId);
  const diskForTenant = disk.filter((item) => item && item.tenantId === authorizedTenantId);
  const authorizedIncoming = inc.filter((item) => item && item.tenantId === authorizedTenantId);

  if (allowDirectTenantSync) {
    return [...authorizedIncoming, ...untouchedOtherTenants];
  }

  if (!allowDeletes) {
    const mergedTenant = mergeArrayByKey(authorizedIncoming, diskForTenant, 'id');
    return [...mergedTenant, ...untouchedOtherTenants];
  }

  // Catalog deletion guard: allow explicit deletions (e.g., PRODUCT_DELETED audit)
  // while preventing stale/empty client snapshots from wiping products across branches or tabs.
  const incomingIds = new Set(authorizedIncoming.map((item) => item?.id).filter(Boolean));
  const preservedMissing = diskForTenant.filter((item) => {
    if (!item || !item.id || incomingIds.has(item.id)) return false;
    if (deletedProductKeys && deletedProductKeys.size > 0) {
      const refCandidates = [item.id, item.barcode, item.sku].filter(Boolean);
      if (refCandidates.some((ref) => deletedProductKeys.has(String(ref)))) {
        return false; // Explicitly deleted via deleteProduct()
      }
    }
    return true;
  });

  return [...authorizedIncoming, ...preservedMissing, ...untouchedOtherTenants];
}

function mergeScopedState(diskState, incomingState, scope, authorizedTenantId = null) {
  if (!diskState || !Array.isArray(diskState.tenants) || !Array.isArray(diskState.products)) {
    return incomingState;
  }

  const filterInc = (arr) =>
    authorizedTenantId
      ? (Array.isArray(arr) ? arr : []).filter((item) => item && item.tenantId === authorizedTenantId)
      : Array.isArray(arr)
        ? arr
        : [];

  const mergedAuditEvents = mergeArrayByKey(
    scope === 'retail' ? filterInc(incomingState.auditEvents) : diskState.auditEvents,
    diskState.auditEvents,
    'id',
  );
  const mergedRiskAlerts = mergeArrayByKey(
    scope === 'retail' ? filterInc(incomingState.riskAlerts) : diskState.riskAlerts,
    diskState.riskAlerts,
    'id',
    true,
  );
  const mergedDamaged = mergeArrayByKey(
    scope === 'retail' ? filterInc(incomingState.damagedReports) : diskState.damagedReports,
    diskState.damagedReports,
    'id',
  );
  const mergedInvoices = mergeArrayByKey(
    scope === 'retail' ? filterInc(incomingState.invoices) : diskState.invoices,
    diskState.invoices,
    'id',
  );
  const mergedReturns = mergeArrayByKey(
    scope === 'retail' ? filterInc(incomingState.returns) : diskState.returns,
    diskState.returns,
    'id',
  );
  const mergedRefundApps = mergeArrayByKey(
    scope === 'retail' ? filterInc(incomingState.refundApplications) : diskState.refundApplications,
    diskState.refundApplications,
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

    const diskAdmin = diskState.platformAdmin;
    const incAdmin = incomingState.platformAdmin;
    const diskAdminTs = Number(diskAdmin?.passwordUpdatedAt || 0);
    const incAdminTs = Number(incAdmin?.passwordUpdatedAt || 0);
    const keepDiskAdminSecret =
      Boolean(diskAdmin?.password && !isPlaceholderSecret(diskAdmin.password)) &&
      (!incAdmin?.password ||
        isPlaceholderSecret(incAdmin.password) ||
        diskAdminTs > incAdminTs);

    const mergedAdmin = incAdmin
      ? {
          ...incAdmin,
          password: keepDiskAdminSecret ? diskAdmin.password : incAdmin.password,
          passwordUpdatedAt: keepDiskAdminSecret
            ? diskAdmin?.passwordUpdatedAt
            : incAdmin.passwordUpdatedAt ?? diskAdmin?.passwordUpdatedAt,
        }
      : diskAdmin;

    const diskTenantMap = new Map((diskState.tenants || []).map((t) => [t.id, t]));
    const mergedTenants = (Array.isArray(incomingState.tenants)
      ? incomingState.tenants
      : diskState.tenants
    ).map((t) => {
      const prevT = diskTenantMap.get(t.id);
      const pin =
        !t.managerApprovalPin || isPlaceholderSecret(t.managerApprovalPin)
          ? prevT?.managerApprovalPin || hashSecretNode('0000')
          : t.managerApprovalPin;
      return { ...t, managerApprovalPin: pin };
    });

    const diskEmpMap = new Map((diskState.employees || []).map((e) => [e.id, e]));
    const mergedEmployees = (Array.isArray(incomingState.employees)
      ? incomingState.employees
      : diskState.employees
    ).map((e) => {
      const prevE = diskEmpMap.get(e.id);
      const cleaned = { ...e };
      delete cleaned.hasPassword;
      delete cleaned.hasShiftPin;

      const prevCredTs = Number(prevE?.credentialsUpdatedAt || 0);
      const incCredTs = Number(e?.credentialsUpdatedAt || 0);

      // Protect newer password/PIN on disk if a stale client snapshot arrives
      if (prevE && prevCredTs > incCredTs) {
        return {
          ...cleaned,
          email: prevE.email,
          role: prevE.role,
          password: prevE.password,
          shiftPin: prevE.shiftPin,
          credentialsUpdatedAt: prevE.credentialsUpdatedAt,
        };
      }

      const hasFreshPassword = Boolean(e.password && !isPlaceholderSecret(e.password));
      const hasFreshPin = Boolean(e.shiftPin && !isPlaceholderSecret(e.shiftPin));
      const password = !e.email
        ? undefined
        : hasFreshPassword
          ? e.password
          : prevE?.password;
      const shiftPin = hasFreshPin ? e.shiftPin : prevE?.shiftPin;
      const credentialsUpdatedAt =
        hasFreshPassword || hasFreshPin
          ? Math.max(incCredTs, prevCredTs, Date.now())
          : incCredTs || prevCredTs || undefined;

      return {
        ...cleaned,
        password,
        shiftPin,
        credentialsUpdatedAt,
      };
    });

    return {
      ...diskState,
      platformAdmin: mergedAdmin,
      tenants: mergedTenants,
      branches: Array.isArray(incomingState.branches) ? incomingState.branches : diskState.branches,
      employees: mergedEmployees,
      invoices: mergedInvoices,
      returns: mergedReturns,
      refundApplications: mergedRefundApps,
      riskAlerts: mergedRiskAlerts,
      auditEvents: mergedAuditEvents,
      damagedReports: mergedDamaged,
      sequenceCounters: mergedSeq,
    };
  }

  // scope === 'retail': enforce strict tenant partition when authorizedTenantId is bound to a session;
  // when authorizedTenantId is null (multi-tenant cloud/recovery sync), merge all tenants safely by id.
  const hasDiskDirectory = Array.isArray(diskState.tenants) && diskState.tenants.length > 0;
  const targetTenantId = authorizedTenantId || null;
  const tenantBranchIds = new Set(
    targetTenantId
      ? (diskState.branches || []).filter((b) => b.tenantId === targetTenantId).map((b) => b.id)
      : (diskState.branches || []).map((b) => b.id),
  );
  const nextSeq = { ...(diskState.sequenceCounters || {}) };
  if (incomingState.sequenceCounters && typeof incomingState.sequenceCounters === 'object') {
    for (const [bId, val] of Object.entries(incomingState.sequenceCounters)) {
      if ((!targetTenantId || tenantBranchIds.has(bId)) && typeof val === 'number') {
        nextSeq[bId] = val;
      }
    }
  }

  // Collect any newly added PRODUCT_DELETED audit refs for this save so explicit deleteProduct() calls work
  // while stale/empty client snapshots cannot wipe existing products on disk.
  const existingAuditIds = new Set((diskState.auditEvents || []).map((a) => a?.id).filter(Boolean));
  const deletedProductKeys = new Set();
  for (const ev of Array.isArray(incomingState.auditEvents) ? incomingState.auditEvents : []) {
    if (
      ev &&
      !existingAuditIds.has(ev.id) &&
      ev.action === 'PRODUCT_DELETED' &&
      (!targetTenantId || ev.tenantId === targetTenantId)
    ) {
      if (ev.entityRef) deletedProductKeys.add(String(ev.entityRef));
    }
  }

  return {
    ...diskState,
    networkMode: incomingState.networkMode || diskState.networkMode,
    activeTenantId: targetTenantId || incomingState.activeTenantId || diskState.activeTenantId,
    activeBranchId: incomingState.activeBranchId || diskState.activeBranchId,
    activeCounterId: incomingState.activeCounterId || diskState.activeCounterId,
    activeEmployeeId: incomingState.activeEmployeeId || diskState.activeEmployeeId,
    activeRole: incomingState.activeRole || diskState.activeRole,
    platformAdmin: diskState.platformAdmin,
    tenants: hasDiskDirectory ? diskState.tenants : incomingState.tenants,
    branches: hasDiskDirectory ? diskState.branches : incomingState.branches,
    employees: hasDiskDirectory ? diskState.employees : incomingState.employees,
    products: mergeTenantPartition(diskState.products, incomingState.products, targetTenantId, {
      allowDeletes: true,
      deletedProductKeys,
    }),
    suppliers: mergeTenantPartition(diskState.suppliers, incomingState.suppliers, targetTenantId),
    purchaseOrders: mergeTenantPartition(
      diskState.purchaseOrders,
      incomingState.purchaseOrders,
      targetTenantId,
    ),
    stockLedger: mergeTenantPartition(
      diskState.stockLedger,
      incomingState.stockLedger,
      targetTenantId,
    ),
    approvalRequests: mergeTenantPartition(
      diskState.approvalRequests,
      incomingState.approvalRequests,
      targetTenantId,
    ),
    syncOutbox: mergeTenantPartition(
      diskState.syncOutbox,
      incomingState.syncOutbox,
      targetTenantId,
    ),
    darkStoreChannels: mergeTenantPartition(
      diskState.darkStoreChannels,
      incomingState.darkStoreChannels,
      targetTenantId,
      {
        allowDirectTenantSync:
          Boolean(targetTenantId) &&
          Array.isArray(incomingState.tenants) &&
          incomingState.tenants.length > 0,
      },
    ),
    darkStoreOrders: mergeTenantPartition(
      diskState.darkStoreOrders,
      incomingState.darkStoreOrders,
      targetTenantId,
    ),
    invoices: mergedInvoices,
    returns: mergedReturns,
    refundApplications: mergedRefundApps,
    riskAlerts: mergedRiskAlerts,
    auditEvents: mergedAuditEvents,
    damagedReports: mergedDamaged,
    sequenceCounters: nextSeq,
  };
}

function computeSnapshotMetrics(stateObj, tenantId = null) {
  const filterByTenant = (arr) => {
    const list = Array.isArray(arr) ? arr : [];
    return tenantId ? list.filter((item) => item && item.tenantId === tenantId) : list;
  };
  const invoices = filterByTenant(stateObj?.invoices);
  const riskAlerts = filterByTenant(stateObj?.riskAlerts);
  const auditEvents = filterByTenant(stateObj?.auditEvents);
  const totalRevenuePaise = invoices.reduce((sum, inv) => sum + (Number(inv?.grandTotalPaise) || 0), 0);
  const deletionsCount =
    riskAlerts.filter((a) => a?.category === 'DELETION_REPORTED').length +
    auditEvents.filter((a) => String(a?.action || '').includes('DELETED')).length;

  return {
    billsCount: invoices.length,
    totalRevenuePaise,
    storesCount: tenantId ? 1 : Array.isArray(stateObj?.tenants) ? stateObj.tenants.length : 0,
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

function readDirectoryBackups(dirPath, kind, tenantId = null) {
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
        const metrics = tenantId
          ? computeSnapshotMetrics(wrappedState, tenantId)
          : raw?.metrics || computeSnapshotMetrics(wrappedState);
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

function listBackupCatalog(storeFilePath, tenantId = null) {
  const { dailyDir, manualDir } = getBackupDirs(storeFilePath);
  return {
    dailyDir,
    manualDir,
    daily: readDirectoryBackups(dailyDir, 'daily', tenantId),
    manual: readDirectoryBackups(manualDir, 'manual', tenantId),
  };
}

function readBackupSnapshot(storeFilePath, kind, fileName, tenantId = null) {
  const safeName = path.basename(String(fileName || ''));
  if (!safeName.endsWith('.json')) return null;
  const { dailyDir, manualDir } = getBackupDirs(storeFilePath);
  const baseDir = kind === 'manual' ? manualDir : dailyDir;
  const target = path.join(baseDir, safeName);
  if (!fs.existsSync(target)) return null;
  const rawText = fs.readFileSync(target, 'utf8');
  if (!tenantId) return rawText;
  try {
    const parsed = JSON.parse(rawText);
    const wrappedState = parsed?.state && Array.isArray(parsed.state.tenants) ? parsed.state : parsed;
    const sanitizedState = sanitizeStateForTenant(wrappedState, tenantId);
    const metrics = computeSnapshotMetrics(wrappedState, tenantId);
    return JSON.stringify(
      {
        backupKind: parsed?.backupKind || kind,
        dateLabel: parsed?.dateLabel || safeName.slice(0, 10),
        createdAt: parsed?.createdAt || new Date().toISOString(),
        metrics,
        state: sanitizedState,
      },
      null,
      2,
    );
  } catch {
    return null;
  }
}

function writeStoreScopedAtomic(filePath, incomingState, scope = 'retail', authorizedTenantId = null) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const diskState = readStoreSafe(filePath);
  const mergedState = mergeScopedState(diskState, incomingState, scope, authorizedTenantId);
  const finalState = migrateStateSecretsNode(mergedState);

  writeJsonAtomic(filePath, finalState, true);
  try {
    ensureDailyBackup(filePath, finalState, false);
  } catch {
    // non-fatal if backup dir fails temporarily
  }
  return finalState;
}

function registerDesktopBackupIpc({
  ipcMain,
  dialog,
  getWindow,
  getStoreFilePath,
  authorizeRetailToken,
}) {
  const resolveSession = (token) => {
    if (typeof authorizeRetailToken !== 'function') return { ok: true, session: { tenantId: null } };
    return authorizeRetailToken(token);
  };

  ipcMain.removeHandler('nexbill:export-backup');
  ipcMain.handle('nexbill:export-backup', async (_event, stateObj, token) => {
    const auth = resolveSession(token);
    if (!auth.ok) return { ok: false, error: auth.error || 'Authentication required.' };
    const tenantId = auth.session?.tenantId || null;
    const targetWin = getWindow();
    const storePath = getStoreFilePath();
    const diskState = readStoreSafe(storePath);
    const sourceState = diskState || stateObj;
    const meta = createManualBackupSnapshot(storePath, sourceState);
    const exportPayload = tenantId
      ? sanitizeStateForTenant(sourceState, tenantId)
      : sanitizeStateForScope(sourceState, 'retail');
    const today = getLocalDateKey();
    const res = await dialog.showSaveDialog(targetWin, {
      title: 'Export NexBill Store Backup',
      defaultPath: `NexBill-Backup-${today}.nexbill.json`,
      filters: [{ name: 'NexBill Backup', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) {
      return { canceled: true, meta };
    }
    fs.writeFileSync(res.filePath, JSON.stringify(exportPayload, null, 2), 'utf8');
    return { ok: true, filePath: res.filePath, meta };
  });

  ipcMain.removeHandler('nexbill:import-backup');
  ipcMain.handle('nexbill:import-backup', async (_event, token) => {
    const auth = resolveSession(token);
    if (!auth.ok) return { ok: false, error: auth.error || 'Authentication required.' };
    const tenantId = auth.session?.tenantId || null;
    const targetWin = getWindow();
    const res = await dialog.showOpenDialog(targetWin, {
      title: 'Restore NexBill Store Backup',
      filters: [{ name: 'NexBill Backup', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const raw = JSON.parse(fs.readFileSync(res.filePaths[0], 'utf8'));
    const restoredState = raw && raw.state && Array.isArray(raw.state.tenants) ? raw.state : raw;
    const scopedState = tenantId
      ? sanitizeStateForTenant(restoredState, tenantId)
      : restoredState;
    return { ok: true, data: scopedState };
  });

  ipcMain.removeHandler('nexbill:list-backups');
  ipcMain.handle('nexbill:list-backups', async (_event, token) => {
    const auth = resolveSession(token);
    if (!auth.ok) return { ok: false, error: auth.error || 'Authentication required.' };
    const tenantId = auth.session?.tenantId || null;
    const fp = getStoreFilePath();
    const current = readStoreSafe(fp);
    if (current) ensureDailyBackup(fp, current, false);
    return { ok: true, ...listBackupCatalog(fp, tenantId) };
  });

  ipcMain.removeHandler('nexbill:create-backup');
  ipcMain.handle('nexbill:create-backup', async (_event, kind, stateObj, token) => {
    const auth = resolveSession(token);
    if (!auth.ok) return { ok: false, error: auth.error || 'Authentication required.' };
    const tenantId = auth.session?.tenantId || null;
    const fp = getStoreFilePath();
    const diskState = readStoreSafe(fp);
    const resolvedState =
      diskState || (stateObj && Array.isArray(stateObj.tenants) ? stateObj : null);
    if (!resolvedState) return { ok: false, error: 'Store data is empty.' };
    const meta =
      kind === 'daily'
        ? ensureDailyBackup(fp, resolvedState, true)
        : createManualBackupSnapshot(fp, resolvedState);
    return { ok: true, meta, catalog: listBackupCatalog(fp, tenantId) };
  });

  ipcMain.removeHandler('nexbill:download-backup-file');
  ipcMain.handle('nexbill:download-backup-file', async (_event, kind, fileName, token) => {
    const auth = resolveSession(token);
    if (!auth.ok) return { ok: false, error: auth.error || 'Authentication required.' };
    const tenantId = auth.session?.tenantId || null;
    const fp = getStoreFilePath();
    const rawJson = readBackupSnapshot(fp, kind, fileName, tenantId);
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

function appendChannelSyncLogNode(channel, entry) {
  const existingLogs = Array.isArray(channel?.syncLogs) ? channel.syncLogs : [];
  const nextEntry = {
    id: `slog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    direction: entry.direction === 'OUTBOUND' ? 'OUTBOUND' : 'INBOUND',
    event: String(entry.event || 'SYNC'),
    target: String(entry.target || channel?.interfaceName || channel?.displayName || 'External Interface'),
    ok: entry.ok !== false,
    detail: String(entry.detail || ''),
    at: entry.at || new Date().toISOString(),
  };
  return [nextEntry, ...existingLogs].slice(0, 15);
}

function buildChannelCatalogPayloadNode(diskState, channel) {
  if (!diskState || !channel) return null;
  const branch = (diskState.branches || []).find((b) => b.id === channel.branchId);
  const branchProducts = (diskState.products || []).filter(
    (p) => p && p.tenantId === channel.tenantId && p.branchId === channel.branchId,
  );
  const interfaceName = channel.interfaceName || channel.displayName || 'External Interface';
  return {
    ok: true,
    interfaceName,
    storeCode: channel.storeCode,
    tenantId: channel.tenantId,
    branchId: channel.branchId,
    branchName: branch?.name || 'Warehouse',
    updatedAt: new Date().toISOString(),
    itemsCount: branchProducts.length,
    items: branchProducts.map((p) => ({
      productId: p.id,
      sku: p.sku,
      barcode: p.barcode,
      name: p.name,
      category: p.category,
      unit: p.unit,
      gstRatePct: p.gstRatePct,
      mrpRupees: Number((Number(p.mrpPaise || p.sellingPricePaise || 0) / 100).toFixed(2)),
      priceRupees: Number((Number(p.sellingPricePaise || 0) / 100).toFixed(2)),
      stockQty: Number(p.stockQty || 0),
      inStock: Number(p.stockQty || 0) > 0,
      imageUrl: p.imageUrl || null,
    })),
  };
}

function ingestExternalDarkStoreOrderNode(diskState, channel, payload) {
  if (!diskState || !channel || !payload) {
    return { ok: false, error: 'Channel and payload are required.' };
  }
  const branchProducts = (diskState.products || []).filter(
    (p) => p && p.tenantId === channel.tenantId && p.branchId === channel.branchId,
  );
  const existingOrders = Array.isArray(diskState.darkStoreOrders) ? diskState.darkStoreOrders : [];
  const interfaceLabel = channel.interfaceName || channel.displayName || 'Connected Interface';
  const rawExtId = String(payload.externalOrderId || payload.orderId || '').trim();
  const externalOrderId =
    rawExtId ||
    `EXT-${Date.now().toString(36).toUpperCase().slice(-6)}`;

  const existingDup = existingOrders.find(
    (o) =>
      o &&
      o.tenantId === channel.tenantId &&
      o.branchId === channel.branchId &&
      o.externalOrderId === externalOrderId,
  );
  if (existingDup) {
    return { ok: true, duplicate: true, order: existingDup, state: diskState };
  }

  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  if (rawItems.length === 0) {
    return { ok: false, error: 'Partner order payload contains no items.' };
  }

  const normalizeName = (str) =>
    String(str || '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');

  const items = rawItems
    .map((raw) => {
      const qty = Math.max(1, Math.trunc(Number(raw?.qty || raw?.quantity || 1)));
      const barcode = String(raw?.barcode || '').trim();
      const sku = String(raw?.sku || '').trim();
      const norm = normalizeName(raw?.name || raw?.title || '');

      const matchedProd =
        (raw?.productId && branchProducts.find((p) => p.id === raw.productId)) ||
        (barcode && branchProducts.find((p) => String(p.barcode || '').trim() === barcode)) ||
        (sku &&
          branchProducts.find(
            (p) => String(p.sku || '').trim().toLowerCase() === sku.toLowerCase(),
          )) ||
        (norm &&
          (branchProducts.find((p) => normalizeName(p.name) === norm) ||
            (norm.length >= 4 &&
              branchProducts.find(
                (p) =>
                  normalizeName(p.name).includes(norm) || norm.includes(normalizeName(p.name)),
              )))) ||
        null;

      if (matchedProd) {
        const incomingTitle = String(raw?.name || raw?.title || '').trim();
        return {
          productId: matchedProd.id,
          sku: matchedProd.sku,
          barcode: matchedProd.barcode,
          name: matchedProd.name,
          externalName: incomingTitle && incomingTitle !== matchedProd.name ? incomingTitle : undefined,
          gstRatePct: matchedProd.gstRatePct || 5,
          unitPricePaise: matchedProd.sellingPricePaise,
          priceVersion: matchedProd.priceVersion || 1,
          qty,
          picked: false,
          linkStatus: 'LINKED',
        };
      }

      const fallbackPrice = Math.max(
        100,
        Math.round(Number(raw?.priceRupees ?? raw?.price ?? 50) * 100) || 5000,
      );
      const fallbackName = String(raw?.name || raw?.title || sku || 'External Catalog Item').trim();
      return {
        productId: undefined,
        sku: sku || 'EXT-UNMAPPED',
        barcode,
        name: fallbackName,
        externalName: fallbackName,
        gstRatePct: 5,
        unitPricePaise: fallbackPrice,
        priceVersion: 1,
        qty,
        picked: false,
        linkStatus: 'NEEDS_MAPPING',
      };
    })
    .filter((i) => i.qty > 0);

  const totalPaise = items.reduce((sum, i) => sum + i.unitPricePaise * i.qty, 0);
  const tenantOrderCount = existingOrders.filter((o) => o.tenantId === channel.tenantId).length;
  const orderNumber = `DS-${1001 + tenantOrderCount}`;
  const rawMethod = String(payload.paymentMethod || payload.payment || 'UPI_RAZORPAY').toUpperCase();
  const paymentMethod =
    rawMethod === 'CASH' || rawMethod === 'COD'
      ? 'CASH'
      : rawMethod === 'CARD' || rawMethod === 'CARD_RAZORPAY'
        ? 'CARD_RAZORPAY'
        : 'UPI_RAZORPAY';

  const now = new Date().toISOString();
  const order = {
    id: `ds_ord_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    tenantId: channel.tenantId,
    branchId: channel.branchId,
    channelId: channel.id,
    sourceAppName: interfaceLabel,
    externalOrderId,
    orderNumber,
    zone: String(payload.zone || payload.deliveryZone || 'Hyperlocal Sector · 1.5 km').trim(),
    paymentMethod,
    stage: 'NEW',
    createdAt: now,
    items,
    totalPaise,
    deliveryPartner: payload.deliveryPartner ? String(payload.deliveryPartner).trim() : undefined,
  };

  const nextChannels = (diskState.darkStoreChannels || []).map((c) =>
    c.id === channel.id
      ? {
          ...c,
          lastFetchedAt: now,
          ordersFetchedCount: (Number(c.ordersFetchedCount) || 0) + 1,
          lastSyncStatus: `Inbound ${externalOrderId} (${items.length} items)`,
          syncLogs: appendChannelSyncLogNode(c, {
            direction: 'INBOUND',
            event: 'ORDER_INGESTED',
            target: interfaceLabel,
            ok: true,
            detail: `Order ${externalOrderId} (${items.filter((i) => i.linkStatus === 'LINKED').length}/${items.length} linked)`,
            at: now,
          }),
        }
      : c,
  );

  return {
    ok: true,
    duplicate: false,
    order,
    state: {
      ...diskState,
      darkStoreChannels: nextChannels,
      darkStoreOrders: [order, ...existingOrders],
    },
  };
}

/**
 * Merge a cloud snapshot into local disk state WITHOUT ever overwriting newer local
 * admin/employee passwords, Shift PINs, or newly created accounts with stale cloud data.
 */
function mergeSafeCloudSnapshot(localState, remoteState) {
  if (!remoteState || !Array.isArray(remoteState.tenants)) {
    return { mergedState: localState, hasAdminUpdates: false };
  }
  if (!localState || !Array.isArray(localState.tenants) || localState.tenants.length === 0) {
    return { mergedState: migrateStateSecretsNode(remoteState), hasAdminUpdates: true };
  }

  const securedRemote = migrateStateSecretsNode(remoteState);
  let hasAdminUpdates = false;

  // 1. Platform Admin: preserve whichever has newer passwordUpdatedAt
  const localAdmin = localState.platformAdmin;
  const remoteAdmin = securedRemote.platformAdmin;
  const localAdminTs = Number(localAdmin?.passwordUpdatedAt || 0);
  const remoteAdminTs = Number(remoteAdmin?.passwordUpdatedAt || 0);
  let mergedAdmin = localAdmin;
  if (!localAdmin?.password || isPlaceholderSecret(localAdmin.password)) {
    if (remoteAdmin?.password && !isPlaceholderSecret(remoteAdmin.password)) {
      mergedAdmin = remoteAdmin;
      hasAdminUpdates = true;
    }
  } else if (remoteAdmin?.password && !isPlaceholderSecret(remoteAdmin.password) && remoteAdminTs > localAdminTs) {
    mergedAdmin = remoteAdmin;
    hasAdminUpdates = true;
  }

  // 2. Tenants & Branches: merge missing records from remote without losing local changes
  const localTenantsById = new Map((localState.tenants || []).map((t) => [t.id, t]));
  const mergedTenants = [...(localState.tenants || [])];
  for (const rt of securedRemote.tenants || []) {
    if (rt && rt.id && !localTenantsById.has(rt.id)) {
      mergedTenants.push(rt);
      hasAdminUpdates = true;
    }
  }

  const localBranchesById = new Map((localState.branches || []).map((b) => [b.id, b]));
  const mergedBranches = [...(localState.branches || [])];
  for (const rb of securedRemote.branches || []) {
    if (rb && rb.id && !localBranchesById.has(rb.id)) {
      mergedBranches.push(rb);
      hasAdminUpdates = true;
    }
  }

  // 3. Employees: NEVER revert local passwords/PINs unless remote has strictly newer credentialsUpdatedAt
  const remoteEmpById = new Map((securedRemote.employees || []).map((e) => [e.id, e]));
  const localEmpIds = new Set();
  const mergedEmployees = (localState.employees || []).map((le) => {
    localEmpIds.add(le.id);
    const re = remoteEmpById.get(le.id);
    if (!re) return le;
    const localTs = Number(le.credentialsUpdatedAt || 0);
    const remoteTs = Number(re.credentialsUpdatedAt || 0);
    if (remoteTs > localTs) {
      hasAdminUpdates = true;
      return re;
    }
    return le;
  });
  for (const re of securedRemote.employees || []) {
    if (re && re.id && !localEmpIds.has(re.id)) {
      mergedEmployees.push(re);
      hasAdminUpdates = true;
    }
  }

  return {
    mergedState: {
      ...securedRemote,
      ...localState,
      platformAdmin: mergedAdmin,
      tenants: mergedTenants,
      branches: mergedBranches,
      employees: mergedEmployees,
      products: mergeArrayByKey(localState.products, securedRemote.products, 'id'),
      suppliers: mergeArrayByKey(localState.suppliers, securedRemote.suppliers, 'id'),
      purchaseOrders: mergeArrayByKey(localState.purchaseOrders, securedRemote.purchaseOrders, 'id'),
      invoices: mergeArrayByKey(localState.invoices, securedRemote.invoices, 'id'),
      returns: mergeArrayByKey(localState.returns, securedRemote.returns, 'id'),
      refundApplications: mergeArrayByKey(localState.refundApplications, securedRemote.refundApplications, 'id'),
      damagedReports: mergeArrayByKey(localState.damagedReports, securedRemote.damagedReports, 'id'),
      riskAlerts: mergeArrayByKey(localState.riskAlerts, securedRemote.riskAlerts, 'id', true),
      auditEvents: mergeArrayByKey(localState.auditEvents, securedRemote.auditEvents, 'id'),
      stockLedger: mergeArrayByKey(localState.stockLedger, securedRemote.stockLedger, 'id'),
      darkStoreChannels: mergeArrayByKey(localState.darkStoreChannels, securedRemote.darkStoreChannels, 'id'),
      darkStoreOrders: mergeArrayByKey(localState.darkStoreOrders, securedRemote.darkStoreOrders, 'id'),
    },
    hasAdminUpdates,
  };
}

module.exports = {
  getSharedStoreFilePath,
  getWalFilePath,
  readStoreSafe,
  mergeScopedState,
  mergeSafeCloudSnapshot,
  writeJsonAtomic,
  writeJsonAtomicAsync,
  appendWalRecordAsync,
  clearWalFileAsync,
  replayWalRecords,
  writeStoreScopedAtomic,
  appendChannelSyncLogNode,
  buildChannelCatalogPayloadNode,
  ingestExternalDarkStoreOrderNode,
  ensureDailyBackup,
  createManualBackupSnapshot,
  listBackupCatalog,
  readBackupSnapshot,
  registerDesktopBackupIpc,
  hashSecretNode,
  verifySecretNode,
  isHashedSecretNode,
  isStrongSecretNode,
  isPlaceholderSecret,
  migrateStateSecretsNode,
  sanitizeStateForScope,
  sanitizeStateForTenant,
};
