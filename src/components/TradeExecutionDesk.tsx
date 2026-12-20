import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Minus,
  OctagonX,
  Plus,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Timer,
} from 'lucide-react';
import type {
  AccountCurrency,
  Direction,
  ForexPair,
  HorizonAllocation,
} from '../types/trading';
import {
  PAIR_SPECS,
  formatMoney,
  formatPrice,
} from '../lib/forexMath';
import type { CombinedSignalAlert } from '../lib/signalEngine';
import { PepperstonePanel } from './PepperstonePanel';

export type TradeDurationId = 'seconds' | 'minutes' | 'hours' | 'weeks' | 'months';

export interface ActiveGuardedTrade {
  id: string;
  pair: ForexPair;
  direction: Direction;
  brokerName: 'Pepperstone' | 'Exness';
  durationId: TradeDurationId;
  durationLabel: string;
  lots: number;
  entryPrice: number;
  currentPrice: number;
  stopLoss: number;
  takeProfit: number;
  maxLossCap: number;
  autoKillOnTimer: boolean;
  autoKillOnNews: boolean;
  openedAtMs: number;
  expiresAtMs: number;
  floatingPnl: number;
}

export interface ClosedGuardedTradeResult {
  pair: ForexPair;
  direction: Direction;
  brokerName: 'Pepperstone' | 'Exness';
  durationLabel: string;
  lots: number;
  entryPrice: number;
  exitPrice: number;
  stopLoss: number;
  takeProfit: number;
  pnl: number;
  rMultiple: number;
  reason: string;
}

interface BrokerStatusPayload {
  mode: string;
  activeFeed: string;
  providers: {
    publicFx: boolean;
    twelveData: boolean;
    oanda: boolean;
    oandaEnv: string;
    ctrader: boolean;
  };
  executionConnected: boolean;
}

interface TradeExecutionDeskProps {
  accessToken: string | null;
  baseCurrency: AccountCurrency;
  defaultBalance: number;
  signalPair: ForexPair;
  signalAlert: CombinedSignalAlert;
  horizons: HorizonAllocation[];
  nowUtc: Date;
  onRecordClosedPaperTrade: (result: ClosedGuardedTradeResult) => void;
}

const BROKER_OPTIONS = [
  {
    id: 'Pepperstone' as const,
    label: 'Pepperstone',
    license: 'CMA #128',
    spreadNote: 'Razor ~0.1–0.4 pips (MT5 / cTrader)',
    url: 'https://pepperstone.com/en-ke/',
  },
  {
    id: 'Exness' as const,
    label: 'Exness',
    license: 'CMA #162',
    spreadNote: 'Raw ~0.0–0.3 pips (Exness Terminal / MT5)',
    url: 'https://www.exness.com/',
  },
];

const DURATION_OPTIONS: {
  id: TradeDurationId;
  label: string;
  code: string;
  hint: string;
  slMult: number;
  rr: number;
  defaultSeconds: number;
  stepOptions: { label: string; seconds: number }[];
}[] = [
  {
    id: 'seconds',
    label: 'Seconds',
    code: 'S30',
    hint: 'Ultra-short scalp (spread warning)',
    slMult: 0.35,
    rr: 1.5,
    defaultSeconds: 30,
    stepOptions: [
      { label: '15s', seconds: 15 },
      { label: '30s', seconds: 30 },
      { label: '45s', seconds: 45 },
      { label: '60s', seconds: 60 },
    ],
  },
  {
    id: 'minutes',
    label: 'Minutes',
    code: 'M15',
    hint: 'Intraday scalp window',
    slMult: 0.65,
    rr: 1.8,
    defaultSeconds: 15 * 60,
    stepOptions: [
      { label: '5m', seconds: 5 * 60 },
      { label: '15m', seconds: 15 * 60 },
      { label: '30m', seconds: 30 * 60 },
    ],
  },
  {
    id: 'hours',
    label: 'Hours',
    code: 'H4',
    hint: 'Session swing setup',
    slMult: 1.0,
    rr: 2.1,
    defaultSeconds: 4 * 3600,
    stepOptions: [
      { label: '1h', seconds: 3600 },
      { label: '4h', seconds: 4 * 3600 },
      { label: '12h', seconds: 12 * 3600 },
    ],
  },
  {
    id: 'weeks',
    label: 'Weeks',
    code: 'W1',
    hint: 'Multi-day swing hold',
    slMult: 2.4,
    rr: 2.2,
    defaultSeconds: 7 * 86400,
    stepOptions: [
      { label: '1w', seconds: 7 * 86400 },
      { label: '2w', seconds: 14 * 86400 },
      { label: '3w', seconds: 21 * 86400 },
    ],
  },
  {
    id: 'months',
    label: 'Months',
    code: 'MN',
    hint: 'Macro position hold',
    slMult: 4.2,
    rr: 2.4,
    defaultSeconds: 30 * 86400,
    stepOptions: [
      { label: '1mo', seconds: 30 * 86400 },
      { label: '2mo', seconds: 60 * 86400 },
      { label: '3mo', seconds: 90 * 86400 },
    ],
  },
];

const LS_OPEN_TRADES_KEY = 'aitken_open_guarded_trades_v1';

function loadSavedOpenTrades(): ActiveGuardedTrade[] {
  try {
    const raw = localStorage.getItem(LS_OPEN_TRADES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as ActiveGuardedTrade[]) : [];
  } catch {
    return [];
  }
}

function formatRemaining(msLeft: number): string {
  const sec = Math.max(0, Math.ceil(msLeft / 1000));
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}m ${String(s).padStart(2, '0')}s`;
  }
  if (sec < 86400) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return `${h}h ${m}m`;
  }
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  return `${d}d ${h}h`;
}

function pipValuePerStandardLot(pair: ForexPair): number {
  if (pair === 'XAU/USD') return 10;
  if (pair.includes('JPY')) return 7;
  return 10;
}

export function TradeExecutionDesk({
  accessToken,
  baseCurrency,
  defaultBalance,
  signalPair,
  signalAlert,
  horizons,
  nowUtc,
  onRecordClosedPaperTrade,
}: TradeExecutionDeskProps) {
  const [selectedBroker, setSelectedBroker] = useState<'Pepperstone' | 'Exness'>('Pepperstone');
  const [selectedDuration, setSelectedDuration] = useState<TradeDurationId>('minutes');
  const [selectedSeconds, setSelectedSeconds] = useState<number>(15 * 60);
  const [orderSide, setOrderSide] = useState<Direction>(signalAlert.action === 'SELL' ? 'SELL' : 'BUY');
  const [customLots, setCustomLots] = useState<number>(Math.max(0.01, signalAlert.suggestedLots || 0.1));
  const [copiedTicket, setCopiedTicket] = useState(false);

  // Kill-switch protection rules
  const [maxLossPct, setMaxLossPct] = useState<number>(1.0);
  const [autoKillOnTimer, setAutoKillOnTimer] = useState<boolean>(true);
  const [autoKillOnNews, setAutoKillOnNews] = useState<boolean>(true);

  const [openTrades, setOpenTrades] = useState<ActiveGuardedTrade[]>(() => loadSavedOpenTrades());
  const [killNotice, setKillNotice] = useState<string>('');
  const [tickNow, setTickNow] = useState<number>(() => Date.now());
  const [brokerStatus, setBrokerStatus] = useState<BrokerStatusPayload | null>(null);

  const closeCallbackRef = useRef(onRecordClosedPaperTrade);
  closeCallbackRef.current = onRecordClosedPaperTrade;

  const activeBroker = BROKER_OPTIONS.find((b) => b.id === selectedBroker) ?? BROKER_OPTIONS[0];
  const activeDuration = DURATION_OPTIONS.find((d) => d.id === selectedDuration) ?? DURATION_OPTIONS[1];

  // Fetch read-only broker feed status once
  useEffect(() => {
    let active = true;
    fetch('/api/broker/status', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: BrokerStatusPayload | null) => {
        if (active && d) setBrokerStatus(d);
      })
      .catch(() => {
        // non-blocking status fetch
      });
    return () => {
      active = false;
    };
  }, []);

  // Persist open guarded paper positions locally
  useEffect(() => {
    try {
      localStorage.setItem(LS_OPEN_TRADES_KEY, JSON.stringify(openTrades.slice(0, 20)));
    } catch {
      // ignore storage quota errors
    }
  }, [openTrades]);

  // Sync default duration timer when switching horizon tab
  useEffect(() => {
    setSelectedSeconds(activeDuration.defaultSeconds);
  }, [activeDuration.id, activeDuration.defaultSeconds]);

  // Sync default lots with selected horizon budget
  useEffect(() => {
    const matched = horizons.find((h) => h.id === selectedDuration);
    const scale = selectedDuration === 'seconds' ? 0.35 : 1;
    const nextLot =
      matched && matched.suggestedLots > 0
        ? matched.suggestedLots
        : Math.max(0.01, (signalAlert.suggestedLots || 0.1) * scale);
    setCustomLots(Number(Math.max(0.01, nextLot).toFixed(2)));
  }, [signalPair, selectedDuration, signalAlert.suggestedLots, horizons]);

  useEffect(() => {
    if (signalAlert.action === 'BUY' || signalAlert.action === 'SELL') {
      setOrderSide(signalAlert.action);
    }
  }, [signalAlert.action, signalPair]);

  const ticketMetrics = useMemo(() => {
    const spec = PAIR_SPECS[signalPair];
    const baseSlPips = signalPair === 'XAU/USD' ? 45 : signalPair.includes('JPY') ? 24 : 18;
    const slPips = Math.max(3, Math.round(baseSlPips * activeDuration.slMult));
    const tpPips = Math.max(5, Math.round(slPips * activeDuration.rr));
    const slDist = slPips * spec.pipSize;
    const tpDist = tpPips * spec.pipSize;
    const stopLoss = Number(
      (orderSide === 'SELL' ? signalAlert.entryPrice + slDist : signalAlert.entryPrice - slDist).toFixed(spec.decimals),
    );
    const takeProfit = Number(
      (orderSide === 'SELL' ? signalAlert.entryPrice - tpDist : signalAlert.entryPrice + tpDist).toFixed(spec.decimals),
    );
    const maxLossCap = Number(Math.max(1, defaultBalance * (maxLossPct / 100)).toFixed(2));
    const pipVal = pipValuePerStandardLot(signalPair) * customLots;
    const slDollarRisk = Number((slPips * pipVal).toFixed(2));
    const estRiskPct = defaultBalance > 0 ? (slDollarRisk / defaultBalance) * 100 : 0;
    const maxSliderLots = Number(Math.max(0.5, (signalAlert.suggestedLots || 0.1) * 3.5, customLots + 0.1).toFixed(2));

    return {
      slPips,
      tpPips,
      stopLoss,
      takeProfit,
      maxLossCap,
      slDollarRisk,
      estRiskPct,
      maxSliderLots,
    };
  }, [signalPair, activeDuration, orderSide, signalAlert, customLots, defaultBalance, maxLossPct]);

  const flashNotice = (msg: string) => {
    setKillNotice(msg);
    window.setTimeout(() => setKillNotice(''), 4000);
  };

  // Monitor open guarded paper positions every second (stops automatically when none are open)
  useEffect(() => {
    if (openTrades.length === 0) return;

    const interval = window.setInterval(() => {
      if (document.hidden) return;
      const now = Date.now();
      setTickNow(now);

      setOpenTrades((prev) => {
        if (prev.length === 0) return prev;
        const survivors: ActiveGuardedTrade[] = [];
        const closedNow: ClosedGuardedTradeResult[] = [];

        for (const t of prev) {
          const spec = PAIR_SPECS[t.pair];
          const pipVal = pipValuePerStandardLot(t.pair) * t.lots;
          // Small paper micro-drift around entry so user can observe SL, TP, and Max-Loss Kill live
          const driftPips = (Math.random() - 0.505) * (t.durationId === 'seconds' ? 1.8 : 1.1);
          const nextPrice = Number(
            Math.max(spec.pipSize * 10, t.currentPrice + driftPips * spec.pipSize).toFixed(spec.decimals),
          );
          const signedPips =
            ((nextPrice - t.entryPrice) / spec.pipSize) * (t.direction === 'BUY' ? 1 : -1);
          const floatingPnl = Number((signedPips * pipVal).toFixed(2));
          const initialRisk = Math.max(
            1,
            Math.abs((t.entryPrice - t.stopLoss) / spec.pipSize) * pipVal,
          );

          let exitReason: string | null = null;
          let exitPrice = nextPrice;
          let finalPnl = floatingPnl;

          if (
            (t.direction === 'BUY' && nextPrice <= t.stopLoss) ||
            (t.direction === 'SELL' && nextPrice >= t.stopLoss)
          ) {
            exitReason = 'Auto-killed: Hard Stop-Loss hit';
            exitPrice = t.stopLoss;
            finalPnl = -Number(initialRisk.toFixed(2));
          } else if (floatingPnl <= -Math.abs(t.maxLossCap)) {
            exitReason = `Auto-killed: Max loss cap (-${t.maxLossCap.toFixed(2)}) reached`;
            finalPnl = -Math.abs(t.maxLossCap);
          } else if (
            (t.direction === 'BUY' && nextPrice >= t.takeProfit) ||
            (t.direction === 'SELL' && nextPrice <= t.takeProfit)
          ) {
            exitReason = 'Closed at Take-Profit target';
            exitPrice = t.takeProfit;
            finalPnl = Number(
              (Math.abs((t.takeProfit - t.entryPrice) / spec.pipSize) * pipVal).toFixed(2),
            );
          } else if (t.autoKillOnTimer && now >= t.expiresAtMs) {
            exitReason = `Auto-killed: ${t.durationLabel} timer expired`;
          } else if (t.autoKillOnNews && signalAlert.newsPaused && t.pair === signalPair) {
            exitReason = 'Auto-killed: High-impact news protection';
          }

          if (exitReason) {
            closedNow.push({
              pair: t.pair,
              direction: t.direction,
              brokerName: t.brokerName,
              durationLabel: t.durationLabel,
              lots: t.lots,
              entryPrice: t.entryPrice,
              exitPrice,
              stopLoss: t.stopLoss,
              takeProfit: t.takeProfit,
              pnl: finalPnl,
              rMultiple: Number((finalPnl / initialRisk).toFixed(2)),
              reason: exitReason,
            });
          } else {
            survivors.push({ ...t, currentPrice: nextPrice, floatingPnl });
          }
        }

        if (closedNow.length > 0) {
          closedNow.forEach((c) => closeCallbackRef.current(c));
          const latest = closedNow[0];
          window.setTimeout(() => {
            setKillNotice(`${latest.pair} ${latest.direction} — ${latest.reason}`);
          }, 0);
        }
        return survivors;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [openTrades.length, signalAlert.newsPaused, signalPair]);

  const handleOpenGuardedTrade = (side: Direction) => {
    const now = Date.now();
    const spec = PAIR_SPECS[signalPair];
    const slDist = ticketMetrics.slPips * spec.pipSize;
    const tpDist = ticketMetrics.tpPips * spec.pipSize;
    const stopLoss = Number(
      (side === 'SELL' ? signalAlert.entryPrice + slDist : signalAlert.entryPrice - slDist).toFixed(spec.decimals),
    );
    const takeProfit = Number(
      (side === 'SELL' ? signalAlert.entryPrice - tpDist : signalAlert.entryPrice + tpDist).toFixed(spec.decimals),
    );
    const chosenStep =
      activeDuration.stepOptions.find((s) => s.seconds === selectedSeconds)?.label ??
      activeDuration.code;
    const trade: ActiveGuardedTrade = {
      id: `guard-${now}-${Math.random().toString(36).slice(2, 7)}`,
      pair: signalPair,
      direction: side,
      brokerName: selectedBroker,
      durationId: selectedDuration,
      durationLabel: `${activeDuration.label} (${chosenStep})`,
      lots: customLots,
      entryPrice: signalAlert.entryPrice,
      currentPrice: signalAlert.entryPrice,
      stopLoss,
      takeProfit,
      maxLossCap: ticketMetrics.maxLossCap,
      autoKillOnTimer,
      autoKillOnNews,
      openedAtMs: now,
      expiresAtMs: now + selectedSeconds * 1000,
      floatingPnl: 0,
    };
    setOpenTrades((prev) => [trade, ...prev.slice(0, 9)]);
    setTickNow(now);
    flashNotice(
      `Opened paper ${side} ${signalPair} (${chosenStep}) with kill guard at -${formatMoney(ticketMetrics.maxLossCap, baseCurrency)}`,
    );
  };

  const handleKillSingle = (id: string) => {
    const found = openTrades.find((t) => t.id === id);
    if (!found) return;
    const pipVal = pipValuePerStandardLot(found.pair) * found.lots;
    const spec = PAIR_SPECS[found.pair];
    const initialRisk = Math.max(
      1,
      Math.abs((found.entryPrice - found.stopLoss) / spec.pipSize) * pipVal,
    );
    closeCallbackRef.current({
      pair: found.pair,
      direction: found.direction,
      brokerName: found.brokerName,
      durationLabel: found.durationLabel,
      lots: found.lots,
      entryPrice: found.entryPrice,
      exitPrice: found.currentPrice,
      stopLoss: found.stopLoss,
      takeProfit: found.takeProfit,
      pnl: found.floatingPnl,
      rMultiple: Number((found.floatingPnl / initialRisk).toFixed(2)),
      reason: 'Killed manually to protect balance',
    });
    setOpenTrades((prev) => prev.filter((t) => t.id !== id));
    flashNotice(`Killed ${found.pair} ${found.direction} manually (${formatMoney(found.floatingPnl, baseCurrency, true)})`);
  };

  const handleKillAll = () => {
    if (openTrades.length === 0) return;
    const count = openTrades.length;
    openTrades.forEach((found) => {
      const pipVal = pipValuePerStandardLot(found.pair) * found.lots;
      const spec = PAIR_SPECS[found.pair];
      const initialRisk = Math.max(
        1,
        Math.abs((found.entryPrice - found.stopLoss) / spec.pipSize) * pipVal,
      );
      closeCallbackRef.current({
        pair: found.pair,
        direction: found.direction,
        brokerName: found.brokerName,
        durationLabel: found.durationLabel,
        lots: found.lots,
        entryPrice: found.entryPrice,
        exitPrice: found.currentPrice,
        stopLoss: found.stopLoss,
        takeProfit: found.takeProfit,
        pnl: found.floatingPnl,
        rMultiple: Number((found.floatingPnl / initialRisk).toFixed(2)),
        reason: 'Emergency KILL ALL triggered',
      });
    });
    setOpenTrades([]);
    flashNotice(`Emergency KILL ALL closed ${count} open paper trade${count === 1 ? '' : 's'}.`);
  };

  const stepLots = (delta: number) => {
    setCustomLots((prev) => Math.min(50, Math.max(0.01, Number((prev + delta).toFixed(2)))));
  };

  const chosenStepLabel =
    activeDuration.stepOptions.find((s) => s.seconds === selectedSeconds)?.label ?? activeDuration.code;

  const handleCopyTicket = async () => {
    const text = [
      `${activeBroker.label} Protected Order Ticket (Aitken Trade)`,
      `Pair: ${signalPair} | Action: ${orderSide}`,
      `Duration: ${activeDuration.label} (${chosenStepLabel}) | Time: ${nowUtc.toISOString().slice(0, 16).replace('T', ' ')} UTC`,
      `Lots: ${customLots.toFixed(2)} | Entry Ref: ${formatPrice(signalAlert.entryPrice, signalPair)}`,
      `Hard Stop Loss: ${formatPrice(ticketMetrics.stopLoss, signalPair)} (${ticketMetrics.slPips} pips)`,
      `Take Profit: ${formatPrice(ticketMetrics.takeProfit, signalPair)} (${ticketMetrics.tpPips} pips)`,
      `Kill Rule: Close manually if loss hits -${formatMoney(ticketMetrics.maxLossCap, baseCurrency)} (${maxLossPct.toFixed(1)}%)${autoKillOnTimer ? ` OR after ${chosenStepLabel}` : ''}${autoKillOnNews ? ' OR before high-impact news' : ''}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTicket(true);
      setTimeout(() => setCopiedTicket(false), 2000);
    } catch {
      // clipboard denied silently
    }
  };

  return (
    <div
      id="execution-kill-desk"
      className="rounded-lg border border-stone-200 dark:border-white/10 bg-stone-50/75 dark:bg-black/25 p-4 sm:p-5 space-y-4"
    >
      {/* Step 1: Broker & Read-Only Feed Status */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-stone-700 dark:text-stone-200">
            <Radio className="w-3.5 h-3.5 text-emerald-500" />
            1. Broker &amp; Feed:
          </span>
          {BROKER_OPTIONS.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setSelectedBroker(b.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap ${
                selectedBroker === b.id
                  ? 'border-amber-500 bg-amber-500/15 text-stone-900 dark:text-stone-100'
                  : 'border-stone-300 dark:border-white/10 text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-white/5'
              }`}
            >
              {b.label} <span className="text-[10px] font-mono opacity-75">{b.license}</span>
            </button>
          ))}
          <span className="px-2 py-0.5 text-[10px] font-mono rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
            {brokerStatus ? brokerStatus.activeFeed : 'Public 1H FX Feed'} · Read-Only
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyTicket()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-700 dark:text-stone-200 hover:opacity-90 whitespace-nowrap"
          >
            {copiedTicket ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-amber-500" />
            )}
            <span>{copiedTicket ? 'Ticket Copied' : 'Copy Protected Ticket'}</span>
          </button>
          <a
            href={activeBroker.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-md bg-stone-900 dark:bg-white/10 text-white hover:opacity-90 whitespace-nowrap"
          >
            <span>Open {activeBroker.label}</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      {/* Step 2: Time Horizon (Seconds / Minutes / Hours / Weeks / Months) */}
      <div className="pt-3 border-t border-stone-200 dark:border-white/10 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-stone-700 dark:text-stone-200">
            <Clock className="w-3.5 h-3.5 text-amber-500" />
            2. Trade Window (Seconds to Months)
          </span>
          <span className="font-mono text-stone-500 dark:text-stone-400 tabular-nums">
            {activeDuration.hint} · {chosenStepLabel}
          </span>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
          {DURATION_OPTIONS.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setSelectedDuration(d.id)}
              className={`py-2 px-2 text-xs font-medium rounded-md border transition-colors ${
                selectedDuration === d.id
                  ? 'border-emerald-500 bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-semibold'
                  : 'border-stone-300 dark:border-white/10 text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-white/5'
              }`}
            >
              <div>{d.label}</div>
              <div className="text-[10px] font-mono opacity-75">{d.code}</div>
            </button>
          ))}
        </div>

        {/* Exact timer step selector */}
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1 text-stone-500 dark:text-stone-400">
            <Timer className="w-3 h-3" /> Exact timer:
          </span>
          {activeDuration.stepOptions.map((opt) => (
            <button
              key={opt.label}
              type="button"
              onClick={() => setSelectedSeconds(opt.seconds)}
              className={`px-2.5 py-1 font-mono rounded border transition-colors ${
                selectedSeconds === opt.seconds
                  ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold'
                  : 'border-stone-300 dark:border-white/10 text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-white/5'
              }`}
            >
              {opt.label}
            </button>
          ))}
          {selectedDuration === 'seconds' && (
            <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-medium">
              <AlertTriangle className="w-3 h-3 shrink-0" />
              Spread noise is highest on second-level trades — test on paper first.
            </span>
          )}
        </div>
      </div>

      {/* Step 3: Side, Lot Slider & Auto-Kill Loss Guard */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-3 border-t border-stone-200 dark:border-white/10">
        {/* Lot Size & Side */}
        <div className="lg:col-span-6 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-stone-700 dark:text-stone-200">3. Side &amp; Lot Size:</span>
              <button
                type="button"
                onClick={() => setOrderSide('BUY')}
                className={`px-2 py-0.5 rounded font-semibold ${
                  orderSide === 'BUY'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-stone-200 dark:bg-white/10 text-stone-600 dark:text-stone-300'
                }`}
              >
                BUY
              </button>
              <button
                type="button"
                onClick={() => setOrderSide('SELL')}
                className={`px-2 py-0.5 rounded font-semibold ${
                  orderSide === 'SELL'
                    ? 'bg-rose-600 text-white'
                    : 'bg-stone-200 dark:bg-white/10 text-stone-600 dark:text-stone-300'
                }`}
              >
                SELL
              </button>
            </div>
            <span
              className={`font-mono tabular-nums font-medium ${
                ticketMetrics.estRiskPct > 3
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              SL Risk: {formatMoney(ticketMetrics.slDollarRisk, baseCurrency)} ({ticketMetrics.estRiskPct.toFixed(2)}%)
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              aria-label="Decrease lot size"
              onClick={() => stepLots(-0.01)}
              className="p-2 rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-800 dark:text-stone-100 hover:bg-stone-100 dark:hover:bg-white/10 shrink-0"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              aria-label="Lot size range"
              min={0.01}
              max={ticketMetrics.maxSliderLots}
              step={0.01}
              value={Math.min(ticketMetrics.maxSliderLots, customLots)}
              onChange={(e) => setCustomLots(Number(Number(e.target.value).toFixed(2)))}
              className="flex-1 accent-amber-500 cursor-pointer h-2"
            />
            <button
              type="button"
              aria-label="Increase lot size"
              onClick={() => stepLots(0.01)}
              className="p-2 rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-800 dark:text-stone-100 hover:bg-stone-100 dark:hover:bg-white/10 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <span className="w-16 text-right font-mono text-sm font-semibold tabular-nums text-stone-900 dark:text-stone-100 shrink-0">
              {customLots.toFixed(2)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => handleOpenGuardedTrade('BUY')}
              className="py-2.5 px-3 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              Start Paper BUY ({chosenStepLabel})
            </button>
            <button
              type="button"
              onClick={() => handleOpenGuardedTrade('SELL')}
              className="py-2.5 px-3 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              Start Paper SELL ({chosenStepLabel})
            </button>
          </div>
        </div>

        {/* Kill-Switch Protection Rules */}
        <div className="lg:col-span-6 rounded-md border border-rose-500/25 bg-rose-500/[0.04] dark:bg-rose-950/20 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-rose-700 dark:text-rose-300">
              <ShieldAlert className="w-3.5 h-3.5" />
              4. Auto-Kill Loss Protection
            </span>
            <span className="font-mono font-semibold tabular-nums text-rose-600 dark:text-rose-400">
              Kill at -{formatMoney(ticketMetrics.maxLossCap, baseCurrency)}
            </span>
          </div>

          <div className="flex items-center gap-2.5 text-[11px]">
            <span className="text-stone-600 dark:text-stone-400 whitespace-nowrap">Max Loss %</span>
            <input
              type="range"
              aria-label="Max loss kill percentage"
              min={0.25}
              max={5}
              step={0.25}
              value={maxLossPct}
              onChange={(e) => setMaxLossPct(Number(e.target.value))}
              className="flex-1 accent-rose-500 cursor-pointer h-1.5"
            />
            <span className="w-12 text-right font-mono font-semibold text-stone-900 dark:text-stone-100">
              {maxLossPct.toFixed(2)}%
            </span>
          </div>

          <div className="flex flex-wrap gap-3 text-[11px] text-stone-700 dark:text-stone-300">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={autoKillOnTimer}
                onChange={(e) => setAutoKillOnTimer(e.target.checked)}
                className="accent-rose-500"
              />
              <span>Kill when {chosenStepLabel} ends</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={autoKillOnNews}
                onChange={(e) => setAutoKillOnNews(e.target.checked)}
                className="accent-rose-500"
              />
              <span>Kill before high-impact news</span>
            </label>
          </div>

          <div className="flex items-center justify-between gap-2 text-[10px] text-stone-500 dark:text-stone-400 pt-1 border-t border-rose-500/15">
            <span>{activeBroker.spreadNote}</span>
            <span>Real broker SL must also be set inside {activeBroker.label}.</span>
          </div>
        </div>
      </div>

      {/* Key levels strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 pt-3 border-t border-stone-200 dark:border-white/10 text-xs">
        <div>
          <div className="text-stone-500">Order Lots</div>
          <div className="font-mono font-semibold tabular-nums text-stone-900 dark:text-stone-100 mt-0.5">
            {customLots.toFixed(2)}
          </div>
        </div>
        <div>
          <div className="text-stone-500">Entry Ref</div>
          <div className="font-mono tabular-nums text-stone-800 dark:text-stone-200 mt-0.5">
            {formatPrice(signalAlert.entryPrice, signalAlert.pair)}
          </div>
        </div>
        <div>
          <div className="text-stone-500">Stop Loss ({ticketMetrics.slPips}p)</div>
          <div className="font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
            {formatPrice(ticketMetrics.stopLoss, signalAlert.pair)}
          </div>
        </div>
        <div>
          <div className="text-stone-500">Take Profit ({ticketMetrics.tpPips}p)</div>
          <div className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
            {formatPrice(ticketMetrics.takeProfit, signalAlert.pair)}
          </div>
        </div>
        <div>
          <div className="text-stone-500">Model Votes</div>
          <div className="font-mono tabular-nums text-stone-800 dark:text-stone-200 mt-0.5">
            {signalAlert.buyVotes}B / {signalAlert.sellVotes}S
          </div>
        </div>
        <div>
          <div className="text-stone-500">Max-Loss Kill</div>
          <div className="font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
            -{formatMoney(ticketMetrics.maxLossCap, baseCurrency)}
          </div>
        </div>
      </div>

      {/* Kill Status Notice */}
      {killNotice && (
        <div className="flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200">
          <ShieldCheck className="w-4 h-4 text-amber-500 shrink-0" />
          <span>{killNotice}</span>
        </div>
      )}

      {/* Active Monitored Paper Positions & Emergency Kill Switch */}
      <div className="pt-3 border-t border-stone-200 dark:border-white/10 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-stone-800 dark:text-stone-100">
            Active Monitored Paper Trades ({openTrades.length})
          </span>
          {openTrades.length > 0 && (
            <button
              type="button"
              onClick={handleKillAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold rounded-md bg-rose-600 hover:bg-rose-500 text-white transition-colors whitespace-nowrap"
            >
              <OctagonX className="w-3.5 h-3.5" />
              <span>KILL ALL OPEN TRADES</span>
            </button>
          )}
        </div>

        {openTrades.length === 0 ? (
          <p className="text-xs text-stone-500 dark:text-stone-400">
            No active paper positions right now. Pick a window above (<strong>Seconds</strong>, <strong>Minutes</strong>, <strong>Hours</strong>, <strong>Weeks</strong>, or <strong>Months</strong>) and tap <strong>Start Paper BUY/SELL</strong> to watch the live countdown, paper P&amp;L, and automatic loss-prevention kill switch.
          </p>
        ) : (
          <div className="space-y-2">
            {openTrades.map((t) => {
              const remainingMs = Math.max(0, t.expiresAtMs - tickNow);
              const totalMs = Math.max(1000, t.expiresAtMs - t.openedAtMs);
              const timeProgress = Math.min(100, Math.round(((totalMs - remainingMs) / totalMs) * 100));
              const lossRatio = t.floatingPnl < 0 ? Math.min(100, Math.round((Math.abs(t.floatingPnl) / Math.max(1, t.maxLossCap)) * 100)) : 0;
              return (
                <div
                  key={t.id}
                  className="rounded-md border border-stone-200 dark:border-white/10 bg-white dark:bg-black/35 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`font-bold ${
                          t.direction === 'BUY' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {t.direction} {t.pair}
                      </span>
                      <span className="font-mono text-stone-500 dark:text-stone-400">
                        {t.lots.toFixed(2)} lots · {t.durationLabel} · {t.brokerName}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-stone-600 dark:text-stone-300">
                      <span>Entry {formatPrice(t.entryPrice, t.pair)}</span>
                      <span>Now {formatPrice(t.currentPrice, t.pair)}</span>
                      <span className="text-amber-600 dark:text-amber-400">
                        {t.autoKillOnTimer ? `Auto-exit in ${formatRemaining(remainingMs)}` : 'Manual exit'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-1 max-w-md">
                      <div>
                        <div className="flex justify-between text-[9px] font-mono text-stone-400 mb-0.5">
                          <span>Timer</span>
                          <span>{timeProgress}%</span>
                        </div>
                        <div className="h-1 rounded-full bg-stone-200 dark:bg-white/10 overflow-hidden">
                          <div className="h-full bg-amber-500" style={{ width: `${timeProgress}%` }} />
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between text-[9px] font-mono text-stone-400 mb-0.5">
                          <span>Loss Guard</span>
                          <span>{lossRatio}%</span>
                        </div>
                        <div className="h-1 rounded-full bg-stone-200 dark:bg-white/10 overflow-hidden">
                          <div className="h-full bg-rose-500" style={{ width: `${lossRatio}%` }} />
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <div className="text-right">
                      <div className="text-[10px] text-stone-500">Paper P&amp;L</div>
                      <div
                        className={`font-mono text-sm font-bold tabular-nums ${
                          t.floatingPnl > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : t.floatingPnl < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-stone-600 dark:text-stone-300'
                        }`}
                      >
                        {formatMoney(t.floatingPnl, baseCurrency, true)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleKillSingle(t.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md bg-rose-600 hover:bg-rose-500 text-white transition-colors whitespace-nowrap"
                    >
                      <OctagonX className="w-3.5 h-3.5" />
                      <span>Kill Trade</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <PepperstonePanel
        accessToken={accessToken}
        signalPair={signalPair}
        orderSide={orderSide}
        lots={customLots}
        slPips={ticketMetrics.slPips}
        tpPips={ticketMetrics.tpPips}
      />
    </div>
  );
}
