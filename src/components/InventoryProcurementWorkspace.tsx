import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Download,
  ImagePlus,
  Minus,
  PackageCheck,
  PackagePlus,
  Pencil,
  Plus,
  PlusCircle,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { pushDarkStoreTwoWaySync } from '../core/authClient';
import { formatINR } from '../core/money';
import { isPlaceholderArtUrl, resolveProductImage } from '../core/productArt';
import { printStockActivityPdfReport } from '../core/receiptPrinter';
import {
  useAutoUpgradeCatalogPhotos,
  useLiveProductPhotoPreview,
} from '../core/useProductPhoto';
import {
  addProduct,
  addSupplier,
  adjustProductStockAndPrice,
  createPurchaseOrder,
  deleteProduct,
  receivePurchaseOrder,
  toLocalDateKey,
} from '../core/retailStore';
import type { NexBillState, Product } from '../core/types';

interface InventoryProcurementWorkspaceProps {
  state: NexBillState;
  onUpdateState: (next: NexBillState) => void;
  onFlushState?: (next: NexBillState) => Promise<{ ok: boolean; error?: string }>;
  onApplyServerState?: (next: NexBillState) => void;
}

export const InventoryProcurementWorkspace: React.FC<InventoryProcurementWorkspaceProps> = ({
  state,
  onUpdateState,
  onFlushState,
  onApplyServerState,
}) => {
  const [subTab, setSubTab] = useState<'balances' | 'ledger' | 'procurement'>('balances');
  const [showAddProduct, setShowAddProduct] = useState(false);

  const [pName, setPName] = useState('');
  const [pBarcode, setPBarcode] = useState('');
  const [pCategory, setPCategory] = useState<Product['category']>('Fresh & Dairy');
  const [pSellRupees, setPSellRupees] = useState('');
  const [pStockQty, setPStockQty] = useState(25);
  const [pCustomPhoto, setPCustomPhoto] = useState<string | null>(null);
  const [pGst, setPGst] = useState<0 | 5 | 12 | 18>(5);
  const [pMrpRupees, setPMrpRupees] = useState('');
  const [showMoreOptions, setShowMoreOptions] = useState(false);

  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supLeadDays, setSupLeadDays] = useState(2);

  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [orderQty, setOrderQty] = useState(20);
  const [stockSearch, setStockSearch] = useState('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<'ALL' | Product['category']>('ALL');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [restockDraftById, setRestockDraftById] = useState<Record<string, string>>({});
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [editRestockDelta, setEditRestockDelta] = useState('0');
  const [editSellRupees, setEditSellRupees] = useState('');
  const [editMrpRupees, setEditMrpRupees] = useState('');
  const [editGstRate, setEditGstRate] = useState<0 | 5 | 12 | 18>(5);
  const [pdfPreview, setPdfPreview] = useState<{
    heading: string;
    entries: Array<{
      id: string;
      productName: string;
      reasonLabel: string;
      deltaQty: number;
      balanceAfter: number;
      timeText: string;
    }>;
  } | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const branchProducts = state.products.filter(
    (p) => p.tenantId === state.activeTenantId && p.branchId === state.activeBranchId,
  );
  const categoryOrder: Product['category'][] = [
    'Fresh & Dairy',
    'Staples & Grains',
    'Beverages',
    'Snacks & Bakery',
    'Personal Care',
    'Home Essentials',
  ];
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of branchProducts) {
      counts[p.category] = (counts[p.category] ?? 0) + 1;
    }
    return counts;
  }, [branchProducts]);

  const filteredBranchProducts = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return branchProducts.filter((p) => {
      if (selectedCategoryFilter !== 'ALL' && p.category !== selectedCategoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [branchProducts, selectedCategoryFilter, stockSearch]);

  const groupedByCategory = useMemo(() => {
    const groups: Array<{ category: Product['category']; items: Product[] }> = [];
    for (const cat of categoryOrder) {
      const items = filteredBranchProducts.filter((p) => p.category === cat);
      if (items.length > 0) groups.push({ category: cat, items });
    }
    return groups;
  }, [filteredBranchProducts]);

  const todayKey = toLocalDateKey(new Date());
  const tenant = state.tenants.find((t) => t.id === state.activeTenantId);
  const branch = state.branches.find((b) => b.id === state.activeBranchId);
  const isDarkStore = tenant?.operatingMode === 'DARK_STORE';
  const connectedApps = (state.darkStoreChannels ?? []).filter(
    (c) =>
      c.tenantId === state.activeTenantId &&
      c.branchId === state.activeBranchId &&
      c.status === 'CONNECTED',
  );

  const syncDarkStoreStockOutbound = async (nextState: NexBillState, eventName: string) => {
    if (!isDarkStore) {
      onUpdateState(nextState);
      return;
    }
    const hasCallback = connectedApps.some((c) => Boolean(c.callbackUrl));
    if (hasCallback && onFlushState) {
      await onFlushState(nextState);
      const syncRes = await pushDarkStoreTwoWaySync({
        branchId: state.activeBranchId,
        event: eventName,
      });
      if (syncRes.ok && syncRes.state && onApplyServerState) {
        onApplyServerState(syncRes.state);
      }
      return;
    }
    onUpdateState(nextState);
  };

  const tenantSuppliers = state.suppliers.filter((s) => s.tenantId === state.activeTenantId);
  const branchPOs = state.purchaseOrders.filter(
    (p) => p.tenantId === state.activeTenantId && p.branchId === state.activeBranchId,
  );
  const branchLedger = state.stockLedger.filter(
    (l) => l.tenantId === state.activeTenantId && l.branchId === state.activeBranchId,
  );

  const {
    previewImage: livePreviewImage,
    isRealPhoto: isPreviewRealPhoto,
    isSearching: isSearchingPhoto,
    suggestedName: barcodeSuggestedName,
    nextPhotoVariant,
  } = useLiveProductPhotoPreview(pName, pCategory, pBarcode, pCustomPhoto);

  useAutoUpgradeCatalogPhotos(branchProducts, state, onUpdateState);

  useEffect(() => {
    if (!pName.trim() && barcodeSuggestedName) {
      setPName(barcodeSuggestedName);
    }
  }, [barcodeSuggestedName, pName]);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setPCustomPhoto(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleAddProduct = (e: React.FormEvent) => {
    e.preventDefault();
    const barcodeValue = pBarcode.trim() || `${Math.floor(89010000 + Math.random() * 8999999)}`;
    const sellPaise = Math.round(Number(pSellRupees) * 100);
    const mrpPaise = Math.round(Number(pMrpRupees || pSellRupees) * 100);
    const res = addProduct(state, {
      name: pName,
      barcode: barcodeValue,
      category: pCategory,
      gstRatePct: pGst,
      mrpPaise,
      sellingPricePaise: sellPaise,
      stockQty: pStockQty,
      imageUrl: livePreviewImage,
    });
    if (!res.ok) {
      setNotice({ type: 'err', text: res.error ?? 'Could not add product.' });
      return;
    }
    void syncDarkStoreStockOutbound(res.state, 'CATALOG_ITEM_ADDED');
    setNotice({
      type: 'ok',
      text: `Added "${res.product?.name}" to your shelf.`,
    });
    setPName('');
    setPBarcode('');
    setPSellRupees('');
    setPMrpRupees('');
    setPStockQty(25);
    setPCustomPhoto(null);
    setShowAddProduct(false);
  };

  const handleQuickAdjust = (productId: string, delta: number) => {
    const res = adjustProductStockAndPrice(state, {
      productId,
      stockDelta: delta,
      reason: 'MANUAL-ADJUST',
    });
    if (res.ok) {
      void syncDarkStoreStockOutbound(res.state, 'STOCK_QUANTITY_ADJUSTED');
    } else if (res.error) {
      setNotice({ type: 'err', text: res.error });
    }
  };

  const handleCustomRestock = (product: Product) => {
    const raw = restockDraftById[product.id] ?? '10';
    const qty = Math.trunc(Number(raw));
    if (!Number.isFinite(qty) || qty <= 0) {
      setNotice({ type: 'err', text: `Enter a valid restock quantity for "${product.name}".` });
      return;
    }
    const res = adjustProductStockAndPrice(state, {
      productId: product.id,
      stockDelta: qty,
      reason: 'RESTOCK_CHOSEN_QTY',
    });
    if (!res.ok) {
      setNotice({ type: 'err', text: res.error ?? 'Could not restock item.' });
      return;
    }
    void syncDarkStoreStockOutbound(res.state, 'STOCK_RESTOCKED');
    setNotice({
      type: 'ok',
      text: `Added +${qty} unit(s) to "${product.name}" (New stock: ${product.stockQty + qty}).`,
    });
  };

  const openEditRow = (product: Product) => {
    if (editingProductId === product.id) {
      setEditingProductId(null);
      return;
    }
    setEditingProductId(product.id);
    setEditRestockDelta(restockDraftById[product.id] ?? '0');
    setEditSellRupees((product.sellingPricePaise / 100).toFixed(2));
    setEditMrpRupees((product.mrpPaise / 100).toFixed(2));
    setEditGstRate(product.gstRatePct);
  };

  const handleSaveProductEdit = (product: Product) => {
    const parsedDelta = Math.trunc(Number(editRestockDelta || '0'));
    const parsedSellPaise = Math.round(Number(editSellRupees) * 100);
    const parsedMrpPaise = Math.round(Number(editMrpRupees) * 100);
    if (!Number.isFinite(parsedSellPaise) || parsedSellPaise <= 0) {
      setNotice({ type: 'err', text: 'Enter a valid Selling Price above ₹0.' });
      return;
    }
    const res = adjustProductStockAndPrice(state, {
      productId: product.id,
      stockDelta: Number.isFinite(parsedDelta) ? parsedDelta : 0,
      newSellingPricePaise: parsedSellPaise,
      newMrpPaise:
        Number.isFinite(parsedMrpPaise) && parsedMrpPaise > 0
          ? Math.max(parsedSellPaise, parsedMrpPaise)
          : Math.max(product.mrpPaise, parsedSellPaise),
      newGstRatePct: editGstRate,
      reason: 'RESTOCK_AND_PRICE_EDIT',
    });
    if (!res.ok) {
      setNotice({ type: 'err', text: res.error ?? 'Could not update product.' });
      return;
    }
    void syncDarkStoreStockOutbound(res.state, 'CATALOG_PRICE_OR_STOCK_EDITED');
    setEditingProductId(null);
    setNotice({
      type: 'ok',
      text: `Updated "${product.name}" — Price ${formatINR(parsedSellPaise)}, GST ${editGstRate}%${
        parsedDelta !== 0 ? `, Stock ${parsedDelta > 0 ? `+${parsedDelta}` : parsedDelta}` : ''
      }.`,
    });
  };

  const handleDeleteProduct = (productId: string, productName: string) => {
    const res = deleteProduct(state, productId, 'Deleted from Products & Stock');
    setConfirmDeleteId(null);
    if (!res.ok) {
      setNotice({ type: 'err', text: res.error ?? 'Could not delete item.' });
      return;
    }
    void syncDarkStoreStockOutbound(res.state, 'CATALOG_ITEM_DELETED');
    setNotice({
      type: 'ok',
      text: `Deleted "${productName}". This deletion has been permanently recorded in the Malpractices & Deletions audit log.`,
    });
  };

  const handleExportInventoryCsv = () => {
    if (!branchProducts.length) return;
    const headers = ['Barcode', 'Name', 'Category', 'Price', 'StockQty'];
    const rows = branchProducts.map((p) => [
      p.barcode,
      `"${p.name.replace(/"/g, '""')}"`,
      p.category,
      (p.sellingPricePaise / 100).toFixed(2),
      p.stockQty,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `nexbill-products-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    setNotice({ type: 'ok', text: `Exported ${branchProducts.length} product(s).` });
  };

  const handleAddSupplier = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addSupplier(state, {
      name: supName,
      gstin: '',
      contactPhone: supPhone,
      leadTimeDays: supLeadDays,
    });
    if (!res.ok) {
      setNotice({ type: 'err', text: res.error ?? 'Could not add supplier.' });
      return;
    }
    onUpdateState(res.state);
    setSelectedSupplierId(res.supplier?.id ?? '');
    setSupName('');
    setSupPhone('');
    setNotice({ type: 'ok', text: `Added supplier "${res.supplier?.name}".` });
  };

  const handleReceivePO = (poId: string) => {
    const res = receivePurchaseOrder(state, poId);
    if (res.ok) {
      void syncDarkStoreStockOutbound(res.state, 'PO_RECEIVED_RESTOCK');
      setNotice({ type: 'ok', text: 'Stock received and added to store shelf.' });
    }
  };

  const handleCreatePO = (e: React.FormEvent) => {
    e.preventDefault();
    const supplierId = tenantSuppliers.some((s) => s.id === selectedSupplierId)
      ? selectedSupplierId
      : tenantSuppliers[0]?.id;
    const productId = branchProducts.some((p) => p.id === selectedProductId)
      ? selectedProductId
      : branchProducts[0]?.id;
    if (!supplierId || !productId) {
      setNotice({ type: 'err', text: 'Add at least one supplier and one item first.' });
      return;
    }
    const res = createPurchaseOrder(state, supplierId, productId, orderQty);
    if (res.ok) {
      onUpdateState(res.state);
      setNotice({ type: 'ok', text: 'Restock order placed with supplier.' });
    }
  };

  const renderProductEditBox = (p: Product) => (
    <div className="rounded-xl border border-[#F2CDB3] bg-white p-3.5 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#C2440F]">
            Edit Stock Quantity &amp; Pricing
          </span>
          <h4 className="text-sm font-bold text-[#0A1428]">
            {p.name} · Current Stock: {p.stockQty} {p.unit}
          </h4>
        </div>
        <button
          type="button"
          onClick={() => setEditingProductId(null)}
          className="rounded-lg border border-[#EBE3D8] p-1 text-[#47526B] hover:text-[#0A1428] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
        <div>
          <label className="block font-semibold text-[#0A1428]">
            Restock / Change Qty
            <input
              type="number"
              value={editRestockDelta}
              onChange={(e) => setEditRestockDelta(e.target.value)}
              placeholder="e.g. 25 or -5"
              className="mt-1 w-full rounded-lg border border-[#EBE3D8] bg-white px-2.5 py-1.5 font-mono-num text-xs font-bold text-[#0A1428]"
            />
          </label>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {[5, 10, 25, 50, 100].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setEditRestockDelta(String(preset))}
                className={`rounded border px-2 py-0.5 font-mono-num text-[10px] font-bold cursor-pointer ${
                  editRestockDelta === String(preset)
                    ? 'border-[#C2440F] bg-[#C2440F] text-white'
                    : 'border-[#EBE3D8] bg-[#FAF6F0] text-[#0A1428] hover:border-[#C2440F]'
                }`}
              >
                +{preset}
              </button>
            ))}
          </div>
        </div>

        <label className="block font-semibold text-[#0A1428]">
          Selling Price (₹)
          <input
            type="number"
            min={0.5}
            step="0.01"
            value={editSellRupees}
            onChange={(e) => setEditSellRupees(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[#EBE3D8] bg-white px-2.5 py-1.5 font-mono-num text-xs font-bold text-[#0A1428]"
          />
        </label>

        <label className="block font-semibold text-[#0A1428]">
          MRP (₹)
          <input
            type="number"
            min={0.5}
            step="0.01"
            value={editMrpRupees}
            onChange={(e) => setEditMrpRupees(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[#EBE3D8] bg-white px-2.5 py-1.5 font-mono-num text-xs font-bold text-[#0A1428]"
          />
        </label>

        <div>
          <span className="block font-semibold text-[#0A1428]">GST Slab (%)</span>
          <div className="mt-1 flex gap-1.5">
            {([0, 5, 12, 18] as const).map((slab) => (
              <button
                key={slab}
                type="button"
                onClick={() => setEditGstRate(slab)}
                className={`flex-1 rounded-lg border py-1.5 font-mono-num text-[11px] font-bold cursor-pointer ${
                  editGstRate === slab
                    ? 'border-[#C2440F] bg-[#C2440F] text-white'
                    : 'border-[#EBE3D8] bg-[#FAF6F0] text-[#0A1428]'
                }`}
              >
                {slab}%
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#EBE3D8]">
        <span className="font-mono-num text-[11px] text-[#47526B]">
          Resulting Stock:{' '}
          <strong className="text-[#0A1428]">
            {Math.max(0, p.stockQty + Math.trunc(Number(editRestockDelta || '0')))}
          </strong>{' '}
          · Price:{' '}
          <strong className="text-[#C2440F]">₹{(Number(editSellRupees) || 0).toFixed(2)}</strong>
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setEditingProductId(null)}
            className="rounded-lg border border-[#EBE3D8] bg-white px-3 py-1.5 text-xs font-semibold text-[#47526B] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => handleSaveProductEdit(p)}
            className="btn-burnt rounded-lg px-4 py-1.5 text-xs font-semibold cursor-pointer"
          >
            Save Stock &amp; Price
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="nex-sheen-card relative overflow-hidden nex-panel bg-gradient-to-br from-[#FFFCF8] via-white to-[#FFF1E4] border-l-4 border-l-[#C2440F] p-5 sm:p-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between shadow-[0_18px_40px_-24px_rgba(10,20,40,0.18)] animate-kpi-rise">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-[#C2440F]/[0.09] blur-3xl animate-ambient-drift"
        />
        <div className="relative">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#F2CDB3] bg-white/90 px-3 py-0.5 shadow-2xs">
            <span className="h-1.5 w-1.5 rounded-full bg-[#157f5c] animate-pulse" />
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#C2440F]">
              {isDarkStore
                ? `Warehouse Bins · ${connectedApps.length} App(s) Synced`
                : 'Catalog & Branch Shelf'}
            </p>
          </div>
          <h2 className="mt-1.5 font-serif-editorial text-2xl sm:text-[28px] font-normal tracking-tight text-[#0A1428]">
            {isDarkStore ? (
              <>
                Warehouse Stock &amp; <span className="italic text-[#C2440F]">App Catalog Link</span>
              </>
            ) : (
              <>
                Products &amp; <span className="italic text-[#C2440F]">Stock</span>
              </>
            )}
          </h2>
          <p className="text-xs text-[#47526B] mt-0.5">
            {isDarkStore
              ? 'All items here stay interlinked by SKU and barcode with every connected external interface in 2-way real time — stock updates sync automatically.'
              : 'Add items with auto-fetched real product visuals, scan barcodes, and update shelf quantities.'}
          </p>
        </div>

        <div className="relative flex flex-wrap items-center gap-2">
          {branchProducts.length > 0 && (
            <button
              type="button"
              onClick={handleExportInventoryCsv}
              className="nex-press inline-flex items-center gap-1.5 rounded-xl border border-[#EBE3D8] bg-white px-3.5 py-2 text-xs font-semibold text-[#0A1428] shadow-2xs hover:border-[#C2440F] hover:text-[#C2440F] transition-all cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-[#C2440F]" />
              Export
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setSubTab('balances');
              setShowAddProduct((v) => !v);
            }}
            className="btn-burnt nex-press inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold shadow-sm cursor-pointer"
          >
            <PackagePlus className="h-3.5 w-3.5" />
            Add Product
          </button>

          <div className="flex flex-wrap gap-0.5 rounded-xl border border-[#EBE3D8] bg-[#FAF6F0] p-1 shadow-2xs">
            {[
              { id: 'balances' as const, label: `Items (${branchProducts.length})` },
              { id: 'ledger' as const, label: `Activity (${branchLedger.length})` },
              { id: 'procurement' as const, label: `Suppliers (${tenantSuppliers.length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`nex-press rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                  subTab === t.id
                    ? 'bg-gradient-to-r from-[#C2440F] to-[#D9531B] text-white shadow-xs'
                    : 'text-[#47526B] hover:text-[#0A1428]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-semibold animate-card-enter ${
            notice.type === 'ok'
              ? 'border-[#bde3cf] bg-[#effaf4] text-[#13694b]'
              : 'border-[#f4c0c0] bg-[#fef3f3] text-[#b91c1c]'
          }`}
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4" />
            {notice.text}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {showAddProduct && (
        <form
          onSubmit={handleAddProduct}
          className="nex-panel bg-[#faf7f2] p-6 space-y-4 animate-card-enter"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#bf430a]" />
              <h3 className="font-display text-base font-bold text-[#071226]">
                Add Store Item
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowAddProduct(false)}
              className="rounded-lg p-1.5 text-[#5d6b83] hover:bg-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-12 items-center">
            {/* Live Real Product Photo Preview */}
            <div className="md:col-span-4 rounded-xl border border-[#e4dcd3] bg-white p-3.5 space-y-2.5">
              <div className="relative h-32 w-full overflow-hidden rounded-lg border border-[#EFE6DC] bg-white">
                <img
                  src={livePreviewImage}
                  alt={pName || 'Product preview'}
                  className={`h-full w-full transition-transform duration-300 hover:scale-[1.03] ${
                    isPreviewRealPhoto ? 'object-contain p-2 bg-white' : 'object-cover'
                  }`}
                />
                {isSearchingPhoto && (
                  <span className="absolute bottom-2 right-2 rounded-full bg-white/95 border border-[#EBE3D8] px-2.5 py-0.5 text-[10px] font-semibold text-[#C2440F] shadow-2xs">
                    Finding photo...
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between gap-1.5 text-[11px]">
                <span className="font-medium text-[#5d6b83] truncate">
                  {pName.trim() || 'Live Preview'}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {pName.trim().length >= 2 && !pCustomPhoto && (
                    <button
                      type="button"
                      onClick={nextPhotoVariant}
                      className="inline-flex items-center gap-1 rounded-md border border-[#dfd5ca] bg-[#faf7f2] px-2 py-1 font-semibold text-[#071226] hover:border-[#bf430a] cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3 text-[#bf430a]" />
                      Next
                    </button>
                  )}
                  <label className="inline-flex items-center gap-1 rounded-md border border-[#dfd5ca] bg-[#faf7f2] px-2.5 py-1 font-semibold text-[#071226] hover:border-[#bf430a] cursor-pointer">
                    <ImagePlus className="h-3 w-3 text-[#bf430a]" />
                    Upload
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className="md:col-span-8 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs">
                  <span className="font-semibold text-[#3f5273]">Item Name *</span>
                  <input
                    type="text"
                    required
                    value={pName}
                    onChange={(e) => setPName(e.target.value)}
                    placeholder="e.g. Amul Milk 1L, Basmati Rice..."
                    className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 text-xs text-[#071226] focus:border-[#bf430a] focus:outline-none"
                  />
                </label>
                <label className="block text-xs">
                  <span className="font-semibold text-[#3f5273]">Scan / Type Barcode</span>
                  <input
                    type="text"
                    value={pBarcode}
                    onChange={(e) => setPBarcode(e.target.value)}
                    placeholder="Leave blank to auto-assign"
                    className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs focus:border-[#bf430a] focus:outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block text-xs">
                  <span className="font-semibold text-[#3f5273]">Selling Price (₹) *</span>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="0.01"
                    value={pSellRupees}
                    onChange={(e) => setPSellRupees(e.target.value)}
                    placeholder="0.00"
                    className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs font-semibold focus:border-[#bf430a] focus:outline-none"
                  />
                </label>
                <label className="block text-xs">
                  <span className="font-semibold text-[#3f5273]">Stock Quantity *</span>
                  <input
                    type="number"
                    min={0}
                    value={pStockQty}
                    onChange={(e) => setPStockQty(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs font-semibold focus:border-[#bf430a] focus:outline-none"
                  />
                </label>
                <label className="block text-xs">
                  <span className="font-semibold text-[#3f5273]">Category</span>
                  <select
                    value={pCategory}
                    onChange={(e) => setPCategory(e.target.value as Product['category'])}
                    className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 text-xs font-semibold text-[#071226] focus:border-[#bf430a] focus:outline-none"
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
                <button
                  type="button"
                  onClick={() => setShowMoreOptions((v) => !v)}
                  className="text-xs font-semibold text-[#5c6c87] hover:text-[#bf430a] cursor-pointer"
                >
                  {showMoreOptions ? 'Hide tax options' : 'Optional tax & MRP'}
                </button>
                <button
                  type="submit"
                  className="btn-burnt rounded-lg px-5 py-2.5 text-xs font-semibold cursor-pointer"
                >
                  Save Product to Shelf
                </button>
              </div>

              {showMoreOptions && (
                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#e5ddd4] animate-card-enter">
                  <label className="block text-xs">
                    <span className="font-semibold text-[#3f5273]">Tax Slab</span>
                    <select
                      value={pGst}
                      onChange={(e) => setPGst(Number(e.target.value) as 0 | 5 | 12 | 18)}
                      className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs focus:border-[#bf430a] focus:outline-none"
                    >
                      <option value={0}>0% (Tax Free)</option>
                      <option value={5}>5%</option>
                      <option value={12}>12%</option>
                      <option value={18}>18%</option>
                    </select>
                  </label>
                  <label className="block text-xs">
                    <span className="font-semibold text-[#3f5273]">MRP (₹)</span>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={pMrpRupees}
                      onChange={(e) => setPMrpRupees(e.target.value)}
                      placeholder={pSellRupees || 'Optional'}
                      className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs focus:border-[#bf430a] focus:outline-none"
                    />
                  </label>
                </div>
              )}
            </div>
          </div>
        </form>
      )}

      {subTab === 'balances' && (
        <div className="nex-panel overflow-hidden">
          {branchProducts.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-3">
              <PackagePlus className="mx-auto h-9 w-9 text-[#bf430a]/60" />
              <h3 className="font-display text-base font-bold text-[#071226]">
                Your Shelf Catalogue Is Empty
              </h3>
              <p className="text-xs text-[#5d6b83] max-w-sm mx-auto">
                Click <strong>Add Product</strong> above (or scan an item in Billing Counter) to add items with generated artwork.
              </p>
            </div>
          ) : (
            <div>
              <div className="space-y-3 border-b border-[#eee7df] px-5 py-3.5 bg-[#faf7f2]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-[#3f5273]">
                    {filteredBranchProducts.length} of {branchProducts.length} items · Grouped by Category
                  </span>
                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7a869c]" />
                    <input
                      type="text"
                      value={stockSearch}
                      onChange={(e) => setStockSearch(e.target.value)}
                      placeholder="Search name or barcode..."
                      className="w-full rounded-lg border border-[#dfd5ca] bg-white py-1.5 pl-8 pr-3 text-xs text-[#071226] focus:border-[#bf430a] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Category Filter Pills (Swipeable on Phone, Wrapping on Tablet+) */}
                <div className="nex-no-scrollbar nex-scroll-touch flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => setSelectedCategoryFilter('ALL')}
                    className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                      selectedCategoryFilter === 'ALL'
                        ? 'border-[#C2440F] bg-[#C2440F] text-white shadow-2xs'
                        : 'border-[#dfd5ca] bg-white text-[#47526B] hover:border-[#C2440F]'
                    }`}
                  >
                    All Categories ({branchProducts.length})
                  </button>
                  {categoryOrder
                    .filter((cat) => (categoryCounts[cat] ?? 0) > 0)
                    .map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedCategoryFilter(cat)}
                        className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                          selectedCategoryFilter === cat
                            ? 'border-[#C2440F] bg-[#C2440F] text-white shadow-2xs'
                            : 'border-[#dfd5ca] bg-white text-[#47526B] hover:border-[#C2440F]'
                        }`}
                      >
                        {cat} ({categoryCounts[cat]})
                      </button>
                    ))}
                </div>
              </div>
              {/* Mobile Friendly Grouped Product Cards */}
              <div className="md:hidden divide-y divide-[#eee7df]">
                {groupedByCategory.map((group) => (
                  <div key={`mob-grp-${group.category}`} className="bg-white">
                    <div className="flex items-center justify-between bg-[#FFF8F2] border-y border-[#F2CDB3]/60 px-4 py-2">
                      <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#C2440F]">
                        {group.category}
                      </span>
                      <span className="font-mono-num text-[11px] font-semibold text-[#47526B]">
                        {group.items.length} item(s)
                      </span>
                    </div>
                    <div className="divide-y divide-[#eee7df]">
                      {group.items.map((p) => {
                        const low = p.stockQty <= p.reorderLevel;
                        return (
                          <div key={`mob-${p.id}`} className="p-4 space-y-3">
                            <div className="flex items-start justify-between gap-2.5">
                              <div className="flex items-center gap-3 min-w-0">
                                <img
                                  src={resolveProductImage(p)}
                                  alt={p.name}
                                  className={`h-11 w-12 rounded-lg border border-[#eee7df] shrink-0 ${
                                    isPlaceholderArtUrl(p.imageUrl)
                                      ? 'object-cover'
                                      : 'object-contain bg-white p-0.5'
                                  }`}
                                />
                                <div className="min-w-0">
                                  <div className="font-bold text-xs text-[#071226] truncate">
                                    {p.name}
                                  </div>
                                  <div className="font-mono-num text-[10.5px] text-[#4E5968]">
                                    {p.barcode}
                                  </div>
                                  {isDarkStore && connectedApps.length > 0 && (
                                    <div className="mt-1 flex flex-wrap gap-1">
                                      {p.stockQty <= 0 ? (
                                        <span className="rounded bg-[#fef2f2] border border-[#f5c2c2] px-1.5 py-0.5 text-[9.5px] font-bold text-[#b91c1c]">
                                          Auto-Paused on {connectedApps.length} Interface(s)
                                        </span>
                                      ) : (
                                        connectedApps.slice(0, 2).map((app) => (
                                          <span
                                            key={app.id}
                                            className="rounded bg-[#FFF4EC] border border-[#F2CDB3] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#C2440F]"
                                          >
                                            Linked · {app.interfaceName}
                                          </span>
                                        ))
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>

                              <div className="text-right shrink-0">
                                <div className="font-mono-num text-xs font-bold text-[#071226]">
                                  {formatINR(p.sellingPricePaise)}
                                </div>
                                <div className="font-mono-num text-[10px] text-[#647188]">
                                  GST {p.gstRatePct}%
                                </div>
                                <span
                                  className={`mt-1 inline-block rounded px-2 py-0.5 text-[10px] font-bold ${
                                    low
                                      ? 'bg-[#fef3c7] text-[#b45309]'
                                      : 'bg-[#ecfdf5] text-[#157f5c]'
                                  }`}
                                >
                                  {low ? 'Low Stock' : 'In Stock'}
                                </span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <div className="inline-flex items-center gap-1 rounded-lg border border-[#dfd5ca] bg-[#faf7f2] px-2 py-1">
                                <button
                                  type="button"
                                  onClick={() => handleQuickAdjust(p.id, -1)}
                                  aria-label={`Decrease mobile stock for ${p.name}`}
                                  className="rounded p-1 hover:bg-white text-[#071226] cursor-pointer"
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </button>
                                <span className="font-mono-num text-sm font-extrabold text-[#071226] min-w-[2.6ch] text-center">
                                  {p.stockQty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleQuickAdjust(p.id, 1)}
                                  aria-label={`Increase mobile stock for ${p.name}`}
                                  className="rounded p-1 hover:bg-white text-[#bf430a] cursor-pointer"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              </div>

                              <div className="inline-flex items-center gap-1">
                                <input
                                  type="number"
                                  min={1}
                                  aria-label={`Mobile restock quantity for ${p.name}`}
                                  value={restockDraftById[p.id] ?? '10'}
                                  onChange={(e) =>
                                    setRestockDraftById((prev) => ({
                                      ...prev,
                                      [p.id]: e.target.value,
                                    }))
                                  }
                                  className="w-12 rounded-lg border border-[#dfd5ca] bg-white px-2 py-1.5 font-mono-num text-xs font-bold text-[#071226]"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleCustomRestock(p)}
                                  className="rounded-lg border border-[#F2CDB3] bg-[#FFF4EC] px-2.5 py-1.5 text-[11px] font-semibold text-[#C2440F] cursor-pointer"
                                >
                                  +Restock
                                </button>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditRow(p)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#EBE3D8] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#0A1428] cursor-pointer"
                                >
                                  <Pencil className="h-3 w-3" />
                                  Edit
                                </button>
                                {confirmDeleteId === p.id ? (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteProduct(p.id, p.name)}
                                    className="rounded-lg bg-[#b91c1c] px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                                  >
                                    Confirm
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(p.id)}
                                    aria-label={`Delete ${p.name}`}
                                    className="inline-flex items-center justify-center rounded-lg border border-[#f2c9c9] bg-white p-1.5 text-[#b91c1c] cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {editingProductId === p.id && renderProductEditBox(p)}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAF6F0] border-b border-[#EBE3D8] text-[11px] uppercase tracking-wider text-[#47526B]">
                    <tr>
                      <th className="px-5 py-3 font-semibold">Item</th>
                      <th className="px-5 py-3 font-semibold">Barcode</th>
                      <th className="px-5 py-3 font-semibold">Price</th>
                      <th className="px-5 py-3 font-semibold">Adjust Stock</th>
                      <th className="px-5 py-3 font-semibold">Status</th>
                      <th className="px-5 py-3 font-semibold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eee7df]">
                    {groupedByCategory.map((group) => (
                      <React.Fragment key={group.category}>
                        <tr className="bg-[#FFF8F2] border-y border-[#F2CDB3]/70">
                          <td colSpan={6} className="px-5 py-2">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#C2440F]">
                                {group.category}
                              </span>
                              <span className="font-mono-num text-[11px] font-semibold text-[#47526B]">
                                {group.items.length} item(s)
                              </span>
                            </div>
                          </td>
                        </tr>
                        {group.items.map((p) => {
                      const low = p.stockQty <= p.reorderLevel;
                      return (
                        <React.Fragment key={p.id}>
                          <tr className="hover:bg-[#faf7f2]/70 transition-colors align-middle">
                          <td className="px-4 py-3 align-middle">
                            <div className="flex items-center gap-3 min-w-[180px]">
                              <img
                                src={resolveProductImage(p)}
                                alt={p.name}
                                className={`h-10 w-12 rounded-lg border border-[#eee7df] shrink-0 ${
                                  isPlaceholderArtUrl(p.imageUrl)
                                    ? 'object-cover'
                                    : 'object-contain bg-white p-0.5'
                                }`}
                              />
                              <div className="min-w-0">
                                <div className="font-bold text-[#071226] truncate">{p.name}</div>
                                <div className="text-[11px] text-[#647188] whitespace-nowrap">{p.category}</div>
                                {isDarkStore && connectedApps.length > 0 && (
                                  <div className="mt-1 flex flex-wrap gap-1">
                                    {p.stockQty <= 0 ? (
                                      <span className="rounded bg-[#fef2f2] border border-[#f5c2c2] px-1.5 py-0.5 text-[9.5px] font-bold text-[#b91c1c]">
                                        Auto-Paused on {connectedApps.length} App(s)
                                      </span>
                                    ) : (
                                      connectedApps.slice(0, 3).map((app) => (
                                        <span
                                          key={app.id}
                                          className="rounded bg-[#FFF4EC] border border-[#F2CDB3] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#C2440F]"
                                        >
                                          Linked · {app.interfaceName}
                                        </span>
                                      ))
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 align-middle font-mono-num text-[#4E5968] whitespace-nowrap">{p.barcode}</td>
                          <td className="px-4 py-3 align-middle whitespace-nowrap">
                            <div className="font-mono-num font-bold text-[#071226]">
                              {formatINR(p.sellingPricePaise)}
                            </div>
                            <div className="font-mono-num text-[10px] text-[#647188] whitespace-nowrap">
                              MRP {formatINR(p.mrpPaise)} · GST {p.gstRatePct}%
                            </div>
                          </td>
                          <td className="px-4 py-3 align-middle whitespace-nowrap">
                            <div className="inline-flex flex-nowrap items-center gap-2">
                              <div className="inline-flex items-center gap-1 rounded-lg border border-[#dfd5ca] bg-[#faf7f2] px-1.5 py-1">
                                <button
                                  type="button"
                                  onClick={() => handleQuickAdjust(p.id, -1)}
                                  aria-label={`Decrease stock for ${p.name}`}
                                  className="rounded p-0.5 hover:bg-white text-[#071226] cursor-pointer"
                                >
                                  <Minus className="h-3 w-3" />
                                </button>
                                <span className="font-mono-num text-sm font-extrabold text-[#071226] min-w-[2.4ch] text-center">
                                  {p.stockQty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleQuickAdjust(p.id, 1)}
                                  aria-label={`Increase stock for ${p.name}`}
                                  className="rounded p-0.5 hover:bg-white text-[#bf430a] cursor-pointer"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              </div>

                              <div className="inline-flex flex-nowrap items-center gap-1">
                                <input
                                  type="number"
                                  min={1}
                                  aria-label={`Restock quantity for ${p.name}`}
                                  value={restockDraftById[p.id] ?? '10'}
                                  onChange={(e) =>
                                    setRestockDraftById((prev) => ({
                                      ...prev,
                                      [p.id]: e.target.value,
                                    }))
                                  }
                                  className="w-14 rounded-lg border border-[#dfd5ca] bg-white px-2 py-1 font-mono-num text-xs font-bold text-[#071226]"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleCustomRestock(p)}
                                  className="rounded-lg border border-[#F2CDB3] bg-[#FFF4EC] px-2.5 py-1 text-[11px] font-semibold text-[#C2440F] hover:bg-[#C2440F] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  + Restock
                                </button>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 align-middle whitespace-nowrap">
                            {low ? (
                              <span className="inline-flex items-center gap-1 rounded bg-[#fef3c7] px-2.5 py-0.5 text-[11px] font-bold text-[#b45309] whitespace-nowrap">
                                <AlertTriangle className="h-3 w-3" />
                                Low Stock
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded bg-[#ecfdf5] px-2.5 py-0.5 text-[11px] font-bold text-[#157f5c] whitespace-nowrap">
                                In Stock
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 align-middle text-right whitespace-nowrap">
                            {confirmDeleteId === p.id ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteProduct(p.id, p.name)}
                                  className="rounded-md bg-[#b91c1c] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#991b1b] cursor-pointer"
                                >
                                  Confirm Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded-md border border-[#EBE3D8] bg-white px-2 py-1 text-[11px] font-semibold text-[#47526B] cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditRow(p)}
                                  aria-label={`Edit ${p.name}`}
                                  className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                                    editingProductId === p.id
                                      ? 'border-[#C2440F] bg-[#FFF4EC] text-[#C2440F]'
                                      : 'border-[#EBE3D8] bg-white text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F]'
                                  }`}
                                >
                                  <Pencil className="h-3 w-3" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(p.id)}
                                  aria-label={`Delete ${p.name}`}
                                  className="inline-flex items-center gap-1 rounded-md border border-[#f2c9c9] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#b91c1c] hover:bg-[#fef2f2] transition-colors cursor-pointer"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Delete
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                        {editingProductId === p.id && (
                          <tr className="bg-[#FAF6F0]">
                            <td colSpan={6} className="px-5 py-4 border-t border-[#EBE3D8]">
                              {renderProductEditBox(p)}
                            </td>
                          </tr>
                        )}
                        </React.Fragment>
                      );
                    })}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'ledger' && (() => {
        const formatReason = (reason: string) =>
          reason === 'SALE_DEDUCTION'
            ? 'Sold'
            : reason === 'GOODS_RECEIPT'
              ? 'Added / Received'
              : reason === 'RETURN_RESTOCK'
                ? 'Returned'
                : 'Stock Adjusted';

        const todayEntries = branchLedger.filter(
          (e) => toLocalDateKey(new Date(e.createdAt)) === todayKey,
        );
        const pastEntries = branchLedger.filter(
          (e) => toLocalDateKey(new Date(e.createdAt)) !== todayKey,
        );
        const pastByDate = new Map<string, typeof branchLedger>();
        for (const e of pastEntries) {
          const dk = toLocalDateKey(new Date(e.createdAt));
          const list = pastByDate.get(dk) ?? [];
          list.push(e);
          pastByDate.set(dk, list);
        }
        const pastDateKeys = Array.from(pastByDate.keys()).sort((a, b) => b.localeCompare(a));

        const openPdfPreview = (heading: string, list: typeof branchLedger) => {
          setPdfPreview({
            heading,
            entries: list.map((e) => ({
              id: e.id,
              productName: e.productName,
              reasonLabel: formatReason(e.reason),
              deltaQty: e.deltaQty,
              balanceAfter: e.balanceAfter,
              timeText: new Date(e.createdAt).toLocaleString(),
            })),
          });
        };

        const handleExportPdf = (heading: string, list: typeof branchLedger) => {
          openPdfPreview(heading, list);
        };

        return (
          <div className="space-y-5">
            {/* Today's Live Activity Only (Zero Long Scroll) */}
            <div className="nex-panel overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eee7df] bg-[#faf7f2] px-5 py-3.5">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#C2440F]">
                    Today&apos;s Stock Activity
                  </span>
                  <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
                    Today ({todayKey}) · {todayEntries.length} movement(s)
                  </h3>
                </div>
                {todayEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleExportPdf(`Today (${todayKey})`, todayEntries)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#F2CDB3] bg-white px-3 py-1.5 text-xs font-semibold text-[#C2440F] hover:bg-[#C2440F] hover:text-white transition-colors cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Today&apos;s PDF
                  </button>
                )}
              </div>

              {todayEntries.length === 0 ? (
                <div className="py-12 px-6 text-center text-xs text-[#647188]">
                  No stock movements recorded today ({todayKey}) yet. Past dates are archived as PDF backups below.
                </div>
              ) : (
                <div className="nex-scroll-touch overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#f8f5f0] text-[11px] uppercase tracking-wider text-[#647188]">
                      <tr>
                        <th className="px-5 py-3 font-semibold">Item</th>
                        <th className="px-5 py-3 font-semibold">Activity</th>
                        <th className="px-5 py-3 font-semibold">Change</th>
                        <th className="px-5 py-3 font-semibold">Balance</th>
                        <th className="px-5 py-3 font-semibold">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eee7df]">
                      {todayEntries.map((entry) => (
                        <tr key={entry.id} className="hover:bg-[#faf7f2]/70">
                          <td className="px-5 py-3 font-bold text-[#071226]">{entry.productName}</td>
                          <td className="px-5 py-3">
                            <span className="rounded bg-[#f4ece4] px-2 py-0.5 text-[11px] font-bold text-[#7a2b0b]">
                              {formatReason(entry.reason)}
                            </span>
                          </td>
                          <td className="px-5 py-3 font-mono-num font-bold">
                            {entry.deltaQty > 0 ? (
                              <span className="inline-flex items-center gap-0.5 text-[#157f5c]">
                                <ArrowUpRight className="h-3.5 w-3.5" />+{entry.deltaQty}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-0.5 text-[#bf430a]">
                                <ArrowDownRight className="h-3.5 w-3.5" />
                                {entry.deltaQty}
                              </span>
                            )}
                          </td>
                          <td className="px-5 py-3 font-mono-num font-bold text-[#071226]">
                            {entry.balanceAfter}
                          </td>
                          <td className="px-5 py-3 text-[#647188]">
                            {new Date(entry.createdAt).toLocaleTimeString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Past Dates Archived as PDF Backups */}
            {pastDateKeys.length > 0 && (
              <div className="nex-panel bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EBE3D8] pb-3">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#47526B]">
                      Archived History
                    </span>
                    <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
                      Past Dates PDF Backup ({pastDateKeys.length} day{pastDateKeys.length === 1 ? '' : 's'})
                    </h3>
                    <p className="text-[11px] text-[#47526B]">
                      Older activity is kept out of the live table to prevent scrolling — download or print any date as PDF below.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleExportPdf(`All Past Dates (${pastDateKeys.length} days)`, pastEntries)}
                    className="btn-burnt inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    All Past Dates PDF
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {pastDateKeys.map((dk) => {
                    const dayList = pastByDate.get(dk) ?? [];
                    const soldCount = dayList.filter((d) => d.reason === 'SALE_DEDUCTION').length;
                    const addedCount = dayList.filter((d) => d.deltaQty > 0).length;
                    return (
                      <div
                        key={dk}
                        className="nex-sheen-card nex-interactive-card rounded-xl border border-[#EBE3D8] bg-gradient-to-br from-[#FAF6F0]/85 to-white p-4 flex items-center justify-between gap-3"
                      >
                        <div>
                          <p className="font-mono-num text-sm font-bold text-[#0A1428]">{dk}</p>
                          <p className="text-[11px] text-[#47526B]">
                            {dayList.length} records · {soldCount} sold · {addedCount} added
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleExportPdf(dk, dayList)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#F2CDB3] bg-white px-3 py-1.5 text-xs font-semibold text-[#C2440F] hover:bg-[#C2440F] hover:text-white transition-colors cursor-pointer shrink-0"
                        >
                          <Download className="h-3.5 w-3.5" />
                          PDF
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {subTab === 'procurement' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="nex-panel p-5 lg:col-span-7 space-y-4">
            <h3 className="font-display text-base font-bold text-[#071226]">
              Restock Orders ({branchPOs.length})
            </h3>
            {branchPOs.length === 0 ? (
              <p className="text-xs text-[#647188]">
                No restock orders yet. Add a supplier on the right to place an order.
              </p>
            ) : (
              <div className="divide-y divide-[#eee7df] rounded-lg border border-[#e4dcd3] bg-white">
                {branchPOs.map((po) => (
                  <div key={po.id} className="p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-sm text-[#071226]">{po.supplierName}</span>
                        <p className="text-xs text-[#5d6b83]">
                          {po.items.map((i) => `${i.orderedQty}× ${i.productName}`).join(', ')}
                        </p>
                      </div>
                      {po.status === 'ORDERED' ? (
                        <button
                          type="button"
                          onClick={() => handleReceivePO(po.id)}
                          className="btn-burnt inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer"
                        >
                          <PackageCheck className="h-3.5 w-3.5" />
                          Mark Received
                        </button>
                      ) : (
                        <span className="rounded bg-[#ecfdf5] px-2.5 py-1 text-[10px] font-bold text-[#157f5c]">
                          Received
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 space-y-5">
            <form onSubmit={handleAddSupplier} className="nex-panel p-5 space-y-3">
              <h3 className="font-display text-sm font-bold text-[#071226]">
                Add Supplier ({tenantSuppliers.length})
              </h3>
              <div className="grid grid-cols-1 gap-2.5 text-xs">
                <input
                  type="text"
                  required
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  placeholder="Supplier name *"
                  className="rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 text-xs focus:border-[#bf430a] focus:outline-none"
                />
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="tel"
                    value={supPhone}
                    onChange={(e) => setSupPhone(e.target.value)}
                    placeholder="Phone"
                    className="rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 text-xs focus:border-[#bf430a] focus:outline-none"
                  />
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={supLeadDays}
                    onChange={(e) => setSupLeadDays(Number(e.target.value))}
                    placeholder="Delivery days"
                    className="rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs focus:border-[#bf430a] focus:outline-none"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full rounded-lg border border-[#C2440F] bg-[#FFF4EC] py-2.5 text-xs font-semibold text-[#C2440F] hover:bg-[#C2440F] hover:text-white transition-colors cursor-pointer"
              >
                Save Supplier
              </button>
            </form>

            <form onSubmit={handleCreatePO} className="nex-panel bg-[#faf7f2] p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Truck className="h-4 w-4 text-[#bf430a]" />
                <h3 className="font-display text-base font-bold text-[#071226]">
                  Order Stock
                </h3>
              </div>
              <div className="space-y-3 text-xs">
                <select
                  value={
                    tenantSuppliers.some((s) => s.id === selectedSupplierId)
                      ? selectedSupplierId
                      : tenantSuppliers[0]?.id ?? ''
                  }
                  onChange={(e) => setSelectedSupplierId(e.target.value)}
                  className="w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2.5 text-xs font-semibold text-[#071226] focus:border-[#bf430a] focus:outline-none"
                >
                  {tenantSuppliers.length === 0 ? (
                    <option value="">Add supplier above first</option>
                  ) : (
                    tenantSuppliers.map((sup) => (
                      <option key={sup.id} value={sup.id}>
                        {sup.name}
                      </option>
                    ))
                  )}
                </select>
                <select
                  value={
                    branchProducts.some((p) => p.id === selectedProductId)
                      ? selectedProductId
                      : branchProducts[0]?.id ?? ''
                  }
                  onChange={(e) => setSelectedProductId(e.target.value)}
                  className="w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2.5 text-xs font-semibold text-[#071226] focus:border-[#bf430a] focus:outline-none"
                >
                  {branchProducts.length === 0 ? (
                    <option value="">Add a product first</option>
                  ) : (
                    branchProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.stockQty} left)
                      </option>
                    ))
                  )}
                </select>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={orderQty}
                  onChange={(e) => setOrderQty(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2.5 font-mono-num text-xs font-bold text-[#071226] focus:border-[#bf430a] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={tenantSuppliers.length === 0 || branchProducts.length === 0}
                className="btn-burnt w-full rounded-lg py-2.5 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <PlusCircle className="h-4 w-4" />
                Order Restock
              </button>
            </form>
          </div>
        </div>
      )}
      {/* Stock Activity PDF Backup Preview Modal (Shown on screen + Download PDF) */}
      {pdfPreview && (
        <div
          onClick={() => setPdfPreview(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1428]/45 p-4 backdrop-blur-xs animate-backdrop-fade"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="nex-scroll-touch w-full max-w-3xl max-h-[90dvh] overflow-y-auto rounded-2xl border border-[#EBE3D8] bg-[#FAF6F0] p-4 sm:p-6 shadow-2xl space-y-4 animate-card-enter"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#C2440F]">
                  Stock Activity PDF Backup
                </span>
                <h3 className="font-serif-editorial text-xl font-normal text-[#0A1428]">
                  {pdfPreview.heading} · {pdfPreview.entries.length} record(s)
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const res = await printStockActivityPdfReport({
                      storeName: tenant?.name ?? 'NexBill Store',
                      branchName: branch?.name ?? 'Main Branch',
                      dateHeading: pdfPreview.heading,
                      entries: pdfPreview.entries,
                    });
                    if (res.ok) {
                      setNotice({
                        type: 'ok',
                        text: res.filePath
                          ? `Saved PDF backup cleanly to ${res.filePath}`
                          : `Opened PDF save/print dialog for ${pdfPreview.heading}.`,
                      });
                    } else if (res.error && res.error !== 'Save cancelled') {
                      setNotice({ type: 'err', text: res.error });
                    }
                  }}
                  className="btn-burnt inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download / Save PDF
                </button>
                <button
                  type="button"
                  onClick={() => setPdfPreview(null)}
                  aria-label="Close PDF preview"
                  className="rounded-full border border-[#EBE3D8] bg-white p-1.5 text-[#47526B] hover:border-[#C2440F] hover:text-[#C2440F] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-[#e7dfd4] bg-white overflow-hidden shadow-sm">
              <div className="h-1.5 bg-gradient-to-r from-[#0A1428] via-[#C2440F] to-[#F29A63]" />
              <div className="p-5 space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[#EBE3D8] pb-3">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#C2440F]">
                      Verified Stock Ledger Backup
                    </p>
                    <h4 className="font-serif-editorial text-xl text-[#0A1428]">
                      {tenant?.name ?? 'NexBill Store'}
                    </h4>
                    <p className="text-xs text-[#47526B]">Branch: {branch?.name ?? 'Main Branch'}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] uppercase tracking-wider text-[#47526B]">Archive Period</p>
                    <p className="font-mono-num text-sm font-bold text-[#C2440F]">
                      {pdfPreview.heading}
                    </p>
                  </div>
                </div>

                <div className="nex-scroll-touch overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-y border-[#0A1428]/20 bg-[#FAF6F0] text-[10px] uppercase tracking-wider text-[#47526B]">
                      <tr>
                        <th className="px-3 py-2">#</th>
                        <th className="px-3 py-2">Item</th>
                        <th className="px-3 py-2">Activity</th>
                        <th className="px-3 py-2 text-right">Change</th>
                        <th className="px-3 py-2 text-right">Balance</th>
                        <th className="px-3 py-2 text-right">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EBE3D8]">
                      {pdfPreview.entries.map((row, idx) => (
                        <tr key={row.id}>
                          <td className="px-3 py-2 font-mono-num text-[#47526B]">{idx + 1}</td>
                          <td className="px-3 py-2 font-bold text-[#0A1428]">{row.productName}</td>
                          <td className="px-3 py-2 text-[#7a2b0b] font-semibold">{row.reasonLabel}</td>
                          <td
                            className={`px-3 py-2 text-right font-mono-num font-bold ${
                              row.deltaQty >= 0 ? 'text-[#157f5c]' : 'text-[#C2440F]'
                            }`}
                          >
                            {row.deltaQty >= 0 ? `+${row.deltaQty}` : row.deltaQty}
                          </td>
                          <td className="px-3 py-2 text-right font-mono-num font-bold text-[#0A1428]">
                            {row.balanceAfter}
                          </td>
                          <td className="px-3 py-2 text-right text-[#47526B]">{row.timeText}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
