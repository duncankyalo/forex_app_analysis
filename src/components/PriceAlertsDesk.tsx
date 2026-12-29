import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Check,
  Plus,
  RotateCcw,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AccountCurrency, ForexPair, JournalEntry, PaperTrade } from '../types/trading';
import { ALL_PAIRS, PAIR_SPECS, formatMoney, formatPrice } from '../lib/forexMath';
import type { CombinedSignalAlert } from '../lib/signalEngine';
import type { MultiPairDataset } from '../lib/quantEngine';
import { playDeskAlertChime } from '../lib/audioAlerts';

export interface PriceAlertRule {
  id: string;
  pair: ForexPair;
  condition: 'ABOVE' | 'BELOW';
  targetPrice: number;
  note: string;
  armed: boolean;
  triggeredAt: string | null;
}

const LS_ALERTS_KEY = 'aitken_price_alerts_v1';
const LS_SOUND_KEY = 'aitken_alert_sound_v1';

function loadAlerts(): PriceAlertRule[] {
  try {
    const raw = localStorage.getItem(LS_ALERTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as PriceAlertRule[]) : [];
  } catch {
    return [];
  }
}

function loadSoundPref(): boolean {
  try {
    const raw = localStorage.getItem(LS_SOUND_KEY);
    return raw === null ? true : JSON.parse(raw) === true;
  } catch {
    return true;
  }
}

interface PriceAlertsDeskProps {
  signalPair: ForexPair;
  signalAlert: CombinedSignalAlert;
  liveDataset: MultiPairDataset | null;
  nowUtc: Date;
  baseCurrency: AccountCurrency;
  defaultBalance: number;
  journalEntries: JournalEntry[];
  paperTrades: PaperTrade[];
  onAlertFired: (message: string) => void;
}

const SESSION_BANDS = [
  { id: 'sydney', label: 'Sydney', start: 22, end: 7, color: 'bg-stone-400/50 dark:bg-stone-500/45' },
  { id: 'tokyo', label: 'Tokyo', start: 0, end: 9, color: 'bg-amber-500/55' },
  { id: 'london', label: 'London', start: 8, end: 17, color: 'bg-emerald-500/65' },
  { id: 'ny', label: 'New York', start: 13, end: 22, color: 'bg-teal-500/65' },
];

export function PriceAlertsDesk({
  signalPair,
  signalAlert,
  liveDataset,
  nowUtc,
  baseCurrency,
  defaultBalance,
  journalEntries,
  paperTrades,
  onAlertFired,
}: PriceAlertsDeskProps) {
  const [alerts, setAlerts] = useState<PriceAlertRule[]>(() => loadAlerts());
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => loadSoundPref());
  const [newPair, setNewPair] = useState<ForexPair>(signalPair);
  const [condition, setCondition] = useState<'ABOVE' | 'BELOW'>('ABOVE');
  const [targetInput, setTargetInput] = useState<string>('');
  const [noteInput, setNoteInput] = useState<string>('');
  const [lastChimeAt, setLastChimeAt] = useState<string>('');
  const firedRef = useRef(onAlertFired);
  firedRef.current = onAlertFired;

  useEffect(() => {
    setNewPair(signalPair);
  }, [signalPair]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_ALERTS_KEY, JSON.stringify(alerts.slice(0, 30)));
    } catch {
      // ignore storage quota errors
    }
  }, [alerts]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_SOUND_KEY, JSON.stringify(soundEnabled));
    } catch {
      // ignore storage errors
    }
  }, [soundEnabled]);

  const currentSpotByPair = useMemo(() => {
    const out: Record<ForexPair, number> = {} as Record<ForexPair, number>;
    for (const pair of ALL_PAIRS) {
      const series = liveDataset?.prices[pair];
      out[pair] =
        series && series.length > 0 ? series[series.length - 1] : PAIR_SPECS[pair].referencePrice;
    }
    return out;
  }, [liveDataset]);

  // Evaluate armed alerts whenever live prices refresh
  useEffect(() => {
    if (!liveDataset || alerts.length === 0) return;
    const triggeredNow: PriceAlertRule[] = [];

    setAlerts((prev) => {
      let changed = false;
      const next = prev.map((rule) => {
        if (!rule.armed) return rule;
        const series = liveDataset.prices[rule.pair];
        if (!series || series.length === 0) return rule;
        const spot = series[series.length - 1];
        const hit =
          (rule.condition === 'ABOVE' && spot >= rule.targetPrice) ||
          (rule.condition === 'BELOW' && spot <= rule.targetPrice);
        if (!hit) return rule;

        changed = true;
        const stamp = new Date().toISOString().slice(11, 19) + ' UTC';
        const updated: PriceAlertRule = { ...rule, armed: false, triggeredAt: stamp };
        triggeredNow.push(updated);
        return updated;
      });
      return changed ? next : prev;
    });

    if (triggeredNow.length > 0) {
      const first = triggeredNow[0];
      const msg = `Price Alert: ${first.pair} crossed ${first.condition.toLowerCase()} ${formatPrice(first.targetPrice, first.pair)}${first.note ? ` — ${first.note}` : ''}`;
      if (soundEnabled) playDeskAlertChime('alert');
      setLastChimeAt(first.triggeredAt ?? '');
      firedRef.current(msg);
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification('Aitken Trade Price Alert', { body: msg });
        } catch {
          // ignore notification error in sandboxed iframes
        }
      }
    }
  }, [liveDataset, soundEnabled, alerts.length]);

  const applyQuickOffset = (pips: number) => {
    const spec = PAIR_SPECS[newPair];
    const spot = currentSpotByPair[newPair];
    const val = Number((spot + pips * spec.pipSize).toFixed(spec.decimals));
    setCondition(pips >= 0 ? 'ABOVE' : 'BELOW');
    setTargetInput(val.toFixed(spec.decimals));
  };

  const handleAddAlert = () => {
    const spec = PAIR_SPECS[newPair];
    const parsed = Number(targetInput);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      const spot = currentSpotByPair[newPair];
      const fallback = Number((spot + (condition === 'ABOVE' ? 20 : -20) * spec.pipSize).toFixed(spec.decimals));
      setTargetInput(fallback.toFixed(spec.decimals));
      return;
    }
    const rule: PriceAlertRule = {
      id: `pa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      pair: newPair,
      condition,
      targetPrice: Number(parsed.toFixed(spec.decimals)),
      note: noteInput.trim().slice(0, 60),
      armed: true,
      triggeredAt: null,
    };
    setAlerts((prev) => [rule, ...prev.slice(0, 19)]);
    setTargetInput('');
    setNoteInput('');
    firedRef.current(
      `Alert armed: ${rule.pair} ${rule.condition.toLowerCase()} ${formatPrice(rule.targetPrice, rule.pair)}`,
    );
  };

  const utcHour = nowUtc.getUTCHours() + nowUtc.getUTCMinutes() / 60;
  const eatTime = new Date(nowUtc.getTime() + 3 * 3600_000).toISOString().slice(11, 16);
  const utcTime = nowUtc.toISOString().slice(11, 16);
  const utcPct = (utcHour / 24) * 100;
  const utcDay = nowUtc.getUTCDay();
  const isFxWeekend = utcDay === 6 || (utcDay === 5 && utcHour >= 22) || (utcDay === 0 && utcHour < 22);
  const londonOpen = !isFxWeekend && utcHour >= 8 && utcHour < 17;
  const nyOpen = !isFxWeekend && utcHour >= 13 && utcHour < 22;

  // Daily risk discipline calculation (today UTC realized + paper PnL vs 2% cap)
  const todayIso = nowUtc.toISOString().slice(0, 10);
  const todayJournalPnl = journalEntries
    .filter((e) => e.tradeDate.startsWith(todayIso))
    .reduce((s, e) => s + e.pnl, 0);
  const todayPaperPnl = paperTrades.slice(0, 8).reduce((s, t) => s + t.pnl, 0);
  const dailyLossCap = Math.max(10, defaultBalance * 0.02);
  const usedDrawdown = Math.max(0, -(todayJournalPnl < 0 ? todayJournalPnl : 0));
  const ddPct = Math.min(100, Math.round((usedDrawdown / dailyLossCap) * 100));

  const checklist = [
    {
      label: isFxWeekend ? 'FX market closed (weekend)' : londonOpen && nyOpen ? 'Peak London–NY overlap open' : 'Active FX session',
      ok: !isFxWeekend,
    },
    {
      label: signalAlert.newsPaused ? 'High-impact news pause active' : 'No high-impact news in next 2h',
      ok: !signalAlert.newsPaused,
    },
    {
      label: signalAlert.dataSource === 'LIVE' ? 'Real live market feed synced' : 'Using fallback quotes — click Refresh',
      ok: signalAlert.dataSource === 'LIVE',
    },
    {
      label: signalAlert.action !== 'WAIT' ? `${signalAlert.action} consensus (${Math.max(signalAlert.buyVotes, signalAlert.sellVotes)}/${signalAlert.totalVotes} aligned)` : 'Models mixed — wait for alignment',
      ok: signalAlert.action !== 'WAIT',
    },
  ];

  const armedCount = alerts.filter((a) => a.armed).length;

  return (
    <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left: Real Price Alerts & Desk Bell */}
      <div className="xl:col-span-7 rounded-lg border border-stone-200 dark:border-white/10 theme-surface p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-200 dark:border-white/10">
          <div>
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              Price Alerts &amp; Desk Bell
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
              {armedCount} armed · Fires automatically when live price crosses your level
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                playDeskAlertChime('alert');
                setLastChimeAt(new Date().toISOString().slice(11, 19) + ' UTC');
              }}
              className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-stone-200 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/5 whitespace-nowrap"
            >
              Test Bell
            </button>
            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              aria-label={soundEnabled ? 'Mute alert chime' : 'Enable alert chime'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                soundEnabled
                  ? 'border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                  : 'border-stone-200 dark:border-white/15 text-stone-500 dark:text-stone-400'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>{soundEnabled ? 'Sound On' : 'Muted'}</span>
            </button>
          </div>
        </div>

        {/* New alert row */}
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <select
              aria-label="Alert pair"
              value={newPair}
              onChange={(e) => {
                setNewPair(e.target.value as ForexPair);
                setTargetInput('');
              }}
              className="sm:col-span-3 px-2.5 py-2 text-xs font-mono rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100"
            >
              {ALL_PAIRS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
            <select
              aria-label="Alert condition"
              value={condition}
              onChange={(e) => setCondition(e.target.value as 'ABOVE' | 'BELOW')}
              className="sm:col-span-3 px-2.5 py-2 text-xs font-medium rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100"
            >
              <option value="ABOVE">Crosses above</option>
              <option value="BELOW">Crosses below</option>
            </select>
            <input
              type="number"
              step="any"
              aria-label="Target price"
              placeholder={formatPrice(currentSpotByPair[newPair], newPair)}
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
              className="sm:col-span-3 px-2.5 py-2 text-xs font-mono tabular-nums rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100 placeholder:text-stone-400"
            />
            <button
              type="button"
              onClick={handleAddAlert}
              className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md bg-amber-500 hover:bg-amber-400 text-stone-950 transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Alert</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-stone-500 dark:text-stone-400 mr-1">
                Spot <span className="font-mono tabular-nums text-stone-800 dark:text-stone-200">{formatPrice(currentSpotByPair[newPair], newPair)}</span>
              </span>
              {[-30, -15, 15, 30].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => applyQuickOffset(p)}
                  className="px-2 py-0.5 font-mono rounded border border-stone-200 dark:border-white/15 text-stone-600 dark:text-stone-300 hover:border-amber-500/60 hover:text-amber-600 dark:hover:text-amber-400 transition-colors"
                >
                  {p > 0 ? `+${p}p` : `${p}p`}
                </button>
              ))}
            </div>
            <input
              type="text"
              aria-label="Alert note"
              placeholder="Optional note (e.g. Breakout level)"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              className="w-full sm:w-52 px-2.5 py-1 text-[11px] rounded border border-stone-200 dark:border-white/10 bg-transparent text-stone-700 dark:text-stone-300 placeholder:text-stone-400"
            />
          </div>
        </div>

        {/* Alert list */}
        <div className="divide-y divide-stone-200 dark:divide-white/10 pt-1">
          {alerts.length === 0 ? (
            <div className="py-5 text-xs text-stone-500 dark:text-stone-400 flex items-center gap-2">
              <BellOff className="w-4 h-4 shrink-0 opacity-60" />
              <span>No price alerts yet. Tap a quick offset (+15p / -15p) and click Add Alert to get notified automatically.</span>
            </div>
          ) : (
            alerts.map((a) => {
              const spot = currentSpotByPair[a.pair];
              const distPips = (a.targetPrice - spot) / PAIR_SPECS[a.pair].pipSize;
              return (
                <div key={a.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Bell
                      className={`w-3.5 h-3.5 shrink-0 ${
                        a.armed ? 'text-amber-500' : 'text-emerald-500'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-semibold text-stone-900 dark:text-stone-100">
                          {a.pair}
                        </span>
                        <span className="text-stone-500 dark:text-stone-400">
                          {a.condition === 'ABOVE' ? 'above' : 'below'}
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-stone-900 dark:text-stone-100">
                          {formatPrice(a.targetPrice, a.pair)}
                        </span>
                        {a.note && (
                          <span className="text-stone-500 dark:text-stone-400 truncate max-w-[160px]">
                            · {a.note}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400 mt-0.5">
                        {a.armed
                          ? `Armed · ${distPips >= 0 ? '+' : ''}${distPips.toFixed(1)}p away`
                          : `Triggered at ${a.triggeredAt ?? 'now'}`}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!a.armed && (
                      <button
                        type="button"
                        onClick={() =>
                          setAlerts((prev) =>
                            prev.map((x) => (x.id === a.id ? { ...x, armed: true, triggeredAt: null } : x)),
                          )
                        }
                        title="Re-arm alert"
                        aria-label="Re-arm alert"
                        className="p-1.5 text-stone-500 hover:text-emerald-500 transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setAlerts((prev) => prev.filter((x) => x.id !== a.id))}
                      title="Delete alert"
                      aria-label="Delete alert"
                      className="p-1.5 text-stone-500 hover:text-rose-500 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {lastChimeAt && (
          <div className="text-[11px] text-stone-500 dark:text-stone-400 font-mono">
            Last bell chime: {lastChimeAt}
          </div>
        )}
      </div>

      {/* Right: Live 24h FX Session Timeline + Pre-Trade Readiness */}
      <div className="xl:col-span-5 rounded-lg border border-stone-200 dark:border-white/10 theme-surface p-5 sm:p-6 space-y-5">
        <div className="flex items-baseline justify-between gap-2 pb-3 border-b border-stone-200 dark:border-white/10">
          <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
            Session Clock &amp; Readiness
          </h2>
          <span className="font-mono text-xs tabular-nums text-stone-600 dark:text-stone-300">
            EAT {eatTime} · UTC {utcTime}
          </span>
        </div>

        {/* 24-hour visual FX session timeline */}
        <div className="space-y-2.5">
          {SESSION_BANDS.map((s) => {
            const wraps = s.start > s.end;
            const active = !isFxWeekend && (wraps ? utcHour >= s.start || utcHour < s.end : utcHour >= s.start && utcHour < s.end);
            return (
              <div key={s.id} className="grid grid-cols-[68px_1fr] items-center gap-3 text-[11px]">
                <span className={active ? 'font-semibold text-stone-900 dark:text-stone-100' : 'text-stone-500 dark:text-stone-400'}>
                  {s.label}
                </span>
                <div className="relative h-2.5 rounded-sm bg-stone-200/70 dark:bg-white/10 overflow-hidden">
                  {wraps ? (
                    <>
                      <div
                        className={`absolute inset-y-0 ${s.color}`}
                        style={{ left: `${(s.start / 24) * 100}%`, right: '0%' }}
                      />
                      <div
                        className={`absolute inset-y-0 ${s.color}`}
                        style={{ left: '0%', width: `${(s.end / 24) * 100}%` }}
                      />
                    </>
                  ) : (
                    <div
                      className={`absolute inset-y-0 ${s.color}`}
                      style={{
                        left: `${(s.start / 24) * 100}%`,
                        width: `${((s.end - s.start) / 24) * 100}%`,
                      }}
                    />
                  )}
                  <div
                    className="absolute inset-y-0 w-0.5 bg-stone-900 dark:bg-amber-300"
                    style={{ left: `${utcPct}%` }}
                    title={`Now: ${utcTime} UTC`}
                  />
                </div>
              </div>
            );
          })}
          <div className="flex justify-between text-[10px] font-mono text-stone-400 pl-[80px]">
            <span>00:00</span>
            <span>06:00</span>
            <span>12:00</span>
            <span>18:00</span>
            <span>24:00 UTC</span>
          </div>
        </div>

        {/* 4-point Pre-Trade Discipline Checklist */}
        <div className="pt-4 border-t border-stone-200 dark:border-white/10 space-y-2">
          <div className="text-xs font-semibold text-stone-800 dark:text-stone-200">
            Pre-Trade Check
          </div>
          <div className="space-y-1.5">
            {checklist.map((item) => (
              <div key={item.label} className="flex items-center justify-between gap-2 text-xs">
                <span className="text-stone-700 dark:text-stone-300">{item.label}</span>
                <span
                  className={`inline-flex items-center gap-1 font-mono text-[11px] font-medium shrink-0 ${
                    item.ok
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {item.ok && <Check className="w-3 h-3" />}
                  {item.ok ? 'Pass' : 'Caution'}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Daily 2% Loss Limit Guard */}
        <div className="pt-4 border-t border-stone-200 dark:border-white/10 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-stone-800 dark:text-stone-200">
              Daily Loss Limit (2%)
            </span>
            <span className="font-mono tabular-nums text-stone-600 dark:text-stone-300">
              {formatMoney(usedDrawdown, baseCurrency)} / {formatMoney(dailyLossCap, baseCurrency)}
            </span>
          </div>
          <div className="h-2 rounded-sm bg-stone-200/70 dark:bg-white/10 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                ddPct >= 80 ? 'bg-rose-500' : ddPct >= 40 ? 'bg-amber-500' : 'bg-emerald-500'
              }`}
              style={{ width: `${Math.max(2, ddPct)}%` }}
            />
          </div>
          <div className="text-[11px] text-stone-500 dark:text-stone-400 font-mono tabular-nums">
            Recent paper P&amp;L: {formatMoney(todayPaperPnl, baseCurrency, true)} · Stop trading if limit hits 100%
          </div>
        </div>
      </div>
    </section>
  );
}
