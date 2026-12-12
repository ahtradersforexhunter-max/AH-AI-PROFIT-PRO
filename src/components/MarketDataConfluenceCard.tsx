import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import type { MarketDataAiContext, MarketDataMetricFact } from '../types/trading';

interface MarketDataConfluenceCardProps {
  marketIntelligence?: MarketDataAiContext | null;
  symbol: string;
  timeframe: string;
  compact?: boolean;
}

function verdictBadgeClass(verdict: string): string {
  if (verdict === 'BULLISH') return 'border-[#00D68F]/50 bg-[#0B1C16] text-[#00D68F]';
  if (verdict === 'BEARISH') return 'border-[#FF4D5A]/50 bg-[#1F0B0D] text-[#FF4D5A]';
  if (verdict === 'MIXED' || verdict === 'CONFLICTED') return 'border-[#D4AF37]/60 bg-[#1A1710] text-[#F5D76E]';
  if (verdict === 'UNAVAILABLE') return 'border-[#302719] bg-[#050505] text-[#A6A6A6]';
  return 'border-[#D4AF37]/40 bg-[#1A1710] text-[#F5D76E]';
}

function effectBadgeClass(effect: string): string {
  if (effect === 'CONFIRMS') return 'border-[#00D68F]/50 bg-[#0B1C16] text-[#00D68F]';
  if (effect === 'CONTRADICTS') return 'border-[#FF4D5A]/50 bg-[#1F0B0D] text-[#FF4D5A]';
  if (effect === 'WEAKENS') return 'border-[#D4AF37]/60 bg-[#1A1710] text-[#F5D76E]';
  return 'border-[#302719] bg-[#050505] text-[#A6A6A6]';
}

function actionBadgeClass(action: string): string {
  if (action === 'ACCEPT') return 'border-[#00D68F]/50 bg-[#00D68F]/15 text-[#00D68F]';
  if (action === 'REJECT') return 'border-[#FF4D5A]/50 bg-[#FF4D5A]/15 text-[#FF4D5A]';
  return 'border-[#D4AF37]/60 bg-[#D4AF37]/15 text-[#F5D76E]';
}

function factTypeBadge(factType: MarketDataMetricFact['factType']): { label: string; cls: string } {
  if (factType === 'CONFIRMED_FACT') {
    return { label: 'LIVE FACT', cls: 'border-[#00D68F]/40 bg-[#0B1C16] text-[#00D68F]' };
  }
  if (factType === 'ESTIMATED') {
    return { label: 'ESTIMATED', cls: 'border-[#D4AF37]/60 bg-[#1A1710] text-[#F5D76E]' };
  }
  if (factType === 'ANALYTICAL') {
    return { label: 'ANALYTICAL', cls: 'border-[#38BDF8]/40 bg-[#050505] text-[#38BDF8]' };
  }
  return { label: 'UNAVAILABLE', cls: 'border-[#FF4D5A]/40 bg-[#1F0B0D] text-[#FF4D5A]' };
}

function formatUpdatedTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export default function MarketDataConfluenceCard({
  marketIntelligence,
  symbol,
  timeframe,
  compact = false,
}: MarketDataConfluenceCardProps) {
  const [expandedDetails, setExpandedDetails] = useState(!compact);

  if (!marketIntelligence) {
    return (
      <div className="rounded-lg border border-[#302719] bg-[#111111] p-3 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[10px] font-mono font-semibold text-[#F5D76E]">
            <Database className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>MARKET DATA CONFLUENCE</span>
          </div>
          <span className="px-1.5 py-0.5 rounded border border-[#302719] bg-[#050505] text-[9px] font-mono text-[#A6A6A6]">
            LOADING
          </span>
        </div>
        <p className="text-[11px] text-[#A6A6A6]">
          Scanning live market feeds, liquidity, positioning &amp; macro flow for {symbol} ({timeframe})...
        </p>
      </div>
    );
  }

  const md = marketIntelligence;
  const isNonCrypto = Boolean(md.assetProfile && md.assetProfile !== 'CRYPTO');
  const verdict = md.verdictLabel || (md.sentiment === 'CONFLICTED' ? 'MIXED' : md.sentiment);
  const assessment = md.entryAssessment;
  const bullList = md.bullishConfirmations || [];
  const bearList = md.bearishConfirmations || [];
  const metricFacts = md.metricFacts || [];
  const freshness = md.freshness;

  return (
    <section className="rounded-lg border border-[#D4AF37]/40 bg-[#111111] p-3 space-y-2.5">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#302719]">
        <div className="flex items-center gap-1.5 min-w-0">
          <Database className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
          <h3 className="font-mono text-[11px] font-bold tracking-wide text-[#F5D76E] truncate">
            MARKET DATA CONFLUENCE ({symbol} · {timeframe})
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[9px]">
          {md.assetProfile && (
            <span className="px-1.5 py-0.5 rounded border border-[#D4AF37]/35 bg-[#1A1710] text-[#F5D76E] font-semibold">
              {md.assetProfile}
            </span>
          )}
          <span className={`px-1.5 py-0.5 rounded border font-bold ${verdictBadgeClass(verdict)}`}>
            {verdict}
          </span>
          <span
            className={`px-1.5 py-0.5 rounded border font-semibold ${
              (freshness?.status || md.status) === 'LIVE'
                ? 'border-[#00D68F]/40 bg-[#0B1C16] text-[#00D68F]'
                : (freshness?.status || md.status) === 'STALE'
                ? 'border-[#D4AF37]/50 bg-[#1A1710] text-[#F5D76E]'
                : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
            }`}
          >
            {freshness?.status || md.status}
          </span>
        </div>
      </div>

      {/* Coverage & Freshness Line */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[#A6A6A6]">
        <span>
          {md.coverage?.summary ||
            (md.available
              ? isNonCrypto
                ? 'Live Spot + COMEX/CME Futures + CFTC COT + DXY'
                : 'Multi-exchange crypto derivatives'
              : 'Market data unavailable')}
        </span>
        <span>Updated {formatUpdatedTime(freshness?.updatedAt || md.timestamp)}</span>
      </div>

      {/* Unavailable / Non-Crypto Honest Banner */}
      {!md.available ? (
        <div className="rounded border border-[#302719] bg-[#050505] p-2.5 flex items-start gap-2 text-[11px]">
          <AlertTriangle className="w-3.5 h-3.5 text-[#D4AF37] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-mono text-[10px] font-semibold text-[#F5D76E]">
              MARKET DATA UNAVAILABLE — TA / PRICE ACTION ONLY
            </div>
            <p className="text-[#A6A6A6] leading-snug">
              {md.sentimentReason} No unavailable or stale derivatives metrics were counted as confirmations.
            </p>
          </div>
        </div>
      ) : (
        <>
          {/* Entry Impact & Action Validation */}
          {assessment && (
            <div className="rounded border border-[#302719] bg-[#050505] p-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-[10px] font-mono font-semibold text-[#F5D76E]">
                  HOW MARKET DATA AFFECTS ENTRY
                </span>
                <div className="flex items-center gap-1.5 font-mono text-[9px]">
                  <span className={`px-1.5 py-0.5 rounded border font-bold ${effectBadgeClass(assessment.effectOnSetup)}`}>
                    {assessment.effectOnSetup}
                  </span>
                  <span className={`px-1.5 py-0.5 rounded border font-bold ${actionBadgeClass(assessment.actionRecommendation)}`}>
                    {assessment.actionRecommendation}
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-[#F5F5F5] leading-snug">{assessment.explanation}</p>

              <div className={`grid gap-2 text-[10px] ${compact ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2'}`}>
                <div className="rounded border border-[#00D68F]/25 bg-[#0B1C16]/40 p-2 space-y-1">
                  <div className="font-mono font-semibold text-[#00D68F] flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>SUPPORTING INDICATORS ({assessment.supportingIndicators.length})</span>
                  </div>
                  {assessment.supportingIndicators.length > 0 ? (
                    assessment.supportingIndicators.map((item, i) => (
                      <div key={i} className="text-[#F5F5F5] leading-snug">
                        • {item}
                      </div>
                    ))
                  ) : (
                    <div className="text-[#A6A6A6]">None confirmed for proposed side.</div>
                  )}
                </div>

                <div className="rounded border border-[#FF4D5A]/25 bg-[#1F0B0D]/40 p-2 space-y-1">
                  <div className="font-mono font-semibold text-[#FF4D5A] flex items-center gap-1">
                    <XCircle className="w-3 h-3" />
                    <span>OPPOSING INDICATORS ({assessment.opposingIndicators.length})</span>
                  </div>
                  {assessment.opposingIndicators.length > 0 ? (
                    assessment.opposingIndicators.map((item, i) => (
                      <div key={i} className="text-[#F5F5F5] leading-snug">
                        • {item}
                      </div>
                    ))
                  ) : (
                    <div className="text-[#A6A6A6]">No opposing market-data signals.</div>
                  )}
                </div>
              </div>

              <div className="rounded border border-[#D4AF37]/30 bg-[#1A1710] px-2.5 py-1.5 text-[10px] leading-snug">
                <span className="font-mono font-semibold text-[#F5D76E]">ADDITIONAL CONFIRMATION: </span>
                <span className="text-[#F5F5F5]">{assessment.requiredConfirmation}</span>
              </div>
            </div>
          )}

          {/* Bullish / Bearish Confirmations + Conflicts */}
          <div className={`grid gap-2 text-[10px] ${compact ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2'}`}>
            <div className="rounded border border-[#302719] bg-[#050505] p-2 space-y-1">
              <div className="font-mono font-semibold text-[#00D68F] flex items-center gap-1">
                <TrendingUp className="w-3 h-3" />
                <span>BULLISH CONFIRMATIONS ({bullList.length})</span>
              </div>
              {bullList.length > 0 ? (
                bullList.map((b, i) => (
                  <div key={i} className="text-[#F5F5F5] leading-snug">
                    • {b}
                  </div>
                ))
              ) : (
                <div className="text-[#A6A6A6]">No live bullish confirmation.</div>
              )}
            </div>

            <div className="rounded border border-[#302719] bg-[#050505] p-2 space-y-1">
              <div className="font-mono font-semibold text-[#FF4D5A] flex items-center gap-1">
                <TrendingDown className="w-3 h-3" />
                <span>BEARISH CONFIRMATIONS ({bearList.length})</span>
              </div>
              {bearList.length > 0 ? (
                bearList.map((b, i) => (
                  <div key={i} className="text-[#F5F5F5] leading-snug">
                    • {b}
                  </div>
                ))
              ) : (
                <div className="text-[#A6A6A6]">No live bearish confirmation.</div>
              )}
            </div>
          </div>

          {(md.conflicts.length > 0 || md.limitations.length > 0) && (
            <div className="rounded border border-[#302719] bg-[#050505] p-2 space-y-1 text-[10px]">
              {md.conflicts.length > 0 && (
                <div>
                  <span className="font-mono font-semibold text-[#F5D76E]">CONFLICTING SIGNALS: </span>
                  <span className="text-[#F5F5F5]">{md.conflicts.join(' · ')}</span>
                </div>
              )}
              {md.limitations.length > 0 && (
                <div className="text-[#A6A6A6]">
                  <span className="font-mono font-semibold">STALE / UNAVAILABLE (EXCLUDED): </span>
                  {md.limitations.join(' · ')}
                </div>
              )}
            </div>
          )}

          {/* Collapsible Deep Breakdown for Compact Panel, Always Open on Full Analysis */}
          {compact && (
            <button
              type="button"
              onClick={() => setExpandedDetails((v) => !v)}
              className="w-full h-7 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[10px] font-mono text-[#F5D76E] flex items-center justify-center gap-1 cursor-pointer"
            >
              <span>{expandedDetails ? 'Hide Detailed Metrics & 8-Point Evidence' : 'Show Detailed Metrics & 8-Point Evidence'}</span>
              {expandedDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}

          {expandedDetails && (
            <div className="space-y-2.5">
              {/* Relevant Normalized Metrics & Fact Classification */}
              {metricFacts.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-mono font-semibold text-[#A6A6A6]">
                    RELEVANT MARKET DATA FINDINGS (FACT VS ESTIMATED)
                  </div>
                  <div className={`grid gap-1.5 ${compact ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2'}`}>
                    {metricFacts.map((mf) => {
                      const badge = factTypeBadge(mf.factType);
                      return (
                        <div
                          key={mf.key}
                          className="rounded border border-[#302719] bg-[#050505] px-2.5 py-1.5 text-[10px] space-y-0.5"
                        >
                          <div className="flex items-center justify-between gap-2 font-mono">
                            <span className="font-semibold text-[#F5D76E]">{mf.label}</span>
                            <span className={`px-1 py-0.2 rounded border text-[8px] font-bold ${badge.cls}`}>
                              {badge.label}
                            </span>
                          </div>
                          <div className="text-[#F5F5F5] font-mono leading-snug">{mf.valueText}</div>
                          <div className="text-[9px] text-[#A6A6A6] truncate">Source: {mf.source}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Exchange / COT Positioning Highlight */}
              {md.exchangePositioningNote && (
                <div className="rounded border border-[#302719] bg-[#050505] px-2.5 py-1.5 text-[10px] text-[#A6A6A6]">
                  <span className="font-mono font-semibold text-[#F5D76E]">
                    {isNonCrypto ? 'INSTITUTIONAL / COT POSITIONING: ' : 'EXCHANGE POSITIONING: '}
                  </span>
                  <span className="text-[#F5F5F5]">{md.exchangePositioningNote}</span>
                </div>
              )}

              {/* Liquidation Heatmap Analytical Summary */}
              {md.liquidationMap && (
                <div className="rounded border border-[#D4AF37]/30 bg-[#1A1710] px-2.5 py-1.5 text-[10px] space-y-0.5">
                  <div className="flex items-center gap-1 font-mono font-semibold text-[#F5D76E]">
                    <ShieldAlert className="w-3 h-3 text-[#D4AF37]" />
                    <span>
                      {isNonCrypto ? 'ESTIMATED STOP / LIQUIDITY CLUSTERS' : 'ESTIMATED LIQUIDATION HEATMAP'} (
                      {md.liquidationMap.asymmetry.replace(/_/g, ' ')})
                    </span>
                  </div>
                  <div className="text-[#F5F5F5] leading-snug">{md.liquidationMap.note}</div>
                </div>
              )}

              {/* 8-Point Entry Evidence Summary */}
              {assessment && (
                <div className="rounded border border-[#302719] bg-[#050505] p-2.5 space-y-1.5">
                  <div className="text-[10px] font-mono font-semibold text-[#F5D76E]">
                    ENTRY EVIDENCE SUMMARY
                  </div>
                  <div className="grid grid-cols-1 gap-1 text-[10px] font-mono">
                    {[
                      ['1. Technical Analysis Verdict', assessment.evidenceSummary.technicalAnalysisVerdict],
                      ['2. Market Data Verdict', assessment.evidenceSummary.marketDataVerdict],
                      ['3. Liquidity / Spread Conditions', assessment.evidenceSummary.liquidityConditions],
                      [
                        isNonCrypto ? '4. Futures & CFTC COT Open Interest' : '4. Open Interest Confirmation',
                        assessment.evidenceSummary.openInterestConfirmation,
                      ],
                      [
                        isNonCrypto ? '5. Policy Rate Diff & DXY' : '5. Funding & Positioning',
                        assessment.evidenceSummary.fundingAndPositioning,
                      ],
                      [
                        isNonCrypto ? '6. Stop / Liquidity Clusters' : '6. Liquidation Pressure',
                        assessment.evidenceSummary.liquidationPressure,
                      ],
                      [
                        isNonCrypto ? '7. Tick / Futures Volume' : '7. Order Book / CVD Confirmation',
                        assessment.evidenceSummary.orderBookAndCvdConfirmation,
                      ],
                      ['8. Final Entry Validation', assessment.evidenceSummary.finalEntryValidation],
                    ].map(([label, val]) => (
                      <div
                        key={label}
                        className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 border-b border-[#302719]/50 pb-1 last:border-b-0 last:pb-0"
                      >
                        <span className="text-[#A6A6A6] shrink-0">{label}:</span>
                        <span className="text-[#F5F5F5] sm:text-right">{val}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
