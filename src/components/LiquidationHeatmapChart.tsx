import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Flame,
  Maximize,
  Maximize2,
  Minimize,
  RefreshCw,
  ShieldAlert,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  LiquidationHeatmapBand,
  LiquidationHeatmapRealMarker,
  MarketDataBundle,
  MarketInstrument,
} from '../types/trading';
import { APP_THEME_CHANGE_EVENT, loadAppThemeMode, type AppThemeMode } from '../lib/appTheme';

interface LiquidationHeatmapChartProps {
  bundle: MarketDataBundle;
  activeSymbol: string;
  interval: string;
  exchangeFilter: string;
  instruments: MarketInstrument[];
  refreshing: boolean;
  onSymbolChange: (symbol: string) => void;
  onTimeframeChange: (tf: string) => void;
  onExchangeChange: (exchange: string) => void;
  onRefresh: () => void;
}

const INTERVAL_OPTIONS = ['5m', '15m', '30m', '1H', '4H', '1D'] as const;

function formatPrice(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (value >= 1000) return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (value >= 1) return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  return value.toFixed(6);
}

function formatUsdCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

interface HoveredTarget {
  x: number;
  y: number;
  price: number;
  band: LiquidationHeatmapBand | null;
  realMarker: LiquidationHeatmapRealMarker | null;
}

export default function LiquidationHeatmapChart({
  bundle,
  activeSymbol,
  interval,
  exchangeFilter,
  instruments,
  refreshing,
  onSymbolChange,
  onTimeframeChange,
  onExchangeChange,
  onRefresh,
}: LiquidationHeatmapChartProps) {
  const heatmap = bundle.liquidationHeatmap;
  const cryptoInstruments = useMemo(
    () => instruments.filter((i) => i.category === 'CRYPTO'),
    [instruments]
  );

  // Layer visibility toggles
  const [showLongLiqs, setShowLongLiqs] = useState(true);
  const [showShortLiqs, setShowShortLiqs] = useState(true);
  const [showEstimatedZones, setShowEstimatedZones] = useState(true);
  const [showRealEvents, setShowRealEvents] = useState(true);

  // Zoom / Pan / Fullscreen state
  const [spanPct, setSpanPct] = useState<number>(0.21); // default ±21% full range
  const [centerOffsetPct, setCenterOffsetPct] = useState<number>(0);
  const [isFullScreen, setIsFullScreen] = useState<boolean>(false);
  const [themeMode, setThemeMode] = useState<AppThemeMode>(() => loadAppThemeMode());

  useEffect(() => {
    const onTheme = (e: Event) => {
      const detail = (e as CustomEvent<AppThemeMode>).detail;
      setThemeMode(detail || loadAppThemeMode());
    };
    window.addEventListener(APP_THEME_CHANGE_EVENT, onTheme);
    return () => window.removeEventListener(APP_THEME_CHANGE_EVENT, onTheme);
  }, []);

  // Canvas & Hover state
  const sectionRef = useRef<HTMLElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({ width: 920, height: 500 });
  const [hovered, setHovered] = useState<HoveredTarget | null>(null);
  const dragRef = useRef<{ active: boolean; startY: number; startOffsetPct: number }>({
    active: false,
    startY: 0,
    startOffsetPct: 0,
  });

  // Reset pan when symbol changes
  useEffect(() => {
    setSpanPct(0.21);
    setCenterOffsetPct(0);
    setHovered(null);
  }, [activeSymbol]);

  // Escape exits full-screen heatmap mode & keeps native browser fullscreen synced
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullScreen) {
        setIsFullScreen(false);
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => undefined);
        }
      }
    };
    const onFsChange = () => {
      if (!document.fullscreenElement && isFullScreen) {
        setIsFullScreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, [isFullScreen]);

  const toggleFullScreen = () => {
    const next = !isFullScreen;
    setIsFullScreen(next);
    try {
      if (next && sectionRef.current?.requestFullscreen) {
        sectionRef.current.requestFullscreen().catch(() => undefined);
      } else if (!next && document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => undefined);
      }
    } catch {
      // Safe fallback to viewport overlay mode inside restricted iframes
    }
  };

  // Responsive canvas observer
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let rafId: number | null = null;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const nextW = Math.floor(rect.width);
      const nextH = Math.floor(rect.height);
      if (nextW > 0 && nextH > 0) {
        setCanvasSize((prev) => (prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }));
      }
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(() => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        update();
      });
    });
    obs.observe(el);
    return () => {
      obs.disconnect();
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, []);

  const currentPrice = heatmap.currentPrice ?? bundle.overview.price ?? 0;

  const priceWindow = useMemo(() => {
    if (!currentPrice || currentPrice <= 0) {
      return { minPrice: 0, maxPrice: 1 };
    }
    const center = currentPrice * (1 + centerOffsetPct);
    const halfSpan = currentPrice * spanPct;
    return {
      minPrice: Math.max(currentPrice * 0.45, center - halfSpan),
      maxPrice: Math.min(currentPrice * 1.6, center + halfSpan),
    };
  }, [currentPrice, spanPct, centerOffsetPct]);

  // Identify top intensity bands per side for clean non-overlapping canvas tier badges
  const highlightedBandCenters = useMemo(() => {
    const pickTop = (side: 'SHORT_LIQ_ABOVE' | 'LONG_LIQ_BELOW') => {
      const candidates = heatmap.bands
        .filter((b) => b.side === side && b.intensityScore >= 42)
        .sort((a, b) => b.intensityScore - a.intensityScore);
      const picked: LiquidationHeatmapBand[] = [];
      for (const c of candidates) {
        if (picked.every((p) => Math.abs(p.distancePct - c.distancePct) >= 1.65)) {
          picked.push(c);
        }
        if (picked.length >= 6) break;
      }
      return new Set(picked.map((p) => p.priceCenter));
    };
    return {
      short: pickTop('SHORT_LIQ_ABOVE'),
      long: pickTop('LONG_LIQ_BELOW'),
    };
  }, [heatmap.bands]);

  // Draw Interactive Heatmap onto Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvasSize.width;
    const h = canvasSize.height;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const isLight = themeMode === 'light';

    // Clear institutional canvas
    ctx.fillStyle = isLight ? '#FFFFFF' : '#050505';
    ctx.fillRect(0, 0, w, h);

    if (!currentPrice || heatmap.bands.length === 0) return;

    const padTop = 18;
    const padBottom = 22;
    const padLeft = 14;
    const axisWidth = w < 540 ? 78 : 96;
    const plotW = Math.max(120, w - padLeft - axisWidth);
    const plotH = Math.max(120, h - padTop - padBottom);
    const { minPrice, maxPrice } = priceWindow;
    const priceRange = Math.max(1e-9, maxPrice - minPrice);

    const priceToY = (p: number) => padTop + ((maxPrice - p) / priceRange) * plotH;

    // 1. Horizontal price gridlines & right-side vertical scale
    const gridSteps = 8;
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    ctx.textBaseline = 'middle';

    for (let i = 0; i <= gridSteps; i++) {
      const frac = i / gridSteps;
      const p = maxPrice - frac * priceRange;
      const y = padTop + frac * plotH;
      ctx.strokeStyle = isLight ? 'rgba(156, 116, 24, 0.30)' : 'rgba(48, 39, 25, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();

      const dist = ((p - currentPrice) / currentPrice) * 100;
      ctx.fillStyle = isLight ? '#111827' : '#8E8E8E';
      ctx.textAlign = 'left';
      ctx.fillText(`$${formatPrice(p)}`, padLeft + plotW + 8, y - 5);
      ctx.fillStyle = dist >= 0 ? (isLight ? 'rgba(0, 95, 63, 0.96)' : 'rgba(0, 214, 143, 0.7)') : (isLight ? 'rgba(153, 27, 27, 0.96)' : 'rgba(255, 77, 90, 0.7)');
      ctx.fillText(`${dist >= 0 ? '+' : ''}${dist.toFixed(1)}%`, padLeft + plotW + 8, y + 6);
    }

    // Vertical axis divider
    ctx.strokeStyle = isLight ? '#9C7418' : '#302719';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padLeft + plotW, padTop);
    ctx.lineTo(padLeft + plotW, padTop + plotH);
    ctx.stroke();

    // 2. Estimated Horizontal Liquidation Heatmap Bands
    if (showEstimatedZones) {
      for (const band of heatmap.bands) {
        if (band.side === 'SHORT_LIQ_ABOVE' && !showShortLiqs) continue;
        if (band.side === 'LONG_LIQ_BELOW' && !showLongLiqs) continue;
        if (band.priceHigh < minPrice || band.priceLow > maxPrice) continue;

        const yTop = Math.max(padTop, priceToY(band.priceHigh));
        const yBot = Math.min(padTop + plotH, priceToY(band.priceLow));
        const bandH = Math.max(3, yBot - yTop - 1);
        const norm = Math.max(0.06, Math.min(1, band.intensityScore / 100));

        // Thermal horizontal bar length proportional to concentration intensity
        const barWidth = Math.max(plotW * 0.14, plotW * (0.18 + norm * 0.78));
        const grad = ctx.createLinearGradient(padLeft, 0, padLeft + barWidth, 0);

        if (band.side === 'SHORT_LIQ_ABOVE') {
          const baseAlpha = (isLight ? 0.28 + norm * 0.58 : 0.16 + norm * 0.65).toFixed(2);
          const hotAlpha = (isLight ? 0.40 + norm * 0.58 : 0.28 + norm * 0.70).toFixed(2);
          if (isLight) {
            grad.addColorStop(0, `rgba(0, 107, 71, ${baseAlpha})`);
            grad.addColorStop(0.65, norm >= 0.65 ? `rgba(143, 101, 0, ${hotAlpha})` : `rgba(0, 107, 71, ${baseAlpha})`);
            grad.addColorStop(1, 'rgba(0, 107, 71, 0.08)');
          } else {
            grad.addColorStop(0, `rgba(0, 214, 143, ${baseAlpha})`);
            grad.addColorStop(0.65, norm >= 0.65 ? `rgba(212, 175, 55, ${hotAlpha})` : `rgba(0, 214, 143, ${baseAlpha})`);
            grad.addColorStop(1, 'rgba(0, 214, 143, 0.04)');
          }
        } else {
          const baseAlpha = (isLight ? 0.28 + norm * 0.58 : 0.16 + norm * 0.65).toFixed(2);
          const hotAlpha = (isLight ? 0.40 + norm * 0.58 : 0.28 + norm * 0.70).toFixed(2);
          if (isLight) {
            grad.addColorStop(0, `rgba(185, 28, 28, ${baseAlpha})`);
            grad.addColorStop(0.65, norm >= 0.65 ? `rgba(180, 83, 9, ${hotAlpha})` : `rgba(185, 28, 28, ${baseAlpha})`);
            grad.addColorStop(1, 'rgba(185, 28, 28, 0.08)');
          } else {
            grad.addColorStop(0, `rgba(255, 77, 90, ${baseAlpha})`);
            grad.addColorStop(0.65, norm >= 0.65 ? `rgba(245, 170, 60, ${hotAlpha})` : `rgba(255, 77, 90, ${baseAlpha})`);
            grad.addColorStop(1, 'rgba(255, 77, 90, 0.04)');
          }
        }

        ctx.fillStyle = grad;
        ctx.fillRect(padLeft, yTop, barWidth, bandH);

        // Left intensity accent edge
        ctx.fillStyle =
          band.side === 'SHORT_LIQ_ABOVE'
            ? norm >= 0.68
              ? isLight ? '#8F6500' : '#D4AF37'
              : isLight ? '#006B47' : '#00D68F'
            : norm >= 0.68
            ? isLight ? '#B45309' : '#E68A1E'
            : isLight ? '#991B1B' : '#FF4D5A';
        ctx.fillRect(padLeft, yTop, 3, bandH);

        // Inline Tier Tag for prominent leverage clusters
        const isHighlighted =
          band.side === 'SHORT_LIQ_ABOVE'
            ? highlightedBandCenters.short.has(band.priceCenter)
            : highlightedBandCenters.long.has(band.priceCenter);

        if (isHighlighted && bandH >= 5) {
          const yCenter = (yTop + yBot) / 2;
          const tag = `${band.dominantLeverage} ${band.side === 'SHORT_LIQ_ABOVE' ? 'SHORT EST.' : 'LONG EST.'} · ${
            band.estimatedUsd ? formatUsdCompact(band.estimatedUsd) : `Intensity ${band.intensityScore}`
          }`;
          ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
          ctx.fillStyle = isLight ? '#111827' : '#F5F5F5';
          ctx.textAlign = 'left';
          ctx.fillText(tag, padLeft + 10, yCenter);
        }
      }
    }

    // 3. 24h High / 24h Low Reference Lines
    const drawRefLine = (price: number | null, label: string, color: string) => {
      if (!price || price < minPrice || price > maxPrice) return;
      const y = priceToY(price);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();
      ctx.restore();

      ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
      ctx.fillStyle = color;
      ctx.textAlign = 'right';
      ctx.fillText(`${label}: $${formatPrice(price)}`, padLeft + plotW - 6, y - 6);
    };

    drawRefLine(heatmap.high24h, '24H HIGH', isLight ? 'rgba(122, 83, 0, 0.90)' : 'rgba(212, 175, 55, 0.72)');
    drawRefLine(heatmap.low24h, '24H LOW', isLight ? 'rgba(122, 83, 0, 0.90)' : 'rgba(212, 175, 55, 0.72)');

    // 4. Real Exchange Force-Order Liquidation Markers (Strictly Separated from Estimated Zones)
    if (showRealEvents && heatmap.realMarkers.length > 0) {
      const visibleMarkers = heatmap.realMarkers
        .filter((m) => {
          if (m.side === 'LONG' && !showLongLiqs) return false;
          if (m.side === 'SHORT' && !showShortLiqs) return false;
          return m.price >= minPrice && m.price <= maxPrice;
        })
        .slice(0, 40);

      const maxVal = Math.max(1000, ...visibleMarkers.map((m) => m.valueUsd));

      visibleMarkers.forEach((m, idx) => {
        const y = priceToY(m.price);
        // Distribute pins horizontally across right 45% of plot to stay clean and legible
        const timeAge = Math.max(0, Date.now() - Date.parse(m.timestamp));
        const ageNorm = Math.min(1, timeAge / (24 * 3600_000));
        const x = padLeft + plotW * (0.94 - ageNorm * 0.42 - ((idx % 3) * 0.015));
        const r = 3.5 + Math.sqrt(Math.min(1, m.valueUsd / maxVal)) * 5.5;

        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = m.side === 'SHORT'
          ? (isLight ? 'rgba(0, 107, 71, 0.96)' : 'rgba(0, 240, 160, 0.92)')
          : (isLight ? 'rgba(185, 28, 28, 0.96)' : 'rgba(255, 77, 90, 0.92)');
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = isLight ? '#784F00' : '#F5D76E';
        ctx.stroke();
        ctx.restore();
      });
    }

    // 5. Current Live Price Line & Gold Axis Tag
    if (currentPrice >= minPrice && currentPrice <= maxPrice) {
      const yNow = priceToY(currentPrice);
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = isLight ? '#7A5300' : '#F5D76E';
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.moveTo(padLeft, yNow);
      ctx.lineTo(padLeft + plotW, yNow);
      ctx.stroke();
      ctx.restore();

      // Left spot label
      const spotText = `SPOT $${formatPrice(currentPrice)}`;
      ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
      const tw = ctx.measureText(spotText).width + 14;
      ctx.fillStyle = isLight ? '#9C7000' : '#D4AF37';
      ctx.fillRect(padLeft, yNow - 10, tw, 20);
      ctx.fillStyle = isLight ? '#FFFFFF' : '#050505';
      ctx.textAlign = 'left';
      ctx.fillText(spotText, padLeft + 7, yNow);

      // Right price axis gold pill
      ctx.fillStyle = isLight ? '#7A5300' : '#F5D76E';
      ctx.fillRect(padLeft + plotW + 2, yNow - 10, axisWidth - 4, 20);
      ctx.fillStyle = isLight ? '#FFFFFF' : '#050505';
      ctx.fillText(`$${formatPrice(currentPrice)}`, padLeft + plotW + 7, yNow);
    }

    // 6. Directional Legend Watermarks inside Plot (Top = Short Liq Above, Bottom = Long Liq Below)
    ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    if (showShortLiqs) {
      ctx.fillStyle = isLight ? 'rgba(0, 95, 63, 0.95)' : 'rgba(0, 214, 143, 0.85)';
      ctx.textAlign = 'right';
      ctx.fillText('▲ ESTIMATED SHORT LIQUIDATIONS (ABOVE PRICE)', padLeft + plotW - 10, padTop + 10);
    }
    if (showLongLiqs) {
      ctx.fillStyle = isLight ? 'rgba(153, 27, 27, 0.95)' : 'rgba(255, 77, 90, 0.85)';
      ctx.textAlign = 'right';
      ctx.fillText('▼ ESTIMATED LONG LIQUIDATIONS (BELOW PRICE)', padLeft + plotW - 10, padTop + plotH - 8);
    }

    // 7. Hover Crosshair
    if (hovered && hovered.x >= padLeft && hovered.x <= padLeft + plotW && hovered.y >= padTop && hovered.y <= padTop + plotH) {
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = isLight ? 'rgba(122, 83, 0, 0.78)' : 'rgba(245, 215, 110, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, hovered.y);
      ctx.lineTo(padLeft + plotW, hovered.y);
      ctx.moveTo(hovered.x, padTop);
      ctx.lineTo(hovered.x, padTop + plotH);
      ctx.stroke();
      ctx.restore();
    }
  }, [
    canvasSize,
    currentPrice,
    heatmap,
    hovered,
    highlightedBandCenters,
    priceWindow,
    showEstimatedZones,
    showLongLiqs,
    showRealEvents,
    showShortLiqs,
    themeMode,
  ]);

  // Pointer & Wheel handlers
  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !currentPrice) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const padTop = 18;
    const padBottom = 22;
    const padLeft = 14;
    const axisWidth = rect.width < 540 ? 78 : 96;
    const plotW = Math.max(120, rect.width - padLeft - axisWidth);
    const plotH = Math.max(120, rect.height - padTop - padBottom);

    if (dragRef.current.active) {
      const dy = e.clientY - dragRef.current.startY;
      const deltaPct = (dy / plotH) * (priceWindow.maxPrice - priceWindow.minPrice) / currentPrice;
      const nextOffset = Math.max(-0.22, Math.min(0.22, dragRef.current.startOffsetPct + deltaPct));
      setCenterOffsetPct(nextOffset);
      return;
    }

    if (x < padLeft || x > padLeft + plotW || y < padTop || y > padTop + plotH) {
      setHovered(null);
      return;
    }

    const frac = (y - padTop) / plotH;
    const hoveredPrice = priceWindow.maxPrice - frac * (priceWindow.maxPrice - priceWindow.minPrice);

    // Check real marker proximity first
    let nearestMarker: LiquidationHeatmapRealMarker | null = null;
    if (showRealEvents) {
      const tolPrice = (priceWindow.maxPrice - priceWindow.minPrice) * 0.025;
      for (const m of heatmap.realMarkers.slice(0, 40)) {
        if (m.side === 'LONG' && !showLongLiqs) continue;
        if (m.side === 'SHORT' && !showShortLiqs) continue;
        if (Math.abs(m.price - hoveredPrice) <= tolPrice) {
          if (!nearestMarker || Math.abs(m.price - hoveredPrice) < Math.abs(nearestMarker.price - hoveredPrice)) {
            nearestMarker = m;
          }
        }
      }
    }

    // Find matching estimated band
    let matchedBand: LiquidationHeatmapBand | null = null;
    if (showEstimatedZones) {
      matchedBand =
        heatmap.bands.find((b) => {
          if (b.side === 'SHORT_LIQ_ABOVE' && !showShortLiqs) return false;
          if (b.side === 'LONG_LIQ_BELOW' && !showLongLiqs) return false;
          return hoveredPrice >= b.priceLow && hoveredPrice <= b.priceHigh;
        }) || null;
    }

    setHovered({
      x,
      y,
      price: hoveredPrice,
      band: matchedBand,
      realMarker: nearestMarker,
    });
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    dragRef.current = {
      active: true,
      startY: e.clientY,
      startOffsetPct: centerOffsetPct,
    };
  };

  const handleMouseUpOrLeave = (clearHover = false) => {
    dragRef.current.active = false;
    if (clearHover) setHovered(null);
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.15 : 0.85;
    setSpanPct((prev) => Math.max(0.03, Math.min(0.24, Number((prev * factor).toFixed(4)))));
  };

  const zoomIn = () => setSpanPct((prev) => Math.max(0.03, Number((prev * 0.78).toFixed(4))));
  const zoomOut = () => setSpanPct((prev) => Math.min(0.24, Number((prev * 1.25).toFixed(4))));
  const resetView = () => {
    setSpanPct(0.21);
    setCenterOffsetPct(0);
  };

  const isUnavailable = heatmap.meta.status === 'UNAVAILABLE' || heatmap.bands.length === 0;

  return (
    <section
      ref={sectionRef}
      className={
        isFullScreen
          ? 'fixed inset-0 z-[90] overflow-y-auto border border-[#D4AF37]/60 bg-[#0D0D0D] p-4 sm:p-5 flex flex-col space-y-3'
          : 'border border-[#D4AF37]/45 bg-[#0D0D0D] rounded-lg p-4 space-y-3'
      }
    >
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#302719]/80">
        <div className="flex items-center gap-2">
          <Flame className="w-4 h-4 text-[#D4AF37]" />
          <div>
            <h2 className="font-display text-sm sm:text-base font-semibold text-[#F5D76E]">
              Visual Liquidation Map / Heatmap ({heatmap.scopeLabel})
            </h2>
            <p className="text-[11px] font-mono text-[#A6A6A6]">
              Estimated short/long liquidation bands from AH Model (OI, Funding, 24h Range) + Live Force Orders
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#D4AF37]/70 bg-[#1A1710] text-[#F5D76E] font-semibold">
            <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37]" />
            <span>ESTIMATED HEATMAP</span>
          </span>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#00D68F]/40 bg-[#0B1C16] text-[#00D68F] font-semibold">
            <span>{heatmap.realMarkers.length} REAL EVENTS</span>
          </span>
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="h-6 px-2 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 text-[#D4AF37] ${refreshing ? 'animate-spin' : ''}`} />
            <span>Sync</span>
          </button>
          <button
            type="button"
            onClick={toggleFullScreen}
            className={`h-6 px-2 rounded border inline-flex items-center gap-1 cursor-pointer font-semibold transition-colors ${
              isFullScreen
                ? 'border-[#D4AF37] bg-[#D4AF37] text-[#050505]'
                : 'border-[#D4AF37]/50 bg-[#1A1710] hover:border-[#D4AF37] text-[#F5D76E]'
            }`}
            title={isFullScreen ? 'Exit Full Screen (Esc)' : 'Expand Heatmap Full Screen'}
          >
            {isFullScreen ? <Minimize className="w-3 h-3" /> : <Maximize className="w-3 h-3" />}
            <span>{isFullScreen ? 'Exit Full Screen' : 'Full Screen'}</span>
          </button>
        </div>
      </div>

      {/* Synchronized Control Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-end bg-[#050505] border border-[#302719] rounded p-2.5 font-mono text-xs">
        <div className="lg:col-span-2">
          <label className="block text-[9px] text-[#A6A6A6] mb-1">SYMBOL</label>
          <select
            value={activeSymbol}
            onChange={(e) => onSymbolChange(e.target.value)}
            className="w-full h-7 px-2 rounded bg-[#0D0D0D] border border-[#302719] focus:border-[#D4AF37] text-[11px] text-[#F5F5F5] focus:outline-none"
          >
            {(cryptoInstruments.length > 0
              ? cryptoInstruments
              : [
                  { symbol: 'BTCUSD', name: 'Bitcoin' },
                  { symbol: 'ETHUSD', name: 'Ethereum' },
                  { symbol: 'SOLUSD', name: 'Solana' },
                ]
            ).map((c) => (
              <option key={c.symbol} value={c.symbol}>
                {c.symbol}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-2">
          <label className="block text-[9px] text-[#A6A6A6] mb-1">TIMEFRAME</label>
          <select
            value={interval}
            onChange={(e) => onTimeframeChange(e.target.value)}
            className="w-full h-7 px-2 rounded bg-[#0D0D0D] border border-[#302719] focus:border-[#D4AF37] text-[11px] text-[#F5F5F5] focus:outline-none"
          >
            {INTERVAL_OPTIONS.map((tf) => (
              <option key={tf} value={tf}>
                {tf}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-2">
          <label className="block text-[9px] text-[#A6A6A6] mb-1">EXCHANGE</label>
          <select
            value={exchangeFilter}
            onChange={(e) => onExchangeChange(e.target.value)}
            className="w-full h-7 px-2 rounded bg-[#0D0D0D] border border-[#302719] focus:border-[#D4AF37] text-[11px] text-[#F5F5F5] focus:outline-none"
          >
            <option value="ALL">ALL EXCHANGES</option>
            {(bundle.availableExchanges || []).map((ex) => (
              <option key={ex} value={ex}>
                {ex}
              </option>
            ))}
          </select>
        </div>

        {/* Visibility Toggles */}
        <div className="lg:col-span-4 flex flex-wrap items-center gap-1.5">
          {[
            {
              key: 'short',
              label: 'Short Liqs',
              active: showShortLiqs,
              toggle: () => setShowShortLiqs((v) => !v),
              cls: 'border-[#00D68F]/50 bg-[#0B1C16] text-[#00D68F]',
            },
            {
              key: 'long',
              label: 'Long Liqs',
              active: showLongLiqs,
              toggle: () => setShowLongLiqs((v) => !v),
              cls: 'border-[#FF4D5A]/50 bg-[#1F0B0D] text-[#FF4D5A]',
            },
            {
              key: 'est',
              label: 'Est. Zones',
              active: showEstimatedZones,
              toggle: () => setShowEstimatedZones((v) => !v),
              cls: 'border-[#D4AF37]/60 bg-[#1A1710] text-[#F5D76E]',
            },
            {
              key: 'real',
              label: 'Real Events',
              active: showRealEvents,
              toggle: () => setShowRealEvents((v) => !v),
              cls: 'border-[#F5F5F5]/40 bg-[#151515] text-[#F5F5F5]',
            },
          ].map((btn) => (
            <button
              key={btn.key}
              type="button"
              onClick={btn.toggle}
              className={`h-7 px-2 rounded border text-[10px] inline-flex items-center gap-1 cursor-pointer transition-colors ${
                btn.active ? btn.cls : 'border-[#302719] bg-[#0D0D0D] text-[#6E6E6E]'
              }`}
            >
              {btn.active ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              <span>{btn.label}</span>
            </button>
          ))}
        </div>

        {/* Zoom / Pan Controls */}
        <div className="lg:col-span-2 flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => {
              setSpanPct(0.08);
              setCenterOffsetPct(0);
            }}
            className={`h-7 px-1.5 rounded border text-[10px] cursor-pointer ${
              spanPct <= 0.09
                ? 'border-[#D4AF37] bg-[#1A1710] text-[#F5D76E]'
                : 'border-[#302719] bg-[#0D0D0D] text-[#A6A6A6]'
            }`}
            title="Tight Zoom (±8%)"
          >
            ±8%
          </button>
          <button
            type="button"
            onClick={zoomIn}
            className="w-7 h-7 rounded border border-[#302719] bg-[#0D0D0D] hover:border-[#D4AF37] text-[#F5F5F5] flex items-center justify-center cursor-pointer"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={zoomOut}
            className="w-7 h-7 rounded border border-[#302719] bg-[#0D0D0D] hover:border-[#D4AF37] text-[#F5F5F5] flex items-center justify-center cursor-pointer"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={resetView}
            className="w-7 h-7 rounded border border-[#302719] bg-[#0D0D0D] hover:border-[#D4AF37] text-[#F5D76E] flex items-center justify-center cursor-pointer"
            title="Reset Zoom & Pan"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Heatmap Canvas */}
      {isUnavailable ? (
        <div className="rounded border border-[#302719] bg-[#050505] p-6 flex items-center gap-3 text-xs">
          <AlertTriangle className="w-5 h-5 text-[#FF4D5A] shrink-0" />
          <div>
            <div className="font-mono font-semibold text-[#F5F5F5]">LIQUIDATION HEATMAP UNAVAILABLE</div>
            <div className="text-[#A6A6A6] mt-0.5">{heatmap.assumptions}</div>
          </div>
        </div>
      ) : (
        <div
          ref={containerRef}
          className={`relative w-full rounded border border-[#302719] bg-[#050505] overflow-hidden select-none ${
            isFullScreen ? 'flex-1 min-h-[500px]' : 'h-[470px] sm:h-[520px]'
          }`}
        >
          <canvas
            ref={canvasRef}
            onMouseMove={handleMouseMove}
            onMouseDown={handleMouseDown}
            onMouseUp={() => handleMouseUpOrLeave(false)}
            onMouseLeave={() => handleMouseUpOrLeave(true)}
            onWheel={handleWheel}
            className="w-full h-full cursor-crosshair block"
          />

          {/* Interactive Hover Tooltip */}
          {hovered && (hovered.band || hovered.realMarker) && (
            <div
              className="pointer-events-none absolute z-20 w-72 rounded border border-[#D4AF37]/80 bg-[#0D0D0D]/95 p-2.5 shadow-xl font-mono text-[11px] space-y-1.5"
              style={{
                left: Math.min(Math.max(12, hovered.x + 14), Math.max(12, canvasSize.width - 304)),
                top: Math.min(Math.max(12, hovered.y - 40), Math.max(12, canvasSize.height - 175)),
              }}
            >
              {hovered.realMarker && (
                <div className="border-b border-[#302719] pb-1.5 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-1.5 py-0.5 rounded bg-[#00D68F]/15 border border-[#00D68F]/40 text-[#00D68F] text-[9px] font-bold">
                      REAL EXCHANGE LIQUIDATION
                    </span>
                    <span className="text-[#F5D76E] font-bold">{hovered.realMarker.exchange}</span>
                  </div>
                  <div className="flex justify-between text-[#F5F5F5]">
                    <span>{hovered.realMarker.side} Forced @ ${formatPrice(hovered.realMarker.price)}</span>
                    <span className="font-bold text-[#F5D76E]">{formatUsdCompact(hovered.realMarker.valueUsd)}</span>
                  </div>
                </div>
              )}

              {hovered.band && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-1.5 py-0.5 rounded bg-[#1A1710] border border-[#D4AF37]/60 text-[#F5D76E] text-[9px] font-bold">
                      ESTIMATED (AH MODEL)
                    </span>
                    <span
                      className={`font-bold text-[10px] ${
                        hovered.band.side === 'SHORT_LIQ_ABOVE' ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                      }`}
                    >
                      {hovered.band.side === 'SHORT_LIQ_ABOVE' ? 'SHORT LIQ ZONE' : 'LONG LIQ ZONE'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#A6A6A6]">Band Price:</span>
                    <span className="text-[#F5F5F5] font-semibold tabular-nums">
                      ${formatPrice(hovered.band.priceCenter)} ({hovered.band.distancePct >= 0 ? '+' : ''}
                      {hovered.band.distancePct}%)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#A6A6A6]">Est. Concentration:</span>
                    <span className="text-[#F5D76E] font-bold tabular-nums">
                      {hovered.band.estimatedUsd ? formatUsdCompact(hovered.band.estimatedUsd) : `Score ${hovered.band.intensityScore}/100`}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#A6A6A6]">Leverage Level:</span>
                    <span className="text-[#F5F5F5]">{hovered.band.leverageLabel}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#A6A6A6]">Intensity Index:</span>
                    <span className="text-[#F5F5F5] tabular-nums">{hovered.band.intensityScore}/100</span>
                  </div>
                  <div className="text-[10px] text-[#A6A6A6] leading-snug pt-0.5 border-t border-[#302719]/60">
                    {hovered.band.rationale}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="pointer-events-none absolute bottom-1.5 left-3 text-[9px] font-mono text-[#8E8E8E]">
            Scroll to zoom · Drag vertically to pan price axis · Hover any band or pin
          </div>
        </div>
      )}

      {/* Heatmap Key Clusters + Honest Analytical Disclaimer */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 font-mono text-xs">
        <div className="rounded border border-[#00D68F]/30 bg-[#050505] p-2.5">
          <div className="text-[10px] text-[#00D68F] font-semibold">STRONGEST EST. SHORT CLUSTER (ABOVE)</div>
          <div className="mt-1 text-sm font-bold text-[#F5F5F5] tabular-nums">
            {heatmap.summary.strongestShortCluster
              ? `$${formatPrice(heatmap.summary.strongestShortCluster.price)} (+${heatmap.summary.strongestShortCluster.distancePct}%)`
              : '—'}
          </div>
          <div className="text-[10px] text-[#A6A6A6]">
            {heatmap.summary.strongestShortCluster
              ? `${heatmap.summary.strongestShortCluster.leverageTier} · Est. ${formatUsdCompact(heatmap.summary.strongestShortCluster.estimatedUsd)}`
              : 'No short cluster'}
          </div>
        </div>

        <div className="rounded border border-[#FF4D5A]/30 bg-[#050505] p-2.5">
          <div className="text-[10px] text-[#FF4D5A] font-semibold">STRONGEST EST. LONG CLUSTER (BELOW)</div>
          <div className="mt-1 text-sm font-bold text-[#F5F5F5] tabular-nums">
            {heatmap.summary.strongestLongCluster
              ? `$${formatPrice(heatmap.summary.strongestLongCluster.price)} (${heatmap.summary.strongestLongCluster.distancePct}%)`
              : '—'}
          </div>
          <div className="text-[10px] text-[#A6A6A6]">
            {heatmap.summary.strongestLongCluster
              ? `${heatmap.summary.strongestLongCluster.leverageTier} · Est. ${formatUsdCompact(heatmap.summary.strongestLongCluster.estimatedUsd)}`
              : 'No long cluster'}
          </div>
        </div>

        <div className="rounded border border-[#D4AF37]/40 bg-[#050505] p-2.5">
          <div className="text-[10px] text-[#F5D76E] font-semibold">HEATMAP ASYMMETRY &amp; REAL FLOW</div>
          <div className="mt-1 text-sm font-bold text-[#F5D76E]">
            {heatmap.summary.asymmetry.replace(/_/g, ' ')}
          </div>
          <div className="text-[10px] text-[#A6A6A6] truncate" title={heatmap.summary.realActivitySummary}>
            {heatmap.summary.realActivitySummary}
          </div>
        </div>
      </div>

      <div className="rounded border border-[#D4AF37]/40 bg-[#1A1710] px-3 py-2 flex items-start gap-2 text-[11px] text-[#F5D76E]">
        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[#D4AF37]" />
        <div>
          <strong>ESTIMATED LIQUIDATION ZONES DISCLOSURE:</strong> {heatmap.assumptions} Real exchange force-order pins are displayed separately from modeled bands.
        </div>
      </div>
    </section>
  );
}
