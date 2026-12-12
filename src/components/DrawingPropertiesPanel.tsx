import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Check,
  Clipboard,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Move,
  Palette,
  Plus,
  RotateCcw,
  Sliders,
  Trash2,
  Type,
  Unlock,
  X,
} from 'lucide-react';
import type {
  ChartDrawing,
  DrawingLineStyle,
  FibLevelConfig,
} from '../types/trading';
import { getDefaultDrawingLabel } from '../lib/chartDrawings';
import {
  addCustomSwatch,
  cloneFibLevels,
  DEFAULT_FIB_EXTENSION_LEVELS,
  DEFAULT_FIB_FAN_ARC_LEVELS,
  DEFAULT_FIB_RETRACEMENT_LEVELS,
  getDefaultStyleForTool,
  hexToRgb,
  loadPalettePrefs,
  normalizeHex,
  PRESET_DRAWING_COLORS,
  pushRecentColor,
  removeCustomSwatch,
  resetToolDefault,
  rgbToHex,
  saveToolDefault,
  type DrawingPalettePrefs,
} from '../lib/drawingCustomization';

type PropsTab = 'style' | 'colour' | 'coords' | 'visibility' | 'text';
type ColorTarget = 'color' | 'fillColor' | 'borderColor' | 'textColor';

interface DrawingPropertiesPanelProps {
  open: boolean;
  drawings: ChartDrawing[];
  decimals: number;
  canPasteStyle: boolean;
  onPatch: (ids: string[], patch: Partial<ChartDrawing>) => void;
  onCopyStyle: (drawing: ChartDrawing) => void;
  onPasteStyle: (ids: string[]) => void;
  onBringToFront: (ids: string[]) => void;
  onSendToBack: (ids: string[]) => void;
  onMoveLayer: (id: string, dir: 'up' | 'down') => void;
  onCancelRestore: (snapshots: ChartDrawing[]) => void;
  onClose: () => void;
}

function isFibTool(type: ChartDrawing['type']): boolean {
  return (
    type === 'fibonacci' ||
    type === 'fib_extension' ||
    type === 'fib_trend_extension' ||
    type === 'fib_fan' ||
    type === 'fib_arc'
  );
}

function defaultLevelsForFibType(type: ChartDrawing['type']): FibLevelConfig[] {
  if (type === 'fib_extension' || type === 'fib_trend_extension') {
    return cloneFibLevels(DEFAULT_FIB_EXTENSION_LEVELS) || [];
  }
  if (type === 'fib_fan' || type === 'fib_arc') {
    return cloneFibLevels(DEFAULT_FIB_FAN_ARC_LEVELS) || [];
  }
  return cloneFibLevels(DEFAULT_FIB_RETRACEMENT_LEVELS) || [];
}

function unixToLocalInput(unixSec: number): string {
  if (!Number.isFinite(unixSec) || unixSec <= 0) return '';
  const d = new Date(unixSec * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function DrawingPropertiesPanel({
  open,
  drawings,
  decimals,
  canPasteStyle,
  onPatch,
  onCopyStyle,
  onPasteStyle,
  onBringToFront,
  onSendToBack,
  onMoveLayer,
  onCancelRestore,
  onClose,
}: DrawingPropertiesPanelProps) {
  const [tab, setTab] = useState<PropsTab>('style');
  const [colorTarget, setColorTarget] = useState<ColorTarget>('color');
  const [palettePrefs, setPalettePrefs] = useState<DrawingPalettePrefs>(() => loadPalettePrefs());
  const [hexDraft, setHexDraft] = useState('#D4AF37');
  const [savedFeedback, setSavedFeedback] = useState('');
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const snapshotRef = useRef<ChartDrawing[]>([]);

  const primary = drawings[0] || null;
  const ids = useMemo(() => drawings.map((d) => d.id), [drawings]);
  const isMulti = drawings.length > 1;
  const hasFib = Boolean(primary && isFibTool(primary.type));

  // Capture initial snapshot whenever modal opens or selected ids change cleanly
  const openKey = open ? ids.join(',') : '';
  useEffect(() => {
    if (!open || drawings.length === 0) {
      snapshotRef.current = [];
      return;
    }
    snapshotRef.current = drawings.map((d) => ({
      ...d,
      points: d.points.map((p) => ({ ...p })),
      fibLevelsConfig: cloneFibLevels(d.fibLevelsConfig),
    }));
    setPalettePrefs(loadPalettePrefs());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey]);

  const activeHex = useMemo(() => {
    if (!primary) return '#D4AF37';
    if (colorTarget === 'fillColor') return primary.fillColor || primary.color || '#D4AF37';
    if (colorTarget === 'borderColor') return primary.borderColor || primary.color || '#D4AF37';
    if (colorTarget === 'textColor') return primary.textColor || primary.color || '#D4AF37';
    return primary.color || '#D4AF37';
  }, [primary, colorTarget]);

  useEffect(() => {
    setHexDraft(activeHex.toUpperCase());
  }, [activeHex]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragRef.current) return;
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      setPos({
        x: Math.max(8, Math.min(window.innerWidth - 360, dragRef.current.origX + dx)),
        y: Math.max(8, Math.min(window.innerHeight - 160, dragRef.current.origY + dy)),
      });
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  if (!open || !primary) return null;

  const applyColor = (rawHex: string) => {
    const norm = normalizeHex(rawHex);
    if (!norm) return;
    setHexDraft(norm);
    setPalettePrefs(pushRecentColor(norm));
    if (colorTarget === 'color') {
      onPatch(ids, {
        color: norm,
        borderColor: primary.borderColor === primary.color || !primary.borderColor ? norm : primary.borderColor,
        fillColor: primary.fillColor === primary.color || !primary.fillColor ? norm : primary.fillColor,
        textColor: primary.textColor === primary.color || !primary.textColor ? norm : primary.textColor,
      });
    } else {
      onPatch(ids, { [colorTarget]: norm });
    }
  };

  const rgb = hexToRgb(activeHex);
  const fibLevels: FibLevelConfig[] =
    primary.fibLevelsConfig && primary.fibLevelsConfig.length > 0
      ? primary.fibLevelsConfig
      : defaultLevelsForFibType(primary.type);

  const updateFibLevels = (nextLevels: FibLevelConfig[]) => {
    onPatch(ids, { fibLevelsConfig: nextLevels });
  };

  const handleSaveAsDefault = () => {
    saveToolDefault(primary.type, {
      color: primary.color,
      fillColor: primary.fillColor ?? primary.color,
      borderColor: primary.borderColor ?? primary.color,
      thickness: primary.thickness ?? 1.5,
      lineStyle: primary.lineStyle ?? 'solid',
      fillOpacity: primary.fillOpacity ?? 0.14,
      borderOpacity: primary.borderOpacity ?? 1,
      fillEnabled: primary.fillEnabled !== false,
      borderEnabled: primary.borderEnabled !== false,
      extendLeft: Boolean(primary.extendLeft),
      extendRight: Boolean(primary.extendRight),
      extendBoth: Boolean(primary.extendBoth),
      showLabel: primary.showLabel !== false,
      showText: primary.showText !== false,
      showPriceLevels: primary.showPriceLevels !== false,
      showMeasurements: primary.showMeasurements !== false,
      fontSize: primary.fontSize ?? 10,
      fontWeight: primary.fontWeight ?? 'normal',
      textColor: primary.textColor ?? primary.color,
      textBgColor: primary.textBgColor ?? '#0D0D0D',
      textBgOpacity: primary.textBgOpacity ?? 0.88,
      textAlign: primary.textAlign ?? 'left',
      labelPosition: primary.labelPosition ?? 'left',
      ...(hasFib
        ? {
            fibLevelsConfig: cloneFibLevels(fibLevels),
            fibBackgroundFill: primary.fibBackgroundFill !== false,
            fibFillOpacity: primary.fibFillOpacity ?? 0.07,
          }
        : {}),
    });
    setSavedFeedback('Saved as default');
    setTimeout(() => setSavedFeedback(''), 1800);
  };

  const handleResetToDefault = () => {
    const def = hasFib ? resetToolDefault(primary.type) : getDefaultStyleForTool(primary.type);
    onPatch(ids, {
      color: def.color,
      fillColor: def.fillColor ?? def.color,
      borderColor: def.borderColor ?? def.color,
      thickness: def.thickness,
      lineStyle: def.lineStyle,
      fillOpacity: def.fillOpacity,
      borderOpacity: def.borderOpacity,
      fillEnabled: def.fillEnabled,
      borderEnabled: def.borderEnabled,
      extendLeft: def.extendLeft,
      extendRight: def.extendRight,
      extendBoth: def.extendBoth,
      showLabel: def.showLabel,
      showText: def.showText ?? true,
      showPriceLevels: def.showPriceLevels,
      showMeasurements: def.showMeasurements,
      fontSize: def.fontSize,
      fontWeight: def.fontWeight ?? 'normal',
      textColor: def.textColor ?? def.color,
      textBgColor: def.textBgColor ?? '#0D0D0D',
      textBgOpacity: def.textBgOpacity ?? 0.88,
      textAlign: def.textAlign ?? 'left',
      labelPosition: def.labelPosition,
      ...(hasFib
        ? {
            fibLevelsConfig: cloneFibLevels(def.fibLevelsConfig) || defaultLevelsForFibType(primary.type),
            fibBackgroundFill: def.fibBackgroundFill ?? true,
            fibFillOpacity: def.fibFillOpacity ?? 0.07,
          }
        : {}),
    });
    setSavedFeedback('Reset to default');
    setTimeout(() => setSavedFeedback(''), 1800);
  };

  const handleCancel = () => {
    if (snapshotRef.current.length > 0) {
      onCancelRestore(snapshotRef.current);
    }
    onClose();
  };

  const titleLabel = isMulti
    ? `Batch Properties (${drawings.length} selected)`
    : primary.label || getDefaultDrawingLabel(primary.type);

  const stylePos = pos
    ? { left: `${pos.x}px`, top: `${pos.y}px` }
    : { right: '16px', top: '56px' };

  return (
    <div
      style={stylePos}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed z-50 w-[380px] max-w-[calc(100vw-24px)] max-h-[84vh] flex flex-col rounded-lg border border-[#D4AF37]/80 bg-[#0D0D0D]/98 shadow-2xl text-xs font-mono overflow-hidden"
    >
      {/* Draggable Header */}
      <div
        onMouseDown={(e) => {
          const rect = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
          dragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: rect.left,
            origY: rect.top,
          };
        }}
        className="px-3 py-2.5 bg-[#080808] border-b border-[#302719] flex items-center justify-between gap-2 cursor-move select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Move className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
          <div className="min-w-0">
            <div className="text-[#F5D76E] font-semibold truncate">{titleLabel}</div>
            <div className="text-[10px] text-[#A6A6A6] uppercase tracking-wider">
              {isMulti ? 'Multi-Selection Style Editor' : primary.type.replace(/_/g, ' ')}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={handleCancel}
          title="Close (Esc)"
          className="text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer p-1"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-5 border-b border-[#302719] bg-[#080808]/60 text-[10px]">
        {(
          [
            ['style', 'Style', Sliders],
            ['colour', 'Colour', Palette],
            ['coords', 'Coords', Move],
            ['visibility', 'Visibility', Eye],
            ['text', hasFib ? 'Text/Fib' : 'Text', Type],
          ] as const
        ).map(([id, lbl, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`py-2 px-1 flex flex-col items-center gap-0.5 border-b-2 transition-colors cursor-pointer ${
              tab === id
                ? 'border-[#D4AF37] text-[#F5D76E] bg-[#1A1710]'
                : 'border-transparent text-[#A6A6A6] hover:text-[#F5F5F5]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{lbl}</span>
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {tab === 'style' && (
          <>
            {/* Stroke / Border */}
            <div className="p-2.5 rounded border border-[#302719] bg-[#080808] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#F5D76E]">Stroke / Border</span>
                <label className="inline-flex items-center gap-1.5 text-[10px] text-[#A6A6A6] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={primary.borderEnabled !== false}
                    onChange={(e) => onPatch(ids, { borderEnabled: e.target.checked })}
                    className="accent-[#D4AF37]"
                  />
                  <span>Enabled</span>
                </label>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[10px] text-[#A6A6A6]">
                  <span>Line Width</span>
                  <span className="text-[#F5F5F5]">{(primary.thickness ?? 1.5).toFixed(1)} px</span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={0.5}
                    max={8}
                    step={0.5}
                    value={primary.thickness ?? 1.5}
                    onChange={(e) => onPatch(ids, { thickness: Number(e.target.value) })}
                    className="flex-1 accent-[#D4AF37] cursor-pointer"
                  />
                  {[1, 2, 3, 5].map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => onPatch(ids, { thickness: w })}
                      className={`px-1.5 py-0.5 rounded text-[10px] border cursor-pointer ${
                        (primary.thickness ?? 1.5) === w
                          ? 'border-[#D4AF37] bg-[#D4AF37] text-[#050505] font-bold'
                          : 'border-[#302719] text-[#A6A6A6]'
                      }`}
                    >
                      {w}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[10px] text-[#A6A6A6]">Dash Style</span>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      ['solid', 'Solid'],
                      ['dashed', 'Dashed'],
                      ['dotted', 'Dotted'],
                      ['dashdot', 'Dash-Dot'],
                    ] as Array<[DrawingLineStyle, string]>
                  ).map(([st, lbl]) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => onPatch(ids, { lineStyle: st })}
                      className={`py-1 px-1.5 rounded text-[10px] border cursor-pointer ${
                        (primary.lineStyle ?? 'solid') === st
                          ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F5D76E] font-semibold'
                          : 'border-[#302719] bg-[#050505] text-[#A6A6A6] hover:text-[#F5F5F5]'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[10px] text-[#A6A6A6]">
                  <span>Border Opacity</span>
                  <span className="text-[#F5F5F5]">{Math.round((primary.borderOpacity ?? 1) * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={100}
                  step={5}
                  value={Math.round((primary.borderOpacity ?? 1) * 100)}
                  onChange={(e) => onPatch(ids, { borderOpacity: Number(e.target.value) / 100 })}
                  className="w-full accent-[#D4AF37] cursor-pointer"
                />
              </div>
            </div>

            {/* Background Fill */}
            <div className="p-2.5 rounded border border-[#302719] bg-[#080808] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#F5D76E]">Background Fill</span>
                <label className="inline-flex items-center gap-1.5 text-[10px] text-[#A6A6A6] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={primary.fillEnabled !== false}
                    onChange={(e) => onPatch(ids, { fillEnabled: e.target.checked })}
                    className="accent-[#D4AF37]"
                  />
                  <span>Enabled</span>
                </label>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[10px] text-[#A6A6A6]">
                  <span>Fill Opacity</span>
                  <span className="text-[#F5F5F5]">{Math.round((primary.fillOpacity ?? 0.14) * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={90}
                  step={2}
                  value={Math.round((primary.fillOpacity ?? 0.14) * 100)}
                  onChange={(e) => onPatch(ids, { fillOpacity: Number(e.target.value) / 100 })}
                  className="w-full accent-[#D4AF37] cursor-pointer"
                />
              </div>
            </div>

            {/* Extensions */}
            <div className="p-2.5 rounded border border-[#302719] bg-[#080808] space-y-2">
              <span className="text-[11px] font-semibold text-[#F5D76E]">Line / Zone Extensions</span>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => onPatch(ids, { extendLeft: !primary.extendLeft })}
                  className={`py-1.5 rounded border text-[10px] cursor-pointer ${
                    primary.extendLeft
                      ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F5D76E]'
                      : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                  }`}
                >
                  ← Extend Left
                </button>
                <button
                  type="button"
                  onClick={() => onPatch(ids, { extendRight: !primary.extendRight })}
                  className={`py-1.5 rounded border text-[10px] cursor-pointer ${
                    primary.extendRight
                      ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F5D76E]'
                      : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                  }`}
                >
                  Extend Right →
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextBoth = !primary.extendBoth;
                    onPatch(ids, { extendBoth: nextBoth, extendLeft: nextBoth, extendRight: nextBoth });
                  }}
                  className={`py-1.5 rounded border text-[10px] cursor-pointer ${
                    primary.extendBoth
                      ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F5D76E]'
                      : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                  }`}
                >
                  ↔ Extend Both
                </button>
              </div>
            </div>
          </>
        )}

        {tab === 'colour' && (
          <div className="space-y-3">
            {/* Color Target Selector */}
            <div className="grid grid-cols-4 gap-1">
              {(
                [
                  ['color', 'Stroke'],
                  ['fillColor', 'Fill'],
                  ['borderColor', 'Border'],
                  ['textColor', 'Text'],
                ] as Array<[ColorTarget, string]>
              ).map(([target, lbl]) => {
                const targetHex =
                  target === 'color'
                    ? primary.color
                    : (primary[target] as string | undefined) || primary.color;
                return (
                  <button
                    key={target}
                    type="button"
                    onClick={() => setColorTarget(target)}
                    className={`p-1.5 rounded border text-[10px] flex items-center justify-center gap-1.5 cursor-pointer ${
                      colorTarget === target
                        ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F5D76E] font-semibold'
                        : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-white/30"
                      style={{ backgroundColor: targetHex }}
                    />
                    <span>{lbl}</span>
                  </button>
                );
              })}
            </div>

            {/* HEX + Native Color Picker */}
            <div className="p-2.5 rounded border border-[#302719] bg-[#080808] space-y-2.5">
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={normalizeHex(activeHex) || '#D4AF37'}
                  onChange={(e) => applyColor(e.target.value)}
                  className="w-9 h-8 rounded border border-[#302719] bg-[#050505] cursor-pointer p-0.5"
                />
                <div className="flex-1">
                  <div className="text-[10px] text-[#A6A6A6] mb-0.5">HEX Code</div>
                  <input
                    type="text"
                    value={hexDraft}
                    onChange={(e) => {
                      setHexDraft(e.target.value.toUpperCase());
                      const norm = normalizeHex(e.target.value);
                      if (norm) applyColor(norm);
                    }}
                    placeholder="#D4AF37"
                    className="w-full h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
                <button
                  type="button"
                  title="Save to Custom Swatches"
                  onClick={() => setPalettePrefs(addCustomSwatch(activeHex))}
                  className="h-8 px-2 rounded border border-[#D4AF37]/60 bg-[#D4AF37]/15 text-[#F5D76E] hover:bg-[#D4AF37] hover:text-[#050505] text-[10px] inline-flex items-center gap-1 cursor-pointer mt-3.5"
                >
                  <Plus className="w-3 h-3" />
                  <span>Swatch</span>
                </button>
              </div>

              {/* RGB Sliders */}
              <div className="space-y-1.5 pt-1 border-t border-[#302719]/70">
                {(
                  [
                    ['R', rgb.r, 'accent-red-500', (v: number) => rgbToHex(v, rgb.g, rgb.b)],
                    ['G', rgb.g, 'accent-emerald-500', (v: number) => rgbToHex(rgb.r, v, rgb.b)],
                    ['B', rgb.b, 'accent-sky-500', (v: number) => rgbToHex(rgb.r, rgb.g, v)],
                  ] as const
                ).map(([ch, val, cls, buildHex]) => (
                  <div key={ch} className="flex items-center gap-2 text-[10px]">
                    <span className="w-3 text-[#A6A6A6]">{ch}</span>
                    <input
                      type="range"
                      min={0}
                      max={255}
                      value={val}
                      onChange={(e) => applyColor(buildHex(Number(e.target.value)))}
                      className={`flex-1 cursor-pointer ${cls}`}
                    />
                    <span className="w-7 text-right text-[#F5F5F5] tabular-nums">{val}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Preset Palette */}
            <div className="space-y-1.5">
              <div className="text-[10px] text-[#A6A6A6] uppercase">Preset Palette</div>
              <div className="grid grid-cols-6 gap-1.5">
                {PRESET_DRAWING_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => applyColor(c)}
                    title={c}
                    className={`h-6 rounded border cursor-pointer transition-transform ${
                      activeHex.toUpperCase() === c ? 'border-white scale-105 ring-1 ring-[#D4AF37]' : 'border-[#302719]'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            {/* Recent Colors */}
            {palettePrefs.recentColors.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] text-[#A6A6A6] uppercase">Recent Colors</div>
                <div className="flex flex-wrap gap-1.5">
                  {palettePrefs.recentColors.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => applyColor(c)}
                      title={c}
                      className={`w-6 h-6 rounded border cursor-pointer ${
                        activeHex.toUpperCase() === c ? 'border-white ring-1 ring-[#D4AF37]' : 'border-[#302719]'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Custom Swatches */}
            {palettePrefs.customSwatches.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] text-[#A6A6A6] uppercase">Custom Swatches</div>
                <div className="flex flex-wrap gap-1.5">
                  {palettePrefs.customSwatches.map((c) => (
                    <div key={c} className="relative group">
                      <button
                        type="button"
                        onClick={() => applyColor(c)}
                        title={c}
                        className="w-6 h-6 rounded border border-[#302719] cursor-pointer"
                        style={{ backgroundColor: c }}
                      />
                      <button
                        type="button"
                        onClick={() => setPalettePrefs(removeCustomSwatch(c))}
                        title="Remove Swatch"
                        className="hidden group-hover:flex absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-[#FF4D5A] text-white items-center justify-center text-[8px] cursor-pointer"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'coords' && (
          <div className="space-y-2.5">
            {isMulti ? (
              <div className="p-3 rounded border border-[#302719] bg-[#080808] text-[#A6A6A6] text-[11px]">
                Coordinate editing is available when a single drawing is selected. Select 1 object to adjust exact anchor prices and timestamps.
              </div>
            ) : (
              primary.points.map((pt, idx) => (
                <div key={idx} className="p-2.5 rounded border border-[#302719] bg-[#080808] space-y-2">
                  <div className="text-[10px] font-semibold text-[#F5D76E]">Anchor Point #{idx + 1}</div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="text-[10px] text-[#A6A6A6]">Price</span>
                      <input
                        type="number"
                        step="any"
                        value={Number(pt.price.toFixed(decimals))}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (!Number.isFinite(val)) return;
                          const nextPts = primary.points.map((p, i) => (i === idx ? { ...p, price: val } : p));
                          onPatch([primary.id], {
                            points: nextPts,
                            startPrice: nextPts[0]?.price,
                            endPrice: nextPts[nextPts.length - 1]?.price,
                          });
                        }}
                        className="w-full h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] tabular-nums focus:outline-none focus:border-[#D4AF37]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] text-[#A6A6A6]">Bar Time (Local)</span>
                      <input
                        type="datetime-local"
                        value={unixToLocalInput(pt.time)}
                        onChange={(e) => {
                          const ms = Date.parse(e.target.value);
                          if (!Number.isFinite(ms)) return;
                          const tSec = Math.floor(ms / 1000);
                          const nextPts = primary.points.map((p, i) => (i === idx ? { ...p, time: tSec } : p));
                          onPatch([primary.id], {
                            points: nextPts,
                            startTime: nextPts[0]?.time,
                            endTime: nextPts[nextPts.length - 1]?.time,
                          });
                        }}
                        className="w-full h-7 px-1.5 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] text-[10px] focus:outline-none focus:border-[#D4AF37]"
                      />
                    </label>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'visibility' && (
          <div className="space-y-3">
            <div className="p-2.5 rounded border border-[#302719] bg-[#080808] space-y-2">
              <div className="text-[11px] font-semibold text-[#F5D76E]">Object State &amp; Overlays</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onPatch(ids, { hidden: !primary.hidden })}
                  className={`py-1.5 px-2 rounded border text-[10px] flex items-center justify-center gap-1.5 cursor-pointer ${
                    primary.hidden
                      ? 'border-[#FF4D5A] bg-[#FF4D5A]/15 text-[#FF4D5A]'
                      : 'border-[#302719] bg-[#050505] text-[#F5F5F5]'
                  }`}
                >
                  {primary.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{primary.hidden ? 'Hidden' : 'Visible'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onPatch(ids, { locked: !primary.locked })}
                  className={`py-1.5 px-2 rounded border text-[10px] flex items-center justify-center gap-1.5 cursor-pointer ${
                    primary.locked
                      ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F5D76E]'
                      : 'border-[#302719] bg-[#050505] text-[#F5F5F5]'
                  }`}
                >
                  {primary.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                  <span>{primary.locked ? 'Locked' : 'Unlocked'}</span>
                </button>
              </div>

              <label className="flex items-center justify-between py-1 text-[11px] text-[#F5F5F5] cursor-pointer">
                <span>Show Label / Text</span>
                <input
                  type="checkbox"
                  checked={primary.showLabel !== false}
                  onChange={(e) => onPatch(ids, { showLabel: e.target.checked })}
                  className="accent-[#D4AF37]"
                />
              </label>
              <label className="flex items-center justify-between py-1 text-[11px] text-[#F5F5F5] cursor-pointer">
                <span>Show Price Levels</span>
                <input
                  type="checkbox"
                  checked={primary.showPriceLevels !== false}
                  onChange={(e) => onPatch(ids, { showPriceLevels: e.target.checked })}
                  className="accent-[#D4AF37]"
                />
              </label>
              <label className="flex items-center justify-between py-1 text-[11px] text-[#F5F5F5] cursor-pointer">
                <span>Show Measurements (Bars / Angles / %)</span>
                <input
                  type="checkbox"
                  checked={primary.showMeasurements !== false}
                  onChange={(e) => onPatch(ids, { showMeasurements: e.target.checked })}
                  className="accent-[#D4AF37]"
                />
              </label>
            </div>

            <div className="p-2.5 rounded border border-[#302719] bg-[#080808] space-y-2">
              <div className="text-[11px] font-semibold text-[#F5D76E]">Layer Z-Order</div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onBringToFront(ids)}
                  className="py-1.5 px-2 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5] inline-flex items-center justify-center gap-1 cursor-pointer text-[10px]"
                >
                  <ArrowUpToLine className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>Bring to Front</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSendToBack(ids)}
                  className="py-1.5 px-2 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5] inline-flex items-center justify-center gap-1 cursor-pointer text-[10px]"
                >
                  <ArrowDownToLine className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>Send to Back</span>
                </button>
                {!isMulti && !primary.isAiGenerated && (
                  <>
                    <button
                      type="button"
                      onClick={() => onMoveLayer(primary.id, 'up')}
                      className="py-1.5 px-2 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5] inline-flex items-center justify-center gap-1 cursor-pointer text-[10px]"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                      <span>Bring Forward</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onMoveLayer(primary.id, 'down')}
                      className="py-1.5 px-2 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5] inline-flex items-center justify-center gap-1 cursor-pointer text-[10px]"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                      <span>Send Backward</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'text' && (
          <div className="space-y-3">
            {/* Label & Typography */}
            <div className="p-2.5 rounded border border-[#302719] bg-[#080808] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#F5D76E]">Label &amp; Rich Text</span>
                <label className="inline-flex items-center gap-1.5 text-[10px] text-[#A6A6A6] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={primary.showText !== false}
                    onChange={(e) => onPatch(ids, { showText: e.target.checked })}
                    className="accent-[#D4AF37]"
                  />
                  <span>Show Text</span>
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-[10px] text-[#A6A6A6]">Custom Text (supports multi-line Enter)</span>
                <textarea
                  rows={3}
                  value={primary.label || ''}
                  onChange={(e) => onPatch(ids, { label: e.target.value || undefined })}
                  placeholder={getDefaultDrawingLabel(primary.type)}
                  className="w-full px-2 py-1.5 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37] resize-y leading-snug"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <span className="text-[10px] text-[#A6A6A6]">Text Alignment</span>
                  <div className="grid grid-cols-3 gap-1">
                    {(['left', 'center', 'right'] as const).map((ta) => (
                      <button
                        key={ta}
                        type="button"
                        onClick={() => onPatch(ids, { textAlign: ta, labelPosition: ta })}
                        className={`py-1 rounded border text-[10px] capitalize cursor-pointer ${
                          (primary.textAlign || primary.labelPosition || 'left') === ta
                            ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F5D76E]'
                            : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                        }`}
                      >
                        {ta}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="text-[10px] text-[#A6A6A6]">Font Weight &amp; Size</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onPatch(ids, { fontWeight: primary.fontWeight === 'bold' ? 'normal' : 'bold' })
                      }
                      className={`h-7 px-2 rounded border text-[10px] font-bold cursor-pointer ${
                        primary.fontWeight === 'bold'
                          ? 'border-[#D4AF37] bg-[#D4AF37] text-[#050505]'
                          : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                      }`}
                    >
                      B
                    </button>
                    <input
                      type="range"
                      min={8}
                      max={24}
                      step={1}
                      value={primary.fontSize ?? 10}
                      onChange={(e) => onPatch(ids, { fontSize: Number(e.target.value) })}
                      className="flex-1 accent-[#D4AF37] cursor-pointer"
                    />
                    <span className="text-[10px] text-[#F5F5F5] w-7 text-right">{primary.fontSize ?? 10}px</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[#302719]/60">
                <label className="space-y-1">
                  <span className="text-[10px] text-[#A6A6A6]">Text BG Color</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="color"
                      value={normalizeHex(primary.textBgColor || '#0D0D0D') || '#0D0D0D'}
                      onChange={(e) => onPatch(ids, { textBgColor: e.target.value.toUpperCase() })}
                      className="w-7 h-7 rounded border border-[#302719] bg-[#050505] cursor-pointer p-0.5"
                    />
                    <span className="text-[10px] text-[#F5F5F5]">{primary.textBgColor || '#0D0D0D'}</span>
                  </div>
                </label>
                <label className="space-y-1">
                  <div className="flex justify-between text-[10px] text-[#A6A6A6]">
                    <span>Text BG Opacity</span>
                    <span className="text-[#F5F5F5]">{Math.round((primary.textBgOpacity ?? 0.88) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round((primary.textBgOpacity ?? 0.88) * 100)}
                    onChange={(e) => onPatch(ids, { textBgOpacity: Number(e.target.value) / 100 })}
                    className="w-full accent-[#D4AF37] cursor-pointer mt-1.5"
                  />
                </label>
              </div>
            </div>

            {/* Fibonacci Levels Customizer */}
            {hasFib && (
              <div className="p-2.5 rounded border border-[#302719] bg-[#080808] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#F5D76E]">Fibonacci Levels</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateFibLevels([
                          ...fibLevels,
                          {
                            value: 0.886,
                            label: '88.6%',
                            color: '#38BDF8',
                            enabled: true,
                            lineStyle: 'dashed',
                            thickness: 1,
                          },
                        ])
                      }
                      className="px-1.5 py-0.5 rounded border border-[#D4AF37]/50 text-[#F5D76E] text-[10px] inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Level</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateFibLevels(defaultLevelsForFibType(primary.type))}
                      title="Reset Fib Levels"
                      className="px-1.5 py-0.5 rounded border border-[#302719] text-[#A6A6A6] hover:text-[#F5F5F5] text-[10px] cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-[10px] pb-1.5 border-b border-[#302719]/60">
                  <label className="inline-flex items-center gap-1.5 text-[#F5F5F5] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={primary.fibBackgroundFill !== false}
                      onChange={(e) => onPatch(ids, { fibBackgroundFill: e.target.checked })}
                      className="accent-[#D4AF37]"
                    />
                    <span>Background Bands</span>
                  </label>
                  <div className="flex items-center gap-1.5 flex-1 max-w-[140px]">
                    <input
                      type="range"
                      min={0}
                      max={35}
                      step={1}
                      value={Math.round((primary.fibFillOpacity ?? 0.07) * 100)}
                      onChange={(e) => onPatch(ids, { fibFillOpacity: Number(e.target.value) / 100 })}
                      className="w-full accent-[#D4AF37] cursor-pointer"
                    />
                    <span className="text-[#A6A6A6] w-7 text-right">
                      {Math.round((primary.fibFillOpacity ?? 0.07) * 100)}%
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
                  {fibLevels.map((lvl, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-[18px_52px_1fr_24px_62px_18px] items-center gap-1 bg-[#050505] p-1 rounded border border-[#302719]/70"
                    >
                      <input
                        type="checkbox"
                        checked={lvl.enabled}
                        onChange={(e) =>
                          updateFibLevels(
                            fibLevels.map((item, i) => (i === idx ? { ...item, enabled: e.target.checked } : item))
                          )
                        }
                        className="accent-[#D4AF37]"
                      />
                      <input
                        type="number"
                        step="0.001"
                        value={lvl.value}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (!Number.isFinite(v)) return;
                          updateFibLevels(
                            fibLevels.map((item, i) => (i === idx ? { ...item, value: v } : item))
                          );
                        }}
                        className="h-6 px-1 rounded bg-[#0D0D0D] border border-[#302719] text-[#F5F5F5] text-[10px] tabular-nums"
                      />
                      <input
                        type="text"
                        value={lvl.label}
                        onChange={(e) =>
                          updateFibLevels(
                            fibLevels.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item))
                          )
                        }
                        className="h-6 px-1 rounded bg-[#0D0D0D] border border-[#302719] text-[#F5F5F5] text-[10px]"
                      />
                      <input
                        type="color"
                        value={normalizeHex(lvl.color) || '#D4AF37'}
                        onChange={(e) =>
                          updateFibLevels(
                            fibLevels.map((item, i) => (i === idx ? { ...item, color: e.target.value } : item))
                          )
                        }
                        className="w-6 h-6 rounded border border-[#302719] bg-transparent cursor-pointer p-0"
                      />
                      <select
                        value={lvl.lineStyle || 'solid'}
                        onChange={(e) =>
                          updateFibLevels(
                            fibLevels.map((item, i) =>
                              i === idx ? { ...item, lineStyle: e.target.value as DrawingLineStyle } : item
                            )
                          )
                        }
                        className="h-6 px-1 rounded bg-[#0D0D0D] border border-[#302719] text-[#F5F5F5] text-[9px]"
                      >
                        <option value="solid">Solid</option>
                        <option value="dashed">Dash</option>
                        <option value="dotted">Dot</option>
                        <option value="dashdot">D-Dot</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => updateFibLevels(fibLevels.filter((_, i) => i !== idx))}
                        className="text-[#A6A6A6] hover:text-[#FF4D5A] flex items-center justify-center cursor-pointer"
                        title="Remove Level"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="px-3 py-2 border-t border-[#302719] bg-[#080808] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onCopyStyle(primary)}
              title="Copy Style"
              className="px-2 py-1 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5] text-[10px] inline-flex items-center gap-1 cursor-pointer"
            >
              <Copy className="w-3 h-3 text-[#D4AF37]" />
              <span>Copy Style</span>
            </button>
            {canPasteStyle && (
              <button
                type="button"
                onClick={() => onPasteStyle(ids)}
                title="Paste Copied Style"
                className="px-2 py-1 rounded border border-[#00D68F]/60 bg-[#00D68F]/15 text-[#00D68F] text-[10px] inline-flex items-center gap-1 cursor-pointer"
              >
                <Clipboard className="w-3 h-3" />
                <span>Paste</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleResetToDefault}
              title="Reset to Tool Default"
              className="px-2 py-1 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#A6A6A6] hover:text-[#F5F5F5] text-[10px] inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
            <button
              type="button"
              onClick={handleSaveAsDefault}
              title="Save Style as Global Tool Default"
              className="px-2 py-1 rounded border border-[#D4AF37]/60 bg-[#D4AF37]/15 text-[#F5D76E] hover:bg-[#D4AF37] hover:text-[#050505] text-[10px] cursor-pointer"
            >
              Save Default
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#302719]/60">
          <span className="text-[10px] text-[#00D68F]">{savedFeedback || 'Live preview active'}</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleCancel}
              className="h-7 px-3 rounded border border-[#302719] bg-[#050505] text-[#A6A6A6] hover:text-[#F5F5F5] text-[11px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-7 px-3 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>OK</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
