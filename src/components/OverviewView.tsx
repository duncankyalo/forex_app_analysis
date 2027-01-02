import { useEffect, useMemo, useState } from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  ArrowRight,
  Play,
  Pause,
  Bell,
  TrendingUp,
  TrendingDown,
  MinusCircle,
  RefreshCw,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { TradeExecutionDesk, type ClosedGuardedTradeResult } from './TradeExecutionDesk';
import { MarketModelChart, type ActiveDeskSignalPayload } from './MarketModelChart';
import { MarketTape } from './MarketTape';
import { PriceAlertsDesk } from './PriceAlertsDesk';
import { getPairTradingWindow, getPairCurrentSlotRating } from '../lib/globalFactors';
import { type VolLiqAssessment, VOL_LIQ_PLAYBOOK } from '../lib/volatilityLiquidity';
import type { ThemeScene } from '../lib/themeScenes';
import type {
  AccountCurrency,
  AppView,
  BotStrategy,
  EconomicEvent,
  ForexPair,
  HorizonAllocation,
  JournalEntry,
  NewsAlertPref,
  PaperTrade,
} from '../types/trading';
import {
  FOREX_SESSIONS,
  formatMoney,
  isSessionOpen,
} from '../lib/forexMath';
import type { CombinedSignalAlert } from '../lib/signalEngine';
import type { MultiPairDataset } from '../lib/quantEngine';
import { MarketAssetSwitcher } from './MarketAssetSwitcher';
import {
  MARKET_CATEGORIES,
  findMarketInstrument,
  formatInstrumentPrice as formatPrice,
  getInstrumentSpec,
  getInstrumentsByCategory,
  type MarketCategoryId,
  type MarketInstrument,
} from '../lib/marketCatalog';

export interface CustomPaperOrder {
  direction: 'BUY' | 'SELL';
  lots: number;
  stopLoss: number;
  takeProfit: number;
  brokerName: string;
  timeframeLabel: string;
}

const DURATION_OPTIONS = [
  { id: 'minutes' as const, label: 'Minutes', code: 'M15', slMult: 0.65, rr: 1.8 },
  { id: 'hours' as const, label: 'Hours', code: 'H4', slMult: 1.0, rr: 2.1 },
  { id: 'weeks' as const, label: 'Weeks', code: 'W1', slMult: 2.4, rr: 2.2 },
  { id: 'months' as const, label: 'Months', code: 'MN', slMult: 4.2, rr: 2.4 },
];

interface OverviewViewProps {
  baseCurrency: AccountCurrency;
  defaultBalance: number;
  strategies: BotStrategy[];
  paperTrades: PaperTrade[];
  journalEntries: JournalEntry[];
  newsAlerts: NewsAlertPref[];
  isBotRunning: boolean;
  onToggleBot: () => void;
  onNavigate: (view: AppView) => void;
  nowUtc: Date;
  signalPair: ForexPair;
  onSelectSignalPair: (p: ForexPair) => void;
  signalAlert: CombinedSignalAlert;
  horizons: HorizonAllocation[];
  onManualPaperAction: (order: CustomPaperOrder) => void;
  onRecordClosedPaperTrade: (result: ClosedGuardedTradeResult) => void;
  onEnableNotifications: () => void;
  notifStatus: string;
  onNotify?: (message: string) => void;
  liveEvents: EconomicEvent[] | null;
  liveDataset: MultiPairDataset | null;
  onRefreshLiveData: () => void;
  isRefreshingLive: boolean;
  activeScene?: ThemeScene | null;
  marketCategory?: MarketCategoryId;
  selectedInstrumentSymbol?: string;
  onSelectMarketCategory?: (cat: MarketCategoryId) => void;
  onSelectMarketInstrument?: (inst: MarketInstrument) => void;
}

export function OverviewView({
  baseCurrency,
  defaultBalance,
  strategies,
  paperTrades,
  journalEntries,
  newsAlerts,
  isBotRunning,
  onToggleBot,
  onNavigate,
  nowUtc,
  signalPair,
  onSelectSignalPair,
  signalAlert,
  horizons,
  onManualPaperAction,
  onRecordClosedPaperTrade,
  onEnableNotifications,
  notifStatus,
  onNotify,
  liveEvents,
  liveDataset,
  onRefreshLiveData,
  isRefreshingLive,
  activeScene,
  marketCategory = 'forex',
  selectedInstrumentSymbol,
  onSelectMarketCategory,
  onSelectMarketInstrument,
}: OverviewViewProps) {
  const activeDuration = DURATION_OPTIONS[1];
  const selectedInst = selectedInstrumentSymbol
    ? findMarketInstrument(selectedInstrumentSymbol)
    : null;
  const activeSymbol = selectedInst?.symbol || signalPair;
  const activeSpec = useMemo(() => getInstrumentSpec(activeSymbol), [activeSymbol]);
  const is24x7Active = Boolean(activeSpec.is24x7);
  const isSameCorePair = activeSymbol === signalPair;

  const [deskSignalSync, setDeskSignalSync] = useState<ActiveDeskSignalPayload | null>(null);
  const syncedDesk = deskSignalSync?.pair === activeSymbol ? deskSignalSync : null;
  const activeModelSignal = syncedDesk?.activeSignal ?? null;
  const headerModelSignal = syncedDesk?.signal1h ?? syncedDesk?.activeSignal ?? null;

  const handleSelectInstrumentSymbol = (sym: string) => {
    const inst = findMarketInstrument(sym);
    if (!inst) return;
    if (onSelectMarketInstrument) {
      onSelectMarketInstrument(inst);
    } else if (inst.corePair) {
      onSelectSignalPair(inst.corePair);
    }
  };

  const ticketMetrics = useMemo(() => {
    const baseEntry =
      activeModelSignal?.entryPrice && activeModelSignal.entryPrice > 0
        ? activeModelSignal.entryPrice
        : isSameCorePair
          ? signalAlert.entryPrice
          : 0;
    const baseSlPips =
      activeModelSignal?.slPips && activeModelSignal.slPips > 0
        ? activeModelSignal.slPips
        : activeSymbol === 'XAU/USD'
          ? 45
          : activeSymbol.includes('JPY')
            ? 24
            : 18;
    const slPips = Math.max(5, Math.round(baseSlPips * activeDuration.slMult));
    const tpPips = activeModelSignal?.tpPips
      ? Math.max(5, Math.round(activeModelSignal.tpPips))
      : Math.round(slPips * activeDuration.rr);
    const slDist = slPips * activeSpec.pipSize;
    const tpDist = tpPips * activeSpec.pipSize;
    const side = (activeModelSignal?.action ?? signalAlert.action) === 'SELL' ? 'SELL' : 'BUY';
    const stopLoss =
      activeModelSignal?.stopLoss && activeModelSignal.stopLoss > 0
        ? activeModelSignal.stopLoss
        : baseEntry > 0
          ? Number((side === 'SELL' ? baseEntry + slDist : baseEntry - slDist).toFixed(activeSpec.decimals))
          : 0;
    const takeProfit =
      activeModelSignal?.takeProfit && activeModelSignal.takeProfit > 0
        ? activeModelSignal.takeProfit
        : baseEntry > 0
          ? Number((side === 'SELL' ? baseEntry - tpDist : baseEntry + tpDist).toFixed(activeSpec.decimals))
          : 0;
    return { slPips, tpPips, stopLoss, takeProfit };
  }, [activeSymbol, activeSpec, activeDuration, activeModelSignal, isSameCorePair, signalAlert]);

  const headerAction = headerModelSignal?.action ?? (isSameCorePair ? signalAlert.action : 'WAIT');
  const headerBiasLabel = headerModelSignal
    ? `${headerModelSignal.interval.toUpperCase()} ${activeSymbol} Bias`
    : `${activeSymbol} Overview Bias`;
  const headerHeadline = headerModelSignal
    ? `${activeSymbol} · ${headerModelSignal.headline}`
    : isSameCorePair
      ? signalAlert.headline
      : syncedDesk?.dataSource === 'ERROR'
        ? `${activeSymbol} · Live feed unavailable`
        : `Loading live ${activeSymbol} 18-model signal...`;
  const headerReason = headerModelSignal
    ? headerModelSignal.reason
    : isSameCorePair
      ? signalAlert.reason
      : syncedDesk?.errorMessage || `Fetching real live ${activeSymbol} candles & macro drivers — no simulated prices.`;
  const headerSourceLabel = syncedDesk?.hasLiveData
    ? syncedDesk.marketClosed
      ? `Real ${syncedDesk.interval} feed · Closed`
      : is24x7Active
        ? `Live 24/7 ${syncedDesk.interval} feed`
        : `Live ${syncedDesk.interval} feed`
    : isSameCorePair && !syncedDesk && signalAlert.dataSource === 'LIVE'
      ? 'Live 1h feed'
      : syncedDesk?.dataSource === 'ERROR'
        ? 'Feed unavailable'
        : 'Loading live feed...';
  const headerSourceLive =
    Boolean(syncedDesk?.hasLiveData && !syncedDesk.marketClosed) ||
    (isSameCorePair && !syncedDesk && signalAlert.dataSource === 'LIVE');
  const headerTime = syncedDesk?.updatedAt
    ? `${syncedDesk.updatedAt} UTC`
    : isSameCorePair
      ? signalAlert.generatedAt
      : `${nowUtc.toISOString().slice(11, 16)} UTC`;

  const utcDecimal = nowUtc.getUTCHours() + nowUtc.getUTCMinutes() / 60;
  const openSessions = FOREX_SESSIONS.filter((s) => isSessionOpen(s, utcDecimal));
  const isLondonNyOverlap =
    openSessions.some((s) => s.id === 'LONDON') &&
    openSessions.some((s) => s.id === 'NEW_YORK');

  const [deskLayout, setDeskLayout] = useState<'focus' | 'all'>(() => {
    try {
      const saved = localStorage.getItem('aitken_desk_layout_v1');
      return saved === 'all' ? 'all' : 'focus';
    } catch {
      return 'focus';
    }
  });
  const [phoneTab, setPhoneTab] = useState<'chart' | 'ticket' | 'more'>('chart');
  const [volLiq, setVolLiq] = useState<VolLiqAssessment | null>(null);
  const [showVolRules, setShowVolRules] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem('aitken_desk_layout_v1', deskLayout);
    } catch {
      // ignore storage errors
    }
  }, [deskLayout]);

  const journalStats = useMemo(() => {
    const closed = journalEntries.filter((e) => e.outcome !== 'OPEN');
    const wins = closed.filter((e) => e.outcome === 'WIN');
    const losses = closed.filter((e) => e.outcome === 'LOSS');
    const netPnl = closed.reduce((sum, e) => sum + e.pnl, 0);
    const grossWin = wins.reduce((sum, e) => sum + e.pnl, 0);
    const grossLoss = Math.abs(losses.reduce((sum, e) => sum + e.pnl, 0));
    const winRate = closed.length > 0 ? (wins.length / closed.length) * 100 : 0;
    const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? 9.99 : 0;
    const expectancyR =
      closed.length > 0 ? closed.reduce((sum, e) => sum + e.rMultiple, 0) / closed.length : 0;
    return { netPnl, winRate, profitFactor, expectancyR, totalClosed: closed.length };
  }, [journalEntries]);

  const paperNetPnl = useMemo(
    () => paperTrades.reduce((sum, t) => sum + t.pnl, 0),
    [paperTrades],
  );

  const equityData = useMemo(() => {
    const sorted = [...journalEntries]
      .filter((e) => e.outcome !== 'OPEN')
      .sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
    let running = defaultBalance;
    const rows = [{ label: 'Start', balance: defaultBalance }];
    sorted.forEach((entry, idx) => {
      running += entry.pnl;
      rows.push({ label: `#${idx + 1}`, balance: Number(running.toFixed(2)) });
    });
    return rows;
  }, [journalEntries, defaultBalance]);

  const upcomingNews = useMemo(() => {
    const enabledCodes = new Set(newsAlerts.filter((a) => a.enabled).map((a) => a.eventCode));
    const list = liveEvents ?? [];
    return list.slice(0, 4).map((ev) => ({
      ...ev,
      alertEnabled: enabledCodes.has(ev.eventCode),
    }));
  }, [newsAlerts, liveEvents]);

  const formatCountdown = (mins: number) => {
    if (mins < 0) return 'Live now';
    if (mins < 60) return `${mins}m`;
    const d = Math.floor(mins / 1440);
    const h = Math.floor((mins % 1440) / 60);
    const m = mins % 60;
    if (d > 0) return `${d}d ${h}h`;
    return `${h}h ${m}m`;
  };

  return (
    <div className="space-y-6">
      {/* 1. PRIORITY: Compact Header + Live Signal Decision Banner */}
      <div className="relative overflow-hidden rounded-lg border border-stone-200 dark:border-white/10 theme-surface p-4 sm:p-5 space-y-3">
        {activeScene && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            <img
              src={activeScene.src}
              alt=""
              referrerPolicy="no-referrer"
              draggable={false}
              className="absolute inset-y-0 right-0 h-full w-full sm:w-[68%] object-cover object-center opacity-22 dark:opacity-28"
            />
            <div
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(90deg, var(--app-surface) 24%, color-mix(in srgb, var(--app-surface) 78%, transparent) 58%, color-mix(in srgb, var(--app-surface) 44%, transparent) 100%)',
              }}
            />
            <div
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(0deg, var(--app-surface) 0%, transparent 62%)',
              }}
            />
          </div>
        )}
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-stone-200/80 dark:border-white/10">
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100">
              Trading Desk
            </h1>
            <p className="text-xs text-stone-600 dark:text-stone-300/90">
              What to trade now → confirm green bar → size &amp; execute → monitor alerts &amp; journal.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              aria-label="Active trading instrument"
              value={activeSymbol}
              onChange={(e) => handleSelectInstrumentSymbol(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-mono font-semibold rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100"
            >
              {MARKET_CATEGORIES.map((cat) => (
                <optgroup key={cat.id} label={cat.title}>
                  {getInstrumentsByCategory(cat.id).map((inst) => (
                    <option key={inst.symbol} value={inst.symbol}>
                      {inst.symbol} — {inst.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <button
              onClick={onEnableNotifications}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-700 dark:text-stone-200 hover:opacity-90 whitespace-nowrap"
            >
              <Bell className="w-3.5 h-3.5 text-amber-500" />
              <span>{notifStatus === 'granted' ? 'Alerts On' : 'Notify Me'}</span>
            </button>
            <div className="inline-flex rounded-md border border-stone-300 dark:border-white/15 bg-stone-100/80 dark:bg-black/30 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setDeskLayout('focus')}
                className={`px-2.5 py-1 rounded transition-colors ${
                  deskLayout === 'focus'
                    ? 'bg-emerald-600 text-white'
                    : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
                }`}
                title="One-screen cockpit (side-by-side on laptop, quick tabs on phone)"
              >
                Focus
              </button>
              <button
                type="button"
                onClick={() => setDeskLayout('all')}
                className={`px-2.5 py-1 rounded transition-colors ${
                  deskLayout === 'all'
                    ? 'bg-amber-500 text-stone-950'
                    : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
                }`}
                title="Full stacked view"
              >
                All
              </button>
            </div>
            <button
              onClick={() => onNavigate('charts')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap shrink-0"
            >
              Live Charts
            </button>
            <button
              onClick={() => onNavigate('quant')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-stone-200 dark:border-white/15 theme-surface text-stone-700 dark:text-stone-200 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
            >
              Quant Lab
            </button>
          </div>
        </div>

        {onSelectMarketCategory && onSelectMarketInstrument && (
          <div className="relative z-10 pt-2">
            <MarketAssetSwitcher
              activeCategory={marketCategory}
              onSelectCategory={onSelectMarketCategory}
              selectedSymbol={activeSymbol}
              onSelectInstrument={onSelectMarketInstrument}
              compact
            />
          </div>
        )}

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
              <span className="font-semibold text-amber-600 dark:text-amber-400">
                {headerBiasLabel}
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  headerSourceLive
                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                    : 'text-amber-600 dark:text-amber-400 font-medium'
                }
              >
                {headerSourceLabel}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{headerTime}</span>
              <button
                type="button"
                onClick={onRefreshLiveData}
                disabled={isRefreshingLive}
                title="Refresh live FX rates, prices & news"
                className="inline-flex items-center gap-1 ml-1 font-medium text-stone-600 hover:text-amber-500 dark:text-stone-300 dark:hover:text-amber-400 disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${isRefreshingLive ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
            <div className="flex items-center gap-2.5">
              {headerAction === 'BUY' ? (
                <TrendingUp className="w-5 h-5 text-emerald-500 shrink-0" />
              ) : headerAction === 'SELL' ? (
                <TrendingDown className="w-5 h-5 text-rose-500 shrink-0" />
              ) : (
                <MinusCircle className="w-5 h-5 text-amber-500 shrink-0" />
              )}
              <h2 className="text-base sm:text-lg font-semibold text-stone-900 dark:text-stone-100">
                {headerHeadline}
              </h2>
            </div>
            <p className="text-xs text-stone-600 dark:text-stone-400 max-w-3xl">
              {headerReason}
            </p>
          </div>
          {(() => {
            const pairWin = getPairTradingWindow(activeSymbol);
            const slotNow = getPairCurrentSlotRating(activeSymbol, nowUtc.getTime());
            const compactBest = pairWin.bestWindowEat
              .replace(/\s*EAT/gi, '')
              .replace(/:00/g, '')
              .replace(/\s*&\s*/g, '/');
            const compactAvoid = pairWin.avoidWindowEat
              .replace(/\s*EAT/gi, '')
              .replace(/:00/g, '')
              .replace(/\s*&\s*/g, '/');
            const slotTone =
              slotNow.rating === 'BEST'
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : slotNow.rating === 'GOOD'
                  ? 'border-teal-500/35 bg-teal-500/10 text-teal-700 dark:text-teal-300'
                  : slotNow.rating === 'AVOID'
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                    : 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300';
            return (
              <div
                className="shrink-0 flex flex-wrap lg:flex-col lg:items-end items-center gap-1.5 font-mono tabular-nums"
                title={`${slotNow.advice}\nBest: ${pairWin.bestWindowEat}\nAvoid: ${pairWin.avoidWindowEat}`}
              >
                <div className="inline-flex items-center gap-1.5 text-[11px] whitespace-nowrap">
                  <span className="font-semibold text-stone-800 dark:text-stone-100">
                    {slotNow.eatClock}
                  </span>
                  <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold leading-none ${slotTone}`}>
                    {slotNow.rating}
                  </span>
                  <span className="text-[10px] text-stone-500 dark:text-stone-400">
                    {is24x7Active
                      ? '24/7 Live'
                      : openSessions.length > 0
                        ? openSessions.map((s) => s.name).join('/')
                        : 'Weekend'}
                  </span>
                </div>
                <div className="inline-flex items-center gap-1.5 text-[10px] whitespace-nowrap">
                  <span className="px-1.5 py-0.5 rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold">
                    Best {compactBest}
                  </span>
                  <span className="px-1.5 py-0.5 rounded border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 font-semibold">
                    Avoid {compactAvoid}
                  </span>
                </div>
                {volLiq && (
                  <div className="inline-flex items-center gap-1.5 text-[10px] whitespace-nowrap">
                    <span
                      className={`px-1.5 py-0.5 rounded border font-bold leading-none ${
                        volLiq.verdict === 'TRADE'
                          ? 'border-emerald-500/45 bg-emerald-600 text-white'
                          : volLiq.verdict === 'SELECTIVE'
                            ? 'border-teal-500/45 bg-teal-600 text-white'
                            : volLiq.verdict === 'WAIT'
                              ? 'border-amber-500/45 bg-amber-500 text-stone-950'
                              : 'border-rose-500/45 bg-rose-600 text-white'
                      }`}
                      title={`${volLiq.headline} — ${volLiq.entryAdvice}`}
                    >
                      {volLiq.verdict}
                    </span>
                    <span className="font-semibold text-stone-700 dark:text-stone-200">
                      V:{volLiq.volatility} · L:{volLiq.liquidity}
                    </span>
                    <span className="text-stone-500 dark:text-stone-400">
                      ({volLiq.sizeHint})
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowVolRules((v) => !v)}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-stone-300 dark:border-white/15 bg-white/70 dark:bg-black/30 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 font-sans font-semibold"
                    >
                      <span>Rules</span>
                      {showVolRules ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    </button>
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        {showVolRules && (
          <div className="pt-3 border-t border-stone-200 dark:border-white/10 space-y-2">
            {volLiq && (
              <p className="text-[11px] text-stone-700 dark:text-stone-200">
                <strong>Now ({activeSymbol}):</strong> {volLiq.headline}. {volLiq.reason}{' '}
                <strong>Entry:</strong> {volLiq.entryAdvice} <strong>Risk:</strong> {volLiq.stopAdvice}
              </p>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[10px] border-collapse">
                <thead>
                  <tr className="text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10 font-mono">
                    <th className="py-1 pr-2">Volatility</th>
                    <th className="py-1 pr-2">Liquidity</th>
                    <th className="py-1 pr-2">Action</th>
                    <th className="py-1 pr-2">Size</th>
                    <th className="py-1">When to Trade</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200/60 dark:divide-white/5">
                  {VOL_LIQ_PLAYBOOK.map((row) => (
                    <tr key={row.id} className="text-stone-700 dark:text-stone-200">
                      <td className="py-1.5 pr-2 font-mono whitespace-nowrap">{row.vol}</td>
                      <td className="py-1.5 pr-2 font-mono whitespace-nowrap">{row.liq}</td>
                      <td className="py-1.5 pr-2 whitespace-nowrap">
                        <span
                          className={`px-1.5 py-0.5 rounded font-mono font-bold text-[9px] ${
                            row.verdict === 'TRADE'
                              ? 'bg-emerald-600 text-white'
                              : row.verdict === 'SELECTIVE'
                                ? 'bg-teal-600 text-white'
                                : row.verdict === 'WAIT'
                                  ? 'bg-amber-500 text-stone-950'
                                  : 'bg-rose-600 text-white'
                          }`}
                        >
                          {row.verdict}
                        </span>
                      </td>
                      <td className="py-1.5 pr-2 font-mono whitespace-nowrap">{row.size}</td>
                      <td className="py-1.5 text-stone-600 dark:text-stone-300">{row.whenToUse}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Phone & Tablet Quick One-Screen Tab Switcher (Focus mode only) */}
      {deskLayout === 'focus' && (
        <div className="xl:hidden sticky top-2 z-20 grid grid-cols-3 gap-1 p-1 rounded-lg border border-stone-300 dark:border-white/15 bg-white/95 dark:bg-[#0d1512]/95 backdrop-blur-md shadow-sm text-xs font-semibold">
          {(
            [
              { id: 'chart', label: 'Chart & Shield' },
              { id: 'ticket', label: 'Trade Ticket' },
              { id: 'more', label: 'Scan & News' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setPhoneTab(t.id)}
              className={`py-2 px-2 rounded-md transition-colors whitespace-nowrap ${
                phoneTab === t.id
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/5'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {/* 2 & 3. Single-Screen Cockpit (side-by-side on xl+ in Focus mode) or Stacked All mode */}
      <div
        className={
          deskLayout === 'focus'
            ? 'grid grid-cols-1 xl:grid-cols-12 gap-5 items-start'
            : 'space-y-6'
        }
      >
        <div
          className={
            deskLayout === 'focus'
              ? `xl:col-span-7 min-w-0 ${phoneTab !== 'chart' ? 'hidden xl:block' : ''}`
              : ''
          }
        >
          <MarketModelChart
            signalPair={activeSymbol}
            baseCurrency={baseCurrency}
            liveDataset={liveDataset}
            paperTrades={paperTrades}
            signalAlert={signalAlert}
            stopLoss={ticketMetrics.stopLoss}
            takeProfit={ticketMetrics.takeProfit}
            isBotRunning={isBotRunning}
            onVolLiqChange={setVolLiq}
            onActiveSignalChange={setDeskSignalSync}
          />
        </div>

        <div
          className={
            deskLayout === 'focus'
              ? `xl:col-span-5 xl:sticky xl:top-4 min-w-0 ${phoneTab !== 'ticket' ? 'hidden xl:block' : ''}`
              : ''
          }
        >
          <div className="rounded-lg border border-stone-200 dark:border-white/10 theme-surface p-4 sm:p-5 space-y-4">
            <TradeExecutionDesk
              baseCurrency={baseCurrency}
              defaultBalance={defaultBalance}
              signalPair={activeSymbol}
              onSelectPair={handleSelectInstrumentSymbol}
              signalAlert={signalAlert}
              activeModelSignal={activeModelSignal}
              horizons={horizons}
              nowUtc={nowUtc}
              onRecordClosedPaperTrade={onRecordClosedPaperTrade}
              volLiq={volLiq}
              marketClosed={
                syncedDesk ? syncedDesk.marketClosed : is24x7Active ? false : undefined
              }
              is24x7Instrument={is24x7Active}
              onNavigate={(v) => onNavigate(v)}
            />

            <div className="pt-3 border-t border-stone-200 dark:border-white/10 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
                  Trade Budget by Time Horizon ({formatMoney(defaultBalance, baseCurrency)})
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {horizons.map((h) => (
                  <div
                    key={h.id}
                    className="rounded-md border border-stone-200 dark:border-white/10 bg-stone-50/70 dark:bg-black/20 px-2.5 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-stone-600 dark:text-stone-300 font-medium">{h.label}</span>
                      <span
                        className={`text-[10px] font-mono font-semibold ${
                          h.status === 'READY'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : h.status === 'PAUSED'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {h.status}
                      </span>
                    </div>
                    <div className="font-mono font-semibold tabular-nums text-stone-900 dark:text-stone-100 mt-0.5">
                      {formatMoney(h.tradeRiskAmount, baseCurrency)}
                    </div>
                    <div className="text-[10px] font-mono tabular-nums text-stone-500 dark:text-stone-400">
                      Cap {formatMoney(h.maxPeriodRiskAmount, baseCurrency)} · {h.suggestedLots.toFixed(2)} lots
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 4–8. Secondary Sections (shown directly below on laptop, or inside Scan & News tab on phone Focus mode) */}
      <div className={`space-y-6 ${deskLayout === 'focus' && phoneTab !== 'more' ? 'hidden xl:block' : ''}`}>

      {/* 4. Scan Other Currency Pairs */}
      <MarketTape
        signalPair={signalPair}
        onSelectPair={onSelectSignalPair}
        liveDataset={liveDataset}
      />

      {/* 5. Price Alerts, Bell & Pre-Trade Discipline */}
      <PriceAlertsDesk
        signalPair={signalPair}
        signalAlert={signalAlert}
        liveDataset={liveDataset}
        nowUtc={nowUtc}
        baseCurrency={baseCurrency}
        defaultBalance={defaultBalance}
        journalEntries={journalEntries}
        paperTrades={paperTrades}
        onAlertFired={(msg) => {
          if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
            onEnableNotifications();
          }
          onNotify?.(msg);
        }}
      />

      {/* 6. Key Trading Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 border border-stone-200 dark:border-white/10 rounded-lg theme-surface divide-y sm:divide-y-0 sm:divide-x divide-stone-200 dark:divide-white/10">
        <div className="p-5">
          <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
            Journal Net P&amp;L
          </div>
          <div
            className={`mt-2 text-2xl font-mono font-semibold tabular-nums ${
              journalStats.netPnl >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatMoney(journalStats.netPnl, baseCurrency, true)}
          </div>
          <div className="mt-1.5 text-xs text-stone-500 dark:text-stone-400 font-mono tabular-nums">
            {journalStats.totalClosed} closed · {journalStats.expectancyR >= 0 ? '+' : ''}
            {journalStats.expectancyR.toFixed(2)}R avg
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
            Win Rate &amp; Profit Factor
          </div>
          <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-stone-900 dark:text-stone-100">
            {journalStats.winRate.toFixed(1)}%
          </div>
          <div className="mt-1.5 text-xs text-stone-500 dark:text-stone-400 font-mono tabular-nums">
            PF {journalStats.profitFactor.toFixed(2)} · Realized journal
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
            Active Market Sessions
          </div>
          <div className="mt-2 text-2xl font-semibold text-stone-900 dark:text-stone-100 truncate">
            {openSessions.length > 0 ? openSessions.map((s) => s.name).join(' / ') : 'Weekend'}
          </div>
          <div className="mt-1.5 text-xs text-stone-500 dark:text-stone-400 font-mono tabular-nums">
            {isLondonNyOverlap ? 'Peak London–NY overlap' : `${nowUtc.toISOString().slice(11, 16)} UTC`}
          </div>
        </div>
      </div>

      {/* 7. Upcoming High-Impact News & Journal Equity */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-stretch">
        <div className="rounded-lg border border-stone-200 dark:border-white/10 theme-surface p-6 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-4">
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              Upcoming High-Impact News
            </h2>
            <button
              onClick={() => onNavigate('sessions')}
              className="text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap shrink-0"
            >
              Manage alerts
            </button>
          </div>

          <div className="divide-y divide-stone-200 dark:divide-white/10 flex-1">
            {upcomingNews.length === 0 ? (
              <div className="py-5 text-xs text-stone-500 dark:text-stone-400">
                No live high- or medium-impact news releases scheduled in the current feed. (Holiday or quiet session — confirm on Forex Factory if needed.)
              </div>
            ) : (
              upcomingNews.map((ev) => (
                <div key={ev.eventCode} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-stone-900 dark:text-stone-100 truncate">
                      {ev.eventTitle}
                    </div>
                    <div className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
                      {ev.currency} · {ev.impact === 'HIGH' ? 'High impact' : 'Medium impact'} · Forecast{' '}
                      <span className="font-mono tabular-nums">{ev.forecast}</span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-mono font-medium tabular-nums text-amber-600 dark:text-amber-400">
                      in {formatCountdown(ev.offsetMinutesFromNow)}
                    </div>
                    <div className="text-[11px] text-stone-500 mt-0.5">
                      {ev.alertEnabled ? 'Alert on' : 'Muted'}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="mt-4 pt-4 border-t border-stone-200 dark:border-white/10 grid grid-cols-2 gap-3">
            <button
              onClick={() => onNavigate('calculator')}
              className="px-3 py-2 text-xs font-medium text-stone-800 dark:text-stone-200 bg-stone-100 dark:bg-white/10 hover:bg-stone-200 dark:hover:bg-white/15 rounded-md transition-colors whitespace-nowrap"
            >
              Size a Position
            </button>
            <button
              onClick={() => onNavigate('sessions')}
              className="px-3 py-2 text-xs font-medium text-stone-800 dark:text-stone-200 bg-stone-100 dark:bg-white/10 hover:bg-stone-200 dark:hover:bg-white/15 rounded-md transition-colors whitespace-nowrap"
            >
              Best Hours (EAT)
            </button>
          </div>
        </div>

        <div className="xl:col-span-2 rounded-lg border border-stone-200 dark:border-white/10 theme-surface p-6 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                Realized Journal Equity
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Cumulative balance progression from {formatMoney(defaultBalance, baseCurrency)} starting capital
              </p>
            </div>
            <button
              onClick={() => onNavigate('journal')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap shrink-0"
            >
              Open journal <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="h-64 w-full flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={equityData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="equityGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10B981" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(168,162,158,0.16)" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: '#A8A29E', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fill: '#A8A29E', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  domain={['dataMin - 150', 'dataMax + 150']}
                  width={68}
                  tickFormatter={(v) => `$${Math.round(v).toLocaleString()}`}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#111815',
                    borderColor: '#1F3A30',
                    borderRadius: '6px',
                    fontSize: '12px',
                    color: '#F5F5F4',
                  }}
                  formatter={(val: unknown) => [formatMoney(Number(val), baseCurrency), 'Equity']}
                />
                <Area type="monotone" dataKey="balance" stroke="#10B981" strokeWidth={2.2} fill="url(#equityGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* 8. Recent Journal Logs */}
      <div className="grid grid-cols-1 gap-6">
        <div className="rounded-lg border border-stone-200 dark:border-white/10 theme-surface overflow-hidden">
          <div className="px-6 py-4 flex items-center justify-between border-b border-stone-200 dark:border-white/10">
            <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              Recent Journal Logs
            </h2>
            <button
              onClick={() => onNavigate('journal')}
              className="text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap"
            >
              View all
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                <tr>
                  <th className="px-6 py-2.5 font-medium">Pair / Side</th>
                  <th className="px-3 py-2.5 font-medium">Entry</th>
                  <th className="px-3 py-2.5 font-medium text-right">R-Mult</th>
                  <th className="px-6 py-2.5 font-medium text-right">Net P&amp;L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200 dark:divide-white/10">
                {journalEntries.slice(0, 4).map((j) => (
                  <tr key={j.id} className="hover:bg-stone-50 dark:hover:bg-white/5 transition-colors">
                    <td className="px-6 py-3 font-medium text-stone-900 dark:text-stone-100 whitespace-nowrap">
                      <span className="font-mono">{j.pair}</span>
                      <span className="text-stone-400 mx-1.5">·</span>
                      <span className={j.direction === 'BUY' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                        {j.direction}
                      </span>
                    </td>
                    <td className="px-3 py-3 font-mono tabular-nums text-stone-600 dark:text-stone-300">
                      {formatPrice(j.entryPrice, j.pair)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-stone-600 dark:text-stone-300">
                      {j.rMultiple >= 0 ? '+' : ''}{j.rMultiple.toFixed(2)}R
                    </td>
                    <td className={`px-6 py-3 text-right font-mono font-medium tabular-nums ${j.pnl > 0 ? 'text-emerald-600 dark:text-emerald-400' : j.pnl < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-stone-500'}`}>
                      {formatMoney(j.pnl, baseCurrency, true)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}
