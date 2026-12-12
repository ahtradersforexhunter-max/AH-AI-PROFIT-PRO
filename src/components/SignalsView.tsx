import React, { useMemo, useState } from 'react';
import { Activity } from 'lucide-react';
import type { TradeSignal } from '../types/trading';
import SignalCard from './SignalCard';

interface SignalsViewProps {
  signals: TradeSignal[];
  onViewSignalOnChart: (signal: TradeSignal) => void;
  onEvaluateSignal: (signalId: string) => Promise<void>;
  onShareToVip: (signal: TradeSignal) => Promise<void>;
  onPaperTrade?: (signal: TradeSignal) => Promise<void>;
  onGoToAnalysis: () => void;
}

export default function SignalsView({
  signals,
  onViewSignalOnChart,
  onEvaluateSignal,
  onShareToVip,
  onPaperTrade,
  onGoToAnalysis,
}: SignalsViewProps) {
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'ACTIVE' | 'CLOSED'>('ALL');
  const [filterSymbol, setFilterSymbol] = useState<string>('ALL');

  const validSignals = useMemo(
    () => signals.filter((s): s is TradeSignal => Boolean(s && s.id)),
    [signals]
  );

  const symbols = useMemo(
    () => ['ALL', ...Array.from(new Set(validSignals.map((s) => s.symbol)))],
    [validSignals]
  );

  const filtered = useMemo(() => {
    return validSignals.filter((s) => {
      if (filterSymbol !== 'ALL' && s.symbol !== filterSymbol) return false;
      if (filterStatus === 'ACTIVE') {
        return !['CLOSED', 'SL_HIT', 'TP3_HIT', 'INVALIDATED'].includes(s.status);
      }
      if (filterStatus === 'CLOSED') {
        return ['CLOSED', 'SL_HIT', 'TP3_HIT', 'INVALIDATED'].includes(s.status);
      }
      return true;
    });
  }, [validSignals, filterStatus, filterSymbol]);

  return (
    <div className="space-y-4">
      <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#D4AF37]" />
            <h1 className="font-display text-lg font-bold text-[#F5D76E]">
              Trading Signals Ledger ({validSignals.length})
            </h1>
          </div>
          <p className="text-xs text-[#A6A6A6]">
            Closed-candle confirmed AI setups with Break-Even &amp; Smart Trade Management tracking
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filterSymbol}
            onChange={(e) => setFilterSymbol(e.target.value)}
            className="h-8 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
          >
            {symbols.map((sym) => (
              <option key={sym} value={sym}>
                {sym === 'ALL' ? 'All Symbols' : sym}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-0.5 rounded bg-[#050505] border border-[#302719]">
            {(['ALL', 'ACTIVE', 'CLOSED'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilterStatus(st)}
                className={`h-7 px-2.5 rounded text-xs font-mono cursor-pointer ${
                  filterStatus === st
                    ? 'bg-[#D4AF37] text-[#050505] font-semibold'
                    : 'text-[#A6A6A6] hover:text-[#F5D76E]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onGoToAnalysis}
            className="h-8 px-3 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-xs text-[#050505] font-semibold cursor-pointer"
          >
            New AI Setup
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-8 text-center text-sm text-[#A6A6A6]">
          No signals match the active filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {filtered.map((sig) => (
            <SignalCard
              key={sig.id}
              signal={sig}
              onViewOnChart={onViewSignalOnChart}
              onEvaluateSignal={onEvaluateSignal}
              onShareSignal={onShareToVip}
              onPaperTrade={onPaperTrade}
            />
          ))}
        </div>
      )}
    </div>
  );
}
