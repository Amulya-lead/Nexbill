import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Building2,
  Cloud,
  CloudOff,
  Download,
  Home,
  Layers,
  LogOut,
  Monitor,
  Package,
  ShieldCheck,
  ShoppingCart,
  Upload,
  UserCheck,
} from 'lucide-react';
import { DesktopTitleBar } from './components/DesktopTitleBar';
import { HomePage } from './components/HomePage';
import { LoginPortal } from './components/LoginPortal';
import { NexBillBrand } from './components/NexBillBrand';
import { OverviewWorkspace, type WorkspaceTab } from './components/OverviewWorkspace';
import { PosTerminalWorkspace } from './components/PosTerminalWorkspace';
import { InventoryProcurementWorkspace } from './components/InventoryProcurementWorkspace';
import { PaymentsRiskWorkspace } from './components/PaymentsRiskWorkspace';
import { OfflineSyncWorkspace } from './components/OfflineSyncWorkspace';
import { ReportsAuditWorkspace } from './components/ReportsAuditWorkspace';
import {
  getActiveEmployeeName,
  switchBranch,
  switchTenant,
  toggleNetworkMode,
} from './core/retailStore';
import { useNexBillStore } from './core/useNexBillStore';
import type { NexBillState } from './core/types';

type SurfaceView = 'home' | 'login' | 'workspace';

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Dashboard', subtitle: 'Store overview', icon: Activity },
  { id: 'pos', label: 'Billing Counter', subtitle: 'Scan & checkout', icon: ShoppingCart },
  { id: 'inventory', label: 'Products & Stock', subtitle: 'Inventory & orders', icon: Package },
  { id: 'payments', label: 'Payments & Returns', subtitle: 'UPI, refunds & alerts', icon: ShieldCheck },
  { id: 'offline', label: 'Sync Status', subtitle: 'Offline queue', icon: Layers },
  { id: 'reports', label: 'Reports & Shifts', subtitle: 'GST & drawer closing', icon: BarChart3 },
];

export function App() {
  const { state, isDesktopApp, commitState, refreshFromStoreApi, setActiveCounter } =
    useNexBillStore();
  const [surface, setSurface] = useState<SurfaceView>('home');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  );
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setClockText(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  const handleExportBackup = async () => {
    if (window.nexbillDesktop) {
      const res = await window.nexbillDesktop.exportBackup(state);
      if (res.ok) setBackupNotice(`Backup saved to ${res.filePath}`);
      return;
    }
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `NexBill-Backup-${new Date().toISOString().slice(0, 10)}.nexbill.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupNotice('Store backup file downloaded.');
  };

  const handleImportBackup = async () => {
    if (window.nexbillDesktop) {
      const res = await window.nexbillDesktop.importBackup();
      if (res.ok && res.data && Array.isArray(res.data.tenants)) {
        commitState(res.data);
        setBackupNotice('Store backup restored successfully.');
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleBrowserFileRestore = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as NexBillState;
        if (parsed && Array.isArray(parsed.tenants) && Array.isArray(parsed.products)) {
          commitState(parsed);
          setBackupNotice('Store backup restored successfully.');
        }
      } catch {
        setBackupNotice('Invalid NexBill backup file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  if (surface === 'home') {
    return (
      <HomePage
        isDesktopApp={isDesktopApp}
        onOpenSignIn={() => setSurface('login')}
      />
    );
  }

  if (surface === 'login' || state.tenants.length === 0) {
    return (
      <LoginPortal
        state={state}
        onBackHome={() => setSurface('home')}
        onUpdateState={commitState}
        onRefreshStore={refreshFromStoreApi}
        onEnterWorkspace={(destination) => {
          setActiveTab(destination);
          setSurface('workspace');
        }}
      />
    );
  }

  const tenant = state.tenants.find((t) => t.id === state.activeTenantId) ?? state.tenants[0];
  const tenantBranches = state.branches.filter((b) => b.tenantId === tenant.id);
  const branch = tenantBranches.find((b) => b.id === state.activeBranchId) ?? tenantBranches[0];
  const pendingOutboxCount = state.syncOutbox.filter(
    (e) => e.tenantId === tenant.id && e.status === 'PENDING_OUTBOX',
  ).length;
  const isOnline = state.networkMode === 'ONLINE';
  const operatorName = getActiveEmployeeName(state);

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-[#f7f4ef] text-[#071226]">
      <DesktopTitleBar title="NexBill Retail OS" />
      <div className="relative flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
      <input
        ref={fileInputRef}
        type="file"
        accept=".json"
        onChange={handleBrowserFileRestore}
        className="hidden"
      />

      {/* Warm Stone Editorial Navigation Rail */}
      <aside className="relative z-10 lg:w-68 shrink-0 bg-[#EFECE6] text-[#0D1520] flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[#0D1520]/8 lg:h-full lg:overflow-y-auto">
        <div className="p-5 space-y-6">
          <NexBillBrand variant="full" theme="light" size="md" />

          <div className="rounded-lg border border-[#0D1520]/8 bg-[#FAF8F5] p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#4E5968]">
              <Building2 className="h-3.5 w-3.5 text-[#B84A24]" />
              Active Business & Branch
            </div>

            <select
              aria-label="Select Business"
              value={tenant.id}
              onChange={(e) => commitState(switchTenant(state, e.target.value))}
              className="w-full rounded-md border border-[#0D1520]/12 bg-white px-3 py-2 text-xs font-semibold text-[#0D1520] focus:border-[#B84A24] focus:outline-none"
            >
              {state.tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.city})
                </option>
              ))}
            </select>

            <select
              aria-label="Select Store Branch"
              value={branch?.id ?? ''}
              onChange={(e) => commitState(switchBranch(state, e.target.value))}
              className="w-full rounded-md border border-[#0D1520]/12 bg-white px-3 py-2 text-xs font-medium text-[#4E5968] focus:border-[#B84A24] focus:outline-none"
            >
              {tenantBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                </option>
              ))}
            </select>
          </div>

          <nav className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`group flex items-center gap-3 rounded-md border px-3 py-2.5 text-left transition-all cursor-pointer ${
                    active
                      ? 'border-[#0D1520]/10 bg-white text-[#0D1520] shadow-[0_1px_2px_rgba(13,21,32,0.05)]'
                      : 'border-transparent text-[#4E5968] hover:bg-white/60 hover:text-[#0D1520]'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-[#B84A24]' : 'text-[#7C8796] group-hover:text-[#B84A24]'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold leading-tight truncate">{item.label}</div>
                    <div className="text-[10px] truncate text-[#7C8796]">
                      {item.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Operator & Backup Controls */}
        <div className="p-5 border-t border-[#0D1520]/8 space-y-2.5">
          <div className="rounded-lg border border-[#0D1520]/8 bg-[#FAF8F5] p-3 text-[11px] space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[#4E5968]">Operator</span>
              <span className="font-semibold text-[#0D1520]">{operatorName}</span>
            </div>
            <div className="flex items-center justify-between text-[#4E5968]">
              <span>Role</span>
              <span className="font-semibold text-[#B84A24]">{state.activeRole}</span>
            </div>
            <div className="flex items-center justify-between text-[#4E5968]">
              <span>Pending Syncs</span>
              <span className="font-mono-num font-semibold text-[#0D1520]">{pendingOutboxCount}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleExportBackup}
              className="inline-flex items-center justify-center gap-1 rounded-md border border-[#0D1520]/10 bg-white py-2 text-[11px] font-semibold text-[#0D1520] hover:border-[#B84A24] transition-colors cursor-pointer"
            >
              <Download className="h-3 w-3 text-[#B84A24]" />
              Backup
            </button>
            <button
              type="button"
              onClick={handleImportBackup}
              className="inline-flex items-center justify-center gap-1 rounded-md border border-[#0D1520]/10 bg-white py-2 text-[11px] font-semibold text-[#0D1520] hover:border-[#B84A24] transition-colors cursor-pointer"
            >
              <Upload className="h-3 w-3 text-[#B84A24]" />
              Restore
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSurface('login')}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-[#0D1520]/10 bg-white py-2.5 text-[11px] font-semibold text-[#0D1520] hover:border-[#B84A24] transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5 text-[#B84A24]" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0 lg:overflow-y-auto bg-[#F6F3EE]">
        <header
          className="sticky top-0 z-20 bg-[#FAF8F5]/95 backdrop-blur-md px-5 py-3.5 md:px-8"
          style={{ borderBottom: '1px solid rgba(13, 21, 32, 0.06)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs text-[#4E5968]">
                <span className="font-semibold text-[#0D1520]">{tenant.name}</span>
                <span>·</span>
                <span>{branch?.name}</span>
              </div>
              <h1 className="font-serif-editorial text-xl md:text-[1.45rem] font-normal text-[#0D1520]">
                {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="hidden xl:inline-flex items-center gap-1.5 rounded-md border border-[#0D1520]/10 bg-white px-3 py-1.5 font-mono-num text-xs font-medium text-[#0D1520]">
                <Monitor className="h-3.5 w-3.5 text-[#B84A24]" />
                {isDesktopApp ? 'Desktop App' : 'Web App'} · {clockText}
              </span>

              <div className="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-[#0D1520]/10 bg-white px-3 py-1.5 text-xs font-medium text-[#4E5968]">
                <UserCheck className="h-3.5 w-3.5 text-[#B84A24]" />
                <span className="text-[#0D1520] font-semibold">{operatorName}</span>
                <span className="text-[#0D1520]/20">|</span>
                <span className="font-mono-num text-[#0D1520]">{state.activeCounterId}</span>
              </div>

              <button
                type="button"
                onClick={() => commitState(toggleNetworkMode(state))}
                className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  isOnline
                    ? 'border-[#b9decb] bg-[#f1fbf6] text-[#146c4e] hover:bg-[#e3f7ec]'
                    : 'border-[#f1bca0] bg-[#fff4ec] text-[#9b3509] hover:bg-[#ffe8d8]'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    isOnline ? 'bg-[#157f5c]' : 'bg-[#B84A24]'
                  }`}
                />
                {isOnline ? (
                  <>
                    <Cloud className="h-3.5 w-3.5" />
                    Internet Connected
                  </>
                ) : (
                  <>
                    <CloudOff className="h-3.5 w-3.5" />
                    Offline Mode
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setSurface('home')}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#0D1520]/10 bg-white px-3 py-1.5 text-xs font-semibold text-[#0D1520] hover:border-[#B84A24] transition-colors cursor-pointer"
              >
                <Home className="h-3.5 w-3.5 text-[#B84A24]" />
                Home
              </button>
            </div>
          </div>
        </header>

        {backupNotice && (
          <div className="mx-5 md:mx-8 mt-4 flex items-center justify-between rounded-lg border border-[#cfe5da] bg-[#f1fbf6] px-4 py-2.5 text-xs font-semibold text-[#146c4e]">
            <span>{backupNotice}</span>
            <button
              type="button"
              onClick={() => setBackupNotice(null)}
              className="underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        <main
          key={activeTab}
          className="flex-1 px-5 py-6 md:px-8 max-w-[1440px] w-full mx-auto animate-page-enter"
        >
          {activeTab === 'overview' && (
            <OverviewWorkspace state={state} onNavigate={setActiveTab} />
          )}
          {activeTab === 'pos' && (
            <PosTerminalWorkspace
              state={state}
              onUpdateState={commitState}
              onCounterChange={setActiveCounter}
              onOpenInventory={() => setActiveTab('inventory')}
            />
          )}
          {activeTab === 'inventory' && (
            <InventoryProcurementWorkspace state={state} onUpdateState={commitState} />
          )}
          {activeTab === 'payments' && (
            <PaymentsRiskWorkspace state={state} onUpdateState={commitState} />
          )}
          {activeTab === 'offline' && (
            <OfflineSyncWorkspace state={state} onUpdateState={commitState} />
          )}
          {activeTab === 'reports' && <ReportsAuditWorkspace state={state} />}
        </main>
      </div>
      </div>
    </div>
  );
}

export default App;
