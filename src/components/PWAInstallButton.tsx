import { useCallback, useState } from 'react';
import { Download, Eye, EyeOff, Lock, ShieldCheck, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showLock, setShowLock] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  const [statusLoading, setStatusLoading] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const fetchLockStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const r = await fetch('/api/share/status', { cache: 'no-store' });
      const d = (await r.json()) as { needsSetup?: boolean };
      setNeedsSetup(Boolean(d.needsSetup));
    } catch {
      setErrorMsg('Could not verify lock status.');
    } finally {
      setStatusLoading(false);
    }
  }, []);

  if (isInstalled) return null;

  const handleOpenLock = () => {
    setErrorMsg('');
    setPin('');
    setConfirmPin('');
    setShowLock(true);
    void fetchLockStatus();
  };

  const handleUnlockInstall = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const trimmed = pin.trim();
    if (!trimmed) {
      setErrorMsg(needsSetup ? 'Choose a password (4+ characters).' : 'Enter the password to get the app.');
      return;
    }
    if (needsSetup) {
      if (trimmed.length < 4) {
        setErrorMsg('Password must be at least 4 characters.');
        return;
      }
      if (trimmed !== confirmPin.trim()) {
        setErrorMsg('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/share/setup' : '/api/share/unlock';
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: trimmed }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        token?: string;
        error?: string;
        needsSetup?: boolean;
      };
      if (!resp.ok || !data.token) {
        if (data.needsSetup) setNeedsSetup(true);
        setErrorMsg(data.error || 'Incorrect password.');
        return;
      }
      setPin('');
      setConfirmPin('');
      setNeedsSetup(false);
      setShowLock(false);

      if (isInstallable) {
        await install();
      } else {
        setShowGuide(true);
      }
    } catch {
      setErrorMsg('Could not reach the server.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleOpenLock}
        className={`inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
          compact
            ? 'px-2.5 py-1.5 text-xs border border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25'
            : 'w-full px-3 py-2 text-xs bg-amber-500 hover:bg-amber-400 text-stone-950 font-semibold'
        }`}
      >
        {isInstallable ? <Download className="w-3.5 h-3.5" /> : <Smartphone className="w-3.5 h-3.5" />}
        <span>{compact ? 'Get App' : 'Download for Phone'}</span>
        <Lock className="w-3 h-3 opacity-80" />
      </button>

      {showLock && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowLock(false);
          }}
        >
          <div className="w-full max-w-sm rounded-xl border border-amber-500/35 bg-white dark:bg-[#0D211B] p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                  Protected Download
                </p>
                <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 mt-0.5">
                  {needsSetup ? 'Set Share & App Password' : 'Enter Password to Get App'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowLock(false)}
                className="p-1 text-stone-400 hover:text-stone-900 dark:hover:text-stone-100"
                aria-label="Close password prompt"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleUnlockInstall(e)} className="space-y-3.5" autoComplete="off">
              <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed">
                {statusLoading
                  ? 'Checking lock status...'
                  : needsSetup
                    ? 'First-time setup: set the password that protects both Share App links and phone app installs.'
                    : 'Enter the password to install Aitken Trade on your phone or desktop.'}
              </p>

              <div className="relative">
                <input
                  type={showPin ? 'text' : 'password'}
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder={needsSetup ? 'Choose password (4+ chars)' : 'Enter password'}
                  className="w-full pr-10 px-3.5 py-2.5 text-sm rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/35 text-stone-900 dark:text-stone-100 focus:outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((s) => !s)}
                  aria-label={showPin ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-900 dark:hover:text-stone-100"
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {needsSetup && (
                <input
                  type={showPin ? 'text' : 'password'}
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value)}
                  placeholder="Confirm password"
                  className="w-full px-3.5 py-2.5 text-sm rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/35 text-stone-900 dark:text-stone-100 focus:outline-none focus:border-amber-500"
                />
              )}

              {errorMsg && (
                <div className="rounded-md border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || statusLoading}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-md bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-semibold disabled:opacity-50 transition-colors"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{submitting ? 'Verifying...' : needsSetup ? 'Save & Continue' : 'Unlock & Get App'}</span>
              </button>

              <div className="pt-2 border-t border-stone-200 dark:border-white/10 flex items-center gap-2 text-[11px] text-stone-500 dark:text-stone-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>Verified securely on the server — same password as Share App.</span>
              </div>
            </form>
          </div>
        </div>
      )}

      {showGuide && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-xl border border-stone-200 dark:border-emerald-900/60 bg-white dark:bg-[#0D211B] p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                  Install Aitken Trade on Your Phone
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                  Run it full-screen like a native mobile app with offline access.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1 text-stone-400 hover:text-stone-900 dark:hover:text-stone-100"
                aria-label="Close install instructions"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-xs text-stone-700 dark:text-stone-300 space-y-2 list-decimal pl-4 leading-relaxed">
                <li>Open this page in <strong>Safari</strong> on your iPhone or iPad.</li>
                <li>Tap the <strong>Share</strong> icon in the bottom toolbar.</li>
                <li>Scroll down and tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.</li>
              </ol>
            ) : (
              <div className="space-y-3 text-xs text-stone-700 dark:text-stone-300 leading-relaxed">
                <p>
                  <strong>Android (Chrome):</strong> Tap the three-dot menu (<strong>⋮</strong>) in the top right and select <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                </p>
                <p>
                  <strong>iPhone (Safari):</strong> Tap the <strong>Share</strong> button and choose <strong>Add to Home Screen</strong>.
                </p>
                <p>
                  <strong>Desktop (Chrome / Edge):</strong> Click the install icon in the browser address bar to pin Aitken Trade.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2 text-xs font-semibold rounded-md bg-amber-500 hover:bg-amber-400 text-stone-950 transition-colors"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
}
