import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Minus, PauseCircle, Plus, Printer, ScanBarcode, Search, Trash2 } from 'lucide-react';
import type { HeldBill, Invoice, PaymentMethod, Product, Shop } from '../../types/domain';
import { downloadCsvFile, formatDateTime, formatINR, uid } from '../../lib/utils';
import {
  Button,
  EmptyState,
  FieldLabel,
  Input,
  MetricBlock,
  PageIntro,
  Select,
  StatusText,
  Surface,
} from '../ui/Primitives';
import { BarcodeScannerModal, type ScanFeedback } from './BarcodeScannerModal';

export function BillingView({
  shop,
  products,
  invoices,
  heldBills,
  currentUserName,
  onCreateInvoice,
  onSettleInvoice,
  onSaveHeldBill,
  onRemoveHeldBill,
}: {
  shop: Shop;
  products: Product[];
  invoices: Invoice[];
  heldBills: HeldBill[];
  currentUserName: string;
  onCreateInvoice: (payload: {
    customerName: string;
    customerPhone: string;
    paymentMethod: PaymentMethod;
    taxRate: number;
    discountAmount: number;
    items: { productId: string; qty: number }[];
  }) => Invoice | null;
  onSettleInvoice: (invoiceId: string, paymentMethod: PaymentMethod) => void;
  onSaveHeldBill: (bill: HeldBill) => void;
  onRemoveHeldBill: (billId: string) => void;
}) {
  const shopProducts = useMemo(
    () => products.filter((p) => p.shopId === shop.id),
    [products, shop.id]
  );
  const shopInvoices = useMemo(
    () =>
      invoices
        .filter((i) => i.shopId === shop.id)
        .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)),
    [invoices, shop.id]
  );
  const shopHeldBills = useMemo(
    () => heldBills.filter((h) => h.shopId === shop.id),
    [heldBills, shop.id]
  );

  const [tab, setTab] = useState<'pos' | 'history'>('pos');
  const [productQuery, setProductQuery] = useState('');
  const [invoiceQuery, setInvoiceQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'pending'>('all');

  // Active bill composer state
  const [customerName, setCustomerName] = useState('Walk-in Customer');
  const [customerPhone, setCustomerPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI');
  const [taxRate, setTaxRate] = useState<number>(0.05);
  const [discountType, setDiscountType] = useState<'percent' | 'flat'>('flat');
  const [discountValue, setDiscountValue] = useState<string>('0');
  const [cart, setCart] = useState<{ productId: string; qty: number }[]>([]);
  const [cartError, setCartError] = useState('');
  const [previewInvoice, setPreviewInvoice] = useState<Invoice | null>(shopInvoices[0] || null);
  const [settleMethod, setSettleMethod] = useState<PaymentMethod>('UPI');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanNotice, setScanNotice] = useState<string>('');
  const cartRef = useRef(cart);
  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);

  useEffect(() => {
    setCart([]);
    setCartError('');
    setScanNotice('');
    setProductQuery('');
    setInvoiceQuery('');
    setStatusFilter('all');
    setDiscountValue('0');
    setPreviewInvoice(shopInvoices[0] || null);
  }, [shop.id]);

  // Keep preview synced if invoice gets settled
  useEffect(() => {
    if (!previewInvoice) return;
    const latest = shopInvoices.find((i) => i.id === previewInvoice.id);
    if (latest && latest !== previewInvoice) {
      setPreviewInvoice(latest);
    }
  }, [shopInvoices, previewInvoice]);

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    return shopProducts.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [shopProducts, productQuery]);

  const filteredInvoices = useMemo(() => {
    const q = invoiceQuery.trim().toLowerCase();
    return shopInvoices
      .filter((i) => statusFilter === 'all' || i.status === statusFilter)
      .filter(
        (i) =>
          !q ||
          i.invoiceNumber.toLowerCase().includes(q) ||
          i.customerName.toLowerCase().includes(q) ||
          i.paymentMethod.toLowerCase().includes(q)
      );
  }, [shopInvoices, invoiceQuery, statusFilter]);

  // Summary metrics
  const paidTotal = shopInvoices
    .filter((i) => i.status === 'paid')
    .reduce((s, i) => s + i.totalAmount, 0);
  const pendingTotal = shopInvoices
    .filter((i) => i.status === 'pending')
    .reduce((s, i) => s + i.totalAmount, 0);
  const pendingCount = shopInvoices.filter((i) => i.status === 'pending').length;

  const addOne = (productId: string) => {
    setCartError('');
    const p = shopProducts.find((item) => item.id === productId);
    if (!p) return;
    const existing = cart.find((c) => c.productId === p.id);
    if ((existing?.qty || 0) + 1 > p.currentStock) {
      setCartError(`Only ${p.currentStock} ${p.unit}(s) of ${p.name} currently in stock.`);
      return;
    }
    setCart((prev) => {
      const prevExisting = prev.find((c) => c.productId === p.id);
      const nextQty = (prevExisting?.qty || 0) + 1;
      if (nextQty > p.currentStock) return prev;
      if (prevExisting) {
        return prev.map((c) => (c.productId === p.id ? { ...c, qty: nextQty } : c));
      }
      return [...prev, { productId: p.id, qty: 1 }];
    });
  };

  const handleBarcodeLookup = (rawCode: string): ScanFeedback => {
    const code = rawCode.trim();
    const lowered = code.toLowerCase();
    const matched = shopProducts.find(
      (p) =>
        (p.barcode && p.barcode.toLowerCase() === lowered) ||
        p.sku.toLowerCase() === lowered
    );
    if (!matched) {
      return {
        code,
        matched: false,
        message: `No product in ${shop.name} matches barcode/SKU "${code}".`,
      };
    }
    const currentCart = cartRef.current;
    const existing = currentCart.find((c) => c.productId === matched.id);
    const nextCount = (existing?.qty || 0) + 1;
    if (nextCount > matched.currentStock) {
      return {
        code,
        matched: false,
        message: `${matched.name} is out of stock (${matched.currentStock} available).`,
      };
    }
    const nextCart = existing
      ? currentCart.map((c) => (c.productId === matched.id ? { ...c, qty: nextCount } : c))
      : [...currentCart, { productId: matched.id, qty: 1 }];
    cartRef.current = nextCart;
    setCart(nextCart);
    setCartError('');
    setScanNotice(`Added ${matched.name} (${matched.sku}) via scan`);
    return {
      code,
      matched: true,
      message: `Added ${matched.name} (${nextCount} in bill)`,
    };
  };

  const setLineQty = (productId: string, qty: number) => {
    setCartError('');
    const p = shopProducts.find((item) => item.id === productId);
    if (!p) return;
    if (qty <= 0) {
      setCart((prev) => prev.filter((c) => c.productId !== productId));
      return;
    }
    if (qty > p.currentStock) {
      setCartError(`Only ${p.currentStock} ${p.unit}(s) of ${p.name} currently in stock.`);
      return;
    }
    setCart((prev) => prev.map((c) => (c.productId === productId ? { ...c, qty } : c)));
  };

  const subtotal = cart.reduce((s, item) => {
    const p = shopProducts.find((x) => x.id === item.productId);
    return s + (p ? p.sellingPrice * item.qty : 0);
  }, 0);
  const parsedDiscountInput = Math.max(0, Number(discountValue) || 0);
  const discountAmount = Math.min(
    subtotal,
    discountType === 'percent'
      ? Math.round(subtotal * (Math.min(100, parsedDiscountInput) / 100) * 100) / 100
      : Math.round(parsedDiscountInput * 100) / 100
  );
  const taxableAmount = Math.max(0, subtotal - discountAmount);
  const taxAmount = Math.round(taxableAmount * taxRate * 100) / 100;
  const totalPayable = Math.round((taxableAmount + taxAmount) * 100) / 100;

  const handleIssue = () => {
    if (cart.length === 0) {
      setCartError('Add at least one item to issue an invoice.');
      return;
    }
    const created = onCreateInvoice({
      customerName: customerName.trim() || 'Walk-in Customer',
      customerPhone: customerPhone.trim(),
      paymentMethod,
      taxRate,
      discountAmount,
      items: cart,
    });
    if (created) {
      setPreviewInvoice(created);
      setCart([]);
      setCustomerName('Walk-in Customer');
      setCustomerPhone('');
      setDiscountValue('0');
      setCartError('');
    }
  };

  const handleHoldBill = () => {
    if (cart.length === 0) return;
    const bill: HeldBill = {
      id: uid('hold'),
      shopId: shop.id,
      label: `${customerName.trim() || 'Walk-in'} (${cart.reduce((s, c) => s + c.qty, 0)} items)`,
      customerName: customerName.trim() || 'Walk-in Customer',
      customerPhone: customerPhone.trim(),
      paymentMethod,
      taxRate,
      discountType,
      discountValue: parsedDiscountInput,
      items: cart,
      savedAt: new Date().toISOString(),
    };
    onSaveHeldBill(bill);
    setCart([]);
    setCustomerName('Walk-in Customer');
    setCustomerPhone('');
    setDiscountValue('0');
    setCartError('');
  };

  const handleResumeHeld = (bill: HeldBill) => {
    setCustomerName(bill.customerName);
    setCustomerPhone(bill.customerPhone);
    setPaymentMethod(bill.paymentMethod);
    setTaxRate(bill.taxRate);
    setDiscountType(bill.discountType);
    setDiscountValue(String(bill.discountValue));
    setCart(bill.items);
    setTab('pos');
    onRemoveHeldBill(bill.id);
  };

  const handleExportCsv = () => {
    downloadCsvFile(
      `smartstock_${shop.code}_invoices.csv`,
      ['Invoice #', 'Issued At', 'Customer', 'Phone', 'Payment', 'Status', 'Subtotal (INR)', 'Discount (INR)', 'Tax (INR)', 'Total (INR)', 'Billed By'],
      filteredInvoices.map((i) => [
        i.invoiceNumber,
        i.issuedAt.slice(0, 10),
        i.customerName,
        i.customerPhone,
        i.paymentMethod,
        i.status,
        i.subtotal.toFixed(2),
        (i.discountAmount || 0).toFixed(2),
        i.taxAmount.toFixed(2),
        i.totalAmount.toFixed(2),
        i.billedBy || '',
      ])
    );
  };

  return (
    <div className="space-y-6">
      <div className="no-print">
        <PageIntro
          meta={`${shop.name} · GST ${shop.gstNumber} · Billed by ${currentUserName}`}
          title="POS Billing & Invoices"
          subtitle="Create GST-ready invoices with quick SKU search, discounts, held draft recovery, credit settlement, and printable receipts."
          actions={
            <>
              <div className="flex items-center p-1 bg-slate-100 rounded-md border border-slate-200">
                <button
                  onClick={() => setTab('pos')}
                  className={`px-3 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                    tab === 'pos' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  New Bill
                </button>
                <button
                  onClick={() => setTab('history')}
                  className={`px-3 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                    tab === 'history' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  History ({shopInvoices.length})
                </button>
              </div>
              <Button variant="secondary" size="sm" onClick={handleExportCsv} disabled={filteredInvoices.length === 0}>
                <Download className="w-3.5 h-3.5" /> CSV
              </Button>
              {previewInvoice && (
                <Button variant="primary" size="sm" onClick={() => window.print()}>
                  <Printer className="w-3.5 h-3.5" /> Print Receipt
                </Button>
              )}
            </>
          }
        />
      </div>

      {/* Billing KPI strip */}
      <div className="no-print">
        <Surface className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <MetricBlock
            label="Collected Revenue"
            value={formatINR(paidTotal, 2)}
            detail={`${shopInvoices.filter((i) => i.status === 'paid').length} paid invoice(s)`}
            tone="positive"
          />
          <MetricBlock
            label="Credit Outstanding"
            value={formatINR(pendingTotal, 2)}
            detail={`${pendingCount} unpaid credit invoice(s)`}
            tone={pendingCount > 0 ? 'warning' : 'neutral'}
          />
          <MetricBlock
            label="Held Draft Bills"
            value={String(shopHeldBills.length)}
            detail="Paused customer carts ready to resume"
          />
        </Surface>
      </div>

      {tab === 'pos' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Quick Product Picker + Held Bills */}
          <div className="lg:col-span-7 space-y-5 no-print">
            {shopHeldBills.length > 0 && (
              <Surface className="p-4">
                <p className="text-xs font-medium text-slate-600 mb-2">
                  Paused Bills ({shopHeldBills.length})
                </p>
                <div className="flex flex-wrap gap-2">
                  {shopHeldBills.map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-md text-xs"
                    >
                      <button
                        onClick={() => handleResumeHeld(b)}
                        className="font-medium text-[#0f5c52] hover:underline cursor-pointer"
                      >
                        Resume: {b.label}
                      </button>
                      <button
                        onClick={() => onRemoveHeldBill(b.id)}
                        aria-label="Discard held bill"
                        className="text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </Surface>
            )}

            <Surface className="overflow-hidden">
              <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && productQuery.trim()) {
                        e.preventDefault();
                        const res = handleBarcodeLookup(productQuery);
                        if (res.matched) {
                          setProductQuery('');
                        } else {
                          setCartError(res.message);
                        }
                      }
                    }}
                    placeholder="Search SKU, barcode, or product (Enter to add)..."
                    className="pl-9"
                  />
                </div>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setCartError('');
                    setScanNotice('');
                    setScannerOpen(true);
                  }}
                >
                  <ScanBarcode className="w-4 h-4" /> Scan Barcode
                </Button>
              </div>
              {scanNotice && (
                <div className="px-4 py-2 bg-emerald-50 border-b border-emerald-200 text-xs text-emerald-800 flex items-center justify-between">
                  <span>{scanNotice}</span>
                  <button
                    type="button"
                    onClick={() => setScanNotice('')}
                    className="text-emerald-700 hover:underline cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {filteredProducts.length === 0 ? (
                <EmptyState
                  title="No matching items"
                  description="Try a different SKU or product name."
                />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:gap-px bg-slate-100">
                  {filteredProducts.map((p) => {
                    const inCart = cart.find((c) => c.productId === p.id)?.qty || 0;
                    const outOfStock = p.currentStock <= 0;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={outOfStock}
                        onClick={() => addOne(p.id)}
                        className="bg-white p-4 text-left hover:bg-[#eaf3f1]/50 transition-colors flex items-start justify-between gap-3 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 leading-snug truncate">
                            {p.name}
                          </p>
                          <p className="text-xs text-slate-500 font-mono mt-0.5 truncate">
                            {p.sku}
                            {p.barcode ? ` · ${p.barcode}` : ''} · {p.currentStock} {p.unit} left
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm font-mono tabular-nums font-semibold text-slate-900">
                            {formatINR(p.sellingPrice)}
                          </p>
                          <StatusText tone={outOfStock ? 'danger' : inCart > 0 ? 'brand' : 'neutral'}>
                            {outOfStock ? 'Out of stock' : inCart > 0 ? `${inCart} in bill` : '+ Add'}
                          </StatusText>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </Surface>
          </div>

          {/* Right: Active Bill Composer */}
          <div className="lg:col-span-5 space-y-5 no-print">
            <Surface className="p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <h2 className="text-base font-semibold text-slate-900">Current Bill</h2>
                {cart.length > 0 && (
                  <button
                    onClick={handleHoldBill}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    <PauseCircle className="w-3.5 h-3.5" /> Hold Bill
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <FieldLabel htmlFor="pos-cust">Customer Name</FieldLabel>
                  <Input
                    id="pos-cust"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="pos-phone">Phone (optional)</FieldLabel>
                  <Input
                    id="pos-phone"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <FieldLabel htmlFor="pos-pay">Payment</FieldLabel>
                  <Select
                    id="pos-pay"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  >
                    <option value="UPI">UPI</option>
                    <option value="Cash">Cash</option>
                    <option value="Card">Card</option>
                    <option value="Credit">Credit</option>
                  </Select>
                </div>
                <div>
                  <FieldLabel htmlFor="pos-gst">GST Rate</FieldLabel>
                  <Select
                    id="pos-gst"
                    value={String(taxRate)}
                    onChange={(e) => setTaxRate(Number(e.target.value))}
                  >
                    <option value="0">0%</option>
                    <option value="0.05">5%</option>
                    <option value="0.12">12%</option>
                    <option value="0.18">18%</option>
                  </Select>
                </div>
                <div>
                  <FieldLabel htmlFor="pos-disc">
                    Discount ({discountType === 'percent' ? '%' : '₹'})
                  </FieldLabel>
                  <div className="flex gap-1">
                    <Input
                      id="pos-disc"
                      type="number"
                      min={0}
                      max={discountType === 'percent' ? 100 : subtotal}
                      step="0.5"
                      value={discountValue}
                      onChange={(e) => setDiscountValue(e.target.value)}
                      className="font-mono tabular-nums px-2"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setDiscountType((t) => (t === 'percent' ? 'flat' : 'percent'))
                      }
                      title="Switch between flat INR and percent discount"
                      className="px-2 text-xs font-mono border border-slate-300 rounded-md bg-slate-50 hover:bg-slate-100 cursor-pointer shrink-0"
                    >
                      {discountType === 'percent' ? '%' : '₹'}
                    </button>
                  </div>
                </div>
              </div>

              {cartError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                  {cartError}
                </p>
              )}

              {cart.length === 0 ? (
                <div className="py-8 text-center border border-dashed border-slate-200 rounded-md text-xs text-slate-500">
                  Click any product on the left to start building the bill.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-md overflow-hidden">
                  {cart.map((item) => {
                    const p = shopProducts.find((x) => x.id === item.productId);
                    if (!p) return null;
                    return (
                      <div key={item.productId} className="px-3 py-2.5 flex items-center justify-between gap-2 bg-white">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-slate-900 truncate">{p.name}</p>
                          <p className="text-[11px] font-mono text-slate-500">
                            {formatINR(p.sellingPrice)} × {item.qty}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setLineQty(item.productId, item.qty - 1)}
                            aria-label="Decrease quantity"
                            className="p-1 rounded border border-slate-200 hover:bg-slate-50 cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="w-7 text-center font-mono text-xs tabular-nums">
                            {item.qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => setLineQty(item.productId, item.qty + 1)}
                            aria-label="Increase quantity"
                            className="p-1 rounded border border-slate-200 hover:bg-slate-50 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                        <p className="w-16 text-right font-mono tabular-nums text-xs font-semibold text-slate-900 shrink-0">
                          {formatINR(p.sellingPrice * item.qty)}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">{formatINR(subtotal, 2)}</span>
                </div>
                {discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount</span>
                    <span className="font-mono tabular-nums">−{formatINR(discountAmount, 2)}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>GST ({Math.round(taxRate * 100)}%)</span>
                  <span className="font-mono tabular-nums">{formatINR(taxAmount, 2)}</span>
                </div>
                <div className="flex justify-between font-bold text-slate-900 text-base pt-2 border-t border-slate-200">
                  <span>Total Payable</span>
                  <span className="font-mono tabular-nums">{formatINR(totalPayable, 2)}</span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={cart.length === 0}
                  onClick={() => {
                    setCart([]);
                    setCartError('');
                  }}
                >
                  Clear
                </Button>
                <Button
                  variant="primary"
                  disabled={cart.length === 0}
                  onClick={handleIssue}
                  className="flex-1"
                >
                  Issue Invoice · {formatINR(totalPayable, 2)}
                </Button>
              </div>
            </Surface>

            {/* Show latest issued receipt quick preview below composer */}
            {previewInvoice && (
              <Surface className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-slate-500">Last selected receipt</p>
                  <p className="text-sm font-mono font-semibold text-slate-900">
                    {previewInvoice.invoiceNumber} · {formatINR(previewInvoice.totalAmount, 2)}
                  </p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => setTab('history')}>
                  View Receipt
                </Button>
              </Surface>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* History table */}
          <Surface className="lg:col-span-6 overflow-hidden no-print">
            <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={invoiceQuery}
                  onChange={(e) => setInvoiceQuery(e.target.value)}
                  placeholder="Search invoice #, customer, or payment..."
                  className="pl-9"
                />
              </div>
              <div className="w-full sm:w-36">
                <Select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | 'paid' | 'pending')}
                >
                  <option value="all">All status</option>
                  <option value="paid">Paid</option>
                  <option value="pending">Credit due</option>
                </Select>
              </div>
            </div>

            {filteredInvoices.length === 0 ? (
              <EmptyState
                title="No invoices match your filter"
                description="Switch to New Bill to issue an invoice or clear your search query."
              />
            ) : (
              <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto clean-scroll">
                {filteredInvoices.map((inv) => {
                  const selected = previewInvoice?.id === inv.id;
                  return (
                    <button
                      key={inv.id}
                      onClick={() => setPreviewInvoice(inv)}
                      className={`w-full text-left px-5 py-3.5 flex items-center justify-between gap-3 cursor-pointer ${
                        selected ? 'bg-[#eaf3f1]' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 font-mono">
                          {inv.invoiceNumber}
                        </p>
                        <p className="text-xs text-slate-500 truncate mt-0.5">
                          {inv.customerName} · {inv.paymentMethod} · {formatDateTime(inv.issuedAt)}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-mono tabular-nums font-semibold text-slate-900">
                          {formatINR(inv.totalAmount, 2)}
                        </p>
                        <StatusText tone={inv.status === 'paid' ? 'positive' : 'warning'}>
                          {inv.status === 'paid' ? 'Paid' : 'Credit due'}
                        </StatusText>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </Surface>

          {/* Printable Tax Invoice */}
          <Surface className="lg:col-span-6 p-6 print-only-full">
            {!previewInvoice ? (
              <EmptyState
                title="Select an invoice to preview"
                description="Click any invoice from history to inspect, settle credit, or print."
              />
            ) : (
              <div className="space-y-5">
                <div className="flex justify-between items-start gap-4 border-b border-slate-200 pb-4">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">{shop.name}</h2>
                    <p className="text-xs text-slate-600 mt-0.5">{shop.address}</p>
                    <p className="text-xs text-slate-600">
                      {shop.city}, {shop.state} · {shop.phone}
                    </p>
                    <p className="text-xs font-mono text-slate-500 mt-1">
                      GSTIN: {shop.gstNumber}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-medium text-slate-500">Tax Invoice</p>
                    <p className="text-base font-mono font-semibold text-slate-900 mt-0.5">
                      {previewInvoice.invoiceNumber}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {formatDateTime(previewInvoice.issuedAt)}
                    </p>
                  </div>
                </div>

                <div className="flex justify-between text-xs">
                  <div>
                    <p className="text-slate-500">Billed To</p>
                    <p className="font-medium text-slate-900 mt-0.5">
                      {previewInvoice.customerName}
                    </p>
                    {previewInvoice.customerPhone && (
                      <p className="text-slate-600">{previewInvoice.customerPhone}</p>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="text-slate-500">Payment Mode</p>
                    <p className="font-medium text-slate-900 mt-0.5">
                      {previewInvoice.paymentMethod} ·{' '}
                      {previewInvoice.status === 'paid' ? 'Paid' : 'Credit Due'}
                    </p>
                    {previewInvoice.billedBy && (
                      <p className="text-slate-500 mt-0.5">By {previewInvoice.billedBy}</p>
                    )}
                  </div>
                </div>

                <table className="w-full text-xs border-t border-b border-slate-200">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="text-left font-medium py-2 px-2">Item</th>
                      <th className="text-right font-medium py-2 px-2">Qty</th>
                      <th className="text-right font-medium py-2 px-2">Rate</th>
                      <th className="text-right font-medium py-2 px-2">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {previewInvoice.lines.map((l) => (
                      <tr key={l.productId}>
                        <td className="py-2.5 px-2 text-slate-900">
                          {l.productName}{' '}
                          <span className="text-slate-400 font-mono">{l.sku}</span>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700">
                          {l.qty}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700">
                          {formatINR(l.unitPrice, 2)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-900 font-medium">
                          {formatINR(l.lineTotal, 2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="flex justify-end">
                  <div className="w-60 space-y-1.5 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal</span>
                      <span className="font-mono tabular-nums">
                        {formatINR(previewInvoice.subtotal, 2)}
                      </span>
                    </div>
                    {(previewInvoice.discountAmount || 0) > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>Discount</span>
                        <span className="font-mono tabular-nums">
                          −{formatINR(previewInvoice.discountAmount || 0, 2)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-slate-600">
                      <span>GST ({Math.round(previewInvoice.taxRate * 100)}%)</span>
                      <span className="font-mono tabular-nums">
                        {formatINR(previewInvoice.taxAmount, 2)}
                      </span>
                    </div>
                    <div className="flex justify-between text-sm font-bold text-slate-900 pt-1.5 border-t border-slate-200">
                      <span>Grand Total</span>
                      <span className="font-mono tabular-nums">
                        {formatINR(previewInvoice.totalAmount, 2)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Settle Credit Due bar */}
                {previewInvoice.status === 'pending' && (
                  <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
                    <div className="text-xs text-amber-800">
                      Credit payment pending settlement.
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={settleMethod}
                        onChange={(e) => setSettleMethod(e.target.value as PaymentMethod)}
                        className="text-xs border border-slate-300 rounded-md px-2 py-1.5 bg-white"
                      >
                        <option value="UPI">UPI</option>
                        <option value="Cash">Cash</option>
                        <option value="Card">Card</option>
                      </select>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => onSettleInvoice(previewInvoice.id, settleMethod)}
                      >
                        Mark Paid
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </Surface>
        </div>
      )}

      {/* Hidden print-only invoice so Print Receipt works directly from the New Bill tab too */}
      {tab === 'pos' && previewInvoice && (
        <div className="hidden print:block print-only-full p-6 space-y-5">
          <div className="flex justify-between items-start gap-4 border-b border-slate-300 pb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">{shop.name}</h2>
              <p className="text-xs text-slate-600 mt-0.5">{shop.address}</p>
              <p className="text-xs text-slate-600">
                {shop.city}, {shop.state} · {shop.phone}
              </p>
              <p className="text-xs font-mono text-slate-600 mt-1">
                GSTIN: {shop.gstNumber}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs font-medium text-slate-500">Tax Invoice</p>
              <p className="text-base font-mono font-semibold text-slate-900 mt-0.5">
                {previewInvoice.invoiceNumber}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                {formatDateTime(previewInvoice.issuedAt)}
              </p>
            </div>
          </div>

          <div className="flex justify-between text-xs">
            <div>
              <p className="text-slate-500">Billed To</p>
              <p className="font-medium text-slate-900 mt-0.5">
                {previewInvoice.customerName}
              </p>
              {previewInvoice.customerPhone && (
                <p className="text-slate-600">{previewInvoice.customerPhone}</p>
              )}
            </div>
            <div className="text-right">
              <p className="text-slate-500">Payment Mode</p>
              <p className="font-medium text-slate-900 mt-0.5">
                {previewInvoice.paymentMethod} ·{' '}
                {previewInvoice.status === 'paid' ? 'Paid' : 'Credit Due'}
              </p>
              {previewInvoice.billedBy && (
                <p className="text-slate-500 mt-0.5">By {previewInvoice.billedBy}</p>
              )}
            </div>
          </div>

          <table className="w-full text-xs border-t border-b border-slate-300">
            <thead>
              <tr>
                <th className="text-left font-medium py-2 px-2">Item</th>
                <th className="text-right font-medium py-2 px-2">Qty</th>
                <th className="text-right font-medium py-2 px-2">Rate</th>
                <th className="text-right font-medium py-2 px-2">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {previewInvoice.lines.map((l) => (
                <tr key={l.productId}>
                  <td className="py-2 px-2 text-slate-900">
                    {l.productName} <span className="text-slate-500 font-mono">{l.sku}</span>
                  </td>
                  <td className="py-2 px-2 text-right font-mono tabular-nums">{l.qty}</td>
                  <td className="py-2 px-2 text-right font-mono tabular-nums">
                    {formatINR(l.unitPrice, 2)}
                  </td>
                  <td className="py-2 px-2 text-right font-mono tabular-nums font-medium">
                    {formatINR(l.lineTotal, 2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex justify-end">
            <div className="w-60 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">{formatINR(previewInvoice.subtotal, 2)}</span>
              </div>
              {(previewInvoice.discountAmount || 0) > 0 && (
                <div className="flex justify-between">
                  <span>Discount</span>
                  <span className="font-mono tabular-nums">
                    −{formatINR(previewInvoice.discountAmount || 0, 2)}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span>GST ({Math.round(previewInvoice.taxRate * 100)}%)</span>
                <span className="font-mono tabular-nums">{formatINR(previewInvoice.taxAmount, 2)}</span>
              </div>
              <div className="flex justify-between text-sm font-bold pt-1.5 border-t border-slate-300">
                <span>Grand Total</span>
                <span className="font-mono tabular-nums">{formatINR(previewInvoice.totalAmount, 2)}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      <BarcodeScannerModal
        open={scannerOpen}
        title="Scan Barcode to Add to Bill"
        subtitle={`Shop: ${shop.name} · Supports camera, photo upload, or USB scanner`}
        continuousDefault={true}
        onClose={() => setScannerOpen(false)}
        onCodeDetected={handleBarcodeLookup}
      />
    </div>
  );
}
