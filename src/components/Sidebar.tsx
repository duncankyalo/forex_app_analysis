import { memo } from 'react';
import {
  LayoutDashboard,
  Bot,
  FlaskConical,
  Calculator,
  CandlestickChart,
  BookOpen,
  Clock,
  Settings,
  Code2,
  Landmark,
  Library,
  Lock,
  RefreshCw,
  Share2,
  X,
} from 'lucide-react';
import type { AppTheme, AppView } from '../types/trading';
import { PWAInstallButton } from './PWAInstallButton';
import type { AppUpdateStatus } from '../hooks/useAppAutoUpdate';

interface SidebarProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  theme: AppTheme;
  onSelectTheme: (theme: AppTheme) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  isBotRunning: boolean;
  onLockApp: () => void;
  onCheckUpdates: () => void;
  onOpenShare: () => void;
  updateStatus: AppUpdateStatus;
  lockedTabs?: string[];
  tabsUnlocked?: boolean;
}

const NAV_ITEMS: { id: AppView; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'charts', label: 'Live Charts', icon: CandlestickChart },
  { id: 'bot', label: 'Algo Bot', icon: Bot },
  { id: 'quant', label: 'Quant Lab', icon: FlaskConical },
  { id: 'calculator', label: 'Position Calc', icon: Calculator },
  { id: 'journal', label: 'Journal', icon: BookOpen },
  { id: 'sessions', label: 'Sessions & News', icon: Clock },
  { id: 'library', label: 'Field Library', icon: Library },
  { id: 'broker', label: 'Broker Desk', icon: Landmark },
  { id: 'django', label: 'Django Code', icon: Code2 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const THEME_OPTIONS: { id: AppTheme; label: string; swatch: string }[] = [
  { id: 'emerald', label: 'Forest', swatch: 'bg-gradient-to-r from-emerald-500 via-teal-400 to-amber-400' },
  { id: 'obsidian', label: 'Charcoal', swatch: 'bg-gradient-to-r from-stone-700 via-amber-500 to-yellow-300' },
  { id: 'espresso', label: 'Espresso', swatch: 'bg-gradient-to-r from-stone-800 via-amber-600 to-orange-300' },
  { id: 'aurum', label: 'Gold Vault', swatch: 'bg-gradient-to-r from-amber-700 via-yellow-400 to-amber-500' },
  { id: 'plum', label: 'Plum', swatch: 'bg-gradient-to-r from-fuchsia-600 via-purple-500 to-orange-400' },
  { id: 'sunset', label: 'Dusk', swatch: 'bg-gradient-to-r from-orange-600 via-rose-500 to-amber-400' },
  { id: 'paper', label: 'Ivory', swatch: 'bg-gradient-to-r from-amber-100 via-stone-200 to-emerald-200 border border-stone-400/60' },
  { id: 'alpine', label: 'Alpine', swatch: 'bg-gradient-to-r from-slate-100 via-teal-200 to-emerald-400 border border-stone-400/60' },
];

export const Sidebar = memo(function Sidebar({
  activeView,
  onSelectView,
  theme,
  onSelectTheme,
  mobileOpen,
  onCloseMobile,
  isBotRunning,
  onLockApp,
  onCheckUpdates,
  onOpenShare,
  updateStatus,
  lockedTabs = [],
  tabsUnlocked = false,
}: SidebarProps) {
  const handleSelect = (id: AppView) => {
    onSelectView(id);
    onCloseMobile();
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 w-60 flex flex-col border-r theme-sidebar transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-stone-200 dark:border-white/10 shrink-0">
          <button
            onClick={() => handleSelect('overview')}
            className="inline-flex items-center gap-2.5 font-display text-lg font-semibold tracking-tight text-stone-900 dark:text-stone-100 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded"
          >
            <img
              src="/src/assets/images/aitken_trade_mark_1797754225483.jpg"
              alt="Aitken Trade"
              className="w-7 h-7 rounded-md object-cover ring-1 ring-amber-400/50 shrink-0"
            />
            <span>
              Aitken <span className="text-amber-600 dark:text-amber-400">Trade</span>
            </span>
          </button>
          <button
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
            aria-label="Close navigation"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeView === id;
            const showLock = !tabsUnlocked && lockedTabs.includes(id);
            return (
              <button
                key={id}
                onClick={() => handleSelect(id)}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                  active
                    ? 'bg-emerald-600/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                    : 'text-stone-600 hover:text-stone-900 hover:bg-stone-100 dark:text-stone-400 dark:hover:text-stone-100 dark:hover:bg-white/5'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{label}</span>
                </span>
                {showLock && (
                  <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-label="Protected tab" />
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-stone-200 dark:border-white/10 space-y-3 shrink-0">
          <PWAInstallButton />

          <button
            type="button"
            onClick={() => {
              onCloseMobile();
              onOpenShare();
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-md border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 transition-colors whitespace-nowrap"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>Share App</span>
          </button>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={onCheckUpdates}
              className="inline-flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11px] font-medium rounded-md border border-stone-200 dark:border-white/10 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/5 whitespace-nowrap"
            >
              <RefreshCw className={`w-3 h-3 text-emerald-500 ${updateStatus === 'checking' || updateStatus === 'updating' ? 'animate-spin' : ''}`} />
              <span>
                {updateStatus === 'checking'
                  ? 'Checking'
                  : updateStatus === 'updating'
                    ? 'Updating'
                    : updateStatus === 'latest'
                      ? 'Up to date'
                      : 'Updates'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                onCloseMobile();
                onLockApp();
              }}
              className="inline-flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11px] font-medium rounded-md border border-stone-200 dark:border-white/10 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/5 whitespace-nowrap"
            >
              <Lock className="w-3 h-3 text-amber-500" />
              <span>Lock</span>
            </button>
          </div>

          <div>
            <div className="px-1 mb-2 text-[11px] font-medium text-stone-500 dark:text-stone-400">
              Live Themes
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {THEME_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => onSelectTheme(opt.id)}
                  className={`flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    theme === opt.id
                      ? 'bg-stone-900 text-white dark:bg-white/15 dark:text-white ring-1 ring-amber-400/50'
                      : 'text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-white/5'
                  }`}
                >
                  <span className={`w-3 h-3 rounded-full shrink-0 live-theme-swatch ${opt.swatch}`} />
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
          </div>

          <p className="px-1 text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
            Signal &amp; research desk. Confirm live trades manually in your broker.
          </p>
        </div>
      </aside>
    </>
  );
});
