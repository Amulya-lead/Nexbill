import React, { useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Cloud,
  CloudOff,
  RefreshCw,
  ShoppingCart,
} from 'lucide-react';
import { syncOutboxToCloud } from '../core/retailStore';
import type { NexBillState } from '../core/types';

interface OfflineSyncWorkspaceProps {
  state: NexBillState;
  onUpdateState: (next: NexBillState) => void;
}

const OFFLINE_CAPABILITIES = [
  { op: 'Scanning & Item Search', policy: 'Works instantly using saved store prices', allowed: true },
  { op: 'Cash Bills & Receipts', policy: 'Continues normally with live branch stock checks', allowed: true },
  { op: 'UPI & Card Payments', policy: 'Accepted and marked for confirmation once online', allowed: true },
  { op: 'Custom Price Changes', policy: 'Paused until internet returns to protect margins', allowed: false },
  { op: 'Manager Overrides', policy: 'Available with pre-approved offline Manager PIN', allowed: false },
];

export const OfflineSyncWorkspace: React.FC<OfflineSyncWorkspaceProps> = ({
  state,
  onUpdateState,
}) => {
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const tenantBranches = state.branches.filter((b) => b.tenantId === state.activeTenantId);
  const branch = tenantBranches.find((b) => b.id === state.activeBranchId) ?? tenantBranches[0];
  const tenantOutbox = state.syncOutbox.filter((e) => e.tenantId === state.activeTenantId);
  const pendingCount = tenantOutbox.filter((e) => e.status === 'PENDING_OUTBOX').length;
  const isOnline = state.networkMode === 'ONLINE';

  const handleSyncAll = () => {
    const res = syncOutboxToCloud(state);
    if (!res.ok) {
      setSyncMessage('Store is currently offline. Reconnect internet first to upload pending bills.');
      return;
    }
    onUpdateState(res.state);
    setSyncMessage(
      res.syncedCount > 0
        ? `Uploaded ${res.syncedCount} offline record(s) cleanly to cloud reports.`
        : 'All branch bills are already synced.',
    );
  };

  return (
    <div className="space-y-6">
      <section className="nex-panel p-5 border-l-[3px] border-l-[#bf430a] flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#bf430a]">
            Offline Store Continuity
          </span>
          <h2 className="mt-0.5 font-display text-lg font-semibold text-[#071226]">
            Branch Sync Status &amp; Offline Queue
          </h2>
          <p className="mt-0.5 text-xs text-[#5c6c87]">
            Monitors branch connectivity and synchronizes offline bills once internet returns.
          </p>
        </div>

        <button
          type="button"
          onClick={handleSyncAll}
          className="btn-burnt inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold cursor-pointer shrink-0"
        >
          <RefreshCw className="h-4 w-4" />
          Sync Now ({pendingCount} pending)
        </button>
      </section>

      {syncMessage && (
        <div className="rounded-lg border border-[#d6e2f5] bg-[#f4f8fe] px-4 py-2.5 text-xs font-semibold text-[#071226]">
          {syncMessage}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="nex-panel p-5 space-y-2">
          <div className="flex items-center gap-2 text-[#bf430a]">
            <ShoppingCart className="h-4 w-4" />
            <span className="text-[11px] font-bold uppercase tracking-[0.12em]">Billing Counters</span>
          </div>
          <p className="font-display text-base font-bold text-[#071226]">
            {branch?.activeCounters ?? 1} Counters in {branch?.code}
          </p>
          <p className="text-xs text-[#5d6b83]">
            Every counter holds an instant copy of store prices and barcodes.
          </p>
        </div>

        <div className="nex-panel p-5 space-y-2 bg-[#faf7f2]">
          <div className="flex items-center gap-2 text-[#9b3509]">
            <Building2 className="h-4 w-4" />
            <span className="text-[11px] font-bold uppercase tracking-[0.12em]">
              Active Branch ({tenantBranches.length} total)
            </span>
          </div>
          <p className="font-display text-base font-bold text-[#071226]">{branch?.name}</p>
          <p className="text-xs text-[#5d6b83]">{branch?.address}</p>
        </div>

        <div className="nex-panel p-5 space-y-2">
          <div className="flex items-center gap-2 text-[#1956c7]">
            {isOnline ? <Cloud className="h-4 w-4" /> : <CloudOff className="h-4 w-4 text-[#b91c1c]" />}
            <span className="text-[11px] font-bold uppercase tracking-[0.12em]">Cloud Connection</span>
          </div>
          <p className="font-display text-base font-bold text-[#071226]">
            {isOnline ? 'Connected & Synced' : 'Offline Billing Active'}
          </p>
          <p className="text-xs text-[#5d6b83]">
            {pendingCount === 0
              ? 'All bills safely backed up.'
              : `${pendingCount} bill(s) waiting to upload once online.`}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="nex-panel p-5 lg:col-span-5 space-y-3">
          <h3 className="font-display text-base font-bold text-[#071226]">
            Offline Store Rules
          </h3>
          <div className="divide-y divide-[#eee7df] rounded-lg border border-[#e4dcd3] bg-white">
            {OFFLINE_CAPABILITIES.map((row) => (
              <div key={row.op} className="p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#071226]">{row.op}</span>
                  <span
                    className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                      row.allowed
                        ? 'bg-[#ecfdf5] text-[#157f5c]'
                        : 'bg-[#fff1e6] text-[#bf430a]'
                    }`}
                  >
                    {row.allowed ? 'Available' : 'Protected'}
                  </span>
                </div>
                <p className="mt-1 text-[#5d6b83]">{row.policy}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="nex-panel p-5 lg:col-span-7 space-y-3">
          <h3 className="font-display text-base font-bold text-[#071226]">
            Cloud Sync Queue ({tenantOutbox.length})
          </h3>
          {tenantOutbox.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#dfd6cc] bg-[#faf7f2] py-14 text-center text-xs text-[#647188]">
              Completed bills and stock updates waiting for or synced to cloud backup will appear here.
            </div>
          ) : (
            <div className="divide-y divide-[#eee7df] rounded-lg border border-[#e4dcd3] bg-white max-h-[32rem] overflow-y-auto">
              {tenantOutbox.map((evt) => (
                <div
                  key={evt.eventId}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-num font-bold text-[#071226]">{evt.aggregateId}</span>
                      <span className="rounded bg-[#f1eae4] px-2 py-0.5 text-[10px] font-semibold text-[#7a2b0b]">
                        {evt.counterId}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[#5d6b83]">{evt.payloadSummary}</p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[10px] font-bold ${
                      evt.status === 'SYNCED_CLOUD'
                        ? 'bg-[#ecfdf5] text-[#157f5c]'
                        : 'bg-[#fef3c7] text-[#b45309]'
                    }`}
                  >
                    {evt.status === 'SYNCED_CLOUD' && <CheckCircle2 className="h-3 w-3" />}
                    {evt.status === 'SYNCED_CLOUD' ? 'Synced' : 'Waiting for Internet'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
