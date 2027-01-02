import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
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
import { ALL_PAIRS, PAIR_SPECS } from '../lib/forexMath';
import type { CombinedSignalAlert } from '../lib/signalEngine';
import type { MultiPairDataset } from '../lib/quantEngine';
import {
  type LiveScalpPayload,
  type ScalpInterval,
  fetchLiveScalpData,
} from '../lib/liveMarket';
import { type ScalpSignalResult, computeScalpSignal } from '../lib/scalpEngine';
import {
  type GlobalFactorsPayload,
  evaluatePairMacroFactors,
  fetchGlobalFactors,
  getPairCurrentSlotRating,
  getPairTradingWindow,
  getSessionWindowCountdown,
} from '../lib/globalFactors';
import { CandleLifecycleTimer } from './CandleLifecycleTimer';
import { EntryShieldPanel } from './EntryShieldPanel';
import {
  evaluateEntryShield,
  evaluateMarketSession,
  formatCountdown,
} from '../lib/entryShield';
import { assessVolatilityAndLiquidity } from '../lib/volatilityLiquidity';
import { TradingStyleButton } from './TradingStyleButton';
import {
  chartIntervalToTradingStyle,
  evaluateTraderStyleStatuses,
  getTradingStyleSpec,
  loadSavedTradingStyle,
  saveTradingStyle,
  type TradingStyleId,
} from '../lib/tradingStyles';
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

const Mt5Terminal = lazy(() =>
  import('./Mt5Terminal').then((m) => ({ default: m.Mt5Terminal })),
);

const LS_CHART_ENGINE_KEY = 'aitken_charts_engine_v1';
type ChartEngine = 'tradingview' | 'mt5';

interface LiveChartsViewProps {
  signalPair: ForexPair;
  onSelectSignalPair: (pair: ForexPair) => void;
  signalAlert: CombinedSignalAlert;
  theme: AppTheme;
  liveDataset: MultiPairDataset | null;
  onRefreshLiveData: () => void;
  isRefreshingLive: boolean;
  onNavigate: (view: AppView) => void;
  onFullScreenChange?: (full: boolean) => void;
  tradingStyle?: TradingStyleId;
  onSelectTradingStyle?: (style: TradingStyleId) => void;
  marketCategory?: MarketCategoryId;
  selectedInstrumentSymbol?: string;
  onSelectMarketCategory?: (cat: MarketCategoryId) => void;
  onSelectMarketInstrument?: (inst: MarketInstrument) => void;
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

const TV_TO_SCALP_INTERVAL: Record<ChartInterval, ScalpInterval> = {
  '1': '1m',
  '5': '5m',
  '15': '15m',
  '60': '1h',
  '240': '4h',
  D: '1d',
  W: '1wk',
  M: '1mo',
};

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
  onFullScreenChange,
  tradingStyle: tradingStyleProp,
  onSelectTradingStyle,
  marketCategory = 'forex',
  selectedInstrumentSymbol,
  onSelectMarketCategory,
  onSelectMarketInstrument,
}: LiveChartsViewProps) {
  const [localStyle, setLocalStyle] = useState<TradingStyleId>(() => loadSavedTradingStyle());
  const tradingStyle = tradingStyleProp ?? localStyle;
  const [interval, setInterval] = useState<ChartInterval>(
    () => getTradingStyleSpec(tradingStyleProp ?? loadSavedTradingStyle()).chartInterval,
  );

  const handleSelectStyle = (next: TradingStyleId) => {
    setLocalStyle(next);
    saveTradingStyle(next);
    onSelectTradingStyle?.(next);
    const spec = getTradingStyleSpec(next);
    setInterval(spec.chartInterval);
  };

  const handleSelectInterval = (nextIv: ChartInterval) => {
    setInterval(nextIv);
    const matchedStyle = chartIntervalToTradingStyle(nextIv);
    if (matchedStyle !== tradingStyle) {
      setLocalStyle(matchedStyle);
      saveTradingStyle(matchedStyle);
      onSelectTradingStyle?.(matchedStyle);
    }
  };
  const [chartEngine, setChartEngine] = useState<ChartEngine>(() => {
    try {
      const saved = localStorage.getItem(LS_CHART_ENGINE_KEY);
      if (saved === 'tradingview' || saved === 'mt5') return saved;
    } catch {
      // ignore storage errors
    }
    return 'mt5';
  });
  const [tallMode, setTallMode] = useState(false);
  const [fullScreen, setFullScreen] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('aitken_charts_fullscreen_v1') === '1';
    } catch {
      return false;
    }
  });
  const chartShellRef = useRef<HTMLDivElement | null>(null);
  const [showEma, setShowEma] = useState(true);
  const [showRsi, setShowRsi] = useState(true);
  const [showMacd, setShowMacd] = useState(false);
  const [showBb, setShowBb] = useState(false);
  const [tfPayloads, setTfPayloads] = useState<Partial<Record<ScalpInterval, LiveScalpPayload>>>({});
  const [globalFactors, setGlobalFactors] = useState<GlobalFactorsPayload | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [liveSpreadPips, setLiveSpreadPips] = useState<number | null>(null);
  const [showFsShield, setShowFsShield] = useState(false);
  const [fsWidgetsOpen, setFsWidgetsOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );
  const [tvCopilotOpen, setTvCopilotOpen] = useState(true);
  const [copiedLvl, setCopiedLvl] = useState<string>('');
  const [cooldownUntilMs, setCooldownUntilMs] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('aitken_loss_cooldown_until_v1');
      const num = raw ? Number(raw) : 0;
      return Number.isFinite(num) && num > Date.now() ? num : 0;
    } catch {
      return 0;
    }
  });
  const stableRef = useRef<{ key: string; sinceMs: number }>({
    key: '',
    sinceMs: Date.now(),
  });

  useEffect(() => {
    setLiveSpreadPips(null);
  }, [signalPair]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(LS_CHART_ENGINE_KEY);
      if (saved === 'tradingview' || saved === 'mt5') return;
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(LS_CHART_ENGINE_KEY, chartEngine);
    } catch {
      // ignore storage errors
    }
  }, [chartEngine]);

  const activeScalpIv = TV_TO_SCALP_INTERVAL[interval];
  const isLight = LIGHT_THEMES.has(theme);
  const selectedInst = selectedInstrumentSymbol ? findMarketInstrument(selectedInstrumentSymbol) : null;
  const activeSymbol = selectedInst?.symbol || signalPair;
  const isExtendedMarket = Boolean(selectedInst && !selectedInst.corePair);
  const tvSymbol = selectedInst?.tvSymbol || LIVE_FEED_SYMBOLS[signalPair];

  const handleSelectMt5Symbol = (sym: string) => {
    const inst = findMarketInstrument(sym);
    if (inst && onSelectMarketInstrument) {
      onSelectMarketInstrument(inst);
      return;
    }
    if (inst?.corePair) {
      onSelectSignalPair(inst.corePair);
    }
  };

  useEffect(() => {
    setLiveSpreadPips(null);
  }, [activeSymbol]);

  useEffect(() => {
    const tickMs = fullScreen ? 1000 : 10_000;
    const t = window.setInterval(() => {
      if (!document.hidden) setNowMs(Date.now());
    }, tickMs);
    const onVis = () => {
      if (!document.hidden) setNowMs(Date.now());
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [fullScreen]);

  useEffect(() => {
    let active = true;
    const loadMacro = () => {
      void fetchGlobalFactors()
        .then((p) => {
          if (active) setGlobalFactors(p);
        })
        .catch(() => {});
    };
    loadMacro();
    const t = window.setInterval(() => {
      if (!document.hidden) loadMacro();
    }, 120_000);
    return () => {
      active = false;
      window.clearInterval(t);
    };
  }, []);

  useEffect(() => {
    let active = true;
    setTfPayloads({});
    const targets: ScalpInterval[] = Array.from(new Set([activeScalpIv, '5m', '15m', '1h', '4h', '1d', '1wk', '1mo']));
    void Promise.allSettled(
      targets.map((iv) => fetchLiveScalpData(activeSymbol, iv).then((p) => ({ iv, p }))),
    ).then((results) => {
      if (!active) return;
      const next: Partial<Record<ScalpInterval, LiveScalpPayload>> = {};
      for (const r of results) {
        if (r.status === 'fulfilled') next[r.value.iv] = r.value.p;
      }
      setTfPayloads(next);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSymbol]);

  useEffect(() => {
    let active = true;
    if (!tfPayloads[activeScalpIv] || tfPayloads[activeScalpIv]?.pair !== activeSymbol) {
      void fetchLiveScalpData(activeSymbol, activeScalpIv)
        .then((p) => {
          if (active) setTfPayloads((prev) => ({ ...prev, [activeScalpIv]: p }));
        })
        .catch(() => {});
    }
    const refreshMs =
      activeScalpIv === '1m' || activeScalpIv === '5m'
        ? chartEngine === 'mt5'
          ? 25_000
          : 30_000
        : chartEngine === 'mt5'
          ? 60_000
          : 60_000;
    const t = window.setInterval(() => {
      if (document.hidden || !active) return;
      void fetchLiveScalpData(activeSymbol, activeScalpIv)
        .then((p) => {
          if (active) setTfPayloads((prev) => ({ ...prev, [activeScalpIv]: p }));
        })
        .catch(() => {});
    }, refreshMs);
    return () => {
      active = false;
      window.clearInterval(t);
    };
  }, [activeSymbol, activeScalpIv, chartEngine]);

  const macroEval = useMemo(
    () => evaluatePairMacroFactors(activeSymbol, globalFactors),
    [activeSymbol, globalFactors],
  );

  const matrixSignals = useMemo(() => {
    const out: Partial<Record<ScalpInterval, ScalpSignalResult>> = {};
    for (const iv of Object.keys(tfPayloads) as ScalpInterval[]) {
      const payload = tfPayloads[iv];
      if (payload && payload.pair === activeSymbol && payload.bars.length >= 25) {
        const res = computeScalpSignal(activeSymbol, iv, payload.bars, payload.marketClosed, macroEval);
        if (res) out[iv] = res;
      }
    }
    return out;
  }, [tfPayloads, activeSymbol, macroEval]);

  const activeSignal = matrixSignals[activeScalpIv] ?? null;
  const activePayload = tfPayloads[activeScalpIv]?.pair === activeSymbol ? tfPayloads[activeScalpIv] : null;
  const active1hBias: 'BUY' | 'SELL' | 'WAIT' = isExtendedMarket
    ? matrixSignals['1h']?.action ?? activeSignal?.action ?? 'WAIT'
    : signalAlert.action;
  const pairWin = getPairTradingWindow(activeSymbol);
  const slotNow = getPairCurrentSlotRating(activeSymbol, nowMs);
  const sessionTimer = useMemo(
    () => getSessionWindowCountdown(activeSymbol, nowMs),
    [activeSymbol, nowMs],
  );
  const volLiq = useMemo(() => {
    if (!activeSignal) return null;
    const marketClosed = Boolean(activePayload?.marketClosed);
    const session = evaluateMarketSession(nowMs, marketClosed, Boolean(selectedInst?.is24x7));
    return assessVolatilityAndLiquidity({
      pair: activeSymbol,
      signal: activeSignal,
      session,
      marketClosed,
      liveSpreadPips,
    });
  }, [activeSignal, activePayload?.marketClosed, nowMs, activeSymbol, liveSpreadPips, selectedInst?.is24x7]);
  const volLiqChipClass =
    volLiq?.verdict === 'TRADE'
      ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
      : volLiq?.verdict === 'SELECTIVE'
        ? 'border-teal-500/45 bg-teal-500/15 text-teal-700 dark:text-teal-300'
        : volLiq?.verdict === 'WAIT'
          ? 'border-amber-500/45 bg-amber-500/15 text-amber-800 dark:text-amber-300'
          : 'border-rose-500/45 bg-rose-500/15 text-rose-700 dark:text-rose-300';

  const styleStatuses = useMemo(
    () =>
      evaluateTraderStyleStatuses({
        matrixSignals,
        volLiq,
        sessionQuality: slotNow.rating,
        marketClosed: Boolean(activePayload?.marketClosed),
        newsPaused: Boolean(signalAlert.newsPaused),
      }),
    [matrixSignals, volLiq, slotNow.rating, activePayload?.marketClosed, signalAlert.newsPaused],
  );
  const startCooldown = (minutes: number) => {
    const until = Date.now() + minutes * 60_000;
    setCooldownUntilMs(until);
    try {
      localStorage.setItem('aitken_loss_cooldown_until_v1', String(until));
    } catch {
      // ignore storage errors
    }
  };
  const clearCooldown = () => {
    setCooldownUntilMs(0);
    try {
      localStorage.removeItem('aitken_loss_cooldown_until_v1');
    } catch {
      // ignore storage errors
    }
  };
  const sigKey = `${activeSymbol}|${activeScalpIv}|${activeSignal?.action ?? 'WAIT'}`;
  if (stableRef.current.key !== sigKey) {
    stableRef.current = { key: sigKey, sinceMs: Date.now() };
  }
  const stabilitySeconds = Math.max(0, Math.floor((nowMs - stableRef.current.sinceMs) / 1000));
  const cooldownSecondsLeft = Math.max(0, Math.ceil((cooldownUntilMs - nowMs) / 1000));

  const shieldOverlay = useMemo(() => {
    if (!activeSignal) return null;
    const ev = evaluateEntryShield({
      pair: activeSymbol,
      interval: activeScalpIv,
      signal: activeSignal,
      matrixSignals,
      nowMs,
      marketClosed: Boolean(activePayload?.marketClosed),
      stabilitySeconds,
      requiredStabilitySeconds: 60,
      cooldownSecondsLeft,
      liveSpreadPips,
    });
    return {
      verdict: ev.verdict,
      verdictTitle: ev.verdictTitle,
      planDirection: ev.planDirection,
      isHtfGuided: ev.isHtfGuided,
      htfStatus: ev.htf.status,
      htfAnchors: ev.htf.anchors,
      inCloseWindow: ev.inCloseWindow,
      candleCloseLabel: formatCountdown(ev.candleCloseSecondsLeft),
      stabilitySeconds,
      requiredStabilitySeconds: 60,
      pullbackLimitPrice: ev.pullbackLimitPrice,
      confirmStopPrice: ev.confirmStopPrice,
      breakEvenPrice: ev.breakEvenPrice,
      timeStopLabel: ev.timeStopLabel,
      isChasing: ev.isChasing,
      stretchAtr: ev.stretchAtr,
      sessionQuality: ev.session.quality,
      sessionLabel: ev.session.label,
      sessionEatWindow: ev.session.eatWindow,
      cooldownSecondsLeft,
      onStartCooldown: startCooldown,
      onClearCooldown: clearCooldown,
    };
  }, [
    activeSignal,
    activeSymbol,
    activeScalpIv,
    matrixSignals,
    nowMs,
    activePayload?.marketClosed,
    stabilitySeconds,
    cooldownSecondsLeft,
    liveSpreadPips,
  ]);
  const compactBest = pairWin.bestWindowEat.replace(/\s*EAT/gi, '').replace(/:00/g, '').replace(/\s*&\s*/g, '/');
  const compactAvoid = pairWin.avoidWindowEat.replace(/\s*EAT/gi, '').replace(/:00/g, '').replace(/\s*&\s*/g, '/');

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
    try {
      if (fullScreen) sessionStorage.setItem('aitken_charts_fullscreen_v1', '1');
      else sessionStorage.removeItem('aitken_charts_fullscreen_v1');
    } catch {
      // ignore storage errors
    }
    onFullScreenChange?.(fullScreen);
    if (fullScreen && typeof window !== 'undefined' && window.innerWidth < 768) {
      setFsWidgetsOpen(false);
      setShowFsShield(false);
    }
  }, [fullScreen, onFullScreenChange]);

  useEffect(() => {
    return () => {
      onFullScreenChange?.(false);
    };
  }, [onFullScreenChange]);

  // Keep screen awake on supported devices while Full Screen mode is active
  useEffect(() => {
    if (!fullScreen) return;
    let active = true;
    let sentinel: { released?: boolean; release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: {
        request: (type: 'screen') => Promise<{ released?: boolean; release: () => Promise<void> }>;
      };
    };

    const requestLock = async () => {
      if (!active || document.hidden || !nav.wakeLock?.request) return;
      try {
        if (sentinel && !sentinel.released) return;
        sentinel = await nav.wakeLock.request('screen');
      } catch {
        // Wake Lock unsupported, denied, or blocked inside iframe
      }
    };

    const onVisibility = () => {
      if (!document.hidden && active) {
        void requestLock();
      }
    };

    void requestLock();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      if (sentinel && !sentinel.released) {
        void sentinel.release().catch(() => {});
      }
    };
  }, [fullScreen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && fullScreen) {
        setFullScreen(false);
        if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
          void document.exitFullscreen().catch(() => {});
        }
      }
    };
    // Intentionally do NOT exit CSS Full Screen on fullscreenchange:
    // phone screen locks, notification shades, and app switches drop native
    // fullscreenElement without the user tapping Exit Full Screen.
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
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
    active1hBias === 'BUY'
      ? 'bg-emerald-600 text-white'
      : active1hBias === 'SELL'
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
            {chartEngine === 'mt5'
              ? 'MT5-style practice terminal on live '
              : 'Real-time streaming '}
            <strong className="text-stone-800 dark:text-stone-200">{activeSymbol}</strong>
            {chartEngine === 'mt5'
              ? ' candles (EAT / Nairobi clock) with real live quotes, one-click Buy & Sell, SL/TP, and pending orders.'
              : ' candles (EAT / Nairobi clock) paired with your server live feed below.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Switchable Platform Toggle: MT5 Practice <-> TradingView */}
          <div className="flex items-center rounded-md border border-stone-300 dark:border-white/15 p-0.5 bg-stone-100 dark:bg-black/40">
            <button
              type="button"
              onClick={() => setChartEngine('mt5')}
              className={`px-3 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                chartEngine === 'mt5'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              MT5 Practice
            </button>
            <button
              type="button"
              onClick={() => setChartEngine('tradingview')}
              className={`px-3 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                chartEngine === 'tradingview'
                  ? 'bg-stone-900 text-white dark:bg-amber-400 dark:text-stone-950 shadow-sm'
                  : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              TradingView
            </button>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('overview')}
            className="px-3 py-1.5 text-xs font-semibold rounded-md border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/5 whitespace-nowrap"
          >
            Entry Shield &amp; Ticket
          </button>
          {chartEngine === 'tradingview' && (
            <a
              href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(tvSymbol)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/5 whitespace-nowrap"
            >
              <span>Pop Out</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          <button
            type="button"
            onClick={() => setTallMode((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/5 whitespace-nowrap"
          >
            {tallMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>{tallMode ? 'Compact' : 'Tall'}</span>
          </button>
          <button
            type="button"
            onClick={toggleFullScreen}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Full Screen</span>
          </button>
        </div>
      </div>

      {/* General Market Category Switcher (Forex / Crypto 24/7 / Metals & Energy / Indices / Exotics) */}
      {onSelectMarketCategory && onSelectMarketInstrument ? (
        <MarketAssetSwitcher
          activeCategory={marketCategory}
          onSelectCategory={onSelectMarketCategory}
          selectedSymbol={selectedInstrumentSymbol || signalPair}
          onSelectInstrument={onSelectMarketInstrument}
        />
      ) : null}

      {/* Pair Picker + Signal Strip */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        {!(onSelectMarketCategory && onSelectMarketInstrument) && (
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
        )}

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
          <TradingStyleButton
            value={tradingStyle}
            onChange={handleSelectStyle}
            statuses={styleStatuses}
            align="left"
          />
          <span
            className={`px-2 py-0.5 rounded font-bold ${actionClass}`}
            title={`1H Overview Bias for ${activeSymbol}`}
          >
            1H Bias: {active1hBias}
          </span>
          {activeSignal && (
            <>
              <span
                className={`px-2 py-0.5 rounded font-bold ${
                  activeSignal.action === 'BUY'
                    ? 'bg-emerald-600 text-white'
                    : activeSignal.action === 'SELL'
                      ? 'bg-rose-600 text-white'
                      : 'bg-amber-500/20 text-amber-800 dark:text-amber-200 border border-amber-500/30'
                }`}
                title={`${activeSignal.totalRules}-Model Signal on ${activeSymbol} ${activeScalpIv.toUpperCase()}`}
              >
                {activeScalpIv.toUpperCase()} {activeSignal.totalRules}M: {activeSignal.action} ({activeSignal.buyVotes}B/{activeSignal.sellVotes}S)
              </span>
              <span
                className="px-2 py-0.5 rounded border border-stone-300 dark:border-white/15 text-stone-800 dark:text-stone-100 text-[10px] font-semibold"
                title={`Model Auto SL ${formatPrice(activeSignal.stopLoss, activeSymbol)} / TP ${formatPrice(activeSignal.takeProfit, activeSymbol)}`}
              >
                SL <span className="text-rose-600 dark:text-rose-400">{activeSignal.slPips.toFixed(0)}p</span> · TP <span className="text-emerald-600 dark:text-emerald-400">{activeSignal.tpPips.toFixed(0)}p</span>
              </span>
            </>
          )}
          <span className="px-1.5 py-0.5 rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
            Best {compactBest}
          </span>
          <span className="px-1.5 py-0.5 rounded border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[10px] font-semibold">
            Avoid {compactAvoid}
          </span>
          {volLiq && (
            <span
              className={`px-2 py-0.5 rounded border text-[10px] font-bold whitespace-nowrap ${volLiqChipClass}`}
              title={`${volLiq.headline} — ${volLiq.entryAdvice} (${volLiq.sizeHint})`}
            >
              V:{volLiq.volatility} · L:{volLiq.liquidity} → {volLiq.verdict}
            </span>
          )}
          <span className="text-[10px] text-stone-500 dark:text-stone-400">
            {selectedInst?.is24x7 ? '24/7 Live · ' : ''}{slotNow.eatClock} ({slotNow.rating}) · {liveSpreadPips !== null ? `${liveSpreadPips} live` : `Std ${getInstrumentSpec(activeSymbol).typicalSpread}`}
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
              onClick={() => handleSelectInterval(btn.id)}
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

        <CandleLifecycleTimer interval={TV_TO_SCALP_INTERVAL[interval]} compact />
      </div>

      {/* Main Live Streaming Graph (with true Full Screen mode) */}
      <div
        ref={chartShellRef}
        className={
          fullScreen
            ? 'fixed inset-0 z-50 h-[100dvh] w-screen overflow-hidden flex flex-col bg-white dark:bg-[#0b0c0b]'
            : 'relative'
        }
      >
        {fullScreen && (
          <div className="shrink-0 border-b border-stone-200 dark:border-white/10 bg-stone-50/95 dark:bg-[#0b0e0d]/95 backdrop-blur-md">
            {/* Clean single-row bar: Pair + Style + Timer on left, Widgets + Exit on right */}
            <div className="flex items-center justify-between gap-1.5 px-2.5 sm:px-3 py-1.5 overflow-x-auto">
              <div className="flex items-center gap-1.5 min-w-0 shrink-0">
                <select
                  aria-label="Select trading instrument"
                  value={activeSymbol}
                  onChange={(e) => handleSelectMt5Symbol(e.target.value)}
                  className="md:hidden px-1.5 py-1 text-[11px] font-mono font-bold rounded border border-amber-500/60 bg-white dark:bg-black/60 text-stone-900 dark:text-stone-100 shrink-0"
                >
                  {MARKET_CATEGORIES.map((cat) => (
                    <optgroup key={cat.id} label={cat.title}>
                      {getInstrumentsByCategory(cat.id).map((m) => (
                        <option key={m.symbol} value={m.symbol}>
                          {m.symbol}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <span className="hidden md:inline font-mono text-xs font-bold text-stone-900 dark:text-stone-100 shrink-0">
                  {activeSymbol}
                </span>

                <TradingStyleButton
                  value={tradingStyle}
                  onChange={handleSelectStyle}
                  statuses={styleStatuses}
                  compact
                  align="left"
                />

                <select
                  aria-label="Select timeframe"
                  value={interval}
                  onChange={(e) => handleSelectInterval(e.target.value as ChartInterval)}
                  className="md:hidden px-1 py-1 text-[11px] font-mono font-semibold rounded border border-stone-300 dark:border-white/15 bg-white dark:bg-black/60 text-stone-800 dark:text-stone-100 shrink-0"
                >
                  {TV_INTERVALS.map((btn) => (
                    <option key={btn.id} value={btn.id}>
                      {btn.label}
                    </option>
                  ))}
                </select>

                {/* Live bar formation timer clock — ALWAYS visible even when widgets are hidden */}
                <CandleLifecycleTimer
                  interval={activeScalpIv}
                  marketClosed={Boolean(activePayload?.marketClosed)}
                  micro
                />

                <div className="hidden md:flex items-center gap-0.5 rounded border border-stone-200 dark:border-white/10 p-0.5 shrink-0">
                  {TV_INTERVALS.map((btn) => (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={() => handleSelectInterval(btn.id)}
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

                {fsWidgetsOpen && (
                  <div className="hidden xl:flex items-center gap-1 pl-1">
                    {getInstrumentsByCategory(selectedInst?.category ?? marketCategory).map((m) => (
                      <button
                        key={m.symbol}
                        type="button"
                        onClick={() => handleSelectMt5Symbol(m.symbol)}
                        className={`px-2 py-0.5 text-[10px] font-mono rounded border whitespace-nowrap ${
                          activeSymbol === m.symbol
                            ? 'border-amber-500 bg-amber-500/20 text-stone-900 dark:text-stone-100 font-bold'
                            : 'border-stone-200 dark:border-white/10 text-stone-500 dark:text-stone-400'
                        }`}
                      >
                        {m.symbol}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="sticky right-0 flex items-center gap-1 pl-1.5 bg-stone-50/95 dark:bg-[#0b0e0d]/95 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setFsWidgetsOpen((v) => {
                      const next = !v;
                      if (!next) setShowFsShield(false);
                      return next;
                    });
                  }}
                  aria-expanded={fsWidgetsOpen}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border whitespace-nowrap transition-colors ${
                    fsWidgetsOpen
                      ? 'border-amber-500 bg-amber-500/20 text-stone-900 dark:text-amber-200'
                      : 'border-stone-300 dark:border-white/15 bg-white dark:bg-black/40 text-stone-700 dark:text-stone-200'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      shieldOverlay?.verdict === 'CONFIRMED'
                        ? 'bg-emerald-500'
                        : shieldOverlay?.verdict === 'BLOCKED'
                          ? 'bg-rose-500'
                          : 'bg-amber-500'
                    }`}
                  />
                  <span>{fsWidgetsOpen ? 'Hide' : 'Show'}</span>
                </button>
                <button
                  type="button"
                  onClick={toggleFullScreen}
                  aria-label="Exit Full Screen"
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md bg-rose-600 hover:bg-rose-500 text-white whitespace-nowrap shrink-0"
                >
                  <Minimize2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Exit Full Screen</span>
                  <span className="sm:hidden">Exit</span>
                </button>
              </div>
            </div>

            {/* Expandable Widget Strip (hidden by default on phones for a pure chart) */}
            {fsWidgetsOpen && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-t border-stone-200/80 dark:border-white/10">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`px-2 py-0.5 rounded font-mono text-[11px] font-bold ${actionClass}`}>
                    1H: {active1hBias}
                  </span>
                  {selectedInst?.is24x7 && (
                    <span className="px-2 py-0.5 rounded border border-emerald-500/45 bg-emerald-500/15 font-mono text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                      24/7 LIVE
                    </span>
                  )}
                  {activeSignal && (
                    <span className="px-2 py-0.5 rounded font-mono text-[11px] font-bold border border-stone-300 dark:border-white/20 text-stone-800 dark:text-stone-100">
                      {activeScalpIv.toUpperCase()} {activeSignal.totalRules}M: {activeSignal.action} · SL {activeSignal.slPips.toFixed(0)}p / TP {activeSignal.tpPips.toFixed(0)}p
                    </span>
                  )}
                  {volLiq && (
                    <span
                      className={`px-2 py-0.5 rounded border font-mono text-[10px] font-bold whitespace-nowrap ${volLiqChipClass}`}
                      title={`${volLiq.headline} — ${volLiq.entryAdvice}`}
                    >
                      V:{volLiq.volatility} · L:{volLiq.liquidity} · {volLiq.verdict}
                    </span>
                  )}
                  <CandleLifecycleTimer
                    interval={activeScalpIv}
                    marketClosed={Boolean(activePayload?.marketClosed)}
                    compact
                  />
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono tabular-nums">
                    <span
                      className={`px-2 py-0.5 rounded border whitespace-nowrap ${
                        sessionTimer.inBest
                          ? 'border-emerald-500 bg-emerald-600 text-white font-bold'
                          : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold'
                      }`}
                    >
                      {sessionTimer.inBest
                        ? `BEST NOW · ${sessionTimer.bestTimerLabel}`
                        : `Best ${compactBest} · ${sessionTimer.bestTimerLabel}`}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded border whitespace-nowrap ${
                        sessionTimer.inAvoid
                          ? 'border-rose-500 bg-rose-600 text-white font-bold'
                          : 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300 font-semibold'
                      }`}
                    >
                      {sessionTimer.inAvoid
                        ? `AVOID NOW · ${sessionTimer.avoidTimerLabel}`
                        : `Avoid ${compactAvoid} · ${sessionTimer.avoidTimerLabel}`}
                    </span>
                    <span className="hidden sm:inline text-stone-500 dark:text-stone-400 whitespace-nowrap">
                      {slotNow.eatClock}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <div className="flex items-center rounded border border-stone-200 dark:border-white/10 p-0.5 bg-white dark:bg-black/40">
                    <button
                      type="button"
                      onClick={() => setChartEngine('mt5')}
                      className={`px-2 py-0.5 text-[10px] font-semibold rounded ${
                        chartEngine === 'mt5'
                          ? 'bg-emerald-600 text-white'
                          : 'text-stone-500 dark:text-stone-400'
                      }`}
                    >
                      MT5
                    </button>
                    <button
                      type="button"
                      onClick={() => setChartEngine('tradingview')}
                      className={`px-2 py-0.5 text-[10px] font-semibold rounded ${
                        chartEngine === 'tradingview'
                          ? 'bg-stone-900 text-white dark:bg-amber-400 dark:text-stone-950'
                          : 'text-stone-500 dark:text-stone-400'
                      }`}
                    >
                      TV
                    </button>
                  </div>
                  {activeSignal && (
                    <button
                      type="button"
                      onClick={() => setShowFsShield((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border whitespace-nowrap ${
                        showFsShield
                          ? 'border-amber-500 bg-amber-500 text-stone-950'
                          : shieldOverlay?.verdict === 'CONFIRMED'
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : shieldOverlay?.verdict === 'BLOCKED'
                              ? 'border-rose-500/50 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                              : 'border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      <span>Shield{shieldOverlay ? `: ${shieldOverlay.verdict === 'CONFIRMED' ? 'OK' : shieldOverlay.verdict === 'CAUTION' ? 'WAIT' : 'STOP'}` : ''}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {fullScreen && fsWidgetsOpen && showFsShield && activeSignal && (
          <div className="shrink-0 max-h-[46vh] overflow-y-auto px-3 py-2 border-b border-stone-200 dark:border-white/10 bg-white dark:bg-[#0b0c0b]">
            <EntryShieldPanel
              pair={activeSymbol}
              interval={activeScalpIv}
              signal={activeSignal}
              matrixSignals={matrixSignals}
              marketClosed={Boolean(activePayload?.marketClosed)}
              liveSpreadPips={liveSpreadPips}
            />
          </div>
        )}

        {chartEngine === 'mt5' ? (
          <Suspense
            fallback={
              <div className="h-[460px] rounded-lg border border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-[#0c100e] flex items-center justify-center text-xs font-mono text-stone-500 dark:text-stone-400">
                Loading MT5 Practice terminal...
              </div>
            }
          >
            <Mt5Terminal
              signalPair={activeSymbol}
              onSelectSignalPair={handleSelectMt5Symbol}
              activeInterval={activeScalpIv}
              payload={activePayload}
              liveDataset={liveDataset}
              modelSignal={activeSignal}
              isLight={isLight}
              fullScreen={fullScreen}
              fsWidgetsOpen={fsWidgetsOpen}
              tallMode={tallMode}
              showEma={showEma}
              showBb={showBb}
              showRsi={showRsi}
              showMacd={showMacd}
              onLiveSpread={setLiveSpreadPips}
              shieldOverlay={shieldOverlay}
            />
          </Suspense>
        ) : (
          <TradingViewChart
            symbol={tvSymbol}
            interval={interval}
            isLight={isLight}
            studies={studies}
            fullScreen={fullScreen}
            tall={tallMode}
          />
        )}

        {/* Full Screen 4-Tile Entry Co-Pilot Dock for TradingView mode (MT5 renders its own one-tap version) */}
        {fullScreen && fsWidgetsOpen && chartEngine === 'tradingview' && shieldOverlay && (() => {
          const holdPct = Math.min(
            100,
            Math.round((shieldOverlay.stabilitySeconds / Math.max(1, shieldOverlay.requiredStabilitySeconds)) * 100),
          );
          const dir = shieldOverlay.planDirection;
          const locked = shieldOverlay.cooldownSecondsLeft > 0;
          const cdMin = Math.floor(shieldOverlay.cooldownSecondsLeft / 60);
          const cdSec = shieldOverlay.cooldownSecondsLeft % 60;
          const cdText = `${String(cdMin).padStart(2, '0')}:${String(cdSec).padStart(2, '0')}`;
          const copyPrice = (tag: string, px: number) => {
            const val = formatPrice(px, activeSymbol);
            if (navigator.clipboard) void navigator.clipboard.writeText(val).catch(() => {});
            setCopiedLvl(`${tag} ${val}`);
            window.setTimeout(() => setCopiedLvl(''), 1500);
          };
          const dockTone =
            shieldOverlay.verdict === 'CONFIRMED'
              ? 'border-emerald-500/50 bg-emerald-500/[0.08]'
              : shieldOverlay.verdict === 'CAUTION'
                ? 'border-amber-500/45 bg-amber-500/[0.07]'
                : 'border-rose-500/45 bg-rose-500/[0.07]';
          return (
            <div className={`shrink-0 max-h-[42vh] overflow-y-auto border-t ${dockTone} backdrop-blur-md bg-white/95 dark:bg-[#0d1210]/95`}>
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1 border-b border-stone-200/70 dark:border-white/10 text-[10px] font-mono tabular-nums">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-1.5 py-0.5 rounded font-bold text-white ${
                      shieldOverlay.verdict === 'CONFIRMED'
                        ? 'bg-emerald-600'
                        : shieldOverlay.verdict === 'CAUTION'
                          ? 'bg-amber-500 text-stone-950'
                          : 'bg-rose-600'
                    }`}
                  >
                    {shieldOverlay.verdict === 'CONFIRMED'
                      ? `GREEN ${dir}`
                      : shieldOverlay.verdict === 'CAUTION'
                        ? `PLAN ${dir}`
                        : 'SHIELD BLOCK'}
                  </span>
                  <span className="font-semibold text-stone-800 dark:text-stone-100">
                    {shieldOverlay.isHtfGuided
                      ? `HTF-aligned ${dir} plan (active TF is WAIT)`
                      : shieldOverlay.verdictTitle}
                  </span>
                  {copiedLvl && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white font-bold">
                      Copied {copiedLvl}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setTvCopilotOpen((v) => !v)}
                  className="px-2 py-0.5 rounded border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 font-sans font-semibold"
                >
                  {tvCopilotOpen ? 'Hide Co-Pilot' : 'Show Co-Pilot'}
                </button>
              </div>

              {tvCopilotOpen && (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2 p-2.5 text-[10.5px]">
                  <div className="rounded border border-stone-200 dark:border-white/10 bg-stone-50/90 dark:bg-black/35 px-2.5 py-2 space-y-1">
                    <div className="flex items-center justify-between font-mono">
                      <span className="font-semibold text-stone-700 dark:text-stone-200 font-sans">Anti-Repaint Timer</span>
                      <span className={`font-bold ${shieldOverlay.inCloseWindow ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                        {shieldOverlay.inCloseWindow ? 'CLOSE WIN' : 'FORMING'} · {shieldOverlay.candleCloseLabel}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-stone-200 dark:bg-white/10 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${holdPct >= 100 && shieldOverlay.inCloseWindow ? 'bg-emerald-500' : 'bg-amber-500'}`}
                        style={{ width: `${holdPct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between font-mono text-[9.5px] text-stone-500 dark:text-stone-400">
                      <span>Hold {Math.min(shieldOverlay.stabilitySeconds, shieldOverlay.requiredStabilitySeconds)}s/{shieldOverlay.requiredStabilitySeconds}s</span>
                      <span>{holdPct >= 100 ? 'Stable ✓' : 'Waiting…'}</span>
                    </div>
                  </div>

                  <div className="rounded border border-stone-200 dark:border-white/10 bg-stone-50/90 dark:bg-black/35 px-2.5 py-2 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-stone-700 dark:text-stone-200">HTF Trend Filter</span>
                      <span className={`font-mono font-bold ${shieldOverlay.htfStatus === 'ALIGNED' ? 'text-emerald-600 dark:text-emerald-400' : shieldOverlay.htfStatus === 'COUNTER_TREND' ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`}>
                        {shieldOverlay.htfStatus === 'COUNTER_TREND' ? 'TRAP!' : shieldOverlay.htfStatus}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1 font-mono text-[9.5px]">
                      {shieldOverlay.htfAnchors.map((a) => (
                        <span
                          key={a.interval}
                          className={`px-1.5 py-0.5 rounded border font-bold ${
                            a.action === 'BUY'
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : a.action === 'SELL'
                                ? 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                : 'border-stone-300 dark:border-white/15 text-stone-500 dark:text-stone-400'
                          }`}
                        >
                          {a.interval.toUpperCase()} {a.action ?? '—'}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="rounded border border-stone-200 dark:border-white/10 bg-stone-50/90 dark:bg-black/35 px-2.5 py-2 space-y-1">
                    <div className="flex items-center justify-between font-mono">
                      <span className="font-semibold text-stone-700 dark:text-stone-200 font-sans">Anti-Chase {dir} (tap to copy)</span>
                      <span className={`font-bold ${shieldOverlay.isChasing ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                        {shieldOverlay.isChasing ? `CHASING ${shieldOverlay.stretchAtr}×` : 'FAIR ZONE'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1 font-mono text-[9.5px]">
                      <button
                        type="button"
                        onClick={() => copyPrice('Limit', shieldOverlay.pullbackLimitPrice)}
                        className="px-1.5 py-1 rounded border border-amber-500/50 bg-amber-500/15 hover:bg-amber-500 hover:text-stone-950 text-amber-800 dark:text-amber-200 font-bold cursor-pointer truncate"
                      >
                        L {formatPrice(shieldOverlay.pullbackLimitPrice, activeSymbol)}
                      </button>
                      <button
                        type="button"
                        onClick={() => copyPrice('Stop', shieldOverlay.confirmStopPrice)}
                        className="px-1.5 py-1 rounded border border-teal-500/50 bg-teal-500/15 hover:bg-teal-600 hover:text-white text-teal-800 dark:text-teal-200 font-bold cursor-pointer truncate"
                      >
                        S {formatPrice(shieldOverlay.confirmStopPrice, activeSymbol)}
                      </button>
                      <button
                        type="button"
                        onClick={() => copyPrice('BE', shieldOverlay.breakEvenPrice)}
                        className="px-1.5 py-1 rounded border border-emerald-500/50 bg-emerald-500/15 hover:bg-emerald-600 hover:text-white text-emerald-800 dark:text-emerald-200 font-bold cursor-pointer truncate"
                      >
                        BE {formatPrice(shieldOverlay.breakEvenPrice, activeSymbol)}
                      </button>
                    </div>
                  </div>

                  <div className="rounded border border-stone-200 dark:border-white/10 bg-stone-50/90 dark:bg-black/35 px-2.5 py-2 space-y-1">
                    <div className="flex items-center justify-between font-mono">
                      <span className="font-semibold text-stone-700 dark:text-stone-200 font-sans">Session &amp; Cooldown</span>
                      <span className={`font-bold ${shieldOverlay.sessionQuality === 'BEST' ? 'text-emerald-600 dark:text-emerald-400' : shieldOverlay.sessionQuality === 'GOOD' ? 'text-teal-600 dark:text-teal-400' : shieldOverlay.sessionQuality === 'TRAP' ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`}>
                        {shieldOverlay.sessionQuality} · T-stop {shieldOverlay.timeStopLabel}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[9.5px] font-mono">
                      <span className="text-stone-600 dark:text-stone-300 truncate">
                        {shieldOverlay.sessionLabel.replace(' Active Session', '')}
                      </span>
                      {locked ? (
                        <button
                          type="button"
                          onClick={clearCooldown}
                          className="px-1.5 py-0.5 rounded bg-rose-600 text-white font-bold whitespace-nowrap cursor-pointer"
                        >
                          LOCK {cdText} · Reset
                        </button>
                      ) : (
                        <div className="flex items-center gap-0.5 shrink-0">
                          {[15, 30, 60].map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => startCooldown(m)}
                              className="px-1.5 py-0.5 rounded border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 font-semibold cursor-pointer"
                            >
                              {m}m
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* Synced Entry Shield (Green/Red Entry Bar) right under the live chart */}
      {!fullScreen && activeSignal && (
        <EntryShieldPanel
          pair={activeSymbol}
          interval={activeScalpIv}
          signal={activeSignal}
          matrixSignals={matrixSignals}
          marketClosed={Boolean(activePayload?.marketClosed)}
          liveSpreadPips={liveSpreadPips}
        />
      )}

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
