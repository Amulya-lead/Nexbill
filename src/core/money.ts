import type { CartItem, ComputedCartLine, ComputedCartTotals } from './types';

/**
 * Formats integer paise into Indian Rupee notation (e.g. 12450 -> "₹124.50").
 * Strictly avoids floating-point currency storage.
 */
export function formatINR(paise: number, options?: { compact?: boolean; showSign?: boolean }): string {
  const safePaise = Math.trunc(paise);
  const negative = safePaise < 0;
  const absPaise = Math.abs(safePaise);

  if (options?.compact && absPaise >= 10000000) {
    const crores = absPaise / 10000000;
    return `${negative ? '-' : options.showSign ? '+' : ''}₹${crores.toFixed(2)} Cr`;
  }
  if (options?.compact && absPaise >= 100000) {
    const lakhs = absPaise / 100000;
    return `${negative ? '-' : options.showSign ? '+' : ''}₹${lakhs.toFixed(2)} L`;
  }

  const rupees = Math.floor(absPaise / 100);
  const remPaise = absPaise % 100;
  const formattedRupees = rupees.toLocaleString('en-IN');
  const signPrefix = negative ? '-' : options?.showSign && safePaise > 0 ? '+' : '';
  return `${signPrefix}₹${formattedRupees}.${String(remPaise).padStart(2, '0')}`;
}

/**
 * Computes authoritative line and cart totals in integer paise.
 * Retail shelf prices in Indian supermarkets are GST-inclusive MRP/selling prices,
 * so tax is extracted cleanly with deterministic integer rounding and split 50/50 into CGST + SGST.
 */
export function computeAuthoritativeCartTotals(items: CartItem[]): ComputedCartTotals {
  let grossSubtotalPaise = 0;
  let totalDiscountPaise = 0;
  let taxableTotalPaise = 0;
  let cgstTotalPaise = 0;
  let sgstTotalPaise = 0;
  let grandTotalPaise = 0;
  let maxDiscountPctApplied = 0;

  const lines: ComputedCartLine[] = items.map((item) => {
    const safeQty = Math.max(1, Math.trunc(item.qty));
    const safeDiscountPct = Math.min(50, Math.max(0, Math.round(item.discountPct)));
    if (safeDiscountPct > maxDiscountPctApplied) {
      maxDiscountPctApplied = safeDiscountPct;
    }

    const grossPaise = Math.trunc(item.unitPricePaise) * safeQty;
    const discountPaise = Math.round((grossPaise * safeDiscountPct) / 100);
    const lineTotalPaise = grossPaise - discountPaise;

    // Extract GST from GST-inclusive selling amount in integer paise
    const rate = item.gstRatePct;
    const taxablePaise =
      rate === 0 ? lineTotalPaise : Math.round((lineTotalPaise * 100) / (100 + rate));
    const totalGstPaise = lineTotalPaise - taxablePaise;
    const cgstPaise = Math.floor(totalGstPaise / 2);
    const sgstPaise = totalGstPaise - cgstPaise;

    grossSubtotalPaise += grossPaise;
    totalDiscountPaise += discountPaise;
    taxableTotalPaise += taxablePaise;
    cgstTotalPaise += cgstPaise;
    sgstTotalPaise += sgstPaise;
    grandTotalPaise += lineTotalPaise;

    return {
      productId: item.productId,
      sku: item.sku,
      name: item.name,
      qty: safeQty,
      unitPricePaise: Math.trunc(item.unitPricePaise),
      grossPaise,
      discountPaise,
      taxablePaise,
      cgstPaise,
      sgstPaise,
      totalGstPaise,
      lineTotalPaise,
      gstRatePct: rate,
    };
  });

  return {
    lines,
    grossSubtotalPaise,
    totalDiscountPaise,
    taxableTotalPaise,
    cgstTotalPaise,
    sgstTotalPaise,
    totalTaxPaise: cgstTotalPaise + sgstTotalPaise,
    grandTotalPaise,
    maxDiscountPctApplied,
  };
}
