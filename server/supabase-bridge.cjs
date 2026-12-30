const fs = require('fs');
const path = require('path');

const { migrateStateSecretsNode } = require('./store-persistence.cjs');

const SCOPE_KEY = 'nexbill_primary_workspace';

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

async function pullSupabaseSnapshot(config) {
  if (!config) return null;
  try {
    const endpoint = `${config.url}/rest/v1/nexbill_store_sync?scope_key=eq.${SCOPE_KEY}&select=state_json,version`;
    const res = await fetch(endpoint, { headers: makeHeaders(config.anonKey) });
    if (!res.ok) return null;
    const rows = await res.json();
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row || !row.state_json || !Array.isArray(row.state_json.tenants)) return null;
    return {
      version: typeof row.version === 'number' ? row.version : Date.now(),
      state: row.state_json,
    };
  } catch {
    return null;
  }
}

async function upsertRows(config, table, rows) {
  if (!rows || !rows.length) return;
  try {
    await fetch(`${config.url}/rest/v1/${table}?on_conflict=id`, {
      method: 'POST',
      headers: makeHeaders(config.anonKey, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify(rows),
    });
  } catch {
    // ignore background table mirror errors while offline
  }
}

async function pushSupabaseSnapshot(config, rawState) {
  if (!config || !rawState || !Array.isArray(rawState.tenants)) return false;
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
    });
    if (!res.ok) return false;

    await Promise.all([
      upsertRows(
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
      upsertRows(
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
      upsertRows(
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
      upsertRows(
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
      upsertRows(
        config,
        'nexbill_sales',
        (state.invoices || []).map((inv) => ({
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
      upsertRows(
        config,
        'nexbill_stock_ledger',
        (state.stockLedger || []).slice(0, 100).map((l) => ({
          id: l.id,
          tenant_id: l.tenantId,
          branch_id: l.branchId,
          product_id: l.productId,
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
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  getSupabaseEnvConfig,
  pullSupabaseSnapshot,
  pushSupabaseSnapshot,
};
