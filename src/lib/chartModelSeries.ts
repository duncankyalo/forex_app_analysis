export interface BasicOhlc {
  o: number;
  h: number;
  l: number;
  c: number;
}

export interface ChartModelSeries {
  bbMid: number[];
  bbUpper: number[];
  bbLower: number[];
  macdHistPips: number[];
  rsi7: number[];
  hmmBullPct: number[];
  hmmChopPct: number[];
  hmmBearPct: number[];
  hmmRegime: Array<'BULL' | 'BEAR' | 'CHOP'>;
  garchVolBps: number[];
  garchLongRunBps: number;
  ofiFlow: number[];
  ofiCumDelta: number[];
}

function emaSeries(values: number[], period: number): number[] {
  if (!values.length) return [];
  const k = 2 / (period + 1);
  const out = [values[0]];
  for (let i = 1; i < values.length; i++) out.push(values[i] * k + out[i - 1] * (1 - k));
  return out;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
}

/**
 * Builds strictly causal per-bar series for plotting every quantitative model
 * directly on the price chart and synchronized sub-charts.
 */
export function computeChartModelSeries(
  bars: BasicOhlc[],
  pipSize: number,
  garchAlpha = 0.1,
  garchBeta = 0.84,
): ChartModelSeries {
  const n = bars.length;
  const closes = bars.map((b) => b.c);
  const safePip = Math.max(pipSize, 1e-9);

  // 1. Z-Score(20) / Bollinger ±2σ envelope
  const bbMid = new Array<number>(n).fill(0);
  const bbUpper = new Array<number>(n).fill(0);
  const bbLower = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    const start = Math.max(0, i - 19);
    const slice = closes.slice(start, i + 1);
    const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
    const variance = slice.reduce((a, b) => a + (b - mean) ** 2, 0) / slice.length;
    const std = Math.sqrt(variance);
    bbMid[i] = mean;
    bbUpper[i] = mean + 2 * std;
    bbLower[i] = mean - 2 * std;
  }

  // 2. MACD(8, 21, 5) histogram in pips
  const fast = emaSeries(closes, 8);
  const slow = emaSeries(closes, 21);
  const macdLine = closes.map((_, i) => fast[i] - slow[i]);
  const signalLine = emaSeries(macdLine, 5);
  const macdHistPips = macdLine.map((v, i) => Number(((v - signalLine[i]) / safePip).toFixed(2)));

  // 3. RSI(7)
  const rsi7 = new Array<number>(n).fill(50);
  if (n > 7) {
    let avgGain = 0;
    let avgLoss = 0;
    for (let i = 1; i <= 7; i++) {
      const diff = closes[i] - closes[i - 1];
      if (diff >= 0) avgGain += diff;
      else avgLoss -= diff;
    }
    avgGain /= 7;
    avgLoss /= 7;
    rsi7[7] = avgLoss === 0 ? 100 : Number((100 - 100 / (1 + avgGain / avgLoss)).toFixed(1));
    for (let i = 8; i < n; i++) {
      const diff = closes[i] - closes[i - 1];
      avgGain = (avgGain * 6 + (diff > 0 ? diff : 0)) / 7;
      avgLoss = (avgLoss * 6 + (diff < 0 ? -diff : 0)) / 7;
      rsi7[i] = avgLoss === 0 ? 100 : Number((100 - 100 / (1 + avgGain / avgLoss)).toFixed(1));
    }
  }

  // Returns for HMM & GARCH(1,1)
  const returns = new Array<number>(n).fill(0);
  for (let i = 1; i < n; i++) {
    returns[i] = closes[i - 1] > 0 ? Math.log(closes[i] / closes[i - 1]) : 0;
  }
  const meanR = n > 1 ? returns.slice(1).reduce((a, b) => a + b, 0) / (n - 1) : 0;
  const varR =
    n > 1
      ? Math.max(returns.slice(1).reduce((a, b) => a + (b - meanR) ** 2, 0) / (n - 1), 1e-12)
      : 1e-8;
  const sigma = Math.sqrt(varR);

  // 4. 3-State Gaussian HMM filtered posterior probabilities per bar
  const mus = [0.65 * sigma, -0.65 * sigma, 0];
  const sigmas = [0.95 * sigma, 0.95 * sigma, 1.3 * sigma];
  const trans = [
    [0.86, 0.04, 0.1],
    [0.04, 0.86, 0.1],
    [0.1, 0.1, 0.8],
  ];
  const gauss = (x: number, mu: number, s: number) => {
    const z = (x - mu) / s;
    return Math.exp(-0.5 * z * z) / (s * Math.sqrt(2 * Math.PI));
  };

  let probs = [1 / 3, 1 / 3, 1 / 3];
  const hmmBullPct = new Array<number>(n).fill(33);
  const hmmChopPct = new Array<number>(n).fill(34);
  const hmmBearPct = new Array<number>(n).fill(33);
  const hmmRegime: Array<'BULL' | 'BEAR' | 'CHOP'> = new Array(n).fill('CHOP');

  for (let i = 1; i < n; i++) {
    const next = [0, 0, 0];
    for (let to = 0; to < 3; to++) {
      let prior = 0;
      for (let from = 0; from < 3; from++) prior += probs[from] * trans[from][to];
      next[to] = prior * Math.max(1e-12, gauss(returns[i], mus[to], sigmas[to]));
    }
    const sum = next[0] + next[1] + next[2];
    probs = sum > 0 ? [next[0] / sum, next[1] / sum, next[2] / sum] : [1 / 3, 1 / 3, 1 / 3];
    const bPct = Math.round(probs[0] * 100);
    const sPct = Math.round(probs[1] * 100);
    const cPct = Math.max(0, 100 - bPct - sPct);
    hmmBullPct[i] = bPct;
    hmmBearPct[i] = sPct;
    hmmChopPct[i] = cPct;
    hmmRegime[i] = probs[0] >= probs[1] && probs[0] >= probs[2] ? 'BULL' : probs[1] >= probs[2] ? 'BEAR' : 'CHOP';
  }

  // 5. GARCH(1,1) conditional volatility curve in basis points
  const safeA = Math.min(0.25, Math.max(0.02, garchAlpha));
  const safeB = Math.min(0.95 - safeA, Math.max(0.5, garchBeta));
  const omega = varR * (1 - safeA - safeB);
  const garchVolBps = new Array<number>(n).fill(Number((sigma * 10_000).toFixed(2)));
  let v = varR;
  for (let i = 1; i < n; i++) {
    const eps = returns[i] - meanR;
    v = Math.max(1e-12, omega + safeA * eps * eps + safeB * v);
    garchVolBps[i] = Number((Math.sqrt(v) * 10_000).toFixed(2));
  }
  const garchLongRunBps = Number((sigma * 10_000).toFixed(2));

  // 6. Order-Flow Imbalance OHLC proxy & cumulative delta
  const ofiFlow = new Array<number>(n).fill(0);
  const ofiCumDelta = new Array<number>(n).fill(0);
  let runningDelta = 0;
  for (let i = 0; i < n; i++) {
    const winRanges = bars.slice(Math.max(0, i - 19), i + 1).map((b) => Math.max(0, b.h - b.l));
    const medRange = Math.max(median(winRanges), 1e-9);
    const range = Math.max(bars[i].h - bars[i].l, 1e-9);
    const clv = ((bars[i].c - bars[i].l) - (bars[i].h - bars[i].c)) / range;
    const rel = Math.max(0.25, Math.min(3, range / medRange));
    const f = Number((clv * rel).toFixed(2));
    ofiFlow[i] = f;
    runningDelta += f;
    ofiCumDelta[i] = Number(runningDelta.toFixed(2));
  }

  return {
    bbMid,
    bbUpper,
    bbLower,
    macdHistPips,
    rsi7,
    hmmBullPct,
    hmmChopPct,
    hmmBearPct,
    hmmRegime,
    garchVolBps,
    garchLongRunBps,
    ofiFlow,
    ofiCumDelta,
  };
}
