import { useMemo, useState } from 'react';
import { Save, Trash2, Copy, Check, ArrowUpRight } from 'lucide-react';
import type {
  AccountCurrency,
  ForexPair,
  PositionPreset,
} from '../types/trading';
import {
  ALL_PAIRS,
  CURRENCY_LIST,
  PAIR_SPECS,
  calculatePositionSize,
  formatMoney,
} from '../lib/forexMath';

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

export function CalculatorView({
  defaultBalance,
  baseCurrency,
  presets,
  onSavePreset,
  onDeletePreset,
  onLogDraftToJournal,
}: CalculatorViewProps) {
  const [pair, setPair] = useState<ForexPair>('EUR/USD');
  const [accountCurrency, setAccountCurrency] = useState<AccountCurrency>(baseCurrency);
  const [accountBalance, setAccountBalance] = useState<number>(defaultBalance);
  const [riskPercent, setRiskPercent] = useState<number>(1.0);
  const [stopLossPips, setStopLossPips] = useState<number>(18);
  const [takeProfitPips, setTakeProfitPips] = useState<number>(42);
  const [leverage, setLeverage] = useState<number>(400);
  const [presetName, setPresetName] = useState('');
  const [copiedLots, setCopiedLots] = useState(false);

  const result = useMemo(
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

  const handleLoadPreset = (p: PositionPreset) => {
    setPair(p.pair);
    setAccountCurrency(p.accountCurrency);
    setAccountBalance(p.accountBalance);
    setRiskPercent(p.riskPercent);
    setStopLossPips(p.stopLossPips);
    setTakeProfitPips(p.takeProfitPips);
  };

  const handleSave = async () => {
    const cleanName = presetName.trim() || `${pair} ${riskPercent}% (${stopLossPips}p SL)`;
    await onSavePreset({
      name: cleanName.slice(0, 60),
      pair,
      accountCurrency,
      accountBalance: Math.max(10, accountBalance),
      riskPercent: Math.min(20, Math.max(0.05, riskPercent)),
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Position Size &amp; Risk Calculator
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Instant lot sizing with cross-currency pip conversion, margin check, break-even win rate, and saved presets.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Input controls */}
        <div className="xl:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-5">
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1.5 font-medium">
                Currency Pair
              </label>
              <select
                value={pair}
                onChange={(e) => setPair(e.target.value as ForexPair)}
                className="w-full px-3 py-2.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 font-mono text-sm"
              >
                {ALL_PAIRS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1.5 font-medium">
                Account Currency
              </label>
              <select
                value={accountCurrency}
                onChange={(e) => setAccountCurrency(e.target.value as AccountCurrency)}
                className="w-full px-3 py-2.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 font-mono text-sm"
              >
                {CURRENCY_LIST.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1.5 font-medium">
                Account Balance ({accountCurrency})
              </label>
              <input
                type="number"
                min={10}
                max={100000000}
                value={accountBalance}
                onChange={(e) => setAccountBalance(Math.max(0, Number(e.target.value)))}
                className="w-full px-3 py-2.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 font-mono text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1.5 font-medium">
                Broker Leverage (1:X)
              </label>
              <select
                value={leverage}
                onChange={(e) => setLeverage(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 font-mono text-sm"
              >
                {[10, 20, 30, 50, 100, 200, 500].map((lv) => (
                  <option key={lv} value={lv}>1:{lv}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Quick risk preset buttons */}
          <div className="text-xs">
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-slate-500 dark:text-slate-400 font-medium">
                Risk Per Trade (%)
              </label>
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 font-semibold">
                {riskPercent.toFixed(2)}%
              </span>
            </div>
            <div className="flex items-center gap-2 mb-2.5">
              {[0.5, 1.0, 1.5, 2.0, 3.0].map((r) => (
                <button
                  key={r}
                  onClick={() => setRiskPercent(r)}
                  className={`flex-1 py-1.5 rounded text-xs font-mono tabular-nums transition-colors ${
                    riskPercent === r
                      ? 'bg-amber-500 text-stone-950 font-semibold'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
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

          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1.5 font-medium">
                Stop Loss (pips)
              </label>
              <input
                type="number"
                min={1}
                max={5000}
                step={0.5}
                value={stopLossPips}
                onChange={(e) => setStopLossPips(Math.max(1, Number(e.target.value)))}
                className="w-full px-3 py-2.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 font-mono text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-slate-500 dark:text-slate-400 mb-1.5 font-medium">
                Take Profit (pips)
              </label>
              <input
                type="number"
                min={1}
                max={10000}
                step={0.5}
                value={takeProfitPips}
                onChange={(e) => setTakeProfitPips(Math.max(1, Number(e.target.value)))}
                className="w-full px-3 py-2.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 font-mono text-sm tabular-nums"
              />
            </div>
          </div>

          {/* Save Preset */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400">
              Save Current Preset
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={60}
                placeholder="e.g. London Scalper 1%"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                className="flex-1 px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
              />
              <button
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-stone-950 font-semibold bg-amber-500 hover:bg-amber-400 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Save className="w-3.5 h-3.5" /> Save
              </button>
            </div>
          </div>
        </div>

        {/* Right: Output Card & Saved Presets */}
        <div className="xl:col-span-7 space-y-6">
          {/* Primary Sizing Result */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
              <div>
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Recommended Position Size · {pair}
                </div>
                <div className="mt-2 flex items-baseline gap-3">
                  <span className="text-4xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {result.standardLots.toFixed(2)}
                  </span>
                  <span className="text-sm text-slate-500 dark:text-slate-400">
                    standard lots
                  </span>
                </div>
                <div className="mt-1.5 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {result.units.toLocaleString()} units · {result.miniLots.toFixed(1)} mini · {Math.round(result.microLots)} micro
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={handleCopyLots}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap"
                >
                  {copiedLots ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedLots ? 'Copied' : 'Copy Lots'}
                </button>
                <button
                  onClick={() =>
                    onLogDraftToJournal({
                      pair,
                      lots: result.standardLots,
                      riskAmount: Number(result.riskAmountAccount.toFixed(2)),
                      stopLossPips,
                      takeProfitPips,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-950 font-semibold bg-amber-500 hover:bg-amber-400 rounded-md transition-colors whitespace-nowrap"
                >
                  Log Trade <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-5 pt-6 text-xs">
              <div>
                <div className="text-slate-500 dark:text-slate-400">Amount at Risk</div>
                <div className="mt-1 text-lg font-mono font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                  -{formatMoney(result.riskAmountAccount, accountCurrency)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Target Reward</div>
                <div className="mt-1 text-lg font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                  +{formatMoney(result.rewardAmountAccount, accountCurrency)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Risk : Reward</div>
                <div className="mt-1 text-lg font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  1 : {result.riskRewardRatio.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Pip Value / Std Lot</div>
                <div className="mt-1 text-base font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {formatMoney(result.pipValuePerStandardLot, accountCurrency)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Break-Even Win Rate</div>
                <div className="mt-1 text-base font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {result.breakevenWinRatePct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Estimated Margin (1:{leverage})</div>
                <div className="mt-1 text-base font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {formatMoney(result.estimatedMarginAccount, accountCurrency)}
                  <span className="text-slate-500 text-xs ml-1.5">
                    ({result.marginUtilizationPct.toFixed(1)}%)
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>
                Ref price <span className="font-mono tabular-nums">{spec.referencePrice.toFixed(spec.decimals)}</span> · Typical spread{' '}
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
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Saved Presets
              </h2>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {presets.length} saved
              </span>
            </div>

            {presets.length === 0 ? (
              <div className="px-6 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No saved presets yet. Configure a setup on the left and click Save.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {presets.map((p) => (
                  <div
                    key={p.id}
                    className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <button
                      onClick={() => handleLoadPreset(p)}
                      className="text-left flex-1 min-w-0"
                    >
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {p.name}
                      </div>
                      <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                        {p.pair} · {formatMoney(p.accountBalance, p.accountCurrency)} · {p.riskPercent}% risk · {p.stopLossPips}/{p.takeProfitPips} pips
                      </div>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => handleLoadPreset(p)}
                        className="px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-400 hover:bg-amber-500/10 rounded transition-colors"
                      >
                        Load
                      </button>
                      <button
                        onClick={() => onDeletePreset(p.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-500 transition-colors"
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
