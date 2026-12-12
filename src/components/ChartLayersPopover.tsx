import React from 'react';
import { Eye, Layers, Sparkles, Trash2 } from 'lucide-react';
import type { ChartLayersState } from '../types/trading';

interface ChartLayersPopoverProps {
  open: boolean;
  onToggleOpen: () => void;
  layers: ChartLayersState;
  onToggleLayer: (key: keyof ChartLayersState) => void;
  aiDrawingsCount: number;
  onShowAiAnalysis: () => void;
  onClearAiDrawings: () => void;
}

const LAYER_LABELS: Array<[keyof ChartLayersState, string]> = [
  ['supportResistance', 'Support / Resistance & PDH/PMH'],
  ['supplyDemand', 'Supply / Demand Zones'],
  ['orderBlocks', 'Order Blocks'],
  ['fvgIfvg', 'FVG / IFVG'],
  ['liquidity', 'Liquidity & Sweeps'],
  ['bosChoch', 'BOS / CHoCH'],
  ['trendlines', 'Trendlines'],
  ['fibonacci', 'Fibonacci'],
  ['aiTradeLevels', 'AI Entry / SL / TP'],
  ['indicators', 'Indicators (EMA / RSI / MACD)'],
  ['volume', 'Volume'],
];

export default function ChartLayersPopover({
  open,
  onToggleOpen,
  layers,
  onToggleLayer,
  aiDrawingsCount,
  onShowAiAnalysis,
  onClearAiDrawings,
}: ChartLayersPopoverProps) {
  const activeCount = Object.values(layers).filter(Boolean).length;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={onToggleOpen}
        title="Toggle Chart Layers"
        className={`h-8 px-2.5 rounded border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
          open
            ? 'border-[#D4AF37] bg-[#1A1710] text-[#F5D76E]'
            : 'border-[#302719] bg-[#0D0D0D] text-[#F5F5F5] hover:border-[#D4AF37]'
        }`}
      >
        <Layers className="w-3.5 h-3.5 text-[#D4AF37]" />
        <span className="hidden sm:inline">Layers ({activeCount})</span>
      </button>

      {open && (
        <div className="absolute left-0 top-10 z-50 w-64 rounded-lg border border-[#302719] bg-[#0D0D0D] p-3 shadow-2xl space-y-2.5">
          <div className="flex items-center justify-between border-b border-[#302719] pb-2">
            <span className="text-[11px] font-mono font-semibold text-[#F5F5F5] flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>Chart Layers</span>
            </span>
            <span className="text-[10px] font-mono text-[#A6A6A6]">
              {aiDrawingsCount} AI objs
            </span>
          </div>

          <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
            {LAYER_LABELS.map(([key, label]) => (
              <label
                key={key}
                className="flex items-center justify-between text-xs text-[#F5F5F5] hover:text-[#F5D76E] cursor-pointer py-0.5"
              >
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={layers[key]}
                  onChange={() => onToggleLayer(key)}
                  className="accent-[#D4AF37] cursor-pointer"
                />
              </label>
            ))}
          </div>

          <div className="pt-2 border-t border-[#302719] grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={onShowAiAnalysis}
              className="h-7 px-2 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <Sparkles className="w-3 h-3" />
              <span>Show AI</span>
            </button>
            <button
              type="button"
              onClick={onClearAiDrawings}
              className="h-7 px-2 rounded border border-[#302719] bg-[#050505] hover:border-[#FF4D5A] text-[#A6A6A6] hover:text-[#FF4D5A] text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear AI</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
