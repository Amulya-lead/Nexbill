import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Barcode,
  Building2,
  Delete,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import {
  fetchAuthDirectory,
  loginRetailServerOrDesktop,
  type AuthDirectoryBranch,
} from '../core/authClient';
import type { NexBillState } from '../core/types';
import { DesktopTitleBar } from './DesktopTitleBar';
import { NexBillBrand, RETAIL_PROVERBS } from './NexBillBrand';

export interface LoginPrefill {
  mode: 'PORTAL' | 'POS';
  email?: string;
  branchId?: string;
}

interface LoginPortalProps {
  initialPrefill?: LoginPrefill | null;
  onBackHome: () => void;
  onEnterWorkspace: (destination: 'overview' | 'pos', authenticatedState: NexBillState) => void;
}

const LOGIN_HIGHLIGHTS = [
  {
    id: 'scan',
    label: 'Quick Billing',
    title: 'Instant counter lookup',
    detail: 'Hardware barcode scanners and SKU search resolve branch pricing cleanly.',
    image: './assets/retail-counter-showcase.jpg',
    icon: Barcode,
  },
  {
    id: 'stock',
    label: 'Careful Stock',
    title: 'Every branch in clear view',
    detail: 'Shelf quantities, batches, and restocking stay synchronized seamlessly.',
    image: './assets/inventory-aisle-bg.jpg',
    icon: Layers,
  },
  {
    id: 'offline',
    label: 'Offline Ready',
    title: 'Uninterrupted checkout',
    detail: 'Keep closing customer bills smoothly even when the internet pauses.',
    image: './assets/hero-retail-bg.jpg',
    icon: WifiOff,
  },
] as const;

const COUNTERS = ['CTR-01', 'CTR-02', 'CTR-03', 'CTR-04'] as const;

export const LoginPortal: React.FC<LoginPortalProps> = ({
  initialPrefill,
  onBackHome,
  onEnterWorkspace,
}) => {
  const [loginMode, setLoginMode] = useState<'PORTAL' | 'POS'>(initialPrefill?.mode ?? 'PORTAL');
  const [email, setEmail] = useState(initialPrefill?.email ?? '');
  const [password, setPassword] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [directoryBranches, setDirectoryBranches] = useState<AuthDirectoryBranch[]>([]);
  const [hasProvisionedStores, setHasProvisionedStores] = useState(true);
  const [selectedBranchId, setSelectedBranchId] = useState(initialPrefill?.branchId || '');
  const [selectedCounterId, setSelectedCounterId] = useState('CTR-01');
  const [shiftPin, setShiftPin] = useState('');
  const [showPinPad, setShowPinPad] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [showcasePaused, setShowcasePaused] = useState(false);
  const [proverbIdx, setProverbIdx] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isRefreshingDir, setIsRefreshingDir] = useState(false);

  const activeHighlight = LOGIN_HIGHLIGHTS[highlightIdx] ?? LOGIN_HIGHLIGHTS[0];
  const HighlightIcon = activeHighlight.icon;
  const proverb = RETAIL_PROVERBS[proverbIdx % RETAIL_PROVERBS.length];

  const loadDirectory = async (syncCloud = true) => {
    setIsRefreshingDir(true);
    try {
      const dir = await fetchAuthDirectory('retail', syncCloud);
      if (dir.ok) {
        setHasProvisionedStores(Boolean(dir.hasProvisionedStores));
        const branches = Array.isArray(dir.branches) ? dir.branches : [];
        setDirectoryBranches(branches);
        setSelectedBranchId((prev) =>
          branches.some((b) => b.id === prev) ? prev : branches[0]?.id || '',
        );
      }
    } finally {
      setIsRefreshingDir(false);
    }
  };

  useEffect(() => {
    void loadDirectory(true);
  }, []);

  useEffect(() => {
    if (!initialPrefill) return;
    setLoginMode(initialPrefill.mode);
    if (initialPrefill.email !== undefined) setEmail(initialPrefill.email);
    if (initialPrefill.branchId) setSelectedBranchId(initialPrefill.branchId);
    setPassword('');
    setShiftPin('');
    setErrorMsg(null);
  }, [initialPrefill]);

  useEffect(() => {
    if (showcasePaused) return;
    const timer = window.setInterval(() => {
      setHighlightIdx((i) => (i + 1) % LOGIN_HIGHLIGHTS.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [showcasePaused]);

  const handleRefreshDirectory = () => {
    void loadDirectory(true);
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSigningIn(true);
    setErrorMsg(null);
    try {
      const effectiveBranchId = directoryBranches.some((b) => b.id === selectedBranchId)
        ? selectedBranchId
        : directoryBranches[0]?.id;
      const res = await loginRetailServerOrDesktop({
        mode: loginMode,
        email,
        password,
        branchId: effectiveBranchId,
        counterId: selectedCounterId,
        shiftPin,
      });
      if (!res.ok || !res.state) {
        setErrorMsg(res.error ?? 'Authentication failed.');
        return;
      }
      setErrorMsg(null);
      setPassword('');
      setShiftPin('');
      onEnterWorkspace(loginMode === 'POS' ? 'pos' : 'overview', res.state);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach sign-in service.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const appendPinDigit = (digit: string) => {
    setShiftPin((prev) => (prev.length < 12 ? prev + digit : prev));
    setErrorMsg(null);
  };

  return (
    <div className="min-h-[100dvh] lg:h-[100dvh] flex flex-col lg:overflow-hidden bg-[#FCFAF7] text-[#0A1428] animate-page-enter">
      <DesktopTitleBar title="NexBill Retail OS" />

      <div className="nex-scroll-touch flex-1 min-h-0 overflow-y-auto">
        <div className="min-h-full grid grid-cols-1 lg:grid-cols-12">
          {/* Left 6 Cols: Sunlit Warm Linen Gallery Showcase */}
          <div
            className="relative lg:col-span-6 p-5 sm:p-11 flex flex-col justify-between overflow-hidden border-b lg:border-b-0 lg:border-r border-[#E7DDD1]"
            style={{
              backgroundColor: '#FAF4EC',
              backgroundImage:
                'radial-gradient(at 15% 15%, rgba(242, 154, 99, 0.22) 0px, transparent 52%), radial-gradient(at 88% 85%, rgba(194, 68, 15, 0.1) 0px, transparent 48%), linear-gradient(160deg, #FDF8F2 0%, #F7EDE1 100%)',
            }}
          >
            <div aria-hidden="true" className="paper-grain pointer-events-none fixed inset-0" />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-28 -left-24 h-96 w-96 rounded-full bg-[#F29A63]/28 blur-3xl animate-ambient-drift"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute bottom-12 right-4 h-72 w-72 rounded-full bg-[#F4D9C4]/65 blur-3xl animate-aura-float"
            />

            {/* Header Row */}
            <div className="relative z-10 flex items-center justify-between gap-3 animate-editorial-item">
              <NexBillBrand variant="full" theme="light" size="md" />
              <button
                type="button"
                onClick={onBackHome}
                className="group inline-flex items-center gap-1.5 rounded-full border border-[#EBE3D8] bg-white/90 px-4 py-2 text-xs font-semibold text-[#0A1428] shadow-xs hover:border-[#C2440F] hover:text-[#C2440F] transition-all cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5 text-[#C2440F] transition-transform duration-200 group-hover:-translate-x-0.5" />
                Home
              </button>
            </div>

            {/* Editorial Headline & Sculpted Arch Gallery Card */}
            <div className="relative z-10 my-7 space-y-6 max-w-lg mx-auto lg:mx-0 w-full">
              <div className="space-y-3 animate-editorial-item stagger-2">
                <div className="inline-flex items-center gap-2 rounded-full border border-[#F2CDB3] bg-white/90 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#C2440F] shadow-2xs">
                  <Sparkles className="h-3 w-3" />
                  {loginMode === 'PORTAL' ? 'Store Management' : `Counter · ${selectedCounterId}`}
                </div>

                <h2 className="font-serif-editorial text-3xl sm:text-[2.55rem] font-normal leading-[1.08] text-[#0A1428]">
                  {loginMode === 'PORTAL' ? (
                    <>
                      Grace at the counter.{' '}
                      <span className="block italic text-[#C2440F]">Clarity across every branch.</span>
                    </>
                  ) : (
                    <>
                      Swift counter billing.{' '}
                      <span className="block italic text-[#C2440F]">Serene shift closures.</span>
                    </>
                  )}
                </h2>
              </div>

              {/* Architectural Double-Framed Sculpted Arch Gallery Card */}
              <div
                onMouseEnter={() => setShowcasePaused(true)}
                onMouseLeave={() => setShowcasePaused(false)}
                className="relative rounded-t-[138px] rounded-b-[28px] border border-[#E7D8C9] bg-white/95 p-3 pb-4 shadow-[0_32px_70px_-28px_rgba(194,68,15,0.28),0_12px_30px_-18px_rgba(10,20,40,0.12)] ring-1 ring-[#F2CDB3]/45 ring-offset-4 ring-offset-[#FAF3EA] space-y-4 animate-editorial-item stagger-3 transition-shadow duration-300 hover:shadow-[0_38px_80px_-28px_rgba(194,68,15,0.34)]"
              >
                <div className="group relative overflow-hidden rounded-t-[124px] rounded-b-2xl border border-[#EFE6DC] aspect-[16/9] bg-[#FAF4EC]">
                  <img
                    key={activeHighlight.id}
                    src={activeHighlight.image}
                    alt={activeHighlight.title}
                    className="h-full w-full object-cover animate-showcase-reveal animate-photo-drift transition-transform duration-700 group-hover:scale-105"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#0A1428]/55 via-[#0A1428]/15 to-transparent"
                  />
                  <div className="absolute bottom-3 left-3.5 right-3.5 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/90 backdrop-blur-md px-3 py-1 font-mono-num text-[10px] font-bold text-[#0A1428] shadow-sm">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#C2440F]" />
                      0{highlightIdx + 1} / 0{LOGIN_HIGHLIGHTS.length} · {activeHighlight.label}
                    </span>
                  </div>
                </div>

                <div className="px-2 space-y-3">
                  <div
                    key={`copy-${activeHighlight.id}`}
                    className="flex items-start gap-3 animate-proverb-swap"
                  >
                    <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#F2CDB3] bg-[#FFF4EC] text-[#C2440F]">
                      <HighlightIcon className="h-4 w-4" />
                    </span>
                    <div>
                      <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
                        {activeHighlight.title}
                      </h3>
                      <p className="text-xs leading-relaxed text-[#47526B]">
                        {activeHighlight.detail}
                      </p>
                    </div>
                  </div>

                  {/* Interactive Pill Tabs with Progress Accent */}
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    {LOGIN_HIGHLIGHTS.map((item, idx) => {
                      const active = idx === highlightIdx;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setHighlightIdx(idx)}
                          className={`relative overflow-hidden rounded-xl border px-2.5 py-2 text-[11px] font-semibold transition-all cursor-pointer ${
                            active
                              ? 'border-[#C2440F] bg-[#FFF4EC] text-[#C2440F]'
                              : 'border-[#EBE3D8] bg-[#FAF6F0] text-[#47526B] hover:border-[#C2440F]/50 hover:text-[#0A1428]'
                          }`}
                        >
                          <span>{item.label}</span>
                          {active && !showcasePaused && (
                            <span
                              key={`prog-${highlightIdx}`}
                              className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#C2440F] animate-showcase-progress"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Lavish Editorial Proverb Signature Footer */}
            <div className="relative z-10 flex flex-col gap-3 animate-editorial-item stagger-4">
              <blockquote
                onClick={() => setProverbIdx((i) => i + 1)}
                className="rounded-2xl border border-[#E7DACE] bg-white/65 backdrop-blur-sm px-4 py-3.5 cursor-pointer group hover:bg-white/90 hover:border-[#F2CDB3] transition-all duration-200 shadow-2xs"
              >
                <div className="flex items-start gap-2.5">
                  <span
                    aria-hidden="true"
                    className="font-serif-editorial text-3xl leading-none text-[#C2440F]/70 select-none -mt-1"
                  >
                    “
                  </span>
                  <div className="min-w-0 flex-1">
                    <p
                      key={proverbIdx}
                      className="font-serif-editorial italic text-sm sm:text-[15px] leading-relaxed text-[#0A1428] group-hover:text-[#C2440F] transition-colors animate-proverb-swap"
                    >
                      {proverb.quote}
                    </p>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#C2440F]">
                        — {proverb.attribution}
                      </p>
                      <span className="text-[10px] font-semibold text-[#7A8499] opacity-0 group-hover:opacity-100 transition-opacity">
                        Tap for next →
                      </span>
                    </div>
                  </div>
                </div>
              </blockquote>

              <div className="flex items-center justify-between text-[11px] text-[#47526B] px-1">
                <span className="inline-flex items-center gap-2">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#C2440F]" />
                  Authorized store accounts only
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium text-[#157f5c]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#157f5c] animate-pulse" />
                  Ready to sign in
                </span>
              </div>
            </div>
          </div>

          {/* Right 6 Cols: Lavish Porcelain Sanctuary Auth Stage */}
          <div
            className="relative lg:col-span-6 flex items-center justify-center p-4 py-7 sm:p-10 overflow-hidden"
            style={{
              backgroundColor: '#FFFDFB',
              backgroundImage:
                'radial-gradient(at 88% 14%, rgba(242, 154, 99, 0.18) 0px, transparent 48%), radial-gradient(at 10% 90%, rgba(10, 20, 40, 0.04) 0px, transparent 44%), radial-gradient(rgba(10, 20, 40, 0.045) 1px, transparent 1px)',
              backgroundSize: 'auto, auto, 24px 24px',
            }}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-10 right-10 h-80 w-80 rounded-full bg-[#FFE9D6]/75 blur-3xl animate-ambient-drift"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute bottom-10 left-8 h-64 w-64 rounded-full bg-[#FAF0E6]/90 blur-3xl animate-aura-float"
            />

            <div className="relative z-10 w-full max-w-[440px] rounded-2xl sm:rounded-[28px] border border-[#E7DCD0] bg-white/95 backdrop-blur-md shadow-[0_40px_90px_-34px_rgba(10,20,40,0.16),0_18px_40px_-22px_rgba(194,68,15,0.24)] ring-1 ring-white/80 overflow-hidden animate-editorial-item stagger-2">
              <div className="h-2 w-full bg-gradient-to-r from-[#0A1428] via-[#C2440F] to-[#F29A63]" />

              <div className="p-5 sm:p-9 space-y-5 sm:space-y-6">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#C2440F]">
                      Workspace Access
                    </p>
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#E8DDD0] bg-[#FAF6F0] px-2.5 py-0.5 text-[9.5px] font-semibold text-[#47526B]">
                      <Lock className="h-2.5 w-2.5 text-[#157f5c]" />
                      Secure Session
                    </span>
                  </div>
                  <h1 className="font-serif-editorial text-3xl sm:text-[2.1rem] font-normal tracking-tight text-[#0A1428] leading-tight">
                    Sign in to your <span className="italic text-[#C2440F]">store</span>
                  </h1>
                  <p className="text-xs text-[#47526B] leading-relaxed">
                    Select Portal Access or your Counter Terminal to continue.
                  </p>
                </div>

                {/* Warm Pill Segmented Mode Track */}
                <div className="grid grid-cols-2 rounded-2xl bg-[#FAF4EC] p-1.5 border border-[#EBE3D8]">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMode('PORTAL');
                      setErrorMsg(null);
                      setShowSecret(false);
                    }}
                    className={`inline-flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition-all duration-200 cursor-pointer ${
                      loginMode === 'PORTAL'
                        ? 'bg-[#C2440F] text-white shadow-[0_6px_16px_-6px_rgba(194,68,15,0.65)]'
                        : 'text-[#47526B] hover:text-[#0A1428]'
                    }`}
                  >
                    <Building2 className={`h-3.5 w-3.5 ${loginMode === 'PORTAL' ? 'text-white' : 'text-[#C2440F]'}`} />
                    Manager &amp; Owner
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMode('POS');
                      setErrorMsg(null);
                      setShowSecret(false);
                    }}
                    className={`inline-flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition-all duration-200 cursor-pointer ${
                      loginMode === 'POS'
                        ? 'bg-[#C2440F] text-white shadow-[0_6px_16px_-6px_rgba(194,68,15,0.65)]'
                        : 'text-[#47526B] hover:text-[#0A1428]'
                    }`}
                  >
                    <ShoppingCart className={`h-3.5 w-3.5 ${loginMode === 'POS' ? 'text-white' : 'text-[#C2440F]'}`} />
                    Cashier Counter
                  </button>
                </div>

                {!hasProvisionedStores && (
                  <div className="rounded-2xl border border-[#F2CDB3] bg-[#FFF8F2] px-4 py-3 text-xs space-y-2 animate-card-enter">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-[#C2440F]">Awaiting store setup</p>
                      <button
                        type="button"
                        onClick={handleRefreshDirectory}
                        disabled={isRefreshingDir}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#F2CDB3] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F] transition-colors cursor-pointer disabled:opacity-60"
                      >
                        <RefreshCw className={`h-3 w-3 text-[#C2440F] ${isRefreshingDir ? 'animate-spin' : ''}`} />
                        {isRefreshingDir ? 'Checking...' : 'Check again'}
                      </button>
                    </div>
                    <p className="text-[#47526B] leading-relaxed">
                      Create a store and staff account in your Admin Portal to activate sign-in on this terminal.
                    </p>
                  </div>
                )}

                {errorMsg && (
                  <div className="rounded-xl border border-[#efb9b9] bg-[#fdf2f2] px-3.5 py-2.5 text-xs font-semibold text-[#b91c1c] animate-card-enter">
                    {errorMsg}
                  </div>
                )}

                <form
                  key={loginMode}
                  onSubmit={handleSignInSubmit}
                  className="space-y-4 animate-showcase-reveal"
                >
                  {loginMode === 'PORTAL' ? (
                    <>
                      <label className="group block text-xs">
                        <span className="font-semibold text-[#0A1428]">Username or Work Email</span>
                        <div className="relative mt-1.5">
                          <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA4B6] transition-colors group-focus-within:text-[#C2440F]" />
                          <input
                            type="text"
                            required
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="name@store.com or staff name"
                            className="w-full rounded-xl border border-[#EBE3D8] bg-[#FCF9F5] py-3 pl-10 pr-3.5 text-xs font-medium text-[#0A1428] transition-all focus:border-[#C2440F] focus:bg-white focus:ring-4 focus:ring-[#C2440F]/10 focus:outline-none"
                          />
                        </div>
                      </label>

                      <label className="group block text-xs">
                        <span className="font-semibold text-[#0A1428]">Password</span>
                        <div className="relative mt-1.5">
                          <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA4B6] transition-colors group-focus-within:text-[#C2440F]" />
                          <input
                            type={showSecret ? 'text' : 'password'}
                            required
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Enter password"
                            className="w-full rounded-xl border border-[#EBE3D8] bg-[#FCF9F5] py-3 pl-10 pr-10 text-xs text-[#0A1428] transition-all focus:border-[#C2440F] focus:bg-white focus:ring-4 focus:ring-[#C2440F]/10 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowSecret((v) => !v)}
                            aria-label="Toggle password visibility"
                            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#47526B] hover:text-[#C2440F] transition-colors cursor-pointer"
                          >
                            {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                      </label>
                    </>
                  ) : (
                    <>
                      <label className="block text-xs">
                        <span className="font-semibold text-[#0A1428]">Branch Location</span>
                        <select
                          value={selectedBranchId || directoryBranches[0]?.id || ''}
                          onChange={(e) => setSelectedBranchId(e.target.value)}
                          className="mt-1.5 w-full rounded-xl border border-[#EBE3D8] bg-[#FCF9F5] px-3.5 py-2.5 text-xs font-semibold text-[#0A1428] transition-all focus:border-[#C2440F] focus:bg-white focus:ring-4 focus:ring-[#C2440F]/10 focus:outline-none"
                        >
                          {directoryBranches.length === 0 ? (
                            <option value="">None available</option>
                          ) : (
                            directoryBranches.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.code} · {b.name}
                              </option>
                            ))
                          )}
                        </select>
                      </label>

                      <div className="space-y-1.5 text-xs">
                        <span className="block font-semibold text-[#0A1428]">Counter Terminal</span>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {COUNTERS.map((ctr) => {
                            const active = selectedCounterId === ctr;
                            return (
                              <button
                                key={ctr}
                                type="button"
                                onClick={() => setSelectedCounterId(ctr)}
                                className={`rounded-xl border py-2 font-mono-num text-[11px] font-bold transition-all duration-200 cursor-pointer active:scale-95 ${
                                  active
                                    ? 'border-[#C2440F] bg-[#C2440F] text-white shadow-sm'
                                    : 'border-[#EBE3D8] bg-[#FCF9F5] text-[#47526B] hover:-translate-y-0.5 hover:border-[#C2440F] hover:text-[#C2440F]'
                                }`}
                              >
                                {ctr}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#0A1428]">Staff Shift PIN</span>
                          <button
                            type="button"
                            onClick={() => setShowPinPad((v) => !v)}
                            className="text-[11px] font-semibold text-[#C2440F] hover:underline cursor-pointer"
                          >
                            {showPinPad ? 'Hide Keypad' : 'Touch Keypad'}
                          </button>
                        </div>
                        <div className="group relative">
                          <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA4B6] transition-colors group-focus-within:text-[#C2440F]" />
                          <input
                            type={showSecret ? 'text' : 'password'}
                            required
                            maxLength={16}
                            value={shiftPin}
                            onChange={(e) => setShiftPin(e.target.value)}
                            placeholder="Enter Shift PIN"
                            className="w-full rounded-xl border border-[#EBE3D8] bg-[#FCF9F5] py-3 pl-10 pr-10 font-mono-num text-xs font-semibold tracking-widest text-[#0A1428] transition-all focus:border-[#C2440F] focus:bg-white focus:ring-4 focus:ring-[#C2440F]/10 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowSecret((v) => !v)}
                            aria-label="Toggle PIN visibility"
                            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#47526B] hover:text-[#C2440F] transition-colors cursor-pointer"
                          >
                            {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>

                        {showPinPad && (
                          <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[#EBE3D8] bg-[#FAF4EC] p-2 animate-card-enter">
                            {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', '0', 'Del'].map(
                              (key) => (
                                <button
                                  key={key}
                                  type="button"
                                  onClick={() => {
                                    if (key === 'Clear') setShiftPin('');
                                    else if (key === 'Del') setShiftPin((p) => p.slice(0, -1));
                                    else appendPinDigit(key);
                                  }}
                                  className="rounded-xl border border-[#EBE3D8] bg-white py-2 font-mono-num text-xs font-bold text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F] active:scale-95 transition-all cursor-pointer inline-flex items-center justify-center"
                                >
                                  {key === 'Del' ? <Delete className="h-3.5 w-3.5" /> : key}
                                </button>
                              ),
                            )}
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  <button
                    type="submit"
                    disabled={isSigningIn}
                    className="group btn-burnt w-full rounded-2xl py-3.5 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
                  >
                    {isSigningIn
                      ? 'Verifying Credentials...'
                      : loginMode === 'PORTAL'
                        ? 'Sign In to Workspace'
                        : `Open ${selectedCounterId} Counter`}
                    <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-1" />
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
