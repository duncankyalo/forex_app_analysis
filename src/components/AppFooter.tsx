import { memo } from 'react';
import {
  Mail,
  MapPin,
  Phone,
  MessageCircle,
  Clock,
  Settings,
  ArrowUpRight,
  ShieldCheck,
  User,
} from 'lucide-react';
import type { AppView, OwnerContactProfile } from '../types/trading';

interface AppFooterProps {
  profile: OwnerContactProfile;
  onNavigate?: (view: AppView) => void;
  onOpenSettings?: () => void;
  onLockApp?: () => void;
  compact?: boolean;
}

function buildWhatsappHref(phone: string, note: string): string {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '#';
  const text = encodeURIComponent(note || 'Hello Duncan, reaching out from Aitken Trade.');
  return `https://wa.me/${digits}?text=${text}`;
}

export const AppFooter = memo(function AppFooter({
  profile,
  onNavigate,
  onOpenSettings,
  onLockApp,
  compact = false,
}: AppFooterProps) {
  const cleanTel = profile.phone.replace(/[^\d+]/g, '');
  const waHref = buildWhatsappHref(profile.phone, profile.whatsappNote);
  const year = new Date().getFullYear();

  if (compact) {
    return (
      <footer className="relative z-10 mt-auto border-t border-amber-500/20 bg-[#040B08]/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-5 sm:px-10 py-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
          <div className="md:col-span-5 space-y-1">
            <div className="inline-flex items-center gap-2.5 font-display text-lg font-semibold tracking-tight text-stone-100">
              <img
                src="/src/assets/images/aitken_trade_mark_1797754225483.jpg"
                alt="Aitken Trade"
                className="w-6 h-6 rounded object-cover ring-1 ring-amber-400/50"
              />
              <span>
                Aitken <span className="text-amber-400">Trade</span>
              </span>
            </div>
            <p className="text-xs text-stone-400">
              {profile.fullName} · {profile.roleTitle}
            </p>
          </div>

          <div className="md:col-span-7 flex flex-wrap gap-x-6 gap-y-2.5 text-xs text-stone-300 md:justify-end">
            {profile.phone && (
              <a
                href={`tel:${cleanTel}`}
                className="inline-flex items-center gap-1.5 hover:text-amber-300 transition-colors tabular-nums whitespace-nowrap"
              >
                <Phone className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>{profile.phone}</span>
              </a>
            )}
            {profile.email && (
              <a
                href={`mailto:${profile.email}`}
                className="inline-flex items-center gap-1.5 hover:text-amber-300 transition-colors whitespace-nowrap"
              >
                <Mail className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>{profile.email}</span>
              </a>
            )}
            {profile.location && (
              <span className="inline-flex items-center gap-1.5 text-stone-300 whitespace-nowrap">
                <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>{profile.location}</span>
              </span>
            )}
          </div>
        </div>
        <div className="border-t border-white/5 px-5 sm:px-10 py-3">
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500">
            <span>© {year} {profile.fullName} · Aitken Trade</span>
            <span>Research &amp; Signal Desk · Confirm Live Trades Manually</span>
          </div>
        </div>
      </footer>
    );
  }

  return (
    <footer className="mt-10 border-t border-stone-200/80 dark:border-amber-500/20 bg-white/85 dark:bg-[#07120E]/90 backdrop-blur-sm">
      {/* Accent hairline shimmer */}
      <div
        aria-hidden="true"
        className="h-px w-full bg-gradient-to-r from-transparent via-amber-500/60 to-transparent"
      />

      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-8">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-10 pb-8 border-b border-stone-200/80 dark:border-white/10">
          {/* Brand & Owner Signature */}
          <div className="lg:col-span-5 space-y-4">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-3 font-display text-2xl sm:text-3xl font-semibold tracking-tight text-stone-900 dark:text-stone-50">
                <img
                  src="/src/assets/images/aitken_trade_mark_1797754225483.jpg"
                  alt="Aitken Trade"
                  className="w-9 h-9 rounded-lg object-cover ring-1 ring-amber-400/55 shrink-0"
                />
                <span>
                  Aitken <span className="text-amber-600 dark:text-amber-400">Trade</span>
                </span>
              </div>
              <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed max-w-md">
                {profile.tagline}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-600 dark:text-stone-400">
              <span className="inline-flex items-center gap-1.5 font-semibold text-stone-900 dark:text-stone-100">
                <User className="w-3.5 h-3.5 text-amber-500" />
                {profile.fullName}
              </span>
              <span aria-hidden="true">·</span>
              <span>{profile.roleTitle}</span>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              {profile.phone && (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp Duncan</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
              )}
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md border border-stone-300 dark:border-amber-500/30 text-stone-700 dark:text-amber-300 hover:bg-stone-100 dark:hover:bg-amber-500/10 transition-colors whitespace-nowrap"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>Edit Details</span>
                </button>
              )}
            </div>
          </div>

          {/* Direct Contact Details */}
          <div className="lg:col-span-4 space-y-4">
            <h3 className="font-display text-sm font-semibold tracking-wide text-stone-900 dark:text-stone-100">
              Direct Contact
            </h3>
            <ul className="space-y-3 text-sm">
              {profile.phone && (
                <li>
                  <a
                    href={`tel:${cleanTel}`}
                    className="group flex items-start gap-3 text-stone-700 dark:text-stone-300 hover:text-amber-600 dark:hover:text-amber-300 transition-colors"
                  >
                    <Phone className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-[11px] text-stone-500 dark:text-stone-400">Phone &amp; SMS</div>
                      <div className="font-mono font-medium tabular-nums">{profile.phone}</div>
                    </div>
                  </a>
                </li>
              )}
              {profile.email && (
                <li>
                  <a
                    href={`mailto:${profile.email}`}
                    className="group flex items-start gap-3 text-stone-700 dark:text-stone-300 hover:text-amber-600 dark:hover:text-amber-300 transition-colors"
                  >
                    <Mail className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-[11px] text-stone-500 dark:text-stone-400">Email</div>
                      <div className="font-medium break-all">{profile.email}</div>
                    </div>
                  </a>
                </li>
              )}
              {profile.location && (
                <li className="flex items-start gap-3 text-stone-700 dark:text-stone-300">
                  <MapPin className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[11px] text-stone-500 dark:text-stone-400">Location</div>
                    <div className="font-medium">{profile.location}</div>
                  </div>
                </li>
              )}
              {profile.tradingHours && (
                <li className="flex items-start gap-3 text-stone-700 dark:text-stone-300">
                  <Clock className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[11px] text-stone-500 dark:text-stone-400">Desk Hours</div>
                    <div className="font-medium">{profile.tradingHours}</div>
                  </div>
                </li>
              )}
            </ul>
          </div>

          {/* Quick Links */}
          <div className="lg:col-span-3 space-y-4">
            <h3 className="font-display text-sm font-semibold tracking-wide text-stone-900 dark:text-stone-100">
              Quick Navigation
            </h3>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
              {onNavigate && (
                <>
                  <button
                    type="button"
                    onClick={() => onNavigate('overview')}
                    className="text-left text-stone-600 dark:text-stone-400 hover:text-amber-600 dark:hover:text-amber-300 transition-colors"
                  >
                    Overview
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('charts')}
                    className="text-left text-stone-600 dark:text-stone-400 hover:text-amber-600 dark:hover:text-amber-300 transition-colors"
                  >
                    Live Charts
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('bot')}
                    className="text-left text-stone-600 dark:text-stone-400 hover:text-amber-600 dark:hover:text-amber-300 transition-colors"
                  >
                    Algo Bot
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('quant')}
                    className="text-left text-stone-600 dark:text-stone-400 hover:text-amber-600 dark:hover:text-amber-300 transition-colors"
                  >
                    Quant Lab
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('calculator')}
                    className="text-left text-stone-600 dark:text-stone-400 hover:text-amber-600 dark:hover:text-amber-300 transition-colors"
                  >
                    Position Calc
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('journal')}
                    className="text-left text-stone-600 dark:text-stone-400 hover:text-amber-600 dark:hover:text-amber-300 transition-colors"
                  >
                    Journal
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('sessions')}
                    className="text-left text-stone-600 dark:text-stone-400 hover:text-amber-600 dark:hover:text-amber-300 transition-colors"
                  >
                    Sessions &amp; News
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('library')}
                    className="text-left text-stone-600 dark:text-stone-400 hover:text-amber-600 dark:hover:text-amber-300 transition-colors"
                  >
                    Field Library
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('broker')}
                    className="text-left text-stone-600 dark:text-stone-400 hover:text-amber-600 dark:hover:text-amber-300 transition-colors"
                  >
                    Broker Desk
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('settings')}
                    className="text-left text-stone-600 dark:text-stone-400 hover:text-amber-600 dark:hover:text-amber-300 transition-colors"
                  >
                    Settings
                  </button>
                </>
              )}
            </div>

            {onLockApp && (
              <button
                type="button"
                onClick={onLockApp}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline pt-1"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Lock Protected Session</span>
              </button>
            )}
          </div>
        </div>

        {/* Bottom Copyright & Honest Risk Note */}
        <div className="pt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400">
          <span>
            © {year} {profile.fullName} · Aitken Trade
          </span>
          <span>
            Risk notice: Research &amp; planning desk only. Verify real prices and confirm live orders directly in your licensed broker.
          </span>
        </div>
      </div>
    </footer>
  );
});
