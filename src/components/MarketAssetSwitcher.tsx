import { useEffect, useState } from 'react';
import {
  BarChart3,
  Coins,
  Globe2,
  Landmark,
  TrendingUp,
} from 'lucide-react';
import {
  MARKET_CATEGORIES,
  getInstrumentsByCategory,
  getMarketCategorySpec,
  type MarketCategoryId,
  type MarketInstrument,
} from '../lib/marketCatalog';

interface CatalogQuote {
  symbol: string;
  price: number;
  changePct: number | null;
  currency: string;
  marketClosed: boolean;
  available: boolean;
}

interface MarketAssetSwitcherProps {
  activeCategory: MarketCategoryId;
  onSelectCategory: (cat: MarketCategoryId) => void;
  selectedSymbol: string;
  onSelectInstrument: (inst: MarketInstrument) => void;
  compact?: boolean;
}

function CategoryIcon({ id, className }: { id: MarketCategoryId; className?: string }) {
  switch (id) {
    case 'forex':
      return <Globe2 className={className} />;
    case 'crypto':
      return <Coins className={className} />;
    case 'commodities':
      return <TrendingUp className={className} />;
    case 'indices':
      return <BarChart3 className={className} />;
    case 'exotics':
      return <Landmark className={className} />;
  }
}

export function MarketAssetSwitcher({
  activeCategory,
  onSelectCategory,
  selectedSymbol,
  onSelectInstrument,
  compact = false,
}: MarketAssetSwitcherProps) {
  const spec = getMarketCategorySpec(activeCategory);
  const instruments = getInstrumentsByCategory(activeCategory);
  const activeInst = instruments.find((i) => i.symbol === selectedSymbol) ?? null;
  const [liveQuote, setLiveQuote] = useState<CatalogQuote | null>(null);

  // Fetch live price preview for extended (non-core FX) instruments when selected
  useEffect(() => {
    if (!activeInst || activeInst.corePair) {
      setLiveQuote(null);
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const resp = await fetch(
          `/api/market-catalog-quote?symbol=${encodeURIComponent(activeInst.symbol)}`,
          { cache: 'no-store' },
        );
        if (!resp.ok) return;
        const data = (await resp.json()) as CatalogQuote;
        if (!cancelled) setLiveQuote(data);
      } catch {
        // non-fatal
      }
    };
    void load();
    const t = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 25_000);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [activeInst]);

  return (
    <div className={compact ? 'space-y-2' : 'rounded-xl border border-stone-200 dark:border-white/10 theme-surface p-3 sm:p-4 space-y-3'}>
      {/* General Category Title Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Market categories"
          className="flex items-center gap-1 overflow-x-auto pb-0.5"
        >
          {MARKET_CATEGORIES.map((cat) => {
            const active = cat.id === activeCategory;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectCategory(cat.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                  active
                    ? 'border-amber-500 bg-amber-500 text-stone-950 shadow-sm'
                    : 'border-stone-200 dark:border-white/10 bg-white/70 dark:bg-black/25 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/10'
                }`}
              >
                <CategoryIcon id={cat.id} className="w-3.5 h-3.5 shrink-0" />
                <span>{compact ? cat.shortTitle : cat.title}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-[11px] font-mono shrink-0">
          <span
            className={`px-2 py-0.5 rounded border font-semibold ${
              spec.is24x7
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'border-stone-300 dark:border-white/15 bg-stone-100 dark:bg-white/5 text-stone-600 dark:text-stone-300'
            }`}
          >
            {spec.hoursLabel}
          </span>
          {liveQuote?.available && activeInst && (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-amber-500/35 bg-amber-500/10 text-stone-900 dark:text-amber-100 font-bold tabular-nums">
              <span>{activeInst.symbol}</span>
              <span>{liveQuote.price.toFixed(activeInst.decimals)}</span>
              {typeof liveQuote.changePct === 'number' && (
                <span className={liveQuote.changePct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                  {liveQuote.changePct >= 0 ? '+' : ''}
                  {liveQuote.changePct.toFixed(2)}%
                </span>
              )}
            </span>
          )}
        </div>
      </div>

      {/* Category Title + Tradeable Instruments Under That Title */}
      <div className="space-y-2">
        {!compact && (
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                {spec.title}
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-stone-400">
                {spec.subtitle}
              </p>
            </div>
            <span className="text-[10.5px] font-mono text-stone-500 dark:text-stone-400">
              {instruments.length} instruments
            </span>
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          {instruments.map((inst) => {
            const selected = inst.symbol === selectedSymbol;
            return (
              <button
                key={inst.symbol}
                type="button"
                onClick={() => onSelectInstrument(inst)}
                title={`${inst.label} · Typical spread ${inst.typicalSpread}${inst.is24x7 ? ' · 24/7 Live' : ''}`}
                className={`group inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-mono transition-colors cursor-pointer ${
                  selected
                    ? 'border-emerald-500 bg-emerald-600 text-white font-bold shadow-sm'
                    : 'border-stone-200 dark:border-white/10 bg-white dark:bg-black/30 text-stone-800 dark:text-stone-200 hover:border-amber-500/50 hover:bg-amber-500/10'
                }`}
              >
                <span>{inst.symbol}</span>
                {!compact && (
                  <span
                    className={`hidden sm:inline text-[10px] font-sans ${
                      selected ? 'text-emerald-100' : 'text-stone-500 dark:text-stone-400'
                    }`}
                  >
                    {inst.label.split(' ')[0]}
                  </span>
                )}
                {inst.is24x7 && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      selected ? 'bg-amber-300' : 'bg-emerald-500'
                    }`}
                    aria-label="24/7 live"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
