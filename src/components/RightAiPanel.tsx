import React from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, ChevronUp, Lock, RefreshCw, ShieldAlert, Sparkles } from 'lucide-react';
import type { TechnicalSnapshot, Timeframe, TradeSignal, UserCustomStrategy } from '../types/trading';
import MarketDataConfluenceCard from './MarketDataConfluenceCard';

interface RightAiPanelProps {
  symbol: string;
  timeframe: Timeframe;
  technical: TechnicalSnapshot | null;
  activeSignal: TradeSignal | null;
  aiRunning: boolean;
  open: boolean;
  customStrategy?: UserCustomStrategy | null;
  onToggleOpen: () => void;
  onRunAiAnalysis: () => Promise<unknown>;
  onRefreshSnapshot: () => void;
}

export default function RightAiPanel({
  symbol,
  timeframe,
  technical,
  activeSignal,
  aiRunning,
  open,
  customStrategy,
  onToggleOpen,
  onRunAiAnalysis,
  onRefreshSnapshot,
}: RightAiPanelProps) {
  const snap = technical && technical.symbol === symbol ? technical : null;
  const sig = activeSignal && activeSignal.symbol === symbol ? activeSignal : null;
  const cc = snap?.closedCandleConfirmation;
  const conf = snap?.confluence;
  const meth = snap?.methodologies;
  const confidence = sig?.confidenceScore ?? conf?.confidenceScore ?? snap?.structure.confidenceScore ?? 0;

  const isLockedActive = Boolean(
    sig && ['ACTIVE', 'TP1_HIT', 'TP2_HIT'].includes(sig.status) && sig.direction !== 'NO_TRADE'
  );
  const isSlHit = sig?.status === 'SL_HIT';

  const confirmText =
    sig?.confirmationStatus ||
    (cc?.isClosedConfirmed
      ? cc.confirmationDirection === 'BULLISH'
        ? 'CONFIRMED BUY'
        : cc.confirmationDirection === 'BEARISH'
        ? 'CONFIRMED SELL'
        : 'WAITING FOR CANDLE CLOSE'
      : 'WAITING FOR CANDLE CLOSE');

  const actionTag =
    sig?.direction === 'NO_TRADE'
      ? 'NO TRADE'
      : sig?.direction === 'LONG' || confirmText === 'CONFIRMED BUY'
      ? 'BUY'
      : sig?.direction === 'SHORT' || confirmText === 'CONFIRMED SELL'
      ? 'SELL'
      : conf?.decision || 'WAIT';

  const actionClass =
    actionTag === 'BUY'
      ? 'bg-[#00D68F]/15 border-[#00D68F]/50 text-[#00D68F]'
      : actionTag === 'SELL'
      ? 'bg-[#FF4D5A]/15 border-[#FF4D5A]/50 text-[#FF4D5A]'
      : 'bg-[#D4AF37]/15 border-[#D4AF37]/50 text-[#F5D76E]';

  if (!open) {
    return (
      <>
        {/* Desktop Vertical Collapsed Rail */}
        <button
          type="button"
          onClick={onToggleOpen}
          title="Expand AI Trading Panel"
          className="hidden xl:flex w-8 shrink-0 bg-[#0D0D0D] border-l border-[#302719] flex-col items-center py-3 gap-3 text-[#A6A6A6] hover:text-[#F5D76E] cursor-pointer"
        >
          <Sparkles className="w-4 h-4 text-[#D4AF37]" />
          <span
            className="text-[10px] font-mono tracking-widest uppercase"
            style={{ writingMode: 'vertical-rl' }}
          >
            AI PANEL
          </span>
        </button>

        {/* Mobile / Tablet Compact Collapsed Bar */}
        <div className="flex xl:hidden items-center justify-between gap-2 px-3 py-1.5 bg-[#0D0D0D] border-t border-[#302719] shrink-0">
          <button
            type="button"
            onClick={onToggleOpen}
            className="flex items-center gap-2 min-w-0 cursor-pointer text-left"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
            <span className="font-display text-xs font-semibold text-[#F5D76E] whitespace-nowrap">
              AI Panel
            </span>
            <span className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold ${actionClass}`}>
              {actionTag}
            </span>
            <span className="font-mono text-[11px] text-[#A6A6A6] tabular-nums truncate">
              {confidence}% · {symbol}
            </span>
          </button>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void onRunAiAnalysis()}
              disabled={aiRunning}
              className="h-7 px-2.5 rounded bg-[#D4AF37] hover:bg-[#F5D76E] disabled:opacity-50 text-[#050505] text-[11px] font-semibold cursor-pointer whitespace-nowrap"
            >
              {aiRunning ? 'Scanning...' : 'Scan'}
            </button>
            <button
              type="button"
              onClick={onToggleOpen}
              className="h-7 px-2 rounded border border-[#302719] bg-[#111111] text-[#A6A6A6] hover:text-[#F5D76E] inline-flex items-center gap-1 text-[11px] font-mono cursor-pointer"
            >
              <span>Open</span>
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </>
    );
  }

  const selectedMethodology = sig?.selectedMethodology || conf?.selectedMethodology;
  const conflicts: string[] = sig?.conflictingFactors?.length
    ? sig.conflictingFactors
    : conf?.conflictingFactors || [];
  const detectedPatterns = snap?.structure.detectedPatterns?.length
    ? snap.structure.detectedPatterns
    : sig?.detectedPatterns || [];

  return (
    <aside className="w-full xl:w-80 shrink-0 bg-[#0D0D0D] border-t xl:border-t-0 xl:border-l border-[#302719] flex flex-col max-h-[420px] xl:max-h-none overflow-hidden">
      {/* Header */}
      <div className="h-10 px-3 border-b border-[#302719] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <Sparkles className="w-3.5 h-3.5 text-[#D4AF37]" />
          <span className="font-display text-xs font-semibold text-[#F5D76E]">
            AH AI Analysis
          </span>
          <span className="font-mono text-[10px] text-[#A6A6A6]">
            {symbol} · {timeframe}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onRefreshSnapshot}
            title="Refresh technical structure"
            className="w-6 h-6 rounded hover:bg-[#1A1710] text-[#A6A6A6] hover:text-[#F5D76E] flex items-center justify-center cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onToggleOpen}
            title="Collapse AI Panel"
            className="flex w-6 h-6 rounded hover:bg-[#1A1710] text-[#A6A6A6] hover:text-[#F5D76E] items-center justify-center cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5 hidden xl:block" />
            <ChevronDown className="w-3.5 h-3.5 xl:hidden" />
          </button>
        </div>
      </div>

      {/* Action Bar */}
      <div className="p-3 border-b border-[#302719] space-y-2.5 shrink-0 bg-[#050505]/80">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] font-mono text-[#A6A6A6] flex items-center gap-1.5">
              <span>CONFLUENCE DECISION</span>
              {conf?.setupQualityRank && (
                <span className="px-1 py-0.2 rounded bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#F5D76E] font-bold">
                  {conf.setupQualityRank}
                </span>
              )}
              {isLockedActive && (
                <span
                  title="Active setup is locked until invalidated or closed"
                  className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-[#1A1710] border border-[#D4AF37]/50 text-[#F5D76E]"
                >
                  <Lock className="w-2.5 h-2.5" /> LOCKED
                </span>
              )}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5">
              <span className={`px-2 py-0.5 rounded border text-xs font-mono font-bold ${actionClass}`}>
                {actionTag}
              </span>
              <span className="text-[11px] font-mono text-[#F5F5F5] truncate">
                {confirmText === 'WAITING FOR CANDLE CLOSE' && sig && (sig.direction === 'LONG' || sig.direction === 'SHORT')
                  ? `CLOSE ${sig.direction === 'LONG' ? '≥' : '≤'} ${sig.entry} → ${sig.direction}`
                  : confirmText}
              </span>
            </div>
          </div>
          <div className="text-right font-mono shrink-0">
            <div className="text-[10px] text-[#A6A6A6]">CONFIDENCE</div>
            <div className="text-sm font-bold text-[#F5D76E] tabular-nums">{confidence}%</div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            void onRunAiAnalysis();
          }}
          disabled={aiRunning}
          className={`w-full h-8 rounded disabled:opacity-50 text-[#050505] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
            customStrategy?.appliedToChart
              ? 'bg-[#00D68F] hover:bg-[#00F0A0]'
              : 'bg-[#D4AF37] hover:bg-[#F5D76E]'
          }`}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${aiRunning ? 'animate-spin' : ''}`} />
          <span>
            {aiRunning
              ? 'Analyzing Closed Candles...'
              : customStrategy?.appliedToChart
              ? `Run AI (${customStrategy.name})`
              : 'Run AI Institutional Scan'}
          </span>
        </button>

        {customStrategy?.appliedToChart && (
          <div className="rounded border border-[#00D68F]/40 bg-[#0B1C16] px-2.5 py-1.5 text-[10px] font-mono text-[#00D68F]">
            <div className="font-semibold">CUSTOM STRATEGY ACTIVE: {customStrategy.name}</div>
            <div className="text-[#A6A6A6] truncate mt-0.5">{customStrategy.rules}</div>
          </div>
        )}
      </div>

      {/* Scrollable Structure & Setup Breakdown */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
        {/* Honest SL Hit Notification */}
        {isSlHit && (
          <div className="rounded border border-[#FF4D5A]/60 bg-[#FF4D5A]/10 p-2.5 space-y-1">
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold text-[#FF4D5A]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>STOP LOSS HIT — SETUP CLOSED</span>
            </div>
            <p className="text-[11px] text-[#F5F5F5] leading-snug">
              {sig?.slApologyMessage ||
                "AH AI Trading Assistant — STOP LOSS HIT: I'm sorry. Our trade setup has reached its Stop Loss. The trade is closed, and the loss has been recorded in your trading history. We will reassess the market before suggesting another setup."}
            </p>
          </div>
        )}

        {/* Prior Setup & Invalidation Audit Notice */}
        {(sig?.previousSignalAnalysis || sig?.invalidationReasonSummary) && (
          <div className="rounded border border-[#D4AF37]/40 bg-[#1A1710] p-2.5 space-y-1">
            <div className="text-[10px] font-mono font-semibold text-[#F5D76E]">
              PREVIOUS SETUP TRANSITION
            </div>
            {sig.previousSignalAnalysis && (
              <p className="text-[11px] text-[#F5F5F5] leading-snug">
                Prior: {sig.previousSignalAnalysis}
              </p>
            )}
            {sig.invalidationReasonSummary && (
              <p className="text-[10px] text-[#A6A6A6] leading-snug">
                Reason: {sig.invalidationReasonSummary}
              </p>
            )}
          </div>
        )}

        {/* NO_TRADE Notice */}
        {sig && sig.direction === 'NO_TRADE' && (
          <div className="rounded border border-[#302719] bg-[#111111] p-2.5 space-y-1.5">
            <div className="flex items-center justify-between font-mono text-[11px]">
              <span className="font-semibold text-[#F5D76E]">{sig.tradeCode} · NO TRADE</span>
              <span className="text-[#A6A6A6]">HOLDING CASH</span>
            </div>
            <p className="text-[11px] text-[#F5F5F5] leading-snug">
              {sig.reasonForEntry || 'No confirmed closed-candle institutional setup detected. Waiting for clarity.'}
            </p>
          </div>
        )}

        {/* Trade Levels (Entry, SL, TP1-3, R:R) */}
        {sig && sig.direction !== 'NO_TRADE' && (
          <div className="rounded border border-[#D4AF37]/40 bg-[#111111] p-2.5 space-y-2">
            <div className="flex items-center justify-between font-mono text-[11px]">
              <span className="font-semibold text-[#F5D76E]">
                {sig.tradeCode} · {sig.status}
              </span>
              <span className="text-[#F5F5F5] font-semibold">R:R 1:{sig.riskReward}</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
              <div className="bg-[#050505] px-2 py-1 rounded border border-[#302719]">
                <div className="text-[10px] text-[#A6A6A6]">Entry (Gold)</div>
                <div className="text-[#F5D76E] font-semibold tabular-nums">{sig.entry}</div>
              </div>
              <div className="bg-[#050505] px-2 py-1 rounded border border-[#302719]">
                <div className="text-[10px] text-[#A6A6A6]">
                  Valid SL {sig.slDistanceText ? `(${sig.slDistanceText})` : ''}
                </div>
                <div className="text-[#FF4D5A] font-semibold tabular-nums">
                  {sig.management?.effectiveStopLoss ?? sig.stopLoss}
                </div>
              </div>
              <div className="bg-[#050505] px-2 py-1 rounded border border-[#302719]">
                <div className="text-[10px] text-[#A6A6A6]">TP1 (40%)</div>
                <div className="text-[#00D68F] font-semibold tabular-nums">{sig.tp1}</div>
              </div>
              <div className="bg-[#050505] px-2 py-1 rounded border border-[#302719]">
                <div className="text-[10px] text-[#A6A6A6]">TP2 (35%)</div>
                <div className="text-[#00D68F] font-semibold tabular-nums">{sig.tp2}</div>
              </div>
            </div>
            <div className="bg-[#050505] px-2 py-1 rounded border border-[#302719] font-mono text-[11px] flex items-center justify-between">
              <span className="text-[10px] text-[#A6A6A6]">TP3 (25% Final)</span>
              <span className="text-[#00D68F] font-semibold tabular-nums">{sig.tp3}</span>
            </div>
            {sig.reasonForEntry && (
              <p className="text-[11px] text-[#F5F5F5] leading-snug">{sig.reasonForEntry}</p>
            )}
            {sig.reasonForStopLoss && (
              <p className="text-[10px] text-[#A6A6A6] leading-snug">SL Logic: {sig.reasonForStopLoss}</p>
            )}
            {sig.invalidationCondition && (
              <p className="text-[10px] text-[#D4AF37] leading-snug">Invalidation: {sig.invalidationCondition}</p>
            )}
          </div>
        )}

        {/* Confluence Score & Methodology Matrix */}
        {conf && (
          <div className="rounded border border-[#302719] bg-[#111111] p-2.5 space-y-2">
            <div className="flex items-center justify-between text-[10px] font-mono text-[#A6A6A6]">
              <span>CONFLUENCE ENGINE</span>
              <span className="text-[#F5D76E]">{snap?.mtfAlignment.tf1h.split(' ')[0] || timeframe}</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
              <div className="bg-[#050505] px-2 py-1 rounded border border-[#302719] flex justify-between">
                <span className="text-[#00D68F]">Bull</span>
                <span className="text-[#F5F5F5] font-semibold">{conf.bullishScore}</span>
              </div>
              <div className="bg-[#050505] px-2 py-1 rounded border border-[#302719] flex justify-between">
                <span className="text-[#FF4D5A]">Bear</span>
                <span className="text-[#F5F5F5] font-semibold">{conf.bearishScore}</span>
              </div>
            </div>
            {selectedMethodology && (
              <div className="text-[11px] text-[#F5F5F5]">
                <span className="text-[#F5D76E] font-mono text-[10px]">MODEL: </span>
                {selectedMethodology}
              </div>
            )}
            {conflicts.length > 0 && (
              <div className="text-[10px] text-[#D4AF37] border-t border-[#302719] pt-1.5 space-y-0.5">
                <div className="font-mono">CONFLICTS DETECTED:</div>
                {conflicts.slice(0, 2).map((c: string, idx: number) => (
                  <div key={idx} className="text-[#A6A6A6]">• {c}</div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* AI Bias & Market Structure */}
        {snap ? (
          <>
            {snap.providerDiagnostics && (
              <div className="rounded border border-[#302719] bg-[#0B0B0B] px-2.5 py-2 space-y-1 text-[10px] font-mono">
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={
                      snap.providerDiagnostics.feedMessage === 'Market Feed Connected'
                        ? 'text-[#00D68F] font-semibold'
                        : 'text-[#D4AF37] font-semibold'
                    }
                  >
                    {snap.providerDiagnostics.feedMessage}
                  </span>
                  <span className="text-[#A6A6A6]">
                    {snap.providerDiagnostics.analysisEngine === 'INSTITUTIONAL_FALLBACK'
                      ? 'TA ENGINE'
                      : 'AI + TA'}
                  </span>
                </div>
                <div className="text-[#A6A6A6] truncate">
                  Connected: {snap.providerDiagnostics.connectedSources.join(', ')}
                </div>
                {snap.providerDiagnostics.failedSources.length > 0 && (
                  <div className="text-[#D4AF37] truncate">
                    Unavailable: {snap.providerDiagnostics.failedSources.join('; ')}
                  </div>
                )}
              </div>
            )}

            <MarketDataConfluenceCard
              marketIntelligence={snap.marketIntelligence}
              symbol={symbol}
              timeframe={timeframe}
              compact
            />

            {snap.sentimentAnalysis && (
              <div className="rounded border border-[#302719] bg-[#111111] p-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="text-[#A6A6A6]">SENTIMENT ENGINE</span>
                  <span
                    className={
                      snap.sentimentAnalysis.bias === 'BULLISH'
                        ? 'text-[#00D68F] font-bold'
                        : snap.sentimentAnalysis.bias === 'BEARISH'
                        ? 'text-[#FF4D5A] font-bold'
                        : 'text-[#F5D76E] font-bold'
                    }
                  >
                    {snap.sentimentAnalysis.available
                      ? `${snap.sentimentAnalysis.score}/100 · ${snap.sentimentAnalysis.bias}`
                      : 'UNAVAILABLE'}
                  </span>
                </div>
                <div className="text-[11px] text-[#F5F5F5] leading-snug">
                  {snap.sentimentAnalysis.moodLabel}
                  {snap.sentimentAnalysis.available && (
                    <span className="text-[#A6A6A6]"> · {snap.sentimentAnalysis.dataCoverageLabel}</span>
                  )}
                </div>
                {snap.sentimentAnalysis.contradictsTechnical && (
                  <div className="rounded border border-[#D4AF37]/45 bg-[#1A1710] px-2 py-1 text-[10px] font-mono text-[#F5D76E]">
                    CONFLICTS WITH TECHNICAL BIAS
                  </div>
                )}
                {snap.sentimentAnalysis.supportingReasons[0] && (
                  <div className="text-[10px] text-[#A6A6A6] leading-snug">
                    • {snap.sentimentAnalysis.supportingReasons[0]}
                  </div>
                )}
              </div>
            )}

            <div className="rounded border border-[#302719] bg-[#111111] p-2.5 space-y-1.5">
              <div className="text-[10px] font-mono text-[#A6A6A6]">MARKET BIAS &amp; STRUCTURE</div>
              <div className="flex items-center justify-between font-mono text-[11px]">
                <span
                  className={
                    snap.structure.trend === 'BULLISH'
                      ? 'text-[#00D68F] font-bold'
                      : snap.structure.trend === 'BEARISH'
                      ? 'text-[#FF4D5A] font-bold'
                      : 'text-[#D4AF37] font-bold'
                  }
                >
                  {snap.structure.trend}
                </span>
                <span className="text-[#A6A6A6]">
                  {snap.structure.dealingRange?.zone || 'RANGE'}
                </span>
              </div>
              {snap.structure.aiBias && (
                <div className="text-[11px] text-[#F5F5F5]">{snap.structure.aiBias}</div>
              )}
              <div className="text-[11px] text-[#A6A6A6] space-y-0.5 pt-1 border-t border-[#302719]">
                <div>
                  <span className="text-[#F5F5F5]">BOS:</span> {snap.structure.bos}
                </div>
                <div>
                  <span className="text-[#F5F5F5]">CHoCH:</span> {snap.structure.choch}
                </div>
                {snap.structure.breakoutLevel !== null && snap.structure.breakoutLevel !== undefined && (
                  <div>
                    <span className="text-[#00D68F]">Breakout:</span> {snap.structure.breakoutLevel}
                  </div>
                )}
                {snap.structure.retestLevel !== null && snap.structure.retestLevel !== undefined && (
                  <div>
                    <span className="text-[#F5D76E]">Retest:</span> {snap.structure.retestLevel}
                  </div>
                )}
              </div>
            </div>

            {/* Candle Closing Confirmation */}
            {cc && (
              <div className="rounded border border-[#302719] bg-[#111111] p-2.5 space-y-1">
                <div className="flex items-center justify-between text-[10px] font-mono text-[#A6A6A6]">
                  <span>CANDLE CONFIRMATION</span>
                  <span className={cc.isClosedConfirmed ? 'text-[#00D68F]' : 'text-[#D4AF37]'}>
                    {cc.isClosedConfirmed ? 'CLOSED OK' : 'PENDING'}
                  </span>
                </div>
                <div className="text-[11px] text-[#F5F5F5] font-medium">{cc.confirmationType}</div>
                <div className="text-[10px] font-mono text-[#A6A6A6] space-y-0.5">
                  <div>Close: {cc.candleClosingPrice} @ {cc.entryCandleTimePKT}</div>
                  <div>
                    Tight SL ({cc.precisionTimeframe}): Buy {cc.suggestedBuySL} / Sell {cc.suggestedSellSL}
                  </div>
                </div>
              </div>
            )}

            {/* Institutional Methodologies Snapshot */}
            {meth && (
              <div className="rounded border border-[#302719] bg-[#111111] p-2.5 space-y-1.5">
                <div className="text-[10px] font-mono text-[#A6A6A6]">INSTITUTIONAL TELEMETRY</div>
                <div className="space-y-1 text-[10px] font-mono">
                  <div className="flex justify-between gap-2">
                    <span className="text-[#F5D76E]">Regime</span>
                    <span className="text-[#F5F5F5] text-right">
                      {meth.marketRegime.regime} (ADX {meth.marketRegime.adx14})
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#F5D76E]">Wyckoff</span>
                    <span className="text-[#F5F5F5] text-right">{meth.wyckoffPhase}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#F5D76E]">VP POC / VA</span>
                    <span className="text-[#F5F5F5] text-right tabular-nums">
                      {meth.volumeProfile.poc} ({meth.volumeProfile.val}–{meth.volumeProfile.vah})
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#F5D76E]">VWAP</span>
                    <span className="text-[#F5F5F5] text-right tabular-nums">
                      {meth.vwap ?? '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#F5D76E]">PDH / PDL</span>
                    <span className="text-[#F5F5F5] text-right tabular-nums">
                      {meth.sessionLevels.pdh ?? '—'} / {meth.sessionLevels.pdl ?? '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#F5D76E]">PMH / PML</span>
                    <span className="text-[#F5F5F5] text-right tabular-nums">
                      {meth.sessionLevels.pmh ?? '—'} / {meth.sessionLevels.pml ?? '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#F5D76E]">News Risk</span>
                    <span
                      className={
                        meth.newsRisk.hasHighImpactRisk ? 'text-[#FF4D5A] text-right' : 'text-[#00D68F] text-right'
                      }
                    >
                      {meth.newsRisk.hasHighImpactRisk ? 'HIGH IMPACT WINDOW' : 'CLEAR'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Liquidity & S/R */}
            <div className="rounded border border-[#302719] bg-[#111111] p-2.5 space-y-1.5">
              <div className="text-[10px] font-mono text-[#A6A6A6]">LIQUIDITY &amp; S/R ZONES</div>
              <div className="space-y-1 font-mono text-[11px]">
                <div className="flex justify-between">
                  <span className="text-[#F5D76E]">Buy-Side Liq</span>
                  <span className="text-[#F5F5F5] tabular-nums">{snap.structure.buyLiquidity ?? '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#F5D76E]">Sell-Side Liq</span>
                  <span className="text-[#F5F5F5] tabular-nums">{snap.structure.sellLiquidity ?? '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#00D68F]">Major Support</span>
                  <span className="text-[#F5F5F5] tabular-nums truncate max-w-[160px]">
                    {(snap.structure.majorSupportLevels?.length
                      ? snap.structure.majorSupportLevels
                      : snap.structure.supportLevels
                    )
                      .slice(0, 2)
                      .join(', ') || '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#FF4D5A]">Major Resistance</span>
                  <span className="text-[#F5F5F5] tabular-nums truncate max-w-[160px]">
                    {(snap.structure.majorResistanceLevels?.length
                      ? snap.structure.majorResistanceLevels
                      : snap.structure.resistanceLevels
                    )
                      .slice(0, 2)
                      .join(', ') || '—'}
                  </span>
                </div>
              </div>
            </div>

            {/* SMC Blocks & FVG / IFVG */}
            <div className="rounded border border-[#302719] bg-[#111111] p-2.5 space-y-1.5">
              <div className="text-[10px] font-mono text-[#A6A6A6]">SMC BLOCKS, FVG &amp; IFVG</div>
              <div className="space-y-1 text-[11px] text-[#F5F5F5]">
                <div>
                  <span className="text-[#00D68F] font-mono text-[10px]">OB: </span>
                  <span className="text-[#A6A6A6]">
                    {snap.structure.orderBlocks?.slice(0, 2).join(' · ') || 'None'}
                  </span>
                </div>
                <div>
                  <span className="text-[#D4AF37] font-mono text-[10px]">Breaker: </span>
                  <span className="text-[#A6A6A6]">
                    {snap.structure.breakerBlocks?.slice(0, 2).join(' · ') || 'None'}
                  </span>
                </div>
                <div>
                  <span className="text-[#F5D76E] font-mono text-[10px]">Mitigation: </span>
                  <span className="text-[#A6A6A6]">
                    {snap.structure.mitigationBlocks?.slice(0, 2).join(' · ') || 'None'}
                  </span>
                </div>
                <div>
                  <span className="text-[#F5D76E] font-mono text-[10px]">FVG: </span>
                  <span className="text-[#A6A6A6]">
                    {snap.structure.fvgZones.slice(0, 2).join(' · ') || 'None'}
                  </span>
                </div>
                <div>
                  <span className="text-[#FF4D5A] font-mono text-[10px]">IFVG: </span>
                  <span className="text-[#A6A6A6]">
                    {snap.structure.ifvgZones?.slice(0, 2).join(' · ') || 'None'}
                  </span>
                </div>
              </div>
            </div>

            {/* AI Pattern & SMC Audit (CONFIRMED vs POSSIBLE) */}
            {detectedPatterns.length > 0 && (
              <div className="rounded border border-[#302719] bg-[#111111] p-2.5 space-y-2">
                <div className="flex items-center justify-between text-[10px] font-mono text-[#A6A6A6]">
                  <span>PATTERN &amp; SMC AUDIT</span>
                  <span className="text-[#F5D76E]">
                    {detectedPatterns.filter((p) => p.confirmationStatus === 'CONFIRMED').length} Conf ·{' '}
                    {detectedPatterns.filter((p) => p.confirmationStatus === 'POSSIBLE').length} Poss
                  </span>
                </div>
                <div className="space-y-1.5">
                  {detectedPatterns.slice(0, 6).map((pat) => {
                    const isConfirmed = pat.confirmationStatus === 'CONFIRMED';
                    return (
                      <div
                        key={pat.id}
                        className="rounded border border-[#302719] bg-[#050505] p-2 space-y-1"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[11px] font-semibold text-[#F5F5F5] leading-tight">
                              {pat.patternName}
                            </div>
                            <div className="text-[9px] font-mono text-[#A6A6A6] mt-0.5 tabular-nums">
                              {pat.category} · {pat.timeframe} · {pat.priceLocation}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold ${
                              isConfirmed
                                ? 'bg-[#00D68F]/15 border-[#00D68F]/40 text-[#00D68F]'
                                : 'bg-[#D4AF37]/15 border-[#D4AF37]/40 text-[#F5D76E]'
                            }`}
                          >
                            {pat.confirmationStatus}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#A6A6A6] leading-snug">{pat.reason}</div>
                        <div className="flex items-center justify-between gap-2 text-[9px] font-mono text-[#D4AF37]">
                          <span className="truncate">Inv: {pat.invalidationCondition}</span>
                          <span className="shrink-0 text-[#8F8F8F]">{pat.detectionTimestamp}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 3-Layer SMC Confluence & Playbook Telemetry */}
            {snap.smcPlaybook && (
              <div className="rounded border border-[#302719] bg-[#111111] p-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-mono text-[#A6A6A6]">
                  <span>3-LAYER SMC PLAYBOOK</span>
                  <span
                    className={
                      snap.smcPlaybook.killzoneStatus.active ? 'text-[#00D68F]' : 'text-[#D4AF37]'
                    }
                  >
                    {snap.smcPlaybook.killzoneStatus.sessionName.replace(/_/g, ' ')}
                  </span>
                </div>
                <div className="space-y-1 text-[10px] font-mono">
                  <div className="flex justify-between gap-2">
                    <span className="text-[#F5D76E]">L1 Golden EMA</span>
                    <span className="text-[#F5F5F5] text-right">
                      {snap.smcPlaybook.emaAlignment.replace('_', ' ')}
                    </span>
                  </div>
                  {snap.smcPlaybook.htfSuperZone && (
                    <div className="text-[#00D68F] leading-snug">{snap.smcPlaybook.htfSuperZone}</div>
                  )}
                  <div className="flex justify-between gap-2">
                    <span className="text-[#F5D76E]">L2 IDM</span>
                    <span
                      className={
                        snap.smcPlaybook.idmSwept ? 'text-[#00D68F] text-right' : 'text-[#A6A6A6] text-right'
                      }
                    >
                      {snap.smcPlaybook.idmLevel !== null
                        ? `${snap.smcPlaybook.idmLevel} (${snap.smcPlaybook.idmSwept ? 'SWEPT' : 'PENDING'})`
                        : '—'}
                    </span>
                  </div>
                  {snap.smcPlaybook.obFvgOverlapZone && (
                    <div className="flex justify-between gap-2">
                      <span className="text-[#F5D76E]">OB/FVG 50% MT</span>
                      <span className="text-[#F5F5F5] tabular-nums text-right">
                        {snap.smcPlaybook.obFvgOverlapZone.meanThreshold}
                      </span>
                    </div>
                  )}
                  {snap.smcPlaybook.oteZone && (
                    <div className="flex justify-between gap-2">
                      <span className="text-[#F5D76E]">OTE (62–79%)</span>
                      <span
                        className={
                          snap.smcPlaybook.oteZone.inOteBand ? 'text-[#00D68F] text-right' : 'text-[#A6A6A6] text-right'
                        }
                      >
                        {snap.smcPlaybook.oteZone.pullbackPct}% · 70.5% @ {snap.smcPlaybook.oteZone.sweet705}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between gap-2">
                    <span className="text-[#F5D76E]">L3 MACD Shift</span>
                    <span className="text-[#F5F5F5] text-right">
                      {snap.smcPlaybook.macdShift.replace('_SHIFT', '')}
                    </span>
                  </div>
                  <div className="text-[#A6A6A6] leading-snug">
                    Vol: {snap.smcPlaybook.volumeConfirm.detail}
                  </div>
                </div>
                <div className="pt-1 border-t border-[#302719] flex items-center justify-between text-[10px] font-mono">
                  <span className="text-[#A6A6A6]">Pre-Trade Checklist</span>
                  <span className="text-[#F5D76E] font-semibold">
                    {snap.smcPlaybook.preTradeChecklist.filter((x) => x.passed).length}/
                    {snap.smcPlaybook.preTradeChecklist.length} Passed · Min 1:{snap.smcPlaybook.timeframePlaybook.minRR}
                  </span>
                </div>
              </div>
            )}

            {/* Indicators Confirmation */}
            <div className="rounded border border-[#302719] bg-[#111111] p-2.5 space-y-1">
              <div className="text-[10px] font-mono text-[#A6A6A6]">INDICATORS &amp; PRICE ACTION</div>
              <div className="grid grid-cols-3 gap-1 font-mono text-[10px]">
                <div>
                  <span className="text-[#A6A6A6]">RSI14 </span>
                  <span className="text-[#F5F5F5]">{snap.rsi14 ?? '—'}</span>
                </div>
                <div>
                  <span className="text-[#A6A6A6]">EMA100 </span>
                  <span className="text-[#F5F5F5]">{snap.ema100 ?? '—'}</span>
                </div>
                <div>
                  <span className="text-[#A6A6A6]">EMA200 </span>
                  <span className="text-[#F5F5F5]">{snap.ema200 ?? '—'}</span>
                </div>
                <div>
                  <span className="text-[#A6A6A6]">EMA500 </span>
                  <span className="text-[#F5F5F5]">{snap.ema500 ?? '—'}</span>
                </div>
                <div>
                  <span className="text-[#A6A6A6]">EMA20 </span>
                  <span className="text-[#F5F5F5]">{snap.ema20 ?? '—'}</span>
                </div>
                <div>
                  <span className="text-[#A6A6A6]">ATR </span>
                  <span className="text-[#F5F5F5]">{snap.atr14 ?? '—'}</span>
                </div>
              </div>
              <div className="text-[10px] text-[#A6A6A6]">
                PA: {snap.structure.candlePatterns.slice(0, 2).join(' · ')}
              </div>
              <div className="text-[10px] font-mono text-[#A6A6A6]">
                MTF: 15m {snap.mtfAlignment.tf15m.split(' ')[0]} · 1H {snap.mtfAlignment.tf1h.split(' ')[0]} · 4H{' '}
                {snap.mtfAlignment.tf4h.split(' ')[0]}
              </div>
            </div>
          </>
        ) : (
          <div className="rounded border border-[#302719] bg-[#111111] p-4 text-center text-[#A6A6A6] space-y-2">
            <ShieldAlert className="w-5 h-5 text-[#D4AF37] mx-auto" />
            <p className="text-xs">Loading live technical snapshot for {symbol} ({timeframe})...</p>
          </div>
        )}
      </div>
    </aside>
  );
}
