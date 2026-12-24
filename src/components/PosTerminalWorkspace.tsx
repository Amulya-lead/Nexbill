import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Barcode,
  CheckCircle2,
  CreditCard,
  IndianRupee,
  KeyRound,
  Minus,
  PackagePlus,
  Plus,
  Printer,
  QrCode,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { computeAuthoritativeCartTotals, formatINR } from '../core/money';
import {
  addProduct,
  commitCheckout,
  getTenantScopedProducts,
  resolveProductByScan,
  verifyTenantManagerPin,
} from '../core/retailStore';
import type { CartItem, NexBillState, PaymentMethod, Product, SaleInvoice } from '../core/types';

interface PosTerminalWorkspaceProps {
  state: NexBillState;
  onUpdateState: (next: NexBillState) => void;
  onCounterChange: (counterId: string) => void;
  onOpenInventory: () => void;
}

const CATEGORIES: Array<'ALL' | Product['category']> = [
  'ALL',
  'Fresh & Dairy',
  'Staples & Grains',
  'Beverages',
  'Snacks & Bakery',
  'Personal Care',
  'Home Essentials',
];

function createCheckoutRef(counterId: string): string {
  return `bill_${counterId.toLowerCase()}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function buildThermalReceiptHtml(receipt: SaleInvoice, storeName: string, branchAddress: string, gstin: string): string {
  const rows = receipt.lines
    .map(
      (l) =>
        `<tr><td>${l.qty}× ${l.name}</td><td style="text-align:right;font-weight:bold;">${formatINR(l.lineTotalPaise)}</td></tr>`,
    )
    .join('');
  return `<!doctype html><html><head><style>
    body{font-family:monospace;font-size:12px;width:280px;margin:10px auto;color:#111;}
    h2{margin:0;text-align:center;font-size:15px;}
    p{margin:3px 0;text-align:center;font-size:11px;}
    table{width:100%;border-collapse:collapse;margin:8px 0;border-top:1px dashed #666;border-bottom:1px dashed #666;}
    td{padding:4px 0;}
    .tot{font-size:14px;font-weight:bold;margin-top:6px;display:flex;justify-content:space-between;}
  </style></head><body>
    <h2>${storeName}</h2>
    <p>${branchAddress}</p>
    <p>GSTIN: ${gstin}</p>
    <p>Bill: ${receipt.invoiceNumber} · ${receipt.counterId}</p>
    <table>${rows}</table>
    <div style="display:flex;justify-content:space-between;"><span>Taxable</span><span>${formatINR(receipt.taxableTotalPaise)}</span></div>
    <div style="display:flex;justify-content:space-between;"><span>CGST + SGST</span><span>${formatINR(receipt.cgstTotalPaise + receipt.sgstTotalPaise)}</span></div>
    <div class="tot"><span>TOTAL (${receipt.payment.method})</span><span>${formatINR(receipt.grandTotalPaise)}</span></div>
    <p style="margin-top:10px;">Thank you for shopping with us!</p>
  </body></html>`;
}

export const PosTerminalWorkspace: React.FC<PosTerminalWorkspaceProps> = ({
  state,
  onUpdateState,
  onCounterChange,
  onOpenInventory,
}) => {
  const scanInputRef = useRef<HTMLInputElement>(null);
  const [scanInput, setScanInput] = useState('');
  const [searchFilter, setSearchFilter] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'ALL' | Product['category']>('ALL');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [customerPhone, setCustomerPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [cashTenderedRupees, setCashTenderedRupees] = useState('');
  const [managerPinInput, setManagerPinInput] = useState('');
  const [managerPinUnlocked, setManagerPinUnlocked] = useState(false);
  const [checkoutRef, setCheckoutRef] = useState(() => createCheckoutRef(state.activeCounterId));

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'warning';
    text: string;
    unmatchedScan?: string;
  } | null>(null);
  const [lastReceipt, setLastReceipt] = useState<SaleInvoice | null>(null);

  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [qaName, setQaName] = useState('');
  const [qaBarcode, setQaBarcode] = useState('');
  const [qaSku, setQaSku] = useState('');
  const [qaCategory, setQaCategory] = useState<Product['category']>('Fresh & Dairy');
  const [qaGst, setQaGst] = useState<0 | 5 | 12 | 18>(5);
  const [qaSellRupees, setQaSellRupees] = useState('');
  const [qaMrpRupees, setQaMrpRupees] = useState('');
  const [qaStockQty, setQaStockQty] = useState(25);
  const [qaAddToCart, setQaAddToCart] = useState(true);
  const [qaError, setQaError] = useState<string | null>(null);

  useEffect(() => {
    setCart([]);
    setLastReceipt(null);
    setFeedback(null);
    setManagerPinUnlocked(false);
    setManagerPinInput('');
    setCheckoutRef(createCheckoutRef(state.activeCounterId));
  }, [state.activeTenantId, state.activeBranchId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        scanInputRef.current?.focus();
      } else if (e.key === 'Escape' && document.activeElement === scanInputRef.current) {
        setScanInput('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const branchProducts = useMemo(() => getTenantScopedProducts(state), [state]);
  const branch = state.branches.find((b) => b.id === state.activeBranchId)!;
  const tenant = state.tenants.find((t) => t.id === state.activeTenantId)!;

  const scanSuggestions = useMemo(() => {
    const q = scanInput.trim().toLowerCase();
    if (!q) return [];
    return branchProducts
      .filter(
        (p) =>
          p.barcode.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q),
      )
      .slice(0, 5);
  }, [branchProducts, scanInput]);

  const filteredProducts = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    return branchProducts.filter((p) => {
      const catMatch = selectedCategory === 'ALL' || p.category === selectedCategory;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.includes(q)
      );
    });
  }, [branchProducts, searchFilter, selectedCategory]);

  const totals = useMemo(() => computeAuthoritativeCartTotals(cart), [cart]);

  const addProductToCart = (product: Product) => {
    if (product.stockQty <= 0) {
      setFeedback({
        type: 'error',
        text: `${product.name} is currently out of stock in this branch.`,
      });
      return;
    }
    setCart((prev) => {
      const existing = prev.find((i) => i.productId === product.id);
      if (existing) {
        if (existing.qty + 1 > product.stockQty) {
          setFeedback({
            type: 'warning',
            text: `Only ${product.stockQty} unit(s) of ${product.name} available in ${branch.name}.`,
          });
          return prev;
        }
        return prev.map((i) => (i.productId === product.id ? { ...i, qty: i.qty + 1 } : i));
      }
      return [
        ...prev,
        {
          productId: product.id,
          sku: product.sku,
          barcode: product.barcode,
          name: product.name,
          gstRatePct: product.gstRatePct,
          unitPricePaise: product.sellingPricePaise,
          qty: 1,
          discountPct: 0,
          priceVersion: product.priceVersion,
        },
      ];
    });
    setFeedback(null);
  };

  const openQuickAddWithBarcode = (barcodeRaw = '') => {
    const clean = barcodeRaw.trim();
    const suggestedBarcode = clean || `890${Math.floor(10000 + Math.random() * 89999)}`;
    const suggestedSku = `SKU-${suggestedBarcode.slice(-5).toUpperCase()}`;
    setQaBarcode(suggestedBarcode);
    setQaSku(suggestedSku);
    setQaName('');
    setQaSellRupees('');
    setQaMrpRupees('');
    setQaStockQty(25);
    setQaAddToCart(true);
    setQaError(null);
    setShowQuickAdd(true);
  };

  const handleQuickAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const sellPaise = Math.round(Number(qaSellRupees) * 100);
    const mrpPaise = Math.round(Number(qaMrpRupees || qaSellRupees) * 100);
    const res = addProduct(state, {
      name: qaName,
      sku: qaSku || `SKU-${Date.now().toString(36).slice(-4)}`,
      barcode: qaBarcode,
      category: qaCategory,
      unit: 'Unit',
      hsnCode: '2106',
      gstRatePct: qaGst,
      mrpPaise,
      sellingPricePaise: sellPaise,
      costPricePaise: Math.round(sellPaise * 0.78),
      stockQty: qaStockQty,
      reorderLevel: 5,
      batchNo: `B-${new Date().toISOString().slice(2, 7).replace('-', '')}`,
      expiryDate: '2027-12-31',
    });
    if (!res.ok || !res.product) {
      setQaError(res.error ?? 'Could not save product.');
      return;
    }
    onUpdateState(res.state);
    if (qaAddToCart && res.product.stockQty > 0) {
      addProductToCart(res.product);
    }
    setShowQuickAdd(false);
    setScanInput('');
    setFeedback({
      type: 'success',
      text: `Added ${res.product.name} (${res.product.barcode})${qaAddToCart ? ' to catalogue & active cart' : ' to catalogue'}.`,
    });
    scanInputRef.current?.focus();
  };

  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = scanInput.trim();
    if (!q) return;
    const resolved = resolveProductByScan(state, q) ?? scanSuggestions[0];
    if (!resolved) {
      setFeedback({
        type: 'warning',
        text: `No item found for "${q}" in ${branch.name}.`,
        unmatchedScan: q,
      });
      return;
    }
    addProductToCart(resolved);
    setScanInput('');
  };

  const updateCartQty = (productId: string, delta: number) => {
    const product = branchProducts.find((p) => p.id === productId);
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId !== productId) return item;
          const nextQty = item.qty + delta;
          if (nextQty <= 0) return null;
          if (product && nextQty > product.stockQty) {
            setFeedback({
              type: 'warning',
              text: `Maximum available stock reached (${product.stockQty} on shelf).`,
            });
            return item;
          }
          return { ...item, qty: nextQty };
        })
        .filter((x): x is CartItem => x !== null),
    );
  };

  const updateCartDiscount = (productId: string, discountPct: number) => {
    const safe = Math.min(35, Math.max(0, Math.round(discountPct)));
    setCart((prev) =>
      prev.map((item) => (item.productId === productId ? { ...item, discountPct: safe } : item)),
    );
  };

  const handleUnlockPin = () => {
    if (verifyTenantManagerPin(state, managerPinInput)) {
      setManagerPinUnlocked(true);
      setFeedback({
        type: 'success',
        text: 'Manager approval PIN verified for this bill.',
      });
    } else {
      setFeedback({
        type: 'error',
        text: 'Incorrect Manager Approval PIN.',
      });
    }
  };

  const handleCompleteBill = () => {
    const cashPaise =
      paymentMethod === 'CASH'
        ? cashTenderedRupees.trim()
          ? Math.round(Number(cashTenderedRupees) * 100)
          : totals.grandTotalPaise
        : undefined;

    const result = commitCheckout(state, {
      idempotencyKey: checkoutRef,
      counterId: state.activeCounterId,
      customerPhone,
      items: cart,
      paymentMethod,
      cashTenderedPaise: cashPaise,
      managerApprovedOfflinePin: managerPinUnlocked,
    });

    onUpdateState(result.state);

    if (!result.ok) {
      setFeedback({ type: 'error', text: result.error ?? 'Unable to complete bill.' });
      return;
    }

    if (result.invoice) {
      setLastReceipt(result.invoice);
      setFeedback({
        type: result.invoice.payment.status === 'PENDING_RECONCILIATION' ? 'warning' : 'success',
        text:
          result.invoice.payment.status === 'PENDING_RECONCILIATION'
            ? `Bill ${result.invoice.invoiceNumber} saved! UPI payment will be confirmed automatically once internet reconnects.`
            : `Bill ${result.invoice.invoiceNumber} (${formatINR(result.invoice.grandTotalPaise)}) completed!`,
      });
      setCart([]);
      setCashTenderedRupees('');
      setManagerPinUnlocked(false);
      setManagerPinInput('');
      setCheckoutRef(createCheckoutRef(state.activeCounterId));
    }
  };

  const handlePrintReceipt = async () => {
    if (!lastReceipt) return;
    if (window.nexbillDesktop) {
      const html = buildThermalReceiptHtml(lastReceipt, tenant.name, branch.address, tenant.gstin);
      await window.nexbillDesktop.printThermalReceipt(html);
      return;
    }
    window.print();
  };

  const parsedCashPaise = cashTenderedRupees.trim()
    ? Math.round(Number(cashTenderedRupees) * 100)
    : totals.grandTotalPaise;
  const changeDuePaise = Math.max(0, parsedCashPaise - totals.grandTotalPaise);

  const needsManagerPin =
    totals.maxDiscountPctApplied >
      (state.activeRole === 'CASHIER' ? 5 : state.activeRole === 'INVENTORY_STAFF' ? 0 : 35) &&
    !managerPinUnlocked;

  const counterLabels = Array.from(
    { length: Math.min(6, Math.max(1, branch.activeCounters)) },
    (_, i) => `CTR-0${i + 1}`,
  );

  return (
    <div className="space-y-5">
      {/* Counter Scanner & Hardware Control Strip */}
      <div className="nex-panel p-4 border-l-[3px] border-l-[#bf430a]">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <form onSubmit={handleBarcodeSubmit} className="flex flex-1 items-center gap-2 relative">
          <div className="relative flex-1">
            <Barcode className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#bf430a]" />
            <input
              ref={scanInputRef}
              type="text"
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              placeholder="Scan barcode, SKU, or type item name + Enter"
              className="w-full rounded-lg border border-[#dfd5ca] bg-[#faf7f2] py-2.5 pl-10 pr-20 font-mono-num text-xs text-[#071226] placeholder:font-sans placeholder:text-[#7a869c] focus:border-[#bf430a] focus:bg-white focus:outline-none"
            />
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-[#dfd5ca] bg-white px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-[#647188]">
              F2 Scan
            </span>
            {scanInput.trim().length > 0 && (
              <div className="absolute left-0 right-0 top-full z-30 mt-1.5 rounded-lg border border-[#e4dcd3] bg-white p-1 shadow-xl">
                {scanSuggestions.map((sug) => (
                  <button
                    key={sug.id}
                    type="button"
                    onClick={() => {
                      addProductToCart(sug);
                      setScanInput('');
                    }}
                    className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-xs hover:bg-[#fff4ec] cursor-pointer"
                  >
                    <div>
                      <span className="font-bold text-[#071226]">{sug.name}</span>
                      <span className="ml-2 font-mono-num text-[10px] text-[#647188]">
                        {sug.barcode} · {sug.sku} · {sug.stockQty} left
                      </span>
                    </div>
                    <span className="font-mono-num font-bold text-[#bf430a]">
                      {formatINR(sug.sellingPricePaise)}
                    </span>
                  </button>
                ))}
                {scanSuggestions.length === 0 && (
                  <button
                    type="button"
                    onClick={() => openQuickAddWithBarcode(scanInput)}
                    className="flex w-full items-center justify-between rounded-md px-3 py-2.5 text-left text-xs font-semibold text-[#bf430a] hover:bg-[#fff4ec] cursor-pointer"
                  >
                    <span>+ Quick-add new item with barcode “{scanInput.trim()}”</span>
                    <span className="text-[11px] underline">Create &amp; Scan</span>
                  </button>
                )}
              </div>
            )}
          </div>
          <button
            type="submit"
            className="btn-burnt rounded-lg px-5 py-2.5 text-xs font-semibold shrink-0 cursor-pointer"
          >
            Add Item
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#647188] mr-1">
            Counter
          </span>
          {counterLabels.map((ctr) => (
            <button
              key={ctr}
              type="button"
              onClick={() => onCounterChange(ctr)}
              className={`rounded-lg px-3 py-1.5 font-mono-num text-xs font-bold transition-colors cursor-pointer ${
                state.activeCounterId === ctr
                  ? 'bg-[#071226] text-white'
                  : 'border border-[#e4dcd3] bg-[#faf7f2] text-[#3f5273] hover:border-[#bf430a]'
              }`}
            >
              {ctr}
            </button>
          ))}
        </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex flex-wrap items-center gap-2.5 rounded-lg border px-4 py-2.5 text-xs font-medium ${
            feedback.type === 'success'
              ? 'border-[#bde3cf] bg-[#effaf4] text-[#13694b]'
              : feedback.type === 'warning'
                ? 'border-[#f3d1a0] bg-[#fff8ec] text-[#9b4809]'
                : 'border-[#f4c0c0] bg-[#fef3f3] text-[#a71d1d]'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span className="flex-1">{feedback.text}</span>
          {feedback.unmatchedScan && (
            <button
              type="button"
              onClick={() => openQuickAddWithBarcode(feedback.unmatchedScan)}
              className="rounded-md bg-[#bf430a] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#993407] cursor-pointer"
            >
              + Add “{feedback.unmatchedScan}” as New Item
            </button>
          )}
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="font-bold underline cursor-pointer"
          >
            Close
          </button>
        </div>
      )}

      {showQuickAdd && (
        <form
          onSubmit={handleQuickAddSubmit}
          className="nex-panel bg-[#FAF8F5] p-5 space-y-4 border border-[#e3d7cb] animate-card-enter"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-[#071226]">
                Quick-Add Item to {branch.name}
              </h3>
              <p className="text-xs text-[#647188]">
                Saves product to store catalogue and optionally adds 1 unit to the current bill.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowQuickAdd(false)}
              className="rounded-lg border border-[#dfd5ca] bg-white px-3 py-1 text-xs font-semibold text-[#4E5968] hover:text-[#071226] cursor-pointer"
            >
              Cancel
            </button>
          </div>

          {qaError && (
            <div className="rounded-lg border border-[#f4c0c0] bg-[#fef3f3] px-3 py-2 text-xs font-semibold text-[#a71d1d]">
              {qaError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block text-xs sm:col-span-2">
              <span className="font-semibold text-[#3f5273]">Product Name *</span>
              <input
                type="text"
                required
                value={qaName}
                onChange={(e) => setQaName(e.target.value)}
                placeholder="e.g. Classic Masala Oats 500g"
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 text-xs text-[#071226] focus:border-[#bf430a] focus:outline-none"
              />
            </label>
            <label className="block text-xs">
              <span className="font-semibold text-[#3f5273]">Barcode *</span>
              <input
                type="text"
                required
                value={qaBarcode}
                onChange={(e) => setQaBarcode(e.target.value)}
                placeholder="e.g. 8901007"
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs text-[#071226] focus:border-[#bf430a] focus:outline-none"
              />
            </label>
            <label className="block text-xs">
              <span className="font-semibold text-[#3f5273]">SKU Code *</span>
              <input
                type="text"
                required
                value={qaSku}
                onChange={(e) => setQaSku(e.target.value)}
                placeholder="e.g. DEM-OAT-500"
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs text-[#071226] focus:border-[#bf430a] focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <label className="block text-xs">
              <span className="font-semibold text-[#3f5273]">Selling Price (₹) *</span>
              <input
                type="number"
                required
                min={1}
                step="0.01"
                value={qaSellRupees}
                onChange={(e) => setQaSellRupees(e.target.value)}
                placeholder="95"
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs focus:border-[#bf430a] focus:outline-none"
              />
            </label>
            <label className="block text-xs">
              <span className="font-semibold text-[#3f5273]">MRP (₹)</span>
              <input
                type="number"
                min={1}
                step="0.01"
                value={qaMrpRupees}
                onChange={(e) => setQaMrpRupees(e.target.value)}
                placeholder={qaSellRupees || '110'}
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs focus:border-[#bf430a] focus:outline-none"
              />
            </label>
            <label className="block text-xs">
              <span className="font-semibold text-[#3f5273]">Opening Stock *</span>
              <input
                type="number"
                required
                min={1}
                value={qaStockQty}
                onChange={(e) => setQaStockQty(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs focus:border-[#bf430a] focus:outline-none"
              />
            </label>
            <label className="block text-xs">
              <span className="font-semibold text-[#3f5273]">GST %</span>
              <select
                value={qaGst}
                onChange={(e) => setQaGst(Number(e.target.value) as 0 | 5 | 12 | 18)}
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs focus:border-[#bf430a] focus:outline-none"
              >
                <option value={0}>0%</option>
                <option value={5}>5%</option>
                <option value={12}>12%</option>
                <option value={18}>18%</option>
              </select>
            </label>
            <label className="block text-xs">
              <span className="font-semibold text-[#3f5273]">Category</span>
              <select
                value={qaCategory}
                onChange={(e) => setQaCategory(e.target.value as Product['category'])}
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 text-xs focus:border-[#bf430a] focus:outline-none"
              >
                <option value="Fresh & Dairy">Fresh & Dairy</option>
                <option value="Staples & Grains">Staples & Grains</option>
                <option value="Beverages">Beverages</option>
                <option value="Snacks & Bakery">Snacks & Bakery</option>
                <option value="Personal Care">Personal Care</option>
                <option value="Home Essentials">Home Essentials</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-[#3f5273] cursor-pointer">
              <input
                type="checkbox"
                checked={qaAddToCart}
                onChange={(e) => setQaAddToCart(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#bf430a]"
              />
              Add 1 unit to active bill immediately
            </label>
            <button
              type="submit"
              className="btn-burnt inline-flex items-center gap-1.5 rounded-lg px-5 py-2.5 text-xs font-semibold cursor-pointer"
            >
              <PackagePlus className="h-3.5 w-3.5" />
              Save Item to Store
            </button>
          </div>
        </form>
      )}

      {/* Main Split-Pane Billing Studio */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="nex-panel p-5 xl:col-span-7 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-[#071226]">
                Store Product Catalogue ({branchProducts.length})
              </h2>
              <p className="text-xs text-[#647188]">
                Scan barcodes above or click any item below to bill
              </p>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => openQuickAddWithBarcode('')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#dfd5ca] bg-[#faf7f2] px-3 py-2 text-xs font-semibold text-[#071226] hover:border-[#bf430a] hover:text-[#bf430a] transition-colors shrink-0 cursor-pointer"
              >
                <PackagePlus className="h-3.5 w-3.5 text-[#bf430a]" />
                Add Item
              </button>
              <div className="relative flex-1 sm:w-56">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7a869c]" />
                <input
                  type="text"
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  placeholder="Filter catalogue…"
                  className="w-full rounded-lg border border-[#dfd5ca] bg-[#faf7f2] py-2 pl-8 pr-3 text-xs text-[#071226] focus:border-[#bf430a] focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-1 border-b border-[#eee7df]">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`border-b-2 px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  selectedCategory === cat
                    ? 'border-[#bf430a] text-[#bf430a]'
                    : 'border-transparent text-[#5d6b83] hover:text-[#071226]'
                }`}
              >
                {cat === 'ALL' ? 'All Aisles' : cat}
              </button>
            ))}
          </div>

          {branchProducts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#dfd6cc] bg-[#faf7f2] py-14 px-6 text-center space-y-3">
              <PackagePlus className="mx-auto h-9 w-9 text-[#bf430a]/70" />
              <h3 className="font-display text-base font-bold text-[#071226]">
                No Products in {branch.name} Yet
              </h3>
              <p className="text-xs text-[#5d6b83] max-w-sm mx-auto">
                Add your store’s products, barcodes, and GST rates in Products & Stock to start
                scanning and billing customers.
              </p>
              <button
                type="button"
                onClick={onOpenInventory}
                className="btn-burnt inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs font-semibold cursor-pointer"
              >
                <PackagePlus className="h-3.5 w-3.5" />
                Add Your First Product
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {filteredProducts.map((product) => {
                const outOfStock = product.stockQty <= 0;
                const lowStock = product.stockQty > 0 && product.stockQty <= product.reorderLevel;
                return (
                  <div
                    key={product.id}
                    className={`rounded-lg border p-3.5 transition-colors ${
                      outOfStock
                        ? 'border-[#f1d5d5] bg-[#fdf7f7] opacity-75'
                        : 'border-[#e4dcd3] bg-white hover:border-[#bf430a]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono-num text-[11px] font-semibold text-[#7a869c]">
                          {product.category} · GST {product.gstRatePct}%
                        </span>
                        <h3 className="mt-0.5 text-sm font-bold text-[#071226] leading-snug line-clamp-2">
                          {product.name}
                        </h3>
                      </div>
                      <span
                        className={`shrink-0 rounded px-2 py-0.5 font-mono-num text-[11px] font-bold ${
                          outOfStock
                            ? 'bg-[#fee2e2] text-[#b91c1c]'
                            : lowStock
                              ? 'bg-[#fef3c7] text-[#b45309]'
                              : 'bg-[#ecfdf5] text-[#157f5c]'
                        }`}
                      >
                        {product.stockQty} left
                      </span>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2 pt-2.5 border-t border-[#f1ebe4]">
                      <div>
                        <span className="font-mono-num text-base font-bold text-[#071226]">
                          {formatINR(product.sellingPricePaise)}
                        </span>
                        {product.mrpPaise > product.sellingPricePaise && (
                          <span className="ml-1.5 font-mono-num text-xs text-[#8b98ae] line-through">
                            {formatINR(product.mrpPaise)}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={outOfStock}
                        onClick={() => addProductToCart(product)}
                        className="btn-navy rounded-lg px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                      >
                        + Add
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Customer Bill & Payment */}
        <div className="nex-panel p-5 xl:col-span-5 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-[#eee7df] pb-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#071226]">
                  Current Customer Bill · {state.activeCounterId}
                </h2>
                <p className="text-xs text-[#647188]">
                  {cart.length} item line(s) · {branch.name}
                </p>
              </div>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#b91c1c] hover:underline cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear Bill
                </button>
              )}
            </div>

            <input
              type="tel"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="Customer Mobile (+91) for e-receipt (optional)"
              className="w-full rounded-lg border border-[#dfd5ca] bg-[#faf7f2] px-3.5 py-2 text-xs text-[#071226] focus:border-[#bf430a] focus:bg-white focus:outline-none"
            />

            {cart.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#dfd6cc] bg-[#faf7f2] py-10 text-center">
                <Barcode className="mx-auto h-8 w-8 text-[#bf430a]/60" />
                <p className="mt-2 text-sm font-semibold text-[#071226]">
                  Till Ready for Next Shopper
                </p>
                <p className="mt-1 text-xs text-[#647188]">
                  Press <span className="font-mono-num font-bold">F2</span> to scan or click{' '}
                  <span className="font-semibold">+ Add</span> on any item.
                </p>
              </div>
            ) : (
              <div className="max-h-64 overflow-y-auto divide-y divide-[#eee7df] rounded-lg border border-[#e4dcd3] bg-white">
                {cart.map((item) => {
                  const computed = totals.lines.find((l) => l.productId === item.productId);
                  return (
                    <div key={item.productId} className="p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-[#071226]">{item.name}</p>
                          <p className="font-mono-num text-[11px] text-[#647188]">
                            {formatINR(item.unitPricePaise)} × {item.qty} · GST {item.gstRatePct}%
                          </p>
                        </div>
                        <span className="font-mono-num text-sm font-bold text-[#071226]">
                          {formatINR(computed?.lineTotalPaise ?? 0)}
                        </span>
                      </div>

                      <div className="mt-2 flex items-center justify-between gap-2">
                        <div className="inline-flex items-center rounded-md border border-[#e4dcd3] bg-[#faf7f2]">
                          <button
                            type="button"
                            onClick={() => updateCartQty(item.productId, -1)}
                            className="p-1.5 text-[#071226] hover:text-[#bf430a] cursor-pointer"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="px-2.5 font-mono-num text-xs font-bold">
                            {item.qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(item.productId, 1)}
                            className="p-1.5 text-[#071226] hover:text-[#bf430a] cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>

                        <label className="inline-flex items-center gap-1.5 text-xs text-[#5d6b83]">
                          Discount %:
                          <input
                            type="number"
                            min={0}
                            max={35}
                            value={item.discountPct}
                            onChange={(e) =>
                              updateCartDiscount(item.productId, Number(e.target.value))
                            }
                            className="w-14 rounded-md border border-[#dfd5ca] bg-[#faf7f2] px-2 py-1 font-mono-num text-xs font-semibold text-[#071226]"
                          />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {needsManagerPin && (
              <div className="rounded-lg border border-[#f2c49c] bg-[#fff4ec] p-3 space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#9b3509]">
                  <KeyRound className="h-4 w-4" />
                  Discount {totals.maxDiscountPctApplied}% requires Manager Approval PIN
                </div>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={managerPinInput}
                    onChange={(e) => setManagerPinInput(e.target.value)}
                    placeholder="Enter Manager PIN"
                    className="flex-1 rounded-md border border-[#e5c5aa] bg-white px-3 py-1.5 font-mono-num text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleUnlockPin}
                    className="btn-navy rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer"
                  >
                    Approve
                  </button>
                </div>
              </div>
            )}

            <div className="rounded-lg border border-[#e4dcd3] bg-[#faf7f2] p-4 space-y-1.5 text-xs">
              <div className="flex justify-between text-[#5d6b83]">
                <span>Item Subtotal</span>
                <span className="font-mono-num">{formatINR(totals.grossSubtotalPaise)}</span>
              </div>
              <div className="flex justify-between text-[#5d6b83]">
                <span>Discounts</span>
                <span className="font-mono-num text-[#bf430a]">
                  -{formatINR(totals.totalDiscountPaise)}
                </span>
              </div>
              <div className="flex justify-between text-[#5d6b83]">
                <span>Includes GST (CGST + SGST)</span>
                <span className="font-mono-num">
                  {formatINR(totals.cgstTotalPaise + totals.sgstTotalPaise)}
                </span>
              </div>
              <div className="mt-2 flex items-baseline justify-between border-t border-[#e4dcd3] pt-2.5">
                <span className="font-display text-sm font-bold text-[#071226]">
                  Total Payable
                </span>
                <span className="font-mono-num text-2xl font-extrabold text-[#bf430a]">
                  {formatINR(totals.grandTotalPaise)}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#5d6b83]">
                Payment Mode
              </span>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'CASH' as const, label: 'Cash', icon: IndianRupee },
                  { id: 'UPI_RAZORPAY' as const, label: 'UPI / QR', icon: QrCode },
                  { id: 'CARD_RAZORPAY' as const, label: 'Card', icon: CreditCard },
                ].map((opt) => {
                  const Icon = opt.icon;
                  const active = paymentMethod === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPaymentMethod(opt.id)}
                      className={`flex items-center justify-center gap-1.5 rounded-lg border py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'border-[#bf430a] bg-[#fff4ec] text-[#9b3509]'
                          : 'border-[#e4dcd3] bg-white text-[#3f5273] hover:border-[#bf430a]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {paymentMethod === 'CASH' && (
                <div className="rounded-lg border border-[#e4dcd3] bg-[#faf7f2] p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#3f5273]">Cash Received (₹)</span>
                    <span className="font-mono-num font-bold text-[#157f5c]">
                      Return Change: {formatINR(changeDuePaise)}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={cashTenderedRupees}
                      onChange={(e) => setCashTenderedRupees(e.target.value)}
                      placeholder={(totals.grandTotalPaise / 100).toFixed(2)}
                      className="flex-1 rounded-md border border-[#dfd5ca] bg-white px-3 py-1.5 font-mono-num text-xs font-bold text-[#071226]"
                    />
                    {[500, 1000, 2000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setCashTenderedRupees(String(amt))}
                        className="rounded-md border border-[#dfd5ca] bg-white px-2.5 py-1 font-mono-num text-xs font-semibold text-[#071226] hover:border-[#bf430a] cursor-pointer"
                      >
                        ₹{amt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {(paymentMethod === 'UPI_RAZORPAY' || paymentMethod === 'CARD_RAZORPAY') && (
                <div className="rounded-lg border border-[#d6e2f5] bg-[#f4f8fe] p-3 text-xs">
                  {state.networkMode === 'OFFLINE_GATEWAY' ? (
                    <p className="text-xs text-[#9b4809] flex items-start gap-1.5">
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      Store is in Offline Mode: you can complete this bill and confirm the UPI
                      receipt once internet returns.
                    </p>
                  ) : (
                    <p className="text-xs text-[#29416d]">
                      Instant digital payment confirmation enabled for {tenant.name}.
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={cart.length === 0}
            onClick={handleCompleteBill}
            className="btn-burnt w-full rounded-lg py-3 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Printer className="h-4 w-4" />
            Complete Bill & Print Receipt ({formatINR(totals.grandTotalPaise)})
          </button>
        </div>
      </div>

      {/* Customer Receipt Preview */}
      {lastReceipt && (
        <section className="nex-panel p-6 animate-card-enter">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
            <div>
              <h3 className="font-display text-base font-bold text-[#071226]">
                Customer GST Receipt Ready
              </h3>
              <p className="text-xs text-[#5d6b83]">Bill {lastReceipt.invoiceNumber} saved</p>
            </div>
            <button
              type="button"
              onClick={handlePrintReceipt}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#e4dcd3] bg-[#faf7f2] px-4 py-2 text-xs font-semibold text-[#071226] hover:border-[#bf430a] cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5 text-[#bf430a]" />
              Print Receipt
            </button>
          </div>

          <div className="mx-auto max-w-md rounded-lg border border-[#dfd5ca] bg-[#fffdf9] p-5 font-mono-num text-xs text-[#1f2c47]">
            <div className="text-center border-b border-dashed border-[#d9cbbd] pb-3">
              <p className="font-display text-base font-extrabold text-[#071226]">
                {tenant.name.toUpperCase()}
              </p>
              <p className="text-[11px] text-[#5d6b83]">{branch.address}</p>
              <p className="text-[11px]">GSTIN: {tenant.gstin}</p>
            </div>
            <div className="my-3 space-y-1 text-[11px]">
              <div className="flex justify-between">
                <span>Bill No: {lastReceipt.invoiceNumber}</span>
                <span>{lastReceipt.counterId}</span>
              </div>
              <div className="flex justify-between">
                <span>Cashier: {lastReceipt.cashierName}</span>
                <span>{lastReceipt.createdOffline ? 'OFFLINE SAVED' : 'PAID'}</span>
              </div>
            </div>
            <div className="border-y border-dashed border-[#d9cbbd] py-2.5 space-y-1.5">
              {lastReceipt.lines.map((line) => (
                <div key={line.productId} className="flex justify-between gap-2">
                  <span className="truncate">
                    {line.qty}× {line.name}
                  </span>
                  <span className="shrink-0 font-semibold">{formatINR(line.lineTotalPaise)}</span>
                </div>
              ))}
            </div>
            <div className="mt-3 space-y-1 text-[11px]">
              <div className="flex justify-between">
                <span>Taxable Value</span>
                <span>{formatINR(lastReceipt.taxableTotalPaise)}</span>
              </div>
              <div className="flex justify-between">
                <span>CGST + SGST</span>
                <span>
                  {formatINR(lastReceipt.cgstTotalPaise + lastReceipt.sgstTotalPaise)}
                </span>
              </div>
              <div className="flex justify-between text-sm font-bold text-[#bf430a] pt-1 border-t border-[#efe4db]">
                <span>TOTAL PAID</span>
                <span>{formatINR(lastReceipt.grandTotalPaise)}</span>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
