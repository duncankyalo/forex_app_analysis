import { useMemo, useState } from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import {
  Play,
  Pause,
  StepForward,
  Save,
  Trash2,
  Copy,
  Check,
  Download,
  AlertTriangle,
  Plus,
  BookPlus,
  RotateCcw,
} from 'lucide-react';
import type {
  AccountCurrency,
  BotStrategy,
  ForexPair,
  MarketRegimeFilter,
  PaperTrade,
  StrategyType,
  Timeframe,
} from '../types/trading';
import {
  ALL_PAIRS,
  exportStrategyCode,
  formatMoney,
  formatPrice,
  runStrategyBacktest,
} from '../lib/forexMath';

interface AlgoBotViewProps {
  baseCurrency: AccountCurrency;
  defaultBalance: number;
  strategies: BotStrategy[];
  selectedStrategyId: string;
  onSelectStrategy: (id: string) => void;
  onSaveStrategy: (strategy: BotStrategy) => Promise<void> | void;
  onCreateStrategy: (strategy: Omit<BotStrategy, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void> | void;
  onDeleteStrategy: (id: string) => Promise<void> | void;
  paperTrades: PaperTrade[];
  isBotRunning: boolean;
  onToggleBot: () => void;
  onStepPaperTrade: (strategy: BotStrategy) => void;
  onClearPaperTrades: () => void;
  onSendToJournal: (trade: PaperTrade) => void;
}

type BotTab = 'backtest' | 'demo' | 'export' | 'capital';

const STRATEGY_LABELS: Record<StrategyType, string> = {
  EMA_CROSS: 'EMA Crossover',
  RSI_REVERSION: 'RSI Mean Reversion',
  BREAKOUT_ATR: 'ATR Range Breakout',
  LONDON_OPEN: 'London Session Open',
};

export function AlgoBotView({
  baseCurrency,
  defaultBalance,
  strategies,
  selectedStrategyId,
  onSelectStrategy,
  onSaveStrategy,
  onCreateStrategy,
  onDeleteStrategy,
  paperTrades,
  isBotRunning,
  onToggleBot,
  onStepPaperTrade,
  onClearPaperTrades,
  onSendToJournal,
}: AlgoBotViewProps) {
  const [activeTab, setActiveTab] = useState<BotTab>('backtest');
  const [codeLang, setCodeLang] = useState<'mql5' | 'pinescript' | 'python'>('pinescript');
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');

  // Capital reality calculator state
  const [capitalInput, setCapitalInput] = useState(defaultBalance);
  const [annualReturnPct, setAnnualReturnPct] = useState(18);
  const [targetMonthlyIncome, setTargetMonthlyIncome] = useState(2000);

  const selectedStrategy =
    strategies.find((s) => s.id === selectedStrategyId) ?? strategies[0];

  const [draft, setDraft] = useState<BotStrategy>(() => selectedStrategy);

  // Sync draft when user picks a different strategy
  const currentDraft =
    draft && draft.id === selectedStrategy?.id ? draft : selectedStrategy;

  const updateField = <K extends keyof BotStrategy>(key: K, value: BotStrategy[K]) => {
    setDraft({ ...currentDraft, [key]: value });
  };

  const backtest = useMemo(
    () => runStrategyBacktest(currentDraft, defaultBalance, 120),
    [currentDraft, defaultBalance],
  );

  const generatedCode = useMemo(
    () => exportStrategyCode(currentDraft, codeLang),
    [currentDraft, codeLang],
  );

  const paperSummary = useMemo(() => {
    const net = paperTrades.reduce((s, t) => s + t.pnl, 0);
    const totalFees = paperTrades.reduce((s, t) => s + t.spreadCost + t.slippageCost, 0);
    const wins = paperTrades.filter((t) => t.outcome === 'WIN').length;
    const winRate = paperTrades.length > 0 ? (wins / paperTrades.length) * 100 : 0;
    return { net, totalFees, winRate };
  }, [paperTrades]);

  const handleSaveChanges = async () => {
    setSaving(true);
    try {
      await onSaveStrategy({
        ...currentDraft,
        lastBacktestReturnPct: backtest.realisticReturnPct,
        lastBacktestDrawdownPct: backtest.maxDrawdownPct,
        lastBacktestWinRate: backtest.winRate,
        lastBacktestProfitFactor: backtest.profitFactor,
      });
      setSavedNotice('Strategy saved');
      setTimeout(() => setSavedNotice(''), 2000);
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicateNew = async () => {
    await onCreateStrategy({
      name: `${currentDraft.name.slice(0, 62)} (Copy)`,
      pair: currentDraft.pair,
      timeframe: currentDraft.timeframe,
      strategyType: currentDraft.strategyType,
      fastPeriod: currentDraft.fastPeriod,
      slowPeriod: currentDraft.slowPeriod,
      rsiPeriod: currentDraft.rsiPeriod,
      stopLossPips: currentDraft.stopLossPips,
      takeProfitPips: currentDraft.takeProfitPips,
      riskPercent: currentDraft.riskPercent,
      spreadPips: currentDraft.spreadPips,
      slippagePips: currentDraft.slippagePips,
      maxDailyLossPercent: currentDraft.maxDailyLossPercent,
      marketRegimeFilter: currentDraft.marketRegimeFilter,
      status: 'DEMO_PAUSED',
      lastBacktestReturnPct: backtest.realisticReturnPct,
      lastBacktestDrawdownPct: backtest.maxDrawdownPct,
      lastBacktestWinRate: backtest.winRate,
      lastBacktestProfitFactor: backtest.profitFactor,
    });
  };

  const handleCopyCode = async () => {
    await navigator.clipboard.writeText(generatedCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadCode = () => {
    const ext = codeLang === 'mql5' ? 'mq5' : codeLang === 'pinescript' ? 'pine' : 'py';
    const blob = new Blob([generatedCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentDraft.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Capital reality math
  const projectedYearlyProfit = capitalInput * (annualReturnPct / 100);
  const projectedMonthlyProfit = projectedYearlyProfit / 12;
  const requiredCapitalForIncome =
    annualReturnPct > 0 ? (targetMonthlyIncome * 12) / (annualReturnPct / 100) : 0;
  const compoundRows = [1, 2, 3, 5].map((yrs) => ({
    years: yrs,
    balance: capitalInput * Math.pow(1 + annualReturnPct / 100, yrs),
  }));

  if (!currentDraft) return null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Algorithmic Forex Bot
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Test rule-based strategies against realistic spread and slippage, run paper trades, and export live code.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            onClick={handleDuplicateNew}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" /> New Strategy
          </button>
          <button
            onClick={handleSaveChanges}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-stone-950 font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            {savedNotice || (saving ? 'Saving...' : 'Save Rules')}
          </button>
        </div>
      </div>

      {/* Strategy switcher strip + Tab bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          {strategies.map((s) => {
            const active = s.id === currentDraft.id;
            return (
              <button
                key={s.id}
                onClick={() => {
                  onSelectStrategy(s.id);
                  setDraft(s);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {s.name}
              </button>
            );
          })}
          {strategies.length > 1 && (
            <button
              onClick={() => onDeleteStrategy(currentDraft.id)}
              className="p-1.5 text-slate-400 hover:text-rose-500 transition-colors"
              title="Delete selected strategy"
              aria-label="Delete selected strategy"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-md self-start md:self-auto">
          {(
            [
              { id: 'backtest', label: 'Backtest & Rules' },
              { id: 'demo', label: 'Demo Runner' },
              { id: 'export', label: 'Export Code' },
              { id: 'capital', label: 'Capital Reality' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                activeTab === tab.id
                  ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: Backtest & Rules */}
      {activeTab === 'backtest' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Strategy Rule Form */}
          <div className="xl:col-span-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Strategy Parameters
            </h2>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">
                  Strategy Name
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={currentDraft.name}
                  onChange={(e) => updateField('name', e.target.value)}
                  className="w-full px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Pair</label>
                  <select
                    value={currentDraft.pair}
                    onChange={(e) => updateField('pair', e.target.value as ForexPair)}
                    className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 font-mono"
                  >
                    {ALL_PAIRS.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Timeframe</label>
                  <select
                    value={currentDraft.timeframe}
                    onChange={(e) => updateField('timeframe', e.target.value as Timeframe)}
                    className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 font-mono"
                  >
                    {(['M15', 'H1', 'H4', 'D1'] as Timeframe[]).map((tf) => (
                      <option key={tf} value={tf}>{tf}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">Entry Logic</label>
                <select
                  value={currentDraft.strategyType}
                  onChange={(e) => updateField('strategyType', e.target.value as StrategyType)}
                  className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                >
                  {(Object.keys(STRATEGY_LABELS) as StrategyType[]).map((st) => (
                    <option key={st} value={st}>{STRATEGY_LABELS[st]}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Fast EMA</label>
                  <input
                    type="number"
                    min={2}
                    max={100}
                    value={currentDraft.fastPeriod}
                    onChange={(e) => updateField('fastPeriod', Math.max(2, Number(e.target.value)))}
                    className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Slow EMA</label>
                  <input
                    type="number"
                    min={5}
                    max={300}
                    value={currentDraft.slowPeriod}
                    onChange={(e) => updateField('slowPeriod', Math.max(5, Number(e.target.value)))}
                    className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">RSI Len</label>
                  <input
                    type="number"
                    min={2}
                    max={50}
                    value={currentDraft.rsiPeriod}
                    onChange={(e) => updateField('rsiPeriod', Math.max(2, Number(e.target.value)))}
                    className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Stop Loss (pips)</label>
                  <input
                    type="number"
                    min={2}
                    max={2000}
                    value={currentDraft.stopLossPips}
                    onChange={(e) => updateField('stopLossPips', Math.max(2, Number(e.target.value)))}
                    className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Take Profit (pips)</label>
                  <input
                    type="number"
                    min={2}
                    max={5000}
                    value={currentDraft.takeProfitPips}
                    onChange={(e) => updateField('takeProfitPips', Math.max(2, Number(e.target.value)))}
                    className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Risk / Trade (%)</label>
                  <input
                    type="number"
                    step={0.1}
                    min={0.1}
                    max={10}
                    value={currentDraft.riskPercent}
                    onChange={(e) => updateField('riskPercent', Math.min(20, Math.max(0.05, Number(e.target.value))))}
                    className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Daily Kill Switch (%)</label>
                  <input
                    type="number"
                    step={0.5}
                    min={0.5}
                    max={25}
                    value={currentDraft.maxDailyLossPercent}
                    onChange={(e) => updateField('maxDailyLossPercent', Math.max(0.5, Number(e.target.value)))}
                    className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Spread (pips)</label>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    max={25}
                    value={currentDraft.spreadPips}
                    onChange={(e) => updateField('spreadPips', Math.max(0, Number(e.target.value)))}
                    className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 mb-1">Slippage (pips)</label>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    max={25}
                    value={currentDraft.slippagePips}
                    onChange={(e) => updateField('slippagePips', Math.max(0, Number(e.target.value)))}
                    className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">
                  Market Regime Filter
                </label>
                <select
                  value={currentDraft.marketRegimeFilter}
                  onChange={(e) => updateField('marketRegimeFilter', e.target.value as MarketRegimeFilter)}
                  className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                >
                  <option value="ALL">All market conditions</option>
                  <option value="TRENDING">Trending &amp; volatile only</option>
                  <option value="RANGING">Ranging / sideways only</option>
                </select>
              </div>
            </div>
          </div>

          {/* Backtest Results */}
          <div className="xl:col-span-8 space-y-6">
            {/* Key metrics strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111827] divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
              <div className="p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">Realistic Return</div>
                <div
                  className={`mt-1 text-xl font-mono font-semibold tabular-nums ${
                    backtest.realisticReturnPct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {backtest.realisticReturnPct >= 0 ? '+' : ''}
                  {backtest.realisticReturnPct.toFixed(1)}%
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                  Ideal: {backtest.idealReturnPct >= 0 ? '+' : ''}{backtest.idealReturnPct.toFixed(1)}%
                </div>
              </div>
              <div className="p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">Max Drawdown</div>
                <div className="mt-1 text-xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  -{backtest.maxDrawdownPct.toFixed(1)}%
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {backtest.killSwitchTriggers} kill-switch hits
                </div>
              </div>
              <div className="p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">Profit Factor</div>
                <div className="mt-1 text-xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {backtest.profitFactor.toFixed(2)}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                  {backtest.winRate.toFixed(1)}% win · {backtest.totalTrades} trades
                </div>
              </div>
              <div className="p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">Friction Eroded</div>
                <div className="mt-1 text-xl font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                  -{formatMoney(backtest.totalFrictionCost, baseCurrency)}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                  {(currentDraft.spreadPips + currentDraft.slippagePips).toFixed(1)} pips / trade
                </div>
              </div>
            </div>

            {/* Equity curve: Ideal vs Realistic */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Overfitting Check: Zero-Cost Backtest vs Realistic Spread &amp; Slippage
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Simulated across 120 multi-regime market windows ({currentDraft.pair} · {currentDraft.timeframe})
                  </p>
                </div>
              </div>

              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={backtest.points} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#94A3B8', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      interval={Math.max(1, Math.floor(backtest.points.length / 8))}
                    />
                    <YAxis
                      tick={{ fill: '#94A3B8', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={70}
                      tickFormatter={(v) => `$${Math.round(v).toLocaleString()}`}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0F172A',
                        borderColor: '#1E293B',
                        borderRadius: '6px',
                        fontSize: '12px',
                        color: '#F1F5F9',
                      }}
                      formatter={(val: unknown, name: unknown) => [
                        formatMoney(Number(val), baseCurrency),
                        name === 'idealEquity' ? 'Zero-Cost Ideal' : 'Realistic (Spread + Slippage)',
                      ]}
                    />
                    <Legend
                      formatter={(value) =>
                        value === 'idealEquity' ? 'Zero-Cost Ideal' : 'Realistic Execution'
                      }
                      wrapperStyle={{ fontSize: '12px' }}
                    />
                    <Line
                      type="monotone"
                      dataKey="idealEquity"
                      stroke="#94A3B8"
                      strokeWidth={1.75}
                      strokeDasharray="4 4"
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="realisticEquity"
                      stroke="#10B981"
                      strokeWidth={2.25}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Overfitting diagnostic */}
            {backtest.overfittingReasons.length > 0 && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-5">
                <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 text-sm font-semibold mb-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    Overfitting &amp; Live Friction Risk: {backtest.overfittingRisk}
                  </span>
                </div>
                <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc pl-5">
                  {backtest.overfittingReasons.map((reason, idx) => (
                    <li key={idx}>{reason}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Market Regime Breakdown */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Performance by Market Regime
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-5 py-2.5 font-medium">Regime</th>
                      <th className="px-4 py-2.5 font-medium text-right">Trades</th>
                      <th className="px-4 py-2.5 font-medium text-right">Win Rate</th>
                      <th className="px-5 py-2.5 font-medium text-right">Net P&amp;L</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {backtest.regimeBreakdown.map((r) => (
                      <tr key={r.regime}>
                        <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">
                          {r.regime === 'TRENDING'
                            ? 'Trending'
                            : r.regime === 'RANGING'
                            ? 'Ranging / Sideways'
                            : 'Volatile / News'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {r.trades}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {r.winRate.toFixed(1)}%
                        </td>
                        <td
                          className={`px-5 py-3 text-right font-mono font-medium tabular-nums ${
                            r.netPnl > 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : r.netPnl < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-500'
                          }`}
                        >
                          {formatMoney(r.netPnl, baseCurrency, true)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Live Demo Paper-Trading Runner */}
      {activeTab === 'demo' && (
        <div className="space-y-6">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Paper Trading Simulator — {currentDraft.name}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Executes simulated demo fills using your SL/TP, risk %, spread ({currentDraft.spreadPips}p), and slippage ({currentDraft.slippagePips}p). No real money is ever risked.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                onClick={onToggleBot}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white rounded-md transition-colors whitespace-nowrap ${
                  isBotRunning ? 'bg-amber-600 hover:bg-amber-700' : 'bg-amber-500 hover:bg-amber-400'
                }`}
              >
                {isBotRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {isBotRunning ? 'Pause Auto Loop' : 'Run Auto Demo'}
              </button>
              <button
                onClick={() => onStepPaperTrade(currentDraft)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap"
              >
                <StepForward className="w-3.5 h-3.5" /> Step 1 Trade
              </button>
              <button
                onClick={onClearPaperTrades}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-md transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset Ledger
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111827] divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
            <div className="p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Demo Net P&amp;L</div>
              <div
                className={`mt-1 text-2xl font-mono font-semibold tabular-nums ${
                  paperSummary.net >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatMoney(paperSummary.net, baseCurrency, true)}
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Demo Win Rate</div>
              <div className="mt-1 text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {paperSummary.winRate.toFixed(1)}%
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Spread &amp; Slippage Paid</div>
              <div className="mt-1 text-2xl font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                -{formatMoney(paperSummary.totalFees, baseCurrency)}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-5 py-3 font-medium">Time</th>
                    <th className="px-3 py-3 font-medium">Pair / Side</th>
                    <th className="px-3 py-3 font-medium text-right">Lots</th>
                    <th className="px-3 py-3 font-medium text-right">Entry</th>
                    <th className="px-3 py-3 font-medium text-right">Exit</th>
                    <th className="px-3 py-3 font-medium text-right">Friction</th>
                    <th className="px-3 py-3 font-medium">Regime</th>
                    <th className="px-3 py-3 font-medium text-right">P&amp;L</th>
                    <th className="px-5 py-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {paperTrades.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-5 py-10 text-center text-slate-500 dark:text-slate-400">
                        No simulated trades yet. Click &ldquo;Step 1 Trade&rdquo; or &ldquo;Run Auto Demo&rdquo; to populate the ledger.
                      </td>
                    </tr>
                  ) : (
                    paperTrades.map((t) => (
                      <tr
                        key={t.id}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="px-5 py-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {t.executedAt}
                        </td>
                        <td className="px-3 py-3 font-mono whitespace-nowrap">
                          <span className="text-slate-900 dark:text-slate-100">{t.pair}</span>
                          <span className="mx-1.5 text-slate-400">·</span>
                          <span
                            className={
                              t.direction === 'BUY'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }
                          >
                            {t.direction}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {t.lots.toFixed(2)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {formatPrice(t.entryPrice, t.pair)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {formatPrice(t.exitPrice, t.pair)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400">
                          -{formatMoney(t.spreadCost + t.slippageCost, baseCurrency)}
                        </td>
                        <td className="px-3 py-3 text-slate-500 dark:text-slate-400">
                          {t.regime.charAt(0) + t.regime.slice(1).toLowerCase()}
                        </td>
                        <td
                          className={`px-3 py-3 text-right font-mono font-medium tabular-nums ${
                            t.pnl >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {formatMoney(t.pnl, baseCurrency, true)}
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          <button
                            onClick={() => onSendToJournal(t)}
                            className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 hover:underline font-medium"
                          >
                            <BookPlus className="w-3.5 h-3.5" /> Log
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Export Code (MQL5, Pine Script, Python) */}
      {activeTab === 'export' && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-md">
              {(
                [
                  { id: 'pinescript', label: 'TradingView Pine v5' },
                  { id: 'mql5', label: 'MetaTrader 5 (MQL5)' },
                  { id: 'python', label: 'Python Runner' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  onClick={() => setCodeLang(item.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    codeLang === item.id
                      ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleCopyCode}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                onClick={handleDownloadCode}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-950 font-semibold bg-amber-500 hover:bg-amber-400 rounded-md transition-colors"
              >
                <Download className="w-3.5 h-3.5" /> Download
              </button>
            </div>
          </div>
          <pre className="p-5 text-xs font-mono leading-relaxed overflow-x-auto bg-slate-50 dark:bg-[#0B0F17] text-slate-800 dark:text-slate-200">
            <code>{generatedCode}</code>
          </pre>
        </div>
      )}

      {/* TAB 4: Capital Requirement Reality Calculator */}
      {activeTab === 'capital' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Capital Requirement Reality Check
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Even a disciplined, well-tested forex bot typically targets 10%–25% per year safely. Model realistic expectations before committing capital.
              </p>
            </div>

            <div className="space-y-4 text-xs">
              <div>
                <div className="flex justify-between mb-1.5">
                  <label className="text-slate-600 dark:text-slate-400">Starting Capital ({baseCurrency})</label>
                  <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                    {formatMoney(capitalInput, baseCurrency)}
                  </span>
                </div>
                <input
                  type="number"
                  min={100}
                  max={10000000}
                  value={capitalInput}
                  onChange={(e) => setCapitalInput(Math.max(100, Number(e.target.value)))}
                  className="w-full px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono tabular-nums"
                />
              </div>

              <div>
                <div className="flex justify-between mb-1.5">
                  <label className="text-slate-600 dark:text-slate-400">Conservative Annual Return</label>
                  <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                    {annualReturnPct}% / yr
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={45}
                  step={1}
                  value={annualReturnPct}
                  onChange={(e) => setAnnualReturnPct(Number(e.target.value))}
                  className="w-full accent-amber-500"
                />
                {annualReturnPct > 25 && (
                  <p className="mt-1.5 text-[11px] text-amber-600 dark:text-amber-400">
                    Above 25%/year requires significantly higher drawdown tolerance and strict forward testing.
                  </p>
                )}
              </div>

              <div>
                <div className="flex justify-between mb-1.5">
                  <label className="text-slate-600 dark:text-slate-400">Target Monthly Income ({baseCurrency})</label>
                  <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                    {formatMoney(targetMonthlyIncome, baseCurrency)}
                  </span>
                </div>
                <input
                  type="number"
                  min={100}
                  max={500000}
                  value={targetMonthlyIncome}
                  onChange={(e) => setTargetMonthlyIncome(Math.max(100, Number(e.target.value)))}
                  className="w-full px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono tabular-nums"
                />
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-5">
            <div className="grid grid-cols-2 gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Avg Monthly Profit</div>
                <div className="mt-1 text-2xl font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {formatMoney(projectedMonthlyProfit, baseCurrency)}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                  {formatMoney(projectedYearlyProfit, baseCurrency)} / year
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Capital Needed for Target</div>
                <div className="mt-1 text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatMoney(requiredCapitalForIncome, baseCurrency)}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  At {annualReturnPct}% annual return
                </div>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-3">
                Compounded Growth Projection (No Withdrawals)
              </h3>
              <table className="w-full text-left text-xs">
                <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2 font-medium">Horizon</th>
                    <th className="py-2 font-medium text-right">Projected Balance</th>
                    <th className="py-2 font-medium text-right">Total Gain</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {compoundRows.map((row) => (
                    <tr key={row.years}>
                      <td className="py-2.5 text-slate-700 dark:text-slate-300">
                        Year {row.years}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                        {formatMoney(row.balance, baseCurrency)}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                        +{formatMoney(row.balance - capitalInput, baseCurrency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
