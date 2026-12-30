import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  PackageMinus,
} from 'lucide-react';
import { formatINR } from '../core/money';
import { isPlaceholderArtUrl, resolveProductImage } from '../core/productArt';
import { reportDamagedStock } from '../core/retailStore';
import type { NexBillState } from '../core/types';

interface DamagedStockWorkspaceProps {
  state: NexBillState;
  onUpdateState: (next: NexBillState) => void;
}

const DAMAGE_REASONS = [
  'Broken / Torn Pack',
  'Expired Shelf Date',
  'Leakage / Spillage',
  'Transport / Storage Damage',
  'Customer Damaged on Floor',
];

export const DamagedStockWorkspace: React.FC<DamagedStockWorkspaceProps> = ({
  state,
  onUpdateState,
}) => {
  const branchProducts = state.products.filter(
    (p) => p.tenantId === state.activeTenantId && p.branchId === state.activeBranchId,
  );
  const inStockProducts = branchProducts.filter((p) => p.stockQty > 0);
  const branchReports = (state.damagedReports ?? []).filter(
    (d) => d.tenantId === state.activeTenantId && d.branchId === state.activeBranchId,
  );

  const [selectedProductId, setSelectedProductId] = useState(inStockProducts[0]?.id ?? '');
  const [qtyDamaged, setQtyDamaged] = useState(1);
  const [reasonChoice, setReasonChoice] = useState(DAMAGE_REASONS[0]);
  const [customNote, setCustomNote] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!inStockProducts.some((p) => p.id === selectedProductId)) {
      setSelectedProductId(inStockProducts[0]?.id ?? '');
    }
  }, [inStockProducts, selectedProductId]);

  const activeProd = inStockProducts.find((p) => p.id === selectedProductId);
  const totalLossPaise = branchReports.reduce((sum, r) => sum + r.lossValuePaise, 0);
  const totalUnitsDamaged = branchReports.reduce((sum, r) => sum + r.qtyDamaged, 0);

  const handleSubmitReport = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProductId) {
      setFeedback({ type: 'err', text: 'Select a stocked item to report damage.' });
      return;
    }
    const combinedReason = customNote.trim()
      ? `${reasonChoice} — ${customNote.trim()}`
      : reasonChoice;
    const res = reportDamagedStock(state, {
      productId: selectedProductId,
      qtyDamaged,
      reason: combinedReason,
    });
    if (!res.ok) {
      setFeedback({ type: 'err', text: res.error ?? 'Could not log damaged stock.' });
      return;
    }
    onUpdateState(res.state);
    setQtyDamaged(1);
    setCustomNote('');
    setFeedback({
      type: 'ok',
      text: `Reported ${res.report?.qtyDamaged} × ${res.report?.productName} damaged. Stock deducted immediately and recorded for Admin review.`,
    });
  };

  return (
    <div className="space-y-6 animate-card-enter">
      {/* Header Banner with Ambient Glow & Sheen */}
      <section className="nex-sheen-card relative overflow-hidden nex-panel bg-gradient-to-br from-[#FFFCF8] via-white to-[#FFF1E4] border-l-4 border-l-[#C2440F] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 shadow-[0_18px_40px_-24px_rgba(10,20,40,0.18)] animate-kpi-rise">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-[#C2440F]/[0.09] blur-3xl animate-ambient-drift"
        />
        <div className="relative">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#C2440F]">
            Shrinkage &amp; Shelf Write-Offs
          </p>
          <h2 className="mt-0.5 font-serif-editorial text-2xl sm:text-[28px] font-normal tracking-tight text-[#0A1428]">
            Report Damaged <span className="italic text-[#C2440F]">Things</span>
          </h2>
          <p className="mt-1 text-xs text-[#47526B]">
            Deducts spoiled, expired, or broken units immediately from live stock and logs an immutable audit trail.
          </p>
        </div>

        <div className="relative flex flex-wrap items-center gap-2.5 text-xs font-mono-num">
          <span className="rounded-xl border border-[#F2CDB3] bg-white px-4 py-2 font-bold text-[#C2440F] shadow-2xs">
            {totalUnitsDamaged} Units Damaged
          </span>
          <span className="rounded-xl border border-[#EBE3D8] bg-[#FAF6F0] px-4 py-2 font-bold text-[#0A1428] shadow-2xs">
            Value: {formatINR(totalLossPaise)}
          </span>
        </div>
      </section>

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-semibold ${
            feedback.type === 'ok'
              ? 'border-[#b9dfd0] bg-[#effaf4] text-[#13694b]'
              : 'border-[#efb9b9] bg-[#fdf2f2] text-[#b91c1c]'
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            {feedback.text}
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Report Form */}
      <form onSubmit={handleSubmitReport} className="nex-panel bg-white p-6 space-y-4">
        <div className="flex items-center gap-2 border-b border-[#EBE3D8] pb-3">
          <PackageMinus className="h-4 w-4 text-[#C2440F]" />
          <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
            Log Damaged Stock Item
          </h3>
        </div>

        {inStockProducts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#EBE3D8] bg-[#FAF6F0] py-8 text-center text-xs text-[#47526B]">
            No items currently have available stock in this branch to write off.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12 items-end">
            <label className="md:col-span-4 block text-xs">
              <span className="font-semibold text-[#0A1428]">Select Product *</span>
              <select
                value={selectedProductId}
                onChange={(e) => setSelectedProductId(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[#EBE3D8] bg-[#FCFAF7] px-3 py-2.5 text-xs font-semibold text-[#0A1428] focus:border-[#C2440F] focus:bg-white focus:outline-none"
              >
                {inStockProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.stockQty} in stock · {formatINR(p.sellingPricePaise)})
                  </option>
                ))}
              </select>
            </label>

            <label className="md:col-span-2 block text-xs">
              <span className="font-semibold text-[#0A1428]">Damaged Qty *</span>
              <input
                type="number"
                min={1}
                value={qtyDamaged}
                onChange={(e) => setQtyDamaged(Math.max(1, Math.trunc(Number(e.target.value) || 1)))}
                className="mt-1.5 w-full rounded-xl border border-[#EBE3D8] bg-[#FCFAF7] px-3 py-2.5 font-mono-num text-xs font-bold text-[#0A1428] focus:border-[#C2440F] focus:bg-white focus:outline-none"
              />
            </label>

            <label className="md:col-span-3 block text-xs">
              <span className="font-semibold text-[#0A1428]">Damage Reason *</span>
              <select
                value={reasonChoice}
                onChange={(e) => setReasonChoice(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[#EBE3D8] bg-[#FCFAF7] px-3 py-2.5 text-xs font-medium text-[#0A1428] focus:border-[#C2440F] focus:bg-white focus:outline-none"
              >
                {DAMAGE_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>

            <label className="md:col-span-3 block text-xs">
              <span className="font-semibold text-[#0A1428]">Additional Note</span>
              <input
                type="text"
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
                placeholder="e.g. Rack B top shelf..."
                className="mt-1.5 w-full rounded-xl border border-[#EBE3D8] bg-[#FCFAF7] px-3 py-2.5 text-xs text-[#0A1428] focus:border-[#C2440F] focus:bg-white focus:outline-none"
              />
            </label>

            {activeProd && qtyDamaged > activeProd.stockQty && (
              <div className="md:col-span-12 rounded-lg border border-[#efb9b9] bg-[#fdf2f2] px-3.5 py-2 text-xs font-semibold text-[#b91c1c]">
                Requested damaged qty ({qtyDamaged}) exceeds current stock ({activeProd.stockQty} available).
              </div>
            )}

            <div className="md:col-span-12 flex flex-wrap items-center justify-between gap-3 pt-1">
              {activeProd && (
                <div className="flex items-center gap-3 text-xs text-[#47526B]">
                  <img
                    src={resolveProductImage(activeProd)}
                    alt={activeProd.name}
                    className={`h-10 w-10 rounded-lg border border-[#EBE3D8] bg-white ${
                      isPlaceholderArtUrl(activeProd.imageUrl) ? 'object-cover' : 'object-contain p-1'
                    }`}
                  />
                  <span>
                    Estimated shelf value write-off:{' '}
                    <strong className="font-mono-num text-[#C2440F]">
                      {formatINR(qtyDamaged * activeProd.sellingPricePaise)}
                    </strong>
                  </span>
                </div>
              )}

              <button
                type="submit"
                className="btn-burnt inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold cursor-pointer"
              >
                <PackageMinus className="h-4 w-4" />
                Submit Damage Report
              </button>
            </div>
          </div>
        )}
      </form>

      {/* Damaged Things History Ledger */}
      <section className="nex-panel bg-white overflow-hidden">
        <div className="flex items-center gap-2 border-b border-[#EBE3D8] bg-[#FAF6F0] px-5 py-3.5">
          <ClipboardList className="h-4 w-4 text-[#C2440F]" />
          <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
            Reported Damaged Items ({branchReports.length})
          </h3>
        </div>

        {branchReports.length === 0 ? (
          <div className="py-12 px-6 text-center text-xs text-[#47526B]">
            No damaged items reported yet in this branch.
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-[#EBE3D8]">
              {branchReports.map((rep) => (
                <div key={`mob-${rep.id}`} className="p-4 space-y-2 bg-white text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-[#0A1428] truncate">{rep.productName}</p>
                      <p className="font-mono-num text-[10px] text-[#47526B]">{rep.barcode}</p>
                    </div>
                    <span className="font-mono-num font-bold text-[#b91c1c] shrink-0">
                      -{rep.qtyDamaged} unit(s)
                    </span>
                  </div>
                  <p className="text-[#0A1428]">{rep.reason}</p>
                  <div className="flex items-center justify-between text-[11px] text-[#47526B] pt-1">
                    <span>{new Date(rep.createdAt).toLocaleString()}</span>
                    <span className="font-mono-num font-bold text-[#C2440F]">
                      Loss {formatINR(rep.lossValuePaise)}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#EBE3D8] bg-[#FCFAF7] text-[11px] uppercase tracking-wider text-[#47526B]">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Product</th>
                    <th className="px-5 py-3 font-semibold">Damaged Qty</th>
                    <th className="px-5 py-3 font-semibold">Loss Value</th>
                    <th className="px-5 py-3 font-semibold">Reason</th>
                    <th className="px-5 py-3 font-semibold">Date &amp; Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBE3D8]">
                  {branchReports.map((rep) => (
                    <tr key={rep.id} className="hover:bg-[#FFF9F4]">
                      <td className="px-5 py-3 font-bold text-[#0A1428]">
                        {rep.productName}
                        <span className="block font-mono-num text-[10px] font-normal text-[#47526B]">
                          {rep.barcode}
                        </span>
                      </td>
                      <td className="px-5 py-3 font-mono-num font-bold text-[#b91c1c]">
                        -{rep.qtyDamaged}
                      </td>
                      <td className="px-5 py-3 font-mono-num font-bold text-[#C2440F]">
                        {formatINR(rep.lossValuePaise)}
                      </td>
                      <td className="px-5 py-3 text-[#0A1428]">{rep.reason}</td>
                      <td className="px-5 py-3 text-[#47526B]">
                        {new Date(rep.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
