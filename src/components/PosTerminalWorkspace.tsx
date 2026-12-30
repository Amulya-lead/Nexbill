import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Barcode,
  CheckCircle2,
  CreditCard,
  IndianRupee,
  Keyboard,
  Minus,
  Pencil,
  Plus,
  Printer,
  QrCode,
  ShoppingBag,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { computeAuthoritativeCartTotals, formatINR } from '../core/money';
import { isPlaceholderArtUrl, resolveProductImage } from '../core/productArt';
import { printSaleReceipt } from '../core/receiptPrinter';
import { StyledTaxInvoiceReceipt } from './StyledTaxInvoiceReceipt';
import { useAutoUpgradeCatalogPhotos } from '../core/useProductPhoto';
import {
  commitCheckout,
  getTenantScopedProducts,
  recordBillingMalpracticeOrCancellation,
  resolveProductByScan,
} from '../core/retailStore';
import type { CartItem, NexBillState, PaymentMethod, Product, SaleInvoice } from '../core/types';

interface PosTerminalWorkspaceProps {
  state: NexBillState;
  onUpdateState: (next: NexBillState) => void;
}

function createCheckoutRef(counterId: string): string {
  return `bill_${counterId.toLowerCase()}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function playScannerTone(kind: 'ok' | 'new') {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(kind === 'ok' ? 1040 : 620, ctx.currentTime);
    if (kind === 'ok') {
      osc.frequency.setValueAtTime(1320, ctx.currentTime + 0.05);
    }
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
  } catch {
    // Ignore audio context restriction
  }
}

export const PosTerminalWorkspace: React.FC<PosTerminalWorkspaceProps> = ({
  state,
  onUpdateState,
}) => {
  const scanInputRef = useRef<HTMLInputElement>(null);
  const manualInputRef = useRef<HTMLInputElement>(null);
  const manualBoxRef = useRef<HTMLDivElement>(null);
  const wedgeBufferRef = useRef<string>('');
  const wedgeLastTimeRef = useRef<number>(0);

  const [entryMode, setEntryMode] = useState<'BARCODE' | 'MANUAL'>('BARCODE');
  const [scanInput, setScanInput] = useState('');
  const [manualQuery, setManualQuery] = useState('');
  const [manualQty, setManualQty] = useState(1);
  const [showManualEditOpts, setShowManualEditOpts] = useState(false);
  const [manualRateRupees, setManualRateRupees] = useState('');
  const [manualOfferPct, setManualOfferPct] = useState(0);
  const [manualOfferLabel, setManualOfferLabel] = useState('');
  const [manualFocused, setManualFocused] = useState(false);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [editingCartItemId, setEditingCartItemId] = useState<string | null>(null);
  const [isBillOpen, setIsBillOpen] = useState(false);
  const [lastHighlightedId, setLastHighlightedId] = useState<string | null>(null);
  const [customerPhone, setCustomerPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [cashTenderedRupees, setCashTenderedRupees] = useState('');
  const [checkoutRef, setCheckoutRef] = useState(() => createCheckoutRef(state.activeCounterId));

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'warning';
    text: string;
  } | null>(null);
  const [stockExceededByProductId, setStockExceededByProductId] = useState<
    Record<string, { requested: number; available: number }>
  >({});
  const [draftQtyByProductId, setDraftQtyByProductId] = useState<Record<string, string>>({});
  const [lastReceipt, setLastReceipt] = useState<SaleInvoice | null>(null);

  const branchProducts = useMemo(() => getTenantScopedProducts(state), [state]);
  const branch = state.branches.find((b) => b.id === state.activeBranchId)!;
  const tenant = state.tenants.find((t) => t.id === state.activeTenantId)!;

  useEffect(() => {
    setCart([]);
    setLastReceipt(null);
    setFeedback(null);
    setStockExceededByProductId({});
    setDraftQtyByProductId({});
    setEditingCartItemId(null);
    setCheckoutRef(createCheckoutRef(state.activeCounterId));
  }, [state.activeTenantId, state.activeBranchId, state.activeCounterId]);

  useAutoUpgradeCatalogPhotos(branchProducts, state, onUpdateState);

  const addProductToCart = useCallback(
    (
      product: Product,
      qtyToAdd = 1,
      overrides?: { customPricePaise?: number; discountPct?: number; offerLabel?: string },
    ) => {
      const requested = Math.max(1, Math.trunc(qtyToAdd || 1));
      if (product.stockQty <= 0) {
        playScannerTone('new');
        setStockExceededByProductId((prev) => ({
          ...prev,
          [product.id]: { requested, available: 0 },
        }));
        setFeedback({
          type: 'error',
          text: `Out of Stock: ${product.name} currently has 0 units available.`,
        });
        return;
      }

      const existingInCart = cart.find((i) => i.productId === product.id);
      const currentQty = existingInCart ? existingInCart.qty : 0;
      const attempted = currentQty + requested;
      if (attempted > product.stockQty) {
        playScannerTone('new');
        setStockExceededByProductId((prev) => ({
          ...prev,
          [product.id]: { requested: attempted, available: product.stockQty },
        }));
        setFeedback({
          type: 'error',
          text: `Out of Stock for quantity ${attempted}: Only ${product.stockQty} unit(s) of ${product.name} available in stock.`,
        });
        return;
      }

      const customPaise =
        overrides?.customPricePaise && overrides.customPricePaise > 0
          ? Math.trunc(overrides.customPricePaise)
          : undefined;
      const safeDiscount =
        overrides?.discountPct !== undefined
          ? Math.min(50, Math.max(0, Math.round(overrides.discountPct)))
          : undefined;
      const safeOfferLabel = overrides?.offerLabel?.trim() || undefined;

      setLastReceipt(null);
      setCart((prev) => {
        const existing = prev.find((i) => i.productId === product.id);
        if (existing) {
          return prev.map((i) =>
            i.productId === product.id
              ? {
                  ...i,
                  qty: i.qty + requested,
                  unitPricePaise: customPaise ?? i.unitPricePaise,
                  priceEdited: customPaise ? true : i.priceEdited,
                  discountPct: safeDiscount ?? i.discountPct,
                  offerLabel: safeOfferLabel ?? i.offerLabel,
                }
              : i,
          );
        }
        return [
          ...prev,
          {
            productId: product.id,
            sku: product.sku,
            barcode: product.barcode,
            name: product.name,
            gstRatePct: product.gstRatePct,
            unitPricePaise: customPaise ?? product.sellingPricePaise,
            priceEdited: Boolean(customPaise && customPaise !== product.sellingPricePaise),
            offerLabel: safeOfferLabel,
            qty: requested,
            discountPct: safeDiscount ?? 0,
            priceVersion: product.priceVersion,
          },
        ];
      });
      setStockExceededByProductId((prev) => {
        if (!prev[product.id]) return prev;
        const copy = { ...prev };
        delete copy[product.id];
        return copy;
      });
      setLastHighlightedId(product.id);
      setFeedback(null);
    },
    [cart],
  );

  const processScannedCode = useCallback(
    (rawQuery: string) => {
      const q = rawQuery.trim();
      if (!q) return;
      const lower = q.toLowerCase();
      const resolved =
        resolveProductByScan(state, q) ??
        branchProducts.find((p) => p.name.toLowerCase() === lower);

      if (!resolved) {
        playScannerTone('new');
        setFeedback({
          type: 'warning',
          text: `Barcode "${q}" was not found in ${branch.name} catalog. Add items via Products & Stock.`,
        });
        setScanInput('');
        return;
      }
      playScannerTone('ok');
      addProductToCart(resolved, 1);
      setScanInput('');
    },
    [addProductToCart, branch.name, branchProducts, state],
  );

  // Hardware USB / Bluetooth barcode scanner keyboard-wedge listener & Esc drawer close
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isBillOpen) {
        setIsBillOpen(false);
        return;
      }
      if (e.key === 'F2') {
        e.preventDefault();
        if (entryMode === 'BARCODE') {
          scanInputRef.current?.focus();
        } else {
          manualInputRef.current?.focus();
        }
        return;
      }
      const target = e.target as HTMLElement | null;
      const isTypingInForm =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');

      if (isTypingInForm) return;

      const now = Date.now();
      if (now - wedgeLastTimeRef.current > 350) {
        wedgeBufferRef.current = '';
      }
      wedgeLastTimeRef.current = now;

      if (e.key === 'Enter' && wedgeBufferRef.current.length >= 3) {
        e.preventDefault();
        const scanned = wedgeBufferRef.current;
        wedgeBufferRef.current = '';
        processScannedCode(scanned);
        return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        wedgeBufferRef.current += e.key;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [entryMode, isBillOpen, processScannedCode]);

  useEffect(() => {
    if (!manualFocused) return;
    const handleOutsideMouseDown = (e: MouseEvent) => {
      if (manualBoxRef.current && !manualBoxRef.current.contains(e.target as Node)) {
        setManualFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideMouseDown);
    return () => document.removeEventListener('mousedown', handleOutsideMouseDown);
  }, [manualFocused]);

  const manualMatches = useMemo(() => {
    const q = manualQuery.trim().toLowerCase();
    if (!q) return branchProducts.slice(0, 15);
    return branchProducts
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q),
      )
      .slice(0, 15);
  }, [branchProducts, manualQuery]);

  const totals = useMemo(() => computeAuthoritativeCartTotals(cart), [cart]);

  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    processScannedCode(scanInput);
  };

  const handleSelectManualProduct = (product: Product) => {
    playScannerTone('ok');
    const parsedRate = manualRateRupees.trim()
      ? Math.round(Number(manualRateRupees) * 100)
      : undefined;
    addProductToCart(product, manualQty, {
      customPricePaise: parsedRate && parsedRate > 0 ? parsedRate : undefined,
      discountPct: manualOfferPct > 0 ? manualOfferPct : undefined,
      offerLabel: manualOfferLabel.trim() || undefined,
    });
    setManualQuery('');
    setManualQty(1);
    setManualRateRupees('');
    setManualOfferPct(0);
    setManualOfferLabel('');
    setManualFocused(false);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = manualQuery.trim().toLowerCase();
    if (!q) {
      setManualFocused(true);
      manualInputRef.current?.focus();
      return;
    }
    const exact =
      branchProducts.find((p) => p.name.toLowerCase() === q || p.barcode.toLowerCase() === q) ??
      manualMatches[0];
    if (!exact) {
      playScannerTone('new');
      setFeedback({
        type: 'warning',
        text: `No matching item "${manualQuery.trim()}" found in ${branch.name}. Add new catalog items in Products & Stock.`,
      });
      return;
    }
    handleSelectManualProduct(exact);
  };

  const updateCartQty = (productId: string, nextQtyRaw: number) => {
    const product = branchProducts.find((p) => p.id === productId);
    const nextQty = Math.trunc(nextQtyRaw);
    if (nextQty <= 0) {
      const removed = cart.find((i) => i.productId === productId);
      setCart((prev) => prev.filter((item) => item.productId !== productId));
      if (removed) {
        onUpdateState(
          recordBillingMalpracticeOrCancellation(state, {
            kind: 'ITEM_REMOVED',
            summary: `Item Voided from Order: ${removed.name}`,
            detail: `Removed ${removed.qty} × ${removed.name} (${formatINR(removed.unitPricePaise * removed.qty)}) from unbilled customer cart.`,
            valuePaise: removed.unitPricePaise * removed.qty,
          }),
        );
      }
      return;
    }
    if (product && nextQty > product.stockQty) {
      playScannerTone('new');
      setStockExceededByProductId((prev) => ({
        ...prev,
        [productId]: { requested: nextQty, available: product.stockQty },
      }));
      setFeedback({
        type: 'error',
        text: `Out of Stock for quantity ${nextQty}: Only ${product.stockQty} unit(s) of ${product.name} available in stock.`,
      });
      return;
    }
    setStockExceededByProductId((prev) => {
      if (!prev[productId]) return prev;
      const copy = { ...prev };
      delete copy[productId];
      return copy;
    });
    setDraftQtyByProductId((prev) => {
      if (!(productId in prev)) return prev;
      const copy = { ...prev };
      delete copy[productId];
      return copy;
    });
    setCart((prev) =>
      prev.map((item) => (item.productId === productId ? { ...item, qty: nextQty } : item)),
    );
    setLastHighlightedId(productId);
  };

  const handleCardQtyTextChange = (productId: string, rawText: string) => {
    setDraftQtyByProductId((prev) => ({ ...prev, [productId]: rawText }));
    if (rawText.trim() === '') return;
    const parsed = Math.trunc(Number(rawText));
    if (Number.isFinite(parsed) && parsed >= 1) {
      const product = branchProducts.find((p) => p.id === productId);
      if (product && parsed > product.stockQty) {
        playScannerTone('new');
        setStockExceededByProductId((prev) => ({
          ...prev,
          [productId]: { requested: parsed, available: product.stockQty },
        }));
        setFeedback({
          type: 'error',
          text: `Out of Stock for quantity ${parsed}: Only ${product.stockQty} unit(s) of ${product.name} available in stock.`,
        });
        return;
      }
      setStockExceededByProductId((prev) => {
        if (!prev[productId]) return prev;
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      });
      setCart((prev) =>
        prev.map((item) => (item.productId === productId ? { ...item, qty: parsed } : item)),
      );
      setLastHighlightedId(productId);
    }
  };

  const handleCardQtyBlur = (productId: string) => {
    const raw = draftQtyByProductId[productId];
    if (raw === undefined) return;
    const product = branchProducts.find((p) => p.id === productId);
    const parsed = Math.trunc(Number(raw));
    if (!Number.isFinite(parsed) || parsed < 1) {
      setDraftQtyByProductId((prev) => {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      });
      return;
    }
    if (product && parsed > product.stockQty) {
      return;
    }
    setDraftQtyByProductId((prev) => {
      const copy = { ...prev };
      delete copy[productId];
      return copy;
    });
  };

  const handleClearEntireOrder = () => {
    if (cart.length === 0) return;
    const summaryText = cart.map((i) => `${i.qty}× ${i.name}`).join(', ');
    const clearedTotal = totals.grandTotalPaise;
    setCart([]);
    onUpdateState(
      recordBillingMalpracticeOrCancellation(state, {
        kind: 'ORDER_CLEARED',
        summary: `Active Order Deleted / Cleared (${formatINR(clearedTotal)})`,
        detail: `Cleared ${totalItemsInBill} unbilled item(s) [${summaryText}] worth ${formatINR(clearedTotal)} before printing receipt.`,
        valuePaise: clearedTotal,
      }),
    );
    setFeedback({
      type: 'warning',
      text: `Order cleared and recorded in Malpractices & Deletions audit log.`,
    });
  };

  const updateCartDiscount = (productId: string, discountPct: number) => {
    const safe = Math.min(50, Math.max(0, Math.round(discountPct || 0)));
    setCart((prev) =>
      prev.map((item) => (item.productId === productId ? { ...item, discountPct: safe } : item)),
    );
  };

  const updateCartUnitPrice = (productId: string, priceRupeesRaw: string) => {
    const rupees = Number(priceRupeesRaw);
    if (!Number.isFinite(rupees) || rupees <= 0) return;
    const paise = Math.round(rupees * 100);
    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId
          ? { ...item, unitPricePaise: paise, priceEdited: true }
          : item,
      ),
    );
  };

  const updateCartGstRate = (productId: string, gstRatePct: 0 | 5 | 12 | 18) => {
    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId
          ? { ...item, gstRatePct, gstEdited: true }
          : item,
      ),
    );
  };

  const updateCartOfferLabel = (productId: string, label: string) => {
    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId
          ? { ...item, offerLabel: label || undefined }
          : item,
      ),
    );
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
      managerApprovedOfflinePin: true,
    });

    onUpdateState(result.state);

    if (!result.ok) {
      setFeedback({ type: 'error', text: result.error ?? 'Could not complete sale.' });
      return;
    }

    if (result.invoice) {
      setLastReceipt(result.invoice);
      setIsBillOpen(false);
      setEditingCartItemId(null);
      setFeedback({
        type: 'success',
        text: `Order billed (${formatINR(result.invoice.grandTotalPaise)}) — receipt ready below to print.`,
      });
      setCart([]);
      setCashTenderedRupees('');
      setCustomerPhone('');
      setCheckoutRef(createCheckoutRef(state.activeCounterId));
      if (entryMode === 'BARCODE') {
        scanInputRef.current?.focus();
      } else {
        manualInputRef.current?.focus();
      }
    }
  };

  const handlePrintReceipt = async () => {
    if (!lastReceipt) return;
    const res = await printSaleReceipt(lastReceipt, {
      storeName: tenant.name,
      legalName: tenant.legalName,
      gstin: tenant.gstin,
      branchName: branch.name,
      branchAddress: branch.address,
      city: tenant.city,
    });
    if (!res.ok) {
      setFeedback({
        type: 'warning',
        text: res.error ?? 'Could not reach printer — please try browser Print/PDF dialog.',
      });
    }
  };

  const parsedCashPaise = cashTenderedRupees.trim()
    ? Math.round(Number(cashTenderedRupees) * 100)
    : totals.grandTotalPaise;
  const changeDuePaise = Math.max(0, parsedCashPaise - totals.grandTotalPaise);

  const totalItemsInBill = cart.reduce((sum, i) => sum + i.qty, 0);

  return (
    <div className="space-y-5">
      {/* 2-Option Billing Command Bar: Barcode Scan OR Manual Entry + Dedicated Customer Bill */}
      <div className="relative z-30 nex-panel bg-gradient-to-br from-[#FFFCF8] via-white to-[#FFF4E8] p-4 sm:p-5 border border-[#E7DDD1] border-l-4 border-l-[#C2440F] shadow-[0_18px_40px_-24px_rgba(10,20,40,0.16)] space-y-3.5 animate-kpi-rise">
        <div
          aria-hidden="true"
          className="nex-sheen-card pointer-events-none absolute inset-0 overflow-hidden rounded-2xl"
        >
          <div className="absolute -right-20 -top-24 h-52 w-52 rounded-full bg-[#C2440F]/[0.08] blur-3xl animate-ambient-drift" />
        </div>
        <div className="relative flex flex-wrap items-center justify-between gap-2.5">
          {/* Two Clear Order-Billing Options */}
          <div
            role="tablist"
            aria-label="Order billing input mode"
            className="inline-flex rounded-xl border border-[#EBE3D8] bg-[#FAF6F0] p-1 gap-1 shadow-2xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={entryMode === 'BARCODE'}
              onClick={() => {
                setEntryMode('BARCODE');
                setManualFocused(false);
                setTimeout(() => scanInputRef.current?.focus(), 20);
              }}
              className={`nex-press inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-all duration-200 cursor-pointer ${
                entryMode === 'BARCODE'
                  ? 'bg-gradient-to-r from-[#C2440F] to-[#D9531B] text-white shadow-[0_6px_16px_-6px_rgba(194,68,15,0.65)]'
                  : 'text-[#47526B] hover:text-[#0A1428] hover:bg-white/60'
              }`}
            >
              <Barcode className="h-3.5 w-3.5" />
              Barcode
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={entryMode === 'MANUAL'}
              onClick={() => {
                setEntryMode('MANUAL');
                setManualFocused(true);
                setTimeout(() => manualInputRef.current?.focus(), 20);
              }}
              className={`nex-press inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-all duration-200 cursor-pointer ${
                entryMode === 'MANUAL'
                  ? 'bg-gradient-to-r from-[#C2440F] to-[#D9531B] text-white shadow-[0_6px_16px_-6px_rgba(194,68,15,0.65)]'
                  : 'text-[#47526B] hover:text-[#0A1428] hover:bg-white/60'
              }`}
            >
              <Keyboard className="h-3.5 w-3.5" />
              Manual
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsBillOpen(true)}
            className="btn-burnt nex-press w-full sm:w-auto justify-between sm:justify-start rounded-xl px-4.5 py-2.5 text-xs font-semibold inline-flex items-center gap-2.5 shrink-0 shadow-[0_10px_24px_-10px_rgba(194,68,15,0.6)] cursor-pointer"
          >
            <ShoppingBag className="h-4 w-4" />
            <span>Customer Bill</span>
            <span className="rounded-full bg-white/20 px-2 py-0.5 font-mono-num text-[11px] font-bold text-white">
              {totalItemsInBill}
            </span>
            {totalItemsInBill > 0 && (
              <span
                key={totals.grandTotalPaise}
                className="font-mono-num text-xs font-bold text-[#FFE8D6] border-l border-white/25 pl-2 animate-amount-pulse"
              >
                {formatINR(totals.grandTotalPaise)}
              </span>
            )}
          </button>
        </div>

        {entryMode === 'BARCODE' ? (
          <form onSubmit={handleBarcodeSubmit} className="relative animate-card-enter">
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#F2CDB3] bg-[#FFF4EC] text-[#C2440F]">
              <Barcode className="h-4 w-4" />
            </span>
            <input
              ref={scanInputRef}
              type="text"
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              placeholder="Scan barcode with scanner machine and press Enter to add to order..."
              className="w-full rounded-xl border border-[#EBE3D8] bg-[#FCFAF7] py-2.5 pl-12 pr-9 sm:pr-32 text-xs sm:text-sm text-[#0A1428] placeholder:text-[#47526B] focus:border-[#C2440F] focus:bg-white focus:ring-4 focus:ring-[#C2440F]/10 focus:outline-none transition-all"
            />
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex items-center gap-1.5 rounded-full border border-[#b9decb] bg-[#effaf4] px-2 sm:px-2.5 py-0.5 text-[10px] font-semibold text-[#157f5c]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#157f5c] animate-pulse" />
              <span className="hidden sm:inline">Scanner Ready</span>
            </span>
          </form>
        ) : (
          <form
            onSubmit={handleManualSubmit}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 animate-card-enter"
          >
            <div ref={manualBoxRef} className="relative flex-1">
              <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#F2CDB3] bg-[#FFF4EC] text-[#C2440F]">
                <Keyboard className="h-4 w-4" />
              </span>
              <input
                ref={manualInputRef}
                type="text"
                value={manualQuery}
                onFocus={() => setManualFocused(true)}
                onClick={() => setManualFocused(true)}
                onChange={(e) => {
                  setManualQuery(e.target.value);
                  setManualFocused(true);
                }}
                placeholder="Type item name manually to select & add to order..."
                className="w-full rounded-xl border border-[#EBE3D8] bg-[#FCFAF7] py-2.5 pl-12 pr-4 text-xs sm:text-sm text-[#0A1428] placeholder:text-[#47526B] focus:border-[#C2440F] focus:bg-white focus:ring-4 focus:ring-[#C2440F]/10 focus:outline-none transition-all"
              />

              {manualFocused && (
                <div className="nex-scroll-touch absolute left-0 right-0 top-full z-50 mt-1.5 max-h-[45dvh] overflow-y-auto rounded-xl border border-[#E6DAD0] bg-white p-1.5 shadow-2xl animate-card-enter">
                  {manualMatches.length > 0 ? (
                    manualMatches.map((sug) => (
                      <button
                        key={sug.id}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleSelectManualProduct(sug)}
                        className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs hover:bg-[#FFF4EC] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={resolveProductImage(sug)}
                            alt={sug.name}
                            className={`h-8 w-10 rounded-md border border-[#EBE3D8] shrink-0 ${
                              isPlaceholderArtUrl(sug.imageUrl)
                                ? 'object-cover'
                                : 'object-contain bg-white p-0.5'
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-[#0A1428] truncate">{sug.name}</div>
                            <div
                              className={`text-[11px] font-semibold ${
                                sug.stockQty <= 0
                                  ? 'text-[#b91c1c]'
                                  : manualQty > sug.stockQty
                                    ? 'text-[#b45309]'
                                    : 'text-[#47526B]'
                              }`}
                            >
                              {sug.stockQty <= 0
                                ? 'OUT OF STOCK (0 left)'
                                : manualQty > sug.stockQty
                                  ? `Out of stock for ${manualQty} (Only ${sug.stockQty} left)`
                                  : `${sug.category} · ${sug.stockQty} available`}
                            </div>
                          </div>
                        </div>
                        <span className="font-mono-num font-bold text-[#C2440F] shrink-0">
                          {formatINR(sug.sellingPricePaise)}
                        </span>
                      </button>
                    ))
                  ) : (
                    <div className="px-3 py-3 text-xs text-[#47526B] text-center">
                      No matching items found in {branch.name}. Manage items under Products &amp; Stock.
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <label className="inline-flex items-center gap-1.5 rounded-xl border border-[#EBE3D8] bg-[#FAF6F0] px-3 py-2 text-xs font-semibold text-[#0A1428]">
                Qty
                <input
                  type="number"
                  min={1}
                  max={999}
                  value={manualQty}
                  onChange={(e) => setManualQty(Math.max(1, Math.trunc(Number(e.target.value) || 1)))}
                  aria-label="Manual item quantity"
                  className="w-12 bg-transparent text-center font-mono-num font-bold text-[#0A1428] focus:outline-none"
                />
              </label>

              <button
                type="button"
                onClick={() => setShowManualEditOpts((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  showManualEditOpts || manualRateRupees.trim() || manualOfferPct > 0
                    ? 'border-[#C2440F] bg-[#FFF4EC] text-[#C2440F]'
                    : 'border-[#EBE3D8] bg-white text-[#47526B] hover:border-[#C2440F] hover:text-[#C2440F]'
                }`}
              >
                <Tag className="h-3.5 w-3.5" />
                Edit Rate / Offer
              </button>

              <button
                type="submit"
                className="btn-burnt flex-1 sm:flex-none justify-center rounded-xl px-4 py-2.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Add to Order
              </button>
            </div>
          </form>
        )}

        {entryMode === 'MANUAL' && showManualEditOpts && (
          <div className="rounded-xl border border-[#F2CDB3] bg-[#FFF9F4] p-3 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs animate-card-enter">
            <label className="block">
              <span className="font-semibold text-[#0A1428]">Custom Rate (₹ optional)</span>
              <input
                type="number"
                min={1}
                step="0.01"
                value={manualRateRupees}
                onChange={(e) => setManualRateRupees(e.target.value)}
                placeholder="Keep default or raise rate"
                className="mt-1 w-full rounded-lg border border-[#EBE3D8] bg-white px-2.5 py-1.5 font-mono-num text-xs font-semibold"
              />
            </label>
            <label className="block">
              <span className="font-semibold text-[#0A1428]">Offer / Discount %</span>
              <input
                type="number"
                min={0}
                max={50}
                value={manualOfferPct}
                onChange={(e) =>
                  setManualOfferPct(Math.min(50, Math.max(0, Math.round(Number(e.target.value) || 0))))
                }
                className="mt-1 w-full rounded-lg border border-[#EBE3D8] bg-white px-2.5 py-1.5 font-mono-num text-xs font-semibold"
              />
            </label>
            <label className="block">
              <span className="font-semibold text-[#0A1428]">Offer Name (optional)</span>
              <input
                type="text"
                value={manualOfferLabel}
                onChange={(e) => setManualOfferLabel(e.target.value)}
                placeholder="e.g. Festive Offer, Combo..."
                className="mt-1 w-full rounded-lg border border-[#EBE3D8] bg-white px-2.5 py-1.5 text-xs"
              />
            </label>
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={`flex flex-wrap items-center gap-2.5 rounded-xl border px-4 py-2.5 text-xs font-medium animate-card-enter ${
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
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[#5c6c87] hover:text-[#071226] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Focused Customer Order Stage — Only Customer's Bought Items & Printed Bill */}
      <div className="nex-panel p-5 sm:p-6 space-y-5 bg-white">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[#EBE3D8] pb-4">
          <div>
            <h2 className="font-serif-editorial text-xl font-normal text-[#0A1428]">
              {cart.length > 0
                ? `Customer Order (${totalItemsInBill})`
                : lastReceipt
                  ? 'Printed Customer Bill'
                  : 'Ready at Billing Counter'}
            </h2>
            <p className="text-xs text-[#47526B]">
              {cart.length > 0
                ? 'Showing only items this customer is buying. Adjust quantities or open Customer Bill to complete & print.'
                : lastReceipt
                  ? 'Order billed cleanly. Print the receipt below or scan/enter the next customer item.'
                  : 'Use Barcode or Manual above to add only the items this customer is buying.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {cart.length > 0 && (
              <button
                type="button"
                onClick={handleClearEntireOrder}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#F2CDB3] bg-white px-3.5 py-2 text-xs font-semibold text-[#b91c1c] hover:bg-[#fef2f2] transition-colors cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear Order
              </button>
            )}
          </div>
        </div>

        {cart.length === 0 && lastReceipt ? (
          <div className="mx-auto max-w-md space-y-4 animate-card-enter">
            <StyledTaxInvoiceReceipt
              invoice={lastReceipt}
              storeName={tenant.name}
              legalName={tenant.legalName}
              gstin={tenant.gstin}
              branchName={branch.name}
              branchAddress={branch.address}
              city={tenant.city}
            />

            <div className="flex items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={handlePrintReceipt}
                className="btn-burnt inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Thermal Receipt
              </button>
              <button
                type="button"
                onClick={() => setLastReceipt(null)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#EBE3D8] bg-white px-4 py-2.5 text-xs font-semibold text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F] transition-colors cursor-pointer"
              >
                Start Next Order
              </button>
            </div>
          </div>
        ) : cart.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#EBE3D8] bg-[#FAF6F0]/55 py-16 px-6 text-center space-y-2.5">
            <div className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-2xl border border-[#F2CDB3] bg-[#FFF4EC] text-[#C2440F]">
              {entryMode === 'BARCODE' ? (
                <Barcode className="h-7 w-7" />
              ) : (
                <Keyboard className="h-7 w-7" />
              )}
            </div>
            <h3 className="font-serif-editorial text-xl font-normal text-[#0A1428]">
              Waiting for Customer Items
            </h3>
            <p className="text-xs text-[#47526B] max-w-md mx-auto leading-relaxed">
              {entryMode === 'BARCODE'
                ? 'Scan a product barcode with your scanner machine above — only items the customer buys will appear here.'
                : 'Type an item name in the Manual search bar above to add it directly to this customer order.'}
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {cart.map((item) => {
                const computed = totals.lines.find((l) => l.productId === item.productId);
                const matchedProd = branchProducts.find((p) => p.id === item.productId);
                const isPop = lastHighlightedId === item.productId;
                return (
                  <div
                    key={item.productId}
                    className={`nex-sheen-card nex-card-luxe group rounded-t-2xl rounded-b-xl border p-4 flex flex-col justify-between gap-3 animate-kpi-rise ${
                      isPop
                        ? 'border-[#C2440F] bg-[#FFF8F2] ring-2 ring-[#C2440F]/20 shadow-[0_14px_30px_-16px_rgba(194,68,15,0.45)]'
                        : 'border-[#EBE3D8] bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-[#EBE3D8] bg-[#FAF6F0]">
                          <img
                            src={resolveProductImage({
                              name: item.name,
                              imageUrl: matchedProd?.imageUrl,
                              category: matchedProd?.category,
                            })}
                            alt={item.name}
                            className={`h-full w-full transition-transform duration-300 group-hover:scale-105 ${
                              isPlaceholderArtUrl(matchedProd?.imageUrl)
                                ? 'object-cover'
                                : 'object-contain p-1.5 bg-white'
                            }`}
                          />
                        </div>
                        <div className="min-w-0">
                          <span className="text-[10px] font-semibold text-[#C2440F]">
                            {matchedProd?.category ?? 'Counter Item'}
                          </span>
                          <h3 className="text-sm font-bold text-[#0A1428] leading-snug line-clamp-2">
                            {item.name}
                          </h3>
                          <p className="mt-0.5 font-mono-num text-xs text-[#47526B]">
                            {formatINR(item.unitPricePaise)} × {item.qty}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${item.name} from bill`}
                        onClick={() => updateCartQty(item.productId, 0)}
                        className="rounded-lg p-1 text-[#76839B] hover:bg-[#fef2f2] hover:text-[#b91c1c] transition-colors cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#EBE3D8]">
                      <div className="inline-flex items-center rounded-xl border border-[#EBE3D8] bg-white">
                        <button
                          type="button"
                          aria-label={`Decrease ${item.name} card quantity`}
                          onClick={() => updateCartQty(item.productId, item.qty - 1)}
                          className="p-2 text-[#0A1428] hover:text-[#C2440F] transition-colors cursor-pointer"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <input
                          type="number"
                          min={1}
                          value={draftQtyByProductId[item.productId] ?? String(item.qty)}
                          aria-label={`${item.name} card quantity`}
                          onChange={(e) => handleCardQtyTextChange(item.productId, e.target.value)}
                          onBlur={() => handleCardQtyBlur(item.productId)}
                          className="w-16 rounded-md border border-[#EBE3D8] bg-[#FCFAF7] py-1 text-center font-mono-num text-xs font-bold text-[#0A1428] focus:border-[#C2440F] focus:bg-white focus:outline-none"
                        />
                        <button
                          type="button"
                          aria-label={`Increase ${item.name} card quantity`}
                          onClick={() => updateCartQty(item.productId, item.qty + 1)}
                          className="p-2 text-[#0A1428] hover:text-[#C2440F] transition-colors cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setEditingCartItemId((cur) =>
                            cur === item.productId ? null : item.productId,
                          )
                        }
                        aria-label={`Edit details for ${item.name}`}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                          editingCartItemId === item.productId ||
                          item.priceEdited ||
                          item.gstEdited ||
                          item.discountPct > 0
                            ? 'border-[#C2440F] bg-[#FFF4EC] text-[#C2440F]'
                            : 'border-[#EBE3D8] bg-white text-[#47526B] hover:border-[#C2440F] hover:text-[#C2440F]'
                        }`}
                      >
                        <Pencil className="h-3 w-3" />
                        {editingCartItemId === item.productId ? 'Close Edit' : 'Edit'}
                      </button>

                      <div className="text-right">
                        {stockExceededByProductId[item.productId] ? (
                          <span className="inline-block rounded bg-[#fdf2f2] border border-[#efb9b9] px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#b91c1c]">
                            Out of stock for {stockExceededByProductId[item.productId].requested} · Only{' '}
                            {stockExceededByProductId[item.productId].available} left
                          </span>
                        ) : (
                          <span className="block text-[10px] text-[#47526B]">
                            {matchedProd ? `${matchedProd.stockQty} in stock` : 'In bill'} · GST{' '}
                            {item.gstRatePct}%{item.discountPct > 0 ? ` · ${item.discountPct}% off` : ''}
                          </span>
                        )}
                        <span
                          key={computed?.lineTotalPaise ?? 0}
                          className="block font-mono-num text-base font-extrabold text-[#C2440F] animate-amount-pulse"
                        >
                          {formatINR(computed?.lineTotalPaise ?? 0)}
                        </span>
                      </div>
                    </div>

                    {editingCartItemId === item.productId && (
                      <div className="rounded-xl border border-[#F2CDB3] bg-white p-3.5 space-y-3 text-xs animate-card-enter">
                        {/* Quantity Row with Quick Selection Chips */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-[#0A1428]">
                              Quantity
                            </span>
                            {matchedProd && (
                              <span className="font-mono-num text-[10px] text-[#47526B]">
                                Stock available: {matchedProd.stockQty}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              type="number"
                              min={1}
                              value={draftQtyByProductId[item.productId] ?? String(item.qty)}
                              onChange={(e) => handleCardQtyTextChange(item.productId, e.target.value)}
                              onBlur={() => handleCardQtyBlur(item.productId)}
                              aria-label={`Edit quantity for ${item.name}`}
                              className="w-20 rounded-lg border border-[#EBE3D8] bg-[#FCFAF7] px-2.5 py-1.5 font-mono-num text-xs font-bold text-[#0A1428] focus:border-[#C2440F] focus:bg-white focus:outline-none"
                            />
                            {[1, 5, 10, 25].map((q) => (
                              <button
                                key={q}
                                type="button"
                                onClick={() => updateCartQty(item.productId, q)}
                                className={`rounded-lg border px-2.5 py-1 font-mono-num text-[11px] font-semibold cursor-pointer ${
                                  item.qty === q
                                    ? 'border-[#C2440F] bg-[#C2440F] text-white'
                                    : 'border-[#EBE3D8] bg-[#FAF6F0] text-[#0A1428] hover:border-[#C2440F]'
                                }`}
                              >
                                {q}
                              </button>
                            ))}
                            {matchedProd && matchedProd.stockQty > 0 && (
                              <button
                                type="button"
                                onClick={() => updateCartQty(item.productId, matchedProd.stockQty)}
                                className="rounded-lg border border-[#F2CDB3] bg-[#FFF4EC] px-2.5 py-1 font-mono-num text-[10px] font-bold text-[#C2440F] hover:bg-[#C2440F] hover:text-white transition-colors cursor-pointer"
                              >
                                Max ({matchedProd.stockQty})
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Rate, GST Slab, Offer % */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <label className="block">
                            <span className="text-[10px] font-semibold text-[#47526B]">
                              Unit Rate (₹)
                            </span>
                            <input
                              type="number"
                              min={1}
                              step="0.01"
                              defaultValue={(item.unitPricePaise / 100).toFixed(2)}
                              onChange={(e) => updateCartUnitPrice(item.productId, e.target.value)}
                              aria-label={`Rate for ${item.name}`}
                              className="mt-1 w-full rounded-lg border border-[#EBE3D8] bg-[#FCFAF7] px-2.5 py-1.5 font-mono-num text-xs font-bold text-[#0A1428] focus:border-[#C2440F] focus:bg-white focus:outline-none"
                            />
                          </label>

                          <label className="block">
                            <span className="text-[10px] font-semibold text-[#47526B]">
                              GST Rate %
                            </span>
                            <select
                              value={item.gstRatePct}
                              onChange={(e) =>
                                updateCartGstRate(
                                  item.productId,
                                  Number(e.target.value) as 0 | 5 | 12 | 18,
                                )
                              }
                              aria-label={`GST rate for ${item.name}`}
                              className="mt-1 w-full rounded-lg border border-[#EBE3D8] bg-[#FCFAF7] px-2 py-1.5 font-mono-num text-xs font-bold text-[#0A1428] focus:border-[#C2440F] focus:bg-white focus:outline-none"
                            >
                              <option value={0}>0% (Exempt)</option>
                              <option value={5}>5% GST</option>
                              <option value={12}>12% GST</option>
                              <option value={18}>18% GST</option>
                            </select>
                          </label>

                          <label className="block">
                            <span className="text-[10px] font-semibold text-[#47526B]">
                              Offer %
                            </span>
                            <input
                              type="number"
                              min={0}
                              max={50}
                              value={item.discountPct}
                              onChange={(e) =>
                                updateCartDiscount(item.productId, Number(e.target.value))
                              }
                              aria-label={`Offer percent for ${item.name}`}
                              className="mt-1 w-full rounded-lg border border-[#EBE3D8] bg-[#FCFAF7] px-2.5 py-1.5 font-mono-num text-xs font-bold text-[#C2440F] focus:border-[#C2440F] focus:bg-white focus:outline-none"
                            />
                          </label>
                        </div>

                        <div className="flex flex-wrap items-center gap-1">
                          {[0, 5, 10, 15, 20].map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              onClick={() => updateCartDiscount(item.productId, pct)}
                              className={`rounded-md border px-2 py-0.5 font-mono-num text-[10px] font-semibold cursor-pointer ${
                                item.discountPct === pct
                                  ? 'border-[#C2440F] bg-[#C2440F] text-white'
                                  : 'border-[#EBE3D8] bg-[#FAF6F0] text-[#47526B]'
                              }`}
                            >
                              {pct === 0 ? 'No Offer' : `${pct}% Off`}
                            </button>
                          ))}
                        </div>

                        <input
                          type="text"
                          value={item.offerLabel ?? ''}
                          onChange={(e) => updateCartOfferLabel(item.productId, e.target.value)}
                          placeholder="Offer label or item note (e.g. Bulk Pack / Combo Deal)"
                          className="w-full rounded-lg border border-[#EBE3D8] bg-[#FCFAF7] px-2.5 py-1.5 text-[11px]"
                        />

                        {/* Live Item Tax & Payable Breakdown */}
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#FAF6F0] border border-[#EBE3D8] px-3 py-2 text-[11px] text-[#47526B]">
                          <span>
                            Taxable{' '}
                            <strong className="font-mono-num text-[#0A1428]">
                              {formatINR(computed?.taxablePaise ?? 0)}
                            </strong>{' '}
                            · GST ({item.gstRatePct}%){' '}
                            <strong className="font-mono-num text-[#0A1428]">
                              {formatINR(computed?.totalGstPaise ?? 0)}
                            </strong>
                          </span>
                          <span className="font-mono-num font-bold text-[#C2440F]">
                            Net: {formatINR(computed?.lineTotalPaise ?? 0)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Clean Static Summary Bar (Single Customer Bill action stays at top bar — Zero Duplicates) */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#F2CDB3] bg-[#FFF8F2] px-5 py-4">
              <div>
                <span className="block text-[11px] font-medium text-[#47526B]">Items Bought</span>
                <span className="font-mono-num text-base font-bold text-[#0A1428]">
                  {totalItemsInBill} item(s) across {cart.length} line(s)
                </span>
              </div>
              <div className="text-right">
                <span className="block text-[11px] font-medium text-[#47526B]">Total Payable</span>
                <span
                  key={totals.grandTotalPaise}
                  className="font-mono-num text-xl font-extrabold text-[#C2440F] animate-amount-pulse"
                >
                  {formatINR(totals.grandTotalPaise)}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Smooth Slide-Over Customer Bill Drawer */}
      {isBillOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#0A1428]/20 backdrop-blur-[2px] animate-backdrop-fade"
          onClick={() => setIsBillOpen(false)}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="h-[100dvh] w-full sm:max-w-[440px] bg-white border-l border-[#EBE3D8] shadow-2xl flex flex-col justify-between animate-drawer-in pb-[env(safe-area-inset-bottom)]"
          >
            {/* Pinned Drawer Header */}
            <div className="shrink-0 bg-[#FFF8F2] px-5 py-4 flex items-center justify-between border-b border-[#EBE3D8]">
              <div>
                <h2 className="font-serif-editorial text-xl font-normal text-[#0A1428]">
                  Customer Bill
                </h2>
                <p className="text-[11px] font-mono-num font-semibold text-[#C2440F]">
                  {totalItemsInBill} item(s) across {cart.length} line(s)
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsBillOpen(false)}
                  aria-label="Close Customer Bill"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#EBE3D8] bg-white text-[#47526B] hover:border-[#C2440F] hover:text-[#C2440F] transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Cart Items + Receipt Preview */}
            <div className="nex-scroll-touch flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4">
              {cart.length === 0 ? (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-dashed border-[#EBE3D8] bg-[#FAF6F0]/60 py-10 px-4 text-center">
                    <Barcode className="mx-auto h-8 w-8 text-[#C2440F]/65" />
                    <p className="mt-2.5 text-sm font-semibold text-[#0A1428]">
                      Ready for Next Customer
                    </p>
                    <p className="mt-1 text-xs text-[#47526B]">
                      Scan a barcode or select an item in Manual mode to begin.
                    </p>
                  </div>

                  {lastReceipt && (
                    <div className="rounded-2xl border border-[#EBE3D8] bg-[#FFFCF9] p-4 space-y-3 animate-card-enter">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#157f5c]">
                            Completed Sale
                          </p>
                          <p className="text-xs text-[#47526B]">
                            {new Date(lastReceipt.createdAt).toLocaleString()}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handlePrintReceipt}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#EBE3D8] bg-white px-3 py-1.5 text-xs font-semibold text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F] transition-colors cursor-pointer"
                        >
                          <Printer className="h-3.5 w-3.5 text-[#C2440F]" />
                          Print
                        </button>
                      </div>
                      <div className="space-y-1.5 border-y border-dashed border-[#EBE3D8] py-2.5 text-xs">
                        {lastReceipt.lines.map((line) => (
                          <div key={line.productId} className="flex justify-between gap-2">
                            <span className="truncate font-medium text-[#0A1428]">
                              {line.qty}× {line.name}
                            </span>
                            <span className="shrink-0 font-mono-num font-bold text-[#0A1428]">
                              {formatINR(line.lineTotalPaise)}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="flex justify-between text-sm font-bold text-[#C2440F]">
                        <span>Total Paid</span>
                        <span className="font-mono-num">{formatINR(lastReceipt.grandTotalPaise)}</span>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-[#EBE3D8] rounded-2xl border border-[#EBE3D8] bg-white overflow-hidden">
                  {cart.map((item) => {
                    const computed = totals.lines.find((l) => l.productId === item.productId);
                    const matchedProd = branchProducts.find((p) => p.id === item.productId);
                    const isPop = lastHighlightedId === item.productId;
                    return (
                      <div
                        key={item.productId}
                        className={`p-3.5 transition-colors ${isPop ? 'bg-[#FFF9F4]' : ''}`}
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <img
                              src={resolveProductImage({
                                name: item.name,
                                imageUrl: matchedProd?.imageUrl,
                                category: matchedProd?.category,
                              })}
                              alt={item.name}
                              className={`h-11 w-12 rounded-lg border border-[#EBE3D8] shrink-0 ${
                                isPlaceholderArtUrl(matchedProd?.imageUrl)
                                  ? 'object-cover'
                                  : 'object-contain bg-white p-0.5'
                              }`}
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#0A1428] truncate">{item.name}</p>
                              <p className="font-mono-num text-[11px] text-[#47526B]">
                                {formatINR(item.unitPricePaise)} × {item.qty}
                              </p>
                            </div>
                          </div>
                          <span
                            key={computed?.lineTotalPaise ?? 0}
                            className="font-mono-num text-sm font-extrabold text-[#C2440F] shrink-0 animate-amount-pulse"
                          >
                            {formatINR(computed?.lineTotalPaise ?? 0)}
                          </span>
                        </div>

                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <div className="inline-flex items-center rounded-lg border border-[#EBE3D8] bg-[#FAF6F0]">
                            <button
                              type="button"
                              aria-label={`Decrease ${item.name} quantity`}
                              onClick={() => updateCartQty(item.productId, item.qty - 1)}
                              className="p-1.5 text-[#0A1428] hover:text-[#C2440F] transition-colors cursor-pointer"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <input
                              type="number"
                              min={1}
                              value={item.qty}
                              onChange={(e) =>
                                updateCartQty(item.productId, Math.max(1, Number(e.target.value) || 1))
                              }
                              aria-label={`${item.name} quantity`}
                              className="w-10 bg-transparent text-center font-mono-num text-xs font-bold text-[#0A1428] focus:outline-none"
                            />
                            <button
                              type="button"
                              aria-label={`Increase ${item.name} quantity`}
                              onClick={() => updateCartQty(item.productId, item.qty + 1)}
                              className="p-1.5 text-[#0A1428] hover:text-[#C2440F] transition-colors cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div className="flex items-center gap-2">
                            <label className="inline-flex items-center gap-1 text-[11px] text-[#47526B]">
                              Offer %
                              <input
                                type="number"
                                min={0}
                                max={50}
                                value={item.discountPct}
                                onChange={(e) =>
                                  updateCartDiscount(item.productId, Number(e.target.value))
                                }
                                className="w-12 rounded-md border border-[#EBE3D8] bg-[#FAF6F0] px-1.5 py-1 font-mono-num text-xs font-semibold text-[#0A1428]"
                              />
                            </label>
                            <button
                              type="button"
                              aria-label={`Remove ${item.name}`}
                              onClick={() => updateCartQty(item.productId, 0)}
                              className="rounded p-1 text-[#76839B] hover:text-[#b91c1c] cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Pinned Bottom Totals & Checkout Footer */}
            <div className="shrink-0 border-t border-[#EBE3D8] bg-[#FCFAF7] p-5 space-y-3.5">
              <div className="rounded-xl bg-[#FAF6F0] p-3.5 space-y-1 text-xs text-[#47526B] border border-[#EBE3D8]">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="font-mono-num font-semibold text-[#0A1428]">
                    {formatINR(totals.grossSubtotalPaise)}
                  </span>
                </div>
                {totals.totalDiscountPaise > 0 && (
                  <div className="flex justify-between text-[#C2440F] font-semibold">
                    <span>Discount Savings</span>
                    <span className="font-mono-num">-{formatINR(totals.totalDiscountPaise)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>Taxes (Included)</span>
                  <span className="font-mono-num font-semibold text-[#0A1428]">
                    {formatINR(totals.cgstTotalPaise + totals.sgstTotalPaise)}
                  </span>
                </div>
                <div className="mt-2 flex items-baseline justify-between border-t border-[#EBE3D8] pt-2">
                  <span className="font-display text-sm font-bold text-[#0A1428]">Total Amount</span>
                  <span
                    key={totals.grandTotalPaise}
                    className="font-mono-num text-2xl font-extrabold text-[#C2440F] animate-amount-pulse"
                  >
                    {formatINR(totals.grandTotalPaise)}
                  </span>
                </div>
              </div>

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
                      className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? 'border-[#C2440F] bg-[#FFF2E8] text-[#A33608] shadow-xs'
                          : 'border-[#EBE3D8] bg-white text-[#47526B] hover:border-[#C2440F]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {paymentMethod === 'CASH' && (
                <div className="rounded-xl border border-[#EBE3D8] bg-white p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#0A1428]">Cash Received (₹)</span>
                    <span className="font-mono-num font-bold text-[#157f5c]">
                      Change: {formatINR(changeDuePaise)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={cashTenderedRupees}
                      onChange={(e) => setCashTenderedRupees(e.target.value)}
                      placeholder={(totals.grandTotalPaise / 100).toFixed(2)}
                      className="min-w-[90px] flex-1 rounded-lg border border-[#EBE3D8] bg-[#FCFAF7] px-2.5 py-1 font-mono-num text-xs font-bold text-[#0A1428]"
                    />
                    {[100, 500, 1000, 2000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setCashTenderedRupees(String(amt))}
                        className="rounded-lg border border-[#EBE3D8] bg-[#FAF6F0] px-2 py-1 font-mono-num text-[11px] font-semibold text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F] transition-colors cursor-pointer"
                      >
                        ₹{amt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={cart.length === 0}
                onClick={handleCompleteBill}
                className="btn-burnt w-full rounded-xl py-3 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Printer className="h-4 w-4" />
                Generate &amp; Print Bill ({formatINR(totals.grandTotalPaise)})
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
