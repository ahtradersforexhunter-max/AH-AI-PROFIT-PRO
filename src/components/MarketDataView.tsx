import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownUp,
  BarChart3,
  Clock,
  Database,
  Flame,
  Layers,
  Percent,
  RefreshCw,
  Scale,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  MarketDataBundle,
  MarketDataMeta,
  MarketDataStatus,
  MarketInstrument,
  Timeframe,
} from '../types/trading';
import LiquidationHeatmapChart from './LiquidationHeatmapChart';
import NonCryptoMarketDataPanels from './NonCryptoMarketDataPanels';

interface MarketDataViewProps {
  instruments: MarketInstrument[];
  selectedSymbol: string;
  selectedTimeframe: Timeframe;
  onSymbolChange: (symbol: string) => void;
  onTimeframeChange: (tf: Timeframe) => void;
}

type MarketDataSectionTab =
  | 'all'
  | 'overview'
  | 'oi'
  | 'liquidity'
  | 'funding'
  | 'longshort'
  | 'liquidations'
  | 'volume'
  | 'comparison';

const INTERVAL_OPTIONS = ['5m', '15m', '30m', '1H', '4H', '1D'] as const;

function formatUsdCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'DATA UNAVAILABLE';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

function formatPrice(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (value >= 1000) return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (value >= 1) return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  return value.toFixed(6);
}

function formatFundingPct(rate: number | null | undefined): string {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return 'DATA UNAVAILABLE';
  const pct = rate * 100;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(4)}%`;
}

function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function StatusBadge({ status, label }: { status: MarketDataStatus; label?: string }) {
  const cls =
    status === 'LIVE'
      ? 'border-[#00D68F]/40 bg-[#0B1C16] text-[#00D68F]'
      : status === 'STALE'
      ? 'border-[#D4AF37]/50 bg-[#1A1710] text-[#F5D76E]'
      : status === 'ESTIMATED'
      ? 'border-[#D4AF37]/70 bg-[#1A1710] text-[#F5D76E]'
      : 'border-[#FF4D5A]/40 bg-[#1F0B0D] text-[#FF4D5A]';

  const text =
    label ||
    (status === 'LIVE'
      ? 'LIVE'
      : status === 'STALE'
      ? 'STALE DATA'
      : status === 'ESTIMATED'
      ? 'ESTIMATED'
      : 'DATA UNAVAILABLE');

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
      <span>{text}</span>
    </span>
  );
}

function SectionMetaFooter({ meta }: { meta: MarketDataMeta }) {
  return (
    <div className="mt-3 pt-2.5 border-t border-[#302719]/60 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[#A6A6A6]">
      <span>Source: {meta.source}</span>
      <span>
        Updated: {formatTimestamp(meta.timestamp)}
        {meta.ageSec !== null && meta.ageSec !== undefined ? ` (${Math.round(meta.ageSec)}s ago)` : ''}
      </span>
    </div>
  );
}

function UnavailableBanner({ reason, status = 'UNAVAILABLE' }: { reason?: string; status?: MarketDataStatus }) {
  return (
    <div className="rounded border border-[#302719] bg-[#050505] p-4 flex items-center gap-3 text-xs">
      <AlertTriangle className={`w-4 h-4 shrink-0 ${status === 'STALE' ? 'text-[#F5D76E]' : 'text-[#FF4D5A]'}`} />
      <div>
        <div className="font-mono font-semibold text-[#F5F5F5]">
          {status === 'STALE' ? 'STALE DATA' : 'DATA UNAVAILABLE'}
        </div>
        <div className="text-[#A6A6A6] mt-0.5">
          {reason || 'Verified public data for this section is currently unavailable for the selected asset.'}
        </div>
      </div>
    </div>
  );
}

export default function MarketDataView({
  instruments,
  selectedSymbol,
  selectedTimeframe,
  onSymbolChange,
  onTimeframeChange,
}: MarketDataViewProps) {
  const cryptoInstruments = useMemo(
    () => instruments.filter((i) => i.category === 'CRYPTO'),
    [instruments]
  );

  const forexInstruments = useMemo(
    () => instruments.filter((i) => i.category === 'FOREX'),
    [instruments]
  );
  const metalsIndexInstruments = useMemo(
    () => instruments.filter((i) => i.category === 'GOLD' || i.category === 'INDEX'),
    [instruments]
  );

  type MarketCategoryTab = 'CRYPTO' | 'FOREX' | 'METALS_INDEX';
  const getCategoryTabForSymbol = useCallback(
    (sym: string): MarketCategoryTab => {
      const inst = instruments.find((i) => i.symbol === sym);
      if (inst?.category === 'FOREX') return 'FOREX';
      if (inst?.category === 'GOLD' || inst?.category === 'INDEX' || sym === 'XAUUSD' || sym === 'XAGUSD') {
        return 'METALS_INDEX';
      }
      return 'CRYPTO';
    },
    [instruments]
  );

  const [assetTab, setAssetTab] = useState<MarketCategoryTab>(() => getCategoryTabForSymbol(selectedSymbol));
  const [activeSymbol, setActiveSymbol] = useState<string>(() => selectedSymbol || 'BTCUSD');
  const [interval, setIntervalState] = useState<string>(() =>
    (INTERVAL_OPTIONS as readonly string[]).includes(selectedTimeframe) ? selectedTimeframe : '1H'
  );
  const [exchangeFilter, setExchangeFilter] = useState<string>('ALL');
  const [contractFilter, setContractFilter] = useState<'ALL' | 'PERPETUAL' | 'DELIVERY'>('ALL');
  const [bookMarketFilter, setBookMarketFilter] = useState<'all' | 'perp' | 'spot'>('all');
  const [liqWindowTab, setLiqWindowTab] = useState<'1h' | '4h' | '12h' | '24h'>('24h');
  const [sectionTab, setSectionTab] = useState<MarketDataSectionTab>('all');

  const [bundle, setBundle] = useState<MarketDataBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string>('');

  // Keep synced when global terminal switches to any symbol
  useEffect(() => {
    if (selectedSymbol && selectedSymbol !== activeSymbol) {
      setActiveSymbol(selectedSymbol);
      setAssetTab(getCategoryTabForSymbol(selectedSymbol));
    }
  }, [selectedSymbol, activeSymbol, getCategoryTabForSymbol]);

  const fetchMarketData = useCallback(
    async (forceRefresh = false) => {
      if (forceRefresh) setRefreshing(true);
      else if (!bundle) setLoading(true);
      setError('');
      try {
        const qs = new URLSearchParams({
          symbol: activeSymbol,
          interval,
          exchange: exchangeFilter,
          contractType: contractFilter,
          ...(forceRefresh ? { refresh: 'true' } : {}),
        });
        const data = await apiFetch<MarketDataBundle>(`/api/market-data?${qs.toString()}`);
        setBundle(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load Market Data');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [activeSymbol, interval, exchangeFilter, contractFilter]
  );

  useEffect(() => {
    void fetchMarketData(false);
    const id = window.setInterval(() => {
      void fetchMarketData(false);
    }, 30_000);
    return () => window.clearInterval(id);
  }, [fetchMarketData]);

  const handleSymbolSelect = (nextSym: string) => {
    setActiveSymbol(nextSym);
    setAssetTab(getCategoryTabForSymbol(nextSym));
    setExchangeFilter('ALL');
    const exists = instruments.some((i) => i.symbol === nextSym);
    if (exists) {
      onSymbolChange(nextSym);
    }
  };

  const handleCategoryTabSelect = (nextCat: MarketCategoryTab) => {
    setAssetTab(nextCat);
    if (nextCat === 'CRYPTO') {
      const target = cryptoInstruments[0]?.symbol || 'BTCUSD';
      if (getCategoryTabForSymbol(activeSymbol) !== 'CRYPTO') {
        handleSymbolSelect(target);
      }
    } else if (nextCat === 'FOREX') {
      const target = forexInstruments[0]?.symbol || 'EURUSD';
      if (getCategoryTabForSymbol(activeSymbol) !== 'FOREX') {
        handleSymbolSelect(target);
      }
    } else {
      const target = metalsIndexInstruments[0]?.symbol || 'XAUUSD';
      if (getCategoryTabForSymbol(activeSymbol) !== 'METALS_INDEX') {
        handleSymbolSelect(target);
      }
    }
  };

  const handleIntervalSelect = (nextInt: string) => {
    setIntervalState(nextInt);
    if (['5m', '15m', '30m', '1H', '4H', '1D'].includes(nextInt)) {
      onTimeframeChange(nextInt as Timeframe);
    }
  };

  const showSection = (id: Exclude<MarketDataSectionTab, 'all'>) =>
    sectionTab === 'all' || sectionTab === id;

  const filteredBookVenues = useMemo(() => {
    if (!bundle) return [];
    if (bookMarketFilter === 'all') return bundle.liquidity.venues;
    return bundle.liquidity.venues.filter((v) => v.market === bookMarketFilter);
  }, [bundle, bookMarketFilter]);

  const filteredLiqExchanges = useMemo(() => {
    if (!bundle) return [];
    return liqWindowTab === '1h' ? bundle.liquidations.byExchange1h : bundle.liquidations.byExchange24h;
  }, [bundle, liqWindowTab]);

  return (
    <div className="space-y-5">
      {/* Top Header & Controls Bar */}
      <div className="border-b border-[#302719] pb-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-mono text-[#D4AF37]">
              AH TRADING · Institutional Derivatives, Order Book &amp; Flow Intelligence
            </p>
            <h1 className="mt-0.5 font-display text-xl sm:text-2xl font-bold tracking-tight text-[#F5F5F5] flex items-center gap-2">
              <Database className="w-5 h-5 text-[#D4AF37]" />
              <span>MARKET DATA</span>
              {bundle && <StatusBadge status={bundle.overview.meta.status} />}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            {bundle && (
              <span className="text-[11px] text-[#A6A6A6] inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[#302719] bg-[#0D0D0D]">
                <Clock className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Updated {formatTimestamp(bundle.overview.meta.timestamp)}</span>
              </span>
            )}
            <button
              type="button"
              onClick={() => void fetchMarketData(true)}
              disabled={refreshing || loading}
              className="h-8 px-3 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-[#F5F5F5] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#D4AF37] ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Asset Class Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ['CRYPTO', 'Crypto Derivatives'],
              ['FOREX', 'Forex Pairs (G10 + COT)'],
              ['METALS_INDEX', 'Gold, Silver & Indices'],
            ] as const
          ).map(([catId, catLabel]) => (
            <button
              key={catId}
              type="button"
              onClick={() => handleCategoryTabSelect(catId)}
              className={`h-8 px-3 rounded border font-mono text-xs cursor-pointer transition-colors ${
                assetTab === catId
                  ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#F5D76E] font-bold'
                  : 'border-[#302719] bg-[#0D0D0D] text-[#A6A6A6] hover:text-[#F5F5F5]'
              }`}
            >
              {catLabel}
            </button>
          ))}
        </div>

        {/* Filter Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2.5">
          <div>
            <label className="block text-[10px] font-mono text-[#A6A6A6] mb-1">SYMBOL / ASSET</label>
            <select
              value={activeSymbol}
              onChange={(e) => handleSymbolSelect(e.target.value)}
              className="w-full h-8 px-2.5 rounded bg-[#050505] border border-[#302719] focus:border-[#D4AF37] text-xs font-mono text-[#F5F5F5] focus:outline-none"
            >
              <optgroup label="Gold, Silver & Indices">
                {metalsIndexInstruments.map((i) => (
                  <option key={i.symbol} value={i.symbol}>
                    {i.symbol} · {i.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Forex Pairs">
                {forexInstruments.map((i) => (
                  <option key={i.symbol} value={i.symbol}>
                    {i.symbol} · {i.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Crypto Derivatives (Live)">
                {(cryptoInstruments.length > 0
                  ? cryptoInstruments
                  : [
                      { symbol: 'BTCUSD', name: 'Bitcoin / US Dollar' },
                      { symbol: 'ETHUSD', name: 'Ethereum / US Dollar' },
                      { symbol: 'SOLUSD', name: 'Solana / US Dollar' },
                    ]
                ).map((c) => (
                  <option key={c.symbol} value={c.symbol}>
                    {c.symbol} · {c.name.split('/')[0].trim()}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-mono text-[#A6A6A6] mb-1">INTERVAL</label>
            <select
              value={interval}
              onChange={(e) => handleIntervalSelect(e.target.value)}
              className="w-full h-8 px-2.5 rounded bg-[#050505] border border-[#302719] focus:border-[#D4AF37] text-xs font-mono text-[#F5F5F5] focus:outline-none"
            >
              {INTERVAL_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-mono text-[#A6A6A6] mb-1">EXCHANGE FILTER</label>
            <select
              value={exchangeFilter}
              onChange={(e) => setExchangeFilter(e.target.value)}
              disabled={Boolean(bundle && !bundle.isCryptoDerivativesSupported)}
              className="w-full h-8 px-2.5 rounded bg-[#050505] border border-[#302719] focus:border-[#D4AF37] text-xs font-mono text-[#F5F5F5] focus:outline-none disabled:opacity-50"
            >
              <option value="ALL">
                {bundle && !bundle.isCryptoDerivativesSupported
                  ? 'Spot / COMEX / CME / CFTC'
                  : `All Exchanges (${bundle?.availableExchanges.length ?? 0})`}
              </option>
              {(bundle?.availableExchanges || []).map((ex) => (
                <option key={ex} value={ex}>
                  {ex}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-mono text-[#A6A6A6] mb-1">CONTRACT TYPE</label>
            <select
              value={contractFilter}
              onChange={(e) => setContractFilter(e.target.value as 'ALL' | 'PERPETUAL' | 'DELIVERY')}
              disabled={Boolean(bundle && !bundle.isCryptoDerivativesSupported)}
              className="w-full h-8 px-2.5 rounded bg-[#050505] border border-[#302719] focus:border-[#D4AF37] text-xs font-mono text-[#F5F5F5] focus:outline-none disabled:opacity-50"
            >
              <option value="ALL">All Contracts (Perp + Delivery)</option>
              <option value="PERPETUAL">Perpetual Swaps Only</option>
              <option value="DELIVERY">Delivery / CME Futures Only</option>
            </select>
          </div>

          <div className="col-span-2 sm:col-span-4 lg:col-span-1 flex items-end">
            <div className="w-full h-8 px-2.5 rounded border border-[#302719] bg-[#0D0D0D] flex items-center justify-between text-[11px] font-mono">
              <span className="text-[#A6A6A6]">AI Sync</span>
              <span className="text-[#00D68F] font-semibold">ACTIVE</span>
            </div>
          </div>
        </div>

        {/* Sub-section Navigation (Crypto Derivatives Modules) */}
        {(!bundle || bundle.isCryptoDerivativesSupported) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {(
              [
                ['all', 'All Modules'],
                ['overview', 'Overview'],
                ['oi', 'Open Interest'],
                ['liquidity', 'Order Book'],
                ['funding', 'Funding Rate'],
                ['longshort', 'Long / Short'],
                ['liquidations', 'Liquidations'],
                ['volume', 'Volume & CVD'],
                ['comparison', 'Exchanges'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSectionTab(id)}
                className={`h-7 px-2.5 rounded text-xs font-mono cursor-pointer transition-colors ${
                  sectionTab === id
                    ? 'bg-[#D4AF37] text-[#050505] font-semibold'
                    : 'bg-[#0D0D0D] border border-[#302719] text-[#A6A6A6] hover:text-[#F5D76E]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Loading / Error State */}
      {loading && !bundle && (
        <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-10 text-center">
          <RefreshCw className="w-6 h-6 text-[#D4AF37] animate-spin mx-auto mb-2" />
          <div className="text-sm font-medium text-[#F5F5F5]">Loading verified exchange &amp; market feeds for {activeSymbol}…</div>
          <div className="text-xs font-mono text-[#A6A6A6] mt-1">
            Fetching Spot / Futures, Positioning, Liquidity, Sessions &amp; Macro Intelligence
          </div>
        </div>
      )}

      {error && (
        <div className="border border-[#FF4D5A]/50 bg-[#1F0B0D] rounded-lg p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-[#FF4D5A]">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchMarketData(true)}
            className="h-7 px-3 rounded bg-[#D4AF37] text-[#050505] font-mono font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {bundle && !bundle.isCryptoDerivativesSupported && (
        <NonCryptoMarketDataPanels
          bundle={bundle}
          activeSymbol={activeSymbol}
          interval={interval}
          instruments={instruments}
          refreshing={refreshing || loading}
          onSymbolChange={handleSymbolSelect}
          onTimeframeChange={handleIntervalSelect}
          onRefresh={() => void fetchMarketData(true)}
        />
      )}

      {bundle && bundle.isCryptoDerivativesSupported && (
        <>
          {/* A. MARKET OVERVIEW */}
          {showSection('overview') && (
            <section className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#302719]/70">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-[#D4AF37]" />
                  <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
                    A. Market Overview · {bundle.symbol} {bundle.coin ? `(${bundle.coin})` : ''}
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded border font-mono text-[10px] font-semibold ${
                      bundle.overview.sentiment === 'BULLISH'
                        ? 'border-[#00D68F]/40 bg-[#0B1C16] text-[#00D68F]'
                        : bundle.overview.sentiment === 'BEARISH'
                        ? 'border-[#FF4D5A]/40 bg-[#1F0B0D] text-[#FF4D5A]'
                        : bundle.overview.sentiment === 'CONFLICTED'
                        ? 'border-[#D4AF37]/60 bg-[#1A1710] text-[#F5D76E]'
                        : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                    }`}
                  >
                    SENTIMENT: {bundle.overview.sentiment}
                  </span>
                  <StatusBadge status={bundle.overview.meta.status} />
                </div>
              </div>

              <div className="mt-3.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 font-mono">
                <div className="rounded border border-[#302719] bg-[#050505] p-3">
                  <div className="text-[10px] text-[#A6A6A6]">PRICE &amp; 24H CHANGE</div>
                  <div className="mt-1 text-base font-bold text-[#F5F5F5] tabular-nums">
                    ${formatPrice(bundle.overview.price)}
                  </div>
                  <div
                    className={`text-[11px] mt-0.5 tabular-nums ${
                      (bundle.overview.change24hPct ?? 0) >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                    }`}
                  >
                    {bundle.overview.change24hPct !== null
                      ? `${bundle.overview.change24hPct >= 0 ? '+' : ''}${bundle.overview.change24hPct.toFixed(2)}%`
                      : '—'}{' '}
                    · L ${formatPrice(bundle.overview.low24h)} / H ${formatPrice(bundle.overview.high24h)}
                  </div>
                </div>

                <div className="rounded border border-[#302719] bg-[#050505] p-3">
                  <div className="text-[10px] text-[#A6A6A6]">24H VOLUME (FUT / SPOT)</div>
                  <div className="mt-1 text-base font-bold text-[#F5F5F5] tabular-nums">
                    {formatUsdCompact(bundle.overview.futuresVol24hUsd)}
                  </div>
                  <div className="text-[11px] text-[#A6A6A6] mt-0.5 tabular-nums">
                    Spot: {formatUsdCompact(bundle.overview.spotVol24hUsd)}
                  </div>
                </div>

                <div className="rounded border border-[#302719] bg-[#050505] p-3">
                  <div className="text-[10px] text-[#A6A6A6]">TOTAL OPEN INTEREST</div>
                  <div className="mt-1 text-base font-bold text-[#F5D76E] tabular-nums">
                    {formatUsdCompact(bundle.overview.totalOiUsd)}
                  </div>
                  <div
                    className={`text-[11px] mt-0.5 tabular-nums ${
                      (bundle.overview.oiChange24hPct ?? 0) >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                    }`}
                  >
                    24h:{' '}
                    {bundle.overview.oiChange24hPct !== null
                      ? `${bundle.overview.oiChange24hPct >= 0 ? '+' : ''}${bundle.overview.oiChange24hPct.toFixed(2)}%`
                      : '—'}
                  </div>
                </div>

                <div className="rounded border border-[#302719] bg-[#050505] p-3">
                  <div className="text-[10px] text-[#A6A6A6]">FUNDING (8H OI-WTD)</div>
                  <div
                    className={`mt-1 text-base font-bold tabular-nums ${
                      (bundle.overview.fundingOiWeighted8h ?? 0) >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                    }`}
                  >
                    {formatFundingPct(bundle.overview.fundingOiWeighted8h)}
                  </div>
                  <div className="text-[11px] text-[#A6A6A6] mt-0.5 tabular-nums">
                    Acct L/S: {bundle.overview.accountLongShortRatio ?? '—'} · TopPos:{' '}
                    {bundle.overview.topPositionLongShortRatio ?? '—'}
                  </div>
                </div>

                <div className="rounded border border-[#302719] bg-[#050505] p-3 col-span-2 sm:col-span-1">
                  <div className="text-[10px] text-[#A6A6A6]">24H LIQUIDATIONS &amp; BOOK</div>
                  <div className="mt-1 text-base font-bold text-[#F5F5F5] tabular-nums">
                    {formatUsdCompact(bundle.overview.liq24hTotalUsd)}
                  </div>
                  <div className="text-[10px] text-[#A6A6A6] mt-0.5 truncate" title={bundle.overview.liquidityCondition}>
                    {bundle.overview.liquidityCondition}
                  </div>
                </div>
              </div>

              {/* Sentiment & AI Integration Readout */}
              {bundle.aiContext.available && (
                <div className="mt-3 rounded border border-[#302719] bg-[#050505] p-3 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div>
                    <div className="font-mono text-[10px] text-[#00D68F] font-semibold mb-1">
                      CONFIRMING MARKET DATA SIGNALS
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
                      <div className="text-[#A6A6A6]">No strong directional confirmations right now.</div>
                    )}
                  </div>
                  <div>
                    <div className="font-mono text-[10px] text-[#F5D76E] font-semibold mb-1">
                      CONFLICTS &amp; DATA LIMITATIONS
                    </div>
                    {bundle.aiContext.conflicts.length > 0 || bundle.aiContext.limitations.length > 0 ? (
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
                    ) : (
                      <div className="text-[#A6A6A6]">No major cross-exchange conflicts detected.</div>
                    )}
                  </div>
                </div>
              )}

              <SectionMetaFooter meta={bundle.overview.meta} />
            </section>
          )}

          {/* B. OPEN INTEREST */}
          {showSection('oi') && (
            <section className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#302719]/70">
                <div className="flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-[#D4AF37]" />
                  <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
                    B. Open Interest ({bundle.contractFilter} · {bundle.exchangeFilter})
                  </h2>
                </div>
                <StatusBadge status={bundle.openInterest.meta.status} />
              </div>

              {bundle.openInterest.meta.status === 'UNAVAILABLE' ? (
                <div className="mt-3">
                  <UnavailableBanner reason={bundle.openInterest.meta.reason} />
                </div>
              ) : (
                <>
                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 font-mono text-xs">
                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">TOTAL OI (REPORTED)</div>
                      <div className="mt-1 text-sm font-bold text-[#F5D76E] tabular-nums">
                        {formatUsdCompact(bundle.openInterest.totalUsd)}
                      </div>
                      <div className="text-[10px] text-[#A6A6A6]">
                        {bundle.openInterest.nExchanges} Ex · {bundle.openInterest.nContracts} Contracts
                      </div>
                    </div>

                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">SINGLE-ADJUSTED OI</div>
                      <div className="mt-1 text-sm font-bold text-[#F5F5F5] tabular-nums">
                        {formatUsdCompact(bundle.openInterest.totalSingleAdjustedUsd)}
                      </div>
                      <div className="text-[10px] text-[#A6A6A6]">
                        Halves {bundle.openInterest.doubleSidedExchanges.join('/') || 'double-sided'}
                      </div>
                    </div>

                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">OI CHANGE (1H / 4H / 24H)</div>
                      <div className="mt-1 text-xs font-bold tabular-nums flex flex-wrap gap-1.5">
                        {[
                          ['1h', bundle.openInterest.change1hPct],
                          ['4h', bundle.openInterest.change4hPct],
                          ['24h', bundle.openInterest.change24hPct],
                        ].map(([lbl, val]) => (
                          <span
                            key={String(lbl)}
                            className={
                              val === null
                                ? 'text-[#A6A6A6]'
                                : (val as number) >= 0
                                ? 'text-[#00D68F]'
                                : 'text-[#FF4D5A]'
                            }
                          >
                            {lbl}: {val !== null ? `${(val as number) >= 0 ? '+' : ''}${(val as number).toFixed(2)}%` : '—'}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">PERPETUAL OI</div>
                      <div className="mt-1 text-sm font-bold text-[#F5F5F5] tabular-nums">
                        {formatUsdCompact(bundle.openInterest.perpetualUsd)}
                      </div>
                      <div className="text-[10px] text-[#A6A6A6]">Linear + Inverse Perps</div>
                    </div>

                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">DELIVERY / CME OI</div>
                      <div className="mt-1 text-sm font-bold text-[#F5F5F5] tabular-nums">
                        {formatUsdCompact(bundle.openInterest.deliveryUsd)}
                      </div>
                      <div className="text-[10px] text-[#A6A6A6]">Dated &amp; Institutional CME</div>
                    </div>

                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">LINEAR VS INVERSE</div>
                      <div className="mt-1 text-[11px] font-semibold text-[#F5F5F5] tabular-nums">
                        Lin: {formatUsdCompact(bundle.openInterest.linearUsd)}
                      </div>
                      <div className="text-[10px] text-[#A6A6A6] tabular-nums">
                        Inv: {formatUsdCompact(bundle.openInterest.inverseUsd)}
                      </div>
                    </div>
                  </div>

                  {/* Exchange-wise OI Table */}
                  <div className="mt-3 overflow-x-auto rounded border border-[#302719] bg-[#050505]">
                    <table className="w-full text-left border-collapse text-xs font-mono">
                      <thead>
                        <tr className="border-b border-[#302719] text-[10px] text-[#A6A6A6]">
                          <th className="py-2 px-3">Exchange</th>
                          <th className="py-2 px-3 text-right">OI (USD)</th>
                          <th className="py-2 px-3 text-right">Share</th>
                          <th className="py-2 px-3 text-right">Perpetual</th>
                          <th className="py-2 px-3 text-right">Delivery / CME</th>
                          <th className="py-2 px-3 text-right">Contracts</th>
                          <th className="py-2 px-3 text-right">Method / Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#302719]/50">
                        {bundle.openInterest.byExchange.slice(0, 14).map((ex) => (
                          <tr key={ex.exchange} className="hover:bg-[#111111]">
                            <td className="py-2 px-3 font-semibold text-[#F5F5F5]">{ex.exchange}</td>
                            <td className="py-2 px-3 text-right tabular-nums text-[#F5D76E]">
                              {formatUsdCompact(ex.oiUsd)}
                              {ex.oiSingleAdjustedUsd ? (
                                <span className="block text-[9px] text-[#A6A6A6]">
                                  1-side: {formatUsdCompact(ex.oiSingleAdjustedUsd)}
                                </span>
                              ) : null}
                            </td>
                            <td className="py-2 px-3 text-right tabular-nums text-[#F5F5F5]">
                              <div className="inline-flex items-center gap-2">
                                <div className="w-16 h-1.5 rounded bg-[#1A1710] overflow-hidden hidden sm:block">
                                  <div
                                    className="h-full bg-[#D4AF37]"
                                    style={{ width: `${Math.min(100, ex.sharePct)}%` }}
                                  />
                                </div>
                                <span>{ex.sharePct.toFixed(1)}%</span>
                              </div>
                            </td>
                            <td className="py-2 px-3 text-right tabular-nums text-[#A6A6A6]">
                              {ex.perpetualUsd > 0 ? formatUsdCompact(ex.perpetualUsd) : '—'}
                            </td>
                            <td className="py-2 px-3 text-right tabular-nums text-[#A6A6A6]">
                              {ex.deliveryUsd > 0 ? formatUsdCompact(ex.deliveryUsd) : '—'}
                            </td>
                            <td className="py-2 px-3 text-right tabular-nums text-[#A6A6A6]">{ex.nContracts}</td>
                            <td className="py-2 px-3 text-right">
                              <span className="text-[10px] text-[#A6A6A6] mr-1.5">{ex.oiSide}</span>
                              <StatusBadge status={ex.isStale ? 'STALE' : 'LIVE'} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Historical OI Trend (Binance Futures) */}
                  {bundle.openInterest.history.length > 0 && (
                    <div className="mt-3 rounded border border-[#302719] bg-[#050505] p-3">
                      <div className="flex items-center justify-between text-[10px] font-mono text-[#A6A6A6] mb-2">
                        <span>BINANCE FUTURES HISTORICAL OI ({interval} · LAST {bundle.openInterest.history.length} BARS)</span>
                        <span className="text-[#F5D76E]">
                          Latest: {formatUsdCompact(bundle.openInterest.history[bundle.openInterest.history.length - 1]?.oiUsd)}
                        </span>
                      </div>
                      <div className="flex items-end gap-1 h-16">
                        {(() => {
                          const vals = bundle.openInterest.history.map((h) => h.oiUsd);
                          const min = Math.min(...vals);
                          const max = Math.max(...vals);
                          const span = Math.max(1, max - min);
                          return bundle.openInterest.history.map((h, i) => {
                            const pct = 20 + ((h.oiUsd - min) / span) * 80;
                            const prev = i > 0 ? bundle.openInterest.history[i - 1].oiUsd : h.oiUsd;
                            const up = h.oiUsd >= prev;
                            return (
                              <div
                                key={h.timestamp}
                                title={`${new Date(h.timestamp).toLocaleString()} · ${formatUsdCompact(h.oiUsd)}`}
                                className={`flex-1 rounded-t ${up ? 'bg-[#D4AF37]/80' : 'bg-[#FF4D5A]/70'}`}
                                style={{ height: `${pct}%` }}
                              />
                            );
                          });
                        })()}
                      </div>
                    </div>
                  )}

                  <div className="mt-2 text-[11px] text-[#A6A6A6]">{bundle.openInterest.methodNote}</div>
                </>
              )}
              <SectionMetaFooter meta={bundle.openInterest.meta} />
            </section>
          )}

          {/* C. LIQUIDITY & ORDER BOOK */}
          {showSection('liquidity') && (
            <section className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#302719]/70">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#D4AF37]" />
                  <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
                    C. Liquidity &amp; Order Book ({bundle.liquidity.kindLabel})
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['all', 'perp', 'spot'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setBookMarketFilter(m)}
                      className={`h-6 px-2 rounded text-[10px] font-mono uppercase cursor-pointer ${
                        bookMarketFilter === m
                          ? 'bg-[#D4AF37] text-[#050505] font-semibold'
                          : 'bg-[#050505] border border-[#302719] text-[#A6A6A6]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                  <StatusBadge status={bundle.liquidity.meta.status} label={bundle.liquidity.kindLabel === 'SNAPSHOT' ? 'REAL SNAPSHOT' : 'DATA UNAVAILABLE'} />
                </div>
              </div>

              {bundle.liquidity.meta.status === 'UNAVAILABLE' ? (
                <div className="mt-3">
                  <UnavailableBanner reason={bundle.liquidity.meta.reason} />
                </div>
              ) : (
                <>
                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono text-xs">
                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">TOTAL BID LIQUIDITY</div>
                      <div className="mt-1 text-sm font-bold text-[#00D68F] tabular-nums">
                        {formatUsdCompact(bundle.liquidity.totalBidUsd)}
                      </div>
                      <div className="text-[10px] text-[#A6A6A6]">
                        ±1% Depth: {formatUsdCompact(bundle.liquidity.band1PctBidUsd)}
                      </div>
                    </div>

                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">TOTAL ASK LIQUIDITY</div>
                      <div className="mt-1 text-sm font-bold text-[#FF4D5A] tabular-nums">
                        {formatUsdCompact(bundle.liquidity.totalAskUsd)}
                      </div>
                      <div className="text-[10px] text-[#A6A6A6]">
                        ±1% Depth: {formatUsdCompact(bundle.liquidity.band1PctAskUsd)}
                      </div>
                    </div>

                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">ORDER BOOK IMBALANCE</div>
                      <div
                        className={`mt-1 text-sm font-bold tabular-nums ${
                          (bundle.liquidity.imbalancePct ?? 0) >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                        }`}
                      >
                        {bundle.liquidity.imbalancePct !== null
                          ? `${bundle.liquidity.imbalancePct >= 0 ? '+' : ''}${bundle.liquidity.imbalancePct.toFixed(2)}%`
                          : '—'}
                      </div>
                      <div className="text-[10px] text-[#F5D76E]">{bundle.liquidity.pressure.replace('_', ' ')}</div>
                    </div>

                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">PERP VS SPOT DEPTH</div>
                      <div className="mt-1 text-[11px] text-[#F5F5F5] tabular-nums">
                        Perp: {formatUsdCompact((bundle.liquidity.perpBidUsd ?? 0) + (bundle.liquidity.perpAskUsd ?? 0))}
                      </div>
                      <div className="text-[10px] text-[#A6A6A6] tabular-nums">
                        Spot: {formatUsdCompact((bundle.liquidity.spotBidUsd ?? 0) + (bundle.liquidity.spotAskUsd ?? 0))} · Best Spr {bundle.liquidity.bestSpreadBps ?? '—'} bps
                      </div>
                    </div>
                  </div>

                  {/* Venues Depth Table */}
                  <div className="mt-3 overflow-x-auto rounded border border-[#302719] bg-[#050505]">
                    <table className="w-full text-left border-collapse text-xs font-mono">
                      <thead>
                        <tr className="border-b border-[#302719] text-[10px] text-[#A6A6A6]">
                          <th className="py-2 px-3">Venue</th>
                          <th className="py-2 px-2">Market</th>
                          <th className="py-2 px-3 text-right">Best Bid / Ask</th>
                          <th className="py-2 px-3 text-right">Spread (bps)</th>
                          <th className="py-2 px-3 text-right">±1% Bid / Ask</th>
                          <th className="py-2 px-3 text-right">Total Book Bid / Ask</th>
                          <th className="py-2 px-3 text-right">Imbalance</th>
                          <th className="py-2 px-3 text-right">$1M Slip (B/S)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#302719]/50">
                        {filteredBookVenues.slice(0, 14).map((v, idx) => (
                          <tr key={`${v.exchange}-${v.market}-${idx}`} className="hover:bg-[#111111]">
                            <td className="py-2 px-3 font-semibold text-[#F5F5F5]">{v.exchange}</td>
                            <td className="py-2 px-2">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] uppercase border ${
                                  v.market === 'perp'
                                    ? 'border-[#D4AF37]/40 text-[#F5D76E]'
                                    : 'border-[#00D68F]/40 text-[#00D68F]'
                                }`}
                              >
                                {v.market}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right tabular-nums text-[#F5F5F5]">
                              {formatPrice(v.bestBid)} / {formatPrice(v.bestAsk)}
                            </td>
                            <td className="py-2 px-3 text-right tabular-nums text-[#A6A6A6]">
                              {v.spreadBps !== null ? v.spreadBps.toFixed(3) : '—'}
                            </td>
                            <td className="py-2 px-3 text-right tabular-nums text-[#A6A6A6]">
                              {formatUsdCompact(v.bidDepth1PctUsd)} / {formatUsdCompact(v.askDepth1PctUsd)}
                            </td>
                            <td className="py-2 px-3 text-right tabular-nums">
                              <span className="text-[#00D68F]">{formatUsdCompact(v.bookBidUsd)}</span>
                              {' / '}
                              <span className="text-[#FF4D5A]">{formatUsdCompact(v.bookAskUsd)}</span>
                            </td>
                            <td
                              className={`py-2 px-3 text-right tabular-nums font-semibold ${
                                v.imbalancePct >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                              }`}
                            >
                              {v.imbalancePct >= 0 ? '+' : ''}
                              {v.imbalancePct.toFixed(1)}%
                            </td>
                            <td className="py-2 px-3 text-right tabular-nums text-[#A6A6A6]">
                              {v.slippage1mBuyBps !== null ? `${v.slippage1mBuyBps.toFixed(2)}` : '—'} /{' '}
                              {v.slippage1mSellBps !== null ? `${v.slippage1mSellBps.toFixed(2)}` : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Live L2 Large Concentrations */}
                  {bundle.liquidity.largeConcentrations.length > 0 && (
                    <div className="mt-3 rounded border border-[#302719] bg-[#050505] p-3">
                      <div className="text-[10px] font-mono text-[#F5D76E] font-semibold mb-2">
                        LIVE L2 ORDER BOOK WALLS / LARGE CONCENTRATIONS (BINANCE · BYBIT · OKX · HYPERLIQUID)
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono">
                        <div>
                          <div className="text-[10px] text-[#FF4D5A] mb-1">TOP ASK LIQUIDITY CLUSTERS (RESISTANCE)</div>
                          <div className="space-y-1">
                            {bundle.liquidity.largeConcentrations
                              .filter((c) => c.side === 'ASK')
                              .map((c, idx) => (
                                <div
                                  key={`ask-${idx}`}
                                  className="flex items-center justify-between px-2 py-1 rounded bg-[#1F0B0D]/60 border border-[#FF4D5A]/20"
                                >
                                  <span className="text-[#A6A6A6]">{c.exchange}</span>
                                  <span className="text-[#F5F5F5] tabular-nums">
                                    ${formatPrice(c.price)} ({c.distancePct >= 0 ? '+' : ''}{c.distancePct}%)
                                  </span>
                                  <span className="text-[#FF4D5A] font-semibold tabular-nums">
                                    {formatUsdCompact(c.notionalUsd)}
                                  </span>
                                </div>
                              ))}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#00D68F] mb-1">TOP BID LIQUIDITY CLUSTERS (SUPPORT)</div>
                          <div className="space-y-1">
                            {bundle.liquidity.largeConcentrations
                              .filter((c) => c.side === 'BID')
                              .map((c, idx) => (
                                <div
                                  key={`bid-${idx}`}
                                  className="flex items-center justify-between px-2 py-1 rounded bg-[#0B1C16]/60 border border-[#00D68F]/20"
                                >
                                  <span className="text-[#A6A6A6]">{c.exchange}</span>
                                  <span className="text-[#F5F5F5] tabular-nums">
                                    ${formatPrice(c.price)} ({c.distancePct >= 0 ? '+' : ''}{c.distancePct}%)
                                  </span>
                                  <span className="text-[#00D68F] font-semibold tabular-nums">
                                    {formatUsdCompact(c.notionalUsd)}
                                  </span>
                                </div>
                              ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
              <SectionMetaFooter meta={bundle.liquidity.meta} />
            </section>
          )}

          {/* D. FUNDING RATE */}
          {showSection('funding') && (
            <section className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#302719]/70">
                <div className="flex items-center gap-2">
                  <Percent className="w-4 h-4 text-[#D4AF37]" />
                  <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
                    D. Funding Rate &amp; Crowding Analysis
                  </h2>
                </div>
                <StatusBadge status={bundle.funding.meta.status} />
              </div>

              {bundle.funding.meta.status === 'UNAVAILABLE' ? (
                <div className="mt-3">
                  <UnavailableBanner reason={bundle.funding.meta.reason} />
                </div>
              ) : (
                <>
                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 font-mono text-xs">
                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">OI-WEIGHTED (8H)</div>
                      <div
                        className={`mt-1 text-sm font-bold tabular-nums ${
                          (bundle.funding.oiWeighted8h ?? 0) >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                        }`}
                      >
                        {formatFundingPct(bundle.funding.oiWeighted8h)}
                      </div>
                      <div className="text-[10px] text-[#A6A6A6]">
                        APR: {bundle.funding.aprPct !== null ? `${bundle.funding.aprPct.toFixed(2)}%` : '—'}
                      </div>
                    </div>

                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">SIMPLE AVG (8H)</div>
                      <div className="mt-1 text-sm font-bold text-[#F5F5F5] tabular-nums">
                        {formatFundingPct(bundle.funding.avg8h)}
                      </div>
                      <div className="text-[10px] text-[#A6A6A6]">{bundle.funding.nExchanges} Exchanges</div>
                    </div>

                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">CROWDING BIAS</div>
                      <div className="mt-1 text-xs font-bold text-[#F5D76E]">
                        {bundle.funding.imbalanceSide.replace('_', ' ')}
                      </div>
                      <div className="text-[10px] text-[#A6A6A6]">
                        Next: {formatTimestamp(bundle.funding.nextFundingTime)}
                      </div>
                    </div>

                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">SETTLED 7D / 30D</div>
                      <div className="mt-1 text-[11px] font-semibold text-[#F5F5F5] tabular-nums">
                        7D: {formatFundingPct(bundle.funding.settledCum7dWeighted)}
                      </div>
                      <div className="text-[10px] text-[#A6A6A6] tabular-nums">
                        30D: {formatFundingPct(bundle.funding.settledCum30dWeighted)}
                      </div>
                    </div>

                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">HIGHEST POSITIVE</div>
                      <div className="mt-1 text-sm font-bold text-[#00D68F] tabular-nums">
                        {bundle.funding.highestPositive ? formatFundingPct(bundle.funding.highestPositive.rate8h) : '—'}
                      </div>
                      <div className="text-[10px] text-[#A6A6A6]">
                        {bundle.funding.highestPositive?.exchange || '—'}
                      </div>
                    </div>

                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">MOST NEGATIVE</div>
                      <div className="mt-1 text-sm font-bold text-[#FF4D5A] tabular-nums">
                        {bundle.funding.lowestNegative ? formatFundingPct(bundle.funding.lowestNegative.rate8h) : '—'}
                      </div>
                      <div className="text-[10px] text-[#A6A6A6]">
                        {bundle.funding.lowestNegative?.exchange || '—'}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-1 lg:grid-cols-3 gap-3">
                    <div className="lg:col-span-2 overflow-x-auto rounded border border-[#302719] bg-[#050505]">
                      <table className="w-full text-left border-collapse text-xs font-mono">
                        <thead>
                          <tr className="border-b border-[#302719] text-[10px] text-[#A6A6A6]">
                            <th className="py-2 px-3">Exchange</th>
                            <th className="py-2 px-2">Contract</th>
                            <th className="py-2 px-3 text-right">8h Rate</th>
                            <th className="py-2 px-3 text-right">APR %</th>
                            <th className="py-2 px-3 text-right">7d Cum</th>
                            <th className="py-2 px-3 text-right">Next Settlement</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#302719]/50">
                          {bundle.funding.byExchange.slice(0, 12).map((f, idx) => (
                            <tr key={`${f.exchange}-${f.symbol}-${idx}`} className="hover:bg-[#111111]">
                              <td className="py-2 px-3 font-semibold text-[#F5F5F5]">{f.exchange}</td>
                              <td className="py-2 px-2 text-[#A6A6A6]">
                                {f.symbol} ({f.margin}/{f.intervalH}h)
                              </td>
                              <td
                                className={`py-2 px-3 text-right tabular-nums font-semibold ${
                                  f.rate8h >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                                }`}
                              >
                                {formatFundingPct(f.rate8h)}
                              </td>
                              <td className="py-2 px-3 text-right tabular-nums text-[#F5F5F5]">
                                {f.aprPct.toFixed(2)}%
                              </td>
                              <td className="py-2 px-3 text-right tabular-nums text-[#A6A6A6]">
                                {f.cum7d !== null ? formatFundingPct(f.cum7d) : '—'}
                              </td>
                              <td className="py-2 px-3 text-right text-[#A6A6A6]">
                                {formatTimestamp(f.nextFundingTime)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="rounded border border-[#302719] bg-[#050505] p-3">
                      <div className="text-[10px] font-mono text-[#F5D76E] font-semibold mb-2">
                        RECENT SETTLED FUNDING HISTORY (BINANCE)
                      </div>
                      {bundle.funding.history.length === 0 ? (
                        <div className="text-xs text-[#A6A6A6]">Historical settled funding unavailable.</div>
                      ) : (
                        <div className="space-y-1.5 max-h-60 overflow-y-auto text-xs font-mono">
                          {[...bundle.funding.history].reverse().slice(0, 10).map((h) => (
                            <div
                              key={h.timestamp}
                              className="flex items-center justify-between px-2 py-1 rounded bg-[#0D0D0D] border border-[#302719]/60"
                            >
                              <span className="text-[#A6A6A6]">
                                {new Date(h.timestamp).toLocaleString([], {
                                  month: 'short',
                                  day: '2-digit',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                              <span
                                className={`font-semibold tabular-nums ${
                                  h.rate >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                                }`}
                              >
                                {formatFundingPct(h.rate)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
              <SectionMetaFooter meta={bundle.funding.meta} />
            </section>
          )}

          {/* E. LONG / SHORT RATIO */}
          {showSection('longshort') && (
            <section className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#302719]/70">
                <div className="flex items-center gap-2">
                  <Scale className="w-4 h-4 text-[#D4AF37]" />
                  <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
                    E. Long / Short Ratio (Accounts vs Positions Strictly Separated)
                  </h2>
                </div>
                <StatusBadge status={bundle.longShort.meta.status} />
              </div>

              {bundle.longShort.meta.status === 'UNAVAILABLE' ? (
                <div className="mt-3">
                  <UnavailableBanner reason={bundle.longShort.meta.reason} />
                </div>
              ) : (
                <>
                  <div className="mt-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {[
                      bundle.longShort.accounts,
                      bundle.longShort.topAccounts,
                      bundle.longShort.topPositions,
                      bundle.longShort.allPositions,
                      bundle.longShort.takerFlow,
                    ].map((cat) => (
                      <div key={cat.category} className="rounded border border-[#302719] bg-[#050505] p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-mono font-semibold text-[#F5D76E]">{cat.label}</span>
                          <span className="text-xs font-mono text-[#F5F5F5] tabular-nums">
                            {cat.ratio !== null ? `Ratio ${cat.ratio.toFixed(2)}` : 'DATA UNAVAILABLE'}
                          </span>
                        </div>
                        <p className="text-[10px] text-[#A6A6A6] mt-0.5">{cat.definition}</p>

                        {cat.longPct !== null && cat.shortPct !== null ? (
                          <>
                            <div className="mt-2.5 flex items-center justify-between text-xs font-mono tabular-nums">
                              <span className="text-[#00D68F] font-semibold">
                                Long {cat.longPct.toFixed(1)}%
                              </span>
                              <span className="text-[#FF4D5A] font-semibold">
                                Short {cat.shortPct.toFixed(1)}%
                              </span>
                            </div>
                            <div className="mt-1 h-2 rounded overflow-hidden bg-[#FF4D5A]/70 flex">
                              <div
                                className="h-full bg-[#00D68F]"
                                style={{ width: `${Math.min(100, Math.max(0, cat.longPct))}%` }}
                              />
                            </div>
                            {cat.byExchange.length > 0 && (
                              <div className="mt-2.5 space-y-1 text-[11px] font-mono">
                                {cat.byExchange.map((ex) => (
                                  <div key={ex.exchange} className="flex items-center justify-between text-[#A6A6A6]">
                                    <span>{ex.exchange}</span>
                                    <span className="tabular-nums text-[#F5F5F5]">
                                      <span className="text-[#00D68F]">{ex.longPct.toFixed(1)}%</span> /{' '}
                                      <span className="text-[#FF4D5A]">{ex.shortPct.toFixed(1)}%</span> ({ex.ratio.toFixed(2)})
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </>
                        ) : (
                          <div className="mt-3 text-[11px] font-mono text-[#FF4D5A]">DATA UNAVAILABLE</div>
                        )}
                      </div>
                    ))}

                    {/* Historical L/S Changes */}
                    <div className="rounded border border-[#302719] bg-[#050505] p-3">
                      <div className="text-xs font-mono font-semibold text-[#F5D76E]">
                        Historical L/S Trend ({interval})
                      </div>
                      <p className="text-[10px] text-[#A6A6A6] mt-0.5">
                        Binance Global Accounts vs Top Trader Position Size ratio
                      </p>
                      {bundle.longShort.history.length === 0 ? (
                        <div className="mt-3 text-[11px] font-mono text-[#A6A6A6]">History unavailable for this coin.</div>
                      ) : (
                        <div className="mt-2 space-y-1 max-h-40 overflow-y-auto text-[11px] font-mono">
                          {[...bundle.longShort.history].reverse().slice(0, 8).map((h) => (
                            <div key={h.timestamp} className="flex items-center justify-between border-b border-[#302719]/40 pb-1">
                              <span className="text-[#A6A6A6]">
                                {new Date(h.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                              <span className="tabular-nums text-[#F5F5F5]">
                                Acct: <span className="text-[#F5D76E]">{h.globalAccountRatio ?? '—'}</span> · TopPos:{' '}
                                <span className="text-[#00D68F]">{h.topPositionRatio ?? '—'}</span>
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
              <SectionMetaFooter meta={bundle.longShort.meta} />
            </section>
          )}

          {/* F. LIQUIDATIONS (VISUAL HEATMAP + REAL EXCHANGE LIQUIDATIONS + ESTIMATED LIQUIDATION ZONES) */}
          {showSection('liquidations') && (
            <div className="space-y-5">
              <LiquidationHeatmapChart
                bundle={bundle}
                activeSymbol={activeSymbol}
                interval={interval}
                exchangeFilter={exchangeFilter}
                instruments={instruments}
                refreshing={refreshing || loading}
                onSymbolChange={handleSymbolSelect}
                onTimeframeChange={handleIntervalSelect}
                onExchangeChange={(nextEx) => setExchangeFilter(nextEx)}
                onRefresh={() => void fetchMarketData(true)}
              />

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                {/* F. Real Liquidations */}
              <section className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#302719]/70">
                  <div className="flex items-center gap-2">
                    <Flame className="w-4 h-4 text-[#FF4D5A]" />
                    <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
                      F. Real Exchange Liquidations
                    </h2>
                  </div>
                  <StatusBadge status={bundle.liquidations.meta.status} />
                </div>

                {bundle.liquidations.meta.status === 'UNAVAILABLE' ? (
                  <div className="mt-3">
                    <UnavailableBanner reason={bundle.liquidations.meta.reason} />
                  </div>
                ) : (
                  <>
                    <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                      {(['1h', '4h', '12h', '24h'] as const).map((w) => {
                        const win = bundle.liquidations.windows[w];
                        const active = liqWindowTab === w;
                        return (
                          <button
                            key={w}
                            type="button"
                            onClick={() => setLiqWindowTab(w)}
                            className={`text-left rounded border p-2.5 cursor-pointer transition-colors ${
                              active
                                ? 'border-[#D4AF37] bg-[#1A1710]'
                                : 'border-[#302719] bg-[#050505] hover:border-[#D4AF37]/50'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[10px] text-[#A6A6A6]">
                              <span>{w.toUpperCase()} LIQS</span>
                              <span>{win.count} fills</span>
                            </div>
                            <div className="mt-1 text-sm font-bold text-[#F5F5F5] tabular-nums">
                              {formatUsdCompact(win.totalUsd)}
                            </div>
                            <div className="mt-0.5 text-[10px] tabular-nums">
                              <span className="text-[#FF4D5A]">L:{formatUsdCompact(win.longUsd)}</span>{' '}
                              <span className="text-[#00D68F]">S:{formatUsdCompact(win.shortUsd)}</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {bundle.liquidations.windows[liqWindowTab].maxOrder && (
                      <div className="mt-2.5 rounded border border-[#302719] bg-[#050505] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                        <span className="text-[#A6A6A6]">
                          Largest {liqWindowTab} Force Order ({bundle.liquidations.windows[liqWindowTab].maxOrder!.exchange}):
                        </span>
                        <span className="text-[#F5D76E] font-semibold">
                          {bundle.liquidations.windows[liqWindowTab].maxOrder!.side} @ $
                          {formatPrice(bundle.liquidations.windows[liqWindowTab].maxOrder!.price)} ·{' '}
                          {formatUsdCompact(bundle.liquidations.windows[liqWindowTab].maxOrder!.valueUsd)}
                        </span>
                      </div>
                    )}

                    <div className="mt-3 overflow-x-auto rounded border border-[#302719] bg-[#050505]">
                      <table className="w-full text-left border-collapse text-xs font-mono">
                        <thead>
                          <tr className="border-b border-[#302719] text-[10px] text-[#A6A6A6]">
                            <th className="py-2 px-3">Exchange ({liqWindowTab === '1h' ? '1h' : '24h'})</th>
                            <th className="py-2 px-3 text-right">Long Liqs</th>
                            <th className="py-2 px-3 text-right">Short Liqs</th>
                            <th className="py-2 px-3 text-right">Total</th>
                            <th className="py-2 px-3 text-right">Share</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#302719]/50">
                          {filteredLiqExchanges.slice(0, 8).map((ex) => (
                            <tr key={ex.exchange} className="hover:bg-[#111111]">
                              <td className="py-1.5 px-3 font-semibold text-[#F5F5F5]">{ex.exchange}</td>
                              <td className="py-1.5 px-3 text-right tabular-nums text-[#FF4D5A]">
                                {formatUsdCompact(ex.longUsd)}
                              </td>
                              <td className="py-1.5 px-3 text-right tabular-nums text-[#00D68F]">
                                {formatUsdCompact(ex.shortUsd)}
                              </td>
                              <td className="py-1.5 px-3 text-right tabular-nums text-[#F5F5F5]">
                                {formatUsdCompact(ex.totalUsd)}
                              </td>
                              <td className="py-1.5 px-3 text-right tabular-nums text-[#A6A6A6]">
                                {ex.sharePct.toFixed(1)}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="mt-2 text-[10px] text-[#A6A6A6]">
                      Collected: {bundle.liquidations.collectedExchanges.join(', ') || '—'}
                      {bundle.liquidations.unavailableExchanges.length > 0
                        ? ` · Unavailable: ${bundle.liquidations.unavailableExchanges
                            .slice(0, 5)
                            .map((u) => u.exchange)
                            .join(', ')}`
                        : ''}
                    </div>
                  </>
                )}
                <SectionMetaFooter meta={bundle.liquidations.meta} />
              </section>

              {/* G. Estimated Liquidation Zones */}
              <section className="border border-[#D4AF37]/40 bg-[#0D0D0D] rounded-lg p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#302719]/70">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-[#F5D76E]" />
                    <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
                      G. {bundle.estimatedLiquidationZones.label}
                    </h2>
                  </div>
                  <StatusBadge status="ESTIMATED" label="ESTIMATED LIQUIDATION ZONES" />
                </div>

                {bundle.estimatedLiquidationZones.zones.length === 0 ? (
                  <div className="mt-3">
                    <UnavailableBanner reason={bundle.estimatedLiquidationZones.assumptions} />
                  </div>
                ) : (
                  <>
                    <div className="mt-3 rounded border border-[#D4AF37]/40 bg-[#1A1710] px-3 py-2 text-[11px] text-[#F5D76E]">
                      <strong>Analytical Model Notice:</strong> {bundle.estimatedLiquidationZones.assumptions}
                    </div>

                    <div className="mt-3 space-y-1.5 max-h-72 overflow-y-auto pr-1 font-mono text-xs">
                      {bundle.estimatedLiquidationZones.zones.map((z, idx) => {
                        const isShort = z.side === 'SHORT_LIQ_ABOVE';
                        return (
                          <div
                            key={`${z.leverageTier}-${z.side}-${idx}`}
                            className={`rounded border px-2.5 py-1.5 flex items-center justify-between gap-2 ${
                              isShort
                                ? 'border-[#00D68F]/25 bg-[#0B1C16]/50'
                                : 'border-[#FF4D5A]/25 bg-[#1F0B0D]/50'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  isShort ? 'bg-[#00D68F]/20 text-[#00D68F]' : 'bg-[#FF4D5A]/20 text-[#FF4D5A]'
                                }`}
                              >
                                {z.leverageTier} {isShort ? 'SHORT LIQ' : 'LONG LIQ'}
                              </span>
                              <span className="text-[#F5F5F5] font-semibold tabular-nums">
                                ${formatPrice(z.price)}
                              </span>
                              <span className="text-[10px] text-[#A6A6A6] tabular-nums">
                                ({z.distancePct >= 0 ? '+' : ''}
                                {z.distancePct}%)
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="w-16 h-1.5 rounded bg-[#050505] overflow-hidden hidden sm:block">
                                <div
                                  className={`h-full ${isShort ? 'bg-[#00D68F]' : 'bg-[#FF4D5A]'}`}
                                  style={{ width: `${Math.min(100, z.intensityScore)}%` }}
                                />
                              </div>
                              <span className="text-[11px] text-[#F5D76E] tabular-nums">
                                {z.estimatedClusterUsd ? formatUsdCompact(z.estimatedClusterUsd) : `Score ${z.intensityScore}`}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
                <SectionMetaFooter meta={bundle.estimatedLiquidationZones.meta} />
              </section>
              </div>
            </div>
          )}

          {/* H. VOLUME ANALYSIS & CVD */}
          {showSection('volume') && (
            <section className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#302719]/70">
                <div className="flex items-center gap-2">
                  <ArrowDownUp className="w-4 h-4 text-[#D4AF37]" />
                  <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
                    H. Volume Analysis &amp; Real Taker CVD
                  </h2>
                </div>
                <div className="flex items-center gap-1.5">
                  <StatusBadge status={bundle.volumeCvd.meta.status} label="VOLUME" />
                  <StatusBadge status={bundle.volumeCvd.cvdMeta.status} label={bundle.volumeCvd.cvdMeta.status === 'LIVE' ? 'REAL CVD' : 'CVD UNAVAILABLE'} />
                </div>
              </div>

              {bundle.volumeCvd.meta.status === 'UNAVAILABLE' && bundle.volumeCvd.cvdMeta.status === 'UNAVAILABLE' ? (
                <div className="mt-3">
                  <UnavailableBanner reason={bundle.volumeCvd.meta.reason} />
                </div>
              ) : (
                <>
                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 font-mono text-xs">
                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">24H FUTURES VOL</div>
                      <div className="mt-1 text-sm font-bold text-[#F5D76E] tabular-nums">
                        {formatUsdCompact(bundle.volumeCvd.futures24hUsd)}
                      </div>
                      <div className="text-[10px] text-[#A6A6A6]">
                        Fut/Spot: {bundle.volumeCvd.futuresToSpotRatio?.toFixed(2) ?? '—'}x
                      </div>
                    </div>

                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">24H SPOT VOL</div>
                      <div className="mt-1 text-sm font-bold text-[#F5F5F5] tabular-nums">
                        {formatUsdCompact(bundle.volumeCvd.spot24hUsd)}
                      </div>
                      <div className="text-[10px] text-[#A6A6A6]">
                        OI/FutVol: {bundle.volumeCvd.oiToFuturesVolRatio?.toFixed(2) ?? '—'}x
                      </div>
                    </div>

                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">TAKER BUY VOL</div>
                      <div className="mt-1 text-sm font-bold text-[#00D68F] tabular-nums">
                        {formatUsdCompact(bundle.volumeCvd.takerBuyVolUsd)}
                      </div>
                      <div className="text-[10px] text-[#A6A6A6]">24-bar Window ({interval})</div>
                    </div>

                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">TAKER SELL VOL</div>
                      <div className="mt-1 text-sm font-bold text-[#FF4D5A] tabular-nums">
                        {formatUsdCompact(bundle.volumeCvd.takerSellVolUsd)}
                      </div>
                      <div className="text-[10px] text-[#A6A6A6]">Real Aggressor Flow</div>
                    </div>

                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">VOL IMBALANCE &amp; CVD</div>
                      <div
                        className={`mt-1 text-sm font-bold tabular-nums ${
                          (bundle.volumeCvd.volumeImbalancePct ?? 0) >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                        }`}
                      >
                        {bundle.volumeCvd.volumeImbalancePct !== null
                          ? `${bundle.volumeCvd.volumeImbalancePct >= 0 ? '+' : ''}${bundle.volumeCvd.volumeImbalancePct.toFixed(2)}%`
                          : 'DATA UNAVAILABLE'}
                      </div>
                      <div className="text-[10px] text-[#F5D76E]">
                        Net CVD: {formatUsdCompact(bundle.volumeCvd.latestCvdUsd)}
                      </div>
                    </div>

                    <div className="rounded border border-[#302719] bg-[#050505] p-2.5">
                      <div className="text-[10px] text-[#A6A6A6]">AGGRESSOR PRESSURE</div>
                      <div className="mt-1 text-xs font-bold text-[#F5F5F5]">
                        {bundle.volumeCvd.aggressorPressure.replace('_', ' ')}
                      </div>
                      <div className="text-[10px] text-[#A6A6A6]">
                        Slope: {bundle.volumeCvd.cvdSlope}
                      </div>
                    </div>
                  </div>

                  {/* Real Delta / CVD Bar Sequence */}
                  {bundle.volumeCvd.cvdSeries.length > 0 ? (
                    <div className="mt-3 rounded border border-[#302719] bg-[#050505] p-3">
                      <div className="flex items-center justify-between text-[10px] font-mono text-[#A6A6A6] mb-2">
                        <span>BAR VOLUME DELTA (TAKER BUY − TAKER SELL, {interval})</span>
                        <span>Source: {bundle.volumeCvd.cvdMeta.source}</span>
                      </div>
                      <div className="flex items-center gap-1 h-16">
                        {(() => {
                          const maxAbs = Math.max(
                            1,
                            ...bundle.volumeCvd.cvdSeries.map((p) => Math.abs(p.deltaUsd))
                          );
                          return bundle.volumeCvd.cvdSeries.map((p) => {
                            const hPct = Math.max(12, Math.round((Math.abs(p.deltaUsd) / maxAbs) * 100));
                            return (
                              <div
                                key={p.timestamp}
                                title={`${new Date(p.timestamp).toLocaleString()} | Delta: ${formatUsdCompact(p.deltaUsd)} | CVD: ${formatUsdCompact(p.cvdUsd)}`}
                                className={`flex-1 rounded-sm ${p.deltaUsd >= 0 ? 'bg-[#00D68F]/80' : 'bg-[#FF4D5A]/80'}`}
                                style={{ height: `${hPct}%` }}
                              />
                            );
                          });
                        })()}
                      </div>
                    </div>
                  ) : (
                    <div className="mt-3">
                      <UnavailableBanner reason={bundle.volumeCvd.cvdMeta.reason} />
                    </div>
                  )}

                  {/* Futures vs Spot Volume by Exchange */}
                  <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono">
                    <div className="rounded border border-[#302719] bg-[#050505] p-3">
                      <div className="text-[10px] text-[#F5D76E] font-semibold mb-2">TOP FUTURES VOLUME EXCHANGES</div>
                      <div className="space-y-1">
                        {bundle.volumeCvd.futuresByExchange.slice(0, 8).map((e) => (
                          <div key={e.exchange} className="flex items-center justify-between">
                            <span className="text-[#F5F5F5]">{e.exchange}</span>
                            <span className="text-[#A6A6A6] tabular-nums">
                              {formatUsdCompact(e.volUsd)} ({e.sharePct.toFixed(1)}%)
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="rounded border border-[#302719] bg-[#050505] p-3">
                      <div className="text-[10px] text-[#00D68F] font-semibold mb-2">TOP SPOT VOLUME EXCHANGES</div>
                      <div className="space-y-1">
                        {bundle.volumeCvd.spotByExchange.slice(0, 8).map((e) => (
                          <div key={e.exchange} className="flex items-center justify-between">
                            <span className="text-[#F5F5F5]">{e.exchange}</span>
                            <span className="text-[#A6A6A6] tabular-nums">
                              {formatUsdCompact(e.volUsd)} ({e.sharePct.toFixed(1)}%)
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              )}
              <SectionMetaFooter meta={bundle.volumeCvd.meta} />
            </section>
          )}

          {/* I. EXCHANGE COMPARISON */}
          {showSection('comparison') && (
            <section className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#302719]/70">
                <div className="flex items-center gap-2">
                  <Database className="w-4 h-4 text-[#D4AF37]" />
                  <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
                    I. Multi-Exchange Comparison Matrix
                  </h2>
                </div>
                <span className="text-[11px] font-mono text-[#A6A6A6]">
                  {bundle.exchangeComparison.length} Venues Compared
                </span>
              </div>

              {bundle.exchangeComparison.length === 0 ? (
                <div className="mt-3">
                  <UnavailableBanner reason="No multi-exchange derivatives matrix available for this symbol." />
                </div>
              ) : (
                <div className="mt-3 overflow-x-auto rounded border border-[#302719] bg-[#050505]">
                  <table className="w-full text-left border-collapse text-xs font-mono">
                    <thead>
                      <tr className="border-b border-[#302719] text-[10px] text-[#A6A6A6]">
                        <th className="py-2 px-3">Exchange</th>
                        <th className="py-2 px-3 text-right">Open Interest</th>
                        <th className="py-2 px-3 text-right">8h Funding</th>
                        <th className="py-2 px-3 text-right">24h Fut Vol</th>
                        <th className="py-2 px-3 text-right">24h Spot Vol</th>
                        <th className="py-2 px-3 text-right">Perp Bid / Ask</th>
                        <th className="py-2 px-3 text-right">Spread (bps)</th>
                        <th className="py-2 px-3 text-right">Acct L%</th>
                        <th className="py-2 px-3 text-right">TopPos L%</th>
                        <th className="py-2 px-3 text-right">24h Liqs</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#302719]/50">
                      {bundle.exchangeComparison.map((row) => (
                        <tr key={row.exchange} className="hover:bg-[#111111]">
                          <td className="py-2 px-3 font-semibold text-[#F5F5F5]">
                            {row.exchange}
                            {row.isStale && (
                              <span className="ml-1.5 text-[9px] text-[#F5D76E]">(STALE)</span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-[#F5D76E]">
                            {row.oiUsd !== null ? formatUsdCompact(row.oiUsd) : '—'}
                            {row.oiSharePct !== null ? ` (${row.oiSharePct.toFixed(1)}%)` : ''}
                          </td>
                          <td
                            className={`py-2 px-3 text-right tabular-nums ${
                              row.fundingRate8h === null
                                ? 'text-[#A6A6A6]'
                                : row.fundingRate8h >= 0
                                ? 'text-[#00D68F]'
                                : 'text-[#FF4D5A]'
                            }`}
                          >
                            {row.fundingRate8h !== null ? formatFundingPct(row.fundingRate8h) : '—'}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-[#F5F5F5]">
                            {row.futuresVol24hUsd !== null ? formatUsdCompact(row.futuresVol24hUsd) : '—'}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-[#A6A6A6]">
                            {row.spotVol24hUsd !== null ? formatUsdCompact(row.spotVol24hUsd) : '—'}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">
                            {row.perpBidUsd !== null || row.perpAskUsd !== null ? (
                              <>
                                <span className="text-[#00D68F]">{formatUsdCompact(row.perpBidUsd)}</span>
                                {' / '}
                                <span className="text-[#FF4D5A]">{formatUsdCompact(row.perpAskUsd)}</span>
                              </>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-[#A6A6A6]">
                            {row.spreadBps !== null ? row.spreadBps.toFixed(3) : '—'}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-[#A6A6A6]">
                            {row.accountLongPct !== null ? `${row.accountLongPct.toFixed(1)}%` : '—'}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-[#A6A6A6]">
                            {row.topPositionLongPct !== null ? `${row.topPositionLongPct.toFixed(1)}%` : '—'}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-[#A6A6A6]">
                            {row.liq24hUsd !== null ? formatUsdCompact(row.liq24hUsd) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
