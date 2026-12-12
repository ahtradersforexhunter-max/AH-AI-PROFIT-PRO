import crypto from 'node:crypto';
import type {
  BacktestConfig,
  BacktestEquityPoint,
  BacktestMetrics,
  BacktestResult,
  BacktestTrade,
  Candle,
  Timeframe,
} from '../src/types/trading.ts';
import { getHistoricalCandlesRange, INSTRUMENTS, TIMEFRAME_SECONDS } from './marketData.ts';
import { getCandleCloseTimestampSec, evaluateHistoricalBarTechnical } from './taEngine.ts';
import { getUserCustomStrategy, saveBacktestResult } from './store.ts';

function getContractUnitSize(symbol: string, category: string): number {
  const s = symbol.toUpperCase();
  if (category === 'FOREX') return 100_000; // 1 standard FX lot = 100,000 units
  if (s === 'XAUUSD') return 100; // 1 standard Gold lot = 100 oz
  if (s === 'XAGUSD') return 5_000; // 1 standard Silver lot = 5,000 oz
  if (category === 'INDEX') return 1;
  return 1; // Crypto 1 coin unit
}

function getQuoteToUsdRate(symbol: string, category: string, refPrice: number): number {
  const s = symbol.toUpperCase();
  if (category !== 'FOREX' || s.endsWith('USD')) return 1;
  if (s.startsWith('USD') && refPrice > 0) return 1 / refPrice;
  const quoteCcy = s.slice(3, 6);
  // Reference G10 USD conversion factors when cross rate alone is supplied
  if (quoteCcy === 'JPY') return 1 / 150;
  if (quoteCcy === 'CHF') return 1 / 0.88;
  if (quoteCcy === 'CAD') return 1 / 1.38;
  if (quoteCcy === 'GBP') return 1.27;
  if (quoteCcy === 'AUD') return 0.65;
  if (quoteCcy === 'NZD') return 0.60;
  return 1;
}

function getPriceCostOffset(
  category: string,
  refPrice: number,
  pipSize: number,
  pipsOrBps: number
): number {
  if (!Number.isFinite(pipsOrBps) || pipsOrBps <= 0) return 0;
  if (category === 'CRYPTO') {
    return refPrice * (pipsOrBps / 10_000);
  }
  return pipsOrBps * pipSize;
}

function calculateTradeCommission(
  category: string,
  unitsOrLots: number,
  entryPrice: number,
  exitPrice: number,
  commissionPerLotOrPct: number
): number {
  if (!Number.isFinite(commissionPerLotOrPct) || commissionPerLotOrPct <= 0) return 0;
  if (category === 'CRYPTO') {
    // commissionPerLotOrPct is % per side (e.g. 0.05%)
    const notionalEntry = unitsOrLots * entryPrice;
    const notionalExit = unitsOrLots * exitPrice;
    return (notionalEntry + notionalExit) * (commissionPerLotOrPct / 100);
  }
  // Forex / Gold: USD per standard lot round-trip
  return unitsOrLots * commissionPerLotOrPct;
}

function buildEmptyMetrics(initialCapital: number, barsEvaluated = 0): BacktestMetrics {
  return {
    totalTrades: 0,
    winningTrades: 0,
    losingTrades: 0,
    breakevenTrades: 0,
    winRatePct: 0,
    netPnlUsd: 0,
    netReturnPct: 0,
    grossProfitUsd: 0,
    grossLossUsd: 0,
    profitFactor: null,
    maxDrawdownUsd: 0,
    maxDrawdownPct: 0,
    avgRiskReward: 0,
    expectancyUsd: 0,
    finalBalanceUsd: Number(initialCapital.toFixed(2)),
    barsEvaluated,
  };
}

export async function runBacktestSimulation(rawConfig: BacktestConfig): Promise<BacktestResult> {
  const symbol = rawConfig.symbol.toUpperCase();
  const inst = INSTRUMENTS.find((i) => i.symbol === symbol);
  if (!inst) {
    throw new Error(`Unsupported symbol "${symbol}" for backtesting.`);
  }

  const tf: Timeframe = rawConfig.timeframe || '1H';
  const initialCapital = Math.max(100, Math.min(100_000_000, Number(rawConfig.initialCapital) || 10_000));
  const riskPct = Math.max(0.1, Math.min(10, Number(rawConfig.riskPerTradePct) || 1));
  const spreadPipsOrBps = Math.max(0, Number(rawConfig.spreadPipsOrBps) || 0);
  const commissionPerLotOrPct = Math.max(0, Number(rawConfig.commissionPerLotOrPct) || 0);
  const slippagePipsOrBps = Math.max(0, Number(rawConfig.slippagePipsOrBps) || 0);
  const partialTpEnabled = rawConfig.partialTpEnabled !== false;
  const moveSlToBeOnTp1 = rawConfig.moveSlToBeOnTp1 !== false;

  const customStrategy =
    rawConfig.strategyId === 'CUSTOM_USER_STRATEGY' ? getUserCustomStrategy() : null;
  const strategyLabel =
    rawConfig.strategyId === 'CUSTOM_USER_STRATEGY'
      ? customStrategy
        ? `Custom Strategy: ${customStrategy.name}`
        : 'Custom Strategy (Not configured — fell back to AH AI Institutional)'
      : 'AH AI Institutional Multi-Strategy';

  const config: BacktestConfig = {
    ...rawConfig,
    symbol,
    timeframe: tf,
    initialCapital,
    riskPerTradePct: riskPct,
    spreadPipsOrBps,
    commissionPerLotOrPct,
    slippagePipsOrBps,
    partialTpEnabled,
    moveSlToBeOnTp1,
  };

  const warmupBars = 220;
  const startMs = Date.parse(`${rawConfig.startDate}T00:00:00Z`);
  const endMs = Date.parse(`${rawConfig.endDate}T23:59:59Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    throw new Error('Invalid historical start/end date range.');
  }
  const startSec = Math.floor(startMs / 1000);
  const endSec = Math.floor(endMs / 1000);

  const hist = await getHistoricalCandlesRange(
    symbol,
    tf,
    rawConfig.startDate,
    rawConfig.endDate,
    warmupBars
  );

  // Also fetch 4H & 1D historical HTF candles covering the range for causal MTF bias
  const [htf4hHist, htf1dHist] = await Promise.all([
    tf === '4H' || tf === '1D'
      ? Promise.resolve(null)
      : getHistoricalCandlesRange(symbol, '4H', rawConfig.startDate, rawConfig.endDate, 100).catch(() => null),
    tf === '1D'
      ? Promise.resolve(null)
      : getHistoricalCandlesRange(symbol, '1D', rawConfig.startDate, rawConfig.endDate, 100).catch(() => null),
  ]);

  const inRangeBars = hist.candles.filter((c) => c.time >= startSec && c.time <= endSec);
  if (hist.candles.length < 45 || inRangeBars.length < 5) {
    const emptyRes: BacktestResult = {
      id: crypto.randomUUID(),
      simulated: true,
      createdAt: new Date().toISOString(),
      config,
      dataSource: hist.source,
      requestedStartIso: new Date(startMs).toISOString(),
      requestedEndIso: new Date(endMs).toISOString(),
      actualCoverageStartIso: hist.actualCoverageStartIso,
      actualCoverageEndIso: hist.actualCoverageEndIso,
      coverageLimited: true,
      dataUnavailable: true,
      coverageMessage:
        hist.coverageMessage ||
        `Historical OHLCV data is unavailable for ${symbol} (${tf}) over ${rawConfig.startDate} to ${rawConfig.endDate}. No simulated trades were fabricated.`,
      metrics: buildEmptyMetrics(initialCapital, inRangeBars.length),
      equityCurve: [],
      trades: [],
      strategyLabel,
    };
    saveBacktestResult(emptyRes);
    return emptyRes;
  }

  const allCandles = hist.candles;
  const htf4hCandles = htf4hHist?.candles || [];
  const htf1dCandles = htf1dHist?.candles || [];
  let htf4hPtr = 0;
  let htf1dPtr = 0;

  // Locate first bar in the requested date range, ensuring at least 40 prior warmup bars
  let firstEvalIdx = allCandles.findIndex((c) => c.time >= startSec);
  if (firstEvalIdx < 40) firstEvalIdx = Math.min(allCandles.length - 2, 40);

  const decimals = inst.decimals;
  const pipSize = inst.pipSize;
  const unitSize = getContractUnitSize(symbol, inst.category);

  let balance = initialCapital;
  let peakEquity = initialCapital;
  let maxDrawdownUsd = 0;
  let maxDrawdownPct = 0;
  let cooldownUntilIdx = -1;

  interface ActiveSimPosition {
    tradeNumber: number;
    direction: 'LONG' | 'SHORT';
    entryTime: number;
    entryPrice: number;
    initialStopLoss: number;
    effectiveStopLoss: number;
    tp1: number;
    tp2: number;
    tp3: number;
    initialSize: number;
    remainingFrac: number;
    riskAmountUsd: number;
    slippageCostUsd: number;
    realizedGrossPnlUsd: number;
    tp1Hit: boolean;
    tp2Hit: boolean;
    tp3Hit: boolean;
    entryReason: string;
    confidenceScore: number;
    methodology: string;
  }

  let openPos: ActiveSimPosition | null = null;
  const trades: BacktestTrade[] = [];
  const equityCurve: BacktestEquityPoint[] = [
    {
      time: allCandles[firstEvalIdx].time,
      timeIso: new Date(allCandles[firstEvalIdx].time * 1000).toISOString(),
      equity: Number(balance.toFixed(2)),
      drawdownPct: 0,
    },
  ];

  const closeSimTrade = (pos: ActiveSimPosition, finalExitPrice: number, exitTime: number, exitReason: string) => {
    const remUnits = pos.initialSize * pos.remainingFrac;
    const qToUsd = getQuoteToUsdRate(symbol, inst.category, finalExitPrice);
    const finalGross =
      (pos.direction === 'LONG'
        ? (finalExitPrice - pos.entryPrice) * remUnits * unitSize
        : (pos.entryPrice - finalExitPrice) * remUnits * unitSize) * qToUsd;
    const totalGross = pos.realizedGrossPnlUsd + finalGross;
    const commissionUsd = calculateTradeCommission(
      inst.category,
      pos.initialSize,
      pos.entryPrice,
      finalExitPrice,
      commissionPerLotOrPct
    );
    const netPnlUsd = totalGross - commissionUsd;
    balance += netPnlUsd;
    if (balance > peakEquity) peakEquity = balance;
    const ddUsd = Math.max(0, peakEquity - balance);
    const ddPct = peakEquity > 0 ? (ddUsd / peakEquity) * 100 : 0;
    if (ddUsd > maxDrawdownUsd) maxDrawdownUsd = ddUsd;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    const rMultiple = pos.riskAmountUsd > 0 ? Number((netPnlUsd / pos.riskAmountUsd).toFixed(2)) : 0;
    const outcome: BacktestTrade['outcome'] =
      netPnlUsd > pos.riskAmountUsd * 0.05 ? 'WIN' : netPnlUsd < -pos.riskAmountUsd * 0.05 ? 'LOSS' : 'BREAKEVEN';

    const sizeLabel =
      inst.category === 'CRYPTO'
        ? `${pos.initialSize.toFixed(4)} ${symbol.replace(/USD.*$/, '')}`
        : `${pos.initialSize.toFixed(2)} lots`;

    trades.push({
      id: crypto.randomUUID(),
      tradeNumber: pos.tradeNumber,
      symbol,
      direction: pos.direction,
      timeframe: tf,
      entryTime: pos.entryTime,
      entryTimeIso: new Date(pos.entryTime * 1000).toISOString(),
      exitTime,
      exitTimeIso: new Date(exitTime * 1000).toISOString(),
      entryPrice: Number(pos.entryPrice.toFixed(decimals)),
      stopLoss: Number(pos.initialStopLoss.toFixed(decimals)),
      tp1: Number(pos.tp1.toFixed(decimals)),
      tp2: Number(pos.tp2.toFixed(decimals)),
      tp3: Number(pos.tp3.toFixed(decimals)),
      exitPrice: Number(finalExitPrice.toFixed(decimals)),
      positionSizeLabel: sizeLabel,
      unitsOrLots: Number(pos.initialSize.toFixed(4)),
      riskAmountUsd: Number(pos.riskAmountUsd.toFixed(2)),
      commissionUsd: Number(commissionUsd.toFixed(2)),
      slippageCostUsd: Number(pos.slippageCostUsd.toFixed(2)),
      grossPnlUsd: Number(totalGross.toFixed(2)),
      netPnlUsd: Number(netPnlUsd.toFixed(2)),
      rMultiple,
      balanceAfterUsd: Number(balance.toFixed(2)),
      outcome,
      tp1Hit: pos.tp1Hit,
      tp2Hit: pos.tp2Hit,
      tp3Hit: pos.tp3Hit,
      exitReason,
      entryReason: pos.entryReason,
      confidenceScore: pos.confidenceScore,
      methodology: pos.methodology,
    });
  };

  let tradeSeq = 0;
  let barsEvaluated = 0;
  const maxIdx = allCandles.length - 1;
  const equitySampleStep = Math.max(1, Math.floor((maxIdx - firstEvalIdx) / 140));

  for (let i = firstEvalIdx; i < maxIdx; i++) {
    const bar = allCandles[i];
    if (bar.time > endSec) break;
    barsEvaluated++;

    // Advance causal HTF pointers strictly to bars whose close time <= current bar close time
    const curCloseSec = getCandleCloseTimestampSec(tf, bar.time);
    while (htf4hPtr < htf4hCandles.length && getCandleCloseTimestampSec('4H', htf4hCandles[htf4hPtr].time) <= curCloseSec) {
      htf4hPtr++;
    }
    while (htf1dPtr < htf1dCandles.length && getCandleCloseTimestampSec('1D', htf1dCandles[htf1dPtr].time) <= curCloseSec) {
      htf1dPtr++;
    }

    // 1. Manage open position against current candle OHLC (conservative tie-breaking: SL evaluated before TP on ambiguous inside-bar hits)
    if (openPos) {
      const slipOffset = getPriceCostOffset(inst.category, bar.close, pipSize, slippagePipsOrBps);
      const halfSpread = getPriceCostOffset(inst.category, bar.close, pipSize, spreadPipsOrBps) * 0.5;
      let closedThisBar = false;

      if (openPos.direction === 'LONG') {
        const hitSl = bar.low <= openPos.effectiveStopLoss;
        const hitTp1 = !openPos.tp1Hit && bar.high >= openPos.tp1;
        const hitTp2 = !openPos.tp2Hit && bar.high >= openPos.tp2;
        const hitTp3 = bar.high >= openPos.tp3;

        if (hitSl) {
          const fillPx = Math.min(bar.open, openPos.effectiveStopLoss) - slipOffset * 0.5;
          const exitReason =
            openPos.tp2Hit
              ? 'Trailing Stop Hit at TP1 after TP2'
              : openPos.tp1Hit
              ? 'Break-Even SL Hit after TP1'
              : 'Stop Loss Hit';
          closeSimTrade(openPos, fillPx, bar.time, exitReason);
          openPos = null;
          cooldownUntilIdx = i + 2;
          closedThisBar = true;
        } else if (hitTp3) {
          if (partialTpEnabled) {
            if (!openPos.tp1Hit) {
              const q1 = getQuoteToUsdRate(symbol, inst.category, openPos.tp1);
              openPos.realizedGrossPnlUsd += (openPos.tp1 - openPos.entryPrice) * (openPos.initialSize * 0.4) * unitSize * q1;
              openPos.remainingFrac -= 0.4;
              openPos.tp1Hit = true;
            }
            if (!openPos.tp2Hit) {
              const q2 = getQuoteToUsdRate(symbol, inst.category, openPos.tp2);
              openPos.realizedGrossPnlUsd += (openPos.tp2 - openPos.entryPrice) * (openPos.initialSize * 0.35) * unitSize * q2;
              openPos.remainingFrac -= 0.35;
              openPos.tp2Hit = true;
            }
          }
          openPos.tp3Hit = true;
          closeSimTrade(openPos, openPos.tp3, bar.time, 'TP3 Final Target Reached');
          openPos = null;
          cooldownUntilIdx = i + 2;
          closedThisBar = true;
        } else {
          if (hitTp1) {
            openPos.tp1Hit = true;
            if (partialTpEnabled && openPos.remainingFrac > 0.4) {
              const frac = 0.4;
              const q1 = getQuoteToUsdRate(symbol, inst.category, openPos.tp1);
              openPos.realizedGrossPnlUsd += (openPos.tp1 - openPos.entryPrice) * (openPos.initialSize * frac) * unitSize * q1;
              openPos.remainingFrac -= frac;
            }
            if (moveSlToBeOnTp1) {
              openPos.effectiveStopLoss = Math.max(openPos.effectiveStopLoss, openPos.entryPrice);
            }
          }
          if (hitTp2 && openPos) {
            openPos.tp2Hit = true;
            if (partialTpEnabled && openPos.remainingFrac > 0.35) {
              const frac = 0.35;
              const q2 = getQuoteToUsdRate(symbol, inst.category, openPos.tp2);
              openPos.realizedGrossPnlUsd += (openPos.tp2 - openPos.entryPrice) * (openPos.initialSize * frac) * unitSize * q2;
              openPos.remainingFrac -= frac;
              openPos.effectiveStopLoss = Math.max(openPos.effectiveStopLoss, openPos.tp1);
            } else if (!partialTpEnabled) {
              closeSimTrade(openPos, openPos.tp2, bar.time, 'TP2 Full Target Reached');
              openPos = null;
              cooldownUntilIdx = i + 2;
              closedThisBar = true;
            }
          }
        }
      } else {
        // SHORT exits hit Ask; add spread+slippage buffer conservatively on SL check
        const effHigh = bar.high + halfSpread;
        const hitSl = effHigh >= openPos.effectiveStopLoss;
        const hitTp1 = !openPos.tp1Hit && bar.low + halfSpread <= openPos.tp1;
        const hitTp2 = !openPos.tp2Hit && bar.low + halfSpread <= openPos.tp2;
        const hitTp3 = bar.low + halfSpread <= openPos.tp3;

        if (hitSl) {
          const fillPx = Math.max(bar.open, openPos.effectiveStopLoss) + slipOffset * 0.5;
          const exitReason =
            openPos.tp2Hit
              ? 'Trailing Stop Hit at TP1 after TP2'
              : openPos.tp1Hit
              ? 'Break-Even SL Hit after TP1'
              : 'Stop Loss Hit';
          closeSimTrade(openPos, fillPx, bar.time, exitReason);
          openPos = null;
          cooldownUntilIdx = i + 2;
          closedThisBar = true;
        } else if (hitTp3) {
          if (partialTpEnabled) {
            if (!openPos.tp1Hit) {
              const q1 = getQuoteToUsdRate(symbol, inst.category, openPos.tp1);
              openPos.realizedGrossPnlUsd += (openPos.entryPrice - openPos.tp1) * (openPos.initialSize * 0.4) * unitSize * q1;
              openPos.remainingFrac -= 0.4;
              openPos.tp1Hit = true;
            }
            if (!openPos.tp2Hit) {
              const q2 = getQuoteToUsdRate(symbol, inst.category, openPos.tp2);
              openPos.realizedGrossPnlUsd += (openPos.entryPrice - openPos.tp2) * (openPos.initialSize * 0.35) * unitSize * q2;
              openPos.remainingFrac -= 0.35;
              openPos.tp2Hit = true;
            }
          }
          openPos.tp3Hit = true;
          closeSimTrade(openPos, openPos.tp3, bar.time, 'TP3 Final Target Reached');
          openPos = null;
          cooldownUntilIdx = i + 2;
          closedThisBar = true;
        } else {
          if (hitTp1) {
            openPos.tp1Hit = true;
            if (partialTpEnabled && openPos.remainingFrac > 0.4) {
              const frac = 0.4;
              const q1 = getQuoteToUsdRate(symbol, inst.category, openPos.tp1);
              openPos.realizedGrossPnlUsd += (openPos.entryPrice - openPos.tp1) * (openPos.initialSize * frac) * unitSize * q1;
              openPos.remainingFrac -= frac;
            }
            if (moveSlToBeOnTp1) {
              openPos.effectiveStopLoss = Math.min(openPos.effectiveStopLoss, openPos.entryPrice);
            }
          }
          if (hitTp2 && openPos) {
            openPos.tp2Hit = true;
            if (partialTpEnabled && openPos.remainingFrac > 0.35) {
              const frac = 0.35;
              const q2 = getQuoteToUsdRate(symbol, inst.category, openPos.tp2);
              openPos.realizedGrossPnlUsd += (openPos.entryPrice - openPos.tp2) * (openPos.initialSize * frac) * unitSize * q2;
              openPos.remainingFrac -= frac;
              openPos.effectiveStopLoss = Math.min(openPos.effectiveStopLoss, openPos.tp1);
            } else if (!partialTpEnabled) {
              closeSimTrade(openPos, openPos.tp2, bar.time, 'TP2 Full Target Reached');
              openPos = null;
              cooldownUntilIdx = i + 2;
              closedThisBar = true;
            }
          }
        }
      }

      if (closedThisBar) {
        const ddPct = peakEquity > 0 ? Math.max(0, ((peakEquity - balance) / peakEquity) * 100) : 0;
        equityCurve.push({
          time: bar.time,
          timeIso: new Date(bar.time * 1000).toISOString(),
          equity: Number(balance.toFixed(2)),
          drawdownPct: Number(ddPct.toFixed(2)),
        });
      }
    }

    // 2. If flat and cooldown elapsed, evaluate causal closed-candle TA on slice [0..i] and enter at next bar open
    if (!openPos && i >= cooldownUntilIdx && i + 1 < allCandles.length && balance > 25) {
      const nextBar = allCandles[i + 1];
      if (nextBar.time > endSec) continue;

      const evalRes = evaluateHistoricalBarTechnical({
        symbol,
        timeframe: tf,
        candlesSlice: allCandles.slice(0, i + 1),
        htf4hSlice: htf4hPtr > 0 ? htf4hCandles.slice(0, htf4hPtr) : undefined,
        htf1dSlice: htf1dPtr > 0 ? htf1dCandles.slice(0, htf1dPtr) : undefined,
        customStrategy: rawConfig.strategyId === 'CUSTOM_USER_STRATEGY' ? customStrategy : null,
      });

      if (evalRes.decision === 'LONG' || evalRes.decision === 'SHORT') {
        const halfSpread = getPriceCostOffset(inst.category, nextBar.open, pipSize, spreadPipsOrBps) * 0.5;
        const slip = getPriceCostOffset(inst.category, nextBar.open, pipSize, slippagePipsOrBps);
        const fillPrice =
          evalRes.decision === 'LONG'
            ? nextBar.open + halfSpread + slip
            : nextBar.open - halfSpread - slip;

        // Re-verify SL/TP ordering around actual next-bar open fill
        const sl = evalRes.stopLoss;
        const slDistance =
          evalRes.decision === 'LONG' ? fillPrice - sl : sl - fillPrice;

        if (slDistance > pipSize * 2) {
          const qEntry = getQuoteToUsdRate(symbol, inst.category, fillPrice);
          const riskAmountUsd = balance * (riskPct / 100);
          const rawSize = riskAmountUsd / (slDistance * unitSize * qEntry);
          const initialSize =
            inst.category === 'CRYPTO'
              ? Math.max(0.0001, rawSize)
              : Math.max(0.01, Math.round(rawSize * 100) / 100);
          const slippageCostUsd = slip * initialSize * unitSize * qEntry;

          if (Number.isFinite(initialSize) && initialSize > 0) {
            const minRR = tf === '1m' || tf === '5m' ? 1.5 : 2.0;
            const tp1 =
              evalRes.decision === 'LONG'
                ? Math.max(evalRes.tp1, fillPrice + slDistance * 1.15)
                : Math.min(evalRes.tp1, fillPrice - slDistance * 1.15);
            const tp2 =
              evalRes.decision === 'LONG'
                ? Math.max(evalRes.tp2, fillPrice + slDistance * minRR)
                : Math.min(evalRes.tp2, fillPrice - slDistance * minRR);
            const tp3 =
              evalRes.decision === 'LONG'
                ? Math.max(evalRes.tp3, fillPrice + slDistance * (minRR + 1.1))
                : Math.min(evalRes.tp3, fillPrice - slDistance * (minRR + 1.1));

            tradeSeq += 1;
            openPos = {
              tradeNumber: tradeSeq,
              direction: evalRes.decision,
              entryTime: nextBar.time,
              entryPrice: fillPrice,
              initialStopLoss: sl,
              effectiveStopLoss: sl,
              tp1,
              tp2,
              tp3,
              initialSize,
              remainingFrac: 1,
              riskAmountUsd,
              slippageCostUsd,
              realizedGrossPnlUsd: 0,
              tp1Hit: false,
              tp2Hit: false,
              tp3Hit: false,
              entryReason: evalRes.entryReason,
              confidenceScore: evalRes.confidenceScore,
              methodology: evalRes.methodology,
            };
          }
        }
      }
    }

    // Periodic equity sampling (mark-to-market unrealized PnL)
    if ((i - firstEvalIdx) % equitySampleStep === 0) {
      let markUnrealized = 0;
      if (openPos) {
        const remUnits = openPos.initialSize * openPos.remainingFrac;
        const qMark = getQuoteToUsdRate(symbol, inst.category, bar.close);
        markUnrealized =
          openPos.realizedGrossPnlUsd +
          (openPos.direction === 'LONG'
            ? (bar.close - openPos.entryPrice) * remUnits * unitSize * qMark
            : (openPos.entryPrice - bar.close) * remUnits * unitSize * qMark);
      }
      const curEq = balance + markUnrealized;
      const peakRef = Math.max(peakEquity, curEq);
      const ddPct = peakRef > 0 ? Math.max(0, ((peakRef - curEq) / peakRef) * 100) : 0;
      equityCurve.push({
        time: bar.time,
        timeIso: new Date(bar.time * 1000).toISOString(),
        equity: Number(curEq.toFixed(2)),
        drawdownPct: Number(ddPct.toFixed(2)),
      });
    }
  }

  // Close any open position at end of selected test period cleanly
  if (openPos) {
    const lastBar = allCandles.filter((c) => c.time <= endSec).pop() || allCandles[allCandles.length - 1];
    closeSimTrade(openPos, lastBar.close, lastBar.time, 'End of Backtest Period (Mark Close)');
    openPos = null;
  }

  const winningTrades = trades.filter((t) => t.outcome === 'WIN').length;
  const losingTrades = trades.filter((t) => t.outcome === 'LOSS').length;
  const breakevenTrades = trades.filter((t) => t.outcome === 'BREAKEVEN').length;
  const grossProfitUsd = trades.filter((t) => t.netPnlUsd > 0).reduce((s, t) => s + t.netPnlUsd, 0);
  const grossLossUsd = Math.abs(trades.filter((t) => t.netPnlUsd < 0).reduce((s, t) => s + t.netPnlUsd, 0));
  const netPnlUsd = balance - initialCapital;
  const avgRiskReward =
    trades.length > 0
      ? Number((trades.reduce((s, t) => s + t.rMultiple, 0) / trades.length).toFixed(2))
      : 0;

  const metrics: BacktestMetrics = {
    totalTrades: trades.length,
    winningTrades,
    losingTrades,
    breakevenTrades,
    winRatePct: trades.length > 0 ? Number(((winningTrades / trades.length) * 100).toFixed(2)) : 0,
    netPnlUsd: Number(netPnlUsd.toFixed(2)),
    netReturnPct: Number(((netPnlUsd / initialCapital) * 100).toFixed(2)),
    grossProfitUsd: Number(grossProfitUsd.toFixed(2)),
    grossLossUsd: Number(grossLossUsd.toFixed(2)),
    profitFactor: grossLossUsd > 0 ? Number((grossProfitUsd / grossLossUsd).toFixed(2)) : grossProfitUsd > 0 ? 99 : null,
    maxDrawdownUsd: Number(maxDrawdownUsd.toFixed(2)),
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    avgRiskReward,
    expectancyUsd: trades.length > 0 ? Number((netPnlUsd / trades.length).toFixed(2)) : 0,
    finalBalanceUsd: Number(balance.toFixed(2)),
    barsEvaluated,
  };

  if (equityCurve.length === 0 || equityCurve[equityCurve.length - 1].equity !== Number(balance.toFixed(2))) {
    const tailBar = allCandles.filter((c) => c.time <= endSec).pop() || allCandles[allCandles.length - 1];
    equityCurve.push({
      time: tailBar.time,
      timeIso: new Date(tailBar.time * 1000).toISOString(),
      equity: Number(balance.toFixed(2)),
      drawdownPct: Number(maxDrawdownPct.toFixed(2)),
    });
  }

  const result: BacktestResult = {
    id: crypto.randomUUID(),
    simulated: true,
    createdAt: new Date().toISOString(),
    config,
    dataSource: hist.source,
    requestedStartIso: new Date(startMs).toISOString(),
    requestedEndIso: new Date(endMs).toISOString(),
    actualCoverageStartIso: hist.actualCoverageStartIso,
    actualCoverageEndIso: hist.actualCoverageEndIso,
    coverageLimited: hist.coverageLimited,
    coverageMessage: hist.coverageMessage,
    dataUnavailable: false,
    metrics,
    equityCurve,
    trades: [...trades].reverse(),
    strategyLabel,
  };

  saveBacktestResult(result);
  return result;
}
