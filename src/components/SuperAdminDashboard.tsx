import React, { useEffect, useMemo, useState } from 'react';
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
  RefreshCw,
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
} from '../core/retailStore';
import {
  changeAdminPasswordServerOrDesktop,
  fetchAuthDirectory,
  getAuthToken,
  loginAdminServerOrDesktop,
  logoutServerOrDesktop,
  verifySessionServerOrDesktop,
} from '../core/authClient';
import type { NexBillState, Tenant, UserRole } from '../core/types';
import { DesktopTitleBar } from './DesktopTitleBar';
import { NexBillBrand } from './NexBillBrand';

const ADMIN_TAB_KEY = 'nexbill_admin_active_tab_v2';
type AdminTabId = 'directory' | 'stores' | 'credentials' | 'security';

function readSavedAdminTab(): AdminTabId {
  if (typeof window === 'undefined') return 'directory';
  try {
    const val = window.localStorage.getItem(ADMIN_TAB_KEY);
    const validTabs: AdminTabId[] = ['directory', 'stores', 'credentials', 'security'];
    return val && validTabs.includes(val as AdminTabId) ? (val as AdminTabId) : 'directory';
  } catch {
    return 'directory';
  }
}

interface SuperAdminDashboardProps {
  state: NexBillState;
  onUpdateState: (next: NexBillState) => void;
  onSaveStateAsync?: (next: NexBillState) => Promise<{ ok: boolean; error?: string }>;
  onApplyAuthenticatedState?: (next: NexBillState) => void;
  onClearWorkspace?: () => void;
  onRefreshState?: () => Promise<NexBillState | null>;
}

export const SuperAdminDashboard: React.FC<SuperAdminDashboardProps> = ({
  state,
  onUpdateState,
  onSaveStateAsync,
  onApplyAuthenticatedState,
  onClearWorkspace,
}) => {
  const [adminAuthenticated, setAdminAuthenticated] = useState(
    () => Boolean(getAuthToken('admin')),
  );
  const [verifyingAdmin, setVerifyingAdmin] = useState(() => Boolean(getAuthToken('admin')));
  const [adminTab, setAdminTab] = useState<AdminTabId>(() => readSavedAdminTab());
  const [dirCounts, setDirCounts] = useState({
    storesCount: 0,
    branchesCount: 0,
    staffCount: 0,
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(ADMIN_TAB_KEY, adminTab);
    } catch {
      // ignore
    }
  }, [adminTab]);

  useEffect(() => {
    let cancelled = false;
    const token = getAuthToken('admin');
    if (!token) {
      setAdminAuthenticated(false);
      setVerifyingAdmin(false);
      void fetchAuthDirectory('admin', true).then((dir) => {
        if (!cancelled && dir.ok) {
          setDirCounts({
            storesCount: dir.storesCount ?? 0,
            branchesCount: dir.branchesCount ?? 0,
            staffCount: dir.staffCount ?? 0,
          });
        }
      });
      return () => {
        cancelled = true;
      };
    }

    void verifySessionServerOrDesktop('admin').then((res) => {
      if (cancelled) return;
      setVerifyingAdmin(false);
      if (res.ok) {
        setAdminAuthenticated(true);
        if (res.state) {
          onApplyAuthenticatedState?.(res.state);
        }
      } else {
        setAdminAuthenticated(false);
        onClearWorkspace?.();
      }
    });

    return () => {
      cancelled = true;
    };
  }, [onApplyAuthenticatedState, onClearWorkspace]);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [isAdminSigningIn, setIsAdminSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [dirSearch, setDirSearch] = useState('');

  // Provision Store + Optional Immediate Owner Login
  const [bizName, setBizName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [gstin, setGstin] = useState('');
  const [city, setCity] = useState('');
  const [plan, setPlan] = useState<Tenant['plan']>('MULTI_BRANCH_SAAS');
  const [operatingMode, setOperatingMode] = useState<NonNullable<Tenant['operatingMode']>>('STORE');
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
  const [inlineResetError, setInlineResetError] = useState<string | null>(null);
  const [isSavingReset, setIsSavingReset] = useState(false);
  const [isSavingAdminAction, setIsSavingAdminAction] = useState(false);

  // Admin Security State
  const [currentAdminPass, setCurrentAdminPass] = useState('');
  const [newAdminPass, setNewAdminPass] = useState('');
  const [isUpdatingAdminPass, setIsUpdatingAdminPass] = useState(false);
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

  const handleAdminSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsAdminSigningIn(true);
    setAuthError(null);
    try {
      const res = await loginAdminServerOrDesktop({
        email: loginEmail,
        password: loginPassword,
      });
      if (!res.ok) {
        setAuthError(res.error ?? 'Authentication failed.');
        return;
      }
      setLoginPassword('');
      setAuthError(null);
      if (res.state) {
        onApplyAuthenticatedState?.(res.state);
      }
      setAdminAuthenticated(true);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to reach Admin authentication service.');
    } finally {
      setIsAdminSigningIn(false);
    }
  };

  const handleProvisionStore = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOwnerPass = ownerPassword.trim();
    const cleanOwnerPin = ownerPin.trim();
    const res = adminProvisionStore(state, {
      businessName: bizName,
      legalName,
      gstin,
      city,
      plan,
      operatingMode,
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
    let ownerFailedMsg: string | null = null;

    if (includeInitialOwner && ownerName.trim()) {
      const credRes = adminIssueCredentials(nextState, {
        tenantId: res.tenant.id,
        branchId: res.branch.id,
        name: ownerName,
        role: 'OWNER',
        email: ownerEmail,
        password: cleanOwnerPass,
        shiftPin: cleanOwnerPin,
        maxDiscountPct: 35,
        openingFloatPaise: 0,
      });
      if (!credRes.ok) {
        ownerFailedMsg = credRes.error ?? 'Could not issue owner access.';
      } else {
        nextState = credRes.state;
        issuedOwnerMsg = ` and issued Owner access for ${ownerName.trim()}`;
      }
    }

    setIsSavingAdminAction(true);
    try {
      const saved = await persistAdminState(nextState);
      if (!saved.ok) {
        setNotice({ type: 'err', text: saved.error ?? 'Failed to persist store to server.' });
        return;
      }

      setCredStoreId(res.tenant.id);
      setCredBranchId(res.branch.id);
      setBranchStoreId(res.tenant.id);

      if (ownerFailedMsg) {
        setNotice({
          type: 'err',
          text: `Store "${res.tenant.name}" was created, but owner access failed: ${ownerFailedMsg}`,
        });
        setAdminTab('credentials');
        return;
      }

      if (includeInitialOwner && ownerName.trim()) {
        setLastIssuedCard({
          store: res.tenant.name,
          branch: `${res.branch.code} · ${res.branch.name}`,
          name: ownerName.trim(),
          role: 'OWNER',
          email: ownerEmail.trim() || undefined,
          password: ownerEmail.trim() ? cleanOwnerPass : undefined,
          pin: cleanOwnerPin,
        });
      }

      setNotice({
        type: 'ok',
        text: `Saved store "${res.tenant.name}" (${res.branch.code})${issuedOwnerMsg}.`,
      });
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
    } finally {
      setIsSavingAdminAction(false);
    }
  };

  const handleAddBranch = async (e: React.FormEvent) => {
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
    setIsSavingAdminAction(true);
    try {
      const saved = await persistAdminState(res.state);
      if (!saved.ok) {
        setNotice({ type: 'err', text: saved.error ?? 'Failed to save new branch.' });
        return;
      }
      setNotice({ type: 'ok', text: `Saved branch "${res.branch?.name}" (${res.branch?.code}).` });
      setBrName('');
      setBrCode('');
      setBrAddress('');
    } finally {
      setIsSavingAdminAction(false);
    }
  };

  const activeCredStoreId = state.tenants.some((t) => t.id === credStoreId)
    ? credStoreId
    : state.tenants[0]?.id ?? '';
  const branchesForCredStore = state.branches.filter((b) => b.tenantId === activeCredStoreId);
  const activeCredBranchId = branchesForCredStore.some((b) => b.id === credBranchId)
    ? credBranchId
    : branchesForCredStore[0]?.id ?? '';

  const handleIssueCredential = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanStaffPass = staffPassword.trim();
    const cleanStaffPin = staffPin.trim();
    const targetStore = state.tenants.find((t) => t.id === activeCredStoreId);
    const targetBranch = state.branches.find((b) => b.id === activeCredBranchId);
    const res = adminIssueCredentials(state, {
      tenantId: activeCredStoreId,
      branchId: activeCredBranchId,
      name: staffName,
      role: staffRole,
      email: staffEmail,
      password: cleanStaffPass,
      shiftPin: cleanStaffPin,
      maxDiscountPct: staffMaxDiscount,
      openingFloatPaise: Math.round(Number(staffFloatRupees || 0) * 100),
    });
    if (!res.ok) {
      setNotice({ type: 'err', text: res.error ?? 'Could not issue credentials.' });
      return;
    }
    setIsSavingAdminAction(true);
    try {
      const saved = await persistAdminState(res.state);
      if (!saved.ok) {
        setNotice({ type: 'err', text: saved.error ?? 'Failed to persist issued credentials.' });
        return;
      }
      setLastIssuedCard({
        store: targetStore?.name ?? '',
        branch: targetBranch ? `${targetBranch.code} · ${targetBranch.name}` : '',
        name: res.employee?.name ?? staffName,
        role: staffRole,
        email: staffEmail.trim() || undefined,
        password: staffEmail.trim() ? cleanStaffPass : undefined,
        pin: cleanStaffPin,
      });
      setCopiedSlip(false);
      setNotice({
        type: 'ok',
        text: `Saved & encrypted ${res.employee?.role} access for ${res.employee?.name}. Ready to sign in immediately.`,
      });
      setStaffName('');
      setStaffEmail('');
      setStaffPassword('');
      setStaffPin('');
      setStaffFloatRupees('');
    } finally {
      setIsSavingAdminAction(false);
    }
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

  const persistAdminState = async (nextState: NexBillState): Promise<{ ok: boolean; error?: string }> => {
    if (onSaveStateAsync) {
      return onSaveStateAsync(nextState);
    }
    onUpdateState(nextState);
    return { ok: true };
  };

  const handleSaveReset = async (employeeId: string) => {
    setInlineResetError(null);
    const res = adminResetEmployeeCredentials(state, {
      employeeId,
      password: resetPassword || undefined,
      shiftPin: resetPin || undefined,
      role: resetRole,
    });
    if (!res.ok) {
      const msg = res.error ?? 'Could not update credentials.';
      setInlineResetError(msg);
      setNotice({ type: 'err', text: msg });
      return;
    }
    setIsSavingReset(true);
    try {
      const saved = await persistAdminState(res.state);
      if (!saved.ok) {
        const msg = saved.error ?? 'Failed to save credentials to store server.';
        setInlineResetError(msg);
        setNotice({ type: 'err', text: msg });
        return;
      }
      setEditingEmpId(null);
      setResetPassword('');
      setResetPin('');
      setInlineResetError(null);
      setNotice({
        type: 'ok',
        text: `Saved & encrypted new credentials for ${res.employee?.name}. You can sign in on the Main Portal immediately.`,
      });
    } finally {
      setIsSavingReset(false);
    }
  };

  const handleRevoke = async (employeeId: string, name: string) => {
    const res = adminRevokeEmployee(state, employeeId);
    if (!res.ok) {
      setNotice({ type: 'err', text: res.error ?? 'Could not revoke access.' });
      return;
    }
    setIsSavingAdminAction(true);
    try {
      const saved = await persistAdminState(res.state);
      if (!saved.ok) {
        setNotice({ type: 'err', text: saved.error ?? 'Failed to revoke account on server.' });
        return;
      }
      setNotice({ type: 'ok', text: `Revoked access for ${name}.` });
    } finally {
      setIsSavingAdminAction(false);
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsUpdatingAdminPass(true);
    try {
      const res = await changeAdminPasswordServerOrDesktop(currentAdminPass, newAdminPass.trim());
      if (!res.ok) {
        setNotice({ type: 'err', text: res.error ?? 'Could not update password.' });
        return;
      }
      if (res.state) {
        onApplyAuthenticatedState?.(res.state);
      }
      setCurrentAdminPass('');
      setNewAdminPass('');
      setNotice({
        type: 'ok',
        text: 'Platform Super Admin password updated and encrypted with scrypt.',
      });
    } finally {
      setIsUpdatingAdminPass(false);
    }
  };

  const handleAdminSignOut = async () => {
    await logoutServerOrDesktop('admin');
    setLastIssuedCard(null);
    setCurrentAdminPass('');
    setNewAdminPass('');
    onClearWorkspace?.();
    setAdminAuthenticated(false);
  };

  if (verifyingAdmin) {
    return (
      <div className="min-h-[100dvh] lg:h-[100dvh] flex flex-col bg-[#FCFAF7] text-[#0A1428]">
        <DesktopTitleBar title="NexBill Admin Portal" />
        <div className="flex-1 flex flex-col items-center justify-center gap-4">
          <NexBillBrand variant="full" theme="light" size="md" />
          <div className="inline-flex items-center gap-2 rounded-full border border-[#F2CDB3] bg-white px-4 py-1.5 text-xs font-semibold text-[#C2440F] shadow-2xs">
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            Verifying encrypted Admin session...
          </div>
        </div>
      </div>
    );
  }

  if (!adminAuthenticated) {
    return (
      <div className="min-h-[100dvh] lg:h-[100dvh] flex flex-col lg:overflow-hidden bg-[#FCFAF7] text-[#0A1428] animate-page-enter">
        <DesktopTitleBar title="NexBill Admin Portal" />
        <div className="nex-scroll-touch flex-1 min-h-0 overflow-y-auto">
          <div className="min-h-full grid grid-cols-1 lg:grid-cols-12">
            {/* Left 6 Cols: Sunlit Cream Arch Gallery Showcase */}
            <div className="relative lg:col-span-6 p-5 sm:p-11 flex flex-col justify-between overflow-hidden bg-[#FAF4EC] text-[#0A1428] border-b lg:border-b-0 lg:border-r border-[#EBE3D8] min-h-[260px]">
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
                        {dirCounts.storesCount}
                      </p>
                      <p className="text-[10px] font-medium text-[#47526B]">Stores</p>
                    </div>
                    <div className="rounded-xl bg-[#FAF6F0] px-2 py-2.5 border border-[#EBE3D8]">
                      <p className="font-mono-num text-lg font-bold text-[#0A1428]">
                        {dirCounts.branchesCount}
                      </p>
                      <p className="text-[10px] font-medium text-[#47526B]">Branches</p>
                    </div>
                    <div className="rounded-xl bg-[#FAF6F0] px-2 py-2.5 border border-[#EBE3D8]">
                      <p className="font-mono-num text-lg font-bold text-[#C2440F]">
                        {dirCounts.staffCount}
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
                    <div className="rounded-xl border border-[#efb9b9] bg-[#fdf2f2] px-3.5 py-2.5 text-xs font-semibold text-[#b91c1c] space-y-1.5">
                      <p>{authError}</p>
                      <p className="text-[11px] font-normal text-[#7f1d1d]">
                        Forgot the Admin password? Run{' '}
                        <code className="rounded bg-white/80 px-1 py-0.5 font-mono-num">
                          npm run admin:reset
                        </code>{' '}
                        in your NexBill folder to set a new scrypt-encrypted password safely.
                      </p>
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
                      disabled={isAdminSigningIn}
                      className="btn-terracotta w-full rounded-xl py-3 text-xs font-semibold cursor-pointer disabled:opacity-70"
                    >
                      {isAdminSigningIn ? 'Verifying Credentials...' : 'Enter Admin Portal'}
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
    <div className="min-h-[100dvh] lg:h-[100dvh] flex flex-col lg:overflow-hidden bg-[#FCFAF7] text-[#0A1428] animate-page-enter">
      <DesktopTitleBar title="NexBill Admin Portal" />

      <div className="nex-scroll-touch flex-1 min-h-0 overflow-y-auto">
        <div className="min-h-full flex flex-col">
          {/* Crisp White & Burnt Orange Admin Header */}
          <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md text-[#0A1428] px-4 py-3 sm:px-6 sm:py-3.5 md:px-10 border-b border-[#EBE3D8]">
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 sm:gap-3">
              <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
                <NexBillBrand variant="compact" theme="light" size="sm" />
                <span className="hidden sm:inline border-l border-[#EBE3D8] pl-4 font-mono-num text-[11px] font-semibold uppercase tracking-wider text-[#C2440F] truncate">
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
                  onClick={() => void handleAdminSignOut()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#EBE3D8] bg-white px-3.5 py-2 text-xs font-semibold text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F] transition-colors cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5 text-[#C2440F]" />
                  Sign Out
                </button>
              </div>
            </div>
          </header>

          <main className="mx-auto w-full max-w-7xl px-3.5 py-5 sm:px-6 sm:py-8 md:px-10 space-y-5 sm:space-y-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <div className="nex-sheen-card relative overflow-hidden nex-panel bg-gradient-to-br from-[#FFFCF8] via-white to-[#FFF1E4] border-l-4 border-l-[#C2440F] p-4 sm:p-6 md:p-7 flex flex-col lg:flex-row lg:items-end justify-between gap-4 shadow-[0_18px_40px_-24px_rgba(10,20,40,0.18)] animate-kpi-rise">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-20 -top-24 h-60 w-60 rounded-full bg-[#C2440F]/[0.09] blur-3xl animate-ambient-drift"
              />
              <div className="relative">
                <div className="inline-flex items-center gap-2 rounded-full border border-[#F2CDB3] bg-white/90 px-3 py-0.5 shadow-2xs">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#157f5c] animate-pulse" />
                  <p className="font-mono-num text-[10.5px] font-bold uppercase tracking-[0.16em] text-[#C2440F]">
                    {state.platformAdmin?.email ?? 'superadmin@nexbill.app'}
                  </p>
                </div>
                <h1 className="mt-1.5 font-serif-editorial text-2xl sm:text-3xl font-normal tracking-tight text-[#0A1428]">
                  Stores, Branches &amp; <span className="italic text-[#C2440F]">Access Provisioning</span>
                </h1>
              </div>

              <div className="nex-no-scrollbar nex-scroll-touch relative w-full lg:w-auto flex items-center gap-1 overflow-x-auto border border-[#EBE3D8] rounded-xl bg-[#FAF6F0] p-1 shadow-2xs">
                {[
                  { id: 'directory' as const, label: `Directory (${state.tenants.length})` },
                  { id: 'stores' as const, label: 'Create Store & Branch' },
                  { id: 'credentials' as const, label: `Grant Access (${state.employees.length})` },
                  { id: 'security' as const, label: 'Admin Security' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setLastIssuedCard(null);
                      setAdminTab(t.id);
                    }}
                    className={`nex-press shrink-0 inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 sm:py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                      adminTab === t.id
                        ? 'bg-gradient-to-r from-[#C2440F] to-[#D9531B] text-white shadow-xs'
                        : 'text-[#47526B] hover:text-[#0A1428]'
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
                  <div className="nex-sheen-card nex-kpi-lift nex-panel p-5 animate-kpi-rise stagger-1">
                    <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#4E5968]">
                      Active Stores
                    </span>
                    <p className="mt-2 font-mono-num text-3xl font-extrabold text-[#0D1520]">
                      {state.tenants.length}
                    </p>
                  </div>
                  <div className="nex-sheen-card nex-kpi-lift nex-panel p-5 animate-kpi-rise stagger-2">
                    <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#4E5968]">
                      Branch Locations
                    </span>
                    <p className="mt-2 font-mono-num text-3xl font-extrabold text-[#C2440F]">
                      {state.branches.length}
                    </p>
                  </div>
                  <div className="nex-sheen-card nex-kpi-lift nex-panel p-5 animate-kpi-rise stagger-3">
                    <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#4E5968]">
                      Authorized Staff Accounts
                    </span>
                    <p className="mt-2 font-mono-num text-3xl font-extrabold text-[#0D1520]">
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
                          <div key={t.id} className="nex-sheen-card nex-interactive-card nex-panel p-5 space-y-4 animate-kpi-rise">
                            <div className="flex items-start justify-between gap-2 border-b border-[#0D1520]/8 pb-3">
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="font-display text-base font-bold text-[#0D1520]">
                                    {t.name}
                                  </h3>
                                  <span className="rounded-full border border-[#F2CDB3] bg-[#FFF4EC] px-2.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-[#C2440F]">
                                    {(t.operatingMode ?? 'STORE').replace('_', ' ')}
                                  </span>
                                </div>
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
                  onSubmit={(e) => void handleProvisionStore(e)}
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

                  <div className="space-y-2 border-t border-[#0D1520]/8 pt-4">
                    <span className="block text-xs font-semibold text-[#0D1520]">
                      Operating Mode *
                    </span>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 text-xs">
                      {[
                        {
                          id: 'STORE' as const,
                          title: 'Store',
                          desc: 'Full supermarket & retail: Billing, Stock, Out of Stock, Damaged, Refunds & Dashboard.',
                        },
                        {
                          id: 'KIOSK' as const,
                          title: 'Kiosk',
                          desc: 'Express counter mode: Fast Billing, Quick Menu & Items, Out of Stock, Bills & Dashboard.',
                        },
                        {
                          id: 'DARK_STORE' as const,
                          title: 'Dark Store',
                          desc: 'Fulfillment micro-warehouse: Dispatch & Picking, Warehouse Stock, Damaged, Returns & Analytics.',
                        },
                      ].map((mode) => {
                        const active = operatingMode === mode.id;
                        return (
                          <button
                            key={mode.id}
                            type="button"
                            onClick={() => setOperatingMode(mode.id)}
                            className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                              active
                                ? 'border-[#C2440F] bg-[#FFF4EC] shadow-xs ring-1 ring-[#C2440F]/30'
                                : 'border-[#0D1520]/12 bg-[#FAF8F5] hover:border-[#C2440F]/50 hover:bg-white'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`font-bold ${active ? 'text-[#C2440F]' : 'text-[#0D1520]'}`}
                              >
                                {mode.title}
                              </span>
                              <span
                                className={`h-2.5 w-2.5 rounded-full ${
                                  active ? 'bg-[#C2440F]' : 'border border-[#0D1520]/25 bg-white'
                                }`}
                              />
                            </div>
                            <p className="mt-1 text-[11px] leading-snug text-[#4E5968]">
                              {mode.desc}
                            </p>
                          </button>
                        );
                      })}
                    </div>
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
                    disabled={isSavingAdminAction}
                    className="btn-terracotta w-full rounded-md py-2.5 text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {isSavingAdminAction
                      ? 'Saving & Encrypting Store...'
                      : includeInitialOwner
                        ? 'Create Store, Branch & Issue Owner Access'
                        : 'Create Store & Branch'}
                  </button>
                </form>

                <form
                  onSubmit={(e) => void handleAddBranch(e)}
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
                    disabled={state.tenants.length === 0 || isSavingAdminAction}
                    className="w-full rounded-md border border-[#C2440F] bg-[#FFF4EC] py-2.5 text-xs font-semibold text-[#C2440F] hover:bg-[#C2440F] hover:text-white transition-colors disabled:opacity-40 cursor-pointer"
                  >
                    {isSavingAdminAction ? 'Saving Branch...' : 'Add Store Branch'}
                  </button>
                </form>
              </div>
            )}

            {adminTab === 'credentials' && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 animate-card-enter">
                <form
                  onSubmit={(e) => void handleIssueCredential(e)}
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
                    disabled={state.tenants.length === 0 || isSavingAdminAction}
                    className="btn-terracotta w-full rounded-md py-2.5 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    <KeyRound className="inline h-3.5 w-3.5 mr-1.5" />
                    {isSavingAdminAction ? 'Saving & Encrypting Access...' : 'Issue Login Access'}
                  </button>
                </form>

                <div className="nex-panel p-6 lg:col-span-6 space-y-4">
                  {lastIssuedCard && (
                    <div className="rounded-md border border-[#B84A24]/30 bg-[#FFF7F2] p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-mono-num text-[11px] font-bold uppercase tracking-wider text-[#B84A24]">
                          One-Time Access Slip (Share &amp; Dismiss)
                        </p>
                        <div className="flex items-center gap-1.5">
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
                          <button
                            type="button"
                            onClick={() => setLastIssuedCard(null)}
                            className="inline-flex items-center rounded border border-[#EBE3D8] bg-white px-2 py-1 text-[11px] font-semibold text-[#47526B] hover:border-[#C2440F] hover:text-[#C2440F] cursor-pointer"
                          >
                            Hide
                          </button>
                        </div>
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
                                    setInlineResetError(null);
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
                                  disabled={isSavingAdminAction}
                                  onClick={() => void handleRevoke(emp.id, emp.name)}
                                  title="Revoke access"
                                  className="text-[#7C8796] hover:text-[#b91c1c] cursor-pointer disabled:opacity-40"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            <p className="text-[#4E5968]">
                              {store?.name} · {br?.code} ({br?.name})
                            </p>
                            <p className="font-mono-num text-[11px] text-[#0D1520]">
                              {emp.email
                                ? `${emp.email} (${
                                    emp.hasPassword || emp.password ? 'Password Encrypted' : 'Password NOT SET — reset via Edit Access'
                                  }) · `
                                : 'Counter PIN only · '}
                              PIN:{' '}
                              {emp.hasShiftPin || emp.shiftPin ? (
                                'Encrypted (scrypt / PBKDF2)'
                              ) : (
                                <span className="font-semibold text-[#B84A24]">Not set</span>
                              )}
                            </p>

                            {isEditing && (
                              <div className="rounded border border-[#0D1520]/10 bg-[#FAF8F5] p-3 space-y-2.5">
                                {inlineResetError && (
                                  <div className="rounded border border-[#efb9b9] bg-[#fdf2f2] px-3 py-2 text-[11px] font-semibold text-[#b91c1c]">
                                    {inlineResetError}
                                  </div>
                                )}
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
                                    placeholder="New password (6+ chars)"
                                    className="rounded border border-[#0D1520]/15 bg-white px-2 py-1.5 text-xs"
                                  />
                                  <input
                                    type="password"
                                    value={resetPin}
                                    onChange={(e) => setResetPin(e.target.value)}
                                    placeholder="New Shift PIN (optional)"
                                    className="rounded border border-[#0D1520]/15 bg-white px-2 py-1.5 font-mono-num text-xs"
                                  />
                                </div>
                                <button
                                  type="button"
                                  disabled={isSavingReset}
                                  onClick={() => void handleSaveReset(emp.id)}
                                  className="btn-burnt rounded px-3 py-1.5 text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                                >
                                  {isSavingReset ? 'Saving & Encrypting...' : 'Save Updated Access'}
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
                    Current Admin Password
                  </span>
                  <input
                    type="password"
                    required
                    value={currentAdminPass}
                    onChange={(e) => setCurrentAdminPass(e.target.value)}
                    placeholder="Verify current password"
                    className="mt-1 w-full rounded-md border border-[#0D1520]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-xs focus:border-[#B84A24] focus:bg-white focus:outline-none"
                  />
                </label>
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
                  disabled={isUpdatingAdminPass}
                  className="btn-terracotta rounded-md px-5 py-2.5 text-xs font-semibold cursor-pointer disabled:opacity-70"
                >
                  {isUpdatingAdminPass ? 'Encrypting & Updating...' : 'Update Admin Password'}
                </button>
              </form>
            )}
          </main>
        </div>
      </div>
    </div>
  );
};
