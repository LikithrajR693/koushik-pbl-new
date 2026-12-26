import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, ShoppingBag } from 'lucide-react';
import type {
  FestivalEvent,
  MarketLocation,
  MarketPriceObservation,
  NavSection,
  Product,
  PurchaseOrder,
  Shop,
  Supplier,
  UserRole,
} from '../../types/domain';
import { computeCapiPlan } from '../../lib/engines';
import { formatINR, formatNumber } from '../../lib/utils';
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

export function CapiView({
  shop,
  role,
  products,
  suppliers,
  purchaseOrders,
  festivals,
  markets,
  marketPrices,
  selectedMarketId,
  budget,
  referenceDate,
  onBudgetChange,
  onCreatePurchaseOrdersFromPlan,
  onNavigate,
}: {
  shop: Shop;
  role: UserRole;
  products: Product[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  festivals: FestivalEvent[];
  markets: MarketLocation[];
  marketPrices: MarketPriceObservation[];
  selectedMarketId: string;
  budget: number;
  referenceDate: string;
  onBudgetChange: (budget: number) => void;
  onCreatePurchaseOrdersFromPlan: (
    selections: {
      productId: string;
      sku: string;
      productName: string;
      unit: string;
      qty: number;
      unitCost: number;
      supplierId: string;
      supplierName: string;
      leadTimeDays: number;
    }[]
  ) => void;
  onNavigate: (section: NavSection) => void;
}) {
  const [horizonDays, setHorizonDays] = useState(14);
  const [expandedSku, setExpandedSku] = useState<string | null>(null);
  const [qtyOverrides, setQtyOverrides] = useState<Record<string, number>>({});
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});

  const canCreatePO = role !== 'cashier';

  const plan = useMemo(
    () =>
      computeCapiPlan({
        shop,
        products,
        suppliers,
        purchaseOrders,
        festivals,
        markets,
        marketPrices,
        selectedMarketId,
        budget,
        referenceDate,
        horizonDays,
      }),
    [
      shop,
      products,
      suppliers,
      purchaseOrders,
      festivals,
      markets,
      marketPrices,
      selectedMarketId,
      budget,
      referenceDate,
      horizonDays,
    ]
  );

  // Sync default selections whenever budget/horizon/shop changes
  useEffect(() => {
    const nextSel: Record<string, boolean> = {};
    const nextOverrides: Record<string, number> = {};
    for (const item of plan.recommendations) {
      if (item.allocatedQty > 0 && item.supplierId) {
        nextSel[item.productId] = true;
        nextOverrides[item.productId] = item.allocatedQty;
      } else {
        nextSel[item.productId] = false;
        nextOverrides[item.productId] = item.rawRecommendedQty;
      }
    }
    setSelectedIds(nextSel);
    setQtyOverrides(nextOverrides);
  }, [shop.id, budget, horizonDays, plan.recommendations.length, purchaseOrders.length]);

  const effectiveSelections = useMemo(() => {
    return plan.recommendations
      .filter((r) => selectedIds[r.productId] && r.supplierId)
      .map((r) => {
        const qty = Math.max(0, Math.floor(qtyOverrides[r.productId] ?? r.allocatedQty));
        return {
          productId: r.productId,
          sku: r.sku,
          productName: r.productName,
          unit: r.unit,
          qty,
          unitCost: r.unitCost,
          supplierId: r.supplierId,
          supplierName: r.supplierName,
          leadTimeDays: r.supplierLeadTimeDays,
          lineTotal: qty * r.unitCost,
        };
      })
      .filter((s) => s.qty > 0);
  }, [plan.recommendations, selectedIds, qtyOverrides]);

  const selectedSpend = effectiveSelections.reduce((s, item) => s + item.lineTotal, 0);
  const exceedsBudget = selectedSpend > budget;

  const groupedSuppliersCount = new Set(effectiveSelections.map((s) => s.supplierId)).size;

  const handleConvertToPOs = () => {
    if (effectiveSelections.length === 0 || exceedsBudget) return;
    onCreatePurchaseOrdersFromPlan(effectiveSelections);
  };

  return (
    <div className="space-y-6">
      <PageIntro
        meta={`Phase 3 · ${shop.name} · Budget-aware procurement optimizer`}
        title="CAPI Intelligent Procurement"
        subtitle="Combines current stock, open PO quantities (preventing double-counting), chronological forecasts, regional festival evidence, active supplier quotes, and fresh local market benchmarks inside your procurement budget."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('purchases')}>
              View POs
            </Button>
            {canCreatePO && (
              <Button
                variant="primary"
                size="sm"
                disabled={effectiveSelections.length === 0 || exceedsBudget}
                onClick={handleConvertToPOs}
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                Create {groupedSuppliersCount > 0 ? `${groupedSuppliersCount} PO(s)` : 'PO'}
              </Button>
            )}
          </>
        }
      />

      {/* Interactive control strip */}
      <Surface className="p-5 flex flex-col md:flex-row md:items-end justify-between gap-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1 max-w-xl">
          <div>
            <FieldLabel htmlFor="capi-budget" hint="INR hard cap">
              Procurement Budget
            </FieldLabel>
            <Input
              id="capi-budget"
              type="number"
              min={0}
              step={1000}
              value={budget}
              onChange={(e) => onBudgetChange(Math.max(0, Number(e.target.value) || 0))}
              className="font-mono tabular-nums"
            />
          </div>
          <div>
            <FieldLabel htmlFor="capi-horizon">Demand Horizon</FieldLabel>
            <Select
              id="capi-horizon"
              value={horizonDays}
              onChange={(e) => setHorizonDays(Number(e.target.value))}
            >
              <option value={7}>7 days ahead</option>
              <option value={14}>14 days ahead</option>
              <option value={21}>21 days ahead</option>
              <option value={30}>30 days ahead</option>
            </Select>
          </div>
        </div>
        <div className="text-xs text-slate-600 leading-relaxed max-w-md">
          <span className="font-medium text-slate-900">Safety stock policy:</span>{' '}
          {shop.safetyStockDays} days of forecasted demand. Deactivated suppliers and stale market observations (&gt;14d) are automatically excluded.
        </div>
      </Surface>

      {/* Budget & Summary KPIs */}
      <Surface className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <MetricBlock
          label="Selected Order Spend"
          value={formatINR(selectedSpend)}
          detail={`${effectiveSelections.length} SKU(s) across ${groupedSuppliersCount} supplier(s)`}
          tone={exceedsBudget ? 'danger' : 'neutral'}
        />
        <MetricBlock
          label="Remaining Budget"
          value={formatINR(budget - selectedSpend)}
          detail={
            exceedsBudget
              ? 'Reduce quantities or raise budget to proceed'
              : `Auto-plan allocated ${formatINR(plan.totalEstimatedCost)}`
          }
          tone={exceedsBudget ? 'danger' : 'positive'}
        />
        <MetricBlock
          label="Double-Count Avoided"
          value={`${formatNumber(plan.doubleCountAvoidedUnits)} units`}
          detail="Already on order from open POs deducted"
        />
        <MetricBlock
          label="Budget Status"
          value={`${plan.fundedCount} / ${plan.partialCount} / ${plan.deferredCount}`}
          detail="Funded · Trimmed · Deferred SKUs"
          tone={plan.deferredCount > 0 ? 'warning' : 'positive'}
        />
      </Surface>

      {exceedsBudget && (
        <Surface className="px-5 py-3 bg-red-50 border-red-200 text-sm text-red-800">
          Selected manual quantities exceed your available budget of{' '}
          <span className="font-mono font-semibold">{formatINR(budget)}</span> by{' '}
          <span className="font-mono font-semibold">{formatINR(selectedSpend - budget)}</span>.
          Lower quantities or increase the budget to create Purchase Orders.
        </Surface>
      )}

      {/* Recommendations Table */}
      <Surface className="overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Procurement Recommendations & Reasoning
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Ordered by stockout urgency. Expand any row to inspect exact signals and warnings.
            </p>
          </div>
          <p className="text-xs text-slate-500 hidden sm:block">
            {canCreatePO ? 'Toggle checkboxes to customize PO batch' : 'Read-only view (Cashier role)'}
          </p>
        </div>

        {plan.recommendations.length === 0 ? (
          <EmptyState
            title="No products in active shop"
            description="Add products in Inventory to generate CAPI procurement plans."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="w-10 px-4 py-2.5"></th>
                  <th className="text-left font-medium px-3 py-2.5">Product & Routing</th>
                  <th className="text-right font-medium px-3 py-2.5">Hand + PO</th>
                  <th className="text-right font-medium px-3 py-2.5">Cover</th>
                  <th className="text-right font-medium px-3 py-2.5">Unit Cost</th>
                  <th className="text-right font-medium px-3 py-2.5 w-28">Order Qty</th>
                  <th className="text-right font-medium px-3 py-2.5">Line Total</th>
                  <th className="text-right font-medium px-5 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {plan.recommendations.map((rec) => {
                  const isExpanded = expandedSku === rec.productId;
                  const checked = !!selectedIds[rec.productId];
                  const qty = qtyOverrides[rec.productId] ?? rec.allocatedQty;
                  const lineTotal = checked ? qty * rec.unitCost : 0;

                  return (
                    <React.Fragment key={rec.productId}>
                      <tr className="hover:bg-slate-50/70 align-middle">
                        <td className="px-4 py-3 text-center">
                          <input
                            type="checkbox"
                            disabled={!canCreatePO || !rec.supplierId || rec.rawRecommendedQty === 0}
                            checked={checked}
                            onChange={(e) =>
                              setSelectedIds((prev) => ({
                                ...prev,
                                [rec.productId]: e.target.checked,
                              }))
                            }
                            aria-label={`Select ${rec.productName}`}
                            className="rounded border-slate-300 text-[#0f5c52] focus:ring-[#0f5c52] cursor-pointer disabled:cursor-not-allowed"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <button
                            onClick={() =>
                              setExpandedSku(isExpanded ? null : rec.productId)
                            }
                            className="text-left flex items-start gap-1.5 cursor-pointer group"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                            )}
                            <div>
                              <p className="font-medium text-slate-900 group-hover:text-[#0f5c52]">
                                {rec.productName}
                              </p>
                              <p className="text-xs text-slate-500">
                                {rec.supplierName} · Lead {rec.supplierLeadTimeDays}d · {rec.whenToPurchase}
                              </p>
                              {rec.warnings.length > 0 && (
                                <p className="text-[11px] text-amber-700 mt-0.5">
                                  {rec.warnings.length} data caution(s) — click to inspect
                                </p>
                              )}
                            </div>
                          </button>
                        </td>
                        <td className="text-right px-3 py-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {rec.currentStock} + {rec.onOrderQty}
                        </td>
                        <td className="text-right px-3 py-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {rec.daysOfCoverRemaining >= 900
                            ? '—'
                            : `${rec.daysOfCoverRemaining.toFixed(1)}d`}
                        </td>
                        <td className="text-right px-3 py-3 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                          {formatINR(rec.unitCost)}
                        </td>
                        <td className="text-right px-3 py-3">
                          {rec.rawRecommendedQty === 0 ? (
                            <span className="text-xs text-slate-400 font-mono">0</span>
                          ) : (
                            <input
                              type="number"
                              min={0}
                              max={9999}
                              disabled={!canCreatePO || !rec.supplierId}
                              value={qty}
                              onChange={(e) => {
                                const val = Math.max(0, Math.floor(Number(e.target.value) || 0));
                                setQtyOverrides((prev) => ({
                                  ...prev,
                                  [rec.productId]: val,
                                }));
                                if (val > 0 && !checked) {
                                  setSelectedIds((prev) => ({
                                    ...prev,
                                    [rec.productId]: true,
                                  }));
                                }
                              }}
                              aria-label={`Order quantity for ${rec.productName}`}
                              className="w-20 text-right font-mono tabular-nums text-sm px-2 py-1 border border-slate-300 rounded-md focus:outline-none focus:border-[#0f5c52] disabled:bg-slate-50"
                            />
                          )}
                        </td>
                        <td className="text-right px-3 py-3 font-mono tabular-nums text-slate-900 font-medium whitespace-nowrap">
                          {formatINR(lineTotal)}
                        </td>
                        <td className="text-right px-5 py-3 whitespace-nowrap">
                          <StatusText
                            tone={
                              rec.status === 'funded'
                                ? 'positive'
                                : rec.status === 'partial_budget'
                                  ? 'warning'
                                  : rec.status === 'deferred_budget'
                                    ? 'danger'
                                    : 'neutral'
                            }
                          >
                            {rec.status === 'funded'
                              ? 'Funded'
                              : rec.status === 'partial_budget'
                                ? 'Trimmed (Budget)'
                                : rec.status === 'deferred_budget'
                                  ? 'Deferred'
                                  : 'Stock OK'}
                          </StatusText>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-50/90">
                          <td></td>
                          <td colSpan={7} className="px-3 py-4">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                              <div>
                                <p className="font-semibold text-slate-800 mb-1.5">
                                  Reasoning & Inputs Used
                                </p>
                                <ul className="space-y-1 text-slate-600 list-disc pl-4 leading-relaxed">
                                  {rec.reasons.map((rs, i) => (
                                    <li key={i}>{rs}</li>
                                  ))}
                                  <li>Recommended route: {rec.whereToPurchase}</li>
                                  {rec.marketSavingsHint && (
                                    <li className="text-emerald-800">{rec.marketSavingsHint}</li>
                                  )}
                                </ul>
                              </div>
                              <div>
                                <p className="font-semibold text-slate-800 mb-1.5">
                                  Data Quality & Exceptions
                                </p>
                                {rec.warnings.length === 0 ? (
                                  <p className="text-slate-600">
                                    No missing, stale, or unavailable input warnings for this SKU.
                                  </p>
                                ) : (
                                  <ul className="space-y-1 text-amber-800 list-disc pl-4 leading-relaxed">
                                    {rec.warnings.map((w, i) => (
                                      <li key={i}>{w}</li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Surface>
    </div>
  );
}
