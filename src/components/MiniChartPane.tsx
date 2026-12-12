import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type Time,
} from 'lightweight-charts';
import type {
  Candle,
  ChartColorThemeConfig,
  MarketInstrument,
  MarketQuote,
  Timeframe,
} from '../types/trading';
import { apiFetch } from '../lib/api';
import { ALL_TIMEFRAMES, getCandleTiming, getSynchronizedNowMs } from '../lib/timezones';

interface MiniChartPaneProps {
  paneId: string;
  symbol: string;
  timeframe: Timeframe;
  instruments: MarketInstrument[];
  theme: ChartColorThemeConfig;
  showGrid: boolean;
  onUpdatePane: (symbol: string, timeframe: Timeframe) => void;
  onPromotePrimary: (symbol: string, timeframe: Timeframe) => void;
}

export default function MiniChartPane({
  symbol,
  timeframe,
  instruments,
  theme,
  showGrid,
  onUpdatePane,
  onPromotePrimary,
}: MiniChartPaneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const initialFitDoneRef = useRef<string>('');
  const [candles, setCandles] = useState<Candle[]>([]);
  const [quote, setQuote] = useState<MarketQuote | null>(null);

  const inst = useMemo(
    () => instruments.find((i) => i.symbol === symbol) || instruments[0],
    [instruments, symbol]
  );
  const decimals = inst?.decimals ?? 2;

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await apiFetch<{ candles: Candle[]; quote: MarketQuote }>(
          `/api/market/candles?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}`
        );
        if (!active) return;
        setCandles(res.candles);
        setQuote(res.quote);
      } catch {
        // Silent pane error
      }
    };
    load();
    const timer = setInterval(load, timeframe === '1m' || timeframe === '5m' ? 10_000 : 20_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [symbol, timeframe]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const chart = createChart(el, {
      layout: {
        attributionLogo: false,
        background: { type: ColorType.Solid, color: theme.chartBg },
        textColor: theme.textColor,
        fontFamily: '"JetBrains Mono", monospace',
      },
      grid: {
        vertLines: { visible: showGrid, color: theme.gridLines },
        horzLines: { visible: showGrid, color: theme.gridLines },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: theme.crosshairColor, labelBackgroundColor: '#0D0D0D' },
        horzLine: { color: theme.crosshairColor, labelBackgroundColor: '#0D0D0D' },
      },
      rightPriceScale: { borderColor: theme.gridLines },
      timeScale: {
        borderColor: theme.gridLines,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 8,
        minBarSpacing: 0.4,
        maxBarSpacing: 64,
        fixLeftEdge: false,
        fixRightEdge: false,
        shiftVisibleRangeOnNewBar: false,
      },
      width: el.clientWidth,
      height: el.clientHeight,
    });
    const series = chart.addSeries(CandlestickSeries, {
      upColor: theme.bullishCandle,
      downColor: theme.bearishCandle,
      borderVisible: true,
      borderUpColor: theme.bullishBorder,
      borderDownColor: theme.bearishBorder,
      wickUpColor: theme.bullishWick,
      wickDownColor: theme.bearishWick,
      priceFormat: { type: 'price', precision: decimals, minMove: 1 / Math.pow(10, decimals) },
    });
    chartRef.current = chart;
    seriesRef.current = series;

    let resizeRafId: number | null = null;
    let lastW = el.clientWidth;
    let lastH = el.clientHeight;
    const ro = new ResizeObserver(() => {
      if (resizeRafId !== null) return;
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = null;
        if (!el) return;
        const w = el.clientWidth;
        const h = el.clientHeight;
        if (w > 0 && h > 0 && (w !== lastW || h !== lastH)) {
          lastW = w;
          lastH = h;
          chart.applyOptions({ width: w, height: h });
        }
      });
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, [decimals, showGrid, theme]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!seriesRef.current || !chart || candles.length === 0) return;
    const fitKey = `${symbol}:${timeframe}`;
    const savedRange =
      initialFitDoneRef.current === fitKey ? chart.timeScale().getVisibleLogicalRange() : null;

    seriesRef.current.setData(
      candles.map((c) => ({
        time: c.time as Time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );
    if (initialFitDoneRef.current !== fitKey) {
      initialFitDoneRef.current = fitKey;
      const total = candles.length;
      if (total > 60) {
        chart.timeScale().setVisibleLogicalRange({ from: total - 60, to: total + 6 });
      } else {
        chart.timeScale().fitContent();
      }
    } else if (savedRange) {
      chart.timeScale().setVisibleLogicalRange(savedRange);
    }
  }, [candles, symbol, timeframe]);

  const last = candles[candles.length - 1];
  const price = quote?.price || last?.close || 0;
  const timing = getCandleTiming(timeframe, last?.time, getSynchronizedNowMs());

  return (
    <div className="flex flex-col border border-[#302719] bg-[#050505] rounded overflow-hidden min-h-[220px]">
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#0D0D0D] border-b border-[#302719] text-[11px] font-mono">
        <div className="flex items-center gap-1.5">
          <select
            value={symbol}
            onChange={(e) => onUpdatePane(e.target.value, timeframe)}
            className="bg-[#050505] border border-[#302719] rounded px-1.5 py-0.5 text-[#F5D76E] font-semibold focus:outline-none focus:border-[#D4AF37]"
          >
            {instruments.map((i) => (
              <option key={i.symbol} value={i.symbol}>
                {i.symbol}
              </option>
            ))}
          </select>
          <select
            value={timeframe}
            onChange={(e) => onUpdatePane(symbol, e.target.value as Timeframe)}
            className="bg-[#050505] border border-[#302719] rounded px-1.5 py-0.5 text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
          >
            {ALL_TIMEFRAMES.map((tf) => (
              <option key={tf} value={tf}>
                {tf}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          {price > 0 && <span className="text-[#F5F5F5] tabular-nums">{price.toFixed(decimals)}</span>}
          <span className="text-[#A6A6A6] tabular-nums">{timing.countdownText}</span>
          <button
            type="button"
            onClick={() => onPromotePrimary(symbol, timeframe)}
            className="px-1.5 py-0.5 rounded bg-[#1A1710] border border-[#302719] hover:border-[#D4AF37] text-[#F5D76E] text-[10px] cursor-pointer"
          >
            Focus
          </button>
        </div>
      </div>
      <div ref={containerRef} className="flex-1 w-full min-h-[180px]" />
    </div>
  );
}
