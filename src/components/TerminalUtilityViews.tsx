import React, { useEffect, useState } from 'react';
import {
  Bell,
  BellRing,
  CheckCheck,
  Clock,
  Crown,
  Keyboard,
  LogOut,
  Moon,
  RotateCcw,
  Send,
  Settings,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Wrench,
} from 'lucide-react';
import type { AppThemeMode } from '../lib/appTheme';
import type {
  ChartIndicatorsState,
  ChartSettingsConfig,
  IndicatorSettingsConfig,
  TerminalNotification,
  VipMember,
} from '../types/trading';
import {
  DEFAULT_CHART_INDICATORS,
  DEFAULT_INDICATOR_SETTINGS,
  clampDecimal,
  clampPeriod,
} from '../lib/indicators';
import { formatTimestampDualZone, getServerClockOffsetMs } from '../lib/timezones';
import {
  isIOSNonStandalone,
  type NativeNotificationPermission,
} from '../lib/nativeNotifications';
import { PWAInstallButton } from './PWAInstallButton';
import DrawingDefaultsModal from './DrawingDefaultsModal';
import {
  CHART_SHORTCUT_DEFINITIONS,
  eventToShortcutCombo,
  findShortcutConflict,
  formatShortcutDisplay,
  isBrowserReservedCombo,
  loadChartShortcuts,
  resetAllChartShortcuts,
  saveChartShortcuts,
  type ChartShortcutAction,
  type ChartShortcutBindings,
} from '../lib/chartShortcuts';

interface StrategyComboPreset {
  id: string;
  name: string;
  subtitle: string;
  ruleSummary: string;
  indicators: Partial<ChartIndicatorsState>;
}

export const STRATEGY_COMBO_PRESETS: StrategyComboPreset[] = [
  {
    id: 'ema_8_13_pullback',
    name: 'EMA 8 / 13 + EMA 50 Pullback',
    subtitle: 'Scalp / Intraday · Trend Momentum',
    ruleSummary:
      'Price above EMA 50 & EMA 8 > EMA 13 -> wait for pullback into EMA 8-13 zone + bullish close. SL below swing low or 1.5x ATR; TP 1:1.5 to 1:2.',
    indicators: { ema8: true, ema13: true, ema20: false, ema50: true, ema200: false, rsi: false, macd: false, bollinger: false, atr: true, supertrend: false, vwap: false, volume: true },
  },
  {
    id: 'ema_20_50_rsi_atr',
    name: 'EMA 20/50 + RSI + ATR',
    subtitle: 'Swing / Intraday · High-Reliability Pullback',
    ruleSummary:
      'Buy: Price > EMA 50, EMA 20 > EMA 50, pullback into 20-50 zone + RSI 40-50 bounce. SL = 1.5x ATR, TP1 = 1:1.5, TP2 = 1:2 / 3x ATR.',
    indicators: { ema8: false, ema13: false, ema20: true, ema50: true, rsi: true, atr: true, macd: false, bollinger: false, supertrend: false, vwap: false, volume: true },
  },
  {
    id: 'ema_macd_volume',
    name: 'EMA + MACD + Volume',
    subtitle: 'Trend Confirmation & Breakout',
    ruleSummary:
      'MACD crosses Signal above Zero Line + breakout volume > Volume SMA. Avoid weak crosses below zero line.',
    indicators: { ema20: true, ema50: true, macd: true, volume: true, rsi: false, bollinger: false, atr: false, supertrend: false, vwap: false },
  },
  {
    id: 'bollinger_rsi',
    name: 'Bollinger (20,2) + RSI',
    subtitle: 'Range Reversal & Squeeze Breakout',
    ruleSummary:
      'Range: Fade band touch + RSI reversal to Mid BB. Squeeze: Trade strong close outside outer band (TP 1:2).',
    indicators: { bollinger: true, rsi: true, volume: true, ema20: false, ema50: false, macd: false, atr: false, supertrend: false, vwap: false },
  },
  {
    id: 'supertrend_ema200',
    name: 'Supertrend (10,3) + EMA 200',
    subtitle: 'Trending Markets · Trailing Stop',
    ruleSummary:
      'Price > EMA 200 & Supertrend green below candles -> Buy; Supertrend line acts as trailing SL. Skip sideways chop.',
    indicators: { supertrend: true, ema200: true, atr: true, ema20: false, ema50: false, bollinger: false, rsi: false, macd: false, vwap: false },
  },
  {
    id: 'vwap_volume',
    name: 'VWAP + Volume + ATR',
    subtitle: 'Institutional Pullback Execution',
    ruleSummary:
      'Price > VWAP -> buyers control session. Enter on VWAP pullback with volume spike; SL below VWAP, TP 1:2.',
    indicators: { vwap: true, volume: true, atr: true, ema20: true, ema50: false, bollinger: false, rsi: false, macd: false, supertrend: false },
  },
];

export function IndicatorsConfigView({
  indicators,
  indicatorSettings,
  onChangeIndicators,
  onChangeIndicatorSettings,
  onOpenCharts,
}: {
  indicators: ChartIndicatorsState;
  indicatorSettings: IndicatorSettingsConfig;
  onChangeIndicators: React.Dispatch<React.SetStateAction<ChartIndicatorsState>>;
  onChangeIndicatorSettings: React.Dispatch<React.SetStateAction<IndicatorSettingsConfig>>;
  onOpenCharts: () => void;
}) {
  const applyPreset = (preset: StrategyComboPreset) => {
    onChangeIndicators({
      ...DEFAULT_CHART_INDICATORS,
      ema20: false,
      ema50: false,
      volume: false,
      ...preset.indicators,
    });
  };

  const emaItems: Array<{
    toggleKey: keyof ChartIndicatorsState;
    periodKey: keyof IndicatorSettingsConfig;
    color: string;
    role: string;
  }> = [
    { toggleKey: 'ema8', periodKey: 'ema8Period', color: '#22D3EE', role: 'Fast Scalp Ribbon' },
    { toggleKey: 'ema13', periodKey: 'ema13Period', color: '#A78BFA', role: 'Pullback Momentum Ribbon' },
    { toggleKey: 'ema20', periodKey: 'ema20Period', color: '#D4AF37', role: 'Fast Swing Trend' },
    { toggleKey: 'ema50', periodKey: 'ema50Period', color: '#F5D76E', role: 'Institutional Pullback' },
    { toggleKey: 'ema100', periodKey: 'ema100Period', color: '#38BDF8', role: 'Mid-Term Trend Filter' },
    { toggleKey: 'ema200', periodKey: 'ema200Period', color: '#F5F5F5', role: 'Macro Trend Bias' },
    { toggleKey: 'ema500', periodKey: 'ema500Period', color: '#E879F9', role: 'Macro Institutional Wall' },
  ];

  return (
    <div className="max-w-5xl space-y-5">
      <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <SlidersHorizontal className="w-4 h-4 text-[#D4AF37]" />
          <div>
            <h1 className="font-display text-lg font-bold text-[#F5D76E]">
              Indicators, Custom Periods &amp; Pro Strategy Presets
            </h1>
            <p className="text-xs text-[#A6A6A6]">
              Toggle any indicator, customize periods/multipliers, or apply 1-click strategy combinations directly to Live Charts.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onChangeIndicators(DEFAULT_CHART_INDICATORS);
              onChangeIndicatorSettings(DEFAULT_INDICATOR_SETTINGS);
            }}
            className="h-8 px-3 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-xs text-[#A6A6A6] hover:text-[#F5F5F5] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </button>
          <button
            type="button"
            onClick={onOpenCharts}
            className="h-8 px-3.5 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-xs font-semibold text-[#050505] cursor-pointer"
          >
            Open Live Charts
          </button>
        </div>
      </div>

      {/* 1-Click Pro Indicator Combinations */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#D4AF37]" />
          <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
            Recommended Pro Indicator Combinations (1-Click Apply)
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {STRATEGY_COMBO_PRESETS.map((preset) => (
            <div
              key={preset.id}
              className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-3.5 flex flex-col justify-between gap-2.5"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F5F5F5]">{preset.name}</span>
                  <span className="text-[10px] font-mono text-[#D4AF37]">{preset.subtitle}</span>
                </div>
                <p className="text-[11px] leading-relaxed text-[#A6A6A6]">{preset.ruleSummary}</p>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className="h-7 px-2.5 rounded border border-[#D4AF37]/60 bg-[#1A1710] hover:bg-[#D4AF37] hover:text-[#050505] text-[11px] font-semibold text-[#F5D76E] cursor-pointer transition-colors"
                >
                  Apply Combination
                </button>
                <button
                  type="button"
                  onClick={() => {
                    applyPreset(preset);
                    onOpenCharts();
                  }}
                  className="h-7 px-2.5 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[11px] text-[#F5F5F5] cursor-pointer"
                >
                  Apply &amp; View Chart
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* EMA Ribbon & Configurable Periods */}
      <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[#302719] flex items-center justify-between">
          <div>
            <div className="text-sm font-semibold text-[#F5D76E]">
              Moving Averages (Editable EMA Periods — 8 / 13 / 20 / 50 / 100 / 200 / 500)
            </div>
            <div className="text-[11px] text-[#A6A6A6]">
              Customize any EMA length below. Use EMA 8/13 + 50 for fast pullbacks or EMA 20/50 + 200 for swing structure.
            </div>
          </div>
        </div>
        <div className="divide-y divide-[#302719]">
          {emaItems.map((item) => {
            const periodVal = indicatorSettings[item.periodKey];
            const active = indicators[item.toggleKey];
            return (
              <div key={item.toggleKey} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-[#111111]">
                <label className="flex items-center gap-3 cursor-pointer flex-1 min-w-[200px]">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() =>
                      onChangeIndicators((prev) => ({ ...prev, [item.toggleKey]: !prev[item.toggleKey] }))
                    }
                    className="w-4 h-4 accent-[#D4AF37]"
                  />
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                  <div>
                    <div className="text-sm font-medium text-[#F5F5F5]">EMA {periodVal}</div>
                    <div className="text-[11px] text-[#A6A6A6]">{item.role}</div>
                  </div>
                </label>
                <div className="flex items-center gap-2 font-mono text-xs">
                  <span className="text-[#A6A6A6]">Period</span>
                  <input
                    type="number"
                    min={2}
                    max={1000}
                    value={periodVal}
                    onChange={(e) => {
                      const next = clampPeriod(Number(e.target.value), 2, 1000, periodVal);
                      onChangeIndicatorSettings((prev) => ({ ...prev, [item.periodKey]: next }));
                    }}
                    className="w-20 h-8 px-2 rounded bg-[#050505] border border-[#302719] focus:border-[#D4AF37] text-[#F5D76E] text-right tabular-nums focus:outline-none"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Volatility, Trend Overlay & Momentum Oscillators */}
      <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg overflow-hidden divide-y divide-[#302719]">
        {/* Bollinger Bands */}
        <div className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-[#111111]">
          <label className="flex items-center gap-3 cursor-pointer flex-1 min-w-[220px]">
            <input
              type="checkbox"
              checked={indicators.bollinger}
              onChange={() => onChangeIndicators((prev) => ({ ...prev, bollinger: !prev.bollinger }))}
              className="w-4 h-4 accent-[#D4AF37]"
            />
            <div>
              <div className="text-sm font-medium text-[#F5F5F5]">
                Bollinger Bands ({indicatorSettings.bbPeriod}, {indicatorSettings.bbStdDev})
              </div>
              <div className="text-xs text-[#A6A6A6]">
                Volatility bands for range reversals (TP Mid BB) &amp; squeeze breakouts (BBMA ready)
              </div>
            </div>
          </label>
          <div className="flex items-center gap-2 font-mono text-xs">
            <label className="flex items-center gap-1 text-[#A6A6A6]">
              <span>Len</span>
              <input
                type="number"
                min={5}
                max={200}
                value={indicatorSettings.bbPeriod}
                onChange={(e) =>
                  onChangeIndicatorSettings((prev) => ({
                    ...prev,
                    bbPeriod: clampPeriod(Number(e.target.value), 5, 200, prev.bbPeriod),
                  }))
                }
                className="w-16 h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5D76E] text-right"
              />
            </label>
            <label className="flex items-center gap-1 text-[#A6A6A6]">
              <span>StdDev</span>
              <input
                type="number"
                min={0.5}
                max={5}
                step="0.1"
                value={indicatorSettings.bbStdDev}
                onChange={(e) =>
                  onChangeIndicatorSettings((prev) => ({
                    ...prev,
                    bbStdDev: clampDecimal(Number(e.target.value), 0.5, 5, prev.bbStdDev),
                  }))
                }
                className="w-16 h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5D76E] text-right"
              />
            </label>
          </div>
        </div>

        {/* Supertrend */}
        <div className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-[#111111]">
          <label className="flex items-center gap-3 cursor-pointer flex-1 min-w-[220px]">
            <input
              type="checkbox"
              checked={indicators.supertrend}
              onChange={() => onChangeIndicators((prev) => ({ ...prev, supertrend: !prev.supertrend }))}
              className="w-4 h-4 accent-[#D4AF37]"
            />
            <div>
              <div className="text-sm font-medium text-[#F5F5F5]">
                Supertrend ({indicatorSettings.supertrendPeriod}, {indicatorSettings.supertrendMult})
              </div>
              <div className="text-xs text-[#A6A6A6]">
                Green/Red dynamic trend-following line acting as built-in trailing Stop Loss
              </div>
            </div>
          </label>
          <div className="flex items-center gap-2 font-mono text-xs">
            <label className="flex items-center gap-1 text-[#A6A6A6]">
              <span>ATR</span>
              <input
                type="number"
                min={2}
                max={100}
                value={indicatorSettings.supertrendPeriod}
                onChange={(e) =>
                  onChangeIndicatorSettings((prev) => ({
                    ...prev,
                    supertrendPeriod: clampPeriod(Number(e.target.value), 2, 100, prev.supertrendPeriod),
                  }))
                }
                className="w-16 h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5D76E] text-right"
              />
            </label>
            <label className="flex items-center gap-1 text-[#A6A6A6]">
              <span>Mult</span>
              <input
                type="number"
                min={0.5}
                max={10}
                step="0.1"
                value={indicatorSettings.supertrendMult}
                onChange={(e) =>
                  onChangeIndicatorSettings((prev) => ({
                    ...prev,
                    supertrendMult: clampDecimal(Number(e.target.value), 0.5, 10, prev.supertrendMult),
                  }))
                }
                className="w-16 h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5D76E] text-right"
              />
            </label>
          </div>
        </div>

        {/* VWAP & Volume */}
        <div className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-[#111111]">
          <label className="flex items-center gap-3 cursor-pointer flex-1 min-w-[220px]">
            <input
              type="checkbox"
              checked={indicators.vwap}
              onChange={() => onChangeIndicators((prev) => ({ ...prev, vwap: !prev.vwap }))}
              className="w-4 h-4 accent-[#D4AF37]"
            />
            <div>
              <div className="text-sm font-medium text-[#F5F5F5]">VWAP (Session Institutional Fair Value)</div>
              <div className="text-xs text-[#A6A6A6]">
                Daily volume-weighted average price for buyer/seller dominance &amp; pullback entries
              </div>
            </div>
          </label>
        </div>

        <div className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-[#111111]">
          <label className="flex items-center gap-3 cursor-pointer flex-1 min-w-[220px]">
            <input
              type="checkbox"
              checked={indicators.volume}
              onChange={() => onChangeIndicators((prev) => ({ ...prev, volume: !prev.volume }))}
              className="w-4 h-4 accent-[#D4AF37]"
            />
            <div>
              <div className="text-sm font-medium text-[#F5F5F5]">
                Volume Histogram + SMA ({indicatorSettings.volumeSmaPeriod})
              </div>
              <div className="text-xs text-[#A6A6A6]">
                Highlights high-volume breakout candles vs low-volume fakeouts
              </div>
            </div>
          </label>
          <div className="flex items-center gap-2 font-mono text-xs">
            <label className="flex items-center gap-1 text-[#A6A6A6]">
              <span>SMA</span>
              <input
                type="number"
                min={5}
                max={200}
                value={indicatorSettings.volumeSmaPeriod}
                onChange={(e) =>
                  onChangeIndicatorSettings((prev) => ({
                    ...prev,
                    volumeSmaPeriod: clampPeriod(Number(e.target.value), 5, 200, prev.volumeSmaPeriod),
                  }))
                }
                className="w-16 h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5D76E] text-right"
              />
            </label>
          </div>
        </div>

        {/* RSI */}
        <div className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-[#111111]">
          <label className="flex items-center gap-3 cursor-pointer flex-1 min-w-[220px]">
            <input
              type="checkbox"
              checked={indicators.rsi}
              onChange={() => onChangeIndicators((prev) => ({ ...prev, rsi: !prev.rsi }))}
              className="w-4 h-4 accent-[#D4AF37]"
            />
            <div>
              <div className="text-sm font-medium text-[#F5F5F5]">
                RSI ({indicatorSettings.rsiPeriod}) Oscillator Pane
              </div>
              <div className="text-xs text-[#A6A6A6]">
                Trend pullback support (40-50) &amp; OB/OS levels ({indicatorSettings.rsiOverbought}/{indicatorSettings.rsiOversold})
              </div>
            </div>
          </label>
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <label className="flex items-center gap-1 text-[#A6A6A6]">
              <span>Len</span>
              <input
                type="number"
                min={2}
                max={100}
                value={indicatorSettings.rsiPeriod}
                onChange={(e) =>
                  onChangeIndicatorSettings((prev) => ({
                    ...prev,
                    rsiPeriod: clampPeriod(Number(e.target.value), 2, 100, prev.rsiPeriod),
                  }))
                }
                className="w-14 h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5D76E] text-right"
              />
            </label>
            <label className="flex items-center gap-1 text-[#A6A6A6]">
              <span>OB</span>
              <input
                type="number"
                min={55}
                max={95}
                value={indicatorSettings.rsiOverbought}
                onChange={(e) =>
                  onChangeIndicatorSettings((prev) => ({
                    ...prev,
                    rsiOverbought: clampPeriod(Number(e.target.value), 55, 95, prev.rsiOverbought),
                  }))
                }
                className="w-14 h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#FF4D5A] text-right"
              />
            </label>
            <label className="flex items-center gap-1 text-[#A6A6A6]">
              <span>OS</span>
              <input
                type="number"
                min={5}
                max={45}
                value={indicatorSettings.rsiOversold}
                onChange={(e) =>
                  onChangeIndicatorSettings((prev) => ({
                    ...prev,
                    rsiOversold: clampPeriod(Number(e.target.value), 5, 45, prev.rsiOversold),
                  }))
                }
                className="w-14 h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#00D68F] text-right"
              />
            </label>
          </div>
        </div>

        {/* MACD */}
        <div className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-[#111111]">
          <label className="flex items-center gap-3 cursor-pointer flex-1 min-w-[220px]">
            <input
              type="checkbox"
              checked={indicators.macd}
              onChange={() => onChangeIndicators((prev) => ({ ...prev, macd: !prev.macd }))}
              className="w-4 h-4 accent-[#D4AF37]"
            />
            <div>
              <div className="text-sm font-medium text-[#F5F5F5]">
                MACD ({indicatorSettings.macdFast}, {indicatorSettings.macdSlow}, {indicatorSettings.macdSignal}) Pane
              </div>
              <div className="text-xs text-[#A6A6A6]">
                Zero-line momentum crossover &amp; histogram expansion pane
              </div>
            </div>
          </label>
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <label className="flex items-center gap-1 text-[#A6A6A6]">
              <span>Fast</span>
              <input
                type="number"
                min={2}
                max={100}
                value={indicatorSettings.macdFast}
                onChange={(e) =>
                  onChangeIndicatorSettings((prev) => ({
                    ...prev,
                    macdFast: clampPeriod(Number(e.target.value), 2, 100, prev.macdFast),
                  }))
                }
                className="w-14 h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5D76E] text-right"
              />
            </label>
            <label className="flex items-center gap-1 text-[#A6A6A6]">
              <span>Slow</span>
              <input
                type="number"
                min={3}
                max={200}
                value={indicatorSettings.macdSlow}
                onChange={(e) =>
                  onChangeIndicatorSettings((prev) => ({
                    ...prev,
                    macdSlow: clampPeriod(Number(e.target.value), 3, 200, prev.macdSlow),
                  }))
                }
                className="w-14 h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5D76E] text-right"
              />
            </label>
            <label className="flex items-center gap-1 text-[#A6A6A6]">
              <span>Sig</span>
              <input
                type="number"
                min={2}
                max={50}
                value={indicatorSettings.macdSignal}
                onChange={(e) =>
                  onChangeIndicatorSettings((prev) => ({
                    ...prev,
                    macdSignal: clampPeriod(Number(e.target.value), 2, 50, prev.macdSignal),
                  }))
                }
                className="w-14 h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5D76E] text-right"
              />
            </label>
          </div>
        </div>

        {/* ATR */}
        <div className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-[#111111]">
          <label className="flex items-center gap-3 cursor-pointer flex-1 min-w-[220px]">
            <input
              type="checkbox"
              checked={indicators.atr}
              onChange={() => onChangeIndicators((prev) => ({ ...prev, atr: !prev.atr }))}
              className="w-4 h-4 accent-[#D4AF37]"
            />
            <div>
              <div className="text-sm font-medium text-[#F5F5F5]">
                ATR ({indicatorSettings.atrPeriod}) Volatility &amp; SL/TP Risk Pane
              </div>
              <div className="text-xs text-[#A6A6A6]">
                Displays live ATR pane + {indicatorSettings.atrSlMult}x SL / {indicatorSettings.atrTpMult}x TP volatility targets on chart HUD
              </div>
            </div>
          </label>
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <label className="flex items-center gap-1 text-[#A6A6A6]">
              <span>Len</span>
              <input
                type="number"
                min={2}
                max={100}
                value={indicatorSettings.atrPeriod}
                onChange={(e) =>
                  onChangeIndicatorSettings((prev) => ({
                    ...prev,
                    atrPeriod: clampPeriod(Number(e.target.value), 2, 100, prev.atrPeriod),
                  }))
                }
                className="w-14 h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5D76E] text-right"
              />
            </label>
            <label className="flex items-center gap-1 text-[#A6A6A6]">
              <span>SLx</span>
              <input
                type="number"
                min={0.5}
                max={5}
                step="0.1"
                value={indicatorSettings.atrSlMult}
                onChange={(e) =>
                  onChangeIndicatorSettings((prev) => ({
                    ...prev,
                    atrSlMult: clampDecimal(Number(e.target.value), 0.5, 5, prev.atrSlMult),
                  }))
                }
                className="w-14 h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#FF4D5A] text-right"
              />
            </label>
            <label className="flex items-center gap-1 text-[#A6A6A6]">
              <span>TPx</span>
              <input
                type="number"
                min={1}
                max={10}
                step="0.1"
                value={indicatorSettings.atrTpMult}
                onChange={(e) =>
                  onChangeIndicatorSettings((prev) => ({
                    ...prev,
                    atrTpMult: clampDecimal(Number(e.target.value), 1, 10, prev.atrTpMult),
                  }))
                }
                className="w-14 h-8 px-2 rounded bg-[#050505] border border-[#302719] text-[#00D68F] text-right"
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ChartSettingsView({
  settings,
  onChangeSettings,
  onOpenCharts,
}: {
  settings: ChartSettingsConfig;
  onChangeSettings: React.Dispatch<React.SetStateAction<ChartSettingsConfig>>;
  onOpenCharts: () => void;
}) {
  const toggles: Array<{ key: keyof ChartSettingsConfig; title: string; desc: string }> = [
    { key: 'showGrid', title: 'Chart Grid Lines', desc: 'Display horizontal and vertical price/time gridlines' },
    { key: 'showSupportResistance', title: 'AI Support & Resistance + PDH/PWH', desc: 'Draw Major/Minor S&R, PDH/PDL, PWH/PWL & Breakout levels on AI Analysis' },
    { key: 'showSupplyDemand', title: 'AI Supply & Demand Zones', desc: 'Draw institutional Supply & Demand rectangles when AI Analysis runs' },
    { key: 'showOrderBlocks', title: 'AI Order Blocks / Breakers / Mitigation', desc: 'Render institutional Bullish & Bearish OBs when checked' },
    { key: 'showFvg', title: 'AI FVG & IFVG Zones', desc: 'Render Fair Value Gaps & Inversion FVGs when checked' },
    { key: 'showLiquidity', title: 'AI Liquidity Levels (BSL / SSL / Sweeps)', desc: 'Show Buy-Side/Sell-Side liquidity pools, Equal Highs/Lows & Sweeps' },
    { key: 'showBosChoch', title: 'AI BOS / CHoCH & Structure Markers', desc: 'Show Break of Structure, Change of Character & trend labels' },
    { key: 'showTrendlines', title: 'AI Auto Trendlines', desc: 'Draw detected institutional trendline rays on AI Analysis' },
    { key: 'showFibonacci', title: 'AI Fibonacci Golden Pocket', desc: 'Draw detected Fibonacci retracement levels on AI Analysis' },
    { key: 'showSignals', title: 'AI Entry / SL / TP Lines', desc: 'Render Entry, Stop Loss & TP1–TP3 zones on AI Analysis' },
  ];

  const setAllAiToggles = (checked: boolean) => {
    onChangeSettings((prev) => ({
      ...prev,
      showSupportResistance: checked,
      showSupplyDemand: checked,
      showOrderBlocks: checked,
      showFvg: checked,
      showLiquidity: checked,
      showBosChoch: checked,
      showTrendlines: checked,
      showFibonacci: checked,
      showSignals: checked,
    }));
  };

  const [shortcutBindings, setShortcutBindings] = useState<ChartShortcutBindings>(() => loadChartShortcuts());
  const [capturingAction, setCapturingAction] = useState<ChartShortcutAction | null>(null);
  const [shortcutError, setShortcutError] = useState('');

  useEffect(() => {
    if (!capturingAction) return;
    const onCapture = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setCapturingAction(null);
        setShortcutError('');
        return;
      }
      if (isBrowserReservedCombo(e)) {
        setShortcutError('That key combination is reserved by your browser/system.');
        return;
      }
      const combo = eventToShortcutCombo(e);
      if (!combo) return;
      const conflict = findShortcutConflict(capturingAction, combo, shortcutBindings);
      if (conflict) {
        setShortcutError(`"${formatShortcutDisplay(combo)}" is already bound to "${conflict.label}".`);
        return;
      }
      const next = saveChartShortcuts({ ...shortcutBindings, [capturingAction]: combo });
      setShortcutBindings(next);
      setCapturingAction(null);
      setShortcutError('');
    };
    window.addEventListener('keydown', onCapture, true);
    return () => window.removeEventListener('keydown', onCapture, true);
  }, [capturingAction, shortcutBindings]);

  return (
    <div className="max-w-3xl space-y-4">
      <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <Wrench className="w-4 h-4 text-[#D4AF37]" />
          <div>
            <h1 className="font-display text-lg font-bold text-[#F5D76E]">Chart &amp; AI Overlay Settings</h1>
            <p className="text-xs text-[#A6A6A6]">
              Only checked AI items appear on the chart when AI Analysis runs. Unchecked items stay hidden.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAllAiToggles(true)}
            className="h-8 px-2.5 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-xs text-[#F5F5F5] cursor-pointer"
          >
            Check All AI
          </button>
          <button
            type="button"
            onClick={() =>
              onChangeSettings((prev) => ({
                ...prev,
                showSupportResistance: true,
                showSupplyDemand: false,
                showOrderBlocks: false,
                showFvg: false,
                showLiquidity: false,
                showBosChoch: false,
                showTrendlines: false,
                showFibonacci: false,
                showSignals: true,
              }))
            }
            className="h-8 px-2.5 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-xs text-[#A6A6A6] cursor-pointer"
          >
            Minimal (S/R + Signal)
          </button>
          <button
            type="button"
            onClick={onOpenCharts}
            className="h-8 px-3.5 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-xs font-semibold text-[#050505] cursor-pointer"
          >
            Apply &amp; View Chart
          </button>
        </div>
      </div>

      <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg divide-y divide-[#302719]">
        {toggles.map((t) => (
          <label
            key={t.key}
            className="p-4 flex items-center justify-between gap-4 hover:bg-[#111111] cursor-pointer"
          >
            <div>
              <div className="text-sm font-medium text-[#F5F5F5]">{t.title}</div>
              <div className="text-xs text-[#A6A6A6]">{t.desc}</div>
            </div>
            <input
              type="checkbox"
              checked={settings[t.key]}
              onChange={() =>
                onChangeSettings((prev) => ({ ...prev, [t.key]: !prev[t.key] }))
              }
              className="w-4 h-4 accent-[#D4AF37]"
            />
          </label>
        ))}
      </div>

      {/* TradingView-Style Chart Keyboard & Mouse Shortcuts */}
      <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#302719] pb-3">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-[#D4AF37]" />
            <div>
              <h2 className="font-display text-sm font-bold text-[#F5D76E]">
                Chart Keyboard Shortcuts &amp; Mouse Controls
              </h2>
              <p className="text-[11px] text-[#A6A6A6]">
                Click any shortcut badge to rebind. Browser shortcuts (F5, F12, Ctrl+R/W/T) remain protected.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setShortcutBindings(resetAllChartShortcuts());
              setCapturingAction(null);
              setShortcutError('');
            }}
            className="h-7 px-2.5 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-[11px] text-[#F5D76E] inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset Defaults</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] font-mono bg-[#050505] border border-[#302719]/70 rounded p-2.5 text-[#A6A6A6]">
          <div><span className="text-[#F5D76E]">Shift + Draw / Drag Point</span> → 0° / 45° / 90° Angle Snap</div>
          <div><span className="text-[#F5D76E]">Ctrl + Drag Drawing</span> → Instant Clone &amp; Move</div>
          <div><span className="text-[#F5D76E]">Alt + Drag Drawing</span> → Lock Price Level Horizontal</div>
          <div><span className="text-[#F5D76E]">Shift + Drag Empty Canvas</span> → Marquee Multi-Select Box</div>
          <div><span className="text-[#F5D76E]">Ctrl / Shift + Click</span> → Multi-Select Toggle</div>
          <div><span className="text-[#F5D76E]">Double-Click Text Note</span> → Inline Multi-Line Editor</div>
        </div>

        {shortcutError && (
          <div className="px-3 py-2 rounded border border-[#FF4D5A]/50 bg-[#1F0B0D] text-[11px] font-mono text-[#FF8A93]">
            {shortcutError}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {CHART_SHORTCUT_DEFINITIONS.map((def) => {
            const isCapturing = capturingAction === def.action;
            const combo = shortcutBindings[def.action] || def.defaultCombo;
            return (
              <div
                key={def.action}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded border border-[#302719]/80 bg-[#080808]"
              >
                <div className="min-w-0">
                  <div className="text-xs text-[#F5F5F5] truncate">{def.label}</div>
                  <div className="text-[10px] font-mono text-[#A6A6A6]">{def.category}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShortcutError('');
                    setCapturingAction(isCapturing ? null : def.action);
                  }}
                  className={`shrink-0 h-7 px-2.5 rounded border text-[11px] font-mono font-semibold cursor-pointer ${
                    isCapturing
                      ? 'border-[#00D68F] bg-[#00D68F]/15 text-[#00D68F] animate-pulse'
                      : 'border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5D76E]'
                  }`}
                >
                  {isCapturing ? 'Press Key (Esc)' : formatShortcutDisplay(combo)}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function NotificationsView({
  notifications,
  clockFormat12h,
  nativeNotificationsEnabled,
  notificationPermission,
  onEnableNativeNotifications,
  onToggleNativeNotifications,
  onTestNativeNotification,
  onMarkAllRead,
  onClearAll,
}: {
  notifications: TerminalNotification[];
  clockFormat12h: boolean;
  nativeNotificationsEnabled: boolean;
  notificationPermission: NativeNotificationPermission;
  onEnableNativeNotifications: () => void;
  onToggleNativeNotifications: () => void;
  onTestNativeNotification: () => void;
  onMarkAllRead: () => void;
  onClearAll: () => void;
}) {
  const iosNeedsInstall = isIOSNonStandalone();

  return (
    <div className="max-w-3xl space-y-4">
      <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-[#D4AF37]" />
          <h1 className="font-display text-lg font-bold text-[#F5D76E]">
            Terminal Notifications ({notifications.length})
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onMarkAllRead}
            className="h-8 px-3 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-xs text-[#F5F5F5] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <CheckCheck className="w-3.5 h-3.5 text-[#00D68F]" />
            <span>Mark All Read</span>
          </button>
          <button
            type="button"
            onClick={onClearAll}
            className="h-8 px-3 rounded border border-[#302719] bg-[#050505] hover:text-[#FF4D5A] text-xs text-[#A6A6A6] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Real Mobile & Desktop OS Notification Banner */}
      <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[#D4AF37]" />
              <span className="text-sm font-semibold text-[#F5F5F5]">
                Real Mobile &amp; Desktop System Notifications
              </span>
              {notificationPermission === 'granted' && nativeNotificationsEnabled ? (
                <span className="px-2 py-0.5 rounded bg-[#00D68F]/15 border border-[#00D68F]/40 text-[10px] font-mono font-bold text-[#00D68F]">
                  ACTIVE
                </span>
              ) : notificationPermission === 'denied' ? (
                <span className="px-2 py-0.5 rounded bg-[#FF4D5A]/15 border border-[#FF4D5A]/40 text-[10px] font-mono font-bold text-[#FF4D5A]">
                  BLOCKED
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[10px] font-mono font-bold text-[#F5D76E]">
                  PERMISSION NEEDED
                </span>
              )}
            </div>
            <p className="text-xs text-[#A6A6A6]">
              Har AI message, AI setup/signal, candle close confirmation, TP1/TP2/TP3, Stop Loss, price alert aur VIP trade/message ki real notification aapke mobile drawer ya PC desktop par show hogi.
            </p>
            {iosNeedsInstall && (
              <p className="text-[11px] text-[#F5D76E]">
                iPhone / iPad users: Share icon &rarr; Add to Home Screen karne ke baad real mobile notifications active hongi.
              </p>
            )}
            {notificationPermission === 'denied' && (
              <p className="text-[11px] text-[#FF4D5A]">
                Browser ne notifications block ki hui hain. Address bar ke lock/site-settings icon se Notifications ko Allow karein.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {notificationPermission !== 'granted' && notificationPermission !== 'unsupported' && (
              <button
                type="button"
                onClick={onEnableNativeNotifications}
                className="h-8 px-3.5 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <BellRing className="w-3.5 h-3.5" />
                <span>Enable Mobile &amp; Desktop Alerts</span>
              </button>
            )}
            {notificationPermission === 'granted' && (
              <>
                <button
                  type="button"
                  onClick={onToggleNativeNotifications}
                  className={`h-8 px-3 rounded border text-xs font-semibold cursor-pointer ${
                    nativeNotificationsEnabled
                      ? 'border-[#00D68F]/50 bg-[#0B1C16] text-[#00D68F]'
                      : 'border-[#302719] bg-[#111111] text-[#A6A6A6]'
                  }`}
                >
                  {nativeNotificationsEnabled ? 'OS Popups: ON' : 'OS Popups: OFF'}
                </button>
                <button
                  type="button"
                  onClick={onTestNativeNotification}
                  className="h-8 px-3 rounded border border-[#D4AF37]/60 bg-[#1A1710] hover:bg-[#D4AF37] hover:text-[#050505] text-xs font-semibold text-[#F5D76E] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send Test Alert</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg divide-y divide-[#302719]">
        {notifications.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#A6A6A6]">
            No terminal notifications recorded yet. AI messages, VIP trades, live signal updates, TP/SL hits, and price alerts appear here.
          </div>
        ) : (
          notifications.map((n) => {
            const times = formatTimestampDualZone(n.timestamp, clockFormat12h);
            return (
              <div key={n.id} className="p-4 flex items-start justify-between gap-4">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37]" />}
                    <span className="text-sm font-medium text-[#F5F5F5]">{n.title}</span>
                  </div>
                  <p className="text-xs text-[#A6A6A6]">{n.detail}</p>
                </div>
                <div className="text-right font-mono text-[10px] text-[#A6A6A6] shrink-0">
                  <div>{times.pkt}</div>
                  <div>{times.ist}</div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export function TerminalSettingsView({
  settings,
  onChangeSettings,
  themeMode,
  onChangeThemeMode,
  wsConnected,
  exnessStatus,
  notificationPermission,
  onEnableNativeNotifications,
  onTestNativeNotification,
  session,
  vipMember,
  onLogout,
}: {
  settings: ChartSettingsConfig;
  onChangeSettings: React.Dispatch<React.SetStateAction<ChartSettingsConfig>>;
  themeMode: AppThemeMode;
  onChangeThemeMode: (mode: AppThemeMode) => void;
  wsConnected: boolean;
  exnessStatus: { configured: boolean; message: string };
  notificationPermission: NativeNotificationPermission;
  onEnableNativeNotifications: () => void;
  onTestNativeNotification: () => void;
  session?: { sub: string; role: 'TRADER' | 'ADMIN'; displayName: string };
  vipMember?: VipMember | null;
  onLogout?: (revokeAll?: boolean) => Promise<void>;
}) {
  const offsetMs = getServerClockOffsetMs();
  const [drawingDefaultsOpen, setDrawingDefaultsOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  return (
    <div className="max-w-3xl space-y-4">
      <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-5 flex items-center gap-2.5">
        <Settings className="w-4 h-4 text-[#D4AF37]" />
        <div>
          <h1 className="font-display text-lg font-bold text-[#F5D76E]">Terminal Settings</h1>
          <p className="text-xs text-[#A6A6A6]">
            Appearance theme, clock synchronization, mobile/desktop OS alerts, audio preferences, and data feed status
          </p>
        </div>
      </div>

      {/* Appearance: Global Dark Mode / Light Mode */}
      <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#F5D76E]">Appearance</h2>
            <p className="text-xs text-[#A6A6A6]">
              Switch global terminal background between institutional Dark Mode and Light Mode while preserving golden accents
            </p>
          </div>
          <span className="px-2 py-0.5 rounded border border-[#D4AF37]/50 bg-[#1A1710] text-[10px] font-mono font-semibold text-[#F5D76E]">
            {themeMode === 'dark' ? 'DARK MODE ACTIVE' : 'LIGHT MODE ACTIVE'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onChangeThemeMode('dark')}
            aria-pressed={themeMode === 'dark'}
            className={`p-3.5 rounded-lg border text-left transition-colors cursor-pointer flex items-center justify-between gap-3 ${
              themeMode === 'dark'
                ? 'border-[#D4AF37] bg-[#D4AF37] text-[#050505] font-semibold'
                : 'border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Moon className="w-4 h-4 shrink-0" />
              <div>
                <div className="text-xs font-mono font-bold tracking-wide">DARK MODE</div>
                <div className={`text-[11px] ${themeMode === 'dark' ? 'text-[#050505]/80' : 'text-[#A6A6A6]'}`}>
                  Obsidian terminal &amp; golden accents
                </div>
              </div>
            </div>
            {themeMode === 'dark' && (
              <span className="px-1.5 py-0.5 rounded bg-[#050505] text-[#F5D76E] text-[9px] font-mono font-bold">
                ACTIVE
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onChangeThemeMode('light')}
            aria-pressed={themeMode === 'light'}
            className={`p-3.5 rounded-lg border text-left transition-colors cursor-pointer flex items-center justify-between gap-3 ${
              themeMode === 'light'
                ? 'border-[#D4AF37] bg-[#D4AF37] text-[#050505] font-semibold'
                : 'border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5]'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Sun className="w-4 h-4 shrink-0" />
              <div>
                <div className="text-xs font-mono font-bold tracking-wide">LIGHT MODE</div>
                <div className={`text-[11px] ${themeMode === 'light' ? 'text-[#050505]/80' : 'text-[#A6A6A6]'}`}>
                  Clean daylight cards &amp; golden accents
                </div>
              </div>
            </div>
            {themeMode === 'light' && (
              <span className="px-1.5 py-0.5 rounded bg-[#050505] text-[#F5D76E] text-[9px] font-mono font-bold">
                ACTIVE
              </span>
            )}
          </button>
        </div>
      </div>

      <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg divide-y divide-[#302719]">
        <label className="p-4 flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <div className="text-sm font-medium text-[#F5F5F5]">12-Hour Clock Format (PKT &amp; IST)</div>
            <div className="text-xs text-[#A6A6A6]">
              Toggle between 12-hour AM/PM and 24-hour institutional time across header &amp; calendar
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.clockFormat12h}
            onChange={() =>
              onChangeSettings((prev) => ({ ...prev, clockFormat12h: !prev.clockFormat12h }))
            }
            className="w-4 h-4 accent-[#D4AF37]"
          />
        </label>

        <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-sm font-medium text-[#F5F5F5]">
              Mobile &amp; Desktop OS Notifications (AI, VIP, Setup, TP &amp; SL)
            </div>
            <div className="text-xs text-[#A6A6A6]">
              Browser Permission: <span className="font-mono text-[#F5D76E] uppercase">{notificationPermission}</span> — shows real Android/mobile tray and PC desktop popups for every AI reply, signal, TP/SL hit, price alert &amp; VIP trade.
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {notificationPermission !== 'granted' && notificationPermission !== 'unsupported' ? (
              <button
                type="button"
                onClick={onEnableNativeNotifications}
                className="h-8 px-3 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Enable OS Notifications
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onTestNativeNotification}
                  className="h-8 px-3 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-xs text-[#F5D76E] cursor-pointer whitespace-nowrap"
                >
                  Test Alert
                </button>
                <input
                  type="checkbox"
                  checked={settings.nativeNotifications}
                  onChange={() =>
                    onChangeSettings((prev) => ({
                      ...prev,
                      nativeNotifications: !prev.nativeNotifications,
                    }))
                  }
                  className="w-4 h-4 accent-[#D4AF37]"
                />
              </>
            )}
          </div>
        </div>

        <label className="p-4 flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <div className="text-sm font-medium text-[#F5F5F5]">Price &amp; Signal Alert Sounds</div>
            <div className="text-xs text-[#A6A6A6]">
              Play subtle audio chime when price alerts or signal targets trigger
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.soundAlerts}
            onChange={() =>
              onChangeSettings((prev) => ({ ...prev, soundAlerts: !prev.soundAlerts }))
            }
            className="w-4 h-4 accent-[#D4AF37]"
          />
        </label>

        <div className="p-4 space-y-1.5 text-xs">
          <div className="flex items-center gap-2 font-mono text-[#F5F5F5]">
            <Clock className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>Server Time Offset: {offsetMs >= 0 ? `+${offsetMs}ms` : `${offsetMs}ms`}</span>
          </div>
          <div className="text-[#A6A6A6]">
            WebSocket Stream: {wsConnected ? 'Connected (/ws)' : 'Reconnecting...'}
          </div>
          <div className="text-[#A6A6A6]">{exnessStatus.message}</div>
        </div>

        <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-[#F5F5F5]">Global Chart Drawing Tool Defaults</div>
            <div className="text-xs text-[#A6A6A6]">
              Customize default stroke, fill, border, line style, opacity, font size &amp; extensions for every drawing tool
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDrawingDefaultsOpen(true)}
            className="h-8 px-3 rounded border border-[#D4AF37]/70 bg-[#D4AF37]/15 hover:bg-[#D4AF37] hover:text-[#050505] text-xs font-mono font-semibold text-[#F5D76E] cursor-pointer whitespace-nowrap"
          >
            Configure Defaults
          </button>
        </div>

        <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-[#F5F5F5]">Install Mobile App (Android / iOS / APK Guide)</div>
            <div className="text-xs text-[#A6A6A6]">
              Install AH TRADING directly to your phone or generate a signed .APK via PWABuilder
            </div>
          </div>
          <PWAInstallButton />
        </div>
      </div>

      {/* Account, VIP Persistence & Session Security */}
      {session && (
        <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#D4AF37]" />
              <div>
                <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
                  Account, VIP Membership &amp; Session Security
                </h2>
                <p className="text-xs text-[#A6A6A6]">
                  Persistent trader identity, active VIP tier, and Remember-Me device session management
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border border-[#D4AF37]/50 bg-[#1A1710] text-[10px] font-mono font-semibold text-[#F5D76E]">
              <Crown className="w-3 h-3" />
              VIP: {(vipMember?.status || 'none').toUpperCase()} · {vipMember?.plan || 'FREE'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs font-mono">
            <div className="p-2.5 rounded bg-[#050505] border border-[#302719]">
              <div className="text-[10px] text-[#A6A6A6]">TRADER ID</div>
              <div className="text-[#F5F5F5] truncate mt-0.5">{session.sub}</div>
            </div>
            <div className="p-2.5 rounded bg-[#050505] border border-[#302719]">
              <div className="text-[10px] text-[#A6A6A6]">DISPLAY NAME / ROLE</div>
              <div className="text-[#F5D76E] truncate mt-0.5">
                {vipMember?.displayName || session.displayName} ({session.role})
              </div>
            </div>
            <div className="p-2.5 rounded bg-[#050505] border border-[#302719]">
              <div className="text-[10px] text-[#A6A6A6]">VIP EXPIRY</div>
              <div className="text-[#F5F5F5] truncate mt-0.5">
                {vipMember?.plan === 'LIFETIME_VIP' && vipMember.status === 'active'
                  ? 'LIFETIME'
                  : vipMember?.expiresAt
                  ? new Date(vipMember.expiresAt).toLocaleDateString()
                  : 'N/A'}
              </div>
            </div>
          </div>

          {onLogout && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={loggingOut}
                onClick={async () => {
                  setLoggingOut(true);
                  try {
                    await onLogout(false);
                  } finally {
                    setLoggingOut(false);
                  }
                }}
                className="h-8 px-3 rounded border border-[#302719] bg-[#141414] hover:border-[#D4AF37] text-xs font-semibold text-[#F5F5F5] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <LogOut className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Lock &amp; Logout Device</span>
              </button>
              <button
                type="button"
                disabled={loggingOut}
                onClick={async () => {
                  setLoggingOut(true);
                  try {
                    await onLogout(true);
                  } finally {
                    setLoggingOut(false);
                  }
                }}
                className="h-8 px-3 rounded border border-[#FF4D5A]/50 bg-[#FF4D5A]/10 hover:bg-[#FF4D5A]/20 text-xs font-semibold text-[#FF4D5A] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Logout All Remembered Devices</span>
              </button>
            </div>
          )}
        </div>
      )}

      <DrawingDefaultsModal open={drawingDefaultsOpen} onClose={() => setDrawingDefaultsOpen(false)} />
    </div>
  );
}
