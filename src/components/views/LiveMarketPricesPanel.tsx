import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, RefreshCw, Search } from 'lucide-react';
import type { Product, Shop } from '../../types/domain';
import { formatDateTime } from '../../lib/utils';
import { Button, Input, StatusText, Surface } from '../ui/Primitives';

interface GroundedSource {
  url: string;
  title: string;
}

interface LivePriceBriefing {
  reportText: string;
  sources: GroundedSource[];
  fetchedAt: string;
  locationLabel: string;
  queryLabel: string;
}

const CACHE_KEY_PREFIX = 'smartstock_live_market_brief_';

function loadCachedBrief(shopId: string): LivePriceBriefing | null {
  try {
    const raw = window.localStorage.getItem(`${CACHE_KEY_PREFIX}${shopId}`);
    if (!raw) return null;
    return JSON.parse(raw) as LivePriceBriefing;
  } catch {
    return null;
  }
}

function saveCachedBrief(shopId: string, brief: LivePriceBriefing): void {
  try {
    window.localStorage.setItem(`${CACHE_KEY_PREFIX}${shopId}`, JSON.stringify(brief));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Safely renders simple markdown lines (headings, bullet lists, inline **bold**)
 * using pure React elements with zero dangerouslySetInnerHTML.
 */
function renderInlineBold(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function SafeBriefingBody({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  return (
    <div className="space-y-2 text-sm text-slate-700 leading-relaxed">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1" />;
        if (/^#{1,3}\s+/.test(line)) {
          return (
            <h4 key={idx} className="text-sm font-semibold text-slate-900 pt-2">
              {line.replace(/^#{1,3}\s+/, '').replace(/\*\*/g, '')}
            </h4>
          );
        }
        if (/^[-*•]\s+/.test(line)) {
          return (
            <p key={idx} className="pl-4 relative text-xs sm:text-sm leading-relaxed">
              <span className="absolute left-1 text-slate-400" aria-hidden="true">
                ·
              </span>
              {renderInlineBold(line.replace(/^[-*•]\s+/, ''))}
            </p>
          );
        }
        return (
          <p key={idx} className="text-xs sm:text-sm leading-relaxed">
            {renderInlineBold(line)}
          </p>
        );
      })}
    </div>
  );
}

export function LiveMarketPricesPanel({
  shop,
  products,
}: {
  shop: Shop;
  products: Product[];
}) {
  const shopProducts = products.filter((p) => p.shopId === shop.id);
  const [selectedSkus, setSelectedSkus] = useState<string[]>(() =>
    shopProducts.slice(0, 5).map((p) => p.sku)
  );
  const [customQuery, setCustomQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [briefing, setBriefing] = useState<LivePriceBriefing | null>(() =>
    loadCachedBrief(shop.id)
  );
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const nextShopProducts = products.filter((p) => p.shopId === shop.id);
    setSelectedSkus(nextShopProducts.slice(0, 5).map((p) => p.sku));
    setBriefing(loadCachedBrief(shop.id));
    setError('');
    setCustomQuery('');
    setCopied(false);
  }, [shop.id]);

  const toggleSku = (sku: string) => {
    if (selectedSkus.includes(sku)) {
      setError('');
      setSelectedSkus((prev) => prev.filter((s) => s !== sku));
      return;
    }
    if (selectedSkus.length >= 8) {
      setError('You can check up to 8 products per live search. Deselect one to add another.');
      return;
    }
    setError('');
    setSelectedSkus((prev) => [...prev, sku]);
  };

  const handleCopyBriefing = async () => {
    if (!briefing) return;
    const sourcesText =
      briefing.sources.length > 0
        ? `\n\nSources:\n${briefing.sources.map((s) => `- ${s.title}: ${s.url}`).join('\n')}`
        : '';
    const fullText = `${briefing.locationLabel} Market Update (${briefing.fetchedAt.slice(0, 10)})\n\n${briefing.reportText}${sourcesText}`;
    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Unable to copy automatically. Select the text below to copy manually.');
    }
  };

  const handleClearBriefing = () => {
    setBriefing(null);
    setCopied(false);
    try {
      window.localStorage.removeItem(`${CACHE_KEY_PREFIX}${shop.id}`);
    } catch {
      // Ignore storage errors
    }
  };

  const fetchLivePrices = async (overrideQuery?: string) => {
    const q = (overrideQuery !== undefined ? overrideQuery : customQuery).trim();
    const picked = shopProducts
      .filter((p) => selectedSkus.includes(p.sku))
      .slice(0, 8)
      .map((p) => ({
        name: p.name,
        unit: p.unit,
        currentCost: p.unitCost,
      }));

    if (!q && picked.length === 0) {
      setError('Select at least one product or type a commodity query.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const apiOrigin = import.meta.env.VITE_API_ORIGIN || '';
      const response = await fetch(`${apiOrigin}/api/market-updates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shopName: shop.name,
          city: shop.city,
          state: shop.state,
          products: q ? [] : picked,
          customQuery: q || undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data?.error || 'Failed to retrieve live market updates.');
        return;
      }
      const nextBrief: LivePriceBriefing = {
        reportText: data.reportText,
        sources: Array.isArray(data.sources) ? data.sources : [],
        fetchedAt: data.fetchedAt || new Date().toISOString(),
        locationLabel: data.locationLabel || `${shop.city}, ${shop.state}`,
        queryLabel: data.queryLabel || `${picked.length} products`,
      };
      setBriefing(nextBrief);
      saveCachedBrief(shop.id, nextBrief);
    } catch {
      setError('Network error reaching the live market search service. Please retry.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Surface className="p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Web-grounded daily briefing · {shop.city}, {shop.state}
          </p>
          <h2 className="text-base font-semibold text-slate-900 mt-0.5">
            Daily Internet Market Price Updates
          </h2>
          <p className="text-xs text-slate-600 mt-1 max-w-2xl leading-relaxed">
            Searches live web reports and mandi bulletins for today’s wholesale and retail price trends, citing original public sources with report dates.
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          disabled={loading}
          onClick={() => fetchLivePrices('')}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Searching Web...' : 'Check Selected SKUs'}
        </Button>
      </div>

      {/* SKU selection strip */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <p className="text-xs font-medium text-slate-600">
            Select shop products to check:
          </p>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {selectedSkus.length}/8 selected
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {shopProducts.map((p) => {
            const active = selectedSkus.includes(p.sku);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => toggleSku(p.sku)}
                className={`px-2.5 py-1 text-xs rounded-md border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#eaf3f1] border-[#0f5c52] text-[#0f5c52] font-medium'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {p.name.split(' (')[0]}
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom commodity search */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          fetchLivePrices();
        }}
        className="flex flex-col sm:flex-row gap-2"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={customQuery}
            onChange={(e) => setCustomQuery(e.target.value)}
            placeholder={`Or search any commodity (e.g., "sunflower oil wholesale price ${shop.city} today")`}
            className="pl-9"
          />
        </div>
        <Button type="submit" variant="secondary" disabled={loading || !customQuery.trim()}>
          Search Live Price
        </Button>
      </form>

      {error && (
        <div
          role="alert"
          className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-4 py-3 leading-relaxed"
        >
          {error}
        </div>
      )}

      {/* Loading skeleton */}
      {loading && (
        <div className="space-y-2.5 pt-2">
          <div className="h-4 bg-slate-100 rounded animate-pulse w-2/3" />
          <div className="h-3.5 bg-slate-100 rounded animate-pulse w-full" />
          <div className="h-3.5 bg-slate-100 rounded animate-pulse w-5/6" />
          <div className="h-3.5 bg-slate-100 rounded animate-pulse w-3/4" />
        </div>
      )}

      {/* Live Briefing Result */}
      {!loading && briefing && (
        <div className="pt-4 border-t border-slate-200 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-500">
              Checked: <span className="font-medium text-slate-800">{briefing.queryLabel}</span> ·{' '}
              {briefing.locationLabel} · {formatDateTime(briefing.fetchedAt)}
            </span>
            <div className="flex items-center gap-3">
              <StatusText tone="positive">Web-grounded</StatusText>
              <button
                type="button"
                onClick={handleCopyBriefing}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={handleClearBriefing}
                className="text-xs font-medium text-slate-500 hover:text-red-700 cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="bg-slate-50/70 border border-slate-200 rounded-md p-4">
            <SafeBriefingBody text={briefing.reportText} />
          </div>

          {briefing.sources.length > 0 && (
            <div>
              <p className="text-xs font-medium text-slate-600 mb-2">
                Cited Web Sources ({briefing.sources.length})
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {briefing.sources.map((src) => (
                  <a
                    key={src.url}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-slate-700 bg-white border border-slate-200 rounded-md hover:border-[#0f5c52] hover:text-[#0f5c52] transition-colors"
                  >
                    <span className="truncate">{src.title}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Surface>
  );
}
