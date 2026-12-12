import type {
  ChartDrawing,
  ChartDrawingType,
  DrawingLineStyle,
  DrawingToolStyleDefault,
  FibLevelConfig,
} from '../types/trading';

const TOOL_DEFAULTS_STORAGE_KEY = 'ah_drawing_tool_defaults_v1';
const PALETTE_STORAGE_KEY = 'ah_drawing_palette_v1';

export const PRESET_DRAWING_COLORS: string[] = [
  '#D4AF37',
  '#F5D76E',
  '#FFD700',
  '#00D68F',
  '#FF4D5A',
  '#38BDF8',
  '#A78BFA',
  '#FB923C',
  '#F472B6',
  '#FFFFFF',
  '#A6A6A6',
  '#475569',
];

export const DEFAULT_FIB_RETRACEMENT_LEVELS: FibLevelConfig[] = [
  { value: 0, label: '0%', color: '#A6A6A6', enabled: true, lineStyle: 'solid', thickness: 1 },
  { value: 0.236, label: '23.6%', color: '#38BDF8', enabled: true, lineStyle: 'solid', thickness: 1 },
  { value: 0.382, label: '38.2%', color: '#00D68F', enabled: true, lineStyle: 'solid', thickness: 1 },
  { value: 0.5, label: '50.0%', color: '#FFD700', enabled: true, lineStyle: 'solid', thickness: 1.5 },
  { value: 0.618, label: '61.8%', color: '#D4AF37', enabled: true, lineStyle: 'solid', thickness: 1.8 },
  { value: 0.786, label: '78.6%', color: '#FB923C', enabled: true, lineStyle: 'solid', thickness: 1 },
  { value: 1, label: '100%', color: '#A6A6A6', enabled: true, lineStyle: 'solid', thickness: 1 },
  { value: -0.272, label: '-27.2%', color: '#A78BFA', enabled: false, lineStyle: 'dashed', thickness: 1 },
  { value: 1.272, label: '127.2%', color: '#F472B6', enabled: false, lineStyle: 'dashed', thickness: 1 },
  { value: 1.618, label: '161.8%', color: '#FF4D5A', enabled: false, lineStyle: 'dashed', thickness: 1 },
];

export const DEFAULT_FIB_EXTENSION_LEVELS: FibLevelConfig[] = [
  { value: 0, label: '0.000', color: '#A6A6A6', enabled: true, lineStyle: 'solid', thickness: 1 },
  { value: 0.382, label: '0.382', color: '#38BDF8', enabled: true, lineStyle: 'solid', thickness: 1 },
  { value: 0.5, label: '0.500', color: '#F5D76E', enabled: true, lineStyle: 'solid', thickness: 1 },
  { value: 0.618, label: '0.618', color: '#00D68F', enabled: true, lineStyle: 'solid', thickness: 1.3 },
  { value: 0.786, label: '0.786', color: '#FB923C', enabled: true, lineStyle: 'solid', thickness: 1 },
  { value: 1, label: '1.000', color: '#D4AF37', enabled: true, lineStyle: 'solid', thickness: 1.6 },
  { value: 1.272, label: '1.272', color: '#A78BFA', enabled: true, lineStyle: 'dashed', thickness: 1.2 },
  { value: 1.618, label: '1.618', color: '#FFD700', enabled: true, lineStyle: 'solid', thickness: 1.8 },
  { value: 2.618, label: '2.618', color: '#FF4D5A', enabled: true, lineStyle: 'dashed', thickness: 1.2 },
];

export const DEFAULT_FIB_FAN_ARC_LEVELS: FibLevelConfig[] = [
  { value: 0.236, label: '23.6%', color: '#38BDF8', enabled: false, lineStyle: 'dashed', thickness: 1 },
  { value: 0.382, label: '38.2%', color: '#00D68F', enabled: true, lineStyle: 'dashed', thickness: 1.2 },
  { value: 0.5, label: '50.0%', color: '#FFD700', enabled: true, lineStyle: 'solid', thickness: 1.5 },
  { value: 0.618, label: '61.8%', color: '#D4AF37', enabled: true, lineStyle: 'solid', thickness: 1.6 },
  { value: 0.786, label: '78.6%', color: '#FB923C', enabled: true, lineStyle: 'dashed', thickness: 1.2 },
];

export interface DrawingPalettePrefs {
  recentColors: string[];
  customSwatches: string[];
}

export function normalizeHex(input: string): string | null {
  const cleaned = input.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = cleaned[0];
    const g = cleaned[1];
    const b = cleaned[2];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return null;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const norm = normalizeHex(hex) || '#D4AF37';
  const raw = norm.slice(1);
  return {
    r: parseInt(raw.slice(0, 2), 16),
    g: parseInt(raw.slice(2, 4), 16),
    b: parseInt(raw.slice(4, 6), 16),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export function applyCanvasDashStyle(
  ctx: CanvasRenderingContext2D,
  style?: DrawingLineStyle,
  thickness = 1.5
) {
  const scale = Math.max(1, thickness * 0.8);
  if (style === 'dashed') {
    ctx.setLineDash([6 * scale, 4 * scale]);
  } else if (style === 'dotted') {
    ctx.setLineDash([2, 3.2]);
  } else if (style === 'dashdot') {
    ctx.setLineDash([8 * scale, 3 * scale, 2, 3 * scale]);
  } else {
    ctx.setLineDash([]);
  }
}

export function cloneFibLevels(levels?: FibLevelConfig[]): FibLevelConfig[] | undefined {
  return levels ? levels.map((lvl) => ({ ...lvl })) : undefined;
}

export function getBaseDefaultStyleForTool(type: ChartDrawingType): DrawingToolStyleDefault {
  const isBullBox =
    type === 'ict_bull_ob' || type === 'smc_demand' || type === 'tp_tool';
  const isBearBox =
    type === 'ict_bear_ob' || type === 'smc_supply' || type === 'sl_tool';

  const baseColor = isBullBox
    ? '#00D68F'
    : isBearBox
    ? '#FF4D5A'
    : type === 'short_pos'
    ? '#FF4D5A'
    : type === 'long_pos'
    ? '#00D68F'
    : '#D4AF37';

  const isFibRetrace = type === 'fibonacci';
  const isFibExt = type === 'fib_extension' || type === 'fib_trend_extension';
  const isFibFanOrArc = type === 'fib_fan' || type === 'fib_arc';

  const defaultLineStyle: DrawingLineStyle =
    type === 'horizontal' || type === 'vertical' || type === 'cross_line' || type === 'fib_timezone'
      ? 'dashed'
      : 'solid';

  return {
    color: baseColor,
    fillColor: baseColor,
    borderColor: baseColor,
    thickness: type === 'highlighter' ? 12 : type === 'sl_tool' ? 1.8 : 1.5,
    lineStyle: defaultLineStyle,
    fillOpacity: type === 'tp_tool' ? 0.13 : type === 'gann_box' ? 0.08 : 0.14,
    borderOpacity: 1,
    fillEnabled: true,
    borderEnabled: true,
    extendLeft: false,
    extendRight: type === 'horizontal_channel' ? true : false,
    extendBoth: type === 'extended' || type === 'horizontal_channel',
    showLabel: true,
    showText: true,
    showPriceLevels: true,
    showMeasurements: true,
    fontSize: 10,
    fontWeight: 'normal',
    textColor: baseColor,
    textBgColor: '#0D0D0D',
    textBgOpacity: 0.88,
    textAlign: 'left',
    labelPosition: 'left',
    ...(isFibRetrace
      ? {
          fibLevelsConfig: cloneFibLevels(DEFAULT_FIB_RETRACEMENT_LEVELS),
          fibBackgroundFill: true,
          fibFillOpacity: 0.07,
        }
      : {}),
    ...(isFibExt
      ? {
          fibLevelsConfig: cloneFibLevels(DEFAULT_FIB_EXTENSION_LEVELS),
          fibBackgroundFill: true,
          fibFillOpacity: 0.06,
        }
      : {}),
    ...(isFibFanOrArc
      ? {
          fibLevelsConfig: cloneFibLevels(DEFAULT_FIB_FAN_ARC_LEVELS),
          fibBackgroundFill: false,
          fibFillOpacity: 0.06,
        }
      : {}),
  };
}

export function loadAllToolDefaults(): Partial<Record<ChartDrawingType, DrawingToolStyleDefault>> {
  try {
    const raw = localStorage.getItem(TOOL_DEFAULTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getDefaultStyleForTool(type: ChartDrawingType): DrawingToolStyleDefault {
  const base = getBaseDefaultStyleForTool(type);
  const all = loadAllToolDefaults();
  const saved = all[type];
  if (!saved) return base;
  return {
    ...base,
    ...saved,
    fibLevelsConfig: saved.fibLevelsConfig
      ? cloneFibLevels(saved.fibLevelsConfig)
      : cloneFibLevels(base.fibLevelsConfig),
  };
}

export function saveToolDefault(
  type: ChartDrawingType,
  patch: Partial<DrawingToolStyleDefault>
): DrawingToolStyleDefault {
  const all = loadAllToolDefaults();
  const next: DrawingToolStyleDefault = {
    ...getDefaultStyleForTool(type),
    ...patch,
    ...(patch.fibLevelsConfig ? { fibLevelsConfig: cloneFibLevels(patch.fibLevelsConfig) } : {}),
  };
  all[type] = next;
  try {
    localStorage.setItem(TOOL_DEFAULTS_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // ignore storage quota
  }
  return next;
}

export function resetToolDefault(type: ChartDrawingType): DrawingToolStyleDefault {
  const all = loadAllToolDefaults();
  delete all[type];
  try {
    localStorage.setItem(TOOL_DEFAULTS_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // ignore
  }
  return getBaseDefaultStyleForTool(type);
}

export function resetAllToolDefaults(): void {
  try {
    localStorage.removeItem(TOOL_DEFAULTS_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function loadPalettePrefs(): DrawingPalettePrefs {
  try {
    const raw = localStorage.getItem(PALETTE_STORAGE_KEY);
    if (!raw) return { recentColors: [], customSwatches: [] };
    const parsed = JSON.parse(raw) as Partial<DrawingPalettePrefs>;
    return {
      recentColors: Array.isArray(parsed.recentColors) ? parsed.recentColors.slice(0, 12) : [],
      customSwatches: Array.isArray(parsed.customSwatches) ? parsed.customSwatches.slice(0, 16) : [],
    };
  } catch {
    return { recentColors: [], customSwatches: [] };
  }
}

function savePalettePrefs(prefs: DrawingPalettePrefs) {
  try {
    localStorage.setItem(PALETTE_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function pushRecentColor(hex: string): DrawingPalettePrefs {
  const norm = normalizeHex(hex);
  const prefs = loadPalettePrefs();
  if (!norm) return prefs;
  const next: DrawingPalettePrefs = {
    ...prefs,
    recentColors: [norm, ...prefs.recentColors.filter((c) => c !== norm)].slice(0, 10),
  };
  savePalettePrefs(next);
  return next;
}

export function addCustomSwatch(hex: string): DrawingPalettePrefs {
  const norm = normalizeHex(hex);
  const prefs = loadPalettePrefs();
  if (!norm) return prefs;
  if (prefs.customSwatches.includes(norm)) return prefs;
  const next: DrawingPalettePrefs = {
    ...prefs,
    customSwatches: [...prefs.customSwatches, norm].slice(-12),
  };
  savePalettePrefs(next);
  return next;
}

export function removeCustomSwatch(hex: string): DrawingPalettePrefs {
  const norm = normalizeHex(hex) || hex;
  const prefs = loadPalettePrefs();
  const next: DrawingPalettePrefs = {
    ...prefs,
    customSwatches: prefs.customSwatches.filter((c) => c !== norm),
  };
  savePalettePrefs(next);
  return next;
}

export interface CopyableDrawingStyle {
  color: string;
  fillColor?: string;
  borderColor?: string;
  fillEnabled?: boolean;
  borderEnabled?: boolean;
  borderOpacity?: number;
  thickness?: number;
  lineStyle?: DrawingLineStyle;
  fillOpacity?: number;
  extendLeft?: boolean;
  extendRight?: boolean;
  extendBoth?: boolean;
  showLabel?: boolean;
  showText?: boolean;
  showPriceLevels?: boolean;
  showMeasurements?: boolean;
  fontSize?: number;
  fontWeight?: 'normal' | 'bold';
  textColor?: string;
  textBgColor?: string;
  textBgOpacity?: number;
  textAlign?: 'left' | 'center' | 'right';
  labelPosition?: 'left' | 'center' | 'right';
  fibLevelsConfig?: FibLevelConfig[];
  fibBackgroundFill?: boolean;
  fibFillOpacity?: number;
}

export function extractCopyableStyle(d: ChartDrawing): CopyableDrawingStyle {
  return {
    color: d.color,
    fillColor: d.fillColor,
    borderColor: d.borderColor,
    fillEnabled: d.fillEnabled,
    borderEnabled: d.borderEnabled,
    borderOpacity: d.borderOpacity,
    thickness: d.thickness,
    lineStyle: d.lineStyle,
    fillOpacity: d.fillOpacity,
    extendLeft: d.extendLeft,
    extendRight: d.extendRight,
    extendBoth: d.extendBoth,
    showLabel: d.showLabel,
    showText: d.showText,
    showPriceLevels: d.showPriceLevels,
    showMeasurements: d.showMeasurements,
    fontSize: d.fontSize,
    fontWeight: d.fontWeight,
    textColor: d.textColor,
    textBgColor: d.textBgColor,
    textBgOpacity: d.textBgOpacity,
    textAlign: d.textAlign,
    labelPosition: d.labelPosition,
    fibLevelsConfig: cloneFibLevels(d.fibLevelsConfig),
    fibBackgroundFill: d.fibBackgroundFill,
    fibFillOpacity: d.fibFillOpacity,
  };
}

export function applyCopiedStyleToDrawing(
  drawing: ChartDrawing,
  copied: CopyableDrawingStyle
): Partial<ChartDrawing> {
  const patch: Partial<ChartDrawing> = {
    color: copied.color,
    fillColor: copied.fillColor ?? copied.color,
    borderColor: copied.borderColor ?? copied.color,
    fillEnabled: copied.fillEnabled,
    borderEnabled: copied.borderEnabled,
    borderOpacity: copied.borderOpacity,
    thickness: copied.thickness,
    lineStyle: copied.lineStyle,
    fillOpacity: copied.fillOpacity,
    extendLeft: copied.extendLeft,
    extendRight: copied.extendRight,
    extendBoth: copied.extendBoth,
    showLabel: copied.showLabel,
    showText: copied.showText,
    showPriceLevels: copied.showPriceLevels,
    showMeasurements: copied.showMeasurements,
    fontSize: copied.fontSize,
    fontWeight: copied.fontWeight,
    textColor: copied.textColor,
    textBgColor: copied.textBgColor,
    textBgOpacity: copied.textBgOpacity,
    textAlign: copied.textAlign,
    labelPosition: copied.labelPosition,
  };
  if (
    copied.fibLevelsConfig &&
    (drawing.type === 'fibonacci' ||
      drawing.type === 'fib_extension' ||
      drawing.type === 'fib_trend_extension' ||
      drawing.type === 'fib_fan' ||
      drawing.type === 'fib_arc')
  ) {
    patch.fibLevelsConfig = cloneFibLevels(copied.fibLevelsConfig);
    patch.fibBackgroundFill = copied.fibBackgroundFill;
    patch.fibFillOpacity = copied.fibFillOpacity;
  }
  return patch;
}

export function buildDrawingInitialStyle(
  type: ChartDrawingType,
  activeToolbarColor?: string
): Partial<ChartDrawing> {
  const allSaved = loadAllToolDefaults();
  const hasSavedOverride = Boolean(allSaved[type]);
  const def = getDefaultStyleForTool(type);
  const chosenColor =
    hasSavedOverride
      ? def.color
      : activeToolbarColor && activeToolbarColor !== '#D4AF37'
      ? activeToolbarColor
      : def.color;

  return {
    color: chosenColor,
    fillColor: hasSavedOverride ? def.fillColor ?? chosenColor : chosenColor,
    borderColor: hasSavedOverride ? def.borderColor ?? chosenColor : chosenColor,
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
    textColor: hasSavedOverride ? def.textColor ?? chosenColor : chosenColor,
    textBgColor: def.textBgColor ?? '#0D0D0D',
    textBgOpacity: def.textBgOpacity ?? 0.88,
    textAlign: def.textAlign ?? 'left',
    labelPosition: def.labelPosition,
    ...(def.fibLevelsConfig ? { fibLevelsConfig: cloneFibLevels(def.fibLevelsConfig) } : {}),
    ...(def.fibBackgroundFill !== undefined ? { fibBackgroundFill: def.fibBackgroundFill } : {}),
    ...(def.fibFillOpacity !== undefined ? { fibFillOpacity: def.fibFillOpacity } : {}),
  };
}
