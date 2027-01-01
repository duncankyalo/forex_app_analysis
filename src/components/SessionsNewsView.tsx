import { useMemo, useState } from 'react';
import { Bell, BellOff, AlertCircle } from 'lucide-react';
import type { EconomicEvent, ForexPair, NewsAlertPref } from '../types/trading';
import { FOREX_SESSIONS, isSessionOpen } from '../lib/forexMath';
import { PAIR_TRADING_WINDOWS, getPairCurrentSlotRating } from '../lib/globalFactors';

interface SessionsNewsViewProps {
  nowUtc: Date;
  newsAlerts: NewsAlertPref[];
  onToggleAlert: (ev: EconomicEvent, enabled: boolean, minutesBefore: number) => Promise<void> | void;
  liveEvents?: EconomicEvent[] | null;
  newsIsLive?: boolean;
  newsUpdatedAt?: string;
}

export function SessionsNewsView({
  nowUtc,
  newsAlerts,
  onToggleAlert,
  liveEvents,
  newsIsLive = false,
  newsUpdatedAt,
}: SessionsNewsViewProps) {
  const [currencyFilter, setCurrencyFilter] = useState('ALL');
  const [previewAlert, setPreviewAlert] = useState<string | null>(null);

  const utcHourDecimal =
    nowUtc.getUTCHours() + nowUtc.getUTCMinutes() / 60 + nowUtc.getUTCSeconds() / 3600;
  const markerPct = (utcHourDecimal / 24) * 100;

  const alertMap = useMemo(() => {
    const m = new Map<string, NewsAlertPref>();
    newsAlerts.forEach((a) => m.set(a.eventCode, a));
    return m;
  }, [newsAlerts]);

  const isNewsLive = Boolean(newsIsLive);
  const eventsSource = liveEvents ?? [];

  const filteredEvents = eventsSource.filter(
    (ev) => currencyFilter === 'ALL' || ev.currency === currencyFilter,
  );

  const formatLocalClock = (timezone: string) => {
    try {
      return new Intl.DateTimeFormat('en-GB', {
        timeZone: timezone,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(nowUtc);
    } catch {
      return nowUtc.toISOString().slice(11, 19);
    }
  };

  const formatCountdown = (mins: number) => {
    if (mins < 0) return 'Live now';
    if (mins < 60) return `${mins}m`;
    const d = Math.floor(mins / 1440);
    const h = Math.floor((mins % 1440) / 60);
    const m = mins % 60;
    if (d > 0) return `${d}d ${h}h`;
    return `${h}h ${m}m`;
  };

  const renderSessionBar = (openUtc: number, closeUtc: number, isOpen: boolean) => {
    const color = isOpen
      ? 'bg-emerald-500/80 dark:bg-emerald-500/70'
      : 'bg-slate-300 dark:bg-slate-700';

    if (openUtc < closeUtc) {
      const left = (openUtc / 24) * 100;
      const width = ((closeUtc - openUtc) / 24) * 100;
      return (
        <div
          className={`absolute top-1 bottom-1 rounded ${color}`}
          style={{ left: `${left}%`, width: `${width}%` }}
        />
      );
    }
    // Wraps midnight UTC (e.g. Sydney 22:00 - 07:00)
    const rightWidth = ((24 - openUtc) / 24) * 100;
    const leftWidth = (closeUtc / 24) * 100;
    return (
      <>
        <div
          className={`absolute top-1 bottom-1 rounded-l ${color}`}
          style={{ left: `${(openUtc / 24) * 100}%`, width: `${rightWidth}%` }}
        />
        <div
          className={`absolute top-1 bottom-1 rounded-r ${color}`}
          style={{ left: '0%', width: `${leftWidth}%` }}
        />
      </>
    );
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Market Sessions &amp; High-Impact News
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Track global session overlaps and configure lead-time alerts around CPI, NFP, and central bank rate releases.
          </p>
        </div>
        <div className="font-mono tabular-nums text-sm text-slate-600 dark:text-slate-300 shrink-0">
          {nowUtc.toISOString().slice(11, 19)} UTC
        </div>
      </div>

      {previewAlert && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-5 py-3.5 flex items-center justify-between gap-4 text-xs text-amber-800 dark:text-amber-200">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{previewAlert}</span>
          </div>
          <button
            onClick={() => setPreviewAlert(null)}
            className="font-medium underline whitespace-nowrap"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Session Clocks Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111827] divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
        {FOREX_SESSIONS.map((s) => {
          const open = isSessionOpen(s, utcHourDecimal);
          return (
            <div key={s.id} className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {s.name}
                </span>
                <span
                  className={`text-xs font-medium ${
                    open
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {open ? 'Open' : 'Closed'}
                </span>
              </div>
              <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {formatLocalClock(s.timezone)}
              </div>
              <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {String(s.openUtcHour).padStart(2, '0')}:00–{String(s.closeUtcHour).padStart(2, '0')}:00 UTC
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-500 truncate">
                {s.majorPairs}
              </div>
            </div>
          );
        })}
      </div>

      {/* 24-Hour Session Overlap Bar */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              24-Hour Session Overlap Timeline (UTC)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Peak forex liquidity occurs during the London–New York overlap (13:00–17:00 UTC).
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            Current UTC: {nowUtc.toISOString().slice(11, 16)}
          </span>
        </div>

        <div className="space-y-3 relative">
          {FOREX_SESSIONS.map((s) => {
            const open = isSessionOpen(s, utcHourDecimal);
            return (
              <div key={s.id} className="grid grid-cols-12 items-center gap-3">
                <div className="col-span-3 sm:col-span-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                  {s.name}
                </div>
                <div className="col-span-9 sm:col-span-10 h-6 bg-slate-100 dark:bg-[#0B0F17] rounded relative overflow-hidden">
                  {renderSessionBar(s.openUtcHour, s.closeUtcHour, open)}
                  {/* London-NY Overlap hint */}
                  <div
                    className="absolute top-0 bottom-0 bg-amber-500/10 border-x border-amber-500/25 pointer-events-none"
                    style={{ left: `${(13 / 24) * 100}%`, width: `${(4 / 24) * 100}%` }}
                  />
                  {/* Current time line */}
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-amber-500 z-10"
                    style={{ left: `${markerPct}%` }}
                  />
                </div>
              </div>
            );
          })}

          <div className="grid grid-cols-12 gap-3 pt-1">
            <div className="col-span-3 sm:col-span-2" />
            <div className="col-span-9 sm:col-span-10 flex justify-between text-[11px] font-mono tabular-nums text-slate-500">
              <span>00</span>
              <span>04</span>
              <span>08</span>
              <span>12</span>
              <span>16</span>
              <span>20</span>
              <span>24</span>
            </div>
          </div>
        </div>
      </div>

      {/* Best Low-Noise Trading Hours by Currency Pair (EAT / UTC+3) */}
      <div className="rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-6 py-4 border-b border-stone-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              Best Low-Noise Hours by Currency Pair (EAT · UTC+3)
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
              Morning, afternoon, and evening liquidity windows to cut spread drag and avoid noisy whipsaws.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-300 font-semibold">
            Now: {getPairCurrentSlotRating('EUR/USD', nowUtc.getTime()).eatClock}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-black/20 text-[10px] font-mono uppercase text-stone-500 dark:text-stone-400">
                <th className="px-4 py-2.5">Pair</th>
                <th className="px-4 py-2.5">Morning (EAT)</th>
                <th className="px-4 py-2.5">Afternoon (EAT)</th>
                <th className="px-4 py-2.5">Evening (EAT)</th>
                <th className="px-4 py-2.5">Right Now</th>
                <th className="px-4 py-2.5">Best Window &amp; TF</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200 dark:divide-white/10">
              {(Object.keys(PAIR_TRADING_WINDOWS) as ForexPair[]).map((p) => {
                const w = PAIR_TRADING_WINDOWS[p];
                const cur = getPairCurrentSlotRating(p, nowUtc.getTime());
                const badgeCls = (r: 'BEST' | 'GOOD' | 'CHOP' | 'AVOID') =>
                  r === 'BEST'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : r === 'GOOD'
                      ? 'bg-teal-500/10 text-teal-700 dark:text-teal-300 border-teal-500/30'
                      : r === 'CHOP'
                        ? 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30'
                        : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30';
                return (
                  <tr key={p} className="hover:bg-stone-50/60 dark:hover:bg-white/[0.02]">
                    <td className="px-4 py-2.5 font-mono font-bold text-stone-900 dark:text-stone-100 whitespace-nowrap">
                      {p}
                    </td>
                    <td className="px-4 py-2.5 text-stone-600 dark:text-stone-300">
                      <span className={`inline-block px-1.5 py-0.5 text-[9px] font-mono font-bold rounded border mr-1.5 ${badgeCls(w.morningRating)}`}>
                        {w.morningRating}
                      </span>
                      <span className="text-[11px]">{w.morningEat}</span>
                    </td>
                    <td className="px-4 py-2.5 text-stone-600 dark:text-stone-300">
                      <span className={`inline-block px-1.5 py-0.5 text-[9px] font-mono font-bold rounded border mr-1.5 ${badgeCls(w.afternoonRating)}`}>
                        {w.afternoonRating}
                      </span>
                      <span className="text-[11px]">{w.afternoonEat}</span>
                    </td>
                    <td className="px-4 py-2.5 text-stone-600 dark:text-stone-300">
                      <span className={`inline-block px-1.5 py-0.5 text-[9px] font-mono font-bold rounded border mr-1.5 ${badgeCls(w.eveningRating)}`}>
                        {w.eveningRating}
                      </span>
                      <span className="text-[11px]">{w.eveningEat}</span>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span className={`inline-block px-2 py-0.5 text-[10px] font-mono font-bold rounded border ${badgeCls(cur.rating)}`}>
                        {cur.slot} · {cur.rating}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-[11px] text-stone-600 dark:text-stone-300">
                      <div className="font-mono font-semibold text-stone-900 dark:text-stone-100">
                        {w.bestWindowEat} · {w.recommendedTf}
                      </div>
                      <div className="text-[10px] text-stone-500 dark:text-stone-400">
                        Avoid {w.avoidWindowEat}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Economic News Calendar & Alerts */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Economic News Calendar &amp; Bot Pause Alerts
            </h2>
            <span
              className={`px-2 py-0.5 text-[10px] font-mono font-semibold rounded border ${
                isNewsLive
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
              }`}
            >
              {isNewsLive
                ? `LIVE CALENDAR${newsUpdatedAt ? ` · ${newsUpdatedAt.slice(11, 16)} UTC` : ''}`
                : 'CALENDAR UNAVAILABLE'}
            </span>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-md">
            {['ALL', 'USD', 'EUR', 'GBP', 'JPY', 'AUD'].map((cur) => (
              <button
                key={cur}
                onClick={() => setCurrencyFilter(cur)}
                className={`px-2.5 py-1 text-xs font-mono font-medium rounded transition-colors ${
                  currencyFilter === cur
                    ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {cur}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-6 py-3 font-medium">Event</th>
                <th className="px-3 py-3 font-medium">Currency</th>
                <th className="px-3 py-3 font-medium text-right">Countdown</th>
                <th className="px-3 py-3 font-medium text-right">Forecast / Prev</th>
                <th className="px-3 py-3 font-medium">Lead Time</th>
                <th className="px-6 py-3 font-medium text-right">Alert</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredEvents.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-6 py-8 text-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    {isNewsLive
                      ? currencyFilter === 'ALL'
                        ? 'No remaining high- or medium-impact economic releases scheduled for this week.'
                        : `No remaining high- or medium-impact releases scheduled for ${currencyFilter} this week.`
                      : 'Live economic calendar feed is temporarily unavailable or cooling down. No placeholder events are shown so alerts stay accurate.'}
                  </td>
                </tr>
              ) : (
                filteredEvents.map((ev) => {
                const pref = alertMap.get(ev.eventCode);
                const enabled = pref?.enabled ?? false;
                const lead = pref?.minutesBefore ?? 15;
                return (
                  <tr
                    key={ev.eventCode}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="px-6 py-3.5 max-w-md">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {ev.eventTitle}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {ev.impact === 'HIGH' ? 'High impact' : 'Medium impact'} · Affects{' '}
                        <span className="font-mono">{ev.typicalPairImpact.join(', ')}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3.5 font-mono font-medium text-slate-700 dark:text-slate-300">
                      {ev.currency}
                    </td>
                    <td className="px-3 py-3.5 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400 whitespace-nowrap">
                      in {formatCountdown(ev.offsetMinutesFromNow)}
                    </td>
                    <td className="px-3 py-3.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {ev.forecast} / {ev.previous}
                    </td>
                    <td className="px-3 py-3.5">
                      <select
                        value={lead}
                        onChange={(e) => onToggleAlert(ev, true, Number(e.target.value))}
                        className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono"
                      >
                        <option value={5}>5m before</option>
                        <option value={15}>15m before</option>
                        <option value={30}>30m before</option>
                        <option value={60}>60m before</option>
                      </select>
                    </td>
                    <td className="px-6 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          onClick={() =>
                            setPreviewAlert(
                              `Scheduled reminder: ${ev.eventTitle} (${ev.currency}) releases in ${formatCountdown(ev.offsetMinutesFromNow)}. Consider pausing breakout bots ${lead}m beforehand.`,
                            )
                          }
                          className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 underline"
                        >
                          Test
                        </button>
                        <button
                          onClick={() => onToggleAlert(ev, !enabled, lead)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
                            enabled
                              ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {enabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                          {enabled ? 'On' : 'Off'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
