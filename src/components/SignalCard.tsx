import React, { useEffect, useState } from 'react';
import { AlertTriangle, BookmarkCheck, Check, LineChart, RefreshCw, Share2, Shield, Wallet } from 'lucide-react';
import type { TradeSignal } from '../types/trading';
import { apiFetch } from '../lib/api';

interface SignalCardProps {
  signal: TradeSignal;
  onViewOnChart: (signal: TradeSignal) => void;
  onSaveSignal?: (signal: TradeSignal) => Promise<void> | void;
  onShareSignal?: (signal: TradeSignal) => Promise<void> | void;
  onEvaluateSignal?: (signalId: string) => Promise<void> | void;
  onPaperTrade?: (signal: TradeSignal) => Promise<void> | void;
  onSignalUpdated?: (signal: TradeSignal) => void;
}

export default function SignalCard({
  signal,
  onViewOnChart,
  onSaveSignal,
  onShareSignal,
  onEvaluateSignal,
  onPaperTrade,
  onSignalUpdated,
}: SignalCardProps) {
  const [localSignal, setLocalSignal] = useState<TradeSignal>(signal);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [togglingTrail, setTogglingTrail] = useState(false);
  const [mgmtError, setMgmtError] = useState('');

  useEffect(() => {
    setLocalSignal(signal);
  }, [signal]);

  const sig = localSignal;
  const isLong = sig.direction === 'LONG';
  const isShort = sig.direction === 'SHORT';
  const directionColor = isLong
    ? 'text-[#00D68F]'
    : isShort
    ? 'text-[#FF4D5A]'
    : 'text-[#A6A6A6]';

  const statusColor =
    sig.status.startsWith('TP') || sig.status === 'CLOSED'
      ? 'text-[#00D68F]'
      : sig.status === 'SL_HIT' || sig.status === 'INVALIDATED'
      ? 'text-[#FF4D5A]'
      : 'text-[#F5D76E]';

  const confirmStatus =
    sig.confirmationStatus ||
    (sig.direction === 'LONG'
      ? 'CONFIRMED BUY'
      : sig.direction === 'SHORT'
      ? 'CONFIRMED SELL'
      : 'NO_TRADE');

  const confirmBadgeStyle =
    confirmStatus === 'CONFIRMED BUY'
      ? 'border-[#00D68F]/50 bg-[#00D68F]/10 text-[#00D68F]'
      : confirmStatus === 'CONFIRMED SELL'
      ? 'border-[#FF4D5A]/50 bg-[#FF4D5A]/10 text-[#FF4D5A]'
      : confirmStatus === 'WAITING FOR CANDLE CLOSE'
      ? 'border-[#D4AF37]/50 bg-[#D4AF37]/10 text-[#F5D76E]'
      : 'border-[#302719] bg-[#050505] text-[#A6A6A6]';

  const mgmt = sig.management;
  const effectiveSL = mgmt?.effectiveStopLoss ?? sig.stopLoss;
  const slChanged = Math.abs(effectiveSL - sig.stopLoss) > 1e-8;

  const handleShare = async () => {
    const summary = `${sig.tradeCode} (v${sig.version}) · ${sig.symbol} ${confirmStatus} (${sig.entryTimeframe || sig.timeframe})\nEntry: ${sig.entry} | Candle Close: ${sig.candleClosingPrice ?? sig.entry} (${sig.entryCandleTime || sig.marketTimestamp})\nSL: ${sig.stopLoss} (${sig.slDistanceText || 'N/A'}) | TP1: ${sig.tp1} | TP2: ${sig.tp2} | TP3: ${sig.tp3}\nR:R 1:${sig.riskReward} | Source: ${sig.dataSource}`;
    try {
      await navigator.clipboard.writeText(summary);
    } catch {
      // Clipboard may be restricted
    }
    if (onShareSignal) await onShareSignal(sig);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleSave = async () => {
    if (!onSaveSignal) return;
    setSaving(true);
    try {
      await onSaveSignal(sig);
    } finally {
      setSaving(false);
    }
  };

  const handleEvaluate = async () => {
    if (!onEvaluateSignal) return;
    setEvaluating(true);
    try {
      await onEvaluateSignal(sig.id);
    } finally {
      setEvaluating(false);
    }
  };

  const handleToggleTrailing = async () => {
    if (sig.direction === 'NO_TRADE') return;
    setTogglingTrail(true);
    setMgmtError('');
    try {
      const nextEnabled = !(mgmt?.trailingStopEnabled ?? false);
      const res = await apiFetch<{ signal?: TradeSignal }>(`/api/signals/${sig.id}/management`, {
        method: 'PATCH',
        body: JSON.stringify({ trailingStopEnabled: nextEnabled }),
      });
      if (res?.signal?.id) {
        setLocalSignal(res.signal);
        onSignalUpdated?.(res.signal);
      }
    } catch (err) {
      setMgmtError(err instanceof Error ? err.message : 'Unable to update trailing stop');
    } finally {
      setTogglingTrail(false);
    }
  };

  return (
    <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-4 space-y-3.5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[#A6A6A6]">
            <span className="text-[#D4AF37] font-semibold">{sig.tradeCode}</span>
            <span aria-hidden="true">·</span>
            <span>v{sig.version}</span>
            <span aria-hidden="true">·</span>
            <span>{sig.entryTimeframe || sig.timeframe}</span>
            <span aria-hidden="true">·</span>
            <span className={statusColor}>{sig.status}</span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <h3 className="font-display text-base font-bold text-[#F5F5F5]">{sig.symbol}</h3>
            <span className={`font-mono text-xs font-semibold ${directionColor}`}>
              {sig.direction}
            </span>
            <span className={`px-2 py-0.5 rounded border text-[11px] font-mono font-semibold ${confirmBadgeStyle}`}>
              {confirmStatus === 'WAITING FOR CANDLE CLOSE' && (sig.direction === 'LONG' || sig.direction === 'SHORT')
                ? `WAIT CLOSE ${sig.direction === 'LONG' ? '≥' : '≤'} ${sig.entry} → ${sig.direction}`
                : confirmStatus}
            </span>
            {typeof sig.confidenceScore === 'number' && (
              <span className="px-2 py-0.5 rounded border border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#F5D76E] text-[11px] font-mono font-semibold">
                {sig.confidenceScore}% Conf
              </span>
            )}
          </div>
        </div>

        <div className="text-right font-mono text-xs text-[#A6A6A6]">
          <div className="text-[#F5F5F5] font-semibold">R:R 1:{sig.riskReward}</div>
          <div className="mt-0.5 text-[11px] text-[#A6A6A6]">{sig.dataSource}</div>
        </div>
      </div>

      {/* Honest SL Hit Apology */}
      {sig.status === 'SL_HIT' && (
        <div className="rounded border border-[#FF4D5A]/50 bg-[#FF4D5A]/10 p-2.5 text-xs text-[#F5F5F5] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-[#FF4D5A] shrink-0 mt-0.5" />
          <span>
            {sig.slApologyMessage ||
              "AH AI Trading Assistant — STOP LOSS HIT: I'm sorry. Our trade setup has reached its Stop Loss. The trade is closed, and the loss has been recorded in your trading history. We will reassess the market before suggesting another setup."}
          </span>
        </div>
      )}

      {/* Previous Setup Transition Info */}
      {(sig.previousSignalAnalysis || sig.invalidationReasonSummary) && (
        <div className="rounded border border-[#D4AF37]/40 bg-[#1A1710] p-2.5 text-[11px] space-y-0.5">
          {sig.previousSignalAnalysis && (
            <div className="text-[#F5D76E]">Previous Setup: {sig.previousSignalAnalysis}</div>
          )}
          {sig.invalidationReasonSummary && (
            <div className="text-[#A6A6A6]">Transition Reason: {sig.invalidationReasonSummary}</div>
          )}
        </div>
      )}

      {/* Price Levels Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 border-y border-[#302719] py-3 font-mono text-xs">
        <div>
          <div className="text-[#A6A6A6]">Entry (Gold)</div>
          <div className="mt-0.5 text-sm font-semibold text-[#F5D76E] tabular-nums">{sig.entry}</div>
        </div>
        <div>
          <div className="text-[#A6A6A6]">
            Stop Loss {sig.slDistanceText ? `(${sig.slDistanceText})` : ''}
          </div>
          <div className="mt-0.5 text-sm font-semibold text-[#FF4D5A] tabular-nums">
            {sig.stopLoss}
          </div>
          {slChanged && (
            <div className="text-[11px] text-[#00D68F] tabular-nums">
              Protected: {effectiveSL}
            </div>
          )}
        </div>
        <div>
          <div className="text-[#A6A6A6]">TP1 (40%)</div>
          <div className="mt-0.5 text-sm font-semibold text-[#00D68F] tabular-nums">{sig.tp1}</div>
        </div>
        <div>
          <div className="text-[#A6A6A6]">TP2 (35%)</div>
          <div className="mt-0.5 text-sm font-semibold text-[#00D68F] tabular-nums">{sig.tp2}</div>
        </div>
        <div>
          <div className="text-[#A6A6A6]">TP3 (25%)</div>
          <div className="mt-0.5 text-sm font-semibold text-[#00D68F] tabular-nums">{sig.tp3}</div>
        </div>
      </div>

      {/* Closed-Candle & MTF Details */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 rounded-md border border-[#302719] bg-[#050505] p-3 text-xs font-mono">
        <div>
          <span className="text-[#A6A6A6]">Entry Candle Time: </span>
          <span className="text-[#F5F5F5]">{sig.entryCandleTime || 'N/A'}</span>
        </div>
        <div>
          <span className="text-[#A6A6A6]">Candle Closing Price: </span>
          <span className="text-[#F5F5F5] tabular-nums">{sig.candleClosingPrice ?? sig.entry}</span>
        </div>
        <div>
          <span className="text-[#A6A6A6]">Confirmation Type: </span>
          <span className="text-[#F5D76E]">{sig.candleConfirmationType || 'Closed Candle'}</span>
        </div>
        <div>
          <span className="text-[#A6A6A6]">HTF Bias: </span>
          <span className="text-[#F5F5F5]">{sig.higherTimeframeBias || sig.timeframe}</span>
        </div>
        {sig.selectedMethodology && (
          <div className="sm:col-span-2">
            <span className="text-[#A6A6A6]">Methodology: </span>
            <span className="text-[#F5D76E]">{sig.selectedMethodology}</span>
          </div>
        )}
      </div>

      {/* Reasons & Evidence */}
      <div className="space-y-2 text-xs text-[#F5F5F5]/90 leading-relaxed">
        <div>
          <span className="font-semibold text-[#F5F5F5]">Reason for Entry: </span>
          <span>{sig.reasonForEntry || sig.analysisSummary}</span>
        </div>
        <div>
          <span className="font-semibold text-[#F5F5F5]">Reason for Stop Loss: </span>
          <span className="text-[#A6A6A6]">{sig.reasonForStopLoss || sig.invalidationCondition}</span>
        </div>
        {sig.evidence && sig.evidence.length > 0 && (
          <ul className="space-y-1 text-xs text-[#A6A6A6] list-disc pl-4 pt-0.5">
            {sig.evidence.map((ev, i) => (
              <li key={i}>{ev}</li>
            ))}
          </ul>
        )}
        {sig.conflictingFactors && sig.conflictingFactors.length > 0 && (
          <div className="rounded border border-[#D4AF37]/30 bg-[#1A1710]/60 px-2.5 py-1.5 text-[11px] text-[#F5D76E] space-y-0.5">
            <div className="font-mono text-[10px] text-[#D4AF37]">CONFLICTS / CAUTIONS</div>
            {sig.conflictingFactors.slice(0, 3).map((cf, idx) => (
              <div key={idx} className="text-[#A6A6A6]">• {cf}</div>
            ))}
          </div>
        )}
        <p className="text-xs text-[#D4AF37]">
          Invalidation: {sig.invalidationCondition}
        </p>
      </div>

      {/* Smart Trade Management */}
      {sig.direction !== 'NO_TRADE' && (
        <div className="rounded-md border border-[#302719] bg-[#050505] p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5 font-mono text-[#F5F5F5]">
              <Shield className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>Smart Management</span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] border ${
                  mgmt?.breakEvenActive
                    ? 'border-[#00D68F]/40 bg-[#00D68F]/10 text-[#00D68F]'
                    : 'border-[#302719] text-[#A6A6A6]'
                }`}
              >
                {mgmt?.breakEvenActive ? `BE Locked @ ${effectiveSL}` : 'Initial SL Active'}
              </span>
            </div>

            <button
              type="button"
              onClick={handleToggleTrailing}
              disabled={togglingTrail || sig.status === 'CLOSED' || sig.status === 'SL_HIT'}
              className={`h-7 px-2.5 rounded border text-[11px] font-mono cursor-pointer transition-colors disabled:opacity-40 ${
                mgmt?.trailingStopEnabled
                  ? 'border-[#D4AF37] bg-[#1A1710] text-[#F5D76E]'
                  : 'border-[#302719] bg-[#0D0D0D] text-[#A6A6A6] hover:text-[#F5F5F5]'
              }`}
            >
              {togglingTrail
                ? 'Updating...'
                : `Trailing SL: ${mgmt?.trailingStopEnabled ? 'ON' : 'OFF'}`}
            </button>
          </div>
          <div className="text-[11px] text-[#A6A6A6] font-mono">
            {mgmt?.partialProfitPlan ||
              'TP1: Book 40% & Move SL to Entry (BE) | TP2: Book 35% & Trail SL | TP3: Close Final 25%'}
          </div>
          {mgmt?.managementNote && (
            <div className="text-[11px] text-[#F5F5F5]">{mgmt.managementNote}</div>
          )}
          {mgmtError && <div className="text-[11px] text-[#FF4D5A]">{mgmtError}</div>}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => onViewOnChart(sig)}
          className="h-9 px-3.5 rounded-md bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <LineChart className="w-3.5 h-3.5" />
          <span>View on Chart</span>
        </button>

        <button
          type="button"
          onClick={handleShare}
          className="h-9 px-3.5 rounded-md border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-[#F5F5F5] text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-[#00D68F]" /> : <Share2 className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copied & Shared' : 'Share Trade'}</span>
        </button>

        {onSaveSignal && (
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="h-9 px-3.5 rounded-md border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-[#F5F5F5] text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <BookmarkCheck className="w-3.5 h-3.5 text-[#F5D76E]" />
            <span>{saving ? 'Saving...' : 'Save Analysis'}</span>
          </button>
        )}

        {onEvaluateSignal && sig.direction !== 'NO_TRADE' && (
          <button
            type="button"
            onClick={handleEvaluate}
            disabled={evaluating}
            className="h-9 px-3.5 rounded-md border border-[#302719] bg-[#050505] hover:bg-[#111111] text-[#F5F5F5] text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${evaluating ? 'animate-spin' : ''}`} />
            <span>Check Live TP/SL</span>
          </button>
        )}

        {onPaperTrade && (sig.direction === 'LONG' || sig.direction === 'SHORT') && sig.status === 'ACTIVE' && (
          <button
            type="button"
            onClick={() => void onPaperTrade(sig)}
            className="h-9 px-3.5 rounded-md border border-[#00D68F]/50 bg-[#00D68F]/10 hover:bg-[#00D68F]/20 text-[#00D68F] text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Wallet className="w-3.5 h-3.5" />
            <span>Paper Trade</span>
          </button>
        )}
      </div>
    </div>
  );
}
