import type { ForexPair } from '../types/trading';
import { PAIR_SPECS } from './forexMath';
import type { ScalpBar, ScalpInterval } from './liveMarket';
import { type AdvancedQuantBundle, runAdvancedQuantModels } from './advancedQuantModels';
import type { PairMacroEvaluation } from './globalFactors';

export interface ScalpRuleCheck {
  id:
    | 'ema'
    | 'rsi'
    | 'roc'
    | 'spread'
    | 'zscore'
    | 'adx'
    | 'macd'
    | 'sr'
    | 'gbdt'
    | 'hmm'
    | 'garch'
    | 'ofi'
    | 'dxy'
    | 'yields'
    | 'risk'
    | 'commodity'
    | 'news'
    | 'carry';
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
  intervalLabel: string;
  tradingNote: string;
  action: 'BUY' | 'SELL' | 'WAIT';
  confidenceLabel: 'HIGH' | 'MODERATE' | 'LOW';
  alignedVotes: number;
  buyVotes: number;
  sellVotes: number;
  totalRules: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  slPips: number;
  tpPips: number;
  atrPips: number;
  adx: number;
  zScore: number;
  macdHistPips: number;
  typicalSpreadPips: number;
  spreadToTargetPct: number;
  emaFast: number;
  emaSlow: number;
  rsi7: number;
  roc3Pips: number;
  rangeRatio: number;
  nearestSupport: number;
  nearestResistance: number;
  headline: string;
  reason: string;
  rules: ScalpRuleCheck[];
  advanced: AdvancedQuantBundle;
  backtest: ScalpBacktestStats;
}

const INTERVAL_META: Record<
  ScalpInterval,
  {
    label: string;
    note: string;
    minSl: number;
    rr: number;
    emaAtrMult: number;
    rocAtrMult: number;
    horizonBars: number;
    slAtrMult: number;
  }
> = {
  '1m': {
    label: '1 min',
    note: 'Ultra-fast scalp · high Standard spread drag',
    minSl: 3.5,
    rr: 1.7,
    emaAtrMult: 0.14,
    rocAtrMult: 0.35,
    horizonBars: 5,
    slAtrMult: 1.4,
  },
  '5m': {
    label: '5 min',
    note: 'Active scalp · best in London–NY overlap',
    minSl: 6,
    rr: 1.8,
    emaAtrMult: 0.14,
    rocAtrMult: 0.35,
    horizonBars: 4,
    slAtrMult: 1.35,
  },
  '15m': {
    label: '15 min',
    note: 'Intraday momentum · lower noise than 5m',
    minSl: 10,
    rr: 1.9,
    emaAtrMult: 0.15,
    rocAtrMult: 0.38,
    horizonBars: 3,
    slAtrMult: 1.35,
  },
  '1h': {
    label: '1 hour',
    note: 'Balanced day/swing · recommended default',
    minSl: 18,
    rr: 2.0,
    emaAtrMult: 0.16,
    rocAtrMult: 0.4,
    horizonBars: 3,
    slAtrMult: 1.4,
  },
  '4h': {
    label: '4 hour',
    note: 'Clean session swing · low spread drag',
    minSl: 30,
    rr: 2.15,
    emaAtrMult: 0.18,
    rocAtrMult: 0.42,
    horizonBars: 3,
    slAtrMult: 1.45,
  },
  '1d': {
    label: '1 day',
    note: 'Multi-day / 1–2 week swing horizon',
    minSl: 55,
    rr: 2.2,
    emaAtrMult: 0.2,
    rocAtrMult: 0.45,
    horizonBars: 5,
    slAtrMult: 1.5,
  },
  '1wk': {
    label: '1 week',
    note: 'Multi-week / 1–3 month position horizon',
    minSl: 110,
    rr: 2.35,
    emaAtrMult: 0.22,
    rocAtrMult: 0.48,
    horizonBars: 4,
    slAtrMult: 1.5,
  },
  '1mo': {
    label: '1 month',
    note: 'Macro multi-month trend horizon',
    minSl: 220,
    rr: 2.5,
    emaAtrMult: 0.24,
    rocAtrMult: 0.5,
    horizonBars: 3,
    slAtrMult: 1.5,
  },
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

function computeMacdHistogram(closes: number[]): number[] {
  const fast = computeEmaSeries(closes, 8);
  const slow = computeEmaSeries(closes, 21);
  const macdLine = closes.map((_, i) => fast[i] - slow[i]);
  const signalLine = computeEmaSeries(macdLine, 5);
  return macdLine.map((v, i) => v - signalLine[i]);
}

function computeAdxAt(bars: ScalpBar[], endIdx: number, period = 14): number {
  const start = Math.max(1, endIdx - period + 1);
  let trSum = 0;
  let plusDmSum = 0;
  let minusDmSum = 0;
  for (let i = start; i <= endIdx; i++) {
    const cur = bars[i];
    const prev = bars[i - 1];
    const upMove = cur.h - prev.h;
    const downMove = prev.l - cur.l;
    const plusDm = upMove > downMove && upMove > 0 ? upMove : 0;
    const minusDm = downMove > upMove && downMove > 0 ? downMove : 0;
    const tr = Math.max(cur.h - cur.l, Math.abs(cur.h - prev.c), Math.abs(cur.l - prev.c));
    trSum += tr;
    plusDmSum += plusDm;
    minusDmSum += minusDm;
  }
  if (trSum <= 0) return 0;
  const plusDi = (plusDmSum / trSum) * 100;
  const minusDi = (minusDmSum / trSum) * 100;
  const denom = plusDi + minusDi;
  if (denom <= 0) return 0;
  return Number(((Math.abs(plusDi - minusDi) / denom) * 100).toFixed(1));
}

function computeZScoreAt(closes: number[], idx: number, period = 20): number {
  const start = Math.max(0, idx - period + 1);
  const slice = closes.slice(start, idx + 1);
  if (slice.length < 5) return 0;
  const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
  const variance = slice.reduce((a, b) => a + (b - mean) ** 2, 0) / slice.length;
  const std = Math.sqrt(variance);
  if (std <= 1e-12) return 0;
  return Number(((closes[idx] - mean) / std).toFixed(2));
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
  macdHist: number[],
  idx: number,
  pipSize: number,
  typicalSpreadPips: number,
  interval: ScalpInterval,
) {
  const meta = INTERVAL_META[interval];

  // ATR-normalized thresholds fix cross-pair scale issues (e.g. XAU/USD vs EUR/USD)
  const atrRaw = computeAtrAt(bars, idx, 10);
  const atrPips = Math.max(0.2, atrRaw / pipSize);
  const emaThreshold = Math.max(0.25, atrPips * meta.emaAtrMult);
  const rocThreshold = Math.max(0.5, atrPips * meta.rocAtrMult);

  // 1. EMA 5 / 13 Trend Cross (ATR-normalized)
  const emaGapPips = (emaFast[idx] - emaSlow[idx]) / pipSize;
  const emaVote: 'BUY' | 'SELL' | 'WAIT' =
    emaGapPips > emaThreshold ? 'BUY' : emaGapPips < -emaThreshold ? 'SELL' : 'WAIT';

  // 2. RSI(7) Momentum Filter
  const rsiVal = rsi[idx];
  let rsiVote: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  if (rsiVal >= 52 && rsiVal <= 72) rsiVote = 'BUY';
  else if (rsiVal <= 48 && rsiVal >= 28) rsiVote = 'SELL';

  // 3. 3-Bar Velocity (ROC, ATR-normalized)
  const prev3Idx = Math.max(0, idx - 3);
  const roc3Pips = (closes[idx] - closes[prev3Idx]) / pipSize;
  const rocVote: 'BUY' | 'SELL' | 'WAIT' =
    roc3Pips > rocThreshold ? 'BUY' : roc3Pips < -rocThreshold ? 'SELL' : 'WAIT';

  // 4. ATR Micro SL / TP & Standard Spread Guard
  const slPips = Number(Math.max(meta.minSl, atrPips * meta.slAtrMult).toFixed(1));
  const tpPips = Number((slPips * meta.rr).toFixed(1));
  const spreadToTargetPct = Math.round((typicalSpreadPips / Math.max(0.5, tpPips)) * 100);

  const recentRanges: number[] = [];
  for (let i = Math.max(0, idx - 19); i < idx; i++) {
    recentRanges.push(Math.max(0, bars[i].h - bars[i].l));
  }
  const medRange = median(recentRanges);
  const curRange = Math.max(0, bars[idx].h - bars[idx].l);
  const rangeRatio = medRange > 0 ? curRange / medRange : 1;

  const spreadTooHigh = spreadToTargetPct >= 28;
  const deadMarket = rangeRatio < 0.45 && atrPips < typicalSpreadPips * 1.8;
  const spreadBlocked = spreadTooHigh || deadMarket;

  let spreadVote: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  if (!spreadBlocked) {
    if (emaVote === 'BUY') spreadVote = 'BUY';
    else if (emaVote === 'SELL') spreadVote = 'SELL';
  }

  // 5. Z-Score (20) Coherent Trend/Overextension Filter
  const zScore = computeZScoreAt(closes, idx, 20);
  let zVote: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  if (zScore >= -0.2 && zScore <= 1.75 && emaVote === 'BUY') zVote = 'BUY';
  else if (zScore <= 0.2 && zScore >= -1.75 && emaVote === 'SELL') zVote = 'SELL';
  else if (zScore <= -2.2) zVote = 'BUY';
  else if (zScore >= 2.2) zVote = 'SELL';

  // 6. ADX(14) Trend Strength Filter (trend vs chop)
  const adx = computeAdxAt(bars, idx, 14);
  let adxVote: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  if (adx >= 22) {
    adxVote = emaVote;
  }

  // 7. MACD(8, 21, 5) Histogram Momentum
  const macdHistPips = macdHist[idx] / pipSize;
  const prevMacd = idx > 0 ? macdHist[idx - 1] / pipSize : macdHistPips;
  let macdVote: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  if (macdHistPips > 0 && macdHistPips >= prevMacd) macdVote = 'BUY';
  else if (macdHistPips < 0 && macdHistPips <= prevMacd) macdVote = 'SELL';

  // 8. Support / Resistance Swing Pivot Proximity (last 24 bars excluding current)
  const pivotStart = Math.max(0, idx - 24);
  let nearestSupport = closes[idx];
  let nearestResistance = closes[idx];
  if (idx > pivotStart) {
    const windowBars = bars.slice(pivotStart, idx);
    nearestSupport = Math.min(...windowBars.map((b) => b.l));
    nearestResistance = Math.max(...windowBars.map((b) => b.h));
  }
  const distToResPips = (nearestResistance - closes[idx]) / pipSize;
  const distToSupPips = (closes[idx] - nearestSupport) / pipSize;
  let srVote: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  if (emaVote === 'BUY' && distToResPips > slPips * 0.5) srVote = 'BUY';
  else if (emaVote === 'SELL' && distToSupPips > slPips * 0.5) srVote = 'SELL';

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
    {
      id: 'zscore',
      label: 'Z-Score (20)',
      vote: zVote,
      detail: `${zScore >= 0 ? '+' : ''}${zScore.toFixed(2)}σ from mean`,
    },
    {
      id: 'adx',
      label: 'ADX(14) Strength',
      vote: adxVote,
      detail: adx >= 22 ? `${adx.toFixed(0)} trending` : `${adx.toFixed(0)} choppy`,
    },
    {
      id: 'macd',
      label: 'MACD(8,21,5)',
      vote: macdVote,
      detail: `${macdHistPips >= 0 ? '+' : ''}${macdHistPips.toFixed(1)}p hist`,
    },
    {
      id: 'sr',
      label: 'S/R Room',
      vote: srVote,
      detail:
        emaVote === 'SELL'
          ? `${Math.max(0, distToSupPips).toFixed(0)}p to support`
          : `${Math.max(0, distToResPips).toFixed(0)}p to resist`,
    },
  ];

  const buyVotes = rules.filter((r) => r.vote === 'BUY').length;
  const sellVotes = rules.filter((r) => r.vote === 'SELL').length;

  let action: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  if (!spreadBlocked) {
    // Require clear majority across 8 statistical & momentum models
    if (buyVotes >= 5 && buyVotes >= sellVotes + 3 && rsiVal <= 76) action = 'BUY';
    else if (sellVotes >= 5 && sellVotes >= buyVotes + 3 && rsiVal >= 24) action = 'SELL';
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
    adx,
    zScore,
    macdHistPips,
    nearestSupport,
    nearestResistance,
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
  macro?: PairMacroEvaluation | null,
): ScalpSignalResult | null {
  if (bars.length < 25) return null;
  const spec = PAIR_SPECS[pair];
  const meta = INTERVAL_META[interval];
  const typicalSpreadPips = spec.typicalSpreadPips;
  const closes = bars.map((b) => b.c);
  const emaFast = computeEmaSeries(closes, 5);
  const emaSlow = computeEmaSeries(closes, 13);
  const rsi = computeRsiSeries(closes, 7);
  const macdHist = computeMacdHistogram(closes);

  const lastIdx = bars.length - 1;
  const entryPrice = closes[lastIdx];
  const current = evaluateVoteAtIndex(
    bars,
    closes,
    emaFast,
    emaSlow,
    rsi,
    macdHist,
    lastIdx,
    spec.pipSize,
    typicalSpreadPips,
    interval,
  );

  // Honest rolling backtest across recent fetched bars NET OF Standard account spread
  const horizonBars = meta.horizonBars;
  const lookbackStart = Math.max(20, lastIdx - 56);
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
      macdHist,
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
    const signedMovePips =
      ((closes[i + horizonBars] - closes[i]) / spec.pipSize) * (snap.action === 'BUY' ? 1 : -1);
    if (signedMovePips > typicalSpreadPips) {
      wins++;
    }
  }
  const hitRatePct = totalSignals > 0 ? Math.round((wins / totalSignals) * 100) : 0;

  // Evaluate 4 advanced statistical & ML models once on the latest bar series
  const advanced = runAdvancedQuantModels(
    bars,
    emaFast,
    emaSlow,
    rsi,
    spec.pipSize,
    meta.minSl,
    horizonBars,
  );

  // GARCH(1,1) is strictly a risk/volatility gate & sizing scalar — never fakes a directional BUY/SELL vote
  const garchVote: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';

  const macroRules: ScalpRuleCheck[] = macro
    ? macro.votes.map((v) => ({
        id: v.id,
        label: v.label,
        vote: v.vote,
        detail: v.detail,
      }))
    : [];

  const combinedRules: ScalpRuleCheck[] = [
    ...current.rules,
    {
      id: 'gbdt',
      label: 'GBDT (Walk-Fwd)',
      vote: advanced.gbdt.vote,
      detail: advanced.gbdt.detail,
    },
    {
      id: 'hmm',
      label: 'HMM Regime',
      vote: advanced.hmm.vote,
      detail: advanced.hmm.detail,
    },
    {
      id: 'garch',
      label: 'GARCH(1,1) Gate',
      vote: garchVote,
      detail: advanced.garch.blocked
        ? `VETO · ${advanced.garch.detail}`
        : `PASS · ${advanced.garch.detail}`,
    },
    {
      id: 'ofi',
      label: 'OFI Proxy (OHLC)',
      vote: advanced.ofi.vote,
      detail: advanced.ofi.detail,
    },
    ...macroRules,
  ];

  const buyVotes = combinedRules.filter((r) => r.vote === 'BUY').length;
  const sellVotes = combinedRules.filter((r) => r.vote === 'SELL').length;
  const totalModels = combinedRules.length;
  const newsBlocked = Boolean(macro?.eventBlackout.blocked);

  let action: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  if (!marketClosed && !newsBlocked && !current.spreadBlocked && !advanced.garch.blocked) {
    const minVotes = macro ? 8 : 6;
    const minLead = macro ? 4 : 3;
    if (buyVotes >= minVotes && buyVotes >= sellVotes + minLead && current.rsiVal <= 76) action = 'BUY';
    else if (sellVotes >= minVotes && sellVotes >= buyVotes + minLead && current.rsiVal >= 24) action = 'SELL';
  }

  // Volatility-adjusted stop loss: widen slightly if GARCH(1,1) sees clustering volatility
  const slPips = Number(Math.max(current.slPips, advanced.garch.recommendedSlPips).toFixed(1));
  const tpPips = Number((slPips * meta.rr).toFixed(1));
  const slDist = slPips * spec.pipSize;
  const tpDist = tpPips * spec.pipSize;
  const stopLoss = Number(
    (action === 'SELL' ? entryPrice + slDist : entryPrice - slDist).toFixed(spec.decimals),
  );
  const takeProfit = Number(
    (action === 'SELL' ? entryPrice - tpDist : entryPrice + tpDist).toFixed(spec.decimals),
  );

  const alignedVotes = Math.max(buyVotes, sellVotes);
  const highBar = macro ? 13 : 10;
  const confidenceLabel: ScalpSignalResult['confidenceLabel'] =
    action === 'WAIT' ? 'LOW' : alignedVotes >= highBar && hitRatePct >= 55 ? 'HIGH' : 'MODERATE';

  let headline = `${interval.toUpperCase()} WAIT on ${pair}`;
  let reason = `${buyVotes} bullish vs ${sellVotes} bearish across ${totalModels} models. Staying flat avoids low-conviction chop.`;

  if (marketClosed) {
    headline = `MARKET CLOSED — WAIT on ${pair}`;
    reason =
      'Latest bar is stale (weekend or session break). Signals resume automatically once live ticks reopen.';
  } else if (newsBlocked && macro) {
    headline = `HIGH-IMPACT NEWS GUARD — WAIT on ${pair}`;
    reason = `${macro.eventBlackout.reason} Waiting until post-release volatility settles protects against spread spikes.`;
  } else if (advanced.garch.blocked) {
    headline = `GARCH VOLATILITY GUARD — WAIT on ${pair}`;
    reason = `Conditional volatility is ${advanced.garch.volRatio.toFixed(2)}× long-run (${advanced.garch.volPercentile}th pct). Cut size to ${advanced.garch.sizeMultiplier.toFixed(2)}× or wait for calm.`;
  } else if (current.spreadBlocked) {
    headline = `SPREAD / CHOP GUARD — WAIT on ${pair}`;
    reason = `Typical spread consumes ${current.spreadToTargetPct}% of the ${tpPips}p target. Wait for larger movement.`;
  } else if (action === 'BUY') {
    headline = `${interval.toUpperCase()} BUY setup on ${pair} (${buyVotes}/${totalModels} models aligned)`;
    reason = `GBDT P(up) ${advanced.gbdt.probUp}%, HMM ${advanced.hmm.regime}, OFI ${advanced.ofi.netImbalance >= 0 ? '+' : ''}${advanced.ofi.netImbalance}%${macro ? `, Macro ${macro.netBias}` : ''}. Suggested GARCH size ${advanced.garch.sizeMultiplier.toFixed(2)}× with ${slPips}p stop.`;
  } else if (action === 'SELL') {
    headline = `${interval.toUpperCase()} SELL setup on ${pair} (${sellVotes}/${totalModels} models aligned)`;
    reason = `GBDT P(up) ${advanced.gbdt.probUp}%, HMM ${advanced.hmm.regime}, OFI ${advanced.ofi.netImbalance >= 0 ? '+' : ''}${advanced.ofi.netImbalance}%${macro ? `, Macro ${macro.netBias}` : ''}. Suggested GARCH size ${advanced.garch.sizeMultiplier.toFixed(2)}× with ${slPips}p stop.`;
  }

  return {
    pair,
    interval,
    intervalLabel: meta.label,
    tradingNote: meta.note,
    action,
    confidenceLabel,
    alignedVotes,
    buyVotes,
    sellVotes,
    totalRules: combinedRules.length,
    entryPrice,
    stopLoss,
    takeProfit,
    slPips,
    tpPips,
    atrPips: Number(current.atrPips.toFixed(1)),
    adx: current.adx,
    zScore: current.zScore,
    macdHistPips: Number(current.macdHistPips.toFixed(1)),
    typicalSpreadPips,
    spreadToTargetPct: current.spreadToTargetPct,
    emaFast: emaFast[lastIdx],
    emaSlow: emaSlow[lastIdx],
    rsi7: Number(current.rsiVal.toFixed(1)),
    roc3Pips: Number(current.roc3Pips.toFixed(1)),
    rangeRatio: Number(current.rangeRatio.toFixed(2)),
    nearestSupport: current.nearestSupport,
    nearestResistance: current.nearestResistance,
    headline,
    reason,
    rules: combinedRules,
    advanced,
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
