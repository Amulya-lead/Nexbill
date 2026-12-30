import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  Building2,
  Cloud,
  CloudOff,
  LogOut,
  Menu,
  Package,
  PackageMinus,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShoppingCart,
  X,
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
  clearAuthToken,
  getAuthToken,
  logoutServerOrDesktop,
  verifySessionServerOrDesktop,
} from './core/authClient';
import {
  switchBranch,
  toggleNetworkMode,
} from './core/retailStore';
import type { StoreOperatingMode } from './core/types';
import { useNexBillStore } from './core/useNexBillStore';

type SurfaceView = 'home' | 'login' | 'workspace';

const LAST_SURFACE_KEY = 'nexbill_last_surface_v1';
const LAST_TAB_KEY = 'nexbill_retail_active_tab_v2';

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

function readSavedRetailTab(): WorkspaceTab {
  if (typeof window === 'undefined') return 'pos';
  try {
    const tab = window.localStorage.getItem(LAST_TAB_KEY);
    if (
      tab === 'pos' ||
      tab === 'inventory' ||
      tab === 'out-of-stock' ||
      tab === 'damaged' ||
      tab === 'payments' ||
      tab === 'refunds' ||
      tab === 'overview'
    ) {
      return tab;
    }
    return 'pos';
  } catch {
    return 'pos';
  }
}

function writeSavedRetailTab(tab: WorkspaceTab) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAST_TAB_KEY, tab);
  } catch {
    // ignore storage errors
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
      pos: { label: 'App Orders & Dispatch', subtitle: '2-way external interfaces' },
      inventory: { label: 'Warehouse Stock', subtitle: 'Bins & app catalog sync' },
      payments: { label: 'Dispatch Archive', subtitle: 'Fulfilled packing slips' },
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
  const [surface, setSurface] = useState<SurfaceView>(() => {
    if (getAuthToken('retail')) return 'workspace';
    const last = readLastSurface();
    if (last === 'login') return 'login';
    return 'home';
  });
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(() => readSavedRetailTab());
  const [loginPrefill, setLoginPrefill] = useState<LoginPrefill | null>(null);
  const [isRefreshingPage, setIsRefreshingPage] = useState(false);
  const [sliderCollapsed, setSliderCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [verifyingSession, setVerifyingSession] = useState(() => Boolean(getAuthToken('retail')));
  const verifiedOnceRef = useRef(false);

  const {
    state,
    isDesktopApp,
    commitState,
    commitStateAndFlush,
    applyAuthenticatedState,
    clearWorkspaceData,
  } = useNexBillStore('retail', {
    onSessionInvalidated: () => {
      verifiedOnceRef.current = false;
      setVerifyingSession(false);
      setSurface('login');
    },
  });

  // Remember the active screen across browser/desktop refreshes
  useEffect(() => {
    writeLastSurface(surface);
  }, [surface]);

  // Verify real HMAC-signed token with Server / Electron on load or refresh
  useEffect(() => {
    const token = getAuthToken('retail');
    if (!token) {
      setVerifyingSession(false);
      if (surface === 'workspace') setSurface('login');
      return;
    }
    if (verifiedOnceRef.current) {
      setVerifyingSession(false);
      return;
    }
    verifiedOnceRef.current = true;

    let cancelled = false;
    void verifySessionServerOrDesktop('retail').then((res) => {
      if (cancelled) return;
      setVerifyingSession(false);
      if (res.ok && res.state) {
        applyAuthenticatedState(res.state);
        setSurface('workspace');
      } else if (res.unauthorized) {
        clearAuthToken('retail');
        clearWorkspaceData();
        setSurface('login');
      }
    });

    return () => {
      cancelled = true;
    };
  }, [applyAuthenticatedState, clearWorkspaceData, surface]);

  useEffect(() => {
    if (surface === 'workspace') {
      writeSavedRetailTab(activeTab);
    }
  }, [surface, activeTab]);

  const handleOpenSwitchLogin = async (prefill?: LoginPrefill) => {
    verifiedOnceRef.current = false;
    await logoutServerOrDesktop('retail');
    clearWorkspaceData();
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

  if (surface === 'login' || (!verifyingSession && !getAuthToken('retail'))) {
    return (
      <LoginPortal
        initialPrefill={loginPrefill}
        onBackHome={() => {
          void logoutServerOrDesktop('retail');
          clearWorkspaceData();
          setSurface('home');
        }}
        onEnterWorkspace={(destination, authenticatedState) => {
          verifiedOnceRef.current = true;
          applyAuthenticatedState(authenticatedState);
          writeSavedRetailTab(destination);
          setActiveTab(destination);
          setSurface('workspace');
        }}
      />
    );
  }

  if (surface === 'workspace' && (verifyingSession || state.tenants.length === 0)) {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-[#FCFAF7] text-[#0A1428]">
        <DesktopTitleBar title="NexBill Retail OS" />
        <div className="flex-1 flex flex-col items-center justify-center gap-4">
          <NexBillBrand variant="full" theme="light" size="md" />
          <div className="inline-flex items-center gap-2 rounded-full border border-[#F2CDB3] bg-white px-4 py-1.5 text-xs font-semibold text-[#C2440F] shadow-2xs">
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            Verifying encrypted session...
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
    <div className="min-h-[100dvh] lg:h-[100dvh] flex flex-col bg-[#FCFAF7] text-[#0A1428] lg:overflow-hidden">
      <DesktopTitleBar title="NexBill Retail OS" />
      <div className="relative flex-1 min-h-0 flex flex-col lg:flex-row lg:overflow-hidden">
        {/* Mobile Slide-Over Navigation Drawer */}
        {mobileMenuOpen && (
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 z-50 bg-[#0A1428]/50 backdrop-blur-xs lg:hidden animate-backdrop-fade"
          >
            <aside
              onClick={(e) => e.stopPropagation()}
              className="nex-scroll-touch h-full w-[min(84vw,300px)] bg-gradient-to-b from-[#FFFFFF] via-[#FFFFFF] to-[#FCF8F3] text-[#0A1428] flex flex-col justify-between border-r border-[#E7DDD1] shadow-2xl overflow-y-auto animate-card-enter"
            >
              <div className="p-4 space-y-4">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#EBE3D8]">
                  <NexBillBrand variant="full" theme="light" size="md" />
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    aria-label="Close navigation menu"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#EBE3D8] bg-[#FAF6F0] text-[#47526B] hover:border-[#C2440F] hover:text-[#C2440F] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="rounded-xl border border-[#EBE3D8] bg-[#FAF6F0] px-3 py-2 text-xs">
                  <p className="font-bold text-[#0A1428] truncate">{tenant.name}</p>
                  <p className="text-[11px] font-medium text-[#C2440F] truncate">
                    {branch?.name} · {modeMeta.label} Mode
                  </p>
                </div>

                <nav className="space-y-1.5">
                  {visibleNavItems.map((item) => {
                    const Icon = item.icon;
                    const active = safeActiveTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center gap-3 rounded-xl border px-3 py-3 text-left transition-all cursor-pointer ${
                          active
                            ? 'border-[#B23B0B] bg-gradient-to-r from-[#C2440F] via-[#D45019] to-[#E26832] text-white shadow-md'
                            : 'border-transparent text-[#47526B] hover:border-[#EAE0D4] hover:bg-[#FAF5EE] hover:text-[#0A1428]'
                        }`}
                      >
                        <span
                          className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            active
                              ? 'bg-white/20 text-white'
                              : 'bg-[#FFF5EE] border border-[#F2D7C4] text-[#C2440F]'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold truncate">{item.label}</span>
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
                            className={`text-[10.5px] truncate ${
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

              <div className="p-4 border-t border-[#EBE3D8] bg-[#FCFAF7] pb-[max(1rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void handleOpenSwitchLogin();
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[#EBE3D8] bg-white py-2.5 text-xs font-semibold text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F] cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5 text-[#C2440F]" />
                  Sign Out
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* Desktop Flagship Collapsible Navigation Slider */}
        <aside
          className={`hidden lg:flex relative z-20 shrink-0 bg-gradient-to-b from-[#FFFFFF] via-[#FFFFFF] to-[#FCF8F3] text-[#0A1428] flex-col justify-between border-r border-[#E7DDD1] shadow-[10px_0_30px_-26px_rgba(10,20,40,0.16)] h-full overflow-y-auto overflow-x-hidden transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            sliderCollapsed ? 'w-[82px]' : 'w-64'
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
          className="nex-scroll-touch relative z-10 flex-1 flex flex-col min-w-0 lg:overflow-y-auto"
          style={{
            backgroundColor: '#FCFAF7',
            backgroundImage:
              'radial-gradient(at 100% 0%, rgba(194, 68, 15, 0.045) 0px, transparent 42%), radial-gradient(at 0% 100%, rgba(10, 20, 40, 0.03) 0px, transparent 40%), radial-gradient(rgba(10, 20, 40, 0.04) 1px, transparent 1px)',
            backgroundSize: 'auto, auto, 24px 24px',
          }}
        >
          <header
            className="sticky top-0 z-20 bg-[#FCFAF7]/92 backdrop-blur-xl px-3.5 py-2.5 sm:px-5 sm:py-3 md:px-8 shadow-[0_6px_24px_-20px_rgba(10,20,40,0.22)] space-y-2.5"
            style={{ borderBottom: '1px solid rgba(231, 221, 209, 0.85)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
              {/* Mobile Menu Trigger + Store & Branch Promoted Cleanly to Top Header */}
              <div className="flex items-center gap-2 sm:gap-3.5 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  aria-label="Open navigation menu"
                  className="lg:hidden inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#EBE3D8] bg-white text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F] shadow-2xs cursor-pointer"
                >
                  <Menu className="h-4 w-4" />
                </button>

                <div className="inline-flex items-center gap-1.5 sm:gap-2 rounded-xl border border-[#EBE3D8] bg-white px-2.5 py-1.5 sm:px-3 shadow-2xs min-w-0 max-w-[205px] sm:max-w-none">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#FFF4EC] border border-[#F2CDB3] text-[#C2440F]">
                    <Building2 className="h-3.5 w-3.5" />
                  </span>
                  {/* Strictly locked to signed-in business (zero cross-tenant store switching) */}
                  <span className="text-xs font-bold text-[#0A1428] truncate">{tenant.name}</span>
                  <span className="hidden sm:inline text-[#D8CDC0]">·</span>
                  {tenantBranches.length > 1 ? (
                    <select
                      aria-label="Select Store Branch"
                      value={branch?.id ?? ''}
                      onChange={(e) => commitState(switchBranch(state, e.target.value))}
                      className="bg-transparent text-xs font-medium text-[#C2440F] focus:outline-none cursor-pointer max-w-[95px] sm:max-w-none truncate"
                    >
                      {tenantBranches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="hidden sm:inline text-xs font-semibold text-[#C2440F] truncate">
                      {branch?.name}
                    </span>
                  )}
                </div>

                <h1 className="hidden md:block font-serif-editorial text-xl md:text-[1.45rem] font-normal text-[#0A1428] truncate">
                  {visibleNavItems.find((n) => n.id === safeActiveTab)?.label}
                </h1>
                <span
                  className={`hidden sm:inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em] shrink-0 ${modeMeta.badgeClass}`}
                >
                  {modeMeta.label} Mode
                </span>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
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
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    isOnline
                      ? 'border-[#b9decb] bg-[#f1fbf6] text-[#146c4e] hover:bg-[#e3f7ec]'
                      : 'border-[#F29A63] bg-[#FFF2E8] text-[#A33608] hover:bg-[#ffe5d2]'
                  }`}
                >
                  {isOnline ? (
                    <>
                      <Cloud className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Online</span>
                    </>
                  ) : (
                    <>
                      <CloudOff className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Offline</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => void handleOpenSwitchLogin()}
                  aria-label="Sign Out"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#EBE3D8] bg-[#F4EBE0]/65 px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F] transition-colors cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5 text-[#C2440F]" />
                  <span className="hidden sm:inline">Sign Out</span>
                </button>
              </div>
            </div>

            {/* Smooth Swipeable Quick-Tab Rail on Phones & Tablets */}
            <nav
              aria-label="Workspace quick tabs"
              className="nex-no-scrollbar nex-scroll-touch lg:hidden -mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5"
            >
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = safeActiveTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-semibold transition-all cursor-pointer ${
                      active
                        ? 'border-[#B23B0B] bg-gradient-to-r from-[#C2440F] to-[#E26832] text-white shadow-sm'
                        : 'border-[#EBE3D8] bg-white text-[#47526B] hover:border-[#C2440F]/50 hover:text-[#0A1428]'
                    }`}
                  >
                    <Icon className={`h-3.5 w-3.5 ${active ? 'text-white' : 'text-[#C2440F]'}`} />
                    <span>{item.label}</span>
                    {item.id === 'out-of-stock' && outOfStockCount > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 font-mono-num text-[9.5px] font-bold leading-none ${
                          active ? 'bg-white text-[#C2440F]' : 'bg-[#b91c1c] text-white'
                        }`}
                      >
                        {outOfStockCount}
                      </span>
                    )}
                    {item.id === 'refunds' && pendingRefundAppsCount > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 font-mono-num text-[9.5px] font-bold leading-none ${
                          active ? 'bg-white text-[#C2440F]' : 'bg-[#C2440F] text-white'
                        }`}
                      >
                        {pendingRefundAppsCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </header>

          <main
            key={safeActiveTab}
            className="flex-1 px-3.5 py-4 sm:px-5 sm:py-6 md:px-8 max-w-[1440px] w-full mx-auto pb-[max(1.5rem,env(safe-area-inset-bottom))] animate-showcase-reveal"
          >
            {safeActiveTab === 'pos' &&
              (tenantMode === 'KIOSK' ? (
                <KioskPosWorkspace state={state} onUpdateState={commitState} />
              ) : tenantMode === 'DARK_STORE' ? (
                <DarkStoreWorkspace
                  state={state}
                  onUpdateState={commitState}
                  onFlushState={commitStateAndFlush}
                  onApplyServerState={applyAuthenticatedState}
                />
              ) : (
                <PosTerminalWorkspace state={state} onUpdateState={commitState} />
              ))}
            {safeActiveTab === 'inventory' && (
              <InventoryProcurementWorkspace
                state={state}
                onUpdateState={commitState}
                onFlushState={commitStateAndFlush}
                onApplyServerState={applyAuthenticatedState}
              />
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
