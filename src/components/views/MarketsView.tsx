import React, { useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import type {
  MarketLocation,
  MarketPriceObservation,
  NavSection,
  Product,
  Shop,
  UserRole,
} from '../../types/domain';
import {
  compareProductMarketPrices,
  getMarketsRankedByDistance,
} from '../../lib/engines';
import {
  formatINR,
  formatShortDate,
  isValidCoordinates,
  uid,
} from '../../lib/utils';
import {
  Button,
  FieldLabel,
  Input,
  Modal,
  PageIntro,
  Select,
  StatusText,
  Surface,
} from '../ui/Primitives';
import { LiveMarketPricesPanel } from './LiveMarketPricesPanel';

export function MarketsView({
  shop,
  role,
  products,
  markets,
  observations,
  selectedMarketId,
  referenceDate,
  onSelectMarket,
  onUpdateShopLocation,
  onAddObservation,
  onNavigate,
}: {
  shop: Shop;
  role: UserRole;
  products: Product[];
  markets: MarketLocation[];
  observations: MarketPriceObservation[];
  selectedMarketId: string;
  referenceDate: string;
  onSelectMarket: (marketId: string) => void;
  onUpdateShopLocation: (patch: Partial<Pick<Shop, 'address' | 'locality' | 'city' | 'state' | 'latitude' | 'longitude'>>) => void;
  onAddObservation: (obs: MarketPriceObservation) => void;
  onNavigate: (section: NavSection) => void;
}) {
  const [locModalOpen, setLocModalOpen] = useState(false);
  const [obsModalOpen, setObsModalOpen] = useState(false);

  // Location form state
  const [addr, setAddr] = useState(shop.address);
  const [locality, setLocality] = useState(shop.locality);
  const [city, setCity] = useState(shop.city);
  const [stateName, setStateName] = useState(shop.state);
  const [lat, setLat] = useState(String(shop.latitude));
  const [lon, setLon] = useState(String(shop.longitude));
  const [locError, setLocError] = useState('');

  // Observation form state
  const shopProducts = useMemo(
    () => products.filter((p) => p.shopId === shop.id),
    [products, shop.id]
  );
  const [obsSku, setObsSku] = useState(shopProducts[0]?.sku || '');
  const [obsPrice, setObsPrice] = useState('');
  const [obsDate, setObsDate] = useState(referenceDate);
  const [obsSource, setObsSource] = useState('Field Quote (Verified by Shop)');
  const [obsError, setObsError] = useState('');

  useEffect(() => {
    setLocModalOpen(false);
    setObsModalOpen(false);
    setLocError('');
    setObsError('');
    setObsSku(shopProducts[0]?.sku || '');
    setObsPrice('');
  }, [shop.id]);

  const canEdit = role !== 'cashier';

  const rankedMarkets = useMemo(
    () => getMarketsRankedByDistance(shop, markets, observations, referenceDate),
    [shop, markets, observations, referenceDate]
  );

  const activeMarketItem =
    rankedMarkets.find((m) => m.market.id === selectedMarketId) || rankedMarkets[0];

  const comparisonRows = useMemo(
    () =>
      compareProductMarketPrices(
        shop,
        products,
        markets,
        observations,
        activeMarketItem?.market.id || '',
        referenceDate
      ),
    [shop, products, markets, observations, activeMarketItem, referenceDate]
  );

  // Compute SVG map coordinates projected around the active shop + nearby markets (<120 km)
  const mapPoints = useMemo(() => {
    const localMarkets = rankedMarkets.filter((m) => m.distanceKm <= 120);
    const lats = [shop.latitude, ...localMarkets.map((m) => m.market.latitude)];
    const lons = [shop.longitude, ...localMarkets.map((m) => m.market.longitude)];
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLon = Math.min(...lons);
    const maxLon = Math.max(...lons);
    const latSpan = Math.max(0.06, (maxLat - minLat) * 1.4);
    const lonSpan = Math.max(0.06, (maxLon - minLon) * 1.4);
    const centerLat = (minLat + maxLat) / 2;
    const centerLon = (minLon + maxLon) / 2;

    const project = (la: number, lo: number) => ({
      x: 240 + ((lo - centerLon) / lonSpan) * 340,
      y: 125 - ((la - centerLat) / latSpan) * 180,
    });

    return {
      shopPos: project(shop.latitude, shop.longitude),
      markets: localMarkets.map((item) => ({
        ...item,
        pos: project(item.market.latitude, item.market.longitude),
      })),
    };
  }, [shop, rankedMarkets]);

  const handleLocationSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numLat = Number(lat);
    const numLon = Number(lon);
    if (!isValidCoordinates(numLat, numLon)) {
      setLocError('Enter valid coordinates: latitude (-90 to 90), longitude (-180 to 180).');
      return;
    }
    if (!locality.trim() || !city.trim()) {
      setLocError('Locality and city are required.');
      return;
    }
    onUpdateShopLocation({
      address: addr.trim(),
      locality: locality.trim(),
      city: city.trim(),
      state: stateName.trim(),
      latitude: numLat,
      longitude: numLon,
    });
    setLocError('');
    setLocModalOpen(false);
  };

  const handleObsSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const p = shopProducts.find((item) => item.sku === obsSku);
    const priceNum = Number(obsPrice);
    if (!p || !activeMarketItem) {
      setObsError('Select a product SKU and comparison market first.');
      return;
    }
    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      setObsError('Enter a valid wholesale unit price greater than 0.');
      return;
    }
    onAddObservation({
      id: uid('mp'),
      marketId: activeMarketItem.market.id,
      sku: p.sku,
      productName: p.name,
      unit: p.unit,
      wholesaleUnitPrice: priceNum,
      observedDate: obsDate,
      sourceLabel: obsSource.trim() || 'Manual Market Quote',
      reliability: 'reference_verified',
    });
    setObsPrice('');
    setObsError('');
    setObsModalOpen(false);
  };

  const openLocationEditor = () => {
    setAddr(shop.address);
    setLocality(shop.locality);
    setCity(shop.city);
    setStateName(shop.state);
    setLat(String(shop.latitude));
    setLon(String(shop.longitude));
    setLocError('');
    setLocModalOpen(true);
  };

  const freshOpportunities = comparisonRows.filter(
    (r) => r.bestFreshSavingsPerUnit !== null && r.bestFreshSavingsPerUnit > 0
  ).length;

  return (
    <div className="space-y-6">
      <PageIntro
        meta={`Phase 2 · ${shop.locality}, ${shop.city} (${shop.latitude.toFixed(4)}°N, ${shop.longitude.toFixed(4)}°E)`}
        title="Location-Based Market Intelligence"
        subtitle="Compare supplier quotes against regional wholesale hubs using validated shop coordinates and explicit source/date provenance. Reference catalog records are clearly labeled and stale entries (>14d) are excluded from automated savings."
        actions={
          <>
            {canEdit && (
              <Button variant="secondary" size="sm" onClick={openLocationEditor}>
                Edit Shop Location
              </Button>
            )}
            <Button variant="primary" size="sm" onClick={() => onNavigate('capi')}>
              Integrate in CAPI
            </Button>
          </>
        }
      />

      {/* Live AI web-grounded daily price updates */}
      <LiveMarketPricesPanel key={shop.id} shop={shop} products={products} />

      {/* Explicit data-provenance notice for offline mandi comparison table below */}
      <Surface className="px-5 py-3.5 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <p className="text-xs text-slate-700 leading-relaxed">
          <span className="font-semibold text-slate-900">Offline reference table:</span>{' '}
          The regional mandi comparison table below uses illustrative local reference sheets for offline demonstration. Use <span className="font-medium">Daily Internet Market Price Updates</span> above for live web-grounded price checks, or log real field quotes directly.
        </p>
        {canEdit && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setObsSku(shopProducts[0]?.sku || '');
              setObsModalOpen(true);
            }}
          >
            <Plus className="w-3.5 h-3.5" /> Log Quote
          </Button>
        )}
      </Surface>

      {/* Coordinate map & ranked nearby markets */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <Surface className="lg:col-span-6 p-5 flex flex-col">
          <div className="flex items-start justify-between gap-3 mb-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Coordinate Proximity Plot
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Great-circle Haversine distances from {shop.name} ({mapPoints.markets.length} regional hub(s) within 120 km)
              </p>
            </div>
          </div>

          <div className="flex-1 min-h-[250px] bg-slate-50 border border-slate-200 rounded-md overflow-hidden flex items-center justify-center">
            <svg viewBox="0 0 480 250" className="w-full h-full" role="img" aria-label="Relative locations of shop and nearby wholesale markets">
              {/* Subtle coordinate grid */}
              <defs>
                <pattern id="coordGrid" width="40" height="40" patternUnits="userSpaceOnUse">
                  <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#e2e8f0" strokeWidth="0.7" />
                </pattern>
              </defs>
              <rect width="480" height="250" fill="url(#coordGrid)" />

              {/* Distance connector lines */}
              {mapPoints.markets.map((m) => {
                const isSelected = activeMarketItem?.market.id === m.market.id;
                return (
                  <g key={`line-${m.market.id}`}>
                    <line
                      x1={mapPoints.shopPos.x}
                      y1={mapPoints.shopPos.y}
                      x2={m.pos.x}
                      y2={m.pos.y}
                      stroke={isSelected ? '#0f5c52' : '#94a3b8'}
                      strokeWidth={isSelected ? 1.8 : 1}
                      strokeDasharray={isSelected ? undefined : '4 3'}
                    />
                    <text
                      x={(mapPoints.shopPos.x + m.pos.x) / 2}
                      y={(mapPoints.shopPos.y + m.pos.y) / 2 - 4}
                      fontSize="9"
                      fill={isSelected ? '#0f5c52' : '#64748b'}
                      textAnchor="middle"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {m.distanceKm.toFixed(1)} km
                    </text>
                  </g>
                );
              })}

              {/* Market pins */}
              {mapPoints.markets.map((m) => {
                const isSelected = activeMarketItem?.market.id === m.market.id;
                return (
                  <g
                    key={m.market.id}
                    className="cursor-pointer"
                    onClick={() => onSelectMarket(m.market.id)}
                  >
                    <circle
                      cx={m.pos.x}
                      cy={m.pos.y}
                      r={isSelected ? 7 : 5.5}
                      fill={isSelected ? '#0f5c52' : '#ffffff'}
                      stroke={isSelected ? '#0f5c52' : '#334155'}
                      strokeWidth={2}
                    />
                    <text
                      x={m.pos.x}
                      y={m.pos.y + 18}
                      fontSize="10"
                      fontWeight={isSelected ? '600' : '400'}
                      fill="#0f172a"
                      textAnchor="middle"
                    >
                      {m.market.name.split(' ')[0]} {m.market.name.split(' ')[1] || ''}
                    </text>
                  </g>
                );
              })}

              {/* Active Shop marker */}
              <g>
                <rect
                  x={mapPoints.shopPos.x - 6}
                  y={mapPoints.shopPos.y - 6}
                  width={12}
                  height={12}
                  rx={2}
                  fill="#0f172a"
                  stroke="#ffffff"
                  strokeWidth={2}
                />
                <text
                  x={mapPoints.shopPos.x}
                  y={mapPoints.shopPos.y - 12}
                  fontSize="10"
                  fontWeight="700"
                  fill="#0f172a"
                  textAnchor="middle"
                >
                  {shop.name}
                </text>
              </g>
            </svg>
          </div>
          <p className="text-[11px] text-slate-500 mt-2.5">
            Square marker: {shop.address}. Click any circular hub marker to change the comparison location.
          </p>
        </Surface>

        <Surface className="lg:col-span-6 overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Available Comparison Markets
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Ranked by distance from active shop coordinates
              </p>
            </div>
            <span className="text-xs text-slate-500 tabular-nums">
              {freshOpportunities} SKUs with savings
            </span>
          </div>
          <div className="divide-y divide-slate-100 flex-1 overflow-y-auto">
            {rankedMarkets.map((item) => {
              const selected = activeMarketItem?.market.id === item.market.id;
              return (
                <button
                  key={item.market.id}
                  onClick={() => onSelectMarket(item.market.id)}
                  className={`w-full text-left px-5 py-3.5 transition-colors cursor-pointer ${
                    selected ? 'bg-[#eaf3f1]' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-medium ${
                          selected ? 'text-[#0f5c52]' : 'text-slate-900'
                        }`}
                      >
                        {item.market.name}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {item.market.locality}, {item.market.city} · {item.market.marketType}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {item.market.operatingDays} · {item.freshObservationCount} fresh / {item.observationCount} total quotes
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-mono tabular-nums font-medium text-slate-900">
                        {item.distanceKm.toFixed(1)} km
                      </p>
                      <StatusText tone={selected ? 'brand' : item.isSameCity ? 'positive' : 'neutral'}>
                        {selected ? 'Selected' : item.isSameCity ? 'Same city' : item.market.state}
                      </StatusText>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </Surface>
      </div>

      {/* Product price comparison table */}
      <Surface className="overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              SKU Price Comparison — {activeMarketItem?.market.name || 'No market selected'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compares current supplier unit cost against selected benchmark and lowest fresh regional quote
            </p>
          </div>
          <div className="w-full sm:w-64">
            <label htmlFor="market-select" className="sr-only">
              Comparison Market
            </label>
            <Select
              id="market-select"
              value={activeMarketItem?.market.id || ''}
              onChange={(e) => onSelectMarket(e.target.value)}
            >
              {rankedMarkets.map((item) => (
                <option key={item.market.id} value={item.market.id}>
                  {item.market.name} ({item.distanceKm.toFixed(1)} km)
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left font-medium px-5 py-2.5">Product</th>
                <th className="text-right font-medium px-3 py-2.5">Supplier Cost</th>
                <th className="text-right font-medium px-3 py-2.5">Selected Market</th>
                <th className="text-right font-medium px-3 py-2.5">Best Fresh Hub</th>
                <th className="text-left font-medium px-5 py-2.5">Source / Fallback Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {comparisonRows.map((row) => (
                <tr key={row.productId} className="align-top hover:bg-slate-50/70">
                  <td className="px-5 py-3">
                    <p className="font-medium text-slate-900">{row.productName}</p>
                    <p className="text-xs text-slate-500 font-mono">{row.sku}</p>
                  </td>
                  <td className="text-right px-3 py-3 font-mono tabular-nums text-slate-900 whitespace-nowrap">
                    {formatINR(row.supplierCost)}
                    <span className="text-xs text-slate-400">/{row.unit}</span>
                  </td>
                  <td className="text-right px-3 py-3 whitespace-nowrap">
                    {row.selectedMarketStatus === 'unavailable' ? (
                      <StatusText tone="neutral">Unavailable</StatusText>
                    ) : (
                      <div>
                        <p className="font-mono tabular-nums text-slate-900">
                          {formatINR(row.selectedMarketPrice || 0)}
                        </p>
                        <StatusText
                          tone={row.selectedMarketStatus === 'fresh' ? 'positive' : 'warning'}
                        >
                          {row.selectedMarketStatus === 'fresh'
                            ? formatShortDate(row.selectedMarketDate || '')
                            : `Stale (${formatShortDate(row.selectedMarketDate || '')})`}
                        </StatusText>
                      </div>
                    )}
                  </td>
                  <td className="text-right px-3 py-3 whitespace-nowrap">
                    {row.bestFreshPrice !== null ? (
                      <div>
                        <p className="font-mono tabular-nums font-medium text-slate-900">
                          {formatINR(row.bestFreshPrice)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {row.bestFreshMarketName} · {row.bestFreshDistanceKm} km
                        </p>
                        {row.bestFreshSavingsPerUnit !== null && row.bestFreshSavingsPerUnit > 0 && (
                          <StatusText tone="positive">
                            Save {formatINR(row.bestFreshSavingsPerUnit)}/{row.unit}
                          </StatusText>
                        )}
                      </div>
                    ) : (
                      <StatusText tone="neutral">No fresh quote</StatusText>
                    )}
                  </td>
                  <td className="px-5 py-3 text-xs text-slate-600 max-w-xs leading-relaxed">
                    <p>{row.opportunityNote}</p>
                    {row.selectedMarketSource && (
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Source: {row.selectedMarketSource}
                      </p>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Surface>

      {/* Edit Shop Location Modal */}
      <Modal
        open={locModalOpen}
        title="Configure Shop Address & Coordinates"
        subtitle={`Shop: ${shop.name} (${shop.code})`}
        onClose={() => setLocModalOpen(false)}
      >
        <form onSubmit={handleLocationSubmit} className="space-y-4">
          {locError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {locError}
            </p>
          )}
          <div>
            <FieldLabel htmlFor="loc-addr">Street Address</FieldLabel>
            <Input id="loc-addr" value={addr} onChange={(e) => setAddr(e.target.value)} />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <FieldLabel htmlFor="loc-locality">Locality</FieldLabel>
              <Input id="loc-locality" value={locality} onChange={(e) => setLocality(e.target.value)} />
            </div>
            <div>
              <FieldLabel htmlFor="loc-city">City</FieldLabel>
              <Input id="loc-city" value={city} onChange={(e) => setCity(e.target.value)} />
            </div>
            <div>
              <FieldLabel htmlFor="loc-state">State</FieldLabel>
              <Input id="loc-state" value={stateName} onChange={(e) => setStateName(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="loc-lat" hint="-90 to 90">Latitude</FieldLabel>
              <Input id="loc-lat" type="number" step="0.0001" value={lat} onChange={(e) => setLat(e.target.value)} />
            </div>
            <div>
              <FieldLabel htmlFor="loc-lon" hint="-180 to 180">Longitude</FieldLabel>
              <Input id="loc-lon" type="number" step="0.0001" value={lon} onChange={(e) => setLon(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setLocModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save Location
            </Button>
          </div>
        </form>
      </Modal>

      {/* Log Quote Modal */}
      <Modal
        open={obsModalOpen}
        title="Log Local Market Price Quote"
        subtitle={`Market: ${activeMarketItem?.market.name || ''}`}
        onClose={() => setObsModalOpen(false)}
      >
        <form onSubmit={handleObsSubmit} className="space-y-4">
          {obsError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {obsError}
            </p>
          )}
          <div>
            <FieldLabel htmlFor="obs-sku">Product SKU</FieldLabel>
            <Select id="obs-sku" value={obsSku} onChange={(e) => setObsSku(e.target.value)}>
              {shopProducts.map((p) => (
                <option key={p.id} value={p.sku}>
                  {p.name} ({p.sku})
                </option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="obs-price">Wholesale Unit Price (₹)</FieldLabel>
              <Input
                id="obs-price"
                type="number"
                step="0.5"
                min={1}
                value={obsPrice}
                onChange={(e) => setObsPrice(e.target.value)}
                required
              />
            </div>
            <div>
              <FieldLabel htmlFor="obs-date">Observation Date</FieldLabel>
              <Input
                id="obs-date"
                type="date"
                value={obsDate}
                onChange={(e) => setObsDate(e.target.value)}
                required
              />
            </div>
          </div>
          <div>
            <FieldLabel htmlFor="obs-src">Source Label</FieldLabel>
            <Input
              id="obs-src"
              value={obsSource}
              onChange={(e) => setObsSource(e.target.value)}
              placeholder="e.g., Trader invoice #412, APMC bulletin"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setObsModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Record Observation
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
