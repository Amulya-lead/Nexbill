import React, { useMemo, useState } from 'react';
import {
  Box,
  CheckCircle2,
  Clock,
  MapPin,
  PackageCheck,
  Plus,
  Printer,
  ShoppingBag,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { formatINR } from '../core/money';
import { isPlaceholderArtUrl, resolveProductImage } from '../core/productArt';
import { printSaleReceipt } from '../core/receiptPrinter';
import { commitCheckout, getTenantScopedProducts } from '../core/retailStore';
import type { NexBillState, PaymentMethod, SaleInvoice } from '../core/types';
import { StyledTaxInvoiceReceipt } from './StyledTaxInvoiceReceipt';

interface DarkStoreWorkspaceProps {
  state: NexBillState;
  onUpdateState: (next: NexBillState) => void;
}

type DarkOrderStage = 'NEW' | 'PICKING' | 'PACKED' | 'DISPATCHED' | 'DELIVERED';

interface DarkStoreOrderItem {
  productId: string;
  sku: string;
  barcode: string;
  name: string;
  gstRatePct: 0 | 5 | 12 | 18;
  unitPricePaise: number;
  priceVersion: number;
  qty: number;
  picked: boolean;
}

interface DarkStoreOrder {
  id: string;
  orderNumber: string;
  zone: string;
  paymentMethod: PaymentMethod;
  stage: DarkOrderStage;
  createdAt: string;
  items: DarkStoreOrderItem[];
  totalPaise: number;
  deliveryPartner?: string;
  bagCode?: string;
  invoice?: SaleInvoice;
}

const STAGE_META: Record<
  DarkOrderStage,
  { label: string; badgeClass: string; borderClass: string }
> = {
  NEW: {
    label: 'New Order',
    badgeClass: 'bg-[#FFF4EC] border-[#F2CDB3] text-[#C2440F]',
    borderClass: 'border-l-[#C2440F]',
  },
  PICKING: {
    label: 'Picking',
    badgeClass: 'bg-[#fef3c7] border-[#f3d1a0] text-[#b45309]',
    borderClass: 'border-l-[#b45309]',
  },
  PACKED: {
    label: 'Packed & Ready',
    badgeClass: 'bg-[#f1f4f9] border-[#cfd7e6] text-[#0A1428]',
    borderClass: 'border-l-[#0A1428]',
  },
  DISPATCHED: {
    label: 'Out for Delivery',
    badgeClass: 'bg-[#eef2ff] border-[#c7d2fe] text-[#3730a3]',
    borderClass: 'border-l-[#3730a3]',
  },
  DELIVERED: {
    label: 'Delivered',
    badgeClass: 'bg-[#effaf4] border-[#bde3cf] text-[#157f5c]',
    borderClass: 'border-l-[#157f5c]',
  },
};

const STORAGE_PREFIX = 'nexbill_dark_orders_v1_';

function loadOrders(key: string): DarkStoreOrder[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveOrders(key: string, orders: DarkStoreOrder[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(orders));
  } catch {
    // ignore storage quota errors
  }
}

export const DarkStoreWorkspace: React.FC<DarkStoreWorkspaceProps> = ({
  state,
  onUpdateState,
}) => {
  const tenant = state.tenants.find((t) => t.id === state.activeTenantId)!;
  const branch = state.branches.find((b) => b.id === state.activeBranchId)!;
  const storageKey = `${STORAGE_PREFIX}${tenant.id}_${branch.id}`;

  // Strictly scoped to this Dark Store's own inventory
  const warehouseProducts = useMemo(
    () =>
      getTenantScopedProducts(state).filter(
        (p) => p.branchId === state.activeBranchId,
      ),
    [state],
  );

  const [orders, setOrders] = useState<DarkStoreOrder[]>(() => loadOrders(storageKey));
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(
    () => loadOrders(storageKey)[0]?.id ?? null,
  );
  const [stageFilter, setStageFilter] = useState<'ALL' | DarkOrderStage>('ALL');
  const [showNewOrderModal, setShowNewOrderModal] = useState(false);

  // Incoming Online Order Builder
  const [newZone, setNewZone] = useState('Sector 1 · 1.2 km');
  const [newPayment, setNewPayment] = useState<PaymentMethod>('UPI_RAZORPAY');
  const [newOrderQtyMap, setNewOrderQtyMap] = useState<Record<string, number>>({});

  // Dispatch Form
  const [deliveryPartner, setDeliveryPartner] = useState('');
  const [bagCode, setBagCode] = useState('');
  const [previewSlipOrder, setPreviewSlipOrder] = useState<DarkStoreOrder | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const updateOrders = (next: DarkStoreOrder[]) => {
    setOrders(next);
    saveOrders(storageKey, next);
  };

  const selectedOrder =
    orders.find((o) => o.id === selectedOrderId) ?? orders[0] ?? null;

  const filteredOrders = useMemo(() => {
    if (stageFilter === 'ALL') return orders;
    return orders.filter((o) => o.stage === stageFilter);
  }, [orders, stageFilter]);

  const counts = useMemo(
    () => ({
      new: orders.filter((o) => o.stage === 'NEW').length,
      picking: orders.filter((o) => o.stage === 'PICKING').length,
      packed: orders.filter((o) => o.stage === 'PACKED').length,
      dispatched: orders.filter((o) => o.stage === 'DISPATCHED' || o.stage === 'DELIVERED').length,
    }),
    [orders],
  );

  const handleCreateIncomingOrder = () => {
    const items: DarkStoreOrderItem[] = [];
    for (const [productId, qty] of Object.entries(newOrderQtyMap)) {
      if (qty <= 0) continue;
      const prod = warehouseProducts.find((p) => p.id === productId);
      if (!prod) continue;
      items.push({
        productId: prod.id,
        sku: prod.sku,
        barcode: prod.barcode,
        name: prod.name,
        gstRatePct: prod.gstRatePct,
        unitPricePaise: prod.sellingPricePaise,
        priceVersion: prod.priceVersion,
        qty: Math.min(qty, Math.max(1, prod.stockQty)),
        picked: false,
      });
    }
    if (!items.length) {
      setNotice({ type: 'err', text: 'Select at least 1 warehouse item for the online order.' });
      return;
    }
    const totalPaise = items.reduce((sum, i) => sum + i.unitPricePaise * i.qty, 0);
    const seq = 1001 + orders.length;
    const order: DarkStoreOrder = {
      id: `ds_ord_${Date.now().toString(36)}`,
      orderNumber: `DS-${seq}`,
      zone: newZone.trim() || 'Local Delivery Zone',
      paymentMethod: newPayment,
      stage: 'NEW',
      createdAt: new Date().toISOString(),
      items,
      totalPaise,
    };
    const next = [order, ...orders];
    updateOrders(next);
    setSelectedOrderId(order.id);
    setNewOrderQtyMap({});
    setShowNewOrderModal(false);
    setNotice({
      type: 'ok',
      text: `Online order ${order.orderNumber} received (${items.length} line(s)). Ready for picking!`,
    });
  };

  const handleStartPicking = (orderId: string) => {
    updateOrders(orders.map((o) => (o.id === orderId ? { ...o, stage: 'PICKING' } : o)));
  };

  const handleToggleItemPicked = (orderId: string, productId: string) => {
    updateOrders(
      orders.map((o) => {
        if (o.id !== orderId) return o;
        const items = o.items.map((it) =>
          it.productId === productId ? { ...it, picked: !it.picked } : it,
        );
        return {
          ...o,
          stage: o.stage === 'NEW' ? 'PICKING' : o.stage,
          items,
        };
      }),
    );
  };

  const handleVerifyAndPack = (order: DarkStoreOrder) => {
    if (!order.items.every((i) => i.picked)) {
      setNotice({
        type: 'err',
        text: 'Pick and verify every item on the shelf checklist before packing.',
      });
      return;
    }

    const checkoutRes = commitCheckout(state, {
      idempotencyKey: `dark_${order.id}`,
      items: order.items.map((i) => ({
        productId: i.productId,
        sku: i.sku,
        barcode: i.barcode,
        name: i.name,
        gstRatePct: i.gstRatePct,
        unitPricePaise: i.unitPricePaise,
        qty: i.qty,
        discountPct: 0,
        priceVersion: i.priceVersion,
      })),
      paymentMethod: order.paymentMethod,
      cashTenderedPaise: order.paymentMethod === 'CASH' ? order.totalPaise : undefined,
      managerApprovedOfflinePin: true,
    });

    onUpdateState(checkoutRes.state);
    if (!checkoutRes.ok || !checkoutRes.invoice) {
      setNotice({
        type: 'err',
        text: checkoutRes.error ?? 'Insufficient warehouse stock to pack this order.',
      });
      return;
    }

    const generatedBag = bagCode.trim() || `BAG-${order.orderNumber.replace('DS-', '')}`;
    updateOrders(
      orders.map((o) =>
        o.id === order.id
          ? {
              ...o,
              stage: 'PACKED',
              bagCode: generatedBag,
              invoice: checkoutRes.invoice,
            }
          : o,
      ),
    );
    setNotice({
      type: 'ok',
      text: `${order.orderNumber} packed cleanly (${generatedBag}). Warehouse stock deducted & invoice saved!`,
    });
  };

  const handleDispatch = (order: DarkStoreOrder) => {
    const partner = deliveryPartner.trim() || 'Delivery Executive';
    updateOrders(
      orders.map((o) =>
        o.id === order.id
          ? { ...o, stage: 'DISPATCHED', deliveryPartner: partner }
          : o,
      ),
    );
    setDeliveryPartner('');
    setBagCode('');
    setNotice({
      type: 'ok',
      text: `${order.orderNumber} handed over to ${partner} — Out for 10–20 min delivery.`,
    });
  };

  const handleMarkDelivered = (orderId: string) => {
    updateOrders(orders.map((o) => (o.id === orderId ? { ...o, stage: 'DELIVERED' } : o)));
    setNotice({ type: 'ok', text: 'Order marked Delivered successfully.' });
  };

  const handlePrintSlip = async (order: DarkStoreOrder) => {
    if (!order.invoice) return;
    setPreviewSlipOrder(order);
    const res = await printSaleReceipt(order.invoice, {
      storeName: `${tenant.name} · Dark Store`,
      legalName: tenant.legalName,
      gstin: tenant.gstin,
      branchName: `${branch.name} · ${order.orderNumber}${order.bagCode ? ` (${order.bagCode})` : ''}`,
      branchAddress: `Zone: ${order.zone}`,
      city: tenant.city,
    });
    if (!res.ok) {
      setNotice({
        type: 'err',
        text: res.error || 'No printer selected — formatted Packing Slip is open for preview.',
      });
    } else {
      setNotice({
        type: 'ok',
        text: `Sent Packing Slip for ${order.orderNumber} to print.`,
      });
    }
  };

  const handleDeleteDraftOrder = (orderId: string) => {
    const next = orders.filter((o) => o.id !== orderId);
    updateOrders(next);
    if (selectedOrderId === orderId) {
      setSelectedOrderId(next[0]?.id ?? null);
    }
  };

  return (
    <div className="space-y-6 animate-card-enter">
      {/* Flagship Dark Store Fulfillment Header with Ambient Glow */}
      <section className="nex-sheen-card relative overflow-hidden nex-panel bg-gradient-to-br from-[#FFFCF8] via-white to-[#FFF1E4] border-l-4 border-l-[#0A1428] p-6 sm:p-7 flex flex-wrap items-center justify-between gap-4 shadow-[0_18px_40px_-24px_rgba(10,20,40,0.18)] animate-kpi-rise">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-24 h-60 w-60 rounded-full bg-[#C2440F]/[0.1] blur-3xl animate-ambient-drift"
        />
        <div className="relative">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#F2CDB3] bg-white/90 px-3 py-1 shadow-2xs">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#157f5c] opacity-65" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-[#157f5c]" />
            </span>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#0A1428]">
              Dark Store Fulfillment Center · {branch.name}
            </p>
          </div>
          <h2 className="mt-2 font-serif-editorial text-2xl sm:text-[30px] font-normal tracking-tight text-[#0A1428]">
            Online Picking, Packing &amp; <span className="italic text-[#C2440F]">Dispatch</span>
          </h2>
          <p className="mt-1 text-xs text-[#47526B]">
            No walk-in customers — receive digital orders, pick from warehouse shelves, pack, verify, and hand over to delivery partners.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowNewOrderModal(true)}
          className="relative btn-burnt inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold shadow-[0_10px_24px_-10px_rgba(194,68,15,0.65)] hover:-translate-y-0.5 transition-all cursor-pointer shrink-0"
        >
          <Plus className="h-4 w-4" />
          Receive Online Order
        </button>
      </section>

      {/* Clean White Pipeline Cards (Cohesive White · Cream · Burnt Orange Theme) */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[
          {
            label: 'New Orders',
            val: counts.new,
            accent: 'text-[#C2440F]',
            dot: 'bg-[#C2440F]',
            bar: 'bg-[#C2440F]',
            filter: 'NEW' as const,
          },
          {
            label: 'Picking Now',
            val: counts.picking,
            accent: 'text-[#b45309]',
            dot: 'bg-[#d97706]',
            bar: 'bg-[#d97706]',
            filter: 'PICKING' as const,
          },
          {
            label: 'Packed & Ready',
            val: counts.packed,
            accent: 'text-[#0A1428]',
            dot: 'bg-[#0A1428]',
            bar: 'bg-[#0A1428]',
            filter: 'PACKED' as const,
          },
          {
            label: 'Dispatched / Done',
            val: counts.dispatched,
            accent: 'text-[#157f5c]',
            dot: 'bg-[#157f5c]',
            bar: 'bg-[#157f5c]',
            filter: 'DISPATCHED' as const,
          },
        ].map((card) => {
          const active = stageFilter === card.filter;
          const total = Math.max(1, orders.length);
          const pct = Math.round((card.val / total) * 100);
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => setStageFilter((prev) => (prev === card.filter ? 'ALL' : card.filter))}
              className={`nex-sheen-card nex-panel nex-kpi-lift bg-white p-4 text-left space-y-2.5 animate-kpi-rise cursor-pointer ${
                active
                  ? 'border-[#C2440F] ring-2 ring-[#C2440F]/25 shadow-[0_14px_30px_-18px_rgba(194,68,15,0.45)] -translate-y-0.5'
                  : 'hover:border-[#C2440F]/45'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#47526B]">
                  {card.label}
                </span>
                <span className={`h-2 w-2 rounded-full ${card.dot}`} />
              </div>
              <span className={`block font-mono-num text-2xl font-extrabold ${card.accent}`}>
                {card.val}
              </span>
              <div className="h-1 w-full overflow-hidden rounded-full bg-[#f1ebe3]">
                <div
                  className={`h-full rounded-full ${card.bar} transition-all duration-500`}
                  style={{ width: `${card.val > 0 ? Math.max(14, pct) : 0}%` }}
                />
              </div>
            </button>
          );
        })}
      </div>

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

      {/* Main Split: Digital Order Queue (Left) + Fulfillment Workbench (Right) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5 space-y-3">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-bold uppercase tracking-wider text-[#47526B]">
              Order Queue ({filteredOrders.length})
            </span>
            {stageFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setStageFilter('ALL')}
                className="text-xs font-semibold text-[#C2440F] hover:underline cursor-pointer"
              >
                Show All
              </button>
            )}
          </div>

          {filteredOrders.length === 0 ? (
            <div className="nex-panel bg-white py-14 px-6 text-center space-y-2">
              <ShoppingBag className="mx-auto h-7 w-7 text-[#C2440F]" />
              <p className="text-sm font-bold text-[#0A1428]">No Online Orders in Queue</p>
              <p className="text-xs text-[#47526B]">
                Click <strong>Receive Online Order</strong> above to start a picking &amp; dispatch workflow.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredOrders.map((ord) => {
                const meta = STAGE_META[ord.stage];
                const active = selectedOrder?.id === ord.id;
                const pickedCount = ord.items.filter((i) => i.picked).length;
                return (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => setSelectedOrderId(ord.id)}
                    className={`w-full nex-panel bg-white border-l-4 ${meta.borderClass} p-4 text-left space-y-2 transition-all cursor-pointer ${
                      active ? 'ring-2 ring-[#C2440F]/35 shadow-md' : 'hover:border-[#C2440F]/45'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-num text-sm font-extrabold text-[#0A1428]">
                        {ord.orderNumber}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-[#47526B]">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3 text-[#C2440F]" />
                        {ord.zone}
                      </span>
                      <span className="font-mono-num font-bold text-[#C2440F]">
                        {formatINR(ord.totalPaise)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#647188]">
                      <span>
                        {pickedCount}/{ord.items.length} picked
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        SLA 10–20 min
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Active Fulfillment Stage */}
        <div className="lg:col-span-7">
          {!selectedOrder ? (
            <div className="nex-panel bg-white py-20 px-6 text-center space-y-2">
              <Box className="mx-auto h-9 w-9 text-[#0A1428]/40" />
              <p className="font-serif-editorial text-xl text-[#0A1428]">
                Select an Order to Fulfill
              </p>
              <p className="text-xs text-[#47526B]">
                Review shelf pick-lists, pack orders, print slips, and hand off to delivery executives here.
              </p>
            </div>
          ) : (
            <div className="nex-panel bg-white p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EBE3D8] pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num text-xl font-extrabold text-[#0A1428]">
                      {selectedOrder.orderNumber}
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${STAGE_META[selectedOrder.stage].badgeClass}`}
                    >
                      {STAGE_META[selectedOrder.stage].label}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#47526B]">
                    Delivery Zone: <strong className="text-[#0A1428]">{selectedOrder.zone}</strong>
                    {selectedOrder.bagCode ? ` · ${selectedOrder.bagCode}` : ''}
                    {selectedOrder.deliveryPartner ? ` · ${selectedOrder.deliveryPartner}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {selectedOrder.invoice && (
                    <button
                      type="button"
                      onClick={() => void handlePrintSlip(selectedOrder)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#F2CDB3] bg-[#FFF4EC] px-3.5 py-2 text-xs font-semibold text-[#C2440F] hover:bg-[#C2440F] hover:text-white transition-colors cursor-pointer"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Print Packing Slip
                    </button>
                  )}
                  {(selectedOrder.stage === 'NEW' || selectedOrder.stage === 'PICKING') && (
                    <button
                      type="button"
                      onClick={() => handleDeleteDraftOrder(selectedOrder.id)}
                      className="rounded-xl border border-[#f2c9c9] p-2 text-[#b91c1c] hover:bg-[#fef2f2] cursor-pointer"
                      aria-label="Cancel draft order"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* 5-Step Visual Fulfillment Progress Tracker */}
              <div className="grid grid-cols-5 gap-1.5 rounded-xl border border-[#EBE3D8] bg-[#FAF6F0] p-2">
                {(
                  [
                    { id: 'NEW', label: 'New' },
                    { id: 'PICKING', label: 'Picking' },
                    { id: 'PACKED', label: 'Packed' },
                    { id: 'DISPATCHED', label: 'Transit' },
                    { id: 'DELIVERED', label: 'Delivered' },
                  ] as const
                ).map((step, idx) => {
                  const stageOrder = ['NEW', 'PICKING', 'PACKED', 'DISPATCHED', 'DELIVERED'];
                  const currentIdx = stageOrder.indexOf(selectedOrder.stage);
                  const done = idx <= currentIdx;
                  return (
                    <div
                      key={step.id}
                      className={`rounded-lg py-1.5 px-1 text-center text-[10px] font-bold transition-all duration-300 ${
                        done
                          ? idx === currentIdx
                            ? 'bg-gradient-to-r from-[#C2440F] to-[#E26832] text-white shadow-[0_6px_16px_-6px_rgba(194,68,15,0.65)] ring-1 ring-white/30'
                            : 'bg-white text-[#157f5c] border border-[#bde3cf]'
                          : 'text-[#8792A5]'
                      }`}
                    >
                      {step.label}
                    </div>
                  );
                })}
              </div>

              {/* Pick-list Checklist */}
              <div className="space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wider text-[#47526B]">
                  Warehouse Pick-List ({selectedOrder.items.filter((i) => i.picked).length}/
                  {selectedOrder.items.length} Picked)
                </p>
                <div className="divide-y divide-[#EBE3D8] rounded-xl border border-[#EBE3D8] bg-[#FCFAF7]">
                  {selectedOrder.items.map((item) => {
                    const locked =
                      selectedOrder.stage === 'PACKED' ||
                      selectedOrder.stage === 'DISPATCHED' ||
                      selectedOrder.stage === 'DELIVERED';
                    return (
                      <label
                        key={item.productId}
                        className={`flex items-center justify-between gap-3 px-4 py-3 text-xs ${
                          locked ? '' : 'cursor-pointer hover:bg-[#FFF9F4]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <input
                            type="checkbox"
                            disabled={locked}
                            checked={item.picked}
                            onChange={() =>
                              handleToggleItemPicked(selectedOrder.id, item.productId)
                            }
                            className="h-4 w-4 accent-[#C2440F] cursor-pointer"
                          />
                          <div className="min-w-0">
                            <p
                              className={`font-bold ${
                                item.picked ? 'line-through text-[#647188]' : 'text-[#0A1428]'
                              }`}
                            >
                              {item.qty}× {item.name}
                            </p>
                            <p className="font-mono-num text-[10px] text-[#647188]">
                              SKU {item.sku} · {formatINR(item.unitPricePaise)} each
                            </p>
                          </div>
                        </div>
                        <span className="font-mono-num font-bold text-[#0A1428] shrink-0">
                          {formatINR(item.unitPricePaise * item.qty)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Stage-Specific Action Controls */}
              {selectedOrder.stage === 'NEW' && (
                <button
                  type="button"
                  onClick={() => handleStartPicking(selectedOrder.id)}
                  className="btn-burnt w-full rounded-xl py-3 text-xs font-bold cursor-pointer"
                >
                  Start Shelf Picking
                </button>
              )}

              {selectedOrder.stage === 'PICKING' && (
                <div className="space-y-3">
                  <input
                    type="text"
                    value={bagCode}
                    onChange={(e) => setBagCode(e.target.value)}
                    placeholder="Optional Bag / Crate Tag (e.g. BAG-101)"
                    className="w-full rounded-xl border border-[#EBE3D8] bg-[#FCFAF7] px-3.5 py-2.5 text-xs focus:border-[#C2440F] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleVerifyAndPack(selectedOrder)}
                    className="btn-burnt w-full inline-flex items-center justify-center gap-2 rounded-xl py-3 text-xs font-bold cursor-pointer"
                  >
                    <PackageCheck className="h-4 w-4" />
                    Verify &amp; Pack Order (Deducts Stock)
                  </button>
                </div>
              )}

              {selectedOrder.stage === 'PACKED' && (
                <div className="space-y-3">
                  <input
                    type="text"
                    value={deliveryPartner}
                    onChange={(e) => setDeliveryPartner(e.target.value)}
                    placeholder="Delivery Partner Name / Rider ID"
                    className="w-full rounded-xl border border-[#EBE3D8] bg-[#FCFAF7] px-3.5 py-2.5 text-xs focus:border-[#C2440F] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleDispatch(selectedOrder)}
                    className="btn-burnt w-full inline-flex items-center justify-center gap-2 rounded-xl py-3 text-xs font-bold cursor-pointer"
                  >
                    <Truck className="h-4 w-4" />
                    Hand Over to Delivery Partner
                  </button>
                </div>
              )}

              {selectedOrder.stage === 'DISPATCHED' && (
                <button
                  type="button"
                  onClick={() => handleMarkDelivered(selectedOrder.id)}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#157f5c] hover:bg-[#116b4d] py-3 text-xs font-bold text-white transition-colors cursor-pointer"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Mark Order Delivered
                </button>
              )}

              {selectedOrder.stage === 'DELIVERED' && (
                <div className="rounded-xl border border-[#bde3cf] bg-[#effaf4] p-4 flex flex-col items-center gap-3 text-center text-xs font-bold text-[#13694b]">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-5 w-5" />
                    Order delivered cleanly and logged in Orders &amp; Invoices.
                  </div>
                  {selectedOrder.invoice && (
                    <button
                      type="button"
                      onClick={() => void handlePrintSlip(selectedOrder)}
                      className="btn-burnt inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      View &amp; Print Packing Slip
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Incoming Online Order Modal */}
      {showNewOrderModal && (
        <div
          onClick={() => setShowNewOrderModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1428]/45 p-4 backdrop-blur-xs animate-backdrop-fade"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-[#EBE3D8] bg-white p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-[#EBE3D8] pb-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#C2440F]">
                  Incoming Digital Order
                </p>
                <h3 className="font-serif-editorial text-xl text-[#0A1428]">
                  Create Dark Store Order
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowNewOrderModal(false)}
                className="rounded-lg p-1.5 text-[#47526B] hover:text-[#C2440F] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
              <label className="block">
                <span className="font-semibold text-[#0A1428]">Delivery Zone</span>
                <input
                  type="text"
                  value={newZone}
                  onChange={(e) => setNewZone(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#EBE3D8] bg-[#FCFAF7] px-3 py-2 text-xs"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-[#0A1428]">Payment Mode</span>
                <select
                  value={newPayment}
                  onChange={(e) => setNewPayment(e.target.value as PaymentMethod)}
                  className="mt-1 w-full rounded-xl border border-[#EBE3D8] bg-[#FCFAF7] px-3 py-2 text-xs font-semibold"
                >
                  <option value="UPI_RAZORPAY">Online UPI (Prepaid)</option>
                  <option value="CARD_RAZORPAY">Card (Prepaid)</option>
                  <option value="CASH">Cash on Delivery</option>
                </select>
              </label>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-semibold text-[#0A1428] block">
                Select Warehouse Items
              </span>
              {warehouseProducts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#EBE3D8] bg-[#FAF6F0] p-6 text-center text-xs text-[#47526B]">
                  Add items in <strong>Warehouse Stock</strong> first.
                </div>
              ) : (
                <div className="max-h-60 overflow-y-auto divide-y divide-[#EBE3D8] rounded-xl border border-[#EBE3D8]">
                  {warehouseProducts.map((p) => {
                    const out = p.stockQty <= 0;
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={resolveProductImage(p)}
                            alt={p.name}
                            className={`h-9 w-10 rounded-lg border border-[#EBE3D8] bg-white shrink-0 ${
                              isPlaceholderArtUrl(p.imageUrl) ? 'object-cover' : 'object-contain p-0.5'
                            }`}
                          />
                          <div className="min-w-0">
                            <p className="font-bold text-[#0A1428] truncate">{p.name}</p>
                            <p className="font-mono-num text-[10px] text-[#47526B]">
                              {formatINR(p.sellingPricePaise)} · {out ? 'Out of stock' : `${p.stockQty} left`}
                            </p>
                          </div>
                        </div>
                        <input
                          type="number"
                          min={0}
                          max={p.stockQty}
                          disabled={out}
                          value={newOrderQtyMap[p.id] ?? 0}
                          onChange={(e) =>
                            setNewOrderQtyMap((prev) => ({
                              ...prev,
                              [p.id]: Math.min(
                                p.stockQty,
                                Math.max(0, Math.trunc(Number(e.target.value) || 0)),
                              ),
                            }))
                          }
                          className="w-16 rounded-lg border border-[#EBE3D8] bg-[#FCFAF7] px-2 py-1 text-center font-mono-num text-xs font-bold"
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewOrderModal(false)}
                className="rounded-xl border border-[#EBE3D8] px-4 py-2 text-xs font-semibold text-[#47526B] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateIncomingOrder}
                className="btn-burnt rounded-xl px-5 py-2 text-xs font-semibold cursor-pointer"
              >
                Add to Fulfillment Queue
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Packing Slip / Tax Invoice Preview Modal */}
      {previewSlipOrder && previewSlipOrder.invoice && (
        <div
          onClick={() => setPreviewSlipOrder(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1428]/45 p-4 backdrop-blur-xs animate-backdrop-fade"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-lg w-full max-h-[92vh] overflow-y-auto rounded-2xl border border-[#EBE3D8] bg-[#FAF6F0] p-5 shadow-2xl space-y-4 animate-card-enter"
          >
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#C2440F]">
                  Dark Store Packing Slip
                </span>
                <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
                  {previewSlipOrder.orderNumber}
                  {previewSlipOrder.bagCode ? ` · ${previewSlipOrder.bagCode}` : ''}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewSlipOrder(null)}
                aria-label="Close packing slip preview"
                className="rounded-full border border-[#EBE3D8] bg-white p-1.5 text-[#47526B] hover:border-[#C2440F] hover:text-[#C2440F] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <StyledTaxInvoiceReceipt
              invoice={previewSlipOrder.invoice}
              storeName={`${tenant.name} · Dark Store`}
              legalName={tenant.legalName}
              gstin={tenant.gstin}
              branchName={`${branch.name} · ${previewSlipOrder.orderNumber}${previewSlipOrder.bagCode ? ` (${previewSlipOrder.bagCode})` : ''}`}
              branchAddress={`Zone: ${previewSlipOrder.zone}`}
              city={tenant.city}
            />

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPreviewSlipOrder(null)}
                className="rounded-xl border border-[#EBE3D8] bg-white px-4 py-2 text-xs font-semibold text-[#47526B] cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => void handlePrintSlip(previewSlipOrder)}
                className="btn-burnt inline-flex items-center gap-2 rounded-xl px-5 py-2 text-xs font-semibold cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
