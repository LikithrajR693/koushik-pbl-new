import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Shared server-side Gemini client with required User-Agent header
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// Validate external citation URLs to allow strictly http/https links
function isSafeExternalUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

// Simple in-memory per-IP rate limit (15 requests per 5 minutes)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const windowMs = 5 * 60 * 1000;
  const maxRequests = 15;
  if (rateBuckets.size > 200) {
    for (const [k, v] of rateBuckets.entries()) {
      if (now > v.resetAt) rateBuckets.delete(k);
    }
  }
  const entry = rateBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) return false;
  entry.count += 1;
  return true;
}

interface MarketUpdatesBody {
  shopName?: unknown;
  city?: unknown;
  state?: unknown;
  products?: unknown;
  customQuery?: unknown;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  const hostingOrigins = new Set([
    'https://smart-stock-2.web.app',
    'https://smart-stock-2.firebaseapp.com',
  ]);
  app.use('/api', (req, res, next) => {
    const origin = req.get('Origin');
    res.vary('Origin');
    if (origin && hostingOrigins.has(origin)) {
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      if (req.method === 'OPTIONS') {
        res.sendStatus(204);
        return;
      }
    }
    next();
  });
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/market-updates', async (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({
        error: 'Rate limit reached. Please wait a couple of minutes before refreshing live prices again.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Live market search is not configured yet. Set GEMINI_API_KEY in Settings > Secrets to enable internet-grounded price updates.',
      });
      return;
    }

    const body = (req.body || {}) as MarketUpdatesBody;
    const city = typeof body.city === 'string' ? body.city.trim().slice(0, 80) : '';
    const state = typeof body.state === 'string' ? body.state.trim().slice(0, 80) : '';
    const shopName = typeof body.shopName === 'string' ? body.shopName.trim().slice(0, 80) : 'Retail Shop';
    const customQuery =
      typeof body.customQuery === 'string' ? body.customQuery.trim().slice(0, 200) : '';

    const rawProducts = Array.isArray(body.products) ? body.products : [];
    const cleanedProducts: { name: string; unit: string; currentCost: number }[] = [];
    for (const item of rawProducts.slice(0, 8)) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 100) : '';
      const unit = typeof obj.unit === 'string' ? obj.unit.trim().slice(0, 24) : 'unit';
      const costNum = Number(obj.currentCost);
      if (!name) continue;
      cleanedProducts.push({
        name,
        unit,
        currentCost: Number.isFinite(costNum) && costNum >= 0 ? costNum : 0,
      });
    }

    if (!customQuery && cleanedProducts.length === 0) {
      res.status(400).json({
        error: 'Select at least one product or enter a market query to search.',
      });
      return;
    }

    const locationLabel = [city, state, 'India'].filter(Boolean).join(', ');
    const todayIso = new Date().toISOString().slice(0, 10);

    const productLines = cleanedProducts
      .map(
        (p) =>
          `- ${p.name} (shop unit cost: INR ${p.currentCost}/${p.unit})`
      )
      .join('\n');

    const prompt = customQuery
      ? `Today is ${todayIso}. Search the web for the latest daily wholesale or retail market price updates relevant to "${customQuery}" in or near ${locationLabel}.
Provide a clear, practical briefing for a store owner (${shopName}):
1. Summary headline (2 sentences max) describing today's price trend.
2. Bullet list of current reported prices/ranges found online (clearly stating unit, city/mandi, date of report, and whether the source is wholesale or retail).
3. Buying advice: whether to restock now, buy conservatively, or wait, grounded strictly in what the retrieved reports show.
If exact today's pricing is unavailable for an item, explicitly say so instead of guessing.`
      : `Today is ${todayIso}. Search the web for the latest daily wholesale/mandi or retail commodity market price updates in ${locationLabel} for these retail store products:
${productLines}

Provide a clear, practical briefing for the store owner (${shopName}):
1. Market Overview (2 sentences summarizing current local price movement).
2. Product-by-Product Price Check — for each item, list:
   - Latest reported price range found online (with exact unit like kg/quintal/litre, city/mandi, and report date)
   - How it compares to the shop's current unit cost (if comparable; note unit conversions clearly)
   - Direction (rising, steady, softening, or data unavailable)
3. Procurement Action Note (2–3 concise bullet points on what to watch or restock first).

Strict honesty rule: Do NOT invent prices or pretend an old report is from today. Clearly state the report date or say "No current public quote found" when unavailable.`;

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction:
          'You are a concise retail market analyst. Summarize only real information returned by Google Search with explicit units, locations, and report dates. Never fabricate live prices.',
        tools: [{ type: 'google_search' }],
        store: false,
      });

      const reportText = (interaction.output_text || '').trim();
      if (!reportText) {
        res.status(502).json({
          error: 'The market search service returned an empty response. Please try again.',
        });
        return;
      }

      // Extract grounded web citations safely
      const sourceMap = new Map<string, { url: string; title: string }>();
      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (ann.type === 'url_citation' && ann.url && isSafeExternalUrl(ann.url)) {
                  if (!sourceMap.has(ann.url)) {
                    sourceMap.set(ann.url, {
                      url: ann.url,
                      title: ann.title?.trim() || new URL(ann.url).hostname,
                    });
                  }
                }
              }
            }
          }
        }
      }

      res.json({
        reportText,
        sources: Array.from(sourceMap.values()).slice(0, 12),
        fetchedAt: new Date().toISOString(),
        locationLabel,
        queryLabel:
          customQuery || `${cleanedProducts.length} shop product(s)`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unexpected server error';
      console.error('Market update search error:', msg);
      const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(msg);
      const isAuth = /401|403|API_KEY_INVALID|PERMISSION_DENIED/i.test(msg);
      const status = isQuota ? 429 : isAuth ? 403 : 502;
      res.status(status).json({
        error: isQuota
          ? 'Search quota limit reached. Check your API billing tier in Settings > Secrets or retry later.'
          : isAuth
            ? 'API key verification failed. Check GEMINI_API_KEY in Settings > Secrets.'
            : 'Unable to retrieve live market prices right now. Please try again in a moment.',
      });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SmartStock 2.0 server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
