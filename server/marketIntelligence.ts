import type {
  EstimatedLiquidationZone,
  LiquidationHeatmapBand,
  LiquidationHeatmapClusterSummary,
  LiquidationHeatmapRealMarker,
  MarketDataAiContext,
  MarketDataBundle,
  MarketDataCvdPoint,
  MarketDataEstimatedLiquidationZones,
  MarketDataExchangeComparisonRow,
  MarketDataFunding,
  MarketDataFundingExchange,
  MarketDataFundingHistoryPoint,
  MarketDataLiquidationHeatmap,
  MarketDataLiquidity,
  MarketDataLiquidityVenue,
  MarketDataLiquidations,
  MarketDataLongShort,
  MarketDataLsCategory,
  MarketDataLsHistoryPoint,
  MarketDataMeta,
  MarketDataMetricFact,
  MarketDataOiHistoryPoint,
  MarketDataOpenInterest,
  MarketDataOpenInterestExchange,
  MarketDataOrderBookLevel,
  MarketDataStatus,
  MarketDataVolumeCvd,
  MarketDataVolumeExchange,
} from '../src/types/trading.ts';
import { BINANCE_SYMBOL_MAP, INSTRUMENTS, getMarketQuote, resolveMarketSymbol } from './marketData.ts';
import { buildNonCryptoMarketBundle } from './forexMetalsIntelligence.ts';

const CRYPTO_COIN_LIST: Array<{ symbol: string; coin: string; binanceFut: string; name: string }> = [
  { symbol: 'BTCUSD', coin: 'BTC', binanceFut: 'BTCUSDT', name: 'Bitcoin' },
  { symbol: 'ETHUSD', coin: 'ETH', binanceFut: 'ETHUSDT', name: 'Ethereum' },
  { symbol: 'SOLUSD', coin: 'SOL', binanceFut: 'SOLUSDT', name: 'Solana' },
  { symbol: 'XRPUSDT', coin: 'XRP', binanceFut: 'XRPUSDT', name: 'XRP' },
  { symbol: 'BNBUSDT', coin: 'BNB', binanceFut: 'BNBUSDT', name: 'BNB' },
  { symbol: 'DOGEUSDT', coin: 'DOGE', binanceFut: 'DOGEUSDT', name: 'Dogecoin' },
  { symbol: 'HYPEUSDT', coin: 'HYPE', binanceFut: 'HYPEUSDT', name: 'Hyperliquid' },
  { symbol: 'ZECUSDT', coin: 'ZEC', binanceFut: 'ZECUSDT', name: 'Zcash' },
  { symbol: 'LINKUSDT', coin: 'LINK', binanceFut: 'LINKUSDT', name: 'Chainlink' },
  { symbol: 'SUIUSDT', coin: 'SUI', binanceFut: 'SUIUSDT', name: 'Sui' },
  { symbol: 'ADAUSDT', coin: 'ADA', binanceFut: 'ADAUSDT', name: 'Cardano' },
  { symbol: 'AVAXUSDT', coin: 'AVAX', binanceFut: 'AVAXUSDT', name: 'Avalanche' },
  { symbol: 'PEPEUSDT', coin: 'PEPE', binanceFut: '1000PEPEUSDT', name: 'Pepe' },
  { symbol: 'NEARUSDT', coin: 'NEAR', binanceFut: 'NEARUSDT', name: 'NEAR Protocol' },
  { symbol: 'TRXUSDT', coin: 'TRX', binanceFut: 'TRXUSDT', name: 'TRON' },
  { symbol: 'LTCUSDT', coin: 'LTC', binanceFut: 'LTCUSDT', name: 'Litecoin' },
  { symbol: 'UNIUSDT', coin: 'UNI', binanceFut: 'UNIUSDT', name: 'Uniswap' },
  { symbol: 'AAVEUSD', coin: 'AAVE', binanceFut: 'AAVEUSDT', name: 'Aave' },
];

const FRESH_TTL_MS = 30_000;
const STALE_TTL_MS = 10 * 60_000;

interface CachedBundle {
  bundle: MarketDataBundle;
  expiresAt: number;
  staleUntil: number;
}

const bundleCache = new Map<string, CachedBundle>();
const inflightBundles = new Map<string, Promise<MarketDataBundle>>();

function toFinite(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function round(val: number, decimals = 4): number {
  const f = Math.pow(10, decimals);
  return Math.round(val * f) / f;
}

function isoFromMs(ms: unknown): string | null {
  const n = toFinite(ms);
  if (n === null || n <= 0) return null;
  const normalized = n < 10_000_000_000 ? n * 1000 : n;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function resolveCryptoCoinInfo(rawSymbol: string): {
  symbol: string;
  coin: string | null;
  binanceFut: string | null;
  isCrypto: boolean;
} {
  const upper = String(rawSymbol || 'BTCUSD').trim().toUpperCase();
  const resolved = resolveMarketSymbol(upper);

  const direct = CRYPTO_COIN_LIST.find(
    (c) => c.symbol === resolved || c.coin === upper || `${c.coin}USDT` === upper || `${c.coin}USD` === upper
  );
  if (direct) {
    return {
      symbol: direct.symbol,
      coin: direct.coin,
      binanceFut: direct.binanceFut,
      isCrypto: true,
    };
  }

  const inst = INSTRUMENTS.find((i) => i.symbol === resolved);
  if (inst && inst.category === 'CRYPTO') {
    const base = BINANCE_SYMBOL_MAP[inst.symbol]?.replace(/USDT$/, '') || inst.symbol.replace(/(USDT|USD)$/, '');
    return {
      symbol: inst.symbol,
      coin: base,
      binanceFut: `${base}USDT`,
      isCrypto: true,
    };
  }

  if (!inst && /^[A-Z0-9]{2,10}$/.test(upper)) {
    return {
      symbol: upper,
      coin: upper.replace(/(USDT|USD)$/, ''),
      binanceFut: `${upper.replace(/(USDT|USD)$/, '')}USDT`,
      isCrypto: true,
    };
  }

  return {
    symbol: resolved,
    coin: null,
    binanceFut: null,
    isCrypto: false,
  };
}

async function fetchJsonWithRetry<T>(
  url: string,
  options: { method?: 'GET' | 'POST'; body?: string; headers?: Record<string, string>; timeoutMs?: number; retries?: number } = {}
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const retries = options.retries ?? 1;
  const timeoutMs = options.timeoutMs ?? 6500;
  let lastStatus = 0;
  let lastError = 'Request failed';

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const resp = await fetch(url, {
        method: options.method ?? 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'AH-TRADING-MarketData/1.0',
          ...(options.headers || {}),
        },
        ...(options.body ? { body: options.body } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
      lastStatus = resp.status;
      if (resp.status === 429 || resp.status >= 500) {
        lastError = `HTTP ${resp.status}`;
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
          continue;
        }
        return { ok: false, status: resp.status, error: lastError };
      }
      if (!resp.ok) {
        return { ok: false, status: resp.status, error: `HTTP ${resp.status}` };
      }
      const data = (await resp.json()) as T;
      return { ok: true, data };
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Network error';
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
        continue;
      }
    }
  }
  return { ok: false, status: lastStatus, error: lastError };
}

function mapIntervalForExchange(interval: string): { binancePeriod: string; okxPeriod: string; binanceKline: string } {
  const norm = interval.toLowerCase();
  if (norm === '5m') return { binancePeriod: '5m', okxPeriod: '5m', binanceKline: '5m' };
  if (norm === '15m') return { binancePeriod: '15m', okxPeriod: '15m', binanceKline: '15m' };
  if (norm === '30m') return { binancePeriod: '30m', okxPeriod: '30m', binanceKline: '30m' };
  if (norm === '4h') return { binancePeriod: '4h', okxPeriod: '4H', binanceKline: '4h' };
  if (norm === '1d') return { binancePeriod: '1d', okxPeriod: '1D', binanceKline: '1d' };
  return { binancePeriod: '1h', okxPeriod: '1H', binanceKline: '1h' };
}

// CoinBoss raw response types (partial validated defensively)
interface CbOiResponse {
  success?: boolean;
  coin?: string;
  now?: number;
  asof?: number;
  total_usd?: number;
  total_usd_single_adjusted?: number;
  n_exchanges?: number;
  n_contracts?: number;
  double_sided?: { exchanges?: string[]; oi_usd?: number };
  by_kind?: { linear_usd?: number; inverse_usd?: number };
  by_contract_type?: { perpetual_usd?: number; delivery_usd?: number };
  change?: {
    h1?: { pct?: number };
    h4?: { pct?: number };
    h24?: { pct?: number };
  };
  by_exchange?: Array<{
    exchange?: string;
    oi_usd?: number;
    oi_usd_single_adjusted?: number | null;
    share_pct?: number;
    n_contracts?: number;
    linear_usd?: number;
    inverse_usd?: number;
    perpetual_usd?: number;
    delivery_usd?: number;
    oi_side?: string;
    updated_at?: number;
    age_s?: number;
    is_stale?: boolean;
  }>;
  method?: { summary?: string; note?: string } | Record<string, unknown>;
}

interface CbLiquidityResponse {
  success?: boolean;
  now?: number;
  venues?: Array<{
    exchange?: string;
    market?: string;
    symbol?: string;
    mid?: number;
    best_bid?: number;
    best_ask?: number;
    spread_bps?: number;
    bands?: Record<string, { bid_depth_usd?: number; ask_depth_usd?: number }>;
    slippage?: Record<string, { buy_bps?: number; sell_bps?: number }>;
    book_bid_usd?: number;
    book_ask_usd?: number;
    age_s?: number;
    is_stale?: boolean;
  }>;
}

interface CbFundingResponse {
  success?: boolean;
  now?: number;
  avg_8h?: number;
  oi_weighted_8h?: number;
  apr_pct?: number;
  n_exchanges?: number;
  settled_cum_7d?: { avg?: number; oi_weighted?: number };
  settled_cum_30d?: { avg?: number; oi_weighted?: number };
  by_exchange?: Array<{
    exchange?: string;
    symbol?: string;
    margin?: string;
    kind?: string;
    rate?: number;
    interval_h?: number;
    rate_8h?: number;
    apr_pct?: number;
    next_funding_time?: number;
    predicted_rate?: number | null;
    oi_usd?: number | null;
    age_s?: number;
    is_stale?: boolean;
    settled?: { cum_7d?: number | null; cum_30d?: number | null };
  }>;
}

interface CbLsBucket {
  long_pct?: number;
  short_pct?: number;
  ratio?: number;
  n_exchanges?: number;
  by_exchange?: Array<{
    exchange?: string;
    symbol?: string;
    long_pct?: number;
    short_pct?: number;
    ratio?: number;
    period?: string;
    updated_at?: number;
    is_stale?: boolean;
  }>;
}

interface CbLsResponse {
  success?: boolean;
  now?: number;
  account?: CbLsBucket;
  top_account?: CbLsBucket;
  top_position?: CbLsBucket;
  position_all?: CbLsBucket;
  taker?: CbLsBucket;
  definitions?: Record<string, string>;
}

interface CbLiquidationsResponse {
  success?: boolean;
  now?: number;
  last_event_at?: number | null;
  last_event_age_s?: number | null;
  windows?: Record<
    string,
    {
      long_usd?: number | null;
      short_usd?: number | null;
      total_usd?: number | null;
      count?: number;
      long_pct?: number | null;
      max_order?: {
        exchange?: string;
        side?: string;
        price?: number;
        value_usd?: number;
        timestamp?: number;
      } | null;
    }
  >;
  by_exchange?: Record<
    string,
    Array<{
      exchange?: string;
      long_usd?: number;
      short_usd?: number;
      total_usd?: number;
      count?: number;
      share_pct?: number;
    }>
  >;
  coverage?: {
    collected_exchanges?: string[];
    unavailable?: Array<{ exchange?: string; reason?: string }>;
  };
  method?: { event?: string; binance_note?: string };
}

interface CbVolumeResponse {
  success?: boolean;
  now?: number;
  futures?: {
    total_usd?: number;
    by_exchange?: Array<{ exchange?: string; vol_usd?: number; share_pct?: number }>;
  };
  spot?: {
    total_usd?: number;
    by_exchange?: Array<{ exchange?: string; vol_usd?: number; share_pct?: number }>;
  };
  ratios?: {
    futures_to_spot?: number;
    oi_to_futures_volume?: number;
  };
}

function buildUnavailableMeta(source: string, reason: string): MarketDataMeta {
  return {
    status: 'UNAVAILABLE',
    source,
    timestamp: new Date().toISOString(),
    reason,
  };
}

function normalizeLsCategory(
  bucket: CbLsBucket | undefined,
  category: MarketDataLsCategory['category'],
  label: string,
  fallbackDef: string,
  defs?: Record<string, string>
): MarketDataLsCategory {
  const defKeyMap: Record<MarketDataLsCategory['category'], string> = {
    ALL_ACCOUNTS: 'account',
    TOP_ACCOUNTS: 'top_account',
    TOP_POSITIONS: 'top_position',
    ALL_POSITIONS: 'position_all',
    TAKER_FLOW: 'taker',
  };
  const definition = (defs && defs[defKeyMap[category]]) || fallbackDef;
  const rows = Array.isArray(bucket?.by_exchange)
    ? bucket!.by_exchange!
        .map((e) => ({
          exchange: String(e.exchange || 'unknown').toUpperCase(),
          symbol: String(e.symbol || ''),
          longPct: round(toFinite(e.long_pct) ?? 0, 2),
          shortPct: round(toFinite(e.short_pct) ?? 0, 2),
          ratio: round(toFinite(e.ratio) ?? 0, 4),
          period: String(e.period || '1h'),
          updatedAt: isoFromMs(e.updated_at),
          isStale: Boolean(e.is_stale),
        }))
        .filter((r) => r.longPct > 0 || r.shortPct > 0)
    : [];

  return {
    category,
    label,
    definition,
    longPct: toFinite(bucket?.long_pct),
    shortPct: toFinite(bucket?.short_pct),
    ratio: toFinite(bucket?.ratio),
    nExchanges: toFinite(bucket?.n_exchanges) ?? rows.length,
    byExchange: rows,
  };
}

function buildEstimatedLiquidationZones(params: {
  livePrice: number | null;
  high24h: number | null;
  low24h: number | null;
  totalOiUsd: number | null;
  fundingRate: number | null;
  nowIso: string;
}): MarketDataEstimatedLiquidationZones {
  const { livePrice, high24h, low24h, totalOiUsd, fundingRate, nowIso } = params;
  if (!livePrice || livePrice <= 0) {
    return {
      meta: buildUnavailableMeta('Analytical Estimate', 'Live price unavailable for zone calculation'),
      label: 'ESTIMATED LIQUIDATION ZONES',
      assumptions: 'Unavailable without live price.',
      zones: [],
    };
  }

  const tiers: Array<{ lev: EstimatedLiquidationZone['leverageTier']; mult: number; weight: number }> = [
    { lev: '100x', mult: 0.009, weight: 0.12 },
    { lev: '50x', mult: 0.0185, weight: 0.22 },
    { lev: '25x', mult: 0.038, weight: 0.28 },
    { lev: '20x', mult: 0.048, weight: 0.18 },
    { lev: '10x', mult: 0.095, weight: 0.12 },
    { lev: '5x', mult: 0.19, weight: 0.08 },
  ];

  const longBiasFactor = fundingRate !== null && fundingRate > 0.0001 ? 1.25 : fundingRate !== null && fundingRate < -0.0001 ? 0.8 : 1.0;
  const shortBiasFactor = fundingRate !== null && fundingRate < -0.0001 ? 1.25 : fundingRate !== null && fundingRate > 0.0001 ? 0.8 : 1.0;
  const decimals = livePrice >= 1000 ? 1 : livePrice >= 10 ? 2 : livePrice >= 0.1 ? 4 : 7;

  const zones: EstimatedLiquidationZone[] = [];
  for (const t of tiers) {
    const longPrice = round(livePrice * (1 - t.mult), decimals);
    const shortPrice = round(livePrice * (1 + t.mult), decimals);

    const nearLowSwing = low24h && Math.abs(longPrice - low24h) / livePrice < 0.012;
    const nearHighSwing = high24h && Math.abs(shortPrice - high24h) / livePrice < 0.012;

    const longIntensity = Math.min(100, Math.round(t.weight * 320 * longBiasFactor * (nearLowSwing ? 1.2 : 1)));
    const shortIntensity = Math.min(100, Math.round(t.weight * 320 * shortBiasFactor * (nearHighSwing ? 1.2 : 1)));

    zones.push({
      price: longPrice,
      side: 'LONG_LIQ_BELOW',
      leverageTier: t.lev,
      intensityScore: longIntensity,
      estimatedClusterUsd: totalOiUsd ? Math.round(totalOiUsd * t.weight * 0.06 * longBiasFactor) : null,
      distancePct: round(-t.mult * 100, 2),
      rationale: `${t.lev} long margin exhaustion band (~${(t.mult * 100).toFixed(1)}% below spot${nearLowSwing ? ', near 24h Low liquidity' : ''})`,
    });

    zones.push({
      price: shortPrice,
      side: 'SHORT_LIQ_ABOVE',
      leverageTier: t.lev,
      intensityScore: shortIntensity,
      estimatedClusterUsd: totalOiUsd ? Math.round(totalOiUsd * t.weight * 0.06 * shortBiasFactor) : null,
      distancePct: round(t.mult * 100, 2),
      rationale: `${t.lev} short margin exhaustion band (~${(t.mult * 100).toFixed(1)}% above spot${nearHighSwing ? ', near 24h High liquidity' : ''})`,
    });
  }

  zones.sort((a, b) => b.price - a.price);

  return {
    meta: {
      status: 'ESTIMATED',
      source: 'AH Model (Live Price + Real OI + Funding + 24h Range)',
      timestamp: nowIso,
      reason: 'Public APIs do not expose private trader liquidation prices; levels below are modeled from leverage distance tiers.',
    },
    label: 'ESTIMATED LIQUIDATION ZONES',
    assumptions:
      'Modeled using standard isolated-margin maintenance offsets (~0.9% for 100x up to ~19% for 5x) around live price, weighted by aggregate Open Interest, funding crowding bias, and proximity to 24h High/Low.',
    zones,
  };
}

function buildLiquidationHeatmap(params: {
  livePrice: number | null;
  high24h: number | null;
  low24h: number | null;
  estimatedZones: MarketDataEstimatedLiquidationZones;
  liquidations: MarketDataLiquidations;
  scopeLabel?: string;
  scaleFactor?: number;
  nowIso: string;
}): MarketDataLiquidationHeatmap {
  const { livePrice, high24h, low24h, estimatedZones, liquidations, nowIso } = params;
  const scaleFactor = params.scaleFactor ?? 1;
  const scopeLabel = params.scopeLabel || 'All-Exchange Aggregate (AH Model)';

  if (!livePrice || livePrice <= 0 || estimatedZones.zones.length === 0) {
    return {
      meta: buildUnavailableMeta('AH Model Heatmap', 'Live price unavailable for liquidation heatmap'),
      label: 'ESTIMATED LIQUIDATION HEATMAP',
      scopeLabel,
      assumptions: 'Unavailable without live price.',
      currentPrice: livePrice,
      high24h,
      low24h,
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
        realActivitySummary: 'Real liquidation activity unavailable.',
      },
    };
  }

  const decimals = livePrice >= 1000 ? 1 : livePrice >= 10 ? 2 : livePrice >= 0.1 ? 4 : 7;
  const maxOffsetPct = 20.5;
  const halfSteps = 40; // 40 bands below spot + 40 bands above spot = 80 continuous bands
  const stepPct = maxOffsetPct / halfSteps; // 0.5125% per band
  const minPrice = round(livePrice * (1 - maxOffsetPct / 100), decimals);
  const maxPrice = round(livePrice * (1 + maxOffsetPct / 100), decimals);
  const bandStepPrice = round((livePrice * stepPct) / 100, decimals);

  const scaledZones = estimatedZones.zones.map((z) => ({
    ...z,
    estimatedClusterUsd: z.estimatedClusterUsd !== null ? Math.round(z.estimatedClusterUsd * scaleFactor) : null,
  }));

  const shortZones = scaledZones.filter((z) => z.side === 'SHORT_LIQ_ABOVE');
  const longZones = scaledZones.filter((z) => z.side === 'LONG_LIQ_BELOW');

  // Pre-compute normalization denominator per zone so modeled OI mass stays conservative and faithful to AH Model
  const buildSideWeights = (zones: EstimatedLiquidationZone[], side: 'SHORT_LIQ_ABOVE' | 'LONG_LIQ_BELOW') => {
    const bandDescriptors: Array<{
      lowPct: number;
      highPct: number;
      midPct: number;
      priceLow: number;
      priceHigh: number;
      priceCenter: number;
    }> = [];

    for (let i = 0; i < halfSteps; i++) {
      const signedLo = side === 'SHORT_LIQ_ABOVE' ? i * stepPct : -(i + 1) * stepPct;
      const signedHi = side === 'SHORT_LIQ_ABOVE' ? (i + 1) * stepPct : -i * stepPct;
      const signedMid = (signedLo + signedHi) / 2;
      bandDescriptors.push({
        lowPct: signedLo,
        highPct: signedHi,
        midPct: signedMid,
        priceLow: round(livePrice * (1 + signedLo / 100), decimals),
        priceHigh: round(livePrice * (1 + signedHi / 100), decimals),
        priceCenter: round(livePrice * (1 + signedMid / 100), decimals),
      });
    }

    const zoneNorms = zones.map((z) => {
      const sigma = Math.max(0.45, Math.abs(z.distancePct) * 0.135);
      let rawSum = 0;
      let maxKernel = 0;
      const weights = bandDescriptors.map((b) => {
        const diff = b.midPct - z.distancePct;
        const w = Math.exp(-(diff * diff) / (2 * sigma * sigma));
        rawSum += w;
        if (w > maxKernel) maxKernel = w;
        return w;
      });
      return { zone: z, rawSum: Math.max(rawSum, 1e-9), maxKernel: Math.max(maxKernel, 1e-9), weights };
    });

    const out: LiquidationHeatmapBand[] = [];
    for (let i = 0; i < bandDescriptors.length; i++) {
      const b = bandDescriptors[i];
      let weightedIntensity = 0;
      let usdSum = 0;
      let hasUsd = false;
      let bestContrib = -1;
      let domZone: EstimatedLiquidationZone | null = null;
      const contributingTiers: string[] = [];

      for (const zn of zoneNorms) {
        const kNorm = zn.weights[i] / zn.maxKernel; // 0..1 peak at tier center
        const contribIntensity = zn.zone.intensityScore * kNorm;
        weightedIntensity = Math.max(weightedIntensity, contribIntensity);
        if (kNorm >= 0.42) {
          contributingTiers.push(zn.zone.leverageTier);
        }
        if (contribIntensity > bestContrib) {
          bestContrib = contribIntensity;
          domZone = zn.zone;
        }
        if (zn.zone.estimatedClusterUsd !== null) {
          hasUsd = true;
          usdSum += zn.zone.estimatedClusterUsd * (zn.weights[i] / zn.rawSum);
        }
      }

      const extremeRef = side === 'SHORT_LIQ_ABOVE' ? high24h : low24h;
      const near24hExtreme = Boolean(
        extremeRef && extremeRef > 0 && Math.abs(b.priceCenter - extremeRef) / livePrice <= 0.0085
      );
      if (near24hExtreme) {
        weightedIntensity = Math.min(100, weightedIntensity * 1.15 + 8);
      }

      const intensityScore = Math.min(100, Math.max(2, Math.round(weightedIntensity)));
      const dominantLeverage = domZone?.leverageTier ?? '25x';
      const uniqueTiers = Array.from(new Set(contributingTiers));
      const leverageLabel = uniqueTiers.length > 0 ? uniqueTiers.join(' / ') : dominantLeverage;

      out.push({
        priceCenter: b.priceCenter,
        priceLow: b.priceLow,
        priceHigh: b.priceHigh,
        side,
        dominantLeverage,
        leverageLabel,
        intensityScore,
        estimatedUsd: hasUsd ? Math.round(usdSum) : null,
        distancePct: round(b.midPct, 2),
        near24hExtreme,
        dataType: 'ESTIMATED',
        rationale: `${leverageLabel} ${side === 'SHORT_LIQ_ABOVE' ? 'short' : 'long'} modeled band (~${Math.abs(b.midPct).toFixed(2)}% ${side === 'SHORT_LIQ_ABOVE' ? 'above' : 'below'} spot${near24hExtreme ? ' · overlaps 24h extreme' : ''})`,
      });
    }
    return out;
  };

  const shortBands = buildSideWeights(shortZones, 'SHORT_LIQ_ABOVE');
  const longBands = buildSideWeights(longZones, 'LONG_LIQ_BELOW');
  const bands = [...shortBands, ...longBands].sort((a, b) => b.priceCenter - a.priceCenter);

  // Real liquidation orders kept strictly separated from modeled bands
  const markerCandidates: LiquidationHeatmapRealMarker[] = [];
  const seenKeys = new Set<string>();
  const addRealOrder = (o: { exchange: string; side: 'LONG' | 'SHORT'; price: number; valueUsd: number; timestamp: string }) => {
    if (!Number.isFinite(o.price) || o.price <= 0 || !Number.isFinite(o.valueUsd) || o.valueUsd <= 0) return;
    if (o.price < minPrice * 0.92 || o.price > maxPrice * 1.08) return;
    const key = `${o.exchange}:${o.side}:${Math.round(o.price * 100)}:${o.timestamp}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    markerCandidates.push({
      exchange: o.exchange,
      side: o.side,
      price: o.price,
      valueUsd: o.valueUsd,
      timestamp: o.timestamp,
      distancePct: round(((o.price - livePrice) / livePrice) * 100, 2),
      dataType: 'REAL_FORCE_ORDER',
    });
  };

  for (const ord of liquidations.recentOrders) addRealOrder(ord);
  for (const w of ['1h', '4h', '12h', '24h'] as const) {
    const mo = liquidations.windows[w]?.maxOrder;
    if (mo) addRealOrder(mo);
  }

  const toCluster = (z: EstimatedLiquidationZone | undefined): LiquidationHeatmapClusterSummary | null =>
    z
      ? {
          price: z.price,
          leverageTier: z.leverageTier,
          intensityScore: z.intensityScore,
          estimatedUsd: z.estimatedClusterUsd,
          distancePct: z.distancePct,
        }
      : null;

  const shortNear = [...shortZones]
    .filter((z) => z.distancePct <= 6.0)
    .sort((a, b) => b.intensityScore - a.intensityScore || a.distancePct - b.distancePct)[0] ?? shortZones[0];
  const shortStrongest = [...shortZones].sort(
    (a, b) => b.intensityScore - a.intensityScore || (b.estimatedClusterUsd ?? 0) - (a.estimatedClusterUsd ?? 0)
  )[0];
  const longNear = [...longZones]
    .filter((z) => Math.abs(z.distancePct) <= 6.0)
    .sort((a, b) => b.intensityScore - a.intensityScore || Math.abs(a.distancePct) - Math.abs(b.distancePct))[0] ?? longZones[0];
  const longStrongest = [...longZones].sort(
    (a, b) => b.intensityScore - a.intensityScore || (b.estimatedClusterUsd ?? 0) - (a.estimatedClusterUsd ?? 0)
  )[0];

  const short10Mass = shortZones
    .filter((z) => z.distancePct <= 10.5)
    .reduce((s, z) => s + (z.estimatedClusterUsd ?? z.intensityScore * 1_000_000), 0);
  const long10Mass = longZones
    .filter((z) => Math.abs(z.distancePct) <= 10.5)
    .reduce((s, z) => s + (z.estimatedClusterUsd ?? z.intensityScore * 1_000_000), 0);

  let asymmetry: MarketDataLiquidationHeatmap['summary']['asymmetry'] = 'BALANCED';
  if (short10Mass > long10Mass * 1.1) asymmetry = 'UPSIDE_SHORT_HEAVY';
  else if (long10Mass > short10Mass * 1.1) asymmetry = 'DOWNSIDE_LONG_HEAVY';

  const win1h = liquidations.windows['1h'];
  const win24h = liquidations.windows['24h'];
  const fmtCompact = (n: number | null | undefined) =>
    n === null || n === undefined ? 'N/A' : n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : `$${Math.round(n).toLocaleString()}`;
  const realActivitySummary =
    liquidations.meta.status === 'UNAVAILABLE'
      ? 'Real exchange liquidation stream unavailable.'
      : `1h Real Liqs: Long ${fmtCompact(win1h.longUsd)} / Short ${fmtCompact(win1h.shortUsd)} (${win1h.count} fills) | 24h: ${fmtCompact(win24h.totalUsd)} (${markerCandidates.length} priced events plotted)`;

  return {
    meta: {
      status: 'ESTIMATED',
      source: 'AH Model Heatmap (Live Price + Real OI + Funding + 24h Range) + Separate Real Force Orders',
      timestamp: nowIso,
      reason: 'Horizontal heatmap bands show analytical leverage-tier estimates; real exchange force-order fills are plotted separately.',
    },
    label: 'ESTIMATED LIQUIDATION HEATMAP',
    scopeLabel,
    assumptions:
      'ESTIMATED LIQUIDATION ZONES: Computed analytically by distributing AH Model leverage tiers (100x/50x/25x/20x/10x/5x) across price bands weighted by real OI, funding crowding, and 24h High/Low extremes. These are analytical risk estimates, NOT confirmed resting liquidation orders.',
    currentPrice: livePrice,
    high24h,
    low24h,
    minPrice,
    maxPrice,
    bandStepPrice,
    bands,
    realMarkers: markerCandidates,
    summary: {
      nearestShortCluster: toCluster(shortNear),
      strongestShortCluster: toCluster(shortStrongest),
      nearestLongCluster: toCluster(longNear),
      strongestLongCluster: toCluster(longStrongest),
      asymmetry,
      realActivitySummary,
    },
  };
}

function buildAiContext(bundle: Omit<MarketDataBundle, 'aiContext' | 'supportedCoins' | 'availableExchanges'>): MarketDataAiContext {
  const nowIso = new Date().toISOString();
  if (!bundle.isCryptoDerivativesSupported) {
    return {
      available: false,
      status: 'UNAVAILABLE',
      coin: null,
      symbol: bundle.symbol,
      timestamp: nowIso,
      sentiment: 'UNAVAILABLE',
      verdictLabel: 'UNAVAILABLE',
      sentimentReason: `Crypto derivatives metrics are not applicable to ${bundle.symbol} (Spot FX/Metal/Index).`,
      scoreBias: 0,
      confirmations: [],
      bullishConfirmations: [],
      bearishConfirmations: [],
      conflicts: [],
      limitations: [`${bundle.symbol} uses spot/CFD feeds; Open Interest, Perp Funding, L/S Ratios & Liquidations are unavailable.`],
      compactSummary: `Market Data (Derivatives): UNAVAILABLE for ${bundle.symbol} (non-crypto instrument).`,
      coverage: {
        oiExchanges: 0,
        fundingExchanges: 0,
        liquidityVenues: 0,
        liquidationExchanges: 0,
        summary: `0 derivatives venues (${bundle.symbol} is a Spot FX/Metal/Index asset)`,
      },
      freshness: {
        status: 'UNAVAILABLE',
        updatedAt: nowIso,
        ageSec: null,
        staleFeeds: [],
        unavailableFeeds: ['Open Interest', 'Funding Rate', 'Long/Short Ratio', 'Order Book', 'Liquidations', 'Volume & CVD'],
      },
      exchangePositioningNote: `Not applicable for non-crypto instrument ${bundle.symbol}.`,
      metricFacts: [],
      metrics: {
        totalOiUsd: null,
        oiChange1hPct: null,
        oiChange4hPct: null,
        oiChange24hPct: null,
        fundingOiWeighted8h: null,
        accountLongPct: null,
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
  }

  const fmtUsd = (n: number | null | undefined) =>
    n === null || n === undefined
      ? 'UNAVAILABLE'
      : n >= 1e9
      ? `$${(n / 1e9).toFixed(2)}B`
      : n >= 1e6
      ? `$${(n / 1e6).toFixed(2)}M`
      : `$${Math.round(n).toLocaleString()}`;

  const confirmations: string[] = [];
  const bullishConfirmations: string[] = [];
  const bearishConfirmations: string[] = [];
  const conflicts: string[] = [];
  const limitations: string[] = [];
  const staleFeeds: string[] = [];
  const unavailableFeeds: string[] = [];
  let bullPts = 0;
  let bearPts = 0;

  const oiChg1h = bundle.openInterest.change1hPct;
  const oiChg4h = bundle.openInterest.change4hPct;
  const oiChg24h = bundle.openInterest.change24hPct;
  const priceChg = bundle.overview.change24hPct;
  const fund8h = bundle.funding.oiWeighted8h;
  const acctLong = bundle.longShort.accounts.longPct;
  const topPosLong = bundle.longShort.topPositions.longPct;
  const obImb = bundle.liquidity.imbalancePct;
  const liq1h = bundle.liquidations.windows['1h'];
  const liq24h = bundle.liquidations.windows['24h'];
  const cvdSlope = bundle.volumeCvd.cvdSlope;
  const volImb = bundle.volumeCvd.volumeImbalancePct;

  const oiFresh = bundle.openInterest.meta.status === 'LIVE';
  const fundingFresh = bundle.funding.meta.status === 'LIVE';
  const lsFresh = bundle.longShort.meta.status === 'LIVE';
  const liqBookFresh = bundle.liquidity.meta.status === 'LIVE';
  const liqsFresh = bundle.liquidations.meta.status === 'LIVE';
  const volFresh = bundle.volumeCvd.meta.status === 'LIVE';
  const cvdFresh = bundle.volumeCvd.cvdMeta.status === 'LIVE';

  if (bundle.openInterest.meta.status === 'STALE') {
    staleFeeds.push('Open Interest');
    limitations.push('Open Interest feed is partially stale (excluded from directional confirmation).');
  } else if (!oiFresh) {
    unavailableFeeds.push('Open Interest');
    limitations.push('Open Interest data unavailable.');
  }

  if (bundle.liquidity.meta.status === 'STALE') {
    staleFeeds.push('Order Book');
    limitations.push('Order book liquidity depth is stale (excluded from confirmation).');
  } else if (!liqBookFresh) {
    unavailableFeeds.push('Order Book');
    limitations.push('Order book liquidity depth unavailable.');
  }

  if (bundle.funding.meta.status === 'STALE') {
    staleFeeds.push('Funding Rate');
    limitations.push('Funding rate feed is stale (excluded from confirmation).');
  } else if (!fundingFresh) {
    unavailableFeeds.push('Funding Rate');
    limitations.push('Funding rate unavailable.');
  }

  if (bundle.longShort.meta.status === 'STALE') {
    staleFeeds.push('Long/Short Ratio');
    limitations.push('Long/Short positioning feed is stale (excluded from confirmation).');
  } else if (!lsFresh) {
    unavailableFeeds.push('Long/Short Ratio');
    limitations.push('Long/Short positioning unavailable.');
  }

  if (bundle.liquidations.meta.status === 'STALE') {
    staleFeeds.push('Liquidations');
    limitations.push('Real-time liquidation stream is stale (excluded from confirmation).');
  } else if (!liqsFresh) {
    unavailableFeeds.push('Liquidations');
    limitations.push('Real-time liquidation feed unavailable.');
  }

  if (bundle.volumeCvd.cvdMeta.status === 'STALE') {
    staleFeeds.push('Taker CVD');
    limitations.push('Real taker CVD feed is stale.');
  } else if (!cvdFresh) {
    unavailableFeeds.push('Taker CVD');
    limitations.push('Real taker CVD unavailable for this symbol.');
  }

  // 1. OI + Price interaction (LIVE only)
  if (oiFresh && oiChg24h !== null && priceChg !== null) {
    if (priceChg > 0.5 && oiChg24h > 1.5) {
      bullPts += 4;
      const msg = `Rising Price (+${priceChg.toFixed(2)}%) + Rising OI (+${oiChg24h.toFixed(2)}%, Total ${fmtUsd(bundle.openInterest.totalUsd)}) signals fresh long buildup`;
      confirmations.push(msg);
      bullishConfirmations.push(msg);
    } else if (priceChg < -0.5 && oiChg24h > 1.5) {
      bearPts += 4;
      const msg = `Falling Price (${priceChg.toFixed(2)}%) + Rising OI (+${oiChg24h.toFixed(2)}%, Total ${fmtUsd(bundle.openInterest.totalUsd)}) signals fresh short buildup`;
      confirmations.push(msg);
      bearishConfirmations.push(msg);
    } else if (priceChg > 0.5 && oiChg24h < -1.5) {
      conflicts.push(`Price up (+${priceChg.toFixed(2)}%) while OI drops (${oiChg24h.toFixed(2)}%) — short-covering bounce rather than new leveraged inflow`);
    } else if (priceChg < -0.5 && oiChg24h < -1.5) {
      conflicts.push(`Price down (${priceChg.toFixed(2)}%) while OI drops (${oiChg24h.toFixed(2)}%) — long deleveraging / flush`);
    }
  }

  // 2. Funding rate crowding vs healthy carry (LIVE only — never a blind solo contrarian trigger)
  if (fundingFresh && fund8h !== null) {
    const pct = fund8h * 100;
    if (pct >= 0.035) {
      conflicts.push(`Elevated positive funding (${pct.toFixed(4)}%/8h) warns of crowded longs & long-squeeze sensitivity`);
      bearPts += 2;
    } else if (pct <= -0.025) {
      conflicts.push(`Deep negative funding (${pct.toFixed(4)}%/8h) warns of crowded shorts & short-squeeze sensitivity`);
      bullPts += 2;
    } else if (pct > 0.002) {
      bullPts += 1;
      bullishConfirmations.push(`Healthy positive OI-weighted funding (${pct.toFixed(4)}%/8h) without extreme crowding`);
    } else if (pct < -0.002) {
      bearPts += 1;
      bearishConfirmations.push(`Mildly negative OI-weighted funding (${pct.toFixed(4)}%/8h) leaning bearish`);
    }
  }

  // 3. Account vs Top Position divergence (Smart money vs Retail accounts, LIVE only)
  if (lsFresh && acctLong !== null && topPosLong !== null) {
    if (acctLong >= 66 && topPosLong < 50) {
      conflicts.push(`Retail Accounts heavily long (${acctLong.toFixed(1)}%) while Top Trader Positions lean short (${(100 - topPosLong).toFixed(1)}%) — positioning divergence`);
      bearPts += 3;
    } else if (topPosLong >= 56 && acctLong < 52) {
      bullPts += 3;
      const msg = `Top Trader Positions net long (${topPosLong.toFixed(1)}%) without retail account over-crowding (${acctLong.toFixed(1)}%)`;
      confirmations.push(msg);
      bullishConfirmations.push(msg);
    } else if (topPosLong >= 58) {
      bullPts += 2;
      const msg = `Top Trader Positions net long (${topPosLong.toFixed(1)}%)`;
      confirmations.push(msg);
      bullishConfirmations.push(msg);
    } else if (topPosLong <= 42) {
      bearPts += 2;
      const msg = `Top Trader Positions net short (${(100 - topPosLong).toFixed(1)}%)`;
      confirmations.push(msg);
      bearishConfirmations.push(msg);
    }
  }

  // 4. Order Book Imbalance (LIVE only)
  if (liqBookFresh && obImb !== null) {
    if (obImb >= 8) {
      bullPts += 3;
      const msg = `Order book bid liquidity dominant (+${obImb.toFixed(1)}% imbalance, Bid ${fmtUsd(bundle.liquidity.totalBidUsd)} vs Ask ${fmtUsd(bundle.liquidity.totalAskUsd)})`;
      confirmations.push(msg);
      bullishConfirmations.push(msg);
    } else if (obImb <= -8) {
      bearPts += 3;
      const msg = `Order book ask liquidity heavier (${obImb.toFixed(1)}% imbalance, Ask ${fmtUsd(bundle.liquidity.totalAskUsd)} vs Bid ${fmtUsd(bundle.liquidity.totalBidUsd)})`;
      confirmations.push(msg);
      bearishConfirmations.push(msg);
    }
  }

  // 5. CVD & Taker Flow (LIVE only)
  if (cvdFresh) {
    if (cvdSlope === 'ACCUMULATING') {
      bullPts += 4;
      const msg = `Real Taker CVD accumulating (${volImb !== null ? `${volImb >= 0 ? '+' : ''}${volImb.toFixed(1)}% buy imbalance` : 'net taker buyers'})`;
      confirmations.push(msg);
      bullishConfirmations.push(msg);
    } else if (cvdSlope === 'DISTRIBUTING') {
      bearPts += 4;
      const msg = `Real Taker CVD distributing (${volImb !== null ? `${volImb.toFixed(1)}% sell imbalance` : 'net taker sellers'})`;
      confirmations.push(msg);
      bearishConfirmations.push(msg);
    }
  }

  // 6. Real Liquidations flush context (LIVE only)
  if (liqsFresh && liq1h.totalUsd && liq1h.totalUsd > 100_000 && liq1h.longPct !== null) {
    if (liq1h.longPct >= 75) {
      conflicts.push(`Heavy 1h forced long liquidations (${fmtUsd(liq1h.longUsd)}, ${liq1h.longPct.toFixed(0)}% of 1h liqs)`);
    } else if (liq1h.longPct <= 25) {
      const msg = `1h forced short-squeeze liquidations dominant (${fmtUsd(liq1h.shortUsd)}, ${(100 - liq1h.longPct).toFixed(0)}% shorts)`;
      confirmations.push(msg);
      bullishConfirmations.push(msg);
    }
  }

  const net = bullPts - bearPts;
  let sentiment: MarketDataAiContext['sentiment'] = 'NEUTRAL';
  if (bullPts >= 4 && bearPts >= 4 && Math.abs(net) <= 2) {
    sentiment = 'CONFLICTED';
  } else if (net >= 3) {
    sentiment = 'BULLISH';
  } else if (net <= -3) {
    sentiment = 'BEARISH';
  }

  const scoreBias = Math.max(-15, Math.min(15, net));
  const status: MarketDataStatus =
    bundle.openInterest.meta.status === 'STALE' || bundle.liquidity.meta.status === 'STALE'
      ? 'STALE'
      : bundle.openInterest.meta.status === 'LIVE' || bundle.funding.meta.status === 'LIVE'
      ? 'LIVE'
      : 'UNAVAILABLE';

  const verdictLabel: MarketDataAiContext['verdictLabel'] =
    status === 'UNAVAILABLE'
      ? 'UNAVAILABLE'
      : sentiment === 'CONFLICTED'
      ? 'MIXED'
      : sentiment;

  const liqMap = bundle.liquidationHeatmap;
  const hmSummary = liqMap?.summary;
  const liqMapBias: NonNullable<MarketDataAiContext['liquidationMap']>['positioningBias'] =
    !hmSummary || hmSummary.asymmetry === 'UNAVAILABLE'
      ? 'UNAVAILABLE'
      : hmSummary.asymmetry === 'UPSIDE_SHORT_HEAVY'
      ? 'UPSIDE_LIQUIDITY_MAGNET'
      : hmSummary.asymmetry === 'DOWNSIDE_LONG_HEAVY'
      ? 'DOWNSIDE_LIQUIDITY_MAGNET'
      : 'BALANCED';

  if (hmSummary && hmSummary.asymmetry !== 'UNAVAILABLE') {
    const nShort = hmSummary.nearestShortCluster;
    const nLong = hmSummary.nearestLongCluster;
    if (hmSummary.asymmetry === 'UPSIDE_SHORT_HEAVY' && nShort) {
      const note = `Est. Liquidation Map shows heavier upside short cluster (~${nShort.leverageTier} est. ${fmtUsd(nShort.estimatedUsd)} near $${nShort.price}, +${nShort.distancePct}%)`;
      confirmations.push(note);
      bullishConfirmations.push(note);
    } else if (hmSummary.asymmetry === 'DOWNSIDE_LONG_HEAVY' && nLong) {
      const note = `Est. Liquidation Map shows heavier downside long cluster (~${nLong.leverageTier} est. ${fmtUsd(nLong.estimatedUsd)} near $${nLong.price}, ${nLong.distancePct}%)`;
      conflicts.push(note);
      bearishConfirmations.push(note);
    }
  }

  const liquidationMapCtx: MarketDataAiContext['liquidationMap'] = {
    status: liqMap?.meta.status ?? 'UNAVAILABLE',
    nearestShortTarget: hmSummary?.nearestShortCluster ?? null,
    strongestShortCluster: hmSummary?.strongestShortCluster ?? null,
    nearestLongTarget: hmSummary?.nearestLongCluster ?? null,
    strongestLongCluster: hmSummary?.strongestLongCluster ?? null,
    asymmetry: hmSummary?.asymmetry ?? 'UNAVAILABLE',
    realLiqActivity: hmSummary?.realActivitySummary ?? 'Unavailable',
    positioningBias: liqMapBias,
    note: 'Analytical leverage-tier estimate (Live Price + OI + Funding + 24h Range) — NOT confirmed resting liquidation orders.',
  };

  const sentimentReason =
    confirmations[0] ||
    conflicts[0] ||
    `Balanced derivatives positioning (Funding ${fund8h !== null ? `${(fund8h * 100).toFixed(4)}%` : 'N/A'}, OB Imb ${obImb !== null ? `${obImb.toFixed(1)}%` : 'N/A'})`;

  // Exchange-wise positioning highlight
  const topOiEx = bundle.openInterest.byExchange[0];
  const topFutVolEx = bundle.volumeCvd.futuresByExchange[0];
  const exchangePositioningParts: string[] = [];
  if (topOiEx) exchangePositioningParts.push(`OI Leader: ${topOiEx.exchange} (${topOiEx.sharePct.toFixed(1)}%, ${fmtUsd(topOiEx.oiUsd)})`);
  if (topFutVolEx) exchangePositioningParts.push(`Fut Vol Leader: ${topFutVolEx.exchange} (${topFutVolEx.sharePct.toFixed(1)}%)`);
  if (bundle.funding.highestPositive && bundle.funding.lowestNegative) {
    exchangePositioningParts.push(
      `Funding Spread: High ${bundle.funding.highestPositive.exchange} ${(bundle.funding.highestPositive.rate8h * 100).toFixed(4)}% vs Low ${bundle.funding.lowestNegative.exchange} ${(bundle.funding.lowestNegative.rate8h * 100).toFixed(4)}%`
    );
  }
  const exchangePositioningNote = exchangePositioningParts.join(' · ') || 'Exchange breakdown unavailable';

  const ages = [
    bundle.openInterest.meta.ageSec,
    bundle.funding.meta.ageSec,
    bundle.liquidations.meta.ageSec,
  ].filter((a): a is number => typeof a === 'number' && Number.isFinite(a));
  const freshnessAgeSec = ages.length > 0 ? Math.round(Math.max(...ages)) : 0;

  const coverage = {
    oiExchanges: bundle.openInterest.nExchanges,
    fundingExchanges: bundle.funding.nExchanges,
    liquidityVenues: bundle.liquidity.venues.length,
    liquidationExchanges: bundle.liquidations.collectedExchanges.length,
    summary: `${bundle.openInterest.nExchanges} OI Ex · ${bundle.funding.nExchanges} Funding Ex · ${bundle.liquidity.venues.length} Book Venues · ${bundle.liquidations.collectedExchanges.length} Liq Feeds`,
  };

  const metricFacts: MarketDataMetricFact[] = [
    {
      key: 'OPEN_INTEREST',
      label: 'Open Interest & Changes',
      valueText:
        bundle.openInterest.totalUsd !== null
          ? `${fmtUsd(bundle.openInterest.totalUsd)} (1h ${oiChg1h !== null ? `${oiChg1h >= 0 ? '+' : ''}${oiChg1h.toFixed(2)}%` : '—'} / 4h ${oiChg4h !== null ? `${oiChg4h >= 0 ? '+' : ''}${oiChg4h.toFixed(2)}%` : '—'} / 24h ${oiChg24h !== null ? `${oiChg24h >= 0 ? '+' : ''}${oiChg24h.toFixed(2)}%` : '—'})`
          : 'UNAVAILABLE',
      source: bundle.openInterest.meta.source,
      status: bundle.openInterest.meta.status,
      factType: oiFresh ? 'CONFIRMED_FACT' : bundle.openInterest.meta.status === 'STALE' ? 'ANALYTICAL' : 'UNAVAILABLE',
    },
    {
      key: 'FUNDING_RATE',
      label: 'Funding Rate (8h OI-Wtd)',
      valueText:
        fund8h !== null
          ? `${(fund8h * 100).toFixed(4)}%/8h (${bundle.funding.aprPct !== null ? `${bundle.funding.aprPct.toFixed(1)}% APR` : '—'}) · ${bundle.funding.imbalanceSide.replace('_', ' ')}`
          : 'UNAVAILABLE',
      source: bundle.funding.meta.source,
      status: bundle.funding.meta.status,
      factType: fundingFresh ? 'CONFIRMED_FACT' : 'UNAVAILABLE',
    },
    {
      key: 'LONG_SHORT_RATIO',
      label: 'Retail Accounts vs Top Positions',
      valueText:
        acctLong !== null || topPosLong !== null
          ? `Accounts ${acctLong !== null ? `${acctLong.toFixed(1)}%L` : '—'} vs TopPos ${topPosLong !== null ? `${topPosLong.toFixed(1)}%L` : '—'}`
          : 'UNAVAILABLE',
      source: bundle.longShort.meta.source,
      status: bundle.longShort.meta.status,
      factType: lsFresh ? 'CONFIRMED_FACT' : 'UNAVAILABLE',
    },
    {
      key: 'ORDER_BOOK',
      label: 'Order Book Liquidity Snapshot',
      valueText:
        obImb !== null
          ? `Imb ${obImb >= 0 ? '+' : ''}${obImb.toFixed(2)}% (${bundle.liquidity.pressure.replace('_', ' ')}) · Bid ${fmtUsd(bundle.liquidity.totalBidUsd)} / Ask ${fmtUsd(bundle.liquidity.totalAskUsd)}`
          : 'UNAVAILABLE',
      source: bundle.liquidity.meta.source,
      status: bundle.liquidity.meta.status,
      factType: liqBookFresh ? 'CONFIRMED_FACT' : 'UNAVAILABLE',
    },
    {
      key: 'REAL_LIQUIDATIONS',
      label: 'Real Exchange Liquidations',
      valueText:
        liq1h.totalUsd !== null || liq24h.totalUsd !== null
          ? `1h L ${fmtUsd(liq1h.longUsd)} / S ${fmtUsd(liq1h.shortUsd)} · 24h Total ${fmtUsd(liq24h.totalUsd)}`
          : 'UNAVAILABLE',
      source: bundle.liquidations.meta.source,
      status: bundle.liquidations.meta.status,
      factType: liqsFresh ? 'CONFIRMED_FACT' : 'UNAVAILABLE',
    },
    {
      key: 'EST_LIQUIDATION_MAP',
      label: 'Estimated Liquidation Map',
      valueText:
        hmSummary?.nearestShortCluster || hmSummary?.nearestLongCluster
          ? `ShortAbove ${hmSummary.nearestShortCluster ? `$${hmSummary.nearestShortCluster.price} (${hmSummary.nearestShortCluster.leverageTier})` : '—'} · LongBelow ${hmSummary.nearestLongCluster ? `$${hmSummary.nearestLongCluster.price} (${hmSummary.nearestLongCluster.leverageTier})` : '—'}`
          : 'UNAVAILABLE',
      source: liqMap?.meta.source || 'AH Model',
      status: liqMap?.meta.status || 'UNAVAILABLE',
      factType: liqMap?.meta.status === 'ESTIMATED' ? 'ESTIMATED' : 'UNAVAILABLE',
    },
    {
      key: 'VOLUME_CVD',
      label: 'Volume & Real Taker CVD',
      valueText:
        volFresh || cvdFresh
          ? `Fut24h ${fmtUsd(bundle.volumeCvd.futures24hUsd)} · Spot ${fmtUsd(bundle.volumeCvd.spot24hUsd)} · CVD ${cvdSlope} (${volImb !== null ? `${volImb >= 0 ? '+' : ''}${volImb.toFixed(1)}%` : '—'})`
          : 'UNAVAILABLE',
      source: cvdFresh ? bundle.volumeCvd.cvdMeta.source : bundle.volumeCvd.meta.source,
      status: cvdFresh ? bundle.volumeCvd.cvdMeta.status : bundle.volumeCvd.meta.status,
      factType: cvdFresh || volFresh ? 'CONFIRMED_FACT' : 'UNAVAILABLE',
    },
  ];

  const compactSummary = [
    `Coin: ${bundle.coin} | Status: ${status} | Verdict: ${verdictLabel} (${sentimentReason})`,
    `Coverage: ${coverage.summary} | Exchange Positioning: ${exchangePositioningNote}`,
    `Open Interest: Total=${fmtUsd(bundle.openInterest.totalUsd)} (SingleAdj=${fmtUsd(bundle.openInterest.totalSingleAdjustedUsd)}) | Chg 1h=${oiChg1h !== null ? `${oiChg1h.toFixed(2)}%` : 'N/A'}, 4h=${oiChg4h !== null ? `${oiChg4h.toFixed(2)}%` : 'N/A'}, 24h=${oiChg24h !== null ? `${oiChg24h.toFixed(2)}%` : 'N/A'} | Perp=${fmtUsd(bundle.openInterest.perpetualUsd)} vs Delivery/CME=${fmtUsd(bundle.openInterest.deliveryUsd)}`,
    `Funding (8h): OI-Weighted=${fund8h !== null ? `${(fund8h * 100).toFixed(4)}%` : 'UNAVAILABLE'} (${bundle.funding.aprPct !== null ? `${bundle.funding.aprPct.toFixed(2)}% APR` : 'N/A'}) | Side=${bundle.funding.imbalanceSide}`,
    `Long/Short: Accounts=${acctLong !== null ? `${acctLong.toFixed(1)}%L/${(100 - acctLong).toFixed(1)}%S (Ratio ${bundle.longShort.accounts.ratio})` : 'UNAVAILABLE'} | TopPositions=${topPosLong !== null ? `${topPosLong.toFixed(1)}%L/${(100 - topPosLong).toFixed(1)}%S (Ratio ${bundle.longShort.topPositions.ratio})` : 'UNAVAILABLE'} | TakerFlow=${bundle.longShort.takerFlow.longPct !== null ? `${bundle.longShort.takerFlow.longPct.toFixed(1)}% Buy` : 'UNAVAILABLE'}`,
    `Order Book Liquidity (${bundle.liquidity.kindLabel}): Bid=${fmtUsd(bundle.liquidity.totalBidUsd)} vs Ask=${fmtUsd(bundle.liquidity.totalAskUsd)} | Imbalance=${obImb !== null ? `${obImb >= 0 ? '+' : ''}${obImb.toFixed(2)}%` : 'UNAVAILABLE'} (${bundle.liquidity.pressure}) | BestSpread=${bundle.liquidity.bestSpreadBps !== null ? `${bundle.liquidity.bestSpreadBps.toFixed(3)} bps` : 'N/A'}`,
    `Real Liquidations: 1h L=${fmtUsd(liq1h.longUsd)} / S=${fmtUsd(liq1h.shortUsd)} | 24h L=${fmtUsd(liq24h.longUsd)} / S=${fmtUsd(liq24h.shortUsd)}`,
    `Est. Liquidation Map (ANALYTICAL ESTIMATE ONLY): ShortClusterAbove=${hmSummary?.nearestShortCluster ? `$${hmSummary.nearestShortCluster.price} (${hmSummary.nearestShortCluster.leverageTier}, +${hmSummary.nearestShortCluster.distancePct}%, est ${fmtUsd(hmSummary.nearestShortCluster.estimatedUsd)})` : 'N/A'} | StrongestShort=$${hmSummary?.strongestShortCluster?.price ?? 'N/A'} | LongClusterBelow=${hmSummary?.nearestLongCluster ? `$${hmSummary.nearestLongCluster.price} (${hmSummary.nearestLongCluster.leverageTier}, ${hmSummary.nearestLongCluster.distancePct}%, est ${fmtUsd(hmSummary.nearestLongCluster.estimatedUsd)})` : 'N/A'} | StrongestLong=$${hmSummary?.strongestLongCluster?.price ?? 'N/A'} | Asymmetry=${hmSummary?.asymmetry ?? 'UNAVAILABLE'}`,
    `Volume & Real CVD: Fut24h=${fmtUsd(bundle.volumeCvd.futures24hUsd)} | Spot24h=${fmtUsd(bundle.volumeCvd.spot24hUsd)} | Fut/Spot=${bundle.volumeCvd.futuresToSpotRatio ?? 'N/A'} | CVD=${cvdSlope} (VolImb=${volImb !== null ? `${volImb >= 0 ? '+' : ''}${volImb.toFixed(2)}%` : 'N/A'})`,
    limitations.length > 0 ? `Limitations: ${limitations.join(' ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    available: status !== 'UNAVAILABLE',
    status,
    coin: bundle.coin,
    symbol: bundle.symbol,
    timestamp: nowIso,
    sentiment,
    verdictLabel,
    sentimentReason,
    scoreBias,
    confirmations,
    bullishConfirmations,
    bearishConfirmations,
    conflicts,
    limitations,
    compactSummary,
    coverage,
    freshness: {
      status,
      updatedAt: bundle.overview.meta.timestamp || nowIso,
      ageSec: freshnessAgeSec,
      staleFeeds,
      unavailableFeeds,
    },
    exchangePositioningNote,
    metricFacts,
    liquidationMap: liquidationMapCtx,
    metrics: {
      totalOiUsd: bundle.openInterest.totalUsd,
      oiChange1hPct: bundle.openInterest.change1hPct,
      oiChange4hPct: bundle.openInterest.change4hPct,
      oiChange24hPct: bundle.openInterest.change24hPct,
      fundingOiWeighted8h: fund8h,
      accountLongPct: acctLong,
      topPositionLongPct: topPosLong,
      orderbookImbalancePct: obImb,
      liq1hLongUsd: liq1h.longUsd,
      liq1hShortUsd: liq1h.shortUsd,
      liq24hLongUsd: liq24h.longUsd,
      liq24hShortUsd: liq24h.shortUsd,
      cvdSlope,
      volumeImbalancePct: volImb,
      futuresToSpotRatio: bundle.volumeCvd.futuresToSpotRatio,
    },
  };
}

function createNonCryptoBundle(symbol: string, interval: string, quote: Awaited<ReturnType<typeof getMarketQuote>> | null): MarketDataBundle {
  const nowIso = new Date().toISOString();
  const reason = `Crypto derivatives & exchange order-book telemetry applies to crypto futures/spot assets. ${symbol} is a Spot FX / Metal / Cash Index instrument.`;
  const emptyLs = (
    category: MarketDataLsCategory['category'],
    label: string,
    definition: string
  ): MarketDataLsCategory => ({
    category,
    label,
    definition,
    longPct: null,
    shortPct: null,
    ratio: null,
    nExchanges: 0,
    byExchange: [],
  });

  const emptyLiqWin = (w: '1h' | '4h' | '12h' | '24h') => ({
    window: w,
    longUsd: null,
    shortUsd: null,
    totalUsd: null,
    count: 0,
    longPct: null,
    maxOrder: null,
  });

  const baseBundle: Omit<MarketDataBundle, 'aiContext' | 'supportedCoins' | 'availableExchanges'> = {
    symbol,
    coin: null,
    isCryptoDerivativesSupported: false,
    interval,
    contractFilter: 'ALL',
    exchangeFilter: 'ALL',
    overview: {
      meta: {
        status: quote && quote.price > 0 ? 'LIVE' : 'UNAVAILABLE',
        source: quote?.source || 'Spot Feed',
        timestamp: quote?.timestamp || nowIso,
        reason,
      },
      price: quote && quote.price > 0 ? quote.price : null,
      change24hPct: quote ? quote.change24hPct : null,
      high24h: quote && quote.high24h > 0 ? quote.high24h : null,
      low24h: quote && quote.low24h > 0 ? quote.low24h : null,
      futuresVol24hUsd: null,
      spotVol24hUsd: null,
      totalOiUsd: null,
      oiChange24hPct: null,
      fundingOiWeighted8h: null,
      accountLongShortRatio: null,
      topPositionLongShortRatio: null,
      liq24hTotalUsd: null,
      liquidityCondition: 'UNAVAILABLE (Spot FX/Metal/Index)',
      sentiment: 'UNAVAILABLE',
      sentimentSummary: reason,
    },
    openInterest: {
      meta: buildUnavailableMeta('CoinBoss / Exchanges', reason),
      totalUsd: null,
      totalSingleAdjustedUsd: null,
      doubleSidedExchanges: [],
      doubleSidedOiUsd: null,
      nExchanges: 0,
      nContracts: 0,
      perpetualUsd: null,
      deliveryUsd: null,
      linearUsd: null,
      inverseUsd: null,
      change1hPct: null,
      change4hPct: null,
      change24hPct: null,
      methodNote: reason,
      byExchange: [],
      history: [],
    },
    liquidity: {
      meta: buildUnavailableMeta('CoinBoss / L2 Books', reason),
      kindLabel: 'UNAVAILABLE',
      totalBidUsd: null,
      totalAskUsd: null,
      perpBidUsd: null,
      perpAskUsd: null,
      spotBidUsd: null,
      spotAskUsd: null,
      imbalancePct: null,
      pressure: 'UNAVAILABLE',
      bestSpreadBps: null,
      avgSpreadBps: null,
      band1PctBidUsd: null,
      band1PctAskUsd: null,
      venues: [],
      largeConcentrations: [],
    },
    funding: {
      meta: buildUnavailableMeta('CoinBoss / Exchanges', reason),
      avg8h: null,
      oiWeighted8h: null,
      aprPct: null,
      nExchanges: 0,
      settledCum7dWeighted: null,
      settledCum30dWeighted: null,
      nextFundingTime: null,
      highestPositive: null,
      lowestNegative: null,
      imbalanceSide: 'UNAVAILABLE',
      byExchange: [],
      history: [],
    },
    longShort: {
      meta: buildUnavailableMeta('CoinBoss / Exchanges', reason),
      accounts: emptyLs('ALL_ACCOUNTS', 'All Trader Accounts', 'Headcount share of net long vs short accounts'),
      topAccounts: emptyLs('TOP_ACCOUNTS', 'Top Trader Accounts', 'Headcount share of top-trader accounts'),
      topPositions: emptyLs('TOP_POSITIONS', 'Top Trader Positions', 'Position size share of top traders'),
      allPositions: emptyLs('ALL_POSITIONS', 'All Trader Positions', 'Position size share across all traders'),
      takerFlow: emptyLs('TAKER_FLOW', 'Taker Buy/Sell Flow', 'Aggressor buy vs sell taker volume ratio'),
      history: [],
    },
    liquidations: {
      meta: buildUnavailableMeta('CoinBoss Liquidations', reason),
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
      methodNote: reason,
    },
    estimatedLiquidationZones: {
      meta: buildUnavailableMeta('Analytical Estimate', reason),
      label: 'ESTIMATED LIQUIDATION ZONES',
      assumptions: reason,
      zones: [],
    },
    liquidationHeatmap: {
      meta: buildUnavailableMeta('AH Model Heatmap', reason),
      label: 'ESTIMATED LIQUIDATION HEATMAP',
      scopeLabel: 'UNAVAILABLE',
      assumptions: reason,
      currentPrice: quote && quote.price > 0 ? quote.price : null,
      high24h: quote && quote.high24h > 0 ? quote.high24h : null,
      low24h: quote && quote.low24h > 0 ? quote.low24h : null,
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
        realActivitySummary: reason,
      },
    },
    volumeCvd: {
      meta: buildUnavailableMeta('CoinBoss Volume', reason),
      cvdMeta: buildUnavailableMeta('Exchange Taker Flow', reason),
      futures24hUsd: null,
      spot24hUsd: null,
      total24hUsd: null,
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
      methodNote: reason,
    },
    exchangeComparison: [],
  };

  return {
    ...baseBundle,
    aiContext: buildAiContext(baseBundle),
    supportedCoins: CRYPTO_COIN_LIST.map((c) => ({ symbol: c.symbol, coin: c.coin, name: c.name })),
    availableExchanges: [],
  };
}

async function fetchFreshCryptoBundle(
  symbol: string,
  coin: string,
  binanceFut: string,
  interval: string
): Promise<MarketDataBundle> {
  const nowIso = new Date().toISOString();
  const { binancePeriod, okxPeriod, binanceKline } = mapIntervalForExchange(interval);

  const [
    quoteRes,
    cbOiRes,
    cbLiqBookRes,
    cbFundingRes,
    cbLsRes,
    cbLiquidationsRes,
    cbVolumeRes,
    binOiHistRes,
    binFundHistRes,
    binGlobalLsRes,
    binTopPosLsRes,
    binKlinesRes,
    binDepthRes,
    bybitBookRes,
    okxBookRes,
    okxLiqOrdersRes,
    okxTakerVolRes,
    hlBookRes,
  ] = await Promise.all([
    getMarketQuote(symbol).catch(() => null),
    fetchJsonWithRetry<CbOiResponse>(`https://www.coinboss.com/api/sd/oi?coin=${encodeURIComponent(coin)}`, { retries: 1 }),
    fetchJsonWithRetry<CbLiquidityResponse>(`https://www.coinboss.com/api/sd/liquidity?coin=${encodeURIComponent(coin)}`, { retries: 1 }),
    fetchJsonWithRetry<CbFundingResponse>(`https://www.coinboss.com/api/sd/funding?coin=${encodeURIComponent(coin)}`, { retries: 1 }),
    fetchJsonWithRetry<CbLsResponse>(`https://www.coinboss.com/api/sd/ls?coin=${encodeURIComponent(coin)}`, { retries: 1 }),
    fetchJsonWithRetry<CbLiquidationsResponse>(`https://www.coinboss.com/api/sd/liquidations?coin=${encodeURIComponent(coin)}`, { retries: 1 }),
    fetchJsonWithRetry<CbVolumeResponse>(`https://www.coinboss.com/api/sd/volume?coin=${encodeURIComponent(coin)}`, { retries: 1 }),
    fetchJsonWithRetry<Array<{ symbol?: string; sumOpenInterest?: string; sumOpenInterestValue?: string; timestamp?: number }>>(
      `https://fapi.binance.com/futures/data/openInterestHist?symbol=${encodeURIComponent(binanceFut)}&period=${binancePeriod}&limit=24`,
      { retries: 0, timeoutMs: 5000 }
    ),
    fetchJsonWithRetry<Array<{ symbol?: string; fundingRate?: string; fundingTime?: number }>>(
      `https://fapi.binance.com/fapi/v1/fundingRate?symbol=${encodeURIComponent(binanceFut)}&limit=18`,
      { retries: 0, timeoutMs: 5000 }
    ),
    fetchJsonWithRetry<Array<{ longShortRatio?: string; timestamp?: number }>>(
      `https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${encodeURIComponent(binanceFut)}&period=${binancePeriod}&limit=24`,
      { retries: 0, timeoutMs: 5000 }
    ),
    fetchJsonWithRetry<Array<{ longShortRatio?: string; timestamp?: number }>>(
      `https://fapi.binance.com/futures/data/topLongShortPositionRatio?symbol=${encodeURIComponent(binanceFut)}&period=${binancePeriod}&limit=24`,
      { retries: 0, timeoutMs: 5000 }
    ),
    fetchJsonWithRetry<Array<unknown[]>>(
      `https://fapi.binance.com/fapi/v1/klines?symbol=${encodeURIComponent(binanceFut)}&interval=${binanceKline}&limit=24`,
      { retries: 0, timeoutMs: 5000 }
    ),
    fetchJsonWithRetry<{ bids?: Array<[string, string]>; asks?: Array<[string, string]> }>(
      `https://fapi.binance.com/fapi/v1/depth?symbol=${encodeURIComponent(binanceFut)}&limit=50`,
      { retries: 0, timeoutMs: 5000 }
    ),
    fetchJsonWithRetry<{ result?: { b?: Array<[string, string]>; a?: Array<[string, string]> } }>(
      `https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${encodeURIComponent(binanceFut)}&limit=25`,
      { retries: 0, timeoutMs: 5000 }
    ),
    fetchJsonWithRetry<{ data?: Array<{ bids?: Array<[string, string]>; asks?: Array<[string, string]> }> }>(
      `https://www.okx.com/api/v5/market/books?instId=${encodeURIComponent(coin)}-USDT-SWAP&sz=25`,
      { retries: 0, timeoutMs: 5000 }
    ),
    fetchJsonWithRetry<{ data?: Array<{ details?: Array<{ bkPx?: string; posSide?: string; sz?: string; time?: string }> }> }>(
      `https://www.okx.com/api/v5/public/liquidation-orders?instType=SWAP&uly=${encodeURIComponent(coin)}-USDT&state=filled&limit=10`,
      { retries: 0, timeoutMs: 5000 }
    ),
    fetchJsonWithRetry<{ data?: Array<[string, string, string]> }>(
      `https://www.okx.com/api/v5/rubik/stat/taker-volume?ccy=${encodeURIComponent(coin)}&instType=CONTRACTS&period=${okxPeriod}`,
      { retries: 0, timeoutMs: 5000 }
    ),
    fetchJsonWithRetry<{ levels?: Array<Array<{ px?: string; sz?: string }>> }>(
      'https://api.hyperliquid.xyz/info',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'l2Book', coin }),
        retries: 0,
        timeoutMs: 4500,
      }
    ),
  ]);

  // 1. OPEN INTEREST
  const cbOi = cbOiRes.ok && cbOiRes.data?.success ? cbOiRes.data : null;
  const oiByExchange: MarketDataOpenInterestExchange[] = (cbOi?.by_exchange || []).map((e) => ({
    exchange: String(e.exchange || 'unknown').toUpperCase(),
    oiUsd: toFinite(e.oi_usd) ?? 0,
    oiSingleAdjustedUsd: toFinite(e.oi_usd_single_adjusted),
    sharePct: round(toFinite(e.share_pct) ?? 0, 2),
    nContracts: toFinite(e.n_contracts) ?? 0,
    linearUsd: toFinite(e.linear_usd) ?? 0,
    inverseUsd: toFinite(e.inverse_usd) ?? 0,
    perpetualUsd: toFinite(e.perpetual_usd) ?? 0,
    deliveryUsd: toFinite(e.delivery_usd) ?? 0,
    oiSide: String(e.oi_side || 'unstated'),
    updatedAt: isoFromMs(e.updated_at),
    ageSec: toFinite(e.age_s),
    isStale: Boolean(e.is_stale),
  }));

  const oiHistory: MarketDataOiHistoryPoint[] =
    binOiHistRes.ok && Array.isArray(binOiHistRes.data)
      ? binOiHistRes.data
          .map((row) => ({
            timestamp: toFinite(row.timestamp) ?? 0,
            oiUsd: toFinite(row.sumOpenInterestValue) ?? 0,
            oiCoin: toFinite(row.sumOpenInterest),
            source: 'Binance Futures',
          }))
          .filter((p) => p.timestamp > 0 && p.oiUsd > 0)
      : [];

  const oiAnyStale = oiByExchange.some((e) => e.isStale);
  const openInterest: MarketDataOpenInterest = {
    meta: cbOi
      ? {
          status: oiAnyStale ? 'STALE' : 'LIVE',
          source: 'CoinBoss Derivatives Aggregator + Binance Futures History',
          timestamp: isoFromMs(cbOi.asof ?? cbOi.now) || nowIso,
        }
      : buildUnavailableMeta('CoinBoss / Exchanges', cbOiRes.ok ? 'No OI records for asset' : cbOiRes.error),
    totalUsd: toFinite(cbOi?.total_usd),
    totalSingleAdjustedUsd: toFinite(cbOi?.total_usd_single_adjusted),
    doubleSidedExchanges: Array.isArray(cbOi?.double_sided?.exchanges)
      ? cbOi!.double_sided!.exchanges!.map((s) => s.toUpperCase())
      : [],
    doubleSidedOiUsd: toFinite(cbOi?.double_sided?.oi_usd),
    nExchanges: toFinite(cbOi?.n_exchanges) ?? oiByExchange.length,
    nContracts: toFinite(cbOi?.n_contracts) ?? 0,
    perpetualUsd: toFinite(cbOi?.by_contract_type?.perpetual_usd),
    deliveryUsd: toFinite(cbOi?.by_contract_type?.delivery_usd),
    linearUsd: toFinite(cbOi?.by_kind?.linear_usd),
    inverseUsd: toFinite(cbOi?.by_kind?.inverse_usd),
    change1hPct: toFinite(cbOi?.change?.h1?.pct),
    change4hPct: toFinite(cbOi?.change?.h4?.pct),
    change24hPct: toFinite(cbOi?.change?.h24?.pct),
    methodNote:
      'Aggregates reported contract Open Interest across exchanges; single-adjusted total halves double-sided venues (Gate/Bybit), and Perpetual vs Delivery/CME are kept distinct.',
    byExchange: oiByExchange,
    history: oiHistory,
  };

  // 2. LIQUIDITY & ORDER BOOK
  const cbLiqBook = cbLiqBookRes.ok && cbLiqBookRes.data?.success ? cbLiqBookRes.data : null;
  const venues: MarketDataLiquidityVenue[] = (cbLiqBook?.venues || [])
    .map((v) => {
      const bid = toFinite(v.book_bid_usd) ?? 0;
      const ask = toFinite(v.book_ask_usd) ?? 0;
      const sum = bid + ask;
      const imb = sum > 0 ? round(((bid - ask) / sum) * 100, 2) : 0;
      return {
        exchange: String(v.exchange || 'unknown').toUpperCase(),
        market: (String(v.market || 'perp').toLowerCase() === 'spot' ? 'spot' : 'perp') as 'perp' | 'spot',
        symbol: String(v.symbol || ''),
        mid: toFinite(v.mid),
        bestBid: toFinite(v.best_bid),
        bestAsk: toFinite(v.best_ask),
        spreadBps: toFinite(v.spread_bps),
        bidDepth05PctUsd: toFinite(v.bands?.['0.5']?.bid_depth_usd),
        askDepth05PctUsd: toFinite(v.bands?.['0.5']?.ask_depth_usd),
        bidDepth1PctUsd: toFinite(v.bands?.['1']?.bid_depth_usd),
        askDepth1PctUsd: toFinite(v.bands?.['1']?.ask_depth_usd),
        bidDepth2PctUsd: toFinite(v.bands?.['2']?.bid_depth_usd),
        askDepth2PctUsd: toFinite(v.bands?.['2']?.ask_depth_usd),
        bookBidUsd: bid,
        bookAskUsd: ask,
        imbalancePct: imb,
        slippage100kBuyBps: toFinite(v.slippage?.['100000']?.buy_bps),
        slippage100kSellBps: toFinite(v.slippage?.['100000']?.sell_bps),
        slippage1mBuyBps: toFinite(v.slippage?.['1000000']?.buy_bps),
        slippage1mSellBps: toFinite(v.slippage?.['1000000']?.sell_bps),
        ageSec: toFinite(v.age_s),
        isStale: Boolean(v.is_stale),
      };
    })
    .filter((v) => v.bookBidUsd > 0 || v.bookAskUsd > 0);

  const perpVenues = venues.filter((v) => v.market === 'perp');
  const spotVenues = venues.filter((v) => v.market === 'spot');
  const totalBidUsd = venues.length > 0 ? venues.reduce((s, v) => s + v.bookBidUsd, 0) : null;
  const totalAskUsd = venues.length > 0 ? venues.reduce((s, v) => s + v.bookAskUsd, 0) : null;
  const perpBidUsd = perpVenues.length > 0 ? perpVenues.reduce((s, v) => s + v.bookBidUsd, 0) : null;
  const perpAskUsd = perpVenues.length > 0 ? perpVenues.reduce((s, v) => s + v.bookAskUsd, 0) : null;
  const spotBidUsd = spotVenues.length > 0 ? spotVenues.reduce((s, v) => s + v.bookBidUsd, 0) : null;
  const spotAskUsd = spotVenues.length > 0 ? spotVenues.reduce((s, v) => s + v.bookAskUsd, 0) : null;

  const totalBookSum = (totalBidUsd ?? 0) + (totalAskUsd ?? 0);
  const overallObImb = totalBookSum > 0 ? round((((totalBidUsd ?? 0) - (totalAskUsd ?? 0)) / totalBookSum) * 100, 2) : null;
  const obPressure: MarketDataLiquidity['pressure'] =
    overallObImb === null
      ? 'UNAVAILABLE'
      : overallObImb >= 4
      ? 'BID_DOMINANT'
      : overallObImb <= -4
      ? 'ASK_DOMINANT'
      : 'BALANCED';

  const validSpreads = venues.map((v) => v.spreadBps).filter((s): s is number => s !== null && s >= 0);
  const bestSpreadBps = validSpreads.length > 0 ? round(Math.min(...validSpreads), 4) : null;
  const avgSpreadBps = validSpreads.length > 0 ? round(validSpreads.reduce((a, b) => a + b, 0) / validSpreads.length, 4) : null;

  const band1PctBidUsd = venues.length > 0 ? venues.reduce((s, v) => s + (v.bidDepth1PctUsd ?? 0), 0) : null;
  const band1PctAskUsd = venues.length > 0 ? venues.reduce((s, v) => s + (v.askDepth1PctUsd ?? 0), 0) : null;

  // Live L2 order book concentrations across Binance, Bybit, OKX, Hyperliquid
  const refMid = quoteRes?.price && quoteRes.price > 0 ? quoteRes.price : venues.find((v) => v.mid && v.mid > 0)?.mid ?? 0;
  const concentrations: MarketDataOrderBookLevel[] = [];
  const pushLevel = (exchange: string, side: 'BID' | 'ASK', px: number, qty: number, isUsdNotional = false) => {
    if (!Number.isFinite(px) || !Number.isFinite(qty) || px <= 0 || qty <= 0) return;
    const notional = isUsdNotional ? qty : px * qty;
    const dist = refMid > 0 ? round(((px - refMid) / refMid) * 100, 3) : 0;
    concentrations.push({ exchange, side, price: px, notionalUsd: Math.round(notional), distancePct: dist });
  };

  if (binDepthRes.ok && binDepthRes.data) {
    for (const [p, q] of (binDepthRes.data.bids || []).slice(0, 30)) pushLevel('BINANCE', 'BID', Number(p), Number(q));
    for (const [p, q] of (binDepthRes.data.asks || []).slice(0, 30)) pushLevel('BINANCE', 'ASK', Number(p), Number(q));
  }
  if (bybitBookRes.ok && bybitBookRes.data?.result) {
    for (const [p, q] of (bybitBookRes.data.result.b || []).slice(0, 20)) pushLevel('BYBIT', 'BID', Number(p), Number(q));
    for (const [p, q] of (bybitBookRes.data.result.a || []).slice(0, 20)) pushLevel('BYBIT', 'ASK', Number(p), Number(q));
  }
  if (okxBookRes.ok && okxBookRes.data?.data?.[0]) {
    const ob = okxBookRes.data.data[0];
    for (const row of (ob.bids || []).slice(0, 20)) pushLevel('OKX', 'BID', Number(row[0]), Number(row[1]));
    for (const row of (ob.asks || []).slice(0, 20)) pushLevel('OKX', 'ASK', Number(row[0]), Number(row[1]));
  }
  if (hlBookRes.ok && Array.isArray(hlBookRes.data?.levels)) {
    for (const lvl of (hlBookRes.data.levels[0] || []).slice(0, 15)) pushLevel('HYPERLIQUID', 'BID', Number(lvl.px), Number(lvl.sz));
    for (const lvl of (hlBookRes.data.levels[1] || []).slice(0, 15)) pushLevel('HYPERLIQUID', 'ASK', Number(lvl.px), Number(lvl.sz));
  }

  const topBids = concentrations.filter((c) => c.side === 'BID').sort((a, b) => b.notionalUsd - a.notionalUsd).slice(0, 6);
  const topAsks = concentrations.filter((c) => c.side === 'ASK').sort((a, b) => b.notionalUsd - a.notionalUsd).slice(0, 6);
  const largeConcentrations = [...topAsks, ...topBids];

  const liquidity: MarketDataLiquidity = {
    meta: cbLiqBook
      ? {
          status: venues.some((v) => v.isStale) && venues.every((v) => v.isStale) ? 'STALE' : 'LIVE',
          source: 'CoinBoss Order Book Depth + Binance/Bybit/OKX/Hyperliquid Live L2 Snapshots',
          timestamp: isoFromMs(cbLiqBook.now) || nowIso,
        }
      : buildUnavailableMeta('CoinBoss / L2 Books', cbLiqBookRes.ok ? 'No order book liquidity venues' : cbLiqBookRes.error),
    kindLabel: cbLiqBook || largeConcentrations.length > 0 ? 'SNAPSHOT' : 'UNAVAILABLE',
    totalBidUsd,
    totalAskUsd,
    perpBidUsd,
    perpAskUsd,
    spotBidUsd,
    spotAskUsd,
    imbalancePct: overallObImb,
    pressure: obPressure,
    bestSpreadBps,
    avgSpreadBps,
    band1PctBidUsd,
    band1PctAskUsd,
    venues,
    largeConcentrations,
  };

  // 3. FUNDING RATE
  const cbFunding = cbFundingRes.ok && cbFundingRes.data?.success ? cbFundingRes.data : null;
  const fundingExchanges: MarketDataFundingExchange[] = (cbFunding?.by_exchange || []).map((e) => ({
    exchange: String(e.exchange || 'unknown').toUpperCase(),
    symbol: String(e.symbol || ''),
    margin: String(e.margin || 'usdt').toUpperCase(),
    kind: String(e.kind || 'linear'),
    rate: toFinite(e.rate) ?? 0,
    intervalH: toFinite(e.interval_h) ?? 8,
    rate8h: toFinite(e.rate_8h) ?? 0,
    aprPct: round(toFinite(e.apr_pct) ?? 0, 2),
    nextFundingTime: isoFromMs(e.next_funding_time),
    predictedRate: toFinite(e.predicted_rate),
    oiUsd: toFinite(e.oi_usd),
    cum7d: toFinite(e.settled?.cum_7d),
    cum30d: toFinite(e.settled?.cum_30d),
    ageSec: toFinite(e.age_s),
    isStale: Boolean(e.is_stale),
  }));

  const sortedRates = [...fundingExchanges].sort((a, b) => b.rate8h - a.rate8h);
  const highestPositive = sortedRates[0] ? { exchange: sortedRates[0].exchange, rate8h: sortedRates[0].rate8h } : null;
  const lowestNegative = sortedRates.length > 0 ? { exchange: sortedRates[sortedRates.length - 1].exchange, rate8h: sortedRates[sortedRates.length - 1].rate8h } : null;
  const oiWeighted8h = toFinite(cbFunding?.oi_weighted_8h);
  const fundingImbalanceSide: MarketDataFunding['imbalanceSide'] =
    oiWeighted8h === null
      ? 'UNAVAILABLE'
      : oiWeighted8h >= 0.00008
      ? 'LONG_CROWDED'
      : oiWeighted8h <= -0.00005
      ? 'SHORT_CROWDED'
      : 'NEUTRAL';

  const fundingHistory: MarketDataFundingHistoryPoint[] =
    binFundHistRes.ok && Array.isArray(binFundHistRes.data)
      ? binFundHistRes.data
          .map((r) => ({
            timestamp: toFinite(r.fundingTime) ?? 0,
            rate: toFinite(r.fundingRate) ?? 0,
            exchange: 'BINANCE',
          }))
          .filter((p) => p.timestamp > 0)
      : [];

  const funding: MarketDataFunding = {
    meta: cbFunding
      ? {
          status: fundingExchanges.some((e) => e.isStale) && fundingExchanges.every((e) => e.isStale) ? 'STALE' : 'LIVE',
          source: 'CoinBoss Normalized 8h Funding + Binance Settled History',
          timestamp: isoFromMs(cbFunding.now) || nowIso,
        }
      : buildUnavailableMeta('CoinBoss Funding', cbFundingRes.ok ? 'No funding data' : cbFundingRes.error),
    avg8h: toFinite(cbFunding?.avg_8h),
    oiWeighted8h,
    aprPct: toFinite(cbFunding?.apr_pct),
    nExchanges: toFinite(cbFunding?.n_exchanges) ?? fundingExchanges.length,
    settledCum7dWeighted: toFinite(cbFunding?.settled_cum_7d?.oi_weighted),
    settledCum30dWeighted: toFinite(cbFunding?.settled_cum_30d?.oi_weighted),
    nextFundingTime: fundingExchanges.find((e) => e.nextFundingTime)?.nextFundingTime || null,
    highestPositive,
    lowestNegative,
    imbalanceSide: fundingImbalanceSide,
    byExchange: fundingExchanges,
    history: fundingHistory,
  };

  // 4. LONG / SHORT RATIO (Account vs Position clearly separate)
  const cbLs = cbLsRes.ok && cbLsRes.data?.success ? cbLsRes.data : null;
  const defs = cbLs?.definitions;
  const lsHistoryMap = new Map<number, MarketDataLsHistoryPoint>();
  if (binGlobalLsRes.ok && Array.isArray(binGlobalLsRes.data)) {
    for (const r of binGlobalLsRes.data) {
      const ts = toFinite(r.timestamp);
      const ratio = toFinite(r.longShortRatio);
      if (ts && ratio !== null) {
        lsHistoryMap.set(ts, {
          timestamp: ts,
          globalAccountRatio: round(ratio, 4),
          topPositionRatio: null,
          source: 'Binance Futures',
        });
      }
    }
  }
  if (binTopPosLsRes.ok && Array.isArray(binTopPosLsRes.data)) {
    for (const r of binTopPosLsRes.data) {
      const ts = toFinite(r.timestamp);
      const ratio = toFinite(r.longShortRatio);
      if (ts && ratio !== null) {
        const prev = lsHistoryMap.get(ts) || {
          timestamp: ts,
          globalAccountRatio: null,
          topPositionRatio: null,
          source: 'Binance Futures',
        };
        prev.topPositionRatio = round(ratio, 4);
        lsHistoryMap.set(ts, prev);
      }
    }
  }

  const longShort: MarketDataLongShort = {
    meta: cbLs
      ? {
          status: 'LIVE',
          source: 'CoinBoss L/S Positioning + Binance Historical Ratio',
          timestamp: isoFromMs(cbLs.now) || nowIso,
        }
      : buildUnavailableMeta('CoinBoss L/S', cbLsRes.ok ? 'No L/S data' : cbLsRes.error),
    accounts: normalizeLsCategory(
      cbLs?.account,
      'ALL_ACCOUNTS',
      'All Accounts (Headcount)',
      'Share of all trader accounts net long vs net short (account count, not USD size).',
      defs
    ),
    topAccounts: normalizeLsCategory(
      cbLs?.top_account,
      'TOP_ACCOUNTS',
      'Top Trader Accounts',
      'Share of top-tier trader accounts net long vs net short.',
      defs
    ),
    topPositions: normalizeLsCategory(
      cbLs?.top_position,
      'TOP_POSITIONS',
      'Top Trader Positions (Size)',
      'Long position notional/size vs short position size among top traders.',
      defs
    ),
    allPositions: normalizeLsCategory(
      cbLs?.position_all,
      'ALL_POSITIONS',
      'All Trader Positions (Size)',
      'All traders long position size vs short position size where reported.',
      defs
    ),
    takerFlow: normalizeLsCategory(
      cbLs?.taker,
      'TAKER_FLOW',
      'Taker Aggressor Ratio',
      'Taker buy volume vs taker sell volume in period (aggressor flow, not open positions).',
      defs
    ),
    history: Array.from(lsHistoryMap.values()).sort((a, b) => a.timestamp - b.timestamp),
  };

  // 5. LIQUIDATIONS
  const cbLiq = cbLiquidationsRes.ok && cbLiquidationsRes.data?.success ? cbLiquidationsRes.data : null;
  const parseLiqWin = (w: '1h' | '4h' | '12h' | '24h') => {
    const raw = cbLiq?.windows?.[w];
    const mo = raw?.max_order;
    return {
      window: w,
      longUsd: toFinite(raw?.long_usd),
      shortUsd: toFinite(raw?.short_usd),
      totalUsd: toFinite(raw?.total_usd),
      count: toFinite(raw?.count) ?? 0,
      longPct: toFinite(raw?.long_pct),
      maxOrder:
        mo && toFinite(mo.value_usd)
          ? {
              exchange: String(mo.exchange || 'unknown').toUpperCase(),
              side: (String(mo.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG') as 'LONG' | 'SHORT',
              price: toFinite(mo.price) ?? 0,
              valueUsd: toFinite(mo.value_usd) ?? 0,
              timestamp: isoFromMs(mo.timestamp) || nowIso,
            }
          : null,
    };
  };

  const mapLiqExRows = (arr: NonNullable<CbLiquidationsResponse['by_exchange']>[string] | undefined) =>
    Array.isArray(arr)
      ? arr.map((e) => ({
          exchange: String(e.exchange || 'unknown').toUpperCase(),
          longUsd: toFinite(e.long_usd) ?? 0,
          shortUsd: toFinite(e.short_usd) ?? 0,
          totalUsd: toFinite(e.total_usd) ?? 0,
          count: toFinite(e.count) ?? 0,
          sharePct: round(toFinite(e.share_pct) ?? 0, 2),
        }))
      : [];

  const recentLiqOrders: MarketDataLiquidations['recentOrders'] = [];
  if (okxLiqOrdersRes.ok && Array.isArray(okxLiqOrdersRes.data?.data)) {
    for (const block of okxLiqOrdersRes.data.data) {
      for (const d of block.details || []) {
        const px = toFinite(d.bkPx);
        const sz = toFinite(d.sz);
        if (px && sz) {
          recentLiqOrders.push({
            exchange: 'OKX',
            side: String(d.posSide || '').toLowerCase() === 'short' ? 'SHORT' : 'LONG',
            price: px,
            valueUsd: Math.round(px * sz * (coin === 'BTC' ? 0.01 : coin === 'ETH' ? 0.1 : 1)),
            timestamp: isoFromMs(d.time) || nowIso,
          });
        }
      }
    }
  }

  const liquidations: MarketDataLiquidations = {
    meta: cbLiq
      ? {
          status: 'LIVE',
          source: 'CoinBoss Multi-Exchange Force-Order Stream + OKX Filled Liquidations',
          timestamp: isoFromMs(cbLiq.now) || nowIso,
          ageSec: toFinite(cbLiq.last_event_age_s),
        }
      : buildUnavailableMeta('CoinBoss Liquidations', cbLiquidationsRes.ok ? 'No liquidation events' : cbLiquidationsRes.error),
    windows: {
      '1h': parseLiqWin('1h'),
      '4h': parseLiqWin('4h'),
      '12h': parseLiqWin('12h'),
      '24h': parseLiqWin('24h'),
    },
    byExchange24h: mapLiqExRows(cbLiq?.by_exchange?.['24h']),
    byExchange1h: mapLiqExRows(cbLiq?.by_exchange?.['1h']),
    recentOrders: recentLiqOrders.slice(0, 12),
    collectedExchanges: (cbLiq?.coverage?.collected_exchanges || []).map((e) => e.toUpperCase()),
    unavailableExchanges: (cbLiq?.coverage?.unavailable || []).map((u) => ({
      exchange: String(u.exchange || '').toUpperCase(),
      reason: String(u.reason || 'unavailable'),
    })),
    lastEventAt: isoFromMs(cbLiq?.last_event_at),
    methodNote:
      cbLiq?.method?.event ||
      'Real exchange liquidation orders collected from WS/REST feeds. Note: Binance WS throttles to max 1 forceOrder/sec per symbol (lower bound).',
  };

  // 6. ESTIMATED LIQUIDATION ZONES & VISUAL HEATMAP (explicitly labeled ESTIMATED)
  const livePrice = quoteRes?.price && quoteRes.price > 0 ? quoteRes.price : refMid > 0 ? refMid : null;
  const high24hVal = quoteRes?.high24h && quoteRes.high24h > 0 ? quoteRes.high24h : null;
  const low24hVal = quoteRes?.low24h && quoteRes.low24h > 0 ? quoteRes.low24h : null;
  const estimatedLiquidationZones = buildEstimatedLiquidationZones({
    livePrice,
    high24h: high24hVal,
    low24h: low24hVal,
    totalOiUsd: openInterest.totalUsd,
    fundingRate: funding.oiWeighted8h,
    nowIso,
  });

  const liquidationHeatmap = buildLiquidationHeatmap({
    livePrice,
    high24h: high24hVal,
    low24h: low24hVal,
    estimatedZones: estimatedLiquidationZones,
    liquidations,
    scopeLabel: 'All-Exchange Aggregate (AH Model)',
    scaleFactor: 1,
    nowIso,
  });

  // 7. VOLUME ANALYSIS & REAL CVD
  const cbVol = cbVolumeRes.ok && cbVolumeRes.data?.success ? cbVolumeRes.data : null;
  const futuresByEx: MarketDataVolumeExchange[] = (cbVol?.futures?.by_exchange || []).map((e) => ({
    exchange: String(e.exchange || '').toUpperCase(),
    volUsd: toFinite(e.vol_usd) ?? 0,
    sharePct: round(toFinite(e.share_pct) ?? 0, 2),
    market: 'futures',
  }));
  const spotByEx: MarketDataVolumeExchange[] = (cbVol?.spot?.by_exchange || []).map((e) => ({
    exchange: String(e.exchange || '').toUpperCase(),
    volUsd: toFinite(e.vol_usd) ?? 0,
    sharePct: round(toFinite(e.share_pct) ?? 0, 2),
    market: 'spot',
  }));

  const cvdSeries: MarketDataCvdPoint[] = [];
  let cvdSource = '';
  if (binKlinesRes.ok && Array.isArray(binKlinesRes.data) && binKlinesRes.data.length > 0) {
    let cum = 0;
    for (const k of binKlinesRes.data) {
      const ts = toFinite(k[0]);
      const totalQuote = toFinite(k[7]);
      const takerBuyQuote = toFinite(k[10]);
      if (ts && totalQuote !== null && takerBuyQuote !== null && totalQuote > 0) {
        const sellQuote = Math.max(0, totalQuote - takerBuyQuote);
        const delta = takerBuyQuote - sellQuote;
        cum += delta;
        cvdSeries.push({
          timestamp: ts,
          buyVolUsd: Math.round(takerBuyQuote),
          sellVolUsd: Math.round(sellQuote),
          deltaUsd: Math.round(delta),
          cvdUsd: Math.round(cum),
          source: 'Binance Futures Taker Quote Vol',
        });
      }
    }
    if (cvdSeries.length > 0) cvdSource = 'Binance Futures Taker Quote Volume';
  } else if (okxTakerVolRes.ok && Array.isArray(okxTakerVolRes.data?.data) && okxTakerVolRes.data.data.length > 0) {
    const ordered = [...okxTakerVolRes.data.data].reverse();
    let cum = 0;
    for (const row of ordered) {
      const ts = toFinite(row[0]);
      const buyUsd = toFinite(row[1]);
      const sellUsd = toFinite(row[2]);
      if (ts && buyUsd !== null && sellUsd !== null) {
        const delta = buyUsd - sellUsd;
        cum += delta;
        cvdSeries.push({
          timestamp: ts,
          buyVolUsd: Math.round(buyUsd),
          sellVolUsd: Math.round(sellUsd),
          deltaUsd: Math.round(delta),
          cvdUsd: Math.round(cum),
          source: 'OKX Contracts Taker Vol',
        });
      }
    }
    if (cvdSeries.length > 0) cvdSource = 'OKX Contracts Taker Volume';
  }

  const takerBuyVolUsd = cvdSeries.length > 0 ? cvdSeries.reduce((s, p) => s + p.buyVolUsd, 0) : null;
  const takerSellVolUsd = cvdSeries.length > 0 ? cvdSeries.reduce((s, p) => s + p.sellVolUsd, 0) : null;
  const takerTotal = (takerBuyVolUsd ?? 0) + (takerSellVolUsd ?? 0);
  const volumeImbalancePct =
    takerBuyVolUsd !== null && takerSellVolUsd !== null && takerTotal > 0
      ? round(((takerBuyVolUsd - takerSellVolUsd) / takerTotal) * 100, 2)
      : null;

  const latestCvdUsd = cvdSeries.length > 0 ? cvdSeries[cvdSeries.length - 1].cvdUsd : null;
  let cvdSlope: MarketDataVolumeCvd['cvdSlope'] = 'UNAVAILABLE';
  if (cvdSeries.length >= 4) {
    const prevSlice = cvdSeries[cvdSeries.length - 4].cvdUsd;
    const diff = (latestCvdUsd ?? 0) - prevSlice;
    const avgBarVol = takerTotal / Math.max(1, cvdSeries.length);
    if (diff > avgBarVol * 0.15) cvdSlope = 'ACCUMULATING';
    else if (diff < -avgBarVol * 0.15) cvdSlope = 'DISTRIBUTING';
    else cvdSlope = 'NEUTRAL';
  }

  const aggressorPressure: MarketDataVolumeCvd['aggressorPressure'] =
    volumeImbalancePct === null
      ? 'UNAVAILABLE'
      : volumeImbalancePct >= 3
      ? 'BUYERS_AGGRESSIVE'
      : volumeImbalancePct <= -3
      ? 'SELLERS_AGGRESSIVE'
      : 'BALANCED';

  const futures24hUsd = toFinite(cbVol?.futures?.total_usd);
  const spot24hUsd = toFinite(cbVol?.spot?.total_usd);

  const volumeCvd: MarketDataVolumeCvd = {
    meta: cbVol
      ? {
          status: 'LIVE',
          source: 'CoinBoss 24h Futures & Spot Turnover',
          timestamp: isoFromMs(cbVol.now) || nowIso,
        }
      : buildUnavailableMeta('CoinBoss Volume', cbVolumeRes.ok ? 'No volume records' : cbVolumeRes.error),
    cvdMeta:
      cvdSeries.length > 0
        ? {
            status: 'LIVE',
            source: cvdSource,
            timestamp: nowIso,
          }
        : buildUnavailableMeta('Exchange Taker Flow', 'Real taker buy/sell volume stream unavailable for this asset'),
    futures24hUsd,
    spot24hUsd,
    total24hUsd:
      futures24hUsd !== null || spot24hUsd !== null ? (futures24hUsd ?? 0) + (spot24hUsd ?? 0) : null,
    futuresToSpotRatio: toFinite(cbVol?.ratios?.futures_to_spot),
    oiToFuturesVolRatio: toFinite(cbVol?.ratios?.oi_to_futures_volume),
    takerBuyVolUsd,
    takerSellVolUsd,
    volumeImbalancePct,
    latestCvdUsd,
    cvdSlope,
    aggressorPressure,
    futuresByExchange: futuresByEx,
    spotByExchange: spotByEx,
    cvdSeries,
    methodNote:
      '24h volume combines verified futures & spot exchange turnovers. CVD & aggressor delta are computed strictly from exchange-reported taker buy vs sell quote volumes.',
  };

  // 8. UNIFIED EXCHANGE COMPARISON MATRIX
  const exchangeSet = new Set<string>();
  oiByExchange.forEach((e) => exchangeSet.add(e.exchange));
  fundingExchanges.forEach((e) => exchangeSet.add(e.exchange));
  futuresByEx.forEach((e) => exchangeSet.add(e.exchange));
  perpVenues.forEach((v) => exchangeSet.add(v.exchange));

  const oiMap = new Map(oiByExchange.map((e) => [e.exchange, e]));
  const fundMap = new Map<string, MarketDataFundingExchange>();
  for (const f of fundingExchanges) {
    if (!fundMap.has(f.exchange)) fundMap.set(f.exchange, f);
  }
  const futVolMap = new Map(futuresByEx.map((e) => [e.exchange, e.volUsd]));
  const spotVolMap = new Map(spotByEx.map((e) => [e.exchange, e.volUsd]));
  const perpBookMap = new Map<string, MarketDataLiquidityVenue>();
  for (const v of perpVenues) {
    if (!perpBookMap.has(v.exchange)) perpBookMap.set(v.exchange, v);
  }
  const acctLsMap = new Map(longShort.accounts.byExchange.map((e) => [e.exchange, e.longPct]));
  const topPosLsMap = new Map(longShort.topPositions.byExchange.map((e) => [e.exchange, e.longPct]));
  const liq24Map = new Map(liquidations.byExchange24h.map((e) => [e.exchange, e.totalUsd]));

  const exchangeComparison: MarketDataExchangeComparisonRow[] = Array.from(exchangeSet)
    .map((ex) => {
      const oiRow = oiMap.get(ex);
      const fundRow = fundMap.get(ex);
      const bookRow = perpBookMap.get(ex);
      return {
        exchange: ex,
        oiUsd: oiRow?.oiUsd ?? null,
        oiSharePct: oiRow?.sharePct ?? null,
        fundingRate8h: fundRow?.rate8h ?? null,
        futuresVol24hUsd: futVolMap.get(ex) ?? null,
        spotVol24hUsd: spotVolMap.get(ex) ?? null,
        perpBidUsd: bookRow?.bookBidUsd ?? null,
        perpAskUsd: bookRow?.bookAskUsd ?? null,
        spreadBps: bookRow?.spreadBps ?? null,
        accountLongPct: acctLsMap.get(ex) ?? null,
        topPositionLongPct: topPosLsMap.get(ex) ?? null,
        liq24hUsd: liq24Map.get(ex) ?? null,
        isStale: Boolean(oiRow?.isStale || fundRow?.isStale || bookRow?.isStale),
      };
    })
    .sort((a, b) => (b.oiUsd ?? 0) - (a.oiUsd ?? 0) || (b.futuresVol24hUsd ?? 0) - (a.futuresVol24hUsd ?? 0));

  const basePartial: Omit<MarketDataBundle, 'aiContext' | 'supportedCoins' | 'availableExchanges'> = {
    symbol,
    coin,
    isCryptoDerivativesSupported: true,
    interval,
    contractFilter: 'ALL',
    exchangeFilter: 'ALL',
    overview: {
      meta: {
        status: openInterest.meta.status === 'LIVE' || funding.meta.status === 'LIVE' ? 'LIVE' : 'STALE',
        source: `${quoteRes?.source || 'Market Feed'} + CoinBoss + Direct Exchanges`,
        timestamp: nowIso,
      },
      price: livePrice,
      change24hPct: quoteRes ? quoteRes.change24hPct : null,
      high24h: quoteRes && quoteRes.high24h > 0 ? quoteRes.high24h : null,
      low24h: quoteRes && quoteRes.low24h > 0 ? quoteRes.low24h : null,
      futuresVol24hUsd: volumeCvd.futures24hUsd,
      spotVol24hUsd: volumeCvd.spot24hUsd,
      totalOiUsd: openInterest.totalUsd,
      oiChange24hPct: openInterest.change24hPct,
      fundingOiWeighted8h: funding.oiWeighted8h,
      accountLongShortRatio: longShort.accounts.ratio,
      topPositionLongShortRatio: longShort.topPositions.ratio,
      liq24hTotalUsd: liquidations.windows['24h'].totalUsd,
      liquidityCondition:
        liquidity.pressure === 'UNAVAILABLE'
          ? 'UNAVAILABLE'
          : `${liquidity.pressure.replace('_', ' ')} (${liquidity.imbalancePct !== null ? `${liquidity.imbalancePct >= 0 ? '+' : ''}${liquidity.imbalancePct}%` : '—'}) · Best Spread ${liquidity.bestSpreadBps ?? '—'} bps`,
      sentiment: 'NEUTRAL',
      sentimentSummary: '',
    },
    openInterest,
    liquidity,
    funding,
    longShort,
    liquidations,
    estimatedLiquidationZones,
    liquidationHeatmap,
    volumeCvd,
    exchangeComparison,
  };

  const aiContext = buildAiContext(basePartial);
  basePartial.overview.sentiment = aiContext.sentiment;
  basePartial.overview.sentimentSummary = aiContext.sentimentReason;

  return {
    ...basePartial,
    aiContext,
    supportedCoins: CRYPTO_COIN_LIST.map((c) => ({ symbol: c.symbol, coin: c.coin, name: c.name })),
    availableExchanges: exchangeComparison.map((e) => e.exchange),
  };
}

function applyBundleFilters(
  bundle: MarketDataBundle,
  exchangeFilter: string,
  contractFilter: 'ALL' | 'PERPETUAL' | 'DELIVERY'
): MarketDataBundle {
  const exUpper = (exchangeFilter || 'ALL').trim().toUpperCase();
  if (exUpper === 'ALL' && contractFilter === 'ALL') {
    return bundle;
  }

  let oiByEx = bundle.openInterest.byExchange;
  if (exUpper !== 'ALL') {
    oiByEx = oiByEx.filter((e) => e.exchange === exUpper);
  }
  if (contractFilter === 'PERPETUAL') {
    oiByEx = oiByEx.filter((e) => e.perpetualUsd > 0);
  } else if (contractFilter === 'DELIVERY') {
    oiByEx = oiByEx.filter((e) => e.deliveryUsd > 0);
  }

  const filteredTotalOi =
    contractFilter === 'PERPETUAL'
      ? oiByEx.reduce((s, e) => s + e.perpetualUsd, 0)
      : contractFilter === 'DELIVERY'
      ? oiByEx.reduce((s, e) => s + e.deliveryUsd, 0)
      : exUpper === 'ALL'
      ? bundle.openInterest.totalUsd
      : oiByEx.reduce((s, e) => s + e.oiUsd, 0);

  const filteredVenues =
    exUpper === 'ALL' ? bundle.liquidity.venues : bundle.liquidity.venues.filter((v) => v.exchange === exUpper);
  const filteredFundEx =
    exUpper === 'ALL' ? bundle.funding.byExchange : bundle.funding.byExchange.filter((e) => e.exchange === exUpper);

  const filteredLiq24 =
    exUpper === 'ALL' ? bundle.liquidations.byExchange24h : bundle.liquidations.byExchange24h.filter((r) => r.exchange === exUpper);
  const filteredLiq1h =
    exUpper === 'ALL' ? bundle.liquidations.byExchange1h : bundle.liquidations.byExchange1h.filter((r) => r.exchange === exUpper);
  const filteredRecentOrders =
    exUpper === 'ALL' ? bundle.liquidations.recentOrders : bundle.liquidations.recentOrders.filter((r) => r.exchange === exUpper);

  const selectedOiRow = exUpper !== 'ALL' ? oiByEx[0] : undefined;
  const exScaleFactor =
    exUpper === 'ALL'
      ? 1
      : selectedOiRow && bundle.openInterest.totalUsd && bundle.openInterest.totalUsd > 0
      ? Math.max(0.01, Math.min(1, selectedOiRow.oiUsd / bundle.openInterest.totalUsd))
      : 1;
  const heatmapScopeLabel =
    exUpper === 'ALL'
      ? 'All-Exchange Aggregate (AH Model)'
      : selectedOiRow
      ? `${exUpper} OI-Proportioned Estimate (${selectedOiRow.sharePct.toFixed(1)}% of Global OI)`
      : `${exUpper} Selected · Model Uses Aggregate Market OI`;

  const filteredHeatmap: MarketDataLiquidationHeatmap =
    exUpper === 'ALL'
      ? bundle.liquidationHeatmap
      : buildLiquidationHeatmap({
          livePrice: bundle.overview.price,
          high24h: bundle.overview.high24h,
          low24h: bundle.overview.low24h,
          estimatedZones: bundle.estimatedLiquidationZones,
          liquidations: {
            ...bundle.liquidations,
            recentOrders: filteredRecentOrders,
          },
          scopeLabel: heatmapScopeLabel,
          scaleFactor: exScaleFactor,
          nowIso: bundle.liquidationHeatmap.meta.timestamp,
        });

  return {
    ...bundle,
    contractFilter,
    exchangeFilter: exUpper,
    openInterest: {
      ...bundle.openInterest,
      totalUsd: oiByEx.length > 0 ? filteredTotalOi : null,
      byExchange: oiByEx,
    },
    liquidity: {
      ...bundle.liquidity,
      venues: filteredVenues,
    },
    funding: {
      ...bundle.funding,
      byExchange: filteredFundEx,
    },
    liquidations: {
      ...bundle.liquidations,
      byExchange24h: filteredLiq24,
      byExchange1h: filteredLiq1h,
      recentOrders: filteredRecentOrders,
    },
    liquidationHeatmap: filteredHeatmap,
    exchangeComparison:
      exUpper === 'ALL' ? bundle.exchangeComparison : bundle.exchangeComparison.filter((r) => r.exchange === exUpper),
  };
}

export async function getMarketIntelligence(
  rawSymbol: string,
  options: {
    interval?: string;
    exchange?: string;
    contractType?: 'ALL' | 'PERPETUAL' | 'DELIVERY';
    forceRefresh?: boolean;
  } = {}
): Promise<MarketDataBundle> {
  const interval = options.interval || '1H';
  const exchangeFilter = (options.exchange || 'ALL').toUpperCase();
  const contractFilter = options.contractType || 'ALL';
  const info = resolveCryptoCoinInfo(rawSymbol);

  if (!info.isCrypto || !info.coin || !info.binanceFut) {
    try {
      return await buildNonCryptoMarketBundle(info.symbol, interval);
    } catch {
      const quote = await getMarketQuote(info.symbol).catch(() => null);
      return createNonCryptoBundle(info.symbol, interval, quote);
    }
  }

  const cacheKey = `${info.coin}:${interval}`;
  const now = Date.now();
  const cached = bundleCache.get(cacheKey);
  if (!options.forceRefresh && cached && cached.expiresAt > now) {
    return applyBundleFilters(cached.bundle, exchangeFilter, contractFilter);
  }

  let promise = inflightBundles.get(cacheKey);
  if (!promise) {
    promise = (async () => {
      try {
        const fresh = await fetchFreshCryptoBundle(info.symbol, info.coin!, info.binanceFut!, interval);
        bundleCache.set(cacheKey, {
          bundle: fresh,
          expiresAt: Date.now() + FRESH_TTL_MS,
          staleUntil: Date.now() + STALE_TTL_MS,
        });
        return fresh;
      } catch (err) {
        if (cached && cached.staleUntil > Date.now()) {
          const reason = err instanceof Error ? err.message : 'Upstream timeout';
          const staleBundle: MarketDataBundle = {
            ...cached.bundle,
            overview: {
              ...cached.bundle.overview,
              meta: { ...cached.bundle.overview.meta, status: 'STALE', reason: `Stale cache (${reason})` },
            },
            aiContext: {
              ...cached.bundle.aiContext,
              status: 'STALE',
              limitations: [...cached.bundle.aiContext.limitations, `Serving cached snapshot (${reason})`],
            },
          };
          return staleBundle;
        }
        throw err;
      } finally {
        inflightBundles.delete(cacheKey);
      }
    })();
    inflightBundles.set(cacheKey, promise);
  }

  const resolved = await promise;
  return applyBundleFilters(resolved, exchangeFilter, contractFilter);
}

/**
 * Fast, non-throwing Market Data lookup for the TA & AI analysis pipeline.
 * Works automatically even if the user never opens the MARKET DATA page.
 */
export async function getMarketDataForAi(rawSymbol: string, timeframe = '1H'): Promise<MarketDataAiContext> {
  const info = resolveCryptoCoinInfo(rawSymbol);
  if (!info.isCrypto || !info.coin) {
    try {
      const bundle = await Promise.race([
        buildNonCryptoMarketBundle(info.symbol, timeframe),
        new Promise<MarketDataBundle>((_, reject) =>
          setTimeout(() => reject(new Error('Forex/Metals market intelligence timeout')), 4500)
        ),
      ]);
      return bundle.aiContext;
    } catch {
      return createNonCryptoBundle(info.symbol, timeframe, null).aiContext;
    }
  }

  const tfNorm = ['5m', '15m', '30m', '1H', '4H', '1D'].includes(timeframe) ? timeframe : '1H';
  try {
    const bundle = await Promise.race([
      getMarketIntelligence(info.symbol, { interval: tfNorm }),
      new Promise<MarketDataBundle>((_, reject) =>
        setTimeout(() => reject(new Error('Market Data AI fetch timeout')), 4500)
      ),
    ]);
    return bundle.aiContext;
  } catch (err) {
    return {
      available: false,
      status: 'UNAVAILABLE',
      coin: info.coin,
      symbol: info.symbol,
      timestamp: new Date().toISOString(),
      sentiment: 'UNAVAILABLE',
      verdictLabel: 'UNAVAILABLE',
      sentimentReason: err instanceof Error ? err.message : 'Market Data feed temporarily unavailable',
      scoreBias: 0,
      confirmations: [],
      bullishConfirmations: [],
      bearishConfirmations: [],
      conflicts: [],
      limitations: ['Market Data derivatives feeds timed out; analysis relies on verified price action & technicals only.'],
      compactSummary: `Market Data (${info.coin}): TEMPORARILY UNAVAILABLE (${err instanceof Error ? err.message : 'timeout'}).`,
      coverage: {
        oiExchanges: 0,
        fundingExchanges: 0,
        liquidityVenues: 0,
        liquidationExchanges: 0,
        summary: 'Temporarily unavailable due to upstream timeout',
      },
      freshness: {
        status: 'UNAVAILABLE',
        updatedAt: new Date().toISOString(),
        ageSec: null,
        staleFeeds: [],
        unavailableFeeds: ['All Derivatives Feeds'],
      },
      metricFacts: [],
      metrics: {
        totalOiUsd: null,
        oiChange1hPct: null,
        oiChange4hPct: null,
        oiChange24hPct: null,
        fundingOiWeighted8h: null,
        accountLongPct: null,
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
  }
}
