import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  IndianRupee,
  Minus,
  Plus,
  Printer,
  QrCode,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
  Utensils,
} from 'lucide-react';
import { computeAuthoritativeCartTotals, formatINR } from '../core/money';
import { isPlaceholderArtUrl, resolveProductImage } from '../core/productArt';
import { printSaleReceipt } from '../core/receiptPrinter';
import { commitCheckout, getTenantScopedProducts } from '../core/retailStore';
import type { CartItem, NexBillState, PaymentMethod, Product, SaleInvoice } from '../core/types';
import { StyledTaxInvoiceReceipt } from './StyledTaxInvoiceReceipt';

interface KioskPosWorkspaceProps {
  state: NexBillState;
  onUpdateState: (next: NexBillState) => void;
}

export const KioskPosWorkspace: React.FC<KioskPosWorkspaceProps> = ({
  state,
  onUpdateState,
}) => {
  const tenant = state.tenants.find((t) => t.id === state.activeTenantId)!;
  const branch = state.branches.find((b) => b.id === state.activeBranchId)!;

  // Strictly scoped to this Kiosk's own tenant & branch (zero cross-store data)
  const kioskProducts = useMemo(
    () =>
      getTenantScopedProducts(state).filter(
        (p) => p.branchId === state.activeBranchId,
      ),
    [state],
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of kioskProducts) {
      if (p.category) set.add(p.category);
    }
    return ['All', ...Array.from(set)];
  }, [kioskProducts]);

  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [serviceType, setServiceType] = useState<'TAKEAWAY' | 'DINE_IN'>('TAKEAWAY');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI_RAZORPAY');
  const [cashTenderedRupees, setCashTenderedRupees] = useState('');
  const [lastReceipt, setLastReceipt] = useState<SaleInvoice | null>(null);
  const [tokenNumber, setTokenNumber] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return kioskProducts.filter((p) => {
      if (selectedCategory !== 'All' && p.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
      );
    });
  }, [kioskProducts, searchQuery, selectedCategory]);

  const totals = useMemo(() => computeAuthoritativeCartTotals(cart), [cart]);
  const totalQty = cart.reduce((sum, i) => sum + i.qty, 0);

  const addToOrder = (product: Product) => {
    setLastReceipt(null);
    setTokenNumber(null);
    if (product.stockQty <= 0) {
      setNotice({ type: 'err', text: `${product.name} is currently out of stock.` });
      return;
    }
    setCart((prev) => {
      const existing = prev.find((i) => i.productId === product.id);
      if (existing) {
        if (existing.qty >= product.stockQty) {
          setNotice({
            type: 'err',
            text: `Only ${product.stockQty} available for ${product.name}.`,
          });
          return prev;
        }
        return prev.map((i) =>
          i.productId === product.id ? { ...i, qty: i.qty + 1 } : i,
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
          unitPricePaise: product.sellingPricePaise,
          qty: 1,
          discountPct: 0,
          priceVersion: product.priceVersion,
        },
      ];
    });
    setNotice(null);
  };

  const adjustQty = (productId: string, delta: number) => {
    const prod = kioskProducts.find((p) => p.id === productId);
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId !== productId) return item;
          const next = item.qty + delta;
          if (next <= 0) return null;
          if (prod && next > prod.stockQty) {
            setNotice({
              type: 'err',
              text: `Only ${prod.stockQty} available for ${prod.name}.`,
            });
            return item;
          }
          return { ...item, qty: next };
        })
        .filter((x): x is CartItem => x !== null),
    );
  };

  const handleCompleteOrder = () => {
    if (cart.length === 0) return;
    const cashPaise =
      paymentMethod === 'CASH'
        ? cashTenderedRupees.trim()
          ? Math.round(Number(cashTenderedRupees) * 100)
          : totals.grandTotalPaise
        : undefined;

    const result = commitCheckout(state, {
      idempotencyKey: `kiosk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      items: cart,
      paymentMethod,
      cashTenderedPaise: cashPaise,
      managerApprovedOfflinePin: true,
    });

    onUpdateState(result.state);
    if (!result.ok || !result.invoice) {
      setNotice({ type: 'err', text: result.error ?? 'Could not complete kiosk order.' });
      return;
    }

    const nextSeq = 100 + result.state.invoices.filter((i) => i.tenantId === tenant.id).length;
    setTokenNumber(`TK-${nextSeq}`);
    setLastReceipt(result.invoice);
    setCart([]);
    setCashTenderedRupees('');
    setNotice({
      type: 'ok',
      text: `Order complete (${serviceType === 'TAKEAWAY' ? 'Takeaway' : 'Dine-In'}) — Token TK-${nextSeq}`,
    });
  };

  const handlePrintTokenReceipt = async () => {
    if (!lastReceipt) return;
    await printSaleReceipt(lastReceipt, {
      storeName: `${tenant.name} · Kiosk`,
      legalName: tenant.legalName,
      gstin: tenant.gstin,
      branchName: `${branch.name}${tokenNumber ? ` · ${tokenNumber}` : ''}`,
      branchAddress: branch.address,
      city: tenant.city,
    });
  };

  return (
    <div className="space-y-5 animate-card-enter">
      {/* Express Kiosk Header Bar with Glow & Sheen */}
      <section className="nex-sheen-card relative overflow-hidden nex-panel bg-gradient-to-br from-[#FFFCF8] via-white to-[#FFF1E4] border-l-4 border-l-[#157f5c] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 shadow-[0_18px_40px_-24px_rgba(10,20,40,0.18)] animate-kpi-rise">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-24 h-60 w-60 rounded-full bg-[#157f5c]/[0.08] blur-3xl animate-ambient-drift"
        />
        <div className="relative">
          <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-[#157f5c]">
            <Sparkles className="h-3 w-3" />
            Express Self-Serve Kiosk · {branch.name}
          </p>
          <h2 className="mt-0.5 font-serif-editorial text-2xl font-normal text-[#0A1428]">
            {tenant.name} Quick Order Menu
          </h2>
          <p className="mt-0.5 text-xs text-[#47526B]">
            Tap any item to add, choose Takeaway or Dine-In, and issue a token slip instantaneously.
          </p>
        </div>

        {/* Service Type Toggle */}
        <div className="inline-flex items-center rounded-xl border border-[#EBE3D8] bg-[#FAF6F0] p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setServiceType('TAKEAWAY')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 transition-all cursor-pointer ${
              serviceType === 'TAKEAWAY'
                ? 'bg-[#C2440F] text-white shadow-xs'
                : 'text-[#47526B] hover:text-[#0A1428]'
            }`}
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            Takeaway
          </button>
          <button
            type="button"
            onClick={() => setServiceType('DINE_IN')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 transition-all cursor-pointer ${
              serviceType === 'DINE_IN'
                ? 'bg-[#C2440F] text-white shadow-xs'
                : 'text-[#47526B] hover:text-[#0A1428]'
            }`}
          >
            <Utensils className="h-3.5 w-3.5" />
            Dine-In
          </button>
        </div>
      </section>

      {notice && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-semibold ${
            notice.type === 'ok'
              ? 'border-[#bde3cf] bg-[#effaf4] text-[#13694b]'
              : 'border-[#efb9b9] bg-[#fdf2f2] text-[#b91c1c]'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Touch-Friendly Visual Menu Grid */}
        <div className="lg:col-span-8 space-y-4">
          <div className="nex-panel bg-white p-3.5 sm:p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="nex-no-scrollbar nex-scroll-touch flex items-center flex-nowrap sm:flex-wrap gap-1.5 overflow-x-auto pb-0.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                    selectedCategory === cat
                      ? 'border-[#C2440F] bg-[#C2440F] text-white shadow-xs'
                      : 'border-[#EBE3D8] bg-[#FAF6F0] text-[#47526B] hover:border-[#C2440F]/50 hover:text-[#0A1428]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7a869c]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search menu item..."
                className="w-full rounded-xl border border-[#EBE3D8] bg-[#FCFAF7] py-2 pl-8 pr-3 text-xs focus:border-[#C2440F] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {filteredProducts.length === 0 ? (
            <div className="nex-panel bg-white py-16 px-6 text-center space-y-2">
              <p className="font-serif-editorial text-xl text-[#0A1428]">
                No Kiosk Menu Items Yet
              </p>
              <p className="text-xs text-[#47526B]">
                Open <strong>Quick Menu</strong> on the left to add items specifically for {tenant.name}.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-3">
              {filteredProducts.map((prod) => {
                const inCartQty = cart.find((i) => i.productId === prod.id)?.qty ?? 0;
                const out = prod.stockQty <= 0;
                return (
                  <button
                    key={prod.id}
                    type="button"
                    disabled={out}
                    onClick={() => addToOrder(prod)}
                    className={`nex-sheen-card nex-card-luxe nex-press group bg-white p-3.5 text-left flex flex-col justify-between gap-3 rounded-2xl cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
                      inCartQty > 0
                        ? 'border-[#C2440F] ring-2 ring-[#C2440F]/25 shadow-[0_14px_30px_-16px_rgba(194,68,15,0.42)]'
                        : ''
                    }`}
                  >
                    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-[#EBE3D8] bg-[#FAF6F0]">
                      <img
                        src={resolveProductImage(prod)}
                        alt={prod.name}
                        className={`h-full w-full transition-transform duration-300 group-hover:scale-105 ${
                          isPlaceholderArtUrl(prod.imageUrl) ? 'object-cover' : 'object-contain p-2'
                        }`}
                      />
                      {inCartQty > 0 && (
                        <span className="absolute left-2 top-2 rounded-full bg-[#C2440F] px-2.5 py-0.5 font-mono-num text-[10px] font-bold text-white shadow-sm">
                          {inCartQty} in order
                        </span>
                      )}
                      <span
                        className={`absolute right-2 top-2 rounded-full px-2 py-0.5 font-mono-num text-[10px] font-bold ${
                          out
                            ? 'bg-[#b91c1c] text-white'
                            : prod.stockQty <= prod.reorderLevel
                              ? 'bg-[#fef3c7] text-[#b45309]'
                              : 'bg-white/90 text-[#157f5c]'
                        }`}
                      >
                        {out ? 'Sold out' : `${prod.stockQty} left`}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-[#C2440F]">
                        {prod.category}
                      </p>
                      <h3 className="text-sm font-bold text-[#0A1428] leading-snug line-clamp-2">
                        {prod.name}
                      </h3>
                      <div className="flex items-center justify-between pt-1">
                        <span className="font-mono-num text-base font-extrabold text-[#0A1428]">
                          {formatINR(prod.sellingPricePaise)}
                        </span>
                        <span className="rounded-lg bg-[#FFF4EC] border border-[#F2CDB3] px-2.5 py-1 text-[11px] font-bold text-[#C2440F] group-hover:bg-[#C2440F] group-hover:text-white transition-colors">
                          + Add
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Touch Order Tray / Issued Token Slip */}
        <div className="lg:col-span-4">
          {lastReceipt ? (
            <div className="nex-panel bg-white p-5 space-y-4 animate-card-enter">
              <div className="rounded-xl bg-[#effaf4] border border-[#bde3cf] p-4 text-center space-y-1">
                <CheckCircle2 className="mx-auto h-7 w-7 text-[#157f5c]" />
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#157f5c]">
                  Order Confirmed · {serviceType === 'TAKEAWAY' ? 'Takeaway' : 'Dine-In'}
                </p>
                {tokenNumber && (
                  <p className="font-mono-num text-3xl font-extrabold text-[#0A1428]">
                    {tokenNumber}
                  </p>
                )}
              </div>

              <StyledTaxInvoiceReceipt
                compact
                invoice={lastReceipt}
                storeName={`${tenant.name} · Kiosk`}
                legalName={tenant.legalName}
                gstin={tenant.gstin}
                branchName={`${branch.name}${tokenNumber ? ` · ${tokenNumber}` : ''}`}
                branchAddress={branch.address}
                city={tenant.city}
              />

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handlePrintTokenReceipt()}
                  className="btn-burnt flex-1 inline-flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Token Slip
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLastReceipt(null);
                    setTokenNumber(null);
                  }}
                  className="rounded-xl border border-[#EBE3D8] bg-white px-4 py-2.5 text-xs font-semibold text-[#0A1428] hover:border-[#C2440F] cursor-pointer"
                >
                  New Order
                </button>
              </div>
            </div>
          ) : (
            <div className="nex-panel bg-white p-5 space-y-4 sticky top-20">
              <div className="flex items-center justify-between border-b border-[#EBE3D8] pb-3">
                <div>
                  <h3 className="font-serif-editorial text-xl font-normal text-[#0A1428]">
                    Kiosk Order ({totalQty})
                  </h3>
                  <p className="text-[11px] text-[#47526B]">
                    {serviceType === 'TAKEAWAY' ? 'Takeaway Counter' : 'Dine-In Service'}
                  </p>
                </div>
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCart([])}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#f2c9c9] px-2.5 py-1 text-[11px] font-semibold text-[#b91c1c] hover:bg-[#fef2f2] cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    Clear
                  </button>
                )}
              </div>

              {cart.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#EBE3D8] bg-[#FAF6F0]/65 py-12 px-4 text-center text-xs text-[#47526B]">
                  Tap items on the menu to start a new kiosk order.
                </div>
              ) : (
                <div className="nex-scroll-touch space-y-2.5 max-h-64 overflow-y-auto pr-1">
                  {cart.map((item) => (
                    <div
                      key={item.productId}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#EBE3D8] bg-[#FCFAF7] px-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-[#0A1428] truncate">{item.name}</p>
                        <p className="font-mono-num text-[11px] text-[#47526B]">
                          {formatINR(item.unitPricePaise)} × {item.qty}
                        </p>
                      </div>
                      <div className="inline-flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => adjustQty(item.productId, -1)}
                          className="rounded-lg border border-[#EBE3D8] bg-white p-1.5 hover:border-[#C2440F] cursor-pointer"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="font-mono-num font-bold min-w-[2ch] text-center">
                          {item.qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => adjustQty(item.productId, 1)}
                          className="rounded-lg border border-[#EBE3D8] bg-white p-1.5 text-[#C2440F] hover:border-[#C2440F] cursor-pointer"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="border-t border-dashed border-[#EBE3D8] pt-3 space-y-1.5 text-xs text-[#47526B]">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="font-mono-num font-semibold text-[#0A1428]">
                    {formatINR(totals.grossSubtotalPaise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>GST (Included)</span>
                  <span className="font-mono-num font-semibold text-[#0A1428]">
                    {formatINR(totals.cgstTotalPaise + totals.sgstTotalPaise)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#EBE3D8] text-lg font-extrabold text-[#C2440F]">
                  <span>Total</span>
                  <span className="font-mono-num">{formatINR(totals.grandTotalPaise)}</span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                {[
                  { id: 'UPI_RAZORPAY' as const, label: 'UPI', icon: QrCode },
                  { id: 'CASH' as const, label: 'Cash', icon: IndianRupee },
                  { id: 'CARD_RAZORPAY' as const, label: 'Card', icon: CreditCard },
                ].map((m) => {
                  const Icon = m.icon;
                  const active = paymentMethod === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPaymentMethod(m.id)}
                      className={`inline-flex flex-col items-center gap-1 rounded-xl border py-2.5 font-semibold transition-all cursor-pointer ${
                        active
                          ? 'border-[#C2440F] bg-[#FFF4EC] text-[#C2440F]'
                          : 'border-[#EBE3D8] bg-[#FCFAF7] text-[#47526B]'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      {m.label}
                    </button>
                  );
                })}
              </div>

              {paymentMethod === 'CASH' && cart.length > 0 && (
                <label className="block text-xs">
                  <span className="font-semibold text-[#0A1428]">Cash Received (₹)</span>
                  <input
                    type="number"
                    min={0}
                    value={cashTenderedRupees}
                    onChange={(e) => setCashTenderedRupees(e.target.value)}
                    placeholder={(totals.grandTotalPaise / 100).toFixed(2)}
                    className="mt-1 w-full rounded-xl border border-[#EBE3D8] bg-[#FCFAF7] px-3 py-2 font-mono-num text-xs font-bold"
                  />
                </label>
              )}

              <button
                type="button"
                disabled={cart.length === 0}
                onClick={handleCompleteOrder}
                className="btn-burnt w-full rounded-xl py-3 text-xs font-bold cursor-pointer"
              >
                Pay &amp; Issue Token Slip ({formatINR(totals.grandTotalPaise)})
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
