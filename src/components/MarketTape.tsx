import { useMemo } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import type { ForexPair } from '../types/trading';
import { ALL_PAIRS, PAIR_SPECS, formatPrice } from '../lib/forexMath';
import type { MultiPairDataset } from '../lib/quantEngine';

interface PairQuoteRow {
  pair: ForexPair;
  price: number;
  changePct: number;
  changePips: number;
  rangePct: number;
  spark: number[];
  bias: 'UP' | 'DOWN' | 'FLAT';
}

interface CurrencyStrengthRow {
  currency: string;
  score: number; // relative % mean change across live pairs
}

interface MarketTapeProps {
  signalPair: ForexPair;
  onSelectPair: (pair: ForexPair) => void;
  liveDataset: MultiPairDataset | null;
}

function MiniSparkline({ values, up }: { values: number[]; up: boolean }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1e-9, max - min);
  const w = 68;
  const h = 22;
  const pts = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - 2 - ((v - min) / span) * (h - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className="shrink-0">
      <polyline
        fill="none"
        stroke={up ? '#10B981' : '#F43F5E'}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
}

export function MarketTape({ signalPair, onSelectPair, liveDataset }: MarketTapeProps) {
  const { quotes, strength, isLive } = useMemo(() => {
    const liveAvailable = Boolean(liveDataset && ALL_PAIRS.some((p) => (liveDataset.prices[p]?.length ?? 0) > 2));
    const quoteList: PairQuoteRow[] = [];
    const currencyBuckets = new Map<string, number[]>();

    for (const pair of ALL_PAIRS) {
      const spec = PAIR_SPECS[pair];
      const series = liveDataset?.prices[pair];
      const hasSeries = Boolean(series && series.length >= 2);
      const price = hasSeries ? series![series!.length - 1] : spec.referencePrice;
      const lookback = hasSeries ? Math.max(0, series!.length - 25) : 0;
      const prev = hasSeries ? series![lookback] : spec.referencePrice;
      const changePct = prev > 0 ? ((price - prev) / prev) * 100 : 0;
      const changePips = (price - prev) / spec.pipSize;
      const tail = hasSeries ? series!.slice(-24) : [price, price];
      const high = Math.max(...tail);
      const low = Math.min(...tail);
      const rangePct = prev > 0 ? ((high - low) / prev) * 100 : 0;
      const bias: PairQuoteRow['bias'] =
        changePct > 0.02 ? 'UP' : changePct < -0.02 ? 'DOWN' : 'FLAT';

      quoteList.push({ pair, price, changePct, changePips, rangePct, spark: tail, bias });

      if (hasSeries) {
        if (!currencyBuckets.has(spec.base)) currencyBuckets.set(spec.base, []);
        if (!currencyBuckets.has(spec.quote)) currencyBuckets.set(spec.quote, []);
        currencyBuckets.get(spec.base)!.push(changePct);
        currencyBuckets.get(spec.quote)!.push(-changePct);
      }
    }

    const strengthRows: CurrencyStrengthRow[] = [];
    for (const [currency, vals] of currencyBuckets.entries()) {
      const avg = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
      strengthRows.push({ currency, score: avg });
    }
    strengthRows.sort((a, b) => b.score - a.score);

    return { quotes: quoteList, strength: strengthRows, isLive: liveAvailable };
  }, [liveDataset]);

  const maxAbsStrength = useMemo(() => {
    if (strength.length === 0) return 0.5;
    return Math.max(0.15, ...strength.map((s) => Math.abs(s.score)));
  }, [strength]);

  const marqueeItems = [...quotes, ...quotes];

  return (
    <section className="space-y-4">
      {/* Live scrolling FX tape (pause on hover or focus, GPU transform only) */}
      <div
        className="aitken-tape-wrap overflow-hidden border-y border-stone-200 dark:border-white/10 theme-surface py-2.5 select-none"
        aria-label="Live currency pairs tape"
      >
        <div className="aitken-tape-track gap-6 pr-6">
          {marqueeItems.map((q, idx) => {
            const active = q.pair === signalPair;
            return (
              <button
                key={`${q.pair}-${idx}`}
                type="button"
                onClick={() => onSelectPair(q.pair)}
                className={`inline-flex items-center gap-2 text-xs whitespace-nowrap shrink-0 transition-opacity hover:opacity-100 focus:outline-none focus-visible:underline ${
                  active ? 'opacity-100 font-semibold' : 'opacity-80'
                }`}
              >
                <span className={active ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-stone-700 dark:text-stone-200 font-medium'}>
                  {q.pair}
                </span>
                <span className="font-mono tabular-nums text-stone-900 dark:text-stone-100">
                  {formatPrice(q.price, q.pair)}
                </span>
                <span
                  className={`font-mono tabular-nums text-[11px] ${
                    q.bias === 'UP'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : q.bias === 'DOWN'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-stone-500'
                  }`}
                >
                  {q.changePct >= 0 ? '+' : ''}
                  {q.changePct.toFixed(2)}%
                </span>
                <span aria-hidden="true" className="text-stone-300 dark:text-white/15 pl-3">
                  |
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Multi-Pair Live Scanner + Relative Currency Strength */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8">
          <div className="flex items-baseline justify-between gap-2 pb-2.5 border-b border-stone-200 dark:border-white/10">
            <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              Market Scanner
            </h2>
            <span className="text-xs text-stone-500 dark:text-stone-400">
              {isLive ? '24h change from live 1h feed' : 'Reference quotes (refresh for live)'} · Click any pair to focus
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 divide-y sm:divide-y-0 sm:gap-x-6">
            {quotes.map((q) => {
              const selected = q.pair === signalPair;
              return (
                <button
                  key={q.pair}
                  type="button"
                  onClick={() => onSelectPair(q.pair)}
                  className={`w-full py-3 px-2 -mx-2 text-left flex items-center justify-between gap-3 border-b border-stone-200/80 dark:border-white/10 transition-colors rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                    selected
                      ? 'bg-amber-500/[0.08] dark:bg-amber-400/[0.08]'
                      : 'hover:bg-stone-100/70 dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`text-xs font-semibold whitespace-nowrap ${
                          selected
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-stone-900 dark:text-stone-100'
                        }`}
                      >
                        {q.pair}
                      </span>
                      {q.bias === 'UP' ? (
                        <ArrowUpRight className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : q.bias === 'DOWN' ? (
                        <ArrowDownRight className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      ) : (
                        <Minus className="w-3 h-3 text-stone-400 shrink-0" />
                      )}
                    </div>
                    <div className="font-mono text-sm font-semibold tabular-nums text-stone-900 dark:text-stone-100 mt-0.5">
                      {formatPrice(q.price, q.pair)}
                    </div>
                    <div
                      className={`font-mono text-[11px] tabular-nums ${
                        q.changePct > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : q.changePct < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-stone-500'
                      }`}
                    >
                      {q.changePct >= 0 ? '+' : ''}
                      {q.changePct.toFixed(2)}% · {q.changePips >= 0 ? '+' : ''}
                      {q.changePips.toFixed(1)}p
                    </div>
                  </div>
                  <MiniSparkline values={q.spark} up={q.changePct >= 0} />
                </button>
              );
            })}
          </div>
        </div>

        {/* Real Currency Strength Meter */}
        <div className="xl:col-span-4">
          <div className="flex items-baseline justify-between gap-2 pb-2.5 border-b border-stone-200 dark:border-white/10">
            <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              Currency Strength
            </h2>
            <span className="text-xs text-stone-500 dark:text-stone-400">
              24h avg
            </span>
          </div>

          {strength.length === 0 ? (
            <p className="py-4 text-xs text-stone-500 dark:text-stone-400">
              Waiting for live FX bars to rank relative strength across USD, EUR, GBP, JPY, CHF, AUD, CAD, and Gold.
            </p>
          ) : (
            <div className="pt-2.5 space-y-2.5">
              {strength.map((row) => {
                const pctWidth = Math.min(100, Math.round((Math.abs(row.score) / maxAbsStrength) * 100));
                const positive = row.score >= 0;
                return (
                  <div key={row.currency} className="grid grid-cols-[44px_1fr_56px] items-center gap-3 text-xs">
                    <span className="font-mono font-semibold text-stone-800 dark:text-stone-200">
                      {row.currency}
                    </span>
                    <div className="h-2 rounded-sm bg-stone-200/70 dark:bg-white/10 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-500 ${
                          positive ? 'bg-emerald-500' : 'bg-rose-500'
                        }`}
                        style={{ width: `${Math.max(4, pctWidth)}%` }}
                      />
                    </div>
                    <span
                      className={`font-mono text-[11px] tabular-nums text-right ${
                        positive
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {positive ? '+' : ''}
                      {row.score.toFixed(2)}%
                    </span>
                  </div>
                );
              })}
              <p className="pt-2 text-[11px] text-stone-500 dark:text-stone-400 leading-relaxed">
                Pair the strongest currency ({strength[0].currency}) against the weakest (
                {strength[strength.length - 1].currency}) for cleaner directional momentum.
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
