import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type {
  FestivalEvent,
  NavSection,
  Product,
  ProductCategory,
  PurchaseOrder,
  RegionName,
  Shop,
  Supplier,
  UserRole,
} from '../../types/domain';
import { analyzeFestivalsForShop } from '../../lib/engines';
import { addDays, formatShortDate, uid } from '../../lib/utils';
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

const ALL_REGIONS: RegionName[] = [
  'Pan-India',
  'Karnataka',
  'South India',
  'Rajasthan',
  'North India',
  'Maharashtra',
];

const ALL_CATEGORIES: ProductCategory[] = [
  'Grains & Staples',
  'Oils & Ghee',
  'Spices & Dry Fruits',
  'Beverages & Snacks',
  'Home & Festive Goods',
  'Personal Care',
];

export function FestivalsView({
  shop,
  role,
  festivals,
  products,
  suppliers,
  purchaseOrders,
  referenceDate,
  onAddFestival,
  onAddEvidence,
  onDeleteFestival,
  onNavigate,
}: {
  shop: Shop;
  role: UserRole;
  festivals: FestivalEvent[];
  products: Product[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  referenceDate: string;
  onAddFestival: (event: FestivalEvent) => void;
  onAddEvidence: (
    festivalId: string,
    evidence: {
      year: number;
      shopId: string;
      category: ProductCategory;
      baselineAvgDailyQty: number;
      festivalAvgDailyQty: number;
      daysObserved: number;
    }
  ) => void;
  onDeleteFestival: (festivalId: string) => void;
  onNavigate: (section: NavSection) => void;
}) {
  const [regionScope, setRegionScope] = useState<'shop' | 'all'>('shop');
  const [selectedId, setSelectedId] = useState<string>('');
  const [createOpen, setCreateOpen] = useState(false);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<FestivalEvent | null>(null);
  const [evError, setEvError] = useState('');

  // Create Festival form state
  const [name, setName] = useState('');
  const [region, setRegion] = useState<RegionName>(shop.regions[0] || 'Pan-India');
  const [type, setType] = useState<'festival' | 'seasonal'>('festival');
  const [startDate, setStartDate] = useState(addDays(referenceDate, 30));
  const [endDate, setEndDate] = useState(addDays(referenceDate, 34));
  const [bufferDays, setBufferDays] = useState(5);
  const [selectedCats, setSelectedCats] = useState<ProductCategory[]>(['Grains & Staples']);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');

  // Add Evidence form state
  const [evYear, setEvYear] = useState(2025);
  const [evCategory, setEvCategory] = useState<ProductCategory>('Oils & Ghee');
  const [evBaseline, setEvBaseline] = useState(4);
  const [evFestivalAvg, setEvFestivalAvg] = useState(6.5);
  const [evDays, setEvDays] = useState(5);

  useEffect(() => {
    setSelectedId('');
    setCreateOpen(false);
    setEvidenceOpen(false);
    setDeleteTarget(null);
    setFormError('');
    setEvError('');
    setRegion(shop.regions[0] || 'Pan-India');
  }, [shop.id]);

  const canEdit = role !== 'cashier';

  const analyses = useMemo(
    () =>
      analyzeFestivalsForShop(
        festivals,
        shop,
        products,
        suppliers,
        purchaseOrders,
        referenceDate
      ),
    [festivals, shop, products, suppliers, purchaseOrders, referenceDate]
  );

  const visibleList = useMemo(
    () => (regionScope === 'shop' ? analyses.filter((a) => a.isApplicableToShop) : analyses),
    [analyses, regionScope]
  );

  const activeAnalysis =
    visibleList.find((a) => a.festival.id === selectedId) || visibleList[0] || null;

  const toggleCategory = (cat: ProductCategory) => {
    setSelectedCats((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('Festival or season name is required.');
      return;
    }
    if (endDate < startDate) {
      setFormError('End date cannot be earlier than start date.');
      return;
    }
    if (selectedCats.length === 0) {
      setFormError('Select at least one relevant product category.');
      return;
    }
    const newEvent: FestivalEvent = {
      id: uid('fest'),
      name: name.trim(),
      region,
      type,
      startDate,
      endDate,
      relevantCategories: selectedCats,
      procurementLeadBufferDays: Math.max(0, Number(bufferDays) || 0),
      notes: notes.trim() || 'Custom regional event added for procurement planning.',
      historicalEvidence: [],
    };
    onAddFestival(newEvent);
    setSelectedId(newEvent.id);
    setCreateOpen(false);
    setName('');
    setNotes('');
    setFormError('');
  };

  const handleEvidenceSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAnalysis) return;
    if (evBaseline <= 0 || evFestivalAvg < 0 || evDays <= 0) {
      setEvError('Baseline daily qty and days observed must be > 0, and festival qty must be >= 0.');
      return;
    }
    onAddEvidence(activeAnalysis.festival.id, {
      year: Number(evYear),
      shopId: shop.id,
      category: evCategory,
      baselineAvgDailyQty: Number(evBaseline),
      festivalAvgDailyQty: Number(evFestivalAvg),
      daysObserved: Number(evDays),
    });
    setEvError('');
    setEvidenceOpen(false);
  };

  return (
    <div className="space-y-6">
      <PageIntro
        meta={`Phase 1 · Active regions: ${shop.regions.join(', ')}`}
        title="Festival & Seasonal Intelligence"
        subtitle="Configure regional events and inspect comparable prior-year demand evidence. When historical evidence is absent, uplift is withheld instead of invented."
        actions={
          <>
            <div className="flex items-center p-1 bg-slate-100 rounded-md border border-slate-200">
              <button
                onClick={() => setRegionScope('shop')}
                className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                  regionScope === 'shop' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Shop Region
              </button>
              <button
                onClick={() => setRegionScope('all')}
                className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                  regionScope === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                All Regions
              </button>
            </div>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('capi')}>
              Send to CAPI
            </Button>
            {canEdit && (
              <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="w-3.5 h-3.5" /> Add Event
              </Button>
            )}
          </>
        }
      />

      {visibleList.length === 0 ? (
        <Surface>
          <EmptyState
            title="No festivals match this filter"
            description="Add a regional festival or seasonal period, or switch to All Regions to view events configured for other shops."
            action={
              <Button variant="secondary" size="sm" onClick={() => setRegionScope('all')}>
                View All Regions
              </Button>
            }
          />
        </Surface>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Event List */}
          <Surface className="lg:col-span-4 divide-y divide-slate-100 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
              <p className="text-xs font-medium text-slate-600">
                {visibleList.length} configured event(s)
              </p>
            </div>
            {visibleList.map((fa) => {
              const selected = activeAnalysis?.festival.id === fa.festival.id;
              return (
                <button
                  key={fa.festival.id}
                  onClick={() => setSelectedId(fa.festival.id)}
                  className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                    selected ? 'bg-[#eaf3f1]' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p
                      className={`text-sm font-medium leading-snug ${
                        selected ? 'text-[#0f5c52]' : 'text-slate-900'
                      }`}
                    >
                      {fa.festival.name}
                    </p>
                    <StatusText
                      tone={
                        !fa.isApplicableToShop
                          ? 'neutral'
                          : fa.overallConfidence === 'high'
                            ? 'positive'
                            : fa.overallConfidence === 'moderate'
                              ? 'brand'
                              : 'warning'
                      }
                    >
                      {fa.statusLabel}
                    </StatusText>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {formatShortDate(fa.festival.startDate)} · {fa.durationDays}d · {fa.festival.region}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {fa.overallConfidence === 'insufficient_evidence'
                      ? 'Insufficient history'
                      : `${fa.evidenceRecordCount} evidence record(s)`}
                    {' · '}
                    {fa.festival.type === 'festival' ? 'Festival' : 'Seasonal'}
                  </p>
                </button>
              );
            })}
          </Surface>

          {/* Right Detail Panel */}
          {activeAnalysis && (
            <div className="lg:col-span-8 space-y-5">
              <Surface className="p-5">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 pb-4 border-b border-slate-200">
                  <div>
                    <p className="text-xs text-slate-500">
                      {activeAnalysis.festival.region} ·{' '}
                      {activeAnalysis.festival.type === 'festival' ? 'Regional Festival' : 'Seasonal Period'} ·{' '}
                      {formatShortDate(activeAnalysis.festival.startDate)} – {formatShortDate(activeAnalysis.festival.endDate)} ({activeAnalysis.durationDays} days)
                    </p>
                    <h2 className="text-lg font-semibold text-slate-900 mt-1">
                      {activeAnalysis.festival.name}
                    </h2>
                    <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                      {activeAnalysis.festival.notes}
                    </p>
                  </div>
                  {canEdit && (
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setEvCategory(activeAnalysis.festival.relevantCategories[0] || 'Grains & Staples');
                          setEvidenceOpen(true);
                        }}
                      >
                        Log Evidence
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => setDeleteTarget(activeAnalysis.festival)}
                        aria-label="Delete event"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  )}
                </div>

                {/* Reasoning summary */}
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                  <div>
                    <p className="text-xs text-slate-500">Timing</p>
                    <p className="font-medium text-slate-900 mt-0.5 tabular-nums">
                      {activeAnalysis.daysUntilStart > 0
                        ? `Starts in ${activeAnalysis.daysUntilStart} days`
                        : activeAnalysis.isActiveNow
                          ? 'Currently active'
                          : `${Math.abs(activeAnalysis.daysUntilStart)} days ago`}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Lead Buffer</p>
                    <p className="font-medium text-slate-900 mt-0.5 tabular-nums">
                      {activeAnalysis.festival.procurementLeadBufferDays} days before start
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Evidence Status</p>
                    <p className="mt-0.5">
                      <StatusText
                        tone={
                          activeAnalysis.overallConfidence === 'high'
                            ? 'positive'
                            : activeAnalysis.overallConfidence === 'moderate'
                              ? 'brand'
                              : 'warning'
                        }
                      >
                        {activeAnalysis.overallConfidence === 'high'
                          ? 'Multi-year evidence'
                          : activeAnalysis.overallConfidence === 'moderate'
                            ? 'Single-year evidence'
                            : 'Insufficient evidence (no uplift applied)'}
                      </StatusText>
                    </p>
                  </div>
                </div>
                <p className="text-xs text-slate-600 mt-3 pt-3 border-t border-slate-100 leading-relaxed">
                  {activeAnalysis.reasoning}
                </p>
              </Surface>

              {/* SKU Recommendations table */}
              <Surface className="overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Product Demand Impact & Procurement Timing
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Categories: {activeAnalysis.festival.relevantCategories.join(', ')}
                    </p>
                  </div>
                </div>
                {activeAnalysis.skuRecommendations.length === 0 ? (
                  <EmptyState
                    title="No matching SKUs in this shop"
                    description="None of the active shop's inventory items belong to this event's configured product categories."
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="text-left font-medium px-5 py-2.5">SKU / Product</th>
                          <th className="text-right font-medium px-3 py-2.5">Uplift</th>
                          <th className="text-right font-medium px-3 py-2.5">Stock + PO</th>
                          <th className="text-right font-medium px-3 py-2.5">Extra Demand</th>
                          <th className="text-right font-medium px-3 py-2.5">Rec. Order</th>
                          <th className="text-right font-medium px-5 py-2.5">Order By</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeAnalysis.skuRecommendations.map((rec) => (
                          <tr key={rec.productId} className="align-top hover:bg-slate-50/70">
                            <td className="px-5 py-3">
                              <p className="font-medium text-slate-900">{rec.productName}</p>
                              <p className="text-xs text-slate-500 font-mono">
                                {rec.sku} · {rec.category}
                              </p>
                              <p className="text-xs text-slate-600 mt-1 max-w-md leading-snug">
                                {rec.evidenceSummary}
                              </p>
                            </td>
                            <td className="text-right px-3 py-3 whitespace-nowrap">
                              {rec.confidence === 'insufficient_evidence' ? (
                                <StatusText tone="warning">Unvalidated</StatusText>
                              ) : (
                                <span className="font-mono tabular-nums font-medium text-emerald-700">
                                  +{Math.round((rec.upliftMultiplier - 1) * 100)}%
                                </span>
                              )}
                            </td>
                            <td className="text-right px-3 py-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {rec.currentStock} + {rec.onOrderQty}
                            </td>
                            <td className="text-right px-3 py-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {rec.confidence === 'insufficient_evidence'
                                ? '—'
                                : `+${rec.extraDemandUnits} ${rec.unit}`}
                            </td>
                            <td className="text-right px-3 py-3 font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                              {rec.confidence === 'insufficient_evidence'
                                ? '—'
                                : `${rec.recommendedOrderQty} ${rec.unit}`}
                            </td>
                            <td className="text-right px-5 py-3 whitespace-nowrap">
                              <p className="text-xs font-mono tabular-nums text-slate-800">
                                {formatShortDate(rec.orderByDate)}
                              </p>
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                {rec.daysUntilOrderBy < 0
                                  ? `${Math.abs(rec.daysUntilOrderBy)}d overdue`
                                  : `In ${rec.daysUntilOrderBy}d`}
                              </p>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Surface>

              {/* Raw historical evidence table */}
              <Surface className="overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Historical Comparable Period Records ({shop.name})
                  </h3>
                </div>
                {activeAnalysis.festival.historicalEvidence.filter((e) => e.shopId === shop.id).length === 0 ? (
                  <p className="px-5 py-4 text-xs text-slate-500">
                    No comparable period logs recorded for {shop.name} yet. Click “Log Evidence” to record observed prior-year festival demand.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="text-left font-medium px-5 py-2">Year</th>
                          <th className="text-left font-medium px-3 py-2">Category</th>
                          <th className="text-right font-medium px-3 py-2">Baseline Avg/d</th>
                          <th className="text-right font-medium px-3 py-2">Festival Avg/d</th>
                          <th className="text-right font-medium px-3 py-2">Observed Days</th>
                          <th className="text-right font-medium px-5 py-2">Multiplier</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeAnalysis.festival.historicalEvidence
                          .filter((e) => e.shopId === shop.id)
                          .map((ev, idx) => (
                            <tr key={idx}>
                              <td className="px-5 py-2.5 font-mono tabular-nums text-slate-800">{ev.year}</td>
                              <td className="px-3 py-2.5 text-slate-700">{ev.category}</td>
                              <td className="text-right px-3 py-2.5 font-mono tabular-nums text-slate-700">{ev.baselineAvgDailyQty.toFixed(1)}</td>
                              <td className="text-right px-3 py-2.5 font-mono tabular-nums text-slate-900 font-medium">{ev.festivalAvgDailyQty.toFixed(1)}</td>
                              <td className="text-right px-3 py-2.5 font-mono tabular-nums text-slate-600">{ev.daysObserved}</td>
                              <td className="text-right px-5 py-2.5 font-mono tabular-nums text-emerald-700 font-medium">
                                {(ev.festivalAvgDailyQty / Math.max(0.01, ev.baselineAvgDailyQty)).toFixed(2)}×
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
      )}

      {/* Add Festival Modal */}
      <Modal
        open={createOpen}
        title="Add Festival or Seasonal Period"
        subtitle="Configure regional events to integrate into demand timing and CAPI procurement."
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          {formError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {formError}
            </p>
          )}
          <div>
            <FieldLabel htmlFor="fest-name">Event Name</FieldLabel>
            <Input
              id="fest-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Diwali Festive Week"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="fest-region">Region</FieldLabel>
              <Select
                id="fest-region"
                value={region}
                onChange={(e) => setRegion(e.target.value as RegionName)}
              >
                {ALL_REGIONS.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </Select>
            </div>
            <div>
              <FieldLabel htmlFor="fest-type">Type</FieldLabel>
              <Select
                id="fest-type"
                value={type}
                onChange={(e) => setType(e.target.value as 'festival' | 'seasonal')}
              >
                <option value="festival">Festival</option>
                <option value="seasonal">Seasonal</option>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <FieldLabel htmlFor="fest-start">Start Date</FieldLabel>
              <Input
                id="fest-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel htmlFor="fest-end">End Date</FieldLabel>
              <Input
                id="fest-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel htmlFor="fest-buf">Lead Buffer (d)</FieldLabel>
              <Input
                id="fest-buf"
                type="number"
                min={0}
                max={30}
                value={bufferDays}
                onChange={(e) => setBufferDays(Number(e.target.value))}
              />
            </div>
          </div>
          <div>
            <FieldLabel>Relevant Product Categories</FieldLabel>
            <div className="flex flex-wrap gap-2 mt-1.5">
              {ALL_CATEGORIES.map((cat) => {
                const active = selectedCats.includes(cat);
                return (
                  <button
                    type="button"
                    key={cat}
                    onClick={() => toggleCategory(cat)}
                    className={`px-2.5 py-1 text-xs rounded-md border cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#eaf3f1] border-[#0f5c52] text-[#0f5c52] font-medium'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <FieldLabel htmlFor="fest-notes">Planning Notes</FieldLabel>
            <Input
              id="fest-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional context about customer buying patterns"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save Event
            </Button>
          </div>
        </form>
      </Modal>

      {/* Log Historical Evidence Modal */}
      <Modal
        open={evidenceOpen}
        title="Log Comparable Festival Sales Evidence"
        subtitle={activeAnalysis ? `Event: ${activeAnalysis.festival.name} · Shop: ${shop.name}` : ''}
        onClose={() => setEvidenceOpen(false)}
      >
        <form onSubmit={handleEvidenceSubmit} className="space-y-4">
          {evError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {evError}
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="ev-year">Observed Year</FieldLabel>
              <Input
                id="ev-year"
                type="number"
                min={2018}
                max={2030}
                value={evYear}
                onChange={(e) => setEvYear(Number(e.target.value))}
              />
            </div>
            <div>
              <FieldLabel htmlFor="ev-cat">Category</FieldLabel>
              <Select
                id="ev-cat"
                value={evCategory}
                onChange={(e) => setEvCategory(e.target.value as ProductCategory)}
              >
                {ALL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <FieldLabel htmlFor="ev-base">Baseline Qty/d</FieldLabel>
              <Input
                id="ev-base"
                type="number"
                step="0.1"
                min={0.1}
                value={evBaseline}
                onChange={(e) => setEvBaseline(Number(e.target.value))}
              />
            </div>
            <div>
              <FieldLabel htmlFor="ev-fest">Festival Qty/d</FieldLabel>
              <Input
                id="ev-fest"
                type="number"
                step="0.1"
                min={0}
                value={evFestivalAvg}
                onChange={(e) => setEvFestivalAvg(Number(e.target.value))}
              />
            </div>
            <div>
              <FieldLabel htmlFor="ev-days">Days Observed</FieldLabel>
              <Input
                id="ev-days"
                type="number"
                min={1}
                max={60}
                value={evDays}
                onChange={(e) => setEvDays(Number(e.target.value))}
              />
            </div>
          </div>
          <p className="text-xs text-slate-600">
            Resulting uplift multiplier:{' '}
            <span className="font-mono font-semibold text-emerald-700">
              {(evFestivalAvg / Math.max(0.01, evBaseline)).toFixed(2)}×
            </span>
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEvidenceOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save Evidence
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={!!deleteTarget}
        title="Delete Festival Event?"
        subtitle={deleteTarget?.name}
        onClose={() => setDeleteTarget(null)}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600 leading-relaxed">
            This removes the event and its historical evidence logs from festival intelligence and CAPI planning across all shops.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => {
                if (deleteTarget) {
                  onDeleteFestival(deleteTarget.id);
                  setDeleteTarget(null);
                  setSelectedId('');
                }
              }}
            >
              Delete Event
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
