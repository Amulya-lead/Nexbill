import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  CalendarClock,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  IndianRupee,
  Package,
  QrCode,
  Search,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { formatINR } from '../core/money';
import { isPlaceholderArtUrl, resolveProductImage } from '../core/productArt';
import {
  computeStoreCollectionsAnalytics,
  toLocalDateKey,
  type CollectionCalendarFilter,
  type CollectionCalendarMode,
} from '../core/retailStore';
import type { NexBillState } from '../core/types';
import { BackupVaultPanel } from './BackupVaultPanel';

export type WorkspaceTab =
  | 'pos'
  | 'inventory'
  | 'out-of-stock'
  | 'damaged'
  | 'payments'
  | 'refunds'
  | 'overview';

interface OverviewWorkspaceProps {
  state: NexBillState;
  onRestoreState?: (next: NexBillState) => void;
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function useCountUp(target: number, durationMs = 620): number {
  const [display, setDisplay] = useState(target);

  useEffect(() => {
    let rafId = 0;
    const startVal = display;
    const delta = target - startVal;
    if (delta === 0) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setDisplay(target);
      return;
    }

    const startTime = performance.now();
    const tick = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(startVal + delta * eased));
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, durationMs]);

  return display;
}

type TenderHoverKey = 'ALL' | 'CASH' | 'UPI' | 'CARD';

export const OverviewWorkspace: React.FC<OverviewWorkspaceProps> = ({
  state,
  onRestoreState,
}) => {
  const todayKey = toLocalDateKey(new Date());
  const currentYear = new Date().getFullYear();

  const [showBackupsPanel, setShowBackupsPanel] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [hoveredTender, setHoveredTender] = useState<TenderHoverKey>('ALL');
  const [hoveredBarIndex, setHoveredBarIndex] = useState<number | null>(null);
  const [productSearch, setProductSearch] = useState('');
  const [filter, setFilter] = useState<CollectionCalendarFilter>({
    mode: 'SINGLE_DATE',
    singleDate: todayKey,
    fromDate: todayKey,
    toDate: todayKey,
  });
  const [viewMonth, setViewMonth] = useState(() => new Date().getMonth());
  const [viewYear, setViewYear] = useState(() => new Date().getFullYear());

  const tenant = state.tenants.find((t) => t.id === state.activeTenantId)!;
  const branch = state.branches.find((b) => b.id === state.activeBranchId)!;

  const branchProducts = state.products.filter(
    (p) => p.tenantId === state.activeTenantId && p.branchId === state.activeBranchId,
  );
  const lowStockCount = branchProducts.filter((p) => p.stockQty <= p.reorderLevel).length;

  const collections = useMemo(
    () => computeStoreCollectionsAnalytics(state, filter, false),
    [state, filter],
  );

  const totalRev = collections.totalRevenuePaise;
  const cashPct = totalRev > 0 ? Math.round((collections.cashPaise / totalRev) * 100) : 0;
  const upiPct = totalRev > 0 ? Math.round((collections.upiPaise / totalRev) * 100) : 0;
  const cardPct = totalRev > 0 ? Math.max(0, 100 - cashPct - upiPct) : 0;
  const avgBillPaise =
    collections.billsCount > 0 ? Math.round(totalRev / collections.billsCount) : 0;
  const topProductRevenue = collections.productsBought.reduce(
    (max, item) => Math.max(max, item.revenuePaise),
    0,
  );
  const totalQtySold = collections.productsBought.reduce(
    (sum, item) => sum + item.qtyBought,
    0,
  );
  const visibleProductsBought = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return collections.productsBought;
    return collections.productsBought.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        (item.category ?? '').toLowerCase().includes(q),
    );
  }, [collections.productsBought, productSearch]);

  // Smoothly animated count-up figures
  const animTotalPaise = useCountUp(totalRev);
  const animCashPaise = useCountUp(collections.cashPaise);
  const animUpiPaise = useCountUp(collections.upiPaise);
  const animCardPaise = useCountUp(collections.cardPaise);
  const animAvgPaise = useCountUp(avgBillPaise);
  const animGstPaise = useCountUp(collections.gstCollectedPaise);

  // SVG Donut geometry
  const donutRadius = 60;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const cashArc = (cashPct / 100) * donutCircumference;
  const upiArc = (upiPct / 100) * donutCircumference;
  const cardArc = (cardPct / 100) * donutCircumference;

  // Trend chart data: 10-year view shows yearly columns; otherwise shows last 7 active/recent days
  const trendBars = useMemo(() => {
    if (filter.mode === 'TEN_YEARS') {
      return [...collections.yearlyBreakdown]
        .sort((a, b) => a.year - b.year)
        .map((yr) => ({
          label: String(yr.year),
          valuePaise: yr.revenuePaise,
          count: yr.billsCount,
          yearFilter: yr.year,
        }));
    }
    const byDate = new Map<string, { revenuePaise: number; count: number }>();
    for (const inv of state.invoices) {
      if (inv.tenantId !== state.activeTenantId) continue;
      if (inv.status === 'RETURNED') continue;
      const dKey = toLocalDateKey(new Date(inv.createdAt));
      const cur = byDate.get(dKey) ?? { revenuePaise: 0, count: 0 };
      cur.revenuePaise += inv.grandTotalPaise;
      cur.count += 1;
      byDate.set(dKey, cur);
    }
    const bars: Array<{
      label: string;
      valuePaise: number;
      count: number;
      dateFilter: string;
    }> = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const d = new Date();
      d.setDate(d.getDate() - offset);
      const key = toLocalDateKey(d);
      const entry = byDate.get(key) ?? { revenuePaise: 0, count: 0 };
      bars.push({
        label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
        valuePaise: entry.revenuePaise,
        count: entry.count,
        dateFilter: key,
      });
    }
    return bars;
  }, [collections.yearlyBreakdown, filter.mode, state.activeTenantId, state.invoices]);

  const maxBarPaise = trendBars.reduce((m, b) => Math.max(m, b.valuePaise), 0);

  const activeDateSet = useMemo(() => new Set(collections.activeDates), [collections.activeDates]);

  const calendarDaysGrid = useMemo(() => {
    const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
    const totalDays = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ day: number; key: string } | null> = [];
    for (let i = 0; i < firstDayOfWeek; i += 1) cells.push(null);
    for (let d = 1; d <= totalDays; d += 1) {
      const mm = String(viewMonth + 1).padStart(2, '0');
      const dd = String(d).padStart(2, '0');
      cells.push({ day: d, key: `${viewYear}-${mm}-${dd}` });
    }
    return cells;
  }, [viewMonth, viewYear]);

  const selectableYears = useMemo(() => {
    const yrs: number[] = [];
    for (let y = currentYear; y >= currentYear - 9; y -= 1) yrs.push(y);
    return yrs;
  }, [currentYear]);

  const activePeriodLabel =
    filter.mode === 'TEN_YEARS'
      ? `Last 10 Years (${currentYear - 9} – ${currentYear})`
      : filter.mode === 'DATE_RANGE'
        ? `${filter.fromDate} → ${filter.toDate}`
        : filter.singleDate === todayKey
          ? `Today (${filter.singleDate})`
          : filter.singleDate;

  const isPresetActive = (preset: 'TODAY' | 'WEEK' | 'MONTH' | 'TEN_YEARS') => {
    if (preset === 'TODAY') return filter.mode === 'SINGLE_DATE' && filter.singleDate === todayKey;
    if (preset === 'TEN_YEARS') return filter.mode === 'TEN_YEARS';
    if (preset === 'WEEK') {
      const d7 = new Date();
      d7.setDate(d7.getDate() - 6);
      return filter.mode === 'DATE_RANGE' && filter.fromDate === toLocalDateKey(d7) && filter.toDate === todayKey;
    }
    const now = new Date();
    const firstMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    return filter.mode === 'DATE_RANGE' && filter.fromDate === firstMonth && filter.toDate === todayKey;
  };

  const applyQuickPreset = (preset: 'TODAY' | 'WEEK' | 'MONTH' | 'TEN_YEARS') => {
    if (preset === 'TODAY') {
      setFilter({ mode: 'SINGLE_DATE', singleDate: todayKey, fromDate: todayKey, toDate: todayKey });
    } else if (preset === 'WEEK') {
      const d7 = new Date();
      d7.setDate(d7.getDate() - 6);
      setFilter((prev) => ({
        ...prev,
        mode: 'DATE_RANGE',
        fromDate: toLocalDateKey(d7),
        toDate: todayKey,
      }));
    } else if (preset === 'MONTH') {
      const now = new Date();
      const firstMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
      setFilter((prev) => ({
        ...prev,
        mode: 'DATE_RANGE',
        fromDate: firstMonth,
        toDate: todayKey,
      }));
    } else {
      setFilter((prev) => ({ ...prev, mode: 'TEN_YEARS' }));
    }
  };

  const switchCalendarMode = (mode: CollectionCalendarMode) => {
    setFilter((prev) => ({ ...prev, mode }));
  };

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    const minYear = currentYear - 9;
    if (next.getFullYear() < minYear || next.getFullYear() > currentYear) return;
    setViewMonth(next.getMonth());
    setViewYear(next.getFullYear());
  };

  const centerReadout =
    hoveredTender === 'CASH'
      ? { label: 'Cash Share', value: formatINR(collections.cashPaise), sub: `${cashPct}% · ${collections.cashCount} bills`, color: '#157f5c' }
      : hoveredTender === 'UPI'
        ? { label: 'UPI / QR Share', value: formatINR(collections.upiPaise), sub: `${upiPct}% · ${collections.upiCount} bills`, color: '#C2440F' }
        : hoveredTender === 'CARD'
          ? { label: 'Card Share', value: formatINR(collections.cardPaise), sub: `${cardPct}% · ${collections.cardCount} bills`, color: '#0A1428' }
          : { label: 'Total Collected', value: formatINR(animTotalPaise), sub: `${collections.billsCount} bill(s)`, color: '#0A1428' };

  return (
    <div className="space-y-6">
      {/* Flagship Executive Header Banner */}
      <section className="nex-sheen-card relative overflow-hidden nex-panel bg-gradient-to-br from-[#FFFCF8] via-white to-[#FFF1E4] border-l-4 border-l-[#C2440F] p-6 sm:p-7 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between animate-kpi-rise">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-[#C2440F]/[0.09] blur-3xl animate-ambient-drift"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/3 -bottom-24 h-52 w-52 rounded-full bg-[#0A1428]/[0.04] blur-3xl animate-ambient-drift"
        />

        <div className="relative space-y-1.5">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#F2CDB3] bg-white/90 px-3 py-1 shadow-2xs">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#157f5c] opacity-65" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-[#157f5c]" />
            </span>
            <p className="text-[10.5px] font-bold uppercase tracking-[0.18em] text-[#C2440F]">
              {tenant.name} · {branch?.name}
            </p>
          </div>
          <h2 className="font-serif-editorial text-3xl sm:text-[34px] leading-tight font-normal tracking-tight text-[#0A1428]">
            Store Dashboard &amp; <span className="italic text-[#C2440F]">Collections</span>
          </h2>
          <p className="max-w-xl text-xs sm:text-[13px] text-[#47526B] leading-relaxed">
            Real-time Cash, UPI, and Card intelligence across any date, custom range, or 10-year archive — paired with live product velocity.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowBackupsPanel((v) => !v)}
          className="relative inline-flex items-center gap-2 rounded-xl border border-[#F2CDB3] bg-white/95 px-4 py-2.5 text-xs font-semibold text-[#C2440F] shadow-sm hover:bg-[#C2440F] hover:text-white hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200 shrink-0 cursor-pointer"
        >
          <CalendarClock className="h-4 w-4" />
          {showBackupsPanel ? 'Close Backups Vault' : 'Backups (Normal & Daily)'}
        </button>
      </section>

      {showBackupsPanel && (
        <div className="animate-kpi-rise">
          <BackupVaultPanel
            state={state}
            onRestoreState={(next) => {
              if (onRestoreState) onRestoreState(next);
            }}
          />
        </div>
      )}

      {/* Collections & Interactive Analytics Suite */}
      <section className="nex-panel bg-white p-6 space-y-6 animate-kpi-rise stagger-1">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between border-b border-[#EBE3D8] pb-4">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-[#C2440F]">
              <Sparkles className="h-3 w-3" />
              Tender-Wise Revenue Intelligence
            </p>
            <h3 className="mt-0.5 font-serif-editorial text-2xl font-normal text-[#0A1428]">
              Collections · {activePeriodLabel}
            </h3>
            <p className="mt-0.5 text-xs text-[#47526B]">
              <strong className="font-mono-num text-[#0A1428]">{collections.billsCount}</strong>{' '}
              completed bill(s) · GST Included:{' '}
              <strong className="font-mono-num text-[#0A1428]">{formatINR(animGstPaise)}</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Quick Range Segmented Control */}
            <div className="inline-flex items-center rounded-xl border border-[#EBE3D8] bg-[#FAF6F0] p-1 text-[11px] font-semibold">
              {[
                { id: 'TODAY' as const, label: 'Today' },
                { id: 'WEEK' as const, label: '7D' },
                { id: 'MONTH' as const, label: 'Month' },
                { id: 'TEN_YEARS' as const, label: '10Y' },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyQuickPreset(p.id)}
                  className={`rounded-lg px-2.5 py-1.5 transition-all duration-200 cursor-pointer ${
                    isPresetActive(p.id)
                      ? 'bg-white text-[#C2440F] shadow-sm font-bold'
                      : 'text-[#47526B] hover:text-[#0A1428]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Calendar Popup Trigger */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setCalendarOpen((v) => !v)}
                aria-expanded={calendarOpen}
                className="btn-burnt inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold cursor-pointer"
              >
                <CalendarDays className="h-4 w-4" />
                <span>Calendar: {activePeriodLabel}</span>
              </button>

              {calendarOpen && (
                <div className="absolute right-0 top-full z-40 mt-2 w-[330px] sm:w-[370px] rounded-2xl border border-[#EBE3D8] bg-white p-4 shadow-2xl space-y-4 animate-kpi-rise">
                  <div className="flex items-center justify-between border-b border-[#EBE3D8] pb-2.5">
                    <span className="text-xs font-bold text-[#0A1428]">
                      Revenue Date &amp; Range Picker
                    </span>
                    <button
                      type="button"
                      onClick={() => setCalendarOpen(false)}
                      aria-label="Close calendar"
                      className="rounded-lg p-1 text-[#47526B] hover:text-[#C2440F] cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Mode Selector Tabs */}
                  <div className="grid grid-cols-3 gap-1 rounded-xl border border-[#EBE3D8] bg-[#FAF6F0] p-1 text-[11px] font-semibold">
                    {[
                      { id: 'SINGLE_DATE' as const, label: 'Date' },
                      { id: 'DATE_RANGE' as const, label: 'From → To' },
                      { id: 'TEN_YEARS' as const, label: '10 Years' },
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => switchCalendarMode(m.id)}
                        className={`rounded-lg py-1.5 transition-colors cursor-pointer ${
                          filter.mode === m.id
                            ? 'bg-[#C2440F] text-white shadow-2xs'
                            : 'text-[#47526B] hover:text-[#0A1428]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {filter.mode === 'SINGLE_DATE' && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => shiftMonth(-1)}
                          aria-label="Previous month"
                          className="rounded-lg border border-[#EBE3D8] p-1.5 text-[#47526B] hover:border-[#C2440F] hover:text-[#C2440F] cursor-pointer"
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                        <div className="flex items-center gap-1.5 text-xs font-bold text-[#0A1428]">
                          <span>{MONTHS[viewMonth]}</span>
                          <select
                            aria-label="Calendar year"
                            value={viewYear}
                            onChange={(e) => setViewYear(Number(e.target.value))}
                            className="rounded-md border border-[#EBE3D8] bg-[#FAF6F0] px-1.5 py-0.5 font-mono-num text-xs font-bold text-[#C2440F]"
                          >
                            {selectableYears.map((yr) => (
                              <option key={yr} value={yr}>
                                {yr}
                              </option>
                            ))}
                          </select>
                        </div>
                        <button
                          type="button"
                          onClick={() => shiftMonth(1)}
                          aria-label="Next month"
                          className="rounded-lg border border-[#EBE3D8] p-1.5 text-[#47526B] hover:border-[#C2440F] hover:text-[#C2440F] cursor-pointer"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-[#47526B]">
                        {WEEKDAYS.map((w) => (
                          <div key={w} className="py-1">
                            {w}
                          </div>
                        ))}
                        {calendarDaysGrid.map((cell, idx) =>
                          cell ? (
                            <button
                              key={cell.key}
                              type="button"
                              onClick={() => {
                                setFilter((prev) => ({
                                  ...prev,
                                  mode: 'SINGLE_DATE',
                                  singleDate: cell.key,
                                }));
                              }}
                              className={`relative rounded-lg py-1.5 font-mono-num text-xs font-semibold transition-colors cursor-pointer ${
                                filter.singleDate === cell.key
                                  ? 'bg-[#C2440F] text-white'
                                  : cell.key === todayKey
                                    ? 'border border-[#C2440F]/50 bg-[#FFF4EC] text-[#C2440F]'
                                    : 'hover:bg-[#FAF6F0] text-[#0A1428]'
                              }`}
                            >
                              {cell.day}
                              {activeDateSet.has(cell.key) && (
                                <span
                                  className={`absolute bottom-0.5 left-1/2 -translate-x-1/2 h-1 w-1 rounded-full ${
                                    filter.singleDate === cell.key ? 'bg-white' : 'bg-[#C2440F]'
                                  }`}
                                />
                              )}
                            </button>
                          ) : (
                            <div key={`pad_${idx}`} />
                          ),
                        )}
                      </div>

                      <label className="block text-[11px] font-semibold text-[#47526B]">
                        Exact Date
                        <input
                          type="date"
                          min={`${currentYear - 9}-01-01`}
                          max={todayKey}
                          value={filter.singleDate}
                          onChange={(e) => {
                            if (!e.target.value) return;
                            const [y, m] = e.target.value.split('-').map(Number);
                            if (y && m) {
                              setViewYear(y);
                              setViewMonth(m - 1);
                            }
                            setFilter((prev) => ({
                              ...prev,
                              mode: 'SINGLE_DATE',
                              singleDate: e.target.value,
                            }));
                          }}
                          className="mt-1 w-full rounded-lg border border-[#EBE3D8] bg-[#FCFAF7] px-2.5 py-1.5 font-mono-num text-xs text-[#0A1428]"
                        />
                      </label>
                    </div>
                  )}

                  {filter.mode === 'DATE_RANGE' && (
                    <div className="space-y-3 text-xs">
                      <label className="block">
                        <span className="font-semibold text-[#0A1428]">From Date</span>
                        <input
                          type="date"
                          min={`${currentYear - 9}-01-01`}
                          max={todayKey}
                          value={filter.fromDate}
                          onChange={(e) =>
                            setFilter((prev) => ({
                              ...prev,
                              mode: 'DATE_RANGE',
                              fromDate: e.target.value,
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-[#EBE3D8] bg-[#FCFAF7] px-3 py-2 font-mono-num text-xs text-[#0A1428]"
                        />
                      </label>
                      <label className="block">
                        <span className="font-semibold text-[#0A1428]">To Date</span>
                        <input
                          type="date"
                          min={`${currentYear - 9}-01-01`}
                          max={todayKey}
                          value={filter.toDate}
                          onChange={(e) =>
                            setFilter((prev) => ({
                              ...prev,
                              mode: 'DATE_RANGE',
                              toDate: e.target.value,
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-[#EBE3D8] bg-[#FCFAF7] px-3 py-2 font-mono-num text-xs text-[#0A1428]"
                        />
                      </label>
                    </div>
                  )}

                  {filter.mode === 'TEN_YEARS' && (
                    <div className="space-y-2.5">
                      <p className="text-xs text-[#47526B]">
                        Showing combined revenue across all 10 years ({currentYear - 9} – {currentYear}). Click any year to zoom in:
                      </p>
                      <div className="max-h-52 overflow-y-auto divide-y divide-[#EBE3D8] rounded-xl border border-[#EBE3D8] bg-[#FCFAF7]">
                        {collections.yearlyBreakdown.map((yrRow) => (
                          <button
                            key={yrRow.year}
                            type="button"
                            onClick={() => {
                              setFilter({
                                mode: 'DATE_RANGE',
                                singleDate: todayKey,
                                fromDate: `${yrRow.year}-01-01`,
                                toDate: `${yrRow.year}-12-31`,
                              });
                              setCalendarOpen(false);
                            }}
                            className="w-full flex items-center justify-between px-3 py-2 text-xs hover:bg-[#FFF4EC] transition-colors cursor-pointer"
                          >
                            <span className="font-mono-num font-bold text-[#0A1428]">
                              {yrRow.year} ({yrRow.billsCount} bills)
                            </span>
                            <span className="font-mono-num font-bold text-[#C2440F]">
                              {formatINR(yrRow.revenuePaise)}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 4 Tactile Animated KPI Cards */}
        <div
          key={`${activePeriodLabel}-${totalRev}`}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          {/* Focal Navy Hero Card */}
          <div
            onMouseEnter={() => setHoveredTender('ALL')}
            className="nex-sheen-card relative overflow-hidden rounded-2xl border border-[#1d3054] bg-gradient-to-br from-[#0A1428] via-[#10203d] to-[#1d3561] p-5 text-white shadow-[0_18px_36px_-18px_rgba(10,20,40,0.62)] nex-kpi-lift animate-kpi-rise stagger-1"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-10 -bottom-10 h-32 w-32 rounded-full bg-[#C2440F]/35 blur-2xl animate-ambient-drift"
            />
            <div className="relative flex items-center justify-between">
              <span className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#F29A63]">
                Period Total Revenue
              </span>
              <span className="rounded-xl bg-white/10 border border-white/15 p-2 text-[#F29A63] animate-subtle-float">
                <TrendingUp className="h-3.5 w-3.5" />
              </span>
            </div>
            <p className="relative mt-3 font-mono-num text-[28px] leading-none font-extrabold tracking-tight text-white">
              {formatINR(animTotalPaise)}
            </p>
            <div className="relative mt-4 flex items-center justify-between text-[11px] text-white/80 border-t border-white/12 pt-2.5">
              <span>{collections.billsCount} order(s)</span>
              <span className="rounded-md bg-white/10 px-2 py-0.5 font-mono-num font-bold text-[#F2CDB3]">
                Avg {formatINR(animAvgPaise)}
              </span>
            </div>
          </div>

          {/* Cash Card */}
          <div
            onMouseEnter={() => setHoveredTender('CASH')}
            onMouseLeave={() => setHoveredTender('ALL')}
            className="nex-sheen-card nex-panel p-5 bg-white nex-kpi-lift animate-kpi-rise stagger-2 flex flex-col justify-between cursor-default"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#47526B]">
                  Cash Collection
                </span>
                <span className="rounded-xl bg-[#effaf4] border border-[#bde3cf] p-2 text-[#157f5c]">
                  <IndianRupee className="h-3.5 w-3.5" />
                </span>
              </div>
              <p className="mt-3 font-mono-num text-[26px] leading-none font-extrabold tracking-tight text-[#0A1428]">
                {formatINR(animCashPaise)}
              </p>
            </div>
            <div className="mt-4 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#47526B]">
                <span>{collections.cashCount} Cash bill(s)</span>
                <span className="font-mono-num font-bold text-[#157f5c]">{cashPct}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#eaf2ee]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#157f5c] to-[#2bc08e] transition-all duration-700 ease-out"
                  style={{ width: `${cashPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* UPI Card */}
          <div
            onMouseEnter={() => setHoveredTender('UPI')}
            onMouseLeave={() => setHoveredTender('ALL')}
            className="nex-sheen-card nex-panel p-5 bg-white nex-kpi-lift animate-kpi-rise stagger-3 flex flex-col justify-between cursor-default"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#47526B]">
                  UPI / QR Collection
                </span>
                <span className="rounded-xl bg-[#FFF4EC] border border-[#F2CDB3] p-2 text-[#C2440F]">
                  <QrCode className="h-3.5 w-3.5" />
                </span>
              </div>
              <p className="mt-3 font-mono-num text-[26px] leading-none font-extrabold tracking-tight text-[#C2440F]">
                {formatINR(animUpiPaise)}
              </p>
            </div>
            <div className="mt-4 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#47526B]">
                <span>{collections.upiCount} UPI bill(s)</span>
                <span className="font-mono-num font-bold text-[#C2440F]">{upiPct}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#f8ece3]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#C2440F] to-[#f08344] transition-all duration-700 ease-out"
                  style={{ width: `${upiPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Card Collection */}
          <div
            onMouseEnter={() => setHoveredTender('CARD')}
            onMouseLeave={() => setHoveredTender('ALL')}
            className="nex-sheen-card nex-panel p-5 bg-white nex-kpi-lift animate-kpi-rise stagger-4 flex flex-col justify-between cursor-default"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#47526B]">
                  Card Collection
                </span>
                <span className="rounded-xl bg-[#F4F6FA] border border-[#DCE2EC] p-2 text-[#0A1428]">
                  <CreditCard className="h-3.5 w-3.5" />
                </span>
              </div>
              <p className="mt-3 font-mono-num text-[26px] leading-none font-extrabold tracking-tight text-[#0A1428]">
                {formatINR(animCardPaise)}
              </p>
            </div>
            <div className="mt-4 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#47526B]">
                <span>{collections.cardCount} Card bill(s)</span>
                <span className="font-mono-num font-bold text-[#0A1428]">{cardPct}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#ebeff5]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#0A1428] to-[#3f5885] transition-all duration-700 ease-out"
                  style={{ width: `${cardPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Visual Intelligence Grid: Interactive Donut Ring + Trend Pulse Chart */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Interactive Payment Donut */}
          <div className="lg:col-span-5 rounded-2xl border border-[#EBE3D8] bg-gradient-to-br from-[#FFFCF9] to-[#FAF4EC] p-5 flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-5 animate-kpi-rise stagger-2">
            <div className="relative h-40 w-40 shrink-0">
              <svg viewBox="0 0 156 156" className="h-full w-full -rotate-90 drop-shadow-xs">
                <circle
                  cx="78"
                  cy="78"
                  r={donutRadius}
                  fill="none"
                  stroke="#e9dfd3"
                  strokeWidth="18"
                />
                {totalRev > 0 && cashPct > 0 && (
                  <circle
                    cx="78"
                    cy="78"
                    r={donutRadius}
                    fill="none"
                    stroke="#157f5c"
                    strokeWidth={hoveredTender === 'CASH' ? '22' : '18'}
                    strokeDasharray={`${cashArc} ${donutCircumference}`}
                    strokeDashoffset={0}
                    strokeLinecap="butt"
                    className="transition-all duration-500 ease-out cursor-pointer"
                    onMouseEnter={() => setHoveredTender('CASH')}
                    onMouseLeave={() => setHoveredTender('ALL')}
                  />
                )}
                {totalRev > 0 && upiPct > 0 && (
                  <circle
                    cx="78"
                    cy="78"
                    r={donutRadius}
                    fill="none"
                    stroke="#C2440F"
                    strokeWidth={hoveredTender === 'UPI' ? '22' : '18'}
                    strokeDasharray={`${upiArc} ${donutCircumference}`}
                    strokeDashoffset={-cashArc}
                    strokeLinecap="butt"
                    className="transition-all duration-500 ease-out cursor-pointer"
                    onMouseEnter={() => setHoveredTender('UPI')}
                    onMouseLeave={() => setHoveredTender('ALL')}
                  />
                )}
                {totalRev > 0 && cardPct > 0 && (
                  <circle
                    cx="78"
                    cy="78"
                    r={donutRadius}
                    fill="none"
                    stroke="#0A1428"
                    strokeWidth={hoveredTender === 'CARD' ? '22' : '18'}
                    strokeDasharray={`${cardArc} ${donutCircumference}`}
                    strokeDashoffset={-(cashArc + upiArc)}
                    strokeLinecap="butt"
                    className="transition-all duration-500 ease-out cursor-pointer"
                    onMouseEnter={() => setHoveredTender('CARD')}
                    onMouseLeave={() => setHoveredTender('ALL')}
                  />
                )}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
                <span className="text-[9.5px] font-bold uppercase tracking-[0.14em] text-[#47526B]">
                  {centerReadout.label}
                </span>
                <span
                  className="font-mono-num text-sm font-extrabold leading-tight mt-0.5 transition-colors"
                  style={{ color: centerReadout.color }}
                >
                  {centerReadout.value}
                </span>
                <span className="text-[9.5px] font-medium text-[#647188] mt-0.5">
                  {centerReadout.sub}
                </span>
              </div>
            </div>

            <div className="flex-1 w-full space-y-2.5 text-xs">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.15em] text-[#47526B]">
                Interactive Payment Split
              </div>
              {[
                { key: 'CASH' as const, label: 'Cash', pct: cashPct, amt: collections.cashPaise, dot: 'bg-[#157f5c]', text: 'text-[#157f5c]' },
                { key: 'UPI' as const, label: 'UPI / QR', pct: upiPct, amt: collections.upiPaise, dot: 'bg-[#C2440F]', text: 'text-[#C2440F]' },
                { key: 'CARD' as const, label: 'Card', pct: cardPct, amt: collections.cardPaise, dot: 'bg-[#0A1428]', text: 'text-[#0A1428]' },
              ].map((seg) => (
                <button
                  key={seg.key}
                  type="button"
                  onMouseEnter={() => setHoveredTender(seg.key)}
                  onMouseLeave={() => setHoveredTender('ALL')}
                  onClick={() => setHoveredTender((prev) => (prev === seg.key ? 'ALL' : seg.key))}
                  className={`w-full flex items-center justify-between rounded-xl border px-3 py-2 transition-all duration-200 cursor-pointer ${
                    hoveredTender === seg.key
                      ? 'border-[#C2440F]/50 bg-white shadow-sm translate-x-0.5'
                      : 'border-[#EBE3D8] bg-white/65 hover:bg-white'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 font-semibold text-[#0A1428]">
                    <span className={`h-2.5 w-2.5 rounded-full ${seg.dot}`} />
                    {seg.label}
                  </span>
                  <span className="font-mono-num text-[11px]">
                    <strong className={seg.text}>{seg.pct}%</strong>{' '}
                    <span className="text-[#47526B]">· {formatINR(seg.amt)}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Interactive Revenue Pulse Bar Chart */}
          <div className="lg:col-span-7 rounded-2xl border border-[#EBE3D8] bg-white p-5 flex flex-col justify-between gap-4 animate-kpi-rise stagger-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[10.5px] font-bold uppercase tracking-[0.15em] text-[#C2440F]">
                  {filter.mode === 'TEN_YEARS' ? '10-Year Revenue Trend' : 'Last 7 Days Pulse'}
                </p>
                <h4 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
                  {filter.mode === 'TEN_YEARS'
                    ? 'Annual Store Revenue (Click bar to inspect year)'
                    : 'Daily Collections Momentum (Click bar to filter day)'}
                </h4>
              </div>
              {hoveredBarIndex !== null && trendBars[hoveredBarIndex] && (
                <div className="rounded-lg border border-[#F2CDB3] bg-[#FFF4EC] px-3 py-1 font-mono-num text-[11px] font-bold text-[#C2440F] animate-kpi-rise">
                  {trendBars[hoveredBarIndex].label}: {formatINR(trendBars[hoveredBarIndex].valuePaise)} ({trendBars[hoveredBarIndex].count} bills)
                </div>
              )}
            </div>

            <div className="flex h-44 items-end justify-between gap-2 sm:gap-3 border-b border-[#EBE3D8] pb-2 pt-6 px-1">
              {trendBars.map((bar, idx) => {
                const heightPct =
                  maxBarPaise > 0
                    ? Math.max(bar.valuePaise > 0 ? 12 : 4, Math.round((bar.valuePaise / maxBarPaise) * 100))
                    : 6;
                const isPeak = maxBarPaise > 0 && bar.valuePaise === maxBarPaise;
                const isHovered = hoveredBarIndex === idx;
                return (
                  <button
                    key={bar.label}
                    type="button"
                    onMouseEnter={() => setHoveredBarIndex(idx)}
                    onMouseLeave={() => setHoveredBarIndex(null)}
                    onClick={() => {
                      if ('yearFilter' in bar && bar.yearFilter) {
                        setFilter({
                          mode: 'DATE_RANGE',
                          singleDate: todayKey,
                          fromDate: `${bar.yearFilter}-01-01`,
                          toDate: `${bar.yearFilter}-12-31`,
                        });
                      } else if ('dateFilter' in bar && bar.dateFilter) {
                        setFilter((prev) => ({
                          ...prev,
                          mode: 'SINGLE_DATE',
                          singleDate: bar.dateFilter,
                        }));
                      }
                    }}
                    className="group relative flex h-full flex-1 flex-col items-center justify-end gap-1.5 cursor-pointer"
                  >
                    {bar.valuePaise > 0 && (
                      <span
                        className={`font-mono-num text-[9.5px] font-bold transition-all duration-200 ${
                          isHovered || isPeak ? 'text-[#C2440F] -translate-y-0.5' : 'text-[#647188]'
                        }`}
                      >
                        ₹{Math.round(bar.valuePaise / 100)}
                      </span>
                    )}
                    <div className="relative flex w-full max-w-[44px] flex-1 items-end">
                      <div
                        className={`w-full rounded-t-xl animate-bar-rise transition-all duration-300 ${
                          bar.valuePaise <= 0
                            ? 'bg-[#ede6dd]'
                            : isPeak
                              ? 'bg-gradient-to-t from-[#0A1428] via-[#C2440F] to-[#f08344] shadow-[0_8px_18px_-8px_rgba(194,68,15,0.55)]'
                              : isHovered
                                ? 'bg-gradient-to-t from-[#C2440F] to-[#f29a63] shadow-[0_8px_16px_-8px_rgba(194,68,15,0.45)]'
                                : 'bg-gradient-to-t from-[#d96c3b] to-[#f3b58e] group-hover:from-[#C2440F] group-hover:to-[#f08344]'
                        }`}
                        style={{
                          height: `${heightPct}%`,
                          animationDelay: `${idx * 45}ms`,
                        }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-2 px-1">
              {trendBars.map((bar) => (
                <span
                  key={`lbl_${bar.label}`}
                  className="flex-1 text-center font-mono-num text-[10px] font-semibold text-[#47526B] truncate"
                >
                  {bar.label}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Ranked Products Bought Intelligence Table */}
      <section className="nex-panel bg-white overflow-hidden animate-kpi-rise stagger-2">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EBE3D8] bg-gradient-to-r from-[#FAF6F0] via-[#FFF9F4] to-[#FAF6F0] px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#F2CDB3] bg-white text-[#C2440F] shadow-2xs">
              <ShoppingBag className="h-4 w-4" />
            </span>
            <div>
              <h3 className="font-serif-editorial text-xl font-normal text-[#0A1428]">
                Products Bought ({collections.productsBought.length})
              </h3>
              <p className="text-[11px] text-[#47526B]">
                Ranked by revenue generated during {activePeriodLabel}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#47526B]">
            {collections.productsBought.length > 0 && (
              <div className="relative w-full sm:w-52">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7a869c]" />
                <input
                  type="text"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Filter product or SKU..."
                  className="w-full rounded-xl border border-[#EBE3D8] bg-white py-1.5 pl-8 pr-3 text-xs text-[#0A1428] shadow-2xs focus:border-[#C2440F] focus:outline-none transition-colors"
                />
              </div>
            )}
            <span className="rounded-xl border border-[#F2CDB3] bg-white px-3 py-1.5 font-mono-num text-[11px] font-bold text-[#C2440F] shadow-2xs">
              {totalQtySold} total unit(s) sold
            </span>
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#EBE3D8] bg-white px-3 py-1.5 shadow-2xs">
              <Package className="h-3.5 w-3.5 text-[#157f5c]" />
              <span>
                Shelf Items: <strong className="text-[#0A1428]">{branchProducts.length}</strong>
                {lowStockCount > 0 ? ` (${lowStockCount} low)` : ''}
              </span>
            </div>
          </div>
        </div>

        {visibleProductsBought.length === 0 ? (
          <div className="py-14 px-6 text-center space-y-2">
            <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-[#EBE3D8] bg-[#FAF6F0] text-[#C2440F]">
              <ShoppingBag className="h-5 w-5" />
            </div>
            <p className="text-xs font-semibold text-[#0A1428]">
              {productSearch.trim()
                ? `No sold items match "${productSearch.trim()}"`
                : 'No items sold in this window'}
            </p>
            <p className="text-xs text-[#47526B]">
              {productSearch.trim()
                ? 'Clear the filter box to see all products sold in this period.'
                : 'Pick another date, click any bar above, or switch to 7D / Month / 10Y to explore sales.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#EBE3D8] bg-[#FCFAF7] text-[10.5px] uppercase tracking-wider text-[#47526B]">
                <tr>
                  <th className="px-6 py-3 font-bold">Product</th>
                  <th className="px-5 py-3 font-bold">Qty Bought</th>
                  <th className="px-5 py-3 font-bold">Orders</th>
                  <th className="px-5 py-3 font-bold">Avg Price</th>
                  <th className="px-6 py-3 font-bold text-right">Revenue &amp; Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBE3D8]">
                {visibleProductsBought.map((item, idx) => {
                  const shareWidth =
                    topProductRevenue > 0
                      ? Math.max(8, Math.round((item.revenuePaise / topProductRevenue) * 100))
                      : 0;
                  const shareOfTotal =
                    totalRev > 0 ? Math.round((item.revenuePaise / totalRev) * 100) : 0;
                  return (
                    <tr
                      key={item.productId}
                      style={{ animationDelay: `${idx * 45}ms` }}
                      className="group animate-row-slide hover:bg-gradient-to-r hover:from-[#FFF8F2] hover:to-transparent transition-all duration-150"
                    >
                      <td className="px-6 py-3.5">
                        <div className="flex items-center gap-3.5">
                          <span
                            className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono-num text-[10px] font-bold transition-transform duration-200 group-hover:scale-110 ${
                              idx === 0
                                ? 'bg-gradient-to-br from-[#C2440F] to-[#eb7a3c] text-white shadow-sm'
                                : 'bg-[#FAF6F0] border border-[#EBE3D8] text-[#47526B]'
                            }`}
                          >
                            {idx === 0 ? <Award className="h-3.5 w-3.5" /> : idx + 1}
                          </span>
                          <img
                            src={resolveProductImage({
                              name: item.name,
                              imageUrl: item.imageUrl,
                              category: item.category,
                            })}
                            alt={item.name}
                            className={`h-11 w-12 rounded-xl border border-[#EBE3D8] bg-white shrink-0 shadow-2xs transition-transform duration-200 group-hover:scale-105 ${
                              isPlaceholderArtUrl(item.imageUrl)
                                ? 'object-cover'
                                : 'object-contain p-1'
                            }`}
                          />
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-[#0A1428] text-[13px]">
                                {item.name}
                              </span>
                              {idx === 0 && (
                                <span className="rounded-full border border-[#F2CDB3] bg-[#FFF4EC] px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-[#C2440F]">
                                  Top Seller
                                </span>
                              )}
                            </div>
                            <div className="font-mono-num text-[10px] text-[#47526B]">
                              {item.sku} · {item.category}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 font-mono-num font-bold text-[#0A1428]">
                        {item.qtyBought}
                      </td>
                      <td className="px-5 py-3.5 font-mono-num text-[#47526B]">
                        {item.ordersCount}
                      </td>
                      <td className="px-5 py-3.5 font-mono-num text-[#47526B]">
                        {formatINR(item.avgUnitPaise)}
                      </td>
                      <td className="px-6 py-3.5 text-right">
                        <div className="inline-flex flex-col items-end gap-1.5 min-w-[140px]">
                          <div className="flex items-baseline gap-2">
                            <span className="font-mono-num text-[10px] font-semibold text-[#647188]">
                              {shareOfTotal}%
                            </span>
                            <span className="font-mono-num text-[13px] font-extrabold text-[#C2440F]">
                              {formatINR(item.revenuePaise)}
                            </span>
                          </div>
                          <div className="h-1.5 w-32 overflow-hidden rounded-full bg-[#f5eae1]">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#C2440F] to-[#f08344] animate-bar-grow transition-all duration-700"
                              style={{ width: `${shareWidth}%` }}
                            />
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
