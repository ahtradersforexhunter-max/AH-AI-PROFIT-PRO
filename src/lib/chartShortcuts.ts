export type ChartShortcutAction =
  | 'undo'
  | 'redo'
  | 'deleteSelected'
  | 'copyDrawing'
  | 'pasteDrawing'
  | 'duplicateDrawing'
  | 'copyStyle'
  | 'pasteStyle'
  | 'selectAllDrawings'
  | 'escapeCancel'
  | 'nudgeLeft'
  | 'nudgeRight'
  | 'nudgeUp'
  | 'nudgeDown'
  | 'zoomIn'
  | 'zoomOut'
  | 'cursorTool'
  | 'trendlineTool'
  | 'horizontalTool'
  | 'verticalTool'
  | 'rectTool'
  | 'fibTool'
  | 'textTool'
  | 'longPosTool'
  | 'shortPosTool'
  | 'magnetToggle'
  | 'hideDrawingsToggle';

export interface ChartShortcutDefinition {
  action: ChartShortcutAction;
  label: string;
  category: 'Editing' | 'Navigation' | 'Tools' | 'View';
  defaultCombo: string;
  secondaryCombo?: string;
}

export const CHART_SHORTCUT_DEFINITIONS: ChartShortcutDefinition[] = [
  { action: 'undo', label: 'Undo Last Drawing Action', category: 'Editing', defaultCombo: 'Ctrl+Z' },
  { action: 'redo', label: 'Redo Drawing Action', category: 'Editing', defaultCombo: 'Ctrl+Y', secondaryCombo: 'Ctrl+Shift+Z' },
  { action: 'deleteSelected', label: 'Delete Selected Drawings', category: 'Editing', defaultCombo: 'Delete', secondaryCombo: 'Backspace' },
  { action: 'copyDrawing', label: 'Copy Selected Drawings', category: 'Editing', defaultCombo: 'Ctrl+C' },
  { action: 'pasteDrawing', label: 'Paste Copied Drawings', category: 'Editing', defaultCombo: 'Ctrl+V' },
  { action: 'duplicateDrawing', label: 'Duplicate Selected Drawings', category: 'Editing', defaultCombo: 'Ctrl+D' },
  { action: 'copyStyle', label: 'Copy Drawing Style', category: 'Editing', defaultCombo: 'Alt+Shift+C' },
  { action: 'pasteStyle', label: 'Paste Drawing Style', category: 'Editing', defaultCombo: 'Alt+Shift+V' },
  { action: 'selectAllDrawings', label: 'Select All Drawings', category: 'Editing', defaultCombo: 'Ctrl+A' },
  { action: 'escapeCancel', label: 'Cancel / Clear Selection', category: 'Editing', defaultCombo: 'Escape' },
  { action: 'nudgeLeft', label: 'Nudge Left / Pan Left', category: 'Navigation', defaultCombo: 'ArrowLeft' },
  { action: 'nudgeRight', label: 'Nudge Right / Pan Right', category: 'Navigation', defaultCombo: 'ArrowRight' },
  { action: 'nudgeUp', label: 'Nudge Selected Up', category: 'Navigation', defaultCombo: 'ArrowUp' },
  { action: 'nudgeDown', label: 'Nudge Selected Down', category: 'Navigation', defaultCombo: 'ArrowDown' },
  { action: 'zoomIn', label: 'Zoom Chart In', category: 'Navigation', defaultCombo: '=' },
  { action: 'zoomOut', label: 'Zoom Chart Out', category: 'Navigation', defaultCombo: '-' },
  { action: 'cursorTool', label: 'Cursor / Select Tool', category: 'Tools', defaultCombo: 'V' },
  { action: 'trendlineTool', label: 'Trendline Tool', category: 'Tools', defaultCombo: 'Alt+T' },
  { action: 'horizontalTool', label: 'Horizontal Line Tool', category: 'Tools', defaultCombo: 'Alt+H' },
  { action: 'verticalTool', label: 'Vertical Line Tool', category: 'Tools', defaultCombo: 'Alt+I' },
  { action: 'rectTool', label: 'Rectangle Zone Tool', category: 'Tools', defaultCombo: 'Alt+R' },
  { action: 'fibTool', label: 'Fib Retracement Tool', category: 'Tools', defaultCombo: 'Alt+F' },
  { action: 'textTool', label: 'Text Annotation Tool', category: 'Tools', defaultCombo: 'Alt+N' },
  { action: 'longPosTool', label: 'Long Position (R:R) Tool', category: 'Tools', defaultCombo: 'Alt+L' },
  { action: 'shortPosTool', label: 'Short Position (R:R) Tool', category: 'Tools', defaultCombo: 'Alt+S' },
  { action: 'magnetToggle', label: 'Toggle OHLC Magnet Snap', category: 'View', defaultCombo: 'M' },
  { action: 'hideDrawingsToggle', label: 'Hide / Show All Drawings', category: 'View', defaultCombo: 'H' },
];

export type ChartShortcutBindings = Record<ChartShortcutAction, string>;

const SHORTCUT_STORAGE_KEY = 'ah_chart_shortcuts_v1';
export const CHART_SHORTCUTS_CHANGE_EVENT = 'ah-chart-shortcuts-changed';

export function getDefaultChartShortcuts(): ChartShortcutBindings {
  const out = {} as ChartShortcutBindings;
  for (const def of CHART_SHORTCUT_DEFINITIONS) {
    out[def.action] = def.defaultCombo;
  }
  return out;
}

export function normalizeShortcutCombo(combo: string): string {
  const parts = combo
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return '';

  let ctrl = false;
  let alt = false;
  let shift = false;
  let key = '';

  for (const raw of parts) {
    const low = raw.toLowerCase();
    if (low === 'ctrl' || low === 'control' || low === 'cmd' || low === 'meta' || low === 'cmdorctrl') {
      ctrl = true;
    } else if (low === 'alt' || low === 'option') {
      alt = true;
    } else if (low === 'shift') {
      shift = true;
    } else if (low === 'esc' || low === 'escape') {
      key = 'Escape';
    } else if (low === 'del' || low === 'delete') {
      key = 'Delete';
    } else if (low === 'backspace') {
      key = 'Backspace';
    } else if (low === 'arrowleft' || low === 'left') {
      key = 'ArrowLeft';
    } else if (low === 'arrowright' || low === 'right') {
      key = 'ArrowRight';
    } else if (low === 'arrowup' || low === 'up') {
      key = 'ArrowUp';
    } else if (low === 'arrowdown' || low === 'down') {
      key = 'ArrowDown';
    } else if (low === 'plus') {
      key = '+';
    } else if (low === 'space' || low === ' ') {
      key = 'Space';
    } else if (raw.length === 1) {
      key = raw.toUpperCase();
    } else {
      key = raw.charAt(0).toUpperCase() + raw.slice(1);
    }
  }

  if (!key) return '';
  const mods: string[] = [];
  if (ctrl) mods.push('Ctrl');
  if (alt) mods.push('Alt');
  if (shift) mods.push('Shift');
  mods.push(key);
  return mods.join('+');
}

export function loadChartShortcuts(): ChartShortcutBindings {
  const defaults = getDefaultChartShortcuts();
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(SHORTCUT_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<Record<ChartShortcutAction, string>>;
    const next: ChartShortcutBindings = { ...defaults };
    for (const def of CHART_SHORTCUT_DEFINITIONS) {
      const candidate = parsed?.[def.action];
      if (typeof candidate === 'string' && candidate.trim()) {
        const norm = normalizeShortcutCombo(candidate);
        if (norm) next[def.action] = norm;
      }
    }
    return next;
  } catch {
    return defaults;
  }
}

export function saveChartShortcuts(bindings: ChartShortcutBindings): ChartShortcutBindings {
  const defaults = getDefaultChartShortcuts();
  const next: ChartShortcutBindings = { ...defaults };
  for (const def of CHART_SHORTCUT_DEFINITIONS) {
    const norm = normalizeShortcutCombo(bindings[def.action] || def.defaultCombo);
    next[def.action] = norm || def.defaultCombo;
  }
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(SHORTCUT_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(CHART_SHORTCUTS_CHANGE_EVENT, { detail: next }));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function resetAllChartShortcuts(): ChartShortcutBindings {
  const defaults = getDefaultChartShortcuts();
  return saveChartShortcuts(defaults);
}

export function findShortcutConflict(
  action: ChartShortcutAction,
  combo: string,
  bindings: ChartShortcutBindings
): ChartShortcutDefinition | null {
  const norm = normalizeShortcutCombo(combo);
  if (!norm) return null;
  for (const def of CHART_SHORTCUT_DEFINITIONS) {
    if (def.action === action) continue;
    if (normalizeShortcutCombo(bindings[def.action] || def.defaultCombo) === norm) {
      return def;
    }
  }
  return null;
}

export function eventToShortcutCombo(e: KeyboardEvent): string | null {
  const key = e.key;
  if (
    key === 'Control' ||
    key === 'Shift' ||
    key === 'Alt' ||
    key === 'Meta' ||
    key === 'CapsLock' ||
    key === 'Tab'
  ) {
    return null;
  }
  const mods: string[] = [];
  if (e.ctrlKey || e.metaKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');

  let normalizedKey = key;
  if (key === ' ') normalizedKey = 'Space';
  else if (key.length === 1) normalizedKey = key.toUpperCase();

  return normalizeShortcutCombo([...mods, normalizedKey].join('+'));
}

export function matchesShortcutCombo(e: KeyboardEvent, combo: string, allowShiftWildcard = false): boolean {
  const norm = normalizeShortcutCombo(combo);
  if (!norm) return false;
  const parts = norm.split('+');
  const targetKey = parts[parts.length - 1];
  const needCtrl = parts.includes('Ctrl');
  const needAlt = parts.includes('Alt');
  const needShift = parts.includes('Shift');

  const hasCtrl = e.ctrlKey || e.metaKey;
  const hasAlt = e.altKey;
  const hasShift = e.shiftKey;

  if (hasCtrl !== needCtrl || hasAlt !== needAlt) return false;
  if (!allowShiftWildcard && hasShift !== needShift) return false;

  const eventKey =
    e.key === ' '
      ? 'Space'
      : e.key.length === 1
      ? e.key.toUpperCase()
      : e.key;

  if (targetKey === '=' && (eventKey === '=' || eventKey === '+')) return true;
  return eventKey.toLowerCase() === targetKey.toLowerCase();
}

export function isShortcutBlockedTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"], input, textarea, select'));
}

export function isBrowserReservedCombo(e: KeyboardEvent): boolean {
  const key = e.key.toLowerCase();
  if (key === 'f5' || key === 'f11' || key === 'f12') return true;
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    if (key === 'r' || key === 'w' || key === 't' || key === 'n' || key === 'l') return true;
    if (e.shiftKey && (key === 'i' || key === 'j' || key === 'c' || key === 'r')) return true;
  }
  return false;
}

export function formatShortcutDisplay(combo: string): string {
  const norm = normalizeShortcutCombo(combo);
  if (!norm) return 'Unbound';
  return norm
    .replace('ArrowLeft', '←')
    .replace('ArrowRight', '→')
    .replace('ArrowUp', '↑')
    .replace('ArrowDown', '↓')
    .replace('Delete', 'Del');
}
