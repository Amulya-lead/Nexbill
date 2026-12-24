const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.NEXBILL_STORE_PORT || 4310);

function getSharedStoreFilePath() {
  const baseAppData =
    process.env.APPDATA ||
    path.join(process.env.USERPROFILE || process.env.HOME || process.cwd(), 'AppData', 'Roaming');
  return path.join(baseAppData, 'NexBill-Shared-Store', 'nexbill-store.json');
}

function readStoreSafe() {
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
  const tmp = `${filePath}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(stateObj, null, 2), 'utf8');
  try {
    fs.renameSync(tmp, filePath);
  } catch {
    fs.copyFileSync(tmp, filePath);
    try {
      fs.unlinkSync(tmp);
    } catch {
      // ignore cleanup
    }
  }
}

let version = Date.now();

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

  if (req.url === '/api/health' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, version, storePath: getSharedStoreFilePath() }));
    return;
  }

  if (req.url === '/api/state' && req.method === 'GET') {
    const state = readStoreSafe();
    let fileStamp = version;
    try {
      const fp = getSharedStoreFilePath();
      if (fs.existsSync(fp)) {
        fileStamp = Math.max(version, Math.trunc(fs.statSync(fp).mtimeMs));
      }
    } catch {
      // ignore
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ version: fileStamp, state }));
    return;
  }

  if (req.url === '/api/state' && req.method === 'POST') {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const nextState = body?.state;
        if (!nextState || !Array.isArray(nextState.tenants) || !Array.isArray(nextState.products)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'Invalid NexBill state payload' }));
          return;
        }
        writeStoreAtomic(nextState);
        version = Math.max(version + 1, Date.now());
        console.log(
          `[store-api] POST /api/state -> tenants=${nextState.tenants.length} employees=${Array.isArray(nextState.employees) ? nextState.employees.length : 0}`,
        );
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, version }));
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
  console.log(`NexBill Shared Store API listening on http://localhost:${PORT} (127.0.0.1 & ::1)`);
});
