const http = require('http');
const fs = require('fs');
const path = require('path');
const {
  getSharedStoreFilePath,
  readStoreSafe,
  writeStoreScopedAtomic,
  ensureDailyBackup,
  createManualBackupSnapshot,
  listBackupCatalog,
  readBackupSnapshot,
} = require('./store-persistence.cjs');
const {
  getSupabaseEnvConfig,
  pullSupabaseSnapshot,
  pushSupabaseSnapshot,
} = require('./supabase-bridge.cjs');
const { lookupRealProductPhoto } = require('./product-image-service.cjs');

const PORT = Number(process.env.NEXBILL_STORE_PORT || 4310);

let version = Date.now();
let lastDiskSignature = '';

function syncDiskVersion() {
  const fp = getSharedStoreFilePath();
  try {
    if (fs.existsSync(fp)) {
      const stat = fs.statSync(fp);
      const sig = `${Math.trunc(stat.mtimeMs)}:${stat.size}`;
      if (sig !== lastDiskSignature) {
        lastDiskSignature = sig;
        version = Math.max(version + 1, Date.now());
      }
    }
  } catch {
    // ignore
  }
  return version;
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
    ensureDailyBackup(fp, localState, false);
  }
  const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
  if (!sbCfg) return;
  const remote = await pullSupabaseSnapshot(sbCfg);
  if (remote?.state && hasRichCloudUpdates(localState, remote.state)) {
    writeStoreScopedAtomic(fp, remote.state, 'admin');
    writeStoreScopedAtomic(fp, remote.state, 'retail');
    syncDiskVersion();
    console.log('[store-api] Hydrated local store from Supabase snapshot');
  } else if (localState && localState.tenants.length > 0 && !remote) {
    await pushSupabaseSnapshot(sbCfg, localState);
    console.log('[store-api] Pushed local store baseline to Supabase');
  }
}

syncDiskVersion();
void syncInitialWithSupabase();

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const reqUrl = new URL(req.url || '/', `http://localhost:${PORT}`);

  if (reqUrl.pathname === '/api/health' && req.method === 'GET') {
    const currentVersion = syncDiskVersion();
    const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        version: currentVersion,
        storePath: getSharedStoreFilePath(),
        supabaseConfigured: Boolean(sbCfg),
      }),
    );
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
    const current = readStoreSafe(fp);
    if (current) ensureDailyBackup(fp, current, false);
    const catalog = listBackupCatalog(fp);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, ...catalog }));
    return;
  }

  if (reqUrl.pathname === '/api/backups/create' && req.method === 'POST') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        const fp = getSharedStoreFilePath();
        const kind = body.kind === 'daily' ? 'daily' : 'manual';
        const stateObj =
          body.state && Array.isArray(body.state.tenants) ? body.state : readStoreSafe(fp);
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
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Bad JSON' }));
      }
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
    const respondState = async () => {
      if (shouldCloudSync) {
        try {
          const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
          if (sbCfg) {
            const fp = getSharedStoreFilePath();
            const localState = readStoreSafe(fp);
            const remote = await Promise.race([
              pullSupabaseSnapshot(sbCfg),
              new Promise((resolve) => setTimeout(() => resolve(null), 2000)),
            ]);
            if (remote?.state && Array.isArray(remote.state.tenants) && remote.state.tenants.length > 0) {
              writeStoreScopedAtomic(fp, remote.state, 'admin');
              if (hasRichCloudUpdates(localState, remote.state)) {
                writeStoreScopedAtomic(fp, remote.state, 'retail');
              }
            }
          }
        } catch {
          // return local store seamlessly when offline
        }
      }
      const currentVersion = syncDiskVersion();
      const state = readStoreSafe(getSharedStoreFilePath());
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ version: currentVersion, state }));
    };
    void respondState();
    return;
  }

  if (reqUrl.pathname === '/api/state' && req.method === 'POST') {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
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
        version = Math.max(version + 1, Date.now());
        console.log(
          `[store-api] POST (${scope}) -> tenants=${saved.tenants.length} employees=${Array.isArray(saved.employees) ? saved.employees.length : 0}`,
        );

        const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
        if (sbCfg) {
          void pushSupabaseSnapshot(sbCfg, saved);
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, version, state: saved }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Bad JSON' }));
      }
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, () => {
  const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
  console.log(
    `NexBill Shared Store API listening on http://localhost:${PORT} (127.0.0.1 & ::1) · Supabase: ${sbCfg ? 'configured' : 'local-only until .env set'}`,
  );
});
