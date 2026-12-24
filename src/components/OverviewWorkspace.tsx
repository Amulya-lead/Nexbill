import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Cloud,
  CloudOff,
  IndianRupee,
  Layers,
  Package,
  RefreshCw,
  ShieldCheck,
  ShoppingCart,
} from 'lucide-react';
import { formatINR } from '../core/money';
import type { NexBillState } from '../core/types';
import { RETAIL_PROVERBS } from './NexBillBrand';

export type WorkspaceTab =
  | 'overview'
  | 'pos'
  | 'inventory'
  | 'payments'
  | 'offline'
  | 'reports';

interface OverviewWorkspaceProps {
  state: NexBillState;
  onNavigate: (tab: WorkspaceTab) => void;
}

export const OverviewWorkspace: React.FC<OverviewWorkspaceProps> = ({
  state,
  onNavigate,
}) => {
  const [proverbIndex, setProverbIndex] = useState(0);
  const [breakdownView, setBreakdownView] = useState<'payments' | 'gst'>('payments');

  const tenant = state.tenants.find((t) => t.id === state.activeTenantId)!;
  const branch = state.branches.find((b) => b.id === state.activeBranchId)!;

  const tenantInvoices = state.invoices.filter((i) => i.tenantId === state.activeTenantId);
  const branchProducts = state.products.filter(
    (p) => p.tenantId === state.activeTenantId && p.branchId === state.activeBranchId,
  );
  const pendingOutbox = state.syncOutbox.filter(
    (e) => e.tenantId === state.activeTenantId && e.status === 'PENDING_OUTBOX',
  );
  const openAlerts = state.riskAlerts.filter(
    (r) => r.tenantId === state.activeTenantId && r.status === 'OPEN',
  );
  const pendingApprovals = state.approvals.filter(
    (a) => a.tenantId === state.activeTenantId && a.status === 'PENDING',
  );
  const lowStockProducts = branchProducts.filter((p) => p.stockQty <= p.reorderLevel);

  const totalRevenuePaise = tenantInvoices.reduce((acc, inv) => acc + inv.grandTotalPaise, 0);
  const totalGstPaise = tenantInvoices.reduce(
    (acc, inv) => acc + inv.cgstTotalPaise + inv.sgstTotalPaise,
    0,
  );
  const pendingPayments = tenantInvoices.filter(
    (inv) => inv.payment.status === 'PENDING_RECONCILIATION',
  );

  const paymentMix = useMemo(() => {
    let cash = 0;
    let upi = 0;
    let card = 0;
    for (const inv of tenantInvoices) {
      if (inv.payment.method === 'CASH') cash += inv.grandTotalPaise;
      else if (inv.payment.method === 'UPI_RAZORPAY') upi += inv.grandTotalPaise;
      else card += inv.grandTotalPaise;
    }
    const maxTotal = Math.max(1, cash + upi + card);
    return {
      cash,
      upi,
      card,
      hasData: cash + upi + card > 0,
      cashPct: Math.round((cash / maxTotal) * 100),
      upiPct: Math.round((upi / maxTotal) * 100),
      cardPct: Math.round((card / maxTotal) * 100),
    };
  }, [tenantInvoices]);

  const gstSlabMix = useMemo(() => {
    const slabs: Record<0 | 5 | 12 | 18, { taxable: number; gst: number }> = {
      0: { taxable: 0, gst: 0 },
      5: { taxable: 0, gst: 0 },
      12: { taxable: 0, gst: 0 },
      18: { taxable: 0, gst: 0 },
    };
    for (const inv of tenantInvoices) {
      for (const line of inv.lines) {
        slabs[line.gstRatePct].taxable += line.taxablePaise;
        slabs[line.gstRatePct].gst += line.totalGstPaise;
      }
    }
    const maxTaxable = Math.max(
      1,
      slabs[0].taxable + slabs[5].taxable + slabs[12].taxable + slabs[18].taxable,
    );
    return ([0, 5, 12, 18] as const).map((rate) => ({
      rate,
      taxable: slabs[rate].taxable,
      gst: slabs[rate].gst,
      pct: Math.round((slabs[rate].taxable / maxTaxable) * 100),
    }));
  }, [tenantInvoices]);

  const currentProverb = RETAIL_PROVERBS[proverbIndex % RETAIL_PROVERBS.length];
  const isOnline = state.networkMode === 'ONLINE';

  return (
    <div className="space-y-6">
      {/* Clean Editorial Branch Strip */}
      <section className="nex-panel px-6 py-5 border-l-[3px] border-l-[#B84A24]">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-3xl space-y-2.5">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#4E5968]">
              <span className="text-[#B84A24]">{tenant.name}</span>
              <span>·</span>
              <span>{branch.name}</span>
              <span>·</span>
              <span className="font-mono-num">{branch.activeCounters} counter(s)</span>
            </div>

            <blockquote className="flex items-start justify-between gap-4">
              <div key={proverbIndex} className="animate-proverb-swap">
                <p className="font-serif-editorial italic text-lg md:text-[1.3rem] leading-snug text-[#0D1520]">
                  “{currentProverb.quote}”
                </p>
                <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#4E5968]">
                  — {currentProverb.attribution}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProverbIndex((i) => i + 1)}
                title="Cycle merchant proverb"
                className="shrink-0 rounded-md border border-[#e4ddd4] bg-[#FAF8F5] p-2 text-[#4E5968] hover:border-[#B84A24] hover:text-[#B84A24] transition-colors cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </blockquote>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('pos')}
            className="btn-terracotta inline-flex items-center justify-center gap-2 rounded-md px-5 py-2.5 text-xs font-semibold shrink-0 cursor-pointer"
          >
            <ShoppingCart className="h-4 w-4" />
            Open Billing Counter
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </section>

      {/* Architectural KPI Grid */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="nex-panel nex-panel-hover p-5 animate-card-enter">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647188]">
              Store Sales Today
            </span>
            <span className="rounded-lg bg-[#fff2e8] p-2 text-[#bf430a]">
              <IndianRupee className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-mono-num text-2xl font-bold text-[#071226]">
            {formatINR(totalRevenuePaise)}
          </p>
          <p className="mt-1.5 text-xs text-[#5d6b83]">
            Across {tenantInvoices.length} completed bill(s)
          </p>
        </div>

        <div className="nex-panel nex-panel-hover p-5 animate-card-enter delay-100">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647188]">
              GST Collected
            </span>
            <span className="rounded-lg bg-[#eef3fc] p-2 text-[#1956c7]">
              <Layers className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-mono-num text-2xl font-bold text-[#071226]">
            {formatINR(totalGstPaise)}
          </p>
          <p className="mt-1.5 text-xs text-[#5d6b83]">
            GSTIN <span className="font-mono-num font-medium">{tenant.gstin}</span>
          </p>
        </div>

        <div className="nex-panel nex-panel-hover p-5 animate-card-enter delay-200">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647188]">
              Low Stock Watch
            </span>
            <span className="rounded-lg bg-[#fef3c7] p-2 text-[#b45309]">
              <Package className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-mono-num text-2xl font-bold text-[#071226]">
            {lowStockProducts.length}{' '}
            <span className="text-sm font-normal text-[#647188]">
              / {branchProducts.length} items
            </span>
          </p>
          <p className="mt-1.5 text-xs text-[#5d6b83]">
            {branchProducts.length === 0
              ? 'Add products in Products & Stock'
              : lowStockProducts.length > 0
                ? `Restock soon: ${lowStockProducts[0]?.name.slice(0, 24)}`
                : 'All shelf items comfortably stocked'}
          </p>
        </div>

        <div className="nex-panel nex-panel-hover p-5 animate-card-enter delay-300">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647188]">
              Items Needing Review
            </span>
            <span
              className={`rounded-lg p-2 ${
                openAlerts.length > 0 || pendingPayments.length > 0
                  ? 'bg-[#fef2f2] text-[#b91c1c]'
                  : 'bg-[#ecfdf5] text-[#157f5c]'
              }`}
            >
              <ShieldCheck className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-mono-num text-2xl font-bold text-[#071226]">
            {openAlerts.length + pendingApprovals.length}{' '}
            <span className="text-sm font-normal text-[#647188]">items</span>
          </p>
          <p className="mt-1.5 text-xs text-[#5d6b83]">
            {pendingOutbox.length} waiting to sync · {pendingPayments.length} UPI check(s)
          </p>
        </div>
      </section>

      {/* Interactive Sales & GST Distribution + Branch Readiness */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="nex-panel p-6 lg:col-span-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[#bf430a]" />
              <h2 className="font-display text-base font-bold text-[#071226]">
                Revenue Breakdown
              </h2>
            </div>

            <div className="inline-flex rounded-lg border border-[#e4dcd3] bg-[#f8f5f0] p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setBreakdownView('payments')}
                className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                  breakdownView === 'payments'
                    ? 'bg-white text-[#071226] shadow-xs'
                    : 'text-[#647188] hover:text-[#071226]'
                }`}
              >
                Tender Mix
              </button>
              <button
                type="button"
                onClick={() => setBreakdownView('gst')}
                className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                  breakdownView === 'gst'
                    ? 'bg-white text-[#071226] shadow-xs'
                    : 'text-[#647188] hover:text-[#071226]'
                }`}
              >
                GST Slabs
              </button>
            </div>
          </div>

          {breakdownView === 'payments' ? (
            <div className="space-y-3.5 pt-1">
              {/* Proportional Stacked Composition Strip */}
              <div className="h-2.5 w-full overflow-hidden rounded-md bg-[#f1eae2] flex">
                {paymentMix.hasData ? (
                  <>
                    <div
                      className="h-full bg-[#bf430a] transition-all duration-500"
                      style={{ width: `${paymentMix.cashPct}%` }}
                      title={`Cash ${paymentMix.cashPct}%`}
                    />
                    <div
                      className="h-full bg-[#1956c7] transition-all duration-500"
                      style={{ width: `${paymentMix.upiPct}%` }}
                      title={`UPI ${paymentMix.upiPct}%`}
                    />
                    <div
                      className="h-full bg-[#157f5c] transition-all duration-500"
                      style={{ width: `${paymentMix.cardPct}%` }}
                      title={`Card ${paymentMix.cardPct}%`}
                    />
                  </>
                ) : null}
              </div>

              {[
                { label: 'Cash Drawer', amount: paymentMix.cash, pct: paymentMix.cashPct, color: 'bg-[#bf430a]' },
                { label: 'UPI / QR Digital', amount: paymentMix.upi, pct: paymentMix.upiPct, color: 'bg-[#1956c7]' },
                { label: 'Card POS', amount: paymentMix.card, pct: paymentMix.cardPct, color: 'bg-[#157f5c]' },
              ].map((row) => (
                <div key={row.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-2 font-medium text-[#3f5273]">
                      <span className={`h-2 w-2 rounded-xs ${row.color}`} />
                      {row.label}
                    </span>
                    <span className="font-mono-num font-bold text-[#071226]">
                      {formatINR(row.amount)} ({row.pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-sm bg-[#f1eae2]">
                    <div
                      className={`h-full ${row.color} transition-all duration-500`}
                      style={{ width: `${row.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-3 pt-1">
              {gstSlabMix.map((slab) => (
                <div key={slab.rate} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#3f5273]">
                      {slab.rate}% GST Slab
                    </span>
                    <span className="font-mono-num font-semibold text-[#071226]">
                      {formatINR(slab.taxable)} base ·{' '}
                      <span className="text-[#bf430a]">{formatINR(slab.gst)} tax</span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-sm bg-[#f1eae2]">
                    <div
                      className="h-full bg-[#071226] transition-all duration-500"
                      style={{ width: `${slab.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="nex-panel p-6 lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-[#071226]">
                Store Readiness
              </h2>
              <p className="text-xs text-[#5d6b83]">
                Live in-store stock locks and local persistence status
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('offline')}
              className="text-xs font-semibold text-[#bf430a] hover:underline cursor-pointer"
            >
              View sync queue →
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div className="rounded-xl border border-[#e4dcd3] bg-[#faf7f2] p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#9b3509]">
                  In-Store Counters
                </span>
                <span className="rounded-md bg-[#ecfdf5] px-2 py-0.5 text-[10px] font-bold text-[#157f5c]">
                  Active
                </span>
              </div>
              <p className="mt-2 font-display font-bold text-[#071226]">
                {branch.activeCounters} Counters ({state.activeCounterId})
              </p>
              <p className="mt-1 text-xs text-[#5d6b83]">
                Atomic stock validation prevents overselling across counters.
              </p>
            </div>

            <div
              className={`rounded-xl border p-4 ${
                isOnline ? 'border-[#d3e2f5] bg-[#f4f8fe]' : 'border-[#f1bca0] bg-[#fff5ef]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#1956c7]">
                  Cloud Sync
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                    isOnline ? 'bg-[#e6f0ff] text-[#1956c7]' : 'bg-[#fef2f2] text-[#b91c1c]'
                  }`}
                >
                  {isOnline ? <Cloud className="h-3 w-3" /> : <CloudOff className="h-3 w-3" />}
                  {isOnline ? 'Connected' : 'Offline Mode'}
                </span>
              </div>
              <p className="mt-2 font-display font-bold text-[#071226]">
                {isOnline ? 'All Systems Online' : 'Saving Safely Locally'}
              </p>
              <p className="mt-1 text-xs text-[#5d6b83]">
                {pendingOutbox.length === 0
                  ? 'All bills synchronized cleanly.'
                  : `${pendingOutbox.length} bill(s) waiting for upload.`}
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* Recent Bills & Approvals */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="nex-panel p-6 lg:col-span-7">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-base font-bold text-[#071226]">
              Recent Customer Bills
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('payments')}
              className="text-xs font-semibold text-[#bf430a] hover:underline cursor-pointer"
            >
              View payments & returns →
            </button>
          </div>

          {tenantInvoices.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#dfd6cc] bg-[#faf7f2] py-10 px-4 text-center">
              <ShoppingCart className="mx-auto h-7 w-7 text-[#bf430a]/60" />
              <p className="mt-2 text-sm font-semibold text-[#071226]">No Bills Recorded Yet</p>
              <p className="mt-1 text-xs text-[#647188]">
                Completed bills from your counters will appear here in real time.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#eee7df] rounded-xl border border-[#e4dcd3] bg-white">
              {tenantInvoices.slice(0, 5).map((inv) => (
                <div
                  key={inv.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-num text-xs font-bold text-[#071226]">
                        {inv.invoiceNumber}
                      </span>
                      <span className="rounded bg-[#f1eae4] px-2 py-0.5 text-[10px] font-semibold text-[#5d6b83]">
                        {inv.counterId}
                      </span>
                      {inv.createdOffline && (
                        <span className="rounded bg-[#fff1e6] px-2 py-0.5 text-[10px] font-semibold text-[#bf430a]">
                          Billed Offline
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-[#647188]">
                      {inv.cashierName} · {inv.lines.length} item(s) ·{' '}
                      {inv.payment.method === 'CASH'
                        ? 'Cash'
                        : inv.payment.method === 'UPI_RAZORPAY'
                          ? 'UPI'
                          : 'Card'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono-num text-sm font-bold text-[#071226]">
                      {formatINR(inv.grandTotalPaise)}
                    </p>
                    <span
                      className={`inline-block mt-0.5 rounded px-2 py-0.5 text-[10px] font-bold ${
                        inv.payment.status === 'VERIFIED'
                          ? 'bg-[#ecfdf5] text-[#157f5c]'
                          : inv.payment.status === 'PENDING_RECONCILIATION'
                            ? 'bg-[#fef3c7] text-[#b45309]'
                            : 'bg-[#fef2f2] text-[#b91c1c]'
                      }`}
                    >
                      {inv.payment.status === 'VERIFIED'
                        ? 'Paid'
                        : inv.payment.status === 'PENDING_RECONCILIATION'
                          ? 'Awaiting Confirmation'
                          : 'Unpaid'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="nex-panel p-6 lg:col-span-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-base font-bold text-[#071226]">
              Manager Approvals & Alerts
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('payments')}
              className="text-xs font-semibold text-[#bf430a] hover:underline cursor-pointer"
            >
              Open queue →
            </button>
          </div>
          <div className="space-y-3">
            {openAlerts.length === 0 && pendingApprovals.length === 0 ? (
              <div className="rounded-xl border border-[#d6ede2] bg-[#f4fbf7] p-5 text-center">
                <CheckCircle2 className="mx-auto h-7 w-7 text-[#157f5c]" />
                <p className="mt-2 text-sm font-semibold text-[#071226]">Everything Looks Calm</p>
                <p className="mt-1 text-xs text-[#5d6b83]">
                  No pending discount approvals or unusual billing alerts right now.
                </p>
              </div>
            ) : (
              <>
                {openAlerts.slice(0, 2).map((alert) => (
                  <div
                    key={alert.id}
                    className="rounded-xl border border-[#f5d2b8] bg-[#fff7f1] p-3.5"
                  >
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-[#bf430a] shrink-0" />
                      <span className="text-xs font-bold text-[#9b3509]">{alert.title}</span>
                    </div>
                    <p className="mt-1 text-xs text-[#5d6b83] leading-relaxed">{alert.detail}</p>
                  </div>
                ))}
                {pendingApprovals.slice(0, 2).map((apr) => (
                  <div
                    key={apr.id}
                    className="rounded-xl border border-[#dbe4f3] bg-[#f5f8fd] p-3.5"
                  >
                    <p className="text-xs font-bold text-[#071226]">
                      Discount Approval Needed · {apr.requestedPctOrAmount}
                    </p>
                    <p className="mt-1 text-xs text-[#5d6b83]">{apr.summary}</p>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
