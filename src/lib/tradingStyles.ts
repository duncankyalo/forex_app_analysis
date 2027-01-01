import type { ScalpInterval } from './liveMarket';
import type { ScalpSignalResult } from './scalpEngine';
import type { VolLiqAssessment } from './volatilityLiquidity';

export type TradingStyleId = 'scalping' | 'day' | 'swing' | 'position';
export type StyleReadiness = 'GO' | 'WAIT' | 'AVOID';

export interface TradingStyleSpec {
  id: TradingStyleId;
  label: string;
  shortLabel: string;
  holdingTime: string;
  frequency: string;
  screenTime: string;
  keyCost: string;
  primaryInterval: ScalpInterval;
  chartInterval: '1' | '5' | '15' | '60' | '240' | 'D' | 'W' | 'M';
  altIntervals: ScalpInterval[];
  defaultRiskPct: number;
  maxDailyLossPct: number;
}

export interface TraderStyleStatus {
  id: TradingStyleId;
  readiness: StyleReadiness;
  reason: string;
  signalAction: 'BUY' | 'SELL' | 'WAIT' | null;
}

export const LS_TRADING_STYLE_KEY = 'aitken_trading_style_v1';
export const LS_ACTIVE_PAIR_KEY = 'aitken_active_pair_v1';

export const TRADING_STYLES: TradingStyleSpec[] = [
  {
    id: 'scalping',
    label: 'Scalping',
    shortLabel: 'Scalp',
    holdingTime: 'Seconds to minutes',
    frequency: 'Dozens per day',
    screenTime: 'Constant live focus',
    keyCost: 'Spreads & commissions',
    primaryInterval: '5m',
    chartInterval: '5',
    altIntervals: ['1m', '5m'],
    defaultRiskPct: 0.5,
    maxDailyLossPct: 2.0,
  },
  {
    id: 'day',
    label: 'Day Trading',
    shortLabel: 'Day',
    holdingTime: 'Minutes to hours (same day)',
    frequency: '1 to 10 per day',
    screenTime: 'High (session hours)',
    keyCost: 'Spreads & commissions',
    primaryInterval: '15m',
    chartInterval: '15',
    altIntervals: ['15m', '1h'],
    defaultRiskPct: 1.0,
    maxDailyLossPct: 3.0,
  },
  {
    id: 'swing',
    label: 'Swing Trading',
    shortLabel: 'Swing',
    holdingTime: 'Days to weeks',
    frequency: 'A few per week/month',
    screenTime: 'Low (1–2 hrs/day)',
    keyCost: 'Overnight swap fees',
    primaryInterval: '4h',
    chartInterval: '240',
    altIntervals: ['4h', '1d'],
    defaultRiskPct: 1.5,
    maxDailyLossPct: 4.0,
  },
  {
    id: 'position',
    label: 'Position Trading',
    shortLabel: 'Position',
    holdingTime: 'Months to years',
    frequency: 'A few per year',
    screenTime: 'Very low',
    keyCost: 'Swap fees & capital tie-up',
    primaryInterval: '1wk',
    chartInterval: 'W',
    altIntervals: ['1wk', '1mo'],
    defaultRiskPct: 1.5,
    maxDailyLossPct: 4.0,
  },
];

export function getTradingStyleSpec(id: TradingStyleId): TradingStyleSpec {
  return TRADING_STYLES.find((s) => s.id === id) ?? TRADING_STYLES[1];
}

export function loadSavedTradingStyle(): TradingStyleId {
  try {
    const raw = localStorage.getItem(LS_TRADING_STYLE_KEY);
    if (raw === 'scalping' || raw === 'day' || raw === 'swing' || raw === 'position') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'day';
}

export function saveTradingStyle(id: TradingStyleId): void {
  try {
    localStorage.setItem(LS_TRADING_STYLE_KEY, id);
  } catch {
    // ignore storage errors
  }
}

export function chartIntervalToTradingStyle(
  iv: '1' | '5' | '15' | '60' | '240' | 'D' | 'W' | 'M',
): TradingStyleId {
  if (iv === '1' || iv === '5') return 'scalping';
  if (iv === '15' || iv === '60') return 'day';
  if (iv === '240' || iv === 'D') return 'swing';
  return 'position';
}

export interface MarketClosureState {
  closed: boolean;
  kind: 'OPEN' | 'HOLIDAY' | 'WEEKEND' | 'FEED_CLOSED';
  title: string;
  reason: string;
  badgeLabel: string;
  reopenLabel: string;
  countdownLabel: string;
  desks: { name: string; status: 'CLOSED' | 'HOLIDAY' | 'OPEN' }[];
}

function formatCountdownMs(ms: number): string {
  if (ms <= 0) return 'Opening soon';
  const totalMin = Math.floor(ms / 60_000);
  const d = Math.floor(totalMin / 1440);
  const h = Math.floor((totalMin % 1440) / 60);
  const m = totalMin % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${Math.max(1, m)}m`;
}

function nextInterbankOpenUtc(nowMs: number): Date {
  const cur = new Date(nowMs);
  const day = cur.getUTCDay();
  const month = cur.getUTCMonth(); // 0=Jan, 11=Dec
  const date = cur.getUTCDate();

  // If currently Jan 1 (New Year's Day), reopen next weekday 22:00 UTC or Sunday 21:00 UTC
  if (month === 0 && date === 1) {
    // Fri Jan 1, 2027 -> next open Sun Jan 3, 2027 21:00 UTC (Mon 00:00 EAT)
    const d = new Date(Date.UTC(cur.getUTCFullYear(), month, date, 21, 0, 0));
    const dow = d.getUTCDay();
    if (dow === 5) d.setUTCDate(date + 2);
    else if (dow === 6) d.setUTCDate(date + 1);
    return d;
  }
  if (month === 11 && date === 25) {
    const d = new Date(Date.UTC(cur.getUTCFullYear(), month, date, 21, 0, 0));
    const dow = d.getUTCDay();
    if (dow === 5) d.setUTCDate(date + 2);
    else if (dow === 6) d.setUTCDate(date + 1);
    return d;
  }

  // Standard weekend: next Sunday 21:00 UTC (Mon 00:00 EAT)
  const target = new Date(Date.UTC(cur.getUTCFullYear(), month, date, 21, 0, 0));
  const daysToSun = day === 0 ? 0 : 7 - day;
  target.setUTCDate(date + daysToSun);
  if (target.getTime() <= nowMs) {
    target.setUTCDate(target.getUTCDate() + 1);
  }
  return target;
}

export function getMarketClosureState(
  nowMs: number,
  liveFeedClosed = false,
): MarketClosureState {
  const d = new Date(nowMs);
  const utcDay = d.getUTCDay();
  const utcHour = d.getUTCHours() + d.getUTCMinutes() / 60;
  const month = d.getUTCMonth();
  const date = d.getUTCDate();

  const isNewYear = month === 0 && date === 1;
  const isChristmas = month === 11 && date === 25;
  const isWeekend =
    utcDay === 6 || (utcDay === 0 && utcHour < 21) || (utcDay === 5 && utcHour >= 22);

  if (!isNewYear && !isChristmas && !isWeekend && !liveFeedClosed) {
    return {
      closed: false,
      kind: 'OPEN',
      title: 'Markets Open',
      reason: 'Interbank liquidity active.',
      badgeLabel: 'LIVE',
      reopenLabel: '',
      countdownLabel: '',
      desks: [
        { name: 'London', status: utcHour >= 7 && utcHour < 16 ? 'OPEN' : 'CLOSED' },
        { name: 'New York', status: utcHour >= 12 && utcHour < 21 ? 'OPEN' : 'CLOSED' },
        { name: 'Tokyo', status: utcHour >= 0 && utcHour < 9 ? 'OPEN' : 'CLOSED' },
      ],
    };
  }

  const reopen = nextInterbankOpenUtc(nowMs);
  const reopenEat = new Date(reopen.getTime() + 3 * 3600_000);
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const hh = String(reopenEat.getUTCHours()).padStart(2, '0');
  const mm = String(reopenEat.getUTCMinutes()).padStart(2, '0');
  const reopenLabel = `${dayNames[reopenEat.getUTCDay()]} ${hh}:${mm} EAT`;
  const countdownLabel = formatCountdownMs(reopen.getTime() - nowMs);

  if (isNewYear || isChristmas) {
    const holidayName = isNewYear ? "New Year's Day" : 'Christmas Day';
    return {
      closed: true,
      kind: 'HOLIDAY',
      title: `${holidayName} — Markets Resting`,
      reason:
        'Global banking centers are closed for the public holiday. Live quotes are frozen or illiquid—protect capital and review setups instead of forcing orders.',
      badgeLabel: isNewYear ? 'CLOSED · HOLIDAY' : 'CLOSED · XMAS',
      reopenLabel,
      countdownLabel,
      desks: [
        { name: 'London', status: 'HOLIDAY' },
        { name: 'New York', status: 'HOLIDAY' },
        { name: 'Tokyo', status: 'HOLIDAY' },
      ],
    };
  }

  if (isWeekend) {
    return {
      closed: true,
      kind: 'WEEKEND',
      title: 'Weekend Close — Interbank Offline',
      reason:
        'Global FX desks are closed for the weekend. Avoid orders now—weekend gaps and Sunday open spreads can spike sharply.',
      badgeLabel: 'CLOSED · WEEKEND',
      reopenLabel,
      countdownLabel,
      desks: [
        { name: 'London', status: 'CLOSED' },
        { name: 'New York', status: 'CLOSED' },
        { name: 'Tokyo', status: 'CLOSED' },
      ],
    };
  }

  return {
    closed: true,
    kind: 'FEED_CLOSED',
    title: 'After Hours — Live Feed Paused',
    reason:
      'Price feed indicates the market for this instrument is currently closed or between sessions. Confirm broker hours before entering.',
    badgeLabel: 'MARKET CLOSED',
    reopenLabel,
    countdownLabel,
    desks: [
      { name: 'London', status: 'CLOSED' },
      { name: 'New York', status: 'CLOSED' },
      { name: 'Tokyo', status: 'CLOSED' },
    ],
  };
}

export function evaluateTraderStyleStatuses(params: {
  matrixSignals: Partial<Record<ScalpInterval, ScalpSignalResult>>;
  volLiq: VolLiqAssessment | null;
  sessionQuality?: string;
  marketClosed: boolean;
  newsPaused?: boolean;
}): Record<TradingStyleId, TraderStyleStatus> {
  const { matrixSignals, volLiq, sessionQuality, marketClosed, newsPaused } = params;

  const evalOne = (spec: TradingStyleSpec): TraderStyleStatus => {
    const primarySig = matrixSignals[spec.primaryInterval] ?? null;
    const secondarySig = spec.altIntervals
      .map((iv) => matrixSignals[iv])
      .find((s) => s && s.interval !== spec.primaryInterval) ?? null;
    const action = primarySig?.action ?? secondarySig?.action ?? null;

    if (marketClosed) {
      return {
        id: spec.id,
        readiness: 'AVOID',
        reason: 'Market closed',
        signalAction: action,
      };
    }

    // Scalping & Day trading are highly sensitive to spreads, news & session traps
    const isShortTerm = spec.id === 'scalping' || spec.id === 'day';

    if (isShortTerm && newsPaused) {
      return {
        id: spec.id,
        readiness: 'AVOID',
        reason: 'High-impact news pause',
        signalAction: action,
      };
    }

    if (isShortTerm && volLiq?.verdict === 'AVOID') {
      return {
        id: spec.id,
        readiness: 'AVOID',
        reason: volLiq.headline || 'Spread / whipsaw risk',
        signalAction: action,
      };
    }

    if (spec.id === 'scalping' && (sessionQuality === 'TRAP' || sessionQuality === 'OFF')) {
      return {
        id: spec.id,
        readiness: 'AVOID',
        reason: 'Low liquidity / spread trap',
        signalAction: action,
      };
    }

    if (spec.id === 'day' && sessionQuality === 'TRAP') {
      return {
        id: spec.id,
        readiness: 'WAIT',
        reason: 'Off-peak noisy session',
        signalAction: action,
      };
    }

    if (!primarySig && !secondarySig) {
      return {
        id: spec.id,
        readiness: 'WAIT',
        reason: `Loading ${spec.primaryInterval.toUpperCase()} feed`,
        signalAction: null,
      };
    }

    if (action === 'WAIT') {
      return {
        id: spec.id,
        readiness: 'WAIT',
        reason: `${spec.primaryInterval.toUpperCase()} models neutral`,
        signalAction: 'WAIT',
      };
    }

    // Higher-timeframe alignment check for short-term styles so we avoid counter-trend losses
    if (spec.id === 'scalping') {
      const h1 = matrixSignals['1h']?.action;
      if (h1 && h1 !== 'WAIT' && h1 !== action) {
        return {
          id: spec.id,
          readiness: 'AVOID',
          reason: `Against 1H ${h1} trend`,
          signalAction: action,
        };
      }
      if (volLiq?.verdict === 'WAIT') {
        return {
          id: spec.id,
          readiness: 'WAIT',
          reason: 'Quiet volatility',
          signalAction: action,
        };
      }
      return {
        id: spec.id,
        readiness: 'GO',
        reason: `${spec.primaryInterval.toUpperCase()} ${action} · spread OK`,
        signalAction: action,
      };
    }

    if (spec.id === 'day') {
      const h4 = matrixSignals['4h']?.action;
      if (h4 && h4 !== 'WAIT' && h4 !== action) {
        return {
          id: spec.id,
          readiness: 'WAIT',
          reason: `Against 4H ${h4} bias`,
          signalAction: action,
        };
      }
      if (volLiq?.verdict === 'WAIT') {
        return {
          id: spec.id,
          readiness: 'WAIT',
          reason: 'Wait for session move',
          signalAction: action,
        };
      }
      return {
        id: spec.id,
        readiness: 'GO',
        reason: `${spec.primaryInterval.toUpperCase()} ${action} · aligned`,
        signalAction: action,
      };
    }

    if (spec.id === 'swing') {
      const d1 = matrixSignals['1d']?.action;
      if (d1 && d1 !== 'WAIT' && d1 !== action) {
        return {
          id: spec.id,
          readiness: 'WAIT',
          reason: `4H ${action} vs 1D ${d1}`,
          signalAction: action,
        };
      }
      return {
        id: spec.id,
        readiness: 'GO',
        reason: `${spec.primaryInterval.toUpperCase()} ${action} · check swap`,
        signalAction: action,
      };
    }

    // Position trading
    return {
      id: spec.id,
      readiness: 'GO',
      reason: `${spec.primaryInterval.toUpperCase()} ${action} · macro hold`,
      signalAction: action,
    };
  };

  return {
    scalping: evalOne(TRADING_STYLES[0]),
    day: evalOne(TRADING_STYLES[1]),
    swing: evalOne(TRADING_STYLES[2]),
    position: evalOne(TRADING_STYLES[3]),
  };
}
