import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Calendar,
  Clock,
  Coins,
  Database,
  Globe2,
  Percent,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  EconomicEvent,
  MarketDataBundle,
  MarketDataStatus,
  MarketInstrument,
  Timeframe,
} from '../types/trading';
import LiquidationHeatmapChart from './LiquidationHeatmapChart';

interface NonCryptoMarketDataPanelsProps {
  bundle: MarketDataBundle;
  activeSymbol: string;
  interval: string;
  instruments: MarketInstrument[];
  refreshing: boolean;
  onSymbolChange: (symbol: string) => void;
  onTimeframeChange: (tf: string) => void;
  onRefresh: () => void;
}

function StatusChip({ status, label }: { status: MarketDataStatus; label?: string }) {
  const cls =
    status === 'LIVE'
      ? 'border-[#00D68F]/40 bg-[#0B1C16] text-[#00D68F]'
      : status === 'STALE'
      ? 'border-[#D4AF37]/50 bg-[#1A1710] text-[#F5D76E]'
      : status === 'ESTIMATED'
      ? 'border-[#D4AF37]/70 bg-[#1A1710] text-[#F5D76E]'
      : 'border-[#FF4D5A]/40 bg-[#1F0B0D] text-[#FF4D5A]';

  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono text-[10px] font-semibold ${cls}`}>
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          status === 'LIVE'
            ? 'bg-[#00D68F]'
            : status === 'STALE' || status === 'ESTIMATED'
            ? 'bg-[#D4AF37]'
            : 'bg-[#FF4D5A]'
        }`}
      />
      <span>{label || status}</span>
    </span>
  );
}

function fmtPrice(val: number | null | undefined, sym: string): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  if (sym.includes('JPY')) return val.toFixed(3);
  if (sym === 'XAUUSD' || sym === 'XAGUSD' || sym.startsWith('US') || sym === 'DXY') {
    return val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return val >= 10 ? val.toFixed(2) : val.toFixed(5);
}

export default function NonCryptoMarketDataPanels({
  bundle,
  activeSymbol,
  interval,
  instruments,
  refreshing,
  onSymbolChange,
  onTimeframeChange,
  onRefresh,
}: NonCryptoMarketDataPanelsProps) {
  const [calendarEvents, setCalendarEvents] = useState<EconomicEvent[]>([]);
  const [calendarLoading, setCalendarLoading] = useState(false);

  const extra = bundle.assetExtra;
  const profile = extra?.assetProfile || bundle.assetProfile || 'FOREX';
  const cot = extra?.cotPositioning;
  const fut = extra?.futuresTelemetry;
  const dxy = extra?.dxyQuote;
  const rateDiff = extra?.rateDifferential;
  const strength = extra?.currencyStrength || [];
  const sessions = extra?.forexSessions || [];

  useEffect(() => {
    let active = true;
    setCalendarLoading(true);
    apiFetch<{ events: EconomicEvent[] }>('/api/calendar')
      .then((res) => {
        if (!active) return;
        const sym = bundle.symbol.toUpperCase();
        const relevant = new Set<string>(['USD']);
        if (sym.length === 6 && !sym.startsWith('XAU') && !sym.startsWith('XAG')) {
          relevant.add(sym.slice(0, 3));
          relevant.add(sym.slice(3, 6));
        }
        const filtered = (res.events || []).filter((e) => relevant.has(e.currency.toUpperCase()));
        setCalendarEvents(filtered.slice(0, 8));
      })
      .catch(() => {
        if (active) setCalendarEvents([]);
      })
      .finally(() => {
        if (active) setCalendarLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bundle.symbol]);

  return (
    <div className="space-y-5">
      {/* Top Asset Intelligence Banner */}
      <div className="border border-[#D4AF37]/45 bg-[#120F08] rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-[#D4AF37] text-[#050505] font-mono text-[10px] font-bold">
              {profile} INTELLIGENCE
            </span>
            <span className="font-display text-sm font-bold text-[#F5D76E]">
              {bundle.symbol} · Live Spot, Futures, CFTC COT &amp; Macro Telemetry
            </span>
            <StatusChip status={bundle.overview.meta.status} />
          </div>
          <p className="text-xs text-[#D6D6D6]">
            {bundle.overview.sentimentSummary}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
          <span className="px-2 py-1 rounded border border-[#302719] bg-[#050505] text-[#A6A6A6]">
            Vol Mode:{' '}
            <strong className="text-[#F5D76E]">
              {extra?.volumeTypeLabel === 'FUTURES_VOLUME' ? 'FUTURES + TICK VOLUME' : 'TICK VOLUME'}
            </strong>
          </span>
          <span className="px-2 py-1 rounded border border-[#302719] bg-[#050505] text-[#A6A6A6]">
            OTC L2 Book / Perp Funding: <strong className="text-[#FF4D5A]">UNAVAILABLE</strong>
          </span>
        </div>
      </div>

      {/* A. SPOT OVERVIEW, BID/ASK SPREAD, VOLUME, FUTURES & DXY */}
      <section className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#302719]/70">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#D4AF37]" />
            <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
              A. Live Spot Price, Bid/Ask Spread &amp; Benchmark Feeds ({bundle.symbol})
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`px-2 py-0.5 rounded border font-mono text-[10px] font-semibold ${
                bundle.overview.sentiment === 'BULLISH'
                  ? 'border-[#00D68F]/40 bg-[#0B1C16] text-[#00D68F]'
                  : bundle.overview.sentiment === 'BEARISH'
                  ? 'border-[#FF4D5A]/40 bg-[#1F0B0D] text-[#FF4D5A]'
                  : 'border-[#D4AF37]/60 bg-[#1A1710] text-[#F5D76E]'
              }`}
            >
              BIAS: {bundle.overview.sentiment}
            </span>
            <StatusChip status={bundle.overview.meta.status} />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 font-mono">
          <div className="rounded border border-[#302719] bg-[#050505] p-3">
            <div className="text-[10px] text-[#A6A6A6]">SPOT PRICE &amp; 24H</div>
            <div className="mt-1 text-base font-bold text-[#F5F5F5] tabular-nums">
              {fmtPrice(bundle.overview.price, bundle.symbol)}
            </div>
            <div
              className={`text-[11px] mt-0.5 tabular-nums ${
                (bundle.overview.change24hPct ?? 0) >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
              }`}
            >
              {bundle.overview.change24hPct !== null
                ? `${bundle.overview.change24hPct >= 0 ? '+' : ''}${bundle.overview.change24hPct.toFixed(2)}%`
                : '—'}{' '}
              · L {fmtPrice(extra?.sessionLow ?? bundle.overview.low24h, bundle.symbol)} / H{' '}
              {fmtPrice(extra?.sessionHigh ?? bundle.overview.high24h, bundle.symbol)}
            </div>
          </div>

          <div className="rounded border border-[#302719] bg-[#050505] p-3">
            <div className="text-[10px] text-[#A6A6A6]">BID / ASK &amp; SPREAD</div>
            <div className="mt-1 text-sm font-bold text-[#F5D76E] tabular-nums">
              {fmtPrice(extra?.bid, bundle.symbol)} / {fmtPrice(extra?.ask, bundle.symbol)}
            </div>
            <div className="text-[11px] text-[#A6A6A6] mt-0.5 tabular-nums">
              Spread:{' '}
              <span className="text-[#F5F5F5] font-semibold">
                {extra?.spreadPips !== null && extra?.spreadPips !== undefined ? `${extra.spreadPips} pips` : '—'}
              </span>
            </div>
          </div>

          <div className="rounded border border-[#302719] bg-[#050505] p-3">
            <div className="text-[10px] text-[#A6A6A6]">
              {fut?.available ? `FUTURES (${fut.contractSymbol})` : 'TICK VOLUME (96 BARS)'}
            </div>
            <div className="mt-1 text-sm font-bold text-[#F5F5F5] tabular-nums">
              {fut?.available
                ? `${fut.price !== null ? fmtPrice(fut.price, bundle.symbol) : '—'} · Vol ${fut.volume?.toLocaleString() ?? '—'}`
                : extra?.intradayVolume?.toLocaleString() ?? 'UNAVAILABLE'}
            </div>
            <div className="text-[10px] text-[#A6A6A6] mt-0.5">
              {fut?.available
                ? `Tick Vol: ${extra?.intradayVolume?.toLocaleString() ?? '—'} (${interval})`
                : 'Spot feed tick activity only'}
            </div>
          </div>

          <div className="rounded border border-[#302719] bg-[#050505] p-3">
            <div className="text-[10px] text-[#A6A6A6]">DXY DOLLAR INDEX</div>
            <div className="mt-1 text-base font-bold text-[#F5F5F5] tabular-nums">
              {dxy?.price ? dxy.price.toFixed(2) : 'UNAVAILABLE'}
            </div>
            <div
              className={`text-[11px] mt-0.5 tabular-nums ${
                (dxy?.change24hPct ?? 0) >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
              }`}
            >
              {dxy?.price && dxy.change24hPct !== null
                ? `${dxy.change24hPct >= 0 ? '+' : ''}${dxy.change24hPct.toFixed(2)}% (Inverse USD driver)`
                : dxy?.price
                ? 'Live DXY index feed'
                : 'Feed unavailable'}
            </div>
          </div>

          <div className="rounded border border-[#302719] bg-[#050505] p-3 col-span-2 sm:col-span-1">
            <div className="text-[10px] text-[#A6A6A6]">CFTC COT OI &amp; SPECS</div>
            <div className="mt-1 text-sm font-bold text-[#F5D76E] tabular-nums">
              {cot?.available ? `${cot.openInterestContracts?.toLocaleString() ?? '—'} cts` : 'UNAVAILABLE'}
            </div>
            <div className="text-[10px] text-[#A6A6A6] mt-0.5">
              {cot?.available
                ? `Specs ${cot.netLongPct ?? '—'}%L (${cot.reportDate})`
                : 'No CFTC filing for symbol'}
            </div>
          </div>
        </div>

        {/* Confirmations vs Conflicts & Data Honesty */}
        <div className="rounded border border-[#302719] bg-[#050505] p-3 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div>
            <div className="font-mono text-[10px] text-[#00D68F] font-semibold mb-1">
              CONFIRMING MARKET DRIVERS
            </div>
            {bundle.aiContext.confirmations.length > 0 ? (
              <ul className="space-y-1 text-[#F5F5F5]">
                {bundle.aiContext.confirmations.map((c, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <TrendingUp className="w-3.5 h-3.5 text-[#00D68F] shrink-0 mt-0.5" />
                    <span>{c}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="text-[#A6A6A6]">Balanced macro flow across live feeds right now.</div>
            )}
          </div>
          <div>
            <div className="font-mono text-[10px] text-[#F5D76E] font-semibold mb-1">
              CONFLICTS &amp; DATA LIMITATIONS (DISCLOSED HONESTLY)
            </div>
            <ul className="space-y-1 text-[#A6A6A6]">
              {bundle.aiContext.conflicts.map((c, idx) => (
                <li key={`cf-${idx}`} className="flex items-start gap-1.5 text-[#F5D76E]">
                  <TrendingDown className="w-3.5 h-3.5 text-[#FF4D5A] shrink-0 mt-0.5" />
                  <span>{c}</span>
                </li>
              ))}
              {bundle.aiContext.limitations.map((l, idx) => (
                <li key={`lim-${idx}`} className="text-[11px] text-[#A6A6A6]">
                  • {l}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* B. COMEX / CME FUTURES & CFTC COT + POLICY RATE DIFFERENTIAL */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <section className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#302719]/70">
            <div className="flex items-center gap-2">
              <Coins className="w-4 h-4 text-[#D4AF37]" />
              <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
                B. CFTC COT Institutional Positioning &amp; {profile === 'METALS' ? 'COMEX' : 'CME'} Futures
              </h2>
            </div>
            <StatusChip
              status={cot?.available ? 'STALE' : 'UNAVAILABLE'}
              label={cot?.available ? 'WEEKLY CFTC FILING' : 'UNAVAILABLE'}
            />
          </div>

          {fut?.available && (
            <div className="rounded border border-[#302719] bg-[#050505] p-3 grid grid-cols-3 gap-2 font-mono text-xs">
              <div>
                <div className="text-[10px] text-[#A6A6A6]">FUTURES CONTRACT</div>
                <div className="font-bold text-[#F5D76E] mt-0.5">{fut.contractSymbol}</div>
                <div className="text-[10px] text-[#A6A6A6] truncate">{fut.label}</div>
              </div>
              <div>
                <div className="text-[10px] text-[#A6A6A6]">FUTURES LAST / VOL</div>
                <div className="font-bold text-[#F5F5F5] mt-0.5 tabular-nums">
                  {fut.price !== null ? fmtPrice(fut.price, bundle.symbol) : '—'}
                </div>
                <div className="text-[10px] text-[#A6A6A6] tabular-nums">
                  Vol: {fut.volume?.toLocaleString() ?? '—'} cts
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[#A6A6A6]">EXCHANGE / FEED</div>
                <div className="text-[11px] text-[#F5F5F5] mt-0.5 truncate">
                  {fut.exchangeName}
                </div>
                <div className="text-[10px] text-[#A6A6A6] tabular-nums">
                  {new Date(fut.timestamp).toLocaleTimeString()}
                </div>
              </div>
            </div>
          )}

          {cot?.available ? (
            <div className="space-y-3 font-mono text-xs">
              <div className="rounded border border-[#D4AF37]/30 bg-[#1A1710] px-3 py-2 text-[11px] text-[#F5D76E]">
                <strong>Publication Lag Notice:</strong> {cot.delayDisclosure} (Report Date: <strong>{cot.reportDate}</strong> · Open Interest:{' '}
                <strong>{cot.openInterestContracts?.toLocaleString() ?? '—'}</strong> contracts)
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded border border-[#302719] bg-[#050505] p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-[#A6A6A6]">NON-COMMERCIAL (FUNDS / SPECS)</span>
                    <span
                      className={`text-[10px] font-bold ${
                        (cot.nonCommercialNet ?? 0) >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                      }`}
                    >
                      Net {(cot.nonCommercialNet ?? 0) >= 0 ? '+' : ''}
                      {cot.nonCommercialNet?.toLocaleString() ?? '—'}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs tabular-nums">
                    <span className="text-[#00D68F]">Long {cot.nonCommercialLong?.toLocaleString()} ({cot.netLongPct}%)</span>
                    <span className="text-[#FF4D5A]">Short {cot.nonCommercialShort?.toLocaleString()} ({cot.netShortPct}%)</span>
                  </div>
                  <div className="h-2 rounded overflow-hidden bg-[#FF4D5A]/70 flex">
                    <div className="h-full bg-[#00D68F]" style={{ width: `${Math.min(100, Math.max(0, cot.netLongPct ?? 50))}%` }} />
                  </div>
                </div>

                <div className="rounded border border-[#302719] bg-[#050505] p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-[#A6A6A6]">COMMERCIAL HEDGERS</span>
                    <span
                      className={`text-[10px] font-bold ${
                        (cot.commercialNet ?? 0) >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                      }`}
                    >
                      Net {(cot.commercialNet ?? 0) >= 0 ? '+' : ''}
                      {cot.commercialNet?.toLocaleString() ?? '—'}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs tabular-nums">
                    <span className="text-[#00D68F]">Long {cot.commercialLong?.toLocaleString() ?? '—'}</span>
                    <span className="text-[#FF4D5A]">Short {cot.commercialShort?.toLocaleString() ?? '—'}</span>
                  </div>
                  <div className="text-[10px] text-[#A6A6A6]">
                    {cot.marketName} · {cot.source}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded border border-[#302719] bg-[#050505] p-4 flex items-center gap-2.5 text-xs text-[#A6A6A6]">
              <AlertTriangle className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>{cot?.reason || 'CFTC COT report unavailable for this cross pair or symbol.'}</span>
            </div>
          )}
        </section>

        {/* Policy Rate Carry + Honest OTC Unavailable Disclosures */}
        <section className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#302719]/70">
            <div className="flex items-center gap-2">
              <Percent className="w-4 h-4 text-[#D4AF37]" />
              <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
                C. Central Bank Rate Differential &amp; OTC Structure Notice
              </h2>
            </div>
            <StatusChip
              status={rateDiff ? 'ESTIMATED' : 'UNAVAILABLE'}
              label={rateDiff ? 'POLICY RATE CARRY' : 'SPOT ASSET'}
            />
          </div>

          {rateDiff ? (
            <div className="rounded border border-[#302719] bg-[#050505] p-3 space-y-2 font-mono text-xs">
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <div className="text-[10px] text-[#A6A6A6]">{rateDiff.baseCurrency} POLICY RATE</div>
                  <div className="text-base font-bold text-[#F5F5F5] mt-0.5">
                    {rateDiff.baseRatePct !== null ? `${rateDiff.baseRatePct.toFixed(2)}%` : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#A6A6A6]">{rateDiff.quoteCurrency} POLICY RATE</div>
                  <div className="text-base font-bold text-[#F5F5F5] mt-0.5">
                    {rateDiff.quoteRatePct !== null ? `${rateDiff.quoteRatePct.toFixed(2)}%` : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#A6A6A6]">CARRY DIFFERENTIAL</div>
                  <div
                    className={`text-base font-bold mt-0.5 ${
                      (rateDiff.differentialPct ?? 0) >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                    }`}
                  >
                    {rateDiff.differentialPct !== null
                      ? `${rateDiff.differentialPct >= 0 ? '+' : ''}${rateDiff.differentialPct.toFixed(2)}%`
                      : '—'}
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-[#F5D76E] pt-1 border-t border-[#302719]/60">
                {rateDiff.note} · Bias: <strong>{rateDiff.carryBias}</strong>
              </div>
            </div>
          ) : (
            <div className="rounded border border-[#302719] bg-[#050505] p-3 text-xs text-[#A6A6A6]">
              Perpetual 8-hour funding rates do not apply to OTC {profile}. Gold/Silver &amp; Indices carry overnight broker swap financing instead of centralized perp funding.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-mono">
            <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
              <div className="text-[#FF4D5A] font-semibold text-[10px]">OTC ORDER BOOK DEPTH</div>
              <div className="text-[#A6A6A6] mt-1">
                Centralized L2 depth &amp; $1M slippage unavailable in OTC FX/Metals; live Bid/Ask spread shown above.
              </div>
            </div>
            <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
              <div className="text-[#FF4D5A] font-semibold text-[10px]">AGGRESSOR CVD</div>
              <div className="text-[#A6A6A6] mt-1">
                No global taker buy/sell tape for OTC spot. Using {extra?.volumeTypeLabel === 'FUTURES_VOLUME' ? 'COMEX/CME Volume + Tick Vol' : 'Tick Volume'}.
              </div>
            </div>
            <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
              <div className="text-[#FF4D5A] font-semibold text-[10px]">FORCE LIQUIDATIONS</div>
              <div className="text-[#A6A6A6] mt-1">
                No exchange liquidation stream for OTC spot. See Estimated Stop / Liquidity Clusters below.
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* D. 8-CURRENCY STRENGTH MATRIX & FOREX SESSIONS CLOCK */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <section className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#302719]/70">
            <div className="flex items-center gap-2">
              <Globe2 className="w-4 h-4 text-[#D4AF37]" />
              <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
                D. G10 8-Currency Strength Matrix (USD · EUR · GBP · JPY · CHF · AUD · NZD · CAD)
              </h2>
            </div>
            <StatusChip status={strength.length > 0 ? 'LIVE' : 'UNAVAILABLE'} />
          </div>

          {strength.length === 0 ? (
            <div className="rounded border border-[#302719] bg-[#050505] p-4 text-xs text-[#A6A6A6]">
              8-currency relative strength matrix computes across G10 FX crosses when Forex/Metals quotes load.
            </div>
          ) : (
            <div className="space-y-2 font-mono text-xs">
              {strength.map((c, idx) => (
                <div
                  key={c.currency}
                  className="rounded border border-[#302719] bg-[#050505] px-3 py-2 flex items-center gap-3"
                >
                  <span className="w-5 text-[10px] text-[#A6A6A6]">#{idx + 1}</span>
                  <span className="w-10 font-bold text-[#F5D76E]">{c.currency}</span>
                  <div className="flex-1 h-2 rounded bg-[#141414] overflow-hidden">
                    <div
                      className={`h-full ${
                        c.bias === 'STRONG'
                          ? 'bg-[#00D68F]'
                          : c.bias === 'WEAK'
                          ? 'bg-[#FF4D5A]'
                          : 'bg-[#D4AF37]'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(8, c.score))}%` }}
                    />
                  </div>
                  <span className="w-12 text-right tabular-nums text-[#F5F5F5]">{c.score}</span>
                  <span
                    className={`w-16 text-right tabular-nums text-[11px] ${
                      c.change24hPct >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                    }`}
                  >
                    {c.change24hPct >= 0 ? '+' : ''}
                    {c.change24hPct.toFixed(2)}%
                  </span>
                  <span
                    className={`w-16 text-right text-[10px] font-bold ${
                      c.bias === 'STRONG'
                        ? 'text-[#00D68F]'
                        : c.bias === 'WEAK'
                        ? 'text-[#FF4D5A]'
                        : 'text-[#F5D76E]'
                    }`}
                  >
                    {c.bias}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#302719]/70">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#D4AF37]" />
              <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
                E. Forex Sessions &amp; Economic Calendar ({bundle.symbol})
              </h2>
            </div>
            <StatusChip status="LIVE" label="UTC / PKT CLOCK" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-xs">
            {sessions.map((s) => (
              <div
                key={s.id}
                className={`rounded border p-2.5 ${
                  s.status === 'OPEN' ? 'border-[#00D68F]/40 bg-[#0B1C16]/40' : 'border-[#302719] bg-[#050505]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#F5F5F5] text-[11px]">{s.name}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                      s.status === 'OPEN' ? 'bg-[#00D68F]/20 text-[#00D68F]' : 'bg-[#1A1A1A] text-[#A6A6A6]'
                    }`}
                  >
                    {s.status}
                  </span>
                </div>
                <div className="text-[10px] text-[#A6A6A6] mt-1">{s.utcWindow}</div>
                <div className="text-[10px] text-[#D4AF37]">{s.pktWindow}</div>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-[#302719]/70 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-mono">
              <span className="text-[#F5D76E] font-semibold flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#D4AF37]" />
                UPCOMING MACRO CALENDAR ({bundle.symbol} CURRENCIES)
              </span>
              <span className="text-[#A6A6A6]">{calendarLoading ? 'Loading...' : `${calendarEvents.length} events`}</span>
            </div>
            {calendarEvents.length === 0 ? (
              <div className="rounded border border-[#302719] bg-[#050505] p-2.5 text-xs text-[#A6A6A6]">
                No upcoming currency-specific macro releases returned right now.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-48 overflow-y-auto font-mono text-[11px]">
                {calendarEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded border border-[#302719] bg-[#050505] px-2.5 py-1.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <span
                        className={`inline-block px-1.5 py-0.2 rounded text-[9px] font-bold mr-1.5 ${
                          ev.impact === 'HIGH'
                            ? 'bg-[#FF4D5A]/20 text-[#FF4D5A]'
                            : ev.impact === 'MEDIUM'
                            ? 'bg-[#D4AF37]/20 text-[#F5D76E]'
                            : 'bg-[#1A1A1A] text-[#A6A6A6]'
                        }`}
                      >
                        {ev.currency} · {ev.impact}
                      </span>
                      <span className="text-[#F5F5F5] truncate">{ev.title}</span>
                    </div>
                    <span className="text-[10px] text-[#A6A6A6] shrink-0">
                      {new Date(ev.dateIso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* F. ESTIMATED STOP / LIQUIDITY HEATMAP & CLUSTERS */}
      <div className="space-y-5">
        <LiquidationHeatmapChart
          bundle={bundle}
          activeSymbol={activeSymbol}
          interval={interval}
          exchangeFilter="ALL"
          instruments={instruments}
          refreshing={refreshing}
          onSymbolChange={onSymbolChange}
          onTimeframeChange={(tf: string) => onTimeframeChange(tf)}
          onExchangeChange={() => undefined}
          onRefresh={onRefresh}
        />

        <section className="border border-[#D4AF37]/40 bg-[#0D0D0D] rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#302719]/70">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#F5D76E]" />
              <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
                F. Estimated Stop &amp; Liquidity Sweep Clusters ({bundle.symbol})
              </h2>
            </div>
            <StatusChip status="ESTIMATED" label="ESTIMATED STOP CLUSTERS" />
          </div>

          <div className="rounded border border-[#D4AF37]/40 bg-[#1A1710] px-3 py-2 text-[11px] text-[#F5D76E]">
            <strong>Analytical Notice:</strong> {bundle.estimatedLiquidationZones.assumptions}
          </div>

          {bundle.estimatedLiquidationZones.zones.length === 0 ? (
            <div className="rounded border border-[#302719] bg-[#050505] p-3 text-xs text-[#A6A6A6]">
              Insufficient candle history to map ATR/swing stop sweep pools.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 font-mono text-xs">
              {bundle.estimatedLiquidationZones.zones.map((z, idx) => {
                const isShort = z.side === 'SHORT_LIQ_ABOVE';
                return (
                  <div
                    key={`${z.leverageTier}-${idx}`}
                    className={`rounded border px-3 py-2 flex items-center justify-between gap-2 ${
                      isShort
                        ? 'border-[#00D68F]/25 bg-[#0B1C16]/50'
                        : 'border-[#FF4D5A]/25 bg-[#1F0B0D]/50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            isShort ? 'bg-[#00D68F]/20 text-[#00D68F]' : 'bg-[#FF4D5A]/20 text-[#FF4D5A]'
                          }`}
                        >
                          {isShort ? 'BSL ABOVE' : 'SSL BELOW'}
                        </span>
                        <span className="text-[#F5F5F5] font-semibold tabular-nums">
                          {fmtPrice(z.price, bundle.symbol)}
                        </span>
                        <span className="text-[10px] text-[#A6A6A6]">
                          ({z.distancePct >= 0 ? '+' : ''}
                          {z.distancePct}%)
                        </span>
                      </div>
                      <div className="text-[10px] text-[#A6A6A6] mt-1 truncate">{z.rationale}</div>
                    </div>
                    <span className="text-[11px] text-[#F5D76E] shrink-0">Score {z.intensityScore}</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Bottom Data Sources Matrix */}
      <div className="rounded border border-[#302719] bg-[#0D0D0D] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[#A6A6A6]">
        <span className="flex items-center gap-1.5">
          <Database className="w-3.5 h-3.5 text-[#D4AF37]" />
          Coverage: {bundle.aiContext.coverage?.summary || `${profile} Spot + Futures + COT`}
        </span>
        <span>Updated {new Date(bundle.overview.meta.timestamp).toLocaleTimeString()}</span>
      </div>
    </div>
  );
}
