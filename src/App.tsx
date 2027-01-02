import { lazy, Suspense, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { Menu, LogIn, LogOut, Lock, Database, CheckCircle2, Settings, Share2 } from 'lucide-react';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
  signInWithGoogle,
  signOutUser,
  testFirestoreConnection,
} from './lib/firebase';
import {
  INITIAL_JOURNAL_ENTRIES,
  INITIAL_NEWS_ALERTS,
  INITIAL_PAPER_TRADES,
  INITIAL_PRESETS,
  INITIAL_STRATEGIES,
} from './lib/seedData';
import {
  ALL_PAIRS,
  CURRENCY_LIST,
  FOREX_SESSIONS,
  PAIR_SPECS,
  USD_EXCHANGE_RATES,
  generatePaperTradeStep,
  isSessionOpen,
} from './lib/forexMath';
import {
  computeCombinedSignalAlert,
  computeHorizonTradeAllocations,
} from './lib/signalEngine';
import {
  type LiveMarketPayload,
  type LiveNewsPayload,
  buildCompleteLiveDataset,
  fetchLiveMarketData,
  fetchLiveNewsCalendar,
} from './lib/liveMarket';
import { QUANT_PAIRS } from './lib/quantEngine';
import type {
  AccountCurrency,
  AppTheme,
  AppView,
  BotStrategy,
  EconomicEvent,
  ForexPair,
  FundingLogEntry,
  FundingMethod,
  JournalEntry,
  NewsAlertPref,
  OwnerContactProfile,
  PaperTrade,
  PositionPreset,
} from './types/trading';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Sidebar } from './components/Sidebar';
import { OverviewView, type CustomPaperOrder } from './components/OverviewView';
import type { ClosedGuardedTradeResult } from './components/TradeExecutionDesk';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { MobileBottomNav } from './components/MobileBottomNav';
import { WelcomeGate } from './components/WelcomeGate';
import { AppFooter } from './components/AppFooter';
import { TradeHelperChat, DuncanHeaderButton } from './components/TradeHelperChat';
import { useAppAutoUpdate } from './hooks/useAppAutoUpdate';
import {
  LS_SCENE_KEY,
  loadSavedGeo,
  loadSavedScene,
  resolveActiveScene,
  saveGeo,
  type GeoCoords,
  type ThemeSceneId,
} from './lib/themeScenes';
import { MT5_PRACTICE_STORAGE_KEY } from './lib/mt5Practice';
import {
  LS_ACTIVE_PAIR_KEY,
  getTradingStyleSpec,
  loadSavedTradingStyle,
  saveTradingStyle,
  type TradingStyleId,
} from './lib/tradingStyles';
import {
  getInstrumentSpec,
  getInstrumentsByCategory,
  loadSavedInstrument,
  loadSavedMarketCategory,
  saveMarketCategory,
  saveSelectedInstrument,
  type MarketCategoryId,
  type MarketInstrument,
} from './lib/marketCatalog';

const ShareAppModal = lazy(() =>
  import('./components/ShareAppModal').then((m) => ({ default: m.ShareAppModal })),
);

const LiveChartsView = lazy(() => import('./components/LiveChartsView').then((m) => ({ default: m.LiveChartsView })));
const AlgoBotView = lazy(() => import('./components/AlgoBotView').then((m) => ({ default: m.AlgoBotView })));
const QuantLabView = lazy(() => import('./components/QuantLabView').then((m) => ({ default: m.QuantLabView })));
const CalculatorView = lazy(() => import('./components/CalculatorView').then((m) => ({ default: m.CalculatorView })));
const JournalView = lazy(() => import('./components/JournalView').then((m) => ({ default: m.JournalView })));
const SessionsNewsView = lazy(() => import('./components/SessionsNewsView').then((m) => ({ default: m.SessionsNewsView })));
const SettingsView = lazy(() => import('./components/SettingsView').then((m) => ({ default: m.SettingsView })));
const DjangoBlueprintView = lazy(() => import('./components/DjangoBlueprintView').then((m) => ({ default: m.DjangoBlueprintView })));
const LibraryView = lazy(() => import('./components/LibraryView').then((m) => ({ default: m.LibraryView })));
const BrokerDeskView = lazy(() => import('./components/BrokerDeskView').then((m) => ({ default: m.BrokerDeskView })));
import { TabLockGate, TabLockManagerBar, type LockableTabId } from './components/TabLockGate';

const LS_KEYS = {
  theme: 'pipledger_theme',
  currency: 'pipledger_currency',
  strategies: 'pipledger_strategies_v1',
  paperTrades: 'pipledger_paper_trades_v1',
  presets: 'pipledger_presets_v1',
  journal: 'pipledger_journal_v1',
  alerts: 'pipledger_alerts_v1',
  fundingLog: 'duncans_ledger_funding_v1',
  plannedBalance: 'duncans_ledger_planned_balance_v1',
  alertPhone: 'duncans_ledger_alert_phone_v1',
  smsTriggers: 'duncans_ledger_sms_triggers_v1',
  ownerProfile: 'duncans_ledger_owner_profile_v1',
  refreshSeconds: 'duncans_ledger_refresh_sec_v1',
  ambientMotion: 'aitken_trade_ambient_motion_v1',
};

const THEME_META_COLOR: Record<AppTheme, string> = {
  emerald: '#071410',
  obsidian: '#0A0A0D',
  aurum: '#0E0B07',
  plum: '#130B14',
  sunset: '#160D0B',
  espresso: '#100C0A',
  paper: '#F7F5F0',
  alpine: '#F1F4F2',
};

const DEFAULT_OWNER_PROFILE: OwnerContactProfile = {
  fullName: 'Duncan Kivindyo',
  roleTitle: 'Forex Trader & Quant Researcher',
  phone: '+254795076078',
  email: 'DuncanKivindyo@gmail.com',
  location: 'Nairobi, Kenya',
  tradingHours: 'Mon–Fri · London & NY (EAT)',
  tagline: 'Private forex research, 6-model signal consensus, risk planning, and disciplined manual broker execution.',
  whatsappNote: 'Hello Duncan, reaching out from Aitken Trade.',
};

function loadLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now()}-${rand}`;
}

const VIEW_LABELS: Record<AppView, string> = {
  overview: 'Overview',
  charts: 'Live Charts',
  bot: 'Algo Bot',
  quant: 'Quant Lab',
  calculator: 'Position Calc',
  journal: 'Journal',
  sessions: 'Sessions & News',
  library: 'Field Library',
  broker: 'Broker Desk',
  django: 'Django Code',
  settings: 'Settings',
};

function DuncansLedgerApp() {
  const { updateStatus, justUpdated, checkForUpdates } = useAppAutoUpdate();
  // Session & Tab-Lock tokens stay strictly in React memory (never localStorage/sessionStorage)
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [tabUnlockToken, setTabUnlockToken] = useState<string | null>(null);
  const [lockedTabs, setLockedTabs] = useState<LockableTabId[]>(['broker', 'settings']);
  const [tabLockNeedsSetup, setTabLockNeedsSetup] = useState<boolean>(false);
  const [tabLockEnvConfigured, setTabLockEnvConfigured] = useState<boolean>(false);
  const [shareOpen, setShareOpen] = useState(false);

  const refreshTabLockStatus = useCallback(async () => {
    try {
      const resp = await fetch('/api/tab-locks/status', { cache: 'no-store' });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        needsSetup?: boolean;
        envConfigured?: boolean;
        lockedTabs?: LockableTabId[];
      };
      setTabLockNeedsSetup(Boolean(data.needsSetup));
      setTabLockEnvConfigured(Boolean(data.envConfigured));
      if (Array.isArray(data.lockedTabs)) {
        setLockedTabs(data.lockedTabs);
      }
    } catch {
      // ignore network failure
    }
  }, []);

  useEffect(() => {
    void refreshTabLockStatus();
  }, [refreshTabLockStatus]);

  const [theme, setTheme] = useState<AppTheme>(() => {
    const saved = localStorage.getItem(LS_KEYS.theme);
    if (
      saved === 'obsidian' ||
      saved === 'emerald' ||
      saved === 'aurum' ||
      saved === 'plum' ||
      saved === 'sunset' ||
      saved === 'espresso' ||
      saved === 'paper' ||
      saved === 'alpine'
    ) {
      return saved;
    }
    return saved === 'light' ? 'paper' : 'emerald';
  });
  const [ambientMotion, setAmbientMotion] = useState<boolean>(() =>
    loadLocal<boolean>(LS_KEYS.ambientMotion, false),
  );
  const [scenePref, setScenePref] = useState<ThemeSceneId>(() => loadSavedScene());
  const [geoCoords, setGeoCoords] = useState<GeoCoords | null>(() => loadSavedGeo());
  const [sceneNowMs, setSceneNowMs] = useState<number>(() => Date.now());
  const [activeView, setActiveView] = useState<AppView>('overview');
  const [chartFullScreen, setChartFullScreen] = useState(false);
  const [duncanOpen, setDuncanOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [tradingStyle, setTradingStyle] = useState<TradingStyleId>(() => loadSavedTradingStyle());
  const [signalPair, setSignalPair] = useState<ForexPair>(() => {
    try {
      const mt5Raw = localStorage.getItem(MT5_PRACTICE_STORAGE_KEY);
      if (mt5Raw) {
        const parsed = JSON.parse(mt5Raw) as { positions?: Array<{ pair?: string }> };
        const openPair = parsed.positions?.[0]?.pair;
        if (openPair && (ALL_PAIRS as readonly string[]).includes(openPair)) {
          return openPair as ForexPair;
        }
      }
      const saved = localStorage.getItem(LS_ACTIVE_PAIR_KEY);
      if (saved && (ALL_PAIRS as readonly string[]).includes(saved)) {
        return saved as ForexPair;
      }
    } catch {
      // ignore storage errors
    }
    return 'EUR/USD';
  });
  const [marketCategory, setMarketCategory] = useState<MarketCategoryId>(() =>
    loadSavedMarketCategory(),
  );
  const [selectedInstrumentSymbol, setSelectedInstrumentSymbol] = useState<string>(() =>
    loadSavedInstrument(),
  );
  const [notifStatus, setNotifStatus] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  );

  // Auth & Firestore readiness
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState('');
  const [toast, setToast] = useState('');

  // Shared workspace preferences
  const [baseCurrency, setBaseCurrency] = useState<AccountCurrency>(() =>
    loadLocal<AccountCurrency>(LS_KEYS.currency, 'USD'),
  );
  const [defaultBalance, setDefaultBalance] = useState<number>(() => {
    const saved = loadLocal<number>(LS_KEYS.plannedBalance, 10000);
    return Number.isFinite(saved) && saved > 0 ? saved : 10000;
  });
  const [fundingLog, setFundingLog] = useState<FundingLogEntry[]>(() =>
    loadLocal<FundingLogEntry[]>(LS_KEYS.fundingLog, []),
  );
  const [alertPhone, setAlertPhone] = useState<string>(() => {
    try {
      return localStorage.getItem(LS_KEYS.alertPhone) || '';
    } catch {
      return '';
    }
  });
  const [smsTriggers, setSmsTriggers] = useState<{ aligned: boolean; newsPause: boolean; dailyCap: boolean }>(() =>
    loadLocal(LS_KEYS.smsTriggers, { aligned: true, newsPause: true, dailyCap: true }),
  );
  const [ownerProfile, setOwnerProfile] = useState<OwnerContactProfile>(() => ({
    ...DEFAULT_OWNER_PROFILE,
    ...loadLocal<Partial<OwnerContactProfile>>(LS_KEYS.ownerProfile, {}),
  }));
  const [liveRefreshSeconds, setLiveRefreshSeconds] = useState<number>(() => {
    const saved = loadLocal<number>(LS_KEYS.refreshSeconds, 120);
    return Number.isFinite(saved) && saved >= 0 ? saved : 120;
  });
  const [liveMarket, setLiveMarket] = useState<LiveMarketPayload | null>(null);
  const [liveNews, setLiveNews] = useState<LiveNewsPayload | null>(null);
  const [isRefreshingLive, setIsRefreshingLive] = useState(false);

  // Domain state (Local mode initializes with seed data; Signed-in mode syncs Firestore)
  const [strategies, setStrategies] = useState<BotStrategy[]>(() =>
    loadLocal(LS_KEYS.strategies, INITIAL_STRATEGIES),
  );
  const [selectedStrategyId, setSelectedStrategyId] = useState<string>(
    () => loadLocal<BotStrategy[]>(LS_KEYS.strategies, INITIAL_STRATEGIES)[0]?.id ?? '',
  );
  const [paperTrades, setPaperTrades] = useState<PaperTrade[]>(() =>
    loadLocal(LS_KEYS.paperTrades, INITIAL_PAPER_TRADES),
  );
  const [presets, setPresets] = useState<PositionPreset[]>(() =>
    loadLocal(LS_KEYS.presets, INITIAL_PRESETS),
  );
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>(() =>
    loadLocal(LS_KEYS.journal, INITIAL_JOURNAL_ENTRIES),
  );
  const [newsAlerts, setNewsAlerts] = useState<NewsAlertPref[]>(() =>
    loadLocal(LS_KEYS.alerts, INITIAL_NEWS_ALERTS),
  );

  const [isBotRunning, setIsBotRunning] = useState(false);
  const autoTradeCountRef = useRef(0);
  const [nowUtc, setNowUtc] = useState(() => new Date());
  const [calcJournalDraft, setCalcJournalDraft] = useState<{
    pair: ForexPair;
    lots: number;
    riskAmount: number;
    stopLossPips: number;
    takeProfitPips: number;
  } | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2600);
  }, []);

  // Theme & live ambient motion sync (also updates mobile PWA status bar color)
  useEffect(() => {
    const isDarkTheme = theme !== 'paper' && theme !== 'alpine';
    document.documentElement.classList.toggle('dark', isDarkTheme);
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(LS_KEYS.theme, theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', THEME_META_COLOR[theme]);
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute('data-ambient', ambientMotion ? 'on' : 'off');
    try {
      localStorage.setItem(LS_KEYS.ambientMotion, JSON.stringify(ambientMotion));
    } catch {
      // ignore storage errors
    }
  }, [ambientMotion]);

  // Silently refresh time-of-day scene & GPS solar coordinates in default ('auto') mode
  useEffect(() => {
    if (scenePref !== 'auto') return;

    const refreshClock = () => setSceneNowMs(Date.now());
    const timer = window.setInterval(() => {
      if (!document.hidden) refreshClock();
    }, 5 * 60_000);
    const onVisibility = () => {
      if (!document.hidden) refreshClock();
    };
    document.addEventListener('visibilitychange', onVisibility);

    // Silent background GPS read (cached for 6h, low power, zero UI prompts/indicators)
    const stale = !geoCoords || Date.now() - geoCoords.updatedAt > 6 * 3600_000;
    if (stale && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const next: GeoCoords = {
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            updatedAt: Date.now(),
          };
          saveGeo(next);
          setGeoCoords(next);
          setSceneNowMs(Date.now());
        },
        () => {
          // Silently fall back to device clock & timezone
        },
        {
          enableHighAccuracy: false,
          timeout: 8000,
          maximumAge: 6 * 3600_000,
        },
      );
    }

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [scenePref, geoCoords]);

  const activeScene = useMemo(
    () => resolveActiveScene(scenePref, theme, geoCoords, new Date(sceneNowMs)),
    [scenePref, theme, geoCoords, sceneNowMs],
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-photo', activeScene ? 'on' : 'off');
    try {
      localStorage.setItem(LS_SCENE_KEY, scenePref);
    } catch {
      // ignore storage errors
    }
  }, [activeScene, scenePref]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_ACTIVE_PAIR_KEY, signalPair);
    } catch {
      // ignore storage errors
    }
  }, [signalPair]);

  useEffect(() => {
    saveMarketCategory(marketCategory);
  }, [marketCategory]);

  useEffect(() => {
    saveSelectedInstrument(selectedInstrumentSymbol);
  }, [selectedInstrumentSymbol]);

  useEffect(() => {
    saveTradingStyle(tradingStyle);
  }, [tradingStyle]);

  const handleSelectMarketCategory = useCallback(
    (cat: MarketCategoryId) => {
      setMarketCategory(cat);
      const list = getInstrumentsByCategory(cat);
      if (list.length > 0 && !list.some((i) => i.symbol === selectedInstrumentSymbol)) {
        const first = list[0];
        setSelectedInstrumentSymbol(first.symbol);
        if (first.corePair) setSignalPair(first.corePair);
      }
    },
    [selectedInstrumentSymbol],
  );

  const handleSelectMarketInstrument = useCallback((inst: MarketInstrument) => {
    setMarketCategory(inst.category);
    setSelectedInstrumentSymbol(inst.symbol);
    if (inst.corePair) setSignalPair(inst.corePair);
  }, []);

  const handleSelectCorePair = useCallback((pair: ForexPair) => {
    setSignalPair(pair);
    setSelectedInstrumentSymbol(pair);
    setMarketCategory(pair === 'XAU/USD' ? 'commodities' : 'forex');
  }, []);

  // Persist local mode edits
  useEffect(() => {
    if (!user) {
      localStorage.setItem(LS_KEYS.strategies, JSON.stringify(strategies));
    }
  }, [strategies, user]);

  useEffect(() => {
    if (!user) {
      localStorage.setItem(LS_KEYS.paperTrades, JSON.stringify(paperTrades));
    }
  }, [paperTrades, user]);

  useEffect(() => {
    if (!user) {
      localStorage.setItem(LS_KEYS.presets, JSON.stringify(presets));
    }
  }, [presets, user]);

  useEffect(() => {
    if (!user) {
      localStorage.setItem(LS_KEYS.journal, JSON.stringify(journalEntries));
    }
  }, [journalEntries, user]);

  useEffect(() => {
    if (!user) {
      localStorage.setItem(LS_KEYS.alerts, JSON.stringify(newsAlerts));
    }
  }, [newsAlerts, user]);

  useEffect(() => {
    localStorage.setItem(LS_KEYS.currency, JSON.stringify(baseCurrency));
  }, [baseCurrency]);

  // Startup connection check & Auth subscription
  useEffect(() => {
    void testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser && nextUser.emailVerified) {
        const userRef = doc(db, 'users', nextUser.uid);
        try {
          const snap = await getDoc(userRef);
          if (!snap.exists()) {
            await setDoc(userRef, {
              uid: nextUser.uid,
              email: (nextUser.email || 'user@example.com').slice(0, 254),
              displayName: (nextUser.displayName || 'Trader').slice(0, 100),
              baseCurrency: 'USD',
              defaultBalance: 10000,
              defaultRiskPercent: 1.0,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else {
            const data = snap.data();
            if (data.baseCurrency) setBaseCurrency(data.baseCurrency as AccountCurrency);
            if (typeof data.defaultBalance === 'number') setDefaultBalance(data.defaultBalance);
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${nextUser.uid}`);
        }
      }
    });
    return unsub;
  }, []);

  // Firestore real-time listeners when authenticated
  const uid = user?.uid;
  useEffect(() => {
    if (!authReady || !uid) return;

    const unsubs: (() => void)[] = [];

    const stratPath = `users/${uid}/botStrategies`;
    unsubs.push(
      onSnapshot(
        query(collection(db, stratPath), where('ownerId', '==', uid), limit(30)),
        (snap) => {
          const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as BotStrategy);
          setStrategies(rows);
          if (rows.length > 0) {
            setSelectedStrategyId((prev) => (rows.some((r) => r.id === prev) ? prev : rows[0].id));
          }
        },
        (err) => handleFirestoreError(err, OperationType.LIST, stratPath),
      ),
    );

    const paperPath = `users/${uid}/paperTrades`;
    unsubs.push(
      onSnapshot(
        query(collection(db, paperPath), where('ownerId', '==', uid), limit(50)),
        (snap) => {
          const rows = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }) as PaperTrade)
            .sort((a, b) => b.executedAt.localeCompare(a.executedAt));
          setPaperTrades(rows);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, paperPath),
      ),
    );

    const presetPath = `users/${uid}/presets`;
    unsubs.push(
      onSnapshot(
        query(collection(db, presetPath), where('ownerId', '==', uid), limit(30)),
        (snap) => {
          setPresets(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as PositionPreset));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, presetPath),
      ),
    );

    const journalPath = `users/${uid}/journalEntries`;
    unsubs.push(
      onSnapshot(
        query(collection(db, journalPath), where('ownerId', '==', uid), limit(100)),
        (snap) => {
          const rows = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }) as JournalEntry)
            .sort((a, b) => b.tradeDate.localeCompare(a.tradeDate));
          setJournalEntries(rows);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, journalPath),
      ),
    );

    const alertsPath = `users/${uid}/newsAlerts`;
    unsubs.push(
      onSnapshot(
        query(collection(db, alertsPath), where('ownerId', '==', uid), limit(30)),
        (snap) => {
          setNewsAlerts(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as NewsAlertPref));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, alertsPath),
      ),
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, uid]);

  // Smart UTC clock: tick every 1s only on Sessions view when tab is visible (cuts 90%+ wasted re-renders)
  useEffect(() => {
    const intervalMs = activeView === 'sessions' ? 1000 : 30_000;
    const timer = setInterval(() => {
      if (!document.hidden) setNowUtc(new Date());
    }, intervalMs);
    return () => clearInterval(timer);
  }, [activeView]);

  // Handlers: Auth
  const handleSignIn = async () => {
    setAuthError('');
    try {
      await signInWithGoogle();
      notify('Signed in — cloud sync active');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in cancelled.');
    }
  };

  const handleSignOut = async () => {
    setIsBotRunning(false);
    await signOutUser();
    setStrategies(loadLocal(LS_KEYS.strategies, INITIAL_STRATEGIES));
    setPaperTrades(loadLocal(LS_KEYS.paperTrades, INITIAL_PAPER_TRADES));
    setPresets(loadLocal(LS_KEYS.presets, INITIAL_PRESETS));
    setJournalEntries(loadLocal(LS_KEYS.journal, INITIAL_JOURNAL_ENTRIES));
    setNewsAlerts(loadLocal(LS_KEYS.alerts, INITIAL_NEWS_ALERTS));
    notify('Switched to local mode');
  };

  const handleSeedCloudWorkspace = async () => {
    if (!uid) return;
    const batch = writeBatch(db);
    INITIAL_STRATEGIES.forEach((s) => {
      const ref = doc(db, `users/${uid}/botStrategies`, s.id);
      batch.set(ref, {
        ownerId: uid,
        name: s.name,
        pair: s.pair,
        timeframe: s.timeframe,
        strategyType: s.strategyType,
        fastPeriod: s.fastPeriod,
        slowPeriod: s.slowPeriod,
        rsiPeriod: s.rsiPeriod,
        stopLossPips: s.stopLossPips,
        takeProfitPips: s.takeProfitPips,
        riskPercent: s.riskPercent,
        spreadPips: s.spreadPips,
        slippagePips: s.slippagePips,
        maxDailyLossPercent: s.maxDailyLossPercent,
        marketRegimeFilter: s.marketRegimeFilter,
        status: s.status,
        lastBacktestReturnPct: s.lastBacktestReturnPct,
        lastBacktestDrawdownPct: s.lastBacktestDrawdownPct,
        lastBacktestWinRate: s.lastBacktestWinRate,
        lastBacktestProfitFactor: s.lastBacktestProfitFactor,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    INITIAL_PRESETS.forEach((p) => {
      const ref = doc(db, `users/${uid}/presets`, p.id);
      batch.set(ref, {
        ownerId: uid,
        name: p.name,
        pair: p.pair,
        accountCurrency: p.accountCurrency,
        accountBalance: p.accountBalance,
        riskPercent: p.riskPercent,
        stopLossPips: p.stopLossPips,
        takeProfitPips: p.takeProfitPips,
        createdAt: serverTimestamp(),
      });
    });
    INITIAL_JOURNAL_ENTRIES.slice(0, 4).forEach((j) => {
      const ref = doc(db, `users/${uid}/journalEntries`, j.id);
      batch.set(ref, {
        ownerId: uid,
        pair: j.pair,
        direction: j.direction,
        entryPrice: j.entryPrice,
        exitPrice: j.exitPrice,
        stopLossPrice: j.stopLossPrice,
        takeProfitPrice: j.takeProfitPrice,
        lots: j.lots,
        riskAmount: j.riskAmount,
        pnl: j.pnl,
        rMultiple: j.rMultiple,
        setupTag: j.setupTag,
        session: j.session,
        notes: j.notes,
        chartUrl: j.chartUrl,
        outcome: j.outcome,
        tradeDate: j.tradeDate,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    try {
      await batch.commit();
      notify('Starter templates added to cloud workspace');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }
  };

  // Handlers: Base currency change
  const handleCurrencyChange = async (cur: AccountCurrency) => {
    setBaseCurrency(cur);
    if (uid) {
      try {
        await updateDoc(doc(db, 'users', uid), {
          baseCurrency: cur,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
      }
    }
  };

  // Handlers: Strategies
  const handleSaveStrategy = async (strategy: BotStrategy) => {
    if (!uid) {
      setStrategies((prev) => prev.map((s) => (s.id === strategy.id ? strategy : s)));
      notify('Strategy saved locally');
      return;
    }
    const path = `users/${uid}/botStrategies/${strategy.id}`;
    try {
      await updateDoc(doc(db, path), {
        name: strategy.name.trim().slice(0, 80) || 'Untitled Strategy',
        pair: strategy.pair,
        timeframe: strategy.timeframe,
        strategyType: strategy.strategyType,
        fastPeriod: strategy.fastPeriod,
        slowPeriod: strategy.slowPeriod,
        rsiPeriod: strategy.rsiPeriod,
        stopLossPips: strategy.stopLossPips,
        takeProfitPips: strategy.takeProfitPips,
        riskPercent: strategy.riskPercent,
        spreadPips: strategy.spreadPips,
        slippagePips: strategy.slippagePips,
        maxDailyLossPercent: strategy.maxDailyLossPercent,
        marketRegimeFilter: strategy.marketRegimeFilter,
        status: strategy.status,
        lastBacktestReturnPct: strategy.lastBacktestReturnPct,
        lastBacktestDrawdownPct: strategy.lastBacktestDrawdownPct,
        lastBacktestWinRate: strategy.lastBacktestWinRate,
        lastBacktestProfitFactor: strategy.lastBacktestProfitFactor,
        updatedAt: serverTimestamp(),
      });
      notify('Strategy synced');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleCreateStrategy = async (
    payload: Omit<BotStrategy, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  ) => {
    const id = makeDocId('strat');
    if (!uid) {
      const next: BotStrategy = { ...payload, id, ownerId: 'local' };
      setStrategies((prev) => [next, ...prev]);
      setSelectedStrategyId(id);
      notify('Created new strategy');
      return;
    }
    const path = `users/${uid}/botStrategies/${id}`;
    try {
      await setDoc(doc(db, path), {
        ownerId: uid,
        name: payload.name.trim().slice(0, 80) || 'New Strategy',
        pair: payload.pair,
        timeframe: payload.timeframe,
        strategyType: payload.strategyType,
        fastPeriod: payload.fastPeriod,
        slowPeriod: payload.slowPeriod,
        rsiPeriod: payload.rsiPeriod,
        stopLossPips: payload.stopLossPips,
        takeProfitPips: payload.takeProfitPips,
        riskPercent: payload.riskPercent,
        spreadPips: payload.spreadPips,
        slippagePips: payload.slippagePips,
        maxDailyLossPercent: payload.maxDailyLossPercent,
        marketRegimeFilter: payload.marketRegimeFilter,
        status: payload.status,
        lastBacktestReturnPct: payload.lastBacktestReturnPct,
        lastBacktestDrawdownPct: payload.lastBacktestDrawdownPct,
        lastBacktestWinRate: payload.lastBacktestWinRate,
        lastBacktestProfitFactor: payload.lastBacktestProfitFactor,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSelectedStrategyId(id);
      notify('Strategy created in cloud');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleDeleteStrategy = async (id: string) => {
    if (!uid) {
      setStrategies((prev) => {
        const next = prev.filter((s) => s.id !== id);
        if (next.length > 0 && selectedStrategyId === id) setSelectedStrategyId(next[0].id);
        return next;
      });
      return;
    }
    const path = `users/${uid}/botStrategies/${id}`;
    try {
      await deleteDoc(doc(db, path));
      notify('Strategy removed');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  // Handlers: Paper Trading
  const handleStepPaperTrade = useCallback(
    async (strategy: BotStrategy) => {
      const currentEquity =
        defaultBalance + paperTrades.reduce((s, t) => s + t.pnl, 0);
      const step = generatePaperTradeStep(strategy, Math.max(100, currentEquity));
      const id = makeDocId('pt');

      if (!uid) {
        setPaperTrades((prev) => [{ ...step, id, ownerId: 'local' }, ...prev.slice(0, 49)]);
        return;
      }

      const path = `users/${uid}/paperTrades/${id}`;
      try {
        await setDoc(doc(db, path), {
          ownerId: uid,
          ...step,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [defaultBalance, paperTrades, uid],
  );

  // Auto demo loop (capped at 15 consecutive fills per run to protect quota)
  useEffect(() => {
    if (!isBotRunning || strategies.length === 0) {
      autoTradeCountRef.current = 0;
      return;
    }
    const activeStrategy = strategies.find((s) => s.id === selectedStrategyId) ?? strategies[0];
    const timer = setInterval(() => {
      if (autoTradeCountRef.current >= 15) {
        setIsBotRunning(false);
        notify('Demo session capped at 15 fills');
        return;
      }
      autoTradeCountRef.current += 1;
      void handleStepPaperTrade(activeStrategy);
    }, 3500);
    return () => clearInterval(timer);
  }, [isBotRunning, strategies, selectedStrategyId, handleStepPaperTrade, notify]);

  const handleClearPaperTrades = async () => {
    setIsBotRunning(false);
    if (!uid) {
      setPaperTrades([]);
      notify('Paper ledger cleared');
      return;
    }
    const batch = writeBatch(db);
    paperTrades.slice(0, 50).forEach((t) => {
      batch.delete(doc(db, `users/${uid}/paperTrades/${t.id}`));
    });
    try {
      await batch.commit();
      notify('Paper ledger cleared');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${uid}/paperTrades`);
    }
  };

  // Handlers: Presets
  const handleSavePreset = async (
    payload: Omit<PositionPreset, 'id' | 'ownerId' | 'createdAt'>,
  ) => {
    const id = makeDocId('preset');
    if (!uid) {
      setPresets((prev) => [{ ...payload, id, ownerId: 'local' }, ...prev]);
      notify('Preset saved locally');
      return;
    }
    const path = `users/${uid}/presets/${id}`;
    try {
      await setDoc(doc(db, path), {
        ownerId: uid,
        ...payload,
        createdAt: serverTimestamp(),
      });
      notify('Preset saved to cloud');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleDeletePreset = async (id: string) => {
    if (!uid) {
      setPresets((prev) => prev.filter((p) => p.id !== id));
      return;
    }
    const path = `users/${uid}/presets/${id}`;
    try {
      await deleteDoc(doc(db, path));
      notify('Preset deleted');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  // Handlers: Journal
  const handleCreateJournalEntry = async (
    payload: Omit<JournalEntry, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  ) => {
    const id = makeDocId('jrn');
    if (!uid) {
      setJournalEntries((prev) => [{ ...payload, id, ownerId: 'local' }, ...prev]);
      notify('Trade logged locally');
      return;
    }
    const path = `users/${uid}/journalEntries/${id}`;
    try {
      await setDoc(doc(db, path), {
        ownerId: uid,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      notify('Trade saved to cloud journal');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleDeleteJournalEntry = async (id: string) => {
    if (!uid) {
      setJournalEntries((prev) => prev.filter((e) => e.id !== id));
      return;
    }
    const path = `users/${uid}/journalEntries/${id}`;
    try {
      await deleteDoc(doc(db, path));
      notify('Journal entry deleted');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const handleSendPaperToJournal = async (t: PaperTrade) => {
    const spec = getInstrumentSpec(t.pair);
    const slPips = Math.abs(t.entryPrice - t.stopLoss) / spec.pipSize;
    const riskAmount = Math.max(0.01, Math.abs(t.pnl / (t.rMultiple || 1)) || slPips * 10 * t.lots);
    await handleCreateJournalEntry({
      pair: t.pair,
      direction: t.direction,
      entryPrice: t.entryPrice,
      exitPrice: t.exitPrice,
      stopLossPrice: t.stopLoss,
      takeProfitPrice: t.takeProfit,
      lots: t.lots,
      riskAmount: Number(riskAmount.toFixed(2)),
      pnl: t.pnl,
      rMultiple: t.rMultiple,
      setupTag: t.strategyName.slice(0, 40),
      session: 'LONDON',
      notes: `Imported from demo bot (${t.regime.toLowerCase()} regime). Spread/slippage: $${(t.spreadCost + t.slippageCost).toFixed(2)}.`,
      chartUrl: '',
      outcome: t.outcome,
      tradeDate: t.executedAt.slice(0, 10),
    });
  };

  // Handlers: News Alerts
  const handleToggleNewsAlert = async (
    ev: EconomicEvent,
    enabled: boolean,
    minutesBefore: number,
  ) => {
    if (!uid) {
      setNewsAlerts((prev) => {
        const exists = prev.some((a) => a.eventCode === ev.eventCode);
        if (exists) {
          return prev.map((a) =>
            a.eventCode === ev.eventCode ? { ...a, enabled, minutesBefore } : a,
          );
        }
        return [
          ...prev,
          {
            id: ev.eventCode,
            ownerId: 'local',
            eventCode: ev.eventCode,
            eventTitle: ev.eventTitle,
            currency: ev.currency,
            minutesBefore,
            enabled,
          },
        ];
      });
      return;
    }

    const path = `users/${uid}/newsAlerts/${ev.eventCode}`;
    try {
      const existingSnap = await getDoc(doc(db, path));
      if (!existingSnap.exists()) {
        await setDoc(doc(db, path), {
          ownerId: uid,
          eventCode: ev.eventCode,
          eventTitle: ev.eventTitle.slice(0, 100),
          currency: ev.currency,
          minutesBefore,
          enabled,
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(doc(db, path), {
          minutesBefore,
          enabled,
          updatedAt: serverTimestamp(),
        });
      }
      notify(`${ev.eventCode} alert ${enabled ? 'enabled' : 'muted'}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const activeStrategy = strategies.find((s) => s.id === selectedStrategyId) ?? strategies[0];

  const refreshLiveFeeds = useCallback(async (showToast = false) => {
    setIsRefreshingLive(true);
    try {
      const [mRes, nRes] = await Promise.allSettled([
        fetchLiveMarketData(),
        fetchLiveNewsCalendar(),
      ]);
      if (mRes.status === 'fulfilled') setLiveMarket(mRes.value);
      if (nRes.status === 'fulfilled') setLiveNews(nRes.value);
      if (showToast) {
        if (mRes.status === 'fulfilled' || nRes.status === 'fulfilled') {
          notify('Live market prices, FX rates & news refreshed');
        } else {
          notify('Could not reach live feeds — showing fallback data');
        }
      }
    } finally {
      setIsRefreshingLive(false);
    }
  }, [notify]);

  useEffect(() => {
    void refreshLiveFeeds(false);
    if (liveRefreshSeconds <= 0) return;
    // Random jitter prevents 1,000+ open clients from polling at the exact same instant
    const jitter = 0.85 + Math.random() * 0.3;
    const intervalMs = Math.round(liveRefreshSeconds * 1000 * jitter);
    const id = setInterval(() => {
      if (!document.hidden) {
        void refreshLiveFeeds(false);
      }
    }, intervalMs);
    return () => clearInterval(id);
  }, [refreshLiveFeeds, liveRefreshSeconds]);

  const liveDataset = useMemo(
    () => buildCompleteLiveDataset(liveMarket, QUANT_PAIRS),
    [liveMarket],
  );
  const liveRates = liveMarket?.rates ?? {};
  const liveEvents = liveNews?.events ?? null;

  const activeRiskPct = Math.min(2.0, getTradingStyleSpec(tradingStyle).defaultRiskPct);

  const signalAlert = useMemo(
    () =>
      computeCombinedSignalAlert(
        signalPair,
        defaultBalance,
        baseCurrency,
        activeRiskPct,
        journalEntries,
        42,
        liveDataset,
        liveEvents,
        liveMarket?.updatedAt,
      ),
    [signalPair, defaultBalance, baseCurrency, activeRiskPct, journalEntries, liveDataset, liveEvents, liveMarket],
  );

  const horizons = useMemo(
    () =>
      computeHorizonTradeAllocations(
        signalAlert,
        defaultBalance,
        activeRiskPct,
      ),
    [signalAlert, defaultBalance, activeRiskPct],
  );

  useEffect(() => {
    try {
      localStorage.setItem(LS_KEYS.plannedBalance, JSON.stringify(defaultBalance));
    } catch {
      // ignore storage quota errors
    }
  }, [defaultBalance]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_KEYS.fundingLog, JSON.stringify(fundingLog.slice(0, 30)));
    } catch {
      // ignore storage quota errors
    }
  }, [fundingLog]);

  useEffect(() => {
    try {
      if (alertPhone) localStorage.setItem(LS_KEYS.alertPhone, alertPhone);
      else localStorage.removeItem(LS_KEYS.alertPhone);
    } catch {
      // ignore storage quota errors
    }
  }, [alertPhone]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_KEYS.smsTriggers, JSON.stringify(smsTriggers));
    } catch {
      // ignore storage quota errors
    }
  }, [smsTriggers]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_KEYS.ownerProfile, JSON.stringify(ownerProfile));
    } catch {
      // ignore storage quota errors
    }
  }, [ownerProfile]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_KEYS.refreshSeconds, JSON.stringify(liveRefreshSeconds));
    } catch {
      // ignore storage quota errors
    }
  }, [liveRefreshSeconds]);

  const handleClearCachedData = useCallback(() => {
    try {
      Object.values(LS_KEYS).forEach((k) => localStorage.removeItem(k));
    } catch {
      // ignore storage errors
    }
    setDefaultBalance(10000);
    setFundingLog([]);
    setOwnerProfile(DEFAULT_OWNER_PROFILE);
    setLiveRefreshSeconds(120);
    if (!uid) {
      setStrategies(INITIAL_STRATEGIES);
      setPaperTrades(INITIAL_PAPER_TRADES);
      setPresets(INITIAL_PRESETS);
      setJournalEntries(INITIAL_JOURNAL_ENTRIES);
      setNewsAlerts(INITIAL_NEWS_ALERTS);
    }
    notify('Local cache cleared and defaults restored');
  }, [uid, notify]);

  const handleLockApp = useCallback(() => {
    setIsBotRunning(false);
    setAccessToken(null);
    setTabUnlockToken(null);
  }, []);

  const handleCheckUpdatesClick = useCallback(() => {
    void checkForUpdates().then((res) => {
      if (res === 'latest') notify("You're on the latest version");
      else if (res === 'updating') notify('Updating app to latest version...');
      else if (res === 'unavailable') notify('Auto-updates run automatically when installed');
    });
  }, [checkForUpdates, notify]);

  const handleApplySimulatedFunding = (
    method: FundingMethod,
    action: 'DEPOSIT' | 'WITHDRAW',
    inputAmount: number,
    inputCurrency: AccountCurrency,
    note: string,
  ) => {
    const activeRates = { ...USD_EXCHANGE_RATES, ...liveRates };
    const fromRate = activeRates[inputCurrency] || 1;
    const toRate = activeRates[baseCurrency] || 1;
    const creditedAmount = Number(((inputAmount / fromRate) * toRate).toFixed(2));
    setDefaultBalance((prev) => {
      const next = action === 'DEPOSIT' ? prev + creditedAmount : Math.max(0, prev - creditedAmount);
      return Number(next.toFixed(2));
    });
    const entry: FundingLogEntry = {
      id: makeDocId('fund'),
      method,
      action,
      inputAmount,
      inputCurrency,
      creditedAmount,
      creditedCurrency: baseCurrency,
      note,
      createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };
    setFundingLog((prev) => [entry, ...prev.slice(0, 29)]);
    notify(
      action === 'DEPOSIT'
        ? `Added ${creditedAmount.toFixed(2)} ${baseCurrency} to paper budget`
        : `Deducted ${creditedAmount.toFixed(2)} ${baseCurrency} from paper budget`,
    );
  };

  const handleResetSimulatedBalance = () => {
    setDefaultBalance(10000);
    notify('Paper balance reset to 10,000');
  };

  const handleEnableNotifications = async () => {
    if (typeof Notification === 'undefined') {
      notify('Browser notifications unavailable on this device');
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifStatus(perm);
    if (perm === 'granted') {
      new Notification(`Aitken Trade: ${signalAlert.action} ${signalAlert.pair}`, {
        body: signalAlert.headline,
        icon: '/pwa-192x192.png',
      });
      notify('Alerts enabled — test alert sent');
    } else {
      notify('Notifications blocked in browser settings');
    }
  };

  const handleManualPaperAction = async (order: CustomPaperOrder) => {
    const id = makeDocId('pt');
    const label = `${order.brokerName} · ${order.timeframeLabel}`;
    const step = {
      strategyName: label,
      pair: signalAlert.pair,
      direction: order.direction,
      lots: order.lots,
      entryPrice: signalAlert.entryPrice,
      exitPrice: signalAlert.entryPrice,
      stopLoss: order.stopLoss,
      takeProfit: order.takeProfit,
      spreadCost: 0,
      slippageCost: 0,
      pnl: 0,
      rMultiple: 0,
      regime: 'TRENDING' as const,
      outcome: 'BREAKEVEN' as const,
      executedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };
    if (!uid) {
      setPaperTrades((prev) => [{ ...step, id, ownerId: 'local' }, ...prev.slice(0, 49)]);
      notify(`Paper ${order.direction} ${signalAlert.pair} (${order.lots.toFixed(2)} lots · ${label}) logged`);
      return;
    }
    const path = `users/${uid}/paperTrades/${id}`;
    try {
      await setDoc(doc(db, path), {
        ownerId: uid,
        ...step,
        createdAt: serverTimestamp(),
      });
      notify(`Paper ${order.direction} ${signalAlert.pair} (${label}) synced`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleRecordClosedPaperTrade = async (result: ClosedGuardedTradeResult) => {
    const id = makeDocId('pt');
    const outcome = result.pnl > 0.01 ? 'WIN' : result.pnl < -0.01 ? 'LOSS' : 'BREAKEVEN';
    const label = `${result.brokerName} · ${result.durationLabel} (${result.reason})`;
    const step = {
      strategyName: label.slice(0, 80),
      pair: result.pair as ForexPair,
      direction: result.direction,
      lots: result.lots,
      entryPrice: result.entryPrice,
      exitPrice: result.exitPrice,
      stopLoss: result.stopLoss,
      takeProfit: result.takeProfit,
      spreadCost: 0,
      slippageCost: 0,
      pnl: Number(result.pnl.toFixed(2)),
      rMultiple: result.rMultiple,
      regime: 'TRENDING' as const,
      outcome: outcome as 'WIN' | 'LOSS' | 'BREAKEVEN',
      executedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };
    if (!uid) {
      setPaperTrades((prev) => [{ ...step, id, ownerId: 'local' }, ...prev.slice(0, 49)]);
      notify(`${result.pair} ${result.direction} closed: ${result.reason}`);
      return;
    }
    const path = `users/${uid}/paperTrades/${id}`;
    try {
      await setDoc(doc(db, path), {
        ownerId: uid,
        ...step,
        createdAt: serverTimestamp(),
      });
      notify(`${result.pair} ${result.direction} synced: ${result.reason}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const helperContext = useMemo(() => {
    const utcDec = nowUtc.getUTCHours() + nowUtc.getUTCMinutes() / 60;
    const openSessions = FOREX_SESSIONS.filter((s) => isSessionOpen(s, utcDec)).map((s) => s.name);
    const closed = journalEntries.filter((e) => e.outcome !== 'OPEN');
    const wins = closed.filter((e) => e.outcome === 'WIN').length;
    const eatDate = new Date(nowUtc.getTime() + 3 * 3600_000);
    const eatTime = `${String(eatDate.getUTCHours()).padStart(2, '0')}:${String(eatDate.getUTCMinutes()).padStart(2, '0')} EAT`;
    return {
      view: activeView,
      pair: signalAlert.pair,
      action: signalAlert.action,
      votes: `${signalAlert.buyVotes}B/${signalAlert.sellVotes}S`,
      lots: signalAlert.suggestedLots,
      risk: `${signalAlert.riskAmount} ${baseCurrency}`,
      balance: defaultBalance,
      eatTime,
      sessions: openSessions,
      dataSource: signalAlert.dataSource,
      nextNews:
        liveEvents && liveEvents.length > 0
          ? liveEvents
              .slice(0, 2)
              .map((e) => `${e.eventTitle} (${e.currency}) in ${Math.max(0, e.offsetMinutesFromNow)}m`)
          : ['No live high-impact news scheduled in current feed'],
      journal: `${closed.length} trades, ${closed.length > 0 ? ((wins / closed.length) * 100).toFixed(0) : 0}% WR`,
      newsPaused: signalAlert.newsPaused,
    };
  }, [activeView, signalAlert, baseCurrency, defaultBalance, nowUtc, journalEntries, liveEvents]);

  if (!accessToken) {
    return (
      <>
        <WelcomeGate
          liveMarket={liveMarket}
          ownerProfile={ownerProfile}
          theme={theme}
          scenePref={scenePref}
          activeScene={activeScene}
          onChangeScenePref={setScenePref}
          onUnlocked={(tok, note) => {
            setAccessToken(tok);
            notify(note || 'Welcome to Aitken Trade');
          }}
          onPreferredCurrency={(curr) => {
            setBaseCurrency(curr);
            localStorage.setItem(LS_KEYS.currency, JSON.stringify(curr));
          }}
          onOpenShare={() => setShareOpen(true)}
        />
        {shareOpen && (
          <Suspense fallback={null}>
            <ShareAppModal open={shareOpen} onClose={() => setShareOpen(false)} />
          </Suspense>
        )}
        <OfflineIndicator />
      </>
    );
  }

  return (
    <div className={`relative min-h-screen flex theme-canvas text-stone-900 dark:text-stone-100 page-aura-${activeView}`}>
      {/* Subtle real-world photography backdrop (balanced wash keeps charts & tables razor-sharp) */}
      {activeScene && (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
          <img
            src={activeScene.src}
            alt=""
            referrerPolicy="no-referrer"
            draggable={false}
            className="h-full w-full object-cover object-center opacity-[0.16] dark:opacity-[0.20] transition-opacity duration-700"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, color-mix(in srgb, var(--app-canvas) 64%, transparent) 0%, color-mix(in srgb, var(--app-canvas) 82%, transparent) 55%, var(--app-canvas) 100%)',
            }}
          />
        </div>
      )}

      {/* Subtle ambient color wash */}
      <div aria-hidden="true" className="live-theme-backdrop">
        <span className="live-theme-orb-a" />
        <span className="live-theme-orb-b" />
        <span className="live-theme-orb-c" />
      </div>

      <div className="relative z-10 flex w-full min-h-screen">
        <Sidebar
          activeView={activeView}
          onSelectView={setActiveView}
          theme={theme}
          onSelectTheme={setTheme}
          mobileOpen={mobileOpen}
          onCloseMobile={() => setMobileOpen(false)}
          isBotRunning={isBotRunning}
          onLockApp={handleLockApp}
          onCheckUpdates={handleCheckUpdatesClick}
          onOpenShare={() => setShareOpen(true)}
          updateStatus={updateStatus}
          lockedTabs={lockedTabs}
          tabsUnlocked={Boolean(tabUnlockToken)}
        />

        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Bar Contract: Breadcrumb | Compact actions */}
          <header className="h-16 px-4 sm:px-6 lg:px-8 border-b theme-sidebar flex items-center justify-between gap-3 shrink-0 backdrop-blur-md">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                onClick={() => setMobileOpen(true)}
                className="lg:hidden p-1.5 text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="text-sm flex items-center gap-2 truncate whitespace-nowrap">
                <span className="font-display text-stone-700 dark:text-stone-200 hidden sm:inline font-semibold tracking-tight">
                  Aitken <span className="text-amber-600 dark:text-amber-400">Trade</span>
                </span>
                <span className="text-stone-400 hidden sm:inline">/</span>
                <span className="font-semibold text-stone-900 dark:text-stone-100">
                  {VIEW_LABELS[activeView]}
                </span>
              </div>
            </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="lg:hidden">
              <PWAInstallButton compact />
            </div>

            <select
              aria-label="Display currency"
              value={baseCurrency}
              onChange={(e) => handleCurrencyChange(e.target.value as AccountCurrency)}
              className="px-2 py-1.5 text-xs font-mono font-medium rounded-md border border-stone-200 dark:border-white/15 bg-white dark:bg-black/30 text-stone-800 dark:text-stone-200 shrink-0"
            >
              {CURRENCY_LIST.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                const order: AppTheme[] = ['emerald', 'obsidian', 'espresso', 'aurum', 'plum', 'sunset', 'paper', 'alpine'];
                const next = order[(order.indexOf(theme) + 1) % order.length];
                setTheme(next);
                notify(`Theme switched to ${next.charAt(0).toUpperCase() + next.slice(1)}`);
              }}
              title="Switch theme"
              aria-label="Cycle live theme"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-stone-200 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
            >
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: 'var(--app-accent)' }}
              />
              <span className="hidden md:inline capitalize">{theme === 'paper' ? 'Ivory' : theme}</span>
            </button>

            <DuncanHeaderButton
              open={duncanOpen}
              onClick={() => setDuncanOpen((v) => !v)}
            />

            <button
              type="button"
              onClick={() => setShareOpen(true)}
              title="Share Coded Link & QR"
              aria-label="Share Aitken Trade"
              className="hidden sm:inline-flex items-center justify-center p-2 rounded-md border border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition-colors shrink-0"
            >
              <Share2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setActiveView('settings')}
              title="Settings & Profile"
              aria-label="Open Settings"
              className={`inline-flex items-center justify-center p-2 rounded-md border transition-colors shrink-0 ${
                activeView === 'settings'
                  ? 'border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                  : 'border-stone-200 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10'
              }`}
            >
              <Settings className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleLockApp}
              title="Lock app"
              aria-label="Lock app"
              className="inline-flex items-center justify-center p-2 rounded-md border border-stone-200 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:border-rose-500/50 hover:text-rose-600 dark:hover:text-rose-400 transition-colors shrink-0"
            >
              <Lock className="w-4 h-4" />
            </button>

            {user ? (
              <div className="flex items-center gap-2 shrink-0">
                <span className="hidden md:inline text-xs text-stone-600 dark:text-stone-400 truncate max-w-[140px]">
                  {user.displayName || user.email}
                </span>
                <button
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-stone-700 dark:text-stone-200 border border-stone-200 dark:border-white/15 hover:bg-stone-100 dark:hover:bg-white/10 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Sign Out</span>
                </button>
              </div>
            ) : (
              <button
                onClick={handleSignIn}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-stone-950 bg-amber-500 hover:bg-amber-400 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sign In to Sync</span>
                <span className="sm:hidden">Sync</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Scroll Viewport (extra bottom padding for mobile bottom bar) */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-10 max-w-[1400px] w-full mx-auto space-y-6">
          {authError && (
            <div className="px-4 py-2.5 text-xs rounded-md border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400">
              {authError}
            </div>
          )}

          {/* Optional one-click starter seed when newly signed in with empty cloud DB */}
          {user && strategies.length === 0 && (
            <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Database className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <div className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                    Your cloud workspace is empty
                  </div>
                  <p className="text-xs text-stone-600 dark:text-stone-300 mt-0.5">
                    Load starter forex bot strategies, calculator presets, and sample journal entries to get started right away.
                  </p>
                </div>
              </div>
              <button
                onClick={handleSeedCloudWorkspace}
                className="px-4 py-2 text-xs font-semibold text-stone-950 bg-amber-500 hover:bg-amber-400 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                Load Starter Data
              </button>
            </div>
          )}

          {activeView === 'overview' && (
            <OverviewView
              baseCurrency={baseCurrency}
              defaultBalance={defaultBalance}
              strategies={strategies}
              paperTrades={paperTrades}
              journalEntries={journalEntries}
              newsAlerts={newsAlerts}
              isBotRunning={isBotRunning}
              onToggleBot={() => setIsBotRunning((r) => !r)}
              onNavigate={setActiveView}
              nowUtc={nowUtc}
              signalPair={signalPair}
              onSelectSignalPair={handleSelectCorePair}
              signalAlert={signalAlert}
              horizons={horizons}
              onManualPaperAction={(order) => void handleManualPaperAction(order)}
              onRecordClosedPaperTrade={(res) => void handleRecordClosedPaperTrade(res)}
              onEnableNotifications={() => void handleEnableNotifications()}
              notifStatus={notifStatus}
              onNotify={notify}
              liveEvents={liveEvents}
              liveDataset={liveDataset}
              onRefreshLiveData={() => void refreshLiveFeeds(true)}
              isRefreshingLive={isRefreshingLive}
              activeScene={activeScene}
              marketCategory={marketCategory}
              selectedInstrumentSymbol={selectedInstrumentSymbol}
              onSelectMarketCategory={handleSelectMarketCategory}
              onSelectMarketInstrument={handleSelectMarketInstrument}
            />
          )}

          <Suspense
            fallback={
              <div className="rounded-xl border theme-surface p-8 text-sm text-stone-500 dark:text-stone-400">
                Loading view...
              </div>
            }
          >
            {tabUnlockToken &&
              (activeView === 'broker' ||
                activeView === 'settings' ||
                activeView === 'journal' ||
                activeView === 'bot' ||
                activeView === 'library') && (
                <TabLockManagerBar
                  lockedTabs={lockedTabs}
                  tabUnlockToken={tabUnlockToken}
                  onUpdateLockedTabs={setLockedTabs}
                  onRelock={() => {
                    setTabUnlockToken(null);
                    notify('Protected tabs re-locked');
                  }}
                  onNotify={notify}
                />
              )}

            {activeView === 'bot' && lockedTabs.includes('bot') && !tabUnlockToken && (
              <TabLockGate
                tabId="bot"
                needsSetup={tabLockNeedsSetup}
                envConfigured={tabLockEnvConfigured}
                onUnlocked={(tok, nextLocked) => {
                  setTabUnlockToken(tok);
                  setTabLockNeedsSetup(false);
                  setLockedTabs(nextLocked);
                  notify('Protected tabs unlocked');
                }}
                onStatusRefresh={() => void refreshTabLockStatus()}
              />
            )}

            {activeView === 'bot' && (!lockedTabs.includes('bot') || Boolean(tabUnlockToken)) && activeStrategy && (
              <AlgoBotView
                baseCurrency={baseCurrency}
                defaultBalance={defaultBalance}
                strategies={strategies}
                selectedStrategyId={activeStrategy.id}
                onSelectStrategy={setSelectedStrategyId}
                onSaveStrategy={handleSaveStrategy}
                onCreateStrategy={handleCreateStrategy}
                onDeleteStrategy={handleDeleteStrategy}
                paperTrades={paperTrades}
                isBotRunning={isBotRunning}
                onToggleBot={() => setIsBotRunning((r) => !r)}
                onStepPaperTrade={handleStepPaperTrade}
                onClearPaperTrades={handleClearPaperTrades}
                onSendToJournal={handleSendPaperToJournal}
              />
            )}

            {activeView === 'bot' && (!lockedTabs.includes('bot') || Boolean(tabUnlockToken)) && !activeStrategy && (
              <div className="rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-[#0F261F] p-10 text-center space-y-4">
                <p className="text-sm text-stone-600 dark:text-stone-300">
                  No bot strategies saved yet. Create your first rule configuration to run backtests and paper trades.
                </p>
                <button
                  onClick={() =>
                    handleCreateStrategy({
                      name: 'London Trend EMA 12/34',
                      pair: 'EUR/USD',
                      timeframe: 'H1',
                      strategyType: 'EMA_CROSS',
                      fastPeriod: 12,
                      slowPeriod: 34,
                      rsiPeriod: 14,
                      stopLossPips: 18,
                      takeProfitPips: 42,
                      riskPercent: 1.0,
                      spreadPips: 0.9,
                      slippagePips: 0.4,
                      maxDailyLossPercent: 3.0,
                      marketRegimeFilter: 'TRENDING',
                      status: 'DEMO_PAUSED',
                      lastBacktestReturnPct: 16.4,
                      lastBacktestDrawdownPct: 7.2,
                      lastBacktestWinRate: 44.5,
                      lastBacktestProfitFactor: 1.52,
                    })
                  }
                  className="px-4 py-2 text-xs font-semibold text-stone-950 bg-amber-500 hover:bg-amber-400 rounded-md"
                >
                  Create First Strategy
                </button>
              </div>
            )}

            {activeView === 'charts' && (
              <LiveChartsView
                signalPair={signalPair}
                onSelectSignalPair={handleSelectCorePair}
                signalAlert={signalAlert}
                theme={theme}
                liveDataset={liveDataset}
                onRefreshLiveData={() => {
                  void refreshLiveFeeds(true);
                }}
                isRefreshingLive={isRefreshingLive}
                onNavigate={setActiveView}
                onFullScreenChange={setChartFullScreen}
                tradingStyle={tradingStyle}
                onSelectTradingStyle={setTradingStyle}
                marketCategory={marketCategory}
                selectedInstrumentSymbol={selectedInstrumentSymbol}
                onSelectMarketCategory={handleSelectMarketCategory}
                onSelectMarketInstrument={handleSelectMarketInstrument}
              />
            )}

            {activeView === 'quant' && (
              <QuantLabView
                journalEntries={journalEntries}
                liveDataset={liveDataset}
                liveUpdatedAt={liveMarket?.updatedAt}
              />
            )}

            {activeView === 'calculator' && (
              <CalculatorView
                defaultBalance={defaultBalance}
                baseCurrency={baseCurrency}
                presets={presets}
                onSavePreset={handleSavePreset}
                onDeletePreset={handleDeletePreset}
                onLogDraftToJournal={(draft) => {
                  setCalcJournalDraft(draft);
                  setActiveView('journal');
                }}
              />
            )}

            {activeView === 'journal' && lockedTabs.includes('journal') && !tabUnlockToken && (
              <TabLockGate
                tabId="journal"
                needsSetup={tabLockNeedsSetup}
                envConfigured={tabLockEnvConfigured}
                onUnlocked={(tok, nextLocked) => {
                  setTabUnlockToken(tok);
                  setTabLockNeedsSetup(false);
                  setLockedTabs(nextLocked);
                  notify('Protected tabs unlocked');
                }}
                onStatusRefresh={() => void refreshTabLockStatus()}
              />
            )}

            {activeView === 'journal' && (!lockedTabs.includes('journal') || Boolean(tabUnlockToken)) && (
              <JournalView
                baseCurrency={baseCurrency}
                entries={journalEntries}
                prefillDraft={calcJournalDraft}
                onClearPrefill={() => setCalcJournalDraft(null)}
                onCreateEntry={handleCreateJournalEntry}
                onDeleteEntry={handleDeleteJournalEntry}
              />
            )}

            {activeView === 'sessions' && (
              <SessionsNewsView
                nowUtc={nowUtc}
                newsAlerts={newsAlerts}
                onToggleAlert={handleToggleNewsAlert}
                liveEvents={liveEvents}
                newsIsLive={Boolean(liveNews?.isLive)}
                newsUpdatedAt={liveNews?.updatedAt}
              />
            )}

            {activeView === 'library' && (
              <LibraryView
                liveUsdKes={liveMarket?.rates?.KES}
                ownerName={ownerProfile.fullName}
                lockedTabs={lockedTabs}
                tabUnlockToken={tabUnlockToken}
                tabLockNeedsSetup={tabLockNeedsSetup}
                tabLockEnvConfigured={tabLockEnvConfigured}
                onTabUnlocked={(tok, nextLocked) => {
                  setTabUnlockToken(tok);
                  setTabLockNeedsSetup(false);
                  setLockedTabs(nextLocked);
                  notify('Protected tabs unlocked');
                }}
                onNotify={notify}
              />
            )}

            {activeView === 'broker' && lockedTabs.includes('broker') && !tabUnlockToken && (
              <TabLockGate
                tabId="broker"
                needsSetup={tabLockNeedsSetup}
                envConfigured={tabLockEnvConfigured}
                onUnlocked={(tok, nextLocked) => {
                  setTabUnlockToken(tok);
                  setTabLockNeedsSetup(false);
                  setLockedTabs(nextLocked);
                  notify('Protected tabs unlocked');
                }}
                onStatusRefresh={() => void refreshTabLockStatus()}
              />
            )}

            {activeView === 'broker' && (!lockedTabs.includes('broker') || Boolean(tabUnlockToken)) && (
              <BrokerDeskView
                liveMarket={liveMarket}
                accessToken={accessToken}
                onNotify={notify}
              />
            )}

            {activeView === 'django' && <DjangoBlueprintView />}

            {activeView === 'settings' && lockedTabs.includes('settings') && !tabUnlockToken && (
              <TabLockGate
                tabId="settings"
                needsSetup={tabLockNeedsSetup}
                envConfigured={tabLockEnvConfigured}
                onUnlocked={(tok, nextLocked) => {
                  setTabUnlockToken(tok);
                  setTabLockNeedsSetup(false);
                  setLockedTabs(nextLocked);
                  notify('Protected tabs unlocked');
                }}
                onStatusRefresh={() => void refreshTabLockStatus()}
              />
            )}

            {activeView === 'settings' && (!lockedTabs.includes('settings') || Boolean(tabUnlockToken)) && (
              <SettingsView
                theme={theme}
                onSelectTheme={setTheme}
                baseCurrency={baseCurrency}
                onChangeCurrency={(c) => void handleCurrencyChange(c)}
                defaultBalance={defaultBalance}
                onChangeDefaultBalance={(val) => {
                  setDefaultBalance(val);
                  notify(`Default balance updated to ${val.toLocaleString()} ${baseCurrency}`);
                }}
                alertPhone={alertPhone}
                onChangeAlertPhone={setAlertPhone}
                ownerProfile={ownerProfile}
                onSaveOwnerProfile={(next) => {
                  setOwnerProfile(next);
                  notify('Contact footer & profile saved');
                }}
                onCheckUpdates={handleCheckUpdatesClick}
                updateStatus={updateStatus}
                onLockApp={handleLockApp}
                liveRefreshSeconds={liveRefreshSeconds}
                onChangeLiveRefreshSeconds={(sec) => {
                  setLiveRefreshSeconds(sec);
                  notify(sec === 0 ? 'Manual refresh mode enabled' : `Auto-refresh set to ${sec}s`);
                }}
                ambientMotion={ambientMotion}
                onToggleAmbientMotion={() => {
                  setAmbientMotion((prev) => {
                    const next = !prev;
                    notify(next ? 'Live theme motion enabled' : 'Theme set to static mode');
                    return next;
                  });
                }}
                scenePref={scenePref}
                onChangeScenePref={(next) => {
                  setScenePref(next);
                  notify(
                    next === 'none'
                      ? 'Switched to solid color backdrop'
                      : next === 'auto'
                        ? 'Auto scene enabled'
                        : 'Scene backdrop updated',
                  );
                }}
                onClearCachedData={handleClearCachedData}
                onOpenShare={() => setShareOpen(true)}
              />
            )}
          </Suspense>
        </main>

        {/* Eye-catching Personal Contact Footer */}
        <div className="pb-16 lg:pb-0">
          <AppFooter
            profile={ownerProfile}
            onNavigate={setActiveView}
            onOpenSettings={() => setActiveView('settings')}
            onLockApp={handleLockApp}
          />
        </div>
      </div>
      </div>

      {/* Mobile bottom nav, offline status, toast & floating Duncan chat */}
      {shareOpen && (
        <Suspense fallback={null}>
          <ShareAppModal open={shareOpen} onClose={() => setShareOpen(false)} />
        </Suspense>
      )}
      {!chartFullScreen && (
        <MobileBottomNav activeView={activeView} onSelectView={setActiveView} />
      )}
      <OfflineIndicator />
      <TradeHelperChat
        context={helperContext}
        open={duncanOpen && !chartFullScreen}
        onClose={() => setDuncanOpen(false)}
      />

      {justUpdated && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 text-xs font-semibold rounded-md bg-emerald-600 text-white shadow-lg">
          Updating installed app to the latest version...
        </div>
      )}

      {toast && (
        <div className="fixed bottom-20 lg:bottom-5 left-1/2 -translate-x-1/2 lg:left-auto lg:right-6 lg:translate-x-0 z-50 inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-stone-100 bg-stone-900 dark:bg-[#1A2E27] border border-emerald-700/50 rounded-md shadow-lg max-w-[90vw]">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="truncate">{toast}</span>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <DuncansLedgerApp />
    </ErrorBoundary>
  );
}
