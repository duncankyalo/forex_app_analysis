import { useState } from 'react';
import {
  AlertTriangle,
  Clock,
  ExternalLink,
  Globe,
  Newspaper,
  RefreshCw,
} from 'lucide-react';
import type { ForexPair } from '../types/trading';
import {
  type GlobalFactorsPayload,
  type PairMacroEvaluation,
  PAIR_TRADING_WINDOWS,
  getPairCurrentSlotRating,
} from '../lib/globalFactors';

interface GlobalFactorsPanelProps {
  pair: ForexPair;
  data: GlobalFactorsPayload | null;
  evaluation: PairMacroEvaluation | null;
  loading: boolean;
  onRefresh: () => void;
}

const VOTE_STYLE: Record<'BUY' | 'SELL' | 'WAIT', string> = {
  BUY: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  SELL: 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300',
  WAIT: 'border-stone-300 dark:border-white/10 bg-stone-100/70 dark:bg-white/5 text-stone-600 dark:text-stone-400',
};

const RATING_STYLE: Record<'BEST' | 'GOOD' | 'CHOP' | 'AVOID', string> = {
  BEST: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200',
  GOOD: 'border-teal-500/35 bg-teal-500/10 text-teal-800 dark:text-teal-200',
  CHOP: 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-200',
  AVOID: 'border-rose-500/40 bg-rose-500/15 text-rose-800 dark:text-rose-200',
};

export function GlobalFactorsPanel({
  pair,
  data,
  evaluation,
  loading,
  onRefresh,
}: GlobalFactorsPanelProps) {
  const [showHeadlines, setShowHeadlines] = useState(false);

  const windowInfo = PAIR_TRADING_WINDOWS[pair];
  const nowSlot = getPairCurrentSlotRating(pair, Date.now());
  const relevantCurrencies = pair === 'XAU/USD' ? ['USD', 'XAU'] : pair.split('/');

  const pairHeadlines = (data?.headlines ?? []).filter(
    (h) => h.currencies.length === 0 || h.currencies.some((c) => relevantCurrencies.includes(c)),
  );
  const shownHeadlines = (pairHeadlines.length >= 3 ? pairHeadlines : data?.headlines ?? []).slice(0, 6);

  const b = data?.benchmarks ?? {};
  const stripItems = [b.dxy, b.us10y, b.vix, b.oil, b.gold, b.copper].filter(
    (x): x is NonNullable<typeof x> => Boolean(x),
  );

  return (
    <div className="rounded-lg border border-stone-200 dark:border-white/10 bg-stone-50/70 dark:bg-black/25 p-3.5 sm:p-4 space-y-3">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Globe className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-mono font-bold tracking-wide text-stone-800 dark:text-stone-100 flex flex-wrap items-center gap-1.5">
              <span>WORLD MACRO &amp; NEWS FACTORS · {pair}</span>
              <span
                className={`text-[9px] px-1.5 py-0.5 rounded border ${
                  data?.isLive
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                }`}
              >
                {data?.isLive ? `LIVE · ${data.benchmarkCount} FEEDS` : loading ? 'LOADING...' : 'OFFLINE'}
              </span>
            </div>
            <p className="text-[10px] text-stone-500 dark:text-stone-400 truncate">
              {evaluation
                ? evaluation.summary
                : 'Connecting DXY, US yields, VIX, equities, oil, gold, copper, and live financial headlines...'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowHeadlines((v) => !v)}
            className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold rounded border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10"
          >
            <Newspaper className="w-3 h-3" />
            <span>{showHeadlines ? 'Hide News' : `News (${shownHeadlines.length})`}</span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh world macro factors"
            className="p-1.5 rounded border border-stone-300 dark:border-white/15 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/10 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* High-Impact Event Blackout Warning */}
      {evaluation?.eventBlackout.blocked && (
        <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 flex items-start gap-2 text-[11px] text-rose-800 dark:text-rose-200">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
          <div>
            <strong>News Blackout Guard Active:</strong> {evaluation.eventBlackout.reason} Model entries are paused to prevent spread whipsaws.
          </div>
        </div>
      )}

      {/* Live Intermarket Benchmarks Strip */}
      {stripItems.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {stripItems.map((item) => {
            const pos = item.change24hPct > 0;
            const neg = item.change24hPct < 0;
            return (
              <div
                key={item.key}
                className="rounded border border-stone-200 dark:border-white/10 bg-white/80 dark:bg-black/30 px-2.5 py-1.5"
              >
                <div className="text-[9px] font-mono uppercase text-stone-500 truncate">
                  {item.label.replace(' Futures', '').replace(' Index', '').replace(' Treasury Yield', '')}
                </div>
                <div className="flex items-baseline justify-between gap-1 font-mono tabular-nums mt-0.5">
                  <span className="text-xs font-bold text-stone-900 dark:text-stone-100">
                    {item.unit === '$' ? `$${item.price}` : `${item.price}${item.unit}`}
                  </span>
                  <span
                    className={`text-[10px] font-semibold ${
                      pos
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : neg
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-stone-500'
                    }`}
                  >
                    {pos ? '+' : ''}
                    {item.change24hPct.toFixed(2)}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 6 Pair-Specific World Factor Votes */}
      {evaluation && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-[11px]">
          {evaluation.votes.map((v) => (
            <div
              key={v.id}
              className="rounded border border-stone-200 dark:border-white/10 bg-white/80 dark:bg-black/30 px-2.5 py-2 flex items-start justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="font-semibold text-stone-800 dark:text-stone-100 flex items-center gap-1.5">
                  <span>{v.label}</span>
                  {!v.isLive && (
                    <span className="text-[9px] font-mono uppercase text-stone-400">REF</span>
                  )}
                </div>
                <p className="text-[10px] font-mono text-stone-500 dark:text-stone-400 mt-0.5 leading-snug">
                  {v.detail}
                </p>
              </div>
              <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-bold shrink-0 ${VOTE_STYLE[v.vote]}`}>
                {v.vote}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Optimal Trading Hours (EAT) Strip for Current Pair */}
      <div className={`rounded-md border px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] ${RATING_STYLE[nowSlot.rating]}`}>
        <div className="flex items-start gap-2">
          <Clock className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <div>
            <div className="font-mono font-bold">
              {nowSlot.eatClock} · {nowSlot.slot}: {nowSlot.rating} FOR {pair}
            </div>
            <p className="text-[10px] opacity-90 mt-0.5">{nowSlot.advice}</p>
          </div>
        </div>
        <div className="text-[10px] font-mono shrink-0 sm:text-right opacity-90">
          <div>
            <strong>Best:</strong> {windowInfo.bestWindowEat}
          </div>
          <div>
            <strong>Avoid:</strong> {windowInfo.avoidWindowEat}
          </div>
        </div>
      </div>

      {/* Expandable Live News Headlines Tape */}
      {showHeadlines && (
        <div className="rounded-md border border-stone-200 dark:border-white/10 bg-white dark:bg-black/35 divide-y divide-stone-200 dark:divide-white/10 max-h-60 overflow-y-auto">
          {shownHeadlines.length === 0 ? (
            <div className="px-3 py-3 text-[11px] text-stone-500">
              No live headlines cached yet. Refresh in a moment.
            </div>
          ) : (
            shownHeadlines.map((h, i) => (
              <div key={`${h.title.slice(0, 20)}-${i}`} className="px-3 py-2 flex items-start justify-between gap-2 text-[11px]">
                <div className="min-w-0">
                  {h.link ? (
                    <a
                      href={h.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-stone-800 dark:text-stone-100 hover:underline inline-flex items-start gap-1 leading-snug"
                    >
                      <span>{h.title}</span>
                      <ExternalLink className="w-3 h-3 shrink-0 mt-0.5 opacity-60" />
                    </a>
                  ) : (
                    <span className="text-stone-800 dark:text-stone-100 leading-snug">{h.title}</span>
                  )}
                  <div className="text-[9px] font-mono text-stone-500 mt-0.5">
                    {h.source} · {h.publishedAt.slice(11, 16)} UTC
                    {h.currencies.length > 0 ? ` · ${h.currencies.join(', ')}` : ''}
                  </div>
                </div>
                <span
                  className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                    h.sentiment === 'BULLISH'
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : h.sentiment === 'BEARISH'
                        ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                        : 'border-stone-300 dark:border-white/10 text-stone-500'
                  }`}
                >
                  {h.sentiment}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
