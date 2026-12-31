import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  Bell,
  BellRing,
  ChevronDown,
  ChevronUp,
  Clock,
  MessageSquare,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Timer,
  TrendingUp,
  Volume2,
  X,
} from 'lucide-react';
import type { ForexPair } from '../types/trading';
import { formatPrice } from '../lib/forexMath';
import type { ScalpInterval } from '../lib/liveMarket';
import type { ScalpSignalResult } from '../lib/scalpEngine';
import { evaluateEntryShield, formatCountdown } from '../lib/entryShield';
import { VOL_LIQ_PLAYBOOK } from '../lib/volatilityLiquidity';
import { playDeskAlertChime } from '../lib/audioAlerts';

interface EntryShieldPanelProps {
  pair: ForexPair;
  interval: ScalpInterval;
  signal: ScalpSignalResult;
  matrixSignals: Partial<Record<ScalpInterval, ScalpSignalResult>>;
  marketClosed: boolean;
  liveSpreadPips?: number | null;
}

interface AlertPrefs {
  bellEnabled: boolean;
  popupEnabled: boolean;
  smsEnabled: boolean;
  smsPhone: string;
}

const LS_COOLDOWN_KEY = 'aitken_loss_cooldown_until_v1';
const LS_ALERT_PREFS_KEY = 'aitken_shield_alert_prefs_v1';
const HOLD_TARGET_SECONDS = 60;

function readSavedCooldown(): number {
  try {
    const raw = localStorage.getItem(LS_COOLDOWN_KEY);
    const num = raw ? Number(raw) : 0;
    return Number.isFinite(num) && num > Date.now() ? num : 0;
  } catch {
    return 0;
  }
}

function readAlertPrefs(): AlertPrefs {
  try {
    const raw = localStorage.getItem(LS_ALERT_PREFS_KEY);
    if (!raw) {
      return { bellEnabled: true, popupEnabled: true, smsEnabled: false, smsPhone: '' };
    }
    const p = JSON.parse(raw) as Partial<AlertPrefs>;
    return {
      bellEnabled: p.bellEnabled !== false,
      popupEnabled: p.popupEnabled !== false,
      smsEnabled: Boolean(p.smsEnabled),
      smsPhone: typeof p.smsPhone === 'string' ? p.smsPhone : '',
    };
  } catch {
    return { bellEnabled: true, popupEnabled: true, smsEnabled: false, smsPhone: '' };
  }
}

const CLOSE_WINDOW_SCHEDULE: Array<{ id: ScalpInterval; label: string; window: string }> = [
  { id: '1m', label: '1m', window: 'up to ~20s' },
  { id: '5m', label: '5m', window: 'up to ~45s' },
  { id: '15m', label: '15m', window: 'up to ~2m 15s' },
  { id: '1h', label: '1h', window: 'up to ~9 min' },
  { id: '4h', label: '4h', window: 'up to ~10 min' },
  { id: '1d', label: '1D', window: 'up to ~2h 24m' },
  { id: '1wk', label: '1W', window: 'up to ~16h 48m' },
  { id: '1mo', label: '1M', window: 'up to ~3 days' },
];

function getCloseWindowEntry(interval: ScalpInterval) {
  return CLOSE_WINDOW_SCHEDULE.find((e) => e.id === interval) ?? CLOSE_WINDOW_SCHEDULE[2];
}

function getCloseWindowSummary(interval: ScalpInterval): string {
  return getCloseWindowEntry(interval).window;
}

async function firePhoneNotification(title: string, body: string): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return false;
  if (Notification.permission !== 'granted') return false;
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          tag: 'aitken-entry-confirmed',
          renotify: true,
        } as NotificationOptions);
        return true;
      }
    }
    new Notification(title, { body, tag: 'aitken-entry-confirmed' });
    return true;
  } catch {
    return false;
  }
}

export function EntryShieldPanel({
  pair,
  interval,
  signal,
  matrixSignals,
  marketClosed,
  liveSpreadPips,
}: EntryShieldPanelProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [cooldownUntilMs, setCooldownUntilMs] = useState<number>(() => readSavedCooldown());
  const [prefs, setPrefs] = useState<AlertPrefs>(() => readAlertPrefs());
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  );
  const [smsGateway, setSmsGateway] = useState<{ configured: boolean; provider: string | null } | null>(null);
  const [greenToast, setGreenToast] = useState<{
    title: string;
    body: string;
    at: string;
    interval: ScalpInterval;
    isTest?: boolean;
  } | null>(null);
  const [smsFeedback, setSmsFeedback] = useState<string>('');
  const [showAlertControls, setShowAlertControls] = useState(false);
  const [showVolLiqGuide, setShowVolLiqGuide] = useState(false);

  const lastAlertKeyRef = useRef<string>('');
  const candleCloseLeftRef = useRef<number>(0);
  const stableRef = useRef<{ key: string; sinceMs: number }>({
    key: `${pair}|${interval}|${signal.action}`,
    sinceMs: Date.now(),
  });
  const sigKey = `${pair}|${interval}|${signal.action}`;
  if (stableRef.current.key !== sigKey) {
    stableRef.current = { key: sigKey, sinceMs: Date.now() };
  }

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

  useEffect(() => {
    try {
      localStorage.setItem(LS_ALERT_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore storage errors
    }
  }, [prefs]);

  useEffect(() => {
    let active = true;
    fetch('/api/sms-status', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { configured?: boolean; provider?: string | null } | null) => {
        if (!active || !data) return;
        setSmsGateway({ configured: Boolean(data.configured), provider: data.provider ?? null });
      })
      .catch(() => {
        if (active) setSmsGateway({ configured: false, provider: null });
      });
    return () => {
      active = false;
    };
  }, []);

  const stabilitySeconds = Math.max(0, Math.floor((nowMs - stableRef.current.sinceMs) / 1000));
  const cooldownSecondsLeft = Math.max(0, Math.ceil((cooldownUntilMs - nowMs) / 1000));

  const startCooldown = (minutes: number) => {
    const until = Date.now() + minutes * 60_000;
    setCooldownUntilMs(until);
    try {
      localStorage.setItem(LS_COOLDOWN_KEY, String(until));
    } catch {
      // ignore storage errors
    }
  };

  const clearCooldown = () => {
    setCooldownUntilMs(0);
    try {
      localStorage.removeItem(LS_COOLDOWN_KEY);
    } catch {
      // ignore storage errors
    }
  };

  const shield = useMemo(
    () =>
      evaluateEntryShield({
        pair,
        interval,
        signal,
        matrixSignals,
        nowMs,
        marketClosed,
        stabilitySeconds,
        requiredStabilitySeconds: HOLD_TARGET_SECONDS,
        cooldownSecondsLeft,
        liveSpreadPips,
      }),
    [pair, interval, signal, matrixSignals, nowMs, marketClosed, stabilitySeconds, cooldownSecondsLeft, liveSpreadPips],
  );
  candleCloseLeftRef.current = shield.candleCloseSecondsLeft;

  const sendSmsAlert = useCallback(
    async (phone: string, message: string, isTest: boolean) => {
      const clean = phone.trim();
      if (!clean) {
        if (isTest) setSmsFeedback('Enter your phone number (e.g. +2547XXXXXXXX) first.');
        return;
      }
      if (!smsGateway?.configured) {
        setSmsFeedback('Auto SMS needs Africa\'s Talking or Twilio keys in Secrets.');
        return;
      }
      try {
        const res = await fetch('/api/sms-alert', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ to: clean, message }),
        });
        const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
        if (res.ok && data?.ok) {
          setSmsFeedback(`SMS sent (${new Date().toTimeString().slice(0, 5)}).`);
        } else {
          setSmsFeedback(data?.error || 'SMS send failed.');
        }
      } catch {
        setSmsFeedback('Network error while sending SMS.');
      }
    },
    [smsGateway],
  );

  const triggerConfirmedAlerts = useCallback(
    (isTest: boolean) => {
      const winEntry = getCloseWindowEntry(interval);
      const closesIn = formatCountdown(candleCloseLeftRef.current);
      const actionLabel = signal.action === 'WAIT' && isTest ? 'Sample BUY' : signal.action;
      const title = isTest
        ? `TEST · GREEN ENTRY ${pair} (${winEntry.label})`
        : `GREEN ENTRY · ${signal.action} ${pair} (${winEntry.label})`;
      const body = `${actionLabel} @ ${formatPrice(signal.entryPrice, pair)} | SL ${formatPrice(signal.stopLoss, pair)} | TP ${formatPrice(signal.takeProfit, pair)} | Green window (${winEntry.label}: ${winEntry.window}, closes in ${closesIn})`;
      const at = new Date().toTimeString().slice(0, 8);

      setGreenToast({ title, body, at, interval, isTest });

      if (prefs.bellEnabled) {
        playDeskAlertChime('confirmed');
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try {
            navigator.vibrate([180, 90, 180, 90, 260]);
          } catch {
            // ignore vibrate denial
          }
        }
      }

      if (prefs.popupEnabled) {
        void firePhoneNotification(title, body);
      }

      if (prefs.smsEnabled && prefs.smsPhone.trim()) {
        void sendSmsAlert(prefs.smsPhone, `Aitken Trade: ${title}. ${body}`, isTest);
      }
    },
    [pair, interval, signal, prefs, sendSmsAlert],
  );

  // Fire alerts automatically once per green candle window (never spams repeatedly on the same bar)
  useEffect(() => {
    if (shield.verdict !== 'CONFIRMED') return;
    const candleBucket = Math.floor(nowMs / (shield.candleDurationSeconds * 1000));
    const alertKey = `${pair}|${interval}|${signal.action}|${candleBucket}`;
    if (lastAlertKeyRef.current === alertKey) return;
    lastAlertKeyRef.current = alertKey;
    triggerConfirmedAlerts(false);
  }, [shield.verdict, shield.candleDurationSeconds, nowMs, pair, interval, signal.action, triggerConfirmedAlerts]);

  const requestPhonePermission = async () => {
    if (typeof Notification === 'undefined') {
      setNotifPerm('unsupported');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      setNotifPerm(perm);
      if (perm === 'granted') {
        setPrefs((p) => ({ ...p, popupEnabled: true }));
      }
    } catch {
      // ignore permission errors
    }
  };

  const verdictStyle =
    shield.verdict === 'CONFIRMED'
      ? 'border-emerald-500/40 bg-emerald-500/[0.08] text-emerald-900 dark:text-emerald-100'
      : shield.verdict === 'CAUTION'
        ? 'border-amber-500/40 bg-amber-500/[0.08] text-amber-900 dark:text-amber-100'
        : 'border-rose-500/40 bg-rose-500/[0.08] text-rose-900 dark:text-rose-100';

  const VerdictIcon =
    shield.verdict === 'CONFIRMED'
      ? ShieldCheck
      : shield.verdict === 'CAUTION'
        ? ShieldAlert
        : AlertOctagon;

  const iconColor =
    shield.verdict === 'CONFIRMED'
      ? 'text-emerald-600 dark:text-emerald-400'
      : shield.verdict === 'CAUTION'
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-rose-600 dark:text-rose-400';

  const holdPct = Math.min(100, Math.round((stabilitySeconds / HOLD_TARGET_SECONDS) * 100));
  const activeWindow = getCloseWindowEntry(interval);
  const smsDraftHref = `sms:${prefs.smsPhone.replace(/[^\d+]/g, '')}?&body=${encodeURIComponent(
    `Aitken Trade ${pair} (${activeWindow.label}): ${signal.action} @ ${formatPrice(signal.entryPrice, pair)} | SL ${formatPrice(signal.stopLoss, pair)} | TP ${formatPrice(signal.takeProfit, pair)} | Green window (${activeWindow.label}: ${activeWindow.window})`,
  )}`;

  return (
    <div className="rounded-lg border border-stone-200 dark:border-white/10 bg-stone-50/70 dark:bg-black/25 p-3.5 sm:p-4 space-y-3">
      {/* Live In-App Green Entry Toast Banner */}
      {greenToast && (
        <div className="rounded-md border border-emerald-500 bg-emerald-600 text-white px-3.5 py-2.5 flex items-start justify-between gap-3 shadow-sm">
          <div className="flex items-start gap-2.5 min-w-0">
            <BellRing className="w-4 h-4 mt-0.5 shrink-0 animate-pulse" />
            <div className="min-w-0">
              <div className="text-xs font-mono font-bold tracking-wide">
                {greenToast.title} · {greenToast.at}
              </div>
              <p className="text-[11px] opacity-95 mt-0.5 font-mono">{greenToast.body}</p>
              <p className="text-[10px] font-mono leading-relaxed mt-1 opacity-90">
                {CLOSE_WINDOW_SCHEDULE.map((item, idx) => (
                  <span key={item.id}>
                    {idx > 0 && <span className="opacity-65"> · </span>}
                    <span
                      className={
                        item.id === greenToast.interval
                          ? 'font-bold bg-white/25 px-1 py-0.5 rounded text-white'
                          : 'opacity-85'
                      }
                    >
                      {item.label}: {item.window}
                    </span>
                  </span>
                ))}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setGreenToast(null)}
            aria-label="Dismiss entry alert"
            className="p-0.5 rounded hover:bg-white/15 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Verdict Header */}
      <div className={`rounded-md border px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${verdictStyle}`}>
        <div className="flex items-start gap-2.5 min-w-0">
          <VerdictIcon className={`w-4 h-4 mt-0.5 shrink-0 ${iconColor}`} />
          <div className="min-w-0">
            <div className="text-xs font-mono font-bold tracking-wide">
              {shield.verdictTitle} · {pair} ({activeWindow.label})
            </div>
            <p className="text-[11px] opacity-90 mt-0.5">{shield.verdictReason}</p>
            <p className="text-[10px] font-mono opacity-85 mt-1 leading-relaxed">
              <span className="font-semibold">
                Green window ({activeWindow.label}): {getCloseWindowSummary(interval)}
              </span>
              <span className="opacity-70"> (closes early if price stretches or votes flip)</span>
            </p>
            <p className="text-[10px] font-mono leading-relaxed mt-0.5 opacity-80">
              {CLOSE_WINDOW_SCHEDULE.map((item, idx) => (
                <span key={item.id}>
                  {idx > 0 && <span className="opacity-55"> · </span>}
                  <span
                    className={
                      item.id === interval
                        ? 'font-bold bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 px-1 py-0.5 rounded'
                        : 'opacity-75'
                    }
                  >
                    {item.label}: {item.window}
                  </span>
                </span>
              ))}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0 font-mono text-xs tabular-nums">
          <div className="text-right">
            <div className="text-[9px] uppercase opacity-70">Candle closes</div>
            <div className="font-bold">{formatCountdown(shield.candleCloseSecondsLeft)}</div>
          </div>
          <div className="text-right">
            <div className="text-[9px] uppercase opacity-70">Signal hold</div>
            <div className="font-bold">
              {Math.min(stabilitySeconds, HOLD_TARGET_SECONDS)}s/{HOLD_TARGET_SECONDS}s
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowAlertControls((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-current/25 bg-white/40 dark:bg-black/25 text-[11px] font-semibold hover:bg-white/70 dark:hover:bg-black/40"
          >
            <Bell className="w-3.5 h-3.5" />
            <span>Alerts</span>
          </button>
        </div>
      </div>

      {/* Expandable Green-Entry Notification Controls (Bell / Phone Popup / In-App / SMS) */}
      {showAlertControls && (
        <div className="rounded-md border border-stone-200 dark:border-white/10 bg-white dark:bg-black/35 p-3 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-stone-800 dark:text-stone-100">
              Notify Me When Bar Turns Green (once per candle)
            </span>
            <button
              type="button"
              onClick={() => triggerConfirmedAlerts(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Test Bell &amp; Popup</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
            {/* Bell & Vibration */}
            <label className="flex items-center justify-between gap-2 rounded border border-stone-200 dark:border-white/10 px-2.5 py-2 cursor-pointer">
              <span className="inline-flex items-center gap-1.5 font-medium text-stone-700 dark:text-stone-200">
                <BellRing className="w-3.5 h-3.5 text-amber-500" />
                Bell Ring &amp; Vibrate
              </span>
              <input
                type="checkbox"
                checked={prefs.bellEnabled}
                onChange={(e) => setPrefs((p) => ({ ...p, bellEnabled: e.target.checked }))}
                className="accent-emerald-500"
              />
            </label>

            {/* Phone / Browser Popup */}
            <div className="flex items-center justify-between gap-2 rounded border border-stone-200 dark:border-white/10 px-2.5 py-2">
              <span className="inline-flex items-center gap-1.5 font-medium text-stone-700 dark:text-stone-200">
                <Smartphone className="w-3.5 h-3.5 text-teal-500" />
                Phone Popup
              </span>
              {notifPerm === 'granted' ? (
                <input
                  type="checkbox"
                  checked={prefs.popupEnabled}
                  onChange={(e) => setPrefs((p) => ({ ...p, popupEnabled: e.target.checked }))}
                  aria-label="Enable phone popup notification"
                  className="accent-emerald-500"
                />
              ) : notifPerm === 'denied' ? (
                <span className="text-[10px] font-mono text-rose-500">Blocked</span>
              ) : notifPerm === 'unsupported' ? (
                <span className="text-[10px] font-mono text-stone-400">N/A</span>
              ) : (
                <button
                  type="button"
                  onClick={() => void requestPhonePermission()}
                  className="px-2 py-0.5 text-[10px] font-semibold rounded bg-teal-600 hover:bg-teal-500 text-white"
                >
                  Allow
                </button>
              )}
            </div>

            {/* SMS Toggle */}
            <label className="flex items-center justify-between gap-2 rounded border border-stone-200 dark:border-white/10 px-2.5 py-2 cursor-pointer">
              <span className="inline-flex items-center gap-1.5 font-medium text-stone-700 dark:text-stone-200">
                <MessageSquare className="w-3.5 h-3.5 text-emerald-500" />
                SMS Alert
              </span>
              <input
                type="checkbox"
                checked={prefs.smsEnabled}
                onChange={(e) => setPrefs((p) => ({ ...p, smsEnabled: e.target.checked }))}
                className="accent-emerald-500"
              />
            </label>
          </div>

          {prefs.smsEnabled && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
              <input
                type="tel"
                value={prefs.smsPhone}
                onChange={(e) => setPrefs((p) => ({ ...p, smsPhone: e.target.value }))}
                placeholder="+2547XXXXXXXX"
                aria-label="Phone number for SMS alerts"
                className="w-full sm:w-52 px-2.5 py-1.5 text-xs font-mono rounded border border-stone-300 dark:border-white/15 bg-white dark:bg-black/40 text-stone-900 dark:text-stone-100"
              />
              <a
                href={smsDraftHref}
                className="inline-flex items-center justify-center px-2.5 py-1.5 text-[11px] font-semibold rounded border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 whitespace-nowrap"
              >
                Open SMS Draft
              </a>
              <span className="text-[10px] text-stone-500 dark:text-stone-400">
                {smsGateway?.configured
                  ? `Auto SMS ready (${smsGateway.provider}).`
                  : 'Auto SMS requires Africa\'s Talking or Twilio keys in Secrets.'}
              </span>
            </div>
          )}

          {smsFeedback && (
            <div className="text-[10px] font-mono text-amber-700 dark:text-amber-300">
              {smsFeedback}
            </div>
          )}
        </div>
      )}

      {/* 4 Anti-Loss Counters Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 text-[11px]">
        {/* 1. Candle Close & Stability Timer */}
        <div className="rounded-md border border-stone-200 dark:border-white/10 bg-white/80 dark:bg-black/30 p-2.5 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1 font-semibold text-stone-700 dark:text-stone-200">
              <Timer className="w-3.5 h-3.5 text-amber-500" />
              Anti-Repaint Timer
            </span>
            <span
              className={`font-mono text-[10px] font-bold ${
                shield.inCloseWindow ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {shield.inCloseWindow ? 'CLOSE WINDOW' : 'FORMING'}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-stone-200 dark:bg-white/10 overflow-hidden">
            <div
              className={`h-full transition-all ${holdPct >= 100 ? 'bg-emerald-500' : 'bg-amber-500'}`}
              style={{ width: `${holdPct}%` }}
            />
          </div>
          <p className="text-[10px] text-stone-500 dark:text-stone-400">
            Wait until the candle closes + holds {HOLD_TARGET_SECONDS}s so mid-bar spikes don&apos;t flip you into a loss.
          </p>
        </div>

        {/* 2. Higher-Timeframe Conflict Trap Detector */}
        <div className="rounded-md border border-stone-200 dark:border-white/10 bg-white/80 dark:bg-black/30 p-2.5 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1 font-semibold text-stone-700 dark:text-stone-200">
              <TrendingUp className="w-3.5 h-3.5 text-teal-500" />
              HTF Trend Filter
            </span>
            <span
              className={`font-mono text-[10px] font-bold ${
                shield.htf.status === 'ALIGNED'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : shield.htf.status === 'COUNTER_TREND'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {shield.htf.status === 'COUNTER_TREND' ? 'TRAP!' : shield.htf.status}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
            {shield.htf.anchors.map((a) => (
              <span
                key={a.interval}
                className={`px-1.5 py-0.5 rounded border ${
                  a.action === 'BUY'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : a.action === 'SELL'
                      ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                      : 'border-stone-300 dark:border-white/10 text-stone-500 dark:text-stone-400'
                }`}
              >
                {a.interval.toUpperCase()} {a.action ?? '—'}
              </span>
            ))}
          </div>
          <p className="text-[10px] text-stone-500 dark:text-stone-400">{shield.htf.summary}</p>
        </div>

        {/* 3. Smarter Pending Entry (Anti-Chase) */}
        <div className="rounded-md border border-stone-200 dark:border-white/10 bg-white/80 dark:bg-black/30 p-2.5 space-y-1">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-stone-700 dark:text-stone-200">
              Anti-Chase Entry
            </span>
            <span
              className={`font-mono text-[10px] font-bold ${
                shield.isChasing ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {shield.isChasing ? `CHASING (${shield.stretchAtr}× ATR)` : 'FAIR ZONE'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 font-mono text-[10px] tabular-nums text-stone-600 dark:text-stone-300">
            <span>Limit pullback ({shield.planDirection}):</span>
            <span className="text-right font-semibold text-stone-900 dark:text-stone-100">
              {formatPrice(shield.pullbackLimitPrice, pair)}
            </span>
            <span>Breakout stop ({shield.planDirection}):</span>
            <span className="text-right font-semibold text-stone-900 dark:text-stone-100">
              {formatPrice(shield.confirmStopPrice, pair)}
            </span>
            <span>Move SL to BE ({shield.planDirection}):</span>
            <span className="text-right font-semibold text-teal-600 dark:text-teal-400">
              {formatPrice(shield.breakEvenPrice, pair)}
            </span>
          </div>
          <p className="text-[10px] text-stone-500 dark:text-stone-400">
            {shield.isHtfGuided ? `Aligned to HTF ${shield.planDirection}. ` : ''}Time-stop: exit if stalled after <strong>{shield.timeStopLabel}</strong>.
          </p>
        </div>

        {/* 4. Session Spread Guard + Revenge-Trade Cooldown */}
        <div className="rounded-md border border-stone-200 dark:border-white/10 bg-white/80 dark:bg-black/30 p-2.5 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1 font-semibold text-stone-700 dark:text-stone-200">
              <Clock className="w-3.5 h-3.5 text-rose-500" />
              Session &amp; Cooldown
            </span>
            <span
              className={`font-mono text-[10px] font-bold ${
                shield.session.quality === 'BEST'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : shield.session.quality === 'GOOD'
                    ? 'text-teal-600 dark:text-teal-400'
                    : shield.session.quality === 'TRAP'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {shield.session.quality}
            </span>
          </div>
          <div className="text-[10px] text-stone-600 dark:text-stone-300">
            <strong>{shield.session.label}</strong> ({shield.session.eatWindow})
          </div>
          {cooldownSecondsLeft > 0 ? (
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="font-mono text-[11px] font-bold text-rose-600 dark:text-rose-400">
                LOCKED · {formatCountdown(cooldownSecondsLeft)}
              </span>
              <button
                type="button"
                onClick={clearCooldown}
                className="px-2 py-0.5 text-[10px] font-semibold rounded border border-stone-300 dark:border-white/15 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/10"
              >
                Reset
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1 pt-0.5">
              <span className="text-[9px] text-stone-500 mr-0.5">Took a loss?</span>
              {[15, 30, 60].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => startCooldown(m)}
                  className="px-1.5 py-0.5 text-[10px] font-mono rounded border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20"
                >
                  {m}m
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Volatility & Liquidity Trading Advisor */}
      {(() => {
        const reg = shield.regime;
        const badgeClass =
          reg.verdict === 'TRADE'
            ? 'bg-emerald-600 text-white'
            : reg.verdict === 'SELECTIVE'
              ? 'bg-teal-600 text-white'
              : reg.verdict === 'WAIT'
                ? 'bg-amber-500 text-stone-950'
                : 'bg-rose-600 text-white';
        const frameClass =
          reg.verdict === 'TRADE'
            ? 'border-emerald-500/35 bg-emerald-500/[0.06]'
            : reg.verdict === 'SELECTIVE'
              ? 'border-teal-500/35 bg-teal-500/[0.06]'
              : reg.verdict === 'WAIT'
                ? 'border-amber-500/35 bg-amber-500/[0.06]'
                : 'border-rose-500/35 bg-rose-500/[0.06]';
        const levelColor = (lvl: 'LOW' | 'NORMAL' | 'HIGH' | 'EXTREME', kind: 'vol' | 'liq') => {
          if (kind === 'liq') {
            return lvl === 'HIGH'
              ? 'text-emerald-700 dark:text-emerald-300'
              : lvl === 'NORMAL'
                ? 'text-teal-700 dark:text-teal-300'
                : 'text-rose-700 dark:text-rose-300';
          }
          return lvl === 'EXTREME'
            ? 'text-rose-700 dark:text-rose-300'
            : lvl === 'HIGH'
              ? 'text-amber-700 dark:text-amber-300'
              : lvl === 'NORMAL'
                ? 'text-emerald-700 dark:text-emerald-300'
                : 'text-stone-600 dark:text-stone-400';
        };
        return (
          <div className={`rounded-md border p-3 space-y-2 ${frameClass}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                  <Activity className="w-3.5 h-3.5 text-stone-700 dark:text-stone-200 shrink-0" />
                  <span className={`px-1.5 py-0.5 rounded font-bold text-[10px] leading-none ${badgeClass}`}>
                    {reg.verdict}
                  </span>
                  <span className="font-semibold text-stone-900 dark:text-stone-100">
                    {reg.regimeTag}
                  </span>
                  <span className="text-stone-400">·</span>
                  <span>
                    Vol:{' '}
                    <strong className={levelColor(reg.volatility, 'vol')}>
                      {reg.volatility}
                    </strong>{' '}
                    ({reg.volRatio.toFixed(2)}×, {reg.volPercentile}th pct)
                  </span>
                  <span className="text-stone-400">·</span>
                  <span>
                    Liq:{' '}
                    <strong className={levelColor(reg.liquidity, 'liq')}>
                      {reg.liquidity}
                    </strong>{' '}
                    ({reg.effectiveSpreadPips}p{reg.isLiveSpread ? ' live' : ' std'})
                  </span>
                </div>
                <p className="text-[11px] font-semibold text-stone-800 dark:text-stone-100">
                  {reg.headline}
                </p>
                <p className="text-[10px] text-stone-600 dark:text-stone-300 leading-relaxed">
                  {reg.reason} <strong>Entry:</strong> {reg.entryAdvice} <strong>Risk:</strong> {reg.stopAdvice}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0 text-[10px] font-mono tabular-nums">
                <div className="text-right">
                  <div className="text-[9px] uppercase text-stone-500">Playstyle / Size</div>
                  <div className="font-bold text-stone-900 dark:text-stone-100">
                    {reg.playstyle} · {reg.sizeHint}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowVolLiqGuide((v) => !v)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-stone-300 dark:border-white/15 bg-white/70 dark:bg-black/30 text-stone-700 dark:text-stone-200 hover:bg-white dark:hover:bg-black/50 font-sans font-semibold"
                >
                  <span>Rules</span>
                  {showVolLiqGuide ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
              </div>
            </div>

            {showVolLiqGuide && (
              <div className="pt-2 border-t border-stone-200/80 dark:border-white/10 overflow-x-auto">
                <table className="w-full text-left text-[10px] border-collapse">
                  <thead>
                    <tr className="text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10 font-mono">
                      <th className="py-1 pr-2">Volatility</th>
                      <th className="py-1 pr-2">Liquidity</th>
                      <th className="py-1 pr-2">Action</th>
                      <th className="py-1 pr-2">Size</th>
                      <th className="py-1">When to Use</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200/60 dark:divide-white/5">
                    {VOL_LIQ_PLAYBOOK.map((row) => (
                      <tr key={row.id} className="text-stone-700 dark:text-stone-200">
                        <td className="py-1.5 pr-2 font-mono whitespace-nowrap">{row.vol}</td>
                        <td className="py-1.5 pr-2 font-mono whitespace-nowrap">{row.liq}</td>
                        <td className="py-1.5 pr-2 whitespace-nowrap">
                          <span
                            className={`px-1.5 py-0.5 rounded font-mono font-bold text-[9px] ${
                              row.verdict === 'TRADE'
                                ? 'bg-emerald-600 text-white'
                                : row.verdict === 'SELECTIVE'
                                  ? 'bg-teal-600 text-white'
                                  : row.verdict === 'WAIT'
                                    ? 'bg-amber-500 text-stone-950'
                                    : 'bg-rose-600 text-white'
                            }`}
                          >
                            {row.verdict}
                          </span>
                        </td>
                        <td className="py-1.5 pr-2 font-mono whitespace-nowrap">{row.size}</td>
                        <td className="py-1.5 text-stone-600 dark:text-stone-300">{row.whenToUse}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })()}

      {/* Blockers / Cautions concise strip */}
      {(shield.blockers.length > 1 || shield.cautions.length > 1) && (
        <div className="flex flex-wrap gap-1.5 text-[10px] pt-1 border-t border-stone-200 dark:border-white/10">
          {shield.blockers.slice(1).map((b) => (
            <span
              key={b}
              className="px-2 py-0.5 rounded bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-300"
            >
              Block: {b}
            </span>
          ))}
          {shield.cautions.slice(shield.blockers.length > 0 ? 0 : 1).map((c) => (
            <span
              key={c}
              className="px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-300"
            >
              Note: {c}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
