import React, { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Upload } from 'lucide-react';
import type { DailySalePoint, Product, Shop, UserRole } from '../../types/domain';
import { evaluateProductForecast, MIN_FORECAST_HISTORY_DAYS } from '../../lib/engines';
import { formatShortDate } from '../../lib/utils';
import {
  Button,
  FieldLabel,
  Modal,
  PageIntro,
  Select,
  StatusText,
  Surface,
} from '../ui/Primitives';

export function ForecastingView({
  shop,
  role,
  products,
  onImportSalesCsv,
}: {
  shop: Shop;
  role: UserRole;
  products: Product[];
  onImportSalesCsv: (productId: string, points: DailySalePoint[]) => void;
}) {
  const shopProducts = useMemo(
    () => products.filter((p) => p.shopId === shop.id),
    [products, shop.id]
  );

  const [selectedProductId, setSelectedProductId] = useState(shopProducts[0]?.id || '');
  const [horizonDays, setHorizonDays] = useState(14);
  const [trainRatio, setTrainRatio] = useState(0.75);
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvError, setCsvError] = useState('');

  React.useEffect(() => {
    setSelectedProductId(shopProducts[0]?.id || '');
  }, [shop.id]);

  const activeProduct =
    shopProducts.find((p) => p.id === selectedProductId) || shopProducts[0] || null;

  const result = useMemo(() => {
    if (!activeProduct) return null;
    return evaluateProductForecast(activeProduct, horizonDays, trainRatio);
  }, [activeProduct, horizonDays, trainRatio]);

  // Unified timeline for plotting train actuals, test actuals, winning model test preds, and future forecast
  const chartData = useMemo(() => {
    if (!result) return [];
    const winnerModel = result.models.find((m) => m.key === result.winningModel);
    const predByDate = new Map(
      (winnerModel?.predictions || []).map((p) => [p.date, p.predicted])
    );

    const histRows = result.historySeries.map((pt, idx) => ({
      date: pt.date,
      label: formatShortDate(pt.date).replace(/ \d{4}$/, ''),
      actual: pt.qty,
      testPredicted: predByDate.has(pt.date) ? predByDate.get(pt.date)! : null,
      futureForecast: null as number | null,
      phase: idx < result.trainSize ? 'train' : 'test',
    }));

    const futureRows = result.futureSeries.map((f) => ({
      date: f.date,
      label: formatShortDate(f.date).replace(/ \d{4}$/, ''),
      actual: null as number | null,
      testPredicted: null as number | null,
      futureForecast: f.forecast,
      phase: 'future',
    }));

    return [...histRows, ...futureRows];
  }, [result]);

  const splitBoundaryLabel =
    result && result.status === 'ok' && result.historySeries[result.trainSize]
      ? formatShortDate(result.historySeries[result.trainSize].date).replace(/ \d{4}$/, '')
      : null;

  const forecastStartLabel =
    result && result.futureSeries[0]
      ? formatShortDate(result.futureSeries[0].date).replace(/ \d{4}$/, '')
      : null;

  const handleCsvSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProduct) return;
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const parsed: DailySalePoint[] = [];
    for (const line of lines) {
      if (/^date/i.test(line)) continue;
      const [datePart, qtyPart] = line.split(/[,\t]/).map((s) => s.trim());
      if (!datePart || !/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
        setCsvError(`Invalid date format "${datePart}". Use YYYY-MM-DD,qty.`);
        return;
      }
      const qty = Number(qtyPart);
      if (!Number.isFinite(qty) || qty < 0) {
        setCsvError(`Invalid quantity "${qtyPart}" on ${datePart}.`);
        return;
      }
      parsed.push({ date: datePart, qty: Math.round(qty) });
    }
    if (parsed.length < 5) {
      setCsvError('Provide at least 5 daily rows (YYYY-MM-DD,qty).');
      return;
    }
    onImportSalesCsv(activeProduct.id, parsed);
    setImportOpen(false);
    setCsvText('');
    setCsvError('');
  };

  return (
    <div className="space-y-6">
      <PageIntro
        meta={`Phase 4 · ${shop.name} · Strict chronological evaluation (no future leakage)`}
        title="AI Forecasting & Accuracy Verification"
        subtitle="Compares Naive Last-Day Baseline, 7-Day Moving Average, and Damped Holt + Weekly Seasonal models on a strictly held-out future window. Explicitly flags unvalidated accuracy and insufficient-history SKUs."
        actions={
          role !== 'cashier' && activeProduct ? (
            <Button variant="secondary" size="sm" onClick={() => setImportOpen(true)}>
              <Upload className="w-3.5 h-3.5" /> Import CSV History
            </Button>
          ) : undefined
        }
      />

      {/* Controls */}
      <Surface className="p-5 grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
        <div>
          <FieldLabel htmlFor="fc-sku">Select Product SKU</FieldLabel>
          <Select
            id="fc-sku"
            value={activeProduct?.id || ''}
            onChange={(e) => setSelectedProductId(e.target.value)}
          >
            {shopProducts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.dailySales.length}d history
                {p.dailySales.length < MIN_FORECAST_HISTORY_DAYS ? ' — sparse' : ''})
              </option>
            ))}
          </Select>
        </div>
        <div>
          <FieldLabel htmlFor="fc-horizon">Forecast Horizon</FieldLabel>
          <Select
            id="fc-horizon"
            value={horizonDays}
            onChange={(e) => setHorizonDays(Number(e.target.value))}
          >
            <option value={7}>Next 7 days</option>
            <option value={14}>Next 14 days</option>
            <option value={28}>Next 28 days</option>
          </Select>
        </div>
        <div>
          <FieldLabel htmlFor="fc-split" hint={`${Math.round(trainRatio * 100)}% train / ${Math.round((1 - trainRatio) * 100)}% test`}>
            Chronological Split Ratio
          </FieldLabel>
          <input
            id="fc-split"
            type="range"
            min={0.6}
            max={0.85}
            step={0.05}
            value={trainRatio}
            onChange={(e) => setTrainRatio(Number(e.target.value))}
            className="w-full accent-[#0f5c52] cursor-pointer mt-2"
          />
        </div>
      </Surface>

      {result && (
        <>
          {/* Honest Accuracy Disclaimer Banner */}
          <Surface
            className={`px-5 py-3.5 ${
              result.status === 'insufficient_history'
                ? 'bg-amber-50 border-amber-200'
                : result.historySource === 'reference-demo'
                  ? 'bg-slate-50 border-slate-200'
                  : 'bg-emerald-50 border-emerald-200'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="text-xs leading-relaxed text-slate-800">
                <span className="font-semibold">
                  {result.status === 'insufficient_history'
                    ? 'Insufficient history fallback active:'
                    : result.historySource === 'reference-demo'
                      ? 'Algorithm tested on demo reference data:'
                      : 'Evaluated on user-imported CSV history:'}
                </span>{' '}
                {result.notes[0]} {result.notes[result.notes.length - 1]}
              </div>
              <StatusText
                tone={
                  result.status === 'insufficient_history'
                    ? 'warning'
                    : result.historySource === 'reference-demo'
                      ? 'neutral'
                      : 'positive'
                }
              >
                {result.status === 'insufficient_history'
                  ? 'Accuracy Unvalidated'
                  : result.historySource === 'reference-demo'
                    ? 'Demo Series'
                    : 'Shop CSV'}
              </StatusText>
            </div>
          </Surface>

          {/* Chart */}
          <Surface className="p-5">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {result.productName} — Chronological Holdout & Forecast
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Model: {result.winningModelLabel} · Projected {result.horizonDays}d demand:{' '}
                  <span className="font-mono font-semibold text-slate-800">
                    {result.predictedHorizonTotal} {activeProduct?.unit}(s)
                  </span>{' '}
                  ({result.predictedDailyDemand.toFixed(1)}/day)
                </p>
              </div>
              <div className="flex items-center gap-4 text-[11px] text-slate-600 shrink-0">
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-slate-800 inline-block" /> Actual
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-amber-600 inline-block" /> Test Prediction
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-[#0f5c52] inline-block" /> Future Forecast
                </span>
              </div>
            </div>

            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    minTickGap={22}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    width={40}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 6,
                      border: '1px solid #e2e8f0',
                      fontSize: 12,
                    }}
                  />
                  {splitBoundaryLabel && (
                    <ReferenceLine
                      x={splitBoundaryLabel}
                      stroke="#94a3b8"
                      strokeDasharray="4 4"
                      label={{ value: 'Test Split', position: 'top', fill: '#64748b', fontSize: 10 }}
                    />
                  )}
                  {forecastStartLabel && (
                    <ReferenceLine
                      x={forecastStartLabel}
                      stroke="#0f5c52"
                      strokeDasharray="4 4"
                      label={{ value: 'Forecast', position: 'top', fill: '#0f5c52', fontSize: 10 }}
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey="actual"
                    name="Actual Sold"
                    stroke="#0f172a"
                    strokeWidth={1.8}
                    dot={false}
                    connectNulls={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="testPredicted"
                    name="Held-out Prediction"
                    stroke="#d97706"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    dot={false}
                    connectNulls={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="futureForecast"
                    name="Forecast"
                    stroke="#0f5c52"
                    strokeWidth={2.2}
                    dot={false}
                    connectNulls={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Surface>

          {/* Model Metrics Comparison Table */}
          <Surface className="overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Backtest Error Metrics (Held-Out Test Window)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Train size: {result.trainSize} days · Test size: {result.testSize} days
                </p>
              </div>
              {result.status === 'ok' && (
                <StatusText tone={result.beatsNaiveBaseline ? 'positive' : 'neutral'}>
                  {result.beatsNaiveBaseline
                    ? `Winner beats Naive by ${result.rmseDeltaVsNaive.toFixed(2)} RMSE`
                    : 'Baseline tied or superior'}
                </StatusText>
              )}
            </div>

            {result.models.length === 0 ? (
              <div className="px-5 py-6 text-sm text-slate-600">
                Chronological backtesting requires at least{' '}
                <span className="font-mono font-semibold">{MIN_FORECAST_HISTORY_DAYS}</span> days
                of persisted sales history. Current SKU has{' '}
                <span className="font-mono font-semibold">{result.historyDays}</span> days. Try
                switching to a full-history SKU or import a CSV sales series.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="text-left font-medium px-5 py-2.5">Model</th>
                      <th className="text-right font-medium px-4 py-2.5">MAE</th>
                      <th className="text-right font-medium px-4 py-2.5">RMSE</th>
                      <th className="text-right font-medium px-4 py-2.5">MAPE (%)</th>
                      <th className="text-right font-medium px-5 py-2.5">Selection</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {result.models.map((m) => {
                      const isWinner = m.key === result.winningModel;
                      return (
                        <tr key={m.key} className={isWinner ? 'bg-[#eaf3f1]/50' : ''}>
                          <td className="px-5 py-3 font-medium text-slate-900">
                            {m.label}
                          </td>
                          <td className="text-right px-4 py-3 font-mono tabular-nums text-slate-800">
                            {m.mae.toFixed(2)}
                          </td>
                          <td className="text-right px-4 py-3 font-mono tabular-nums text-slate-900 font-medium">
                            {m.rmse.toFixed(2)}
                          </td>
                          <td className="text-right px-4 py-3 font-mono tabular-nums text-slate-700">
                            {m.mape === null ? 'N/A' : `${m.mape.toFixed(1)}%`}
                          </td>
                          <td className="text-right px-5 py-3">
                            <StatusText tone={isWinner ? 'brand' : 'neutral'}>
                              {isWinner ? 'Selected (Lowest RMSE)' : 'Benchmarked'}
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
        </>
      )}

      {/* CSV Importer Modal */}
      <Modal
        open={importOpen}
        title="Import Daily Sales CSV"
        subtitle={activeProduct ? `Replace history for ${activeProduct.name} (${activeProduct.sku})` : ''}
        onClose={() => setImportOpen(false)}
      >
        <form onSubmit={handleCsvSubmit} className="space-y-4">
          {csvError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {csvError}
            </p>
          )}
          <div>
            <FieldLabel htmlFor="csv-body" hint="One row per line: YYYY-MM-DD,qty">
              Paste CSV Rows
            </FieldLabel>
            <textarea
              id="csv-body"
              rows={8}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={`date,qty\n2026-11-01,5\n2026-11-02,7\n2026-11-03,6`}
              className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0f5c52]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setImportOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Run Backtest on CSV
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
