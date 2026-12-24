import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  ShoppingCart,
} from 'lucide-react';
import { authenticatePortalLogin } from '../core/retailStore';
import { DEMO_BRANCH_ID, DEMO_CREDENTIALS } from '../core/seedData';
import type { NexBillState } from '../core/types';
import { DesktopTitleBar } from './DesktopTitleBar';
import { NexBillBrand } from './NexBillBrand';

interface LoginPortalProps {
  state: NexBillState;
  onBackHome: () => void;
  onUpdateState: (next: NexBillState) => void;
  onRefreshStore?: () => Promise<NexBillState | null>;
  onEnterWorkspace: (destination: 'overview' | 'pos') => void;
}

export const LoginPortal: React.FC<LoginPortalProps> = ({
  state,
  onBackHome,
  onUpdateState,
  onRefreshStore,
  onEnterWorkspace,
}) => {
  const [loginMode, setLoginMode] = useState<'PORTAL' | 'POS'>('PORTAL');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [selectedBranchId, setSelectedBranchId] = useState(
    state.activeBranchId || state.branches[0]?.id || '',
  );
  const [selectedCounterId, setSelectedCounterId] = useState(state.activeCounterId || 'CTR-01');
  const [shiftPin, setShiftPin] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isRefreshingDir, setIsRefreshingDir] = useState(false);

  const hasProvisionedStores = state.tenants.length > 0 && state.employees.length > 0;

  useEffect(() => {
    void onRefreshStore?.();
  }, [onRefreshStore]);

  useEffect(() => {
    if (state.branches.length > 0 && !state.branches.some((b) => b.id === selectedBranchId)) {
      setSelectedBranchId(state.activeBranchId || state.branches[0].id);
    }
  }, [state.activeBranchId, state.branches, selectedBranchId]);

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSigningIn(true);
    setErrorMsg(null);
    try {
      const latestState = (await onRefreshStore?.()) ?? state;
      const effectiveBranchId = selectedBranchId || latestState.branches[0]?.id;
      const res = authenticatePortalLogin(latestState, {
        mode: loginMode,
        email,
        password,
        branchId: effectiveBranchId,
        counterId: selectedCounterId,
        shiftPin,
      });
      if (!res.ok) {
        setErrorMsg(res.error ?? 'Authentication failed.');
        return;
      }
      setErrorMsg(null);
      onUpdateState(res.state);
      const isDemoUser = res.employee?.email?.toLowerCase() === DEMO_CREDENTIALS.email;
      onEnterWorkspace(loginMode === 'POS' || isDemoUser ? 'pos' : 'overview');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleUseDemoAccount = async (autoEnterPos: boolean) => {
    setLoginMode('PORTAL');
    setEmail(DEMO_CREDENTIALS.username);
    setPassword(DEMO_CREDENTIALS.password);
    setErrorMsg(null);
    if (!autoEnterPos) return;
    setIsSigningIn(true);
    try {
      const latestState = (await onRefreshStore?.()) ?? state;
      const res = authenticatePortalLogin(latestState, {
        mode: 'PORTAL',
        email: DEMO_CREDENTIALS.username,
        password: DEMO_CREDENTIALS.password,
        branchId: DEMO_BRANCH_ID,
      });
      if (res.ok) {
        onUpdateState(res.state);
        onEnterWorkspace('pos');
      } else {
        setErrorMsg(res.error ?? 'Demo sign-in unavailable.');
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-[#F6F3EE] text-[#0D1520] animate-page-enter">
      <DesktopTitleBar title="NexBill Retail OS — Sign In" />

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="min-h-full grid grid-cols-1 lg:grid-cols-12">
          {/* Left 50% Bright Editorial Retail Panel */}
          <div className="relative lg:col-span-6 p-8 sm:p-12 flex flex-col justify-between overflow-hidden bg-[#FAF8F5] border-b lg:border-b-0 lg:border-r border-[#0D1520]/8 min-h-[260px]">
            <img
              src="./assets/hero-retail-bg.jpg"
              alt="Sunlit retail store floor"
              loading="eager"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-30"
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
              <button
                type="button"
                onClick={onBackHome}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#0D1520]/14 bg-white px-3.5 py-2 text-xs font-semibold text-[#0D1520] hover:border-[#B84A24] hover:text-[#B84A24] transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Home
              </button>
            </div>

            <div className="relative z-10 max-w-md space-y-5 my-12">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#4E5968]">
                Store &amp; Counter Access
              </p>
              <h2 className="font-serif-editorial text-3xl sm:text-4xl font-normal leading-[1.12] text-[#0D1520]">
                Disciplined retail control across{' '}
                <span className="italic text-[#B84A24]">every counter.</span>
              </h2>
              <blockquote className="border-t border-[#0D1520]/10 pt-4">
                <p className="font-serif-editorial italic text-base leading-relaxed text-[#0D1520]">
                  “Let the wires sleep if they must — a true merchant never pauses the till.”
                </p>
              </blockquote>
            </div>

            <div className="relative z-10 flex items-center justify-between border-t border-[#0D1520]/8 pt-5 text-xs text-[#4E5968]">
              <span className="inline-flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#B84A24]" />
                Authorized store accounts only
              </span>
              <span className="text-[11px] font-medium">NexBill Retail OS</span>
            </div>
          </div>

          {/* Right 50% Clean Sign-In Form */}
          <div className="lg:col-span-6 flex items-center justify-center p-6 sm:p-12 bg-[#FFFFFF]">
            <div className="w-full max-w-[390px] space-y-7">
              <div>
                <h1 className="font-serif-editorial text-2xl sm:text-[1.85rem] font-normal text-[#0D1520]">
                  Sign in to your store
                </h1>
                <p className="mt-1.5 text-xs text-[#4E5968]">
                  Choose Portal Access or Counter Terminal to enter your workspace.
                </p>
              </div>

              <div className="grid grid-cols-2 border-b border-[#0D1520]/8">
                <button
                  type="button"
                  onClick={() => {
                    setLoginMode('PORTAL');
                    setErrorMsg(null);
                    setShowSecret(false);
                  }}
                  className={`inline-flex items-center justify-center gap-2 pb-3 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                    loginMode === 'PORTAL'
                      ? 'border-[#B84A24] text-[#B84A24]'
                      : 'border-transparent text-[#4E5968] hover:text-[#0D1520]'
                  }`}
                >
                  <Building2 className="h-3.5 w-3.5" />
                  Manager &amp; Owner
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLoginMode('POS');
                    setErrorMsg(null);
                    setShowSecret(false);
                  }}
                  className={`inline-flex items-center justify-center gap-2 pb-3 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                    loginMode === 'POS'
                      ? 'border-[#B84A24] text-[#B84A24]'
                      : 'border-transparent text-[#4E5968] hover:text-[#0D1520]'
                  }`}
                >
                  <ShoppingCart className="h-3.5 w-3.5" />
                  Cashier Counter
                </button>
              </div>

              {!hasProvisionedStores && (
                <div className="rounded-lg border border-[#edd5c1] bg-[#fffaf5] px-4 py-3 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-[#993407]">Awaiting store setup</p>
                    <button
                      type="button"
                      disabled={isRefreshingDir}
                      onClick={() => {
                        setIsRefreshingDir(true);
                        void Promise.resolve(onRefreshStore?.()).finally(() =>
                          setIsRefreshingDir(false),
                        );
                      }}
                      className="rounded border border-[#d5cac0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0D1520] hover:border-[#B84A24] hover:text-[#B84A24] transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {isRefreshingDir ? 'Checking...' : 'Refresh store list'}
                    </button>
                  </div>
                  <p className="text-[#5c6c87] leading-relaxed">
                    No active branch directory is present on this terminal yet. Contact your store
                    administrator for setup credentials.
                  </p>
                </div>
              )}

              {errorMsg && (
                <div className="rounded-lg border border-[#efb9b9] bg-[#fdf2f2] px-3.5 py-2.5 text-xs font-semibold text-[#b91c1c]">
                  {errorMsg}
                </div>
              )}

              <form
                key={loginMode}
                onSubmit={handleSignInSubmit}
                className="space-y-4 animate-proverb-swap"
              >
                {loginMode === 'PORTAL' ? (
                  <>
                    <label className="block text-xs">
                      <span className="font-semibold text-[#2c3d5d]">Username or Work Email</span>
                      <div className="relative mt-1.5">
                        <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8794aa]" />
                        <input
                          type="text"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="demo or name@store.com"
                          className="w-full rounded-lg border border-[#d5cac0] bg-[#faf7f2] py-2.5 pl-9.5 pr-3 text-xs font-medium text-[#0a1d44] focus:border-[#bf430a] focus:bg-white focus:ring-2 focus:ring-[#bf430a]/15 focus:outline-none"
                        />
                      </div>
                    </label>

                    <label className="block text-xs">
                      <span className="font-semibold text-[#2c3d5d]">Password</span>
                      <div className="relative mt-1.5">
                        <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8794aa]" />
                        <input
                          type={showSecret ? 'text' : 'password'}
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Enter password"
                          className="w-full rounded-lg border border-[#d5cac0] bg-[#faf7f2] py-2.5 pl-9.5 pr-9 text-xs text-[#0a1d44] focus:border-[#bf430a] focus:bg-white focus:ring-2 focus:ring-[#bf430a]/15 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSecret((v) => !v)}
                          aria-label="Toggle password visibility"
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8794aa] hover:text-[#0a1d44] cursor-pointer"
                        >
                          {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </label>
                  </>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block text-xs">
                        <span className="font-semibold text-[#2c3d5d]">Branch</span>
                        <select
                          value={selectedBranchId || state.branches[0]?.id || ''}
                          onChange={(e) => setSelectedBranchId(e.target.value)}
                          className="mt-1.5 w-full rounded-lg border border-[#d5cac0] bg-[#faf7f2] px-3 py-2.5 text-xs font-semibold text-[#0a1d44] focus:border-[#bf430a] focus:bg-white focus:outline-none"
                        >
                          {state.branches.length === 0 ? (
                            <option value="">None available</option>
                          ) : (
                            state.branches.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.code} · {b.name}
                              </option>
                            ))
                          )}
                        </select>
                      </label>

                      <label className="block text-xs">
                        <span className="font-semibold text-[#2c3d5d]">Counter</span>
                        <select
                          value={selectedCounterId}
                          onChange={(e) => setSelectedCounterId(e.target.value)}
                          className="mt-1.5 w-full rounded-lg border border-[#d5cac0] bg-[#faf7f2] px-3 py-2.5 font-mono-num text-xs font-semibold text-[#0a1d44] focus:border-[#bf430a] focus:bg-white focus:outline-none"
                        >
                          <option value="CTR-01">CTR-01</option>
                          <option value="CTR-02">CTR-02</option>
                          <option value="CTR-03">CTR-03</option>
                          <option value="CTR-04">CTR-04</option>
                        </select>
                      </label>
                    </div>

                    <label className="block text-xs">
                      <span className="font-semibold text-[#2c3d5d]">Staff Shift PIN</span>
                      <div className="relative mt-1.5">
                        <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#bf430a]" />
                        <input
                          type={showSecret ? 'text' : 'password'}
                          required
                          maxLength={16}
                          value={shiftPin}
                          onChange={(e) => setShiftPin(e.target.value)}
                          placeholder="Enter Shift PIN"
                          className="w-full rounded-lg border border-[#d5cac0] bg-[#faf7f2] py-2.5 pl-9.5 pr-9 font-mono-num text-xs font-semibold tracking-widest text-[#0a1d44] focus:border-[#bf430a] focus:bg-white focus:ring-2 focus:ring-[#bf430a]/15 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSecret((v) => !v)}
                          aria-label="Toggle PIN visibility"
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8794aa] hover:text-[#0a1d44] cursor-pointer"
                        >
                          {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </label>
                  </>
                )}

                <button
                  type="submit"
                  disabled={isSigningIn}
                  className="btn-burnt w-full rounded-lg py-3 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
                >
                  {isSigningIn
                    ? 'Verifying...'
                    : loginMode === 'PORTAL'
                      ? 'Sign In'
                      : `Open ${selectedCounterId}`}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </form>

              <div className="rounded-lg border border-[#e6dcd2] bg-[#FAF8F5] px-4 py-3 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#0D1520]">Demo Store Credentials</span>
                  <button
                    type="button"
                    onClick={() => void handleUseDemoAccount(true)}
                    disabled={isSigningIn}
                    className="rounded border border-[#B84A24]/30 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#B84A24] hover:bg-[#B84A24] hover:text-white transition-colors cursor-pointer disabled:opacity-60"
                  >
                    Enter Demo POS →
                  </button>
                </div>
                <div className="space-y-1 font-mono-num text-[11px] text-[#4E5968]">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span>
                      Owner: <strong className="text-[#0D1520]">{DEMO_CREDENTIALS.username}</strong>
                    </span>
                    <span>
                      Pass: <strong className="text-[#0D1520]">{DEMO_CREDENTIALS.password}</strong>
                    </span>
                    <span>
                      PIN: <strong className="text-[#0D1520]">{DEMO_CREDENTIALS.shiftPin}</strong>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span>
                      Cashier: <strong className="text-[#0D1520]">{DEMO_CREDENTIALS.cashierUsername}</strong>
                    </span>
                    <span>
                      Pass: <strong className="text-[#0D1520]">{DEMO_CREDENTIALS.cashierPassword}</strong>
                    </span>
                    <span>
                      PIN: <strong className="text-[#0D1520]">{DEMO_CREDENTIALS.cashierPin}</strong>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
