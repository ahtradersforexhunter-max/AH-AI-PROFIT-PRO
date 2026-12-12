import { GoogleGenAI } from '@google/genai';
import crypto from 'crypto';
import { listJournalEntries, listSignals } from './store.ts';
import type { ChartIndicatorsState } from '../src/types/trading.ts';

export type SemanticMatchCategory = 'strategy' | 'signal' | 'journal';

export interface SemanticSearchItem {
  id: string;
  category: SemanticMatchCategory;
  title: string;
  subtitle: string;
  description: string;
  tags: string[];
  score: number;
  scorePct: number;
  symbol?: string;
  timeframe?: string;
  signalId?: string;
  strategyPreset?: Partial<ChartIndicatorsState>;
}

interface IndexedEntry {
  id: string;
  category: SemanticMatchCategory;
  title: string;
  subtitle: string;
  description: string;
  tags: string[];
  embedText: string;
  symbol?: string;
  timeframe?: string;
  signalId?: string;
  strategyPreset?: Partial<ChartIndicatorsState>;
}

interface CachedEmbedding {
  hash: string;
  vector: number[];
}

const embeddingCache = new Map<string, CachedEmbedding>();

const STRATEGY_PLAYBOOKS: Omit<IndexedEntry, 'embedText'>[] = [
  {
    id: 'strat-ema-8-13-pullback',
    category: 'strategy',
    title: 'EMA 8 / 13 Fast Pullback & Scalping Ribbon',
    subtitle: 'Strategy · 1M / 5M / 15M · Trend Momentum',
    description:
      'High-momentum pullback strategy: Buy when price stays above EMA 50, EMA 8 > EMA 13, and candles pull back to touch the EMA 8-13 zone with a bullish rejection candle. Stop loss below swing low or 1.5x ATR; TP at 1:1.5 to 1:2.',
    tags: ['EMA 8', 'EMA 13', 'EMA 50', 'Scalping', 'Pullback', 'Momentum'],
    strategyPreset: { ema8: true, ema13: true, ema50: true, atr: true, volume: true },
  },
  {
    id: 'strat-ema-20-50-pullback',
    category: 'strategy',
    title: 'EMA 20 / 50 Pullback + RSI + ATR',
    subtitle: 'Strategy · 15M / 1H / 4H · Swing & Intraday Pullback',
    description:
      'Price above EMA 50 with EMA 20 > EMA 50 confirms uptrend. Wait for pullback into EMA 20-50 zone + bullish close while RSI bounces off 40-50 support. SL = 1.5x ATR or swing low; TP1 = 1:1.5, TP2 = 1:2 or 3x ATR.',
    tags: ['EMA 20', 'EMA 50', 'RSI 14', 'ATR 14', 'Pullback', 'Confluence'],
    strategyPreset: { ema20: true, ema50: true, rsi: true, atr: true, volume: true },
  },
  {
    id: 'strat-ema-50-200-cross',
    category: 'strategy',
    title: 'EMA 50 / 200 Institutional Golden & Death Cross',
    subtitle: 'Strategy · 1H / 4H / 1D · Macro Trend Bias',
    description:
      'Golden Cross when EMA 50 crosses above EMA 200 gives sustained bullish directional bias; Death Cross gives bearish bias. SL beyond EMA 200, minimum TP 1:2. Avoid choppy sideways ranges where crossovers whipsaw.',
    tags: ['EMA 50', 'EMA 200', 'Golden Cross', 'Macro Trend'],
    strategyPreset: { ema50: true, ema200: true, volume: true },
  },
  {
    id: 'strat-rsi-pullback-div',
    category: 'strategy',
    title: 'RSI (14) Trend Pullback & Structural Divergence',
    subtitle: 'Strategy · All Timeframes · Momentum Reversal',
    description:
      'In uptrends RSI finds support at 40-50 before turning up; in downtrends resistance at 50-60. Spot bearish/bullish divergence when price prints a new extreme without RSI confirmation, then enter only on structure break.',
    tags: ['RSI 14', 'Divergence', 'Momentum', 'Pullback'],
    strategyPreset: { ema20: true, ema50: true, rsi: true, atr: true },
  },
  {
    id: 'strat-macd-zero-volume',
    category: 'strategy',
    title: 'MACD (12, 26, 9) Zero-Line Cross + EMA + Volume',
    subtitle: 'Strategy · 15M / 1H · Trend Confirmation & Breakout',
    description:
      'Valid Buy when MACD line crosses Signal line above zero while price holds trend direction and breakout candle volume exceeds Volume SMA. Ignore weak crosses below zero against trend.',
    tags: ['MACD', 'Volume', 'Zero Line', 'Breakout'],
    strategyPreset: { ema20: true, ema50: true, macd: true, volume: true },
  },
  {
    id: 'strat-bb-squeeze-rsi',
    category: 'strategy',
    title: 'Bollinger Bands (20, 2) + RSI Range & Squeeze',
    subtitle: 'Strategy · Range Reversal & Volatility Expansion',
    description:
      'Range market: fade outer band touches when RSI confirms overbought/oversold, targeting the Middle BB (20 SMA). Breakout: enter when tight Bollinger squeeze expands with strong candle close outside band.',
    tags: ['Bollinger Bands', 'RSI', 'Squeeze', 'Range', 'BBMA'],
    strategyPreset: { bollinger: true, rsi: true, volume: true },
  },
  {
    id: 'strat-supertrend-ema200',
    category: 'strategy',
    title: 'Supertrend (10, 3) + EMA 200 Trend Follower',
    subtitle: 'Strategy · Trending Markets · Dynamic Trailing SL',
    description:
      'Direct trend following: Buy only above EMA 200 when Supertrend flips green below price. The Supertrend line acts as dynamic trailing SL. Exit at 1:2 or on Supertrend flip; skip sideways consolidation.',
    tags: ['Supertrend', 'EMA 200', 'Trailing SL', 'Trend Following'],
    strategyPreset: { supertrend: true, ema200: true, atr: true },
  },
  {
    id: 'strat-vwap-volume',
    category: 'strategy',
    title: 'VWAP + Volume Institutional Confirmation',
    subtitle: 'Strategy · Intraday Gold / BTC / Indices',
    description:
      'Price above VWAP indicates institutional buyer control. Enter on VWAP pullback with bullish rejection candle and above-average volume spike. Place SL just below VWAP and target 1:2.',
    tags: ['VWAP', 'Volume', 'Institutional', 'Pullback'],
    strategyPreset: { vwap: true, volume: true, ema20: true, atr: true },
  },
  {
    id: 'strat-atr-risk-sizing',
    category: 'strategy',
    title: 'ATR (14) Volatility Stop Loss & Lot Sizing Rule',
    subtitle: 'Risk Management · 1.5x ATR SL · 3x ATR TP',
    description:
      'Use ATR(14) to size volatility-adjusted stops instead of tight arbitrary pips: SL = 1.5 x ATR from entry, TP = 3.0 x ATR (1:2 R:R). Divide fixed dollar account risk by SL distance for exact lot size.',
    tags: ['ATR 14', 'Stop Loss', 'Risk Management', 'Lot Size'],
    strategyPreset: { atr: true, ema20: true, ema50: true },
  },
  {
    id: 'strat-bbma-oma-ally',
    category: 'strategy',
    title: 'BBMA Oma Ally (Extreme, MHV, Re-Entry + Bollinger 20)',
    subtitle: 'Strategy · Multi-Timeframe · Extreme -> MHV -> Momentum -> Re-Entry',
    description:
      'BBMA system using Bollinger Bands (20, 2) and EMA 50: spot Extreme rejection at outer BB, confirm Market Hilang Volume (MHV) failure to close outside BB, follow Candle Stick Momentum (CSM) and re-enter on Mid BB / MA pullback.',
    tags: ['BBMA', 'Bollinger Bands', 'EMA 50', 'MHV', 'Extreme', 'Re-Entry'],
    strategyPreset: { bollinger: true, ema8: true, ema13: true, ema50: true },
  },
  {
    id: 'strat-mtf-1h-15m-5m',
    category: 'strategy',
    title: 'Multi-Timeframe Confluence (1H -> 15M -> 5M)',
    subtitle: 'Strategy · Top-Down Execution · Gold, BTC, Forex',
    description:
      '1H defines main trend above/below EMA 200 and major S/R walls; 15M confirms higher-high/higher-low intraday structure; 5M executes pullback entry at EMA 8/13 or EMA 20 with tight SL below 5M swing low.',
    tags: ['Multi-Timeframe', '1H', '15M', '5M', 'EMA 200', 'Confluence'],
    strategyPreset: { ema8: true, ema13: true, ema20: true, ema200: true, rsi: true },
  },
];

function getGeminiEmbeddingClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not configured in server environment secrets.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function hashText(text: string): string {
  return crypto.createHash('sha1').update(text).digest('hex');
}

function l2Normalize(vec: number[]): number[] {
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (!norm || !Number.isFinite(norm)) return vec;
  return vec.map((v) => v / norm);
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
  }
  return dot;
}

function buildSearchCorpus(): IndexedEntry[] {
  const items: IndexedEntry[] = STRATEGY_PLAYBOOKS.map((p) => ({
    ...p,
    embedText: `${p.title}\n${p.subtitle}\n${p.description}\nTags: ${p.tags.join(', ')}`,
  }));

  const signals = listSignals().slice(0, 60);
  for (const sig of signals) {
    const summary = sig.analysisSummary || sig.reasonForEntry || '';
    const tags = [sig.symbol, sig.timeframe, sig.direction, sig.status, sig.selectedMethodology || 'AI Setup'].filter(
      Boolean
    );
    items.push({
      id: `signal-${sig.id}`,
      category: 'signal',
      title: `${sig.symbol} ${sig.direction} (${sig.timeframe}) · ${sig.tradeCode}`,
      subtitle: `Signal · ${sig.status} · Entry ${sig.entry} · SL ${sig.stopLoss} · TP1 ${sig.tp1}`,
      description: summary || `${sig.symbol} ${sig.direction} trade setup on ${sig.timeframe} timeframe.`,
      tags,
      symbol: sig.symbol,
      timeframe: sig.timeframe,
      signalId: sig.id,
      embedText: `${sig.symbol} ${sig.timeframe} ${sig.direction} ${sig.status} ${sig.selectedMethodology || ''} ${sig.reasonForEntry || ''} ${sig.analysisSummary || ''} ${(sig.evidence || []).join(' ')}`,
    });
  }

  const journal = listJournalEntries().slice(0, 60);
  for (const j of journal) {
    const tags = [j.symbol, j.direction, j.outcome, j.setupTag || 'Journal'].filter(Boolean);
    items.push({
      id: `journal-${j.id}`,
      category: 'journal',
      title: `${j.symbol} ${j.direction} · ${j.outcome}${j.rMultiple !== undefined ? ` (${j.rMultiple >= 0 ? '+' : ''}${j.rMultiple}R)` : ''}`,
      subtitle: `Journal · ${j.setupTag || 'Trade Log'}${j.pnl !== undefined ? ` · P/L ${j.pnl >= 0 ? '+' : ''}$${j.pnl.toFixed(2)}` : ''}`,
      description: j.notes || `${j.symbol} ${j.direction} ${j.outcome} trade logged in journal.`,
      tags,
      symbol: j.symbol,
      embedText: `Journal trade ${j.symbol} ${j.direction} ${j.outcome} setup ${j.setupTag || ''} P/L ${j.pnl ?? ''} notes ${j.notes || ''}`,
    });
  }

  return items;
}

async function getItemEmbeddings(ai: GoogleGenAI, corpus: IndexedEntry[]): Promise<Map<string, number[]>> {
  const result = new Map<string, number[]>();
  const missing: { item: IndexedEntry; hash: string }[] = [];

  for (const item of corpus) {
    const hash = hashText(item.embedText);
    const cached = embeddingCache.get(item.id);
    if (cached && cached.hash === hash && cached.vector.length > 0) {
      result.set(item.id, cached.vector);
    } else {
      missing.push({ item, hash });
    }
  }

  // Batch embed any uncached corpus items sequentially in small chunks to stay fast & quota-friendly
  const CHUNK_SIZE = 20;
  for (let i = 0; i < missing.length; i += CHUNK_SIZE) {
    const chunk = missing.slice(i, i + CHUNK_SIZE);
    const response = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: chunk.map((c) => ({ parts: [{ text: c.item.embedText }] })),
    });
    const embeddings = response.embeddings || [];
    for (let j = 0; j < chunk.length; j++) {
      const values = embeddings[j]?.values;
      if (values && values.length > 0) {
        const normalized = l2Normalize(values);
        embeddingCache.set(chunk[j].item.id, { hash: chunk[j].hash, vector: normalized });
        result.set(chunk[j].item.id, normalized);
      }
    }
  }

  return result;
}

export async function runSmartSemanticSearch(input: {
  queryText?: string;
  imageBase64?: string;
  imageMimeType?: string;
  audioBase64?: string;
  audioMimeType?: string;
  categories?: SemanticMatchCategory[];
  limit?: number;
}): Promise<{
  model: string;
  matches: SemanticSearchItem[];
  totalIndexed: number;
}> {
  const ai = getGeminiEmbeddingClient();
  const corpus = buildSearchCorpus().filter((item) =>
    input.categories && input.categories.length > 0 ? input.categories.includes(item.category) : true
  );

  const queryParts: Array<string | { inlineData: { data: string; mimeType: string } }> = [];
  if (input.queryText?.trim()) {
    queryParts.push(input.queryText.trim());
  }
  if (input.imageBase64 && input.imageMimeType) {
    queryParts.push({
      inlineData: {
        data: input.imageBase64,
        mimeType: input.imageMimeType,
      },
    });
  }
  if (input.audioBase64 && input.audioMimeType) {
    queryParts.push({
      inlineData: {
        data: input.audioBase64,
        mimeType: input.audioMimeType,
      },
    });
  }

  if (queryParts.length === 0) {
    const err = new Error('Please enter a search query, or attach a chart image or audio clip.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  try {
    const queryContentParts = queryParts.map((p) => (typeof p === 'string' ? { text: p } : p));
    const [queryRes, itemVectors] = await Promise.all([
      ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: { parts: queryContentParts },
      }),
      getItemEmbeddings(ai, corpus),
    ]);

    const rawQueryVec = queryRes.embeddings?.[0]?.values;
    if (!rawQueryVec || rawQueryVec.length === 0) {
      throw new Error('Embedding service returned an empty vector.');
    }
    const queryVec = l2Normalize(rawQueryVec);

    const scored: SemanticSearchItem[] = corpus
      .map((item) => {
        const vec = itemVectors.get(item.id);
        const sim = vec ? cosineSimilarity(queryVec, vec) : 0;
        const clamped = Math.max(-1, Math.min(1, sim));
        return {
          id: item.id,
          category: item.category,
          title: item.title,
          subtitle: item.subtitle,
          description: item.description,
          tags: item.tags,
          score: Number(clamped.toFixed(4)),
          scorePct: Math.max(0, Math.min(100, Math.round(clamped * 100))),
          symbol: item.symbol,
          timeframe: item.timeframe,
          signalId: item.signalId,
          strategyPreset: item.strategyPreset,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(1, Math.min(25, input.limit || 10)));

    return {
      model: 'gemini-embedding-2',
      matches: scored,
      totalIndexed: corpus.length,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || 'Semantic search failed');
    const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(msg);
    const outErr = new Error(
      isQuota ? 'Gemini embedding quota limit reached. Please retry shortly.' : msg
    ) as Error & { statusCode?: number };
    outErr.statusCode =
      typeof (err as { statusCode?: number })?.statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
        : isQuota
        ? 429
        : 502;
    throw outErr;
  }
}
