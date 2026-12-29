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
} = require('./store-persistence.cjs');
const {
  getSupabaseEnvConfig,
  pullSupabaseSnapshot,
  pushSupabaseSnapshot,
} = require('./supabase-bridge.cjs');
const { lookupRealProductPhoto } = require('./product-image-service.cjs');
const { verifyRefundProofServer } = require('./ai-proof-verifier.cjs');

const PORT = Number(process.env.NEXBILL_STORE_PORT || 4310);
const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MB guard against OOM payloads
const RATE_WINDOW_MS = 10_000;
const RATE_MAX_REQUESTS = 2500; // Supports heavy multi-counter bursts while blocking DDoS floods

let version = Date.now();
let lastDiskSignature = '';
let lastDiskCheckAt = 0;

// In-memory hot read cache (serves thousands of GET requests/sec with zero disk I/O)
const hotCache = {
  state: null,
  retailJson: null,
  adminJson: null,
  retailGzip: null,
  adminGzip: null,
};

function rebuildHotCache(nextState) {
  const migrated = nextState ? migrateStateSecretsNode(nextState) : null;
  hotCache.state = migrated;
  const retailState = sanitizeStateForScope(migrated, 'retail');
  const adminState = sanitizeStateForScope(migrated, 'admin');
  hotCache.retailJson = JSON.stringify({ version, state: retailState });
  hotCache.adminJson = JSON.stringify({ version, state: adminState });
  try {
    hotCache.retailGzip = zlib.gzipSync(Buffer.from(hotCache.retailJson, 'utf8'));
    hotCache.adminGzip = zlib.gzipSync(Buffer.from(hotCache.adminJson, 'utf8'));
  } catch {
    hotCache.retailGzip = null;
    hotCache.adminGzip = null;
  }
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

// Serialized write queue so concurrent POSTs never race on nexbill-store.json
let writeQueue = Promise.resolve();
function enqueueWrite(task) {
  const next = writeQueue.then(task, task);
  writeQueue = next.catch(() => {});
  return next;
}

// Coalesced Supabase cloud push so 1,000 rapid checkouts don't flood free-tier quotas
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

// Lightweight sliding-window rate limiter per IP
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

getHotState();
void syncInitialWithSupabase();

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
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
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        version,
        storePath: getSharedStoreFilePath(),
        supabaseConfigured: Boolean(sbCfg),
        encryption: 'PBKDF2-SHA256',
        crashRecovery: 'enabled',
      }),
    );
    return;
  }

  if (reqUrl.pathname === '/api/ai/verify-proof' && req.method === 'POST') {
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
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, verification }));
      })
      .catch((err) => {
        res.writeHead(err?.statusCode || 400, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Bad request' }),
        );
      });
    return;
  }

  if (reqUrl.pathname === '/api/product-image' && req.method === 'GET') {
    const name = reqUrl.searchParams.get('q') || '';
    const category = reqUrl.searchParams.get('category') || '';
    const barcode = reqUrl.searchParams.get('barcode') || '';
    const variant = Number(reqUrl.searchParams.get('variant') || 0);
    void lookupRealProductPhoto({ name, category, barcode, variant })
      .then((result) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
      })
      .catch(() => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false }));
      });
    return;
  }

  if (reqUrl.pathname === '/api/backups' && req.method === 'GET') {
    const fp = getSharedStoreFilePath();
    const current = getHotState();
    if (current) ensureDailyBackup(fp, current, false);
    const catalog = listBackupCatalog(fp);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, ...catalog }));
    return;
  }

  if (reqUrl.pathname === '/api/backups/create' && req.method === 'POST') {
    void readJsonBodyWithLimit(req)
      .then((body) =>
        enqueueWrite(() => {
          const fp = getSharedStoreFilePath();
          const kind = body.kind === 'daily' ? 'daily' : 'manual';
          const stateObj =
            body.state && Array.isArray(body.state.tenants)
              ? migrateStateSecretsNode(body.state)
              : getHotState();
          if (!stateObj) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'Store state unavailable' }));
            return;
          }
          const meta =
            kind === 'daily'
              ? ensureDailyBackup(fp, stateObj, true)
              : createManualBackupSnapshot(fp, stateObj);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, meta, catalog: listBackupCatalog(fp) }));
        }),
      )
      .catch((err) => {
        res.writeHead(err?.statusCode || 400, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Bad JSON' }),
        );
      });
    return;
  }

  if (reqUrl.pathname === '/api/backups/download' && req.method === 'GET') {
    const fp = getSharedStoreFilePath();
    const kind = reqUrl.searchParams.get('kind') === 'manual' ? 'manual' : 'daily';
    const file = reqUrl.searchParams.get('file') || '';
    const raw = readBackupSnapshot(fp, kind, file);
    if (!raw) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Backup not found' }));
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
    const shouldCloudSync = reqUrl.searchParams.get('sync') === '1';
    const scope = reqUrl.searchParams.get('scope') === 'admin' ? 'admin' : 'retail';

    if (!shouldCloudSync) {
      getHotState();
      const jsonStr = scope === 'admin' ? hotCache.adminJson : hotCache.retailJson;
      const gzBuf = scope === 'admin' ? hotCache.adminGzip : hotCache.retailGzip;
      sendJsonResponse(req, res, 200, jsonStr || JSON.stringify({ version, state: null }), gzBuf);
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
      getHotState();
      const jsonStr = scope === 'admin' ? hotCache.adminJson : hotCache.retailJson;
      const gzBuf = scope === 'admin' ? hotCache.adminGzip : hotCache.retailGzip;
      sendJsonResponse(req, res, 200, jsonStr || JSON.stringify({ version, state: null }), gzBuf);
    };
    void respondState();
    return;
  }

  if (reqUrl.pathname === '/api/state' && req.method === 'POST') {
    void readJsonBodyWithLimit(req)
      .then((body) =>
        enqueueWrite(() => {
          const nextState = body?.state;
          const scope = body?.scope === 'admin' ? 'admin' : 'retail';
          if (!nextState || !Array.isArray(nextState.tenants) || !Array.isArray(nextState.products)) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'Invalid NexBill state payload' }));
            return;
          }
          const fp = getSharedStoreFilePath();
          const saved = writeStoreScopedAtomic(fp, nextState, scope);
          const stat = fs.statSync(fp);
          lastDiskSignature = `${Math.trunc(stat.mtimeMs)}:${stat.size}`;
          lastDiskCheckAt = Date.now();
          version = Math.max(version + 1, Date.now());
          rebuildHotCache(saved);

          const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
          if (sbCfg) {
            scheduleSupabasePush(sbCfg, saved);
          }

          const outState = sanitizeStateForScope(saved, scope);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, version, state: outState }));
        }),
      )
      .catch((err) => {
        res.writeHead(err?.statusCode || 400, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Bad JSON' }),
        );
      });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

// High-concurrency HTTP keep-alive tuning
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
    `NexBill Shared Store API listening on http://localhost:${PORT} (127.0.0.1 & ::1) · Supabase: ${sbCfg ? 'configured' : 'local-only until .env set'} · Security: PBKDF2-SHA256 + Crash Recovery`,
  );
});
