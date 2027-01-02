import type { AccountCurrency } from '../types/trading';
import { USD_EXCHANGE_RATES } from './forexMath';
import { getInstrumentSpec } from './marketCatalog';

export type Mt5OrderSide = 'BUY' | 'SELL';
export type Mt5PendingType = 'BUY_LIMIT' | 'SELL_LIMIT' | 'BUY_STOP' | 'SELL_STOP';
export type Mt5ChartStyle = 'candles' | 'bars' | 'line';
export type Mt5CloseReason = 'MANUAL' | 'SL' | 'TP';

export interface Mt5Position {
  ticket: number;
  pair: string;
  side: Mt5OrderSide;
  lots: number;
  openPrice: number;
  openTime: string;
  sl: number | null;
  tp: number | null;
  comment?: string;
}

export interface Mt5PendingOrder {
  ticket: number;
  pair: string;
  type: Mt5PendingType;
  lots: number;
  triggerPrice: number;
  sl: number | null;
  tp: number | null;
  createdAt: string;
}

export interface Mt5ClosedTrade {
  ticket: number;
  pair: string;
  side: Mt5OrderSide;
  lots: number;
  openPrice: number;
  closePrice: number;
  openTime: string;
  closeTime: string;
  sl: number | null;
  tp: number | null;
  pips: number;
  profitUsd: number;
  reason: Mt5CloseReason;
}

export interface Mt5AccountState {
  balanceUsd: number;
  initialBalanceUsd: number;
  leverage: number;
  nextTicket: number;
  positions: Mt5Position[];
  pendingOrders: Mt5PendingOrder[];
  history: Mt5ClosedTrade[];
}

export const MT5_PRACTICE_STORAGE_KEY = 'aitken_mt5_practice_v1';
export const MT5_DEFAULT_BALANCE = 10000;
export const MT5_DEFAULT_LEVERAGE = 400;

export function createInitialMt5Account(balanceUsd = MT5_DEFAULT_BALANCE): Mt5AccountState {
  const safe = Number.isFinite(balanceUsd) && balanceUsd >= 100 ? balanceUsd : MT5_DEFAULT_BALANCE;
  return {
    balanceUsd: safe,
    initialBalanceUsd: safe,
    leverage: MT5_DEFAULT_LEVERAGE,
    nextTicket: 500101,
    positions: [],
    pendingOrders: [],
    history: [],
  };
}

export function loadMt5Account(): Mt5AccountState {
  try {
    const raw = localStorage.getItem(MT5_PRACTICE_STORAGE_KEY);
    if (!raw) return createInitialMt5Account();
    const parsed = JSON.parse(raw) as Partial<Mt5AccountState>;
    if (typeof parsed.balanceUsd !== 'number' || !Number.isFinite(parsed.balanceUsd)) {
      return createInitialMt5Account();
    }
    return {
      balanceUsd: parsed.balanceUsd,
      initialBalanceUsd:
        typeof parsed.initialBalanceUsd === 'number' && parsed.initialBalanceUsd > 0
          ? parsed.initialBalanceUsd
          : MT5_DEFAULT_BALANCE,
      leverage:
        typeof parsed.leverage === 'number' && parsed.leverage > 0
          ? parsed.leverage
          : MT5_DEFAULT_LEVERAGE,
      nextTicket:
        typeof parsed.nextTicket === 'number' && parsed.nextTicket >= 1000
          ? Math.floor(parsed.nextTicket)
          : 500101,
      positions: Array.isArray(parsed.positions) ? parsed.positions : [],
      pendingOrders: Array.isArray(parsed.pendingOrders) ? parsed.pendingOrders : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
    };
  } catch {
    return createInitialMt5Account();
  }
}

export function saveMt5Account(state: Mt5AccountState): void {
  try {
    localStorage.setItem(MT5_PRACTICE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota failures
  }
}

export interface PairQuotes {
  mid: number;
  bid: number;
  ask: number;
  spreadPips: number;
}

export function getPairQuotes(pair: string, midPrice: number): PairQuotes {
  const spec = getInstrumentSpec(pair);
  if (!Number.isFinite(midPrice) || midPrice <= 0) {
    // Strictly never invent a fake/reference price when live market data is unavailable
    return {
      mid: 0,
      bid: 0,
      ask: 0,
      spreadPips: spec.typicalSpreadPips,
    };
  }
  const spreadPrice = spec.typicalSpreadPips * spec.pipSize;
  const half = spreadPrice / 2;
  return {
    mid: midPrice,
    bid: Number((midPrice - half).toFixed(spec.decimals)),
    ask: Number((midPrice + half).toFixed(spec.decimals)),
    spreadPips: spec.typicalSpreadPips,
  };
}

export function calcPipValuePerLotUsd(pair: string, currentPrice?: number): number {
  const spec = getInstrumentSpec(pair);
  const pipValueInQuote = spec.pipSize * spec.contractSize;
  if (spec.quote === 'USD') return pipValueInQuote;
  if (spec.base === 'USD' && currentPrice && currentPrice > 0) {
    return pipValueInQuote / currentPrice;
  }
  const quoteRate = USD_EXCHANGE_RATES[spec.quote as AccountCurrency] ?? 1;
  return quoteRate > 0 ? pipValueInQuote / quoteRate : pipValueInQuote;
}

export function calcPipsDelta(
  pair: string,
  side: Mt5OrderSide,
  openPrice: number,
  exitPrice: number,
): number {
  const spec = getInstrumentSpec(pair);
  const diff = side === 'BUY' ? exitPrice - openPrice : openPrice - exitPrice;
  return diff / spec.pipSize;
}

export function calcPositionPnlUsd(
  pos: Pick<Mt5Position, 'pair' | 'side' | 'lots' | 'openPrice'>,
  quotes: PairQuotes,
): { exitPrice: number; pips: number; profitUsd: number } {
  const exitPrice = pos.side === 'BUY' ? quotes.bid : quotes.ask;
  if (!Number.isFinite(exitPrice) || exitPrice <= 0) {
    return { exitPrice: 0, pips: 0, profitUsd: 0 };
  }
  const pips = calcPipsDelta(pos.pair, pos.side, pos.openPrice, exitPrice);
  const pipValUsd = calcPipValuePerLotUsd(pos.pair, quotes.mid);
  const profitUsd = pips * pipValUsd * pos.lots;
  return { exitPrice, pips, profitUsd };
}

export function calcMarginRequiredUsd(
  pair: string,
  lots: number,
  price: number,
  leverage = MT5_DEFAULT_LEVERAGE,
): number {
  const spec = getInstrumentSpec(pair);
  const safeLots = Math.max(0.01, lots);
  const safePrice = Number.isFinite(price) && price > 0 ? price : 0;
  const safeLev = Math.max(1, leverage);
  if (safePrice <= 0) return 0;
  let notionalUsd = 0;
  if (spec.category === 'crypto' || spec.category === 'commodities' || spec.category === 'indices') {
    notionalUsd = safeLots * spec.contractSize * safePrice;
  } else if (spec.base === 'USD') {
    notionalUsd = safeLots * spec.contractSize;
  } else if (spec.quote === 'USD') {
    notionalUsd = safeLots * spec.contractSize * safePrice;
  } else {
    const baseRate = USD_EXCHANGE_RATES[spec.base as AccountCurrency] ?? 1;
    notionalUsd = (safeLots * spec.contractSize) / baseRate;
  }
  return notionalUsd / safeLev;
}

export function pendingSide(type: Mt5PendingType): Mt5OrderSide {
  return type === 'BUY_LIMIT' || type === 'BUY_STOP' ? 'BUY' : 'SELL';
}

export function pendingLabel(type: Mt5PendingType): string {
  switch (type) {
    case 'BUY_LIMIT':
      return 'Buy Limit';
    case 'SELL_LIMIT':
      return 'Sell Limit';
    case 'BUY_STOP':
      return 'Buy Stop';
    case 'SELL_STOP':
      return 'Sell Stop';
  }
}

export function shouldTriggerPending(order: Mt5PendingOrder, quotes: PairQuotes): boolean {
  switch (order.type) {
    case 'BUY_LIMIT':
      return quotes.ask <= order.triggerPrice;
    case 'BUY_STOP':
      return quotes.ask >= order.triggerPrice;
    case 'SELL_LIMIT':
      return quotes.bid >= order.triggerPrice;
    case 'SELL_STOP':
      return quotes.bid <= order.triggerPrice;
  }
}

export function checkSlTpHit(pos: Mt5Position, quotes: PairQuotes): Mt5CloseReason | null {
  if (pos.side === 'BUY') {
    if (pos.sl !== null && quotes.bid <= pos.sl) return 'SL';
    if (pos.tp !== null && quotes.bid >= pos.tp) return 'TP';
  } else {
    if (pos.sl !== null && quotes.ask >= pos.sl) return 'SL';
    if (pos.tp !== null && quotes.ask <= pos.tp) return 'TP';
  }
  return null;
}

// Indicator calculators for the MT5 canvas chart
export function calcEmaSeries(closes: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length < period || period < 1) return out;
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) sum += closes[i];
  let ema = sum / period;
  out[period - 1] = ema;
  for (let i = period; i < closes.length; i++) {
    ema = closes[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

export function calcBollingerSeries(
  closes: number[],
  period = 20,
  mult = 2,
): { upper: Array<number | null>; mid: Array<number | null>; lower: Array<number | null> } {
  const upper: Array<number | null> = new Array(closes.length).fill(null);
  const mid: Array<number | null> = new Array(closes.length).fill(null);
  const lower: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length < period) return { upper, mid, lower };
  for (let i = period - 1; i < closes.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += closes[j];
    const mean = sum / period;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = closes[j] - mean;
      sq += d * d;
    }
    const sd = Math.sqrt(sq / period);
    mid[i] = mean;
    upper[i] = mean + mult * sd;
    lower[i] = mean - mult * sd;
  }
  return { upper, mid, lower };
}

export function calcRsiSeries(closes: number[], period = 14): Array<number | null> {
  const out: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length <= period) return out;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += -diff;
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export function calcMacdSeries(
  closes: number[],
  fast = 12,
  slow = 26,
  signal = 9,
): { macd: Array<number | null>; signal: Array<number | null>; hist: Array<number | null> } {
  const emaFast = calcEmaSeries(closes, fast);
  const emaSlow = calcEmaSeries(closes, slow);
  const macd: Array<number | null> = new Array(closes.length).fill(null);
  const validValues: number[] = [];
  const validIndices: number[] = [];
  for (let i = 0; i < closes.length; i++) {
    if (emaFast[i] !== null && emaSlow[i] !== null) {
      const m = (emaFast[i] as number) - (emaSlow[i] as number);
      macd[i] = m;
      validValues.push(m);
      validIndices.push(i);
    }
  }
  const sigRaw = calcEmaSeries(validValues, signal);
  const sigOut: Array<number | null> = new Array(closes.length).fill(null);
  const hist: Array<number | null> = new Array(closes.length).fill(null);
  for (let k = 0; k < validIndices.length; k++) {
    const idx = validIndices[k];
    const s = sigRaw[k];
    if (s !== null && macd[idx] !== null) {
      sigOut[idx] = s;
      hist[idx] = (macd[idx] as number) - s;
    }
  }
  return { macd, signal: sigOut, hist };
}
