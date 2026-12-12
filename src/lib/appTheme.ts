export type AppThemeMode = 'dark' | 'light';

export const APP_THEME_STORAGE_KEY = 'ah_trading_theme_mode_v1';
export const APP_THEME_CHANGE_EVENT = 'ah-trading-theme-mode-change';

export function loadAppThemeMode(): AppThemeMode {
  try {
    const raw = localStorage.getItem(APP_THEME_STORAGE_KEY);
    return raw === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function applyAppThemeMode(mode: AppThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', mode);
  if (mode === 'dark') {
    root.classList.add('dark');
    root.classList.remove('light');
  } else {
    root.classList.remove('dark');
    root.classList.add('light');
  }

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', mode === 'light' ? '#F3F4F6' : '#080808');
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<AppThemeMode>(APP_THEME_CHANGE_EVENT, { detail: mode }));
  }
}

export function saveAppThemeMode(mode: AppThemeMode): void {
  try {
    localStorage.setItem(APP_THEME_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota errors
  }
  applyAppThemeMode(mode);
}
