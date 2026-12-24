import type { NexBillState } from './types';

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

const DEFAULT_SCOPE_KEY = 'nexbill_primary_workspace';

export function getEnvSupabaseConfig(): SupabaseConfig | null {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const url = (metaEnv?.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const anonKey = (metaEnv?.VITE_SUPABASE_ANON_KEY ?? '').trim();
  if (!url || !anonKey || url.includes('YOUR_PROJECT_REF')) {
    return null;
  }
  return { url, anonKey };
}

function makeHeaders(anonKey: string, extra?: Record<string, string>): Record<string, string> {
  return {
    apikey: anonKey,
    Authorization: `Bearer ${anonKey}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

export async function pullStateFromSupabase(
  config: SupabaseConfig,
): Promise<{ version: number; state: NexBillState } | null> {
  try {
    const endpoint = `${config.url}/rest/v1/nexbill_store_sync?scope_key=eq.${encodeURIComponent(
      DEFAULT_SCOPE_KEY,
    )}&select=state_json,version`;
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: makeHeaders(config.anonKey),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{ state_json?: unknown; version?: number }>;
    const row = rows[0];
    if (!row || !row.state_json || typeof row.state_json !== 'object') return null;
    const candidate = row.state_json as NexBillState;
    if (!Array.isArray(candidate.tenants) || !Array.isArray(candidate.products)) return null;
    return {
      version: typeof row.version === 'number' ? row.version : Date.now(),
      state: candidate,
    };
  } catch {
    return null;
  }
}

async function upsertTableRows(
  config: SupabaseConfig,
  table: string,
  rows: Record<string, unknown>[],
): Promise<boolean> {
  if (!rows.length) return true;
  try {
    const res = await fetch(`${config.url}/rest/v1/${table}?on_conflict=id`, {
      method: 'POST',
      headers: makeHeaders(config.anonKey, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify(rows),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function unionById<T extends { id: string; createdAt?: string; status?: string }>(
  primary: T[] | undefined,
  secondary: T[] | undefined,
  preferReviewedStatus = false,
): T[] {
  const map = new Map<string, T>();
  for (const item of secondary ?? []) {
    if (item?.id) map.set(item.id, item);
  }
  for (const item of primary ?? []) {
    if (!item?.id) continue;
    const prev = map.get(item.id);
    if (preferReviewedStatus && prev?.status === 'REVIEWED' && item.status === 'OPEN') {
      map.set(item.id, { ...item, status: 'REVIEWED' });
    } else {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    const ta = a.createdAt ? Date.parse(a.createdAt) || 0 : 0;
    const tb = b.createdAt ? Date.parse(b.createdAt) || 0 : 0;
    return tb - ta;
  });
}

export async function pushStateToSupabase(
  config: SupabaseConfig,
  nextState: NexBillState,
  scope: 'retail' | 'admin',
): Promise<{ ok: boolean; version?: number; state?: NexBillState }> {
  try {
    // Pull existing cloud snapshot first to preserve the opposite portal's authority & append-only logs
    const remote = await pullStateFromSupabase(config);
    let merged = nextState;
    if (remote?.state) {
      const mergedInvoices = unionById(
        scope === 'retail' ? nextState.invoices : remote.state.invoices,
        scope === 'retail' ? remote.state.invoices : nextState.invoices,
      );
      const mergedReturns = unionById(
        scope === 'retail' ? nextState.returns : remote.state.returns,
        scope === 'retail' ? remote.state.returns : nextState.returns,
      );
      const mergedAudit = unionById(nextState.auditEvents, remote.state.auditEvents);
      const mergedAlerts = unionById(nextState.riskAlerts, remote.state.riskAlerts, true);
      const mergedDamaged = unionById(nextState.damagedReports, remote.state.damagedReports);
      const mergedRefundApps = unionById(
        scope === 'retail' ? nextState.refundApplications : remote.state.refundApplications,
        scope === 'retail' ? remote.state.refundApplications : nextState.refundApplications,
      );

      if (scope === 'admin') {
        merged = {
          ...remote.state,
          platformAdmin: nextState.platformAdmin ?? remote.state.platformAdmin,
          tenants: nextState.tenants,
          branches: nextState.branches,
          employees: nextState.employees,
          invoices: mergedInvoices,
          returns: mergedReturns,
          refundApplications: mergedRefundApps,
          auditEvents: mergedAudit,
          riskAlerts: mergedAlerts,
          damagedReports: mergedDamaged,
          sequenceCounters: {
            ...nextState.sequenceCounters,
            ...remote.state.sequenceCounters,
          },
        };
      } else if (remote.state.tenants.length > 0) {
        merged = {
          ...nextState,
          platformAdmin: remote.state.platformAdmin ?? nextState.platformAdmin,
          tenants: remote.state.tenants,
          branches: remote.state.branches,
          employees: remote.state.employees,
          invoices: mergedInvoices,
          returns: mergedReturns,
          refundApplications: mergedRefundApps,
          auditEvents: mergedAudit,
          riskAlerts: mergedAlerts,
          damagedReports: mergedDamaged,
        };
      }
    }

    const nextVersion = Math.max((remote?.version ?? 0) + 1, Date.now());
    const syncRes = await fetch(
      `${config.url}/rest/v1/nexbill_store_sync?on_conflict=scope_key`,
      {
        method: 'POST',
        headers: makeHeaders(config.anonKey, {
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify({
          scope_key: DEFAULT_SCOPE_KEY,
          state_json: merged,
          version: nextVersion,
          updated_at: new Date().toISOString(),
        }),
      },
    );
    if (!syncRes.ok) return { ok: false };

    // Sync normalized relational tables in parallel so Supabase Table Editor shows live SQL rows
    await Promise.all([
      upsertTableRows(
        config,
        'nexbill_tenants',
        merged.tenants.map((t) => ({
          id: t.id,
          name: t.name,
          legal_name: t.legalName,
          gstin: t.gstin,
          plan: t.plan,
          city: t.city,
          manager_approval_pin: t.managerApprovalPin,
        })),
      ),
      upsertTableRows(
        config,
        'nexbill_branches',
        merged.branches.map((b) => ({
          id: b.id,
          tenant_id: b.tenantId,
          code: b.code,
          name: b.name,
          address: b.address,
          gateway_host: b.gatewayHost,
          active_counters: b.activeCounters,
        })),
      ),
      upsertTableRows(
        config,
        'nexbill_employees',
        merged.employees.map((e) => ({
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
      upsertTableRows(
        config,
        'nexbill_products',
        merged.products.map((p) => ({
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
      upsertTableRows(
        config,
        'nexbill_sales',
        merged.invoices.map((inv) => ({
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
      upsertTableRows(
        config,
        'nexbill_stock_ledger',
        merged.stockLedger.slice(0, 100).map((l) => ({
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

    return { ok: true, version: nextVersion, state: merged };
  } catch {
    return { ok: false };
  }
}
