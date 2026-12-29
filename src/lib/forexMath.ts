import type {
  AccountCurrency,
  BacktestPoint,
  BacktestRegimeStats,
  BacktestResult,
  BotStrategy,
  EconomicEvent,
  ForexPair,
  MarketRegime,
  PairSpec,
  PaperTrade,
} from '../types/trading';

export const CURRENCY_LIST: AccountCurrency[] = [
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'AUD',
  'CAD',
  'CHF',
  'KES',
];

export const CURRENCY_SYMBOLS: Record<AccountCurrency, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  JPY: '¥',
  AUD: 'A$',
  CAD: 'C$',
  CHF: 'Fr ',
  KES: 'KSh ',
};

// Reference FX rates: units of currency per 1 USD
export const USD_EXCHANGE_RATES: Record<AccountCurrency, number> = {
  USD: 1.0,
  EUR: 0.92,
  GBP: 0.79,
  JPY: 154.2,
  AUD: 1.53,
  CAD: 1.4,
  CHF: 0.89,
  KES: 129.5,
};

export const PAIR_SPECS: Record<ForexPair, PairSpec> = {
  'EUR/USD': {
    pair: 'EUR/USD',
    base: 'EUR',
    quote: 'USD',
    pipSize: 0.0001,
    decimals: 5,
    typicalSpreadPips: 1.1,
    contractSize: 100000,
    referencePrice: 1.0872,
    volatilityPips: 68,
  },
  'GBP/USD': {
    pair: 'GBP/USD',
    base: 'GBP',
    quote: 'USD',
    pipSize: 0.0001,
    decimals: 5,
    typicalSpreadPips: 1.4,
    contractSize: 100000,
    referencePrice: 1.2654,
    volatilityPips: 85,
  },
  'USD/JPY': {
    pair: 'USD/JPY',
    base: 'USD',
    quote: 'JPY',
    pipSize: 0.01,
    decimals: 3,
    typicalSpreadPips: 1.2,
    contractSize: 100000,
    referencePrice: 154.22,
    volatilityPips: 92,
  },
  'USD/CHF': {
    pair: 'USD/CHF',
    base: 'USD',
    quote: 'CHF',
    pipSize: 0.0001,
    decimals: 5,
    typicalSpreadPips: 1.5,
    contractSize: 100000,
    referencePrice: 0.8915,
    volatilityPips: 62,
  },
  'AUD/USD': {
    pair: 'AUD/USD',
    base: 'AUD',
    quote: 'USD',
    pipSize: 0.0001,
    decimals: 5,
    typicalSpreadPips: 1.3,
    contractSize: 100000,
    referencePrice: 0.6538,
    volatilityPips: 59,
  },
  'USD/CAD': {
    pair: 'USD/CAD',
    base: 'USD',
    quote: 'CAD',
    pipSize: 0.0001,
    decimals: 5,
    typicalSpreadPips: 1.6,
    contractSize: 100000,
    referencePrice: 1.3982,
    volatilityPips: 64,
  },
  'EUR/JPY': {
    pair: 'EUR/JPY',
    base: 'EUR',
    quote: 'JPY',
    pipSize: 0.01,
    decimals: 3,
    typicalSpreadPips: 1.8,
    contractSize: 100000,
    referencePrice: 167.64,
    volatilityPips: 105,
  },
  'GBP/JPY': {
    pair: 'GBP/JPY',
    base: 'GBP',
    quote: 'JPY',
    pipSize: 0.01,
    decimals: 3,
    typicalSpreadPips: 2.4,
    contractSize: 100000,
    referencePrice: 195.18,
    volatilityPips: 132,
  },
  'XAU/USD': {
    pair: 'XAU/USD',
    base: 'XAU',
    quote: 'USD',
    pipSize: 0.1,
    decimals: 2,
    typicalSpreadPips: 3.5,
    contractSize: 100,
    referencePrice: 3636.33,
    volatilityPips: 340,
  },
};

export const ALL_PAIRS: ForexPair[] = Object.keys(PAIR_SPECS) as ForexPair[];

export const ECONOMIC_EVENTS: EconomicEvent[] = [
  {
    eventCode: 'US_CPI',
    eventTitle: 'US CPI Inflation Report (YoY)',
    currency: 'USD',
    impact: 'HIGH',
    forecast: '2.7%',
    previous: '2.6%',
    offsetMinutesFromNow: 95,
    description: 'Primary US inflation release. Often triggers 50–120 pip spikes and widened spreads on USD pairs and gold.',
    typicalPairImpact: ['EUR/USD', 'GBP/USD', 'USD/JPY', 'XAU/USD'],
  },
  {
    eventCode: 'FED_RATE',
    eventTitle: 'FOMC Federal Funds Rate Decision',
    currency: 'USD',
    impact: 'HIGH',
    forecast: '4.50%',
    previous: '4.75%',
    offsetMinutesFromNow: 310,
    description: 'Federal Reserve interest rate decision and policy statement. Avoid automated breakout bots 15m before/after release.',
    typicalPairImpact: ['EUR/USD', 'USD/JPY', 'XAU/USD', 'USD/CAD'],
  },
  {
    eventCode: 'ECB_RATE',
    eventTitle: 'ECB Deposit Facility Rate',
    currency: 'EUR',
    impact: 'HIGH',
    forecast: '3.00%',
    previous: '3.25%',
    offsetMinutesFromNow: 540,
    description: 'European Central Bank rate announcement followed by press conference volatility across EUR crosses.',
    typicalPairImpact: ['EUR/USD', 'EUR/JPY'],
  },
  {
    eventCode: 'UK_CPI',
    eventTitle: 'UK CPI Inflation (YoY)',
    currency: 'GBP',
    impact: 'HIGH',
    forecast: '2.5%',
    previous: '2.3%',
    offsetMinutesFromNow: 780,
    description: 'UK consumer price inflation gauge watched closely by the Bank of England.',
    typicalPairImpact: ['GBP/USD', 'GBP/JPY'],
  },
  {
    eventCode: 'US_NFP',
    eventTitle: 'US Non-Farm Payrolls (NFP)',
    currency: 'USD',
    impact: 'HIGH',
    forecast: '185K',
    previous: '162K',
    offsetMinutesFromNow: 1240,
    description: 'Monthly US labor market report. Historically causes slippage and rapid whipsaws during the London–NY overlap.',
    typicalPairImpact: ['EUR/USD', 'GBP/USD', 'USD/JPY', 'XAU/USD'],
  },
  {
    eventCode: 'BOE_RATE',
    eventTitle: 'Bank of England Official Bank Rate',
    currency: 'GBP',
    impact: 'HIGH',
    forecast: '4.75%',
    previous: '4.75%',
    offsetMinutesFromNow: 1620,
    description: 'MPC rate vote split and policy outlook driving sterling momentum.',
    typicalPairImpact: ['GBP/USD', 'GBP/JPY'],
  },
  {
    eventCode: 'BOJ_RATE',
    eventTitle: 'Bank of Japan Policy Rate Statement',
    currency: 'JPY',
    impact: 'HIGH',
    forecast: '0.25%',
    previous: '0.25%',
    offsetMinutesFromNow: 2150,
    description: 'BoJ yield guidance and rate commentary; major catalyst for yen carry-trade unwinds.',
    typicalPairImpact: ['USD/JPY', 'EUR/JPY', 'GBP/JPY'],
  },
  {
    eventCode: 'AU_RATE',
    eventTitle: 'RBA Cash Rate Decision',
    currency: 'AUD',
    impact: 'MEDIUM',
    forecast: '4.35%',
    previous: '4.35%',
    offsetMinutesFromNow: 2740,
    description: 'Reserve Bank of Australia monetary policy statement impacting Asian-session liquidity.',
    typicalPairImpact: ['AUD/USD'],
  },
];

export function formatMoney(amount: number, currency: AccountCurrency = 'USD', signed = false): string {
  const sym = CURRENCY_SYMBOLS[currency] ?? '$';
  const abs = Math.abs(amount);
  const formatted =
    currency === 'JPY'
      ? Math.round(abs).toLocaleString('en-US')
      : abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (signed) {
    return `${amount < 0 ? '-' : amount > 0 ? '+' : ''}${sym}${formatted}`;
  }
  return `${amount < 0 ? '-' : ''}${sym}${formatted}`;
}

export function formatPrice(price: number, pair: ForexPair): string {
  const decimals = PAIR_SPECS[pair]?.decimals ?? 5;
  return price.toFixed(decimals);
}

export interface PositionCalcInput {
  pair: ForexPair;
  accountCurrency: AccountCurrency;
  accountBalance: number;
  riskPercent: number;
  stopLossPips: number;
  takeProfitPips: number;
  leverage: number;
}

export interface PositionCalcResult {
  riskAmountAccount: number;
  rewardAmountAccount: number;
  pipValuePerStandardLot: number;
  standardLots: number;
  miniLots: number;
  microLots: number;
  units: number;
  riskRewardRatio: number;
  breakevenWinRatePct: number;
  estimatedMarginAccount: number;
  marginUtilizationPct: number;
  spreadCostAtRecommendedLots: number;
}

export function calculatePositionSize(input: PositionCalcInput): PositionCalcResult {
  const spec = PAIR_SPECS[input.pair];
  const balance = Math.max(0, input.accountBalance);
  const riskPct = Math.max(0.01, input.riskPercent);
  const slPips = Math.max(0.5, input.stopLossPips);
  const tpPips = Math.max(0.5, input.takeProfitPips);
  const leverage = Math.max(1, input.leverage);

  const riskAmountAccount = balance * (riskPct / 100);

  // Value of 1 pip per 1 standard lot in QUOTE currency
  const pipValueInQuote = spec.pipSize * spec.contractSize;
  const quoteToUsd =
    spec.quote === 'USD' ? 1 : 1 / (USD_EXCHANGE_RATES[spec.quote as AccountCurrency] ?? 1);
  const usdToAccount = USD_EXCHANGE_RATES[input.accountCurrency] ?? 1;
  const pipValuePerStandardLot = pipValueInQuote * quoteToUsd * usdToAccount;

  const rawLots = pipValuePerStandardLot > 0 ? riskAmountAccount / (slPips * pipValuePerStandardLot) : 0;
  const standardLots = Math.max(0.01, Math.floor(rawLots * 100) / 100);
  const units = Math.round(standardLots * spec.contractSize);
  const miniLots = standardLots * 10;
  const microLots = standardLots * 100;

  const riskRewardRatio = tpPips / slPips;
  const rewardAmountAccount = riskAmountAccount * riskRewardRatio;
  const breakevenWinRatePct = (1 / (1 + riskRewardRatio)) * 100;

  // Approximate notional value in USD
  let notionalUsd = 0;
  if (spec.pair === 'XAU/USD') {
    notionalUsd = standardLots * spec.contractSize * spec.referencePrice;
  } else if (spec.base === 'USD') {
    notionalUsd = standardLots * spec.contractSize;
  } else if (spec.quote === 'USD') {
    notionalUsd = standardLots * spec.contractSize * spec.referencePrice;
  } else {
    const baseRate = USD_EXCHANGE_RATES[spec.base as AccountCurrency] ?? 1;
    notionalUsd = (standardLots * spec.contractSize) / baseRate;
  }
  const estimatedMarginAccount = (notionalUsd / leverage) * usdToAccount;
  const marginUtilizationPct = balance > 0 ? (estimatedMarginAccount / balance) * 100 : 0;
  const spreadCostAtRecommendedLots = spec.typicalSpreadPips * pipValuePerStandardLot * standardLots;

  return {
    riskAmountAccount,
    rewardAmountAccount,
    pipValuePerStandardLot,
    standardLots,
    miniLots,
    microLots,
    units,
    riskRewardRatio,
    breakevenWinRatePct,
    estimatedMarginAccount,
    marginUtilizationPct,
    spreadCostAtRecommendedLots,
  };
}

// Deterministic seeded PRNG so backtests are reproducible per parameter configuration
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStrategy(s: Pick<BotStrategy, 'pair' | 'timeframe' | 'strategyType' | 'fastPeriod' | 'slowPeriod' | 'rsiPeriod'>): number {
  const str = `${s.pair}|${s.timeframe}|${s.strategyType}|${s.fastPeriod}|${s.slowPeriod}|${s.rsiPeriod}`;
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function runStrategyBacktest(
  strategy: Pick<
    BotStrategy,
    | 'name'
    | 'pair'
    | 'timeframe'
    | 'strategyType'
    | 'fastPeriod'
    | 'slowPeriod'
    | 'rsiPeriod'
    | 'stopLossPips'
    | 'takeProfitPips'
    | 'riskPercent'
    | 'spreadPips'
    | 'slippagePips'
    | 'maxDailyLossPercent'
    | 'marketRegimeFilter'
  >,
  startingBalance = 10000,
  tradeCount = 120,
): BacktestResult {
  const spec = PAIR_SPECS[strategy.pair];
  const rand = mulberry32(hashStrategy(strategy));
  const rr = Math.max(0.25, strategy.takeProfitPips / Math.max(1, strategy.stopLossPips));
  const totalFrictionPips = Math.max(0, strategy.spreadPips + strategy.slippagePips);
  const frictionFractionOfRisk = totalFrictionPips / Math.max(1, strategy.stopLossPips);

  // Strategy baseline edge profile across market regimes
  const regimeEdge = (regime: MarketRegime): number => {
    switch (strategy.strategyType) {
      case 'EMA_CROSS':
        return regime === 'TRENDING' ? 0.14 : regime === 'RANGING' ? -0.09 : -0.04;
      case 'BREAKOUT_ATR':
        return regime === 'VOLATILE' ? 0.12 : regime === 'TRENDING' ? 0.11 : -0.11;
      case 'RSI_REVERSION':
        return regime === 'RANGING' ? 0.13 : regime === 'TRENDING' ? -0.1 : -0.05;
      case 'LONDON_OPEN':
        return regime === 'TRENDING' ? 0.09 : regime === 'VOLATILE' ? 0.08 : -0.07;
    }
  };

  // Parameter sanity penalty (extreme fast/slow ratios increase variance / overfit warning)
  const emaGap = strategy.slowPeriod - strategy.fastPeriod;
  const baseBreakevenWinProb = 1 / (1 + rr);

  let idealEquity = startingBalance;
  let realisticEquity = startingBalance;
  let peakRealistic = startingBalance;
  let maxDrawdownPct = 0;
  let wins = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let totalR = 0;
  let totalFrictionCost = 0;
  let killSwitchTriggers = 0;
  let executedTrades = 0;

  const regimeBuckets: Record<MarketRegime, { trades: number; wins: number; netPnl: number }> = {
    TRENDING: { trades: 0, wins: 0, netPnl: 0 },
    RANGING: { trades: 0, wins: 0, netPnl: 0 },
    VOLATILE: { trades: 0, wins: 0, netPnl: 0 },
  };

  const points: BacktestPoint[] = [
    {
      step: 0,
      label: 'Start',
      idealEquity: startingBalance,
      realisticEquity: startingBalance,
      drawdownPct: 0,
      regime: 'TRENDING',
    },
  ];

  const sampleTrades: Omit<PaperTrade, 'id' | 'ownerId' | 'createdAt'>[] = [];
  const startDate = new Date(Date.now() - tradeCount * 1000 * 60 * 60 * 12);

  for (let i = 1; i <= tradeCount; i++) {
    // Rotate regimes realistically across market phases
    const phaseRoll = (i + Math.floor(rand() * 5)) % 24;
    const regime: MarketRegime =
      phaseRoll < 9 ? 'TRENDING' : phaseRoll < 18 ? 'RANGING' : 'VOLATILE';

    // Apply regime filter
    if (
      (strategy.marketRegimeFilter === 'TRENDING' && regime === 'RANGING') ||
      (strategy.marketRegimeFilter === 'RANGING' && regime !== 'RANGING')
    ) {
      continue;
    }

    executedTrades++;
    const edge = regimeEdge(regime);
    const paramNoise = emaGap < 5 ? -0.05 : 0;
    const rawWinProb = Math.min(0.84, Math.max(0.18, baseBreakevenWinProb + edge * 0.48 + paramNoise));

    // Risk in dollars based on current equity (capped by daily kill switch)
    const idealRisk = idealEquity * (strategy.riskPercent / 100);
    const realRisk = realisticEquity * (strategy.riskPercent / 100);
    const isWin = rand() < rawWinProb;

    const idealR = isWin ? rr : -1;
    idealEquity = Math.max(startingBalance * 0.05, idealEquity + idealRisk * idealR);

    // Slippage spikes slightly more in volatile regimes
    const slippageMultiplier = regime === 'VOLATILE' ? 1.45 : regime === 'TRENDING' ? 1.1 : 0.9;
    const tradeFrictionR = frictionFractionOfRisk * slippageMultiplier;
    const spreadCost = realRisk * (strategy.spreadPips / Math.max(1, strategy.stopLossPips));
    const slippageCost = realRisk * ((strategy.slippagePips * slippageMultiplier) / Math.max(1, strategy.stopLossPips));
    const effectiveR = isWin ? rr - tradeFrictionR : -1 - tradeFrictionR;
    let tradePnl = realRisk * effectiveR;

    // Daily loss kill switch guard
    const maxLossDollars = realisticEquity * (strategy.maxDailyLossPercent / 100);
    if (tradePnl < -maxLossDollars) {
      tradePnl = -maxLossDollars;
      killSwitchTriggers++;
    }

    realisticEquity = Math.max(startingBalance * 0.05, realisticEquity + tradePnl);
    totalFrictionCost += spreadCost + slippageCost;
    totalR += effectiveR;

    if (tradePnl >= 0) {
      wins++;
      grossProfit += tradePnl;
      regimeBuckets[regime].wins++;
    } else {
      grossLoss += Math.abs(tradePnl);
    }
    regimeBuckets[regime].trades++;
    regimeBuckets[regime].netPnl += tradePnl;

    if (realisticEquity > peakRealistic) peakRealistic = realisticEquity;
    const drawdownPct = peakRealistic > 0 ? ((peakRealistic - realisticEquity) / peakRealistic) * 100 : 0;
    if (drawdownPct > maxDrawdownPct) maxDrawdownPct = drawdownPct;

    points.push({
      step: executedTrades,
      label: `T${executedTrades}`,
      idealEquity: Number(idealEquity.toFixed(2)),
      realisticEquity: Number(realisticEquity.toFixed(2)),
      drawdownPct: Number(drawdownPct.toFixed(2)),
      regime,
    });

    if (sampleTrades.length < 18) {
      const direction: 'BUY' | 'SELL' = rand() > 0.5 ? 'BUY' : 'SELL';
      const drift = (rand() - 0.5) * spec.volatilityPips * 0.4 * spec.pipSize;
      const entry = Number((spec.referencePrice + drift).toFixed(spec.decimals));
      const slDist = strategy.stopLossPips * spec.pipSize;
      const tpDist = strategy.takeProfitPips * spec.pipSize;
      const sl = Number((direction === 'BUY' ? entry - slDist : entry + slDist).toFixed(spec.decimals));
      const tp = Number((direction === 'BUY' ? entry + tpDist : entry - tpDist).toFixed(spec.decimals));
      const exit = Number(
        (direction === 'BUY'
          ? entry + (isWin ? tpDist - totalFrictionPips * spec.pipSize : -slDist - totalFrictionPips * spec.pipSize)
          : entry - (isWin ? tpDist - totalFrictionPips * spec.pipSize : -slDist - totalFrictionPips * spec.pipSize)
        ).toFixed(spec.decimals),
      );
      const pipVal = spec.pipSize * spec.contractSize * (spec.quote === 'USD' ? 1 : 1 / USD_EXCHANGE_RATES[spec.quote as AccountCurrency]);
      const lots = Math.max(0.01, Number((realRisk / Math.max(0.1, strategy.stopLossPips * pipVal)).toFixed(2)));
      const tDate = new Date(startDate.getTime() + i * 1000 * 60 * 60 * 12);

      sampleTrades.push({
        strategyName: strategy.name,
        pair: strategy.pair,
        direction,
        lots,
        entryPrice: entry,
        exitPrice: exit,
        stopLoss: sl,
        takeProfit: tp,
        spreadCost: Number(spreadCost.toFixed(2)),
        slippageCost: Number(slippageCost.toFixed(2)),
        pnl: Number(tradePnl.toFixed(2)),
        rMultiple: Number(effectiveR.toFixed(2)),
        regime,
        outcome: Math.abs(tradePnl) < 0.5 ? 'BREAKEVEN' : tradePnl > 0 ? 'WIN' : 'LOSS',
        executedAt: tDate.toISOString().slice(0, 16).replace('T', ' '),
      });
    }
  }

  const totalTrades = Math.max(1, executedTrades);
  const idealReturnPct = ((idealEquity - startingBalance) / startingBalance) * 100;
  const realisticReturnPct = ((realisticEquity - startingBalance) / startingBalance) * 100;
  const winRate = (wins / totalTrades) * 100;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 5.0 : 0;
  const expectancyR = totalR / totalTrades;

  const overfittingReasons: string[] = [];
  if (strategy.stopLossPips < totalFrictionPips * 4) {
    overfittingReasons.push('Tight stop-loss is less than 4× spread + slippage cost; live fills will erode edge rapidly.');
  }
  if (strategy.spreadPips + strategy.slippagePips < spec.typicalSpreadPips) {
    overfittingReasons.push(`Assumed friction (${(strategy.spreadPips + strategy.slippagePips).toFixed(1)} pips) is below typical ${strategy.pair} spread (${spec.typicalSpreadPips} pips).`);
  }
  if (strategy.riskPercent > 2.5) {
    overfittingReasons.push('Risk per trade exceeds 2.5%; losing streaks compound into severe drawdowns.');
  }
  if (strategy.slowPeriod - strategy.fastPeriod < 5) {
    overfittingReasons.push('Very narrow indicator gap increases whipsaw trades in sideways markets.');
  }
  if (idealReturnPct - realisticReturnPct > 18) {
    overfittingReasons.push('Large gap between zero-cost backtest and realistic execution signals friction sensitivity.');
  }

  const overfittingRisk: 'LOW' | 'MODERATE' | 'HIGH' =
    overfittingReasons.length >= 3 ? 'HIGH' : overfittingReasons.length >= 1 ? 'MODERATE' : 'LOW';

  const regimeBreakdown: BacktestRegimeStats[] = (['TRENDING', 'RANGING', 'VOLATILE'] as MarketRegime[]).map(
    (regime) => ({
      regime,
      trades: regimeBuckets[regime].trades,
      winRate: regimeBuckets[regime].trades > 0 ? Number(((regimeBuckets[regime].wins / regimeBuckets[regime].trades) * 100).toFixed(1)) : 0,
      netPnl: Number(regimeBuckets[regime].netPnl.toFixed(2)),
    }),
  );

  return {
    points,
    totalTrades: executedTrades,
    idealReturnPct: Number(idealReturnPct.toFixed(2)),
    realisticReturnPct: Number(realisticReturnPct.toFixed(2)),
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    winRate: Number(winRate.toFixed(1)),
    profitFactor: Number(Math.min(99, profitFactor).toFixed(2)),
    expectancyR: Number(expectancyR.toFixed(2)),
    totalFrictionCost: Number(totalFrictionCost.toFixed(2)),
    killSwitchTriggers,
    overfittingRisk,
    overfittingReasons,
    regimeBreakdown,
    sampleTrades: sampleTrades.reverse(),
  };
}

export function generatePaperTradeStep(
  strategy: BotStrategy,
  currentBalance: number,
): Omit<PaperTrade, 'id' | 'ownerId' | 'createdAt'> {
  const spec = PAIR_SPECS[strategy.pair];
  const rr = Math.max(0.25, strategy.takeProfitPips / Math.max(1, strategy.stopLossPips));
  const regimes: MarketRegime[] = ['TRENDING', 'RANGING', 'VOLATILE'];
  const regime = regimes[Math.floor(Math.random() * regimes.length)];

  const baseProb = 1 / (1 + rr);
  const edge =
    strategy.strategyType === 'EMA_CROSS'
      ? regime === 'TRENDING' ? 0.08 : -0.05
      : strategy.strategyType === 'RSI_REVERSION'
      ? regime === 'RANGING' ? 0.08 : -0.05
      : 0.03;

  const isWin = Math.random() < Math.min(0.8, Math.max(0.22, baseProb + edge));
  const direction: 'BUY' | 'SELL' = Math.random() > 0.5 ? 'BUY' : 'SELL';
  const realRisk = currentBalance * (strategy.riskPercent / 100);
  const frictionPips = strategy.spreadPips + strategy.slippagePips * (regime === 'VOLATILE' ? 1.4 : 1.0);
  const spreadCost = realRisk * (strategy.spreadPips / Math.max(1, strategy.stopLossPips));
  const slippageCost = realRisk * ((frictionPips - strategy.spreadPips) / Math.max(1, strategy.stopLossPips));
  const rMultiple = isWin
    ? rr - frictionPips / Math.max(1, strategy.stopLossPips)
    : -1 - frictionPips / Math.max(1, strategy.stopLossPips);

  const pnl = realRisk * rMultiple;
  const entry = Number(
    (spec.referencePrice + (Math.random() - 0.5) * spec.volatilityPips * 0.25 * spec.pipSize).toFixed(spec.decimals),
  );
  const slDist = strategy.stopLossPips * spec.pipSize;
  const tpDist = strategy.takeProfitPips * spec.pipSize;
  const stopLoss = Number((direction === 'BUY' ? entry - slDist : entry + slDist).toFixed(spec.decimals));
  const takeProfit = Number((direction === 'BUY' ? entry + tpDist : entry - tpDist).toFixed(spec.decimals));
  const exitPrice = Number(
    (direction === 'BUY'
      ? entry + (isWin ? tpDist - frictionPips * spec.pipSize : -slDist - frictionPips * spec.pipSize)
      : entry - (isWin ? tpDist - frictionPips * spec.pipSize : -slDist - frictionPips * spec.pipSize)
    ).toFixed(spec.decimals),
  );
  const pipVal =
    spec.pipSize *
    spec.contractSize *
    (spec.quote === 'USD' ? 1 : 1 / USD_EXCHANGE_RATES[spec.quote as AccountCurrency]);
  const lots = Math.max(0.01, Number((realRisk / Math.max(0.1, strategy.stopLossPips * pipVal)).toFixed(2)));

  return {
    strategyName: strategy.name,
    pair: strategy.pair,
    direction,
    lots,
    entryPrice: entry,
    exitPrice,
    stopLoss,
    takeProfit,
    spreadCost: Number(spreadCost.toFixed(2)),
    slippageCost: Number(slippageCost.toFixed(2)),
    pnl: Number(pnl.toFixed(2)),
    rMultiple: Number(rMultiple.toFixed(2)),
    regime,
    outcome: Math.abs(pnl) < 0.5 ? 'BREAKEVEN' : pnl > 0 ? 'WIN' : 'LOSS',
    executedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
  };
}

export function exportStrategyCode(
  strategy: BotStrategy,
  language: 'mql5' | 'pinescript' | 'python',
): string {
  const symbolClean = strategy.pair.replace('/', '');
  const pipFactor = strategy.pair.includes('JPY') ? '0.01' : strategy.pair === 'XAU/USD' ? '0.1' : '0.0001';

  if (language === 'pinescript') {
    return `//@version=5
strategy("${strategy.name}", overlay=true, initial_capital=10000, default_qty_type=strategy.percent_of_equity, default_qty_value=${strategy.riskPercent}, commission_type=strategy.commission.cash_per_order, commission_value=${strategy.spreadPips})

// Aitken Trade Export — ${strategy.pair} (${strategy.timeframe})
// Always forward-test on a demo account before risking live capital.
fastLen = input.int(${strategy.fastPeriod}, "Fast Period")
slowLen = input.int(${strategy.slowPeriod}, "Slow Period")
rsiLen  = input.int(${strategy.rsiPeriod}, "RSI Period")
slPips  = input.float(${strategy.stopLossPips}, "Stop Loss (pips)")
tpPips  = input.float(${strategy.takeProfitPips}, "Take Profit (pips)")
pipSize = ${pipFactor}

fastEma = ta.ema(close, fastLen)
slowEma = ta.ema(close, slowLen)
rsiVal  = ta.rsi(close, rsiLen)

longSignal  = ${
      strategy.strategyType === 'RSI_REVERSION'
        ? 'ta.crossover(rsiVal, 30)'
        : strategy.strategyType === 'BREAKOUT_ATR'
        ? 'close > ta.highest(high[1], fastLen)'
        : strategy.strategyType === 'LONDON_OPEN'
        ? 'not na(time(timeframe.period, "0800-1100:23456")) and fastEma > slowEma'
        : 'ta.crossover(fastEma, slowEma)'
    }
shortSignal = ${
      strategy.strategyType === 'RSI_REVERSION'
        ? 'ta.crossunder(rsiVal, 70)'
        : strategy.strategyType === 'BREAKOUT_ATR'
        ? 'close < ta.lowest(low[1], fastLen)'
        : strategy.strategyType === 'LONDON_OPEN'
        ? 'not na(time(timeframe.period, "0800-1100:23456")) and fastEma < slowEma'
        : 'ta.crossunder(fastEma, slowEma)'
    }

if (longSignal)
    strategy.entry("Long", strategy.long)
    strategy.exit("Long Exit", "Long", stop=close - slPips * pipSize, limit=close + tpPips * pipSize)

if (shortSignal)
    strategy.entry("Short", strategy.short)
    strategy.exit("Short Exit", "Short", stop=close + slPips * pipSize, limit=close - tpPips * pipSize)

plot(fastEma, color=color.new(color.blue, 0), title="Fast EMA")
plot(slowEma, color=color.new(color.orange, 0), title="Slow EMA")`;
  }

  if (language === 'mql5') {
    return `//+------------------------------------------------------------------+
//| ${strategy.name} — Aitken Trade MT5 Expert Advisor                  |
//| Pair: ${strategy.pair} | TF: ${strategy.timeframe} | Mode: ${strategy.strategyType}
//| IMPORTANT: Run in Strategy Tester & Demo Account for months.     |
//+------------------------------------------------------------------+
#include <Trade/Trade.mqh>
CTrade trade;

input double RiskPercent      = ${strategy.riskPercent};
input double StopLossPips     = ${strategy.stopLossPips};
input double TakeProfitPips   = ${strategy.takeProfitPips};
input double MaxDailyLossPct  = ${strategy.maxDailyLossPercent};
input double MaxSpreadPips    = ${(strategy.spreadPips + 0.5).toFixed(1)};
input int    FastPeriod       = ${strategy.fastPeriod};
input int    SlowPeriod       = ${strategy.slowPeriod};
input int    RsiPeriod        = ${strategy.rsiPeriod};

int fastHandle, slowHandle, rsiHandle;
double dayStartEquity;

int OnInit() {
  fastHandle = iMA(_Symbol, _Period, FastPeriod, 0, MODE_EMA, PRICE_CLOSE);
  slowHandle = iMA(_Symbol, _Period, SlowPeriod, 0, MODE_EMA, PRICE_CLOSE);
  rsiHandle  = iRSI(_Symbol, _Period, RsiPeriod, PRICE_CLOSE);
  dayStartEquity = AccountInfoDouble(ACCOUNT_EQUITY);
  return (INIT_SUCCEEDED);
}

double CalcLots(double slPips) {
  double riskMoney = AccountInfoDouble(ACCOUNT_BALANCE) * (RiskPercent / 100.0);
  double tickVal   = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_VALUE);
  double pipSize   = ${pipFactor};
  double point     = SymbolInfoDouble(_Symbol, SYMBOL_POINT);
  double rawLots   = riskMoney / (slPips * (pipSize / point) * tickVal);
  double step      = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);
  return MathMax(SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN), MathFloor(rawLots / step) * step);
}

void OnTick() {
  // Daily loss kill switch
  double equity = AccountInfoDouble(ACCOUNT_EQUITY);
  if ((dayStartEquity - equity) / dayStartEquity * 100.0 >= MaxDailyLossPct) return;

  // Spread filter guard
  double spreadPips = (SymbolInfoDouble(_Symbol, SYMBOL_ASK) - SymbolInfoDouble(_Symbol, SYMBOL_BID)) / ${pipFactor};
  if (spreadPips > MaxSpreadPips || PositionsTotal() > 0) return;

  double fast[2], slow[2], rsi[2];
  if (CopyBuffer(fastHandle, 0, 1, 2, fast) < 2) return;
  if (CopyBuffer(slowHandle, 0, 1, 2, slow) < 2) return;
  if (CopyBuffer(rsiHandle, 0, 1, 2, rsi) < 2) return;

  double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
  double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
  double lots = CalcLots(StopLossPips);
  double slDist = StopLossPips * ${pipFactor};
  double tpDist = TakeProfitPips * ${pipFactor};

  if (fast[1] <= slow[1] && fast[0] > slow[0]) {
    trade.Buy(lots, "${symbolClean}", ask, ask - slDist, ask + tpDist, "Aitken Trade Buy");
  } else if (fast[1] >= slow[1] && fast[0] < slow[0]) {
    trade.Sell(lots, "${symbolClean}", bid, bid + slDist, bid - tpDist, "Aitken Trade Sell");
  }
}`;
  }

  return `# ${strategy.name} — Aitken Trade Python Strategy Runner
# Pair: ${strategy.pair} | Timeframe: ${strategy.timeframe} | Rule: ${strategy.strategyType}
# Always test on a broker DEMO account with live spreads & slippage first.

import pandas as pd

CONFIG = {
    "pair": "${strategy.pair}",
    "timeframe": "${strategy.timeframe}",
    "strategy_type": "${strategy.strategyType}",
    "fast_period": ${strategy.fastPeriod},
    "slow_period": ${strategy.slowPeriod},
    "rsi_period": ${strategy.rsiPeriod},
    "stop_loss_pips": ${strategy.stopLossPips},
    "take_profit_pips": ${strategy.takeProfitPips},
    "risk_percent": ${strategy.riskPercent},
    "max_spread_pips": ${(strategy.spreadPips + 0.5).toFixed(1)},
    "max_daily_loss_pct": ${strategy.maxDailyLossPercent},
    "regime_filter": "${strategy.marketRegimeFilter}",
    "pip_size": ${pipFactor},
}

def calc_position_size(balance: float, sl_pips: float, pip_value_per_lot: float) -> float:
    risk_amount = balance * (CONFIG["risk_percent"] / 100.0)
    raw_lots = risk_amount / max(1e-6, sl_pips * pip_value_per_lot)
    return max(0.01, round(raw_lots, 2))

def generate_signal(df: pd.DataFrame, current_spread_pips: float) -> str:
    if current_spread_pips > CONFIG["max_spread_pips"]:
        return "HOLD"

    fast = df["close"].ewm(span=CONFIG["fast_period"]).mean()
    slow = df["close"].ewm(span=CONFIG["slow_period"]).mean()

    if len(df) < CONFIG["slow_period"] + 2:
        return "HOLD"

    if fast.iloc[-2] <= slow.iloc[-2] and fast.iloc[-1] > slow.iloc[-1]:
        return "BUY"
    if fast.iloc[-2] >= slow.iloc[-2] and fast.iloc[-1] < slow.iloc[-1]:
        return "SELL"
    return "HOLD"

def daily_kill_switch_hit(start_equity: float, current_equity: float) -> bool:
    drawdown_pct = ((start_equity - current_equity) / max(1e-6, start_equity)) * 100.0
    return drawdown_pct >= CONFIG["max_daily_loss_pct"]
`;
}

export interface SessionInfo {
  id: 'SYDNEY' | 'TOKYO' | 'LONDON' | 'NEW_YORK';
  name: string;
  city: string;
  openUtcHour: number;
  closeUtcHour: number;
  majorPairs: string;
  timezone: string;
}

export const FOREX_SESSIONS: SessionInfo[] = [
  {
    id: 'SYDNEY',
    name: 'Sydney',
    city: 'Sydney',
    openUtcHour: 22,
    closeUtcHour: 7,
    majorPairs: 'AUD/USD, NZD/USD',
    timezone: 'Australia/Sydney',
  },
  {
    id: 'TOKYO',
    name: 'Tokyo',
    city: 'Tokyo',
    openUtcHour: 0,
    closeUtcHour: 9,
    majorPairs: 'USD/JPY, EUR/JPY, GBP/JPY',
    timezone: 'Asia/Tokyo',
  },
  {
    id: 'LONDON',
    name: 'London',
    city: 'London',
    openUtcHour: 8,
    closeUtcHour: 17,
    majorPairs: 'EUR/USD, GBP/USD, EUR/GBP',
    timezone: 'Europe/London',
  },
  {
    id: 'NEW_YORK',
    name: 'New York',
    city: 'New York',
    openUtcHour: 13,
    closeUtcHour: 22,
    majorPairs: 'EUR/USD, USD/CAD, XAU/USD',
    timezone: 'America/New_York',
  },
];

export function isSessionOpen(session: SessionInfo, utcHourDecimal: number): boolean {
  if (session.openUtcHour < session.closeUtcHour) {
    return utcHourDecimal >= session.openUtcHour && utcHourDecimal < session.closeUtcHour;
  }
  return utcHourDecimal >= session.openUtcHour || utcHourDecimal < session.closeUtcHour;
}
