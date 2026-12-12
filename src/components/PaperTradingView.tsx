import React, { useMemo, useState } from 'react';
import {
  Activity,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  RotateCcw,
  ShieldCheck,
  Sliders,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import type {
  MarketInstrument,
  MarketQuote,
  MarketTick,
  PaperAccountState,
  PaperClosedTrade,
  PaperPosition,
  Timeframe,
  TradeSignal,
} from '../types/trading';
import { apiFetch } from '../lib/api';

interface PaperTradingViewProps {
  instruments: MarketInstrument[];
  quotes: MarketQuote[];
  latestTick: MarketTick | null;
  signals: TradeSignal[];
  paperState: PaperAccountState | null;
  defaultSymbol: string;
  defaultTimeframe: Timeframe;
  onPaperStateChange: (state: PaperAccountState) => void;
  onNotify?: (title: string, detail: string, level?: 'info' | 'success' | 'warning') => void;
}

export default function PaperTradingView({
  instruments,
  quotes,
  latestTick,
  signals,
  paperState,
  defaultSymbol,
  defaultTimeframe,
  onPaperStateChange,
  onNotify,
}: PaperTradingViewProps) {
  const [assetFilter, setAssetFilter] = useState<'ALL' | 'FOREX' | 'CRYPTO' | 'GOLD'>('ALL');
  const [symbol, setSymbol] = useState<string>(defaultSymbol || 'XAUUSD');
  const [direction, setDirection] = useState<'LONG' | 'SHORT'>('LONG');
  const [sizingMode, setSizingMode] = useState<'RISK_PCT' | 'LOTS_UNITS'>('RISK_PCT');
  const [riskPct, setRiskPct] = useState<string>('1');
  const [orderSize, setOrderSize] = useState<string>('');
  const [leverage, setLeverage] = useState<string>(String(paperState?.config.defaultLeverage ?? 30));
  const [stopLoss, setStopLoss] = useState<string>('');
  const [tp1, setTp1] = useState<string>('');
  const [tp2, setTp2] = useState<string>('');
  const [tp3, setTp3] = useState<string>('');
  const [entryReason, setEntryReason] = useState<string>('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [activeListTab, setActiveListTab] = useState<'OPEN' | 'HISTORY'>('OPEN');
  const [showSettings, setShowSettings] = useState(false);
  const [resetBalanceInput, setResetBalanceInput] = useState<string>(
    String(paperState?.config.startingBalanceUsd ?? 10_000)
  );
  const [editingPosId, setEditingPosId] = useState<string | null>(null);
  const [editSl, setEditSl] = useState('');
  const [editTp1, setEditTp1] = useState('');
  const [editTp2, setEditTp2] = useState('');
  const [editTp3, setEditTp3] = useState('');
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);

  const filteredInstruments = useMemo(() => {
    return instruments.filter((i) => {
      if (assetFilter === 'FOREX') return i.category === 'FOREX';
      if (assetFilter === 'CRYPTO') return i.category === 'CRYPTO';
      if (assetFilter === 'GOLD') return i.symbol === 'XAUUSD' || i.symbol === 'XAGUSD';
      return true;
    });
  }, [instruments, assetFilter]);

  const activeInst = useMemo(
    () => instruments.find((i) => i.symbol === symbol) || instruments[0],
    [instruments, symbol]
  );

  const liveQuote = useMemo(() => {
    const base = quotes.find((q) => q.symbol === symbol);
    if (latestTick && latestTick.symbol === symbol) {
      return {
        price: latestTick.price,
        bid: latestTick.bid,
        ask: latestTick.ask,
        source: latestTick.source,
      };
    }
    return base
      ? { price: base.price, bid: base.bid, ask: base.ask, source: base.source }
      : null;
  }, [quotes, latestTick, symbol]);

  const readySignals = useMemo(
    () =>
      signals
        .filter(
          (s) =>
            s &&
            (s.direction === 'LONG' || s.direction === 'SHORT') &&
            s.status === 'ACTIVE' &&
            s.confirmationStatus !== 'WAITING FOR CANDLE CLOSE'
        )
        .slice(0, 6),
    [signals]
  );

  const handleModeSwitch = async (nextMode: 'MANUAL' | 'AUTO_AI') => {
    setError('');
    try {
      const res = await apiFetch<{ state: PaperAccountState }>('/api/paper/config', {
        method: 'PUT',
        body: JSON.stringify({ mode: nextMode }),
      });
      onPaperStateChange(res.state);
      onNotify?.(
        `Paper Trading Mode: ${nextMode === 'AUTO_AI' ? 'Automatic AI' : 'Manual'}`,
        nextMode === 'AUTO_AI'
          ? 'Confirmed AH AI signals meeting confidence criteria will open simulated paper positions automatically.'
          : 'Automatic AI paper execution paused. Virtual orders are manual only.',
        'info'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to switch paper trading mode.');
    }
  };

  const handleUpdateSettings = async (patch: Record<string, unknown>) => {
    setError('');
    try {
      const res = await apiFetch<{ state: PaperAccountState }>('/api/paper/config', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      onPaperStateChange(res.state);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update paper settings.');
    }
  };

  const handleResetAccount = async () => {
    setError('');
    const bal = Math.max(100, Number(resetBalanceInput) || 10_000);
    try {
      const res = await apiFetch<{ state: PaperAccountState }>('/api/paper/reset', {
        method: 'POST',
        body: JSON.stringify({ startingBalanceUsd: bal }),
      });
      onPaperStateChange(res.state);
      onNotify?.('Virtual Paper Account Reset', `Reset virtual balance to $${bal.toLocaleString()}`, 'info');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset virtual account.');
    }
  };

  const autofillLevels = () => {
    if (!liveQuote || !activeInst) return;
    const dec = activeInst.decimals;
    const refPx = direction === 'LONG' ? liveQuote.ask || liveQuote.price : liveQuote.bid || liveQuote.price;
    const slDist = Math.max(activeInst.pipSize * 22, refPx * 0.006);
    const slPx = direction === 'LONG' ? refPx - slDist : refPx + slDist;
    setStopLoss(slPx.toFixed(dec));
    setTp1((direction === 'LONG' ? refPx + slDist * 1.2 : refPx - slDist * 1.2).toFixed(dec));
    setTp2((direction === 'LONG' ? refPx + slDist * 2.2 : refPx - slDist * 2.2).toFixed(dec));
    setTp3((direction === 'LONG' ? refPx + slDist * 3.4 : refPx - slDist * 3.4).toFixed(dec));
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await apiFetch<{ state: PaperAccountState; position: PaperPosition }>('/api/paper/order', {
        method: 'POST',
        body: JSON.stringify({
          symbol,
          direction,
          timeframe: defaultTimeframe,
          riskPct: sizingMode === 'RISK_PCT' ? Number(riskPct) || 1 : undefined,
          orderSize: sizingMode === 'LOTS_UNITS' && Number(orderSize) > 0 ? Number(orderSize) : undefined,
          leverage: Number(leverage) || paperState?.config.defaultLeverage || 30,
          stopLoss: Number(stopLoss) > 0 ? Number(stopLoss) : undefined,
          tp1: Number(tp1) > 0 ? Number(tp1) : undefined,
          tp2: Number(tp2) > 0 ? Number(tp2) : undefined,
          tp3: Number(tp3) > 0 ? Number(tp3) : undefined,
          entryReason: entryReason.trim() || undefined,
        }),
      });
      onPaperStateChange(res.state);
      setActiveListTab('OPEN');
      onNotify?.(
        `Virtual ${res.position.direction} Opened`,
        `${res.position.symbol} ${res.position.sizeLabel} @ ${res.position.entryPrice}`,
        'success'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to place virtual paper order.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExecuteSignal = async (signalId: string) => {
    setError('');
    try {
      const res = await apiFetch<{ state: PaperAccountState; position: PaperPosition }>('/api/paper/execute-signal', {
        method: 'POST',
        body: JSON.stringify({ signalId }),
      });
      onPaperStateChange(res.state);
      setActiveListTab('OPEN');
      onNotify?.(
        `AI Paper Trade Opened (${res.position.signalTradeCode || res.position.symbol})`,
        `${res.position.direction} ${res.position.sizeLabel} @ ${res.position.entryPrice}`,
        'success'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to execute AI signal in paper mode.');
    }
  };

  const handleClosePosition = async (positionId: string) => {
    setError('');
    try {
      const res = await apiFetch<{ state: PaperAccountState; closedTrade: PaperClosedTrade }>(
        `/api/paper/positions/${positionId}/close`,
        { method: 'POST' }
      );
      onPaperStateChange(res.state);
      onNotify?.(
        `Virtual Position Closed (${res.closedTrade.symbol})`,
        `Net P/L: ${res.closedTrade.netPnlUsd >= 0 ? '+' : ''}$${res.closedTrade.netPnlUsd.toFixed(2)}`,
        res.closedTrade.netPnlUsd >= 0 ? 'success' : 'warning'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to close virtual position.');
    }
  };

  const startEditingPos = (pos: PaperPosition) => {
    setEditingPosId(pos.id);
    setEditSl(String(pos.effectiveStopLoss));
    setEditTp1(String(pos.tp1));
    setEditTp2(String(pos.tp2));
    setEditTp3(String(pos.tp3));
  };

  const handleSaveModifyPos = async (positionId: string) => {
    setError('');
    try {
      const res = await apiFetch<{ state: PaperAccountState }>(`/api/paper/positions/${positionId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          stopLoss: Number(editSl),
          tp1: Number(editTp1),
          tp2: Number(editTp2),
          tp3: Number(editTp3),
        }),
      });
      onPaperStateChange(res.state);
      setEditingPosId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update virtual SL/TP.');
    }
  };

  const cfg = paperState?.config;
  const stats = paperState?.stats;
  const dec = activeInst?.decimals ?? 4;

  return (
    <div className="space-y-4">
      {/* Header & Strict Virtual Simulation Banner */}
      <div className="bg-[#0D0D0D] border border-[#D4AF37]/60 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Wallet className="w-5 h-5 text-[#D4AF37]" />
            <h1 className="font-display text-lg font-bold text-[#F5D76E]">
              Virtual Paper Trading Desk
            </h1>
            <span className="px-2 py-0.5 rounded border border-[#00D68F]/50 bg-[#00D68F]/10 text-[10px] font-mono font-bold text-[#00D68F]">
              SIMULATED FUNDS ONLY · NO REAL ORDERS
            </span>
          </div>
          <p className="text-xs text-[#A6A6A6] mt-1">
            Live Bid/Ask feed execution with real spread, slippage, commission, and Forex pip conversion. Zero real broker execution.
          </p>
        </div>

        {/* Mode Switch & Settings Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center p-0.5 rounded bg-[#050505] border border-[#302719]">
            <button
              type="button"
              onClick={() => void handleModeSwitch('MANUAL')}
              className={`h-8 px-3 rounded text-xs font-mono cursor-pointer transition-colors ${
                cfg?.mode !== 'AUTO_AI'
                  ? 'bg-[#D4AF37] text-[#050505] font-bold'
                  : 'text-[#A6A6A6] hover:text-[#F5D76E]'
              }`}
            >
              Manual Paper
            </button>
            <button
              type="button"
              onClick={() => void handleModeSwitch('AUTO_AI')}
              className={`h-8 px-3 rounded text-xs font-mono inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                cfg?.mode === 'AUTO_AI'
                  ? 'bg-[#00D68F] text-[#050505] font-bold'
                  : 'text-[#A6A6A6] hover:text-[#F5D76E]'
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              Automatic AI Paper
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            className="h-9 px-3 rounded border border-[#302719] bg-[#141414] hover:border-[#D4AF37] text-xs font-mono text-[#F5D76E] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Account &amp; Fees</span>
          </button>
        </div>
      </div>

      {/* Collapsible Virtual Account Settings & Reset Bar */}
      {showSettings && cfg && (
        <div className="bg-[#0D0D0D] border border-[#D4AF37]/50 rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#302719] pb-2">
            <span className="text-xs font-mono font-semibold text-[#F5D76E]">
              Virtual Paper Account Configuration &amp; Reset
            </span>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono text-[#A6A6A6]">Reset Balance ($):</span>
              <input
                type="number"
                min={100}
                step={500}
                value={resetBalanceInput}
                onChange={(e) => setResetBalanceInput(e.target.value)}
                className="w-28 h-8 px-2 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
              />
              <button
                type="button"
                onClick={() => void handleResetAccount()}
                className="h-8 px-3 rounded bg-[#FF4D5A]/20 border border-[#FF4D5A]/60 hover:bg-[#FF4D5A]/30 text-xs font-mono text-[#FF4D5A] inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Account</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs font-mono">
            <div>
              <label className="block text-[10px] text-[#A6A6A6] mb-1">Default Risk %</label>
              <input
                type="number"
                min={0.1}
                max={10}
                step={0.1}
                defaultValue={cfg.defaultRiskPct}
                onBlur={(e) => void handleUpdateSettings({ defaultRiskPct: Number(e.target.value) })}
                className="w-full h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5]"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#A6A6A6] mb-1">Default Leverage</label>
              <input
                type="number"
                min={1}
                max={200}
                defaultValue={cfg.defaultLeverage}
                onBlur={(e) => void handleUpdateSettings({ defaultLeverage: Number(e.target.value) })}
                className="w-full h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5]"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#A6A6A6] mb-1">Slippage (pips/bps)</label>
              <input
                type="number"
                min={0}
                step={0.1}
                defaultValue={cfg.slippagePipsOrBps}
                onBlur={(e) => void handleUpdateSettings({ slippagePipsOrBps: Number(e.target.value) })}
                className="w-full h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5]"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#A6A6A6] mb-1">FX Comm ($/lot)</label>
              <input
                type="number"
                min={0}
                step={0.5}
                defaultValue={cfg.commissionPerLotUsd}
                onBlur={(e) => void handleUpdateSettings({ commissionPerLotUsd: Number(e.target.value) })}
                className="w-full h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5]"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#A6A6A6] mb-1">Crypto Fee (%/side)</label>
              <input
                type="number"
                min={0}
                step={0.01}
                defaultValue={cfg.cryptoFeePct}
                onBlur={(e) => void handleUpdateSettings({ cryptoFeePct: Number(e.target.value) })}
                className="w-full h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5]"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#A6A6A6] mb-1">Auto-AI Min Conf %</label>
              <input
                type="number"
                min={40}
                max={95}
                defaultValue={cfg.autoExecuteMinConfidence}
                onBlur={(e) => void handleUpdateSettings({ autoExecuteMinConfidence: Number(e.target.value) })}
                className="w-full h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-xs font-mono text-[#A6A6A6]">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.partialTpEnabled}
                onChange={(e) => void handleUpdateSettings({ partialTpEnabled: e.target.checked })}
                className="accent-[#D4AF37]"
              />
              <span>Partial Take Profits (40% / 35% / 25%)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.moveSlToBeOnTp1}
                onChange={(e) => void handleUpdateSettings({ moveSlToBeOnTp1: e.target.checked })}
                className="accent-[#D4AF37]"
              />
              <span>Auto Move SL to Break-Even on TP1</span>
            </label>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2.5">
        {[
          {
            label: 'Virtual Equity',
            value: `$${(paperState?.equityUsd ?? 10000).toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
            cls: 'text-[#F5D76E]',
          },
          {
            label: 'Available Bal',
            value: `$${(paperState?.availableBalanceUsd ?? 10000).toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
            cls: 'text-[#F5F5F5]',
          },
          {
            label: 'Used Margin',
            value: `$${(paperState?.usedMarginUsd ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
            cls: 'text-[#A6A6A6]',
          },
          {
            label: 'Unrealized P/L',
            value: `${(stats?.unrealizedPnlUsd ?? 0) >= 0 ? '+' : ''}$${(stats?.unrealizedPnlUsd ?? 0).toFixed(2)}`,
            cls: (stats?.unrealizedPnlUsd ?? 0) >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]',
          },
          {
            label: 'Realized P/L',
            value: `${(stats?.realizedPnlUsd ?? 0) >= 0 ? '+' : ''}$${(stats?.realizedPnlUsd ?? 0).toFixed(2)}`,
            cls: (stats?.realizedPnlUsd ?? 0) >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]',
          },
          {
            label: 'Win Rate',
            value: `${stats?.winRatePct ?? 0}%`,
            cls: 'text-[#F5D76E]',
          },
          {
            label: 'Profit Factor',
            value: stats?.profitFactor !== null && stats?.profitFactor !== undefined ? stats.profitFactor.toFixed(2) : '—',
            cls: 'text-[#F5F5F5]',
          },
          {
            label: 'Max Drawdown',
            value: `-${(stats?.maxDrawdownPct ?? 0).toFixed(2)}%`,
            cls: 'text-[#FF4D5A]',
          },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-3">
            <div className="text-[10px] font-mono text-[#A6A6A6] uppercase">{kpi.label}</div>
            <div className={`mt-1 text-sm font-mono font-bold tabular-nums ${kpi.cls}`}>{kpi.value}</div>
          </div>
        ))}
      </div>

      {error && (
        <div className="rounded border border-[#FF4D5A]/60 bg-[#FF4D5A]/10 p-2.5 text-xs font-mono text-[#FF4D5A]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Left: Virtual Order Ticket + Quick AI Signal Import */}
        <div className="xl:col-span-4 space-y-4">
          <form
            onSubmit={handlePlaceOrder}
            className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-4 space-y-3"
          >
            <div className="flex items-center justify-between border-b border-[#302719] pb-2">
              <span className="text-xs font-mono font-semibold text-[#F5D76E] uppercase">
                Manual Virtual Order
              </span>
              <span className="text-[10px] font-mono text-[#00D68F]">SIMULATED TICKET</span>
            </div>

            <div className="grid grid-cols-4 gap-1 p-1 rounded bg-[#050505] border border-[#302719]">
              {(['ALL', 'FOREX', 'CRYPTO', 'GOLD'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setAssetFilter(f)}
                  className={`h-7 rounded text-[11px] font-mono cursor-pointer ${
                    assetFilter === f ? 'bg-[#D4AF37] text-[#050505] font-bold' : 'text-[#A6A6A6]'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-[11px] font-mono text-[#A6A6A6] mb-1">Symbol</label>
              <select
                value={symbol}
                onChange={(e) => {
                  setSymbol(e.target.value);
                  setStopLoss('');
                  setTp1('');
                  setTp2('');
                  setTp3('');
                }}
                className="w-full h-9 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
              >
                {filteredInstruments.map((i) => (
                  <option key={i.symbol} value={i.symbol}>
                    {i.symbol} — {i.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Live Bid/Ask Readout */}
            <div className="rounded border border-[#302719] bg-[#050505] p-2.5 grid grid-cols-3 gap-2 text-center font-mono">
              <div>
                <div className="text-[10px] text-[#A6A6A6]">BID (SELL)</div>
                <div className="text-xs font-bold text-[#FF4D5A] tabular-nums">
                  {liveQuote ? (liveQuote.bid || liveQuote.price).toFixed(dec) : '—'}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[#A6A6A6]">SPREAD</div>
                <div className="text-xs font-bold text-[#F5D76E] tabular-nums">
                  {liveQuote && activeInst
                    ? `${Math.max(0, ((liveQuote.ask || liveQuote.price) - (liveQuote.bid || liveQuote.price)) / activeInst.pipSize).toFixed(1)}`
                    : '—'}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[#A6A6A6]">ASK (BUY)</div>
                <div className="text-xs font-bold text-[#00D68F] tabular-nums">
                  {liveQuote ? (liveQuote.ask || liveQuote.price).toFixed(dec) : '—'}
                </div>
              </div>
            </div>

            {/* BUY / SELL */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDirection('LONG')}
                className={`h-9 rounded border font-display font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  direction === 'LONG'
                    ? 'border-[#00D68F] bg-[#00D68F]/20 text-[#00D68F]'
                    : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" />
                <span>VIRTUAL BUY</span>
              </button>
              <button
                type="button"
                onClick={() => setDirection('SHORT')}
                className={`h-9 rounded border font-display font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  direction === 'SHORT'
                    ? 'border-[#FF4D5A] bg-[#FF4D5A]/20 text-[#FF4D5A]'
                    : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                }`}
              >
                <TrendingDown className="w-3.5 h-3.5" />
                <span>VIRTUAL SELL</span>
              </button>
            </div>

            {/* Position Sizing & Leverage */}
            <div className="grid grid-cols-3 gap-2 text-xs font-mono">
              <div>
                <label className="block text-[10px] text-[#A6A6A6] mb-1">Sizing Mode</label>
                <select
                  value={sizingMode}
                  onChange={(e) => setSizingMode(e.target.value as 'RISK_PCT' | 'LOTS_UNITS')}
                  className="w-full h-8 px-1.5 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5]"
                >
                  <option value="RISK_PCT">Risk %</option>
                  <option value="LOTS_UNITS">{activeInst?.category === 'CRYPTO' ? 'Units' : 'Lots'}</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-[#A6A6A6] mb-1">
                  {sizingMode === 'RISK_PCT' ? 'Risk %' : activeInst?.category === 'CRYPTO' ? 'Coin Qty' : 'Lots'}
                </label>
                {sizingMode === 'RISK_PCT' ? (
                  <input
                    type="number"
                    min={0.1}
                    max={10}
                    step={0.1}
                    value={riskPct}
                    onChange={(e) => setRiskPct(e.target.value)}
                    className="w-full h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5]"
                  />
                ) : (
                  <input
                    type="number"
                    min={0.001}
                    step={activeInst?.category === 'CRYPTO' ? 0.01 : 0.01}
                    value={orderSize}
                    onChange={(e) => setOrderSize(e.target.value)}
                    placeholder={activeInst?.category === 'CRYPTO' ? '0.05' : '0.10'}
                    className="w-full h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5]"
                  />
                )}
              </div>
              <div>
                <label className="block text-[10px] text-[#A6A6A6] mb-1">Leverage (x)</label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={leverage}
                  onChange={(e) => setLeverage(e.target.value)}
                  className="w-full h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5]"
                />
              </div>
            </div>

            {/* SL / TP1 / TP2 / TP3 */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono text-[#A6A6A6]">Risk Protection &amp; Targets</span>
                <button
                  type="button"
                  onClick={autofillLevels}
                  className="text-[10px] font-mono text-[#D4AF37] hover:text-[#F5D76E] cursor-pointer"
                >
                  Auto-fill SL/TP
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                <input
                  type="number"
                  step="any"
                  value={stopLoss}
                  onChange={(e) => setStopLoss(e.target.value)}
                  placeholder="Stop Loss (optional)"
                  className="h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#FF4D5A] placeholder:text-[#666]"
                />
                <input
                  type="number"
                  step="any"
                  value={tp1}
                  onChange={(e) => setTp1(e.target.value)}
                  placeholder="TP1 (40%)"
                  className="h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#00D68F] placeholder:text-[#666]"
                />
                <input
                  type="number"
                  step="any"
                  value={tp2}
                  onChange={(e) => setTp2(e.target.value)}
                  placeholder="TP2 (35%)"
                  className="h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#00D68F] placeholder:text-[#666]"
                />
                <input
                  type="number"
                  step="any"
                  value={tp3}
                  onChange={(e) => setTp3(e.target.value)}
                  placeholder="TP3 (25%)"
                  className="h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#00D68F] placeholder:text-[#666]"
                />
              </div>
            </div>

            <input
              type="text"
              value={entryReason}
              onChange={(e) => setEntryReason(e.target.value)}
              placeholder="Trade thesis / entry note (optional)"
              className="w-full h-8 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
            />

            <button
              type="submit"
              disabled={submitting || !liveQuote}
              className={`w-full h-10 rounded-md font-display font-bold text-xs cursor-pointer disabled:opacity-50 ${
                direction === 'LONG'
                  ? 'bg-[#00D68F] hover:bg-[#19E8A4] text-[#050505]'
                  : 'bg-[#FF4D5A] hover:bg-[#FF6B76] text-[#050505]'
              }`}
            >
              {submitting
                ? 'Simulating Fill...'
                : `Execute Virtual ${direction === 'LONG' ? 'BUY' : 'SELL'} (${symbol})`}
            </button>
          </form>

          {/* AH AI Signal Quick Paper Import */}
          <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-mono font-semibold text-[#F5D76E]">
                <Bot className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Execute Confirmed AH AI Signals</span>
              </div>
              <span className="text-[10px] font-mono text-[#A6A6A6]">
                Mode: {cfg?.mode === 'AUTO_AI' ? 'AUTO' : 'MANUAL'}
              </span>
            </div>

            {readySignals.length === 0 ? (
              <div className="text-[11px] font-mono text-[#A6A6A6]">
                No active confirmed AH AI setups right now. Generate a setup in AI Analysis or AI Assistant.
              </div>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {readySignals.map((sig) => (
                  <div
                    key={sig.id}
                    className="rounded border border-[#302719] bg-[#050505] p-2.5 flex items-center justify-between gap-2 text-xs font-mono"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[#D4AF37] font-semibold">{sig.tradeCode}</span>
                        <span className="text-[#F5F5F5] font-bold">{sig.symbol}</span>
                        <span className={sig.direction === 'LONG' ? 'text-[#00D68F]' : 'text-[#FF4D5A]'}>
                          {sig.direction}
                        </span>
                      </div>
                      <div className="text-[10px] text-[#A6A6A6] truncate">
                        SL {sig.stopLoss} · TP1 {sig.tp1} · Conf {sig.confidenceScore ?? 0}%
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleExecuteSignal(sig.id)}
                      className="h-7 px-2.5 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] font-bold text-[11px] shrink-0 cursor-pointer"
                    >
                      Paper Trade
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Open Positions & Closed Trade History */}
        <div className="xl:col-span-8 bg-[#0D0D0D] border border-[#302719] rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#302719] pb-2.5">
            <div className="flex items-center gap-1 p-0.5 rounded bg-[#050505] border border-[#302719]">
              <button
                type="button"
                onClick={() => setActiveListTab('OPEN')}
                className={`h-8 px-3 rounded text-xs font-mono cursor-pointer ${
                  activeListTab === 'OPEN'
                    ? 'bg-[#D4AF37] text-[#050505] font-bold'
                    : 'text-[#A6A6A6] hover:text-[#F5D76E]'
                }`}
              >
                Open Positions ({paperState?.openPositions.length ?? 0})
              </button>
              <button
                type="button"
                onClick={() => setActiveListTab('HISTORY')}
                className={`h-8 px-3 rounded text-xs font-mono cursor-pointer ${
                  activeListTab === 'HISTORY'
                    ? 'bg-[#D4AF37] text-[#050505] font-bold'
                    : 'text-[#A6A6A6] hover:text-[#F5D76E]'
                }`}
              >
                Closed Trade History ({paperState?.closedTrades.length ?? 0})
              </button>
            </div>

            {paperState?.lastTickEvaluatedAt && (
              <span className="text-[11px] font-mono text-[#A6A6A6] flex items-center gap-1">
                <Activity className="w-3 h-3 text-[#00D68F]" />
                Live SL/TP monitor synced {paperState.lastTickEvaluatedAt.slice(11, 19)} UTC
              </span>
            )}
          </div>

          {activeListTab === 'OPEN' ? (
            !paperState || paperState.openPositions.length === 0 ? (
              <div className="py-12 text-center space-y-1.5">
                <ShieldCheck className="w-7 h-7 text-[#D4AF37] mx-auto" />
                <div className="text-sm font-display font-bold text-[#F5D76E]">No Open Virtual Positions</div>
                <p className="text-xs font-mono text-[#A6A6A6]">
                  Place a manual virtual order on the left, or switch mode to Automatic AI Paper Trading.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {paperState.openPositions.map((pos) => {
                  const inst = instruments.find((i) => i.symbol === pos.symbol);
                  const d = inst?.decimals ?? 4;
                  const totalPosPnl = pos.unrealizedPnlUsd + pos.realizedPartialPnlUsd;
                  const isEditing = editingPosId === pos.id;
                  const isExpanded = expandedRowId === pos.id;

                  return (
                    <div
                      key={pos.id}
                      className="rounded-lg border border-[#302719] bg-[#050505] p-3 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                          <span className="font-display text-sm font-bold text-[#F5F5F5]">{pos.symbol}</span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              pos.direction === 'LONG'
                                ? 'bg-[#00D68F]/15 text-[#00D68F]'
                                : 'bg-[#FF4D5A]/15 text-[#FF4D5A]'
                            }`}
                          >
                            VIRTUAL {pos.direction === 'LONG' ? 'BUY' : 'SELL'}
                          </span>
                          <span className="px-1.5 py-0.5 rounded border border-[#302719] bg-[#111111] text-[10px] text-[#F5D76E]">
                            {pos.source === 'AI_AUTO'
                              ? `AI AUTO ${pos.signalTradeCode || ''}`
                              : pos.source === 'AI_MANUAL_IMPORT'
                              ? `AI IMPORT ${pos.signalTradeCode || ''}`
                              : 'MANUAL'}
                          </span>
                          <span className="text-[#A6A6A6]">
                            {pos.sizeLabel} ({pos.leverage}x)
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <div
                            className={`text-sm font-mono font-bold tabular-nums ${
                              totalPosPnl >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                            }`}
                          >
                            {totalPosPnl >= 0 ? '+' : ''}${totalPosPnl.toFixed(2)}
                          </div>
                          <button
                            type="button"
                            onClick={() => startEditingPos(pos)}
                            title="Edit SL/TP"
                            className="h-7 px-2 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-[11px] font-mono text-[#A6A6A6] hover:text-[#F5D76E] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>SL/TP</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleClosePosition(pos.id)}
                            className="h-7 px-2.5 rounded bg-[#FF4D5A]/20 border border-[#FF4D5A]/60 hover:bg-[#FF4D5A]/30 text-[11px] font-mono font-semibold text-[#FF4D5A] cursor-pointer"
                          >
                            Close
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpandedRowId(isExpanded ? null : pos.id)}
                            className="text-[#A6A6A6] hover:text-[#F5D76E] p-1 cursor-pointer"
                          >
                            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-[11px] font-mono text-[#A6A6A6]">
                        <div>
                          Entry: <span className="text-[#F5D76E]">{pos.entryPrice.toFixed(d)}</span>
                        </div>
                        <div>
                          Mark: <span className="text-[#F5F5F5]">{pos.currentPrice.toFixed(d)}</span>
                        </div>
                        <div>
                          SL:{' '}
                          <span className={pos.breakEvenActive ? 'text-[#00D68F]' : 'text-[#FF4D5A]'}>
                            {pos.effectiveStopLoss.toFixed(d)} {pos.breakEvenActive ? '(BE)' : ''}
                          </span>
                        </div>
                        <div>
                          TP1: <span className={pos.tp1Hit ? 'text-[#00D68F]' : 'text-[#F5F5F5]'}>{pos.tp1.toFixed(d)}{pos.tp1Hit ? ' ✓' : ''}</span>
                        </div>
                        <div>
                          TP2: <span className={pos.tp2Hit ? 'text-[#00D68F]' : 'text-[#F5F5F5]'}>{pos.tp2.toFixed(d)}{pos.tp2Hit ? ' ✓' : ''}</span>
                        </div>
                        <div>
                          TP3: <span className="text-[#F5F5F5]">{pos.tp3.toFixed(d)}</span>
                        </div>
                      </div>

                      {isEditing && (
                        <div className="rounded border border-[#D4AF37]/50 bg-[#0D0D0D] p-2.5 grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono">
                          <input
                            type="number"
                            step="any"
                            value={editSl}
                            onChange={(e) => setEditSl(e.target.value)}
                            placeholder="SL"
                            className="h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#FF4D5A]"
                          />
                          <input
                            type="number"
                            step="any"
                            value={editTp1}
                            onChange={(e) => setEditTp1(e.target.value)}
                            placeholder="TP1"
                            className="h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#00D68F]"
                          />
                          <input
                            type="number"
                            step="any"
                            value={editTp2}
                            onChange={(e) => setEditTp2(e.target.value)}
                            placeholder="TP2"
                            className="h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#00D68F]"
                          />
                          <input
                            type="number"
                            step="any"
                            value={editTp3}
                            onChange={(e) => setEditTp3(e.target.value)}
                            placeholder="TP3"
                            className="h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#00D68F]"
                          />
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleSaveModifyPos(pos.id)}
                              className="flex-1 h-8 rounded bg-[#D4AF37] text-[#050505] font-bold inline-flex items-center justify-center cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingPosId(null)}
                              className="h-8 px-2 rounded border border-[#302719] text-[#A6A6A6] cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}

                      {isExpanded && (
                        <div className="border-t border-[#302719] pt-2 text-[11px] font-mono space-y-1 text-[#A6A6A6]">
                          <div className="text-[#F5F5F5]">
                            <span className="text-[#D4AF37]">Entry Reason: </span>
                            {pos.entryReason}
                          </div>
                          <div>
                            Risk: ${pos.riskAmountUsd.toFixed(2)} · Margin: ${pos.marginUsedUsd.toFixed(2)} · Commission: ${pos.commissionUsd.toFixed(2)} · Remaining Size: {pos.remainingSize}
                          </div>
                          {pos.marketSnapshot && (
                            <div>
                              Snapshot ({pos.marketSnapshot.source}): Bid {pos.marketSnapshot.bid} / Ask {pos.marketSnapshot.ask} · Spread {pos.marketSnapshot.spread}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : !paperState || paperState.closedTrades.length === 0 ? (
            <div className="py-12 text-center text-xs font-mono text-[#A6A6A6]">
              No closed simulated trades yet.
            </div>
          ) : (
            <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
              {paperState.closedTrades.map((t) => {
                const inst = instruments.find((i) => i.symbol === t.symbol);
                const d = inst?.decimals ?? 4;
                const isExpanded = expandedRowId === t.id;
                return (
                  <div
                    key={t.id}
                    className="rounded border border-[#302719] bg-[#050505] overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedRowId(isExpanded ? null : t.id)}
                      className="w-full px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono hover:bg-[#111111] cursor-pointer text-left"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[#F5F5F5]">{t.symbol}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            t.direction === 'LONG'
                              ? 'bg-[#00D68F]/15 text-[#00D68F]'
                              : 'bg-[#FF4D5A]/15 text-[#FF4D5A]'
                          }`}
                        >
                          {t.direction}
                        </span>
                        <span className="text-[#A6A6A6] text-[11px]">{t.sizeLabel}</span>
                        <span className="text-[#A6A6A6] text-[11px]">
                          {t.entryPrice.toFixed(d)} → {t.exitPrice.toFixed(d)}
                        </span>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="text-[11px] text-[#A6A6A6]">{t.exitReason}</span>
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
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5 text-[#A6A6A6]" /> : <ChevronDown className="w-3.5 h-3.5 text-[#A6A6A6]" />}
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="border-t border-[#302719] bg-[#0B0B0B] p-3 text-[11px] font-mono space-y-1 text-[#A6A6A6]">
                        <div className="text-[#F5F5F5]">
                          <span className="text-[#D4AF37]">Entry Reason: </span>
                          {t.entryReason}
                        </div>
                        <div>
                          Source: {t.source} {t.signalTradeCode ? `(${t.signalTradeCode})` : ''} · Risk: ${t.riskAmountUsd.toFixed(2)} · Comm: ${t.commissionUsd.toFixed(2)} · Closed: {t.closedAt.slice(0, 19).replace('T', ' ')} UTC
                        </div>
                        {t.signalSnapshot && (
                          <div className="text-[#F5D76E]">
                            AI Signal Snapshot: {t.signalSnapshot.selectedMethodology || 'AH AI'} · Conf {t.signalSnapshot.confidenceScore ?? 0}% · R:R 1:{t.signalSnapshot.riskReward}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
