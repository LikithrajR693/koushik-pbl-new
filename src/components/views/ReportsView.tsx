import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, Printer } from 'lucide-react';
import type { Invoice, Product, PurchaseOrder, Shop } from '../../types/domain';
import { addDays, downloadCsvFile, formatINR, formatShortDate } from '../../lib/utils';
import {
  Button,
  EmptyState,
  FieldLabel,
  Input,
  MetricBlock,
  PageIntro,
  Surface,
} from '../ui/Primitives';

type ReportRangePreset = 'daily' | 'weekly' | 'monthly' | 'custom';

export function ReportsView({
  shop,
  products,
  invoices,
  purchaseOrders,
  referenceDate,
  onExportSuccess,
}: {
  shop: Shop;
  products: Product[];
  invoices: Invoice[];
  purchaseOrders: PurchaseOrder[];
  referenceDate: string;
  onExportSuccess: (filename: string) => void;
}) {
  const [preset, setPreset] = useState<ReportRangePreset>('monthly');
  const [customStart, setCustomStart] = useState(addDays(referenceDate, -29));
  const [customEnd, setCustomEnd] = useState(referenceDate);

  const { startDate, endDate, invalidRange } = useMemo(() => {
    if (preset === 'daily') return { startDate: referenceDate, endDate: referenceDate, invalidRange: false };
    if (preset === 'weekly') return { startDate: addDays(referenceDate, -6), endDate: referenceDate, invalidRange: false };
    if (preset === 'monthly') return { startDate: addDays(referenceDate, -29), endDate: referenceDate, invalidRange: false };
    return {
      startDate: customStart,
      endDate: customEnd,
      invalidRange: !customStart || !customEnd || customEnd < customStart,
    };
  }, [preset, referenceDate, customStart, customEnd]);

  const filteredInvoices = useMemo(() => {
    if (invalidRange) return [];
    return invoices.filter((inv) => {
      if (inv.shopId !== shop.id) return false;
      const d = inv.issuedAt.slice(0, 10);
      return d >= startDate && d <= endDate;
    });
  }, [invoices, shop.id, startDate, endDate, invalidRange]);

  const filteredPOs = useMemo(() => {
    if (invalidRange) return [];
    return purchaseOrders.filter((po) => {
      if (po.shopId !== shop.id) return false;
      const d = po.createdAt.slice(0, 10);
      return d >= startDate && d <= endDate;
    });
  }, [purchaseOrders, shop.id, startDate, endDate, invalidRange]);

  // Exact financial aggregates using point-in-time historical COGS captured on each invoice line.
  const salesSubtotal = filteredInvoices.reduce((s, i) => s + i.subtotal, 0);
  const totalDiscounts = filteredInvoices.reduce((s, i) => s + (i.discountAmount || 0), 0);
  const salesTax = filteredInvoices.reduce((s, i) => s + i.taxAmount, 0);
  const salesTotal = filteredInvoices.reduce((s, i) => s + i.totalAmount, 0);
  const historicalCogs = filteredInvoices.reduce((s, i) => s + i.cogsTotal, 0);
  const grossProfit = salesSubtotal - totalDiscounts - historicalCogs;
  const purchaseExpenditure = filteredPOs.reduce((s, po) => s + po.totalAmount, 0);

  // Current inventory valuation (kept explicitly separate from historical COGS!)
  const currentInventoryValuation = useMemo(
    () =>
      products
        .filter((p) => p.shopId === shop.id)
        .reduce((s, p) => s + p.currentStock * p.unitCost, 0),
    [products, shop.id]
  );

  // Payment breakdown
  const paymentBreakdown = useMemo(() => {
    const map: Record<string, { method: string; count: number; amount: number }> = {};
    for (const inv of filteredInvoices) {
      if (!map[inv.paymentMethod]) {
        map[inv.paymentMethod] = { method: inv.paymentMethod, count: 0, amount: 0 };
      }
      map[inv.paymentMethod].count += 1;
      map[inv.paymentMethod].amount += inv.totalAmount;
    }
    return Object.values(map).sort((a, b) => b.amount - a.amount);
  }, [filteredInvoices]);

  // Top products
  const topProducts = useMemo(() => {
    const map: Record<string, { sku: string; name: string; qty: number; revenue: number; cogs: number }> = {};
    for (const inv of filteredInvoices) {
      for (const l of inv.lines) {
        if (!map[l.sku]) {
          map[l.sku] = { sku: l.sku, name: l.productName, qty: 0, revenue: 0, cogs: 0 };
        }
        map[l.sku].qty += l.qty;
        map[l.sku].revenue += l.lineTotal;
        map[l.sku].cogs += l.unitCostAtSale * l.qty;
      }
    }
    return Object.values(map).sort((a, b) => b.revenue - a.revenue);
  }, [filteredInvoices]);

  // Supplier aggregates
  const supplierAggregates = useMemo(() => {
    const map: Record<string, { supplierName: string; poCount: number; totalSpend: number; unitsOrdered: number }> = {};
    for (const po of filteredPOs) {
      if (!map[po.supplierId]) {
        map[po.supplierId] = {
          supplierName: po.supplierName,
          poCount: 0,
          totalSpend: 0,
          unitsOrdered: 0,
        };
      }
      map[po.supplierId].poCount += 1;
      map[po.supplierId].totalSpend += po.totalAmount;
      map[po.supplierId].unitsOrdered += po.lines.reduce((s, l) => s + l.orderedQty, 0);
    }
    return Object.values(map).sort((a, b) => b.totalSpend - a.totalSpend);
  }, [filteredPOs]);

  const handleExportSalesCsv = () => {
    const filename = `smartstock_${shop.code}_sales_${startDate}_to_${endDate}.csv`;
    downloadCsvFile(
      filename,
      ['Invoice Number', 'Issued Date', 'Customer Name', 'Payment Method', 'Subtotal (INR)', 'Discount (INR)', 'Tax (INR)', 'Total (INR)', 'Historical COGS (INR)', 'Gross Profit (INR)'],
      filteredInvoices.map((i) => {
        const disc = i.discountAmount || 0;
        return [
          i.invoiceNumber,
          i.issuedAt.slice(0, 10),
          i.customerName, // formula-injection sanitized automatically by sanitizeCsvCell
          i.paymentMethod,
          i.subtotal.toFixed(2),
          disc.toFixed(2),
          i.taxAmount.toFixed(2),
          i.totalAmount.toFixed(2),
          i.cogsTotal.toFixed(2),
          (i.subtotal - disc - i.cogsTotal).toFixed(2),
        ];
      })
    );
    onExportSuccess(filename);
  };

  const handleExportPurchasesCsv = () => {
    const filename = `smartstock_${shop.code}_purchases_${startDate}_to_${endDate}.csv`;
    downloadCsvFile(
      filename,
      ['PO Number', 'Created Date', 'Supplier', 'Status', 'Source', 'Total Amount (INR)'],
      filteredPOs.map((po) => [
        po.poNumber,
        po.createdAt.slice(0, 10),
        po.supplierName,
        po.status,
        po.source,
        po.totalAmount.toFixed(2),
      ])
    );
    onExportSuccess(filename);
  };

  return (
    <div className="space-y-6">
      <div className="no-print">
        <PageIntro
          meta={`Phase 5 · ${shop.name} · Formula-injection-safe CSV & Print`}
          title="Reports & Export"
          subtitle="Verify sales totals, payment breakdowns, top products, and supplier expenditure across Daily, Weekly, Monthly, or Custom ranges. Historical COGS uses cost captured at sale time — separate from current inventory valuation."
          actions={
            <>
              <Button variant="secondary" size="sm" onClick={handleExportPurchasesCsv} disabled={invalidRange}>
                <Download className="w-3.5 h-3.5" /> Purchases CSV
              </Button>
              <Button variant="secondary" size="sm" onClick={handleExportSalesCsv} disabled={invalidRange}>
                <Download className="w-3.5 h-3.5" /> Sales CSV
              </Button>
              <Button variant="primary" size="sm" onClick={() => window.print()}>
                <Printer className="w-3.5 h-3.5" /> Print Report
              </Button>
            </>
          }
        />
      </div>

      {/* Date range selector */}
      <Surface className="p-4 flex flex-col md:flex-row md:items-end justify-between gap-4 no-print">
        <div className="flex items-center p-1 bg-slate-100 rounded-md border border-slate-200 w-fit">
          {(['daily', 'weekly', 'monthly', 'custom'] as const).map((p) => (
            <button
              key={p}
              onClick={() => setPreset(p)}
              className={`px-3 py-1.5 text-xs font-medium rounded capitalize cursor-pointer ${
                preset === p ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              {p}
            </button>
          ))}
        </div>

        {preset === 'custom' ? (
          <div className="flex items-end gap-3 flex-wrap">
            <div>
              <FieldLabel htmlFor="rep-start">Start Date</FieldLabel>
              <Input
                id="rep-start"
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel htmlFor="rep-end">End Date</FieldLabel>
              <Input
                id="rep-end"
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
              />
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-500 font-mono">
            Range: {formatShortDate(startDate)} – {formatShortDate(endDate)}
          </p>
        )}
      </Surface>

      {invalidRange ? (
        <Surface className="px-5 py-6 bg-red-50 border-red-200 text-sm text-red-800">
          Invalid date range: end date must be on or after the start date.
        </Surface>
      ) : (
        <div className="space-y-6 print-only-full">
          {/* Print heading */}
          <div className="hidden print:block border-b border-slate-300 pb-3">
            <h1 className="text-xl font-bold text-slate-900">
              {shop.name} — Financial & Inventory Report
            </h1>
            <p className="text-xs text-slate-600">
              Period: {formatShortDate(startDate)} to {formatShortDate(endDate)}
            </p>
          </div>

          <Surface className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            <MetricBlock
              label="Invoiced Sales (incl. Tax)"
              value={formatINR(salesTotal, 2)}
              detail={`${filteredInvoices.length} invoice(s) · Tax ${formatINR(salesTax, 2)}`}
            />
            <MetricBlock
              label="Historical Gross Profit"
              value={formatINR(grossProfit, 2)}
              detail={
                totalDiscounts > 0
                  ? `Ex-tax ${formatINR(salesSubtotal)} − Disc ${formatINR(totalDiscounts)} − COGS ${formatINR(historicalCogs)}`
                  : `Ex-tax revenue ${formatINR(salesSubtotal)} − COGS ${formatINR(historicalCogs)}`
              }
              tone={grossProfit >= 0 ? 'positive' : 'danger'}
            />
            <MetricBlock
              label="Purchase Expenditure"
              value={formatINR(purchaseExpenditure)}
              detail={`${filteredPOs.length} purchase order(s) in range`}
            />
            <MetricBlock
              label="Current Stock Valuation"
              value={formatINR(currentInventoryValuation)}
              detail="Balance-sheet snapshot (not historical COGS)"
            />
          </Surface>

          {/* Payment breakdown + top products */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Surface className="lg:col-span-5 p-5">
              <h2 className="text-base font-semibold text-slate-900 mb-1">
                Payment Method Breakdown
              </h2>
              <p className="text-xs text-slate-500 mb-4">
                Billed amounts grouped by tender mode
              </p>
              {paymentBreakdown.length === 0 ? (
                <EmptyState
                  title="No sales in selected range"
                  description="Try expanding to Monthly or a wider Custom range."
                />
              ) : (
                <>
                  <div className="h-[190px] w-full mb-4">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={paymentBreakdown}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis dataKey="method" tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} width={44} />
                        <Tooltip formatter={(v: unknown) => [formatINR(Number(v), 2), 'Amount']} />
                        <Bar dataKey="amount" fill="#0f5c52" radius={[3, 3, 0, 0]} barSize={32} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="divide-y divide-slate-100 text-xs">
                    {paymentBreakdown.map((pm) => (
                      <div key={pm.method} className="py-2 flex justify-between">
                        <span className="font-medium text-slate-800">
                          {pm.method} ({pm.count} inv)
                        </span>
                        <span className="font-mono tabular-nums text-slate-900">
                          {formatINR(pm.amount, 2)}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </Surface>

            <Surface className="lg:col-span-7 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">
                  Top Products by Revenue
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Margin reflects point-in-time cost captured on invoice line items
                </p>
              </div>
              {topProducts.length === 0 ? (
                <EmptyState
                  title="No product sales in period"
                  description="Issue invoices or widen the selected date range."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="text-left font-medium px-5 py-2.5">Product</th>
                        <th className="text-right font-medium px-3 py-2.5">Qty Sold</th>
                        <th className="text-right font-medium px-3 py-2.5">Revenue</th>
                        <th className="text-right font-medium px-5 py-2.5">Gross Margin</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {topProducts.map((tp) => {
                        const gp = tp.revenue - tp.cogs;
                        const pct = tp.revenue > 0 ? (gp / tp.revenue) * 100 : 0;
                        return (
                          <tr key={tp.sku}>
                            <td className="px-5 py-3">
                              <p className="font-medium text-slate-900">{tp.name}</p>
                              <p className="text-xs text-slate-500 font-mono">{tp.sku}</p>
                            </td>
                            <td className="text-right px-3 py-3 font-mono tabular-nums text-slate-700">
                              {tp.qty}
                            </td>
                            <td className="text-right px-3 py-3 font-mono tabular-nums text-slate-900">
                              {formatINR(tp.revenue)}
                            </td>
                            <td className="text-right px-5 py-3 font-mono tabular-nums text-emerald-700">
                              {formatINR(gp)} ({pct.toFixed(1)}%)
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Surface>
          </div>

          {/* Supplier aggregates */}
          <Surface className="overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                Supplier Purchase Aggregates
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Purchase expenditure and order counts grouped by supplier in selected range
              </p>
            </div>
            {supplierAggregates.length === 0 ? (
              <p className="px-5 py-6 text-xs text-slate-500">
                No purchase orders created during this date range.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="text-left font-medium px-5 py-2.5">Supplier</th>
                      <th className="text-right font-medium px-3 py-2.5">PO Count</th>
                      <th className="text-right font-medium px-3 py-2.5">Units Ordered</th>
                      <th className="text-right font-medium px-5 py-2.5">Total Expenditure</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {supplierAggregates.map((sa) => (
                      <tr key={sa.supplierName}>
                        <td className="px-5 py-3 font-medium text-slate-900">
                          {sa.supplierName}
                        </td>
                        <td className="text-right px-3 py-3 font-mono tabular-nums text-slate-700">
                          {sa.poCount}
                        </td>
                        <td className="text-right px-3 py-3 font-mono tabular-nums text-slate-700">
                          {sa.unitsOrdered}
                        </td>
                        <td className="text-right px-5 py-3 font-mono tabular-nums text-slate-900 font-medium">
                          {formatINR(sa.totalSpend)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Surface>
        </div>
      )}
    </div>
  );
}
