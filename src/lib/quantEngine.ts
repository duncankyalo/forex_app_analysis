import type { ForexPair } from '../types/trading';
import { PAIR_SPECS } from './forexMath';

export const QUANT_PAIRS: ForexPair[] = [
  'EUR/USD',
  'GBP/USD',
  'USD/JPY',
  'USD/CHF',
  'AUD/USD',
  'USD/CAD',
  'EUR/JPY',
  'GBP/JPY',
  'XAU/USD',
];

// Deterministic PRNG for reproducible research series
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalRand(rng: () => number): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

export interface MultiPairDataset {
  prices: Record<ForexPair, number[]>;
  ohlc?: Partial<Record<ForexPair, Array<{ o: number; h: number; l: number; c: number }>>>;
  returns: Record<ForexPair, number[]>;
  labels: string[];
}

// Generates realistic correlated multi-asset price paths with cyclical waves & fat-tail news spikes
export function generateQuantDataset(n = 180, seedOffset = 42): MultiPairDataset {
  const rng = createRng(1337 + seedOffset * 97);
  const prices: Record<ForexPair, number[]> = {} as Record<ForexPair, number[]>;
  const returns: Record<ForexPair, number[]> = {} as Record<ForexPair, number[]>;

  QUANT_PAIRS.forEach((p) => {
    prices[p] = [PAIR_SPECS[p].referencePrice];
    returns[p] = [];
  });

  const labels: string[] = ['T0'];

  for (let i = 1; i <= n; i++) {
    // Shared USD macro factor + periodic wave + occasional fat-tail shock
    const shockProb = rng();
    const isNewsShock = shockProb > 0.965;
    const usdFactor = (normalRand(rng) * 0.0022) + (isNewsShock ? (rng() > 0.5 ? 0.009 : -0.0085) : 0);
    const cycle1 = Math.sin((2 * Math.PI * i) / 28) * 0.00095;
    const cycle2 = Math.cos((2 * Math.PI * i) / 11) * 0.00055;
    const riskFactor = normalRand(rng) * 0.0014;

    const loadings: Record<ForexPair, { usd: number; risk: number; c1: number; c2: number; noise: number }> = {
      'EUR/USD': { usd: -1.0, risk: 0.35, c1: 1.0, c2: 0.9, noise: 0.0011 },
      'GBP/USD': { usd: -0.92, risk: 0.52, c1: 1.1, c2: 0.7, noise: 0.0016 },
      'USD/JPY': { usd: 0.88, risk: 0.45, c1: -0.8, c2: 0.6, noise: 0.0015 },
      'USD/CHF': { usd: 0.86, risk: -0.25, c1: -0.9, c2: -0.4, noise: 0.0010 },
      'AUD/USD': { usd: -0.78, risk: 0.95, c1: 0.7, c2: 1.0, noise: 0.0014 },
      'USD/CAD': { usd: 0.82, risk: -0.35, c1: -0.65, c2: -0.5, noise: 0.0012 },
      'EUR/JPY': { usd: -0.15, risk: 0.72, c1: 0.45, c2: 1.05, noise: 0.0018 },
      'GBP/JPY': { usd: -0.08, risk: 0.85, c1: 0.55, c2: 1.1, noise: 0.0022 },
      'XAU/USD': { usd: -0.82, risk: -0.15, c1: 1.25, c2: 0.85, noise: 0.0024 },
    };

    QUANT_PAIRS.forEach((p) => {
      const ld = loadings[p];
      const r =
        ld.usd * usdFactor +
        ld.risk * riskFactor +
        ld.c1 * cycle1 +
        ld.c2 * cycle2 +
        normalRand(rng) * ld.noise;
      const prev = prices[p][i - 1];
      const next = Math.max(prev * 0.5, prev * Math.exp(r));
      prices[p].push(Number(next.toFixed(PAIR_SPECS[p].decimals)));
      returns[p].push(r * 100); // percentage returns for readable charts
    });

    labels.push(`T${i}`);
  }

  return { prices, returns, labels };
}

export interface DescriptiveStats {
  count: number;
  mean: number;
  median: number;
  stdDev: number;
  variance: number;
  min: number;
  max: number;
  q1: number;
  q3: number;
  iqr: number;
  skewness: number;
  excessKurtosis: number;
  jarqueBera: number;
  isNormal: boolean;
  annualizedVolPct: number;
  sharpeProxy: number;
}

export function computeDescriptiveStats(values: number[]): DescriptiveStats {
  const n = values.length;
  if (n === 0) {
    return {
      count: 0, mean: 0, median: 0, stdDev: 0, variance: 0, min: 0, max: 0,
      q1: 0, q3: 0, iqr: 0, skewness: 0, excessKurtosis: 0, jarqueBera: 0,
      isNormal: true, annualizedVolPct: 0, sharpeProxy: 0,
    };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((s, v) => s + v, 0) / n;
  const median = n % 2 === 0 ? (sorted[n / 2 - 1] + sorted[n / 2]) / 2 : sorted[Math.floor(n / 2)];
  const q1 = sorted[Math.floor(n * 0.25)];
  const q3 = sorted[Math.floor(n * 0.75)];
  const iqr = q3 - q1;
  const m2 = values.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / n;
  const m3 = values.reduce((s, v) => s + Math.pow(v - mean, 3), 0) / n;
  const m4 = values.reduce((s, v) => s + Math.pow(v - mean, 4), 0) / n;
  const stdDev = Math.sqrt(Math.max(1e-12, m2));
  const skewness = m3 / Math.pow(stdDev, 3);
  const excessKurtosis = m4 / Math.pow(stdDev, 4) - 3;
  const jarqueBera = (n / 6) * (skewness * skewness + (excessKurtosis * excessKurtosis) / 4);
  const annualizedVolPct = stdDev * Math.sqrt(252);
  const sharpeProxy = stdDev > 0 ? (mean / stdDev) * Math.sqrt(252) : 0;

  return {
    count: n,
    mean,
    median,
    stdDev,
    variance: m2,
    min: sorted[0],
    max: sorted[n - 1],
    q1,
    q3,
    iqr,
    skewness,
    excessKurtosis,
    jarqueBera,
    isNormal: jarqueBera < 5.99,
    annualizedVolPct,
    sharpeProxy,
  };
}

export interface QualityControlResult {
  rawStats: DescriptiveStats;
  cleanedStats: DescriptiveStats;
  cleanedReturns: number[];
  outliersRemoved: number;
  ucl: number;
  lcl: number;
  controlSeries: { index: number; raw: number; cleaned: number; ucl: number; lcl: number; isOutlier: boolean }[];
  signalQualityLabel: 'Stable' | 'Fat-Tailed' | 'Noisy';
}

export function runKurtosisQualityControl(rawReturns: number[], zThreshold = 2.6): QualityControlResult {
  const rawStats = computeDescriptiveStats(rawReturns);
  const ucl = rawStats.mean + zThreshold * rawStats.stdDev;
  const lcl = rawStats.mean - zThreshold * rawStats.stdDev;

  let outliersRemoved = 0;
  const cleanedReturns: number[] = [];
  const controlSeries = rawReturns.map((val, idx) => {
    const isOutlier = val > ucl || val < lcl;
    if (isOutlier) outliersRemoved += 1;
    // Winsorize extreme fat-tail prints to control bounds
    const cleaned = Math.max(lcl, Math.min(ucl, val));
    cleanedReturns.push(cleaned);
    return {
      index: idx + 1,
      raw: Number(val.toFixed(4)),
      cleaned: Number(cleaned.toFixed(4)),
      ucl: Number(ucl.toFixed(4)),
      lcl: Number(lcl.toFixed(4)),
      isOutlier,
    };
  });

  const cleanedStats = computeDescriptiveStats(cleanedReturns);
  const signalQualityLabel: 'Stable' | 'Fat-Tailed' | 'Noisy' =
    Math.abs(rawStats.excessKurtosis) > 2.2
      ? 'Fat-Tailed'
      : outliersRemoved > Math.max(4, rawReturns.length * 0.04)
      ? 'Noisy'
      : 'Stable';

  return {
    rawStats,
    cleanedStats,
    cleanedReturns,
    outliersRemoved,
    ucl,
    lcl,
    controlSeries,
    signalQualityLabel,
  };
}

export function pearsonCorrelation(x: number[], y: number[]): number {
  const n = Math.min(x.length, y.length);
  if (n < 2) return 0;
  const mx = x.slice(0, n).reduce((s, v) => s + v, 0) / n;
  const my = y.slice(0, n).reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let dx2 = 0;
  let dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx;
    const dy = y[i] - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  const denom = Math.sqrt(dx2 * dy2);
  return denom > 0 ? num / denom : 0;
}

export interface RegressionResult {
  slope: number;
  intercept: number;
  rSquared: number;
  correlation: number;
  points: { x: number; y: number; fit: number }[];
  trendDirection: 'Positive' | 'Negative' | 'Flat';
}

export function computeScatterRegression(x: number[], y: number[]): RegressionResult {
  const n = Math.min(x.length, y.length);
  const mx = x.slice(0, n).reduce((s, v) => s + v, 0) / Math.max(1, n);
  const my = y.slice(0, n).reduce((s, v) => s + v, 0) / Math.max(1, n);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (x[i] - mx) * (y[i] - my);
    den += (x[i] - mx) * (x[i] - mx);
  }
  const slope = den > 0 ? num / den : 0;
  const intercept = my - slope * mx;
  const corr = pearsonCorrelation(x, y);
  const rSquared = corr * corr;

  const points = x.slice(0, n).map((xv, i) => ({
    x: Number(xv.toFixed(3)),
    y: Number(y[i].toFixed(3)),
    fit: Number((slope * xv + intercept).toFixed(3)),
  }));

  return {
    slope,
    intercept,
    rSquared,
    correlation: corr,
    points,
    trendDirection: Math.abs(corr) < 0.15 ? 'Flat' : corr > 0 ? 'Positive' : 'Negative',
  };
}

// Beta function density approximation via log-gamma (Lanczos)
function logGamma(z: number): number {
  const p = [
    676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012,
    9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  z -= 1;
  let x = 0.99999999999980993;
  for (let i = 0; i < p.length; i++) x += p[i] / (z + i + 1);
  const t = z + p.length - 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}

function betaPdf(x: number, alpha: number, beta: number): number {
  if (x <= 0.001 || x >= 0.999) return 0;
  const logB = logGamma(alpha) + logGamma(beta) - logGamma(alpha + beta);
  return Math.exp((alpha - 1) * Math.log(x) + (beta - 1) * Math.log(1 - x) - logB);
}

export interface BayesianResult {
  priorAlpha: number;
  priorBeta: number;
  postAlpha: number;
  postBeta: number;
  posteriorMeanPct: number;
  credibleLowPct: number;
  credibleHighPct: number;
  probBeatsBreakevenPct: number;
  curve: { probPct: number; prior: number; posterior: number }[];
}

export function runBayesianEdgeAnalysis(
  priorWinPct: number,
  priorStrength: number,
  observedWins: number,
  observedLosses: number,
  rewardToRisk: number,
): BayesianResult {
  const p = Math.min(0.95, Math.max(0.05, priorWinPct / 100));
  const priorAlpha = Math.max(1, p * priorStrength);
  const priorBeta = Math.max(1, (1 - p) * priorStrength);
  const postAlpha = priorAlpha + Math.max(0, observedWins);
  const postBeta = priorBeta + Math.max(0, observedLosses);

  const posteriorMean = postAlpha / (postAlpha + postBeta);
  const postVar =
    (postAlpha * postBeta) /
    (Math.pow(postAlpha + postBeta, 2) * (postAlpha + postBeta + 1));
  const postStd = Math.sqrt(Math.max(1e-8, postVar));
  const credibleLowPct = Math.max(0, (posteriorMean - 1.96 * postStd) * 100);
  const credibleHighPct = Math.min(100, (posteriorMean + 1.96 * postStd) * 100);

  const breakeven = 1 / (1 + Math.max(0.1, rewardToRisk));
  const steps = 100;
  let totalArea = 0;
  let aboveBreakeven = 0;
  const curve: { probPct: number; prior: number; posterior: number }[] = [];

  for (let i = 1; i < steps; i++) {
    const x = i / steps;
    const pr = betaPdf(x, priorAlpha, priorBeta);
    const po = betaPdf(x, postAlpha, postBeta);
    totalArea += po;
    if (x > breakeven) aboveBreakeven += po;
    if (i % 2 === 0) {
      curve.push({
        probPct: i,
        prior: Number(pr.toFixed(3)),
        posterior: Number(po.toFixed(3)),
      });
    }
  }

  return {
    priorAlpha,
    priorBeta,
    postAlpha,
    postBeta,
    posteriorMeanPct: Number((posteriorMean * 100).toFixed(1)),
    credibleLowPct: Number(credibleLowPct.toFixed(1)),
    credibleHighPct: Number(credibleHighPct.toFixed(1)),
    probBeatsBreakevenPct: totalArea > 0 ? Number(((aboveBreakeven / totalArea) * 100).toFixed(1)) : 50,
    curve,
  };
}

// Simple 4x4 Gauss-Jordan matrix inversion for OLS / VAR(1)
function invertMatrix(matrix: number[][]): number[][] | null {
  const n = matrix.length;
  const aug = matrix.map((row, i) => [
    ...row,
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);
  for (let i = 0; i < n; i++) {
    let pivotRow = i;
    for (let r = i + 1; r < n; r++) {
      if (Math.abs(aug[r][i]) > Math.abs(aug[pivotRow][i])) pivotRow = r;
    }
    if (Math.abs(aug[pivotRow][i]) < 1e-10) return null;
    [aug[i], aug[pivotRow]] = [aug[pivotRow], aug[i]];
    const pivot = aug[i][i];
    for (let j = 0; j < 2 * n; j++) aug[i][j] /= pivot;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const factor = aug[r][i];
      for (let j = 0; j < 2 * n; j++) aug[r][j] -= factor * aug[i][j];
    }
  }
  return aug.map((row) => row.slice(n));
}

export interface VarModelResult {
  variables: ForexPair[];
  coefficients: number[][]; // 3 rows (target eq) x 4 cols (intercept, lag1_v0, lag1_v1, lag1_v2)
  rSquared: number[];
  nextStepReturnPct: number[];
  multiStepForecast: { step: string; v0: number; v1: number; v2: number }[];
}

// Real VAR(1) multivariate OLS regression across 3 coupled FX pairs
export function fitVar1Model(
  vars: [ForexPair, ForexPair, ForexPair],
  returnsMap: Record<ForexPair, number[]>,
): VarModelResult {
  const s0 = returnsMap[vars[0]];
  const s1 = returnsMap[vars[1]];
  const s2 = returnsMap[vars[2]];
  const T = Math.min(s0.length, s1.length, s2.length);
  const rows = T - 1;
  const k = 4; // intercept + 3 lags

  // Build X'X
  const XtX = Array.from({ length: k }, () => Array(k).fill(0));
  const XtY = Array.from({ length: 3 }, () => Array(k).fill(0));

  for (let t = 0; t < rows; t++) {
    const x = [1, s0[t], s1[t], s2[t]];
    const y = [s0[t + 1], s1[t + 1], s2[t + 1]];
    for (let i = 0; i < k; i++) {
      for (let j = 0; j < k; j++) {
        XtX[i][j] += x[i] * x[j];
      }
      for (let m = 0; m < 3; m++) {
        XtY[m][i] += x[i] * y[m];
      }
    }
  }

  // Slight ridge diagonal for numerical stability
  for (let i = 1; i < k; i++) XtX[i][i] += 1e-4;
  const inv = invertMatrix(XtX);
  const coefficients: number[][] = Array.from({ length: 3 }, () => Array(k).fill(0));

  if (inv) {
    for (let m = 0; m < 3; m++) {
      for (let i = 0; i < k; i++) {
        let sum = 0;
        for (let j = 0; j < k; j++) sum += inv[i][j] * XtY[m][j];
        coefficients[m][i] = Number(sum.toFixed(4));
      }
    }
  }

  const seriesArr = [s0, s1, s2];
  const rSquared = [0, 1, 2].map((m) => {
    const ys = seriesArr[m].slice(1, T);
    const meanY = ys.reduce((s, v) => s + v, 0) / Math.max(1, ys.length);
    let sse = 0;
    let sst = 0;
    for (let t = 0; t < rows; t++) {
      const pred =
        coefficients[m][0] +
        coefficients[m][1] * s0[t] +
        coefficients[m][2] * s1[t] +
        coefficients[m][3] * s2[t];
      sse += Math.pow(seriesArr[m][t + 1] - pred, 2);
      sst += Math.pow(seriesArr[m][t + 1] - meanY, 2);
    }
    return sst > 0 ? Number(Math.max(0, 1 - sse / sst).toFixed(3)) : 0;
  });

  // Forecast next 6 steps recursively
  let cur = [s0[T - 1], s1[T - 1], s2[T - 1]];
  const multiStepForecast: { step: string; v0: number; v1: number; v2: number }[] = [];
  for (let step = 1; step <= 6; step++) {
    const next = [0, 1, 2].map((m) =>
      coefficients[m][0] +
      coefficients[m][1] * cur[0] +
      coefficients[m][2] * cur[1] +
      coefficients[m][3] * cur[2],
    );
    cur = next;
    multiStepForecast.push({
      step: `+${step}`,
      v0: Number(next[0].toFixed(3)),
      v1: Number(next[1].toFixed(3)),
      v2: Number(next[2].toFixed(3)),
    });
  }

  return {
    variables: [...vars],
    coefficients,
    rSquared,
    nextStepReturnPct: [
      multiStepForecast[0]?.v0 ?? 0,
      multiStepForecast[0]?.v1 ?? 0,
      multiStepForecast[0]?.v2 ?? 0,
    ],
    multiStepForecast,
  };
}

export interface FourierResult {
  series: { label: string; actual: number; reconstructed: number; residual: number }[];
  spectrum: { harmonic: number; periodBars: number; amplitude: number }[];
  dominantPeriod: number;
  varianceCapturedPct: number;
  nextCycleBias: 'Bullish' | 'Bearish' | 'Neutral';
}

export function runFourierDecomposition(
  prices: number[],
  labels: string[],
  keepHarmonics = 5,
): FourierResult {
  const N = Math.min(128, prices.length);
  const seg = prices.slice(-N);
  const segLabels = labels.slice(-N);
  const mean = seg.reduce((s, v) => s + v, 0) / N;
  const centered = seg.map((v) => v - mean);

  const half = Math.floor(N / 2);
  const freqs: { k: number; re: number; im: number; amp: number }[] = [];

  for (let k = 1; k < half; k++) {
    let re = 0;
    let im = 0;
    for (let t = 0; t < N; t++) {
      const angle = (2 * Math.PI * k * t) / N;
      re += centered[t] * Math.cos(angle);
      im -= centered[t] * Math.sin(angle);
    }
    const amp = (2 / N) * Math.sqrt(re * re + im * im);
    freqs.push({ k, re, im, amp });
  }

  const ranked = [...freqs].sort((a, b) => b.amp - a.amp);
  const top = ranked.slice(0, Math.max(1, Math.min(15, keepHarmonics)));
  const totalPower = freqs.reduce((s, f) => s + f.amp * f.amp, 0);
  const keptPower = top.reduce((s, f) => s + f.amp * f.amp, 0);

  const evalAt = (t: number) => {
    let val = mean;
    for (const f of top) {
      const angle = (2 * Math.PI * f.k * t) / N;
      val += (2 / N) * (f.re * Math.cos(angle) - f.im * Math.sin(angle));
    }
    return val;
  };

  const series = seg.map((actual, t) => {
    const rec = evalAt(t);
    return {
      label: segLabels[t],
      actual: Number(actual.toFixed(5)),
      reconstructed: Number(rec.toFixed(5)),
      residual: Number((actual - rec).toFixed(5)),
    };
  });

  const nextVal = evalAt(N + 2);
  const curVal = evalAt(N - 1);
  const diff = nextVal - curVal;
  const threshold = Math.max(1e-6, Math.abs(mean) * 0.0004);

  return {
    series,
    spectrum: ranked.slice(0, 10).map((f) => ({
      harmonic: f.k,
      periodBars: Number((N / f.k).toFixed(1)),
      amplitude: Number(f.amp.toFixed(5)),
    })),
    dominantPeriod: ranked[0] ? Number((N / ranked[0].k).toFixed(1)) : N,
    varianceCapturedPct: totalPower > 0 ? Number(((keptPower / totalPower) * 100).toFixed(1)) : 0,
    nextCycleBias: diff > threshold ? 'Bullish' : diff < -threshold ? 'Bearish' : 'Neutral',
  };
}

export interface TaylorResult {
  velocity: number;
  acceleration: number;
  jerk: number;
  regimeNote: string;
  points: { t: string; actual?: number; linear: number; quadratic: number; cubic: number }[];
}

export function runTaylorSeriesAnalysis(prices: number[], decimals: number): TaylorResult {
  // Smooth last 15 prices lightly using 3-point moving average to reduce derivative noise
  const slice = prices.slice(-22);
  const smooth = slice.map((v, i, arr) => {
    const a = arr[Math.max(0, i - 1)];
    const c = arr[Math.min(arr.length - 1, i + 1)];
    return (a + v + c) / 3;
  });
  const idx = smooth.length - 3;
  const f0 = smooth[idx];
  const velocity = (smooth[idx + 1] - smooth[idx - 1]) / 2;
  const acceleration = smooth[idx + 1] - 2 * smooth[idx] + smooth[idx - 1];
  const jerk =
    (smooth[idx + 2] - 2 * smooth[idx + 1] + 2 * smooth[idx - 1] - smooth[idx - 2]) / 2;

  const points: TaylorResult['points'] = [];
  for (let h = -8; h <= 6; h++) {
    const linear = f0 + velocity * h;
    const quadratic = linear + 0.5 * acceleration * h * h;
    const cubic = quadratic + (1 / 6) * jerk * h * h * h;
    const actualIdx = idx + h;
    points.push({
      t: h === 0 ? 'Now' : h > 0 ? `+${h}` : `${h}`,
      actual: actualIdx >= 0 && actualIdx < slice.length ? Number(slice[actualIdx].toFixed(decimals)) : undefined,
      linear: Number(linear.toFixed(decimals)),
      quadratic: Number(quadratic.toFixed(decimals)),
      cubic: Number(cubic.toFixed(decimals)),
    });
  }

  let regimeNote = 'Flat momentum with minimal curvature.';
  if (velocity > 0 && acceleration > 0) regimeNote = 'Accelerating upward momentum (convex rise).';
  else if (velocity > 0 && acceleration < 0) regimeNote = 'Slowing uptrend — potential exhaustion near local peak.';
  else if (velocity < 0 && acceleration < 0) regimeNote = 'Accelerating downward momentum (bearish expansion).';
  else if (velocity < 0 && acceleration > 0) regimeNote = 'Decelerating downtrend — possible stabilization or bounce.';

  return { velocity, acceleration, jerk, regimeNote, points };
}

export interface HorizonProjection {
  horizon: '15 Minutes' | '4 Hours' | '2 Weeks' | '3 Months';
  pointEstimate: number;
  lowBound: number;
  highBound: number;
  changePct: number;
  uncertaintyPct: number;
  bias: 'Bullish' | 'Bearish' | 'Neutral';
}

export function computeMultiHorizonProjections(
  currentPrice: number,
  dailyVolPct: number,
  driftPerBarPct: number,
  decimals: number,
): HorizonProjection[] {
  const horizons: { label: HorizonProjection['horizon']; scaleDays: number }[] = [
    { label: '15 Minutes', scaleDays: 0.04 },
    { label: '4 Hours', scaleDays: 0.25 },
    { label: '2 Weeks', scaleDays: 10 },
    { label: '3 Months', scaleDays: 63 },
  ];

  // Clamp drift tightly to avoid unrealistic explosive projections
  const safeDrift = Math.max(-0.08, Math.min(0.08, driftPerBarPct));

  return horizons.map(({ label, scaleDays }) => {
    const expectedPct = safeDrift * Math.sqrt(scaleDays) * 2.1;
    const sigmaPct = dailyVolPct * Math.sqrt(scaleDays);
    const point = currentPrice * (1 + expectedPct / 100);
    const low = currentPrice * (1 + (expectedPct - 1.28 * sigmaPct) / 100);
    const high = currentPrice * (1 + (expectedPct + 1.28 * sigmaPct) / 100);
    return {
      horizon: label,
      pointEstimate: Number(point.toFixed(decimals)),
      lowBound: Number(Math.max(0.0001, low).toFixed(decimals)),
      highBound: Number(high.toFixed(decimals)),
      changePct: Number(expectedPct.toFixed(2)),
      uncertaintyPct: Number((1.28 * sigmaPct).toFixed(2)),
      bias: expectedPct > 0.05 ? 'Bullish' : expectedPct < -0.05 ? 'Bearish' : 'Neutral',
    };
  });
}

export interface SpatialPairPoint {
  pair: ForexPair;
  volatilityPct: number;
  trendPersistence: number; // Hurst-like ratio: >0.52 trending, <0.48 mean-reverting
  typicalSpread: number;
  cluster: 'Trending' | 'Mean-Reverting' | 'High-Vol News';
}

export function computeSpatialPairMap(dataset: MultiPairDataset): SpatialPairPoint[] {
  return QUANT_PAIRS.map((pair) => {
    const rets = dataset.returns[pair];
    const stats = computeDescriptiveStats(rets);
    // Variance ratio proxy for trend persistence
    const halfSum = [];
    for (let i = 0; i < rets.length - 1; i += 2) halfSum.push(rets[i] + rets[i + 1]);
    const stats2 = computeDescriptiveStats(halfSum);
    const vr = stats.variance > 0 ? stats2.variance / (2 * stats.variance) : 1;
    const hurstProxy = Math.min(0.75, Math.max(0.28, 0.5 + (vr - 1) * 0.28));
    const vol = Number(stats.annualizedVolPct.toFixed(2));
    const cluster: SpatialPairPoint['cluster'] =
      vol > 8.5 ? 'High-Vol News' : hurstProxy >= 0.51 ? 'Trending' : 'Mean-Reverting';

    return {
      pair,
      volatilityPct: vol,
      trendPersistence: Number(hurstProxy.toFixed(3)),
      typicalSpread: PAIR_SPECS[pair].typicalSpreadPips,
      cluster,
    };
  });
}

export interface MLModelResult {
  testAccuracyPct: number;
  trainSamples: number;
  testSamples: number;
  nextUpProbPct: number;
  signal: 'BUY' | 'HOLD' | 'SELL';
  brierScore: number;
  featureWeights: { feature: string; weight: number }[];
  validationPoints: { idx: number; actual: number; predictedProb: number }[];
}

// Genuine in-browser regularized Logistic Regression trained via gradient descent with strict chronological train/test split
export function trainInBrowserClassifier(returns: number[]): MLModelResult {
  const lookback = 5;
  const xs: number[][] = [];
  const ys: number[] = [];

  for (let i = lookback; i < returns.length - 1; i++) {
    const r1 = returns[i];
    const r2 = returns[i - 1];
    const r3 = returns[i - 2];
    const mom = (r1 + r2 + r3) / 3;
    const vol = Math.sqrt(
      returns
        .slice(i - lookback + 1, i + 1)
        .reduce((s, v) => s + v * v, 0) / lookback,
    );
    xs.push([r1, r2, mom, vol, r1 - r3]);
    ys.push(returns[i + 1] > 0 ? 1 : 0);
  }

  const split = Math.floor(xs.length * 0.72);
  const featNames = ['Lag-1 Return', 'Lag-2 Return', '3-Bar Momentum', 'Realized Vol', 'Acceleration'];

  // Standardize strictly using TRAIN stats (prevents look-ahead data leakage!)
  const means = Array(5).fill(0);
  const stds = Array(5).fill(1);
  for (let f = 0; f < 5; f++) {
    const col = xs.slice(0, split).map((r) => r[f]);
    const m = col.reduce((s, v) => s + v, 0) / Math.max(1, col.length);
    const v = col.reduce((s, x) => s + Math.pow(x - m, 2), 0) / Math.max(1, col.length);
    means[f] = m;
    stds[f] = Math.sqrt(Math.max(1e-8, v));
  }

  const normX = xs.map((row) => row.map((v, f) => (v - means[f]) / stds[f]));
  const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z))));

  const weights = Array(5).fill(0);
  let bias = 0;
  const lr = 0.08;
  const l2 = 0.05;

  for (let epoch = 0; epoch < 160; epoch++) {
    const gradW = Array(5).fill(0);
    let gradB = 0;
    for (let i = 0; i < split; i++) {
      const z = normX[i].reduce((s, v, f) => s + v * weights[f], bias);
      const err = sigmoid(z) - ys[i];
      for (let f = 0; f < 5; f++) gradW[f] += err * normX[i][f];
      gradB += err;
    }
    for (let f = 0; f < 5; f++) {
      weights[f] -= lr * (gradW[f] / Math.max(1, split) + l2 * weights[f]);
    }
    bias -= lr * (gradB / Math.max(1, split));
  }

  let correct = 0;
  let brier = 0;
  const validationPoints: MLModelResult['validationPoints'] = [];
  for (let i = split; i < normX.length; i++) {
    const z = normX[i].reduce((s, v, f) => s + v * weights[f], bias);
    const prob = sigmoid(z);
    const pred = prob >= 0.5 ? 1 : 0;
    if (pred === ys[i]) correct++;
    brier += Math.pow(prob - ys[i], 2);
    if (validationPoints.length < 32) {
      validationPoints.push({
        idx: i - split + 1,
        actual: ys[i] * 100,
        predictedProb: Number((prob * 100).toFixed(1)),
      });
    }
  }

  const testCount = Math.max(1, normX.length - split);
  const lastRow = normX[normX.length - 1];
  const nextProb = sigmoid(lastRow.reduce((s, v, f) => s + v * weights[f], bias)) * 100;

  return {
    testAccuracyPct: Number(((correct / testCount) * 100).toFixed(1)),
    trainSamples: split,
    testSamples: testCount,
    nextUpProbPct: Number(nextProb.toFixed(1)),
    signal: nextProb >= 56 ? 'BUY' : nextProb <= 44 ? 'SELL' : 'HOLD',
    brierScore: Number((brier / testCount).toFixed(3)),
    featureWeights: featNames.map((feature, f) => ({
      feature,
      weight: Number(weights[f].toFixed(3)),
    })),
    validationPoints,
  };
}

export function exportPythonMLPipeline(pair: ForexPair, stack: 'sklearn' | 'pytorch'): string {
  const clean = pair.replace('/', '');
  if (stack === 'sklearn') {
    return `# ${pair} Quantitative Pipeline — scikit-learn + statsmodels VAR
# Features: Kurtosis cleaning, Fourier harmonics, Taylor slope, TimeSeriesSplit CV
# IMPORTANT: Run on real broker OHLC CSV & forward-test on a DEMO account first.

import numpy as np
import pandas as pd
from scipy.stats import kurtosis
from sklearn.ensemble import GradientBoostingClassifier
from sklearn.model_selection import TimeSeriesSplit
from sklearn.metrics import accuracy_score
from statsmodels.tsa.api import VAR

df = pd.read_csv("${clean}_H1.csv")  # columns: time, open, high, low, close
df["ret"] = np.log(df["close"] / df["close"].shift(1))
df = df.dropna().reset_index(drop=True)

# 1. Kurtosis-based Quality Control (Winsorize fat-tail outliers)
raw_kurt = kurtosis(df["ret"], fisher=True)
mu, sigma = df["ret"].mean(), df["ret"].std()
z_limit = 2.6 if raw_kurt > 2.0 else 3.0
df["ret_clean"] = df["ret"].clip(mu - z_limit * sigma, mu + z_limit * sigma)

# 2. Engineered Features (no look-ahead)
df["lag1"] = df["ret_clean"].shift(1)
df["lag2"] = df["ret_clean"].shift(2)
df["mom3"] = df["ret_clean"].rolling(3).mean().shift(1)
df["vol10"] = df["ret_clean"].rolling(10).std().shift(1)
df["taylor_accel"] = df["lag1"] - df["lag2"]
df["target"] = (df["ret"] > 0).astype(int)
df = df.dropna()

features = ["lag1", "lag2", "mom3", "vol10", "taylor_accel"]
X, y = df[features].values, df["target"].values

# 3. Walk-Forward Time-Series Cross Validation
tscv = TimeSeriesSplit(n_splits=5)
scores = []
for tr, te in tscv.split(X):
    clf = GradientBoostingClassifier(n_estimators=120, max_depth=3, learning_rate=0.05)
    clf.fit(X[tr], y[tr])
    scores.append(accuracy_score(y[te], clf.predict(X[te])))

print(f"Raw excess kurtosis: {raw_kurt:.2f} | Mean walk-forward accuracy: {np.mean(scores):.3f}")
# Tip: Always subtract broker spread + slippage before trusting any ML edge.`;
  }

  return `# ${pair} Sequence Forecaster — PyTorch Transformer Encoder
# Trains strictly on chronological splits with dropout & early stopping.
# Connect to a DEMO broker API only after verifying positive expectancy post-fees.

import torch
import torch.nn as nn

class ForexTransformer(nn.Module):
    def __init__(self, num_features: int = 5, d_model: int = 32, nhead: int = 4, num_layers: int = 2):
        super().__init__()
        self.input_proj = nn.Linear(num_features, d_model)
        self.pos_emb = nn.Parameter(torch.randn(1, 64, d_model) * 0.02)
        layer = nn.TransformerEncoderLayer(
            d_model=d_model, nhead=nhead, dim_feedforward=64,
            dropout=0.25, batch_first=True
        )
        self.encoder = nn.TransformerEncoder(layer, num_layers=num_layers)
        self.head = nn.Sequential(nn.Linear(d_model, 1), nn.Sigmoid())

    def forward(self, x):
        seq_len = x.size(1)
        h = self.input_proj(x) + self.pos_emb[:, :seq_len, :]
        encoded = self.encoder(h)
        return self.head(encoded[:, -1, :])  # probability of positive next bar

if __name__ == "__main__":
    model = ForexTransformer(num_features=5)
    sample_batch = torch.randn(16, 32, 5)  # (batch, seq_len, features)
    probs = model(sample_batch)
    print("Output probabilities shape:", probs.shape)
`;
}
