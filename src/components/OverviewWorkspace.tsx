import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  IndianRupee,
  Package,
  QrCode,
  ShoppingBag,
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

export const OverviewWorkspace: React.FC<OverviewWorkspaceProps> = ({
  state,
  onRestoreState,
}) => {
  const todayKey = toLocalDateKey(new Date());
  const currentYear = new Date().getFullYear();

  const [showBackupsPanel, setShowBackupsPanel] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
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
  const cardPct =
    totalRev > 0 ? Math.max(0, 100 - cashPct - upiPct) : 0;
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

  return (
    <div className="space-y-6">
      {/* Executive Overview Banner — Subtle Warm Gradient & Crisp Accent */}
      <section className="relative overflow-hidden nex-panel bg-gradient-to-r from-[#FFFCF8] via-white to-[#FFF4E8] border-l-4 border-l-[#C2440F] p-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between animate-kpi-rise">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-16 h-44 w-44 rounded-full bg-[#C2440F]/[0.06] blur-2xl"
        />
        <div className="relative">
          <div className="inline-flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-[#157f5c] animate-pulse" />
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#C2440F]">
              {tenant.name} · {branch?.name}
            </p>
          </div>
          <h2 className="mt-1 font-serif-editorial text-2xl sm:text-[28px] font-normal tracking-tight text-[#0A1428]">
            Store Dashboard &amp; Collections
          </h2>
          <p className="mt-1 text-xs text-[#47526B]">
            Inspect Cash, UPI, and Card revenue across any date, custom range, or 10-year window, plus products bought.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowBackupsPanel((v) => !v)}
          className="relative inline-flex items-center gap-2 rounded-xl border border-[#F2CDB3] bg-white px-4 py-2.5 text-xs font-semibold text-[#C2440F] shadow-2xs hover:bg-[#C2440F] hover:text-white hover:shadow-md transition-all duration-200 shrink-0 cursor-pointer"
        >
          <CalendarClock className="h-4 w-4" />
          {showBackupsPanel ? 'Close Backups Vault' : 'Backups (Normal & Daily)'}
        </button>
      </section>

      {showBackupsPanel && (
        <BackupVaultPanel
          state={state}
          onRestoreState={(next) => {
            if (onRestoreState) onRestoreState(next);
          }}
        />
      )}

      {/* Collections Section + Interactive Calendar Popup */}
      <section className="nex-panel bg-white p-6 space-y-5 animate-card-enter">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#EBE3D8] pb-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#C2440F]">
              Tender-Wise Revenue
            </p>
            <h3 className="mt-0.5 font-serif-editorial text-xl font-normal text-[#0A1428]">
              Collections · {activePeriodLabel}
            </h3>
            <p className="mt-0.5 text-xs text-[#47526B]">
              {collections.billsCount} bill(s) · GST Included: {formatINR(collections.gstCollectedPaise)}
            </p>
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
              <div className="absolute right-0 top-full z-40 mt-2 w-[330px] sm:w-[370px] rounded-2xl border border-[#EBE3D8] bg-white p-4 shadow-2xl space-y-4 animate-card-enter">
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
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          const d7 = new Date();
                          d7.setDate(d7.getDate() - 6);
                          setFilter((prev) => ({
                            ...prev,
                            mode: 'DATE_RANGE',
                            fromDate: toLocalDateKey(d7),
                            toDate: todayKey,
                          }));
                        }}
                        className="rounded-lg border border-[#EBE3D8] bg-[#FAF6F0] px-2.5 py-1 text-[11px] font-semibold text-[#0A1428] hover:border-[#C2440F] cursor-pointer"
                      >
                        Last 7 Days
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const now = new Date();
                          const firstMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
                          setFilter((prev) => ({
                            ...prev,
                            mode: 'DATE_RANGE',
                            fromDate: firstMonth,
                            toDate: todayKey,
                          }));
                        }}
                        className="rounded-lg border border-[#EBE3D8] bg-[#FAF6F0] px-2.5 py-1 text-[11px] font-semibold text-[#0A1428] hover:border-[#C2440F] cursor-pointer"
                      >
                        This Month
                      </button>
                    </div>
                  </div>
                )}

                {filter.mode === 'TEN_YEARS' && (
                  <div className="space-y-2.5">
                    <p className="text-xs text-[#47526B]">
                      Showing combined revenue and products bought across all 10 years ({currentYear - 9} – {currentYear}). Click any year to filter that year:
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

        {/* Separate Cash / UPI / Card + Hero Total KPI Cards */}
        <div
          key={`${activePeriodLabel}-${totalRev}`}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          {/* Focal Navy Hero Card */}
          <div className="relative overflow-hidden rounded-2xl border border-[#1d3054] bg-gradient-to-br from-[#0A1428] via-[#10203d] to-[#192f57] p-5 text-white shadow-[0_14px_30px_-18px_rgba(10,20,40,0.55)] nex-kpi-lift animate-kpi-rise stagger-1">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-8 -bottom-8 h-28 w-28 rounded-full bg-[#C2440F]/30 blur-2xl"
            />
            <div className="relative flex items-center justify-between">
              <span className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#F29A63]">
                Period Total Revenue
              </span>
              <span className="rounded-lg bg-white/10 border border-white/15 p-1.5 text-[#F29A63]">
                <TrendingUp className="h-3.5 w-3.5" />
              </span>
            </div>
            <p className="relative mt-3 font-mono-num text-[26px] leading-none font-extrabold tracking-tight text-white">
              {formatINR(totalRev)}
            </p>
            <div className="relative mt-3 flex items-center justify-between text-[11px] text-white/75 border-t border-white/10 pt-2.5">
              <span>{collections.billsCount} order(s)</span>
              <span className="font-mono-num font-semibold text-[#F2CDB3]">
                Avg {formatINR(avgBillPaise)}
              </span>
            </div>
          </div>

          {/* Cash Card */}
          <div className="nex-panel p-5 bg-white nex-kpi-lift animate-kpi-rise stagger-2 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#47526B]">
                  Cash Collection
                </span>
                <span className="rounded-xl bg-[#effaf4] border border-[#bde3cf] p-1.5 text-[#157f5c]">
                  <IndianRupee className="h-3.5 w-3.5" />
                </span>
              </div>
              <p className="mt-3 font-mono-num text-2xl font-extrabold tracking-tight text-[#0A1428]">
                {formatINR(collections.cashPaise)}
              </p>
            </div>
            <div className="mt-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#47526B]">
                <span>{collections.cashCount} Cash bill(s)</span>
                <span className="font-mono-num font-bold text-[#157f5c]">{cashPct}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#eef2f0]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#157f5c] to-[#27a87d] transition-all duration-700 ease-out"
                  style={{ width: `${cashPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* UPI Card */}
          <div className="nex-panel p-5 bg-white nex-kpi-lift animate-kpi-rise stagger-3 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#47526B]">
                  UPI / QR Collection
                </span>
                <span className="rounded-xl bg-[#FFF4EC] border border-[#F2CDB3] p-1.5 text-[#C2440F]">
                  <QrCode className="h-3.5 w-3.5" />
                </span>
              </div>
              <p className="mt-3 font-mono-num text-2xl font-extrabold tracking-tight text-[#C2440F]">
                {formatINR(collections.upiPaise)}
              </p>
            </div>
            <div className="mt-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#47526B]">
                <span>{collections.upiCount} UPI bill(s)</span>
                <span className="font-mono-num font-bold text-[#C2440F]">{upiPct}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#f8ede5]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#C2440F] to-[#eb7a3c] transition-all duration-700 ease-out"
                  style={{ width: `${upiPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Card Collection */}
          <div className="nex-panel p-5 bg-white nex-kpi-lift animate-kpi-rise stagger-4 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#47526B]">
                  Card Collection
                </span>
                <span className="rounded-xl bg-[#F4F6FA] border border-[#DCE2EC] p-1.5 text-[#0A1428]">
                  <CreditCard className="h-3.5 w-3.5" />
                </span>
              </div>
              <p className="mt-3 font-mono-num text-2xl font-extrabold tracking-tight text-[#0A1428]">
                {formatINR(collections.cardPaise)}
              </p>
            </div>
            <div className="mt-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#47526B]">
                <span>{collections.cardCount} Card bill(s)</span>
                <span className="font-mono-num font-bold text-[#0A1428]">{cardPct}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#edf0f5]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#0A1428] to-[#3a527a] transition-all duration-700 ease-out"
                  style={{ width: `${cardPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Animated Tender Mix Breakdown Bar */}
        <div className="rounded-xl border border-[#EBE3D8] bg-[#FAF6F0]/80 p-4 space-y-2.5 animate-kpi-rise stagger-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#0A1428]">
              Payment Mode Mix · {activePeriodLabel}
            </span>
            <div className="flex flex-wrap items-center gap-3 font-mono-num text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1.5 text-[#157f5c]">
                <span className="h-2 w-2 rounded-full bg-[#157f5c]" />
                Cash {cashPct}%
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#C2440F]">
                <span className="h-2 w-2 rounded-full bg-[#C2440F]" />
                UPI {upiPct}%
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#0A1428]">
                <span className="h-2 w-2 rounded-full bg-[#0A1428]" />
                Card {cardPct}%
              </span>
            </div>
          </div>

          <div className="flex h-3 w-full overflow-hidden rounded-full bg-[#ebe4db] p-0.5 gap-0.5">
            {totalRev > 0 ? (
              <>
                {cashPct > 0 && (
                  <div
                    title={`Cash: ${formatINR(collections.cashPaise)} (${cashPct}%)`}
                    className="h-full rounded-full bg-gradient-to-r from-[#157f5c] to-[#27a87d] animate-bar-grow transition-all duration-700"
                    style={{ width: `${cashPct}%` }}
                  />
                )}
                {upiPct > 0 && (
                  <div
                    title={`UPI / QR: ${formatINR(collections.upiPaise)} (${upiPct}%)`}
                    className="h-full rounded-full bg-gradient-to-r from-[#C2440F] to-[#eb7a3c] animate-bar-grow transition-all duration-700"
                    style={{ width: `${upiPct}%` }}
                  />
                )}
                {cardPct > 0 && (
                  <div
                    title={`Card: ${formatINR(collections.cardPaise)} (${cardPct}%)`}
                    className="h-full rounded-full bg-gradient-to-r from-[#0A1428] to-[#3a527a] animate-bar-grow transition-all duration-700"
                    style={{ width: `${cardPct}%` }}
                  />
                )}
              </>
            ) : (
              <div className="h-full w-full rounded-full bg-[#dfd7cc]/70" />
            )}
          </div>
        </div>
      </section>

      {/* Products Bought in Selected Date / Range / 10-Year Period */}
      <section className="nex-panel bg-white overflow-hidden animate-card-enter">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EBE3D8] bg-[#FAF6F0] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-4 w-4 text-[#C2440F]" />
            <div>
              <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
                Products Bought ({collections.productsBought.length})
              </h3>
              <p className="text-[11px] text-[#47526B]">
                All items customers bought during {activePeriodLabel}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-[#47526B]">
            <span className="rounded-lg border border-[#F2CDB3] bg-white px-2.5 py-1 font-mono-num text-[11px] font-semibold text-[#C2440F]">
              {totalQtySold} total unit(s) sold
            </span>
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#EBE3D8] bg-white px-2.5 py-1">
              <Package className="h-3.5 w-3.5 text-[#157f5c]" />
              <span>
                Shelf Items: <strong className="text-[#0A1428]">{branchProducts.length}</strong>
                {lowStockCount > 0 ? ` (${lowStockCount} low)` : ''}
              </span>
            </div>
          </div>
        </div>

        {collections.productsBought.length === 0 ? (
          <div className="py-12 px-6 text-center text-xs text-[#47526B]">
            No products were bought in the selected period. Pick another date or switch to From → To / 10 Years in the Calendar popup.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#EBE3D8] bg-[#FCFAF7] text-[11px] uppercase tracking-wider text-[#47526B]">
                <tr>
                  <th className="px-5 py-3 font-semibold">Product</th>
                  <th className="px-5 py-3 font-semibold">Qty Bought</th>
                  <th className="px-5 py-3 font-semibold">Orders</th>
                  <th className="px-5 py-3 font-semibold">Avg Price</th>
                  <th className="px-5 py-3 font-semibold text-right">Revenue &amp; Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBE3D8]">
                {collections.productsBought.map((item, idx) => {
                  const shareWidth =
                    topProductRevenue > 0
                      ? Math.max(8, Math.round((item.revenuePaise / topProductRevenue) * 100))
                      : 0;
                  return (
                    <tr
                      key={item.productId}
                      className="group hover:bg-[#FFF9F4] transition-colors duration-150"
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <span
                            className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono-num text-[10px] font-bold ${
                              idx === 0
                                ? 'bg-[#C2440F] text-white'
                                : 'bg-[#FAF6F0] border border-[#EBE3D8] text-[#47526B]'
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <img
                            src={resolveProductImage({
                              name: item.name,
                              imageUrl: item.imageUrl,
                              category: item.category,
                            })}
                            alt={item.name}
                            className={`h-10 w-11 rounded-xl border border-[#EBE3D8] bg-white shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                              isPlaceholderArtUrl(item.imageUrl)
                                ? 'object-cover'
                                : 'object-contain p-0.5'
                            }`}
                          />
                          <div>
                            <div className="font-bold text-[#0A1428]">{item.name}</div>
                            <div className="font-mono-num text-[10px] text-[#47526B]">{item.sku}</div>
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
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex flex-col items-end gap-1 min-w-[120px]">
                          <span className="font-mono-num font-extrabold text-[#C2440F]">
                            {formatINR(item.revenuePaise)}
                          </span>
                          <div className="h-1.5 w-28 overflow-hidden rounded-full bg-[#f5eae1]">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#C2440F] to-[#eb7a3c] animate-bar-grow transition-all duration-700"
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
