import { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  Plus,
  Download,
  Search,
  Trash2,
  X,
  ExternalLink,
} from 'lucide-react';
import type {
  AccountCurrency,
  Direction,
  ForexPair,
  JournalEntry,
  MarketSession,
  TradeOutcome,
} from '../types/trading';
import {
  ALL_PAIRS,
  PAIR_SPECS,
  USD_EXCHANGE_RATES,
  formatMoney,
  formatPrice,
} from '../lib/forexMath';

interface JournalViewProps {
  baseCurrency: AccountCurrency;
  entries: JournalEntry[];
  prefillDraft?: {
    pair: ForexPair;
    lots: number;
    riskAmount: number;
    stopLossPips: number;
    takeProfitPips: number;
  } | null;
  onClearPrefill: () => void;
  onCreateEntry: (entry: Omit<JournalEntry, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void> | void;
  onDeleteEntry: (id: string) => Promise<void> | void;
}

const SESSION_OPTIONS: MarketSession[] = ['SYDNEY', 'TOKYO', 'LONDON', 'NEW_YORK', 'OVERLAP'];

export function JournalView({
  baseCurrency,
  entries,
  prefillDraft,
  onClearPrefill,
  onCreateEntry,
  onDeleteEntry,
}: JournalViewProps) {
  const [search, setSearch] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<'ALL' | TradeOutcome>('ALL');
  const [sessionFilter, setSessionFilter] = useState<'ALL' | MarketSession>('ALL');
  const [modalOpen, setModalOpen] = useState(Boolean(prefillDraft));
  const [formError, setFormError] = useState('');

  // Form state
  const initPair: ForexPair = prefillDraft?.pair ?? 'EUR/USD';
  const initSpec = PAIR_SPECS[initPair];
  const [pair, setPair] = useState<ForexPair>(initPair);
  const [direction, setDirection] = useState<Direction>('BUY');
  const [entryPrice, setEntryPrice] = useState<string>(String(initSpec.referencePrice));
  const [exitPrice, setExitPrice] = useState<string>(
    String((initSpec.referencePrice + (prefillDraft?.takeProfitPips ?? 28) * initSpec.pipSize).toFixed(initSpec.decimals)),
  );
  const [stopLossPrice, setStopLossPrice] = useState<string>(
    String((initSpec.referencePrice - (prefillDraft?.stopLossPips ?? 15) * initSpec.pipSize).toFixed(initSpec.decimals)),
  );
  const [takeProfitPrice, setTakeProfitPrice] = useState<string>(
    String((initSpec.referencePrice + (prefillDraft?.takeProfitPips ?? 35) * initSpec.pipSize).toFixed(initSpec.decimals)),
  );
  const [lots, setLots] = useState<string>(String(prefillDraft?.lots ?? 0.5));
  const [setupTag, setSetupTag] = useState('London Breakout');
  const [session, setSession] = useState<MarketSession>('LONDON');
  const [notes, setNotes] = useState('');
  const [chartUrl, setChartUrl] = useState('');
  const [tradeDate, setTradeDate] = useState(() => new Date().toISOString().slice(0, 10));

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (outcomeFilter !== 'ALL' && e.outcome !== outcomeFilter) return false;
      if (sessionFilter !== 'ALL' && e.session !== sessionFilter) return false;
      if (q) {
        return (
          e.pair.toLowerCase().includes(q) ||
          e.setupTag.toLowerCase().includes(q) ||
          e.notes.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [entries, search, outcomeFilter, sessionFilter]);

  const analytics = useMemo(() => {
    const closed = entries.filter((e) => e.outcome !== 'OPEN');
    const wins = closed.filter((e) => e.outcome === 'WIN');
    const losses = closed.filter((e) => e.outcome === 'LOSS');
    const netPnl = closed.reduce((s, e) => s + e.pnl, 0);
    const grossProfit = wins.reduce((s, e) => s + e.pnl, 0);
    const grossLoss = Math.abs(losses.reduce((s, e) => s + e.pnl, 0));
    const winRate = closed.length > 0 ? (wins.length / closed.length) * 100 : 0;
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 9.99 : 0;
    const avgR = closed.length > 0 ? closed.reduce((s, e) => s + e.rMultiple, 0) / closed.length : 0;

    const bySession = SESSION_OPTIONS.map((ses) => {
      const rows = closed.filter((e) => e.session === ses);
      const sesWins = rows.filter((e) => e.outcome === 'WIN').length;
      const sesPnl = rows.reduce((s, e) => s + e.pnl, 0);
      return {
        session: ses === 'NEW_YORK' ? 'NY' : ses.charAt(0) + ses.slice(1).toLowerCase(),
        pnl: Number(sesPnl.toFixed(2)),
        winRate: rows.length > 0 ? Number(((sesWins / rows.length) * 100).toFixed(1)) : 0,
        count: rows.length,
      };
    });

    return { netPnl, winRate, profitFactor, avgR, totalClosed: closed.length, bySession };
  }, [entries]);

  const handleOpenNew = () => {
    setFormError('');
    setModalOpen(true);
  };

  const handleCloseModal = () => {
    setModalOpen(false);
    onClearPrefill();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const trimmedUrl = chartUrl.trim();
    if (trimmedUrl !== '' && !/^https:\/\/[^\s]+$/.test(trimmedUrl)) {
      setFormError('Chart screenshot URL must start with https:// or be left blank.');
      return;
    }

    const entryNum = Number(entryPrice);
    const exitNum = Number(exitPrice);
    const slNum = Number(stopLossPrice);
    const tpNum = Number(takeProfitPrice);
    const lotsNum = Number(lots);

    if (entryNum <= 0 || slNum <= 0 || lotsNum < 0.01) {
      setFormError('Please enter valid positive entry price, stop loss, and lot size.');
      return;
    }

    const spec = PAIR_SPECS[pair];
    const pipValUsd =
      spec.pipSize *
      spec.contractSize *
      (spec.quote === 'USD' ? 1 : 1 / (USD_EXCHANGE_RATES[spec.quote as AccountCurrency] ?? 1));
    const acctMult = USD_EXCHANGE_RATES[baseCurrency] ?? 1;
    const slPips = Math.abs(entryNum - slNum) / spec.pipSize;
    const riskAmount = Math.max(0, slPips * pipValUsd * lotsNum * acctMult);

    let pnl = 0;
    let rMultiple = 0;
    let outcome: TradeOutcome = 'OPEN';

    if (exitNum > 0) {
      const signedPriceMove = direction === 'BUY' ? exitNum - entryNum : entryNum - exitNum;
      const signedPips = signedPriceMove / spec.pipSize;
      pnl = signedPips * pipValUsd * lotsNum * acctMult;
      rMultiple = riskAmount > 0 ? pnl / riskAmount : 0;
      outcome = Math.abs(pnl) < 0.5 ? 'BREAKEVEN' : pnl > 0 ? 'WIN' : 'LOSS';
    }

    await onCreateEntry({
      pair,
      direction,
      entryPrice: entryNum,
      exitPrice: exitNum,
      stopLossPrice: slNum,
      takeProfitPrice: tpNum,
      lots: lotsNum,
      riskAmount: Number(riskAmount.toFixed(2)),
      pnl: Number(pnl.toFixed(2)),
      rMultiple: Number(rMultiple.toFixed(2)),
      setupTag: (setupTag.trim() || 'Discretionary').slice(0, 40),
      session,
      notes: notes.trim().slice(0, 1000),
      chartUrl: trimmedUrl.slice(0, 500),
      outcome,
      tradeDate,
    });

    setNotes('');
    setChartUrl('');
    handleCloseModal();
  };

  const handleExportCsv = () => {
    const header = [
      'Date',
      'Pair',
      'Direction',
      'Lots',
      'Entry',
      'Exit',
      'StopLoss',
      'TakeProfit',
      'Risk',
      'PnL',
      'RMultiple',
      'Outcome',
      'Session',
      'Setup',
      'Notes',
    ].join(',');
    const rows = entries.map((e) =>
      [
        e.tradeDate,
        e.pair,
        e.direction,
        e.lots,
        e.entryPrice,
        e.exitPrice,
        e.stopLossPrice,
        e.takeProfitPrice,
        e.riskAmount,
        e.pnl,
        e.rMultiple,
        e.outcome,
        e.session,
        `"${e.setupTag.replace(/"/g, '""')}"`,
        `"${e.notes.replace(/"/g, '""')}"`,
      ].join(','),
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `duncans_ledger_journal_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Trading Journal &amp; Analytics
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Log executions, attach chart links, and automatically measure win rate, expectancy, and session edge.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            onClick={handleOpenNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-stone-950 font-semibold bg-amber-500 hover:bg-amber-400 rounded-md transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" /> Log Trade
          </button>
        </div>
      </div>

      {/* KPI summary + Session P&L bar chart */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <div className="xl:col-span-5 grid grid-cols-2 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111827] divide-x divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
          <div className="p-5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Realized Net P&amp;L</div>
            <div
              className={`mt-2 text-2xl font-mono font-semibold tabular-nums ${
                analytics.netPnl >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {formatMoney(analytics.netPnl, baseCurrency, true)}
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Win Rate</div>
            <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {analytics.winRate.toFixed(1)}%
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Profit Factor</div>
            <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {analytics.profitFactor.toFixed(2)}
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Avg Expectancy</div>
            <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {analytics.avgR >= 0 ? '+' : ''}
              {analytics.avgR.toFixed(2)}R
            </div>
          </div>
        </div>

        <div className="xl:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col">
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
            Net P&amp;L by Market Session
          </div>
          <div className="h-40 flex-1 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.bySession} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" vertical={false} />
                <XAxis
                  dataKey="session"
                  tick={{ fill: '#94A3B8', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#94A3B8', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    borderColor: '#1E293B',
                    borderRadius: '6px',
                    fontSize: '12px',
                    color: '#F1F5F9',
                  }}
                  formatter={(v: unknown) => [formatMoney(Number(v), baseCurrency, true), 'Session P&L']}
                />
                <Bar dataKey="pnl" fill="#10B981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search pair, setup, or notes..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-md">
            {(['ALL', 'WIN', 'LOSS', 'BREAKEVEN'] as const).map((o) => (
              <button
                key={o}
                onClick={() => setOutcomeFilter(o)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  outcomeFilter === o
                    ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {o === 'ALL' ? 'All' : o.charAt(0) + o.slice(1).toLowerCase()}
              </button>
            ))}
          </div>

          <select
            value={sessionFilter}
            onChange={(e) => setSessionFilter(e.target.value as 'ALL' | MarketSession)}
            className="px-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300"
          >
            <option value="ALL">All sessions</option>
            {SESSION_OPTIONS.map((s) => (
              <option key={s} value={s}>{s.replace('_', ' ')}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Journal Table */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-5 py-3 font-medium">Date</th>
                <th className="px-3 py-3 font-medium">Pair / Side</th>
                <th className="px-3 py-3 font-medium">Setup / Session</th>
                <th className="px-3 py-3 font-medium text-right">Entry</th>
                <th className="px-3 py-3 font-medium text-right">Exit</th>
                <th className="px-3 py-3 font-medium text-right">Lots</th>
                <th className="px-3 py-3 font-medium text-right">R-Mult</th>
                <th className="px-3 py-3 font-medium text-right">Net P&amp;L</th>
                <th className="px-5 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-10 text-center text-slate-500 dark:text-slate-400">
                    No matching journal entries. Try clearing filters or log your first trade.
                  </td>
                </tr>
              ) : (
                filtered.map((entry) => (
                  <tr
                    key={entry.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="px-5 py-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {entry.tradeDate}
                    </td>
                    <td className="px-3 py-3 font-mono whitespace-nowrap">
                      <span className="text-slate-900 dark:text-slate-100 font-medium">{entry.pair}</span>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span
                        className={
                          entry.direction === 'BUY'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }
                      >
                        {entry.direction}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-slate-700 dark:text-slate-300">
                      <div>{entry.setupTag}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[200px]">
                        {entry.session.replace('_', ' ')}
                        {entry.notes ? ` · ${entry.notes}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {formatPrice(entry.entryPrice, entry.pair)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {entry.exitPrice > 0 ? formatPrice(entry.exitPrice, entry.pair) : 'Open'}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {entry.lots.toFixed(2)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {entry.rMultiple >= 0 ? '+' : ''}
                      {entry.rMultiple.toFixed(2)}R
                    </td>
                    <td
                      className={`px-3 py-3 text-right font-mono font-medium tabular-nums ${
                        entry.pnl > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : entry.pnl < 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-500'
                      }`}
                    >
                      {formatMoney(entry.pnl, baseCurrency, true)}
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {entry.chartUrl && /^https:\/\//.test(entry.chartUrl) && (
                          <a
                            href={entry.chartUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1 text-slate-400 hover:text-amber-500 transition-colors"
                            aria-label="Open chart link"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        <button
                          onClick={() => onDeleteEntry(entry.id)}
                          className="p-1 text-slate-400 hover:text-rose-500 transition-colors"
                          aria-label="Delete trade log"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Trade Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="max-w-lg w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
            <div className="px-6 py-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Log Trade Entry
              </h2>
              <button
                onClick={handleCloseModal}
                className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
              {formError && (
                <div className="p-3 rounded-md bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-500 mb-1">Pair</label>
                  <select
                    value={pair}
                    onChange={(e) => setPair(e.target.value as ForexPair)}
                    className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono"
                  >
                    {ALL_PAIRS.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Direction</label>
                  <select
                    value={direction}
                    onChange={(e) => setDirection(e.target.value as Direction)}
                    className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  >
                    <option value="BUY">BUY (Long)</option>
                    <option value="SELL">SELL (Short)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Trade Date</label>
                  <input
                    type="date"
                    required
                    value={tradeDate}
                    onChange={(e) => setTradeDate(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-slate-500 mb-1">Entry</label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={entryPrice}
                    onChange={(e) => setEntryPrice(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Exit (0=Open)</label>
                  <input
                    type="number"
                    step="any"
                    value={exitPrice}
                    onChange={(e) => setExitPrice(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Stop Loss</label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={stopLossPrice}
                    onChange={(e) => setStopLossPrice(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Lots</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={lots}
                    onChange={(e) => setLots(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-500 mb-1">Setup Tag</label>
                  <input
                    type="text"
                    maxLength={40}
                    required
                    value={setupTag}
                    onChange={(e) => setSetupTag(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Session</label>
                  <select
                    value={session}
                    onChange={(e) => setSession(e.target.value as MarketSession)}
                    className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  >
                    {SESSION_OPTIONS.map((s) => (
                      <option key={s} value={s}>{s.replace('_', ' ')}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-slate-500 mb-1">
                  Chart Screenshot URL (optional https:// link)
                </label>
                <input
                  type="url"
                  maxLength={500}
                  placeholder="https://www.tradingview.com/x/..."
                  value={chartUrl}
                  onChange={(e) => setChartUrl(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>

              <div>
                <label className="block text-slate-500 mb-1">Trade Notes</label>
                <textarea
                  rows={3}
                  maxLength={1000}
                  placeholder="Why you entered, execution quality, spread conditions..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-stone-950 font-semibold bg-amber-500 hover:bg-amber-400 rounded-md transition-colors"
                >
                  Save Trade
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
