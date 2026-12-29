import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  ResponsiveContainer,
} from 'recharts';
import {
  ExternalLink,
  Maximize2,
  Minimize2,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { AppTheme, AppView, ForexPair } from '../types/trading';
import { ALL_PAIRS, PAIR_SPECS, formatPrice } from '../lib/forexMath';
import type { CombinedSignalAlert } from '../lib/signalEngine';
import type { MultiPairDataset } from '../lib/quantEngine';

interface LiveChartsViewProps {
  signalPair: ForexPair;
  onSelectSignalPair: (pair: ForexPair) => void;
  signalAlert: CombinedSignalAlert;
  theme: AppTheme;
  liveDataset: MultiPairDataset | null;
  onRefreshLiveData: () => void;
  isRefreshingLive: boolean;
  onNavigate: (view: AppView) => void;
}

type ChartInterval = '1' | '5' | '15' | '60' | '240' | 'D' | 'W' | 'M';

const TV_INTERVALS: { id: ChartInterval; label: string }[] = [
  { id: '1', label: '1m' },
  { id: '5', label: '5m' },
  { id: '15', label: '15m' },
  { id: '60', label: '1h' },
  { id: '240', label: '4h' },
  { id: 'D', label: '1D' },
  { id: 'W', label: '1W' },
  { id: 'M', label: '1M' },
];

const LIVE_FEED_SYMBOLS: Record<ForexPair, string> = {
  'EUR/USD': 'FX_IDC:EURUSD',
  'GBP/USD': 'FX_IDC:GBPUSD',
  'USD/JPY': 'FX_IDC:USDJPY',
  'USD/CHF': 'FX_IDC:USDCHF',
  'AUD/USD': 'FX_IDC:AUDUSD',
  'USD/CAD': 'FX_IDC:USDCAD',
  'EUR/JPY': 'FX_IDC:EURJPY',
  'GBP/JPY': 'FX_IDC:GBPJPY',
  'XAU/USD': 'FX_IDC:XAUUSD',
};

const LIGHT_THEMES: ReadonlySet<AppTheme> = new Set(['paper', 'alpine']);

function TradingViewChart({
  symbol,
  interval,
  isLight,
  studies,
  fullScreen,
  tall,
}: {
  symbol: string;
  interval: ChartInterval;
  isLight: boolean;
  studies: string[];
  fullScreen: boolean;
  tall: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [embedBlocked, setEmbedBlocked] = useState(false);

  const studiesKey = studies.join(',');

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setEmbedBlocked(false);
    el.innerHTML = '';

    const widgetDiv = document.createElement('div');
    widgetDiv.className = 'tradingview-widget-container__widget';
    widgetDiv.style.width = '100%';
    widgetDiv.style.height = '100%';
    el.appendChild(widgetDiv);

    const script = document.createElement('script');
    script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
    script.type = 'text/javascript';
    script.async = true;
    script.onerror = () => setEmbedBlocked(true);
    script.textContent = JSON.stringify({
      autosize: true,
      symbol,
      interval,
      timezone: 'Africa/Nairobi',
      theme: isLight ? 'light' : 'dark',
      style: '1',
      locale: 'en',
      backgroundColor: isLight ? 'rgba(255, 253, 248, 1)' : 'rgba(15, 16, 15, 1)',
      gridColor: isLight ? 'rgba(28, 25, 23, 0.08)' : 'rgba(255, 255, 255, 0.06)',
      allow_symbol_change: true,
      hide_top_toolbar: false,
      hide_legend: false,
      save_image: false,
      calendar: false,
      support_host: 'https://www.tradingview.com',
      studies: studiesKey ? studiesKey.split(',') : [],
    });
    el.appendChild(script);

    return () => {
      el.innerHTML = '';
    };
  }, [symbol, interval, isLight, studiesKey]);

  const heightClass = fullScreen
    ? 'flex-1 min-h-0 h-full'
    : tall
      ? 'h-[72vh] min-h-[540px]'
      : 'h-[520px] sm:h-[580px]';

  if (embedBlocked) {
    return (
      <div
        className={`${heightClass} rounded-lg border border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-black/40 flex flex-col items-center justify-center p-6 text-center gap-3`}
      >
        <p className="text-sm font-semibold text-stone-800 dark:text-stone-100">
          Live TradingView embed could not load in this browser.
        </p>
        <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md">
          An ad blocker, firewall, or offline connection may be blocking s3.tradingview.com. Your live market sparklines below are still running from the server feed.
        </p>
        <a
          href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(symbol)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white"
        >
          <span>Open Live Chart Externally</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
    );
  }

  return (
    <div
      className={`${heightClass} w-full ${fullScreen ? '' : 'rounded-lg border border-stone-200 dark:border-white/10'} overflow-hidden bg-white dark:bg-[#0f100f]`}
    >
      <div
        ref={containerRef}
        className="tradingview-widget-container w-full h-full"
      />
    </div>
  );
}

export function LiveChartsView({
  signalPair,
  onSelectSignalPair,
  signalAlert,
  theme,
  liveDataset,
  onRefreshLiveData,
  isRefreshingLive,
  onNavigate,
}: LiveChartsViewProps) {
  const [interval, setInterval] = useState<ChartInterval>('15');
  const [tallMode, setTallMode] = useState(false);
  const [fullScreen, setFullScreen] = useState(false);
  const chartShellRef = useRef<HTMLDivElement | null>(null);
  const [showEma, setShowEma] = useState(true);
  const [showRsi, setShowRsi] = useState(true);
  const [showMacd, setShowMacd] = useState(false);
  const [showBb, setShowBb] = useState(false);

  const isLight = LIGHT_THEMES.has(theme);
  const tvSymbol = LIVE_FEED_SYMBOLS[signalPair];

  const toggleFullScreen = () => {
    setFullScreen((prev) => {
      const next = !prev;
      const node = chartShellRef.current;
      if (next && node && typeof node.requestFullscreen === 'function') {
        void node.requestFullscreen().catch(() => {
          // iframe-safe fixed overlay fallback remains active
        });
      } else if (!next && document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        void document.exitFullscreen().catch(() => {});
      }
      return next;
    });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && fullScreen) {
        setFullScreen(false);
      }
    };
    const onFsChange = () => {
      if (!document.fullscreenElement && fullScreen) {
        setFullScreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, [fullScreen]);

  const studies = useMemo(() => {
    const out: string[] = [];
    if (showEma) out.push('STD;EMA');
    if (showBb) out.push('STD;Bollinger_Bands');
    if (showRsi) out.push('STD;RSI');
    if (showMacd) out.push('STD;MACD');
    return out;
  }, [showEma, showRsi, showMacd, showBb]);

  const sparkCards = useMemo(() => {
    return ALL_PAIRS.map((pair) => {
      const spec = PAIR_SPECS[pair];
      const series = liveDataset?.prices[pair] ?? [];
      const tail = series.slice(-36);
      const last = tail[tail.length - 1] ?? spec.referencePrice;
      const first = tail[0] ?? last;
      const diffPips = (last - first) / spec.pipSize;
      const pct = first > 0 ? ((last - first) / first) * 100 : 0;
      const points = tail.map((val, idx) => ({ idx, val }));
      const min = tail.length ? Math.min(...tail) : last;
      const max = tail.length ? Math.max(...tail) : last;
      return {
        pair,
        last,
        diffPips,
        pct,
        positive: diffPips >= 0,
        points,
        hasLive: tail.length >= 6,
        rangeLabel: `${formatPrice(min, pair)} – ${formatPrice(max, pair)}`,
        spread: spec.typicalSpreadPips,
      };
    });
  }, [liveDataset]);

  const actionClass =
    signalAlert.action === 'BUY'
      ? 'bg-emerald-600 text-white'
      : signalAlert.action === 'SELL'
        ? 'bg-rose-600 text-white'
        : 'bg-amber-500/20 text-amber-800 dark:text-amber-200 border border-amber-500/30';

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-stone-200 dark:border-white/10 pb-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-stone-900 dark:text-stone-100">
            Live Market Charts
          </h1>
          <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400 mt-1">
            Real-time streaming <strong className="text-stone-800 dark:text-stone-200">{signalPair}</strong> candles (EAT / Nairobi clock) paired with your server FX feed below.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('overview')}
            className="px-3 py-1.5 text-xs font-semibold rounded-md border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/5"
          >
            Open Entry Shield &amp; Ticket
          </button>
          <a
            href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(tvSymbol)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/5"
          >
            <span>Pop Out</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <button
            type="button"
            onClick={() => setTallMode((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/5"
          >
            {tallMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>{tallMode ? 'Compact' : 'Tall'}</span>
          </button>
          <button
            type="button"
            onClick={toggleFullScreen}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Full Screen</span>
          </button>
        </div>
      </div>

      {/* Pair Picker + Signal Strip */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {ALL_PAIRS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => onSelectSignalPair(p)}
              className={`px-2.5 py-1.5 text-xs font-mono font-semibold rounded-md border transition-colors ${
                signalPair === p
                  ? 'border-amber-500 bg-amber-500/15 text-stone-900 dark:text-stone-100'
                  : 'border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-white/5'
              }`}
            >
              {p}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
          <span className={`px-2 py-0.5 rounded font-bold ${actionClass}`}>
            {signalAlert.action} ({signalAlert.buyVotes}B/{signalAlert.sellVotes}S)
          </span>
          <span className="text-stone-600 dark:text-stone-300">
            SL <strong className="text-rose-600 dark:text-rose-400">{formatPrice(signalAlert.stopLoss, signalPair)}</strong>
          </span>
          <span className="text-stone-600 dark:text-stone-300">
            TP <strong className="text-emerald-600 dark:text-emerald-400">{formatPrice(signalAlert.takeProfit, signalPair)}</strong>
          </span>
          <span className="text-stone-500 dark:text-stone-400">
            Std spread {PAIR_SPECS[signalPair].typicalSpreadPips}p
          </span>
        </div>
      </div>

      {/* Timeframe & Live Indicators Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-md border border-stone-200 dark:border-white/10 p-0.5 bg-stone-100/70 dark:bg-black/30">
          {TV_INTERVALS.map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setInterval(btn.id)}
              className={`px-2.5 py-1 text-xs font-mono font-semibold rounded transition-colors ${
                interval === btn.id
                  ? 'bg-stone-900 text-white dark:bg-amber-400 dark:text-stone-950'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
          {[
            { label: 'EMA', active: showEma, toggle: () => setShowEma((v) => !v) },
            { label: 'BB', active: showBb, toggle: () => setShowBb((v) => !v) },
            { label: 'RSI', active: showRsi, toggle: () => setShowRsi((v) => !v) },
            { label: 'MACD', active: showMacd, toggle: () => setShowMacd((v) => !v) },
          ].map((ind) => (
            <button
              key={ind.label}
              type="button"
              onClick={ind.toggle}
              className={`px-2.5 py-1 rounded border font-semibold transition-colors ${
                ind.active
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'border-stone-200 dark:border-white/10 text-stone-500 dark:text-stone-400'
              }`}
            >
              {ind.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Live Streaming Graph (with true Full Screen mode) */}
      <div
        ref={chartShellRef}
        className={
          fullScreen
            ? 'fixed inset-0 z-50 flex flex-col bg-white dark:bg-[#0b0c0b]'
            : 'relative'
        }
      >
        {fullScreen && (
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-black/70">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold text-stone-900 dark:text-stone-100">
                {signalPair}
              </span>
              <span className={`px-2 py-0.5 rounded font-mono text-[11px] font-bold ${actionClass}`}>
                {signalAlert.action} ({signalAlert.buyVotes}B/{signalAlert.sellVotes}S)
              </span>
              <div className="hidden md:flex items-center gap-1">
                {ALL_PAIRS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => onSelectSignalPair(p)}
                    className={`px-2 py-0.5 text-[10px] font-mono rounded border ${
                      signalPair === p
                        ? 'border-amber-500 bg-amber-500/20 text-stone-900 dark:text-stone-100 font-bold'
                        : 'border-stone-200 dark:border-white/10 text-stone-500 dark:text-stone-400'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-0.5 rounded border border-stone-200 dark:border-white/10 p-0.5">
                {TV_INTERVALS.map((btn) => (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => setInterval(btn.id)}
                    className={`px-2 py-0.5 text-[10px] font-mono font-semibold rounded ${
                      interval === btn.id
                        ? 'bg-stone-900 text-white dark:bg-amber-400 dark:text-stone-950'
                        : 'text-stone-500 dark:text-stone-400'
                    }`}
                  >
                    {btn.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={toggleFullScreen}
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-md bg-rose-600 hover:bg-rose-500 text-white"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Exit Full Screen</span>
              </button>
            </div>
          </div>
        )}

        <TradingViewChart
          symbol={tvSymbol}
          interval={interval}
          isLight={isLight}
          studies={studies}
          fullScreen={fullScreen}
          tall={tallMode}
        />
      </div>

      {/* All 9 Live Server-Feed Sparkline Graphs */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              All 9 Live Markets at a Glance (36-Hour Curve)
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              Tap any card to switch the main streaming chart and model signal.
            </p>
          </div>
          <button
            type="button"
            onClick={onRefreshLiveData}
            disabled={isRefreshingLive}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingLive ? 'animate-spin' : ''}`} />
            <span>Refresh Feed</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {sparkCards.map((c) => {
            const selected = c.pair === signalPair;
            const strokeColor = c.positive ? '#10B981' : '#F43F5E';
            return (
              <button
                key={c.pair}
                type="button"
                onClick={() => onSelectSignalPair(c.pair)}
                className={`text-left rounded-lg border p-3.5 transition-colors ${
                  selected
                    ? 'border-amber-500 bg-amber-500/[0.06] dark:bg-amber-400/[0.07]'
                    : 'border-stone-200 dark:border-white/10 theme-card hover:border-stone-300 dark:hover:border-white/25'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-mono font-bold text-stone-900 dark:text-stone-100">
                      {c.pair}
                    </div>
                    <div className="text-lg font-mono font-semibold tabular-nums text-stone-900 dark:text-stone-100 mt-0.5">
                      {formatPrice(c.last, c.pair)}
                    </div>
                  </div>
                  <div className="text-right">
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-mono font-semibold ${
                        c.positive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {c.positive ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                      {c.diffPips >= 0 ? '+' : ''}{c.diffPips.toFixed(1)}p
                    </span>
                    <div className="text-[10px] font-mono text-stone-500 dark:text-stone-400 mt-0.5">
                      {c.pct >= 0 ? '+' : ''}{c.pct.toFixed(2)}% · {c.spread}p std
                    </div>
                  </div>
                </div>

                <div className="h-14 mt-2">
                  {c.hasLive ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={c.points} margin={{ top: 2, right: 0, left: 0, bottom: 2 }}>
                        <Area
                          type="monotone"
                          dataKey="val"
                          stroke={strokeColor}
                          strokeWidth={1.8}
                          fill={strokeColor}
                          fillOpacity={0.14}
                          isAnimationActive={false}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full flex items-center text-[10px] font-mono text-stone-400">
                      Waiting for live candles...
                    </div>
                  )}
                </div>

                <div className="text-[10px] font-mono text-stone-500 dark:text-stone-400 mt-1">
                  Range: {c.rangeLabel}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
