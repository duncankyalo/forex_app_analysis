export type ForexPair =
  | 'EUR/USD'
  | 'GBP/USD'
  | 'USD/JPY'
  | 'USD/CHF'
  | 'AUD/USD'
  | 'USD/CAD'
  | 'EUR/JPY'
  | 'GBP/JPY'
  | 'XAU/USD';

export type AccountCurrency = 'USD' | 'EUR' | 'GBP' | 'JPY' | 'AUD' | 'CAD' | 'CHF' | 'KES';
export type Timeframe = 'M15' | 'H1' | 'H4' | 'D1';
export type StrategyType = 'EMA_CROSS' | 'RSI_REVERSION' | 'BREAKOUT_ATR' | 'LONDON_OPEN';
export type MarketRegimeFilter = 'ALL' | 'TRENDING' | 'RANGING';
export type MarketRegime = 'TRENDING' | 'RANGING' | 'VOLATILE';
export type BotStatus = 'DEMO_PAUSED' | 'DEMO_ACTIVE';
export type Direction = 'BUY' | 'SELL';
export type TradeOutcome = 'WIN' | 'LOSS' | 'BREAKEVEN' | 'OPEN';
export type PaperOutcome = 'WIN' | 'LOSS' | 'BREAKEVEN';
export type MarketSession = 'SYDNEY' | 'TOKYO' | 'LONDON' | 'NEW_YORK' | 'OVERLAP';
export type NewsCurrency = 'USD' | 'EUR' | 'GBP' | 'JPY' | 'AUD' | 'CAD' | 'CHF';

export type AppView = 'overview' | 'charts' | 'bot' | 'quant' | 'calculator' | 'journal' | 'sessions' | 'library' | 'broker' | 'settings' | 'django';
export type AppTheme = 'obsidian' | 'emerald' | 'aurum' | 'plum' | 'sunset' | 'espresso' | 'paper' | 'alpine';

export interface OwnerContactProfile {
  fullName: string;
  roleTitle: string;
  phone: string;
  email: string;
  location: string;
  tradingHours: string;
  tagline: string;
  whatsappNote: string;
}

export type FundingMethod = 'MPESA' | 'BANK' | 'CARD' | 'CRYPTO' | 'EWALLET';

export interface FundingLogEntry {
  id: string;
  method: FundingMethod;
  action: 'DEPOSIT' | 'WITHDRAW';
  inputAmount: number;
  inputCurrency: AccountCurrency;
  creditedAmount: number;
  creditedCurrency: AccountCurrency;
  note: string;
  createdAt: string;
}

export interface HorizonAllocation {
  id: 'minutes' | 'hours' | 'weeks' | 'months';
  label: string;
  timeframeHint: string;
  status: 'READY' | 'WAIT' | 'PAUSED';
  tradeRiskAmount: number;
  maxPeriodRiskAmount: number;
  reserveSafeAmount: number;
  suggestedLots: number;
  maxTrades: number;
  guidance: string;
}

export interface PairSpec {
  pair: ForexPair;
  base: string;
  quote: string;
  pipSize: number;
  decimals: number;
  typicalSpreadPips: number;
  contractSize: number;
  referencePrice: number;
  volatilityPips: number;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  baseCurrency: AccountCurrency;
  defaultBalance: number;
  defaultRiskPercent: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BotStrategy {
  id: string;
  ownerId: string;
  name: string;
  pair: ForexPair;
  timeframe: Timeframe;
  strategyType: StrategyType;
  fastPeriod: number;
  slowPeriod: number;
  rsiPeriod: number;
  stopLossPips: number;
  takeProfitPips: number;
  riskPercent: number;
  spreadPips: number;
  slippagePips: number;
  maxDailyLossPercent: number;
  marketRegimeFilter: MarketRegimeFilter;
  status: BotStatus;
  lastBacktestReturnPct: number;
  lastBacktestDrawdownPct: number;
  lastBacktestWinRate: number;
  lastBacktestProfitFactor: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PaperTrade {
  id: string;
  ownerId: string;
  strategyName: string;
  pair: ForexPair;
  direction: Direction;
  lots: number;
  entryPrice: number;
  exitPrice: number;
  stopLoss: number;
  takeProfit: number;
  spreadCost: number;
  slippageCost: number;
  pnl: number;
  rMultiple: number;
  regime: MarketRegime;
  outcome: PaperOutcome;
  executedAt: string;
  createdAt?: unknown;
}

export interface PositionPreset {
  id: string;
  ownerId: string;
  name: string;
  pair: ForexPair;
  accountCurrency: AccountCurrency;
  accountBalance: number;
  riskPercent: number;
  stopLossPips: number;
  takeProfitPips: number;
  createdAt?: unknown;
}

export interface JournalEntry {
  id: string;
  ownerId: string;
  pair: ForexPair;
  direction: Direction;
  entryPrice: number;
  exitPrice: number;
  stopLossPrice: number;
  takeProfitPrice: number;
  lots: number;
  riskAmount: number;
  pnl: number;
  rMultiple: number;
  setupTag: string;
  session: MarketSession;
  notes: string;
  chartUrl: string;
  outcome: TradeOutcome;
  tradeDate: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NewsAlertPref {
  id: string;
  ownerId: string;
  eventCode: string;
  eventTitle: string;
  currency: NewsCurrency;
  minutesBefore: number;
  enabled: boolean;
  updatedAt?: unknown;
}

export interface EconomicEvent {
  eventCode: string;
  eventTitle: string;
  currency: NewsCurrency;
  impact: 'HIGH' | 'MEDIUM';
  forecast: string;
  previous: string;
  offsetMinutesFromNow: number;
  description: string;
  typicalPairImpact: string[];
}

export interface BacktestPoint {
  step: number;
  label: string;
  idealEquity: number;
  realisticEquity: number;
  drawdownPct: number;
  regime: MarketRegime;
}

export interface BacktestRegimeStats {
  regime: MarketRegime;
  trades: number;
  winRate: number;
  netPnl: number;
}

export interface BacktestResult {
  points: BacktestPoint[];
  totalTrades: number;
  idealReturnPct: number;
  realisticReturnPct: number;
  maxDrawdownPct: number;
  winRate: number;
  profitFactor: number;
  expectancyR: number;
  totalFrictionCost: number;
  killSwitchTriggers: number;
  overfittingRisk: 'LOW' | 'MODERATE' | 'HIGH';
  overfittingReasons: string[];
  regimeBreakdown: BacktestRegimeStats[];
  sampleTrades: Omit<PaperTrade, 'id' | 'ownerId' | 'createdAt'>[];
}
