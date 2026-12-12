import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  Layers,
  Lock,
  Search,
  Sliders,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type { ChartDrawing } from '../types/trading';
import { getDefaultDrawingLabel, isIctOrSmcToolType } from '../lib/chartDrawings';

type ManagerFilter = 'ALL' | 'MANUAL' | 'AI' | 'ICT_SMC' | 'RR_SL_TP';

interface ChartObjectManagerModalProps {
  open: boolean;
  onClose: () => void;
  drawings: ChartDrawing[];
  selectedDrawingId: string | null;
  selectedDrawingIds?: string[];
  decimals: number;
  onSelectDrawing: (id: string) => void;
  onUpdateDrawing: (id: string, patch: Partial<ChartDrawing>) => void;
  onDeleteDrawing: (id: string) => void;
  onCloneDrawing: (id: string) => void;
  onMoveDrawingLayer: (id: string, direction: 'up' | 'down') => void;
  onEditDrawing?: (drawing: ChartDrawing) => void;
  onOpenProperties?: (drawing: ChartDrawing) => void;
  onClearManual?: () => void;
}

export default function ChartObjectManagerModal({
  open,
  onClose,
  drawings,
  selectedDrawingId,
  selectedDrawingIds,
  decimals,
  onSelectDrawing,
  onUpdateDrawing,
  onDeleteDrawing,
  onCloneDrawing,
  onMoveDrawingLayer,
  onEditDrawing,
  onOpenProperties,
  onClearManual,
}: ChartObjectManagerModalProps) {
  const [filter, setFilter] = useState<ManagerFilter>('ALL');
  const [query, setQuery] = useState('');

  const filteredDrawings = useMemo(() => {
    const q = query.trim().toLowerCase();
    return drawings.filter((d) => {
      if (filter === 'MANUAL' && d.isAiGenerated) return false;
      if (filter === 'AI' && !d.isAiGenerated) return false;
      if (filter === 'ICT_SMC' && !isIctOrSmcToolType(d.type) && d.type !== 'sr_zone') return false;
      if (
        filter === 'RR_SL_TP' &&
        d.type !== 'long_pos' &&
        d.type !== 'short_pos' &&
        d.type !== 'rr_tool' &&
        d.type !== 'entry_sl_tp' &&
        d.type !== 'sl_tool' &&
        d.type !== 'tp_tool'
      ) {
        return false;
      }
      if (!q) return true;
      const lbl = (d.label || getDefaultDrawingLabel(d.type)).toLowerCase();
      return lbl.includes(q) || d.type.toLowerCase().includes(q);
    });
  }, [drawings, filter, query]);

  if (!open) return null;

  return (
    <div className="absolute top-12 right-3 z-40 w-[340px] sm:w-[390px] max-h-[75vh] flex flex-col rounded-lg border border-[#D4AF37]/70 bg-[#0D0D0D]/98 shadow-2xl overflow-hidden">
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-[#302719] bg-[#080808]">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-[#D4AF37]" />
          <span className="text-xs font-mono font-semibold uppercase tracking-wider text-[#F5D76E]">
            Object Manager ({drawings.length})
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-2.5 border-b border-[#302719] space-y-2 bg-[#080808]/60">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#A6A6A6] absolute left-2.5 top-2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by label or tool type..."
            className="w-full h-7 pl-8 pr-2.5 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
          />
        </div>

        <div className="flex flex-wrap gap-1">
          {(
            [
              ['ALL', 'All'],
              ['MANUAL', 'Manual'],
              ['AI', 'AI'],
              ['ICT_SMC', 'ICT & SMC'],
              ['RR_SL_TP', 'R:R / SL / TP'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer border ${
                filter === id
                  ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F5D76E] font-semibold'
                  : 'border-[#302719] bg-[#050505] text-[#A6A6A6] hover:text-[#F5F5F5]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-[#302719]/60">
        {filteredDrawings.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-[#A6A6A6]">
            No drawings match this filter.
          </div>
        ) : (
          filteredDrawings.map((d) => {
            const selected = d.id === selectedDrawingId || Boolean(selectedDrawingIds?.includes(d.id));
            const title = d.label || getDefaultDrawingLabel(d.type);
            const firstPrice = d.points[0]?.price;
            const secondPrice = d.points[1]?.price;
            const priceTxt =
              firstPrice !== undefined
                ? secondPrice !== undefined && Math.abs(secondPrice - firstPrice) > 1e-9
                  ? `${firstPrice.toFixed(decimals)} → ${secondPrice.toFixed(decimals)}`
                  : firstPrice.toFixed(decimals)
                : '—';
            const isEditableTool =
              d.type === 'long_pos' ||
              d.type === 'short_pos' ||
              d.type === 'rr_tool' ||
              d.type === 'entry_sl_tp' ||
              d.type === 'sl_tool' ||
              d.type === 'tp_tool';
            const isIctSmc = isIctOrSmcToolType(d.type);

            return (
              <div
                key={d.id}
                onClick={() => onSelectDrawing(d.id)}
                className={`px-3 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                  selected ? 'bg-[#1A1710] border-l-2 border-l-[#D4AF37]' : 'hover:bg-[#14120D]'
                } ${d.hidden ? 'opacity-50' : ''}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0 border border-[#302719]"
                      style={{ backgroundColor: d.color || '#D4AF37' }}
                    />
                    <span className="text-xs font-medium text-[#F5F5F5] truncate">{title}</span>
                    {d.isAiGenerated && (
                      <span className="px-1 py-0.2 rounded bg-[#D4AF37]/15 text-[#F5D76E] text-[9px] font-mono">
                        AI
                      </span>
                    )}
                    {isIctSmc && (
                      <button
                        type="button"
                        title="Toggle Confirmed vs Possible"
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateDrawing(d.id, {
                            structureState: d.structureState === 'POSSIBLE' ? 'CONFIRMED' : 'POSSIBLE',
                          });
                        }}
                        className={`px-1 rounded text-[9px] font-mono inline-flex items-center gap-0.5 cursor-pointer ${
                          d.structureState === 'POSSIBLE'
                            ? 'bg-[#F5D76E]/10 text-[#F5D76E]'
                            : 'bg-[#00D68F]/15 text-[#00D68F]'
                        }`}
                      >
                        <CheckCircle2 className="w-2.5 h-2.5" />
                        <span>{d.structureState === 'POSSIBLE' ? 'POSS' : 'CONF'}</span>
                      </button>
                    )}
                  </div>
                  <div className="text-[10px] font-mono text-[#A6A6A6] truncate pl-4 mt-0.5">
                    {d.type.replace(/_/g, ' ')}
                    {d.timeframe ? ` · ${d.timeframe}` : ''} · {priceTxt}
                  </div>
                </div>

                <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                  {!d.isAiGenerated && (
                    <>
                      <button
                        type="button"
                        title="Bring Forward"
                        onClick={() => onMoveDrawingLayer(d.id, 'up')}
                        className="p-1 rounded text-[#A6A6A6] hover:text-[#F5D76E] cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        title="Send Backward"
                        onClick={() => onMoveDrawingLayer(d.id, 'down')}
                        className="p-1 rounded text-[#A6A6A6] hover:text-[#F5D76E] cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </>
                  )}
                  {onOpenProperties && (
                    <button
                      type="button"
                      title="Style & Properties"
                      onClick={() => onOpenProperties(d)}
                      className="p-1 rounded text-[#A6A6A6] hover:text-[#F5D76E] cursor-pointer"
                    >
                      <Sliders className="w-3 h-3" />
                    </button>
                  )}
                  {isEditableTool && onEditDrawing && (
                    <button
                      type="button"
                      title="Edit Levels"
                      onClick={() => onEditDrawing(d)}
                      className="p-1 rounded text-[#A6A6A6] hover:text-[#F5D76E] cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    title="Clone"
                    onClick={() => onCloneDrawing(d.id)}
                    className="p-1 rounded text-[#A6A6A6] hover:text-[#F5D76E] cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    title={d.locked ? 'Unlock' : 'Lock'}
                    onClick={() => onUpdateDrawing(d.id, { locked: !d.locked })}
                    className={`p-1 rounded cursor-pointer ${
                      d.locked ? 'text-[#F5D76E]' : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
                    }`}
                  >
                    {d.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                  </button>
                  <button
                    type="button"
                    title={d.hidden ? 'Show' : 'Hide'}
                    onClick={() => onUpdateDrawing(d.id, { hidden: !d.hidden })}
                    className={`p-1 rounded cursor-pointer ${
                      d.hidden ? 'text-[#FF4D5A]' : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
                    }`}
                  >
                    {d.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  </button>
                  <button
                    type="button"
                    title="Delete"
                    onClick={() => onDeleteDrawing(d.id)}
                    className="p-1 rounded text-[#A6A6A6] hover:text-[#FF4D5A] cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {onClearManual && drawings.some((d) => !d.isAiGenerated) && (
        <div className="px-3 py-2 border-t border-[#302719] bg-[#080808] flex items-center justify-between text-[11px]">
          <span className="text-[#A6A6A6] font-mono">
            {drawings.filter((d) => !d.isAiGenerated).length} manual · {drawings.filter((d) => d.isAiGenerated).length} AI
          </span>
          <button
            type="button"
            onClick={onClearManual}
            className="px-2 py-1 rounded border border-[#FF4D5A]/50 text-[#FF4D5A] hover:bg-[#FF4D5A]/15 font-mono cursor-pointer"
          >
            Clear Manual
          </button>
        </div>
      )}
    </div>
  );
}
