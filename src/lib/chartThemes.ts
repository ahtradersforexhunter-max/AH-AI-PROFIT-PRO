import type { ChartColorThemeConfig, ChartThemeId } from '../types/trading';

export const CHART_THEME_PRESETS: Record<ChartThemeId, ChartColorThemeConfig> = {
  institutional_dark: {
    id: 'institutional_dark',
    name: 'Institutional Dark (Gold)',
    bullishCandle: '#00D68F',
    bearishCandle: '#FF4D5A',
    bullishBorder: '#00D68F',
    bearishBorder: '#FF4D5A',
    bullishWick: '#00E09A',
    bearishWick: '#FF636E',
    chartBg: '#050505',
    gridLines: '#171717',
    textColor: '#A6A6A6',
    crosshairColor: '#D4AF37',
    priceLineColor: '#D4AF37',
    volumeColor: '#D4AF37',
    supportColor: '#00D68F',
    resistanceColor: '#FF4D5A',
    trendlineColor: '#D4AF37',
    supplyZoneColor: '#FF4D5A',
    demandZoneColor: '#00D68F',
  },
  ict_dark: {
    id: 'ict_dark',
    name: 'ICT Dark',
    bullishCandle: '#D4AF37',
    bearishCandle: '#404040',
    bullishBorder: '#F5D76E',
    bearishBorder: '#666666',
    bullishWick: '#F5D76E',
    bearishWick: '#7A7A7A',
    chartBg: '#070707',
    gridLines: '#181510',
    textColor: '#B5B0A6',
    crosshairColor: '#F5D76E',
    priceLineColor: '#D4AF37',
    volumeColor: '#9C7925',
    supportColor: '#00D68F',
    resistanceColor: '#FF4D5A',
    trendlineColor: '#F5D76E',
    supplyZoneColor: '#FF4D5A',
    demandZoneColor: '#00D68F',
  },
  midnight_blue: {
    id: 'midnight_blue',
    name: 'Midnight Blue',
    bullishCandle: '#00D68F',
    bearishCandle: '#FF4D5A',
    bullishBorder: '#00D68F',
    bearishBorder: '#FF4D5A',
    bullishWick: '#2BE4A6',
    bearishWick: '#FF6874',
    chartBg: '#070B14',
    gridLines: '#141D2E',
    textColor: '#94A3B8',
    crosshairColor: '#D4AF37',
    priceLineColor: '#F5D76E',
    volumeColor: '#3B82F6',
    supportColor: '#00D68F',
    resistanceColor: '#FF4D5A',
    trendlineColor: '#F5D76E',
    supplyZoneColor: '#FF4D5A',
    demandZoneColor: '#00D68F',
  },
  pure_black: {
    id: 'pure_black',
    name: 'Pure Black',
    bullishCandle: '#00D68F',
    bearishCandle: '#FF4D5A',
    bullishBorder: '#00D68F',
    bearishBorder: '#FF4D5A',
    bullishWick: '#00D68F',
    bearishWick: '#FF4D5A',
    chartBg: '#000000',
    gridLines: '#111111',
    textColor: '#999999',
    crosshairColor: '#FFD700',
    priceLineColor: '#D4AF37',
    volumeColor: '#737373',
    supportColor: '#00D68F',
    resistanceColor: '#FF4D5A',
    trendlineColor: '#FFD700',
    supplyZoneColor: '#FF4D5A',
    demandZoneColor: '#00D68F',
  },
  professional_light: {
    id: 'professional_light',
    name: 'Professional Light',
    bullishCandle: '#006B47',
    bearishCandle: '#B91C1C',
    bullishBorder: '#004D33',
    bearishBorder: '#88131D',
    bullishWick: '#00573A',
    bearishWick: '#991B1B',
    chartBg: '#FFFFFF',
    gridLines: '#D1C7B0',
    textColor: '#09090B',
    crosshairColor: '#7A5300',
    priceLineColor: '#7A5300',
    volumeColor: '#8F6500',
    supportColor: '#006B47',
    resistanceColor: '#B91C1C',
    trendlineColor: '#7A5300',
    supplyZoneColor: '#B91C1C',
    demandZoneColor: '#006B47',
  },
};

export const DEFAULT_CHART_THEME: ChartColorThemeConfig = CHART_THEME_PRESETS.institutional_dark;

const THEME_STORAGE_KEY = 'ah_trading_chart_theme_v1';

export function loadSavedChartTheme(): ChartColorThemeConfig {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (!raw) return DEFAULT_CHART_THEME;
    const parsed = JSON.parse(raw) as Partial<ChartColorThemeConfig>;
    return { ...DEFAULT_CHART_THEME, ...parsed };
  } catch {
    return DEFAULT_CHART_THEME;
  }
}

export function saveChartTheme(theme: ChartColorThemeConfig): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(theme));
  } catch {
    // Ignore storage quota errors
  }
}
