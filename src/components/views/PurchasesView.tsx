import React, { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import type {
  Product,
  PurchaseOrder,
  Shop,
  Supplier,
  UserRole,
} from '../../types/domain';
import { formatDateTime, formatINR, formatShortDate } from '../../lib/utils';
import {
  Button,
  EmptyState,
  FieldLabel,
  Input,
  Modal,
  PageIntro,
  Select,
  StatusText,
  Surface,
} from '../ui/Primitives';

export function PurchasesView({
  shop,
  role,
  products,
  suppliers,
  purchaseOrders,
  onCreateManualPO,
  onReceivePurchaseOrder,
}: {
  shop: Shop;
  role: UserRole;
  products: Product[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  onCreateManualPO: (payload: {
    supplierId: string;
    productId: string;
    qty: number;
    unitCost: number;
    notes: string;
  }) => void;
  onReceivePurchaseOrder: (
    poId: string,
    receiptLines: { productId: string; qtyReceived: number }[],
    note: string
  ) => void;
}) {
  const [receiveTarget, setReceiveTarget] = useState<PurchaseOrder | null>(null);
  const [receiveQtys, setReceiveQtys] = useState<Record<string, number>>({});
  const [receiveNote, setReceiveNote] = useState('');
  const [receiveError, setReceiveError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [poError, setPoError] = useState('');

  const shopProducts = useMemo(
    () => products.filter((p) => p.shopId === shop.id),
    [products, shop.id]
  );
  const activeSuppliers = useMemo(
    () => suppliers.filter((s) => s.shopId === shop.id && s.active),
    [suppliers, shop.id]
  );
  const shopPOs = useMemo(
    () =>
      purchaseOrders
        .filter((po) => po.shopId === shop.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [purchaseOrders, shop.id]
  );

  const [newSupId, setNewSupId] = useState(activeSuppliers[0]?.id || '');
  const [newProdId, setNewProdId] = useState(shopProducts[0]?.id || '');
  const [newQty, setNewQty] = useState('10');
  const [newCost, setNewCost] = useState(String(shopProducts[0]?.unitCost || 100));
  const [newNotes, setNewNotes] = useState('');

  React.useEffect(() => {
    setReceiveTarget(null);
    setCreateOpen(false);
    setNewSupId(activeSuppliers[0]?.id || '');
    setNewProdId(shopProducts[0]?.id || '');
    setNewCost(String(shopProducts[0]?.unitCost || 100));
  }, [shop.id]);

  const canManage = role !== 'cashier';

  const openReceiveModal = (po: PurchaseOrder) => {
    const initial: Record<string, number> = {};
    for (const line of po.lines) {
      initial[line.productId] = Math.max(0, line.orderedQty - line.receivedQty);
    }
    setReceiveQtys(initial);
    setReceiveNote('');
    setReceiveError('');
    setReceiveTarget(po);
  };

  const handleReceiveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiveTarget) return;
    const receiptLines = receiveTarget.lines
      .map((l) => {
        const remaining = Math.max(0, l.orderedQty - l.receivedQty);
        const raw = Math.floor(receiveQtys[l.productId] || 0);
        return {
          productId: l.productId,
          qtyReceived: Math.max(0, Math.min(remaining, raw)),
        };
      })
      .filter((x) => x.qtyReceived > 0);

    if (receiptLines.length === 0) {
      setReceiveError('Enter at least 1 unit received to record a delivery.');
      return;
    }
    setReceiveError('');
    onReceivePurchaseOrder(
      receiveTarget.id,
      receiptLines,
      receiveNote.trim() || 'Stock received and verified'
    );
    setReceiveTarget(null);
  };

  const handleCreateManual = (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Math.floor(Number(newQty) || 0);
    const cost = Number(newCost) || 0;
    if (!newSupId) {
      setPoError('Add or reactivate a supplier before creating a purchase order.');
      return;
    }
    if (!newProdId) {
      setPoError('Add at least one product in Inventory first.');
      return;
    }
    if (qty <= 0 || cost <= 0) {
      setPoError('Order quantity and unit cost must both be greater than 0.');
      return;
    }
    setPoError('');
    onCreateManualPO({
      supplierId: newSupId,
      productId: newProdId,
      qty,
      unitCost: cost,
      notes: newNotes.trim() || 'Manual purchase order',
    });
    setCreateOpen(false);
    setNewNotes('');
  };

  return (
    <div className="space-y-6">
      <PageIntro
        meta={`${shop.name} · Supports partial, repeated, and final receiving`}
        title="Purchase Orders"
        subtitle="Track open orders from CAPI or manual creation. Receiving partial or final quantities atomically updates on-hand inventory, logs stock movements, and lowers remaining on-order counts."
        actions={
          canManage ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setNewSupId(activeSuppliers[0]?.id || '');
                const p0 = shopProducts[0];
                setNewProdId(p0?.id || '');
                setNewCost(String(p0?.unitCost || 100));
                setCreateOpen(true);
              }}
            >
              <Plus className="w-3.5 h-3.5" /> New PO
            </Button>
          ) : undefined
        }
      />

      {shopPOs.length === 0 ? (
        <Surface>
          <EmptyState
            title="No purchase orders yet"
            description="Create a manual PO or convert a budget-aware CAPI procurement plan into supplier purchase orders."
          />
        </Surface>
      ) : (
        <div className="space-y-4">
          {shopPOs.map((po) => {
            const totalOrdered = po.lines.reduce((s, l) => s + l.orderedQty, 0);
            const totalReceived = po.lines.reduce((s, l) => s + l.receivedQty, 0);
            const canReceive =
              canManage && (po.status === 'ordered' || po.status === 'partially_received');

            return (
              <Surface key={po.id} className="overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-sm font-semibold text-slate-900">
                        {po.poNumber}
                      </span>
                      <span className="text-slate-300">·</span>
                      <StatusText
                        tone={
                          po.status === 'received'
                            ? 'positive'
                            : po.status === 'partially_received'
                              ? 'warning'
                              : po.status === 'cancelled'
                                ? 'danger'
                                : 'brand'
                        }
                      >
                        {po.status === 'partially_received'
                          ? 'Partially received'
                          : po.status === 'received'
                            ? 'Fully received'
                            : po.status === 'ordered'
                              ? 'Ordered'
                              : 'Cancelled'}
                      </StatusText>
                      <span className="text-slate-300">·</span>
                      <span className="text-xs text-slate-500">
                        {po.source === 'capi_recommendation' ? 'From CAPI Plan' : 'Manual PO'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">
                      {po.supplierName} · Created {formatShortDate(po.createdAt)} · Expected{' '}
                      {formatShortDate(po.expectedDate)} · {totalReceived}/{totalOrdered} units received
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono tabular-nums text-sm font-semibold text-slate-900">
                      {formatINR(po.totalAmount)}
                    </span>
                    {canReceive && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => openReceiveModal(po)}
                      >
                        Receive Stock
                      </Button>
                    )}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
                      <tr>
                        <th className="text-left font-medium px-5 py-2">SKU / Product</th>
                        <th className="text-right font-medium px-3 py-2">Ordered</th>
                        <th className="text-right font-medium px-3 py-2">Received</th>
                        <th className="text-right font-medium px-3 py-2">Remaining</th>
                        <th className="text-right font-medium px-5 py-2">Unit Cost</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {po.lines.map((l) => {
                        const rem = Math.max(0, l.orderedQty - l.receivedQty);
                        return (
                          <tr key={l.productId}>
                            <td className="px-5 py-2.5 text-slate-900">
                              <span className="font-medium">{l.productName}</span>{' '}
                              <span className="text-slate-400 font-mono">{l.sku}</span>
                            </td>
                            <td className="text-right px-3 py-2.5 font-mono tabular-nums text-slate-700">
                              {l.orderedQty} {l.unit}
                            </td>
                            <td className="text-right px-3 py-2.5 font-mono tabular-nums text-emerald-700">
                              {l.receivedQty}
                            </td>
                            <td className="text-right px-3 py-2.5 font-mono tabular-nums text-slate-900 font-medium">
                              {rem}
                            </td>
                            <td className="text-right px-5 py-2.5 font-mono tabular-nums text-slate-700">
                              {formatINR(l.unitCost)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {po.receiptLogs.length > 0 && (
                  <div className="px-5 py-3 bg-slate-50/70 border-t border-slate-100">
                    <p className="text-[11px] font-medium text-slate-600 mb-1">
                      Receipt History ({po.receiptLogs.length})
                    </p>
                    <ul className="space-y-1 text-[11px] text-slate-500">
                      {po.receiptLogs.map((log) => (
                        <li key={log.id} className="font-mono">
                          {formatDateTime(log.receivedAt)} ·{' '}
                          {log.lines.map((x) => `${x.sku}: +${x.qtyReceived}`).join(', ')} —{' '}
                          <span className="font-sans text-slate-600">{log.note}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Surface>
            );
          })}
        </div>
      )}

      {/* Receive Stock Modal */}
      <Modal
        open={!!receiveTarget}
        title="Receive Purchase Order Shipment"
        subtitle={receiveTarget ? `${receiveTarget.poNumber} · ${receiveTarget.supplierName}` : ''}
        onClose={() => setReceiveTarget(null)}
      >
        {receiveTarget && (
          <form onSubmit={handleReceiveSubmit} className="space-y-4">
            {receiveError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                {receiveError}
              </p>
            )}
            <p className="text-xs text-slate-600 leading-relaxed">
              Enter the quantity received in this delivery. Entering less than the remaining balance marks the PO as <span className="font-medium text-slate-900">partially received</span> so subsequent deliveries can be logged later.
            </p>
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-md overflow-hidden">
              {receiveTarget.lines.map((line) => {
                const remaining = Math.max(0, line.orderedQty - line.receivedQty);
                return (
                  <div
                    key={line.productId}
                    className="px-4 py-3 flex items-center justify-between gap-4 bg-white"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {line.productName}
                      </p>
                      <p className="text-xs text-slate-500 font-mono">
                        Ordered {line.orderedQty} · Already received {line.receivedQty} · Open {remaining}
                      </p>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={remaining}
                      disabled={remaining === 0}
                      value={receiveQtys[line.productId] ?? 0}
                      onChange={(e) =>
                        setReceiveQtys((prev) => ({
                          ...prev,
                          [line.productId]: Math.max(
                            0,
                            Math.min(remaining, Math.floor(Number(e.target.value) || 0))
                          ),
                        }))
                      }
                      aria-label={`Receive quantity for ${line.sku}`}
                      className="w-20 text-right font-mono tabular-nums text-sm px-2 py-1.5 border border-slate-300 rounded-md"
                    />
                  </div>
                );
              })}
            </div>
            <div>
              <FieldLabel htmlFor="rcpt-note">Delivery Note / Challan Ref</FieldLabel>
              <Input
                id="rcpt-note"
                value={receiveNote}
                onChange={(e) => setReceiveNote(e.target.value)}
                placeholder="e.g., Partial truck #1 — balance tomorrow"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setReceiveTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary">
                Confirm Receipt
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Manual PO Modal */}
      <Modal
        open={createOpen}
        title="Create Manual Purchase Order"
        subtitle={`Shop: ${shop.name}`}
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={handleCreateManual} className="space-y-4">
          {poError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {poError}
            </p>
          )}
          {activeSuppliers.length === 0 && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
              No active suppliers exist for this shop. Add or reactivate a supplier before creating a PO.
            </p>
          )}
          <div>
            <FieldLabel htmlFor="po-sup">Active Supplier</FieldLabel>
            <Select
              id="po-sup"
              value={newSupId}
              onChange={(e) => setNewSupId(e.target.value)}
            >
              {activeSuppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} (Lead {s.leadTimeDays}d)
                </option>
              ))}
            </Select>
          </div>
          <div>
            <FieldLabel htmlFor="po-prod">Product</FieldLabel>
            <Select
              id="po-prod"
              value={newProdId}
              onChange={(e) => {
                setNewProdId(e.target.value);
                const p = shopProducts.find((item) => item.id === e.target.value);
                if (p) setNewCost(String(p.unitCost));
              }}
            >
              {shopProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.sku})
                </option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="po-qty">Order Quantity</FieldLabel>
              <Input id="po-qty" type="number" min={1} value={newQty} onChange={(e) => setNewQty(e.target.value)} />
            </div>
            <div>
              <FieldLabel htmlFor="po-cost">Unit Cost (₹)</FieldLabel>
              <Input id="po-cost" type="number" min={1} step="0.5" value={newCost} onChange={(e) => setNewCost(e.target.value)} />
            </div>
          </div>
          <div>
            <FieldLabel htmlFor="po-notes">Notes</FieldLabel>
            <Input id="po-notes" value={newNotes} onChange={(e) => setNewNotes(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Create PO
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
