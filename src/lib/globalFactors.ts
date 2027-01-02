import type { ForexPair } from '../types/trading';
import { getInstrumentSpec } from './marketCatalog';

export interface MacroBenchmarkItem {
  key: string;
  symbol: string;
  label: string;
  category: 'dollar' | 'yield' | 'risk' | 'equity' | 'commodity';
  price: number;
  unit: string;
  change24hPct: number;
  change5dPct: number;
  change24hAbs: number;
  direction: 'UP' | 'DOWN' | 'FLAT';
}

export interface GlobalHeadlineItem {
  title: string;
  source: string;
  publishedAt: string;
  link: string;
  sentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  sentimentScore: number;
  currencies: string[];
}

export interface GlobalFactorsPayload {
  isLive: boolean;
  updatedAt: string;
  source: string;
  benchmarkCount: number;
  benchmarks: Partial<Record<string, MacroBenchmarkItem>>;
  derived: {
    dxyBias: 'USD_STRONG' | 'USD_WEAK' | 'NEUTRAL';
    yieldCurveSpreadBps: number | null;
    us10yDeltaBps24h: number;
    riskRegime: 'RISK_ON' | 'RISK_OFF' | 'MIXED';
    goldSilverRatio: number | null;
  };
  headlines: GlobalHeadlineItem[];
  currencySentiment: Partial<Record<string, { score: number; count: number }>>;
  upcomingHighImpact: Array<{
    eventTitle: string;
    currency: string;
    offsetMinutesFromNow: number;
  }>;
}

export interface MacroFactorVote {
  id: 'dxy' | 'yields' | 'risk' | 'commodity' | 'news' | 'carry';
  label: string;
  vote: 'BUY' | 'SELL' | 'WAIT';
  detail: string;
  isLive: boolean;
}

export interface PairMacroEvaluation {
  pair: string;
  votes: MacroFactorVote[];
  buyCount: number;
  sellCount: number;
  netBias: 'BULLISH' | 'BEARISH' | 'MIXED';
  eventBlackout: {
    blocked: boolean;
    reason: string;
    nextEvent: { eventTitle: string; currency: string; offsetMinutesFromNow: number } | null;
  };
  summary: string;
  updatedAt: string;
  isLive: boolean;
}

export interface PairDayWindow {
  pair: string;
  morningEat: string;
  morningRating: 'BEST' | 'GOOD' | 'CHOP' | 'AVOID';
  afternoonEat: string;
  afternoonRating: 'BEST' | 'GOOD' | 'CHOP' | 'AVOID';
  eveningEat: string;
  eveningRating: 'BEST' | 'GOOD' | 'CHOP' | 'AVOID';
  bestWindowEat: string;
  bestUtcRange: [number, number];
  avoidWindowEat: string;
  recommendedTf: string;
  why: string;
}

// Structural central bank policy rate reference (%) used purely for directional carry bias.
// Rates change infrequently; treat as a long-term structural tilt rather than an intraday trigger.
const POLICY_RATE_REF: Record<string, number> = {
  USD: 4.0,
  GBP: 4.0,
  AUD: 3.6,
  CAD: 2.5,
  EUR: 2.15,
  JPY: 0.75,
  CHF: 0.25,
  XAU: 0.0,
};

export const PAIR_TRADING_WINDOWS: Record<ForexPair, PairDayWindow> = {
  'EUR/USD': {
    pair: 'EUR/USD',
    morningEat: '10:00–12:00 (London open)',
    morningRating: 'GOOD',
    afternoonEat: '15:00–19:00 (London–NY)',
    afternoonRating: 'BEST',
    eveningEat: '19:00–22:00 (NY late)',
    eveningRating: 'GOOD',
    bestWindowEat: '15:00–19:00 EAT',
    bestUtcRange: [12, 16],
    avoidWindowEat: '00:00–09:00 EAT',
    recommendedTf: '15m / 1h',
    why: 'Tightest Standard spreads and cleanest institutional trend flow during London–NY overlap.',
  },
  'GBP/USD': {
    pair: 'GBP/USD',
    morningEat: '10:00–12:00 (London open)',
    morningRating: 'GOOD',
    afternoonEat: '15:00–18:30 (London–NY)',
    afternoonRating: 'BEST',
    eveningEat: '19:00–22:00 (NY fade)',
    eveningRating: 'CHOP',
    bestWindowEat: '15:00–18:30 EAT',
    bestUtcRange: [12, 15.5],
    avoidWindowEat: '00:00–09:30 EAT',
    recommendedTf: '15m / 1h',
    why: 'London open sparks sharp fakeouts; highest follow-through happens once NY joins at 15:00 EAT.',
  },
  'USD/JPY': {
    pair: 'USD/JPY',
    morningEat: '03:00–09:00 (Tokyo)',
    morningRating: 'GOOD',
    afternoonEat: '15:00–19:00 (London–NY)',
    afternoonRating: 'BEST',
    eveningEat: '19:00–22:00 (US yields)',
    eveningRating: 'GOOD',
    bestWindowEat: '03:00–09:00 & 15:00–19:00 EAT',
    bestUtcRange: [12, 16],
    avoidWindowEat: '23:00–02:00 EAT',
    recommendedTf: '15m / 1h',
    why: 'Moves cleanly in Tokyo morning on BoJ/Nikkei flow and surges again when US 10Y yields reprice in NY.',
  },
  'USD/CHF': {
    pair: 'USD/CHF',
    morningEat: '10:00–12:00 (Zurich/London)',
    morningRating: 'GOOD',
    afternoonEat: '15:00–19:00 (London–NY)',
    afternoonRating: 'BEST',
    eveningEat: '19:00–22:00 (NY)',
    eveningRating: 'CHOP',
    bestWindowEat: '15:00–19:00 EAT',
    bestUtcRange: [12, 16],
    avoidWindowEat: '00:00–09:30 EAT',
    recommendedTf: '1h / 4h',
    why: 'Safe-haven drift during Asia creates choppy ranges; European + US overlap gives cleaner directional moves.',
  },
  'AUD/USD': {
    pair: 'AUD/USD',
    morningEat: '04:00–09:00 (Sydney/Tokyo)',
    morningRating: 'GOOD',
    afternoonEat: '15:00–18:30 (NY + Metals)',
    afternoonRating: 'BEST',
    eveningEat: '19:00–22:00 (NY)',
    eveningRating: 'CHOP',
    bestWindowEat: '04:00–09:00 & 15:00–18:30 EAT',
    bestUtcRange: [12, 15.5],
    avoidWindowEat: '22:00–02:00 EAT',
    recommendedTf: '15m / 1h',
    why: 'Responds cleanly to China/Asia commodity flow in the early morning and USD swings during NY open.',
  },
  'USD/CAD': {
    pair: 'USD/CAD',
    morningEat: '06:00–12:00 (Pre-NA)',
    morningRating: 'CHOP',
    afternoonEat: '15:00–19:00 (NY + Oil)',
    afternoonRating: 'BEST',
    eveningEat: '19:00–22:30 (Toronto)',
    eveningRating: 'GOOD',
    bestWindowEat: '15:00–19:00 EAT',
    bestUtcRange: [12, 16],
    avoidWindowEat: '00:00–13:00 EAT',
    recommendedTf: '15m / 1h',
    why: 'Very quiet and noisy before North America opens; WTI crude oil + Canada/US data drive clean afternoon moves.',
  },
  'EUR/JPY': {
    pair: 'EUR/JPY',
    morningEat: '04:00–11:00 (Tokyo → London)',
    morningRating: 'GOOD',
    afternoonEat: '15:00–19:00 (London–NY)',
    afternoonRating: 'BEST',
    eveningEat: '19:00–22:00 (Late NY)',
    eveningRating: 'CHOP',
    bestWindowEat: '10:00–12:00 & 15:00–19:00 EAT',
    bestUtcRange: [12, 16],
    avoidWindowEat: '23:00–02:00 EAT',
    recommendedTf: '1h / 4h',
    why: 'High volatility cross — wait for European equity open or London–NY overlap to avoid wide Asian whipsaws.',
  },
  'GBP/JPY': {
    pair: 'GBP/JPY',
    morningEat: '10:00–12:00 (London open)',
    morningRating: 'GOOD',
    afternoonEat: '15:00–18:30 (London–NY)',
    afternoonRating: 'BEST',
    eveningEat: '19:00–22:00 (Late NY)',
    eveningRating: 'AVOID',
    bestWindowEat: '15:00–18:30 EAT',
    bestUtcRange: [12, 15.5],
    avoidWindowEat: '22:00–09:00 EAT',
    recommendedTf: '1h / 4h',
    why: 'Wide Standard spread and aggressive stop-hunts off-hours; only trade peak overlap with strict stops.',
  },
  'XAU/USD': {
    pair: 'XAU/USD',
    morningEat: '10:00–12:00 (London fix)',
    morningRating: 'GOOD',
    afternoonEat: '15:00–19:00 (COMEX + NY)',
    afternoonRating: 'BEST',
    eveningEat: '19:00–21:30 (US bonds)',
    eveningRating: 'GOOD',
    bestWindowEat: '15:00–19:00 EAT',
    bestUtcRange: [12, 16],
    avoidWindowEat: '00:00–02:00 & 03:00–09:00 EAT',
    recommendedTf: '15m / 1h / 4h',
    why: 'Gold spreads spike sharply at daily rollover (00:00–02:00 EAT). Best trend efficiency occurs at NY COMEX open.',
  },
};

export function getPairTradingWindow(pair: string): PairDayWindow {
  const exact = (PAIR_TRADING_WINDOWS as Record<string, PairDayWindow | undefined>)[pair];
  if (exact) return exact;
  const spec = getInstrumentSpec(pair);
  if (spec.is24x7 || spec.category === 'crypto') {
    return {
      pair,
      morningEat: '06:00–12:00 EAT',
      morningRating: 'GOOD',
      afternoonEat: '12:00–19:00 EAT',
      afternoonRating: 'BEST',
      eveningEat: '19:00–23:00 EAT',
      eveningRating: 'BEST',
      bestWindowEat: '15:00–23:00 EAT',
      bestUtcRange: [12, 20],
      avoidWindowEat: '04:00–07:00 EAT',
      recommendedTf: '15m / 1h / 4h',
      why: 'Crypto trades 24/7 with live Binance liquidity — EU/US hours carry the deepest order books; weekends stay active.',
    };
  }
  if (spec.category === 'commodities') {
    return {
      pair,
      morningEat: '06:00–12:00 EAT',
      morningRating: 'GOOD',
      afternoonEat: '12:00–19:00 EAT',
      afternoonRating: 'BEST',
      eveningEat: '19:00–23:00 EAT',
      eveningRating: 'GOOD',
      bestWindowEat: '15:00–21:00 EAT',
      bestUtcRange: [12, 18],
      avoidWindowEat: '00:00–02:00 EAT',
      recommendedTf: '15m / 1h / 4h',
      why: 'Metals & Energy peak during London–NY COMEX/NYMEX overlap; avoid daily settlement rollover.',
    };
  }
  if (spec.category === 'indices') {
    return {
      pair,
      morningEat: '06:00–12:00 EAT',
      morningRating: spec.symbol === 'GER40' ? 'BEST' : 'CHOP',
      afternoonEat: '12:00–19:00 EAT',
      afternoonRating: 'BEST',
      eveningEat: '19:00–23:00 EAT',
      eveningRating: spec.symbol === 'GER40' ? 'CHOP' : 'GOOD',
      bestWindowEat: spec.symbol === 'GER40' ? '10:00–18:00 EAT' : '16:30–22:00 EAT',
      bestUtcRange: spec.symbol === 'GER40' ? [7, 15] : [13.5, 19],
      avoidWindowEat: '00:00–09:00 EAT',
      recommendedTf: '15m / 1h',
      why: 'Equity benchmarks move cleanest during their cash exchange open (Xetra for DAX, NYSE/Nasdaq for US indices).',
    };
  }
  return {
    pair,
    morningEat: '06:00–12:00 EAT',
    morningRating: 'GOOD',
    afternoonEat: '12:00–19:00 EAT',
    afternoonRating: 'BEST',
    eveningEat: '19:00–23:00 EAT',
    eveningRating: 'CHOP',
    bestWindowEat: '10:00–17:00 EAT',
    bestUtcRange: [7, 14],
    avoidWindowEat: '00:00–02:00 EAT',
    recommendedTf: '1h / 4h / 1d',
    why: 'Emerging & exotic pairs offer tightest liquidity during local/London bank overlap; watch wide overnight spreads.',
  };
}

export function getPairCurrentSlotRating(pair: string, nowMs: number): {
  slot: 'MORNING' | 'AFTERNOON' | 'EVENING' | 'NIGHT';
  rating: 'BEST' | 'GOOD' | 'CHOP' | 'AVOID';
  eatClock: string;
  advice: string;
} {
  const eatMs = nowMs + 3 * 3600_000;
  const d = new Date(eatMs);
  const eatHour = d.getUTCHours() + d.getUTCMinutes() / 60;
  const eatClock = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} EAT`;
  const w = getPairTradingWindow(pair);
  const spec = getInstrumentSpec(pair);

  // Crypto trades 24/7 with no daily bank rollover trap
  if (spec.is24x7) {
    if (eatHour >= 15 && eatHour < 23) {
      return {
        slot: eatHour < 19 ? 'AFTERNOON' : 'EVENING',
        rating: 'BEST',
        eatClock,
        advice: `24/7 Crypto peak EU/US depth (${w.bestWindowEat}) on ${pair}.`,
      };
    }
    return {
      slot: eatHour >= 6 && eatHour < 12 ? 'MORNING' : eatHour >= 12 && eatHour < 19 ? 'AFTERNOON' : 'NIGHT',
      rating: 'GOOD',
      eatClock,
      advice: `24/7 live Binance feed active on ${pair}. Watch volatility during quieter hours (${w.avoidWindowEat}).`,
    };
  }

  if (eatHour >= 0 && eatHour < 2) {
    return {
      slot: 'NIGHT',
      rating: 'AVOID',
      eatClock,
      advice: `Daily rollover spread spike (00:00–02:00 EAT). Wait for ${w.bestWindowEat}.`,
    };
  }
  if (eatHour >= 6 && eatHour < 12) {
    return {
      slot: 'MORNING',
      rating: w.morningRating,
      eatClock,
      advice:
        w.morningRating === 'BEST' || w.morningRating === 'GOOD'
          ? `Morning session active (${w.morningEat}). Lower noise than late night.`
          : `Morning is typically choppy for ${pair}. Best window is ${w.bestWindowEat}.`,
    };
  }
  if (eatHour >= 12 && eatHour < 19) {
    const inPeak = eatHour >= 15 && eatHour < 19;
    return {
      slot: 'AFTERNOON',
      rating: inPeak ? w.afternoonRating : 'GOOD',
      eatClock,
      advice: inPeak
        ? `Peak low-noise overlap (${w.bestWindowEat}) for ${pair} — tightest spreads of the day.`
        : `Warming into peak session (${w.bestWindowEat}).`,
    };
  }
  if (eatHour >= 19 && eatHour < 23) {
    return {
      slot: 'EVENING',
      rating: w.eveningRating,
      eatClock,
      advice:
        w.eveningRating === 'GOOD' || w.eveningRating === 'BEST'
          ? `Evening window (${w.eveningEat}) still tradable with standard risk limits.`
          : `Evening liquidity fades on ${pair} — avoid chasing late breakouts.`,
    };
  }
  const earlyAsiaOk = pair === 'USD/JPY' || pair === 'AUD/USD' || pair === 'NZD/USD';
  return {
    slot: 'NIGHT',
    rating: earlyAsiaOk && eatHour >= 3 ? 'GOOD' : 'CHOP',
    eatClock,
    advice:
      earlyAsiaOk && eatHour >= 3
        ? `Tokyo/Sydney flow supports ${pair} early morning — watch spreads closely.`
        : `Low-volume overnight hours for ${pair}. Best window is ${w.bestWindowEat}.`,
  };
}

function parseEatRanges(label: string): Array<[number, number]> {
  const cleaned = label.replace(/EAT/gi, '');
  const parts = cleaned.split('&');
  const ranges: Array<[number, number]> = [];
  for (const part of parts) {
    const m = part.match(/(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})/);
    if (!m) continue;
    const startMin = Number(m[1]) * 60 + Number(m[2]);
    let endMin = Number(m[3]) * 60 + Number(m[4]);
    if (endMin <= startMin) endMin += 1440;
    ranges.push([startMin, endMin]);
  }
  return ranges;
}

function fmtMinsShort(mins: number): string {
  const safe = Math.max(0, Math.round(mins));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h <= 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function evalWindowSet(ranges: Array<[number, number]>, nowMin: number): { active: boolean; label: string } {
  if (ranges.length === 0) return { active: false, label: '—' };
  for (const [s, e] of ranges) {
    const check = nowMin < s && e > 1440 ? nowMin + 1440 : nowMin;
    if (check >= s && check < e) {
      return { active: true, label: `${fmtMinsShort(e - check)} left` };
    }
  }
  let soonest = Infinity;
  for (const [s] of ranges) {
    const diff = s >= nowMin ? s - nowMin : 1440 - nowMin + s;
    if (diff < soonest) soonest = diff;
  }
  return { active: false, label: `in ${fmtMinsShort(soonest)}` };
}

export function getSessionWindowCountdown(
  pair: string,
  nowMs: number,
): {
  inBest: boolean;
  bestTimerLabel: string;
  inAvoid: boolean;
  avoidTimerLabel: string;
} {
  const eatMs = nowMs + 3 * 3600_000;
  const d = new Date(eatMs);
  const nowMin = d.getUTCHours() * 60 + d.getUTCMinutes();
  const w = getPairTradingWindow(pair);
  const best = evalWindowSet(parseEatRanges(w.bestWindowEat), nowMin);
  const avoid = evalWindowSet(parseEatRanges(w.avoidWindowEat), nowMin);
  return {
    inBest: best.active,
    bestTimerLabel: best.label,
    inAvoid: avoid.active,
    avoidTimerLabel: avoid.label,
  };
}

export async function fetchGlobalFactors(): Promise<GlobalFactorsPayload> {
  const resp = await fetch('/api/global-factors', { cache: 'no-store' });
  if (!resp.ok) {
    throw new Error(`Global factors feed returned ${resp.status}`);
  }
  return (await resp.json()) as GlobalFactorsPayload;
}

export function evaluatePairMacroFactors(
  pair: string,
  data: GlobalFactorsPayload | null,
): PairMacroEvaluation | null {
  if (!data) return null;
  const spec = getInstrumentSpec(pair);
  const base = spec.base;
  const quote = spec.quote;
  const b = data.benchmarks;
  const votes: MacroFactorVote[] = [];

  // 1. DXY Dollar Index Tide
  const dxy = b.dxy;
  let dxyVote: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  let dxyDetail = 'DXY unavailable';
  if (dxy) {
    const chg = dxy.change24hPct;
    if (base === 'USD') {
      if (chg >= 0.16) dxyVote = 'BUY';
      else if (chg <= -0.16) dxyVote = 'SELL';
      dxyDetail = `DXY ${dxy.price.toFixed(2)} (${chg >= 0 ? '+' : ''}${chg.toFixed(2)}% 24h) → ${base} direct`;
    } else if (quote === 'USD') {
      if (chg >= 0.16) dxyVote = 'SELL';
      else if (chg <= -0.16) dxyVote = 'BUY';
      dxyDetail = `DXY ${dxy.price.toFixed(2)} (${chg >= 0 ? '+' : ''}${chg.toFixed(2)}% 24h) → inverse`;
    } else {
      dxyDetail = `Cross pair (${pair}) · DXY ${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%`;
    }
  }
  votes.push({ id: 'dxy', label: 'DXY Dollar Tide', vote: dxyVote, detail: dxyDetail, isLive: Boolean(dxy) });

  // 2. US 10Y Treasury Yield Impulse
  const us10y = b.us10y;
  let yVote: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  let yDetail = 'US10Y unavailable';
  if (us10y) {
    const bps = data.derived.us10yDeltaBps24h;
    const curve = data.derived.yieldCurveSpreadBps;
    if (pair === 'USD/JPY' || pair === 'USD/CHF') {
      if (bps >= 3) yVote = 'BUY';
      else if (bps <= -3) yVote = 'SELL';
    } else if (
      pair === 'XAU/USD' ||
      pair === 'XAG/USD' ||
      pair === 'EUR/USD' ||
      pair === 'GBP/USD' ||
      pair === 'AUD/USD' ||
      pair === 'NZD/USD' ||
      spec.category === 'crypto' ||
      spec.category === 'indices'
    ) {
      if (bps >= 3) yVote = 'SELL';
      else if (bps <= -3) yVote = 'BUY';
    } else if (pair === 'EUR/JPY' || pair === 'GBP/JPY') {
      if (bps >= 4) yVote = 'BUY';
      else if (bps <= -4) yVote = 'SELL';
    }
    yDetail = `US10Y ${us10y.price.toFixed(2)}% (${bps >= 0 ? '+' : ''}${bps}bp 24h)${curve !== null ? ` · 10Y-3M ${curve >= 0 ? '+' : ''}${curve}bp` : ''}`;
  }
  votes.push({ id: 'yields', label: 'Bond Yields & Curve', vote: yVote, detail: yDetail, isLive: Boolean(us10y) });

  // 3. Global Risk Sentiment (VIX + Equities)
  const vix = b.vix;
  let rVote: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  const regime = data.derived.riskRegime;
  const isRiskOnAsset =
    pair === 'AUD/USD' ||
    pair === 'NZD/USD' ||
    pair === 'EUR/JPY' ||
    pair === 'GBP/JPY' ||
    pair === 'USD/JPY' ||
    pair === 'GBP/USD' ||
    spec.category === 'crypto' ||
    spec.category === 'indices';
  const isSafeHavenMetal = pair === 'XAU/USD' || pair === 'XAG/USD';
  if (regime === 'RISK_ON') {
    if (isRiskOnAsset) rVote = 'BUY';
    else if (isSafeHavenMetal) rVote = 'SELL';
  } else if (regime === 'RISK_OFF') {
    if (isSafeHavenMetal) rVote = 'BUY';
    else if (isRiskOnAsset) rVote = 'SELL';
  }
  const rDetail = vix
    ? `${regime.replace('_', '-')} · VIX ${vix.price.toFixed(1)} (${vix.change24hPct >= 0 ? '+' : ''}${vix.change24hPct.toFixed(1)}%)`
    : `${regime.replace('_', '-')}`;
  votes.push({ id: 'risk', label: 'Risk Mood (VIX/Eq)', vote: rVote, detail: rDetail, isLive: Boolean(vix) });

  // 4. Commodity / Intermarket Driver (Oil → CAD, Copper → AUD, Gold/Silver → XAU, Equities → EUR/JPY)
  let cVote: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  let cDetail = 'No dominant commodity tie';
  let cLive = false;
  if (pair === 'USD/CAD' && b.oil) {
    cLive = true;
    // Rising oil strengthens CAD -> pushes USD/CAD down (SELL)
    if (b.oil.change24hPct >= 0.7) cVote = 'SELL';
    else if (b.oil.change24hPct <= -0.7) cVote = 'BUY';
    cDetail = `WTI Oil $${b.oil.price.toFixed(2)} (${b.oil.change24hPct >= 0 ? '+' : ''}${b.oil.change24hPct.toFixed(2)}%) → inv CAD`;
  } else if (pair === 'AUD/USD' && b.copper) {
    cLive = true;
    if (b.copper.change24hPct >= 0.6) cVote = 'BUY';
    else if (b.copper.change24hPct <= -0.6) cVote = 'SELL';
    cDetail = `Copper $${b.copper.price.toFixed(2)} (${b.copper.change24hPct >= 0 ? '+' : ''}${b.copper.change24hPct.toFixed(2)}%) → AUD`;
  } else if ((pair === 'XAU/USD' || pair === 'XAG/USD') && b.gold) {
    cLive = true;
    if (b.gold.change24hPct >= 0.35) cVote = 'BUY';
    else if (b.gold.change24hPct <= -0.35) cVote = 'SELL';
    const gs = data.derived.goldSilverRatio;
    cDetail = `GC=F $${b.gold.price.toFixed(0)} (${b.gold.change24hPct >= 0 ? '+' : ''}${b.gold.change24hPct.toFixed(2)}%)${gs ? ` · Au/Ag ${gs}` : ''}`;
  } else if ((pair === 'WTI/USD' || pair === 'NG/USD') && b.oil) {
    cLive = true;
    if (b.oil.change24hPct >= 0.5) cVote = 'BUY';
    else if (b.oil.change24hPct <= -0.5) cVote = 'SELL';
    cDetail = `WTI Oil $${b.oil.price.toFixed(2)} (${b.oil.change24hPct >= 0 ? '+' : ''}${b.oil.change24hPct.toFixed(2)}%) → energy`;
  } else if ((pair === 'EUR/USD' || pair === 'EUR/JPY' || pair === 'GER40' || pair === 'EUR/GBP') && b.stoxx50) {
    cLive = true;
    if (b.stoxx50.change24hPct >= 0.45) cVote = 'BUY';
    else if (b.stoxx50.change24hPct <= -0.45) cVote = 'SELL';
    cDetail = `Euro Stoxx ${b.stoxx50.change24hPct >= 0 ? '+' : ''}${b.stoxx50.change24hPct.toFixed(2)}%`;
  } else if ((pair === 'USD/JPY' || pair === 'GBP/JPY') && b.nikkei) {
    cLive = true;
    if (b.nikkei.change24hPct >= 0.5) cVote = 'BUY';
    else if (b.nikkei.change24hPct <= -0.5) cVote = 'SELL';
    cDetail = `Nikkei ${b.nikkei.change24hPct >= 0 ? '+' : ''}${b.nikkei.change24hPct.toFixed(2)}%`;
  } else if (b.oil) {
    cLive = true;
    cDetail = `WTI Oil $${b.oil.price.toFixed(2)} (${b.oil.change24hPct >= 0 ? '+' : ''}${b.oil.change24hPct.toFixed(2)}%)`;
  }
  votes.push({ id: 'commodity', label: 'Intermarket Driver', vote: cVote, detail: cDetail, isLive: cLive });

  // 5. Live Financial News Sentiment (Base vs Quote)
  const baseSent = data.currencySentiment[base];
  const quoteSent = data.currencySentiment[quote];
  const netNewsScore = (baseSent?.score ?? 0) - (quoteSent?.score ?? 0);
  const totalMentions = (baseSent?.count ?? 0) + (quoteSent?.count ?? 0);
  let nVote: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  if (totalMentions >= 1) {
    if (netNewsScore >= 1) nVote = 'BUY';
    else if (netNewsScore <= -1) nVote = 'SELL';
  }
  votes.push({
    id: 'news',
    label: 'Live News Tone',
    vote: nVote,
    detail:
      totalMentions > 0
        ? `Net ${netNewsScore >= 0 ? '+' : ''}${netNewsScore} across ${totalMentions} live headlines`
        : 'Quiet headline tape',
    isLive: data.headlines.length > 0,
  });

  // 6. Central Bank Rate Differential (structural carry tilt for FX pairs)
  const hasBaseRate = Object.prototype.hasOwnProperty.call(POLICY_RATE_REF, base);
  const hasQuoteRate = Object.prototype.hasOwnProperty.call(POLICY_RATE_REF, quote);
  const rBase = POLICY_RATE_REF[base] ?? 0;
  const rQuote = POLICY_RATE_REF[quote] ?? 0;
  const diff = Number((rBase - rQuote).toFixed(2));
  let carryVote: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  if (spec.category === 'forex' && hasBaseRate && hasQuoteRate) {
    if (diff >= 1.0) carryVote = 'BUY';
    else if (diff <= -1.0) carryVote = 'SELL';
  }
  votes.push({
    id: 'carry',
    label: 'Rate Carry Bias',
    vote: carryVote,
    detail:
      spec.category === 'crypto'
        ? `24/7 digital asset (no central bank carry)`
        : !hasBaseRate || !hasQuoteRate
          ? `US ref ${rQuote.toFixed(2)}% (${spec.category})`
          : `${base} ${rBase.toFixed(2)}% vs ${quote} ${rQuote.toFixed(2)}% (${diff >= 0 ? '+' : ''}${diff.toFixed(2)}%)`,
    isLive: false,
  });

  // High-Impact Event Blackout check (±60m around scheduled high-impact news for relevant currencies)
  const relevantCurrencies =
    spec.category === 'forex' || spec.category === 'exotics'
      ? Array.from(new Set([base, quote]))
      : spec.symbol === 'GER40'
        ? ['EUR', 'USD']
        : ['USD'];
  const imminent = data.upcomingHighImpact.find(
    (ev) =>
      relevantCurrencies.includes(ev.currency) &&
      ev.offsetMinutesFromNow >= -25 &&
      ev.offsetMinutesFromNow <= 60,
  ) ?? null;
  const nextEvent =
    data.upcomingHighImpact.find((ev) => relevantCurrencies.includes(ev.currency)) ?? null;

  const buyCount = votes.filter((v) => v.vote === 'BUY').length;
  const sellCount = votes.filter((v) => v.vote === 'SELL').length;
  const netBias: PairMacroEvaluation['netBias'] =
    buyCount >= sellCount + 2 ? 'BULLISH' : sellCount >= buyCount + 2 ? 'BEARISH' : 'MIXED';

  const summary = imminent
    ? `HIGH-IMPACT NEWS WINDOW: ${imminent.eventTitle} (${imminent.currency}) in ${Math.max(0, imminent.offsetMinutesFromNow)}m — avoid market entries.`
    : `${buyCount} bullish vs ${sellCount} bearish world macro drivers (${regime.replace('_', '-')}, DXY ${data.derived.dxyBias.replace('_', ' ')}).`;

  return {
    pair,
    votes,
    buyCount,
    sellCount,
    netBias,
    eventBlackout: {
      blocked: Boolean(imminent),
      reason: imminent
        ? `${imminent.eventTitle} (${imminent.currency}) is ${imminent.offsetMinutesFromNow <= 0 ? 'live right now' : `in ${imminent.offsetMinutesFromNow}m`}.`
        : '',
      nextEvent,
    },
    summary,
    updatedAt: data.updatedAt,
    isLive: data.isLive,
  };
}
