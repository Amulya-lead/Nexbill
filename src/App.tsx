import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  Building2,
  Cloud,
  CloudOff,
  LogOut,
  Package,
  PackageMinus,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShoppingCart,
} from 'lucide-react';
import { DesktopTitleBar } from './components/DesktopTitleBar';
import { HomePage } from './components/HomePage';
import { LoginPortal, type LoginPrefill } from './components/LoginPortal';
import { NexBillBrand } from './components/NexBillBrand';
import { OverviewWorkspace, type WorkspaceTab } from './components/OverviewWorkspace';
import { PosTerminalWorkspace } from './components/PosTerminalWorkspace';
import { InventoryProcurementWorkspace } from './components/InventoryProcurementWorkspace';
import { PaymentsRiskWorkspace } from './components/PaymentsRiskWorkspace';
import { OutOfStockWorkspace } from './components/OutOfStockWorkspace';
import { DamagedStockWorkspace } from './components/DamagedStockWorkspace';
import { DarkStoreWorkspace } from './components/DarkStoreWorkspace';
import { KioskPosWorkspace } from './components/KioskPosWorkspace';
import { RefundsWorkspace } from './components/RefundsWorkspace';
import {
  switchBranch,
  toggleNetworkMode,
} from './core/retailStore';
import type { NexBillState, StoreOperatingMode } from './core/types';
import { useNexBillStore } from './core/useNexBillStore';

type SurfaceView = 'home' | 'login' | 'workspace';

const RETAIL_SESSION_KEY = 'nexbill_retail_auth_session_v1';
const LAST_SURFACE_KEY = 'nexbill_last_surface_v1';

function readLastSurface(): SurfaceView | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(LAST_SURFACE_KEY);
    if (val === 'home' || val === 'login' || val === 'workspace') return val;
    return null;
  } catch {
    return null;
  }
}

function writeLastSurface(next: SurfaceView) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAST_SURFACE_KEY, next);
  } catch {
    // ignore storage errors
  }
}

interface SavedRetailSession {
  authenticated: boolean;
  employeeId: string;
  tenantId: string;
  branchId: string;
  counterId: string;
  activeTab: WorkspaceTab;
}

function readSavedRetailSession(): SavedRetailSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(RETAIL_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedRetailSession>;
    if (!parsed.authenticated || !parsed.employeeId) return null;
    const validTab: WorkspaceTab =
      parsed.activeTab === 'pos' ||
      parsed.activeTab === 'inventory' ||
      parsed.activeTab === 'out-of-stock' ||
      parsed.activeTab === 'damaged' ||
      parsed.activeTab === 'payments' ||
      parsed.activeTab === 'refunds' ||
      parsed.activeTab === 'overview'
        ? parsed.activeTab
        : 'pos';
    return {
      authenticated: true,
      employeeId: parsed.employeeId,
      tenantId: parsed.tenantId ?? '',
      branchId: parsed.branchId ?? '',
      counterId: parsed.counterId ?? 'CTR-01',
      activeTab: validTab,
    };
  } catch {
    return null;
  }
}

function writeSavedRetailSession(session: SavedRetailSession) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RETAIL_SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore storage quota errors
  }
}

function clearSavedRetailSession() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(RETAIL_SESSION_KEY);
  } catch {
    // ignore
  }
}

const MODE_META: Record<
  StoreOperatingMode,
  {
    label: string;
    badgeClass: string;
    visibleTabs: WorkspaceTab[];
    tabLabels: Partial<Record<WorkspaceTab, { label: string; subtitle: string }>>;
  }
> = {
  STORE: {
    label: 'Store',
    badgeClass: 'border-[#F2CDB3] bg-[#FFF4EC] text-[#C2440F]',
    visibleTabs: ['pos', 'inventory', 'out-of-stock', 'damaged', 'payments', 'refunds', 'overview'],
    tabLabels: {},
  },
  KIOSK: {
    label: 'Kiosk',
    badgeClass: 'border-[#bde3cf] bg-[#effaf4] text-[#157f5c]',
    visibleTabs: ['pos', 'inventory', 'out-of-stock', 'payments', 'refunds', 'overview'],
    tabLabels: {
      pos: { label: 'Express Counter', subtitle: 'Quick kiosk billing' },
      inventory: { label: 'Quick Menu', subtitle: 'Items & prices' },
      refunds: { label: 'Refunds', subtitle: 'AI proof check & claims' },
    },
  },
  DARK_STORE: {
    label: 'Dark Store',
    badgeClass: 'border-[#cfd7e6] bg-[#f1f4f9] text-[#0A1428]',
    visibleTabs: ['pos', 'inventory', 'out-of-stock', 'damaged', 'payments', 'refunds', 'overview'],
    tabLabels: {
      pos: { label: 'Dispatch & Picking', subtitle: 'Pack & bill orders' },
      inventory: { label: 'Warehouse Stock', subtitle: 'Bins & restocking' },
      payments: { label: 'Orders & Invoices', subtitle: 'Stored invoices' },
      refunds: { label: 'Returns', subtitle: 'RTO & proof check' },
    },
  },
};

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'pos', label: 'Billing Counter', subtitle: 'Scan & bill orders', icon: ShoppingCart },
  { id: 'inventory', label: 'Products & Stock', subtitle: 'Add items & stock', icon: Package },
  { id: 'out-of-stock', label: 'Out of Stock', subtitle: 'Zero-stock alerts', icon: AlertOctagon },
  { id: 'damaged', label: 'Damaged Things', subtitle: 'Report damaged items', icon: PackageMinus },
  { id: 'payments', label: 'Sales & Bills', subtitle: 'Stored bills & print', icon: Receipt },
  { id: 'refunds', label: 'Refunds', subtitle: 'Claims & proof check', icon: RotateCcw },
  { id: 'overview', label: 'Dashboard', subtitle: 'Collections & calendar', icon: Activity },
];

export function App() {
  const { state, isDesktopApp, commitState, refreshFromStoreApi } = useNexBillStore();
  const [surface, setSurface] = useState<SurfaceView>(() => {
    const saved = readSavedRetailSession();
    if (saved?.authenticated) return 'workspace';
    const last = readLastSurface();
    if (last === 'login') return 'login';
    return 'home';
  });
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(
    () => readSavedRetailSession()?.activeTab ?? 'pos',
  );
  const [loginPrefill, setLoginPrefill] = useState<LoginPrefill | null>(null);
  const [isRefreshingPage, setIsRefreshingPage] = useState(false);
  const [sliderCollapsed, setSliderCollapsed] = useState(false);
  const hasRestoredSessionRef = useRef(false);

  // Remember the active screen across browser/desktop refreshes
  useEffect(() => {
    writeLastSurface(surface);
  }, [surface]);

  // Restore saved login once across page refreshes or after initial cloud/API hydration
  useEffect(() => {
    const saved = readSavedRetailSession();
    if (!saved?.authenticated) return;
    if (state.tenants.length === 0 || state.employees.length === 0) return;

    // Keep the user on workspace while hydration completes; only drop to login if the saved staff ID is actually absent
    const matchedEmp = state.employees.find((e) => e.id === saved.employeeId);
    if (!matchedEmp) {
      clearSavedRetailSession();
      hasRestoredSessionRef.current = false;
      setSurface('login');
      return;
    }

    if (surface !== 'workspace') {
      setActiveTab(saved.activeTab);
      setSurface('workspace');
    }

    if (!hasRestoredSessionRef.current) {
      hasRestoredSessionRef.current = true;
      const needsContextRestore =
        state.activeEmployeeId !== matchedEmp.id ||
        (saved.tenantId &&
          state.tenants.some((t) => t.id === saved.tenantId) &&
          state.activeTenantId !== saved.tenantId);

      if (needsContextRestore) {
        const targetTenantId = state.tenants.some((t) => t.id === saved.tenantId)
          ? saved.tenantId
          : matchedEmp.tenantId;
        const targetBranchId = state.branches.some(
          (b) => b.id === saved.branchId && b.tenantId === targetTenantId,
        )
          ? saved.branchId
          : matchedEmp.branchId;
        commitState({
          ...state,
          activeTenantId: targetTenantId,
          activeBranchId: targetBranchId,
          activeEmployeeId: matchedEmp.id,
          activeRole: matchedEmp.role,
          activeCounterId: saved.counterId || state.activeCounterId,
        });
      }
    }
  }, [commitState, state, surface]);

  // Keep saved session updated as user switches workspace tabs, stores, or branches
  useEffect(() => {
    if (surface !== 'workspace') return;
    const saved = readSavedRetailSession();
    const empId = state.activeEmployeeId || saved?.employeeId;
    if (!empId) return;
    writeSavedRetailSession({
      authenticated: true,
      employeeId: empId,
      tenantId: state.activeTenantId,
      branchId: state.activeBranchId,
      counterId: state.activeCounterId,
      activeTab,
    });
  }, [surface, activeTab, state.activeEmployeeId, state.activeTenantId, state.activeBranchId, state.activeCounterId]);

  const handleOpenSwitchLogin = async (prefill?: LoginPrefill) => {
    hasRestoredSessionRef.current = false;
    clearSavedRetailSession();
    await refreshFromStoreApi(true);
    setLoginPrefill(prefill ?? null);
    setSurface('login');
  };

  const handleWorkspaceRefresh = () => {
    setIsRefreshingPage(true);
    if (window.nexbillDesktop?.reloadApp) {
      void window.nexbillDesktop.reloadApp().finally(() => setIsRefreshingPage(false));
    } else {
      window.location.reload();
    }
  };

  if (surface === 'home') {
    return (
      <HomePage
        isDesktopApp={isDesktopApp}
        onOpenSignIn={() => {
          setLoginPrefill(null);
          setSurface('login');
        }}
      />
    );
  }

  if (surface === 'login' || (state.tenants.length === 0 && !readSavedRetailSession()?.authenticated)) {
    return (
      <LoginPortal
        state={state}
        initialPrefill={loginPrefill}
        onBackHome={() => {
          clearSavedRetailSession();
          setSurface('home');
        }}
        onUpdateState={commitState}
        onRefreshStore={refreshFromStoreApi}
        onEnterWorkspace={(destination, authenticatedState?: NexBillState) => {
          hasRestoredSessionRef.current = true;
          const authSnapshot = authenticatedState ?? state;
          writeSavedRetailSession({
            authenticated: true,
            employeeId: authSnapshot.activeEmployeeId,
            tenantId: authSnapshot.activeTenantId,
            branchId: authSnapshot.activeBranchId,
            counterId: authSnapshot.activeCounterId,
            activeTab: destination,
          });
          setActiveTab(destination);
          setSurface('workspace');
        }}
      />
    );
  }

  if (surface === 'workspace' && state.tenants.length === 0) {
    return (
      <div className="h-screen flex flex-col bg-[#FCFAF7] text-[#0A1428]">
        <DesktopTitleBar title="NexBill Retail OS" />
        <div className="flex-1 flex flex-col items-center justify-center gap-4">
          <NexBillBrand variant="full" theme="light" size="md" />
          <div className="inline-flex items-center gap-2 rounded-full border border-[#F2CDB3] bg-white px-4 py-1.5 text-xs font-semibold text-[#C2440F] shadow-2xs">
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            Restoring your store session...
          </div>
        </div>
      </div>
    );
  }

  const tenant = state.tenants.find((t) => t.id === state.activeTenantId) ?? state.tenants[0];
  const tenantMode: StoreOperatingMode = tenant.operatingMode ?? 'STORE';
  const modeMeta = MODE_META[tenantMode];
  const visibleNavItems = NAV_ITEMS.filter((item) => modeMeta.visibleTabs.includes(item.id)).map(
    (item) => ({
      ...item,
      label: modeMeta.tabLabels[item.id]?.label ?? item.label,
      subtitle: modeMeta.tabLabels[item.id]?.subtitle ?? item.subtitle,
    }),
  );
  const safeActiveTab: WorkspaceTab = modeMeta.visibleTabs.includes(activeTab) ? activeTab : 'pos';
  const tenantBranches = state.branches.filter((b) => b.tenantId === tenant.id);
  const branch = tenantBranches.find((b) => b.id === state.activeBranchId) ?? tenantBranches[0];
  const isOnline = state.networkMode === 'ONLINE';
  const outOfStockCount = state.products.filter(
    (p) =>
      p.tenantId === state.activeTenantId &&
      p.branchId === state.activeBranchId &&
      p.stockQty <= 0,
  ).length;
  const pendingRefundAppsCount = (state.refundApplications ?? []).filter(
    (a) => a.tenantId === state.activeTenantId && a.status === 'PENDING_REVIEW',
  ).length;

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-[#FCFAF7] text-[#0A1428]">
      <DesktopTitleBar title="NexBill Retail OS" />
      <div className="relative flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
        {/* Flagship Collapsible Navigation Slider */}
        <aside
          className={`relative z-20 shrink-0 bg-gradient-to-b from-[#FFFFFF] via-[#FFFFFF] to-[#FCF8F3] text-[#0A1428] flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[#E7DDD1] shadow-[10px_0_30px_-26px_rgba(10,20,40,0.16)] lg:h-full lg:overflow-y-auto lg:overflow-x-hidden lg:transition-[width] lg:duration-300 lg:ease-[cubic-bezier(0.22,1,0.36,1)] ${
            sliderCollapsed ? 'lg:w-[82px]' : 'lg:w-64'
          }`}
        >
          <div className="p-4 space-y-5">
            <div
              className={`flex items-center ${
                sliderCollapsed ? 'lg:justify-center' : 'justify-between'
              } gap-2 pb-3 border-b border-[#EBE3D8]/80`}
            >
              {sliderCollapsed ? (
                <button
                  type="button"
                  onClick={() => setSliderCollapsed(false)}
                  title="Expand sidebar"
                  className="hidden lg:inline-flex items-center justify-center rounded-xl p-1 hover:bg-[#FFF4EC] transition-colors cursor-pointer"
                >
                  <NexBillBrand variant="icon" theme="light" size="sm" />
                </button>
              ) : (
                <NexBillBrand variant="full" theme="light" size="md" />
              )}

              <button
                type="button"
                onClick={() => setSliderCollapsed((c) => !c)}
                aria-label={sliderCollapsed ? 'Expand navigation slider' : 'Collapse navigation slider'}
                title={sliderCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                className="hidden lg:inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#EBE3D8] bg-[#FAF6F0] text-[#47526B] hover:border-[#C2440F] hover:bg-[#FFF4EC] hover:text-[#C2440F] transition-all cursor-pointer"
              >
                {sliderCollapsed ? (
                  <PanelLeftOpen className="h-4 w-4" />
                ) : (
                  <PanelLeftClose className="h-4 w-4" />
                )}
              </button>
            </div>

            <nav className="grid grid-cols-2 lg:grid-cols-1 gap-1.5">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = safeActiveTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    title={sliderCollapsed ? `${item.label} — ${item.subtitle}` : undefined}
                    className={`nex-sheen-card group relative flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-all duration-200 cursor-pointer ${
                      sliderCollapsed ? 'lg:justify-center lg:px-0' : ''
                    } ${
                      active
                        ? 'border-[#B23B0B] bg-gradient-to-r from-[#C2440F] via-[#D45019] to-[#E26832] text-white shadow-[0_12px_26px_-10px_rgba(194,68,15,0.62)] ring-1 ring-inset ring-white/20'
                        : 'border-transparent text-[#47526B] hover:translate-x-0.5 hover:border-[#EAE0D4] hover:bg-gradient-to-r hover:from-[#FAF5EE] hover:to-[#FFF8F2] hover:text-[#0A1428]'
                    }`}
                  >
                    {active && !sliderCollapsed && (
                      <span className="hidden lg:block absolute left-1 top-2.5 bottom-2.5 w-1 rounded-full bg-white/90 shadow-xs" />
                    )}
                    <span
                      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-all duration-200 group-hover:scale-105 ${
                        active
                          ? 'bg-white/18 text-white'
                          : 'bg-[#FFF5EE] border border-[#F2D7C4] text-[#C2440F] group-hover:bg-[#C2440F] group-hover:text-white group-hover:border-[#C2440F]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <div
                      className={`min-w-0 flex-1 transition-all duration-200 ${
                        sliderCollapsed ? 'lg:hidden' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-xs font-semibold leading-tight truncate">
                          {item.label}
                        </span>
                        {item.id === 'out-of-stock' && outOfStockCount > 0 && (
                          <span
                            className={`rounded-full px-1.5 py-0.5 font-mono-num text-[10px] font-bold leading-none ${
                              active ? 'bg-white text-[#C2440F]' : 'bg-[#b91c1c] text-white'
                            }`}
                          >
                            {outOfStockCount}
                          </span>
                        )}
                        {item.id === 'refunds' && pendingRefundAppsCount > 0 && (
                          <span
                            className={`rounded-full px-1.5 py-0.5 font-mono-num text-[10px] font-bold leading-none ${
                              active ? 'bg-white text-[#C2440F]' : 'bg-[#C2440F] text-white'
                            }`}
                          >
                            {pendingRefundAppsCount}
                          </span>
                        )}
                      </div>
                      <div
                        className={`text-[10px] truncate ${
                          active ? 'text-[#FFE7D6]' : 'text-[#76839B]'
                        }`}
                      >
                        {item.subtitle}
                      </div>
                    </div>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Neutral Store Terminal Status (No Employee Details Displayed) */}
          <div className="p-4 border-t border-[#EBE3D8] bg-[#FCFAF7]">
            <div
              className={`rounded-xl border border-[#EBE3D8] bg-white px-3 py-2 text-xs flex items-center gap-2.5 transition-all ${
                sliderCollapsed ? 'lg:justify-center lg:px-1.5' : 'justify-between'
              }`}
              title={tenant.name}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#FFF4EC] border border-[#F2CDB3] text-xs font-bold uppercase text-[#C2440F]">
                  {tenant.name.slice(0, 1)}
                </span>
                <div className={`min-w-0 ${sliderCollapsed ? 'lg:hidden' : ''}`}>
                  <p className="font-semibold text-[#0A1428] truncate">Store Terminal</p>
                  <p className="text-[10px] font-medium text-[#157f5c]">Active Session</p>
                </div>
              </div>
              <span
                className={`relative flex h-2.5 w-2.5 shrink-0 ${
                  sliderCollapsed ? 'lg:hidden' : ''
                }`}
                title="Active"
              >
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#157f5c] opacity-55" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#157f5c]" />
              </span>
            </div>
          </div>
        </aside>

        {/* Main Workspace — Subtle Warm Architectural Linen Canvas */}
        <div
          className="relative z-10 flex-1 flex flex-col min-w-0 lg:overflow-y-auto"
          style={{
            backgroundColor: '#FCFAF7',
            backgroundImage:
              'radial-gradient(at 100% 0%, rgba(194, 68, 15, 0.045) 0px, transparent 42%), radial-gradient(at 0% 100%, rgba(10, 20, 40, 0.03) 0px, transparent 40%), radial-gradient(rgba(10, 20, 40, 0.04) 1px, transparent 1px)',
            backgroundSize: 'auto, auto, 24px 24px',
          }}
        >
          <header
            className="sticky top-0 z-20 bg-[#FCFAF7]/85 backdrop-blur-xl px-5 py-3 md:px-8 shadow-[0_6px_24px_-20px_rgba(10,20,40,0.22)]"
            style={{ borderBottom: '1px solid rgba(231, 221, 209, 0.85)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Store & Branch Promoted Cleanly to Top Header */}
              <div className="flex flex-wrap items-center gap-3.5">
                <div className="inline-flex items-center gap-2 rounded-xl border border-[#EBE3D8] bg-white px-3 py-1.5 shadow-2xs">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-[#FFF4EC] border border-[#F2CDB3] text-[#C2440F]">
                    <Building2 className="h-3.5 w-3.5" />
                  </span>
                  {/* Strictly locked to signed-in business (zero cross-tenant store switching) */}
                  <span className="text-xs font-bold text-[#0A1428]">{tenant.name}</span>
                  <span className="text-[#D8CDC0]">·</span>
                  {tenantBranches.length > 1 ? (
                    <select
                      aria-label="Select Store Branch"
                      value={branch?.id ?? ''}
                      onChange={(e) => commitState(switchBranch(state, e.target.value))}
                      className="bg-transparent text-xs font-medium text-[#C2440F] focus:outline-none cursor-pointer"
                    >
                      {tenantBranches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="text-xs font-semibold text-[#C2440F]">{branch?.name}</span>
                  )}
                </div>

                <h1 className="font-serif-editorial text-xl md:text-[1.45rem] font-normal text-[#0A1428]">
                  {visibleNavItems.find((n) => n.id === safeActiveTab)?.label}
                </h1>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em] ${modeMeta.badgeClass}`}
                >
                  {modeMeta.label} Mode
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                {!isDesktopApp && (
                  <button
                    type="button"
                    onClick={() => void handleWorkspaceRefresh()}
                    disabled={isRefreshingPage}
                    aria-label="Refresh workspace"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#EBE3D8] bg-white text-[#C2440F] hover:border-[#C2440F] hover:bg-[#FFF4EC] transition-all cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isRefreshingPage ? 'animate-spin' : ''}`} />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => commitState(toggleNetworkMode(state))}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    isOnline
                      ? 'border-[#b9decb] bg-[#f1fbf6] text-[#146c4e] hover:bg-[#e3f7ec]'
                      : 'border-[#F29A63] bg-[#FFF2E8] text-[#A33608] hover:bg-[#ffe5d2]'
                  }`}
                >
                  {isOnline ? (
                    <>
                      <Cloud className="h-3.5 w-3.5" />
                      Online
                    </>
                  ) : (
                    <>
                      <CloudOff className="h-3.5 w-3.5" />
                      Offline
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => void handleOpenSwitchLogin()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#EBE3D8] bg-[#F4EBE0]/65 px-3.5 py-1.5 text-xs font-semibold text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F] transition-colors cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5 text-[#C2440F]" />
                  Sign Out
                </button>
              </div>
            </div>
          </header>

          <main
            key={safeActiveTab}
            className="flex-1 px-5 py-6 md:px-8 max-w-[1440px] w-full mx-auto animate-showcase-reveal"
          >
            {safeActiveTab === 'pos' &&
              (tenantMode === 'KIOSK' ? (
                <KioskPosWorkspace state={state} onUpdateState={commitState} />
              ) : tenantMode === 'DARK_STORE' ? (
                <DarkStoreWorkspace state={state} onUpdateState={commitState} />
              ) : (
                <PosTerminalWorkspace state={state} onUpdateState={commitState} />
              ))}
            {safeActiveTab === 'inventory' && (
              <InventoryProcurementWorkspace state={state} onUpdateState={commitState} />
            )}
            {safeActiveTab === 'out-of-stock' && (
              <OutOfStockWorkspace state={state} onUpdateState={commitState} />
            )}
            {safeActiveTab === 'damaged' && (
              <DamagedStockWorkspace state={state} onUpdateState={commitState} />
            )}
            {safeActiveTab === 'payments' && (
              <PaymentsRiskWorkspace state={state} onUpdateState={commitState} />
            )}
            {safeActiveTab === 'refunds' && (
              <RefundsWorkspace state={state} onUpdateState={commitState} />
            )}
            {safeActiveTab === 'overview' && (
              <OverviewWorkspace
                state={state}
                onRestoreState={commitState}
              />
            )}
          </main>
        </div>
      </div>
    </div>
  );
}

export default App;
