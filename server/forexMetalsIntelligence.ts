import type {
  AssetIntelligenceExtra,
  Candle,
  CotPositioningData,
  CurrencyStrengthItem,
  EstimatedLiquidationZone,
  ForexRateDifferential,
  ForexSessionInfo,
  FuturesContractTelemetry,
  LiquidationHeatmapBand,
  LiquidationHeatmapClusterSummary,
  MarketAssetProfile,
  MarketDataAiContext,
  MarketDataBundle,
  MarketDataEstimatedLiquidationZones,
  MarketDataFunding,
  MarketDataLiquidationHeatmap,
  MarketDataLiquidations,
  MarketDataLiquidity,
  MarketDataLongShort,
  MarketDataMetricFact,
  MarketDataOpenInterest,
  MarketDataStatus,
  MarketDataVolumeCvd,
  MarketQuote,
  Timeframe,
} from '../src/types/trading.ts';
import {
  getAllMarketQuotes,
  getEconomicCalendar,
  getFastTargetedQuotes,
  getMarketCandles,
  getMarketQuote,
  INSTRUMENTS,
  resolveMarketSymbol,
} from './marketData.ts';

const METALS_SYMBOLS = new Set(['XAUUSD', 'XAGUSD']);
const INDEX_SYMBOLS = new Set(['DXY', 'US100', 'US30', 'NAS100']);

const CFTC_CONTRACT_MAP: Record<string, { code: string; name: string }> = {
  XAUUSD: { code: '088691', name: 'COMEX Gold Futures (CFTC Legacy)' },
  XAGUSD: { code: '084691', name: 'COMEX Silver Futures (CFTC Legacy)' },
  EUR: { code: '099741', name: 'CME Euro FX Futures (CFTC Legacy)' },
  GBP: { code: '096742', name: 'CME British Pound Futures (CFTC Legacy)' },
  JPY: { code: '097741', name: 'CME Japanese Yen Futures (CFTC Legacy)' },
  CHF: { code: '092741', name: 'CME Swiss Franc Futures (CFTC Legacy)' },
  AUD: { code: '232741', name: 'CME Australian Dollar Futures (CFTC Legacy)' },
  CAD: { code: '090741', name: 'CME Canadian Dollar Futures (CFTC Legacy)' },
  NZD: { code: '112741', name: 'CME New Zealand Dollar Futures (CFTC Legacy)' },
  DXY: { code: '098662', name: 'ICE US Dollar Index Futures (CFTC Legacy)' },
  US100: { code: '209742', name: 'CME E-mini Nasdaq-100 Futures (CFTC Legacy)' },
  NAS100: { code: '209742', name: 'CME E-mini Nasdaq-100 Futures (CFTC Legacy)' },
  US30: { code: '124603', name: 'CBOT E-mini Dow ($5) Futures (CFTC Legacy)' },
};

const CME_FUTURES_TICKER_MAP: Record<string, { ticker: string; label: string; exchange: string }> = {
  XAUUSD: { ticker: 'GC=F', label: 'COMEX Gold Futures (GC=F)', exchange: 'COMEX / CME' },
  XAGUSD: { ticker: 'SI=F', label: 'COMEX Silver Futures (SI=F)', exchange: 'COMEX / CME' },
  EUR: { ticker: '6E=F', label: 'CME Euro FX Futures (6E=F)', exchange: 'CME Globex' },
  GBP: { ticker: '6B=F', label: 'CME British Pound Futures (6B=F)', exchange: 'CME Globex' },
  JPY: { ticker: '6J=F', label: 'CME Japanese Yen Futures (6J=F)', exchange: 'CME Globex' },
  AUD: { ticker: '6A=F', label: 'CME Australian Dollar Futures (6A=F)', exchange: 'CME Globex' },
  CAD: { ticker: '6C=F', label: 'CME Canadian Dollar Futures (6C=F)', exchange: 'CME Globex' },
  CHF: { ticker: '6S=F', label: 'CME Swiss Franc Futures (6S=F)', exchange: 'CME Globex' },
  NZD: { ticker: '6N=F', label: 'CME New Zealand Dollar Futures (6N=F)', exchange: 'CME Globex' },
  DXY: { ticker: 'DX-Y.NYB', label: 'ICE US Dollar Index (DX-Y)', exchange: 'ICE Futures' },
  US100: { ticker: 'NQ=F', label: 'CME E-mini Nasdaq-100 Futures (NQ=F)', exchange: 'CME Globex' },
  NAS100: { ticker: 'NQ=F', label: 'CME E-mini Nasdaq-100 Futures (NQ=F)', exchange: 'CME Globex' },
  US30: { ticker: 'YM=F', label: 'CBOT E-mini Dow Futures (YM=F)', exchange: 'CBOT / CME' },
};

// Reference G10 central bank benchmark rates (% p.a.) for interest-rate carry differential context.
// Broker swap charges also include broker markup & Wednesday 3x rollover, noted transparently in UI.
export const CENTRAL_BANK_RATES: Record<string, { bank: string; ratePct: number }> = {
  USD: { bank: 'Fed', ratePct: 4.5 },
  EUR: { bank: 'ECB', ratePct: 2.9 },
  GBP: { bank: 'BoE', ratePct: 4.5 },
  JPY: { bank: 'BoJ', ratePct: 0.5 },
  CHF: { bank: 'SNB', ratePct: 0.5 },
  AUD: { bank: 'RBA', ratePct: 4.1 },
  NZD: { bank: 'RBNZ', ratePct: 3.75 },
  CAD: { bank: 'BoC', ratePct: 3.0 },
};

const cotCache = new Map<string, { data: CotPositioningData; expiresAt: number }>();
const futuresCache = new Map<string, { data: FuturesContractTelemetry; expiresAt: number }>();
let currencyStrengthCache: { data: CurrencyStrengthItem[]; expiresAt: number } | null = null;
const nonCryptoBundleCache = new Map<string, { bundle: MarketDataBundle; expiresAt: number }>();

export function detectMarketAssetProfile(rawSymbol: string): MarketAssetProfile {
  const sym = resolveMarketSymbol(rawSymbol);
  if (METALS_SYMBOLS.has(sym)) return 'METALS';
  if (INDEX_SYMBOLS.has(sym)) return 'INDICES';
  const inst = INSTRUMENTS.find((i) => i.symbol === sym);
  if (inst?.category === 'CRYPTO') return 'CRYPTO';
  if (inst?.category === 'GOLD') return 'METALS';
  if (inst?.category === 'INDEX') return 'INDICES';
  return 'FOREX';
}

function resolvePrimaryCotKey(symbol: string): string {
  if (CFTC_CONTRACT_MAP[symbol]) return symbol;
  if (symbol.length === 6) {
    const base = symbol.slice(0, 3);
    const quote = symbol.slice(3, 6);
    if (base !== 'USD' && CFTC_CONTRACT_MAP[base]) return base;
    if (quote !== 'USD' && CFTC_CONTRACT_MAP[quote]) return quote;
  }
  return symbol;
}

export async function fetchCftcCotPositioning(symbol: string): Promise<CotPositioningData> {
  const key = resolvePrimaryCotKey(symbol);
  const spec = CFTC_CONTRACT_MAP[key];
  if (!spec) {
    return {
      available: false,
      status: 'UNAVAILABLE',
      source: 'CFTC Public Reporting',
      reportDate: null,
      delayDisclosure: 'Weekly CFTC COT (Tuesday cutoff, released Fridays)',
      marketName: `${symbol} (No CFTC contract mapped)`,
      nonCommercialLong: null,
      nonCommercialShort: null,
      nonCommercialNet: null,
      commercialLong: null,
      commercialShort: null,
      commercialNet: null,
      openInterestContracts: null,
      netLongPct: null,
      netShortPct: null,
      reason: `No CFTC Futures COT code mapped for ${symbol}`,
    };
  }

  const cached = cotCache.get(spec.code);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  try {
    const url = `https://publicreporting.cftc.gov/resource/6dca-aqww.json?cftc_contract_market_code=${encodeURIComponent(spec.code)}&$order=report_date_as_yyyy_mm_dd%20DESC&$limit=2`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'AH-TRADING/1.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`CFTC API HTTP ${res.status}`);
    const rows = (await res.json()) as Array<Record<string, string | undefined>>;
    const row = Array.isArray(rows) ? rows[0] : undefined;
    if (!row) throw new Error('Empty CFTC COT response');

    const ncLong = Number(row.noncomm_positions_long_all);
    const ncShort = Number(row.noncomm_positions_short_all);
    const cLong = Number(row.comm_positions_long_all);
    const cShort = Number(row.comm_positions_short_all);
    const oi = Number(row.open_interest_all);
    if (!Number.isFinite(ncLong) || !Number.isFinite(ncShort)) {
      throw new Error('Malformed CFTC positioning fields');
    }

    const totalNc = ncLong + ncShort;
    const netLongPct = totalNc > 0 ? Number(((ncLong / totalNc) * 100).toFixed(1)) : null;
    const netShortPct = netLongPct !== null ? Number((100 - netLongPct).toFixed(1)) : null;

    const data: CotPositioningData = {
      available: true,
      status: 'STALE', // Weekly Friday release for Tuesday close
      source: 'CFTC Legacy Futures Only (publicreporting.cftc.gov)',
      reportDate: row.report_date_as_yyyy_mm_dd ? row.report_date_as_yyyy_mm_dd.slice(0, 10) : null,
      delayDisclosure:
        'Weekly institutional futures positioning (Tuesday cutoff, published Fridays). Lagging macro indicator — not real-time broker order flow.',
      marketName: row.market_and_exchange_names || spec.name,
      contractCode: spec.code,
      nonCommercialLong: ncLong,
      nonCommercialShort: ncShort,
      nonCommercialNet: ncLong - ncShort,
      commercialLong: Number.isFinite(cLong) ? cLong : null,
      commercialShort: Number.isFinite(cShort) ? cShort : null,
      commercialNet: Number.isFinite(cLong) && Number.isFinite(cShort) ? cLong - cShort : null,
      openInterestContracts: Number.isFinite(oi) ? oi : null,
      netLongPct,
      netShortPct,
    };
    cotCache.set(spec.code, { data, expiresAt: Date.now() + 6 * 3600_000 });
    return data;
  } catch (err) {
    const unavailable: CotPositioningData = {
      available: false,
      status: 'UNAVAILABLE',
      source: 'CFTC Public Reporting',
      reportDate: null,
      delayDisclosure: 'Weekly CFTC COT (Tuesday cutoff, released Fridays)',
      marketName: spec.name,
      contractCode: spec.code,
      nonCommercialLong: null,
      nonCommercialShort: null,
      nonCommercialNet: null,
      commercialLong: null,
      commercialShort: null,
      commercialNet: null,
      openInterestContracts: null,
      netLongPct: null,
      netShortPct: null,
      reason: err instanceof Error ? err.message : 'CFTC COT feed unreachable',
    };
    cotCache.set(spec.code, { data: unavailable, expiresAt: Date.now() + 10 * 60_000 });
    return unavailable;
  }
}

export async function fetchFuturesContractTelemetry(symbol: string): Promise<FuturesContractTelemetry> {
  const key = resolvePrimaryCotKey(symbol);
  const spec = CME_FUTURES_TICKER_MAP[symbol] || CME_FUTURES_TICKER_MAP[key];
  const nowIso = new Date().toISOString();
  if (!spec) {
    return {
      available: false,
      status: 'UNAVAILABLE',
      contractSymbol: symbol,
      exchangeName: 'CME / COMEX',
      price: null,
      volume: null,
      openInterest: null,
      timestamp: nowIso,
      label: `${symbol} Futures`,
      note: `No exchange-listed futures contract mapped for ${symbol}.`,
    };
  }

  const cached = futuresCache.get(spec.ticker);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(spec.ticker)}?interval=1d&range=5d&includePrePost=true`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) throw new Error(`Futures feed HTTP ${res.status}`);
    const json = (await res.json()) as {
      chart?: {
        result?: Array<{
          meta?: {
            regularMarketPrice?: number;
            regularMarketVolume?: number;
            regularMarketTime?: number;
          };
          indicators?: {
            quote?: Array<{ volume?: Array<number | null>; close?: Array<number | null> }>;
          };
        }>;
      };
    };
    const result = json.chart?.result?.[0];
    const meta = result?.meta;
    const vols = (result?.indicators?.quote?.[0]?.volume || []).filter(
      (v): v is number => v !== null && Number.isFinite(v) && v > 0
    );
    const volume = meta?.regularMarketVolume ?? vols[vols.length - 1] ?? null;
    const price = meta?.regularMarketPrice ?? null;
    const ts = meta?.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : nowIso;

    const data: FuturesContractTelemetry = {
      available: price !== null || volume !== null,
      status: price !== null || volume !== null ? 'LIVE' : 'UNAVAILABLE',
      contractSymbol: spec.ticker,
      exchangeName: spec.exchange,
      price: price !== null ? Number(price) : null,
      volume: volume !== null ? Number(volume) : null,
      openInterest: null, // Yahoo chart doesn't expose OI; COT fills Futures Open Interest contracts separately
      timestamp: ts,
      label: spec.label,
      note: `${spec.exchange} exchange-traded futures contract (distinct from OTC spot market).`,
    };
    futuresCache.set(spec.ticker, { data, expiresAt: Date.now() + 60_000 });
    return data;
  } catch (err) {
    return {
      available: false,
      status: 'UNAVAILABLE',
      contractSymbol: spec.ticker,
      exchangeName: spec.exchange,
      price: null,
      volume: null,
      openInterest: null,
      timestamp: nowIso,
      label: spec.label,
      note: err instanceof Error ? err.message : 'Exchange futures feed temporarily unavailable',
    };
  }
}

export function computeForexSessions(now = new Date()): ForexSessionInfo[] {
  const utcHour = now.getUTCHours() + now.getUTCMinutes() / 60;
  const day = now.getUTCDay(); // 0=Sun, 6=Sat
  const weekendClosed = day === 6 || (day === 0 && utcHour < 22) || (day === 5 && utcHour >= 22);

  const inRange = (start: number, end: number) =>
    !weekendClosed && (start < end ? utcHour >= start && utcHour < end : utcHour >= start || utcHour < end);

  const asianOpen = inRange(23, 8);
  const londonOpen = inRange(7, 16);
  const nyOpen = inRange(12, 21);
  const overlapOpen = inRange(12, 16);
  const rolloverOpen = !weekendClosed && utcHour >= 21 && utcHour < 22.25;

  return [
    {
      id: 'ASIAN',
      name: 'Sydney / Tokyo (Asian)',
      status: asianOpen ? 'OPEN' : 'CLOSED',
      volatilityNote: 'Range-building / JPY, AUD, NZD liquidity',
      utcWindow: '23:00 – 08:00 UTC',
      pktWindow: '04:00 – 13:00 PKT',
    },
    {
      id: 'LONDON',
      name: 'London Session',
      status: londonOpen ? 'OPEN' : 'CLOSED',
      volatilityNote: 'High institutional volume · EUR, GBP & Gold expansion',
      utcWindow: '07:00 – 16:00 UTC',
      pktWindow: '12:00 – 21:00 PKT',
      overlapWith: overlapOpen ? 'NY Overlap Active' : undefined,
    },
    {
      id: 'NEW_YORK',
      name: 'New York Session',
      status: nyOpen ? 'OPEN' : 'CLOSED',
      volatilityNote: 'Peak USD macro & COMEX Gold liquidity',
      utcWindow: '12:00 – 21:00 UTC',
      pktWindow: '17:00 – 02:00 PKT',
      overlapWith: overlapOpen ? 'London Overlap Active' : undefined,
    },
    {
      id: 'LONDON_NY_OVERLAP',
      name: 'London / NY Overlap',
      status: overlapOpen ? 'OPEN' : 'CLOSED',
      volatilityNote: 'Tightest spreads & highest daily FX/XAUUSD volume',
      utcWindow: '12:00 – 16:00 UTC',
      pktWindow: '17:00 – 21:00 PKT',
    },
    {
      id: 'ROLLOVER',
      name: 'Daily Rollover Window',
      status: rolloverOpen ? 'OPEN' : 'CLOSED',
      volatilityNote: 'Spreads widen briefly near 5 PM NY swap/rollover',
      utcWindow: '21:00 – 22:15 UTC',
      pktWindow: '02:00 – 03:15 PKT',
    },
  ];
}

export async function computeCurrencyStrengthMatrix(): Promise<CurrencyStrengthItem[]> {
  if (currencyStrengthCache && currencyStrengthCache.expiresAt > Date.now()) {
    return currencyStrengthCache.data;
  }

  const G10 = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'AUD', 'NZD', 'CAD'];
  const corePairs = [
    'EURUSD', 'GBPUSD', 'USDJPY', 'USDCHF', 'USDCAD', 'AUDUSD', 'NZDUSD',
    'EURGBP', 'EURJPY', 'GBPJPY', 'AUDJPY', 'NZDJPY', 'CADJPY', 'EURCHF',
  ];
  const quotes = await getFastTargetedQuotes(corePairs, 2400).catch(() => []);
  const fxQuotes = quotes.filter((q) => q.price > 0 && q.symbol.length === 6 && !METALS_SYMBOLS.has(q.symbol));

  const sums = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const c of G10) {
    sums.set(c, 0);
    counts.set(c, 0);
  }

  for (const q of fxQuotes) {
    const base = q.symbol.slice(0, 3);
    const quote = q.symbol.slice(3, 6);
    if (!sums.has(base) || !sums.has(quote)) continue;
    const chg = Number.isFinite(q.change24hPct) ? q.change24hPct : 0;
    sums.set(base, (sums.get(base) || 0) + chg);
    counts.set(base, (counts.get(base) || 0) + 1);
    sums.set(quote, (sums.get(quote) || 0) - chg);
    counts.set(quote, (counts.get(quote) || 0) + 1);
  }

  const rawList = G10.map((currency) => {
    const cnt = counts.get(currency) || 0;
    const avgPct = cnt > 0 ? (sums.get(currency) || 0) / cnt : 0;
    return { currency, avgPct, pairsUsed: cnt };
  });

  const maxAbs = Math.max(0.25, ...rawList.map((r) => Math.abs(r.avgPct)));
  const items: CurrencyStrengthItem[] = rawList
    .map((r) => {
      const normalized = 50 + (r.avgPct / maxAbs) * 42;
      const score = Number(Math.max(5, Math.min(95, normalized)).toFixed(1));
      const bias: CurrencyStrengthItem['bias'] = score >= 58 ? 'STRONG' : score <= 42 ? 'WEAK' : 'NEUTRAL';
      return {
        currency: r.currency,
        score,
        change24hPct: Number(r.avgPct.toFixed(3)),
        intradayPct: Number(r.avgPct.toFixed(3)),
        rank: 1,
        bias,
        pairsUsed: r.pairsUsed,
      };
    })
    .sort((a, b) => b.score - a.score)
    .map((item, idx) => ({ ...item, rank: idx + 1 }));

  currencyStrengthCache = { data: items, expiresAt: Date.now() + 20_000 };
  return items;
}

export function buildRateDifferential(symbol: string): ForexRateDifferential | undefined {
  if (symbol.length !== 6 || METALS_SYMBOLS.has(symbol)) return undefined;
  const base = symbol.slice(0, 3);
  const quote = symbol.slice(3, 6);
  const b = CENTRAL_BANK_RATES[base];
  const q = CENTRAL_BANK_RATES[quote];
  if (!b || !q) return undefined;
  const diff = Number((b.ratePct - q.ratePct).toFixed(2));
  const carryBias: ForexRateDifferential['carryBias'] =
    diff >= 0.5 ? 'LONG_CARRY' : diff <= -0.5 ? 'SHORT_CARRY' : 'NEUTRAL';
  return {
    baseCurrency: base,
    quoteCurrency: quote,
    baseRatePct: b.ratePct,
    quoteRatePct: q.ratePct,
    differentialPct: diff,
    carryBias,
    note: `${b.bank} ${b.ratePct.toFixed(2)}% vs ${q.bank} ${q.ratePct.toFixed(2)}% (${diff >= 0 ? '+' : ''}${diff.toFixed(2)}% policy rate differential). Broker swap charges vary by broker & 3x Wednesday rollover.`,
  };
}

function buildEstimatedStopZonesFromCandles(
  symbol: string,
  livePrice: number | null,
  candles: Candle[],
  decimals: number,
  nowIso: string
): {
  estimatedZones: MarketDataEstimatedLiquidationZones;
  heatmap: MarketDataLiquidationHeatmap;
} {
  const recent = candles.slice(-96);
  const price = livePrice && livePrice > 0 ? livePrice : recent[recent.length - 1]?.close ?? null;
  if (!price || recent.length < 15) {
    return {
      estimatedZones: {
        meta: { status: 'UNAVAILABLE', source: 'Price Action Model', timestamp: nowIso, reason: `Insufficient candles for ${symbol}` },
        label: 'ESTIMATED LIQUIDATION ZONES',
        assumptions: 'Requires recent intraday OHLC bars to project stop-cluster / liquidity sweeps.',
        zones: [],
      },
      heatmap: {
        meta: { status: 'UNAVAILABLE', source: 'AH Stop/Liquidity Model', timestamp: nowIso, reason: `Insufficient candles for ${symbol}` },
        label: 'ESTIMATED LIQUIDATION HEATMAP',
        scopeLabel: `${symbol} Estimated Stop Clusters`,
        assumptions: 'Estimated from swing highs/lows and ATR(14); NOT real broker stop books.',
        currentPrice: price,
        high24h: null,
        low24h: null,
        minPrice: null,
        maxPrice: null,
        bandStepPrice: null,
        bands: [],
        realMarkers: [],
        summary: {
          nearestShortCluster: null,
          strongestShortCluster: null,
          nearestLongCluster: null,
          strongestLongCluster: null,
          asymmetry: 'UNAVAILABLE',
          realActivitySummary: 'No centralized liquidation order feed exists for OTC Spot FX/Metals.',
        },
      },
    };
  }

  let atrSum = 0;
  const nAtr = Math.min(14, recent.length - 1);
  for (let i = recent.length - nAtr; i < recent.length; i++) {
    const c = recent[i];
    const prev = recent[i - 1];
    const tr = Math.max(c.high - c.low, Math.abs(c.high - prev.close), Math.abs(c.low - prev.close));
    atrSum += tr;
  }
  const atr = Math.max(price * 0.0005, atrSum / Math.max(1, nAtr));
  const high24h = Math.max(...recent.map((c) => c.high));
  const low24h = Math.min(...recent.map((c) => c.low));

  const zones: EstimatedLiquidationZone[] = [
    {
      price: Number(Math.max(price * 1.0005, high24h + atr * 0.15).toFixed(decimals)),
      side: 'SHORT_LIQ_ABOVE',
      leverageTier: '50x',
      intensityScore: 84,
      estimatedClusterUsd: null,
      distancePct: Number((((Math.max(price * 1.0005, high24h + atr * 0.15) - price) / price) * 100).toFixed(3)),
      rationale: 'Estimated Buy-Side Liquidity / Short Stop Cluster just above 24h range high',
    },
    {
      price: Number((price + atr * 1.2).toFixed(decimals)),
      side: 'SHORT_LIQ_ABOVE',
      leverageTier: '25x',
      intensityScore: 68,
      estimatedClusterUsd: null,
      distancePct: Number((((atr * 1.2) / price) * 100).toFixed(3)),
      rationale: 'Estimated 1.2x ATR intraday stop-sweep pocket above current price',
    },
    {
      price: Number((price + atr * 2.2).toFixed(decimals)),
      side: 'SHORT_LIQ_ABOVE',
      leverageTier: '10x',
      intensityScore: 54,
      estimatedClusterUsd: null,
      distancePct: Number((((atr * 2.2) / price) * 100).toFixed(3)),
      rationale: 'Estimated 2.2x ATR swing stop pool above current price',
    },
    {
      price: Number(Math.min(price * 0.9995, low24h - atr * 0.15).toFixed(decimals)),
      side: 'LONG_LIQ_BELOW',
      leverageTier: '50x',
      intensityScore: 82,
      estimatedClusterUsd: null,
      distancePct: Number((((Math.min(price * 0.9995, low24h - atr * 0.15) - price) / price) * 100).toFixed(3)),
      rationale: 'Estimated Sell-Side Liquidity / Long Stop Cluster just below 24h range low',
    },
    {
      price: Number((price - atr * 1.2).toFixed(decimals)),
      side: 'LONG_LIQ_BELOW',
      leverageTier: '25x',
      intensityScore: 66,
      estimatedClusterUsd: null,
      distancePct: Number((((-atr * 1.2) / price) * 100).toFixed(3)),
      rationale: 'Estimated 1.2x ATR intraday long stop pocket below current price',
    },
    {
      price: Number((price - atr * 2.2).toFixed(decimals)),
      side: 'LONG_LIQ_BELOW',
      leverageTier: '10x',
      intensityScore: 52,
      estimatedClusterUsd: null,
      distancePct: Number((((-atr * 2.2) / price) * 100).toFixed(3)),
      rationale: 'Estimated 2.2x ATR swing long stop pool below current price',
    },
  ];

  const bands: LiquidationHeatmapBand[] = zones
    .map((z) => ({
      priceCenter: z.price,
      priceLow: Number((z.price - atr * 0.25).toFixed(decimals)),
      priceHigh: Number((z.price + atr * 0.25).toFixed(decimals)),
      side: z.side,
      dominantLeverage: z.leverageTier,
      leverageLabel: z.side === 'SHORT_LIQ_ABOVE' ? 'BSL Stop Pool' : 'SSL Stop Pool',
      intensityScore: z.intensityScore,
      estimatedUsd: null,
      distancePct: z.distancePct,
      near24hExtreme: Math.abs(z.price - high24h) < atr * 0.6 || Math.abs(z.price - low24h) < atr * 0.6,
      dataType: 'ESTIMATED' as const,
      rationale: z.rationale,
    }))
    .sort((a, b) => a.priceCenter - b.priceCenter);

  const shortBands = bands.filter((b) => b.side === 'SHORT_LIQ_ABOVE').sort((a, b) => a.priceCenter - b.priceCenter);
  const longBands = bands.filter((b) => b.side === 'LONG_LIQ_BELOW').sort((a, b) => b.priceCenter - a.priceCenter);

  const toSummary = (b?: LiquidationHeatmapBand): LiquidationHeatmapClusterSummary | null =>
    b
      ? {
          price: b.priceCenter,
          leverageTier: b.leverageLabel,
          intensityScore: b.intensityScore,
          estimatedUsd: null,
          distancePct: b.distancePct,
        }
      : null;

  const distHigh = Math.abs(high24h - price);
  const distLow = Math.abs(price - low24h);
  const asymmetry: MarketDataLiquidationHeatmap['summary']['asymmetry'] =
    distHigh < distLow * 0.72
      ? 'UPSIDE_SHORT_HEAVY'
      : distLow < distHigh * 0.72
      ? 'DOWNSIDE_LONG_HEAVY'
      : 'BALANCED';

  return {
    estimatedZones: {
      meta: {
        status: 'ESTIMATED',
        source: 'ATR(14) + Swing High/Low Stop Cluster Model',
        timestamp: nowIso,
      },
      label: 'ESTIMATED LIQUIDATION ZONES',
      assumptions:
        'ESTIMATED ONLY — OTC Spot FX & Metals have no global forced-liquidation feed. Clusters reflect probable retail/institutional stop zones above highs and below lows.',
      zones,
    },
    heatmap: {
      meta: {
        status: 'ESTIMATED',
        source: 'AH Stop / Liquidity Sweep Model',
        timestamp: nowIso,
      },
      label: 'ESTIMATED LIQUIDATION HEATMAP',
      scopeLabel: `${symbol} Estimated Stop & Liquidity Sweep Clusters`,
      assumptions:
        'Analytical ATR & 24h range estimate only; OTC brokers do not expose client stop-order depth.',
      currentPrice: price,
      high24h,
      low24h,
      minPrice: bands[0]?.priceLow ?? null,
      maxPrice: bands[bands.length - 1]?.priceHigh ?? null,
      bandStepPrice: Number((atr * 0.5).toFixed(decimals)),
      bands,
      realMarkers: [],
      summary: {
        nearestShortCluster: toSummary(shortBands[0]),
        strongestShortCluster: toSummary([...shortBands].sort((a, b) => b.intensityScore - a.intensityScore)[0]),
        nearestLongCluster: toSummary(longBands[0]),
        strongestLongCluster: toSummary([...longBands].sort((a, b) => b.intensityScore - a.intensityScore)[0]),
        asymmetry,
        realActivitySummary:
          'Centralized forced-liquidation feeds apply to crypto derivatives exchanges only. Above/below clusters are ATR/swing stop-sweep estimates.',
      },
    },
  };
}

export async function buildNonCryptoMarketBundle(
  rawSymbol: string,
  interval: string,
  preFetchedQuote?: MarketQuote | null
): Promise<MarketDataBundle> {
  const symbol = resolveMarketSymbol(rawSymbol);
  const assetProfile = detectMarketAssetProfile(symbol);
  const cacheKey = `${symbol}:${interval}`;
  const cached = nonCryptoBundleCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() && !preFetchedQuote) {
    return cached.bundle;
  }

  const nowIso = new Date().toISOString();
  const inst = INSTRUMENTS.find((i) => i.symbol === symbol);
  const decimals = inst?.decimals ?? (assetProfile === 'METALS' ? 2 : 5);
  const pipSize = inst?.pipSize ?? (assetProfile === 'METALS' ? 0.1 : 0.0001);
  const tf: Timeframe = ['5m', '15m', '30m', '1H', '4H', '1D'].includes(interval)
    ? (interval as Timeframe)
    : '1H';

  const [
    quoteRes,
    candleRes,
    futuresTelemetry,
    cotPositioning,
    dxyQuote,
    currencyStrength,
    calendarRes,
  ] = await Promise.all([
    preFetchedQuote ? Promise.resolve(preFetchedQuote) : getMarketQuote(symbol).catch(() => null),
    getMarketCandles(symbol, tf).catch(() => null),
    fetchFuturesContractTelemetry(symbol),
    fetchCftcCotPositioning(symbol),
    symbol === 'DXY'
      ? Promise.resolve(preFetchedQuote || null)
      : getMarketQuote('DXY').catch(() => null),
    assetProfile === 'FOREX' || assetProfile === 'METALS'
      ? computeCurrencyStrengthMatrix().catch(() => [])
      : Promise.resolve([]),
    getEconomicCalendar().catch(() => ({ events: [] })),
  ]);

  const candles = candleRes?.candles || [];
  const livePrice = quoteRes && quoteRes.price > 0 ? quoteRes.price : candles[candles.length - 1]?.close ?? null;
  const bid = quoteRes && quoteRes.bid > 0 ? quoteRes.bid : livePrice;
  const ask = quoteRes && quoteRes.ask > 0 ? quoteRes.ask : livePrice;
  const spreadRaw =
    bid !== null && ask !== null ? Number(Math.max(0, ask - bid).toFixed(decimals)) : quoteRes?.spread ?? null;
  const spreadPips = spreadRaw !== null && pipSize > 0 ? Number((spreadRaw / pipSize).toFixed(2)) : null;

  const recentCandles = candles.slice(-96);
  const intradayVolume = recentCandles.reduce((s, c) => s + (Number.isFinite(c.volume) ? c.volume : 0), 0);
  const sessionHigh =
    quoteRes && quoteRes.high24h > 0
      ? quoteRes.high24h
      : recentCandles.length > 0
      ? Math.max(...recentCandles.map((c) => c.high))
      : null;
  const sessionLow =
    quoteRes && quoteRes.low24h > 0
      ? quoteRes.low24h
      : recentCandles.length > 0
      ? Math.min(...recentCandles.map((c) => c.low))
      : null;

  const sessions = computeForexSessions();
  const rateDifferential = buildRateDifferential(symbol);
  const { estimatedZones, heatmap } = buildEstimatedStopZonesFromCandles(
    symbol,
    livePrice,
    candles,
    decimals,
    nowIso
  );

  // Build directional sentiment bias strictly from real Gold / Forex signals
  const confirmations: string[] = [];
  const bullishConfirmations: string[] = [];
  const bearishConfirmations: string[] = [];
  const conflicts: string[] = [];
  const limitations: string[] = [];
  let bullPts = 0;
  let bearPts = 0;

  // DXY inverse correlation for USD-quoted Gold/Silver & EURUSD/GBPUSD/AUDUSD/NZDUSD
  const usdQuoted = symbol === 'XAUUSD' || symbol === 'XAGUSD' || symbol.endsWith('USD');
  const usdBase = symbol.startsWith('USD');
  if (dxyQuote && dxyQuote.price && dxyQuote.price > 0) {
    const dxyChg = dxyQuote.change24hPct;
    if (usdQuoted) {
      if (dxyChg <= -0.2) {
        bullPts += 3;
        const msg = `DXY weakening (${dxyChg.toFixed(2)}% @ ${dxyQuote.price}) supports upside on ${symbol}`;
        confirmations.push(msg);
        bullishConfirmations.push(msg);
      } else if (dxyChg >= 0.2) {
        bearPts += 3;
        const msg = `DXY strengthening (+${dxyChg.toFixed(2)}% @ ${dxyQuote.price}) creates headwind for ${symbol}`;
        confirmations.push(msg);
        bearishConfirmations.push(msg);
      }
    } else if (usdBase) {
      if (dxyChg >= 0.2) {
        bullPts += 3;
        const msg = `DXY strengthening (+${dxyChg.toFixed(2)}% @ ${dxyQuote.price}) supports ${symbol}`;
        confirmations.push(msg);
        bullishConfirmations.push(msg);
      } else if (dxyChg <= -0.2) {
        bearPts += 3;
        const msg = `DXY weakening (${dxyChg.toFixed(2)}% @ ${dxyQuote.price}) weighs on ${symbol}`;
        confirmations.push(msg);
        bearishConfirmations.push(msg);
      }
    }
  }

  // Currency Strength spread (for FX pairs)
  if (assetProfile === 'FOREX' && symbol.length === 6 && currencyStrength.length >= 2) {
    const base = symbol.slice(0, 3);
    const quote = symbol.slice(3, 6);
    const bItem = currencyStrength.find((c) => c.currency === base);
    const qItem = currencyStrength.find((c) => c.currency === quote);
    if (bItem && qItem) {
      const diff = bItem.score - qItem.score;
      if (diff >= 12) {
        bullPts += 3;
        const msg = `Currency Strength: ${base} (${bItem.score}) outperforming ${quote} (${qItem.score})`;
        confirmations.push(msg);
        bullishConfirmations.push(msg);
      } else if (diff <= -12) {
        bearPts += 3;
        const msg = `Currency Strength: ${quote} (${qItem.score}) outperforming ${base} (${bItem.score})`;
        confirmations.push(msg);
        bearishConfirmations.push(msg);
      }
    }
  }

  // CFTC COT lagging institutional positioning
  if (cotPositioning.available && cotPositioning.netLongPct !== null) {
    const isUsdBaseReversed = symbol.startsWith('USD') && resolvePrimaryCotKey(symbol) !== symbol;
    const effLongPct = isUsdBaseReversed ? cotPositioning.netShortPct! : cotPositioning.netLongPct;
    if (effLongPct >= 62) {
      bullPts += 2;
      const msg = `CFTC COT Specs net long (${effLongPct.toFixed(1)}% as of ${cotPositioning.reportDate})`;
      confirmations.push(msg);
      bullishConfirmations.push(msg);
    } else if (effLongPct <= 38) {
      bearPts += 2;
      const msg = `CFTC COT Specs net short (${(100 - effLongPct).toFixed(1)}% as of ${cotPositioning.reportDate})`;
      confirmations.push(msg);
      bearishConfirmations.push(msg);
    }
  } else {
    limitations.push('CFTC weekly COT positioning unavailable from upstream right now.');
  }

  // Policy rate carry context
  if (rateDifferential && Math.abs(rateDifferential.differentialPct ?? 0) >= 1.0) {
    const diff = rateDifferential.differentialPct!;
    if (diff > 0) {
      bullPts += 1;
      bullishConfirmations.push(`Positive policy rate carry (+${diff.toFixed(2)}% in favor of ${rateDifferential.baseCurrency})`);
    } else {
      bearPts += 1;
      bearishConfirmations.push(`Negative policy rate carry (${diff.toFixed(2)}% favoring ${rateDifferential.quoteCurrency})`);
    }
  }

  // Honest disclosures
  if (assetProfile === 'METALS') {
    limitations.push(
      'Spot XAU/XAG is institutional OTC: perpetual funding rates do not apply, global spot order book depth is unavailable, and COMEX GC=F/SI=F reflects futures volume rather than OTC spot.'
    );
  } else if (assetProfile === 'FOREX') {
    limitations.push(
      'Spot Forex is decentralized OTC: tick volume reflects broker/feed activity rather than centralized volume, and CFTC COT reflects weekly CME currency futures with publication lag.'
    );
  } else {
    limitations.push('Cash index / benchmark feed; decentralized derivatives order-book depth does not apply.');
  }

  const net = bullPts - bearPts;
  let sentiment: MarketDataAiContext['sentiment'] = 'NEUTRAL';
  if (bullPts >= 3 && bearPts >= 3 && Math.abs(net) <= 1) {
    sentiment = 'CONFLICTED';
  } else if (net >= 2) {
    sentiment = 'BULLISH';
  } else if (net <= -2) {
    sentiment = 'BEARISH';
  }

  const hasLiveSpot = Boolean(quoteRes && quoteRes.price > 0);
  const overallStatus: MarketDataStatus = hasLiveSpot ? 'LIVE' : futuresTelemetry.available ? 'STALE' : 'UNAVAILABLE';
  const verdictLabel: MarketDataAiContext['verdictLabel'] =
    overallStatus === 'UNAVAILABLE' ? 'UNAVAILABLE' : sentiment === 'CONFLICTED' ? 'MIXED' : sentiment;
  const sentimentReason =
    confirmations[0] ||
    conflicts[0] ||
    (hasLiveSpot
      ? `${symbol} live feed active (Spread ${spreadPips !== null ? `${spreadPips} pips` : '—'}${dxyQuote?.price ? `, DXY ${dxyQuote.price}` : ''}).`
      : `Live quote temporarily unavailable for ${symbol}.`);

  const oiMetaStatus: MarketDataStatus = cotPositioning.available ? 'STALE' : 'UNAVAILABLE';
  const openInterest: MarketDataOpenInterest = {
    meta: {
      status: oiMetaStatus,
      source: cotPositioning.available
        ? `${cotPositioning.source} (${cotPositioning.reportDate || 'Weekly'})`
        : 'CFTC / CME Futures OI',
      timestamp: cotPositioning.reportDate || nowIso,
      reason: cotPositioning.available
        ? 'Weekly Futures Open Interest reported by CFTC (distinct from OTC spot)'
        : cotPositioning.reason || 'Futures OI unavailable',
    },
    totalUsd: null,
    totalSingleAdjustedUsd: null,
    doubleSidedExchanges: [],
    doubleSidedOiUsd: null,
    nExchanges: cotPositioning.available ? 1 : 0,
    nContracts: cotPositioning.openInterestContracts ?? 0,
    perpetualUsd: null,
    deliveryUsd: null,
    linearUsd: null,
    inverseUsd: null,
    change1hPct: null,
    change4hPct: null,
    change24hPct: null,
    methodNote:
      assetProfile === 'METALS'
        ? 'COMEX Gold/Silver Open Interest comes from weekly CFTC COT filings (futures contracts, NOT global OTC spot XAUUSD).'
        : 'CME Currency Futures Open Interest comes from weekly CFTC COT filings (futures contracts, NOT decentralized Spot FX).',
    byExchange: [],
    history: [],
  };

  const liquidity: MarketDataLiquidity = {
    meta: {
      status: hasLiveSpot ? 'LIVE' : 'UNAVAILABLE',
      source: quoteRes?.source || 'Spot Quote Feed',
      timestamp: quoteRes?.timestamp || nowIso,
      reason: hasLiveSpot
        ? 'Live Bid/Ask & spread available; centralized L2 order book is unavailable in OTC Spot markets.'
        : 'Quote feed unavailable',
    },
    kindLabel: hasLiveSpot ? 'SNAPSHOT' : 'UNAVAILABLE',
    totalBidUsd: null,
    totalAskUsd: null,
    perpBidUsd: null,
    perpAskUsd: null,
    spotBidUsd: null,
    spotAskUsd: null,
    imbalancePct: null,
    pressure: 'UNAVAILABLE',
    bestSpreadBps:
      spreadRaw !== null && livePrice && livePrice > 0 ? Number(((spreadRaw / livePrice) * 10000).toFixed(2)) : null,
    avgSpreadBps:
      spreadRaw !== null && livePrice && livePrice > 0 ? Number(((spreadRaw / livePrice) * 10000).toFixed(2)) : null,
    band1PctBidUsd: null,
    band1PctAskUsd: null,
    venues: [],
    largeConcentrations: [],
  };

  const funding: MarketDataFunding = {
    meta: {
      status: rateDifferential ? 'ESTIMATED' : 'UNAVAILABLE',
      source: rateDifferential ? 'Central Bank Policy Differential Reference' : 'Not Applicable to Spot',
      timestamp: nowIso,
      reason:
        assetProfile === 'METALS'
          ? 'Perpetual funding rate does not apply to Spot XAUUSD / XAGUSD (broker overnight swap depends on broker).'
          : rateDifferential?.note || 'Perpetual funding does not apply to Spot FX.',
    },
    avg8h: null,
    oiWeighted8h: null,
    aprPct: rateDifferential?.differentialPct ?? null,
    nExchanges: 0,
    settledCum7dWeighted: null,
    settledCum30dWeighted: null,
    nextFundingTime: null,
    highestPositive: null,
    lowestNegative: null,
    imbalanceSide: 'UNAVAILABLE',
    byExchange: [],
    history: [],
  };

  const longShort: MarketDataLongShort = {
    meta: {
      status: cotPositioning.available ? 'STALE' : 'UNAVAILABLE',
      source: cotPositioning.available ? cotPositioning.source : 'CFTC COT / Retail Sentiment',
      timestamp: cotPositioning.reportDate || nowIso,
      reason: cotPositioning.available
        ? cotPositioning.delayDisclosure
        : cotPositioning.reason || 'Dealer/retail sentiment not provided by current free feed',
    },
    accounts: {
      category: 'ALL_ACCOUNTS',
      label: 'CFTC Non-Commercial (Speculative)',
      definition: 'Weekly CFTC large speculator long vs short share',
      longPct: cotPositioning.netLongPct,
      shortPct: cotPositioning.netShortPct,
      ratio:
        cotPositioning.nonCommercialLong && cotPositioning.nonCommercialShort
          ? Number((cotPositioning.nonCommercialLong / Math.max(1, cotPositioning.nonCommercialShort)).toFixed(2))
          : null,
      nExchanges: cotPositioning.available ? 1 : 0,
      byExchange: [],
    },
    topAccounts: {
      category: 'TOP_ACCOUNTS',
      label: 'CFTC Commercial Hedgers',
      definition: 'Weekly CFTC commercial hedger long vs short share',
      longPct:
        cotPositioning.commercialLong && cotPositioning.commercialShort
          ? Number(((cotPositioning.commercialLong / (cotPositioning.commercialLong + cotPositioning.commercialShort)) * 100).toFixed(1))
          : null,
      shortPct:
        cotPositioning.commercialLong && cotPositioning.commercialShort
          ? Number(((cotPositioning.commercialShort / (cotPositioning.commercialLong + cotPositioning.commercialShort)) * 100).toFixed(1))
          : null,
      ratio:
        cotPositioning.commercialLong && cotPositioning.commercialShort
          ? Number((cotPositioning.commercialLong / Math.max(1, cotPositioning.commercialShort)).toFixed(2))
          : null,
      nExchanges: cotPositioning.available ? 1 : 0,
      byExchange: [],
    },
    topPositions: {
      category: 'TOP_POSITIONS',
      label: 'Retail Broker Long/Short',
      definition: 'Broker-specific client sentiment (not centralized)',
      longPct: null,
      shortPct: null,
      ratio: null,
      nExchanges: 0,
      byExchange: [],
    },
    allPositions: {
      category: 'ALL_POSITIONS',
      label: 'All Positions',
      definition: 'Not aggregated globally for OTC Spot',
      longPct: null,
      shortPct: null,
      ratio: null,
      nExchanges: 0,
      byExchange: [],
    },
    takerFlow: {
      category: 'TAKER_FLOW',
      label: 'Taker Flow',
      definition: 'Exchange-reported aggressive volume (unavailable in OTC FX)',
      longPct: null,
      shortPct: null,
      ratio: null,
      nExchanges: 0,
      byExchange: [],
    },
    history: [],
  };

  const emptyLiqWin = (w: '1h' | '4h' | '12h' | '24h') => ({
    window: w,
    longUsd: null,
    shortUsd: null,
    totalUsd: null,
    count: 0,
    longPct: null,
    maxOrder: null,
  });

  const liquidations: MarketDataLiquidations = {
    meta: {
      status: 'UNAVAILABLE',
      source: 'OTC Spot Market',
      timestamp: nowIso,
      reason: `Real exchange force-liquidation feeds do not exist for OTC ${assetProfile}. Showing ATR/swing Estimated Stop Clusters instead.`,
    },
    windows: {
      '1h': emptyLiqWin('1h'),
      '4h': emptyLiqWin('4h'),
      '12h': emptyLiqWin('12h'),
      '24h': emptyLiqWin('24h'),
    },
    byExchange24h: [],
    byExchange1h: [],
    recentOrders: [],
    collectedExchanges: [],
    unavailableExchanges: [],
    lastEventAt: null,
    methodNote: 'Spot FX and Spot Metals execute OTC without centralized liquidation tickers.',
  };

  const volumeCvd: MarketDataVolumeCvd = {
    meta: {
      status: futuresTelemetry.available || intradayVolume > 0 ? 'LIVE' : 'UNAVAILABLE',
      source: futuresTelemetry.available
        ? `${futuresTelemetry.label} + ${candleRes?.source || 'Tick Volume'}`
        : candleRes?.source || 'Feed Tick Volume',
      timestamp: nowIso,
      reason:
        intradayVolume > 0
          ? 'Spot FX/Metals candle volume reflects TICK VOLUME (price changes), while COMEX/CME volume reflects listed futures contracts.'
          : 'Tick/Futures volume unavailable',
    },
    cvdMeta: {
      status: 'UNAVAILABLE',
      source: 'OTC Feed',
      timestamp: nowIso,
      reason: 'True aggressive buyer vs seller CVD is unavailable for OTC Spot FX/Metals.',
    },
    futures24hUsd: futuresTelemetry.volume,
    spot24hUsd: intradayVolume > 0 ? intradayVolume : null,
    total24hUsd: futuresTelemetry.volume ?? (intradayVolume > 0 ? intradayVolume : null),
    futuresToSpotRatio: null,
    oiToFuturesVolRatio: null,
    takerBuyVolUsd: null,
    takerSellVolUsd: null,
    volumeImbalancePct: null,
    latestCvdUsd: null,
    cvdSlope: 'UNAVAILABLE',
    aggressorPressure: 'UNAVAILABLE',
    futuresByExchange: [],
    spotByExchange: [],
    cvdSeries: [],
    methodNote:
      'Displayed spot volume is TICK VOLUME (not centralized dollar turnover). Futures volume reflects COMEX/CME contracts.',
  };

  const assetExtra: AssetIntelligenceExtra = {
    assetProfile,
    bid,
    ask,
    spreadRaw,
    spreadPips,
    volumeTypeLabel: futuresTelemetry.available ? 'FUTURES_VOLUME' : intradayVolume > 0 ? 'TICK_VOLUME' : 'UNAVAILABLE',
    intradayVolume: intradayVolume > 0 ? Math.round(intradayVolume) : null,
    sessionHigh,
    sessionLow,
    futuresTelemetry,
    cotPositioning,
    dxyQuote: dxyQuote
      ? {
          price: dxyQuote.price,
          change24hPct: dxyQuote.change24hPct,
          status: dxyQuote.price > 0 ? 'LIVE' : 'UNAVAILABLE',
          timestamp: dxyQuote.timestamp,
        }
      : undefined,
    currencyStrength: currencyStrength.length > 0 ? currencyStrength : undefined,
    forexSessions: sessions,
    rateDifferential,
    upcomingMacroEventsCount: calendarRes.events.length,
  };

  const metricFacts: MarketDataMetricFact[] = [
    {
      key: 'ORDER_BOOK',
      label: assetProfile === 'METALS' ? 'Spot Gold/Silver Bid-Ask & Spread' : 'Live Spot Bid/Ask & Spread',
      valueText:
        hasLiveSpot && bid !== null && ask !== null
          ? `Bid ${bid.toFixed(decimals)} / Ask ${ask.toFixed(decimals)} · Spread ${spreadPips ?? '—'} pips (OTC L2 depth unavailable)`
          : 'UNAVAILABLE',
      source: quoteRes?.source || 'OANDA / Spot Feed',
      status: hasLiveSpot ? 'LIVE' : 'UNAVAILABLE',
      factType: hasLiveSpot ? 'CONFIRMED_FACT' : 'UNAVAILABLE',
    },
    {
      key: 'OPEN_INTEREST',
      label: assetProfile === 'METALS' ? 'COMEX Futures OI & CFTC COT' : 'CME Futures OI & CFTC COT',
      valueText: cotPositioning.available
        ? `COT OI ${cotPositioning.openInterestContracts?.toLocaleString() ?? '—'} contracts · Specs ${cotPositioning.netLongPct}%L (${cotPositioning.reportDate})`
        : 'UNAVAILABLE',
      source: cotPositioning.source,
      status: cotPositioning.available ? 'STALE' : 'UNAVAILABLE',
      factType: cotPositioning.available ? 'ANALYTICAL' : 'UNAVAILABLE',
    },
    {
      key: 'VOLUME_CVD',
      label: assetProfile === 'METALS' ? 'COMEX Futures Volume & Tick Vol' : 'Tick Volume & CME Futures Vol',
      valueText:
        futuresTelemetry.volume || intradayVolume > 0
          ? `${futuresTelemetry.available ? `${futuresTelemetry.contractSymbol} Vol ${futuresTelemetry.volume?.toLocaleString() ?? '—'}` : ''} ${intradayVolume > 0 ? `· Tick Vol ${Math.round(intradayVolume).toLocaleString()}` : ''}`.trim()
          : 'UNAVAILABLE',
      source: futuresTelemetry.available ? futuresTelemetry.label : candleRes?.source || 'Tick Volume',
      status: futuresTelemetry.available || intradayVolume > 0 ? 'LIVE' : 'UNAVAILABLE',
      factType: 'CONFIRMED_FACT',
    },
    {
      key: 'FUNDING_RATE',
      label: assetProfile === 'FOREX' ? 'Central Bank Rate Differential / Carry' : 'Perpetual Funding / Spot Carry',
      valueText: rateDifferential
        ? `${rateDifferential.baseCurrency} ${rateDifferential.baseRatePct}% vs ${rateDifferential.quoteCurrency} ${rateDifferential.quoteRatePct}% (${rateDifferential.differentialPct! >= 0 ? '+' : ''}${rateDifferential.differentialPct}%)`
        : 'Not applicable to Spot Metals',
      source: rateDifferential ? 'Central Bank Policy Reference' : 'OTC Spot',
      status: rateDifferential ? 'ESTIMATED' : 'UNAVAILABLE',
      factType: rateDifferential ? 'ANALYTICAL' : 'UNAVAILABLE',
    },
    {
      key: 'EST_LIQUIDATION_MAP',
      label: 'Estimated Stop / Liquidity Clusters',
      valueText:
        heatmap.summary.nearestShortCluster || heatmap.summary.nearestLongCluster
          ? `BSL Above ${heatmap.summary.nearestShortCluster?.price ?? '—'} · SSL Below ${heatmap.summary.nearestLongCluster?.price ?? '—'}`
          : 'UNAVAILABLE',
      source: heatmap.meta.source,
      status: heatmap.meta.status,
      factType: heatmap.meta.status === 'ESTIMATED' ? 'ESTIMATED' : 'UNAVAILABLE',
    },
  ];

  const compactSummary = [
    `${symbol} (${assetProfile}) | Status: ${overallStatus} | Bias: ${verdictLabel} (${sentimentReason})`,
    `Spot Feed: ${livePrice ?? 'N/A'} (Bid ${bid ?? '—'} / Ask ${ask ?? '—'}, Spread ${spreadPips ?? '—'} pips) | 24h Chg ${quoteRes ? `${quoteRes.change24hPct.toFixed(2)}%` : '—'}`,
    dxyQuote ? `DXY Dollar Index: ${dxyQuote.price} (${dxyQuote.change24hPct >= 0 ? '+' : ''}${dxyQuote.change24hPct.toFixed(2)}%)` : '',
    futuresTelemetry.available
      ? `Exchange Futures (${futuresTelemetry.contractSymbol}): Px ${futuresTelemetry.price ?? '—'} · Vol ${futuresTelemetry.volume?.toLocaleString() ?? '—'}`
      : '',
    cotPositioning.available
      ? `CFTC COT (${cotPositioning.reportDate}, weekly lag): Specs ${cotPositioning.netLongPct}%L / ${cotPositioning.netShortPct}%S (Net ${cotPositioning.nonCommercialNet?.toLocaleString()}) · OI ${cotPositioning.openInterestContracts?.toLocaleString()}`
      : '',
    currencyStrength.length > 0
      ? `Currency Strength Top 3: ${currencyStrength.slice(0, 3).map((c) => `${c.currency}(${c.score})`).join(', ')} | Weakest: ${currencyStrength.slice(-2).map((c) => `${c.currency}(${c.score})`).join(', ')}`
      : '',
    rateDifferential ? `Rate Differential: ${rateDifferential.note}` : '',
    `Est. Stop Pools (ESTIMATED): Above=${heatmap.summary.nearestShortCluster?.price ?? '—'} | Below=${heatmap.summary.nearestLongCluster?.price ?? '—'}`,
  ]
    .filter(Boolean)
    .join('\n');

  const aiContext: MarketDataAiContext = {
    available: overallStatus !== 'UNAVAILABLE',
    status: overallStatus,
    coin: null,
    symbol,
    timestamp: nowIso,
    sentiment,
    verdictLabel,
    sentimentReason,
    scoreBias: Math.max(-15, Math.min(15, bullPts - bearPts)),
    confirmations,
    bullishConfirmations,
    bearishConfirmations,
    conflicts,
    limitations,
    compactSummary,
    coverage: {
      oiExchanges: cotPositioning.available ? 1 : 0,
      fundingExchanges: rateDifferential ? 1 : 0,
      liquidityVenues: hasLiveSpot ? 1 : 0,
      liquidationExchanges: 0,
      summary: `${hasLiveSpot ? '1 Spot Feed' : '0 Spot'} · ${futuresTelemetry.available ? futuresTelemetry.contractSymbol : 'No Futures'} · ${cotPositioning.available ? 'CFTC COT' : 'No COT'}`,
    },
    freshness: {
      status: overallStatus,
      updatedAt: quoteRes?.timestamp || nowIso,
      ageSec: 0,
      staleFeeds: cotPositioning.available ? ['CFTC COT (Weekly)'] : [],
      unavailableFeeds: ['OTC L2 Depth', 'Centralized Liquidations'],
    },
    exchangePositioningNote: cotPositioning.available
      ? `CFTC COT ${cotPositioning.marketName} (${cotPositioning.reportDate}): Specs ${cotPositioning.netLongPct}%L / ${cotPositioning.netShortPct}%S`
      : 'CFTC COT unavailable',
    metricFacts,
    liquidationMap: {
      status: heatmap.meta.status,
      nearestShortTarget: heatmap.summary.nearestShortCluster,
      strongestShortCluster: heatmap.summary.strongestShortCluster,
      nearestLongTarget: heatmap.summary.nearestLongCluster,
      strongestLongCluster: heatmap.summary.strongestLongCluster,
      asymmetry: heatmap.summary.asymmetry,
      realLiqActivity: heatmap.summary.realActivitySummary,
      positioningBias:
        heatmap.summary.asymmetry === 'UPSIDE_SHORT_HEAVY'
          ? 'UPSIDE_LIQUIDITY_MAGNET'
          : heatmap.summary.asymmetry === 'DOWNSIDE_LONG_HEAVY'
          ? 'DOWNSIDE_LIQUIDITY_MAGNET'
          : 'BALANCED',
      note: heatmap.assumptions,
    },
    assetProfile,
    assetExtra,
    metrics: {
      totalOiUsd: cotPositioning.openInterestContracts ?? null,
      oiChange1hPct: null,
      oiChange4hPct: null,
      oiChange24hPct: null,
      fundingOiWeighted8h: rateDifferential?.differentialPct ?? null,
      accountLongPct: cotPositioning.netLongPct,
      topPositionLongPct: null,
      orderbookImbalancePct: null,
      liq1hLongUsd: null,
      liq1hShortUsd: null,
      liq24hLongUsd: null,
      liq24hShortUsd: null,
      cvdSlope: 'UNAVAILABLE',
      volumeImbalancePct: null,
      futuresToSpotRatio: null,
    },
  };

  const bundle: MarketDataBundle = {
    symbol,
    coin: null,
    assetProfile,
    isCryptoDerivativesSupported: false,
    interval,
    contractFilter: 'ALL',
    exchangeFilter: 'ALL',
    overview: {
      meta: {
        status: overallStatus,
        source: quoteRes?.source || futuresTelemetry.label,
        timestamp: quoteRes?.timestamp || nowIso,
      },
      price: livePrice,
      change24hPct: quoteRes ? quoteRes.change24hPct : null,
      high24h: sessionHigh,
      low24h: sessionLow,
      futuresVol24hUsd: futuresTelemetry.volume,
      spotVol24hUsd: intradayVolume > 0 ? intradayVolume : null,
      totalOiUsd: cotPositioning.openInterestContracts,
      oiChange24hPct: null,
      fundingOiWeighted8h: rateDifferential?.differentialPct ?? null,
      accountLongShortRatio: longShort.accounts.ratio,
      topPositionLongShortRatio: longShort.topAccounts.ratio,
      liq24hTotalUsd: null,
      liquidityCondition: hasLiveSpot
        ? `Live OTC Spread: ${spreadPips ?? '—'} pips (${quoteRes?.source || 'Spot'})`
        : 'UNAVAILABLE',
      sentiment,
      sentimentSummary: sentimentReason,
    },
    openInterest,
    liquidity,
    funding,
    longShort,
    liquidations,
    estimatedLiquidationZones: estimatedZones,
    liquidationHeatmap: heatmap,
    volumeCvd,
    exchangeComparison: [],
    aiContext,
    assetExtra,
    supportedCoins: [],
    availableExchanges: [],
  };

  nonCryptoBundleCache.set(cacheKey, { bundle, expiresAt: Date.now() + 20_000 });
  return bundle;
}
