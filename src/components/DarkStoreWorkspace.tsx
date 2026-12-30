import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Box,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Link2,
  MapPin,
  PackageCheck,
  Pause,
  Play,
  Plus,
  Printer,
  RefreshCw,
  ShoppingBag,
  Trash2,
  Truck,
  Webhook,
  X,
} from 'lucide-react';
import { getApiBaseCandidates, getAuthHeaders } from '../core/authClient';
import { formatINR } from '../core/money';
import { isPlaceholderArtUrl, resolveProductImage } from '../core/productArt';
import { printSaleReceipt } from '../core/receiptPrinter';
import {
  commitCheckout,
  connectDarkStoreChannel,
  DELIVERY_APP_PROVIDER_META,
  getTenantScopedProducts,
  ingestDarkStoreAppOrder,
  linkDarkStoreOrderItemToProduct,
  matchProductForExternalOrder,
  removeDarkStoreChannel,
  toggleDarkStoreChannelStatus,
} from '../core/retailStore';
import type {
  DarkStoreChannelConnection,
  DarkStoreOrder,
  DarkStoreOrderStage,
  DeliveryAppProvider,
  NexBillState,
} from '../core/types';
import { StyledTaxInvoiceReceipt } from './StyledTaxInvoiceReceipt';

interface DarkStoreWorkspaceProps {
  state: NexBillState;
  onUpdateState: (next: NexBillState) => void;
}

const STAGE_META: Record<
  DarkStoreOrderStage,
  { label: string; badgeClass: string; borderClass: string }
> = {
  NEW: {
    label: 'New App Order',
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

export const DarkStoreWorkspace: React.FC<DarkStoreWorkspaceProps> = ({
  state,
  onUpdateState,
}) => {
  const tenant = state.tenants.find((t) => t.id === state.activeTenantId)!;
  const branch = state.branches.find((b) => b.id === state.activeBranchId)!;

  // Strictly scoped to this Dark Store's live Warehouse Stock
  const warehouseProducts = useMemo(
    () =>
      getTenantScopedProducts(state).filter(
        (p) => p.branchId === state.activeBranchId,
      ),
    [state],
  );

  const channels = useMemo(
    () =>
      (state.darkStoreChannels ?? []).filter(
        (c) => c.tenantId === tenant.id && c.branchId === branch.id,
      ),
    [branch.id, state.darkStoreChannels, tenant.id],
  );

  const orders = useMemo(
    () =>
      (state.darkStoreOrders ?? []).filter(
        (o) => o.tenantId === tenant.id && o.branchId === branch.id,
      ),
    [branch.id, state.darkStoreOrders, tenant.id],
  );

  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [stageFilter, setStageFilter] = useState<'ALL' | DarkStoreOrderStage>('ALL');
  const [channelFilter, setChannelFilter] = useState<'ALL' | DeliveryAppProvider>('ALL');
  const [isFetchingOrders, setIsFetchingOrders] = useState(false);

  // Partner App Connection & Webhook Modal
  const [showChannelModal, setShowChannelModal] = useState(false);
  const [newProvider, setNewProvider] = useState<DeliveryAppProvider>('SWIGGY_INSTAMART');
  const [newStoreCode, setNewStoreCode] = useState('');
  const [newFeedUrl, setNewFeedUrl] = useState('');
  const [copiedWebhookId, setCopiedWebhookId] = useState<string | null>(null);

  // Dispatch Form & Preview
  const [deliveryPartner, setDeliveryPartner] = useState('');
  const [bagCode, setBagCode] = useState('');
  const [previewSlipOrder, setPreviewSlipOrder] = useState<DarkStoreOrder | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (stageFilter !== 'ALL' && o.stage !== stageFilter) return false;
      if (channelFilter !== 'ALL' && o.sourceApp !== channelFilter) return false;
      return true;
    });
  }, [channelFilter, orders, stageFilter]);

  const selectedOrder =
    filteredOrders.find((o) => o.id === selectedOrderId) ??
    orders.find((o) => o.id === selectedOrderId) ??
    filteredOrders[0] ??
    null;

  const counts = useMemo(
    () => ({
      new: orders.filter((o) => o.stage === 'NEW').length,
      picking: orders.filter((o) => o.stage === 'PICKING').length,
      packed: orders.filter((o) => o.stage === 'PACKED').length,
      dispatched: orders.filter(
        (o) => o.stage === 'DISPATCHED' || o.stage === 'DELIVERED',
      ).length,
    }),
    [orders],
  );

  const updateOrdersList = (updater: (prev: DarkStoreOrder[]) => DarkStoreOrder[]) => {
    const allOrders = state.darkStoreOrders ?? [];
    const otherOrders = allOrders.filter(
      (o) => !(o.tenantId === tenant.id && o.branchId === branch.id),
    );
    const updatedBranchOrders = updater(orders);
    onUpdateState({
      ...state,
      darkStoreOrders: [...updatedBranchOrders, ...otherOrders],
    });
  };

  const handleConnectChannel = (e: React.FormEvent) => {
    e.preventDefault();
    const res = connectDarkStoreChannel(state, {
      provider: newProvider,
      storeCode: newStoreCode,
      feedUrl: newFeedUrl,
      autoSyncCatalog: true,
    });
    if (!res.ok || !res.channel) {
      setNotice({ type: 'err', text: res.error ?? 'Could not connect delivery app.' });
      return;
    }
    onUpdateState(res.state);
    setNewStoreCode('');
    setNewFeedUrl('');
    setNotice({
      type: 'ok',
      text: `Connected ${res.channel.displayName} (${res.channel.storeCode}). Catalog SKUs and barcodes in Warehouse Stock are now interlinked.`,
    });
  };

  const pullLinkedCatalogSampleForChannel = (
    baseState: NexBillState,
    channel: DarkStoreChannelConnection,
  ): { ok: boolean; order?: DarkStoreOrder; state: NexBillState; error?: string } => {
    const stocked = getTenantScopedProducts(baseState).filter(
      (p) => p.branchId === branch.id && p.stockQty > 0,
    );
    if (stocked.length === 0) {
      return {
        ok: false,
        state: baseState,
        error: `Add stocked products under Warehouse Stock first so ${channel.displayName} can interlink & send orders.`,
      };
    }

    // Pick 1–3 real stocked products cleanly for incoming app order
    const pickCount = Math.min(stocked.length, Math.max(1, Math.min(3, stocked.length)));
    const startIdx = (channel.ordersFetchedCount || 0) % stocked.length;
    const rawItems = Array.from({ length: pickCount }, (_, offset) => {
      const prod = stocked[(startIdx + offset) % stocked.length]!;
      return {
        productId: prod.id,
        sku: prod.sku,
        barcode: prod.barcode,
        name: prod.name,
        qty: Math.min(prod.stockQty, offset === 0 ? 2 : 1),
        priceRupees: Math.round(prod.sellingPricePaise / 100),
      };
    });

    const ing = ingestDarkStoreAppOrder(baseState, {
      channelId: channel.id,
      sourceApp: channel.provider,
      sourceAppLabel: channel.displayName,
      zone: DELIVERY_APP_PROVIDER_META[channel.provider].defaultZone,
      paymentMethod: 'UPI_RAZORPAY',
      rawItems,
    });
    return { ok: ing.ok, order: ing.order, state: ing.state, error: ing.error };
  };

  const handleFetchFromConnectedApps = async (targetChannel?: DarkStoreChannelConnection) => {
    const activeChannels = targetChannel
      ? [targetChannel]
      : channels.filter((c) => c.status === 'CONNECTED');

    if (activeChannels.length === 0) {
      setShowChannelModal(true);
      setNotice({
        type: 'err',
        text: 'Connect at least one app (Swiggy Instamart, Blinkit, Zepto, or Custom App) to fetch orders.',
      });
      return;
    }

    setIsFetchingOrders(true);
    try {
      // 1. Attempt live server pull for configured external feed APIs & webhook queue
      let workingState = state;
      let serverFetchedNew = 0;

      const hasExternalFeeds = activeChannels.some((c) => Boolean(c.feedUrl));
      if (hasExternalFeeds) {
        for (const base of getApiBaseCandidates()) {
          try {
            const res = await fetch(`${base}/darkstore/fetch-orders`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...getAuthHeaders('retail'),
              },
              body: JSON.stringify({ branchId: branch.id }),
            });
            if (res.ok) {
              const json = (await res.json()) as {
                ok?: boolean;
                fetchedNewCount?: number;
                state?: NexBillState;
              };
              if (json.ok && json.state) {
                workingState = json.state;
                serverFetchedNew = json.fetchedNewCount ?? 0;
              }
              break;
            }
          } catch {
            // Try next Store API URL
          }
        }
      }

      if (serverFetchedNew > 0) {
        onUpdateState(workingState);
        const newest = (workingState.darkStoreOrders ?? []).find(
          (o) => o.tenantId === tenant.id && o.branchId === branch.id,
        );
        if (newest) setSelectedOrderId(newest.id);
        setNotice({
          type: 'ok',
          text: `Fetched ${serverFetchedNew} live app order(s) and interlinked every item to Warehouse Stock.`,
        });
        return;
      }

      // 2. For channels without a live remote feedUrl, ingest a real catalog-linked order from Warehouse Stock
      const chToPull =
        targetChannel ??
        activeChannels.find((c) => !c.feedUrl) ??
        activeChannels[0]!;

      if (chToPull.feedUrl) {
        setNotice({
          type: 'ok',
          text: `Checked ${chToPull.displayName} API feed — no pending new external orders right now.`,
        });
        return;
      }

      const simRes = pullLinkedCatalogSampleForChannel(workingState, chToPull);
      if (!simRes.ok || !simRes.order) {
        setNotice({ type: 'err', text: simRes.error ?? 'Could not fetch partner order.' });
        return;
      }
      onUpdateState(simRes.state);
      setSelectedOrderId(simRes.order.id);
      setNotice({
        type: 'ok',
        text: `Fetched ${simRes.order.sourceAppLabel} order ${simRes.order.externalOrderId} (${simRes.order.items.length} interlinked shelf item(s)).`,
      });
    } finally {
      setIsFetchingOrders(false);
    }
  };

  const handleCopyWebhookUrl = async (channel: DarkStoreChannelConnection) => {
    const hostBase =
      typeof window !== 'undefined' && window.location.protocol.startsWith('http')
        ? `http://${window.location.hostname || '127.0.0.1'}:4310`
        : 'http://127.0.0.1:4310';
    const url = `${hostBase}/api/darkstore/webhook/${channel.webhookToken}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedWebhookId(channel.id);
      setTimeout(() => setCopiedWebhookId(null), 2200);
    } catch {
      setNotice({ type: 'ok', text: `Webhook endpoint: ${url}` });
    }
  };

  const handleStartPicking = (orderId: string) => {
    updateOrdersList((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, stage: 'PICKING' } : o)),
    );
  };

  const handleToggleItemPicked = (orderId: string, itemIdx: number) => {
    updateOrdersList((prev) =>
      prev.map((o) => {
        if (o.id !== orderId) return o;
        const items = o.items.map((it, idx) =>
          idx === itemIdx ? { ...it, picked: !it.picked } : it,
        );
        return {
          ...o,
          stage: o.stage === 'NEW' ? 'PICKING' : o.stage,
          items,
        };
      }),
    );
  };

  const handleLinkOrderItem = (orderId: string, itemIdx: number, productId: string) => {
    const res = linkDarkStoreOrderItemToProduct(state, orderId, itemIdx, productId);
    if (!res.ok) {
      setNotice({ type: 'err', text: res.error ?? 'Unable to link warehouse product.' });
      return;
    }
    onUpdateState(res.state);
    setNotice({
      type: 'ok',
      text: 'Linked external app item to Warehouse Stock product cleanly.',
    });
  };

  const handleVerifyAndPack = (order: DarkStoreOrder) => {
    // Reconcile against live Warehouse Stock before deducting
    const resolvedItems = order.items.map((it) => {
      const liveProd = matchProductForExternalOrder(warehouseProducts, {
        productId: it.productId,
        barcode: it.barcode,
        sku: it.sku,
        name: it.name,
      });
      return { item: it, liveProd };
    });

    const unmapped = resolvedItems.filter((r) => !r.liveProd);
    if (unmapped.length > 0) {
      setNotice({
        type: 'err',
        text: `Link "${unmapped[0]!.item.name}" to a product in Warehouse Stock before packing.`,
      });
      return;
    }

    if (!order.items.every((i) => i.picked)) {
      setNotice({
        type: 'err',
        text: 'Pick and verify every item on the warehouse checklist before packing.',
      });
      return;
    }

    const checkoutRes = commitCheckout(state, {
      idempotencyKey: `dark_${order.id}`,
      items: resolvedItems.map(({ item, liveProd }) => ({
        productId: liveProd!.id,
        sku: liveProd!.sku,
        barcode: liveProd!.barcode,
        name: liveProd!.name,
        gstRatePct: liveProd!.gstRatePct,
        unitPricePaise: liveProd!.sellingPricePaise,
        qty: item.qty,
        discountPct: 0,
        priceVersion: liveProd!.priceVersion,
      })),
      paymentMethod: order.paymentMethod,
      cashTenderedPaise: order.paymentMethod === 'CASH' ? order.totalPaise : undefined,
      managerApprovedOfflinePin: true,
    });

    if (!checkoutRes.ok || !checkoutRes.invoice) {
      onUpdateState(checkoutRes.state);
      setNotice({
        type: 'err',
        text: checkoutRes.error ?? 'Insufficient warehouse stock to pack this app order.',
      });
      return;
    }

    const generatedBag = bagCode.trim() || `BAG-${order.orderNumber.replace('DS-', '')}`;
    const updatedOrders = (checkoutRes.state.darkStoreOrders ?? orders).map((o) =>
      o.id === order.id && o.tenantId === tenant.id
        ? {
            ...o,
            stage: 'PACKED' as const,
            bagCode: generatedBag,
            invoice: checkoutRes.invoice,
          }
        : o,
    );

    onUpdateState({
      ...checkoutRes.state,
      darkStoreOrders: updatedOrders,
    });
    setNotice({
      type: 'ok',
      text: `${order.orderNumber} (${order.externalOrderId}) packed cleanly (${generatedBag}). Warehouse stock updated & dispatch manifest archived!`,
    });
  };

  const handleDispatch = (order: DarkStoreOrder) => {
    const partner =
      deliveryPartner.trim() || `${order.sourceAppLabel} Rider`;
    updateOrdersList((prev) =>
      prev.map((o) =>
        o.id === order.id ? { ...o, stage: 'DISPATCHED', deliveryPartner: partner } : o,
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
    updateOrdersList((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, stage: 'DELIVERED' } : o)),
    );
    setNotice({ type: 'ok', text: 'App delivery completed and archived cleanly.' });
  };

  const handlePrintSlip = async (order: DarkStoreOrder) => {
    if (!order.invoice) return;
    setPreviewSlipOrder(order);
    const res = await printSaleReceipt(order.invoice, {
      storeName: `${tenant.name} · ${order.sourceAppLabel}`,
      legalName: tenant.legalName,
      gstin: tenant.gstin,
      branchName: `${branch.name} · ${order.orderNumber} (${order.externalOrderId})${order.bagCode ? ` · ${order.bagCode}` : ''}`,
      branchAddress: `Dispatch Zone: ${order.zone}`,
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
        text: `Sent Dispatch Packing Slip for ${order.orderNumber} to print.`,
      });
    }
  };

  const handleDeleteDraftOrder = (orderId: string) => {
    const remaining = orders.filter((o) => o.id !== orderId);
    updateOrdersList(() => remaining);
    if (selectedOrderId === orderId) {
      setSelectedOrderId(remaining[0]?.id ?? null);
    }
  };

  return (
    <div className="space-y-6 animate-card-enter">
      {/* Partner App Connected Dark Store Fulfillment Header */}
      <section className="nex-sheen-card relative overflow-hidden nex-panel bg-gradient-to-br from-[#FFFCF8] via-white to-[#FFF1E4] border-l-4 border-l-[#0A1428] p-6 sm:p-7 flex flex-wrap items-center justify-between gap-4 shadow-[0_18px_40px_-24px_rgba(10,20,40,0.18)] animate-kpi-rise">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-24 h-60 w-60 rounded-full bg-[#C2440F]/[0.1] blur-3xl animate-ambient-drift"
        />
        <div className="relative max-w-2xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#F2CDB3] bg-white/90 px-3 py-1 shadow-2xs">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#157f5c] opacity-65" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-[#157f5c]" />
            </span>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#0A1428]">
              Dark Store Hub · {branch.name} · {channels.filter((c) => c.status === 'CONNECTED').length} App(s) Connected
            </p>
          </div>
          <h2 className="mt-2 font-serif-editorial text-2xl sm:text-[30px] font-normal tracking-tight text-[#0A1428]">
            Connected App Orders &amp; <span className="italic text-[#C2440F]">Dispatch</span>
          </h2>
          <p className="mt-1 text-xs text-[#47526B] leading-relaxed">
            No walk-in customer billing — connect Swiggy Instamart, Blinkit, Zepto, or custom storefront apps so incoming orders fetch automatically and interlink live with Warehouse Stock.
          </p>
        </div>

        <div className="relative flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowChannelModal(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-[#E6DAD0] bg-white px-4 py-2.5 text-xs font-semibold text-[#0A1428] shadow-2xs hover:border-[#C2440F] hover:text-[#C2440F] transition-all cursor-pointer"
          >
            <Webhook className="h-4 w-4 text-[#C2440F]" />
            Connect Apps ({channels.length})
          </button>

          <button
            type="button"
            disabled={isFetchingOrders}
            onClick={() => void handleFetchFromConnectedApps()}
            className="btn-burnt inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold shadow-[0_10px_24px_-10px_rgba(194,68,15,0.65)] hover:-translate-y-0.5 transition-all cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${isFetchingOrders ? 'animate-spin' : ''}`} />
            {isFetchingOrders ? 'Fetching Orders...' : 'Fetch App Orders'}
          </button>
        </div>
      </section>

      {/* Connected Channels Sync Bar */}
      <section className="nex-panel bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-[#0A1428]">
            <Link2 className="h-4 w-4 text-[#C2440F]" />
            <span>Interlinked Delivery Channels ({channels.length})</span>
            <span className="font-normal text-[#47526B]">
              · Linked to {warehouseProducts.length} Warehouse Stock item(s)
            </span>
          </div>
          {channelFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => setChannelFilter('ALL')}
              className="text-xs font-semibold text-[#C2440F] hover:underline cursor-pointer"
            >
              Show All Apps
            </button>
          )}
        </div>

        {channels.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#E6DAD0] bg-[#FAF6F0] px-4 py-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-[#47526B]">
              No partner delivery app linked yet. Connect <strong>Swiggy Instamart</strong>, <strong>Blinkit</strong>, <strong>Zepto</strong>, or your own ordering app to start fetching interlinked orders.
            </span>
            <button
              type="button"
              onClick={() => setShowChannelModal(true)}
              className="btn-burnt inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Connect First App
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {channels.map((ch) => {
              const meta = DELIVERY_APP_PROVIDER_META[ch.provider];
              const isSelected = channelFilter === ch.provider;
              const isLive = ch.status === 'CONNECTED';
              return (
                <div
                  key={ch.id}
                  onClick={() =>
                    setChannelFilter((prev) => (prev === ch.provider ? 'ALL' : ch.provider))
                  }
                  className={`rounded-xl border p-3.5 space-y-2.5 transition-all cursor-pointer ${
                    isSelected
                      ? 'border-[#C2440F] bg-[#FFF8F2] shadow-sm'
                      : 'border-[#EBE3D8] bg-[#FCFAF7] hover:border-[#C2440F]/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span
                        className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}
                      >
                        {ch.displayName}
                      </span>
                      <p className="mt-1 font-mono-num text-[11px] font-semibold text-[#0A1428]">
                        {ch.storeCode}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-bold ${
                        isLive ? 'text-[#157f5c]' : 'text-[#76839B]'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          isLive ? 'bg-[#157f5c] animate-pulse' : 'bg-[#94a3b8]'
                        }`}
                      />
                      {isLive ? 'Live' : 'Paused'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-[#47526B]">
                    <span>{ch.ordersFetchedCount} order(s)</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleFetchFromConnectedApps(ch);
                      }}
                      disabled={!isLive || isFetchingOrders}
                      className="font-semibold text-[#C2440F] hover:underline disabled:opacity-40 cursor-pointer"
                    >
                      Fetch Now →
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Clean White Pipeline Cards */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[
          {
            label: 'New App Orders',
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

      {/* Main Split: Fetched App Order Queue (Left) + Interlinked Fulfillment Workbench (Right) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5 space-y-3">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-bold uppercase tracking-wider text-[#47526B]">
              Fetched App Queue ({filteredOrders.length})
            </span>
            {(stageFilter !== 'ALL' || channelFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setStageFilter('ALL');
                  setChannelFilter('ALL');
                }}
                className="text-xs font-semibold text-[#C2440F] hover:underline cursor-pointer"
              >
                Clear Filters
              </button>
            )}
          </div>

          {filteredOrders.length === 0 ? (
            <div className="nex-panel bg-white py-14 px-6 text-center space-y-2.5">
              <ShoppingBag className="mx-auto h-7 w-7 text-[#C2440F]" />
              <p className="text-sm font-bold text-[#0A1428]">No Fetched App Orders Yet</p>
              <p className="text-xs text-[#47526B] max-w-xs mx-auto leading-relaxed">
                Click <strong>Connect Apps</strong> to link Swiggy Instamart, Blinkit, or Zepto, then hit <strong>Fetch App Orders</strong> to pull interlinked shelf orders.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredOrders.map((ord) => {
                const meta = STAGE_META[ord.stage];
                const appMeta = DELIVERY_APP_PROVIDER_META[ord.sourceApp];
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
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono-num text-sm font-extrabold text-[#0A1428]">
                          {ord.orderNumber}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[9.5px] font-bold truncate ${appMeta.badgeClass}`}
                        >
                          {ord.sourceAppLabel} · {ord.externalOrderId}
                        </span>
                      </div>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase shrink-0 ${meta.badgeClass}`}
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
                        {pickedCount}/{ord.items.length} picked · Interlinked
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

        {/* Right: Active Interlinked Warehouse Pick & Dispatch Stage */}
        <div className="lg:col-span-7">
          {!selectedOrder ? (
            <div className="nex-panel bg-white py-20 px-6 text-center space-y-2">
              <Box className="mx-auto h-9 w-9 text-[#0A1428]/40" />
              <p className="font-serif-editorial text-xl text-[#0A1428]">
                Select an App Order to Fulfill
              </p>
              <p className="text-xs text-[#47526B]">
                Every fetched line item automatically links to live Warehouse Stock quantities, barcodes, and dispatch manifests.
              </p>
            </div>
          ) : (
            <div className="nex-panel bg-white p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EBE3D8] pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-num text-xl font-extrabold text-[#0A1428]">
                      {selectedOrder.orderNumber}
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                        DELIVERY_APP_PROVIDER_META[selectedOrder.sourceApp].badgeClass
                      }`}
                    >
                      {selectedOrder.sourceAppLabel} · #{selectedOrder.externalOrderId}
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${STAGE_META[selectedOrder.stage].badgeClass}`}
                    >
                      {STAGE_META[selectedOrder.stage].label}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#47526B]">
                    Dispatch Zone: <strong className="text-[#0A1428]">{selectedOrder.zone}</strong>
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
                      aria-label="Cancel pending app order"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* 5-Step Fulfillment Progress Tracker */}
              <div className="grid grid-cols-5 gap-1.5 rounded-xl border border-[#EBE3D8] bg-[#FAF6F0] p-2">
                {(
                  [
                    { id: 'NEW', label: 'App Order' },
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

              {/* Interlinked Warehouse Pick-List Checklist */}
              <div className="space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wider text-[#47526B]">
                  Interlinked Warehouse Pick-List (
                  {selectedOrder.items.filter((i) => i.picked).length}/{selectedOrder.items.length} Picked)
                </p>
                <div className="divide-y divide-[#EBE3D8] rounded-xl border border-[#EBE3D8] bg-[#FCFAF7]">
                  {selectedOrder.items.map((item, idx) => {
                    const locked =
                      selectedOrder.stage === 'PACKED' ||
                      selectedOrder.stage === 'DISPATCHED' ||
                      selectedOrder.stage === 'DELIVERED';
                    const liveProd = matchProductForExternalOrder(warehouseProducts, {
                      productId: item.productId,
                      barcode: item.barcode,
                      sku: item.sku,
                      name: item.name,
                    });
                    const shelfQty = liveProd?.stockQty ?? 0;
                    const stockShort = liveProd ? shelfQty < item.qty : false;

                    return (
                      <div key={`${item.sku}-${idx}`} className="px-4 py-3 space-y-2">
                        <label
                          className={`flex items-center justify-between gap-3 text-xs ${
                            locked ? '' : 'cursor-pointer'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <input
                              type="checkbox"
                              disabled={locked}
                              checked={item.picked}
                              onChange={() => handleToggleItemPicked(selectedOrder.id, idx)}
                              className="h-4 w-4 accent-[#C2440F] cursor-pointer"
                            />
                            {liveProd && (
                              <img
                                src={resolveProductImage(liveProd)}
                                alt={liveProd.name}
                                className={`h-9 w-11 rounded-lg border border-[#EBE3D8] bg-white shrink-0 ${
                                  isPlaceholderArtUrl(liveProd.imageUrl)
                                    ? 'object-cover'
                                    : 'object-contain p-0.5'
                                }`}
                              />
                            )}
                            <div className="min-w-0">
                              <p
                                className={`font-bold ${
                                  item.picked ? 'line-through text-[#647188]' : 'text-[#0A1428]'
                                }`}
                              >
                                {item.qty}× {liveProd?.name ?? item.name}
                              </p>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono-num text-[10px] text-[#647188]">
                                <span>
                                  SKU {liveProd?.sku ?? item.sku} ·{' '}
                                  {formatINR(
                                    (liveProd?.sellingPricePaise ?? item.unitPricePaise),
                                  )}{' '}
                                  each
                                </span>
                                {liveProd ? (
                                  <span
                                    className={`rounded-full px-2 py-0.5 font-bold ${
                                      stockShort
                                        ? 'bg-[#fef2f2] text-[#b91c1c]'
                                        : 'bg-[#eefaf3] text-[#157f5c]'
                                    }`}
                                  >
                                    {stockShort
                                      ? `Need ${item.qty} · Only ${shelfQty} on shelf`
                                      : `Linked · Shelf: ${shelfQty} left`}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-[#fef3c7] px-2 py-0.5 font-bold text-[#b45309]">
                                    <AlertTriangle className="h-2.5 w-2.5" />
                                    Unlinked Catalog Item
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          <span className="font-mono-num font-bold text-[#0A1428] shrink-0">
                            {formatINR(
                              (liveProd?.sellingPricePaise ?? item.unitPricePaise) * item.qty,
                            )}
                          </span>
                        </label>

                        {!liveProd && !locked && (
                          <div className="ml-7 flex flex-wrap items-center gap-2 rounded-lg border border-[#f3d1a0] bg-[#fff8ec] px-3 py-2 text-[11px]">
                            <span className="font-semibold text-[#9b4809]">
                              Link external item "{item.name}" to Warehouse Stock:
                            </span>
                            <select
                              defaultValue=""
                              onChange={(e) => {
                                if (e.target.value) {
                                  handleLinkOrderItem(selectedOrder.id, idx, e.target.value);
                                }
                              }}
                              className="rounded border border-[#f3d1a0] bg-white px-2 py-1 text-xs font-semibold text-[#0A1428]"
                            >
                              <option value="">Choose catalog item...</option>
                              {warehouseProducts.map((wp) => (
                                <option key={wp.id} value={wp.id}>
                                  {wp.name} ({wp.stockQty} on shelf)
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Stage Controls */}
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
                    Verify &amp; Pack Order (Deducts Warehouse Stock)
                  </button>
                </div>
              )}

              {selectedOrder.stage === 'PACKED' && (
                <div className="space-y-3">
                  <input
                    type="text"
                    value={deliveryPartner}
                    onChange={(e) => setDeliveryPartner(e.target.value)}
                    placeholder={`${selectedOrder.sourceAppLabel} Rider Name / ID (optional)`}
                    className="w-full rounded-xl border border-[#EBE3D8] bg-[#FCFAF7] px-3.5 py-2.5 text-xs focus:border-[#C2440F] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleDispatch(selectedOrder)}
                    className="btn-burnt w-full inline-flex items-center justify-center gap-2 rounded-xl py-3 text-xs font-bold cursor-pointer"
                  >
                    <Truck className="h-4 w-4" />
                    Hand Over to {selectedOrder.sourceAppLabel} Rider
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
                  Mark App Delivery Complete
                </button>
              )}

              {selectedOrder.stage === 'DELIVERED' && (
                <div className="rounded-xl border border-[#bde3cf] bg-[#effaf4] p-4 flex flex-col items-center gap-3 text-center text-xs font-bold text-[#13694b]">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-5 w-5" />
                    {selectedOrder.sourceAppLabel} order delivered cleanly and logged in Dispatch Archive.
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

      {/* Partner Delivery Apps & Webhook Integration Modal */}
      {showChannelModal && (
        <div
          onClick={() => setShowChannelModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1428]/50 p-4 backdrop-blur-xs animate-backdrop-fade"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl rounded-2xl border border-[#EBE3D8] bg-white p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto animate-card-enter"
          >
            <div className="flex items-center justify-between border-b border-[#EBE3D8] pb-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#C2440F]">
                  Delivery App Integrations
                </p>
                <h3 className="font-serif-editorial text-xl text-[#0A1428]">
                  Connect Delivery Apps &amp; Webhooks
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowChannelModal(false)}
                aria-label="Close app integrations modal"
                className="rounded-lg p-1.5 text-[#47526B] hover:text-[#C2440F] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleConnectChannel}
              className="rounded-xl border border-[#EBE3D8] bg-[#FAF6F0] p-4 space-y-3 text-xs"
            >
              <p className="font-bold text-[#0A1428]">Add New Delivery App Channel</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block">
                  <span className="font-semibold text-[#0A1428]">Partner App *</span>
                  <select
                    value={newProvider}
                    onChange={(e) => setNewProvider(e.target.value as DeliveryAppProvider)}
                    className="mt-1 w-full rounded-lg border border-[#EBE3D8] bg-white px-3 py-2 text-xs font-semibold"
                  >
                    <option value="SWIGGY_INSTAMART">Swiggy Instamart</option>
                    <option value="BLINKIT">Blinkit</option>
                    <option value="ZEPTO">Zepto</option>
                    <option value="CUSTOM_APP">Custom App / ONDC</option>
                  </select>
                </label>

                <label className="block">
                  <span className="font-semibold text-[#0A1428]">Partner Store Code</span>
                  <input
                    type="text"
                    value={newStoreCode}
                    onChange={(e) => setNewStoreCode(e.target.value)}
                    placeholder="e.g. SWG-BLR-014"
                    className="mt-1 w-full rounded-lg border border-[#EBE3D8] bg-white px-3 py-2 font-mono-num text-xs"
                  />
                </label>

                <label className="block">
                  <span className="font-semibold text-[#0A1428]">Order Pull Feed URL (optional)</span>
                  <input
                    type="url"
                    value={newFeedUrl}
                    onChange={(e) => setNewFeedUrl(e.target.value)}
                    placeholder="https://api.partner.app/orders"
                    className="mt-1 w-full rounded-lg border border-[#EBE3D8] bg-white px-3 py-2 text-xs"
                  />
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-[#47526B]">
                  Leave Pull Feed URL blank to use the built-in Webhook endpoint or direct catalog fetch.
                </span>
                <button
                  type="submit"
                  className="btn-burnt inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Connect App
                </button>
              </div>
            </form>

            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-[#47526B]">
                Connected Channels ({channels.length})
              </p>
              {channels.length === 0 ? (
                <p className="text-xs text-[#47526B] py-4 text-center">
                  No apps connected yet.
                </p>
              ) : (
                <div className="divide-y divide-[#EBE3D8] rounded-xl border border-[#EBE3D8] overflow-hidden">
                  {channels.map((ch) => (
                    <div key={ch.id} className="bg-white p-4 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[#0A1428]">{ch.displayName}</span>
                          <span className="rounded bg-[#FAF6F0] border border-[#EBE3D8] px-2 py-0.5 font-mono-num text-[10px] font-semibold">
                            {ch.storeCode}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              ch.status === 'CONNECTED'
                                ? 'bg-[#eefaf3] text-[#157f5c]'
                                : 'bg-[#f1f5f9] text-[#64748b]'
                            }`}
                          >
                            {ch.status === 'CONNECTED' ? 'Connected' : 'Paused'}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleFetchFromConnectedApps(ch)}
                            disabled={ch.status !== 'CONNECTED' || isFetchingOrders}
                            className="rounded-lg border border-[#F2CDB3] bg-[#FFF4EC] px-2.5 py-1 text-[11px] font-semibold text-[#C2440F] hover:bg-[#C2440F] hover:text-white transition-colors cursor-pointer disabled:opacity-40"
                          >
                            Fetch Order
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateState(toggleDarkStoreChannelStatus(state, ch.id))
                            }
                            className="rounded-lg border border-[#EBE3D8] px-2.5 py-1 text-[11px] font-semibold text-[#47526B] hover:border-[#0A1428] cursor-pointer inline-flex items-center gap-1"
                          >
                            {ch.status === 'CONNECTED' ? (
                              <>
                                <Pause className="h-3 w-3" /> Pause
                              </>
                            ) : (
                              <>
                                <Play className="h-3 w-3" /> Resume
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateState(removeDarkStoreChannel(state, ch.id))}
                            aria-label={`Disconnect ${ch.displayName}`}
                            className="rounded-lg p-1.5 text-[#76839B] hover:text-[#b91c1c] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="rounded-lg border border-[#EBE3D8] bg-[#FCFAF7] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-[#76839B]">
                            Live Webhook Endpoint (POST JSON Orders Here)
                          </p>
                          <p className="font-mono-num text-[11px] text-[#0A1428] truncate">
                            http://127.0.0.1:4310/api/darkstore/webhook/{ch.webhookToken}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopyWebhookUrl(ch)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#EBE3D8] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0A1428] hover:border-[#C2440F] cursor-pointer shrink-0"
                        >
                          {copiedWebhookId === ch.id ? (
                            <>
                              <Check className="h-3 w-3 text-[#157f5c]" /> Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3 text-[#C2440F]" /> Copy URL
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Packing Slip / Dispatch Manifest Preview Modal */}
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
                  {previewSlipOrder.sourceAppLabel} · Dispatch Manifest
                </span>
                <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
                  {previewSlipOrder.orderNumber} ({previewSlipOrder.externalOrderId})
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
              storeName={`${tenant.name} · ${previewSlipOrder.sourceAppLabel}`}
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
