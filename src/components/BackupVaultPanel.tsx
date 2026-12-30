import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Download,
  HardDriveDownload,
  RefreshCw,
  UploadCloud,
  X,
} from 'lucide-react';
import { formatINR } from '../core/money';
import { getAuthToken } from '../core/authClient';
import {
  createBackupNow,
  extractRestorableBackupState,
  fetchBackupCatalog,
  loadArchivedBackupState,
} from '../core/backupService';
import {
  printStoreBackupPdfReport,
  type StoreBackupPdfInput,
} from '../core/receiptPrinter';
import type { BackupCatalogSummary, BackupSnapshotMeta, NexBillState } from '../core/types';

interface BackupVaultPanelProps {
  state: NexBillState;
  onRestoreState: (next: NexBillState) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const BackupVaultPanel: React.FC<BackupVaultPanelProps> = ({
  state,
  onRestoreState,
}) => {
  const [catalog, setCatalog] = useState<BackupCatalogSummary | null>(null);
  const [busy, setBusy] = useState<'manual' | 'daily' | 'restore' | 'refresh' | null>(null);
  const [pdfPreview, setPdfPreview] = useState<StoreBackupPdfInput | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadCatalog = useCallback(async () => {
    setBusy((cur) => cur ?? 'refresh');
    try {
      const next = await fetchBackupCatalog(state);
      setCatalog(next);
    } finally {
      setBusy((cur) => (cur === 'refresh' ? null : cur));
    }
  }, [state]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const handleManualBackup = async () => {
    setBusy('manual');
    try {
      const res = await createBackupNow('manual', state, true);
      setFeedback({ type: res.ok ? 'ok' : 'err', text: res.message });
      await loadCatalog();
    } finally {
      setBusy(null);
    }
  };

  const handleDailyBackup = async () => {
    setBusy('daily');
    try {
      const res = await createBackupNow('daily', state, false);
      setFeedback({ type: res.ok ? 'ok' : 'err', text: res.message });
      await loadCatalog();
    } finally {
      setBusy(null);
    }
  };

  const handleDesktopRestore = async () => {
    if (window.nexbillDesktop?.importBackup) {
      setBusy('restore');
      try {
        const res = await window.nexbillDesktop.importBackup(getAuthToken('retail'));
        if (res.ok && res.data && Array.isArray(res.data.tenants)) {
          onRestoreState(res.data);
          setFeedback({ type: 'ok', text: 'Backup snapshot restored into NexBill workspace.' });
        }
      } finally {
        setBusy(null);
      }
    }
  };

  const handleFileRestore = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy('restore');
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      const restored = extractRestorableBackupState(raw);
      if (!restored) {
        setFeedback({ type: 'err', text: 'Invalid NexBill backup JSON file.' });
      } else {
        onRestoreState(restored);
        setFeedback({
          type: 'ok',
          text: `Restored backup (${restored.invoices.length} bills, ${restored.tenants.length} stores).`,
        });
      }
      setBusy(null);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const buildPdfPayloadFromState = (
    snapState: NexBillState,
    meta: BackupSnapshotMeta,
  ): StoreBackupPdfInput => {
    const activeTenant = snapState.tenants.find((t) => t.id === state.activeTenantId) ?? snapState.tenants[0];
    const tenantId = activeTenant?.id ?? state.activeTenantId;
    const activeBranch = snapState.branches.find(
      (b) => b.tenantId === tenantId && b.id === state.activeBranchId,
    ) ?? snapState.branches.find((b) => b.tenantId === tenantId);

    const tenantInvoices = snapState.invoices.filter((i) => i.tenantId === tenantId);
    const tenantProducts = snapState.products.filter((p) => p.tenantId === tenantId);

    let cashPaise = 0;
    let upiPaise = 0;
    let cardPaise = 0;
    let totalRevenuePaise = 0;
    let gstTotalPaise = 0;

    for (const inv of tenantInvoices) {
      if (inv.status === 'RETURNED') continue;
      totalRevenuePaise += inv.grandTotalPaise;
      gstTotalPaise += inv.cgstTotalPaise + inv.sgstTotalPaise;
      if (inv.payment.method === 'CASH') cashPaise += inv.grandTotalPaise;
      else if (inv.payment.method === 'UPI_RAZORPAY') upiPaise += inv.grandTotalPaise;
      else if (inv.payment.method === 'CARD_RAZORPAY') cardPaise += inv.grandTotalPaise;
    }

    return {
      fileName: meta.fileName.replace(/\.json$/i, '.pdf'),
      dateLabel: meta.dateLabel,
      backupKind: meta.kind,
      storeName: activeTenant?.name ?? 'NexBill Store',
      gstin: activeTenant?.gstin,
      branchName: activeBranch?.name ?? 'Main Branch',
      cashPaise,
      upiPaise,
      cardPaise,
      totalRevenuePaise,
      gstTotalPaise,
      productsCount: tenantProducts.length,
      invoices: tenantInvoices.map((inv) => ({
        invoiceNumber: inv.invoiceNumber,
        createdAt: inv.createdAt,
        method:
          inv.payment.method === 'CASH'
            ? 'Cash'
            : inv.payment.method === 'UPI_RAZORPAY'
              ? 'UPI'
              : 'Card',
        itemsSummary: inv.lines.map((l) => `${l.qty}× ${l.name}`).join(', '),
        grandTotalPaise: inv.grandTotalPaise,
      })),
    };
  };

  const handleDownloadEntry = async (meta: BackupSnapshotMeta) => {
    const snap = await loadArchivedBackupState(meta, state);
    const payload = buildPdfPayloadFromState(snap, meta);
    setPdfPreview(payload);
  };

  return (
    <div className="space-y-6 animate-card-enter">
      {/* Dual Backup Controls: Normal Manual Backup + Daily Basis Auto-Backup */}
      <div className="nex-panel bg-white p-6 space-y-5 border-l-4 border-l-[#C2440F]">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#C2440F]">
              Resilient Store &amp; Bill Vault
            </p>
            <h2 className="mt-1 font-serif-editorial text-xl font-normal text-[#0A1428]">
              Normal Backups &amp; Daily Basis Snapshots
            </h2>
            <p className="mt-1 text-xs text-[#47526B]">
              Every completed bill, product catalog item, revenue total, deletion, and malpractice record is backed up automatically every day and can be backed up on demand anytime.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleManualBackup()}
              className="btn-burnt inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              <HardDriveDownload className="h-4 w-4" />
              {busy === 'manual' ? 'Backing Up...' : 'Normal Backup Now'}
            </button>

            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleDailyBackup()}
              className="inline-flex items-center gap-2 rounded-xl border border-[#C2440F] bg-[#FFF4EC] px-4 py-2.5 text-xs font-semibold text-[#C2440F] hover:bg-[#C2440F] hover:text-white transition-colors cursor-pointer disabled:opacity-60"
            >
              <CalendarClock className="h-4 w-4" />
              {busy === 'daily' ? 'Saving Daily...' : 'Save Daily Backup'}
            </button>

            {typeof window !== 'undefined' && window.nexbillDesktop?.importBackup ? (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleDesktopRestore()}
                className="inline-flex items-center gap-2 rounded-xl border border-[#EBE3D8] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F] transition-colors cursor-pointer"
              >
                <UploadCloud className="h-4 w-4 text-[#C2440F]" />
                Restore
              </button>
            ) : (
              <label className="inline-flex items-center gap-2 rounded-xl border border-[#EBE3D8] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F] transition-colors cursor-pointer">
                <UploadCloud className="h-4 w-4 text-[#C2440F]" />
                Restore
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={handleFileRestore}
                  className="hidden"
                />
              </label>
            )}
          </div>
        </div>

        {feedback && (
          <div
            className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-semibold ${
              feedback.type === 'ok'
                ? 'border-[#b9dfd0] bg-[#effaf4] text-[#13694b]'
                : 'border-[#efb9b9] bg-[#fdf2f2] text-[#b91c1c]'
            }`}
          >
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {feedback.text}
            </span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
          <div className="rounded-xl border border-[#EBE3D8] bg-[#FAF6F0] p-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#47526B]">
              Daily Basis Archives
            </span>
            <p className="mt-1.5 font-mono-num text-2xl font-bold text-[#0A1428]">
              {catalog?.daily.length ?? 0}
            </p>
            <p className="mt-0.5 text-[11px] text-[#47526B] truncate">
              {catalog?.dailyDir ?? 'Synchronizing backup path...'}
            </p>
          </div>

          <div className="rounded-xl border border-[#EBE3D8] bg-[#FAF6F0] p-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#47526B]">
              Normal On-Demand Backups
            </span>
            <p className="mt-1.5 font-mono-num text-2xl font-bold text-[#C2440F]">
              {catalog?.manual.length ?? 0}
            </p>
            <p className="mt-0.5 text-[11px] text-[#47526B] truncate">
              {catalog?.manualDir ?? 'Downloadable .json snapshots'}
            </p>
          </div>

          <div className="rounded-xl border border-[#EBE3D8] bg-[#FAF6F0] p-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#47526B]">
              Protected Bills in Current Store
            </span>
            <p className="mt-1.5 font-mono-num text-2xl font-bold text-[#157f5c]">
              {state.invoices.length}
            </p>
            <p className="mt-0.5 text-[11px] text-[#47526B]">
              Auto-saved locally &amp; synced to cloud
            </p>
          </div>
        </div>
      </div>

      {/* Daily Basis Backup History Table */}
      <div className="nex-panel bg-white overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#EBE3D8] bg-[#FAF6F0] px-5 py-3.5">
          <div>
            <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
              Daily Basis Automatic Backups
            </h3>
            <p className="text-xs text-[#47526B]">
              One formatted PDF backup report generated per day (`nexbill-daily-YYYY-MM-DD.pdf`).
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadCatalog()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#EBE3D8] bg-white px-3 py-1.5 text-xs font-semibold text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#C2440F] ${busy === 'refresh' ? 'animate-spin' : ''}`} />
            Refresh List
          </button>
        </div>

        {!catalog || catalog.daily.length === 0 ? (
          <div className="py-10 px-6 text-center text-xs text-[#47526B]">
            Click <strong>Save Daily Backup</strong> above to create today&apos;s snapshot immediately.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#EBE3D8] bg-[#FCFAF7] text-[11px] uppercase tracking-wider text-[#47526B]">
                <tr>
                  <th className="px-5 py-3 font-semibold">Date</th>
                  <th className="px-5 py-3 font-semibold">File</th>
                  <th className="px-5 py-3 font-semibold">Bills Stored</th>
                  <th className="px-5 py-3 font-semibold">Revenue Captured</th>
                  <th className="px-5 py-3 font-semibold">Size</th>
                  <th className="px-5 py-3 font-semibold text-right">Download</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBE3D8]">
                {catalog.daily.map((item) => (
                  <tr key={item.fileName} className="hover:bg-[#FFF9F4] transition-colors">
                    <td className="px-5 py-3 font-mono-num font-bold text-[#0A1428]">
                      {item.dateLabel}
                    </td>
                    <td className="px-5 py-3 font-mono-num text-[#47526B]">
                      {item.fileName.replace(/\.json$/i, '.pdf')}
                    </td>
                    <td className="px-5 py-3 font-mono-num font-semibold text-[#0A1428]">
                      {item.billsCount}
                    </td>
                    <td className="px-5 py-3 font-mono-num font-bold text-[#C2440F]">
                      {formatINR(item.totalRevenuePaise)}
                    </td>
                    <td className="px-5 py-3 font-mono-num text-[#47526B]">
                      {formatBytes(item.sizeBytes)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void handleDownloadEntry(item)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#F2CDB3] bg-[#FFF4EC] px-3 py-1 text-[11px] font-semibold text-[#C2440F] hover:bg-[#C2440F] hover:text-white transition-colors cursor-pointer"
                      >
                        <Download className="h-3 w-3" />
                        PDF
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Normal Manual Backups List */}
      {catalog && catalog.manual.length > 0 && (
        <div className="nex-panel bg-white overflow-hidden">
          <div className="border-b border-[#EBE3D8] bg-[#FAF6F0] px-5 py-3.5">
            <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
              Manual Normal Backups ({catalog.manual.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#EBE3D8] bg-[#FCFAF7] text-[11px] uppercase tracking-wider text-[#47526B]">
                <tr>
                  <th className="px-5 py-3 font-semibold">Saved Time</th>
                  <th className="px-5 py-3 font-semibold">Snapshot File</th>
                  <th className="px-5 py-3 font-semibold">Bills Stored</th>
                  <th className="px-5 py-3 font-semibold">Revenue</th>
                  <th className="px-5 py-3 font-semibold text-right">Download</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBE3D8]">
                {catalog.manual.map((item) => (
                  <tr key={item.fileName} className="hover:bg-[#FFF9F4] transition-colors">
                    <td className="px-5 py-3 text-[#47526B]">
                      {new Date(item.createdAt).toLocaleString()}
                    </td>
                    <td className="px-5 py-3 font-mono-num text-[#0A1428]">
                      {item.fileName.replace(/\.json$/i, '.pdf')}
                    </td>
                    <td className="px-5 py-3 font-mono-num font-semibold text-[#0A1428]">
                      {item.billsCount}
                    </td>
                    <td className="px-5 py-3 font-mono-num font-bold text-[#C2440F]">
                      {formatINR(item.totalRevenuePaise)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void handleDownloadEntry(item)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#EBE3D8] bg-white px-3 py-1 text-[11px] font-semibold text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F] transition-colors cursor-pointer"
                      >
                        <Download className="h-3 w-3 text-[#C2440F]" />
                        PDF
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Store Backup PDF Preview & Download Modal */}
      {pdfPreview && (
        <div
          onClick={() => setPdfPreview(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1428]/45 p-4 backdrop-blur-xs animate-backdrop-fade"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[#EBE3D8] bg-[#FAF6F0] p-5 sm:p-6 shadow-2xl space-y-4 animate-card-enter"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#C2440F]">
                  {pdfPreview.backupKind === 'daily' ? 'Daily Automatic Backup PDF' : 'Manual Backup PDF'}
                </span>
                <h3 className="font-serif-editorial text-xl font-normal text-[#0A1428]">
                  {pdfPreview.fileName}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const res = await printStoreBackupPdfReport(pdfPreview);
                    if (res.ok) {
                      setFeedback({
                        type: 'ok',
                        text: res.filePath
                          ? `Saved PDF backup to ${res.filePath}`
                          : `Opened PDF save/print dialog for ${pdfPreview.fileName}.`,
                      });
                    } else if (res.error && res.error !== 'Save cancelled') {
                      setFeedback({ type: 'err', text: res.error });
                    }
                  }}
                  className="btn-burnt inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download / Save PDF
                </button>
                <button
                  type="button"
                  onClick={() => setPdfPreview(null)}
                  aria-label="Close PDF preview"
                  className="rounded-full border border-[#EBE3D8] bg-white p-1.5 text-[#47526B] hover:border-[#C2440F] hover:text-[#C2440F] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-[#e7dfd4] bg-white overflow-hidden shadow-sm">
              <div className="h-1.5 bg-gradient-to-r from-[#0A1428] via-[#C2440F] to-[#F29A63]" />
              <div className="p-5 space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[#EBE3D8] pb-3">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#C2440F]">
                      Confidential Store Snapshot Report
                    </p>
                    <h4 className="font-serif-editorial text-xl text-[#0A1428]">
                      {pdfPreview.storeName}
                    </h4>
                    <p className="text-xs text-[#47526B]">
                      {pdfPreview.branchName}
                      {pdfPreview.gstin ? ` · GSTIN ${pdfPreview.gstin}` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] uppercase tracking-wider text-[#47526B]">Backup Date</p>
                    <p className="font-mono-num text-sm font-bold text-[#C2440F]">
                      {pdfPreview.dateLabel}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                  <div className="rounded-xl bg-[#0A1428] p-3 text-white">
                    <span className="text-[10px] uppercase text-[#F29A63] block font-bold">Total Revenue</span>
                    <span className="font-mono-num text-base font-extrabold">{formatINR(pdfPreview.totalRevenuePaise)}</span>
                  </div>
                  <div className="rounded-xl border border-[#EBE3D8] bg-[#FAF6F0] p-3">
                    <span className="text-[10px] uppercase text-[#47526B] block font-bold">Cash</span>
                    <span className="font-mono-num text-base font-extrabold text-[#157f5c]">{formatINR(pdfPreview.cashPaise)}</span>
                  </div>
                  <div className="rounded-xl border border-[#EBE3D8] bg-[#FAF6F0] p-3">
                    <span className="text-[10px] uppercase text-[#47526B] block font-bold">UPI / QR</span>
                    <span className="font-mono-num text-base font-extrabold text-[#C2440F]">{formatINR(pdfPreview.upiPaise)}</span>
                  </div>
                  <div className="rounded-xl border border-[#EBE3D8] bg-[#FAF6F0] p-3">
                    <span className="text-[10px] uppercase text-[#47526B] block font-bold">Card</span>
                    <span className="font-mono-num text-base font-extrabold text-[#0A1428]">{formatINR(pdfPreview.cardPaise)}</span>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-y border-[#0A1428]/20 bg-[#FAF6F0] text-[10px] uppercase tracking-wider text-[#47526B]">
                      <tr>
                        <th className="px-3 py-2">#</th>
                        <th className="px-3 py-2">Bill No.</th>
                        <th className="px-3 py-2">Items</th>
                        <th className="px-3 py-2">Mode</th>
                        <th className="px-3 py-2">Date &amp; Time</th>
                        <th className="px-3 py-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EBE3D8]">
                      {pdfPreview.invoices.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-3 py-6 text-center text-[#47526B]">
                            No bills recorded in this store snapshot yet.
                          </td>
                        </tr>
                      ) : (
                        pdfPreview.invoices.map((inv, idx) => (
                          <tr key={`${inv.invoiceNumber}-${idx}`}>
                            <td className="px-3 py-2 font-mono-num text-[#47526B]">{idx + 1}</td>
                            <td className="px-3 py-2 font-mono-num font-bold text-[#C2440F]">{inv.invoiceNumber}</td>
                            <td className="px-3 py-2 text-[#0A1428]">{inv.itemsSummary}</td>
                            <td className="px-3 py-2 text-[#47526B]">{inv.method}</td>
                            <td className="px-3 py-2 text-[#47526B]">{new Date(inv.createdAt).toLocaleString()}</td>
                            <td className="px-3 py-2 text-right font-mono-num font-bold text-[#0A1428]">{formatINR(inv.grandTotalPaise)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
