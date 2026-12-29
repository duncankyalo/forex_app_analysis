import { useMemo, useState } from 'react';
import {
  LineChart,
  Line,
  AreaChart,
  Area,
  BarChart,
  Bar,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
  Legend,
  Cell,
} from 'recharts';
import {
  RefreshCw,
  Copy,
  Check,
  Download,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import type { ForexPair, JournalEntry } from '../types/trading';
import { PAIR_SPECS, formatPrice } from '../lib/forexMath';
import {
  QUANT_PAIRS,
  computeMultiHorizonProjections,
  computeScatterRegression,
  computeSpatialPairMap,
  exportPythonMLPipeline,
  type MultiPairDataset,
  fitVar1Model,
  generateQuantDataset,
  pearsonCorrelation,
  runBayesianEdgeAnalysis,
  runFourierDecomposition,
  runKurtosisQualityControl,
  runTaylorSeriesAnalysis,
  trainInBrowserClassifier,
} from '../lib/quantEngine';
import { runAdvancedQuantModels } from '../lib/advancedQuantModels';
import type { ScalpBar } from '../lib/liveMarket';

interface QuantLabViewProps {
  journalEntries: JournalEntry[];
  liveDataset?: MultiPairDataset | null;
  liveUpdatedAt?: string;
}

type QuantTab =
  | 'advanced'
  | 'qc'
  | 'correlation'
  | 'bayes_var'
  | 'fourier_taylor'
  | 'projections'
  | 'ml_broker';

export function QuantLabView({
  journalEntries,
  liveDataset,
  liveUpdatedAt,
}: QuantLabViewProps) {
  const [activeTab, setActiveTab] = useState<QuantTab>('qc');
  const [pair, setPair] = useState<ForexPair>('EUR/USD');
  const [comparePair, setComparePair] = useState<ForexPair>('USD/JPY');
  const [seed, setSeed] = useState(42);
  const [useSynthetic, setUseSynthetic] = useState(false);
  const [zThreshold, setZThreshold] = useState(2.6);
  const [harmonics, setHarmonics] = useState(5);
  const [mlStack, setMlStack] = useState<'sklearn' | 'pytorch'>('sklearn');
  const [copiedCode, setCopiedCode] = useState(false);

  // Pull real journal win/loss counts as default Bayesian evidence
  const journalCounts = useMemo(() => {
    const wins = journalEntries.filter((e) => e.outcome === 'WIN').length;
    const losses = journalEntries.filter((e) => e.outcome === 'LOSS').length;
    return { wins, losses };
  }, [journalEntries]);

  const [priorWinPct, setPriorWinPct] = useState(45);
  const [priorStrength, setPriorStrength] = useState(12);
  const [rewardToRisk, setRewardToRisk] = useState(2.0);
  const [extraWins, setExtraWins] = useState(0);
  const [extraLosses, setExtraLosses] = useState(0);

  const usingLive = Boolean(liveDataset && !useSynthetic);
  const dataset = useMemo(
    () => (usingLive && liveDataset ? liveDataset : generateQuantDataset(180, seed)),
    [usingLive, liveDataset, seed],
  );
  const rawReturns = dataset.returns[pair];
  const prices = dataset.prices[pair];
  const spec = PAIR_SPECS[pair];

  const qc = useMemo(
    () => runKurtosisQualityControl(rawReturns, zThreshold),
    [rawReturns, zThreshold],
  );

  const corrMatrix = useMemo(
    () =>
      QUANT_PAIRS.map((rowPair) => ({
        pair: rowPair,
        values: QUANT_PAIRS.map((colPair) =>
          Number(pearsonCorrelation(dataset.returns[rowPair], dataset.returns[colPair]).toFixed(2)),
        ),
      })),
    [dataset],
  );

  const regression = useMemo(
    () => computeScatterRegression(dataset.returns[pair], dataset.returns[comparePair]),
    [dataset, pair, comparePair],
  );

  const bayesian = useMemo(
    () =>
      runBayesianEdgeAnalysis(
        priorWinPct,
        priorStrength,
        journalCounts.wins + extraWins,
        journalCounts.losses + extraLosses,
        rewardToRisk,
      ),
    [priorWinPct, priorStrength, journalCounts, extraWins, extraLosses, rewardToRisk],
  );

  const varVars: [ForexPair, ForexPair, ForexPair] = useMemo(() => {
    const others = QUANT_PAIRS.filter((p) => p !== pair);
    return [pair, others[0], others[1]];
  }, [pair]);

  const varModel = useMemo(
    () => fitVar1Model(varVars, dataset.returns),
    [varVars, dataset],
  );

  const fourier = useMemo(
    () => runFourierDecomposition(prices, dataset.labels, harmonics),
    [prices, dataset.labels, harmonics],
  );

  const taylor = useMemo(
    () => runTaylorSeriesAnalysis(prices, spec.decimals),
    [prices, spec.decimals],
  );

  const projections = useMemo(() => {
    const currentPrice = prices[prices.length - 1];
    const drift =
      varModel.nextStepReturnPct[0] * 0.5 +
      (qc.cleanedStats.mean * 0.5);
    return computeMultiHorizonProjections(
      currentPrice,
      Math.max(0.25, qc.cleanedStats.stdDev * 1.15),
      drift,
      spec.decimals,
    );
  }, [prices, varModel, qc, spec.decimals]);

  const spatialPoints = useMemo(() => computeSpatialPairMap(dataset), [dataset]);
  const mlResult = useMemo(
    () => trainInBrowserClassifier(qc.cleanedReturns),
    [qc.cleanedReturns],
  );

  const mlCode = useMemo(
    () => exportPythonMLPipeline(pair, mlStack),
    [pair, mlStack],
  );

  const handleCopyCode = async () => {
    await navigator.clipboard.writeText(mlCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleDownloadCode = () => {
    const blob = new Blob([mlCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${pair.replace('/', '').toLowerCase()}_${mlStack}_pipeline.py`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Compute the 4 advanced institutional models (Walk-Forward GBDT, HMM, GARCH(1,1), OFI Proxy)
  const { advancedQuant, ofiBarSeries } = useMemo(() => {
    const rawOhlc = dataset.ohlc?.[pair];
    const bars: ScalpBar[] = prices.map((c, idx) => {
      const prevC = idx > 0 ? prices[idx - 1] : c;
      const b = rawOhlc && rawOhlc.length === prices.length ? rawOhlc[idx] : null;
      return {
        ts: idx * 3600,
        label: dataset.labels[idx] || `T${idx}`,
        o: b ? b.o : prevC,
        h: b ? b.h : Math.max(prevC, c),
        l: b ? b.l : Math.min(prevC, c),
        c,
      };
    });

    const emaOf = (vals: number[], period: number) => {
      if (!vals.length) return [];
      const k = 2 / (period + 1);
      const out = [vals[0]];
      for (let i = 1; i < vals.length; i++) out.push(vals[i] * k + out[i - 1] * (1 - k));
      return out;
    };
    const rsiOf = (vals: number[], period = 7) => {
      const out = new Array<number>(vals.length).fill(50);
      if (vals.length <= period) return out;
      let avgGain = 0;
      let avgLoss = 0;
      for (let i = 1; i <= period; i++) {
        const diff = vals[i] - vals[i - 1];
        if (diff >= 0) avgGain += diff;
        else avgLoss -= diff;
      }
      avgGain /= period;
      avgLoss /= period;
      out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
      for (let i = period + 1; i < vals.length; i++) {
        const diff = vals[i] - vals[i - 1];
        avgGain = (avgGain * (period - 1) + (diff > 0 ? diff : 0)) / period;
        avgLoss = (avgLoss * (period - 1) + (diff < 0 ? -diff : 0)) / period;
        out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
      }
      return out;
    };

    const baseSlPips = pair === 'XAU/USD' ? 45 : pair.includes('JPY') ? 24 : 18;
    const bundle = runAdvancedQuantModels(
      bars,
      emaOf(prices, 5),
      emaOf(prices, 13),
      rsiOf(prices, 7),
      spec.pipSize,
      baseSlPips,
      3,
    );

    const recentBars = bars.slice(-30);
    const ranges = recentBars.map((b) => Math.max(b.h - b.l, 0)).sort((a, b) => a - b);
    const medRange = Math.max(ranges[Math.floor(ranges.length / 2)] ?? 0, 1e-9);
    const flowSeries = recentBars.map((b) => {
      const range = Math.max(b.h - b.l, 1e-9);
      const clv = ((b.c - b.l) - (b.h - b.c)) / range;
      const rel = Math.max(0.25, Math.min(3, range / medRange));
      return { label: b.label, flow: Number((clv * rel).toFixed(2)) };
    });

    return { advancedQuant: bundle, ofiBarSeries: flowSeries };
  }, [dataset, pair, prices, spec.pipSize]);

  // Unified consensus reading across all 8 Quant Lab models (never a guarantee!)
  const consensusVotes = useMemo(() => {
    const core = [
      { label: 'ML Classifier', dir: mlResult.signal === 'BUY' ? 1 : mlResult.signal === 'SELL' ? -1 : 0 },
      { label: 'Fourier Cycle', dir: fourier.nextCycleBias === 'Bullish' ? 1 : fourier.nextCycleBias === 'Bearish' ? -1 : 0 },
      { label: 'Taylor Slope', dir: taylor.velocity > 0 ? 1 : taylor.velocity < 0 ? -1 : 0 },
      { label: 'VAR(1) Lag', dir: varModel.nextStepReturnPct[0] > 0.01 ? 1 : varModel.nextStepReturnPct[0] < -0.01 ? -1 : 0 },
    ];
    const baseSum = core.reduce((s, v) => s + v.dir, 0);
    const garchDir = advancedQuant.garch.blocked ? 0 : baseSum > 0 ? 1 : baseSum < 0 ? -1 : 0;
    const votes = [
      ...core,
      { label: 'GBDT (Walk-Fwd)', dir: advancedQuant.gbdt.vote === 'BUY' ? 1 : advancedQuant.gbdt.vote === 'SELL' ? -1 : 0 },
      { label: 'HMM Regime', dir: advancedQuant.hmm.vote === 'BUY' ? 1 : advancedQuant.hmm.vote === 'SELL' ? -1 : 0 },
      { label: 'GARCH(1,1)', dir: garchDir },
      { label: 'OFI Proxy', dir: advancedQuant.ofi.vote === 'BUY' ? 1 : advancedQuant.ofi.vote === 'SELL' ? -1 : 0 },
    ];
    const sum = votes.reduce((s, v) => s + v.dir, 0);
    const summary = advancedQuant.garch.blocked
      ? 'Caution · High Vol'
      : sum >= 3
        ? 'Bullish Lean'
        : sum <= -3
          ? 'Bearish Lean'
          : 'Mixed / Neutral';
    return { votes, summary, sum };
  }, [mlResult, fourier, taylor, varModel, advancedQuant]);

  const corrCellStyle = (val: number) => {
    if (val >= 0.7) return 'bg-emerald-500/30 text-emerald-200 dark:text-emerald-200';
    if (val >= 0.35) return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
    if (val <= -0.7) return 'bg-rose-500/30 text-rose-800 dark:text-rose-200';
    if (val <= -0.35) return 'bg-rose-500/15 text-rose-700 dark:text-rose-300';
    return 'text-slate-600 dark:text-slate-400';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Quantitative Research Lab
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Interactive statistics, signal decomposition, VAR modeling, multi-horizon cones, spatial clustering, and ML pipelines — computed live in your browser.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            aria-label="Target currency pair"
            value={pair}
            onChange={(e) => setPair(e.target.value as ForexPair)}
            className="px-3 py-2 text-xs font-mono font-medium rounded-md border border-slate-200 dark:border-slate-700 theme-surface text-slate-900 dark:text-slate-100"
          >
            {QUANT_PAIRS.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
          <span
            className={`px-2 py-1 text-[10px] font-mono font-semibold rounded border ${
              usingLive
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
            }`}
          >
            {usingLive
              ? `LIVE 1H BARS${liveUpdatedAt ? ` · ${liveUpdatedAt.slice(11, 16)} UTC` : ''}`
              : 'SYNTHETIC SAMPLE'}
          </span>
          {liveDataset && (
            <button
              onClick={() => setUseSynthetic((v) => !v)}
              className="px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 theme-surface text-slate-700 dark:text-slate-200 hover:opacity-90 whitespace-nowrap"
            >
              {usingLive ? 'Test Synthetic' : 'Use Live Feed'}
            </button>
          )}
          <button
            onClick={() => {
              setUseSynthetic(true);
              setSeed((s) => s + 1);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 theme-surface text-slate-700 dark:text-slate-200 hover:opacity-90 transition-opacity whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Resample Synthetic
          </button>
        </div>
      </div>

      {/* Live 8-Model Quant Lab Consensus Strip */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-lg theme-surface overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-medium text-slate-500 dark:text-slate-400">
              {pair} 8-Model Lab Readout:
            </span>
            <span
              className={`font-semibold ${
                advancedQuant.garch.blocked
                  ? 'text-rose-600 dark:text-rose-400'
                  : consensusVotes.sum >= 3
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : consensusVotes.sum <= -3
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {consensusVotes.summary}
            </span>
          </div>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            Research simulation only · No model guarantees profits
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
          {consensusVotes.votes.map((v) => (
            <div key={v.label} className="px-3 py-2.5">
              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{v.label}</div>
              <div
                className={`mt-0.5 text-xs font-mono font-semibold ${
                  v.dir > 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : v.dir < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {v.dir > 0 ? 'Bullish' : v.dir < 0 ? 'Bearish' : 'Neutral'}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Module Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-900/80 border border-slate-200/60 dark:border-slate-800/80 w-fit max-w-full overflow-x-auto">
        {(
          [
            { id: 'advanced', label: 'GBDT · HMM · GARCH · OFI' },
            { id: 'qc', label: 'Kurtosis & Quality' },
            { id: 'correlation', label: 'Correlation & Scatter' },
            { id: 'bayes_var', label: 'Bayesian & VAR' },
            { id: 'fourier_taylor', label: 'Fourier & Taylor' },
            { id: 'projections', label: 'Projections & Spatial' },
            { id: 'ml_broker', label: 'ML & Broker Setup' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === tab.id
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 0: Advanced ML, Regime, Volatility Sizing & Order-Flow Proxy */}
      {activeTab === 'advanced' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {/* Walk-Forward GBDT */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 theme-surface p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Walk-Forward GBDT
                </h2>
                <span
                  className={`font-mono text-xs font-bold ${
                    advancedQuant.gbdt.vote === 'BUY'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : advancedQuant.gbdt.vote === 'SELL'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {advancedQuant.gbdt.vote}
                </span>
              </div>
              <div className="font-mono tabular-nums">
                <div className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
                  {advancedQuant.gbdt.probUp}% <span className="text-xs font-normal text-slate-500">P(up)</span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  OOS accuracy:{' '}
                  {advancedQuant.gbdt.oosSamples > 0
                    ? `${advancedQuant.gbdt.oosAccuracyPct}% (${advancedQuant.gbdt.oosWins}/${advancedQuant.gbdt.oosSamples})`
                    : 'n/a'}
                </div>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    advancedQuant.gbdt.probUp >= 56
                      ? 'bg-emerald-500'
                      : advancedQuant.gbdt.probUp <= 44
                        ? 'bg-rose-500'
                        : 'bg-amber-500'
                  }`}
                  style={{ width: `${advancedQuant.gbdt.probUp}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {advancedQuant.gbdt.treesCount} L2-regularized 2nd-order boosted stumps (XGBoost/LightGBM style). Top feature: <span className="font-medium text-slate-700 dark:text-slate-200">{advancedQuant.gbdt.topFeature}</span>.
              </p>
            </div>

            {/* HMM Regime Switching */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 theme-surface p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  HMM Regime Filter
                </h2>
                <span
                  className={`font-mono text-xs font-bold ${
                    advancedQuant.hmm.regime === 'BULL'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : advancedQuant.hmm.regime === 'BEAR'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {advancedQuant.hmm.regime}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
                <div>
                  <div className="text-[10px] text-slate-500">Bull</div>
                  <div className="text-base font-semibold text-emerald-600 dark:text-emerald-400">{advancedQuant.hmm.bullProb}%</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Chop</div>
                  <div className="text-base font-semibold text-amber-600 dark:text-amber-400">{advancedQuant.hmm.chopProb}%</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Bear</div>
                  <div className="text-base font-semibold text-rose-600 dark:text-rose-400">{advancedQuant.hmm.bearProb}%</div>
                </div>
              </div>
              <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-800">
                <div className="h-full bg-emerald-500" style={{ width: `${advancedQuant.hmm.bullProb}%` }} />
                <div className="h-full bg-amber-400" style={{ width: `${advancedQuant.hmm.chopProb}%` }} />
                <div className="h-full bg-rose-500" style={{ width: `${advancedQuant.hmm.bearProb}%` }} />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                3-state Gaussian Hidden Markov forward filter. Current state streak: <span className="font-mono font-medium text-slate-700 dark:text-slate-200">{advancedQuant.hmm.streakBars} bars</span>.
              </p>
            </div>

            {/* GARCH(1,1) Volatility Sizing */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 theme-surface p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  GARCH(1,1) Vol Sizing
                </h2>
                <span
                  className={`font-mono text-xs font-bold ${
                    advancedQuant.garch.regime === 'EXTREME'
                      ? 'text-rose-600 dark:text-rose-400'
                      : advancedQuant.garch.regime === 'ELEVATED'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {advancedQuant.garch.regime}
                </span>
              </div>
              <div className="font-mono tabular-nums">
                <div className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
                  {advancedQuant.garch.sizeMultiplier.toFixed(2)}× <span className="text-xs font-normal text-slate-500">size scalar</span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Next vol {advancedQuant.garch.forecastVolBps} bps vs {advancedQuant.garch.longRunVolBps} bps ({advancedQuant.garch.volPercentile}th pct)
                </div>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    advancedQuant.garch.volPercentile >= 90
                      ? 'bg-rose-500'
                      : advancedQuant.garch.volPercentile >= 70
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                  }`}
                  style={{ width: `${Math.min(100, Math.max(6, advancedQuant.garch.volPercentile))}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                α={advancedQuant.garch.alpha.toFixed(2)}, β={advancedQuant.garch.beta.toFixed(2)} (persistence {advancedQuant.garch.persistence.toFixed(2)}). Vol-adjusted SL: <span className="font-mono font-medium text-slate-700 dark:text-slate-200">{advancedQuant.garch.recommendedSlPips}p</span>.
              </p>
            </div>

            {/* Order-Flow Imbalance Proxy */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 theme-surface p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  OFI Proxy (OHLC)
                </h2>
                <span
                  className={`font-mono text-xs font-bold ${
                    advancedQuant.ofi.vote === 'BUY'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : advancedQuant.ofi.vote === 'SELL'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {advancedQuant.ofi.pressureLabel}
                </span>
              </div>
              <div className="font-mono tabular-nums">
                <div className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
                  {advancedQuant.ofi.netImbalance >= 0 ? '+' : ''}
                  {advancedQuant.ofi.netImbalance}% <span className="text-xs font-normal text-slate-500">5-bar net</span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Δ slope {advancedQuant.ofi.deltaSlope >= 0 ? '+' : ''}{advancedQuant.ofi.deltaSlope.toFixed(2)} · Wick bias {advancedQuant.ofi.wickBias >= 0 ? '+' : ''}{advancedQuant.ofi.wickBias}%
                </div>
              </div>
              <div className="relative h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div className="absolute left-1/2 top-0 bottom-0 w-px bg-slate-500/70" />
                <div
                  className={`absolute top-0 bottom-0 ${
                    advancedQuant.ofi.netImbalance >= 0 ? 'bg-emerald-500' : 'bg-rose-500'
                  }`}
                  style={{
                    left:
                      advancedQuant.ofi.netImbalance >= 0
                        ? '50%'
                        : `${50 + advancedQuant.ofi.netImbalance / 2}%`,
                    width: `${Math.min(50, Math.abs(advancedQuant.ofi.netImbalance) / 2)}%`,
                  }}
                />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Approximated from Close Location Value × relative bar range. Spot FX has no centralized Level-2 order book.
              </p>
            </div>
          </div>

          {/* 30-Bar Intrabar Order-Flow Pressure Chart */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 theme-surface p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {pair} Signed Order-Flow Pressure (Last 30 Hourly Bars)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Green bars show closes near highs with expanded range (buying pressure proxy); rose bars show closes near lows (selling pressure proxy).
                </p>
              </div>
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={ofiBarSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.14)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: '#94A3B8', fontSize: 10 }} interval={4} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: '#94A3B8', fontSize: 11 }} axisLine={false} tickLine={false} width={44} />
                  <ReferenceLine y={0} stroke="#64748B" />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#0F172A', borderColor: '#1E293B', borderRadius: '6px', fontSize: '12px', color: '#F1F5F9' }}
                  />
                  <Bar dataKey="flow" name="OFI Proxy" radius={[2, 2, 0, 0]}>
                    {ofiBarSeries.map((entry, idx) => (
                      <Cell
                        key={`${entry.label}-${idx}`}
                        fill={entry.flow >= 0 ? '#10B981' : '#F43F5E'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: Kurtosis Data Cleaning, Quality Control & Descriptive Statistics */}
      {activeTab === 'qc' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <div className="xl:col-span-8 rounded-lg border border-slate-200 dark:border-slate-800 theme-surface p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Quality Control Chart &amp; Kurtosis Outlier Cleaning
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    News spikes create fat tails (high kurtosis). Winsorizing prints outside ±{zThreshold.toFixed(1)}σ stabilizes downstream ML and regression models.
                  </p>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    Control limit: <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">{zThreshold.toFixed(1)}σ</span>
                  </span>
                  <input
                    type="range"
                    min={1.8}
                    max={3.5}
                    step={0.1}
                    value={zThreshold}
                    onChange={(e) => setZThreshold(Number(e.target.value))}
                    className="w-24 accent-amber-500"
                  />
                </div>
              </div>

              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={qc.controlSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.14)" vertical={false} />
                    <XAxis dataKey="index" tick={{ fill: '#94A3B8', fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: '#94A3B8', fontSize: 11 }} axisLine={false} tickLine={false} width={52} tickFormatter={(v) => `${v}%`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#0F172A', borderColor: '#1E293B', borderRadius: '6px', fontSize: '12px', color: '#F1F5F9' }}
                    />
                    <ReferenceLine y={qc.ucl} stroke="#F59E0B" strokeDasharray="4 4" label={{ value: 'UCL', fill: '#F59E0B', fontSize: 10 }} />
                    <ReferenceLine y={qc.lcl} stroke="#F59E0B" strokeDasharray="4 4" label={{ value: 'LCL', fill: '#F59E0B', fontSize: 10 }} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Line type="monotone" dataKey="raw" name="Raw Returns %" stroke="#F43F5E" strokeWidth={1.3} dot={false} />
                    <Line type="monotone" dataKey="cleaned" name="Cleaned Returns %" stroke="#F59E0B" strokeWidth={1.8} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="xl:col-span-4 rounded-lg border border-slate-200 dark:border-slate-800 theme-surface p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Descriptive Summary
                </h2>
                <span className="text-xs font-mono text-amber-600 dark:text-amber-400">
                  {qc.signalQualityLabel} · {qc.outliersRemoved} clipped
                </span>
              </div>

              <table className="w-full text-xs">
                <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2 text-left font-medium">Metric</th>
                    <th className="py-2 text-right font-medium">Raw</th>
                    <th className="py-2 text-right font-medium">Cleaned</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono tabular-nums">
                  {[
                    ['Mean (%)', qc.rawStats.mean.toFixed(4), qc.cleanedStats.mean.toFixed(4)],
                    ['Median (%)', qc.rawStats.median.toFixed(4), qc.cleanedStats.median.toFixed(4)],
                    ['Std Dev (%)', qc.rawStats.stdDev.toFixed(4), qc.cleanedStats.stdDev.toFixed(4)],
                    ['IQR (%)', qc.rawStats.iqr.toFixed(4), qc.cleanedStats.iqr.toFixed(4)],
                    ['Skewness', qc.rawStats.skewness.toFixed(2), qc.cleanedStats.skewness.toFixed(2)],
                    ['Excess Kurtosis', qc.rawStats.excessKurtosis.toFixed(2), qc.cleanedStats.excessKurtosis.toFixed(2)],
                    ['Jarque-Bera', qc.rawStats.jarqueBera.toFixed(1), qc.cleanedStats.jarqueBera.toFixed(1)],
                    ['Annualized Vol', `${qc.rawStats.annualizedVolPct.toFixed(1)}%`, `${qc.cleanedStats.annualizedVolPct.toFixed(1)}%`],
                  ].map(([label, raw, clean]) => (
                    <tr key={label}>
                      <td className="py-2.5 text-slate-600 dark:text-slate-400 font-sans">{label}</td>
                      <td className="py-2.5 text-right text-slate-700 dark:text-slate-300">{raw}</td>
                      <td className="py-2.5 text-right text-emerald-600 dark:text-emerald-400 font-medium">{clean}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Normal distribution target: Excess Kurtosis ≈ 0 and Skewness ≈ 0. Reducing extreme kurtosis helps prevent your model from overfitting rare news spikes.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Correlation Matrix, Scatter Plot & Trend Analysis */}
      {activeTab === 'correlation' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <div className="xl:col-span-6 rounded-lg border border-slate-200 dark:border-slate-800 theme-surface p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Cross-Pair Correlation Matrix
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Avoid unknowingly doubling USD risk by checking how strongly pairs move together (Pearson r).
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-center text-xs font-mono tabular-nums border-separate border-spacing-1">
                <thead>
                  <tr>
                    <th className="p-2 text-left text-slate-500 font-sans font-medium">Pair</th>
                    {QUANT_PAIRS.map((p) => (
                      <th key={p} className="p-2 text-slate-500 font-medium whitespace-nowrap">
                        {p.replace('/', '')}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {corrMatrix.map((row) => (
                    <tr key={row.pair}>
                      <td className="p-2 text-left font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {row.pair}
                      </td>
                      {row.values.map((val, cIdx) => (
                        <td
                          key={QUANT_PAIRS[cIdx]}
                          className={`p-2 rounded cursor-pointer transition-opacity hover:opacity-80 ${corrCellStyle(val)}`}
                          onClick={() => {
                            setPair(row.pair);
                            setComparePair(QUANT_PAIRS[cIdx]);
                          }}
                          title={`Click to plot ${row.pair} vs ${QUANT_PAIRS[cIdx]}`}
                        >
                          {val.toFixed(2)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="xl:col-span-6 rounded-lg border border-slate-200 dark:border-slate-800 theme-surface p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Scatter Plot &amp; OLS Trend Line
                </h2>
                <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                  y = {regression.slope.toFixed(2)}x {regression.intercept >= 0 ? '+' : ''}{regression.intercept.toFixed(3)} · R² = {regression.rSquared.toFixed(2)} · {regression.trendDirection}
                </p>
              </div>
              <select
                aria-label="Compare against pair"
                value={comparePair}
                onChange={(e) => setComparePair(e.target.value as ForexPair)}
                className="px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              >
                {QUANT_PAIRS.map((p) => (
                  <option key={p} value={p}>vs {p}</option>
                ))}
              </select>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 10, right: 12, bottom: 10, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.14)" />
                  <XAxis type="number" dataKey="x" name={pair} unit="%" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                  <YAxis type="number" dataKey="y" name={comparePair} unit="%" tick={{ fill: '#94A3B8', fontSize: 11 }} width={48} />
                  <Tooltip
                    cursor={{ strokeDasharray: '3 3' }}
                    contentStyle={{ backgroundColor: '#0F172A', borderColor: '#1E293B', borderRadius: '6px', fontSize: '12px', color: '#F1F5F9' }}
                  />
                  <Scatter name={`${pair} vs ${comparePair}`} data={regression.points} fill="#F59E0B" fillOpacity={0.72} />
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Bayesian Edge Updating & VAR(1) Statistical Modeling */}
      {activeTab === 'bayes_var' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Bayesian Updater */}
          <div className="xl:col-span-6 rounded-lg border border-slate-200 dark:border-slate-800 theme-surface p-6 space-y-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Bayesian Win-Probability Updater
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Combines your starting belief with real trades from your journal ({journalCounts.wins}W / {journalCounts.losses}L) to estimate whether your edge genuinely beats break-even.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-slate-500 mb-1">Prior Win % ({priorWinPct}%)</label>
                <input type="range" min={15} max={80} value={priorWinPct} onChange={(e) => setPriorWinPct(Number(e.target.value))} className="w-full accent-indigo-500" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Prior Weight ({priorStrength})</label>
                <input type="range" min={4} max={40} value={priorStrength} onChange={(e) => setPriorStrength(Number(e.target.value))} className="w-full accent-indigo-500" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Reward:Risk (1:{rewardToRisk})</label>
                <input type="range" min={0.5} max={4} step={0.1} value={rewardToRisk} onChange={(e) => setRewardToRisk(Number(e.target.value))} className="w-full accent-emerald-500" />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                onClick={() => setExtraWins((w) => w + 1)}
                className="px-2.5 py-1.5 rounded bg-emerald-600/15 text-emerald-700 dark:text-emerald-400 font-medium hover:bg-emerald-600/25"
              >
                +1 Simulated Win
              </button>
              <button
                onClick={() => setExtraLosses((l) => l + 1)}
                className="px-2.5 py-1.5 rounded bg-rose-600/15 text-rose-700 dark:text-rose-400 font-medium hover:bg-rose-600/25"
              >
                +1 Simulated Loss
              </button>
              {(extraWins > 0 || extraLosses > 0) && (
                <button
                  onClick={() => { setExtraWins(0); setExtraLosses(0); }}
                  className="px-2.5 py-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 underline"
                >
                  Reset to Journal
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-4 border-y border-slate-200 dark:border-slate-800 py-3 text-xs">
              <div>
                <div className="text-slate-500">Posterior Mean</div>
                <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {bayesian.posteriorMeanPct}%
                </div>
              </div>
              <div>
                <div className="text-slate-500">95% Credible Band</div>
                <div className="text-sm font-mono font-medium tabular-nums text-slate-700 dark:text-slate-300 mt-1">
                  {bayesian.credibleLowPct}% – {bayesian.credibleHighPct}%
                </div>
              </div>
              <div>
                <div className="text-slate-500">P(Edge &gt; Break-even)</div>
                <div className="text-lg font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {bayesian.probBeatsBreakevenPct}%
                </div>
              </div>
            </div>

            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={bayesian.curve} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.14)" vertical={false} />
                  <XAxis dataKey="probPct" tick={{ fill: '#94A3B8', fontSize: 11 }} tickFormatter={(v) => `${v}%`} />
                  <YAxis hide />
                  <Tooltip contentStyle={{ backgroundColor: '#0F172A', borderColor: '#1E293B', borderRadius: '6px', fontSize: '12px', color: '#F1F5F9' }} />
                  <ReferenceLine x={Math.round((1 / (1 + rewardToRisk)) * 100)} stroke="#F59E0B" strokeDasharray="4 4" label={{ value: 'BE', fill: '#F59E0B', fontSize: 10 }} />
                  <Area type="monotone" dataKey="prior" name="Prior" stroke="#94A3B8" fill="#94A3B8" fillOpacity={0.14} />
                  <Area type="monotone" dataKey="posterior" name="Posterior" stroke="#8B5CF6" fill="#8B5CF6" fillOpacity={0.28} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* VAR(1) Statistical Modeling */}
          <div className="xl:col-span-6 rounded-lg border border-slate-200 dark:border-slate-800 theme-surface p-6 space-y-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                VAR(1) Vector Autoregression Model
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Simultaneously regresses lag-1 returns of {varVars.join(', ')} to capture cross-pair spillover effects.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono tabular-nums">
                <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2 text-left font-sans font-medium">Equation</th>
                    <th className="py-2 text-right font-medium">Const</th>
                    {varVars.map((v) => (
                      <th key={v} className="py-2 text-right font-medium">{v.replace('/', '')}[-1]</th>
                    ))}
                    <th className="py-2 text-right font-medium">R²</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {varVars.map((v, i) => (
                    <tr key={v}>
                      <td className="py-2.5 text-left font-semibold text-slate-800 dark:text-slate-200">{v}</td>
                      {varModel.coefficients[i].map((c, j) => (
                        <td key={j} className="py-2.5 text-right text-slate-600 dark:text-slate-300">
                          {c >= 0 ? '+' : ''}{c.toFixed(3)}
                        </td>
                      ))}
                      <td className="py-2.5 text-right text-emerald-600 dark:text-emerald-400 font-medium">
                        {varModel.rSquared[i].toFixed(3)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={varModel.multiStepForecast} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.14)" vertical={false} />
                  <XAxis dataKey="step" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                  <YAxis tick={{ fill: '#94A3B8', fontSize: 11 }} tickFormatter={(v) => `${v}%`} width={48} />
                  <Tooltip contentStyle={{ backgroundColor: '#0F172A', borderColor: '#1E293B', borderRadius: '6px', fontSize: '12px', color: '#F1F5F9' }} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Line type="monotone" dataKey="v0" name={varVars[0]} stroke="#F59E0B" strokeWidth={2} />
                  <Line type="monotone" dataKey="v1" name={varVars[1]} stroke="#10B981" strokeWidth={1.75} />
                  <Line type="monotone" dataKey="v2" name={varVars[2]} stroke="#F59E0B" strokeWidth={1.75} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: Fourier Decomposition & Taylor Series Local Expansion */}
      {activeTab === 'fourier_taylor' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <div className="xl:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 theme-surface p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Fourier Cycle Decomposition (DFT)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Dominant cycle: <span className="font-mono">{fourier.dominantPeriod} bars</span> · Variance captured: <span className="font-mono">{fourier.varianceCapturedPct}%</span> · Bias: <span className="font-medium text-amber-500">{fourier.nextCycleBias}</span>
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span>Harmonics: <span className="font-mono">{harmonics}</span></span>
                <input type="range" min={1} max={12} value={harmonics} onChange={(e) => setHarmonics(Number(e.target.value))} className="w-24 accent-amber-500" />
              </div>
            </div>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={fourier.series} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.14)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: '#94A3B8', fontSize: 10 }} interval={15} />
                  <YAxis domain={['auto', 'auto']} tick={{ fill: '#94A3B8', fontSize: 11 }} width={64} />
                  <Tooltip contentStyle={{ backgroundColor: '#0F172A', borderColor: '#1E293B', borderRadius: '6px', fontSize: '12px', color: '#F1F5F9' }} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Line type="monotone" dataKey="actual" name="Actual Price" stroke="#94A3B8" strokeWidth={1.5} dot={false} />
                  <Line type="monotone" dataKey="reconstructed" name="Fourier Wave" stroke="#F59E0B" strokeWidth={2.2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                Top Frequency Spectrum (Cycle Period in Bars)
              </div>
              <div className="h-32 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={fourier.spectrum}>
                    <XAxis dataKey="periodBars" tick={{ fill: '#94A3B8', fontSize: 10 }} />
                    <YAxis hide />
                    <Tooltip contentStyle={{ backgroundColor: '#0F172A', borderColor: '#1E293B', borderRadius: '6px', fontSize: '12px', color: '#F1F5F9' }} />
                    <Bar dataKey="amplitude" name="Amplitude" fill="#10B981" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="xl:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 theme-surface p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Taylor Series Local Expansion
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {taylor.regimeNote}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs font-mono tabular-nums py-3 border-y border-slate-200 dark:border-slate-800">
              <div>
                <div className="text-slate-500 font-sans">1st f&prime; (Vel)</div>
                <div className="mt-1 text-slate-900 dark:text-slate-100">{taylor.velocity.toFixed(spec.decimals)}</div>
              </div>
              <div>
                <div className="text-slate-500 font-sans">2nd f&Prime; (Accel)</div>
                <div className="mt-1 text-slate-900 dark:text-slate-100">{taylor.acceleration.toFixed(spec.decimals)}</div>
              </div>
              <div>
                <div className="text-slate-500 font-sans">3rd f&Prime;&prime; (Jerk)</div>
                <div className="mt-1 text-slate-900 dark:text-slate-100">{taylor.jerk.toFixed(spec.decimals)}</div>
              </div>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={taylor.points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.14)" vertical={false} />
                  <XAxis dataKey="t" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                  <YAxis domain={['auto', 'auto']} tick={{ fill: '#94A3B8', fontSize: 11 }} width={64} />
                  <Tooltip contentStyle={{ backgroundColor: '#0F172A', borderColor: '#1E293B', borderRadius: '6px', fontSize: '12px', color: '#F1F5F9' }} />
                  <ReferenceLine x="Now" stroke="#F59E0B" strokeDasharray="3 3" />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Line type="monotone" dataKey="actual" name="Actual" stroke="#F8FAFC" strokeWidth={2} connectNulls />
                  <Line type="monotone" dataKey="linear" name="1st Linear" stroke="#F59E0B" strokeDasharray="4 4" dot={false} />
                  <Line type="monotone" dataKey="quadratic" name="2nd Quadratic" stroke="#A78BFA" dot={false} />
                  <Line type="monotone" dataKey="cubic" name="3rd Cubic" stroke="#10B981" dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: Multi-Horizon Projections & Spatial Pair Analysis */}
      {activeTab === 'projections' && (
        <div className="space-y-6">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 theme-surface overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Multi-Horizon Projections — {pair} (Minutes, Hours, Weeks, Months)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Blends VAR drift with volatility-scaled 80% uncertainty bands. Wider ranges reflect real market unpredictability further into the future.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-6 py-3 font-medium">Horizon</th>
                    <th className="px-4 py-3 font-medium text-right">Point Estimate</th>
                    <th className="px-4 py-3 font-medium text-right">80% Range (Low – High)</th>
                    <th className="px-4 py-3 font-medium text-right">Drift %</th>
                    <th className="px-4 py-3 font-medium text-right">± Uncertainty</th>
                    <th className="px-6 py-3 font-medium text-right">Bias</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono tabular-nums">
                  {projections.map((p) => (
                    <tr key={p.horizon} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="px-6 py-3.5 font-sans font-medium text-slate-900 dark:text-slate-100">
                        {p.horizon}
                      </td>
                      <td className="px-4 py-3.5 text-right text-slate-900 dark:text-slate-100 font-semibold">
                        {formatPrice(p.pointEstimate, pair)}
                      </td>
                      <td className="px-4 py-3.5 text-right text-slate-600 dark:text-slate-300">
                        {formatPrice(p.lowBound, pair)} – {formatPrice(p.highBound, pair)}
                      </td>
                      <td
                        className={`px-4 py-3.5 text-right ${
                          p.changePct > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : p.changePct < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-500'
                        }`}
                      >
                        {p.changePct > 0 ? '+' : ''}{p.changePct.toFixed(2)}%
                      </td>
                      <td className="px-4 py-3.5 text-right text-amber-600 dark:text-amber-400">
                        ±{p.uncertaintyPct.toFixed(2)}%
                      </td>
                      <td className="px-6 py-3.5 text-right font-sans text-slate-700 dark:text-slate-300">
                        {p.bias}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            <div className="xl:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 theme-surface p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Spatial Regime Clustering (Volatility vs Trend Persistence)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Pairs above 0.51 persistence favor trend-following bots; pairs below 0.49 favor mean-reversion strategies.
                </p>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 10, right: 18, bottom: 10, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.14)" />
                    <XAxis type="number" dataKey="volatilityPct" name="Annualized Vol" unit="%" tick={{ fill: '#94A3B8', fontSize: 11 }} />
                    <YAxis type="number" dataKey="trendPersistence" name="Persistence" domain={[0.25, 0.78]} tick={{ fill: '#94A3B8', fontSize: 11 }} width={48} />
                    <ReferenceLine y={0.5} stroke="#94A3B8" strokeDasharray="4 4" />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#0F172A', borderColor: '#1E293B', borderRadius: '6px', fontSize: '12px', color: '#F1F5F9' }}
                      formatter={(val: unknown, name: unknown) => [String(val), String(name)]}
                    />
                    <Scatter name="Currency Pairs" data={spatialPoints}>
                      {spatialPoints.map((pt) => (
                        <Cell
                          key={pt.pair}
                          fill={
                            pt.cluster === 'High-Vol News'
                              ? '#F59E0B'
                              : pt.cluster === 'Trending'
                              ? '#10B981'
                              : '#F59E0B'
                          }
                        />
                      ))}
                    </Scatter>
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="xl:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 theme-surface p-6 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Spatial Strategy Fit by Pair
              </h3>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {spatialPoints.map((pt) => (
                  <div key={pt.pair} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-medium text-slate-900 dark:text-slate-100">{pt.pair}</span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className="text-slate-500">{pt.cluster}</span>
                    </div>
                    <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {pt.volatilityPct}% vol · H {pt.trendPersistence}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: Machine Learning (In-Browser + sklearn/PyTorch Transformer Export) & Honest Broker Guide */}
      {activeTab === 'ml_broker' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* Real In-Browser Classifier */}
            <div className="xl:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 theme-surface p-6 space-y-5">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  In-Browser Logistic ML Classifier
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Trained live via gradient descent on strictly chronological splits ({mlResult.trainSamples} train / {mlResult.testSamples} out-of-sample test bars, zero data leakage).
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3 py-3 border-y border-slate-200 dark:border-slate-800 text-xs">
                <div>
                  <div className="text-slate-500">Test Accuracy</div>
                  <div className="mt-1 text-xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {mlResult.testAccuracyPct}%
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Next Up Prob</div>
                  <div className="mt-1 text-xl font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                    {mlResult.nextUpProbPct}%
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Brier Score</div>
                  <div className="mt-1 text-xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {mlResult.brierScore}
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="font-medium text-slate-700 dark:text-slate-300">
                  Learned Feature Weights
                </div>
                {mlResult.featureWeights.map((fw) => (
                  <div key={fw.feature} className="space-y-1">
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-slate-400">{fw.feature}</span>
                      <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {fw.weight >= 0 ? '+' : ''}{fw.weight}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded ${fw.weight >= 0 ? 'bg-emerald-500' : 'bg-rose-500'}`}
                        style={{ width: `${Math.min(100, Math.abs(fw.weight) * 140)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Python scikit-learn / PyTorch Transformer Exporter */}
            <div className="xl:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 theme-surface overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 rounded bg-slate-100 dark:bg-slate-900">
                  <button
                    onClick={() => setMlStack('sklearn')}
                    className={`px-3 py-1 text-xs font-medium rounded ${
                      mlStack === 'sklearn'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    scikit-learn + VAR
                  </button>
                  <button
                    onClick={() => setMlStack('pytorch')}
                    className={`px-3 py-1 text-xs font-medium rounded ${
                      mlStack === 'pytorch'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    PyTorch Transformer
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleCopyCode}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedCode ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    onClick={handleDownloadCode}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-amber-500 hover:bg-amber-400 text-stone-950 font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" /> Download .py
                  </button>
                </div>
              </div>
              <pre className="p-5 text-xs font-mono leading-relaxed overflow-x-auto bg-slate-950 text-slate-200 max-h-[360px]">
                <code>{mlCode}</code>
              </pre>
            </div>
          </div>

          {/* Honest Reality Check: Automation & Broker Connection */}
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-6 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Live Auto-Trading &amp; Broker Connection Status: Not Connected (Safe Simulation Mode)
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Aitken Trade is a browser-based research, simulation, and code-export app. It is <strong>not</strong> connected to a real brokerage account and cannot place live trades automatically while your browser is closed. No statistical or machine-learning model guarantees profits in live forex markets.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 text-xs">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  1. Pick a Regulated Broker
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  Use regulated brokers with official MT5 or REST APIs and verify real spreads on a demo account first.
                </p>
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  2. Export &amp; Host on a VPS
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  To trade 24/7 automatically while away, export the MQL5 EA (MetaTrader 5 VPS), Pine Script (TradingView webhooks), or Python pipeline to your own secure server.
                </p>
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  3. Forward-Test on Demo First
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  Validate real broker spreads, slippage, and daily kill-switch limits on a demo account for several months before risking live funds.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
