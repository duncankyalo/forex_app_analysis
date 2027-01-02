import { useEffect, useRef, useState } from 'react';
import { KeyRound, Lock, ShieldCheck, SlidersHorizontal, Unlock } from 'lucide-react';

export type LockableTabId = 'broker' | 'journal' | 'bot' | 'settings' | 'proposals';

export const LOCKABLE_TAB_META: Record<
  LockableTabId,
  { label: string; description: string }
> = {
  broker: {
    label: 'Live Broker Desk',
    description: 'Accounts, order blotter, API bridge & wallet rails',
  },
  settings: {
    label: 'Settings',
    description: 'Owner contact details, themes, currency & security controls',
  },
  journal: {
    label: 'Trade Journal',
    description: 'Private P&L history, notes & execution logs',
  },
  bot: {
    label: 'Algo Bot',
    description: 'Rule configurations & automated backtest setups',
  },
  proposals: {
    label: 'Proposals & Budgets',
    description: 'Capital plans & itemized budgets inside the Field Library',
  },
};

interface TabLockGateProps {
  tabId: LockableTabId;
  needsSetup: boolean;
  envConfigured: boolean;
  onUnlocked: (token: string, nextLockedTabs: LockableTabId[]) => void;
  onStatusRefresh?: () => void;
}

export function TabLockGate({
  tabId,
  needsSetup,
  envConfigured,
  onUnlocked,
  onStatusRefresh,
}: TabLockGateProps) {
  const [localNeedsSetup, setLocalNeedsSetup] = useState<boolean>(needsSetup);
  const [localEnvConfigured, setLocalEnvConfigured] = useState<boolean>(envConfigured);
  const [checkingStatus, setCheckingStatus] = useState<boolean>(true);
  const [code, setCode] = useState('');
  const [confirmCode, setConfirmCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const onStatusRefreshRef = useRef(onStatusRefresh);
  onStatusRefreshRef.current = onStatusRefresh;

  useEffect(() => {
    setLocalNeedsSetup(needsSetup);
  }, [needsSetup]);

  useEffect(() => {
    setLocalEnvConfigured(envConfigured);
  }, [envConfigured]);

  useEffect(() => {
    let active = true;
    setCheckingStatus(true);
    fetch('/api/tab-locks/status', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { needsSetup?: boolean; envConfigured?: boolean } | null) => {
        if (!active || !data) return;
        setLocalNeedsSetup(Boolean(data.needsSetup));
        setLocalEnvConfigured(Boolean(data.envConfigured));
        onStatusRefreshRef.current?.();
      })
      .catch(() => {
        // keep current props if offline
      })
      .finally(() => {
        if (active) setCheckingStatus(false);
      });
    return () => {
      active = false;
    };
  }, [tabId]);

  useEffect(() => {
    setErrorMsg('');
    setInfoMsg('');
    setCode('');
    setConfirmCode('');
  }, [tabId]);

  const meta = LOCKABLE_TAB_META[tabId];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    const clean = code.trim();
    if (localNeedsSetup) {
      if (clean.length < 4 || clean.length > 64) {
        setErrorMsg('Choose a lock code between 4 and 64 characters.');
        return;
      }
      if (clean !== confirmCode.trim()) {
        setErrorMsg('Codes do not match.');
        return;
      }
    } else if (!clean) {
      setErrorMsg('Enter your tab lock code.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = localNeedsSetup ? '/api/tab-locks/setup' : '/api/tab-locks/verify';
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: clean }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        token?: string;
        lockedTabs?: LockableTabId[];
        needsSetup?: boolean;
        envConfigured?: boolean;
        error?: string;
      };
      if (resp.status === 409) {
        const nextNeedsSetup = typeof data.needsSetup === 'boolean' ? data.needsSetup : !localNeedsSetup;
        setLocalNeedsSetup(nextNeedsSetup);
        if (typeof data.envConfigured === 'boolean') {
          setLocalEnvConfigured(data.envConfigured);
        }
        onStatusRefresh?.();
        setInfoMsg(
          nextNeedsSetup
            ? 'No lock code is set yet. Create one below.'
            : 'A tab lock code is already set. Enter your existing code below to unlock.',
        );
        setConfirmCode('');
        return;
      }
      if (!resp.ok || !data.token) {
        setErrorMsg(data.error || 'Could not unlock this tab.');
        return;
      }
      onUnlocked(data.token, Array.isArray(data.lockedTabs) ? data.lockedTabs : ['broker', 'settings']);
    } catch {
      setErrorMsg('Could not reach the lock server. Try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto py-8 sm:py-14">
      <div className="rounded-xl border border-stone-200 dark:border-white/10 theme-surface p-6 sm:p-8 shadow-sm">
        <div className="flex items-start gap-3.5 mb-5">
          <div className="h-10 w-10 rounded-lg border border-amber-500/35 bg-amber-500/10 flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-mono uppercase tracking-wider text-amber-700 dark:text-amber-400">
              Protected Area
            </p>
            <h2 className="font-display text-2xl font-semibold text-stone-900 dark:text-stone-100 tracking-tight mt-0.5">
              {meta.label}
            </h2>
            <p className="text-sm text-stone-600 dark:text-stone-400 mt-1 leading-relaxed">
              {meta.description}
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" autoComplete="off">
          <div className="space-y-1.5">
            <label
              htmlFor="tab-lock-code-input"
              className="block text-xs font-medium text-stone-700 dark:text-stone-300"
            >
              {checkingStatus
                ? 'Checking lock status...'
                : localNeedsSetup
                  ? 'Create your tab lock code'
                  : 'Enter tab lock code'}
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="tab-lock-code-input"
                type="password"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder={localNeedsSetup ? 'At least 4 characters' : 'Passcode'}
                className="w-full pl-9 pr-3.5 py-2.5 text-sm font-mono rounded-lg border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100 focus:outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          {localNeedsSetup && (
            <div className="space-y-1.5">
              <label
                htmlFor="tab-lock-confirm-input"
                className="block text-xs font-medium text-stone-700 dark:text-stone-300"
              >
                Confirm lock code
              </label>
              <input
                id="tab-lock-confirm-input"
                type="password"
                value={confirmCode}
                onChange={(e) => setConfirmCode(e.target.value)}
                placeholder="Type code again"
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100 focus:outline-none focus:border-emerald-600"
              />
            </div>
          )}

          {infoMsg && (
            <div className="rounded-md border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              {infoMsg}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-md border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || checkingStatus}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-semibold transition-colors disabled:opacity-50"
          >
            {localNeedsSetup ? <ShieldCheck className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
            <span>
              {checkingStatus
                ? 'Checking...'
                : submitting
                  ? 'Checking...'
                  : localNeedsSetup
                    ? 'Set Code & Unlock'
                    : 'Unlock Protected Tabs'}
            </span>
          </button>
        </form>

        <p className="mt-4 pt-4 border-t border-stone-200 dark:border-white/10 text-xs text-stone-500 dark:text-stone-400 leading-relaxed">
          {localEnvConfigured
            ? 'Enforced by server secret TAB_LOCK_CODE. Unlock stays strictly in memory until you lock or refresh.'
            : localNeedsSetup
              ? 'Hashed on the server with scrypt. Your unlock session clears automatically when you lock or reload the page.'
              : 'Enter the code already set for protected tabs. Forgot a temporary code? Set TAB_LOCK_CODE in Secrets or restart the server to reset it.'}
        </p>
      </div>
    </div>
  );
}

interface TabLockManagerBarProps {
  lockedTabs: LockableTabId[];
  tabUnlockToken: string | null;
  onUpdateLockedTabs: (next: LockableTabId[]) => void;
  onRelock: () => void;
  onNotify?: (msg: string) => void;
}

export function TabLockManagerBar({
  lockedTabs,
  tabUnlockToken,
  onUpdateLockedTabs,
  onRelock,
  onNotify,
}: TabLockManagerBarProps) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!tabUnlockToken) return null;

  const toggleTab = async (id: LockableTabId) => {
    const exists = lockedTabs.includes(id);
    const next = exists ? lockedTabs.filter((t) => t !== id) : [...lockedTabs, id];
    setSaving(true);
    try {
      const resp = await fetch('/api/tab-locks/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tabUnlockToken}`,
        },
        body: JSON.stringify({ lockedTabs: next }),
      });
      const data = (await resp.json().catch(() => ({}))) as { lockedTabs?: LockableTabId[]; error?: string };
      if (!resp.ok || !Array.isArray(data.lockedTabs)) {
        onNotify?.(data.error || 'Could not update tab locks.');
        return;
      }
      onUpdateLockedTabs(data.lockedTabs);
      onNotify?.(`${LOCKABLE_TAB_META[id].label} ${exists ? 'unlocked' : 'locked'}`);
    } catch {
      onNotify?.('Could not reach lock server.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mb-4 rounded-lg border border-stone-200 dark:border-white/10 theme-surface px-4 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-stone-600 dark:text-stone-300">
          <Unlock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>Protected tabs unlocked for this session</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-stone-200 dark:border-white/15 hover:bg-stone-100 dark:hover:bg-white/5 text-stone-700 dark:text-stone-200 whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Manage Locks</span>
          </button>
          <button
            type="button"
            onClick={onRelock}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Re-Lock</span>
          </button>
        </div>
      </div>

      {open && (
        <div className="mt-3 pt-3 border-t border-stone-200 dark:border-white/10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {(Object.keys(LOCKABLE_TAB_META) as LockableTabId[]).map((id) => {
            const checked = lockedTabs.includes(id);
            return (
              <label
                key={id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-md border border-stone-200 dark:border-white/10 cursor-pointer hover:bg-stone-50 dark:hover:bg-white/5 text-xs"
              >
                <span className="font-medium text-stone-800 dark:text-stone-200 truncate">
                  {LOCKABLE_TAB_META[id].label}
                </span>
                <input
                  type="checkbox"
                  disabled={saving}
                  checked={checked}
                  onChange={() => void toggleTab(id)}
                  className="accent-emerald-600 h-4 w-4 shrink-0"
                />
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
