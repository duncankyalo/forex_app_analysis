import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import dotenv from 'dotenv';
import express from 'express';
import QRCode from 'qrcode';
import { GoogleGenAI } from '@google/genai';
import {
  buildDjangoBlueprint,
} from './server/djangoBlueprint.ts';
import { findMarketInstrument } from './src/lib/marketCatalog.ts';
import { buildKnowledgeLibrary } from './src/lib/knowledgeLibrary.ts';
import {
  closePepperstonePosition,
  fetchPepperstoneAccount,
  getCTraderConfigStatus,
  placePepperstoneDemoOrder,
} from './server/pepperstoneClient.ts';

dotenv.config();

const app = express();

function parseCliArg(flag: string): string | undefined {
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === flag && argv[i + 1] && !argv[i + 1].startsWith('-')) {
      return argv[i + 1];
    }
    if (arg.startsWith(`${flag}=`)) {
      return arg.slice(flag.length + 1);
    }
  }
  return undefined;
}

const cliPort = Number(parseCliArg('--port'));
const PORT =
  Number.isFinite(cliPort) && cliPort > 0
    ? cliPort
    : Number(process.env.PORT) || 3000;
const HOST = parseCliArg('--host') || process.env.HOST || '0.0.0.0';

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  next();
});

app.get('/api/health', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, uptimeSeconds: Math.round(process.uptime()) });
});

app.get('/api/broker/status', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const twelveData = Boolean((process.env.TWELVEDATA_API_KEY || '').trim());
  const oanda = Boolean((process.env.OANDA_API_TOKEN || '').trim());
  const ctraderStatus = getCTraderConfigStatus();
  const ctrader = ctraderStatus.configured;
  const oandaEnv = (process.env.OANDA_ENV || 'practice').trim().toLowerCase() === 'live' ? 'live' : 'practice';
  res.json({
    mode: ctrader ? `CTRADER_${ctraderStatus.env.toUpperCase()}_API` : 'READ_ONLY_ANALYSIS',
    activeFeed: oanda
      ? `OANDA (${oandaEnv})`
      : twelveData
        ? 'Twelve Data Live FX'
        : ctrader
          ? `Pepperstone cTrader (${ctraderStatus.env})`
          : 'Public 1H FX Feed',
    providers: {
      publicFx: true,
      twelveData,
      oanda,
      oandaEnv,
      ctrader,
    },
    executionConnected: ctrader,
  });
});

// ---------------------------------------------------------------------------
// Pepperstone cTrader Open API (Demo-locked by default, server-side only)
// ---------------------------------------------------------------------------
const pepperstoneRateBuckets = new Map<string, number[]>();

function verifyLedgerAccessBearer(authHeader: string): boolean {
  if (!authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  const parsed = verifySignedPayload<{ scope: string; exp: number }>(token);
  return Boolean(parsed && parsed.scope === 'ledger_access' && parsed.exp > Date.now());
}

app.get('/api/pepperstone/status', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(getCTraderConfigStatus());
});

app.get('/api/pepperstone/account', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!recordRateHit(pepperstoneRateBuckets, ip, 60_000, 20)) {
    res.status(429).json({ error: 'Too many Pepperstone sync requests. Wait a moment.' });
    return;
  }
  if (!verifyLedgerAccessBearer(req.headers.authorization || '')) {
    res.status(401).json({ error: 'Unlock Aitken Trade first to access your Pepperstone account.' });
    return;
  }
  const status = getCTraderConfigStatus();
  if (!status.configured) {
    res.status(503).json({
      error: `Pepperstone cTrader Open API is not configured yet. Missing: ${status.missingKeys.join(', ')}.`,
      missingKeys: status.missingKeys,
    });
    return;
  }
  try {
    const snapshot = await fetchPepperstoneAccount();
    res.json(snapshot);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to sync Pepperstone account.';
    res.status(502).json({ error: msg });
  }
});

app.post('/api/pepperstone/demo-order', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!recordRateHit(pepperstoneRateBuckets, ip, 60_000, 10)) {
    res.status(429).json({ error: 'Too many order requests. Wait a moment.' });
    return;
  }
  if (!verifyLedgerAccessBearer(req.headers.authorization || '')) {
    res.status(401).json({ error: 'Unlock Aitken Trade first to send demo orders.' });
    return;
  }
  const status = getCTraderConfigStatus();
  if (!status.configured) {
    res.status(503).json({
      error: `Pepperstone cTrader Open API is not configured yet. Missing: ${status.missingKeys.join(', ')}.`,
    });
    return;
  }
  const body = (req.body || {}) as {
    pair?: unknown;
    side?: unknown;
    lots?: unknown;
    stopLossPips?: unknown;
    takeProfitPips?: unknown;
  };
  const pair = typeof body.pair === 'string' ? body.pair.trim().toUpperCase() : '';
  const side = body.side === 'SELL' ? 'SELL' : body.side === 'BUY' ? 'BUY' : '';
  const lots = Number(body.lots);
  const stopLossPips = Number(body.stopLossPips);
  const takeProfitPips = Number(body.takeProfitPips);

  if (!pair || !side) {
    res.status(400).json({ error: 'Valid pair and side (BUY or SELL) are required.' });
    return;
  }
  if (!Number.isFinite(lots) || lots < 0.01 || lots > 5) {
    res.status(400).json({ error: 'Lots must be between 0.01 and 5.00.' });
    return;
  }
  if (!Number.isFinite(stopLossPips) || stopLossPips < 3 || stopLossPips > 500) {
    res.status(400).json({ error: 'Stop Loss pips must be between 3 and 500.' });
    return;
  }
  if (!Number.isFinite(takeProfitPips) || takeProfitPips < 5 || takeProfitPips > 1000) {
    res.status(400).json({ error: 'Take Profit pips must be between 5 and 1000.' });
    return;
  }

  try {
    const result = await placePepperstoneDemoOrder({
      pair,
      side,
      lots,
      stopLossPips,
      takeProfitPips,
    });
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to place Pepperstone order.';
    res.status(502).json({ error: msg });
  }
});

app.post('/api/pepperstone/close-position', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!recordRateHit(pepperstoneRateBuckets, ip, 60_000, 15)) {
    res.status(429).json({ error: 'Too many close requests. Wait a moment.' });
    return;
  }
  if (!verifyLedgerAccessBearer(req.headers.authorization || '')) {
    res.status(401).json({ error: 'Unlock Aitken Trade first to close positions.' });
    return;
  }
  const status = getCTraderConfigStatus();
  if (!status.configured) {
    res.status(503).json({
      error: `Pepperstone cTrader Open API is not configured yet. Missing: ${status.missingKeys.join(', ')}.`,
    });
    return;
  }
  const body = (req.body || {}) as {
    positionId?: unknown;
    volumeCents?: unknown;
  };
  const positionId = Number(body.positionId);
  const volumeCents = Number(body.volumeCents);
  if (!Number.isFinite(positionId) || positionId <= 0) {
    res.status(400).json({ error: 'Valid positionId is required.' });
    return;
  }
  if (!Number.isFinite(volumeCents) || volumeCents <= 0) {
    res.status(400).json({ error: 'Valid volumeCents is required.' });
    return;
  }

  try {
    const result = await closePepperstonePosition(positionId, volumeCents);
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to close Pepperstone position.';
    res.status(502).json({ error: msg });
  }
});

const MAX_RATE_KEYS = 10_000;
function recordRateHit(map: Map<string, number[]>, ip: string, windowMs: number, limit: number): boolean {
  const now = Date.now();
  const recent = (map.get(ip) ?? []).filter((ts) => now - ts < windowMs);
  if (recent.length >= limit) {
    map.set(ip, recent);
    return false;
  }
  recent.push(now);
  if (!map.has(ip) && map.size >= MAX_RATE_KEYS) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(ip, recent);
  return true;
}

function pruneRateMap(map: Map<string, number[]>, windowMs: number): void {
  const now = Date.now();
  for (const [key, list] of map.entries()) {
    const alive = list.filter((ts) => now - ts < windowMs);
    if (alive.length === 0) map.delete(key);
    else map.set(key, alive);
  }
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

interface ChatMessageInput {
  role: 'user' | 'assistant';
  text: string;
}

app.post('/api/assistant', async (req, res) => {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server. Please set GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const { message, history, context, stream: wantStream } = req.body as {
      message?: string;
      history?: ChatMessageInput[];
      context?: Record<string, unknown>;
      stream?: boolean;
    };

    const userMessage = typeof message === 'string' ? message.trim() : '';
    if (!userMessage) {
      res.status(400).json({ error: 'Message is required.' });
      return;
    }
    if (userMessage.length > 1500) {
      res.status(400).json({ error: 'Message is too long (max 1500 characters).' });
      return;
    }

    const safeHistory = Array.isArray(history)
      ? history
          .slice(-4)
          .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.text === 'string')
          .map((h) => `${h.role === 'user' ? 'User' : 'Duncan'}: ${h.text.slice(0, 320)}`)
          .join('\n')
      : '';

    const systemInstruction = `You are Duncan, the fast, concise trading guide inside Aitken Trade (forex simulation, risk calculator, and quantitative research app).
Rules:
- Keep answers crisp and plain English (2-4 short bullets or 1 short paragraph).
- Reference live workspace context (pair, signal, macro/news bias, risk size, optimal EAT trading hours, upcoming news).
- Be honest: Aitken Trade is NOT connected to a live broker and cannot place real orders automatically. Remind users to confirm manually and use stop losses.
- Never promise guaranteed wins or exact predictions.`;

    const contextSummary = context ? JSON.stringify(context).slice(0, 1200) : '{}';
    const promptInput = `Context: ${contextSummary}\n${safeHistory ? `History:\n${safeHistory}\n` : ''}User: ${userMessage}`;

    const useSse = Boolean(wantStream || req.headers.accept?.includes('text/event-stream'));

    if (useSse) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      let closed = false;
      res.on('close', () => {
        if (!res.writableEnded) closed = true;
      });

      const stream = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: promptInput,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: 'minimal',
        },
        stream: true,
        store: false,
      });

      let emitted = false;
      for await (const event of stream) {
        if (closed) break;
        if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
          emitted = true;
          res.write(`data: ${JSON.stringify({ delta: event.delta.text })}\n\n`);
        }
      }
      if (!closed) {
        if (!emitted) {
          res.write(`data: ${JSON.stringify({ error: 'Assistant returned an empty response.' })}\n\n`);
        } else {
          res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
        }
        res.end();
      }
      return;
    }

    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: promptInput,
      system_instruction: systemInstruction,
      generation_config: {
        thinking_level: 'minimal',
      },
      store: false,
    });

    const reply = interaction.output_text?.trim();
    if (!reply) {
      res.status(502).json({ error: 'Assistant returned an empty response. Please try again.' });
      return;
    }

    res.json({ reply });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected assistant error.';
    const status =
      msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')
        ? 403
        : msg.includes('RESOURCE_EXHAUSTED')
          ? 429
          : 500;
    console.error('Assistant API error:', msg);
    if (res.headersSent) {
      res.write(`data: ${JSON.stringify({ error: msg })}\n\n`);
      res.end();
      return;
    }
    res.status(status).json({ error: msg });
  }
});

// Simple in-memory rate limiter for SMS alert endpoint (max 5 requests / 60s per IP)
const smsRateBuckets = new Map<string, number[]>();
const E164_PHONE_RE = /^\+[1-9]\d{7,14}$/;

function getSmsProviderStatus(): { configured: boolean; provider: 'africastalking' | 'twilio' | null } {
  if (process.env.AFRICASTALKING_API_KEY && process.env.AFRICASTALKING_USERNAME) {
    return { configured: true, provider: 'africastalking' };
  }
  if (
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_FROM_NUMBER
  ) {
    return { configured: true, provider: 'twilio' };
  }
  return { configured: false, provider: null };
}

app.get('/api/sms-status', (_req, res) => {
  res.json(getSmsProviderStatus());
});

app.post('/api/sms-alert', async (req, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (!recordRateHit(smsRateBuckets, ip, 60_000, 5)) {
      res.status(429).json({ error: 'Too many SMS requests. Please wait a minute and try again.' });
      return;
    }

    const { to, message } = req.body as { to?: unknown; message?: unknown };
    const cleanPhone = typeof to === 'string' ? to.replace(/[\s()-]/g, '').trim() : '';
    const cleanMsg = typeof message === 'string' ? message.trim() : '';

    if (!E164_PHONE_RE.test(cleanPhone)) {
      res.status(400).json({ error: 'Enter a valid international phone number (e.g., +2547XXXXXXXX).' });
      return;
    }
    if (!cleanMsg || cleanMsg.length > 480) {
      res.status(400).json({ error: 'Alert message must be between 1 and 480 characters.' });
      return;
    }

    const status = getSmsProviderStatus();
    if (!status.configured || !status.provider) {
      res.status(503).json({
        error:
          'Automatic SMS delivery is not connected yet. Add Africa\'s Talking (recommended for +254 numbers) or Twilio keys in Settings > Secrets, or use the "Open SMS Draft" button to send straight from your phone.',
      });
      return;
    }

    if (status.provider === 'africastalking') {
      const apiKey = process.env.AFRICASTALKING_API_KEY!;
      const username = process.env.AFRICASTALKING_USERNAME!;
      const senderId = process.env.AFRICASTALKING_SENDER_ID || '';
      const baseUrl =
        username === 'sandbox'
          ? 'https://api.sandbox.africastalking.com/version1/messaging'
          : 'https://api.africastalking.com/version1/messaging';

      const form = new URLSearchParams({
        username,
        to: cleanPhone,
        message: cleanMsg,
      });
      if (senderId) form.set('from', senderId);

      const upstream = await fetch(baseUrl, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
          apiKey,
        },
        body: form.toString(),
      });
      const data = await upstream.json().catch(() => ({}));
      if (!upstream.ok) {
        res.status(502).json({ error: `Africa's Talking returned ${upstream.status}. Check your SMS credentials and balance.` });
        return;
      }
      res.json({ ok: true, provider: 'africastalking', data });
      return;
    }

    // Twilio fallback when configured
    const sid = process.env.TWILIO_ACCOUNT_SID!;
    const token = process.env.TWILIO_AUTH_TOKEN!;
    const fromNumber = process.env.TWILIO_FROM_NUMBER!;
    const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`;
    const authHeader = Buffer.from(`${sid}:${token}`).toString('base64');
    const form = new URLSearchParams({
      To: cleanPhone,
      From: fromNumber,
      Body: cleanMsg,
    });

    const upstream = await fetch(twilioUrl, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });
    if (!upstream.ok) {
      res.status(502).json({ error: `Twilio returned ${upstream.status}. Check your SMS credentials and sender number.` });
      return;
    }
    res.json({ ok: true, provider: 'twilio' });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected SMS gateway error.';
    console.error('SMS alert API error:', msg);
    res.status(500).json({ error: msg });
  }
});

// ---------------------------------------------------------------------------
// Live Market Data (ExchangeRate-API + Yahoo Finance hourly FX/Gold bars)
// ---------------------------------------------------------------------------
const YAHOO_PAIR_SYMBOLS: Record<string, string> = {
  'EUR/USD': 'EURUSD=X',
  'GBP/USD': 'GBPUSD=X',
  'USD/JPY': 'USDJPY=X',
  'USD/CHF': 'USDCHF=X',
  'AUD/USD': 'AUDUSD=X',
  'USD/CAD': 'USDCAD=X',
  'EUR/JPY': 'EURJPY=X',
  'GBP/JPY': 'GBPJPY=X',
  'XAU/USD': 'GC=F',
};

const PAIR_DECIMALS: Record<string, number> = {
  'EUR/USD': 5,
  'GBP/USD': 5,
  'USD/JPY': 3,
  'USD/CHF': 5,
  'AUD/USD': 5,
  'USD/CAD': 5,
  'EUR/JPY': 3,
  'GBP/JPY': 3,
  'XAU/USD': 2,
};

interface CachedEntry {
  ts: number;
  json: Buffer;
  gzip: Buffer;
  etag: string;
}

function buildCachedEntry(payload: Record<string, unknown>): CachedEntry {
  const json = Buffer.from(JSON.stringify(payload), 'utf8');
  const gzip = zlib.gzipSync(json, { level: 6 });
  const etag = `W/"${crypto.createHash('sha1').update(json).digest('hex').slice(0, 16)}"`;
  return { ts: Date.now(), json, gzip, etag };
}

function sendCachedEntry(req: express.Request, res: express.Response, entry: CachedEntry, maxAgeSec: number): void {
  res.setHeader('Cache-Control', `public, max-age=${maxAgeSec}, stale-while-revalidate=${maxAgeSec * 2}`);
  res.setHeader('ETag', entry.etag);
  res.setHeader('Vary', 'Accept-Encoding');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.headers['if-none-match'] === entry.etag) {
    res.status(304).end();
    return;
  }
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (acceptEncoding.includes('gzip')) {
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', String(entry.gzip.length));
    res.end(entry.gzip);
    return;
  }
  res.setHeader('Content-Length', String(entry.json.length));
  res.end(entry.json);
}

let marketCache: CachedEntry | null = null;
let marketInFlight: Promise<CachedEntry> | null = null;
let newsCache: CachedEntry | null = null;
let newsInFlight: Promise<CachedEntry> | null = null;
let newsBackoffUntilMs = 0;
const MARKET_TTL_MS = 60_000;
const NEWS_TTL_MS = 30 * 60_000;
const NEWS_MAX_DISK_AGE_MS = 24 * 60 * 60_000;
const NEWS_DISK_CACHE_PATH = path.join(os.tmpdir(), 'aitken-trade-news-cache.json');

try {
  if (fs.existsSync(NEWS_DISK_CACHE_PATH)) {
    const raw = JSON.parse(fs.readFileSync(NEWS_DISK_CACHE_PATH, 'utf8')) as {
      ts?: number;
      payload?: Record<string, unknown>;
    };
    if (
      raw &&
      typeof raw.ts === 'number' &&
      raw.payload &&
      Date.now() - raw.ts < NEWS_MAX_DISK_AGE_MS
    ) {
      const entry = buildCachedEntry(raw.payload);
      entry.ts = raw.ts;
      newsCache = entry;
    }
  }
} catch {
  // ignore unreadable cache file
}

async function fetchAndCacheMarketData(): Promise<CachedEntry> {
  if (marketInFlight) return marketInFlight;
  marketInFlight = (async () => {
    const ratesPromise = fetch('https://open.er-api.com/v6/latest/USD', {
      signal: AbortSignal.timeout(8000),
    }).then((r) => {
      if (!r.ok) throw new Error(`FX rates upstream ${r.status}`);
      return r.json() as Promise<{
        result?: string;
        time_last_update_utc?: string;
        rates?: Record<string, number>;
      }>;
    });

    const pairEntries = Object.entries(YAHOO_PAIR_SYMBOLS);
    const chartPromises = pairEntries.map(async ([pair, symbol]) => {
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1h&range=1mo`;
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) throw new Error(`${pair} upstream ${resp.status}`);
      const json = (await resp.json()) as {
        chart?: {
          result?: Array<{
            timestamp?: number[];
            meta?: { regularMarketPrice?: number; regularMarketTime?: number };
            indicators?: {
              quote?: Array<{
                open?: Array<number | null>;
                high?: Array<number | null>;
                low?: Array<number | null>;
                close?: Array<number | null>;
              }>;
            };
          }>;
        };
      };
      const result = json?.chart?.result?.[0];
      const quote0 = result?.indicators?.quote?.[0];
      const rawOpens = quote0?.open ?? [];
      const rawHighs = quote0?.high ?? [];
      const rawLows = quote0?.low ?? [];
      const rawCloses = quote0?.close ?? [];
      const rawTimestamps = result?.timestamp ?? [];
      const points: Array<{ ts: number; open: number; high: number; low: number; close: number }> = [];
      for (let i = 0; i < rawCloses.length; i++) {
        const c = rawCloses[i];
        if (typeof c === 'number' && Number.isFinite(c) && c > 0) {
          const oRaw = rawOpens[i];
          const hRaw = rawHighs[i];
          const lRaw = rawLows[i];
          const open = typeof oRaw === 'number' && Number.isFinite(oRaw) && oRaw > 0 ? oRaw : c;
          const high = Math.max(open, c, typeof hRaw === 'number' && Number.isFinite(hRaw) && hRaw > 0 ? hRaw : c);
          const low = Math.min(open, c, typeof lRaw === 'number' && Number.isFinite(lRaw) && lRaw > 0 ? lRaw : c);
          points.push({ ts: rawTimestamps[i] ?? 0, open, high, low, close: c });
        }
      }
      if (points.length < 40) throw new Error(`${pair} returned insufficient bars`);
      return { pair, points: points.slice(-181), marketTime: result?.meta?.regularMarketTime };
    });

    const [ratesSettled, chartsSettled] = await Promise.all([
      ratesPromise.then((v) => ({ ok: true as const, v })).catch((e) => ({ ok: false as const, e })),
      Promise.allSettled(chartPromises),
    ]);

    const prices: Record<string, number[]> = {};
    const ohlc: Record<string, Array<{ o: number; h: number; l: number; c: number }>> = {};
    const returns: Record<string, number[]> = {};
    const latestPrices: Record<string, number> = {};
    let labels: string[] = [];
    let livePairsCount = 0;

    for (const item of chartsSettled) {
      if (item.status === 'fulfilled') {
        const { pair, points } = item.value;
        const decimals = PAIR_DECIMALS[pair] ?? 5;
        const rounded = points.map((p) => Number(p.close.toFixed(decimals)));
        prices[pair] = rounded;
        ohlc[pair] = points.map((p) => ({
          o: Number(p.open.toFixed(decimals)),
          h: Number(p.high.toFixed(decimals)),
          l: Number(p.low.toFixed(decimals)),
          c: Number(p.close.toFixed(decimals)),
        }));
        latestPrices[pair] = rounded[rounded.length - 1];
        const rets: number[] = [];
        for (let i = 1; i < rounded.length; i++) {
          rets.push(Math.log(rounded[i] / Math.max(1e-9, rounded[i - 1])) * 100);
        }
        returns[pair] = rets;
        if (labels.length === 0 || pair === 'EUR/USD') {
          labels = points.map((p) => {
            if (!p.ts) return '';
            const d = new Date(p.ts * 1000);
            const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
            const dd = String(d.getUTCDate()).padStart(2, '0');
            const hh = String(d.getUTCHours()).padStart(2, '0');
            return `${mm}/${dd} ${hh}h`;
          });
        }
        livePairsCount += 1;
      }
    }

    const requiredCurrencies = ['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'CHF', 'KES'];
    const rates: Record<string, number> = {};
    let ratesLive = false;
    let ratesUpdatedAt = '';
    if (ratesSettled.ok && ratesSettled.v.rates) {
      for (const cur of requiredCurrencies) {
        const val = ratesSettled.v.rates[cur];
        if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
          rates[cur] = val;
        }
      }
      rates.USD = 1;
      ratesLive = Object.keys(rates).length >= 7;
      ratesUpdatedAt = ratesSettled.v.time_last_update_utc ?? '';
    }

    if (livePairsCount === 0 && !ratesLive) {
      throw new Error('Unable to reach live FX rate or market price feeds right now.');
    }

    // Align lengths across all returned pairs so correlation/VAR never index undefined
    const minBars = livePairsCount > 0 ? Math.min(...Object.values(prices).map((arr) => arr.length)) : 0;
    if (minBars > 0) {
      for (const pair of Object.keys(prices)) {
        prices[pair] = prices[pair].slice(-minBars);
        if (ohlc[pair]) ohlc[pair] = ohlc[pair].slice(-minBars);
        returns[pair] = returns[pair].slice(-(minBars - 1));
      }
      labels = labels.slice(-minBars);
    }

    const payload = {
      isLive: true,
      ratesLive,
      livePairsCount,
      barsPerPair: minBars,
      updatedAt: new Date().toISOString(),
      ratesUpdatedAt,
      source: 'Yahoo Finance (1H) & ExchangeRate-API',
      rates,
      prices,
      ohlc,
      returns,
      latestPrices,
      labels,
    };
    const entry = buildCachedEntry(payload);
    marketCache = entry;
    return entry;
  })().finally(() => {
    marketInFlight = null;
  });
  return marketInFlight;
}

app.get('/api/market-data', async (req, res) => {
  try {
    if (marketCache) {
      const age = Date.now() - marketCache.ts;
      sendCachedEntry(req, res, marketCache, 30);
      if (age >= MARKET_TTL_MS && !marketInFlight) {
        void fetchAndCacheMarketData().catch(() => {
          // keep serving stale cache on transient upstream failure
        });
      }
      return;
    }
    const entry = await fetchAndCacheMarketData();
    sendCachedEntry(req, res, entry, 30);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected market data error.';
    console.error('Market data API error:', msg);
    res.status(502).json({ error: msg });
  }
});

// ---------------------------------------------------------------------------
// Live Multi-Timeframe Candles (1m / 5m / 15m / 1h / 4h / 1d / 1wk / 1mo OHLC via Yahoo Finance)
// ---------------------------------------------------------------------------
const SCALP_INTERVAL_CONFIG: Record<
  string,
  {
    upstreamInterval: string;
    binanceInterval: string;
    range: string;
    ttlMs: number;
    aggregate4h?: boolean;
    labelMode: 'time' | 'datetime' | 'date' | 'month';
  }
> = {
  '1m': { upstreamInterval: '1m', binanceInterval: '1m', range: '1d', ttlMs: 4_000, labelMode: 'time' },
  '5m': { upstreamInterval: '5m', binanceInterval: '5m', range: '5d', ttlMs: 6_000, labelMode: 'time' },
  '15m': { upstreamInterval: '15m', binanceInterval: '15m', range: '5d', ttlMs: 10_000, labelMode: 'datetime' },
  '1h': { upstreamInterval: '1h', binanceInterval: '1h', range: '1mo', ttlMs: 20_000, labelMode: 'datetime' },
  '4h': { upstreamInterval: '1h', binanceInterval: '4h', range: '3mo', ttlMs: 60_000, aggregate4h: true, labelMode: 'datetime' },
  '1d': { upstreamInterval: '1d', binanceInterval: '1d', range: '2y', ttlMs: 180_000, labelMode: 'date' },
  '1wk': { upstreamInterval: '1wk', binanceInterval: '1w', range: '5y', ttlMs: 360_000, labelMode: 'date' },
  '1mo': { upstreamInterval: '1mo', binanceInterval: '1M', range: '10y', ttlMs: 600_000, labelMode: 'month' },
};
const MAX_SCALP_CACHE_ENTRIES = 160;
const scalpCache = new Map<string, CachedEntry>();
const scalpInFlight = new Map<string, Promise<CachedEntry>>();
const scalpRateBuckets = new Map<string, number[]>();

function formatBarLabel(tsSec: number, mode: 'time' | 'datetime' | 'date' | 'month'): string {
  const iso = new Date(tsSec * 1000).toISOString();
  if (mode === 'time') return iso.slice(11, 16); // HH:MM
  if (mode === 'date') return iso.slice(0, 10); // YYYY-MM-DD
  if (mode === 'month') return iso.slice(0, 7); // YYYY-MM
  return `${iso.slice(5, 10)} ${iso.slice(11, 16)}`; // MM-DD HH:MM
}

function aggregateBarsTo4h(
  rawBars: Array<{ ts: number; o: number; h: number; l: number; c: number }>,
  decimals: number,
): Array<{ ts: number; label: string; o: number; h: number; l: number; c: number }> {
  const buckets = new Map<number, { ts: number; o: number; h: number; l: number; c: number }>();
  for (const b of rawBars) {
    const bucketTs = Math.floor(b.ts / 14_400) * 14_400;
    const existing = buckets.get(bucketTs);
    if (!existing) {
      buckets.set(bucketTs, { ts: bucketTs, o: b.o, h: b.h, l: b.l, c: b.c });
    } else {
      existing.h = Math.max(existing.h, b.h);
      existing.l = Math.min(existing.l, b.l);
      existing.c = b.c;
    }
  }
  return Array.from(buckets.values())
    .sort((a, b) => a.ts - b.ts)
    .map((b) => ({
      ts: b.ts,
      label: formatBarLabel(b.ts, 'datetime'),
      o: Number(b.o.toFixed(decimals)),
      h: Number(b.h.toFixed(decimals)),
      l: Number(b.l.toFixed(decimals)),
      c: Number(b.c.toFixed(decimals)),
    }));
}

async function fetchBinanceKlines(
  pair: string,
  binanceSymbol: string,
  interval: string,
  decimals: number,
  cfg: (typeof SCALP_INTERVAL_CONFIG)[string],
): Promise<{ bars: Array<{ ts: number; label: string; o: number; h: number; l: number; c: number }>; ageMinutes: number; source: string }> {
  const url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(binanceSymbol)}&interval=${encodeURIComponent(cfg.binanceInterval)}&limit=160`;
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(6000),
  });
  if (!resp.ok) {
    throw new Error(`Binance klines returned ${resp.status} for ${pair}`);
  }
  const rows = (await resp.json()) as Array<Array<number | string>>;
  if (!Array.isArray(rows) || rows.length < 30) {
    throw new Error(`Insufficient Binance klines for ${pair} ${interval}`);
  }
  const bars = rows
    .map((r) => {
      const ts = Math.floor(Number(r[0]) / 1000);
      const o = Number(r[1]);
      const h = Number(r[2]);
      const l = Number(r[3]);
      const c = Number(r[4]);
      if (!Number.isFinite(ts) || !Number.isFinite(o) || !Number.isFinite(h) || !Number.isFinite(l) || !Number.isFinite(c) || c <= 0) {
        return null;
      }
      return {
        ts,
        label: formatBarLabel(ts, cfg.labelMode),
        o: Number(o.toFixed(decimals)),
        h: Number(h.toFixed(decimals)),
        l: Number(l.toFixed(decimals)),
        c: Number(c.toFixed(decimals)),
      };
    })
    .filter((b): b is { ts: number; label: string; o: number; h: number; l: number; c: number } => b !== null);
  if (bars.length < 30) {
    throw new Error(`Insufficient valid Binance klines for ${pair} ${interval}`);
  }
  const last = bars[bars.length - 1];
  const ageMinutes = Math.max(0, Math.round((Date.now() - last.ts * 1000) / 60_000));
  return {
    bars,
    ageMinutes,
    source: `Binance Live 24/7 ${interval} OHLC`,
  };
}

async function fetchScalpSeries(pair: string, interval: string): Promise<CachedEntry> {
  const key = `${pair}|${interval}`;
  const existing = scalpInFlight.get(key);
  if (existing) return existing;

  const task = (async () => {
    const inst = findMarketInstrument(pair);
    if (!inst) {
      throw new Error(`Unsupported instrument: ${pair}`);
    }
    const symbol = inst.yahooSymbol || YAHOO_PAIR_SYMBOLS[pair];
    const cfg = SCALP_INTERVAL_CONFIG[interval];
    const decimals = inst.decimals ?? PAIR_DECIMALS[pair] ?? 5;

    let sliced: Array<{ ts: number; label: string; o: number; h: number; l: number; c: number }> | null = null;
    let ageMinutes = 0;
    let marketClosed = false;
    let sourceLabel = '';

    // 24/7 Crypto: try real Binance order-book klines first, then Yahoo Finance fallback
    if (inst.binanceSymbol) {
      try {
        const bn = await fetchBinanceKlines(inst.symbol, inst.binanceSymbol, interval, decimals, cfg);
        sliced = bn.bars.slice(-160);
        ageMinutes = bn.ageMinutes;
        marketClosed = false;
        sourceLabel = bn.source;
      } catch {
        // Fall through to Yahoo Finance real OHLC
      }
    }

    if (!sliced) {
      const retryRanges: Record<string, string[]> = {
        '1m': [cfg.range, '5d'],
        '5m': [cfg.range, '1mo'],
        '15m': [cfg.range, '1mo'],
        '1h': [cfg.range, '3mo'],
      };
      const rangesToTry = retryRanges[interval] ?? [cfg.range];
      let lastBarsErr = `Insufficient ${interval} bars returned for ${inst.symbol}.`;

      for (const tryRange of rangesToTry) {
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${encodeURIComponent(cfg.upstreamInterval)}&range=${encodeURIComponent(tryRange)}`;

        const resp = await fetch(url, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(8000),
        });
        if (!resp.ok) {
          lastBarsErr = `Feed upstream returned ${resp.status} for ${inst.symbol} ${interval}`;
          continue;
        }

        const json = (await resp.json()) as {
          chart?: {
            result?: Array<{
              timestamp?: number[];
              meta?: { regularMarketPrice?: number; regularMarketTime?: number };
              indicators?: {
                quote?: Array<{
                  open?: Array<number | null>;
                  high?: Array<number | null>;
                  low?: Array<number | null>;
                  close?: Array<number | null>;
                }>;
              };
            }>;
          };
        };

        const result = json?.chart?.result?.[0];
        const quote0 = result?.indicators?.quote?.[0];
        const rawOpens = quote0?.open ?? [];
        const rawHighs = quote0?.high ?? [];
        const rawLows = quote0?.low ?? [];
        const rawCloses = quote0?.close ?? [];
        const rawTimestamps = result?.timestamp ?? [];

        const rawBars: Array<{ ts: number; o: number; h: number; l: number; c: number }> = [];
        for (let i = 0; i < rawCloses.length; i++) {
          const c = rawCloses[i];
          const ts = rawTimestamps[i] ?? 0;
          if (typeof c === 'number' && Number.isFinite(c) && c > 0 && ts > 0) {
            const oRaw = rawOpens[i];
            const hRaw = rawHighs[i];
            const lRaw = rawLows[i];
            const open = typeof oRaw === 'number' && Number.isFinite(oRaw) && oRaw > 0 ? oRaw : c;
            const high = Math.max(open, c, typeof hRaw === 'number' && Number.isFinite(hRaw) && hRaw > 0 ? hRaw : c);
            const low = Math.min(open, c, typeof lRaw === 'number' && Number.isFinite(lRaw) && lRaw > 0 ? lRaw : c);
            rawBars.push({ ts, o: open, h: high, l: low, c });
          }
        }

        const bars = cfg.aggregate4h
          ? aggregateBarsTo4h(rawBars, decimals)
          : rawBars.map((b) => ({
              ts: b.ts,
              label: formatBarLabel(b.ts, cfg.labelMode),
              o: Number(b.o.toFixed(decimals)),
              h: Number(b.h.toFixed(decimals)),
              l: Number(b.l.toFixed(decimals)),
              c: Number(b.c.toFixed(decimals)),
            }));

        if (bars.length < 30) {
          lastBarsErr = `Insufficient ${interval} bars returned for ${inst.symbol}.`;
          continue;
        }

        sliced = bars.slice(-160);
        const lastBar = sliced[sliced.length - 1];
        // Fold fresher regularMarketPrice from quote metadata into the forming bar
        const metaPrice = result?.meta?.regularMarketPrice;
        const metaTime = result?.meta?.regularMarketTime;
        if (typeof metaPrice === 'number' && Number.isFinite(metaPrice) && metaPrice > 0) {
          const mp = Number(metaPrice.toFixed(decimals));
          lastBar.c = mp;
          if (mp > lastBar.h) lastBar.h = mp;
          if (mp < lastBar.l) lastBar.l = mp;
        }
        const latestTsSec =
          typeof metaTime === 'number' && metaTime > lastBar.ts ? metaTime : lastBar.ts;
        ageMinutes = Math.max(0, Math.round((Date.now() - latestTsSec * 1000) / 60_000));
        const staleThreshold =
          interval === '1mo'
            ? 50_000
            : interval === '1wk'
              ? 14_400
              : interval === '1d'
                ? 4_320
                : interval === '4h'
                  ? 300
                  : interval === '1h'
                    ? 90
                    : 25;
        marketClosed = inst.is24x7 ? false : ageMinutes > staleThreshold;
        sourceLabel = cfg.aggregate4h
          ? `Yahoo Finance 4H ${inst.symbol} OHLC (aggregated from 1H)`
          : `Yahoo Finance ${interval} ${inst.symbol} OHLC`;
        break;
      }

      if (!sliced) {
        throw new Error(lastBarsErr);
      }
    }

    const lastBar = sliced[sliced.length - 1];
    const entry = buildCachedEntry({
      pair: inst.symbol,
      interval,
      isLive: true,
      marketClosed,
      lastBarAgeMinutes: ageMinutes,
      latestPrice: lastBar.c,
      barCount: sliced.length,
      bars: sliced,
      updatedAt: new Date().toISOString(),
      source: sourceLabel,
    });

    if (!scalpCache.has(key) && scalpCache.size >= MAX_SCALP_CACHE_ENTRIES) {
      const oldestKey = scalpCache.keys().next().value;
      if (oldestKey !== undefined) scalpCache.delete(oldestKey);
    }
    scalpCache.set(key, entry);
    return entry;
  })().finally(() => {
    scalpInFlight.delete(key);
  });

  scalpInFlight.set(key, task);
  return task;
}

app.get('/api/market-scalp', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!recordRateHit(scalpRateBuckets, ip, 60_000, 120)) {
    res.status(429).json({ error: 'Too many chart feed requests. Please wait a few seconds.' });
    return;
  }

  const rawPair = typeof req.query.pair === 'string' ? req.query.pair.trim().toUpperCase() : 'EUR/USD';
  const inst = findMarketInstrument(rawPair);
  const interval = typeof req.query.interval === 'string' ? req.query.interval.trim().toLowerCase() : '15m';

  if (!inst) {
    res.status(400).json({ error: `Unsupported instrument: ${rawPair}` });
    return;
  }
  const pair = inst.symbol;
  if (!Object.prototype.hasOwnProperty.call(SCALP_INTERVAL_CONFIG, interval)) {
    res.status(400).json({ error: 'Interval must be 1m, 5m, 15m, 1h, 4h, 1d, 1wk, or 1mo.' });
    return;
  }

  const cfg = SCALP_INTERVAL_CONFIG[interval];
  const key = `${pair}|${interval}`;
  const cached = scalpCache.get(key);
  if (cached) {
    const age = Date.now() - cached.ts;
    sendCachedEntry(req, res, cached, 10);
    if (age >= cfg.ttlMs && !scalpInFlight.has(key)) {
      void fetchScalpSeries(pair, interval).catch(() => {
        // keep serving cached bars on transient upstream glitch
      });
    }
    return;
  }

  try {
    const entry = await fetchScalpSeries(pair, interval);
    sendCachedEntry(req, res, entry, 10);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected market data error.';
    res.status(502).json({ error: msg });
  }
});

// Fast real-time interbank spot quote endpoint (Swissquote BBO primary, Yahoo fallback)
const liveQuoteCache = new Map<string, { entry: CachedEntry; data: { pair: string; price: number; bid: number; ask: number; spreadPips: number; ts: number; ageMinutes: number; marketClosed: boolean; source: string; updatedAt: string } }>();
const liveQuoteInFlight = new Map<string, Promise<{ entry: CachedEntry; data: { pair: string; price: number; bid: number; ask: number; spreadPips: number; ts: number; ageMinutes: number; marketClosed: boolean; source: string; updatedAt: string } }>>();
const liveQuoteRateBuckets = new Map<string, number[]>();
const LIVE_QUOTE_TTL_MS = 900;

const PAIR_PIP_SIZE: Record<string, number> = {
  'EUR/USD': 0.0001,
  'GBP/USD': 0.0001,
  'USD/JPY': 0.01,
  'USD/CHF': 0.0001,
  'AUD/USD': 0.0001,
  'USD/CAD': 0.0001,
  'EUR/JPY': 0.01,
  'GBP/JPY': 0.01,
  'XAU/USD': 0.1,
};

type LiveQuoteData = {
  pair: string;
  price: number;
  bid: number;
  ask: number;
  spreadPips: number;
  ts: number;
  ageMinutes: number;
  marketClosed: boolean;
  source: string;
  updatedAt: string;
};

async function fetchSwissquoteBbo(pair: string): Promise<LiveQuoteData> {
  const url = `https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/${pair}`;
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(3500),
  });
  if (!resp.ok) throw new Error(`Swissquote returned ${resp.status}`);
  const arr = (await resp.json()) as Array<{
    ts?: number;
    spreadProfilePrices?: Array<{
      spreadProfile?: string;
      bid?: number;
      ask?: number;
    }>;
  }>;
  const first = Array.isArray(arr) ? arr[0] : null;
  const profiles = first?.spreadProfilePrices ?? [];
  const chosen =
    profiles.find((p) => p.spreadProfile === 'prime') ??
    profiles.find((p) => p.spreadProfile === 'premium') ??
    profiles[0];
  if (
    !chosen ||
    typeof chosen.bid !== 'number' ||
    typeof chosen.ask !== 'number' ||
    !Number.isFinite(chosen.bid) ||
    !Number.isFinite(chosen.ask) ||
    chosen.bid <= 0 ||
    chosen.ask <= 0
  ) {
    throw new Error(`Invalid BBO quote for ${pair}`);
  }
  const decimals = PAIR_DECIMALS[pair] ?? 5;
  const pipSize = PAIR_PIP_SIZE[pair] ?? 0.0001;
  const bid = Number(chosen.bid.toFixed(decimals));
  const ask = Number(chosen.ask.toFixed(decimals));
  const price = Number(((bid + ask) / 2).toFixed(decimals));
  const spreadPips = Number(Math.max(0.1, (ask - bid) / pipSize).toFixed(1));
  const tsMs = typeof first?.ts === 'number' && first.ts > 0 ? first.ts : Date.now();
  const ageMinutes = Math.max(0, Math.round((Date.now() - tsMs) / 60_000));
  return {
    pair,
    price,
    bid,
    ask,
    spreadPips,
    ts: tsMs,
    ageMinutes,
    marketClosed: ageMinutes > 5,
    source: 'Swissquote Live BBO',
    updatedAt: new Date().toISOString(),
  };
}

async function fetchBinanceBookTicker(
  pair: string,
  binanceSymbol: string,
  decimals: number,
  pipSize: number,
): Promise<LiveQuoteData> {
  const url = `https://api.binance.com/api/v3/ticker/bookTicker?symbol=${encodeURIComponent(binanceSymbol)}`;
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(3500),
  });
  if (!resp.ok) throw new Error(`Binance bookTicker returned ${resp.status}`);
  const row = (await resp.json()) as { bidPrice?: string; askPrice?: string };
  const rawBid = Number(row?.bidPrice);
  const rawAsk = Number(row?.askPrice);
  if (!Number.isFinite(rawBid) || !Number.isFinite(rawAsk) || rawBid <= 0 || rawAsk <= 0) {
    throw new Error(`Invalid Binance quote for ${pair}`);
  }
  const bid = Number(rawBid.toFixed(decimals));
  const ask = Number(rawAsk.toFixed(decimals));
  const price = Number(((bid + ask) / 2).toFixed(decimals));
  const spreadPips = Number(Math.max(0.1, (ask - bid) / pipSize).toFixed(1));
  return {
    pair,
    price,
    bid,
    ask,
    spreadPips,
    ts: Date.now(),
    ageMinutes: 0,
    marketClosed: false,
    source: 'Binance Live 24/7 BBO',
    updatedAt: new Date().toISOString(),
  };
}

async function fetchYahooQuoteFallback(pair: string): Promise<LiveQuoteData> {
  const inst = findMarketInstrument(pair);
  const symbol = inst?.yahooSymbol ?? YAHOO_PAIR_SYMBOLS[pair];
  if (!symbol) throw new Error(`Unsupported instrument: ${pair}`);
  const decimals = inst?.decimals ?? PAIR_DECIMALS[pair] ?? 5;
  const pipSize = inst?.pipSize ?? PAIR_PIP_SIZE[pair] ?? 0.0001;
  const defaultSpreadPips =
    inst?.typicalSpreadPips ?? (pair === 'XAU/USD' ? 3.5 : pair.includes('JPY') ? 1.4 : 1.2);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1m&range=1m`;
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(4500),
  });
  if (!resp.ok) throw new Error(`Quote upstream returned ${resp.status}`);
  const json = (await resp.json()) as {
    chart?: {
      result?: Array<{
        meta?: {
          regularMarketPrice?: number;
          regularMarketTime?: number;
          marketState?: string;
        };
      }>;
    };
  };
  const meta = json?.chart?.result?.[0]?.meta;
  const rawPrice = meta?.regularMarketPrice;
  if (typeof rawPrice !== 'number' || !Number.isFinite(rawPrice) || rawPrice <= 0) {
    throw new Error(`No live price returned for ${pair}`);
  }
  const half = (defaultSpreadPips * pipSize) / 2;
  const price = Number(rawPrice.toFixed(decimals));
  const bid = Number((price - half).toFixed(decimals));
  const ask = Number((price + half).toFixed(decimals));
  const tsMs =
    typeof meta?.regularMarketTime === 'number' && meta.regularMarketTime > 0
      ? meta.regularMarketTime * 1000
      : Date.now();
  const ageMinutes = Math.max(0, Math.round((Date.now() - tsMs) / 60_000));
  const state = String(meta?.marketState || '').toUpperCase();
  const marketClosed = inst?.is24x7
    ? false
    : state === 'CLOSED' || state === 'POSTPOST' || state === 'PREPRE' || ageMinutes > 25;
  return {
    pair: inst?.symbol ?? pair,
    price,
    bid,
    ask,
    spreadPips: defaultSpreadPips,
    ts: tsMs,
    ageMinutes,
    marketClosed,
    source: 'Yahoo Finance',
    updatedAt: new Date().toISOString(),
  };
}

async function fetchLiveSpotQuote(pair: string): Promise<{ entry: CachedEntry; data: LiveQuoteData }> {
  const inst = findMarketInstrument(pair);
  const key = inst?.symbol ?? pair;
  const cached = liveQuoteCache.get(key);
  if (cached && Date.now() - cached.entry.ts < LIVE_QUOTE_TTL_MS) {
    return cached;
  }
  const existing = liveQuoteInFlight.get(key);
  if (existing) return existing;

  const task = (async () => {
    let data: LiveQuoteData;
    if (inst?.binanceSymbol) {
      // 24/7 Crypto: Binance live order-book bid/ask primary, Yahoo Finance fallback
      try {
        data = await fetchBinanceBookTicker(inst.symbol, inst.binanceSymbol, inst.decimals, inst.pipSize);
      } catch {
        data = await fetchYahooQuoteFallback(inst.symbol);
      }
    } else if (inst?.corePair || Object.prototype.hasOwnProperty.call(PAIR_PIP_SIZE, key)) {
      // Core FX & Gold: Swissquote live BBO primary, Yahoo Finance fallback
      try {
        data = await fetchSwissquoteBbo(key);
      } catch {
        data = await fetchYahooQuoteFallback(key);
      }
    } else {
      // Metals/Energy, Global Indices, African & Exotics: real Yahoo Finance quote
      data = await fetchYahooQuoteFallback(key);
    }
    const entry = buildCachedEntry(data);
    const wrapped = { entry, data };
    liveQuoteCache.set(key, wrapped);
    return wrapped;
  })().finally(() => {
    liveQuoteInFlight.delete(key);
  });

  liveQuoteInFlight.set(key, task);
  return task;
}

app.get('/api/live-quote', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!recordRateHit(liveQuoteRateBuckets, ip, 60_000, 300)) {
    res.status(429).json({ error: 'Too many quote requests.' });
    return;
  }
  const rawPair = typeof req.query.pair === 'string' ? req.query.pair.trim().toUpperCase() : 'EUR/USD';
  const inst = findMarketInstrument(rawPair);
  if (!inst) {
    res.status(400).json({ error: `Unsupported instrument: ${rawPair}` });
    return;
  }
  const pair = inst.symbol;
  const cached = liveQuoteCache.get(pair);
  try {
    const { entry } = await fetchLiveSpotQuote(pair);
    sendCachedEntry(req, res, entry, 0);
  } catch (err) {
    if (cached) {
      sendCachedEntry(req, res, cached.entry, 0);
      return;
    }
    const msg = err instanceof Error ? err.message : 'Quote fetch error.';
    res.status(502).json({ error: msg });
  }
});

// Low-battery persistent SSE tick stream (pushes real interbank ticks as they change)
// Live quote for any instrument in the multi-asset catalog (Forex, Crypto 24/7, Metals, Indices, Exotics)
const catalogQuoteCache = new Map<string, { ts: number; data: Record<string, unknown> }>();

app.get('/api/market-catalog-quote', async (req, res) => {
  const symbol = String(req.query.symbol || '').trim().toUpperCase();
  const inst = findMarketInstrument(symbol);
  if (!inst) {
    res.status(400).json({ error: 'Unknown instrument symbol', available: false });
    return;
  }
  const cached = catalogQuoteCache.get(inst.symbol);
  if (cached && Date.now() - cached.ts < 20_000) {
    res.json(cached.data);
    return;
  }
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(inst.yahooSymbol)}?interval=15m&range=2d`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(7000),
    });
    if (!resp.ok) {
      res.status(502).json({ symbol: inst.symbol, available: false, marketClosed: !inst.is24x7 });
      return;
    }
    const json = (await resp.json()) as {
      chart?: {
        result?: Array<{
          meta?: {
            regularMarketPrice?: number;
            chartPreviousClose?: number;
            previousClose?: number;
            currency?: string;
            marketState?: string;
          };
        }>;
      };
    };
    const meta = json.chart?.result?.[0]?.meta;
    const price = Number(meta?.regularMarketPrice ?? 0);
    const prev = Number(meta?.chartPreviousClose ?? meta?.previousClose ?? 0);
    if (!Number.isFinite(price) || price <= 0) {
      res.json({ symbol: inst.symbol, price: 0, changePct: null, currency: 'USD', marketClosed: !inst.is24x7, available: false });
      return;
    }
    const changePct = prev > 0 ? ((price - prev) / prev) * 100 : null;
    const state = String(meta?.marketState || '').toUpperCase();
    const marketClosed = inst.is24x7 ? false : state === 'CLOSED' || state === 'POSTPOST' || state === 'PREPRE';
    const data = {
      symbol: inst.symbol,
      label: inst.label,
      category: inst.category,
      price,
      changePct,
      currency: meta?.currency || 'USD',
      marketClosed,
      is24x7: inst.is24x7,
      available: true,
      updatedAt: new Date().toISOString(),
    };
    catalogQuoteCache.set(inst.symbol, { ts: Date.now(), data });
    res.json(data);
  } catch {
    if (cached) {
      res.json(cached.data);
      return;
    }
    res.status(502).json({ symbol: inst.symbol, available: false, marketClosed: !inst.is24x7 });
  }
});

app.get('/api/live-quote-stream', (req, res) => {
  const rawPair = typeof req.query.pair === 'string' ? req.query.pair.trim().toUpperCase() : 'EUR/USD';
  const inst = findMarketInstrument(rawPair);
  if (!inst) {
    res.status(400).json({ error: `Unsupported instrument: ${rawPair}` });
    return;
  }
  const pair = inst.symbol;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let closed = false;
  let lastKey = '';
  let lastPingAt = Date.now();
  let tickBusy = false;

  res.on('close', () => {
    if (!res.writableEnded) closed = true;
  });

  const pushTick = async () => {
    if (closed || tickBusy) return;
    tickBusy = true;
    try {
      const { data } = await fetchLiveSpotQuote(pair);
      if (closed) return;
      const key = `${data.bid}|${data.ask}|${data.marketClosed}`;
      if (key !== lastKey) {
        lastKey = key;
        res.write(`data: ${JSON.stringify(data)}\n\n`);
        lastPingAt = Date.now();
      } else if (Date.now() - lastPingAt >= 15_000) {
        res.write(': keepalive\n\n');
        lastPingAt = Date.now();
      }
    } catch {
      if (!closed && Date.now() - lastPingAt >= 15_000) {
        res.write(': keepalive\n\n');
        lastPingAt = Date.now();
      }
    } finally {
      tickBusy = false;
    }
  };

  void pushTick();
  const timer = setInterval(() => {
    if (closed) {
      clearInterval(timer);
      return;
    }
    void pushTick();
  }, 1_100);

  res.on('close', () => {
    closed = true;
    clearInterval(timer);
  });
});

// ---------------------------------------------------------------------------
// Live Economic News Calendar (Forex Factory weekly JSON)
// ---------------------------------------------------------------------------
const SUPPORTED_NEWS_CCY = new Set(['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'CHF']);

function buildRateLimitedNewsFallback(status: number, retryAfterSec: number): CachedEntry {
  return buildCachedEntry({
    isLive: false,
    rateLimited: status === 429,
    retryAfterSeconds: retryAfterSec,
    updatedAt: new Date().toISOString(),
    source:
      status === 429
        ? 'Forex Factory temporarily rate-limited (cooling down)'
        : 'Forex Factory temporarily unavailable',
    events: [],
  });
}

async function fetchAndCacheNewsCalendar(): Promise<CachedEntry> {
  if (newsInFlight) return newsInFlight;
  if (Date.now() < newsBackoffUntilMs) {
    if (newsCache) return newsCache;
    const waitSec = Math.max(30, Math.ceil((newsBackoffUntilMs - Date.now()) / 1000));
    return buildRateLimitedNewsFallback(429, waitSec);
  }
  newsInFlight = (async () => {
    const resp = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AitkenTrade/1.0)',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) {
      const retryHeader = Number(resp.headers.get('retry-after'));
      const cooldownMs =
        resp.status === 429
          ? Number.isFinite(retryHeader) && retryHeader > 0
            ? Math.min(retryHeader * 1000, 60 * 60_000)
            : 15 * 60_000
          : 2 * 60_000;
      newsBackoffUntilMs = Date.now() + cooldownMs;
      const waitSec = Math.ceil(cooldownMs / 1000);
      if (resp.status === 429) {
        console.warn(`News calendar upstream rate-limited (429); backing off for ${Math.round(waitSec / 60)}m.`);
      } else {
        console.warn(`News calendar upstream returned ${resp.status}; backing off for ${waitSec}s.`);
      }
      if (newsCache) return newsCache;
      return buildRateLimitedNewsFallback(resp.status, waitSec);
    }
    const raw = (await resp.json()) as Array<{
      title?: string;
      country?: string;
      date?: string;
      impact?: string;
      forecast?: string;
      previous?: string;
    }>;
    const nowMs = Date.now();
    const pairByCcy: Record<string, string[]> = {
      USD: ['EUR/USD', 'GBP/USD', 'USD/JPY', 'XAU/USD'],
      EUR: ['EUR/USD', 'EUR/JPY'],
      GBP: ['GBP/USD', 'GBP/JPY'],
      JPY: ['USD/JPY', 'EUR/JPY', 'GBP/JPY'],
      AUD: ['AUD/USD'],
      CAD: ['USD/CAD'],
      CHF: ['USD/CHF'],
    };

    const events = raw
      .filter((ev) => {
        if (!ev.country || !SUPPORTED_NEWS_CCY.has(ev.country)) return false;
        const imp = (ev.impact || '').toUpperCase();
        if (imp !== 'HIGH' && imp !== 'MEDIUM') return false;
        if (!ev.date) return false;
        const diffMin = (Date.parse(ev.date) - nowMs) / 60_000;
        return Number.isFinite(diffMin) && diffMin >= -60;
      })
      .map((ev, idx) => {
        const diffMin = Math.round((Date.parse(ev.date!) - nowMs) / 60_000);
        const ccy = ev.country!;
        const impact = (ev.impact || '').toUpperCase() === 'HIGH' ? 'HIGH' : 'MEDIUM';
        const codeBase = (ev.title || 'EVENT').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8);
        return {
          eventCode: `${ccy}_${codeBase}_${idx}`,
          eventTitle: ev.title || 'Scheduled Release',
          currency: ccy,
          impact,
          forecast: ev.forecast || '—',
          previous: ev.previous || '—',
          offsetMinutesFromNow: diffMin,
          description: `Live scheduled ${impact.toLowerCase()}-impact release for ${ccy} (${new Date(ev.date!).toUTCString()}).`,
          typicalPairImpact: pairByCcy[ccy] ?? [],
        };
      })
      .sort((a, b) => a.offsetMinutesFromNow - b.offsetMinutesFromNow)
      .slice(0, 20);

    const payload = {
      isLive: true,
      updatedAt: new Date().toISOString(),
      source: 'Forex Factory Weekly Calendar',
      events,
    };
    const entry = buildCachedEntry(payload);
    newsCache = entry;
    newsBackoffUntilMs = 0;
    try {
      fs.writeFileSync(NEWS_DISK_CACHE_PATH, JSON.stringify({ ts: entry.ts, payload }), 'utf8');
    } catch {
      // non-fatal disk cache write failure
    }
    return entry;
  })().finally(() => {
    newsInFlight = null;
  });
  return newsInFlight;
}

app.get('/api/news-calendar', async (req, res) => {
  try {
    if (newsCache) {
      const age = Date.now() - newsCache.ts;
      sendCachedEntry(req, res, newsCache, 300);
      if (age >= NEWS_TTL_MS && Date.now() >= newsBackoffUntilMs && !newsInFlight) {
        void fetchAndCacheNewsCalendar().catch(() => {
          // keep serving stale cache on transient upstream failure
        });
      }
      return;
    }
    const entry = await fetchAndCacheNewsCalendar();
    sendCachedEntry(req, res, entry, 300);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected news calendar error.';
    console.warn('News calendar fetch fallback:', msg);
    newsBackoffUntilMs = Date.now() + 2 * 60_000;
    if (newsCache) {
      sendCachedEntry(req, res, newsCache, 120);
      return;
    }
    sendCachedEntry(req, res, buildRateLimitedNewsFallback(502, 120), 60);
  }
});

// ---------------------------------------------------------------------------
// Live Global Macro Factors & Financial News Sentiment Engine
// ---------------------------------------------------------------------------
const MACRO_BENCHMARKS: Array<{
  key: string;
  symbol: string;
  label: string;
  category: 'dollar' | 'yield' | 'risk' | 'equity' | 'commodity';
  decimals: number;
  unit?: string;
}> = [
  { key: 'dxy', symbol: 'DX-Y.NYB', label: 'US Dollar Index (DXY)', category: 'dollar', decimals: 2 },
  { key: 'us3m', symbol: '^IRX', label: 'US 3M T-Bill Yield', category: 'yield', decimals: 2, unit: '%' },
  { key: 'us10y', symbol: '^TNX', label: 'US 10Y Treasury Yield', category: 'yield', decimals: 2, unit: '%' },
  { key: 'us30y', symbol: '^TYX', label: 'US 30Y Bond Yield', category: 'yield', decimals: 2, unit: '%' },
  { key: 'vix', symbol: '^VIX', label: 'CBOE Fear Index (VIX)', category: 'risk', decimals: 2 },
  { key: 'sp500', symbol: '^GSPC', label: 'S&P 500 Futures/Cash', category: 'equity', decimals: 1 },
  { key: 'stoxx50', symbol: '^STOXX50E', label: 'Euro Stoxx 50', category: 'equity', decimals: 1 },
  { key: 'nikkei', symbol: '^N225', label: 'Nikkei 225', category: 'equity', decimals: 0 },
  { key: 'oil', symbol: 'CL=F', label: 'WTI Crude Oil', category: 'commodity', decimals: 2, unit: '$' },
  { key: 'gold', symbol: 'GC=F', label: 'Gold Futures', category: 'commodity', decimals: 1, unit: '$' },
  { key: 'silver', symbol: 'SI=F', label: 'Silver Futures', category: 'commodity', decimals: 2, unit: '$' },
  { key: 'copper', symbol: 'HG=F', label: 'Copper Futures', category: 'commodity', decimals: 2, unit: '$' },
];

const GLOBAL_FACTORS_TTL_MS = 2 * 60_000;
const GLOBAL_NEWS_TTL_MS = 8 * 60_000;
let globalFactorsCache: CachedEntry | null = null;
let globalFactorsInFlight: Promise<CachedEntry> | null = null;
let cachedHeadlines: Array<{
  title: string;
  source: string;
  publishedAt: string;
  link: string;
  sentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  sentimentScore: number;
  currencies: string[];
}> = [];
let cachedHeadlinesTs = 0;

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const BULLISH_TERMS = [
  'surge', 'surges', 'rally', 'rallies', 'rises', 'rise', 'gain', 'gains', 'jump', 'jumps',
  'climb', 'climbs', 'soar', 'soars', 'boost', 'hawkish', 'hike', 'beats', 'strong', 'stronger',
  'record high', 'rebound', 'breakout', 'bullish', 'support', 'upgrade', 'optimism',
];
const BEARISH_TERMS = [
  'drop', 'drops', 'fall', 'falls', 'plunge', 'plunges', 'slide', 'slides', 'slump', 'slumps',
  'tumble', 'tumbles', 'sink', 'sinks', 'decline', 'weak', 'weaker', 'dovish', 'cut', 'cuts',
  'recession', 'tariff', 'war', 'crisis', 'crash', 'selloff', 'sell-off', 'miss', 'misses',
  'fears', 'fear', 'bearish', 'warning', 'inflation spike', 'risk-off', 'tension', 'conflict',
];

const CURRENCY_KEYWORDS: Record<string, string[]> = {
  USD: ['dollar', 'usd', 'fed', 'federal reserve', 'powell', 'fomc', 'treasury', 'payroll', 'nfp', 'u.s.', 'us cpi', 'us inflation'],
  EUR: ['euro', 'eur', 'ecb', 'lagarde', 'eurozone', 'germany', 'german', 'france'],
  GBP: ['pound', 'sterling', 'gbp', 'boe', 'bank of england', 'uk ', 'britain', 'british'],
  JPY: ['yen', 'jpy', 'boj', 'bank of japan', 'tokyo', 'japan', 'japanese', 'ueda'],
  AUD: ['aussie', 'aud', 'rba', 'australia', 'australian', 'china', 'copper', 'iron ore'],
  CAD: ['loonie', 'cad', 'boc', 'bank of canada', 'canada', 'canadian', 'crude', 'oil', 'opec'],
  CHF: ['franc', 'chf', 'snb', 'swiss', 'switzerland'],
  XAU: ['gold', 'xau', 'bullion', 'safe haven', 'safe-haven', 'precious metal'],
};

function scoreHeadline(title: string): {
  sentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  sentimentScore: number;
  currencies: string[];
} {
  const lower = title.toLowerCase();
  let score = 0;
  for (const w of BULLISH_TERMS) if (lower.includes(w)) score += 1;
  for (const w of BEARISH_TERMS) if (lower.includes(w)) score -= 1;
  const clamped = Math.max(-3, Math.min(3, score));
  const sentiment = clamped > 0 ? 'BULLISH' : clamped < 0 ? 'BEARISH' : 'NEUTRAL';
  const currencies: string[] = [];
  for (const [ccy, kws] of Object.entries(CURRENCY_KEYWORDS)) {
    if (kws.some((k) => lower.includes(k))) currencies.push(ccy);
  }
  return { sentiment, sentimentScore: clamped, currencies };
}

function parseRssItems(xml: string, fallbackSource: string, maxItems: number) {
  const items: typeof cachedHeadlines = [];
  const itemMatches = xml.match(/<item[\s\S]*?<\/item>/gi) ?? [];
  for (const block of itemMatches) {
    if (items.length >= maxItems) break;
    const titleRaw = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '';
    const linkRaw = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] ?? '';
    const pubRaw = block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] ?? '';
    const srcRaw = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] ?? fallbackSource;
    const title = decodeXmlEntities(titleRaw).replace(/\s+-\s+[^-]{2,40}$/, '');
    if (!title || title.length < 12) continue;
    const link = decodeXmlEntities(linkRaw);
    const safeLink = link.startsWith('https://') || link.startsWith('http://') ? link : '';
    const source = decodeXmlEntities(srcRaw) || fallbackSource;
    const parsedTime = pubRaw ? Date.parse(decodeXmlEntities(pubRaw)) : NaN;
    const publishedAt = Number.isFinite(parsedTime) ? new Date(parsedTime).toISOString() : new Date().toISOString();
    const scored = scoreHeadline(title);
    items.push({
      title: title.slice(0, 180),
      source: source.slice(0, 40),
      publishedAt,
      link: safeLink,
      ...scored,
    });
  }
  return items;
}

async function fetchGlobalHeadlines(): Promise<typeof cachedHeadlines> {
  if (cachedHeadlines.length > 0 && Date.now() - cachedHeadlinesTs < GLOBAL_NEWS_TTL_MS) {
    return cachedHeadlines;
  }
  const feeds = [
    {
      url: 'https://news.google.com/rss/search?q=(forex+OR+USD+OR+EUR+OR+GBP+OR+JPY+OR+gold+OR+Fed+OR+ECB+OR+oil)+when:1d&hl=en-US&gl=US&ceid=US:en',
      source: 'Google News',
    },
    {
      url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories',
      source: 'MarketWatch',
    },
  ];
  const results = await Promise.allSettled(
    feeds.map(async (f) => {
      const r = await fetch(f.url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AitkenTrade/1.0)', Accept: 'application/rss+xml, text/xml' },
        signal: AbortSignal.timeout(5500),
      });
      if (!r.ok) throw new Error(`RSS ${f.source} returned ${r.status}`);
      const xml = await r.text();
      return parseRssItems(xml, f.source, 8);
    }),
  );
  const seen = new Set<string>();
  const merged: typeof cachedHeadlines = [];
  for (const res of results) {
    if (res.status !== 'fulfilled') continue;
    for (const item of res.value) {
      const key = item.title.toLowerCase().slice(0, 48);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
  }
  merged.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  const macroRelevant = merged.filter(
    (h) =>
      h.currencies.length > 0 ||
      /\b(rate|inflation|cpi|gdp|bond|yield|tariff|central bank|treasury|market|stocks|forex|currency)\b/i.test(
        h.title,
      ),
  );
  const chosen = macroRelevant.length >= 4 ? macroRelevant : merged;
  if (chosen.length > 0) {
    cachedHeadlines = chosen.slice(0, 12);
    cachedHeadlinesTs = Date.now();
  }
  return cachedHeadlines;
}

async function fetchGlobalFactors(): Promise<CachedEntry> {
  if (globalFactorsInFlight) return globalFactorsInFlight;
  globalFactorsInFlight = (async () => {
    const [benchSettled, headlines] = await Promise.all([
      Promise.allSettled(
        MACRO_BENCHMARKS.map(async (b) => {
          const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(b.symbol)}?range=5d&interval=1h`;
          const r = await fetch(url, {
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AitkenTrade/1.0)' },
            signal: AbortSignal.timeout(6000),
          });
          if (!r.ok) throw new Error(`${b.symbol} HTTP ${r.status}`);
          const json = (await r.json()) as {
            chart?: {
              result?: Array<{
                meta?: { regularMarketPrice?: number; chartPreviousClose?: number };
                indicators?: { quote?: Array<{ close?: Array<number | null> }> };
              }>;
            };
          };
          const res0 = json?.chart?.result?.[0];
          const closes = (res0?.indicators?.quote?.[0]?.close ?? []).filter(
            (v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0,
          );
          if (closes.length < 2) throw new Error(`${b.symbol} empty`);
          const last = res0?.meta?.regularMarketPrice ?? closes[closes.length - 1];
          const prev24Idx = Math.max(0, closes.length - 25);
          const prev24 = closes[prev24Idx];
          const prev5d = closes[0];
          const change24hPct = prev24 > 0 ? ((last - prev24) / prev24) * 100 : 0;
          const change5dPct = prev5d > 0 ? ((last - prev5d) / prev5d) * 100 : 0;
          const change24hAbs = last - prev24;
          return {
            key: b.key,
            symbol: b.symbol,
            label: b.label,
            category: b.category,
            price: Number(last.toFixed(b.decimals)),
            unit: b.unit ?? '',
            change24hPct: Number(change24hPct.toFixed(2)),
            change5dPct: Number(change5dPct.toFixed(2)),
            change24hAbs: Number(change24hAbs.toFixed(b.decimals + 1)),
            direction: change24hPct > 0.12 ? 'UP' : change24hPct < -0.12 ? 'DOWN' : 'FLAT',
          };
        }),
      ),
      fetchGlobalHeadlines().catch(() => cachedHeadlines),
    ]);

    const benchmarks: Record<
      string,
      {
        key: string;
        symbol: string;
        label: string;
        category: string;
        price: number;
        unit: string;
        change24hPct: number;
        change5dPct: number;
        change24hAbs: number;
        direction: 'UP' | 'DOWN' | 'FLAT';
      }
    > = {};
    for (const s of benchSettled) {
      if (s.status === 'fulfilled') benchmarks[s.value.key] = s.value as typeof benchmarks[string];
    }

    const dxy = benchmarks.dxy;
    const us10y = benchmarks.us10y;
    const us3m = benchmarks.us3m;
    const vix = benchmarks.vix;
    const sp500 = benchmarks.sp500;
    const stoxx = benchmarks.stoxx50;
    const nikkei = benchmarks.nikkei;
    const gold = benchmarks.gold;
    const silver = benchmarks.silver;

    const yieldCurveSpreadBps =
      us10y && us3m ? Math.round((us10y.price - us3m.price) * 100) : null;
    const us10yDeltaBps24h = us10y ? Math.round(us10y.change24hAbs * 100) : 0;
    const goldSilverRatio =
      gold && silver && silver.price > 0 ? Number((gold.price / silver.price).toFixed(1)) : null;

    let riskScore = 0;
    if (vix) {
      if (vix.price >= 22 || vix.change24hPct >= 8) riskScore -= 2;
      else if (vix.price <= 16.5 && vix.change24hPct <= 2) riskScore += 1;
    }
    const eqAvg = [sp500?.change24hPct, stoxx?.change24hPct, nikkei?.change24hPct].filter(
      (x): x is number => typeof x === 'number',
    );
    if (eqAvg.length > 0) {
      const avg = eqAvg.reduce((a, b) => a + b, 0) / eqAvg.length;
      if (avg >= 0.35) riskScore += 1;
      else if (avg <= -0.45) riskScore -= 1;
    }
    const riskRegime = riskScore >= 1 ? 'RISK_ON' : riskScore <= -1 ? 'RISK_OFF' : 'MIXED';

    // Aggregate currency sentiment from live headlines
    const currencySentiment: Record<string, { score: number; count: number }> = {};
    for (const h of headlines) {
      for (const ccy of h.currencies) {
        if (!currencySentiment[ccy]) currencySentiment[ccy] = { score: 0, count: 0 };
        currencySentiment[ccy].score += h.sentimentScore;
        currencySentiment[ccy].count += 1;
      }
    }

    // Reuse cached economic calendar events for imminent event blackout awareness
    let upcomingHighImpact: Array<{ eventTitle: string; currency: string; offsetMinutesFromNow: number }> = [];
    if (newsCache) {
      try {
        const parsed = JSON.parse(newsCache.json.toString('utf8')) as {
          events?: Array<{ eventTitle?: string; currency?: string; impact?: string; offsetMinutesFromNow?: number }>;
        };
        upcomingHighImpact = (parsed.events ?? [])
          .filter(
            (e) =>
              e.impact === 'HIGH' &&
              typeof e.offsetMinutesFromNow === 'number' &&
              e.offsetMinutesFromNow >= -30 &&
              e.offsetMinutesFromNow <= 24 * 60,
          )
          .slice(0, 8)
          .map((e) => ({
            eventTitle: e.eventTitle || 'High-Impact Release',
            currency: e.currency || 'USD',
            offsetMinutesFromNow: e.offsetMinutesFromNow ?? 0,
          }));
      } catch {
        upcomingHighImpact = [];
      }
    }

    const payload = {
      isLive: Object.keys(benchmarks).length >= 6,
      updatedAt: new Date().toISOString(),
      source: 'Yahoo Finance Intermarket + Google News / MarketWatch RSS',
      benchmarkCount: Object.keys(benchmarks).length,
      benchmarks,
      derived: {
        dxyBias: dxy
          ? dxy.change24hPct >= 0.18
            ? 'USD_STRONG'
            : dxy.change24hPct <= -0.18
              ? 'USD_WEAK'
              : 'NEUTRAL'
          : 'NEUTRAL',
        yieldCurveSpreadBps,
        us10yDeltaBps24h,
        riskRegime,
        goldSilverRatio,
      },
      headlines,
      currencySentiment,
      upcomingHighImpact,
    };

    const entry = buildCachedEntry(payload);
    globalFactorsCache = entry;
    return entry;
  })().finally(() => {
    globalFactorsInFlight = null;
  });
  return globalFactorsInFlight;
}

app.get('/api/global-factors', async (req, res) => {
  try {
    if (globalFactorsCache) {
      const age = Date.now() - globalFactorsCache.ts;
      sendCachedEntry(req, res, globalFactorsCache, 60);
      if (age >= GLOBAL_FACTORS_TTL_MS && !globalFactorsInFlight) {
        void fetchGlobalFactors().catch(() => {
          // retain stale cache on transient network issue
        });
      }
      return;
    }
    const entry = await fetchGlobalFactors();
    sendCachedEntry(req, res, entry, 60);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected global factors error.';
    if (globalFactorsCache) {
      sendCachedEntry(req, res, globalFactorsCache, 30);
      return;
    }
    res.status(502).json({ error: msg });
  }
});

// ---------------------------------------------------------------------------
// Real Safaricom M-Pesa Daraja STK Push (requires merchant credentials)
// ---------------------------------------------------------------------------
const mpesaRateBuckets = new Map<string, number[]>();
const KENYA_MSISDN_RE = /^254[17]\d{8}$/;

function getMpesaStatus() {
  const missingKeys: string[] = [];
  if (!process.env.MPESA_CONSUMER_KEY) missingKeys.push('MPESA_CONSUMER_KEY');
  if (!process.env.MPESA_CONSUMER_SECRET) missingKeys.push('MPESA_CONSUMER_SECRET');
  if (!process.env.MPESA_SHORTCODE) missingKeys.push('MPESA_SHORTCODE');
  if (!process.env.MPESA_PASSKEY) missingKeys.push('MPESA_PASSKEY');
  if (!process.env.MPESA_CALLBACK_URL) missingKeys.push('MPESA_CALLBACK_URL');
  const env = process.env.MPESA_ENV === 'production' ? 'production' : 'sandbox';
  return { configured: missingKeys.length === 0, env, missingKeys };
}

function normalizeKenyaMsisdn(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('254') && digits.length === 12) return digits;
  if ((digits.startsWith('07') || digits.startsWith('01')) && digits.length === 10) {
    return `254${digits.slice(1)}`;
  }
  if ((digits.startsWith('7') || digits.startsWith('1')) && digits.length === 9) {
    return `254${digits}`;
  }
  return digits;
}

app.get('/api/mpesa/status', (_req, res) => {
  res.json(getMpesaStatus());
});

app.post('/api/mpesa/stk-push', async (req, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (!recordRateHit(mpesaRateBuckets, ip, 60_000, 4)) {
      res.status(429).json({ error: 'Too many M-Pesa requests. Please wait a minute before trying again.' });
      return;
    }

    const { phone, amount, accountRef } = req.body as {
      phone?: unknown;
      amount?: unknown;
      accountRef?: unknown;
    };
    const msisdn = typeof phone === 'string' ? normalizeKenyaMsisdn(phone) : '';
    const kesAmount = Math.round(Number(amount));
    const safeRef =
      typeof accountRef === 'string'
        ? accountRef.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 12) || 'AitkenTrade'
        : 'AitkenTrade';

    if (!KENYA_MSISDN_RE.test(msisdn)) {
      res.status(400).json({ error: 'Enter a valid Kenyan M-Pesa number (e.g., +2547XXXXXXXX or 07XXXXXXXX).' });
      return;
    }
    if (!Number.isFinite(kesAmount) || kesAmount < 1 || kesAmount > 150000) {
      res.status(400).json({ error: 'Amount must be a whole KES value between 1 and 150,000.' });
      return;
    }

    const status = getMpesaStatus();
    if (!status.configured) {
      res.status(503).json({
        error: `M-Pesa STK Push is not connected yet. Add these Safaricom Daraja keys in Settings > Secrets: ${status.missingKeys.join(', ')}.`,
        missingKeys: status.missingKeys,
      });
      return;
    }

    const callbackUrl = process.env.MPESA_CALLBACK_URL!.trim();
    if (!callbackUrl.startsWith('https://')) {
      res.status(400).json({ error: 'MPESA_CALLBACK_URL must be a valid public https:// URL.' });
      return;
    }

    const baseHost =
      status.env === 'production'
        ? 'https://api.safaricom.co.ke'
        : 'https://sandbox.safaricom.co.ke';
    const consumerKey = process.env.MPESA_CONSUMER_KEY!.trim();
    const consumerSecret = process.env.MPESA_CONSUMER_SECRET!.trim();
    const shortcode = process.env.MPESA_SHORTCODE!.trim();
    const passkey = process.env.MPESA_PASSKEY!.trim();

    const basicAuth = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');
    const oauthResp = await fetch(`${baseHost}/oauth/v1/generate?grant_type=client_credentials`, {
      method: 'GET',
      headers: { Authorization: `Basic ${basicAuth}` },
      signal: AbortSignal.timeout(10000),
    });
    const oauthData = (await oauthResp.json().catch(() => ({}))) as { access_token?: string; errorMessage?: string };
    if (!oauthResp.ok || !oauthData.access_token) {
      res.status(502).json({
        error: oauthData.errorMessage || `Safaricom OAuth failed (${oauthResp.status}). Check your Consumer Key and Secret.`,
      });
      return;
    }

    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const timestamp = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
    const password = Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');

    const stkResp = await fetch(`${baseHost}/mpesa/stkpush/v1/processrequest`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${oauthData.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        BusinessShortCode: shortcode,
        Password: password,
        Timestamp: timestamp,
        TransactionType: 'CustomerPayBillOnline',
        Amount: kesAmount,
        PartyA: msisdn,
        PartyB: shortcode,
        PhoneNumber: msisdn,
        CallBackURL: callbackUrl,
        AccountReference: safeRef,
        TransactionDesc: 'Duncans Ledger Funding',
      }),
      signal: AbortSignal.timeout(12000),
    });
    const stkData = (await stkResp.json().catch(() => ({}))) as {
      ResponseCode?: string;
      CheckoutRequestID?: string;
      CustomerMessage?: string;
      errorMessage?: string;
    };
    if (!stkResp.ok || stkData.ResponseCode !== '0') {
      res.status(502).json({
        error: stkData.errorMessage || stkData.CustomerMessage || `Safaricom STK Push returned ${stkResp.status}.`,
      });
      return;
    }

    res.json({
      ok: true,
      env: status.env,
      checkoutRequestId: stkData.CheckoutRequestID,
      customerMessage: stkData.CustomerMessage || 'Check your phone to enter your M-Pesa PIN.',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected M-Pesa API error.';
    console.error('M-Pesa STK API error:', msg);
    res.status(500).json({ error: msg });
  }
});

app.post('/api/mpesa/callback', (req, res) => {
  const stkCallback = (req.body as { Body?: { stkCallback?: { ResultCode?: number; CheckoutRequestID?: string; ResultDesc?: string } } })?.Body?.stkCallback;
  if (stkCallback) {
    console.log('M-Pesa callback received:', {
      resultCode: stkCallback.ResultCode,
      checkoutRequestId: stkCallback.CheckoutRequestID,
      resultDesc: stkCallback.ResultDesc,
    });
  }
  res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
});

// ---------------------------------------------------------------------------
// Entry Gate Security: Server-side SVG Captcha + scrypt Access Code Verification
// ---------------------------------------------------------------------------
const ACCESS_SIGNING_KEY = process.env.SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.SESSION_SECRET).digest()
  : crypto.randomBytes(32);

const usedCaptchaNonces = new Map<string, number>();
const accessRateBuckets = new Map<string, number[]>();
const CAPTCHA_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

let claimedAccessRecord: { salt: string; hashHex: string } | null = null;

function scryptHashHexAsync(value: string, salt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(value, salt, 32, (err, derived) => {
      if (err) reject(err);
      else resolve(derived.toString('hex'));
    });
  });
}

function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function signPayload(payloadObj: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto.createHmac('sha256', ACCESS_SIGNING_KEY).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySignedPayload<T>(token: string): T | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', ACCESS_SIGNING_KEY).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

function isPasscodeConfigured(): boolean {
  return Boolean((process.env.SITE_ACCESS_CODE || '').trim()) || claimedAccessRecord !== null;
}

async function verifyAccessCodeAsync(submitted: string): Promise<boolean> {
  const envCode = (process.env.SITE_ACCESS_CODE || '').trim();
  if (envCode) {
    const a = crypto.createHash('sha256').update(submitted).digest();
    const b = crypto.createHash('sha256').update(envCode).digest();
    return crypto.timingSafeEqual(a, b);
  }
  if (!claimedAccessRecord) return false;
  const candidate = await scryptHashHexAsync(submitted, claimedAccessRecord.salt);
  return safeEqualHex(candidate, claimedAccessRecord.hashHex);
}

function renderCaptchaSvg(code: string): string {
  const width = 220;
  const height = 64;
  const colors = ['#F59E0B', '#34D399', '#FDE68A', '#FB923C', '#A7F3D0'];
  const rand = (max: number) => crypto.randomInt(0, max);

  let noise = '';
  for (let i = 0; i < 6; i++) {
    const x1 = rand(width);
    const y1 = rand(height);
    const cx = rand(width);
    const cy = rand(height);
    const x2 = rand(width);
    const y2 = rand(height);
    const col = colors[rand(colors.length)];
    noise += `<path d="M${x1},${y1} Q${cx},${cy} ${x2},${y2}" fill="none" stroke="${col}" stroke-opacity="0.28" stroke-width="1.4"/>`;
  }
  for (let i = 0; i < 38; i++) {
    const x = rand(width);
    const y = rand(height);
    const r = 1 + rand(2);
    noise += `<circle cx="${x}" cy="${y}" r="${r}" fill="#F59E0B" fill-opacity="${(0.14 + rand(22) / 100).toFixed(2)}"/>`;
  }

  let letters = '';
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    const x = 28 + i * 36 + rand(8) - 4;
    const y = 39 + rand(12) - 6;
    const rot = rand(36) - 18;
    const col = colors[i % colors.length];
    const skew = rand(18) - 9;
    letters += `<text x="${x}" y="${y}" transform="rotate(${rot} ${x} ${y}) skewX(${skew})" font-family="monospace" font-size="28" font-weight="700" fill="${col}" letter-spacing="1">${ch}</text>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img"><rect width="${width}" height="${height}" rx="8" fill="#06120E"/>${noise}${letters}</svg>`;
}

function checkCaptchaToken(token: string, answer: string): { ok: boolean; error?: string } {
  const now = Date.now();
  // Prune expired nonces
  for (const [k, exp] of usedCaptchaNonces.entries()) {
    if (exp < now) usedCaptchaNonces.delete(k);
  }
  const payload = verifySignedPayload<{ nonce: string; hash: string; exp: number }>(token);
  if (!payload || typeof payload.exp !== 'number' || payload.exp < now) {
    return { ok: false, error: 'Security check expired. Refresh the image and try again.' };
  }
  if (usedCaptchaNonces.has(payload.nonce)) {
    return { ok: false, error: 'Security check was already used. Please refresh for a new code.' };
  }
  const cleanAns = answer.replace(/\s+/g, '').toUpperCase();
  const ansHash = crypto.createHmac('sha256', ACCESS_SIGNING_KEY).update(`${payload.nonce}:${cleanAns}`).digest('hex');
  if (!safeEqualHex(ansHash, payload.hash)) {
    return { ok: false, error: 'Human verification code did not match. Try again.' };
  }
  usedCaptchaNonces.set(payload.nonce, payload.exp);
  return { ok: true };
}

function checkAccessRateLimit(ip: string): boolean {
  return recordRateHit(accessRateBuckets, ip, 5 * 60_000, 10);
}

// Keep memory bounded under 1,000+ concurrent clients
setInterval(() => {
  const now = Date.now();
  for (const [k, exp] of usedCaptchaNonces.entries()) {
    if (exp < now) usedCaptchaNonces.delete(k);
  }
  pruneRateMap(smsRateBuckets, 60_000);
  pruneRateMap(mpesaRateBuckets, 60_000);
  pruneRateMap(accessRateBuckets, 5 * 60_000);
  pruneRateMap(vaultRateBuckets, 5 * 60_000);
  pruneRateMap(shareRateBuckets, 5 * 60_000);
  pruneRateMap(pepperstoneRateBuckets, 60_000);
  pruneRateMap(scalpRateBuckets, 60_000);
  for (const [k, rec] of activeInvites.entries()) {
    if (rec.expiresAtMs <= now || (rec.maxUses > 0 && rec.usedCount >= rec.maxUses)) {
      activeInvites.delete(k);
    }
  }
}, 5 * 60_000).unref();

app.get('/api/access/status', (req, res) => {
  const unlocked = verifyLedgerAccessBearer(req.headers.authorization || '');
  const envConfigured = Boolean((process.env.SITE_ACCESS_CODE || '').trim());
  const configured = isPasscodeConfigured();
  res.json({
    unlocked,
    configured,
    envConfigured,
    needsSetup: !configured,
  });
});

app.post('/api/access/verify-human', (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!recordRateHit(accessRateBuckets, ip, 5 * 60_000, 20)) {
    res.status(429).json({ error: 'Too many verification attempts. Please wait a moment.' });
    return;
  }
  const { captchaToken, captchaAnswer } = (req.body || {}) as {
    captchaToken?: unknown;
    captchaAnswer?: unknown;
  };
  const cTok = typeof captchaToken === 'string' ? captchaToken : '';
  const cAns = typeof captchaAnswer === 'string' ? captchaAnswer : '';
  const cap = checkCaptchaToken(cTok, cAns);
  if (!cap.ok) {
    res.status(400).json({ error: cap.error });
    return;
  }
  const sessionToken = signPayload({ scope: 'ledger_access', exp: Date.now() + 12 * 3600_000 });
  res.json({ ok: true, token: sessionToken });
});

app.get('/api/access/challenge', (_req, res) => {
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += CAPTCHA_CHARS[crypto.randomInt(0, CAPTCHA_CHARS.length)];
  }
  const nonce = crypto.randomBytes(12).toString('hex');
  const exp = Date.now() + 180_000;
  const hash = crypto.createHmac('sha256', ACCESS_SIGNING_KEY).update(`${nonce}:${code}`).digest('hex');
  const token = signPayload({ nonce, hash, exp });
  const svg = renderCaptchaSvg(code);
  res.json({ token, svg, expiresInSeconds: 180 });
});

app.post('/api/access/setup', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkAccessRateLimit(ip)) {
    res.status(429).json({ error: 'Too many attempts. Please wait a few minutes and try again.' });
    return;
  }
  if (isPasscodeConfigured()) {
    res.status(409).json({ error: 'Access code is already configured. Please enter it to unlock.' });
    return;
  }
  const { accessCode, captchaToken, captchaAnswer } = req.body as {
    accessCode?: unknown;
    captchaToken?: unknown;
    captchaAnswer?: unknown;
  };
  const code = typeof accessCode === 'string' ? accessCode.trim() : '';
  const cTok = typeof captchaToken === 'string' ? captchaToken : '';
  const cAns = typeof captchaAnswer === 'string' ? captchaAnswer : '';

  if (code.length < 6 || code.length > 64) {
    res.status(400).json({ error: 'Access code must be between 6 and 64 characters.' });
    return;
  }
  const cap = checkCaptchaToken(cTok, cAns);
  if (!cap.ok) {
    res.status(400).json({ error: cap.error });
    return;
  }

  try {
    const salt = crypto.randomBytes(16).toString('hex');
    const hashHex = await scryptHashHexAsync(code, salt);
    claimedAccessRecord = { salt, hashHex };
    const sessionToken = signPayload({ scope: 'ledger_access', exp: Date.now() + 12 * 3600_000 });
    res.json({ ok: true, token: sessionToken, configured: true });
  } catch {
    res.status(500).json({ error: 'Failed to store access code. Please retry.' });
  }
});

app.post('/api/access/verify', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkAccessRateLimit(ip)) {
    res.status(429).json({ error: 'Too many unlock attempts. Please wait a few minutes.' });
    return;
  }
  if (!isPasscodeConfigured()) {
    res.status(409).json({ error: 'Access code not yet set. Complete the first-time setup first.', needsSetup: true });
    return;
  }
  const { accessCode, captchaToken, captchaAnswer } = req.body as {
    accessCode?: unknown;
    captchaToken?: unknown;
    captchaAnswer?: unknown;
  };
  const code = typeof accessCode === 'string' ? accessCode.trim() : '';
  const cTok = typeof captchaToken === 'string' ? captchaToken : '';
  const cAns = typeof captchaAnswer === 'string' ? captchaAnswer : '';

  if (!code) {
    res.status(400).json({ error: 'Enter the access code.' });
    return;
  }
  const cap = checkCaptchaToken(cTok, cAns);
  if (!cap.ok) {
    res.status(400).json({ error: cap.error });
    return;
  }
  try {
    const ok = await verifyAccessCodeAsync(code);
    if (!ok) {
      res.status(401).json({ error: 'Incorrect access code. Please check and try again.' });
      return;
    }
    const sessionToken = signPayload({ scope: 'ledger_access', exp: Date.now() + 12 * 3600_000 });
    res.json({ ok: true, token: sessionToken });
  } catch {
    res.status(500).json({ error: 'Verification error. Please retry.' });
  }
});

// ---------------------------------------------------------------------------
// Locked Django Blueprint Vault (code never exposed until unlocked)
// ---------------------------------------------------------------------------
const vaultRateBuckets = new Map<string, number[]>();
let claimedVaultRecord: { salt: string; hashHex: string } | null = null;

function isVaultPinConfigured(): boolean {
  return Boolean((process.env.DJANGO_CODE_PIN || '').trim()) || claimedVaultRecord !== null;
}

async function verifyVaultPinAsync(submitted: string): Promise<boolean> {
  const envPin = (process.env.DJANGO_CODE_PIN || '').trim();
  if (envPin) {
    const a = crypto.createHash('sha256').update(submitted).digest();
    const b = crypto.createHash('sha256').update(envPin).digest();
    return crypto.timingSafeEqual(a, b);
  }
  if (!claimedVaultRecord) return false;
  const candidate = await scryptHashHexAsync(submitted, claimedVaultRecord.salt);
  return safeEqualHex(candidate, claimedVaultRecord.hashHex);
}

app.get('/api/django-vault/status', (_req, res) => {
  const envConfigured = Boolean((process.env.DJANGO_CODE_PIN || '').trim());
  const configured = isVaultPinConfigured();
  const bp = buildDjangoBlueprint();
  res.json({
    configured,
    envConfigured,
    needsSetup: !configured,
    fileCount: bp.files.length,
    syncedAt: bp.syncedAt,
  });
});

app.post('/api/django-vault/setup', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!recordRateHit(vaultRateBuckets, ip, 5 * 60_000, 8)) {
    res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
    return;
  }
  if (isVaultPinConfigured()) {
    res.status(409).json({ error: 'Vault lock code is already set. Enter it to unlock.' });
    return;
  }
  const { code } = req.body as { code?: unknown };
  const clean = typeof code === 'string' ? code.trim() : '';
  if (clean.length < 4 || clean.length > 64) {
    res.status(400).json({ error: 'Lock code must be between 4 and 64 characters.' });
    return;
  }
  try {
    const salt = crypto.randomBytes(16).toString('hex');
    const hashHex = await scryptHashHexAsync(clean, salt);
    claimedVaultRecord = { salt, hashHex };
    const token = signPayload({ scope: 'django_vault', exp: Date.now() + 6 * 3600_000 });
    res.json({ ok: true, token });
  } catch {
    res.status(500).json({ error: 'Could not save lock code. Please retry.' });
  }
});

app.post('/api/django-vault/verify', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!recordRateHit(vaultRateBuckets, ip, 5 * 60_000, 8)) {
    res.status(429).json({ error: 'Too many unlock attempts. Please wait a few minutes.' });
    return;
  }
  if (!isVaultPinConfigured()) {
    res.status(409).json({ error: 'Vault lock code is not set yet.', needsSetup: true });
    return;
  }
  const { code } = req.body as { code?: unknown };
  const clean = typeof code === 'string' ? code.trim() : '';
  if (!clean) {
    res.status(400).json({ error: 'Enter the unlock code.' });
    return;
  }
  try {
    const ok = await verifyVaultPinAsync(clean);
    if (!ok) {
      res.status(401).json({ error: 'Incorrect lock code.' });
      return;
    }
    const token = signPayload({ scope: 'django_vault', exp: Date.now() + 6 * 3600_000 });
    res.json({ ok: true, token });
  } catch {
    res.status(500).json({ error: 'Verification error. Please retry.' });
  }
});

app.get('/api/django-vault/files', (req, res) => {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unlock the Django vault first to view the source code.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const parsed = verifySignedPayload<{ scope: string; exp: number }>(token);
  if (!parsed || parsed.scope !== 'django_vault' || parsed.exp <= Date.now()) {
    res.status(401).json({ error: 'Vault session expired. Enter your lock code again.' });
    return;
  }
  res.json(buildDjangoBlueprint());
});

// ---------------------------------------------------------------------------
// Firebase Auth ID Token -> Server Session Bridge (verifies with Google Identity Toolkit)
// ---------------------------------------------------------------------------
let cachedFirebaseApiKey: string | null = null;
function getFirebaseWebApiKey(): string {
  if (cachedFirebaseApiKey !== null) return cachedFirebaseApiKey;
  try {
    const cfgPath = path.join(process.cwd(), 'firebase-applet-config.json');
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: unknown };
    cachedFirebaseApiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '';
  } catch {
    cachedFirebaseApiKey = '';
  }
  return cachedFirebaseApiKey;
}

app.post('/api/access/verify-firebase-session', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!recordRateHit(accessRateBuckets, ip, 5 * 60_000, 25)) {
    res.status(429).json({ error: 'Too many sign-in verification attempts. Wait a moment.' });
    return;
  }
  const { idToken } = (req.body || {}) as { idToken?: unknown };
  const tokenStr = typeof idToken === 'string' ? idToken.trim() : '';
  if (!tokenStr || tokenStr.length < 40 || tokenStr.length > 4096) {
    res.status(400).json({ error: 'Missing or invalid authentication token.' });
    return;
  }
  const apiKey = getFirebaseWebApiKey();
  if (!apiKey) {
    res.status(503).json({ error: 'Authentication verification is unavailable on this server.' });
    return;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const verifyResp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: tokenStr }),
        signal: controller.signal,
      },
    );
    clearTimeout(timer);
    if (!verifyResp.ok) {
      res.status(401).json({ error: 'Authentication token could not be verified.' });
      return;
    }
    const data = (await verifyResp.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean; displayName?: string }>;
    };
    const verifiedUser = data.users?.[0];
    if (!verifiedUser?.localId) {
      res.status(401).json({ error: 'No matching account found for this sign-in token.' });
      return;
    }
    const sessionToken = signPayload({
      scope: 'ledger_access',
      uid: verifiedUser.localId,
      exp: Date.now() + 12 * 3600_000,
    });
    res.json({
      ok: true,
      token: sessionToken,
      uid: verifiedUser.localId,
      email: verifiedUser.email || '',
      emailVerified: Boolean(verifiedUser.emailVerified),
    });
  } catch {
    res.status(502).json({ error: 'Could not reach authentication verifier. Try again.' });
  }
});

// ---------------------------------------------------------------------------
// Server-Backed Sensitive Tab Locks (scrypt + timing-safe compare, Bearer in memory)
// ---------------------------------------------------------------------------
const LOCKABLE_TAB_IDS = ['broker', 'journal', 'bot', 'settings', 'proposals'] as const;
type LockableTabId = (typeof LOCKABLE_TAB_IDS)[number];

const tabLockRateBuckets = new Map<string, number[]>();
let claimedTabLockRecord: { salt: string; hashHex: string } | null = null;
let lockedTabSet: LockableTabId[] = ['broker', 'settings'];

function isTabLockCodeConfigured(): boolean {
  return Boolean((process.env.TAB_LOCK_CODE || '').trim()) || claimedTabLockRecord !== null;
}

async function verifyTabLockCodeAsync(submitted: string): Promise<boolean> {
  const envCode = (process.env.TAB_LOCK_CODE || '').trim();
  if (envCode) {
    const a = crypto.createHash('sha256').update(submitted).digest();
    const b = crypto.createHash('sha256').update(envCode).digest();
    return crypto.timingSafeEqual(a, b);
  }
  if (!claimedTabLockRecord) return false;
  const candidate = await scryptHashHexAsync(submitted, claimedTabLockRecord.salt);
  return safeEqualHex(candidate, claimedTabLockRecord.hashHex);
}

function verifyTabUnlockBearer(authHeader: string): boolean {
  if (!authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  const parsed = verifySignedPayload<{ scope: string; exp: number }>(token);
  return Boolean(parsed && parsed.scope === 'tab_unlock' && parsed.exp > Date.now());
}

app.get('/api/tab-locks/status', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const envConfigured = Boolean((process.env.TAB_LOCK_CODE || '').trim());
  const configured = isTabLockCodeConfigured();
  res.json({
    configured,
    envConfigured,
    needsSetup: !configured,
    lockedTabs: lockedTabSet,
    availableTabs: LOCKABLE_TAB_IDS,
  });
});

app.post('/api/tab-locks/setup', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!recordRateHit(tabLockRateBuckets, ip, 5 * 60_000, 8)) {
    res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
    return;
  }
  if (isTabLockCodeConfigured()) {
    const envConfigured = Boolean((process.env.TAB_LOCK_CODE || '').trim());
    res.status(409).json({
      error: 'Tab lock code is already set. Enter your existing code to unlock.',
      needsSetup: false,
      envConfigured,
    });
    return;
  }
  const { code } = (req.body || {}) as { code?: unknown };
  const clean = typeof code === 'string' ? code.trim() : '';
  if (clean.length < 4 || clean.length > 64) {
    res.status(400).json({ error: 'Lock code must be between 4 and 64 characters.' });
    return;
  }
  try {
    const salt = crypto.randomBytes(16).toString('hex');
    const hashHex = await scryptHashHexAsync(clean, salt);
    claimedTabLockRecord = { salt, hashHex };
    const token = signPayload({ scope: 'tab_unlock', exp: Date.now() + 4 * 3600_000 });
    res.json({ ok: true, token, lockedTabs: lockedTabSet });
  } catch {
    res.status(500).json({ error: 'Could not store lock code. Please retry.' });
  }
});

app.post('/api/tab-locks/verify', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!recordRateHit(tabLockRateBuckets, ip, 5 * 60_000, 8)) {
    res.status(429).json({ error: 'Too many unlock attempts. Please wait a few minutes.' });
    return;
  }
  if (!isTabLockCodeConfigured()) {
    res.status(409).json({ error: 'Tab lock code is not set yet.', needsSetup: true });
    return;
  }
  const { code } = (req.body || {}) as { code?: unknown };
  const clean = typeof code === 'string' ? code.trim() : '';
  if (!clean) {
    res.status(400).json({ error: 'Enter your tab lock code.' });
    return;
  }
  try {
    const ok = await verifyTabLockCodeAsync(clean);
    if (!ok) {
      res.status(401).json({ error: 'Incorrect tab lock code.' });
      return;
    }
    const token = signPayload({ scope: 'tab_unlock', exp: Date.now() + 4 * 3600_000 });
    res.json({ ok: true, token, lockedTabs: lockedTabSet });
  } catch {
    res.status(500).json({ error: 'Verification error. Please retry.' });
  }
});

app.post('/api/tab-locks/config', (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!recordRateHit(tabLockRateBuckets, ip, 5 * 60_000, 20)) {
    res.status(429).json({ error: 'Too many configuration requests. Wait a moment.' });
    return;
  }
  if (!verifyTabUnlockBearer(req.headers.authorization || '')) {
    res.status(401).json({ error: 'Unlock sensitive tabs first to update lock settings.' });
    return;
  }
  const { lockedTabs } = (req.body || {}) as { lockedTabs?: unknown };
  if (!Array.isArray(lockedTabs)) {
    res.status(400).json({ error: 'lockedTabs must be an array.' });
    return;
  }
  const validSet = new Set<string>(LOCKABLE_TAB_IDS);
  const next = Array.from(
    new Set(
      lockedTabs
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim().toLowerCase())
        .filter((item) => validSet.has(item)),
    ),
  ) as LockableTabId[];
  lockedTabSet = next;
  res.json({ ok: true, lockedTabs: lockedTabSet });
});

app.get('/api/library/snapshot', (_req, res) => {
  const lib = buildKnowledgeLibrary();
  res.json({
    editionLabel: lib.editionLabel,
    syncedAtIso: lib.syncedAtIso,
    liveCounts: lib.liveCounts,
  });
});

// ---------------------------------------------------------------------------
// Coded Share Links & Local QR Generation (PIN-protected, revocable)
// ---------------------------------------------------------------------------
const INVITE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_ACTIVE_INVITES = 500;
interface InviteRecord {
  code: string;
  expiresAtMs: number;
  maxUses: number;
  usedCount: number;
}
const shareRateBuckets = new Map<string, number[]>();
const activeInvites = new Map<string, InviteRecord>();
let claimedShareRecord: { salt: string; hashHex: string } | null = null;

function isSharePinConfigured(): boolean {
  return Boolean((process.env.SHARE_LINK_PIN || '').trim()) || claimedShareRecord !== null;
}

async function verifySharePinAsync(submitted: string): Promise<boolean> {
  const envPin = (process.env.SHARE_LINK_PIN || '').trim();
  if (envPin) {
    const a = crypto.createHash('sha256').update(submitted).digest();
    const b = crypto.createHash('sha256').update(envPin).digest();
    return crypto.timingSafeEqual(a, b);
  }
  if (!claimedShareRecord) return false;
  const candidate = await scryptHashHexAsync(submitted, claimedShareRecord.salt);
  return safeEqualHex(candidate, claimedShareRecord.hashHex);
}

function verifyShareBearer(authHeader: string): boolean {
  if (!authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  const parsed = verifySignedPayload<{ scope: string; exp: number }>(token);
  return Boolean(parsed && parsed.scope === 'share_vault' && parsed.exp > Date.now());
}

function countLiveInvites(): number {
  const now = Date.now();
  let count = 0;
  for (const [k, rec] of activeInvites.entries()) {
    if (rec.expiresAtMs <= now || (rec.maxUses > 0 && rec.usedCount >= rec.maxUses)) {
      activeInvites.delete(k);
    } else {
      count += 1;
    }
  }
  return count;
}

function makeInviteCode(): string {
  const seg = (len: number) => {
    let out = '';
    for (let i = 0; i < len; i++) {
      out += INVITE_CHARS[crypto.randomInt(0, INVITE_CHARS.length)];
    }
    return out;
  };
  return `AT-${seg(4)}-${seg(4)}`;
}

app.get('/api/share/status', (_req, res) => {
  const envConfigured = Boolean((process.env.SHARE_LINK_PIN || '').trim());
  const configured = isSharePinConfigured();
  res.json({
    configured,
    envConfigured,
    needsSetup: !configured,
    activeInvites: countLiveInvites(),
  });
});

app.post('/api/share/setup', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!recordRateHit(shareRateBuckets, ip, 5 * 60_000, 8)) {
    res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
    return;
  }
  if (isSharePinConfigured()) {
    res.status(409).json({ error: 'Share lock code is already set. Enter it to unlock.' });
    return;
  }
  const { code } = req.body as { code?: unknown };
  const clean = typeof code === 'string' ? code.trim() : '';
  if (clean.length < 4 || clean.length > 64) {
    res.status(400).json({ error: 'Share lock code must be between 4 and 64 characters.' });
    return;
  }
  try {
    const salt = crypto.randomBytes(16).toString('hex');
    const hashHex = await scryptHashHexAsync(clean, salt);
    claimedShareRecord = { salt, hashHex };
    const token = signPayload({ scope: 'share_vault', exp: Date.now() + 6 * 3600_000 });
    res.json({ ok: true, token });
  } catch {
    res.status(500).json({ error: 'Could not save share lock code. Please retry.' });
  }
});

app.post('/api/share/unlock', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!recordRateHit(shareRateBuckets, ip, 5 * 60_000, 8)) {
    res.status(429).json({ error: 'Too many unlock attempts. Please wait a few minutes.' });
    return;
  }
  if (!isSharePinConfigured()) {
    res.status(409).json({ error: 'Share lock code is not set yet.', needsSetup: true });
    return;
  }
  const { code } = req.body as { code?: unknown };
  const clean = typeof code === 'string' ? code.trim() : '';
  if (!clean) {
    res.status(400).json({ error: 'Enter the share lock code.' });
    return;
  }
  try {
    const ok = await verifySharePinAsync(clean);
    if (!ok) {
      res.status(401).json({ error: 'Incorrect share lock code.' });
      return;
    }
    const token = signPayload({ scope: 'share_vault', exp: Date.now() + 6 * 3600_000 });
    res.json({ ok: true, token });
  } catch {
    res.status(500).json({ error: 'Verification error. Please retry.' });
  }
});

app.post('/api/share/create-invite', async (req, res) => {
  if (!verifyShareBearer(req.headers.authorization || '')) {
    res.status(401).json({ error: 'Unlock share controls first to create an invite link.' });
    return;
  }
  const { expiresHours, maxUses, origin } = req.body as {
    expiresHours?: unknown;
    maxUses?: unknown;
    origin?: unknown;
  };
  const allowedHours = [24, 168, 720];
  const hrs = typeof expiresHours === 'number' && allowedHours.includes(expiresHours) ? expiresHours : 168;
  const allowedUses = [0, 1, 5, 25, 100];
  const uses = typeof maxUses === 'number' && allowedUses.includes(maxUses) ? maxUses : 5;

  let safeOrigin = `${req.protocol}://${req.get('host') || 'localhost:3000'}`;
  if (typeof origin === 'string' && origin.trim()) {
    try {
      const parsed = new URL(origin.trim());
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        safeOrigin = parsed.origin;
      }
    } catch {
      // keep safe request origin fallback
    }
  }

  // Prune and cap active invites map to keep memory bounded
  countLiveInvites();
  if (activeInvites.size >= MAX_ACTIVE_INVITES) {
    const oldestKey = activeInvites.keys().next().value;
    if (oldestKey !== undefined) activeInvites.delete(oldestKey);
  }

  let code = makeInviteCode();
  while (activeInvites.has(code)) {
    code = makeInviteCode();
  }
  const expiresAtMs = Date.now() + hrs * 3600_000;
  activeInvites.set(code, { code, expiresAtMs, maxUses: uses, usedCount: 0 });

  const shareUrl = `${safeOrigin}/?invite=${encodeURIComponent(code)}`;
  try {
    const qrSvg = await QRCode.toString(shareUrl, {
      type: 'svg',
      margin: 1,
      width: 220,
      color: { dark: '#071410', light: '#FFFFFF' },
    });
    res.json({
      code,
      shareUrl,
      qrSvg,
      expiresAt: new Date(expiresAtMs).toISOString(),
      maxUses: uses,
      usedCount: 0,
    });
  } catch {
    res.status(500).json({ error: 'Could not generate QR code for invite link.' });
  }
});

app.post('/api/share/revoke-all', (req, res) => {
  if (!verifyShareBearer(req.headers.authorization || '')) {
    res.status(401).json({ error: 'Unlock share controls first.' });
    return;
  }
  activeInvites.clear();
  res.json({ ok: true });
});

app.post('/api/access/verify-invite', (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkAccessRateLimit(ip)) {
    res.status(429).json({ error: 'Too many unlock attempts. Please wait a few minutes.' });
    return;
  }
  const { inviteCode, captchaToken, captchaAnswer } = req.body as {
    inviteCode?: unknown;
    captchaToken?: unknown;
    captchaAnswer?: unknown;
  };
  const cleanCode = typeof inviteCode === 'string' ? inviteCode.trim().toUpperCase() : '';
  const cTok = typeof captchaToken === 'string' ? captchaToken : '';
  const cAns = typeof captchaAnswer === 'string' ? captchaAnswer : '';

  if (!cleanCode) {
    res.status(400).json({ error: 'Enter your invite code.' });
    return;
  }
  const cap = checkCaptchaToken(cTok, cAns);
  if (!cap.ok) {
    res.status(400).json({ error: cap.error });
    return;
  }

  const record = activeInvites.get(cleanCode);
  if (!record || record.expiresAtMs <= Date.now()) {
    if (record) activeInvites.delete(cleanCode);
    res.status(401).json({ error: 'This invite code is invalid, expired, or revoked.' });
    return;
  }
  if (record.maxUses > 0 && record.usedCount >= record.maxUses) {
    activeInvites.delete(cleanCode);
    res.status(401).json({ error: 'This invite code has reached its maximum number of uses.' });
    return;
  }

  record.usedCount += 1;
  if (record.maxUses > 0 && record.usedCount >= record.maxUses) {
    activeInvites.delete(cleanCode);
  }
  const sessionToken = signPayload({ scope: 'ledger_access', exp: Date.now() + 12 * 3600_000 });
  res.json({ ok: true, token: sessionToken });
});

async function start() {
  if (process.env.NODE_ENV !== 'production') {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    // Vite 8 injects a middleware-mode HMR WebSocket attempt into /@vite/client
    // even when hmr/ws are false. Skip only that connect call so CSS updates work
    // with zero closed-WebSocket console errors.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const patched = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled in preview */',
          )
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            'else return;',
          );
        res.type('application/javascript').send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          setHeaders: (res, filePath) => {
            if (filePath.endsWith('index.html') || filePath.endsWith('sw.js') || filePath.endsWith('manifest.webmanifest')) {
              res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            }
          },
        }),
      );
      app.get('*', (_req, res) => {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`Aitken Trade server listening on http://localhost:${PORT}`);
    // Delay pre-warming slightly so health checks pass immediately on cold boot
    const warmTimer = setTimeout(() => {
      void fetchAndCacheMarketData().catch(() => {
        // will retry on first demand
      });
      void fetchAndCacheNewsCalendar().catch(() => {
        // will retry on first demand
      });
    }, 1500);
    warmTimer.unref();
  });
  server.on('error', (err) => {
    console.error('Server listen error:', err);
    process.exit(1);
  });
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
