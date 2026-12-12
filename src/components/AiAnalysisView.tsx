import React, { useState } from 'react';
import { Activity, Radar, RefreshCw } from 'lucide-react';
import type {
  MarketInstrument,
  MultiAssetOpportunity,
  TechnicalSnapshot,
  Timeframe,
  TradeSignal,
  UserCustomStrategy,
} from '../types/trading';
import { apiFetch } from '../lib/api';
import { syncSignalToFirestore } from '../lib/firestoreSync';
import { ALL_TIMEFRAMES } from '../lib/timezones';
import SignalCard from './SignalCard';
import MarketDataConfluenceCard from './MarketDataConfluenceCard';

interface AiAnalysisViewProps {
  instruments: MarketInstrument[];
  symbol: string;
  timeframe: Timeframe;
  signals: TradeSignal[];
  customStrategy?: UserCustomStrategy | null;
  onSymbolChange: (symbol: string) => void;
  onTimeframeChange: (tf: Timeframe) => void;
  onSignalCreated: (signal: TradeSignal) => void;
  onViewSignalOnChart: (signal: TradeSignal) => void;
  onEvaluateSignal: (signalId: string) => Promise<void>;
  onShareToVip: (signal: TradeSignal) => Promise<void>;
}

export default function AiAnalysisView({
  instruments,
  symbol,
  timeframe,
  signals,
  customStrategy,
  onSymbolChange,
  onTimeframeChange,
  onSignalCreated,
  onViewSignalOnChart,
  onEvaluateSignal,
  onShareToVip,
}: AiAnalysisViewProps) {
  const [snapshot, setSnapshot] = useState<TechnicalSnapshot | null>(null);
  const [opportunities, setOpportunities] = useState<MultiAssetOpportunity[]>([]);
  const [loadingTech, setLoadingTech] = useState(false);
  const [scanningBest, setScanningBest] = useState(false);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [error, setError] = useState('');
  const [infoNotice, setInfoNotice] = useState('');
  const [focusNote, setFocusNote] = useState('');

  const runTechnicalScan = async () => {
    setLoadingTech(true);
    setError('');
    try {
      const res = await apiFetch<{ snapshot: TechnicalSnapshot }>(
        `/api/market/technical?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}`
      );
      setSnapshot(res.snapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Technical scan failed');
    } finally {
      setLoadingTech(false);
    }
  };

  const scanBestOpportunities = async () => {
    setScanningBest(true);
    setError('');
    try {
      const res = await apiFetch<{ opportunities: MultiAssetOpportunity[] }>(
        `/api/ai/scan-best?timeframe=${encodeURIComponent(timeframe)}`
      );
      setOpportunities(res.opportunities || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Multi-asset scanner failed');
    } finally {
      setScanningBest(false);
    }
  };

  const generateAiSetup = async () => {
    setGeneratingAi(true);
    setError('');
    setInfoNotice('');
    try {
      const res = await apiFetch<{
        signal?: TradeSignal;
        snapshot?: TechnicalSnapshot;
        lockedExisting?: boolean;
        message?: string;
      }>('/api/ai/analyze', {
        method: 'POST',
        body: JSON.stringify({ symbol, timeframe, customPrompt: focusNote.trim() || undefined }),
      });
      if (res?.snapshot) setSnapshot(res.snapshot);
      if (!res?.signal?.id) {
        throw new Error('AI analysis returned an incomplete setup. Please try again.');
      }
      if (res.lockedExisting) {
        setInfoNotice(
          res.message ||
            `Existing setup ${res.signal.tradeCode} remains valid — locked until invalidated or closed.`
        );
      }
      onSignalCreated(res.signal);
      await syncSignalToFirestore(res.signal).catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI setup generation failed');
    } finally {
      setGeneratingAi(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Control Header */}
      <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-bold text-[#F5D76E]">
              AI Institutional Analysis &amp; Multi-Asset Scanner
            </h1>
            <p className="mt-1 text-xs text-[#A6A6A6]">
              3-Layer Confluence System (EMA 100/200/500 + HTF S/R, IDM/OB/FVG/OTE/Killzones, Volume/RSI Div/MACD) + 15 institutional methodologies using verified closed candles.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={symbol}
              onChange={(e) => onSymbolChange(e.target.value)}
              className="h-9 px-3 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
            >
              {instruments.map((inst) => (
                <option key={inst.symbol} value={inst.symbol}>
                  {inst.symbol} ({inst.category})
                </option>
              ))}
            </select>

            <select
              value={timeframe}
              onChange={(e) => onTimeframeChange(e.target.value as Timeframe)}
              className="h-9 px-3 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
            >
              {ALL_TIMEFRAMES.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={focusNote}
            onChange={(e) => setFocusNote(e.target.value)}
            placeholder="Optional session focus (e.g., London open sweep, NY continuation, FVG pullback)..."
            className="flex-1 h-9 px-3.5 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5] placeholder:text-[#A6A6A6] focus:outline-none focus:border-[#D4AF37]"
          />
          <button
            type="button"
            onClick={scanBestOpportunities}
            disabled={scanningBest}
            className="h-9 px-4 rounded border border-[#D4AF37]/50 bg-[#111111] hover:border-[#D4AF37] text-xs font-medium text-[#F5D76E] inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Radar className={`w-3.5 h-3.5 text-[#D4AF37] ${scanningBest ? 'animate-spin' : ''}`} />
            <span>{scanningBest ? 'Scanning Markets...' : 'Scan Best Opportunities'}</span>
          </button>
          <button
            type="button"
            onClick={runTechnicalScan}
            disabled={loadingTech}
            className="h-9 px-4 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-xs font-medium text-[#F5F5F5] inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Activity className="w-3.5 h-3.5 text-[#F5D76E]" />
            <span>{loadingTech ? 'Scanning...' : 'Scan Market Structure'}</span>
          </button>
          <button
            type="button"
            onClick={generateAiSetup}
            disabled={generatingAi}
            className="h-9 px-4 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-xs font-semibold text-[#050505] inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${generatingAi ? 'animate-spin' : ''}`} />
            <span>{generatingAi ? 'Generating Setup...' : 'Generate AI Trade Setup'}</span>
          </button>
        </div>

        {customStrategy?.appliedToChart && (
          <div className="p-3 rounded bg-[#0B1C16] border border-[#00D68F]/50 text-xs text-[#00D68F]">
            <span className="font-mono font-semibold">CUSTOM STRATEGY APPLIED ({customStrategy.name}):</span>{' '}
            <span className="text-[#E5E5E5]">{customStrategy.rules}</span>
          </div>
        )}

        {infoNotice && (
          <div className="p-3 rounded bg-[#1A1710] border border-[#D4AF37]/50 text-xs text-[#F5D76E]">
            {infoNotice}
          </div>
        )}

        {error && (
          <div className="p-3 rounded bg-[#FF4D5A]/10 border border-[#FF4D5A]/40 text-xs text-[#FF4D5A]">
            {error}
          </div>
        )}
      </div>

      {/* Multi-Asset Opportunity Scanner Results */}
      {opportunities.length > 0 && (
        <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
              Top Multi-Asset Confluence Rankings ({timeframe})
            </h2>
            <span className="text-[11px] font-mono text-[#A6A6A6]">
              Click an asset to focus &amp; analyze
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {opportunities.map((opp) => {
              const badgeCls =
                opp.decision === 'BUY'
                  ? 'border-[#00D68F]/50 bg-[#00D68F]/10 text-[#00D68F]'
                  : opp.decision === 'SELL'
                  ? 'border-[#FF4D5A]/50 bg-[#FF4D5A]/10 text-[#FF4D5A]'
                  : 'border-[#D4AF37]/50 bg-[#D4AF37]/10 text-[#F5D76E]';
              return (
                <button
                  key={opp.symbol}
                  type="button"
                  onClick={() => {
                    onSymbolChange(opp.symbol);
                  }}
                  className={`text-left p-3.5 rounded border transition-colors cursor-pointer space-y-2 ${
                    opp.symbol === symbol
                      ? 'border-[#D4AF37] bg-[#1A1710]'
                      : 'border-[#302719] bg-[#050505] hover:border-[#D4AF37]/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-[#F5F5F5]">{opp.symbol}</span>
                      <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${badgeCls}`}>
                        {opp.decision}
                      </span>
                      <span className="px-1.5 py-0.5 rounded border border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#F5D76E] text-[10px] font-bold">
                        {opp.setupQualityRank}
                      </span>
                    </div>
                    <span className="text-[#F5D76E] font-bold tabular-nums">{opp.confidenceScore}%</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#A6A6A6]">
                    <span>Price: {opp.price}</span>
                    <span>R:R {opp.riskRewardEstimate ? `1:${opp.riskRewardEstimate}` : '—'}</span>
                  </div>
                  <div className="text-[11px] text-[#F5F5F5] truncate">
                    {opp.selectedMethodology}
                  </div>
                  <div className="text-[10px] text-[#A6A6A6] line-clamp-2">
                    {opp.trend} · {opp.confirmationType}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Live Deterministic Technical Snapshot */}
      {snapshot && (
        <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#302719] pb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-[#F5D76E]">
                {snapshot.symbol} ({snapshot.timeframe}) Live Technical Snapshot
              </h2>
              <p className="text-xs font-mono text-[#A6A6A6]">
                {snapshot.source} · {new Date(snapshot.timestamp).toLocaleString()}
              </p>
            </div>
            <div className="text-right font-mono">
              <div className="text-lg font-bold text-[#F5F5F5] tabular-nums">{snapshot.price}</div>
              <div className="text-xs text-[#F5D76E]">
                {snapshot.confluence?.decision || snapshot.structure.aiBias || snapshot.structure.trend}
                {typeof snapshot.structure.confidenceScore === 'number'
                  ? ` · ${snapshot.structure.confidenceScore}% Conf (${snapshot.confluence?.setupQualityRank || 'B'})`
                  : ''}
              </div>
            </div>
          </div>

          {snapshot.providerDiagnostics && (
            <div className="rounded border border-[#302719] bg-[#050505] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={
                    snapshot.providerDiagnostics.feedMessage === 'Market Feed Connected'
                      ? 'text-[#00D68F] font-semibold'
                      : 'text-[#D4AF37] font-semibold'
                  }
                >
                  {snapshot.providerDiagnostics.feedMessage}
                </span>
                <span className="text-[#A6A6A6]">
                  Connected: {snapshot.providerDiagnostics.connectedSources.join(' · ')}
                </span>
              </div>
              {snapshot.providerDiagnostics.failedSources.length > 0 && (
                <span className="text-[#D4AF37]">
                  Unavailable: {snapshot.providerDiagnostics.failedSources.join('; ')}
                </span>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-4 font-mono text-xs">
            <div>
              <div className="text-[#A6A6A6]">EMA 20</div>
              <div className="mt-1 text-sm text-[#F5F5F5] tabular-nums">{snapshot.ema20 ?? 'N/A'}</div>
            </div>
            <div>
              <div className="text-[#A6A6A6]">EMA 50</div>
              <div className="mt-1 text-sm text-[#F5F5F5] tabular-nums">{snapshot.ema50 ?? 'N/A'}</div>
            </div>
            <div>
              <div className="text-[#A6A6A6]">EMA 100</div>
              <div className="mt-1 text-sm text-[#38BDF8] tabular-nums">{snapshot.ema100 ?? 'N/A'}</div>
            </div>
            <div>
              <div className="text-[#A6A6A6]">EMA 200</div>
              <div className="mt-1 text-sm text-[#F5F5F5] tabular-nums">{snapshot.ema200 ?? 'N/A'}</div>
            </div>
            <div>
              <div className="text-[#A6A6A6]">EMA 500</div>
              <div className="mt-1 text-sm text-[#E879F9] tabular-nums">{snapshot.ema500 ?? 'N/A'}</div>
            </div>
            <div>
              <div className="text-[#A6A6A6]">RSI (14)</div>
              <div className="mt-1 text-sm text-[#F5F5F5] tabular-nums">{snapshot.rsi14 ?? 'N/A'}</div>
            </div>
            <div>
              <div className="text-[#A6A6A6]">MACD Hist</div>
              <div className="mt-1 text-sm text-[#F5F5F5] tabular-nums">
                {snapshot.macd.histogram ?? 'N/A'}
              </div>
            </div>
            <div>
              <div className="text-[#A6A6A6]">ATR (14)</div>
              <div className="mt-1 text-sm text-[#F5F5F5] tabular-nums">{snapshot.atr14 ?? 'N/A'}</div>
            </div>
          </div>

          {snapshot.smcPlaybook && (
            <div className="border-t border-[#302719] pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
                <span className="text-[#F5D76E] font-semibold">
                  3-LAYER CONFLUENCE &amp; SMC PLAYBOOK ({snapshot.smcPlaybook.timeframePlaybook.timeframe})
                </span>
                <span className="text-[#A6A6A6]">
                  Checklist: {snapshot.smcPlaybook.preTradeChecklist.filter((x) => x.passed).length}/
                  {snapshot.smcPlaybook.preTradeChecklist.length} Passed · Min R:R 1:{snapshot.smcPlaybook.timeframePlaybook.minRR}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono">
                <div className="p-2.5 rounded bg-[#050505] border border-[#302719] space-y-1">
                  <div className="text-[10px] text-[#F5D76E]">LAYER 1 · MACRO &amp; EMA 100/200/500</div>
                  <div className="text-[#F5F5F5]">{snapshot.smcPlaybook.emaAlignment.replace('_', ' ')}</div>
                  <div className="text-[10px] text-[#A6A6A6]">
                    {snapshot.smcPlaybook.htfSuperZone || snapshot.smcPlaybook.emaAlignmentDetail}
                  </div>
                </div>
                <div className="p-2.5 rounded bg-[#050505] border border-[#302719] space-y-1">
                  <div className="text-[10px] text-[#F5D76E]">LAYER 2 · IDM / OB+FVG / KILLZONE</div>
                  <div className="text-[#F5F5F5]">
                    {snapshot.smcPlaybook.killzoneStatus.sessionName.replace(/_/g, ' ')} ·{' '}
                    {snapshot.smcPlaybook.idmSwept ? 'IDM SWEPT' : 'IDM PENDING'}
                  </div>
                  <div className="text-[10px] text-[#A6A6A6]">
                    {snapshot.smcPlaybook.obFvgOverlapZone
                      ? `50% Mean Threshold: ${snapshot.smcPlaybook.obFvgOverlapZone.meanThreshold}`
                      : snapshot.smcPlaybook.idmDetail}
                  </div>
                </div>
                <div className="p-2.5 rounded bg-[#050505] border border-[#302719] space-y-1">
                  <div className="text-[10px] text-[#F5D76E]">LAYER 3 · VOLUME / RSI DIV / MACD</div>
                  <div className="text-[#F5F5F5]">{snapshot.smcPlaybook.macdShiftDetail}</div>
                  <div className="text-[10px] text-[#A6A6A6]">{snapshot.smcPlaybook.volumeConfirm.detail}</div>
                </div>
              </div>
            </div>
          )}

          {snapshot.methodologies && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-[#302719] pt-4 text-xs font-mono">
              <div className="p-2.5 rounded bg-[#050505] border border-[#302719]">
                <div className="text-[10px] text-[#A6A6A6]">Regime / ADX</div>
                <div className="mt-0.5 text-[#F5F5F5]">
                  {snapshot.methodologies.marketRegime.regime} ({snapshot.methodologies.marketRegime.adx14})
                </div>
              </div>
              <div className="p-2.5 rounded bg-[#050505] border border-[#302719]">
                <div className="text-[10px] text-[#A6A6A6]">Wyckoff Phase</div>
                <div className="mt-0.5 text-[#F5D76E]">{snapshot.methodologies.wyckoffPhase}</div>
              </div>
              <div className="p-2.5 rounded bg-[#050505] border border-[#302719]">
                <div className="text-[10px] text-[#A6A6A6]">Volume Profile POC</div>
                <div className="mt-0.5 text-[#F5F5F5] tabular-nums">
                  {snapshot.methodologies.volumeProfile.poc}
                </div>
              </div>
              <div className="p-2.5 rounded bg-[#050505] border border-[#302719]">
                <div className="text-[10px] text-[#A6A6A6]">VWAP / News</div>
                <div className="mt-0.5 text-[#F5F5F5] tabular-nums">
                  {snapshot.methodologies.vwap ?? '—'} ·{' '}
                  <span className={snapshot.methodologies.newsRisk.hasHighImpactRisk ? 'text-[#FF4D5A]' : 'text-[#00D68F]'}>
                    {snapshot.methodologies.newsRisk.hasHighImpactRisk ? 'NEWS RISK' : 'SAFE'}
                  </span>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs border-t border-[#302719] pt-4">
            <div className="space-y-2">
              <div>
                <span className="text-[#A6A6A6]">BOS: </span>
                <span className="text-[#F5F5F5]">{snapshot.structure.bos}</span>
              </div>
              <div>
                <span className="text-[#A6A6A6]">CHoCH: </span>
                <span className="text-[#F5F5F5]">{snapshot.structure.choch}</span>
              </div>
              <div>
                <span className="text-[#A6A6A6]">Candle Patterns: </span>
                <span className="text-[#F5F5F5]">{snapshot.structure.candlePatterns.join(', ')}</span>
              </div>
              <div>
                <span className="text-[#A6A6A6]">Order Blocks: </span>
                <span className="text-[#F5F5F5]">
                  {(snapshot.structure.orderBlocks || []).join(' · ') || 'None detected'}
                </span>
              </div>
              <div>
                <span className="text-[#A6A6A6]">FVG / IFVG Zones: </span>
                <span className="text-[#F5F5F5]">
                  {[...snapshot.structure.fvgZones, ...(snapshot.structure.ifvgZones || [])].join(' · ') || 'None detected'}
                </span>
              </div>
            </div>
            <div className="space-y-2">
              <div>
                <span className="text-[#A6A6A6]">Breaker / Mitigation: </span>
                <span className="text-[#F5F5F5]">
                  {[...(snapshot.structure.breakerBlocks || []), ...(snapshot.structure.mitigationBlocks || [])].join(' · ') || 'None detected'}
                </span>
              </div>
              <div>
                <span className="text-[#A6A6A6]">Liquidity: </span>
                <span className="text-[#F5F5F5]">{snapshot.structure.liquidityLevels.join(' · ')}</span>
              </div>
              <div>
                <span className="text-[#A6A6A6]">15m Bias: </span>
                <span className="text-[#F5F5F5]">{snapshot.mtfAlignment.tf15m}</span>
              </div>
              <div>
                <span className="text-[#A6A6A6]">1H Bias: </span>
                <span className="text-[#F5F5F5]">{snapshot.mtfAlignment.tf1h}</span>
              </div>
              <div>
                <span className="text-[#A6A6A6]">4H Bias: </span>
                <span className="text-[#F5F5F5]">{snapshot.mtfAlignment.tf4h}</span>
              </div>
            </div>
          </div>

          <div className="border-t border-[#302719] pt-4 space-y-4">
            {snapshot.sentimentAnalysis && (
              <div className="rounded border border-[#302719] bg-[#050505] p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <span className="text-[#A6A6A6]">SENTIMENT ENGINE:</span>
                    <span
                      className={
                        snapshot.sentimentAnalysis.bias === 'BULLISH'
                          ? 'text-[#00D68F] font-bold'
                          : snapshot.sentimentAnalysis.bias === 'BEARISH'
                          ? 'text-[#FF4D5A] font-bold'
                          : 'text-[#F5D76E] font-bold'
                      }
                    >
                      {snapshot.sentimentAnalysis.available
                        ? `${snapshot.sentimentAnalysis.score}/100 (${snapshot.sentimentAnalysis.bias}) — ${snapshot.sentimentAnalysis.moodLabel}`
                        : 'UNAVAILABLE'}
                    </span>
                    {snapshot.sentimentAnalysis.contradictsTechnical && (
                      <span className="px-1.5 py-0.5 rounded border border-[#D4AF37]/50 bg-[#D4AF37]/15 text-[#F5D76E] text-[10px]">
                        CONTRADICTS TECHNICAL
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[#A6A6A6]">
                    {snapshot.sentimentAnalysis.supportingReasons[0] || snapshot.sentimentAnalysis.summary}
                  </div>
                </div>
                <span className="font-mono text-[10px] text-[#A6A6A6]">
                  {snapshot.sentimentAnalysis.dataCoverageLabel}
                </span>
              </div>
            )}
            <MarketDataConfluenceCard
              marketIntelligence={snapshot.marketIntelligence}
              symbol={snapshot.symbol}
              timeframe={snapshot.timeframe}
            />
          </div>
        </div>
      )}

      {/* Versioned Signal Ledger */}
      <div className="space-y-4">
        {(() => {
          const validSignals = signals.filter((s): s is TradeSignal => Boolean(s && s.id));
          return (
            <>
              <h2 className="font-display text-base font-semibold text-[#F5D76E]">
                Saved Trade Signals ({validSignals.length})
              </h2>
              {validSignals.length === 0 ? (
                <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-8 text-center text-xs text-[#A6A6A6]">
                  Click &ldquo;Generate AI Trade Setup&rdquo; above to create a verified, versioned trade setup for {symbol}.
                </div>
              ) : (
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                  {validSignals.map((sig) => (
                    <SignalCard
                      key={sig.id}
                      signal={sig}
                      onViewOnChart={onViewSignalOnChart}
                      onEvaluateSignal={onEvaluateSignal}
                      onShareSignal={onShareToVip}
                    />
                  ))}
                </div>
              )}
            </>
          );
        })()}
      </div>
    </div>
  );
}
