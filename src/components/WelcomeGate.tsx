import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  KeyRound,
  MapPin,
  RefreshCw,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import type { LiveMarketPayload } from '../lib/liveMarket';
import {
  REAL_SCENES,
  resolveActiveScene,
  type ThemeScene,
  type ThemeSceneId,
} from '../lib/themeScenes';
import type { AppTheme, OwnerContactProfile } from '../types/trading';
import { PWAInstallButton } from './PWAInstallButton';
import { AppFooter } from './AppFooter';

interface WelcomeGateProps {
  liveMarket: LiveMarketPayload | null;
  ownerProfile: OwnerContactProfile;
  theme: AppTheme;
  scenePref: ThemeSceneId;
  activeScene?: ThemeScene | null;
  onChangeScenePref: (next: ThemeSceneId) => void;
  onUnlocked: (sessionToken: string) => void;
  onOpenShare?: () => void;
}

export function WelcomeGate({
  liveMarket,
  ownerProfile,
  theme,
  scenePref,
  activeScene: resolvedScene,
  onChangeScenePref,
  onUnlocked,
  onOpenShare,
}: WelcomeGateProps) {
  const [stage, setStage] = useState<'cover' | 'unlock'>('cover');
  const [inviteCode, setInviteCode] = useState('');
  const [hasInviteLink, setHasInviteLink] = useState(false);

  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaSvg, setCaptchaSvg] = useState('');
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [captchaLoading, setCaptchaLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const activeScene = resolvedScene ?? resolveActiveScene(scenePref, theme) ?? REAL_SCENES[0];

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
    <div
      className="relative min-h-[100dvh] w-full overflow-x-hidden text-stone-100 flex flex-col justify-between"
      style={{ background: activeScene.fallbackGradient }}
    >
      {/* Real-world full-bleed photography with smooth crossfade */}
      {REAL_SCENES.map((scene) => {
        const isCurrent = scene.id === activeScene.id;
        return (
          <img
            key={scene.id}
            src={scene.src}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            draggable={false}
            className={`pointer-events-none fixed inset-0 h-full w-full object-cover transition-opacity duration-700 ease-out ${
              isCurrent ? 'opacity-100' : 'opacity-0'
            }`}
          />
        );
      })}

      {/* Measured natural scrim so photography stays lively & luminous while copy stays razor-sharp */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-gradient-to-r from-[#0e1210]/82 via-[#0e1210]/46 to-[#0e1210]/62"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-gradient-to-t from-[#0b0e0d]/82 via-transparent to-[#0b0e0d]/42"
      />

      {/* Clean Top Bar */}
      <header className="relative z-10 flex items-center justify-between gap-6 px-5 sm:px-10 py-5">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <img
            src="/src/assets/images/aitken_trade_mark_1797754225483.jpg"
            alt="Aitken Trade"
            referrerPolicy="no-referrer"
            draggable={false}
            className="h-8 w-8 rounded-md object-cover ring-1 ring-white/30"
          />
          <span className="font-display text-lg font-semibold tracking-tight text-white">
            Aitken Trade
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onOpenShare && (
            <button
              type="button"
              onClick={onOpenShare}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-white/25 bg-black/25 hover:bg-black/40 text-white backdrop-blur-md transition-colors whitespace-nowrap"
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
          <div className="flex flex-wrap items-center gap-2 text-xs text-stone-200/90 drop-shadow-sm">
            <span>{ownerProfile.location || 'Nairobi, Kenya'}</span>
            <span aria-hidden="true">·</span>
            <span>Forex signals &amp; multi-timeframe desk</span>
          </div>

          <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-semibold tracking-tight leading-[1.06] text-white drop-shadow-[0_2px_18px_rgba(0,0,0,0.45)] max-w-2xl">
            Clear market structure.{' '}
            <span className="italic font-normal text-amber-200">
              Steady execution.
            </span>
          </h1>

          <p className="text-sm sm:text-base text-stone-100/90 max-w-xl leading-relaxed drop-shadow-[0_1px_8px_rgba(0,0,0,0.4)]">
            Live 5m, 15m, 1h, and 4h currency feeds, multi-model consensus checks, position sizing, and a disciplined trading journal in one calm workspace.
          </p>

          <div className="flex flex-wrap items-baseline gap-x-7 gap-y-3 border-y border-white/20 py-4 text-xs font-mono tabular-nums">
            <div>
              <div className="text-stone-300 text-[11px] font-sans">EUR/USD</div>
              <div className="text-lg font-semibold text-white mt-0.5">
                {eurUsd ? eurUsd.toFixed(5) : '—'}
              </div>
            </div>
            <div>
              <div className="text-stone-300 text-[11px] font-sans">Gold (XAU/USD)</div>
              <div className="text-lg font-semibold text-amber-200 mt-0.5">
                {xauUsd ? `$${xauUsd.toFixed(2)}` : '—'}
              </div>
            </div>
            <div>
              <div className="text-stone-300 text-[11px] font-sans">USD / KES</div>
              <div className="text-lg font-semibold text-emerald-200 mt-0.5">
                {usdKes ? `KSh ${usdKes.toFixed(2)}` : '—'}
              </div>
            </div>
            <div className="font-sans text-xs text-stone-200/90 self-center">
              {liveMarket?.isLive ? 'Live feed connected' : 'Connecting feed...'}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-1">
            <button
              type="button"
              onClick={() => {
                setStage('unlock');
                document.getElementById('captcha-input')?.focus();
              }}
              className="group inline-flex items-center gap-2.5 px-6 py-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-stone-950 text-sm font-semibold shadow-lg shadow-black/30 transition-colors whitespace-nowrap"
            >
              <span>Enter Trading Desk</span>
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
            </button>
            <span className="text-xs text-stone-200/85 drop-shadow-sm">
              Quick human check · No app password needed
            </span>
          </div>

          {/* Interactive Real-Photo Scene Selector */}
          <div className="pt-3 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs text-stone-200/85">
              <MapPin className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span className="font-medium text-white">{activeScene.label}</span>
              <span aria-hidden="true">·</span>
              <span className="hidden sm:inline text-stone-200/80">{activeScene.caption}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Choose background scene">
              {REAL_SCENES.map((scene) => {
                const selected = scene.id === activeScene.id;
                return (
                  <button
                    key={scene.id}
                    type="button"
                    onClick={() => onChangeScenePref(scene.id)}
                    className={`group flex items-center gap-2 p-1 pr-2.5 rounded-lg border text-xs transition-all whitespace-nowrap ${
                      selected
                        ? 'border-amber-300/80 bg-black/55 text-white backdrop-blur-md'
                        : 'border-white/20 bg-black/28 hover:bg-black/45 text-stone-200 backdrop-blur-sm'
                    }`}
                  >
                    <img
                      src={scene.src}
                      alt={scene.label}
                      referrerPolicy="no-referrer"
                      draggable={false}
                      className="w-9 h-6 rounded object-cover shrink-0"
                    />
                    <span className="font-medium">{scene.label.split(' ')[0]}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Calm Frosted Verification Panel */}
        <section
          id="ledger-access-panel"
          className={`lg:col-span-5 rounded-xl border border-white/22 bg-[#0d1210]/74 backdrop-blur-xl p-6 sm:p-7 shadow-2xl shadow-black/40 transition-all duration-200 ${
            stage === 'unlock' ? 'ring-1 ring-amber-300/70' : ''
          }`}
        >
          <div className="flex items-start justify-between gap-3 mb-5">
            <div>
              <h2 className="font-display text-2xl font-semibold text-white tracking-tight">
                {hasInviteLink ? 'Shared Link Access' : 'Open your desk'}
              </h2>
              <p className="text-xs text-stone-300 mt-1 leading-relaxed">
                {hasInviteLink
                  ? 'Enter your invite code and the 5 characters below.'
                  : 'Complete this quick check to continue into Aitken Trade.'}
              </p>
            </div>
            <ShieldCheck className="w-5 h-5 text-amber-300 shrink-0 mt-1" />
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" autoComplete="off">
            {hasInviteLink && (
              <div className="space-y-1.5">
                <label htmlFor="invite-code-input" className="block text-xs font-medium text-stone-200">
                  Shared Invite Code
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-amber-300 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="invite-code-input"
                    type="text"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                    placeholder="AT-XXXX-XXXX"
                    className="w-full pl-9 pr-3.5 py-2.5 text-sm font-mono tracking-wider uppercase rounded-lg border border-white/20 bg-black/35 text-white placeholder:tracking-normal placeholder:text-stone-400 focus:outline-none focus:border-amber-300"
                  />
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="captcha-input" className="font-medium text-stone-200">
                  Verification code
                </label>
                <button
                  type="button"
                  onClick={() => void loadCaptcha()}
                  disabled={captchaLoading}
                  className="inline-flex items-center gap-1.5 text-amber-200 hover:text-amber-100 disabled:opacity-50 transition-colors"
                >
                  <RefreshCw className={`w-3 h-3 ${captchaLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>

              <div className="h-16 rounded-lg border border-white/15 bg-[#090e0c]/90 overflow-hidden flex items-center justify-center">
                {captchaSrc ? (
                  <img
                    src={captchaSrc}
                    alt="Security verification characters"
                    draggable={false}
                    className="h-full w-full object-contain pointer-events-none"
                  />
                ) : (
                  <span className="text-xs text-stone-400 font-mono">Loading check...</span>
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
                className="w-full px-3.5 py-2.5 text-sm font-mono tracking-[0.25em] uppercase rounded-lg border border-white/20 bg-black/35 text-white placeholder:tracking-normal placeholder:text-stone-400 focus:outline-none focus:border-amber-300"
              />
            </div>

            {errorMsg && (
              <div className="rounded-md border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-100">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold shadow-md transition-colors disabled:opacity-50"
            >
              <span>{submitting ? 'Verifying...' : 'Enter Aitken Trade'}</span>
              {!submitting && <ArrowRight className="w-4 h-4" />}
            </button>

            <p className="text-[11px] text-center text-stone-300/85 leading-relaxed">
              {hasInviteLink
                ? 'This shared link requires its invite code. Share App & Get App stay password-protected.'
                : 'Your scene choice carries inside the app and can be changed anytime in Settings.'}
            </p>
          </form>
        </section>
      </main>

      <div className="relative z-10">
        <AppFooter profile={ownerProfile} compact />
      </div>
    </div>
  );
}
