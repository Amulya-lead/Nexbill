import { formatINR } from './money';
import type { SaleInvoice } from './types';

export interface ReceiptStoreMeta {
  storeName: string;
  legalName?: string;
  gstin?: string;
  branchName?: string;
  branchAddress?: string;
  city?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function paymentLabel(method: SaleInvoice['payment']['method']): string {
  if (method === 'CASH') return 'Cash';
  if (method === 'UPI_RAZORPAY') return 'UPI / QR';
  if (method === 'CARD_RAZORPAY') return 'Card';
  return 'Split Payment';
}

function buildGstSlabTableHtml(receipt: SaleInvoice): string {
  const byRate = new Map<
    number,
    { rate: number; taxable: number; cgst: number; sgst: number; total: number }
  >();
  for (const line of receipt.lines) {
    const cur = byRate.get(line.gstRatePct) ?? {
      rate: line.gstRatePct,
      taxable: 0,
      cgst: 0,
      sgst: 0,
      total: 0,
    };
    cur.taxable += line.taxablePaise;
    cur.cgst += line.cgstPaise;
    cur.sgst += line.sgstPaise;
    cur.total += line.cgstPaise + line.sgstPaise;
    byRate.set(line.gstRatePct, cur);
  }
  const slabs = Array.from(byRate.values()).sort((a, b) => a.rate - b.rate);
  if (!slabs.length) return '';

  const rows = slabs
    .map(
      (s) => `<tr>
        <td style="padding:4px 6px;font-weight:700;">${s.rate}%</td>
        <td style="padding:4px 6px;text-align:right;">${(s.taxable / 100).toFixed(2)}</td>
        <td style="padding:4px 6px;text-align:right;">${(s.cgst / 100).toFixed(2)}</td>
        <td style="padding:4px 6px;text-align:right;">${(s.sgst / 100).toFixed(2)}</td>
        <td style="padding:4px 6px;text-align:right;font-weight:700;">${(s.total / 100).toFixed(2)}</td>
      </tr>`,
    )
    .join('');

  return `<div class="nb-slab-wrap">
    <div class="nb-slab-title">GST Tax Breakup</div>
    <table class="nb-slab-table">
      <thead><tr><th style="text-align:left;">Slab</th><th style="text-align:right;">Taxable</th><th style="text-align:right;">CGST</th><th style="text-align:right;">SGST</th><th style="text-align:right;">Tax</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>`;
}

function buildBarcodeHtml(invoiceNumber: string): string {
  const seed = invoiceNumber.replace(/[^A-Z0-9]/gi, '');
  const bars: string[] = [];
  for (let i = 0; i < 42; i++) {
    const code = seed.charCodeAt(i % Math.max(1, seed.length)) || 65;
    const width = ((code + i * 7) % 3) + 1;
    const dark = i % 2 === 0 || (code + i) % 5 === 0;
    bars.push(
      `<span style="display:inline-block;width:${width}px;height:34px;background:${dark ? '#0A1428' : 'transparent'};margin-right:1px;"></span>`,
    );
  }
  return `<div style="text-align:center;margin-top:8px;">${bars.join('')}</div>`;
}

function buildReceiptBodyHtml(receipt: SaleInvoice, meta: ReceiptStoreMeta): string {
  const dt = new Date(receipt.createdAt);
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
  const totalUnits = receipt.lines.reduce((acc, l) => acc + l.qty, 0);
  const totalTax = receipt.cgstTotalPaise + receipt.sgstTotalPaise;
  const locationLine = [meta.branchName, meta.branchAddress, meta.city].filter(Boolean).join(' · ');

  const rows = receipt.lines
    .map(
      (l, idx) => `<tr>
        <td class="nb-td-idx">${idx + 1}</td>
        <td class="nb-td-item">
          <div class="nb-item-name">${escapeHtml(l.name)}</div>
          <div class="nb-item-sub">HSN ${escapeHtml(l.sku.slice(0, 6))} · GST ${l.gstRatePct}%</div>
        </td>
        <td class="nb-td-num">${l.qty}</td>
        <td class="nb-td-num">${(l.unitPricePaise / 100).toFixed(2)}</td>
        <td class="nb-td-disc">${l.discountPaise > 0 ? `-${(l.discountPaise / 100).toFixed(0)}` : '—'}</td>
        <td class="nb-td-amt">${(l.lineTotalPaise / 100).toFixed(2)}</td>
      </tr>`,
    )
    .join('');

  const savingsHtml =
    receipt.totalDiscountPaise > 0
      ? `<div class="nb-savings">★ You Saved ${formatINR(receipt.totalDiscountPaise)} on this bill! ★</div>`
      : '';

  const discountRowHtml =
    receipt.totalDiscountPaise > 0
      ? `<div class="nb-row nb-disc-row"><span>Offers &amp; Savings</span><span>-${formatINR(receipt.totalDiscountPaise)}</span></div>`
      : '';

  const changeHtml =
    (receipt.payment.changeReturnedPaise ?? 0) > 0
      ? `<span style="color:#157f5c;font-weight:700;">Change: ${formatINR(receipt.payment.changeReturnedPaise ?? 0)}</span>`
      : '';

  return `<div class="nb-receipt-card">
    <div class="nb-top-ribbon"></div>
    <div class="nb-inner">
      <div class="nb-header">
        <div class="nb-badge">Tax Invoice · Retail Cash Memo</div>
        <h1 class="nb-store">${escapeHtml(meta.storeName)}</h1>
        ${meta.legalName && meta.legalName !== meta.storeName ? `<div class="nb-legal">${escapeHtml(meta.legalName)}</div>` : ''}
        <div class="nb-loc">${escapeHtml(locationLine || 'Supermarket Branch')}</div>
        ${meta.gstin ? `<div class="nb-gstin">GSTIN: ${escapeHtml(meta.gstin)}</div>` : ''}
      </div>

      <div class="nb-meta-grid">
        <div>
          <div class="nb-meta-lbl">Bill No.</div>
          <div class="nb-meta-bill">${escapeHtml(receipt.invoiceNumber)}</div>
        </div>
        <div style="text-align:right;">
          <div class="nb-meta-lbl">Date &amp; Time</div>
          <div class="nb-meta-val">${escapeHtml(dateStr)} · ${escapeHtml(timeStr)}</div>
        </div>
        <div>
          <div class="nb-meta-lbl">Payment Mode</div>
          <div class="nb-meta-val">${escapeHtml(paymentLabel(receipt.payment.method))}</div>
        </div>
        <div style="text-align:right;">
          <div class="nb-meta-lbl">Items / Units</div>
          <div class="nb-meta-val">${receipt.lines.length} line(s) · ${totalUnits} qty</div>
        </div>
      </div>

      <table class="nb-table">
        <thead>
          <tr>
            <th style="text-align:left;">#</th>
            <th style="text-align:left;">Item &amp; HSN</th>
            <th style="text-align:right;">Qty</th>
            <th style="text-align:right;">Rate</th>
            <th style="text-align:right;">Disc</th>
            <th style="text-align:right;">Amt</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>

      <div class="nb-totals">
        <div class="nb-row"><span>Gross Subtotal</span><span>${formatINR(receipt.grossSubtotalPaise)}</span></div>
        ${discountRowHtml}
        <div class="nb-row"><span>Taxable Value</span><span>${formatINR(receipt.taxableTotalPaise)}</span></div>
        <div class="nb-row"><span>CGST + SGST (Included)</span><span>${formatINR(totalTax)}</span></div>
        <div class="nb-grand">
          <div>
            <div class="nb-grand-lbl">Net Payable · Paid</div>
            <div class="nb-grand-sub">Inclusive of all taxes</div>
          </div>
          <div class="nb-grand-val">${formatINR(receipt.grandTotalPaise)}</div>
        </div>
        ${savingsHtml}
        <div class="nb-tender">
          <span>Tendered (${escapeHtml(paymentLabel(receipt.payment.method))}): <strong>${formatINR(receipt.payment.cashTenderedPaise ?? receipt.grandTotalPaise)}</strong></span>
          ${changeHtml}
        </div>
      </div>

      ${buildGstSlabTableHtml(receipt)}

      <div class="nb-footer">
        ${buildBarcodeHtml(receipt.invoiceNumber)}
        <div class="nb-bc-text">${escapeHtml(receipt.invoiceNumber)}</div>
        <div class="nb-thanks">Thank you for shopping with us! Visit again.</div>
        <div class="nb-terms">Please retain this invoice for exchanges within 7 days. Goods once sold with broken seals cannot be returned.</div>
      </div>
    </div>
  </div>`;
}

const RECEIPT_STYLES = `
  .nb-receipt-card {
    width: 390px;
    max-width: 100%;
    margin: 0 auto;
    background: #ffffff;
    border: 1px solid #dfd5ca;
    border-radius: 10px;
    overflow: hidden;
    font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
    color: #0A1428;
    font-size: 11px;
    box-sizing: border-box;
  }
  .nb-top-ribbon {
    height: 6px;
    width: 100%;
    background: linear-gradient(90deg, #0A1428 0%, #C2440F 55%, #E07A47 100%);
  }
  .nb-inner { padding: 14px 16px; }
  .nb-header {
    text-align: center;
    border-bottom: 1px dashed #cfc2b5;
    padding-bottom: 10px;
    margin-bottom: 10px;
  }
  .nb-badge {
    display: inline-block;
    border: 1px solid #F2CDB3;
    background: #FFF4EC;
    color: #C2440F;
    font-size: 8.5px;
    font-weight: 700;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    padding: 2px 9px;
    border-radius: 999px;
  }
  .nb-store {
    margin: 6px 0 2px;
    font-family: Georgia, 'Times New Roman', serif;
    font-size: 22px;
    font-weight: 400;
    color: #0A1428;
  }
  .nb-legal { font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.1em; color: #47526B; }
  .nb-loc { font-size: 10.5px; color: #47526B; margin-top: 2px; }
  .nb-gstin { font-size: 10px; font-weight: 700; color: #0A1428; margin-top: 2px; }
  .nb-meta-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px 10px;
    background: #FAF6F0;
    border: 1px solid #EBE3D8;
    border-radius: 8px;
    padding: 8px 10px;
    margin-bottom: 10px;
  }
  .nb-meta-lbl { font-size: 8.5px; text-transform: uppercase; letter-spacing: 0.1em; color: #47526B; }
  .nb-meta-bill { font-weight: 800; color: #C2440F; font-size: 10.5px; }
  .nb-meta-val { font-weight: 600; color: #0A1428; font-size: 10px; }
  .nb-table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
  .nb-table thead tr { border-top: 1px solid #0A1428; border-bottom: 1px solid #0A1428; }
  .nb-table th { font-size: 9px; text-transform: uppercase; color: #47526B; padding: 5px 3px; letter-spacing: 0.06em; }
  .nb-table td { padding: 6px 3px; vertical-align: top; border-bottom: 1px dashed #e2d8cd; }
  .nb-td-idx { color: #47526B; width: 16px; }
  .nb-item-name { font-weight: 700; color: #0A1428; font-size: 11px; }
  .nb-item-sub { font-size: 9px; color: #647188; margin-top: 1px; }
  .nb-td-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .nb-td-disc { text-align: right; color: #C2440F; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .nb-td-amt { text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .nb-totals { border-top: 1px solid #0A1428; padding-top: 8px; }
  .nb-row { display: flex; justify-content: space-between; margin: 3px 0; color: #47526B; font-size: 10.5px; }
  .nb-row span:last-child { color: #0A1428; font-weight: 600; font-variant-numeric: tabular-nums; }
  .nb-disc-row span { color: #C2440F !important; font-weight: 700 !important; }
  .nb-grand {
    display: flex;
    justify-content: space-between;
    align-items: center;
    background: #0A1428;
    color: #ffffff;
    border-radius: 8px;
    padding: 9px 12px;
    margin-top: 8px;
  }
  .nb-grand-lbl { font-size: 9px; text-transform: uppercase; letter-spacing: 0.14em; color: #F29A63; font-weight: 700; }
  .nb-grand-sub { font-size: 9px; color: #d5dbe6; }
  .nb-grand-val { font-size: 19px; font-weight: 800; font-variant-numeric: tabular-nums; }
  .nb-savings {
    margin-top: 6px;
    border: 1px solid #b9dfd0;
    background: #effaf4;
    color: #13694b;
    text-align: center;
    font-weight: 700;
    font-size: 10.5px;
    padding: 5px 8px;
    border-radius: 6px;
  }
  .nb-tender {
    display: flex;
    justify-content: space-between;
    margin-top: 6px;
    font-size: 10px;
    color: #47526B;
  }
  .nb-slab-wrap { border-top: 1px dashed #cfc2b5; margin-top: 10px; padding-top: 8px; }
  .nb-slab-title { font-size: 9px; text-transform: uppercase; letter-spacing: 0.12em; color: #47526B; font-weight: 700; margin-bottom: 4px; }
  .nb-slab-table { width: 100%; border-collapse: collapse; border: 1px solid #EBE3D8; font-size: 9.5px; font-variant-numeric: tabular-nums; }
  .nb-slab-table thead { background: #FAF6F0; color: #47526B; }
  .nb-slab-table th, .nb-slab-table td { border-bottom: 1px solid #EBE3D8; padding: 3px 5px; }
  .nb-footer { border-top: 1px dashed #cfc2b5; margin-top: 10px; padding-top: 8px; text-align: center; }
  .nb-bc-text { font-size: 9px; letter-spacing: 0.18em; color: #47526B; margin-top: 3px; }
  .nb-thanks { font-family: Georgia, 'Times New Roman', serif; font-style: italic; font-size: 13px; color: #C2440F; margin-top: 6px; }
  .nb-terms { font-size: 8.5px; color: #647188; margin-top: 4px; line-height: 1.35; }
`;

export function buildSaleReceiptHtml(
  receipt: SaleInvoice,
  storeNameOrMeta: string | ReceiptStoreMeta,
  branchName?: string,
  branchAddress?: string,
): string {
  const meta: ReceiptStoreMeta =
    typeof storeNameOrMeta === 'string'
      ? { storeName: storeNameOrMeta, branchName, branchAddress }
      : storeNameOrMeta;

  return `<!doctype html><html><head><meta charset="utf-8" /><title>${escapeHtml(receipt.invoiceNumber)}</title><style>
    @page { size: auto; margin: 8mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { margin: 10px auto; background: #ffffff; padding: 0; }
    ${RECEIPT_STYLES}
  </style></head><body>${buildReceiptBodyHtml(receipt, meta)}</body></html>`;
}

export async function printSaleReceipt(
  receipt: SaleInvoice,
  storeNameOrMeta: string | ReceiptStoreMeta,
  branchName?: string,
  branchAddress?: string,
): Promise<{ ok: boolean; error?: string }> {
  const meta: ReceiptStoreMeta =
    typeof storeNameOrMeta === 'string'
      ? { storeName: storeNameOrMeta, branchName, branchAddress }
      : storeNameOrMeta;
  const fullHtml = buildSaleReceiptHtml(receipt, meta);

  if (typeof window !== 'undefined' && window.nexbillDesktop?.printThermalReceipt) {
    try {
      const res = await window.nexbillDesktop.printThermalReceipt(fullHtml);
      if (!res.ok) {
        return {
          ok: false,
          error: res.error || 'Print was cancelled or no printer was selected.',
        };
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to send receipt to desktop printer.',
      };
    }
  }

  if (typeof document === 'undefined') {
    return { ok: false, error: 'Printing unavailable outside browser.' };
  }

  // Dedicated visible-on-print DOM container (never a 0x0 iframe so Chrome/Edge print full content)
  let root = document.getElementById('nexbill-print-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'nexbill-print-root';
    document.body.appendChild(root);
  }
  root.innerHTML = `<style>${RECEIPT_STYLES}</style>${buildReceiptBodyHtml(receipt, meta)}`;

  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      setTimeout(() => {
        try {
          window.print();
          resolve({ ok: true });
        } catch (err) {
          resolve({
            ok: false,
            error: err instanceof Error ? err.message : 'Browser print dialog could not open.',
          });
        }
      }, 90);
    });
  });
}

export interface ActivityPdfEntry {
  productName: string;
  reasonLabel: string;
  deltaQty: number;
  balanceAfter: number;
  timeText: string;
}

export async function printStockActivityPdfReport(opts: {
  storeName: string;
  branchName: string;
  dateHeading: string;
  entries: ActivityPdfEntry[];
}): Promise<{ ok: boolean; filePath?: string; error?: string }> {
  const rowsHtml = opts.entries
    .map(
      (e, idx) => `<tr>
        <td style="padding:7px 8px;border-bottom:1px solid #ece3d8;color:#47526B;">${idx + 1}</td>
        <td style="padding:7px 8px;border-bottom:1px solid #ece3d8;font-weight:700;color:#0A1428;">${escapeHtml(e.productName)}</td>
        <td style="padding:7px 8px;border-bottom:1px solid #ece3d8;color:#7a2b0b;font-weight:600;">${escapeHtml(e.reasonLabel)}</td>
        <td style="padding:7px 8px;border-bottom:1px solid #ece3d8;text-align:right;font-weight:700;color:${e.deltaQty >= 0 ? '#157f5c' : '#C2440F'};">${e.deltaQty >= 0 ? `+${e.deltaQty}` : e.deltaQty}</td>
        <td style="padding:7px 8px;border-bottom:1px solid #ece3d8;text-align:right;font-weight:700;color:#0A1428;">${e.balanceAfter}</td>
        <td style="padding:7px 8px;border-bottom:1px solid #ece3d8;text-align:right;color:#47526B;">${escapeHtml(e.timeText)}</td>
      </tr>`,
    )
    .join('');

  const bodyHtml = `<div style="width:720px;max-width:100%;margin:0 auto;background:#ffffff;border:1px solid #e7dfd4;border-radius:12px;overflow:hidden;font-family:'Segoe UI',system-ui,sans-serif;color:#0A1428;font-size:12px;">
    <div style="height:6px;background:linear-gradient(90deg,#0A1428 0%,#C2440F 60%,#F29A63 100%);"></div>
    <div style="padding:20px 24px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-end;border-bottom:1px solid #ebe3d8;padding-bottom:12px;margin-bottom:14px;">
        <div>
          <div style="font-size:10px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;color:#C2440F;">Stock Activity PDF Backup</div>
          <h1 style="margin:4px 0 2px;font-family:Georgia,serif;font-size:22px;font-weight:400;color:#0A1428;">${escapeHtml(opts.storeName)}</h1>
          <div style="font-size:11px;color:#47526B;">Branch: ${escapeHtml(opts.branchName)}</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.12em;color:#47526B;">Archive Period</div>
          <div style="font-size:14px;font-weight:700;color:#C2440F;">${escapeHtml(opts.dateHeading)}</div>
          <div style="font-size:10px;color:#647188;">${opts.entries.length} activity record(s)</div>
        </div>
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:11.5px;">
        <thead>
          <tr style="background:#FAF6F0;border-top:1px solid #0A1428;border-bottom:1px solid #0A1428;text-transform:uppercase;font-size:10px;color:#47526B;">
            <th style="padding:8px;text-align:left;">#</th>
            <th style="padding:8px;text-align:left;">Item</th>
            <th style="padding:8px;text-align:left;">Activity</th>
            <th style="padding:8px;text-align:right;">Change</th>
            <th style="padding:8px;text-align:right;">Balance</th>
            <th style="padding:8px;text-align:right;">Time</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div style="margin-top:16px;padding-top:10px;border-top:1px dashed #d5c9bc;display:flex;justify-content:space-between;font-size:10px;color:#647188;">
        <span>NexBill Retail OS · Verified Stock Ledger Backup</span>
        <span>Generated ${new Date().toLocaleString()}</span>
      </div>
    </div>
  </div>`;

  const fullHtml = `<!doctype html><html><head><meta charset="utf-8" /><title>Stock Activity Backup - ${escapeHtml(opts.dateHeading)}</title><style>@page{size:A4;margin:10mm;}*{box-sizing:border-box;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important;}body{margin:0;padding:10px;background:#fff;}</style></head><body>${bodyHtml}</body></html>`;

  const safeSlug = opts.dateHeading.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
  const suggestedFileName = `NexBill-Stock-Activity-${safeSlug || 'backup'}.pdf`;

  return exportHtmlReportAsPdf(fullHtml, bodyHtml, suggestedFileName);
}

/**
 * Shared delivery pipeline for A4 PDF reports (Electron save-pdf dialog -> Electron print -> Browser print-to-PDF).
 */
async function exportHtmlReportAsPdf(
  fullHtml: string,
  bodyHtml: string,
  suggestedFileName: string,
): Promise<{ ok: boolean; filePath?: string; error?: string }> {
  if (typeof window !== 'undefined' && window.nexbillDesktop?.saveHtmlAsPdf) {
    try {
      const res = await window.nexbillDesktop.saveHtmlAsPdf(fullHtml, suggestedFileName);
      if (res.ok) {
        return { ok: true, filePath: res.filePath };
      }
      if (res.canceled || res.error === 'Save cancelled') {
        return { ok: false, error: 'Save cancelled' };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      // If an older Electron main process is still open without nexbill:save-pdf, fall through cleanly
      if (!msg.includes('No handler registered')) {
        return { ok: false, error: msg || 'Desktop PDF export failed.' };
      }
    }
  }

  if (typeof window !== 'undefined' && window.nexbillDesktop?.printThermalReceipt) {
    try {
      const res = await window.nexbillDesktop.printThermalReceipt(fullHtml);
      return res.ok ? { ok: true } : { ok: false, error: res.error || 'PDF print cancelled.' };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Desktop print failed.' };
    }
  }

  if (typeof document === 'undefined') {
    return { ok: false, error: 'PDF printing unavailable outside browser.' };
  }

  let root = document.getElementById('nexbill-print-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'nexbill-print-root';
    document.body.appendChild(root);
  }
  root.innerHTML = bodyHtml;

  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      setTimeout(() => {
        try {
          window.print();
          resolve({ ok: true });
        } catch (err) {
          resolve({ ok: false, error: err instanceof Error ? err.message : 'Print dialog failed.' });
        }
      }, 90);
    });
  });
}

export interface StoreBackupPdfInput {
  fileName: string;
  dateLabel: string;
  backupKind: 'daily' | 'manual';
  storeName: string;
  gstin?: string;
  branchName: string;
  cashPaise: number;
  upiPaise: number;
  cardPaise: number;
  totalRevenuePaise: number;
  gstTotalPaise: number;
  productsCount: number;
  invoices: Array<{
    invoiceNumber: string;
    createdAt: string;
    method: string;
    itemsSummary: string;
    grandTotalPaise: number;
  }>;
}

/**
 * Generates and downloads/prints a formatted A4 Store Backup PDF containing strictly
 * active-store revenue breakdown, tax totals, and stored bills.
 */
export async function printStoreBackupPdfReport(
  opts: StoreBackupPdfInput,
): Promise<{ ok: boolean; filePath?: string; error?: string }> {
  const kindLabel =
    opts.backupKind === 'daily' ? 'Daily Automatic Backup Report' : 'Manual Point-in-Time Backup Report';

  const invoiceRowsHtml = opts.invoices.length
    ? opts.invoices
        .map((inv, idx) => {
          const parsedDate = new Date(inv.createdAt);
          const timeText = Number.isNaN(parsedDate.getTime())
            ? inv.createdAt
            : parsedDate.toLocaleString();
          return `<tr>
            <td style="padding:7px 8px;border-bottom:1px solid #ece3d8;color:#47526B;">${idx + 1}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #ece3d8;font-family:monospace;font-weight:700;color:#0A1428;">${escapeHtml(inv.invoiceNumber)}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #ece3d8;color:#47526B;font-size:10.5px;">${escapeHtml(timeText)}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #ece3d8;font-weight:600;color:#7a2b0b;">${escapeHtml(inv.method)}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #ece3d8;color:#0A1428;">${escapeHtml(inv.itemsSummary)}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #ece3d8;text-align:right;font-weight:700;color:#0A1428;">${escapeHtml(formatINR(inv.grandTotalPaise))}</td>
          </tr>`;
        })
        .join('')
    : `<tr><td colspan="6" style="padding:18px;text-align:center;color:#647188;">No completed bills recorded in this store snapshot.</td></tr>`;

  const bodyHtml = `<div style="width:740px;max-width:100%;margin:0 auto;background:#ffffff;border:1px solid #e7dfd4;border-radius:12px;overflow:hidden;font-family:'Segoe UI',system-ui,sans-serif;color:#0A1428;font-size:12px;">
    <div style="height:6px;background:linear-gradient(90deg,#0A1428 0%,#C2440F 60%,#F29A63 100%);"></div>
    <div style="padding:20px 24px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-end;border-bottom:1px solid #ebe3d8;padding-bottom:12px;margin-bottom:14px;">
        <div>
          <div style="font-size:10px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;color:#C2440F;">${escapeHtml(kindLabel)}</div>
          <h1 style="margin:4px 0 2px;font-family:Georgia,serif;font-size:22px;font-weight:400;color:#0A1428;">${escapeHtml(opts.storeName)}</h1>
          <div style="font-size:11px;color:#47526B;">Branch: ${escapeHtml(opts.branchName)}${opts.gstin ? ` · GSTIN: ${escapeHtml(opts.gstin)}` : ''}</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.12em;color:#47526B;">Snapshot Date</div>
          <div style="font-size:14px;font-weight:700;color:#C2440F;">${escapeHtml(opts.dateLabel)}</div>
          <div style="font-size:10px;color:#647188;font-family:monospace;">${escapeHtml(opts.fileName)}</div>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:14px;">
        <div style="border:1px solid #ebe3d8;background:#FAF6F0;border-radius:8px;padding:10px;">
          <div style="font-size:9px;text-transform:uppercase;letter-spacing:0.1em;color:#47526B;">Total Revenue</div>
          <div style="font-size:15px;font-weight:700;color:#0A1428;margin-top:3px;">${escapeHtml(formatINR(opts.totalRevenuePaise))}</div>
        </div>
        <div style="border:1px solid #ebe3d8;background:#F3FAF6;border-radius:8px;padding:10px;">
          <div style="font-size:9px;text-transform:uppercase;letter-spacing:0.1em;color:#47526B;">Cash</div>
          <div style="font-size:15px;font-weight:700;color:#157f5c;margin-top:3px;">${escapeHtml(formatINR(opts.cashPaise))}</div>
        </div>
        <div style="border:1px solid #ebe3d8;background:#FFF7F2;border-radius:8px;padding:10px;">
          <div style="font-size:9px;text-transform:uppercase;letter-spacing:0.1em;color:#47526B;">UPI / QR</div>
          <div style="font-size:15px;font-weight:700;color:#C2440F;margin-top:3px;">${escapeHtml(formatINR(opts.upiPaise))}</div>
        </div>
        <div style="border:1px solid #ebe3d8;background:#F5F7FA;border-radius:8px;padding:10px;">
          <div style="font-size:9px;text-transform:uppercase;letter-spacing:0.1em;color:#47526B;">Card</div>
          <div style="font-size:15px;font-weight:700;color:#0A1428;margin-top:3px;">${escapeHtml(formatINR(opts.cardPaise))}</div>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;background:#FAF6F0;border:1px solid #ebe3d8;border-radius:8px;padding:8px 12px;margin-bottom:14px;font-size:11px;color:#47526B;">
        <span>Stored Bills: <strong style="color:#0A1428;">${opts.invoices.length}</strong></span>
        <span>GST Collected: <strong style="color:#0A1428;">${escapeHtml(formatINR(opts.gstTotalPaise))}</strong></span>
        <span>Catalogue SKUs: <strong style="color:#0A1428;">${opts.productsCount}</strong></span>
      </div>

      <table style="width:100%;border-collapse:collapse;font-size:11px;">
        <thead>
          <tr style="background:#FAF6F0;border-top:1px solid #0A1428;border-bottom:1px solid #0A1428;text-transform:uppercase;font-size:9.5px;color:#47526B;">
            <th style="padding:8px;text-align:left;">#</th>
            <th style="padding:8px;text-align:left;">Invoice</th>
            <th style="padding:8px;text-align:left;">Date &amp; Time</th>
            <th style="padding:8px;text-align:left;">Tender</th>
            <th style="padding:8px;text-align:left;">Items</th>
            <th style="padding:8px;text-align:right;">Total</th>
          </tr>
        </thead>
        <tbody>${invoiceRowsHtml}</tbody>
      </table>

      <div style="margin-top:16px;padding-top:10px;border-top:1px dashed #d5c9bc;display:flex;justify-content:space-between;font-size:10px;color:#647188;">
        <span>NexBill Retail OS · Confidential Store Ledger Backup</span>
        <span>Generated ${new Date().toLocaleString()}</span>
      </div>
    </div>
  </div>`;

  const fullHtml = `<!doctype html><html><head><meta charset="utf-8" /><title>${escapeHtml(opts.fileName)}</title><style>@page{size:A4;margin:10mm;}*{box-sizing:border-box;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important;}body{margin:0;padding:10px;background:#fff;}</style></head><body>${bodyHtml}</body></html>`;

  const normalizedName = opts.fileName.toLowerCase().endsWith('.pdf')
    ? opts.fileName
    : `${opts.fileName.replace(/\.json$/i, '')}.pdf`;

  return exportHtmlReportAsPdf(fullHtml, bodyHtml, normalizedName);
}
