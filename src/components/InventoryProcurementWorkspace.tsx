import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Download,
  Minus,
  PackageCheck,
  PackagePlus,
  Plus,
  PlusCircle,
  Search,
  Truck,
  X,
} from 'lucide-react';
import { formatINR } from '../core/money';
import {
  addProduct,
  addSupplier,
  adjustProductStockAndPrice,
  createPurchaseOrder,
  receivePurchaseOrder,
} from '../core/retailStore';
import type { NexBillState, Product } from '../core/types';

interface InventoryProcurementWorkspaceProps {
  state: NexBillState;
  onUpdateState: (next: NexBillState) => void;
}

export const InventoryProcurementWorkspace: React.FC<InventoryProcurementWorkspaceProps> = ({
  state,
  onUpdateState,
}) => {
  const [subTab, setSubTab] = useState<'balances' | 'ledger' | 'procurement'>('balances');
  const [showAddProduct, setShowAddProduct] = useState(false);

  const [pName, setPName] = useState('');
  const [pSku, setPSku] = useState('');
  const [pBarcode, setPBarcode] = useState('');
  const [pCategory, setPCategory] = useState<Product['category']>('Fresh & Dairy');
  const [pUnit, setPUnit] = useState('Pack');
  const [pHsn, setPHsn] = useState('');
  const [pGst, setPGst] = useState<0 | 5 | 12 | 18>(5);
  const [pMrpRupees, setPMrpRupees] = useState('');
  const [pSellRupees, setPSellRupees] = useState('');
  const [pCostRupees, setPCostRupees] = useState('');
  const [pStockQty, setPStockQty] = useState(25);
  const [pReorder, setPReorder] = useState(5);
  const [pBatch, setPBatch] = useState('');
  const [pExpiry, setPExpiry] = useState('2027-12-31');

  const [supName, setSupName] = useState('');
  const [supGstin, setSupGstin] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supLeadDays, setSupLeadDays] = useState(2);

  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [orderQty, setOrderQty] = useState(20);
  const [stockSearch, setStockSearch] = useState('');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const branchProducts = state.products.filter(
    (p) => p.tenantId === state.activeTenantId && p.branchId === state.activeBranchId,
  );
  const filteredBranchProducts = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    if (!q) return branchProducts;
    return branchProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.hsnCode.toLowerCase().includes(q),
    );
  }, [branchProducts, stockSearch]);
  const tenantSuppliers = state.suppliers.filter((s) => s.tenantId === state.activeTenantId);
  const branchPOs = state.purchaseOrders.filter(
    (p) => p.tenantId === state.activeTenantId && p.branchId === state.activeBranchId,
  );
  const branchLedger = state.stockLedger.filter(
    (l) => l.tenantId === state.activeTenantId && l.branchId === state.activeBranchId,
  );

  const handleAddProduct = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addProduct(state, {
      name: pName,
      sku: pSku,
      barcode: pBarcode,
      category: pCategory,
      unit: pUnit,
      hsnCode: pHsn,
      gstRatePct: pGst,
      mrpPaise: Math.round(Number(pMrpRupees) * 100),
      sellingPricePaise: Math.round(Number(pSellRupees || pMrpRupees) * 100),
      costPricePaise: Math.round(Number(pCostRupees || 0) * 100),
      stockQty: pStockQty,
      reorderLevel: pReorder,
      batchNo: pBatch,
      expiryDate: pExpiry,
      supplierId: tenantSuppliers[0]?.id,
    });
    if (!res.ok) {
      setNotice({ type: 'err', text: res.error ?? 'Could not add product.' });
      return;
    }
    onUpdateState(res.state);
    setNotice({ type: 'ok', text: `Added "${res.product?.name}" to branch stock.` });
    setPName('');
    setPSku('');
    setPBarcode('');
    setPMrpRupees('');
    setPSellRupees('');
    setPCostRupees('');
    setPBatch('');
    setShowAddProduct(false);
  };

  const handleQuickAdjust = (productId: string, delta: number) => {
    const res = adjustProductStockAndPrice(state, {
      productId,
      stockDelta: delta,
      reason: delta > 0 ? 'SHELF-ADD' : 'SHELF-DEDUCT',
    });
    if (!res.ok) {
      setNotice({ type: 'err', text: res.error ?? 'Could not update stock.' });
      return;
    }
    onUpdateState(res.state);
  };

  const handleExportInventoryCsv = () => {
    if (!branchProducts.length) {
      setNotice({ type: 'err', text: 'Add products first before exporting CSV.' });
      return;
    }
    const headers = ['SKU', 'Barcode', 'Name', 'Category', 'HSN', 'GST%', 'Selling_INR', 'Stock', 'Batch', 'Expiry'];
    const rows = branchProducts.map((p) => [
      p.sku,
      p.barcode,
      `"${p.name.replace(/"/g, '""')}"`,
      p.category,
      p.hsnCode,
      p.gstRatePct,
      (p.sellingPricePaise / 100).toFixed(2),
      p.stockQty,
      p.batchNo,
      p.expiryDate,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexbill-inventory-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAddSupplier = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addSupplier(state, {
      name: supName,
      gstin: supGstin,
      leadTimeDays: supLeadDays,
      contactPhone: supPhone,
    });
    if (!res.ok) {
      setNotice({ type: 'err', text: res.error ?? 'Could not add supplier.' });
      return;
    }
    onUpdateState(res.state);
    setSelectedSupplierId(res.supplier?.id ?? '');
    setSupName('');
    setSupGstin('');
    setSupPhone('');
    setNotice({ type: 'ok', text: `Added supplier "${res.supplier?.name}".` });
  };

  const handleReceivePO = (poId: string) => {
    const res = receivePurchaseOrder(state, poId);
    if (res.ok) {
      onUpdateState(res.state);
      setNotice({ type: 'ok', text: 'New stock received and added to shelf counts.' });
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
      setNotice({ type: 'err', text: 'Add at least one supplier and one product first.' });
      return;
    }
    const res = createPurchaseOrder(state, supplierId, productId, orderQty);
    if (res.ok) {
      onUpdateState(res.state);
      setNotice({ type: 'ok', text: 'Supplier purchase order created.' });
    }
  };

  return (
    <div className="space-y-5">
      <div className="nex-panel p-5 border-l-[3px] border-l-[#bf430a] flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#bf430a]">
            Inventory Control
          </span>
          <h2 className="mt-0.5 font-display text-lg font-semibold text-[#071226]">
            Products, Shelf Stock &amp; Suppliers
          </h2>
          <p className="text-xs text-[#5c6c87] mt-0.5">
            Manage store SKUs, batch expiries, live stock counts, and supplier orders.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportInventoryCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#dfd5ca] bg-white px-3.5 py-2 text-xs font-semibold text-[#071226] hover:border-[#bf430a] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-[#bf430a]" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={() => {
              setSubTab('balances');
              setShowAddProduct((v) => !v);
            }}
            className="btn-burnt inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer"
          >
            <PackagePlus className="h-3.5 w-3.5" />
            Add Product
          </button>

          <div className="flex flex-wrap gap-0.5 rounded-lg border border-[#e4dcd3] bg-[#f8f5f0] p-0.5">
            {[
              { id: 'balances' as const, label: `Stock (${branchProducts.length})` },
              { id: 'ledger' as const, label: `History (${branchLedger.length})` },
              { id: 'procurement' as const, label: `Suppliers & POs (${branchPOs.length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  subTab === t.id
                    ? 'bg-white text-[#bf430a] shadow-xs'
                    : 'text-[#5d6b83] hover:text-[#071226]'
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
          className={`flex items-center justify-between rounded-lg border px-4 py-2.5 text-xs font-semibold ${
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
            <h3 className="font-display text-base font-bold text-[#071226]">
              Add New Product to Branch Catalogue
            </h3>
            <button
              type="button"
              onClick={() => setShowAddProduct(false)}
              className="rounded-lg p-1.5 text-[#5d6b83] hover:bg-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block text-xs sm:col-span-2">
              <span className="font-semibold text-[#3f5273]">Product Name *</span>
              <input
                type="text"
                required
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                placeholder="Item title & pack size"
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 text-xs text-[#071226] focus:border-[#bf430a] focus:outline-none"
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

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="block text-xs">
              <span className="font-semibold text-[#3f5273]">SKU Code *</span>
              <input
                type="text"
                required
                value={pSku}
                onChange={(e) => setPSku(e.target.value)}
                placeholder="SKU code"
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs focus:border-[#bf430a] focus:outline-none"
              />
            </label>
            <label className="block text-xs">
              <span className="font-semibold text-[#3f5273]">Barcode (EAN) *</span>
              <input
                type="text"
                required
                value={pBarcode}
                onChange={(e) => setPBarcode(e.target.value)}
                placeholder="Scan or type barcode"
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs focus:border-[#bf430a] focus:outline-none"
              />
            </label>
            <label className="block text-xs">
              <span className="font-semibold text-[#3f5273]">Unit</span>
              <input
                type="text"
                value={pUnit}
                onChange={(e) => setPUnit(e.target.value)}
                placeholder="Pack / Bottle / Kg"
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 text-xs focus:border-[#bf430a] focus:outline-none"
              />
            </label>
            <label className="block text-xs">
              <span className="font-semibold text-[#3f5273]">HSN Code</span>
              <input
                type="text"
                value={pHsn}
                onChange={(e) => setPHsn(e.target.value)}
                placeholder="HSN"
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs focus:border-[#bf430a] focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
            <label className="block text-xs">
              <span className="font-semibold text-[#3f5273]">GST Slab</span>
              <select
                value={pGst}
                onChange={(e) => setPGst(Number(e.target.value) as 0 | 5 | 12 | 18)}
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs font-bold focus:border-[#bf430a] focus:outline-none"
              >
                <option value={0}>0%</option>
                <option value={5}>5%</option>
                <option value={12}>12%</option>
                <option value={18}>18%</option>
              </select>
            </label>
            <label className="block text-xs">
              <span className="font-semibold text-[#3f5273]">MRP (₹) *</span>
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                value={pMrpRupees}
                onChange={(e) => setPMrpRupees(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs focus:border-[#bf430a] focus:outline-none"
              />
            </label>
            <label className="block text-xs">
              <span className="font-semibold text-[#3f5273]">Selling (₹) *</span>
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                value={pSellRupees}
                onChange={(e) => setPSellRupees(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs focus:border-[#bf430a] focus:outline-none"
              />
            </label>
            <label className="block text-xs">
              <span className="font-semibold text-[#3f5273]">Cost (₹)</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={pCostRupees}
                onChange={(e) => setPCostRupees(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs focus:border-[#bf430a] focus:outline-none"
              />
            </label>
            <label className="block text-xs">
              <span className="font-semibold text-[#3f5273]">Opening Qty *</span>
              <input
                type="number"
                min={0}
                value={pStockQty}
                onChange={(e) => setPStockQty(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs focus:border-[#bf430a] focus:outline-none"
              />
            </label>
            <label className="block text-xs">
              <span className="font-semibold text-[#3f5273]">Reorder Alert</span>
              <input
                type="number"
                min={0}
                value={pReorder}
                onChange={(e) => setPReorder(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs focus:border-[#bf430a] focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-end">
            <label className="block text-xs">
              <span className="font-semibold text-[#3f5273]">Batch Code</span>
              <input
                type="text"
                value={pBatch}
                onChange={(e) => setPBatch(e.target.value)}
                placeholder="Batch identifier"
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs focus:border-[#bf430a] focus:outline-none"
              />
            </label>
            <label className="block text-xs">
              <span className="font-semibold text-[#3f5273]">Expiry Date</span>
              <input
                type="date"
                value={pExpiry}
                onChange={(e) => setPExpiry(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs focus:border-[#bf430a] focus:outline-none"
              />
            </label>
            <button
              type="submit"
              className="btn-navy rounded-lg py-2.5 text-xs font-semibold cursor-pointer"
            >
              Save Product to Shelf
            </button>
          </div>
        </form>
      )}

      {subTab === 'balances' && (
        <div className="nex-panel overflow-hidden">
          {branchProducts.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-3">
              <PackagePlus className="mx-auto h-9 w-9 text-[#bf430a]/60" />
              <h3 className="font-display text-base font-bold text-[#071226]">
                Your Shelf Catalogue Is Clean
              </h3>
              <p className="text-xs text-[#5d6b83] max-w-sm mx-auto">
                Click <strong>Add Product</strong> above to register your real store items,
                barcodes, and GST rates.
              </p>
            </div>
          ) : (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eee7df] px-5 py-3.5 bg-[#faf7f2]">
                <span className="text-xs font-semibold text-[#3f5273]">
                  Showing {filteredBranchProducts.length} of {branchProducts.length} SKUs
                </span>
                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7a869c]" />
                  <input
                    type="text"
                    value={stockSearch}
                    onChange={(e) => setStockSearch(e.target.value)}
                    placeholder="Filter by SKU, barcode, name…"
                    className="w-full rounded-lg border border-[#dfd5ca] bg-white py-1.5 pl-8 pr-3 text-xs text-[#071226] focus:border-[#bf430a] focus:outline-none"
                  />
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#f8f5f0] text-[11px] uppercase tracking-wider text-[#647188]">
                    <tr>
                      <th className="px-5 py-3 font-semibold">Item Code / Barcode</th>
                      <th className="px-5 py-3 font-semibold">Product</th>
                      <th className="px-5 py-3 font-semibold">Batch & Expiry</th>
                      <th className="px-5 py-3 font-semibold">Price (GST)</th>
                      <th className="px-5 py-3 font-semibold">Adjust Stock</th>
                      <th className="px-5 py-3 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eee7df]">
                    {filteredBranchProducts.map((p) => {
                      const low = p.stockQty <= p.reorderLevel;
                      return (
                        <tr key={p.id} className="hover:bg-[#faf7f2]/70">
                          <td className="px-5 py-3 font-mono-num">
                            <div className="font-bold text-[#071226]">{p.sku}</div>
                            <div className="text-[11px] text-[#7a869c]">{p.barcode}</div>
                          </td>
                          <td className="px-5 py-3">
                            <div className="font-bold text-[#071226]">{p.name}</div>
                            <div className="text-[11px] text-[#647188]">
                              {p.category} · HSN {p.hsnCode}
                            </div>
                          </td>
                          <td className="px-5 py-3 font-mono-num">
                            <div className="font-semibold text-[#071226]">{p.batchNo}</div>
                            <div className="text-[11px] text-[#647188]">Exp {p.expiryDate}</div>
                          </td>
                          <td className="px-5 py-3 font-mono-num">
                            <div className="font-bold text-[#071226]">
                              {formatINR(p.sellingPricePaise)}
                            </div>
                            <div className="text-[11px] text-[#647188]">GST {p.gstRatePct}%</div>
                          </td>
                          <td className="px-5 py-3">
                            <div className="inline-flex items-center gap-2 rounded-lg border border-[#dfd5ca] bg-[#faf7f2] px-2 py-1">
                              <button
                                type="button"
                                onClick={() => handleQuickAdjust(p.id, -1)}
                                className="rounded p-1 hover:bg-white text-[#071226] cursor-pointer"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <span className="font-mono-num text-sm font-extrabold text-[#071226] min-w-[2ch] text-center">
                                {p.stockQty}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleQuickAdjust(p.id, 1)}
                                className="rounded p-1 hover:bg-white text-[#bf430a] cursor-pointer"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            </div>
                          </td>
                          <td className="px-5 py-3">
                            {low ? (
                              <span className="inline-flex items-center gap-1 rounded bg-[#fef3c7] px-2.5 py-0.5 text-[11px] font-bold text-[#b45309]">
                                <AlertTriangle className="h-3 w-3" />
                                Low ({p.reorderLevel})
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded bg-[#ecfdf5] px-2.5 py-0.5 text-[11px] font-bold text-[#157f5c]">
                                In Stock
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'ledger' && (
        <div className="nex-panel overflow-hidden">
          {branchLedger.length === 0 ? (
            <div className="py-14 px-6 text-center text-xs text-[#647188]">
              Stock changes from sales, returns, and supplier deliveries will appear here.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#f8f5f0] text-[11px] uppercase tracking-wider text-[#647188]">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Product</th>
                    <th className="px-5 py-3 font-semibold">Activity</th>
                    <th className="px-5 py-3 font-semibold">Change</th>
                    <th className="px-5 py-3 font-semibold">New Stock</th>
                    <th className="px-5 py-3 font-semibold">Reference & Staff</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eee7df]">
                  {branchLedger.map((entry) => (
                    <tr key={entry.id} className="hover:bg-[#faf7f2]/70">
                      <td className="px-5 py-3">
                        <div className="font-bold text-[#071226]">{entry.productName}</div>
                        <div className="font-mono-num text-[11px] text-[#7a869c]">{entry.sku}</div>
                      </td>
                      <td className="px-5 py-3">
                        <span className="rounded bg-[#f4ece4] px-2 py-0.5 text-[11px] font-bold text-[#7a2b0b]">
                          {entry.reason === 'SALE_DEDUCTION'
                            ? 'Sold at Counter'
                            : entry.reason === 'GOODS_RECEIPT'
                              ? 'Stock Received'
                              : entry.reason === 'RETURN_RESTOCK'
                                ? 'Customer Return'
                                : 'Manual Adjustment'}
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
                      <td className="px-5 py-3">
                        <div className="font-mono-num font-semibold text-[#071226]">
                          {entry.referenceId}
                        </div>
                        <div className="text-[11px] text-[#647188]">{entry.actorName}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'procurement' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="nex-panel p-5 lg:col-span-7 space-y-4">
            <h3 className="font-display text-base font-bold text-[#071226]">
              Supplier Purchase Orders ({branchPOs.length})
            </h3>
            {branchPOs.length === 0 ? (
              <p className="text-xs text-[#647188]">
                No supplier orders placed yet. Add a supplier on the right and create an order.
              </p>
            ) : (
              <div className="divide-y divide-[#eee7df] rounded-lg border border-[#e4dcd3] bg-white">
                {branchPOs.map((po) => (
                  <div key={po.id} className="p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono-num text-sm font-bold text-[#071226]">
                          {po.poNumber}
                        </span>
                        <p className="text-xs text-[#5d6b83]">{po.supplierName}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num text-sm font-bold text-[#071226]">
                          {formatINR(po.totalCostPaise)}
                        </span>
                        {po.status === 'ORDERED' ? (
                          <button
                            type="button"
                            onClick={() => handleReceivePO(po.id)}
                            className="btn-burnt inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer"
                          >
                            <PackageCheck className="h-3.5 w-3.5" />
                            Mark Stock Received
                          </button>
                        ) : (
                          <span className="rounded bg-[#ecfdf5] px-2.5 py-1 text-[10px] font-bold text-[#157f5c]">
                            Received
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="space-y-1 border-t border-[#eee7df] pt-2 text-xs text-[#3f5273]">
                      {po.items.map((item) => (
                        <div key={item.productId} className="flex justify-between">
                          <span>
                            {item.orderedQty} × {item.productName}
                          </span>
                          <span className="font-mono-num">
                            {formatINR(item.unitCostPaise * item.orderedQty)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 space-y-5">
            <form onSubmit={handleAddSupplier} className="nex-panel p-5 space-y-3">
              <h3 className="font-display text-sm font-bold text-[#071226]">
                Add Verified Supplier ({tenantSuppliers.length})
              </h3>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
                <input
                  type="text"
                  required
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  placeholder="Supplier name *"
                  className="rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 text-xs focus:border-[#bf430a] focus:outline-none"
                />
                <input
                  type="text"
                  value={supGstin}
                  onChange={(e) => setSupGstin(e.target.value)}
                  placeholder="GSTIN (optional)"
                  className="rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs focus:border-[#bf430a] focus:outline-none"
                />
                <input
                  type="tel"
                  value={supPhone}
                  onChange={(e) => setSupPhone(e.target.value)}
                  placeholder="Contact phone"
                  className="rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 text-xs focus:border-[#bf430a] focus:outline-none"
                />
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={supLeadDays}
                  onChange={(e) => setSupLeadDays(Number(e.target.value))}
                  placeholder="Lead days"
                  className="rounded-lg border border-[#dfd5ca] bg-white px-3 py-2 font-mono-num text-xs focus:border-[#bf430a] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="btn-navy w-full rounded-lg py-2.5 text-xs font-semibold cursor-pointer"
              >
                Save Supplier
              </button>
            </form>

            <form onSubmit={handleCreatePO} className="nex-panel bg-[#faf7f2] p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Truck className="h-4 w-4 text-[#bf430a]" />
                <h3 className="font-display text-base font-bold text-[#071226]">
                  Order Stock from Supplier
                </h3>
              </div>
              <div className="space-y-3 text-xs">
                <label className="block">
                  <span className="font-semibold text-[#3f5273]">Supplier</span>
                  <select
                    value={
                      tenantSuppliers.some((s) => s.id === selectedSupplierId)
                        ? selectedSupplierId
                        : tenantSuppliers[0]?.id ?? ''
                    }
                    onChange={(e) => setSelectedSupplierId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2.5 text-xs font-semibold text-[#071226] focus:border-[#bf430a] focus:outline-none"
                  >
                    {tenantSuppliers.length === 0 ? (
                      <option value="">Add a supplier above first</option>
                    ) : (
                      tenantSuppliers.map((sup) => (
                        <option key={sup.id} value={sup.id}>
                          {sup.name} ({sup.leadTimeDays}d delivery)
                        </option>
                      ))
                    )}
                  </select>
                </label>

                <label className="block">
                  <span className="font-semibold text-[#3f5273]">Product</span>
                  <select
                    value={
                      branchProducts.some((p) => p.id === selectedProductId)
                        ? selectedProductId
                        : branchProducts[0]?.id ?? ''
                    }
                    onChange={(e) => setSelectedProductId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2.5 text-xs font-semibold text-[#071226] focus:border-[#bf430a] focus:outline-none"
                  >
                    {branchProducts.length === 0 ? (
                      <option value="">Add a product first</option>
                    ) : (
                      branchProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (In stock: {p.stockQty})
                        </option>
                      ))
                    )}
                  </select>
                </label>

                <label className="block">
                  <span className="font-semibold text-[#3f5273]">Order Quantity</span>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={orderQty}
                    onChange={(e) => setOrderQty(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-[#dfd5ca] bg-white px-3 py-2.5 font-mono-num text-xs font-bold text-[#071226] focus:border-[#bf430a] focus:outline-none"
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={tenantSuppliers.length === 0 || branchProducts.length === 0}
                className="btn-burnt w-full rounded-lg py-2.5 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <PlusCircle className="h-4 w-4" />
                Place Restock Order
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
