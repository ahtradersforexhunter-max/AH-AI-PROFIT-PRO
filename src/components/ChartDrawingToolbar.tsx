import React, { useState } from 'react';
import {
  Activity,
  Anchor,
  ArrowDownFromLine,
  ArrowRight,
  ArrowUpFromLine,
  ArrowUpRight,
  Box,
  CalendarRange,
  CheckCircle2,
  Circle,
  Clock,
  Columns2,
  Compass,
  Copy,
  Crosshair,
  Dot,
  Edit3,
  Eye,
  EyeOff,
  GitBranch,
  Grid,
  Highlighter,
  Info,
  Landmark,
  Layers,
  Lock,
  Magnet,
  MessageSquare,
  Minus,
  MousePointer,
  MoveHorizontal,
  MoveRight,
  Navigation,
  Pencil,
  Pin,
  Plus,
  Redo2,
  Route,
  Ruler,
  Scale,
  Shapes,
  ShieldAlert,
  Signpost,
  Smile,
  ArrowDownToLine,
  ArrowUpToLine,
  Clipboard,
  Sliders,
  Spline,
  Square,
  Star,
  Sticker,
  StickyNote,
  Tag,
  Target,
  Trash2,
  TrendingUp,
  Triangle,
  Type,
  Undo2,
  Unlock,
  Waves,
  Zap,
} from 'lucide-react';
import type { Candle, ChartDrawing, ChartDrawingType, TechnicalSnapshot } from '../types/trading';
import {
  DRAW_PALETTE,
  evaluateRRSimulation,
  evaluateStopLossTool,
  evaluateTakeProfitTool,
  isIctOrSmcToolType,
  isSessionRefToolType,
  isZoneBoxToolType,
} from '../lib/chartDrawings';
import { loadUserAccountBalance } from '../lib/accountBalance';

export type CursorTool = 'cursor' | 'crosshair' | 'cursor_dot' | 'cursor_arrow';
export type DrawTool = CursorTool | ChartDrawingType;

export const CURSOR_TOOLS = new Set<DrawTool>(['cursor', 'crosshair', 'cursor_dot', 'cursor_arrow']);

export function isCursorDrawTool(tool: DrawTool): boolean {
  return CURSOR_TOOLS.has(tool);
}

export const ICON_GLYPH_PRESETS: Record<'icon_arrow' | 'icon_shape' | 'icon_emoji' | 'icon_sticker', string[]> = {
  icon_arrow: ['⬆', '⬇', '➡', '⬅', '↗', '↘', '⬆ BUY', '⬇ SELL'],
  icon_shape: ['★', '◆', '▲', '▼', '●', '■', '✦', '⬟'],
  icon_emoji: ['🚀', '🔥', '🎯', '💰', '⚠️', '✅', '❌', '👀'],
  icon_sticker: ['💎 HAND', '🐋 WHALE', '🏦 BANK', '⚡ SWEEP', '🛡 SL SAFE', '🏆 TP HIT'],
};

export interface ToolOption {
  id: DrawTool;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface ToolGroup {
  id: string;
  title: string;
  defaultTool: DrawTool;
  items: ToolOption[];
}

export const TOOL_GROUPS: ToolGroup[] = [
  {
    id: 'cursor',
    title: '1. Cursor',
    defaultTool: 'crosshair',
    items: [
      { id: 'crosshair', label: 'Cross', icon: Crosshair },
      { id: 'cursor_dot', label: 'Dot', icon: Dot },
      { id: 'cursor_arrow', label: 'Arrow', icon: Navigation },
      { id: 'cursor', label: 'Select / Pan', icon: MousePointer },
    ],
  },
  {
    id: 'trendlines',
    title: '2. Trend Line Tools',
    defaultTool: 'trendline',
    items: [
      { id: 'trendline', label: 'Trend Line', icon: TrendingUp },
      { id: 'info_line', label: 'Info Line', icon: Info },
      { id: 'extended', label: 'Extended Line', icon: MoveHorizontal },
      { id: 'trend_angle', label: 'Trend Angle', icon: Compass },
      { id: 'horizontal', label: 'Horizontal Line', icon: Minus },
      { id: 'horizontal_ray', label: 'Horizontal Ray', icon: MoveRight },
      { id: 'vertical', label: 'Vertical Line', icon: Columns2 },
      { id: 'cross_line', label: 'Cross Line', icon: Plus },
      { id: 'ray', label: 'Ray', icon: ArrowUpRight },
      { id: 'arrow', label: 'Arrow Line', icon: ArrowRight },
      { id: 'sr_zone', label: 'Support / Resistance Zone', icon: Layers },
    ],
  },
  {
    id: 'channels',
    title: '3. Channels',
    defaultTool: 'channel',
    items: [
      { id: 'channel', label: 'Parallel Channel', icon: Layers },
      { id: 'horizontal_channel', label: 'Horizontal Channel', icon: Minus },
      { id: 'regression_trend', label: 'Regression Trend', icon: TrendingUp },
      { id: 'flat_top_bottom', label: 'Flat Top/Bottom', icon: Columns2 },
      { id: 'disjoint_channel', label: 'Disjoint Channel', icon: GitBranch },
    ],
  },
  {
    id: 'pitchforks',
    title: '4. Pitchforks',
    defaultTool: 'pitchfork',
    items: [
      { id: 'pitchfork', label: 'Pitchfork', icon: GitBranch },
      { id: 'schiff_pitchfork', label: 'Schiff Pitchfork', icon: GitBranch },
      { id: 'modified_schiff_pitchfork', label: 'Modified Schiff Pitchfork', icon: GitBranch },
      { id: 'inside_pitchfork', label: 'Inside Pitchfork', icon: GitBranch },
    ],
  },
  {
    id: 'gann_fib',
    title: '5. Gann and Fibonacci Tools',
    defaultTool: 'fibonacci',
    items: [
      { id: 'fibonacci', label: 'Fibonacci Retracement', icon: GitBranch },
      { id: 'fib_extension', label: 'Trend-Based Fib Extension', icon: TrendingUp },
      { id: 'fib_trend_extension', label: 'Fib Trend Extension (3-Pt)', icon: TrendingUp },
      { id: 'fib_channel', label: 'Fib Channel', icon: Layers },
      { id: 'fib_timezone', label: 'Fib Time Zone', icon: Columns2 },
      { id: 'fib_fan', label: 'Fib Speed Resistance Fan', icon: Compass },
      { id: 'fib_arc', label: 'Fib Arc', icon: Circle },
      { id: 'gann_box', label: 'Gann Box', icon: Grid },
      { id: 'gann_fan', label: 'Gann Fan', icon: Compass },
    ],
  },
  {
    id: 'patterns',
    title: '6. Patterns',
    defaultTool: 'xabcd_pattern',
    items: [
      { id: 'xabcd_pattern', label: 'XABCD Pattern', icon: Waves },
      { id: 'abcd_pattern', label: 'ABCD Pattern', icon: Waves },
      { id: 'head_and_shoulders', label: 'Head and Shoulders', icon: TrendingUp },
      { id: 'elliott_impulse', label: 'Elliott Impulse Wave', icon: Waves },
      { id: 'elliott_correction', label: 'Elliott Correction Wave', icon: Waves },
    ],
  },
  {
    id: 'shapes',
    title: '7. Geometric Shapes',
    defaultTool: 'rectangle',
    items: [
      { id: 'rectangle', label: 'Rectangle', icon: Square },
      { id: 'rotated_rectangle', label: 'Rotated Rectangle', icon: Box },
      { id: 'path', label: 'Path', icon: Route },
      { id: 'circle', label: 'Circle', icon: Circle },
      { id: 'ellipse', label: 'Ellipse', icon: Circle },
      { id: 'triangle', label: 'Triangle', icon: Triangle },
      { id: 'polyline', label: 'Polyline', icon: Spline },
    ],
  },
  {
    id: 'annotations',
    title: '8. Annotation Tools',
    defaultTool: 'text',
    items: [
      { id: 'text', label: 'Text', icon: Type },
      { id: 'anchored_text', label: 'Anchored Text', icon: Anchor },
      { id: 'note', label: 'Note', icon: StickyNote },
      { id: 'callout', label: 'Callout', icon: MessageSquare },
      { id: 'price_note', label: 'Price Note', icon: Tag },
      { id: 'signpost', label: 'Signpost', icon: Signpost },
    ],
  },
  {
    id: 'measurement',
    title: '9. Measurement Tools',
    defaultTool: 'long_pos',
    items: [
      { id: 'price_range', label: 'Price Range', icon: Ruler },
      { id: 'date_range', label: 'Date Range', icon: CalendarRange },
      { id: 'date_price_range', label: 'Date and Price Range', icon: Scale },
      { id: 'long_pos', label: 'Long Position', icon: ArrowUpFromLine },
      { id: 'short_pos', label: 'Short Position', icon: ArrowDownFromLine },
      { id: 'rr_tool', label: 'Risk / Reward', icon: Scale },
      { id: 'entry_sl_tp', label: 'Entry / SL / TP', icon: TrendingUp },
      { id: 'sl_tool', label: 'Stop Loss Tool', icon: ShieldAlert },
      { id: 'tp_tool', label: 'Take Profit Tool', icon: Target },
    ],
  },
  {
    id: 'icons',
    title: '10. Icons',
    defaultTool: 'icon_arrow',
    items: [
      { id: 'icon_arrow', label: 'Arrows', icon: ArrowUpRight },
      { id: 'icon_shape', label: 'Shapes', icon: Shapes },
      { id: 'icon_emoji', label: 'Emojis', icon: Smile },
      { id: 'icon_sticker', label: 'Stickers', icon: Sticker },
    ],
  },
  {
    id: 'other',
    title: '11. Other Tools',
    defaultTool: 'brush',
    items: [
      { id: 'brush', label: 'Brush', icon: Pencil },
      { id: 'highlighter', label: 'Highlighter', icon: Highlighter },
      { id: 'path', label: 'Path', icon: Route },
      { id: 'measure', label: 'Measure', icon: Ruler },
    ],
  },
  {
    id: 'ict',
    title: '12. ICT Institutional Tools',
    defaultTool: 'ict_fvg',
    items: [
      { id: 'ict_fvg', label: 'Fair Value Gap (FVG)', icon: Box },
      { id: 'ict_ifvg', label: 'Inverse FVG (IFVG)', icon: Box },
      { id: 'ict_bull_ob', label: 'Bullish Order Block', icon: Square },
      { id: 'ict_bear_ob', label: 'Bearish Order Block', icon: Square },
      { id: 'ict_breaker', label: 'Breaker Block', icon: Layers },
      { id: 'ict_mitigation', label: 'Mitigation Block', icon: Layers },
      { id: 'ict_bpr', label: 'Balanced Price Range (BPR)', icon: Columns2 },
      { id: 'ict_liquidity_zone', label: 'Liquidity Zone', icon: Waves },
      { id: 'ict_bsl', label: 'Buy-Side Liquidity (BSL)', icon: Minus },
      { id: 'ict_ssl', label: 'Sell-Side Liquidity (SSL)', icon: Minus },
      { id: 'ict_eqh', label: 'Equal Highs (EQH)', icon: Minus },
      { id: 'ict_eql', label: 'Equal Lows (EQL)', icon: Minus },
      { id: 'ict_premium_discount', label: 'Premium / Discount / EQ', icon: Scale },
      { id: 'ict_pdh', label: 'Previous Day High (PDH)', icon: Clock },
      { id: 'ict_pdl', label: 'Previous Day Low (PDL)', icon: Clock },
      { id: 'ict_pwh', label: 'Previous Week High (PWH)', icon: CalendarRange },
      { id: 'ict_pwl', label: 'Previous Week Low (PWL)', icon: CalendarRange },
      { id: 'ict_asia_hl', label: 'Asian Session H/L', icon: Landmark },
      { id: 'ict_london_hl', label: 'London Session H/L', icon: Landmark },
      { id: 'ict_ny_hl', label: 'New York Session H/L', icon: Landmark },
    ],
  },
  {
    id: 'smc',
    title: '13. Smart Money Concepts (SMC)',
    defaultTool: 'smc_bos',
    items: [
      { id: 'smc_bos', label: 'Break of Structure (BOS)', icon: TrendingUp },
      { id: 'smc_choch', label: 'Change of Character (CHoCH)', icon: Activity },
      { id: 'smc_mss', label: 'Market Structure Shift (MSS)', icon: Zap },
      { id: 'smc_swing_high', label: 'Swing High', icon: ArrowUpRight },
      { id: 'smc_swing_low', label: 'Swing Low', icon: ArrowDownFromLine },
      { id: 'smc_internal', label: 'Internal Structure', icon: GitBranch },
      { id: 'smc_external', label: 'External Structure', icon: GitBranch },
      { id: 'smc_supply', label: 'Supply Zone', icon: Square },
      { id: 'smc_demand', label: 'Demand Zone', icon: Square },
      { id: 'smc_inducement', label: 'Inducement (IDM)', icon: Target },
      { id: 'smc_displacement', label: 'Displacement Candle', icon: Zap },
      { id: 'smc_sweep', label: 'Liquidity Sweep', icon: Waves },
    ],
  },
];

export const ALL_TOOL_OPTIONS: ToolOption[] = TOOL_GROUPS.flatMap((g) => g.items).filter(
  (item, idx, arr) => arr.findIndex((o) => o.id === item.id) === idx
);

interface ChartDrawingToolbarProps {
  drawTool: DrawTool;
  onSelectTool: (tool: DrawTool) => void;
  selectedIconGlyph: string;
  onSelectIconGlyph: (glyph: string) => void;
  drawColor: string;
  onSelectColor: (color: string) => void;
  magnetMode: boolean;
  onToggleMagnet: () => void;
  stayInDrawing: boolean;
  onToggleStayInDrawing: () => void;
  lockAllDrawings: boolean;
  onToggleLockAll: () => void;
  hideAllDrawings: boolean;
  onToggleHideAll: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  hasSelectedDrawing: boolean;
  onDeleteSelected: () => void;
  onDeleteAllManual: () => void;
  favoriteTools?: DrawTool[];
  onToggleFavorite?: (tool: DrawTool) => void;
  onOpenDefaultsModal?: () => void;
}

export default function ChartDrawingToolbar({
  drawTool,
  onSelectTool,
  selectedIconGlyph,
  onSelectIconGlyph,
  drawColor,
  onSelectColor,
  magnetMode,
  onToggleMagnet,
  stayInDrawing,
  onToggleStayInDrawing,
  lockAllDrawings,
  onToggleLockAll,
  hideAllDrawings,
  onToggleHideAll,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  hasSelectedDrawing,
  onDeleteSelected,
  onDeleteAllManual,
  favoriteTools = [],
  onToggleFavorite,
  onOpenDefaultsModal,
}: ChartDrawingToolbarProps) {
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [lastUsedByGroup, setLastUsedByGroup] = useState<Record<string, DrawTool>>({});

  return (
    <div className="w-11 shrink-0 bg-[#0D0D0D] border-r border-[#302719] flex flex-col items-center py-1.5 gap-0.5 z-30 relative select-none overflow-visible">
      {TOOL_GROUPS.map((group) => {
        const activeInGroup = group.items.find((it) => it.id === drawTool);
        const lastUsed = lastUsedByGroup[group.id];
        const currentToolOption =
          activeInGroup ||
          group.items.find((it) => it.id === lastUsed) ||
          group.items[0];
        const Icon = currentToolOption.icon;
        const isGroupActive = Boolean(activeInGroup);

        return (
          <div key={group.id} className="relative flex items-center">
            <button
              type="button"
              title={`${group.title}: ${currentToolOption.label}`}
              onClick={() => {
                if (openGroup === group.id) {
                  setOpenGroup(null);
                } else {
                  onSelectTool(currentToolOption.id);
                  setOpenGroup(group.id);
                }
              }}
              className={`w-8 h-7 rounded flex items-center justify-center transition-colors cursor-pointer relative ${
                isGroupActive
                  ? 'bg-[#D4AF37] text-[#050505]'
                  : 'text-[#A6A6A6] hover:text-[#F5F5F5] hover:bg-[#1A1710]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="absolute bottom-0.5 right-0.5 w-1 h-1 border-r border-b border-current opacity-70" />
            </button>

            {openGroup === group.id && (
              <div
                onMouseLeave={() => setOpenGroup(null)}
                className="absolute left-11 top-0 z-50 w-60 max-h-[75vh] overflow-y-auto rounded border border-[#302719] bg-[#0D0D0D] p-1.5 shadow-2xl space-y-0.5"
              >
                <div className="px-2 py-1 text-[10px] font-mono uppercase tracking-wider text-[#F5D76E] border-b border-[#302719] mb-1">
                  {group.title}
                </div>
                {group.items.map((item) => {
                  const ItemIcon = item.icon;
                  const active = drawTool === item.id;
                  const isFav = favoriteTools.includes(item.id);
                  const iconCat =
                    item.id === 'icon_arrow' ||
                    item.id === 'icon_shape' ||
                    item.id === 'icon_emoji' ||
                    item.id === 'icon_sticker'
                      ? item.id
                      : null;
                  return (
                    <div key={`${group.id}-${item.id}`} className="space-y-1">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectTool(item.id);
                            setLastUsedByGroup((prev) => ({ ...prev, [group.id]: item.id }));
                            if (iconCat) {
                              onSelectIconGlyph(ICON_GLYPH_PRESETS[iconCat][0]);
                            } else {
                              setOpenGroup(null);
                            }
                          }}
                          className={`flex-1 px-2 py-1.5 rounded text-left text-xs flex items-center gap-2 cursor-pointer ${
                            active
                              ? 'bg-[#D4AF37]/20 text-[#F5D76E] border border-[#D4AF37]/50'
                              : 'text-[#F5F5F5] hover:bg-[#1A1710]'
                          }`}
                        >
                          <ItemIcon className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </button>
                        {onToggleFavorite && (
                          <button
                            type="button"
                            title={isFav ? 'Remove from Favorites' : 'Pin to Favorites Bar'}
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleFavorite(item.id);
                            }}
                            className={`p-1.5 rounded cursor-pointer ${
                              isFav ? 'text-[#FFD700]' : 'text-[#A6A6A6]/60 hover:text-[#F5D76E]'
                            }`}
                          >
                            <Star className={`w-3 h-3 ${isFav ? 'fill-current' : ''}`} />
                          </button>
                        )}
                      </div>
                      {iconCat && active && (
                        <div className="grid grid-cols-4 gap-1 px-1 pb-1">
                          {ICON_GLYPH_PRESETS[iconCat].map((glyph) => (
                            <button
                              key={glyph}
                              type="button"
                              onClick={() => {
                                onSelectIconGlyph(glyph);
                                setOpenGroup(null);
                              }}
                              className={`px-1 py-1 rounded text-[11px] font-mono border cursor-pointer truncate ${
                                selectedIconGlyph === glyph
                                  ? 'border-[#D4AF37] bg-[#D4AF37]/25 text-[#F5F5F5]'
                                  : 'border-[#302719] bg-[#050505] text-[#F5F5F5] hover:border-[#D4AF37]/60'
                              }`}
                            >
                              {glyph}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      <div className="w-6 h-px bg-[#302719] my-0.5 shrink-0" />

      <button
        type="button"
        title="Magnet Mode (Snap to Candle OHLC)"
        onClick={onToggleMagnet}
        className={`w-8 h-7 rounded flex items-center justify-center cursor-pointer ${
          magnetMode
            ? 'bg-[#D4AF37]/20 border border-[#D4AF37] text-[#F5D76E]'
            : 'text-[#A6A6A6] hover:text-[#F5F5F5] hover:bg-[#1A1710]'
        }`}
      >
        <Magnet className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        title="Stay in Drawing Mode"
        onClick={onToggleStayInDrawing}
        className={`w-8 h-7 rounded flex items-center justify-center cursor-pointer ${
          stayInDrawing
            ? 'bg-[#D4AF37]/20 border border-[#D4AF37] text-[#F5D76E]'
            : 'text-[#A6A6A6] hover:text-[#F5F5F5] hover:bg-[#1A1710]'
        }`}
      >
        <Pin className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        title={lockAllDrawings ? 'Unlock All Drawings' : 'Lock All Drawings'}
        onClick={onToggleLockAll}
        className={`w-8 h-7 rounded flex items-center justify-center cursor-pointer ${
          lockAllDrawings
            ? 'bg-[#D4AF37]/20 border border-[#D4AF37] text-[#F5D76E]'
            : 'text-[#A6A6A6] hover:text-[#F5F5F5] hover:bg-[#1A1710]'
        }`}
      >
        {lockAllDrawings ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
      </button>

      <button
        type="button"
        title={hideAllDrawings ? 'Show All Drawings' : 'Hide All Drawings'}
        onClick={onToggleHideAll}
        className={`w-8 h-7 rounded flex items-center justify-center cursor-pointer ${
          hideAllDrawings
            ? 'bg-[#FF4D5A]/20 border border-[#FF4D5A] text-[#FF4D5A]'
            : 'text-[#A6A6A6] hover:text-[#F5F5F5] hover:bg-[#1A1710]'
        }`}
      >
        {hideAllDrawings ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
      </button>

      <div className="w-6 h-px bg-[#302719] my-0.5 shrink-0" />

      <div className="grid grid-cols-2 gap-1 py-0.5 shrink-0">
        {DRAW_PALETTE.slice(0, 6).map((c) => (
          <button
            key={c}
            type="button"
            title={`Color ${c}`}
            onClick={() => onSelectColor(c)}
            className={`w-3 h-3 rounded-full border cursor-pointer transition-transform ${
              drawColor === c ? 'border-white scale-125' : 'border-[#302719]'
            }`}
            style={{ backgroundColor: c }}
          />
        ))}
      </div>

      <div className="w-6 h-px bg-[#302719] my-0.5 shrink-0" />

      <button
        type="button"
        title="Undo Drawing"
        disabled={!canUndo}
        onClick={onUndo}
        className="w-8 h-6 rounded flex items-center justify-center text-[#A6A6A6] hover:text-[#F5F5F5] hover:bg-[#1A1710] disabled:opacity-30 cursor-pointer"
      >
        <Undo2 className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        title="Redo Drawing"
        disabled={!canRedo}
        onClick={onRedo}
        className="w-8 h-6 rounded flex items-center justify-center text-[#A6A6A6] hover:text-[#F5F5F5] hover:bg-[#1A1710] disabled:opacity-30 cursor-pointer"
      >
        <Redo2 className="w-3.5 h-3.5" />
      </button>

      {hasSelectedDrawing && (
        <button
          type="button"
          title="Delete Selected Drawing"
          onClick={onDeleteSelected}
          className="w-8 h-6 rounded flex items-center justify-center text-[#FF4D5A] hover:bg-[#FF4D5A]/15 cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}

      {onOpenDefaultsModal && (
        <button
          type="button"
          title="Global Drawing Tool Defaults"
          onClick={onOpenDefaultsModal}
          className="w-8 h-6 rounded flex items-center justify-center text-[#A6A6A6] hover:text-[#F5D76E] hover:bg-[#1A1710] cursor-pointer mt-auto"
        >
          <Sliders className="w-3.5 h-3.5" />
        </button>
      )}

      <button
        type="button"
        title="Delete All Manual Drawings"
        onClick={onDeleteAllManual}
        className={`w-8 h-6 rounded flex items-center justify-center text-[#A6A6A6] hover:text-[#FF4D5A] hover:bg-[#1A1710] cursor-pointer ${
          onOpenDefaultsModal ? '' : 'mt-auto'
        }`}
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export function SelectedDrawingPropertyBar({
  drawing,
  selectedCount = 1,
  onUpdate,
  onDelete,
  onClone,
  onOpenProperties,
  onCopyStyle,
  onPasteStyle,
  canPasteStyle,
  onSaveAsDefault,
  onBringToFront,
  onSendToBack,
  onOpenRREditor,
  onOpenSLEditor,
  onOpenTPEditor,
  onSnapSessionLevel,
  candles = [],
  decimals = 2,
  instrument,
  technical,
  defaultBalance,
}: {
  drawing: ChartDrawing;
  selectedCount?: number;
  onUpdate: (patch: Partial<ChartDrawing>) => void;
  onDelete: () => void;
  onClone?: () => void;
  onOpenProperties?: () => void;
  onCopyStyle?: () => void;
  onPasteStyle?: () => void;
  canPasteStyle?: boolean;
  onSaveAsDefault?: () => void;
  onBringToFront?: () => void;
  onSendToBack?: () => void;
  onOpenRREditor?: () => void;
  onOpenSLEditor?: () => void;
  onOpenTPEditor?: () => void;
  onSnapSessionLevel?: () => void;
  candles?: Candle[];
  decimals?: number;
  instrument?: { pipSize?: number; contractSize?: number };
  technical?: TechnicalSnapshot | null;
  defaultBalance?: number;
}) {
  const [editingLabel, setEditingLabel] = useState(false);
  const [labelDraft, setLabelDraft] = useState(drawing.label || '');

  const isShape =
    isZoneBoxToolType(drawing.type) ||
    drawing.type === 'rotated_rectangle' ||
    drawing.type === 'circle' ||
    drawing.type === 'ellipse' ||
    drawing.type === 'triangle' ||
    drawing.type === 'channel' ||
    drawing.type === 'horizontal_channel' ||
    drawing.type === 'regression_trend' ||
    drawing.type === 'flat_top_bottom' ||
    drawing.type === 'disjoint_channel' ||
    drawing.type === 'date_range' ||
    drawing.type === 'tp_tool';
  const canExtendRight =
    isZoneBoxToolType(drawing.type) ||
    drawing.type === 'trendline' ||
    drawing.type === 'info_line' ||
    drawing.type === 'trend_angle' ||
    drawing.type === 'horizontal_channel' ||
    drawing.type === 'fibonacci' ||
    drawing.type === 'fib_extension' ||
    drawing.type === 'fib_trend_extension';
  const canExtendLeft =
    drawing.type === 'trendline' ||
    drawing.type === 'info_line' ||
    drawing.type === 'trend_angle' ||
    drawing.type === 'horizontal_channel' ||
    drawing.type === 'ray' ||
    drawing.type === 'arrow' ||
    drawing.type === 'fibonacci' ||
    drawing.type === 'fib_extension' ||
    drawing.type === 'fib_trend_extension' ||
    drawing.type === 'ict_bsl' ||
    drawing.type === 'ict_ssl' ||
    drawing.type === 'ict_eqh' ||
    drawing.type === 'ict_eql';
  const isRR =
    drawing.type === 'long_pos' ||
    drawing.type === 'short_pos' ||
    drawing.type === 'rr_tool' ||
    drawing.type === 'entry_sl_tp';
  const isSLTool = drawing.type === 'sl_tool';
  const isTPTool = drawing.type === 'tp_tool';
  const isIctSmc = isIctOrSmcToolType(drawing.type);
  const isSessionRef = isSessionRefToolType(drawing.type);

  const resolvedDefaultBalance = defaultBalance && defaultBalance > 0 ? defaultBalance : loadUserAccountBalance();
  const rrSim = isRR
    ? evaluateRRSimulation({
        drawing,
        candles,
        decimals,
        instrument,
        defaultBalance: resolvedDefaultBalance,
      })
    : null;
  const slEval = isSLTool
    ? evaluateStopLossTool({ drawing, candles, decimals, instrument, technical })
    : null;
  const tpEval = isTPTool
    ? evaluateTakeProfitTool({ drawing, candles, decimals })
    : null;

  const handleToggleRRSide = () => {
    if (!rrSim || drawing.points.length < 2) return;
    const nextSide: 'LONG' | 'SHORT' = rrSim.side === 'LONG' ? 'SHORT' : 'LONG';
    const entryPt = drawing.points[0];
    const nextSl = Number(
      (nextSide === 'LONG' ? entryPt.price - rrSim.riskDist : entryPt.price + rrSim.riskDist).toFixed(decimals)
    );
    const nextTp = Number(
      (nextSide === 'LONG' ? entryPt.price + rrSim.rewardDist : entryPt.price - rrSim.rewardDist).toFixed(decimals)
    );
    const sign = nextSide === 'LONG' ? 1 : -1;
    const nextTp1 = Number((entryPt.price + sign * Math.abs(rrSim.tp1 - entryPt.price)).toFixed(decimals));
    const nextTp2 = Number((entryPt.price + sign * Math.abs(rrSim.tp2 - entryPt.price)).toFixed(decimals));
    const endT = drawing.points[2]?.time ?? entryPt.time + 3600;
    onUpdate({
      side: nextSide,
      type:
        drawing.type === 'long_pos' || drawing.type === 'short_pos'
          ? nextSide === 'LONG'
            ? 'long_pos'
            : 'short_pos'
          : drawing.type,
      tp1: nextTp1,
      tp2: nextTp2,
      tp3: nextTp,
      points: [
        entryPt,
        { time: drawing.points[1].time, price: nextSl },
        { time: endT, price: nextTp },
      ],
    });
  };

  return (
    <div className="absolute top-2.5 right-20 z-30 flex flex-wrap items-center gap-2 px-2.5 py-1.5 rounded border border-[#D4AF37]/70 bg-[#0D0D0D]/95 shadow-2xl text-[11px] font-mono max-w-[calc(100%-6rem)]">
      <span className="text-[#F5D76E] font-semibold capitalize">
        {selectedCount > 1
          ? `${selectedCount} Drawings Selected`
          : `${drawing.isAiGenerated ? 'AI ' : ''}${drawing.type.replace(/_/g, ' ')}`}
      </span>

      {editingLabel ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onUpdate({ label: labelDraft.trim() || undefined });
            setEditingLabel(false);
          }}
          className="inline-flex items-center gap-1"
        >
          <input
            type="text"
            autoFocus
            value={labelDraft}
            onChange={(e) => setLabelDraft(e.target.value)}
            placeholder="Custom label..."
            className="w-28 h-6 px-1.5 rounded bg-[#050505] border border-[#D4AF37] text-[#F5F5F5] text-[10px] focus:outline-none"
          />
          <button
            type="submit"
            className="px-1.5 py-0.5 rounded bg-[#D4AF37] text-[#050505] text-[10px] font-semibold cursor-pointer"
          >
            OK
          </button>
        </form>
      ) : (
        <button
          type="button"
          title="Rename Drawing Label"
          onClick={() => {
            setLabelDraft(drawing.label || '');
            setEditingLabel(true);
          }}
          className="px-1.5 py-0.5 rounded border border-[#302719] text-[#A6A6A6] hover:text-[#F5D76E] hover:border-[#D4AF37]/60 text-[10px] cursor-pointer"
        >
          {drawing.label ? `"${drawing.label.slice(0, 14)}"` : '+Label'}
        </button>
      )}

      {isIctSmc && (
        <button
          type="button"
          title="Toggle Confirmed vs Possible Structure State"
          onClick={() =>
            onUpdate({
              structureState: drawing.structureState === 'POSSIBLE' ? 'CONFIRMED' : 'POSSIBLE',
            })
          }
          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer border ${
            drawing.structureState === 'POSSIBLE'
              ? 'border-[#F5D76E]/60 bg-[#F5D76E]/10 text-[#F5D76E]'
              : 'border-[#00D68F]/60 bg-[#00D68F]/15 text-[#00D68F]'
          }`}
        >
          <CheckCircle2 className="w-3 h-3" />
          <span>{drawing.structureState === 'POSSIBLE' ? 'POSSIBLE' : 'CONFIRMED'}</span>
        </button>
      )}

      {isSessionRef && onSnapSessionLevel && (
        <button
          type="button"
          title="Snap to Verified Real Candle Session / Previous High-Low"
          onClick={onSnapSessionLevel}
          className="px-1.5 py-0.5 rounded border border-[#D4AF37]/60 bg-[#D4AF37]/15 text-[#F5D76E] hover:bg-[#D4AF37] hover:text-[#050505] text-[10px] font-semibold cursor-pointer"
        >
          Snap Actual
        </button>
      )}

      {slEval && (
        <div className="flex flex-wrap items-center gap-1.5 border-l border-[#302719] pl-2">
          <span className="text-[#FF4D5A] font-semibold tabular-nums">
            SL {slEval.slPrice.toFixed(decimals)}
          </span>
          <span className="text-[#A6A6A6] tabular-nums">
            Dist -{slEval.distance.toFixed(decimals)} ({slEval.pctDistance.toFixed(2)}%)
          </span>
          {slEval.atr14 > 0 && (
            <span className="text-[#F5D76E] tabular-nums">
              {slEval.atrMultiple.toFixed(2)}x ATR · 1.5x={slEval.atrRefSl.toFixed(decimals)}
            </span>
          )}
          {slEval.swingRefPrice !== null && (
            <span className="text-[#A6A6A6] tabular-nums">{slEval.swingRefLabel}</span>
          )}
          {onOpenSLEditor && (
            <button
              type="button"
              onClick={onOpenSLEditor}
              className="px-1.5 py-0.5 rounded border border-[#FF4D5A]/60 bg-[#FF4D5A]/15 text-[#FF4D5A] hover:bg-[#FF4D5A] hover:text-[#050505] inline-flex items-center gap-1 cursor-pointer"
            >
              <Edit3 className="w-3 h-3" />
              <span>Edit SL</span>
            </button>
          )}
        </div>
      )}

      {tpEval && (
        <div className="flex flex-wrap items-center gap-1.5 border-l border-[#302719] pl-2">
          <span className="text-[#00D68F] font-semibold tabular-nums">
            {tpEval.partialStatus}
          </span>
          <span className="text-[#F5F5F5] tabular-nums">
            TP1:{tpEval.tp1.toFixed(decimals)} · TP2:{tpEval.tp2.toFixed(decimals)} · TP3:{tpEval.tp3.toFixed(decimals)}
          </span>
          {tpEval.rr3 !== null && (
            <span className="text-[#F5D76E] tabular-nums">1:{tpEval.rr3.toFixed(2)}R</span>
          )}
          {tpEval.histWinRatePct !== null && (
            <span className="text-[#A6A6A6] tabular-nums">Hist {tpEval.histWinRatePct}%</span>
          )}
          {onOpenTPEditor && (
            <button
              type="button"
              onClick={onOpenTPEditor}
              className="px-1.5 py-0.5 rounded border border-[#00D68F]/60 bg-[#00D68F]/15 text-[#00D68F] hover:bg-[#00D68F] hover:text-[#050505] inline-flex items-center gap-1 cursor-pointer"
            >
              <Edit3 className="w-3 h-3" />
              <span>Edit TP</span>
            </button>
          )}
        </div>
      )}

      {rrSim && (
        <div className="flex flex-wrap items-center gap-1.5 border-l border-[#302719] pl-2">
          <button
            type="button"
            title="Flip Long / Short"
            onClick={handleToggleRRSide}
            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
              rrSim.side === 'LONG'
                ? 'bg-[#00D68F]/20 text-[#00D68F] border border-[#00D68F]/50'
                : 'bg-[#FF4D5A]/20 text-[#FF4D5A] border border-[#FF4D5A]/50'
            }`}
          >
            {rrSim.side}
          </button>

          <label className="inline-flex items-center gap-1 text-[#A6A6A6]" title="Account Balance ($)">
            <span>Bal $</span>
            <input
              type="number"
              min={10}
              step="any"
              value={rrSim.accountBalance}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (Number.isFinite(val) && val > 0) onUpdate({ accountBalance: val });
              }}
              className="w-16 h-6 px-1.5 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] tabular-nums focus:outline-none focus:border-[#D4AF37]"
            />
          </label>

          <label className="inline-flex items-center gap-1 text-[#A6A6A6]" title="Risk % of Balance">
            <span>Risk %</span>
            <input
              type="number"
              min={0.1}
              max={100}
              step={0.25}
              value={rrSim.riskPct}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (Number.isFinite(val) && val > 0) onUpdate({ riskPct: val });
              }}
              className="w-12 h-6 px-1 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] tabular-nums focus:outline-none focus:border-[#D4AF37]"
            />
          </label>

          <span className="text-[#F5D76E] tabular-nums">1:{rrSim.rrRatio.toFixed(2)}</span>
          <span className="text-[#F5F5F5] tabular-nums">{rrSim.lotText}</span>
          <span className="text-[#00D68F] tabular-nums">+${rrSim.potentialProfit.toFixed(2)}</span>
          <span className="text-[#FF4D5A] tabular-nums">-${rrSim.potentialLoss.toFixed(2)}</span>

          {onOpenRREditor && (
            <button
              type="button"
              title="Edit Entry, SL, TP1/TP2/TP3, Balance & Risk %"
              onClick={onOpenRREditor}
              className="px-1.5 py-0.5 rounded border border-[#D4AF37]/60 bg-[#D4AF37]/15 text-[#F5D76E] hover:bg-[#D4AF37] hover:text-[#050505] inline-flex items-center gap-1 cursor-pointer"
            >
              <Edit3 className="w-3 h-3" />
              <span>Edit</span>
            </button>
          )}
        </div>
      )}

      <div className="flex items-center gap-1 border-l border-[#302719] pl-2">
        {DRAW_PALETTE.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onUpdate({ color: c })}
            className={`w-3 h-3 rounded-full border cursor-pointer ${
              drawing.color === c ? 'border-white scale-110' : 'border-[#302719]'
            }`}
            style={{ backgroundColor: c }}
          />
        ))}
      </div>

      <div className="flex items-center gap-1 border-l border-[#302719] pl-2">
        {[1, 2, 3].map((w) => (
          <button
            key={w}
            type="button"
            onClick={() => onUpdate({ thickness: w })}
            className={`px-1.5 py-0.5 rounded cursor-pointer ${
              (drawing.thickness ?? 1.5) === w
                ? 'bg-[#D4AF37] text-[#050505] font-semibold'
                : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
            }`}
          >
            {w}px
          </button>
        ))}
      </div>

      <div className="flex items-center gap-1 border-l border-[#302719] pl-2">
        {(['solid', 'dashed', 'dotted', 'dashdot'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => onUpdate({ lineStyle: st })}
            className={`px-1.5 py-0.5 rounded capitalize cursor-pointer ${
              (drawing.lineStyle ?? 'solid') === st
                ? 'bg-[#D4AF37]/25 text-[#F5D76E] border border-[#D4AF37]/50'
                : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
            }`}
          >
            {st === 'dashdot' ? 'd-dot' : st.slice(0, 4)}
          </button>
        ))}
      </div>

      {isShape && (
        <label className="flex items-center gap-1 border-l border-[#302719] pl-2 text-[#A6A6A6]">
          <span>Fill</span>
          <input
            type="range"
            min={0}
            max={60}
            value={Math.round((drawing.fillOpacity ?? 0.14) * 100)}
            onChange={(e) => onUpdate({ fillOpacity: Number(e.target.value) / 100 })}
            className="w-12 accent-[#D4AF37] cursor-pointer"
          />
        </label>
      )}

      {canExtendLeft && (
        <button
          type="button"
          title="Extend Left"
          onClick={() => onUpdate({ extendLeft: !drawing.extendLeft })}
          className={`px-1.5 py-0.5 rounded border cursor-pointer ${
            drawing.extendLeft
              ? 'border-[#D4AF37] text-[#F5D76E] bg-[#D4AF37]/15'
              : 'border-[#302719] text-[#A6A6A6]'
          }`}
        >
          ←Ext
        </button>
      )}

      {canExtendRight && (
        <button
          type="button"
          title="Extend Right"
          onClick={() => onUpdate({ extendRight: !drawing.extendRight })}
          className={`px-1.5 py-0.5 rounded border cursor-pointer ${
            drawing.extendRight
              ? 'border-[#D4AF37] text-[#F5D76E] bg-[#D4AF37]/15'
              : 'border-[#302719] text-[#A6A6A6]'
          }`}
        >
          Ext→
        </button>
      )}

      {onOpenProperties && (
        <button
          type="button"
          title="Open Full Properties Panel"
          onClick={onOpenProperties}
          className="px-2 py-0.5 rounded border border-[#D4AF37]/70 bg-[#D4AF37]/15 text-[#F5D76E] hover:bg-[#D4AF37] hover:text-[#050505] inline-flex items-center gap-1 cursor-pointer"
        >
          <Sliders className="w-3 h-3" />
          <span>Props</span>
        </button>
      )}

      {onCopyStyle && (
        <button
          type="button"
          title="Copy Style"
          onClick={onCopyStyle}
          className="px-1.5 py-0.5 rounded border border-[#302719] text-[#A6A6A6] hover:text-[#F5D76E] cursor-pointer"
        >
          Copy Style
        </button>
      )}

      {canPasteStyle && onPasteStyle && (
        <button
          type="button"
          title="Paste Copied Style"
          onClick={onPasteStyle}
          className="px-1.5 py-0.5 rounded border border-[#00D68F]/60 bg-[#00D68F]/15 text-[#00D68F] inline-flex items-center gap-1 cursor-pointer"
        >
          <Clipboard className="w-3 h-3" />
          <span>Paste</span>
        </button>
      )}

      {onSaveAsDefault && (
        <button
          type="button"
          title="Save Style as Global Tool Default"
          onClick={onSaveAsDefault}
          className="px-1.5 py-0.5 rounded border border-[#302719] text-[#A6A6A6] hover:text-[#F5D76E] cursor-pointer"
        >
          Save Def
        </button>
      )}

      {onBringToFront && (
        <button
          type="button"
          title="Bring to Front"
          onClick={onBringToFront}
          className="p-1 rounded text-[#A6A6A6] hover:text-[#F5D76E] cursor-pointer"
        >
          <ArrowUpToLine className="w-3 h-3" />
        </button>
      )}

      {onSendToBack && (
        <button
          type="button"
          title="Send to Back"
          onClick={onSendToBack}
          className="p-1 rounded text-[#A6A6A6] hover:text-[#F5D76E] cursor-pointer"
        >
          <ArrowDownToLine className="w-3 h-3" />
        </button>
      )}

      {onClone && (
        <button
          type="button"
          title="Clone Drawing"
          onClick={onClone}
          className="p-1 rounded text-[#A6A6A6] hover:text-[#F5D76E] cursor-pointer"
        >
          <Copy className="w-3 h-3" />
        </button>
      )}

      <button
        type="button"
        title={drawing.locked ? 'Unlock' : 'Lock'}
        onClick={() => onUpdate({ locked: !drawing.locked })}
        className={`p-1 rounded cursor-pointer ${
          drawing.locked ? 'text-[#F5D76E] bg-[#D4AF37]/20' : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
        }`}
      >
        {drawing.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
      </button>

      <button
        type="button"
        title="Hide Drawing"
        onClick={() => onUpdate({ hidden: !drawing.hidden })}
        className="p-1 rounded text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer"
      >
        <EyeOff className="w-3 h-3" />
      </button>

      <button
        type="button"
        title="Delete Drawing"
        onClick={onDelete}
        className="p-1 rounded text-[#FF4D5A] hover:bg-[#FF4D5A]/15 cursor-pointer"
      >
        <Trash2 className="w-3 h-3" />
      </button>
    </div>
  );
}
