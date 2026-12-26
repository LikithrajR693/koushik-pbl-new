import React, { useEffect, useMemo, useState } from 'react';
import { Plus, ScanBarcode, Search } from 'lucide-react';
import type {
  Product,
  ProductCategory,
  PurchaseOrder,
  Shop,
  StockMovement,
  Supplier,
  UserRole,
} from '../../types/domain';
import { getOnOrderByProduct } from '../../lib/engines';
import { formatDateTime, formatINR, uid } from '../../lib/utils';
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
import { BarcodeScannerModal, type ScanFeedback } from './BarcodeScannerModal';

const CATEGORIES: ProductCategory[] = [
  'Grains & Staples',
  'Oils & Ghee',
  'Spices & Dry Fruits',
  'Beverages & Snacks',
  'Home & Festive Goods',
  'Personal Care',
];

export function InventoryView({
  shop,
  role,
  products,
  suppliers,
  purchaseOrders,
  stockMovements,
  referenceDate,
  onSaveProduct,
  onAdjustStock,
}: {
  shop: Shop;
  role: UserRole;
  products: Product[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  stockMovements: StockMovement[];
  referenceDate: string;
  onSaveProduct: (product: Product, isNew: boolean) => void;
  onAdjustStock: (productId: string, delta: number, note: string) => void;
}) {
  const [tab, setTab] = useState<'catalog' | 'movements'>('catalog');
  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [editProduct, setEditProduct] = useState<Product | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);
  const [adjustDelta, setAdjustDelta] = useState('0');
  const [adjustNote, setAdjustNote] = useState('Physical cycle count reconciliation');

  // Product form fields
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<ProductCategory>('Grains & Staples');
  const [unit, setUnit] = useState('unit');
  const [stock, setStock] = useState('0');
  const [reorder, setReorder] = useState('10');
  const [cost, setCost] = useState('100');
  const [price, setPrice] = useState('130');
  const [supplierId, setSupplierId] = useState('');
  const [formError, setFormError] = useState('');
  const [scannerMode, setScannerMode] = useState<'none' | 'search' | 'form'>('none');

  useEffect(() => {
    setScannerMode('none');
    setQuery('');
    setIsModalOpen(false);
    setAdjustTarget(null);
  }, [shop.id]);

  const canEdit = role !== 'cashier';
  const shopSuppliers = useMemo(
    () => suppliers.filter((s) => s.shopId === shop.id),
    [suppliers, shop.id]
  );
  const onOrderMap = useMemo(
    () => getOnOrderByProduct(purchaseOrders, shop.id),
    [purchaseOrders, shop.id]
  );

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products
      .filter((p) => p.shopId === shop.id)
      .filter((p) => catFilter === 'all' || p.category === catFilter)
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.barcode || '').toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
      );
  }, [products, shop.id, query, catFilter]);

  const shopMovements = useMemo(
    () =>
      stockMovements
        .filter((m) => m.shopId === shop.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [stockMovements, shop.id]
  );

  const openNewModal = (prefillBarcode = '') => {
    setEditProduct(null);
    setSku('');
    setBarcode(prefillBarcode);
    setName('');
    setCategory('Grains & Staples');
    setUnit('pack');
    setStock('0');
    setReorder('15');
    setCost('100');
    setPrice('130');
    setSupplierId(shopSuppliers.find((s) => s.active)?.id || '');
    setFormError('');
    setIsModalOpen(true);
  };

  const openEditModal = (p: Product) => {
    setEditProduct(p);
    setSku(p.sku);
    setBarcode(p.barcode || '');
    setName(p.name);
    setCategory(p.category);
    setUnit(p.unit);
    setStock(String(p.currentStock));
    setReorder(String(p.reorderLevel));
    setCost(String(p.unitCost));
    setPrice(String(p.sellingPrice));
    setSupplierId(p.preferredSupplierId);
    setFormError('');
    setIsModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sku.trim() || !name.trim()) {
      setFormError('SKU and product name are required.');
      return;
    }
    const costNum = Number(cost);
    const priceNum = Number(price);
    if (costNum < 0 || priceNum <= 0) {
      setFormError('Unit cost must be >= 0 and selling price must be > 0.');
      return;
    }
    const record: Product = editProduct
      ? {
          ...editProduct,
          sku: sku.trim().toUpperCase(),
          barcode: barcode.trim() || undefined,
          name: name.trim(),
          category,
          unit: unit.trim() || 'unit',
          reorderLevel: Math.max(0, Math.floor(Number(reorder) || 0)),
          unitCost: costNum,
          sellingPrice: priceNum,
          preferredSupplierId: supplierId,
          lastUpdated: referenceDate,
        }
      : {
          id: uid('prd'),
          shopId: shop.id,
          sku: sku.trim().toUpperCase(),
          barcode: barcode.trim() || undefined,
          name: name.trim(),
          category,
          unit: unit.trim() || 'unit',
          currentStock: Math.max(0, Math.floor(Number(stock) || 0)),
          reorderLevel: Math.max(0, Math.floor(Number(reorder) || 0)),
          unitCost: costNum,
          sellingPrice: priceNum,
          preferredSupplierId: supplierId,
          lastUpdated: referenceDate,
          dailySales: [],
          historySource: 'pos-transactions',
        };
    onSaveProduct(record, !editProduct);
    setIsModalOpen(false);
  };

  const handleAdjustSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    const d = Math.floor(Number(adjustDelta) || 0);
    if (d === 0) return;
    if (adjustTarget.currentStock + d < 0) return;
    onAdjustStock(adjustTarget.id, d, adjustNote.trim() || 'Manual adjustment');
    setAdjustTarget(null);
    setAdjustDelta('0');
  };

  const handleInventoryScan = (rawCode: string): ScanFeedback => {
    const code = rawCode.trim();
    if (!code) {
      return { code: '', matched: false, message: 'No barcode text detected.' };
    }
    if (scannerMode === 'form') {
      setBarcode(code);
      return { code, matched: true, message: `Captured barcode ${code}` };
    }
    const lower = code.toLowerCase();
    setQuery(code);
    setCatFilter('all');
    setTab('catalog');
    const match = products.find(
      (p) =>
        p.shopId === shop.id &&
        ((p.barcode || '').toLowerCase() === lower || p.sku.toLowerCase() === lower)
    );
    if (match) {
      return {
        code,
        matched: true,
        message: `Found ${match.name} (${match.sku})`,
      };
    }
    return {
      code,
      matched: false,
      message: `No product matched "${code}". You can add it as a new product or clear search.`,
    };
  };

  return (
    <div className="space-y-6">
      <PageIntro
        meta={`${shop.name} · Shop-isolated catalog & stock movement ledger`}
        title="Inventory Management"
        subtitle="Track on-hand quantities, reorder thresholds, on-order PO stock, and auditable stock movements."
        actions={
          <>
            <div className="flex items-center p-1 bg-slate-100 rounded-md border border-slate-200">
              <button
                onClick={() => setTab('catalog')}
                className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                  tab === 'catalog' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Catalog
              </button>
              <button
                onClick={() => setTab('movements')}
                className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                  tab === 'movements' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Stock Movements
              </button>
            </div>
            {canEdit && (
              <Button variant="primary" size="sm" onClick={() => openNewModal()}>
                <Plus className="w-3.5 h-3.5" /> Add Product
              </Button>
            )}
          </>
        }
      />

      {tab === 'catalog' ? (
        <Surface className="overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row gap-3 justify-between">
            <div className="flex flex-1 gap-2 max-w-lg">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search SKU, barcode, or product name..."
                  className="pl-9"
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setScannerMode('search')}
              >
                <ScanBarcode className="w-4 h-4" /> Scan
              </Button>
            </div>
            <div className="w-full sm:w-52">
              <Select value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
                <option value="all">All categories</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </Select>
            </div>
          </div>

          {filteredProducts.length === 0 ? (
            <EmptyState
              title="No matching products"
              description="Adjust your search filter or add a new SKU to this shop."
              action={
                <div className="flex items-center gap-2 flex-wrap justify-center">
                  {query.trim() && (
                    <Button variant="secondary" size="sm" onClick={() => setQuery('')}>
                      Clear Search
                    </Button>
                  )}
                  {canEdit && query.trim() && (
                    <Button variant="primary" size="sm" onClick={() => openNewModal(query.trim())}>
                      <Plus className="w-3.5 h-3.5" /> Add Product with “{query.trim()}”
                    </Button>
                  )}
                </div>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left font-medium px-5 py-2.5">Product</th>
                    <th className="text-right font-medium px-3 py-2.5">On Hand</th>
                    <th className="text-right font-medium px-3 py-2.5">On Order</th>
                    <th className="text-right font-medium px-3 py-2.5">Reorder</th>
                    <th className="text-right font-medium px-3 py-2.5">Unit Cost</th>
                    <th className="text-right font-medium px-3 py-2.5">Sell Price</th>
                    <th className="text-right font-medium px-5 py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProducts.map((p) => {
                    const onOrder = onOrderMap[p.id] || 0;
                    const low = p.currentStock < p.reorderLevel;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3">
                          <p className="font-medium text-slate-900">{p.name}</p>
                          <p className="text-xs text-slate-500 font-mono">
                            {p.sku}{p.barcode ? ` · ${p.barcode}` : ''} · {p.category}
                          </p>
                        </td>
                        <td
                          className={`text-right px-3 py-3 font-mono tabular-nums font-medium ${
                            low ? 'text-red-700' : 'text-slate-900'
                          }`}
                        >
                          {p.currentStock} {p.unit}
                        </td>
                        <td className="text-right px-3 py-3 font-mono tabular-nums text-slate-600">
                          {onOrder}
                        </td>
                        <td className="text-right px-3 py-3 font-mono tabular-nums text-slate-600">
                          {p.reorderLevel}
                        </td>
                        <td className="text-right px-3 py-3 font-mono tabular-nums text-slate-700">
                          {formatINR(p.unitCost)}
                        </td>
                        <td className="text-right px-3 py-3 font-mono tabular-nums text-slate-900">
                          {formatINR(p.sellingPrice)}
                        </td>
                        <td className="text-right px-5 py-3 whitespace-nowrap">
                          {canEdit ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                onClick={() => {
                                  setAdjustTarget(p);
                                  setAdjustDelta('0');
                                  setAdjustNote('Physical cycle count adjustment');
                                }}
                                className="text-xs font-medium text-[#0f5c52] hover:underline cursor-pointer"
                              >
                                Adjust
                              </button>
                              <button
                                onClick={() => openEditModal(p)}
                                className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline cursor-pointer"
                              >
                                Edit
                              </button>
                            </div>
                          ) : (
                            <StatusText tone="neutral">Read only</StatusText>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Surface>
      ) : (
        <Surface className="overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">
              Stock Movement Audit Ledger
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Immutable trail of sales deductions, PO receipts, and manual adjustments for {shop.name}
            </p>
          </div>
          {shopMovements.length === 0 ? (
            <EmptyState
              title="No stock movements recorded"
              description="Receive a purchase order, issue an invoice, or adjust stock to populate the audit trail."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left font-medium px-5 py-2.5">Timestamp</th>
                    <th className="text-left font-medium px-3 py-2.5">Product</th>
                    <th className="text-left font-medium px-3 py-2.5">Type & Reference</th>
                    <th className="text-right font-medium px-3 py-2.5">Delta</th>
                    <th className="text-right font-medium px-5 py-2.5">Balance After</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shopMovements.map((m) => (
                    <tr key={m.id}>
                      <td className="px-5 py-3 text-xs font-mono text-slate-600 whitespace-nowrap">
                        {formatDateTime(m.createdAt)}
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-slate-900">{m.productName}</p>
                        <p className="text-xs text-slate-500 font-mono">{m.sku}</p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="text-xs font-medium text-slate-800">
                          {m.type.replace('_', ' ')} · {m.referenceId}
                        </p>
                        <p className="text-xs text-slate-500">{m.note}</p>
                      </td>
                      <td
                        className={`text-right px-3 py-3 font-mono tabular-nums font-medium ${
                          m.quantityDelta > 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                      </td>
                      <td className="text-right px-5 py-3 font-mono tabular-nums text-slate-900">
                        {m.balanceAfter}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Surface>
      )}

      {/* Add/Edit Product Modal */}
      <Modal
        open={isModalOpen}
        title={editProduct ? 'Edit Product' : 'Add New Product'}
        subtitle={`Shop: ${shop.name}`}
        onClose={() => setIsModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {formError}
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <FieldLabel htmlFor="p-sku">SKU Code</FieldLabel>
              <Input id="p-sku" value={sku} onChange={(e) => setSku(e.target.value)} placeholder="e.g., RICE-10K" />
            </div>
            <div>
              <FieldLabel htmlFor="p-barcode" hint="EAN / UPC / QR">Barcode</FieldLabel>
              <div className="flex gap-1.5">
                <Input
                  id="p-barcode"
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="8901234560012"
                  className="font-mono"
                />
                <button
                  type="button"
                  title="Scan barcode into field"
                  onClick={() => setScannerMode('form')}
                  className="px-2.5 border border-slate-300 rounded-md bg-white hover:bg-slate-50 text-slate-700 cursor-pointer shrink-0"
                >
                  <ScanBarcode className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div>
              <FieldLabel htmlFor="p-unit">Unit</FieldLabel>
              <Input id="p-unit" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="bag, pack, jar" />
            </div>
          </div>
          <div>
            <FieldLabel htmlFor="p-name">Product Name</FieldLabel>
            <Input id="p-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Product description" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="p-cat">Category</FieldLabel>
              <Select id="p-cat" value={category} onChange={(e) => setCategory(e.target.value as ProductCategory)}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </Select>
            </div>
            <div>
              <FieldLabel htmlFor="p-sup">Preferred Supplier</FieldLabel>
              <Select id="p-sup" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">None</option>
                {shopSuppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}{!s.active ? ' (Inactive)' : ''}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {!editProduct && (
              <div>
                <FieldLabel htmlFor="p-stock">Opening Stock</FieldLabel>
                <Input id="p-stock" type="number" min={0} value={stock} onChange={(e) => setStock(e.target.value)} />
              </div>
            )}
            <div>
              <FieldLabel htmlFor="p-reorder">Reorder Level</FieldLabel>
              <Input id="p-reorder" type="number" min={0} value={reorder} onChange={(e) => setReorder(e.target.value)} />
            </div>
            <div>
              <FieldLabel htmlFor="p-cost">Unit Cost (₹)</FieldLabel>
              <Input id="p-cost" type="number" min={0} step="0.5" value={cost} onChange={(e) => setCost(e.target.value)} />
            </div>
            <div>
              <FieldLabel htmlFor="p-price">Sell Price (₹)</FieldLabel>
              <Input id="p-price" type="number" min={1} step="0.5" value={price} onChange={(e) => setPrice(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save Product
            </Button>
          </div>
        </form>
      </Modal>

      {/* Adjust Stock Modal */}
      <Modal
        open={!!adjustTarget}
        title="Adjust Stock Level"
        subtitle={adjustTarget ? `${adjustTarget.name} · Current: ${adjustTarget.currentStock} ${adjustTarget.unit}` : ''}
        onClose={() => setAdjustTarget(null)}
      >
        <form onSubmit={handleAdjustSubmit} className="space-y-4">
          <div>
            <FieldLabel htmlFor="adj-delta" hint="Use negative number to deduct">
              Quantity Change
            </FieldLabel>
            <Input
              id="adj-delta"
              type="number"
              value={adjustDelta}
              onChange={(e) => setAdjustDelta(e.target.value)}
            />
            {adjustTarget && (
              <p className="text-xs text-slate-500 mt-1 font-mono">
                New balance: {adjustTarget.currentStock + (Math.floor(Number(adjustDelta) || 0))} {adjustTarget.unit}
              </p>
            )}
          </div>
          <div>
            <FieldLabel htmlFor="adj-note">Reason</FieldLabel>
            <Input
              id="adj-note"
              value={adjustNote}
              onChange={(e) => setAdjustNote(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setAdjustTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={
                !adjustTarget ||
                Math.floor(Number(adjustDelta) || 0) === 0 ||
                adjustTarget.currentStock + Math.floor(Number(adjustDelta) || 0) < 0
              }
            >
              Apply Adjustment
            </Button>
          </div>
        </form>
      </Modal>

      <BarcodeScannerModal
        open={scannerMode !== 'none'}
        title={scannerMode === 'form' ? 'Capture Product Barcode' : 'Scan to Find Product'}
        subtitle={
          scannerMode === 'form'
            ? 'Scan a product label to populate the barcode field.'
            : 'Scan a barcode or QR code to locate a product in this shop.'
        }
        continuousDefault={false}
        onClose={() => setScannerMode('none')}
        onCodeDetected={handleInventoryScan}
      />
    </div>
  );
}
