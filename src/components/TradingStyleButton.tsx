import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check } from 'lucide-react';
import {
  TRADING_STYLES,
  getTradingStyleSpec,
  type TraderStyleStatus,
  type TradingStyleId,
} from '../lib/tradingStyles';

interface TradingStyleButtonProps {
  value: TradingStyleId;
  onChange: (next: TradingStyleId) => void;
  statuses: Record<TradingStyleId, TraderStyleStatus>;
  compact?: boolean;
  align?: 'left' | 'right';
}

function getToneClasses(readiness: 'GO' | 'WAIT' | 'AVOID') {
  if (readiness === 'GO') {
    return {
      btn: 'border-emerald-500/60 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200',
      dot: 'bg-emerald-500',
      text: 'text-emerald-700 dark:text-emerald-300',
      badge: 'bg-emerald-600 text-white',
      label: 'GO',
    };
  }
  if (readiness === 'AVOID') {
    return {
      btn: 'border-rose-500/60 bg-rose-500/15 text-rose-800 dark:text-rose-200',
      dot: 'bg-rose-500',
      text: 'text-rose-700 dark:text-rose-300',
      badge: 'bg-rose-600 text-white',
      label: 'AVOID',
    };
  }
  return {
    btn: 'border-amber-500/60 bg-amber-500/15 text-amber-900 dark:text-amber-200',
    dot: 'bg-amber-500',
    text: 'text-amber-700 dark:text-amber-300',
    badge: 'bg-amber-500 text-stone-950',
    label: 'WAIT',
  };
}

export function TradingStyleButton({
  value,
  onChange,
  statuses,
  compact = false,
  align = 'left',
}: TradingStyleButtonProps) {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number }>({
    top: 48,
    left: 12,
    width: 340,
  });
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const activeSpec = getTradingStyleSpec(value);
  const activeStatus = statuses[value];
  const activeTone = getToneClasses(activeStatus.readiness);

  const bestReady = TRADING_STYLES.find((s) => statuses[s.id].readiness === 'GO') ?? null;
  const hasOtherReady = Boolean(bestReady && bestReady.id !== value);

  const updatePosition = useCallback(() => {
    const btn = btnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const pad = 12;
    const width = vw < 640 ? Math.max(260, vw - pad * 2) : Math.min(460, vw - pad * 2);
    let left = align === 'right' ? rect.right - width : rect.left;
    if (vw < 640) {
      left = pad;
    } else {
      left = Math.max(pad, Math.min(left, vw - width - pad));
    }
    const top = Math.min(rect.bottom + 6, Math.max(pad, window.innerHeight - 160));
    setMenuPos({ top, left, width });
  }, [align]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onViewportChange = () => updatePosition();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown, { passive: true });
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, updatePosition]);

  return (
    <div className="relative shrink-0">
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
        title={`${activeSpec.label} (${activeSpec.holdingTime}) — ${activeStatus.readiness}: ${activeStatus.reason}. Tap to switch between all 4 styles.`}
        className={`inline-flex items-center gap-1.5 rounded border font-mono font-bold transition-colors whitespace-nowrap cursor-pointer ${activeTone.btn} ${
          compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
        }`}
      >
        <span className={`w-2 h-2 rounded-full shrink-0 ${activeTone.dot}`} />
        <span>{compact ? activeSpec.shortLabel : activeSpec.label}</span>
        <span className={compact ? 'hidden sm:inline opacity-80' : 'opacity-80'}>
          · {activeTone.label}
        </span>
        {hasOtherReady && (
          <span
            className="w-1.5 h-1.5 rounded-full bg-emerald-400 ring-1 ring-emerald-700/60 shrink-0"
            title={`${bestReady?.label} currently says GO`}
          />
        )}
        <ChevronDown className={`w-3 h-3 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label="Choose trading style"
            style={{
              top: `${menuPos.top}px`,
              left: `${menuPos.left}px`,
              width: `${menuPos.width}px`,
            }}
            className="fixed z-[999] rounded-xl border border-stone-200 dark:border-white/15 bg-white dark:bg-[#0f1513] shadow-2xl overflow-hidden"
          >
            <div className="px-3.5 py-2.5 border-b border-stone-200 dark:border-white/10 flex items-center justify-between gap-2 bg-stone-50 dark:bg-black/30">
              <div>
                <div className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                  Trading Style &amp; Timing (4 Styles)
                </div>
                <div className="text-[10.5px] text-stone-500 dark:text-stone-400">
                  Syncs chart timeframe &amp; risk rule (0.5%–1.5% max)
                </div>
              </div>
              {bestReady && bestReady.id !== value && (
                <button
                  type="button"
                  onClick={() => {
                    onChange(bestReady.id);
                    setOpen(false);
                  }}
                  className="px-2 py-1 rounded text-[10px] font-semibold bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Use {bestReady.shortLabel} (GO)
                </button>
              )}
            </div>

            <div className="p-2 space-y-1.5 max-h-[68vh] overflow-y-auto">
              {TRADING_STYLES.map((spec) => {
                const st = statuses[spec.id];
                const tone = getToneClasses(st.readiness);
                const selected = spec.id === value;
                return (
                  <button
                    key={spec.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      onChange(spec.id);
                      setOpen(false);
                    }}
                    className={`w-full text-left rounded-lg border px-3 py-2.5 transition-colors cursor-pointer ${
                      selected
                        ? 'border-amber-500/70 bg-amber-500/10'
                        : 'border-stone-200/80 dark:border-white/10 hover:bg-stone-50 dark:hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`px-1.5 py-0.5 rounded font-mono text-[9.5px] font-bold shrink-0 ${tone.badge}`}
                        >
                          {tone.label}
                        </span>
                        <span className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
                          {spec.label}
                        </span>
                        <span className="text-[10px] font-mono text-stone-500 dark:text-stone-400 shrink-0">
                          {spec.primaryInterval.toUpperCase()} · {spec.defaultRiskPct}% risk
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {selected && <Check className="w-3.5 h-3.5 text-amber-500" />}
                      </div>
                    </div>

                    <div className={`text-[10.5px] font-mono mt-1 ${tone.text}`}>{st.reason}</div>

                    <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 mt-1.5 text-[10px] text-stone-600 dark:text-stone-300">
                      <span>
                        Hold:{' '}
                        <strong className="font-medium text-stone-800 dark:text-stone-100">
                          {spec.holdingTime}
                        </strong>
                      </span>
                      <span>
                        Freq:{' '}
                        <strong className="font-medium text-stone-800 dark:text-stone-100">
                          {spec.frequency}
                        </strong>
                      </span>
                      <span>
                        Screen:{' '}
                        <strong className="font-medium text-stone-800 dark:text-stone-100">
                          {spec.screenTime}
                        </strong>
                      </span>
                      <span>
                        Cost:{' '}
                        <strong className="font-medium text-stone-800 dark:text-stone-100">
                          {spec.keyCost}
                        </strong>
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
