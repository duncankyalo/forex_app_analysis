import { useCallback, useEffect, useMemo, useState } from 'react';
import { Save, Trash2, Copy, Check, ArrowUpRight, RefreshCw, Target } from 'lucide-react';
import type {
  AccountCurrency,
  ForexPair,
  PositionPreset,
} from '../types/trading';
import {
  ALL_PAIRS,
  CURRENCY_LIST,
  PAIR_SPECS,
  USD_EXCHANGE_RATES,
  calculatePositionSize,
  formatMoney,
  formatPrice,
} from '../lib/forexMath';
import {
  type LiveScalpPayload,
  type ScalpInterval,
  fetchLiveScalpData,
} from '../lib/liveMarket';
import { computeScalpSignal } from '../lib/scalpEngine';
import {
  type GlobalFactorsPayload,
  evaluatePairMacroFactors,
  fetchGlobalFactors,
} from '../lib/globalFactors';
import { evaluateMarketSession } from '../lib/entryShield';
import { assessVolatilityAndLiquidity } from '../lib/volatilityLiquidity';

interface CalculatorViewProps {
  defaultBalance: number;
  baseCurrency: AccountCurrency;
  presets: PositionPreset[];
  onSavePreset: (preset: Omit<PositionPreset, 'id' | 'ownerId' | 'createdAt'>) => Promise<void> | void;
  onDeletePreset: (id: string) => Promise<void> | void;
  onLogDraftToJournal: (draft: {
    pair: ForexPair;
    lots: number;
    riskAmount: number;
    stopLossPips: number;
    takeProfitPips: number;
  }) => void;
}

const TF_OPTIONS: Array<{ id: ScalpInterval; label: string }> = [
  { id: '1m', label: '1m' },
  { id: '5m', label: '5m' },
  { id: '15m', label: '15m' },
  { id: '1h', label: '1h' },
  { id: '4h', label: '4h' },
  { id: '1d', label: '1D' },
  { id: '1wk', label: '1W' },
  { id: '1mo', label: '1M' },
];

const LOT_CHIPS = [0.01, 0.05, 0.1, 0.25, 0.5, 1.0];

export function CalculatorView({
  defaultBalance,
  baseCurrency,
  presets,
  onSavePreset,
  onDeletePreset,
  onLogDraftToJournal,
}: CalculatorViewProps) {
  const [pair, setPair] = useState<ForexPair>('EUR/USD');
  const [interval, setInterval] = useState<ScalpInterval>('15m');
  const [accountCurrency, setAccountCurrency] = useState<AccountCurrency>(baseCurrency);
  const [accountBalance, setAccountBalance] = useState<number>(defaultBalance);
  const [lotMode, setLotMode] = useState<'manual' | 'auto'>('manual');
  const [manualLots, setManualLots] = useState<number>(0.1);
  const [riskPercent, setRiskPercent] = useState<number>(1.0);
  const [autoSlTp, setAutoSlTp] = useState<boolean>(true);
  const [stopLossPips, setStopLossPips] = useState<number>(18);
  const [takeProfitPips, setTakeProfitPips] = useState<number>(42);
  const [leverage, setLeverage] = useState<number>(400);
  const [presetName, setPresetName] = useState('');
  const [copiedLots, setCopiedLots] = useState(false);

  // Live 18-model signal feed for automatic SL/TP
  const [scalpPayload, setScalpPayload] = useState<LiveScalpPayload | null>(null);
  const [globalFactors, setGlobalFactors] = useState<GlobalFactorsPayload | null>(null);
  const [modelLoading, setModelLoading] = useState<boolean>(false);
  const [modelError, setModelError] = useState<string>('');

  const loadModelData = useCallback(
    async (targetPair: ForexPair, targetIv: ScalpInterval) => {
      setModelLoading(true);
      setModelError('');
      try {
        const [sRes, gRes] = await Promise.allSettled([
          fetchLiveScalpData(targetPair, targetIv),
          fetchGlobalFactors(),
        ]);
        if (sRes.status === 'fulfilled') setScalpPayload(sRes.value);
        else setModelError('Could not load live candle feed right now.');
        if (gRes.status === 'fulfilled') setGlobalFactors(gRes.value);
      } finally {
        setModelLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadModelData(pair, interval);
  }, [pair, interval, loadModelData]);

  const macroEval = useMemo(
    () => evaluatePairMacroFactors(pair, globalFactors),
    [pair, globalFactors],
  );

  const modelSignal = useMemo(() => {
    if (!scalpPayload || scalpPayload.pair !== pair || scalpPayload.bars.length < 25) return null;
    return computeScalpSignal(pair, interval, scalpPayload.bars, scalpPayload.marketClosed, macroEval);
  }, [scalpPayload, pair, interval, macroEval]);

  // Automatically sync SL/TP pips from the live model (leaving Lot Size untouched!)
  useEffect(() => {
    if (!autoSlTp || !modelSignal) return;
    if (modelSignal.slPips > 0 && modelSignal.tpPips > 0) {
      setStopLossPips(Number(modelSignal.slPips.toFixed(1)));
      setTakeProfitPips(Number(modelSignal.tpPips.toFixed(1)));
    }
  }, [autoSlTp, modelSignal]);

  const handleApplyModelSlTp = () => {
    if (!modelSignal) return;
    setStopLossPips(Number(modelSignal.slPips.toFixed(1)));
    setTakeProfitPips(Number(modelSignal.tpPips.toFixed(1)));
    setAutoSlTp(true);
  };

  const baseCalc = useMemo(
    () =>
      calculatePositionSize({
        pair,
        accountCurrency,
        accountBalance,
        riskPercent,
        stopLossPips,
        takeProfitPips,
        leverage,
      }),
    [pair, accountCurrency, accountBalance, riskPercent, stopLossPips, takeProfitPips, leverage],
  );

  const spec = PAIR_SPECS[pair];

  // Live metrics supporting manual lot override OR auto lot from risk %
  const result = useMemo(() => {
    const activeLots =
      lotMode === 'manual'
        ? Math.max(0.01, Math.min(100, Number(manualLots) || 0.01))
        : baseCalc.standardLots;
    const pipVal = baseCalc.pipValuePerStandardLot;
    const slPips = Math.max(0.5, stopLossPips);
    const tpPips = Math.max(0.5, takeProfitPips);
    const riskAmountAccount = slPips * pipVal * activeLots;
    const rewardAmountAccount = tpPips * pipVal * activeLots;
    const effectiveRiskPct = accountBalance > 0 ? (riskAmountAccount / accountBalance) * 100 : 0;
    const riskRewardRatio = tpPips / slPips;
    const breakevenWinRatePct = (1 / (1 + riskRewardRatio)) * 100;
    const spreadCost = spec.typicalSpreadPips * pipVal * activeLots;

    const liveRefPrice =
      modelSignal?.entryPrice && modelSignal.entryPrice > 0
        ? modelSignal.entryPrice
        : spec.referencePrice;
    const usdToAccount = USD_EXCHANGE_RATES[accountCurrency] ?? 1;
    let notionalUsd = 0;
    if (spec.pair === 'XAU/USD') notionalUsd = activeLots * spec.contractSize * liveRefPrice;
    else if (spec.base === 'USD') notionalUsd = activeLots * spec.contractSize;
    else if (spec.quote === 'USD') notionalUsd = activeLots * spec.contractSize * liveRefPrice;
    else notionalUsd = (activeLots * spec.contractSize) / (USD_EXCHANGE_RATES[spec.base as AccountCurrency] ?? 1);
    const estimatedMarginAccount = (notionalUsd / Math.max(1, leverage)) * usdToAccount;
    const marginUtilizationPct = accountBalance > 0 ? (estimatedMarginAccount / accountBalance) * 100 : 0;

    return {
      standardLots: activeLots,
      miniLots: activeLots * 10,
      microLots: activeLots * 100,
      units: Math.round(activeLots * spec.contractSize),
      pipValuePerStandardLot: pipVal,
      riskAmountAccount,
      rewardAmountAccount,
      effectiveRiskPct,
      riskRewardRatio,
      breakevenWinRatePct,
      estimatedMarginAccount,
      marginUtilizationPct,
      spreadCostAtRecommendedLots: spreadCost,
      liveRefPrice,
    };
  }, [lotMode, manualLots, baseCalc, stopLossPips, takeProfitPips, accountBalance, spec, modelSignal, accountCurrency, leverage]);

  // Exact SL/TP price previews based on live model entry & direction
  const priceLevels = useMemo(() => {
    const entry = result.liveRefPrice;
    const dir = modelSignal?.action === 'SELL' ? 'SELL' : 'BUY';
    const slPrice =
      dir === 'BUY' ? entry - stopLossPips * spec.pipSize : entry + stopLossPips * spec.pipSize;
    const tpPrice =
      dir === 'BUY' ? entry + takeProfitPips * spec.pipSize : entry - takeProfitPips * spec.pipSize;
    return { dir, entry, slPrice, tpPrice };
  }, [result.liveRefPrice, modelSignal?.action, stopLossPips, takeProfitPips, spec.pipSize]);

  const handleLoadPreset = (p: PositionPreset) => {
    setPair(p.pair);
    setAccountCurrency(p.accountCurrency);
    setAccountBalance(p.accountBalance);
    setRiskPercent(p.riskPercent);
    setAutoSlTp(false);
    setStopLossPips(p.stopLossPips);
    setTakeProfitPips(p.takeProfitPips);
  };

  const handleSave = async () => {
    const cleanName = presetName.trim() || `${pair} ${interval.toUpperCase()} (${stopLossPips}/${takeProfitPips}p)`;
    await onSavePreset({
      name: cleanName.slice(0, 60),
      pair,
      accountCurrency,
      accountBalance: Math.max(10, accountBalance),
      riskPercent: Math.min(20, Math.max(0.05, Number(result.effectiveRiskPct.toFixed(2)))),
      stopLossPips: Math.max(1, stopLossPips),
      takeProfitPips: Math.max(1, takeProfitPips),
    });
    setPresetName('');
  };

  const handleCopyLots = async () => {
    await navigator.clipboard.writeText(result.standardLots.toFixed(2));
    setCopiedLots(true);
    setTimeout(() => setCopiedLots(false), 1600);
  };

  const volLiq = useMemo(() => {
    if (!modelSignal) return null;
    const marketClosed = Boolean(scalpPayload?.marketClosed);
    const session = evaluateMarketSession(Date.now(), marketClosed);
    return assessVolatilityAndLiquidity({
      pair,
      signal: modelSignal,
      session,
      marketClosed,
    });
  }, [modelSignal, scalpPayload?.marketClosed, pair]);

  const signalTone =
    modelSignal?.action === 'BUY'
      ? 'bg-emerald-600 text-white'
      : modelSignal?.action === 'SELL'
        ? 'bg-rose-600 text-white'
        : 'bg-amber-500/20 text-amber-800 dark:text-amber-200 border border-amber-500/35';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100">
            Position Size &amp; Model SL/TP Calculator
          </h1>
          <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">
            Automatically fills Stop Loss &amp; Take Profit from your live 18-model ATR predictions while letting you change Lot Size manually anytime.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadModelData(pair, interval)}
          disabled={modelLoading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/5 disabled:opacity-50 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${modelLoading ? 'animate-spin' : ''}`} />
          <span>Refresh Model</span>
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Input controls */}
        <div className="xl:col-span-5 rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-[#0f1614] p-6 space-y-5">
          {/* Pair & Currency */}
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block text-stone-500 dark:text-stone-400 mb-1.5 font-medium">
                Currency Pair
              </label>
              <select
                value={pair}
                onChange={(e) => setPair(e.target.value as ForexPair)}
                className="w-full px-3 py-2.5 rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-[#090e0c] text-stone-900 dark:text-stone-100 font-mono text-sm"
              >
                {ALL_PAIRS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-stone-500 dark:text-stone-400 mb-1.5 font-medium">
                Account Currency
              </label>
              <select
                value={accountCurrency}
                onChange={(e) => setAccountCurrency(e.target.value as AccountCurrency)}
                className="w-full px-3 py-2.5 rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-[#090e0c] text-stone-900 dark:text-stone-100 font-mono text-sm"
              >
                {CURRENCY_LIST.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Model Timeframe Selector */}
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-stone-500 dark:text-stone-400 font-medium">Model Timeframe</span>
              <span className="font-mono text-[10px] text-stone-500 dark:text-stone-400">
                {modelSignal ? `${modelSignal.totalRules}-Model ATR` : modelLoading ? 'Loading…' : 'Offline'}
              </span>
            </div>
            <div className="flex flex-wrap gap-1 rounded-md border border-stone-200 dark:border-white/10 p-1 bg-stone-50 dark:bg-black/30">
              {TF_OPTIONS.map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setInterval(tf.id)}
                  className={`flex-1 min-w-[36px] py-1 text-[11px] font-mono font-semibold rounded transition-colors ${
                    interval === tf.id
                      ? 'bg-stone-900 text-white dark:bg-amber-400 dark:text-stone-950'
                      : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
                  }`}
                >
                  {tf.label}
                </button>
              ))}
            </div>
          </div>

          {/* Live Balance & Leverage */}
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block text-stone-500 dark:text-stone-400 mb-1.5 font-medium">
                Account Balance ({accountCurrency})
              </label>
              <input
                type="number"
                min={10}
                max={100000000}
                value={accountBalance}
                onChange={(e) => setAccountBalance(Math.max(0, Number(e.target.value)))}
                className="w-full px-3 py-2.5 rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-[#090e0c] text-stone-900 dark:text-stone-100 font-mono text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-stone-500 dark:text-stone-400 mb-1.5 font-medium">
                Broker Leverage (1:X)
              </label>
              <select
                value={leverage}
                onChange={(e) => setLeverage(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-[#090e0c] text-stone-900 dark:text-stone-100 font-mono text-sm"
              >
                {[10, 20, 30, 50, 100, 200, 400, 500].map((lv) => (
                  <option key={lv} value={lv}>1:{lv}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Lot Size Control: Manual Override OR Auto from Risk % */}
          <div className="text-xs space-y-2.5 pt-2 border-t border-stone-200 dark:border-white/10">
            <div className="flex items-center justify-between gap-2">
              <span className="text-stone-600 dark:text-stone-300 font-semibold">Lot Size Mode</span>
              <div className="flex items-center rounded-md border border-stone-200 dark:border-white/10 p-0.5 bg-stone-50 dark:bg-black/30">
                <button
                  type="button"
                  onClick={() => setLotMode('manual')}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                    lotMode === 'manual'
                      ? 'bg-emerald-600 text-white'
                      : 'text-stone-500 dark:text-stone-400'
                  }`}
                >
                  Manual Lots
                </button>
                <button
                  type="button"
                  onClick={() => setLotMode('auto')}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                    lotMode === 'auto'
                      ? 'bg-stone-900 text-white dark:bg-amber-400 dark:text-stone-950'
                      : 'text-stone-500 dark:text-stone-400'
                  }`}
                >
                  Auto by Risk %
                </button>
              </div>
            </div>

            {lotMode === 'manual' ? (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {LOT_CHIPS.map((l) => (
                    <button
                      key={l}
                      type="button"
                      onClick={() => setManualLots(l)}
                      className={`flex-1 min-w-[44px] py-1.5 rounded text-xs font-mono tabular-nums transition-colors border ${
                        manualLots === l
                          ? 'border-amber-500 bg-amber-500 text-stone-950 font-semibold'
                          : 'border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-white/5 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/10'
                      }`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={0.01}
                  max={100}
                  step={0.01}
                  value={manualLots}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) setManualLots(Math.max(0.01, Math.min(100, n)));
                  }}
                  className="w-full px-3 py-2.5 rounded-md border border-emerald-500/40 bg-white dark:bg-[#090e0c] text-stone-900 dark:text-stone-100 font-mono text-sm tabular-nums"
                  aria-label="Manual lot size"
                />
                <p className="text-[11px] text-stone-500 dark:text-stone-400">
                  Your manual lot stays fixed while the model updates Stop Loss &amp; Take Profit automatically.
                </p>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-stone-500 dark:text-stone-400 font-medium">
                    Risk Per Trade (%)
                  </label>
                  <span className="font-mono tabular-nums text-stone-900 dark:text-stone-100 font-semibold">
                    {riskPercent.toFixed(2)}%
                  </span>
                </div>
                <div className="flex items-center gap-2 mb-2.5">
                  {[0.5, 1.0, 1.5, 2.0, 3.0].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRiskPercent(r)}
                      className={`flex-1 py-1.5 rounded text-xs font-mono tabular-nums transition-colors ${
                        riskPercent === r
                          ? 'bg-amber-500 text-stone-950 font-semibold'
                          : 'bg-stone-100 dark:bg-white/5 text-stone-700 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-white/10'
                      }`}
                    >
                      {r}%
                    </button>
                  ))}
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={5}
                  step={0.05}
                  value={riskPercent}
                  onChange={(e) => setRiskPercent(Number(e.target.value))}
                  className="w-full accent-amber-500"
                />
              </div>
            )}
          </div>

          {/* Automatic Model SL / TP Controls */}
          <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-white/10 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-stone-700 dark:text-stone-200">
                <input
                  type="checkbox"
                  checked={autoSlTp}
                  onChange={(e) => setAutoSlTp(e.target.checked)}
                  className="rounded accent-emerald-600"
                />
                <span>Auto SL/TP from Model</span>
              </label>
              {modelSignal && (
                <button
                  type="button"
                  onClick={handleApplyModelSlTp}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold hover:bg-emerald-500/20"
                >
                  <Target className="w-3 h-3" />
                  <span>Use Model SL/TP</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-stone-500 dark:text-stone-400 font-medium">
                    Stop Loss (pips)
                  </label>
                  <span className="font-mono text-[10px] text-rose-600 dark:text-rose-400 tabular-nums">
                    {formatPrice(priceLevels.slPrice, pair)}
                  </span>
                </div>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  step={0.5}
                  value={stopLossPips}
                  onChange={(e) => {
                    setAutoSlTp(false);
                    setStopLossPips(Math.max(1, Number(e.target.value)));
                  }}
                  className="w-full px-3 py-2.5 rounded-md border border-rose-500/35 bg-white dark:bg-[#090e0c] text-stone-900 dark:text-stone-100 font-mono text-sm tabular-nums"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-stone-500 dark:text-stone-400 font-medium">
                    Take Profit (pips)
                  </label>
                  <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {formatPrice(priceLevels.tpPrice, pair)}
                  </span>
                </div>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  step={0.5}
                  value={takeProfitPips}
                  onChange={(e) => {
                    setAutoSlTp(false);
                    setTakeProfitPips(Math.max(1, Number(e.target.value)));
                  }}
                  className="w-full px-3 py-2.5 rounded-md border border-emerald-500/35 bg-white dark:bg-[#090e0c] text-stone-900 dark:text-stone-100 font-mono text-sm tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* Save Preset */}
          <div className="pt-4 border-t border-stone-200 dark:border-white/10 space-y-2">
            <label className="block text-xs font-medium text-stone-500 dark:text-stone-400">
              Save Current Preset
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={60}
                placeholder="e.g. London Scalper 15m"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                className="flex-1 px-3 py-2 text-xs rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-[#090e0c] text-stone-900 dark:text-stone-100"
              />
              <button
                type="button"
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs text-stone-950 font-semibold bg-amber-500 hover:bg-amber-400 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Save className="w-3.5 h-3.5" /> Save
              </button>
            </div>
          </div>
        </div>

        {/* Right: Live Model Suggestion + Sizing Result + Saved Presets */}
        <div className="xl:col-span-7 space-y-6">
          {/* Live Model Prediction Banner */}
          <div className="rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-[#0f1614] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className={`px-2 py-0.5 rounded font-mono text-xs font-bold ${signalTone}`}>
                  {modelSignal ? `${modelSignal.action}` : 'WAIT'}
                </span>
                <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                  {pair} · {interval.toUpperCase()} Live Model SL/TP
                </h2>
              </div>
              {modelSignal && (
                <span className="text-xs font-mono tabular-nums text-stone-500 dark:text-stone-400">
                  {modelSignal.buyVotes}B / {modelSignal.sellVotes}S ({modelSignal.totalRules}M) · ATR {modelSignal.atrPips.toFixed(1)}p
                </span>
              )}
            </div>

            {modelError ? (
              <p className="text-xs text-rose-600 dark:text-rose-400">{modelError}</p>
            ) : modelSignal ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
                <div>
                  <div className="text-stone-500 dark:text-stone-400 font-sans text-[11px]">Entry Price</div>
                  <div className="mt-0.5 font-semibold text-stone-900 dark:text-stone-100">
                    {formatPrice(modelSignal.entryPrice, pair)}
                  </div>
                </div>
                <div>
                  <div className="text-stone-500 dark:text-stone-400 font-sans text-[11px]">Model Stop Loss</div>
                  <div className="mt-0.5 font-semibold text-rose-600 dark:text-rose-400">
                    {formatPrice(modelSignal.stopLoss, pair)} ({modelSignal.slPips.toFixed(1)}p)
                  </div>
                </div>
                <div>
                  <div className="text-stone-500 dark:text-stone-400 font-sans text-[11px]">Model Take Profit</div>
                  <div className="mt-0.5 font-semibold text-emerald-600 dark:text-emerald-400">
                    {formatPrice(modelSignal.takeProfit, pair)} ({modelSignal.tpPips.toFixed(1)}p)
                  </div>
                </div>
                <div>
                  <div className="text-stone-500 dark:text-stone-400 font-sans text-[11px]">Structure S / R</div>
                  <div className="mt-0.5 text-stone-700 dark:text-stone-300 text-[11px]">
                    {formatPrice(modelSignal.nearestSupport, pair)} / {formatPrice(modelSignal.nearestResistance, pair)}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Loading live candles and 18-model ATR levels for {pair} {interval.toUpperCase()}…
              </p>
            )}

            {volLiq && (
              <div
                className={`mt-2 pt-2.5 border-t border-stone-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px]`}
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
                    Vol {volLiq.volatility} · Liq {volLiq.liquidity}
                  </span>
                  <span className="text-stone-500 dark:text-stone-400 font-sans">
                    — {volLiq.headline}
                  </span>
                </div>
                <span className="font-mono text-[10px] text-stone-600 dark:text-stone-300 whitespace-nowrap">
                  {volLiq.playstyle} · Suggested: <strong>{volLiq.sizeHint}</strong>
                </span>
              </div>
            )}
          </div>

          {/* Primary Sizing Result */}
          <div className="rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-[#0f1614] p-6">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-6 border-b border-stone-200 dark:border-white/10">
              <div>
                <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
                  {lotMode === 'manual' ? 'Manual Lot Size' : 'Recommended Position Size'} · {pair} ({priceLevels.dir})
                </div>
                <div className="mt-2 flex items-baseline gap-3">
                  <span className="text-4xl font-mono font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                    {result.standardLots.toFixed(2)}
                  </span>
                  <span className="text-sm text-stone-500 dark:text-stone-400">
                    standard lots
                  </span>
                </div>
                <div className="mt-1.5 text-xs font-mono tabular-nums text-stone-500 dark:text-stone-400">
                  {result.units.toLocaleString()} units · {result.miniLots.toFixed(1)} mini · {Math.round(result.microLots)} micro
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyLots}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 bg-stone-100 dark:bg-white/10 hover:bg-stone-200 dark:hover:bg-white/15 rounded-md transition-colors whitespace-nowrap"
                >
                  {copiedLots ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedLots ? 'Copied' : 'Copy Lots'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onLogDraftToJournal({
                      pair,
                      lots: result.standardLots,
                      riskAmount: Number(result.riskAmountAccount.toFixed(2)),
                      stopLossPips,
                      takeProfitPips,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs text-stone-950 font-semibold bg-amber-500 hover:bg-amber-400 rounded-md transition-colors whitespace-nowrap"
                >
                  Log Trade <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-5 pt-6 text-xs">
              <div>
                <div className="text-stone-500 dark:text-stone-400">Amount at Risk ({result.effectiveRiskPct.toFixed(2)}%)</div>
                <div className="mt-1 text-lg font-mono font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                  -{formatMoney(result.riskAmountAccount, accountCurrency)}
                </div>
              </div>
              <div>
                <div className="text-stone-500 dark:text-stone-400">Target Reward</div>
                <div className="mt-1 text-lg font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                  +{formatMoney(result.rewardAmountAccount, accountCurrency)}
                </div>
              </div>
              <div>
                <div className="text-stone-500 dark:text-stone-400">Risk : Reward</div>
                <div className="mt-1 text-lg font-mono font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                  1 : {result.riskRewardRatio.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-stone-500 dark:text-stone-400">Pip Value / Std Lot</div>
                <div className="mt-1 text-base font-mono font-medium tabular-nums text-stone-900 dark:text-stone-100">
                  {formatMoney(result.pipValuePerStandardLot, accountCurrency)}
                </div>
              </div>
              <div>
                <div className="text-stone-500 dark:text-stone-400">Break-Even Win Rate</div>
                <div className="mt-1 text-base font-mono font-medium tabular-nums text-stone-900 dark:text-stone-100">
                  {result.breakevenWinRatePct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div className="text-stone-500 dark:text-stone-400">Estimated Margin (1:{leverage})</div>
                <div className="mt-1 text-base font-mono font-medium tabular-nums text-stone-900 dark:text-stone-100">
                  {formatMoney(result.estimatedMarginAccount, accountCurrency)}
                  <span className="text-stone-500 text-xs ml-1.5">
                    ({result.marginUtilizationPct.toFixed(1)}%)
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-stone-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400">
              <span>
                Live price <span className="font-mono tabular-nums">{formatPrice(result.liveRefPrice, pair)}</span> · Typical spread{' '}
                <span className="font-mono tabular-nums">{spec.typicalSpreadPips} pips</span>
              </span>
              <span>
                Est. spread cost:{' '}
                <span className="font-mono tabular-nums text-amber-600 dark:text-amber-400">
                  {formatMoney(result.spreadCostAtRecommendedLots, accountCurrency)}
                </span>
              </span>
            </div>
          </div>

          {/* Saved Presets List */}
          <div className="rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-[#0f1614] overflow-hidden">
            <div className="px-6 py-4 border-b border-stone-200 dark:border-white/10 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                Saved Presets
              </h2>
              <span className="text-xs text-stone-500 font-mono tabular-nums">
                {presets.length} saved
              </span>
            </div>

            {presets.length === 0 ? (
              <div className="px-6 py-8 text-center text-xs text-stone-500 dark:text-stone-400">
                No saved presets yet. Configure a setup on the left and click Save.
              </div>
            ) : (
              <div className="divide-y divide-stone-200 dark:divide-white/10">
                {presets.map((p) => (
                  <div
                    key={p.id}
                    className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => handleLoadPreset(p)}
                      className="text-left flex-1 min-w-0"
                    >
                      <div className="text-sm font-medium text-stone-900 dark:text-stone-100 truncate">
                        {p.name}
                      </div>
                      <div className="text-xs font-mono tabular-nums text-stone-500 dark:text-stone-400 mt-0.5">
                        {p.pair} · {formatMoney(p.accountBalance, p.accountCurrency)} · {p.riskPercent}% risk · {p.stopLossPips}/{p.takeProfitPips} pips
                      </div>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleLoadPreset(p)}
                        className="px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-400 hover:bg-amber-500/10 rounded transition-colors"
                      >
                        Load
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeletePreset(p.id)}
                        className="p-1.5 text-stone-400 hover:text-rose-500 transition-colors"
                        aria-label={`Delete preset ${p.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
