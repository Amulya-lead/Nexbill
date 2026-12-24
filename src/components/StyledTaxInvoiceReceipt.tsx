import React from 'react';
import { formatINR } from '../core/money';
import type { SaleInvoice } from '../core/types';

export interface StyledTaxInvoiceReceiptProps {
  invoice: SaleInvoice;
  storeName: string;
  legalName?: string;
  gstin?: string;
  branchName?: string;
  branchAddress?: string;
  city?: string;
  compact?: boolean;
}

interface GstSlabSummary {
  rate: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  totalTaxPaise: number;
}

function buildGstSlabRows(invoice: SaleInvoice): GstSlabSummary[] {
  const byRate = new Map<number, GstSlabSummary>();
  for (const line of invoice.lines) {
    const rate = line.gstRatePct;
    const taxPaise = line.cgstPaise + line.sgstPaise;
    const existing = byRate.get(rate) ?? {
      rate,
      taxablePaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      totalTaxPaise: 0,
    };
    existing.taxablePaise += line.taxablePaise;
    existing.cgstPaise += line.cgstPaise;
    existing.sgstPaise += line.sgstPaise;
    existing.totalTaxPaise += taxPaise;
    byRate.set(rate, existing);
  }
  return Array.from(byRate.values()).sort((a, b) => a.rate - b.rate);
}

function paymentMethodLabel(method: SaleInvoice['payment']['method']): string {
  if (method === 'CASH') return 'Cash';
  if (method === 'UPI_RAZORPAY') return 'UPI / QR';
  if (method === 'CARD_RAZORPAY') return 'Card';
  return 'Split Payment';
}

/**
 * Fancy Indian Supermarket Tax Invoice (Vijetha / Ratnadeep style).
 * Strictly contains zero employee names, emails, or internal actor details.
 */
export const StyledTaxInvoiceReceipt: React.FC<StyledTaxInvoiceReceiptProps> = ({
  invoice,
  storeName,
  legalName,
  gstin,
  branchName,
  branchAddress,
  city,
  compact = false,
}) => {
  const dt = new Date(invoice.createdAt);
  const dateStr = dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timeStr = dt.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  const totalUnits = invoice.lines.reduce((acc, l) => acc + l.qty, 0);
  const totalTaxPaise = invoice.cgstTotalPaise + invoice.sgstTotalPaise;
  const gstSlabs = buildGstSlabRows(invoice);
  const barcodeSeed = invoice.invoiceNumber.replace(/[^A-Z0-9]/gi, '');

  const bars = Array.from({ length: 42 }, (_, idx) => {
    const code = barcodeSeed.charCodeAt(idx % Math.max(1, barcodeSeed.length)) || 65;
    const width = ((code + idx * 7) % 3) + 1;
    const gap = ((code + idx * 3) % 2) + 1;
    return { width, gap, dark: idx % 2 === 0 || (code + idx) % 5 === 0 };
  });

  return (
    <div
      className={`mx-auto w-full rounded-xl border border-[#e3d9ce] bg-white text-[#0A1428] shadow-[0_14px_40px_-24px_rgba(10,20,40,0.28)] overflow-hidden ${
        compact ? 'max-w-[380px]' : 'max-w-[420px]'
      }`}
    >
      {/* Top Burnt Orange Accent Ribbon */}
      <div className="h-1.5 w-full bg-gradient-to-r from-[#0A1428] via-[#C2440F] to-[#E07A47]" />

      <div className="px-5 py-4 space-y-3.5">
        {/* Store Header Block */}
        <div className="text-center space-y-0.5 border-b border-dashed border-[#d5c9bc] pb-3">
          <div className="inline-flex items-center justify-center rounded-full border border-[#F2CDB3] bg-[#FFF4EC] px-3 py-0.5 text-[9px] font-bold uppercase tracking-[0.22em] text-[#C2440F]">
            Tax Invoice · Retail Cash Memo
          </div>
          <h3 className="pt-1 font-serif-editorial text-2xl font-normal tracking-tight text-[#0A1428] leading-tight">
            {storeName}
          </h3>
          {legalName && legalName !== storeName && (
            <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-[#47526B]">
              {legalName}
            </p>
          )}
          <p className="text-[11px] font-medium text-[#47526B]">
            {[branchName, branchAddress, city].filter(Boolean).join(' · ') || 'Supermarket Branch'}
          </p>
          {gstin && (
            <p className="font-mono-num text-[10px] font-semibold text-[#0A1428] tracking-wide">
              GSTIN: {gstin}
            </p>
          )}
        </div>

        {/* Bill Meta Grid */}
        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-lg bg-[#FAF6F0] border border-[#EBE3D8] px-3 py-2 text-[10.5px]">
          <div>
            <span className="text-[#47526B] uppercase tracking-wider text-[9px] block">Bill No.</span>
            <span className="font-mono-num font-bold text-[#C2440F]">{invoice.invoiceNumber}</span>
          </div>
          <div className="text-right">
            <span className="text-[#47526B] uppercase tracking-wider text-[9px] block">
              Date &amp; Time
            </span>
            <span className="font-mono-num font-semibold text-[#0A1428]">
              {dateStr} · {timeStr}
            </span>
          </div>
          <div>
            <span className="text-[#47526B] uppercase tracking-wider text-[9px] block">
              Payment Mode
            </span>
            <span className="font-semibold text-[#0A1428]">
              {paymentMethodLabel(invoice.payment.method)}
            </span>
          </div>
          <div className="text-right">
            <span className="text-[#47526B] uppercase tracking-wider text-[9px] block">
              Items / Units
            </span>
            <span className="font-mono-num font-semibold text-[#0A1428]">
              {invoice.lines.length} line(s) · {totalUnits} qty
            </span>
          </div>
        </div>

        {/* Itemized Table */}
        <div>
          <table className="w-full text-[11px] border-collapse">
            <thead>
              <tr className="border-y border-[#0A1428]/20 text-[9.5px] uppercase tracking-wider text-[#47526B]">
                <th className="py-1.5 pr-1 text-left font-bold">#</th>
                <th className="py-1.5 pr-2 text-left font-bold">Item &amp; HSN</th>
                <th className="py-1.5 px-1 text-right font-bold">Qty</th>
                <th className="py-1.5 px-1 text-right font-bold">Rate</th>
                <th className="py-1.5 px-1 text-right font-bold">Disc</th>
                <th className="py-1.5 pl-1 text-right font-bold">Amt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dashed divide-[#e6ddd2]">
              {invoice.lines.map((line, idx) => (
                <tr key={`${line.productId}-${idx}`} className="align-top">
                  <td className="py-2 pr-1 font-mono-num text-[10px] text-[#47526B]">{idx + 1}</td>
                  <td className="py-2 pr-2">
                    <div className="font-semibold text-[#0A1428] leading-snug">{line.name}</div>
                    <div className="font-mono-num text-[9.5px] text-[#647188]">
                      HSN {line.sku.slice(0, 6)} · GST {line.gstRatePct}%
                    </div>
                  </td>
                  <td className="py-2 px-1 text-right font-mono-num font-semibold text-[#0A1428]">
                    {line.qty}
                  </td>
                  <td className="py-2 px-1 text-right font-mono-num text-[#47526B]">
                    {(line.unitPricePaise / 100).toFixed(2)}
                  </td>
                  <td className="py-2 px-1 text-right font-mono-num text-[#C2440F]">
                    {line.discountPaise > 0 ? `-${(line.discountPaise / 100).toFixed(0)}` : '—'}
                  </td>
                  <td className="py-2 pl-1 text-right font-mono-num font-bold text-[#0A1428]">
                    {(line.lineTotalPaise / 100).toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Totals Summary */}
        <div className="border-t border-[#0A1428]/20 pt-2.5 space-y-1 text-[11px]">
          <div className="flex justify-between text-[#47526B]">
            <span>Gross Subtotal</span>
            <span className="font-mono-num font-semibold text-[#0A1428]">
              {formatINR(invoice.grossSubtotalPaise)}
            </span>
          </div>
          {invoice.totalDiscountPaise > 0 && (
            <div className="flex justify-between font-semibold text-[#C2440F]">
              <span>Offers &amp; Savings</span>
              <span className="font-mono-num">-{formatINR(invoice.totalDiscountPaise)}</span>
            </div>
          )}
          <div className="flex justify-between text-[#47526B]">
            <span>Taxable Value</span>
            <span className="font-mono-num font-semibold text-[#0A1428]">
              {formatINR(invoice.taxableTotalPaise)}
            </span>
          </div>
          <div className="flex justify-between text-[#47526B]">
            <span>CGST + SGST (Included)</span>
            <span className="font-mono-num font-semibold text-[#0A1428]">
              {formatINR(totalTaxPaise)}
            </span>
          </div>

          <div className="mt-2 flex items-center justify-between rounded-lg bg-[#0A1428] px-3.5 py-2.5 text-white">
            <div>
              <span className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-[#F29A63] block">
                Net Payable · Paid
              </span>
              <span className="text-[10px] text-white/75">Inclusive of all taxes</span>
            </div>
            <span className="font-mono-num text-xl font-extrabold tracking-tight text-white">
              {formatINR(invoice.grandTotalPaise)}
            </span>
          </div>

          {invoice.totalDiscountPaise > 0 && (
            <div className="mt-1.5 rounded-lg border border-[#b9dfd0] bg-[#effaf4] px-3 py-1.5 text-center text-[11px] font-bold text-[#13694b]">
              ★ You Saved {formatINR(invoice.totalDiscountPaise)} on this bill! ★
            </div>
          )}

          {/* Tendered / Change */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 text-[10.5px] text-[#47526B]">
            <span>
              Tendered ({paymentMethodLabel(invoice.payment.method)}):{' '}
              <strong className="font-mono-num text-[#0A1428]">
                {formatINR(invoice.payment.cashTenderedPaise ?? invoice.grandTotalPaise)}
              </strong>
            </span>
            {(invoice.payment.changeReturnedPaise ?? 0) > 0 && (
              <span className="font-semibold text-[#157f5c]">
                Change:{' '}
                <strong className="font-mono-num">
                  {formatINR(invoice.payment.changeReturnedPaise ?? 0)}
                </strong>
              </span>
            )}
          </div>
        </div>

        {/* GST Slab Breakup */}
        {gstSlabs.length > 0 && (
          <div className="border-t border-dashed border-[#d5c9bc] pt-2.5">
            <p className="mb-1.5 text-[9.5px] font-bold uppercase tracking-[0.14em] text-[#47526B]">
              GST Tax Breakup
            </p>
            <table className="w-full text-[10px] font-mono-num border border-[#EBE3D8] rounded overflow-hidden">
              <thead className="bg-[#FAF6F0] text-[#47526B]">
                <tr>
                  <th className="px-2 py-1 text-left font-semibold">Slab</th>
                  <th className="px-2 py-1 text-right font-semibold">Taxable</th>
                  <th className="px-2 py-1 text-right font-semibold">CGST</th>
                  <th className="px-2 py-1 text-right font-semibold">SGST</th>
                  <th className="px-2 py-1 text-right font-semibold">Tax</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBE3D8]">
                {gstSlabs.map((slab) => (
                  <tr key={slab.rate}>
                    <td className="px-2 py-1 font-bold text-[#0A1428]">{slab.rate}%</td>
                    <td className="px-2 py-1 text-right">{(slab.taxablePaise / 100).toFixed(2)}</td>
                    <td className="px-2 py-1 text-right">{(slab.cgstPaise / 100).toFixed(2)}</td>
                    <td className="px-2 py-1 text-right">{(slab.sgstPaise / 100).toFixed(2)}</td>
                    <td className="px-2 py-1 text-right font-bold text-[#0A1428]">
                      {(slab.totalTaxPaise / 100).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Decorative Barcode & Footer */}
        <div className="border-t border-dashed border-[#d5c9bc] pt-3 text-center space-y-1.5">
          <div
            className="mx-auto flex h-9 max-w-[230px] items-stretch justify-center gap-[1px]"
            aria-hidden="true"
          >
            {bars.map((b, i) => (
              <span
                key={i}
                style={{ width: `${b.width}px` }}
                className={b.dark ? 'bg-[#0A1428]' : 'bg-transparent'}
              />
            ))}
          </div>
          <p className="font-mono-num text-[9.5px] tracking-[0.2em] text-[#47526B]">
            {invoice.invoiceNumber}
          </p>
          <p className="pt-0.5 font-serif-editorial text-sm italic text-[#C2440F]">
            Thank you for shopping with us! Visit again.
          </p>
          <p className="text-[9px] text-[#647188]">
            Please retain this invoice for exchanges within 7 days. Goods once sold with broken seals cannot be returned.
          </p>
        </div>
      </div>
    </div>
  );
};
