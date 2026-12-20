import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  Bar,
  ComposedChart,
  CartesianGrid,
  Line,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  CandlestickChart,
  LineChart as LineIcon,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import type { AccountCurrency, ForexPair, PaperTrade } from '../types/trading';
import { formatMoney, formatPrice } from '../lib/forexMath';
import type { CombinedSignalAlert } from '../lib/signalEngine';
import {
  type LiveScalpPayload,
  type ScalpInterval,
  fetchLiveScalpData,
} from '../lib/liveMarket';
import { computeScalpSignal } from '../lib/scalpEngine';
import {
  type MultiPairDataset,
  generateQuantDataset,
  runFourierDecomposition,
  runKurtosisQualityControl,
} from '../lib/quantEngine';

type ChartStyle = 'candles' | 'line' | 'area';
type ChartInterval = ScalpInterval | '1h';

interface MarketModelChartProps {
  signalPair: ForexPair;
  baseCurrency: AccountCurrency;
  liveDataset: MultiPairDataset | null;
  paperTrades: PaperTrade[];
  signalAlert: CombinedSignalAlert;
  stopLoss: number;
  takeProfit: number;
  isBotRunning: boolean;
}

interface ChartRow {
  idx: number;
  label: string;
  open: number;
  high: number;
  low: number;
  close: number;
  candleRange: [number, number];
  emaFast: number;
  emaSlow: number;
  fourier: number;
  isOutlier: boolean;
}

interface CandleShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  payload?: ChartRow;
}

function CandleShape({ x = 0, y = 0, width = 0, height = 0, payload }: CandleShapeProps) {
  if (!payload) return null;
  const { open, high, low, close } = payload;
  const bullish = close >= open;
  const color = bullish ? '#10B981' : '#F43F5E';
  const range = Math.max(1e-9, high - low);

  const yOf = (val: number) => y + ((high - val) / range) * Math.max(height, 1);
  const openY = yOf(open);
  const closeY = yOf(close);
  const bodyTop = Math.min(openY, closeY);
  const bodyHeight = Math.max(1.8, Math.abs(closeY - openY));
  const bodyWidth = Math.max(3, Math.min(width * 0.72, 12));
  const cx = x + width / 2;
  const bodyX = cx - bodyWidth / 2;

  return (
    <g>
      <line x1={cx} y1={y} x2={cx} y2={y + Math.max(height, 1)} stroke={color} strokeWidth={1.2} />
      <rect
        x={bodyX}
        y={bodyTop}
        width={bodyWidth}
        height={bodyHeight}
        rx={1}
        fill={color}
        fillOpacity={bullish ? 0.9 : 0.85}
        stroke={color}
        strokeWidth={0.8}
      />
    </g>
  );
}

function computeEma(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

export function MarketModelChart({
  signalPair,
  baseCurrency,
  liveDataset,
  paperTrades,
  signalAlert,
  stopLoss,
  takeProfit,
  isBotRunning,
}: MarketModelChartProps) {
  const [chartStyle, setChartStyle] = useState<ChartStyle>('candles');
  const [interval, setInterval] = useState<ChartInterval>('1m');
  const [showEma, setShowEma] = useState(true);
  const [showFourier, setShowFourier] = useState(true);
  const [showOutliers, setShowOutliers] = useState(true);
  const [showLevels, setShowLevels] = useState(true);
  const [showTrades, setShowTrades] = useState(true);

  const [scalpData, setScalpData] = useState<LiveScalpPayload | null>(null);
  const [scalpLoading, setScalpLoading] = useState(false);
  const [scalpError, setScalpError] = useState('');

  const isScalpMode = interval !== '1h';

  const loadScalpFeed = useCallback(async (pair: ForexPair, iv: ScalpInterval, silent = false) => {
    if (!silent) setScalpLoading(true);
    setScalpError('');
    try {
      const payload = await fetchLiveScalpData(pair, iv);
      setScalpData(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load short-interval bars.';
      if (!silent) setScalpError(msg);
    } finally {
      if (!silent) setScalpLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isScalpMode) return;
    let active = true;
    const iv = interval;
    void fetchLiveScalpData(signalPair, iv)
      .then((payload) => {
        if (active) {
          setScalpData(payload);
          setScalpError('');
        }
      })
      .catch((err) => {
        if (active) {
          setScalpError(err instanceof Error ? err.message : 'Unable to load short-interval bars.');
        }
      })
      .finally(() => {
        if (active) setScalpLoading(false);
      });
    setScalpLoading(true);

    const timer = window.setInterval(() => {
      if (document.hidden || !active) return;
      void fetchLiveScalpData(signalPair, iv)
        .then((payload) => {
          if (active) setScalpData(payload);
        })
        .catch(() => {
          // keep showing last valid candles during brief hiccups
        });
    }, 15_000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isScalpMode, interval, signalPair]);

  const activeScalpPayload =
    isScalpMode && scalpData && scalpData.pair === signalPair && scalpData.interval === interval
      ? scalpData
      : null;

  const scalpSignal = useMemo(() => {
    if (!activeScalpPayload) return null;
    return computeScalpSignal(
      signalPair,
      activeScalpPayload.interval,
      activeScalpPayload.bars,
      activeScalpPayload.marketClosed,
    );
  }, [activeScalpPayload, signalPair]);

  const activeEntry = scalpSignal ? scalpSignal.entryPrice : signalAlert.entryPrice;
  const activeStopLoss = scalpSignal ? scalpSignal.stopLoss : stopLoss;
  const activeTakeProfit = scalpSignal ? scalpSignal.takeProfit : takeProfit;

  const chartData = useMemo(() => {
    let allPrices: number[];
    let allReturns: number[];
    let allOhlc: Array<{ o: number; h: number; l: number; c: number }> | undefined;
    let allLabels: string[];
    let usingLive: boolean;
    let hasRealOhlc: boolean;

    if (activeScalpPayload && activeScalpPayload.bars.length >= 25) {
      allPrices = activeScalpPayload.bars.map((b) => b.c);
      allOhlc = activeScalpPayload.bars;
      allLabels = activeScalpPayload.bars.map((b) => b.label);
      allReturns = [];
      for (let i = 1; i < allPrices.length; i++) {
        allReturns.push(allPrices[i - 1] > 0 ? Math.log(allPrices[i] / allPrices[i - 1]) : 0);
      }
      usingLive = true;
      hasRealOhlc = true;
    } else {
      usingLive = Boolean(liveDataset && liveDataset.prices[signalPair]?.length);
      const ds = usingLive ? liveDataset! : generateQuantDataset(180, 42);
      allPrices = ds.prices[signalPair] ?? [];
      allReturns = ds.returns[signalPair] ?? [];
      allOhlc = ds.ohlc?.[signalPair];
      hasRealOhlc = Boolean(allOhlc && allOhlc.length === allPrices.length);
      allLabels = ds.labels ?? [];
    }

    const fastPeriod = isScalpMode && activeScalpPayload ? 5 : 9;
    const slowPeriod = isScalpMode && activeScalpPayload ? 13 : 21;
    const emaFastArr = computeEma(allPrices, fastPeriod);
    const emaSlowArr = computeEma(allPrices, slowPeriod);

    const fourierRes = runFourierDecomposition(allPrices, allLabels, 5);
    const qcRes = runKurtosisQualityControl(allReturns, 2.4);

    const fourierSeries = fourierRes.series.map((s) => s.reconstructed);
    const outlierFlags = new Array<boolean>(allPrices.length).fill(false);
    qcRes.controlSeries.forEach((pt, idx) => {
      if (pt.isOutlier && idx + 1 < outlierFlags.length) {
        outlierFlags[idx + 1] = true;
      }
    });

    const sliceLen = Math.min(64, allPrices.length);
    const startIdx = allPrices.length - sliceLen;

    const rows: ChartRow[] = [];
    for (let i = startIdx; i < allPrices.length; i++) {
      const close = allPrices[i];
      const prevClose = i > 0 ? allPrices[i - 1] : close;
      let open = prevClose;
      let high = Math.max(open, close);
      let low = Math.min(open, close);

      if (hasRealOhlc && allOhlc && allOhlc[i]) {
        open = allOhlc[i].o;
        high = allOhlc[i].h;
        low = allOhlc[i].l;
      } else {
        const spreadPad = Math.max(Math.abs(close - prevClose) * 0.35, close * 0.00018);
        high = Math.max(open, close) + spreadPad;
        low = Math.min(open, close) - spreadPad;
      }

      const fVal =
        fourierSeries.length === allPrices.length
          ? fourierSeries[i]
          : fourierSeries[i - (allPrices.length - fourierSeries.length)] ?? close;

      rows.push({
        idx: i - startIdx,
        label: allLabels[i] || `T${i}`,
        open,
        high,
        low,
        close,
        candleRange: [low, high],
        emaFast: emaFastArr[i] ?? close,
        emaSlow: emaSlowArr[i] ?? close,
        fourier: Number.isFinite(fVal) ? fVal : close,
        isOutlier: outlierFlags[i],
      });
    }

    const pairTrades = paperTrades.filter((t) => t.pair === signalPair).slice(0, 8);
    const markers = isScalpMode
      ? []
      : pairTrades.map((t, i) => {
          const targetIdx = Math.max(0, rows.length - 1 - i * 3);
          return {
            id: t.id,
            label: rows[targetIdx]?.label ?? rows[rows.length - 1]?.label ?? '',
            price: t.entryPrice,
            direction: t.direction,
          };
        });

    const outlierDots = rows.filter((r) => r.isOutlier);

    const boundsValues = rows.flatMap((r) => [
      r.high,
      r.low,
      ...(showEma ? [r.emaFast, r.emaSlow] : []),
      ...(showFourier ? [r.fourier] : []),
    ]);
    if (showLevels) {
      boundsValues.push(activeEntry, activeStopLoss, activeTakeProfit);
    }
    if (showTrades) {
      markers.forEach((m) => boundsValues.push(m.price));
    }
    const finiteBounds = boundsValues.filter((v) => Number.isFinite(v) && v > 0);
    const minP = finiteBounds.length ? Math.min(...finiteBounds) : 0;
    const maxP = finiteBounds.length ? Math.max(...finiteBounds) : 1;
    const pad = Math.max((maxP - minP) * 0.08, minP * (isScalpMode ? 0.0001 : 0.0004));

    return {
      usingLive,
      hasRealOhlc,
      fastPeriod,
      slowPeriod,
      rows,
      markers,
      outlierDots,
      pairTrades,
      domain: [minP - pad, maxP + pad] as [number, number],
      dominantPeriod: fourierRes.dominantPeriod,
      outliersRemoved: qcRes.outliersRemoved,
    };
  }, [
    activeScalpPayload,
    isScalpMode,
    liveDataset,
    signalPair,
    paperTrades,
    activeEntry,
    activeStopLoss,
    activeTakeProfit,
    showEma,
    showFourier,
    showLevels,
    showTrades,
  ]);

  const styleButtons: { id: ChartStyle; label: string; icon: typeof CandlestickChart }[] = [
    { id: 'candles', label: 'Candles', icon: CandlestickChart },
    { id: 'line', label: 'Line', icon: LineIcon },
    { id: 'area', label: 'Area', icon: TrendingUp },
  ];

  const intervalButtons: { id: ChartInterval; label: string }[] = [
    { id: '1m', label: '1m' },
    { id: '5m', label: '5m' },
    { id: '15m', label: '15m' },
    { id: '1h', label: '1h' },
  ];

  const overlays = [
    {
      id: 'ema',
      label: `EMA ${chartData.fastPeriod}/${chartData.slowPeriod}`,
      color: 'bg-amber-500',
      active: showEma,
      toggle: () => setShowEma((v) => !v),
    },
    {
      id: 'fourier',
      label: `Fourier (${chartData.dominantPeriod}b)`,
      color: 'bg-purple-400',
      active: showFourier,
      toggle: () => setShowFourier((v) => !v),
    },
    {
      id: 'qc',
      label: `QC Outliers (${chartData.outliersRemoved})`,
      color: 'bg-amber-300',
      active: showOutliers,
      toggle: () => setShowOutliers((v) => !v),
    },
    {
      id: 'levels',
      label: 'Entry / SL / TP',
      color: 'bg-emerald-500',
      active: showLevels,
      toggle: () => setShowLevels((v) => !v),
    },
    ...(!isScalpMode
      ? [
          {
            id: 'trades',
            label: 'Paper Fills',
            color: 'bg-rose-500',
            active: showTrades,
            toggle: () => setShowTrades((v) => !v),
          },
        ]
      : []),
  ];

  const badgeText = activeScalpPayload
    ? activeScalpPayload.marketClosed
      ? `REAL ${interval.toUpperCase()} · MARKET CLOSED`
      : `REAL ${interval.toUpperCase()} OHLC`
    : chartData.usingLive
      ? chartData.hasRealOhlc
        ? 'REAL 1H OHLC'
        : 'REAL 1H CLOSE'
      : 'SAMPLE FALLBACK';

  return (
    <div className="rounded-lg border border-stone-200 dark:border-white/10 theme-surface p-5 sm:p-6 space-y-4">
      {/* Header row + Timeframe & Chart Style Switches */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-500 shrink-0" />
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              {signalPair} Market &amp; Live Models
            </h2>
            <span
              className={`px-2 py-0.5 text-[10px] font-mono font-semibold rounded border ${
                activeScalpPayload?.marketClosed
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35'
                  : chartData.usingLive
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
              }`}
            >
              {badgeText}
            </span>
          </div>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
            {isScalpMode
              ? `Short-interval ${interval} scalp feed (auto-refreshes every 15s while open) with fast EMA 5/13, RSI(7), 3-bar velocity & spread guard.`
              : 'Hourly overview with EMA 9/21 trend slope, Fourier harmonic cycle, Kurtosis outlier spikes, and paper trade fills.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Interval selector */}
          <div className="inline-flex rounded-md border border-stone-200 dark:border-white/15 bg-stone-100/80 dark:bg-black/30 p-0.5">
            {intervalButtons.map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setInterval(btn.id)}
                className={`px-2.5 py-1 text-[11px] font-mono font-semibold rounded transition-colors whitespace-nowrap ${
                  interval === btn.id
                    ? 'bg-emerald-600 text-white'
                    : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>

          {/* Candles / Line / Area switch */}
          <div className="inline-flex rounded-md border border-stone-200 dark:border-white/15 bg-stone-100/80 dark:bg-black/30 p-0.5">
            {styleButtons.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setChartStyle(id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                  chartStyle === id
                    ? 'bg-amber-500 text-stone-950'
                    : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {isScalpMode && (
            <button
              type="button"
              onClick={() => void loadScalpFeed(signalPair, interval)}
              disabled={scalpLoading}
              aria-label="Refresh short-interval bars"
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-700 dark:text-stone-200 hover:opacity-90 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scalpLoading ? 'animate-spin' : ''}`} />
              <span>{scalpLoading ? '...' : 'Sync'}</span>
            </button>
          )}

          {!isScalpMode && (
            <span
              className={`px-2.5 py-1 text-[11px] font-mono rounded border ${
                isBotRunning
                  ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300'
              }`}
            >
              Bot: <strong>{isBotRunning ? 'RUNNING' : 'PAUSED'}</strong>
            </span>
          )}
        </div>
      </div>

      {/* Short-Interval Live Scalp Decision Panel (1m / 5m / 15m) */}
      {isScalpMode && (
        <div className="rounded-md border border-stone-200 dark:border-white/10 bg-stone-50/90 dark:bg-black/30 p-3.5 space-y-3">
          {scalpError && !activeScalpPayload ? (
            <div className="flex items-center gap-2 text-xs text-rose-600 dark:text-rose-400">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{scalpError}</span>
            </div>
          ) : !scalpSignal ? (
            <div className="text-xs text-stone-500 dark:text-stone-400 font-mono">
              Loading live {interval} candles for {signalPair}...
            </div>
          ) : (
            <>
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2.5 py-0.5 text-xs font-mono font-bold rounded ${
                        scalpSignal.action === 'BUY'
                          ? 'bg-emerald-600 text-white'
                          : scalpSignal.action === 'SELL'
                            ? 'bg-rose-600 text-white'
                            : 'bg-amber-500/20 text-amber-800 dark:text-amber-200 border border-amber-500/40'
                      }`}
                    >
                      {scalpSignal.action}
                    </span>
                    <span className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                      {scalpSignal.headline}
                    </span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-stone-300 dark:border-white/15 text-stone-600 dark:text-stone-300">
                      Conviction: {scalpSignal.confidenceLabel}
                    </span>
                  </div>
                  <p className="text-[11px] text-stone-600 dark:text-stone-300">
                    {scalpSignal.reason}
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-3 shrink-0 text-[11px] font-mono tabular-nums">
                  <div className="rounded border border-stone-200 dark:border-white/10 bg-white dark:bg-black/30 px-2.5 py-1.5">
                    <div className="text-[10px] text-stone-500">Micro SL / TP</div>
                    <div className="font-semibold text-stone-900 dark:text-stone-100">
                      <span className="text-rose-600 dark:text-rose-400">{scalpSignal.slPips}p</span>
                      {' / '}
                      <span className="text-emerald-600 dark:text-emerald-400">{scalpSignal.tpPips}p</span>
                    </div>
                  </div>
                  <div className="rounded border border-stone-200 dark:border-white/10 bg-white dark:bg-black/30 px-2.5 py-1.5">
                    <div className="text-[10px] text-stone-500">Spread / TP</div>
                    <div
                      className={`font-semibold ${
                        scalpSignal.spreadToTargetPct >= 35
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {scalpSignal.spreadToTargetPct}% ({scalpSignal.typicalSpreadPips}p)
                    </div>
                  </div>
                  <div className="rounded border border-stone-200 dark:border-white/10 bg-white dark:bg-black/30 px-2.5 py-1.5">
                    <div className="text-[10px] text-stone-500">Last {scalpSignal.backtest.totalSignals} sigs</div>
                    <div
                      className={`font-semibold ${
                        scalpSignal.backtest.hitRatePct >= 55
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {scalpSignal.backtest.totalSignals > 0
                        ? `${scalpSignal.backtest.hitRatePct}% (${scalpSignal.backtest.wins}/${scalpSignal.backtest.totalSignals})`
                        : 'No setups'}
                    </div>
                  </div>
                </div>
              </div>

              {/* 4 fast rules strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                {scalpSignal.rules.map((r) => (
                  <div
                    key={r.id}
                    className="rounded border border-stone-200 dark:border-white/10 bg-white dark:bg-black/25 px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-semibold text-stone-700 dark:text-stone-200">
                        {r.label}
                      </span>
                      <span
                        className={`font-mono font-bold text-[10px] ${
                          r.vote === 'BUY'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : r.vote === 'SELL'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {r.vote}
                      </span>
                    </div>
                    <div className="text-[10px] font-mono text-stone-500 dark:text-stone-400 truncate mt-0.5">
                      {r.detail}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-stone-500 dark:text-stone-400 pt-1 border-t border-stone-200 dark:border-white/10">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldAlert className="w-3 h-3 text-amber-500 shrink-0" />
                  <strong>Honest accuracy note:</strong> No indicator can predict seconds or minutes with 100% certainty. Spread &amp; slippage dominate sub-minute (15s–60s) trades.
                </span>
                {activeScalpPayload && (
                  <span className="font-mono">
                    Last bar: {activeScalpPayload.bars[activeScalpPayload.bars.length - 1]?.label} UTC · ATR(10) {scalpSignal.atrPips}p
                  </span>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Model Overlay Toggle Strip */}
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span className="text-stone-500 dark:text-stone-400 font-medium mr-1">Model Overlays:</span>
        {overlays.map((ov) => (
          <button
            key={ov.id}
            type="button"
            onClick={ov.toggle}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap ${
              ov.active
                ? 'border-stone-400/60 dark:border-white/25 bg-stone-200/70 dark:bg-white/10 text-stone-900 dark:text-stone-100 font-semibold'
                : 'border-stone-200 dark:border-white/10 text-stone-500 dark:text-stone-400 opacity-65 hover:opacity-100'
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${ov.color}`} />
            <span>{ov.label}</span>
          </button>
        ))}
      </div>

      {/* Composed Candlestick / Line / Area + Model Curves */}
      <div className="h-[320px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData.rows} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="modelAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#10B981" stopOpacity={0.28} />
                <stop offset="95%" stopColor="#10B981" stopOpacity={0.01} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(168,162,158,0.16)" vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 10, fill: '#A8A29E' }}
              axisLine={false}
              tickLine={false}
              minTickGap={28}
            />
            <YAxis
              domain={chartData.domain}
              tick={{ fontSize: 10, fill: '#A8A29E' }}
              axisLine={false}
              tickLine={false}
              width={66}
              tickFormatter={(v) => formatPrice(Number(v), signalPair)}
            />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const row = payload[0]?.payload as ChartRow | undefined;
                if (!row) return null;
                const bull = row.close >= row.open;
                return (
                  <div className="rounded-md border border-emerald-900/60 bg-[#0B1914] px-3 py-2 text-[11px] font-mono text-stone-100 shadow-lg space-y-1">
                    <div className="text-amber-400 font-semibold">
                      {row.label} ({interval})
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 tabular-nums">
                      <span className="text-stone-400">O: {formatPrice(row.open, signalPair)}</span>
                      <span className="text-stone-400">H: {formatPrice(row.high, signalPair)}</span>
                      <span className="text-stone-400">L: {formatPrice(row.low, signalPair)}</span>
                      <span className={bull ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                        C: {formatPrice(row.close, signalPair)}
                      </span>
                    </div>
                    {showEma && (
                      <div className="text-[10px] text-amber-300 pt-0.5 border-t border-white/10">
                        EMA{chartData.fastPeriod} {formatPrice(row.emaFast, signalPair)} · EMA{chartData.slowPeriod}{' '}
                        {formatPrice(row.emaSlow, signalPair)}
                      </div>
                    )}
                    {showFourier && (
                      <div className="text-[10px] text-purple-300">
                        Fourier {formatPrice(row.fourier, signalPair)}
                      </div>
                    )}
                    {row.isOutlier && (
                      <div className="text-[10px] text-amber-400 font-semibold">
                        Kurtosis QC: spike outlier clipped
                      </div>
                    )}
                  </div>
                );
              }}
            />

            {showLevels && (
              <>
                <ReferenceLine
                  y={activeTakeProfit}
                  stroke="#10B981"
                  strokeDasharray="4 4"
                  label={{ value: 'TP', position: 'insideTopRight', fill: '#10B981', fontSize: 10 }}
                />
                <ReferenceLine
                  y={activeEntry}
                  stroke="#F59E0B"
                  strokeDasharray="2 3"
                  label={{ value: 'Entry', position: 'insideTopRight', fill: '#F59E0B', fontSize: 10 }}
                />
                <ReferenceLine
                  y={activeStopLoss}
                  stroke="#F43F5E"
                  strokeDasharray="4 4"
                  label={{ value: 'SL', position: 'insideBottomRight', fill: '#F43F5E', fontSize: 10 }}
                />
              </>
            )}

            {chartStyle === 'candles' && (
              <Bar dataKey="candleRange" shape={<CandleShape />} isAnimationActive={false} />
            )}

            {chartStyle === 'area' && (
              <Area
                type="monotone"
                dataKey="close"
                stroke="#10B981"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#modelAreaGrad)"
                isAnimationActive={false}
              />
            )}

            {chartStyle === 'line' && (
              <Line
                type="monotone"
                dataKey="close"
                stroke="#10B981"
                strokeWidth={2.2}
                dot={false}
                isAnimationActive={false}
              />
            )}

            {showEma && (
              <>
                <Line
                  type="monotone"
                  dataKey="emaFast"
                  stroke="#F59E0B"
                  strokeWidth={1.5}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="emaSlow"
                  stroke="#A8A29E"
                  strokeWidth={1.3}
                  strokeDasharray="3 3"
                  dot={false}
                  isAnimationActive={false}
                />
              </>
            )}

            {showFourier && (
              <Line
                type="monotone"
                dataKey="fourier"
                stroke="#C084FC"
                strokeWidth={1.5}
                dot={false}
                isAnimationActive={false}
              />
            )}

            {showOutliers &&
              chartData.outlierDots.map((r) => (
                <ReferenceDot
                  key={`qc-${r.label}-${r.idx}`}
                  x={r.label}
                  y={r.high}
                  r={3.5}
                  fill="#FCD34D"
                  stroke="#78350F"
                  strokeWidth={1}
                />
              ))}

            {showTrades &&
              chartData.markers.map((m) => (
                <ReferenceDot
                  key={m.id}
                  x={m.label}
                  y={m.price}
                  r={5}
                  fill={m.direction === 'BUY' ? '#10B981' : '#F43F5E'}
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                />
              ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Live 6-Model Status Strip (Hourly Consensus) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-3 border-t border-stone-200 dark:border-white/10">
        {signalAlert.votes.map((v) => (
          <div
            key={v.model}
            className="rounded-md border border-stone-200 dark:border-white/10 bg-stone-50/70 dark:bg-black/20 px-2.5 py-2 text-[11px]"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="font-semibold text-stone-700 dark:text-stone-200 truncate">
                {v.model}
              </span>
              <span
                className={`font-mono font-bold text-[10px] ${
                  v.vote === 'BUY'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : v.vote === 'SELL'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {v.vote}
              </span>
            </div>
            <div className="text-[10px] font-mono text-stone-500 dark:text-stone-400 truncate mt-0.5">
              {v.detail}
            </div>
          </div>
        ))}
      </div>

      {chartData.pairTrades.length > 0 && (
        <div className="overflow-x-auto border-t border-stone-200 dark:border-white/10 pt-3">
          <table className="w-full text-left text-xs min-w-[520px]">
            <thead className="text-stone-500 dark:text-stone-400">
              <tr>
                <th className="py-1.5 pr-3 font-medium">Time</th>
                <th className="py-1.5 pr-3 font-medium">Broker / Horizon</th>
                <th className="py-1.5 pr-3 font-medium">Type</th>
                <th className="py-1.5 pr-3 font-medium">Lots</th>
                <th className="py-1.5 pr-3 font-medium">Entry</th>
                <th className="py-1.5 pr-3 font-medium">SL / TP</th>
                <th className="py-1.5 font-medium text-right">Paper P&amp;L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200 dark:divide-white/10 font-mono tabular-nums">
              {chartData.pairTrades.slice(0, 4).map((t) => (
                <tr key={t.id} className="text-stone-800 dark:text-stone-200">
                  <td className="py-2 pr-3 text-stone-500 dark:text-stone-400">{t.executedAt}</td>
                  <td className="py-2 pr-3 font-sans text-stone-600 dark:text-stone-300 truncate max-w-[180px]">
                    {t.strategyName}
                  </td>
                  <td
                    className={`py-2 pr-3 font-semibold ${
                      t.direction === 'BUY'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {t.direction}
                  </td>
                  <td className="py-2 pr-3">{t.lots.toFixed(2)}</td>
                  <td className="py-2 pr-3">{formatPrice(t.entryPrice, signalPair)}</td>
                  <td className="py-2 pr-3 text-stone-500 dark:text-stone-400">
                    {formatPrice(t.stopLoss, signalPair)} / {formatPrice(t.takeProfit, signalPair)}
                  </td>
                  <td
                    className={`py-2 text-right font-semibold ${
                      t.pnl > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : t.pnl < 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-stone-500'
                    }`}
                  >
                    {formatMoney(t.pnl, baseCurrency, true)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
