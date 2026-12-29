import type { ScalpBar } from './liveMarket';

export interface GbdtResult {
  probUp: number; // 0..100
  oosAccuracyPct: number; // strict walk-forward out-of-sample accuracy
  oosSamples: number;
  oosWins: number;
  topFeature: string;
  treesCount: number;
  vote: 'BUY' | 'SELL' | 'WAIT';
  detail: string;
}

export interface HmmRegimeResult {
  regime: 'BULL' | 'BEAR' | 'CHOP';
  bullProb: number; // 0..100
  bearProb: number; // 0..100
  chopProb: number; // 0..100
  streakBars: number;
  vote: 'BUY' | 'SELL' | 'WAIT';
  detail: string;
}

export interface GarchResult {
  alpha: number;
  beta: number;
  persistence: number; // alpha + beta
  forecastVolBps: number; // 1-step conditional std in basis points
  longRunVolBps: number;
  volRatio: number; // forecast / long-run
  volPercentile: number; // 0..100
  sizeMultiplier: number; // 0.35x .. 1.35x recommended position size scalar
  regime: 'CALM' | 'NORMAL' | 'ELEVATED' | 'EXTREME';
  recommendedSlPips: number;
  blocked: boolean;
  detail: string;
}

export interface OrderFlowProxyResult {
  netImbalance: number; // -100..+100 (% proxy buy/sell pressure)
  deltaSlope: number; // signed short-term cumulative delta change
  wickBias: number; // positive = lower-wick buying absorption, negative = upper-wick selling
  pressureLabel: 'BUYERS' | 'SELLERS' | 'BALANCED';
  vote: 'BUY' | 'SELL' | 'WAIT';
  detail: string;
}

export interface AdvancedQuantBundle {
  gbdt: GbdtResult;
  hmm: HmmRegimeResult;
  garch: GarchResult;
  ofi: OrderFlowProxyResult;
}

interface Stump {
  featureIdx: number;
  threshold: number;
  leftWeight: number;
  rightWeight: number;
}

const FEATURE_NAMES = [
  '1-Bar Return',
  '3-Bar Momentum',
  'EMA Spread',
  'RSI(7) Stretch',
  'Z-Score(20)',
  'Body Pressure',
] as const;

function sigmoid(x: number): number {
  const clamped = Math.max(-18, Math.min(18, x));
  return 1 / (1 + Math.exp(-clamped));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
}

function fitStumpSecondOrder(
  features: number[][],
  gradients: number[],
  hessians: number[],
  indices: number[],
  lambda: number,
): { stump: Stump; gain: number } {
  const numFeatures = FEATURE_NAMES.length;
  let totalG = 0;
  let totalH = 0;
  for (const idx of indices) {
    totalG += gradients[idx];
    totalH += hessians[idx];
  }
  const baseScore = (totalG * totalG) / (totalH + lambda);

  let bestGain = -Infinity;
  let bestStump: Stump = { featureIdx: 0, threshold: 0, leftWeight: 0, rightWeight: 0 };

  const quantiles = [0.2, 0.35, 0.5, 0.65, 0.8];

  for (let f = 0; f < numFeatures; f++) {
    const colVals = indices.map((idx) => features[idx][f]).sort((a, b) => a - b);
    if (colVals.length < 6) continue;

    for (const q of quantiles) {
      const qIdx = Math.min(colVals.length - 2, Math.max(0, Math.floor(colVals.length * q)));
      const threshold = colVals[qIdx];

      let gL = 0;
      let hL = 0;
      let countL = 0;
      for (const idx of indices) {
        if (features[idx][f] <= threshold) {
          gL += gradients[idx];
          hL += hessians[idx];
          countL++;
        }
      }
      const countR = indices.length - countL;
      if (countL < 3 || countR < 3) continue;

      const gR = totalG - gL;
      const hR = totalH - hL;
      const gain =
        0.5 *
        ((gL * gL) / (hL + lambda) + (gR * gR) / (hR + lambda) - baseScore);

      if (gain > bestGain) {
        bestGain = gain;
        bestStump = {
          featureIdx: f,
          threshold,
          leftWeight: -gL / (hL + lambda),
          rightWeight: -gR / (hR + lambda),
        };
      }
    }
  }

  return { stump: bestStump, gain: Math.max(0, bestGain) };
}

function trainBoostedStumps(
  features: number[][],
  labels: number[],
  trainIndices: number[],
  rounds = 10,
  learningRate = 0.3,
  lambda = 2.0,
): { baseLogit: number; stumps: Stump[]; featureGain: number[] } {
  const featureGain = new Array<number>(FEATURE_NAMES.length).fill(0);
  if (trainIndices.length < 12) {
    return { baseLogit: 0, stumps: [], featureGain };
  }

  let pos = 0;
  for (const idx of trainIndices) pos += labels[idx];
  const baseProb = Math.min(0.85, Math.max(0.15, pos / trainIndices.length));
  const baseLogit = Math.log(baseProb / (1 - baseProb));

  const preds = new Map<number, number>();
  for (const idx of trainIndices) preds.set(idx, baseLogit);

  const stumps: Stump[] = [];
  for (let r = 0; r < rounds; r++) {
    const gradients = new Array<number>(features.length).fill(0);
    const hessians = new Array<number>(features.length).fill(0);
    for (const idx of trainIndices) {
      const p = sigmoid(preds.get(idx) ?? baseLogit);
      gradients[idx] = p - labels[idx];
      hessians[idx] = Math.max(1e-4, p * (1 - p));
    }
    const { stump, gain } = fitStumpSecondOrder(features, gradients, hessians, trainIndices, lambda);
    if (gain <= 1e-4) break;
    stumps.push(stump);
    featureGain[stump.featureIdx] += gain;
    for (const idx of trainIndices) {
      const leaf = features[idx][stump.featureIdx] <= stump.threshold ? stump.leftWeight : stump.rightWeight;
      preds.set(idx, (preds.get(idx) ?? baseLogit) + learningRate * leaf);
    }
  }

  return { baseLogit, stumps, featureGain };
}

function predictBoostedStumps(
  model: { baseLogit: number; stumps: Stump[] },
  feat: number[],
  learningRate = 0.3,
): number {
  let logit = model.baseLogit;
  for (const s of model.stumps) {
    logit += learningRate * (feat[s.featureIdx] <= s.threshold ? s.leftWeight : s.rightWeight);
  }
  return sigmoid(logit);
}

/**
 * 1. Walk-Forward Gradient Boosted Trees (XGBoost/LightGBM-style 2nd-order log-loss stumps)
 * Strictly causal: each validation bar only trains on bars whose future horizon has already closed.
 */
export function runWalkForwardGBDT(
  bars: ScalpBar[],
  emaFast: number[],
  emaSlow: number[],
  rsi: number[],
  horizonBars = 3,
): GbdtResult {
  const n = bars.length;
  const closes = bars.map((b) => b.c);
  if (n < 45) {
    return {
      probUp: 50,
      oosAccuracyPct: 0,
      oosSamples: 0,
      oosWins: 0,
      topFeature: 'Insufficient data',
      treesCount: 0,
      vote: 'WAIT',
      detail: 'Need 45+ bars for walk-forward training',
    };
  }

  // Causal rolling ATR & return std
  const returns = new Array<number>(n).fill(0);
  const atr = new Array<number>(n).fill(0);
  for (let i = 1; i < n; i++) {
    returns[i] = closes[i - 1] > 0 ? Math.log(closes[i] / closes[i - 1]) : 0;
    const tr = Math.max(
      bars[i].h - bars[i].l,
      Math.abs(bars[i].h - closes[i - 1]),
      Math.abs(bars[i].l - closes[i - 1]),
    );
    const start = Math.max(1, i - 9);
    atr[i] = i === 1 ? tr : (atr[i - 1] * Math.min(9, i - start) + tr) / (Math.min(9, i - start) + 1);
  }

  const features: number[][] = [];
  const labels = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    const curAtr = Math.max(atr[i], closes[i] * 0.0001);
    const stdSlice = returns.slice(Math.max(1, i - 19), i + 1);
    const meanR = stdSlice.length ? stdSlice.reduce((a, b) => a + b, 0) / stdSlice.length : 0;
    const varR = stdSlice.length
      ? stdSlice.reduce((a, b) => a + (b - meanR) ** 2, 0) / stdSlice.length
      : 1e-8;
    const stdR = Math.max(Math.sqrt(varR), 1e-6);

    const zStart = Math.max(0, i - 19);
    const zSlice = closes.slice(zStart, i + 1);
    const zMean = zSlice.reduce((a, b) => a + b, 0) / zSlice.length;
    const zStd = Math.max(Math.sqrt(zSlice.reduce((a, b) => a + (b - zMean) ** 2, 0) / zSlice.length), 1e-9);

    const range = Math.max(bars[i].h - bars[i].l, curAtr * 0.15);
    const prev3 = Math.max(0, i - 3);

    features.push([
      returns[i] / stdR,
      (closes[i] - closes[prev3]) / (curAtr * Math.sqrt(3)),
      (emaFast[i] - emaSlow[i]) / curAtr,
      (rsi[i] - 50) / 20,
      (closes[i] - zMean) / zStd,
      (closes[i] - bars[i].o) / range,
    ]);

    if (i + horizonBars < n) {
      labels[i] = closes[i + horizonBars] > closes[i] ? 1 : 0;
    }
  }

  // Walk-forward OOS evaluation on last ~18 completed target bars (stride 2 for speed & independence)
  const lastLabeledIdx = n - 1 - horizonBars;
  const oosStart = Math.max(30, lastLabeledIdx - 34);
  const windowSize = Math.min(108, Math.max(60, Math.floor(n * 0.6)));
  let oosSamples = 0;
  let oosWins = 0;
  let totalOosChecked = 0;
  let totalOosCorrect = 0;

  for (let t = oosStart; t <= lastLabeledIdx; t += 2) {
    const trainEnd = t - horizonBars;
    const trainStart = Math.max(20, trainEnd - windowSize);
    if (trainEnd - trainStart < 18) continue;
    const trainIdx: number[] = [];
    for (let k = trainStart; k <= trainEnd; k++) trainIdx.push(k);
    const model = trainBoostedStumps(features, labels, trainIdx, 8, 0.28, 2.5);
    if (model.stumps.length === 0) continue;
    const pUp = predictBoostedStumps(model, features[t], 0.28);
    const predDir = pUp >= 0.5 ? 1 : 0;
    totalOosChecked++;
    if (predDir === labels[t]) totalOosCorrect++;
    // Only count confident calls (outside the 45%-55% coin-flip zone) as directional predictions
    if (pUp >= 0.55 || pUp <= 0.45) {
      if (predDir === labels[t]) oosWins++;
      oosSamples++;
    }
  }

  // Final live model trained on most recent completed window
  const finalTrainEnd = lastLabeledIdx;
  const finalTrainStart = Math.max(20, finalTrainEnd - windowSize);
  const finalTrainIdx: number[] = [];
  for (let k = finalTrainStart; k <= finalTrainEnd; k++) finalTrainIdx.push(k);
  const liveModel = trainBoostedStumps(features, labels, finalTrainIdx, 10, 0.28, 2.4);
  const rawLiveProb = predictBoostedStumps(liveModel, features[n - 1], 0.28);

  const effSamples = oosSamples >= 4 ? oosSamples : totalOosChecked;
  const effWins = oosSamples >= 4 ? oosWins : totalOosCorrect;
  const oosAccuracyPct = effSamples > 0 ? Math.round((effWins / effSamples) * 100) : 0;

  // Shrink noisy probability estimates toward 50% when walk-forward OOS accuracy is near/below random
  const shrinkage =
    effSamples < 5 ? 0.45 : Math.max(0.25, Math.min(1, (oosAccuracyPct - 40) / 22));
  const calibratedProb = 0.5 + (rawLiveProb - 0.5) * shrinkage;
  const probUp = Math.round(calibratedProb * 100);

  let topIdx = 0;
  for (let f = 1; f < liveModel.featureGain.length; f++) {
    if (liveModel.featureGain[f] > liveModel.featureGain[topIdx]) topIdx = f;
  }
  const topFeature = liveModel.stumps.length > 0 ? FEATURE_NAMES[topIdx] : 'Flat';

  let vote: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  if (liveModel.stumps.length > 0) {
    if (probUp >= 56) vote = 'BUY';
    else if (probUp <= 44) vote = 'SELL';
  }

  return {
    probUp,
    oosAccuracyPct,
    oosSamples: effSamples,
    oosWins: effWins,
    topFeature,
    treesCount: liveModel.stumps.length,
    vote,
    detail: `P(up) ${probUp}% · OOS ${effSamples > 0 ? `${oosAccuracyPct}%` : 'n/a'}`,
  };
}

/**
 * 2. Hidden Markov Regime Switching (3-state Gaussian HMM Forward Algorithm)
 * States: 0 = Bull Trend, 1 = Bear Trend, 2 = Range / Chop
 */
export function runHmmRegimeFilter(closes: number[]): HmmRegimeResult {
  if (closes.length < 25) {
    return {
      regime: 'CHOP',
      bullProb: 33,
      bearProb: 33,
      chopProb: 34,
      streakBars: 1,
      vote: 'WAIT',
      detail: 'Insufficient bars',
    };
  }

  const returns: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    returns.push(closes[i - 1] > 0 ? Math.log(closes[i] / closes[i - 1]) : 0);
  }

  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((a, b) => a + (b - mean) ** 2, 0) / returns.length;
  const sigma = Math.max(Math.sqrt(variance), 1e-6);

  // Calibrated Gaussian emission parameters relative to the series' own volatility
  const mus = [0.65 * sigma, -0.65 * sigma, 0.0];
  const sigmas = [0.95 * sigma, 0.95 * sigma, 1.3 * sigma];

  // Persistent Markov transition matrix [from][to]
  const trans = [
    [0.86, 0.04, 0.10], // Bull -> Bull / Bear / Chop
    [0.04, 0.86, 0.10], // Bear -> Bull / Bear / Chop
    [0.10, 0.10, 0.80], // Chop -> Bull / Bear / Chop
  ];

  const gaussPdf = (x: number, mu: number, s: number) => {
    const z = (x - mu) / s;
    return Math.exp(-0.5 * z * z) / (s * Math.sqrt(2 * Math.PI));
  };

  let probs = [1 / 3, 1 / 3, 1 / 3];
  const stateHistory: number[] = [];

  for (let t = 0; t < returns.length; t++) {
    const next = [0, 0, 0];
    for (let to = 0; to < 3; to++) {
      let prior = 0;
      for (let from = 0; from < 3; from++) {
        prior += probs[from] * trans[from][to];
      }
      next[to] = prior * Math.max(1e-12, gaussPdf(returns[t], mus[to], sigmas[to]));
    }
    const sum = next[0] + next[1] + next[2];
    probs = sum > 0 ? [next[0] / sum, next[1] / sum, next[2] / sum] : [1 / 3, 1 / 3, 1 / 3];
    const mapState = probs[0] >= probs[1] && probs[0] >= probs[2] ? 0 : probs[1] >= probs[2] ? 1 : 2;
    stateHistory.push(mapState);
  }

  const lastState = stateHistory[stateHistory.length - 1];
  let streakBars = 1;
  for (let i = stateHistory.length - 2; i >= 0; i--) {
    if (stateHistory[i] === lastState) streakBars++;
    else break;
  }

  const bullProb = Math.round(probs[0] * 100);
  const bearProb = Math.round(probs[1] * 100);
  const chopProb = Math.max(0, 100 - bullProb - bearProb);
  const regime: HmmRegimeResult['regime'] =
    lastState === 0 ? 'BULL' : lastState === 1 ? 'BEAR' : 'CHOP';

  let vote: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  if (probs[0] >= 0.52) vote = 'BUY';
  else if (probs[1] >= 0.52) vote = 'SELL';

  const domProb = regime === 'BULL' ? bullProb : regime === 'BEAR' ? bearProb : chopProb;
  return {
    regime,
    bullProb,
    bearProb,
    chopProb,
    streakBars,
    vote,
    detail: `${regime} ${domProb}% (${streakBars}b streak)`,
  };
}

/**
 * 3. GARCH(1,1) Volatility-Adjusted Sizing (variance-targeted quasi-MLE)
 * sigma^2_t = omega + alpha * eps^2_{t-1} + beta * sigma^2_{t-1}
 */
export function runGarchVolatilitySizing(
  closes: number[],
  pipSize: number,
  minSlPips: number,
): GarchResult {
  const entryPrice = closes[closes.length - 1] ?? 1;
  if (closes.length < 25) {
    return {
      alpha: 0.08,
      beta: 0.86,
      persistence: 0.94,
      forecastVolBps: 0,
      longRunVolBps: 0,
      volRatio: 1,
      volPercentile: 50,
      sizeMultiplier: 1,
      regime: 'NORMAL',
      recommendedSlPips: minSlPips,
      blocked: false,
      detail: '1.00x size · insufficient bars',
    };
  }

  const returns: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    returns.push(closes[i - 1] > 0 ? Math.log(closes[i] / closes[i - 1]) : 0);
  }
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const eps = returns.map((r) => r - mean);
  const sampleVar = Math.max(eps.reduce((a, b) => a + b * b, 0) / eps.length, 1e-12);

  // Constrained quasi-MLE grid search with variance targeting (stationary alpha + beta < 0.985)
  const alphas = [0.04, 0.07, 0.10, 0.14, 0.18];
  const betas = [0.72, 0.78, 0.83, 0.88, 0.92];
  let bestLl = -Infinity;
  let bestAlpha = 0.08;
  let bestBeta = 0.86;
  let bestSeries: number[] = [];

  for (const a of alphas) {
    for (const b of betas) {
      if (a + b >= 0.985) continue;
      const omega = sampleVar * (1 - a - b);
      let v = sampleVar;
      let ll = 0;
      const series: number[] = [];
      for (let t = 0; t < eps.length; t++) {
        v = Math.max(1e-12, omega + a * eps[t] * eps[t] + b * v);
        series.push(v);
        ll += -0.5 * (Math.log(v) + (eps[t] * eps[t]) / v);
      }
      if (ll > bestLl) {
        bestLl = ll;
        bestAlpha = a;
        bestBeta = b;
        bestSeries = series;
      }
    }
  }

  const omega = sampleVar * (1 - bestAlpha - bestBeta);
  const lastEps = eps[eps.length - 1];
  const lastVar = bestSeries[bestSeries.length - 1] ?? sampleVar;
  const nextVar = Math.max(1e-12, omega + bestAlpha * lastEps * lastEps + bestBeta * lastVar);

  const forecastVol = Math.sqrt(nextVar);
  const longRunVol = Math.sqrt(sampleVar);
  const volRatio = longRunVol > 0 ? forecastVol / longRunVol : 1;

  const volsHist = bestSeries.map((v) => Math.sqrt(v));
  const belowCount = volsHist.filter((v) => v <= forecastVol).length;
  const volPercentile = Math.round((belowCount / Math.max(1, volsHist.length)) * 100);

  // Inverse-volatility sizing scalar: shrink lot size when vol surges, modestly boost when calm
  const sizeMultiplier = Number(Math.max(0.35, Math.min(1.35, 1 / Math.max(0.65, volRatio))).toFixed(2));
  const garchSlPrice = entryPrice * forecastVol * 1.85;
  const recommendedSlPips = Number(Math.max(minSlPips, garchSlPrice / Math.max(pipSize, 1e-9)).toFixed(1));

  let regime: GarchResult['regime'] = 'NORMAL';
  if (volRatio >= 1.55 || volPercentile >= 92) regime = 'EXTREME';
  else if (volRatio >= 1.2 || volPercentile >= 75) regime = 'ELEVATED';
  else if (volRatio <= 0.8 && volPercentile <= 30) regime = 'CALM';

  const blocked = regime === 'EXTREME';
  return {
    alpha: bestAlpha,
    beta: bestBeta,
    persistence: Number((bestAlpha + bestBeta).toFixed(2)),
    forecastVolBps: Number((forecastVol * 10_000).toFixed(1)),
    longRunVolBps: Number((longRunVol * 10_000).toFixed(1)),
    volRatio: Number(volRatio.toFixed(2)),
    volPercentile,
    sizeMultiplier,
    regime,
    recommendedSlPips,
    blocked,
    detail: `${sizeMultiplier.toFixed(2)}x size · ${regime.toLowerCase()} vol (${volRatio.toFixed(2)}×)`,
  };
}

/**
 * 4. Order-Flow Imbalance Proxy (spot FX OHLC intrabar buying/selling pressure proxy)
 * Clearly labelled as OHLC proxy because decentralized spot FX has no centralized Level-2 book.
 */
export function runOrderFlowProxy(bars: ScalpBar[]): OrderFlowProxyResult {
  if (bars.length < 12) {
    return {
      netImbalance: 0,
      deltaSlope: 0,
      wickBias: 0,
      pressureLabel: 'BALANCED',
      vote: 'WAIT',
      detail: 'Insufficient bars',
    };
  }

  const n = bars.length;
  const recentRanges = bars.slice(Math.max(0, n - 24)).map((b) => Math.max(0, b.h - b.l));
  const medRange = Math.max(median(recentRanges), 1e-9);

  // Per-bar CLV * relative range activity (approximates signed tick pressure)
  const signedFlow: number[] = [];
  const cumDelta: number[] = [];
  let running = 0;
  for (let i = Math.max(0, n - 16); i < n; i++) {
    const b = bars[i];
    const range = Math.max(b.h - b.l, 1e-9);
    const clv = ((b.c - b.l) - (b.h - b.c)) / range; // -1..+1
    const relRange = Math.max(0.25, Math.min(3.0, range / medRange));
    const flow = clv * relRange;
    signedFlow.push(flow);
    running += flow;
    cumDelta.push(running);
  }

  const last5 = signedFlow.slice(-5);
  const absEnergy = last5.reduce((a, b) => a + Math.abs(b), 0);
  const netRatio = absEnergy > 1e-6 ? last5.reduce((a, b) => a + b, 0) / absEnergy : 0;
  const netImbalance = Math.round(netRatio * 100);

  const deltaSlope =
    cumDelta.length >= 6
      ? Number(((cumDelta[cumDelta.length - 1] - cumDelta[cumDelta.length - 6]) / 5).toFixed(2))
      : 0;

  // Wick rejection bias over last 3 bars (+ = lower-wick absorption/buying, - = upper-wick rejection)
  let wickSum = 0;
  for (let i = Math.max(0, n - 3); i < n; i++) {
    const b = bars[i];
    const range = Math.max(b.h - b.l, 1e-9);
    const lowerWick = Math.min(b.o, b.c) - b.l;
    const upperWick = b.h - Math.max(b.o, b.c);
    wickSum += (lowerWick - upperWick) / range;
  }
  const wickBias = Math.round((wickSum / 3) * 100);

  let pressureLabel: OrderFlowProxyResult['pressureLabel'] = 'BALANCED';
  let vote: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  if (netImbalance >= 20 && deltaSlope > 0) {
    pressureLabel = 'BUYERS';
    vote = 'BUY';
  } else if (netImbalance <= -20 && deltaSlope < 0) {
    pressureLabel = 'SELLERS';
    vote = 'SELL';
  }

  return {
    netImbalance,
    deltaSlope,
    wickBias,
    pressureLabel,
    vote,
    detail: `${netImbalance >= 0 ? '+' : ''}${netImbalance}% ${pressureLabel.toLowerCase()} · Δ${deltaSlope >= 0 ? '+' : ''}${deltaSlope.toFixed(2)}`,
  };
}

export function runAdvancedQuantModels(
  bars: ScalpBar[],
  emaFast: number[],
  emaSlow: number[],
  rsi: number[],
  pipSize: number,
  minSlPips: number,
  horizonBars = 3,
): AdvancedQuantBundle {
  const closes = bars.map((b) => b.c);
  return {
    gbdt: runWalkForwardGBDT(bars, emaFast, emaSlow, rsi, horizonBars),
    hmm: runHmmRegimeFilter(closes),
    garch: runGarchVolatilitySizing(closes, pipSize, minSlPips),
    ofi: runOrderFlowProxy(bars),
  };
}
