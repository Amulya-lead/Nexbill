const fs = require('fs');
const path = require('path');

const { migrateStateSecretsNode } = require('./store-persistence.cjs');

const SCOPE_KEY = 'nexbill_primary_workspace';
const CLOUD_TIMEOUT_MS = 8000;
const CHUNK_SIZE = 200;
const BASE_BACKOFF_MS = 15_000;
const MAX_BACKOFF_MS = 300_000;

const cloudCircuit = {
  state: 'CLOSED', // CLOSED | OPEN | HALF_OPEN
  consecutiveFailures: 0,
  nextAttemptAt: 0,
  lastSuccessAt: null,
  lastError: null,
  totalPushes: 0,
};

function getCloudSyncTelemetry() {
  return {
    circuitState: cloudCircuit.state,
    consecutiveFailures: cloudCircuit.consecutiveFailures,
    nextRetryInSec:
      cloudCircuit.state === 'OPEN' && cloudCircuit.nextAttemptAt > Date.now()
        ? Math.ceil((cloudCircuit.nextAttemptAt - Date.now()) / 1000)
        : 0,
    lastSuccessAt: cloudCircuit.lastSuccessAt,
    lastError: cloudCircuit.lastError,
    totalPushes: cloudCircuit.totalPushes,
  };
}

function resetCloudCircuitBreaker() {
  cloudCircuit.state = 'CLOSED';
  cloudCircuit.consecutiveFailures = 0;
  cloudCircuit.nextAttemptAt = 0;
  cloudCircuit.lastError = null;
}

function recordCloudSuccess() {
  cloudCircuit.state = 'CLOSED';
  cloudCircuit.consecutiveFailures = 0;
  cloudCircuit.nextAttemptAt = 0;
  cloudCircuit.lastSuccessAt = new Date().toISOString();
  cloudCircuit.lastError = null;
  cloudCircuit.totalPushes += 1;
}

function recordCloudFailure(reason) {
  cloudCircuit.consecutiveFailures += 1;
  cloudCircuit.lastError = reason || 'Cloud request failed';
  // Open circuit on repeated transient or permission errors to protect quotas and throughput
  if (cloudCircuit.consecutiveFailures >= 2) {
    cloudCircuit.state = 'OPEN';
    const exponent = Math.min(4, cloudCircuit.consecutiveFailures - 2);
    const delayMs = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, exponent));
    cloudCircuit.nextAttemptAt = Date.now() + delayMs;
  }
}

function canAttemptCloudCall() {
  if (cloudCircuit.state !== 'OPEN') return true;
  if (Date.now() >= cloudCircuit.nextAttemptAt) {
    cloudCircuit.state = 'HALF_OPEN';
    return true;
  }
  return false;
}

function parseDotEnvFile(filePath) {
  const vars = {};
  try {
    if (!fs.existsSync(filePath)) return vars;
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      vars[key] = val;
    }
  } catch {
    // ignore malformed env
  }
  return vars;
}

function getSupabaseEnvConfig(projectRoot = path.resolve(__dirname, '..')) {
  const candidates = [
    projectRoot,
    process.cwd(),
    typeof process.resourcesPath === 'string' ? process.resourcesPath : '',
    path.dirname(process.execPath),
    path.resolve(path.dirname(process.execPath), '..'),
    path.resolve(path.dirname(process.execPath), '..', '..'),
  ].filter(Boolean);

  let mergedEnv = {};
  for (const dir of candidates) {
    const envMain = parseDotEnvFile(path.join(dir, '.env'));
    const envLocal = parseDotEnvFile(path.join(dir, '.env.local'));
    mergedEnv = { ...envMain, ...envLocal, ...mergedEnv };
  }

  const url = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    mergedEnv.SUPABASE_URL ||
    mergedEnv.VITE_SUPABASE_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const anonKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    mergedEnv.SUPABASE_SERVICE_ROLE_KEY ||
    mergedEnv.SUPABASE_ANON_KEY ||
    mergedEnv.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();

  if (!url || !anonKey || url.includes('YOUR_PROJECT_REF')) {
    return null;
  }
  return { url, anonKey };
}

function makeHeaders(anonKey, extra = {}) {
  return {
    apikey: anonKey,
    Authorization: `Bearer ${anonKey}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

function createTimeoutSignal(ms = CLOUD_TIMEOUT_MS) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  if (timer && typeof timer.unref === 'function') timer.unref();
  return ac.signal;
}

async function pullSupabaseSnapshot(config) {
  if (!config || !canAttemptCloudCall()) return null;
  try {
    const endpoint = `${config.url}/rest/v1/nexbill_store_sync?scope_key=eq.${SCOPE_KEY}&select=state_json,version`;
    const res = await fetch(endpoint, {
      headers: makeHeaders(config.anonKey),
      signal: createTimeoutSignal(CLOUD_TIMEOUT_MS),
    });
    if (!res.ok) {
      recordCloudFailure(`HTTP ${res.status}`);
      return null;
    }
    const rows = await res.json();
    const row = Array.isArray(rows) ? rows[0] : null;
    recordCloudSuccess();
    if (!row || !row.state_json || !Array.isArray(row.state_json.tenants)) return null;
    return {
      version: typeof row.version === 'number' ? row.version : Date.now(),
      state: row.state_json,
    };
  } catch (err) {
    recordCloudFailure(err instanceof Error ? err.message : 'Network error');
    return null;
  }
}

async function upsertRowsChunked(config, table, rows) {
  if (!rows || !rows.length) return;
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    try {
      await fetch(`${config.url}/rest/v1/${table}?on_conflict=id`, {
        method: 'POST',
        headers: makeHeaders(config.anonKey, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify(chunk),
        signal: createTimeoutSignal(CLOUD_TIMEOUT_MS),
      });
    } catch {
      // Non-fatal background table mirror chunk error
    }
  }
}

async function pushSupabaseSnapshot(config, rawState) {
  if (!config || !rawState || !Array.isArray(rawState.tenants)) return false;
  if (!canAttemptCloudCall()) return false;
  const state = migrateStateSecretsNode(rawState);
  try {
    const nextVersion = Date.now();
    const res = await fetch(`${config.url}/rest/v1/nexbill_store_sync?on_conflict=scope_key`, {
      method: 'POST',
      headers: makeHeaders(config.anonKey, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify({
        scope_key: SCOPE_KEY,
        state_json: state,
        version: nextVersion,
        updated_at: new Date().toISOString(),
      }),
      signal: createTimeoutSignal(CLOUD_TIMEOUT_MS),
    });
    if (!res.ok) {
      recordCloudFailure(`HTTP ${res.status}`);
      return false;
    }

    await Promise.all([
      upsertRowsChunked(
        config,
        'nexbill_tenants',
        (state.tenants || []).map((t) => ({
          id: t.id,
          name: t.name,
          legal_name: t.legalName,
          gstin: t.gstin,
          plan: t.plan,
          city: t.city,
          manager_approval_pin: t.managerApprovalPin,
        })),
      ),
      upsertRowsChunked(
        config,
        'nexbill_branches',
        (state.branches || []).map((b) => ({
          id: b.id,
          tenant_id: b.tenantId,
          code: b.code,
          name: b.name,
          address: b.address,
          gateway_host: b.gatewayHost,
          active_counters: b.activeCounters,
        })),
      ),
      upsertRowsChunked(
        config,
        'nexbill_employees',
        (state.employees || []).map((e) => ({
          id: e.id,
          tenant_id: e.tenantId,
          branch_id: e.branchId,
          name: e.name,
          email: e.email ?? null,
          password: e.password ?? null,
          shift_pin: e.shiftPin ?? null,
          role: e.role,
          shift_code: e.shiftCode,
          max_discount_pct: e.maxDiscountPct,
          offline_pin_authorized: e.offlinePinAuthorized,
          shift_opened_at: e.shiftOpenedAt,
          opening_float_paise: e.openingFloatPaise,
        })),
      ),
      upsertRowsChunked(
        config,
        'nexbill_products',
        (state.products || []).map((p) => ({
          id: p.id,
          tenant_id: p.tenantId,
          branch_id: p.branchId,
          sku: p.sku,
          barcode: p.barcode,
          name: p.name,
          category: p.category,
          unit: p.unit,
          hsn_code: p.hsnCode,
          gst_rate_pct: p.gstRatePct,
          mrp_paise: p.mrpPaise,
          selling_price_paise: p.sellingPricePaise,
          cost_price_paise: p.costPricePaise,
          price_version: p.priceVersion,
          stock_qty: p.stockQty,
          reorder_level: p.reorderLevel,
          batch_no: p.batchNo,
          expiry_date: p.expiryDate,
          supplier_id: p.supplierId,
          image_url: p.imageUrl ?? null,
        })),
      ),
      upsertRowsChunked(
        config,
        'nexbill_sales',
        (state.invoices || []).slice(0, 400).map((inv) => ({
          id: inv.id,
          tenant_id: inv.tenantId,
          branch_id: inv.branchId,
          counter_id: inv.counterId,
          invoice_number: inv.invoiceNumber,
          idempotency_key: inv.idempotencyKey,
          cashier_id: inv.cashierId,
          cashier_name: inv.cashierName,
          customer_phone: inv.customerPhone ?? null,
          taxable_total_paise: inv.taxableTotalPaise,
          cgst_total_paise: inv.cgstTotalPaise,
          sgst_total_paise: inv.sgstTotalPaise,
          grand_total_paise: inv.grandTotalPaise,
          payment_method: inv.payment.method,
          payment_status: inv.payment.status,
          status: inv.status,
          created_offline: inv.createdOffline,
          lines_json: inv.lines,
          created_at: inv.createdAt,
        })),
      ),
      upsertRowsChunked(
        config,
        'nexbill_stock_ledger',
        (state.stockLedger || []).slice(0, 200).map((l) => ({
          id: l.id,
          tenant_id: l.tenantId,
          branch_id: l.branchId,
          product_id: pIdOrEmpty(l.productId),
          sku: l.sku,
          product_name: l.productName,
          delta_qty: l.deltaQty,
          balance_after: l.balanceAfter,
          reason: l.reason,
          reference_id: l.referenceId,
          actor_name: l.actorName,
          created_at: l.createdAt,
        })),
      ),
    ]);
    recordCloudSuccess();
    return true;
  } catch (err) {
    recordCloudFailure(err instanceof Error ? err.message : 'Network error');
    return false;
  }
}

function pIdOrEmpty(id) {
  return typeof id === 'string' ? id : '';
}

module.exports = {
  getSupabaseEnvConfig,
  pullSupabaseSnapshot,
  pushSupabaseSnapshot,
  getCloudSyncTelemetry,
  resetCloudCircuitBreaker,
};
