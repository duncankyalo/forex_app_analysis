import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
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
  HorizonAllocation,
} from '../types/trading';
import { formatMoney } from '../lib/forexMath';
import { formatInstrumentPrice as formatPrice, getInstrumentSpec } from '../lib/marketCatalog';
import type { CombinedSignalAlert } from '../lib/signalEngine';
import type { ScalpSignalResult } from '../lib/scalpEngine';
import type { VolLiqAssessment } from '../lib/volatilityLiquidity';
import { MarketClosedDeskBanner } from './MarketClosedDeskBanner';

export type TradeDurationId = 'seconds' | 'minutes' | 'hours' | 'weeks' | 'months';

export interface ActiveGuardedTrade {
  id: string;
  pair: string;
  direction: Direction;
  brokerName: string;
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
  pair: string;
  direction: Direction;
  brokerName: string;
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
  baseCurrency: AccountCurrency;
  defaultBalance: number;
  signalPair: string;
  onSelectPair?: (pair: string) => void;
  signalAlert: CombinedSignalAlert;
  activeModelSignal?: ScalpSignalResult | null;
  horizons: HorizonAllocation[];
  nowUtc: Date;
  onRecordClosedPaperTrade: (result: ClosedGuardedTradeResult) => void;
  volLiq?: VolLiqAssessment | null;
  marketClosed?: boolean;
  is24x7Instrument?: boolean;
  onNavigate?: (view: 'charts' | 'journal' | 'calculator') => void;
}

const BROKER_OPTIONS = [
  {
    id: 'Standard' as const,
    label: 'Standard Account',
    license: '1:400',
    spreadNote: 'Standard · $0 comm, spread-only · 1:400',
  },
  {
    id: 'ECN' as const,
    label: 'ECN / MT5 Desk',
    license: 'MT5',
    spreadNote: 'Tight spread · institutional feed',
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

function pipValuePerStandardLot(pair: string, spotPrice?: number): number {
  const spec = getInstrumentSpec(pair);
  const px = spotPrice && spotPrice > 0 ? spotPrice : 1;
  if (spec.quote === 'USD') {
    return spec.pipSize * spec.contractSize;
  }
  if (spec.quote === 'JPY') {
    return (spec.pipSize * spec.contractSize) / Math.max(1, px);
  }
  return (spec.pipSize * spec.contractSize) / Math.max(0.1, px);
}

function requiredMarginUsd(pair: string, lots: number, price: number, leverage = 400): number {
  const spec = getInstrumentSpec(pair);
  const lev = Math.max(1, leverage);
  if (spec.base === 'USD') {
    return (lots * spec.contractSize) / lev;
  }
  return (lots * spec.contractSize * Math.max(0.01, price)) / lev;
}

export function TradeExecutionDesk({
  baseCurrency,
  defaultBalance,
  signalPair,
  onSelectPair,
  signalAlert,
  activeModelSignal,
  horizons,
  nowUtc,
  onRecordClosedPaperTrade,
  volLiq,
  marketClosed = false,
  is24x7Instrument = false,
  onNavigate,
}: TradeExecutionDeskProps) {
  const activeSpec = useMemo(() => getInstrumentSpec(signalPair), [signalPair]);
  const isSameCorePair = signalPair === signalAlert.pair;
  const effectiveEntryPrice =
    activeModelSignal && activeModelSignal.entryPrice > 0
      ? activeModelSignal.entryPrice
      : isSameCorePair
        ? signalAlert.entryPrice
        : 0;
  const effectiveAction = activeModelSignal
    ? activeModelSignal.action
    : isSameCorePair
      ? signalAlert.action
      : 'WAIT';
  const effectiveBuyVotes = activeModelSignal
    ? activeModelSignal.buyVotes
    : isSameCorePair
      ? signalAlert.buyVotes
      : 0;
  const effectiveSellVotes = activeModelSignal
    ? activeModelSignal.sellVotes
    : isSameCorePair
      ? signalAlert.sellVotes
      : 0;

  const [selectedBroker, setSelectedBroker] = useState<'Standard' | 'ECN'>('Standard');
  const [selectedDuration, setSelectedDuration] = useState<TradeDurationId>('minutes');
  const [selectedSeconds, setSelectedSeconds] = useState<number>(15 * 60);
  const [orderSide, setOrderSide] = useState<Direction>(effectiveAction === 'SELL' ? 'SELL' : 'BUY');
  const [orderType, setOrderType] = useState<'market' | 'pending'>('market');
  const [pendingPrice, setPendingPrice] = useState<string>('');
  const [goodTill, setGoodTill] = useState<string>('GTC (Good till cancelled)');
  const [accountLeverage, setAccountLeverage] = useState<number>(400);
  const [liveSpreadPips, setLiveSpreadPips] = useState<number>(activeSpec.typicalSpreadPips);
  const [levelMode, setLevelMode] = useState<'pips' | 'price' | 'amount'>('pips');
  const [customSlPips, setCustomSlPips] = useState<number | null>(null);
  const [customTpPips, setCustomTpPips] = useState<number | null>(null);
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
  const screenshotHoldUntilRef = useRef<number>(0);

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
    if (Date.now() < screenshotHoldUntilRef.current) return;
    setCustomLots(Number(Math.max(0.01, nextLot).toFixed(2)));
    setLiveSpreadPips(activeSpec.typicalSpreadPips);
    setCustomSlPips(null);
    setCustomTpPips(null);
    setPendingPrice('');
  }, [signalPair, activeSpec.typicalSpreadPips, selectedDuration, signalAlert.suggestedLots, horizons]);

  useEffect(() => {
    if (Date.now() < screenshotHoldUntilRef.current) return;
    if (effectiveAction === 'BUY' || effectiveAction === 'SELL') {
      setOrderSide(effectiveAction);
    }
  }, [effectiveAction, signalPair]);

  const ticketMetrics = useMemo(() => {
    const spec = activeSpec;
    const safeSpread = Math.max(0, Number.isFinite(liveSpreadPips) ? liveSpreadPips : spec.typicalSpreadPips);
    const halfSpreadPrice = (safeSpread * spec.pipSize) / 2;
    const hasQuote = effectiveEntryPrice > 0;
    const bidPrice = hasQuote ? Number((effectiveEntryPrice - halfSpreadPrice).toFixed(spec.decimals)) : 0;
    const askPrice = hasQuote ? Number((effectiveEntryPrice + halfSpreadPrice).toFixed(spec.decimals)) : 0;
    const marketEntry = orderSide === 'BUY' ? askPrice : bidPrice;
    const parsedPending = Number(pendingPrice);
    const entryPrice =
      orderType === 'pending' && Number.isFinite(parsedPending) && parsedPending > 0
        ? Number(parsedPending.toFixed(spec.decimals))
        : marketEntry;

    const baseSlPips =
      activeModelSignal && activeModelSignal.slPips > 0
        ? activeModelSignal.slPips
        : signalPair === 'XAU/USD'
          ? 45
          : spec.category === 'crypto'
            ? 120
            : spec.category === 'indices'
              ? 35
              : signalPair.includes('JPY')
                ? 24
                : 18;
    const defaultSlPips = activeModelSignal
      ? Math.max(1, Math.round(activeModelSignal.slPips * 10) / 10)
      : Math.max(3, Math.round(baseSlPips * activeDuration.slMult));
    const defaultTpPips = activeModelSignal
      ? Math.max(1, Math.round(activeModelSignal.tpPips * 10) / 10)
      : Math.max(5, Math.round(defaultSlPips * activeDuration.rr));
    const slPips = Number(Math.max(1, customSlPips ?? defaultSlPips).toFixed(1));
    const tpPips = Number(Math.max(1, customTpPips ?? defaultTpPips).toFixed(1));
    const slDist = slPips * spec.pipSize;
    const tpDist = tpPips * spec.pipSize;
    const stopLoss =
      entryPrice > 0
        ? Number((orderSide === 'SELL' ? entryPrice + slDist : entryPrice - slDist).toFixed(spec.decimals))
        : 0;
    const takeProfit =
      entryPrice > 0
        ? Number((orderSide === 'SELL' ? entryPrice - tpDist : entryPrice + tpDist).toFixed(spec.decimals))
        : 0;
    const maxLossCap = Number(Math.max(1, defaultBalance * (maxLossPct / 100)).toFixed(2));
    const pipValPerLot = pipValuePerStandardLot(signalPair, entryPrice > 0 ? entryPrice : undefined);
    const pipVal = pipValPerLot * customLots;
    const slDollarRisk = Number((slPips * pipVal).toFixed(2));
    const tpDollarReward = Number((tpPips * pipVal).toFixed(2));
    const spreadDollarCost = Number((safeSpread * pipVal).toFixed(2));
    const rrRatio = slPips > 0 ? tpPips / slPips : 0;
    const estRiskPct = defaultBalance > 0 ? (slDollarRisk / defaultBalance) * 100 : 0;
    const requiredMargin =
      entryPrice > 0
        ? Number(requiredMarginUsd(signalPair, customLots, entryPrice, accountLeverage).toFixed(2))
        : 0;
    const insufficientMargin = requiredMargin > defaultBalance;
    const maxSliderLots = Number(Math.max(0.5, (signalAlert.suggestedLots || 0.1) * 3.5, customLots + 0.1).toFixed(2));

    return {
      hasQuote: entryPrice > 0,
      bidPrice,
      askPrice,
      entryPrice,
      safeSpread,
      slPips,
      tpPips,
      stopLoss,
      takeProfit,
      maxLossCap,
      pipValPerLot,
      pipVal,
      slDollarRisk,
      tpDollarReward,
      spreadDollarCost,
      rrRatio,
      estRiskPct,
      requiredMargin,
      insufficientMargin,
      maxSliderLots,
    };
  }, [
    signalPair,
    activeSpec,
    activeDuration,
    activeModelSignal,
    effectiveEntryPrice,
    orderSide,
    orderType,
    pendingPrice,
    signalAlert.suggestedLots,
    customLots,
    customSlPips,
    customTpPips,
    liveSpreadPips,
    accountLeverage,
    defaultBalance,
    maxLossPct,
  ]);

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

        // Compute ONE synchronized simulated market price per pair per tick
        // so trades on the same pair always share the exact same live quote.
        const nextPriceByPair = new Map<string, number>();
        for (const t of prev) {
          if (nextPriceByPair.has(t.pair)) continue;
          const spec = getInstrumentSpec(t.pair);
          const hasFastWindow = prev.some((o) => o.pair === t.pair && o.durationId === 'seconds');
          const driftPips = (Math.random() - 0.505) * (hasFastWindow ? 1.8 : 1.1);
          const next = Number(
            Math.max(spec.pipSize * 10, t.currentPrice + driftPips * spec.pipSize).toFixed(spec.decimals),
          );
          nextPriceByPair.set(t.pair, next);
        }

        for (const t of prev) {
          const spec = getInstrumentSpec(t.pair);
          const nextPrice = nextPriceByPair.get(t.pair) ?? t.currentPrice;
          const pipVal = pipValuePerStandardLot(t.pair, nextPrice) * t.lots;
          const spreadPenalty = spec.typicalSpreadPips * pipVal;
          const signedPips =
            ((nextPrice - t.entryPrice) / spec.pipSize) * (t.direction === 'BUY' ? 1 : -1);
          const floatingPnl = Number((signedPips * pipVal - spreadPenalty).toFixed(2));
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

  const handleLoadScreenshotSetup = () => {
    screenshotHoldUntilRef.current = Date.now() + 900;
    onSelectPair?.('XAU/USD');
    setSelectedBroker('Standard');
    setOrderSide('BUY');
    setOrderType('pending');
    setPendingPrice('3637.34');
    setGoodTill('GTC (Good till cancelled)');
    setAccountLeverage(400);
    setLiveSpreadPips(10.1);
    setCustomLots(0.01);
    setLevelMode('pips');
    setCustomSlPips(154.9);
    setCustomTpPips(181.9);
    flashNotice(
      'Loaded Standard XAUUSD preset: 0.01 lot BUY Stop @ 3,637.34 · 10.1p spread · SL 154.9p (-$15.49) · TP 181.9p (+$18.19) · 1:400 margin $9.09.',
    );
  };

  const handleOpenGuardedTrade = (side: Direction) => {
    const now = Date.now();
    const spec = getInstrumentSpec(signalPair);
    const existingSamePair = openTrades.find((t) => t.pair === signalPair);
    const entryPrice = existingSamePair ? existingSamePair.currentPrice : ticketMetrics.entryPrice;
    if (!Number.isFinite(entryPrice) || entryPrice <= 0) {
      flashNotice(`Waiting for a live ${signalPair} price before logging a setup.`);
      return;
    }
    const slDist = ticketMetrics.slPips * spec.pipSize;
    const tpDist = ticketMetrics.tpPips * spec.pipSize;
    const stopLoss = Number(
      (side === 'SELL' ? entryPrice + slDist : entryPrice - slDist).toFixed(spec.decimals),
    );
    const takeProfit = Number(
      (side === 'SELL' ? entryPrice - tpDist : entryPrice + tpDist).toFixed(spec.decimals),
    );
    const chosenStep =
      activeDuration.stepOptions.find((s) => s.seconds === selectedSeconds)?.label ??
      activeDuration.code;
    const initialSpreadCost = -Number(
      (ticketMetrics.safeSpread * pipValuePerStandardLot(signalPair, entryPrice) * customLots).toFixed(2),
    );
    const trade: ActiveGuardedTrade = {
      id: `guard-${now}-${Math.random().toString(36).slice(2, 7)}`,
      pair: signalPair,
      direction: side,
      brokerName: selectedBroker,
      durationId: selectedDuration,
      durationLabel: `${activeDuration.label} (${chosenStep})`,
      lots: customLots,
      entryPrice,
      currentPrice: entryPrice,
      stopLoss,
      takeProfit,
      maxLossCap: ticketMetrics.maxLossCap,
      autoKillOnTimer,
      autoKillOnNews,
      openedAtMs: now,
      expiresAtMs: now + selectedSeconds * 1000,
      floatingPnl: initialSpreadCost,
    };
    setOpenTrades((prev) => [trade, ...prev.slice(0, 9)]);
    setTickNow(now);
    flashNotice(
      `Opened paper ${side} ${signalPair} (${chosenStep}, entry spread ${formatMoney(initialSpreadCost, baseCurrency, true)}) with kill guard at -${formatMoney(ticketMetrics.maxLossCap, baseCurrency)}`,
    );
  };

  const handleKillSingle = (id: string) => {
    const found = openTrades.find((t) => t.id === id);
    if (!found) return;
    const pipVal = pipValuePerStandardLot(found.pair, found.currentPrice) * found.lots;
    const spec = getInstrumentSpec(found.pair);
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
      const pipVal = pipValuePerStandardLot(found.pair, found.currentPrice) * found.lots;
      const spec = getInstrumentSpec(found.pair);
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
      `Pair: ${signalPair} | Order: ${orderSide} ${orderType === 'pending' ? 'LIMIT/STOP' : 'MARKET'} | Good till: ${orderType === 'pending' ? goodTill : 'Immediate'}`,
      `Duration: ${activeDuration.label} (${chosenStepLabel}) | Time: ${nowUtc.toISOString().slice(0, 16).replace('T', ' ')} UTC`,
      `Lots: ${customLots.toFixed(2)} | Entry: ${formatPrice(ticketMetrics.entryPrice, signalPair)} | Spread: ${ticketMetrics.safeSpread.toFixed(1)}p (-$${ticketMetrics.spreadDollarCost.toFixed(2)})`,
      `Margin Required (1:${accountLeverage}): $${ticketMetrics.requiredMargin.toFixed(2)} | Pip value: $${ticketMetrics.pipVal.toFixed(2)}/pip`,
      `Stop Loss: ${formatPrice(ticketMetrics.stopLoss, signalPair)} (${ticketMetrics.slPips.toFixed(1)} pips / -${formatMoney(ticketMetrics.slDollarRisk, baseCurrency)})`,
      `Take Profit: ${formatPrice(ticketMetrics.takeProfit, signalPair)} (${ticketMetrics.tpPips.toFixed(1)} pips / +${formatMoney(ticketMetrics.tpDollarReward, baseCurrency)})`,
      `Risk:Reward = 1:${ticketMetrics.rrRatio.toFixed(1)}`,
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
      {!is24x7Instrument && (
        <MarketClosedDeskBanner
          nowMs={tickNow}
          liveFeedClosed={marketClosed}
          onNavigate={onNavigate}
        />
      )}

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
          {is24x7Instrument && (
            <span className="px-2 py-0.5 text-[10px] font-mono font-bold rounded border border-emerald-500/40 bg-emerald-600 text-white">
              24/7 LIVE
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleLoadScreenshotSetup}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 whitespace-nowrap"
          >
            <span>Load XAUUSD Screenshot</span>
          </button>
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
            <span>{copiedTicket ? 'Ticket Copied' : 'Copy Real Ticket'}</span>
          </button>
        </div>
      </div>

      {volLiq && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-[11px] ${
            volLiq.verdict === 'TRADE'
              ? 'border-emerald-500/35 bg-emerald-500/[0.07]'
              : volLiq.verdict === 'SELECTIVE'
                ? 'border-teal-500/35 bg-teal-500/[0.07]'
                : volLiq.verdict === 'WAIT'
                  ? 'border-amber-500/35 bg-amber-500/[0.07]'
                  : 'border-rose-500/35 bg-rose-500/[0.07]'
          }`}
        >
          <div className="flex flex-wrap items-center gap-1.5 font-mono">
            <span
              className={`px-1.5 py-0.5 rounded font-bold text-[10px] leading-none ${
                volLiq.verdict === 'TRADE'
                  ? 'bg-emerald-600 text-white'
                  : volLiq.verdict === 'SELECTIVE'
                    ? 'bg-teal-600 text-white'
                    : volLiq.verdict === 'WAIT'
                      ? 'bg-amber-500 text-stone-950'
                      : 'bg-rose-600 text-white'
              }`}
            >
              {volLiq.verdict}
            </span>
            <span className="font-semibold text-stone-800 dark:text-stone-100">
              V:{volLiq.volatility} · L:{volLiq.liquidity}
            </span>
            <span className="text-stone-600 dark:text-stone-300 font-sans">
              {volLiq.regimeTag} — {volLiq.entryAdvice}
            </span>
          </div>
          <span className="font-mono text-[10px] font-semibold text-stone-700 dark:text-stone-200 whitespace-nowrap">
            {volLiq.playstyle} · {volLiq.sizeHint}
          </span>
        </div>
      )}

      {/* Standard Account Live Bid / Ask / Spread & Order Type */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-3 border-t border-stone-200 dark:border-white/10 text-xs">
        <div className="lg:col-span-5 grid grid-cols-3 rounded-md border border-stone-200 dark:border-white/10 overflow-hidden bg-white dark:bg-black/35">
          <div className="px-2.5 py-2 border-r border-stone-200 dark:border-white/10">
            <div className="text-[10px] text-rose-600 dark:text-rose-400 font-medium">Sell (Bid)</div>
            <div className="font-mono font-semibold tabular-nums text-stone-900 dark:text-stone-100 mt-0.5">
              {formatPrice(ticketMetrics.bidPrice, signalPair)}
            </div>
          </div>
          <div className="px-2 py-2 flex flex-col items-center justify-center border-r border-stone-200 dark:border-white/10 bg-stone-100/70 dark:bg-white/[0.03]">
            <label htmlFor="live-spread-pips" className="text-[9px] text-stone-500 uppercase tracking-wide">
              Spread (p)
            </label>
            <input
              id="live-spread-pips"
              type="number"
              min={0}
              max={100}
              step={0.1}
              value={liveSpreadPips}
              onChange={(e) => setLiveSpreadPips(Math.max(0, Number(e.target.value) || 0))}
              className="w-16 text-center font-mono text-xs font-bold tabular-nums bg-transparent text-amber-600 dark:text-amber-400 focus:outline-none"
            />
          </div>
          <div className="px-2.5 py-2 text-right">
            <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">Buy (Ask)</div>
            <div className="font-mono font-semibold tabular-nums text-stone-900 dark:text-stone-100 mt-0.5">
              {formatPrice(ticketMetrics.askPrice, signalPair)}
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 flex flex-col justify-center gap-1.5">
          <div className="inline-flex rounded-md border border-stone-300 dark:border-white/15 bg-stone-200/70 dark:bg-black/35 p-0.5 w-full">
            <button
              type="button"
              onClick={() => setOrderType('market')}
              className={`flex-1 py-1.5 rounded text-[11px] font-semibold transition-colors ${
                orderType === 'market'
                  ? 'bg-stone-900 text-white dark:bg-white dark:text-stone-900'
                  : 'text-stone-600 dark:text-stone-300'
              }`}
            >
              Market order
            </button>
            <button
              type="button"
              onClick={() => setOrderType('pending')}
              className={`flex-1 py-1.5 rounded text-[11px] font-semibold transition-colors ${
                orderType === 'pending'
                  ? 'bg-stone-900 text-white dark:bg-white dark:text-stone-900'
                  : 'text-stone-600 dark:text-stone-300'
              }`}
            >
              Limit / Stop order
            </button>
          </div>
          {orderType === 'pending' && (
            <div className="flex items-center gap-2 text-[11px]">
              <input
                type="number"
                step={activeSpec.pipSize}
                placeholder={ticketMetrics.entryPrice > 0 ? String(ticketMetrics.entryPrice) : 'Price'}
                value={pendingPrice}
                onChange={(e) => setPendingPrice(e.target.value)}
                aria-label="Pending entry trigger price"
                className="w-28 px-2 py-1 rounded border border-stone-300 dark:border-white/15 bg-white dark:bg-black/40 font-mono text-stone-900 dark:text-stone-100"
              />
              <span className="text-[10px] text-stone-500 truncate">{goodTill}</span>
            </div>
          )}
        </div>

        <div className="lg:col-span-3 rounded-md border border-stone-200 dark:border-white/10 bg-white dark:bg-black/35 px-3 py-2 flex flex-col justify-center">
          <div className="flex items-center justify-between text-[10px] text-stone-500">
            <span>Margin (1:{accountLeverage})</span>
            <select
              aria-label="Account leverage"
              value={accountLeverage}
              onChange={(e) => setAccountLeverage(Number(e.target.value) || 400)}
              className="bg-transparent font-mono text-stone-700 dark:text-stone-300 focus:outline-none"
            >
              <option value={50}>1:50</option>
              <option value={100}>1:100</option>
              <option value={200}>1:200</option>
              <option value={400}>1:400</option>
              <option value={500}>1:500</option>
            </select>
          </div>
          <div className="flex items-baseline justify-between gap-2 mt-0.5">
            <span
              className={`font-mono font-bold tabular-nums text-sm ${
                ticketMetrics.insufficientMargin
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-stone-900 dark:text-stone-100'
              }`}
            >
              ${ticketMetrics.requiredMargin.toFixed(2)}
            </span>
            <span className="text-[10px] font-mono text-stone-500">
              Spread -${ticketMetrics.spreadDollarCost.toFixed(2)}
            </span>
          </div>
          {ticketMetrics.insufficientMargin && (
            <div className="text-[10px] font-medium text-rose-600 dark:text-rose-400 mt-0.5">
              Not enough margin — reduce lots or add funds
            </div>
          )}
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
            <div className="flex items-center gap-2">
              <span className="font-semibold text-stone-700 dark:text-stone-200">3. Trade Side &amp; Lots:</span>
              <div
                role="tablist"
                aria-label="Select trade direction"
                className="inline-flex rounded-md border border-stone-300 dark:border-white/15 bg-stone-200/70 dark:bg-black/35 p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={orderSide === 'BUY'}
                  onClick={() => setOrderSide('BUY')}
                  className={`px-3.5 py-1 rounded text-xs font-semibold transition-colors ${
                    orderSide === 'BUY'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
                  }`}
                >
                  BUY
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={orderSide === 'SELL'}
                  onClick={() => setOrderSide('SELL')}
                  className={`px-3.5 py-1 rounded text-xs font-semibold transition-colors ${
                    orderSide === 'SELL'
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
                  }`}
                >
                  SELL
                </button>
              </div>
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

          <div className="pt-1">
            <button
              type="button"
              disabled={!ticketMetrics.hasQuote}
              onClick={() => handleOpenGuardedTrade(orderSide)}
              className={`w-full py-2.5 px-4 rounded-md text-white text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${
                orderSide === 'BUY'
                  ? 'bg-emerald-600 hover:bg-emerald-500'
                  : 'bg-rose-600 hover:bg-rose-500'
              }`}
            >
              {ticketMetrics.hasQuote
                ? `Log ${orderSide} ${signalPair} · ${customLots.toFixed(2)} lots (${chosenStepLabel})`
                : `Waiting for live ${signalPair} quote...`}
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

      {/* Standard Account SL / TP Translation (Pips / Price / Amount) */}
      <div className="rounded-md border border-stone-200 dark:border-white/10 bg-white/80 dark:bg-black/30 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-semibold text-stone-800 dark:text-stone-100">
            Stop Loss &amp; Take Profit ({activeBroker.label})
          </span>
          <div className="flex items-center gap-2">
            <span className="font-mono font-semibold text-teal-700 dark:text-teal-300">
              R:R 1:{ticketMetrics.rrRatio.toFixed(1)}
            </span>
            <div className="inline-flex rounded border border-stone-300 dark:border-white/15 bg-stone-100 dark:bg-black/40 p-0.5 text-[10px]">
              {(['pips', 'price', 'amount'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setLevelMode(m)}
                  className={`px-2 py-0.5 rounded font-semibold capitalize transition-colors ${
                    levelMode === m
                      ? 'bg-stone-900 text-white dark:bg-white dark:text-stone-900'
                      : 'text-stone-600 dark:text-stone-300'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {/* Stop Loss Control */}
          <div className="rounded border border-rose-500/25 bg-rose-500/[0.04] p-2.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">Stop Loss</span>
              <span className="font-mono text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                -{formatMoney(ticketMetrics.slDollarRisk, baseCurrency)}
              </span>
            </div>
            {levelMode === 'pips' && (
              <input
                type="number"
                step={0.1}
                min={1}
                aria-label="Stop loss pips"
                value={ticketMetrics.slPips}
                onChange={(e) => setCustomSlPips(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-2 py-1.5 rounded border border-rose-500/30 bg-white dark:bg-black/40 font-mono text-stone-900 dark:text-stone-100"
              />
            )}
            {levelMode === 'price' && (
              <input
                type="number"
                step={activeSpec.pipSize}
                aria-label="Stop loss price"
                value={ticketMetrics.stopLoss}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (!Number.isFinite(val) || val <= 0) return;
                  const distPips = Math.abs(ticketMetrics.entryPrice - val) / activeSpec.pipSize;
                  setCustomSlPips(Math.max(1, Number(distPips.toFixed(1))));
                }}
                className="w-full px-2 py-1.5 rounded border border-rose-500/30 bg-white dark:bg-black/40 font-mono text-stone-900 dark:text-stone-100"
              />
            )}
            {levelMode === 'amount' && (
              <input
                type="number"
                step={0.5}
                min={0.1}
                aria-label="Stop loss amount"
                value={ticketMetrics.slDollarRisk}
                onChange={(e) => {
                  const amt = Math.max(0.1, Number(e.target.value) || 0.1);
                  const pips = amt / Math.max(0.001, ticketMetrics.pipVal);
                  setCustomSlPips(Math.max(1, Number(pips.toFixed(1))));
                }}
                className="w-full px-2 py-1.5 rounded border border-rose-500/30 bg-white dark:bg-black/40 font-mono text-stone-900 dark:text-stone-100"
              />
            )}
            <div className="flex items-center justify-between text-[10px] font-mono text-stone-500 dark:text-stone-400">
              <span>{ticketMetrics.slPips.toFixed(1)} pips</span>
              <span>Price {formatPrice(ticketMetrics.stopLoss, signalPair)}</span>
            </div>
          </div>

          {/* Take Profit Control */}
          <div className="rounded border border-emerald-500/25 bg-emerald-500/[0.04] p-2.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">Take Profit</span>
              <span className="font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                +{formatMoney(ticketMetrics.tpDollarReward, baseCurrency)}
              </span>
            </div>
            {levelMode === 'pips' && (
              <input
                type="number"
                step={0.1}
                min={1}
                aria-label="Take profit pips"
                value={ticketMetrics.tpPips}
                onChange={(e) => setCustomTpPips(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-2 py-1.5 rounded border border-emerald-500/30 bg-white dark:bg-black/40 font-mono text-stone-900 dark:text-stone-100"
              />
            )}
            {levelMode === 'price' && (
              <input
                type="number"
                step={activeSpec.pipSize}
                aria-label="Take profit price"
                value={ticketMetrics.takeProfit}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (!Number.isFinite(val) || val <= 0) return;
                  const distPips = Math.abs(val - ticketMetrics.entryPrice) / activeSpec.pipSize;
                  setCustomTpPips(Math.max(1, Number(distPips.toFixed(1))));
                }}
                className="w-full px-2 py-1.5 rounded border border-emerald-500/30 bg-white dark:bg-black/40 font-mono text-stone-900 dark:text-stone-100"
              />
            )}
            {levelMode === 'amount' && (
              <input
                type="number"
                step={0.5}
                min={0.1}
                aria-label="Take profit amount"
                value={ticketMetrics.tpDollarReward}
                onChange={(e) => {
                  const amt = Math.max(0.1, Number(e.target.value) || 0.1);
                  const pips = amt / Math.max(0.001, ticketMetrics.pipVal);
                  setCustomTpPips(Math.max(1, Number(pips.toFixed(1))));
                }}
                className="w-full px-2 py-1.5 rounded border border-emerald-500/30 bg-white dark:bg-black/40 font-mono text-stone-900 dark:text-stone-100"
              />
            )}
            <div className="flex items-center justify-between text-[10px] font-mono text-stone-500 dark:text-stone-400">
              <span>{ticketMetrics.tpPips.toFixed(1)} pips</span>
              <span>Price {formatPrice(ticketMetrics.takeProfit, signalPair)}</span>
            </div>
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
          <div className="text-stone-500">Entry ({orderType === 'pending' ? 'Stop/Limit' : 'Market'})</div>
          <div className="font-mono tabular-nums text-stone-800 dark:text-stone-200 mt-0.5">
            {formatPrice(ticketMetrics.entryPrice, signalPair)}
          </div>
        </div>
        <div>
          <div className="text-stone-500">Pip Value</div>
          <div className="font-mono tabular-nums text-stone-800 dark:text-stone-200 mt-0.5">
            ${ticketMetrics.pipVal.toFixed(2)}/p
          </div>
        </div>
        <div>
          <div className="text-stone-500">Spread Drag</div>
          <div className="font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
            {ticketMetrics.safeSpread.toFixed(1)}p (-${ticketMetrics.spreadDollarCost.toFixed(2)})
          </div>
        </div>
        <div>
          <div className="text-stone-500">Model Votes</div>
          <div className="font-mono tabular-nums text-stone-800 dark:text-stone-200 mt-0.5">
            {effectiveBuyVotes}B / {effectiveSellVotes}S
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
            Active Monitored Trades ({openTrades.length})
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
            No active positions right now. Pick a window above (<strong>Seconds</strong>, <strong>Minutes</strong>, <strong>Hours</strong>, <strong>Weeks</strong>, or <strong>Months</strong>), toggle <strong>BUY</strong> or <strong>SELL</strong>, and tap <strong>Log {orderSide} Setup</strong> to track the countdown, P&amp;L, and automatic stop guard.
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
                      <div className="text-[10px] text-stone-500">Open P&amp;L</div>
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
    </div>
  );
}
