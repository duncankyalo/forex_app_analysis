import type { AccountCurrency, EconomicEvent, ForexPair, HorizonAllocation, JournalEntry } from '../types/trading';
import {
  ECONOMIC_EVENTS,
  PAIR_SPECS,
  calculatePositionSize,
} from './forexMath';
import {
  QUANT_PAIRS,
  type MultiPairDataset,
  fitVar1Model,
  generateQuantDataset,
  runBayesianEdgeAnalysis,
  runFourierDecomposition,
  runKurtosisQualityControl,
  runTaylorSeriesAnalysis,
  trainInBrowserClassifier,
} from './quantEngine';

export interface SignalVote {
  model: string;
  vote: 'BUY' | 'SELL' | 'WAIT';
  detail: string;
}

export interface CombinedSignalAlert {
  pair: ForexPair;
  action: 'BUY' | 'SELL' | 'WAIT';
  buyVotes: number;
  sellVotes: number;
  totalVotes: number;
  headline: string;
  reason: string;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  suggestedLots: number;
  riskAmount: number;
  newsPaused: boolean;
  newsWarning: string | null;
  votes: SignalVote[];
  generatedAt: string;
  dataSource: 'LIVE' | 'SAMPLE';
  dataUpdatedAt: string;
}

export function computeCombinedSignalAlert(
  pair: ForexPair,
  balance: number,
  currency: AccountCurrency,
  riskPercent: number,
  journalEntries: JournalEntry[],
  seedOffset = 42,
  liveDataset?: MultiPairDataset | null,
  liveEvents?: EconomicEvent[] | null,
  liveUpdatedAt?: string,
): CombinedSignalAlert {
  const usingLivePrices = Boolean(
    liveDataset && liveDataset.prices[pair]?.length && liveDataset.returns[pair]?.length,
  );
  const dataset = usingLivePrices ? liveDataset! : generateQuantDataset(180, seedOffset);
  const eventsList = liveEvents && liveEvents.length > 0 ? liveEvents : ECONOMIC_EVENTS;
  const spec = PAIR_SPECS[pair];
  const prices = dataset.prices[pair];
  const currentPrice = prices[prices.length - 1];

  const qc = runKurtosisQualityControl(dataset.returns[pair], 2.6);
  const ml = trainInBrowserClassifier(qc.cleanedReturns);
  const fourier = runFourierDecomposition(prices, dataset.labels, 5);
  const taylor = runTaylorSeriesAnalysis(prices, spec.decimals);
  const others = QUANT_PAIRS.filter((p) => p !== pair && dataset.returns[p]?.length);
  const varModel = fitVar1Model([pair, others[0], others[1]], dataset.returns);

  const wins = journalEntries.filter((e) => e.outcome === 'WIN').length;
  const losses = journalEntries.filter((e) => e.outcome === 'LOSS').length;
  const bayes = runBayesianEdgeAnalysis(45, 12, wins, losses, 2.0);

  // Check if any high-impact news affecting this pair's currencies is within 120 minutes (and not already >30m old)
  const base = spec.base;
  const quote = spec.quote;
  const upcomingRiskEvent = eventsList.find(
    (ev) =>
      ev.impact === 'HIGH' &&
      ev.offsetMinutesFromNow >= -30 &&
      ev.offsetMinutesFromNow <= 120 &&
      (ev.currency === base || ev.currency === quote || ev.typicalPairImpact.includes(pair)),
  );

  const votes: SignalVote[] = [
    {
      model: 'ML Classifier',
      vote: ml.signal === 'BUY' ? 'BUY' : ml.signal === 'SELL' ? 'SELL' : 'WAIT',
      detail: `${ml.nextUpProbPct}% up prob (${ml.testAccuracyPct}% OOS acc)`,
    },
    {
      model: 'Fourier Cycle',
      vote: fourier.nextCycleBias === 'Bullish' ? 'BUY' : fourier.nextCycleBias === 'Bearish' ? 'SELL' : 'WAIT',
      detail: `${fourier.dominantPeriod}-bar cycle · ${fourier.nextCycleBias}`,
    },
    {
      model: 'Taylor Slope',
      vote: taylor.velocity > 0 ? 'BUY' : taylor.velocity < 0 ? 'SELL' : 'WAIT',
      detail: taylor.velocity >= 0 ? 'Positive velocity' : 'Negative velocity',
    },
    {
      model: 'VAR(1) Spillover',
      vote: varModel.nextStepReturnPct[0] > 0.008 ? 'BUY' : varModel.nextStepReturnPct[0] < -0.008 ? 'SELL' : 'WAIT',
      detail: `${varModel.nextStepReturnPct[0] >= 0 ? '+' : ''}${varModel.nextStepReturnPct[0].toFixed(3)}% lag forecast`,
    },
    {
      model: 'Kurtosis QC',
      vote: qc.signalQualityLabel === 'Stable' ? (ml.nextUpProbPct >= 50 ? 'BUY' : 'SELL') : 'WAIT',
      detail: `${qc.signalQualityLabel} (${qc.outliersRemoved} outliers clipped)`,
    },
    {
      model: 'Bayesian Edge',
      vote: bayes.probBeatsBreakevenPct >= 55 ? (ml.nextUpProbPct >= 50 ? 'BUY' : 'SELL') : 'WAIT',
      detail: `${bayes.probBeatsBreakevenPct}% chance edge > BE`,
    },
  ];

  const buyVotes = votes.filter((v) => v.vote === 'BUY').length;
  const sellVotes = votes.filter((v) => v.vote === 'SELL').length;
  const newsPaused = Boolean(upcomingRiskEvent);

  let action: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  if (!newsPaused) {
    if (buyVotes >= 4 && buyVotes >= sellVotes + 2) action = 'BUY';
    else if (sellVotes >= 4 && sellVotes >= buyVotes + 2) action = 'SELL';
  }

  const slPips = pair === 'XAU/USD' ? 45 : pair.includes('JPY') ? 24 : 18;
  const tpPips = Math.round(slPips * 2.1);
  const pos = calculatePositionSize({
    pair,
    accountCurrency: currency,
    accountBalance: balance,
    riskPercent,
    stopLossPips: slPips,
    takeProfitPips: tpPips,
    leverage: 50,
  });

  const slDist = slPips * spec.pipSize;
  const tpDist = tpPips * spec.pipSize;
  const stopLoss = Number(
    (action === 'SELL' ? currentPrice + slDist : currentPrice - slDist).toFixed(spec.decimals),
  );
  const takeProfit = Number(
    (action === 'SELL' ? currentPrice - tpDist : currentPrice + tpDist).toFixed(spec.decimals),
  );

  let headline = `WAIT on ${pair} — signals are mixed`;
  let reason = `${buyVotes} bullish vs ${sellVotes} bearish across 6 models. Staying flat avoids low-conviction entries.`;

  if (newsPaused && upcomingRiskEvent) {
    headline = `PAUSE ${pair} — ${upcomingRiskEvent.eventTitle} in ${Math.max(0, upcomingRiskEvent.offsetMinutesFromNow)}m`;
    reason = 'High-impact news causes widened spreads and slippage. Wait for volatility to settle before entering.';
  } else if (action === 'BUY') {
    headline = `BUY alert ready for ${pair} (${buyVotes}/6 models aligned)`;
    reason = 'Statistical, cycle, and ML signals lean upward. Confirm manually in your broker app (demo first).';
  } else if (action === 'SELL') {
    headline = `SELL alert ready for ${pair} (${sellVotes}/6 models aligned)`;
    reason = 'Statistical, cycle, and ML signals lean downward. Confirm manually in your broker app (demo first).';
  }

  return {
    pair,
    action,
    buyVotes,
    sellVotes,
    totalVotes: votes.length,
    headline,
    reason,
    entryPrice: currentPrice,
    stopLoss,
    takeProfit,
    suggestedLots: pos.standardLots,
    riskAmount: Number(pos.riskAmountAccount.toFixed(2)),
    newsPaused,
    newsWarning: upcomingRiskEvent
      ? `${upcomingRiskEvent.eventTitle} (${upcomingRiskEvent.currency}) in ${Math.max(0, upcomingRiskEvent.offsetMinutesFromNow)}m`
      : null,
    votes,
    generatedAt: new Date().toISOString().slice(11, 19) + ' UTC',
    dataSource: usingLivePrices ? 'LIVE' : 'SAMPLE',
    dataUpdatedAt: usingLivePrices && liveUpdatedAt ? liveUpdatedAt : new Date().toISOString(),
  };
}

export function computeHorizonTradeAllocations(
  signal: CombinedSignalAlert,
  balance: number,
  riskPercent: number,
): HorizonAllocation[] {
  const safeBalance = Math.max(0, Number.isFinite(balance) ? balance : 0);
  const baseRiskPct = Math.min(5, Math.max(0.25, Number.isFinite(riskPercent) ? riskPercent : 1));
  const alignmentVotes = Math.max(signal.buyVotes, signal.sellVotes);
  const aligned = signal.action === 'BUY' || signal.action === 'SELL';
  const confidenceFactor = signal.newsPaused ? 0 : aligned ? Math.min(1, alignmentVotes / 6 + 0.15) : 0;

  const baseStatus: HorizonAllocation['status'] = signal.newsPaused
    ? 'PAUSED'
    : aligned
      ? 'READY'
      : 'WAIT';

  const makeItem = (
    id: HorizonAllocation['id'],
    label: string,
    timeframeHint: string,
    perTradeMult: number,
    periodCapPct: number,
    maxTrades: number,
    lotScale: number,
    overrideReady?: boolean,
  ): HorizonAllocation => {
    const activeFactor = overrideReady ? 1 : confidenceFactor;
    const rawTradeRisk = safeBalance * ((baseRiskPct * perTradeMult) / 100);
    const tradeRiskAmount = Number((rawTradeRisk * activeFactor).toFixed(2));
    const maxPeriodRiskAmount = Number((safeBalance * (periodCapPct / 100)).toFixed(2));
    const reserveSafeAmount = Number(Math.max(0, safeBalance - maxPeriodRiskAmount).toFixed(2));
    const suggestedLots =
      activeFactor > 0 ? Number((signal.suggestedLots * lotScale * activeFactor).toFixed(2)) : 0;

    let status: HorizonAllocation['status'] = baseStatus;
    if (overrideReady && safeBalance > 0) status = 'READY';

    let guidance = '';
    if (id === 'minutes') {
      guidance = signal.newsPaused
        ? 'High-impact news is close. Risk 0 until spreads normalize.'
        : !aligned
          ? 'Mixed votes right now. Hold cash and wait for 4/6 alignment.'
          : 'Half-size scalp risk cap to absorb spread and slippage noise.';
    } else if (id === 'hours') {
      guidance = signal.newsPaused
        ? 'Stay flat through the event window; daily budget stays preserved.'
        : !aligned
          ? `Wait for signal confirmation before using up to ${periodCapPct.toFixed(1)}% daily cap.`
          : `Single aligned ${signal.action} idea using ${signal.suggestedLots.toFixed(2)} lots with hard SL.`;
    } else if (id === 'weeks') {
      guidance = `Cap total weekly drawdown at ${periodCapPct.toFixed(1)}% across up to ${maxTrades} quality setups.`;
    } else {
      guidance = `Keep at least ${Math.round((reserveSafeAmount / Math.max(1, safeBalance)) * 100)}% untouched as margin reserve across the quarter.`;
    }

    return {
      id,
      label,
      timeframeHint,
      status,
      tradeRiskAmount,
      maxPeriodRiskAmount,
      reserveSafeAmount,
      suggestedLots,
      maxTrades,
      guidance,
    };
  };

  return [
    makeItem('minutes', 'Next Minutes', 'M5–M15 scalp window', 0.5, Math.min(2, baseRiskPct), 1, 0.5),
    makeItem('hours', 'Next Hours', 'H1–H4 intraday session', 1.0, Math.min(4, baseRiskPct * 2), 2, 1.0),
    makeItem('weeks', 'Next Weeks', '1–4 week swing budget', 0.85, Math.min(8, baseRiskPct * 4), 6, 0.85, true),
    makeItem('months', 'Next Months', '1–3 month capital cap', 1.0, Math.min(12, baseRiskPct * 6), 16, 0.75, true),
  ];
}

export function buildSmsAlertText(
  signal: CombinedSignalAlert,
  plannedRiskFormatted: string,
): string {
  const header = `Aitken Trade | ${signal.action} ${signal.pair}`;
  if (signal.newsPaused && signal.newsWarning) {
    return `${header}\nPAUSE: ${signal.newsWarning}. Stay flat until volatility clears.\n${signal.generatedAt}`;
  }
  return `${header} (${signal.buyVotes}B/${signal.sellVotes}S)\nRef: ${signal.entryPrice} | SL: ${signal.stopLoss} | TP: ${signal.takeProfit}\nSuggested: ${signal.suggestedLots.toFixed(2)} lots | Risk cap: ${plannedRiskFormatted}\nConfirm manually in your broker (demo first).`;
}
