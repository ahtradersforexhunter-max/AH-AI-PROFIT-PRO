import React from 'react';
import { Palette, RotateCcw, X } from 'lucide-react';
import type { ChartColorThemeConfig, ChartThemeId } from '../types/trading';
import { CHART_THEME_PRESETS, DEFAULT_CHART_THEME } from '../lib/chartThemes';

interface ChartThemeCustomizerModalProps {
  open: boolean;
  onClose: () => void;
  theme: ChartColorThemeConfig;
  onChange: (next: ChartColorThemeConfig) => void;
}

const COLOR_FIELDS: Array<{ key: keyof Omit<ChartColorThemeConfig, 'id' | 'name'>; label: string }> = [
  { key: 'bullishCandle', label: 'Bullish Body' },
  { key: 'bearishCandle', label: 'Bearish Body' },
  { key: 'bullishBorder', label: 'Bullish Border' },
  { key: 'bearishBorder', label: 'Bearish Border' },
  { key: 'bullishWick', label: 'Bullish Wick' },
  { key: 'bearishWick', label: 'Bearish Wick' },
  { key: 'chartBg', label: 'Chart Background' },
  { key: 'gridLines', label: 'Grid Lines' },
  { key: 'textColor', label: 'Text & Scale' },
  { key: 'crosshairColor', label: 'Crosshair' },
  { key: 'priceLineColor', label: 'Price Line' },
  { key: 'volumeColor', label: 'Volume Bars' },
  { key: 'supportColor', label: 'Support Lines' },
  { key: 'resistanceColor', label: 'Resistance Lines' },
  { key: 'trendlineColor', label: 'Trendlines / Fib' },
  { key: 'supplyZoneColor', label: 'Supply Zone' },
  { key: 'demandZoneColor', label: 'Demand Zone' },
];

export default function ChartThemeCustomizerModal({
  open,
  onClose,
  theme,
  onChange,
}: ChartThemeCustomizerModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-xl rounded-xl border border-[#302719] bg-[#0D0D0D] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#302719] bg-[#080808]">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F5F5F5]">
            <Palette className="w-4 h-4 text-[#D4AF37]" />
            <span>Chart Theme & Color Customizer</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onChange(DEFAULT_CHART_THEME)}
              className="h-7 px-2.5 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-[11px] text-[#F5D76E] inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Default</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 space-y-4 max-h-[75vh] overflow-y-auto">
          <div>
            <div className="text-[11px] font-mono text-[#A6A6A6] mb-2">Preset Themes (5)</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(Object.keys(CHART_THEME_PRESETS) as ChartThemeId[]).map((tid) => {
                const preset = CHART_THEME_PRESETS[tid];
                const active = theme.id === tid;
                return (
                  <button
                    key={tid}
                    type="button"
                    onClick={() => onChange(preset)}
                    className={`p-2 rounded border text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[#D4AF37] bg-[#1A1710] text-[#F5D76E]'
                        : 'border-[#302719] bg-[#080808] text-[#F5F5F5] hover:border-[#D4AF37]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-medium truncate">{preset.name}</span>
                      <span
                        className="w-3 h-3 rounded-full border border-[#302719] shrink-0"
                        style={{ backgroundColor: preset.chartBg }}
                      />
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="h-1.5 w-4 rounded-sm" style={{ backgroundColor: preset.bullishCandle }} />
                      <span className="h-1.5 w-4 rounded-sm" style={{ backgroundColor: preset.bearishCandle }} />
                      <span className="h-1.5 w-4 rounded-sm" style={{ backgroundColor: preset.crosshairColor }} />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-mono text-[#A6A6A6] mb-2">Individual Color Tokens</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {COLOR_FIELDS.map(({ key, label }) => (
                <label
                  key={key}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-[#302719] bg-[#080808] text-xs text-[#F5F5F5] cursor-pointer"
                >
                  <span className="truncate">{label}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] font-mono text-[#A6A6A6]">{theme[key]}</span>
                    <input
                      type="color"
                      value={theme[key]}
                      onChange={(e) => onChange({ ...theme, [key]: e.target.value })}
                      className="w-6 h-5 bg-transparent border-0 p-0 cursor-pointer"
                    />
                  </div>
                </label>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
