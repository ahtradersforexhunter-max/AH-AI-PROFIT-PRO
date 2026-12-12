import type { ISeriesApi } from 'lightweight-charts';
import type {
  AiDrawingCategory,
  Candle,
  ChartColorThemeConfig,
  ChartDrawing,
  ChartDrawingType,
  ChartLayersState,
  DrawingLineStyle,
  FibLevelConfig,
  TechnicalSnapshot,
  Timeframe,
  TradeSignal,
} from '../types/trading';
import { DEFAULT_CHART_THEME } from './chartThemes';
import {
  applyCanvasDashStyle,
  DEFAULT_FIB_EXTENSION_LEVELS,
  DEFAULT_FIB_FAN_ARC_LEVELS,
  DEFAULT_FIB_RETRACEMENT_LEVELS,
  getDefaultStyleForTool,
} from './drawingCustomization';

export interface ChartPoint {
  time: number;
  price: number;
}

export const TF_STEP_SECONDS: Record<Timeframe, number> = {
  '1m': 60,
  '3m': 180,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1H': 3600,
  '2H': 7200,
  '4H': 14400,
  '1D': 86400,
  '1W': 604800,
  '1M': 2592000,
};

export function getNominalCandleStepSec(candles: Candle[], timeframe: Timeframe = '15m'): number {
  const fallback = TF_STEP_SECONDS[timeframe] || 900;
  if (candles.length < 2) return fallback;
  const start = Math.max(1, candles.length - 32);
  const deltas: number[] = [];
  for (let i = start; i < candles.length; i++) {
    const dt = candles[i].time - candles[i - 1].time;
    if (dt > 0 && Number.isFinite(dt)) deltas.push(dt);
  }
  if (deltas.length === 0) return fallback;
  deltas.sort((a, b) => a - b);
  return deltas[Math.floor(deltas.length / 2)] || fallback;
}

export function timeToLogicalIndex(t: number, candles: Candle[], stepSec: number): number | null {
  if (!Number.isFinite(t) || candles.length === 0) return null;
  const safeStep = stepSec > 0 ? stepSec : 900;
  const n = candles.length;
  if (t <= candles[0].time) {
    return -((candles[0].time - t) / safeStep);
  }
  if (t >= candles[n - 1].time) {
    return n - 1 + (t - candles[n - 1].time) / safeStep;
  }
  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time === t) return mid;
    if (candles[mid].time < t) lo = mid;
    else hi = mid;
  }
  if (candles[lo].time === t) return lo;
  if (candles[hi].time === t) return hi;
  const span = candles[hi].time - candles[lo].time;
  return span > 0 ? lo + (t - candles[lo].time) / span : lo;
}

export function logicalIndexToTime(logical: number, candles: Candle[], stepSec: number): number | null {
  if (!Number.isFinite(logical) || candles.length === 0) return null;
  const safeStep = stepSec > 0 ? stepSec : 900;
  const n = candles.length;
  if (logical <= 0) {
    return Math.round(candles[0].time + logical * safeStep);
  }
  if (logical >= n - 1) {
    return Math.round(candles[n - 1].time + (logical - (n - 1)) * safeStep);
  }
  const lo = Math.floor(logical);
  const hi = Math.min(n - 1, lo + 1);
  const frac = logical - lo;
  return Math.round(candles[lo].time + frac * (candles[hi].time - candles[lo].time));
}

export function resolveSignalAnchorTime(signal: TradeSignal, candles: Candle[], stepSec: number): number {
  const safeStep = stepSec > 0 ? stepSec : 900;
  const rawTs = signal.createdAt || signal.marketTimestamp;
  const parsedMs = rawTs ? Date.parse(rawTs) : NaN;
  if (Number.isFinite(parsedMs) && parsedMs > 0) {
    const sigSec = Math.floor(parsedMs / 1000);
    if (candles.length > 0 && sigSec >= candles[0].time && sigSec <= candles[candles.length - 1].time + safeStep) {
      let chosen = candles[0].time;
      for (let i = candles.length - 1; i >= 0; i--) {
        if (candles[i].time <= sigSec) {
          chosen = candles[i].time;
          break;
        }
      }
      return chosen;
    }
    return Math.floor(sigSec / safeStep) * safeStep;
  }
  if (candles.length > 0) {
    return candles[candles.length - 1].time - safeStep * 2;
  }
  return Math.floor(Date.now() / 1000);
}

export function normalizeChartDrawing(
  d: ChartDrawing,
  defaults?: { symbol?: string; timeframe?: Timeframe; stepSec?: number }
): ChartDrawing {
  const pts = Array.isArray(d.points) ? d.points.map((p) => ({ time: p.time, price: p.price })) : [];
  const tf = d.timeframe || defaults?.timeframe;
  const stepSec = defaults?.stepSec || (tf ? TF_STEP_SECONDS[tf] : 900);
  const firstPt = pts[0];
  const lastPt = pts[pts.length - 1];
  const isRR =
    d.type === 'long_pos' ||
    d.type === 'short_pos' ||
    d.type === 'rr_tool' ||
    d.type === 'entry_sl_tp';

  let startTime = d.startTime;
  let endTime = d.endTime;
  if (firstPt) {
    if (typeof startTime !== 'number' || !Number.isFinite(startTime)) {
      startTime = firstPt.time;
    }
    if (isRR) {
      const p2 = pts[2];
      if (p2 && p2.time !== firstPt.time) {
        endTime = p2.time;
      } else if (typeof endTime !== 'number' || !Number.isFinite(endTime) || endTime === startTime) {
        endTime = startTime + stepSec * 14;
      }
      if (pts.length >= 2 && (!pts[2] || pts[2].time !== endTime)) {
        const tpPrice = d.tp3 ?? pts[2]?.price ?? firstPt.price;
        pts[2] = { time: endTime, price: tpPrice };
      }
    } else if (typeof endTime !== 'number' || !Number.isFinite(endTime)) {
      endTime = lastPt && lastPt.time !== startTime ? lastPt.time : startTime + (d.type === 'sl_tool' ? stepSec * 10 : 0);
    }
  }

  const startPrice =
    typeof d.startPrice === 'number' && Number.isFinite(d.startPrice)
      ? d.startPrice
      : firstPt?.price;
  const endPrice =
    typeof d.endPrice === 'number' && Number.isFinite(d.endPrice)
      ? d.endPrice
      : isRR
      ? d.tp3 ?? lastPt?.price
      : lastPt?.price;

  return {
    ...d,
    symbol: d.symbol || defaults?.symbol,
    timeframe: tf,
    points: pts,
    startTime,
    endTime,
    startPrice,
    endPrice,
    createdAt: d.createdAt || new Date().toISOString(),
  };
}

export interface HitResult {
  id: string;
  mode: 'point' | 'move' | 'rect_corner' | 'rr_width';
  pointIndex?: number;
  corner?: 'tl' | 'tr' | 'bl' | 'br';
}

export const BOX_DRAWING_TYPES = new Set<ChartDrawingType>([
  'rectangle',
  'price_range',
  'date_price_range',
  'gann_box',
  'sr_zone',
  'ict_fvg',
  'ict_ifvg',
  'ict_bull_ob',
  'ict_bear_ob',
  'ict_breaker',
  'ict_mitigation',
  'ict_bpr',
  'ict_liquidity_zone',
  'ict_premium_discount',
  'ict_asia_hl',
  'ict_london_hl',
  'ict_ny_hl',
  'smc_supply',
  'smc_demand',
  'smc_displacement',
]);

export const HORIZONTAL_LINE_TOOL_TYPES = new Set<ChartDrawingType>([
  'horizontal',
  'ict_bsl',
  'ict_ssl',
  'ict_eqh',
  'ict_eql',
  'ict_pdh',
  'ict_pdl',
  'ict_pwh',
  'ict_pwl',
]);

export const SMC_SEGMENT_TOOL_TYPES = new Set<ChartDrawingType>([
  'smc_bos',
  'smc_choch',
  'smc_mss',
  'smc_internal',
  'smc_external',
  'smc_inducement',
]);

export const SMC_MARKER_TOOL_TYPES = new Set<ChartDrawingType>([
  'smc_swing_high',
  'smc_swing_low',
  'smc_sweep',
]);

export function isZoneBoxToolType(type: ChartDrawingType): boolean {
  return BOX_DRAWING_TYPES.has(type);
}

export function isHorizontalLineToolType(type: ChartDrawingType): boolean {
  return HORIZONTAL_LINE_TOOL_TYPES.has(type);
}

export function isSmcSegmentToolType(type: ChartDrawingType): boolean {
  return SMC_SEGMENT_TOOL_TYPES.has(type);
}

export function isSmcMarkerToolType(type: ChartDrawingType): boolean {
  return SMC_MARKER_TOOL_TYPES.has(type);
}

export function isIctOrSmcToolType(type: ChartDrawingType): boolean {
  return type.startsWith('ict_') || type.startsWith('smc_');
}

export function isSessionRefToolType(type: ChartDrawingType): boolean {
  return (
    type === 'ict_pdh' ||
    type === 'ict_pdl' ||
    type === 'ict_pwh' ||
    type === 'ict_pwl' ||
    type === 'ict_asia_hl' ||
    type === 'ict_london_hl' ||
    type === 'ict_ny_hl'
  );
}

const DEFAULT_DRAWING_LABELS: Partial<Record<ChartDrawingType, string>> = {
  sr_zone: 'S/R Zone',
  sl_tool: 'Stop Loss',
  tp_tool: 'Take Profit',
  ict_fvg: 'FVG',
  ict_ifvg: 'IFVG',
  ict_bull_ob: 'Bullish OB',
  ict_bear_ob: 'Bearish OB',
  ict_breaker: 'Breaker Block',
  ict_mitigation: 'Mitigation Block',
  ict_bpr: 'BPR',
  ict_liquidity_zone: 'Liquidity Zone',
  ict_bsl: 'BSL (Buy-Side Liq)',
  ict_ssl: 'SSL (Sell-Side Liq)',
  ict_eqh: 'EQH',
  ict_eql: 'EQL',
  ict_premium_discount: 'Premium / Discount',
  ict_pdh: 'PDH',
  ict_pdl: 'PDL',
  ict_pwh: 'PWH',
  ict_pwl: 'PWL',
  ict_asia_hl: 'Asia H/L',
  ict_london_hl: 'London H/L',
  ict_ny_hl: 'NY H/L',
  smc_bos: 'BOS',
  smc_choch: 'CHoCH',
  smc_mss: 'MSS',
  smc_swing_high: 'Swing High',
  smc_swing_low: 'Swing Low',
  smc_internal: 'Internal Structure',
  smc_external: 'External Structure',
  smc_supply: 'Supply Zone',
  smc_demand: 'Demand Zone',
  smc_inducement: 'IDM (Inducement)',
  smc_displacement: 'Displacement',
  smc_sweep: 'Liquidity Sweep',
};

export function getDefaultDrawingLabel(type: ChartDrawingType): string {
  return DEFAULT_DRAWING_LABELS[type] || type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatCompactChartTime(unixSec: number): string {
  if (!Number.isFinite(unixSec) || unixSec <= 0) return '';
  const d = new Date(unixSec * 1000);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${mi}`;
}

export interface RRSimulationResult {
  side: 'LONG' | 'SHORT';
  entry: number;
  sl: number;
  tp: number;
  tp1: number;
  tp2: number;
  tp3: number;
  riskDist: number;
  rewardDist: number;
  rrRatio: number;
  tp1R: number;
  tp2R: number;
  tp3R: number;
  riskPips: number;
  rewardPips: number;
  riskPricePct: number;
  rewardPricePct: number;
  accountBalance: number;
  riskPct: number;
  riskAmount: number;
  lotSize: number;
  lotText: string;
  potentialProfit: number;
  potentialLoss: number;
  tp1Hit: boolean;
  tp2Hit: boolean;
  tp3Hit: boolean;
  partialStatus: 'NONE' | 'TP1_HIT' | 'TP2_HIT' | 'TP3_HIT' | 'STOP_HIT';
  status: 'TARGET_HIT' | 'STOP_HIT' | 'OPEN';
  closedPnl: number;
  openPnl: number;
}

export function formatLotSize(lot: number): string {
  if (!Number.isFinite(lot) || lot <= 0) return '0.00 lot';
  if (lot < 0.1) return `${lot.toFixed(3)} lot`;
  if (lot < 10) return `${lot.toFixed(2)} lot`;
  return `${lot.toFixed(1)} lot`;
}

export function evaluateRRSimulation(params: {
  drawing: ChartDrawing;
  candles: Candle[];
  decimals: number;
  instrument?: { pipSize?: number; contractSize?: number };
  defaultBalance?: number;
}): RRSimulationResult | null {
  const { drawing: d, candles, decimals, instrument, defaultBalance = 1000 } = params;
  if (d.points.length < 2) return null;
  const entry = d.points[0].price;
  const sl = d.points[1].price;
  const side: 'LONG' | 'SHORT' =
    d.side ||
    (d.type === 'short_pos'
      ? 'SHORT'
      : d.type === 'long_pos'
      ? 'LONG'
      : sl > entry
      ? 'SHORT'
      : 'LONG');

  const minStep = Math.pow(10, -decimals);
  const riskDist = Math.max(Math.abs(entry - sl), minStep);
  let tp3 = d.tp3 ?? d.points[2]?.price ?? (side === 'LONG' ? entry + riskDist * 2 : entry - riskDist * 2);
  if (side === 'LONG' && tp3 <= entry) tp3 = entry + riskDist * 2;
  if (side === 'SHORT' && tp3 >= entry) tp3 = entry - riskDist * 2;
  const tp = tp3;

  const rewardDist = Math.max(Math.abs(tp3 - entry), 0);
  const sign = side === 'LONG' ? 1 : -1;
  let tp1 = typeof d.tp1 === 'number' && Number.isFinite(d.tp1) ? d.tp1 : entry + sign * rewardDist * 0.4;
  let tp2 = typeof d.tp2 === 'number' && Number.isFinite(d.tp2) ? d.tp2 : entry + sign * rewardDist * 0.7;
  if (side === 'LONG') {
    if (tp1 <= entry || tp1 > tp3) tp1 = entry + rewardDist * 0.4;
    if (tp2 <= tp1 || tp2 > tp3) tp2 = Math.min(tp3, tp1 + (tp3 - tp1) * 0.5);
  } else {
    if (tp1 >= entry || tp1 < tp3) tp1 = entry - rewardDist * 0.4;
    if (tp2 >= tp1 || tp2 < tp3) tp2 = Math.max(tp3, tp1 - (tp1 - tp3) * 0.5);
  }

  const rrRatio = riskDist > 0 ? rewardDist / riskDist : 0;
  const tp1R = riskDist > 0 ? Math.abs(tp1 - entry) / riskDist : 0;
  const tp2R = riskDist > 0 ? Math.abs(tp2 - entry) / riskDist : 0;
  const tp3R = rrRatio;

  const pipSize =
    instrument?.pipSize && instrument.pipSize > 0
      ? instrument.pipSize
      : decimals >= 4
      ? 0.0001
      : decimals === 2
      ? 0.1
      : 1;
  const contractSize =
    instrument?.contractSize && instrument.contractSize > 0
      ? instrument.contractSize
      : decimals >= 4
      ? 100000
      : 100;

  const riskPips = riskDist / pipSize;
  const rewardPips = rewardDist / pipSize;
  const riskPricePct = entry > 0 ? (riskDist / entry) * 100 : 0;
  const rewardPricePct = entry > 0 ? (rewardDist / entry) * 100 : 0;

  const accountBalance = d.accountBalance && d.accountBalance > 0 ? d.accountBalance : defaultBalance;
  const riskPct = d.riskPct && d.riskPct > 0 ? d.riskPct : 1;
  const riskAmount = (accountBalance * riskPct) / 100;
  const lotSize = riskDist > 0 ? riskAmount / (riskDist * contractSize) : 0;
  const lotText = formatLotSize(lotSize);
  const potentialLoss = riskAmount;
  const potentialProfit = riskAmount * rrRatio;

  const entryTime = d.points[0].time;
  let status: RRSimulationResult['status'] = 'OPEN';
  let closedPnl = 0;
  let tp1Hit = false;
  let tp2Hit = false;
  let tp3Hit = false;

  for (const c of candles) {
    if (c.time < entryTime) continue;
    if (side === 'LONG') {
      if (c.high >= tp1) tp1Hit = true;
      if (c.high >= tp2) tp2Hit = true;
      if (c.low <= sl) {
        status = 'STOP_HIT';
        closedPnl = -potentialLoss;
        break;
      }
      if (c.high >= tp3) {
        tp3Hit = true;
        status = 'TARGET_HIT';
        closedPnl = potentialProfit;
        break;
      }
    } else {
      if (c.low <= tp1) tp1Hit = true;
      if (c.low <= tp2) tp2Hit = true;
      if (c.high >= sl) {
        status = 'STOP_HIT';
        closedPnl = -potentialLoss;
        break;
      }
      if (c.low <= tp3) {
        tp3Hit = true;
        status = 'TARGET_HIT';
        closedPnl = potentialProfit;
        break;
      }
    }
  }

  const partialStatus: RRSimulationResult['partialStatus'] = tp3Hit
    ? 'TP3_HIT'
    : status === 'STOP_HIT'
    ? 'STOP_HIT'
    : tp2Hit
    ? 'TP2_HIT'
    : tp1Hit
    ? 'TP1_HIT'
    : 'NONE';

  const lastClose = candles.length > 0 ? candles[candles.length - 1].close : entry;
  const openMove = side === 'LONG' ? lastClose - entry : entry - lastClose;
  const openR = riskDist > 0 ? openMove / riskDist : 0;
  const openPnl = status === 'OPEN' ? openR * riskAmount : closedPnl;

  return {
    side,
    entry,
    sl,
    tp,
    tp1,
    tp2,
    tp3,
    riskDist,
    rewardDist,
    rrRatio,
    tp1R,
    tp2R,
    tp3R,
    riskPips,
    rewardPips,
    riskPricePct,
    rewardPricePct,
    accountBalance,
    riskPct,
    riskAmount,
    lotSize,
    lotText,
    potentialProfit,
    potentialLoss,
    tp1Hit,
    tp2Hit,
    tp3Hit,
    partialStatus,
    status,
    closedPnl,
    openPnl,
  };
}

export interface StopLossEvaluation {
  slPrice: number;
  entryRef: number;
  side: 'LONG' | 'SHORT';
  distance: number;
  pctDistance: number;
  pips: number;
  atr14: number;
  atrMultiple: number;
  atrRefSl: number;
  swingRefPrice: number | null;
  swingRefLabel: string;
  isWrongSide: boolean;
  invalidationExplanation: string;
}

export function computeAtrFromCandles(candles: Candle[], period = 14): number {
  if (candles.length < 2) return 0;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const p = candles[i - 1];
    trs.push(Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close)));
  }
  const slice = trs.slice(-period);
  if (slice.length === 0) return 0;
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

export function evaluateStopLossTool(params: {
  drawing: ChartDrawing;
  candles: Candle[];
  decimals: number;
  instrument?: { pipSize?: number; contractSize?: number };
  technical?: TechnicalSnapshot | null;
}): StopLossEvaluation | null {
  const { drawing: d, candles, decimals, instrument, technical } = params;
  if (!d.points[0]) return null;
  const slPrice = d.points[0].price;
  const latestClose = candles.length > 0 ? candles[candles.length - 1].close : slPrice;
  const entryRef = d.slEntryPrice && d.slEntryPrice > 0 ? d.slEntryPrice : latestClose;
  const side: 'LONG' | 'SHORT' = d.side || (slPrice <= entryRef ? 'LONG' : 'SHORT');
  const distance = Math.abs(entryRef - slPrice);
  const pctDistance = entryRef > 0 ? (distance / entryRef) * 100 : 0;
  const pipSize =
    instrument?.pipSize && instrument.pipSize > 0
      ? instrument.pipSize
      : decimals >= 4
      ? 0.0001
      : decimals === 2
      ? 0.1
      : 1;
  const pips = distance / pipSize;

  const atr14 =
    technical?.atr14 && technical.atr14 > 0 ? technical.atr14 : computeAtrFromCandles(candles, 14);
  const atrMultiple = atr14 > 0 ? distance / atr14 : 0;
  const atrRefSl = side === 'LONG' ? entryRef - atr14 * 1.5 : entryRef + atr14 * 1.5;

  // Nearest structural swing invalidation from recent candles
  const window = candles.slice(-60);
  let swingRefPrice: number | null = null;
  if (window.length >= 5) {
    if (side === 'LONG') {
      const swingLows: number[] = [];
      for (let i = 2; i < window.length - 2; i++) {
        if (
          window[i].low <= window[i - 1].low &&
          window[i].low <= window[i - 2].low &&
          window[i].low <= window[i + 1].low &&
          window[i].low <= window[i + 2].low &&
          window[i].low < entryRef
        ) {
          swingLows.push(window[i].low);
        }
      }
      if (swingLows.length > 0) {
        swingRefPrice = swingLows.reduce((best, val) => (val > best ? val : best), -Infinity);
      } else {
        swingRefPrice = Math.min(...window.slice(-20).map((c) => c.low));
      }
    } else {
      const swingHighs: number[] = [];
      for (let i = 2; i < window.length - 2; i++) {
        if (
          window[i].high >= window[i - 1].high &&
          window[i].high >= window[i - 2].high &&
          window[i].high >= window[i + 1].high &&
          window[i].high >= window[i + 2].high &&
          window[i].high > entryRef
        ) {
          swingHighs.push(window[i].high);
        }
      }
      if (swingHighs.length > 0) {
        swingRefPrice = swingHighs.reduce((best, val) => (val < best ? val : best), Infinity);
      } else {
        swingRefPrice = Math.max(...window.slice(-20).map((c) => c.high));
      }
    }
  }

  const swingRefLabel =
    swingRefPrice !== null
      ? `${side === 'LONG' ? 'Swing Low' : 'Swing High'} ${swingRefPrice.toFixed(decimals)}`
      : 'No swing detected';

  const isWrongSide = (side === 'LONG' && slPrice >= entryRef) || (side === 'SHORT' && slPrice <= entryRef);

  const invalidationExplanation = isWrongSide
    ? `Warning: SL (${slPrice.toFixed(decimals)}) is on the wrong side of ${side} Entry Ref (${entryRef.toFixed(decimals)}).`
    : side === 'LONG'
    ? `Bullish setup invalidated if price trades at or below ${slPrice.toFixed(decimals)} (${pctDistance.toFixed(2)}% / ${atr14 > 0 ? `${atrMultiple.toFixed(2)}x ATR` : `${pips.toFixed(1)}p`}). Fixed stop — never widen SL to avoid a loss.`
    : `Bearish setup invalidated if price trades at or above ${slPrice.toFixed(decimals)} (${pctDistance.toFixed(2)}% / ${atr14 > 0 ? `${atrMultiple.toFixed(2)}x ATR` : `${pips.toFixed(1)}p`}). Fixed stop — never widen SL to avoid a loss.`;

  return {
    slPrice,
    entryRef,
    side,
    distance,
    pctDistance,
    pips,
    atr14,
    atrMultiple,
    atrRefSl,
    swingRefPrice,
    swingRefLabel,
    isWrongSide,
    invalidationExplanation,
  };
}

export interface TakeProfitEvaluation {
  entryRef: number;
  slRef: number | null;
  side: 'LONG' | 'SHORT';
  tp1: number;
  tp2: number;
  tp3: number;
  tp1Dist: number;
  tp2Dist: number;
  tp3Dist: number;
  tp1Pct: number;
  tp2Pct: number;
  tp3Pct: number;
  rr1: number | null;
  rr2: number | null;
  rr3: number | null;
  tp1Hit: boolean;
  tp2Hit: boolean;
  tp3Hit: boolean;
  slHit: boolean;
  partialStatus: 'PENDING' | 'TP1_HIT' | 'TP2_HIT' | 'TP3_HIT' | 'STOP_HIT';
  histWins: number;
  histTotal: number;
  histWinRatePct: number | null;
}

export function evaluateTakeProfitTool(params: {
  drawing: ChartDrawing;
  candles: Candle[];
  decimals: number;
}): TakeProfitEvaluation | null {
  const { drawing: d, candles, decimals } = params;
  if (!d.points[0]) return null;
  const entryRef = d.points[0].price;
  const minStep = Math.pow(10, -decimals);
  const rawPrimaryTp =
    typeof d.tp3 === 'number' && Number.isFinite(d.tp3)
      ? d.tp3
      : d.points[1]?.price ?? entryRef + minStep * 20;
  const side: 'LONG' | 'SHORT' = d.side || (rawPrimaryTp >= entryRef ? 'LONG' : 'SHORT');
  const sign = side === 'LONG' ? 1 : -1;
  const tp3 =
    side === 'LONG'
      ? Math.max(rawPrimaryTp, entryRef + minStep)
      : Math.min(rawPrimaryTp, entryRef - minStep);
  const totalDist = Math.abs(tp3 - entryRef);
  let tp1 = typeof d.tp1 === 'number' && Number.isFinite(d.tp1) ? d.tp1 : entryRef + sign * totalDist * 0.4;
  let tp2 = typeof d.tp2 === 'number' && Number.isFinite(d.tp2) ? d.tp2 : entryRef + sign * totalDist * 0.7;
  if (side === 'LONG') {
    if (tp1 <= entryRef || tp1 > tp3) tp1 = entryRef + totalDist * 0.4;
    if (tp2 <= tp1 || tp2 > tp3) tp2 = Math.min(tp3, tp1 + (tp3 - tp1) * 0.5);
  } else {
    if (tp1 >= entryRef || tp1 < tp3) tp1 = entryRef - totalDist * 0.4;
    if (tp2 >= tp1 || tp2 < tp3) tp2 = Math.max(tp3, tp1 - (tp1 - tp3) * 0.5);
  }

  const slRef =
    typeof d.slRefPrice === 'number' && Number.isFinite(d.slRefPrice) && d.slRefPrice > 0
      ? d.slRefPrice
      : null;
  const riskDist =
    slRef !== null && ((side === 'LONG' && slRef < entryRef) || (side === 'SHORT' && slRef > entryRef))
      ? Math.abs(entryRef - slRef)
      : null;

  const tp1Dist = Math.abs(tp1 - entryRef);
  const tp2Dist = Math.abs(tp2 - entryRef);
  const tp3Dist = Math.abs(tp3 - entryRef);
  const tp1Pct = entryRef > 0 ? (tp1Dist / entryRef) * 100 : 0;
  const tp2Pct = entryRef > 0 ? (tp2Dist / entryRef) * 100 : 0;
  const tp3Pct = entryRef > 0 ? (tp3Dist / entryRef) * 100 : 0;

  const rr1 = riskDist && riskDist > 0 ? tp1Dist / riskDist : null;
  const rr2 = riskDist && riskDist > 0 ? tp2Dist / riskDist : null;
  const rr3 = riskDist && riskDist > 0 ? tp3Dist / riskDist : null;

  const entryTime = d.points[0].time;
  let tp1Hit = false;
  let tp2Hit = false;
  let tp3Hit = false;
  let slHit = false;

  for (const c of candles) {
    if (c.time < entryTime) continue;
    if (side === 'LONG') {
      if (c.high >= tp1) tp1Hit = true;
      if (c.high >= tp2) tp2Hit = true;
      if (slRef !== null && c.low <= slRef) {
        slHit = true;
        break;
      }
      if (c.high >= tp3) {
        tp3Hit = true;
        break;
      }
    } else {
      if (c.low <= tp1) tp1Hit = true;
      if (c.low <= tp2) tp2Hit = true;
      if (slRef !== null && c.high >= slRef) {
        slHit = true;
        break;
      }
      if (c.low <= tp3) {
        tp3Hit = true;
        break;
      }
    }
  }

  const partialStatus: TakeProfitEvaluation['partialStatus'] = tp3Hit
    ? 'TP3_HIT'
    : slHit
    ? 'STOP_HIT'
    : tp2Hit
    ? 'TP2_HIT'
    : tp1Hit
    ? 'TP1_HIT'
    : 'PENDING';

  // Historical target reach performance computed purely from loaded prior candles
  const histCandles = candles.filter((c) => c.time < entryTime);
  let histWins = 0;
  let histTotal = 0;
  const evalRisk = riskDist && riskDist > 0 ? riskDist : tp1Dist;
  const evalTarget = tp1Dist;
  if (histCandles.length >= 25 && evalTarget > 0 && evalRisk > 0) {
    for (let i = 2; i < histCandles.length - 12; i += 6) {
      const base = histCandles[i].close;
      let outcome: 'WIN' | 'LOSS' | null = null;
      for (let j = i + 1; j < Math.min(histCandles.length, i + 25); j++) {
        const bar = histCandles[j];
        if (side === 'LONG') {
          if (bar.low <= base - evalRisk) {
            outcome = 'LOSS';
            break;
          }
          if (bar.high >= base + evalTarget) {
            outcome = 'WIN';
            break;
          }
        } else {
          if (bar.high >= base + evalRisk) {
            outcome = 'LOSS';
            break;
          }
          if (bar.low <= base - evalTarget) {
            outcome = 'WIN';
            break;
          }
        }
      }
      if (outcome) {
        histTotal += 1;
        if (outcome === 'WIN') histWins += 1;
      }
    }
  }

  return {
    entryRef,
    slRef,
    side,
    tp1,
    tp2,
    tp3,
    tp1Dist,
    tp2Dist,
    tp3Dist,
    tp1Pct,
    tp2Pct,
    tp3Pct,
    rr1,
    rr2,
    rr3,
    tp1Hit,
    tp2Hit,
    tp3Hit,
    slHit,
    partialStatus,
    histWins,
    histTotal,
    histWinRatePct: histTotal > 0 ? Math.round((histWins / histTotal) * 100) : null,
  };
}

export interface SessionRangeLevel {
  high: number;
  low: number;
  startTime: number;
  endTime: number;
}

export interface SessionReferenceLevels {
  pdh: number | null;
  pdl: number | null;
  pwh: number | null;
  pwl: number | null;
  asia: SessionRangeLevel | null;
  london: SessionRangeLevel | null;
  ny: SessionRangeLevel | null;
}

export function computeSessionReferenceLevels(
  candles: Candle[],
  technical?: TechnicalSnapshot | null
): SessionReferenceLevels {
  const sessFallback = technical?.methodologies?.sessionLevels;
  const out: SessionReferenceLevels = {
    pdh: sessFallback?.pdh ?? null,
    pdl: sessFallback?.pdl ?? null,
    pwh: sessFallback?.pwh ?? null,
    pwl: sessFallback?.pwl ?? null,
    asia: null,
    london: null,
    ny: null,
  };
  if (candles.length === 0) return out;

  const lastTime = candles[candles.length - 1].time;
  const lastDate = new Date(lastTime * 1000);
  const todayUtcKey = `${lastDate.getUTCFullYear()}-${lastDate.getUTCMonth()}-${lastDate.getUTCDate()}`;
  const prevDayStart = Date.UTC(lastDate.getUTCFullYear(), lastDate.getUTCMonth(), lastDate.getUTCDate() - 1) / 1000;
  const todayStart = Date.UTC(lastDate.getUTCFullYear(), lastDate.getUTCMonth(), lastDate.getUTCDate()) / 1000;

  const prevDayBars = candles.filter((c) => c.time >= prevDayStart && c.time < todayStart);
  if (prevDayBars.length > 0) {
    out.pdh = Math.max(...prevDayBars.map((c) => c.high));
    out.pdl = Math.min(...prevDayBars.map((c) => c.low));
  }

  const dayOfWeek = lastDate.getUTCDay() === 0 ? 7 : lastDate.getUTCDay();
  const thisWeekStart =
    Date.UTC(lastDate.getUTCFullYear(), lastDate.getUTCMonth(), lastDate.getUTCDate() - (dayOfWeek - 1)) / 1000;
  const prevWeekStart = thisWeekStart - 7 * 86400;
  const prevWeekBars = candles.filter((c) => c.time >= prevWeekStart && c.time < thisWeekStart);
  if (prevWeekBars.length > 0) {
    out.pwh = Math.max(...prevWeekBars.map((c) => c.high));
    out.pwl = Math.min(...prevWeekBars.map((c) => c.low));
  }

  const pickSession = (startUtcH: number, endUtcH: number): SessionRangeLevel | null => {
    const todayMatch = candles.filter((c) => {
      const d = new Date(c.time * 1000);
      const key = `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`;
      const h = d.getUTCHours();
      return key === todayUtcKey && h >= startUtcH && h < endUtcH;
    });
    const prevMatch = candles.filter((c) => {
      const d = new Date(c.time * 1000);
      const h = d.getUTCHours();
      return c.time >= prevDayStart && c.time < todayStart && h >= startUtcH && h < endUtcH;
    });
    const used = todayMatch.length > 0 ? todayMatch : prevMatch;
    if (used.length === 0) return null;
    return {
      high: Math.max(...used.map((c) => c.high)),
      low: Math.min(...used.map((c) => c.low)),
      startTime: used[0].time,
      endTime: used[used.length - 1].time,
    };
  };

  out.asia = pickSession(0, 8);
  out.london = pickSession(7, 16);
  out.ny = pickSession(12, 21);

  if (!out.london && sessFallback?.londonHigh && sessFallback?.londonLow) {
    out.london = {
      high: sessFallback.londonHigh,
      low: sessFallback.londonLow,
      startTime: candles[Math.max(0, candles.length - 20)].time,
      endTime: lastTime,
    };
  }
  if (!out.ny && sessFallback?.nyHigh && sessFallback?.nyLow) {
    out.ny = {
      high: sessFallback.nyHigh,
      low: sessFallback.nyLow,
      startTime: candles[Math.max(0, candles.length - 16)].time,
      endTime: lastTime,
    };
  }
  return out;
}

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
export const FIB_EXT_LEVELS = [0, 0.382, 0.618, 1, 1.272, 1.618, 2.618];
export const FIB_TIME_NUMS = [1, 2, 3, 5, 8, 13, 21, 34];

export const DRAW_PALETTE = [
  '#D4AF37', // Primary Gold
  '#F5D76E', // Light Gold
  '#FFD700', // Bright Gold
  '#00D68F', // Bullish Green
  '#FF4D5A', // Bearish Red
  '#F5F5F5', // Clean White
  '#9C7925', // Dark Gold
  '#A6A6A6', // Muted Silver
];

export const DEFAULT_CHART_LAYERS: ChartLayersState = {
  supportResistance: true,
  supplyDemand: false,
  orderBlocks: false,
  fvgIfvg: false,
  liquidity: false,
  bosChoch: false,
  trendlines: false,
  fibonacci: false,
  aiTradeLevels: true,
  indicators: true,
  volume: true,
};

export function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  return `rgba(212, 175, 55, ${alpha})`;
}

export function snapToNearestCandleOHLC(
  pt: ChartPoint,
  candles: Candle[],
  cursorX: number,
  cursorY: number,
  coordForTime: (t: number) => number | null,
  series: ISeriesApi<'Candlestick'> | null
): ChartPoint {
  if (!series || candles.length === 0) return pt;
  let nearestCandle: Candle | null = null;
  let bestDx = Infinity;

  for (let i = Math.max(0, candles.length - 260); i < candles.length; i++) {
    const c = candles[i];
    const cx = coordForTime(c.time);
    if (cx === null) continue;
    const dx = Math.abs(cx - cursorX);
    if (dx < bestDx) {
      bestDx = dx;
      nearestCandle = c;
    }
  }

  if (!nearestCandle || bestDx > 36) return pt;

  const candidates = [nearestCandle.open, nearestCandle.high, nearestCandle.low, nearestCandle.close];
  let snappedPrice = pt.price;
  let bestDy = 26;
  for (const candPrice of candidates) {
    const cy = series.priceToCoordinate(candPrice);
    if (cy !== null) {
      const dy = Math.abs(cy - cursorY);
      if (dy < bestDy) {
        bestDy = dy;
        snappedPrice = candPrice;
      }
    }
  }

  return { time: nearestCandle.time, price: snappedPrice };
}

export function isAiDrawingVisible(d: ChartDrawing, layers: ChartLayersState): boolean {
  if (d.hidden) return false;
  if (!d.isAiGenerated) return true;
  const cat: AiDrawingCategory | undefined = d.aiCategory;
  if (cat === 'sr') return layers.supportResistance;
  if (cat === 'supply_demand') return layers.supplyDemand;
  if (cat === 'order_blocks') return layers.orderBlocks;
  if (cat === 'fvg') return layers.fvgIfvg;
  if (cat === 'liquidity') return layers.liquidity;
  if (cat === 'bos_choch') return layers.bosChoch;
  if (cat === 'trendlines') return layers.trendlines;
  if (cat === 'fibonacci') return layers.fibonacci;
  if (cat === 'ai_trade') return layers.aiTradeLevels;
  return true;
}

export function isSignalChartActive(signal: TradeSignal | null): boolean {
  if (!signal || signal.direction === 'NO_TRADE') return false;
  if (
    !Number.isFinite(signal.entry) ||
    signal.entry <= 0 ||
    !Number.isFinite(signal.stopLoss) ||
    signal.stopLoss <= 0 ||
    !Number.isFinite(signal.tp3) ||
    signal.tp3 <= 0
  ) {
    return false;
  }
  return signal.status === 'ACTIVE' || signal.status === 'TP1_HIT' || signal.status === 'TP2_HIT';
}

export function buildActiveAiTradeDrawing(params: {
  signal: TradeSignal;
  candles: Candle[];
  symbol?: string;
  timeframe?: Timeframe;
  anchorStartOverride?: number;
  anchorEndOverride?: number;
}): ChartDrawing | null {
  const { signal, candles, symbol, timeframe, anchorStartOverride, anchorEndOverride } = params;
  if (!isSignalChartActive(signal)) return null;
  const resolvedSymbol = symbol || signal.symbol;
  const resolvedTf = timeframe || signal.timeframe;
  const stepSec = getNominalCandleStepSec(candles, signal.timeframe || resolvedTf);
  const effSL = signal.management?.effectiveStopLoss ?? signal.stopLoss;
  const anchorStart =
    typeof anchorStartOverride === 'number' && Number.isFinite(anchorStartOverride)
      ? anchorStartOverride
      : resolveSignalAnchorTime(signal, candles, stepSec);
  const anchorEnd =
    typeof anchorEndOverride === 'number' && Number.isFinite(anchorEndOverride) && anchorEndOverride > anchorStart
      ? anchorEndOverride
      : anchorStart + stepSec * 16;

  const isPendingResSell =
    signal.confirmationStatus === 'WAITING FOR CANDLE CLOSE' &&
    signal.direction === 'SHORT' &&
    /resistance|supply/i.test(signal.candleConfirmationType || '');
  const isPendingSupBuy =
    signal.confirmationStatus === 'WAITING FOR CANDLE CLOSE' &&
    signal.direction === 'LONG' &&
    /support|demand/i.test(signal.candleConfirmationType || '');
  const isPossibleSetup = signal.confirmationStatus === 'WAITING FOR CANDLE CLOSE';
  const rrLabel = isPendingResSell
    ? 'AI SELL @ RES (POSSIBLE)'
    : isPendingSupBuy
    ? 'AI BUY @ SUP (POSSIBLE)'
    : isPossibleSetup
    ? `AI WAIT ${signal.direction} (POSSIBLE)`
    : `AI ${signal.direction === 'LONG' ? 'BUY' : 'SELL'}`;

  return normalizeChartDrawing(
    {
      id: `ai-trade-${signal.id}`,
      symbol: resolvedSymbol,
      timeframe: signal.timeframe || resolvedTf,
      type: signal.direction === 'LONG' ? 'long_pos' : 'short_pos',
      side: signal.direction === 'LONG' ? 'LONG' : 'SHORT',
      points: [
        { time: anchorStart, price: signal.entry },
        { time: anchorStart, price: effSL },
        { time: anchorEnd, price: signal.tp3 },
      ],
      startTime: anchorStart,
      endTime: anchorEnd,
      startPrice: signal.entry,
      endPrice: signal.tp3,
      tp1: signal.tp1,
      tp2: signal.tp2,
      tp3: signal.tp3,
      color: '#D4AF37',
      label: rrLabel,
      thickness: 1.5,
      structureState: isPossibleSetup ? 'POSSIBLE' : 'CONFIRMED',
      createdAt: signal.createdAt || new Date().toISOString(),
      isAiGenerated: true,
      aiCategory: 'ai_trade',
    },
    { symbol: resolvedSymbol, timeframe: signal.timeframe || resolvedTf, stepSec }
  );
}

export function buildAiDrawingsFromAnalysis(params: {
  snapshot: TechnicalSnapshot | null;
  signal: TradeSignal | null;
  candles: Candle[];
  decimals: number;
  theme?: ChartColorThemeConfig;
  symbol?: string;
  timeframe?: Timeframe;
}): ChartDrawing[] {
  const { snapshot, signal, candles, decimals, theme, symbol, timeframe } = params;
  const out: ChartDrawing[] = [];
  if (candles.length < 5) return out;

  const resolvedSymbol = symbol || snapshot?.symbol || signal?.symbol;
  const resolvedTf = timeframe || snapshot?.timeframe || signal?.timeframe || '1H';
  const stepSec = getNominalCandleStepSec(candles, resolvedTf);
  const lastTime = candles[candles.length - 1].time;
  const defaultFutureEnd = lastTime + stepSec * 14;
  const recentAnchorTime = candles[Math.max(0, candles.length - 18)].time;

  const pushDrawing = (
    base: Omit<ChartDrawing, 'points'> & { points: Array<{ time: number; price: number }> },
    colorOverride?: string
  ) => {
    const def = getDefaultStyleForTool(base.type);
    const chosenColor = colorOverride || base.color || def.color;
    const merged: ChartDrawing = {
      ...def,
      ...base,
      color: chosenColor,
      fillColor: base.fillColor || chosenColor,
      borderColor: base.borderColor || chosenColor,
      textColor: base.textColor || chosenColor,
      symbol: resolvedSymbol,
      timeframe: resolvedTf,
      isAiGenerated: true,
    };
    out.push(normalizeChartDrawing(merged, { symbol: resolvedSymbol, timeframe: resolvedTf, stepSec }));
  };

  if (snapshot) {
    const s = snapshot.structure;
    const activeTheme = theme || DEFAULT_CHART_THEME;

    // 1. Order Blocks (Bullish & Bearish)
    (s.orderBlockBoxes || []).slice(-4).forEach((box, idx) => {
      const toolType: ChartDrawingType = box.type === 'BULLISH' ? 'ict_bull_ob' : 'ict_bear_ob';
      const col = box.type === 'BULLISH' ? '#00D68F' : '#FF4D5A';
      pushDrawing(
        {
          id: `ai-ob-${idx}-${box.startTime}`,
          type: toolType,
          points: [
            { time: box.startTime, price: box.high },
            { time: box.endTime || defaultFutureEnd, price: box.low },
          ],
          color: col,
          label: box.label || `${box.type === 'BULLISH' ? 'Bull' : 'Bear'} OB (${box.low.toFixed(decimals)}–${box.high.toFixed(decimals)})`,
          extendRight: true,
          aiCategory: 'order_blocks',
        },
        col
      );
    });

    // 2. Breaker & Mitigation Blocks
    (s.breakerBlockBoxes || []).slice(-2).forEach((box, idx) => {
      const col = '#D4AF37';
      pushDrawing(
        {
          id: `ai-breaker-${idx}-${box.startTime}`,
          type: 'ict_breaker',
          points: [
            { time: box.startTime, price: box.high },
            { time: box.endTime || defaultFutureEnd, price: box.low },
          ],
          color: col,
          label: box.label || `Breaker (${box.low.toFixed(decimals)}–${box.high.toFixed(decimals)})`,
          extendRight: true,
          aiCategory: 'order_blocks',
        },
        col
      );
    });

    (s.mitigationBlockBoxes || []).slice(-2).forEach((box, idx) => {
      const col = '#F5D76E';
      pushDrawing(
        {
          id: `ai-mitigation-${idx}-${box.startTime}`,
          type: 'ict_mitigation',
          points: [
            { time: box.startTime, price: box.high },
            { time: box.endTime || defaultFutureEnd, price: box.low },
          ],
          color: col,
          label: box.label || `Mitigation (${box.low.toFixed(decimals)}–${box.high.toFixed(decimals)})`,
          extendRight: true,
          aiCategory: 'order_blocks',
        },
        col
      );
    });

    // 3. FVG & IFVG Zones
    (s.fvgBoxes || []).slice(-4).forEach((box, idx) => {
      const col = box.type === 'BULLISH' ? '#38BDF8' : '#FB923C';
      pushDrawing(
        {
          id: `ai-fvg-${idx}-${box.startTime}`,
          type: 'ict_fvg',
          points: [
            { time: box.startTime, price: box.high },
            { time: box.endTime || defaultFutureEnd, price: box.low },
          ],
          color: col,
          label: box.label || `${box.type === 'BULLISH' ? 'Bull' : 'Bear'} FVG (${box.low.toFixed(decimals)}–${box.high.toFixed(decimals)})`,
          extendRight: true,
          aiCategory: 'fvg',
        },
        col
      );
    });

    (s.ifvgBoxes || []).slice(-2).forEach((box, idx) => {
      const col = '#A78BFA';
      pushDrawing(
        {
          id: `ai-ifvg-${idx}-${box.startTime}`,
          type: 'ict_ifvg',
          points: [
            { time: box.startTime, price: box.high },
            { time: box.endTime || defaultFutureEnd, price: box.low },
          ],
          color: col,
          label: box.label || `IFVG (${box.low.toFixed(decimals)}–${box.high.toFixed(decimals)})`,
          extendRight: true,
          aiCategory: 'fvg',
        },
        col
      );
    });

    // 4. Supply & Demand Zones
    (s.supplyZones || []).slice(-2).forEach((box, idx) => {
      const col = activeTheme.supplyZoneColor || '#FF4D5A';
      pushDrawing(
        {
          id: `ai-supply-${idx}-${box.startTime}`,
          type: 'smc_supply',
          points: [
            { time: box.startTime, price: box.high },
            { time: box.endTime || defaultFutureEnd, price: box.low },
          ],
          color: col,
          label: box.label || `Supply (${box.low.toFixed(decimals)}–${box.high.toFixed(decimals)})`,
          extendRight: true,
          aiCategory: 'supply_demand',
        },
        col
      );
    });

    (s.demandZones || []).slice(-2).forEach((box, idx) => {
      const col = activeTheme.demandZoneColor || '#00D68F';
      pushDrawing(
        {
          id: `ai-demand-${idx}-${box.startTime}`,
          type: 'smc_demand',
          points: [
            { time: box.startTime, price: box.high },
            { time: box.endTime || defaultFutureEnd, price: box.low },
          ],
          color: col,
          label: box.label || `Demand (${box.low.toFixed(decimals)}–${box.high.toFixed(decimals)})`,
          extendRight: true,
          aiCategory: 'supply_demand',
        },
        col
      );
    });

    // 5. BOS / CHoCH / Liquidity Sweep Structure Events
    (s.structureEvents || []).slice(-6).forEach((ev, idx) => {
      if (ev.type === 'SWEEP') {
        const col = ev.direction === 'BULLISH' ? '#00D68F' : '#FF4D5A';
        pushDrawing(
          {
            id: `ai-sweep-${idx}-${ev.time}`,
            type: 'smc_sweep',
            points: [{ time: ev.time, price: ev.price }],
            color: col,
            label: ev.label || `${ev.direction === 'BULLISH' ? 'SSL Sweep' : 'BSL Sweep'} (${ev.price.toFixed(decimals)})`,
            aiCategory: 'liquidity',
          },
          col
        );
      } else {
        const toolType: ChartDrawingType = ev.type === 'CHOCH' ? 'smc_choch' : 'smc_bos';
        const col = ev.type === 'CHOCH' ? '#FFD700' : ev.direction === 'BULLISH' ? '#00D68F' : '#FF4D5A';
        const startT = Math.max(candles[0].time, ev.time - stepSec * 10);
        pushDrawing(
          {
            id: `ai-struct-${ev.type.toLowerCase()}-${idx}-${ev.time}`,
            type: toolType,
            points: [
              { time: startT, price: ev.price },
              { time: ev.time, price: ev.price },
            ],
            color: col,
            lineStyle: ev.type === 'CHOCH' ? 'dashed' : 'solid',
            label: `${ev.label || ev.type} (${ev.price.toFixed(decimals)})`,
            aiCategory: 'bos_choch',
          },
          col
        );
      }
    });

    // 6. Dealing Range (Premium / Equilibrium / Discount)
    if (s.dealingRange && Number.isFinite(s.dealingRange.high) && Number.isFinite(s.dealingRange.low)) {
      const drStart = s.dealingRange.startTime || recentAnchorTime;
      pushDrawing(
        {
          id: `ai-dealing-range`,
          type: 'ict_premium_discount',
          points: [
            { time: drStart, price: s.dealingRange.high },
            { time: defaultFutureEnd, price: s.dealingRange.low },
          ],
          color: '#D4AF37',
          label: `Range Eq ${s.dealingRange.equilibrium.toFixed(decimals)} (${s.dealingRange.zone})`,
          aiCategory: 'liquidity',
        },
        '#D4AF37'
      );
    }

    // 7. Equal Highs / Equal Lows & Session Liquidity Levels (PDH / PDL / PWH / PWL)
    (s.equalHighs || []).slice(-2).forEach((px, idx) => {
      pushDrawing(
        {
          id: `ai-eqh-${idx}`,
          type: 'ict_eqh',
          points: [{ time: recentAnchorTime, price: px }],
          color: '#FF4D5A',
          label: `EQH (${px.toFixed(decimals)})`,
          lineStyle: 'dotted',
          aiCategory: 'liquidity',
        },
        '#FF4D5A'
      );
    });
    (s.equalLows || []).slice(-2).forEach((px, idx) => {
      pushDrawing(
        {
          id: `ai-eql-${idx}`,
          type: 'ict_eql',
          points: [{ time: recentAnchorTime, price: px }],
          color: '#00D68F',
          label: `EQL (${px.toFixed(decimals)})`,
          lineStyle: 'dotted',
          aiCategory: 'liquidity',
        },
        '#00D68F'
      );
    });

    const sess = snapshot.methodologies?.sessionLevels;
    if (sess) {
      const sessPairs: Array<{ id: string; type: ChartDrawingType; px: number | null; label: string; color: string }> = [
        { id: 'ai-pdh', type: 'ict_pdh', px: sess.pdh, label: 'PDH', color: '#F5D76E' },
        { id: 'ai-pdl', type: 'ict_pdl', px: sess.pdl, label: 'PDL', color: '#F5D76E' },
        { id: 'ai-pwh', type: 'ict_pwh', px: sess.pwh, label: 'PWH', color: '#D4AF37' },
        { id: 'ai-pwl', type: 'ict_pwl', px: sess.pwl, label: 'PWL', color: '#D4AF37' },
      ];
      for (const item of sessPairs) {
        if (typeof item.px === 'number' && Number.isFinite(item.px)) {
          pushDrawing(
            {
              id: item.id,
              type: item.type,
              points: [{ time: recentAnchorTime, price: item.px }],
              color: item.color,
              label: `${item.label} (${item.px.toFixed(decimals)})`,
              lineStyle: 'dashed',
              aiCategory: 'sr',
            },
            item.color
          );
        }
      }
    }

    // 8. Major Support & Resistance Levels
    const supLevels = (s.majorSupportLevels?.length ? s.majorSupportLevels : s.supportLevels || []).slice(0, 3);
    supLevels.forEach((px, idx) => {
      if (Number.isFinite(px)) {
        const col = activeTheme.supportColor || '#00D68F';
        pushDrawing(
          {
            id: `ai-sup-${idx}`,
            type: 'horizontal',
            points: [{ time: recentAnchorTime, price: px }],
            color: col,
            label: `Support (${px.toFixed(decimals)})`,
            lineStyle: 'dashed',
            aiCategory: 'sr',
          },
          col
        );
      }
    });
    const resLevels = (s.majorResistanceLevels?.length ? s.majorResistanceLevels : s.resistanceLevels || []).slice(0, 3);
    resLevels.forEach((px, idx) => {
      if (Number.isFinite(px)) {
        const col = activeTheme.resistanceColor || '#FF4D5A';
        pushDrawing(
          {
            id: `ai-res-${idx}`,
            type: 'horizontal',
            points: [{ time: recentAnchorTime, price: px }],
            color: col,
            label: `Resistance (${px.toFixed(decimals)})`,
            lineStyle: 'dashed',
            aiCategory: 'sr',
          },
          col
        );
      }
    });

    // 9. Detected Trendlines
    (s.trendlines || []).slice(-3).forEach((tl, idx) => {
      const col = activeTheme.trendlineColor || (tl.direction === 'BULLISH' ? '#00D68F' : '#FF4D5A');
      pushDrawing(
        {
          id: `ai-tl-${idx}`,
          type: 'trendline',
          points: [tl.p1, tl.p2],
          color: col,
          label: tl.label || `${tl.direction} Trendline`,
          extendRight: true,
          aiCategory: 'trendlines',
        },
        col
      );
    });

    // 10. Detected Fibonacci Retracement Setup
    if (s.fibSetup) {
      pushDrawing(
        {
          id: 'ai-fib-main',
          type: 'fibonacci',
          points: [s.fibSetup.start, s.fibSetup.end],
          color: '#D4AF37',
          label: `Fib Golden Pocket (${s.fibSetup.goldenPocketLow.toFixed(decimals)}–${s.fibSetup.goldenPocketHigh.toFixed(decimals)})`,
          aiCategory: 'fibonacci',
        },
        '#D4AF37'
      );
    }
  }

  // 11. Active AI Trade Entry / SL / TP1-TP3 Overlay
  if (signal && isSignalChartActive(signal)) {
    const tradeOverlay = buildActiveAiTradeDrawing({
      signal,
      candles,
      symbol: resolvedSymbol,
      timeframe: resolvedTf,
    });
    if (tradeOverlay) out.push(tradeOverlay);
  }

  return out;
}

export function getSuggestedLayersForAnalysis(
  snapshot: TechnicalSnapshot | null,
  signal: TradeSignal | null,
  prev: ChartLayersState
): ChartLayersState {
  if (!snapshot) return prev;
  return {
    ...prev,
    supportResistance: true,
    supplyDemand: Boolean((snapshot.structure.supplyZones?.length || 0) + (snapshot.structure.demandZones?.length || 0) > 0),
    orderBlocks: Boolean((snapshot.structure.orderBlockBoxes?.length || 0) + (snapshot.structure.breakerBlockBoxes?.length || 0) > 0),
    fvgIfvg: Boolean((snapshot.structure.fvgBoxes?.length || 0) + (snapshot.structure.ifvgBoxes?.length || 0) > 0),
    liquidity: Boolean(snapshot.structure.structureEvents?.some((e) => e.type === 'SWEEP') || snapshot.structure.equalHighs?.length || snapshot.structure.equalLows?.length),
    bosChoch: Boolean(snapshot.structure.structureEvents?.some((e) => e.type === 'BOS' || e.type === 'CHOCH')),
    trendlines: Boolean((snapshot.structure.trendlines?.length || 0) > 0),
    fibonacci: Boolean(snapshot.structure.fibSetup),
    aiTradeLevels: isSignalChartActive(signal),
  };
}

export function getStorageKeyForChart(symbol: string, timeframe: Timeframe): string {
  return `ah_ai_chart_drawings_v2_${symbol.toUpperCase()}_${timeframe}`;
}

export function getManualStorageKeyForSymbol(symbol: string): string {
  return `ah_manual_chart_drawings_v3_${symbol.toUpperCase()}`;
}

export function snapScreenCoordsTo45Deg(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { x: number; y: number } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 4) return { x: x2, y: y2 };
  const angle = Math.atan2(dy, dx);
  const step = Math.PI / 4; // 45 degrees
  const snappedAngle = Math.round(angle / step) * step;
  return {
    x: x1 + Math.cos(snappedAngle) * dist,
    y: y1 + Math.sin(snappedAngle) * dist,
  };
}

function getAnnotationLines(d: ChartDrawing, decimals: number): string[] {
  const showPriceLevels = d.showPriceLevels !== false;
  if (d.type === 'callout') {
    const raw = d.label || 'Callout';
    return raw.split(/\r?\n/);
  }
  if (d.type === 'signpost') {
    const raw = d.label || 'Signpost';
    return raw.split(/\r?\n/);
  }
  if (d.type === 'price_label' || d.type === 'price_note') {
    const pStr = d.points[0] ? d.points[0].price.toFixed(decimals) : '';
    const custom = d.label?.trim();
    if (!custom) return [pStr || 'Level'];
    const rawLines = custom.split(/\r?\n/);
    if (showPriceLevels && pStr) {
      rawLines[0] = `${rawLines[0]} · ${pStr}`;
    }
    return rawLines;
  }
  if (d.type === 'arrow_marker') {
    const pStr = d.points[0] ? d.points[0].price.toFixed(decimals) : '';
    const rawLines = (d.label || pStr || 'Marker').split(/\r?\n/);
    rawLines[0] = `▲ ${rawLines[0]}`;
    return rawLines;
  }
  return (d.label || 'Note').split(/\r?\n/);
}

function approxAnnotationBoxSize(lines: string[], fontSize: number): { width: number; height: number; lineHeight: number } {
  const safeFs = Math.max(8, fontSize);
  const lineHeight = Math.round(safeFs * 1.35);
  const maxLen = Math.max(4, ...lines.map((l) => l.length));
  const width = Math.max(44, Math.round(maxLen * safeFs * 0.62 + 18));
  const height = Math.max(20, lines.length * lineHeight + 10);
  return { width, height, lineHeight };
}

export function findDrawingsInScreenRect(params: {
  rect: { minX: number; minY: number; maxX: number; maxY: number };
  drawings: ChartDrawing[];
  layers: ChartLayersState;
  hideAllDrawings: boolean;
  canvasWidth: number;
  coordForTime: (t: number) => number | null;
  series: ISeriesApi<'Candlestick'>;
  candles?: Candle[];
}): string[] {
  const { rect, drawings, layers, hideAllDrawings, canvasWidth, coordForTime, series, candles = [] } = params;
  if (hideAllDrawings) return [];
  const chartRight = Math.max(80, canvasWidth - 74);
  const matches: string[] = [];

  for (const d of drawings) {
    if (d.locked || !isAiDrawingVisible(d, layers)) continue;
    if (d.points.length === 0) continue;

    if (
      (d.type === 'long_pos' || d.type === 'short_pos' || d.type === 'rr_tool' || d.type === 'entry_sl_tp') &&
      d.points.length >= 2
    ) {
      const startTime = d.startTime ?? d.points[0].time;
      const stepSec = getNominalCandleStepSec(candles, d.timeframe || '15m');
      const endTime = d.endTime ?? (d.points[2]?.time ?? startTime + stepSec * 14);
      const x1 = coordForTime(startTime);
      const x2 = coordForTime(endTime);
      const ys = d.points
        .map((p) => series.priceToCoordinate(p.price))
        .filter((v) => v !== null)
        .map((v) => Number(v));
      if (x1 !== null && x2 !== null && ys.length >= 2) {
        const bx1 = Math.min(x1, x2);
        const bx2 = Math.max(x1, x2);
        const by1 = Math.min(...ys);
        const by2 = Math.max(...ys);
        if (bx2 >= rect.minX && bx1 <= rect.maxX && by2 >= rect.minY && by1 <= rect.maxY) {
          matches.push(d.id);
        }
      }
      continue;
    }

    if (isHorizontalLineToolType(d.type) || d.type === 'sl_tool') {
      const y = series.priceToCoordinate(d.points[0].price);
      if (y !== null && y >= rect.minY - 4 && y <= rect.maxY + 4 && rect.minX <= chartRight) {
        matches.push(d.id);
      }
      continue;
    }

    if (d.type === 'vertical') {
      const x = coordForTime(d.points[0].time);
      if (x !== null && x >= rect.minX - 4 && x <= rect.maxX + 4) {
        matches.push(d.id);
      }
      continue;
    }

    const xs: number[] = [];
    const ys: number[] = [];
    let anyAnchorInside = false;
    for (const p of d.points) {
      const px = coordForTime(p.time);
      const py = series.priceToCoordinate(p.price);
      if (px !== null && py !== null) {
        xs.push(px);
        ys.push(py);
        if (px >= rect.minX && px <= rect.maxX && py >= rect.minY && py <= rect.maxY) {
          anyAnchorInside = true;
        }
      }
    }
    if (anyAnchorInside) {
      matches.push(d.id);
      continue;
    }
    if (xs.length >= 2 && ys.length >= 2) {
      const bx1 = Math.min(...xs);
      const bx2 = d.extendRight ? chartRight : Math.max(...xs);
      const by1 = Math.min(...ys);
      const by2 = Math.max(...ys);
      if (bx2 >= rect.minX && bx1 <= rect.maxX && by2 >= rect.minY && by1 <= rect.maxY) {
        matches.push(d.id);
      }
    }
  }
  return matches;
}

export function hitTestDrawings(params: {
  x: number;
  y: number;
  drawings: ChartDrawing[];
  selectedDrawingId: string | null;
  selectedDrawingIds?: string[];
  layers: ChartLayersState;
  hideAllDrawings: boolean;
  canvasWidth: number;
  coordForTime: (t: number) => number | null;
  series: ISeriesApi<'Candlestick'>;
  candles?: Candle[];
}): HitResult | null {
  const {
    x,
    y,
    drawings,
    selectedDrawingId,
    selectedDrawingIds,
    layers,
    hideAllDrawings,
    canvasWidth,
    coordForTime,
    series,
    candles = [],
  } = params;
  if (hideAllDrawings) return null;
  const chartRight = Math.max(80, canvasWidth - 74);

  const visibleDrawings = drawings
    .filter((d) => isAiDrawingVisible(d, layers))
    .map((d, idx) => ({ d, idx }))
    .sort((a, b) => (a.d.zIndex ?? a.idx) - (b.d.zIndex ?? b.idx))
    .map((item) => item.d);

  const selectedSet = new Set<string>(selectedDrawingIds || []);
  if (selectedDrawingId) selectedSet.add(selectedDrawingId);

  const ordered = [...visibleDrawings].sort((a, b) => {
    const aSel = selectedSet.has(a.id) ? 1 : 0;
    const bSel = selectedSet.has(b.id) ? 1 : 0;
    if (aSel !== bSel) return bSel - aSel;
    return 0;
  });

  for (const d of ordered) {
    if (d.locked || d.type === 'brush' || d.type === 'highlighter') continue;

    if (
      (d.type === 'long_pos' || d.type === 'short_pos' || d.type === 'rr_tool' || d.type === 'entry_sl_tp') &&
      d.points.length >= 2
    ) {
      const startTime = d.startTime ?? d.points[0].time;
      const stepSec = getNominalCandleStepSec(candles, d.timeframe || '15m');
      const endTime =
        d.endTime ?? (d.points[2] && d.points[2].time !== startTime ? d.points[2].time : startTime + stepSec * 14);
      const rawX1 = coordForTime(startTime);
      const rawX2 = coordForTime(endTime);
      if (rawX1 === null || rawX2 === null) continue;
      const leftX = Math.min(rawX1, rawX2);
      const rightX = Math.max(leftX + 2, Math.max(rawX1, rawX2));
      if (rightX < -8 || leftX > chartRight + 8) continue;

      const yEntry = series.priceToCoordinate(d.points[0].price);
      const ySL = series.priceToCoordinate(d.points[1].price);
      const tpPrice = d.tp3 ?? d.points[2]?.price ?? d.points[0].price;
      const yTP = series.priceToCoordinate(tpPrice);

      if (yEntry !== null && Math.hypot(x - leftX, y - yEntry) <= 11) {
        return { id: d.id, mode: 'point', pointIndex: 0 };
      }
      if (ySL !== null && (Math.hypot(x - leftX, y - ySL) <= 11 || Math.hypot(x - rightX, y - ySL) <= 11)) {
        return { id: d.id, mode: 'point', pointIndex: 1 };
      }
      if (yTP !== null && (Math.hypot(x - leftX, y - yTP) <= 11 || Math.hypot(x - rightX, y - yTP) <= 11)) {
        return { id: d.id, mode: 'point', pointIndex: 2 };
      }
      if (yEntry !== null && Math.hypot(x - rightX, y - yEntry) <= 11) {
        return { id: d.id, mode: 'rr_width' };
      }
    }

    if (d.type === 'sl_tool' && d.points[0]) {
      const px = coordForTime(d.startTime ?? d.points[0].time);
      const py = series.priceToCoordinate(d.points[0].price);
      if (px !== null && py !== null && px >= -8 && px <= chartRight + 8 && Math.hypot(x - px, y - py) <= 11) {
        return { id: d.id, mode: 'point', pointIndex: 0 };
      }
    }

    if (d.type === 'tp_tool' && d.points.length >= 2) {
      const startTime = d.startTime ?? d.points[0].time;
      const stepSec = getNominalCandleStepSec(candles, d.timeframe || '15m');
      const endTime =
        d.endTime ?? (d.points[1] && d.points[1].time !== startTime ? d.points[1].time : startTime + stepSec * 12);
      const rawX1 = coordForTime(startTime);
      const rawX2 = coordForTime(endTime);
      if (rawX1 === null || rawX2 === null) continue;
      const leftX = Math.min(rawX1, rawX2);
      const rightX = Math.max(leftX + 2, Math.max(rawX1, rawX2));
      if (rightX < -8 || leftX > chartRight + 8) continue;

      const yEntry = series.priceToCoordinate(d.points[0].price);
      const yTP = series.priceToCoordinate(d.tp3 ?? d.points[1].price);
      if (yEntry !== null && Math.hypot(x - leftX, y - yEntry) <= 11) {
        return { id: d.id, mode: 'point', pointIndex: 0 };
      }
      if (yTP !== null && (Math.hypot(x - leftX, y - yTP) <= 11 || Math.hypot(x - rightX, y - yTP) <= 11)) {
        return { id: d.id, mode: 'point', pointIndex: 1 };
      }
    }

    if (isZoneBoxToolType(d.type) && d.points.length === 2) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        const minX = Math.min(x1, x2);
        const maxX = d.extendRight ? chartRight : Math.max(x1, x2);
        const minY = Math.min(y1, y2);
        const maxY = Math.max(y1, y2);
        const corners: Array<{ corner: 'tl' | 'tr' | 'bl' | 'br'; cx: number; cy: number }> = [
          { corner: 'tl', cx: minX, cy: minY },
          { corner: 'tr', cx: maxX, cy: minY },
          { corner: 'bl', cx: minX, cy: maxY },
          { corner: 'br', cx: maxX, cy: maxY },
        ];
        for (const c of corners) {
          if (Math.hypot(x - c.cx, y - c.cy) <= 10) {
            return { id: d.id, mode: 'rect_corner', corner: c.corner };
          }
        }
      }
    }

    for (let i = 0; i < d.points.length; i++) {
      const px = coordForTime(d.points[i].time);
      const py = series.priceToCoordinate(d.points[i].price);
      if (px !== null && py !== null && Math.hypot(x - px, y - py) <= 10) {
        return { id: d.id, mode: 'point', pointIndex: i };
      }
    }
  }

  for (let idx = visibleDrawings.length - 1; idx >= 0; idx--) {
    const d = visibleDrawings[idx];
    if ((isHorizontalLineToolType(d.type) || d.type === 'sl_tool') && d.points[0]) {
      const ly = series.priceToCoordinate(d.points[0].price);
      if (ly !== null && Math.abs(y - ly) <= 8 && x <= chartRight) {
        return { id: d.id, mode: 'move' };
      }
    } else if (d.type === 'tp_tool' && d.points.length >= 2) {
      const startTime = d.startTime ?? d.points[0].time;
      const stepSec = getNominalCandleStepSec(candles, d.timeframe || '15m');
      const endTime =
        d.endTime ?? (d.points[1] && d.points[1].time !== startTime ? d.points[1].time : startTime + stepSec * 12);
      const rawX1 = coordForTime(startTime);
      const rawX2 = coordForTime(endTime);
      if (rawX1 !== null && rawX2 !== null) {
        const leftX = Math.min(rawX1, rawX2);
        const rightX = Math.max(leftX + 2, Math.max(rawX1, rawX2));
        if (rightX >= -8 && leftX <= chartRight + 8) {
          const yEntry = series.priceToCoordinate(d.points[0].price);
          const yTP = series.priceToCoordinate(d.tp3 ?? d.points[1].price);
          if (yEntry !== null && yTP !== null && x >= leftX - 8 && x <= rightX + 8) {
            if (y >= Math.min(yEntry, yTP) - 10 && y <= Math.max(yEntry, yTP) + 10) {
              return { id: d.id, mode: 'move' };
            }
          }
        }
      }
    } else if (d.type === 'horizontal_ray' && d.points[0]) {
      const lx = coordForTime(d.points[0].time);
      const ly = series.priceToCoordinate(d.points[0].price);
      if (lx !== null && ly !== null && Math.abs(y - ly) <= 8 && x >= lx - 6 && x <= chartRight) {
        return { id: d.id, mode: 'move' };
      }
    } else if (d.type === 'vertical' && d.points[0]) {
      const lx = coordForTime(d.points[0].time);
      if (lx !== null && Math.abs(x - lx) <= 8) {
        return { id: d.id, mode: 'move' };
      }
    } else if (
      (d.type === 'trendline' ||
        d.type === 'ray' ||
        d.type === 'extended' ||
        d.type === 'arrow' ||
        d.type === 'info_line' ||
        d.type === 'trend_angle') &&
      d.points.length >= 2
    ) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        let sx: number = x1;
        let sy: number = y1;
        let ex: number = x2;
        let ey: number = y2;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const effExtLeft = Boolean(d.extendLeft || d.extendBoth);
        const effExtRight = Boolean(d.extendRight || d.extendBoth);
        if (Math.abs(dx) > 0.5) {
          if (d.type === 'extended' || (effExtLeft && effExtRight)) {
            sx = 0;
            sy = y1 + dy * ((0 - x1) / dx);
            ex = chartRight;
            ey = y1 + dy * ((chartRight - x1) / dx);
          } else {
            if (d.type === 'ray' || effExtRight) {
              const targetX = dx > 0 ? chartRight : 0;
              ex = targetX;
              ey = y1 + dy * ((targetX - x1) / dx);
            }
            if (effExtLeft) {
              const targetLeftX = dx > 0 ? 0 : chartRight;
              sx = targetLeftX;
              sy = y1 + dy * ((targetLeftX - x1) / dx);
            }
          }
        }
        if (distToSegment(x, y, sx, sy, ex, ey) <= 8) {
          return { id: d.id, mode: 'move' };
        }
      }
    } else if (d.type === 'horizontal_channel' && d.points.length >= 2) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        const effLeft = d.extendBoth || d.extendLeft;
        const effRight = d.extendBoth || d.extendRight !== false;
        const leftX = effLeft ? 0 : Math.min(x1, x2);
        const rightX = effRight ? chartRight : Math.max(x1, x2);
        const minY = Math.min(y1, y2);
        const maxY = Math.max(y1, y2);
        if (x >= leftX - 6 && x <= rightX + 6 && y >= minY - 6 && y <= maxY + 6) {
          return { id: d.id, mode: 'move' };
        }
      }
    } else if ((d.type === 'channel' || d.type === 'fib_channel' || d.type === 'rotated_rectangle') && d.points.length >= 2) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        if (distToSegment(x, y, x1, y1, x2, y2) <= 9) return { id: d.id, mode: 'move' };
        if (d.points[2]) {
          const x3 = coordForTime(d.points[2].time);
          const y3 = series.priceToCoordinate(d.points[2].price);
          if (x3 !== null && y3 !== null) {
            const dy = y3 - (y1 + y2) / 2;
            if (distToSegment(x, y, x1, y1 + dy, x2, y2 + dy) <= 9) {
              return { id: d.id, mode: 'move' };
            }
          }
        }
      }
    } else if (
      (d.type === 'info_line' || d.type === 'trend_angle' || d.type === 'regression_trend') &&
      d.points.length >= 2
    ) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        if (distToSegment(x, y, x1, y1, x2, y2) <= 10) return { id: d.id, mode: 'move' };
      }
    } else if (d.type === 'cross_line' && d.points[0]) {
      const lx = coordForTime(d.points[0].time);
      const ly = series.priceToCoordinate(d.points[0].price);
      if ((lx !== null && Math.abs(x - lx) <= 8) || (ly !== null && Math.abs(y - ly) <= 8 && x <= chartRight)) {
        return { id: d.id, mode: 'move' };
      }
    } else if (
      (d.type === 'flat_top_bottom' ||
        d.type === 'disjoint_channel' ||
        d.type === 'pitchfork' ||
        d.type === 'schiff_pitchfork' ||
        d.type === 'modified_schiff_pitchfork' ||
        d.type === 'inside_pitchfork' ||
        d.type === 'xabcd_pattern' ||
        d.type === 'abcd_pattern' ||
        d.type === 'head_and_shoulders' ||
        d.type === 'elliott_impulse' ||
        d.type === 'elliott_correction' ||
        d.type === 'path' ||
        d.type === 'polyline' ||
        d.type === 'callout') &&
      d.points.length >= 2
    ) {
      for (let i = 1; i < d.points.length; i++) {
        const px1 = coordForTime(d.points[i - 1].time);
        const py1 = series.priceToCoordinate(d.points[i - 1].price);
        const px2 = coordForTime(d.points[i].time);
        const py2 = series.priceToCoordinate(d.points[i].price);
        if (px1 !== null && py1 !== null && px2 !== null && py2 !== null) {
          if (distToSegment(x, y, px1, py1, px2, py2) <= 10) return { id: d.id, mode: 'move' };
        }
      }
      if (d.type === 'callout' && d.points[1]) {
        const cx = coordForTime(d.points[1].time);
        const cy = series.priceToCoordinate(d.points[1].price);
        if (cx !== null && cy !== null) {
          const lines = getAnnotationLines(d, 2);
          const { width, height } = approxAnnotationBoxSize(lines, d.fontSize ?? 10);
          const bx = cx - 6;
          const by = cy - height + 6;
          if (x >= bx - 4 && x <= bx + width + 4 && y >= by - 4 && y <= by + height + 4) {
            return { id: d.id, mode: 'move' };
          }
        }
      }
    } else if (isSmcSegmentToolType(d.type) && d.points.length >= 2) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        const yAvg = d.type === 'smc_inducement' ? y2 : y1;
        if (distToSegment(x, y, x1, y1, x2, yAvg) <= 10) return { id: d.id, mode: 'move' };
      }
    } else if (
      (isZoneBoxToolType(d.type) || d.type === 'date_range' || d.type === 'measure') &&
      d.points.length === 2
    ) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        const minX = Math.min(x1, x2);
        const maxX = d.extendRight ? chartRight : Math.max(x1, x2);
        const minY = d.type === 'date_range' ? 0 : Math.min(y1, y2);
        const maxY = d.type === 'date_range' ? 9999 : Math.max(y1, y2);
        if (x >= minX - 6 && x <= maxX + 6 && y >= minY - 6 && y <= maxY + 6) {
          return { id: d.id, mode: 'move' };
        }
      }
    } else if (d.type === 'gann_fan' && d.points.length >= 2) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        if (distToSegment(x, y, x1, y1, x2, y2) <= 12) return { id: d.id, mode: 'move' };
      }
    } else if ((d.type === 'circle' || d.type === 'ellipse') && d.points.length === 2) {
      const cx = coordForTime(d.points[0].time);
      const cy = series.priceToCoordinate(d.points[0].price);
      const ex = coordForTime(d.points[1].time);
      const ey = series.priceToCoordinate(d.points[1].price);
      if (cx !== null && cy !== null && ex !== null && ey !== null) {
        if (d.type === 'ellipse') {
          const rx = Math.max(8, Math.abs(ex - cx));
          const ry = Math.max(8, Math.abs(ey - cy));
          const norm = ((x - cx) * (x - cx)) / (rx * rx) + ((y - cy) * (y - cy)) / (ry * ry);
          if (norm <= 1.15) return { id: d.id, mode: 'move' };
        } else {
          const radius = Math.hypot(ex - cx, ey - cy);
          if (Math.hypot(x - cx, y - cy) <= radius + 8) {
            return { id: d.id, mode: 'move' };
          }
        }
      }
    } else if (d.type === 'triangle' && d.points.length === 3) {
      const pts = d.points.map((p) => ({ x: coordForTime(p.time), y: series.priceToCoordinate(p.price) }));
      if (pts.every((p) => p.x !== null && p.y !== null)) {
        const [a, b, c] = pts as Array<{ x: number; y: number }>;
        if (
          distToSegment(x, y, a.x, a.y, b.x, b.y) <= 8 ||
          distToSegment(x, y, b.x, b.y, c.x, c.y) <= 8 ||
          distToSegment(x, y, c.x, c.y, a.x, a.y) <= 8
        ) {
          return { id: d.id, mode: 'move' };
        }
      }
    } else if (
      (d.type === 'fibonacci' ||
        d.type === 'fib_extension' ||
        d.type === 'fib_trend_extension' ||
        d.type === 'fib_timezone' ||
        d.type === 'fib_fan' ||
        d.type === 'fib_arc') &&
      d.points.length >= 2
    ) {
      const x1 = coordForTime(d.points[0].time);
      const x2 = coordForTime(d.points[1].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && x2 !== null) {
        if (d.type === 'fib_timezone') {
          const span = Math.max(12, Math.abs(x2 - x1));
          for (const n of FIB_TIME_NUMS) {
            if (Math.abs(x - (x1 + span * n)) <= 7) return { id: d.id, mode: 'move' };
          }
        } else if (d.type === 'fib_fan' && y1 !== null && y2 !== null) {
          if (distToSegment(x, y, x1, y1, x2, y2) <= 10) return { id: d.id, mode: 'move' };
          const lvls = (d.fibLevelsConfig?.filter((l) => l.enabled) ?? DEFAULT_FIB_FAN_ARC_LEVELS.filter((l) => l.enabled)).map((l) => l.value);
          for (const lvl of lvls) {
            const ry = y1 + (y2 - y1) * lvl;
            const dx = x2 - x1;
            const scale = Math.abs(dx) > 1 ? Math.max(1, (dx > 0 ? chartRight - x1 : -x1) / dx) : 2;
            if (distToSegment(x, y, x1, y1, x1 + dx * scale, y1 + (ry - y1) * scale) <= 8) {
              return { id: d.id, mode: 'move' };
            }
          }
        } else if (d.type === 'fib_arc' && y1 !== null && y2 !== null) {
          const baseR = Math.max(12, Math.hypot(x2 - x1, y2 - y1));
          if (distToSegment(x, y, x1, y1, x2, y2) <= 10) return { id: d.id, mode: 'move' };
          const lvls = (d.fibLevelsConfig?.filter((l) => l.enabled) ?? DEFAULT_FIB_FAN_ARC_LEVELS.filter((l) => l.enabled)).map((l) => l.value);
          for (const lvl of lvls) {
            if (Math.abs(Math.hypot(x - x1, y - y1) - baseR * lvl) <= 8) {
              return { id: d.id, mode: 'move' };
            }
          }
        } else {
          const effExtLeft = Boolean(d.extendLeft || d.extendBoth);
          const effExtRight = Boolean(d.extendRight || d.extendBoth);
          const left = effExtLeft ? 0 : Math.min(x1, x2);
          const right = effExtRight ? chartRight : Math.max(left + 6, Math.max(x1, x2));
          if (x >= left - 6 && x <= right + 6) {
            if (d.type === 'fib_extension' || d.type === 'fib_trend_extension') {
              const diff = d.points[1].price - d.points[0].price;
              const anchorP = d.points[2]?.price ?? d.points[1].price;
              const lvls = (d.fibLevelsConfig?.filter((l) => l.enabled) ?? DEFAULT_FIB_EXTENSION_LEVELS.filter((l) => l.enabled)).map((l) => l.value);
              for (const lvl of lvls) {
                const ly = series.priceToCoordinate(anchorP + diff * lvl);
                if (ly !== null && Math.abs(y - ly) <= 7) return { id: d.id, mode: 'move' };
              }
            } else {
              const diff = d.points[1].price - d.points[0].price;
              const lvls = (d.fibLevelsConfig?.filter((l) => l.enabled) ?? DEFAULT_FIB_RETRACEMENT_LEVELS.filter((l) => l.enabled)).map((l) => l.value);
              for (const lvl of lvls) {
                const ly = series.priceToCoordinate(d.points[1].price - diff * lvl);
                if (ly !== null && Math.abs(y - ly) <= 7) return { id: d.id, mode: 'move' };
              }
            }
          }
        }
      }
    } else if (
      (d.type === 'long_pos' || d.type === 'short_pos' || d.type === 'rr_tool' || d.type === 'entry_sl_tp') &&
      d.points.length >= 2
    ) {
      const startTime = d.startTime ?? d.points[0].time;
      const stepSec = getNominalCandleStepSec(candles, d.timeframe || '15m');
      const endTime =
        d.endTime ?? (d.points[2] && d.points[2].time !== startTime ? d.points[2].time : startTime + stepSec * 14);
      const rawX1 = coordForTime(startTime);
      const rawX2 = coordForTime(endTime);
      if (rawX1 !== null && rawX2 !== null) {
        const leftX = Math.min(rawX1, rawX2);
        const rightX = Math.max(leftX + 2, Math.max(rawX1, rawX2));
        if (rightX >= -8 && leftX <= chartRight + 8 && x >= leftX - 8 && x <= rightX + 8) {
          const yVals = d.points
            .map((p) => series.priceToCoordinate(p.price))
            .filter((v): v is NonNullable<typeof v> => v !== null)
            .map(Number);
          if (yVals.length >= 2) {
            const minY = Math.min(...yVals);
            const maxY = Math.max(...yVals);
            if (y >= minY - 10 && y <= maxY + 10) {
              return { id: d.id, mode: 'move' };
            }
          }
        }
      }
    } else if ((d.type === 'brush' || d.type === 'highlighter') && d.points.length > 1) {
      for (let i = 1; i < d.points.length; i++) {
        const px1 = coordForTime(d.points[i - 1].time);
        const py1 = series.priceToCoordinate(d.points[i - 1].price);
        const px2 = coordForTime(d.points[i].time);
        const py2 = series.priceToCoordinate(d.points[i].price);
        if (px1 !== null && py1 !== null && px2 !== null && py2 !== null) {
          if (distToSegment(x, y, px1, py1, px2, py2) <= 10) return { id: d.id, mode: 'move' };
        }
      }
    } else if (
      (d.type === 'text' ||
        d.type === 'anchored_text' ||
        d.type === 'note' ||
        d.type === 'price_note' ||
        d.type === 'signpost' ||
        d.type === 'price_label' ||
        d.type === 'arrow_marker' ||
        d.type === 'icon_arrow' ||
        d.type === 'icon_shape' ||
        d.type === 'icon_emoji' ||
        d.type === 'icon_sticker' ||
        isSmcMarkerToolType(d.type)) &&
      d.points[0]
    ) {
      const tx = coordForTime(d.points[0].time);
      const ty = series.priceToCoordinate(d.points[0].price);
      if (tx !== null && ty !== null) {
        if (
          d.type === 'icon_arrow' ||
          d.type === 'icon_shape' ||
          d.type === 'icon_emoji' ||
          d.type === 'icon_sticker' ||
          isSmcMarkerToolType(d.type)
        ) {
          if (x >= tx - 28 && x <= tx + 150 && y >= ty - 34 && y <= ty + 24) {
            return { id: d.id, mode: 'move' };
          }
        } else {
          const lines = getAnnotationLines(d, 2);
          const { width, height } = approxAnnotationBoxSize(lines, d.fontSize ?? 10);
          const boxX = d.type === 'signpost' ? tx : tx + 4;
          const boxY = d.type === 'signpost' ? ty - 24 - height : ty - height + 4;
          if (x >= boxX - 10 && x <= boxX + width + 10 && y >= boxY - 8 && y <= Math.max(ty + 10, boxY + height + 8)) {
            return { id: d.id, mode: 'move' };
          }
        }
      }
    }
  }
  return null;
}

export function renderChartOverlay(params: {
  canvas: HTMLCanvasElement;
  series: ISeriesApi<'Candlestick'>;
  candles: Candle[];
  technical: TechnicalSnapshot | null;
  symbol: string;
  decimals: number;
  drawings: ChartDrawing[];
  draftPoints: ChartPoint[];
  hoverPoint: ChartPoint | null;
  brushPoints: ChartPoint[];
  drawTool: string;
  drawColor: string;
  layers: ChartLayersState;
  hideAllDrawings: boolean;
  selectedDrawingId: string | null;
  selectedDrawingIds?: string[];
  hoveredDrawingId: string | null;
  coordForTime: (t: number) => number | null;
  theme?: ChartColorThemeConfig;
  instrument?: { pipSize?: number; contractSize?: number };
  defaultBalance?: number;
  plotWidth?: number;
  plotHeight?: number;
}) {
  const {
    canvas,
    series,
    candles,
    technical,
    symbol,
    decimals,
    drawings,
    draftPoints,
    hoverPoint,
    brushPoints,
    drawTool,
    drawColor,
    layers,
    hideAllDrawings,
    selectedDrawingId,
    selectedDrawingIds,
    hoveredDrawingId,
    coordForTime,
    theme = DEFAULT_CHART_THEME,
    instrument,
    defaultBalance = 1000,
    plotWidth,
    plotHeight,
  } = params;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const selectedSet = new Set<string>(selectedDrawingIds || []);
  if (selectedDrawingId) selectedSet.add(selectedDrawingId);

  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  if (canvas.width !== Math.floor(rect.width * dpr) || canvas.height !== Math.floor(rect.height * dpr)) {
    canvas.width = Math.floor(rect.width * dpr);
    canvas.height = Math.floor(rect.height * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);

  const chartRight = plotWidth && plotWidth > 0 ? Math.min(rect.width, plotWidth) : Math.max(80, rect.width - 74);
  const plotBottom = plotHeight && plotHeight > 0 ? Math.min(rect.height, plotHeight) : Math.max(80, rect.height - 26);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, chartRight, plotBottom);
  ctx.clip();

  const tagBg = hexToRgba(theme.chartBg, 0.9);
  const occupiedRightTagY: number[] = [];

  const placeRightTagY = (rawY: number): number => {
    let y = rawY;
    for (let guard = 0; guard < 5; guard++) {
      const collides = occupiedRightTagY.some((oy) => Math.abs(oy - y) < 13);
      if (!collides) break;
      y -= 13;
    }
    occupiedRightTagY.push(y);
    return y;
  };

  // Clean Default Chart: Render Major Support & Resistance (and PDH/PDL if space permits) without overlapping labels
  const hasAiSrDrawings = drawings.some((d) => d.isAiGenerated && d.aiCategory === 'sr' && !d.hidden);
  if (layers.supportResistance && !hasAiSrDrawings && technical && technical.symbol === symbol) {
    const drawSubtleSR = (lvl: number, color: string, label: string) => {
      const y = series.priceToCoordinate(lvl);
      if (y === null || y < 14 || y > plotBottom - 18) return;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(chartRight, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '500 9px "JetBrains Mono", monospace';
      const txt = `${label} ${lvl.toFixed(decimals)}`;
      const tw = ctx.measureText(txt).width + 6;
      const tagY = placeRightTagY(y - 13);
      ctx.fillStyle = tagBg;
      ctx.fillRect(chartRight - tw - 6, tagY, tw, 12);
      ctx.fillStyle = color;
      ctx.fillText(txt, chartRight - tw - 3, tagY + 9);
      ctx.restore();
    };
    (technical.structure.majorSupportLevels?.length
      ? technical.structure.majorSupportLevels
      : technical.structure.supportLevels
    )
      .slice(0, 2)
      .forEach((sLvl, idx) => {
        drawSubtleSR(sLvl, hexToRgba(theme.supportColor, 0.65), `S${idx + 1}`);
      });
    (technical.structure.majorResistanceLevels?.length
      ? technical.structure.majorResistanceLevels
      : technical.structure.resistanceLevels
    )
      .slice(0, 2)
      .forEach((rLvl, idx) => {
        drawSubtleSR(rLvl, hexToRgba(theme.resistanceColor, 0.65), `R${idx + 1}`);
      });
  }

  if (hideAllDrawings) {
    ctx.restore();
    return;
  }

  const allDrawings: ChartDrawing[] = drawings
    .filter((d) => isAiDrawingVisible(d, layers))
    .map((d, idx) => ({ d, idx }))
    .sort((a, b) => (a.d.zIndex ?? a.idx) - (b.d.zIndex ?? b.idx))
    .map((item) => item.d);

  const isCursorOnlyTool =
    drawTool === 'cursor' ||
    drawTool === 'crosshair' ||
    drawTool === 'cursor_dot' ||
    drawTool === 'cursor_arrow';
  const isFreehandTool = drawTool === 'brush' || drawTool === 'highlighter';
  const isSingleClickAnnot =
    drawTool === 'text' ||
    drawTool === 'anchored_text' ||
    drawTool === 'note' ||
    drawTool === 'price_note' ||
    drawTool === 'signpost' ||
    drawTool === 'price_label' ||
    drawTool === 'arrow_marker' ||
    drawTool === 'icon_arrow' ||
    drawTool === 'icon_shape' ||
    drawTool === 'icon_emoji' ||
    drawTool === 'icon_sticker' ||
    drawTool === 'sl_tool' ||
    isSmcMarkerToolType(drawTool as ChartDrawingType);

  if (!isCursorOnlyTool && !isFreehandTool && !isSingleClickAnnot && draftPoints.length >= 1) {
    const previewPts = hoverPoint ? [...draftPoints, hoverPoint] : [...draftPoints];
    allDrawings.push({
      id: '__draft__',
      type: drawTool as ChartDrawing['type'],
      points: previewPts,
      color: drawColor,
    });
  }
  if (brushPoints.length > 1) {
    allDrawings.push({
      id: '__brush__',
      type: drawTool === 'highlighter' ? 'highlighter' : 'brush',
      points: brushPoints,
      color: drawColor,
    });
  }

  const applyLineDash = (style?: DrawingLineStyle, thickness = 1.5) => {
    applyCanvasDashStyle(ctx, style, thickness);
  };

  const drawTag = (
    tx: number,
    ty: number,
    text: string,
    color: string,
    bg = tagBg,
    fontSize = 9.5
  ) => {
    ctx.save();
    ctx.font = `600 ${Math.max(8, fontSize)}px "JetBrains Mono", monospace`;
    const boxH = Math.max(12, Math.round(fontSize + 3.5));
    const tw = ctx.measureText(text).width + 8;
    ctx.fillStyle = bg;
    ctx.fillRect(tx, ty - boxH + 2, tw, boxH);
    ctx.fillStyle = color;
    ctx.fillText(text, tx + 4, ty - 1.5);
    ctx.restore();
  };

  for (const d of allDrawings) {
    const isSelected = selectedSet.has(d.id);
    const isHovered = d.id === hoveredDrawingId;
    const color = d.color || '#D4AF37';
    const borderEnabled = d.borderEnabled !== false;
    const fillEnabled = d.fillEnabled !== false;
    const borderOpacity = d.borderOpacity ?? 1;
    const borderColor = d.borderColor || color;
    const fillColor = d.fillColor || color;
    const textColor = d.textColor || color;
    const fontSize = d.fontSize ?? 10;
    const showLabel = d.showLabel !== false;
    const showPriceLevels = d.showPriceLevels !== false;
    const showMeasurements = d.showMeasurements !== false;
    const effExtLeft = Boolean(d.extendLeft || d.extendBoth);
    const effExtRight = Boolean(d.extendRight || d.extendBoth);
    const baseWidth = d.thickness ?? 1.5;

    ctx.save();
    ctx.strokeStyle = borderEnabled ? hexToRgba(borderColor, borderOpacity) : 'transparent';
    ctx.fillStyle = fillEnabled ? hexToRgba(fillColor, d.fillOpacity ?? 0.14) : 'transparent';
    ctx.lineWidth = borderEnabled
      ? isSelected
        ? Math.max(2.2, baseWidth + 0.7)
        : isHovered
        ? baseWidth + 0.4
        : baseWidth
      : 0;
    applyLineDash(d.lineStyle, baseWidth);

    if (isHorizontalLineToolType(d.type) && d.points[0]) {
      const y = series.priceToCoordinate(d.points[0].price);
      if (y !== null) {
        const isPossible = d.structureState === 'POSSIBLE';
        if (d.lineStyle) applyLineDash(d.lineStyle, baseWidth);
        else if (isPossible || d.type === 'horizontal') ctx.setLineDash([5, 4]);
        else if (d.type === 'ict_eqh' || d.type === 'ict_eql') ctx.setLineDash([7, 4]);
        else ctx.setLineDash([]);

        const startX =
          (d.type === 'ict_bsl' || d.type === 'ict_ssl' || d.type === 'ict_eqh' || d.type === 'ict_eql') &&
          !effExtLeft &&
          !d.isAiGenerated
            ? Math.max(0, coordForTime(d.points[0].time) ?? 0)
            : 0;

        if (borderEnabled) {
          ctx.beginPath();
          ctx.moveTo(startX, y);
          ctx.lineTo(chartRight, y);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        const baseName = d.label || getDefaultDrawingLabel(d.type);
        const stateTag = isIctOrSmcToolType(d.type) && isPossible ? ' (POSSIBLE)' : '';
        const timeStr = isIctOrSmcToolType(d.type) && !d.isAiGenerated ? ` · ${formatCompactChartTime(d.points[0].time)}` : '';
        const pricePart = showPriceLevels ? `${d.points[0].price.toFixed(decimals)}` : '';
        const labelTxt =
          d.type === 'horizontal'
            ? [d.label, pricePart].filter(Boolean).join(' · ') || pricePart
            : `${baseName}${stateTag}${pricePart ? ` · ${pricePart}` : ''}${timeStr}`;
        if (showLabel && labelTxt) {
          const anchorX =
            d.labelPosition === 'right'
              ? Math.max(8, chartRight - 140)
              : d.labelPosition === 'center'
              ? Math.max(8, (startX + chartRight) / 2 - 40)
              : Math.max(8, startX + 6);
          if (d.isAiGenerated) {
            const placedY = placeRightTagY(y - 2);
            ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
            const tw = ctx.measureText(labelTxt).width + 8;
            drawTag(chartRight - tw - 6, placedY, labelTxt, textColor, tagBg, fontSize);
          } else {
            drawTag(anchorX, y - 2, labelTxt, textColor, tagBg, fontSize);
          }
        }
      }
    } else if (d.type === 'sl_tool' && d.points[0]) {
      const slEval = evaluateStopLossTool({
        drawing: d,
        candles,
        decimals,
        instrument,
        technical,
      });
      if (slEval) {
        const ySL = series.priceToCoordinate(slEval.slPrice);
        const yEntry = series.priceToCoordinate(slEval.entryRef);
        const startTime = d.startTime ?? d.points[0].time;
        const stepSec = getNominalCandleStepSec(candles, d.timeframe || '15m');
        const endTime = d.endTime && d.endTime > startTime ? d.endTime : startTime + stepSec * 10;
        const anchorX = coordForTime(startTime);
        const anchorEndX = coordForTime(endTime);
        if (ySL !== null) {
          const slColor = '#FF4D5A';
          ctx.strokeStyle = slColor;
          ctx.lineWidth = isSelected ? 2.4 : 1.8;
          applyLineDash(d.lineStyle || 'solid');
          ctx.beginPath();
          ctx.moveTo(0, ySL);
          ctx.lineTo(chartRight, ySL);
          ctx.stroke();
          ctx.setLineDash([]);

          if (yEntry !== null && anchorX !== null && anchorEndX !== null) {
            const boxLeft = Math.min(anchorX, anchorEndX);
            const boxW = Math.max(2, Math.abs(anchorEndX - anchorX));
            if (boxLeft + boxW >= -4 && boxLeft <= chartRight + 4) {
              ctx.save();
              ctx.fillStyle = 'rgba(255, 77, 90, 0.10)';
              ctx.fillRect(boxLeft, Math.min(yEntry, ySL), boxW, Math.max(2, Math.abs(ySL - yEntry)));
              ctx.setLineDash([3, 3]);
              ctx.strokeStyle = 'rgba(245, 215, 110, 0.65)';
              ctx.beginPath();
              ctx.moveTo(boxLeft, yEntry);
              ctx.lineTo(boxLeft + boxW, yEntry);
              ctx.moveTo(anchorX, yEntry);
              ctx.lineTo(anchorX, ySL);
              ctx.stroke();
              ctx.restore();
              drawTag(boxLeft + 4, yEntry - 2, `Entry Ref ${slEval.entryRef.toFixed(decimals)}`, '#F5D76E');
            }
          }

          const atrPart = slEval.atr14 > 0 ? ` · ${slEval.atrMultiple.toFixed(2)}x ATR (1.5x=${slEval.atrRefSl.toFixed(decimals)})` : '';
          const swingPart = slEval.swingRefPrice !== null ? ` · ${slEval.swingRefLabel}` : '';
          const slTxt = `${d.label || 'STOP LOSS'} ${slEval.slPrice.toFixed(decimals)} (-${slEval.distance.toFixed(decimals)} / ${slEval.pctDistance.toFixed(2)}%${atrPart}${swingPart})`;
          drawTag(8, ySL - 2, slTxt, slColor, 'rgba(31, 11, 13, 0.94)');
        }
      }
    } else if (d.type === 'tp_tool' && d.points.length >= 1) {
      const tpEval = evaluateTakeProfitTool({ drawing: d, candles, decimals });
      if (tpEval) {
        const startTime = d.startTime ?? d.points[0].time;
        const stepSec = getNominalCandleStepSec(candles, d.timeframe || '15m');
        const endTime =
          d.endTime ?? (d.points[1] && d.points[1].time !== startTime ? d.points[1].time : startTime + stepSec * 12);
        const rawX1 = coordForTime(startTime);
        const rawX2 = coordForTime(endTime);
        if (rawX1 !== null && rawX2 !== null) {
          const leftX = Math.min(rawX1, rawX2);
          const rightX = Math.max(leftX + 2, Math.max(rawX1, rawX2));
          if (rightX >= -4 && leftX <= chartRight + 4) {
            const yEntry = series.priceToCoordinate(tpEval.entryRef);
            const yTP3 = series.priceToCoordinate(tpEval.tp3);
            if (yEntry !== null && yTP3 !== null) {
              ctx.setLineDash([]);
              ctx.fillStyle = hexToRgba('#00D68F', d.fillOpacity ?? 0.13);
              ctx.fillRect(leftX, Math.min(yEntry, yTP3), rightX - leftX, Math.max(4, Math.abs(yTP3 - yEntry)));

              ctx.strokeStyle = '#F5D76E';
              ctx.setLineDash([4, 3]);
              ctx.beginPath();
              ctx.moveTo(leftX, yEntry);
              ctx.lineTo(rightX, yEntry);
              ctx.stroke();
              ctx.setLineDash([]);

              const drawTpTarget = (val: number, tag: string, hit: boolean, dashed: boolean) => {
                const yt = series.priceToCoordinate(val);
                if (yt === null) return;
                ctx.strokeStyle = hit ? '#FFD700' : '#00D68F';
                ctx.lineWidth = hit ? 2 : dashed ? 1.15 : 1.7;
                ctx.setLineDash(dashed ? [4, 3] : []);
                ctx.beginPath();
                ctx.moveTo(leftX, yt);
                ctx.lineTo(rightX, yt);
                ctx.stroke();
                ctx.setLineDash([]);
                drawTag(leftX + 4, yt - 2, `${hit ? '✓ ' : ''}${tag}`, hit ? '#FFD700' : '#00D68F', hit ? 'rgba(11, 28, 22, 0.96)' : tagBg);
              };

              const rrTxt1 = tpEval.rr1 !== null ? ` · ${tpEval.rr1.toFixed(2)}R` : '';
              const rrTxt2 = tpEval.rr2 !== null ? ` · ${tpEval.rr2.toFixed(2)}R` : '';
              const rrTxt3 = tpEval.rr3 !== null ? ` · ${tpEval.rr3.toFixed(2)}R` : '';
              drawTpTarget(tpEval.tp1, `TP1 ${tpEval.tp1.toFixed(decimals)} (+${tpEval.tp1Dist.toFixed(decimals)} / ${tpEval.tp1Pct.toFixed(2)}%${rrTxt1})`, tpEval.tp1Hit, true);
              drawTpTarget(tpEval.tp2, `TP2 ${tpEval.tp2.toFixed(decimals)} (+${tpEval.tp2Dist.toFixed(decimals)} / ${tpEval.tp2Pct.toFixed(2)}%${rrTxt2})`, tpEval.tp2Hit, true);
              drawTpTarget(tpEval.tp3, `${d.label || 'TP3'} ${tpEval.tp3.toFixed(decimals)} (+${tpEval.tp3Dist.toFixed(decimals)} / ${tpEval.tp3Pct.toFixed(2)}%${rrTxt3})`, tpEval.tp3Hit, false);

              const histTxt = tpEval.histWinRatePct !== null ? ` · Hist ${tpEval.histWins}/${tpEval.histTotal} (${tpEval.histWinRatePct}%)` : '';
              drawTag(leftX + 4, yEntry + (tpEval.side === 'LONG' ? 14 : -4), `Entry ${tpEval.entryRef.toFixed(decimals)} · ${tpEval.partialStatus}${histTxt}`, '#F5D76E');
            }
          }
        }
      }
    } else if (d.type === 'horizontal_ray' && d.points[0]) {
      const x = coordForTime(d.points[0].time);
      const y = series.priceToCoordinate(d.points[0].price);
      if (x !== null && y !== null && x <= chartRight) {
        const lineStartX = Math.max(0, x);
        ctx.beginPath();
        ctx.moveTo(lineStartX, y);
        ctx.lineTo(chartRight, y);
        ctx.stroke();
        ctx.setLineDash([]);
        if (x >= -4) {
          ctx.beginPath();
          ctx.arc(x, y, 3, 0, Math.PI * 2);
          ctx.fill();
        }
        drawTag(x + 6, y - 2, d.label || d.points[0].price.toFixed(decimals), color);
      }
    } else if (d.type === 'vertical' && d.points[0]) {
      const x = coordForTime(d.points[0].time);
      if (x !== null && x >= -4 && x <= chartRight + 4) {
        if (!d.lineStyle) ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, plotBottom);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    } else if (d.type === 'cross_line' && d.points[0]) {
      const x = coordForTime(d.points[0].time);
      const y = series.priceToCoordinate(d.points[0].price);
      if (x !== null && y !== null) {
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(chartRight, y);
        if (x >= -4 && x <= chartRight + 4) {
          ctx.moveTo(x, 0);
          ctx.lineTo(x, plotBottom);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        if (x >= -4 && x <= chartRight + 4) {
          ctx.beginPath();
          ctx.arc(x, y, 3.5, 0, Math.PI * 2);
          ctx.fill();
          drawTag(x + 6, y - 4, d.points[0].price.toFixed(decimals), color);
        }
      }
    } else if (
      (d.type === 'trendline' ||
        d.type === 'ray' ||
        d.type === 'extended' ||
        d.type === 'arrow' ||
        d.type === 'info_line' ||
        d.type === 'trend_angle') &&
      d.points.length >= 2
    ) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        let sx: number = x1;
        let sy: number = y1;
        let ex: number = x2;
        let ey: number = y2;
        const dx = x2 - x1;
        const dy = y2 - y1;
        if (Math.abs(dx) > 0.5) {
          if (d.type === 'extended' || (effExtLeft && effExtRight)) {
            sx = 0;
            sy = y1 + dy * ((0 - x1) / dx);
            ex = chartRight;
            ey = y1 + dy * ((chartRight - x1) / dx);
          } else {
            if (d.type === 'ray' || effExtRight) {
              const targetX = dx > 0 ? chartRight : 0;
              ex = targetX;
              ey = y1 + dy * ((targetX - x1) / dx);
            }
            if (effExtLeft) {
              const targetLeftX = dx > 0 ? 0 : chartRight;
              sx = targetLeftX;
              sy = y1 + dy * ((targetLeftX - x1) / dx);
            }
          }
        }
        if (borderEnabled) {
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(ex, ey);
          ctx.stroke();
        }

        if (d.type === 'arrow' && borderEnabled) {
          const angle = Math.atan2(ey - sy, ex - sx);
          const headLen = 10;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(ex, ey);
          ctx.lineTo(ex - headLen * Math.cos(angle - Math.PI / 6), ey - headLen * Math.sin(angle - Math.PI / 6));
          ctx.moveTo(ex, ey);
          ctx.lineTo(ex - headLen * Math.cos(angle + Math.PI / 6), ey - headLen * Math.sin(angle + Math.PI / 6));
          ctx.stroke();
        } else if (d.type === 'trend_angle' && showMeasurements) {
          const angleRad = Math.atan2(-(y2 - y1), x2 - x1);
          const deg = (angleRad * 180) / Math.PI;
          const r = Math.min(44, Math.max(18, Math.hypot(dx, dy) * 0.45));
          ctx.save();
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x1 + r + 14, y1);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(x1, y1, r, 0, Math.atan2(y2 - y1, x2 - x1), y2 < y1);
          ctx.stroke();
          ctx.restore();
          drawTag(x1 + r + 6, y1 - 4, `${deg.toFixed(1)}°`, textColor, tagBg, fontSize);
        } else if (d.type === 'info_line' && showMeasurements) {
          const diff = d.points[1].price - d.points[0].price;
          const pct = d.points[0].price !== 0 ? (diff / d.points[0].price) * 100 : 0;
          const barsCount = candles.filter(
            (c) =>
              c.time >= Math.min(d.points[0].time, d.points[1].time) &&
              c.time <= Math.max(d.points[0].time, d.points[1].time)
          ).length;
          const deg = ((Math.atan2(-(y2 - y1), x2 - x1) * 180) / Math.PI).toFixed(1);
          const infoText = `${diff >= 0 ? '+' : ''}${diff.toFixed(decimals)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) · ${barsCount}b · ${deg}°`;
          drawTag((x1 + x2) / 2 - 40, (y1 + y2) / 2 - 8, infoText, '#F5D76E', tagBg, fontSize);
        }
        if (showLabel && d.showText !== false && d.label) {
          const lines = d.label.split(/\r?\n/);
          const safeFs = Math.max(8, fontSize);
          const weightStr = d.fontWeight === 'bold' ? '700' : '600';
          ctx.save();
          ctx.font = `${weightStr} ${safeFs}px "JetBrains Mono", monospace`;
          const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width), 20);
          const lh = Math.round(safeFs * 1.35);
          const boxW = maxW + 12;
          const boxH = lines.length * lh + 6;
          const lx =
            d.labelPosition === 'right'
              ? Math.max(Math.min(x1, x2), Math.max(x1, x2) - boxW)
              : d.labelPosition === 'left'
              ? Math.min(x1, x2) + 4
              : (x1 + x2) / 2 - boxW / 2;
          const lyTop = Math.min(y1, y2) - boxH - 4;
          const bgHex = d.textBgColor || '#0D0D0D';
          const bgAlpha = d.textBgOpacity ?? 0.88;
          if (bgAlpha > 0) {
            ctx.fillStyle = hexToRgba(bgHex, bgAlpha);
            ctx.fillRect(lx, lyTop, boxW, boxH);
          }
          ctx.fillStyle = d.textColor || textColor;
          const align = d.textAlign || 'left';
          ctx.textAlign = align;
          lines.forEach((line, idx) => {
            const txPos = align === 'center' ? lx + boxW / 2 : align === 'right' ? lx + boxW - 6 : lx + 6;
            ctx.fillText(line, txPos, lyTop + 3 + (idx + 1) * lh - 3);
          });
          ctx.restore();
        }
      }
    } else if (d.type === 'horizontal_channel' && d.points.length >= 2) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        const leftX = effExtLeft ? 0 : Math.min(x1, x2);
        const rightX = d.extendBoth || d.extendRight !== false ? chartRight : Math.max(x1, x2);
        const topY = Math.min(y1, y2);
        const botY = Math.max(y1, y2);
        const midY = (topY + botY) / 2;
        if (fillEnabled) {
          ctx.fillStyle = hexToRgba(fillColor, d.fillOpacity ?? 0.12);
          ctx.fillRect(leftX, topY, Math.max(4, rightX - leftX), Math.max(2, botY - topY));
        }
        if (borderEnabled) {
          ctx.beginPath();
          ctx.moveTo(leftX, topY);
          ctx.lineTo(rightX, topY);
          ctx.moveTo(leftX, botY);
          ctx.lineTo(rightX, botY);
          ctx.stroke();

          ctx.save();
          ctx.setLineDash([4, 4]);
          ctx.globalAlpha = 0.65;
          ctx.beginPath();
          ctx.moveTo(leftX, midY);
          ctx.lineTo(rightX, midY);
          ctx.stroke();
          ctx.restore();
        }
        const hiP = Math.max(d.points[0].price, d.points[1].price);
        const loP = Math.min(d.points[0].price, d.points[1].price);
        if (showLabel) {
          const lx = d.labelPosition === 'right' ? Math.max(leftX + 6, rightX - 130) : d.labelPosition === 'center' ? (leftX + rightX) / 2 - 40 : leftX + 6;
          const lbl = d.label || 'Horizontal Channel';
          const priceSuffix = showPriceLevels ? ` [${loP.toFixed(decimals)}–${hiP.toFixed(decimals)}]` : '';
          drawTag(lx, topY - 3, `${lbl}${priceSuffix}`, textColor, tagBg, fontSize);
        }
      }
    } else if (d.type === 'regression_trend' && d.points.length >= 2) {
      const tMin = Math.min(d.points[0].time, d.points[1].time);
      const tMax = Math.max(d.points[0].time, d.points[1].time);
      const slice = candles.filter((c) => c.time >= tMin && c.time <= tMax);
      const x1 = coordForTime(tMin);
      const x2 = coordForTime(tMax);
      const y1Fallback = series.priceToCoordinate(d.points[0].price);
      const y2Fallback = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && x2 !== null && y1Fallback !== null && y2Fallback !== null) {
        if (slice.length >= 3) {
          const n = slice.length;
          let sumX = 0;
          let sumY = 0;
          for (let i = 0; i < n; i++) {
            sumX += i;
            sumY += slice[i].close;
          }
          const meanX = sumX / n;
          const meanY = sumY / n;
          let num = 0;
          let den = 0;
          for (let i = 0; i < n; i++) {
            num += (i - meanX) * (slice[i].close - meanY);
            den += (i - meanX) * (i - meanX);
          }
          const slope = den > 0 ? num / den : 0;
          const intercept = meanY - slope * meanX;
          let sqErr = 0;
          for (let i = 0; i < n; i++) {
            const pred = intercept + slope * i;
            sqErr += (slice[i].close - pred) ** 2;
          }
          const stdDev = Math.sqrt(sqErr / n) * 2;
          const startPrice = intercept;
          const endPrice = intercept + slope * (n - 1);
          const ym1 = series.priceToCoordinate(startPrice);
          const ym2 = series.priceToCoordinate(endPrice);
          const yu1 = series.priceToCoordinate(startPrice + stdDev);
          const yu2 = series.priceToCoordinate(endPrice + stdDev);
          const yl1 = series.priceToCoordinate(startPrice - stdDev);
          const yl2 = series.priceToCoordinate(endPrice - stdDev);
          if (ym1 !== null && ym2 !== null && yu1 !== null && yu2 !== null && yl1 !== null && yl2 !== null) {
            if (fillEnabled) {
              ctx.fillStyle = hexToRgba(fillColor, d.fillOpacity ?? 0.12);
              ctx.beginPath();
              ctx.moveTo(x1, yu1);
              ctx.lineTo(x2, yu2);
              ctx.lineTo(x2, yl2);
              ctx.lineTo(x1, yl1);
              ctx.closePath();
              ctx.fill();
            }

            if (borderEnabled) {
              ctx.beginPath();
              ctx.moveTo(x1, yu1);
              ctx.lineTo(x2, yu2);
              ctx.moveTo(x1, yl1);
              ctx.lineTo(x2, yl2);
              ctx.stroke();

              ctx.setLineDash([5, 4]);
              ctx.beginPath();
              ctx.moveTo(x1, ym1);
              ctx.lineTo(x2, ym2);
              ctx.stroke();
              ctx.setLineDash([]);
            }
            if (showLabel) {
              drawTag(x1 + 6, Math.min(yu1, yu2) - 4, d.label || `Regression ±2σ (${n}b)`, textColor, tagBg, fontSize);
            }
          }
        } else if (borderEnabled) {
          ctx.beginPath();
          ctx.moveTo(x1, y1Fallback);
          ctx.lineTo(x2, y2Fallback);
          ctx.stroke();
        }
      }
    } else if (d.type === 'flat_top_bottom' && d.points.length >= 2) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        if (borderEnabled) {
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
        const y3 = d.points[2] ? series.priceToCoordinate(d.points[2].price) : y1;
        if (y3 !== null) {
          if (fillEnabled) {
            ctx.fillStyle = hexToRgba(fillColor, d.fillOpacity ?? 0.12);
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.lineTo(x2, y3);
            ctx.lineTo(x1, y3);
            ctx.closePath();
            ctx.fill();
          }
          if (borderEnabled) {
            ctx.beginPath();
            ctx.moveTo(x1, y3);
            ctx.lineTo(x2, y3);
            ctx.stroke();
          }
        }
      }
    } else if (d.type === 'disjoint_channel' && d.points.length >= 2) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        if (borderEnabled) {
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
        if (d.points[2]) {
          const y3 = series.priceToCoordinate(d.points[2].price);
          if (y3 !== null) {
            const slopeOpp = -(y2 - y1);
            const y4 = y3 + slopeOpp;
            if (fillEnabled) {
              ctx.fillStyle = hexToRgba(fillColor, d.fillOpacity ?? 0.12);
              ctx.beginPath();
              ctx.moveTo(x1, y1);
              ctx.lineTo(x2, y2);
              ctx.lineTo(x2, y4);
              ctx.lineTo(x1, y3);
              ctx.closePath();
              ctx.fill();
            }
            if (borderEnabled) {
              ctx.beginPath();
              ctx.moveTo(x1, y3);
              ctx.lineTo(x2, y4);
              ctx.stroke();
            }
          }
        }
      }
    } else if (
      (d.type === 'pitchfork' ||
        d.type === 'schiff_pitchfork' ||
        d.type === 'modified_schiff_pitchfork' ||
        d.type === 'inside_pitchfork') &&
      d.points.length >= 2
    ) {
      const x0 = coordForTime(d.points[0].time);
      const y0 = series.priceToCoordinate(d.points[0].price);
      const x1 = coordForTime(d.points[1].time);
      const y1 = series.priceToCoordinate(d.points[1].price);
      const x2 = d.points[2] ? coordForTime(d.points[2].time) : x1;
      const y2 = d.points[2] ? series.priceToCoordinate(d.points[2].price) : y1;
      if (x0 !== null && y0 !== null && x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        // Connect handle triangle lightly
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        if (d.points[2]) ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.restore();

        if (d.points[2]) {
          const mid12x = (x1 + x2) / 2;
          const mid12y = (y1 + y2) / 2;
          let ax: number = x0;
          let ay: number = y0;
          if (d.type === 'schiff_pitchfork') {
            ay = (y0 + y1) / 2;
          } else if (d.type === 'modified_schiff_pitchfork') {
            ax = (x0 + x1) / 2;
            ay = (y0 + y1) / 2;
          } else if (d.type === 'inside_pitchfork') {
            ax = (x0 + mid12x) / 2;
            ay = (y0 + mid12y) / 2;
          }
          const dx = mid12x - ax;
          const dy = mid12y - ay;
          const scale = Math.abs(dx) > 0.5 ? (dx > 0 ? chartRight - ax : -ax) / dx : 6;
          const endMx = ax + dx * Math.max(1, scale);
          const endMy = ay + dy * Math.max(1, scale);

          // Median line
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(endMx, endMy);
          ctx.stroke();

          // Outer & inner parallel tines
          const halfW = { x: x1 - mid12x, y: y1 - mid12y };
          const tineLevels = d.type === 'inside_pitchfork' ? [0.5, -0.5, 1, -1] : [1, -1, 0.5, -0.5];
          for (const mul of tineLevels) {
            const isHalf = Math.abs(mul) < 0.9;
            ctx.save();
            if (isHalf) {
              ctx.setLineDash([4, 4]);
              ctx.globalAlpha = 0.65;
            }
            const sx = (d.type === 'inside_pitchfork' ? ax : mid12x) + halfW.x * mul;
            const sy = (d.type === 'inside_pitchfork' ? ay : mid12y) + halfW.y * mul;
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(sx + dx * Math.max(1, scale), sy + dy * Math.max(1, scale));
            ctx.stroke();
            ctx.restore();
          }
        }
      }
    } else if ((d.type === 'channel' || d.type === 'fib_channel') && d.points.length >= 2) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        if (borderEnabled) {
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
        if (d.points[2]) {
          const y3 = series.priceToCoordinate(d.points[2].price);
          if (y3 !== null) {
            const dy = y3 - (y1 + y2) / 2;
            if (borderEnabled) {
              ctx.beginPath();
              ctx.moveTo(x1, y1 + dy);
              ctx.lineTo(x2, y2 + dy);
              ctx.stroke();

              if (d.type === 'fib_channel') {
                ctx.save();
                ctx.setLineDash([3, 3]);
                for (const frac of [0.382, 0.5, 0.618]) {
                  ctx.beginPath();
                  ctx.moveTo(x1, y1 + dy * frac);
                  ctx.lineTo(x2, y2 + dy * frac);
                  ctx.stroke();
                }
                ctx.restore();
              }
            }

            if (fillEnabled) {
              ctx.fillStyle = hexToRgba(fillColor, d.fillOpacity ?? 0.1);
              ctx.beginPath();
              ctx.moveTo(x1, y1);
              ctx.lineTo(x2, y2);
              ctx.lineTo(x2, y2 + dy);
              ctx.lineTo(x1, y1 + dy);
              ctx.closePath();
              ctx.fill();
            }
          }
        }
      }
    } else if (d.type === 'rotated_rectangle' && d.points.length >= 2) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        const p3 = d.points[2];
        const x3 = p3 ? coordForTime(p3.time) : x2;
        const y3 = p3 ? series.priceToCoordinate(p3.price) : y2 + 40;
        if (x3 !== null && y3 !== null) {
          const dx = x2 - x1;
          const dy = y2 - y1;
          const len = Math.max(1, Math.hypot(dx, dy));
          const nx = -dy / len;
          const ny = dx / len;
          const perpDist = (x3 - x1) * nx + (y3 - y1) * ny;
          const ox = nx * perpDist;
          const oy = ny * perpDist;

          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.lineTo(x2 + ox, y2 + oy);
          ctx.lineTo(x1 + ox, y1 + oy);
          ctx.closePath();
          if (fillEnabled) {
            ctx.fillStyle = hexToRgba(fillColor, d.fillOpacity ?? 0.14);
            ctx.fill();
          }
          if (borderEnabled) ctx.stroke();
        }
      }
    } else if (
      isZoneBoxToolType(d.type) &&
      d.type !== 'date_price_range' &&
      d.type !== 'gann_box' &&
      d.points.length === 2
    ) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        const rx = effExtLeft ? 0 : Math.min(x1, x2);
        const ry = Math.min(y1, y2);
        const rightEdge = effExtRight ? chartRight : Math.max(x1, x2);
        if (rightEdge < -4 || rx > chartRight + 4) {
          ctx.restore();
          continue;
        }
        const rw = Math.max(2, rightEdge - rx);
        const rh = Math.max(4, Math.abs(y2 - y1));
        const isPossible = d.structureState === 'POSSIBLE';
        if (isPossible && !d.lineStyle) ctx.setLineDash([5, 4]);

        if (d.type === 'ict_premium_discount') {
          const hiPrice = Math.max(d.points[0].price, d.points[1].price);
          const loPrice = Math.min(d.points[0].price, d.points[1].price);
          const eqPrice = (hiPrice + loPrice) / 2;
          const midY = ry + rh / 2;
          if (fillEnabled) {
            ctx.fillStyle = 'rgba(255, 77, 90, 0.11)';
            ctx.fillRect(rx, ry, rw, rh / 2);
            ctx.fillStyle = 'rgba(0, 214, 143, 0.11)';
            ctx.fillRect(rx, midY, rw, rh / 2);
          }
          if (borderEnabled) {
            ctx.strokeRect(rx, ry, rw, rh);
          }
          ctx.save();
          ctx.strokeStyle = '#FFD700';
          ctx.setLineDash([5, 3]);
          ctx.beginPath();
          ctx.moveTo(rx, midY);
          ctx.lineTo(rx + rw, midY);
          ctx.stroke();
          // OTE 61.8% & 79% dashed guides
          ctx.strokeStyle = hexToRgba('#D4AF37', 0.55);
          ctx.setLineDash([2, 3]);
          for (const pct of [0.618, 0.79]) {
            const oy = ry + rh * pct;
            ctx.beginPath();
            ctx.moveTo(rx, oy);
            ctx.lineTo(rx + rw, oy);
            ctx.stroke();
          }
          ctx.restore();
          if (showLabel) {
            drawTag(rx + 4, ry + 13, `PREMIUM 100%${showPriceLevels ? ` (${hiPrice.toFixed(decimals)})` : ''}`, '#FF4D5A', tagBg, fontSize);
            drawTag(rx + 4, midY - 2, `EQ 50%${showPriceLevels ? ` (${eqPrice.toFixed(decimals)})` : ''}`, '#FFD700', tagBg, fontSize);
            drawTag(rx + 4, ry + rh - 3, `DISCOUNT 0%${showPriceLevels ? ` (${loPrice.toFixed(decimals)})` : ''}`, '#00D68F', tagBg, fontSize);
          }
        } else {
          if (fillEnabled) {
            ctx.fillStyle = hexToRgba(fillColor, d.fillOpacity ?? 0.14);
            ctx.fillRect(rx, ry, rw, rh);
          }
          if (borderEnabled) {
            ctx.strokeRect(rx, ry, rw, rh);
          }

          // 50% CE / Mean Threshold line for FVG / OB / Breaker / BPR boxes
          if (
            borderEnabled &&
            (d.type === 'ict_fvg' ||
              d.type === 'ict_ifvg' ||
              d.type === 'ict_bull_ob' ||
              d.type === 'ict_bear_ob' ||
              d.type === 'ict_breaker' ||
              d.type === 'ict_mitigation' ||
              d.type === 'ict_bpr')
          ) {
            ctx.save();
            ctx.setLineDash([3, 3]);
            ctx.strokeStyle = hexToRgba(borderColor, 0.6);
            ctx.beginPath();
            ctx.moveTo(rx, ry + rh / 2);
            ctx.lineTo(rx + rw, ry + rh / 2);
            ctx.stroke();
            ctx.restore();
          }

          if (d.type === 'price_range' && showMeasurements) {
            const diff = Math.abs(d.points[1].price - d.points[0].price);
            const pct = d.points[0].price ? (diff / d.points[0].price) * 100 : 0;
            drawTag(rx + 6, ry + rh / 2 + 5, `Range ${diff.toFixed(decimals)} (${pct.toFixed(2)}%)`, '#F5F5F5', tagBg, fontSize);
          } else if (showLabel && d.showText !== false) {
            const hiP = Math.max(d.points[0].price, d.points[1].price).toFixed(decimals);
            const loP = Math.min(d.points[0].price, d.points[1].price).toFixed(decimals);
            const baseLbl = d.label || getDefaultDrawingLabel(d.type);
            const stateSuffix = isIctOrSmcToolType(d.type) && isPossible ? ' (Possible)' : '';
            const labelX = d.labelPosition === 'right' ? Math.max(rx + 4, rx + rw - 110) : d.labelPosition === 'center' ? rx + Math.max(4, rw / 2 - 40) : rx + 4;
            if (isIctOrSmcToolType(d.type) || d.type === 'sr_zone') {
              const tStart = formatCompactChartTime(Math.min(d.points[0].time, d.points[1].time));
              const priceRangeStr = showPriceLevels ? ` [${loP}–${hiP}]` : '';
              drawTag(labelX, ry + 13, `${baseLbl}${stateSuffix}${priceRangeStr} · ${tStart}`, textColor, tagBg, fontSize);
            } else if (d.label) {
              const lines = d.label.split(/\r?\n/);
              const safeFs = Math.max(8, fontSize);
              const weightStr = d.fontWeight === 'bold' ? '700' : '600';
              ctx.save();
              ctx.font = `${weightStr} ${safeFs}px "DM Sans", sans-serif`;
              const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width), 24);
              const lh = Math.round(safeFs * 1.35);
              const boxW = maxW + 12;
              const boxH = lines.length * lh + 6;
              const bx = d.labelPosition === 'right' ? Math.max(rx + 4, rx + rw - boxW - 4) : d.labelPosition === 'center' ? rx + Math.max(4, (rw - boxW) / 2) : rx + 4;
              const by = ry + 4;
              const bgHex = d.textBgColor || '#0D0D0D';
              const bgAlpha = d.textBgOpacity ?? 0.85;
              if (bgAlpha > 0) {
                ctx.fillStyle = hexToRgba(bgHex, bgAlpha);
                ctx.fillRect(bx, by, boxW, boxH);
              }
              ctx.fillStyle = d.textColor || textColor;
              const align = d.textAlign || 'left';
              ctx.textAlign = align;
              lines.forEach((line, idx) => {
                const txPos = align === 'center' ? bx + boxW / 2 : align === 'right' ? bx + boxW - 6 : bx + 6;
                ctx.fillText(line, txPos, by + 3 + (idx + 1) * lh - 3);
              });
              ctx.restore();
            }
          }
        }
        ctx.setLineDash([]);
      }
    } else if (isSmcSegmentToolType(d.type) && d.points.length >= 2) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        const isPossible = d.structureState === 'POSSIBLE';
        const endY = d.type === 'smc_inducement' ? y2 : y1;
        if (isPossible && !d.lineStyle) ctx.setLineDash([5, 4]);
        else if (!d.lineStyle && (d.type === 'smc_choch' || d.type === 'smc_internal')) ctx.setLineDash([6, 3]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, endY);
        ctx.stroke();
        // End marker tick
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(x2, endY, 3, 0, Math.PI * 2);
        ctx.fill();
        const baseLbl = d.label || getDefaultDrawingLabel(d.type);
        const stateTag = isPossible ? ' (Possible)' : '';
        drawTag(
          Math.min(x1, x2) + Math.abs(x2 - x1) * 0.25,
          Math.min(y1, endY) - 4,
          `${baseLbl}${stateTag} ${d.points[0].price.toFixed(decimals)} · ${formatCompactChartTime(d.points[1].time)}`,
          color
        );
      }
    } else if (isSmcMarkerToolType(d.type) && d.points[0]) {
      const x = coordForTime(d.points[0].time);
      const y = series.priceToCoordinate(d.points[0].price);
      if (x !== null && y !== null) {
        const isPossible = d.structureState === 'POSSIBLE';
        ctx.setLineDash([]);
        ctx.beginPath();
        if (d.type === 'smc_swing_high') {
          ctx.moveTo(x, y - 6);
          ctx.lineTo(x + 5, y + 3);
          ctx.lineTo(x - 5, y + 3);
          ctx.closePath();
        } else if (d.type === 'smc_swing_low') {
          ctx.moveTo(x, y + 6);
          ctx.lineTo(x + 5, y - 3);
          ctx.lineTo(x - 5, y - 3);
          ctx.closePath();
        } else {
          ctx.arc(x, y, 4.5, 0, Math.PI * 2);
        }
        ctx.fill();
        const baseLbl = d.label || getDefaultDrawingLabel(d.type);
        const stateTag = isPossible ? ' (Possible)' : '';
        drawTag(x + 7, y - 2, `${baseLbl}${stateTag} ${d.points[0].price.toFixed(decimals)} · ${formatCompactChartTime(d.points[0].time)}`, color);
      }
    } else if (d.type === 'circle' && d.points.length === 2) {
      const cx = coordForTime(d.points[0].time);
      const cy = series.priceToCoordinate(d.points[0].price);
      const ex = coordForTime(d.points[1].time);
      const ey = series.priceToCoordinate(d.points[1].price);
      if (cx !== null && cy !== null && ex !== null && ey !== null) {
        const r = Math.max(4, Math.hypot(ex - cx, ey - cy));
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        if (fillEnabled) {
          ctx.fillStyle = hexToRgba(fillColor, d.fillOpacity ?? 0.12);
          ctx.fill();
        }
        if (borderEnabled) ctx.stroke();
      }
    } else if (d.type === 'triangle' && d.points.length >= 2) {
      const p1x = coordForTime(d.points[0].time);
      const p1y = series.priceToCoordinate(d.points[0].price);
      const p2x = coordForTime(d.points[1].time);
      const p2y = series.priceToCoordinate(d.points[1].price);
      if (p1x !== null && p1y !== null && p2x !== null && p2y !== null) {
        if (d.points[2]) {
          const p3x = coordForTime(d.points[2].time);
          const p3y = series.priceToCoordinate(d.points[2].price);
          if (p3x !== null && p3y !== null) {
            ctx.beginPath();
            ctx.moveTo(p1x, p1y);
            ctx.lineTo(p2x, p2y);
            ctx.lineTo(p3x, p3y);
            ctx.closePath();
            if (fillEnabled) {
              ctx.fillStyle = hexToRgba(fillColor, d.fillOpacity ?? 0.14);
              ctx.fill();
            }
            if (borderEnabled) ctx.stroke();
          }
        } else if (borderEnabled) {
          ctx.beginPath();
          ctx.moveTo(p1x, p1y);
          ctx.lineTo(p2x, p2y);
          ctx.stroke();
        }
      }
    } else if (d.type === 'ellipse' && d.points.length === 2) {
      const cx = coordForTime(d.points[0].time);
      const cy = series.priceToCoordinate(d.points[0].price);
      const ex = coordForTime(d.points[1].time);
      const ey = series.priceToCoordinate(d.points[1].price);
      if (cx !== null && cy !== null && ex !== null && ey !== null) {
        const rx = Math.max(6, Math.abs(ex - cx));
        const ry = Math.max(6, Math.abs(ey - cy));
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        if (fillEnabled) {
          ctx.fillStyle = hexToRgba(fillColor, d.fillOpacity ?? 0.12);
          ctx.fill();
        }
        if (borderEnabled) ctx.stroke();
      }
    } else if ((d.type === 'path' || d.type === 'polyline') && d.points.length >= 2) {
      const screenPts = d.points
        .map((p) => ({
          x: coordForTime(p.time) as number | null,
          y: series.priceToCoordinate(p.price) as number | null,
        }))
        .filter((p): p is { x: number; y: number } => p.x !== null && p.y !== null);
      if (screenPts.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(screenPts[0].x, screenPts[0].y);
        for (let i = 1; i < screenPts.length; i++) {
          ctx.lineTo(screenPts[i].x, screenPts[i].y);
        }
        ctx.stroke();
        if (d.type === 'path') {
          const prev = screenPts[screenPts.length - 2];
          const last = screenPts[screenPts.length - 1];
          const ang = Math.atan2(last.y - prev.y, last.x - prev.x);
          const headLen = 10;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(last.x, last.y);
          ctx.lineTo(last.x - headLen * Math.cos(ang - Math.PI / 6), last.y - headLen * Math.sin(ang - Math.PI / 6));
          ctx.moveTo(last.x, last.y);
          ctx.lineTo(last.x - headLen * Math.cos(ang + Math.PI / 6), last.y - headLen * Math.sin(ang + Math.PI / 6));
          ctx.stroke();
        }
      }
    } else if (d.type === 'gann_box' && d.points.length === 2) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        const rx = Math.min(x1, x2);
        const ry = Math.min(y1, y2);
        const rw = Math.max(8, Math.abs(x2 - x1));
        const rh = Math.max(8, Math.abs(y2 - y1));
        ctx.fillStyle = hexToRgba(color, d.fillOpacity ?? 0.08);
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.save();
        ctx.setLineDash([3, 3]);
        for (const r of [0.25, 0.382, 0.5, 0.618, 0.75]) {
          ctx.beginPath();
          ctx.moveTo(rx, ry + rh * r);
          ctx.lineTo(rx + rw, ry + rh * r);
          ctx.moveTo(rx + rw * r, ry);
          ctx.lineTo(rx + rw * r, ry + rh);
          ctx.stroke();
        }
        // Diagonals
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx + rw, ry + rh);
        ctx.moveTo(rx, ry + rh);
        ctx.lineTo(rx + rw, ry);
        ctx.stroke();
        ctx.restore();
      }
    } else if (d.type === 'gann_fan' && d.points.length >= 2) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        const dx = Math.abs(x2 - x1) < 4 ? 40 : x2 - x1;
        const dy = y2 - y1;
        const ratios: Array<[string, number]> = [
          ['8x1', 8],
          ['4x1', 4],
          ['3x1', 3],
          ['2x1', 2],
          ['1x1', 1],
          ['1x2', 0.5],
          ['1x3', 1 / 3],
          ['1x4', 0.25],
          ['1x8', 0.125],
        ];
        const scale = Math.max(2, (chartRight - x1) / Math.max(10, Math.abs(dx)));
        for (const [label, mul] of ratios) {
          const ex = x1 + dx * scale;
          const ey = y1 + dy * mul * scale;
          ctx.save();
          ctx.strokeStyle = label === '1x1' ? '#FFD700' : hexToRgba(color, 0.7);
          ctx.lineWidth = label === '1x1' ? 1.8 : 1;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(ex, ey);
          ctx.stroke();
          const lx = x1 + dx * 0.9;
          const ly = y1 + dy * mul * 0.9;
          if (ly > 14 && ly < plotBottom - 14) {
            drawTag(lx + 4, ly, label, label === '1x1' ? '#FFD700' : color);
          }
          ctx.restore();
        }
      }
    } else if (
      (d.type === 'xabcd_pattern' ||
        d.type === 'abcd_pattern' ||
        d.type === 'head_and_shoulders' ||
        d.type === 'elliott_impulse' ||
        d.type === 'elliott_correction') &&
      d.points.length >= 2
    ) {
      const screenPts = d.points
        .map((p) => ({
          x: coordForTime(p.time) as number | null,
          y: series.priceToCoordinate(p.price) as number | null,
          price: p.price,
        }))
        .filter((p): p is { x: number; y: number; price: number } => p.x !== null && p.y !== null);
      if (screenPts.length >= 2) {
        // Shaded sub-triangles for harmonic & H&S
        if (d.type === 'xabcd_pattern' && screenPts.length >= 3) {
          ctx.fillStyle = hexToRgba(color, d.fillOpacity ?? 0.14);
          ctx.beginPath();
          ctx.moveTo(screenPts[0].x, screenPts[0].y);
          ctx.lineTo(screenPts[1].x, screenPts[1].y);
          ctx.lineTo(screenPts[2].x, screenPts[2].y);
          ctx.closePath();
          ctx.fill();
          if (screenPts.length >= 5) {
            ctx.beginPath();
            ctx.moveTo(screenPts[2].x, screenPts[2].y);
            ctx.lineTo(screenPts[3].x, screenPts[3].y);
            ctx.lineTo(screenPts[4].x, screenPts[4].y);
            ctx.closePath();
            ctx.fill();
          }
        } else if (d.type === 'head_and_shoulders' && screenPts.length >= 4) {
          ctx.fillStyle = hexToRgba(color, d.fillOpacity ?? 0.12);
          ctx.beginPath();
          ctx.moveTo(screenPts[0].x, screenPts[0].y);
          for (let i = 1; i < screenPts.length; i++) ctx.lineTo(screenPts[i].x, screenPts[i].y);
          ctx.closePath();
          ctx.fill();
          // Neckline between pt 1 & pt 3
          ctx.save();
          ctx.strokeStyle = '#FFD700';
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(screenPts[1].x, screenPts[1].y);
          ctx.lineTo(screenPts[3].x, screenPts[3].y);
          ctx.stroke();
          ctx.restore();
        }

        // Legs
        ctx.beginPath();
        ctx.moveTo(screenPts[0].x, screenPts[0].y);
        for (let i = 1; i < screenPts.length; i++) ctx.lineTo(screenPts[i].x, screenPts[i].y);
        ctx.stroke();

        const labelsMap: Record<string, string[]> = {
          xabcd_pattern: ['X', 'A', 'B', 'C', 'D'],
          abcd_pattern: ['A', 'B', 'C', 'D'],
          head_and_shoulders: ['LS', 'NL', 'HEAD', 'NL', 'RS'],
          elliott_impulse: ['(0)', '(1)', '(2)', '(3)', '(4)', '(5)'],
          elliott_correction: ['(0)', '(A)', '(B)', '(C)'],
        };
        const lbls = labelsMap[d.type] || [];
        screenPts.forEach((pt, idx) => {
          drawTag(pt.x - 10, pt.y - 6, lbls[idx] || `${idx}`, color);
        });
      }
    } else if (d.type === 'fibonacci' && d.points.length === 2) {
      const x1 = coordForTime(d.points[0].time);
      const x2 = coordForTime(d.points[1].time);
      const p1 = d.points[0].price;
      const p2 = d.points[1].price;
      if (x1 !== null && x2 !== null) {
        const left = effExtLeft ? 0 : Math.min(x1, x2);
        const right = effExtRight ? chartRight : Math.max(left + 6, Math.max(x1, x2));
        if (right >= -4 && left <= chartRight + 4) {
          const diff = p2 - p1;
          const levelConfigs: FibLevelConfig[] = (
            d.fibLevelsConfig && d.fibLevelsConfig.length > 0
              ? d.fibLevelsConfig
              : DEFAULT_FIB_RETRACEMENT_LEVELS
          ).filter((l) => l.enabled);

          const renderedRows: Array<{ y: number; lvl: FibLevelConfig; price: number }> = [];
          for (const lvl of levelConfigs) {
            const lvlPrice = p2 - diff * lvl.value;
            const y = series.priceToCoordinate(lvlPrice);
            if (y !== null) {
              renderedRows.push({ y, lvl, price: lvlPrice });
            }
          }
          renderedRows.sort((a, b) => a.y - b.y);

          if (d.fibBackgroundFill !== false && fillEnabled && renderedRows.length >= 2) {
            const bandAlpha = d.fibFillOpacity ?? 0.07;
            for (let i = 0; i < renderedRows.length - 1; i++) {
              const topRow = renderedRows[i];
              const botRow = renderedRows[i + 1];
              const bandColor = topRow.lvl.color || fillColor;
              ctx.fillStyle = hexToRgba(bandColor, bandAlpha);
              ctx.fillRect(left, topRow.y, Math.max(4, right - left), Math.max(1, botRow.y - topRow.y));
            }
          }

          for (const row of renderedRows) {
            const lvlColor = row.lvl.color || color;
            const lvlWidth = row.lvl.thickness ?? (row.lvl.value === 0.618 || row.lvl.value === 0.5 ? 1.5 : 1);
            ctx.save();
            ctx.strokeStyle = hexToRgba(lvlColor, borderOpacity);
            ctx.lineWidth = isSelected ? Math.max(1.4, lvlWidth + 0.3) : lvlWidth;
            applyLineDash(row.lvl.lineStyle || d.lineStyle || 'solid', lvlWidth);
            ctx.beginPath();
            ctx.moveTo(left, row.y);
            ctx.lineTo(right, row.y);
            ctx.stroke();
            ctx.setLineDash([]);
            if (showLabel) {
              const pctLbl = row.lvl.label || `${(row.lvl.value * 100).toFixed(1)}%`;
              const priceSuffix = showPriceLevels ? ` (${row.price.toFixed(decimals)})` : '';
              const text = `${pctLbl}${priceSuffix}`;
              ctx.fillStyle = d.textColor ? d.textColor : lvlColor;
              ctx.font = `500 ${fontSize}px "JetBrains Mono", monospace`;
              const tx =
                d.labelPosition === 'right'
                  ? Math.max(left + 6, right - ctx.measureText(text).width - 8)
                  : d.labelPosition === 'center'
                  ? (left + right) / 2 - ctx.measureText(text).width / 2
                  : left + 6;
              ctx.fillText(text, tx, row.y - 3);
            }
            ctx.restore();
          }
        }
      }
    } else if ((d.type === 'fib_extension' || d.type === 'fib_trend_extension') && d.points.length >= 2) {
      const x1 = coordForTime(d.points[0].time);
      const x2 = coordForTime(d.points[1].time);
      const p0 = d.points[0].price;
      const p1 = d.points[1].price;
      const anchorP = d.points[2]?.price ?? p1;
      const anchorX = d.points[2] ? coordForTime(d.points[2].time) : x2;
      if (x1 !== null && x2 !== null && anchorX !== null) {
        const y0 = series.priceToCoordinate(p0);
        const y1 = series.priceToCoordinate(p1);
        const y2 = series.priceToCoordinate(anchorP);
        if (y0 !== null && y1 !== null && y2 !== null) {
          ctx.save();
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = hexToRgba(borderColor, 0.55);
          ctx.beginPath();
          ctx.moveTo(x1, y0);
          ctx.lineTo(x2, y1);
          if (d.points[2]) ctx.lineTo(anchorX, y2);
          ctx.stroke();
          ctx.restore();
        }
        const diff = p1 - p0;
        const left = effExtLeft ? 0 : Math.min(x1, x2, anchorX);
        const right = effExtRight ? chartRight : Math.max(left + 6, Math.max(x1, x2, anchorX));
        if (right >= -4 && left <= chartRight + 4) {
          const levelConfigs: FibLevelConfig[] = (
            d.fibLevelsConfig && d.fibLevelsConfig.length > 0
              ? d.fibLevelsConfig
              : DEFAULT_FIB_EXTENSION_LEVELS
          ).filter((l) => l.enabled);

          const renderedRows: Array<{ y: number; lvl: FibLevelConfig; price: number }> = [];
          for (const lvl of levelConfigs) {
            const lvlPrice = anchorP + diff * lvl.value;
            const y = series.priceToCoordinate(lvlPrice);
            if (y !== null) {
              renderedRows.push({ y, lvl, price: lvlPrice });
            }
          }
          renderedRows.sort((a, b) => a.y - b.y);

          if (d.fibBackgroundFill !== false && fillEnabled && renderedRows.length >= 2) {
            const bandAlpha = d.fibFillOpacity ?? 0.06;
            for (let i = 0; i < renderedRows.length - 1; i++) {
              ctx.fillStyle = hexToRgba(renderedRows[i].lvl.color || fillColor, bandAlpha);
              ctx.fillRect(left, renderedRows[i].y, Math.max(4, right - left), Math.max(1, renderedRows[i + 1].y - renderedRows[i].y));
            }
          }

          for (const row of renderedRows) {
            const lvlColor = row.lvl.color || color;
            const lvlWidth = row.lvl.thickness ?? (row.lvl.value === 1.618 || row.lvl.value === 1 ? 1.5 : 1);
            ctx.save();
            ctx.strokeStyle = hexToRgba(lvlColor, borderOpacity);
            ctx.lineWidth = isSelected ? Math.max(1.4, lvlWidth + 0.3) : lvlWidth;
            applyLineDash(row.lvl.lineStyle || d.lineStyle || 'solid', lvlWidth);
            ctx.beginPath();
            ctx.moveTo(left, row.y);
            ctx.lineTo(right, row.y);
            ctx.stroke();
            ctx.setLineDash([]);
            if (showLabel) {
              const extLbl = row.lvl.label || `${row.lvl.value.toFixed(3)}`;
              const priceSuffix = showPriceLevels ? ` (${row.price.toFixed(decimals)})` : '';
              const text = `Ext ${extLbl}${priceSuffix}`;
              ctx.fillStyle = d.textColor ? d.textColor : lvlColor;
              ctx.font = `500 ${fontSize}px "JetBrains Mono", monospace`;
              const tx =
                d.labelPosition === 'right'
                  ? Math.max(left + 6, right - ctx.measureText(text).width - 8)
                  : d.labelPosition === 'center'
                  ? (left + right) / 2 - ctx.measureText(text).width / 2
                  : left + 6;
              ctx.fillText(text, tx, row.y - 3);
            }
            ctx.restore();
          }
        }
      }
    } else if (d.type === 'fib_fan' && d.points.length >= 2) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.restore();

        const levels = (
          d.fibLevelsConfig && d.fibLevelsConfig.length > 0
            ? d.fibLevelsConfig
            : DEFAULT_FIB_FAN_ARC_LEVELS
        ).filter((l) => l.enabled);

        const dx = x2 - x1;
        const dy = y2 - y1;
        const scale = Math.abs(dx) > 1 ? Math.max(1.2, (dx > 0 ? chartRight - x1 : -x1) / dx) : 2;
        for (const lvl of levels) {
          const targetY = y1 + dy * lvl.value;
          const endX = x1 + dx * scale;
          const endY = y1 + (targetY - y1) * scale;
          ctx.save();
          ctx.strokeStyle = hexToRgba(lvl.color || color, borderOpacity);
          ctx.lineWidth = lvl.thickness ?? 1.2;
          applyLineDash(lvl.lineStyle || d.lineStyle || 'dashed', lvl.thickness ?? 1.2);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(endX, endY);
          ctx.stroke();
          if (showLabel) {
            const lx = x1 + dx * 0.9;
            const ly = y1 + (targetY - y1) * 0.9;
            if (ly > 14 && ly < plotBottom - 14) {
              drawTag(lx + 4, ly, lvl.label || `${(lvl.value * 100).toFixed(1)}%`, lvl.color || textColor, tagBg, fontSize);
            }
          }
          ctx.restore();
        }
      }
    } else if (d.type === 'fib_arc' && d.points.length >= 2) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        const baseRadius = Math.max(12, Math.hypot(x2 - x1, y2 - y1));
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.restore();

        const levels = (
          d.fibLevelsConfig && d.fibLevelsConfig.length > 0
            ? d.fibLevelsConfig
            : DEFAULT_FIB_FAN_ARC_LEVELS
        ).filter((l) => l.enabled);

        const isUpward = y2 <= y1;
        const startAngle = isUpward ? Math.PI : 0;
        const endAngle = isUpward ? Math.PI * 2 : Math.PI;
        for (const lvl of levels) {
          const r = baseRadius * lvl.value;
          if (r < 4) continue;
          ctx.save();
          ctx.strokeStyle = hexToRgba(lvl.color || color, borderOpacity);
          ctx.lineWidth = lvl.thickness ?? 1.2;
          applyLineDash(lvl.lineStyle || d.lineStyle || 'solid', lvl.thickness ?? 1.2);
          ctx.beginPath();
          ctx.arc(x1, y1, r, startAngle, endAngle);
          ctx.stroke();
          if (showLabel) {
            const labelY = isUpward ? y1 - r - 2 : y1 + r + 12;
            if (labelY > 12 && labelY < plotBottom - 8) {
              drawTag(x1 - 14, labelY, lvl.label || `${(lvl.value * 100).toFixed(1)}%`, lvl.color || textColor, tagBg, fontSize);
            }
          }
          ctx.restore();
        }
      }
    } else if (d.type === 'fib_timezone' && d.points.length === 2) {
      const x1 = coordForTime(d.points[0].time);
      const x2 = coordForTime(d.points[1].time);
      if (x1 !== null && x2 !== null) {
        const unit = Math.max(10, Math.abs(x2 - x1));
        for (const n of FIB_TIME_NUMS) {
          const vx = x1 + unit * n;
          if (vx >= -4 && vx <= chartRight) {
            ctx.strokeStyle = hexToRgba(color, 0.65);
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(vx, 0);
            ctx.lineTo(vx, plotBottom);
            ctx.stroke();
            ctx.setLineDash([]);
            drawTag(vx + 3, 20, `${n}`, color);
          }
        }
      }
    } else if (
      (d.type === 'long_pos' || d.type === 'short_pos' || d.type === 'rr_tool' || d.type === 'entry_sl_tp') &&
      d.points.length >= 2
    ) {
      const sim = evaluateRRSimulation({
        drawing: d,
        candles,
        decimals,
        instrument,
        defaultBalance,
      });
      if (sim) {
        const {
          side,
          entry,
          sl,
          tp1,
          tp2,
          tp3,
          riskDist,
          rewardDist,
          rrRatio,
          tp1R,
          tp2R,
          riskPips,
          rewardPips,
          riskPricePct,
          rewardPricePct,
          riskPct,
          riskAmount,
          lotText,
          potentialProfit,
          potentialLoss,
          tp1Hit,
          tp2Hit,
          tp3Hit,
          partialStatus,
          status,
          closedPnl,
          openPnl,
        } = sim;

        const startTime = d.startTime ?? d.points[0].time;
        const stepSec = getNominalCandleStepSec(candles, d.timeframe || '15m');
        const endTime =
          d.endTime ?? (d.points[2] && d.points[2].time !== startTime ? d.points[2].time : startTime + stepSec * 14);
        const rawX1 = coordForTime(startTime);
        const rawX2 = coordForTime(endTime);

        if (rawX1 !== null && rawX2 !== null) {
          const leftX = Math.min(rawX1, rawX2);
          const rightX = Math.max(leftX + 2, Math.max(rawX1, rawX2));
          if (rightX < -4 || leftX > chartRight + 4) {
            ctx.restore();
            continue;
          }

          const yEntry = series.priceToCoordinate(entry);
          const ySL = series.priceToCoordinate(sl);
          const yTP3 = series.priceToCoordinate(tp3);

          if (yEntry !== null && ySL !== null && yTP3 !== null) {
            ctx.setLineDash([]);
            const riskY = Math.min(yEntry, ySL);
            const riskH = Math.max(2, Math.abs(ySL - yEntry));
            const rewardY = Math.min(yEntry, yTP3);
            const rewardH = Math.max(2, Math.abs(yTP3 - yEntry));

            // Transparent Crimson Risk Rectangle
            ctx.fillStyle = 'rgba(255, 77, 90, 0.16)';
            ctx.fillRect(leftX, riskY, rightX - leftX, riskH);

            // Transparent Emerald Reward Rectangle
            ctx.fillStyle = 'rgba(0, 214, 143, 0.15)';
            ctx.fillRect(leftX, rewardY, rightX - leftX, rewardH);

            if (isSelected || isHovered) {
              ctx.save();
              ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
              ctx.lineWidth = 1;
              ctx.strokeRect(leftX, Math.min(riskY, rewardY), rightX - leftX, Math.max(yEntry, ySL, yTP3) - Math.min(yEntry, ySL, yTP3));
              ctx.restore();
            }

            // Entry Line (Gold)
            ctx.strokeStyle = '#D4AF37';
            ctx.lineWidth = 1.85;
            ctx.beginPath();
            ctx.moveTo(leftX, yEntry);
            ctx.lineTo(rightX, yEntry);
            ctx.stroke();

            // Entry Anchor Marker Dot
            ctx.fillStyle = '#F5D76E';
            ctx.beginPath();
            ctx.arc(leftX, yEntry, 4, 0, Math.PI * 2);
            ctx.fill();

            // SL Line (Crimson)
            ctx.strokeStyle = '#FF4D5A';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(leftX, ySL);
            ctx.lineTo(rightX, ySL);
            ctx.stroke();

            // TP1 / TP2 / TP3 Lines (Emerald with Hit State)
            const boxWidth = rightX - leftX;
            const drawTpLine = (val: number, tagText: string, dashed: boolean, hit: boolean) => {
              const yt = series.priceToCoordinate(val);
              if (yt === null) return;
              ctx.strokeStyle = hit ? '#FFD700' : '#00D68F';
              ctx.lineWidth = hit ? 1.8 : dashed ? 1.1 : 1.6;
              ctx.setLineDash(dashed ? [4, 3] : []);
              ctx.beginPath();
              ctx.moveTo(leftX, yt);
              ctx.lineTo(rightX, yt);
              ctx.stroke();
              ctx.setLineDash([]);
              if (boxWidth >= 28) {
                drawTag(leftX + 4, yt - 2, `${hit ? '✓ ' : ''}${tagText}`, hit ? '#FFD700' : '#00D68F');
              }
            };

            drawTpLine(tp1, `TP1 ${tp1.toFixed(decimals)} (${tp1R.toFixed(2)}R)`, true, tp1Hit);
            drawTpLine(tp2, `TP2 ${tp2.toFixed(decimals)} (${tp2R.toFixed(2)}R)`, true, tp2Hit);
            const tpTag = `TP3 ${tp3.toFixed(decimals)} (+${rewardDist.toFixed(decimals)} / ${rewardPips.toFixed(1)}p / +${rewardPricePct.toFixed(2)}%) · +$${potentialProfit.toFixed(2)}`;
            drawTpLine(tp3, tpTag, false, tp3Hit);

            if (boxWidth >= 28) {
              const entryLabel = `${d.label || side} ${entry.toFixed(decimals)} · ${lotText} · Risk $${riskAmount.toFixed(2)} (${riskPct}%)`;
              const slLabel = `SL ${sl.toFixed(decimals)} (-${riskDist.toFixed(decimals)} / ${riskPips.toFixed(1)}p / -${riskPricePct.toFixed(2)}%) · -$${potentialLoss.toFixed(2)}`;
              drawTag(leftX + 6, yEntry - 2, entryLabel, '#F5D76E');
              drawTag(leftX + 4, ySL + (side === 'LONG' ? 13 : -3), slLabel, '#FF4D5A');

              const partialTxt = partialStatus === 'TP1_HIT' || partialStatus === 'TP2_HIT' ? ` · ${partialStatus.replace('_', ' ')}` : '';
              const simText =
                status === 'TARGET_HIT'
                  ? `TP3 hit · Closed P/L +$${closedPnl.toFixed(2)}`
                  : status === 'STOP_HIT'
                  ? `Stop hit${tp1Hit ? ' (after TP1)' : ''} · Closed P/L -$${Math.abs(closedPnl).toFixed(2)}`
                  : `Open P/L ${openPnl >= 0 ? '+' : '-'}$${Math.abs(openPnl).toFixed(2)}${partialTxt}`;
              const rrLabel = `R:R 1 : ${rrRatio.toFixed(2)} · ${simText}`;
              ctx.font = '700 10px "JetBrains Mono", monospace';
              const bw = ctx.measureText(rrLabel).width + 12;
              const by = side === 'LONG' ? yEntry + 5 : yEntry - 21;
              const badgeX = boxWidth >= bw + 8 ? rightX - bw : leftX + 4;
              const badgeBg =
                status === 'TARGET_HIT' ? '#0B1C16' : status === 'STOP_HIT' ? '#1F0B0D' : '#0D0D0D';
              const badgeBorder =
                status === 'TARGET_HIT' ? '#00D68F' : status === 'STOP_HIT' ? '#FF4D5A' : '#D4AF37';
              const badgeTextColor =
                status === 'TARGET_HIT' ? '#00D68F' : status === 'STOP_HIT' ? '#FF4D5A' : '#F5D76E';
              ctx.fillStyle = badgeBg;
              ctx.fillRect(badgeX, by, bw, 16);
              ctx.strokeStyle = badgeBorder;
              ctx.lineWidth = 1.1;
              ctx.strokeRect(badgeX, by, bw, 16);
              ctx.fillStyle = badgeTextColor;
              ctx.fillText(rrLabel, badgeX + 6, by + 11.5);
            }
          }
        }
      }
    } else if ((d.type === 'measure' || d.type === 'date_price_range') && d.points.length === 2) {
      const x1 = coordForTime(d.points[0].time);
      const y1 = series.priceToCoordinate(d.points[0].price);
      const x2 = coordForTime(d.points[1].time);
      const y2 = series.priceToCoordinate(d.points[1].price);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
        const rx = Math.min(x1, x2);
        const ry = Math.min(y1, y2);
        const rw = Math.abs(x2 - x1);
        const rh = Math.abs(y2 - y1);
        const diff = d.points[1].price - d.points[0].price;
        const pct = d.points[0].price !== 0 ? (diff / d.points[0].price) * 100 : 0;
        const barsCount = candles.filter(
          (c) => c.time >= Math.min(d.points[0].time, d.points[1].time) && c.time <= Math.max(d.points[0].time, d.points[1].time)
        ).length;
        const secSpan = Math.abs(d.points[1].time - d.points[0].time);
        const hrs = Math.round(secSpan / 3600);
        const mins = Math.round((secSpan % 3600) / 60);
        const durTxt = hrs >= 24 ? `${Math.floor(hrs / 24)}d ${hrs % 24}h` : hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
        ctx.fillStyle = diff >= 0 ? 'rgba(0, 214, 143, 0.12)' : 'rgba(255, 77, 90, 0.12)';
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeStyle = diff >= 0 ? '#00D68F' : '#FF4D5A';
        ctx.strokeRect(rx, ry, rw, rh);
        const label =
          d.type === 'date_price_range'
            ? `${diff >= 0 ? '+' : ''}${diff.toFixed(decimals)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) · ${barsCount}b · ${durTxt}`
            : `${diff >= 0 ? '+' : ''}${diff.toFixed(decimals)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) · ${barsCount} bars`;
        ctx.font = '600 10px "JetBrains Mono", monospace';
        const tw = ctx.measureText(label).width + 12;
        ctx.fillStyle = '#0D0D0D';
        ctx.fillRect(rx + rw / 2 - tw / 2, ry + rh / 2 - 10, tw, 18);
        ctx.strokeRect(rx + rw / 2 - tw / 2, ry + rh / 2 - 10, tw, 18);
        ctx.fillStyle = '#F5F5F5';
        ctx.fillText(label, rx + rw / 2 - tw / 2 + 6, ry + rh / 2 + 3);
      }
    } else if (d.type === 'date_range' && d.points.length === 2) {
      const x1 = coordForTime(d.points[0].time);
      const x2 = coordForTime(d.points[1].time);
      if (x1 !== null && x2 !== null) {
        const rx = Math.min(x1, x2);
        const rw = Math.max(4, Math.abs(x2 - x1));
        const barsCount = candles.filter(
          (c) => c.time >= Math.min(d.points[0].time, d.points[1].time) && c.time <= Math.max(d.points[0].time, d.points[1].time)
        ).length;
        const secSpan = Math.abs(d.points[1].time - d.points[0].time);
        const hrs = Math.round(secSpan / 3600);
        const mins = Math.round((secSpan % 3600) / 60);
        const durTxt = hrs >= 24 ? `${Math.floor(hrs / 24)}d ${hrs % 24}h` : hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
        ctx.fillStyle = hexToRgba(color, 0.12);
        ctx.fillRect(rx, 0, rw, plotBottom);
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(rx, 0);
        ctx.lineTo(rx, plotBottom);
        ctx.moveTo(rx + rw, 0);
        ctx.lineTo(rx + rw, plotBottom);
        ctx.stroke();
        drawTag(rx + rw / 2 - 36, 36, `${barsCount} bars · ${durTxt}`, '#F5D76E');
      }
    } else if ((d.type === 'brush' || d.type === 'highlighter') && d.points.length > 1) {
      ctx.save();
      if (d.type === 'highlighter') {
        ctx.lineWidth = 12;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.globalAlpha = 0.35;
      }
      ctx.beginPath();
      let started = false;
      for (const p of d.points) {
        const px = coordForTime(p.time);
        const py = series.priceToCoordinate(p.price);
        if (px !== null && py !== null) {
          if (!started) {
            ctx.moveTo(px, py);
            started = true;
          } else {
            ctx.lineTo(px, py);
          }
        }
      }
      ctx.stroke();
      ctx.restore();
    } else if (d.type === 'callout' && d.points.length >= 2) {
      const ax = coordForTime(d.points[0].time);
      const ay = series.priceToCoordinate(d.points[0].price);
      const bx = coordForTime(d.points[1].time);
      const by = series.priceToCoordinate(d.points[1].price);
      if (ax !== null && ay !== null && bx !== null && by !== null) {
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(ax, ay, 3.5, 0, Math.PI * 2);
        ctx.fill();
        if (d.showText !== false) {
          const lines = getAnnotationLines(d, decimals);
          const safeFs = Math.max(9, fontSize);
          const weightStr = d.fontWeight === 'bold' ? '700' : '600';
          ctx.font = `${weightStr} ${safeFs}px "DM Sans", sans-serif`;
          const lh = Math.round(safeFs * 1.35);
          const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width), 26);
          const tw = maxW + 16;
          const boxH = Math.max(22, lines.length * lh + 10);
          const rectX = bx - 6;
          const rectY = by - boxH + 6;
          if (fillEnabled) {
            ctx.fillStyle = hexToRgba(d.textBgColor || '#0D0D0D', d.textBgOpacity ?? 0.94);
            ctx.fillRect(rectX, rectY, tw, boxH);
          }
          if (borderEnabled) {
            ctx.strokeStyle = hexToRgba(borderColor, borderOpacity);
            ctx.lineWidth = isSelected ? 1.8 : 1.2;
            ctx.strokeRect(rectX, rectY, tw, boxH);
          }
          if (showLabel) {
            ctx.fillStyle = d.textColor || '#F5F5F5';
            const align = d.textAlign || 'left';
            ctx.textAlign = align;
            lines.forEach((line, idx) => {
              const txPos = align === 'center' ? rectX + tw / 2 : align === 'right' ? rectX + tw - 8 : rectX + 8;
              ctx.fillText(line, txPos, rectY + 4 + (idx + 1) * lh - 3);
            });
            ctx.textAlign = 'left';
          }
        }
      }
    } else if (
      (d.type === 'icon_arrow' ||
        d.type === 'icon_shape' ||
        d.type === 'icon_emoji' ||
        d.type === 'icon_sticker') &&
      d.points[0]
    ) {
      const x = coordForTime(d.points[0].time);
      const y = series.priceToCoordinate(d.points[0].price);
      if (x !== null && y !== null) {
        const glyph = d.iconSymbol || d.label || '★';
        ctx.save();
        if (d.type === 'icon_sticker') {
          ctx.font = `700 ${Math.max(9, fontSize + 1)}px "JetBrains Mono", monospace`;
          const tw = ctx.measureText(glyph).width + 14;
          if (fillEnabled) {
            ctx.fillStyle = hexToRgba(d.textBgColor || '#0D0D0D', d.textBgOpacity ?? 0.94);
            ctx.fillRect(x - tw / 2, y - 12, tw, 22);
          }
          if (borderEnabled) {
            ctx.strokeStyle = hexToRgba(borderColor, borderOpacity);
            ctx.lineWidth = 1.4;
            ctx.strokeRect(x - tw / 2, y - 12, tw, 22);
          }
          ctx.fillStyle = textColor;
          ctx.textAlign = 'center';
          ctx.fillText(glyph, x, y + 3);
        } else {
          const iconPx = Math.max(14, fontSize + 8);
          ctx.font = d.type === 'icon_emoji' ? `${iconPx}px sans-serif` : `bold ${iconPx}px "JetBrains Mono", sans-serif`;
          ctx.fillStyle = textColor;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(glyph, x, y);
        }
        ctx.restore();
      }
    } else if (
      (d.type === 'text' ||
        d.type === 'anchored_text' ||
        d.type === 'note' ||
        d.type === 'price_note' ||
        d.type === 'signpost' ||
        d.type === 'price_label' ||
        d.type === 'arrow_marker') &&
      d.points[0]
    ) {
      const x = coordForTime(d.points[0].time);
      const y = series.priceToCoordinate(d.points[0].price);
      if (x !== null && y !== null) {
        const lines = getAnnotationLines(d, decimals);
        const safeFs = Math.max(8, fontSize);
        const lh = Math.round(safeFs * 1.35);
        const weightStr = d.fontWeight === 'bold' ? '700' : d.type === 'note' ? '500' : '600';
        const fontFamily = d.type === 'note' || d.type === 'text' ? '"DM Sans", sans-serif' : '"JetBrains Mono", monospace';
        ctx.font = `${weightStr} ${safeFs}px ${fontFamily}`;
        const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width), 24);
        const tw = maxW + 16;
        const boxH = Math.max(20, lines.length * lh + 10);
        const bgAlpha = d.textBgOpacity ?? (d.type === 'note' ? 0.94 : 0.88);
        const bgHex = d.textBgColor || '#0D0D0D';
        const align = d.textAlign || 'left';

        if (d.type === 'signpost') {
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x, y - 28);
          ctx.stroke();
          if (d.showText !== false) {
            const rectX = x;
            const rectY = y - 24 - boxH;
            if (fillEnabled) {
              ctx.fillStyle = hexToRgba(bgHex, bgAlpha);
              ctx.fillRect(rectX, rectY, tw, boxH);
            }
            if (borderEnabled) {
              ctx.strokeStyle = hexToRgba(borderColor, borderOpacity);
              ctx.lineWidth = isSelected ? 1.6 : 1;
              ctx.strokeRect(rectX, rectY, tw, boxH);
            }
            if (showLabel) {
              ctx.fillStyle = d.textColor || textColor;
              ctx.textAlign = align;
              lines.forEach((line, idx) => {
                const txPos = align === 'center' ? rectX + tw / 2 : align === 'right' ? rectX + tw - 8 : rectX + 8;
                ctx.fillText(line, txPos, rectY + 4 + (idx + 1) * lh - 3);
              });
              ctx.textAlign = 'left';
            }
          }
        } else {
          if (d.type === 'anchored_text' || d.type === 'price_note') {
            ctx.beginPath();
            ctx.arc(x, y, 3.5, 0, Math.PI * 2);
            ctx.fill();
          }
          if (d.showText !== false) {
            const rectX = x + 4;
            const rectY = y - boxH + 4;
            if (fillEnabled) {
              ctx.fillStyle = hexToRgba(bgHex, bgAlpha);
              ctx.fillRect(rectX, rectY, tw, boxH);
            }
            if (borderEnabled) {
              ctx.strokeStyle = hexToRgba(borderColor, borderOpacity);
              ctx.lineWidth = isSelected ? 1.6 : 1;
              ctx.strokeRect(rectX, rectY, tw, boxH);
            }
            if (showLabel) {
              ctx.fillStyle = d.textColor || (d.type === 'price_label' || d.type === 'price_note' ? '#F5F5F5' : color);
              ctx.textAlign = align;
              lines.forEach((line, idx) => {
                const txPos = align === 'center' ? rectX + tw / 2 : align === 'right' ? rectX + tw - 8 : rectX + 8;
                ctx.fillText(line, txPos, rectY + 4 + (idx + 1) * lh - 3);
              });
              ctx.textAlign = 'left';
            }
          }
        }
      }
    }

    // Selection / Hover / Corner Handles
    if (!d.locked && d.type !== 'brush' && d.type !== 'highlighter' && (isSelected || isHovered || d.id === '__draft__')) {
      ctx.setLineDash([]);
      if (
        (d.type === 'long_pos' || d.type === 'short_pos' || d.type === 'rr_tool' || d.type === 'entry_sl_tp') &&
        d.points.length >= 2
      ) {
        const startTime = d.startTime ?? d.points[0].time;
        const stepSec = getNominalCandleStepSec(candles, d.timeframe || '15m');
        const endTime =
          d.endTime ?? (d.points[2] && d.points[2].time !== startTime ? d.points[2].time : startTime + stepSec * 14);
        const rawX1 = coordForTime(startTime);
        const rawX2 = coordForTime(endTime);
        if (rawX1 !== null && rawX2 !== null) {
          const leftX = Math.min(rawX1, rawX2);
          const rightX = Math.max(leftX + 2, Math.max(rawX1, rawX2));
          if (rightX >= -4 && leftX <= chartRight + 4) {
            const yEntry = series.priceToCoordinate(d.points[0].price);
            const ySL = series.priceToCoordinate(d.points[1].price);
            const yTP = series.priceToCoordinate(d.tp3 ?? d.points[2]?.price ?? d.points[0].price);
            const handles: Array<[number, number, string]> = [];
            if (yEntry !== null) {
              handles.push([leftX, yEntry, '#F5D76E']);
              handles.push([rightX, yEntry, '#D4AF37']);
            }
            if (ySL !== null) handles.push([leftX, ySL, '#FF4D5A']);
            if (yTP !== null) {
              handles.push([leftX, yTP, '#00D68F']);
              handles.push([rightX, yTP, '#00D68F']);
            }
            for (const [hx, hy, hc] of handles) {
              ctx.beginPath();
              ctx.arc(hx, hy, isSelected ? 4.8 : 3.6, 0, Math.PI * 2);
              ctx.fillStyle = '#050505';
              ctx.fill();
              ctx.lineWidth = 1.8;
              ctx.strokeStyle = hc;
              ctx.stroke();
            }
          }
        }
      } else if (d.type === 'tp_tool' && d.points.length >= 2) {
        const startTime = d.startTime ?? d.points[0].time;
        const stepSec = getNominalCandleStepSec(candles, d.timeframe || '15m');
        const endTime =
          d.endTime ?? (d.points[1] && d.points[1].time !== startTime ? d.points[1].time : startTime + stepSec * 12);
        const rawX1 = coordForTime(startTime);
        const rawX2 = coordForTime(endTime);
        if (rawX1 !== null && rawX2 !== null) {
          const leftX = Math.min(rawX1, rawX2);
          const rightX = Math.max(leftX + 2, Math.max(rawX1, rawX2));
          if (rightX >= -4 && leftX <= chartRight + 4) {
            const yEntry = series.priceToCoordinate(d.points[0].price);
            const yTP = series.priceToCoordinate(d.tp3 ?? d.points[1].price);
            const handles: Array<[number, number, string]> = [];
            if (yEntry !== null) handles.push([leftX, yEntry, '#F5D76E']);
            if (yTP !== null) {
              handles.push([leftX, yTP, '#00D68F']);
              handles.push([rightX, yTP, '#00D68F']);
            }
            for (const [hx, hy, hc] of handles) {
              ctx.beginPath();
              ctx.arc(hx, hy, isSelected ? 4.8 : 3.6, 0, Math.PI * 2);
              ctx.fillStyle = '#050505';
              ctx.fill();
              ctx.lineWidth = 1.8;
              ctx.strokeStyle = hc;
              ctx.stroke();
            }
          }
        }
      } else if (isZoneBoxToolType(d.type) && d.points.length === 2) {
        const x1 = coordForTime(d.points[0].time);
        const y1 = series.priceToCoordinate(d.points[0].price);
        const x2 = coordForTime(d.points[1].time);
        const y2 = series.priceToCoordinate(d.points[1].price);
        if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
          const minX = Math.min(x1, x2);
          const maxX = d.extendRight ? chartRight : Math.max(x1, x2);
          const minY = Math.min(y1, y2);
          const maxY = Math.max(y1, y2);
          for (const [cx, cy] of [
            [minX, minY],
            [maxX, minY],
            [minX, maxY],
            [maxX, maxY],
          ]) {
            ctx.beginPath();
            ctx.arc(cx, cy, isSelected ? 4.5 : 3.5, 0, Math.PI * 2);
            ctx.fillStyle = '#050505';
            ctx.fill();
            ctx.lineWidth = 1.8;
            ctx.strokeStyle = isSelected ? '#F5D76E' : color;
            ctx.stroke();
          }
        }
      } else {
        for (const p of d.points) {
          const hx = coordForTime(p.time);
          const hy = series.priceToCoordinate(p.price);
          if (hx !== null && hy !== null) {
            ctx.beginPath();
            ctx.arc(hx, hy, isSelected ? 4.5 : 3.5, 0, Math.PI * 2);
            ctx.fillStyle = '#050505';
            ctx.fill();
            ctx.lineWidth = 1.8;
            ctx.strokeStyle = isSelected ? '#F5D76E' : color;
            ctx.stroke();
          }
        }
      }
    }

    ctx.restore();
  }

  ctx.restore();
}
