import React, { useMemo, useState } from 'react';
import { Check, RotateCcw, Search, Sliders, X } from 'lucide-react';
import type {
  ChartDrawingType,
  DrawingLineStyle,
  DrawingToolStyleDefault,
} from '../types/trading';
import { TOOL_GROUPS } from './ChartDrawingToolbar';
import {
  getDefaultStyleForTool,
  loadAllToolDefaults,
  normalizeHex,
  PRESET_DRAWING_COLORS,
  resetAllToolDefaults,
  resetToolDefault,
  saveToolDefault,
} from '../lib/drawingCustomization';

interface DrawingDefaultsModalProps {
  open: boolean;
  onClose: () => void;
}

const DRAWING_TOOL_GROUPS = TOOL_GROUPS.filter((g) => g.id !== 'cursor');

export default function DrawingDefaultsModal({ open, onClose }: DrawingDefaultsModalProps) {
  const [search, setSearch] = useState('');
  const [selectedTool, setSelectedTool] = useState<ChartDrawingType>('trendline');
  const [rev, setRev] = useState(0);
  const [statusMsg, setStatusMsg] = useState('');

  const customOverrides = useMemo(() => {
    void rev;
    return loadAllToolDefaults();
  }, [rev]);

  const currentDefault: DrawingToolStyleDefault = useMemo(() => {
    void rev;
    return getDefaultStyleForTool(selectedTool);
  }, [selectedTool, rev]);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return DRAWING_TOOL_GROUPS.map((g) => ({
      ...g,
      items: g.items.filter(
        (it) =>
          it.id !== 'cursor' &&
          it.id !== 'crosshair' &&
          it.id !== 'cursor_dot' &&
          it.id !== 'cursor_arrow' &&
          (!q || it.label.toLowerCase().includes(q) || it.id.toLowerCase().includes(q))
      ),
    })).filter((g) => g.items.length > 0);
  }, [search]);

  if (!open) return null;

  const patchTool = (patch: Partial<DrawingToolStyleDefault>) => {
    saveToolDefault(selectedTool, patch);
    setRev((r) => r + 1);
    setStatusMsg('Default saved');
    setTimeout(() => setStatusMsg(''), 1400);
  };

  const handleResetTool = () => {
    resetToolDefault(selectedTool);
    setRev((r) => r + 1);
    setStatusMsg('Tool reset to factory default');
    setTimeout(() => setStatusMsg(''), 1600);
  };

  const handleResetAll = () => {
    resetAllToolDefaults();
    setRev((r) => r + 1);
    setStatusMsg('All drawing defaults reset');
    setTimeout(() => setStatusMsg(''), 1600);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[86vh] flex flex-col rounded-lg border border-[#D4AF37]/80 bg-[#0D0D0D] shadow-2xl overflow-hidden font-mono text-xs"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#302719] bg-[#080808] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#D4AF37]" />
            <div>
              <h2 className="text-sm font-bold text-[#F5D76E]">Global Drawing Tool Defaults</h2>
              <p className="text-[11px] text-[#A6A6A6]">
                Configure default stroke, fill, border, opacity, extensions &amp; labels for every chart tool
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetAll}
              className="px-2.5 py-1 rounded border border-[#FF4D5A]/50 text-[#FF4D5A] hover:bg-[#FF4D5A]/15 text-[11px] inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset All Tools</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[260px_1fr]">
          {/* Tool List */}
          <div className="border-b md:border-b-0 md:border-r border-[#302719] bg-[#080808]/60 flex flex-col min-h-0 max-h-[260px] md:max-h-none">
            <div className="p-2.5 border-b border-[#302719]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#A6A6A6] absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search drawing tool..."
                  className="w-full h-7 pl-8 pr-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] text-xs focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-1.5 space-y-2">
              {filteredGroups.map((grp) => (
                <div key={grp.id} className="space-y-0.5">
                  <div className="px-2 py-1 text-[10px] text-[#A6A6A6] uppercase tracking-wider">
                    {grp.title}
                  </div>
                  {grp.items.map((item) => {
                    const toolId = item.id as ChartDrawingType;
                    const Icon = item.icon;
                    const isSelected = selectedTool === toolId;
                    const hasCustom = Boolean(customOverrides[toolId]);
                    return (
                      <button
                        key={`${grp.id}-${item.id}`}
                        type="button"
                        onClick={() => setSelectedTool(toolId)}
                        className={`w-full px-2 py-1.5 rounded text-left flex items-center justify-between gap-2 cursor-pointer ${
                          isSelected
                            ? 'bg-[#D4AF37]/20 border border-[#D4AF37]/60 text-[#F5D76E]'
                            : 'text-[#F5F5F5] hover:bg-[#14120D]'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate text-[11px]">{item.label}</span>
                        </span>
                        {hasCustom && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37] shrink-0" title="Customized" />
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* Editor */}
          <div className="p-4 overflow-y-auto space-y-4">
            <div className="flex items-center justify-between border-b border-[#302719] pb-2">
              <div>
                <div className="text-sm font-bold text-[#F5D76E]">
                  {selectedTool.replace(/_/g, ' ').toUpperCase()}
                </div>
                <div className="text-[10px] text-[#A6A6A6]">
                  {customOverrides[selectedTool] ? 'Custom default saved' : 'Using factory preset'}
                </div>
              </div>
              <button
                type="button"
                onClick={handleResetTool}
                className="px-2.5 py-1 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#A6A6A6] hover:text-[#F5F5F5] text-[10px] inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Tool</span>
              </button>
            </div>

            {/* Colors */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 rounded border border-[#302719] bg-[#080808] space-y-2">
                <div className="text-[11px] font-semibold text-[#F5D76E]">Stroke &amp; Border Color</div>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={normalizeHex(currentDefault.color) || '#D4AF37'}
                    onChange={(e) =>
                      patchTool({
                        color: e.target.value.toUpperCase(),
                        borderColor: e.target.value.toUpperCase(),
                      })
                    }
                    className="w-8 h-7 rounded border border-[#302719] bg-[#050505] cursor-pointer"
                  />
                  <span className="text-[#F5F5F5]">{currentDefault.color}</span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {PRESET_DRAWING_COLORS.slice(0, 8).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => patchTool({ color: c, borderColor: c })}
                      className={`w-5 h-5 rounded border cursor-pointer ${
                        currentDefault.color === c ? 'border-white' : 'border-[#302719]'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>

              <div className="p-3 rounded border border-[#302719] bg-[#080808] space-y-2">
                <div className="text-[11px] font-semibold text-[#F5D76E]">Fill &amp; Text Color</div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10px] text-[#A6A6A6]">Fill</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        value={normalizeHex(currentDefault.fillColor || currentDefault.color) || '#D4AF37'}
                        onChange={(e) => patchTool({ fillColor: e.target.value.toUpperCase() })}
                        className="w-7 h-7 rounded border border-[#302719] bg-[#050505] cursor-pointer"
                      />
                      <span className="text-[10px] text-[#F5F5F5]">
                        {currentDefault.fillColor || currentDefault.color}
                      </span>
                    </div>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-[#A6A6A6]">Text</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        value={normalizeHex(currentDefault.textColor || currentDefault.color) || '#D4AF37'}
                        onChange={(e) => patchTool({ textColor: e.target.value.toUpperCase() })}
                        className="w-7 h-7 rounded border border-[#302719] bg-[#050505] cursor-pointer"
                      />
                      <span className="text-[10px] text-[#F5F5F5]">
                        {currentDefault.textColor || currentDefault.color}
                      </span>
                    </div>
                  </label>
                </div>
              </div>
            </div>

            {/* Line & Fill */}
            <div className="p-3 rounded border border-[#302719] bg-[#080808] space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <div className="flex justify-between text-[10px] text-[#A6A6A6]">
                    <span>Thickness</span>
                    <span className="text-[#F5F5F5]">{currentDefault.thickness}px</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={8}
                    step={0.5}
                    value={currentDefault.thickness}
                    onChange={(e) => patchTool({ thickness: Number(e.target.value) })}
                    className="w-full accent-[#D4AF37] cursor-pointer"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[10px] text-[#A6A6A6]">Line Style</span>
                  <select
                    value={currentDefault.lineStyle}
                    onChange={(e) => patchTool({ lineStyle: e.target.value as DrawingLineStyle })}
                    className="w-full h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5]"
                  >
                    <option value="solid">Solid</option>
                    <option value="dashed">Dashed</option>
                    <option value="dotted">Dotted</option>
                    <option value="dashdot">Dash-Dot</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <div className="flex justify-between text-[10px] text-[#A6A6A6]">
                    <span>Fill Opacity</span>
                    <span className="text-[#F5F5F5]">{Math.round(currentDefault.fillOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={80}
                    step={2}
                    value={Math.round(currentDefault.fillOpacity * 100)}
                    onChange={(e) => patchTool({ fillOpacity: Number(e.target.value) / 100 })}
                    className="w-full accent-[#D4AF37] cursor-pointer"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-[10px] text-[#A6A6A6]">
                    <span>Font Size</span>
                    <span className="text-[#F5F5F5]">{currentDefault.fontSize}px</span>
                  </div>
                  <input
                    type="range"
                    min={8}
                    max={22}
                    step={1}
                    value={currentDefault.fontSize}
                    onChange={(e) => patchTool({ fontSize: Number(e.target.value) })}
                    className="w-full accent-[#D4AF37] cursor-pointer"
                  />
                </label>
              </div>
            </div>

            {/* Typography & Text Box */}
            <div className="p-3 rounded border border-[#302719] bg-[#080808] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#F5D76E]">Typography &amp; Text Box</span>
                <label className="inline-flex items-center gap-1.5 text-[10px] text-[#F5F5F5] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={currentDefault.showText !== false}
                    onChange={(e) => patchTool({ showText: e.target.checked })}
                    className="accent-[#D4AF37]"
                  />
                  <span>Show Text</span>
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <span className="text-[10px] text-[#A6A6A6]">Text Align</span>
                  <div className="grid grid-cols-3 gap-1">
                    {(['left', 'center', 'right'] as const).map((ta) => (
                      <button
                        key={ta}
                        type="button"
                        onClick={() => patchTool({ textAlign: ta, labelPosition: ta })}
                        className={`py-1 rounded border text-[10px] capitalize cursor-pointer ${
                          (currentDefault.textAlign || 'left') === ta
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
                  <span className="text-[10px] text-[#A6A6A6]">Weight &amp; Text BG</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        patchTool({ fontWeight: currentDefault.fontWeight === 'bold' ? 'normal' : 'bold' })
                      }
                      className={`h-7 px-2.5 rounded border text-[10px] font-bold cursor-pointer ${
                        currentDefault.fontWeight === 'bold'
                          ? 'border-[#D4AF37] bg-[#D4AF37] text-[#050505]'
                          : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                      }`}
                    >
                      Bold
                    </button>
                    <input
                      type="color"
                      value={normalizeHex(currentDefault.textBgColor || '#0D0D0D') || '#0D0D0D'}
                      onChange={(e) => patchTool({ textBgColor: e.target.value.toUpperCase() })}
                      className="w-7 h-7 rounded border border-[#302719] bg-[#050505] cursor-pointer"
                    />
                  </div>
                </div>
                <label className="space-y-1">
                  <div className="flex justify-between text-[10px] text-[#A6A6A6]">
                    <span>Text BG Opacity</span>
                    <span className="text-[#F5F5F5]">
                      {Math.round((currentDefault.textBgOpacity ?? 0.88) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round((currentDefault.textBgOpacity ?? 0.88) * 100)}
                    onChange={(e) => patchTool({ textBgOpacity: Number(e.target.value) / 100 })}
                    className="w-full accent-[#D4AF37] cursor-pointer mt-1.5"
                  />
                </label>
              </div>
            </div>

            {/* Toggles */}
            <div className="p-3 rounded border border-[#302719] bg-[#080808] grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
              {(
                [
                  ['borderEnabled', 'Show Border'],
                  ['fillEnabled', 'Enable Fill'],
                  ['extendLeft', 'Extend Left'],
                  ['extendRight', 'Extend Right'],
                  ['showLabel', 'Show Label'],
                  ['showPriceLevels', 'Show Prices'],
                ] as Array<[keyof DrawingToolStyleDefault, string]>
              ).map(([key, lbl]) => (
                <label key={key} className="inline-flex items-center gap-2 text-[#F5F5F5] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(currentDefault[key])}
                    onChange={(e) => patchTool({ [key]: e.target.checked })}
                    className="accent-[#D4AF37]"
                  />
                  <span>{lbl}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-[#302719] bg-[#080808] flex items-center justify-between">
          <span className="text-[11px] text-[#00D68F]">{statusMsg || 'Defaults persist automatically'}</span>
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-4 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Done</span>
          </button>
        </div>
      </div>
    </div>
  );
}
