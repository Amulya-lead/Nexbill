import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  FileCheck2,
  ImagePlus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { verifyRefundProofWithAi } from '../core/aiProofVerifier';
import { formatINR } from '../core/money';
import {
  decideRefundApplication,
  submitRefundApplication,
} from '../core/retailStore';
import type { AiProofVerificationResult, NexBillState } from '../core/types';

interface RefundsWorkspaceProps {
  state: NexBillState;
  onUpdateState: (next: NexBillState) => void;
}

const REFUND_REASONS = [
  'Defective / Damaged Product',
  'Expired / Near Expiry',
  'Wrong Item Billed',
  'Quality Issue',
  'Price Discrepancy',
];

export const RefundsWorkspace: React.FC<RefundsWorkspaceProps> = ({
  state,
  onUpdateState,
}) => {
  const tenantInvoices = state.invoices.filter((i) => i.tenantId === state.activeTenantId);
  const allApps = (state.refundApplications ?? []).filter(
    (a) => a.tenantId === state.activeTenantId,
  );
  const pendingApps = allApps.filter((a) => a.status === 'PENDING_REVIEW');
  const reviewedApps = allApps.filter((a) => a.status !== 'PENDING_REVIEW');

  const [selectedSaleId, setSelectedSaleId] = useState(tenantInvoices[0]?.id ?? '');
  const [returnQtyMap, setReturnQtyMap] = useState<Record<string, number>>({});
  const [reasonChoice, setReasonChoice] = useState(REFUND_REASONS[0]);
  const [customerNote, setCustomerNote] = useState('');
  const [proofPhotoUrl, setProofPhotoUrl] = useState<string>('');
  const [aiChecking, setAiChecking] = useState(false);
  const [aiResult, setAiResult] = useState<AiProofVerificationResult | null>(null);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [verifiedChecked, setVerifiedChecked] = useState<Record<string, boolean>>({});
  const [zoomedProofUrl, setZoomedProofUrl] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const selectedInvoice = useMemo(
    () => tenantInvoices.find((i) => i.id === selectedSaleId) ?? tenantInvoices[0],
    [selectedSaleId, tenantInvoices],
  );

  const pendingQtyBySaleProduct = useMemo(() => {
    const map: Record<string, number> = {};
    if (!selectedInvoice) return map;
    for (const app of pendingApps) {
      if (app.saleId !== selectedInvoice.id) continue;
      for (const item of app.items) {
        map[item.productId] = (map[item.productId] ?? 0) + item.qty;
      }
    }
    return map;
  }, [pendingApps, selectedInvoice]);

  const estimatedRefundPaise = useMemo(() => {
    if (!selectedInvoice) return 0;
    return selectedInvoice.lines.reduce((sum, line) => {
      const q = returnQtyMap[line.productId] ?? 0;
      if (q <= 0) return sum;
      return sum + Math.round(line.lineTotalPaise / line.qty) * q;
    }, 0);
  }, [returnQtyMap, selectedInvoice]);

  const tenant = state.tenants.find((t) => t.id === state.activeTenantId);
  const existingProofHashes = useMemo(
    () =>
      allApps
        .map((a) => a.aiVerification?.proofHash)
        .filter((h): h is string => Boolean(h)),
    [allApps],
  );

  const runAiProofCheck = async (photoDataUrl: string) => {
    setAiChecking(true);
    try {
      const selectedItems = selectedInvoice
        ? selectedInvoice.lines
            .filter((l) => (returnQtyMap[l.productId] ?? 0) > 0)
            .map((l) => l.name)
        : [];
      const itemNames =
        selectedItems.length > 0
          ? selectedItems
          : selectedInvoice?.lines.map((l) => l.name) ?? [];
      const res = await verifyRefundProofWithAi({
        proofImageUrl: photoDataUrl,
        reason: reasonChoice,
        itemNames,
        invoiceNumber: selectedInvoice?.invoiceNumber ?? '',
        operatingMode: tenant?.operatingMode ?? 'STORE',
        existingProofHashes,
      });
      setAiResult(res);
    } finally {
      setAiChecking(false);
    }
  };

  const handleProofUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setProofPhotoUrl(reader.result);
        setAiResult(null);
        void runAiProofCheck(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSubmitApplication = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvoice) {
      setStatusMsg({ type: 'err', text: 'Select a customer bill first.' });
      return;
    }
    const itemsToReturn = Object.entries(returnQtyMap)
      .filter(([, qty]) => qty > 0)
      .map(([productId, qty]) => ({ productId, qty }));

    if (!itemsToReturn.length) {
      setStatusMsg({ type: 'err', text: 'Select at least 1 returned item quantity.' });
      return;
    }

    const res = submitRefundApplication(state, {
      saleId: selectedInvoice.id,
      itemsToReturn,
      reason: reasonChoice,
      customerNote,
      proofImageUrl: proofPhotoUrl || undefined,
      aiVerification: aiResult ?? undefined,
    });
    if (!res.ok) {
      setStatusMsg({ type: 'err', text: res.error ?? 'Could not submit refund application.' });
      return;
    }
    onUpdateState(res.state);
    setReturnQtyMap({});
    setCustomerNote('');
    setProofPhotoUrl('');
    setAiResult(null);
    setStatusMsg({
      type: 'ok',
      text: `Refund application submitted for ${selectedInvoice.invoiceNumber}. Verify legitimacy below before accepting.`,
    });
  };

  const handleDecide = (applicationId: string, decision: 'ACCEPTED' | 'REJECTED') => {
    if (decision === 'ACCEPTED' && !verifiedChecked[applicationId]) {
      setStatusMsg({
        type: 'err',
        text: 'Confirm the legitimacy verification checkbox before accepting this refund.',
      });
      return;
    }
    const res = decideRefundApplication(state, {
      applicationId,
      decision,
      legitimacyCheckNote: reviewNotes[applicationId] ?? '',
    });
    if (!res.ok) {
      setStatusMsg({ type: 'err', text: res.error ?? 'Could not process refund decision.' });
      return;
    }
    onUpdateState(res.state);
    setStatusMsg({
      type: 'ok',
      text:
        decision === 'ACCEPTED'
          ? 'Refund accepted cleanly — amount refunded and items returned to stock.'
          : 'Refund application rejected as illegitimate and logged in audit records.',
    });
  };

  return (
    <div className="space-y-6 animate-card-enter">
      {/* Header with Glow & Sheen */}
      <section className="nex-sheen-card relative overflow-hidden nex-panel border-l-4 border-l-[#C2440F] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 bg-gradient-to-br from-[#FFFCF8] via-white to-[#FFF1E4] shadow-[0_18px_40px_-24px_rgba(10,20,40,0.18)] animate-kpi-rise">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-[#C2440F]/[0.09] blur-3xl animate-ambient-drift"
        />
        <div className="relative">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#C2440F]">
            Return Claims &amp; Legitimacy Review
          </p>
          <h2 className="mt-1 font-serif-editorial text-2xl font-normal tracking-tight text-[#0A1428]">
            Refund Applications &amp; Proof Verification
          </h2>
          <p className="mt-1 text-xs text-[#47526B]">
            Submit refund claims with item photo proof, check original bill legitimacy, and accept or reject cleanly.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 font-mono-num text-xs font-bold">
          <div className="rounded-xl border border-[#F2CDB3] bg-[#FFF4EC] px-4 py-2 text-center">
            <span className="block text-[9.5px] uppercase tracking-wider text-[#9A340B]">
              Pending Check
            </span>
            <span className="text-base font-extrabold text-[#C2440F]">{pendingApps.length}</span>
          </div>
          <div className="rounded-xl border border-[#c8e7d7] bg-[#f2fbf6] px-4 py-2 text-center">
            <span className="block text-[9.5px] uppercase tracking-wider text-[#13694b]">
              Accepted
            </span>
            <span className="text-base font-extrabold text-[#157f5c]">
              {reviewedApps.filter((a) => a.status === 'ACCEPTED').length}
            </span>
          </div>
          <div className="rounded-xl border border-[#e7dfd4] bg-white px-4 py-2 text-center">
            <span className="block text-[9.5px] uppercase tracking-wider text-[#47526B]">
              Rejected
            </span>
            <span className="text-base font-extrabold text-[#0A1428]">
              {reviewedApps.filter((a) => a.status === 'REJECTED').length}
            </span>
          </div>
        </div>
      </section>

      {statusMsg && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-semibold ${
            statusMsg.type === 'ok'
              ? 'border-[#b9dfd0] bg-[#effaf4] text-[#13694b]'
              : 'border-[#efb9b9] bg-[#fdf2f2] text-[#b91c1c]'
          }`}
        >
          <span>{statusMsg.text}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 2-Column Structured Refund Workflow */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: New Refund Application + Proof Photo Upload */}
        <form
          onSubmit={handleSubmitApplication}
          className="nex-panel bg-white p-6 lg:col-span-5 space-y-4"
        >
          <div className="flex items-center gap-2.5 border-b border-[#EBE3D8] pb-3.5">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#FFF4EC] border border-[#F2CDB3] text-[#C2440F]">
              <RotateCcw className="h-3.5 w-3.5" />
            </span>
            <div>
              <span className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-[#C2440F] block leading-none">
                Step 01
              </span>
              <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428] leading-snug">
                New Refund Application
              </h3>
            </div>
          </div>

          {tenantInvoices.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#EBE3D8] bg-[#FAF6F0] py-10 px-4 text-center text-xs text-[#47526B]">
              No completed customer bills exist yet. Completed bills from the counter appear here for return applications.
            </div>
          ) : (
            <>
              <label className="block text-xs">
                <span className="font-semibold text-[#0A1428]">Select Customer Bill *</span>
                <select
                  value={selectedInvoice?.id ?? ''}
                  onChange={(e) => {
                    setSelectedSaleId(e.target.value);
                    setReturnQtyMap({});
                  }}
                  className="mt-1.5 w-full rounded-xl border border-[#EBE3D8] bg-[#FCFAF7] px-3 py-2.5 text-xs font-semibold text-[#0A1428] focus:border-[#C2440F] focus:bg-white focus:outline-none"
                >
                  {tenantInvoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNumber} · {formatINR(inv.grandTotalPaise)} ·{' '}
                      {new Date(inv.createdAt).toLocaleDateString()}
                    </option>
                  ))}
                </select>
              </label>

              {selectedInvoice && (
                <div className="space-y-2">
                  <span className="text-xs font-semibold text-[#0A1428] block">
                    Select Returned Item Quantities
                  </span>
                  <div className="divide-y divide-[#EBE3D8] rounded-xl border border-[#EBE3D8] bg-[#FCFAF7]">
                    {selectedInvoice.lines.map((line) => {
                      const alreadyReturned =
                        selectedInvoice.returnedQtyByProduct[line.productId] ?? 0;
                      const pendingCount = pendingQtyBySaleProduct[line.productId] ?? 0;
                      const eligible = Math.max(0, line.qty - alreadyReturned - pendingCount);
                      const chosen = returnQtyMap[line.productId] ?? 0;
                      return (
                        <div
                          key={line.productId}
                          className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-[#0A1428] truncate">{line.name}</p>
                            <p className="font-mono-num text-[11px] text-[#47526B]">
                              Bought {line.qty} · Eligible: {eligible}
                            </p>
                          </div>
                          <input
                            type="number"
                            min={0}
                            max={eligible}
                            value={chosen}
                            disabled={eligible <= 0}
                            onChange={(e) => {
                              const next = Math.min(
                                eligible,
                                Math.max(0, Math.trunc(Number(e.target.value) || 0)),
                              );
                              setReturnQtyMap((prev) => ({ ...prev, [line.productId]: next }));
                            }}
                            aria-label={`Return quantity for ${line.name}`}
                            className="w-16 rounded-lg border border-[#EBE3D8] bg-white px-2 py-1 text-center font-mono-num text-xs font-bold text-[#0A1428]"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className="block text-xs">
                <span className="font-semibold text-[#0A1428]">Return Reason *</span>
                <select
                  value={reasonChoice}
                  onChange={(e) => setReasonChoice(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#EBE3D8] bg-[#FCFAF7] px-3 py-2.5 text-xs font-medium text-[#0A1428] focus:border-[#C2440F] focus:bg-white focus:outline-none"
                >
                  {REFUND_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs">
                <span className="font-semibold text-[#0A1428]">Claim Details / Customer Note</span>
                <input
                  type="text"
                  value={customerNote}
                  onChange={(e) => setCustomerNote(e.target.value)}
                  placeholder="Describe item condition or bill claim details..."
                  className="mt-1.5 w-full rounded-xl border border-[#EBE3D8] bg-[#FCFAF7] px-3 py-2.5 text-xs text-[#0A1428] focus:border-[#C2440F] focus:bg-white focus:outline-none"
                />
              </label>

              {/* Proof Photo Upload Box */}
              <div className="rounded-xl border border-dashed border-[#E6BCA0] bg-gradient-to-br from-[#FFF9F4] to-[#FFF3E8] p-4 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-[#0A1428] block">
                      Upload Proof Photo
                    </span>
                    <span className="text-[11px] text-[#47526B] leading-relaxed">
                      Attach a photo of the defective item or paper bill as verification proof.
                    </span>
                  </div>
                  <label className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#C2440F] bg-white px-3.5 py-2 text-xs font-semibold text-[#C2440F] shadow-2xs hover:bg-[#C2440F] hover:text-white transition-all cursor-pointer shrink-0">
                    <ImagePlus className="h-3.5 w-3.5" />
                    {proofPhotoUrl ? 'Change Photo' : 'Upload Proof'}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleProofUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                {proofPhotoUrl && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-[#EBE3D8] bg-white p-2.5 shadow-2xs">
                      <div className="flex items-center gap-3">
                        <div className="relative h-14 w-16 overflow-hidden rounded-lg border border-[#EBE3D8] bg-[#FAF6F0] shrink-0">
                          <img
                            src={proofPhotoUrl}
                            alt="Uploaded refund proof"
                            className="h-full w-full object-cover"
                          />
                          {aiChecking && (
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-x-0 h-1 bg-gradient-to-r from-transparent via-[#C2440F] to-transparent shadow-[0_0_10px_#C2440F] animate-ai-scan"
                            />
                          )}
                        </div>
                        <div>
                          <span className="text-[11px] font-bold text-[#157f5c] block">
                            Proof image attached
                          </span>
                          <span className="text-[10px] text-[#47526B]">
                            {aiChecking ? 'Scanning authenticity...' : 'Ready for review'}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void runAiProofCheck(proofPhotoUrl)}
                          disabled={aiChecking}
                          className="inline-flex items-center gap-1 rounded-md border border-[#EBE3D8] bg-[#FAF6F0] px-2 py-1 text-[11px] font-semibold text-[#0A1428] hover:border-[#C2440F] cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3 w-3 text-[#C2440F] ${aiChecking ? 'animate-spin' : ''}`} />
                          Re-check AI
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setProofPhotoUrl('');
                            setAiResult(null);
                          }}
                          className="text-xs font-semibold text-[#b91c1c] hover:underline cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>

                    {aiChecking && (
                      <div className="flex items-center gap-2 rounded-lg border border-[#F2CDB3] bg-white px-3 py-2 text-xs font-semibold text-[#C2440F]">
                        <Sparkles className="h-3.5 w-3.5 animate-pulse" />
                        AI is inspecting proof photo authenticity &amp; bill match...
                      </div>
                    )}

                    {aiResult && !aiChecking && (
                      <div
                        className={`nex-sheen-card rounded-xl border p-3.5 space-y-2.5 text-xs shadow-sm animate-kpi-rise ${
                          aiResult.verdict === 'LIKELY_LEGITIMATE'
                            ? 'border-[#bde3cf] bg-gradient-to-br from-[#effaf4] to-white'
                            : aiResult.verdict === 'NEEDS_REVIEW'
                              ? 'border-[#f3d1a0] bg-gradient-to-br from-[#fff8ec] to-white'
                              : 'border-[#efb9b9] bg-gradient-to-br from-[#fdf2f2] to-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-bold text-[#0A1428]">
                            <Sparkles className="h-3.5 w-3.5 text-[#C2440F]" />
                            {aiResult.verdict === 'LIKELY_LEGITIMATE'
                              ? 'AI Verdict: Likely Legitimate'
                              : aiResult.verdict === 'NEEDS_REVIEW'
                                ? 'AI Verdict: Needs Careful Review'
                                : 'AI Verdict: Suspicious / Flagged'}
                          </span>
                          <span className="rounded-full bg-white px-2.5 py-0.5 font-mono-num text-[10.5px] font-extrabold text-[#0A1428] border border-black/10 shadow-2xs">
                            {aiResult.confidencePct}% confidence
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/8">
                          <div
                            className={`h-full rounded-full transition-all duration-700 ${
                              aiResult.verdict === 'LIKELY_LEGITIMATE'
                                ? 'bg-gradient-to-r from-[#157f5c] to-[#2bc08e]'
                                : aiResult.verdict === 'NEEDS_REVIEW'
                                  ? 'bg-gradient-to-r from-[#d97706] to-[#f59e0b]'
                                  : 'bg-gradient-to-r from-[#b91c1c] to-[#ef4444]'
                            }`}
                            style={{ width: `${aiResult.confidencePct}%` }}
                          />
                        </div>
                        <p className="text-[11px] text-[#47526B]">{aiResult.summary}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {aiResult.signals.map((sig) => (
                            <span
                              key={sig.label}
                              title={sig.detail}
                              className={`rounded px-2 py-0.5 text-[10px] font-semibold border ${
                                sig.status === 'PASS'
                                  ? 'bg-white border-[#bde3cf] text-[#13694b]'
                                  : sig.status === 'WARN'
                                    ? 'bg-white border-[#f3d1a0] text-[#9b4809]'
                                    : 'bg-white border-[#efb9b9] text-[#b91c1c]'
                              }`}
                            >
                              {sig.status === 'PASS' ? '✓' : sig.status === 'WARN' ? '⚠' : '✕'} {sig.label}
                            </span>
                          ))}
                        </div>
                        <p className="text-[9.5px] text-[#647188]">Engine: {aiResult.engine}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between rounded-xl bg-[#FAF6F0] border border-[#EBE3D8] px-4 py-2.5 text-xs">
                <span className="font-semibold text-[#47526B]">Calculated Refund</span>
                <span className="font-mono-num text-base font-extrabold text-[#C2440F]">
                  {formatINR(estimatedRefundPaise)}
                </span>
              </div>

              <button
                type="submit"
                className="btn-burnt w-full rounded-xl py-2.5 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <FileCheck2 className="h-4 w-4" />
                Submit Refund Application
              </button>
            </>
          )}
        </form>

        {/* Right: Legitimacy Verification Queue */}
        <div className="nex-panel bg-white p-6 lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between border-b border-[#EBE3D8] pb-3.5">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#FFF4EC] border border-[#F2CDB3] text-[#C2440F]">
                <ShieldCheck className="h-3.5 w-3.5" />
              </span>
              <div>
                <span className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-[#C2440F] block leading-none">
                  Step 02
                </span>
                <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428] leading-snug">
                  Check Legitimacy &amp; Approve ({pendingApps.length})
                </h3>
              </div>
            </div>
          </div>

          {pendingApps.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#E5DBCF] bg-[#FAF6F0]/65 py-16 px-8 text-center space-y-3">
              <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-[#F2CDB3] bg-white text-[#C2440F] shadow-2xs">
                <ShieldCheck className="h-6 w-6" />
              </div>
              <h4 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
                Inspection Queue Is Clear
              </h4>
              <p className="mx-auto max-w-sm text-xs leading-relaxed text-[#47526B]">
                Submit a refund application on the left to inspect its uploaded proof photo, match against the original bill, and approve or reject cleanly.
              </p>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-2 text-[11px] font-medium text-[#47526B]">
                <span className="rounded-full border border-[#EBE3D8] bg-white px-3 py-1">
                  1. Match Original Bill
                </span>
                <span className="rounded-full border border-[#EBE3D8] bg-white px-3 py-1">
                  2. Inspect Proof Photo
                </span>
                <span className="rounded-full border border-[#EBE3D8] bg-white px-3 py-1">
                  3. Accept or Reject
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {pendingApps.map((app) => {
                const origBill = state.invoices.find((i) => i.id === app.saleId);
                const billMatched = Boolean(origBill);
                const isChecked = Boolean(verifiedChecked[app.id]);
                return (
                  <div
                    key={app.id}
                    className="nex-interactive-card rounded-2xl border border-[#F2CDB3] bg-gradient-to-br from-[#FFFCF9] to-white p-4 space-y-3 animate-kpi-rise"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#EBE3D8] pb-3">
                      <div>
                        <span className="font-mono-num text-sm font-bold text-[#C2440F]">
                          {app.invoiceNumber}
                        </span>
                        <span className="ml-2 rounded-full bg-[#fef3c7] px-2.5 py-0.5 text-[10px] font-bold text-[#b45309]">
                          Pending Legitimacy Check
                        </span>
                        <p className="mt-1 text-xs text-[#47526B]">
                          Reason: <strong className="text-[#0A1428]">{app.reason}</strong>
                          {app.customerNote ? ` — "${app.customerNote}"` : ''}
                        </p>
                      </div>
                      <span className="font-mono-num text-lg font-extrabold text-[#0A1428]">
                        {formatINR(app.requestedRefundPaise)}
                      </span>
                    </div>

                    {/* Automatic Legitimacy Signals */}
                    <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
                      <span
                        className={`rounded-md px-2.5 py-1 border ${
                          billMatched
                            ? 'bg-[#effaf4] border-[#bde3cf] text-[#13694b]'
                            : 'bg-[#fdf2f2] border-[#efb9b9] text-[#b91c1c]'
                        }`}
                      >
                        {billMatched
                          ? `✓ Original Bill Matched (${new Date(origBill!.createdAt).toLocaleDateString()})`
                          : '✕ Bill Not Found'}
                      </span>
                      <span
                        className={`rounded-md px-2.5 py-1 border ${
                          app.proofImageUrl
                            ? 'bg-[#effaf4] border-[#bde3cf] text-[#13694b]'
                            : 'bg-[#fff8ec] border-[#f3d1a0] text-[#9b4809]'
                        }`}
                      >
                        {app.proofImageUrl ? '✓ Proof Photo Uploaded' : '⚠ No Proof Photo'}
                      </span>
                      {app.aiVerification && (
                        <span
                          title={app.aiVerification.summary}
                          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 border ${
                            app.aiVerification.verdict === 'LIKELY_LEGITIMATE'
                              ? 'bg-[#effaf4] border-[#bde3cf] text-[#13694b]'
                              : app.aiVerification.verdict === 'NEEDS_REVIEW'
                                ? 'bg-[#fff8ec] border-[#f3d1a0] text-[#9b4809]'
                                : 'bg-[#fdf2f2] border-[#efb9b9] text-[#b91c1c]'
                          }`}
                        >
                          <Sparkles className="h-3 w-3" />
                          AI:{' '}
                          {app.aiVerification.verdict === 'LIKELY_LEGITIMATE'
                            ? 'Legitimate'
                            : app.aiVerification.verdict === 'NEEDS_REVIEW'
                              ? 'Review'
                              : 'Suspicious'}{' '}
                          ({app.aiVerification.confidencePct}%)
                        </span>
                      )}
                    </div>

                    {app.aiVerification && (
                      <div className="rounded-xl border border-[#EBE3D8] bg-[#FAF6F0]/75 px-3 py-2 text-[11px] text-[#47526B] space-y-1">
                        <p className="font-semibold text-[#0A1428]">
                          AI Inspection ({app.aiVerification.engine}):{' '}
                          <span className="font-normal">{app.aiVerification.summary}</span>
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {app.aiVerification.signals.map((sig) => (
                            <span key={sig.label} className="text-[10px] font-medium">
                              {sig.status === 'PASS' ? '✓' : sig.status === 'WARN' ? '⚠' : '✕'}{' '}
                              {sig.label}: {sig.detail}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#EBE3D8] bg-white p-3 text-xs">
                      <div className="space-y-0.5">
                        {app.items.map((it) => (
                          <p key={it.productId} className="font-semibold text-[#0A1428]">
                            {it.qty} × {it.name}{' '}
                            <span className="font-mono-num text-[#C2440F]">
                              ({formatINR(it.refundPaise)})
                            </span>
                          </p>
                        ))}
                      </div>

                      {app.proofImageUrl && (
                        <button
                          type="button"
                          onClick={() => setZoomedProofUrl(app.proofImageUrl!)}
                          className="inline-flex items-center gap-2 rounded-lg border border-[#EBE3D8] bg-[#FAF6F0] px-2.5 py-1.5 text-[11px] font-semibold text-[#0A1428] hover:border-[#C2440F] cursor-pointer"
                        >
                          <img
                            src={app.proofImageUrl}
                            alt="Proof"
                            className="h-7 w-8 rounded object-cover"
                          />
                          <Eye className="h-3.5 w-3.5 text-[#C2440F]" />
                          Inspect Proof
                        </button>
                      )}
                    </div>

                    <input
                      type="text"
                      value={reviewNotes[app.id] ?? ''}
                      onChange={(e) =>
                        setReviewNotes((prev) => ({ ...prev, [app.id]: e.target.value }))
                      }
                      placeholder="Verification note (e.g. Verified seal broken / photo authentic)..."
                      className="w-full rounded-xl border border-[#EBE3D8] bg-white px-3 py-2 text-xs text-[#0A1428] focus:border-[#C2440F] focus:outline-none"
                    />

                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0A1428] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={(e) =>
                          setVerifiedChecked((prev) => ({
                            ...prev,
                            [app.id]: e.target.checked,
                          }))
                        }
                        className="h-3.5 w-3.5 accent-[#C2440F]"
                      />
                      Verified original bill items &amp; proof — confirm legitimacy
                    </label>

                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => handleDecide(app.id, 'ACCEPTED')}
                        className="btn-burnt inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Accept &amp; Issue Refund
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDecide(app.id, 'REJECTED')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#efb9b9] bg-white px-4 py-2 text-xs font-semibold text-[#b91c1c] hover:bg-[#fef2f2] transition-colors cursor-pointer"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Reject Claim
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Reviewed Refund Applications Ledger (Zero Employee Details) */}
      <section className="nex-panel bg-white overflow-hidden">
        <div className="border-b border-[#EBE3D8] bg-[#FAF6F0] px-5 py-3.5">
          <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
            Refund Decisions History ({reviewedApps.length})
          </h3>
        </div>
        {reviewedApps.length === 0 ? (
          <div className="py-10 px-6 text-center text-xs text-[#47526B]">
            Accepted and rejected refund applications will appear here.
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-[#EBE3D8]">
              {reviewedApps.map((app) => (
                <div key={`mob-${app.id}`} className="p-4 space-y-2 bg-white text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-mono-num font-bold text-[#C2440F]">
                      {app.invoiceNumber}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase shrink-0 ${
                        app.status === 'ACCEPTED'
                          ? 'bg-[#effaf4] text-[#157f5c]'
                          : 'bg-[#fdf2f2] text-[#b91c1c]'
                      }`}
                    >
                      {app.status}
                    </span>
                  </div>
                  <p className="font-medium text-[#0A1428]">
                    {app.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}
                  </p>
                  <p className="text-[11px] text-[#47526B]">
                    {app.legitimacyCheckNote || app.reason}
                  </p>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    {app.proofImageUrl ? (
                      <button
                        type="button"
                        onClick={() => setZoomedProofUrl(app.proofImageUrl!)}
                        className="inline-flex items-center gap-1 rounded border border-[#EBE3D8] bg-[#FAF6F0] px-2.5 py-1 text-[11px] font-semibold text-[#C2440F] cursor-pointer"
                      >
                        View Photo
                      </button>
                    ) : (
                      <span className="text-[11px] text-[#47526B]">No proof attached</span>
                    )}
                    <span className="font-mono-num font-bold text-[#0A1428]">
                      {formatINR(app.requestedRefundPaise)}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#EBE3D8] bg-[#FCFAF7] text-[11px] uppercase tracking-wider text-[#47526B]">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Bill No.</th>
                    <th className="px-5 py-3 font-semibold">Items</th>
                    <th className="px-5 py-3 font-semibold">Proof</th>
                    <th className="px-5 py-3 font-semibold">Verification Note</th>
                    <th className="px-5 py-3 font-semibold">Status</th>
                    <th className="px-5 py-3 font-semibold text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBE3D8]">
                  {reviewedApps.map((app) => (
                    <tr key={app.id} className="hover:bg-[#FFF9F4]">
                      <td className="px-5 py-3 font-mono-num font-bold text-[#C2440F]">
                        {app.invoiceNumber}
                      </td>
                      <td className="px-5 py-3 text-[#0A1428]">
                        {app.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}
                      </td>
                      <td className="px-5 py-3">
                        {app.proofImageUrl ? (
                          <button
                            type="button"
                            onClick={() => setZoomedProofUrl(app.proofImageUrl!)}
                            className="inline-flex items-center gap-1 rounded border border-[#EBE3D8] bg-[#FAF6F0] px-2 py-0.5 text-[11px] font-semibold text-[#C2440F] cursor-pointer"
                          >
                            View Photo
                          </button>
                        ) : (
                          <span className="text-[#47526B]">None</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-[#47526B]">
                        {app.legitimacyCheckNote || app.reason}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                            app.status === 'ACCEPTED'
                              ? 'bg-[#effaf4] text-[#157f5c]'
                              : 'bg-[#fdf2f2] text-[#b91c1c]'
                          }`}
                        >
                          {app.status}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right font-mono-num font-bold text-[#0A1428]">
                        {formatINR(app.requestedRefundPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Zoomed Proof Photo Inspector Modal */}
      {zoomedProofUrl && (
        <div
          onClick={() => setZoomedProofUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1428]/50 p-6 backdrop-blur-xs animate-backdrop-fade"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="nex-scroll-touch max-w-lg w-full max-h-[90dvh] overflow-y-auto rounded-2xl bg-white border border-[#EBE3D8] p-4 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between border-b border-[#EBE3D8] pb-2">
              <span className="text-xs font-bold text-[#0A1428]">Uploaded Refund Proof Photo</span>
              <button
                type="button"
                onClick={() => setZoomedProofUrl(null)}
                className="rounded-full p-1 text-[#47526B] hover:text-[#C2440F] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={zoomedProofUrl}
              alt="Zoomed proof"
              className="max-h-[70vh] w-full rounded-xl object-contain bg-[#FAF6F0]"
            />
          </div>
        </div>
      )}
    </div>
  );
};
