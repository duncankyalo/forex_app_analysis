import type { ForexPair } from '../types/trading';
import { PAIR_SPECS } from './forexMath';
import type { ScalpBar, ScalpInterval } from './liveMarket';

export interface ScalpRuleCheck {
  id: 'ema' | 'rsi' | 'roc' | 'spread';
  label: string;
  vote: 'BUY' | 'SELL' | 'WAIT';
  detail: string;
}

export interface ScalpBacktestStats {
  lookbackBars: number;
  horizonBars: number;
  totalSignals: number;
  wins: number;
  waitBars: number;
  hitRatePct: number;
}

export interface ScalpSignalResult {
  pair: ForexPair;
  interval: ScalpInterval;
  action: 'BUY' | 'SELL' | 'WAIT';
  confidenceLabel: 'HIGH' | 'MODERATE' | 'LOW';
  alignedVotes: number;
  buyVotes: number;
  sellVotes: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  slPips: number;
  tpPips: number;
  atrPips: number;
  typicalSpreadPips: number;
  spreadToTargetPct: number;
  emaFast: number;
  emaSlow: number;
  rsi7: number;
  roc3Pips: number;
  rangeRatio: number;
  headline: string;
  reason: string;
  rules: ScalpRuleCheck[];
  backtest: ScalpBacktestStats;
}

// Typical retail ECN/Razor spread estimates (pips) used to guard against chasing micro targets
const TYPICAL_SPREAD_PIPS: Record<ForexPair, number> = {
  'EUR/USD': 0.4,
  'GBP/USD': 0.7,
  'USD/JPY': 0.6,
  'USD/CHF': 0.8,
  'AUD/USD': 0.6,
  'USD/CAD': 0.8,
  'EUR/JPY': 0.9,
  'GBP/JPY': 1.4,
  'XAU/USD': 2.2,
};

function computeEmaSeries(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

function computeRsiSeries(closes: number[], period = 7): number[] {
  const out = new Array<number>(closes.length).fill(50);
  if (closes.length <= period) return out;
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) avgGain += diff;
    else avgLoss -= diff;
  }
  avgGain /= period;
  avgLoss /= period;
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

function computeAtrAt(bars: ScalpBar[], endIdx: number, period = 10): number {
  const start = Math.max(1, endIdx - period + 1);
  let sum = 0;
  let count = 0;
  for (let i = start; i <= endIdx; i++) {
    const cur = bars[i];
    const prevC = bars[i - 1].c;
    const tr = Math.max(cur.h - cur.l, Math.abs(cur.h - prevC), Math.abs(cur.l - prevC));
    sum += tr;
    count++;
  }
  return count > 0 ? sum / count : 0;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function evaluateVoteAtIndex(
  bars: ScalpBar[],
  closes: number[],
  emaFast: number[],
  emaSlow: number[],
  rsi: number[],
  idx: number,
  pipSize: number,
  typicalSpreadPips: number,
  interval: ScalpInterval,
): {
  action: 'BUY' | 'SELL' | 'WAIT';
  buyVotes: number;
  sellVotes: number;
  emaGapPips: number;
  rsiVal: number;
  roc3Pips: number;
  rangeRatio: number;
  atrPips: number;
  slPips: number;
  tpPips: number;
  spreadToTargetPct: number;
  spreadBlocked: boolean;
  rules: ScalpRuleCheck[];
} {
  const emaGapPips = (emaFast[idx] - emaSlow[idx]) / pipSize;
  const emaMinGap = interval === '1m' ? 0.15 : interval === '5m' ? 0.35 : 0.6;
  const emaVote: 'BUY' | 'SELL' | 'WAIT' =
    emaGapPips > emaMinGap ? 'BUY' : emaGapPips < -emaMinGap ? 'SELL' : 'WAIT';

  const rsiVal = rsi[idx];
  let rsiVote: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  if (rsiVal >= 52 && rsiVal <= 70) rsiVote = 'BUY';
  else if (rsiVal <= 48 && rsiVal >= 30) rsiVote = 'SELL';

  const prev3Idx = Math.max(0, idx - 3);
  const roc3Pips = (closes[idx] - closes[prev3Idx]) / pipSize;
  const rocMin = interval === '1m' ? 0.3 : interval === '5m' ? 0.8 : 1.5;
  const rocVote: 'BUY' | 'SELL' | 'WAIT' =
    roc3Pips > rocMin ? 'BUY' : roc3Pips < -rocMin ? 'SELL' : 'WAIT';

  const atrRaw = computeAtrAt(bars, idx, 10);
  const atrPips = Math.max(0.2, atrRaw / pipSize);
  const minSl = interval === '1m' ? 2.5 : interval === '5m' ? 5 : 9;
  const slPips = Number(Math.max(minSl, atrPips * 1.35).toFixed(1));
  const tpPips = Number((slPips * 1.6).toFixed(1));
  const spreadToTargetPct = Math.round((typicalSpreadPips / Math.max(0.5, tpPips)) * 100);

  const recentRanges: number[] = [];
  for (let i = Math.max(0, idx - 19); i < idx; i++) {
    recentRanges.push(Math.max(0, bars[i].h - bars[i].l));
  }
  const medRange = median(recentRanges);
  const curRange = Math.max(0, bars[idx].h - bars[idx].l);
  const rangeRatio = medRange > 0 ? curRange / medRange : 1;

  const spreadTooHigh = spreadToTargetPct >= 35;
  const deadMarket = rangeRatio < 0.45 && atrPips < typicalSpreadPips * 1.6;
  const spreadBlocked = spreadTooHigh || deadMarket;

  let spreadVote: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  if (!spreadBlocked) {
    if (emaVote === 'BUY') spreadVote = 'BUY';
    else if (emaVote === 'SELL') spreadVote = 'SELL';
  }

  const rules: ScalpRuleCheck[] = [
    {
      id: 'ema',
      label: 'EMA 5 / 13',
      vote: emaVote,
      detail: `${emaGapPips >= 0 ? '+' : ''}${emaGapPips.toFixed(1)}p spread`,
    },
    {
      id: 'rsi',
      label: 'RSI(7)',
      vote: rsiVote,
      detail:
        rsiVal > 72
          ? `${rsiVal.toFixed(0)} overbought`
          : rsiVal < 28
            ? `${rsiVal.toFixed(0)} oversold`
            : `${rsiVal.toFixed(0)} momentum`,
    },
    {
      id: 'roc',
      label: '3-Bar Velocity',
      vote: rocVote,
      detail: `${roc3Pips >= 0 ? '+' : ''}${roc3Pips.toFixed(1)}p / 3 bars`,
    },
    {
      id: 'spread',
      label: 'Spread & Chop',
      vote: spreadVote,
      detail: spreadTooHigh
        ? `Spread ${spreadToTargetPct}% of TP`
        : deadMarket
          ? 'Flat / low range'
          : `OK (${spreadToTargetPct}% of TP)`,
    },
  ];

  const buyVotes = rules.filter((r) => r.vote === 'BUY').length;
  const sellVotes = rules.filter((r) => r.vote === 'SELL').length;

  let action: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  if (!spreadBlocked) {
    // Require strict momentum alignment without RSI exhaustion
    if (buyVotes >= 3 && sellVotes === 0 && rsiVal <= 74) action = 'BUY';
    else if (sellVotes >= 3 && buyVotes === 0 && rsiVal >= 26) action = 'SELL';
  }

  return {
    action,
    buyVotes,
    sellVotes,
    emaGapPips,
    rsiVal,
    roc3Pips,
    rangeRatio,
    atrPips,
    slPips,
    tpPips,
    spreadToTargetPct,
    spreadBlocked,
    rules,
  };
}

export function computeScalpSignal(
  pair: ForexPair,
  interval: ScalpInterval,
  bars: ScalpBar[],
  marketClosed = false,
): ScalpSignalResult | null {
  if (bars.length < 25) return null;
  const spec = PAIR_SPECS[pair];
  const typicalSpreadPips = TYPICAL_SPREAD_PIPS[pair] ?? 0.8;
  const closes = bars.map((b) => b.c);
  const emaFast = computeEmaSeries(closes, 5);
  const emaSlow = computeEmaSeries(closes, 13);
  const rsi = computeRsiSeries(closes, 7);

  const lastIdx = bars.length - 1;
  const entryPrice = closes[lastIdx];
  const current = evaluateVoteAtIndex(
    bars,
    closes,
    emaFast,
    emaSlow,
    rsi,
    lastIdx,
    spec.pipSize,
    typicalSpreadPips,
    interval,
  );

  // Rolling honest backtest across recent fetched bars (look ahead 3 bars)
  const horizonBars = 3;
  const lookbackStart = Math.max(15, lastIdx - 45);
  const lookbackEnd = lastIdx - horizonBars;
  let totalSignals = 0;
  let wins = 0;
  let waitBars = 0;
  for (let i = lookbackStart; i <= lookbackEnd; i++) {
    const snap = evaluateVoteAtIndex(
      bars,
      closes,
      emaFast,
      emaSlow,
      rsi,
      i,
      spec.pipSize,
      typicalSpreadPips,
      interval,
    );
    if (snap.action === 'WAIT') {
      waitBars++;
      continue;
    }
    totalSignals++;
    const move = closes[i + horizonBars] - closes[i];
    if ((snap.action === 'BUY' && move > 0) || (snap.action === 'SELL' && move < 0)) {
      wins++;
    }
  }
  const hitRatePct = totalSignals > 0 ? Math.round((wins / totalSignals) * 100) : 0;

  let action = current.action;
  if (marketClosed) action = 'WAIT';

  const slDist = current.slPips * spec.pipSize;
  const tpDist = current.tpPips * spec.pipSize;
  const stopLoss = Number(
    (action === 'SELL' ? entryPrice + slDist : entryPrice - slDist).toFixed(spec.decimals),
  );
  const takeProfit = Number(
    (action === 'SELL' ? entryPrice - tpDist : entryPrice + tpDist).toFixed(spec.decimals),
  );

  const alignedVotes = Math.max(current.buyVotes, current.sellVotes);
  const confidenceLabel: ScalpSignalResult['confidenceLabel'] =
    action === 'WAIT' ? 'LOW' : alignedVotes === 4 && hitRatePct >= 55 ? 'HIGH' : 'MODERATE';

  let headline = `${interval.toUpperCase()} WAIT on ${pair}`;
  let reason =
    'Fast momentum rules disagree or volatility is too low to beat the broker spread. Staying flat avoids choppy losses.';

  if (marketClosed) {
    headline = `MARKET CLOSED — WAIT on ${pair}`;
    reason =
      'Latest intraday bar is stale (weekend or session close). Short-interval signals resume once live ticks restart.';
  } else if (current.spreadBlocked) {
    headline = `SPREAD / CHOP GUARD — WAIT on ${pair}`;
    reason = `Estimated spread consumes ${current.spreadToTargetPct}% of the ${current.tpPips}p target move. Wait for sharper movement.`;
  } else if (action === 'BUY') {
    headline = `${interval.toUpperCase()} BUY bias on ${pair} (${current.buyVotes}/4 rules aligned)`;
    reason = `EMA 5 is above EMA 13 with rising 3-bar velocity and RSI(7) at ${current.rsiVal.toFixed(0)}. Still probabilistic — use the ${current.slPips}p hard stop.`;
  } else if (action === 'SELL') {
    headline = `${interval.toUpperCase()} SELL bias on ${pair} (${current.sellVotes}/4 rules aligned)`;
    reason = `EMA 5 is below EMA 13 with falling 3-bar velocity and RSI(7) at ${current.rsiVal.toFixed(0)}. Still probabilistic — use the ${current.slPips}p hard stop.`;
  }

  return {
    pair,
    interval,
    action,
    confidenceLabel,
    alignedVotes,
    buyVotes: current.buyVotes,
    sellVotes: current.sellVotes,
    entryPrice,
    stopLoss,
    takeProfit,
    slPips: current.slPips,
    tpPips: current.tpPips,
    atrPips: Number(current.atrPips.toFixed(1)),
    typicalSpreadPips,
    spreadToTargetPct: current.spreadToTargetPct,
    emaFast: emaFast[lastIdx],
    emaSlow: emaSlow[lastIdx],
    rsi7: Number(current.rsiVal.toFixed(1)),
    roc3Pips: Number(current.roc3Pips.toFixed(1)),
    rangeRatio: Number(current.rangeRatio.toFixed(2)),
    headline,
    reason,
    rules: current.rules,
    backtest: {
      lookbackBars: Math.max(0, lookbackEnd - lookbackStart + 1),
      horizonBars,
      totalSignals,
      wins,
      waitBars,
      hitRatePct,
    },
  };
}
