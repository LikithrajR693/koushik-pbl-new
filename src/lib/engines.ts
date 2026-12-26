import type {
  DailySalePoint,
  FestivalEvent,
  MarketLocation,
  MarketPriceObservation,
  Product,
  PurchaseOrder,
  Shop,
  Supplier,
} from '../types/domain';
import { addDays, daysBetween, haversineKm } from './utils';

export const MIN_FORECAST_HISTORY_DAYS = 21;
export const MARKET_STALE_DAYS_THRESHOLD = 14;

export type ForecastModelKey = 'naive_last' | 'moving_avg_7' | 'seasonal_holt';

export interface ModelMetrics {
  key: ForecastModelKey;
  label: string;
  mae: number;
  rmse: number;
  mape: number | null; // null if all test actuals are 0
  predictions: { date: string; actual: number; predicted: number }[];
}

export interface ProductForecastResult {
  productId: string;
  sku: string;
  productName: string;
  historyDays: number;
  historySource: Product['historySource'];
  status: 'ok' | 'insufficient_history';
  trainSize: number;
  testSize: number;
  avgDailyDemand: number;
  predictedDailyDemand: number;
  predictedHorizonTotal: number;
  horizonDays: number;
  winningModel: ForecastModelKey;
  winningModelLabel: string;
  beatsNaiveBaseline: boolean;
  rmseDeltaVsNaive: number;
  models: ModelMetrics[];
  historySeries: DailySalePoint[];
  futureSeries: { date: string; forecast: number; lower: number; upper: number }[];
  notes: string[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function calcMetrics(
  pairs: { date: string; actual: number; predicted: number }[]
): { mae: number; rmse: number; mape: number | null } {
  if (pairs.length === 0) return { mae: 0, rmse: 0, mape: null };
  let absSum = 0;
  let sqSum = 0;
  let apeSum = 0;
  let nonZeroCount = 0;
  for (const p of pairs) {
    const err = p.actual - p.predicted;
    absSum += Math.abs(err);
    sqSum += err * err;
    if (p.actual > 0) {
      apeSum += Math.abs(err) / p.actual;
      nonZeroCount += 1;
    }
  }
  return {
    mae: round2(absSum / pairs.length),
    rmse: round2(Math.sqrt(sqSum / pairs.length)),
    mape: nonZeroCount > 0 ? round2((apeSum / nonZeroCount) * 100) : null,
  };
}

function fitDayOfWeekFactors(train: DailySalePoint[]): number[] {
  const sums = new Array(7).fill(0);
  const counts = new Array(7).fill(0);
  let totalSum = 0;
  for (const pt of train) {
    const [y, m, d] = pt.date.split('-').map(Number);
    const dow = new Date(y, (m || 1) - 1, d || 1).getDay();
    sums[dow] += pt.qty;
    counts[dow] += 1;
    totalSum += pt.qty;
  }
  const overallMean = train.length > 0 ? totalSum / train.length : 1;
  if (overallMean <= 0.0001) return new Array(7).fill(1);
  return sums.map((s, idx) => {
    if (counts[idx] < 2) return 1;
    const raw = (s / counts[idx]) / overallMean;
    // Shrink gently toward 1.0 to avoid overfitting noisy weekdays
    return Math.max(0.65, Math.min(1.45, 0.55 * raw + 0.45));
  });
}

function fitHoltLevelAndTrend(values: number[], alpha = 0.25, beta = 0.08): { level: number; trend: number } {
  if (values.length === 0) return { level: 0, trend: 0 };
  if (values.length === 1) return { level: values[0], trend: 0 };
  let level = values[0];
  let trend = values[1] - values[0];
  for (let i = 1; i < values.length; i++) {
    const prevLevel = level;
    level = alpha * values[i] + (1 - alpha) * (level + trend);
    trend = beta * (level - prevLevel) + (1 - beta) * trend;
  }
  return { level, trend };
}

/**
 * Evaluates forecasting models with a strict chronological train/test split
 * (zero future-data leakage). Falls back explicitly when history < 21 days.
 */
export function evaluateProductForecast(
  product: Product,
  horizonDays = 14,
  trainRatio = 0.75
): ProductForecastResult {
  const sorted = [...product.dailySales].sort((a, b) => a.date.localeCompare(b.date));
  const n = sorted.length;
  const totalQty = sorted.reduce((s, p) => s + p.qty, 0);
  const simpleMean = n > 0 ? totalQty / n : 0;
  const lastDate = n > 0 ? sorted[n - 1].date : product.lastUpdated.slice(0, 10);

  if (n < MIN_FORECAST_HISTORY_DAYS) {
    const fallbackDaily = round2(simpleMean);
    const futureSeries = Array.from({ length: horizonDays }, (_, i) => {
      const fDate = addDays(lastDate, i + 1);
      return {
        date: fDate,
        forecast: fallbackDaily,
        lower: round2(Math.max(0, fallbackDaily * 0.6)),
        upper: round2(fallbackDaily * 1.45),
      };
    });
    return {
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      historyDays: n,
      historySource: product.historySource,
      status: 'insufficient_history',
      trainSize: n,
      testSize: 0,
      avgDailyDemand: fallbackDaily,
      predictedDailyDemand: fallbackDaily,
      predictedHorizonTotal: Math.round(fallbackDaily * horizonDays),
      horizonDays,
      winningModel: 'moving_avg_7',
      winningModelLabel: 'Simple Mean Fallback',
      beatsNaiveBaseline: false,
      rmseDeltaVsNaive: 0,
      models: [],
      historySeries: sorted,
      futureSeries,
      notes: [
        `Only ${n} days of persisted sales history available (minimum ${MIN_FORECAST_HISTORY_DAYS} days required for chronological validation).`,
        'Predictive accuracy is unvalidated for this SKU. Using simple historical daily mean as a conservative fallback.',
      ],
    };
  }

  // Chronological split — test set strictly follows train set.
  const clampedRatio = Math.max(0.55, Math.min(0.85, trainRatio));
  const splitIdx = Math.min(n - 5, Math.max(14, Math.floor(n * clampedRatio)));
  const train = sorted.slice(0, splitIdx);
  const test = sorted.slice(splitIdx);

  // Model 1: Naive Last Value
  const lastTrainVal = train[train.length - 1].qty;
  const naivePairs = test.map((pt) => ({
    date: pt.date,
    actual: pt.qty,
    predicted: round2(lastTrainVal),
  }));
  const naiveMetrics = calcMetrics(naivePairs);

  // Model 2: 7-day Rolling Mean Baseline (uses trailing 7 days of training window)
  const trailingWindow = train.slice(-7);
  const ma7Val = trailingWindow.reduce((s, p) => s + p.qty, 0) / trailingWindow.length;
  const ma7Pairs = test.map((pt) => ({
    date: pt.date,
    actual: pt.qty,
    predicted: round2(ma7Val),
  }));
  const ma7Metrics = calcMetrics(ma7Pairs);

  // Model 3: Damped Holt Smoothing + Day-of-Week Seasonal Factors (fit strictly on train)
  const dowFactorsTrain = fitDayOfWeekFactors(train);
  const deseasonalizedTrain = train.map((pt) => {
    const [y, m, d] = pt.date.split('-').map(Number);
    const dow = new Date(y, (m || 1) - 1, d || 1).getDay();
    return pt.qty / (dowFactorsTrain[dow] || 1);
  });
  const { level: trainLevel, trend: trainTrend } = fitHoltLevelAndTrend(deseasonalizedTrain);
  const holtPairs = test.map((pt, idx) => {
    const h = idx + 1;
    const damped = Math.pow(0.85, h);
    const [y, m, d] = pt.date.split('-').map(Number);
    const dow = new Date(y, (m || 1) - 1, d || 1).getDay();
    const raw = (trainLevel + trainTrend * h * damped) * (dowFactorsTrain[dow] || 1);
    return {
      date: pt.date,
      actual: pt.qty,
      predicted: round2(Math.max(0, raw)),
    };
  });
  const holtMetrics = calcMetrics(holtPairs);

  const models: ModelMetrics[] = [
    { key: 'naive_last', label: 'Naive Last-Day Baseline', ...naiveMetrics, predictions: naivePairs },
    { key: 'moving_avg_7', label: '7-Day Moving Average', ...ma7Metrics, predictions: ma7Pairs },
    { key: 'seasonal_holt', label: 'Damped Holt + Weekly Seasonal', ...holtMetrics, predictions: holtPairs },
  ];

  // Winner strictly by lowest RMSE on held-out test set
  const winner = [...models].sort((a, b) => a.rmse - b.rmse)[0];
  const rmseDeltaVsNaive = round2(naiveMetrics.rmse - winner.rmse);
  const beatsNaiveBaseline = winner.key !== 'naive_last' && winner.rmse < naiveMetrics.rmse;

  // Refit winning approach on full history to project forward horizonDays
  const fullDow = fitDayOfWeekFactors(sorted);
  const deseasonalizedFull = sorted.map((pt) => {
    const [y, m, d] = pt.date.split('-').map(Number);
    const dow = new Date(y, (m || 1) - 1, d || 1).getDay();
    return pt.qty / (fullDow[dow] || 1);
  });
  const { level: fullLevel, trend: fullTrend } = fitHoltLevelAndTrend(deseasonalizedFull);
  const fullMa7 = sorted.slice(-7).reduce((s, p) => s + p.qty, 0) / Math.min(7, sorted.length);
  const fullLast = sorted[sorted.length - 1].qty;

  const uncertaintyBand = Math.max(0.8, winner.rmse * 1.15);
  const futureSeries = Array.from({ length: horizonDays }, (_, i) => {
    const h = i + 1;
    const fDate = addDays(lastDate, h);
    let pred = fullMa7;
    if (winner.key === 'naive_last') {
      pred = fullLast;
    } else if (winner.key === 'seasonal_holt') {
      const [y, m, d] = fDate.split('-').map(Number);
      const dow = new Date(y, (m || 1) - 1, d || 1).getDay();
      const damped = Math.pow(0.85, h);
      pred = (fullLevel + fullTrend * h * damped) * (fullDow[dow] || 1);
    }
    const clean = round2(Math.max(0, pred));
    return {
      date: fDate,
      forecast: clean,
      lower: round2(Math.max(0, clean - uncertaintyBand)),
      upper: round2(clean + uncertaintyBand),
    };
  });

  const predictedHorizonTotal = Math.round(futureSeries.reduce((s, f) => s + f.forecast, 0));
  const predictedDailyDemand = round2(predictedHorizonTotal / horizonDays);

  const notes: string[] = [
    `Chronological validation: first ${train.length} days used for fitting; final ${test.length} days strictly held out (no future leakage).`,
    beatsNaiveBaseline
      ? `${winner.label} outperformed Naive Baseline by ${rmseDeltaVsNaive.toFixed(2)} RMSE units on the test window.`
      : `No complex model beat the simple baseline decisively; using lowest-RMSE model (${winner.label}).`,
  ];
  if (product.historySource === 'reference-demo') {
    notes.push('Accuracy note: tested on seeded reference series. Import real shop CSV sales history to validate real-world predictive accuracy.');
  }

  return {
    productId: product.id,
    sku: product.sku,
    productName: product.name,
    historyDays: n,
    historySource: product.historySource,
    status: 'ok',
    trainSize: train.length,
    testSize: test.length,
    avgDailyDemand: round2(simpleMean),
    predictedDailyDemand,
    predictedHorizonTotal,
    horizonDays,
    winningModel: winner.key,
    winningModelLabel: winner.label,
    beatsNaiveBaseline,
    rmseDeltaVsNaive,
    models,
    historySeries: sorted,
    futureSeries,
    notes,
  };
}

// ============================================================================
// Phase 1: Festival & Seasonal Intelligence
// ============================================================================

export interface FestivalSkuRecommendation {
  productId: string;
  sku: string;
  productName: string;
  category: Product['category'];
  unit: string;
  currentStock: number;
  onOrderQty: number;
  baselineDailyQty: number;
  upliftMultiplier: number;
  confidence: 'high' | 'moderate' | 'insufficient_evidence';
  evidenceSummary: string;
  extraDemandUnits: number;
  recommendedOrderQty: number;
  orderByDate: string;
  daysUntilOrderBy: number;
}

export interface FestivalAnalysis {
  festival: FestivalEvent;
  daysUntilStart: number;
  durationDays: number;
  isApplicableToShop: boolean;
  isActiveNow: boolean;
  statusLabel: 'Active now' | 'Upcoming' | 'Past event' | 'Other region';
  evidenceRecordCount: number;
  overallConfidence: 'high' | 'moderate' | 'insufficient_evidence';
  skuRecommendations: FestivalSkuRecommendation[];
  reasoning: string;
}

export function getOnOrderByProduct(purchaseOrders: PurchaseOrder[], shopId: string): Record<string, number> {
  const map: Record<string, number> = {};
  for (const po of purchaseOrders) {
    if (po.shopId !== shopId) continue;
    if (po.status !== 'ordered' && po.status !== 'partially_received') continue;
    for (const line of po.lines) {
      const remaining = Math.max(0, line.orderedQty - line.receivedQty);
      if (remaining > 0) {
        map[line.productId] = (map[line.productId] || 0) + remaining;
      }
    }
  }
  return map;
}

export function analyzeFestivalsForShop(
  festivals: FestivalEvent[],
  shop: Shop,
  products: Product[],
  suppliers: Supplier[],
  purchaseOrders: PurchaseOrder[],
  referenceDate: string
): FestivalAnalysis[] {
  const onOrderMap = getOnOrderByProduct(purchaseOrders, shop.id);
  const shopProducts = products.filter((p) => p.shopId === shop.id);

  return festivals
    .map((fest) => {
      const isApplicableToShop =
        fest.region === 'Pan-India' || shop.regions.includes(fest.region);
      const daysUntilStart = daysBetween(referenceDate, fest.startDate);
      const daysUntilEnd = daysBetween(referenceDate, fest.endDate);
      const durationDays = Math.max(1, daysBetween(fest.startDate, fest.endDate) + 1);
      const isActiveNow = daysUntilStart <= 0 && daysUntilEnd >= 0;

      let statusLabel: FestivalAnalysis['statusLabel'] = 'Upcoming';
      if (!isApplicableToShop) statusLabel = 'Other region';
      else if (daysUntilEnd < 0) statusLabel = 'Past event';
      else if (isActiveNow) statusLabel = 'Active now';

      const shopEvidence = fest.historicalEvidence.filter((e) => e.shopId === shop.id);
      const overallConfidence: FestivalAnalysis['overallConfidence'] =
        shopEvidence.length >= 3 ? 'high' : shopEvidence.length >= 1 ? 'moderate' : 'insufficient_evidence';

      const relevantProducts = shopProducts.filter((p) =>
        fest.relevantCategories.includes(p.category)
      );

      const skuRecommendations: FestivalSkuRecommendation[] = relevantProducts.map((p) => {
        const catEvidence = shopEvidence.filter((e) => e.category === p.category);
        const onOrderQty = onOrderMap[p.id] || 0;
        const meanDaily =
          p.dailySales.length > 0
            ? p.dailySales.reduce((s, d) => s + d.qty, 0) / p.dailySales.length
            : 1;
        const supplier = suppliers.find((s) => s.id === p.preferredSupplierId && s.active);
        const leadDays = supplier ? supplier.leadTimeDays : 4;
        const orderByDate = addDays(
          fest.startDate,
          -(fest.procurementLeadBufferDays + leadDays)
        );
        const daysUntilOrderBy = daysBetween(referenceDate, orderByDate);

        if (catEvidence.length === 0) {
          return {
            productId: p.id,
            sku: p.sku,
            productName: p.name,
            category: p.category,
            unit: p.unit,
            currentStock: p.currentStock,
            onOrderQty,
            baselineDailyQty: round2(meanDaily),
            upliftMultiplier: 1,
            confidence: 'insufficient_evidence',
            evidenceSummary: `No prior ${fest.name} sales logs for ${p.category} in ${shop.name}. Uplift not invented.`,
            extraDemandUnits: 0,
            recommendedOrderQty: 0,
            orderByDate,
            daysUntilOrderBy,
          };
        }

        const totalRatio = catEvidence.reduce((acc, ev) => {
          const r = ev.baselineAvgDailyQty > 0 ? ev.festivalAvgDailyQty / ev.baselineAvgDailyQty : 1;
          return acc + r;
        }, 0);
        const upliftMultiplier = round2(Math.max(1, totalRatio / catEvidence.length));
        const extraDaily = meanDaily * (upliftMultiplier - 1);
        const extraDemandUnits = Math.ceil(extraDaily * durationDays);
        const targetCover = Math.ceil(meanDaily * (durationDays + shop.safetyStockDays) + extraDemandUnits);
        const effectiveStock = p.currentStock + onOrderQty;
        const recommendedOrderQty = Math.max(0, targetCover - effectiveStock);
        const years = catEvidence.map((e) => e.year).join(', ');
        const pct = Math.round((upliftMultiplier - 1) * 100);

        return {
          productId: p.id,
          sku: p.sku,
          productName: p.name,
          category: p.category,
          unit: p.unit,
          currentStock: p.currentStock,
          onOrderQty,
          baselineDailyQty: round2(meanDaily),
          upliftMultiplier,
          confidence: catEvidence.length >= 2 ? 'high' : 'moderate',
          evidenceSummary: `+${pct}% avg demand uplift observed across ${catEvidence.length} comparable year(s) (${years}) for ${p.category}.`,
          extraDemandUnits,
          recommendedOrderQty,
          orderByDate,
          daysUntilOrderBy,
        };
      });

      const reasoning = !isApplicableToShop
        ? `Configured for ${fest.region}, which is outside ${shop.name}'s active regions (${shop.regions.join(', ')}).`
        : shopEvidence.length === 0
          ? `Insufficient historical evidence for ${shop.name}. Add comparable festival-period sales records before trusting uplift estimates.`
          : `Based on ${shopEvidence.length} comparable period observation(s) in ${shop.name} across ${[...new Set(shopEvidence.map((e) => e.category))].join(', ')}.`;

      return {
        festival: fest,
        daysUntilStart,
        durationDays,
        isApplicableToShop,
        isActiveNow,
        statusLabel,
        evidenceRecordCount: shopEvidence.length,
        overallConfidence,
        skuRecommendations,
        reasoning,
      };
    })
    .sort((a, b) => {
      if (a.isApplicableToShop !== b.isApplicableToShop) return a.isApplicableToShop ? -1 : 1;
      return a.daysUntilStart - b.daysUntilStart;
    });
}

// ============================================================================
// Phase 2: Location-Based Market Price Comparison
// ============================================================================

export interface MarketDistanceItem {
  market: MarketLocation;
  distanceKm: number;
  observationCount: number;
  freshObservationCount: number;
  isSameCity: boolean;
}

export interface ProductMarketComparisonRow {
  productId: string;
  sku: string;
  productName: string;
  unit: string;
  supplierCost: number;
  selectedMarketPrice: number | null;
  selectedMarketDate: string | null;
  selectedMarketSource: string | null;
  selectedMarketStatus: 'fresh' | 'stale' | 'unavailable';
  savingsPerUnitVsSelected: number | null;
  bestFreshMarketName: string | null;
  bestFreshMarketId: string | null;
  bestFreshPrice: number | null;
  bestFreshDistanceKm: number | null;
  bestFreshSavingsPerUnit: number | null;
  opportunityNote: string;
}

export function getMarketsRankedByDistance(
  shop: Shop,
  markets: MarketLocation[],
  observations: MarketPriceObservation[],
  referenceDate: string
): MarketDistanceItem[] {
  return markets
    .map((market) => {
      const mObs = observations.filter((o) => o.marketId === market.id);
      const freshObs = mObs.filter(
        (o) =>
          o.reliability === 'reference_verified' &&
          daysBetween(o.observedDate, referenceDate) <= MARKET_STALE_DAYS_THRESHOLD
      );
      return {
        market,
        distanceKm: round2(haversineKm(shop.latitude, shop.longitude, market.latitude, market.longitude)),
        observationCount: mObs.length,
        freshObservationCount: freshObs.length,
        isSameCity: market.city.toLowerCase() === shop.city.toLowerCase(),
      };
    })
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

export function compareProductMarketPrices(
  shop: Shop,
  products: Product[],
  markets: MarketLocation[],
  observations: MarketPriceObservation[],
  selectedMarketId: string,
  referenceDate: string
): ProductMarketComparisonRow[] {
  const shopProducts = products.filter((p) => p.shopId === shop.id);
  const marketMap = new Map(markets.map((m) => [m.id, m]));

  return shopProducts.map((product) => {
    const selectedObs = observations.find(
      (o) => o.marketId === selectedMarketId && o.sku === product.sku
    );
    let selectedMarketStatus: ProductMarketComparisonRow['selectedMarketStatus'] = 'unavailable';
    if (selectedObs) {
      const age = daysBetween(selectedObs.observedDate, referenceDate);
      selectedMarketStatus =
        selectedObs.reliability === 'reference_verified' && age <= MARKET_STALE_DAYS_THRESHOLD
          ? 'fresh'
          : 'stale';
    }

    const savingsPerUnitVsSelected =
      selectedObs && selectedMarketStatus === 'fresh'
        ? round2(product.unitCost - selectedObs.wholesaleUnitPrice)
        : null;

    // Best fresh market across ALL locations (preferring within 150km or showing exact distance)
    const freshObsAll = observations.filter((o) => {
      if (o.sku !== product.sku) return false;
      const age = daysBetween(o.observedDate, referenceDate);
      return o.reliability === 'reference_verified' && age <= MARKET_STALE_DAYS_THRESHOLD;
    });
    const bestFresh = [...freshObsAll].sort((a, b) => a.wholesaleUnitPrice - b.wholesaleUnitPrice)[0];
    const bestMarketObj = bestFresh ? marketMap.get(bestFresh.marketId) : undefined;
    const bestFreshDistanceKm = bestMarketObj
      ? round2(haversineKm(shop.latitude, shop.longitude, bestMarketObj.latitude, bestMarketObj.longitude))
      : null;
    const bestFreshSavingsPerUnit = bestFresh
      ? round2(product.unitCost - bestFresh.wholesaleUnitPrice)
      : null;

    let opportunityNote = 'No reliable local benchmark available — keep current supplier quote.';
    if (selectedMarketStatus === 'stale' && selectedObs) {
      opportunityNote = `Observation at selected market is stale (${daysBetween(selectedObs.observedDate, referenceDate)}d old). Excluded from automated savings.`;
    } else if (bestFresh && bestMarketObj && bestFreshSavingsPerUnit !== null && bestFreshSavingsPerUnit > 0) {
      opportunityNote = `Potential saving of ₹${bestFreshSavingsPerUnit.toFixed(0)}/${product.unit} at ${bestMarketObj.name} (${bestFreshDistanceKm} km away; verify freight before switching).`;
    } else if (selectedObs && selectedMarketStatus === 'fresh' && savingsPerUnitVsSelected !== null && savingsPerUnitVsSelected <= 0) {
      opportunityNote = 'Current supplier rate is already competitive with selected benchmark.';
    }

    return {
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      unit: product.unit,
      supplierCost: product.unitCost,
      selectedMarketPrice: selectedObs ? selectedObs.wholesaleUnitPrice : null,
      selectedMarketDate: selectedObs ? selectedObs.observedDate : null,
      selectedMarketSource: selectedObs ? selectedObs.sourceLabel : null,
      selectedMarketStatus,
      savingsPerUnitVsSelected,
      bestFreshMarketName: bestMarketObj ? bestMarketObj.name : null,
      bestFreshMarketId: bestMarketObj ? bestMarketObj.id : null,
      bestFreshPrice: bestFresh ? bestFresh.wholesaleUnitPrice : null,
      bestFreshDistanceKm,
      bestFreshSavingsPerUnit,
      opportunityNote,
    };
  });
}

// ============================================================================
// Phase 3: CAPI Intelligent Procurement Optimizer
// ============================================================================

export interface CapiRecommendationItem {
  productId: string;
  sku: string;
  productName: string;
  category: Product['category'];
  unit: string;
  currentStock: number;
  onOrderQty: number;
  effectiveStock: number;
  reorderLevel: number;
  forecastDailyDemand: number;
  forecastStatus: 'ok' | 'insufficient_history';
  daysOfCoverRemaining: number;
  festivalBoostUnits: number;
  festivalName: string | null;
  targetQty: number;
  rawRecommendedQty: number;
  allocatedQty: number;
  status: 'funded' | 'partial_budget' | 'deferred_budget' | 'sufficient_stock';
  supplierId: string;
  supplierName: string;
  supplierLeadTimeDays: number;
  unitCost: number;
  totalEstimatedCost: number;
  whereToPurchase: string;
  whenToPurchase: string;
  marketSavingsHint: string | null;
  priorityScore: number;
  reasons: string[];
  warnings: string[];
}

export interface CapiPlanResult {
  shopId: string;
  budget: number;
  totalEstimatedCost: number;
  remainingBudget: number;
  fundedCount: number;
  partialCount: number;
  deferredCount: number;
  doubleCountAvoidedUnits: number;
  recommendations: CapiRecommendationItem[];
  horizonDays: number;
  generatedDate: string;
}

export function computeCapiPlan(params: {
  shop: Shop;
  products: Product[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  festivals: FestivalEvent[];
  markets: MarketLocation[];
  marketPrices: MarketPriceObservation[];
  selectedMarketId: string;
  budget: number;
  referenceDate: string;
  horizonDays?: number;
}): CapiPlanResult {
  const {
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
    horizonDays = 14,
  } = params;

  const shopProducts = products.filter((p) => p.shopId === shop.id);
  const activeSuppliers = suppliers.filter((s) => s.shopId === shop.id && s.active);
  const onOrderMap = getOnOrderByProduct(purchaseOrders, shop.id);

  // Applicable upcoming festivals starting within 35 days
  const festAnalyses = analyzeFestivalsForShop(
    festivals,
    shop,
    products,
    suppliers,
    purchaseOrders,
    referenceDate
  ).filter((fa) => fa.isApplicableToShop && fa.daysUntilStart >= -2 && fa.daysUntilStart <= 35);

  const marketCompRows = compareProductMarketPrices(
    shop,
    products,
    markets,
    marketPrices,
    selectedMarketId,
    referenceDate
  );
  const marketCompBySku = new Map(marketCompRows.map((r) => [r.sku, r]));

  let doubleCountAvoidedUnits = 0;

  const candidates: Omit<CapiRecommendationItem, 'allocatedQty' | 'status' | 'totalEstimatedCost'>[] = shopProducts.map((p) => {
    const forecast = evaluateProductForecast(p, horizonDays, 0.75);
    const onOrderQty = onOrderMap[p.id] || 0;
    doubleCountAvoidedUnits += onOrderQty;
    const effectiveStock = p.currentStock + onOrderQty;

    // Pick best active supplier offering this SKU (preferring quoted available price, else preferred active supplier)
    const quotedSuppliers = activeSuppliers
      .map((s) => ({ supplier: s, quote: s.skuQuotes[p.sku] }))
      .filter((x) => x.quote && x.quote.available);
    const bestQuoteEntry = quotedSuppliers.sort((a, b) => a.quote!.unitPrice - b.quote!.unitPrice)[0];
    const fallbackSupplier =
      activeSuppliers.find((s) => s.id === p.preferredSupplierId) || activeSuppliers[0];
    const chosenSupplier = bestQuoteEntry ? bestQuoteEntry.supplier : fallbackSupplier;
    const unitCost = bestQuoteEntry ? bestQuoteEntry.quote!.unitPrice : p.unitCost;
    const leadTimeDays = chosenSupplier ? chosenSupplier.leadTimeDays : 4;

    // Check festival boost for this SKU (only when sufficient evidence exists!)
    let festivalBoostUnits = 0;
    let festivalName: string | null = null;
    let festivalOrderBy: string | null = null;
    const reasons: string[] = [];
    const warnings: string[] = [];

    for (const fa of festAnalyses) {
      const rec = fa.skuRecommendations.find((r) => r.productId === p.id);
      if (rec && rec.confidence !== 'insufficient_evidence' && rec.extraDemandUnits > 0) {
        if (rec.extraDemandUnits > festivalBoostUnits) {
          festivalBoostUnits = rec.extraDemandUnits;
          festivalName = fa.festival.name;
          festivalOrderBy = rec.orderByDate;
        }
      } else if (rec && rec.confidence === 'insufficient_evidence') {
        warnings.push(`${fa.festival.name}: insufficient historical evidence — uplift ignored.`);
      }
    }

    const safetyUnits = Math.ceil(forecast.predictedDailyDemand * shop.safetyStockDays);
    const baseHorizonDemand = forecast.predictedHorizonTotal;
    const targetQty = Math.max(p.reorderLevel, baseHorizonDemand + safetyUnits + festivalBoostUnits);
    const rawRecommendedQty = Math.max(0, targetQty - effectiveStock);

    const daysOfCoverRemaining =
      forecast.predictedDailyDemand > 0.05
        ? round2(effectiveStock / forecast.predictedDailyDemand)
        : 999;

    // Explainability trail
    reasons.push(
      `Position: ${p.currentStock} on hand + ${onOrderQty} already on order = ${effectiveStock} effective ${p.unit}(s) vs target ${targetQty}.`
    );
    if (onOrderQty > 0) {
      reasons.push(`Deducted ${onOrderQty} ${p.unit}(s) from open purchase orders to avoid double-ordering.`);
    }
    if (forecast.status === 'ok') {
      reasons.push(
        `Forecast (${forecast.winningModelLabel}): ${forecast.predictedDailyDemand.toFixed(1)} ${p.unit}/day (${baseHorizonDemand} over ${horizonDays}d).`
      );
    } else {
      warnings.push(
        `Sparse sales history (${forecast.historyDays}d). Used conservative daily mean (${forecast.avgDailyDemand.toFixed(1)}/day).`
      );
    }
    if (festivalBoostUnits > 0 && festivalName) {
      reasons.push(`Festival signal (${festivalName}): +${festivalBoostUnits} ${p.unit}(s) from comparable prior-year evidence.`);
    }

    const mRow = marketCompBySku.get(p.sku);
    let marketSavingsHint: string | null = null;
    let whereToPurchase = chosenSupplier
      ? `${chosenSupplier.name} (${chosenSupplier.locality})`
      : 'Manual supplier required';

    if (mRow && mRow.bestFreshSavingsPerUnit !== null && mRow.bestFreshSavingsPerUnit > 0 && mRow.bestFreshMarketName) {
      marketSavingsHint = `Benchmark ₹${mRow.bestFreshPrice} at ${mRow.bestFreshMarketName} (${mRow.bestFreshDistanceKm} km) vs supplier ₹${unitCost} (save ₹${(unitCost - (mRow.bestFreshPrice || 0)).toFixed(0)}/${p.unit} pre-freight)`;
      if ((mRow.bestFreshPrice || unitCost) < unitCost) {
        whereToPurchase = `${chosenSupplier ? chosenSupplier.name : 'Supplier'} — or compare ${mRow.bestFreshMarketName}`;
      }
    } else if (mRow && mRow.selectedMarketStatus === 'stale') {
      warnings.push('Selected market price observation is stale (>14 days old); excluded from automatic routing.');
    }

    // Check unavailable supplier quote
    if (chosenSupplier) {
      const prefQuote = suppliers.find((s) => s.id === p.preferredSupplierId)?.skuQuotes[p.sku];
      if (prefQuote && !prefQuote.available) {
        warnings.push(`Preferred supplier marked ${p.sku} unavailable; routed to ${chosenSupplier.name}.`);
      }
    } else {
      warnings.push('No active supplier available for this SKU.');
    }

    const whenToPurchase =
      rawRecommendedQty === 0
        ? 'No order needed now'
        : daysOfCoverRemaining <= leadTimeDays + 2
          ? `Order today (cover ${daysOfCoverRemaining.toFixed(1)}d vs ${leadTimeDays}d lead)`
          : festivalOrderBy && daysBetween(referenceDate, festivalOrderBy) <= 7
            ? `Order by ${festivalOrderBy} (festival lead buffer)`
            : `Order within ${Math.max(1, Math.floor(daysOfCoverRemaining - leadTimeDays - 2))} day(s)`;

    // Priority score strictly for budget-allocation ordering (internal sorting only, not shown as fake AI score)
    const urgency =
      rawRecommendedQty === 0
        ? 0
        : (1000 / Math.max(0.5, daysOfCoverRemaining)) +
          (p.currentStock < p.reorderLevel ? 80 : 0) +
          (festivalBoostUnits > 0 ? 50 : 0) +
          (p.sellingPrice - unitCost) * 0.05;

    return {
      productId: p.id,
      sku: p.sku,
      productName: p.name,
      category: p.category,
      unit: p.unit,
      currentStock: p.currentStock,
      onOrderQty,
      effectiveStock,
      reorderLevel: p.reorderLevel,
      forecastDailyDemand: forecast.predictedDailyDemand,
      forecastStatus: forecast.status,
      daysOfCoverRemaining,
      festivalBoostUnits,
      festivalName,
      targetQty,
      rawRecommendedQty,
      supplierId: chosenSupplier ? chosenSupplier.id : '',
      supplierName: chosenSupplier ? chosenSupplier.name : 'Unassigned',
      supplierLeadTimeDays: leadTimeDays,
      unitCost,
      whereToPurchase,
      whenToPurchase,
      marketSavingsHint,
      priorityScore: round2(urgency),
      reasons,
      warnings,
    };
  });

  // Sort by urgency descending so limited budget funds the highest-risk stockouts first.
  candidates.sort((a, b) => b.priorityScore - a.priorityScore);

  let remainingBudget = Math.max(0, budget);
  let totalEstimatedCost = 0;
  let fundedCount = 0;
  let partialCount = 0;
  let deferredCount = 0;

  const recommendations: CapiRecommendationItem[] = candidates.map((c) => {
    if (c.rawRecommendedQty <= 0) {
      return {
        ...c,
        allocatedQty: 0,
        status: 'sufficient_stock',
        totalEstimatedCost: 0,
      };
    }

    const fullCost = c.rawRecommendedQty * c.unitCost;
    if (!c.supplierId || c.unitCost <= 0) {
      deferredCount += 1;
      return {
        ...c,
        allocatedQty: 0,
        status: 'deferred_budget',
        totalEstimatedCost: 0,
        warnings: [...c.warnings, 'Deferred because no valid supplier or unit cost is assigned.'],
      };
    }

    if (fullCost <= remainingBudget) {
      remainingBudget -= fullCost;
      totalEstimatedCost += fullCost;
      fundedCount += 1;
      return {
        ...c,
        allocatedQty: c.rawRecommendedQty,
        status: 'funded',
        totalEstimatedCost: round2(fullCost),
      };
    }

    // Partial fit inside remaining budget without ever exceeding total budget
    const maxAffordableQty = Math.floor(remainingBudget / c.unitCost);
    if (maxAffordableQty >= 1) {
      const partialCost = maxAffordableQty * c.unitCost;
      remainingBudget -= partialCost;
      totalEstimatedCost += partialCost;
      partialCount += 1;
      return {
        ...c,
        allocatedQty: maxAffordableQty,
        status: 'partial_budget',
        totalEstimatedCost: round2(partialCost),
        reasons: [
          ...c.reasons,
          `Budget cap trimmed quantity from ${c.rawRecommendedQty} to ${maxAffordableQty} ${c.unit}(s) to stay within available budget.`,
        ],
      };
    }

    deferredCount += 1;
    return {
      ...c,
      allocatedQty: 0,
      status: 'deferred_budget',
      totalEstimatedCost: 0,
      reasons: [
        ...c.reasons,
        `Deferred: remaining budget (₹${Math.round(remainingBudget)}) is below 1 unit cost (₹${c.unitCost}).`,
      ],
    };
  });

  return {
    shopId: shop.id,
    budget: round2(budget),
    totalEstimatedCost: round2(totalEstimatedCost),
    remainingBudget: round2(remainingBudget),
    fundedCount,
    partialCount,
    deferredCount,
    doubleCountAvoidedUnits,
    recommendations,
    horizonDays,
    generatedDate: referenceDate,
  };
}
