import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  BellPlus,
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flame,
  Gauge,
  Globe2,
  Info,
  MessageCircle,
  Newspaper,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { APP_THEME_CHANGE_EVENT, loadAppThemeMode, type AppThemeMode } from '../lib/appTheme';
import type {
  MarketInstrument,
  SentimentAlertRule,
  SentimentAnalysisBundle,
  SentimentBias,
  SentimentComparisonItem,
  SentimentHistoryTimeframe,
  SentimentMarketType,
  Timeframe,
} from '../types/trading';

interface SentimentAnalysisViewProps {
  instruments: MarketInstrument[];
  selectedSymbol: string;
  onSymbolChange: (symbol: string) => void;
  onOpenCharts?: () => void;
  onOpenAiAnalysis?: () => void;
  onNotify?: (title: string, detail: string, level: 'info' | 'success' | 'warning') => void;
}

const HISTORY_TF_OPTIONS: SentimentHistoryTimeframe[] = ['1H', '4H', '12H', '24H', '7D', '30D'];
const ALL_CHART_TIMEFRAMES: Timeframe[] = [
  '1m',
  '3m',
  '5m',
  '15m',
  '30m',
  '1H',
  '2H',
  '4H',
  '6H',
  '12H',
  '1D',
  '1W',
  '1M',
];

const MARKET_TABS: Array<{ id: SentimentMarketType; label: string }> = [
  { id: 'ALL', label: 'ALL ASSETS' },
  { id: 'CRYPTO', label: 'CRYPTO' },
  { id: 'FOREX', label: 'FOREX' },
  { id: 'GOLD', label: 'METALS' },
  { id: 'INDEX', label: 'INDICES' },
];

const DEFAULT_COMPARE_SETS: Record<string, string[]> = {
  CROSS: ['BTCUSD', 'ETHUSD', 'EURUSD', 'XAUUSD', 'US100', 'DXY'],
  CRYPTO: ['BTCUSD', 'ETHUSD', 'SOLUSD', 'XRPUSDT', 'BNBUSDT', 'DOGEUSDT', 'SUIUSDT', 'LINKUSDT'],
  FOREX: ['EURUSD', 'GBPUSD', 'USDJPY', 'USDCHF', 'AUDUSD', 'NZDUSD', 'USDCAD', 'EURJPY'],
  METALS_INDICES: ['XAUUSD', 'XAGUSD', 'DXY', 'US100', 'US30', 'NAS100'],
};

function biasBadgeClass(bias: SentimentBias | 'UNAVAILABLE'): string {
  if (bias === 'BULLISH') return 'border-[#00D68F]/40 bg-[#00D68F]/15 text-[#00D68F]';
  if (bias === 'BEARISH') return 'border-[#FF4D5A]/40 bg-[#FF4D5A]/15 text-[#FF4D5A]';
  if (bias === 'NEUTRAL') return 'border-[#D4AF37]/40 bg-[#D4AF37]/15 text-[#F5D76E]';
  return 'border-[#302719] bg-[#141414] text-[#A6A6A6]';
}

function statusPillClass(status: 'LIVE' | 'STALE' | 'ESTIMATED' | 'UNAVAILABLE'): string {
  if (status === 'LIVE') return 'border-[#00D68F]/40 bg-[#00D68F]/10 text-[#00D68F]';
  if (status === 'ESTIMATED') return 'border-[#D4AF37]/40 bg-[#D4AF37]/15 text-[#F5D76E]';
  if (status === 'STALE') return 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#FBBF24]';
  return 'border-[#302719] bg-[#141414] text-[#A6A6A6]';
}

function formatTs(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleString([], {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function defaultSymbolForMarket(
  market: SentimentMarketType,
  instruments: MarketInstrument[],
  current: string
): string {
  const inst = instruments.find((i) => i.symbol === current);
  if (market === 'ALL') return inst ? inst.symbol : instruments[0]?.symbol || 'BTCUSD';
  if (inst && inst.category === market) return inst.symbol;
  if (market === 'CRYPTO') return 'BTCUSD';
  if (market === 'FOREX') return 'EURUSD';
  if (market === 'GOLD') return 'XAUUSD';
  if (market === 'INDEX') return 'US100';
  return 'BTCUSD';
}

export default function SentimentAnalysisView({
  instruments,
  selectedSymbol,
  onSymbolChange,
  onOpenCharts,
  onOpenAiAnalysis,
  onNotify,
}: SentimentAnalysisViewProps) {
  const initialMarket: SentimentMarketType = useMemo(() => {
    const inst = instruments.find((i) => i.symbol === selectedSymbol);
    return inst?.category || 'CRYPTO';
  }, [instruments, selectedSymbol]);

  const [market, setMarket] = useState<SentimentMarketType>(initialMarket);
  const [symbol, setSymbol] = useState<string>(() =>
    defaultSymbolForMarket(initialMarket, instruments, selectedSymbol)
  );
  const [symbolSearch, setSymbolSearch] = useState<string>('');
  const [analysisTf, setAnalysisTf] = useState<Timeframe>('1H');
  const [historyTf, setHistoryTf] = useState<SentimentHistoryTimeframe>('24H');
  const [newsFilter, setNewsFilter] = useState<'ALL' | 'BULLISH' | 'BEARISH' | 'NEUTRAL'>('ALL');
  const [bundle, setBundle] = useState<SentimentAnalysisBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  // Multi-Asset Sentiment Comparison state
  const [comparePreset, setComparePreset] = useState<'CROSS' | 'CRYPTO' | 'FOREX' | 'METALS_INDICES'>('CROSS');
  const [compareItems, setCompareItems] = useState<SentimentComparisonItem[]>([]);
  const [compareLoading, setCompareLoading] = useState(false);

  // Theme listener so SVG renders deeper colors in Light Mode without altering Dark Mode
  const [themeMode, setThemeMode] = useState<AppThemeMode>(() => loadAppThemeMode());
  useEffect(() => {
    const onTheme = (e: Event) => {
      const detail = (e as CustomEvent<AppThemeMode>).detail;
      setThemeMode(detail || loadAppThemeMode());
    };
    window.addEventListener(APP_THEME_CHANGE_EVENT, onTheme);
    return () => window.removeEventListener(APP_THEME_CHANGE_EVENT, onTheme);
  }, []);

  // Alerts state
  const [alerts, setAlerts] = useState<SentimentAlertRule[]>([]);
  const [newAlertCond, setNewAlertCond] = useState<SentimentAlertRule['condition']>('EXTREME_GREED');
  const [newAlertThreshold, setNewAlertThreshold] = useState<number>(75);
  const [creatingAlert, setCreatingAlert] = useState(false);

  const marketSymbols = useMemo(() => {
    const baseList =
      market === 'ALL'
        ? instruments
        : instruments.filter((i) => i.category === market);
    const q = symbolSearch.trim().toLowerCase();
    if (!q) return baseList;
    const filtered = baseList.filter(
      (i) => i.symbol.toLowerCase().includes(q) || i.name.toLowerCase().includes(q)
    );
    return filtered.length > 0 ? filtered : baseList;
  }, [instruments, market, symbolSearch]);

  const quickPresets = useMemo(() => {
    if (market === 'CRYPTO') {
      return ['BTCUSD', 'ETHUSD', 'SOLUSD', 'XRPUSDT', 'BNBUSDT', 'DOGEUSDT', 'SUIUSDT', 'LINKUSDT'];
    }
    if (market === 'FOREX') {
      return ['EURUSD', 'GBPUSD', 'USDJPY', 'USDCHF', 'AUDUSD', 'NZDUSD', 'USDCAD', 'GBPJPY'];
    }
    if (market === 'GOLD') {
      return ['XAUUSD', 'XAGUSD'];
    }
    if (market === 'INDEX') {
      return ['US100', 'US30', 'NAS100', 'DXY'];
    }
    return ['BTCUSD', 'ETHUSD', 'EURUSD', 'GBPUSD', 'XAUUSD', 'US100', 'US30', 'DXY'];
  }, [market]);

  const loadAlerts = useCallback(async () => {
    try {
      const res = await apiFetch<{ alerts: SentimentAlertRule[] }>('/api/sentiment/alerts');
      setAlerts(res.alerts || []);
    } catch {
      // Non-fatal
    }
  }, []);

  const fetchComparison = useCallback(
    async (preset: 'CROSS' | 'CRYPTO' | 'FOREX' | 'METALS_INDICES', tf: Timeframe) => {
      setCompareLoading(true);
      try {
        const syms = (DEFAULT_COMPARE_SETS[preset] || DEFAULT_COMPARE_SETS.CROSS).filter((s) =>
          instruments.some((i) => i.symbol === s)
        );
        const qs = new URLSearchParams({
          symbols: syms.join(','),
          analysisTimeframe: tf,
        });
        const res = await apiFetch<{ items: SentimentComparisonItem[] }>(`/api/sentiment/compare?${qs.toString()}`);
        setCompareItems(res.items || []);
      } catch {
        // Non-fatal
      } finally {
        setCompareLoading(false);
      }
    },
    [instruments]
  );

  const fetchSentiment = useCallback(
    async (opts: { force?: boolean; silent?: boolean } = {}) => {
      if (opts.force) setRefreshing(true);
      else if (!opts.silent) setLoading(true);
      setError('');
      try {
        const qs = new URLSearchParams({
          market,
          symbol,
          timeframe: historyTf,
          analysisTimeframe: analysisTf,
          ...(opts.force ? { refresh: '1' } : {}),
        });
        const res = await apiFetch<{
          bundle: SentimentAnalysisBundle;
          triggeredAlerts?: SentimentAlertRule[];
        }>(`/api/sentiment?${qs.toString()}`);
        setBundle(res.bundle);
        if (res.triggeredAlerts && res.triggeredAlerts.length > 0) {
          for (const a of res.triggeredAlerts) {
            onNotify?.('Sentiment Alert Triggered', a.lastMessage || `${a.symbol} ${a.condition}`, 'warning');
          }
          void loadAlerts();
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load sentiment intelligence');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [analysisTf, historyTf, loadAlerts, market, onNotify, symbol]
  );

  useEffect(() => {
    void fetchSentiment();
    void loadAlerts();
  }, [fetchSentiment, loadAlerts]);

  useEffect(() => {
    void fetchComparison(comparePreset, analysisTf);
  }, [analysisTf, comparePreset, fetchComparison]);

  useEffect(() => {
    const timer = setInterval(() => {
      void fetchSentiment({ silent: true });
    }, 60_000);
    return () => clearInterval(timer);
  }, [fetchSentiment]);

  const handleMarketSwitch = (nextMarket: SentimentMarketType) => {
    setMarket(nextMarket);
    const nextSym = defaultSymbolForMarket(nextMarket, instruments, symbol);
    setSymbol(nextSym);
    onSymbolChange(nextSym);
  };

  const handleSymbolSelect = (nextSym: string) => {
    setSymbol(nextSym);
    onSymbolChange(nextSym);
  };

  const handleCreateAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingAlert(true);
    try {
      const res = await apiFetch<{ alert: SentimentAlertRule }>('/api/sentiment/alerts', {
        method: 'POST',
        body: JSON.stringify({
          market: bundle?.category || market,
          symbol,
          condition: newAlertCond,
          threshold: newAlertThreshold,
        }),
      });
      setAlerts((prev) => [res.alert, ...prev]);
      onNotify?.('Sentiment Alert Saved', `${symbol} (${newAlertCond} @ ${newAlertThreshold})`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create sentiment alert');
    } finally {
      setCreatingAlert(false);
    }
  };

  const handleDeleteAlert = async (id: string) => {
    try {
      await apiFetch(`/api/sentiment/alerts/${id}`, { method: 'DELETE' });
      setAlerts((prev) => prev.filter((a) => a.id !== id));
    } catch {
      // Ignore
    }
  };

  const filteredNews = useMemo(() => {
    const items = bundle?.news.items || [];
    if (newsFilter === 'ALL') return items;
    return items.filter((n) => n.classification === newsFilter);
  }, [bundle, newsFilter]);

  // SVG Chart geometry for Sentiment History
  const historyChartSvg = useMemo(() => {
    const pts = bundle?.history || [];
    if (pts.length === 0) return null;
    const width = 620;
    const height = 150;
    const padX = 16;
    const padY = 16;
    const innerW = width - padX * 2;
    const innerH = height - padY * 2;

    const coords = pts.map((p, idx) => {
      const x = pts.length === 1 ? padX + innerW / 2 : padX + (idx / (pts.length - 1)) * innerW;
      const y = padY + ((100 - Math.max(0, Math.min(100, p.score))) / 100) * innerH;
      return { x, y, point: p };
    });

    const linePath = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
    const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(height - padY).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(height - padY).toFixed(1)} Z`;

    return { width, height, padY, coords, linePath, areaPath };
  }, [bundle]);

  const isLight = themeMode === 'light';
  const dash = bundle?.dashboard;
  const activeCategory = bundle?.category || (market === 'ALL' ? 'CRYPTO' : market);
  const scoreColor =
    !dash
      ? 'text-[#F5D76E]'
      : dash.score >= 58
      ? 'text-[#00D68F]'
      : dash.score <= 42
      ? 'text-[#FF4D5A]'
      : 'text-[#F5D76E]';

  return (
    <div className="space-y-4">
      {/* Top Bar: Market Selector (ALL / CRYPTO / FOREX / METALS / INDICES), All Instruments, All 13 Timeframes */}
      <div className="bg-[#0D0D0D] border border-[#302719] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center">
              <Gauge className="w-5 h-5 text-[#F5D76E]" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-[#F5F5F5]">
                SENTIMENT ANALYSIS
              </h1>
              <p className="text-[11px] text-[#A6A6A6]">
                Multi-asset sentiment across {instruments.length} instruments &amp; 13 timeframes ({analysisTf} active)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Market Category Selector */}
            <div className="flex flex-wrap rounded-lg border border-[#302719] bg-[#050505] p-0.5">
              {MARKET_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleMarketSwitch(tab.id)}
                  className={`px-2.5 py-1.5 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                    market === tab.id
                      ? 'bg-[#D4AF37] text-[#050505]'
                      : 'text-[#A6A6A6] hover:text-[#F5D76E]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Searchable Instrument Selector */}
            <div className="flex items-center gap-1 bg-[#050505] border border-[#302719] rounded-lg px-2 h-8">
              <Search className="w-3.5 h-3.5 text-[#A6A6A6]" />
              <input
                type="text"
                value={symbolSearch}
                onChange={(e) => setSymbolSearch(e.target.value)}
                placeholder="Filter symbol..."
                className="w-24 bg-transparent text-[11px] text-[#F5F5F5] placeholder:text-[#787878] focus:outline-none"
              />
            </div>

            <select
              value={symbol}
              onChange={(e) => handleSymbolSelect(e.target.value)}
              className="h-8 px-2.5 rounded-lg bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
            >
              {marketSymbols.map((inst) => (
                <option key={inst.symbol} value={inst.symbol}>
                  {inst.symbol} ({inst.category}) — {inst.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void fetchSentiment({ force: true })}
              disabled={refreshing}
              className="h-8 px-3 rounded-lg border border-[#302719] bg-[#141414] hover:border-[#D4AF37] text-xs text-[#F5D76E] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>

            {onOpenCharts && (
              <button
                type="button"
                onClick={onOpenCharts}
                className="h-8 px-3 rounded-lg border border-[#302719] bg-[#141414] hover:border-[#D4AF37] text-xs text-[#F5F5F5] cursor-pointer"
              >
                Live Chart
              </button>
            )}
            {onOpenAiAnalysis && (
              <button
                type="button"
                onClick={onOpenAiAnalysis}
                className="h-8 px-3 rounded-lg bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Run AH AI Analysis
              </button>
            )}
          </div>
        </div>

        {/* All 13 Timeframes Bar */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#302719]/60">
          <span className="text-[10px] font-mono uppercase text-[#A6A6A6] mr-1">Timeframe:</span>
          {ALL_CHART_TIMEFRAMES.map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => setAnalysisTf(tf)}
              className={`px-2 py-0.5 rounded text-[11px] font-mono border transition-colors cursor-pointer ${
                analysisTf === tf
                  ? 'border-[#D4AF37] bg-[#D4AF37] text-[#050505] font-bold'
                  : 'border-[#302719] bg-[#050505] text-[#A6A6A6] hover:text-[#F5F5F5]'
              }`}
            >
              {tf}
            </button>
          ))}
        </div>

        {/* Quick Preset Symbols Strip */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#302719]/40">
          <span className="text-[10px] font-mono uppercase text-[#A6A6A6] mr-1">Quick Assets:</span>
          {quickPresets.map((sym) => (
            <button
              key={sym}
              type="button"
              onClick={() => handleSymbolSelect(sym)}
              className={`px-2 py-0.5 rounded text-[11px] font-mono border transition-colors cursor-pointer ${
                symbol === sym
                  ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F5D76E] font-semibold'
                  : 'border-[#302719] bg-[#050505] text-[#A6A6A6] hover:text-[#F5F5F5]'
              }`}
            >
              {sym}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#FF4D5A]/40 bg-[#FF4D5A]/10 px-4 py-3 text-xs text-[#FF8A93] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && !bundle ? (
        <div className="bg-[#0D0D0D] border border-[#302719] rounded-xl p-10 text-center text-xs text-[#A6A6A6]">
          Loading verified sentiment feeds for {symbol} ({analysisTf})...
        </div>
      ) : bundle && dash ? (
        <>
          {/* 1. SENTIMENT DASHBOARD OVERVIEW */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Main Composite Gauge & Breakdown */}
            <div className="lg:col-span-5 bg-[#0D0D0D] border border-[#302719] rounded-xl p-4 space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-[#F5F5F5]">{bundle.symbol}</span>
                    <span className="px-1.5 py-0.5 rounded border border-[#302719] bg-[#141414] text-[9px] font-mono text-[#F5D76E]">
                      {bundle.category} · {bundle.analysisTimeframe}
                    </span>
                    <span className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${biasBadgeClass(dash.overallBias)}`}>
                      {dash.overallBias}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#A6A6A6] mt-0.5">
                    {bundle.instrumentName} · Updated {formatTs(bundle.updatedAt)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-mono font-bold text-[#F5F5F5]">
                    {bundle.price !== null ? bundle.price.toLocaleString('en-US', { maximumFractionDigits: 5 }) : '—'}
                  </div>
                  {bundle.priceChange24hPct !== null && (
                    <div
                      className={`text-[11px] font-mono ${
                        bundle.priceChange24hPct >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                      }`}
                    >
                      {bundle.priceChange24hPct >= 0 ? '+' : ''}
                      {bundle.priceChange24hPct.toFixed(2)}% (24h)
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 items-center bg-[#050505] border border-[#302719] rounded-lg p-3">
                <div>
                  <div className="text-[10px] font-mono uppercase text-[#A6A6A6]">Sentiment Score</div>
                  <div className={`text-3xl font-mono font-bold ${scoreColor}`}>
                    {dash.score}
                    <span className="text-xs text-[#A6A6A6]">/100</span>
                  </div>
                  <div className="text-xs text-[#F5D76E] font-medium mt-0.5">{dash.marketMood}</div>
                </div>

                <div className="space-y-1 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="text-[#A6A6A6]">Strength</span>
                    <span className="font-mono font-semibold text-[#F5D76E]">
                      {dash.strengthLabel} ({dash.strengthPct}%)
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#A6A6A6]">Confidence</span>
                    <span className="font-mono font-semibold text-[#00D68F]">
                      {dash.confidenceLevel}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#A6A6A6]">Trend</span>
                    <span
                      className={`font-mono font-semibold flex items-center gap-1 ${
                        dash.trendDirection === 'RISING'
                          ? 'text-[#00D68F]'
                          : dash.trendDirection === 'FALLING'
                          ? 'text-[#FF4D5A]'
                          : 'text-[#F5D76E]'
                      }`}
                    >
                      {dash.trendDirection === 'RISING' ? (
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      ) : dash.trendDirection === 'FALLING' ? (
                        <ArrowDownRight className="w-3.5 h-3.5" />
                      ) : null}
                      {dash.trendDirection} ({dash.trendDelta >= 0 ? '+' : ''}{dash.trendDelta})
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#A6A6A6]">Coverage</span>
                    <span className="font-mono text-[#F5F5F5]">
                      {dash.connectedSourcesCount}/{dash.totalSourcesCount} ({dash.coveragePct}%)
                    </span>
                  </div>
                </div>
              </div>

              {/* Bullish / Neutral / Bearish Distribution */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] font-mono">
                  <span className="text-[#00D68F]">Bullish {dash.bullishPct}%</span>
                  <span className="text-[#F5D76E]">Neutral {dash.neutralPct}%</span>
                  <span className="text-[#FF4D5A]">Bearish {dash.bearishPct}%</span>
                </div>
                <div className="h-2.5 rounded-full overflow-hidden flex bg-[#141414] border border-[#302719]">
                  <div className="bg-[#00D68F]" style={{ width: `${dash.bullishPct}%` }} />
                  <div className="bg-[#D4AF37]" style={{ width: `${dash.neutralPct}%` }} />
                  <div className="bg-[#FF4D5A]" style={{ width: `${dash.bearishPct}%` }} />
                </div>
              </div>

              {/* Explicit Sentiment Score vs Win Probability Distinction */}
              <div className="rounded border border-[#D4AF37]/40 bg-[#1A1710] px-2.5 py-2 flex items-start gap-1.5 text-[10px] text-[#F5D76E]">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#D4AF37]" />
                <span>{dash.probabilityDisclaimer}</span>
              </div>

              {/* Component Weights */}
              <div className="space-y-1.5 pt-1 border-t border-[#302719]/60">
                <div className="text-[10px] font-mono uppercase text-[#A6A6A6]">
                  Source Coverage & Calculation Methodology
                </div>
                <div className="space-y-1">
                  {dash.componentWeights.map((comp) => (
                    <div key={comp.component} className="flex items-center justify-between text-[11px] gap-2">
                      <span className="text-[#F5F5F5] truncate">{comp.component} ({comp.weightPct}%)</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`px-1.5 py-0.2 rounded border text-[9px] font-mono ${statusPillClass(comp.status)}`}>
                          {comp.status}
                        </span>
                        <span className="font-mono w-9 text-right text-[#F5D76E]">
                          {comp.contributionScore !== null ? comp.contributionScore : '—'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
                <p className="text-[10px] text-[#A6A6A6] leading-relaxed pt-1">{dash.methodology}</p>
              </div>
            </div>

            {/* Multi-Timeframe Matrix + Sentiment Trend Over Time + AH AI Integration Card */}
            <div className="lg:col-span-7 flex flex-col gap-4">
              {/* Timeframe Breakdown Strip */}
              <div className="bg-[#0D0D0D] border border-[#302719] rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-[#D4AF37]" />
                    <h2 className="text-xs font-bold uppercase tracking-wider text-[#F5D76E]">
                      Multi-Timeframe Sentiment Alignment ({bundle.symbol})
                    </h2>
                  </div>
                  <span className="text-[10px] font-mono text-[#A6A6A6]">Click any TF to switch</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                  {bundle.multiTimeframeMatrix.map((row) => (
                    <button
                      key={row.timeframe}
                      type="button"
                      onClick={() => setAnalysisTf(row.timeframe)}
                      className={`text-left rounded-lg border p-2 transition-colors cursor-pointer ${
                        row.timeframe === analysisTf
                          ? 'border-[#D4AF37] bg-[#1A1710]'
                          : 'border-[#302719] bg-[#050505] hover:border-[#D4AF37]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="font-bold text-[#F5F5F5]">{row.timeframe}</span>
                        <span className="font-bold text-[#F5D76E]">{row.score}</span>
                      </div>
                      <div
                        className={`mt-1 text-[10px] font-mono font-semibold ${
                          row.bias === 'BULLISH'
                            ? 'text-[#00D68F]'
                            : row.bias === 'BEARISH'
                            ? 'text-[#FF4D5A]'
                            : 'text-[#F5D76E]'
                        }`}
                      >
                        {row.bias} · {row.strengthLabel}
                      </div>
                      <div className="text-[9px] font-mono text-[#A6A6A6] mt-0.5">
                        {row.priceMomentumPct !== null
                          ? `Mom ${row.priceMomentumPct >= 0 ? '+' : ''}${row.priceMomentumPct}%`
                          : 'Feeds only'}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-[#0D0D0D] border border-[#302719] rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Activity className="w-4 h-4 text-[#D4AF37]" />
                    <h2 className="text-xs font-bold uppercase tracking-wider text-[#F5D76E]">
                      Sentiment Trend Over Time
                    </h2>
                  </div>
                  <div className="flex items-center gap-1 bg-[#050505] border border-[#302719] rounded p-0.5">
                    {HISTORY_TF_OPTIONS.map((tf) => (
                      <button
                        key={tf}
                        type="button"
                        onClick={() => setHistoryTf(tf)}
                        className={`px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer ${
                          historyTf === tf
                            ? 'bg-[#D4AF37] text-[#050505] font-semibold'
                            : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
                        }`}
                      >
                        {tf}
                      </button>
                    ))}
                  </div>
                </div>

                {historyChartSvg && bundle.history.length > 0 ? (
                  <div className="bg-[#050505] border border-[#302719] rounded-lg p-2">
                    <svg
                      viewBox={`0 0 ${historyChartSvg.width} ${historyChartSvg.height}`}
                      className="w-full h-36 overflow-visible"
                    >
                      <defs>
                        <linearGradient id="sentAreaGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={isLight ? '#8F6500' : '#D4AF37'} stopOpacity={isLight ? '0.42' : '0.35'} />
                          <stop offset="100%" stopColor={isLight ? '#8F6500' : '#D4AF37'} stopOpacity="0.03" />
                        </linearGradient>
                      </defs>
                      {[25, 50, 75].map((lvl) => {
                        const y = 16 + ((100 - lvl) / 100) * (historyChartSvg.height - 32);
                        return (
                          <g key={lvl}>
                            <line
                              x1="16"
                              y1={y}
                              x2={historyChartSvg.width - 16}
                              y2={y}
                              stroke={isLight ? '#C9B88B' : '#302719'}
                              strokeDasharray="3 3"
                              strokeWidth="1"
                            />
                            <text x="2" y={y + 3} fontSize="9" fill={isLight ? '#1F2937' : '#A6A6A6'} fontFamily="monospace">
                              {lvl}
                            </text>
                          </g>
                        );
                      })}
                      {bundle.history.length > 1 && (
                        <>
                          <path d={historyChartSvg.areaPath} fill="url(#sentAreaGrad)" />
                          <path d={historyChartSvg.linePath} fill="none" stroke={isLight ? '#784F00' : '#F5D76E'} strokeWidth="2.2" />
                        </>
                      )}
                      {historyChartSvg.coords.map((c, idx) => (
                        <circle
                          key={`${c.point.timestamp}-${idx}`}
                          cx={c.x}
                          cy={c.y}
                          r={bundle.history.length === 1 ? 5 : 3.2}
                          fill={
                            c.point.score >= 58
                              ? isLight ? '#005F3F' : '#00D68F'
                              : c.point.score <= 42
                              ? isLight ? '#991B1B' : '#FF4D5A'
                              : isLight ? '#784F00' : '#F5D76E'
                          }
                        >
                          <title>{`${formatTs(c.point.timestamp)} — Score ${c.point.score}/100`}</title>
                        </circle>
                      ))}
                    </svg>
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#A6A6A6] px-2 pt-1">
                      <span>Start: {formatTs(bundle.history[0]?.timestamp)}</span>
                      <span>{bundle.history.length} recorded snapshot{bundle.history.length > 1 ? 's' : ''}</span>
                      <span>Latest: {formatTs(bundle.history[bundle.history.length - 1]?.timestamp)}</span>
                    </div>
                  </div>
                ) : (
                  <div className="bg-[#050505] border border-[#302719] rounded-lg p-6 text-center text-xs text-[#A6A6A6]">
                    Recording initial live snapshot. Historical curve populates automatically across intervals.
                  </div>
                )}
              </div>

              {/* AH AI Engine Integration Card */}
              <div className="bg-[#0D0D0D] border border-[#302719] rounded-xl p-4 space-y-2.5 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#D4AF37]" />
                    <h2 className="text-xs font-bold uppercase tracking-wider text-[#F5D76E]">
                      AH AI Engine Integration ({analysisTf})
                    </h2>
                  </div>
                  <span className={`px-2 py-0.5 rounded border text-[10px] font-mono ${statusPillClass(bundle.aiIntegration.freshnessStatus)}`}>
                    {bundle.aiIntegration.dataCoverageLabel}
                  </span>
                </div>
                <p className="text-xs text-[#F5F5F5]">{bundle.aiIntegration.summary}</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11px]">
                  <div className="bg-[#050505] border border-[#302719] rounded-lg p-2.5 space-y-1">
                    <div className="text-[10px] font-mono uppercase text-[#00D68F]">Supporting Sentiment Factors</div>
                    {bundle.aiIntegration.supportingReasons.length > 0 ? (
                      bundle.aiIntegration.supportingReasons.map((r, i) => (
                        <div key={i} className="text-[#F5F5F5] flex items-start gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#00D68F] shrink-0 mt-0.5" />
                          <span>{r}</span>
                        </div>
                      ))
                    ) : (
                      <div className="text-[#A6A6A6]">No strong directional sentiment tailwind active.</div>
                    )}
                  </div>
                  <div className="bg-[#050505] border border-[#302719] rounded-lg p-2.5 space-y-1">
                    <div className="text-[10px] font-mono uppercase text-[#F59E0B]">Divergence / Contrarian Warnings</div>
                    {bundle.aiIntegration.warningReasons.length > 0 ? (
                      bundle.aiIntegration.warningReasons.map((w, i) => (
                        <div key={i} className="text-[#F5D76E] flex items-start gap-1.5">
                          <ShieldAlert className="w-3.5 h-3.5 text-[#F59E0B] shrink-0 mt-0.5" />
                          <span>{w}</span>
                        </div>
                      ))
                    ) : (
                      <div className="text-[#A6A6A6]">No extreme crowding or contrarian divergence flags.</div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 2. RETAIL SENTIMENT, INSTITUTIONAL SENTIMENT & FEAR/GREED */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Retail Sentiment */}
            <div className="bg-[#0D0D0D] border border-[#302719] rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#D4AF37]" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#F5D76E]">
                    Retail Sentiment
                  </h2>
                </div>
                <span className={`px-2 py-0.5 rounded border text-[10px] font-mono ${statusPillClass(bundle.retail.meta.status)}`}>
                  {bundle.retail.meta.status}
                </span>
              </div>

              {bundle.retail.available && bundle.retail.longPct !== null && bundle.retail.shortPct !== null ? (
                <>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs font-mono">
                      <span className="text-[#00D68F]">Long {bundle.retail.longPct.toFixed(1)}%</span>
                      <span className="text-[#A6A6A6]">L/S {bundle.retail.longShortRatio?.toFixed(2) ?? '—'}</span>
                      <span className="text-[#FF4D5A]">Short {bundle.retail.shortPct.toFixed(1)}%</span>
                    </div>
                    <div className="h-3 rounded-full overflow-hidden flex bg-[#141414] border border-[#302719]">
                      <div className="bg-[#00D68F]" style={{ width: `${bundle.retail.longPct}%` }} />
                      <div className="bg-[#FF4D5A]" style={{ width: `${bundle.retail.shortPct}%` }} />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px] bg-[#050505] border border-[#302719] rounded-lg p-2.5">
                    <div>
                      <div className="text-[10px] text-[#A6A6A6]">Positioning Shift</div>
                      <div className="font-mono font-semibold text-[#F5F5F5]">
                        {bundle.retail.changePct !== null
                          ? `${bundle.retail.changePct >= 0 ? '+' : ''}${bundle.retail.changePct}%`
                          : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#A6A6A6]">Contrarian Signal</div>
                      <div className="font-mono font-semibold text-[#F5D76E]">
                        {bundle.retail.contrarianSignal.replace(/_/g, ' ')}
                      </div>
                    </div>
                  </div>

                  <p className="text-[11px] text-[#F5F5F5]">{bundle.retail.crowdLabel}</p>

                  {bundle.retail.venues.length > 0 && (
                    <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                      {bundle.retail.venues.map((v) => (
                        <div key={v.venue} className="flex items-center justify-between text-[11px] font-mono border-b border-[#302719]/40 pb-1">
                          <span className="text-[#A6A6A6]">{v.venue}</span>
                          <span className="text-[#F5F5F5]">
                            {v.longPct.toFixed(1)}%L / {v.shortPct.toFixed(1)}%S ({v.ratio.toFixed(2)})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="bg-[#050505] border border-[#302719] rounded-lg p-3 space-y-1.5 text-xs">
                  <div className="font-semibold text-[#F5D76E]">{bundle.retail.crowdLabel}</div>
                  <p className="text-[11px] text-[#A6A6A6] leading-relaxed">
                    {bundle.retail.meta.unavailableReason}
                  </p>
                </div>
              )}

              <div className="text-[10px] text-[#A6A6A6] bg-[#141414] border border-[#302719] rounded p-2 flex items-start gap-1.5">
                <Info className="w-3.5 h-3.5 text-[#D4AF37] shrink-0 mt-0.5" />
                <span>{bundle.retail.brokerDisclaimer}</span>
              </div>
            </div>

            {/* Institutional Sentiment (COT / Top Trader / Futures) */}
            <div className="bg-[#0D0D0D] border border-[#302719] rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#D4AF37]" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#F5D76E]">
                    Institutional Sentiment
                  </h2>
                </div>
                <span className={`px-2 py-0.5 rounded border text-[10px] font-mono ${statusPillClass(bundle.institutional.meta.status)}`}>
                  {bundle.institutional.meta.status}
                </span>
              </div>

              <div className="flex items-center justify-between text-xs bg-[#050505] border border-[#302719] rounded-lg p-2.5">
                <div>
                  <div className="text-[10px] text-[#A6A6A6]">Institutional Bias</div>
                  <div className="font-mono font-bold text-[#F5F5F5]">
                    {bundle.institutional.cotMarketName || bundle.institutional.meta.source}
                  </div>
                </div>
                <span className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${biasBadgeClass(bundle.institutional.bias)}`}>
                  {bundle.institutional.bias}
                </span>
              </div>

              {activeCategory !== 'CRYPTO' ? (
                <div className="grid grid-cols-2 gap-2 text-[11px] bg-[#050505] border border-[#302719] rounded-lg p-2.5">
                  <div>
                    <div className="text-[10px] text-[#A6A6A6]">Non-Comm (Specs) Net</div>
                    <div className={`font-mono font-semibold ${(bundle.institutional.nonCommercialNet ?? 0) >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'}`}>
                      {bundle.institutional.nonCommercialNet !== null ? bundle.institutional.nonCommercialNet.toLocaleString() : '—'}
                    </div>
                    <div className="text-[10px] text-[#A6A6A6]">
                      L {bundle.institutional.nonCommercialLong?.toLocaleString() ?? '—'} / S {bundle.institutional.nonCommercialShort?.toLocaleString() ?? '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#A6A6A6]">Commercial Hedgers Net</div>
                    <div className={`font-mono font-semibold ${(bundle.institutional.commercialNet ?? 0) >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'}`}>
                      {bundle.institutional.commercialNet !== null ? bundle.institutional.commercialNet.toLocaleString() : '—'}
                    </div>
                    <div className="text-[10px] text-[#A6A6A6]">
                      OI {bundle.institutional.openInterestContracts?.toLocaleString() ?? '—'} contracts
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2 text-[11px] bg-[#050505] border border-[#302719] rounded-lg p-2.5">
                  <div>
                    <div className="text-[10px] text-[#A6A6A6]">Top Trader Long %</div>
                    <div className="font-mono font-semibold text-[#00D68F]">
                      {bundle.institutional.topTraderLongPct !== null ? `${bundle.institutional.topTraderLongPct.toFixed(1)}%` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#A6A6A6]">Top Trader Ratio</div>
                    <div className="font-mono font-semibold text-[#F5D76E]">
                      {bundle.institutional.topTraderRatio !== null ? bundle.institutional.topTraderRatio.toFixed(2) : '—'}
                    </div>
                  </div>
                </div>
              )}

              <p className="text-[11px] text-[#A6A6A6]">{bundle.institutional.futuresFlowNote}</p>

              <div className="text-[10px] text-[#FBBF24] bg-[#F59E0B]/10 border border-[#F59E0B]/30 rounded p-2 flex items-start gap-1.5">
                <Clock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  {bundle.institutional.reportDate ? `Report Date: ${bundle.institutional.reportDate} · ` : ''}
                  {bundle.institutional.delayDisclosure}
                </span>
              </div>
            </div>

            {/* Fear & Greed / Macro Risk Mood */}
            <div className="bg-[#0D0D0D] border border-[#302719] rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Flame className="w-4 h-4 text-[#D4AF37]" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#F5D76E]">
                    {bundle.fearGreed.isCryptoNative ? 'Crypto Fear & Greed Index' : 'Macro Risk Appetite Mood'}
                  </h2>
                </div>
                <span className={`px-2 py-0.5 rounded border text-[10px] font-mono ${statusPillClass(bundle.fearGreed.meta.status)}`}>
                  {bundle.fearGreed.isCryptoNative ? bundle.fearGreed.meta.status : 'INTERNAL ESTIMATE'}
                </span>
              </div>

              {bundle.fearGreed.available && bundle.fearGreed.value !== null ? (
                <div className="bg-[#050505] border border-[#302719] rounded-lg p-3 space-y-2.5">
                  <div className="flex items-baseline justify-between">
                    <div className="text-3xl font-mono font-bold text-[#F5D76E]">
                      {bundle.fearGreed.value}
                      <span className="text-xs text-[#A6A6A6]">/100</span>
                    </div>
                    <span className="text-xs font-semibold text-[#F5F5F5]">
                      {bundle.fearGreed.classification}
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-gradient-to-r from-[#FF4D5A] via-[#D4AF37] to-[#00D68F] relative">
                    <div
                      className="absolute -top-1 w-3 h-4.5 rounded-sm bg-[#F5F5F5] border border-[#050505]"
                      style={{ left: `calc(${Math.max(2, Math.min(98, bundle.fearGreed.value))}% - 6px)` }}
                    />
                  </div>
                  <div className="flex justify-between text-[10px] font-mono text-[#A6A6A6]">
                    <span>0 Extreme Fear</span>
                    <span>50 Neutral</span>
                    <span>100 Extreme Greed</span>
                  </div>
                  {bundle.fearGreed.previousValue !== null && (
                    <div className="text-[11px] font-mono text-[#A6A6A6]">
                      Previous: {bundle.fearGreed.previousValue} ({(bundle.fearGreed.change ?? 0) >= 0 ? '+' : ''}
                      {bundle.fearGreed.change ?? 0})
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-[#050505] border border-[#302719] rounded-lg p-4 text-xs text-[#A6A6A6]">
                  {bundle.fearGreed.meta.unavailableReason || 'Sentiment gauge temporarily unavailable.'}
                </div>
              )}

              <p className="text-[10px] text-[#A6A6A6] leading-relaxed">
                {bundle.fearGreed.meta.methodologyNote}
              </p>
            </div>
          </div>

          {/* 3. MULTI-ASSET SENTIMENT COMPARISON (CROSS-MARKET / RETAIL VS INST / PRICE VS SENTIMENT) */}
          <div className="bg-[#0D0D0D] border border-[#302719] rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Scale className="w-4 h-4 text-[#D4AF37]" />
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#F5D76E]">
                    Multi-Asset &amp; Cross-Market Sentiment Comparison ({analysisTf})
                  </h2>
                  <p className="text-[10px] text-[#A6A6A6]">
                    Compare Coins, Forex pairs, Metals &amp; Indices · Retail vs Institutional positioning · Price vs Sentiment divergences
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'CROSS', label: 'Cross-Market' },
                    { id: 'CRYPTO', label: 'Top Crypto' },
                    { id: 'FOREX', label: 'Forex Majors' },
                    { id: 'METALS_INDICES', label: 'Metals & Indices' },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setComparePreset(preset.id)}
                    className={`px-2.5 py-1 rounded text-[10px] font-mono border cursor-pointer ${
                      comparePreset === preset.id
                        ? 'border-[#D4AF37] bg-[#D4AF37] text-[#050505] font-bold'
                        : 'border-[#302719] bg-[#050505] text-[#A6A6A6] hover:text-[#F5F5F5]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {compareLoading && compareItems.length === 0 ? (
              <div className="bg-[#050505] border border-[#302719] rounded-lg p-6 text-center text-xs text-[#A6A6A6]">
                Comparing verified multi-asset sentiment ({analysisTf})...
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse font-mono text-[11px]">
                  <thead>
                    <tr className="border-b border-[#302719] text-[#A6A6A6] text-[10px]">
                      <th className="py-2 pr-3">ASSET</th>
                      <th className="py-2 px-2">PRICE / 24H</th>
                      <th className="py-2 px-2">SENTIMENT ({analysisTf})</th>
                      <th className="py-2 px-2">STRENGTH / CONF</th>
                      <th className="py-2 px-2">RETAIL VS INST</th>
                      <th className="py-2 px-2">DIVERGENCE / CROWD</th>
                    </tr>
                  </thead>
                  <tbody>
                    {compareItems.map((row) => (
                      <tr
                        key={row.symbol}
                        onClick={() => {
                          setMarket(row.category);
                          handleSymbolSelect(row.symbol);
                        }}
                        className={`border-b border-[#302719]/40 cursor-pointer transition-colors ${
                          row.symbol === symbol ? 'bg-[#1A1710]' : 'hover:bg-[#141414]'
                        }`}
                      >
                        <td className="py-2 pr-3">
                          <div className="font-bold text-[#F5F5F5]">{row.symbol}</div>
                          <div className="text-[9px] text-[#A6A6A6]">{row.category}</div>
                        </td>
                        <td className="py-2 px-2">
                          <div className="text-[#F5F5F5]">
                            {row.price !== null ? row.price.toLocaleString('en-US', { maximumFractionDigits: 4 }) : '—'}
                          </div>
                          {row.priceChange24hPct !== null && (
                            <div className={row.priceChange24hPct >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'}>
                              {row.priceChange24hPct >= 0 ? '+' : ''}
                              {row.priceChange24hPct.toFixed(2)}%
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-2">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-[#F5D76E]">{row.score}/100</span>
                            <span className={`px-1.5 py-0.5 rounded border text-[9px] ${biasBadgeClass(row.bias)}`}>
                              {row.bias}
                            </span>
                          </div>
                        </td>
                        <td className="py-2 px-2">
                          <div className="text-[#F5F5F5]">{row.strengthLabel}</div>
                          <div className="text-[9px] text-[#A6A6A6]">
                            {row.confidenceLevel} ({row.coveragePct}%)
                          </div>
                        </td>
                        <td className="py-2 px-2">
                          <div className="text-[#A6A6A6]">
                            Retail: {row.retailLongPct !== null ? `${row.retailLongPct.toFixed(1)}% L` : 'OTC N/A'}
                          </div>
                          <div className="text-[#F5D76E]">Inst: {row.institutionalBias}</div>
                        </td>
                        <td className="py-2 px-2 max-w-[260px]">
                          {row.topDivergenceNote ? (
                            <span className={row.hasHighDivergence ? 'text-[#FF4D5A] font-semibold' : 'text-[#F5D76E]'}>
                              {row.topDivergenceNote}
                            </span>
                          ) : (
                            <span className="text-[#A6A6A6]">Aligned ({row.newsBias} news)</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 4. CURRENCY STRENGTH MATRIX (FOREX/GOLD/INDEX) + SENTIMENT DIVERGENCES */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {activeCategory !== 'CRYPTO' && bundle.currencyStrength.length > 0 && (
              <div className="lg:col-span-6 bg-[#0D0D0D] border border-[#302719] rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Globe2 className="w-4 h-4 text-[#D4AF37]" />
                    <h2 className="text-xs font-bold uppercase tracking-wider text-[#F5D76E]">
                      Currency Strength Matrix (8 G10)
                    </h2>
                  </div>
                  <span className="text-[10px] font-mono text-[#A6A6A6]">Live Cross-Pair Basket</span>
                </div>
                <div className="space-y-2">
                  {bundle.currencyStrength.map((c) => {
                    const barColor =
                      c.bias === 'STRONG' ? 'bg-[#00D68F]' : c.bias === 'WEAK' ? 'bg-[#FF4D5A]' : 'bg-[#D4AF37]';
                    return (
                      <div key={c.currency} className="flex items-center gap-3 text-xs">
                        <span className="w-10 font-mono font-bold text-[#F5F5F5]">
                          #{c.rank} {c.currency}
                        </span>
                        <div className="flex-1 h-2.5 rounded-full bg-[#141414] border border-[#302719] overflow-hidden">
                          <div className={`h-full ${barColor}`} style={{ width: `${c.score}%` }} />
                        </div>
                        <span className="w-12 text-right font-mono text-[#F5D76E]">{c.score.toFixed(1)}</span>
                        <span
                          className={`w-16 text-right font-mono text-[11px] ${
                            c.change24hPct >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                          }`}
                        >
                          {c.change24hPct >= 0 ? '+' : ''}
                          {c.change24hPct.toFixed(2)}%
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className={`${activeCategory !== 'CRYPTO' && bundle.currencyStrength.length > 0 ? 'lg:col-span-6' : 'lg:col-span-12'} bg-[#0D0D0D] border border-[#302719] rounded-xl p-4 space-y-3`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Scale className="w-4 h-4 text-[#D4AF37]" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#F5D76E]">
                    Sentiment Divergences & Crowd Extremes
                  </h2>
                </div>
                <span className="text-[10px] font-mono text-[#A6A6A6]">
                  {bundle.divergences.length} active flag{bundle.divergences.length === 1 ? '' : 's'}
                </span>
              </div>

              {bundle.divergences.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {bundle.divergences.map((div) => (
                    <div
                      key={div.id}
                      className={`rounded-lg border p-3 space-y-1 text-xs ${
                        div.severity === 'HIGH'
                          ? 'border-[#FF4D5A]/40 bg-[#FF4D5A]/10'
                          : 'border-[#D4AF37]/40 bg-[#D4AF37]/10'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#F5F5F5]">{div.title}</span>
                        <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-[#050505] text-[#F5D76E]">
                          {div.severity}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#A6A6A6]">{div.detail}</p>
                      <p className="text-[11px] text-[#F5D76E] font-medium">{div.signalImplication}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="bg-[#050505] border border-[#302719] rounded-lg p-5 text-xs text-[#A6A6A6] text-center">
                  No major Retail vs Institutional or Price vs Sentiment divergence detected on {bundle.symbol}.
                </div>
              )}
            </div>
          </div>

          {/* 5. NEWS SENTIMENT ENGINE + SOCIAL SENTIMENT + SENTIMENT ALERTS */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* News Sentiment Engine */}
            <div className="lg:col-span-7 bg-[#0D0D0D] border border-[#302719] rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Newspaper className="w-4 h-4 text-[#D4AF37]" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#F5D76E]">
                    News Sentiment Engine ({bundle.news.meta.source})
                  </h2>
                </div>
                <div className="flex items-center gap-1">
                  {(['ALL', 'BULLISH', 'BEARISH', 'NEUTRAL'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setNewsFilter(f)}
                      className={`px-2 py-0.5 rounded text-[10px] font-mono border cursor-pointer ${
                        newsFilter === f
                          ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F5D76E]'
                          : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono bg-[#050505] border border-[#302719] rounded-lg px-3 py-2">
                <span className="text-[#00D68F]">Bullish: {bundle.news.bullishCount}</span>
                <span className="text-[#FF4D5A]">Bearish: {bundle.news.bearishCount}</span>
                <span className="text-[#F5D76E]">Neutral: {bundle.news.neutralCount}</span>
                <span className="ml-auto text-[#A6A6A6]">
                  News Score: {bundle.news.score !== null ? `${bundle.news.score}/100` : 'UNAVAILABLE'}
                </span>
              </div>

              {filteredNews.length > 0 ? (
                <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                  {filteredNews.map((item) => (
                    <div
                      key={item.id}
                      className="bg-[#050505] border border-[#302719] rounded-lg p-3 space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-medium text-[#F5F5F5] leading-snug">
                          {item.url ? (
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:text-[#F5D76E] inline-flex items-center gap-1"
                            >
                              <span>{item.title}</span>
                              <ExternalLink className="w-3 h-3 shrink-0 text-[#A6A6A6]" />
                            </a>
                          ) : (
                            item.title
                          )}
                        </div>
                        <span className={`px-1.5 py-0.5 rounded border text-[9px] font-mono shrink-0 ${biasBadgeClass(item.classification)}`}>
                          {item.classification}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-[#A6A6A6]">
                        <span className="text-[#F5D76E]">{item.source}</span>
                        <span>•</span>
                        <span>{formatTs(item.publishedAt)}</span>
                        <span>•</span>
                        <span className={item.impact === 'HIGH' ? 'text-[#FF4D5A]' : 'text-[#A6A6A6]'}>
                          {item.impact} IMPACT
                        </span>
                        <span>•</span>
                        <span>Assets: {item.affectedAssets.join(', ')}</span>
                      </div>
                      <div className="text-[10px] text-[#A6A6A6]">{item.rationale}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="bg-[#050505] border border-[#302719] rounded-lg p-6 text-center text-xs text-[#A6A6A6]">
                  {bundle.news.meta.unavailableReason || 'No matching verified headlines in current filter.'}
                </div>
              )}
            </div>

            {/* Social Sentiment + Sentiment Alerts */}
            <div className="lg:col-span-5 flex flex-col gap-4">
              {/* Social Sentiment */}
              <div className="bg-[#0D0D0D] border border-[#302719] rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <MessageCircle className="w-4 h-4 text-[#D4AF37]" />
                    <h2 className="text-xs font-bold uppercase tracking-wider text-[#F5D76E]">
                      {activeCategory === 'CRYPTO' ? 'Crypto Social Sentiment' : 'Institutional & Desk Discussion'}
                    </h2>
                  </div>
                  <span className={`px-2 py-0.5 rounded border text-[10px] font-mono ${statusPillClass(bundle.social.meta.status)}`}>
                    {bundle.social.meta.status}
                  </span>
                </div>

                {bundle.social.available ? (
                  <>
                    <div className="grid grid-cols-3 gap-2 text-center bg-[#050505] border border-[#302719] rounded-lg p-2.5">
                      <div>
                        <div className="text-[10px] text-[#A6A6A6]">Social Score</div>
                        <div className="text-sm font-mono font-bold text-[#F5D76E]">
                          {bundle.social.score ?? '—'}/100
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[#A6A6A6]">Positive Share</div>
                        <div className="text-sm font-mono font-bold text-[#00D68F]">
                          {bundle.social.positiveSharePct !== null ? `${bundle.social.positiveSharePct}%` : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[#A6A6A6]">Discussion Vol</div>
                        <div className="text-sm font-mono font-bold text-[#F5F5F5]">
                          {bundle.social.discussionVolume.toLocaleString()}
                        </div>
                      </div>
                    </div>

                    {bundle.social.topics.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {bundle.social.topics.map((t) => (
                          <span
                            key={t}
                            className="px-2 py-0.5 rounded bg-[#141414] border border-[#302719] text-[10px] font-mono text-[#F5D76E]"
                          >
                            #{t}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                      {bundle.social.highlights.map((h, i) => (
                        <div key={i} className="bg-[#050505] border border-[#302719] rounded p-2 text-[11px] flex items-start justify-between gap-2">
                          <div>
                            <div className="text-[#F5F5F5] leading-snug">{h.title}</div>
                            <div className="text-[10px] font-mono text-[#A6A6A6] mt-0.5">
                              {h.source} · {formatTs(h.publishedAt)}
                            </div>
                          </div>
                          <span className={`px-1.5 py-0.5 rounded border text-[9px] font-mono shrink-0 ${biasBadgeClass(h.sentiment)}`}>
                            {h.sentiment}
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="bg-[#050505] border border-[#302719] rounded-lg p-3 text-xs text-[#A6A6A6]">
                    {bundle.social.meta.unavailableReason || 'Social discussion feed temporarily unavailable.'}
                  </div>
                )}
              </div>

              {/* Sentiment Alerts Manager */}
              <div className="bg-[#0D0D0D] border border-[#302719] rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bell className="w-4 h-4 text-[#D4AF37]" />
                    <h2 className="text-xs font-bold uppercase tracking-wider text-[#F5D76E]">
                      Sentiment Alerts
                    </h2>
                  </div>
                  <span className="text-[10px] font-mono text-[#A6A6A6]">{alerts.length} rule(s)</span>
                </div>

                <form onSubmit={handleCreateAlert} className="flex flex-wrap items-center gap-2">
                  <select
                    value={newAlertCond}
                    onChange={(e) => setNewAlertCond(e.target.value as SentimentAlertRule['condition'])}
                    className="flex-1 min-w-[140px] h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[11px] text-[#F5F5F5]"
                  >
                    <option value="EXTREME_GREED">Extreme Greed (&gt;= Threshold)</option>
                    <option value="EXTREME_FEAR">Extreme Fear (&lt;= Threshold)</option>
                    <option value="SCORE_ABOVE">Score Above Threshold</option>
                    <option value="SCORE_BELOW">Score Below Threshold</option>
                    <option value="RAPID_SHIFT">Rapid Score Shift (&gt;= Delta)</option>
                    <option value="DIVERGENCE">High-Severity Divergence</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={newAlertThreshold}
                    onChange={(e) => setNewAlertThreshold(Number(e.target.value))}
                    className="w-16 h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[11px] font-mono text-[#F5F5F5]"
                  />
                  <button
                    type="submit"
                    disabled={creatingAlert}
                    className="h-8 px-3 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <BellPlus className="w-3.5 h-3.5" />
                    Add
                  </button>
                </form>

                {alerts.length > 0 ? (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {alerts.map((a) => (
                      <div
                        key={a.id}
                        className="bg-[#050505] border border-[#302719] rounded px-2.5 py-2 text-[11px] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-[#F5D76E] truncate">
                            {a.symbol} · {a.condition.replace(/_/g, ' ')} ({a.threshold})
                          </div>
                          {a.lastMessage && (
                            <div className="text-[10px] text-[#00D68F] truncate">{a.lastMessage}</div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteAlert(a.id)}
                          title="Delete sentiment alert"
                          className="p-1 text-[#A6A6A6] hover:text-[#FF4D5A] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-[11px] text-[#A6A6A6]">
                    Create alerts for Extreme Greed/Fear, rapid sentiment shifts, or crowd divergences on {symbol}.
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
