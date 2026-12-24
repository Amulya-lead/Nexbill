import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { formatINR } from '../core/money';
import {
  processReturnReversal,
  reconcilePendingPayment,
  resolveApprovalRequest,
  reviewRiskAlert,
} from '../core/retailStore';
import type { NexBillState } from '../core/types';

interface PaymentsRiskWorkspaceProps {
  state: NexBillState;
  onUpdateState: (next: NexBillState) => void;
}

export const PaymentsRiskWorkspace: React.FC<PaymentsRiskWorkspaceProps> = ({
  state,
  onUpdateState,
}) => {
  const tenantInvoices = state.invoices.filter((i) => i.tenantId === state.activeTenantId);
  const pendingInvoices = tenantInvoices.filter(
    (i) => i.payment.status === 'PENDING_RECONCILIATION',
  );
  const tenantApprovals = state.approvals.filter((a) => a.tenantId === state.activeTenantId);
  const tenantAlerts = state.riskAlerts.filter((r) => r.tenantId === state.activeTenantId);
  const tenantReturns = state.returns.filter((r) => r.tenantId === state.activeTenantId);

  const [selectedInvoiceId, setSelectedInvoiceId] = useState(tenantInvoices[0]?.id ?? '');
  const [returnReason, setReturnReason] = useState('Customer requested exchange / return');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const activeReturnInvoice =
    tenantInvoices.find((i) => i.id === selectedInvoiceId) ?? tenantInvoices[0];

  const handleConfirmPayment = (saleId: string, outcome: 'VERIFY_SIGNATURE' | 'MARK_FAILED') => {
    const res = reconcilePendingPayment(state, saleId, outcome);
    if (!res.ok) {
      setStatusMsg(res.error ?? 'Could not update payment status.');
      return;
    }
    onUpdateState(res.state);
    setStatusMsg(
      outcome === 'VERIFY_SIGNATURE'
        ? 'UPI payment confirmed and settled against the customer bill.'
        : 'Payment marked unpaid for follow-up.',
    );
  };

  const handleReturnOneUnit = (productId: string) => {
    if (!activeReturnInvoice) return;
    const res = processReturnReversal(state, {
      saleId: activeReturnInvoice.id,
      itemsToReturn: [{ productId, qty: 1 }],
      reason: returnReason,
    });
    if (!res.ok) {
      setStatusMsg(res.error ?? 'Return could not be processed.');
      return;
    }
    onUpdateState(res.state);
    setStatusMsg(
      `Refund of ${formatINR(res.returnRecord?.totalRefundPaise ?? 0)} issued and 1 unit returned to shelf stock.`,
    );
  };

  return (
    <div className="space-y-6">
      {/* Clean Settlement Header */}
      <section className="nex-panel p-5 border-l-[3px] border-l-[#bf430a] flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#bf430a]">
            Settlements &amp; Protection
          </span>
          <h2 className="mt-0.5 font-display text-lg font-semibold text-[#071226]">
            Payments, Customer Returns &amp; Watchlist
          </h2>
          <p className="mt-0.5 text-xs text-[#5c6c87]">
            Confirm pending digital payments, issue item-level refunds, and review manager approvals.
          </p>
        </div>
        <span className="rounded-lg border border-[#e5ddd4] bg-[#fcf7f1] px-3.5 py-1.5 font-mono-num text-xs font-semibold text-[#993407]">
          {pendingInvoices.length} Awaiting Confirmation
        </span>
      </section>

      {statusMsg && (
        <div className="flex items-center justify-between rounded-lg border border-[#e7d4c6] bg-[#fff5ed] px-4 py-2.5 text-xs font-semibold text-[#9b3509]">
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Pending UPI & Card Confirmations */}
      <section className="nex-panel p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-[#071226]">
              Pending UPI & Card Confirmations
            </h2>
            <p className="text-xs text-[#5d6b83]">
              Payments captured during a network drop stay pending until confirmed by your bank or payment gateway.
            </p>
          </div>
          <span className="rounded bg-[#fff1e6] px-3 py-1 font-mono-num text-xs font-bold text-[#bf430a]">
            {pendingInvoices.length} Awaiting Check
          </span>
        </div>

        {pendingInvoices.length === 0 ? (
          <div className="rounded-lg border border-[#d6ede2] bg-[#f4fbf7] p-4 flex items-center gap-3 text-xs text-[#13694b]">
            <ShieldCheck className="h-5 w-5 shrink-0" />
            All digital payments in this business are settled.
          </div>
        ) : (
          <div className="divide-y divide-[#eee7df] rounded-lg border border-[#f2ceb6] bg-[#fff9f4]">
            {pendingInvoices.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-num text-sm font-bold text-[#071226]">
                      {inv.invoiceNumber}
                    </span>
                    <span className="rounded bg-[#fef3c7] px-2.5 py-0.5 text-[10px] font-bold text-[#b45309]">
                      Awaiting Confirmation
                    </span>
                  </div>
                  <p className="mt-1 font-mono-num text-[11px] text-[#5d6b83]">
                    {inv.cashierName} · {inv.counterId} · {formatINR(inv.grandTotalPaise)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleConfirmPayment(inv.id, 'VERIFY_SIGNATURE')}
                    className="btn-burnt rounded-lg px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Confirm Payment Received
                  </button>
                  <button
                    type="button"
                    onClick={() => handleConfirmPayment(inv.id, 'MARK_FAILED')}
                    className="rounded-lg border border-[#f0c7c7] bg-white px-3.5 py-2 text-xs font-semibold text-[#b91c1c] hover:bg-[#fef2f2] cursor-pointer"
                  >
                    Mark Unpaid
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Customer Returns & Owner Watchlist */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="nex-panel p-6 lg:col-span-7 space-y-4">
          <div className="flex items-center gap-2">
            <RotateCcw className="h-4 w-4 text-[#bf430a]" />
            <h3 className="font-display text-base font-bold text-[#071226]">
              Customer Returns & Refunds
            </h3>
          </div>
          <p className="text-xs text-[#5d6b83]">
            Refunds restock items cleanly while keeping the original customer bill intact for accurate accounting.
          </p>

          {!activeReturnInvoice ? (
            <div className="rounded-xl border border-dashed border-[#dfd6cc] bg-[#faf7f2] py-10 text-center text-xs text-[#647188]">
              Completed bills will appear here whenever a customer requests a return or refund.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <select
                  value={activeReturnInvoice.id}
                  onChange={(e) => setSelectedInvoiceId(e.target.value)}
                  className="rounded-lg border border-[#dfd5ca] bg-[#faf7f2] px-3 py-2 text-xs font-semibold text-[#071226] focus:border-[#bf430a] focus:outline-none"
                >
                  {tenantInvoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNumber} · {formatINR(inv.grandTotalPaise)}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  placeholder="Reason for return"
                  className="rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 text-xs text-[#071226] focus:border-[#bf430a] focus:outline-none"
                />
              </div>

              <div className="divide-y divide-[#eee7df] rounded-lg border border-[#e4dcd3] bg-white">
                {activeReturnInvoice.lines.map((line) => {
                  const returned = activeReturnInvoice.returnedQtyByProduct[line.productId] ?? 0;
                  const remaining = line.qty - returned;
                  return (
                    <div
                      key={line.productId}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-[#071226]">{line.name}</p>
                        <p className="font-mono-num text-[11px] text-[#647188]">
                          Purchased: {line.qty} · Already Returned: {returned} · Eligible:{' '}
                          {remaining}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={remaining <= 0}
                        onClick={() => handleReturnOneUnit(line.productId)}
                        className="btn-navy rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                      >
                        Refund 1 Unit
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {tenantReturns.length > 0 && (
            <div className="border-t border-[#eee7df] pt-3 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#647188]">
                Completed Refunds ({tenantReturns.length})
              </p>
              {tenantReturns.map((ret) => (
                <div
                  key={ret.id}
                  className="flex justify-between rounded-lg bg-[#fff4ec] px-3.5 py-2 text-xs"
                >
                  <span className="font-mono-num font-semibold text-[#9b3509]">
                    {ret.originalInvoiceNumber}
                  </span>
                  <span className="font-mono-num font-bold text-[#071226]">
                    Refunded {formatINR(ret.totalRefundPaise)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="nex-panel p-6 lg:col-span-5 space-y-5">
          <div>
            <h3 className="font-display text-base font-bold text-[#071226]">
              Manager Approvals
            </h3>
            {tenantApprovals.length === 0 ? (
              <p className="mt-2 text-xs text-[#647188]">
                No pending discount or refund approvals.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-[#eee7df] rounded-lg border border-[#e4dcd3] bg-[#faf7f2]">
                {tenantApprovals.map((apr) => (
                  <div key={apr.id} className="p-3.5 text-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[#071226]">{apr.requestedPctOrAmount}</span>
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                          apr.status === 'PENDING'
                            ? 'bg-[#fef3c7] text-[#b45309]'
                            : apr.status === 'APPROVED'
                              ? 'bg-[#ecfdf5] text-[#157f5c]'
                              : 'bg-[#fef2f2] text-[#b91c1c]'
                        }`}
                      >
                        {apr.status}
                      </span>
                    </div>
                    <p className="text-[#5d6b83]">{apr.summary}</p>
                    {apr.status === 'PENDING' && (
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateState(resolveApprovalRequest(state, apr.id, 'APPROVED'))
                          }
                          className="btn-burnt rounded-md px-3 py-1 text-[11px] font-semibold cursor-pointer"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateState(resolveApprovalRequest(state, apr.id, 'REJECTED'))
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-[#ecc9c9] bg-white px-3 py-1 text-[11px] font-semibold text-[#b91c1c] cursor-pointer"
                        >
                          <XCircle className="h-3 w-3" />
                          Decline
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-[#eee7df] pt-4">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-[#bf430a]" />
              <h3 className="font-display text-base font-bold text-[#071226]">
                Owner Watchlist Alerts
              </h3>
            </div>
            <p className="mt-0.5 text-[11px] text-[#647188]">
              Highlights unusual discounts or unconfirmed offline UPI bills for calm review.
            </p>
            {tenantAlerts.length === 0 ? (
              <p className="mt-3 text-xs text-[#647188]">
                No alerts recorded — all counter transactions look clean.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {tenantAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className={`rounded-lg border p-3 text-xs ${
                      alert.status === 'OPEN'
                        ? 'border-[#f3cdb4] bg-[#fff7f1]'
                        : 'border-[#e6ddd6] bg-[#faf7f2] opacity-75'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-bold text-[#071226] flex items-center gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 text-[#bf430a] shrink-0" />
                        {alert.title}
                      </span>
                    </div>
                    <p className="mt-1 text-[#5d6b83] leading-relaxed">{alert.detail}</p>
                    {alert.status === 'OPEN' && (
                      <button
                        type="button"
                        onClick={() => onUpdateState(reviewRiskAlert(state, alert.id))}
                        className="mt-2 text-[11px] font-bold text-[#bf430a] hover:underline cursor-pointer"
                      >
                        Mark Reviewed →
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
