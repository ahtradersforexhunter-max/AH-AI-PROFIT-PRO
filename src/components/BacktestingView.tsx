import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  Play,
  ShieldAlert,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  BacktestConfig,
  BacktestResult,
  BacktestStrategyId,
  BacktestTrade,
  MarketInstrument,
  Timeframe,
  UserCustomStrategy,
} from '../types/trading';
import { apiFetch } from '../lib/api';

interface BacktestingViewProps {
  instruments: MarketInstrument[];
  defaultSymbol: string;
  defaultTimeframe: Timeframe;
  customStrategy: UserCustomStrategy | null;
}

const SUPPORTED_BACKTEST_TIMEFRAMES: Timeframe[] = ['5m', '15m', '30m', '1H', '4H', '1D'];

function toYmd(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function getDefaultAssetClass(inst?: MarketInstrument): BacktestConfig['assetClass'] {
  if (!inst) return 'FOREX';
  if (inst.category === 'CRYPTO') return 'CRYPTO';
  if (inst.symbol === 'XAUUSD' || inst.symbol === 'XAGUSD') return 'GOLD';
  if (inst.category === 'INDEX') return 'INDEX';
  return 'FOREX';
}

function formatPrice(val: number, decimals = 4): string {
  if (!Number.isFinite(val)) return '—';
  return val.toFixed(decimals);
}

function EquityCurveChart({ result }: { result: BacktestResult }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const points = result.equityCurve;

  if (!points || points.length < 2) {
    return (
      <div className="h-56 rounded border border-[#302719] bg-[#050505] flex items-center justify-center text-xs font-mono text-[#A6A6A6]">
        Not enough equity curve points to plot.
      </div>
    );
  }

  const width = 920;
  const height = 240;
  const padL = 62;
  const padR = 18;
  const padT = 18;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const equities = points.map((p) => p.equity);
  const minEq = Math.min(...equities, result.config.initialCapital);
  const maxEq = Math.max(...equities, result.config.initialCapital);
  const span = Math.max(1, maxEq - minEq);
  const yMin = minEq - span * 0.08;
  const yMax = maxEq + span * 0.08;
  const ySpan = Math.max(1, yMax - yMin);

  const mapX = (idx: number) => padL + (idx / Math.max(1, points.length - 1)) * plotW;
  const mapY = (eq: number) => padT + (1 - (eq - yMin) / ySpan) * plotH;

  const pathD = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${mapX(idx).toFixed(1)} ${mapY(p.equity).toFixed(1)}`)
    .join(' ');
  const areaD = `${pathD} L ${mapX(points.length - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${mapX(0).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

  const baselineY = mapY(result.config.initialCapital);
  const isNetPositive = result.metrics.netPnlUsd >= 0;
  const strokeColor = isNetPositive ? '#00D68F' : '#FF4D5A';
  const activePt = hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : points[points.length - 1];

  return (
    <div className="rounded-lg border border-[#302719] bg-[#050505] p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
        <span className="text-[#F5D76E] font-semibold">Simulated Virtual Equity Curve</span>
        <div className="flex flex-wrap items-center gap-4 text-[11px]">
          <span className="text-[#A6A6A6]">
            Time: <span className="text-[#F5F5F5]">{activePt.timeIso.slice(0, 16).replace('T', ' ')} UTC</span>
          </span>
          <span className="text-[#A6A6A6]">
            Equity:{' '}
            <span className={activePt.equity >= result.config.initialCapital ? 'text-[#00D68F] font-semibold' : 'text-[#FF4D5A] font-semibold'}>
              ${activePt.equity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </span>
          <span className="text-[#A6A6A6]">
            Drawdown: <span className="text-[#FF4D5A]">{activePt.drawdownPct.toFixed(2)}%</span>
          </span>
        </div>
      </div>

      <div className="relative w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-56 select-none"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="btEqFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const yVal = yMin + ySpan * (1 - t);
            const yPos = padT + plotH * t;
            return (
              <g key={t}>
                <line x1={padL} y1={yPos} x2={width - padR} y2={yPos} stroke="#1F1B14" strokeWidth="1" />
                <text x={padL - 6} y={yPos + 3} textAnchor="end" fill="#8E8E8E" fontSize="10" fontFamily="monospace">
                  ${Math.round(yVal).toLocaleString()}
                </text>
              </g>
            );
          })}

          <line
            x1={padL}
            y1={baselineY}
            x2={width - padR}
            y2={baselineY}
            stroke="#D4AF37"
            strokeOpacity="0.45"
            strokeDasharray="4 4"
            strokeWidth="1"
          />

          <path d={areaD} fill="url(#btEqFill)" />
          <path d={pathD} fill="none" stroke={strokeColor} strokeWidth="2.2" />

          {hoverIdx !== null && points[hoverIdx] && (
            <g>
              <line
                x1={mapX(hoverIdx)}
                y1={padT}
                x2={mapX(hoverIdx)}
                y2={padT + plotH}
                stroke="#D4AF37"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <circle cx={mapX(hoverIdx)} cy={mapY(points[hoverIdx].equity)} r="4" fill="#F5D76E" stroke="#050505" strokeWidth="1.5" />
            </g>
          )}

          {/* Invisible hover slices */}
          {points.map((_, idx) => {
            const sliceW = plotW / points.length;
            return (
              <rect
                key={idx}
                x={padL + idx * sliceW}
                y={padT}
                width={Math.max(2, sliceW)}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(idx)}
              />
            );
          })}

          <text x={padL} y={height - 6} fill="#8E8E8E" fontSize="10" fontFamily="monospace">
            {points[0].timeIso.slice(0, 10)}
          </text>
          <text x={width - padR} y={height - 6} textAnchor="end" fill="#8E8E8E" fontSize="10" fontFamily="monospace">
            {points[points.length - 1].timeIso.slice(0, 10)}
          </text>
        </svg>
      </div>
    </div>
  );
}

export default function BacktestingView({
  instruments,
  defaultSymbol,
  defaultTimeframe,
  customStrategy,
}: BacktestingViewProps) {
  const initialInst = useMemo(
    () => instruments.find((i) => i.symbol === defaultSymbol) || instruments[0],
    [instruments, defaultSymbol]
  );

  const [assetClass, setAssetClass] = useState<BacktestConfig['assetClass']>(() => getDefaultAssetClass(initialInst));
  const [symbol, setSymbol] = useState<string>(defaultSymbol || 'EURUSD');
  const [timeframe, setTimeframe] = useState<Timeframe>(
    SUPPORTED_BACKTEST_TIMEFRAMES.includes(defaultTimeframe) ? defaultTimeframe : '1H'
  );
  const [startDate, setStartDate] = useState<string>(() => toYmd(new Date(Date.now() - 25 * 86400_000)));
  const [endDate, setEndDate] = useState<string>(() => toYmd(new Date()));
  const [strategyId, setStrategyId] = useState<BacktestStrategyId>('AH_AI_INSTITUTIONAL');
  const [initialCapital, setInitialCapital] = useState<number>(10_000);
  const [riskPerTradePct, setRiskPerTradePct] = useState<number>(1);
  const [spreadPipsOrBps, setSpreadPipsOrBps] = useState<number>(1.2);
  const [commissionPerLotOrPct, setCommissionPerLotOrPct] = useState<number>(7);
  const [slippagePipsOrBps, setSlippagePipsOrBps] = useState<number>(0.3);
  const [partialTpEnabled, setPartialTpEnabled] = useState<boolean>(true);
  const [moveSlToBeOnTp1, setMoveSlToBeOnTp1] = useState<boolean>(true);

  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [history, setHistory] = useState<BacktestResult[]>([]);
  const [outcomeFilter, setOutcomeFilter] = useState<'ALL' | 'WIN' | 'LOSS' | 'BREAKEVEN'>('ALL');
  const [expandedTradeId, setExpandedTradeId] = useState<string | null>(null);

  const filteredInstruments = useMemo(() => {
    return instruments.filter((i) => {
      if (assetClass === 'CRYPTO') return i.category === 'CRYPTO';
      if (assetClass === 'GOLD') return i.symbol === 'XAUUSD' || i.symbol === 'XAGUSD';
      if (assetClass === 'INDEX') return i.category === 'INDEX';
      return i.category === 'FOREX';
    });
  }, [instruments, assetClass]);

  const activeInst = useMemo(
    () => instruments.find((i) => i.symbol === symbol) || filteredInstruments[0] || instruments[0],
    [instruments, filteredInstruments, symbol]
  );

  const isCrypto = activeInst?.category === 'CRYPTO';

  const handleAssetClassChange = (nextClass: BacktestConfig['assetClass']) => {
    setAssetClass(nextClass);
    const matching = instruments.filter((i) => {
      if (nextClass === 'CRYPTO') return i.category === 'CRYPTO';
      if (nextClass === 'GOLD') return i.symbol === 'XAUUSD' || i.symbol === 'XAGUSD';
      if (nextClass === 'INDEX') return i.category === 'INDEX';
      return i.category === 'FOREX';
    });
    if (matching.length > 0 && !matching.some((m) => m.symbol === symbol)) {
      setSymbol(matching[0].symbol);
    }
    if (nextClass === 'CRYPTO') {
      setSpreadPipsOrBps(4);
      setCommissionPerLotOrPct(0.05);
      setSlippagePipsOrBps(2);
    } else if (nextClass === 'GOLD') {
      setSpreadPipsOrBps(2.2);
      setCommissionPerLotOrPct(7);
      setSlippagePipsOrBps(0.5);
    } else {
      setSpreadPipsOrBps(1.1);
      setCommissionPerLotOrPct(7);
      setSlippagePipsOrBps(0.3);
    }
  };

  const loadHistory = useCallback(async () => {
    try {
      const res = await apiFetch<{ history: BacktestResult[] }>('/api/backtest/history');
      setHistory(res.history || []);
      if (!result && res.history?.length > 0) {
        setResult(res.history[0]);
      }
    } catch {
      // Ignore history load error
    }
  }, [result]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const handleRunBacktest = async (e: React.FormEvent) => {
    e.preventDefault();
    setRunning(true);
    setError('');
    try {
      const payload: BacktestConfig = {
        assetClass,
        symbol,
        timeframe,
        startDate,
        endDate,
        strategyId,
        initialCapital,
        riskPerTradePct,
        spreadPipsOrBps,
        commissionPerLotOrPct,
        slippagePipsOrBps,
        partialTpEnabled,
        moveSlToBeOnTp1,
      };
      const res = await apiFetch<{ result: BacktestResult }>('/api/backtest/run', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setResult(res.result);
      setOutcomeFilter('ALL');
      setExpandedTradeId(res.result.trades[0]?.id || null);
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backtest simulation failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleLoadRun = async (id: string) => {
    try {
      const res = await apiFetch<{ result: BacktestResult }>(`/api/backtest/${id}`);
      setResult(res.result);
      setExpandedTradeId(res.result.trades[0]?.id || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load saved run.');
    }
  };

  const handleDeleteRun = async (id: string) => {
    try {
      await apiFetch(`/api/backtest/${id}`, { method: 'DELETE' });
      setHistory((prev) => prev.filter((r) => r.id !== id));
      if (result?.id === id) setResult(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete run.');
    }
  };

  const applyRangePreset = (days: number) => {
    setEndDate(toYmd(new Date()));
    setStartDate(toYmd(new Date(Date.now() - days * 86400_000)));
  };

  const visibleTrades = useMemo(() => {
    if (!result) return [];
    if (outcomeFilter === 'ALL') return result.trades;
    return result.trades.filter((t) => t.outcome === outcomeFilter);
  }, [result, outcomeFilter]);

  return (
    <div className="space-y-4">
      {/* Header & Simulated Warning Banner */}
      <div className="bg-[#0D0D0D] border border-[#D4AF37]/60 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <BarChart3 className="w-5 h-5 text-[#D4AF37]" />
            <h1 className="font-display text-lg font-bold text-[#F5D76E]">
              Historical Strategy Backtesting
            </h1>
            <span className="px-2 py-0.5 rounded border border-[#D4AF37]/60 bg-[#D4AF37]/15 text-[10px] font-mono font-bold text-[#F5D76E]">
              SIMULATED · ZERO LOOK-AHEAD BIAS
            </span>
          </div>
          <p className="text-xs text-[#A6A6A6] mt-1">
            Walk-forward simulation on verified historical OHLCV data using causal closed-candle AH AI &amp; custom strategy logic. No fake candles or real orders.
          </p>
        </div>

        <div className="flex items-center gap-2 text-[11px] font-mono text-[#A6A6A6]">
          <ShieldAlert className="w-4 h-4 text-[#D4AF37]" />
          <span>Conservative tie-break: SL checked before TP on ambiguous inside-bar hits</span>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Left: Configuration Form */}
        <form
          onSubmit={handleRunBacktest}
          className="xl:col-span-4 bg-[#0D0D0D] border border-[#302719] rounded-lg p-4 space-y-3.5 h-fit"
        >
          <div className="flex items-center justify-between border-b border-[#302719] pb-2">
            <span className="text-xs font-mono font-semibold text-[#F5D76E] uppercase">
              Backtest Parameters
            </span>
            <span className="text-[10px] font-mono text-[#A6A6A6]">Forex · Crypto · Gold</span>
          </div>

          {/* Asset Class Tabs */}
          <div className="grid grid-cols-4 gap-1 p-1 rounded bg-[#050505] border border-[#302719]">
            {(['FOREX', 'CRYPTO', 'GOLD', 'INDEX'] as const).map((cls) => (
              <button
                key={cls}
                type="button"
                onClick={() => handleAssetClassChange(cls)}
                className={`h-7 rounded text-[11px] font-mono cursor-pointer transition-colors ${
                  assetClass === cls
                    ? 'bg-[#D4AF37] text-[#050505] font-bold'
                    : 'text-[#A6A6A6] hover:text-[#F5D76E]'
                }`}
              >
                {cls}
              </button>
            ))}
          </div>

          {/* Symbol & Timeframe */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-mono text-[#A6A6A6] mb-1">Symbol</label>
              <select
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                className="w-full h-9 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
              >
                {(filteredInstruments.length > 0 ? filteredInstruments : instruments).map((inst) => (
                  <option key={inst.symbol} value={inst.symbol}>
                    {inst.symbol} — {inst.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-mono text-[#A6A6A6] mb-1">Timeframe</label>
              <select
                value={timeframe}
                onChange={(e) => setTimeframe(e.target.value as Timeframe)}
                className="w-full h-9 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
              >
                {SUPPORTED_BACKTEST_TIMEFRAMES.map((tf) => (
                  <option key={tf} value={tf}>
                    {tf}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Date Range + Quick Presets */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-mono text-[#A6A6A6] flex items-center gap-1">
                <Calendar className="w-3 h-3 text-[#D4AF37]" />
                Historical Range
              </label>
              <div className="flex items-center gap-1">
                {[7, 14, 30, 90].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => applyRangePreset(d)}
                    className="px-1.5 py-0.5 rounded bg-[#141414] border border-[#302719] hover:border-[#D4AF37] text-[10px] font-mono text-[#A6A6A6] hover:text-[#F5D76E] cursor-pointer"
                  >
                    {d}D
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="date"
                value={startDate}
                max={endDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-9 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
              />
              <input
                type="date"
                value={endDate}
                min={startDate}
                max={toYmd(new Date())}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-9 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
              />
            </div>
          </div>

          {/* Strategy Selector */}
          <div>
            <label className="block text-[11px] font-mono text-[#A6A6A6] mb-1">AH AI Strategy</label>
            <select
              value={strategyId}
              onChange={(e) => setStrategyId(e.target.value as BacktestStrategyId)}
              className="w-full h-9 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
            >
              <option value="AH_AI_INSTITUTIONAL">AH AI Institutional Multi-Strategy</option>
              <option value="CUSTOM_USER_STRATEGY">
                {customStrategy ? `Custom Strategy (${customStrategy.name})` : 'Custom User Strategy (Set in AI Assistant)'}
              </option>
            </select>
          </div>

          {/* Capital & Risk */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-mono text-[#A6A6A6] mb-1">Initial Capital ($)</label>
              <input
                type="number"
                min={100}
                step={100}
                value={initialCapital}
                onChange={(e) => setInitialCapital(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-mono text-[#A6A6A6] mb-1">Risk / Trade (%)</label>
              <input
                type="number"
                min={0.1}
                max={10}
                step={0.1}
                value={riskPerTradePct}
                onChange={(e) => setRiskPerTradePct(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
              />
            </div>
          </div>

          {/* Spread, Commission, Slippage */}
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[10px] font-mono text-[#A6A6A6] mb-1">
                Spread ({isCrypto ? 'bps' : 'pips'})
              </label>
              <input
                type="number"
                min={0}
                step={0.1}
                value={spreadPipsOrBps}
                onChange={(e) => setSpreadPipsOrBps(Number(e.target.value))}
                className="w-full h-8 px-2 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
              />
            </div>
            <div>
              <label className="block text-[10px] font-mono text-[#A6A6A6] mb-1">
                Comm ({isCrypto ? '%/side' : '$/lot'})
              </label>
              <input
                type="number"
                min={0}
                step={isCrypto ? 0.01 : 0.5}
                value={commissionPerLotOrPct}
                onChange={(e) => setCommissionPerLotOrPct(Number(e.target.value))}
                className="w-full h-8 px-2 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
              />
            </div>
            <div>
              <label className="block text-[10px] font-mono text-[#A6A6A6] mb-1">
                Slippage ({isCrypto ? 'bps' : 'pips'})
              </label>
              <input
                type="number"
                min={0}
                step={0.1}
                value={slippagePipsOrBps}
                onChange={(e) => setSlippagePipsOrBps(Number(e.target.value))}
                className="w-full h-8 px-2 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
              />
            </div>
          </div>

          {/* Partial TP & BE toggles */}
          <div className="space-y-1.5 pt-1 text-xs font-mono">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-[#A6A6A6]">Partial Take Profits (TP1 40% / TP2 35% / TP3 25%)</span>
              <input
                type="checkbox"
                checked={partialTpEnabled}
                onChange={(e) => setPartialTpEnabled(e.target.checked)}
                className="accent-[#D4AF37]"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-[#A6A6A6]">Move SL to Break-Even on TP1</span>
              <input
                type="checkbox"
                checked={moveSlToBeOnTp1}
                onChange={(e) => setMoveSlToBeOnTp1(e.target.checked)}
                className="accent-[#D4AF37]"
              />
            </label>
          </div>

          {error && (
            <div className="rounded border border-[#FF4D5A]/60 bg-[#FF4D5A]/10 p-2.5 text-xs text-[#FF4D5A]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={running}
            className="w-full h-10 rounded-md bg-[#D4AF37] hover:bg-[#F5D76E] disabled:opacity-50 text-[#050505] font-display font-bold text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Play className="w-4 h-4" />
            <span>{running ? 'Simulating Historical Bars...' : 'Run Historical Backtest'}</span>
          </button>

          {/* Saved Run History */}
          <div className="pt-3 border-t border-[#302719] space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#F5D76E]">
              <History className="w-3.5 h-3.5" />
              <span>Saved Simulations ({history.length})</span>
            </div>
            {history.length === 0 ? (
              <div className="text-[11px] font-mono text-[#A6A6A6]">No saved backtest runs yet.</div>
            ) : (
              <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                {history.map((run) => (
                  <div
                    key={run.id}
                    className={`rounded border px-2.5 py-2 text-[11px] font-mono flex items-center justify-between gap-2 ${
                      result?.id === run.id
                        ? 'border-[#D4AF37] bg-[#1A1710]'
                        : 'border-[#302719] bg-[#050505] hover:border-[#D4AF37]/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleLoadRun(run.id)}
                      className="flex-1 text-left cursor-pointer min-w-0"
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-[#F5F5F5]">
                        <span>{run.config.symbol}</span>
                        <span className="text-[#D4AF37]">{run.config.timeframe}</span>
                        <span className={run.metrics.netPnlUsd >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'}>
                          {run.metrics.netPnlUsd >= 0 ? '+' : ''}${run.metrics.netPnlUsd.toFixed(0)}
                        </span>
                      </div>
                      <div className="text-[10px] text-[#A6A6A6] truncate">
                        {run.config.startDate} → {run.config.endDate} · {run.metrics.totalTrades} trades ({run.metrics.winRatePct}%)
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteRun(run.id)}
                      title="Delete saved backtest"
                      className="text-[#A6A6A6] hover:text-[#FF4D5A] p-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>

        {/* Right: Backtest Report */}
        <div className="xl:col-span-8 space-y-4">
          {!result ? (
            <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-10 text-center space-y-2">
              <BarChart3 className="w-8 h-8 text-[#D4AF37] mx-auto" />
              <div className="font-display text-base font-bold text-[#F5D76E]">
                Configure &amp; Run a Historical Simulation
              </div>
              <p className="text-xs text-[#A6A6A6] max-w-lg mx-auto">
                Select Forex, Crypto, Gold, or Index symbols, date range, and virtual risk settings on the left to evaluate the AH AI Engine across verified historical OHLCV candles.
              </p>
            </div>
          ) : (
            <>
              {/* Coverage / Source Banner */}
              <div
                className={`rounded-lg border p-3 text-xs font-mono flex flex-wrap items-start justify-between gap-2 ${
                  result.dataUnavailable
                    ? 'border-[#FF4D5A]/70 bg-[#FF4D5A]/10 text-[#FF4D5A]'
                    : result.coverageLimited
                    ? 'border-[#D4AF37]/70 bg-[#1A1710] text-[#F5D76E]'
                    : 'border-[#302719] bg-[#0D0D0D] text-[#A6A6A6]'
                }`}
              >
                <div className="flex items-start gap-2">
                  {result.dataUnavailable || result.coverageLimited ? (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-[#00D68F] shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-0.5">
                    <div className="font-semibold">
                      {result.config.symbol} ({result.config.timeframe}) · {result.strategyLabel} · Source: {result.dataSource}
                    </div>
                    {result.coverageMessage ? (
                      <div className="text-[11px] opacity-90">{result.coverageMessage}</div>
                    ) : (
                      <div className="text-[11px]">
                        Coverage: {result.actualCoverageStartIso?.slice(0, 16).replace('T', ' ')} UTC →{' '}
                        {result.actualCoverageEndIso?.slice(0, 16).replace('T', ' ')} UTC ({result.metrics.barsEvaluated} bars evaluated)
                      </div>
                    )}
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded bg-[#050505] border border-[#302719] text-[10px] text-[#D4AF37]">
                  SIMULATED BACKTEST
                </span>
              </div>

              {/* 8 Metric Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-[#A6A6A6] uppercase">Net Profit / Loss</div>
                  <div
                    className={`mt-1 text-base font-mono font-bold tabular-nums ${
                      result.metrics.netPnlUsd >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                    }`}
                  >
                    {result.metrics.netPnlUsd >= 0 ? '+' : ''}${result.metrics.netPnlUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </div>
                  <div className="text-[11px] font-mono text-[#A6A6A6]">
                    Return: {result.metrics.netReturnPct >= 0 ? '+' : ''}
                    {result.metrics.netReturnPct}%
                  </div>
                </div>

                <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-[#A6A6A6] uppercase">Win Rate</div>
                  <div className="mt-1 text-base font-mono font-bold text-[#F5D76E] tabular-nums">
                    {result.metrics.winRatePct}%
                  </div>
                  <div className="text-[11px] font-mono text-[#A6A6A6]">
                    {result.metrics.winningTrades}W · {result.metrics.losingTrades}L · {result.metrics.breakevenTrades}BE
                  </div>
                </div>

                <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-[#A6A6A6] uppercase">Profit Factor</div>
                  <div className="mt-1 text-base font-mono font-bold text-[#F5F5F5] tabular-nums">
                    {result.metrics.profitFactor === null ? '—' : result.metrics.profitFactor.toFixed(2)}
                  </div>
                  <div className="text-[11px] font-mono text-[#A6A6A6]">
                    Total Trades: {result.metrics.totalTrades}
                  </div>
                </div>

                <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-[#A6A6A6] uppercase">Max Drawdown</div>
                  <div className="mt-1 text-base font-mono font-bold text-[#FF4D5A] tabular-nums">
                    -{result.metrics.maxDrawdownPct.toFixed(2)}%
                  </div>
                  <div className="text-[11px] font-mono text-[#A6A6A6]">
                    -${result.metrics.maxDrawdownUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </div>
                </div>

                <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-[#A6A6A6] uppercase">Avg Risk / Reward</div>
                  <div className="mt-1 text-base font-mono font-bold text-[#F5F5F5] tabular-nums">
                    {result.metrics.avgRiskReward >= 0 ? '+' : ''}
                    {result.metrics.avgRiskReward.toFixed(2)} R
                  </div>
                  <div className="text-[11px] font-mono text-[#A6A6A6]">
                    Expectancy: ${result.metrics.expectancyUsd.toFixed(2)}/trade
                  </div>
                </div>

                <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-[#A6A6A6] uppercase">Final Balance</div>
                  <div className="mt-1 text-base font-mono font-bold text-[#F5D76E] tabular-nums">
                    ${result.metrics.finalBalanceUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </div>
                  <div className="text-[11px] font-mono text-[#A6A6A6]">
                    Start: ${result.config.initialCapital.toLocaleString()}
                  </div>
                </div>

                <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-[#A6A6A6] uppercase">Gross Profit</div>
                  <div className="mt-1 text-base font-mono font-bold text-[#00D68F] tabular-nums">
                    +${result.metrics.grossProfitUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </div>
                  <div className="text-[11px] font-mono text-[#A6A6A6]">
                    Winning trades sum
                  </div>
                </div>

                <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-3">
                  <div className="text-[10px] font-mono text-[#A6A6A6] uppercase">Gross Loss</div>
                  <div className="mt-1 text-base font-mono font-bold text-[#FF4D5A] tabular-nums">
                    -${result.metrics.grossLossUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </div>
                  <div className="text-[11px] font-mono text-[#A6A6A6]">
                    Losing trades sum
                  </div>
                </div>
              </div>

              {/* Equity Curve */}
              <EquityCurveChart result={result} />

              {/* Trade History */}
              <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-display font-bold text-[#F5D76E]">
                      Simulated Trade History ({visibleTrades.length})
                    </h2>
                    <p className="text-[11px] text-[#A6A6A6]">
                      Click any trade row to inspect causal Entry Reason, Exit Reason, Partial TP flags, and simulated costs.
                    </p>
                  </div>
                  <div className="flex items-center gap-1 p-0.5 rounded bg-[#050505] border border-[#302719]">
                    {(['ALL', 'WIN', 'LOSS', 'BREAKEVEN'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setOutcomeFilter(f)}
                        className={`h-7 px-2.5 rounded text-[11px] font-mono cursor-pointer ${
                          outcomeFilter === f
                            ? 'bg-[#D4AF37] text-[#050505] font-bold'
                            : 'text-[#A6A6A6] hover:text-[#F5D76E]'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                {visibleTrades.length === 0 ? (
                  <div className="py-8 text-center text-xs font-mono text-[#A6A6A6]">
                    {result.dataUnavailable
                      ? 'No trades simulated because historical OHLCV data was unavailable for this range.'
                      : 'No simulated trades triggered under the AH AI rules in this date window.'}
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
                    {visibleTrades.map((t: BacktestTrade) => {
                      const expanded = expandedTradeId === t.id;
                      const dec = activeInst?.decimals ?? 4;
                      return (
                        <div
                          key={t.id}
                          className="rounded border border-[#302719] bg-[#050505] overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() => setExpandedTradeId(expanded ? null : t.id)}
                            className="w-full px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono hover:bg-[#12100B] cursor-pointer text-left"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[#A6A6A6]">#{t.tradeNumber}</span>
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  t.direction === 'LONG'
                                    ? 'bg-[#00D68F]/15 text-[#00D68F]'
                                    : 'bg-[#FF4D5A]/15 text-[#FF4D5A]'
                                }`}
                              >
                                {t.direction === 'LONG' ? (
                                  <TrendingUp className="w-3 h-3" />
                                ) : (
                                  <TrendingDown className="w-3 h-3" />
                                )}
                                {t.direction}
                              </span>
                              <span className="text-[#F5F5F5]">{t.positionSizeLabel}</span>
                              <span className="text-[#A6A6A6] text-[11px]">
                                {t.entryTimeIso.slice(0, 16).replace('T', ' ')} → {t.exitTimeIso.slice(5, 16).replace('T', ' ')}
                              </span>
                            </div>

                            <div className="flex items-center gap-3">
                              <span className="text-[#A6A6A6] text-[11px]">
                                {formatPrice(t.entryPrice, dec)} → {formatPrice(t.exitPrice, dec)}
                              </span>
                              <span
                                className={`font-bold tabular-nums ${
                                  t.netPnlUsd > 0
                                    ? 'text-[#00D68F]'
                                    : t.netPnlUsd < 0
                                    ? 'text-[#FF4D5A]'
                                    : 'text-[#F5D76E]'
                                }`}
                              >
                                {t.netPnlUsd >= 0 ? '+' : ''}${t.netPnlUsd.toFixed(2)} ({t.rMultiple >= 0 ? '+' : ''}
                                {t.rMultiple}R)
                              </span>
                              {expanded ? (
                                <ChevronUp className="w-3.5 h-3.5 text-[#A6A6A6]" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5 text-[#A6A6A6]" />
                              )}
                            </div>
                          </button>

                          {expanded && (
                            <div className="border-t border-[#302719] bg-[#0B0B0B] p-3 text-[11px] font-mono space-y-2">
                              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-[#A6A6A6]">
                                <div>Entry: <span className="text-[#F5D76E]">{formatPrice(t.entryPrice, dec)}</span></div>
                                <div>SL: <span className="text-[#FF4D5A]">{formatPrice(t.stopLoss, dec)}</span></div>
                                <div>
                                  TP1: <span className={t.tp1Hit ? 'text-[#00D68F] font-semibold' : 'text-[#F5F5F5]'}>{formatPrice(t.tp1, dec)}{t.tp1Hit ? ' ✓' : ''}</span>
                                </div>
                                <div>
                                  TP2: <span className={t.tp2Hit ? 'text-[#00D68F] font-semibold' : 'text-[#F5F5F5]'}>{formatPrice(t.tp2, dec)}{t.tp2Hit ? ' ✓' : ''}</span>
                                </div>
                                <div>
                                  TP3: <span className={t.tp3Hit ? 'text-[#00D68F] font-semibold' : 'text-[#F5F5F5]'}>{formatPrice(t.tp3, dec)}{t.tp3Hit ? ' ✓' : ''}</span>
                                </div>
                                <div>Comm: <span className="text-[#F5F5F5]">${t.commissionUsd.toFixed(2)}</span></div>
                              </div>
                              <div className="text-[#F5F5F5]">
                                <span className="text-[#D4AF37]">Entry Reason: </span>
                                {t.entryReason}
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[#A6A6A6]">
                                <span>
                                  <span className="text-[#F5D76E]">Exit Reason: </span>
                                  {t.exitReason}
                                </span>
                                <span>
                                  Conf {t.confidenceScore}% · Balance After: ${t.balanceAfterUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
