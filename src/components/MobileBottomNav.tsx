import {
  LayoutDashboard,
  Bot,
  FlaskConical,
  Calculator,
  CandlestickChart,
  BookOpen,
} from 'lucide-react';
import type { AppView } from '../types/trading';

interface MobileBottomNavProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
}

const ITEMS: { id: AppView; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Home', icon: LayoutDashboard },
  { id: 'charts', label: 'Charts', icon: CandlestickChart },
  { id: 'bot', label: 'Bot', icon: Bot },
  { id: 'quant', label: 'Quant', icon: FlaskConical },
  { id: 'calculator', label: 'Calc', icon: Calculator },
  { id: 'journal', label: 'Log', icon: BookOpen },
];

export function MobileBottomNav({ activeView, onSelectView }: MobileBottomNavProps) {
  return (
    <nav
      aria-label="Mobile quick navigation"
      className="fixed bottom-0 inset-x-0 z-30 h-16 lg:hidden border-t theme-sidebar grid grid-cols-6 px-0.5 pb-[env(safe-area-inset-bottom)]"
    >
      {ITEMS.map(({ id, label, icon: Icon }) => {
        const active = activeView === id;
        return (
          <button
            key={id}
            onClick={() => onSelectView(id)}
            className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
              active
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-stone-500 dark:text-stone-400'
            }`}
          >
            <Icon className="w-4 h-4" />
            <span className="truncate">{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
