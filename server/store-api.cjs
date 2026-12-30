const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const {
  getSharedStoreFilePath,
  readStoreSafe,
  writeStoreScopedAtomic,
  ensureDailyBackup,
  createManualBackupSnapshot,
  listBackupCatalog,
  readBackupSnapshot,
  migrateStateSecretsNode,
  sanitizeStateForScope,
  sanitizeStateForTenant,
} = require('./store-persistence.cjs');
const {
  loadOrCreateServerSecret,
  issueSessionToken,
  extractBearerToken,
  verifySessionToken,
  revokeSessionToken,
  authenticateRetailRequest,
  authenticateAdminRequest,
  verifyManagerPinRequest,
  changeAdminPasswordRequest,
  getPublicLoginDirectory,
} = require('./auth-session.cjs');
const {
  getSupabaseEnvConfig,
  pullSupabaseSnapshot,
  pushSupabaseSnapshot,
} = require('./supabase-bridge.cjs');
const { lookupRealProductPhoto } = require('./product-image-service.cjs');
const { verifyRefundProofServer } = require('./ai-proof-verifier.cjs');

const PORT = Number(process.env.NEXBILL_STORE_PORT || 4310);
const MAX_BODY_BYTES = 10 * 1024 * 1024;
const RATE_WINDOW_MS = 10_000;
const RATE_MAX_REQUESTS = 2500;

const serverSecret = loadOrCreateServerSecret(getSharedStoreFilePath());

let version = Date.now();
let lastDiskSignature = '';
let lastDiskCheckAt = 0;

// In-memory hot read cache keyed cleanly per tenant+employee or admin scope
const hotCache = {
  state: null,
  adminJson: null,
  adminGzip: null,
  tenantResponses: new Map(),
};

function rebuildHotCache(nextState) {
  const migrated = nextState ? migrateStateSecretsNode(nextState) : null;
  hotCache.state = migrated;
  hotCache.tenantResponses.clear();

  const adminState = migrated ? sanitizeStateForScope(migrated, 'admin') : null;
  hotCache.adminJson = JSON.stringify({ version, state: adminState });
  try {
    hotCache.adminGzip = zlib.gzipSync(Buffer.from(hotCache.adminJson, 'utf8'));
  } catch {
    hotCache.adminGzip = null;
  }
}

function getCachedTenantPayload(session) {
  const state = getHotState();
  if (!state) {
    return { json: JSON.stringify({ version, state: null }), gzip: null };
  }
  const cacheKey = `${session.tenantId}:${session.employeeId || ''}:${session.branchId || ''}:${session.counterId || ''}:${version}`;
  let cached = hotCache.tenantResponses.get(cacheKey);
  if (cached) return cached;

  if (hotCache.tenantResponses.size > 500) {
    hotCache.tenantResponses.clear();
  }
  const scoped = sanitizeStateForTenant(state, session.tenantId, session);
  const json = JSON.stringify({ version, state: scoped });
  let gzip = null;
  try {
    gzip = zlib.gzipSync(Buffer.from(json, 'utf8'));
  } catch {
    gzip = null;
  }
  cached = { json, gzip };
  hotCache.tenantResponses.set(cacheKey, cached);
  return cached;
}

function getHotState() {
  const now = Date.now();
  if (!hotCache.state || now - lastDiskCheckAt > 250) {
    lastDiskCheckAt = now;
    const fp = getSharedStoreFilePath();
    try {
      if (fs.existsSync(fp)) {
        const stat = fs.statSync(fp);
        const sig = `${Math.trunc(stat.mtimeMs)}:${stat.size}`;
        if (sig !== lastDiskSignature || !hotCache.state) {
          lastDiskSignature = sig;
          version = Math.max(version + 1, now);
          const diskState = readStoreSafe(fp);
          rebuildHotCache(diskState);
        }
      } else if (!hotCache.state) {
        rebuildHotCache(null);
      }
    } catch {
      if (!hotCache.state) rebuildHotCache(null);
    }
  }
  return hotCache.state;
}

let writeQueue = Promise.resolve();
function enqueueWrite(task) {
  const next = writeQueue.then(task, task);
  writeQueue = next.catch(() => {});
  return next;
}

let supabaseInFlight = false;
let pendingSupabaseState = null;

function scheduleSupabasePush(sbCfg, stateObj) {
  if (!sbCfg || !stateObj) return;
  pendingSupabaseState = stateObj;
  if (supabaseInFlight) return;
  supabaseInFlight = true;

  void (async () => {
    try {
      while (pendingSupabaseState) {
        const snapshot = pendingSupabaseState;
        pendingSupabaseState = null;
        await pushSupabaseSnapshot(sbCfg, snapshot);
      }
    } finally {
      supabaseInFlight = false;
    }
  })();
}

const ipBuckets = new Map();
function isRateLimited(ip) {
  const now = Date.now();
  let bucket = ipBuckets.get(ip);
  if (!bucket || now - bucket.windowStart > RATE_WINDOW_MS) {
    bucket = { windowStart: now, count: 1 };
    if (ipBuckets.size > 5000) ipBuckets.clear();
    ipBuckets.set(ip, bucket);
    return false;
  }
  bucket.count += 1;
  return bucket.count > RATE_MAX_REQUESTS;
}

function hasRichCloudUpdates(localState, remoteState) {
  if (!remoteState || !Array.isArray(remoteState.tenants)) return false;
  if (!localState || !Array.isArray(localState.tenants) || localState.tenants.length === 0) return true;
  return (
    (remoteState.tenants?.length || 0) > (localState.tenants?.length || 0) ||
    (remoteState.branches?.length || 0) > (localState.branches?.length || 0) ||
    (remoteState.employees?.length || 0) > (localState.employees?.length || 0) ||
    (remoteState.products?.length || 0) > (localState.products?.length || 0) ||
    (remoteState.invoices?.length || 0) > (localState.invoices?.length || 0) ||
    (remoteState.returns?.length || 0) > (localState.returns?.length || 0) ||
    (remoteState.auditEvents?.length || 0) > (localState.auditEvents?.length || 0) ||
    (remoteState.riskAlerts?.length || 0) > (localState.riskAlerts?.length || 0)
  );
}

async function syncInitialWithSupabase() {
  const fp = getSharedStoreFilePath();
  const localState = readStoreSafe(fp);
  if (localState) {
    const securedLocal = migrateStateSecretsNode(localState);
    if (JSON.stringify(securedLocal) !== JSON.stringify(localState)) {
      writeStoreScopedAtomic(fp, securedLocal, 'admin');
    }
    ensureDailyBackup(fp, securedLocal, false);
    rebuildHotCache(securedLocal);
  }
  const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
  if (!sbCfg) return;
  const remote = await pullSupabaseSnapshot(sbCfg);
  if (remote?.state && hasRichCloudUpdates(localState, remote.state)) {
    const securedRemote = migrateStateSecretsNode(remote.state);
    writeStoreScopedAtomic(fp, securedRemote, 'admin');
    const finalSaved = writeStoreScopedAtomic(fp, securedRemote, 'retail');
    version = Math.max(version + 1, Date.now());
    rebuildHotCache(finalSaved);
    console.log('[store-api] Hydrated local store from Supabase snapshot (secrets encrypted)');
  } else if (localState && localState.tenants.length > 0 && !remote) {
    scheduleSupabasePush(sbCfg, migrateStateSecretsNode(localState));
    console.log('[store-api] Pushed local store baseline to Supabase');
  }
}

function sendJsonResponse(req, res, statusCode, jsonString, gzipBuffer = null) {
  const acceptEnc = String(req.headers['accept-encoding'] || '');
  if (gzipBuffer && acceptEnc.includes('gzip')) {
    res.writeHead(statusCode, {
      'Content-Type': 'application/json',
      'Content-Encoding': 'gzip',
      Vary: 'Accept-Encoding',
    });
    res.end(gzipBuffer);
    return;
  }
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(jsonString);
}

function sendJsonObj(res, statusCode, obj) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

function requireAuth(req, res, expectedScope = null) {
  const token = extractBearerToken(req);
  const diskState = getHotState();
  const check = verifySessionToken(serverSecret, token, expectedScope, diskState);
  if (!check.ok) {
    sendJsonObj(res, check.status || 401, { ok: false, error: check.error });
    return null;
  }
  return check.session;
}

function readJsonBodyWithLimit(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        aborted = true;
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      try {
        const text = Buffer.concat(chunks).toString('utf8') || '{}';
        resolve(JSON.parse(text));
      } catch {
        reject(Object.assign(new Error('Malformed JSON payload'), { statusCode: 400 }));
      }
    });

    req.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });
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

getHotState();
void syncInitialWithSupabase();

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-NexBill-Token');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const clientIp = String(req.socket.remoteAddress || 'local');
  if (isRateLimited(clientIp)) {
    res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '5' });
    res.end(JSON.stringify({ ok: false, error: 'Too many requests; please retry shortly.' }));
    return;
  }

  const reqUrl = new URL(req.url || '/', `http://localhost:${PORT}`);

  if (reqUrl.pathname === '/api/health' && req.method === 'GET') {
    getHotState();
    const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
    sendJsonObj(res, 200, {
      ok: true,
      version,
      supabaseConfigured: Boolean(sbCfg),
      encryption: 'scrypt+PBKDF2-SHA256',
      auth: 'HMAC-SHA256-Bearer',
      crashRecovery: 'enabled',
    });
    return;
  }

  // Public pre-login metadata only: zero secrets, zero emails, zero bills or store names
  if (reqUrl.pathname === '/api/auth/directory' && req.method === 'GET') {
    const scope = reqUrl.searchParams.get('scope') === 'admin' ? 'admin' : 'retail';
    const current = getHotState();
    const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
    if (reqUrl.searchParams.get('sync') === '1' && sbCfg) {
      void Promise.race([
        pullSupabaseSnapshot(sbCfg),
        new Promise((resolve) => setTimeout(() => resolve(null), 1500)),
      ])
        .then(async (remote) => {
          if (remote?.state && hasRichCloudUpdates(getHotState(), remote.state)) {
            await enqueueWrite(() => {
              const fp = getSharedStoreFilePath();
              const secured = migrateStateSecretsNode(remote.state);
              const saved = writeStoreScopedAtomic(fp, secured, 'admin');
              version = Math.max(version + 1, Date.now());
              rebuildHotCache(saved);
            });
          }
          sendJsonObj(res, 200, {
            ok: true,
            ...getPublicLoginDirectory(getHotState(), scope === 'admin'),
          });
        })
        .catch(() => {
          sendJsonObj(res, 200, {
            ok: true,
            ...getPublicLoginDirectory(current, scope === 'admin'),
          });
        });
      return;
    }
    sendJsonObj(res, 200, {
      ok: true,
      ...getPublicLoginDirectory(current, scope === 'admin'),
    });
    return;
  }

  if (reqUrl.pathname === '/api/auth/login' && req.method === 'POST') {
    void readJsonBodyWithLimit(req)
      .then((body) =>
        enqueueWrite(() => {
          const fp = getSharedStoreFilePath();
          const current = getHotState();
          const authRes = authenticateRetailRequest(current, body, clientIp, serverSecret);
          if (!authRes.ok) {
            sendJsonObj(res, authRes.status || 401, { ok: false, error: authRes.error });
            return;
          }
          if (authRes.upgradedState) {
            const saved = writeStoreScopedAtomic(fp, authRes.upgradedState, 'admin');
            const stat = fs.statSync(fp);
            lastDiskSignature = `${Math.trunc(stat.mtimeMs)}:${stat.size}`;
            lastDiskCheckAt = Date.now();
            version = Math.max(version + 1, Date.now());
            rebuildHotCache(saved);
            const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
            if (sbCfg) scheduleSupabasePush(sbCfg, saved);
          }
          sendJsonObj(res, 200, {
            ok: true,
            token: authRes.token,
            session: authRes.session,
            version,
            state: authRes.sanitizedState,
          });
        }),
      )
      .catch((err) => {
        sendJsonObj(res, err?.statusCode || 400, {
          ok: false,
          error: err instanceof Error ? err.message : 'Bad request',
        });
      });
    return;
  }

  if (reqUrl.pathname === '/api/auth/admin/login' && req.method === 'POST') {
    void readJsonBodyWithLimit(req)
      .then((body) =>
        enqueueWrite(() => {
          const fp = getSharedStoreFilePath();
          const current = getHotState();
          const authRes = authenticateAdminRequest(current, body, clientIp, serverSecret);
          if (!authRes.ok) {
            sendJsonObj(res, authRes.status || 401, { ok: false, error: authRes.error });
            return;
          }
          if (authRes.upgradedState) {
            const saved = writeStoreScopedAtomic(fp, authRes.upgradedState, 'admin');
            const stat = fs.statSync(fp);
            lastDiskSignature = `${Math.trunc(stat.mtimeMs)}:${stat.size}`;
            lastDiskCheckAt = Date.now();
            version = Math.max(version + 1, Date.now());
            rebuildHotCache(saved);
            const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
            if (sbCfg) scheduleSupabasePush(sbCfg, saved);
          }
          sendJsonObj(res, 200, {
            ok: true,
            token: authRes.token,
            session: authRes.session,
            version,
            state: authRes.sanitizedState || buildEmptyAdminBootstrap(),
          });
        }),
      )
      .catch((err) => {
        sendJsonObj(res, err?.statusCode || 400, {
          ok: false,
          error: err instanceof Error ? err.message : 'Bad request',
        });
      });
    return;
  }

  if (reqUrl.pathname === '/api/auth/session' && req.method === 'GET') {
    const requestedScope = reqUrl.searchParams.get('scope');
    const expectedScope =
      requestedScope === 'admin' ? 'admin' : requestedScope === 'retail' ? 'retail' : null;
    const session = requireAuth(req, res, expectedScope);
    if (!session) return;

    const current = getHotState();
    const outState =
      session.scope === 'admin'
        ? (current ? sanitizeStateForScope(current, 'admin') : buildEmptyAdminBootstrap())
        : (current ? sanitizeStateForTenant(current, session.tenantId, session) : null);

    sendJsonObj(res, 200, {
      ok: true,
      session,
      version,
      state: outState,
    });
    return;
  }

  if (reqUrl.pathname === '/api/auth/logout' && req.method === 'POST') {
    const token = extractBearerToken(req);
    if (token) revokeSessionToken(serverSecret, token);
    sendJsonObj(res, 200, { ok: true });
    return;
  }

  if (reqUrl.pathname === '/api/auth/verify-manager-pin' && req.method === 'POST') {
    const session = requireAuth(req, res, 'retail');
    if (!session) return;
    void readJsonBodyWithLimit(req)
      .then((body) => {
        const current = getHotState();
        const check = verifyManagerPinRequest(current, session.tenantId, body?.pin, clientIp);
        if (!check.ok) {
          sendJsonObj(res, check.status || 401, { ok: false, error: check.error });
          return;
        }
        sendJsonObj(res, 200, { ok: true });
      })
      .catch((err) => {
        sendJsonObj(res, err?.statusCode || 400, {
          ok: false,
          error: err instanceof Error ? err.message : 'Bad request',
        });
      });
    return;
  }

  if (reqUrl.pathname === '/api/auth/admin/change-password' && req.method === 'POST') {
    const session = requireAuth(req, res, 'admin');
    if (!session) return;
    void readJsonBodyWithLimit(req)
      .then((body) =>
        enqueueWrite(() => {
          const fp = getSharedStoreFilePath();
          const current = getHotState() || buildEmptyAdminBootstrap();
          const result = changeAdminPasswordRequest(
            current,
            body?.currentPassword,
            body?.newPassword,
          );
          if (!result.ok) {
            sendJsonObj(res, result.status || 400, { ok: false, error: result.error });
            return;
          }
          const saved = writeStoreScopedAtomic(fp, result.nextState, 'admin');
          const stat = fs.statSync(fp);
          lastDiskSignature = `${Math.trunc(stat.mtimeMs)}:${stat.size}`;
          lastDiskCheckAt = Date.now();
          version = Math.max(version + 1, Date.now());
          rebuildHotCache(saved);
          const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
          if (sbCfg) scheduleSupabasePush(sbCfg, saved);

          const refreshed = issueSessionToken(serverSecret, {
            scope: 'admin',
            email: saved.platformAdmin?.email || session.email,
            role: 'SUPER_ADMIN',
          });
          sendJsonObj(res, 200, {
            ok: true,
            token: refreshed.token,
            version,
            state: sanitizeStateForScope(saved, 'admin'),
          });
        }),
      )
      .catch((err) => {
        sendJsonObj(res, err?.statusCode || 400, {
          ok: false,
          error: err instanceof Error ? err.message : 'Bad request',
        });
      });
    return;
  }

  if (reqUrl.pathname === '/api/ai/verify-proof' && req.method === 'POST') {
    const session = requireAuth(req, res, 'retail');
    if (!session) return;
    void readJsonBodyWithLimit(req)
      .then(async (body) => {
        const verification = await verifyRefundProofServer({
          proofImageUrl: body?.proofImageUrl,
          reason: body?.reason,
          itemNames: Array.isArray(body?.itemNames) ? body.itemNames : [],
          invoiceNumber: body?.invoiceNumber || '',
          operatingMode: body?.operatingMode || 'STORE',
          existingProofHashes: Array.isArray(body?.existingProofHashes)
            ? body.existingProofHashes
            : [],
        });
        sendJsonObj(res, 200, { ok: true, verification });
      })
      .catch((err) => {
        sendJsonObj(res, err?.statusCode || 400, {
          ok: false,
          error: err instanceof Error ? err.message : 'Bad request',
        });
      });
    return;
  }

  if (reqUrl.pathname === '/api/product-image' && req.method === 'GET') {
    const session = requireAuth(req, res, 'retail');
    if (!session) return;
    const name = reqUrl.searchParams.get('q') || '';
    const category = reqUrl.searchParams.get('category') || '';
    const barcode = reqUrl.searchParams.get('barcode') || '';
    const variant = Number(reqUrl.searchParams.get('variant') || 0);
    void lookupRealProductPhoto({ name, category, barcode, variant })
      .then((result) => sendJsonObj(res, 200, result))
      .catch(() => sendJsonObj(res, 200, { ok: false }));
    return;
  }

  if (reqUrl.pathname === '/api/backups' && req.method === 'GET') {
    const session = requireAuth(req, res, 'retail');
    if (!session) return;
    const fp = getSharedStoreFilePath();
    const current = getHotState();
    if (current) ensureDailyBackup(fp, current, false);
    const catalog = listBackupCatalog(fp, session.tenantId);
    sendJsonObj(res, 200, { ok: true, ...catalog });
    return;
  }

  if (reqUrl.pathname === '/api/backups/create' && req.method === 'POST') {
    const session = requireAuth(req, res, 'retail');
    if (!session) return;
    void readJsonBodyWithLimit(req)
      .then((body) =>
        enqueueWrite(() => {
          const fp = getSharedStoreFilePath();
          const kind = body.kind === 'daily' ? 'daily' : 'manual';
          let diskState = getHotState();
          if (body.state && Array.isArray(body.state.tenants)) {
            diskState = writeStoreScopedAtomic(fp, body.state, 'retail', session.tenantId);
            const stat = fs.statSync(fp);
            lastDiskSignature = `${Math.trunc(stat.mtimeMs)}:${stat.size}`;
            lastDiskCheckAt = Date.now();
            version = Math.max(version + 1, Date.now());
            rebuildHotCache(diskState);
          }
          if (!diskState) {
            sendJsonObj(res, 400, { ok: false, error: 'Store state unavailable' });
            return;
          }
          const meta =
            kind === 'daily'
              ? ensureDailyBackup(fp, diskState, true)
              : createManualBackupSnapshot(fp, diskState);
          const catalog = listBackupCatalog(fp, session.tenantId);
          sendJsonObj(res, 200, { ok: true, meta, catalog });
        }),
      )
      .catch((err) => {
        sendJsonObj(res, err?.statusCode || 400, {
          ok: false,
          error: err instanceof Error ? err.message : 'Bad JSON',
        });
      });
    return;
  }

  if (reqUrl.pathname === '/api/backups/download' && req.method === 'GET') {
    const session = requireAuth(req, res, 'retail');
    if (!session) return;
    const fp = getSharedStoreFilePath();
    const kind = reqUrl.searchParams.get('kind') === 'manual' ? 'manual' : 'daily';
    const file = reqUrl.searchParams.get('file') || '';
    const raw = readBackupSnapshot(fp, kind, file, session.tenantId);
    if (!raw) {
      sendJsonObj(res, 404, { ok: false, error: 'Backup not found' });
      return;
    }
    const cleanName = path.basename(file);
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="${cleanName}"`,
    });
    res.end(raw);
    return;
  }

  if (reqUrl.pathname === '/api/state' && req.method === 'GET') {
    const session = requireAuth(req, res);
    if (!session) return;

    const shouldCloudSync = reqUrl.searchParams.get('sync') === '1';
    const scope = session.scope;

    if (!shouldCloudSync) {
      if (scope === 'admin') {
        getHotState();
        sendJsonResponse(
          req,
          res,
          200,
          hotCache.adminJson || JSON.stringify({ version, state: buildEmptyAdminBootstrap() }),
          hotCache.adminGzip,
        );
      } else {
        const cached = getCachedTenantPayload(session);
        sendJsonResponse(req, res, 200, cached.json, cached.gzip);
      }
      return;
    }

    const respondState = async () => {
      try {
        const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
        if (sbCfg) {
          const fp = getSharedStoreFilePath();
          const localState = getHotState();
          const remote = await Promise.race([
            pullSupabaseSnapshot(sbCfg),
            new Promise((resolve) => setTimeout(() => resolve(null), 2000)),
          ]);
          if (remote?.state && Array.isArray(remote.state.tenants) && remote.state.tenants.length > 0) {
            await enqueueWrite(() => {
              const securedRemote = migrateStateSecretsNode(remote.state);
              let saved = writeStoreScopedAtomic(fp, securedRemote, 'admin');
              if (hasRichCloudUpdates(localState, securedRemote)) {
                saved = writeStoreScopedAtomic(fp, securedRemote, 'retail');
              }
              version = Math.max(version + 1, Date.now());
              rebuildHotCache(saved);
            });
          }
        }
      } catch {
        // return local store seamlessly when offline
      }
      if (scope === 'admin') {
        getHotState();
        sendJsonResponse(
          req,
          res,
          200,
          hotCache.adminJson || JSON.stringify({ version, state: buildEmptyAdminBootstrap() }),
          hotCache.adminGzip,
        );
      } else {
        const cached = getCachedTenantPayload(session);
        sendJsonResponse(req, res, 200, cached.json, cached.gzip);
      }
    };
    void respondState();
    return;
  }

  if (reqUrl.pathname === '/api/state' && req.method === 'POST') {
    const session = requireAuth(req, res);
    if (!session) return;

    void readJsonBodyWithLimit(req)
      .then((body) =>
        enqueueWrite(() => {
          const nextState = body?.state;
          const scope = session.scope; // Never trust body.scope; derive from signed token!
          const authorizedTenantId = scope === 'retail' ? session.tenantId : null;
          if (!nextState || !Array.isArray(nextState.tenants) || !Array.isArray(nextState.products)) {
            sendJsonObj(res, 400, { ok: false, error: 'Invalid NexBill state payload' });
            return;
          }
          const fp = getSharedStoreFilePath();
          const saved = writeStoreScopedAtomic(fp, nextState, scope, authorizedTenantId);
          const stat = fs.statSync(fp);
          lastDiskSignature = `${Math.trunc(stat.mtimeMs)}:${stat.size}`;
          lastDiskCheckAt = Date.now();
          version = Math.max(version + 1, Date.now());
          rebuildHotCache(saved);

          const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
          if (sbCfg) {
            scheduleSupabasePush(sbCfg, saved);
          }

          const outState =
            scope === 'admin'
              ? sanitizeStateForScope(saved, 'admin')
              : sanitizeStateForTenant(saved, session.tenantId, session);
          sendJsonObj(res, 200, { ok: true, version, state: outState });
        }),
      )
      .catch((err) => {
        sendJsonObj(res, err?.statusCode || 400, {
          ok: false,
          error: err instanceof Error ? err.message : 'Bad JSON',
        });
      });
    return;
  }

  sendJsonObj(res, 404, { error: 'Not found' });
});

server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
server.maxRequestsPerSocket = 0;

process.on('uncaughtException', (err) => {
  console.error('[store-api] Prevented crash on uncaughtException:', err?.message || err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[store-api] Prevented crash on unhandledRejection:', reason);
});

server.listen(PORT, () => {
  const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
  console.log(
    `NexBill Shared Store API listening on http://localhost:${PORT} (127.0.0.1 & ::1) · Supabase: ${sbCfg ? 'configured' : 'local-only until .env set'} · Auth: HMAC-SHA256 Bearer + scrypt · Crash Recovery: enabled`,
  );
});
