import { getInstrumentSpec } from './marketCatalog';
import type { ScalpInterval } from './liveMarket';
import type { ScalpSignalResult } from './scalpEngine';
import { type VolLiqAssessment, assessVolatilityAndLiquidity } from './volatilityLiquidity';

export interface SessionInfo {
  label: string;
  eatWindow: string;
  quality: 'BEST' | 'GOOD' | 'CHOP' | 'TRAP';
  note: string;
}

export interface HtfCheckResult {
  status: 'ALIGNED' | 'MIXED' | 'COUNTER_TREND' | 'UNAVAILABLE';
  anchors: Array<{ interval: ScalpInterval; action: 'BUY' | 'SELL' | 'WAIT' | null }>;
  summary: string;
}

export interface EntryShieldEvaluation {
  verdict: 'CONFIRMED' | 'CAUTION' | 'BLOCKED';
  verdictTitle: string;
  verdictReason: string;
  blockers: string[];
  cautions: string[];
  candleCloseSecondsLeft: number;
  candleDurationSeconds: number;
  inCloseWindow: boolean;
  isChasing: boolean;
  stretchAtr: number;
  pullbackLimitPrice: number;
  confirmStopPrice: number;
  breakEvenPrice: number;
  timeStopMinutes: number;
  timeStopLabel: string;
  htf: HtfCheckResult;
  session: SessionInfo;
  regime: VolLiqAssessment;
  planDirection: 'BUY' | 'SELL';
  isHtfGuided: boolean;
}

const INTERVAL_SECONDS: Record<ScalpInterval, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
  '1wk': 604800,
  '1mo': 2592000,
};

const HTF_ANCHORS: Record<ScalpInterval, ScalpInterval[]> = {
  '1m': ['5m', '15m', '1h'],
  '5m': ['15m', '1h', '4h'],
  '15m': ['1h', '4h', '1d'],
  '1h': ['4h', '1d', '1wk'],
  '4h': ['1d', '1wk'],
  '1d': ['1wk', '1mo'],
  '1wk': ['1mo'],
  '1mo': [],
};

export function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  if (s < 3600) {
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  if (s < 86400) {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return `${h}h ${String(m).padStart(2, '0')}m`;
  }
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  return `${d}d ${h}h`;
}

export function getCandleCloseCountdown(interval: ScalpInterval, nowMs: number): {
  secondsLeft: number;
  durationSeconds: number;
  inCloseWindow: boolean;
} {
  const durationSeconds = INTERVAL_SECONDS[interval];
  const nowSec = Math.floor(nowMs / 1000);
  const elapsed = nowSec % durationSeconds;
  const secondsLeft = durationSeconds - elapsed;
  // Final 15% of the candle (min 20s, max 10 min on intraday) is the confirmation window before close
  const windowSec =
    interval === '1d' || interval === '1wk' || interval === '1mo'
      ? Math.round(durationSeconds * 0.1)
      : Math.min(600, Math.max(20, Math.round(durationSeconds * 0.15)));
  return {
    secondsLeft,
    durationSeconds,
    inCloseWindow: secondsLeft <= windowSec,
  };
}

export function evaluateMarketSession(
  nowMs: number,
  marketClosed: boolean,
  is24x7 = false,
): SessionInfo {
  const d = new Date(nowMs);
  const utcDay = d.getUTCDay(); // 0=Sun, 6=Sat
  const utcHour = d.getUTCHours() + d.getUTCMinutes() / 60;

  if (is24x7) {
    if (utcHour >= 12 && utcHour < 20) {
      return {
        label: '24/7 Crypto · EU/US Peak',
        eatWindow: '15:00–23:00 EAT',
        quality: 'BEST',
        note: 'Crypto never closes. Highest order-book depth and tightest spreads occur during EU/US overlap.',
      };
    }
    return {
      label: '24/7 Crypto · Live Session',
      eatWindow: 'Open 24/7 (incl. weekends)',
      quality: 'GOOD',
      note: 'Real-time 24/7 Binance liquidity active with no weekend or bank rollover closure.',
    };
  }

  if (marketClosed || utcDay === 6 || (utcDay === 0 && utcHour < 21) || (utcDay === 5 && utcHour >= 22)) {
    return {
      label: 'Market Closed / Weekend',
      eatWindow: 'Opens Sun ~00:00 EAT',
      quality: 'TRAP',
      note: 'Do not place orders — quotes are frozen or spreads spike dramatically on reopen.',
    };
  }
  if (utcHour >= 21 && utcHour < 23) {
    return {
      label: 'Daily Rollover Window',
      eatWindow: '00:00–02:00 EAT',
      quality: 'TRAP',
      note: 'Bank rollover widens Standard account spreads heavily (e.g. 8–15p on Gold). Skip entries.',
    };
  }
  if (utcHour >= 12 && utcHour < 16) {
    return {
      label: 'London–NY Overlap',
      eatWindow: '15:00–19:00 EAT',
      quality: 'BEST',
      note: 'Highest volume and tightest Standard spreads of the day. Best window for clean signals.',
    };
  }
  if ((utcHour >= 7 && utcHour < 12) || (utcHour >= 16 && utcHour < 20)) {
    return {
      label: utcHour < 12 ? 'London Active Session' : 'New York Active Session',
      eatWindow: utcHour < 12 ? '10:00–15:00 EAT' : '19:00–23:00 EAT',
      quality: 'GOOD',
      note: 'Solid liquidity with normal Standard spreads.',
    };
  }
  return {
    label: 'Asian / Low-Volume Session',
    eatWindow: '02:00–10:00 EAT',
    quality: 'CHOP',
    note: 'Slower movement increases fakeouts and spread drag on 5m–15m trades. Prefer Limit entries or wait.',
  };
}

export function evaluateHtfAlignment(
  interval: ScalpInterval,
  action: 'BUY' | 'SELL' | 'WAIT',
  matrixSignals: Partial<Record<ScalpInterval, ScalpSignalResult>>,
): HtfCheckResult {
  const anchorIds = HTF_ANCHORS[interval];
  if (anchorIds.length === 0) {
    return {
      status: 'UNAVAILABLE',
      anchors: [],
      summary: 'Macro top timeframe — no higher anchor above 1M.',
    };
  }
  const anchors = anchorIds.map((id) => ({
    interval: id,
    action: matrixSignals[id]?.action ?? null,
  }));
  const loaded = anchors.filter((a) => a.action !== null);
  if (loaded.length === 0 || action === 'WAIT') {
    return {
      status: 'MIXED',
      anchors,
      summary:
        action === 'WAIT'
          ? 'Active timeframe is flat (WAIT) — check higher trend before planning.'
          : 'Loading higher-timeframe anchors...',
    };
  }

  const opposing = loaded.filter(
    (a) => (action === 'BUY' && a.action === 'SELL') || (action === 'SELL' && a.action === 'BUY'),
  );
  const matching = loaded.filter((a) => a.action === action);

  if (opposing.length > 0) {
    const oppList = opposing.map((a) => `${a.interval.toUpperCase()} ${a.action}`).join(', ');
    return {
      status: 'COUNTER_TREND',
      anchors,
      summary: `Counter-trend trap: ${interval.toUpperCase()} ${action} fights ${oppList}. Skip or wait for pullback.`,
    };
  }
  if (matching.length >= 1 && matching.length >= Math.ceil(loaded.length / 2)) {
    const matchList = matching.map((a) => `${a.interval.toUpperCase()} ${a.action}`).join(', ');
    return {
      status: 'ALIGNED',
      anchors,
      summary: `Higher trend supports ${action} (${matchList}).`,
    };
  }
  return {
    status: 'MIXED',
    anchors,
    summary: `Higher timeframes are mostly neutral/WAIT — use smaller size or a Limit pullback.`,
  };
}

export function evaluateEntryShield(params: {
  pair: string;
  interval: ScalpInterval;
  signal: ScalpSignalResult;
  matrixSignals: Partial<Record<ScalpInterval, ScalpSignalResult>>;
  nowMs: number;
  marketClosed: boolean;
  stabilitySeconds: number;
  requiredStabilitySeconds: number;
  cooldownSecondsLeft: number;
  liveSpreadPips?: number | null;
}): EntryShieldEvaluation {
  const {
    pair,
    interval,
    signal,
    matrixSignals,
    nowMs,
    marketClosed,
    stabilitySeconds,
    requiredStabilitySeconds,
    cooldownSecondsLeft,
    liveSpreadPips,
  } = params;

  const spec = getInstrumentSpec(pair);
  const countdown = getCandleCloseCountdown(interval, nowMs);
  const session = evaluateMarketSession(nowMs, marketClosed, spec.is24x7);
  const regime = assessVolatilityAndLiquidity({
    pair,
    signal,
    session,
    marketClosed,
    liveSpreadPips,
  });
  const htf = evaluateHtfAlignment(interval, signal.action, matrixSignals);

  const atrPrice = Math.max(signal.atrPips * spec.pipSize, spec.pipSize * 2);
  const stretchAtr = Number((Math.abs(signal.entryPrice - signal.emaFast) / atrPrice).toFixed(2));
  const isChasing =
    stretchAtr >= 0.85 || Math.abs(signal.zScore) >= 1.55 || (signal.action === 'BUY' && signal.rsi7 >= 68) || (signal.action === 'SELL' && signal.rsi7 <= 32);

  // Compute smart pending order alternatives using live interbank spread when available
  const effectiveSpreadPips = regime.effectiveSpreadPips;
  const spreadPrice = effectiveSpreadPips * spec.pipSize;
  const effectiveSpreadToTargetPct = Math.round((effectiveSpreadPips / Math.max(0.5, signal.tpPips)) * 100);
  // Derive planning direction honestly:
  // If active signal is BUY/SELL, use it. If WAIT, follow HTF anchor majority so levels don't point backward against 4H/1D trend.
  let planDirection: 'BUY' | 'SELL' = signal.action === 'SELL' ? 'SELL' : 'BUY';
  let isHtfGuided = false;
  if (signal.action === 'WAIT') {
    const htfBuy = htf.anchors.filter((a) => a.action === 'BUY').length;
    const htfSell = htf.anchors.filter((a) => a.action === 'SELL').length;
    if (htfSell > htfBuy) {
      planDirection = 'SELL';
      isHtfGuided = true;
    } else if (htfBuy > htfSell) {
      planDirection = 'BUY';
      isHtfGuided = true;
    } else {
      planDirection = signal.sellVotes > signal.buyVotes ? 'SELL' : 'BUY';
    }
  }
  const dirSign = planDirection === 'SELL' ? -1 : 1;
  const pullbackTarget =
    planDirection === 'SELL'
      ? Math.max(signal.entryPrice, signal.emaFast)
      : Math.min(signal.entryPrice, signal.emaFast);
  const pullbackOffset = Math.max(atrPrice * 0.25, spreadPrice * 1.1);
  const pullbackLimitPrice = Number(
    (planDirection === 'SELL'
      ? Math.max(pullbackTarget, signal.entryPrice + pullbackOffset * 0.6)
      : Math.min(pullbackTarget, signal.entryPrice - pullbackOffset * 0.6)
    ).toFixed(spec.decimals),
  );

  // Confirmation stop proves momentum broke through instead of fading immediately
  const confirmStopPrice = Number(
    (signal.entryPrice + dirSign * Math.max(atrPrice * 0.22, spreadPrice * 1.2)).toFixed(spec.decimals),
  );

  // Break-even trigger = clear spread + modest cushion so winners don't reverse into losses
  const breakEvenPrice = Number(
    (signal.entryPrice + dirSign * (spreadPrice * 2 + atrPrice * 0.45)).toFixed(spec.decimals),
  );

  // Time-stop: exit if trade stalls for ~3 bars without clearing spread
  const barMinutes = Math.max(1, Math.round(INTERVAL_SECONDS[interval] / 60));
  const timeStopMinutes = barMinutes * 3;
  const timeStopLabel =
    timeStopMinutes < 60
      ? `${timeStopMinutes} min`
      : timeStopMinutes < 1440
        ? `${(timeStopMinutes / 60).toFixed(timeStopMinutes % 60 === 0 ? 0 : 1)} hrs`
        : `${Math.round(timeStopMinutes / 1440)} days`;

  const blockers: string[] = [];
  const cautions: string[] = [];

  if (cooldownSecondsLeft > 0) {
    blockers.push(`Loss cooldown active (${formatCountdown(cooldownSecondsLeft)} left) — step away.`);
  }
  if (session.quality === 'TRAP') {
    blockers.push(`${session.label}: spreads/whipsaws are elevated.`);
  }
  if (regime.spreadSpike) {
    blockers.push(`Live spread spiked to ${regime.effectiveSpreadPips}p (${regime.spreadRatio.toFixed(1)}× typical) — thin liquidity.`);
  }
  if (regime.liquidity === 'LOW' && (regime.volatility === 'HIGH' || regime.volatility === 'EXTREME')) {
    blockers.push(`Low liquidity + ${regime.volatility.toLowerCase()} volatility (${regime.regimeTag}) — whipsaw trap.`);
  }
  if (signal.action === 'WAIT') {
    blockers.push('Signal is WAIT (mixed models or spread/GARCH gate active).');
  }
  if (htf.status === 'COUNTER_TREND') {
    blockers.push(htf.summary);
  }
  if (effectiveSpreadToTargetPct >= 25) {
    blockers.push(`Spread eats ${effectiveSpreadToTargetPct}% of target (${effectiveSpreadPips}p live/std).`);
  }
  if (signal.backtest.totalSignals >= 8 && signal.backtest.hitRatePct < 45) {
    blockers.push(`Recent net-of-spread hit rate is weak (${signal.backtest.hitRatePct}%).`);
  }

  if (signal.action !== 'WAIT') {
    if (!countdown.inCloseWindow) {
      cautions.push(`Candle still forming — wait ${formatCountdown(countdown.secondsLeft)} for close so signal doesn't repaint.`);
    }
    if (stabilitySeconds < requiredStabilitySeconds) {
      cautions.push(`Signal only held ${stabilitySeconds}s / ${requiredStabilitySeconds}s — wait to confirm stability.`);
    }
    if (isChasing) {
      cautions.push(`Price is stretched (${stretchAtr.toFixed(2)}× ATR from EMA, Z=${signal.zScore.toFixed(2)}) — use a Limit pullback, not Market.`);
    }
    if (htf.status === 'MIXED') {
      cautions.push('Higher timeframes are mixed/WAIT — reduce size by half.');
    }
    if (regime.volatility === 'EXTREME') {
      cautions.push(`Extreme volatility (${regime.volPercentile}th pct) — wait for cool-down & cut size to ${regime.sizeHint}.`);
    } else if (regime.volatility === 'LOW') {
      cautions.push(`Low volatility compression (${regime.volRatio.toFixed(2)}× norm) — avoid breakout chasing; Limit/range only.`);
    }
    if (session.quality === 'CHOP' && regime.liquidity === 'LOW') {
      cautions.push('Low-volume Asian hours — higher fakeout risk.');
    }
  }

  let verdict: EntryShieldEvaluation['verdict'] = 'CONFIRMED';
  let verdictTitle = 'ENTRY WINDOW CONFIRMED';
  let verdictReason =
    'Higher timeframe, candle close, stability timer, session liquidity, and Standard spread checks all cleared. Still set a hard Stop Loss on your live account.';

  if (blockers.length > 0) {
    verdict = 'BLOCKED';
    verdictTitle = 'DO NOT ENTER — SHIELD BLOCKED';
    verdictReason = blockers[0];
  } else if (cautions.length > 0) {
    verdict = 'CAUTION';
    verdictTitle = 'WAIT / LIMIT PULLBACK ONLY';
    verdictReason = cautions[0];
  }

  return {
    verdict,
    verdictTitle,
    verdictReason,
    blockers,
    cautions,
    candleCloseSecondsLeft: countdown.secondsLeft,
    candleDurationSeconds: countdown.durationSeconds,
    inCloseWindow: countdown.inCloseWindow,
    isChasing,
    stretchAtr,
    pullbackLimitPrice,
    confirmStopPrice,
    breakEvenPrice,
    timeStopMinutes,
    timeStopLabel,
    htf,
    session,
    regime,
    planDirection,
    isHtfGuided,
  };
}
