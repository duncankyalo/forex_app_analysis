import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  RefreshCw,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import type { LiveMarketPayload } from '../lib/liveMarket';
import type { OwnerContactProfile } from '../types/trading';
import { PWAInstallButton } from './PWAInstallButton';
import { AppFooter } from './AppFooter';

interface WelcomeGateProps {
  liveMarket: LiveMarketPayload | null;
  ownerProfile: OwnerContactProfile;
  onUnlocked: (sessionToken: string) => void;
  onOpenShare?: () => void;
}

export function WelcomeGate({ liveMarket, ownerProfile, onUnlocked, onOpenShare }: WelcomeGateProps) {
  const [stage, setStage] = useState<'cover' | 'unlock'>('cover');
  const [entryMode, setEntryMode] = useState<'code' | 'invite'>('code');
  const [inviteCode, setInviteCode] = useState<string>('');
  const [hasInviteParam, setHasInviteParam] = useState<boolean>(false);
  const [needsSetup, setNeedsSetup] = useState<boolean>(false);
  const [statusLoading, setStatusLoading] = useState<boolean>(true);

  const [captchaToken, setCaptchaToken] = useState<string>('');
  const [captchaSvg, setCaptchaSvg] = useState<string>('');
  const [captchaAnswer, setCaptchaAnswer] = useState<string>('');
  const [captchaLoading, setCaptchaLoading] = useState<boolean>(false);

  const [accessCode, setAccessCode] = useState<string>('');
  const [confirmCode, setConfirmCode] = useState<string>('');
  const [showCode, setShowCode] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [pasteNotice, setPasteNotice] = useState<string>('');

  const flashBlockNotice = useCallback((action: string) => {
    setPasteNotice(`${action} is disabled on the entry gate — please type manually.`);
    window.setTimeout(() => setPasteNotice(''), 2600);
  }, []);

  const loadCaptcha = useCallback(async () => {
    setCaptchaLoading(true);
    setCaptchaAnswer('');
    try {
      const resp = await fetch('/api/access/challenge', { cache: 'no-store' });
      if (!resp.ok) throw new Error('Unable to load security check.');
      const data = (await resp.json()) as { token: string; svg: string };
      setCaptchaToken(data.token);
      setCaptchaSvg(data.svg);
    } catch {
      setErrorMsg('Could not load the human verification image. Please refresh.');
    } finally {
      setCaptchaLoading(false);
    }
  }, []);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const inv = (params.get('invite') || '').trim().toUpperCase();
      if (inv) {
        setInviteCode(inv.slice(0, 24));
        setEntryMode('invite');
        setHasInviteParam(true);
        setStage('unlock');
      }
    } catch {
      // ignore invalid URL search params
    }
    let active = true;
    fetch('/api/access/status', { cache: 'no-store' })
      .then((r) => r.json())
      .then((data: { needsSetup?: boolean }) => {
        if (!active) return;
        setNeedsSetup(Boolean(data.needsSetup));
      })
      .catch(() => {
        if (!active) return;
        setErrorMsg('Could not verify gate status. Check your connection.');
      })
      .finally(() => {
        if (active) setStatusLoading(false);
      });
    void loadCaptcha();
    return () => {
      active = false;
    };
  }, [loadCaptcha]);

  const blockClipboard = (label: string) => (e: React.SyntheticEvent) => {
    e.preventDefault();
    flashBlockNotice(label);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const trimmedCap = captchaAnswer.trim();

    if (!trimmedCap) {
      setErrorMsg('Type the 5 characters shown in the verification image.');
      return;
    }

    if (entryMode === 'invite') {
      const trimmedInvite = inviteCode.trim().toUpperCase();
      if (!trimmedInvite) {
        setErrorMsg('Enter the invite code from your link.');
        return;
      }
      setSubmitting(true);
      try {
        const resp = await fetch('/api/access/verify-invite', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            inviteCode: trimmedInvite,
            captchaToken,
            captchaAnswer: trimmedCap,
          }),
        });
        const payload = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          token?: string;
          error?: string;
        };
        if (!resp.ok || !payload.token) {
          setErrorMsg(payload.error || 'Invite code could not be verified.');
          void loadCaptcha();
          return;
        }
        try {
          if (window.location.search.includes('invite=')) {
            window.history.replaceState({}, '', window.location.pathname);
          }
        } catch {
          // ignore history errors
        }
        onUnlocked(payload.token);
      } catch {
        setErrorMsg('Could not reach the verification server.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const trimmedCode = accessCode.trim();
    if (!trimmedCode) {
      setErrorMsg(needsSetup ? 'Choose an access code (6+ characters).' : 'Enter your access code.');
      return;
    }
    if (needsSetup) {
      if (trimmedCode.length < 6) {
        setErrorMsg('Access code must be at least 6 characters.');
        return;
      }
      if (trimmedCode !== confirmCode.trim()) {
        setErrorMsg('Access codes do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/access/setup' : '/api/access/verify';
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accessCode: trimmedCode,
          captchaToken,
          captchaAnswer: trimmedCap,
        }),
      });
      const payload = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        error?: string;
        needsSetup?: boolean;
      };
      if (!resp.ok || !payload.token) {
        if (payload.needsSetup) setNeedsSetup(true);
        setErrorMsg(payload.error || 'Verification failed. Please try again.');
        void loadCaptcha();
        return;
      }
      onUnlocked(payload.token);
    } catch {
      setErrorMsg('Could not reach the verification server.');
    } finally {
      setSubmitting(false);
    }
  };

  const eurUsd = liveMarket?.latestPrices?.['EUR/USD'];
  const xauUsd = liveMarket?.latestPrices?.['XAU/USD'];
  const usdKes = liveMarket?.rates?.KES;

  const captchaSrc = captchaSvg
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(captchaSvg)}`
    : '';

  return (
    <div
      className="relative min-h-[100dvh] w-full overflow-x-hidden bg-[#050E0B] text-stone-100 select-none flex flex-col justify-between"
      onCopy={blockClipboard('Copying')}
      onCut={blockClipboard('Cutting')}
      onPaste={blockClipboard('Pasting')}
      onContextMenu={(e) => {
        e.preventDefault();
        flashBlockNotice('Right-click');
      }}
      onDrop={(e) => {
        e.preventDefault();
        flashBlockNotice('Dragging text');
      }}
    >
      {/* Generated luxury emerald & amber-gold artwork backdrop */}
      <img
        src="/src/assets/images/ledger_vault_hero_1797753085502.jpg"
        alt=""
        draggable={false}
        className="pointer-events-none fixed inset-0 h-full w-full object-cover opacity-55"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-gradient-to-br from-[#050E0B]/92 via-[#071510]/78 to-[#0B0A08]/88"
      />

      <div aria-hidden="true" className="live-theme-backdrop">
        <span className="live-theme-orb-a" />
        <span className="live-theme-orb-b" />
        <span className="live-theme-orb-c" />
      </div>

      {/* Minimal Top Brand Bar */}
      <header className="relative z-10 flex items-center justify-between px-5 sm:px-10 py-5">
        <div className="flex items-center gap-2.5">
          <img
            src="/src/assets/images/aitken_trade_mark_1797754225483.jpg"
            alt="Aitken Trade"
            draggable={false}
            className="h-8 w-8 rounded-md object-cover ring-1 ring-amber-400/60"
          />
          <span className="font-display text-lg font-semibold tracking-tight text-stone-100">
            Aitken <span className="text-amber-400">Trade</span>
          </span>
        </div>
        <div className="flex items-center gap-2">
          {onOpenShare && (
            <button
              type="button"
              onClick={onOpenShare}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 transition-colors whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Share App</span>
            </button>
          )}
          <PWAInstallButton compact />
          <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5" />
            Protected Entry
          </span>
        </div>
      </header>

      {/* Main Centered Editorial Split */}
      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-5 sm:px-10 py-6 sm:py-10 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
        {/* Left: Clickable Editorial Cover */}
        <div className="lg:col-span-7 space-y-6">
          <div className="text-xs font-mono uppercase tracking-[0.22em] text-amber-400">
            Private Forex Research &amp; Signal Desk
          </div>

          <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-semibold tracking-tight leading-[1.05] text-stone-50">
            Precision signals.{' '}
            <span className="italic font-medium text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-amber-400 to-emerald-400">
              Calm execution.
            </span>
          </h1>

          <p className="text-sm sm:text-base text-stone-300/90 max-w-xl leading-relaxed">
            Real 1-hour market feeds, 6-model Buy/Sell/Wait consensus, multi-horizon risk sizing across minutes to months, and manual Pepperstone &amp; Exness handoff — ready on desktop or phone.
          </p>

          {/* Live Market Snapshot Strip */}
          <div className="flex flex-wrap gap-6 pt-2 pb-1 border-y border-white/10 py-4 text-xs font-mono tabular-nums">
            <div>
              <div className="text-stone-400 text-[10px] uppercase tracking-wider">EUR/USD</div>
              <div className="text-base font-semibold text-stone-100 mt-0.5">
                {eurUsd ? eurUsd.toFixed(5) : '—'}
              </div>
            </div>
            <div>
              <div className="text-stone-400 text-[10px] uppercase tracking-wider">XAU/USD Gold</div>
              <div className="text-base font-semibold text-amber-300 mt-0.5">
                {xauUsd ? `$${xauUsd.toFixed(2)}` : '—'}
              </div>
            </div>
            <div>
              <div className="text-stone-400 text-[10px] uppercase tracking-wider">USD / KES</div>
              <div className="text-base font-semibold text-emerald-300 mt-0.5">
                {usdKes ? `KSh ${usdKes.toFixed(2)}` : '—'}
              </div>
            </div>
            <div className="flex items-center">
              <span className="text-[10px] text-emerald-300/90">
                {liveMarket?.isLive ? '● Live Feed Active' : '○ Connecting Feed'}
              </span>
            </div>
          </div>

          {/* Clickable Entry Trigger */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => {
                setStage('unlock');
                document.getElementById('ledger-access-panel')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }}
              className="group inline-flex items-center gap-2.5 px-6 py-3.5 rounded-lg bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-stone-950 text-sm font-semibold shadow-lg shadow-amber-900/30 transition-all"
            >
              <Lock className="w-4 h-4" />
              <span>Click to Enter Aitken Trade</span>
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
            </button>

            <span className="text-xs text-stone-400">
              Auto-updates seamlessly on installed phones
            </span>
          </div>
        </div>

        {/* Right: Captcha + Access Code Vault Panel */}
        <section
          id="ledger-access-panel"
          className={`lg:col-span-5 rounded-xl border border-amber-500/25 bg-[#091712]/90 backdrop-blur-xl p-6 sm:p-7 shadow-2xl shadow-black/50 transition-all duration-300 ${
            stage === 'unlock' ? 'ring-2 ring-amber-400/50' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="font-display text-xl font-semibold text-stone-50">
                {statusLoading
                  ? 'Preparing Gate...'
                  : entryMode === 'invite'
                    ? 'Enter with Invite Code'
                    : needsSetup
                      ? 'Set Your Access Code'
                      : 'Verify & Unlock'}
              </h2>
              <p className="text-xs text-stone-400 mt-0.5">
                {entryMode === 'invite'
                  ? hasInviteParam
                    ? 'Invite link detected — complete the human check below to enter.'
                    : 'Complete the human check and enter the invite code sent to you.'
                  : needsSetup
                    ? 'First-time setup: claim a private code (min 6 chars) to lock this site.'
                    : 'Complete the human check and enter your private access code.'}
              </p>
            </div>
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 mb-4 rounded-lg border border-white/10 bg-black/35 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => {
                setEntryMode('code');
                setErrorMsg('');
              }}
              className={`py-1.5 rounded-md transition-colors ${
                entryMode === 'code'
                  ? 'bg-amber-500 text-stone-950'
                  : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              Access Code
            </button>
            <button
              type="button"
              onClick={() => {
                setEntryMode('invite');
                setErrorMsg('');
              }}
              className={`py-1.5 rounded-md transition-colors ${
                entryMode === 'invite'
                  ? 'bg-emerald-500 text-stone-950'
                  : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              Invite Code
            </button>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" autoComplete="off">
            {/* Visual SVG Captcha */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <label htmlFor="captcha-input" className="font-medium text-stone-300">
                  Human Verification (Anti-Bot)
                </label>
                <button
                  type="button"
                  onClick={() => void loadCaptcha()}
                  disabled={captchaLoading}
                  className="inline-flex items-center gap-1 text-amber-400 hover:text-amber-300 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${captchaLoading ? 'animate-spin' : ''}`} />
                  <span>New Code</span>
                </button>
              </div>

              <div className="flex items-center gap-3">
                <div className="flex-1 h-16 rounded-lg border border-white/10 bg-[#06120E] overflow-hidden flex items-center justify-center">
                  {captchaSrc ? (
                    <img
                      src={captchaSrc}
                      alt="Security verification characters"
                      draggable={false}
                      className="h-full w-full object-contain pointer-events-none"
                    />
                  ) : (
                    <span className="text-xs text-stone-500 font-mono">Loading check...</span>
                  )}
                </div>
              </div>

              <input
                id="captcha-input"
                type="text"
                inputMode="text"
                maxLength={6}
                value={captchaAnswer}
                onChange={(e) => setCaptchaAnswer(e.target.value.toUpperCase())}
                onCopy={blockClipboard('Copying')}
                onCut={blockClipboard('Cutting')}
                onPaste={blockClipboard('Pasting')}
                placeholder="Type the 5 characters above"
                className="w-full px-3.5 py-2.5 text-sm font-mono tracking-[0.25em] uppercase rounded-lg border border-white/15 bg-black/40 text-stone-100 placeholder:tracking-normal placeholder:text-stone-500 focus:outline-none focus:border-amber-400"
              />
            </div>

            {/* Access Code OR Invite Code */}
            {entryMode === 'invite' ? (
              <div className="space-y-2">
                <label htmlFor="invite-code-input" className="block text-[11px] font-medium text-stone-300">
                  Invite Code
                </label>
                <input
                  id="invite-code-input"
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="AT-XXXX-XXXX"
                  maxLength={24}
                  className="w-full px-3.5 py-2.5 text-sm font-mono tracking-[0.16em] uppercase rounded-lg border border-emerald-500/35 bg-black/40 text-emerald-200 placeholder:tracking-normal placeholder:text-stone-500 focus:outline-none focus:border-emerald-400"
                />
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <label htmlFor="access-code-input" className="block text-[11px] font-medium text-stone-300">
                    {needsSetup ? 'Create Access Code' : 'Private Access Code'}
                  </label>
                  <div className="relative">
                    <input
                      id="access-code-input"
                      type={showCode ? 'text' : 'password'}
                      value={accessCode}
                      onChange={(e) => setAccessCode(e.target.value)}
                      onCopy={blockClipboard('Copying')}
                      onCut={blockClipboard('Cutting')}
                      onPaste={blockClipboard('Pasting')}
                      placeholder={needsSetup ? 'Choose your code (6+ chars)' : 'Enter access code'}
                      className="w-full pr-10 px-3.5 py-2.5 text-sm font-mono rounded-lg border border-white/15 bg-black/40 text-stone-100 placeholder:text-stone-500 focus:outline-none focus:border-amber-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCode((s) => !s)}
                      aria-label={showCode ? 'Hide code' : 'Show code'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-200"
                    >
                      {showCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {needsSetup && (
                  <div className="space-y-1.5">
                    <label htmlFor="access-code-confirm" className="block text-[11px] font-medium text-stone-300">
                      Confirm Access Code
                    </label>
                    <input
                      id="access-code-confirm"
                      type={showCode ? 'text' : 'password'}
                      value={confirmCode}
                      onChange={(e) => setConfirmCode(e.target.value)}
                      onCopy={blockClipboard('Copying')}
                      onCut={blockClipboard('Cutting')}
                      onPaste={blockClipboard('Pasting')}
                      placeholder="Re-type access code"
                      className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-white/15 bg-black/40 text-stone-100 placeholder:text-stone-500 focus:outline-none focus:border-amber-400"
                    />
                  </div>
                )}
              </>
            )}

            {pasteNotice && (
              <div className="rounded-md border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                {pasteNotice}
              </div>
            )}

            {errorMsg && (
              <div className="rounded-md border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || statusLoading}
              className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-lg bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white text-sm font-semibold transition-all disabled:opacity-50"
            >
              <Lock className="w-4 h-4" />
              <span>
                {submitting
                  ? 'Verifying...'
                  : entryMode === 'invite'
                    ? 'Redeem Invite & Enter'
                    : needsSetup
                      ? 'Set Code & Enter'
                      : 'Verify & Enter Aitken Trade'}
              </span>
            </button>

            <p className="text-[11px] text-center text-stone-400 leading-relaxed">
              Copy, paste, and right-click are blocked here. Verified on the server so access codes stay private.
            </p>
          </form>
        </section>
      </main>

      {/* Eye-catching Owner Contact Footer */}
      <AppFooter profile={ownerProfile} compact />
    </div>
  );
}
