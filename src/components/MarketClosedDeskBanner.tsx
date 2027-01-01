import { BookOpen, Calculator, LineChart, MoonStar } from 'lucide-react';
import { getMarketClosureState } from '../lib/tradingStyles';

interface MarketClosedDeskBannerProps {
  nowMs: number;
  liveFeedClosed?: boolean;
  onNavigate?: (view: 'charts' | 'journal' | 'calculator') => void;
}

export function MarketClosedDeskBanner({
  nowMs,
  liveFeedClosed = false,
  onNavigate,
}: MarketClosedDeskBannerProps) {
  const state = getMarketClosureState(nowMs, liveFeedClosed);
  if (!state.closed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="relative overflow-hidden rounded-xl border border-amber-500/40 bg-gradient-to-br from-[#121916] via-[#171612] to-[#1f160e] text-stone-100 p-4 sm:p-5 shadow-lg"
    >
      {/* Subtle dusk glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-16 -right-12 h-44 w-44 rounded-full bg-amber-500/18 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-20 -left-12 h-44 w-44 rounded-full bg-emerald-500/10 blur-3xl"
      />

      <div className="relative flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <span className="h-10 w-10 rounded-xl border border-amber-400/35 bg-amber-400/12 text-amber-300 inline-flex items-center justify-center shrink-0">
              <MoonStar className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded font-mono text-[10px] font-bold tracking-wider uppercase bg-amber-500/20 text-amber-200 border border-amber-400/40">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                  {state.badgeLabel}
                </span>
                <span className="text-[11px] font-mono text-stone-300">
                  Reopens {state.reopenLabel}
                </span>
              </div>
              <h3 className="font-display text-lg sm:text-xl font-semibold text-stone-50 mt-1 leading-snug">
                {state.title}
              </h3>
              <p className="text-xs text-stone-300/90 mt-1 leading-relaxed max-w-xl">
                {state.reason}
              </p>
            </div>
          </div>

          <div className="shrink-0 sm:text-right rounded-lg border border-amber-400/25 bg-black/30 px-3 py-2 self-start">
            <div className="text-[9.5px] font-mono uppercase tracking-widest text-amber-300/80">
              Opens in
            </div>
            <div className="font-mono text-base sm:text-lg font-bold tabular-nums text-amber-200 mt-0.5">
              {state.countdownLabel}
            </div>
          </div>
        </div>

        {/* Global Desk Lamps + Productive Off-Hours Actions */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-white/10">
          <div className="flex flex-wrap items-center gap-2">
            {state.desks.map((desk) => (
              <span
                key={desk.name}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-white/10 bg-black/25 text-[10.5px] font-mono text-stone-300"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400/80" />
                <span className="text-stone-100 font-semibold">{desk.name}</span>
                <span className="text-amber-300/80">{desk.status}</span>
              </span>
            ))}
          </div>

          {onNavigate && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onNavigate('charts')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-white/15 bg-white/5 hover:bg-white/10 text-[11px] font-medium text-stone-100 transition-colors cursor-pointer"
              >
                <LineChart className="w-3.5 h-3.5 text-amber-300" />
                <span>Review Charts</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('journal')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-white/15 bg-white/5 hover:bg-white/10 text-[11px] font-medium text-stone-100 transition-colors cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5 text-emerald-300" />
                <span>Journal</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('calculator')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-amber-400/35 bg-amber-500/15 hover:bg-amber-500/25 text-[11px] font-medium text-amber-200 transition-colors cursor-pointer"
              >
                <Calculator className="w-3.5 h-3.5" />
                <span>Plan Lot Size</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface MarketClosedCompactBadgeProps {
  nowMs: number;
  liveFeedClosed?: boolean;
}

export function MarketClosedCompactBadge({
  nowMs,
  liveFeedClosed = false,
}: MarketClosedCompactBadgeProps) {
  const state = getMarketClosureState(nowMs, liveFeedClosed);
  if (!state.closed) return null;

  return (
    <span
      title={`${state.title} — Reopens ${state.reopenLabel} (${state.countdownLabel})`}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-500/45 bg-amber-500/15 text-amber-800 dark:text-amber-200 font-mono text-[10px] font-bold whitespace-nowrap shrink-0"
    >
      <MoonStar className="w-3 h-3 text-amber-500 shrink-0" />
      <span>{state.badgeLabel}</span>
    </span>
  );
}
