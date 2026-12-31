const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const {
  getSharedStoreFilePath,
  readStoreSafe,
  mergeScopedState,
  mergeSafeCloudSnapshot,
  writeJsonAtomicAsync,
  writeStoreScopedAtomic,
  appendChannelSyncLogNode,
  buildChannelCatalogPayloadNode,
  ingestExternalDarkStoreOrderNode,
  appendWalRecordAsync,
  clearWalFileAsync,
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
  clearAllAuthFailures,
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
  getCloudSyncTelemetry,
} = require('./supabase-bridge.cjs');
const { lookupRealProductPhoto } = require('./product-image-service.cjs');
const { verifyRefundProofServer } = require('./ai-proof-verifier.cjs');

const DEFAULT_PORT = Number(process.env.NEXBILL_STORE_PORT || 4310);
const MAX_BODY_BYTES = 10 * 1024 * 1024;
const RATE_WINDOW_MS = 10_000;
const RATE_MAX_LOCAL_REQUESTS = 100_000; // Support massive store LAN / proxy bursts with 0 "server busy"
const RATE_MAX_REMOTE_REQUESTS = 25_000;
const CHECKPOINT_DEBOUNCE_MS = 150;

const STATIC_MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

function isLocalAddress(ip) {
  return (
    ip === '127.0.0.1' ||
    ip === '::1' ||
    ip === '::ffff:127.0.0.1' ||
    ip === 'local'
  );
}

function createStoreApiApp(options = {}) {
  const resolveStoreFilePath = () => options.storeFilePath || getSharedStoreFilePath();
  const projectRoot = options.projectRoot || path.resolve(__dirname, '..');
  const serverSecret = loadOrCreateServerSecret(resolveStoreFilePath());
  const enableCloudSync = options.enableCloudSync !== false;
  const serveStaticDir =
    options.serveStaticDir ||
    (process.env.NEXBILL_SERVE_STATIC === '1' ? path.join(projectRoot, 'dist') : null);

  let version = Date.now();
  let adminVersion = version;
  const tenantVersions = new Map();
  let lastDiskSignature = '';
  let lastDiskCheckAt = 0;

  let totalRequests = 0;
  let inflightRequests = 0;

  const hotCache = {
    state: null,
    adminJson: null,
    adminGzip: null,
    tenantResponses: new Map(),
  };

  function rebuildAdminCache(migrated) {
    const adminState = migrated ? sanitizeStateForScope(migrated, 'admin') : null;
    adminVersion = Math.max(adminVersion + 1, version);
    hotCache.adminJson = JSON.stringify({ version: adminVersion, state: adminState });
    try {
      hotCache.adminGzip = zlib.gzipSync(Buffer.from(hotCache.adminJson, 'utf8'));
    } catch {
      hotCache.adminGzip = null;
    }
  }

  function rebuildHotCache(nextState, changedScope = 'all', changedTenantId = null) {
    const migrated = nextState ? migrateStateSecretsNode(nextState) : null;
    hotCache.state = migrated;

    if (changedScope === 'retail' && changedTenantId) {
      tenantVersions.set(changedTenantId, version);
      // Evict ONLY the modified tenant's cached responses so other stores stay hot
      const prefix = `${changedTenantId}:`;
      for (const k of hotCache.tenantResponses.keys()) {
        if (k.startsWith(prefix)) {
          hotCache.tenantResponses.delete(k);
        }
      }
      return;
    }

    hotCache.tenantResponses.clear();
    if (migrated && Array.isArray(migrated.tenants)) {
      for (const t of migrated.tenants) {
        if (t?.id) tenantVersions.set(t.id, version);
      }
    }
    rebuildAdminCache(migrated);
  }

  function getCachedTenantPayload(session) {
    const state = getHotState();
    if (!state) {
      return { json: JSON.stringify({ version, state: null }), gzip: null };
    }
    const tVer = tenantVersions.get(session.tenantId) || version;
    const cacheKey = `${session.tenantId}:${session.employeeId || ''}:${session.branchId || ''}:${session.counterId || ''}:${tVer}`;
    let cached = hotCache.tenantResponses.get(cacheKey);
    if (cached) return cached;

    if (hotCache.tenantResponses.size > 1500) {
      hotCache.tenantResponses.clear();
    }
    const scoped = sanitizeStateForTenant(state, session.tenantId, session);
    const json = JSON.stringify({ version: tVer, state: scoped });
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

  function getHotState(forceStat = false) {
    const now = Date.now();
    // Skip re-statting disk when checkpoint is actively managed or checked within 250ms unless auth demands live check
    if (!hotCache.state || forceStat || (!checkpointDirty && now - lastDiskCheckAt > 250)) {
      lastDiskCheckAt = now;
      const fp = resolveStoreFilePath();
      try {
        if (fs.existsSync(fp)) {
          const stat = fs.statSync(fp);
          const sig = `${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`;
          if (sig !== lastDiskSignature || !hotCache.state) {
            lastDiskSignature = sig;
            version = Math.max(version + 1, now);
            const diskState = readStoreSafe(fp);
            rebuildHotCache(diskState, 'all');
            clearAllAuthFailures();
          }
        } else if (!hotCache.state) {
          rebuildHotCache(null, 'all');
        }
      } catch {
        if (!hotCache.state) rebuildHotCache(null, 'all');
      }
    }
    return hotCache.state;
  }

  // Serialized micro-critical-section in memory + async WAL append + coalesced atomic checkpoint
  let writeQueue = Promise.resolve();
  function enqueueWrite(task) {
    const next = writeQueue.then(task, task);
    writeQueue = next.catch(() => {});
    return next;
  }

  let checkpointDirty = false;
  let checkpointPromise = null;
  let checkpointTimer = null;
  let pendingWalFlushes = 0;

  async function flushDiskCheckpointNow({ inWriteQueue = false } = {}) {
    if (checkpointTimer) {
      clearTimeout(checkpointTimer);
      checkpointTimer = null;
    }
    if (checkpointPromise) {
      await checkpointPromise;
      if (!checkpointDirty) return;
    }
    if (!checkpointDirty || !hotCache.state) return;
    const fp = resolveStoreFilePath();
    let lastSavedVersion = null;
    checkpointPromise = (async () => {
      try {
        while (checkpointDirty && hotCache.state) {
          const savedVersion = version;
          checkpointDirty = false;
          const snapshot = hotCache.state;
          await writeJsonAtomicAsync(fp, snapshot, true);
          lastSavedVersion = savedVersion;

          try {
            const stat = await fs.promises.stat(fp);
            lastDiskSignature = `${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`;
            lastDiskCheckAt = Date.now();
          } catch {
            // ignore stat race
          }
          try {
            ensureDailyBackup(fp, snapshot, false);
          } catch {
            // non-fatal background daily backup failure
          }
        }
      } finally {
        checkpointPromise = null;
        if (checkpointDirty) {
          scheduleDiskCheckpoint();
        }
      }
    })();
    await checkpointPromise;

    if (lastSavedVersion !== null && !checkpointDirty && version === lastSavedVersion) {
      if (inWriteQueue) {
        await clearWalFileAsync(fp);
      } else {
        await enqueueWrite(async () => {
          if (!checkpointDirty && version === lastSavedVersion) {
            await clearWalFileAsync(fp);
          }
        });
      }
    }
  }

  function scheduleDiskCheckpoint() {
    checkpointDirty = true;
    if (checkpointTimer || checkpointPromise) return;
    checkpointTimer = setTimeout(() => {
      checkpointTimer = null;
      void flushDiskCheckpointNow();
    }, CHECKPOINT_DEBOUNCE_MS);
    if (checkpointTimer.unref) checkpointTimer.unref();
  }

  async function commitAuthoritativeWrite(incomingState, scope = 'retail', authorizedTenantId = null) {
    const fp = resolveStoreFilePath();
    const current = getHotState();
    const merged = mergeScopedState(current, incomingState, scope, authorizedTenantId);
    const finalized = migrateStateSecretsNode(merged);
    version = Math.max(version + 1, Date.now());
    rebuildHotCache(finalized, scope, authorizedTenantId);

    // Durable write-ahead log append (never blocks concurrent requests with fsyncSync per request)
    pendingWalFlushes += 1;
    try {
      await appendWalRecordAsync(fp, incomingState, scope, authorizedTenantId);
    } finally {
      pendingWalFlushes = Math.max(0, pendingWalFlushes - 1);
    }
    scheduleDiskCheckpoint();
    return finalized;
  }

  let supabaseInFlight = false;
  let pendingSupabaseState = null;

  function scheduleSupabasePush(sbCfg, stateObj) {
    if (!enableCloudSync || !sbCfg || !stateObj) return;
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
    const maxForIp = isLocalAddress(ip) ? RATE_MAX_LOCAL_REQUESTS : RATE_MAX_REMOTE_REQUESTS;
    let bucket = ipBuckets.get(ip);
    if (!bucket || now - bucket.windowStart > RATE_WINDOW_MS) {
      bucket = { windowStart: now, count: 1 };
      if (ipBuckets.size > 10_000) ipBuckets.clear();
      ipBuckets.set(ip, bucket);
      return false;
    }
    bucket.count += 1;
    return bucket.count > maxForIp;
  }

  function hasRichCloudUpdates(localState, remoteState) {
    if (!remoteState || !Array.isArray(remoteState.tenants)) return false;
    if (!localState || !Array.isArray(localState.tenants) || localState.tenants.length === 0) {
      return true;
    }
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
    const fp = resolveStoreFilePath();
    const localState = readStoreSafe(fp);
    if (localState) {
      const securedLocal = migrateStateSecretsNode(localState);
      if (JSON.stringify(securedLocal) !== JSON.stringify(localState)) {
        writeStoreScopedAtomic(fp, securedLocal, 'admin');
      }
      ensureDailyBackup(fp, securedLocal, false);
      rebuildHotCache(securedLocal, 'all');
    }
    if (!enableCloudSync) return;
    const sbCfg = getSupabaseEnvConfig(projectRoot);
    if (!sbCfg) return;
    const remote = await pullSupabaseSnapshot(sbCfg);
    if (remote?.state && Array.isArray(remote.state.tenants) && remote.state.tenants.length > 0) {
      const { mergedState, hasAdminUpdates } = mergeSafeCloudSnapshot(localState, remote.state);
      const richRetail = hasRichCloudUpdates(localState, remote.state);
      let finalSaved = localState;
      if (hasAdminUpdates) {
        finalSaved = writeStoreScopedAtomic(fp, mergedState, 'admin');
      }
      if (richRetail) {
        finalSaved = writeStoreScopedAtomic(fp, mergedState, 'retail');
      }
      if (hasAdminUpdates || richRetail) {
        version = Math.max(version + 1, Date.now());
        rebuildHotCache(finalSaved, 'all');
        console.log('[store-api] Safely merged Supabase snapshot without overwriting newer local secrets');
      }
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

  function tryServeStaticAsset(reqUrl, res) {
    if (!serveStaticDir || !fs.existsSync(serveStaticDir)) return false;
    const rawPath = decodeURIComponent(reqUrl.pathname === '/' ? '/index.html' : reqUrl.pathname);
    const resolved = path.resolve(serveStaticDir, `.${rawPath}`);
    if (!resolved.startsWith(path.resolve(serveStaticDir))) return false;
    const target = fs.existsSync(resolved) && fs.statSync(resolved).isFile()
      ? resolved
      : path.join(serveStaticDir, 'index.html');
    if (!fs.existsSync(target)) return false;
    const ext = path.extname(target).toLowerCase();
    const mime = STATIC_MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': mime,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
    });
    fs.createReadStream(target).pipe(res);
    return true;
  }

  getHotState();
  void syncInitialWithSupabase();

  const server = http.createServer((req, res) => {
    totalRequests += 1;
    inflightRequests += 1;
    let countedDone = false;
    const markRequestDone = () => {
      if (countedDone) return;
      countedDone = true;
      inflightRequests = Math.max(0, inflightRequests - 1);
    };
    res.on('finish', markRequestDone);
    res.on('close', markRequestDone);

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
      res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '2' });
      res.end(JSON.stringify({ ok: false, error: 'Rate limit exceeded; please retry shortly.' }));
      return;
    }

    const reqUrl = new URL(req.url || '/', `http://localhost:${DEFAULT_PORT}`);

    if (reqUrl.pathname === '/api/health' && req.method === 'GET') {
      getHotState();
      const sbCfg = enableCloudSync ? getSupabaseEnvConfig(projectRoot) : null;
      sendJsonObj(res, 200, {
        ok: true,
        version,
        uptimeSec: Math.round(process.uptime()),
        memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
        inflightRequests,
        totalRequests,
        walPendingFlushes: pendingWalFlushes,
        checkpointPending: checkpointDirty,
        supabaseConfigured: Boolean(sbCfg),
        cloudSync: getCloudSyncTelemetry(),
        encryption: 'scrypt+PBKDF2-SHA256',
        auth: 'HMAC-SHA256-Bearer',
        crashRecovery: 'WAL+bak+sha256',
      });
      return;
    }

    if (reqUrl.pathname === '/api/auth/directory' && req.method === 'GET') {
      const scope = reqUrl.searchParams.get('scope') === 'admin' ? 'admin' : 'retail';
      const current = getHotState(true);
      sendJsonObj(res, 200, {
        ok: true,
        ...getPublicLoginDirectory(current, scope === 'admin'),
      });
      if (enableCloudSync && reqUrl.searchParams.get('sync') === '1') {
        const sbCfg = getSupabaseEnvConfig(projectRoot);
        if (sbCfg) {
          void pullSupabaseSnapshot(sbCfg)
            .then(async (remote) => {
              const cur = getHotState();
              if (remote?.state) {
                const { mergedState, hasAdminUpdates } = mergeSafeCloudSnapshot(cur, remote.state);
                if (hasAdminUpdates) {
                  await enqueueWrite(async () => {
                    await commitAuthoritativeWrite(mergedState, 'admin');
                    await flushDiskCheckpointNow({ inWriteQueue: true });
                  });
                }
              }
            })
            .catch(() => {});
        }
      }
      return;
    }

    if (reqUrl.pathname === '/api/auth/login' && req.method === 'POST') {
      void readJsonBodyWithLimit(req)
        .then((body) =>
          enqueueWrite(async () => {
            const current = getHotState(true);
            const authRes = authenticateRetailRequest(current, body, clientIp, serverSecret);
            if (!authRes.ok) {
              console.log(`[auth] retail ${body?.mode || 'PORTAL'} failed -> ${authRes.status || 401}`);
              sendJsonObj(res, authRes.status || 401, { ok: false, error: authRes.error });
              return;
            }
            if (authRes.upgradedState) {
              const saved = await commitAuthoritativeWrite(
                authRes.upgradedState,
                'admin',
              );
              await flushDiskCheckpointNow({ inWriteQueue: true });
              const sbCfg = enableCloudSync ? getSupabaseEnvConfig(projectRoot) : null;
              if (sbCfg) scheduleSupabasePush(sbCfg, saved);
            }
            sendJsonObj(res, 200, {
              ok: true,
              token: authRes.token,
              session: authRes.session,
              version: tenantVersions.get(authRes.session.tenantId) || version,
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
          enqueueWrite(async () => {
            const current = getHotState(true);
            const authRes = authenticateAdminRequest(current, body, clientIp, serverSecret);
            if (!authRes.ok) {
              console.log(`[auth] admin login failed -> ${authRes.status || 401}`);
              sendJsonObj(res, authRes.status || 401, { ok: false, error: authRes.error });
              return;
            }
            if (authRes.upgradedState) {
              const saved = await commitAuthoritativeWrite(authRes.upgradedState, 'admin');
              await flushDiskCheckpointNow({ inWriteQueue: true });
              const sbCfg = enableCloudSync ? getSupabaseEnvConfig(projectRoot) : null;
              if (sbCfg) scheduleSupabasePush(sbCfg, saved);
            }
            sendJsonObj(res, 200, {
              ok: true,
              token: authRes.token,
              session: authRes.session,
              version: adminVersion,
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
      getHotState(true);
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
        version: session.scope === 'admin' ? adminVersion : tenantVersions.get(session.tenantId) || version,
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
          enqueueWrite(async () => {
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
            const saved = await commitAuthoritativeWrite(result.nextState, 'admin');
            await flushDiskCheckpointNow({ inWriteQueue: true });
            clearAllAuthFailures();
            const sbCfg = enableCloudSync ? getSupabaseEnvConfig(projectRoot) : null;
            if (sbCfg) scheduleSupabasePush(sbCfg, saved);

            const refreshed = issueSessionToken(serverSecret, {
              scope: 'admin',
              email: saved.platformAdmin?.email || session.email,
              role: 'SUPER_ADMIN',
            });
            sendJsonObj(res, 200, {
              ok: true,
              token: refreshed.token,
              version: adminVersion,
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
      const fp = resolveStoreFilePath();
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
          enqueueWrite(async () => {
            const fp = resolveStoreFilePath();
            const kind = body.kind === 'daily' ? 'daily' : 'manual';
            let diskState = getHotState();
            if (body.state && Array.isArray(body.state.tenants)) {
              diskState = await commitAuthoritativeWrite(body.state, 'retail', session.tenantId);
            }
            if (!diskState) {
              sendJsonObj(res, 400, { ok: false, error: 'Store state unavailable' });
              return;
            }
            await flushDiskCheckpointNow();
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
      const fp = resolveStoreFilePath();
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

    if (reqUrl.pathname.startsWith('/api/darkstore/catalog/') && req.method === 'GET') {
      const channelToken = decodeURIComponent(
        reqUrl.pathname.slice('/api/darkstore/catalog/'.length).split('/')[0] || '',
      ).trim();
      if (!channelToken) {
        sendJsonObj(res, 400, { ok: false, error: 'Missing interface token.' });
        return;
      }
      const diskState = getHotState(true);
      const channel = (diskState?.darkStoreChannels || []).find(
        (c) => c && c.webhookToken === channelToken,
      );
      if (!channel) {
        sendJsonObj(res, 404, { ok: false, error: 'Unknown interface token.' });
        return;
      }
      if (channel.status !== 'CONNECTED') {
        sendJsonObj(res, 409, {
          ok: false,
          error: `${channel.interfaceName || 'Interface'} connection is currently paused.`,
        });
        return;
      }
      const payload = buildChannelCatalogPayloadNode(diskState, channel);
      sendJsonObj(res, 200, payload);
      return;
    }

    if (reqUrl.pathname.startsWith('/api/darkstore/webhook/') && req.method === 'POST') {
      const channelToken = decodeURIComponent(
        reqUrl.pathname.slice('/api/darkstore/webhook/'.length).split('/')[0] || '',
      ).trim();
      if (!channelToken) {
        sendJsonObj(res, 400, { ok: false, error: 'Missing interface webhook token.' });
        return;
      }
      void readJsonBodyWithLimit(req)
        .then((body) =>
          enqueueWrite(async () => {
            const diskState = getHotState(true);
            const channel = (diskState?.darkStoreChannels || []).find(
              (c) => c && c.webhookToken === channelToken,
            );
            if (!channel) {
              sendJsonObj(res, 404, { ok: false, error: 'Unknown interface webhook token.' });
              return;
            }
            if (channel.status !== 'CONNECTED') {
              sendJsonObj(res, 409, {
                ok: false,
                error: `${channel.interfaceName || 'Interface'} integration is currently paused.`,
              });
              return;
            }
            const ingested = ingestExternalDarkStoreOrderNode(diskState, channel, body);
            if (!ingested.ok) {
              sendJsonObj(res, 400, { ok: false, error: ingested.error });
              return;
            }
            if (!ingested.duplicate) {
              const saved = await commitAuthoritativeWrite(
                ingested.state,
                'retail',
                channel.tenantId,
              );
              const sbCfg = enableCloudSync ? getSupabaseEnvConfig(projectRoot) : null;
              if (sbCfg) scheduleSupabasePush(sbCfg, saved);
            }
            sendJsonObj(res, 200, {
              ok: true,
              duplicate: Boolean(ingested.duplicate),
              order: ingested.order,
            });
          }),
        )
        .catch((err) => {
          sendJsonObj(res, err?.statusCode || 400, {
            ok: false,
            error: err instanceof Error ? err.message : 'Invalid order webhook payload',
          });
        });
      return;
    }

    if (reqUrl.pathname === '/api/darkstore/push-sync' && req.method === 'POST') {
      const session = requireAuth(req, res, 'retail');
      if (!session) return;
      void readJsonBodyWithLimit(req)
        .then(async (body) => {
          const targetBranchId = String(body?.branchId || session.branchId || '').trim();
          const targetChannelId = body?.channelId ? String(body.channelId).trim() : null;
          const eventName = String(body?.event || 'TWO_WAY_CATALOG_SYNC');
          const orderObj = body?.order || null;
          const current = getHotState(true);
          const targets = (current?.darkStoreChannels || []).filter(
            (c) =>
              c &&
              c.tenantId === session.tenantId &&
              (!targetBranchId || c.branchId === targetBranchId) &&
              (!targetChannelId || c.id === targetChannelId) &&
              c.status === 'CONNECTED' &&
              c.callbackUrl &&
              /^https?:\/\//i.test(c.callbackUrl.trim()),
          );

          const deliveries = [];
          for (const ch of targets) {
            const catalogPayload = buildChannelCatalogPayloadNode(current, ch);
            const outboundBody = {
              event: eventName,
              interfaceName: ch.interfaceName || 'Connected Interface',
              storeCode: ch.storeCode,
              sentAt: new Date().toISOString(),
              catalog: catalogPayload?.items || [],
              order: orderObj || undefined,
            };
            let deliveredOk = false;
            let statusText = 'Unreachable';
            try {
              const signal =
                typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
                  ? AbortSignal.timeout(4500)
                  : undefined;
              const resp = await fetch(ch.callbackUrl.trim(), {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'X-NexBill-Webhook-Token': ch.webhookToken,
                },
                body: JSON.stringify(outboundBody),
                signal,
              });
              deliveredOk = resp.ok;
              statusText = `HTTP ${resp.status}`;
            } catch (err) {
              statusText = err instanceof Error ? err.message : 'Callback failed';
            }
            deliveries.push({ channelId: ch.id, ok: deliveredOk, statusText });
          }

          await enqueueWrite(async () => {
            let working = getHotState(true);
            const now = new Date().toISOString();
            if (deliveries.length > 0 && Array.isArray(working?.darkStoreChannels)) {
              const delMap = new Map(deliveries.map((d) => [d.channelId, d]));
              working = {
                ...working,
                darkStoreChannels: working.darkStoreChannels.map((c) => {
                  const resDel = delMap.get(c.id);
                  if (!resDel) return c;
                  const iface = c.interfaceName || 'Connected Interface';
                  return {
                    ...c,
                    lastPushedAt: now,
                    outboundSyncCount: (Number(c.outboundSyncCount) || 0) + (resDel.ok ? 1 : 0),
                    lastSyncStatus: resDel.ok
                      ? `Outbound ${eventName} (${resDel.statusText})`
                      : `Callback ${resDel.statusText}`,
                    syncLogs: appendChannelSyncLogNode(c, {
                      direction: 'OUTBOUND',
                      event: eventName,
                      target: c.callbackUrl || iface,
                      ok: resDel.ok,
                      detail: resDel.ok
                        ? `Pushed live catalog & status (${resDel.statusText})`
                        : `Outbound push failed (${resDel.statusText})`,
                      at: now,
                    }),
                  };
                }),
              };
              working = await commitAuthoritativeWrite(working, 'retail', session.tenantId);
              const sbCfg = enableCloudSync ? getSupabaseEnvConfig(projectRoot) : null;
              if (sbCfg) scheduleSupabasePush(sbCfg, working);
            }
            const outState = sanitizeStateForTenant(working, session.tenantId, session);
            sendJsonObj(res, 200, {
              ok: true,
              attempted: deliveries.length,
              succeeded: deliveries.filter((d) => d.ok).length,
              deliveries,
              state: outState,
            });
          });
        })
        .catch((err) => {
          sendJsonObj(res, err?.statusCode || 400, {
            ok: false,
            error: err instanceof Error ? err.message : 'Unable to push outbound sync',
          });
        });
      return;
    }

    if (reqUrl.pathname === '/api/darkstore/fetch-orders' && req.method === 'POST') {
      const session = requireAuth(req, res, 'retail');
      if (!session) return;
      void readJsonBodyWithLimit(req)
        .then(async (body) => {
          const targetBranchId = String(body?.branchId || session.branchId || '').trim();
          const current = getHotState(true);
          const connected = (current?.darkStoreChannels || []).filter(
            (c) =>
              c &&
              c.tenantId === session.tenantId &&
              (!targetBranchId || c.branchId === targetBranchId) &&
              c.status === 'CONNECTED' &&
              c.feedUrl &&
              /^https?:\/\//i.test(c.feedUrl.trim()),
          );

          const fetchedResults = [];
          for (const ch of connected) {
            try {
              const signal =
                typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
                  ? AbortSignal.timeout(5000)
                  : undefined;
              const feedRes = await fetch(ch.feedUrl.trim(), { signal });
              if (!feedRes.ok) continue;
              const rawJson = await feedRes.json();
              const orderList = Array.isArray(rawJson)
                ? rawJson
                : Array.isArray(rawJson?.orders)
                  ? rawJson.orders
                  : rawJson?.items
                    ? [rawJson]
                    : [];
              for (const ordPayload of orderList) {
                fetchedResults.push({ channelId: ch.id, ordPayload });
              }
            } catch {
              // skip unreachable external feed cleanly
            }
          }

          await enqueueWrite(async () => {
            let working = getHotState(true);
            let newCount = 0;
            for (const entry of fetchedResults) {
              const liveChannel = (working?.darkStoreChannels || []).find(
                (c) => c && c.id === entry.channelId,
              );
              if (!liveChannel) continue;
              const ing = ingestExternalDarkStoreOrderNode(working, liveChannel, entry.ordPayload);
              if (ing.ok && !ing.duplicate) {
                working = ing.state;
                newCount += 1;
              }
            }
            if (newCount > 0) {
              working = await commitAuthoritativeWrite(working, 'retail', session.tenantId);
              const sbCfg = enableCloudSync ? getSupabaseEnvConfig(projectRoot) : null;
              if (sbCfg) scheduleSupabasePush(sbCfg, working);
            }
            const outState = sanitizeStateForTenant(working, session.tenantId, session);
            sendJsonObj(res, 200, {
              ok: true,
              fetchedNewCount: newCount,
              state: outState,
            });
          });
        })
        .catch((err) => {
          sendJsonObj(res, err?.statusCode || 400, {
            ok: false,
            error: err instanceof Error ? err.message : 'Unable to fetch interface orders',
          });
        });
      return;
    }

    if (reqUrl.pathname === '/api/state' && req.method === 'GET') {
      const session = requireAuth(req, res);
      if (!session) return;

      const shouldCloudSync = enableCloudSync && reqUrl.searchParams.get('sync') === '1';
      const scope = session.scope;

      if (!shouldCloudSync) {
        if (scope === 'admin') {
          getHotState();
          sendJsonResponse(
            req,
            res,
            200,
            hotCache.adminJson || JSON.stringify({ version: adminVersion, state: buildEmptyAdminBootstrap() }),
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
          const sbCfg = getSupabaseEnvConfig(projectRoot);
          if (sbCfg) {
            const localState = getHotState();
            const remote = await Promise.race([
              pullSupabaseSnapshot(sbCfg),
              new Promise((resolve) => setTimeout(() => resolve(null), 1500)),
            ]);
            if (remote?.state && Array.isArray(remote.state.tenants) && remote.state.tenants.length > 0) {
              await enqueueWrite(async () => {
                const freshLocal = getHotState(true);
                const { mergedState, hasAdminUpdates } = mergeSafeCloudSnapshot(freshLocal, remote.state);
                if (hasAdminUpdates) {
                  await commitAuthoritativeWrite(mergedState, 'admin');
                  await flushDiskCheckpointNow({ inWriteQueue: true });
                }
                if (hasRichCloudUpdates(freshLocal, remote.state)) {
                  await commitAuthoritativeWrite(mergedState, 'retail');
                }
              });
            }
          }
        } catch {
          // Serve hot local cache seamlessly when cloud is unreachable
        }
        if (scope === 'admin') {
          getHotState();
          sendJsonResponse(
            req,
            res,
            200,
            hotCache.adminJson || JSON.stringify({ version: adminVersion, state: buildEmptyAdminBootstrap() }),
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
          enqueueWrite(async () => {
            const nextState = body?.state;
            const scope = session.scope;
            const authorizedTenantId = scope === 'retail' ? session.tenantId : null;
            if (!nextState || !Array.isArray(nextState.tenants) || !Array.isArray(nextState.products)) {
              sendJsonObj(res, 400, { ok: false, error: 'Invalid NexBill state payload' });
              return;
            }
            const saved = await commitAuthoritativeWrite(nextState, scope, authorizedTenantId);
            if (scope === 'admin') {
              await flushDiskCheckpointNow({ inWriteQueue: true });
              clearAllAuthFailures();
            }
            const sbCfg = enableCloudSync ? getSupabaseEnvConfig(projectRoot) : null;
            if (sbCfg) {
              scheduleSupabasePush(sbCfg, saved);
            }

            const outState =
              scope === 'admin'
                ? sanitizeStateForScope(saved, 'admin')
                : sanitizeStateForTenant(saved, session.tenantId, session);
            sendJsonObj(res, 200, {
              ok: true,
              version: scope === 'admin' ? adminVersion : tenantVersions.get(session.tenantId) || version,
              state: outState,
            });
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

    if (req.method === 'GET' && tryServeStaticAsset(reqUrl, res)) {
      return;
    }

    sendJsonObj(res, 404, { error: 'Not found' });
  });

  server.maxConnections = 50_000;
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 30_000;
  server.maxRequestsPerSocket = 0;

  return {
    server,
    flushDiskCheckpointNow,
    getHotState,
  };
}

if (require.main === module) {
  const { server, flushDiskCheckpointNow } = createStoreApiApp();

  process.on('uncaughtException', (err) => {
    console.error('[store-api] Prevented crash on uncaughtException:', err?.message || err);
  });

  process.on('unhandledRejection', (reason) => {
    console.error('[store-api] Prevented crash on unhandledRejection:', reason);
  });

  const gracefulShutdown = async (signal) => {
    console.log(`[store-api] Received ${signal}; flushing WAL checkpoint cleanly...`);
    try {
      await flushDiskCheckpointNow();
    } catch {
      // ignore flush error on shutdown
    }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };

  process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));

  const PORT = Number(process.env.PORT || DEFAULT_PORT);
  server.listen(PORT, '0.0.0.0', () => {
    const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
    console.log(
      `NexBill Shared Store API listening on http://localhost:${PORT} · WAL+AsyncCheckpoint: active · Supabase: ${sbCfg ? 'configured' : 'local-only'} · Auth: HMAC-SHA256 + scrypt`,
    );
  });
}

module.exports = {
  createStoreApiApp,
};
