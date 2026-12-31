import type { ForexPair } from '../types/trading';
import { PAIR_SPECS } from './forexMath';
import type { ScalpSignalResult } from './scalpEngine';
import type { SessionInfo } from './entryShield';

export type VolLevel = 'LOW' | 'NORMAL' | 'HIGH' | 'EXTREME';
export type LiqLevel = 'LOW' | 'NORMAL' | 'HIGH';
export type VolLiqVerdict = 'TRADE' | 'SELECTIVE' | 'WAIT' | 'AVOID';

export interface VolLiqAssessment {
  volatility: VolLevel;
  liquidity: LiqLevel;
  verdict: VolLiqVerdict;
  regimeTag: string;
  playstyle: string;
  sizeHint: string;
  recommendedSizeMult: number;
  headline: string;
  reason: string;
  entryAdvice: string;
  stopAdvice: string;
  effectiveSpreadPips: number;
  spreadRatio: number;
  isLiveSpread: boolean;
  volRatio: number;
  volPercentile: number;
  atrToSpreadRatio: number;
  rangeRatio: number;
  adx: number;
  sessionQuality: SessionInfo['quality'];
  spreadSpike: boolean;
}

export interface VolLiqPlaybookRow {
  id: string;
  vol: string;
  liq: string;
  verdict: VolLiqVerdict;
  size: string;
  whenToUse: string;
}

export const VOL_LIQ_PLAYBOOK: VolLiqPlaybookRow[] = [
  {
    id: 'sweet-spot',
    vol: 'Normal – High',
    liq: 'High',
    verdict: 'TRADE',
    size: '1.0×',
    whenToUse: 'Best window (London–NY overlap, tight spreads). Clean trend & breakout follow-through.',
  },
  {
    id: 'normal-flow',
    vol: 'Normal – High',
    liq: 'Normal',
    verdict: 'SELECTIVE',
    size: '0.75×',
    whenToUse: 'Active London or NY session. Prefer Limit pullbacks or candle-close confirmation.',
  },
  {
    id: 'quiet-drift',
    vol: 'Low',
    liq: 'High – Normal',
    verdict: 'WAIT',
    size: '0.5×',
    whenToUse: 'Slow compression. Skip breakout chasing — wait for expansion or fade clear range edges.',
  },
  {
    id: 'extreme-shock',
    vol: 'Extreme',
    liq: 'Any',
    verdict: 'WAIT',
    size: '0–0.35×',
    whenToUse: 'News spike or shock move (≥90th pct). Let volatility cool before placing Market orders.',
  },
  {
    id: 'whipsaw-trap',
    vol: 'High – Extreme',
    liq: 'Low',
    verdict: 'AVOID',
    size: '0×',
    whenToUse: 'Thin book + big swings (off-hours / rollover). High stop-hunt, slippage & fakeout risk.',
  },
  {
    id: 'dead-market',
    vol: 'Low',
    liq: 'Low',
    verdict: 'AVOID',
    size: '0×',
    whenToUse: 'Dead Asian/late-night chop. Spread eats too much of a tiny ATR target.',
  },
];

export function assessVolatilityAndLiquidity(params: {
  pair: ForexPair;
  signal: ScalpSignalResult;
  session: SessionInfo;
  marketClosed: boolean;
  liveSpreadPips?: number | null;
}): VolLiqAssessment {
  const { pair, signal, session, marketClosed, liveSpreadPips } = params;
  const spec = PAIR_SPECS[pair];
  const typicalSpread = Math.max(0.1, spec.typicalSpreadPips);
  const hasLiveSpread = typeof liveSpreadPips === 'number' && Number.isFinite(liveSpreadPips) && liveSpreadPips > 0;
  const effectiveSpreadPips = Number((hasLiveSpread ? liveSpreadPips : typicalSpread).toFixed(1));
  const spreadRatio = Number((effectiveSpreadPips / typicalSpread).toFixed(2));
  const spreadSpike = hasLiveSpread && spreadRatio >= 1.8;

  const garch = signal.advanced.garch;
  const volRatio = Number((garch?.volRatio ?? 1).toFixed(2));
  const volPercentile = Math.round(garch?.volPercentile ?? 50);
  const rangeRatio = Number((signal.rangeRatio ?? 1).toFixed(2));
  const adx = Math.round(signal.adx ?? 0);
  const atrToSpreadRatio = Number((signal.atrPips / Math.max(0.1, effectiveSpreadPips)).toFixed(1));

  // 1. Classify live Volatility from GARCH + bar range + ATR vs spread
  let volatility: VolLevel =
    garch?.regime === 'CALM'
      ? 'LOW'
      : garch?.regime === 'ELEVATED'
        ? 'HIGH'
        : garch?.regime === 'EXTREME'
          ? 'EXTREME'
          : 'NORMAL';

  if (volatility === 'NORMAL') {
    if (rangeRatio < 0.6 && atrToSpreadRatio < 3.0) volatility = 'LOW';
    else if (rangeRatio >= 1.65 && volPercentile >= 72) volatility = 'HIGH';
  }
  if (volPercentile >= 92 || rangeRatio >= 2.4 || garch?.blocked) {
    volatility = 'EXTREME';
  }

  // 2. Classify live Liquidity from session depth + live spread ratio + market state
  let liquidity: LiqLevel = 'NORMAL';
  if (marketClosed || session.quality === 'TRAP' || session.quality === 'CHOP') {
    liquidity = 'LOW';
  } else if (session.quality === 'BEST') {
    liquidity = 'HIGH';
  } else {
    liquidity = 'NORMAL';
  }
  // Real-time spread widening degrades liquidity grade immediately
  if (spreadSpike || (hasLiveSpread && spreadRatio >= 2.2)) {
    liquidity = 'LOW';
  } else if (hasLiveSpread && spreadRatio >= 1.45 && liquidity === 'HIGH') {
    liquidity = 'NORMAL';
  }

  // 3. Map Volatility × Liquidity matrix to actionable guidance
  let verdict: VolLiqVerdict = 'SELECTIVE';
  let regimeTag = 'Normal Flow';
  let playstyle = 'Pullback Limit';
  let recommendedSizeMult = 0.75;
  let headline = 'Selective trading conditions';
  let reason = 'Decent liquidity with balanced movement — wait for a clean close or pullback.';
  let entryAdvice = 'Use Limit pullback orders near EMA/support rather than chasing Market candles.';
  let stopAdvice = `Use model ATR stop (~${signal.slPips.toFixed(1)}p).`;

  if (marketClosed || session.quality === 'TRAP') {
    verdict = 'AVOID';
    regimeTag = marketClosed ? 'Market Closed' : 'Rollover Trap';
    playstyle = 'Stay Flat';
    recommendedSizeMult = 0;
    headline = marketClosed ? 'Market closed — do not trade' : 'Rollover spread trap — avoid entries';
    reason = marketClosed
      ? 'Quotes are frozen; wait for the weekly open and first hour of spread normalization.'
      : 'Bank rollover drains liquidity and spikes spreads heavily while stops get swept.';
    entryAdvice = 'No Market or tight Limit orders until 02:00 EAT when liquidity returns.';
    stopAdvice = 'Do not widen stops to hold through rollover unless already in a swing trade.';
  } else if (spreadSpike) {
    verdict = 'AVOID';
    regimeTag = 'Wide Spread';
    playstyle = 'Stay Flat';
    recommendedSizeMult = 0;
    headline = `Spread spiked ${spreadRatio.toFixed(1)}× normal (${effectiveSpreadPips}p vs ${typicalSpread}p)`;
    reason = 'Thin order book right now — your entry starts deep in the red and slippage risk is high.';
    entryAdvice = 'Wait for live spread to return near typical levels before executing.';
    stopAdvice = 'Avoid tight stops while spreads are elevated.';
  } else if (volatility === 'EXTREME') {
    verdict = 'WAIT';
    regimeTag = liquidity === 'LOW' ? 'Shock + Thin Book' : 'Volatility Spike';
    playstyle = liquidity === 'LOW' ? 'Stay Flat' : 'Wait for Cool-Down';
    recommendedSizeMult = liquidity === 'LOW' ? 0 : 0.35;
    verdict = liquidity === 'LOW' ? 'AVOID' : 'WAIT';
    headline =
      liquidity === 'LOW'
        ? 'Whipsaw danger: extreme volatility in thin liquidity'
        : 'Volatility spike — let candles settle first';
    reason = `GARCH volatility is at the ${volPercentile}th percentile (${volRatio.toFixed(2)}× normal). Chasing spikes risks instant reversal.`;
    entryAdvice =
      liquidity === 'LOW'
        ? 'Stay flat until London/NY liquidity returns.'
        : 'Wait 1–2 closed candles for spreads and wicks to calm, then scale down.';
    stopAdvice = `Wider stops required (~${(garch?.recommendedSlPips ?? signal.slPips * 1.4).toFixed(1)}p); cut lot size by 50–65%.`;
  } else if (liquidity === 'LOW' && volatility === 'HIGH') {
    verdict = 'AVOID';
    regimeTag = 'Whipsaw Trap';
    playstyle = 'Stay Flat';
    recommendedSizeMult = 0;
    headline = 'Low liquidity + high volatility = fakeout trap';
    reason = 'Off-hours big candles often hunt stops without real institutional follow-through.';
    entryAdvice = 'Skip breakouts now; wait for London–NY overlap for cleaner volume.';
    stopAdvice = 'Tight stops get wicked out easily in thin books.';
  } else if (liquidity === 'LOW' && (volatility === 'LOW' || volatility === 'NORMAL')) {
    verdict = 'AVOID';
    regimeTag = volatility === 'LOW' ? 'Dead Market' : 'Thin Drift';
    playstyle = 'Stay Flat / Range Only';
    recommendedSizeMult = 0;
    headline = 'Low liquidity & slow range — spread eats edge';
    reason = `ATR is ${atrToSpreadRatio.toFixed(1)}× spread during low-volume hours (${session.eatWindow}). High chop risk.`;
    entryAdvice = 'Best move is patience — wait for the London open or overlap window.';
    stopAdvice = 'If you must scalp ranges, stick to higher timeframes (1H+) and half size.';
  } else if (liquidity === 'HIGH' && (volatility === 'NORMAL' || volatility === 'HIGH')) {
    verdict = 'TRADE';
    regimeTag = volatility === 'HIGH' ? 'High-Vol Trend' : 'Peak Sweet Spot';
    playstyle = adx >= 22 ? 'Trend / Breakout' : 'Pullback Limit';
    recommendedSizeMult = volatility === 'HIGH' ? 0.85 : 1.0;
    headline =
      volatility === 'HIGH'
        ? 'Best session + strong movement — trade clean trends'
        : 'Ideal window: high liquidity & tight spreads';
    reason = `Deep ${session.label} order book (${effectiveSpreadPips}p spread) with ${volatility.toLowerCase()} volatility (${volRatio.toFixed(2)}× norm) and ADX ${adx}.`;
    entryAdvice =
      adx >= 22
        ? 'Breakout or EMA pullback entries have the cleanest follow-through now.'
        : 'Wait for a confirmed candle close near structure before pressing Market.';
    stopAdvice = `Standard model ATR stop (~${signal.slPips.toFixed(1)}p) fits current movement well.`;
  } else if (volatility === 'LOW' && (liquidity === 'HIGH' || liquidity === 'NORMAL')) {
    verdict = 'WAIT';
    regimeTag = 'Quiet Compression';
    playstyle = 'Range / Limit Only';
    recommendedSizeMult = 0.5;
    headline = 'Good liquidity, but volatility is very low';
    reason = `Price is compressed (${volRatio.toFixed(2)}× norm, ${volPercentile}th pct) — breakouts often stall inside the range.`;
    entryAdvice = 'Prefer buying support / selling resistance with Limit orders, or wait for range break + expansion.';
    stopAdvice = `Keep targets modest and size around 0.5× until volatility wakes up.`;
  } else {
    // Normal liquidity + Normal or High volatility
    verdict = 'SELECTIVE';
    regimeTag = volatility === 'HIGH' ? 'Active Expansion' : 'Normal Flow';
    playstyle = adx >= 22 ? 'Pullback / Trend' : 'Selective Limit';
    recommendedSizeMult = volatility === 'HIGH' ? 0.75 : 0.85;
    headline =
      volatility === 'HIGH'
        ? 'Active move in normal liquidity — be selective'
        : 'Tradable flow — confirm direction first';
    reason = `${session.label} provides healthy liquidity (${effectiveSpreadPips}p spread); ${volatility.toLowerCase()} volatility (${volRatio.toFixed(2)}× norm).`;
    entryAdvice = 'Favor Limit pullbacks and higher-timeframe alignment over chasing mid-candle spikes.';
    stopAdvice = `Follow model ATR stop (~${signal.slPips.toFixed(1)}p) with 0.75–0.85× risk.`;
  }

  const sizeHint =
    recommendedSizeMult === 0
      ? '0× (stay flat)'
      : `${recommendedSizeMult.toFixed(2).replace(/\.00$/, '.0')}× risk`;

  return {
    volatility,
    liquidity,
    verdict,
    regimeTag,
    playstyle,
    sizeHint,
    recommendedSizeMult,
    headline,
    reason,
    entryAdvice,
    stopAdvice,
    effectiveSpreadPips,
    spreadRatio,
    isLiveSpread: hasLiveSpread,
    volRatio,
    volPercentile,
    atrToSpreadRatio,
    rangeRatio,
    adx,
    sessionQuality: session.quality,
    spreadSpike,
  };
}
