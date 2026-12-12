import type { Candle, ChartIndicatorsState, IndicatorSettingsConfig } from '../types/trading';

export interface TimeValuePoint {
  time: number;
  value: number;
}

export interface BollingerBandPoint {
  time: number;
  upper: number;
  middle: number;
  lower: number;
}

export interface SupertrendPoint {
  time: number;
  value: number;
  direction: 1 | -1;
  color: string;
}

export const DEFAULT_CHART_INDICATORS: ChartIndicatorsState = {
  ema8: false,
  ema13: false,
  ema20: true,
  ema50: true,
  ema100: false,
  ema200: false,
  ema500: false,
  rsi: false,
  macd: false,
  bollinger: false,
  atr: false,
  supertrend: false,
  vwap: false,
  volume: true,
};

export const DEFAULT_INDICATOR_SETTINGS: IndicatorSettingsConfig = {
  ema8Period: 8,
  ema13Period: 13,
  ema20Period: 20,
  ema50Period: 50,
  ema100Period: 100,
  ema200Period: 200,
  ema500Period: 500,
  rsiPeriod: 14,
  rsiOverbought: 70,
  rsiOversold: 30,
  macdFast: 12,
  macdSlow: 26,
  macdSignal: 9,
  bbPeriod: 20,
  bbStdDev: 2,
  atrPeriod: 14,
  atrSlMult: 1.5,
  atrTpMult: 3,
  supertrendPeriod: 10,
  supertrendMult: 3,
  volumeSmaPeriod: 20,
};

export function clampPeriod(val: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function clampDecimal(val: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Number(val.toFixed(2))));
}

export function calcSMA(points: TimeValuePoint[], period: number): TimeValuePoint[] {
  const p = Math.max(1, Math.round(period));
  if (points.length < p) return [];
  let sum = 0;
  for (let i = 0; i < p; i++) sum += points[i].value;
  const out: TimeValuePoint[] = [{ time: points[p - 1].time, value: sum / p }];
  for (let i = p; i < points.length; i++) {
    sum += points[i].value - points[i - p].value;
    out.push({ time: points[i].time, value: sum / p });
  }
  return out;
}

export function calcEMA(candles: Candle[], period: number): TimeValuePoint[] {
  const p = Math.max(1, Math.round(period));
  if (candles.length < p) return [];
  const k = 2 / (p + 1);
  let sum = 0;
  for (let i = 0; i < p; i++) sum += candles[i].close;
  let prev = sum / p;
  const out: TimeValuePoint[] = [{ time: candles[p - 1].time, value: prev }];
  for (let i = p; i < candles.length; i++) {
    prev = candles[i].close * k + prev * (1 - k);
    out.push({ time: candles[i].time, value: prev });
  }
  return out;
}

export function calcRSI(candles: Candle[], period = 14): TimeValuePoint[] {
  const p = Math.max(2, Math.round(period));
  if (candles.length <= p) return [];
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= p; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }
  let avgGain = gainSum / p;
  let avgLoss = lossSum / p;
  const out: TimeValuePoint[] = [
    {
      time: candles[p].time,
      value: avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss),
    },
  ];
  for (let i = p + 1; i < candles.length; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (p - 1) + gain) / p;
    avgLoss = (avgLoss * (p - 1) + loss) / p;
    out.push({
      time: candles[i].time,
      value: avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss),
    });
  }
  return out;
}

export function calcMACD(
  candles: Candle[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9
): {
  macd: TimeValuePoint[];
  signal: TimeValuePoint[];
  histogram: Array<{ time: number; value: number; color: string }>;
} {
  const fast = Math.max(2, Math.round(fastPeriod));
  const slow = Math.max(fast + 1, Math.round(slowPeriod));
  const sigP = Math.max(2, Math.round(signalPeriod));

  const emaFast = calcEMA(candles, fast);
  const emaSlow = calcEMA(candles, slow);
  const mapFast = new Map(emaFast.map((p) => [p.time, p.value]));
  const macd: TimeValuePoint[] = [];

  for (const ps of emaSlow) {
    const vf = mapFast.get(ps.time);
    if (vf !== undefined) {
      macd.push({ time: ps.time, value: vf - ps.value });
    }
  }

  if (macd.length < sigP) return { macd, signal: [], histogram: [] };

  const k = 2 / (sigP + 1);
  let sum = 0;
  for (let i = 0; i < sigP; i++) sum += macd[i].value;
  let prev = sum / sigP;
  const signal: TimeValuePoint[] = [{ time: macd[sigP - 1].time, value: prev }];
  const firstHist = macd[sigP - 1].value - prev;
  const histogram: Array<{ time: number; value: number; color: string }> = [
    {
      time: macd[sigP - 1].time,
      value: firstHist,
      color: firstHist >= 0 ? 'rgba(0, 214, 143, 0.72)' : 'rgba(255, 77, 90, 0.72)',
    },
  ];

  for (let i = sigP; i < macd.length; i++) {
    prev = macd[i].value * k + prev * (1 - k);
    const hist = macd[i].value - prev;
    signal.push({ time: macd[i].time, value: prev });
    histogram.push({
      time: macd[i].time,
      value: hist,
      color: hist >= 0 ? 'rgba(0, 214, 143, 0.72)' : 'rgba(255, 77, 90, 0.72)',
    });
  }

  return { macd, signal, histogram };
}

export function calcBollingerBands(
  candles: Candle[],
  period = 20,
  stdDevMult = 2
): BollingerBandPoint[] {
  const p = Math.max(2, Math.round(period));
  const mult = Math.max(0.5, stdDevMult);
  if (candles.length < p) return [];
  const out: BollingerBandPoint[] = [];
  for (let i = p - 1; i < candles.length; i++) {
    let sum = 0;
    for (let j = i - p + 1; j <= i; j++) sum += candles[j].close;
    const mean = sum / p;
    let varSum = 0;
    for (let j = i - p + 1; j <= i; j++) {
      const diff = candles[j].close - mean;
      varSum += diff * diff;
    }
    const sd = Math.sqrt(varSum / p);
    out.push({
      time: candles[i].time,
      upper: mean + mult * sd,
      middle: mean,
      lower: mean - mult * sd,
    });
  }
  return out;
}

export function calcATR(candles: Candle[], period = 14): TimeValuePoint[] {
  const p = Math.max(2, Math.round(period));
  if (candles.length <= p) return [];
  const trs: number[] = new Array(candles.length).fill(0);
  trs[0] = candles[0].high - candles[0].low;
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const prevClose = candles[i - 1].close;
    trs[i] = Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
  }

  let sum = 0;
  for (let i = 1; i <= p; i++) sum += trs[i];
  let atr = sum / p;
  const out: TimeValuePoint[] = [{ time: candles[p].time, value: atr }];
  for (let i = p + 1; i < candles.length; i++) {
    atr = (atr * (p - 1) + trs[i]) / p;
    out.push({ time: candles[i].time, value: atr });
  }
  return out;
}

export function calcSupertrend(
  candles: Candle[],
  period = 10,
  multiplier = 3
): SupertrendPoint[] {
  const p = Math.max(2, Math.round(period));
  const mult = Math.max(0.5, multiplier);
  if (candles.length <= p) return [];

  const atrList = calcATR(candles, p);
  const atrByTime = new Map(atrList.map((a) => [a.time, a.value]));
  const out: SupertrendPoint[] = [];

  let prevFinalUpper = 0;
  let prevFinalLower = 0;
  let prevDir: 1 | -1 = 1;
  let initialized = false;

  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const atr = atrByTime.get(c.time);
    if (atr === undefined) continue;

    const hl2 = (c.high + c.low) / 2;
    const basicUpper = hl2 + mult * atr;
    const basicLower = hl2 - mult * atr;
    const prevClose = candles[i - 1].close;

    if (!initialized) {
      prevFinalUpper = basicUpper;
      prevFinalLower = basicLower;
      prevDir = c.close >= hl2 ? 1 : -1;
      initialized = true;
      out.push({
        time: c.time,
        value: prevDir === 1 ? prevFinalLower : prevFinalUpper,
        direction: prevDir,
        color: prevDir === 1 ? '#00D68F' : '#FF4D5A',
      });
      continue;
    }

    const finalUpper =
      basicUpper < prevFinalUpper || prevClose > prevFinalUpper ? basicUpper : prevFinalUpper;
    const finalLower =
      basicLower > prevFinalLower || prevClose < prevFinalLower ? basicLower : prevFinalLower;

    let dir: 1 | -1 = prevDir;
    if (prevDir === 1 && c.close < finalLower) {
      dir = -1;
    } else if (prevDir === -1 && c.close > finalUpper) {
      dir = 1;
    }

    prevFinalUpper = finalUpper;
    prevFinalLower = finalLower;
    prevDir = dir;

    out.push({
      time: c.time,
      value: dir === 1 ? finalLower : finalUpper,
      direction: dir,
      color: dir === 1 ? '#00D68F' : '#FF4D5A',
    });
  }

  return out;
}

export function calcVWAP(candles: Candle[]): TimeValuePoint[] {
  if (candles.length === 0) return [];
  const out: TimeValuePoint[] = [];
  let currentDayKey = '';
  let cumPV = 0;
  let cumVol = 0;

  for (const c of candles) {
    const d = new Date(c.time * 1000);
    const dayKey = `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`;
    if (dayKey !== currentDayKey) {
      currentDayKey = dayKey;
      cumPV = 0;
      cumVol = 0;
    }
    const typical = (c.high + c.low + c.close) / 3;
    const vol = c.volume > 0 ? c.volume : 1;
    cumPV += typical * vol;
    cumVol += vol;
    out.push({
      time: c.time,
      value: cumVol > 0 ? cumPV / cumVol : typical,
    });
  }

  return out;
}
