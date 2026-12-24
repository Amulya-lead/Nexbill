import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  HardDriveDownload,
  IndianRupee,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  PlusCircle,
  Receipt,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Store,
  Trash2,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';
import { formatINR } from '../core/money';
import {
  adminIssueCredentials,
  adminProvisionBranch,
  adminProvisionStore,
  adminResetEmployeeCredentials,
  adminRevokeEmployee,
  authenticatePlatformAdmin,
  computePlatformRevenueAnalytics,
  reviewRiskAlert,
  updatePlatformAdminPassword,
} from '../core/retailStore';
import type { NexBillState, SaleInvoice, Tenant, UserRole } from '../core/types';
import { BackupVaultPanel } from './BackupVaultPanel';
import { DesktopTitleBar } from './DesktopTitleBar';
import { NexBillBrand } from './NexBillBrand';

const ADMIN_SESSION_KEY = 'nexbill_admin_auth_session_v1';
type AdminTabId =
  | 'directory'
  | 'stores'
  | 'credentials'
  | 'revenue'
  | 'backups'
  | 'audit'
  | 'security';

function readSavedAdminSession(): { authenticated: boolean; adminTab: AdminTabId } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ADMIN_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { authenticated?: boolean; adminTab?: AdminTabId };
    if (!parsed.authenticated) return null;
    const validTabs: AdminTabId[] = [
      'directory',
      'stores',
      'credentials',
      'revenue',
      'backups',
      'audit',
      'security',
    ];
    const validTab: AdminTabId =
      parsed.adminTab && validTabs.includes(parsed.adminTab) ? parsed.adminTab : 'directory';
    return { authenticated: true, adminTab: validTab };
  } catch {
    return null;
  }
}

interface SuperAdminDashboardProps {
  state: NexBillState;
  onUpdateState: (next: NexBillState) => void;
  onRefreshState?: () => Promise<NexBillState | null>;
}

export const SuperAdminDashboard: React.FC<SuperAdminDashboardProps> = ({
  state,
  onUpdateState,
  onRefreshState,
}) => {
  const [adminAuthenticated, setAdminAuthenticated] = useState(
    () => Boolean(readSavedAdminSession()?.authenticated),
  );
  const [adminTab, setAdminTab] = useState<AdminTabId>(
    () => readSavedAdminSession()?.adminTab ?? 'directory',
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (adminAuthenticated) {
        window.localStorage.setItem(
          ADMIN_SESSION_KEY,
          JSON.stringify({ authenticated: true, adminTab }),
        );
      } else {
        window.localStorage.removeItem(ADMIN_SESSION_KEY);
      }
    } catch {
      // ignore storage quota errors
    }
  }, [adminAuthenticated, adminTab]);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [dirSearch, setDirSearch] = useState('');

  // Provision Store + Optional Immediate Owner Login
  const [bizName, setBizName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [gstin, setGstin] = useState('');
  const [city, setCity] = useState('');
  const [plan, setPlan] = useState<Tenant['plan']>('MULTI_BRANCH_SAAS');
  const [managerApprovalPin, setManagerApprovalPin] = useState('');
  const [firstBranchName, setFirstBranchName] = useState('');
  const [firstBranchCode, setFirstBranchCode] = useState('');
  const [firstBranchAddress, setFirstBranchAddress] = useState('');
  const [firstCounters, setFirstCounters] = useState(4);
  const [includeInitialOwner, setIncludeInitialOwner] = useState(true);
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [ownerPin, setOwnerPin] = useState('');

  // Add Branch
  const [branchStoreId, setBranchStoreId] = useState('');
  const [brName, setBrName] = useState('');
  const [brCode, setBrCode] = useState('');
  const [brAddress, setBrAddress] = useState('');
  const [brCounters, setBrCounters] = useState(3);

  // Grant Staff Access
  const [credStoreId, setCredStoreId] = useState('');
  const [credBranchId, setCredBranchId] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffRole, setStaffRole] = useState<UserRole>('OWNER');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffPin, setStaffPin] = useState('');
  const [staffMaxDiscount, setStaffMaxDiscount] = useState(25);
  const [staffFloatRupees, setStaffFloatRupees] = useState('');
  const [lastIssuedCard, setLastIssuedCard] = useState<{
    store: string;
    branch: string;
    name: string;
    role: UserRole;
    email?: string;
    password?: string;
    pin: string;
  } | null>(null);
  const [copiedSlip, setCopiedSlip] = useState(false);

  // Reset Employee Credentials Inline
  const [editingEmpId, setEditingEmpId] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetPin, setResetPin] = useState('');
  const [resetRole, setResetRole] = useState<UserRole>('CASHIER');

  // Admin Security & Monitoring State
  const [newAdminPass, setNewAdminPass] = useState('');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [fetchingRevenue, setFetchingRevenue] = useState(false);
  const [revenueFetchedAt, setRevenueFetchedAt] = useState<string | null>(null);
  const [billSearch, setBillSearch] = useState('');
  const [selectedBill, setSelectedBill] = useState<SaleInvoice | null>(null);
  const [auditFilter, setAuditFilter] = useState<'ALL' | 'DELETIONS' | 'MALPRACTICES'>('ALL');

  const revenueAnalytics = useMemo(() => computePlatformRevenueAnalytics(state), [state]);

  const deletionAudits = useMemo(
    () =>
      state.auditEvents.filter(
        (a) =>
          a.action.includes('DELETED') ||
          a.action.includes('CLEARED') ||
          a.action.includes('REMOVED'),
      ),
    [state.auditEvents],
  );

  const deletionAlerts = useMemo(
    () =>
      state.riskAlerts.filter(
        (r) => r.category === 'DELETION_REPORTED' || r.category === 'REPEATED_CANCELLATION',
      ),
    [state.riskAlerts],
  );

  const malpracticeAlerts = useMemo(
    () =>
      state.riskAlerts.filter(
        (r) => r.category !== 'DELETION_REPORTED' && r.category !== 'REPEATED_CANCELLATION',
      ),
    [state.riskAlerts],
  );

  const filteredPlatformBills = useMemo(() => {
    const q = billSearch.trim().toLowerCase();
    if (!q) return state.invoices;
    return state.invoices.filter((inv) => {
      const store = state.tenants.find((t) => t.id === inv.tenantId)?.name ?? '';
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.cashierName.toLowerCase().includes(q) ||
        store.toLowerCase().includes(q) ||
        inv.lines.some((l) => l.name.toLowerCase().includes(q))
      );
    });
  }, [billSearch, state.invoices, state.tenants]);

  const handleFetchPlatformRevenue = async () => {
    setFetchingRevenue(true);
    try {
      let synced = state;
      if (onRefreshState) {
        const res = await onRefreshState();
        if (res) synced = res;
      } else if (window.nexbillDesktop?.syncCloudNow) {
        const cloud = await window.nexbillDesktop.syncCloudNow();
        if (cloud) synced = cloud;
      }
      const metrics = computePlatformRevenueAnalytics(synced);
      const stamp = new Date().toLocaleTimeString();
      setRevenueFetchedAt(stamp);
      setNotice({
        type: 'ok',
        text: `Fetched latest store revenue at ${stamp}: ${formatINR(metrics.totalRevenuePaise)} across ${metrics.totalBillsCount} stored bill(s).`,
      });
    } finally {
      setFetchingRevenue(false);
    }
  };

  const filteredTenants = useMemo(() => {
    const q = dirSearch.trim().toLowerCase();
    if (!q) return state.tenants;
    return state.tenants.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.city.toLowerCase().includes(q) ||
        t.gstin.toLowerCase().includes(q),
    );
  }, [state.tenants, dirSearch]);

  const handleAdminSignIn = (e: React.FormEvent) => {
    e.preventDefault();
    const res = authenticatePlatformAdmin(state, {
      email: loginEmail,
      password: loginPassword,
    });
    if (!res.ok) {
      setAuthError(res.error ?? 'Authentication failed.');
      return;
    }
    setAuthError(null);
    setAdminAuthenticated(true);
  };

  const handleProvisionStore = (e: React.FormEvent) => {
    e.preventDefault();
    const res = adminProvisionStore(state, {
      businessName: bizName,
      legalName,
      gstin,
      city,
      plan,
      managerApprovalPin,
      branchName: firstBranchName,
      branchCode: firstBranchCode,
      branchAddress: firstBranchAddress,
      activeCounters: firstCounters,
    });
    if (!res.ok || !res.tenant || !res.branch) {
      setNotice({ type: 'err', text: res.error ?? 'Could not create store.' });
      return;
    }

    let nextState = res.state;
    let issuedOwnerMsg = '';

    if (includeInitialOwner && ownerName.trim()) {
      const credRes = adminIssueCredentials(nextState, {
        tenantId: res.tenant.id,
        branchId: res.branch.id,
        name: ownerName,
        role: 'OWNER',
        email: ownerEmail,
        password: ownerPassword,
        shiftPin: ownerPin,
        maxDiscountPct: 35,
        openingFloatPaise: 0,
      });
      if (!credRes.ok) {
        onUpdateState(nextState);
        setCredStoreId(res.tenant.id);
        setCredBranchId(res.branch.id);
        setBranchStoreId(res.tenant.id);
        setNotice({
          type: 'err',
          text: `Store "${res.tenant.name}" was created, but owner access failed: ${credRes.error}`,
        });
        setAdminTab('credentials');
        return;
      }
      nextState = credRes.state;
      setLastIssuedCard({
        store: res.tenant.name,
        branch: `${res.branch.code} · ${res.branch.name}`,
        name: credRes.employee?.name ?? ownerName,
        role: 'OWNER',
        email: ownerEmail.trim() || undefined,
        password: ownerEmail.trim() ? ownerPassword : undefined,
        pin: ownerPin.trim(),
      });
      issuedOwnerMsg = ` and issued Owner access for ${ownerName.trim()}`;
    }

    onUpdateState(nextState);
    setNotice({
      type: 'ok',
      text: `Created store "${res.tenant.name}" (${res.branch.code})${issuedOwnerMsg}.`,
    });
    setCredStoreId(res.tenant.id);
    setCredBranchId(res.branch.id);
    setBranchStoreId(res.tenant.id);
    setBizName('');
    setLegalName('');
    setGstin('');
    setCity('');
    setManagerApprovalPin('');
    setFirstBranchName('');
    setFirstBranchCode('');
    setFirstBranchAddress('');
    setOwnerName('');
    setOwnerEmail('');
    setOwnerPassword('');
    setOwnerPin('');
    setAdminTab('credentials');
  };

  const handleAddBranch = (e: React.FormEvent) => {
    e.preventDefault();
    const targetTenantId = state.tenants.some((t) => t.id === branchStoreId)
      ? branchStoreId
      : state.tenants[0]?.id ?? '';
    const res = adminProvisionBranch(state, {
      tenantId: targetTenantId,
      name: brName,
      code: brCode,
      address: brAddress,
      activeCounters: brCounters,
    });
    if (!res.ok) {
      setNotice({ type: 'err', text: res.error ?? 'Could not add branch.' });
      return;
    }
    onUpdateState(res.state);
    setNotice({ type: 'ok', text: `Added branch "${res.branch?.name}" (${res.branch?.code}).` });
    setBrName('');
    setBrCode('');
    setBrAddress('');
  };

  const activeCredStoreId = state.tenants.some((t) => t.id === credStoreId)
    ? credStoreId
    : state.tenants[0]?.id ?? '';
  const branchesForCredStore = state.branches.filter((b) => b.tenantId === activeCredStoreId);
  const activeCredBranchId = branchesForCredStore.some((b) => b.id === credBranchId)
    ? credBranchId
    : branchesForCredStore[0]?.id ?? '';

  const handleIssueCredential = (e: React.FormEvent) => {
    e.preventDefault();
    const targetStore = state.tenants.find((t) => t.id === activeCredStoreId);
    const targetBranch = state.branches.find((b) => b.id === activeCredBranchId);
    const res = adminIssueCredentials(state, {
      tenantId: activeCredStoreId,
      branchId: activeCredBranchId,
      name: staffName,
      role: staffRole,
      email: staffEmail,
      password: staffPassword,
      shiftPin: staffPin,
      maxDiscountPct: staffMaxDiscount,
      openingFloatPaise: Math.round(Number(staffFloatRupees || 0) * 100),
    });
    if (!res.ok) {
      setNotice({ type: 'err', text: res.error ?? 'Could not issue credentials.' });
      return;
    }
    onUpdateState(res.state);
    setLastIssuedCard({
      store: targetStore?.name ?? '',
      branch: targetBranch ? `${targetBranch.code} · ${targetBranch.name}` : '',
      name: res.employee?.name ?? staffName,
      role: staffRole,
      email: staffEmail.trim() || undefined,
      password: staffEmail.trim() ? staffPassword : undefined,
      pin: staffPin.trim(),
    });
    setCopiedSlip(false);
    setNotice({
      type: 'ok',
      text: `Granted ${res.employee?.role} access to ${res.employee?.name}.`,
    });
    setStaffName('');
    setStaffEmail('');
    setStaffPassword('');
    setStaffPin('');
    setStaffFloatRupees('');
  };

  const handleCopyAccessSlip = async () => {
    if (!lastIssuedCard) return;
    const lines = [
      `NexBill Retail OS — Store Access Credentials`,
      `Store: ${lastIssuedCard.store}`,
      `Branch: ${lastIssuedCard.branch}`,
      `Staff Name: ${lastIssuedCard.name} (${lastIssuedCard.role})`,
      lastIssuedCard.email ? `Portal Email: ${lastIssuedCard.email}` : null,
      lastIssuedCard.password ? `Portal Password: ${lastIssuedCard.password}` : null,
      `Counter Shift PIN: ${lastIssuedCard.pin}`,
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedSlip(true);
      setTimeout(() => setCopiedSlip(false), 2500);
    } catch {
      setNotice({ type: 'err', text: 'Clipboard permission unavailable.' });
    }
  };

  const handleSaveReset = (employeeId: string) => {
    const res = adminResetEmployeeCredentials(state, {
      employeeId,
      password: resetPassword || undefined,
      shiftPin: resetPin || undefined,
      role: resetRole,
    });
    if (!res.ok) {
      setNotice({ type: 'err', text: res.error ?? 'Could not update credentials.' });
      return;
    }
    onUpdateState(res.state);
    setEditingEmpId(null);
    setResetPassword('');
    setResetPin('');
    setNotice({ type: 'ok', text: `Updated access credentials for ${res.employee?.name}.` });
  };

  const handleRevoke = (employeeId: string, name: string) => {
    const res = adminRevokeEmployee(state, employeeId);
    if (!res.ok) {
      setNotice({ type: 'err', text: res.error ?? 'Could not revoke access.' });
      return;
    }
    onUpdateState(res.state);
    setNotice({ type: 'ok', text: `Revoked access for ${name}.` });
  };

  const handleChangeAdminPassword = (e: React.FormEvent) => {
    e.preventDefault();
    const res = updatePlatformAdminPassword(state, newAdminPass);
    if (!res.ok) {
      setNotice({ type: 'err', text: res.error ?? 'Could not update password.' });
      return;
    }
    onUpdateState(res.state);
    setNewAdminPass('');
    setNotice({ type: 'ok', text: 'Platform Super Admin password updated.' });
  };

  if (!adminAuthenticated) {
    return (
      <div className="h-screen flex flex-col overflow-hidden bg-[#FCFAF7] text-[#0A1428] animate-page-enter">
        <DesktopTitleBar title="NexBill Admin Portal" />
        <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="min-h-full grid grid-cols-1 lg:grid-cols-12">
            {/* Left 6 Cols: Sunlit Cream Arch Gallery Showcase */}
            <div className="relative lg:col-span-6 p-8 sm:p-11 flex flex-col justify-between overflow-hidden bg-[#FAF4EC] text-[#0A1428] border-b lg:border-b-0 lg:border-r border-[#EBE3D8] min-h-[300px]">
              <div aria-hidden="true" className="paper-grain pointer-events-none fixed inset-0" />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-24 -left-24 h-80 w-80 rounded-full bg-[#F29A63]/28 blur-3xl animate-aura-float"
              />

              <div className="relative z-10 flex items-center justify-between gap-3 animate-editorial-item">
                <NexBillBrand variant="full" theme="light" size="md" />
                <span className="rounded-full border border-[#F2CDB3] bg-white/90 px-3.5 py-1 text-[10px] font-semibold uppercase tracking-widest text-[#C2440F]">
                  Admin Portal
                </span>
              </div>

              <div className="relative z-10 max-w-lg space-y-6 my-8 mx-auto lg:mx-0 w-full">
                <div className="space-y-3 animate-editorial-item stagger-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#C2440F]">
                    Platform Governance
                  </p>
                  <h2 className="font-serif-editorial text-3xl sm:text-[2.5rem] font-normal leading-[1.1] text-[#0A1428]">
                    Create retail stores and issue{' '}
                    <span className="italic text-[#C2440F]">verified access.</span>
                  </h2>
                </div>

                <div className="rounded-t-[130px] rounded-b-3xl border border-[#EBE3D8] bg-white/95 p-3 pb-4 shadow-[0_26px_60px_-28px_rgba(194,68,15,0.22)] space-y-4 animate-editorial-item stagger-3">
                  <div className="overflow-hidden rounded-t-[118px] rounded-b-2xl border border-[#EFE6DC] aspect-[16/9] bg-[#FAF4EC]">
                    <img
                      src="./assets/payments-executive-bg.jpg"
                      alt="Store administration desk"
                      loading="eager"
                      className="h-full w-full object-cover animate-photo-drift"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2.5 px-1 text-center">
                    <div className="rounded-xl bg-[#FAF6F0] px-2 py-2.5 border border-[#EBE3D8]">
                      <p className="font-mono-num text-lg font-bold text-[#C2440F]">
                        {state.tenants.length}
                      </p>
                      <p className="text-[10px] font-medium text-[#47526B]">Stores</p>
                    </div>
                    <div className="rounded-xl bg-[#FAF6F0] px-2 py-2.5 border border-[#EBE3D8]">
                      <p className="font-mono-num text-lg font-bold text-[#0A1428]">
                        {state.branches.length}
                      </p>
                      <p className="text-[10px] font-medium text-[#47526B]">Branches</p>
                    </div>
                    <div className="rounded-xl bg-[#FAF6F0] px-2 py-2.5 border border-[#EBE3D8]">
                      <p className="font-mono-num text-lg font-bold text-[#C2440F]">
                        {state.employees.length}
                      </p>
                      <p className="text-[10px] font-medium text-[#47526B]">Staff</p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="relative z-10 space-y-3 animate-editorial-item stagger-4">
                <blockquote className="border-t border-[#E6DCD0] pt-4">
                  <p className="font-serif-editorial italic text-base leading-relaxed text-[#0A1428]">
                    “Order at the root keeps every branch serene.”
                  </p>
                </blockquote>
                <div className="flex items-center gap-2 text-xs text-[#47526B]">
                  <ShieldCheck className="h-4 w-4 text-[#C2440F]" />
                  <span>Isolated from store POS terminals</span>
                </div>
              </div>
            </div>

            {/* Right 6 Cols: Crisp Elevated White Admin Sign-In Card */}
            <div className="relative lg:col-span-6 flex items-center justify-center p-6 sm:p-12 bg-white overflow-hidden">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-12 right-12 h-80 w-80 rounded-full bg-[#FFF0E4] blur-3xl animate-aura-float"
              />
              <div className="relative z-10 w-full max-w-[410px] rounded-3xl border border-[#EBE3D8] bg-white shadow-[0_32px_75px_-30px_rgba(194,68,15,0.22),0_10px_28px_-14px_rgba(10,20,40,0.06)] overflow-hidden animate-editorial-item stagger-2">
                <div className="h-1.5 w-full bg-gradient-to-r from-[#C2440F] via-[#E15B21] to-[#F29A63]" />
                <div className="p-7 sm:p-8 space-y-6">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#C2440F]">
                      Platform Administration
                    </p>
                    <h1 className="mt-1 font-serif-editorial text-2xl sm:text-[1.85rem] font-normal text-[#0A1428]">
                      Admin Portal Sign In
                    </h1>
                    <p className="mt-1.5 text-xs text-[#47526B]">
                      Create customer stores, add branches, and grant owner or cashier access.
                    </p>
                  </div>

                  {authError && (
                    <div className="rounded-xl border border-[#efb9b9] bg-[#fdf2f2] px-3.5 py-2.5 text-xs font-semibold text-[#b91c1c]">
                      {authError}
                    </div>
                  )}

                  <form onSubmit={handleAdminSignIn} className="space-y-4">
                    <label className="block text-xs">
                      <span className="font-semibold text-[#0A1428]">Admin Email</span>
                      <div className="relative mt-1.5">
                        <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#C2440F]/75" />
                        <input
                          type="email"
                          required
                          value={loginEmail}
                          onChange={(e) => setLoginEmail(e.target.value)}
                          placeholder="superadmin@nexbill.app"
                          className="w-full rounded-xl border border-[#EBE3D8] bg-[#FCFAF7] py-2.5 pl-9.5 pr-3 text-xs font-medium text-[#0A1428] focus:border-[#C2440F] focus:bg-white focus:ring-2 focus:ring-[#C2440F]/15 focus:outline-none"
                        />
                      </div>
                    </label>

                    <label className="block text-xs">
                      <span className="font-semibold text-[#0A1428]">Admin Password</span>
                      <div className="relative mt-1.5">
                        <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#C2440F]/75" />
                        <input
                          type={showAdminPass ? 'text' : 'password'}
                          required
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          placeholder="Enter Admin password"
                          className="w-full rounded-xl border border-[#EBE3D8] bg-[#FCFAF7] py-2.5 pl-9.5 pr-9 text-xs text-[#0A1428] focus:border-[#C2440F] focus:bg-white focus:ring-2 focus:ring-[#C2440F]/15 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowAdminPass((v) => !v)}
                          aria-label="Toggle admin password visibility"
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#47526B] hover:text-[#C2440F] cursor-pointer"
                        >
                          {showAdminPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </label>

                    <button
                      type="submit"
                      className="btn-terracotta w-full rounded-xl py-3 text-xs font-semibold cursor-pointer"
                    >
                      Enter Admin Portal
                    </button>
                  </form>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-[#FCFAF7] text-[#0A1428] animate-page-enter">
      <DesktopTitleBar title="NexBill Admin Portal" />

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="min-h-full flex flex-col">
          {/* Crisp White & Burnt Orange Admin Header */}
          <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md text-[#0A1428] px-6 py-3.5 md:px-10 border-b border-[#EBE3D8]">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-4">
                <NexBillBrand variant="compact" theme="light" size="sm" />
                <span className="border-l border-[#EBE3D8] pl-4 font-mono-num text-[11px] font-semibold uppercase tracking-wider text-[#C2440F]">
                  Standalone Admin Portal
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    if (window.nexbillDesktop?.reloadApp) {
                      void window.nexbillDesktop.reloadApp();
                    } else {
                      window.location.reload();
                    }
                  }}
                  aria-label="Refresh Admin Portal"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#EBE3D8] bg-white text-[#C2440F] hover:border-[#C2440F] hover:bg-[#FFF4EC] transition-all cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => setAdminAuthenticated(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#EBE3D8] bg-white px-3.5 py-2 text-xs font-semibold text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F] transition-colors cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5 text-[#C2440F]" />
                  Sign Out
                </button>
              </div>
            </div>
          </header>

          <main className="mx-auto w-full max-w-7xl px-6 py-8 md:px-10 space-y-6">
            <div className="nex-panel bg-white border-l-4 border-l-[#C2440F] p-6 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-mono-num text-[11px] font-semibold uppercase tracking-[0.16em] text-[#C2440F]">
                  {state.platformAdmin?.email ?? 'superadmin@nexbill.app'}
                </p>
                <h1 className="mt-1 font-serif-editorial text-2xl sm:text-3xl font-normal text-[#0A1428]">
                  Stores, Branches &amp; Access Provisioning
                </h1>
              </div>

              <div className="flex flex-wrap gap-1 border border-[#EBE3D8] rounded-xl bg-[#FAF6F0] p-1">
                {[
                  { id: 'directory' as const, label: `Directory (${state.tenants.length})` },
                  { id: 'stores' as const, label: 'Create Store & Branch' },
                  { id: 'credentials' as const, label: `Grant Access (${state.employees.length})` },
                  {
                    id: 'revenue' as const,
                    label: `Total Revenue (${formatINR(revenueAnalytics.totalRevenuePaise)})`,
                    icon: TrendingUp,
                  },
                  { id: 'backups' as const, label: 'Backups (Normal & Daily)', icon: HardDriveDownload },
                  {
                    id: 'audit' as const,
                    label: `Malpractices & Deletions (${state.riskAlerts.length + deletionAudits.length})`,
                    icon: ShieldAlert,
                  },
                  { id: 'security' as const, label: 'Admin Security' },
                ].map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setAdminTab(t.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        adminTab === t.id
                          ? 'bg-[#C2440F] text-white shadow-xs'
                          : 'text-[#47526B] hover:text-[#0A1428]'
                      }`}
                    >
                      {Icon && <Icon className="h-3.5 w-3.5" />}
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {notice && (
              <div
                className={`flex items-center justify-between rounded-md border px-4 py-3 text-xs font-semibold ${
                  notice.type === 'ok'
                    ? 'border-[#b9dfd0] bg-[#effaf4] text-[#13694b]'
                    : 'border-[#efb9b9] bg-[#fdf2f2] text-[#b91c1c]'
                }`}
              >
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4" />
                  {notice.text}
                </span>
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  className="underline cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {adminTab === 'directory' && (
              <div className="space-y-6 animate-card-enter">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="nex-panel p-5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#4E5968]">
                      Active Stores
                    </span>
                    <p className="mt-2 font-mono-num text-3xl font-semibold text-[#0D1520]">
                      {state.tenants.length}
                    </p>
                  </div>
                  <div className="nex-panel p-5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#4E5968]">
                      Branch Locations
                    </span>
                    <p className="mt-2 font-mono-num text-3xl font-semibold text-[#B84A24]">
                      {state.branches.length}
                    </p>
                  </div>
                  <div className="nex-panel p-5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#4E5968]">
                      Authorized Staff Accounts
                    </span>
                    <p className="mt-2 font-mono-num text-3xl font-semibold text-[#0D1520]">
                      {state.employees.length}
                    </p>
                  </div>
                </div>

                {state.tenants.length === 0 ? (
                  <div className="nex-panel py-14 px-6 text-center space-y-3">
                    <Store className="mx-auto h-8 w-8 text-[#B84A24]" />
                    <h2 className="font-serif-editorial text-xl font-normal text-[#0D1520]">
                      No Stores Created Yet
                    </h2>
                    <p className="text-xs text-[#4E5968] max-w-md mx-auto">
                      Create your first retail store and immediately issue owner, manager, and
                      cashier access credentials.
                    </p>
                    <button
                      type="button"
                      onClick={() => setAdminTab('stores')}
                      className="btn-terracotta inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold cursor-pointer"
                    >
                      <PlusCircle className="h-4 w-4" />
                      Create First Store
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="relative max-w-sm">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7C8796]" />
                      <input
                        type="text"
                        value={dirSearch}
                        onChange={(e) => setDirSearch(e.target.value)}
                        placeholder="Filter stores by name, city, GSTIN…"
                        className="w-full rounded-md border border-[#0D1520]/12 bg-white py-2 pl-9 pr-3 text-xs text-[#0D1520] focus:border-[#B84A24] focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                      {filteredTenants.map((t) => {
                        const tBranches = state.branches.filter((b) => b.tenantId === t.id);
                        const tEmployees = state.employees.filter((e) => e.tenantId === t.id);
                        return (
                          <div key={t.id} className="nex-panel p-5 space-y-4">
                            <div className="flex items-start justify-between gap-2 border-b border-[#0D1520]/8 pb-3">
                              <div>
                                <h3 className="font-display text-base font-semibold text-[#0D1520]">
                                  {t.name}
                                </h3>
                                <p className="text-xs text-[#4E5968]">
                                  {t.city} · GSTIN{' '}
                                  <span className="font-mono-num">{t.gstin}</span>
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setCredStoreId(t.id);
                                  setCredBranchId(tBranches[0]?.id ?? '');
                                  setAdminTab('credentials');
                                }}
                                className="rounded-md border border-[#B84A24]/30 bg-[#FFF7F2] px-2.5 py-1 text-[11px] font-semibold text-[#B84A24] hover:bg-[#B84A24] hover:text-white transition-colors cursor-pointer"
                              >
                                + Grant Access
                              </button>
                            </div>

                            <div className="space-y-1.5">
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#4E5968]">
                                Branches ({tBranches.length})
                              </p>
                              <div className="flex flex-wrap gap-2">
                                {tBranches.map((b) => (
                                  <span
                                    key={b.id}
                                    className="rounded border border-[#0D1520]/10 bg-[#FAF8F5] px-2.5 py-1 text-xs font-medium text-[#0D1520]"
                                  >
                                    <span className="font-mono-num font-semibold text-[#B84A24]">
                                      {b.code}
                                    </span>{' '}
                                    · {b.name} ({b.activeCounters} counters)
                                  </span>
                                ))}
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#4E5968]">
                                Issued Staff Access ({tEmployees.length})
                              </p>
                              {tEmployees.length === 0 ? (
                                <p className="text-xs text-[#B84A24]">
                                  No login access issued yet. Click + Grant Access above.
                                </p>
                              ) : (
                                <div className="divide-y divide-[#0D1520]/6 border border-[#0D1520]/10 rounded-md overflow-hidden">
                                  {tEmployees.map((emp) => (
                                    <div
                                      key={emp.id}
                                      className="flex flex-wrap items-center justify-between gap-2 bg-white px-3 py-2 text-xs"
                                    >
                                      <div>
                                        <span className="font-semibold text-[#0D1520]">
                                          {emp.name}
                                        </span>
                                        {emp.email && (
                                          <span className="ml-2 font-mono-num text-[11px] text-[#4E5968]">
                                            {emp.email}
                                          </span>
                                        )}
                                      </div>
                                      <span className="rounded bg-[#EFECE6] px-2 py-0.5 font-mono-num text-[10px] font-semibold text-[#0D1520]">
                                        {emp.role}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {adminTab === 'stores' && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 animate-card-enter">
                <form
                  onSubmit={handleProvisionStore}
                  className="nex-panel p-6 lg:col-span-7 space-y-5"
                >
                  <div className="flex items-center gap-2 border-b border-[#0D1520]/8 pb-3">
                    <Store className="h-4 w-4 text-[#B84A24]" />
                    <h2 className="font-display text-base font-semibold text-[#0D1520]">
                      Create Store, Initial Branch &amp; Owner Access
                    </h2>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                    <label className="block">
                      <span className="font-semibold text-[#0D1520]">Store / Brand Name *</span>
                      <input
                        type="text"
                        required
                        value={bizName}
                        onChange={(e) => setBizName(e.target.value)}
                        placeholder="Business display name"
                        className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 text-xs focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="font-semibold text-[#0D1520]">Legal Entity Name</span>
                      <input
                        type="text"
                        value={legalName}
                        onChange={(e) => setLegalName(e.target.value)}
                        placeholder="Optional Pvt. Ltd. / LLP"
                        className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 text-xs focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="font-semibold text-[#0D1520]">GSTIN</span>
                      <input
                        type="text"
                        value={gstin}
                        onChange={(e) => setGstin(e.target.value)}
                        placeholder="15-character GSTIN"
                        className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 font-mono-num text-xs focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="font-semibold text-[#0D1520]">City *</span>
                      <input
                        type="text"
                        required
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="City"
                        className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 text-xs focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="font-semibold text-[#0D1520]">Plan Tier</span>
                      <select
                        value={plan}
                        onChange={(e) => setPlan(e.target.value as Tenant['plan'])}
                        className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 text-xs font-semibold focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      >
                        <option value="MULTI_BRANCH_SAAS">Multi-Branch SaaS</option>
                        <option value="ENTERPRISE_PRO">Enterprise Pro</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="font-semibold text-[#0D1520]">
                        Manager Override PIN *
                      </span>
                      <input
                        type="password"
                        required
                        minLength={4}
                        maxLength={8}
                        value={managerApprovalPin}
                        onChange={(e) => setManagerApprovalPin(e.target.value)}
                        placeholder="4+ digit PIN"
                        className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 font-mono-num text-xs focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      />
                    </label>
                  </div>

                  <div className="border-t border-[#0D1520]/8 pt-4 grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
                    <label className="block">
                      <span className="font-semibold text-[#0D1520]">Initial Branch Name *</span>
                      <input
                        type="text"
                        required
                        value={firstBranchName}
                        onChange={(e) => setFirstBranchName(e.target.value)}
                        placeholder="Main Store"
                        className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 text-xs focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="font-semibold text-[#0D1520]">Branch Code *</span>
                      <input
                        type="text"
                        required
                        maxLength={6}
                        value={firstBranchCode}
                        onChange={(e) => setFirstBranchCode(e.target.value)}
                        placeholder="e.g. BLR1"
                        className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 font-mono-num text-xs uppercase focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="font-semibold text-[#0D1520]">Counters</span>
                      <input
                        type="number"
                        min={1}
                        max={16}
                        value={firstCounters}
                        onChange={(e) => setFirstCounters(Number(e.target.value))}
                        className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 font-mono-num text-xs focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      />
                    </label>
                  </div>

                  <input
                    type="text"
                    value={firstBranchAddress}
                    onChange={(e) => setFirstBranchAddress(e.target.value)}
                    placeholder="Branch street address"
                    className="w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 text-xs focus:border-[#B84A24] focus:bg-white focus:outline-none"
                  />

                  {/* Integrated Optional Store Owner Access Creation */}
                  <div className="rounded-md border border-[#0D1520]/10 bg-[#FAF8F5] p-4 space-y-3">
                    <label className="flex items-center gap-2 text-xs font-semibold text-[#0D1520] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeInitialOwner}
                        onChange={(e) => setIncludeInitialOwner(e.target.checked)}
                        className="accent-[#B84A24]"
                      />
                      Also create Store Owner login access right now
                    </label>

                    {includeInitialOwner && (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs pt-1">
                        <label className="block">
                          <span className="font-medium text-[#4E5968]">Owner Name *</span>
                          <input
                            type="text"
                            required={includeInitialOwner}
                            value={ownerName}
                            onChange={(e) => setOwnerName(e.target.value)}
                            placeholder="Store owner name"
                            className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-white px-3 py-2 text-xs focus:border-[#B84A24] focus:outline-none"
                          />
                        </label>
                        <label className="block">
                          <span className="font-medium text-[#4E5968]">Owner Email *</span>
                          <input
                            type="email"
                            required={includeInitialOwner}
                            value={ownerEmail}
                            onChange={(e) => setOwnerEmail(e.target.value)}
                            placeholder="owner@store.com"
                            className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-white px-3 py-2 text-xs focus:border-[#B84A24] focus:outline-none"
                          />
                        </label>
                        <label className="block">
                          <span className="font-medium text-[#4E5968]">
                            Owner Password (6+ chars) *
                          </span>
                          <input
                            type="password"
                            required={includeInitialOwner}
                            minLength={6}
                            value={ownerPassword}
                            onChange={(e) => setOwnerPassword(e.target.value)}
                            placeholder="Password"
                            className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-white px-3 py-2 text-xs focus:border-[#B84A24] focus:outline-none"
                          />
                        </label>
                        <label className="block">
                          <span className="font-medium text-[#4E5968]">Owner Shift PIN (4+ digits) *</span>
                          <input
                            type="password"
                            required={includeInitialOwner}
                            minLength={4}
                            maxLength={8}
                            value={ownerPin}
                            onChange={(e) => setOwnerPin(e.target.value)}
                            placeholder="4+ digits"
                            className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-white px-3 py-2 font-mono-num text-xs focus:border-[#B84A24] focus:outline-none"
                          />
                        </label>
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    className="btn-terracotta w-full rounded-md py-2.5 text-xs font-semibold cursor-pointer"
                  >
                    {includeInitialOwner
                      ? 'Create Store, Branch & Issue Owner Access'
                      : 'Create Store & Branch'}
                  </button>
                </form>

                <form
                  onSubmit={handleAddBranch}
                  className="nex-panel p-6 lg:col-span-5 space-y-4 h-fit"
                >
                  <div className="flex items-center gap-2 border-b border-[#0D1520]/8 pb-3">
                    <Building2 className="h-4 w-4 text-[#0D1520]" />
                    <h2 className="font-display text-base font-semibold text-[#0D1520]">
                      Add Branch to Existing Store
                    </h2>
                  </div>

                  <div className="space-y-3 text-xs">
                    <label className="block">
                      <span className="font-semibold text-[#0D1520]">Target Store</span>
                      <select
                        value={
                          state.tenants.some((t) => t.id === branchStoreId)
                            ? branchStoreId
                            : state.tenants[0]?.id ?? ''
                        }
                        onChange={(e) => setBranchStoreId(e.target.value)}
                        className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 text-xs font-semibold focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      >
                        {state.tenants.length === 0 ? (
                          <option value="">Create a store first</option>
                        ) : (
                          state.tenants.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name} ({t.city})
                            </option>
                          ))
                        )}
                      </select>
                    </label>

                    <div className="grid grid-cols-2 gap-3">
                      <label className="block">
                        <span className="font-semibold text-[#0D1520]">Branch Name *</span>
                        <input
                          type="text"
                          required
                          value={brName}
                          onChange={(e) => setBrName(e.target.value)}
                          className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 text-xs focus:border-[#B84A24] focus:bg-white focus:outline-none"
                        />
                      </label>
                      <label className="block">
                        <span className="font-semibold text-[#0D1520]">Branch Code *</span>
                        <input
                          type="text"
                          required
                          maxLength={6}
                          value={brCode}
                          onChange={(e) => setBrCode(e.target.value)}
                          className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 font-mono-num text-xs uppercase focus:border-[#B84A24] focus:bg-white focus:outline-none"
                        />
                      </label>
                    </div>

                    <label className="block">
                      <span className="font-semibold text-[#0D1520]">Address</span>
                      <input
                        type="text"
                        value={brAddress}
                        onChange={(e) => setBrAddress(e.target.value)}
                        className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 text-xs focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      />
                    </label>

                    <label className="block">
                      <span className="font-semibold text-[#0D1520]">Billing Counters</span>
                      <input
                        type="number"
                        min={1}
                        max={16}
                        value={brCounters}
                        onChange={(e) => setBrCounters(Number(e.target.value))}
                        className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 font-mono-num text-xs focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      />
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={state.tenants.length === 0}
                    className="w-full rounded-md border border-[#C2440F] bg-[#FFF4EC] py-2.5 text-xs font-semibold text-[#C2440F] hover:bg-[#C2440F] hover:text-white transition-colors disabled:opacity-40 cursor-pointer"
                  >
                    Add Store Branch
                  </button>
                </form>
              </div>
            )}

            {adminTab === 'credentials' && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 animate-card-enter">
                <form
                  onSubmit={handleIssueCredential}
                  className="nex-panel p-6 lg:col-span-6 space-y-4 h-fit"
                >
                  <div className="flex items-center gap-2 border-b border-[#0D1520]/8 pb-3">
                    <UserPlus className="h-4 w-4 text-[#B84A24]" />
                    <h2 className="font-display text-base font-semibold text-[#0D1520]">
                      Issue Store Owner, Manager, or Cashier Access
                    </h2>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                    <label className="block">
                      <span className="font-semibold text-[#0D1520]">Store *</span>
                      <select
                        value={activeCredStoreId}
                        onChange={(e) => setCredStoreId(e.target.value)}
                        className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 text-xs font-semibold focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      >
                        {state.tenants.length === 0 ? (
                          <option value="">Create a store first</option>
                        ) : (
                          state.tenants.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))
                        )}
                      </select>
                    </label>

                    <label className="block">
                      <span className="font-semibold text-[#0D1520]">Branch *</span>
                      <select
                        value={activeCredBranchId}
                        onChange={(e) => setCredBranchId(e.target.value)}
                        className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 text-xs font-semibold focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      >
                        {branchesForCredStore.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.code} · {b.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block">
                      <span className="font-semibold text-[#0D1520]">Full Name *</span>
                      <input
                        type="text"
                        required
                        value={staffName}
                        onChange={(e) => setStaffName(e.target.value)}
                        placeholder="Staff member full name"
                        className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 text-xs focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      />
                    </label>

                    <label className="block">
                      <span className="font-semibold text-[#0D1520]">Role *</span>
                      <select
                        value={staffRole}
                        onChange={(e) => setStaffRole(e.target.value as UserRole)}
                        className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 text-xs font-semibold focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      >
                        <option value="OWNER">Owner</option>
                        <option value="MANAGER">Manager</option>
                        <option value="CASHIER">Cashier</option>
                        <option value="INVENTORY_STAFF">Inventory Staff</option>
                      </select>
                    </label>

                    <label className="block">
                      <span className="font-semibold text-[#0D1520]">Portal Work Email</span>
                      <input
                        type="email"
                        value={staffEmail}
                        onChange={(e) => setStaffEmail(e.target.value)}
                        placeholder="user@store.com"
                        className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 text-xs focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      />
                    </label>

                    <label className="block">
                      <span className="font-semibold text-[#0D1520]">
                        Portal Password (6+ chars)
                      </span>
                      <input
                        type="password"
                        value={staffPassword}
                        onChange={(e) => setStaffPassword(e.target.value)}
                        placeholder="Required if email is set"
                        className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 text-xs focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      />
                    </label>

                    <label className="block">
                      <span className="font-semibold text-[#0D1520]">
                        Counter Shift PIN (4+ digits) *
                      </span>
                      <input
                        type="password"
                        required
                        minLength={4}
                        maxLength={8}
                        value={staffPin}
                        onChange={(e) => setStaffPin(e.target.value)}
                        placeholder="4+ digits"
                        className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3 py-2 font-mono-num text-xs focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      />
                    </label>

                    <label className="block">
                      <span className="font-semibold text-[#0D1520]">Max Discount % / Float (₹)</span>
                      <div className="mt-1 grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          min={0}
                          max={35}
                          value={staffMaxDiscount}
                          onChange={(e) => setStaffMaxDiscount(Number(e.target.value))}
                          className="rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-2.5 py-2 font-mono-num text-xs focus:border-[#B84A24] focus:bg-white focus:outline-none"
                        />
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={staffFloatRupees}
                          onChange={(e) => setStaffFloatRupees(e.target.value)}
                          placeholder="Float ₹"
                          className="rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-2.5 py-2 font-mono-num text-xs focus:border-[#B84A24] focus:bg-white focus:outline-none"
                        />
                      </div>
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={state.tenants.length === 0}
                    className="btn-terracotta w-full rounded-md py-2.5 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    <KeyRound className="inline h-3.5 w-3.5 mr-1.5" />
                    Issue Login Access
                  </button>
                </form>

                <div className="nex-panel p-6 lg:col-span-6 space-y-4">
                  {lastIssuedCard && (
                    <div className="rounded-md border border-[#B84A24]/30 bg-[#FFF7F2] p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-mono-num text-[11px] font-bold uppercase tracking-wider text-[#B84A24]">
                          Ready-to-Share Access Slip
                        </p>
                        <button
                          type="button"
                          onClick={handleCopyAccessSlip}
                          className="inline-flex items-center gap-1 rounded border border-[#B84A24]/30 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0D1520] hover:border-[#B84A24] cursor-pointer"
                        >
                          {copiedSlip ? (
                            <>
                              <Check className="h-3 w-3 text-[#157f5c]" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3 text-[#B84A24]" />
                              Copy Access Details
                            </>
                          )}
                        </button>
                      </div>
                      <p className="text-[#0D1520]">
                        <strong>{lastIssuedCard.name}</strong> ({lastIssuedCard.role}) ·{' '}
                        {lastIssuedCard.store} ({lastIssuedCard.branch})
                      </p>
                      {lastIssuedCard.email && (
                        <p className="font-mono-num text-[#0D1520]">
                          Email: <strong>{lastIssuedCard.email}</strong> · Password:{' '}
                          <strong>{lastIssuedCard.password}</strong>
                        </p>
                      )}
                      <p className="font-mono-num text-[#0D1520]">
                        Counter Shift PIN: <strong>{lastIssuedCard.pin}</strong>
                      </p>
                    </div>
                  )}

                  <div className="flex items-center gap-2 border-b border-[#0D1520]/8 pb-3">
                    <Users className="h-4 w-4 text-[#0D1520]" />
                    <h2 className="font-display text-base font-semibold text-[#0D1520]">
                      Active Accounts ({state.employees.length})
                    </h2>
                  </div>

                  {state.employees.length === 0 ? (
                    <p className="text-xs text-[#4E5968]">
                      No access credentials issued yet. Use the form on the left to issue owner or
                      cashier credentials.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#0D1520]/8 border border-[#0D1520]/10 rounded-md overflow-hidden max-h-[28rem] overflow-y-auto">
                      {state.employees.map((emp) => {
                        const store = state.tenants.find((t) => t.id === emp.tenantId);
                        const br = state.branches.find((b) => b.id === emp.branchId);
                        const isEditing = editingEmpId === emp.id;
                        return (
                          <div key={emp.id} className="bg-white px-4 py-3 text-xs space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="font-semibold text-[#0D1520]">{emp.name}</span>
                                <span className="ml-2 rounded bg-[#EFECE6] px-2 py-0.5 font-mono-num text-[10px] font-semibold text-[#0D1520]">
                                  {emp.role}
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isEditing) {
                                      setEditingEmpId(null);
                                    } else {
                                      setEditingEmpId(emp.id);
                                      setResetRole(emp.role);
                                      setResetPassword('');
                                      setResetPin('');
                                    }
                                  }}
                                  className="text-[11px] font-semibold text-[#B84A24] hover:underline cursor-pointer"
                                >
                                  {isEditing ? 'Cancel' : 'Edit Access'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRevoke(emp.id, emp.name)}
                                  title="Revoke access"
                                  className="text-[#7C8796] hover:text-[#b91c1c] cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            <p className="text-[#4E5968]">
                              {store?.name} · {br?.code} ({br?.name})
                            </p>
                            <p className="font-mono-num text-[11px] text-[#0D1520]">
                              {emp.email ? `${emp.email} · ` : 'Counter PIN only · '}
                              PIN: {emp.shiftPin ?? 'Configured'}
                            </p>

                            {isEditing && (
                              <div className="rounded border border-[#0D1520]/10 bg-[#FAF8F5] p-3 space-y-2">
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                  <select
                                    value={resetRole}
                                    onChange={(e) => setResetRole(e.target.value as UserRole)}
                                    className="rounded border border-[#0D1520]/15 bg-white px-2 py-1.5 text-xs font-semibold"
                                  >
                                    <option value="OWNER">Owner</option>
                                    <option value="MANAGER">Manager</option>
                                    <option value="CASHIER">Cashier</option>
                                    <option value="INVENTORY_STAFF">Inventory Staff</option>
                                  </select>
                                  <input
                                    type="password"
                                    value={resetPassword}
                                    onChange={(e) => setResetPassword(e.target.value)}
                                    placeholder="New password"
                                    className="rounded border border-[#0D1520]/15 bg-white px-2 py-1.5 text-xs"
                                  />
                                  <input
                                    type="password"
                                    value={resetPin}
                                    onChange={(e) => setResetPin(e.target.value)}
                                    placeholder="New Shift PIN"
                                    className="rounded border border-[#0D1520]/15 bg-white px-2 py-1.5 font-mono-num text-xs"
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleSaveReset(emp.id)}
                                  className="btn-burnt rounded px-3 py-1.5 text-[11px] font-semibold cursor-pointer"
                                >
                                  Save Updated Access
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {adminTab === 'revenue' && (
              <div className="space-y-6 animate-card-enter">
                <div className="nex-panel bg-white p-6 flex flex-wrap items-center justify-between gap-4 border-l-4 border-l-[#C2440F]">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#C2440F]">
                      Central Revenue &amp; Bill Ledger
                    </p>
                    <h2 className="mt-1 font-serif-editorial text-2xl font-normal text-[#0A1428]">
                      Total Revenue Generated Across Stores
                    </h2>
                    <p className="mt-0.5 text-xs text-[#47526B]">
                      All customer bills stored locally and synced from cloud appear here with GST &amp; tender breakdown.
                      {revenueFetchedAt ? ` Last fetched: ${revenueFetchedAt}` : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={fetchingRevenue}
                    onClick={() => void handleFetchPlatformRevenue()}
                    className="btn-burnt inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`h-4 w-4 ${fetchingRevenue ? 'animate-spin' : ''}`} />
                    {fetchingRevenue ? 'Fetching Revenue...' : 'Fetch Total Revenue'}
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="nex-panel bg-white p-5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#47526B]">
                        Total Revenue Generated
                      </span>
                      <IndianRupee className="h-4 w-4 text-[#C2440F]" />
                    </div>
                    <p className="mt-2 font-mono-num text-2xl font-bold text-[#C2440F]">
                      {formatINR(revenueAnalytics.totalRevenuePaise)}
                    </p>
                    <p className="mt-1 text-[11px] text-[#47526B]">
                      Today: {formatINR(revenueAnalytics.todayRevenuePaise)}
                    </p>
                  </div>

                  <div className="nex-panel bg-white p-5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#47526B]">
                      Net Revenue (After Refunds)
                    </span>
                    <p className="mt-2 font-mono-num text-2xl font-bold text-[#157f5c]">
                      {formatINR(revenueAnalytics.netRevenuePaise)}
                    </p>
                    <p className="mt-1 text-[11px] text-[#47526B]">
                      Refunded: {formatINR(revenueAnalytics.totalRefundsPaise)}
                    </p>
                  </div>

                  <div className="nex-panel bg-white p-5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#47526B]">
                      All Stored Bills
                    </span>
                    <p className="mt-2 font-mono-num text-2xl font-bold text-[#0A1428]">
                      {revenueAnalytics.totalBillsCount}
                    </p>
                    <p className="mt-1 text-[11px] text-[#47526B]">
                      GST Collected: {formatINR(revenueAnalytics.totalGstPaise)}
                    </p>
                  </div>

                  <div className="nex-panel bg-white p-5 text-xs space-y-1">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#47526B]">
                      Collection Split
                    </span>
                    <div className="flex justify-between pt-1">
                      <span className="text-[#47526B]">Cash</span>
                      <span className="font-mono-num font-bold text-[#0A1428]">
                        {formatINR(revenueAnalytics.cashRevenuePaise)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#47526B]">UPI / QR</span>
                      <span className="font-mono-num font-bold text-[#C2440F]">
                        {formatINR(revenueAnalytics.upiRevenuePaise)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#47526B]">Card</span>
                      <span className="font-mono-num font-bold text-[#0A1428]">
                        {formatINR(revenueAnalytics.cardRevenuePaise)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Per-Store Revenue Breakdown */}
                <div className="nex-panel bg-white overflow-hidden">
                  <div className="border-b border-[#EBE3D8] bg-[#FAF6F0] px-5 py-3.5">
                    <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
                      Revenue Breakdown by Store
                    </h3>
                  </div>
                  {revenueAnalytics.byStore.length === 0 ? (
                    <div className="py-10 px-6 text-center text-xs text-[#47526B]">
                      Create a store first to inspect revenue per store.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#EBE3D8] bg-[#FCFAF7] text-[11px] uppercase tracking-wider text-[#47526B]">
                          <tr>
                            <th className="px-5 py-3 font-semibold">Store</th>
                            <th className="px-5 py-3 font-semibold">Branches</th>
                            <th className="px-5 py-3 font-semibold">Bills Stored</th>
                            <th className="px-5 py-3 font-semibold">Today</th>
                            <th className="px-5 py-3 font-semibold">Gross Revenue</th>
                            <th className="px-5 py-3 font-semibold">Net Revenue</th>
                            <th className="px-5 py-3 font-semibold">Alerts / Deletions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EBE3D8]">
                          {revenueAnalytics.byStore.map((row) => (
                            <tr key={row.tenantId} className="hover:bg-[#FFF9F4]">
                              <td className="px-5 py-3 font-bold text-[#0A1428]">
                                {row.tenantName}
                                <span className="block text-[11px] font-normal text-[#47526B]">
                                  {row.city}
                                </span>
                              </td>
                              <td className="px-5 py-3 font-mono-num">{row.branchCount}</td>
                              <td className="px-5 py-3 font-mono-num font-semibold">{row.billsCount}</td>
                              <td className="px-5 py-3 font-mono-num">
                                {formatINR(row.todayRevenuePaise)}
                              </td>
                              <td className="px-5 py-3 font-mono-num font-bold text-[#C2440F]">
                                {formatINR(row.revenuePaise)}
                              </td>
                              <td className="px-5 py-3 font-mono-num font-bold text-[#157f5c]">
                                {formatINR(row.netRevenuePaise)}
                              </td>
                              <td className="px-5 py-3 font-mono-num">
                                {row.openAlertsCount > 0 || row.deletionsCount > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => setAdminTab('audit')}
                                    className="rounded-md bg-[#fef2f2] border border-[#f5c2c2] px-2.5 py-0.5 text-[11px] font-bold text-[#b91c1c] cursor-pointer"
                                  >
                                    {row.openAlertsCount} alert · {row.deletionsCount} deletion
                                  </button>
                                ) : (
                                  <span className="text-[#157f5c] font-semibold">Clean</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* All Stored Customer Bills Table */}
                <div className="nex-panel bg-white overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EBE3D8] bg-[#FAF6F0] px-5 py-3.5">
                    <div>
                      <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
                        All Stored Bills ({filteredPlatformBills.length})
                      </h3>
                      <p className="text-xs text-[#47526B]">
                        Complete immutable bill archive across all connected branches &amp; counters.
                      </p>
                    </div>
                    <div className="relative w-full sm:w-64">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7C8796]" />
                      <input
                        type="text"
                        value={billSearch}
                        onChange={(e) => setBillSearch(e.target.value)}
                        placeholder="Search bill #, store, cashier..."
                        className="w-full rounded-lg border border-[#EBE3D8] bg-white py-1.5 pl-8 pr-3 text-xs focus:border-[#C2440F] focus:outline-none"
                      />
                    </div>
                  </div>

                  {filteredPlatformBills.length === 0 ? (
                    <div className="py-12 px-6 text-center text-xs text-[#47526B]">
                      No stored bills recorded yet. Click Fetch Total Revenue after completing bills on counters.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#EBE3D8] bg-[#FCFAF7] text-[11px] uppercase tracking-wider text-[#47526B]">
                          <tr>
                            <th className="px-5 py-3 font-semibold">Bill No.</th>
                            <th className="px-5 py-3 font-semibold">Store &amp; Branch</th>
                            <th className="px-5 py-3 font-semibold">Cashier</th>
                            <th className="px-5 py-3 font-semibold">Items</th>
                            <th className="px-5 py-3 font-semibold">Method</th>
                            <th className="px-5 py-3 font-semibold">Date &amp; Time</th>
                            <th className="px-5 py-3 font-semibold text-right">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EBE3D8]">
                          {filteredPlatformBills.map((inv) => {
                            const storeName =
                              state.tenants.find((t) => t.id === inv.tenantId)?.name ?? 'Store';
                            const branchName =
                              state.branches.find((b) => b.id === inv.branchId)?.name ?? 'Branch';
                            return (
                              <tr
                                key={inv.id}
                                onClick={() => setSelectedBill(inv)}
                                className="hover:bg-[#FFF9F4] cursor-pointer transition-colors"
                              >
                                <td className="px-5 py-3 font-mono-num font-bold text-[#C2440F]">
                                  {inv.invoiceNumber}
                                </td>
                                <td className="px-5 py-3 font-semibold text-[#0A1428]">
                                  {storeName} · <span className="text-[#47526B]">{branchName}</span>
                                </td>
                                <td className="px-5 py-3 text-[#47526B]">{inv.cashierName}</td>
                                <td className="px-5 py-3 font-mono-num">{inv.lines.length} line(s)</td>
                                <td className="px-5 py-3 font-mono-num text-[11px]">
                                  {inv.payment.method}
                                </td>
                                <td className="px-5 py-3 text-[#47526B]">
                                  {new Date(inv.createdAt).toLocaleString()}
                                </td>
                                <td className="px-5 py-3 text-right font-mono-num font-bold text-[#0A1428]">
                                  {formatINR(inv.grandTotalPaise)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {selectedBill && (
                  <div className="nex-panel bg-[#FFFCF9] border border-[#F2CDB3] p-5 space-y-3 animate-card-enter">
                    <div className="flex items-center justify-between border-b border-dashed border-[#EBE3D8] pb-3">
                      <div className="flex items-center gap-2">
                        <Receipt className="h-4 w-4 text-[#C2440F]" />
                        <h4 className="font-mono-num text-sm font-bold text-[#0A1428]">
                          Stored Bill Details · {selectedBill.invoiceNumber}
                        </h4>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedBill(null)}
                        className="rounded-lg border border-[#EBE3D8] bg-white px-3 py-1 text-xs font-semibold text-[#47526B] hover:border-[#C2440F] cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                    <div className="space-y-1.5 text-xs">
                      {selectedBill.lines.map((l) => (
                        <div key={l.productId} className="flex justify-between">
                          <span>
                            {l.qty} × {l.name} ({formatINR(l.unitPricePaise)})
                          </span>
                          <span className="font-mono-num font-bold">
                            {formatINR(l.lineTotalPaise)}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="flex justify-between border-t border-[#EBE3D8] pt-2 text-sm font-bold text-[#C2440F]">
                      <span>Total Paid ({selectedBill.payment.method})</span>
                      <span className="font-mono-num">{formatINR(selectedBill.grandTotalPaise)}</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {adminTab === 'backups' && (
              <BackupVaultPanel state={state} onRestoreState={onUpdateState} />
            )}

            {adminTab === 'audit' && (
              <div className="space-y-6 animate-card-enter">
                <div className="nex-panel bg-white p-6 border-l-4 border-l-[#b91c1c] flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#b91c1c]">
                      Tamper-Evident Integrity Monitor
                    </p>
                    <h2 className="mt-1 font-serif-editorial text-2xl font-normal text-[#0A1428]">
                      Malpractices &amp; Deletions Reported Clearly
                    </h2>
                    <p className="mt-0.5 text-xs text-[#47526B]">
                      Every deleted item, revoked account, cleared unbilled order, failed PIN attempt, sharp price drop, and stock removal is permanently recorded and surfaced here.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1.5 rounded-xl border border-[#EBE3D8] bg-[#FAF6F0] p-1">
                    {[
                      { id: 'ALL' as const, label: `All (${state.riskAlerts.length})` },
                      {
                        id: 'DELETIONS' as const,
                        label: `Deletions (${deletionAlerts.length + deletionAudits.length})`,
                      },
                      {
                        id: 'MALPRACTICES' as const,
                        label: `Malpractices (${malpracticeAlerts.length})`,
                      },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setAuditFilter(f.id)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          auditFilter === f.id
                            ? 'bg-[#C2440F] text-white'
                            : 'text-[#47526B] hover:text-[#0A1428]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Clear Deletion & Malpractice Alert Cards */}
                <div className="nex-panel bg-white p-6 space-y-4">
                  <div className="flex items-center justify-between border-b border-[#EBE3D8] pb-3">
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="h-4 w-4 text-[#b91c1c]" />
                      <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
                        Flagged Alerts ({auditFilter === 'DELETIONS' ? deletionAlerts.length : auditFilter === 'MALPRACTICES' ? malpracticeAlerts.length : state.riskAlerts.length})
                      </h3>
                    </div>
                  </div>

                  {(auditFilter === 'DELETIONS'
                    ? deletionAlerts
                    : auditFilter === 'MALPRACTICES'
                      ? malpracticeAlerts
                      : state.riskAlerts
                  ).length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#EBE3D8] bg-[#FAF6F0] py-10 text-center text-xs text-[#47526B]">
                      No incidents recorded in this category yet.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {(auditFilter === 'DELETIONS'
                        ? deletionAlerts
                        : auditFilter === 'MALPRACTICES'
                          ? malpracticeAlerts
                          : state.riskAlerts
                      ).map((alert) => {
                        const isDeletion =
                          alert.category === 'DELETION_REPORTED' ||
                          alert.category === 'REPEATED_CANCELLATION';
                        const storeName =
                          state.tenants.find((t) => t.id === alert.tenantId)?.name ?? 'Store';
                        const branchName =
                          state.branches.find((b) => b.id === alert.branchId)?.name ?? 'Branch';
                        return (
                          <div
                            key={alert.id}
                            className={`rounded-xl border p-4 text-xs space-y-2 ${
                              isDeletion
                                ? 'border-[#efb9b9] bg-[#fff5f5]'
                                : alert.status === 'OPEN'
                                  ? 'border-[#f3cdb4] bg-[#fff7f1]'
                                  : 'border-[#EBE3D8] bg-[#FAF6F0] opacity-80'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                                    isDeletion
                                      ? 'bg-[#b91c1c] text-white'
                                      : 'bg-[#C2440F] text-white'
                                  }`}
                                >
                                  {isDeletion ? 'Deletion Reported' : `Malpractice · ${alert.severity}`}
                                </span>
                                <span className="font-bold text-sm text-[#0A1428]">
                                  {alert.title}
                                </span>
                              </div>
                              <span className="text-[11px] text-[#47526B]">
                                {storeName} · {branchName} · {new Date(alert.createdAt).toLocaleString()}
                              </span>
                            </div>

                            <p className="text-[#0A1428] leading-relaxed">{alert.detail}</p>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <span className="font-mono-num text-[11px] text-[#47526B]">
                                Actor: {alert.actorName} · Category: {alert.category}
                              </span>
                              {alert.status === 'OPEN' ? (
                                <button
                                  type="button"
                                  onClick={() => onUpdateState(reviewRiskAlert(state, alert.id))}
                                  className="rounded-lg border border-[#C2440F] bg-white px-3 py-1 text-[11px] font-semibold text-[#C2440F] hover:bg-[#C2440F] hover:text-white transition-colors cursor-pointer"
                                >
                                  Mark Reviewed
                                </button>
                              ) : (
                                <span className="text-[11px] font-semibold text-[#157f5c]">
                                  ✓ Reviewed
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Permanent Deletion & Audit Ledger */}
                <div className="nex-panel bg-white overflow-hidden">
                  <div className="border-b border-[#EBE3D8] bg-[#FAF6F0] px-5 py-3.5">
                    <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
                      Permanent Deletion &amp; Audit History ({(auditFilter === 'DELETIONS' ? deletionAudits : state.auditEvents).length})
                    </h3>
                  </div>
                  {(auditFilter === 'DELETIONS' ? deletionAudits : state.auditEvents).length === 0 ? (
                    <div className="py-10 px-6 text-center text-xs text-[#47526B]">
                      No audit events logged yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#EBE3D8] bg-[#FCFAF7] text-[11px] uppercase tracking-wider text-[#47526B]">
                          <tr>
                            <th className="px-5 py-3 font-semibold">Event</th>
                            <th className="px-5 py-3 font-semibold">Detail</th>
                            <th className="px-5 py-3 font-semibold">Actor</th>
                            <th className="px-5 py-3 font-semibold">Time</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EBE3D8]">
                          {(auditFilter === 'DELETIONS' ? deletionAudits : state.auditEvents).map((ev) => {
                            const isDel =
                              ev.action.includes('DELETED') || ev.action.includes('CLEARED');
                            return (
                              <tr
                                key={ev.id}
                                className={isDel ? 'bg-[#fff5f5]' : 'hover:bg-[#FFF9F4]'}
                              >
                                <td className="px-5 py-3">
                                  <span
                                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono-num text-[10px] font-bold ${
                                      isDel
                                        ? 'bg-[#b91c1c] text-white'
                                        : 'bg-[#FFF4EC] text-[#C2440F]'
                                    }`}
                                  >
                                    {isDel && <AlertTriangle className="h-3 w-3" />}
                                    {ev.action}
                                  </span>
                                </td>
                                <td className="px-5 py-3 text-[#0A1428]">{ev.detail}</td>
                                <td className="px-5 py-3 text-[#47526B]">
                                  {ev.actorName} ({ev.actorRole})
                                </td>
                                <td className="px-5 py-3 text-[#47526B]">
                                  {new Date(ev.createdAt).toLocaleString()}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {adminTab === 'security' && (
              <form
                onSubmit={handleChangeAdminPassword}
                className="nex-panel max-w-lg p-6 space-y-4 animate-card-enter"
              >
                <div className="flex items-center gap-2 border-b border-[#0D1520]/8 pb-3">
                  <ShieldCheck className="h-4 w-4 text-[#B84A24]" />
                  <h2 className="font-display text-base font-semibold text-[#0D1520]">
                    Platform Admin Security
                  </h2>
                </div>
                <p className="text-xs text-[#4E5968]">
                  Admin Email:{' '}
                  <span className="font-mono-num font-semibold text-[#0D1520]">
                    {state.platformAdmin?.email}
                  </span>
                </p>
                <label className="block text-xs">
                  <span className="font-semibold text-[#0D1520]">
                    New Admin Password (6+ chars)
                  </span>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newAdminPass}
                    onChange={(e) => setNewAdminPass(e.target.value)}
                    placeholder="Enter new password"
                    className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-xs focus:border-[#B84A24] focus:bg-white focus:outline-none"
                  />
                </label>
                <button
                  type="submit"
                  className="btn-terracotta rounded-md px-5 py-2.5 text-xs font-semibold cursor-pointer"
                >
                  Update Admin Password
                </button>
              </form>
            )}
          </main>
        </div>
      </div>
    </div>
  );
};
