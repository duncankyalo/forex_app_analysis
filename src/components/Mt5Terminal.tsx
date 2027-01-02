import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart2,
  CandlestickChart,
  ChevronRight,
  LineChart,
  Minus,
  PanelLeft,
  Pencil,
  Plus,
  RotateCcw,
  Target,
  TrendingDown,
  TrendingUp,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ALL_INSTRUMENT_SYMBOLS,
  MARKET_CATEGORIES,
  formatInstrumentPrice as formatPrice,
  getInstrumentSpec,
  getInstrumentsByCategory,
} from '../lib/marketCatalog';
import {
  type LiveQuotePayload,
  type LiveScalpPayload,
  type ScalpBar,
  type ScalpInterval,
  fetchLiveQuote,
} from '../lib/liveMarket';
import type { ScalpSignalResult } from '../lib/scalpEngine';
import type { MultiPairDataset } from '../lib/quantEngine';
import { LS_ACTIVE_PAIR_KEY } from '../lib/tradingStyles';
import { MarketClosedCompactBadge } from './MarketClosedDeskBanner';
import {
  type Mt5AccountState,
  type Mt5ChartStyle,
  type Mt5CloseReason,
  type Mt5OrderSide,
  type Mt5PendingOrder,
  type Mt5PendingType,
  type Mt5Position,
  type PairQuotes,
  calcBollingerSeries,
  calcEmaSeries,
  calcMacdSeries,
  calcMarginRequiredUsd,
  calcPipValuePerLotUsd,
  calcPipsDelta,
  calcPositionPnlUsd,
  calcRsiSeries,
  checkSlTpHit,
  createInitialMt5Account,
  getPairQuotes,
  loadMt5Account,
  pendingLabel,
  pendingSide,
  saveMt5Account,
  shouldTriggerPending,
} from '../lib/mt5Practice';

interface Mt5TerminalProps {
  signalPair: string;
  onSelectSignalPair: (pair: string) => void;
  activeInterval: ScalpInterval;
  payload: LiveScalpPayload | null;
  liveDataset: MultiPairDataset | null;
  modelSignal?: ScalpSignalResult | null;
  isLight: boolean;
  fullScreen: boolean;
  fsWidgetsOpen?: boolean;
  tallMode: boolean;
  showEma: boolean;
  showBb: boolean;
  showRsi: boolean;
  showMacd: boolean;
  onLiveSpread?: (spreadPips: number | null) => void;
  shieldOverlay?: {
    verdict: 'CONFIRMED' | 'CAUTION' | 'BLOCKED';
    verdictTitle: string;
    planDirection: 'BUY' | 'SELL';
    isHtfGuided: boolean;
    htfStatus: string;
    htfAnchors: Array<{ interval: ScalpInterval; action: 'BUY' | 'SELL' | 'WAIT' | null }>;
    inCloseWindow: boolean;
    candleCloseLabel: string;
    stabilitySeconds: number;
    requiredStabilitySeconds: number;
    pullbackLimitPrice: number;
    confirmStopPrice: number;
    breakEvenPrice: number;
    timeStopLabel: string;
    isChasing: boolean;
    stretchAtr: number;
    sessionQuality: string;
    sessionLabel: string;
    sessionEatWindow: string;
    cooldownSecondsLeft: number;
    onStartCooldown?: (minutes: number) => void;
    onClearCooldown?: () => void;
  } | null;
}

type ToolboxTab = 'trade' | 'pending' | 'history' | 'order';

interface SlTpPreset {
  id: string;
  label: string;
  slPips: number;
  tpPips: number;
}

const SLTP_PRESETS: SlTpPreset[] = [
  { id: 'model', label: 'Model Auto SL/TP', slPips: -1, tpPips: -1 },
  { id: 'none', label: 'No SL/TP', slPips: 0, tpPips: 0 },
  { id: '15_30', label: '15 / 30p', slPips: 15, tpPips: 30 },
  { id: '20_40', label: '20 / 40p', slPips: 20, tpPips: 40 },
  { id: '30_60', label: '30 / 60p', slPips: 30, tpPips: 60 },
  { id: '50_100', label: '50 / 100p', slPips: 50, tpPips: 100 },
];

const LOT_PRESETS = [0.01, 0.05, 0.1, 0.25, 0.5, 1.0];
const RESET_BALANCES = [1000, 5000, 10000, 50000, 100000];

const MT5_TF_LABEL: Record<ScalpInterval, string> = {
  '1m': 'M1',
  '5m': 'M5',
  '15m': 'M15',
  '1h': 'H1',
  '4h': 'H4',
  '1d': 'D1',
  '1wk': 'W1',
  '1mo': 'MN',
};

function fmtUsd(val: number, signed = false): string {
  const abs = Math.abs(val);
  const str = abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (signed) return `${val > 0 ? '+' : val < 0 ? '-' : ''}$${str}`;
  return `${val < 0 ? '-' : ''}$${str}`;
}

function fmtShortTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-KE', {
      timeZone: 'Africa/Nairobi',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return iso.slice(0, 16);
  }
}

export function Mt5Terminal({
  signalPair,
  onSelectSignalPair,
  activeInterval,
  payload,
  liveDataset,
  modelSignal,
  isLight,
  fullScreen,
  fsWidgetsOpen = true,
  tallMode,
  showEma,
  showBb,
  showRsi,
  showMacd,
  onLiveSpread,
  shieldOverlay,
}: Mt5TerminalProps) {
  const [account, setAccount] = useState<Mt5AccountState>(() => loadMt5Account());
  const [chartStyle, setChartStyle] = useState<Mt5ChartStyle>('candles');
  const [showMarketWatch, setShowMarketWatch] = useState(true);
  const [showOneClick, setShowOneClick] = useState(true);
  const [lotSize, setLotSize] = useState<number>(0.1);
  const [slTpPresetId, setSlTpPresetId] = useState<string>('model');
  const [toolboxTab, setToolboxTab] = useState<ToolboxTab>('trade');
  const [resetOpen, setResetOpen] = useState(false);
  const [toast, setToast] = useState<string>('');
  const [editingTicket, setEditingTicket] = useState<number | null>(null);
  const [editSl, setEditSl] = useState<string>('');
  const [editTp, setEditTp] = useState<string>('');
  const [copilotOpen, setCopilotOpen] = useState(true);

  // Order ticket state
  const [orderMode, setOrderMode] = useState<'market' | 'pending'>('market');
  const [pendingType, setPendingType] = useState<Mt5PendingType>('BUY_LIMIT');
  const [triggerInput, setTriggerInput] = useState<string>('');
  const [slMode, setSlMode] = useState<'pips' | 'price'>('pips');
  const [ticketSl, setTicketSl] = useState<string>('20');
  const [ticketTp, setTicketTp] = useState<string>('40');

  // Canvas viewport state (ref-driven for zero-lag 60fps pan, zoom & crosshair)
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({ w: 800, h: 460 });
  const visibleCountRef = useRef<number>(72);
  const panBarsRef = useRef<number>(0); // smooth float bar offset from right edge
  const autoScrollRef = useRef<boolean>(true);
  const [isAutoScroll, setIsAutoScroll] = useState<boolean>(true);
  const hoverRef = useRef<{ idx: number | null; y: number | null }>({ idx: null, y: null });
  const dragRef = useRef<{ active: boolean; startX: number; startPanBars: number; slotW: number }>({
    active: false,
    startX: 0,
    startPanBars: 0,
    slotW: 8,
  });

  // Live spot quote + real multi-asset quote cache + smooth forming-candle animation state
  const [spotQuote, setSpotQuote] = useState<LiveQuotePayload | null>(null);
  const [liveQuotesBySymbol, setLiveQuotesBySymbol] = useState<Record<string, LiveQuotePayload>>({});
  const animMidRef = useRef<number | null>(null);
  const animFromRef = useRef<number>(0);
  const animToRef = useRef<number>(0);
  const animStartRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);
  const drawFnRef = useRef<() => void>(() => {});
  const backingSizeRef = useRef<{ w: number; h: number; dpr: number }>({ w: 0, h: 0, dpr: 0 });
  const lastPulseTsRef = useRef<number>(0);

  const scheduleDraw = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      drawFnRef.current();
    });
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  const toastTimerRef = useRef<number | null>(null);
  const showNotice = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 3800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Persist practice account locally
  useEffect(() => {
    saveMt5Account(account);
  }, [account]);

  // Reset scroll offset and spot quote on pair or interval change
  useEffect(() => {
    panBarsRef.current = 0;
    autoScrollRef.current = true;
    setIsAutoScroll(true);
    hoverRef.current = { idx: null, y: null };
    animMidRef.current = null;
    scheduleDraw();
  }, [signalPair, activeInterval, scheduleDraw]);

  // Real-time persistent SSE tick stream (Swissquote live Bid/Ask, pauses automatically when tab is hidden)
  useEffect(() => {
    let active = true;
    let es: EventSource | null = null;
    let fallbackTimer: number | null = null;
    setSpotQuote(null);

    const stopFallback = () => {
      if (fallbackTimer !== null) {
        window.clearInterval(fallbackTimer);
        fallbackTimer = null;
      }
    };

    const startFallback = () => {
      if (fallbackTimer !== null || !active || document.hidden) return;
      const pollOnce = () => {
        if (!active || document.hidden) return;
        void fetchLiveQuote(signalPair)
          .then((q) => {
            if (!active || q.pair !== signalPair) return;
            setSpotQuote(q);
            setLiveQuotesBySymbol((prev) => ({ ...prev, [q.pair]: q }));
            lastPulseTsRef.current = performance.now();
          })
          .catch(() => {});
      };
      pollOnce();
      fallbackTimer = window.setInterval(pollOnce, 2_500);
    };

    const closeStream = () => {
      if (es) {
        es.close();
        es = null;
      }
      stopFallback();
    };

    const openStream = () => {
      closeStream();
      if (!active || document.hidden) return;
      if (typeof EventSource === 'undefined') {
        startFallback();
        return;
      }
      const stream = new EventSource(
        `/api/live-quote-stream?pair=${encodeURIComponent(signalPair)}`,
      );
      es = stream;
      stream.onmessage = (evt) => {
        if (!active) return;
        try {
          const q = JSON.parse(evt.data) as LiveQuotePayload;
          if (q && q.pair === signalPair && Number.isFinite(q.price) && q.price > 0) {
            setSpotQuote(q);
            setLiveQuotesBySymbol((prev) => ({ ...prev, [q.pair]: q }));
            lastPulseTsRef.current = performance.now();
            stopFallback();
          }
        } catch {
          // ignore malformed tick
        }
      };
      stream.onerror = () => {
        // Keep last good price and fall back cleanly to HTTP polling if SSE drops
        stream.close();
        if (es === stream) es = null;
        startFallback();
      };
    };

    const onVis = () => {
      if (document.hidden) closeStream();
      else openStream();
    };

    openStream();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      active = false;
      closeStream();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [signalPair]);

  // Keep real live quotes updated for open positions & pending orders on other symbols
  const otherActiveSymbolsKey = useMemo(() => {
    const syms = new Set<string>();
    for (const p of account.positions) {
      if (p.pair !== signalPair) syms.add(p.pair);
    }
    for (const o of account.pendingOrders) {
      if (o.pair !== signalPair) syms.add(o.pair);
    }
    return Array.from(syms).sort().join('|');
  }, [account.positions, account.pendingOrders, signalPair]);

  useEffect(() => {
    if (!otherActiveSymbolsKey) return;
    const symbols = otherActiveSymbolsKey.split('|').filter(Boolean);
    let active = true;
    const pollOthers = () => {
      if (!active || document.hidden) return;
      for (const sym of symbols) {
        void fetchLiveQuote(sym)
          .then((q) => {
            if (active && q && Number.isFinite(q.price) && q.price > 0) {
              setLiveQuotesBySymbol((prev) => ({ ...prev, [q.pair]: q }));
            }
          })
          .catch(() => {});
      }
    };
    pollOthers();
    const t = window.setInterval(pollOthers, 5_000);
    return () => {
      active = false;
      window.clearInterval(t);
    };
  }, [otherActiveSymbolsKey]);

  // Use real live OHLC bars only — never synthesize fake candles
  const bars: ScalpBar[] = useMemo(() => {
    const base: ScalpBar[] =
      payload && payload.pair === signalPair && payload.bars.length > 0 ? payload.bars : [];
    if (base.length === 0) return base;
    if (spotQuote && spotQuote.pair === signalPair && Number.isFinite(spotQuote.price) && spotQuote.price > 0) {
      const copy = base.slice();
      const last = { ...copy[copy.length - 1] };
      last.c = spotQuote.price;
      if (spotQuote.price > last.h) last.h = spotQuote.price;
      if (spotQuote.price < last.l) last.l = spotQuote.price;
      copy[copy.length - 1] = last;
      return copy;
    }
    return base;
  }, [payload, signalPair, spotQuote]);

  // Build real Bid/Ask quotes for all 27 instruments — ZERO simulated/reference fallback
  const quotesByPair = useMemo(() => {
    const out: Record<string, PairQuotes> = {};
    for (const p of ALL_INSTRUMENT_SYMBOLS) {
      const spec = getInstrumentSpec(p);
      let mid = 0;
      const dsSeries = (liveDataset?.prices as Record<string, number[]> | undefined)?.[p];
      if (dsSeries && dsSeries.length > 0) {
        const last = dsSeries[dsSeries.length - 1];
        if (Number.isFinite(last) && last > 0) mid = last;
      }
      const cachedLive = liveQuotesBySymbol[p];
      if (cachedLive && cachedLive.price > 0) {
        if (
          typeof cachedLive.bid === 'number' &&
          typeof cachedLive.ask === 'number' &&
          cachedLive.bid > 0 &&
          cachedLive.ask > 0
        ) {
          out[p] = {
            mid: cachedLive.price,
            bid: cachedLive.bid,
            ask: cachedLive.ask,
            spreadPips:
              typeof cachedLive.spreadPips === 'number'
                ? cachedLive.spreadPips
                : spec.typicalSpreadPips,
          };
          continue;
        }
        mid = cachedLive.price;
      }
      if (p === signalPair && payload && payload.pair === signalPair && payload.latestPrice > 0) {
        mid = payload.latestPrice;
      }
      if (p === signalPair && spotQuote && spotQuote.pair === signalPair && spotQuote.price > 0) {
        if (
          typeof spotQuote.bid === 'number' &&
          typeof spotQuote.ask === 'number' &&
          spotQuote.bid > 0 &&
          spotQuote.ask > 0
        ) {
          out[p] = {
            mid: spotQuote.price,
            bid: spotQuote.bid,
            ask: spotQuote.ask,
            spreadPips:
              typeof spotQuote.spreadPips === 'number'
                ? spotQuote.spreadPips
                : spec.typicalSpreadPips,
          };
          continue;
        }
        mid = spotQuote.price;
      }
      out[p] = getPairQuotes(p, mid);
    }
    return out;
  }, [liveDataset, liveQuotesBySymbol, payload, signalPair, spotQuote]);

  const activeQuotes = quotesByPair[signalPair] ?? getPairQuotes(signalPair, 0);
  const hasLiveQuote = activeQuotes.mid > 0 && activeQuotes.bid > 0 && activeQuotes.ask > 0;
  const isMarketClosed =
    spotQuote && spotQuote.pair === signalPair
      ? spotQuote.marketClosed
      : Boolean(payload?.marketClosed);

  const lastEmittedSpreadRef = useRef<number | null>(null);
  useEffect(() => {
    if (!onLiveSpread) return;
    const liveVal =
      spotQuote && spotQuote.pair === signalPair && typeof spotQuote.spreadPips === 'number' && spotQuote.spreadPips > 0
        ? Number(spotQuote.spreadPips.toFixed(1))
        : null;
    if (lastEmittedSpreadRef.current !== liveVal) {
      lastEmittedSpreadRef.current = liveVal;
      onLiveSpread(liveVal);
    }
  }, [onLiveSpread, spotQuote, signalPair]);

  // Trigger smooth eased glide on real price updates
  useEffect(() => {
    const target = activeQuotes.mid;
    if (!Number.isFinite(target) || target <= 0) return;
    if (animMidRef.current === null || Math.abs(target - animMidRef.current) > target * 0.05) {
      animMidRef.current = target;
      animFromRef.current = target;
      animToRef.current = target;
      scheduleDraw();
      return;
    }
    if (Math.abs(target - animToRef.current) < getInstrumentSpec(signalPair).pipSize * 0.01) {
      return;
    }
    animFromRef.current = animMidRef.current;
    animToRef.current = target;
    animStartRef.current = performance.now();
    scheduleDraw();
  }, [activeQuotes.mid, signalPair, scheduleDraw]);
  const activePreset = useMemo<SlTpPreset>(() => {
    const found = SLTP_PRESETS.find((p) => p.id === slTpPresetId) ?? SLTP_PRESETS[0];
    if (found.id === 'model') {
      if (modelSignal && modelSignal.slPips > 0 && modelSignal.tpPips > 0) {
        return {
          id: 'model',
          label: `Model ${modelSignal.slPips.toFixed(0)}/${modelSignal.tpPips.toFixed(0)}p`,
          slPips: Number(modelSignal.slPips.toFixed(1)),
          tpPips: Number(modelSignal.tpPips.toFixed(1)),
        };
      }
      return { id: 'model', label: 'Model Auto SL/TP', slPips: 0, tpPips: 0 };
    }
    return found;
  }, [slTpPresetId, modelSignal]);

  // Seed pending order trigger price near real live market price once available
  useEffect(() => {
    const spec = getInstrumentSpec(signalPair);
    const q = quotesByPair[signalPair];
    if (!q || q.mid <= 0) {
      setTriggerInput('');
      return;
    }
    const delta = 15 * spec.pipSize;
    const def = pendingType === 'BUY_LIMIT' || pendingType === 'SELL_STOP' ? q.mid - delta : q.mid + delta;
    setTriggerInput(formatPrice(def, signalPair));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signalPair, pendingType, hasLiveQuote]);

  // Auto-trigger pending orders and SL/TP hits on every live quote refresh
  useEffect(() => {
    setAccount((prev) => {
      if (prev.positions.length === 0 && prev.pendingOrders.length === 0) return prev;
      let changed = false;
      let nextTicket = prev.nextTicket;
      let balanceUsd = prev.balanceUsd;
      const nextPositions: Mt5Position[] = [];
      const nextHistory = [...prev.history];
      const nextPending: Mt5PendingOrder[] = [];
      const events: string[] = [];

      // Check SL/TP on open positions first (skip if no real live quote yet)
      for (const pos of prev.positions) {
        const q = quotesByPair[pos.pair];
        if (!q || q.mid <= 0 || q.bid <= 0 || q.ask <= 0) {
          nextPositions.push(pos);
          continue;
        }
        const reason = checkSlTpHit(pos, q);
        if (reason) {
          changed = true;
          const exitPrice =
            reason === 'SL' && pos.sl !== null
              ? pos.sl
              : reason === 'TP' && pos.tp !== null
                ? pos.tp
                : pos.side === 'BUY'
                  ? q.bid
                  : q.ask;
          const pips = calcPipsDelta(pos.pair, pos.side, pos.openPrice, exitPrice);
          const profitUsd = pips * calcPipValuePerLotUsd(pos.pair, q.mid) * pos.lots;
          balanceUsd += profitUsd;
          nextHistory.unshift({
            ticket: pos.ticket,
            pair: pos.pair,
            side: pos.side,
            lots: pos.lots,
            openPrice: pos.openPrice,
            closePrice: exitPrice,
            openTime: pos.openTime,
            closeTime: new Date().toISOString(),
            sl: pos.sl,
            tp: pos.tp,
            pips,
            profitUsd,
            reason,
          });
          events.push(`${reason} hit #${pos.ticket} ${pos.pair} (${fmtUsd(profitUsd, true)})`);
        } else {
          nextPositions.push(pos);
        }
      }

      // Check pending orders for fills (skip if no real live quote yet)
      for (const ord of prev.pendingOrders) {
        const q = quotesByPair[ord.pair];
        if (!q || q.mid <= 0 || q.bid <= 0 || q.ask <= 0) {
          nextPending.push(ord);
          continue;
        }
        if (shouldTriggerPending(ord, q)) {
          changed = true;
          const side = pendingSide(ord.type);
          const openPrice = side === 'BUY' ? q.ask : q.bid;
          nextPositions.unshift({
            ticket: nextTicket++,
            pair: ord.pair,
            side,
            lots: ord.lots,
            openPrice,
            openTime: new Date().toISOString(),
            sl: ord.sl,
            tp: ord.tp,
            comment: pendingLabel(ord.type),
          });
          events.push(`${pendingLabel(ord.type)} filled ${ord.pair} @ ${formatPrice(openPrice, ord.pair)}`);
        } else {
          nextPending.push(ord);
        }
      }

      if (!changed) return prev;
      if (events.length > 0) {
        window.setTimeout(() => showNotice(events[0]), 0);
      }
      return {
        ...prev,
        balanceUsd,
        nextTicket,
        positions: nextPositions,
        pendingOrders: nextPending,
        history: nextHistory.slice(0, 200),
      };
    });
  }, [quotesByPair, showNotice]);

  // Account metrics
  const accountStats = useMemo(() => {
    let floatingUsd = 0;
    let usedMarginUsd = 0;
    for (const pos of account.positions) {
      const q = quotesByPair[pos.pair] ?? getPairQuotes(pos.pair, 0);
      floatingUsd += q.mid > 0 ? calcPositionPnlUsd(pos, q).profitUsd : 0;
      usedMarginUsd += calcMarginRequiredUsd(pos.pair, pos.lots, pos.openPrice, account.leverage);
    }
    const equityUsd = account.balanceUsd + floatingUsd;
    const freeMarginUsd = equityUsd - usedMarginUsd;
    const marginLevelPct = usedMarginUsd > 0 ? (equityUsd / usedMarginUsd) * 100 : null;
    return { floatingUsd, usedMarginUsd, equityUsd, freeMarginUsd, marginLevelPct };
  }, [account, quotesByPair]);

  const historyStats = useMemo(() => {
    const total = account.history.length;
    let wins = 0;
    let net = 0;
    let grossProfit = 0;
    let grossLoss = 0;
    for (const h of account.history) {
      net += h.profitUsd;
      if (h.profitUsd > 0) {
        wins++;
        grossProfit += h.profitUsd;
      } else if (h.profitUsd < 0) {
        grossLoss += Math.abs(h.profitUsd);
      }
    }
    const winRate = total > 0 ? (wins / total) * 100 : 0;
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;
    return { total, wins, losses: total - wins, net, winRate, profitFactor };
  }, [account.history]);

  // Execute market order
  const executeMarketOrder = useCallback(
    (side: Mt5OrderSide, customLots?: number, customSl?: number | null, customTp?: number | null) => {
      const lots = Math.max(0.01, Math.min(20, Number((customLots ?? lotSize).toFixed(2))));
      const spec = getInstrumentSpec(signalPair);
      const q = quotesByPair[signalPair];
      if (!q || q.mid <= 0 || q.bid <= 0 || q.ask <= 0) {
        showNotice(`Waiting for live ${signalPair} quote — execution paused to prevent stale fills.`);
        return;
      }
      const openPrice = side === 'BUY' ? q.ask : q.bid;
      const reqMargin = calcMarginRequiredUsd(signalPair, lots, openPrice, account.leverage);

      if (reqMargin > accountStats.freeMarginUsd) {
        showNotice(`Not enough free margin (${fmtUsd(reqMargin)} needed)`);
        return;
      }

      let sl: number | null = customSl ?? null;
      let tp: number | null = customTp ?? null;
      if (customSl === undefined && activePreset.slPips > 0) {
        const rawSl =
          side === 'BUY'
            ? openPrice - activePreset.slPips * spec.pipSize
            : openPrice + activePreset.slPips * spec.pipSize;
        sl = Number(rawSl.toFixed(spec.decimals));
      }
      if (customTp === undefined && activePreset.tpPips > 0) {
        const rawTp =
          side === 'BUY'
            ? openPrice + activePreset.tpPips * spec.pipSize
            : openPrice - activePreset.tpPips * spec.pipSize;
        tp = Number(rawTp.toFixed(spec.decimals));
      }

      try {
        localStorage.setItem(LS_ACTIVE_PAIR_KEY, signalPair);
      } catch {
        // ignore storage errors
      }

      setAccount((prev) => ({
        ...prev,
        nextTicket: prev.nextTicket + 1,
        positions: [
          {
            ticket: prev.nextTicket,
            pair: signalPair,
            side,
            lots,
            openPrice,
            openTime: new Date().toISOString(),
            sl,
            tp,
          },
          ...prev.positions,
        ],
      }));
      showNotice(
        `${side} ${lots.toFixed(2)} ${signalPair} @ ${formatPrice(openPrice, signalPair)}` +
          (sl ? ` · SL ${formatPrice(sl, signalPair)}` : '') +
          (tp ? ` · TP ${formatPrice(tp, signalPair)}` : ''),
      );
    },
    [lotSize, signalPair, quotesByPair, account.leverage, accountStats.freeMarginUsd, activePreset, showNotice],
  );

  // Place order from New Order tab (market or pending)
  const submitTicketOrder = useCallback(
    (side: Mt5OrderSide) => {
      const spec = getInstrumentSpec(signalPair);
      const q = quotesByPair[signalPair];
      if (orderMode === 'market' && (!q || q.mid <= 0 || q.bid <= 0 || q.ask <= 0)) {
        showNotice(`Waiting for live ${signalPair} quote — execution paused to prevent stale fills.`);
        return;
      }
      const refPrice =
        orderMode === 'market'
          ? side === 'BUY'
            ? q.ask
            : q.bid
          : Number(triggerInput);

      if (!Number.isFinite(refPrice) || refPrice <= 0) {
        showNotice('Enter a valid trigger price for the pending order.');
        return;
      }

      const slVal = Number(ticketSl);
      const tpVal = Number(ticketTp);
      let sl: number | null = null;
      let tp: number | null = null;

      if (ticketSl.trim() !== '' && Number.isFinite(slVal) && slVal > 0) {
        sl =
          slMode === 'pips'
            ? Number((side === 'BUY' ? refPrice - slVal * spec.pipSize : refPrice + slVal * spec.pipSize).toFixed(spec.decimals))
            : Number(slVal.toFixed(spec.decimals));
      }
      if (ticketTp.trim() !== '' && Number.isFinite(tpVal) && tpVal > 0) {
        tp =
          slMode === 'pips'
            ? Number((side === 'BUY' ? refPrice + tpVal * spec.pipSize : refPrice - tpVal * spec.pipSize).toFixed(spec.decimals))
            : Number(tpVal.toFixed(spec.decimals));
      }

      if (orderMode === 'market') {
        executeMarketOrder(side, lotSize, sl, tp);
        setToolboxTab('trade');
        return;
      }

      const lots = Math.max(0.01, Math.min(20, Number(lotSize.toFixed(2))));
      setAccount((prev) => ({
        ...prev,
        nextTicket: prev.nextTicket + 1,
        pendingOrders: [
          {
            ticket: prev.nextTicket,
            pair: signalPair,
            type: pendingType,
            lots,
            triggerPrice: Number(refPrice.toFixed(spec.decimals)),
            sl,
            tp,
            createdAt: new Date().toISOString(),
          },
          ...prev.pendingOrders,
        ],
      }));
      showNotice(`${pendingLabel(pendingType)} ${lots.toFixed(2)} ${signalPair} @ ${formatPrice(refPrice, signalPair)}`);
      setToolboxTab('pending');
    },
    [signalPair, quotesByPair, orderMode, triggerInput, ticketSl, ticketTp, slMode, executeMarketOrder, lotSize, pendingType, showNotice],
  );

  const closePosition = useCallback(
    (ticket: number, reason: Mt5CloseReason = 'MANUAL') => {
      setAccount((prev) => {
        const idx = prev.positions.findIndex((p) => p.ticket === ticket);
        if (idx === -1) return prev;
        const pos = prev.positions[idx];
        const q = quotesByPair[pos.pair];
        if (!q || q.mid <= 0 || q.bid <= 0 || q.ask <= 0) {
          window.setTimeout(
            () => showNotice(`Waiting for live ${pos.pair} quote before closing #${pos.ticket}.`),
            0,
          );
          return prev;
        }
        const { exitPrice, pips, profitUsd } = calcPositionPnlUsd(pos, q);
        const nextPositions = prev.positions.filter((p) => p.ticket !== ticket);
        const closed = {
          ticket: pos.ticket,
          pair: pos.pair,
          side: pos.side,
          lots: pos.lots,
          openPrice: pos.openPrice,
          closePrice: exitPrice,
          openTime: pos.openTime,
          closeTime: new Date().toISOString(),
          sl: pos.sl,
          tp: pos.tp,
          pips,
          profitUsd,
          reason,
        };
        window.setTimeout(
          () => showNotice(`Closed #${pos.ticket} ${pos.pair} (${fmtUsd(profitUsd, true)} / ${pips >= 0 ? '+' : ''}${pips.toFixed(1)}p)`),
          0,
        );
        return {
          ...prev,
          balanceUsd: prev.balanceUsd + profitUsd,
          positions: nextPositions,
          history: [closed, ...prev.history].slice(0, 200),
        };
      });
    },
    [quotesByPair, showNotice],
  );

  const closeAllPositions = useCallback(() => {
    setAccount((prev) => {
      if (prev.positions.length === 0) return prev;
      const missingQuote = prev.positions.find((pos) => {
        const q = quotesByPair[pos.pair];
        return !q || q.mid <= 0 || q.bid <= 0 || q.ask <= 0;
      });
      if (missingQuote) {
        window.setTimeout(
          () => showNotice(`Waiting for live ${missingQuote.pair} quote before closing all positions.`),
          0,
        );
        return prev;
      }
      let bal = prev.balanceUsd;
      const nowIso = new Date().toISOString();
      const closedList = prev.positions.map((pos) => {
        const q = quotesByPair[pos.pair];
        const { exitPrice, pips, profitUsd } = calcPositionPnlUsd(pos, q);
        bal += profitUsd;
        return {
          ticket: pos.ticket,
          pair: pos.pair,
          side: pos.side,
          lots: pos.lots,
          openPrice: pos.openPrice,
          closePrice: exitPrice,
          openTime: pos.openTime,
          closeTime: nowIso,
          sl: pos.sl,
          tp: pos.tp,
          pips,
          profitUsd,
          reason: 'MANUAL' as Mt5CloseReason,
        };
      });
      const net = bal - prev.balanceUsd;
      window.setTimeout(() => showNotice(`Closed ${closedList.length} position(s) (${fmtUsd(net, true)})`), 0);
      return {
        ...prev,
        balanceUsd: bal,
        positions: [],
        history: [...closedList, ...prev.history].slice(0, 200),
      };
    });
  }, [quotesByPair, showNotice]);

  const cancelPendingOrder = useCallback(
    (ticket: number) => {
      setAccount((prev) => ({
        ...prev,
        pendingOrders: prev.pendingOrders.filter((o) => o.ticket !== ticket),
      }));
      showNotice(`Canceled pending order #${ticket}`);
    },
    [showNotice],
  );

  const saveSlTpEdit = useCallback(
    (ticket: number) => {
      const slNum = editSl.trim() === '' ? null : Number(editSl);
      const tpNum = editTp.trim() === '' ? null : Number(editTp);
      setAccount((prev) => ({
        ...prev,
        positions: prev.positions.map((p) => {
          if (p.ticket !== ticket) return p;
          const spec = getInstrumentSpec(p.pair);
          return {
            ...p,
            sl: slNum !== null && Number.isFinite(slNum) && slNum > 0 ? Number(slNum.toFixed(spec.decimals)) : null,
            tp: tpNum !== null && Number.isFinite(tpNum) && tpNum > 0 ? Number(tpNum.toFixed(spec.decimals)) : null,
          };
        }),
      }));
      setEditingTicket(null);
      showNotice(`Updated SL/TP for #${ticket}`);
    },
    [editSl, editTp, showNotice],
  );

  const placeQuickPending = useCallback(
    (kind: 'limit' | 'stop') => {
      if (!shieldOverlay) return;
      if (shieldOverlay.cooldownSecondsLeft > 0) {
        showNotice(`Cooldown active — wait or press Reset before placing orders.`);
        return;
      }
      if (!hasLiveQuote) {
        showNotice(`Waiting for live ${signalPair} quote — execution paused to prevent stale fills.`);
        return;
      }
      const spec = getInstrumentSpec(signalPair);
      const dir = shieldOverlay.planDirection;
      const triggerRaw =
        kind === 'limit' ? shieldOverlay.pullbackLimitPrice : shieldOverlay.confirmStopPrice;
      const triggerPrice = Number(triggerRaw.toFixed(spec.decimals));
      const type: Mt5PendingType =
        dir === 'BUY'
          ? kind === 'limit'
            ? 'BUY_LIMIT'
            : 'BUY_STOP'
          : kind === 'limit'
            ? 'SELL_LIMIT'
            : 'SELL_STOP';

      // Keep user's manual lot size untouched; attach active SL/TP preset (defaults to Model Auto SL/TP)
      const lots = Math.max(0.01, Math.min(20, Number(lotSize.toFixed(2))));
      const slPips = activePreset.slPips > 0 ? activePreset.slPips : 0;
      const tpPips = activePreset.tpPips > 0 ? activePreset.tpPips : 0;
      const sl =
        slPips > 0
          ? Number((dir === 'BUY' ? triggerPrice - slPips * spec.pipSize : triggerPrice + slPips * spec.pipSize).toFixed(spec.decimals))
          : null;
      const tp =
        tpPips > 0
          ? Number((dir === 'BUY' ? triggerPrice + tpPips * spec.pipSize : triggerPrice - tpPips * spec.pipSize).toFixed(spec.decimals))
          : null;

      try {
        localStorage.setItem(LS_ACTIVE_PAIR_KEY, signalPair);
      } catch {
        // ignore storage errors
      }

      setAccount((prev) => ({
        ...prev,
        nextTicket: prev.nextTicket + 1,
        pendingOrders: [
          {
            ticket: prev.nextTicket,
            pair: signalPair,
            type,
            lots,
            triggerPrice,
            sl,
            tp,
            createdAt: new Date().toISOString(),
          },
          ...prev.pendingOrders,
        ],
      }));
      showNotice(
        `Placed ${pendingLabel(type)} ${lots.toFixed(2)} ${signalPair} @ ${formatPrice(triggerPrice, signalPair)}` +
          (sl ? ` · SL ${formatPrice(sl, signalPair)}` : '') +
          (tp ? ` · TP ${formatPrice(tp, signalPair)}` : ''),
      );
    },
    [shieldOverlay, signalPair, lotSize, activePreset, showNotice, hasLiveQuote],
  );

  const movePairSlToBe = useCallback(() => {
    if (!hasLiveQuote) {
      showNotice(`Waiting for live ${signalPair} quote before moving SL to BE.`);
      return;
    }
    const spec = getInstrumentSpec(signalPair);
    const openOnPair = account.positions.filter((p) => p.pair === signalPair);
    if (openOnPair.length === 0) {
      showNotice(`No open ${signalPair} position to move SL to BE.`);
      return;
    }
    const pad = activeQuotes.spreadPips * spec.pipSize;
    setAccount((prev) => ({
      ...prev,
      positions: prev.positions.map((p) => {
        if (p.pair !== signalPair) return p;
        const bePrice = Number(
          (p.side === 'BUY' ? p.openPrice + pad : p.openPrice - pad).toFixed(spec.decimals),
        );
        return { ...p, sl: bePrice };
      }),
    }));
    showNotice(`Moved SL to Break-Even (+spread cushion) on ${openOnPair.length} ${signalPair} trade${openOnPair.length === 1 ? '' : 's'}`);
  }, [signalPair, account.positions, activeQuotes.spreadPips, showNotice, hasLiveQuote]);

  const resetPracticeAccount = useCallback(
    (balanceUsd: number) => {
      setAccount(createInitialMt5Account(balanceUsd));
      setResetOpen(false);
      setEditingTicket(null);
      showNotice(`Practice account reset to ${fmtUsd(balanceUsd)} (1:400)`);
    },
    [showNotice],
  );

  // ResizeObserver for crisp HiDPI canvas
  useEffect(() => {
    const el = canvasWrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(280, Math.floor(entry.contentRect.width));
        const h = Math.max(260, Math.floor(entry.contentRect.height));
        setCanvasSize({ w, h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Precompute indicator arrays across full bars
  const indicators = useMemo(() => {
    const closes = bars.map((b) => b.c);
    return {
      ema20: showEma ? calcEmaSeries(closes, 20) : null,
      ema50: showEma ? calcEmaSeries(closes, 50) : null,
      bb: showBb ? calcBollingerSeries(closes, 20, 2) : null,
      rsi: showRsi ? calcRsiSeries(closes, 14) : null,
      macd: showMacd ? calcMacdSeries(closes, 12, 26, 9) : null,
    };
  }, [bars, showEma, showBb, showRsi, showMacd]);

  const activePositionsOnPair = useMemo(
    () => account.positions.filter((p) => p.pair === signalPair),
    [account.positions, signalPair],
  );
  const activePendingOnPair = useMemo(
    () => account.pendingOrders.filter((o) => o.pair === signalPair),
    [account.pendingOrders, signalPair],
  );

  // Draw MT5 Canvas via zero-lag requestAnimationFrame (no React re-render on pan/zoom/crosshair)
  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const now = performance.now();
    let keepAnimating = false;

    // Smoothly interpolate live forming price over 420ms
    const animDur = 420;
    let displayMid = activeQuotes.mid;
    if (animMidRef.current !== null && animToRef.current > 0) {
      const elapsed = now - animStartRef.current;
      if (elapsed < animDur && animStartRef.current > 0) {
        const t = Math.min(1, elapsed / animDur);
        const eased = 1 - Math.pow(1 - t, 3);
        displayMid = animFromRef.current + (animToRef.current - animFromRef.current) * eased;
        animMidRef.current = displayMid;
        keepAnimating = true;
      } else {
        displayMid = animToRef.current;
        animMidRef.current = displayMid;
      }
    }

    const pulseElapsed = now - lastPulseTsRef.current;
    const pulseActive = !isMarketClosed && lastPulseTsRef.current > 0 && pulseElapsed < 900;
    if (pulseActive) keepAnimating = true;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = canvasSize.w;
    const H = canvasSize.h;
    // Reuse GPU backing store unless dimensions/DPR actually changed
    if (
      backingSizeRef.current.w !== W ||
      backingSizeRef.current.h !== H ||
      backingSizeRef.current.dpr !== dpr
    ) {
      canvas.width = Math.floor(W * dpr);
      canvas.height = Math.floor(H * dpr);
      backingSizeRef.current = { w: W, h: H, dpr };
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Palette (strictly theme-aware, zero blue)
    const bg = isLight ? '#fffdf8' : '#0b0e0d';
    const grid = isLight ? 'rgba(28, 25, 23, 0.08)' : 'rgba(255, 255, 255, 0.06)';
    const axisBg = isLight ? '#f5f2eb' : '#111614';
    const axisBorder = isLight ? 'rgba(28, 25, 23, 0.14)' : 'rgba(255, 255, 255, 0.10)';
    const textMuted = isLight ? '#57534e' : '#9ca3af';
    const textStrong = isLight ? '#1c1917' : '#f3f4f6';
    const bullColor = isLight ? '#059669' : '#10b981';
    const bearColor = isLight ? '#e11d48' : '#f43f5e';
    const bidColor = isLight ? '#0f766e' : '#2dd4bf';
    const askColor = isLight ? '#e11d48' : '#fb7185';
    const crossColor = isLight ? 'rgba(28, 25, 23, 0.35)' : 'rgba(255, 255, 255, 0.30)';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    if (bars.length === 0) {
      ctx.fillStyle = textMuted;
      ctx.font = '13px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`Loading live ${signalPair} candles...`, W / 2, H / 2);
      return;
    }

    // Apply live interpolated price + real interbank/exchange spread to forming bar reference
    const spec = getInstrumentSpec(signalPair);
    const halfSpread = Math.max(spec.pipSize * 0.05, (activeQuotes.ask - activeQuotes.bid) / 2);
    const displayQuotes: PairQuotes = {
      mid: displayMid,
      bid: Number((displayMid - halfSpread).toFixed(spec.decimals)),
      ask: Number((displayMid + halfSpread).toFixed(spec.decimals)),
      spreadPips: activeQuotes.spreadPips,
    };
    const lastBarIdx = bars.length - 1;
    const rawLastBar = bars[lastBarIdx];
    const getBar = (idx: number): ScalpBar => {
      if (idx !== lastBarIdx) return bars[idx];
      return {
        ts: rawLastBar.ts,
        label: rawLastBar.label,
        o: rawLastBar.o,
        h: Math.max(rawLastBar.h, displayMid),
        l: Math.min(rawLastBar.l, displayMid),
        c: displayMid,
      };
    };

    const rightAxisW = W < 520 ? 64 : 76;
    const bottomAxisH = 24;
    const padTop = 12;
    const chartW = Math.max(80, W - rightAxisW);
    const usableH = Math.max(120, H - bottomAxisH - padTop);

    const subCount = (showRsi ? 1 : 0) + (showMacd ? 1 : 0);
    const subH = subCount > 0 ? Math.min(82, Math.floor(usableH * (subCount === 2 ? 0.2 : 0.24))) : 0;
    const mainH = usableH - subCount * subH;
    const mainTop = padTop;
    const mainBottom = mainTop + mainH;

    // Right axis panel
    ctx.fillStyle = axisBg;
    ctx.fillRect(chartW, 0, rightAxisW, H);
    ctx.strokeStyle = axisBorder;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(chartW + 0.5, 0);
    ctx.lineTo(chartW + 0.5, H);
    ctx.moveTo(0, H - bottomAxisH + 0.5);
    ctx.lineTo(W, H - bottomAxisH + 0.5);
    ctx.stroke();

    // Smooth fractional-pixel viewport slice
    const total = bars.length;
    const count = Math.min(Math.max(3, visibleCountRef.current), Math.max(3, total));
    const padRightBars = Math.min(3, Math.max(0.55, count * 0.16)); // keep final bar well-framed when zoomed in
    const maxPan = Math.max(0, total - count);
    const pan = autoScrollRef.current ? 0 : Math.max(0, Math.min(maxPan, panBarsRef.current));
    panBarsRef.current = pan;
    const rightEdgeFloat = total - pan;
    const leftEdgeFloat = rightEdgeFloat - count;
    const start = Math.max(0, Math.floor(leftEdgeFloat));
    const end = Math.min(total, Math.ceil(rightEdgeFloat));
    const slotW = chartW / (count + padRightBars);
    dragRef.current.slotW = slotW;
    const bodyW = Math.max(2, Math.min(96, Math.floor(slotW * 0.66)));

    // Calculate price min/max
    let minP = Infinity;
    let maxP = -Infinity;
    for (let i = start; i < end; i++) {
      const b = getBar(i);
      if (b.l < minP) minP = b.l;
      if (b.h > maxP) maxP = b.h;
      if (indicators.bb) {
        const up = indicators.bb.upper[i];
        const lo = indicators.bb.lower[i];
        if (up !== null && up > maxP) maxP = up;
        if (lo !== null && lo < minP) minP = lo;
      }
      if (indicators.ema20 && indicators.ema20[i] !== null) {
        const v = indicators.ema20[i] as number;
        if (v > maxP) maxP = v;
        if (v < minP) minP = v;
      }
    }
    // Include Bid/Ask on the active pair
    minP = Math.min(minP, displayQuotes.bid);
    maxP = Math.max(maxP, displayQuotes.ask);
    const baseSpan = Math.max(maxP - minP, spec.pipSize * 6);
    const marginPad = baseSpan * 0.08;
    minP -= marginPad;
    maxP += marginPad;
    const priceSpan = Math.max(maxP - minP, 1e-9);

    const xOf = (idx: number) => (idx - leftEdgeFloat + 0.5) * slotW;
    const yOf = (price: number) => mainTop + ((maxP - price) / priceSpan) * (mainH - 8) + 4;

    // Horizontal dashed grid + price axis labels
    const gridRows = 5;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (let r = 0; r <= gridRows; r++) {
      const ratio = r / gridRows;
      const y = Math.round(mainTop + 4 + ratio * (mainH - 8)) + 0.5;
      const priceVal = maxP - ratio * priceSpan;
      ctx.strokeStyle = grid;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(chartW, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = textMuted;
      ctx.fillText(formatPrice(priceVal, signalPair), chartW + 6, y);
    }

    // Vertical grid + time labels
    const labelEvery = Math.max(1, Math.floor(count / (W < 520 ? 4 : 7)));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let i = start; i < end; i++) {
      if (i % labelEvery !== 0) continue;
      const x = Math.round(xOf(i)) + 0.5;
      if (x < 16 || x > chartW - 16) continue;
      ctx.strokeStyle = grid;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x, mainTop);
      ctx.lineTo(x, H - bottomAxisH);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = textMuted;
      ctx.fillText(bars[i].label.slice(0, 11), x, H - bottomAxisH + 6);
    }

    // Clip to main plot region
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, mainTop, chartW, mainH);
    ctx.clip();

    // Bollinger Bands
    if (indicators.bb) {
      const { upper, mid, lower } = indicators.bb;
      ctx.fillStyle = isLight ? 'rgba(217, 119, 6, 0.08)' : 'rgba(245, 158, 11, 0.07)';
      ctx.beginPath();
      let started = false;
      for (let i = start; i < end; i++) {
        const u = upper[i];
        if (u === null) continue;
        if (!started) {
          ctx.moveTo(xOf(i), yOf(u));
          started = true;
        } else ctx.lineTo(xOf(i), yOf(u));
      }
      for (let i = end - 1; i >= start; i--) {
        const l = lower[i];
        if (l === null) continue;
        ctx.lineTo(xOf(i), yOf(l));
      }
      ctx.closePath();
      ctx.fill();

      const drawLine = (arr: Array<number | null>, color: string, width: number, dash: number[] = []) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.setLineDash(dash);
        ctx.beginPath();
        let st = false;
        for (let i = start; i < end; i++) {
          const v = arr[i];
          if (v === null) continue;
          if (!st) {
            ctx.moveTo(xOf(i), yOf(v));
            st = true;
          } else ctx.lineTo(xOf(i), yOf(v));
        }
        ctx.stroke();
        ctx.setLineDash([]);
      };
      drawLine(upper, isLight ? 'rgba(180, 83, 9, 0.65)' : 'rgba(251, 191, 36, 0.55)', 1);
      drawLine(mid, isLight ? 'rgba(180, 83, 9, 0.45)' : 'rgba(251, 191, 36, 0.35)', 1, [3, 3]);
      drawLine(lower, isLight ? 'rgba(180, 83, 9, 0.65)' : 'rgba(251, 191, 36, 0.55)', 1);
    }

    // Price series (Candles / Bars / Line)
    if (chartStyle === 'line') {
      ctx.strokeStyle = bullColor;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let i = start; i < end; i++) {
        const b = getBar(i);
        const x = xOf(i);
        const y = yOf(b.c);
        if (i === start) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      const grad = ctx.createLinearGradient(0, mainTop, 0, mainBottom);
      grad.addColorStop(0, isLight ? 'rgba(16, 185, 129, 0.16)' : 'rgba(16, 185, 129, 0.18)');
      grad.addColorStop(1, 'rgba(16, 185, 129, 0)');
      ctx.lineTo(xOf(end - 1), mainBottom);
      ctx.lineTo(xOf(start), mainBottom);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    } else if (chartStyle === 'bars') {
      ctx.lineWidth = 1.4;
      const tickW = Math.max(2, Math.floor(bodyW * 0.55));
      for (let i = start; i < end; i++) {
        const b = getBar(i);
        const x = Math.round(xOf(i)) + 0.5;
        const isUp = b.c >= b.o;
        ctx.strokeStyle = isUp ? bullColor : bearColor;
        ctx.beginPath();
        ctx.moveTo(x, yOf(b.h));
        ctx.lineTo(x, yOf(b.l));
        ctx.moveTo(x - tickW, yOf(b.o));
        ctx.lineTo(x, yOf(b.o));
        ctx.moveTo(x, yOf(b.c));
        ctx.lineTo(x + tickW, yOf(b.c));
        ctx.stroke();
      }
    } else {
      for (let i = start; i < end; i++) {
        const b = getBar(i);
        const x = Math.round(xOf(i));
        const isUp = b.c >= b.o;
        const col = isUp ? bullColor : bearColor;
        ctx.strokeStyle = col;
        ctx.fillStyle = col;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + 0.5, yOf(b.h));
        ctx.lineTo(x + 0.5, yOf(b.l));
        ctx.stroke();
        const yO = yOf(b.o);
        const yC = yOf(b.c);
        const top = Math.min(yO, yC);
        const h = Math.max(1.5, Math.abs(yC - yO));
        ctx.fillRect(Math.round(x - bodyW / 2), top, bodyW, h);
      }
    }

    // EMA 20 & EMA 50 overlays
    const drawEma = (arr: Array<number | null>, color: string) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      let st = false;
      for (let i = start; i < end; i++) {
        const v = arr[i];
        if (v === null) continue;
        if (!st) {
          ctx.moveTo(xOf(i), yOf(v));
          st = true;
        } else ctx.lineTo(xOf(i), yOf(v));
      }
      ctx.stroke();
    };
    if (indicators.ema20) drawEma(indicators.ema20, '#f59e0b');
    if (indicators.ema50) drawEma(indicators.ema50, '#14b8a6');

    // Position / SL / TP & Pending lines on chart
    const drawOrderLine = (
      price: number,
      color: string,
      dash: number[],
      tagText: string,
      axisLabel: string,
      alignLeft = true,
    ) => {
      if (price < minP || price > maxP) return;
      const y = Math.round(yOf(price)) + 0.5;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.1;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(chartW, y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Small inline MT5 order tag
      ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
      const tw = ctx.measureText(tagText).width + 10;
      const tx = alignLeft ? 6 : Math.max(6, chartW - tw - 6);
      ctx.fillStyle = color;
      ctx.fillRect(tx, y - 15, tw, 13);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(tagText, tx + 5, y - 8.5);

      // Right axis marker
      ctx.fillStyle = color;
      ctx.fillRect(chartW + 1, y - 7, rightAxisW - 2, 14);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.fillText(axisLabel, chartW + 5, y);
    };

    // Pending orders
    for (const ord of activePendingOnPair) {
      drawOrderLine(
        ord.triggerPrice,
        '#d97706',
        [5, 4],
        `#${ord.ticket} ${pendingLabel(ord.type)} ${ord.lots.toFixed(2)}`,
        formatPrice(ord.triggerPrice, signalPair),
      );
    }

    // Open positions
    for (const pos of activePositionsOnPair) {
      const { profitUsd } = calcPositionPnlUsd(pos, activeQuotes);
      const col = pos.side === 'BUY' ? '#059669' : '#e11d48';
      drawOrderLine(
        pos.openPrice,
        col,
        [6, 3],
        `#${pos.ticket} ${pos.side} ${pos.lots.toFixed(2)} (${fmtUsd(profitUsd, true)})`,
        formatPrice(pos.openPrice, signalPair),
      );
      if (pos.sl !== null) {
        drawOrderLine(pos.sl, '#dc2626', [2, 3], `SL #${pos.ticket}`, formatPrice(pos.sl, signalPair), false);
      }
      if (pos.tp !== null) {
        drawOrderLine(pos.tp, '#16a34a', [2, 3], `TP #${pos.ticket}`, formatPrice(pos.tp, signalPair), false);
      }
    }

    // Entry Shield Anti-Chase Lines directly on the candles (direction-aligned to active signal or HTF)
    if (shieldOverlay && (displayQuotes.mid > 0 || rawLastBar.c > 0)) {
      const midRef = displayQuotes.mid > 0 ? displayQuotes.mid : rawLastBar.c;
      const nearChart = (px: number) =>
        Number.isFinite(px) && px > 0 && Math.abs(px - midRef) <= Math.max(baseSpan * 1.6, spec.pipSize * 40);
      const dirTag = shieldOverlay.planDirection;
      if (nearChart(shieldOverlay.pullbackLimitPrice)) {
        drawOrderLine(
          shieldOverlay.pullbackLimitPrice,
          isLight ? '#b45309' : '#f59e0b',
          [5, 4],
          `${dirTag} Limit`,
          formatPrice(shieldOverlay.pullbackLimitPrice, signalPair),
          false,
        );
      }
      if (nearChart(shieldOverlay.confirmStopPrice)) {
        drawOrderLine(
          shieldOverlay.confirmStopPrice,
          isLight ? '#0f766e' : '#2dd4bf',
          [4, 4],
          `${dirTag} Stop`,
          formatPrice(shieldOverlay.confirmStopPrice, signalPair),
          false,
        );
      }
      if (nearChart(shieldOverlay.breakEvenPrice)) {
        drawOrderLine(
          shieldOverlay.breakEvenPrice,
          isLight ? '#047857' : '#34d399',
          [2, 3],
          `BE (${dirTag})`,
          formatPrice(shieldOverlay.breakEvenPrice, signalPair),
          false,
        );
      }
    }

    // Bid & Ask live lines (using smooth interpolated displayQuotes)
    const yBid = Math.round(yOf(displayQuotes.bid)) + 0.5;
    const yAsk = Math.round(yOf(displayQuotes.ask)) + 0.5;
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = bidColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, yBid);
    ctx.lineTo(chartW, yBid);
    ctx.stroke();

    ctx.strokeStyle = askColor;
    ctx.beginPath();
    ctx.moveTo(0, yAsk);
    ctx.lineTo(chartW, yAsk);
    ctx.stroke();
    ctx.setLineDash([]);

    // Real-tick pulse ring at the active forming candle tip
    if (pulseActive) {
      const tipX = xOf(lastBarIdx);
      const tipY = yOf(displayMid);
      if (tipX >= 0 && tipX <= chartW && tipY >= mainTop && tipY <= mainBottom) {
        const p = Math.min(1, pulseElapsed / 900);
        ctx.strokeStyle = `rgba(45, 212, 191, ${(1 - p) * 0.85})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(tipX, tipY, 3 + p * 12, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.restore();

    // Bid/Ask axis tags (drawn outside clip so crisp on right axis)
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    if (yAsk >= mainTop && yAsk <= mainBottom) {
      ctx.fillStyle = askColor;
      ctx.fillRect(chartW + 1, yAsk - 14, rightAxisW - 2, 13);
      ctx.fillStyle = isLight ? '#ffffff' : '#0b0e0d';
      ctx.fillText(formatPrice(displayQuotes.ask, signalPair), chartW + 5, yAsk - 7.5);
    }
    if (yBid >= mainTop && yBid <= mainBottom) {
      ctx.fillStyle = bidColor;
      ctx.fillRect(chartW + 1, yBid, rightAxisW - 2, 14);
      ctx.fillStyle = isLight ? '#ffffff' : '#0b0e0d';
      ctx.fillText(formatPrice(displayQuotes.bid, signalPair), chartW + 5, yBid + 7);
    }

    // Honest market status label inside main canvas corner
    if (isMarketClosed) {
      const msg = 'Market Closed · Last Live Close';
      ctx.font = '10px "JetBrains Mono", monospace';
      const mw = ctx.measureText(msg).width + 12;
      ctx.fillStyle = isLight ? 'rgba(245, 158, 11, 0.16)' : 'rgba(245, 158, 11, 0.18)';
      ctx.fillRect(chartW - mw - 8, mainBottom - 20, mw, 16);
      ctx.fillStyle = isLight ? '#92400e' : '#fcd34d';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(msg, chartW - 14, mainBottom - 12);
    }

    // Indicator legend top-right of main canvas
    if (showEma || showBb) {
      const items: string[] = [];
      if (showEma) items.push('EMA20 · EMA50');
      if (showBb) items.push('BB(20,2)');
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillStyle = textMuted;
      ctx.fillText(items.join('  |  '), chartW - 8, mainTop + 4);
    }

    // Sub-panels: RSI and/or MACD
    let cursorTop = mainBottom;
    if (showRsi && indicators.rsi) {
      const panelTop = cursorTop;
      const panelH = subH;
      cursorTop += panelH;
      ctx.strokeStyle = axisBorder;
      ctx.beginPath();
      ctx.moveTo(0, panelTop + 0.5);
      ctx.lineTo(W, panelTop + 0.5);
      ctx.stroke();

      const yRsi = (v: number) => panelTop + 6 + ((100 - v) / 100) * (panelH - 12);
      ctx.strokeStyle = grid;
      ctx.setLineDash([2, 3]);
      for (const lvl of [30, 70]) {
        const y = Math.round(yRsi(lvl)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(chartW, y);
        ctx.stroke();
        ctx.fillStyle = textMuted;
        ctx.font = '9.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(lvl), chartW + 6, y);
      }
      ctx.setLineDash([]);

      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      let st = false;
      for (let i = start; i < end; i++) {
        const v = indicators.rsi[i];
        if (v === null) continue;
        if (!st) {
          ctx.moveTo(xOf(i), yRsi(v));
          st = true;
        } else ctx.lineTo(xOf(i), yRsi(v));
      }
      ctx.stroke();

      ctx.fillStyle = textMuted;
      ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const lastRsi = indicators.rsi[end - 1];
      ctx.fillText(`RSI(14)${lastRsi !== null ? ` ${lastRsi.toFixed(1)}` : ''}`, 8, panelTop + 4);
    }

    if (showMacd && indicators.macd) {
      const panelTop = cursorTop;
      const panelH = subH;
      ctx.strokeStyle = axisBorder;
      ctx.beginPath();
      ctx.moveTo(0, panelTop + 0.5);
      ctx.lineTo(W, panelTop + 0.5);
      ctx.stroke();

      let maxAbs = 0.00001;
      for (let i = start; i < end; i++) {
        const m = indicators.macd.macd[i];
        const s = indicators.macd.signal[i];
        const h = indicators.macd.hist[i];
        if (m !== null) maxAbs = Math.max(maxAbs, Math.abs(m));
        if (s !== null) maxAbs = Math.max(maxAbs, Math.abs(s));
        if (h !== null) maxAbs = Math.max(maxAbs, Math.abs(h));
      }
      const midY = panelTop + panelH / 2;
      const yM = (v: number) => midY - (v / maxAbs) * (panelH * 0.38);

      ctx.strokeStyle = grid;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(chartW, midY);
      ctx.stroke();

      for (let i = start; i < end; i++) {
        const h = indicators.macd.hist[i];
        if (h === null) continue;
        const x = xOf(i);
        const y = yM(h);
        ctx.fillStyle = h >= 0 ? 'rgba(16, 185, 129, 0.45)' : 'rgba(244, 63, 94, 0.45)';
        ctx.fillRect(x - bodyW / 2, Math.min(midY, y), Math.max(1.5, bodyW), Math.abs(y - midY));
      }
      const drawMacdLine = (arr: Array<number | null>, col: string) => {
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        let st = false;
        for (let i = start; i < end; i++) {
          const v = arr[i];
          if (v === null) continue;
          if (!st) {
            ctx.moveTo(xOf(i), yM(v));
            st = true;
          } else ctx.lineTo(xOf(i), yM(v));
        }
        ctx.stroke();
      };
      drawMacdLine(indicators.macd.macd, '#14b8a6');
      drawMacdLine(indicators.macd.signal, '#f59e0b');

      ctx.fillStyle = textMuted;
      ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('MACD(12,26,9)', 8, panelTop + 4);
    }

    // Crosshair & exact price readout (zero React state reads/writes)
    const { idx: hoverIdx, y: hoverY } = hoverRef.current;
    if (hoverIdx !== null && hoverIdx >= start && hoverIdx < end) {
      const hx = Math.round(xOf(hoverIdx)) + 0.5;
      ctx.strokeStyle = crossColor;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(hx, mainTop);
      ctx.lineTo(hx, H - bottomAxisH);
      if (hoverY !== null && hoverY >= mainTop && hoverY <= mainBottom) {
        ctx.moveTo(0, Math.round(hoverY) + 0.5);
        ctx.lineTo(chartW, Math.round(hoverY) + 0.5);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      if (hoverY !== null && hoverY >= mainTop && hoverY <= mainBottom) {
        const hoverPrice = maxP - ((hoverY - mainTop - 4) / (mainH - 8)) * priceSpan;
        ctx.fillStyle = textStrong;
        ctx.fillRect(chartW + 1, hoverY - 8, rightAxisW - 2, 16);
        ctx.fillStyle = bg;
        ctx.font = 'bold 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(formatPrice(hoverPrice, signalPair), chartW + 5, hoverY);
      }

      const b = getBar(hoverIdx);
      const ohlcText = `${b.label}  O:${formatPrice(b.o, signalPair)}  H:${formatPrice(b.h, signalPair)}  L:${formatPrice(b.l, signalPair)}  C:${formatPrice(b.c, signalPair)}`;
      ctx.font = '10px "JetBrains Mono", monospace';
      const tw = ctx.measureText(ohlcText).width + 12;
      ctx.fillStyle = isLight ? 'rgba(255,253,248,0.92)' : 'rgba(11,14,13,0.92)';
      ctx.fillRect(6, mainBottom - 20, Math.min(tw, chartW - 12), 16);
      ctx.fillStyle = textStrong;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(ohlcText, 12, mainBottom - 12);
    }

    if (keepAnimating) {
      scheduleDraw();
    }
  }, [
    bars,
    canvasSize,
    chartStyle,
    isLight,
    signalPair,
    activeQuotes,
    isMarketClosed,
    indicators,
    showEma,
    showBb,
    showRsi,
    showMacd,
    activePositionsOnPair,
    activePendingOnPair,
    shieldOverlay,
    scheduleDraw,
  ]);

  useEffect(() => {
    drawFnRef.current = drawFrame;
    scheduleDraw();
  }, [drawFrame, scheduleDraw]);

  // Smooth zero-lag pointer & wheel handlers (no React re-renders during drag/hover)
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startPanBars: autoScrollRef.current ? 0 : panBarsRef.current,
      slotW: dragRef.current.slotW || 8,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const rightAxisW = canvasSize.w < 520 ? 64 : 76;
    const chartW = Math.max(80, canvasSize.w - rightAxisW);
    const total = bars.length;
    const count = Math.min(Math.max(3, visibleCountRef.current), Math.max(3, total));
    const maxPan = Math.max(0, total - count);

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const barShift = dx / Math.max(2, dragRef.current.slotW);
      const nextPan = Math.max(0, Math.min(maxPan, dragRef.current.startPanBars + barShift));
      const nowAuto = nextPan <= 0.15;
      panBarsRef.current = nowAuto ? 0 : nextPan;
      if (autoScrollRef.current !== nowAuto) {
        autoScrollRef.current = nowAuto;
        setIsAutoScroll(nowAuto);
      }
    }

    const curPan = autoScrollRef.current ? 0 : panBarsRef.current;
    const leftEdgeFloat = total - curPan - count;
    const padRightBars = Math.min(3, Math.max(0.55, count * 0.16));
    const slotW = dragRef.current.slotW || chartW / (count + padRightBars);
    const rawIdx = Math.floor(leftEdgeFloat + x / slotW);
    if (x >= 0 && x <= chartW && rawIdx >= 0 && rawIdx < total) {
      hoverRef.current = { idx: rawIdx, y };
    } else {
      hoverRef.current = { idx: null, y: null };
    }
    scheduleDraw();
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const cur = visibleCountRef.current;
    const step = Math.max(1, Math.round(cur * 0.18));
    const delta = e.deltaY > 0 ? step : -step;
    visibleCountRef.current = Math.max(3, Math.min(200, cur + delta));
    if (delta < 0 && (autoScrollRef.current || panBarsRef.current < 1)) {
      panBarsRef.current = 0;
      autoScrollRef.current = true;
    }
    scheduleDraw();
  };

  // Ticket live preview calculations
  const ticketPreview = useMemo(() => {
    const spec = getInstrumentSpec(signalPair);
    const pipVal = calcPipValuePerLotUsd(signalPair, activeQuotes.mid) * lotSize;
    const slPips = slMode === 'pips' ? Math.max(0, Number(ticketSl) || 0) : 0;
    const tpPips = slMode === 'pips' ? Math.max(0, Number(ticketTp) || 0) : 0;
    const marginUsd = calcMarginRequiredUsd(signalPair, lotSize, activeQuotes.mid, account.leverage);
    const spreadCostUsd = spec.typicalSpreadPips * pipVal;
    const riskUsd = slPips * pipVal;
    const rewardUsd = tpPips * pipVal;
    const rr = slPips > 0 && tpPips > 0 ? tpPips / slPips : null;
    return { pipVal, marginUsd, spreadCostUsd, riskUsd, rewardUsd, rr };
  }, [signalPair, activeQuotes.mid, lotSize, slMode, ticketSl, ticketTp, account.leverage]);

  const chartHeightClass = fullScreen
    ? 'flex-1 min-h-0'
    : tallMode
      ? 'h-[62vh] min-h-[460px]'
      : 'h-[430px] sm:h-[480px]';

  const splitPrice = (price: number) => {
    const s = formatPrice(price, signalPair);
    if (s.length <= 3) return { head: s, big: '', tail: '' };
    return { head: s.slice(0, -3), big: s.slice(-3, -1), tail: s.slice(-1) };
  };
  const bidParts = splitPrice(activeQuotes.bid);
  const askParts = splitPrice(activeQuotes.ask);

  return (
    <div
      className={`rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-[#0c100e] overflow-hidden ${
        fullScreen ? 'flex-1 min-h-0 flex flex-col rounded-none border-0' : ''
      }`}
    >
      {/* MT5 Top Terminal Toolbar (auto-hidden when full-screen widgets are collapsed) */}
      {(!fullScreen || fsWidgetsOpen) && (
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-[#111715]">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowMarketWatch((v) => !v)}
            className={`hidden lg:inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
              showMarketWatch
                ? 'border-amber-500/40 bg-amber-500/15 text-stone-900 dark:text-amber-200'
                : 'border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-300 hover:bg-stone-200/60 dark:hover:bg-white/5'
            }`}
            title="Toggle Market Watch"
          >
            <PanelLeft className="w-3.5 h-3.5" />
            <span>Market Watch</span>
          </button>

          <div className="flex items-center rounded border border-stone-200 dark:border-white/10 p-0.5 bg-white dark:bg-black/30">
            {[
              { id: 'candles' as const, icon: CandlestickChart, label: 'Candles' },
              { id: 'bars' as const, icon: BarChart2, label: 'Bars' },
              { id: 'line' as const, icon: LineChart, label: 'Line' },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setChartStyle(s.id)}
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                  chartStyle === s.id
                    ? 'bg-stone-900 text-white dark:bg-amber-400 dark:text-stone-950'
                    : 'text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
                }`}
                title={s.label}
              >
                <s.icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{s.label}</span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-0.5 rounded border border-stone-200 dark:border-white/10 p-0.5 bg-white dark:bg-black/30">
            <button
              type="button"
              onClick={() => {
                const cur = visibleCountRef.current;
                const step = cur <= 8 ? 1 : cur <= 16 ? 2 : cur <= 32 ? 4 : cur <= 64 ? 8 : 16;
                visibleCountRef.current = Math.max(3, cur - step);
                if (autoScrollRef.current || panBarsRef.current < 1) {
                  panBarsRef.current = 0;
                  autoScrollRef.current = true;
                }
                scheduleDraw();
              }}
              className="p-1 rounded text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/10"
              title="Zoom In (down to 3 bars)"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                const cur = visibleCountRef.current;
                const step = cur < 8 ? 1 : cur < 16 ? 2 : cur < 32 ? 4 : cur < 64 ? 8 : 16;
                visibleCountRef.current = Math.min(200, cur + step);
                scheduleDraw();
              }}
              className="p-1 rounded text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/10"
              title="Zoom Out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                panBarsRef.current = 0;
                autoScrollRef.current = true;
                setIsAutoScroll(true);
                scheduleDraw();
              }}
              className={`px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded ${
                isAutoScroll
                  ? 'bg-emerald-600/20 text-emerald-700 dark:text-emerald-300'
                  : 'text-stone-500 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-white/10'
              }`}
              title="Scroll to latest candle"
            >
              Live
            </button>
          </div>

          <div className="flex items-center gap-1 pl-0.5">
            <span className="text-[10px] text-stone-500 dark:text-stone-400">Auto SL/TP:</span>
            <select
              value={slTpPresetId}
              onChange={(e) => setSlTpPresetId(e.target.value)}
              className="text-[11px] font-mono rounded border border-emerald-500/40 bg-white dark:bg-[#0b0e0d] text-stone-800 dark:text-stone-100 px-1.5 py-0.5 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            >
              {SLTP_PRESETS.map((pr) => (
                <option key={pr.id} value={pr.id}>
                  {pr.id === 'model' && modelSignal
                    ? `Model (${modelSignal.slPips.toFixed(0)}/${modelSignal.tpPips.toFixed(0)}p)`
                    : pr.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
          <span className="text-stone-600 dark:text-stone-300 font-semibold hidden sm:inline">
            {signalPair} · {MT5_TF_LABEL[activeInterval]} · 1:{account.leverage}
          </span>
          <button
            type="button"
            onClick={() => setShowOneClick((v) => !v)}
            className={`px-2 py-1 rounded border font-semibold whitespace-nowrap ${
              showOneClick
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-300'
            }`}
          >
            One-Click Trade
          </button>
          {account.positions.length > 0 && (() => {
            const uniquePairs = Array.from(new Set(account.positions.map((p) => p.pair)));
            const pairsLabel =
              uniquePairs.length === 1
                ? uniquePairs[0]
                : `${uniquePairs[0]} +${uniquePairs.length - 1}`;
            return (
              <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-[10.5px] font-mono tabular-nums whitespace-nowrap">
                <span className="font-bold text-stone-800 dark:text-stone-100">
                  {account.positions.length} open ({pairsLabel})
                </span>
                <span className={accountStats.floatingUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-rose-600 dark:text-rose-400 font-bold'}>
                  {fmtUsd(accountStats.floatingUsd, true)}
                </span>
                <button
                  type="button"
                  onClick={closeAllPositions}
                  className="px-1.5 py-0.5 text-[10px] rounded bg-rose-600 hover:bg-rose-500 text-white font-semibold cursor-pointer"
                >
                  Close All
                </button>
              </div>
            );
          })()}
          <MarketClosedCompactBadge nowMs={Date.now()} liveFeedClosed={isMarketClosed} />
          <button
            type="button"
            onClick={() => setResetOpen((v) => !v)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-300 hover:bg-stone-200/60 dark:hover:bg-white/5 whitespace-nowrap"
            title="Reset Practice Account Balance"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>
      </div>
      )}

      {/* Inline Reset Confirmation Strip */}
      {resetOpen && (
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-amber-500/30 bg-amber-500/10 text-xs">
          <span className="text-stone-800 dark:text-amber-100 font-medium">
            Reset practice balance &amp; clear open positions/history:
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {RESET_BALANCES.map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => resetPracticeAccount(amt)}
                className="px-2.5 py-1 rounded font-mono font-semibold border border-amber-500/40 bg-white dark:bg-[#0c100e] text-stone-800 dark:text-amber-200 hover:bg-amber-500 hover:text-stone-950 transition-colors"
              >
                ${amt.toLocaleString('en-US')}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setResetOpen(false)}
              className="p-1 text-stone-500 hover:text-stone-900 dark:hover:text-white"
              aria-label="Cancel reset"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Toast Feedback Strip */}
      {toast && (
        <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-1.5 border-b border-emerald-500/30 bg-emerald-500/10 text-xs font-mono text-emerald-800 dark:text-emerald-200">
          <span>{toast}</span>
          <button type="button" onClick={() => setToast('')} className="opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Split: Market Watch Sidebar + MT5 Chart Canvas */}
      <div className={`flex min-h-0 overflow-hidden ${fullScreen ? 'flex-1' : ''}`}>
        {showMarketWatch && !fullScreen && (
          <aside className="hidden lg:flex w-56 shrink-0 flex-col border-r border-stone-200 dark:border-white/10 bg-stone-50/70 dark:bg-[#0f1412]">
            <div className="px-2.5 py-1.5 border-b border-stone-200 dark:border-white/10 flex items-center justify-between text-[10px] font-mono text-stone-500 dark:text-stone-400">
              <span className="font-semibold text-stone-700 dark:text-stone-200">Symbol</span>
              <div className="flex items-center gap-3">
                <span>Bid</span>
                <span>Ask</span>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto">
              {MARKET_CATEGORIES.map((cat) => {
                const items = getInstrumentsByCategory(cat.id);
                return (
                  <div key={cat.id}>
                    <div className="sticky top-0 z-10 px-2.5 py-1 bg-stone-200/90 dark:bg-[#161e1b] border-y border-stone-200 dark:border-white/10 flex items-center justify-between text-[9px] font-bold uppercase tracking-wider text-stone-600 dark:text-stone-300">
                      <span>{cat.shortTitle}</span>
                      <span className={cat.is24x7 ? 'text-emerald-700 dark:text-emerald-400 font-mono' : 'text-stone-500 dark:text-stone-400 font-mono'}>
                        {cat.is24x7 ? '24/7' : items.length}
                      </span>
                    </div>
                    <div className="divide-y divide-stone-200/70 dark:divide-white/5">
                      {items.map((inst) => {
                        const p = inst.symbol;
                        const q = quotesByPair[p];
                        const hasQ = q && q.mid > 0;
                        const selected = p === signalPair;
                        const openCount = account.positions.filter((pos) => pos.pair === p).length;
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => onSelectSignalPair(p)}
                            className={`w-full px-2.5 py-1.5 flex items-center justify-between text-left transition-colors font-mono tabular-nums ${
                              selected
                                ? 'bg-amber-500/15 text-stone-950 dark:text-white'
                                : 'hover:bg-stone-200/50 dark:hover:bg-white/5 text-stone-700 dark:text-stone-300'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-[11px] font-semibold flex items-center gap-1">
                                <span>{p}</span>
                                {openCount > 0 && (
                                  <span className="text-[9px] text-emerald-600 dark:text-emerald-400">
                                    ({openCount})
                                  </span>
                                )}
                              </div>
                              <div className="text-[9.5px] text-stone-500 dark:text-stone-400 truncate">
                                {hasQ ? `Spr ${q.spreadPips.toFixed(1)}` : `Std ${inst.typicalSpread}`}
                              </div>
                            </div>
                            <div className="text-right text-[10px] leading-tight">
                              <div className="text-teal-700 dark:text-teal-300">{hasQ ? formatPrice(q.bid, p) : '—'}</div>
                              <div className="text-rose-600 dark:text-rose-400">{hasQ ? formatPrice(q.ask, p) : '—'}</div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>
        )}

        {/* Interactive MT5 Canvas */}
        <div ref={canvasWrapRef} className={`relative flex-1 min-w-0 ${chartHeightClass} select-none`}>
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={() => {
              dragRef.current.active = false;
              hoverRef.current = { idx: null, y: null };
              scheduleDraw();
            }}
            onDoubleClick={() => {
              panBarsRef.current = 0;
              autoScrollRef.current = true;
              setIsAutoScroll(true);
              scheduleDraw();
            }}
            onWheel={handleWheel}
            className="w-full h-full cursor-crosshair block touch-none"
          />

          {/* Floating MT5 One-Click Trading Panel (Top-Left) */}
          {showOneClick && (!fullScreen || fsWidgetsOpen) && (
            <div className="absolute top-2 left-2 z-10 flex items-stretch rounded border border-stone-300/90 dark:border-white/20 bg-white/95 dark:bg-[#0f1513]/95 shadow-sm overflow-hidden font-mono tabular-nums backdrop-blur-sm">
              {/* SELL Button */}
              <button
                type="button"
                disabled={!hasLiveQuote}
                onClick={() => executeMarketOrder('SELL')}
                className="flex flex-col justify-between px-2.5 sm:px-3 py-1.5 bg-rose-600 hover:bg-rose-500 active:bg-rose-700 disabled:opacity-45 disabled:cursor-not-allowed text-white transition-colors min-w-[78px] sm:min-w-[92px] text-left cursor-pointer"
                title={
                  hasLiveQuote
                    ? `Practice SELL ${lotSize.toFixed(2)} ${signalPair} @ ${formatPrice(activeQuotes.bid, signalPair)}`
                    : `Waiting for live ${signalPair} quote...`
                }
              >
                <span className="text-[9.5px] font-semibold opacity-90 flex items-center gap-0.5">
                  <TrendingDown className="w-2.5 h-2.5" />
                  <span>SELL</span>
                </span>
                <span className="leading-none mt-0.5">
                  <span className="text-[10px] opacity-90">{bidParts.head}</span>
                  <span className="text-sm sm:text-base font-bold">{bidParts.big}</span>
                  <span className="text-[9.5px] align-top opacity-90">{bidParts.tail}</span>
                </span>
              </button>

              {/* Center Pair, Spread & Volume Stepper */}
              <div className="flex flex-col items-center justify-between px-1.5 py-1 bg-stone-50 dark:bg-[#131a18] border-x border-stone-200 dark:border-white/10 min-w-[82px]">
                <span className="text-[9px] font-bold text-stone-700 dark:text-stone-200 leading-none">
                  {hasLiveQuote ? `${signalPair} · ${activeQuotes.spreadPips.toFixed(1)}` : `${signalPair} · Live...`}
                </span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => setLotSize((v) => Math.max(0.01, Number((v - (v <= 0.1 ? 0.01 : 0.05)).toFixed(2))))}
                    className="p-0.5 rounded hover:bg-stone-200 dark:hover:bg-white/10 text-stone-700 dark:text-stone-200"
                    aria-label="Decrease lot size"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="20"
                    value={lotSize}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n)) setLotSize(Math.max(0.01, Math.min(20, n)));
                    }}
                    className="w-11 text-center text-[11px] font-bold bg-transparent text-stone-900 dark:text-stone-100 focus:outline-none"
                    aria-label="Lot size"
                  />
                  <button
                    type="button"
                    onClick={() => setLotSize((v) => Math.min(20, Number((v + (v < 0.1 ? 0.01 : 0.05)).toFixed(2))))}
                    className="p-0.5 rounded hover:bg-stone-200 dark:hover:bg-white/10 text-stone-700 dark:text-stone-200"
                    aria-label="Increase lot size"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
                <span className={`text-[9px] font-semibold ${hasLiveQuote ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}`}>
                  {!hasLiveQuote
                    ? 'Awaiting quote'
                    : activePreset.slPips > 0
                      ? `${activePreset.id === 'model' ? 'M ' : ''}${activePreset.slPips}/${activePreset.tpPips}p`
                      : 'No SL/TP'}
                </span>
              </div>

              {/* BUY Button */}
              <button
                type="button"
                disabled={!hasLiveQuote}
                onClick={() => executeMarketOrder('BUY')}
                className="flex flex-col justify-between px-2.5 sm:px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed text-white transition-colors min-w-[78px] sm:min-w-[92px] text-right cursor-pointer"
                title={
                  hasLiveQuote
                    ? `Practice BUY ${lotSize.toFixed(2)} ${signalPair} @ ${formatPrice(activeQuotes.ask, signalPair)}`
                    : `Waiting for live ${signalPair} quote...`
                }
              >
                <span className="text-[9.5px] font-semibold opacity-90 flex items-center justify-end gap-0.5">
                  <span>BUY</span>
                  <TrendingUp className="w-2.5 h-2.5" />
                </span>
                <span className="leading-none mt-0.5">
                  <span className="text-[10px] opacity-90">{askParts.head}</span>
                  <span className="text-sm sm:text-base font-bold">{askParts.big}</span>
                  <span className="text-[9.5px] align-top opacity-90">{askParts.tail}</span>
                </span>
              </button>
            </div>
          )}

          {/* Compact Entry Shield On-Chart Status (non-fullscreen only; fullscreen uses the interactive Co-Pilot dock below) */}
          {shieldOverlay && !fullScreen && (
            <div
              className={`absolute left-2 z-10 max-w-[calc(100%-96px)] rounded border px-2 py-1 font-mono text-[9.5px] leading-tight backdrop-blur-sm pointer-events-none ${
                showOneClick ? 'top-[76px] sm:top-[80px]' : 'top-2'
              } ${
                shieldOverlay.verdict === 'CONFIRMED'
                  ? 'border-emerald-500/50 bg-emerald-50/92 dark:bg-emerald-950/85 text-emerald-900 dark:text-emerald-100'
                  : shieldOverlay.verdict === 'CAUTION'
                    ? 'border-amber-500/50 bg-amber-50/92 dark:bg-amber-950/85 text-amber-900 dark:text-amber-100'
                    : 'border-rose-500/50 bg-rose-50/92 dark:bg-rose-950/85 text-rose-900 dark:text-rose-100'
              }`}
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                <span className="font-bold">
                  {shieldOverlay.verdict === 'CONFIRMED'
                    ? `GREEN ${shieldOverlay.planDirection}`
                    : shieldOverlay.verdict === 'CAUTION'
                      ? `WAIT / ${shieldOverlay.planDirection} LIMIT`
                      : 'BLOCKED'}
                </span>
                <span>{shieldOverlay.inCloseWindow ? 'CLOSE WIN' : 'FORMING'} {shieldOverlay.candleCloseLabel}</span>
                <span>HTF: <strong>{shieldOverlay.htfStatus}</strong></span>
                <span className="hidden sm:inline">
                  {shieldOverlay.isChasing ? `CHASING (${shieldOverlay.stretchAtr}×)` : 'FAIR'}
                </span>
                <span className="text-amber-700 dark:text-amber-300">
                  L:{formatPrice(shieldOverlay.pullbackLimitPrice, signalPair)}
                </span>
                <span className="text-teal-700 dark:text-teal-300">
                  S:{formatPrice(shieldOverlay.confirmStopPrice, signalPair)}
                </span>
                <span className="text-emerald-700 dark:text-emerald-300">
                  BE:{formatPrice(shieldOverlay.breakEvenPrice, signalPair)}
                </span>
                <span className="hidden md:inline opacity-80">
                  T-stop {shieldOverlay.timeStopLabel}
                </span>
              </div>
            </div>
          )}

          {/* Compact Zoom Cluster in Pure Full Screen Mode */}
          {fullScreen && !fsWidgetsOpen && (
            <div className="absolute bottom-3 left-3 z-10 flex items-center gap-0.5 rounded-md border border-stone-300/70 dark:border-white/15 bg-white/80 dark:bg-[#0b100e]/75 p-0.5 backdrop-blur-md">
              <button
                type="button"
                onClick={() => {
                  const cur = visibleCountRef.current;
                  const step = cur <= 8 ? 1 : cur <= 16 ? 2 : cur <= 32 ? 4 : cur <= 64 ? 8 : 16;
                  visibleCountRef.current = Math.max(3, cur - step);
                  if (autoScrollRef.current || panBarsRef.current < 1) {
                    panBarsRef.current = 0;
                    autoScrollRef.current = true;
                  }
                  scheduleDraw();
                }}
                className="p-1.5 rounded text-stone-700 dark:text-stone-200 hover:bg-stone-200/70 dark:hover:bg-white/10"
                title="Zoom In (down to 3 bars)"
                aria-label="Zoom In"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const cur = visibleCountRef.current;
                  const step = cur < 8 ? 1 : cur < 16 ? 2 : cur < 32 ? 4 : cur < 64 ? 8 : 16;
                  visibleCountRef.current = Math.min(200, cur + step);
                  scheduleDraw();
                }}
                className="p-1.5 rounded text-stone-700 dark:text-stone-200 hover:bg-stone-200/70 dark:hover:bg-white/10"
                title="Zoom Out"
                aria-label="Zoom Out"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  panBarsRef.current = 0;
                  autoScrollRef.current = true;
                  setIsAutoScroll(true);
                  scheduleDraw();
                }}
                className={`px-2 py-1 text-[10px] font-mono font-semibold rounded ${
                  isAutoScroll
                    ? 'bg-emerald-600/20 text-emerald-700 dark:text-emerald-300'
                    : 'text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-white/10'
                }`}
                title="Scroll to latest candle"
              >
                Live
              </button>
            </div>
          )}

        </div>
      </div>

      {/* Creative Full Screen Entry Co-Pilot Dock (4 Interactive Tactical Tiles) */}
      {fullScreen && fsWidgetsOpen && shieldOverlay && (() => {
        const holdPct = Math.min(
          100,
          Math.round((shieldOverlay.stabilitySeconds / Math.max(1, shieldOverlay.requiredStabilitySeconds)) * 100),
        );
        const dir = shieldOverlay.planDirection;
        const locked = shieldOverlay.cooldownSecondsLeft > 0;
        const openOnPairCount = activePositionsOnPair.length;
        const cdMin = Math.floor(shieldOverlay.cooldownSecondsLeft / 60);
        const cdSec = shieldOverlay.cooldownSecondsLeft % 60;
        const cdText = `${String(cdMin).padStart(2, '0')}:${String(cdSec).padStart(2, '0')}`;
        const dockTone =
          shieldOverlay.verdict === 'CONFIRMED'
            ? 'border-emerald-500/50 bg-emerald-500/[0.08]'
            : shieldOverlay.verdict === 'CAUTION'
              ? 'border-amber-500/45 bg-amber-500/[0.07]'
              : 'border-rose-500/45 bg-rose-500/[0.07]';
        return (
          <div className={`shrink-0 max-h-[42vh] overflow-y-auto border-t ${dockTone} backdrop-blur-md bg-white/95 dark:bg-[#0d1210]/95`}>
            {/* Toggle Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1 border-b border-stone-200/70 dark:border-white/10 text-[10px] font-mono tabular-nums">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`px-1.5 py-0.5 rounded font-bold text-white ${
                    shieldOverlay.verdict === 'CONFIRMED'
                      ? 'bg-emerald-600'
                      : shieldOverlay.verdict === 'CAUTION'
                        ? 'bg-amber-500 text-stone-950'
                        : 'bg-rose-600'
                  }`}
                >
                  {shieldOverlay.verdict === 'CONFIRMED'
                    ? `GREEN ${dir}`
                    : shieldOverlay.verdict === 'CAUTION'
                      ? `PLAN ${dir}`
                      : 'SHIELD BLOCK'}
                </span>
                <span className="font-semibold text-stone-800 dark:text-stone-100">
                  {shieldOverlay.isHtfGuided
                    ? `HTF-aligned ${dir} plan (active TF is WAIT)`
                    : shieldOverlay.verdictTitle}
                </span>
                <span className="text-stone-500 dark:text-stone-400">
                  Lot: <strong>{lotSize.toFixed(2)}</strong> · {activePreset.slPips > 0 ? `SL ${activePreset.slPips}p / TP ${activePreset.tpPips}p` : 'No SL/TP'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setCopilotOpen((v) => !v)}
                className="px-2 py-0.5 rounded border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 font-sans font-semibold"
              >
                {copilotOpen ? 'Hide Co-Pilot' : 'Show Co-Pilot'}
              </button>
            </div>

            {copilotOpen && (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2 p-2.5 text-[10.5px]">
                {/* 1. Anti-Repaint Progress */}
                <div className="rounded border border-stone-200 dark:border-white/10 bg-stone-50/90 dark:bg-black/35 px-2.5 py-2 space-y-1">
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-semibold text-stone-700 dark:text-stone-200 font-sans">
                      Anti-Repaint Timer
                    </span>
                    <span
                      className={`font-bold ${
                        shieldOverlay.inCloseWindow
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {shieldOverlay.inCloseWindow ? 'CLOSE WIN' : 'FORMING'} · {shieldOverlay.candleCloseLabel}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-stone-200 dark:bg-white/10 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        holdPct >= 100 && shieldOverlay.inCloseWindow ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                      style={{ width: `${holdPct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between font-mono text-[9.5px] text-stone-500 dark:text-stone-400">
                    <span>Hold {Math.min(shieldOverlay.stabilitySeconds, shieldOverlay.requiredStabilitySeconds)}s/{shieldOverlay.requiredStabilitySeconds}s</span>
                    <span>{holdPct >= 100 ? 'Stable ✓' : 'Waiting…'}</span>
                  </div>
                </div>

                {/* 2. HTF Trend Filter Pills */}
                <div className="rounded border border-stone-200 dark:border-white/10 bg-stone-50/90 dark:bg-black/35 px-2.5 py-2 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-stone-700 dark:text-stone-200">
                      HTF Trend Filter
                    </span>
                    <span
                      className={`font-mono font-bold ${
                        shieldOverlay.htfStatus === 'ALIGNED'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : shieldOverlay.htfStatus === 'COUNTER_TREND'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {shieldOverlay.htfStatus === 'COUNTER_TREND' ? 'TRAP!' : shieldOverlay.htfStatus}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 font-mono text-[9.5px]">
                    {shieldOverlay.htfAnchors.map((a) => (
                      <span
                        key={a.interval}
                        className={`px-1.5 py-0.5 rounded border font-bold ${
                          a.action === 'BUY'
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : a.action === 'SELL'
                              ? 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                              : 'border-stone-300 dark:border-white/15 text-stone-500 dark:text-stone-400'
                        }`}
                      >
                        {a.interval.toUpperCase()} {a.action ?? '—'}
                      </span>
                    ))}
                  </div>
                </div>

                {/* 3. One-Tap Actionable Anti-Chase Orders */}
                <div className="rounded border border-stone-200 dark:border-white/10 bg-stone-50/90 dark:bg-black/35 px-2.5 py-2 space-y-1">
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-semibold text-stone-700 dark:text-stone-200 font-sans">
                      One-Tap {dir} Entry
                    </span>
                    <span
                      className={`font-bold ${
                        shieldOverlay.isChasing
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {shieldOverlay.isChasing ? `CHASING ${shieldOverlay.stretchAtr}×` : 'FAIR ZONE'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1 font-mono text-[9.5px]">
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => placeQuickPending('limit')}
                      className="px-1.5 py-1 rounded border border-amber-500/50 bg-amber-500/15 hover:bg-amber-500 hover:text-stone-950 text-amber-800 dark:text-amber-200 font-bold disabled:opacity-40 cursor-pointer truncate"
                      title={`Place ${dir} LIMIT @ ${formatPrice(shieldOverlay.pullbackLimitPrice, signalPair)} with ${lotSize.toFixed(2)} lots & active SL/TP`}
                    >
                      Limit {formatPrice(shieldOverlay.pullbackLimitPrice, signalPair)}
                    </button>
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => placeQuickPending('stop')}
                      className="px-1.5 py-1 rounded border border-teal-500/50 bg-teal-500/15 hover:bg-teal-600 hover:text-white text-teal-800 dark:text-teal-200 font-bold disabled:opacity-40 cursor-pointer truncate"
                      title={`Place ${dir} STOP @ ${formatPrice(shieldOverlay.confirmStopPrice, signalPair)} with ${lotSize.toFixed(2)} lots & active SL/TP`}
                    >
                      Stop {formatPrice(shieldOverlay.confirmStopPrice, signalPair)}
                    </button>
                    <button
                      type="button"
                      onClick={movePairSlToBe}
                      className="px-1.5 py-1 rounded border border-emerald-500/50 bg-emerald-500/15 hover:bg-emerald-600 hover:text-white text-emerald-800 dark:text-emerald-200 font-bold cursor-pointer truncate"
                      title={
                        openOnPairCount > 0
                          ? `Move SL to Break-Even (+spread) on ${openOnPairCount} open ${signalPair} position(s)`
                          : `Break-Even trigger: ${formatPrice(shieldOverlay.breakEvenPrice, signalPair)} · Time-stop ${shieldOverlay.timeStopLabel}`
                      }
                    >
                      {openOnPairCount > 0 ? 'SL → BE' : `BE ${formatPrice(shieldOverlay.breakEvenPrice, signalPair)}`}
                    </button>
                  </div>
                </div>

                {/* 4. Session & Revenge-Trade Cooldown */}
                <div className="rounded border border-stone-200 dark:border-white/10 bg-stone-50/90 dark:bg-black/35 px-2.5 py-2 space-y-1">
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-semibold text-stone-700 dark:text-stone-200 font-sans">
                      Session &amp; Cooldown
                    </span>
                    <span
                      className={`font-bold ${
                        shieldOverlay.sessionQuality === 'BEST'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : shieldOverlay.sessionQuality === 'GOOD'
                            ? 'text-teal-600 dark:text-teal-400'
                            : shieldOverlay.sessionQuality === 'TRAP'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {shieldOverlay.sessionQuality} · T-stop {shieldOverlay.timeStopLabel}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[9.5px] font-mono">
                    <span className="text-stone-600 dark:text-stone-300 truncate">
                      {shieldOverlay.sessionLabel.replace(' Active Session', '')}
                    </span>
                    {locked ? (
                      <button
                        type="button"
                        onClick={() => shieldOverlay.onClearCooldown?.()}
                        className="px-1.5 py-0.5 rounded bg-rose-600 text-white font-bold whitespace-nowrap cursor-pointer"
                      >
                        LOCK {cdText} · Reset
                      </button>
                    ) : (
                      <div className="flex items-center gap-0.5 shrink-0">
                        {[15, 30, 60].map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => shieldOverlay.onStartCooldown?.(m)}
                            className="px-1.5 py-0.5 rounded border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 font-semibold cursor-pointer"
                            title={`Lock quick entries for ${m} minutes after a loss`}
                          >
                            {m}m
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* MT5 Bottom Toolbox Dock */}
      {!fullScreen && (
        <div className="border-t border-stone-200 dark:border-white/10 bg-stone-50/70 dark:bg-[#0f1412]">
          {/* Account Summary Strip */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2 border-b border-stone-200 dark:border-white/10 text-[11px] font-mono tabular-nums">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>
                <span className="text-stone-500 dark:text-stone-400">Practice Balance </span>
                <strong className="text-stone-900 dark:text-stone-100">{fmtUsd(account.balanceUsd)}</strong>
              </span>
              <span>
                <span className="text-stone-500 dark:text-stone-400">Equity </span>
                <strong className="text-stone-900 dark:text-stone-100">{fmtUsd(accountStats.equityUsd)}</strong>
              </span>
              <span className="hidden sm:inline">
                <span className="text-stone-500 dark:text-stone-400">Margin </span>
                <strong className="text-stone-800 dark:text-stone-200">{fmtUsd(accountStats.usedMarginUsd)}</strong>
              </span>
              <span className="hidden md:inline">
                <span className="text-stone-500 dark:text-stone-400">Free </span>
                <strong className="text-stone-800 dark:text-stone-200">{fmtUsd(accountStats.freeMarginUsd)}</strong>
              </span>
              {accountStats.marginLevelPct !== null && (
                <span className="hidden lg:inline">
                  <span className="text-stone-500 dark:text-stone-400">Level </span>
                  <strong className={accountStats.marginLevelPct < 150 ? 'text-rose-600 dark:text-rose-400' : 'text-stone-800 dark:text-stone-200'}>
                    {accountStats.marginLevelPct.toFixed(0)}%
                  </strong>
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-stone-500 dark:text-stone-400">Floating</span>
              <strong
                className={
                  accountStats.floatingUsd > 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : accountStats.floatingUsd < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-stone-700 dark:text-stone-300'
                }
              >
                {fmtUsd(accountStats.floatingUsd, true)}
              </strong>
            </div>
          </div>

          {/* Toolbox Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-stone-200 dark:border-white/10">
            <div className="flex items-center gap-1">
              {[
                { id: 'trade' as const, label: `Trade (${account.positions.length})` },
                { id: 'pending' as const, label: `Pending (${account.pendingOrders.length})` },
                { id: 'history' as const, label: `History (${account.history.length})` },
                { id: 'order' as const, label: 'New Order' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setToolboxTab(t.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    toolboxTab === t.id
                      ? 'bg-stone-900 text-white dark:bg-amber-400 dark:text-stone-950 font-semibold'
                      : 'text-stone-600 dark:text-stone-400 hover:bg-stone-200/70 dark:hover:bg-white/5'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {toolboxTab === 'trade' && account.positions.length > 0 && (
              <button
                type="button"
                onClick={closeAllPositions}
                className="px-2.5 py-1 text-[11px] font-semibold rounded border border-rose-500/40 text-rose-700 dark:text-rose-300 hover:bg-rose-600 hover:text-white transition-colors"
              >
                Close All
              </button>
            )}
          </div>

          {/* Tab Contents */}
          <div className="p-3 bg-white dark:bg-[#0b0e0d]">
            {toolboxTab === 'trade' && (
              account.positions.length === 0 ? (
                <div className="py-5 text-center space-y-2">
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    No open practice trades yet. Click <strong className="text-rose-600 dark:text-rose-400">SELL</strong> or <strong className="text-emerald-600 dark:text-emerald-400">BUY</strong> on the chart above to practice instantly on live prices.
                  </p>
                  <button
                    type="button"
                    onClick={() => setToolboxTab('order')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/5"
                  >
                    <Target className="w-3.5 h-3.5" />
                    <span>Open Full Order Ticket</span>
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px] font-mono tabular-nums min-w-[680px]">
                    <thead>
                      <tr className="text-left text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                        <th className="py-1.5 pr-3">Symbol / Ticket</th>
                        <th className="py-1.5 pr-3">Type</th>
                        <th className="py-1.5 pr-3 text-right">Lots</th>
                        <th className="py-1.5 pr-3 text-right">Entry</th>
                        <th className="py-1.5 pr-3 text-right">S/L</th>
                        <th className="py-1.5 pr-3 text-right">T/P</th>
                        <th className="py-1.5 pr-3 text-right">Current</th>
                        <th className="py-1.5 pr-3 text-right">Pips</th>
                        <th className="py-1.5 pr-3 text-right">Profit</th>
                        <th className="py-1.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 dark:divide-white/5">
                      {account.positions.map((pos) => {
                        const q = quotesByPair[pos.pair] ?? getPairQuotes(pos.pair, 0);
                        const { exitPrice, pips, profitUsd } = calcPositionPnlUsd(pos, q);
                        const isEditing = editingTicket === pos.ticket;
                        return (
                          <tr key={pos.ticket} className="hover:bg-stone-50 dark:hover:bg-white/5">
                            <td className="py-2 pr-3">
                              <button
                                type="button"
                                onClick={() => onSelectSignalPair(pos.pair)}
                                className="font-semibold text-stone-900 dark:text-stone-100 hover:text-amber-600 dark:hover:text-amber-300 inline-flex items-center gap-0.5"
                              >
                                {pos.pair}
                                <ChevronRight className="w-3 h-3 opacity-50" />
                              </button>
                              <div className="text-[10px] text-stone-500 dark:text-stone-400">#{pos.ticket}</div>
                            </td>
                            <td className={`py-2 pr-3 font-bold ${pos.side === 'BUY' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                              {pos.side}
                            </td>
                            <td className="py-2 pr-3 text-right text-stone-800 dark:text-stone-200">{pos.lots.toFixed(2)}</td>
                            <td className="py-2 pr-3 text-right text-stone-800 dark:text-stone-200">{formatPrice(pos.openPrice, pos.pair)}</td>
                            <td className="py-2 pr-3 text-right text-rose-600 dark:text-rose-400">
                              {isEditing ? (
                                <input
                                  type="text"
                                  value={editSl}
                                  onChange={(e) => setEditSl(e.target.value)}
                                  placeholder="none"
                                  className="w-20 text-right px-1 py-0.5 rounded border border-rose-500/40 bg-transparent text-[11px] focus:outline-none"
                                />
                              ) : pos.sl !== null ? formatPrice(pos.sl, pos.pair) : '—'}
                            </td>
                            <td className="py-2 pr-3 text-right text-emerald-600 dark:text-emerald-400">
                              {isEditing ? (
                                <input
                                  type="text"
                                  value={editTp}
                                  onChange={(e) => setEditTp(e.target.value)}
                                  placeholder="none"
                                  className="w-20 text-right px-1 py-0.5 rounded border border-emerald-500/40 bg-transparent text-[11px] focus:outline-none"
                                />
                              ) : pos.tp !== null ? formatPrice(pos.tp, pos.pair) : '—'}
                            </td>
                            <td className="py-2 pr-3 text-right text-stone-700 dark:text-stone-300">{formatPrice(exitPrice, pos.pair)}</td>
                            <td className={`py-2 pr-3 text-right ${pips >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                              {pips > 0 ? '+' : ''}{pips.toFixed(1)}
                            </td>
                            <td className={`py-2 pr-3 text-right font-bold ${profitUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                              {fmtUsd(profitUsd, true)}
                            </td>
                            <td className="py-2 text-right whitespace-nowrap">
                              {isEditing ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => saveSlTpEdit(pos.ticket)}
                                    className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingTicket(null)}
                                    className="px-1.5 py-0.5 rounded border border-stone-300 dark:border-white/15 text-stone-500"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingTicket(pos.ticket);
                                      setEditSl(pos.sl !== null ? formatPrice(pos.sl, pos.pair) : '');
                                      setEditTp(pos.tp !== null ? formatPrice(pos.tp, pos.pair) : '');
                                    }}
                                    className="p-1 rounded border border-stone-200 dark:border-white/15 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/10"
                                    title="Modify SL/TP"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => closePosition(pos.ticket)}
                                    className="px-2 py-0.5 rounded bg-rose-600/15 hover:bg-rose-600 text-rose-700 dark:text-rose-300 hover:text-white border border-rose-500/30 font-semibold transition-colors"
                                  >
                                    Close
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            )}

            {toolboxTab === 'pending' && (
              account.pendingOrders.length === 0 ? (
                <div className="py-5 text-center space-y-2">
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    No pending limit or stop orders waiting. Place one from the New Order tab.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setOrderMode('pending');
                      setToolboxTab('order');
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded border border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/15"
                  >
                    <span>Place Pending Order</span>
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px] font-mono tabular-nums min-w-[580px]">
                    <thead>
                      <tr className="text-left text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                        <th className="py-1.5 pr-3">Symbol / Ticket</th>
                        <th className="py-1.5 pr-3">Order Type</th>
                        <th className="py-1.5 pr-3 text-right">Lots</th>
                        <th className="py-1.5 pr-3 text-right">Trigger</th>
                        <th className="py-1.5 pr-3 text-right">S/L</th>
                        <th className="py-1.5 pr-3 text-right">T/P</th>
                        <th className="py-1.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 dark:divide-white/5">
                      {account.pendingOrders.map((ord) => (
                        <tr key={ord.ticket} className="hover:bg-stone-50 dark:hover:bg-white/5">
                          <td className="py-2 pr-3 font-semibold text-stone-900 dark:text-stone-100">
                            {ord.pair} <span className="text-stone-500 font-normal">#{ord.ticket}</span>
                          </td>
                          <td className="py-2 pr-3 text-amber-700 dark:text-amber-300 font-semibold">
                            {pendingLabel(ord.type)}
                          </td>
                          <td className="py-2 pr-3 text-right text-stone-800 dark:text-stone-200">{ord.lots.toFixed(2)}</td>
                          <td className="py-2 pr-3 text-right text-stone-900 dark:text-stone-100">{formatPrice(ord.triggerPrice, ord.pair)}</td>
                          <td className="py-2 pr-3 text-right text-rose-600 dark:text-rose-400">{ord.sl !== null ? formatPrice(ord.sl, ord.pair) : '—'}</td>
                          <td className="py-2 pr-3 text-right text-emerald-600 dark:text-emerald-400">{ord.tp !== null ? formatPrice(ord.tp, ord.pair) : '—'}</td>
                          <td className="py-2 text-right">
                            <button
                              type="button"
                              onClick={() => cancelPendingOrder(ord.ticket)}
                              className="px-2 py-0.5 rounded border border-stone-300 dark:border-white/15 text-stone-600 dark:text-stone-300 hover:bg-rose-600 hover:text-white hover:border-rose-600 transition-colors"
                            >
                              Cancel
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            )}

            {toolboxTab === 'history' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] font-mono tabular-nums text-stone-600 dark:text-stone-400 border-b border-stone-200 dark:border-white/10 pb-2">
                  <span>
                    Trades <strong className="text-stone-900 dark:text-stone-100">{historyStats.total}</strong>
                  </span>
                  <span>
                    Win Rate <strong className="text-stone-900 dark:text-stone-100">{historyStats.winRate.toFixed(1)}%</strong> ({historyStats.wins}W/{historyStats.losses}L)
                  </span>
                  <span>
                    Net P&amp;L{' '}
                    <strong className={historyStats.net >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                      {fmtUsd(historyStats.net, true)}
                    </strong>
                  </span>
                  <span>
                    Profit Factor{' '}
                    <strong className="text-stone-900 dark:text-stone-100">
                      {Number.isFinite(historyStats.profitFactor) ? historyStats.profitFactor.toFixed(2) : '∞'}
                    </strong>
                  </span>
                </div>
                {account.history.length === 0 ? (
                  <p className="py-4 text-center text-xs text-stone-500 dark:text-stone-400">
                    Closed practice trades will appear here automatically with win rate and profit factor.
                  </p>
                ) : (
                  <div className="overflow-x-auto max-h-64 overflow-y-auto">
                    <table className="w-full text-[11px] font-mono tabular-nums min-w-[660px]">
                      <thead>
                        <tr className="text-left text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                          <th className="py-1.5 pr-3">Closed (EAT)</th>
                          <th className="py-1.5 pr-3">Symbol</th>
                          <th className="py-1.5 pr-3">Type</th>
                          <th className="py-1.5 pr-3 text-right">Lots</th>
                          <th className="py-1.5 pr-3 text-right">Entry</th>
                          <th className="py-1.5 pr-3 text-right">Close</th>
                          <th className="py-1.5 pr-3 text-right">Pips</th>
                          <th className="py-1.5 pr-3 text-right">Profit</th>
                          <th className="py-1.5 text-right">Reason</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 dark:divide-white/5">
                        {account.history.map((h) => (
                          <tr key={`${h.ticket}-${h.closeTime}`}>
                            <td className="py-1.5 pr-3 text-stone-500 dark:text-stone-400">{fmtShortTime(h.closeTime)}</td>
                            <td className="py-1.5 pr-3 font-semibold text-stone-900 dark:text-stone-100">{h.pair}</td>
                            <td className={`py-1.5 pr-3 font-bold ${h.side === 'BUY' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                              {h.side}
                            </td>
                            <td className="py-1.5 pr-3 text-right text-stone-700 dark:text-stone-300">{h.lots.toFixed(2)}</td>
                            <td className="py-1.5 pr-3 text-right text-stone-700 dark:text-stone-300">{formatPrice(h.openPrice, h.pair)}</td>
                            <td className="py-1.5 pr-3 text-right text-stone-700 dark:text-stone-300">{formatPrice(h.closePrice, h.pair)}</td>
                            <td className={`py-1.5 pr-3 text-right ${h.pips >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                              {h.pips > 0 ? '+' : ''}{h.pips.toFixed(1)}
                            </td>
                            <td className={`py-1.5 pr-3 text-right font-bold ${h.profitUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                              {fmtUsd(h.profitUsd, true)}
                            </td>
                            <td className="py-1.5 text-right text-stone-500 dark:text-stone-400">
                              {h.reason === 'TP' ? 'TP Hit' : h.reason === 'SL' ? 'SL Hit' : 'Manual'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {toolboxTab === 'order' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-7 space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <label className="space-y-1 text-[11px]">
                      <span className="text-stone-500 dark:text-stone-400">Symbol</span>
                      <select
                        value={signalPair}
                        onChange={(e) => onSelectSignalPair(e.target.value)}
                        className="w-full rounded border border-stone-300 dark:border-white/15 bg-white dark:bg-[#111715] px-2 py-1.5 font-mono text-xs text-stone-900 dark:text-stone-100"
                      >
                        {MARKET_CATEGORIES.map((cat) => (
                          <optgroup key={cat.id} label={cat.title}>
                            {getInstrumentsByCategory(cat.id).map((m) => (
                              <option key={m.symbol} value={m.symbol}>
                                {m.symbol} — {m.label}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </label>

                    <label className="space-y-1 text-[11px]">
                      <span className="text-stone-500 dark:text-stone-400">Execution</span>
                      <select
                        value={orderMode}
                        onChange={(e) => setOrderMode(e.target.value as 'market' | 'pending')}
                        className="w-full rounded border border-stone-300 dark:border-white/15 bg-white dark:bg-[#111715] px-2 py-1.5 text-xs text-stone-900 dark:text-stone-100"
                      >
                        <option value="market">Market Execution</option>
                        <option value="pending">Pending Order</option>
                      </select>
                    </label>

                    {orderMode === 'pending' && (
                      <label className="space-y-1 text-[11px] col-span-2 sm:col-span-1">
                        <span className="text-stone-500 dark:text-stone-400">Order Type</span>
                        <select
                          value={pendingType}
                          onChange={(e) => setPendingType(e.target.value as Mt5PendingType)}
                          className="w-full rounded border border-stone-300 dark:border-white/15 bg-white dark:bg-[#111715] px-2 py-1.5 text-xs text-stone-900 dark:text-stone-100"
                        >
                          <option value="BUY_LIMIT">Buy Limit</option>
                          <option value="SELL_LIMIT">Sell Limit</option>
                          <option value="BUY_STOP">Buy Stop</option>
                          <option value="SELL_STOP">Sell Stop</option>
                        </select>
                      </label>
                    )}
                  </div>

                  {/* Volume & Quick Chips */}
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="text-stone-500 dark:text-stone-400">Volume (Standard Lots)</span>
                      <div className="flex flex-wrap gap-1">
                        {LOT_PRESETS.map((l) => (
                          <button
                            key={l}
                            type="button"
                            onClick={() => setLotSize(l)}
                            className={`px-2 py-0.5 font-mono rounded border transition-colors ${
                              lotSize === l
                                ? 'border-amber-500 bg-amber-500/20 text-stone-900 dark:text-amber-200 font-semibold'
                                : 'border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-white/5'
                            }`}
                          >
                            {l}
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      max="20"
                      value={lotSize}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        if (Number.isFinite(n)) setLotSize(Math.max(0.01, Math.min(20, n)));
                      }}
                      className="w-full rounded border border-stone-300 dark:border-white/15 bg-white dark:bg-[#111715] px-2.5 py-1.5 font-mono text-xs text-stone-900 dark:text-stone-100"
                    />
                  </div>

                  {orderMode === 'pending' && (
                    <label className="block space-y-1 text-[11px]">
                      <span className="text-stone-500 dark:text-stone-400">Trigger Price ({signalPair})</span>
                      <input
                        type="text"
                        value={triggerInput}
                        onChange={(e) => setTriggerInput(e.target.value)}
                        className="w-full rounded border border-amber-500/40 bg-white dark:bg-[#111715] px-2.5 py-1.5 font-mono text-xs text-stone-900 dark:text-stone-100"
                      />
                    </label>
                  )}

                  {/* SL / TP Inputs */}
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-2">
                        <span className="text-stone-500 dark:text-stone-400">Stop Loss / Take Profit</span>
                        {modelSignal && (
                          <button
                            type="button"
                            onClick={() => {
                              if (slMode === 'pips') {
                                setTicketSl(modelSignal.slPips.toFixed(1));
                                setTicketTp(modelSignal.tpPips.toFixed(1));
                              } else {
                                setTicketSl(formatPrice(modelSignal.stopLoss, signalPair));
                                setTicketTp(formatPrice(modelSignal.takeProfit, signalPair));
                              }
                              showNotice(
                                `Applied Model SL ${modelSignal.slPips.toFixed(1)}p / TP ${modelSignal.tpPips.toFixed(1)}p (manual lot kept at ${lotSize.toFixed(2)})`,
                              );
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold hover:bg-emerald-500/20"
                          >
                            <Target className="w-2.5 h-2.5" />
                            <span>Use Model SL/TP</span>
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-1 rounded border border-stone-200 dark:border-white/10 p-0.5">
                        {(['pips', 'price'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => {
                              setSlMode(m);
                              if (modelSignal) {
                                setTicketSl(m === 'pips' ? modelSignal.slPips.toFixed(1) : formatPrice(modelSignal.stopLoss, signalPair));
                                setTicketTp(m === 'pips' ? modelSignal.tpPips.toFixed(1) : formatPrice(modelSignal.takeProfit, signalPair));
                              } else {
                                setTicketSl(m === 'pips' ? '20' : '');
                                setTicketTp(m === 'pips' ? '40' : '');
                              }
                            }}
                            className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                              slMode === m
                                ? 'bg-stone-900 text-white dark:bg-amber-400 dark:text-stone-950'
                                : 'text-stone-500 dark:text-stone-400'
                            }`}
                          >
                            {m === 'pips' ? 'By Pips' : 'By Price'}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={ticketSl}
                        onChange={(e) => setTicketSl(e.target.value)}
                        placeholder={slMode === 'pips' ? 'SL pips (optional)' : 'SL price (optional)'}
                        className="rounded border border-rose-500/35 bg-white dark:bg-[#111715] px-2.5 py-1.5 font-mono text-xs text-stone-900 dark:text-stone-100"
                      />
                      <input
                        type="text"
                        value={ticketTp}
                        onChange={(e) => setTicketTp(e.target.value)}
                        placeholder={slMode === 'pips' ? 'TP pips (optional)' : 'TP price (optional)'}
                        className="rounded border border-emerald-500/35 bg-white dark:bg-[#111715] px-2.5 py-1.5 font-mono text-xs text-stone-900 dark:text-stone-100"
                      />
                    </div>
                  </div>
                </div>

                {/* Right Preview & Action Buttons */}
                <div className="lg:col-span-5 flex flex-col justify-between gap-3 rounded-md border border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-[#111715] p-3">
                  <div className="space-y-1.5 text-[11px] font-mono tabular-nums">
                    <div className="flex justify-between">
                      <span className="text-stone-500 dark:text-stone-400">Live Bid / Ask</span>
                      <span>
                        <span className="text-teal-700 dark:text-teal-300">{formatPrice(activeQuotes.bid, signalPair)}</span>
                        {' / '}
                        <span className="text-rose-600 dark:text-rose-400">{formatPrice(activeQuotes.ask, signalPair)}</span>
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-stone-500 dark:text-stone-400">Required Margin (1:{account.leverage})</span>
                      <span className="text-stone-900 dark:text-stone-100">{fmtUsd(ticketPreview.marginUsd)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-stone-500 dark:text-stone-400">Pip Value / Spread Cost</span>
                      <span className="text-stone-800 dark:text-stone-200">
                        {fmtUsd(ticketPreview.pipVal)}/p · {fmtUsd(ticketPreview.spreadCostUsd)}
                      </span>
                    </div>
                    {slMode === 'pips' && (ticketPreview.riskUsd > 0 || ticketPreview.rewardUsd > 0) && (
                      <div className="flex justify-between pt-1 border-t border-stone-200 dark:border-white/10">
                        <span className="text-stone-500 dark:text-stone-400">Est. Risk / Reward</span>
                        <span>
                          <span className="text-rose-600 dark:text-rose-400">-{fmtUsd(ticketPreview.riskUsd)}</span>
                          {' / '}
                          <span className="text-emerald-600 dark:text-emerald-400">+{fmtUsd(ticketPreview.rewardUsd)}</span>
                          {ticketPreview.rr !== null ? ` (${ticketPreview.rr.toFixed(1)}R)` : ''}
                        </span>
                      </div>
                    )}
                  </div>

                  {orderMode === 'market' ? (
                    <div className="space-y-1.5">
                      {!hasLiveQuote && (
                        <div className="rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[10px] font-mono text-amber-800 dark:text-amber-200">
                          Waiting for live {signalPair} quote — orders paused to prevent stale fills.
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={!hasLiveQuote}
                          onClick={() => submitTicketOrder('SELL')}
                          className="py-2.5 px-3 rounded font-mono font-bold text-xs bg-rose-600 hover:bg-rose-500 active:bg-rose-700 disabled:opacity-45 disabled:cursor-not-allowed text-white transition-colors"
                        >
                          SELL by Market
                          <div className="text-[10px] font-normal opacity-90">{formatPrice(activeQuotes.bid, signalPair)}</div>
                        </button>
                        <button
                          type="button"
                          disabled={!hasLiveQuote}
                          onClick={() => submitTicketOrder('BUY')}
                          className="py-2.5 px-3 rounded font-mono font-bold text-xs bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed text-white transition-colors"
                        >
                          BUY by Market
                          <div className="text-[10px] font-normal opacity-90">{formatPrice(activeQuotes.ask, signalPair)}</div>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={!hasLiveQuote}
                      onClick={() => submitTicketOrder(pendingSide(pendingType))}
                      className="w-full py-2.5 px-3 rounded font-mono font-bold text-xs bg-amber-500 hover:bg-amber-400 disabled:opacity-45 disabled:cursor-not-allowed text-stone-950 transition-colors"
                    >
                      Place {pendingLabel(pendingType)} @ {triggerInput || formatPrice(activeQuotes.mid, signalPair)}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
