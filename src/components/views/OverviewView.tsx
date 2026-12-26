import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight } from 'lucide-react';
import type {
  FestivalEvent,
  Invoice,
  NavSection,
  Product,
  PurchaseOrder,
  Shop,
  Supplier,
} from '../../types/domain';
import { analyzeFestivalsForShop, getOnOrderByProduct } from '../../lib/engines';
import { addDays, formatINR, formatNumber, formatShortDate } from '../../lib/utils';
import { Button, MetricBlock, PageIntro, StatusText, Surface } from '../ui/Primitives';

export function OverviewView({
  shop,
  products,
  suppliers,
  purchaseOrders,
  invoices,
  festivals,
  referenceDate,
  onNavigate,
}: {
  shop: Shop;
  products: Product[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  invoices: Invoice[];
  festivals: FestivalEvent[];
  referenceDate: string;
  onNavigate: (section: NavSection) => void;
}) {
  const [rangeDays, setRangeDays] = useState<7 | 30 | 60>(30);

  const shopProducts = useMemo(
    () => products.filter((p) => p.shopId === shop.id),
    [products, shop.id]
  );
  const shopInvoices = useMemo(
    () => invoices.filter((i) => i.shopId === shop.id),
    [invoices, shop.id]
  );
  const shopPOs = useMemo(
    () => purchaseOrders.filter((po) => po.shopId === shop.id),
    [purchaseOrders, shop.id]
  );
  const onOrderMap = useMemo(
    () => getOnOrderByProduct(purchaseOrders, shop.id),
    [purchaseOrders, shop.id]
  );

  const cutoffDate = addDays(referenceDate, -(rangeDays - 1));

  // Aggregate daily unit sales & estimated retail revenue from product daily series
  const dailyChartData = useMemo(() => {
    const byDate: Record<string, { date: string; units: number; revenue: number }> = {};
    for (const p of shopProducts) {
      for (const pt of p.dailySales) {
        if (pt.date < cutoffDate) continue;
        if (!byDate[pt.date]) {
          byDate[pt.date] = { date: pt.date, units: 0, revenue: 0 };
        }
        byDate[pt.date].units += pt.qty;
        byDate[pt.date].revenue += pt.qty * p.sellingPrice;
      }
    }
    return Object.values(byDate)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => ({
        ...d,
        label: formatShortDate(d.date).replace(/ \d{4}$/, ''),
      }));
  }, [shopProducts, cutoffDate]);

  const categoryChartData = useMemo(() => {
    const byCat: Record<string, number> = {};
    for (const p of shopProducts) {
      const qty = p.dailySales
        .filter((d) => d.date >= cutoffDate)
        .reduce((s, d) => s + d.qty, 0);
      byCat[p.category] = (byCat[p.category] || 0) + qty * p.sellingPrice;
    }
    return Object.entries(byCat)
      .map(([category, revenue]) => ({
        category: category.replace(' & ', ' / '),
        revenue: Math.round(revenue),
      }))
      .sort((a, b) => b.revenue - a.revenue);
  }, [shopProducts, cutoffDate]);

  const totalRangeRevenue = dailyChartData.reduce((s, d) => s + d.revenue, 0);
  const totalRangeUnits = dailyChartData.reduce((s, d) => s + d.units, 0);
  const stockValuation = shopProducts.reduce(
    (s, p) => s + p.currentStock * p.unitCost,
    0
  );
  const lowStockItems = shopProducts
    .filter((p) => p.currentStock < p.reorderLevel)
    .sort(
      (a, b) =>
        a.currentStock / Math.max(1, a.reorderLevel) -
        b.currentStock / Math.max(1, b.reorderLevel)
    );
  const openPOs = shopPOs.filter(
    (po) => po.status === 'ordered' || po.status === 'partially_received'
  );
  const openPOValue = openPOs.reduce((s, po) => {
    const rem = po.lines.reduce(
      (ls, l) => ls + Math.max(0, l.orderedQty - l.receivedQty) * l.unitCost,
      0
    );
    return s + rem;
  }, 0);
  const invoicedRevenue = shopInvoices
    .filter((i) => i.issuedAt.slice(0, 10) >= cutoffDate)
    .reduce((s, i) => s + i.totalAmount, 0);

  const upcomingFestivals = useMemo(
    () =>
      analyzeFestivalsForShop(
        festivals,
        shop,
        products,
        suppliers,
        purchaseOrders,
        referenceDate
      ).filter((fa) => fa.isApplicableToShop && fa.daysUntilStart >= -2 && fa.daysUntilStart <= 60),
    [festivals, shop, products, suppliers, purchaseOrders, referenceDate]
  );

  return (
    <div className="space-y-6">
      <PageIntro
        meta={`${shop.name} · ${shop.locality}, ${shop.city} · Reference data active`}
        title="Operations Overview"
        subtitle="Unified view of daily demand, inventory valuation, open purchase orders, and upcoming regional festivals isolated to the active shop."
        actions={
          <>
            <div className="flex items-center p-1 bg-slate-100 rounded-md border border-slate-200">
              {([7, 30, 60] as const).map((d) => (
                <button
                  key={d}
                  onClick={() => setRangeDays(d)}
                  className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer transition-colors ${
                    rangeDays === d
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {d}D
                </button>
              ))}
            </div>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('markets')}>
              Live Market Prices
            </Button>
            <Button variant="primary" size="sm" onClick={() => onNavigate('capi')}>
              Run CAPI Plan
            </Button>
          </>
        }
      />

      {/* Primary KPI strip — single elevated flat surface with hairline dividers */}
      <Surface className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <MetricBlock
          label={`Demand Value (${rangeDays}d)`}
          value={formatINR(totalRangeRevenue)}
          detail={`${formatNumber(totalRangeUnits)} units sold · ${formatINR(invoicedRevenue)} billed`}
        />
        <MetricBlock
          label="Inventory Valuation"
          value={formatINR(stockValuation)}
          detail={`${shopProducts.length} active SKUs at current unit cost`}
        />
        <MetricBlock
          label="Below Reorder Point"
          value={String(lowStockItems.length)}
          detail={
            lowStockItems.length > 0
              ? `${lowStockItems.filter((p) => (onOrderMap[p.id] || 0) === 0).length} have zero units on order`
              : 'All SKUs above reorder threshold'
          }
          tone={lowStockItems.length > 0 ? 'warning' : 'positive'}
        />
        <MetricBlock
          label="Open Purchase Orders"
          value={String(openPOs.length)}
          detail={`${formatINR(openPOValue)} remaining to receive`}
        />
      </Surface>

      {/* Main charts row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Surface className="lg:col-span-2 p-5">
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Daily Retail Demand Trend
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Last {rangeDays} days · Computed from persisted shop-level daily sales history
              </p>
            </div>
            <button
              onClick={() => onNavigate('forecasting')}
              className="text-xs font-medium text-[#0f5c52] hover:underline flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              View Forecasts <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailyChartData} margin={{ top: 6, right: 8, left: 4, bottom: 0 }}>
                <defs>
                  <linearGradient id="revFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0f5c52" stopOpacity={0.14} />
                    <stop offset="95%" stopColor="#0f5c52" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={24}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `₹${Math.round(v / 1000)}k`}
                  width={48}
                />
                <Tooltip
                  formatter={(value: unknown) => [formatINR(Number(value)), 'Est. Demand Value']}
                  contentStyle={{
                    borderRadius: 6,
                    border: '1px solid #e2e8f0',
                    fontSize: 12,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  stroke="#0f5c52"
                  strokeWidth={2}
                  fill="url(#revFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Surface>

        <Surface className="p-5 flex flex-col">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900">
              Revenue by Category
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {rangeDays}-day cumulative sales mix
            </p>
          </div>
          <div className="h-[260px] w-full flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={categoryChartData}
                layout="vertical"
                margin={{ top: 0, right: 12, left: 4, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis
                  type="number"
                  tick={{ fontSize: 10, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `₹${Math.round(v / 1000)}k`}
                />
                <YAxis
                  type="category"
                  dataKey="category"
                  width={108}
                  tick={{ fontSize: 11, fill: '#334155' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value: unknown) => [formatINR(Number(value)), 'Demand Value']}
                  contentStyle={{
                    borderRadius: 6,
                    border: '1px solid #e2e8f0',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="revenue" fill="#1e293b" radius={[0, 3, 3, 0]} barSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Surface>
      </div>

      {/* Bottom operational split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Surface className="overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Low-Stock Watchlist
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Current stock vs reorder level (including open PO quantities)
              </p>
            </div>
            <button
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-[#0f5c52] hover:underline whitespace-nowrap cursor-pointer"
            >
              Manage Stock
            </button>
          </div>
          {lowStockItems.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">
              No SKUs are currently below reorder threshold.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left font-medium px-5 py-2.5">Product</th>
                    <th className="text-right font-medium px-3 py-2.5">On Hand</th>
                    <th className="text-right font-medium px-3 py-2.5">On Order</th>
                    <th className="text-right font-medium px-5 py-2.5">Reorder</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lowStockItems.slice(0, 6).map((p) => {
                    const onOrder = onOrderMap[p.id] || 0;
                    const covered = p.currentStock + onOrder >= p.reorderLevel;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3">
                          <p className="font-medium text-slate-900">{p.name}</p>
                          <p className="text-xs text-slate-500 font-mono">
                            {p.sku} · {p.category}
                          </p>
                        </td>
                        <td className="text-right px-3 py-3 font-mono tabular-nums text-red-700 font-medium">
                          {p.currentStock}
                        </td>
                        <td className="text-right px-3 py-3 font-mono tabular-nums text-slate-700">
                          {onOrder}
                        </td>
                        <td className="text-right px-5 py-3">
                          <div className="font-mono tabular-nums text-slate-700">
                            {p.reorderLevel}
                          </div>
                          <StatusText tone={covered ? 'positive' : 'warning'}>
                            {covered ? 'Covered by PO' : 'Needs order'}
                          </StatusText>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Surface>

        <Surface className="overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Upcoming Regional Festivals
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Matched to {shop.regions.join(', ')}
              </p>
            </div>
            <button
              onClick={() => onNavigate('festivals')}
              className="text-xs font-medium text-[#0f5c52] hover:underline whitespace-nowrap cursor-pointer"
            >
              Open Intelligence
            </button>
          </div>
          {upcomingFestivals.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">
              No applicable festivals scheduled in the next 60 days.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {upcomingFestivals.map((fa) => (
                <div key={fa.festival.id} className="px-5 py-3.5 hover:bg-slate-50/70">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900">
                        {fa.festival.name}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {formatShortDate(fa.festival.startDate)} – {formatShortDate(fa.festival.endDate)} · {fa.festival.region}
                      </p>
                    </div>
                    <StatusText
                      tone={
                        fa.overallConfidence === 'high'
                          ? 'positive'
                          : fa.overallConfidence === 'moderate'
                            ? 'brand'
                            : 'warning'
                      }
                    >
                      {fa.daysUntilStart <= 0
                        ? 'Active now'
                        : `In ${fa.daysUntilStart}d`}
                    </StatusText>
                  </div>
                  <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                    {fa.overallConfidence === 'insufficient_evidence'
                      ? 'Insufficient historical evidence — uplift is not predicted yet.'
                      : `${fa.evidenceRecordCount} comparable historical observation(s) available for procurement timing.`}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Surface>
      </div>
    </div>
  );
}
