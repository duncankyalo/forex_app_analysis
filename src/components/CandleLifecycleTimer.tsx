import { useEffect, useState } from 'react';
import { Timer } from 'lucide-react';
import type { ScalpInterval } from '../lib/liveMarket';
import { formatCountdown, getCandleCloseCountdown } from '../lib/entryShield';

interface CandleLifecycleTimerProps {
  interval: ScalpInterval;
  marketClosed?: boolean;
  compact?: boolean;
  micro?: boolean;
}

export function CandleLifecycleTimer({
  interval,
  marketClosed = false,
  compact = false,
  micro = false,
}: CandleLifecycleTimerProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const t = window.setInterval(() => {
      if (!document.hidden) setNowMs(Date.now());
    }, 1000);
    const onVis = () => {
      if (!document.hidden) setNowMs(Date.now());
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const { secondsLeft, durationSeconds, inCloseWindow } = getCandleCloseCountdown(interval, nowMs);
  const elapsedSeconds = Math.max(0, durationSeconds - secondsLeft);
  const remainingPct = Math.max(0, Math.min(100, (secondsLeft / Math.max(1, durationSeconds)) * 100));

  // Final ~8% of the candle (min 10s, max 90s on intraday) = diminishing rollover phase
  const diminishThreshold =
    interval === '1d' || interval === '1wk' || interval === '1mo'
      ? Math.round(durationSeconds * 0.05)
      : Math.min(90, Math.max(10, Math.round(durationSeconds * 0.1)));
  const isDiminishing = !marketClosed && secondsLeft <= diminishThreshold;

  const phaseLabel = marketClosed
    ? 'PAUSED'
    : isDiminishing
      ? 'DIMINISHING'
      : inCloseWindow
        ? 'CLOSING'
        : 'FORMING';

  const badgeClass = marketClosed
    ? 'text-stone-500 border-stone-300 dark:border-white/15 bg-stone-100/70 dark:bg-white/5'
    : isDiminishing
      ? 'text-rose-700 dark:text-rose-300 border-rose-500/50 bg-rose-500/15'
      : inCloseWindow
        ? 'text-emerald-700 dark:text-emerald-300 border-emerald-500/40 bg-emerald-500/15'
        : 'text-amber-700 dark:text-amber-300 border-amber-500/35 bg-amber-500/10';

  const barClass = marketClosed
    ? 'bg-stone-400/60'
    : isDiminishing
      ? 'bg-rose-500'
      : inCloseWindow
        ? 'bg-emerald-500'
        : 'bg-amber-500';

  if (micro) {
    return (
      <span
        className={`inline-flex items-center gap-1 px-1.5 py-1 rounded border text-[10.5px] font-mono font-bold tabular-nums whitespace-nowrap shrink-0 ${badgeClass}`}
        title={`${interval.toUpperCase()} candle ${phaseLabel.toLowerCase()} · ${formatCountdown(secondsLeft)} left`}
      >
        <Timer className="w-3 h-3 shrink-0" />
        <span>{marketClosed ? 'CLOSED' : formatCountdown(secondsLeft)}</span>
      </span>
    );
  }

  if (compact) {
    return (
      <div
        className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md border border-stone-200 dark:border-white/10 bg-white/80 dark:bg-black/30 text-[11px] font-mono tabular-nums shrink-0"
        title={`Candle ${phaseLabel.toLowerCase()}: ${formatCountdown(elapsedSeconds)} elapsed · ${formatCountdown(secondsLeft)} until ${interval.toUpperCase()} candle closes`}
      >
        <Timer className="w-3.5 h-3.5 text-amber-500 shrink-0" />
        <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold leading-none ${badgeClass}`}>
          {phaseLabel}
        </span>
        <span className="font-semibold text-stone-800 dark:text-stone-100">
          {formatCountdown(secondsLeft)}
        </span>
        <div className="w-14 h-1.5 rounded-full bg-stone-200 dark:bg-white/10 overflow-hidden">
          <div
            className={`h-full transition-all duration-1000 linear ${barClass}`}
            style={{ width: `${remainingPct}%` }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-md border border-stone-200 dark:border-white/10 bg-stone-50/80 dark:bg-black/25 px-3 py-2 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 text-[11px] font-mono tabular-nums">
      <div className="flex items-center gap-2 shrink-0">
        <Timer className="w-3.5 h-3.5 text-amber-500 shrink-0" />
        <span className="text-stone-600 dark:text-stone-300 font-semibold">
          {interval.toUpperCase()} Candle
        </span>
        <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold leading-none ${badgeClass}`}>
          {phaseLabel}
        </span>
      </div>

      <div className="flex-1 min-w-[120px] flex items-center gap-2">
        <span className="text-[10px] text-stone-500 dark:text-stone-400 shrink-0">
          Forming {formatCountdown(elapsedSeconds)}
        </span>
        <div
          className="flex-1 h-2 rounded-full bg-stone-200 dark:bg-white/10 overflow-hidden"
          role="progressbar"
          aria-valuenow={Math.round(remainingPct)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Remaining candle lifetime"
        >
          <div
            className={`h-full transition-all duration-1000 linear ${barClass}`}
            style={{ width: `${remainingPct}%` }}
          />
        </div>
        <span
          className={`text-[10px] font-bold shrink-0 ${
            isDiminishing
              ? 'text-rose-600 dark:text-rose-400'
              : inCloseWindow
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-stone-700 dark:text-stone-200'
          }`}
        >
          {marketClosed ? 'Closed' : `${formatCountdown(secondsLeft)} left`}
        </span>
      </div>

      <span className="hidden md:inline text-[10px] text-stone-500 dark:text-stone-400 shrink-0">
        {marketClosed
          ? 'Waiting for reopen'
          : isDiminishing
            ? 'Closing → next bar'
            : inCloseWindow
              ? 'Green close window'
              : 'Bar still building'}
      </span>
    </div>
  );
}
