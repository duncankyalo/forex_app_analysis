import { useState, useEffect } from 'react';
import {
  Palette,
  User,
  ShieldCheck,
  RefreshCw,
  Lock,
  Save,
  Trash2,
  Gauge,
  CheckCircle2,
  Phone,
  Mail,
  MapPin,
  Clock,
  Info,
  Share2,
} from 'lucide-react';
import { CURRENCY_LIST } from '../lib/forexMath';
import { REAL_SCENES, type ThemeSceneId } from '../lib/themeScenes';
import type { AccountCurrency, AppTheme, OwnerContactProfile } from '../types/trading';
import type { AppUpdateStatus } from '../hooks/useAppAutoUpdate';

interface SettingsViewProps {
  theme: AppTheme;
  onSelectTheme: (theme: AppTheme) => void;
  baseCurrency: AccountCurrency;
  onChangeCurrency: (cur: AccountCurrency) => void;
  defaultBalance: number;
  onChangeDefaultBalance: (val: number) => void;
  alertPhone: string;
  onChangeAlertPhone: (phone: string) => void;
  ownerProfile: OwnerContactProfile;
  onSaveOwnerProfile: (profile: OwnerContactProfile) => void;
  onCheckUpdates: () => void;
  updateStatus: AppUpdateStatus;
  onLockApp: () => void;
  liveRefreshSeconds: number;
  onChangeLiveRefreshSeconds: (sec: number) => void;
  ambientMotion: boolean;
  onToggleAmbientMotion: () => void;
  scenePref: ThemeSceneId;
  onChangeScenePref: (next: ThemeSceneId) => void;
  onClearCachedData: () => void;
  onOpenShare?: () => void;
}

const THEME_CHOICES: { id: AppTheme; label: string; desc: string; swatch: string }[] = [
  { id: 'emerald', label: 'Forest Emerald', desc: 'Deep pine desk with subtle emerald & amber light', swatch: 'bg-gradient-to-r from-emerald-500 via-teal-400 to-amber-400' },
  { id: 'obsidian', label: 'Charcoal Gold', desc: 'Champagne gold over crisp dark obsidian', swatch: 'bg-gradient-to-r from-stone-700 via-amber-500 to-yellow-300' },
  { id: 'espresso', label: 'Espresso Desk', desc: 'Roasted walnut leather with burnished copper highlights', swatch: 'bg-gradient-to-r from-stone-800 via-amber-600 to-orange-300' },
  { id: 'aurum', label: 'Gilded Vault', desc: 'Molten bronze & gold tones on espresso black', swatch: 'bg-gradient-to-r from-amber-700 via-yellow-400 to-amber-500' },
  { id: 'plum', label: 'Velvet Plum', desc: 'Midnight plum with warm copper-rose depth', swatch: 'bg-gradient-to-r from-fuchsia-600 via-purple-500 to-orange-400' },
  { id: 'sunset', label: 'Savanna Dusk', desc: 'Burnt-sienna, rose & honey dusk warmth', swatch: 'bg-gradient-to-r from-orange-600 via-rose-500 to-amber-400' },
  { id: 'paper', label: 'Warm Ivory', desc: 'Sunlit editorial paper desk with sage & brass', swatch: 'bg-gradient-to-r from-amber-100 via-stone-200 to-emerald-200 border border-stone-400/60' },
  { id: 'alpine', label: 'Alpine Daylight', desc: 'Crisp cool-neutral morning desk with spruce green', swatch: 'bg-gradient-to-r from-slate-100 via-teal-200 to-emerald-400 border border-stone-400/60' },
];

const REFRESH_OPTIONS = [
  { value: 60, label: 'Fast (60s)' },
  { value: 120, label: 'Balanced (2 min)' },
  { value: 300, label: 'Light (5 min)' },
  { value: 0, label: 'Manual only' },
];

export function SettingsView({
  theme,
  onSelectTheme,
  baseCurrency,
  onChangeCurrency,
  defaultBalance,
  onChangeDefaultBalance,
  alertPhone,
  onChangeAlertPhone,
  ownerProfile,
  onSaveOwnerProfile,
  onCheckUpdates,
  updateStatus,
  onLockApp,
  liveRefreshSeconds,
  onChangeLiveRefreshSeconds,
  ambientMotion,
  onToggleAmbientMotion,
  scenePref,
  onChangeScenePref,
  onClearCachedData,
  onOpenShare,
}: SettingsViewProps) {
  const [draft, setDraft] = useState<OwnerContactProfile>(ownerProfile);
  const [balanceInput, setBalanceInput] = useState<string>(String(defaultBalance));
  const [phoneInput, setPhoneInput] = useState<string>(alertPhone);
  const [savedFlag, setSavedFlag] = useState(false);

  const [gateStatus, setGateStatus] = useState<{
    configured: boolean;
    envConfigured: boolean;
    needsSetup: boolean;
  } | null>(null);

  useEffect(() => {
    setDraft(ownerProfile);
  }, [ownerProfile]);

  useEffect(() => {
    setBalanceInput(String(defaultBalance));
  }, [defaultBalance]);

  useEffect(() => {
    setPhoneInput(alertPhone);
  }, [alertPhone]);

  useEffect(() => {
    let active = true;
    fetch('/api/access/status', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d: { configured?: boolean; envConfigured?: boolean; needsSetup?: boolean }) => {
        if (!active) return;
        setGateStatus({
          configured: Boolean(d.configured),
          envConfigured: Boolean(d.envConfigured),
          needsSetup: Boolean(d.needsSetup),
        });
      })
      .catch(() => {
        // non-blocking status check
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveOwnerProfile({
      fullName: draft.fullName.trim() || 'Duncan Kivindyo',
      roleTitle: draft.roleTitle.trim() || 'Forex Trader & Quant Researcher',
      phone: draft.phone.trim(),
      email: draft.email.trim(),
      location: draft.location.trim(),
      tradingHours: draft.tradingHours.trim(),
      tagline: draft.tagline.trim(),
      whatsappNote: draft.whatsappNote.trim(),
    });
    const parsedBal = Number(balanceInput);
    if (Number.isFinite(parsedBal) && parsedBal > 0) {
      onChangeDefaultBalance(parsedBal);
    }
    onChangeAlertPhone(phoneInput.trim());
    setSavedFlag(true);
    window.setTimeout(() => setSavedFlag(false), 2200);
  };

  return (
    <div className="space-y-6">
      {/* Page Title */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-stone-200 dark:border-white/10 pb-5">
        <div>
          <p className="text-xs font-medium text-amber-600 dark:text-amber-400">Workspace Preferences</p>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-stone-900 dark:text-stone-50 mt-1">
            Settings &amp; Profile
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400 mt-1 max-w-2xl">
            Customize your appearance, default account settings, footer contact card, performance refresh rate, and app security.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenShare && (
            <button
              type="button"
              onClick={onOpenShare}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share Coded Link</span>
            </button>
          )}
          <button
            type="button"
            onClick={onLockApp}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-md border border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 transition-colors whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Lock Session Now</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Owner Profile / Footer Details + Preferences */}
        <form
          onSubmit={handleSaveProfile}
          className="lg:col-span-7 rounded-xl border theme-surface p-6 space-y-5"
        >
          <div className="flex items-center gap-2.5 pb-3 border-b border-stone-200 dark:border-white/10">
            <User className="w-4 h-4 text-amber-500 shrink-0" />
            <div>
              <h2 className="font-display text-lg font-semibold text-stone-900 dark:text-stone-50">
                Footer Contact Card &amp; Account Defaults
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                These details appear in the site footer so visitors can reach you directly.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-stone-700 dark:text-stone-300">Full Name</span>
              <input
                type="text"
                value={draft.fullName}
                onChange={(e) => setDraft((p) => ({ ...p, fullName: e.target.value }))}
                placeholder="Duncan Kivindyo"
                className="w-full px-3.5 py-2.5 text-sm rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100 focus:outline-none focus:border-amber-500"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-stone-700 dark:text-stone-300">Role / Title</span>
              <input
                type="text"
                value={draft.roleTitle}
                onChange={(e) => setDraft((p) => ({ ...p, roleTitle: e.target.value }))}
                placeholder="Forex Trader & Quant Researcher"
                className="w-full px-3.5 py-2.5 text-sm rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100 focus:outline-none focus:border-amber-500"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-700 dark:text-stone-300">
                <Phone className="w-3.5 h-3.5 text-amber-500" />
                Footer Phone / WhatsApp
              </span>
              <input
                type="tel"
                value={draft.phone}
                onChange={(e) => setDraft((p) => ({ ...p, phone: e.target.value }))}
                placeholder="+254795076078"
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100 focus:outline-none focus:border-amber-500"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-700 dark:text-stone-300">
                <Mail className="w-3.5 h-3.5 text-emerald-500" />
                Footer Email
              </span>
              <input
                type="email"
                value={draft.email}
                onChange={(e) => setDraft((p) => ({ ...p, email: e.target.value }))}
                placeholder="you@example.com"
                className="w-full px-3.5 py-2.5 text-sm rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100 focus:outline-none focus:border-amber-500"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-700 dark:text-stone-300">
                <MapPin className="w-3.5 h-3.5 text-amber-500" />
                Location / Place
              </span>
              <input
                type="text"
                value={draft.location}
                onChange={(e) => setDraft((p) => ({ ...p, location: e.target.value }))}
                placeholder="Nairobi, Kenya"
                className="w-full px-3.5 py-2.5 text-sm rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100 focus:outline-none focus:border-amber-500"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-700 dark:text-stone-300">
                <Clock className="w-3.5 h-3.5 text-emerald-500" />
                Desk Hours
              </span>
              <input
                type="text"
                value={draft.tradingHours}
                onChange={(e) => setDraft((p) => ({ ...p, tradingHours: e.target.value }))}
                placeholder="Mon–Fri · London & NY (EAT)"
                className="w-full px-3.5 py-2.5 text-sm rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100 focus:outline-none focus:border-amber-500"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-stone-700 dark:text-stone-300">Footer Bio / Tagline</span>
            <textarea
              rows={2}
              value={draft.tagline}
              onChange={(e) => setDraft((p) => ({ ...p, tagline: e.target.value }))}
              placeholder="Private forex research, signal desk, and risk planner."
              className="w-full px-3.5 py-2.5 text-sm rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100 focus:outline-none focus:border-amber-500 resize-none"
            />
          </label>

          <div className="pt-3 border-t border-stone-200 dark:border-white/10 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-stone-700 dark:text-stone-300">Display Currency</span>
              <select
                value={baseCurrency}
                onChange={(e) => onChangeCurrency(e.target.value as AccountCurrency)}
                className="w-full px-3 py-2.5 text-sm font-mono rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100 focus:outline-none focus:border-amber-500"
              >
                {CURRENCY_LIST.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-stone-700 dark:text-stone-300">Default Paper Balance</span>
              <input
                type="number"
                min={10}
                step="any"
                value={balanceInput}
                onChange={(e) => setBalanceInput(e.target.value)}
                className="w-full px-3 py-2.5 text-sm font-mono tabular-nums rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100 focus:outline-none focus:border-amber-500"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-stone-700 dark:text-stone-300">SMS Alert Phone</span>
              <input
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="+254795076078"
                className="w-full px-3 py-2.5 text-sm font-mono rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100 focus:outline-none focus:border-amber-500"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <span className="text-xs text-stone-500 dark:text-stone-400">
              {savedFlag ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Saved to this device
                </span>
              ) : (
                'Updates your footer and default calculator sizing immediately.'
              )}
            </span>
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-md bg-amber-500 hover:bg-amber-400 text-stone-950 transition-colors whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Changes</span>
            </button>
          </div>
        </form>

        {/* Right: Appearance, Performance & Security */}
        <div className="lg:col-span-5 space-y-6">
          {/* Backdrop Photography + Color Themes */}
          <section className="rounded-xl border theme-surface p-6 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Palette className="w-4 h-4 text-amber-500 shrink-0" />
                <h2 className="font-display text-lg font-semibold text-stone-900 dark:text-stone-50">
                  Themes &amp; Scenes
                </h2>
              </div>
              <button
                type="button"
                onClick={onToggleAmbientMotion}
                className={`px-3 py-1 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap ${
                  ambientMotion
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-stone-300 dark:border-white/15 text-stone-600 dark:text-stone-400'
                }`}
              >
                {ambientMotion ? 'Motion: On' : 'Motion: Calm'}
              </button>
            </div>

            {/* Real-World Scene Picker */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-stone-700 dark:text-stone-200">
                  Backdrop Photography
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onChangeScenePref('auto')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                      scenePref === 'auto'
                        ? 'bg-stone-900 text-white dark:bg-amber-400 dark:text-stone-950'
                        : 'text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
                    }`}
                  >
                    Auto
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeScenePref('none')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                      scenePref === 'none'
                        ? 'bg-stone-900 text-white dark:bg-amber-400 dark:text-stone-950'
                        : 'text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
                    }`}
                  >
                    Solid
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {REAL_SCENES.map((scene) => {
                  const selected = scenePref === scene.id;
                  return (
                    <button
                      key={scene.id}
                      type="button"
                      onClick={() => onChangeScenePref(scene.id)}
                      className={`group relative aspect-[16/10] w-full overflow-hidden rounded-lg border text-left transition-all ${
                        selected
                          ? 'border-amber-500 ring-2 ring-amber-400/50'
                          : 'border-stone-200 dark:border-white/10 hover:border-amber-400/60'
                      }`}
                      style={{ background: scene.fallbackGradient }}
                    >
                      <img
                        src={scene.src}
                        alt={scene.label}
                        referrerPolicy="no-referrer"
                        draggable={false}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
                      <div className="absolute inset-x-0 bottom-0 p-2">
                        <div className="text-[11px] font-semibold text-white leading-tight truncate">
                          {scene.label}
                        </div>
                        <div className="text-[10px] text-stone-200/85 truncate">
                          {scene.location}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-stone-500 dark:text-stone-400 leading-relaxed">
                Auto quietly adjusts to morning, afternoon, and evening at your location.
              </p>
            </div>

            <div className="border-t border-stone-200 dark:border-white/10 pt-4">
              <div className="text-xs font-medium text-stone-700 dark:text-stone-200 mb-2.5">
                Color Palette
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {THEME_CHOICES.map((opt) => {
                  const active = theme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onSelectTheme(opt.id)}
                      className={`p-3 rounded-lg border text-left transition-all ${
                        active
                          ? 'border-amber-500 bg-amber-500/10 ring-1 ring-amber-400/40'
                          : 'border-stone-200 dark:border-white/10 hover:bg-stone-100 dark:hover:bg-white/5'
                      }`}
                    >
                      <div className={`h-2 w-full rounded-full mb-2.5 live-theme-swatch ${opt.swatch}`} />
                      <div className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                        {opt.label}
                      </div>
                      <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-1 leading-snug">
                        {opt.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Speed & Data Refresh */}
          <section className="rounded-xl border theme-surface p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <Gauge className="w-4 h-4 text-emerald-500 shrink-0" />
              <h2 className="font-display text-lg font-semibold text-stone-900 dark:text-stone-50">
                Speed &amp; Updates
              </h2>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-stone-700 dark:text-stone-300">
                Market Feed Refresh Interval
              </div>
              <div className="grid grid-cols-2 gap-2">
                {REFRESH_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onChangeLiveRefreshSeconds(opt.value)}
                    className={`px-3 py-2 text-xs font-medium rounded-md border transition-colors ${
                      liveRefreshSeconds === opt.value
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-white/5'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-stone-500 dark:text-stone-400 leading-relaxed">
                The server shares one cached compressed market feed across all concurrent visitors so the app stays responsive under heavy traffic.
              </p>
            </div>

            <div className="flex flex-wrap gap-2.5 pt-2 border-t border-stone-200 dark:border-white/10">
              <button
                type="button"
                onClick={onCheckUpdates}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/5 transition-colors whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-emerald-500 ${updateStatus === 'checking' || updateStatus === 'updating' ? 'animate-spin' : ''}`} />
                <span>
                  {updateStatus === 'checking'
                    ? 'Checking...'
                    : updateStatus === 'updating'
                      ? 'Updating...'
                      : updateStatus === 'latest'
                        ? 'Up to Date'
                        : 'Check for App Updates'}
                </span>
              </button>

              <button
                type="button"
                onClick={onClearCachedData}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Local Cache</span>
              </button>
            </div>
          </section>

          {/* Entry Gate & Server Secrets Info */}
          <section className="rounded-xl border theme-surface p-6 space-y-3">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 text-amber-500 shrink-0" />
              <h2 className="font-display text-lg font-semibold text-stone-900 dark:text-stone-50">
                Access Gate &amp; Secrets
              </h2>
            </div>

            <div className="text-xs text-stone-600 dark:text-stone-300 space-y-2 leading-relaxed">
              <p>
                Entry gate status:{' '}
                <span className="font-semibold text-stone-900 dark:text-stone-100">
                  {gateStatus
                    ? gateStatus.envConfigured
                      ? 'Locked by server secret (SITE_ACCESS_CODE)'
                      : gateStatus.configured
                        ? 'Locked by first-time setup code'
                        : 'Waiting for first-time setup'
                    : 'Checking...'}
                </span>
              </p>

              <div className="flex items-start gap-2 rounded-md border border-amber-500/25 bg-amber-500/10 p-3 text-amber-800 dark:text-amber-200">
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                <span>
                  To permanently set private server secrets like your access code, M-Pesa Daraja keys, or SMS keys, open your hosting platform&apos;s workspace <strong>Secrets / Environment Variables</strong> panel. Those keys never belong inside the browser.
                </span>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
