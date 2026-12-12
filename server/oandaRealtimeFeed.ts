import WebSocket from 'ws';
import type { Candle, FeedStatus, MarketQuote, MarketTick, Timeframe } from '../src/types/trading.ts';

export const OANDA_TV_SYMBOL_MAP: Record<string, string> = {
  XAUUSD: 'OANDA:XAUUSD',
  XAGUSD: 'OANDA:XAGUSD',
  EURUSD: 'OANDA:EURUSD',
  GBPUSD: 'OANDA:GBPUSD',
  USDJPY: 'OANDA:USDJPY',
  USDCHF: 'OANDA:USDCHF',
  USDCAD: 'OANDA:USDCAD',
  AUDUSD: 'OANDA:AUDUSD',
  NZDUSD: 'OANDA:NZDUSD',
  EURGBP: 'OANDA:EURGBP',
  EURJPY: 'OANDA:EURJPY',
  EURCHF: 'OANDA:EURCHF',
  EURAUD: 'OANDA:EURAUD',
  EURCAD: 'OANDA:EURCAD',
  EURNZD: 'OANDA:EURNZD',
  GBPJPY: 'OANDA:GBPJPY',
  GBPCHF: 'OANDA:GBPCHF',
  GBPAUD: 'OANDA:GBPAUD',
  GBPCAD: 'OANDA:GBPCAD',
  GBPNZD: 'OANDA:GBPNZD',
  AUDJPY: 'OANDA:AUDJPY',
  AUDCAD: 'OANDA:AUDCAD',
  AUDCHF: 'OANDA:AUDCHF',
  AUDNZD: 'OANDA:AUDNZD',
  CADJPY: 'OANDA:CADJPY',
  CADCHF: 'OANDA:CADCHF',
  CHFJPY: 'OANDA:CHFJPY',
  NZDJPY: 'OANDA:NZDJPY',
  NZDCAD: 'OANDA:NZDCAD',
  NZDCHF: 'OANDA:NZDCHF',
  US100: 'OANDA:NAS100USD',
  US30: 'OANDA:US30USD',
  NAS100: 'OANDA:NAS100USD',
};

const OANDA_DECIMALS_MAP: Record<string, { decimals: number; pipSize: number }> = {
  XAUUSD: { decimals: 2, pipSize: 0.1 },
  XAGUSD: { decimals: 3, pipSize: 0.01 },
  USDJPY: { decimals: 3, pipSize: 0.01 },
  EURJPY: { decimals: 3, pipSize: 0.01 },
  GBPJPY: { decimals: 3, pipSize: 0.01 },
  AUDJPY: { decimals: 3, pipSize: 0.01 },
  CADJPY: { decimals: 3, pipSize: 0.01 },
  CHFJPY: { decimals: 3, pipSize: 0.01 },
  NZDJPY: { decimals: 3, pipSize: 0.01 },
  US100: { decimals: 2, pipSize: 1 },
  US30: { decimals: 2, pipSize: 1 },
  NAS100: { decimals: 2, pipSize: 1 },
};

const TV_RESOLUTION_MAP: Record<Timeframe, string> = {
  '1m': '1',
  '3m': '3',
  '5m': '5',
  '15m': '15',
  '30m': '30',
  '1H': '60',
  '2H': '120',
  '4H': '240',
  '1D': '1D',
  '1W': '1W',
  '1M': '1M',
};

interface TvQuoteState {
  price: number;
  bid: number;
  ask: number;
  change24hPct: number;
  open24h: number;
  high24h: number;
  low24h: number;
  volume: number;
  updatedAtMs: number;
}

interface ChartSessionEntry {
  key: string; // e.g. XAUUSD:15m
  symbol: string;
  timeframe: Timeframe;
  csId: string;
  candles: Candle[];
  ready: boolean;
  lastAccessedAt: number;
  waiters: Array<{
    resolve: (candles: Candle[]) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }>;
}

const tvToAppSymbols = new Map<string, string[]>();
for (const [appSym, tvSym] of Object.entries(OANDA_TV_SYMBOL_MAP)) {
  const arr = tvToAppSymbols.get(tvSym) || [];
  arr.push(appSym);
  tvToAppSymbols.set(tvSym, arr);
}

const liveTvQuotes = new Map<string, TvQuoteState>(); // keyed by tvSym e.g. OANDA:XAUUSD
const chartSessionsByKey = new Map<string, ChartSessionEntry>();
const chartSessionsByCs = new Map<string, ChartSessionEntry>();
const lastTickEmitMs = new Map<string, number>();

let tvWs: WebSocket | null = null;
let tvWsReady = false;
let tvWsConnectedAtMs = 0;
let tvReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let tvWatchdogTimer: ReturnType<typeof setInterval> | null = null;
let tvLastMessageMs = 0;
let tvReconnectAttempts = 0;
let tvQuoteSessionId = '';
let seriesCounter = 1;
let tickListener: ((tick: MarketTick) => void) | null = null;
let candleListener: ((update: { symbol: string; timeframe: Timeframe; candle: Candle }) => void) | null = null;
const readyWaiters: Array<() => void> = [];

function tvFrame(m: string, p: unknown[]): string {
  const s = JSON.stringify({ m, p });
  return `~m~${s.length}~m~${s}`;
}

function parseTvFrames(raw: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < raw.length) {
    if (!raw.startsWith('~m~', i)) break;
    const lenEnd = raw.indexOf('~m~', i + 3);
    if (lenEnd === -1) break;
    const len = Number.parseInt(raw.slice(i + 3, lenEnd), 10);
    if (!Number.isFinite(len) || len < 0) break;
    const bodyStart = lenEnd + 3;
    out.push(raw.slice(bodyStart, bodyStart + len));
    i = bodyStart + len;
  }
  return out;
}

function sendTv(m: string, p: unknown[]): void {
  try {
    if (tvWs && tvWs.readyState === WebSocket.OPEN) {
      tvWs.send(tvFrame(m, p));
    }
  } catch {
    // Socket closed mid-write; reconnect watchdog handles recovery
  }
}

function getSymbolMeta(appSym: string): { decimals: number; pipSize: number } {
  return OANDA_DECIMALS_MAP[appSym] || { decimals: 5, pipSize: 0.0001 };
}

function clearAllChartSessions(reason: string): void {
  for (const entry of chartSessionsByKey.values()) {
    for (const w of entry.waiters) {
      clearTimeout(w.timer);
      w.reject(new Error(reason));
    }
    entry.waiters = [];
  }
  chartSessionsByKey.clear();
  chartSessionsByCs.clear();
}

function subscribeChartSessionOnWs(entry: ChartSessionEntry): void {
  const tvSym = OANDA_TV_SYMBOL_MAP[entry.symbol];
  const res = TV_RESOLUTION_MAP[entry.timeframe] || '60';
  if (!tvSym || !tvWsReady) return;
  const symId = `sym_${entry.csId}`;
  const serId = `s_${entry.csId}`;
  sendTv('chart_create_session', [entry.csId, '']);
  sendTv('switch_timezone', [entry.csId, 'Etc/UTC']);
  sendTv('resolve_symbol', [
    entry.csId,
    symId,
    `=${JSON.stringify({ symbol: tvSym, adjustment: 'splits', session: 'regular' })}`,
  ]);
  sendTv('create_series', [entry.csId, serId, 's1', symId, res, 600, '']);
}

function evictIdleChartSessionsIfNeeded(): void {
  const MAX_SESSIONS = 14;
  if (chartSessionsByKey.size < MAX_SESSIONS) return;
  const sorted = Array.from(chartSessionsByKey.values()).sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);
  while (chartSessionsByKey.size >= MAX_SESSIONS && sorted.length > 0) {
    const oldest = sorted.shift()!;
    chartSessionsByKey.delete(oldest.key);
    chartSessionsByCs.delete(oldest.csId);
    if (tvWsReady) {
      sendTv('chart_delete_session', [oldest.csId]);
    }
  }
}

function parseTvBars(rawBars: Array<{ i?: number; v?: number[] }>, decimals: number): Candle[] {
  const out: Candle[] = [];
  for (const bar of rawBars) {
    const v = bar?.v;
    if (!Array.isArray(v) || v.length < 5) continue;
    const t = Math.floor(Number(v[0]));
    const o = Number(v[1]);
    const h = Number(v[2]);
    const l = Number(v[3]);
    const c = Number(v[4]);
    const vol = Number(v[5] ?? 0);
    if (
      Number.isFinite(t) &&
      t > 0 &&
      Number.isFinite(o) &&
      Number.isFinite(h) &&
      Number.isFinite(l) &&
      Number.isFinite(c) &&
      o > 0 &&
      h >= l
    ) {
      out.push({
        time: t,
        open: Number(o.toFixed(decimals)),
        high: Number(h.toFixed(decimals)),
        low: Number(l.toFixed(decimals)),
        close: Number(c.toFixed(decimals)),
        volume: Number.isFinite(vol) ? vol : 0,
      });
    }
  }
  return out;
}

function handleQsdMessage(payload: { n?: string; s?: string; v?: Record<string, unknown> } | undefined): void {
  if (!payload || !payload.n || payload.s !== 'ok' || !payload.v) return;
  const tvSym = payload.n;
  const v = payload.v;
  const existing = liveTvQuotes.get(tvSym) || {
    price: 0,
    bid: 0,
    ask: 0,
    change24hPct: 0,
    open24h: 0,
    high24h: 0,
    low24h: 0,
    volume: 0,
    updatedAtMs: 0,
  };

  const lp = typeof v.lp === 'number' && Number.isFinite(v.lp) ? v.lp : existing.price;
  const bid = typeof v.bid === 'number' && Number.isFinite(v.bid) ? v.bid : existing.bid || lp;
  const ask = typeof v.ask === 'number' && Number.isFinite(v.ask) ? v.ask : existing.ask || lp;
  const chp = typeof v.chp === 'number' && Number.isFinite(v.chp) ? v.chp : existing.change24hPct;
  const open24h = typeof v.open_price === 'number' && Number.isFinite(v.open_price) ? v.open_price : existing.open24h;
  const high24h = typeof v.high_price === 'number' && Number.isFinite(v.high_price) ? v.high_price : existing.high24h;
  const low24h = typeof v.low_price === 'number' && Number.isFinite(v.low_price) ? v.low_price : existing.low24h;
  const volume = typeof v.volume === 'number' && Number.isFinite(v.volume) ? v.volume : existing.volume;

  const resolvedPrice = lp > 0 ? lp : bid > 0 && ask > 0 ? (bid + ask) / 2 : existing.price;
  if (resolvedPrice <= 0) return;

  const nowMs = Date.now();
  const nextState: TvQuoteState = {
    price: resolvedPrice,
    bid: bid > 0 ? bid : resolvedPrice,
    ask: ask > 0 ? ask : resolvedPrice,
    change24hPct: chp,
    open24h,
    high24h,
    low24h,
    volume,
    updatedAtMs: nowMs,
  };
  liveTvQuotes.set(tvSym, nextState);

  const hasPriceUpdate =
    typeof v.lp === 'number' || typeof v.bid === 'number' || typeof v.ask === 'number';
  if (!hasPriceUpdate || !tickListener) return;

  const appSyms = tvToAppSymbols.get(tvSym) || [];
  for (const appSym of appSyms) {
    const prevEmit = lastTickEmitMs.get(appSym) || 0;
    if (nowMs - prevEmit < 100) continue;
    lastTickEmitMs.set(appSym, nowMs);

    const { decimals } = getSymbolMeta(appSym);
    tickListener({
      symbol: appSym,
      price: Number(nextState.price.toFixed(decimals)),
      bid: Number(nextState.bid.toFixed(decimals)),
      ask: Number(nextState.ask.toFixed(decimals)),
      change24hPct: Number(nextState.change24hPct.toFixed(2)),
      timestamp: new Date(nowMs).toISOString(),
      tradeTimeMs: nowMs,
      serverTimeMs: nowMs,
      latencyMs: 35,
      marketStatus: 'LIVE',
      source: `${tvSym} Live WS`,
    });
  }
}

function handleTimescaleOrDu(m: string, params: unknown[]): void {
  const csId = typeof params[0] === 'string' ? params[0] : '';
  const body = params[1] as Record<string, { s?: Array<{ i?: number; v?: number[] }> }> | undefined;
  if (!csId || !body) return;
  const entry = chartSessionsByCs.get(csId);
  if (!entry) return;

  const serKey = `s_${csId}`;
  const rawBars = body[serKey]?.s || Object.values(body)[0]?.s;
  if (!Array.isArray(rawBars) || rawBars.length === 0) return;

  const { decimals } = getSymbolMeta(entry.symbol);
  const parsed = parseTvBars(rawBars, decimals);
  if (parsed.length === 0) return;

  if (m === 'timescale_update' && !entry.ready) {
    const dedup = new Map<number, Candle>();
    for (const c of parsed) dedup.set(c.time, c);
    entry.candles = Array.from(dedup.values()).sort((a, b) => a.time - b.time).slice(-600);
    entry.ready = true;
    const waiters = entry.waiters.splice(0);
    for (const w of waiters) {
      clearTimeout(w.timer);
      w.resolve([...entry.candles]);
    }
    return;
  }

  // Real-time incremental candle update (`du` or live `timescale_update`)
  for (const bar of parsed) {
    const last = entry.candles[entry.candles.length - 1];
    if (!last || bar.time > last.time) {
      entry.candles.push(bar);
      if (entry.candles.length > 600) entry.candles.shift();
    } else if (bar.time === last.time) {
      entry.candles[entry.candles.length - 1] = bar;
    } else {
      const idx = entry.candles.findIndex((c) => c.time === bar.time);
      if (idx !== -1) entry.candles[idx] = bar;
    }
  }

  if (entry.ready && candleListener) {
    const latestBar = entry.candles[entry.candles.length - 1];
    if (latestBar) {
      candleListener({
        symbol: entry.symbol,
        timeframe: entry.timeframe,
        candle: latestBar,
      });
    }
  }
}

function scheduleOandaReconnect(): void {
  if (tvReconnectTimer) return;
  const attempt = Math.min(tvReconnectAttempts++, 5);
  const baseDelay = Math.min(15_000, 1500 * Math.pow(2, attempt));
  const jitter = Math.floor(Math.random() * 600);
  tvReconnectTimer = setTimeout(() => {
    tvReconnectTimer = null;
    connectOandaTvWs();
  }, baseDelay + jitter);
}

function connectOandaTvWs(): void {
  if (tvWs && (tvWs.readyState === WebSocket.OPEN || tvWs.readyState === WebSocket.CONNECTING)) {
    return;
  }

  tvWsReady = false;
  let ws: WebSocket;
  try {
    ws = new WebSocket('wss://data.tradingview.com/socket.io/websocket', {
      headers: {
        Origin: 'https://www.tradingview.com',
        'User-Agent': 'Mozilla/5.0',
      },
      handshakeTimeout: 8000,
    });
  } catch {
    scheduleOandaReconnect();
    return;
  }

  tvWs = ws;
  tvLastMessageMs = Date.now();

  if (tvWatchdogTimer) clearInterval(tvWatchdogTimer);
  tvWatchdogTimer = setInterval(() => {
    if (tvWs !== ws) return;
    if (Date.now() - tvLastMessageMs > 30_000) {
      try {
        ws.terminate();
      } catch {
        // Ignore terminate errors
      }
    }
  }, 10_000);

  let initialized = false;

  ws.on('message', (buf) => {
    tvLastMessageMs = Date.now();
    const raw = buf.toString();
    for (const frame of parseTvFrames(raw)) {
      if (frame.startsWith('~h~')) {
        try {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(`~m~${frame.length}~m~${frame}`);
          }
        } catch {
          // Ignore transient heartbeat write error
        }
        continue;
      }
      try {
        const obj = JSON.parse(frame) as { session_id?: string; m?: string; p?: unknown[] };
        if (!initialized && obj.session_id) {
          initialized = true;
          tvWsReady = true;
          tvReconnectAttempts = 0;
          tvWsConnectedAtMs = Date.now();
          tvQuoteSessionId = `qs_${Math.random().toString(36).slice(2, 10)}`;

          sendTv('set_auth_token', ['unauthorized_user_token']);
          sendTv('quote_create_session', [tvQuoteSessionId]);
          sendTv('quote_set_fields', [
            tvQuoteSessionId,
            'lp',
            'bid',
            'ask',
            'chp',
            'volume',
            'open_price',
            'high_price',
            'low_price',
          ]);
          const uniqueTvSyms = Array.from(new Set(Object.values(OANDA_TV_SYMBOL_MAP)));
          sendTv('quote_add_symbols', [tvQuoteSessionId, ...uniqueTvSyms]);

          const waiters = readyWaiters.splice(0);
          for (const fn of waiters) fn();
          continue;
        }

        if (obj.m === 'qsd' && Array.isArray(obj.p)) {
          handleQsdMessage(obj.p[1] as { n?: string; s?: string; v?: Record<string, unknown> });
        } else if ((obj.m === 'timescale_update' || obj.m === 'du') && Array.isArray(obj.p)) {
          handleTimescaleOrDu(obj.m, obj.p);
        } else if ((obj.m === 'series_error' || obj.m === 'symbol_error') && Array.isArray(obj.p)) {
          const csId = typeof obj.p[0] === 'string' ? obj.p[0] : '';
          const entry = chartSessionsByCs.get(csId);
          if (entry && !entry.ready) {
            const waiters = entry.waiters.splice(0);
            for (const w of waiters) {
              clearTimeout(w.timer);
              w.reject(new Error(`OANDA feed error for ${entry.symbol}`));
            }
            chartSessionsByKey.delete(entry.key);
            chartSessionsByCs.delete(csId);
          }
        }
      } catch {
        // Ignore non-JSON control frames
      }
    }
  });

  ws.on('close', () => {
    if (tvWs !== ws) return;
    tvWsReady = false;
    tvWs = null;
    if (tvWatchdogTimer) {
      clearInterval(tvWatchdogTimer);
      tvWatchdogTimer = null;
    }
    clearAllChartSessions('OANDA WebSocket disconnected');
    scheduleOandaReconnect();
  });

  ws.on('error', () => {
    try {
      ws.terminate();
    } catch {
      // Ignore close error
    }
  });
}

async function ensureTvWsReady(timeoutMs = 3000): Promise<boolean> {
  if (tvWsReady && tvWs?.readyState === WebSocket.OPEN) return true;
  connectOandaTvWs();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      const idx = readyWaiters.indexOf(onReady);
      if (idx !== -1) readyWaiters.splice(idx, 1);
      resolve(false);
    }, timeoutMs);
    const onReady = () => {
      clearTimeout(timer);
      resolve(true);
    };
    readyWaiters.push(onReady);
  });
}

export function startOandaRealtimeStream(
  onTick: (tick: MarketTick) => void,
  onCandleUpdate?: (update: { symbol: string; timeframe: Timeframe; candle: Candle }) => void
): void {
  tickListener = onTick;
  candleListener = onCandleUpdate || null;
  connectOandaTvWs();
}

export function isOandaWsConnected(): boolean {
  return tvWsReady && tvWs?.readyState === WebSocket.OPEN;
}

export function getOandaLiveQuote(appSymbol: string): MarketQuote | null {
  const cleanSym = appSymbol.toUpperCase();
  const tvSym = OANDA_TV_SYMBOL_MAP[cleanSym];
  if (!tvSym) return null;
  const q = liveTvQuotes.get(tvSym);
  if (!q || q.price <= 0) return null;
  const ageMs = Date.now() - q.updatedAtMs;
  if (ageMs > 120_000 && !isOandaWsConnected()) return null;

  const { decimals, pipSize } = getSymbolMeta(cleanSym);
  const spread = Number(Math.max(pipSize * 0.2, q.ask - q.bid).toFixed(decimals));
  return {
    symbol: cleanSym,
    price: Number(q.price.toFixed(decimals)),
    bid: Number(q.bid.toFixed(decimals)),
    ask: Number(q.ask.toFixed(decimals)),
    spread,
    change24hPct: Number(q.change24hPct.toFixed(2)),
    high24h: Number((q.high24h > 0 ? q.high24h : q.price).toFixed(decimals)),
    low24h: Number((q.low24h > 0 ? q.low24h : q.price).toFixed(decimals)),
    timestamp: new Date(q.updatedAtMs).toISOString(),
    source: `${tvSym} Live WS`,
    connectionStatus: isOandaWsConnected() ? 'CONNECTED' : 'DEGRADED',
    marketStatus: isOandaWsConnected() && ageMs < 20_000 ? 'LIVE' : 'DELAYED',
    latencyMs: tvWsConnectedAtMs ? 35 : 80,
    exnessStatus: 'OANDA_LIVE_STREAM',
  };
}

export async function getOandaLiveCandles(
  appSymbol: string,
  timeframe: Timeframe
): Promise<{
  candles: Candle[];
  source: string;
  timestamp: string;
  latencyMs: number;
  marketStatus: FeedStatus;
}> {
  const cleanSym = appSymbol.toUpperCase();
  const tvSym = OANDA_TV_SYMBOL_MAP[cleanSym];
  if (!tvSym) {
    throw new Error(`Unsupported OANDA symbol: ${cleanSym}`);
  }

  const t0 = Date.now();
  const key = `${cleanSym}:${timeframe}`;
  const existing = chartSessionsByKey.get(key);
  if (existing && existing.ready && existing.candles.length > 0 && isOandaWsConnected()) {
    existing.lastAccessedAt = Date.now();
    return {
      candles: [...existing.candles],
      source: `${tvSym} Live Stream`,
      timestamp: new Date().toISOString(),
      latencyMs: Math.max(1, Date.now() - t0),
      marketStatus: 'LIVE',
    };
  }

  const ready = await ensureTvWsReady(3200);
  if (!ready) {
    throw new Error('OANDA real-time WebSocket handshake timed out');
  }

  // Re-check if another concurrent caller created it while waiting
  let entry = chartSessionsByKey.get(key);
  if (entry && entry.ready && entry.candles.length > 0) {
    entry.lastAccessedAt = Date.now();
    return {
      candles: [...entry.candles],
      source: `${tvSym} Live Stream`,
      timestamp: new Date().toISOString(),
      latencyMs: Math.max(1, Date.now() - t0),
      marketStatus: 'LIVE',
    };
  }

  if (!entry) {
    evictIdleChartSessionsIfNeeded();
    const csId = `cs_${seriesCounter++}_${Math.random().toString(36).slice(2, 6)}`;
    entry = {
      key,
      symbol: cleanSym,
      timeframe,
      csId,
      candles: [],
      ready: false,
      lastAccessedAt: Date.now(),
      waiters: [],
    };
    chartSessionsByKey.set(key, entry);
    chartSessionsByCs.set(csId, entry);
    subscribeChartSessionOnWs(entry);
  }

  const candles = await new Promise<Candle[]>((resolve, reject) => {
    const timer = setTimeout(() => {
      const idx = entry!.waiters.findIndex((w) => w.timer === timer);
      if (idx !== -1) entry!.waiters.splice(idx, 1);
      reject(new Error(`OANDA candle series timeout for ${tvSym} (${timeframe})`));
    }, 4000);
    entry!.waiters.push({ resolve, reject, timer });
  });

  return {
    candles,
    source: `${tvSym} Live Stream`,
    timestamp: new Date().toISOString(),
    latencyMs: Math.max(1, Date.now() - t0),
    marketStatus: 'LIVE',
  };
}
