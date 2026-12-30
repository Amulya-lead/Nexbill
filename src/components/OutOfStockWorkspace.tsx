import React, { useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  PackagePlus,
  Pencil,
  X,
} from 'lucide-react';
import { formatINR } from '../core/money';
import { isPlaceholderArtUrl, resolveProductImage } from '../core/productArt';
import { adjustProductStockAndPrice } from '../core/retailStore';
import type { NexBillState, Product } from '../core/types';

interface OutOfStockWorkspaceProps {
  state: NexBillState;
  onUpdateState: (next: NexBillState) => void;
}

export const OutOfStockWorkspace: React.FC<OutOfStockWorkspaceProps> = ({
  state,
  onUpdateState,
}) => {
  const [restockDraftById, setRestockDraftById] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSellRupees, setEditSellRupees] = useState('');
  const [editMrpRupees, setEditMrpRupees] = useState('');
  const [editGstRate, setEditGstRate] = useState<0 | 5 | 12 | 18>(5);
  const [editQtyDraft, setEditQtyDraft] = useState('25');
  const [notice, setNotice] = useState<string | null>(null);

  const branchProducts = state.products.filter(
    (p) => p.tenantId === state.activeTenantId && p.branchId === state.activeBranchId,
  );
  const outOfStockItems = branchProducts.filter((p) => p.stockQty <= 0);
  const lowStockItems = branchProducts.filter(
    (p) => p.stockQty > 0 && p.stockQty <= p.reorderLevel,
  );
  const branch = state.branches.find((b) => b.id === state.activeBranchId);

  const getChosenQty = (productId: string) => {
    const raw = restockDraftById[productId] ?? '25';
    const parsed = Math.trunc(Number(raw));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  };

  const openEditor = (prod: Product) => {
    if (editingId === prod.id) {
      setEditingId(null);
      return;
    }
    setEditingId(prod.id);
    setEditQtyDraft(restockDraftById[prod.id] ?? '25');
    setEditSellRupees((prod.sellingPricePaise / 100).toFixed(2));
    setEditMrpRupees((prod.mrpPaise / 100).toFixed(2));
    setEditGstRate(prod.gstRatePct);
  };

  const handleRestock = (prod: Product) => {
    const qty = getChosenQty(prod.id);
    if (qty <= 0) {
      setNotice(`Please enter how many units to restock for ${prod.name}.`);
      return;
    }
    const res = adjustProductStockAndPrice(state, {
      productId: prod.id,
      stockDelta: qty,
      reason: 'OUT_OF_STOCK_RESTOCK',
    });
    if (!res.ok) {
      setNotice(res.error ?? 'Could not restock item.');
      return;
    }
    onUpdateState(res.state);
    setNotice(`Added +${qty} unit(s) back to ${prod.name}. It is ready for billing again.`);
  };

  const handleSaveRestockAndPrice = (prod: Product) => {
    const qty = Math.trunc(Number(editQtyDraft || '0'));
    const sellPaise = Math.round(Number(editSellRupees) * 100);
    const mrpPaise = Math.round(Number(editMrpRupees) * 100);
    if (!Number.isFinite(qty) || qty < 0) {
      setNotice('Enter a valid non-negative restock quantity.');
      return;
    }
    if (!Number.isFinite(sellPaise) || sellPaise <= 0) {
      setNotice('Enter a valid Selling Price above ₹0.');
      return;
    }
    const res = adjustProductStockAndPrice(state, {
      productId: prod.id,
      stockDelta: qty,
      newSellingPricePaise: sellPaise,
      newMrpPaise:
        Number.isFinite(mrpPaise) && mrpPaise > 0
          ? Math.max(sellPaise, mrpPaise)
          : Math.max(prod.mrpPaise, sellPaise),
      newGstRatePct: editGstRate,
      reason: 'OUT_OF_STOCK_RESTOCK_AND_PRICE',
    });
    if (!res.ok) {
      setNotice(res.error ?? 'Could not update stock and price.');
      return;
    }
    onUpdateState(res.state);
    setEditingId(null);
    setNotice(
      `Updated ${prod.name}: +${qty} unit(s) added · Price ${formatINR(sellPaise)} · GST ${editGstRate}%.`,
    );
  };

  const renderInlineEditor = (prod: Product) => (
    <div className="rounded-xl border border-[#F2CDB3] bg-white p-3.5 space-y-3 text-xs animate-card-enter">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#C2440F]">
          Edit Price, GST &amp; Restock Qty · {prod.name}
        </span>
        <button
          type="button"
          onClick={() => setEditingId(null)}
          className="rounded border border-[#EBE3D8] p-0.5 text-[#47526B] hover:text-[#0A1428] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block font-semibold text-[#0A1428]">
          Restock Qty
          <input
            type="number"
            min={0}
            value={editQtyDraft}
            onChange={(e) => setEditQtyDraft(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[#EBE3D8] bg-white px-2.5 py-1.5 font-mono-num text-xs font-bold text-[#0A1428]"
          />
          <div className="mt-1 flex flex-wrap gap-1">
            {[10, 25, 50, 100].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setEditQtyDraft(String(preset))}
                className={`rounded border px-1.5 py-0.5 font-mono-num text-[10px] font-bold cursor-pointer ${
                  editQtyDraft === String(preset)
                    ? 'border-[#C2440F] bg-[#C2440F] text-white'
                    : 'border-[#EBE3D8] bg-[#FAF6F0] text-[#0A1428]'
                }`}
              >
                +{preset}
              </button>
            ))}
          </div>
        </label>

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
          <div className="mt-1 flex gap-1">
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

      <div className="flex items-center justify-end gap-2 pt-1 border-t border-[#EBE3D8]">
        <button
          type="button"
          onClick={() => setEditingId(null)}
          className="rounded-lg border border-[#EBE3D8] bg-white px-3 py-1.5 text-xs font-semibold text-[#47526B] cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => handleSaveRestockAndPrice(prod)}
          className="btn-burnt rounded-lg px-4 py-1.5 text-xs font-semibold cursor-pointer"
        >
          Save &amp; Restock
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-6 animate-card-enter">
      {/* Header Banner with Glow & Sheen */}
      <section className="nex-sheen-card relative overflow-hidden nex-panel bg-gradient-to-br from-[#FFFCF8] via-white to-[#FFF1F0] border-l-4 border-l-[#b91c1c] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 shadow-[0_18px_40px_-24px_rgba(10,20,40,0.18)] animate-kpi-rise">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-[#b91c1c]/[0.08] blur-3xl animate-ambient-drift"
        />
        <div className="relative">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#b91c1c]">
            Live Stock Monitor · {branch?.name ?? 'Active Branch'}
          </p>
          <h2 className="mt-0.5 font-serif-editorial text-xl font-normal text-[#0A1428]">
            Out of Stock &amp; Low Shelf Alerts
          </h2>
          <p className="mt-0.5 text-xs text-[#47526B]">
            Updates immediately the moment an item runs out at the counter or via damaged write-off.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 font-mono-num text-xs font-bold">
          <span className="rounded-lg border border-[#efb9b9] bg-[#fdf2f2] px-3.5 py-1.5 text-[#b91c1c]">
            {outOfStockItems.length} Out of Stock
          </span>
          <span className="rounded-lg border border-[#F2CDB3] bg-[#FFF4EC] px-3.5 py-1.5 text-[#C2440F]">
            {lowStockItems.length} Low Stock
          </span>
        </div>
      </section>

      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-[#b9dfd0] bg-[#effaf4] px-4 py-2.5 text-xs font-semibold text-[#13694b]">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Out of Stock (0 units) Section */}
      <section className="nex-panel bg-white p-6 space-y-4">
        <div className="flex items-center gap-2 border-b border-[#EBE3D8] pb-3">
          <AlertOctagon className="h-4 w-4 text-[#b91c1c]" />
          <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
            Out of Stock Items ({outOfStockItems.length})
          </h3>
        </div>

        {outOfStockItems.length === 0 ? (
          <div className="rounded-2xl border border-[#d6ede2] bg-[#f4fbf7] py-12 px-6 text-center space-y-2">
            <CheckCircle2 className="mx-auto h-8 w-8 text-[#157f5c]" />
            <p className="text-sm font-bold text-[#0A1428]">All Products Have Shelf Stock</p>
            <p className="text-xs text-[#47526B]">
              Any item reaching 0 units will immediately appear right here without delay.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {outOfStockItems.map((prod) => {
              const chosenQty = getChosenQty(prod.id);
              const draftVal = restockDraftById[prod.id] ?? '25';
              return (
                <div
                  key={prod.id}
                  className="rounded-2xl border border-[#efb9b9] bg-[#fff7f7] p-4 flex flex-col justify-between gap-3 animate-card-enter"
                >
                  <div className="flex items-start gap-3">
                    <img
                      src={resolveProductImage(prod)}
                      alt={prod.name}
                      className={`h-16 w-16 rounded-xl border border-[#f2c9c9] bg-white shrink-0 ${
                        isPlaceholderArtUrl(prod.imageUrl) ? 'object-cover' : 'object-contain p-1.5'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-[#b91c1c] px-2.5 py-0.5 font-mono-num text-[10px] font-bold text-white uppercase">
                          Out of Stock · 0 Left
                        </span>
                        <span className="text-[11px] font-medium text-[#47526B]">
                          {prod.category}
                        </span>
                      </div>
                      <h4 className="mt-1 text-sm font-bold text-[#0A1428] truncate">
                        {prod.name}
                      </h4>
                      <p className="font-mono-num text-xs text-[#47526B]">
                        Barcode {prod.barcode} · Price {formatINR(prod.sellingPricePaise)} · GST{' '}
                        {prod.gstRatePct}%
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#f2d5d5] pt-3">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0A1428]">
                      Restock Qty
                      <input
                        type="number"
                        min={1}
                        aria-label={`Restock quantity for ${prod.name}`}
                        value={draftVal}
                        onChange={(e) =>
                          setRestockDraftById((prev) => ({
                            ...prev,
                            [prod.id]: e.target.value,
                          }))
                        }
                        className="w-20 rounded-lg border border-[#f2c9c9] bg-white px-2.5 py-1.5 font-mono-num text-xs font-bold text-[#0A1428]"
                      />
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEditor(prod)}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#EBE3D8] bg-white px-3 py-2 text-xs font-semibold text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F] transition-colors cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRestock(prod)}
                        disabled={chosenQty <= 0}
                        className="btn-burnt inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                      >
                        <PackagePlus className="h-3.5 w-3.5" />
                        Add Stock (+{chosenQty})
                      </button>
                    </div>
                  </div>

                  {editingId === prod.id && renderInlineEditor(prod)}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Low Stock Warning Section */}
      {lowStockItems.length > 0 && (
        <section className="nex-panel bg-white p-6 space-y-4">
          <div className="flex items-center gap-2 border-b border-[#EBE3D8] pb-3">
            <AlertTriangle className="h-4 w-4 text-[#C2440F]" />
            <h3 className="font-serif-editorial text-lg font-normal text-[#0A1428]">
              Running Low ({lowStockItems.length})
            </h3>
          </div>

          {/* Mobile Low Stock Cards */}
          <div className="md:hidden divide-y divide-[#EBE3D8] border-t border-[#EBE3D8]">
            {lowStockItems.map((prod) => {
              const chosenQty = getChosenQty(prod.id);
              const draftVal = restockDraftById[prod.id] ?? '25';
              return (
                <div key={`mob-low-${prod.id}`} className="py-4 space-y-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-[#0A1428] truncate">{prod.name}</p>
                      <p className="font-mono-num text-[10.5px] text-[#47526B]">
                        {prod.barcode} · {formatINR(prod.sellingPricePaise)} · GST {prod.gstRatePct}%
                      </p>
                    </div>
                    <span className="font-mono-num font-bold text-[#b45309] shrink-0">
                      {prod.stockQty} left
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={1}
                        aria-label={`Mobile restock quantity for ${prod.name}`}
                        value={draftVal}
                        onChange={(e) =>
                          setRestockDraftById((prev) => ({
                            ...prev,
                            [prod.id]: e.target.value,
                          }))
                        }
                        className="w-16 rounded-lg border border-[#EBE3D8] bg-white px-2 py-1.5 font-mono-num text-xs font-bold text-[#0A1428]"
                      />
                      <button
                        type="button"
                        onClick={() => handleRestock(prod)}
                        disabled={chosenQty <= 0}
                        className="rounded-lg border border-[#F2CDB3] bg-[#FFF4EC] px-3 py-1.5 text-[11px] font-semibold text-[#C2440F] cursor-pointer"
                      >
                        + Restock {chosenQty > 0 ? chosenQty : ''}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditor(prod)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#EBE3D8] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#0A1428] cursor-pointer"
                    >
                      <Pencil className="h-3 w-3" />
                      Edit
                    </button>
                  </div>

                  {editingId === prod.id && (
                    <div className="rounded-xl border border-[#EBE3D8] bg-[#FAF6F0] p-3">
                      {renderInlineEditor(prod)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#EBE3D8] bg-[#FAF6F0] text-[11px] uppercase tracking-wider text-[#47526B]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Item &amp; Price</th>
                  <th className="px-4 py-3 font-semibold">Barcode</th>
                  <th className="px-4 py-3 font-semibold">Remaining</th>
                  <th className="px-4 py-3 font-semibold text-right">Restock Qty &amp; Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBE3D8]">
                {lowStockItems.map((prod) => {
                  const chosenQty = getChosenQty(prod.id);
                  const draftVal = restockDraftById[prod.id] ?? '25';
                  return (
                    <React.Fragment key={prod.id}>
                      <tr className="hover:bg-[#FFF9F4]">
                        <td className="px-4 py-3">
                          <div className="font-bold text-[#0A1428]">{prod.name}</div>
                          <div className="font-mono-num text-[11px] text-[#47526B]">
                            {formatINR(prod.sellingPricePaise)} · GST {prod.gstRatePct}%
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono-num text-[#47526B]">{prod.barcode}</td>
                        <td className="px-4 py-3 font-mono-num font-bold text-[#b45309]">
                          {prod.stockQty} left
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <input
                              type="number"
                              min={1}
                              aria-label={`Restock quantity for ${prod.name}`}
                              value={draftVal}
                              onChange={(e) =>
                                setRestockDraftById((prev) => ({
                                  ...prev,
                                  [prod.id]: e.target.value,
                                }))
                              }
                              className="w-16 rounded-lg border border-[#EBE3D8] bg-white px-2 py-1 font-mono-num text-xs font-bold text-[#0A1428]"
                            />
                            <button
                              type="button"
                              onClick={() => handleRestock(prod)}
                              disabled={chosenQty <= 0}
                              className="rounded-lg border border-[#F2CDB3] bg-[#FFF4EC] px-3 py-1 text-[11px] font-semibold text-[#C2440F] hover:bg-[#C2440F] hover:text-white transition-colors cursor-pointer"
                            >
                              + Restock {chosenQty > 0 ? chosenQty : ''}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditor(prod)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#EBE3D8] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F] transition-colors cursor-pointer"
                            >
                              <Pencil className="h-3 w-3" />
                              Edit
                            </button>
                          </div>
                        </td>
                      </tr>
                      {editingId === prod.id && (
                        <tr className="bg-[#FAF6F0]">
                          <td colSpan={4} className="px-4 py-3">
                            {renderInlineEditor(prod)}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
