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
