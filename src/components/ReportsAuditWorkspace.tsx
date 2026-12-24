import React, { useMemo, useState } from 'react';
import { Download, FileCheck2, History, Search, Users } from 'lucide-react';
import { formatINR } from '../core/money';
import type { NexBillState } from '../core/types';

interface ReportsAuditWorkspaceProps {
  state: NexBillState;
}

export const ReportsAuditWorkspace: React.FC<ReportsAuditWorkspaceProps> = ({ state }) => {
  const [countedCashRupees, setCountedCashRupees] = useState('');
  const [auditSearch, setAuditSearch] = useState('');
  const [exportMsg, setExportMsg] = useState<string | null>(null);

  const tenantInvoices = state.invoices.filter((i) => i.tenantId === state.activeTenantId);
  const tenantEmployees = state.employees.filter((e) => e.tenantId === state.activeTenantId);
  const tenantAudits = state.auditEvents.filter((a) => a.tenantId === state.activeTenantId);
  const filteredAudits = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return tenantAudits;
    return tenantAudits.filter(
      (a) =>
        a.entityRef.toLowerCase().includes(q) ||
        a.actorName.toLowerCase().includes(q) ||
        a.detail.toLowerCase().includes(q),
    );
  }, [tenantAudits, auditSearch]);

  const gstBreakdown = useMemo(() => {
    const slabs: Record<number, { taxablePaise: number; cgstPaise: number; sgstPaise: number }> = {
      0: { taxablePaise: 0, cgstPaise: 0, sgstPaise: 0 },
      5: { taxablePaise: 0, cgstPaise: 0, sgstPaise: 0 },
      12: { taxablePaise: 0, cgstPaise: 0, sgstPaise: 0 },
      18: { taxablePaise: 0, cgstPaise: 0, sgstPaise: 0 },
    };
    for (const inv of tenantInvoices) {
      for (const line of inv.lines) {
        const bucket = slabs[line.gstRatePct];
        if (bucket) {
          bucket.taxablePaise += line.taxablePaise;
          bucket.cgstPaise += line.cgstPaise;
          bucket.sgstPaise += line.sgstPaise;
        }
      }
    }
    return slabs;
  }, [tenantInvoices]);

  const openingFloatPaise = tenantEmployees.reduce((sum, e) => sum + e.openingFloatPaise, 0);
  const cashSalesPaise = tenantInvoices
    .filter((i) => i.payment.method === 'CASH' && i.payment.status === 'VERIFIED')
    .reduce((sum, i) => sum + i.grandTotalPaise, 0);
  const cashRefundsPaise = state.returns
    .filter((r) => r.tenantId === state.activeTenantId && r.refundMethod === 'CASH')
    .reduce((sum, r) => sum + r.totalRefundPaise, 0);
  const expectedDrawerPaise = openingFloatPaise + cashSalesPaise - cashRefundsPaise;
  const countedPaise = countedCashRupees.trim()
    ? Math.round(Number(countedCashRupees) * 100)
    : expectedDrawerPaise;
  const variancePaise = countedPaise - expectedDrawerPaise;

  const handleExportBillsCsv = () => {
    if (!tenantInvoices.length) {
      setExportMsg('No completed bills to export yet.');
      return;
    }
    const headers = [
      'InvoiceNumber',
      'Date',
      'Counter',
      'Cashier',
      'PaymentMethod',
      'PaymentStatus',
      'Taxable_INR',
      'CGST_INR',
      'SGST_INR',
      'GrandTotal_INR',
    ];
    const rows = tenantInvoices.map((inv) => [
      inv.invoiceNumber,
      inv.createdAt,
      inv.counterId,
      `"${inv.cashierName}"`,
      inv.payment.method,
      inv.payment.status,
      (inv.taxableTotalPaise / 100).toFixed(2),
      (inv.cgstTotalPaise / 100).toFixed(2),
      (inv.sgstTotalPaise / 100).toFixed(2),
      (inv.grandTotalPaise / 100).toFixed(2),
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexbill-gst-sales-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Clean Reports & Shift Closing Header */}
      <section className="nex-panel p-5 border-l-[3px] border-l-[#bf430a] flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#bf430a]">
            Accounting &amp; Shift Control
          </span>
          <h2 className="mt-0.5 font-display text-lg font-semibold text-[#071226]">
            GST Tax Summary, Drawer Closing &amp; Activity History
          </h2>
          <p className="mt-0.5 text-xs text-[#5c6c87]">
            Review tax slab totals, reconcile physical drawer cash, and export accounting CSV files.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportBillsCsv}
          className="btn-burnt inline-flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-xs font-semibold cursor-pointer shrink-0"
        >
          <Download className="h-3.5 w-3.5" />
          Export GST Sales CSV
        </button>
      </section>

      {exportMsg && (
        <div className="rounded-lg border border-[#f3d1a0] bg-[#fff8ec] px-4 py-2.5 text-xs font-semibold text-[#9b4809]">
          {exportMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="nex-panel p-6 lg:col-span-7 space-y-4">
          <div className="flex items-center gap-2">
            <FileCheck2 className="h-4 w-4 text-[#bf430a]" />
            <h2 className="font-display text-base font-bold text-[#071226]">
              GST Summary by Tax Slab
            </h2>
          </div>
          <div className="overflow-x-auto rounded-lg border border-[#e4dcd3] bg-white">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#f8f5f0] text-[11px] uppercase tracking-wider text-[#647188]">
                <tr>
                  <th className="px-4 py-3 font-semibold">GST Slab</th>
                  <th className="px-4 py-3 font-semibold">Taxable Value</th>
                  <th className="px-4 py-3 font-semibold">CGST</th>
                  <th className="px-4 py-3 font-semibold">SGST</th>
                  <th className="px-4 py-3 font-semibold">Total Tax</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eee7df] font-mono-num">
                {([0, 5, 12, 18] as const).map((rate) => {
                  const row = gstBreakdown[rate];
                  return (
                    <tr key={rate}>
                      <td className="px-4 py-3 font-bold text-[#071226]">{rate}% GST</td>
                      <td className="px-4 py-3">{formatINR(row.taxablePaise)}</td>
                      <td className="px-4 py-3">{formatINR(row.cgstPaise)}</td>
                      <td className="px-4 py-3">{formatINR(row.sgstPaise)}</td>
                      <td className="px-4 py-3 font-bold text-[#bf430a]">
                        {formatINR(row.cgstPaise + row.sgstPaise)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="nex-panel p-6 lg:col-span-5 space-y-4 bg-[#faf7f2]">
          <h3 className="font-display text-base font-bold text-[#071226]">
            Cash Drawer Shift Closing
          </h3>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between text-[#5d6b83]">
              <span>Opening Till Cash</span>
              <span className="font-mono-num font-semibold text-[#071226]">
                {formatINR(openingFloatPaise)}
              </span>
            </div>
            <div className="flex justify-between text-[#5d6b83]">
              <span>Cash Sales Today</span>
              <span className="font-mono-num font-semibold text-[#157f5c]">
                +{formatINR(cashSalesPaise)}
              </span>
            </div>
            <div className="flex justify-between text-[#5d6b83]">
              <span>Cash Refunds</span>
              <span className="font-mono-num font-semibold text-[#bf430a]">
                -{formatINR(cashRefundsPaise)}
              </span>
            </div>
            <div className="flex justify-between border-t border-[#e4dcd3] pt-2 text-sm font-bold text-[#071226]">
              <span>Expected Cash in Drawer</span>
              <span className="font-mono-num">{formatINR(expectedDrawerPaise)}</span>
            </div>
          </div>

          <label className="block text-xs">
            <span className="font-semibold text-[#3f5273]">Counted Cash in Till (₹)</span>
            <input
              type="number"
              step="0.01"
              value={countedCashRupees}
              onChange={(e) => setCountedCashRupees(e.target.value)}
              placeholder={(expectedDrawerPaise / 100).toFixed(2)}
              className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3.5 py-2.5 font-mono-num text-xs font-bold text-[#071226] focus:border-[#bf430a] focus:outline-none"
            />
          </label>

          <div
            className={`rounded-lg px-4 py-2.5 text-xs font-bold flex justify-between ${
              variancePaise === 0
                ? 'bg-[#ecfdf5] text-[#157f5c]'
                : 'bg-[#fef3c7] text-[#b45309]'
            }`}
          >
            <span>Till Difference</span>
            <span className="font-mono-num">{formatINR(variancePaise, { showSign: true })}</span>
          </div>
        </div>
      </div>

      {/* Store Team Directory & Activity History */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="nex-panel p-6 lg:col-span-5 space-y-3">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#bf430a]" />
            <h3 className="font-display text-base font-bold text-[#071226]">
              Assigned Store Team ({tenantEmployees.length})
            </h3>
          </div>
          <p className="text-xs text-[#647188]">
            Active staff accounts and counter permissions assigned to this branch.
          </p>
          <div className="divide-y divide-[#eee7df] rounded-lg border border-[#e4dcd3] bg-white">
            {tenantEmployees.map((emp) => (
              <div key={emp.id} className="p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#071226]">{emp.name}</span>
                  <span className="rounded bg-[#071226] px-2 py-0.5 text-[10px] font-bold text-white">
                    {emp.role.replace('_', ' ')}
                  </span>
                </div>
                <p className="mt-1 text-[#5d6b83]">
                  Shift {emp.shiftCode} · Max discount {emp.maxDiscountPct}%
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="nex-panel p-6 lg:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[#1956c7]" />
              <h3 className="font-display text-base font-bold text-[#071226]">
                Store Activity History ({filteredAudits.length})
              </h3>
            </div>
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7a869c]" />
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Filter logs…"
                className="w-full rounded-lg border border-[#dfd5ca] bg-[#faf7f2] py-1.5 pl-8 pr-3 text-xs text-[#071226] focus:border-[#bf430a] focus:bg-white focus:outline-none"
              />
            </div>
          </div>
          {tenantAudits.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#dfd6cc] bg-[#faf7f2] py-12 text-center text-xs text-[#647188]">
              Store activity events will appear here automatically.
            </div>
          ) : (
            <div className="divide-y divide-[#eee7df] rounded-lg border border-[#e4dcd3] bg-white max-h-[34rem] overflow-y-auto">
              {filteredAudits.map((aud) => (
                <div key={aud.id} className="px-4 py-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono-num font-bold text-[#071226]">{aud.entityRef}</span>
                    <span className="rounded bg-[#fff1e6] px-2 py-0.5 text-[10px] font-bold text-[#bf430a]">
                      {aud.actorName}
                    </span>
                  </div>
                  <p className="mt-1 text-[#3f5273]">{aud.detail}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
