import { nationalPrices, source } from './backend/market.ts';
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
  city?: unknown;
  state?: unknown;
  products?: unknown;
  customQuery?: unknown;
}

let searchCooldown = 0;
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

  // Firebase Hosting publishes its public Web SDK settings at this path.
  // Mirror those settings for the standalone Render origin, without secrets.
  app.get('/__/firebase/init.json', async (_req, res) => {
    try {
      const response = await fetch('https://smart-stock-2.web.app/__/firebase/init.json',
        {signal: AbortSignal.timeout(8000)});
      if (!response.ok) throw new Error();
      const {projectId, apiKey, appId, authDomain} = await response.json();
      if (projectId !== 'smart-stock-2' || !apiKey) throw new Error();
      res.set('Cache-Control', 'public, max-age=3600').json({projectId, apiKey, appId, authDomain});
    } catch {
      res.status(503).json({error: 'Firebase configuration unavailable.'});
    }
  });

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

    const body = (req.body || {}) as MarketUpdatesBody;
    const city = typeof body.city === 'string' ? body.city.trim().slice(0, 80) : '';
    const state = typeof body.state === 'string' ? body.state.trim().slice(0, 80) : '';
    const query = typeof body.customQuery === 'string' ? body.customQuery.trim().slice(0, 200) : '';
    const products: string[] = (Array.isArray(body.products) ? body.products : [])
      .slice(0, 8).map(item => typeof item?.name === 'string' ? item.name.trim().slice(0,100) : '').filter(Boolean);
    const terms = query ? [query] : products;
    if (!terms.length) {
      res.status(400).json({error:'Select a product or enter a commodity name.'});
      return;
    }

    const national = await nationalPrices(terms);
    if (national) {
      res.json(national);
      return;
    }

    const locationLabel = [city, state, 'India'].filter(Boolean).join(', ');
    const unavailable = () => res.status(404).json({
      error: 'No verified quote available for this search. Try a covered commodity such as rice, onion, tomato, ghee or sunflower oil.',
      source,
    });
    const ai = getGeminiClient();
    if (!ai || Date.now() < searchCooldown) {
      unavailable();
      return;
    }
    const prompt = 'Find current wholesale or retail prices near ' + locationLabel
      + ' for ' + terms.join(', ') + '. Give dates, units and sources. Be explicit if prices are unavailable.';
    try {
      const result = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: prompt,
        config: {
          httpOptions: { timeout: 12000 },
          systemInstruction: 'Use Google Search. Summarize real reported retail prices with explicit units, locations and dates. Never invent live prices.',
          tools: [{ googleSearch: {} }],
        },
      });
      const reportText = result.text?.trim();
      const sourceMap = new Map<string, { url: string; title: string }>();
      for (const chunk of result.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []) {
        const url = chunk.web?.uri;
        if (url && isSafeExternalUrl(url)) {
          sourceMap.set(url, { url, title: chunk.web?.title?.trim() || new URL(url).hostname });
        }
      }
      if (!reportText || !sourceMap.size) {
        unavailable();
        return;
      }
      res.json({
        reportText,
        sources: Array.from(sourceMap.values()).slice(0, 12),
        fetchedAt: new Date().toISOString(),
        locationLabel,
        queryLabel: terms.join(', '),
      });
    } catch (err: unknown) {
      const quota = err instanceof Error && /429|RESOURCE_EXHAUSTED|quota/i.test(err.message);
      if (quota) searchCooldown = Date.now() + 60 * 60_000;
      console.warn(quota ? 'Gemini search quota unavailable' : 'Gemini search unavailable');
      unavailable();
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
