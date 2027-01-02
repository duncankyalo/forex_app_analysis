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
  const [hasInviteLink, setHasInviteLink] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaSvg, setCaptchaSvg] = useState('');
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [loadingChallenge, setLoadingChallenge] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const activeScene = resolvedScene ?? resolveActiveScene(scenePref, theme) ?? REAL_SCENES[0];

  const loadCaptcha = useCallback(async () => {
    setLoadingChallenge(true);
    try {
      const resp = await fetch('/api/access/challenge', { cache: 'no-store' });
      if (!resp.ok) return;
      const data = (await resp.json()) as { token: string; svg: string };
      setCaptchaToken(data.token);
      setCaptchaSvg(data.svg);
      setCaptchaAnswer('');
    } catch {
      setErrorMsg('Could not load verification challenge.');
    } finally {
      setLoadingChallenge(false);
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
    if (!captchaAnswer.trim()) {
      setErrorMsg('Type the 5 characters shown above.');
      return;
    }

    setSubmitting(true);
    try {
      if (hasInviteLink) {
        const resp = await fetch('/api/access/verify-invite', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            inviteCode: inviteCode.trim().toUpperCase(),
            captchaToken,
            captchaAnswer: captchaAnswer.trim(),
          }),
        });
        const payload = (await resp.json().catch(() => ({}))) as { token?: string; error?: string };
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
          captchaAnswer: captchaAnswer.trim(),
        }),
      });
      const payload = (await resp.json().catch(() => ({}))) as { token?: string; error?: string };
      if (!resp.ok || !payload.token) {
        setErrorMsg(payload.error || 'Verification characters did not match.');
        void loadCaptcha();
        return;
      }
      onUnlocked(payload.token);
    } catch {
      setErrorMsg('Could not reach verification server.');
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
      {/* Real-world full-bleed photography */}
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

      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-gradient-to-r from-[#0e1210]/84 via-[#0e1210]/48 to-[#0e1210]/64"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-gradient-to-t from-[#0b0e0d]/84 via-transparent to-[#0b0e0d]/42"
      />

      {/* Top Bar */}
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
            <span>Forex, Crypto, Metals &amp; Indices Desk</span>
          </div>

          <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-semibold tracking-tight leading-[1.06] text-white drop-shadow-[0_2px_18px_rgba(0,0,0,0.45)] max-w-2xl">
            Clear market structure.{' '}
            <span className="italic font-normal text-amber-200">
              Steady execution.
            </span>
          </h1>

          <p className="text-sm sm:text-base text-stone-100/90 max-w-xl leading-relaxed drop-shadow-[0_1px_8px_rgba(0,0,0,0.4)]">
            Live multi-asset feeds (Forex, Crypto 24/7, Metals &amp; Energy, Global Indices &amp; Exotics), style-synced charts, and disciplined 1–2% risk planning.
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
                document.getElementById('captcha-answer-input')?.focus();
              }}
              className="group inline-flex items-center gap-2.5 px-6 py-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-stone-950 text-sm font-semibold shadow-lg shadow-black/30 transition-colors whitespace-nowrap"
            >
              <span>Enter Trading Desk</span>
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
            </button>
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

        {/* Right: Quick Human Verification Panel */}
        <section
          id="ledger-access-panel"
          className={`lg:col-span-5 rounded-xl border border-white/22 bg-[#0d1210]/78 backdrop-blur-xl p-6 sm:p-7 shadow-2xl shadow-black/40 transition-all duration-200 ${
            stage === 'unlock' ? 'ring-1 ring-amber-300/70' : ''
          }`}
        >
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <p className="text-[10.5px] font-mono uppercase tracking-wider text-amber-300">
                {hasInviteLink ? 'Shared Invite Link' : 'Quick Access Check'}
              </p>
              <h2 className="font-display text-2xl font-semibold text-white tracking-tight mt-0.5">
                {hasInviteLink ? 'Shared Link Access' : 'Verify & Enter'}
              </h2>
            </div>
            <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-1" />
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
                    className="w-full pl-9 pr-3.5 py-2.5 text-sm font-mono tracking-wider uppercase rounded-lg border border-white/20 bg-black/35 text-white"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center gap-2">
              <div className="flex-1 h-14 rounded-lg border border-white/15 bg-[#090e0c]/90 overflow-hidden flex items-center justify-center">
                {captchaSrc ? (
                  <img
                    src={captchaSrc}
                    alt="Human verification challenge"
                    className="h-full w-full object-contain pointer-events-none select-none"
                  />
                ) : (
                  <span className="text-xs font-mono text-stone-400">Loading check...</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => void loadCaptcha()}
                disabled={loadingChallenge}
                title="Refresh verification characters"
                aria-label="Refresh verification characters"
                className="p-3 rounded-lg border border-white/20 bg-black/30 hover:bg-black/45 text-stone-200 transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${loadingChallenge ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="captcha-answer-input" className="block text-xs font-medium text-stone-200">
                Type the 5 characters above
              </label>
              <input
                id="captcha-answer-input"
                type="text"
                maxLength={6}
                value={captchaAnswer}
                onChange={(e) => setCaptchaAnswer(e.target.value.toUpperCase())}
                placeholder="ABC12"
                className="w-full px-3.5 py-2.5 text-center text-base font-mono tracking-[0.28em] uppercase rounded-lg border border-white/20 bg-black/35 text-white placeholder:text-stone-500 focus:outline-none focus:border-amber-300"
              />
            </div>

            {errorMsg && (
              <div className="rounded-md border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-100">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !captchaToken}
              className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold shadow-md transition-colors disabled:opacity-50"
            >
              <span>
                {submitting
                  ? 'Verifying...'
                  : hasInviteLink
                    ? 'Open Shared View'
                    : 'Enter Aitken Trade'}
              </span>
              {!submitting && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>
        </section>
      </main>

      <div className="relative z-10">
        <AppFooter profile={ownerProfile} compact />
      </div>
    </div>
  );
}
