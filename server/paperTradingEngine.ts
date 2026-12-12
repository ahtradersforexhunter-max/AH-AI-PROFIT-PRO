import crypto from 'node:crypto';
import type {
  MarketQuote,
  MarketTick,
  PaperAccountConfig,
  PaperAccountState,
  PaperClosedTrade,
  PaperOrderInput,
  PaperPerformanceStats,
  PaperPosition,
  Timeframe,
  TradeSignal,
} from '../src/types/trading.ts';
import { getAllMarketQuotes, getMarketQuote, INSTRUMENTS } from './marketData.ts';
import { addAuditLog, getPersistedPaperState, savePersistedPaperState } from './store.ts';

const DEFAULT_PAPER_CONFIG: PaperAccountConfig = {
  startingBalanceUsd: 10_000,
  mode: 'MANUAL',
  defaultRiskPct: 1,
  defaultLeverage: 30,
  slippagePipsOrBps: 0.5,
  commissionPerLotUsd: 7,
  cryptoFeePct: 0.05,
  partialTpEnabled: true,
  moveSlToBeOnTp1: true,
  autoExecuteMinConfidence: 68,
};

function getContractUnitSize(symbol: string, category: string): number {
  const s = symbol.toUpperCase();
  if (category === 'FOREX') return 100_000;
  if (s === 'XAUUSD') return 100;
  if (s === 'XAGUSD') return 5_000;
  return 1;
}

function resolveQuoteToUsdRate(
  symbol: string,
  category: string,
  refPrice: number,
  quotesBySymbol?: Map<string, number>
): number {
  const s = symbol.toUpperCase();
  if (category !== 'FOREX' || s.endsWith('USD')) return 1;
  if (s.startsWith('USD') && refPrice > 0) return 1 / refPrice;

  const quoteCcy = s.slice(3, 6);
  const directUsdQuote = quotesBySymbol?.get(`USD${quoteCcy}`);
  if (directUsdQuote && directUsdQuote > 0) return 1 / directUsdQuote;

  const inverseUsdQuote = quotesBySymbol?.get(`${quoteCcy}USD`);
  if (inverseUsdQuote && inverseUsdQuote > 0) return inverseUsdQuote;

  if (quoteCcy === 'JPY') return 1 / 150;
  if (quoteCcy === 'CHF') return 1 / 0.88;
  if (quoteCcy === 'CAD') return 1 / 1.38;
  if (quoteCcy === 'GBP') return 1.27;
  if (quoteCcy === 'AUD') return 0.65;
  if (quoteCcy === 'NZD') return 0.60;
  return 1;
}

function getBaseToUsdRate(
  symbol: string,
  category: string,
  refPrice: number,
  quotesBySymbol?: Map<string, number>
): number {
  const s = symbol.toUpperCase();
  if (category !== 'FOREX') return refPrice;
  if (s.startsWith('USD')) return 1;
  if (s.endsWith('USD')) return refPrice;
  const baseCcy = s.slice(0, 3);
  const directUsdBase = quotesBySymbol?.get(`${baseCcy}USD`);
  if (directUsdBase && directUsdBase > 0) return directUsdBase;
  const invUsdBase = quotesBySymbol?.get(`USD${baseCcy}`);
  if (invUsdBase && invUsdBase > 0) return 1 / invUsdBase;
  return refPrice;
}

function computeStats(
  openPositions: PaperPosition[],
  closedTrades: PaperClosedTrade[],
  availableBalanceUsd: number,
  peakEquityUsd: number,
  prevMaxDdUsd: number,
  prevMaxDdPct: number
): {
  stats: PaperPerformanceStats;
  equityUsd: number;
  usedMarginUsd: number;
  peakEquityUsd: number;
} {
  const unrealizedPnlUsd = openPositions.reduce((s, p) => s + p.unrealizedPnlUsd + p.realizedPartialPnlUsd, 0);
  const realizedPnlUsd = closedTrades.reduce((s, t) => s + t.netPnlUsd, 0);
  const usedMarginUsd = openPositions.reduce((s, p) => s + p.marginUsedUsd, 0);
  const equityUsd = availableBalanceUsd + usedMarginUsd + unrealizedPnlUsd;

  const nextPeak = Math.max(peakEquityUsd, equityUsd);
  const curDdUsd = Math.max(0, nextPeak - equityUsd);
  const curDdPct = nextPeak > 0 ? (curDdUsd / nextPeak) * 100 : 0;
  const maxDrawdownUsd = Math.max(prevMaxDdUsd, curDdUsd);
  const maxDrawdownPct = Math.max(prevMaxDdPct, curDdPct);

  const winningTrades = closedTrades.filter((t) => t.outcome === 'WIN').length;
  const losingTrades = closedTrades.filter((t) => t.outcome === 'LOSS').length;
  const breakevenTrades = closedTrades.filter((t) => t.outcome === 'BREAKEVEN').length;
  const grossProfit = closedTrades.filter((t) => t.netPnlUsd > 0).reduce((s, t) => s + t.netPnlUsd, 0);
  const grossLoss = Math.abs(closedTrades.filter((t) => t.netPnlUsd < 0).reduce((s, t) => s + t.netPnlUsd, 0));
  const avgRiskReward =
    closedTrades.length > 0
      ? Number((closedTrades.reduce((s, t) => s + t.rMultiple, 0) / closedTrades.length).toFixed(2))
      : 0;

  return {
    equityUsd: Number(equityUsd.toFixed(2)),
    usedMarginUsd: Number(usedMarginUsd.toFixed(2)),
    peakEquityUsd: Number(nextPeak.toFixed(2)),
    stats: {
      totalClosedTrades: closedTrades.length,
      winningTrades,
      losingTrades,
      breakevenTrades,
      winRatePct:
        closedTrades.length > 0 ? Number(((winningTrades / closedTrades.length) * 100).toFixed(2)) : 0,
      realizedPnlUsd: Number(realizedPnlUsd.toFixed(2)),
      unrealizedPnlUsd: Number(unrealizedPnlUsd.toFixed(2)),
      netPnlUsd: Number((realizedPnlUsd + unrealizedPnlUsd).toFixed(2)),
      profitFactor: grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 99 : null,
      maxDrawdownUsd: Number(maxDrawdownUsd.toFixed(2)),
      maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
      avgRiskReward,
    },
  };
}

function createInitialPaperState(startingBalanceUsd = DEFAULT_PAPER_CONFIG.startingBalanceUsd): PaperAccountState {
  const bal = Math.max(100, Number(startingBalanceUsd) || DEFAULT_PAPER_CONFIG.startingBalanceUsd);
  const now = new Date().toISOString();
  return {
    simulated: true,
    config: { ...DEFAULT_PAPER_CONFIG, startingBalanceUsd: bal },
    availableBalanceUsd: Number(bal.toFixed(2)),
    equityUsd: Number(bal.toFixed(2)),
    usedMarginUsd: 0,
    peakEquityUsd: Number(bal.toFixed(2)),
    openPositions: [],
    closedTrades: [],
    stats: {
      totalClosedTrades: 0,
      winningTrades: 0,
      losingTrades: 0,
      breakevenTrades: 0,
      winRatePct: 0,
      realizedPnlUsd: 0,
      unrealizedPnlUsd: 0,
      netPnlUsd: 0,
      profitFactor: null,
      maxDrawdownUsd: 0,
      maxDrawdownPct: 0,
      avgRiskReward: 0,
    },
    lastTickEvaluatedAt: null,
    updatedAt: now,
  };
}

let paperState: PaperAccountState = getPersistedPaperState() || createInitialPaperState();
const lastQuotePriceMap = new Map<string, number>();

function persistAndRefreshPaperState(): PaperAccountState {
  const recalculated = computeStats(
    paperState.openPositions,
    paperState.closedTrades,
    paperState.availableBalanceUsd,
    paperState.peakEquityUsd,
    paperState.stats.maxDrawdownUsd,
    paperState.stats.maxDrawdownPct
  );
  paperState = {
    ...paperState,
    ...recalculated,
    updatedAt: new Date().toISOString(),
  };
  savePersistedPaperState(paperState);
  return paperState;
}

export function getPaperAccountState(): PaperAccountState {
  return paperState;
}

export function updatePaperConfig(patch: Partial<PaperAccountConfig>): PaperAccountState {
  const next: PaperAccountConfig = {
    ...paperState.config,
    ...(patch.mode === 'MANUAL' || patch.mode === 'AUTO_AI' ? { mode: patch.mode } : {}),
    ...(Number.isFinite(Number(patch.defaultRiskPct))
      ? { defaultRiskPct: Math.max(0.1, Math.min(10, Number(patch.defaultRiskPct))) }
      : {}),
    ...(Number.isFinite(Number(patch.defaultLeverage))
      ? { defaultLeverage: Math.max(1, Math.min(200, Number(patch.defaultLeverage))) }
      : {}),
    ...(Number.isFinite(Number(patch.slippagePipsOrBps))
      ? { slippagePipsOrBps: Math.max(0, Math.min(100, Number(patch.slippagePipsOrBps))) }
      : {}),
    ...(Number.isFinite(Number(patch.commissionPerLotUsd))
      ? { commissionPerLotUsd: Math.max(0, Math.min(50, Number(patch.commissionPerLotUsd))) }
      : {}),
    ...(Number.isFinite(Number(patch.cryptoFeePct))
      ? { cryptoFeePct: Math.max(0, Math.min(1, Number(patch.cryptoFeePct))) }
      : {}),
    ...(typeof patch.partialTpEnabled === 'boolean' ? { partialTpEnabled: patch.partialTpEnabled } : {}),
    ...(typeof patch.moveSlToBeOnTp1 === 'boolean' ? { moveSlToBeOnTp1: patch.moveSlToBeOnTp1 } : {}),
    ...(Number.isFinite(Number(patch.autoExecuteMinConfidence))
      ? { autoExecuteMinConfidence: Math.max(40, Math.min(95, Number(patch.autoExecuteMinConfidence))) }
      : {}),
  };
  paperState.config = next;
  addAuditLog('PAPER_TRADING', 'CONFIG_UPDATED', next.mode, `Risk=${next.defaultRiskPct}%, Lev=${next.defaultLeverage}x`);
  return persistAndRefreshPaperState();
}

export function resetPaperAccount(startingBalanceUsd?: number): PaperAccountState {
  const bal = Number.isFinite(Number(startingBalanceUsd))
    ? Math.max(100, Math.min(100_000_000, Number(startingBalanceUsd)))
    : paperState.config.startingBalanceUsd;
  const prevConfig = { ...paperState.config, startingBalanceUsd: bal };
  paperState = createInitialPaperState(bal);
  paperState.config = prevConfig;
  addAuditLog('PAPER_TRADING', 'ACCOUNT_RESET', `$${bal}`, 'Virtual Paper Trading account reset');
  return persistAndRefreshPaperState();
}

async function refreshQuoteLookupMap(): Promise<Map<string, number>> {
  try {
    const all = await getAllMarketQuotes();
    for (const q of all) {
      if (q.price > 0) lastQuotePriceMap.set(q.symbol.toUpperCase(), q.price);
    }
  } catch {
    // Keep existing cached prices
  }
  return lastQuotePriceMap;
}

function buildSizeAndRisk(params: {
  symbol: string;
  category: string;
  entryPrice: number;
  stopLoss: number;
  pipSize: number;
  equityUsd: number;
  riskPct: number;
  leverage: number;
  explicitOrderSize?: number;
}): {
  size: number;
  sizeLabel: string;
  riskAmountUsd: number;
  marginUsedUsd: number;
  commissionUsd: number;
} {
  const unitSize = getContractUnitSize(params.symbol, params.category);
  const qToUsd = resolveQuoteToUsdRate(params.symbol, params.category, params.entryPrice, lastQuotePriceMap);
  const slDist = Math.max(Math.abs(params.entryPrice - params.stopLoss), params.pipSize * 2);

  let size = Number(params.explicitOrderSize || 0);
  if (!Number.isFinite(size) || size <= 0) {
    const targetRiskUsd = params.equityUsd * (params.riskPct / 100);
    size = targetRiskUsd / (slDist * unitSize * qToUsd);
  }

  if (params.category === 'CRYPTO') {
    size = Number(Math.max(0.0001, size).toFixed(4));
  } else {
    size = Number(Math.max(0.01, Math.min(100, size)).toFixed(2));
  }

  const riskAmountUsd = Number((slDist * size * unitSize * qToUsd).toFixed(2));
  const baseUsdPerUnit = getBaseToUsdRate(params.symbol, params.category, params.entryPrice, lastQuotePriceMap);
  const notionalUsd = size * unitSize * baseUsdPerUnit;
  const marginUsedUsd = Number((notionalUsd / Math.max(1, params.leverage)).toFixed(2));

  const commissionUsd =
    params.category === 'CRYPTO'
      ? Number((notionalUsd * (paperState.config.cryptoFeePct / 100) * 2).toFixed(2))
      : Number((size * paperState.config.commissionPerLotUsd).toFixed(2));

  const sizeLabel =
    params.category === 'CRYPTO'
      ? `${size} ${params.symbol.replace(/USD.*$/, '')}`
      : `${size.toFixed(2)} lots`;

  return { size, sizeLabel, riskAmountUsd, marginUsedUsd, commissionUsd };
}

export async function placeManualPaperOrder(
  input: PaperOrderInput
): Promise<{ state: PaperAccountState; position: PaperPosition }> {
  const symbol = input.symbol.toUpperCase();
  const inst = INSTRUMENTS.find((i) => i.symbol === symbol);
  if (!inst) {
    throw new Error(`Unsupported symbol "${symbol}" for paper trading.`);
  }

  await refreshQuoteLookupMap();
  const quote = await getMarketQuote(symbol);
  if (!quote || quote.price <= 0) {
    throw new Error(`Live/delayed market price unavailable for ${symbol}. Cannot place simulated order.`);
  }
  lastQuotePriceMap.set(symbol, quote.price);

  const slipOffset =
    inst.category === 'CRYPTO'
      ? quote.price * (paperState.config.slippagePipsOrBps / 10_000)
      : paperState.config.slippagePipsOrBps * inst.pipSize;

  const bid = quote.bid > 0 ? quote.bid : quote.price;
  const ask = quote.ask > 0 ? quote.ask : quote.price;
  const spreadRaw = Math.max(0, ask - bid);

  const entryPrice = Number(
    (input.direction === 'LONG' ? ask + slipOffset : bid - slipOffset).toFixed(inst.decimals)
  );
  const fallbackSlDist = Math.max(inst.pipSize * 20, entryPrice * 0.008);
  const stopLoss = Number(
    (
      input.stopLoss && Number.isFinite(input.stopLoss) && input.stopLoss > 0
        ? input.stopLoss
        : input.direction === 'LONG'
        ? entryPrice - fallbackSlDist
        : entryPrice + fallbackSlDist
    ).toFixed(inst.decimals)
  );

  if (input.direction === 'LONG' && stopLoss >= entryPrice) {
    throw new Error('For a LONG paper trade, Stop Loss must be strictly below the entry price.');
  }
  if (input.direction === 'SHORT' && stopLoss <= entryPrice) {
    throw new Error('For a SHORT paper trade, Stop Loss must be strictly above the entry price.');
  }

  const riskDist = Math.abs(entryPrice - stopLoss);
  const tp1 = Number(
    (input.tp1 && Number.isFinite(input.tp1)
      ? input.tp1
      : input.direction === 'LONG'
      ? entryPrice + riskDist * 1.2
      : entryPrice - riskDist * 1.2
    ).toFixed(inst.decimals)
  );
  const tp2 = Number(
    (input.tp2 && Number.isFinite(input.tp2)
      ? input.tp2
      : input.direction === 'LONG'
      ? entryPrice + riskDist * 2.2
      : entryPrice - riskDist * 2.2
    ).toFixed(inst.decimals)
  );
  const tp3 = Number(
    (input.tp3 && Number.isFinite(input.tp3)
      ? input.tp3
      : input.direction === 'LONG'
      ? entryPrice + riskDist * 3.3
      : entryPrice - riskDist * 3.3
    ).toFixed(inst.decimals)
  );

  const leverage = Math.max(1, Math.min(200, Number(input.leverage) || paperState.config.defaultLeverage));
  const riskPct = Math.max(0.1, Math.min(10, Number(input.riskPct) || paperState.config.defaultRiskPct));

  const sizing = buildSizeAndRisk({
    symbol,
    category: inst.category,
    entryPrice,
    stopLoss,
    pipSize: inst.pipSize,
    equityUsd: paperState.equityUsd,
    riskPct,
    leverage,
    explicitOrderSize: input.orderSize,
  });

  if (sizing.marginUsedUsd > paperState.availableBalanceUsd) {
    throw new Error(
      `Insufficient virtual margin ($${sizing.marginUsedUsd.toFixed(2)} required, $${paperState.availableBalanceUsd.toFixed(2)} available).`
    );
  }

  const nowIso = new Date().toISOString();
  const position: PaperPosition = {
    id: crypto.randomUUID(),
    simulated: true,
    symbol,
    category: inst.category,
    direction: input.direction,
    source: 'MANUAL',
    timeframe: input.timeframe || '1H',
    entryPrice,
    currentPrice: quote.price,
    stopLoss,
    effectiveStopLoss: stopLoss,
    tp1,
    tp2,
    tp3,
    initialSize: sizing.size,
    remainingSize: sizing.size,
    sizeLabel: sizing.sizeLabel,
    leverage,
    marginUsedUsd: sizing.marginUsedUsd,
    spreadApplied: Number(spreadRaw.toFixed(inst.decimals)),
    slippageApplied: Number(slipOffset.toFixed(inst.decimals)),
    commissionUsd: sizing.commissionUsd,
    unrealizedPnlUsd: 0,
    realizedPartialPnlUsd: 0,
    tp1Hit: false,
    tp2Hit: false,
    breakEvenActive: false,
    riskAmountUsd: sizing.riskAmountUsd,
    entryReason: input.entryReason?.trim() || 'Manual Virtual Paper Order',
    marketSnapshot: {
      bid,
      ask,
      spread: Number(spreadRaw.toFixed(inst.decimals)),
      source: quote.source,
      timestamp: quote.timestamp,
    },
    openedAt: nowIso,
    updatedAt: nowIso,
  };

  paperState.availableBalanceUsd = Number(
    (paperState.availableBalanceUsd - position.marginUsedUsd - position.commissionUsd).toFixed(2)
  );
  paperState.openPositions.unshift(position);
  addAuditLog('PAPER_TRADING', 'OPEN_MANUAL', symbol, `${position.direction} ${position.sizeLabel} @ ${entryPrice}`);
  const state = persistAndRefreshPaperState();
  return { state, position };
}

export async function executeSignalAsPaperTrade(
  signal: TradeSignal,
  source: 'AI_AUTO' | 'AI_MANUAL_IMPORT'
): Promise<{ state: PaperAccountState; position?: PaperPosition; skippedReason?: string }> {
  if (signal.direction !== 'LONG' && signal.direction !== 'SHORT') {
    return { state: paperState, skippedReason: 'Signal direction is NO_TRADE.' };
  }
  if (signal.confirmationStatus === 'WAITING FOR CANDLE CLOSE') {
    return {
      state: paperState,
      skippedReason: `Signal ${signal.tradeCode} is waiting for ${signal.timeframe} candle close confirmation.`,
    };
  }
  if (paperState.openPositions.some((p) => p.signalId === signal.id)) {
    return { state: paperState, skippedReason: `Signal ${signal.tradeCode} already has an open paper position.` };
  }
  if (
    source === 'AI_AUTO' &&
    paperState.openPositions.some((p) => p.symbol === signal.symbol && p.direction === signal.direction)
  ) {
    return { state: paperState, skippedReason: `Open ${signal.direction} paper position already exists for ${signal.symbol}.` };
  }

  const inst = INSTRUMENTS.find((i) => i.symbol === signal.symbol.toUpperCase());
  if (!inst) {
    return { state: paperState, skippedReason: `Unsupported instrument ${signal.symbol}.` };
  }

  await refreshQuoteLookupMap();
  const quote = await getMarketQuote(signal.symbol);
  if (!quote || quote.price <= 0) {
    return { state: paperState, skippedReason: `Live market price unavailable for ${signal.symbol}.` };
  }
  lastQuotePriceMap.set(signal.symbol.toUpperCase(), quote.price);

  const slipOffset =
    inst.category === 'CRYPTO'
      ? quote.price * (paperState.config.slippagePipsOrBps / 10_000)
      : paperState.config.slippagePipsOrBps * inst.pipSize;
  const bid = quote.bid > 0 ? quote.bid : quote.price;
  const ask = quote.ask > 0 ? quote.ask : quote.price;
  const spreadRaw = Math.max(0, ask - bid);

  const entryPrice = Number(
    (signal.direction === 'LONG' ? ask + slipOffset : bid - slipOffset).toFixed(inst.decimals)
  );
  const stopLoss = Number(signal.stopLoss.toFixed(inst.decimals));
  if (
    (signal.direction === 'LONG' && stopLoss >= entryPrice) ||
    (signal.direction === 'SHORT' && stopLoss <= entryPrice)
  ) {
    return { state: paperState, skippedReason: 'Live market price already moved past signal Stop Loss.' };
  }

  const sizing = buildSizeAndRisk({
    symbol: inst.symbol,
    category: inst.category,
    entryPrice,
    stopLoss,
    pipSize: inst.pipSize,
    equityUsd: paperState.equityUsd,
    riskPct: paperState.config.defaultRiskPct,
    leverage: paperState.config.defaultLeverage,
  });

  if (sizing.marginUsedUsd > paperState.availableBalanceUsd) {
    return { state: paperState, skippedReason: 'Insufficient virtual margin for AI paper trade.' };
  }

  const nowIso = new Date().toISOString();
  const position: PaperPosition = {
    id: crypto.randomUUID(),
    simulated: true,
    symbol: inst.symbol,
    category: inst.category,
    direction: signal.direction,
    source,
    signalId: signal.id,
    signalTradeCode: signal.tradeCode,
    timeframe: signal.timeframe,
    entryPrice,
    currentPrice: quote.price,
    stopLoss,
    effectiveStopLoss: stopLoss,
    tp1: Number(signal.tp1.toFixed(inst.decimals)),
    tp2: Number(signal.tp2.toFixed(inst.decimals)),
    tp3: Number(signal.tp3.toFixed(inst.decimals)),
    initialSize: sizing.size,
    remainingSize: sizing.size,
    sizeLabel: sizing.sizeLabel,
    leverage: paperState.config.defaultLeverage,
    marginUsedUsd: sizing.marginUsedUsd,
    spreadApplied: Number(spreadRaw.toFixed(inst.decimals)),
    slippageApplied: Number(slipOffset.toFixed(inst.decimals)),
    commissionUsd: sizing.commissionUsd,
    unrealizedPnlUsd: 0,
    realizedPartialPnlUsd: 0,
    tp1Hit: false,
    tp2Hit: false,
    breakEvenActive: false,
    riskAmountUsd: sizing.riskAmountUsd,
    entryReason: signal.reasonForEntry || signal.analysisSummary || signal.selectedMethodology || 'AH AI Signal',
    signalSnapshot: signal,
    marketSnapshot: {
      bid,
      ask,
      spread: Number(spreadRaw.toFixed(inst.decimals)),
      source: quote.source,
      timestamp: quote.timestamp,
    },
    openedAt: nowIso,
    updatedAt: nowIso,
  };

  paperState.availableBalanceUsd = Number(
    (paperState.availableBalanceUsd - position.marginUsedUsd - position.commissionUsd).toFixed(2)
  );
  paperState.openPositions.unshift(position);
  addAuditLog(
    'PAPER_TRADING',
    source === 'AI_AUTO' ? 'AUTO_AI_OPEN' : 'SIGNAL_IMPORT_OPEN',
    inst.symbol,
    `${signal.tradeCode} ${position.direction} ${position.sizeLabel} @ ${entryPrice}`
  );
  const state = persistAndRefreshPaperState();
  return { state, position };
}

export async function maybeAutoExecutePaperSignal(
  signal: TradeSignal
): Promise<{ executed: boolean; state: PaperAccountState; position?: PaperPosition }> {
  if (paperState.config.mode !== 'AUTO_AI') {
    return { executed: false, state: paperState };
  }
  if (signal.direction !== 'LONG' && signal.direction !== 'SHORT') {
    return { executed: false, state: paperState };
  }
  if (signal.confirmationStatus === 'WAITING FOR CANDLE CLOSE') {
    return { executed: false, state: paperState };
  }
  if ((signal.confidenceScore ?? 0) < paperState.config.autoExecuteMinConfidence) {
    return { executed: false, state: paperState };
  }
  const res = await executeSignalAsPaperTrade(signal, 'AI_AUTO');
  return { executed: Boolean(res.position), state: res.state, position: res.position };
}

function finalizePositionClose(pos: PaperPosition, exitPrice: number, exitReason: string): PaperClosedTrade {
  const inst = INSTRUMENTS.find((i) => i.symbol === pos.symbol);
  const decimals = inst?.decimals ?? 4;
  const unitSize = getContractUnitSize(pos.symbol, pos.category);
  const qToUsd = resolveQuoteToUsdRate(pos.symbol, pos.category, exitPrice, lastQuotePriceMap);

  const remGross =
    (pos.direction === 'LONG'
      ? (exitPrice - pos.entryPrice) * pos.remainingSize * unitSize
      : (pos.entryPrice - exitPrice) * pos.remainingSize * unitSize) * qToUsd;
  const totalGross = pos.realizedPartialPnlUsd + remGross;
  const netPnlUsd = totalGross - pos.commissionUsd;
  const rMultiple = pos.riskAmountUsd > 0 ? Number((netPnlUsd / pos.riskAmountUsd).toFixed(2)) : 0;
  const outcome: PaperClosedTrade['outcome'] =
    netPnlUsd > Math.max(0.5, pos.riskAmountUsd * 0.05)
      ? 'WIN'
      : netPnlUsd < -Math.max(0.5, pos.riskAmountUsd * 0.05)
      ? 'LOSS'
      : 'BREAKEVEN';

  // Return initial margin + remaining gross PnL (partial profits stay in balance/total gross; commission already deducted at open)
  paperState.availableBalanceUsd = Number(
    (paperState.availableBalanceUsd + pos.marginUsedUsd + remGross).toFixed(2)
  );

  const closedTrade: PaperClosedTrade = {
    id: crypto.randomUUID(),
    simulated: true,
    symbol: pos.symbol,
    category: pos.category,
    direction: pos.direction,
    source: pos.source,
    signalId: pos.signalId,
    signalTradeCode: pos.signalTradeCode,
    timeframe: pos.timeframe,
    entryPrice: pos.entryPrice,
    exitPrice: Number(exitPrice.toFixed(decimals)),
    stopLoss: pos.stopLoss,
    tp1: pos.tp1,
    tp2: pos.tp2,
    tp3: pos.tp3,
    size: pos.initialSize,
    sizeLabel: pos.sizeLabel,
    leverage: pos.leverage,
    riskAmountUsd: pos.riskAmountUsd,
    commissionUsd: pos.commissionUsd,
    grossPnlUsd: Number(totalGross.toFixed(2)),
    netPnlUsd: Number(netPnlUsd.toFixed(2)),
    rMultiple,
    outcome,
    tp1Hit: pos.tp1Hit,
    tp2Hit: pos.tp2Hit,
    tp3Hit: exitReason.includes('TP3'),
    entryReason: pos.entryReason,
    exitReason,
    signalSnapshot: pos.signalSnapshot,
    marketSnapshot: pos.marketSnapshot,
    openedAt: pos.openedAt,
    closedAt: new Date().toISOString(),
  };

  paperState.openPositions = paperState.openPositions.filter((p) => p.id !== pos.id);
  paperState.closedTrades.unshift(closedTrade);
  if (paperState.closedTrades.length > 300) paperState.closedTrades.pop();
  addAuditLog(
    'PAPER_TRADING',
    'POSITION_CLOSED',
    pos.symbol,
    `${exitReason} @ ${closedTrade.exitPrice} | Net ${closedTrade.netPnlUsd >= 0 ? '+' : ''}$${closedTrade.netPnlUsd}`
  );
  return closedTrade;
}

export async function closePaperPosition(
  positionId: string
): Promise<{ state: PaperAccountState; closedTrade: PaperClosedTrade }> {
  const pos = paperState.openPositions.find((p) => p.id === positionId);
  if (!pos) {
    throw new Error('Open paper position not found.');
  }
  await refreshQuoteLookupMap();
  const quote = await getMarketQuote(pos.symbol).catch(() => null);
  const exitPrice =
    quote && quote.price > 0
      ? pos.direction === 'LONG'
        ? quote.bid > 0
          ? quote.bid
          : quote.price
        : quote.ask > 0
        ? quote.ask
        : quote.price
      : pos.currentPrice;

  const closedTrade = finalizePositionClose(pos, exitPrice, 'Manual Market Close');
  const state = persistAndRefreshPaperState();
  return { state, closedTrade };
}

export function modifyPaperPosition(
  positionId: string,
  patch: { stopLoss?: number; tp1?: number; tp2?: number; tp3?: number }
): PaperAccountState {
  const pos = paperState.openPositions.find((p) => p.id === positionId);
  if (!pos) {
    throw new Error('Open paper position not found.');
  }
  const inst = INSTRUMENTS.find((i) => i.symbol === pos.symbol);
  const decimals = inst?.decimals ?? 4;

  if (Number.isFinite(Number(patch.stopLoss)) && Number(patch.stopLoss) > 0) {
    const nextSl = Number(Number(patch.stopLoss).toFixed(decimals));
    pos.stopLoss = nextSl;
    pos.effectiveStopLoss = nextSl;
  }
  if (Number.isFinite(Number(patch.tp1)) && Number(patch.tp1) > 0) {
    pos.tp1 = Number(Number(patch.tp1).toFixed(decimals));
  }
  if (Number.isFinite(Number(patch.tp2)) && Number(patch.tp2) > 0) {
    pos.tp2 = Number(Number(patch.tp2).toFixed(decimals));
  }
  if (Number.isFinite(Number(patch.tp3)) && Number(patch.tp3) > 0) {
    pos.tp3 = Number(Number(patch.tp3).toFixed(decimals));
  }
  pos.updatedAt = new Date().toISOString();
  return persistAndRefreshPaperState();
}

function evaluatePositionPrice(
  pos: PaperPosition,
  markPrice: number,
  bidPrice?: number,
  askPrice?: number
): { closed?: PaperClosedTrade; changed: boolean } {
  const inst = INSTRUMENTS.find((i) => i.symbol === pos.symbol);
  const decimals = inst?.decimals ?? 4;
  const unitSize = getContractUnitSize(pos.symbol, pos.category);
  const qToUsd = resolveQuoteToUsdRate(pos.symbol, pos.category, markPrice, lastQuotePriceMap);

  const execExitPrice =
    pos.direction === 'LONG'
      ? bidPrice && bidPrice > 0
        ? bidPrice
        : markPrice
      : askPrice && askPrice > 0
      ? askPrice
      : markPrice;

  let changed = Math.abs(pos.currentPrice - execExitPrice) > 1e-8;
  pos.currentPrice = Number(execExitPrice.toFixed(decimals));
  pos.updatedAt = new Date().toISOString();

  // Check SL & TPs against executable price (LONG exits at Bid; SHORT exits at Ask)
  if (pos.direction === 'LONG') {
    if (execExitPrice <= pos.effectiveStopLoss) {
      const reason = pos.breakEvenActive && pos.effectiveStopLoss >= pos.entryPrice
        ? 'Protected Break-Even / Trailing Stop Hit'
        : 'Stop Loss Hit';
      return { closed: finalizePositionClose(pos, pos.effectiveStopLoss, reason), changed: true };
    }
    if (execExitPrice >= pos.tp3) {
      return { closed: finalizePositionClose(pos, pos.tp3, 'TP3 Final Target Hit'), changed: true };
    }
    if (!pos.tp1Hit && execExitPrice >= pos.tp1) {
      pos.tp1Hit = true;
      changed = true;
      if (paperState.config.partialTpEnabled && pos.remainingSize > 0) {
        const closeQty = Number((pos.initialSize * 0.4).toFixed(pos.category === 'CRYPTO' ? 4 : 2));
        if (closeQty > 0 && closeQty < pos.remainingSize) {
          const partGross = (pos.tp1 - pos.entryPrice) * closeQty * unitSize * qToUsd;
          pos.realizedPartialPnlUsd = Number((pos.realizedPartialPnlUsd + partGross).toFixed(2));
          paperState.availableBalanceUsd = Number((paperState.availableBalanceUsd + partGross).toFixed(2));
          pos.remainingSize = Number((pos.remainingSize - closeQty).toFixed(pos.category === 'CRYPTO' ? 4 : 2));
        }
      }
      if (paperState.config.moveSlToBeOnTp1) {
        pos.breakEvenActive = true;
        pos.effectiveStopLoss = Math.max(pos.effectiveStopLoss, pos.entryPrice);
      }
    }
    if (!pos.tp2Hit && execExitPrice >= pos.tp2) {
      pos.tp2Hit = true;
      changed = true;
      if (paperState.config.partialTpEnabled && pos.remainingSize > 0) {
        const closeQty = Number((pos.initialSize * 0.35).toFixed(pos.category === 'CRYPTO' ? 4 : 2));
        if (closeQty > 0 && closeQty < pos.remainingSize) {
          const partGross = (pos.tp2 - pos.entryPrice) * closeQty * unitSize * qToUsd;
          pos.realizedPartialPnlUsd = Number((pos.realizedPartialPnlUsd + partGross).toFixed(2));
          paperState.availableBalanceUsd = Number((paperState.availableBalanceUsd + partGross).toFixed(2));
          pos.remainingSize = Number((pos.remainingSize - closeQty).toFixed(pos.category === 'CRYPTO' ? 4 : 2));
          pos.effectiveStopLoss = Math.max(pos.effectiveStopLoss, pos.tp1);
        }
      } else {
        return { closed: finalizePositionClose(pos, pos.tp2, 'TP2 Target Hit'), changed: true };
      }
    }
  } else {
    if (execExitPrice >= pos.effectiveStopLoss) {
      const reason = pos.breakEvenActive && pos.effectiveStopLoss <= pos.entryPrice
        ? 'Protected Break-Even / Trailing Stop Hit'
        : 'Stop Loss Hit';
      return { closed: finalizePositionClose(pos, pos.effectiveStopLoss, reason), changed: true };
    }
    if (execExitPrice <= pos.tp3) {
      return { closed: finalizePositionClose(pos, pos.tp3, 'TP3 Final Target Hit'), changed: true };
    }
    if (!pos.tp1Hit && execExitPrice <= pos.tp1) {
      pos.tp1Hit = true;
      changed = true;
      if (paperState.config.partialTpEnabled && pos.remainingSize > 0) {
        const closeQty = Number((pos.initialSize * 0.4).toFixed(pos.category === 'CRYPTO' ? 4 : 2));
        if (closeQty > 0 && closeQty < pos.remainingSize) {
          const partGross = (pos.entryPrice - pos.tp1) * closeQty * unitSize * qToUsd;
          pos.realizedPartialPnlUsd = Number((pos.realizedPartialPnlUsd + partGross).toFixed(2));
          paperState.availableBalanceUsd = Number((paperState.availableBalanceUsd + partGross).toFixed(2));
          pos.remainingSize = Number((pos.remainingSize - closeQty).toFixed(pos.category === 'CRYPTO' ? 4 : 2));
        }
      }
      if (paperState.config.moveSlToBeOnTp1) {
        pos.breakEvenActive = true;
        pos.effectiveStopLoss = Math.min(pos.effectiveStopLoss, pos.entryPrice);
      }
    }
    if (!pos.tp2Hit && execExitPrice <= pos.tp2) {
      pos.tp2Hit = true;
      changed = true;
      if (paperState.config.partialTpEnabled && pos.remainingSize > 0) {
        const closeQty = Number((pos.initialSize * 0.35).toFixed(pos.category === 'CRYPTO' ? 4 : 2));
        if (closeQty > 0 && closeQty < pos.remainingSize) {
          const partGross = (pos.entryPrice - pos.tp2) * closeQty * unitSize * qToUsd;
          pos.realizedPartialPnlUsd = Number((pos.realizedPartialPnlUsd + partGross).toFixed(2));
          paperState.availableBalanceUsd = Number((paperState.availableBalanceUsd + partGross).toFixed(2));
          pos.remainingSize = Number((pos.remainingSize - closeQty).toFixed(pos.category === 'CRYPTO' ? 4 : 2));
          pos.effectiveStopLoss = Math.min(pos.effectiveStopLoss, pos.tp1);
        }
      } else {
        return { closed: finalizePositionClose(pos, pos.tp2, 'TP2 Target Hit'), changed: true };
      }
    }
  }

  const nextUnrealized = Number(
    (
      (pos.direction === 'LONG'
        ? (execExitPrice - pos.entryPrice) * pos.remainingSize * unitSize
        : (pos.entryPrice - execExitPrice) * pos.remainingSize * unitSize) * qToUsd
    ).toFixed(2)
  );
  if (Math.abs(pos.unrealizedPnlUsd - nextUnrealized) >= 0.01) {
    pos.unrealizedPnlUsd = nextUnrealized;
    changed = true;
  }

  return { changed };
}

export function processPaperMarketTick(tick: MarketTick): {
  state: PaperAccountState;
  changed: boolean;
  closedTrades: PaperClosedTrade[];
} {
  const sym = tick.symbol.toUpperCase();
  if (tick.price > 0) lastQuotePriceMap.set(sym, tick.price);

  const matching = paperState.openPositions.filter((p) => p.symbol === sym);
  if (matching.length === 0) {
    return { state: paperState, changed: false, closedTrades: [] };
  }

  let anyChanged = false;
  const closedTrades: PaperClosedTrade[] = [];
  for (const pos of matching) {
    const res = evaluatePositionPrice(pos, tick.price, tick.bid, tick.ask);
    if (res.changed) anyChanged = true;
    if (res.closed) closedTrades.push(res.closed);
  }

  if (anyChanged || closedTrades.length > 0) {
    paperState.lastTickEvaluatedAt = tick.timestamp || new Date().toISOString();
    persistAndRefreshPaperState();
  }
  return { state: paperState, changed: anyChanged || closedTrades.length > 0, closedTrades };
}

export function processPaperQuotes(quotes: MarketQuote[]): {
  state: PaperAccountState;
  changed: boolean;
  closedTrades: PaperClosedTrade[];
} {
  for (const q of quotes) {
    if (q.price > 0) lastQuotePriceMap.set(q.symbol.toUpperCase(), q.price);
  }
  if (paperState.openPositions.length === 0) {
    return { state: paperState, changed: false, closedTrades: [] };
  }
  const bySym = new Map<string, MarketQuote>();
  for (const q of quotes) bySym.set(q.symbol.toUpperCase(), q);

  let anyChanged = false;
  const closedTrades: PaperClosedTrade[] = [];
  for (const pos of [...paperState.openPositions]) {
    const q = bySym.get(pos.symbol);
    if (!q || q.price <= 0) continue;
    const res = evaluatePositionPrice(pos, q.price, q.bid, q.ask);
    if (res.changed) anyChanged = true;
    if (res.closed) closedTrades.push(res.closed);
  }

  if (anyChanged || closedTrades.length > 0) {
    paperState.lastTickEvaluatedAt = new Date().toISOString();
    persistAndRefreshPaperState();
  }
  return { state: paperState, changed: anyChanged || closedTrades.length > 0, closedTrades };
}
