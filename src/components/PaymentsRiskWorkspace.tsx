import React, { useMemo, useState } from 'react';
import {
  Printer,
  Receipt,
  Search,
  X,
} from 'lucide-react';
import { formatINR } from '../core/money';
import { printSaleReceipt } from '../core/receiptPrinter';
import { StyledTaxInvoiceReceipt } from './StyledTaxInvoiceReceipt';
import type { NexBillState, SaleInvoice } from '../core/types';

interface PaymentsRiskWorkspaceProps {
  state: NexBillState;
  onUpdateState?: (next: NexBillState) => void;
}

export const PaymentsRiskWorkspace: React.FC<PaymentsRiskWorkspaceProps> = ({
  state,
}) => {
  const tenantInvoices = state.invoices.filter((i) => i.tenantId === state.activeTenantId);
  const tenant = state.tenants.find((t) => t.id === state.activeTenantId);

  const [billSearch, setBillSearch] = useState('');
  const [previewBill, setPreviewBill] = useState<SaleInvoice | null>(null);
  const [printNotice, setPrintNotice] = useState<string | null>(null);

  const filteredBills = useMemo(() => {
    const q = billSearch.trim().toLowerCase();
    if (!q) return tenantInvoices;
    return tenantInvoices.filter(
      (i) =>
        i.invoiceNumber.toLowerCase().includes(q) ||
        i.lines.some((l) => l.name.toLowerCase().includes(q)),
    );
  }, [billSearch, tenantInvoices]);

  const handlePrint = async (inv: SaleInvoice) => {
    setPreviewBill(inv);
    const br = state.branches.find((b) => b.id === inv.branchId);
    const res = await printSaleReceipt(inv, {
      storeName: tenant?.name ?? 'NexBill Store',
      legalName: tenant?.legalName,
      gstin: tenant?.gstin,
      branchName: br?.name ?? '',
      branchAddress: br?.address ?? '',
      city: tenant?.city,
    });
    if (!res.ok) {
      setPrintNotice(
        res.error ||
          'No physical printer connected — formatted tax invoice is ready to preview or print above.',
      );
    } else {
      setPrintNotice(`Sent ${inv.invoiceNumber} cleanly to print.`);
    }
  };

  return (
    <div className="space-y-6 animate-card-enter">
      {/* Crisp White & Burnt Orange Sales Header with Glow & Sheen */}
      <section className="nex-sheen-card relative overflow-hidden nex-panel bg-gradient-to-br from-[#FFFCF8] via-white to-[#FFF1E4] border-l-4 border-l-[#C2440F] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 shadow-[0_18px_40px_-24px_rgba(10,20,40,0.18)] animate-kpi-rise">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-[#C2440F]/[0.09] blur-3xl animate-ambient-drift"
        />
        <div className="relative">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#C2440F]">
            {tenant?.operatingMode === 'DARK_STORE'
              ? 'Fulfilled App Orders & Packing Slips'
              : 'Customer Invoices & Printing'}
          </p>
          <h2 className="mt-0.5 font-serif-editorial text-xl font-normal text-[#0A1428]">
            {tenant?.operatingMode === 'DARK_STORE'
              ? 'Dispatch Archive & Manifests'
              : 'Sales & Stored Bills'}
          </h2>
          <p className="mt-0.5 text-xs text-[#47526B]">
            {tenant?.operatingMode === 'DARK_STORE'
              ? 'Every packed and handed-over external app dispatch is archived permanently for partner audit & slip printing.'
              : 'Every billed order is saved permanently and ready to preview or print anytime.'}
          </p>
        </div>
        <span className="rounded-lg border border-[#F2CDB3] bg-[#FFF4EC] px-3.5 py-1.5 font-mono-num text-xs font-semibold text-[#C2440F]">
          {tenantInvoices.length}{' '}
          {tenant?.operatingMode === 'DARK_STORE' ? 'Dispatch(es) Archived' : 'Bill(s) Stored'}
        </span>
      </section>

      {printNotice && (
        <div className="flex items-center justify-between rounded-xl border border-[#F2CDB3] bg-[#FFF8F2] px-4 py-2.5 text-xs font-semibold text-[#C2440F]">
          <span>{printNotice}</span>
          <button
            type="button"
            onClick={() => setPrintNotice(null)}
            className="underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* All Stored Bills Archive (Zero Employee Details) */}
      <section className="nex-panel bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EBE3D8] bg-[#FAF6F0] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-[#C2440F]" />
            <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
              {tenant?.operatingMode === 'DARK_STORE'
                ? `Fulfilled Dispatches (${filteredBills.length})`
                : `Stored Customer Bills (${filteredBills.length})`}
            </h3>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7a869c]" />
            <input
              type="text"
              value={billSearch}
              onChange={(e) => setBillSearch(e.target.value)}
              placeholder="Search bill # or item..."
              className="w-full rounded-lg border border-[#EBE3D8] bg-white py-1.5 pl-8 pr-3 text-xs focus:border-[#C2440F] focus:outline-none"
            />
          </div>
        </div>

        {filteredBills.length === 0 ? (
          <div className="py-14 px-6 text-center text-xs text-[#47526B]">
            Completed customer bills from the Billing Counter will appear here.
          </div>
        ) : (
          <>
            {/* Mobile Stacked Bills Cards */}
            <div className="md:hidden divide-y divide-[#EBE3D8]">
              {filteredBills.map((inv) => (
                <div key={`mob-${inv.id}`} className="p-4 space-y-2.5 bg-white">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono-num text-xs font-bold text-[#C2440F]">
                        {inv.invoiceNumber}
                      </span>
                      <p className="text-[11px] text-[#47526B]">
                        {new Date(inv.createdAt).toLocaleString()}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase shrink-0 ${
                        inv.status === 'RETURNED'
                          ? 'bg-[#fdf2f2] text-[#b91c1c]'
                          : inv.status === 'PARTIALLY_RETURNED'
                            ? 'bg-[#fef3c7] text-[#b45309]'
                            : 'bg-[#effaf4] text-[#157f5c]'
                      }`}
                    >
                      {inv.status.replace('_', ' ')}
                    </span>
                  </div>

                  <p className="text-xs text-[#0A1428] leading-relaxed">
                    {inv.lines.map((l) => `${l.qty}× ${l.name}`).join(', ')}
                  </p>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <div className="text-xs font-mono-num">
                      <span className="text-[#47526B]">
                        {inv.payment.method === 'CASH'
                          ? 'Cash'
                          : inv.payment.method === 'UPI_RAZORPAY'
                            ? 'UPI'
                            : 'Card'}
                        {' · '}
                      </span>
                      <strong className="text-[#0A1428]">{formatINR(inv.grandTotalPaise)}</strong>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handlePrint(inv)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#F2CDB3] bg-[#FFF4EC] px-3 py-1.5 text-[11px] font-semibold text-[#C2440F] hover:bg-[#C2440F] hover:text-white transition-colors cursor-pointer"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Print Bill
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#EBE3D8] bg-[#FCFAF7] text-[11px] uppercase tracking-wider text-[#47526B]">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Bill No.</th>
                    <th className="px-5 py-3 font-semibold">Items Bought</th>
                    <th className="px-5 py-3 font-semibold">Method</th>
                    <th className="px-5 py-3 font-semibold">Status</th>
                    <th className="px-5 py-3 font-semibold">Date &amp; Time</th>
                    <th className="px-5 py-3 font-semibold">Total</th>
                    <th className="px-5 py-3 font-semibold text-right">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBE3D8]">
                  {filteredBills.map((inv) => (
                    <tr key={inv.id} className="hover:bg-[#FFF9F4] transition-colors">
                      <td className="px-5 py-3 font-mono-num font-bold text-[#C2440F]">
                        {inv.invoiceNumber}
                      </td>
                      <td className="px-5 py-3 text-[#0A1428]">
                        {inv.lines.map((l) => `${l.qty}× ${l.name}`).join(', ')}
                      </td>
                      <td className="px-5 py-3 font-mono-num text-[11px] text-[#47526B]">
                        {inv.payment.method === 'CASH'
                          ? 'Cash'
                          : inv.payment.method === 'UPI_RAZORPAY'
                            ? 'UPI'
                            : 'Card'}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                            inv.status === 'RETURNED'
                              ? 'bg-[#fdf2f2] text-[#b91c1c]'
                              : inv.status === 'PARTIALLY_RETURNED'
                                ? 'bg-[#fef3c7] text-[#b45309]'
                                : 'bg-[#effaf4] text-[#157f5c]'
                          }`}
                        >
                          {inv.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-[#47526B]">
                        {new Date(inv.createdAt).toLocaleString()}
                      </td>
                      <td className="px-5 py-3 font-mono-num font-bold text-[#0A1428]">
                        {formatINR(inv.grandTotalPaise)}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void handlePrint(inv)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#F2CDB3] bg-[#FFF4EC] px-3 py-1.5 text-[11px] font-semibold text-[#C2440F] hover:bg-[#C2440F] hover:text-white transition-colors cursor-pointer"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          Print Bill
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Fancy Vijetha / Ratnadeep Style Tax Invoice Preview Modal (Zero Employee Details) */}
      {previewBill && (() => {
        const br = state.branches.find((b) => b.id === previewBill.branchId);
        return (
          <div
            onClick={() => setPreviewBill(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1428]/45 p-4 backdrop-blur-xs animate-backdrop-fade"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="nex-scroll-touch max-w-lg w-full max-h-[90dvh] overflow-y-auto rounded-2xl border border-[#EBE3D8] bg-[#FAF6F0] p-4 sm:p-5 shadow-2xl space-y-4 animate-card-enter"
            >
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#C2440F]">
                    Formatted Tax Invoice
                  </span>
                  <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
                    Print Preview · {previewBill.invoiceNumber}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewBill(null)}
                  aria-label="Close receipt preview"
                  className="rounded-full border border-[#EBE3D8] bg-white p-1.5 text-[#47526B] hover:border-[#C2440F] hover:text-[#C2440F] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <StyledTaxInvoiceReceipt
                invoice={previewBill}
                storeName={tenant?.name ?? 'NexBill Store'}
                legalName={tenant?.legalName}
                gstin={tenant?.gstin}
                branchName={br?.name}
                branchAddress={br?.address}
                city={tenant?.city}
              />

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPreviewBill(null)}
                  className="rounded-xl border border-[#EBE3D8] bg-white px-4 py-2 text-xs font-semibold text-[#47526B] hover:text-[#0A1428] cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => void handlePrint(previewBill)}
                  className="btn-burnt inline-flex items-center gap-2 rounded-xl px-5 py-2 text-xs font-semibold cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Now
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
