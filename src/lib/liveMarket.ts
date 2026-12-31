import type { AccountCurrency, EconomicEvent, ForexPair } from '../types/trading';
import type { MultiPairDataset } from './quantEngine';

export type ScalpInterval = '1m' | '5m' | '15m' | '1h' | '4h' | '1d' | '1wk' | '1mo';

export interface OhlcBar {
  o: number;
  h: number;
  l: number;
  c: number;
}

export interface ScalpBar extends OhlcBar {
  ts: number;
  label: string;
}

export interface LiveScalpPayload {
  pair: ForexPair;
  interval: ScalpInterval;
  isLive: boolean;
  marketClosed: boolean;
  lastBarAgeMinutes: number;
  latestPrice: number;
  barCount: number;
  bars: ScalpBar[];
  updatedAt: string;
  source: string;
}

export interface LiveMarketPayload {
  isLive: boolean;
  ratesLive: boolean;
  livePairsCount: number;
  barsPerPair: number;
  updatedAt: string;
  ratesUpdatedAt: string;
  source: string;
  rates: Partial<Record<AccountCurrency, number>>;
  prices: Partial<Record<ForexPair, number[]>>;
  ohlc?: Partial<Record<ForexPair, OhlcBar[]>>;
  returns: Partial<Record<ForexPair, number[]>>;
  latestPrices: Partial<Record<ForexPair, number>>;
  labels: string[];
}

export interface LiveNewsPayload {
  isLive: boolean;
  rateLimited?: boolean;
  retryAfterSeconds?: number;
  updatedAt: string;
  source: string;
  events: EconomicEvent[];
}

export async function fetchLiveMarketData(): Promise<LiveMarketPayload> {
  const resp = await fetch('/api/market-data');
  if (!resp.ok) {
    throw new Error(`Market feed returned ${resp.status}`);
  }
  return (await resp.json()) as LiveMarketPayload;
}

export async function fetchLiveScalpData(
  pair: ForexPair,
  interval: ScalpInterval,
): Promise<LiveScalpPayload> {
  const resp = await fetch(
    `/api/market-scalp?pair=${encodeURIComponent(pair)}&interval=${encodeURIComponent(interval)}`,
    { cache: 'no-store' },
  );
  if (!resp.ok) {
    const errBody = (await resp.json().catch(() => null)) as { error?: string } | null;
    throw new Error(errBody?.error || `Scalp feed returned ${resp.status}`);
  }
  return (await resp.json()) as LiveScalpPayload;
}

export interface LiveQuotePayload {
  pair: ForexPair;
  price: number;
  bid?: number;
  ask?: number;
  spreadPips?: number;
  ts: number;
  ageMinutes: number;
  marketClosed: boolean;
  source?: string;
  updatedAt: string;
}

export async function fetchLiveQuote(pair: ForexPair): Promise<LiveQuotePayload> {
  const resp = await fetch(`/api/live-quote?pair=${encodeURIComponent(pair)}`, {
    cache: 'no-store',
  });
  if (!resp.ok) {
    throw new Error(`Quote feed returned ${resp.status}`);
  }
  return (await resp.json()) as LiveQuotePayload;
}

export async function fetchLiveNewsCalendar(): Promise<LiveNewsPayload> {
  const resp = await fetch('/api/news-calendar');
  if (!resp.ok) {
    throw new Error(`News calendar returned ${resp.status}`);
  }
  return (await resp.json()) as LiveNewsPayload;
}

export function buildCompleteLiveDataset(
  live: LiveMarketPayload | null,
  requiredPairs: ForexPair[],
): MultiPairDataset | null {
  if (!live || !live.isLive || live.barsPerPair < 40) return null;
  for (const p of requiredPairs) {
    if (!live.prices[p]?.length || !live.returns[p]?.length) return null;
  }
  return {
    prices: live.prices as Record<ForexPair, number[]>,
    ohlc: live.ohlc,
    returns: live.returns as Record<ForexPair, number[]>,
    labels: live.labels,
  };
}
