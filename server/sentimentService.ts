import crypto from 'node:crypto';
import type {
  AssetCategory,
  Candle,
  CotPositioningData,
  CurrencyStrengthItem,
  EconomicEvent,
  FearGreedData,
  FuturesContractTelemetry,
  InstitutionalSentimentData,
  NewsSentimentItem,
  NewsSentimentSummary,
  RetailSentimentData,
  SentimentAiContext,
  SentimentAlertRule,
  SentimentAnalysisBundle,
  SentimentBias,
  SentimentComparisonItem,
  SentimentConfidenceLevel,
  SentimentDivergenceItem,
  SentimentHistoryPoint,
  SentimentHistoryTimeframe,
  SentimentMarketType,
  SentimentStrengthLabel,
  SentimentTimeframeSummary,
  SocialSentimentData,
  Timeframe,
} from '../src/types/trading.ts';
import {
  getEconomicCalendar,
  getFastTargetedQuotes,
  getMarketCandles,
  getMarketQuote,
  INSTRUMENTS,
  resolveMarketSymbol,
} from './marketData.ts';
import { getMarketIntelligence } from './marketIntelligence.ts';
import {
  buildRateDifferential,
  computeCurrencyStrengthMatrix,
  fetchCftcCotPositioning,
  fetchFuturesContractTelemetry,
} from './forexMetalsIntelligence.ts';
import {
  appendSentimentHistoryPoint,
  getSentimentHistorySeries,
  listSentimentAlerts,
  updateSentimentAlert,
} from './store.ts';

const SENTIMENT_CACHE_TTL_MS = 35_000;
const FEED_CACHE_TTL_MS = 180_000;

const bundleCache = new Map<string, { bundle: SentimentAnalysisBundle; expiresAt: number }>();
const inflightBundle = new Map<string, Promise<SentimentAnalysisBundle>>();

interface ParsedRssItem {
  title: string;
  link?: string;
  pubDateIso: string;
  source: string;
}

let fngCache: { data: FearGreedData; history: Array<{ ts: string; value: number }>; expiresAt: number } | null = null;
const rssCache = new Map<string, { items: ParsedRssItem[]; unavailableReason?: string; expiresAt: number }>();
let redditCryptoCache: {
  available: boolean;
  posts: Array<{ title: string; score: number; numComments: number; createdUtc: number; url?: string }>;
  reason?: string;
  expiresAt: number;
} | null = null;

const ALL_TIMEFRAMES: Timeframe[] = [
  '1m',
  '3m',
  '5m',
  '15m',
  '30m',
  '1H',
  '2H',
  '4H',
  '6H',
  '12H',
  '1D',
  '1W',
  '1M',
];

const MATRIX_BASE_TIMEFRAMES: Timeframe[] = ['5m', '15m', '1H', '4H', '1D', '1W'];

export function normalizeSentimentTimeframe(raw?: string): Timeframe {
  const val = String(raw || '').trim();
  const found = ALL_TIMEFRAMES.find((tf) => tf.toLowerCase() === val.toLowerCase());
  return found || '1H';
}

function getTimeframeHorizon(tf: Timeframe): {
  horizon: 'SCALP' | 'SWING' | 'MACRO';
  label: string;
  lookbackBars: number;
  momentumSensitivity: number;
} {
  if (tf === '1m' || tf === '3m' || tf === '5m' || tf === '15m' || tf === '30m') {
    return {
      horizon: 'SCALP',
      label: `${tf} Intraday Scalp Horizon (emphasizes live positioning, price/volume tape & fresh headlines)`,
      lookbackBars: 18,
      momentumSensitivity: 14,
    };
  }
  if (tf === '1H' || tf === '2H' || tf === '4H' || tf === '6H' || tf === '12H') {
    return {
      horizon: 'SWING',
      label: `${tf} Swing Horizon (balanced institutional positioning, currency/OI flow & structure momentum)`,
      lookbackBars: 16,
      momentumSensitivity: 10,
    };
  }
  return {
    horizon: 'MACRO',
    label: `${tf} Macro Horizon (prioritizes CFTC COT / top-trader bias, Fear & Greed & central-bank trend)`,
    lookbackBars: 14,
    momentumSensitivity: 6,
  };
}

function analyzeCandleMomentumForTimeframe(
  candles: Candle[],
  tf: Timeframe
): {
  available: boolean;
  momentumPct: number | null;
  score: number | null;
  bias: SentimentBias | 'UNAVAILABLE';
} {
  if (!Array.isArray(candles) || candles.length < 10) {
    return { available: false, momentumPct: null, score: null, bias: 'UNAVAILABLE' };
  }
  const spec = getTimeframeHorizon(tf);
  const tail = candles.slice(-Math.min(candles.length, spec.lookbackBars + 4));
  const first = tail[0];
  const last = tail[tail.length - 1];
  if (!first || !last || first.close <= 0) {
    return { available: false, momentumPct: null, score: null, bias: 'UNAVAILABLE' };
  }
  const pctMove = ((last.close - first.close) / first.close) * 100;
  const closes = tail.map((c) => c.close);
  const sma = closes.reduce((a, b) => a + b, 0) / closes.length;
  const smaDistPct = sma > 0 ? ((last.close - sma) / sma) * 100 : 0;

  let greenBars = 0;
  let redBars = 0;
  for (const c of tail.slice(-10)) {
    if (c.close > c.open) greenBars += 1;
    else if (c.close < c.open) redBars += 1;
  }
  const barSkew = (greenBars - redBars) / Math.max(1, greenBars + redBars);
  const rawScore = 50 + clamp(pctMove * spec.momentumSensitivity, -24, 24) + clamp(smaDistPct * (spec.momentumSensitivity * 1.1), -12, 12) + barSkew * 9;
  const score = Math.round(clamp(rawScore, 10, 90));
  const bias: SentimentBias = score >= 56 ? 'BULLISH' : score <= 44 ? 'BEARISH' : 'NEUTRAL';
  return {
    available: true,
    momentumPct: Number(pctMove.toFixed(2)),
    score,
    bias,
  };
}

function computeStrengthAndConfidence(
  score: number,
  coveragePct: number
): {
  strengthPct: number;
  strengthLabel: SentimentStrengthLabel;
  confidenceLevel: SentimentConfidenceLevel;
} {
  const strengthPct = Math.min(100, Math.round(Math.abs(score - 50) * 2));
  const strengthLabel: SentimentStrengthLabel =
    strengthPct >= 44 ? 'STRONG' : strengthPct >= 18 ? 'MODERATE' : 'WEAK';
  const confidenceLevel: SentimentConfidenceLevel =
    coveragePct >= 75 ? 'HIGH' : coveragePct >= 45 ? 'MEDIUM' : 'LOW';
  return { strengthPct, strengthLabel, confidenceLevel };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRssXml(xml: string, sourceName: string): ParsedRssItem[] {
  const items: ParsedRssItem[] = [];
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  for (const block of itemMatches.slice(0, 30)) {
    const titleMatch = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const linkMatch = block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i);
    const dateMatch =
      block.match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i) ||
      block.match(/<dc:date\b[^>]*>([\s\S]*?)<\/dc:date>/i) ||
      block.match(/<updated\b[^>]*>([\s\S]*?)<\/updated>/i);

    const title = titleMatch ? decodeXmlEntities(titleMatch[1]) : '';
    if (!title || title.length < 6) continue;
    const linkRaw = linkMatch ? decodeXmlEntities(linkMatch[1]) : undefined;
    const pubRaw = dateMatch ? decodeXmlEntities(dateMatch[1]) : '';
    const parsedMs = pubRaw ? Date.parse(pubRaw) : NaN;
    const pubDateIso = Number.isFinite(parsedMs) ? new Date(parsedMs).toISOString() : new Date().toISOString();

    items.push({
      title,
      link: linkRaw && /^https?:\/\//i.test(linkRaw) ? linkRaw : undefined,
      pubDateIso,
      source: sourceName,
    });
  }
  return items;
}

async function fetchRssFeed(url: string, sourceName: string): Promise<{ items: ParsedRssItem[]; unavailableReason?: string }> {
  const cached = rssCache.get(url);
  if (cached && cached.expiresAt > Date.now()) {
    return { items: cached.items, unavailableReason: cached.unavailableReason };
  }
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'AH-TRADING-Sentiment/1.0 (+https://ahtraders.local)',
        Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
      signal: AbortSignal.timeout(4800),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const text = await res.text();
    const items = parseRssXml(text, sourceName);
    rssCache.set(url, { items, expiresAt: Date.now() + FEED_CACHE_TTL_MS });
    return { items };
  } catch (err) {
    const reason = err instanceof Error ? err.message : `${sourceName} RSS unreachable`;
    if (cached && cached.items.length > 0) {
      return { items: cached.items, unavailableReason: `Cached (${reason})` };
    }
    rssCache.set(url, { items: [], unavailableReason: reason, expiresAt: Date.now() + 60_000 });
    return { items: [], unavailableReason: reason };
  }
}

async function fetchCryptoFearAndGreed(): Promise<{
  data: FearGreedData;
  history: Array<{ ts: string; value: number }>;
}> {
  if (fngCache && fngCache.expiresAt > Date.now()) {
    return { data: fngCache.data, history: fngCache.history };
  }
  const nowIso = new Date().toISOString();
  try {
    const res = await fetch('https://api.alternative.me/fng/?limit=30', {
      headers: { Accept: 'application/json', 'User-Agent': 'AH-TRADING/1.0' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as {
      data?: Array<{ value?: string; value_classification?: string; timestamp?: string }>;
    };
    const rows = Array.isArray(json.data) ? json.data : [];
    const latest = rows[0];
    const prev = rows[1];
    const val = latest?.value !== undefined ? Number(latest.value) : NaN;
    if (!Number.isFinite(val)) throw new Error('Malformed Fear & Greed payload');

    const prevVal = prev?.value !== undefined && Number.isFinite(Number(prev.value)) ? Number(prev.value) : null;
    const tsIso = latest?.timestamp ? new Date(Number(latest.timestamp) * 1000).toISOString() : nowIso;
    const freshnessSec = Math.max(0, Math.round((Date.now() - Date.parse(tsIso)) / 1000));

    const history = rows
      .map((r) => ({
        ts: r.timestamp ? new Date(Number(r.timestamp) * 1000).toISOString() : nowIso,
        value: Number(r.value),
      }))
      .filter((h) => Number.isFinite(h.value))
      .reverse();

    const data: FearGreedData = {
      meta: {
        status: freshnessSec > 172_800 ? 'STALE' : 'LIVE',
        source: 'Alternative.me Crypto Fear & Greed Index',
        timestamp: tsIso,
        freshnessSec,
        methodologyNote:
          'Verified crypto market composite (volatility, momentum/volume, dominance, and market survey trends). Updated daily.',
      },
      available: true,
      value: val,
      classification: latest?.value_classification || (val >= 75 ? 'Extreme Greed' : val >= 55 ? 'Greed' : val <= 25 ? 'Extreme Fear' : val <= 45 ? 'Fear' : 'Neutral'),
      previousValue: prevVal,
      change: prevVal !== null ? Number((val - prevVal).toFixed(1)) : null,
      isCryptoNative: true,
    };
    fngCache = { data, history, expiresAt: Date.now() + 15 * 60_000 };
    return { data, history };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Alternative.me unreachable';
    if (fngCache) {
      return { data: fngCache.data, history: fngCache.history };
    }
    return {
      data: {
        meta: {
          status: 'UNAVAILABLE',
          source: 'Alternative.me Crypto Fear & Greed Index',
          timestamp: nowIso,
          freshnessSec: null,
          methodologyNote: 'Verified external crypto Fear & Greed feed.',
          unavailableReason: reason,
        },
        available: false,
        value: null,
        classification: 'Unavailable',
        previousValue: null,
        change: null,
        isCryptoNative: true,
      },
      history: [],
    };
  }
}

async function fetchRedditCryptoSocial(): Promise<{
  available: boolean;
  posts: Array<{ title: string; score: number; numComments: number; createdUtc: number; url?: string }>;
  reason?: string;
}> {
  if (redditCryptoCache && redditCryptoCache.expiresAt > Date.now()) {
    return redditCryptoCache;
  }
  try {
    const res = await fetch('https://www.reddit.com/r/CryptoCurrency/hot.json?limit=25', {
      headers: {
        'User-Agent': 'web:AH-TRADING-Sentiment:1.0',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) throw new Error(`Reddit HTTP ${res.status}`);
    const json = (await res.json()) as {
      data?: {
        children?: Array<{
          data?: {
            title?: string;
            score?: number;
            num_comments?: number;
            created_utc?: number;
            permalink?: string;
            stickied?: boolean;
          };
        }>;
      };
    };
    const posts = (json.data?.children || [])
      .map((c) => c.data)
      .filter((d): d is NonNullable<typeof d> => Boolean(d && d.title && !d.stickied))
      .map((d) => ({
        title: String(d.title),
        score: Number(d.score || 0),
        numComments: Number(d.num_comments || 0),
        createdUtc: Number(d.created_utc || Math.floor(Date.now() / 1000)),
        url: d.permalink ? `https://www.reddit.com${d.permalink}` : undefined,
      }));
    if (posts.length === 0) throw new Error('No Reddit crypto posts returned');
    redditCryptoCache = { available: true, posts, expiresAt: Date.now() + 5 * 60_000 };
    return redditCryptoCache;
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Reddit public API unavailable';
    redditCryptoCache = { available: false, posts: [], reason, expiresAt: Date.now() + 120_000 };
    return redditCryptoCache;
  }
}

const BULLISH_TERMS = [
  'rally', 'surge', 'soar', 'breakout', 'bullish', 'gains', 'inflow', 'inflows', 'etf approval',
  'adoption', 'accumulate', 'accumulation', 'upgrade', 'institutional buying', 'rebound', 'recovery',
  'beats', 'stronger than expected', 'higher', 'support holds', 'upside', 'record high', 'ath',
  'easing', 'rate cut', 'dovish', 'stimulus', 'safe haven demand', 'gold climbs', 'gold jumps',
];

const BEARISH_TERMS = [
  'crash', 'plunge', 'drop', 'slump', 'bearish', 'selloff', 'sell-off', 'outflow', 'outflows',
  'hack', 'exploit', 'lawsuit', 'sec sues', 'ban', 'crackdown', 'liquidation', 'liquidations',
  'bankruptcy', 'default', 'recession', 'hawkish', 'rate hike', 'tightening', 'misses',
  'weaker than expected', 'downside', 'breakdown', 'fear', 'panic', 'gold falls', 'gold drops',
];

const USD_BULLISH_MACRO = ['hawkish fed', 'fed hike', 'hotter cpi', 'hot cpi', 'stronger payrolls', 'nfp beats', 'usd rises', 'dollar climbs', 'treasury yields jump', 'yields surge'];
const USD_BEARISH_MACRO = ['dovish fed', 'fed cut', 'rate cut', 'cooler cpi', 'cpi cools', 'weak nfp', 'unemployment rises', 'usd drops', 'dollar slides', 'yields fall'];

function detectAffectedAssets(text: string, market: SentimentMarketType, currentSymbol: string): string[] {
  const lower = text.toLowerCase();
  const matched = new Set<string>();
  const checks: Array<[RegExp, string]> = [
    [/\b(bitcoin|btc)\b/i, 'BTCUSD'],
    [/\b(ethereum|eth|ether)\b/i, 'ETHUSD'],
    [/\b(solana|sol)\b/i, 'SOLUSD'],
    [/\b(xrp|ripple)\b/i, 'XRPUSDT'],
    [/\b(bnb|binance)\b/i, 'BNBUSDT'],
    [/\b(doge|dogecoin)\b/i, 'DOGEUSDT'],
    [/\b(gold|xau|bullion|comex)\b/i, 'XAUUSD'],
    [/\b(silver|xag)\b/i, 'XAGUSD'],
    [/\b(eur|euro|ecb|lagarde|eurusd|eur\/usd)\b/i, 'EURUSD'],
    [/\b(gbp|sterling|pound|boe|bailey|gbpusd|gbp\/usd)\b/i, 'GBPUSD'],
    [/\b(jpy|yen|boj|ueda|usdjpy|usd\/jpy)\b/i, 'USDJPY'],
    [/\b(aud|aussie|rba|audusd|aud\/usd)\b/i, 'AUDUSD'],
    [/\b(cad|loonie|boc|usdcad|usd\/cad)\b/i, 'USDCAD'],
    [/\b(chf|franc|snb|usdchf|usd\/chf)\b/i, 'USDCHF'],
    [/\b(nzd|kiwi|rbnz|nzdusd|nzd\/usd)\b/i, 'NZDUSD'],
    [/\b(usd|fed|fomc|powell|cpi|nfp|nonfarm|payroll|dollar|dxy)\b/i, 'USD'],
    [/\b(nasdaq|nas100|us100|tech stocks|qqq)\b/i, 'US100'],
    [/\b(dow|us30|djia|s&p|equities|stocks)\b/i, 'US30'],
  ];
  for (const [rx, tag] of checks) {
    if (rx.test(lower)) matched.add(tag);
  }
  if (matched.size === 0) {
    matched.add(market === 'CRYPTO' ? 'CRYPTO' : currentSymbol);
  }
  return Array.from(matched).slice(0, 4);
}

function classifyHeadline(
  title: string,
  market: SentimentMarketType,
  symbol: string
): { classification: SentimentBias; impact: 'HIGH' | 'MEDIUM' | 'LOW'; rationale: string } {
  const lower = title.toLowerCase();
  let bull = 0;
  let bear = 0;
  const hitReasons: string[] = [];

  for (const t of BULLISH_TERMS) {
    if (lower.includes(t)) {
      bull += 1;
      if (hitReasons.length < 2) hitReasons.push(`+${t}`);
    }
  }
  for (const t of BEARISH_TERMS) {
    if (lower.includes(t)) {
      bear += 1;
      if (hitReasons.length < 2) hitReasons.push(`-${t}`);
    }
  }

  // Macro USD polarity adjustment for Forex, Gold/Metals & Indices
  if (market !== 'CRYPTO') {
    const usdBull = USD_BULLISH_MACRO.some((k) => lower.includes(k));
    const usdBear = USD_BEARISH_MACRO.some((k) => lower.includes(k));
    const isEquityIndex = symbol === 'US100' || symbol === 'NAS100' || symbol === 'US30';
    const isUsdQuote = symbol === 'XAUUSD' || symbol === 'XAGUSD' || (symbol.length === 6 && symbol.endsWith('USD'));
    const isUsdBase = symbol === 'DXY' || (symbol.length === 6 && symbol.startsWith('USD'));

    if (usdBull) {
      if (isEquityIndex) {
        bear += 2;
        hitReasons.push(`Higher yields / hawkish USD pressure on ${symbol}`);
      } else if (isUsdQuote) {
        bear += 2;
        hitReasons.push(`USD strength headwind for ${symbol}`);
      } else if (isUsdBase) {
        bull += 2;
        hitReasons.push(`USD strength tailwind for ${symbol}`);
      }
    }
    if (usdBear) {
      if (isEquityIndex) {
        bull += 2;
        hitReasons.push(`Dovish Fed / softer USD tailwind for ${symbol}`);
      } else if (isUsdQuote) {
        bull += 2;
        hitReasons.push(`USD softness tailwind for ${symbol}`);
      } else if (isUsdBase) {
        bear += 2;
        hitReasons.push(`USD softness headwind for ${symbol}`);
      }
    }
  }

  const highImpactKeywords = [
    'fomc', 'fed', 'interest rate', 'cpi', 'inflation', 'nfp', 'payroll', 'gdp', 'unemployment',
    'ecb', 'boe', 'boj', 'sec', 'etf', 'fedspeak', 'powell', 'lagarde', 'tariffs', 'hack', 'nasdaq', 'dow',
  ];
  const impact: 'HIGH' | 'MEDIUM' | 'LOW' = highImpactKeywords.some((k) => lower.includes(k))
    ? 'HIGH'
    : bull > 0 || bear > 0
    ? 'MEDIUM'
    : 'LOW';

  let classification: SentimentBias = 'NEUTRAL';
  if (bull > bear) classification = 'BULLISH';
  else if (bear > bull) classification = 'BEARISH';

  return {
    classification,
    impact,
    rationale:
      hitReasons.length > 0
        ? `Lexicon match: ${hitReasons.join(', ')}`
        : 'Informational / mixed macro headline without strong directional polarity.',
  };
}

function classifyCalendarEvent(ev: EconomicEvent, symbol: string): NewsSentimentItem | null {
  if (!ev.title || !ev.dateIso) return null;
  const currency = ev.currency.toUpperCase();
  const base = symbol.slice(0, 3);
  const quote = symbol === 'XAUUSD' || symbol === 'XAGUSD' ? 'USD' : symbol.slice(3, 6);
  const relevant = currency === 'USD' || currency === base || currency === quote || ev.impact === 'HIGH';
  if (!relevant) return null;

  let classification: SentimentBias = 'NEUTRAL';
  let rationale = `Scheduled ${currency} ${ev.impact} macro event (Forecast ${ev.forecast} · Prev ${ev.previous})`;

  if (ev.actual && ev.forecast && ev.forecast !== '—') {
    const actualNum = parseFloat(ev.actual.replace(/[^0-9.-]/g, ''));
    const fcNum = parseFloat(ev.forecast.replace(/[^0-9.-]/g, ''));
    if (Number.isFinite(actualNum) && Number.isFinite(fcNum) && actualNum !== fcNum) {
      const lowerTitle = ev.title.toLowerCase();
      const inverseMetric = lowerTitle.includes('unemployment') || lowerTitle.includes('claims');
      const currencyPositive = inverseMetric ? actualNum < fcNum : actualNum > fcNum;

      if (currency === base) {
        classification = currencyPositive ? 'BULLISH' : 'BEARISH';
      } else if (currency === quote) {
        classification = currencyPositive ? 'BEARISH' : 'BULLISH';
      }
      rationale = `Actual ${ev.actual} vs Forecast ${ev.forecast} (${currencyPositive ? `${currency} stronger` : `${currency} softer`})`;
    }
  }

  return {
    id: `cal-${ev.id}`,
    title: `${currency} · ${ev.title}${ev.actual ? ` (Actual ${ev.actual})` : ` (Fcst ${ev.forecast})`}`,
    source: ev.source || 'ForexFactory Calendar',
    publishedAt: ev.dateIso,
    affectedAssets: [currency === 'USD' && symbol !== 'USDJPY' && symbol !== 'USDCAD' && symbol !== 'USDCHF' ? symbol : currency],
    classification,
    impact: ev.impact,
    rationale,
  };
}

function resolveSentimentTarget(
  rawMarket?: string,
  rawSymbol?: string
): { market: SentimentMarketType; symbol: string; instrumentName: string; category: AssetCategory } {
  const cleanedSym = rawSymbol ? resolveMarketSymbol(rawSymbol.trim().toUpperCase()) : '';
  const instBySym = cleanedSym ? INSTRUMENTS.find((i) => i.symbol === cleanedSym) : undefined;
  const mktUpper = rawMarket ? rawMarket.trim().toUpperCase() : '';

  let targetCategory: AssetCategory | 'ALL' =
    mktUpper === 'CRYPTO'
      ? 'CRYPTO'
      : mktUpper === 'FOREX'
      ? 'FOREX'
      : mktUpper === 'GOLD'
      ? 'GOLD'
      : mktUpper === 'INDEX'
      ? 'INDEX'
      : mktUpper === 'ALL'
      ? 'ALL'
      : instBySym?.category || 'CRYPTO';

  let inst = instBySym;
  if (targetCategory === 'ALL') {
    if (!inst) inst = INSTRUMENTS[0];
  } else if (targetCategory === 'CRYPTO') {
    if (!inst || inst.category !== 'CRYPTO') {
      inst = INSTRUMENTS.find((i) => i.symbol === 'BTCUSD') || INSTRUMENTS.find((i) => i.category === 'CRYPTO');
    }
  } else if (targetCategory === 'FOREX') {
    if (!inst || (inst.category !== 'FOREX' && inst.category !== 'GOLD')) {
      inst = INSTRUMENTS.find((i) => i.symbol === 'EURUSD') || INSTRUMENTS.find((i) => i.category === 'FOREX');
    }
  } else if (targetCategory === 'GOLD') {
    if (!inst || inst.category !== 'GOLD') {
      inst = INSTRUMENTS.find((i) => i.symbol === 'XAUUSD') || INSTRUMENTS.find((i) => i.category === 'GOLD');
    }
  } else if (targetCategory === 'INDEX') {
    if (!inst || inst.category !== 'INDEX') {
      inst = INSTRUMENTS.find((i) => i.symbol === 'US100') || INSTRUMENTS.find((i) => i.category === 'INDEX');
    }
  }

  const finalInst = inst || INSTRUMENTS[0];
  const market: SentimentMarketType =
    mktUpper === 'ALL'
      ? finalInst.category
      : targetCategory === 'ALL'
      ? finalInst.category
      : finalInst.category;

  return {
    market,
    symbol: finalInst.symbol,
    instrumentName: finalInst.name,
    category: finalInst.category,
  };
}

function getSupportedSentimentSymbols(market: SentimentMarketType) {
  if (market === 'ALL') {
    return INSTRUMENTS.map((i) => ({
      symbol: i.symbol,
      name: i.name,
      category: i.category,
    }));
  }
  if (market === 'FOREX') {
    return INSTRUMENTS.filter((i) => i.category === 'FOREX' || i.category === 'GOLD').map((i) => ({
      symbol: i.symbol,
      name: i.name,
      category: i.category,
    }));
  }
  return INSTRUMENTS.filter((i) => i.category === market).map((i) => ({
    symbol: i.symbol,
    name: i.name,
    category: i.category,
  }));
}

async function computeForexMacroMood(nowIso: string): Promise<FearGreedData> {
  try {
    const quotes = await getFastTargetedQuotes(['DXY', 'XAUUSD', 'USDJPY', 'US100'], 2400).catch(() => []);
    const bySym = new Map(quotes.map((q) => [q.symbol, q]));
    const dxy = bySym.get('DXY');
    const xau = bySym.get('XAUUSD');
    const us100 = bySym.get('US100');
    const usdjpy = bySym.get('USDJPY');

    if (!dxy && !us100 && !xau) {
      return {
        meta: {
          status: 'UNAVAILABLE',
          source: 'AH Macro Risk Mood (Internal Estimate)',
          timestamp: nowIso,
          freshnessSec: null,
          methodologyNote: 'Cross-asset risk-on/risk-off proxy (equities, JPY carry, DXY, safe-haven Gold).',
          unavailableReason: 'Macro reference quotes temporarily unavailable.',
        },
        available: false,
        value: null,
        classification: 'Unavailable',
        previousValue: null,
        change: null,
        isCryptoNative: false,
      };
    }

    // Higher US100 + higher USDJPY (carry appetite) + lower DXY/Gold panic -> higher risk appetite ("Greed"/Risk-On)
    let score = 50;
    if (us100) score += clamp(us100.change24hPct * 8, -18, 18);
    if (usdjpy) score += clamp(usdjpy.change24hPct * 6, -12, 12);
    if (dxy) score -= clamp(dxy.change24hPct * 10, -12, 12);
    if (xau) score -= clamp(xau.change24hPct * 4, -8, 8);
    const val = Math.round(clamp(score, 8, 92));

    const classification =
      val >= 68
        ? 'Risk-On (Macro Greed)'
        : val >= 55
        ? 'Mild Risk-On'
        : val <= 32
        ? 'Risk-Off (Safe-Haven Fear)'
        : val <= 45
        ? 'Cautious Risk-Off'
        : 'Balanced Macro Mood';

    return {
      meta: {
        status: 'ESTIMATED',
        source: 'AH Macro Risk Mood (Internal Estimate)',
        timestamp: nowIso,
        freshnessSec: 0,
        methodologyNote:
          'Estimated cross-asset macro risk appetite derived from live US100, USDJPY carry, DXY, and Gold safe-haven flows. Distinct from Crypto Fear & Greed.',
      },
      available: true,
      value: val,
      classification,
      previousValue: null,
      change: null,
      isCryptoNative: false,
    };
  } catch (err) {
    return {
      meta: {
        status: 'UNAVAILABLE',
        source: 'AH Macro Risk Mood (Internal Estimate)',
        timestamp: nowIso,
        freshnessSec: null,
        methodologyNote: 'Cross-asset macro risk mood model.',
        unavailableReason: err instanceof Error ? err.message : 'Macro feed error',
      },
      available: false,
      value: null,
      classification: 'Unavailable',
      previousValue: null,
      change: null,
      isCryptoNative: false,
    };
  }
}

function evaluateSentimentAlertsForBundle(
  bundle: SentimentAnalysisBundle,
  previousScore: number | null
): SentimentAlertRule[] {
  const rules = listSentimentAlerts();
  const triggered: SentimentAlertRule[] = [];
  const nowIso = new Date().toISOString();

  for (const rule of rules) {
    if (!rule.active) continue;
    if (rule.symbol !== bundle.symbol) continue;
    if (rule.market !== 'ALL' && rule.market !== bundle.market && rule.market !== bundle.category) continue;

    // Cooldown 15 minutes per rule
    if (rule.lastTriggeredAt && Date.now() - Date.parse(rule.lastTriggeredAt) < 15 * 60_000) {
      continue;
    }

    let hitReason = '';
    const score = bundle.dashboard.score;
    const fngVal = bundle.fearGreed.available ? bundle.fearGreed.value : null;

    if (rule.condition === 'EXTREME_GREED') {
      const checkVal = fngVal ?? score;
      if (checkVal >= (rule.threshold || 75)) {
        hitReason = `${bundle.symbol} reached Extreme Greed (${checkVal}/100 >= ${rule.threshold || 75})`;
      }
    } else if (rule.condition === 'EXTREME_FEAR') {
      const checkVal = fngVal ?? score;
      if (checkVal <= (rule.threshold || 25)) {
        hitReason = `${bundle.symbol} reached Extreme Fear (${checkVal}/100 <= ${rule.threshold || 25})`;
      }
    } else if (rule.condition === 'SCORE_ABOVE' && score >= rule.threshold) {
      hitReason = `${bundle.symbol} Sentiment Score rose above ${rule.threshold} (now ${score}/100)`;
    } else if (rule.condition === 'SCORE_BELOW' && score <= rule.threshold) {
      hitReason = `${bundle.symbol} Sentiment Score fell below ${rule.threshold} (now ${score}/100)`;
    } else if (rule.condition === 'RAPID_SHIFT' && previousScore !== null) {
      const delta = Math.abs(score - previousScore);
      if (delta >= (rule.threshold || 10)) {
        hitReason = `${bundle.symbol} rapid sentiment shift of ${delta.toFixed(1)} pts (${previousScore} -> ${score})`;
      }
    } else if (rule.condition === 'DIVERGENCE' && bundle.divergences.some((d) => d.severity === 'HIGH')) {
      const topDiv = bundle.divergences.find((d) => d.severity === 'HIGH');
      hitReason = `${bundle.symbol} Sentiment Divergence: ${topDiv?.title || 'Retail vs Institutional conflict'}`;
    }

    if (hitReason) {
      const updated = updateSentimentAlert(rule.id, {
        lastTriggeredAt: nowIso,
        lastMessage: hitReason,
      });
      if (updated) triggered.push(updated);
    }
  }
  return triggered;
}

export async function getSentimentAnalysis(options: {
  market?: string;
  symbol?: string;
  timeframe?: SentimentHistoryTimeframe;
  analysisTimeframe?: Timeframe | string;
  forceRefresh?: boolean;
}): Promise<{ bundle: SentimentAnalysisBundle; triggeredAlerts: SentimentAlertRule[] }> {
  const target = resolveSentimentTarget(options.market, options.symbol);
  const historyTf: SentimentHistoryTimeframe = ['1H', '4H', '12H', '24H', '7D', '30D'].includes(
    String(options.timeframe || '24H')
  )
    ? (options.timeframe as SentimentHistoryTimeframe)
    : '24H';
  const analysisTf = normalizeSentimentTimeframe(options.analysisTimeframe);
  const cacheKey = `${target.category}:${target.symbol}:${analysisTf}`;
  const histKey = `${target.category}:${target.symbol}`;

  if (!options.forceRefresh) {
    const cached = bundleCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      const historySeries = getSentimentHistorySeries(histKey, historyTf);
      return {
        bundle: {
          ...cached.bundle,
          historyTimeframe: historyTf,
          history: historySeries,
        },
        triggeredAlerts: [],
      };
    }
  }

  let promise = inflightBundle.get(cacheKey);
  if (!promise) {
    promise = buildSentimentBundle(
      target.category,
      target.symbol,
      target.instrumentName,
      historyTf,
      analysisTf
    ).finally(() => {
      inflightBundle.delete(cacheKey);
    });
    inflightBundle.set(cacheKey, promise);
  }

  const fresh = await promise;
  bundleCache.set(cacheKey, { bundle: fresh, expiresAt: Date.now() + SENTIMENT_CACHE_TTL_MS });

  const prevHistory = getSentimentHistorySeries(histKey, '24H');
  const prevScore = prevHistory.length >= 2 ? prevHistory[prevHistory.length - 2].score : null;
  const triggeredAlerts = evaluateSentimentAlertsForBundle(fresh, prevScore);

  return {
    bundle: {
      ...fresh,
      historyTimeframe: historyTf,
      history: getSentimentHistorySeries(histKey, historyTf),
    },
    triggeredAlerts,
  };
}

async function fetchMultiTimeframeCandlesSummary(
  symbol: string,
  selectedTf: Timeframe,
  baseScoreWithoutTf: number,
  coveragePct: number
): Promise<{
  selectedSummary: SentimentTimeframeSummary;
  matrix: SentimentTimeframeSummary[];
}> {
  const tfList = Array.from(new Set<Timeframe>([selectedTf, ...MATRIX_BASE_TIMEFRAMES]));
  const candleResults = await Promise.allSettled(
    tfList.map((tf) =>
      Promise.race([
        getMarketCandles(symbol, tf),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Candle timeout')), 3200)),
      ])
    )
  );

  const summaries = new Map<Timeframe, SentimentTimeframeSummary>();
  tfList.forEach((tf, idx) => {
    const res = candleResults[idx];
    const spec = getTimeframeHorizon(tf);
    const candles = res?.status === 'fulfilled' ? res.value.candles : [];
    const momentum = analyzeCandleMomentumForTimeframe(candles, tf);
    // Blend core sentiment feeds with verified timeframe candle momentum (never fabricating candles if unavailable)
    const candleWeight =
      spec.horizon === 'SCALP' ? 0.36 : spec.horizon === 'SWING' ? 0.25 : 0.16;
    const score = momentum.score !== null
      ? Math.round(clamp(baseScoreWithoutTf * (1 - candleWeight) + momentum.score * candleWeight, 4, 96))
      : baseScoreWithoutTf;
    const bias: SentimentBias = score >= 57 ? 'BULLISH' : score <= 43 ? 'BEARISH' : 'NEUTRAL';
    const sc = computeStrengthAndConfidence(score, momentum.available ? Math.min(100, coveragePct + 10) : coveragePct);
    summaries.set(tf, {
      timeframe: tf,
      score,
      bias,
      strengthLabel: sc.strengthLabel,
      confidenceLevel: sc.confidenceLevel,
      horizonNote: spec.label,
      priceMomentumPct: momentum.momentumPct,
      candleTrendBias: momentum.bias,
      sourceCoveragePct: coveragePct,
    });
  });

  const selectedSummary = summaries.get(selectedTf)!;
  const matrix = tfList.map((tf) => summaries.get(tf)!);
  return { selectedSummary, matrix };
}

async function buildSentimentBundle(
  category: AssetCategory,
  symbol: string,
  instrumentName: string,
  historyTimeframe: SentimentHistoryTimeframe,
  analysisTimeframe: Timeframe
): Promise<SentimentAnalysisBundle> {
  const nowIso = new Date().toISOString();
  const baseAsset = symbol.replace(/(USDT|USD)$/, '');
  const market: SentimentMarketType = category;
  const tfHorizon = getTimeframeHorizon(analysisTimeframe);
  const probabilityDisclaimer =
    'Sentiment Score (0–100) reflects crowd positioning, institutional flows, and macro/news tone — NOT trade win probability or investment guarantee.';

  if (market === 'CRYPTO') {
    const [
      quoteRes,
      intelRes,
      fngRes,
      coindeskRes,
      cointelegraphRes,
      redditRes,
    ] = await Promise.allSettled([
      getMarketQuote(symbol),
      getMarketIntelligence(symbol, { interval: '1H' }),
      fetchCryptoFearAndGreed(),
      fetchRssFeed('https://www.coindesk.com/arc/outboundfeeds/rss/', 'CoinDesk'),
      fetchRssFeed('https://cointelegraph.com/rss', 'Cointelegraph'),
      fetchRedditCryptoSocial(),
    ]);

    const quote = quoteRes.status === 'fulfilled' ? quoteRes.value : null;
    const intel = intelRes.status === 'fulfilled' ? intelRes.value : null;
    const fng = fngRes.status === 'fulfilled' ? fngRes.value : await fetchCryptoFearAndGreed();
    const coindesk = coindeskRes.status === 'fulfilled' ? coindeskRes.value : { items: [], unavailableReason: 'Feed timeout' };
    const cointelegraph = cointelegraphRes.status === 'fulfilled' ? cointelegraphRes.value : { items: [], unavailableReason: 'Feed timeout' };
    const reddit = redditRes.status === 'fulfilled' ? redditRes.value : { available: false, posts: [], reason: 'Reddit timeout' };

    const price = intel?.overview.price ?? quote?.price ?? null;
    const change24hPct = intel?.overview.change24hPct ?? quote?.change24hPct ?? null;

    // 1. Retail Sentiment (Exchange Retail Account L/S — explicitly scoped to reporting exchanges)
    const acc = intel?.longShort.accounts;
    const retailAvailable = Boolean(acc && acc.longPct !== null && acc.shortPct !== null && acc.nExchanges > 0);
    const retailLongPct = retailAvailable ? acc!.longPct! : null;
    const retailShortPct = retailAvailable ? acc!.shortPct! : null;
    const lsHist = intel?.longShort.history || [];
    let retailChangePct: number | null = null;
    if (lsHist.length >= 2) {
      const firstRatio = lsHist[0].globalAccountRatio;
      const lastRatio = lsHist[lsHist.length - 1].globalAccountRatio;
      if (firstRatio && lastRatio && firstRatio > 0) {
        retailChangePct = Number((((lastRatio - firstRatio) / firstRatio) * 100).toFixed(2));
      }
    }

    let contrarianSignal: RetailSentimentData['contrarianSignal'] = 'UNAVAILABLE';
    let crowdLabel = 'Retail exchange account positioning unavailable';
    if (retailLongPct !== null) {
      if (retailLongPct >= 63) {
        contrarianSignal = 'BEARISH_CONTRARIAN';
        crowdLabel = `Retail Crowded Long (${retailLongPct.toFixed(1)}% Long on reporting venues — squeeze risk below)`;
      } else if (retailLongPct <= 37) {
        contrarianSignal = 'BULLISH_CONTRARIAN';
        crowdLabel = `Retail Crowded Short (${retailShortPct?.toFixed(1)}% Short on reporting venues — short-squeeze potential)`;
      } else {
        contrarianSignal = 'NEUTRAL';
        crowdLabel = `Balanced Retail Crowd (${retailLongPct.toFixed(1)}% Long / ${retailShortPct?.toFixed(1)}% Short)`;
      }
    }

    const retail: RetailSentimentData = {
      meta: {
        status: retailAvailable ? intel!.longShort.meta.status : 'UNAVAILABLE',
        source: acc?.nExchanges ? `Exchange Account Long/Short (${acc.nExchanges} venue${acc.nExchanges > 1 ? 's' : ''})` : 'Crypto Exchange Accounts',
        timestamp: intel?.longShort.meta.timestamp || nowIso,
        freshnessSec: intel?.longShort.meta.ageSec ?? null,
        methodologyNote:
          'Tracks verified exchange-reported global account Long/Short counts. Represents reporting perpetual venues only — not 100% of global spot/OTC volume.',
        unavailableReason: retailAvailable ? undefined : 'Exchange retail account L/S feed temporarily unavailable.',
      },
      available: retailAvailable,
      longPct: retailLongPct,
      shortPct: retailShortPct,
      longShortRatio: acc?.ratio ?? null,
      changePct: retailChangePct,
      contrarianSignal,
      crowdLabel,
      brokerDisclaimer:
        'Exchange-specific account L/S reflects reporting derivatives venues only and does not represent every global exchange or OTC desk.',
      venues: (acc?.byExchange || []).map((ex) => ({
        venue: ex.exchange,
        longPct: ex.longPct,
        shortPct: ex.shortPct,
        ratio: ex.ratio,
        updatedAt: ex.updatedAt,
      })),
    };

    // 2. Institutional / Top Trader Positioning
    const topPos = intel?.longShort.topPositions;
    const topAcc = intel?.longShort.topAccounts;
    const topLongPct = topPos?.longPct ?? topAcc?.longPct ?? null;
    const topShortPct = topPos?.shortPct ?? topAcc?.shortPct ?? null;
    const topRatio = topPos?.ratio ?? topAcc?.ratio ?? null;
    const hasTop = topLongPct !== null && topShortPct !== null;
    const oiChange24 = intel?.openInterest.change24hPct ?? null;
    const funding8h = intel?.funding.oiWeighted8h ?? null;

    let instBias: InstitutionalSentimentData['bias'] = 'UNAVAILABLE';
    if (hasTop) {
      instBias = topLongPct! >= 54 ? 'BULLISH' : topLongPct! <= 46 ? 'BEARISH' : 'NEUTRAL';
    } else if (oiChange24 !== null && change24hPct !== null) {
      instBias = change24hPct > 0.5 && oiChange24 > 1 ? 'BULLISH' : change24hPct < -0.5 && oiChange24 > 1 ? 'BEARISH' : 'NEUTRAL';
    }

    const institutional: InstitutionalSentimentData = {
      meta: {
        status: hasTop || (intel?.openInterest.nExchanges || 0) > 0 ? 'LIVE' : 'UNAVAILABLE',
        source: hasTop
          ? `Exchange Top Trader Positions + Multi-Venue Futures OI (${intel?.openInterest.nExchanges || 0} venues)`
          : 'Multi-Venue Derivatives OI',
        timestamp: intel?.openInterest.meta.timestamp || nowIso,
        freshnessSec: intel?.openInterest.meta.ageSec ?? null,
        methodologyNote:
          'Combines top-margin trader position bias, OI-weighted perpetual funding, and multi-exchange open interest flow.',
      },
      available: hasTop || (intel?.openInterest.nExchanges || 0) > 0,
      bias: instBias,
      reportDate: nowIso.slice(0, 10),
      delayDisclosure: 'Real-time exchange derivatives snapshots (30s–60s polling cycle).',
      commercialLong: null,
      commercialShort: null,
      commercialNet: null,
      nonCommercialLong: null,
      nonCommercialShort: null,
      nonCommercialNet: null,
      openInterestContracts: null,
      topTraderLongPct: topLongPct,
      topTraderShortPct: topShortPct,
      topTraderRatio: topRatio,
      futuresFlowNote:
        intel && intel.openInterest.totalUsd
          ? `Global Perpetual OI $${(intel.openInterest.totalUsd / 1e9).toFixed(2)}B (${oiChange24 !== null ? `${oiChange24 >= 0 ? '+' : ''}${oiChange24.toFixed(2)}% 24h` : '24h N/A'}) · OI-Weighted Funding ${funding8h !== null ? `${(funding8h * 100).toFixed(4)}%` : 'N/A'}`
          : 'Exchange futures OI telemetry unavailable.',
      exchangeBreakdown: (intel?.exchangeComparison || []).slice(0, 8).map((row) => ({
        exchange: row.exchange,
        longPct: row.topPositionLongPct ?? row.accountLongPct,
        shortPct:
          row.topPositionLongPct !== null
            ? Number((100 - row.topPositionLongPct).toFixed(1))
            : row.accountLongPct !== null
            ? Number((100 - row.accountLongPct).toFixed(1))
            : null,
        oiUsd: row.oiUsd,
        funding8hPct: row.fundingRate8h !== null ? Number((row.fundingRate8h * 100).toFixed(4)) : null,
      })),
    };

    // 3. News Sentiment Engine (Verified CoinDesk + Cointelegraph RSS)
    const rawRss = [...coindesk.items, ...cointelegraph.items]
      .sort((a, b) => Date.parse(b.pubDateIso) - Date.parse(a.pubDateIso));
    const symNeedle = baseAsset.toLowerCase();
    const relevantRss = rawRss.filter((item) => {
      const l = item.title.toLowerCase();
      if (l.includes(symNeedle)) return true;
      if (baseAsset === 'BTC' && l.includes('bitcoin')) return true;
      if (baseAsset === 'ETH' && (l.includes('ethereum') || l.includes('ether'))) return true;
      if (baseAsset === 'SOL' && l.includes('solana')) return true;
      return l.includes('bitcoin') || l.includes('crypto') || l.includes('sec') || l.includes('etf') || l.includes('fed');
    });
    const newsPool = (relevantRss.length >= 6 ? relevantRss : rawRss).slice(0, 18);
    const newsItems: NewsSentimentItem[] = newsPool.map((item, idx) => {
      const cls = classifyHeadline(item.title, 'CRYPTO', symbol);
      return {
        id: `news-cr-${idx}-${crypto.createHash('md5').update(item.title).digest('hex').slice(0, 8)}`,
        title: item.title,
        source: item.source,
        publishedAt: item.pubDateIso,
        affectedAssets: detectAffectedAssets(item.title, 'CRYPTO', symbol),
        classification: cls.classification,
        impact: cls.impact,
        url: item.link,
        rationale: cls.rationale,
      };
    });

    const bullCount = newsItems.filter((n) => n.classification === 'BULLISH').length;
    const bearCount = newsItems.filter((n) => n.classification === 'BEARISH').length;
    const neuCount = newsItems.filter((n) => n.classification === 'NEUTRAL').length;
    const newsScore = newsItems.length > 0 ? Math.round(clamp(50 + ((bullCount - bearCount) / newsItems.length) * 45, 5, 95)) : null;

    const news: NewsSentimentSummary = {
      meta: {
        status: newsItems.length > 0 ? 'LIVE' : 'UNAVAILABLE',
        source: 'CoinDesk & Cointelegraph RSS Feeds',
        timestamp: nowIso,
        freshnessSec: newsItems[0] ? Math.max(0, Math.round((Date.now() - Date.parse(newsItems[0].publishedAt)) / 1000)) : null,
        methodologyNote:
          'Deterministic keyword & macro-catalyst classification on verified live crypto RSS headlines. No fabricated news.',
        unavailableReason:
          newsItems.length === 0
            ? [coindesk.unavailableReason, cointelegraph.unavailableReason].filter(Boolean).join('; ') || 'No RSS headlines available'
            : undefined,
      },
      available: newsItems.length > 0,
      bullishCount: bullCount,
      bearishCount: bearCount,
      neutralCount: neuCount,
      overallBias: newsScore === null ? 'UNAVAILABLE' : newsScore >= 56 ? 'BULLISH' : newsScore <= 44 ? 'BEARISH' : 'NEUTRAL',
      score: newsScore,
      items: newsItems,
    };

    // 4. Social Sentiment (Verified Reddit /r/CryptoCurrency — strictly separated from Forex)
    const socialHighlights = reddit.posts.slice(0, 10).map((p) => {
      const cls = classifyHeadline(p.title, 'CRYPTO', symbol);
      return {
        title: `${p.title} (${p.score} pts · ${p.numComments} comments)`,
        source: 'Reddit r/CryptoCurrency',
        publishedAt: new Date(p.createdUtc * 1000).toISOString(),
        sentiment: cls.classification,
      };
    });
    const socBull = socialHighlights.filter((s) => s.sentiment === 'BULLISH').length;
    const socBear = socialHighlights.filter((s) => s.sentiment === 'BEARISH').length;
    const totalDiscussions = reddit.posts.reduce((accSum, p) => accSum + 1 + p.numComments, 0);
    const socScore = socialHighlights.length > 0 ? Math.round(clamp(50 + ((socBull - socBear) / socialHighlights.length) * 45, 5, 95)) : null;

    const social: SocialSentimentData = {
      meta: {
        status: reddit.available ? 'LIVE' : 'UNAVAILABLE',
        source: 'Reddit r/CryptoCurrency Public Feed',
        timestamp: nowIso,
        freshnessSec: reddit.available ? 60 : null,
        methodologyNote:
          'Measures verified community post & comment discussion volume and headline polarity on r/CryptoCurrency.',
        unavailableReason: reddit.available ? undefined : reddit.reason || 'Social feed unavailable',
      },
      available: reddit.available,
      market: 'CRYPTO',
      score: socScore,
      bias: socScore === null ? 'UNAVAILABLE' : socScore >= 56 ? 'BULLISH' : socScore <= 44 ? 'BEARISH' : 'NEUTRAL',
      discussionVolume: totalDiscussions,
      volumeChangePct: null,
      positiveSharePct: socialHighlights.length > 0 ? Number(((socBull / socialHighlights.length) * 100).toFixed(1)) : null,
      negativeSharePct: socialHighlights.length > 0 ? Number(((socBear / socialHighlights.length) * 100).toFixed(1)) : null,
      topics: Array.from(new Set(reddit.posts.flatMap((p) => detectAffectedAssets(p.title, 'CRYPTO', symbol)))).slice(0, 6),
      highlights: socialHighlights,
    };

    // 5. Weighted Composite Sentiment Dashboard Score
    const components: Array<{
      component: string;
      status: 'LIVE' | 'ESTIMATED' | 'UNAVAILABLE';
      weightPct: number;
      contributionScore: number | null;
      source: string;
    }> = [];

    const isScalpTf = tfHorizon.horizon === 'SCALP';
    const isMacroTf = tfHorizon.horizon === 'MACRO';

    const instScoreVal =
      topLongPct !== null
        ? clamp(50 + (topLongPct - 50) * 1.4, 5, 95)
        : intel?.aiContext.available
        ? clamp(50 + intel.aiContext.scoreBias * 2.5, 10, 90)
        : null;
    components.push({
      component: 'Institutional & Top Trader Positioning',
      status: instScoreVal !== null ? 'LIVE' : 'UNAVAILABLE',
      weightPct: isMacroTf ? 35 : isScalpTf ? 26 : 30,
      contributionScore: instScoreVal !== null ? Math.round(instScoreVal) : null,
      source: institutional.meta.source,
    });

    // Contrarian retail adjustment blended mildly (moderate crowd strength vs extreme crowding penalty)
    const retailScoreVal =
      retailLongPct !== null
        ? retailLongPct >= 68
          ? clamp(42 - (retailLongPct - 68) * 1.1, 12, 48) // extreme retail long = bearish contrarian pressure
          : retailLongPct <= 32
          ? clamp(58 + (32 - retailLongPct) * 1.1, 52, 88) // extreme retail short = bullish contrarian pressure
          : retailLongPct
        : null;
    components.push({
      component: 'Retail Positioning (Contrarian-Adjusted)',
      status: retailScoreVal !== null ? 'LIVE' : 'UNAVAILABLE',
      weightPct: isScalpTf ? 24 : isMacroTf ? 15 : 20,
      contributionScore: retailScoreVal !== null ? Math.round(retailScoreVal) : null,
      source: retail.meta.source,
    });

    components.push({
      component: 'Crypto Fear & Greed Index',
      status: fng.data.available ? 'LIVE' : 'UNAVAILABLE',
      weightPct: isMacroTf ? 25 : isScalpTf ? 12 : 20,
      contributionScore: fng.data.value,
      source: fng.data.meta.source,
    });

    components.push({
      component: 'Verified News Polarity',
      status: news.available ? 'LIVE' : 'UNAVAILABLE',
      weightPct: isScalpTf ? 20 : 15,
      contributionScore: news.score,
      source: news.meta.source,
    });

    components.push({
      component: 'Social Discussion Sentiment',
      status: social.available ? 'LIVE' : 'UNAVAILABLE',
      weightPct: isScalpTf ? 18 : isMacroTf ? 10 : 15,
      contributionScore: social.score,
      source: social.meta.source,
    });

    const activeComps = components.filter((c) => c.contributionScore !== null);
    const totalWeight = activeComps.reduce((s, c) => s + c.weightPct, 0);
    const baseCompositeScore =
      totalWeight > 0
        ? Math.round(activeComps.reduce((s, c) => s + c.contributionScore! * (c.weightPct / totalWeight), 0))
        : 50;

    const connectedSourcesCount = activeComps.length;
    const totalSourcesCount = components.length;
    const coveragePct = Math.round((connectedSourcesCount / totalSourcesCount) * 100);

    const tfMatrixRes = await fetchMultiTimeframeCandlesSummary(
      symbol,
      analysisTimeframe,
      baseCompositeScore,
      coveragePct
    );
    const overallScore = tfMatrixRes.selectedSummary.score;
    const overallBias: SentimentBias = overallScore >= 58 ? 'BULLISH' : overallScore <= 42 ? 'BEARISH' : 'NEUTRAL';
    const marketMood =
      overallScore >= 72
        ? 'Strong Bullish Euphoria'
        : overallScore >= 58
        ? 'Constructive Bullish'
        : overallScore <= 28
        ? 'Risk-Off Capitulation / Fear'
        : overallScore <= 42
        ? 'Defensive Bearish'
        : 'Balanced / Two-Way Consolidation';

    const { strengthPct, strengthLabel, confidenceLevel } = computeStrengthAndConfidence(
      overallScore,
      tfMatrixRes.selectedSummary.sourceCoveragePct
    );

    // Bullish / Bearish / Neutral % breakdown derived from active component distribution (sums cleanly to 100%)
    const bullPct = Math.round(clamp(overallScore * 0.85, 5, 85));
    const bearPct = Math.round(clamp((100 - overallScore) * 0.85, 5, 85));
    const neutralPct = Math.max(0, 100 - bullPct - bearPct);

    // 6. Sentiment Divergences
    const divergences: SentimentDivergenceItem[] = [];
    if (retailLongPct !== null && topLongPct !== null && Math.abs(retailLongPct - topLongPct) >= 12) {
      const retailMoreBullish = retailLongPct > topLongPct;
      divergences.push({
        id: 'div-retail-inst',
        type: 'RETAIL_VS_INSTITUTIONAL',
        severity: 'HIGH',
        title: retailMoreBullish ? 'Retail Long vs Top Trader Caution' : 'Top Traders Long vs Retail Skepticism',
        detail: `Retail Accounts ${retailLongPct.toFixed(1)}% Long vs Top Margin Traders ${topLongPct.toFixed(1)}% Long.`,
        signalImplication: retailMoreBullish
          ? 'Crowded retail longs vulnerable to stop-run flush if price loses intraday support.'
          : 'Smart-money positioning leans long while retail remains cautious — potential upside squeeze.',
      });
    }
    if (retailLongPct !== null && retailLongPct >= 66) {
      divergences.push({
        id: 'div-crowded-long',
        type: 'CROWDED_LONG',
        severity: 'HIGH',
        title: 'Crowded Retail Long Warning',
        detail: `${retailLongPct.toFixed(1)}% of reporting accounts hold Long exposure on ${baseAsset}.`,
        signalImplication: 'Elevated long-liquidation flush risk unless spot demand accelerates.',
      });
    } else if (retailLongPct !== null && retailLongPct <= 34) {
      divergences.push({
        id: 'div-crowded-short',
        type: 'CROWDED_SHORT',
        severity: 'HIGH',
        title: 'Crowded Retail Short Squeeze Setup',
        detail: `Retail shorts stand at ${retailShortPct?.toFixed(1)}% across reporting venues.`,
        signalImplication: 'High short-covering fuel if price reclaims key resistance.',
      });
    }
    if (fng.data.available && fng.data.value !== null) {
      if (fng.data.value <= 25) {
        divergences.push({
          id: 'div-ext-fear',
          type: 'EXTREME_FEAR',
          severity: 'MEDIUM',
          title: `Extreme Fear (${fng.data.value}/100)`,
          detail: 'Crypto Fear & Greed Index is in Extreme Fear territory.',
          signalImplication: 'Historically aligns with contrarian accumulation zones once technical BOS confirms.',
        });
      } else if (fng.data.value >= 75) {
        divergences.push({
          id: 'div-ext-greed',
          type: 'EXTREME_GREED',
          severity: 'MEDIUM',
          title: `Extreme Greed (${fng.data.value}/100)`,
          detail: 'Crypto Fear & Greed Index indicates overheated greed.',
          signalImplication: 'Tighten trailing stops and avoid chasing extended breakouts.',
        });
      }
    }
    if (change24hPct !== null && Math.abs(change24hPct) >= 2 && ((change24hPct > 2 && overallScore < 44) || (change24hPct < -2 && overallScore > 56))) {
      divergences.push({
        id: 'div-price-sent',
        type: 'PRICE_VS_SENTIMENT',
        severity: 'MEDIUM',
        title: 'Price Action vs Sentiment Divergence',
        detail: `${symbol} 24h price change is ${change24hPct >= 0 ? '+' : ''}${change24hPct.toFixed(2)}% while composite sentiment reads ${overallScore}/100 (${overallBias}).`,
        signalImplication: 'Verify higher-timeframe market structure before committing full size.',
      });
    }

    const histKey = `CRYPTO:${symbol}`;
    const histSeries = appendSentimentHistoryPoint(histKey, {
      timestamp: nowIso,
      score: overallScore,
      bullishPct: bullPct,
      bearishPct: bearPct,
      neutralPct,
      price,
      retailLongPct,
    });
    const prevPoint = histSeries.length >= 2 ? histSeries[histSeries.length - 2] : null;
    const trendDelta = prevPoint ? Number((overallScore - prevPoint.score).toFixed(1)) : 0;
    const trendDirection: 'RISING' | 'FALLING' | 'FLAT' =
      trendDelta >= 2 ? 'RISING' : trendDelta <= -2 ? 'FALLING' : 'FLAT';

    // Non-overlapping Sentiment AI Context (excludes raw OI/Funding/L-S already evaluated in MarketDataAiContext)
    const supportingReasons: string[] = [];
    const warningReasons: string[] = [];
    if (fng.data.available && fng.data.value !== null) {
      supportingReasons.push(`Crypto Fear & Greed: ${fng.data.value}/100 (${fng.data.classification})`);
    }
    if (news.available) {
      supportingReasons.push(`Crypto News (${newsItems.length} headlines): ${bullCount} Bullish / ${bearCount} Bearish`);
    }
    if (social.available) {
      supportingReasons.push(`Reddit r/CryptoCurrency: ${social.bias} (${socBull} Bull vs ${socBear} Bear)`);
    }
    if (tfMatrixRes.selectedSummary.priceMomentumPct !== null) {
      supportingReasons.push(`${analysisTimeframe} Price Momentum: ${tfMatrixRes.selectedSummary.priceMomentumPct >= 0 ? '+' : ''}${tfMatrixRes.selectedSummary.priceMomentumPct}% (${tfMatrixRes.selectedSummary.candleTrendBias})`);
    }
    for (const d of divergences.filter((x) => x.severity === 'HIGH')) {
      warningReasons.push(`${d.title}: ${d.signalImplication}`);
    }

    const aiIntegration: SentimentAiContext = {
      available: connectedSourcesCount > 0,
      market: 'CRYPTO',
      symbol,
      score: overallScore,
      bias: overallBias,
      moodLabel: marketMood,
      summary: `${analysisTimeframe} Sentiment ${overallScore}/100 (${overallBias} · ${strengthLabel} · ${marketMood}) | Coverage ${coveragePct}% (${connectedSourcesCount}/${totalSourcesCount} feeds)`,
      supportingReasons,
      warningReasons,
      freshnessStatus: connectedSourcesCount >= 3 ? 'LIVE' : connectedSourcesCount > 0 ? 'STALE' : 'UNAVAILABLE',
      dataCoverageLabel: `${connectedSourcesCount}/${totalSourcesCount} verified feeds active (${analysisTimeframe})`,
    };

    const bundle: SentimentAnalysisBundle = {
      market: 'CRYPTO',
      category: 'CRYPTO',
      symbol,
      instrumentName,
      analysisTimeframe,
      price,
      priceChange24hPct: change24hPct,
      updatedAt: nowIso,
      dashboard: {
        overallBias,
        score: overallScore,
        bullishPct: bullPct,
        bearishPct: bearPct,
        neutralPct,
        marketMood,
        strengthPct,
        strengthLabel,
        confidenceLevel,
        probabilityDisclaimer,
        trendDirection,
        trendDelta,
        coveragePct,
        connectedSourcesCount,
        totalSourcesCount,
        freshnessLabel: connectedSourcesCount >= 3 ? 'LIVE (<60s)' : 'PARTIAL COVERAGE',
        methodology:
          `${tfHorizon.label}. Weighted blend of reporting exchange Top Trader Positioning, Contrarian-Adjusted Retail L/S, Alternative.me Fear & Greed, Verified RSS News Polarity, Social Discussion, and verified ${analysisTimeframe} price momentum. Missing feeds re-normalize automatically without fabricated scores.`,
        componentWeights: components,
      },
      timeframeSentiment: tfMatrixRes.selectedSummary,
      multiTimeframeMatrix: tfMatrixRes.matrix,
      retail,
      institutional,
      news,
      social,
      fearGreed: fng.data,
      currencyStrength: [],
      divergences,
      historyTimeframe,
      history: getSentimentHistorySeries(histKey, historyTimeframe),
      aiIntegration,
      supportedSymbols: getSupportedSentimentSymbols('ALL'),
    };

    return bundle;
  }

  // ========================================================
  // FOREX, METALS (XAUUSD / XAGUSD) & INDICES (DXY / US100 / US30) PIPELINE
  // ========================================================
  const isIndex = category === 'INDEX';
  const isEquityIndex = symbol === 'US100' || symbol === 'NAS100' || symbol === 'US30';
  const isGold = category === 'GOLD';
  const marketScopeLabel = isIndex ? 'Stock Indices & USD Macro' : isGold ? 'Precious Metals Spot & COMEX' : 'OTC Spot FX Market';

  const [
    quoteRes,
    dxyRes,
    cotRes,
    futuresRes,
    strengthRes,
    forexliveRes,
    calendarRes,
    macroMoodRes,
  ] = await Promise.allSettled([
    getMarketQuote(symbol),
    getMarketQuote('DXY'),
    fetchCftcCotPositioning(symbol),
    fetchFuturesContractTelemetry(symbol),
    computeCurrencyStrengthMatrix(),
    fetchRssFeed('https://www.forexlive.com/feed/news', 'ForexLive'),
    getEconomicCalendar(),
    computeForexMacroMood(nowIso),
  ]);

  const quote = quoteRes.status === 'fulfilled' ? quoteRes.value : null;
  const dxyQuote = dxyRes.status === 'fulfilled' ? dxyRes.value : null;
  const cot: CotPositioningData =
    cotRes.status === 'fulfilled'
      ? cotRes.value
      : await fetchCftcCotPositioning(symbol);
  const futures: FuturesContractTelemetry =
    futuresRes.status === 'fulfilled'
      ? futuresRes.value
      : await fetchFuturesContractTelemetry(symbol);
  const currencyStrength: CurrencyStrengthItem[] =
    strengthRes.status === 'fulfilled' ? strengthRes.value : [];
  const forexlive =
    forexliveRes.status === 'fulfilled'
      ? forexliveRes.value
      : { items: [], unavailableReason: 'ForexLive timeout' };
  const calendar =
    calendarRes.status === 'fulfilled'
      ? calendarRes.value
      : { events: [], source: 'ForexFactory', fetchedAt: nowIso, unavailableReason: 'Calendar timeout' };
  const macroMood: FearGreedData =
    macroMoodRes.status === 'fulfilled'
      ? macroMoodRes.value
      : await computeForexMacroMood(nowIso);

  const price = quote?.price ?? null;
  const change24hPct = quote?.change24hPct ?? null;

  // 1. Retail Sentiment (STRICT HONESTY: No global OTC FX/CFD retail aggregator exists; never fabricate!)
  const retail: RetailSentimentData = {
    meta: {
      status: 'UNAVAILABLE',
      source: marketScopeLabel,
      timestamp: nowIso,
      freshnessSec: null,
      methodologyNote: isIndex
        ? 'Spot Index CFDs trade via decentralized broker books without a single public global retail positioning feed.'
        : 'Spot Forex and Metals execute in a decentralized OTC interbank/broker network with no centralized retail positioning feed.',
      unavailableReason: isIndex
        ? 'Global OTC CFD retail Long/Short % is unavailable for equity indices; AH TRADING displays verified CFTC futures COT & macro mood without fabricating broker crowd ratios.'
        : 'Centralized retail Long/Short % is unavailable for OTC Spot FX/Metals; AH TRADING never invents synthetic retail ratios or extrapolates a single broker as the global market.',
    },
    available: false,
    longPct: null,
    shortPct: null,
    longShortRatio: null,
    changePct: null,
    contrarianSignal: 'UNAVAILABLE',
    crowdLabel: isIndex ? 'Index CFD — Broker-Agnostic Retail Positioning Unavailable' : 'OTC Market — Broker-Agnostic Retail Positioning Unavailable',
    brokerDisclaimer:
      'Because OTC Forex, Metals, and Index CFDs have no central retail clearinghouse, any broker retail percentage reflects only that single broker’s client book — never the entire global market.',
    venues: [],
  };

  // 2. Institutional Sentiment (CFTC COT Legacy + CME/COMEX/CBOT/ICE Futures + Rate Differential)
  let instBias: InstitutionalSentimentData['bias'] = 'UNAVAILABLE';
  let cotBullScore: number | null = null;
  if (cot.available && cot.netLongPct !== null) {
    const cotIsQuote =
      !isIndex &&
      !isGold &&
      symbol.startsWith('USD') &&
      symbol.length === 6 &&
      cot.marketName.toUpperCase().includes(symbol.slice(3, 6) === 'JPY' ? 'YEN' : symbol.slice(3, 6) === 'CHF' ? 'FRANC' : 'CANADIAN');
    const pairLongPct = cotIsQuote ? 100 - cot.netLongPct : cot.netLongPct;
    cotBullScore = Math.round(clamp(50 + (pairLongPct - 50) * 1.1, 10, 90));
    instBias = pairLongPct >= 54 ? 'BULLISH' : pairLongPct <= 46 ? 'BEARISH' : 'NEUTRAL';
  }

  const rateDiff = !isIndex ? buildRateDifferential(symbol) : null;
  const institutional: InstitutionalSentimentData = {
    meta: {
      status: cot.available ? 'STALE' : futures.available ? 'LIVE' : 'UNAVAILABLE',
      source: cot.available ? cot.source : futures.label,
      timestamp: nowIso,
      freshnessSec: cot.reportDate ? Math.max(0, Math.round((Date.now() - Date.parse(cot.reportDate)) / 1000)) : null,
      methodologyNote:
        'Uses verified CFTC Commitment of Traders (Commercial Hedgers & Non-Commercial Large Speculators) plus CME/COMEX/CBOT/ICE listed futures telemetry.',
      unavailableReason: cot.available ? undefined : cot.reason || 'CFTC COT feed unavailable',
    },
    available: cot.available || futures.available,
    bias: instBias,
    cotMarketName: cot.marketName,
    reportDate: cot.reportDate,
    delayDisclosure: cot.delayDisclosure,
    commercialLong: cot.commercialLong,
    commercialShort: cot.commercialShort,
    commercialNet: cot.commercialNet,
    nonCommercialLong: cot.nonCommercialLong,
    nonCommercialShort: cot.nonCommercialShort,
    nonCommercialNet: cot.nonCommercialNet,
    openInterestContracts: cot.openInterestContracts,
    topTraderLongPct: cot.netLongPct,
    topTraderShortPct: cot.netShortPct,
    topTraderRatio:
      cot.nonCommercialLong !== null && cot.nonCommercialShort !== null && cot.nonCommercialShort > 0
        ? Number((cot.nonCommercialLong / cot.nonCommercialShort).toFixed(2))
        : null,
    futuresFlowNote: [
      futures.available
        ? `${futures.label}: Price ${futures.price ?? '—'} · Vol ${futures.volume?.toLocaleString() ?? '—'}`
        : `${futures.label}: Telemetry unavailable`,
      rateDiff ? `Carry: ${rateDiff.note}` : '',
    ]
      .filter(Boolean)
      .join(' | '),
    exchangeBreakdown: futures.available
      ? [
          {
            exchange: futures.exchangeName,
            longPct: cot.netLongPct,
            shortPct: cot.netShortPct,
            oiUsd: cot.openInterestContracts,
            funding8hPct: rateDiff?.differentialPct ?? null,
          },
        ]
      : [],
  };

  // 3. News Sentiment Engine (ForexLive RSS + ForexFactory Calendar)
  const fxNeedleBase = isIndex ? (symbol === 'DXY' ? 'dollar' : symbol === 'US30' ? 'dow' : 'nasdaq') : symbol.slice(0, 3).toLowerCase();
  const fxNeedleQuote =
    symbol === 'XAUUSD'
      ? 'gold'
      : symbol === 'XAGUSD'
      ? 'silver'
      : isEquityIndex
      ? 'stocks'
      : symbol === 'DXY'
      ? 'dxy'
      : symbol.slice(3, 6).toLowerCase();
  const sortedFxRss = [...forexlive.items].sort((a, b) => Date.parse(b.pubDateIso) - Date.parse(a.pubDateIso));
  const prioritizedRss = sortedFxRss.filter((item) => {
    const l = item.title.toLowerCase();
    return (
      l.includes(fxNeedleBase) ||
      l.includes(fxNeedleQuote) ||
      l.includes('usd') ||
      l.includes('fed') ||
      l.includes('cpi') ||
      l.includes('ecb') ||
      l.includes('boe') ||
      l.includes('boj') ||
      l.includes('gold') ||
      l.includes('equities') ||
      l.includes('nasdaq') ||
      l.includes('yields')
    );
  });
  const rssNewsItems: NewsSentimentItem[] = (prioritizedRss.length >= 6 ? prioritizedRss : sortedFxRss)
    .slice(0, 14)
    .map((item, idx) => {
      const cls = classifyHeadline(item.title, category, symbol);
      return {
        id: `news-fx-${idx}-${crypto.createHash('md5').update(item.title).digest('hex').slice(0, 8)}`,
        title: item.title,
        source: item.source,
        publishedAt: item.pubDateIso,
        affectedAssets: detectAffectedAssets(item.title, category, symbol),
        classification: cls.classification,
        impact: cls.impact,
        url: item.link,
        rationale: cls.rationale,
      };
    });

  const calItems: NewsSentimentItem[] = calendar.events
    .map((ev) => classifyCalendarEvent(ev, isEquityIndex ? 'USDUSD' : symbol))
    .filter((item): item is NewsSentimentItem => Boolean(item))
    .slice(0, 8);

  const newsItems = [...rssNewsItems, ...calItems].sort(
    (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)
  );
  const bullCount = newsItems.filter((n) => n.classification === 'BULLISH').length;
  const bearCount = newsItems.filter((n) => n.classification === 'BEARISH').length;
  const neuCount = newsItems.filter((n) => n.classification === 'NEUTRAL').length;
  const directionalTotal = bullCount + bearCount;
  const newsScore =
    newsItems.length > 0
      ? Math.round(clamp(50 + ((bullCount - bearCount) / Math.max(3, directionalTotal || newsItems.length)) * 40, 8, 92))
      : null;

  const news: NewsSentimentSummary = {
    meta: {
      status: newsItems.length > 0 ? 'LIVE' : 'UNAVAILABLE',
      source: 'ForexLive News RSS + ForexFactory Economic Calendar',
      timestamp: nowIso,
      freshnessSec: rssNewsItems[0] ? Math.max(0, Math.round((Date.now() - Date.parse(rssNewsItems[0].publishedAt)) / 1000)) : null,
      methodologyNote:
        'Analyzes live central bank, CPI/NFP/GDP calendar releases and ForexLive headlines relative to instrument & macro polarity.',
      unavailableReason:
        newsItems.length === 0
          ? [forexlive.unavailableReason, calendar.unavailableReason].filter(Boolean).join('; ') || 'No macro news available'
          : undefined,
    },
    available: newsItems.length > 0,
    bullishCount: bullCount,
    bearishCount: bearCount,
    neutralCount: neuCount,
    overallBias: newsScore === null ? 'UNAVAILABLE' : newsScore >= 55 ? 'BULLISH' : newsScore <= 45 ? 'BEARISH' : 'NEUTRAL',
    score: newsScore,
    items: newsItems,
  };

  // 4. Institutional & Analyst Market Discussion (Strictly non-crypto social)
  const fxHighlights = sortedFxRss.slice(0, 6).map((item) => {
    const cls = classifyHeadline(item.title, category, symbol);
    return {
      title: item.title,
      source: 'ForexLive Analyst Desk',
      publishedAt: item.pubDateIso,
      sentiment: cls.classification,
    };
  });
  const fxSocBull = fxHighlights.filter((h) => h.sentiment === 'BULLISH').length;
  const fxSocBear = fxHighlights.filter((h) => h.sentiment === 'BEARISH').length;
  const fxSocScore =
    fxHighlights.length > 0 ? Math.round(clamp(50 + ((fxSocBull - fxSocBear) / fxHighlights.length) * 40, 10, 90)) : null;

  const social: SocialSentimentData = {
    meta: {
      status: fxHighlights.length > 0 ? 'LIVE' : 'UNAVAILABLE',
      source: 'Verified FX & Macro Institutional Desk Commentary (Non-Retail Social)',
      timestamp: nowIso,
      freshnessSec: fxHighlights[0] ? 60 : null,
      methodologyNote:
        'Forex, Metals, and Indices track institutional desk commentary & central bank reactions rather than retail meme social feeds.',
      unavailableReason: fxHighlights.length === 0 ? 'Macro discussion stream unavailable' : undefined,
    },
    available: fxHighlights.length > 0,
    market: category,
    score: fxSocScore,
    bias: fxSocScore === null ? 'UNAVAILABLE' : fxSocScore >= 55 ? 'BULLISH' : fxSocScore <= 45 ? 'BEARISH' : 'NEUTRAL',
    discussionVolume: sortedFxRss.length,
    volumeChangePct: null,
    positiveSharePct: fxHighlights.length > 0 ? Number(((fxSocBull / fxHighlights.length) * 100).toFixed(1)) : null,
    negativeSharePct: fxHighlights.length > 0 ? Number(((fxSocBear / fxHighlights.length) * 100).toFixed(1)) : null,
    topics: Array.from(new Set(sortedFxRss.slice(0, 12).flatMap((r) => detectAffectedAssets(r.title, category, symbol)))).slice(0, 6),
    highlights: fxHighlights,
  };

  // 5. Currency Strength + DXY / Equity Risk driver score for this asset
  let strengthPairScore: number | null = null;
  if (currencyStrength.length > 0) {
    const usdItem = currencyStrength.find((c) => c.currency === 'USD');
    if (symbol === 'DXY' && usdItem) {
      strengthPairScore = Math.round(clamp(usdItem.score, 10, 90));
    } else if (isEquityIndex) {
      // Equity indices tend to benefit from risk-on currencies (AUD/CAD) over defensive USD/JPY
      const aud = currencyStrength.find((c) => c.currency === 'AUD');
      if (usdItem && aud) {
        strengthPairScore = Math.round(clamp(50 + (aud.score - usdItem.score) * 0.55, 12, 88));
      } else if (macroMood.available && macroMood.value !== null) {
        strengthPairScore = macroMood.value;
      }
    } else if (isGold) {
      if (usdItem) {
        strengthPairScore = Math.round(clamp(100 - usdItem.score, 10, 90));
      }
    } else {
      const baseItem = currencyStrength.find((c) => c.currency === symbol.slice(0, 3));
      const quoteItem = currencyStrength.find((c) => c.currency === symbol.slice(3, 6));
      if (baseItem && quoteItem) {
        strengthPairScore = Math.round(clamp(50 + (baseItem.score - quoteItem.score) * 0.75, 8, 92));
      }
    }
  }

  let dxyOrMacroScore: number | null = null;
  if (isEquityIndex) {
    dxyOrMacroScore = macroMood.available && macroMood.value !== null
      ? macroMood.value
      : dxyQuote && dxyQuote.price > 0
      ? Math.round(clamp(50 - dxyQuote.change24hPct * 18, 12, 88))
      : null;
  } else if (symbol === 'DXY') {
    dxyOrMacroScore = dxyQuote && dxyQuote.price > 0
      ? Math.round(clamp(50 + dxyQuote.change24hPct * 22, 12, 88))
      : macroMood.available && macroMood.value !== null
      ? 100 - macroMood.value
      : null;
  } else if (dxyQuote && dxyQuote.price > 0) {
    const usdQuoted = isGold || symbol.endsWith('USD');
    const usdBase = symbol.startsWith('USD');
    if (usdQuoted) dxyOrMacroScore = Math.round(clamp(50 - dxyQuote.change24hPct * 22, 12, 88));
    else if (usdBase) dxyOrMacroScore = Math.round(clamp(50 + dxyQuote.change24hPct * 22, 12, 88));
  }

  const isScalpTf = tfHorizon.horizon === 'SCALP';
  const isMacroTf = tfHorizon.horizon === 'MACRO';

  const components: SentimentAnalysisBundle['dashboard']['componentWeights'] = [
    {
      component: 'CFTC COT Institutional Positioning',
      status: cotBullScore !== null ? 'LIVE' : 'UNAVAILABLE',
      weightPct: isMacroTf ? 38 : isScalpTf ? 18 : 30,
      contributionScore: cotBullScore,
      source: cot.source,
    },
    {
      component: isEquityIndex ? 'FX Risk-On / USD Carry Appetite' : 'G10 Currency Strength Differential',
      status: strengthPairScore !== null ? 'LIVE' : 'UNAVAILABLE',
      weightPct: isScalpTf ? 28 : 25,
      contributionScore: strengthPairScore,
      source: 'Live Multi-Pair FX Matrix',
    },
    {
      component: 'Verified Macro News & Calendar',
      status: news.available ? 'LIVE' : 'UNAVAILABLE',
      weightPct: isScalpTf ? 32 : isMacroTf ? 18 : 25,
      contributionScore: news.score,
      source: news.meta.source,
    },
    {
      component: isEquityIndex ? 'Macro Risk Mood / Equity Flow' : 'DXY / Macro Risk Appetite Model',
      status: dxyOrMacroScore !== null || macroMood.available ? 'ESTIMATED' : 'UNAVAILABLE',
      weightPct: isMacroTf ? 19 : 20,
      contributionScore: dxyOrMacroScore ?? macroMood.value,
      source: dxyQuote && !isEquityIndex ? `DXY (${dxyQuote.price})` : macroMood.meta.source,
    },
  ];

  const activeComps = components.filter((c) => c.contributionScore !== null);
  const totalWeight = activeComps.reduce((s, c) => s + c.weightPct, 0);
  const baseCompositeScore =
    totalWeight > 0
      ? Math.round(activeComps.reduce((s, c) => s + c.contributionScore! * (c.weightPct / totalWeight), 0))
      : 50;

  const connectedSourcesCount = activeComps.length;
  const totalSourcesCount = components.length;
  const coveragePct = Math.round((connectedSourcesCount / totalSourcesCount) * 100);

  const tfMatrixRes = await fetchMultiTimeframeCandlesSummary(
    symbol,
    analysisTimeframe,
    baseCompositeScore,
    coveragePct
  );
  const overallScore = tfMatrixRes.selectedSummary.score;
  const overallBias: SentimentBias = overallScore >= 57 ? 'BULLISH' : overallScore <= 43 ? 'BEARISH' : 'NEUTRAL';
  const marketMood =
    overallScore >= 68
      ? `Strong ${symbol} Institutional Tailwind`
      : overallScore >= 57
      ? `Constructive Bullish Macro Bias`
      : overallScore <= 32
      ? `Heavy Macro Headwind / Bearish`
      : overallScore <= 43
      ? `Defensive Bearish Skew`
      : `Neutral / Event-Driven Wait`;

  const { strengthPct, strengthLabel, confidenceLevel } = computeStrengthAndConfidence(
    overallScore,
    tfMatrixRes.selectedSummary.sourceCoveragePct
  );

  const bullPct = Math.round(clamp(overallScore * 0.85, 5, 85));
  const bearPct = Math.round(clamp((100 - overallScore) * 0.85, 5, 85));
  const neutralPct = Math.max(0, 100 - bullPct - bearPct);

  // Divergences for Forex, Metals & Indices
  const divergences: SentimentDivergenceItem[] = [];
  if (cotBullScore !== null && news.score !== null && Math.abs(cotBullScore - news.score) >= 20) {
    divergences.push({
      id: 'div-cot-news',
      type: 'RETAIL_VS_INSTITUTIONAL',
      severity: 'MEDIUM',
      title: 'Weekly CFTC COT vs Short-Term Macro Headlines',
      detail: `Institutional COT implies ${cotBullScore}/100 while current intraday news reads ${news.score}/100.`,
      signalImplication: 'Macro shift may be underway ahead of next Friday’s COT release (Tuesday cutoff lag).',
    });
  }
  if (change24hPct !== null && Math.abs(change24hPct) >= 0.45 && ((change24hPct > 0.45 && overallScore < 43) || (change24hPct < -0.45 && overallScore > 57))) {
    divergences.push({
      id: 'div-fx-price-macro',
      type: 'PRICE_VS_SENTIMENT',
      severity: 'HIGH',
      title: 'Spot Price vs Macro Sentiment Divergence',
      detail: `${symbol} 24h move is ${change24hPct >= 0 ? '+' : ''}${change24hPct.toFixed(2)}% while composite macro sentiment is ${overallScore}/100 (${overallBias}).`,
      signalImplication: 'Potential liquidity sweep or counter-trend retrace into higher-timeframe S/R.',
    });
  }

  const histKey = `${category}:${symbol}`;
  const histSeries = appendSentimentHistoryPoint(histKey, {
    timestamp: nowIso,
    score: overallScore,
    bullishPct: bullPct,
    bearishPct: bearPct,
    neutralPct,
    price,
    retailLongPct: null,
  });
  const prevPoint = histSeries.length >= 2 ? histSeries[histSeries.length - 2] : null;
  const trendDelta = prevPoint ? Number((overallScore - prevPoint.score).toFixed(1)) : 0;
  const trendDirection: 'RISING' | 'FALLING' | 'FLAT' =
    trendDelta >= 2 ? 'RISING' : trendDelta <= -2 ? 'FALLING' : 'FLAT';

  const supportingReasons: string[] = [];
  const warningReasons: string[] = [];
  if (cot.available) {
    supportingReasons.push(
      `CFTC COT (${cot.reportDate}, weekly lag): Non-Comm Specs ${cot.netLongPct}%L / ${cot.netShortPct}%S`
    );
  }
  if (strengthPairScore !== null) {
    supportingReasons.push(`${isEquityIndex ? 'Macro Carry' : 'Currency Strength'} Differential favors ${strengthPairScore >= 55 ? 'Long' : strengthPairScore <= 45 ? 'Short' : 'Neutral'} (${strengthPairScore}/100)`);
  }
  if (news.available) {
    supportingReasons.push(`Macro News & Calendar: ${bullCount} Bullish vs ${bearCount} Bearish items`);
  }
  if (tfMatrixRes.selectedSummary.priceMomentumPct !== null) {
    supportingReasons.push(`${analysisTimeframe} Structure Momentum: ${tfMatrixRes.selectedSummary.priceMomentumPct >= 0 ? '+' : ''}${tfMatrixRes.selectedSummary.priceMomentumPct}% (${tfMatrixRes.selectedSummary.candleTrendBias})`);
  }
  for (const d of divergences.filter((x) => x.severity === 'HIGH')) {
    warningReasons.push(`${d.title}: ${d.signalImplication}`);
  }

  const aiIntegration: SentimentAiContext = {
    available: connectedSourcesCount > 0,
    market: category,
    symbol,
    score: overallScore,
    bias: overallBias,
    moodLabel: marketMood,
    summary: `${category} ${analysisTimeframe} Sentiment ${overallScore}/100 (${overallBias} · ${strengthLabel}) | Coverage ${coveragePct}% (${connectedSourcesCount}/${totalSourcesCount} feeds)`,
    supportingReasons,
    warningReasons,
    freshnessStatus: connectedSourcesCount >= 3 ? 'LIVE' : connectedSourcesCount > 0 ? 'STALE' : 'UNAVAILABLE',
    dataCoverageLabel: `${connectedSourcesCount}/${totalSourcesCount} macro & news feeds active (${analysisTimeframe})`,
  };

  return {
    market: category,
    category,
    symbol,
    instrumentName,
    analysisTimeframe,
    price,
    priceChange24hPct: change24hPct,
    updatedAt: nowIso,
    dashboard: {
      overallBias,
      score: overallScore,
      bullishPct: bullPct,
      bearishPct: bearPct,
      neutralPct,
      marketMood,
      strengthPct,
      strengthLabel,
      confidenceLevel,
      probabilityDisclaimer,
      trendDirection,
      trendDelta,
      coveragePct,
      connectedSourcesCount,
      totalSourcesCount,
      freshnessLabel: connectedSourcesCount >= 3 ? 'LIVE + Weekly COT' : 'PARTIAL COVERAGE',
      methodology:
        `${tfHorizon.label}. Blends CFTC COT Institutional Futures Positioning, Live G10 Currency Strength / Macro Risk Mood, Verified ForexLive/ForexFactory News, and verified ${analysisTimeframe} candle momentum. OTC retail L/S is transparently marked UNAVAILABLE rather than fabricated.`,
      componentWeights: components,
    },
    timeframeSentiment: tfMatrixRes.selectedSummary,
    multiTimeframeMatrix: tfMatrixRes.matrix,
    retail,
    institutional,
    news,
    social,
    fearGreed: macroMood,
    currencyStrength,
    divergences,
    historyTimeframe,
    history: getSentimentHistorySeries(histKey, historyTimeframe),
    aiIntegration,
    supportedSymbols: getSupportedSentimentSymbols('ALL'),
  };
}

/**
 * Multi-Asset / Cross-Market Sentiment Comparison Engine.
 * Evaluates multiple Crypto, Forex, Metals, and Index instruments in parallel using verified live data.
 */
export async function compareSentimentAssets(options: {
  symbols?: string[];
  analysisTimeframe?: Timeframe | string;
}): Promise<{ timeframe: Timeframe; items: SentimentComparisonItem[]; updatedAt: string }> {
  const tf = normalizeSentimentTimeframe(options.analysisTimeframe);
  const rawList = Array.isArray(options.symbols) && options.symbols.length > 0
    ? options.symbols
    : ['BTCUSD', 'ETHUSD', 'EURUSD', 'XAUUSD', 'US100', 'DXY'];
  const uniqueSyms = Array.from(
    new Set(
      rawList
        .map((s) => resolveMarketSymbol(String(s).trim().toUpperCase()))
        .filter((s) => INSTRUMENTS.some((i) => i.symbol === s))
    )
  ).slice(0, 8);

  const settled = await Promise.allSettled(
    uniqueSyms.map((sym) =>
      Promise.race([
        getSentimentAnalysis({ symbol: sym, analysisTimeframe: tf }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`Timeout on ${sym}`)), 6500)),
      ])
    )
  );

  const items: SentimentComparisonItem[] = [];
  for (const res of settled) {
    if (res.status !== 'fulfilled') continue;
    const b = res.value.bundle;
    const topDiv = b.divergences[0] || null;
    items.push({
      symbol: b.symbol,
      name: b.instrumentName,
      category: b.category,
      timeframe: b.analysisTimeframe,
      price: b.price,
      priceChange24hPct: b.priceChange24hPct,
      score: b.dashboard.score,
      bias: b.dashboard.overallBias,
      strengthLabel: b.dashboard.strengthLabel,
      confidenceLevel: b.dashboard.confidenceLevel,
      retailLongPct: b.retail.available ? b.retail.longPct : null,
      institutionalBias: b.institutional.bias,
      fearGreedValue: b.fearGreed.available ? b.fearGreed.value : null,
      newsBias: b.news.overallBias,
      divergenceCount: b.divergences.length,
      hasHighDivergence: b.divergences.some((d) => d.severity === 'HIGH'),
      topDivergenceNote: topDiv ? `${topDiv.title}: ${topDiv.detail}` : null,
      coveragePct: b.dashboard.coveragePct,
      updatedAt: b.updatedAt,
    });
  }

  return {
    timeframe: tf,
    items,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Non-blocking Sentiment hook for the Technical Analysis & AI Signal Pipeline across ALL asset classes & timeframes.
 * Never throws and caps upstream wait time at 4 seconds.
 */
export async function getSentimentForAi(rawSymbol: string, rawTimeframe?: Timeframe | string): Promise<SentimentAiContext> {
  const sym = resolveMarketSymbol(rawSymbol);
  const inst = INSTRUMENTS.find((i) => i.symbol === sym);
  const market: SentimentMarketType = inst?.category || 'FOREX';
  const analysisTimeframe = rawTimeframe ? normalizeSentimentTimeframe(rawTimeframe) : '1H';

  try {
    const res = await Promise.race([
      getSentimentAnalysis({ market, symbol: sym, timeframe: '24H', analysisTimeframe }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Sentiment AI context timeout')), 4000)
      ),
    ]);
    return res.bundle.aiIntegration;
  } catch (err) {
    return {
      available: false,
      market,
      symbol: sym,
      score: 50,
      bias: 'NEUTRAL',
      moodLabel: 'Unavailable',
      summary: `Sentiment feed timed out (${err instanceof Error ? err.message : 'timeout'}) — AI relies on price action & TA only.`,
      supportingReasons: [],
      warningReasons: [],
      freshnessStatus: 'UNAVAILABLE',
      dataCoverageLabel: '0 feeds active',
    };
  }
}
