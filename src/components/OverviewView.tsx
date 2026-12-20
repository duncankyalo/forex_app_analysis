import { useMemo } from 'react';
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
} from 'lucide-react';
import { TradeExecutionDesk, type ClosedGuardedTradeResult } from './TradeExecutionDesk';
import { MarketModelChart } from './MarketModelChart';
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
  ALL_PAIRS,
  ECONOMIC_EVENTS,
  FOREX_SESSIONS,
  PAIR_SPECS,
  formatMoney,
  formatPrice,
  isSessionOpen,
} from '../lib/forexMath';
import type { CombinedSignalAlert } from '../lib/signalEngine';
import type { MultiPairDataset } from '../lib/quantEngine';

export interface CustomPaperOrder {
  direction: 'BUY' | 'SELL';
  lots: number;
  stopLoss: number;
  takeProfit: number;
  brokerName: 'Pepperstone' | 'Exness';
  timeframeLabel: string;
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

const DURATION_OPTIONS = [
  { id: 'minutes' as const, label: 'Minutes', code: 'M15', slMult: 0.65, rr: 1.8 },
  { id: 'hours' as const, label: 'Hours', code: 'H4', slMult: 1.0, rr: 2.1 },
  { id: 'weeks' as const, label: 'Weeks', code: 'W1', slMult: 2.4, rr: 2.2 },
  { id: 'months' as const, label: 'Months', code: 'MN', slMult: 4.2, rr: 2.4 },
];

interface OverviewViewProps {
  accessToken: string | null;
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
  liveEvents: EconomicEvent[] | null;
  liveDataset: MultiPairDataset | null;
  onRefreshLiveData: () => void;
  isRefreshingLive: boolean;
}

export function OverviewView({
  accessToken,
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
  liveEvents,
  liveDataset,
  onRefreshLiveData,
  isRefreshingLive,
}: OverviewViewProps) {
  const activeBroker = BROKER_OPTIONS[0];
  const activeDuration = DURATION_OPTIONS[1];
  const ticketMetrics = useMemo(() => {
    const spec = PAIR_SPECS[signalPair];
    const baseSlPips = signalPair === 'XAU/USD' ? 45 : signalPair.includes('JPY') ? 24 : 18;
    const slPips = Math.max(5, Math.round(baseSlPips * activeDuration.slMult));
    const tpPips = Math.round(slPips * activeDuration.rr);
    const slDist = slPips * spec.pipSize;
    const tpDist = tpPips * spec.pipSize;
    const side = signalAlert.action === 'SELL' ? 'SELL' : 'BUY';
    const stopLoss = Number(
      (side === 'SELL' ? signalAlert.entryPrice + slDist : signalAlert.entryPrice - slDist).toFixed(spec.decimals),
    );
    const takeProfit = Number(
      (side === 'SELL' ? signalAlert.entryPrice - tpDist : signalAlert.entryPrice + tpDist).toFixed(spec.decimals),
    );
    return { slPips, tpPips, stopLoss, takeProfit };
  }, [signalPair, activeDuration, signalAlert]);
  const customLots = Math.max(0.01, Number((signalAlert.suggestedLots || 0.1).toFixed(2)));

  const utcDecimal = nowUtc.getUTCHours() + nowUtc.getUTCMinutes() / 60;
  const openSessions = FOREX_SESSIONS.filter((s) => isSessionOpen(s, utcDecimal));
  const isLondonNyOverlap =
    openSessions.some((s) => s.id === 'LONDON') &&
    openSessions.some((s) => s.id === 'NEW_YORK');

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
    const list = liveEvents && liveEvents.length > 0 ? liveEvents : ECONOMIC_EVENTS;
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
      {/* Intro row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100">
            Trading Overview
          </h1>
          <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">
            Combined Buy/Sell signal alerts, risk sizing, journal analytics, and live session timing.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            onClick={() => onNavigate('quant')}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-stone-200 dark:border-white/15 theme-surface text-stone-700 dark:text-stone-200 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
          >
            Open Quant Lab
          </button>
          <button
            onClick={onToggleBot}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              isBotRunning
                ? 'bg-rose-600 hover:bg-rose-500 text-white'
                : 'bg-amber-500 hover:bg-amber-400 text-stone-950'
            }`}
          >
            {isBotRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isBotRunning ? 'Pause Demo Bot' : 'Start Demo Bot'}
          </button>
        </div>
      </div>

      {/* Combined Signal Alert Card — User reviews alert and hits Buy or Sell manually */}
      <div className="rounded-lg border border-stone-200 dark:border-white/10 theme-surface p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-amber-600 dark:text-amber-400">
                Signal Alert Desk
              </span>
              <span
                className={`px-2 py-0.5 text-[10px] font-mono font-semibold rounded border ${
                  signalAlert.dataSource === 'LIVE'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                }`}
              >
                {signalAlert.dataSource === 'LIVE' ? 'LIVE 1H FEED' : 'SAMPLE FALLBACK'}
              </span>
              <span className="text-stone-400">·</span>
              <span className="font-mono text-stone-500 dark:text-stone-400 tabular-nums">
                {signalAlert.generatedAt}
              </span>
              <button
                type="button"
                onClick={onRefreshLiveData}
                disabled={isRefreshingLive}
                title="Refresh live FX rates, prices & news"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-500 hover:text-amber-500 dark:text-stone-400 dark:hover:text-amber-400 disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${isRefreshingLive ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            <div className="flex items-center gap-2.5">
              {signalAlert.action === 'BUY' ? (
                <TrendingUp className="w-5 h-5 text-emerald-500 shrink-0" />
              ) : signalAlert.action === 'SELL' ? (
                <TrendingDown className="w-5 h-5 text-rose-500 shrink-0" />
              ) : (
                <MinusCircle className="w-5 h-5 text-amber-500 shrink-0" />
              )}
              <h2 className="text-base sm:text-lg font-semibold text-stone-900 dark:text-stone-100">
                {signalAlert.headline}
              </h2>
            </div>

            <p className="text-xs text-stone-600 dark:text-stone-400 max-w-2xl">
              {signalAlert.reason}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              aria-label="Signal pair"
              value={signalPair}
              onChange={(e) => onSelectSignalPair(e.target.value as ForexPair)}
              className="px-2.5 py-2 text-xs font-mono font-medium rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100"
            >
              {ALL_PAIRS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>

            <button
              onClick={onEnableNotifications}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-700 dark:text-stone-200 hover:opacity-90 whitespace-nowrap"
            >
              <Bell className="w-3.5 h-3.5 text-amber-500" />
              <span>{notifStatus === 'granted' ? 'Alerts On' : 'Notify Me'}</span>
            </button>

            <button
              onClick={() =>
                onManualPaperAction({
                  direction: 'BUY',
                  lots: customLots,
                  stopLoss: ticketMetrics.stopLoss,
                  takeProfit: ticketMetrics.takeProfit,
                  brokerName: activeBroker.id,
                  timeframeLabel: `${activeDuration.label} (${activeDuration.code})`,
                })
              }
              className="px-4 py-2 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap"
            >
              Quick Paper BUY
            </button>
            <button
              onClick={() =>
                onManualPaperAction({
                  direction: 'SELL',
                  lots: customLots,
                  stopLoss: ticketMetrics.stopLoss,
                  takeProfit: ticketMetrics.takeProfit,
                  brokerName: activeBroker.id,
                  timeframeLabel: `${activeDuration.label} (${activeDuration.code})`,
                })
              }
              className="px-4 py-2 text-xs font-semibold rounded-md bg-rose-600 hover:bg-rose-500 text-white transition-colors whitespace-nowrap"
            >
              Quick Paper SELL
            </button>
          </div>
        </div>

        <TradeExecutionDesk
          accessToken={accessToken}
          baseCurrency={baseCurrency}
          defaultBalance={defaultBalance}
          signalPair={signalPair}
          signalAlert={signalAlert}
          horizons={horizons}
          nowUtc={nowUtc}
          onRecordClosedPaperTrade={onRecordClosedPaperTrade}
        />

        <div className="pt-4 border-t border-stone-200 dark:border-white/10 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
              Trade Budget by Time Horizon (Planned balance: {formatMoney(defaultBalance, baseCurrency)})
            </span>
            <button
              type="button"
              onClick={() => onNavigate('funding')}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap"
            >
              <span>Funding &amp; SMS Alerts</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {horizons.map((h) => (
              <div
                key={h.id}
                className="rounded-md border border-stone-200 dark:border-white/10 bg-stone-50/70 dark:bg-black/20 px-3 py-2 text-xs"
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

      <MarketModelChart
        signalPair={signalPair}
        baseCurrency={baseCurrency}
        liveDataset={liveDataset}
        paperTrades={paperTrades}
        signalAlert={signalAlert}
        stopLoss={ticketMetrics.stopLoss}
        takeProfit={ticketMetrics.takeProfit}
        isBotRunning={isBotRunning}
      />

      {/* 4-column summary strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 border border-stone-200 dark:border-white/10 rounded-lg theme-surface divide-y sm:divide-y-0 sm:divide-x divide-stone-200 dark:divide-white/10">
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
            Demo Bot Account
          </div>
          <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-stone-900 dark:text-stone-100">
            {formatMoney(defaultBalance + paperNetPnl, baseCurrency)}
          </div>
          <div
            className={`mt-1.5 text-xs font-mono tabular-nums ${
              paperNetPnl >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatMoney(paperNetPnl, baseCurrency, true)} · {paperTrades.length} paper fills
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

      {/* Main 2-column split */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-stretch">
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
            {upcomingNews.map((ev) => (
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
            ))}
          </div>

          <div className="mt-4 pt-4 border-t border-stone-200 dark:border-white/10 grid grid-cols-2 gap-3">
            <button
              onClick={() => onNavigate('calculator')}
              className="px-3 py-2 text-xs font-medium text-stone-800 dark:text-stone-200 bg-stone-100 dark:bg-white/10 hover:bg-stone-200 dark:hover:bg-white/15 rounded-md transition-colors whitespace-nowrap"
            >
              Size a Position
            </button>
            <button
              onClick={() => onNavigate('bot')}
              className="px-3 py-2 text-xs font-medium text-stone-800 dark:text-stone-200 bg-stone-100 dark:bg-white/10 hover:bg-stone-200 dark:hover:bg-white/15 rounded-md transition-colors whitespace-nowrap"
            >
              Backtest Rules
            </button>
          </div>
        </div>
      </div>

      {/* Bottom: Active Strategies & Recent Journal Entries */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="rounded-lg border border-stone-200 dark:border-white/10 theme-surface overflow-hidden">
          <div className="px-6 py-4 flex items-center justify-between border-b border-stone-200 dark:border-white/10">
            <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              Configured Bot Strategies
            </h2>
            <button
              onClick={() => onNavigate('bot')}
              className="text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap"
            >
              Open bot desk
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                <tr>
                  <th className="px-6 py-2.5 font-medium">Strategy</th>
                  <th className="px-3 py-2.5 font-medium">Pair / TF</th>
                  <th className="px-3 py-2.5 font-medium text-right">Return</th>
                  <th className="px-3 py-2.5 font-medium text-right">Max DD</th>
                  <th className="px-6 py-2.5 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200 dark:divide-white/10">
                {strategies.slice(0, 4).map((s) => (
                  <tr key={s.id} className="hover:bg-stone-50 dark:hover:bg-white/5 transition-colors">
                    <td className="px-6 py-3 font-medium text-stone-900 dark:text-stone-100">{s.name}</td>
                    <td className="px-3 py-3 text-stone-600 dark:text-stone-400 font-mono whitespace-nowrap">
                      {s.pair} · {s.timeframe}
                    </td>
                    <td className={`px-3 py-3 text-right font-mono tabular-nums ${s.lastBacktestReturnPct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {s.lastBacktestReturnPct >= 0 ? '+' : ''}{s.lastBacktestReturnPct.toFixed(1)}%
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-stone-600 dark:text-stone-300">
                      -{s.lastBacktestDrawdownPct.toFixed(1)}%
                    </td>
                    <td className="px-6 py-3 text-right whitespace-nowrap text-stone-600 dark:text-stone-400">
                      {s.status === 'DEMO_ACTIVE' ? 'Active' : 'Paused'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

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
  );
}
