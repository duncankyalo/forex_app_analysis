import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  Cell,
  ComposedChart,
  CartesianGrid,
  Line,
  ReferenceArea,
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
import type { AccountCurrency, PaperTrade } from '../types/trading';
import { formatMoney } from '../lib/forexMath';
import { formatInstrumentPrice as formatPrice, getInstrumentSpec } from '../lib/marketCatalog';
import type { CombinedSignalAlert } from '../lib/signalEngine';
import {
  type LiveScalpPayload,
  type ScalpInterval,
  fetchLiveScalpData,
} from '../lib/liveMarket';
import { type ScalpSignalResult, computeScalpSignal } from '../lib/scalpEngine';
import {
  type MultiPairDataset,
  runFourierDecomposition,
  runKurtosisQualityControl,
} from '../lib/quantEngine';
import { type BasicOhlc, computeChartModelSeries } from '../lib/chartModelSeries';
import {
  type GlobalFactorsPayload,
  evaluatePairMacroFactors,
  fetchGlobalFactors,
} from '../lib/globalFactors';
import { EntryShieldPanel } from './EntryShieldPanel';
import { GlobalFactorsPanel } from './GlobalFactorsPanel';
import { CandleLifecycleTimer } from './CandleLifecycleTimer';
import { evaluateEntryShield, evaluateMarketSession } from '../lib/entryShield';
import { type VolLiqAssessment, assessVolatilityAndLiquidity } from '../lib/volatilityLiquidity';

type ChartStyle = 'candles' | 'line' | 'area';
type SubChartTab = 'macd_rsi' | 'hmm' | 'garch' | 'ofi';

const MATRIX_INTERVALS: ScalpInterval[] = ['5m', '15m', '1h', '4h', '1d', '1wk'];
const ALL_INTERVALS: { id: ScalpInterval; label: string }[] = [
  { id: '1m', label: '1m' },
  { id: '5m', label: '5m' },
  { id: '15m', label: '15m' },
  { id: '1h', label: '1h' },
  { id: '4h', label: '4h' },
  { id: '1d', label: '1D' },
  { id: '1wk', label: '1W' },
  { id: '1mo', label: '1M' },
];

export interface ActiveDeskSignalPayload {
  pair: string;
  interval: ScalpInterval;
  activeSignal: ScalpSignalResult | null;
  signal1h: ScalpSignalResult | null;
  marketClosed: boolean;
  updatedAt: string;
  hasLiveData: boolean;
  dataSource: 'LIVE' | 'LOADING' | 'ERROR';
  errorMessage?: string;
}

interface MarketModelChartProps {
  signalPair: string;
  baseCurrency: AccountCurrency;
  liveDataset: MultiPairDataset | null;
  paperTrades: PaperTrade[];
  signalAlert: CombinedSignalAlert;
  stopLoss: number;
  takeProfit: number;
  isBotRunning: boolean;
  onVolLiqChange?: (assessment: VolLiqAssessment | null) => void;
  onActiveSignalChange?: (payload: ActiveDeskSignalPayload) => void;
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
  bbUpper: number;
  bbMid: number;
  bbLower: number;
  macdHist: number;
  rsi7: number;
  hmmBull: number;
  hmmChop: number;
  hmmBear: number;
  hmmRegime: 'BULL' | 'BEAR' | 'CHOP';
  garchVolBps: number;
  ofiFlow: number;
  ofiCumDelta: number;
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
  onVolLiqChange,
  onActiveSignalChange,
}: MarketModelChartProps) {
  const [chartStyle, setChartStyle] = useState<ChartStyle>('candles');
  const [interval, setInterval] = useState<ScalpInterval>('15m');
  const [showEma, setShowEma] = useState(true);
  const [showFourier, setShowFourier] = useState(true);
  const [showBands, setShowBands] = useState(true);
  const [showPivots, setShowPivots] = useState(true);
  const [showRegimes, setShowRegimes] = useState(true);
  const [showOutliers, setShowOutliers] = useState(true);
  const [showLevels, setShowLevels] = useState(true);
  const [showTrades, setShowTrades] = useState(true);
  const [subChartTab, setSubChartTab] = useState<SubChartTab>('macd_rsi');

  const [tfPayloads, setTfPayloads] = useState<Partial<Record<ScalpInterval, LiveScalpPayload>>>({});
  const [tfLoading, setTfLoading] = useState(false);
  const [tfError, setTfError] = useState('');
  const [globalFactors, setGlobalFactors] = useState<GlobalFactorsPayload | null>(null);
  const [globalLoading, setGlobalLoading] = useState(false);

  const loadGlobalFactors = useCallback(async (silent = false) => {
    if (!silent) setGlobalLoading(true);
    try {
      const payload = await fetchGlobalFactors();
      setGlobalFactors(payload);
    } catch {
      // retain previous snapshot on transient failure
    } finally {
      if (!silent) setGlobalLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadGlobalFactors(false);
    const t = window.setInterval(() => {
      if (!document.hidden) void loadGlobalFactors(true);
    }, 120_000);
    return () => window.clearInterval(t);
  }, [loadGlobalFactors]);

  const macroEval = useMemo(
    () => evaluatePairMacroFactors(signalPair, globalFactors),
    [signalPair, globalFactors],
  );

  const loadInterval = useCallback(async (pair: string, iv: ScalpInterval, silent = false) => {
    if (!silent) setTfLoading(true);
    if (!silent) setTfError('');
    try {
      const payload = await fetchLiveScalpData(pair, iv);
      setTfPayloads((prev) => ({ ...prev, [iv]: payload }));
    } catch (err) {
      if (!silent) {
        setTfError(err instanceof Error ? err.message : 'Unable to load timeframe candles.');
      }
    } finally {
      if (!silent) setTfLoading(false);
    }
  }, []);

  // Load 5m, 15m, 1h, 4h predictions together whenever the selected pair changes
  useEffect(() => {
    let active = true;
    setTfPayloads({});
    setTfError('');
    setTfLoading(true);

    const targets: ScalpInterval[] = Array.from(new Set([...MATRIX_INTERVALS, interval]));
    void Promise.allSettled(
      targets.map((iv) => fetchLiveScalpData(signalPair, iv).then((p) => ({ iv, p }))),
    ).then((results) => {
      if (!active) return;
      const nextMap: Partial<Record<ScalpInterval, LiveScalpPayload>> = {};
      let firstErr = '';
      for (const r of results) {
        if (r.status === 'fulfilled') nextMap[r.value.iv] = r.value.p;
        else if (!firstErr) firstErr = r.reason instanceof Error ? r.reason.message : 'Feed unavailable';
      }
      setTfPayloads(nextMap);
      if (Object.keys(nextMap).length === 0 && firstErr) setTfError(firstErr);
      setTfLoading(false);
    });

    return () => {
      active = false;
    };
    // Only refetch full matrix on pair change; individual interval changes use cache or fetch below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signalPair]);

  // Fetch active interval if user picks 1m (not in default 4-card matrix) and auto-refresh fast feeds
  useEffect(() => {
    let active = true;
    if (!tfPayloads[interval] || tfPayloads[interval]?.pair !== signalPair) {
      void fetchLiveScalpData(signalPair, interval)
        .then((p) => {
          if (active) setTfPayloads((prev) => ({ ...prev, [interval]: p }));
        })
        .catch(() => {
          // handled gracefully by fallback
        });
    }
    const refreshMs = interval === '1m' || interval === '5m' ? 15_000 : 45_000;
    const timer = window.setInterval(() => {
      if (document.hidden || !active) return;
      void fetchLiveScalpData(signalPair, interval)
        .then((p) => {
          if (active) setTfPayloads((prev) => ({ ...prev, [interval]: p }));
        })
        .catch(() => {
          // keep last valid bars
        });
    }, refreshMs);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [signalPair, interval]);

  // Compute categorized 18-model (12 quant + 6 world macro/news) predictions across all timeframes
  const matrixSignals = useMemo(() => {
    const out: Partial<Record<ScalpInterval, ScalpSignalResult>> = {};
    for (const { id } of ALL_INTERVALS) {
      const payload = tfPayloads[id];
      if (payload && payload.pair === signalPair && payload.bars.length >= 25) {
        const res = computeScalpSignal(signalPair, id, payload.bars, payload.marketClosed, macroEval);
        if (res) out[id] = res;
      }
    }
    return out;
  }, [tfPayloads, signalPair, macroEval]);

  const activePayload =
    tfPayloads[interval]?.pair === signalPair ? tfPayloads[interval] ?? null : null;
  const activeSignal = matrixSignals[interval] ?? null;

  const spec = useMemo(() => getInstrumentSpec(signalPair), [signalPair]);
  const isSameCorePair = signalPair === signalAlert.pair;
  const activeMarketClosed = activePayload
    ? Boolean(activePayload.marketClosed)
    : spec.is24x7
      ? false
      : false;

  const volLiq = useMemo(() => {
    if (!activeSignal) return null;
    const marketClosed = Boolean(activePayload?.marketClosed);
    const session = evaluateMarketSession(Date.now(), marketClosed, spec.is24x7);
    return assessVolatilityAndLiquidity({
      pair: signalPair,
      signal: activeSignal,
      session,
      marketClosed,
    });
  }, [activeSignal, activePayload?.marketClosed, signalPair, spec.is24x7]);

  useEffect(() => {
    if (onVolLiqChange) onVolLiqChange(volLiq);
  }, [onVolLiqChange, volLiq]);

  useEffect(() => {
    if (!onActiveSignalChange) return;
    const lastBarLabel = activePayload?.bars[activePayload.bars.length - 1]?.label ?? '';
    const hasLiveData = Boolean(activePayload && activePayload.bars.length >= 25);
    const dataSource: ActiveDeskSignalPayload['dataSource'] = hasLiveData
      ? 'LIVE'
      : tfError && !tfLoading
        ? 'ERROR'
        : 'LOADING';
    onActiveSignalChange({
      pair: signalPair,
      interval,
      activeSignal,
      signal1h: matrixSignals['1h'] ?? null,
      marketClosed: Boolean(activePayload?.marketClosed),
      updatedAt: lastBarLabel,
      hasLiveData,
      dataSource,
      errorMessage: tfError || undefined,
    });
  }, [
    onActiveSignalChange,
    signalPair,
    interval,
    activeSignal,
    matrixSignals,
    activePayload,
    tfError,
    tfLoading,
  ]);

  const shieldLevels = useMemo(() => {
    if (!activeSignal) return null;
    const ev = evaluateEntryShield({
      pair: signalPair,
      interval,
      signal: activeSignal,
      matrixSignals,
      nowMs: Date.now(),
      marketClosed: activeMarketClosed,
      stabilitySeconds: 60,
      requiredStabilitySeconds: 60,
      cooldownSecondsLeft: 0,
    });
    return {
      pullbackLimitPrice: ev.pullbackLimitPrice,
      confirmStopPrice: ev.confirmStopPrice,
      breakEvenPrice: ev.breakEvenPrice,
    };
  }, [activeSignal, signalPair, interval, matrixSignals, activeMarketClosed]);

  const activeEntry = activeSignal
    ? activeSignal.entryPrice
    : isSameCorePair
      ? signalAlert.entryPrice
      : 0;
  const activeStopLoss = activeSignal
    ? activeSignal.stopLoss
    : isSameCorePair
      ? stopLoss
      : 0;
  const activeTakeProfit = activeSignal
    ? activeSignal.takeProfit
    : isSameCorePair
      ? takeProfit
      : 0;

  const chartData = useMemo(() => {
    let allPrices: number[] = [];
    let allReturns: number[] = [];
    let allOhlc: Array<{ o: number; h: number; l: number; c: number }> | undefined;
    let allLabels: string[] = [];
    let usingLive = false;
    let hasRealOhlc = false;

    if (activePayload && activePayload.bars.length >= 25) {
      allPrices = activePayload.bars.map((b) => b.c);
      allOhlc = activePayload.bars;
      allLabels = activePayload.bars.map((b) => b.label);
      allReturns = [];
      for (let i = 1; i < allPrices.length; i++) {
        allReturns.push(allPrices[i - 1] > 0 ? Math.log(allPrices[i] / allPrices[i - 1]) : 0);
      }
      usingLive = true;
      hasRealOhlc = true;
    } else if (
      liveDataset &&
      (liveDataset.prices as Partial<Record<string, number[]>>)[signalPair]?.length
    ) {
      usingLive = true;
      allPrices = (liveDataset.prices as Partial<Record<string, number[]>>)[signalPair] ?? [];
      allReturns = (liveDataset.returns as Partial<Record<string, number[]>>)[signalPair] ?? [];
      allOhlc = (
        liveDataset.ohlc as
          | Partial<Record<string, Array<{ o: number; h: number; l: number; c: number }>>>
          | undefined
      )?.[signalPair];
      hasRealOhlc = Boolean(allOhlc && allOhlc.length === allPrices.length);
      allLabels = liveDataset.labels ?? [];
    }

    if (allPrices.length === 0) {
      return {
        usingLive: false,
        hasRealOhlc: false,
        fastPeriod: 5,
        slowPeriod: 13,
        rows: [] as ChartRow[],
        regimeSpans: [] as Array<{ x1: string; x2: string; regime: 'BULL' | 'BEAR' | 'CHOP' }>,
        garchLongRunBps: 0,
        markers: [] as Array<{ id: string; label: string; price: number; direction: 'BUY' | 'SELL' }>,
        outlierDots: [] as ChartRow[],
        pairTrades: paperTrades.filter((t) => t.pair === signalPair).slice(0, 8),
        domain: [0, 1] as [number, number],
        dominantPeriod: 0,
        outliersRemoved: 0,
      };
    }

    const isHigherTf = interval === '1h' || interval === '4h' || interval === '1d' || interval === '1wk' || interval === '1mo';
    const fastPeriod = isHigherTf ? 9 : 5;
    const slowPeriod = isHigherTf ? 21 : 13;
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

    const fullOhlc: BasicOhlc[] = allPrices.map((close, i) => {
      const prevClose = i > 0 ? allPrices[i - 1] : close;
      if (hasRealOhlc && allOhlc && allOhlc[i]) {
        return { o: allOhlc[i].o, h: allOhlc[i].h, l: allOhlc[i].l, c: close };
      }
      const spreadPad = Math.max(Math.abs(close - prevClose) * 0.35, close * 0.00018);
      return {
        o: prevClose,
        h: Math.max(prevClose, close) + spreadPad,
        l: Math.min(prevClose, close) - spreadPad,
        c: close,
      };
    });

    const modelSeries = computeChartModelSeries(
      fullOhlc,
      spec.pipSize,
      activeSignal?.advanced.garch.alpha ?? 0.1,
      activeSignal?.advanced.garch.beta ?? 0.84,
    );

    const sliceLen = Math.min(64, allPrices.length);
    const startIdx = allPrices.length - sliceLen;

    const rows: ChartRow[] = [];
    for (let i = startIdx; i < allPrices.length; i++) {
      const bar = fullOhlc[i];
      const fVal =
        fourierSeries.length === allPrices.length
          ? fourierSeries[i]
          : fourierSeries[i - (allPrices.length - fourierSeries.length)] ?? bar.c;

      rows.push({
        idx: i - startIdx,
        label: allLabels[i] || `T${i}`,
        open: bar.o,
        high: bar.h,
        low: bar.l,
        close: bar.c,
        candleRange: [bar.l, bar.h],
        emaFast: emaFastArr[i] ?? bar.c,
        emaSlow: emaSlowArr[i] ?? bar.c,
        fourier: Number.isFinite(fVal) ? fVal : bar.c,
        bbUpper: modelSeries.bbUpper[i] ?? bar.c,
        bbMid: modelSeries.bbMid[i] ?? bar.c,
        bbLower: modelSeries.bbLower[i] ?? bar.c,
        macdHist: modelSeries.macdHistPips[i] ?? 0,
        rsi7: modelSeries.rsi7[i] ?? 50,
        hmmBull: modelSeries.hmmBullPct[i] ?? 33,
        hmmChop: modelSeries.hmmChopPct[i] ?? 34,
        hmmBear: modelSeries.hmmBearPct[i] ?? 33,
        hmmRegime: modelSeries.hmmRegime[i] ?? 'CHOP',
        garchVolBps: modelSeries.garchVolBps[i] ?? 0,
        ofiFlow: modelSeries.ofiFlow[i] ?? 0,
        ofiCumDelta: modelSeries.ofiCumDelta[i] ?? 0,
        isOutlier: outlierFlags[i],
      });
    }

    // Group contiguous HMM regimes into ReferenceArea spans for crisp shading
    const regimeSpans: Array<{ x1: string; x2: string; regime: 'BULL' | 'BEAR' | 'CHOP' }> = [];
    if (rows.length > 1) {
      let spanStart = 0;
      for (let i = 1; i <= rows.length; i++) {
        if (i === rows.length || rows[i].hmmRegime !== rows[spanStart].hmmRegime) {
          regimeSpans.push({
            x1: rows[spanStart].label,
            x2: rows[i - 1].label,
            regime: rows[spanStart].hmmRegime,
          });
          spanStart = i;
        }
      }
    }

    const pairTrades = paperTrades.filter((t) => t.pair === signalPair).slice(0, 8);
    const markers =
      interval === '1h'
        ? pairTrades.map((t, i) => {
            const targetIdx = Math.max(0, rows.length - 1 - i * 3);
            return {
              id: t.id,
              label: rows[targetIdx]?.label ?? rows[rows.length - 1]?.label ?? '',
              price: t.entryPrice,
              direction: t.direction,
            };
          })
        : [];

    const outlierDots = rows.filter((r) => r.isOutlier);

    const boundsValues = rows.flatMap((r) => [
      r.high,
      r.low,
      ...(showEma ? [r.emaFast, r.emaSlow] : []),
      ...(showFourier ? [r.fourier] : []),
      ...(showBands ? [r.bbUpper, r.bbLower] : []),
    ]);
    if (showLevels && activeEntry > 0 && activeStopLoss > 0 && activeTakeProfit > 0) {
      boundsValues.push(activeEntry, activeStopLoss, activeTakeProfit);
    }
    if (showPivots && activeSignal) {
      boundsValues.push(activeSignal.nearestSupport, activeSignal.nearestResistance);
    }
    if (showTrades) {
      markers.forEach((m) => boundsValues.push(m.price));
    }
    const finiteBounds = boundsValues.filter((v) => Number.isFinite(v) && v > 0);
    const minP = finiteBounds.length ? Math.min(...finiteBounds) : 0;
    const maxP = finiteBounds.length ? Math.max(...finiteBounds) : 1;
    const pad = Math.max((maxP - minP) * 0.08, minP * 0.00018);

    return {
      usingLive,
      hasRealOhlc,
      fastPeriod,
      slowPeriod,
      rows,
      regimeSpans,
      garchLongRunBps: modelSeries.garchLongRunBps,
      markers,
      outlierDots,
      pairTrades,
      domain: [minP - pad, maxP + pad] as [number, number],
      dominantPeriod: fourierRes.dominantPeriod,
      outliersRemoved: qcRes.outliersRemoved,
    };
  }, [
    activePayload,
    activeSignal,
    interval,
    liveDataset,
    signalPair,
    spec.pipSize,
    paperTrades,
    activeEntry,
    activeStopLoss,
    activeTakeProfit,
    showEma,
    showFourier,
    showBands,
    showPivots,
    showLevels,
    showTrades,
  ]);

  const styleButtons: { id: ChartStyle; label: string; icon: typeof CandlestickChart }[] = [
    { id: 'candles', label: 'Candles', icon: CandlestickChart },
    { id: 'line', label: 'Line', icon: LineIcon },
    { id: 'area', label: 'Area', icon: TrendingUp },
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
      id: 'bands',
      label: 'Z-Score ±2σ',
      color: 'bg-teal-400',
      active: showBands,
      toggle: () => setShowBands((v) => !v),
    },
    {
      id: 'fourier',
      label: `Fourier (${chartData.dominantPeriod}b)`,
      color: 'bg-purple-400',
      active: showFourier,
      toggle: () => setShowFourier((v) => !v),
    },
    {
      id: 'regimes',
      label: 'HMM Regimes',
      color: 'bg-emerald-400',
      active: showRegimes,
      toggle: () => setShowRegimes((v) => !v),
    },
    {
      id: 'pivots',
      label: 'S/R Pivots',
      color: 'bg-stone-400',
      active: showPivots,
      toggle: () => setShowPivots((v) => !v),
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
    ...(interval === '1h'
      ? [
          {
            id: 'trades',
            label: 'Fills',
            color: 'bg-rose-500',
            active: showTrades,
            toggle: () => setShowTrades((v) => !v),
          },
        ]
      : []),
  ];

  const badgeText = activePayload
    ? activePayload.marketClosed
      ? `Real ${interval} OHLC · Market closed`
      : spec.is24x7
        ? `Live 24/7 ${interval} OHLC`
        : `Real ${interval} OHLC`
    : chartData.usingLive
      ? 'Real 1h OHLC'
      : tfError && !tfLoading
        ? 'Feed unavailable'
        : `Loading live ${interval} feed...`;

  return (
    <div className="rounded-lg border border-stone-200 dark:border-white/10 theme-surface p-5 sm:p-6 space-y-5">
      {/* Header row + Timeframe & Chart Style Switches */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Activity className="w-4 h-4 text-emerald-500 shrink-0" />
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              {signalPair} Multi-Timeframe Chart &amp; {macroEval ? '18' : '12'}-Model Signals
            </h2>
            <span aria-hidden="true" className="text-stone-300 dark:text-white/20">·</span>
            <span
              className={`font-mono text-[11px] font-medium ${
                activePayload?.marketClosed
                  ? 'text-amber-600 dark:text-amber-400'
                  : chartData.usingLive
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {badgeText}
            </span>
          </div>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
            Compare live-candle {macroEval ? '18-model (12 quant + 6 world macro/news)' : '12-model'} predictions (net of Standard spreads) from minutes to months.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex rounded-md border border-stone-200 dark:border-white/15 bg-stone-100/80 dark:bg-black/30 p-0.5">
            {ALL_INTERVALS.map((btn) => (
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

          <button
            type="button"
            onClick={() => void loadInterval(signalPair, interval)}
            disabled={tfLoading}
            aria-label="Refresh active timeframe candles"
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-700 dark:text-stone-200 hover:opacity-90 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${tfLoading ? 'animate-spin' : ''}`} />
            <span>Sync</span>
          </button>
        </div>
      </div>

      {/* Live Candle Forming → Closing → Diminishing Timer */}
      <CandleLifecycleTimer
        interval={interval}
        marketClosed={Boolean(activePayload?.marketClosed)}
      />

      {/* Categorized Multi-Horizon Prediction Matrix (Minutes → Hours → Weeks → Months) */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-1">
        {MATRIX_INTERVALS.map((iv) => {
          const sig = matrixSignals[iv];
          const selected = interval === iv;
          const actionColor =
            sig?.action === 'BUY'
              ? 'text-emerald-600 dark:text-emerald-400'
              : sig?.action === 'SELL'
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-amber-600 dark:text-amber-400';

          return (
            <button
              key={iv}
              type="button"
              onClick={() => setInterval(iv)}
              className={`text-left rounded-md px-3 py-2.5 border transition-colors ${
                selected
                  ? 'border-amber-500 bg-amber-500/[0.08] dark:bg-amber-400/[0.08]'
                  : 'border-stone-200 dark:border-white/10 hover:bg-stone-100/70 dark:hover:bg-white/[0.04]'
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-[11px]">
                <span className="font-mono font-semibold text-stone-900 dark:text-stone-100">
                  {iv.toUpperCase()} {iv === '1h' ? '· Hours' : iv === '1d' ? '· Weeks' : iv === '1wk' ? '· Months' : ''}
                </span>
                <span className={`font-mono font-bold ${actionColor}`}>
                  {sig ? sig.action : '—'}
                </span>
              </div>
              {sig ? (
                <>
                  <div className="mt-1.5 text-[11px] font-mono tabular-nums text-stone-600 dark:text-stone-300">
                    {sig.buyVotes}B / {sig.sellVotes}S · SL {sig.slPips}p · TP {sig.tpPips}p
                  </div>
                  <div className="mt-0.5 text-[10px] font-mono tabular-nums text-stone-500 dark:text-stone-400 truncate">
                    HMM {sig.advanced.hmm.regime} · {sig.advanced.garch.sizeMultiplier.toFixed(2)}× · GBDT {sig.advanced.gbdt.probUp}%
                  </div>
                </>
              ) : (
                <div className="mt-1.5 text-[11px] font-mono text-stone-400">
                  Loading {iv}...
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Timeframe 8-Model Decision Readout */}
      <div className="pt-3 border-t border-stone-200 dark:border-white/10 space-y-3">
        {tfError && !activePayload ? (
          <div className="flex items-center gap-2 text-xs text-rose-600 dark:text-rose-400">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{tfError}</span>
          </div>
        ) : !activeSignal ? (
          <div className="text-xs text-stone-500 dark:text-stone-400 font-mono">
            Training walk-forward GBDT &amp; evaluating {macroEval ? '18' : '12'} models on {signalPair} ({interval})...
          </div>
        ) : (
          <>
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2.5 py-0.5 text-xs font-mono font-bold rounded ${
                      activeSignal.action === 'BUY'
                        ? 'bg-emerald-600 text-white'
                        : activeSignal.action === 'SELL'
                          ? 'bg-rose-600 text-white'
                          : 'bg-amber-500/20 text-amber-800 dark:text-amber-200'
                    }`}
                  >
                    {activeSignal.action}
                  </span>
                  <span className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                    {activeSignal.headline}
                  </span>
                  <span className="text-[11px] font-mono text-stone-500 dark:text-stone-400">
                    · {activeSignal.tradingNote}
                  </span>
                </div>
                <p className="text-xs text-stone-600 dark:text-stone-300">
                  {activeSignal.reason}
                </p>
              </div>

              <div className="flex flex-wrap gap-5 shrink-0 text-xs font-mono tabular-nums">
                <div>
                  <div className="text-[10px] text-stone-500">SL / TP</div>
                  <div className="font-semibold">
                    <span className="text-rose-600 dark:text-rose-400">{activeSignal.slPips}p</span>
                    {' / '}
                    <span className="text-emerald-600 dark:text-emerald-400">{activeSignal.tpPips}p</span>
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-stone-500">Spread / TP</div>
                  <div
                    className={`font-semibold ${
                      activeSignal.spreadToTargetPct >= 35
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {activeSignal.spreadToTargetPct}% ({activeSignal.typicalSpreadPips}p)
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-stone-500">Net-of-spread ({activeSignal.backtest.totalSignals} sigs)</div>
                  <div
                    className={`font-semibold ${
                      activeSignal.backtest.hitRatePct >= 55
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {activeSignal.backtest.totalSignals > 0
                      ? `${activeSignal.backtest.hitRatePct}% (${activeSignal.backtest.wins}/${activeSignal.backtest.totalSignals})`
                      : 'No setups'}
                  </div>
                </div>
              </div>
            </div>

            <EntryShieldPanel
              pair={signalPair}
              interval={interval}
              signal={activeSignal}
              matrixSignals={matrixSignals}
              marketClosed={Boolean(activePayload?.marketClosed)}
            />

            <GlobalFactorsPanel
              pair={signalPair}
              data={globalFactors}
              evaluation={macroEval}
              loading={globalLoading}
              onRefresh={() => void loadGlobalFactors(false)}
            />

            {/* Advanced Quant & ML Lab (Walk-Forward GBDT · HMM · GARCH(1,1) · OFI Proxy) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 pt-1">
              {/* 1. Walk-Forward GBDT */}
              <div className="rounded-md border border-stone-200 dark:border-white/10 bg-stone-50/70 dark:bg-black/20 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-stone-800 dark:text-stone-100">
                    Walk-Forward GBDT
                  </span>
                  <span
                    className={`font-mono font-bold text-[10px] ${
                      activeSignal.advanced.gbdt.vote === 'BUY'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : activeSignal.advanced.gbdt.vote === 'SELL'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {activeSignal.advanced.gbdt.vote}
                  </span>
                </div>
                <div className="flex items-baseline justify-between font-mono tabular-nums">
                  <span className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                    {activeSignal.advanced.gbdt.probUp}%
                  </span>
                  <span className="text-[10px] text-stone-500 dark:text-stone-400">
                    P(up) · OOS{' '}
                    {activeSignal.advanced.gbdt.oosSamples > 0
                      ? `${activeSignal.advanced.gbdt.oosAccuracyPct}% (${activeSignal.advanced.gbdt.oosWins}/${activeSignal.advanced.gbdt.oosSamples})`
                      : 'n/a'}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-stone-200 dark:bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      activeSignal.advanced.gbdt.probUp >= 56
                        ? 'bg-emerald-500'
                        : activeSignal.advanced.gbdt.probUp <= 44
                          ? 'bg-rose-500'
                          : 'bg-amber-500'
                    }`}
                    style={{ width: `${activeSignal.advanced.gbdt.probUp}%` }}
                  />
                </div>
                <div className="text-[10px] font-mono text-stone-500 dark:text-stone-400 truncate">
                  {activeSignal.advanced.gbdt.treesCount} stumps · Top: {activeSignal.advanced.gbdt.topFeature}
                </div>
              </div>

              {/* 2. Hidden Markov Regime Switching */}
              <div className="rounded-md border border-stone-200 dark:border-white/10 bg-stone-50/70 dark:bg-black/20 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-stone-800 dark:text-stone-100">
                    HMM Regime Filter
                  </span>
                  <span
                    className={`font-mono font-bold text-[10px] ${
                      activeSignal.advanced.hmm.regime === 'BULL'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : activeSignal.advanced.hmm.regime === 'BEAR'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {activeSignal.advanced.hmm.regime}
                  </span>
                </div>
                <div className="flex items-baseline justify-between font-mono tabular-nums text-[10px]">
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                    B {activeSignal.advanced.hmm.bullProb}%
                  </span>
                  <span className="text-amber-600 dark:text-amber-400 font-semibold">
                    C {activeSignal.advanced.hmm.chopProb}%
                  </span>
                  <span className="text-rose-600 dark:text-rose-400 font-semibold">
                    S {activeSignal.advanced.hmm.bearProb}%
                  </span>
                </div>
                <div className="h-2 w-full rounded-full overflow-hidden flex bg-stone-200 dark:bg-white/10">
                  <div
                    className="h-full bg-emerald-500"
                    style={{ width: `${activeSignal.advanced.hmm.bullProb}%` }}
                  />
                  <div
                    className="h-full bg-amber-400"
                    style={{ width: `${activeSignal.advanced.hmm.chopProb}%` }}
                  />
                  <div
                    className="h-full bg-rose-500"
                    style={{ width: `${activeSignal.advanced.hmm.bearProb}%` }}
                  />
                </div>
                <div className="text-[10px] font-mono text-stone-500 dark:text-stone-400 truncate">
                  3-state Gaussian HMM · {activeSignal.advanced.hmm.streakBars} bar streak
                </div>
              </div>

              {/* 3. GARCH(1,1) Volatility-Adjusted Sizing */}
              <div className="rounded-md border border-stone-200 dark:border-white/10 bg-stone-50/70 dark:bg-black/20 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-stone-800 dark:text-stone-100">
                    GARCH(1,1) Sizing
                  </span>
                  <span
                    className={`font-mono font-bold text-[10px] ${
                      activeSignal.advanced.garch.regime === 'EXTREME'
                        ? 'text-rose-600 dark:text-rose-400'
                        : activeSignal.advanced.garch.regime === 'ELEVATED'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {activeSignal.advanced.garch.regime}
                  </span>
                </div>
                <div className="flex items-baseline justify-between font-mono tabular-nums">
                  <span className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                    {activeSignal.advanced.garch.sizeMultiplier.toFixed(2)}×
                  </span>
                  <span className="text-[10px] text-stone-500 dark:text-stone-400">
                    {activeSignal.advanced.garch.forecastVolBps} / {activeSignal.advanced.garch.longRunVolBps} bps
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-stone-200 dark:bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      activeSignal.advanced.garch.volPercentile >= 90
                        ? 'bg-rose-500'
                        : activeSignal.advanced.garch.volPercentile >= 70
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(6, activeSignal.advanced.garch.volPercentile))}%` }}
                  />
                </div>
                <div className="text-[10px] font-mono text-stone-500 dark:text-stone-400 truncate">
                  α {activeSignal.advanced.garch.alpha.toFixed(2)} · β {activeSignal.advanced.garch.beta.toFixed(2)} · {activeSignal.advanced.garch.volPercentile}th pct vol
                </div>
              </div>

              {/* 4. Order-Flow Imbalance Proxy (OHLC) */}
              <div className="rounded-md border border-stone-200 dark:border-white/10 bg-stone-50/70 dark:bg-black/20 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-stone-800 dark:text-stone-100">
                    OFI Proxy (OHLC)
                  </span>
                  <span
                    className={`font-mono font-bold text-[10px] ${
                      activeSignal.advanced.ofi.vote === 'BUY'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : activeSignal.advanced.ofi.vote === 'SELL'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {activeSignal.advanced.ofi.pressureLabel}
                  </span>
                </div>
                <div className="flex items-baseline justify-between font-mono tabular-nums">
                  <span className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                    {activeSignal.advanced.ofi.netImbalance >= 0 ? '+' : ''}
                    {activeSignal.advanced.ofi.netImbalance}%
                  </span>
                  <span className="text-[10px] text-stone-500 dark:text-stone-400">
                    Δ {activeSignal.advanced.ofi.deltaSlope >= 0 ? '+' : ''}
                    {activeSignal.advanced.ofi.deltaSlope.toFixed(2)} · Wick {activeSignal.advanced.ofi.wickBias >= 0 ? '+' : ''}
                    {activeSignal.advanced.ofi.wickBias}%
                  </span>
                </div>
                <div className="relative h-1.5 w-full rounded-full bg-stone-200 dark:bg-white/10 overflow-hidden">
                  <div className="absolute left-1/2 top-0 bottom-0 w-px bg-stone-500/60" />
                  <div
                    className={`absolute top-0 bottom-0 ${
                      activeSignal.advanced.ofi.netImbalance >= 0 ? 'bg-emerald-500' : 'bg-rose-500'
                    }`}
                    style={{
                      left:
                        activeSignal.advanced.ofi.netImbalance >= 0
                          ? '50%'
                          : `${50 + activeSignal.advanced.ofi.netImbalance / 2}%`,
                      width: `${Math.min(50, Math.abs(activeSignal.advanced.ofi.netImbalance) / 2)}%`,
                    }}
                  />
                </div>
                <div className="text-[10px] font-mono text-stone-500 dark:text-stone-400 truncate">
                  {spec.is24x7 ? 'Live Binance candle OFI proxy' : 'OHLC proxy (no centralized L2 book)'}
                </div>
              </div>
            </div>

            {/* Base 8-Model Technical & Statistical Breakdown Grid (4 x 2) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              {activeSignal.rules.slice(0, 8).map((r) => (
                <div
                  key={r.id}
                  className="py-2 px-2.5 border-b border-stone-200 dark:border-white/10 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-semibold text-stone-700 dark:text-stone-200 truncate">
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

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-stone-400">
              <span className="inline-flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                No model—including walk-forward GBDT, HMM, GARCH, or order-flow proxies—can guarantee profits, especially on short timeframes. Always use a hard Stop-Loss on your live account.
              </span>
              {activePayload && (
                <span className="font-mono">
                  Last bar {activePayload.bars[activePayload.bars.length - 1]?.label} UTC · ATR(10) {activeSignal.atrPips}p
                </span>
              )}
            </div>
          </>
        )}
      </div>

      {/* Model Overlay Toggle Strip */}
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span className="text-stone-500 dark:text-stone-400 font-medium mr-1">Overlays:</span>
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

      {/* Main Composed Chart */}
      <div className="h-[340px] w-full">
        {chartData.rows.length === 0 ? (
          <div className="h-full w-full flex flex-col items-center justify-center rounded-md border border-dashed border-stone-300 dark:border-white/15 bg-stone-50/60 dark:bg-black/20 text-xs font-mono text-stone-500 dark:text-stone-400 gap-2 px-4 text-center">
            {tfError && !tfLoading ? (
              <>
                <AlertTriangle className="w-5 h-5 text-rose-500" />
                <span className="text-rose-600 dark:text-rose-400">{tfError}</span>
              </>
            ) : (
              <>
                <RefreshCw className="w-5 h-5 text-emerald-500 animate-spin" />
                <span>Loading live {signalPair} ({interval}) candles — no simulated fallback...</span>
              </>
            )}
          </div>
        ) : (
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
                    {showBands && (
                      <div className="text-[10px] text-teal-300">
                        Z ±2σ: {formatPrice(row.bbLower, signalPair)} – {formatPrice(row.bbUpper, signalPair)}
                      </div>
                    )}
                    <div className="text-[10px] text-stone-300 pt-0.5 border-t border-white/10">
                      HMM <span className="font-semibold text-amber-300">{row.hmmRegime}</span> · RSI {row.rsi7} · MACD {row.macdHist >= 0 ? '+' : ''}{row.macdHist}p
                    </div>
                    <div className="text-[10px] text-stone-300">
                      GARCH {row.garchVolBps}bps · OFI {row.ofiFlow >= 0 ? '+' : ''}{row.ofiFlow}
                    </div>
                    {row.isOutlier && (
                      <div className="text-[10px] text-amber-400 font-semibold">
                        Kurtosis QC: spike outlier clipped
                      </div>
                    )}
                  </div>
                );
              }}
            />

            {showRegimes &&
              chartData.regimeSpans.map((sp, i) => (
                <ReferenceArea
                  key={`hmm-${i}-${sp.x1}`}
                  x1={sp.x1}
                  x2={sp.x2}
                  fill={
                    sp.regime === 'BULL'
                      ? '#10B981'
                      : sp.regime === 'BEAR'
                        ? '#F43F5E'
                        : '#F59E0B'
                  }
                  fillOpacity={sp.regime === 'CHOP' ? 0.04 : 0.075}
                  strokeOpacity={0}
                />
              ))}

            {showPivots && activeSignal && (
              <>
                <ReferenceLine
                  y={activeSignal.nearestResistance}
                  stroke="#A8A29E"
                  strokeDasharray="6 4"
                  strokeOpacity={0.65}
                  label={{ value: 'R', position: 'insideTopLeft', fill: '#A8A29E', fontSize: 10 }}
                />
                <ReferenceLine
                  y={activeSignal.nearestSupport}
                  stroke="#A8A29E"
                  strokeDasharray="6 4"
                  strokeOpacity={0.65}
                  label={{ value: 'S', position: 'insideBottomLeft', fill: '#A8A29E', fontSize: 10 }}
                />
              </>
            )}

            {showLevels && activeEntry > 0 && activeStopLoss > 0 && activeTakeProfit > 0 && (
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
                {shieldLevels && (
                  <>
                    <ReferenceLine
                      y={shieldLevels.pullbackLimitPrice}
                      stroke="#D97706"
                      strokeDasharray="5 3"
                      strokeOpacity={0.85}
                      label={{ value: 'Limit', position: 'insideTopLeft', fill: '#D97706', fontSize: 10 }}
                    />
                    <ReferenceLine
                      y={shieldLevels.confirmStopPrice}
                      stroke="#0D9488"
                      strokeDasharray="4 3"
                      strokeOpacity={0.85}
                      label={{ value: 'Stop', position: 'insideBottomLeft', fill: '#0D9488', fontSize: 10 }}
                    />
                    <ReferenceLine
                      y={shieldLevels.breakEvenPrice}
                      stroke="#059669"
                      strokeDasharray="2 3"
                      strokeOpacity={0.85}
                      label={{ value: 'BE', position: 'insideTopLeft', fill: '#059669', fontSize: 10 }}
                    />
                  </>
                )}
              </>
            )}

            {showBands && (
              <>
                <Line
                  type="monotone"
                  dataKey="bbUpper"
                  stroke="#2DD4BF"
                  strokeWidth={1.1}
                  strokeDasharray="3 3"
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="bbMid"
                  stroke="#2DD4BF"
                  strokeWidth={0.9}
                  strokeOpacity={0.5}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="bbLower"
                  stroke="#2DD4BF"
                  strokeWidth={1.1}
                  strokeDasharray="3 3"
                  dot={false}
                  isAnimationActive={false}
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
        )}
      </div>

      {/* Synchronized Model Sub-Charts (MACD+RSI, HMM Regimes, GARCH Vol, OFI Pressure) */}
      <div className="pt-3 border-t border-stone-200 dark:border-white/10 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-stone-700 dark:text-stone-200">
            Live Model Sub-Chart ({interval.toUpperCase()} bars synced with candles above)
          </span>
          <div className="inline-flex rounded-md border border-stone-200 dark:border-white/15 bg-stone-100/80 dark:bg-black/30 p-0.5 text-[11px]">
            {(
              [
                { id: 'macd_rsi', label: 'MACD + RSI' },
                { id: 'hmm', label: 'HMM Regimes' },
                { id: 'garch', label: 'GARCH(1,1) Vol' },
                { id: 'ofi', label: 'OFI Pressure' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubChartTab(t.id)}
                className={`px-2.5 py-1 rounded font-semibold transition-colors whitespace-nowrap ${
                  subChartTab === t.id
                    ? 'bg-amber-500 text-stone-950'
                    : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="h-[165px] w-full">
          {subChartTab === 'macd_rsi' && (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData.rows} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(168,162,158,0.14)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 9, fill: '#A8A29E' }} axisLine={false} tickLine={false} minTickGap={34} />
                <YAxis yAxisId="macd" tick={{ fontSize: 9, fill: '#A8A29E' }} axisLine={false} tickLine={false} width={44} />
                <YAxis yAxisId="rsi" orientation="right" domain={[0, 100]} tick={{ fontSize: 9, fill: '#F59E0B' }} axisLine={false} tickLine={false} width={32} />
                <ReferenceLine yAxisId="macd" y={0} stroke="#78716C" strokeOpacity={0.5} />
                <ReferenceLine yAxisId="rsi" y={70} stroke="#F43F5E" strokeDasharray="3 3" strokeOpacity={0.55} />
                <ReferenceLine yAxisId="rsi" y={30} stroke="#10B981" strokeDasharray="3 3" strokeOpacity={0.55} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0B1914', borderColor: '#1F3A30', borderRadius: '6px', fontSize: '11px', color: '#F5F5F4' }}
                />
                <Bar yAxisId="macd" dataKey="macdHist" name="MACD Hist (pips)" isAnimationActive={false}>
                  {chartData.rows.map((r, i) => (
                    <Cell key={`mh-${i}`} fill={r.macdHist >= 0 ? '#10B981' : '#F43F5E'} fillOpacity={0.75} />
                  ))}
                </Bar>
                <Line yAxisId="rsi" type="monotone" dataKey="rsi7" name="RSI(7)" stroke="#F59E0B" strokeWidth={1.6} dot={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          )}

          {subChartTab === 'hmm' && (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData.rows} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(168,162,158,0.14)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 9, fill: '#A8A29E' }} axisLine={false} tickLine={false} minTickGap={34} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 9, fill: '#A8A29E' }} axisLine={false} tickLine={false} width={38} tickFormatter={(v) => `${v}%`} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0B1914', borderColor: '#1F3A30', borderRadius: '6px', fontSize: '11px', color: '#F5F5F4' }}
                />
                <Area type="monotone" stackId="hmm" dataKey="hmmBull" name="Bull %" stroke="#10B981" fill="#10B981" fillOpacity={0.6} isAnimationActive={false} />
                <Area type="monotone" stackId="hmm" dataKey="hmmChop" name="Chop %" stroke="#F59E0B" fill="#F59E0B" fillOpacity={0.45} isAnimationActive={false} />
                <Area type="monotone" stackId="hmm" dataKey="hmmBear" name="Bear %" stroke="#F43F5E" fill="#F43F5E" fillOpacity={0.6} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          )}

          {subChartTab === 'garch' && (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData.rows} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(168,162,158,0.14)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 9, fill: '#A8A29E' }} axisLine={false} tickLine={false} minTickGap={34} />
                <YAxis tick={{ fontSize: 9, fill: '#A8A29E' }} axisLine={false} tickLine={false} width={44} tickFormatter={(v) => `${v}bp`} />
                <ReferenceLine
                  y={chartData.garchLongRunBps}
                  stroke="#F59E0B"
                  strokeDasharray="4 4"
                  label={{ value: 'Long-run', position: 'insideTopRight', fill: '#F59E0B', fontSize: 9 }}
                />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0B1914', borderColor: '#1F3A30', borderRadius: '6px', fontSize: '11px', color: '#F5F5F4' }}
                />
                <Area type="monotone" dataKey="garchVolBps" name="GARCH Vol (bps)" stroke="#F59E0B" fill="#F59E0B" fillOpacity={0.25} strokeWidth={1.8} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          )}

          {subChartTab === 'ofi' && (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData.rows} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(168,162,158,0.14)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 9, fill: '#A8A29E' }} axisLine={false} tickLine={false} minTickGap={34} />
                <YAxis yAxisId="flow" tick={{ fontSize: 9, fill: '#A8A29E' }} axisLine={false} tickLine={false} width={40} />
                <YAxis yAxisId="delta" orientation="right" tick={{ fontSize: 9, fill: '#C084FC' }} axisLine={false} tickLine={false} width={40} />
                <ReferenceLine yAxisId="flow" y={0} stroke="#78716C" strokeOpacity={0.5} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0B1914', borderColor: '#1F3A30', borderRadius: '6px', fontSize: '11px', color: '#F5F5F4' }}
                />
                <Bar yAxisId="flow" dataKey="ofiFlow" name="OFI Bar Proxy" isAnimationActive={false}>
                  {chartData.rows.map((r, i) => (
                    <Cell key={`ofi-${i}`} fill={r.ofiFlow >= 0 ? '#10B981' : '#F43F5E'} fillOpacity={0.78} />
                  ))}
                </Bar>
                <Line yAxisId="delta" type="monotone" dataKey="ofiCumDelta" name="Cum. Delta" stroke="#C084FC" strokeWidth={1.7} dot={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Unified Multi-Model Consensus Strip (live for active instrument) */}
      <div className="pt-3 border-t border-stone-200 dark:border-white/10 space-y-2">
        <div className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
          {activeSignal
            ? `Unified ${activeSignal.rules.length}-Model ${signalPair} (${interval.toUpperCase()}) Consensus`
            : isSameCorePair
              ? 'Unified 10-Model Hourly Consensus (ML · Fourier · Taylor · VAR · Kurtosis · Bayesian + GBDT · HMM · GARCH · OFI)'
              : `Waiting for live ${signalPair} model consensus...`}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          {activeSignal
            ? activeSignal.rules.map((r) => (
                <div
                  key={r.id}
                  className="py-1.5 px-2 border-b border-stone-200 dark:border-white/10 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-semibold text-stone-700 dark:text-stone-200 truncate">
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
              ))
            : isSameCorePair
              ? signalAlert.votes.map((v) => (
                  <div
                    key={v.model}
                    className="py-1.5 px-2 border-b border-stone-200 dark:border-white/10 text-[11px]"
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
                ))
              : null}
        </div>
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
                <th className="py-1.5 font-medium text-right">P&amp;L</th>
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
