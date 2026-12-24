import React, { useMemo, useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  PlusCircle,
  Search,
  ShieldCheck,
  Store,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  adminIssueCredentials,
  adminProvisionBranch,
  adminProvisionStore,
  adminResetEmployeeCredentials,
  adminRevokeEmployee,
  authenticatePlatformAdmin,
  updatePlatformAdminPassword,
} from '../core/retailStore';
import type { NexBillState, Tenant, UserRole } from '../core/types';
import { DesktopTitleBar } from './DesktopTitleBar';
import { NexBillBrand } from './NexBillBrand';

interface SuperAdminDashboardProps {
  state: NexBillState;
  onUpdateState: (next: NexBillState) => void;
}

export const SuperAdminDashboard: React.FC<SuperAdminDashboardProps> = ({
  state,
  onUpdateState,
}) => {
  const [adminAuthenticated, setAdminAuthenticated] = useState(false);
  const [adminTab, setAdminTab] = useState<'directory' | 'stores' | 'credentials' | 'security'>(
    'directory',
  );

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

  // Admin Security
  const [newAdminPass, setNewAdminPass] = useState('');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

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
      <div className="h-screen flex flex-col overflow-hidden bg-[#F6F3EE] text-[#0D1520] animate-page-enter">
        <DesktopTitleBar title="NexBill Admin Portal" />
        <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="min-h-full grid grid-cols-1 lg:grid-cols-12">
            {/* Left 50% Bright Editorial Admin Panel */}
            <div className="relative lg:col-span-6 p-8 sm:p-12 flex flex-col justify-between overflow-hidden bg-[#FAF8F5] border-b lg:border-b-0 lg:border-r border-[#0D1520]/8 min-h-[260px]">
              <img
                src="./assets/payments-executive-bg.jpg"
                alt="Store administration desk"
                loading="eager"
                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-28"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'linear-gradient(155deg, rgba(246,243,238,0.92) 0%, rgba(250,248,245,0.75) 55%, rgba(246,243,238,0.92) 100%)',
                }}
              />

              <div className="relative z-10 flex items-center justify-between">
                <NexBillBrand variant="full" theme="light" size="md" />
                <span className="rounded-md border border-[#B84A24]/30 bg-[#FFF7F2] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-widest text-[#B84A24]">
                  Standalone Admin
                </span>
              </div>

              <div className="relative z-10 max-w-md space-y-5 my-12">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#4E5968]">
                  Platform Control Plane
                </p>
                <h2 className="font-serif-editorial text-3xl sm:text-4xl font-normal leading-[1.12] text-[#0D1520]">
                  Create retail stores and issue{' '}
                  <span className="italic text-[#B84A24]">verified access.</span>
                </h2>
                <blockquote className="border-t border-[#0D1520]/10 pt-4">
                  <p className="font-serif-editorial italic text-base leading-relaxed text-[#0D1520]">
                    “Order at the root keeps every branch serene.”
                  </p>
                </blockquote>
              </div>

              <div className="relative z-10 flex items-center justify-between border-t border-[#0D1520]/8 pt-5 text-xs text-[#4E5968]">
                <span className="inline-flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#B84A24]" />
                  Isolated from store POS terminals
                </span>
                <span className="text-[11px] font-medium">Admin Portal</span>
              </div>
            </div>

            {/* Right 50% Clean Admin Sign-In */}
            <div className="lg:col-span-6 flex items-center justify-center p-6 sm:p-12 bg-[#FFFFFF]">
              <div className="w-full max-w-[390px] space-y-6">
                <div>
                  <h1 className="font-serif-editorial text-2xl sm:text-[1.85rem] font-normal text-[#0D1520]">
                    Admin Portal Sign In
                  </h1>
                  <p className="mt-1.5 text-xs text-[#4E5968]">
                    Create customer stores, add branches, and grant owner/cashier access.
                  </p>
                </div>

                {authError && (
                  <div className="rounded-md border border-[#efb9b9] bg-[#fdf2f2] px-3.5 py-2.5 text-xs font-semibold text-[#b91c1c]">
                    {authError}
                  </div>
                )}

                <form onSubmit={handleAdminSignIn} className="space-y-4">
                  <label className="block text-xs">
                    <span className="font-semibold text-[#0D1520]">Admin Email</span>
                    <div className="relative mt-1.5">
                      <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7C8796]" />
                      <input
                        type="email"
                        required
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        placeholder="superadmin@nexbill.app"
                        className="w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] py-2.5 pl-9.5 pr-3 text-xs font-medium text-[#0D1520] focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      />
                    </div>
                  </label>

                  <label className="block text-xs">
                    <span className="font-semibold text-[#0D1520]">Admin Password</span>
                    <div className="relative mt-1.5">
                      <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7C8796]" />
                      <input
                        type={showAdminPass ? 'text' : 'password'}
                        required
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="Enter Admin password"
                        className="w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] py-2.5 pl-9.5 pr-9 text-xs text-[#0D1520] focus:border-[#B84A24] focus:bg-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAdminPass((v) => !v)}
                        aria-label="Toggle admin password visibility"
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#7C8796] hover:text-[#0D1520] cursor-pointer"
                      >
                        {showAdminPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </label>

                  <button
                    type="submit"
                    className="btn-terracotta w-full rounded-md py-3 text-xs font-semibold cursor-pointer"
                  >
                    Enter Admin Portal
                  </button>
                </form>

                <div className="rounded-lg border border-[#e6dcd2] bg-[#FAF8F5] px-4 py-3 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#0D1520]">Demo Admin Credentials</span>
                    <button
                      type="button"
                      onClick={() => {
                        setLoginEmail(state.platformAdmin?.email ?? 'superadmin@nexbill.app');
                        setLoginPassword(state.platformAdmin?.password ?? 'NexAdmin@2026');
                        setAuthError(null);
                      }}
                      className="rounded border border-[#B84A24]/30 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#B84A24] hover:bg-[#B84A24] hover:text-white transition-colors cursor-pointer"
                    >
                      Fill Admin Credentials
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-num text-[11px] text-[#4E5968]">
                    <span>
                      Email:{' '}
                      <strong className="text-[#0D1520]">
                        {state.platformAdmin?.email ?? 'superadmin@nexbill.app'}
                      </strong>
                    </span>
                    <span>
                      Pass:{' '}
                      <strong className="text-[#0D1520]">
                        {state.platformAdmin?.password ?? 'NexAdmin@2026'}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-[#F6F3EE] text-[#0D1520] animate-page-enter">
      <DesktopTitleBar title="NexBill Admin Portal" />

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="min-h-full flex flex-col">
          {/* Light Admin Header */}
          <header
            className="sticky top-0 z-20 bg-[#FAF8F5]/95 backdrop-blur-md px-6 py-3.5 md:px-10"
            style={{ borderBottom: '1px solid rgba(13, 21, 32, 0.06)' }}
          >
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-4">
                <NexBillBrand variant="compact" theme="light" size="sm" />
                <span className="border-l border-[#0D1520]/12 pl-4 font-mono-num text-[11px] font-semibold uppercase tracking-wider text-[#B84A24]">
                  Standalone Admin Portal
                </span>
              </div>

              <button
                type="button"
                onClick={() => setAdminAuthenticated(false)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#0D1520]/12 bg-white px-3.5 py-2 text-xs font-semibold text-[#0D1520] hover:border-[#B84A24] cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5 text-[#B84A24]" />
                Sign Out
              </button>
            </div>
          </header>

          <main className="mx-auto w-full max-w-7xl px-6 py-8 md:px-10 space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#0D1520]/8 pb-5">
              <div>
                <p className="font-mono-num text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B84A24]">
                  {state.platformAdmin?.email ?? 'superadmin@nexbill.app'}
                </p>
                <h1 className="mt-1 font-serif-editorial text-2xl sm:text-3xl font-normal text-[#0D1520]">
                  Stores, Branches &amp; Access Provisioning
                </h1>
              </div>

              <div className="flex flex-wrap gap-1 border border-[#0D1520]/10 rounded-md bg-[#EFECE6] p-1">
                {[
                  { id: 'directory' as const, label: `Directory (${state.tenants.length})` },
                  { id: 'stores' as const, label: 'Create Store & Branch' },
                  { id: 'credentials' as const, label: `Grant Access (${state.employees.length})` },
                  { id: 'security' as const, label: 'Admin Security' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setAdminTab(t.id)}
                    className={`rounded px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      adminTab === t.id
                        ? 'bg-white text-[#0D1520] shadow-xs'
                        : 'text-[#4E5968] hover:text-[#0D1520]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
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
                    className="btn-navy w-full rounded-md py-2.5 text-xs font-semibold disabled:opacity-40 cursor-pointer"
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
                                  className="btn-navy rounded px-3 py-1.5 text-[11px] font-semibold cursor-pointer"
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
