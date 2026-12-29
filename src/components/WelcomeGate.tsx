import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  KeyRound,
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
  const [inviteCode, setInviteCode] = useState('');
  const [hasInviteLink, setHasInviteLink] = useState(false);

  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaSvg, setCaptchaSvg] = useState('');
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [captchaLoading, setCaptchaLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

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
    void loadCaptcha();
    try {
      const params = new URLSearchParams(window.location.search);
      const fromLink = params.get('invite');
      if (fromLink && fromLink.trim()) {
        setInviteCode(fromLink.trim().toUpperCase());
        setHasInviteLink(true);
        setStage('unlock');
      }
    } catch {
      // ignore URL parsing errors
    }
  }, [loadCaptcha]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const trimmedCap = captchaAnswer.trim();

    if (!trimmedCap) {
      setErrorMsg('Type the 5 characters shown in the verification image.');
      return;
    }

    setSubmitting(true);
    try {
      if (hasInviteLink) {
        const cleanInvite = inviteCode.trim().toUpperCase();
        if (!cleanInvite) {
          setErrorMsg('Enter the invite code from your shared link.');
          setSubmitting(false);
          return;
        }
        const resp = await fetch('/api/access/verify-invite', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            inviteCode: cleanInvite,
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
        onUnlocked(payload.token);
        return;
      }

      const resp = await fetch('/api/access/verify-human', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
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
        setErrorMsg(payload.error || 'Verification code did not match. Try again.');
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
    <div className="relative min-h-[100dvh] w-full overflow-x-hidden bg-[#050E0B] text-stone-100 flex flex-col justify-between">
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

      {/* Top Bar */}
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 transition-colors whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Share App</span>
            </button>
          )}
          <PWAInstallButton compact />
        </div>
      </header>

      {/* Main Split */}
      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-5 sm:px-10 py-6 sm:py-10 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
        <div className="lg:col-span-7 space-y-6">
          <div className="text-xs font-mono tracking-wider text-amber-400">
            Forex Signals &amp; Multi-Timeframe Research Desk
          </div>

          <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-semibold tracking-tight leading-[1.05] text-stone-50">
            Precision signals.{' '}
            <span className="italic font-medium text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-amber-400 to-emerald-400">
              Calm execution.
            </span>
          </h1>

          <p className="text-sm sm:text-base text-stone-300/90 max-w-xl leading-relaxed">
            Real 5m, 15m, 1h, and 4h market feeds, a unified 10- &amp; 12-model ensemble (including GBDT, HMM, GARCH, and OFI proxy), currency strength, and price alerts with desk bell.
          </p>

          <div className="flex flex-wrap gap-6 border-y border-white/10 py-4 text-xs font-mono tabular-nums">
            <div>
              <div className="text-stone-400 text-[10px]">EUR/USD</div>
              <div className="text-base font-semibold text-stone-100 mt-0.5">
                {eurUsd ? eurUsd.toFixed(5) : '—'}
              </div>
            </div>
            <div>
              <div className="text-stone-400 text-[10px]">XAU/USD Gold</div>
              <div className="text-base font-semibold text-amber-300 mt-0.5">
                {xauUsd ? `$${xauUsd.toFixed(2)}` : '—'}
              </div>
            </div>
            <div>
              <div className="text-stone-400 text-[10px]">USD / KES</div>
              <div className="text-base font-semibold text-emerald-300 mt-0.5">
                {usdKes ? `KSh ${usdKes.toFixed(2)}` : '—'}
              </div>
            </div>
            <div className="flex items-center">
              <span className="text-xs text-emerald-300/90">
                {liveMarket?.isLive ? 'Live feed ready' : 'Connecting feed...'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => {
                setStage('unlock');
                document.getElementById('captcha-input')?.focus();
              }}
              className="group inline-flex items-center gap-2.5 px-6 py-3.5 rounded-lg bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-stone-950 text-sm font-semibold shadow-lg shadow-amber-900/30 transition-all"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Verify &amp; Enter Desk</span>
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
            </button>
            <span className="text-xs text-stone-400">
              No app password needed — password lock applies to Share App and Get App.
            </span>
          </div>
        </div>

        {/* Right: Human Check (and Invite Code only if opening a shared ?invite= link) */}
        <section
          id="ledger-access-panel"
          className={`lg:col-span-5 rounded-xl border border-amber-500/25 bg-[#091712]/90 backdrop-blur-xl p-6 sm:p-7 shadow-2xl shadow-black/50 transition-all duration-300 ${
            stage === 'unlock' ? 'ring-2 ring-amber-400/50' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-3 mb-5">
            <div>
              <h2 className="font-display text-xl font-semibold text-stone-50">
                {hasInviteLink ? 'Shared Link Verification' : 'Human Check'}
              </h2>
              <p className="text-xs text-stone-400 mt-0.5">
                {hasInviteLink
                  ? 'Enter your invite code and the 5 characters below.'
                  : 'Type the 5 characters below to open Aitken Trade directly.'}
              </p>
            </div>
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </span>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" autoComplete="off">
            {hasInviteLink && (
              <div className="space-y-1.5">
                <label htmlFor="invite-code-input" className="block text-xs font-medium text-stone-300">
                  Shared Invite Code
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-amber-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="invite-code-input"
                    type="text"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                    placeholder="AT-XXXX-XXXX"
                    className="w-full pl-9 pr-3.5 py-2.5 text-sm font-mono tracking-wider uppercase rounded-lg border border-white/15 bg-black/40 text-stone-100 placeholder:tracking-normal placeholder:text-stone-500 focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <label htmlFor="captcha-input" className="font-medium text-stone-300">
                  Anti-Bot Verification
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

              <div className="h-16 rounded-lg border border-white/10 bg-[#06120E] overflow-hidden flex items-center justify-center">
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

              <input
                id="captcha-input"
                type="text"
                inputMode="text"
                maxLength={6}
                value={captchaAnswer}
                onChange={(e) => setCaptchaAnswer(e.target.value.toUpperCase())}
                placeholder="Type the 5 characters above"
                className="w-full px-3.5 py-2.5 text-sm font-mono tracking-[0.25em] uppercase rounded-lg border border-white/15 bg-black/40 text-stone-100 placeholder:tracking-normal placeholder:text-stone-500 focus:outline-none focus:border-amber-400"
              />
            </div>

            {errorMsg && (
              <div className="rounded-md border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-lg bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white text-sm font-semibold transition-all disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{submitting ? 'Verifying...' : 'Enter Aitken Trade'}</span>
            </button>

            <p className="text-[11px] text-center text-stone-400 leading-relaxed">
              {hasInviteLink
                ? 'This shared link requires its invite code. Share App & Get App remain password-protected.'
                : 'No app password required — Share App and Get App stay password-protected.'}
            </p>
          </form>
        </section>
      </main>

      <AppFooter profile={ownerProfile} compact />
    </div>
  );
}
