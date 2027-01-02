import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  RefreshCw,
  Share2,
  ShieldCheck,
  User,
} from 'lucide-react';
import type { LiveMarketPayload } from '../lib/liveMarket';
import {
  registerWithEmailPassword,
  resetPasswordByEmail,
  signInWithEmailPassword,
  signInWithGoogle,
} from '../lib/firebase';
import {
  REAL_SCENES,
  resolveActiveScene,
  type ThemeScene,
  type ThemeSceneId,
} from '../lib/themeScenes';
import { CURRENCY_LIST } from '../lib/forexMath';
import type { AccountCurrency, AppTheme, OwnerContactProfile } from '../types/trading';
import { PWAInstallButton } from './PWAInstallButton';
import { AppFooter } from './AppFooter';

type GateMode = 'signin' | 'register' | 'visitor';

interface WelcomeGateProps {
  liveMarket: LiveMarketPayload | null;
  ownerProfile: OwnerContactProfile;
  theme: AppTheme;
  scenePref: ThemeSceneId;
  activeScene?: ThemeScene | null;
  onChangeScenePref: (next: ThemeSceneId) => void;
  onUnlocked: (sessionToken: string, welcomeNote?: string) => void;
  onPreferredCurrency?: (currency: AccountCurrency) => void;
  onOpenShare?: () => void;
}

function getPasswordStrength(pw: string): { score: number; label: string; colorClass: string } {
  if (!pw) return { score: 0, label: 'Enter password', colorClass: 'bg-stone-600' };
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  if (score <= 1) return { score: 1, label: 'Weak', colorClass: 'bg-rose-500' };
  if (score <= 3) return { score: 2, label: 'Moderate', colorClass: 'bg-amber-400' };
  return { score: 3, label: 'Strong', colorClass: 'bg-emerald-500' };
}

function friendlyAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password sign-in is not turned on yet in Firebase Console. Use Google Sign-In or Visitor Check for now.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account already exists for that email. Switch to Sign In instead.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Email or password did not match. Double-check and try again.';
  }
  if (code === 'auth/weak-password') {
    return 'Choose a stronger password (at least 6–8 characters with letters and numbers).';
  }
  if (code === 'auth/invalid-email') {
    return 'Enter a valid email address.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Sign-in popup was closed before finishing.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Wait a few minutes and retry.';
  }
  return err instanceof Error ? err.message : 'Authentication could not be completed.';
}

async function exchangeFirebaseIdToken(idToken: string): Promise<{ token: string; emailVerified: boolean }> {
  const resp = await fetch('/api/access/verify-firebase-session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  const payload = (await resp.json().catch(() => ({}))) as {
    token?: string;
    emailVerified?: boolean;
    error?: string;
  };
  if (!resp.ok || !payload.token) {
    throw new Error(payload.error || 'Could not start a verified server session.');
  }
  return { token: payload.token, emailVerified: Boolean(payload.emailVerified) };
}

export function WelcomeGate({
  liveMarket,
  ownerProfile,
  theme,
  scenePref,
  activeScene: resolvedScene,
  onChangeScenePref,
  onUnlocked,
  onPreferredCurrency,
  onOpenShare,
}: WelcomeGateProps) {
  const [mode, setMode] = useState<GateMode>('signin');
  const [hasInviteLink, setHasInviteLink] = useState(false);
  const [inviteCode, setInviteCode] = useState('');

  // Visitor captcha
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaSvg, setCaptchaSvg] = useState('');
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [loadingChallenge, setLoadingChallenge] = useState(false);

  // Sign-In state
  const [siEmail, setSiEmail] = useState('');
  const [siPassword, setSiPassword] = useState('');
  const [showSiPw, setShowSiPw] = useState(false);

  // Registration state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');
  const [showRegPw, setShowRegPw] = useState(false);
  const [regCurrency, setRegCurrency] = useState<AccountCurrency>('USD');
  const [regExperience, setRegExperience] = useState<'Beginner' | 'Intermediate' | 'Active'>('Beginner');
  const [regGoal, setRegGoal] = useState<'Learning' | 'Risk Discipline' | 'Multi-Asset Desk'>('Risk Discipline');
  const [regAccepted, setRegAccepted] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [btcLivePrice, setBtcLivePrice] = useState<number | null>(null);

  const activeScene = resolvedScene ?? resolveActiveScene(scenePref, theme) ?? REAL_SCENES[0];
  const pwStrength = useMemo(() => getPasswordStrength(regPassword), [regPassword]);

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
        setMode('visitor');
      }
    } catch {
      // ignore URL parsing errors
    }
    let active = true;
    fetch('/api/market-catalog-quote?symbol=BTC%2FUSD', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { price?: number; available?: boolean } | null) => {
        if (active && data?.available && typeof data.price === 'number' && data.price > 0) {
          setBtcLivePrice(data.price);
        }
      })
      .catch(() => {
        // leave BTC live placeholder if offline
      });
    return () => {
      active = false;
    };
  }, [loadCaptcha]);

  const switchMode = (next: GateMode) => {
    setMode(next);
    setErrorMsg('');
    setInfoMsg('');
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg('');
    setInfoMsg('');
    setSubmitting(true);
    try {
      const user = await signInWithGoogle();
      const idToken = await user.getIdToken();
      const session = await exchangeFirebaseIdToken(idToken);
      onUnlocked(session.token, `Welcome back${user.displayName ? `, ${user.displayName.split(' ')[0]}` : ''}`);
    } catch (err) {
      setErrorMsg(friendlyAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    if (!siEmail.trim() || !siPassword) {
      setErrorMsg('Enter both your email and password.');
      return;
    }
    setSubmitting(true);
    try {
      const user = await signInWithEmailPassword(siEmail, siPassword);
      const idToken = await user.getIdToken();
      const session = await exchangeFirebaseIdToken(idToken);
      onUnlocked(
        session.token,
        session.emailVerified
          ? `Signed in as ${user.displayName || user.email}`
          : 'Signed in — check your email inbox to verify cloud sync',
      );
    } catch (err) {
      setErrorMsg(friendlyAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    setErrorMsg('');
    setInfoMsg('');
    if (!siEmail.trim()) {
      setErrorMsg('Enter your email above first so we can send a reset link.');
      return;
    }
    setSubmitting(true);
    try {
      await resetPasswordByEmail(siEmail);
      setInfoMsg('Password reset link sent. Check your inbox (and spam folder).');
    } catch (err) {
      setErrorMsg(friendlyAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    if (!regName.trim()) {
      setErrorMsg('Enter your full name.');
      return;
    }
    if (!regEmail.trim()) {
      setErrorMsg('Enter a valid email address.');
      return;
    }
    if (regPassword.length < 8) {
      setErrorMsg('Password must be at least 8 characters.');
      return;
    }
    if (regPassword !== regConfirm) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    if (!regAccepted) {
      setErrorMsg('Please confirm the risk & educational notice to continue.');
      return;
    }

    setSubmitting(true);
    try {
      const user = await registerWithEmailPassword(regName, regEmail, regPassword);
      onPreferredCurrency?.(regCurrency);
      const idToken = await user.getIdToken();
      const session = await exchangeFirebaseIdToken(idToken);
      onUnlocked(
        session.token,
        `Account created (${regExperience} · ${regGoal}). Verify your email for cloud sync.`,
      );
    } catch (err) {
      setErrorMsg(friendlyAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleVisitorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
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
        onUnlocked(payload.token, 'Shared invite link verified');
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
      onUnlocked(payload.token, 'Welcome to Aitken Trade');
    } catch {
      setErrorMsg('Could not reach verification server.');
    } finally {
      setSubmitting(false);
    }
  };

  const eurUsd = liveMarket?.latestPrices?.['EUR/USD'];
  const xauUsd = liveMarket?.latestPrices?.['XAU/USD'];
  const btcUsd = btcLivePrice;
  const usdKes = liveMarket?.rates?.KES;
  const captchaSrc = captchaSvg
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(captchaSvg)}`
    : '';

  const tabIndex = mode === 'signin' ? 0 : mode === 'register' ? 1 : 2;

  return (
    <div
      className="relative min-h-[100dvh] w-full overflow-x-hidden text-stone-100 flex flex-col justify-between"
      style={{ background: activeScene.fallbackGradient }}
    >
      {/* Animated full-bleed real-world photography */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        {REAL_SCENES.map((scene) => {
          const isCurrent = scene.id === activeScene.id;
          return (
            <img
              key={scene.id}
              src={scene.src}
              alt=""
              referrerPolicy="no-referrer"
              draggable={false}
              className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ease-out ${
                isCurrent ? 'opacity-100 aitken-ken-burns' : 'opacity-0'
              }`}
            />
          );
        })}
        <div className="absolute inset-0 bg-gradient-to-r from-[#0a100d]/88 via-[#0a100d]/58 to-[#0a100d]/72" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#080c0a]/88 via-transparent to-[#080c0a]/48" />
        <div className="aitken-light-sweep absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-amber-200/20 to-transparent" />
      </div>

      {/* Top Bar */}
      <header className="relative z-10 flex items-center justify-between gap-6 px-5 sm:px-10 py-5 aitken-rise-in">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <img
            src="/src/assets/images/aitken_trade_mark_1797754225483.jpg"
            alt="Aitken Trade"
            referrerPolicy="no-referrer"
            draggable={false}
            className="h-8 w-8 rounded-md object-cover ring-1 ring-amber-300/40"
          />
          <span className="font-display text-lg font-semibold tracking-tight text-white">
            Aitken <span className="text-amber-300">Trade</span>
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onOpenShare && (
            <button
              type="button"
              onClick={onOpenShare}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-white/25 bg-black/30 hover:bg-black/45 text-white backdrop-blur-md transition-colors whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Share App</span>
            </button>
          )}
          <PWAInstallButton compact />
        </div>
      </header>

      {/* Main Split */}
      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-5 sm:px-10 py-6 sm:py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        {/* Left Editorial Column */}
        <div className="lg:col-span-6 space-y-6">
          <div className="flex flex-wrap items-center gap-2 text-xs text-stone-200/90 aitken-rise-in">
            <span>{ownerProfile.location || 'Nairobi, Kenya'}</span>
            <span aria-hidden="true">·</span>
            <span>Multi-Asset Desk, Library &amp; Broker Bridge</span>
          </div>

          <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.4rem] font-semibold tracking-tight leading-[1.06] text-white drop-shadow-[0_2px_18px_rgba(0,0,0,0.45)] aitken-rise-in aitken-rise-delay-1">
            Clear market structure.{' '}
            <span className="italic font-normal text-amber-200">
              Steady execution.
            </span>
          </h1>

          <p className="text-sm sm:text-base text-stone-100/90 max-w-xl leading-relaxed aitken-rise-in aitken-rise-delay-2">
            Live feeds across Forex, 24/7 Crypto, Metals, Indices &amp; Exotics—paired with the downloadable Field Library, strict 1–2% risk planning, and locked broker tools.
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-y border-white/20 py-4 text-xs font-mono tabular-nums aitken-rise-in aitken-rise-delay-2">
            <div>
              <div className="text-stone-300 text-[11px] font-sans">EUR/USD</div>
              <div className="text-base font-semibold text-white mt-0.5">
                {eurUsd ? eurUsd.toFixed(5) : '—'}
              </div>
            </div>
            <div>
              <div className="text-stone-300 text-[11px] font-sans">Gold (XAU)</div>
              <div className="text-base font-semibold text-amber-200 mt-0.5">
                {xauUsd ? `$${xauUsd.toFixed(2)}` : '—'}
              </div>
            </div>
            <div>
              <div className="text-stone-300 text-[11px] font-sans">BTC/USD</div>
              <div className="text-base font-semibold text-emerald-200 mt-0.5">
                {btcUsd ? `$${Math.round(btcUsd).toLocaleString()}` : '—'}
              </div>
            </div>
            <div>
              <div className="text-stone-300 text-[11px] font-sans">USD / KES</div>
              <div className="text-base font-semibold text-stone-100 mt-0.5">
                {usdKes ? `KSh ${usdKes.toFixed(2)}` : '—'}
              </div>
            </div>
          </div>

          <div className="pt-1 space-y-2.5 aitken-rise-in aitken-rise-delay-3">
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
                    className={`flex items-center gap-2 p-1 pr-2.5 rounded-lg border text-xs transition-all whitespace-nowrap ${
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
                      className="w-8 h-5 rounded object-cover shrink-0"
                    />
                    <span className="font-medium">{scene.label.split(' ')[0]}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Animated Auth & Registration Glass Card */}
        <section
          id="ledger-access-panel"
          className="lg:col-span-6 rounded-2xl border border-white/20 bg-[#0b110e]/82 backdrop-blur-xl p-6 sm:p-7 shadow-2xl shadow-black/50 aitken-rise-in aitken-rise-delay-2"
        >
          {/* Animated Tab Bar */}
          <div className="relative grid grid-cols-3 rounded-lg bg-black/40 border border-white/10 p-1 mb-5">
            <span
              aria-hidden="true"
              className="absolute inset-y-1 w-[calc(33.333%-4px)] rounded-md bg-emerald-600/90 transition-transform duration-300 ease-out"
              style={{ transform: `translate3d(${tabIndex * 100}%, 0, 0)` }}
            />
            {(
              [
                { id: 'signin', label: 'Sign In' },
                { id: 'register', label: 'Register' },
                { id: 'visitor', label: hasInviteLink ? 'Invite' : 'Quick Access' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => switchMode(t.id)}
                className={`relative z-10 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  mode === t.id ? 'text-white' : 'text-stone-300 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* SIGN IN */}
          {mode === 'signin' && (
            <div className="space-y-4 aitken-rise-in" key="signin-pane">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-white tracking-tight">
                    Welcome back
                  </h2>
                  <p className="text-xs text-stone-300 mt-0.5">
                    Sign in to access your desk, Field Library &amp; protected tabs.
                  </p>
                </div>
                <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-1" />
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleGoogleSignIn()}
                className="w-full inline-flex items-center justify-center gap-2.5 py-2.5 rounded-lg bg-white hover:bg-stone-100 text-stone-900 text-sm font-semibold transition-colors disabled:opacity-50"
              >
                <span className="font-display text-base leading-none text-emerald-700">G</span>
                <span>Continue with Google</span>
              </button>

              <div className="flex items-center gap-3 text-[11px] text-stone-400">
                <span className="h-px flex-1 bg-white/15" />
                <span>or email &amp; password</span>
                <span className="h-px flex-1 bg-white/15" />
              </div>

              <form onSubmit={(e) => void handleEmailSignIn(e)} className="space-y-3.5">
                <div className="relative">
                  <Mail className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={siEmail}
                    onChange={(e) => setSiEmail(e.target.value)}
                    placeholder="Email address"
                    className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-white/20 bg-black/35 text-white placeholder:text-stone-400 focus:outline-none focus:border-amber-300"
                  />
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showSiPw ? 'text' : 'password'}
                    required
                    value={siPassword}
                    onChange={(e) => setSiPassword(e.target.value)}
                    placeholder="Password"
                    className="w-full pl-9 pr-10 py-2.5 text-sm rounded-lg border border-white/20 bg-black/35 text-white placeholder:text-stone-400 focus:outline-none focus:border-amber-300"
                  />
                  <button
                    type="button"
                    aria-label={showSiPw ? 'Hide password' : 'Show password'}
                    onClick={() => setShowSiPw((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-200"
                  >
                    {showSiPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleForgotPassword()}
                    className="text-xs text-amber-300 hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>

                {errorMsg && (
                  <div className="rounded-md border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-100">
                    {errorMsg}
                  </div>
                )}
                {infoMsg && (
                  <div className="rounded-md border border-emerald-400/40 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-100 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{infoMsg}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-stone-950 text-sm font-semibold transition-colors disabled:opacity-50"
                >
                  <span>{submitting ? 'Signing in...' : 'Sign In to Desk'}</span>
                  {!submitting && <ArrowRight className="w-4 h-4" />}
                </button>
              </form>
            </div>
          )}

          {/* REGISTER */}
          {mode === 'register' && (
            <form onSubmit={(e) => void handleRegister(e)} className="space-y-3 aitken-rise-in" key="register-pane">
              <div>
                <h2 className="font-display text-2xl font-semibold text-white tracking-tight">
                  Create your account
                </h2>
                <p className="text-xs text-stone-300 mt-0.5">
                  Personalize your currency, desk profile, and access the complete library.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="relative">
                  <User className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="Full name"
                    className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-white/20 bg-black/35 text-white placeholder:text-stone-400 focus:outline-none focus:border-amber-300"
                  />
                </div>
                <div className="relative">
                  <Mail className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="Email address"
                    className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-white/20 bg-black/35 text-white placeholder:text-stone-400 focus:outline-none focus:border-amber-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="relative">
                  <Lock className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showRegPw ? 'text' : 'password'}
                    required
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Password (8+ chars)"
                    className="w-full pl-9 pr-9 py-2 text-sm rounded-lg border border-white/20 bg-black/35 text-white placeholder:text-stone-400 focus:outline-none focus:border-amber-300"
                  />
                  <button
                    type="button"
                    aria-label={showRegPw ? 'Hide password' : 'Show password'}
                    onClick={() => setShowRegPw((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-200"
                  >
                    {showRegPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <input
                  type={showRegPw ? 'text' : 'password'}
                  required
                  value={regConfirm}
                  onChange={(e) => setRegConfirm(e.target.value)}
                  placeholder="Confirm password"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-white/20 bg-black/35 text-white placeholder:text-stone-400 focus:outline-none focus:border-amber-300"
                />
              </div>

              {/* Password strength meter */}
              <div className="flex items-center gap-2 text-[11px] text-stone-300">
                <div className="flex-1 flex gap-1 h-1">
                  {[1, 2, 3].map((step) => (
                    <span
                      key={step}
                      className={`flex-1 rounded-full transition-colors ${
                        pwStrength.score >= step ? pwStrength.colorClass : 'bg-white/15'
                      }`}
                    />
                  ))}
                </div>
                <span className="font-mono shrink-0">{pwStrength.label}</span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <select
                  aria-label="Preferred currency"
                  value={regCurrency}
                  onChange={(e) => setRegCurrency(e.target.value as AccountCurrency)}
                  className="px-2 py-2 text-xs rounded-lg border border-white/20 bg-[#0d1411] text-white"
                >
                  {CURRENCY_LIST.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <select
                  aria-label="Trading experience"
                  value={regExperience}
                  onChange={(e) => setRegExperience(e.target.value as 'Beginner' | 'Intermediate' | 'Active')}
                  className="px-2 py-2 text-xs rounded-lg border border-white/20 bg-[#0d1411] text-white"
                >
                  <option value="Beginner">Beginner</option>
                  <option value="Intermediate">Intermediate</option>
                  <option value="Active">Active Trader</option>
                </select>
                <select
                  aria-label="Primary goal"
                  value={regGoal}
                  onChange={(e) => setRegGoal(e.target.value as 'Learning' | 'Risk Discipline' | 'Multi-Asset Desk')}
                  className="px-2 py-2 text-xs rounded-lg border border-white/20 bg-[#0d1411] text-white"
                >
                  <option value="Learning">Learning</option>
                  <option value="Risk Discipline">Risk Discipline</option>
                  <option value="Multi-Asset Desk">Multi-Asset</option>
                </select>
              </div>

              <label className="flex items-start gap-2.5 text-[11px] text-stone-300 leading-relaxed cursor-pointer">
                <input
                  type="checkbox"
                  checked={regAccepted}
                  onChange={(e) => setRegAccepted(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 accent-emerald-500 shrink-0"
                />
                <span>
                  I understand Aitken Trade is a research, education, and planning desk—not a licensed custody broker—and live trades carry loss risk.
                </span>
              </label>

              {errorMsg && (
                <div className="rounded-md border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-100">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors disabled:opacity-50"
              >
                <span>{submitting ? 'Creating account...' : 'Create Free Account'}</span>
                {!submitting && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>
          )}

          {/* VISITOR / INVITE CHECK */}
          {mode === 'visitor' && (
            <form onSubmit={(e) => void handleVisitorSubmit(e)} className="space-y-4 aitken-rise-in" key="visitor-pane" autoComplete="off">
              <div>
                <h2 className="font-display text-2xl font-semibold text-white tracking-tight">
                  {hasInviteLink ? 'Shared Link Access' : 'Quick Visitor Check'}
                </h2>
                <p className="text-xs text-stone-300 mt-0.5">
                  Preview the workspace quickly without signing in. Sensitive tabs remain lock-protected.
                </p>
              </div>

              {hasInviteLink && (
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
                  aria-label="Refresh verification characters"
                  className="p-3 rounded-lg border border-white/20 bg-black/30 hover:bg-black/45 text-stone-200 transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${loadingChallenge ? 'animate-spin' : ''}`} />
                </button>
              </div>

              <input
                id="captcha-answer-input"
                type="text"
                maxLength={6}
                value={captchaAnswer}
                onChange={(e) => setCaptchaAnswer(e.target.value.toUpperCase())}
                placeholder="TYPE 5 CHARACTERS"
                className="w-full px-3.5 py-2.5 text-center text-base font-mono tracking-[0.28em] uppercase rounded-lg border border-white/20 bg-black/35 text-white placeholder:text-stone-500 focus:outline-none focus:border-amber-300"
              />

              {errorMsg && (
                <div className="rounded-md border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-100">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !captchaToken}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors disabled:opacity-50"
              >
                <span>
                  {submitting
                    ? 'Verifying...'
                    : hasInviteLink
                      ? 'Open Shared View'
                      : 'Enter as Visitor'}
                </span>
                {!submitting && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>
          )}
        </section>
      </main>

      <div className="relative z-10">
        <AppFooter profile={ownerProfile} compact />
      </div>
    </div>
  );
}
