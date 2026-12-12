import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  PriceScaleMode,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type Logical,
  type Time,
} from 'lightweight-charts';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  CandlestickChart,
  ChevronDown,
  Columns2,
  Compass,
  Crosshair,
  Eraser,
  Grid3x3,
  History,
  Layers,
  LayoutGrid,
  LineChart,
  Maximize2,
  Minimize2,
  Palette,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  Candle,
  ChartColorThemeConfig,
  ChartDisplayMode,
  ChartDrawing,
  ChartIndicatorsState,
  ChartLayersState,
  ChartLayout,
  ChartLayoutCount,
  ChartPaneConfig,
  ChartSettingsConfig,
  ChartTemplate,
  FeedStatus,
  IndicatorSettingsConfig,
  LiveCandleUpdate,
  MarketInstrument,
  MarketQuote,
  MarketTick,
  TechnicalSnapshot,
  Timeframe,
  TradeSignal,
  UserCustomStrategy,
} from '../types/trading';
import { apiFetch } from '../lib/api';
import {
  DEFAULT_CHART_INDICATORS,
  calcATR,
  calcBollingerBands,
  calcEMA,
  calcMACD,
  calcRSI,
  calcSMA,
  calcSupertrend,
  calcVWAP,
  clampDecimal,
  clampPeriod,
} from '../lib/indicators';
import { syncLayoutToFirestore } from '../lib/firestoreSync';
import {
  ALL_TIMEFRAMES,
  getCandleTiming,
  getSynchronizedNowMs,
  syncServerClock,
} from '../lib/timezones';
import {
  TF_STEP_SECONDS,
  buildActiveAiTradeDrawing,
  buildAiDrawingsFromAnalysis,
  computeAtrFromCandles,
  computeSessionReferenceLevels,
  evaluateRRSimulation,
  evaluateStopLossTool,
  evaluateTakeProfitTool,
  findDrawingsInScreenRect,
  getDefaultDrawingLabel,
  getManualStorageKeyForSymbol,
  getNominalCandleStepSec,
  getStorageKeyForChart,
  hitTestDrawings,
  isHorizontalLineToolType,
  isIctOrSmcToolType,
  isSessionRefToolType,
  isSignalChartActive,
  isSmcMarkerToolType,
  isSmcSegmentToolType,
  isZoneBoxToolType,
  logicalIndexToTime,
  normalizeChartDrawing,
  renderChartOverlay,
  snapScreenCoordsTo45Deg,
  snapToNearestCandleOHLC,
  timeToLogicalIndex,
  type ChartPoint,
} from '../lib/chartDrawings';
import { loadUserAccountBalance, subscribeUserAccountBalance } from '../lib/accountBalance';
import { STRATEGY_COMBO_PRESETS } from './TerminalUtilityViews';
import { CHART_THEME_PRESETS, loadSavedChartTheme, saveChartTheme } from '../lib/chartThemes';
import { APP_THEME_CHANGE_EVENT, loadAppThemeMode, type AppThemeMode } from '../lib/appTheme';
import ChartDrawingToolbar, {
  ALL_TOOL_OPTIONS,
  ICON_GLYPH_PRESETS,
  isCursorDrawTool,
  SelectedDrawingPropertyBar,
  type DrawTool,
} from './ChartDrawingToolbar';
import ChartLayersPopover from './ChartLayersPopover';
import ChartObjectManagerModal from './ChartObjectManagerModal';
import ChartThemeCustomizerModal from './ChartThemeCustomizerModal';
import DrawingDefaultsModal from './DrawingDefaultsModal';
import DrawingPropertiesPanel from './DrawingPropertiesPanel';
import MiniChartPane from './MiniChartPane';
import {
  applyCopiedStyleToDrawing,
  buildDrawingInitialStyle,
  extractCopyableStyle,
  saveToolDefault,
  type CopyableDrawingStyle,
} from '../lib/drawingCustomization';
import {
  CHART_SHORTCUTS_CHANGE_EVENT,
  isBrowserReservedCombo,
  isShortcutBlockedTarget,
  loadChartShortcuts,
  matchesShortcutCombo,
  type ChartShortcutBindings,
} from '../lib/chartShortcuts';

const PKT_CROSSHAIR_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Karachi',
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const PKT_TIME_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Karachi',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const PKT_DATE_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Karachi',
  day: '2-digit',
  month: 'short',
});

function timeToUnixSec(t: Time): number | null {
  if (typeof t === 'number') return t;
  if (typeof t === 'string') {
    const ms = Date.parse(t);
    return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
  }
  if (t && typeof t === 'object' && 'year' in t) {
    return Math.floor(Date.UTC(t.year, t.month - 1, t.day) / 1000);
  }
  return null;
}

interface DragState {
  id: string;
  isAi: boolean;
  mode: 'point' | 'move' | 'rect_corner' | 'rr_width';
  pointIndex?: number;
  corner?: 'tl' | 'tr' | 'bl' | 'br';
  startPt: ChartPoint;
  startScreenX: number;
  startScreenY: number;
  origPoints: ChartPoint[];
  origTp1?: number;
  origTp2?: number;
  origTp3?: number;
  preDragManualSnapshot?: ChartDrawing[];
  ctrlClonePending?: boolean;
  ctrlCloned?: boolean;
}

interface LiveChartViewProps {
  instruments: MarketInstrument[];
  symbol: string;
  timeframe: Timeframe;
  onSymbolChange: (symbol: string) => void;
  onTimeframeChange: (tf: Timeframe) => void;
  activeSignal: TradeSignal | null;
  latestTick?: MarketTick | null;
  latestLiveCandle?: LiveCandleUpdate | null;
  wsConnected?: boolean;
  indicators: ChartIndicatorsState;
  onIndicatorsChange: React.Dispatch<React.SetStateAction<ChartIndicatorsState>>;
  indicatorSettings: IndicatorSettingsConfig;
  onIndicatorSettingsChange: React.Dispatch<React.SetStateAction<IndicatorSettingsConfig>>;
  chartSettings: ChartSettingsConfig;
  onChartSettingsChange: React.Dispatch<React.SetStateAction<ChartSettingsConfig>>;
  onSnapshotLoaded?: (snap: TechnicalSnapshot) => void;
  onClearActiveSignal: () => void;
  onRunAiSetup: (symbol: string, timeframe: Timeframe) => Promise<{ signal: TradeSignal; snapshot?: TechnicalSnapshot } | void>;
  customStrategy?: UserCustomStrategy | null;
}

const DRAG_CREATE_TOOLS = new Set<DrawTool>([
  'rectangle',
  'horizontal_channel',
  'price_range',
  'date_range',
  'date_price_range',
  'gann_box',
  'circle',
  'ellipse',
  'measure',
  'regression_trend',
  'sr_zone',
  'tp_tool',
  'ict_fvg',
  'ict_ifvg',
  'ict_bull_ob',
  'ict_bear_ob',
  'ict_breaker',
  'ict_mitigation',
  'ict_bpr',
  'ict_liquidity_zone',
  'ict_premium_discount',
  'ict_asia_hl',
  'ict_london_hl',
  'ict_ny_hl',
  'smc_supply',
  'smc_demand',
  'smc_displacement',
]);

export default function LiveChartView({
  instruments,
  symbol,
  timeframe,
  onSymbolChange,
  onTimeframeChange,
  activeSignal,
  latestTick,
  latestLiveCandle,
  wsConnected = true,
  indicators,
  onIndicatorsChange,
  indicatorSettings,
  onIndicatorSettingsChange,
  chartSettings,
  onChartSettingsChange,
  onSnapshotLoaded,
  onClearActiveSignal,
  onRunAiSetup,
  customStrategy,
}: LiveChartViewProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const countdownBadgeRef = useRef<HTMLDivElement | null>(null);

  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const priceLineSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const volSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const volSmaSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema8SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema13SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema20SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema50SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema100SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema200SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema500SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const bbUpperSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const bbMiddleSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const bbLowerSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const supertrendSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const vwapSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const rsiSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const macdHistSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const macdLineSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const macdSigSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const atrSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);

  const candlesRef = useRef<Candle[]>([]);
  const renderOverlayRef = useRef<() => void>(() => {});
  const updateCountdownPosRef = useRef<() => void>(() => {});
  const initialFitDoneRef = useRef<string>('');
  const prevWsConnectedRef = useRef<boolean>(wsConnected);
  const [hydratedManualKey, setHydratedManualKey] = useState<string>('');
  const [hydratedAiKey, setHydratedAiKey] = useState<string>('');
  const [crossTfAiRev, setCrossTfAiRev] = useState<number>(0);

  const [candles, setCandles] = useState<Candle[]>([]);
  const [liveBarSnapshot, setLiveBarSnapshot] = useState<Candle | null>(null);
  const [quote, setQuote] = useState<MarketQuote | null>(null);
  const [technical, setTechnical] = useState<TechnicalSnapshot | null>(null);
  const [dataSource, setDataSource] = useState<string>('');
  const [feedStatus, setFeedStatus] = useState<FeedStatus>('LIVE');
  const [latencyMs, setLatencyMs] = useState<number>(0);
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [aiError, setAiError] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [symbolSearchOpen, setSymbolSearchOpen] = useState(false);
  const [symbolQuery, setSymbolQuery] = useState('');
  const [indicatorsMenuOpen, setIndicatorsMenuOpen] = useState(false);
  const [layersMenuOpen, setLayersMenuOpen] = useState(false);

  const [showIndicatorsLayer, setShowIndicatorsLayer] = useState(true);
  const [showVolumeLayer, setShowVolumeLayer] = useState(true);

  const layers: ChartLayersState = useMemo(
    () => ({
      supportResistance: chartSettings.showSupportResistance,
      supplyDemand: chartSettings.showSupplyDemand,
      orderBlocks: chartSettings.showOrderBlocks,
      fvgIfvg: chartSettings.showFvg,
      liquidity: chartSettings.showLiquidity,
      bosChoch: chartSettings.showBosChoch,
      trendlines: chartSettings.showTrendlines,
      fibonacci: chartSettings.showFibonacci,
      aiTradeLevels: chartSettings.showSignals,
      indicators: showIndicatorsLayer,
      volume: showVolumeLayer,
    }),
    [chartSettings, showIndicatorsLayer, showVolumeLayer]
  );

  const handleToggleLayer = useCallback(
    (key: keyof ChartLayersState) => {
      if (key === 'indicators') {
        setShowIndicatorsLayer((v) => !v);
        return;
      }
      if (key === 'volume') {
        setShowVolumeLayer((v) => !v);
        return;
      }
      const mapKey: Partial<Record<keyof ChartLayersState, keyof ChartSettingsConfig>> = {
        supportResistance: 'showSupportResistance',
        supplyDemand: 'showSupplyDemand',
        orderBlocks: 'showOrderBlocks',
        fvgIfvg: 'showFvg',
        liquidity: 'showLiquidity',
        bosChoch: 'showBosChoch',
        trendlines: 'showTrendlines',
        fibonacci: 'showFibonacci',
        aiTradeLevels: 'showSignals',
      };
      const settingKey = mapKey[key];
      if (settingKey) {
        onChartSettingsChange((prev) => ({ ...prev, [settingKey]: !prev[settingKey] }));
      }
    },
    [onChartSettingsChange]
  );

  // Separate Manual Drawings & AI Drawings (persisted per symbol + timeframe)
  const [manualDrawings, setManualDrawings] = useState<ChartDrawing[]>([]);
  const [aiDrawings, setAiDrawings] = useState<ChartDrawing[]>([]);
  const [undoStack, setUndoStack] = useState<ChartDrawing[][]>([]);
  const [redoStack, setRedoStack] = useState<ChartDrawing[][]>([]);

  const [drawTool, setDrawTool] = useState<DrawTool>('cursor');
  const [selectedIconGlyph, setSelectedIconGlyph] = useState<string>(ICON_GLYPH_PRESETS.icon_arrow[0]);
  const [drawColor, setDrawColor] = useState<string>('#D4AF37');
  const [magnetMode, setMagnetMode] = useState(false);
  const [stayInDrawing, setStayInDrawing] = useState(false);
  const [lockAllDrawings, setLockAllDrawings] = useState(false);
  const [hideAllDrawings, setHideAllDrawings] = useState(false);

  const [chartDisplayMode, setChartDisplayMode] = useState<ChartDisplayMode>(() => {
    try {
      const saved = localStorage.getItem('ah_chart_display_mode_v1');
      if (saved === 'candles' || saved === 'line' || saved === 'candles_line') return saved;
    } catch {
      // ignore
    }
    return 'candles';
  });

  // Advanced Chart Navigation Controls state
  const [navControlsOpen, setNavControlsOpen] = useState(false);
  const [chartPanningEnabled, setChartPanningEnabled] = useState(true);
  const [mouseWheelZoom, setMouseWheelZoom] = useState(true);
  const [pinchZoom, setPinchZoom] = useState(true);
  const [autoScrollEnabled, setAutoScrollEnabled] = useState(false);
  const [crosshairNavEnabled, setCrosshairNavEnabled] = useState(true);
  const [priceAutoScale, setPriceAutoScale] = useState(true);
  const [priceScaleMode, setPriceScaleMode] = useState<'normal' | 'log' | 'percentage'>('normal');
  const [invertPriceScale, setInvertPriceScale] = useState(false);
  const [zoomAnchor, setZoomAnchor] = useState<'cursor' | 'center' | 'latest'>('cursor');
  const [barSpacing, setBarSpacing] = useState<number>(8);
  const [accountBalance, setAccountBalance] = useState<number>(() => loadUserAccountBalance());

  useEffect(() => {
    return subscribeUserAccountBalance((next) => setAccountBalance(next));
  }, []);

  const [favoriteTools, setFavoriteTools] = useState<DrawTool[]>(() => {
    try {
      const raw = localStorage.getItem('ah_trading_fav_tools_v1');
      if (raw) return JSON.parse(raw) as DrawTool[];
    } catch {
      // ignore
    }
    return ['trendline', 'horizontal', 'horizontal_ray', 'rectangle', 'long_pos', 'short_pos', 'fibonacci'];
  });

  const [chartTheme, setChartTheme] = useState<ChartColorThemeConfig>(() => {
    const saved = loadSavedChartTheme();
    const appMode = loadAppThemeMode();
    if (appMode === 'light' && saved.id === 'institutional_dark') {
      return CHART_THEME_PRESETS.professional_light;
    }
    return saved;
  });
  const [themeModalOpen, setThemeModalOpen] = useState(false);

  useEffect(() => {
    const onAppTheme = (e: Event) => {
      const mode = (e as CustomEvent<AppThemeMode>).detail || loadAppThemeMode();
      setChartTheme((prev) => {
        if (mode === 'light' && prev.id !== 'professional_light') {
          const next = CHART_THEME_PRESETS.professional_light;
          saveChartTheme(next);
          return next;
        }
        if (mode === 'dark' && prev.id === 'professional_light') {
          const next = CHART_THEME_PRESETS.institutional_dark;
          saveChartTheme(next);
          return next;
        }
        return prev;
      });
    };
    window.addEventListener(APP_THEME_CHANGE_EVENT, onAppTheme);
    return () => window.removeEventListener(APP_THEME_CHANGE_EVENT, onAppTheme);
  }, []);

  const [templates, setTemplates] = useState<ChartTemplate[]>([]);
  const [templateName, setTemplateName] = useState('');

  const [layoutCount, setLayoutCount] = useState<ChartLayoutCount>(1);
  const [extraPanes, setExtraPanes] = useState<ChartPaneConfig[]>([
    { id: 'pane-2', symbol: 'EURUSD', timeframe: '15m' },
    { id: 'pane-3', symbol: 'BTCUSD', timeframe: '1H' },
    { id: 'pane-4', symbol: 'GBPUSD', timeframe: '4H' },
  ]);

  const [replayActive, setReplayActive] = useState(false);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState<1 | 2 | 5>(1);
  const [replayIndex, setReplayIndex] = useState<number>(0);

  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  const [draftPoints, setDraftPoints] = useState<ChartPoint[]>([]);
  const [hoverPoint, setHoverPoint] = useState<ChartPoint | null>(null);
  const [isBrushing, setIsBrushing] = useState(false);
  const [brushPoints, setBrushPoints] = useState<ChartPoint[]>([]);
  const dragCreateStartRef = useRef<{ pt: ChartPoint; x: number; y: number } | null>(null);
  const dragCreateJustClickedRef = useRef<boolean>(false);

  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [selectedDrawingIds, setSelectedDrawingIds] = useState<string[]>([]);
  const [hoveredDrawingId, setHoveredDrawingId] = useState<string | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const [isDraggingDrawing, setIsDraggingDrawing] = useState(false);
  const [objectManagerOpen, setObjectManagerOpen] = useState(false);
  const [propertiesPanelOpen, setPropertiesPanelOpen] = useState(false);
  const [defaultsModalOpen, setDefaultsModalOpen] = useState(false);
  const [copiedStyle, setCopiedStyle] = useState<CopyableDrawingStyle | null>(null);
  const copiedDrawingsClipboardRef = useRef<ChartDrawing[]>([]);
  const [clipboardDrawingCount, setClipboardDrawingCount] = useState(0);
  const [shortcutBindings, setShortcutBindings] = useState<ChartShortcutBindings>(() => loadChartShortcuts());
  const [marqueeBox, setMarqueeBox] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const marqueeStartRef = useRef<{ x: number; y: number; additive: boolean } | null>(null);
  const prePropertiesSnapshotRef = useRef<ChartDrawing[] | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    drawingId: string | null;
    screenPt?: { x: number; y: number };
  } | null>(null);

  const [textModal, setTextModal] = useState<{
    editingId?: string;
    point: ChartPoint;
    points?: ChartPoint[];
    x: number;
    y: number;
    toolType:
      | 'text'
      | 'anchored_text'
      | 'note'
      | 'callout'
      | 'price_note'
      | 'signpost'
      | 'price_label'
      | 'arrow_marker';
  } | null>(null);
  const [textDraft, setTextDraft] = useState('');
  const [rrEditor, setRrEditor] = useState<{
    id: string;
    side: 'LONG' | 'SHORT';
    entry: string;
    sl: string;
    tp1: string;
    tp2: string;
    tp3: string;
    accountBalance: string;
    riskPct: string;
  } | null>(null);
  const [slEditor, setSlEditor] = useState<{
    id: string;
    side: 'LONG' | 'SHORT';
    slPrice: string;
    entryRef: string;
    label: string;
  } | null>(null);
  const [tpEditor, setTpEditor] = useState<{
    id: string;
    side: 'LONG' | 'SHORT';
    entryRef: string;
    slRef: string;
    tp1: string;
    tp2: string;
    tp3: string;
    label: string;
  } | null>(null);

  const [layouts, setLayouts] = useState<ChartLayout[]>([]);
  const [layoutName, setLayoutName] = useState('');
  const [layoutsOpen, setLayoutsOpen] = useState(false);
  const [aiRunning, setAiRunning] = useState(false);
  const [syncNowMs, setSyncNowMs] = useState<number>(() => getSynchronizedNowMs());

  const handleToggleFavoriteTool = useCallback((tool: DrawTool) => {
    setFavoriteTools((prev) => {
      const next = prev.includes(tool) ? prev.filter((t) => t !== tool) : [...prev, tool];
      try {
        localStorage.setItem('ah_trading_fav_tools_v1', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleThemeChange = useCallback((next: ChartColorThemeConfig) => {
    setChartTheme(next);
    saveChartTheme(next);
  }, []);

  const crossTfAiTradeDrawing = useMemo(() => {
    void crossTfAiRev;
    if (!activeSignal || activeSignal.symbol !== symbol || !isSignalChartActive(activeSignal)) return null;
    if (activeSignal.timeframe === timeframe) return null;
    const tradeId = `ai-trade-${activeSignal.id}`;
    if (aiDrawings.some((d) => d.id === tradeId)) return null;
    try {
      const originRaw = localStorage.getItem(getStorageKeyForChart(symbol, activeSignal.timeframe));
      if (originRaw) {
        const parsed = JSON.parse(originRaw) as { aiDrawings?: ChartDrawing[] };
        const found = Array.isArray(parsed.aiDrawings)
          ? parsed.aiDrawings.find((d) => d.id === tradeId)
          : undefined;
        if (found) {
          return normalizeChartDrawing(found, {
            symbol,
            timeframe: activeSignal.timeframe,
            stepSec: TF_STEP_SECONDS[activeSignal.timeframe],
          });
        }
      }
    } catch {
      // Fallback to deterministic signal anchor
    }
    return buildActiveAiTradeDrawing({
      signal: activeSignal,
      candles,
      symbol,
      timeframe: activeSignal.timeframe,
    });
  }, [activeSignal, symbol, timeframe, aiDrawings, candles, crossTfAiRev]);

  const combinedDrawings = useMemo(
    () =>
      [...manualDrawings, ...aiDrawings, ...(crossTfAiTradeDrawing ? [crossTfAiTradeDrawing] : [])]
        .filter((d) => !d.symbol || d.symbol === symbol)
        .map((d) => (lockAllDrawings ? { ...d, locked: true } : d)),
    [manualDrawings, aiDrawings, crossTfAiTradeDrawing, symbol, lockAllDrawings]
  );

  // Commit helper with Undo/Redo history for manual drawings
  const commitManualDrawings = useCallback(
    (updater: (prev: ChartDrawing[]) => ChartDrawing[]) => {
      setManualDrawings((prev) => {
        const next = updater(prev);
        setUndoStack((u) => [...u.slice(-29), prev]);
        setRedoStack([]);
        return next;
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setUndoStack((u) => {
      if (u.length === 0) return u;
      const previous = u[u.length - 1];
      setManualDrawings((cur) => {
        setRedoStack((r) => [...r.slice(-29), cur]);
        return previous;
      });
      setSelectedDrawingId(null);
      setSelectedDrawingIds([]);
      return u.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((r) => {
      if (r.length === 0) return r;
      const next = r[r.length - 1];
      setManualDrawings((cur) => {
        setUndoStack((u) => [...u.slice(-29), cur]);
        return next;
      });
      setSelectedDrawingId(null);
      return r.slice(0, -1);
    });
  }, []);

  // Load manual drawings per symbol (survives M15 -> H1 -> 4H timeframe switches)
  useEffect(() => {
    const manualKey = getManualStorageKeyForSymbol(symbol);
    let nextList: ChartDrawing[] = [];
    try {
      const rawManual = localStorage.getItem(manualKey);
      if (rawManual) {
        const parsed = JSON.parse(rawManual) as { manualDrawings?: ChartDrawing[] } | ChartDrawing[];
        const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed.manualDrawings) ? parsed.manualDrawings : [];
        nextList = list.map((d) => normalizeChartDrawing(d, { symbol }));
      } else {
        // One-time migration from legacy per-(symbol, timeframe) key if present
        const legacyRaw = localStorage.getItem(getStorageKeyForChart(symbol, timeframe));
        if (legacyRaw) {
          const parsed = JSON.parse(legacyRaw) as { manualDrawings?: ChartDrawing[] };
          nextList = (Array.isArray(parsed.manualDrawings) ? parsed.manualDrawings : []).map((d) =>
            normalizeChartDrawing(d, { symbol, timeframe })
          );
        }
      }
    } catch {
      nextList = [];
    }
    setManualDrawings(nextList);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedDrawingId(null);
    setDraftPoints([]);
    setHoverPoint(null);
    setRrEditor(null);
    setHydratedManualKey(manualKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol]);

  // Persist manual drawings per symbol (guarded by hydratedManualKey state to prevent cross-symbol overwrite)
  useEffect(() => {
    const manualKey = getManualStorageKeyForSymbol(symbol);
    if (hydratedManualKey !== manualKey) return;
    try {
      localStorage.setItem(
        manualKey,
        JSON.stringify({
          manualDrawings,
          updatedAt: new Date().toISOString(),
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [symbol, manualDrawings, hydratedManualKey]);

  // Load AI drawings per symbol + timeframe
  useEffect(() => {
    const aiKey = getStorageKeyForChart(symbol, timeframe);
    let nextAiList: ChartDrawing[] = [];
    try {
      const raw = localStorage.getItem(aiKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { aiDrawings?: ChartDrawing[] };
        nextAiList = (Array.isArray(parsed.aiDrawings) ? parsed.aiDrawings : []).map((d) =>
          normalizeChartDrawing(d, { symbol, timeframe })
        );
      }
    } catch {
      nextAiList = [];
    }
    setAiDrawings(nextAiList);
    setHydratedAiKey(aiKey);
  }, [symbol, timeframe]);

  // Persist AI drawings per symbol + timeframe (guarded by hydratedAiKey state to prevent cross-TF overwrite)
  useEffect(() => {
    const aiKey = getStorageKeyForChart(symbol, timeframe);
    if (hydratedAiKey !== aiKey) return;
    try {
      localStorage.setItem(
        aiKey,
        JSON.stringify({
          aiDrawings,
          updatedAt: new Date().toISOString(),
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [symbol, timeframe, aiDrawings, hydratedAiKey]);

  // 1s synchronized countdown loop
  useEffect(() => {
    const tick = () => setSyncNowMs(getSynchronizedNowMs());
    tick();
    const timer = setInterval(tick, 1000);
    const onVis = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const displayedCandles = useMemo(() => {
    if (!replayActive || candles.length === 0) return candles;
    const endIdx = Math.max(15, Math.min(candles.length, replayIndex));
    return candles.slice(0, endIdx);
  }, [candles, replayActive, replayIndex]);

  const lastCandle = useMemo(() => {
    const tail = displayedCandles[displayedCandles.length - 1];
    if (replayActive) return tail;
    if (liveBarSnapshot && (!tail || liveBarSnapshot.time >= tail.time)) {
      return liveBarSnapshot;
    }
    return tail;
  }, [displayedCandles, liveBarSnapshot, replayActive]);

  const candleTiming = useMemo(
    () => getCandleTiming(timeframe, lastCandle?.time, syncNowMs, chartSettings.clockFormat12h),
    [timeframe, lastCandle?.time, syncNowMs, chartSettings.clockFormat12h]
  );

  const updatePriceAxisCountdownPos = useCallback(() => {
    const badge = countdownBadgeRef.current;
    const series = candleSeriesRef.current;
    const container = chartContainerRef.current;
    const list = candlesRef.current;
    const tail = list[list.length - 1];
    if (!badge || !series || !container || !tail || replayActive) {
      if (badge) badge.style.opacity = '0';
      return;
    }
    const y = series.priceToCoordinate(tail.close);
    if (y === null || !Number.isFinite(y)) {
      badge.style.opacity = '0';
      return;
    }
    const maxTop = Math.max(8, container.clientHeight - 44);
    const clampedTop = Math.max(6, Math.min(maxTop, Math.round(y + 11)));
    badge.style.top = `${clampedTop}px`;
    badge.style.opacity = '1';
  }, [replayActive]);

  useEffect(() => {
    updateCountdownPosRef.current = updatePriceAxisCountdownPos;
    updatePriceAxisCountdownPos();
  }, [updatePriceAxisCountdownPos, syncNowMs, candles, liveBarSnapshot]);

  // Replay timer loop
  useEffect(() => {
    if (!replayActive || !replayPlaying || candles.length === 0) return;
    const ms = Math.max(180, Math.round(900 / replaySpeed));
    const timer = setInterval(() => {
      setReplayIndex((idx) => {
        if (idx >= candles.length) {
          setReplayPlaying(false);
          return candles.length;
        }
        return idx + 1;
      });
    }, ms);
    return () => clearInterval(timer);
  }, [replayActive, replayPlaying, replaySpeed, candles.length]);

  const activeInst = useMemo(
    () => instruments.find((i) => i.symbol === symbol) || instruments[0],
    [instruments, symbol]
  );
  const decimals = activeInst?.decimals ?? 2;

  const selectedDrawing = useMemo(
    () => combinedDrawings.find((d) => d.id === selectedDrawingId) || null,
    [combinedDrawings, selectedDrawingId]
  );

  const selectedDrawingsList = useMemo(() => {
    const idSet = new Set(selectedDrawingIds);
    if (selectedDrawingId) idSet.add(selectedDrawingId);
    if (idSet.size === 0) return [];
    return combinedDrawings.filter((d) => idSet.has(d.id));
  }, [combinedDrawings, selectedDrawingId, selectedDrawingIds]);

  const filteredInstruments = useMemo(() => {
    const q = symbolQuery.trim().toLowerCase();
    if (!q) return instruments;
    return instruments.filter(
      (i) =>
        i.symbol.toLowerCase().includes(q) ||
        i.name.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q) ||
        i.providerLabel.toLowerCase().includes(q) ||
        (q === 'tnzdusd' && i.symbol === 'NZDUSD') ||
        (q === 'aaveusdt' && i.symbol === 'AAVEUSD')
    );
  }, [instruments, symbolQuery]);

  const clientCandleCacheRef = useRef<
    Map<
      string,
      {
        candles: Candle[];
        quote: MarketQuote;
        source: string;
        marketStatus: FeedStatus;
        latencyMs: number;
        timestamp: string;
        snapshot?: TechnicalSnapshot | null;
      }
    >
  >(new Map());

  const fetchCandles = useCallback(async () => {
    const cacheKey = `${symbol}:${timeframe}`;
    const cachedEntry = clientCandleCacheRef.current.get(cacheKey);
    if (candlesRef.current.length === 0 && cachedEntry && cachedEntry.candles.length > 0) {
      setCandles(cachedEntry.candles);
      candlesRef.current = cachedEntry.candles;
      setLiveBarSnapshot(cachedEntry.candles[cachedEntry.candles.length - 1] || null);
      setQuote(cachedEntry.quote);
      setDataSource(cachedEntry.source);
      setFeedStatus('DELAYED');
      setLoading(false);
    } else {
      setLoading((prev) => (candlesRef.current.length === 0 ? true : prev));
    }
    setError('');
    try {
      const t0 = Date.now();
      const [candleRes, techRes] = await Promise.all([
        apiFetch<{
          candles: Candle[];
          source: string;
          timestamp: string;
          latencyMs?: number;
          marketStatus?: FeedStatus;
          quote: MarketQuote;
          serverTimeMs?: number;
        }>(`/api/market/candles?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}`),
        apiFetch<{ snapshot: TechnicalSnapshot; serverTimeMs?: number }>(
          `/api/market/technical?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}`
        ).catch(() => null),
      ]);
      const clientRtt = Math.max(1, Date.now() - t0);
      syncServerClock(candleRes.serverTimeMs);

      const resolvedStatus = candleRes.marketStatus || candleRes.quote?.marketStatus || 'LIVE';
      const resolvedLatency = candleRes.latencyMs || candleRes.quote?.latencyMs || clientRtt;

      setCandles(candleRes.candles);
      candlesRef.current = candleRes.candles;
      setLiveBarSnapshot(candleRes.candles[candleRes.candles.length - 1] || null);
      setQuote(candleRes.quote);
      setDataSource(candleRes.source);
      setFeedStatus(resolvedStatus);
      setLatencyMs(resolvedLatency);
      setLastUpdated(candleRes.timestamp);
      if (techRes?.snapshot) {
        setTechnical(techRes.snapshot);
        onSnapshotLoaded?.(techRes.snapshot);
      }

      if (candleRes.candles.length > 0) {
        clientCandleCacheRef.current.set(cacheKey, {
          candles: candleRes.candles,
          quote: candleRes.quote,
          source: candleRes.source,
          marketStatus: resolvedStatus,
          latencyMs: resolvedLatency,
          timestamp: candleRes.timestamp,
          snapshot: techRes?.snapshot ?? null,
        });
      }
    } catch (err) {
      if (candlesRef.current.length > 0) {
        setFeedStatus('DELAYED');
      } else {
        setFeedStatus('DISCONNECTED');
        const rawMsg = err instanceof Error ? err.message : '';
        setError(
          !rawMsg || /failed to fetch/i.test(rawMsg)
            ? 'Connection temporarily interrupted. Reconnecting live feed...'
            : rawMsg
        );
      }
    } finally {
      setLoading(false);
    }
  }, [symbol, timeframe, onSnapshotLoaded]);

  const fetchLayouts = useCallback(async () => {
    try {
      const [layRes, tplRes] = await Promise.all([
        apiFetch<{ layouts: ChartLayout[] }>('/api/layouts'),
        apiFetch<{ templates: ChartTemplate[] }>('/api/templates').catch(() => ({ templates: [] })),
      ]);
      setLayouts(layRes.layouts);
      setTemplates(tplRes.templates);
    } catch {
      // Ignore layout load errors
    }
  }, []);

  useEffect(() => {
    initialFitDoneRef.current = '';
    candlesRef.current = [];
    setCandles([]);
    setLiveBarSnapshot(null);
    setReplayActive(false);
    setReplayPlaying(false);
    fetchCandles();
    fetchLayouts();
    const timer = setInterval(fetchCandles, 25_000);
    return () => clearInterval(timer);
  }, [fetchCandles, fetchLayouts, timeframe]);

  useEffect(() => {
    if (!prevWsConnectedRef.current && wsConnected) {
      fetchCandles();
    }
    prevWsConnectedRef.current = wsConnected;
  }, [wsConnected, fetchCandles]);

  const lastZeroRef = useRef<number>(0);
  useEffect(() => {
    if (candleTiming.remainingSec === 0 && Date.now() - lastZeroRef.current > 4000) {
      lastZeroRef.current = Date.now();
      const t = setTimeout(fetchCandles, 900);
      return () => clearTimeout(t);
    }
  }, [candleTiming.remainingSec, fetchCandles]);

  const plottedSigSignatureRef = useRef<string>('');

  // Plot active AI RRR setup when active, preserving original creation timestamp across reloads & updates
  useEffect(() => {
    const aiKey = getStorageKeyForChart(symbol, timeframe);
    if (hydratedAiKey !== aiKey) return;
    if (!activeSignal || activeSignal.symbol !== symbol) return;
    const tradeDrawingId = `ai-trade-${activeSignal.id}`;
    if (!isSignalChartActive(activeSignal)) {
      plottedSigSignatureRef.current = '';
      setAiDrawings((prev) => {
        const filtered = prev.filter((d) => d.id !== tradeDrawingId && d.aiCategory !== 'ai_trade');
        return filtered.length === prev.length ? prev : filtered;
      });
      return;
    }

    if (activeSignal.timeframe === timeframe && candles.length > 5) {
      const effSL = activeSignal.management?.effectiveStopLoss ?? activeSignal.stopLoss;
      const expectedSide: 'LONG' | 'SHORT' = activeSignal.direction === 'LONG' ? 'LONG' : 'SHORT';
      const expectedState =
        activeSignal.confirmationStatus === 'WAITING FOR CANDLE CLOSE' ? 'POSSIBLE' : 'CONFIRMED';
      const existingTrade = aiDrawings.find((d) => d.id === tradeDrawingId);

      if (existingTrade) {
        const curEntry = existingTrade.points[0]?.price;
        const curSl = existingTrade.points[1]?.price;
        const curTp3 = existingTrade.tp3 ?? existingTrade.points[2]?.price;
        const needsSync =
          curEntry !== activeSignal.entry ||
          curSl !== effSL ||
          existingTrade.tp1 !== activeSignal.tp1 ||
          existingTrade.tp2 !== activeSignal.tp2 ||
          curTp3 !== activeSignal.tp3 ||
          existingTrade.side !== expectedSide ||
          existingTrade.structureState !== expectedState;

        if (needsSync) {
          const origStart = existingTrade.startTime ?? existingTrade.points[0]?.time;
          const origEnd = existingTrade.endTime ?? existingTrade.points[2]?.time;
          const updatedTrade = buildActiveAiTradeDrawing({
            signal: activeSignal,
            candles,
            symbol,
            timeframe,
            anchorStartOverride: origStart,
            anchorEndOverride: origEnd,
          });
          if (updatedTrade) {
            setAiDrawings((prev) => prev.map((d) => (d.id === tradeDrawingId ? updatedTrade : d)));
          }
        }
        return;
      }

      const sigSignature = `${activeSignal.id}:${activeSignal.version}:${activeSignal.confirmationStatus || ''}:${activeSignal.status}:${effSL}`;
      if (plottedSigSignatureRef.current !== sigSignature) {
        plottedSigSignatureRef.current = sigSignature;
        const nextAi = buildAiDrawingsFromAnalysis({
          snapshot: technical && technical.symbol === symbol ? technical : null,
          signal: activeSignal,
          candles,
          decimals,
          theme: chartTheme,
          symbol,
          timeframe,
        });
        setAiDrawings(nextAi);
      }
    }
  }, [activeSignal, symbol, timeframe, candles, decimals, technical, aiDrawings, chartTheme, hydratedAiKey]);

  const setChartNavigationEnabled = useCallback(
    (enabled: boolean) => {
      const chart = chartRef.current;
      if (!chart) return;
      if (enabled) {
        chart.applyOptions({
          handleScroll: {
            mouseWheel: mouseWheelZoom,
            pressedMouseMove: chartPanningEnabled,
            horzTouchDrag: chartPanningEnabled,
            vertTouchDrag: chartPanningEnabled,
          },
          handleScale: {
            axisPressedMouseMove: { time: true, price: true },
            mouseWheel: mouseWheelZoom,
            pinch: pinchZoom,
          },
        });
      } else {
        chart.applyOptions({
          handleScroll: false,
          handleScale: false,
        });
      }
    },
    [mouseWheelZoom, chartPanningEnabled, pinchZoom]
  );

  const mutateCrossTfAiDrawing = useCallback(
    (id: string, transform: (d: ChartDrawing) => ChartDrawing | null) => {
      if (!activeSignal || !crossTfAiTradeDrawing || crossTfAiTradeDrawing.id !== id) return false;
      const originKey = getStorageKeyForChart(symbol, activeSignal.timeframe);
      try {
        const raw = localStorage.getItem(originKey);
        const parsed = raw ? (JSON.parse(raw) as { aiDrawings?: ChartDrawing[] }) : {};
        const existingList = Array.isArray(parsed.aiDrawings) ? parsed.aiDrawings : [];
        const hasEntry = existingList.some((d) => d.id === id);
        const baseList = hasEntry ? existingList : [...existingList, crossTfAiTradeDrawing];
        const nextList: ChartDrawing[] = [];
        for (const item of baseList) {
          if (item.id !== id) {
            nextList.push(item);
          } else {
            const res = transform(item);
            if (res) nextList.push(res);
          }
        }
        localStorage.setItem(
          originKey,
          JSON.stringify({ aiDrawings: nextList, updatedAt: new Date().toISOString() })
        );
        setCrossTfAiRev((v) => v + 1);
        return true;
      } catch {
        return false;
      }
    },
    [activeSignal, crossTfAiTradeDrawing, symbol]
  );

  const deleteDrawingById = useCallback(
    (id: string) => {
      if (crossTfAiTradeDrawing && crossTfAiTradeDrawing.id === id) {
        mutateCrossTfAiDrawing(id, () => null);
        onClearActiveSignal();
      } else if (aiDrawings.some((d) => d.id === id)) {
        setAiDrawings((prev) => prev.filter((d) => d.id !== id));
        if (activeSignal && id === `ai-trade-${activeSignal.id}`) {
          onClearActiveSignal();
        }
      } else {
        commitManualDrawings((prev) => prev.filter((d) => d.id !== id));
      }
      if (selectedDrawingId === id) setSelectedDrawingId(null);
      setSelectedDrawingIds((prev) => prev.filter((item) => item !== id));
    },
    [aiDrawings, commitManualDrawings, selectedDrawingId, crossTfAiTradeDrawing, mutateCrossTfAiDrawing, onClearActiveSignal, activeSignal]
  );

  const updateDrawingById = useCallback(
    (id: string, patch: Partial<ChartDrawing>) => {
      const stepSec = getNominalCandleStepSec(candlesRef.current, timeframe);
      if (crossTfAiTradeDrawing && crossTfAiTradeDrawing.id === id && activeSignal) {
        mutateCrossTfAiDrawing(id, (d) =>
          normalizeChartDrawing({ ...d, ...patch }, { symbol, timeframe: activeSignal.timeframe, stepSec: TF_STEP_SECONDS[activeSignal.timeframe] })
        );
        return;
      }
      const applyPatch = (d: ChartDrawing) =>
        normalizeChartDrawing({ ...d, ...patch }, { symbol, timeframe, stepSec });
      setManualDrawings((prev) => (prev.some((d) => d.id === id) ? prev.map((d) => (d.id === id ? applyPatch(d) : d)) : prev));
      setAiDrawings((prev) => (prev.some((d) => d.id === id) ? prev.map((d) => (d.id === id ? applyPatch(d) : d)) : prev));
    },
    [symbol, timeframe, crossTfAiTradeDrawing, activeSignal, mutateCrossTfAiDrawing]
  );

  const updateDrawingsByIds = useCallback(
    (ids: string[], patch: Partial<ChartDrawing>) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const stepSec = getNominalCandleStepSec(candlesRef.current, timeframe);
      if (crossTfAiTradeDrawing && idSet.has(crossTfAiTradeDrawing.id) && activeSignal) {
        mutateCrossTfAiDrawing(crossTfAiTradeDrawing.id, (d) =>
          normalizeChartDrawing({ ...d, ...patch }, { symbol, timeframe: activeSignal.timeframe, stepSec: TF_STEP_SECONDS[activeSignal.timeframe] })
        );
      }
      const applyPatch = (d: ChartDrawing) =>
        normalizeChartDrawing({ ...d, ...patch }, { symbol, timeframe, stepSec });
      setManualDrawings((prev) => (prev.some((d) => idSet.has(d.id)) ? prev.map((d) => (idSet.has(d.id) ? applyPatch(d) : d)) : prev));
      setAiDrawings((prev) => (prev.some((d) => idSet.has(d.id)) ? prev.map((d) => (idSet.has(d.id) ? applyPatch(d) : d)) : prev));
    },
    [symbol, timeframe, crossTfAiTradeDrawing, activeSignal, mutateCrossTfAiDrawing]
  );

  const restoreDrawingsSnapshot = useCallback(
    (snapshots: ChartDrawing[]) => {
      const snapMap = new Map(snapshots.map((s) => [s.id, s]));
      setManualDrawings((prev) => prev.map((d) => snapMap.get(d.id) || d));
      setAiDrawings((prev) => prev.map((d) => snapMap.get(d.id) || d));
    },
    []
  );

  const handleBringToFront = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      commitManualDrawings((prev) => {
        const rest = prev.filter((d) => !idSet.has(d.id));
        const moved = prev.filter((d) => idSet.has(d.id));
        return [...rest, ...moved].map((d, idx) => ({ ...d, zIndex: idx + 1 }));
      });
    },
    [commitManualDrawings]
  );

  const handleSendToBack = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      commitManualDrawings((prev) => {
        const moved = prev.filter((d) => idSet.has(d.id));
        const rest = prev.filter((d) => !idSet.has(d.id));
        return [...moved, ...rest].map((d, idx) => ({ ...d, zIndex: idx + 1 }));
      });
    },
    [commitManualDrawings]
  );

  const handleCopyStyle = useCallback((drawing: ChartDrawing) => {
    setCopiedStyle(extractCopyableStyle(drawing));
  }, []);

  const handlePasteStyle = useCallback(
    (ids: string[]) => {
      if (!copiedStyle || ids.length === 0) return;
      const idSet = new Set(ids);
      const stepSec = getNominalCandleStepSec(candlesRef.current, timeframe);
      commitManualDrawings((prev) =>
        prev.map((d) =>
          idSet.has(d.id)
            ? normalizeChartDrawing({ ...d, ...applyCopiedStyleToDrawing(d, copiedStyle) }, { symbol, timeframe, stepSec })
            : d
        )
      );
      setAiDrawings((prev) =>
        prev.map((d) =>
          idSet.has(d.id)
            ? normalizeChartDrawing({ ...d, ...applyCopiedStyleToDrawing(d, copiedStyle) }, { symbol, timeframe, stepSec })
            : d
        )
      );
    },
    [copiedStyle, commitManualDrawings, symbol, timeframe]
  );

  useEffect(() => {
    const syncShortcuts = () => setShortcutBindings(loadChartShortcuts());
    window.addEventListener(CHART_SHORTCUTS_CHANGE_EVENT, syncShortcuts);
    return () => window.removeEventListener(CHART_SHORTCUTS_CHANGE_EVENT, syncShortcuts);
  }, []);

  const openPropertiesPanelWithUndo = useCallback(() => {
    prePropertiesSnapshotRef.current = manualDrawings.map((d) => ({
      ...d,
      points: d.points.map((p) => ({ ...p })),
    }));
    setPropertiesPanelOpen(true);
  }, [manualDrawings]);

  const closePropertiesPanelWithCommit = useCallback(() => {
    const snap = prePropertiesSnapshotRef.current;
    prePropertiesSnapshotRef.current = null;
    if (snap && JSON.stringify(snap) !== JSON.stringify(manualDrawings)) {
      setUndoStack((u) => [...u.slice(-29), snap]);
      setRedoStack([]);
    }
    setPropertiesPanelOpen(false);
  }, [manualDrawings]);

  const handleSaveDrawingAsDefault = useCallback((drawing: ChartDrawing) => {
    saveToolDefault(drawing.type, {
      color: drawing.color,
      fillColor: drawing.fillColor ?? drawing.color,
      borderColor: drawing.borderColor ?? drawing.color,
      thickness: drawing.thickness ?? 1.5,
      lineStyle: drawing.lineStyle ?? 'solid',
      fillOpacity: drawing.fillOpacity ?? 0.14,
      borderOpacity: drawing.borderOpacity ?? 1,
      fillEnabled: drawing.fillEnabled !== false,
      borderEnabled: drawing.borderEnabled !== false,
      extendLeft: Boolean(drawing.extendLeft),
      extendRight: Boolean(drawing.extendRight),
      extendBoth: Boolean(drawing.extendBoth),
      showLabel: drawing.showLabel !== false,
      showText: drawing.showText !== false,
      showPriceLevels: drawing.showPriceLevels !== false,
      showMeasurements: drawing.showMeasurements !== false,
      fontSize: drawing.fontSize ?? 10,
      fontWeight: drawing.fontWeight ?? 'normal',
      textColor: drawing.textColor ?? drawing.color,
      textBgColor: drawing.textBgColor ?? '#0D0D0D',
      textBgOpacity: drawing.textBgOpacity ?? 0.88,
      textAlign: drawing.textAlign ?? 'left',
      labelPosition: drawing.labelPosition ?? 'left',
      ...(drawing.fibLevelsConfig ? { fibLevelsConfig: drawing.fibLevelsConfig } : {}),
      ...(drawing.fibBackgroundFill !== undefined ? { fibBackgroundFill: drawing.fibBackgroundFill } : {}),
      ...(drawing.fibFillOpacity !== undefined ? { fibFillOpacity: drawing.fibFillOpacity } : {}),
    });
  }, []);

  const moveDrawingLayer = useCallback(
    (id: string, direction: 'up' | 'down') => {
      commitManualDrawings((prev) => {
        const idx = prev.findIndex((d) => d.id === id);
        if (idx < 0) return prev;
        const targetIdx = direction === 'up' ? idx + 1 : idx - 1;
        if (targetIdx < 0 || targetIdx >= prev.length) return prev;
        const copy = [...prev];
        const [item] = copy.splice(idx, 1);
        copy.splice(targetIdx, 0, item);
        return copy.map((d, i) => ({ ...d, zIndex: i + 1 }));
      });
    },
    [commitManualDrawings]
  );

  const handleSnapSessionLevel = useCallback(
    (drawing: ChartDrawing) => {
      const levels = computeSessionReferenceLevels(candlesRef.current, technical);
      if (drawing.type === 'ict_pdh' && levels.pdh !== null) {
        updateDrawingById(drawing.id, {
          points: [{ time: drawing.points[0]?.time ?? Math.floor(Date.now() / 1000), price: Number(levels.pdh.toFixed(decimals)) }],
          label: 'PDH (Verified)',
          structureState: 'CONFIRMED',
        });
      } else if (drawing.type === 'ict_pdl' && levels.pdl !== null) {
        updateDrawingById(drawing.id, {
          points: [{ time: drawing.points[0]?.time ?? Math.floor(Date.now() / 1000), price: Number(levels.pdl.toFixed(decimals)) }],
          label: 'PDL (Verified)',
          structureState: 'CONFIRMED',
        });
      } else if (drawing.type === 'ict_pwh' && levels.pwh !== null) {
        updateDrawingById(drawing.id, {
          points: [{ time: drawing.points[0]?.time ?? Math.floor(Date.now() / 1000), price: Number(levels.pwh.toFixed(decimals)) }],
          label: 'PWH (Verified)',
          structureState: 'CONFIRMED',
        });
      } else if (drawing.type === 'ict_pwl' && levels.pwl !== null) {
        updateDrawingById(drawing.id, {
          points: [{ time: drawing.points[0]?.time ?? Math.floor(Date.now() / 1000), price: Number(levels.pwl.toFixed(decimals)) }],
          label: 'PWL (Verified)',
          structureState: 'CONFIRMED',
        });
      } else if (drawing.type === 'ict_asia_hl' && levels.asia) {
        updateDrawingById(drawing.id, {
          points: [
            { time: levels.asia.startTime, price: Number(levels.asia.high.toFixed(decimals)) },
            { time: levels.asia.endTime, price: Number(levels.asia.low.toFixed(decimals)) },
          ],
          label: 'Asia Session H/L',
          structureState: 'CONFIRMED',
        });
      } else if (drawing.type === 'ict_london_hl' && levels.london) {
        updateDrawingById(drawing.id, {
          points: [
            { time: levels.london.startTime, price: Number(levels.london.high.toFixed(decimals)) },
            { time: levels.london.endTime, price: Number(levels.london.low.toFixed(decimals)) },
          ],
          label: 'London Session H/L',
          structureState: 'CONFIRMED',
        });
      } else if (drawing.type === 'ict_ny_hl' && levels.ny) {
        updateDrawingById(drawing.id, {
          points: [
            { time: levels.ny.startTime, price: Number(levels.ny.high.toFixed(decimals)) },
            { time: levels.ny.endTime, price: Number(levels.ny.low.toFixed(decimals)) },
          ],
          label: 'NY Session H/L',
          structureState: 'CONFIRMED',
        });
      }
    },
    [technical, decimals, updateDrawingById]
  );

  const cloneSingleDrawingObject = useCallback(
    (src: ChartDrawing, offsetBars = 2, offsetRatio = 0.0012): ChartDrawing => {
      const list = candlesRef.current;
      const stepSec = getNominalCandleStepSec(list, timeframe);
      const priceShift =
        offsetRatio !== 0 && src.points[0]
          ? Math.max(Math.pow(10, -decimals), src.points[0].price * offsetRatio)
          : 0;
      return normalizeChartDrawing(
        {
          ...src,
          id: crypto.randomUUID(),
          symbol,
          timeframe,
          isAiGenerated: false,
          aiCategory: undefined,
          locked: false,
          createdAt: new Date().toISOString(),
          startTime: undefined,
          endTime: undefined,
          startPrice: undefined,
          endPrice: undefined,
          points: src.points.map((p) => ({
            time: Math.round(p.time + stepSec * offsetBars),
            price: Number((p.price + priceShift).toFixed(decimals)),
          })),
          tp1: src.tp1 !== undefined ? Number((src.tp1 + priceShift).toFixed(decimals)) : undefined,
          tp2: src.tp2 !== undefined ? Number((src.tp2 + priceShift).toFixed(decimals)) : undefined,
          tp3: src.tp3 !== undefined ? Number((src.tp3 + priceShift).toFixed(decimals)) : undefined,
        },
        { symbol, timeframe, stepSec }
      );
    },
    [decimals, symbol, timeframe]
  );

  const handleCloneDrawing = useCallback(
    (id: string) => {
      const src = combinedDrawings.find((d) => d.id === id);
      if (!src) return;
      const cloned = cloneSingleDrawingObject(src, 2, 0.0012);
      commitManualDrawings((prev) => [...prev, cloned]);
      setSelectedDrawingId(cloned.id);
      setSelectedDrawingIds([cloned.id]);
    },
    [combinedDrawings, cloneSingleDrawingObject, commitManualDrawings]
  );

  const handleDuplicateSelectedDrawings = useCallback(() => {
    const targets =
      selectedDrawingsList.length > 0
        ? selectedDrawingsList
        : selectedDrawing
        ? [selectedDrawing]
        : [];
    if (targets.length === 0) return;
    const clones = targets.map((src) => cloneSingleDrawingObject(src, 2, 0.0012));
    commitManualDrawings((prev) => [...prev, ...clones]);
    const newIds = clones.map((c) => c.id);
    setSelectedDrawingIds(newIds);
    setSelectedDrawingId(newIds[newIds.length - 1] ?? null);
  }, [selectedDrawingsList, selectedDrawing, cloneSingleDrawingObject, commitManualDrawings]);

  const handleCopySelectedDrawings = useCallback(
    (explicitIds?: string[]) => {
      const targets =
        explicitIds && explicitIds.length > 0
          ? combinedDrawings.filter((d) => explicitIds.includes(d.id))
          : selectedDrawingsList.length > 0
          ? selectedDrawingsList
          : selectedDrawing
          ? [selectedDrawing]
          : [];
      if (targets.length === 0) return;
      copiedDrawingsClipboardRef.current = targets.map((d) => ({
        ...d,
        points: d.points.map((p) => ({ ...p })),
      }));
      setClipboardDrawingCount(copiedDrawingsClipboardRef.current.length);
    },
    [combinedDrawings, selectedDrawingsList, selectedDrawing]
  );

  const handlePasteCopiedDrawings = useCallback(() => {
    const srcList = copiedDrawingsClipboardRef.current;
    if (!srcList || srcList.length === 0) return;
    const clones = srcList.map((src) => cloneSingleDrawingObject(src, 3, 0.0015));
    commitManualDrawings((prev) => [...prev, ...clones]);
    const newIds = clones.map((c) => c.id);
    setSelectedDrawingIds(newIds);
    setSelectedDrawingId(newIds[newIds.length - 1] ?? null);
    setDrawTool('cursor');
  }, [cloneSingleDrawingObject, commitManualDrawings]);

  const handleNudgeSelectedDrawings = useCallback(
    (barDelta: number, tickDelta: number) => {
      const idSet = new Set(
        selectedDrawingIds.length > 0
          ? selectedDrawingIds
          : selectedDrawingId
          ? [selectedDrawingId]
          : []
      );
      if (idSet.size === 0) return false;
      const stepSec = getNominalCandleStepSec(candlesRef.current, timeframe);
      const tickSize = decimals >= 4 ? Math.pow(10, -decimals) * 10 : Math.pow(10, -decimals);
      const dp = tickDelta * tickSize;
      const dt = barDelta * stepSec;
      let touched = false;
      commitManualDrawings((prev) =>
        prev.map((d) => {
          if (!idSet.has(d.id) || d.locked) return d;
          touched = true;
          return normalizeChartDrawing(
            {
              ...d,
              startTime: undefined,
              endTime: undefined,
              startPrice: undefined,
              endPrice: undefined,
              points: d.points.map((p) => ({
                time: Math.round(p.time + dt),
                price: Number((p.price + dp).toFixed(decimals)),
              })),
              ...(d.tp1 !== undefined ? { tp1: Number((d.tp1 + dp).toFixed(decimals)) } : {}),
              ...(d.tp2 !== undefined ? { tp2: Number((d.tp2 + dp).toFixed(decimals)) } : {}),
              ...(d.tp3 !== undefined ? { tp3: Number((d.tp3 + dp).toFixed(decimals)) } : {}),
            },
            { symbol, timeframe, stepSec }
          );
        })
      );
      return touched;
    },
    [selectedDrawingIds, selectedDrawingId, timeframe, decimals, commitManualDrawings, symbol]
  );

  const coordForTime = useCallback(
    (t: number): number | null => {
      const chart = chartRef.current;
      if (!chart || !Number.isFinite(t)) return null;
      const timeScale = chart.timeScale();
      const direct = timeScale.timeToCoordinate(t as Time);
      if (direct !== null && Number.isFinite(direct)) return direct;

      const list = candlesRef.current;
      if (list.length === 0) return null;

      const stepSec = getNominalCandleStepSec(list, timeframe);
      const logical = timeToLogicalIndex(t, list, stepSec);
      if (logical === null) return null;

      const viaLogical = timeScale.logicalToCoordinate(logical as Logical);
      if (viaLogical !== null && Number.isFinite(viaLogical)) return viaLogical;

      const vr = timeScale.getVisibleLogicalRange();
      const w = timeScale.width();
      if (vr && vr.to > vr.from && w > 0) {
        return ((logical - vr.from) / (vr.to - vr.from)) * w;
      }
      return null;
    },
    [timeframe]
  );

  const openTextEditorForDrawing = useCallback(
    (target: ChartDrawing, fallbackX = 240, fallbackY = 180) => {
      const pt = target.points[0] || { time: Math.floor(Date.now() / 1000), price: 0 };
      const sx = coordForTime(pt.time);
      const sy = candleSeriesRef.current?.priceToCoordinate(pt.price) ?? null;
      const supportedToolType:
        | 'text'
        | 'anchored_text'
        | 'note'
        | 'callout'
        | 'price_note'
        | 'signpost'
        | 'price_label'
        | 'arrow_marker' =
        target.type === 'anchored_text' ||
        target.type === 'note' ||
        target.type === 'callout' ||
        target.type === 'price_note' ||
        target.type === 'signpost' ||
        target.type === 'price_label' ||
        target.type === 'arrow_marker'
          ? target.type
          : 'text';
      setTextDraft(target.label || '');
      setTextModal({
        editingId: target.id,
        point: pt,
        points: target.points,
        x: sx ?? fallbackX,
        y: sy ?? fallbackY,
        toolType: supportedToolType,
      });
    },
    [coordForTime]
  );

  const openRREditorForDrawing = useCallback(
    (d: ChartDrawing) => {
      const sim = evaluateRRSimulation({
        drawing: d,
        candles: candlesRef.current,
        decimals,
        instrument: activeInst,
        defaultBalance: loadUserAccountBalance(),
      });
      if (!sim) return;
      setSlEditor(null);
      setTpEditor(null);
      setRrEditor({
        id: d.id,
        side: sim.side,
        entry: sim.entry.toFixed(decimals),
        sl: sim.sl.toFixed(decimals),
        tp1: sim.tp1.toFixed(decimals),
        tp2: sim.tp2.toFixed(decimals),
        tp3: sim.tp3.toFixed(decimals),
        accountBalance: String(sim.accountBalance),
        riskPct: String(sim.riskPct),
      });
    },
    [decimals, activeInst]
  );

  const openSLEditorForDrawing = useCallback(
    (d: ChartDrawing) => {
      const ev = evaluateStopLossTool({
        drawing: d,
        candles: candlesRef.current,
        decimals,
        instrument: activeInst,
        technical,
      });
      if (!ev) return;
      setRrEditor(null);
      setTpEditor(null);
      setSlEditor({
        id: d.id,
        side: ev.side,
        slPrice: ev.slPrice.toFixed(decimals),
        entryRef: ev.entryRef.toFixed(decimals),
        label: d.label || 'Stop Loss',
      });
    },
    [decimals, activeInst, technical]
  );

  const openTPEditorForDrawing = useCallback(
    (d: ChartDrawing) => {
      const ev = evaluateTakeProfitTool({
        drawing: d,
        candles: candlesRef.current,
        decimals,
      });
      if (!ev) return;
      setRrEditor(null);
      setSlEditor(null);
      setTpEditor({
        id: d.id,
        side: ev.side,
        entryRef: ev.entryRef.toFixed(decimals),
        slRef: ev.slRef !== null ? ev.slRef.toFixed(decimals) : '',
        tp1: ev.tp1.toFixed(decimals),
        tp2: ev.tp2.toFixed(decimals),
        tp3: ev.tp3.toFixed(decimals),
        label: d.label || 'Take Profit',
      });
    },
    [decimals]
  );

  const handleSaveRREditor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rrEditor) return;
    const entryVal = Number(rrEditor.entry);
    const slVal = Number(rrEditor.sl);
    const tp1Val = Number(rrEditor.tp1);
    const tp2Val = Number(rrEditor.tp2);
    const tp3Val = Number(rrEditor.tp3);
    const balVal = Number(rrEditor.accountBalance);
    const riskVal = Number(rrEditor.riskPct);
    if (!Number.isFinite(entryVal) || !Number.isFinite(slVal) || !Number.isFinite(tp3Val) || entryVal <= 0) {
      setRrEditor(null);
      return;
    }
    const target = combinedDrawings.find((d) => d.id === rrEditor.id);
    if (!target || target.points.length < 2) {
      setRrEditor(null);
      return;
    }
    const list = candlesRef.current;
    const stepSec = getNominalCandleStepSec(list, timeframe);
    const endTime = target.endTime ?? (target.points[2]?.time ?? target.points[0].time + stepSec * 14);
    const nextType =
      target.type === 'long_pos' || target.type === 'short_pos'
        ? rrEditor.side === 'LONG'
          ? 'long_pos'
          : 'short_pos'
        : target.type;
    const patch: Partial<ChartDrawing> = {
      type: nextType,
      side: rrEditor.side,
      accountBalance: Number.isFinite(balVal) && balVal > 0 ? balVal : undefined,
      riskPct: Number.isFinite(riskVal) && riskVal > 0 ? riskVal : undefined,
      points: [
        { time: target.points[0].time, price: Number(entryVal.toFixed(decimals)) },
        { time: target.points[0].time, price: Number(slVal.toFixed(decimals)) },
        { time: endTime, price: Number(tp3Val.toFixed(decimals)) },
      ],
      startTime: target.points[0].time,
      endTime,
      startPrice: Number(entryVal.toFixed(decimals)),
      endPrice: Number(tp3Val.toFixed(decimals)),
      tp1: Number.isFinite(tp1Val) ? Number(tp1Val.toFixed(decimals)) : undefined,
      tp2: Number.isFinite(tp2Val) ? Number(tp2Val.toFixed(decimals)) : undefined,
      tp3: Number(tp3Val.toFixed(decimals)),
    };
    if (!target.isAiGenerated) {
      commitManualDrawings((prev) =>
        prev.map((d) => (d.id === target.id ? normalizeChartDrawing({ ...d, ...patch }, { symbol, timeframe, stepSec }) : d))
      );
    } else {
      updateDrawingById(target.id, patch);
    }
    setRrEditor(null);
  };

  const handleSaveSLEditor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!slEditor) return;
    const slVal = Number(slEditor.slPrice);
    const entryVal = Number(slEditor.entryRef);
    const target = combinedDrawings.find((d) => d.id === slEditor.id);
    if (!target || !Number.isFinite(slVal) || slVal <= 0) {
      setSlEditor(null);
      return;
    }
    const stepSec = getNominalCandleStepSec(candlesRef.current, timeframe);
    const ptTime = target.points[0]?.time ?? Math.floor(Date.now() / 1000);
    const patch: Partial<ChartDrawing> = {
      side: slEditor.side,
      slEntryPrice: Number.isFinite(entryVal) && entryVal > 0 ? Number(entryVal.toFixed(decimals)) : target.slEntryPrice,
      label: slEditor.label.trim() || 'Stop Loss',
      points: [{ time: ptTime, price: Number(slVal.toFixed(decimals)) }],
      startTime: ptTime,
      startPrice: Number(slVal.toFixed(decimals)),
      endPrice: Number(slVal.toFixed(decimals)),
    };
    if (!target.isAiGenerated) {
      commitManualDrawings((prev) =>
        prev.map((d) => (d.id === target.id ? normalizeChartDrawing({ ...d, ...patch }, { symbol, timeframe, stepSec }) : d))
      );
    } else {
      updateDrawingById(target.id, patch);
    }
    setSlEditor(null);
  };

  const handleSaveTPEditor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tpEditor) return;
    const entryVal = Number(tpEditor.entryRef);
    const slVal = Number(tpEditor.slRef);
    const tp1Val = Number(tpEditor.tp1);
    const tp2Val = Number(tpEditor.tp2);
    const tp3Val = Number(tpEditor.tp3);
    const target = combinedDrawings.find((d) => d.id === tpEditor.id);
    if (!target || !Number.isFinite(entryVal) || !Number.isFinite(tp3Val) || entryVal <= 0 || tp3Val <= 0) {
      setTpEditor(null);
      return;
    }
    const list = candlesRef.current;
    const stepSec = getNominalCandleStepSec(list, timeframe);
    const p0Time = target.points[0]?.time ?? Math.floor(Date.now() / 1000);
    const p1Time = target.endTime ?? target.points[1]?.time ?? p0Time + stepSec * 12;
    const patch: Partial<ChartDrawing> = {
      side: tpEditor.side,
      slRefPrice: Number.isFinite(slVal) && slVal > 0 ? Number(slVal.toFixed(decimals)) : undefined,
      tp1: Number.isFinite(tp1Val) && tp1Val > 0 ? Number(tp1Val.toFixed(decimals)) : undefined,
      tp2: Number.isFinite(tp2Val) && tp2Val > 0 ? Number(tp2Val.toFixed(decimals)) : undefined,
      tp3: Number(tp3Val.toFixed(decimals)),
      label: tpEditor.label.trim() || 'Take Profit',
      points: [
        { time: p0Time, price: Number(entryVal.toFixed(decimals)) },
        { time: p1Time, price: Number(tp3Val.toFixed(decimals)) },
      ],
      startTime: p0Time,
      endTime: p1Time,
      startPrice: Number(entryVal.toFixed(decimals)),
      endPrice: Number(tp3Val.toFixed(decimals)),
    };
    if (!target.isAiGenerated) {
      commitManualDrawings((prev) =>
        prev.map((d) => (d.id === target.id ? normalizeChartDrawing({ ...d, ...patch }, { symbol, timeframe, stepSec }) : d))
      );
    } else {
      updateDrawingById(target.id, patch);
    }
    setTpEditor(null);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isShortcutBlockedTarget(e.target) || isShortcutBlockedTarget(document.activeElement)) return;
      if (isBrowserReservedCombo(e)) return;

      if (matchesShortcutCombo(e, shortcutBindings.escapeCancel)) {
        setDraftPoints([]);
        setHoverPoint(null);
        setBrushPoints([]);
        setIsBrushing(false);
        dragCreateStartRef.current = null;
        dragCreateJustClickedRef.current = false;
        marqueeStartRef.current = null;
        setMarqueeBox(null);
        setTextModal(null);
        setRrEditor(null);
        setSlEditor(null);
        setTpEditor(null);
        setContextMenu(null);
        closePropertiesPanelWithCommit();
        setSelectedDrawingId(null);
        setSelectedDrawingIds([]);
        setDrawTool('cursor');
        dragStateRef.current = null;
        setIsDraggingDrawing(false);
        setChartNavigationEnabled(true);
        return;
      }

      if (e.key === 'Enter' && (drawTool === 'path' || drawTool === 'polyline') && draftPoints.length >= 2) {
        const stepSec = getNominalCandleStepSec(candlesRef.current, timeframe);
        commitManualDrawings((prev) => [
          ...prev,
          normalizeChartDrawing(
            {
              id: crypto.randomUUID(),
              symbol,
              timeframe,
              type: drawTool,
              points: draftPoints,
              color: drawColor,
              thickness: 1.5,
            },
            { symbol, timeframe, stepSec }
          ),
        ]);
        setDraftPoints([]);
        setHoverPoint(null);
        if (!stayInDrawing) setDrawTool('cursor');
        return;
      }

      if (matchesShortcutCombo(e, shortcutBindings.undo)) {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (
        matchesShortcutCombo(e, shortcutBindings.redo) ||
        ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (matchesShortcutCombo(e, shortcutBindings.copyStyle)) {
        if (selectedDrawing) {
          e.preventDefault();
          handleCopyStyle(selectedDrawing);
        }
        return;
      }
      if (matchesShortcutCombo(e, shortcutBindings.pasteStyle)) {
        const ids = selectedDrawingIds.length > 0 ? selectedDrawingIds : selectedDrawingId ? [selectedDrawingId] : [];
        if (copiedStyle && ids.length > 0) {
          e.preventDefault();
          handlePasteStyle(ids);
        }
        return;
      }
      if (matchesShortcutCombo(e, shortcutBindings.copyDrawing)) {
        if (selectedDrawingIds.length > 0 || selectedDrawingId) {
          e.preventDefault();
          handleCopySelectedDrawings();
        }
        return;
      }
      if (matchesShortcutCombo(e, shortcutBindings.pasteDrawing)) {
        if (copiedDrawingsClipboardRef.current.length > 0) {
          e.preventDefault();
          handlePasteCopiedDrawings();
        }
        return;
      }
      if (matchesShortcutCombo(e, shortcutBindings.duplicateDrawing)) {
        if (selectedDrawingIds.length > 0 || selectedDrawingId) {
          e.preventDefault();
          handleDuplicateSelectedDrawings();
        }
        return;
      }
      if (matchesShortcutCombo(e, shortcutBindings.selectAllDrawings)) {
        const visibleUnlocked = combinedDrawings
          .filter((d) => !d.hidden && !d.locked && !d.isAiGenerated)
          .map((d) => d.id);
        if (visibleUnlocked.length > 0) {
          e.preventDefault();
          setSelectedDrawingIds(visibleUnlocked);
          setSelectedDrawingId(visibleUnlocked[visibleUnlocked.length - 1] ?? null);
          setDrawTool('cursor');
        }
        return;
      }
      if (
        (matchesShortcutCombo(e, shortcutBindings.deleteSelected) || e.key === 'Backspace') &&
        (selectedDrawingIds.length > 0 || selectedDrawingId)
      ) {
        e.preventDefault();
        const toDelete =
          selectedDrawingIds.length > 0 ? [...selectedDrawingIds] : selectedDrawingId ? [selectedDrawingId] : [];
        toDelete.forEach((did) => deleteDrawingById(did));
        return;
      }

      const nudgeMultiplier = e.shiftKey ? 5 : 1;
      if (matchesShortcutCombo(e, shortcutBindings.nudgeLeft, true)) {
        e.preventDefault();
        if (selectedDrawingIds.length > 0 || selectedDrawingId) {
          handleNudgeSelectedDrawings(-nudgeMultiplier, 0);
        } else {
          const chart = chartRef.current;
          const range = chart?.timeScale().getVisibleLogicalRange();
          if (chart && range) {
            const shift = Math.max(10, range.to - range.from) * 0.2;
            chart.timeScale().setVisibleLogicalRange({ from: range.from - shift, to: range.to - shift });
          }
        }
        return;
      }
      if (matchesShortcutCombo(e, shortcutBindings.nudgeRight, true)) {
        e.preventDefault();
        if (selectedDrawingIds.length > 0 || selectedDrawingId) {
          handleNudgeSelectedDrawings(nudgeMultiplier, 0);
        } else {
          const chart = chartRef.current;
          const range = chart?.timeScale().getVisibleLogicalRange();
          if (chart && range) {
            const shift = Math.max(10, range.to - range.from) * 0.2;
            chart.timeScale().setVisibleLogicalRange({ from: range.from + shift, to: range.to + shift });
          }
        }
        return;
      }
      if (matchesShortcutCombo(e, shortcutBindings.nudgeUp, true)) {
        if (selectedDrawingIds.length > 0 || selectedDrawingId) {
          e.preventDefault();
          handleNudgeSelectedDrawings(0, nudgeMultiplier);
        }
        return;
      }
      if (matchesShortcutCombo(e, shortcutBindings.nudgeDown, true)) {
        if (selectedDrawingIds.length > 0 || selectedDrawingId) {
          e.preventDefault();
          handleNudgeSelectedDrawings(0, -nudgeMultiplier);
        }
        return;
      }

      if (matchesShortcutCombo(e, shortcutBindings.zoomIn) || e.key === '+' || e.key === '=') {
        const chart = chartRef.current;
        const range = chart?.timeScale().getVisibleLogicalRange();
        if (chart && range) {
          const span = Math.max(8, (range.to - range.from) * 0.8);
          const center = (range.from + range.to) / 2;
          chart.timeScale().setVisibleLogicalRange({ from: center - span / 2, to: center + span / 2 });
        }
        return;
      }
      if (matchesShortcutCombo(e, shortcutBindings.zoomOut) || e.key === '-') {
        const chart = chartRef.current;
        const range = chart?.timeScale().getVisibleLogicalRange();
        if (chart && range) {
          const maxSpan = Math.max(320, candlesRef.current.length + 40);
          const span = Math.min(maxSpan, (range.to - range.from) * 1.25);
          const center = (range.from + range.to) / 2;
          chart.timeScale().setVisibleLogicalRange({ from: center - span / 2, to: center + span / 2 });
        }
        return;
      }

      // Quick tool & view toggle shortcuts
      if (matchesShortcutCombo(e, shortcutBindings.cursorTool)) {
        e.preventDefault();
        setDrawTool('cursor');
      } else if (matchesShortcutCombo(e, shortcutBindings.trendlineTool)) {
        e.preventDefault();
        setDrawTool('trendline');
      } else if (matchesShortcutCombo(e, shortcutBindings.horizontalTool)) {
        e.preventDefault();
        setDrawTool('horizontal');
      } else if (matchesShortcutCombo(e, shortcutBindings.verticalTool)) {
        e.preventDefault();
        setDrawTool('vertical');
      } else if (matchesShortcutCombo(e, shortcutBindings.rectTool)) {
        e.preventDefault();
        setDrawTool('rectangle');
      } else if (matchesShortcutCombo(e, shortcutBindings.fibTool)) {
        e.preventDefault();
        setDrawTool('fibonacci');
      } else if (matchesShortcutCombo(e, shortcutBindings.textTool)) {
        e.preventDefault();
        setDrawTool('text');
      } else if (matchesShortcutCombo(e, shortcutBindings.longPosTool)) {
        e.preventDefault();
        setDrawTool('long_pos');
      } else if (matchesShortcutCombo(e, shortcutBindings.shortPosTool)) {
        e.preventDefault();
        setDrawTool('short_pos');
      } else if (matchesShortcutCombo(e, shortcutBindings.magnetToggle)) {
        e.preventDefault();
        setMagnetMode((v) => !v);
      } else if (matchesShortcutCombo(e, shortcutBindings.hideDrawingsToggle)) {
        e.preventDefault();
        setHideAllDrawings((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    shortcutBindings,
    selectedDrawingId,
    selectedDrawingIds,
    selectedDrawing,
    combinedDrawings,
    copiedStyle,
    setChartNavigationEnabled,
    deleteDrawingById,
    handleUndo,
    handleRedo,
    handleCopyStyle,
    handlePasteStyle,
    handleCopySelectedDrawings,
    handlePasteCopiedDrawings,
    handleDuplicateSelectedDrawings,
    handleNudgeSelectedDrawings,
    closePropertiesPanelWithCommit,
    drawTool,
    draftPoints,
    commitManualDrawings,
    drawColor,
    stayInDrawing,
    symbol,
    timeframe,
  ]);

  const screenXYToPoint = useCallback(
    (x: number, y: number, allowMagnet = true): { pt: ChartPoint; x: number; y: number } | null => {
      const chart = chartRef.current;
      const series = candleSeriesRef.current;
      if (!chart || !series) return null;
      const price = series.coordinateToPrice(y);
      if (price === null || !Number.isFinite(price)) return null;

      const timeScale = chart.timeScale();
      const rawTime = timeScale.coordinateToTime(x);
      const list = candlesRef.current;
      const stepSec = getNominalCandleStepSec(list, timeframe);
      let time: number;
      if (typeof rawTime === 'number' && Number.isFinite(rawTime)) {
        time = rawTime;
      } else {
        const logical = timeScale.coordinateToLogical(x);
        if (logical !== null && list.length > 0) {
          time = logicalIndexToTime(logical, list, stepSec) ?? list[list.length - 1].time;
        } else if (list.length > 0) {
          time = list[list.length - 1].time;
        } else {
          time = Math.floor(Date.now() / 1000);
        }
      }

      let pt: ChartPoint = { time, price: Number(price.toFixed(decimals)) };
      if (allowMagnet && magnetMode) {
        pt = snapToNearestCandleOHLC(pt, list, x, y, coordForTime, series);
      }

      return { pt, x, y };
    },
    [decimals, magnetMode, coordForTime, timeframe]
  );

  const canvasEventToPoint = useCallback(
    (clientX: number, clientY: number, allowMagnet = true, shiftAngleOrigin?: ChartPoint | null): { pt: ChartPoint; x: number; y: number } | null => {
      const canvas = canvasRef.current;
      const series = candleSeriesRef.current;
      if (!canvas) return null;

      const rect = canvas.getBoundingClientRect();
      let x = clientX - rect.left;
      let y = clientY - rect.top;

      if (shiftAngleOrigin && series) {
        const ox = coordForTime(shiftAngleOrigin.time);
        const oy = series.priceToCoordinate(shiftAngleOrigin.price);
        if (ox !== null && oy !== null) {
          const snapped = snapScreenCoordsTo45Deg(ox, oy, x, y);
          x = snapped.x;
          y = snapped.y;
          return screenXYToPoint(x, y, false);
        }
      }

      return screenXYToPoint(x, y, allowMagnet);
    },
    [coordForTime, screenXYToPoint]
  );

  const renderOverlay = useCallback(() => {
    const canvas = canvasRef.current;
    const series = candleSeriesRef.current;
    const chart = chartRef.current;
    if (!canvas || !series) return;
    const plotWidth = chart ? chart.timeScale().width() : undefined;
    let plotHeight: number | undefined;
    try {
      plotHeight = chart ? chart.paneSize(0).height : undefined;
    } catch {
      plotHeight = undefined;
    }
    renderChartOverlay({
      canvas,
      series,
      candles: candlesRef.current,
      technical,
      symbol,
      decimals,
      drawings: combinedDrawings,
      draftPoints,
      hoverPoint,
      brushPoints,
      drawTool,
      drawColor,
      layers,
      hideAllDrawings,
      selectedDrawingId,
      selectedDrawingIds,
      hoveredDrawingId,
      coordForTime,
      theme: chartTheme,
      instrument: activeInst,
      defaultBalance: loadUserAccountBalance(),
      plotWidth,
      plotHeight,
    });
  }, [
    technical,
    symbol,
    decimals,
    combinedDrawings,
    draftPoints,
    hoverPoint,
    brushPoints,
    drawTool,
    drawColor,
    layers,
    hideAllDrawings,
    selectedDrawingId,
    selectedDrawingIds,
    hoveredDrawingId,
    coordForTime,
    chartTheme,
    activeInst,
  ]);

  useEffect(() => {
    renderOverlayRef.current = renderOverlay;
  }, [renderOverlay]);

  // Effect 1: Create / recreate chart cleanly with custom theme and ZERO TradingView branding
  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;

    const showInd = layers.indicators;
    const showVol = layers.volume && indicators.volume;

    const chart = createChart(container, {
      layout: {
        attributionLogo: false,
        background: { type: ColorType.Solid, color: chartTheme.chartBg },
        textColor: chartTheme.textColor,
        fontFamily: '"JetBrains Mono", monospace',
      },
      grid: {
        vertLines: {
          visible: chartSettings.showGrid,
          color: chartTheme.gridLines,
        },
        horzLines: {
          visible: chartSettings.showGrid,
          color: chartTheme.gridLines,
        },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: chartTheme.crosshairColor,
          labelBackgroundColor: chartTheme.id === 'professional_light' ? '#7A5300' : '#0D0D0D',
        },
        horzLine: {
          color: chartTheme.crosshairColor,
          labelBackgroundColor: chartTheme.id === 'professional_light' ? '#7A5300' : '#0D0D0D',
        },
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: true,
      },
      handleScale: {
        axisPressedMouseMove: { time: true, price: true },
        mouseWheel: true,
        pinch: true,
      },
      localization: {
        timeFormatter: (t: Time) => {
          const unix = timeToUnixSec(t);
          if (unix === null) return '';
          return `${PKT_CROSSHAIR_FMT.format(new Date(unix * 1000)).replace(',', '')} PKT`;
        },
      },
      rightPriceScale: {
        borderColor: chartTheme.gridLines,
      },
      timeScale: {
        borderColor: chartTheme.gridLines,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 16,
        barSpacing: 8,
        minBarSpacing: 0.4,
        maxBarSpacing: 64,
        fixLeftEdge: false,
        fixRightEdge: false,
        shiftVisibleRangeOnNewBar: false,
        tickMarkFormatter: (t: Time, tickMarkType: number) => {
          const unix = timeToUnixSec(t);
          if (unix === null) return '';
          const d = new Date(unix * 1000);
          return tickMarkType <= 2 ? PKT_DATE_FMT.format(d) : PKT_TIME_FMT.format(d);
        },
      },
      width: container.clientWidth,
      height: container.clientHeight,
    });

    chartRef.current = chart;

    const candleSeries = chart.addSeries(CandlestickSeries, {
      visible: chartDisplayMode !== 'line',
      lastValueVisible: chartDisplayMode !== 'line',
      priceLineVisible: chartDisplayMode !== 'line',
      upColor: chartTheme.bullishCandle,
      downColor: chartTheme.bearishCandle,
      borderVisible: true,
      borderUpColor: chartTheme.bullishBorder,
      borderDownColor: chartTheme.bearishBorder,
      wickUpColor: chartTheme.bullishWick,
      wickDownColor: chartTheme.bearishWick,
      priceLineColor: chartTheme.priceLineColor,
      priceFormat: {
        type: 'price',
        precision: decimals,
        minMove: 1 / Math.pow(10, decimals),
      },
    });
    candleSeriesRef.current = candleSeries;

    const priceLineSeries = chart.addSeries(LineSeries, {
      visible: chartDisplayMode !== 'candles',
      color: chartDisplayMode === 'candles_line' ? '#F5D76E' : chartTheme.bullishCandle,
      lineWidth: 2,
      lastValueVisible: chartDisplayMode === 'line',
      priceLineVisible: chartDisplayMode === 'line',
      priceLineColor: chartTheme.priceLineColor,
      priceFormat: {
        type: 'price',
        precision: decimals,
        minMove: 1 / Math.pow(10, decimals),
      },
    });
    priceLineSeriesRef.current = priceLineSeries;

    if (showVol) {
      volSeriesRef.current = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceScaleId: 'volume',
      });
      volSmaSeriesRef.current = chart.addSeries(LineSeries, {
        color: '#F5D76E',
        lineWidth: 1,
        priceFormat: { type: 'volume' },
        priceScaleId: 'volume',
        lastValueVisible: false,
        priceLineVisible: false,
      });
      chart.priceScale('volume').applyOptions({
        scaleMargins: { top: 0.84, bottom: 0 },
      });
    } else {
      volSeriesRef.current = null;
      volSmaSeriesRef.current = null;
    }

    ema8SeriesRef.current =
      showInd && indicators.ema8
        ? chart.addSeries(LineSeries, {
            color: '#22D3EE',
            lineWidth: 1,
            title: `EMA ${indicatorSettings.ema8Period}`,
          })
        : null;
    ema13SeriesRef.current =
      showInd && indicators.ema13
        ? chart.addSeries(LineSeries, {
            color: '#A78BFA',
            lineWidth: 1,
            title: `EMA ${indicatorSettings.ema13Period}`,
          })
        : null;
    ema20SeriesRef.current =
      showInd && indicators.ema20
        ? chart.addSeries(LineSeries, {
            color: '#D4AF37',
            lineWidth: 1,
            title: `EMA ${indicatorSettings.ema20Period}`,
          })
        : null;
    ema50SeriesRef.current =
      showInd && indicators.ema50
        ? chart.addSeries(LineSeries, {
            color: '#F5D76E',
            lineWidth: 1,
            title: `EMA ${indicatorSettings.ema50Period}`,
          })
        : null;
    ema100SeriesRef.current =
      showInd && indicators.ema100
        ? chart.addSeries(LineSeries, {
            color: '#38BDF8',
            lineWidth: 1,
            title: `EMA ${indicatorSettings.ema100Period}`,
          })
        : null;
    ema200SeriesRef.current =
      showInd && indicators.ema200
        ? chart.addSeries(LineSeries, {
            color: '#F5F5F5',
            lineWidth: 1,
            title: `EMA ${indicatorSettings.ema200Period}`,
          })
        : null;
    ema500SeriesRef.current =
      showInd && indicators.ema500
        ? chart.addSeries(LineSeries, {
            color: '#E879F9',
            lineWidth: 2,
            title: `EMA ${indicatorSettings.ema500Period}`,
          })
        : null;

    if (showInd && indicators.bollinger) {
      bbUpperSeriesRef.current = chart.addSeries(LineSeries, {
        color: '#60A5FA',
        lineWidth: 1,
        title: `BB Upper (${indicatorSettings.bbPeriod}, ${indicatorSettings.bbStdDev})`,
      });
      bbMiddleSeriesRef.current = chart.addSeries(LineSeries, {
        color: '#F59E0B',
        lineWidth: 1,
        lineStyle: 2,
        title: `Mid BB (${indicatorSettings.bbPeriod})`,
      });
      bbLowerSeriesRef.current = chart.addSeries(LineSeries, {
        color: '#60A5FA',
        lineWidth: 1,
        title: `BB Lower`,
      });
    } else {
      bbUpperSeriesRef.current = null;
      bbMiddleSeriesRef.current = null;
      bbLowerSeriesRef.current = null;
    }

    supertrendSeriesRef.current =
      showInd && indicators.supertrend
        ? chart.addSeries(LineSeries, {
            lineWidth: 2,
            title: `Supertrend (${indicatorSettings.supertrendPeriod}, ${indicatorSettings.supertrendMult})`,
            priceLineVisible: false,
          })
        : null;

    vwapSeriesRef.current =
      showInd && indicators.vwap
        ? chart.addSeries(LineSeries, {
            color: '#C084FC',
            lineWidth: 2,
            title: 'VWAP',
          })
        : null;

    if (showInd && indicators.rsi) {
      const rsiPane = chart.addPane();
      const rsiSeries = rsiPane.addSeries(LineSeries, {
        color: '#D4AF37',
        lineWidth: 2,
        title: `RSI ${indicatorSettings.rsiPeriod}`,
      });
      rsiSeries.createPriceLine({
        price: indicatorSettings.rsiOverbought,
        color: 'rgba(255, 77, 90, 0.55)',
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: true,
      });
      rsiSeries.createPriceLine({
        price: indicatorSettings.rsiOversold,
        color: 'rgba(0, 214, 143, 0.55)',
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: true,
      });
      rsiSeriesRef.current = rsiSeries;
    } else {
      rsiSeriesRef.current = null;
    }

    if (showInd && indicators.macd) {
      const macdPane = chart.addPane();
      macdHistSeriesRef.current = macdPane.addSeries(HistogramSeries, { title: 'MACD Hist' });
      macdLineSeriesRef.current = macdPane.addSeries(LineSeries, {
        color: '#D4AF37',
        lineWidth: 1,
        title: `MACD (${indicatorSettings.macdFast}, ${indicatorSettings.macdSlow})`,
      });
      macdSigSeriesRef.current = macdPane.addSeries(LineSeries, {
        color: '#F5D76E',
        lineWidth: 1,
        title: `Signal (${indicatorSettings.macdSignal})`,
      });
    } else {
      macdHistSeriesRef.current = null;
      macdLineSeriesRef.current = null;
      macdSigSeriesRef.current = null;
    }

    if (showInd && indicators.atr) {
      const atrPane = chart.addPane();
      atrSeriesRef.current = atrPane.addSeries(LineSeries, {
        color: '#F97316',
        lineWidth: 2,
        title: `ATR (${indicatorSettings.atrPeriod})`,
      });
    } else {
      atrSeriesRef.current = null;
    }

    let overlayRafId: number | null = null;
    const handleOverlayUpdate = () => {
      if (overlayRafId !== null) return;
      overlayRafId = requestAnimationFrame(() => {
        overlayRafId = null;
        renderOverlayRef.current();
        updateCountdownPosRef.current();
      });
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(handleOverlayUpdate);
    chart.timeScale().subscribeSizeChange(handleOverlayUpdate);
    chart.subscribeCrosshairMove(handleOverlayUpdate);
    candleSeries.attachPrimitive({
      updateAllViews: () => {
        handleOverlayUpdate();
      },
    });

    let resizeRafId: number | null = null;
    let lastObsW = container.clientWidth;
    let lastObsH = container.clientHeight;
    const ro = new ResizeObserver(() => {
      if (resizeRafId !== null) return;
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = null;
        if (!container) return;
        const w = container.clientWidth;
        const h = container.clientHeight;
        if (w > 0 && h > 0 && (w !== lastObsW || h !== lastObsH)) {
          lastObsW = w;
          lastObsH = h;
          chart.applyOptions({ width: w, height: h });
          handleOverlayUpdate();
        }
      });
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
      if (overlayRafId !== null) cancelAnimationFrame(overlayRafId);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleOverlayUpdate);
      chart.timeScale().unsubscribeSizeChange(handleOverlayUpdate);
      chart.unsubscribeCrosshairMove(handleOverlayUpdate);
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      priceLineSeriesRef.current = null;
      volSeriesRef.current = null;
      volSmaSeriesRef.current = null;
      ema8SeriesRef.current = null;
      ema13SeriesRef.current = null;
      ema20SeriesRef.current = null;
      ema50SeriesRef.current = null;
      ema100SeriesRef.current = null;
      ema200SeriesRef.current = null;
      ema500SeriesRef.current = null;
      bbUpperSeriesRef.current = null;
      bbMiddleSeriesRef.current = null;
      bbLowerSeriesRef.current = null;
      supertrendSeriesRef.current = null;
      vwapSeriesRef.current = null;
      rsiSeriesRef.current = null;
      macdHistSeriesRef.current = null;
      macdLineSeriesRef.current = null;
      macdSigSeriesRef.current = null;
      atrSeriesRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    symbol,
    timeframe,
    decimals,
    indicators,
    indicatorSettings.rsiOverbought,
    indicatorSettings.rsiOversold,
    indicatorSettings.rsiPeriod,
    indicatorSettings.ema8Period,
    indicatorSettings.ema13Period,
    indicatorSettings.ema20Period,
    indicatorSettings.ema50Period,
    indicatorSettings.ema100Period,
    indicatorSettings.ema200Period,
    indicatorSettings.ema500Period,
    indicatorSettings.bbPeriod,
    indicatorSettings.bbStdDev,
    indicatorSettings.macdFast,
    indicatorSettings.macdSlow,
    indicatorSettings.macdSignal,
    indicatorSettings.atrPeriod,
    indicatorSettings.supertrendPeriod,
    indicatorSettings.supertrendMult,
    layers.indicators,
    layers.volume,
    layoutCount,
  ]);

  // Apply Chart Theme, Display Mode, Grid & Advanced Navigation Controls dynamically without resetting user zoom/pan
  useEffect(() => {
    const chart = chartRef.current;
    const candleSeries = candleSeriesRef.current;
    const priceLineSeries = priceLineSeriesRef.current;
    if (!chart) return;
    chart.applyOptions({
      layout: {
        attributionLogo: false,
        background: { type: ColorType.Solid, color: chartTheme.chartBg },
        textColor: chartTheme.textColor,
      },
      grid: {
        vertLines: { visible: chartSettings.showGrid, color: chartTheme.gridLines },
        horzLines: { visible: chartSettings.showGrid, color: chartTheme.gridLines },
      },
      crosshair: {
        mode: crosshairNavEnabled ? CrosshairMode.Normal : CrosshairMode.Hidden,
        vertLine: {
          color: chartTheme.crosshairColor,
          labelBackgroundColor: chartTheme.id === 'professional_light' ? '#7A5300' : '#0D0D0D',
        },
        horzLine: {
          color: chartTheme.crosshairColor,
          labelBackgroundColor: chartTheme.id === 'professional_light' ? '#7A5300' : '#0D0D0D',
        },
      },
      handleScroll: {
        mouseWheel: mouseWheelZoom && zoomAnchor === 'cursor',
        pressedMouseMove: chartPanningEnabled,
        horzTouchDrag: chartPanningEnabled,
        vertTouchDrag: chartPanningEnabled,
      },
      handleScale: {
        axisPressedMouseMove: { time: true, price: true },
        mouseWheel: mouseWheelZoom && zoomAnchor === 'cursor',
        pinch: pinchZoom,
      },
      rightPriceScale: {
        borderColor: chartTheme.gridLines,
        autoScale: priceAutoScale,
        mode:
          priceScaleMode === 'log'
            ? PriceScaleMode.Logarithmic
            : priceScaleMode === 'percentage'
            ? PriceScaleMode.Percentage
            : PriceScaleMode.Normal,
        invertScale: invertPriceScale,
      },
      timeScale: {
        borderColor: chartTheme.gridLines,
        barSpacing,
        shiftVisibleRangeOnNewBar: autoScrollEnabled,
      },
    });
    if (candleSeries) {
      candleSeries.applyOptions({
        visible: chartDisplayMode !== 'line',
        lastValueVisible: chartDisplayMode !== 'line',
        priceLineVisible: chartDisplayMode !== 'line',
        upColor: chartTheme.bullishCandle,
        downColor: chartTheme.bearishCandle,
        borderUpColor: chartTheme.bullishBorder,
        borderDownColor: chartTheme.bearishBorder,
        wickUpColor: chartTheme.bullishWick,
        wickDownColor: chartTheme.bearishWick,
        priceLineColor: chartTheme.priceLineColor,
      });
    }
    if (priceLineSeries) {
      priceLineSeries.applyOptions({
        visible: chartDisplayMode !== 'candles',
        lastValueVisible: chartDisplayMode === 'line',
        priceLineVisible: chartDisplayMode === 'line',
        color: chartDisplayMode === 'candles_line' ? '#F5D76E' : chartTheme.bullishCandle,
        priceLineColor: chartTheme.priceLineColor,
      });
    }
    requestAnimationFrame(() => renderOverlayRef.current());
  }, [
    chartSettings.showGrid,
    chartTheme,
    chartDisplayMode,
    crosshairNavEnabled,
    mouseWheelZoom,
    zoomAnchor,
    chartPanningEnabled,
    pinchZoom,
    priceAutoScale,
    priceScaleMode,
    invertPriceScale,
    barSpacing,
    autoScrollEnabled,
  ]);

  // Effect 2: Populate chart series (live or replay slice) without resetting user zoom/pan
  useEffect(() => {
    const chart = chartRef.current;
    const candleSeries = candleSeriesRef.current;
    if (!chart || !candleSeries || displayedCandles.length === 0) return;

    candlesRef.current = displayedCandles;

    const fitKey = `${symbol}:${timeframe}`;
    const savedRange =
      initialFitDoneRef.current === fitKey ? chart.timeScale().getVisibleLogicalRange() : null;

    candleSeries.setData(
      displayedCandles.map((c) => ({
        time: c.time as Time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    if (priceLineSeriesRef.current) {
      priceLineSeriesRef.current.setData(
        displayedCandles.map((c) => ({
          time: c.time as Time,
          value: c.close,
        }))
      );
    }

    if (volSeriesRef.current) {
      volSeriesRef.current.setData(
        displayedCandles.map((c) => ({
          time: c.time as Time,
          value: c.volume,
          color: c.close >= c.open ? 'rgba(0, 214, 143, 0.22)' : 'rgba(255, 77, 90, 0.22)',
        }))
      );
    }
    if (volSmaSeriesRef.current) {
      const volPoints = displayedCandles.map((c) => ({ time: c.time, value: c.volume }));
      volSmaSeriesRef.current.setData(
        calcSMA(volPoints, indicatorSettings.volumeSmaPeriod).map((p) => ({
          time: p.time as Time,
          value: p.value,
        }))
      );
    }

    if (ema8SeriesRef.current) {
      ema8SeriesRef.current.setData(
        calcEMA(displayedCandles, indicatorSettings.ema8Period).map((p) => ({ time: p.time as Time, value: p.value }))
      );
    }
    if (ema13SeriesRef.current) {
      ema13SeriesRef.current.setData(
        calcEMA(displayedCandles, indicatorSettings.ema13Period).map((p) => ({ time: p.time as Time, value: p.value }))
      );
    }
    if (ema20SeriesRef.current) {
      ema20SeriesRef.current.setData(
        calcEMA(displayedCandles, indicatorSettings.ema20Period).map((p) => ({ time: p.time as Time, value: p.value }))
      );
    }
    if (ema50SeriesRef.current) {
      ema50SeriesRef.current.setData(
        calcEMA(displayedCandles, indicatorSettings.ema50Period).map((p) => ({ time: p.time as Time, value: p.value }))
      );
    }
    if (ema100SeriesRef.current) {
      ema100SeriesRef.current.setData(
        calcEMA(displayedCandles, indicatorSettings.ema100Period).map((p) => ({ time: p.time as Time, value: p.value }))
      );
    }
    if (ema200SeriesRef.current) {
      ema200SeriesRef.current.setData(
        calcEMA(displayedCandles, indicatorSettings.ema200Period).map((p) => ({ time: p.time as Time, value: p.value }))
      );
    }
    if (ema500SeriesRef.current) {
      ema500SeriesRef.current.setData(
        calcEMA(displayedCandles, indicatorSettings.ema500Period).map((p) => ({ time: p.time as Time, value: p.value }))
      );
    }
    if (bbUpperSeriesRef.current && bbMiddleSeriesRef.current && bbLowerSeriesRef.current) {
      const bb = calcBollingerBands(displayedCandles, indicatorSettings.bbPeriod, indicatorSettings.bbStdDev);
      bbUpperSeriesRef.current.setData(bb.map((p) => ({ time: p.time as Time, value: p.upper })));
      bbMiddleSeriesRef.current.setData(bb.map((p) => ({ time: p.time as Time, value: p.middle })));
      bbLowerSeriesRef.current.setData(bb.map((p) => ({ time: p.time as Time, value: p.lower })));
    }
    if (supertrendSeriesRef.current) {
      const st = calcSupertrend(
        displayedCandles,
        indicatorSettings.supertrendPeriod,
        indicatorSettings.supertrendMult
      );
      supertrendSeriesRef.current.setData(
        st.map((p) => ({ time: p.time as Time, value: p.value, color: p.color }))
      );
    }
    if (vwapSeriesRef.current) {
      vwapSeriesRef.current.setData(
        calcVWAP(displayedCandles).map((p) => ({ time: p.time as Time, value: p.value }))
      );
    }
    if (rsiSeriesRef.current) {
      rsiSeriesRef.current.setData(
        calcRSI(displayedCandles, indicatorSettings.rsiPeriod).map((p) => ({ time: p.time as Time, value: p.value }))
      );
    }
    if (macdHistSeriesRef.current && macdLineSeriesRef.current && macdSigSeriesRef.current) {
      const macdData = calcMACD(
        displayedCandles,
        indicatorSettings.macdFast,
        indicatorSettings.macdSlow,
        indicatorSettings.macdSignal
      );
      macdHistSeriesRef.current.setData(
        macdData.histogram.map((p) => ({ time: p.time as Time, value: p.value, color: p.color }))
      );
      macdLineSeriesRef.current.setData(macdData.macd.map((p) => ({ time: p.time as Time, value: p.value })));
      macdSigSeriesRef.current.setData(macdData.signal.map((p) => ({ time: p.time as Time, value: p.value })));
    }
    if (atrSeriesRef.current) {
      atrSeriesRef.current.setData(
        calcATR(displayedCandles, indicatorSettings.atrPeriod).map((p) => ({
          time: p.time as Time,
          value: p.value,
        }))
      );
    }

    if (initialFitDoneRef.current !== fitKey) {
      initialFitDoneRef.current = fitKey;
      const total = displayedCandles.length;
      if (total > 85) {
        chart.timeScale().setVisibleLogicalRange({
          from: total - 85,
          to: total + 14,
        });
      } else {
        chart.timeScale().fitContent();
      }
    } else if (savedRange) {
      chart.timeScale().setVisibleLogicalRange(savedRange);
    }

    requestAnimationFrame(() => {
      renderOverlayRef.current();
      updateCountdownPosRef.current();
    });
  }, [displayedCandles, symbol, timeframe, indicators, indicatorSettings, layers.indicators, layers.volume]);

  useEffect(() => {
    renderOverlay();
  }, [renderOverlay]);

  // Effect 2b: Real-time OANDA WebSocket bar updates (`market:candle`, sub-second TradingView speed)
  useEffect(() => {
    if (replayActive || !latestLiveCandle || latestLiveCandle.symbol !== symbol || latestLiveCandle.timeframe !== timeframe) {
      return;
    }
    const series = candleSeriesRef.current;
    const list = candlesRef.current;
    if (!series || list.length === 0) return;

    const bar = latestLiveCandle.candle;
    const last = list[list.length - 1];
    if (bar.time < last.time) return;

    if (bar.time === last.time) {
      list[list.length - 1] = bar;
    } else {
      list.push(bar);
      if (list.length > 650) list.shift();
    }

    series.update({
      time: bar.time as Time,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
    });
    priceLineSeriesRef.current?.update({
      time: bar.time as Time,
      value: bar.close,
    });
    if (volSeriesRef.current) {
      volSeriesRef.current.update({
        time: bar.time as Time,
        value: bar.volume,
        color: bar.close >= bar.open ? 'rgba(0, 214, 143, 0.22)' : 'rgba(255, 77, 90, 0.22)',
      });
    }

    setLiveBarSnapshot(bar);
    setFeedStatus('LIVE');
    setLastUpdated(new Date(latestLiveCandle.serverTimeMs || Date.now()).toISOString());
    requestAnimationFrame(() => {
      renderOverlayRef.current();
      updateCountdownPosRef.current();
    });
  }, [replayActive, latestLiveCandle, symbol, timeframe]);

  // Effect 3: Real-time live tick candle streaming (paused in Replay mode)
  useEffect(() => {
    if (replayActive || !latestTick || latestTick.symbol !== symbol) return;
    const series = candleSeriesRef.current;
    const list = candlesRef.current;
    if (!series || list.length === 0) return;

    const parsedSec = Math.floor(Date.parse(latestTick.timestamp || '') / 1000);
    const safeTickSec = Number.isFinite(parsedSec) ? parsedSec : Math.floor(getSynchronizedNowMs() / 1000);
    const last = list[list.length - 1];
    const price = latestTick.price;
    const tickVol = Number.isFinite(latestTick.volume) ? Number(latestTick.volume) : 0;

    if (safeTickSec < last.time) return;

    const barTiming = getCandleTiming(timeframe, last.time, safeTickSec * 1000, chartSettings.clockFormat12h);
    let activeBar: Candle;
    if (!barTiming.isHistoricalBar && safeTickSec < barTiming.closeSec) {
      activeBar = {
        ...last,
        high: Math.max(last.high, price),
        low: Math.min(last.low, price),
        close: price,
        volume: last.volume + tickVol,
      };
      list[list.length - 1] = activeBar;
      series.update({
        time: activeBar.time as Time,
        open: activeBar.open,
        high: activeBar.high,
        low: activeBar.low,
        close: activeBar.close,
      });
      priceLineSeriesRef.current?.update({
        time: activeBar.time as Time,
        value: activeBar.close,
      });
      if (volSeriesRef.current && tickVol > 0) {
        volSeriesRef.current.update({
          time: activeBar.time as Time,
          value: activeBar.volume,
          color: activeBar.close >= activeBar.open ? 'rgba(0, 214, 143, 0.22)' : 'rgba(255, 77, 90, 0.22)',
        });
      }
    } else {
      const nextOpenTime = Math.max(last.time + 1, barTiming.openSec);
      activeBar = {
        time: nextOpenTime,
        open: last.close,
        high: Math.max(last.close, price),
        low: Math.min(last.close, price),
        close: price,
        volume: tickVol,
      };
      list.push(activeBar);
      series.update({
        time: activeBar.time as Time,
        open: activeBar.open,
        high: activeBar.high,
        low: activeBar.low,
        close: activeBar.close,
      });
      priceLineSeriesRef.current?.update({
        time: activeBar.time as Time,
        value: activeBar.close,
      });
      if (volSeriesRef.current) {
        volSeriesRef.current.update({
          time: activeBar.time as Time,
          value: activeBar.volume,
          color: activeBar.close >= activeBar.open ? 'rgba(0, 214, 143, 0.22)' : 'rgba(255, 77, 90, 0.22)',
        });
      }
    }

    setLiveBarSnapshot(activeBar);
    setQuote((prev) =>
      prev
        ? {
            ...prev,
            price,
            bid: latestTick.bid,
            ask: latestTick.ask,
            change24hPct: latestTick.change24hPct || prev.change24hPct,
            timestamp: latestTick.timestamp,
            source: latestTick.source,
            connectionStatus: 'CONNECTED',
            marketStatus: latestTick.marketStatus || prev.marketStatus,
            latencyMs: latestTick.latencyMs ?? prev.latencyMs,
          }
        : prev
    );
    setDataSource(latestTick.source);
    if (latestTick.marketStatus) setFeedStatus(latestTick.marketStatus);
    if (latestTick.latencyMs !== undefined) setLatencyMs(latestTick.latencyMs);
    setLastUpdated(latestTick.timestamp);
    requestAnimationFrame(() => {
      renderOverlayRef.current();
      updateCountdownPosRef.current();
    });
  }, [replayActive, latestTick, symbol, timeframe, chartSettings.clockFormat12h]);

  const handleZoomByFactor = useCallback(
    (factor: number, cursorClientX?: number) => {
      const chart = chartRef.current;
      if (!chart) return;
      const range = chart.timeScale().getVisibleLogicalRange();
      if (!range) return;
      const span = Math.max(2, range.to - range.from);
      const maxSpan = Math.max(320, candlesRef.current.length + 40);
      const newSpan = Math.max(8, Math.min(maxSpan, span * factor));

      if (zoomAnchor === 'latest') {
        const rightAnchor = range.to;
        chart.timeScale().setVisibleLogicalRange({
          from: rightAnchor - newSpan,
          to: rightAnchor,
        });
        return;
      }

      if (zoomAnchor === 'cursor' && cursorClientX !== undefined && chartContainerRef.current) {
        const rect = chartContainerRef.current.getBoundingClientRect();
        const plotW = Math.max(100, rect.width - 76);
        const ratio = Math.max(0, Math.min(1, (cursorClientX - rect.left) / plotW));
        const anchorLogical = range.from + span * ratio;
        chart.timeScale().setVisibleLogicalRange({
          from: anchorLogical - newSpan * ratio,
          to: anchorLogical + newSpan * (1 - ratio),
        });
        return;
      }

      const center = (range.from + range.to) / 2;
      chart.timeScale().setVisibleLogicalRange({
        from: center - newSpan / 2,
        to: center + newSpan / 2,
      });
    },
    [zoomAnchor]
  );

  const getEffectivePriceRange = useCallback((): { from: number; to: number } | null => {
    const chart = chartRef.current;
    if (!chart) return null;
    const ps = chart.priceScale('right');
    const vr = ps.getVisibleRange();
    if (vr && Number.isFinite(vr.from) && Number.isFinite(vr.to) && vr.to > vr.from) {
      return vr;
    }
    const lr = chart.timeScale().getVisibleLogicalRange();
    const list = candlesRef.current;
    if (list.length === 0) return null;
    const startIdx = Math.max(0, Math.floor(lr?.from ?? Math.max(0, list.length - 80)));
    const endIdx = Math.min(list.length - 1, Math.ceil(lr?.to ?? list.length - 1));
    let minP = Infinity;
    let maxP = -Infinity;
    for (let i = startIdx; i <= endIdx; i++) {
      if (list[i].low < minP) minP = list[i].low;
      if (list[i].high > maxP) maxP = list[i].high;
    }
    if (!Number.isFinite(minP) || !Number.isFinite(maxP) || maxP <= minP) return null;
    const pad = (maxP - minP) * 0.1;
    return { from: minP - pad, to: maxP + pad };
  }, []);

  const handleHorizontalPan = useCallback((direction: 'left' | 'right') => {
    const chart = chartRef.current;
    if (!chart) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    const span = Math.max(10, range.to - range.from);
    const shift = span * 0.25 * (direction === 'left' ? -1 : 1);
    chart.timeScale().setVisibleLogicalRange({
      from: range.from + shift,
      to: range.to + shift,
    });
  }, []);

  const handleVerticalPan = useCallback(
    (direction: 'up' | 'down') => {
      const chart = chartRef.current;
      if (!chart) return;
      const vr = getEffectivePriceRange();
      if (!vr) return;
      const span = vr.to - vr.from;
      const delta = span * 0.14 * (direction === 'up' ? 1 : -1);
      setPriceAutoScale(false);
      const ps = chart.priceScale('right');
      ps.setAutoScale(false);
      ps.setVisibleRange({ from: vr.from + delta, to: vr.to + delta });
    },
    [getEffectivePriceRange]
  );

  const handlePriceScaleZoom = useCallback(
    (factor: number, anchorClientY?: number) => {
      const chart = chartRef.current;
      const series = candleSeriesRef.current;
      if (!chart) return;
      const vr = getEffectivePriceRange();
      if (!vr) return;
      let anchorPrice = (vr.from + vr.to) / 2;
      let anchorRatio = 0.5;
      if (anchorClientY !== undefined && chartContainerRef.current && series) {
        const rect = chartContainerRef.current.getBoundingClientRect();
        const y = anchorClientY - rect.top;
        const p = series.coordinateToPrice(y);
        if (p !== null && Number.isFinite(p) && vr.to > vr.from) {
          anchorPrice = p;
          anchorRatio = Math.max(0.05, Math.min(0.95, (p - vr.from) / (vr.to - vr.from)));
        }
      }
      const span = Math.max(1e-6, vr.to - vr.from);
      const nextSpan = Math.max(1e-6, span * factor);
      const nextFrom = anchorPrice - nextSpan * anchorRatio;
      const nextTo = anchorPrice + nextSpan * (1 - anchorRatio);
      setPriceAutoScale(false);
      const ps = chart.priceScale('right');
      ps.setAutoScale(false);
      ps.setVisibleRange({ from: nextFrom, to: nextTo });
    },
    [getEffectivePriceRange]
  );

  const handleHistoricalNavigation = useCallback(() => {
    const chart = chartRef.current;
    const list = candlesRef.current;
    if (!chart || list.length === 0) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    const span = range ? Math.max(30, range.to - range.from) : 85;
    const currentFrom = range ? range.from : Math.max(0, list.length - span);
    if (currentFrom <= 5) {
      chart.timeScale().setVisibleLogicalRange({ from: 0, to: Math.min(list.length, span) });
    } else {
      const nextFrom = Math.max(0, currentFrom - span * 0.85);
      chart.timeScale().setVisibleLogicalRange({ from: nextFrom, to: nextFrom + span });
    }
  }, []);

  const handleGoToRealTime = useCallback(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.timeScale().scrollToRealTime();
  }, []);

  const handleResetView = useCallback(() => {
    const chart = chartRef.current;
    if (!chart) return;
    setBarSpacing(8);
    setPriceAutoScale(true);
    setPriceScaleMode('normal');
    setInvertPriceScale(false);
    chart.priceScale('right').setAutoScale(true);
    chart.timeScale().applyOptions({ barSpacing: 8 });
    const total = candlesRef.current.length;
    if (total > 85) {
      chart.timeScale().setVisibleLogicalRange({
        from: total - 85,
        to: total + 14,
      });
    } else {
      chart.timeScale().fitContent();
    }
  }, []);

  const handleViewportWheelCapture = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (!mouseWheelZoom) return;
      const container = chartContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const factor = e.deltaY > 0 ? 1.15 : 0.87;

      // Wheel over right price scale -> vertical price scale zoom anchored at hovered price
      if (x >= rect.width - 76 && y < rect.height - 28) {
        e.preventDefault();
        e.stopPropagation();
        handlePriceScaleZoom(factor, e.clientY);
        return;
      }

      // Wheel over bottom time axis -> time scale zoom
      if (y >= rect.height - 28) {
        e.preventDefault();
        e.stopPropagation();
        handleZoomByFactor(factor, e.clientX);
        return;
      }

      // Wheel on main plot area when Zoom Anchor is Center or Latest -> custom anchored zoom
      if (zoomAnchor !== 'cursor') {
        e.preventDefault();
        e.stopPropagation();
        handleZoomByFactor(factor, e.clientX);
      }
    },
    [mouseWheelZoom, zoomAnchor, handlePriceScaleZoom, handleZoomByFactor]
  );

  const handleScreenshot = (format: 'png' | 'jpeg' = 'png') => {
    const chart = chartRef.current;
    const overlay = canvasRef.current;
    setExportMenuOpen(false);
    if (!chart) return;
    try {
      const baseCanvas = chart.takeScreenshot();
      const out = document.createElement('canvas');
      out.width = baseCanvas.width;
      out.height = baseCanvas.height;
      const ctx = out.getContext('2d');
      if (!ctx) return;
      if (format === 'jpeg') {
        ctx.fillStyle = chartTheme.chartBg;
        ctx.fillRect(0, 0, out.width, out.height);
      }
      ctx.drawImage(baseCanvas, 0, 0);
      if (overlay && overlay.width > 0 && overlay.height > 0) {
        ctx.drawImage(overlay, 0, 0, out.width, out.height);
      }
      // Subtle top-left pair caption
      ctx.fillStyle = 'rgba(245, 215, 110, 0.85)';
      ctx.font = '600 12px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`AH TRADING · ${symbol} (${timeframe})`, 14, 22);

      // Required bottom-center clean soft-grey watermark ONLY on downloaded screenshot
      ctx.save();
      ctx.fillStyle = 'rgba(180, 180, 180, 0.48)';
      ctx.font = '500 12px "DM Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('ahsan hayat', out.width / 2, out.height - 14);
      ctx.restore();

      const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
      const ext = format === 'jpeg' ? 'jpg' : 'png';
      const link = document.createElement('a');
      link.download = `AH-TRADING-${symbol}-${timeframe}-${Date.now()}.${ext}`;
      link.href = out.toDataURL(mime, 0.94);
      link.click();
    } catch {
      // Ignore screenshot canvas failure
    }
  };

  // Drag-move, Ctrl+Drag Clone, Alt+Drag Price-Lock, Shift+Drag Marquee & 4-corner Resizing in Cursor Mode
  const handleViewportMouseDownCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isCursorDrawTool(drawTool)) return;
    const canvas = canvasRef.current;
    const series = candleSeriesRef.current;
    if (!canvas || !series) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const hit = hitTestDrawings({
      x,
      y,
      drawings: combinedDrawings,
      selectedDrawingId,
      selectedDrawingIds,
      layers,
      hideAllDrawings,
      canvasWidth: rect.width,
      coordForTime,
      series,
      candles: candlesRef.current,
    });
    if (!hit) {
      if (e.button === 0 && e.shiftKey) {
        e.stopPropagation();
        e.preventDefault();
        marqueeStartRef.current = { x, y, additive: e.ctrlKey || e.metaKey };
        setMarqueeBox({ x1: x, y1: y, x2: x, y2: y });
        setChartNavigationEnabled(false);
        return;
      }
      if (!e.ctrlKey && !e.metaKey) {
        if (selectedDrawingId) setSelectedDrawingId(null);
        if (selectedDrawingIds.length > 0) setSelectedDrawingIds([]);
      }
      return;
    }

    const ptHit = canvasEventToPoint(e.clientX, e.clientY, false);
    const target = combinedDrawings.find((d) => d.id === hit.id);
    if (!ptHit || !target) return;

    e.stopPropagation();
    e.preventDefault();
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      setSelectedDrawingIds((prev) => {
        const base = prev.length > 0 ? prev : selectedDrawingId ? [selectedDrawingId] : [];
        const exists = base.includes(hit.id);
        const next = exists ? base.filter((id) => id !== hit.id) : [...base, hit.id];
        setSelectedDrawingId(next[next.length - 1] ?? null);
        return next;
      });
    } else {
      setSelectedDrawingId(hit.id);
      setSelectedDrawingIds([hit.id]);
    }
    if (target.locked) return;

    dragStateRef.current = {
      id: hit.id,
      isAi: Boolean(target.isAiGenerated),
      mode: hit.mode,
      pointIndex: hit.pointIndex,
      corner: hit.corner,
      startPt: ptHit.pt,
      startScreenX: x,
      startScreenY: y,
      origPoints: target.points.map((p) => ({ ...p })),
      origTp1: target.tp1,
      origTp2: target.tp2,
      origTp3: target.tp3,
      preDragManualSnapshot: target.isAiGenerated
        ? undefined
        : manualDrawings.map((d) => ({ ...d, points: d.points.map((p) => ({ ...p })) })),
      ctrlClonePending: Boolean(e.ctrlKey || e.metaKey),
      ctrlCloned: false,
    };
    setIsDraggingDrawing(true);
    setChartNavigationEnabled(false);
  };

  const handleViewportMouseMoveCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isCursorDrawTool(drawTool)) return;
    if (marqueeStartRef.current) {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      e.stopPropagation();
      e.preventDefault();
      setMarqueeBox({
        x1: marqueeStartRef.current.x,
        y1: marqueeStartRef.current.y,
        x2: mx,
        y2: my,
      });
      return;
    }

    const drag = dragStateRef.current;
    if (drag) {
      const canvas = canvasRef.current;
      const rect = canvas?.getBoundingClientRect();
      const curX = rect ? e.clientX - rect.left : drag.startScreenX;
      const curY = rect ? e.clientY - rect.top : drag.startScreenY;

      // Ctrl + Drag clones the drawing on drag start once mouse moves >= 5px
      if (drag.ctrlClonePending && !drag.ctrlCloned && Math.hypot(curX - drag.startScreenX, curY - drag.startScreenY) >= 5) {
        const src = combinedDrawings.find((d) => d.id === drag.id);
        if (src) {
          const cloneObj = cloneSingleDrawingObject(src, 0, 0);
          drag.preDragManualSnapshot = manualDrawings.map((d) => ({
            ...d,
            points: d.points.map((p) => ({ ...p })),
          }));
          drag.id = cloneObj.id;
          drag.isAi = false;
          drag.ctrlCloned = true;
          drag.ctrlClonePending = false;
          setManualDrawings((prev) => [...prev, cloneObj]);
          setSelectedDrawingId(cloneObj.id);
          setSelectedDrawingIds([cloneObj.id]);
        }
      }

      const ptHit = canvasEventToPoint(e.clientX, e.clientY, magnetMode);
      if (!ptHit) return;
      e.stopPropagation();
      e.preventDefault();
      const altLockPrice = e.altKey;

      const applyTransform = (d: ChartDrawing): ChartDrawing => {
        if (d.id !== drag.id) return d;
        const isRR =
          d.type === 'long_pos' ||
          d.type === 'short_pos' ||
          d.type === 'rr_tool' ||
          d.type === 'entry_sl_tp';

        if (drag.mode === 'rect_corner' && drag.corner && drag.origPoints.length === 2) {
          const tMin = Math.min(drag.origPoints[0].time, drag.origPoints[1].time);
          const tMax = Math.max(drag.origPoints[0].time, drag.origPoints[1].time);
          const pMin = Math.min(drag.origPoints[0].price, drag.origPoints[1].price);
          const pMax = Math.max(drag.origPoints[0].price, drag.origPoints[1].price);
          let nt1 = tMin;
          let nt2 = tMax;
          let np1 = pMax;
          let np2 = pMin;
          if (drag.corner === 'tl') {
            nt1 = ptHit.pt.time;
            np1 = altLockPrice ? pMax : ptHit.pt.price;
          } else if (drag.corner === 'tr') {
            nt2 = ptHit.pt.time;
            np1 = altLockPrice ? pMax : ptHit.pt.price;
          } else if (drag.corner === 'bl') {
            nt1 = ptHit.pt.time;
            np2 = altLockPrice ? pMin : ptHit.pt.price;
          } else if (drag.corner === 'br') {
            nt2 = ptHit.pt.time;
            np2 = altLockPrice ? pMin : ptHit.pt.price;
          }
          const stepSec = getNominalCandleStepSec(candlesRef.current, timeframe);
          return normalizeChartDrawing(
            {
              ...d,
              extendRight: drag.corner === 'tr' || drag.corner === 'br' ? false : d.extendRight,
              points: [
                { time: nt1, price: Number(np1.toFixed(decimals)) },
                { time: nt2, price: Number(np2.toFixed(decimals)) },
              ],
              startTime: nt1,
              endTime: nt2,
              startPrice: Number(np1.toFixed(decimals)),
              endPrice: Number(np2.toFixed(decimals)),
            },
            { symbol, timeframe, stepSec }
          );
        }

        if (drag.mode === 'rr_width' && isRR && drag.origPoints.length >= 2) {
          const list = candlesRef.current;
          const stepSec = getNominalCandleStepSec(list, timeframe);
          const baseEntry = drag.origPoints[0];
          const clampedEndT = Math.max(baseEntry.time + stepSec * 2, ptHit.pt.time);
          const baseTpPrice =
            drag.origPoints[2]?.price ??
            (d.side === 'SHORT' || d.type === 'short_pos'
              ? baseEntry.price - Math.abs(baseEntry.price - drag.origPoints[1].price) * 2
              : baseEntry.price + Math.abs(baseEntry.price - drag.origPoints[1].price) * 2);
          return normalizeChartDrawing(
            {
              ...d,
              points: [baseEntry, drag.origPoints[1], { time: clampedEndT, price: baseTpPrice }],
              startTime: baseEntry.time,
              endTime: clampedEndT,
              startPrice: baseEntry.price,
              endPrice: baseTpPrice,
            },
            { symbol, timeframe, stepSec }
          );
        }

        if (drag.mode === 'point' && drag.pointIndex !== undefined) {
          const stepSec = getNominalCandleStepSec(candlesRef.current, timeframe);
          if (d.type === 'tp_tool' && drag.origPoints.length >= 2) {
            const p0 = { ...drag.origPoints[0] };
            const p1 = { ...drag.origPoints[1] };
            if (drag.pointIndex === 0) {
              return normalizeChartDrawing(
                { ...d, points: [ptHit.pt, p1], startTime: ptHit.pt.time, endTime: p1.time, startPrice: ptHit.pt.price, endPrice: p1.price },
                { symbol, timeframe, stepSec }
              );
            }
            const nextTp3 = Number(ptHit.pt.price.toFixed(decimals));
            const entryP = p0.price;
            const totalD = Math.abs(nextTp3 - entryP);
            const dir = nextTp3 >= entryP ? 1 : -1;
            const endT = Math.max(p0.time + stepSec * 2, ptHit.pt.time);
            return normalizeChartDrawing(
              {
                ...d,
                side: dir > 0 ? 'LONG' : 'SHORT',
                tp1: Number((entryP + dir * totalD * 0.4).toFixed(decimals)),
                tp2: Number((entryP + dir * totalD * 0.7).toFixed(decimals)),
                tp3: nextTp3,
                points: [p0, { time: endT, price: nextTp3 }],
                startTime: p0.time,
                endTime: endT,
                startPrice: p0.price,
                endPrice: nextTp3,
              },
              { symbol, timeframe, stepSec }
            );
          }
          if (isRR && drag.origPoints.length >= 2) {
            const p0 = { ...drag.origPoints[0] };
            const p1 = { ...drag.origPoints[1] };
            const p2 = drag.origPoints[2] ? { ...drag.origPoints[2] } : { time: p0.time + stepSec * 14, price: d.tp3 ?? p0.price };
            if (drag.pointIndex === 0) {
              const spanT = Math.max(stepSec * 2, (d.endTime ?? p2.time) - p0.time);
              const nextEndT = ptHit.pt.time + spanT;
              return normalizeChartDrawing(
                {
                  ...d,
                  points: [ptHit.pt, { time: ptHit.pt.time, price: p1.price }, { time: nextEndT, price: p2.price }],
                  startTime: ptHit.pt.time,
                  endTime: nextEndT,
                  startPrice: ptHit.pt.price,
                  endPrice: p2.price,
                },
                { symbol, timeframe, stepSec }
              );
            }
            if (drag.pointIndex === 1) {
              return normalizeChartDrawing(
                {
                  ...d,
                  points: [p0, { time: p0.time, price: ptHit.pt.price }, p2],
                  startTime: p0.time,
                  endTime: p2.time,
                },
                { symbol, timeframe, stepSec }
              );
            }
            if (drag.pointIndex === 2) {
              const clampedEndT = Math.max(p0.time + stepSec * 2, ptHit.pt.time);
              const nextTp3 = Number(ptHit.pt.price.toFixed(decimals));
              const sign = (d.side === 'SHORT' || d.type === 'short_pos') ? -1 : 1;
              const rew = Math.abs(nextTp3 - p0.price);
              return normalizeChartDrawing(
                {
                  ...d,
                  points: [p0, p1, { time: clampedEndT, price: nextTp3 }],
                  startTime: p0.time,
                  endTime: clampedEndT,
                  startPrice: p0.price,
                  endPrice: nextTp3,
                  tp1: Number((p0.price + sign * rew * 0.4).toFixed(decimals)),
                  tp2: Number((p0.price + sign * rew * 0.7).toFixed(decimals)),
                  tp3: nextTp3,
                },
                { symbol, timeframe, stepSec }
              );
            }
          }
          let targetPt = ptHit.pt;
          if (e.shiftKey && drag.origPoints.length >= 2) {
            const anchorIdx = drag.pointIndex === 0 ? 1 : drag.pointIndex - 1;
            const shifted = canvasEventToPoint(e.clientX, e.clientY, false, drag.origPoints[anchorIdx]);
            if (shifted) targetPt = shifted.pt;
          } else if (altLockPrice) {
            targetPt = { time: ptHit.pt.time, price: drag.origPoints[drag.pointIndex].price };
          }
          const nextPts = drag.origPoints.map((p, idx) =>
            idx === drag.pointIndex ? targetPt : p
          );
          return normalizeChartDrawing(
            { ...d, points: nextPts, startTime: undefined, endTime: undefined, startPrice: undefined, endPrice: undefined },
            { symbol, timeframe, stepSec }
          );
        }

        const stepSec = getNominalCandleStepSec(candlesRef.current, timeframe);
        const dt = ptHit.pt.time - drag.startPt.time;
        const dp = altLockPrice ? 0 : ptHit.pt.price - drag.startPt.price;
        const nextPts = drag.origPoints.map((p) => ({
          time: Math.round(p.time + dt),
          price: Number((p.price + dp).toFixed(decimals)),
        }));
        return normalizeChartDrawing(
          {
            ...d,
            points: nextPts,
            startTime: undefined,
            endTime: undefined,
            startPrice: undefined,
            endPrice: undefined,
            ...(drag.origTp1 !== undefined ? { tp1: Number((drag.origTp1 + dp).toFixed(decimals)) } : {}),
            ...(drag.origTp2 !== undefined ? { tp2: Number((drag.origTp2 + dp).toFixed(decimals)) } : {}),
            ...(drag.origTp3 !== undefined ? { tp3: Number((drag.origTp3 + dp).toFixed(decimals)) } : {}),
          },
          { symbol, timeframe, stepSec }
        );
      };

      if (drag.isAi) {
        if (crossTfAiTradeDrawing && crossTfAiTradeDrawing.id === drag.id) {
          mutateCrossTfAiDrawing(drag.id, applyTransform);
        } else {
          setAiDrawings((prev) => prev.map(applyTransform));
        }
      } else {
        setManualDrawings((prev) => prev.map(applyTransform));
      }
      return;
    }

    const canvas = canvasRef.current;
    const series = candleSeriesRef.current;
    if (!canvas || !series) return;
    const rect = canvas.getBoundingClientRect();
    const hit = hitTestDrawings({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      drawings: combinedDrawings,
      selectedDrawingId,
      selectedDrawingIds,
      layers,
      hideAllDrawings,
      canvasWidth: rect.width,
      coordForTime,
      series,
      candles: candlesRef.current,
    });
    setHoveredDrawingId(hit ? hit.id : null);
  };

  const finishDrawingDrag = useCallback(() => {
    if (marqueeStartRef.current) {
      const mStart = marqueeStartRef.current;
      marqueeStartRef.current = null;
      const box = marqueeBox;
      setMarqueeBox(null);
      setChartNavigationEnabled(true);
      const canvas = canvasRef.current;
      const series = candleSeriesRef.current;
      if (box && canvas && series && Math.hypot(box.x2 - box.x1, box.y2 - box.y1) >= 8) {
        const rectWidth = canvas.getBoundingClientRect().width;
        const matched = findDrawingsInScreenRect({
          rect: {
            minX: Math.min(box.x1, box.x2),
            minY: Math.min(box.y1, box.y2),
            maxX: Math.max(box.x1, box.x2),
            maxY: Math.max(box.y1, box.y2),
          },
          drawings: combinedDrawings,
          layers,
          hideAllDrawings,
          canvasWidth: rectWidth,
          coordForTime,
          series,
          candles: candlesRef.current,
        });
        if (mStart.additive) {
          setSelectedDrawingIds((prev) => {
            const next = Array.from(new Set([...prev, ...matched]));
            setSelectedDrawingId(next[next.length - 1] ?? null);
            return next;
          });
        } else {
          setSelectedDrawingIds(matched);
          setSelectedDrawingId(matched[matched.length - 1] ?? null);
        }
      }
      return;
    }

    const drag = dragStateRef.current;
    if (drag) {
      if (!drag.isAi && drag.preDragManualSnapshot) {
        const before = drag.preDragManualSnapshot.find((d) => d.id === drag.id);
        const after = manualDrawings.find((d) => d.id === drag.id);
        const changed =
          drag.ctrlCloned ||
          (before && after && JSON.stringify(before.points) !== JSON.stringify(after.points));
        if (changed) {
          setUndoStack((u) => [...u.slice(-29), drag.preDragManualSnapshot!]);
          setRedoStack([]);
        }
      }
      dragStateRef.current = null;
      setIsDraggingDrawing(false);
      setChartNavigationEnabled(true);
    }
  }, [
    marqueeBox,
    setChartNavigationEnabled,
    combinedDrawings,
    layers,
    hideAllDrawings,
    coordForTime,
    manualDrawings,
  ]);

  useEffect(() => {
    window.addEventListener('mouseup', finishDrawingDrag);
    window.addEventListener('blur', finishDrawingDrag);
    return () => {
      window.removeEventListener('mouseup', finishDrawingDrag);
      window.removeEventListener('blur', finishDrawingDrag);
    };
  }, [finishDrawingDrag]);

  const handleViewportDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const canvas = canvasRef.current;
    const series = candleSeriesRef.current;
    if (!canvas || !series) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Double-click right price scale -> reset price auto-scale
    if (x >= rect.width - 76) {
      setPriceAutoScale(true);
      chartRef.current?.priceScale('right').setAutoScale(true);
      return;
    }

    // Double-click bottom time axis -> reset horizontal time view & bar spacing
    if (y >= rect.height - 28) {
      handleResetView();
      return;
    }

    if (!isCursorDrawTool(drawTool)) return;
    const hit = hitTestDrawings({
      x,
      y,
      drawings: combinedDrawings,
      selectedDrawingId,
      selectedDrawingIds,
      layers,
      hideAllDrawings,
      canvasWidth: rect.width,
      coordForTime,
      series,
      candles: candlesRef.current,
    });
    if (!hit) return;
    const target = combinedDrawings.find((d) => d.id === hit.id);
    if (!target) return;
    setSelectedDrawingId(target.id);
    setSelectedDrawingIds((prev) => (prev.includes(target.id) ? prev : [target.id]));
    if (
      target.type === 'long_pos' ||
      target.type === 'short_pos' ||
      target.type === 'rr_tool' ||
      target.type === 'entry_sl_tp'
    ) {
      openRREditorForDrawing(target);
    } else if (target.type === 'sl_tool') {
      openSLEditorForDrawing(target);
    } else if (target.type === 'tp_tool') {
      openTPEditorForDrawing(target);
    } else if (
      target.type === 'text' ||
      target.type === 'anchored_text' ||
      target.type === 'note' ||
      target.type === 'callout' ||
      target.type === 'price_note' ||
      target.type === 'signpost' ||
      target.type === 'price_label' ||
      target.type === 'arrow_marker'
    ) {
      openTextEditorForDrawing(target, x, y);
    } else {
      openPropertiesPanelWithUndo();
    }
  };

  const handleViewportContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const container = chartContainerRef.current;
    const canvas = canvasRef.current;
    const series = candleSeriesRef.current;
    if (!container || !canvas || !series) return;
    const cRect = container.getBoundingClientRect();
    const x = e.clientX - cRect.left;
    const y = e.clientY - cRect.top;
    const hit = hitTestDrawings({
      x,
      y,
      drawings: combinedDrawings,
      selectedDrawingId,
      selectedDrawingIds,
      layers,
      hideAllDrawings,
      canvasWidth: cRect.width,
      coordForTime,
      series,
      candles: candlesRef.current,
    });
    if (hit) {
      setSelectedDrawingId(hit.id);
      setSelectedDrawingIds((prev) => (prev.includes(hit.id) ? prev : [hit.id]));
    }
    setContextMenu({
      x: Math.min(x, Math.max(20, cRect.width - 210)),
      y: Math.min(y, Math.max(20, cRect.height - 380)),
      drawingId: hit ? hit.id : null,
      screenPt: { x, y },
    });
  };

  const finishCreatedDrawing = useCallback(
    (newDrawing: ChartDrawing) => {
      const stepSec = getNominalCandleStepSec(candlesRef.current, timeframe);
      const defaultsStyle = buildDrawingInitialStyle(newDrawing.type, drawColor);
      const enriched = normalizeChartDrawing(
        {
          ...defaultsStyle,
          ...newDrawing,
          color: newDrawing.color && newDrawing.color !== '#D4AF37' ? newDrawing.color : defaultsStyle.color || newDrawing.color,
          symbol: newDrawing.symbol || symbol,
          timeframe: newDrawing.timeframe || timeframe,
          createdAt: newDrawing.createdAt || new Date().toISOString(),
          zIndex: manualDrawings.length + 1,
          structureState:
            newDrawing.structureState || (isIctOrSmcToolType(newDrawing.type) ? 'CONFIRMED' : undefined),
        },
        { symbol, timeframe, stepSec }
      );
      commitManualDrawings((prev) => [...prev, enriched]);
      setSelectedDrawingId(enriched.id);
      setSelectedDrawingIds([enriched.id]);
      setDraftPoints([]);
      setHoverPoint(null);
      if (!stayInDrawing) {
        setDrawTool('cursor');
      }
    },
    [commitManualDrawings, stayInDrawing, symbol, timeframe, drawColor, manualDrawings.length]
  );

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (contextMenu) setContextMenu(null);
    if (isCursorDrawTool(drawTool)) return;
    const hit = canvasEventToPoint(e.clientX, e.clientY);
    if (!hit) return;

    if (drawTool === 'brush' || drawTool === 'highlighter') {
      setIsBrushing(true);
      setBrushPoints([hit.pt]);
      return;
    }

    if (DRAG_CREATE_TOOLS.has(drawTool) && draftPoints.length === 0) {
      dragCreateStartRef.current = { pt: hit.pt, x: hit.x, y: hit.y };
      dragCreateJustClickedRef.current = false;
      setDraftPoints([hit.pt]);
      setHoverPoint(hit.pt);
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (isCursorDrawTool(drawTool)) return;
    const originForAngle = e.shiftKey && draftPoints.length >= 1 ? draftPoints[draftPoints.length - 1] : null;
    const hit = canvasEventToPoint(e.clientX, e.clientY, !originForAngle, originForAngle);
    if (!hit) return;
    if ((drawTool === 'brush' || drawTool === 'highlighter') && isBrushing) {
      setBrushPoints((prev) => [...prev, hit.pt]);
    } else if (draftPoints.length > 0) {
      setHoverPoint(hit.pt);
    }
  };

  const resolveToolColorAndLabel = useCallback(
    (toolType: ChartDrawing['type']): { color: string; label?: string } => {
      if (toolType === 'sl_tool') return { color: '#FF4D5A', label: 'Stop Loss' };
      if (toolType === 'tp_tool') return { color: '#00D68F', label: 'Take Profit' };
      if (toolType === 'ict_bull_ob' || toolType === 'smc_demand' || toolType === 'ict_ssl' || toolType === 'ict_eql' || toolType === 'ict_pdl' || toolType === 'ict_pwl') {
        return { color: drawColor === '#D4AF37' ? '#00D68F' : drawColor, label: getDefaultDrawingLabel(toolType) };
      }
      if (toolType === 'ict_bear_ob' || toolType === 'smc_supply' || toolType === 'ict_bsl' || toolType === 'ict_eqh' || toolType === 'ict_pdh' || toolType === 'ict_pwh') {
        return { color: drawColor === '#D4AF37' ? '#FF4D5A' : drawColor, label: getDefaultDrawingLabel(toolType) };
      }
      if (isIctOrSmcToolType(toolType) || toolType === 'sr_zone') {
        return { color: drawColor, label: getDefaultDrawingLabel(toolType) };
      }
      return { color: drawColor };
    },
    [drawColor]
  );

  const handleCanvasMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if ((drawTool === 'brush' || drawTool === 'highlighter') && isBrushing) {
      if (brushPoints.length > 1) {
        finishCreatedDrawing({
          id: crypto.randomUUID(),
          type: drawTool,
          points: brushPoints,
          color: drawColor,
          thickness: drawTool === 'highlighter' ? 12 : 1.5,
        });
      }
      setIsBrushing(false);
      setBrushPoints([]);
      return;
    }

    if (DRAG_CREATE_TOOLS.has(drawTool) && dragCreateStartRef.current) {
      const start = dragCreateStartRef.current;
      dragCreateStartRef.current = null;
      const originForAngle = e.shiftKey ? start.pt : null;
      const hit = canvasEventToPoint(e.clientX, e.clientY, !originForAngle, originForAngle);
      if (hit && Math.hypot(hit.x - start.x, hit.y - start.y) >= 14) {
        const meta = resolveToolColorAndLabel(drawTool as ChartDrawing['type']);
        if (drawTool === 'tp_tool') {
          const entryP = start.pt.price;
          const tp3P = hit.pt.price;
          const side: 'LONG' | 'SHORT' = tp3P >= entryP ? 'LONG' : 'SHORT';
          const dir = side === 'LONG' ? 1 : -1;
          const totalD = Math.abs(tp3P - entryP);
          finishCreatedDrawing({
            id: crypto.randomUUID(),
            type: 'tp_tool',
            side,
            points: [start.pt, hit.pt],
            tp1: Number((entryP + dir * totalD * 0.4).toFixed(decimals)),
            tp2: Number((entryP + dir * totalD * 0.7).toFixed(decimals)),
            tp3: Number(tp3P.toFixed(decimals)),
            color: meta.color,
            label: meta.label,
            thickness: 1.5,
            fillOpacity: 0.13,
          });
        } else {
          finishCreatedDrawing({
            id: crypto.randomUUID(),
            type: drawTool as ChartDrawing['type'],
            points: [start.pt, hit.pt],
            color: meta.color,
            label: meta.label,
            thickness: 1.5,
            fillOpacity: 0.14,
          });
        }
      } else {
        dragCreateJustClickedRef.current = true;
      }
    }
  };

  const handleCanvasDoubleClick = () => {
    if ((drawTool === 'path' || drawTool === 'polyline') && draftPoints.length >= 2) {
      finishCreatedDrawing({
        id: crypto.randomUUID(),
        type: drawTool,
        points: draftPoints,
        color: drawColor,
        thickness: 1.5,
      });
    }
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (isCursorDrawTool(drawTool) || drawTool === 'brush' || drawTool === 'highlighter') return;
    const originForAngle = e.shiftKey && draftPoints.length >= 1 ? draftPoints[draftPoints.length - 1] : null;
    const hit = canvasEventToPoint(e.clientX, e.clientY, !originForAngle, originForAngle);
    if (!hit) return;

    if (
      drawTool === 'icon_arrow' ||
      drawTool === 'icon_shape' ||
      drawTool === 'icon_emoji' ||
      drawTool === 'icon_sticker'
    ) {
      finishCreatedDrawing({
        id: crypto.randomUUID(),
        type: drawTool,
        points: [hit.pt],
        color: drawColor,
        iconSymbol: selectedIconGlyph,
        label: selectedIconGlyph,
      });
      return;
    }

    if (
      drawTool === 'text' ||
      drawTool === 'anchored_text' ||
      drawTool === 'note' ||
      drawTool === 'price_note' ||
      drawTool === 'signpost' ||
      drawTool === 'price_label' ||
      drawTool === 'arrow_marker'
    ) {
      if (drawTool === 'price_label') {
        finishCreatedDrawing({
          id: crypto.randomUUID(),
          type: 'price_label',
          points: [hit.pt],
          color: drawColor,
          label: 'Level',
        });
        return;
      }
      setTextModal({ point: hit.pt, x: hit.x, y: hit.y, toolType: drawTool });
      setTextDraft('');
      return;
    }

    if (drawTool === 'callout') {
      const nextPts = [...draftPoints, hit.pt];
      if (nextPts.length < 2) {
        setDraftPoints(nextPts);
      } else {
        setTextModal({ point: nextPts[0], points: nextPts, x: hit.x, y: hit.y, toolType: 'callout' });
        setTextDraft('');
        setDraftPoints([]);
        setHoverPoint(null);
      }
      return;
    }

    // Independent Stop Loss Tool (1-click placement)
    if (drawTool === 'sl_tool') {
      const list = candlesRef.current;
      const latestClose = list.length > 0 ? list[list.length - 1].close : hit.pt.price;
      const side: 'LONG' | 'SHORT' = hit.pt.price <= latestClose ? 'LONG' : 'SHORT';
      finishCreatedDrawing({
        id: crypto.randomUUID(),
        type: 'sl_tool',
        side,
        slEntryPrice: Number(latestClose.toFixed(decimals)),
        points: [hit.pt],
        color: '#FF4D5A',
        label: 'Stop Loss',
        thickness: 1.8,
        lineStyle: 'solid',
      });
      return;
    }

    if (isSmcMarkerToolType(drawTool as ChartDrawing['type'])) {
      const meta = resolveToolColorAndLabel(drawTool as ChartDrawing['type']);
      finishCreatedDrawing({
        id: crypto.randomUUID(),
        type: drawTool as ChartDrawing['type'],
        points: [hit.pt],
        color: meta.color,
        label: meta.label,
        thickness: 1.5,
        structureState: 'CONFIRMED',
      });
      return;
    }

    if (
      isHorizontalLineToolType(drawTool as ChartDrawing['type']) ||
      drawTool === 'horizontal_ray' ||
      drawTool === 'vertical' ||
      drawTool === 'cross_line'
    ) {
      const meta = resolveToolColorAndLabel(drawTool as ChartDrawing['type']);
      finishCreatedDrawing({
        id: crypto.randomUUID(),
        type: drawTool as ChartDrawing['type'],
        points: [hit.pt],
        color: meta.color,
        label: meta.label,
        thickness: 1.5,
        lineStyle: drawTool === 'horizontal_ray' ? 'solid' : 'dashed',
        structureState: isIctOrSmcToolType(drawTool as ChartDrawing['type']) ? 'CONFIRMED' : undefined,
      });
      return;
    }

    // If click-drag already finished this shape on mouseup, skip duplicate click
    if (DRAG_CREATE_TOOLS.has(drawTool)) {
      if (draftPoints.length === 0) return;
      if (dragCreateJustClickedRef.current) {
        dragCreateJustClickedRef.current = false;
        if (drawTool === 'tp_tool') {
          const list = candlesRef.current;
          const atrEst = computeAtrFromCandles(list, 14);
          const stepSec = getNominalCandleStepSec(list, timeframe);
          const latestClose = list.length > 0 ? list[list.length - 1].close : hit.pt.price;
          const isShort = hit.pt.price < latestClose;
          const dist = Math.max(Math.pow(10, -decimals) * 10, atrEst > 0 ? atrEst * 2 : hit.pt.price * 0.006);
          const entryP = hit.pt.price;
          const dir = isShort ? -1 : 1;
          const tp3P = Number((entryP + dir * dist).toFixed(decimals));
          finishCreatedDrawing({
            id: crypto.randomUUID(),
            type: 'tp_tool',
            side: isShort ? 'SHORT' : 'LONG',
            points: [hit.pt, { time: hit.pt.time + stepSec * 12, price: tp3P }],
            tp1: Number((entryP + dir * dist * 0.4).toFixed(decimals)),
            tp2: Number((entryP + dir * dist * 0.7).toFixed(decimals)),
            tp3: tp3P,
            color: '#00D68F',
            label: 'Take Profit',
            thickness: 1.5,
            fillOpacity: 0.13,
          });
          return;
        }
        // Keep first corner in draftPoints so user can click a second corner!
        return;
      }
    }

    if (drawTool === 'path' || drawTool === 'polyline') {
      setDraftPoints((prev) => [...prev, hit.pt]);
      return;
    }

    // Single-click ATR-scaled 1:2 TradingView-grade R:R placement for Long Position / Short Position / R:R Tool
    if (drawTool === 'long_pos' || drawTool === 'short_pos' || drawTool === 'rr_tool') {
      const isShort = drawTool === 'short_pos';
      const list = candlesRef.current;
      const atrEst = computeAtrFromCandles(list, 14);
      const riskDist = Math.max(
        Math.pow(10, -decimals) * 5,
        atrEst > 0 ? atrEst * 1.1 : hit.pt.price * 0.004
      );
      const stepSec = getNominalCandleStepSec(list, timeframe);
      const slPrice = Number((isShort ? hit.pt.price + riskDist : hit.pt.price - riskDist).toFixed(decimals));
      const tpPrice = Number((isShort ? hit.pt.price - riskDist * 2 : hit.pt.price + riskDist * 2).toFixed(decimals));
      const dir = isShort ? -1 : 1;
      const rew = Math.abs(tpPrice - hit.pt.price);
      finishCreatedDrawing({
        id: crypto.randomUUID(),
        type: drawTool,
        side: isShort ? 'SHORT' : 'LONG',
        accountBalance: loadUserAccountBalance(),
        riskPct: 1,
        points: [
          hit.pt,
          { time: hit.pt.time, price: slPrice },
          { time: hit.pt.time + stepSec * 14, price: tpPrice },
        ],
        tp1: Number((hit.pt.price + dir * rew * 0.4).toFixed(decimals)),
        tp2: Number((hit.pt.price + dir * rew * 0.7).toFixed(decimals)),
        tp3: tpPrice,
        color: isShort ? '#FF4D5A' : '#00D68F',
        thickness: 1.5,
        fillOpacity: 0.16,
      });
      return;
    }

    const neededPoints =
      drawTool === 'elliott_impulse'
        ? 6
        : drawTool === 'xabcd_pattern' || drawTool === 'head_and_shoulders'
        ? 5
        : drawTool === 'abcd_pattern' || drawTool === 'elliott_correction'
        ? 4
        : drawTool === 'channel' ||
          drawTool === 'fib_channel' ||
          drawTool === 'flat_top_bottom' ||
          drawTool === 'disjoint_channel' ||
          drawTool === 'pitchfork' ||
          drawTool === 'schiff_pitchfork' ||
          drawTool === 'modified_schiff_pitchfork' ||
          drawTool === 'inside_pitchfork' ||
          drawTool === 'fib_extension' ||
          drawTool === 'fib_trend_extension' ||
          drawTool === 'rotated_rectangle' ||
          drawTool === 'triangle' ||
          drawTool === 'entry_sl_tp'
        ? 3
        : 2;

    const nextPts = [...draftPoints, hit.pt];
    if (nextPts.length < neededPoints) {
      setDraftPoints(nextPts);
    } else {
      const meta = resolveToolColorAndLabel(drawTool as ChartDrawing['type']);
      if (drawTool === 'tp_tool') {
        const entryP = nextPts[0].price;
        const tp3P = nextPts[1].price;
        const side: 'LONG' | 'SHORT' = tp3P >= entryP ? 'LONG' : 'SHORT';
        const dir = side === 'LONG' ? 1 : -1;
        const totalD = Math.abs(tp3P - entryP);
        finishCreatedDrawing({
          id: crypto.randomUUID(),
          type: 'tp_tool',
          side,
          points: nextPts,
          tp1: Number((entryP + dir * totalD * 0.4).toFixed(decimals)),
          tp2: Number((entryP + dir * totalD * 0.7).toFixed(decimals)),
          tp3: Number(tp3P.toFixed(decimals)),
          color: meta.color,
          label: meta.label,
          thickness: 1.5,
          fillOpacity: 0.13,
        });
      } else {
        finishCreatedDrawing({
          id: crypto.randomUUID(),
          type: drawTool as ChartDrawing['type'],
          points: nextPts,
          color: meta.color,
          label: meta.label,
          thickness: 1.5,
          fillOpacity: 0.14,
          structureState: isIctOrSmcToolType(drawTool as ChartDrawing['type']) ? 'CONFIRMED' : undefined,
        });
      }
    }
  };

  const handleTextConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    const label = textDraft.replace(/\r\n/g, '\n').trim();
    if (textModal && label) {
      if (textModal.editingId) {
        const editId = textModal.editingId;
        const stepSec = getNominalCandleStepSec(candlesRef.current, timeframe);
        const isManual = manualDrawings.some((d) => d.id === editId);
        if (isManual) {
          commitManualDrawings((prev) =>
            prev.map((d) =>
              d.id === editId
                ? normalizeChartDrawing({ ...d, label }, { symbol, timeframe, stepSec })
                : d
            )
          );
        } else {
          updateDrawingById(editId, { label });
        }
      } else {
        finishCreatedDrawing({
          id: crypto.randomUUID(),
          type: textModal.toolType,
          points: textModal.points && textModal.points.length >= 2 ? textModal.points : [textModal.point],
          color: drawColor,
          label,
        });
      }
    }
    setTextModal(null);
    setTextDraft('');
  };

  const toggleFullscreen = async () => {
    const el = wrapperRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      await el.requestFullscreen().catch(() => undefined);
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen().catch(() => undefined);
      setIsFullscreen(false);
    }
  };

  const handleSaveLayout = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = layoutName.trim();
    if (!name) return;
    try {
      const res = await apiFetch<{ layout: ChartLayout }>('/api/layouts', {
        method: 'POST',
        body: JSON.stringify({
          name,
          symbol,
          timeframe,
          indicators,
          drawings: manualDrawings,
          aiDrawings,
        }),
      });
      await syncLayoutToFirestore(res.layout).catch(() => undefined);
      setLayouts((prev) => [res.layout, ...prev.filter((l) => l.id !== res.layout.id)]);
      setLayoutName('');
      setLayoutsOpen(false);
    } catch {
      // Handled silently
    }
  };

  const handleLoadLayout = (layout: ChartLayout) => {
    onSymbolChange(layout.symbol);
    onTimeframeChange(layout.timeframe);
    onIndicatorsChange(layout.indicators);
    setManualDrawings(layout.drawings || []);
    setAiDrawings(layout.aiDrawings || []);
    setSelectedDrawingId(null);
    setLayoutsOpen(false);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = templateName.trim();
    if (!name) return;
    try {
      const res = await apiFetch<{ template: ChartTemplate }>('/api/templates', {
        method: 'POST',
        body: JSON.stringify({
          name,
          themeConfig: chartTheme,
          indicators,
          layers,
        }),
      });
      setTemplates((prev) => [res.template, ...prev.filter((t) => t.id !== res.template.id)]);
      setTemplateName('');
    } catch {
      // Handled silently
    }
  };

  const handleApplyTemplate = (tpl: ChartTemplate) => {
    handleThemeChange(tpl.themeConfig);
    onIndicatorsChange(tpl.indicators);
    if (tpl.layers) {
      setShowIndicatorsLayer(tpl.layers.indicators);
      setShowVolumeLayer(tpl.layers.volume);
      onChartSettingsChange((prev) => ({
        ...prev,
        showSupportResistance: tpl.layers.supportResistance,
        showSupplyDemand: tpl.layers.supplyDemand,
        showOrderBlocks: tpl.layers.orderBlocks,
        showFvg: tpl.layers.fvgIfvg,
        showLiquidity: tpl.layers.liquidity,
        showBosChoch: tpl.layers.bosChoch,
        showTrendlines: tpl.layers.trendlines,
        showFibonacci: tpl.layers.fibonacci,
        showSignals: tpl.layers.aiTradeLevels,
      }));
    }
    setLayoutsOpen(false);
  };

  const handleAnalyzeChart = async () => {
    setAiRunning(true);
    setAiError('');
    try {
      const result = await onRunAiSetup(symbol, timeframe);
      const snap = result?.snapshot || technical;
      const sig = result?.signal || activeSignal;
      if (snap) {
        setTechnical(snap);
        onSnapshotLoaded?.(snap);
      }
      const nextAi = buildAiDrawingsFromAnalysis({
        snapshot: snap && snap.symbol === symbol ? snap : null,
        signal: sig && sig.symbol === symbol ? sig : null,
        candles: candlesRef.current,
        decimals,
        theme: chartTheme,
        symbol,
        timeframe,
      });
      setAiDrawings(nextAi);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Provider Temporarily Unavailable — please retry AI Analysis.');
    } finally {
      setAiRunning(false);
    }
  };

  const handleClearAiDrawings = () => {
    setAiDrawings([]);
    onClearActiveSignal();
  };

  const handleToggleReplay = () => {
    if (replayActive) {
      setReplayActive(false);
      setReplayPlaying(false);
    } else if (candles.length > 25) {
      setReplayIndex(Math.max(20, candles.length - 35));
      setReplayActive(true);
      setReplayPlaying(false);
    }
  };

  const toolInstruction = useMemo(() => {
    if (isCursorDrawTool(drawTool)) return '';
    if (drawTool === 'sl_tool') return 'STOP LOSS · Click chart to place fixed horizontal Stop Loss (Esc cancel)';
    if (drawTool === 'tp_tool') return 'TAKE PROFIT · Click & drag Entry→TP3 or single-click for auto TP1/TP2/TP3 ladder (Esc cancel)';
    if (isHorizontalLineToolType(drawTool as ChartDrawing['type'])) {
      return `Click chart to place ${getDefaultDrawingLabel(drawTool as ChartDrawing['type'])} (Esc cancel)`;
    }
    if (isSmcMarkerToolType(drawTool as ChartDrawing['type'])) {
      return `Click chart to mark ${getDefaultDrawingLabel(drawTool as ChartDrawing['type'])} (Esc cancel)`;
    }
    if (isSmcSegmentToolType(drawTool as ChartDrawing['type'])) {
      return draftPoints.length === 0
        ? `${getDefaultDrawingLabel(drawTool as ChartDrawing['type'])} · Step 1/2: Click start level`
        : `${getDefaultDrawingLabel(drawTool as ChartDrawing['type'])} · Step 2/2: Click break/end candle`;
    }
    if (drawTool === 'horizontal_ray') return 'Click chart to place Horizontal Ray extending right (Esc cancel)';
    if (drawTool === 'vertical') return 'Click chart to place Vertical Line (Esc cancel)';
    if (drawTool === 'cross_line') return 'Click chart to place Cross Line (Esc cancel)';
    if (
      drawTool === 'icon_arrow' ||
      drawTool === 'icon_shape' ||
      drawTool === 'icon_emoji' ||
      drawTool === 'icon_sticker'
    ) {
      return `Click chart to stamp "${selectedIconGlyph}" (${drawTool.replace(/_/g, ' ')}) · Esc cancel`;
    }
    if (
      drawTool === 'text' ||
      drawTool === 'anchored_text' ||
      drawTool === 'note' ||
      drawTool === 'price_note' ||
      drawTool === 'signpost' ||
      drawTool === 'arrow_marker'
    ) {
      return `Click chart to place ${drawTool.replace(/_/g, ' ')} (Esc cancel)`;
    }
    if (drawTool === 'callout') {
      return draftPoints.length === 0
        ? 'CALLOUT · Step 1/2: Click pointer target'
        : 'CALLOUT · Step 2/2: Click callout label box position';
    }
    if (drawTool === 'brush' || drawTool === 'highlighter') {
      return `Click and drag to draw ${drawTool} (Esc cancel)`;
    }
    if (drawTool === 'path' || drawTool === 'polyline') {
      return `${drawTool.toUpperCase()} (${draftPoints.length} pts) · Click points, Double-Click or Enter to finish`;
    }
    if (drawTool === 'long_pos' || drawTool === 'short_pos' || drawTool === 'rr_tool') {
      return `${drawTool.replace(/_/g, ' ').toUpperCase()} · Click once to place 1:2 R:R box with TP1/TP2/TP3 (drag or double-click to edit)`;
    }
    if (drawTool === 'entry_sl_tp') {
      if (draftPoints.length === 0) return 'ENTRY / SL / TP · Step 1/3: Click ENTRY';
      if (draftPoints.length === 1) return 'ENTRY / SL / TP · Step 2/3: Click STOP LOSS';
      return 'ENTRY / SL / TP · Step 3/3: Click TAKE PROFIT';
    }
    if (DRAG_CREATE_TOOLS.has(drawTool) && draftPoints.length === 0) {
      return `Click & drag (or click 2 corners) to draw ${getDefaultDrawingLabel(drawTool as ChartDrawing['type'])}`;
    }
    return `Click next point for ${drawTool.replace(/_/g, ' ')} (${draftPoints.length} placed · Esc cancel)`;
  }, [drawTool, draftPoints.length, selectedIconGlyph]);

  const displayPrice = quote?.price && quote.price > 0 ? quote.price : lastCandle?.close ?? 0;

  return (
    <div
      ref={wrapperRef}
      className="flex flex-col flex-1 min-h-[380px] sm:min-h-[460px] lg:min-h-0 bg-[#050505] overflow-hidden"
    >
      {/* Clean Institutional Chart Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 px-2 sm:px-3 py-1 sm:py-1.5 bg-[#0D0D0D] border-b border-[#302719]">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Symbol Selector */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setSymbolSearchOpen((v) => !v)}
              className="h-8 px-2.5 rounded bg-[#050505] border border-[#302719] hover:border-[#D4AF37] text-[#F5F5F5] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span className="font-mono">{symbol}</span>
            </button>

            {symbolSearchOpen && (
              <div className="absolute left-0 top-10 z-50 w-72 border border-[#302719] bg-[#0D0D0D] rounded-lg p-2 shadow-2xl">
                <input
                  type="text"
                  autoFocus
                  value={symbolQuery}
                  onChange={(e) => setSymbolQuery(e.target.value)}
                  placeholder="Search Gold, FX, Crypto, US30, NAS100..."
                  className="w-full h-8 px-2.5 mb-2 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                />
                <div className="max-h-64 overflow-y-auto divide-y divide-[#302719]/70">
                  {filteredInstruments.map((inst) => (
                    <button
                      key={inst.symbol}
                      type="button"
                      onClick={() => {
                        onSymbolChange(inst.symbol);
                        setSymbolSearchOpen(false);
                        setSymbolQuery('');
                      }}
                      className="w-full px-2.5 py-2 text-left hover:bg-[#1A1710] flex items-center justify-between text-xs cursor-pointer"
                    >
                      <div>
                        <div className="font-mono font-semibold text-[#F5F5F5]">{inst.symbol}</div>
                        <div className="text-[11px] text-[#A6A6A6]">{inst.name}</div>
                      </div>
                      <span className="text-[10px] font-mono text-[#F5D76E]">{inst.category}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 11 Instant Timeframes */}
          <div className="flex items-center gap-0.5 p-0.5 rounded bg-[#050505] border border-[#302719] overflow-x-auto max-w-full">
            {ALL_TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => onTimeframeChange(tf)}
                className={`h-6 px-1.5 rounded text-[11px] font-mono transition-colors cursor-pointer whitespace-nowrap ${
                  timeframe === tf
                    ? 'bg-[#D4AF37] text-[#050505] font-semibold'
                    : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          {/* Indicators Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setIndicatorsMenuOpen((v) => !v);
                setLayersMenuOpen(false);
              }}
              className="h-8 px-2.5 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-xs text-[#F5F5F5] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span className="hidden sm:inline">Indicators</span>
            </button>
            {indicatorsMenuOpen && (
              <div className="absolute left-0 top-10 z-50 w-80 max-h-[75vh] overflow-y-auto border border-[#302719] bg-[#0D0D0D] rounded-lg p-3 space-y-2.5 shadow-2xl">
                <div className="flex items-center justify-between border-b border-[#302719] pb-1.5">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#F5D76E]">
                    Indicators &amp; Periods
                  </span>
                  <button
                    type="button"
                    onClick={() => setIndicatorsMenuOpen(false)}
                    className="text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-1">
                  <div className="text-[10px] font-mono uppercase text-[#A6A6A6]">1-Click Strategy Presets</div>
                  <div className="flex flex-wrap gap-1">
                    {STRATEGY_COMBO_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        title={preset.ruleSummary}
                        onClick={() => {
                          onIndicatorsChange({
                            ...DEFAULT_CHART_INDICATORS,
                            ema20: false,
                            ema50: false,
                            volume: false,
                            ...preset.indicators,
                          });
                        }}
                        className="px-2 py-1 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[10px] font-mono text-[#F5D76E] cursor-pointer"
                      >
                        {preset.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border-t border-[#302719] pt-2 space-y-1.5">
                  {(
                    [
                      ['ema8', `EMA ${indicatorSettings.ema8Period}`, 'ema8Period'],
                      ['ema13', `EMA ${indicatorSettings.ema13Period}`, 'ema13Period'],
                      ['ema20', `EMA ${indicatorSettings.ema20Period}`, 'ema20Period'],
                      ['ema50', `EMA ${indicatorSettings.ema50Period}`, 'ema50Period'],
                      ['ema100', `EMA ${indicatorSettings.ema100Period}`, 'ema100Period'],
                      ['ema200', `EMA ${indicatorSettings.ema200Period}`, 'ema200Period'],
                      ['ema500', `EMA ${indicatorSettings.ema500Period}`, 'ema500Period'],
                    ] as const
                  ).map(([key, label, periodKey]) => (
                    <div key={key} className="flex items-center justify-between gap-2 text-xs text-[#F5F5F5]">
                      <label className="flex items-center gap-2 cursor-pointer flex-1">
                        <input
                          type="checkbox"
                          checked={indicators[key]}
                          onChange={() => onIndicatorsChange((prev) => ({ ...prev, [key]: !prev[key] }))}
                          className="accent-[#D4AF37]"
                        />
                        <span>{label}</span>
                      </label>
                      <input
                        type="number"
                        min={2}
                        max={1000}
                        value={indicatorSettings[periodKey]}
                        onChange={(e) => {
                          const next = clampPeriod(Number(e.target.value), 2, 1000, indicatorSettings[periodKey]);
                          onIndicatorSettingsChange((prev) => ({ ...prev, [periodKey]: next }));
                        }}
                        className="w-16 h-6 px-1.5 rounded bg-[#050505] border border-[#302719] text-[11px] font-mono text-[#F5D76E] text-right"
                      />
                    </div>
                  ))}
                </div>

                <div className="border-t border-[#302719] pt-2 space-y-1.5 text-xs text-[#F5F5F5]">
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 cursor-pointer flex-1">
                      <input
                        type="checkbox"
                        checked={indicators.bollinger}
                        onChange={() => onIndicatorsChange((prev) => ({ ...prev, bollinger: !prev.bollinger }))}
                        className="accent-[#D4AF37]"
                      />
                      <span>Bollinger ({indicatorSettings.bbPeriod}, {indicatorSettings.bbStdDev})</span>
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={200}
                      value={indicatorSettings.bbPeriod}
                      onChange={(e) =>
                        onIndicatorSettingsChange((prev) => ({
                          ...prev,
                          bbPeriod: clampPeriod(Number(e.target.value), 5, 200, prev.bbPeriod),
                        }))
                      }
                      className="w-14 h-6 px-1.5 rounded bg-[#050505] border border-[#302719] text-[11px] font-mono text-[#F5D76E] text-right"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 cursor-pointer flex-1">
                      <input
                        type="checkbox"
                        checked={indicators.supertrend}
                        onChange={() => onIndicatorsChange((prev) => ({ ...prev, supertrend: !prev.supertrend }))}
                        className="accent-[#D4AF37]"
                      />
                      <span>Supertrend ({indicatorSettings.supertrendPeriod}, {indicatorSettings.supertrendMult})</span>
                    </label>
                    <input
                      type="number"
                      min={0.5}
                      max={10}
                      step="0.1"
                      value={indicatorSettings.supertrendMult}
                      onChange={(e) =>
                        onIndicatorSettingsChange((prev) => ({
                          ...prev,
                          supertrendMult: clampDecimal(Number(e.target.value), 0.5, 10, prev.supertrendMult),
                        }))
                      }
                      className="w-14 h-6 px-1.5 rounded bg-[#050505] border border-[#302719] text-[11px] font-mono text-[#F5D76E] text-right"
                    />
                  </div>

                  <label className="flex items-center justify-between text-xs text-[#F5F5F5] cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={indicators.vwap}
                        onChange={() => onIndicatorsChange((prev) => ({ ...prev, vwap: !prev.vwap }))}
                        className="accent-[#D4AF37]"
                      />
                      <span>VWAP (Session)</span>
                    </span>
                  </label>

                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 cursor-pointer flex-1">
                      <input
                        type="checkbox"
                        checked={indicators.rsi}
                        onChange={() => onIndicatorsChange((prev) => ({ ...prev, rsi: !prev.rsi }))}
                        className="accent-[#D4AF37]"
                      />
                      <span>RSI ({indicatorSettings.rsiPeriod})</span>
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={100}
                      value={indicatorSettings.rsiPeriod}
                      onChange={(e) =>
                        onIndicatorSettingsChange((prev) => ({
                          ...prev,
                          rsiPeriod: clampPeriod(Number(e.target.value), 2, 100, prev.rsiPeriod),
                        }))
                      }
                      className="w-14 h-6 px-1.5 rounded bg-[#050505] border border-[#302719] text-[11px] font-mono text-[#F5D76E] text-right"
                    />
                  </div>

                  <label className="flex items-center justify-between text-xs text-[#F5F5F5] cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={indicators.macd}
                        onChange={() => onIndicatorsChange((prev) => ({ ...prev, macd: !prev.macd }))}
                        className="accent-[#D4AF37]"
                      />
                      <span>MACD ({indicatorSettings.macdFast}, {indicatorSettings.macdSlow}, {indicatorSettings.macdSignal})</span>
                    </span>
                  </label>

                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 cursor-pointer flex-1">
                      <input
                        type="checkbox"
                        checked={indicators.atr}
                        onChange={() => onIndicatorsChange((prev) => ({ ...prev, atr: !prev.atr }))}
                        className="accent-[#D4AF37]"
                      />
                      <span>ATR ({indicatorSettings.atrPeriod})</span>
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={100}
                      value={indicatorSettings.atrPeriod}
                      onChange={(e) =>
                        onIndicatorSettingsChange((prev) => ({
                          ...prev,
                          atrPeriod: clampPeriod(Number(e.target.value), 2, 100, prev.atrPeriod),
                        }))
                      }
                      className="w-14 h-6 px-1.5 rounded bg-[#050505] border border-[#302719] text-[11px] font-mono text-[#F5D76E] text-right"
                    />
                  </div>

                  <label className="flex items-center justify-between text-xs text-[#F5F5F5] cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={indicators.volume}
                        onChange={() => onIndicatorsChange((prev) => ({ ...prev, volume: !prev.volume }))}
                        className="accent-[#D4AF37]"
                      />
                      <span>Volume + SMA ({indicatorSettings.volumeSmaPeriod})</span>
                    </span>
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* Chart Layers Control */}
          <ChartLayersPopover
            open={layersMenuOpen}
            onToggleOpen={() => {
              setLayersMenuOpen((v) => !v);
              setIndicatorsMenuOpen(false);
            }}
            layers={layers}
            onToggleLayer={handleToggleLayer}
            aiDrawingsCount={aiDrawings.length}
            onShowAiAnalysis={() => {
              setLayersMenuOpen(false);
              handleAnalyzeChart();
            }}
            onClearAiDrawings={() => {
              setLayersMenuOpen(false);
              handleClearAiDrawings();
            }}
          />

          {/* Drawing Object Manager Toggle */}
          <button
            type="button"
            title="Open Drawing Object Manager (Lock, Hide, Reorder, Delete)"
            onClick={() => {
              setObjectManagerOpen((v) => !v);
              setLayersMenuOpen(false);
              setIndicatorsMenuOpen(false);
            }}
            className={`h-8 px-2.5 rounded border text-xs inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
              objectManagerOpen
                ? 'border-[#D4AF37] bg-[#1A1710] text-[#F5D76E]'
                : 'border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5]'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span className="hidden xl:inline">Objects ({combinedDrawings.length})</span>
          </button>

          {/* Grid Control */}
          <button
            type="button"
            title="Toggle chart gridlines"
            onClick={() => onChartSettingsChange((prev) => ({ ...prev, showGrid: !prev.showGrid }))}
            className={`h-8 w-8 rounded border flex items-center justify-center cursor-pointer ${
              chartSettings.showGrid
                ? 'border-[#D4AF37]/70 bg-[#1A1710] text-[#F5D76E]'
                : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
            }`}
          >
            <Grid3x3 className="w-3.5 h-3.5" />
          </button>

          {/* Theme & Color Customizer */}
          <button
            type="button"
            title="Chart Themes & Color Customizer"
            onClick={() => setThemeModalOpen(true)}
            className="h-8 w-8 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#D4AF37] flex items-center justify-center cursor-pointer"
          >
            <Palette className="w-3.5 h-3.5" />
          </button>

          {/* Multi-Chart Layout Selector (1 / 2 / 4) */}
          <div className="hidden lg:flex items-center gap-0.5 p-0.5 rounded bg-[#050505] border border-[#302719]">
            <button
              type="button"
              title="Single Chart"
              onClick={() => setLayoutCount(1)}
              className={`h-6 w-6 rounded flex items-center justify-center cursor-pointer ${
                layoutCount === 1 ? 'bg-[#D4AF37] text-[#050505]' : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
              }`}
            >
              <Square className="w-3 h-3" />
            </button>
            <button
              type="button"
              title="2-Chart Split"
              onClick={() => setLayoutCount(2)}
              className={`h-6 w-6 rounded flex items-center justify-center cursor-pointer ${
                layoutCount === 2 ? 'bg-[#D4AF37] text-[#050505]' : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
              }`}
            >
              <Columns2 className="w-3 h-3" />
            </button>
            <button
              type="button"
              title="4-Chart Grid"
              onClick={() => setLayoutCount(4)}
              className={`h-6 w-6 rounded flex items-center justify-center cursor-pointer ${
                layoutCount === 4 ? 'bg-[#D4AF37] text-[#050505]' : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
              }`}
            >
              <LayoutGrid className="w-3 h-3" />
            </button>
          </div>

          {/* Chart Replay Button */}
          <button
            type="button"
            title="Bar-by-Bar Chart Replay"
            onClick={handleToggleReplay}
            className={`h-8 px-2.5 rounded border text-xs inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
              replayActive
                ? 'border-[#D4AF37] bg-[#1A1710] text-[#F5D76E]'
                : 'border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#A6A6A6] hover:text-[#F5F5F5]'
            }`}
          >
            <History className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span className="hidden xl:inline">Replay</span>
          </button>

          {/* Layouts & Templates Save/Load */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setLayoutsOpen((v) => !v)}
              title="Saved Chart Layouts & Templates"
              className="h-8 px-2.5 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-xs text-[#F5F5F5] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span className="hidden xl:inline">Layouts ({layouts.length})</span>
            </button>
            {layoutsOpen && (
              <div className="absolute left-0 top-10 z-50 w-80 border border-[#302719] bg-[#0D0D0D] rounded-lg p-3 space-y-3 shadow-2xl">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#A6A6A6] mb-1.5">
                    Save Chart Layout (Symbol + Drawings)
                  </div>
                  <form onSubmit={handleSaveLayout} className="flex gap-1.5">
                    <input
                      type="text"
                      value={layoutName}
                      onChange={(e) => setLayoutName(e.target.value)}
                      placeholder="Layout name..."
                      className="flex-1 h-8 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                    />
                    <button
                      type="submit"
                      className="h-8 px-3 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-xs font-semibold cursor-pointer"
                    >
                      Save
                    </button>
                  </form>
                  <div className="max-h-28 overflow-y-auto divide-y divide-[#302719] mt-1">
                    {layouts.length === 0 ? (
                      <div className="text-xs text-[#A6A6A6] py-1.5">No saved layouts yet.</div>
                    ) : (
                      layouts.map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => handleLoadLayout(l)}
                          className="w-full py-1.5 text-left text-xs hover:text-[#F5D76E] flex items-center justify-between cursor-pointer"
                        >
                          <span className="truncate font-medium text-[#F5F5F5]">{l.name}</span>
                          <span className="font-mono text-[11px] text-[#A6A6A6]">
                            {l.symbol} · {l.timeframe}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>

                <div className="border-t border-[#302719] pt-2.5">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#A6A6A6] mb-1.5">
                    Chart Templates (Theme + Indicators + Layers)
                  </div>
                  <form onSubmit={handleSaveTemplate} className="flex gap-1.5">
                    <input
                      type="text"
                      value={templateName}
                      onChange={(e) => setTemplateName(e.target.value)}
                      placeholder="Template name..."
                      className="flex-1 h-8 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                    />
                    <button
                      type="submit"
                      className="h-8 px-3 rounded border border-[#D4AF37] bg-[#1A1710] hover:bg-[#D4AF37] hover:text-[#050505] text-[#F5D76E] text-xs font-semibold cursor-pointer"
                    >
                      Save
                    </button>
                  </form>
                  <div className="max-h-28 overflow-y-auto divide-y divide-[#302719] mt-1">
                    {templates.length === 0 ? (
                      <div className="text-xs text-[#A6A6A6] py-1.5">No saved templates yet.</div>
                    ) : (
                      templates.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => handleApplyTemplate(t)}
                          className="w-full py-1.5 text-left text-xs hover:text-[#F5D76E] flex items-center justify-between cursor-pointer"
                        >
                          <span className="truncate font-medium text-[#F5F5F5]">{t.name}</span>
                          <span className="font-mono text-[10px] text-[#D4AF37]">{t.themeConfig.name}</span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Chart Style Mode: Candles / Line Chart / Candles + Line */}
          <div className="flex items-center gap-0.5 p-0.5 rounded bg-[#050505] border border-[#302719]">
            {(
              [
                { id: 'candles', label: 'Candles', icon: CandlestickChart },
                { id: 'line', label: 'Line', icon: LineChart },
                { id: 'candles_line', label: 'Candles + Line', icon: CandlestickChart },
              ] as const
            ).map((mode) => {
              const MIcon = mode.icon;
              const active = chartDisplayMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  title={`Chart Display: ${mode.label}`}
                  onClick={() => {
                    setChartDisplayMode(mode.id);
                    try {
                      localStorage.setItem('ah_chart_display_mode_v1', mode.id);
                    } catch {
                      // ignore
                    }
                  }}
                  className={`h-6 px-2 rounded text-[11px] font-mono inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[#D4AF37] text-[#050505] font-semibold'
                      : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
                  }`}
                >
                  <MIcon className="w-3 h-3" />
                  <span>{mode.label}</span>
                </button>
              );
            })}
          </div>

          {/* Quick Zoom + Bar Spacing + Price Scale Controls (Log / % / Invert / Auto) + Real-Time + Reset */}
          <div className="relative flex flex-wrap items-center gap-1">
            <div className="flex items-center gap-0.5 p-0.5 rounded bg-[#050505] border border-[#302719]">
              <button
                type="button"
                title={`Zoom In (${zoomAnchor} anchor)`}
                onClick={() => handleZoomByFactor(0.72)}
                className="h-6 w-6 rounded flex items-center justify-center text-[#A6A6A6] hover:text-[#F5F5F5] hover:bg-[#1A1710] cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title={`Zoom Out (${zoomAnchor} anchor)`}
                onClick={() => handleZoomByFactor(1.38)}
                className="h-6 w-6 rounded flex items-center justify-center text-[#A6A6A6] hover:text-[#F5F5F5] hover:bg-[#1A1710] cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Narrower Candle Spacing (Bar Width −)"
                onClick={() => setBarSpacing((s) => Math.max(2, s - 2))}
                className="hidden sm:flex h-6 px-1.5 rounded items-center justify-center text-[10px] font-mono text-[#A6A6A6] hover:text-[#F5F5F5] hover:bg-[#1A1710] cursor-pointer"
              >
                ▮−
              </button>
              <button
                type="button"
                title="Wider Candle Spacing (Bar Width +)"
                onClick={() => setBarSpacing((s) => Math.min(48, s + 2))}
                className="hidden sm:flex h-6 px-1.5 rounded items-center justify-center text-[10px] font-mono text-[#A6A6A6] hover:text-[#F5F5F5] hover:bg-[#1A1710] cursor-pointer"
              >
                ▮+
              </button>
              <span className="hidden sm:inline h-4 w-px bg-[#302719] mx-0.5" />
              <button
                type="button"
                title="Toggle Logarithmic Price Scale"
                onClick={() => setPriceScaleMode((m) => (m === 'log' ? 'normal' : 'log'))}
                className={`h-6 px-1.5 rounded text-[10px] font-mono cursor-pointer ${
                  priceScaleMode === 'log'
                    ? 'bg-[#D4AF37] text-[#050505] font-bold'
                    : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
                }`}
              >
                Log
              </button>
              <button
                type="button"
                title="Toggle Percentage Price Scale"
                onClick={() => setPriceScaleMode((m) => (m === 'percentage' ? 'normal' : 'percentage'))}
                className={`h-6 px-1.5 rounded text-[10px] font-mono cursor-pointer ${
                  priceScaleMode === 'percentage'
                    ? 'bg-[#D4AF37] text-[#050505] font-bold'
                    : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
                }`}
              >
                %
              </button>
              <button
                type="button"
                title="Invert Price Scale"
                onClick={() => setInvertPriceScale((v) => !v)}
                className={`h-6 px-1.5 rounded text-[10px] font-mono cursor-pointer ${
                  invertPriceScale
                    ? 'bg-[#D4AF37] text-[#050505] font-bold'
                    : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
                }`}
              >
                ⇅
              </button>
              <button
                type="button"
                title="Toggle Price Auto-Fit (disable to pan vertically)"
                onClick={() => {
                  const next = !priceAutoScale;
                  setPriceAutoScale(next);
                  chartRef.current?.priceScale('right').setAutoScale(next);
                }}
                className={`h-6 px-1.5 rounded text-[10px] font-mono cursor-pointer ${
                  priceAutoScale
                    ? 'text-[#00D68F] bg-[#0B1C16]'
                    : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
                }`}
              >
                Auto
              </button>
              <span className="hidden sm:inline h-4 w-px bg-[#302719] mx-0.5" />
              <button
                type="button"
                title="Go to Real-Time"
                onClick={handleGoToRealTime}
                className="h-6 w-6 rounded flex items-center justify-center text-[#00D68F] hover:bg-[#1A1710] cursor-pointer"
              >
                <Radio className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Reset Chart View"
                onClick={handleResetView}
                className="h-6 w-6 rounded flex items-center justify-center text-[#A6A6A6] hover:text-[#F5F5F5] hover:bg-[#1A1710] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setNavControlsOpen((v) => !v);
                setIndicatorsMenuOpen(false);
                setLayersMenuOpen(false);
              }}
              title="Advanced Chart Navigation Controls"
              className={`h-8 px-2.5 rounded border text-xs inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                navControlsOpen
                  ? 'border-[#D4AF37] bg-[#1A1710] text-[#F5D76E]'
                  : 'border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5]'
              }`}
            >
              <Compass className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>Navigation</span>
              <ChevronDown className="w-3 h-3 text-[#A6A6A6]" />
            </button>

            {navControlsOpen && (
              <div className="absolute right-0 lg:left-0 top-10 z-50 w-80 max-h-[78vh] overflow-y-auto rounded-lg border border-[#302719] bg-[#0D0D0D] p-3 shadow-2xl space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-[#302719] pb-2">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#F5D76E]">
                    Advanced Chart Navigation Controls
                  </span>
                  <button
                    type="button"
                    onClick={() => setNavControlsOpen(false)}
                    className="text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Zoom In / Zoom Out & Horizontal / Vertical Panning */}
                <div className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleZoomByFactor(0.72)}
                      className="h-8 px-2 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ZoomIn className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>Zoom In</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleZoomByFactor(1.38)}
                      className="h-8 px-2 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ZoomOut className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>Zoom Out</span>
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-[#A6A6A6]">Horizontal Panning</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleHorizontalPan('left')}
                        className="h-7 px-2 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ArrowLeft className="w-3 h-3" />
                        <span>Drag Left</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleHorizontalPan('right')}
                        className="h-7 px-2 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>Drag Right</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#A6A6A6]">Vertical Panning</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleVerticalPan('up')}
                        className="h-7 px-2 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                        <span>Drag Up</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleVerticalPan('down')}
                        className="h-7 px-2 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>Drag Down</span>
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Zoom Anchor, Bar Spacing & Price Scale Zoom */}
                <div className="border-t border-[#302719] pt-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#A6A6A6]">Zoom Anchor</span>
                    <div className="flex items-center gap-1">
                      {(['cursor', 'center', 'latest'] as const).map((anchor) => (
                        <button
                          key={anchor}
                          type="button"
                          onClick={() => setZoomAnchor(anchor)}
                          className={`h-6 px-2 rounded border text-[10px] font-mono capitalize cursor-pointer ${
                            zoomAnchor === anchor
                              ? 'border-[#D4AF37] bg-[#1A1710] text-[#F5D76E]'
                              : 'border-[#302719] bg-[#050505] text-[#A6A6A6] hover:text-[#F5F5F5]'
                          }`}
                        >
                          {anchor}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[#A6A6A6]">Bar / Candle Spacing</span>
                    <span className="font-mono text-[11px] text-[#F5D76E]">{barSpacing}px</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setBarSpacing((s) => Math.max(2, s - 2))}
                      className="h-6 px-2 rounded border border-[#302719] bg-[#050505] text-[#F5F5F5] cursor-pointer"
                    >
                      −
                    </button>
                    <input
                      type="range"
                      min={2}
                      max={48}
                      value={barSpacing}
                      onChange={(e) => setBarSpacing(Number(e.target.value))}
                      className="flex-1 accent-[#D4AF37] cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() => setBarSpacing((s) => Math.min(48, s + 2))}
                      className="h-6 px-2 rounded border border-[#302719] bg-[#050505] text-[#F5F5F5] cursor-pointer"
                    >
                      +
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-[#A6A6A6]">Price Scale Mode</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setPriceScaleMode((m) => (m === 'log' ? 'normal' : 'log'))}
                        className={`h-6 px-2 rounded border text-[10px] font-mono cursor-pointer ${
                          priceScaleMode === 'log'
                            ? 'border-[#D4AF37] bg-[#1A1710] text-[#F5D76E]'
                            : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                        }`}
                      >
                        Log
                      </button>
                      <button
                        type="button"
                        onClick={() => setPriceScaleMode((m) => (m === 'percentage' ? 'normal' : 'percentage'))}
                        className={`h-6 px-2 rounded border text-[10px] font-mono cursor-pointer ${
                          priceScaleMode === 'percentage'
                            ? 'border-[#D4AF37] bg-[#1A1710] text-[#F5D76E]'
                            : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                        }`}
                      >
                        %
                      </button>
                      <button
                        type="button"
                        onClick={() => setInvertPriceScale((v) => !v)}
                        className={`h-6 px-2 rounded border text-[10px] font-mono cursor-pointer ${
                          invertPriceScale
                            ? 'border-[#D4AF37] bg-[#1A1710] text-[#F5D76E]'
                            : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                        }`}
                      >
                        Invert
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-[#A6A6A6]">Price Scale Zoom</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handlePriceScaleZoom(0.78)}
                        className="h-6 px-2 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5] cursor-pointer"
                      >
                        Zoom +
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePriceScaleZoom(1.28)}
                        className="h-6 px-2 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5] cursor-pointer"
                      >
                        Zoom −
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = !priceAutoScale;
                          setPriceAutoScale(next);
                          chartRef.current?.priceScale('right').setAutoScale(next);
                        }}
                        className={`h-6 px-2 rounded border text-[10px] font-mono cursor-pointer ${
                          priceAutoScale
                            ? 'border-[#00D68F]/60 bg-[#0B1C16] text-[#00D68F]'
                            : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                        }`}
                      >
                        Auto
                      </button>
                    </div>
                  </div>
                </div>

                {/* Historical Chart Navigation, Go to Real-Time, Reset Chart View */}
                <div className="border-t border-[#302719] pt-2.5 grid grid-cols-1 gap-1.5">
                  <button
                    type="button"
                    onClick={handleHistoricalNavigation}
                    className="h-8 px-2.5 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5] flex items-center justify-between cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <History className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>Historical Chart Navigation</span>
                    </span>
                    <span className="text-[10px] text-[#A6A6A6]">Older Bars ←</span>
                  </button>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={handleGoToRealTime}
                      className="h-8 px-2 rounded border border-[#00D68F]/50 bg-[#0B1C16] hover:border-[#00D68F] text-[#00D68F] inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Radio className="w-3.5 h-3.5" />
                      <span>Go to Real-Time</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleResetView}
                      className="h-8 px-2 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5D76E] inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset Chart View</span>
                    </button>
                  </div>
                </div>

                {/* Interaction Toggles */}
                <div className="border-t border-[#302719] pt-2.5 space-y-1.5">
                  {(
                    [
                      ['Chart Panning', chartPanningEnabled, () => setChartPanningEnabled((v) => !v)],
                      ['Mouse Wheel Zoom', mouseWheelZoom, () => setMouseWheelZoom((v) => !v)],
                      ['Touchscreen Pinch Zoom', pinchZoom, () => setPinchZoom((v) => !v)],
                      ['Auto Scroll', autoScrollEnabled, () => setAutoScrollEnabled((v) => !v)],
                      ['Crosshair Navigation', crosshairNavEnabled, () => setCrosshairNavEnabled((v) => !v)],
                    ] as const
                  ).map(([label, checked, onToggle]) => (
                    <label key={label} className="flex items-center justify-between text-[#F5F5F5] cursor-pointer py-0.5">
                      <span className="inline-flex items-center gap-1.5">
                        {label === 'Crosshair Navigation' && <Crosshair className="w-3 h-3 text-[#D4AF37]" />}
                        <span>{label}</span>
                      </span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={onToggle}
                        className="accent-[#D4AF37] cursor-pointer"
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Controls: Live Price + Candle Countdown + AI Analysis + Clear AI + Export PNG/JPG + Fullscreen */}
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
          {displayPrice > 0 && (
            <div className="flex items-center gap-2 px-2.5 py-1 rounded bg-[#050505] border border-[#302719]">
              <span className="text-sm font-bold text-[#F5F5F5] tabular-nums">
                {displayPrice.toFixed(decimals)}
              </span>
              {quote && (
                <span className={quote.change24hPct >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'}>
                  {quote.change24hPct >= 0 ? '+' : ''}
                  {quote.change24hPct.toFixed(2)}%
                </span>
              )}
              <span className="text-[#302719]">|</span>
              <span
                title={`Islamabad (PKT) Bar Close: ${candleTiming.closesAtPKT}`}
                className="text-[#F5D76E] font-semibold tabular-nums"
              >
                {timeframe} · {candleTiming.countdownText} <span className="text-[#A6A6A6] font-normal">({candleTiming.closesAtPKT})</span>
              </span>
            </div>
          )}

          <div
            title={`${dataSource || 'Feed'} · Updated ${lastUpdated ? new Date(lastUpdated).toLocaleTimeString() : '—'}`}
            className="hidden 2xl:flex items-center gap-1.5 text-[11px] text-[#A6A6A6]"
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                feedStatus === 'LIVE'
                  ? 'bg-[#00D68F]'
                  : feedStatus === 'DELAYED'
                  ? 'bg-[#D4AF37]'
                  : 'bg-[#FF4D5A]'
              }`}
            />
            <span>{feedStatus}</span>
            {latencyMs > 0 && <span>{latencyMs}ms</span>}
          </div>

          <button
            type="button"
            onClick={handleAnalyzeChart}
            disabled={aiRunning}
            title={
              customStrategy?.appliedToChart
                ? `Running AI Analysis using Custom Strategy: ${customStrategy.name}`
                : 'Run AH AI Institutional Chart Analysis'
            }
            className={`h-8 px-3 rounded disabled:opacity-50 font-sans text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              customStrategy?.appliedToChart
                ? 'bg-[#00D68F] hover:bg-[#00F0A0] text-[#050505]'
                : 'bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505]'
            }`}
          >
            {aiRunning ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>
              {aiRunning
                ? 'Analyzing...'
                : customStrategy?.appliedToChart
                ? `AI Analysis · ${customStrategy.name.slice(0, 18)}`
                : 'AI Analysis'}
            </span>
          </button>

          {aiDrawings.length > 0 && (
            <button
              type="button"
              onClick={handleClearAiDrawings}
              title="Clear AI drawings (keeps manual drawings)"
              className="h-8 px-2.5 rounded border border-[#302719] bg-[#050505] hover:border-[#FF4D5A] text-[#A6A6A6] hover:text-[#FF4D5A] font-sans text-xs inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Eraser className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Clear AI</span>
            </button>
          )}

          {/* Export Chart Image Dropdown (PNG / JPG) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setExportMenuOpen((v) => !v)}
              title="Export Chart Image (PNG / JPG)"
              className="h-8 w-8 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#A6A6A6] hover:text-[#F5D76E] inline-flex items-center justify-center cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
            </button>
            {exportMenuOpen && (
              <div
                onMouseLeave={() => setExportMenuOpen(false)}
                className="absolute right-0 top-10 z-50 w-36 rounded border border-[#302719] bg-[#0D0D0D] p-1 shadow-2xl space-y-0.5"
              >
                <button
                  type="button"
                  onClick={() => handleScreenshot('png')}
                  className="w-full px-2.5 py-1.5 rounded text-left text-xs text-[#F5F5F5] hover:bg-[#1A1710] hover:text-[#F5D76E] cursor-pointer"
                >
                  Download PNG
                </button>
                <button
                  type="button"
                  onClick={() => handleScreenshot('jpeg')}
                  className="w-full px-2.5 py-1.5 rounded text-left text-xs text-[#F5F5F5] hover:bg-[#1A1710] hover:text-[#F5D76E] cursor-pointer"
                >
                  Download JPG
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Toggle fullscreen chart"
            className="h-8 w-8 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#A6A6A6] hover:text-[#F5D76E] inline-flex items-center justify-center cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Favorites Quick Drawing Strip */}
      {favoriteTools.length > 0 && (
        <div className="flex items-center gap-1 px-3 py-1 bg-[#080808] border-b border-[#302719] overflow-x-auto">
          <span className="text-[10px] font-mono uppercase tracking-wider text-[#A6A6A6] mr-1 shrink-0">
            Favorites:
          </span>
          {favoriteTools.map((ft) => {
            const opt = ALL_TOOL_OPTIONS.find((o) => o.id === ft);
            if (!opt) return null;
            const FIcon = opt.icon;
            const active = drawTool === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                title={opt.label}
                onClick={() => {
                  setDrawTool(opt.id);
                  setDraftPoints([]);
                  setHoverPoint(null);
                  if (!isCursorDrawTool(opt.id)) setSelectedDrawingId(null);
                }}
                className={`h-6 px-2 rounded text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#D4AF37] text-[#050505] font-semibold'
                    : 'text-[#A6A6A6] hover:text-[#F5D76E] hover:bg-[#1A1710]'
                }`}
              >
                <FIcon className="w-3 h-3" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Chart Replay Control Strip */}
      {replayActive && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-[#111111] border-b border-[#D4AF37]/40 text-xs font-mono">
          <div className="flex items-center gap-2">
            <span className="text-[#D4AF37] font-semibold">CHART REPLAY</span>
            <button
              type="button"
              onClick={() => setReplayPlaying((p) => !p)}
              className="h-6 px-2 rounded bg-[#D4AF37] text-[#050505] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              {replayPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span>{replayPlaying ? 'Pause' : 'Play'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setReplayPlaying(false);
                setReplayIndex((i) => Math.min(candles.length, i + 1));
              }}
              className="h-6 px-2 rounded border border-[#302719] bg-[#080808] hover:border-[#D4AF37] text-[#F5F5F5] inline-flex items-center gap-1 cursor-pointer"
            >
              <SkipForward className="w-3 h-3" />
              <span>Step +1</span>
            </button>
            <div className="flex items-center gap-1">
              {([1, 2, 5] as const).map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setReplaySpeed(spd)}
                  className={`h-6 px-1.5 rounded text-[11px] cursor-pointer ${
                    replaySpeed === spd
                      ? 'bg-[#D4AF37]/25 text-[#F5D76E] border border-[#D4AF37]'
                      : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2 flex-1 max-w-sm">
            <input
              type="range"
              min={20}
              max={Math.max(20, candles.length)}
              value={Math.min(candles.length, Math.max(20, replayIndex))}
              onChange={(e) => {
                setReplayPlaying(false);
                setReplayIndex(Number(e.target.value));
              }}
              className="flex-1 accent-[#D4AF37] cursor-pointer"
            />
            <span className="text-[11px] text-[#A6A6A6] tabular-nums">
              {displayedCandles.length}/{candles.length}
            </span>
            <button
              type="button"
              onClick={handleToggleReplay}
              className="h-6 px-2 rounded border border-[#302719] text-[#FF4D5A] hover:border-[#FF4D5A] cursor-pointer"
            >
              Exit
            </button>
          </div>
        </div>
      )}

      {/* Active Signal Plot Summary / SL Hit Honest Notification Strip */}
      {activeSignal && activeSignal.symbol === symbol && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-[#0D0D0D] border-b border-[#302719] text-[11px] font-mono">
          {activeSignal.status === 'SL_HIT' ? (
            <div className="flex flex-wrap items-center gap-2.5 text-[#FF4D5A]">
              <span className="font-semibold">{activeSignal.tradeCode}</span>
              <span className="font-sans">
                {activeSignal.slApologyMessage ||
                  "AH AI Trading Assistant — STOP LOSS HIT: I'm sorry. Our trade setup has reached its Stop Loss. The trade is closed, and the loss has been recorded in your trading history. We will reassess the market before suggesting another setup."}
              </span>
            </div>
          ) : activeSignal.direction === 'NO_TRADE' ? (
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-semibold text-[#D4AF37]">{activeSignal.tradeCode}</span>
              <span className="text-[#F5D76E] font-semibold">WAIT / NO TRADE</span>
              <span className="text-[#A6A6A6] font-sans truncate max-w-2xl">
                {activeSignal.analysisSummary}
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-semibold text-[#D4AF37]">{activeSignal.tradeCode}</span>
              <span
                className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${
                  activeSignal.confirmationStatus === 'CONFIRMED BUY'
                    ? 'border-[#00D68F]/50 bg-[#00D68F]/10 text-[#00D68F]'
                    : activeSignal.confirmationStatus === 'CONFIRMED SELL'
                    ? 'border-[#FF4D5A]/50 bg-[#FF4D5A]/10 text-[#FF4D5A]'
                    : 'border-[#D4AF37]/50 bg-[#D4AF37]/10 text-[#F5D76E]'
                }`}
              >
                {activeSignal.confirmationStatus === 'WAITING FOR CANDLE CLOSE'
                  ? `WAIT CLOSE ${activeSignal.direction === 'LONG' ? '≥' : '≤'} ${activeSignal.entry} → ${activeSignal.direction}`
                  : activeSignal.confirmationStatus || activeSignal.direction}
              </span>
              <span className="text-[#F5D76E]">Entry {activeSignal.entry}</span>
              <span className="text-[#FF4D5A]">
                SL {activeSignal.management?.effectiveStopLoss ?? activeSignal.stopLoss}
              </span>
              <span className="text-[#00D68F]">TP1 {activeSignal.tp1}</span>
              <span className="text-[#00D68F]">TP2 {activeSignal.tp2}</span>
              <span className="text-[#00D68F]">TP3 {activeSignal.tp3}</span>
              <span className="text-[#A6A6A6]">R:R 1:{activeSignal.riskReward}</span>
              <span className="text-[#A6A6A6]">Status: {activeSignal.status}</span>
            </div>
          )}
          <button
            type="button"
            onClick={handleClearAiDrawings}
            className="text-[#A6A6A6] hover:text-[#F5F5F5] inline-flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
        </div>
      )}

      {/* Main Chart (+ Optional Multi-Chart Panes) & Left Drawing Rail */}
      <div className="flex-1 flex min-h-0 relative">
        <ChartDrawingToolbar
          drawTool={drawTool}
          onSelectTool={(t) => {
            setDrawTool(t);
            setDraftPoints([]);
            setHoverPoint(null);
            setTextModal(null);
            dragCreateStartRef.current = null;
            if (!isCursorDrawTool(t)) setSelectedDrawingId(null);
          }}
          selectedIconGlyph={selectedIconGlyph}
          onSelectIconGlyph={setSelectedIconGlyph}
          drawColor={drawColor}
          onSelectColor={setDrawColor}
          magnetMode={magnetMode}
          onToggleMagnet={() => setMagnetMode((v) => !v)}
          stayInDrawing={stayInDrawing}
          onToggleStayInDrawing={() => setStayInDrawing((v) => !v)}
          lockAllDrawings={lockAllDrawings}
          onToggleLockAll={() => setLockAllDrawings((v) => !v)}
          hideAllDrawings={hideAllDrawings}
          onToggleHideAll={() => setHideAllDrawings((v) => !v)}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
          hasSelectedDrawing={Boolean(selectedDrawingId || selectedDrawingIds.length > 0)}
          onDeleteSelected={() => {
            const toDel = selectedDrawingIds.length > 0 ? [...selectedDrawingIds] : selectedDrawingId ? [selectedDrawingId] : [];
            toDel.forEach((did) => deleteDrawingById(did));
          }}
          onDeleteAllManual={() => {
            commitManualDrawings(() => []);
            setDraftPoints([]);
            setHoverPoint(null);
            setBrushPoints([]);
            setSelectedDrawingId(null);
            setSelectedDrawingIds([]);
            setPropertiesPanelOpen(false);
          }}
          favoriteTools={favoriteTools}
          onToggleFavorite={handleToggleFavoriteTool}
          onOpenDefaultsModal={() => setDefaultsModalOpen(true)}
        />

        <div
          className={`flex-1 min-w-0 h-[54dvh] min-h-[300px] sm:h-[60dvh] lg:h-auto lg:min-h-0 grid ${
            layoutCount === 1
              ? 'grid-cols-1 grid-rows-1'
              : layoutCount === 2
              ? 'grid-cols-1 lg:grid-cols-2 gap-1 p-1 bg-[#080808]'
              : 'grid-cols-1 md:grid-cols-2 grid-rows-2 gap-1 p-1 bg-[#080808]'
          }`}
        >
          {/* Primary Interactive Chart Viewport */}
          <div
            onMouseDownCapture={(e) => {
              if (contextMenu && e.button === 0) setContextMenu(null);
              handleViewportMouseDownCapture(e);
            }}
            onMouseMoveCapture={handleViewportMouseMoveCapture}
            onMouseUpCapture={finishDrawingDrag}
            onWheelCapture={handleViewportWheelCapture}
            onDoubleClick={handleViewportDoubleClick}
            onContextMenu={handleViewportContextMenu}
            className={`relative min-w-0 min-h-0 ${
              layoutCount > 1 ? 'border border-[#D4AF37]/40 rounded overflow-hidden' : ''
            } ${
              isCursorDrawTool(drawTool) && (isDraggingDrawing || hoveredDrawingId)
                ? 'cursor-grab'
                : drawTool === 'cursor_dot'
                ? 'cursor-cell'
                : drawTool === 'cursor_arrow'
                ? 'cursor-default'
                : drawTool === 'crosshair'
                ? 'cursor-crosshair'
                : ''
            }`}
          >
            {loading && candles.length === 0 && (
              <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#050505]/90 text-xs font-mono text-[#A6A6A6]">
                Connecting to Market Feed for {symbol} ({timeframe})...
              </div>
            )}
            {error && candles.length === 0 && (
              <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#050505]/95 px-6 text-center">
                <p className="text-sm text-[#FF4D5A] font-medium">
                  Provider Temporarily Unavailable — {error}
                </p>
                <button
                  type="button"
                  onClick={fetchCandles}
                  className="mt-3 h-8 px-4 rounded bg-[#D4AF37] text-[#050505] text-xs font-semibold cursor-pointer"
                >
                  Reconnecting to Provider
                </button>
              </div>
            )}
            {aiError && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 max-w-lg w-[92%] rounded border border-[#FF4D5A]/60 bg-[#1A0D10]/95 px-3 py-2 flex items-center justify-between gap-2 text-xs shadow-lg">
                <span className="text-[#FF8A93]">{aiError}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleAnalyzeChart}
                    className="px-2 py-0.5 rounded bg-[#D4AF37] text-[#050505] font-semibold cursor-pointer"
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiError('')}
                    className="p-0.5 text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Selected Drawing Property Bar */}
            {selectedDrawing && isCursorDrawTool(drawTool) && (
              <SelectedDrawingPropertyBar
                drawing={selectedDrawing}
                selectedCount={selectedDrawingsList.length || 1}
                onUpdate={(patch) => {
                  const targetIds =
                    selectedDrawingsList.length > 1
                      ? selectedDrawingsList.map((d) => d.id)
                      : [selectedDrawing.id];
                  updateDrawingsByIds(targetIds, patch);
                }}
                onDelete={() => {
                  const targetIds =
                    selectedDrawingsList.length > 1
                      ? selectedDrawingsList.map((d) => d.id)
                      : [selectedDrawing.id];
                  targetIds.forEach((did) => deleteDrawingById(did));
                }}
                onClone={() => handleCloneDrawing(selectedDrawing.id)}
                onOpenProperties={openPropertiesPanelWithUndo}
                onCopyStyle={() => handleCopyStyle(selectedDrawing)}
                onPasteStyle={() =>
                  handlePasteStyle(
                    selectedDrawingsList.length > 1
                      ? selectedDrawingsList.map((d) => d.id)
                      : [selectedDrawing.id]
                  )
                }
                canPasteStyle={Boolean(copiedStyle)}
                onSaveAsDefault={() => handleSaveDrawingAsDefault(selectedDrawing)}
                onBringToFront={() =>
                  handleBringToFront(
                    selectedDrawingsList.length > 1
                      ? selectedDrawingsList.map((d) => d.id)
                      : [selectedDrawing.id]
                  )
                }
                onSendToBack={() =>
                  handleSendToBack(
                    selectedDrawingsList.length > 1
                      ? selectedDrawingsList.map((d) => d.id)
                      : [selectedDrawing.id]
                  )
                }
                onOpenRREditor={() => openRREditorForDrawing(selectedDrawing)}
                onOpenSLEditor={() => openSLEditorForDrawing(selectedDrawing)}
                onOpenTPEditor={() => openTPEditorForDrawing(selectedDrawing)}
                onSnapSessionLevel={() => handleSnapSessionLevel(selectedDrawing)}
                candles={displayedCandles}
                decimals={decimals}
                instrument={activeInst}
                technical={technical}
                defaultBalance={accountBalance}
              />
            )}

            {/* Object Manager Drawer */}
            <ChartObjectManagerModal
              open={objectManagerOpen}
              onClose={() => setObjectManagerOpen(false)}
              drawings={combinedDrawings}
              selectedDrawingId={selectedDrawingId}
              selectedDrawingIds={selectedDrawingIds}
              decimals={decimals}
              onSelectDrawing={(id) => {
                setSelectedDrawingId(id);
                setSelectedDrawingIds([id]);
                setDrawTool('cursor');
              }}
              onUpdateDrawing={updateDrawingById}
              onDeleteDrawing={deleteDrawingById}
              onCloneDrawing={handleCloneDrawing}
              onMoveDrawingLayer={moveDrawingLayer}
              onOpenProperties={(d) => {
                setSelectedDrawingId(d.id);
                setSelectedDrawingIds([d.id]);
                openPropertiesPanelWithUndo();
              }}
              onEditDrawing={(d) => {
                if (d.type === 'sl_tool') openSLEditorForDrawing(d);
                else if (d.type === 'tp_tool') openTPEditorForDrawing(d);
                else openRREditorForDrawing(d);
              }}
              onClearManual={() => {
                commitManualDrawings(() => []);
                setSelectedDrawingId(null);
                setSelectedDrawingIds([]);
                setPropertiesPanelOpen(false);
              }}
            />

            {/* Right-Click Chart & Drawing Context Menu */}
            {contextMenu && (
              <div
                style={{ left: contextMenu.x, top: contextMenu.y }}
                onClick={(e) => e.stopPropagation()}
                className="absolute z-50 w-52 rounded border border-[#D4AF37]/80 bg-[#0D0D0D]/98 shadow-2xl p-1 text-xs font-mono space-y-0.5"
              >
                {(() => {
                  const ctxDrawing = contextMenu.drawingId
                    ? combinedDrawings.find((d) => d.id === contextMenu.drawingId) || null
                    : null;
                  if (!ctxDrawing) {
                    return (
                      <>
                        {clipboardDrawingCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              handlePasteCopiedDrawings();
                              setContextMenu(null);
                            }}
                            className="w-full px-2.5 py-1.5 rounded text-left text-[#00D68F] hover:bg-[#1A1710] cursor-pointer font-semibold"
                          >
                            Paste Drawing ({clipboardDrawingCount})
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setMagnetMode((v) => !v);
                            setContextMenu(null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded text-left text-[#F5F5F5] hover:bg-[#1A1710] hover:text-[#F5D76E] cursor-pointer"
                        >
                          {magnetMode ? 'Disable Magnet Snap' : 'Enable Magnet Snap'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHideAllDrawings((v) => !v);
                            setContextMenu(null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded text-left text-[#F5F5F5] hover:bg-[#1A1710] hover:text-[#F5D76E] cursor-pointer"
                        >
                          {hideAllDrawings ? 'Show All Drawings' : 'Hide All Drawings'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setObjectManagerOpen(true);
                            setContextMenu(null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded text-left text-[#F5F5F5] hover:bg-[#1A1710] hover:text-[#F5D76E] cursor-pointer"
                        >
                          Open Object Manager
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDefaultsModalOpen(true);
                            setContextMenu(null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded text-left text-[#F5D76E] hover:bg-[#1A1710] cursor-pointer"
                        >
                          Global Tool Defaults
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            handleResetView();
                            setContextMenu(null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded text-left text-[#F5F5F5] hover:bg-[#1A1710] hover:text-[#F5D76E] cursor-pointer"
                        >
                          Reset Chart View
                        </button>
                      </>
                    );
                  }
                  const isRRType =
                    ctxDrawing.type === 'long_pos' ||
                    ctxDrawing.type === 'short_pos' ||
                    ctxDrawing.type === 'rr_tool' ||
                    ctxDrawing.type === 'entry_sl_tp';
                  return (
                    <>
                      <div className="px-2.5 py-1 text-[10px] text-[#F5D76E] border-b border-[#302719] truncate">
                        {ctxDrawing.label || getDefaultDrawingLabel(ctxDrawing.type)}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDrawingId(ctxDrawing.id);
                          setSelectedDrawingIds((prev) => (prev.includes(ctxDrawing.id) ? prev : [ctxDrawing.id]));
                          openPropertiesPanelWithUndo();
                          setContextMenu(null);
                        }}
                        className="w-full px-2.5 py-1.5 rounded text-left text-[#F5D76E] hover:bg-[#1A1710] cursor-pointer font-semibold"
                      >
                        Properties / Style...
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDrawingId(ctxDrawing.id);
                          setSelectedDrawingIds([ctxDrawing.id]);
                          openTextEditorForDrawing(
                            ctxDrawing,
                            contextMenu.screenPt?.x ?? 240,
                            contextMenu.screenPt?.y ?? 180
                          );
                          setContextMenu(null);
                        }}
                        className="w-full px-2.5 py-1.5 rounded text-left text-[#F5F5F5] hover:bg-[#1A1710] cursor-pointer"
                      >
                        Add / Edit Text...
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleCopySelectedDrawings([ctxDrawing.id]);
                          setContextMenu(null);
                        }}
                        className="w-full px-2.5 py-1.5 rounded text-left text-[#F5F5F5] hover:bg-[#1A1710] cursor-pointer"
                      >
                        Copy (Ctrl+C)
                      </button>
                      {clipboardDrawingCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            handlePasteCopiedDrawings();
                            setContextMenu(null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded text-left text-[#00D68F] hover:bg-[#1A1710] cursor-pointer"
                        >
                          Paste (Ctrl+V)
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          handleCloneDrawing(ctxDrawing.id);
                          setContextMenu(null);
                        }}
                        className="w-full px-2.5 py-1.5 rounded text-left text-[#F5F5F5] hover:bg-[#1A1710] cursor-pointer"
                      >
                        Duplicate (Ctrl+D)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleCopyStyle(ctxDrawing);
                          setContextMenu(null);
                        }}
                        className="w-full px-2.5 py-1.5 rounded text-left text-[#F5F5F5] hover:bg-[#1A1710] cursor-pointer"
                      >
                        Copy Style
                      </button>
                      {copiedStyle && (
                        <button
                          type="button"
                          onClick={() => {
                            handlePasteStyle([ctxDrawing.id]);
                            setContextMenu(null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded text-left text-[#00D68F] hover:bg-[#1A1710] cursor-pointer"
                        >
                          Paste Style
                        </button>
                      )}
                      {(isRRType || ctxDrawing.type === 'sl_tool' || ctxDrawing.type === 'tp_tool') && (
                        <button
                          type="button"
                          onClick={() => {
                            if (ctxDrawing.type === 'sl_tool') openSLEditorForDrawing(ctxDrawing);
                            else if (ctxDrawing.type === 'tp_tool') openTPEditorForDrawing(ctxDrawing);
                            else openRREditorForDrawing(ctxDrawing);
                            setContextMenu(null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded text-left text-[#F5D76E] hover:bg-[#1A1710] cursor-pointer"
                        >
                          Edit Levels / Settings
                        </button>
                      )}
                      {isIctOrSmcToolType(ctxDrawing.type) && (
                        <button
                          type="button"
                          onClick={() => {
                            updateDrawingById(ctxDrawing.id, {
                              structureState: ctxDrawing.structureState === 'POSSIBLE' ? 'CONFIRMED' : 'POSSIBLE',
                            });
                            setContextMenu(null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded text-left text-[#00D68F] hover:bg-[#1A1710] cursor-pointer"
                        >
                          Mark {ctxDrawing.structureState === 'POSSIBLE' ? 'CONFIRMED' : 'POSSIBLE'}
                        </button>
                      )}
                      {isSessionRefToolType(ctxDrawing.type) && (
                        <button
                          type="button"
                          onClick={() => {
                            handleSnapSessionLevel(ctxDrawing);
                            setContextMenu(null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded text-left text-[#F5D76E] hover:bg-[#1A1710] cursor-pointer"
                        >
                          Snap Actual Session Level
                        </button>
                      )}
                      {!ctxDrawing.isAiGenerated && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              handleBringToFront([ctxDrawing.id]);
                              setContextMenu(null);
                            }}
                            className="w-full px-2.5 py-1.5 rounded text-left text-[#F5F5F5] hover:bg-[#1A1710] cursor-pointer"
                          >
                            Bring to Front
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              moveDrawingLayer(ctxDrawing.id, 'up');
                              setContextMenu(null);
                            }}
                            className="w-full px-2.5 py-1.5 rounded text-left text-[#F5F5F5] hover:bg-[#1A1710] cursor-pointer"
                          >
                            Bring Forward
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              moveDrawingLayer(ctxDrawing.id, 'down');
                              setContextMenu(null);
                            }}
                            className="w-full px-2.5 py-1.5 rounded text-left text-[#F5F5F5] hover:bg-[#1A1710] cursor-pointer"
                          >
                            Send Backward
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              handleSendToBack([ctxDrawing.id]);
                              setContextMenu(null);
                            }}
                            className="w-full px-2.5 py-1.5 rounded text-left text-[#F5F5F5] hover:bg-[#1A1710] cursor-pointer"
                          >
                            Send to Back
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          updateDrawingById(ctxDrawing.id, { locked: !ctxDrawing.locked });
                          setContextMenu(null);
                        }}
                        className="w-full px-2.5 py-1.5 rounded text-left text-[#F5F5F5] hover:bg-[#1A1710] cursor-pointer"
                      >
                        {ctxDrawing.locked ? 'Unlock Drawing' : 'Lock Drawing'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          updateDrawingById(ctxDrawing.id, { hidden: !ctxDrawing.hidden });
                          setContextMenu(null);
                        }}
                        className="w-full px-2.5 py-1.5 rounded text-left text-[#F5F5F5] hover:bg-[#1A1710] cursor-pointer"
                      >
                        {ctxDrawing.hidden ? 'Show Drawing' : 'Hide Drawing'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          deleteDrawingById(ctxDrawing.id);
                          setContextMenu(null);
                        }}
                        className="w-full px-2.5 py-1.5 rounded text-left text-[#FF4D5A] hover:bg-[#FF4D5A]/15 cursor-pointer"
                      >
                        Delete Drawing
                      </button>
                    </>
                  );
                })()}
              </div>
            )}

            {/* Double-click Inline Numeric R:R Editor Modal (with TP1 / TP2 / TP3) */}
            {rrEditor && (
              <form
                onSubmit={handleSaveRREditor}
                className="absolute top-16 left-1/2 -translate-x-1/2 z-40 w-[340px] rounded border border-[#D4AF37] bg-[#0D0D0D] p-3 shadow-2xl space-y-2.5 text-xs font-mono"
              >
                <div className="flex items-center justify-between border-b border-[#302719] pb-1.5">
                  <span className="font-semibold text-[#F5D76E]">Edit Risk:Reward Position</span>
                  <button
                    type="button"
                    onClick={() => setRrEditor(null)}
                    className="text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRrEditor((p) => (p ? { ...p, side: 'LONG' } : p))}
                    className={`h-7 rounded border font-semibold cursor-pointer ${
                      rrEditor.side === 'LONG'
                        ? 'border-[#00D68F] bg-[#00D68F]/20 text-[#00D68F]'
                        : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                    }`}
                  >
                    LONG
                  </button>
                  <button
                    type="button"
                    onClick={() => setRrEditor((p) => (p ? { ...p, side: 'SHORT' } : p))}
                    className={`h-7 rounded border font-semibold cursor-pointer ${
                      rrEditor.side === 'SHORT'
                        ? 'border-[#FF4D5A] bg-[#FF4D5A]/20 text-[#FF4D5A]'
                        : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                    }`}
                  >
                    SHORT
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <label className="space-y-1">
                    <span className="text-[10px] text-[#A6A6A6]">Entry</span>
                    <input
                      type="number"
                      step="any"
                      value={rrEditor.entry}
                      onChange={(e) => setRrEditor((p) => (p ? { ...p, entry: e.target.value } : p))}
                      className="w-full h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-[#FF4D5A]">Stop Loss (Fixed)</span>
                    <input
                      type="number"
                      step="any"
                      value={rrEditor.sl}
                      onChange={(e) => setRrEditor((p) => (p ? { ...p, sl: e.target.value } : p))}
                      className="w-full h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <label className="space-y-1">
                    <span className="text-[10px] text-[#00D68F]">TP1</span>
                    <input
                      type="number"
                      step="any"
                      value={rrEditor.tp1}
                      onChange={(e) => setRrEditor((p) => (p ? { ...p, tp1: e.target.value } : p))}
                      className="w-full h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-[#00D68F]">TP2</span>
                    <input
                      type="number"
                      step="any"
                      value={rrEditor.tp2}
                      onChange={(e) => setRrEditor((p) => (p ? { ...p, tp2: e.target.value } : p))}
                      className="w-full h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-[#00D68F]">TP3</span>
                    <input
                      type="number"
                      step="any"
                      value={rrEditor.tp3}
                      onChange={(e) => setRrEditor((p) => (p ? { ...p, tp3: e.target.value } : p))}
                      className="w-full h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10px] text-[#A6A6A6]">Balance ($)</span>
                    <input
                      type="number"
                      min={1}
                      step="any"
                      value={rrEditor.accountBalance}
                      onChange={(e) => setRrEditor((p) => (p ? { ...p, accountBalance: e.target.value } : p))}
                      className="w-full h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-[#A6A6A6]">Risk (%)</span>
                    <input
                      type="number"
                      min={0.1}
                      max={100}
                      step={0.25}
                      value={rrEditor.riskPct}
                      onChange={(e) => setRrEditor((p) => (p ? { ...p, riskPct: e.target.value } : p))}
                      className="w-full h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                    />
                  </label>
                </div>

                {(() => {
                  const ev = Number(rrEditor.entry);
                  const sv = Number(rrEditor.sl);
                  const tv = Number(rrEditor.tp3);
                  const bv = Number(rrEditor.accountBalance);
                  const rv = Number(rrEditor.riskPct);
                  const riskD = Math.abs(ev - sv);
                  const rewD = Math.abs(tv - ev);
                  const ratio = riskD > 0 ? rewD / riskD : 0;
                  const riskAmt = bv > 0 && rv > 0 ? (bv * rv) / 100 : 0;
                  const cSize = activeInst?.contractSize || (decimals >= 4 ? 100000 : 100);
                  const lot = riskD > 0 ? riskAmt / (riskD * cSize) : 0;
                  return (
                    <div className="flex items-center justify-between px-2 py-1.5 rounded bg-[#050505] border border-[#302719] text-[11px] tabular-nums">
                      <span className="text-[#F5D76E]">1:{ratio.toFixed(2)}</span>
                      <span className="text-[#F5F5F5]">{lot < 0.1 ? lot.toFixed(3) : lot.toFixed(2)} lot</span>
                      <span className="text-[#00D68F]">+${(riskAmt * ratio).toFixed(2)}</span>
                      <span className="text-[#FF4D5A]">-${riskAmt.toFixed(2)}</span>
                    </div>
                  );
                })()}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setRrEditor(null)}
                    className="h-7 px-2.5 rounded border border-[#302719] text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="h-7 px-3 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] font-semibold cursor-pointer"
                  >
                    Save
                  </button>
                </div>
              </form>
            )}

            {/* Independent Stop Loss Editor Modal */}
            {slEditor && (
              <form
                onSubmit={handleSaveSLEditor}
                className="absolute top-16 left-1/2 -translate-x-1/2 z-40 w-[340px] rounded border border-[#FF4D5A] bg-[#0D0D0D] p-3 shadow-2xl space-y-2.5 text-xs font-mono"
              >
                <div className="flex items-center justify-between border-b border-[#302719] pb-1.5">
                  <span className="font-semibold text-[#FF4D5A]">Stop Loss & Invalidation Tool</span>
                  <button
                    type="button"
                    onClick={() => setSlEditor(null)}
                    className="text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSlEditor((p) => (p ? { ...p, side: 'LONG' } : p))}
                    className={`h-7 rounded border font-semibold cursor-pointer ${
                      slEditor.side === 'LONG'
                        ? 'border-[#00D68F] bg-[#00D68F]/20 text-[#00D68F]'
                        : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                    }`}
                  >
                    LONG SL
                  </button>
                  <button
                    type="button"
                    onClick={() => setSlEditor((p) => (p ? { ...p, side: 'SHORT' } : p))}
                    className={`h-7 rounded border font-semibold cursor-pointer ${
                      slEditor.side === 'SHORT'
                        ? 'border-[#FF4D5A] bg-[#FF4D5A]/20 text-[#FF4D5A]'
                        : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                    }`}
                  >
                    SHORT SL
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10px] text-[#FF4D5A]">Stop Loss Price</span>
                    <input
                      type="number"
                      step="any"
                      value={slEditor.slPrice}
                      onChange={(e) => setSlEditor((p) => (p ? { ...p, slPrice: e.target.value } : p))}
                      className="w-full h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] focus:outline-none focus:border-[#FF4D5A]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-[#F5D76E]">Entry Reference</span>
                    <input
                      type="number"
                      step="any"
                      value={slEditor.entryRef}
                      onChange={(e) => setSlEditor((p) => (p ? { ...p, entryRef: e.target.value } : p))}
                      className="w-full h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-[10px] text-[#A6A6A6]">Label</span>
                  <input
                    type="text"
                    value={slEditor.label}
                    onChange={(e) => setSlEditor((p) => (p ? { ...p, label: e.target.value } : p))}
                    className="w-full h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                  />
                </label>

                {(() => {
                  const previewEv = evaluateStopLossTool({
                    drawing: {
                      id: slEditor.id,
                      type: 'sl_tool',
                      side: slEditor.side,
                      slEntryPrice: Number(slEditor.entryRef) || undefined,
                      points: [{ time: Math.floor(Date.now() / 1000), price: Number(slEditor.slPrice) || 0 }],
                      color: '#FF4D5A',
                    },
                    candles: displayedCandles,
                    decimals,
                    instrument: activeInst,
                    technical,
                  });
                  if (!previewEv) return null;
                  return (
                    <div className="p-2 rounded bg-[#050505] border border-[#302719] space-y-1 text-[10px]">
                      <div className="flex justify-between text-[#F5F5F5]">
                        <span>Dist: {previewEv.distance.toFixed(decimals)} ({previewEv.pctDistance.toFixed(2)}%)</span>
                        <span>{previewEv.pips.toFixed(1)} pips</span>
                      </div>
                      {previewEv.atr14 > 0 && (
                        <div className="text-[#F5D76E]">
                          Edu Ref 1.5x ATR: {previewEv.atrRefSl.toFixed(decimals)} ({previewEv.atrMultiple.toFixed(2)}x ATR)
                        </div>
                      )}
                      {previewEv.swingRefPrice !== null && (
                        <div className="text-[#A6A6A6]">Struct Ref: {previewEv.swingRefLabel}</div>
                      )}
                      <div className={`font-sans leading-relaxed ${previewEv.isWrongSide ? 'text-[#FF4D5A]' : 'text-[#A6A6A6]'}`}>
                        {previewEv.invalidationExplanation}
                      </div>
                    </div>
                  );
                })()}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setSlEditor(null)}
                    className="h-7 px-2.5 rounded border border-[#302719] text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="h-7 px-3 rounded bg-[#FF4D5A] hover:bg-[#ff6672] text-[#050505] font-semibold cursor-pointer"
                  >
                    Save SL
                  </button>
                </div>
              </form>
            )}

            {/* Independent Take Profit Editor Modal */}
            {tpEditor && (
              <form
                onSubmit={handleSaveTPEditor}
                className="absolute top-16 left-1/2 -translate-x-1/2 z-40 w-[350px] rounded border border-[#00D68F] bg-[#0D0D0D] p-3 shadow-2xl space-y-2.5 text-xs font-mono"
              >
                <div className="flex items-center justify-between border-b border-[#302719] pb-1.5">
                  <span className="font-semibold text-[#00D68F]">Take Profit Target Engine</span>
                  <button
                    type="button"
                    onClick={() => setTpEditor(null)}
                    className="text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTpEditor((p) => (p ? { ...p, side: 'LONG' } : p))}
                    className={`h-7 rounded border font-semibold cursor-pointer ${
                      tpEditor.side === 'LONG'
                        ? 'border-[#00D68F] bg-[#00D68F]/20 text-[#00D68F]'
                        : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                    }`}
                  >
                    LONG TP
                  </button>
                  <button
                    type="button"
                    onClick={() => setTpEditor((p) => (p ? { ...p, side: 'SHORT' } : p))}
                    className={`h-7 rounded border font-semibold cursor-pointer ${
                      tpEditor.side === 'SHORT'
                        ? 'border-[#FF4D5A] bg-[#FF4D5A]/20 text-[#FF4D5A]'
                        : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                    }`}
                  >
                    SHORT TP
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10px] text-[#F5D76E]">Entry Reference</span>
                    <input
                      type="number"
                      step="any"
                      value={tpEditor.entryRef}
                      onChange={(e) => setTpEditor((p) => (p ? { ...p, entryRef: e.target.value } : p))}
                      className="w-full h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-[#FF4D5A]">SL Reference (for R:R)</span>
                    <input
                      type="number"
                      step="any"
                      placeholder="Optional"
                      value={tpEditor.slRef}
                      onChange={(e) => setTpEditor((p) => (p ? { ...p, slRef: e.target.value } : p))}
                      className="w-full h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] focus:outline-none focus:border-[#FF4D5A]"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <label className="space-y-1">
                    <span className="text-[10px] text-[#00D68F]">TP1</span>
                    <input
                      type="number"
                      step="any"
                      value={tpEditor.tp1}
                      onChange={(e) => setTpEditor((p) => (p ? { ...p, tp1: e.target.value } : p))}
                      className="w-full h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] focus:outline-none focus:border-[#00D68F]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-[#00D68F]">TP2</span>
                    <input
                      type="number"
                      step="any"
                      value={tpEditor.tp2}
                      onChange={(e) => setTpEditor((p) => (p ? { ...p, tp2: e.target.value } : p))}
                      className="w-full h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] focus:outline-none focus:border-[#00D68F]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-[#00D68F]">TP3</span>
                    <input
                      type="number"
                      step="any"
                      value={tpEditor.tp3}
                      onChange={(e) => setTpEditor((p) => (p ? { ...p, tp3: e.target.value } : p))}
                      className="w-full h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] focus:outline-none focus:border-[#00D68F]"
                    />
                  </label>
                </div>

                {(() => {
                  const target = combinedDrawings.find((d) => d.id === tpEditor.id);
                  const previewTp = evaluateTakeProfitTool({
                    drawing: {
                      id: tpEditor.id,
                      type: 'tp_tool',
                      side: tpEditor.side,
                      slRefPrice: Number(tpEditor.slRef) || undefined,
                      tp1: Number(tpEditor.tp1) || undefined,
                      tp2: Number(tpEditor.tp2) || undefined,
                      tp3: Number(tpEditor.tp3) || undefined,
                      points: [
                        { time: target?.points[0]?.time ?? Math.floor(Date.now() / 1000), price: Number(tpEditor.entryRef) || 0 },
                        { time: target?.points[1]?.time ?? Math.floor(Date.now() / 1000), price: Number(tpEditor.tp3) || 0 },
                      ],
                      color: '#00D68F',
                    },
                    candles: displayedCandles,
                    decimals,
                  });
                  if (!previewTp) return null;
                  return (
                    <div className="p-2 rounded bg-[#050505] border border-[#302719] space-y-1 text-[10px]">
                      <div className="flex justify-between text-[#00D68F]">
                        <span>Status: {previewTp.partialStatus}</span>
                        <span>
                          {previewTp.rr3 !== null ? `R:R 1:${previewTp.rr3.toFixed(2)}` : 'Set SL Ref for R:R'}
                        </span>
                      </div>
                      <div className="text-[#A6A6A6]">
                        {previewTp.histTotal > 0
                          ? `Historical Target Hit Rate: ${previewTp.histWins}/${previewTp.histTotal} (${previewTp.histWinRatePct}%)`
                          : 'Historical target rate requires >= 25 prior bars'}
                      </div>
                    </div>
                  );
                })()}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setTpEditor(null)}
                    className="h-7 px-2.5 rounded border border-[#302719] text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="h-7 px-3 rounded bg-[#00D68F] hover:bg-[#00f0a0] text-[#050505] font-semibold cursor-pointer"
                  >
                    Save TP
                  </button>
                </div>
              </form>
            )}

            {/* TradingView-style Right-Axis Countdown to Bar Close (Islamabad PKT) */}
            <div
              ref={countdownBadgeRef}
              style={{ opacity: 0 }}
              title={`Islamabad (PKT) Candle Close: ${candleTiming.closesAtPKT}`}
              className={`pointer-events-none absolute right-[2px] z-20 px-1.5 py-0.5 rounded-sm text-[10px] font-mono font-bold tabular-nums leading-tight shadow-md transition-opacity duration-150 flex items-center gap-1 ${
                lastCandle && lastCandle.close >= lastCandle.open
                  ? 'bg-[#00D68F] text-[#050505]'
                  : 'bg-[#FF4D5A] text-[#050505]'
              }`}
            >
              <span>{candleTiming.countdownText}</span>
              <span className="text-[8px] font-extrabold opacity-80">PKT</span>
            </div>

            <div ref={chartContainerRef} className="w-full h-full" />

            <canvas
              ref={canvasRef}
              onClick={handleCanvasClick}
              onDoubleClick={handleCanvasDoubleClick}
              onMouseDown={handleCanvasMouseDown}
              onMouseMove={handleCanvasMouseMove}
              onMouseUp={handleCanvasMouseUp}
              onMouseLeave={(e) => handleCanvasMouseUp(e)}
              onWheel={(e) => {
                if (!isCursorDrawTool(drawTool) && mouseWheelZoom) {
                  handleZoomByFactor(e.deltaY > 0 ? 1.16 : 0.86, e.clientX);
                }
              }}
              className={`absolute inset-0 w-full h-full z-10 ${
                isCursorDrawTool(drawTool)
                  ? 'pointer-events-none'
                  : 'pointer-events-auto cursor-crosshair'
              }`}
            />

            {/* Shift + Drag Marquee Selection Box */}
            {marqueeBox && (
              <div
                style={{
                  left: Math.min(marqueeBox.x1, marqueeBox.x2),
                  top: Math.min(marqueeBox.y1, marqueeBox.y2),
                  width: Math.max(2, Math.abs(marqueeBox.x2 - marqueeBox.x1)),
                  height: Math.max(2, Math.abs(marqueeBox.y2 - marqueeBox.y1)),
                }}
                className="pointer-events-none absolute z-25 border border-dashed border-[#D4AF37] bg-[#D4AF37]/12 rounded-sm"
              />
            )}

            {/* Inline Multi-Line Rich Text / Note Annotation Popover */}
            {textModal && (
              <form
                onSubmit={handleTextConfirm}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                style={{
                  left: Math.min(textModal.x, typeof window !== 'undefined' && window.innerWidth < 640 ? 64 : 360),
                  top: Math.max(16, textModal.y - 28),
                }}
                className="absolute z-40 w-72 space-y-2 p-2.5 rounded border border-[#D4AF37] bg-[#0D0D0D] shadow-2xl"
              >
                <div className="flex items-center justify-between text-[10px] font-mono text-[#F5D76E]">
                  <span>{textModal.editingId ? 'Edit Annotation Text' : 'Add Chart Text / Note'}</span>
                  <span className="text-[#A6A6A6]">Enter = New Line · Ctrl+Enter = Save</span>
                </div>
                <textarea
                  rows={4}
                  autoFocus
                  value={textDraft}
                  onChange={(e) => setTextDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setTextModal(null);
                      setTextDraft('');
                    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault();
                      handleTextConfirm(e as unknown as React.FormEvent);
                    }
                  }}
                  placeholder="Enter multi-line notes (OB, Liquidity Sweep, Targets)..."
                  className="w-full px-2.5 py-1.5 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37] resize-y leading-snug"
                />
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setTextModal(null);
                      setTextDraft('');
                    }}
                    className="h-7 px-2.5 rounded border border-[#302719] text-[#A6A6A6] hover:text-[#F5F5F5] text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="h-7 px-3 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-xs font-semibold cursor-pointer"
                  >
                    {textModal.editingId ? 'Save Text' : 'Add Text'}
                  </button>
                </div>
              </form>
            )}

            {toolInstruction && (
              <div className="absolute bottom-3 left-3 z-20 flex items-center gap-2 px-3 py-1 rounded bg-[#0D0D0D] border border-[#D4AF37] text-xs font-mono text-[#F5D76E]">
                <span>{toolInstruction}</span>
                {(drawTool === 'path' || drawTool === 'polyline') && draftPoints.length >= 2 && (
                  <button
                    type="button"
                    onClick={handleCanvasDoubleClick}
                    className="px-2 py-0.5 rounded bg-[#D4AF37] text-[#050505] text-[10px] font-semibold cursor-pointer"
                  >
                    Finish
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Extra Multi-Chart Split Panes (2 or 4 layout) */}
          {layoutCount >= 2 &&
            extraPanes.slice(0, layoutCount === 2 ? 1 : 3).map((pane) => (
              <MiniChartPane
                key={pane.id}
                paneId={pane.id}
                symbol={pane.symbol}
                timeframe={pane.timeframe}
                instruments={instruments}
                theme={chartTheme}
                showGrid={chartSettings.showGrid}
                onUpdatePane={(nextSym, nextTf) =>
                  setExtraPanes((prev) =>
                    prev.map((p) => (p.id === pane.id ? { ...p, symbol: nextSym, timeframe: nextTf } : p))
                  )
                }
                onPromotePrimary={(sym, tf) => {
                  onSymbolChange(sym);
                  onTimeframeChange(tf);
                }}
              />
            ))}
        </div>
      </div>

      <ChartThemeCustomizerModal
        open={themeModalOpen}
        onClose={() => setThemeModalOpen(false)}
        theme={chartTheme}
        onChange={handleThemeChange}
      />

      <DrawingPropertiesPanel
        open={propertiesPanelOpen && selectedDrawingsList.length > 0}
        drawings={selectedDrawingsList}
        decimals={decimals}
        canPasteStyle={Boolean(copiedStyle)}
        onPatch={updateDrawingsByIds}
        onCopyStyle={handleCopyStyle}
        onPasteStyle={handlePasteStyle}
        onBringToFront={handleBringToFront}
        onSendToBack={handleSendToBack}
        onMoveLayer={moveDrawingLayer}
        onCancelRestore={restoreDrawingsSnapshot}
        onClose={closePropertiesPanelWithCommit}
      />

      <DrawingDefaultsModal
        open={defaultsModalOpen}
        onClose={() => setDefaultsModalOpen(false)}
      />
    </div>
  );
}
