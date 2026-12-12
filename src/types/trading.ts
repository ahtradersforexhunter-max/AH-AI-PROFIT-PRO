export type AssetCategory = 'GOLD' | 'FOREX' | 'CRYPTO' | 'INDEX';

export type Timeframe =
  | '1m'
  | '3m'
  | '5m'
  | '15m'
  | '30m'
  | '1H'
  | '2H'
  | '4H'
  | '1D'
  | '1W'
  | '1M';

export type TradeDirection = 'LONG' | 'SHORT' | 'NO_TRADE';

export type SignalStatus =
  | 'ACTIVE'
  | 'TP1_HIT'
  | 'TP2_HIT'
  | 'TP3_HIT'
  | 'SL_HIT'
  | 'INVALIDATED'
  | 'CLOSED';

export type FeedStatus = 'LIVE' | 'DELAYED' | 'DISCONNECTED';

export interface MarketInstrument {
  symbol: string;
  name: string;
  category: AssetCategory;
  decimals: number;
  contractSize: number;
  pipSize: number;
  providerLabel: string;
}

export interface Candle {
  time: number; // Unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface MarketQuote {
  symbol: string;
  price: number;
  bid: number;
  ask: number;
  spread?: number;
  change24hPct: number;
  high24h: number;
  low24h: number;
  timestamp: string;
  source: string;
  connectionStatus: 'CONNECTED' | 'DEGRADED' | 'DISCONNECTED';
  marketStatus?: FeedStatus;
  latencyMs?: number;
  exnessStatus: string;
}

export interface MarketTick {
  symbol: string;
  price: number;
  bid: number;
  ask: number;
  volume?: number;
  change24hPct: number;
  timestamp: string;
  tradeTimeMs?: number;
  serverTimeMs?: number;
  latencyMs?: number;
  marketStatus?: FeedStatus;
  source: string;
}

export interface LiveCandleUpdate {
  symbol: string;
  timeframe: Timeframe;
  candle: Candle;
  serverTimeMs: number;
}

export type ConfirmationStatus =
  | 'CONFIRMED BUY'
  | 'CONFIRMED SELL'
  | 'WAITING FOR CANDLE CLOSE'
  | 'NO_TRADE';

export interface ClosedCandleConfirmation {
  entryCandleTimeUnix: number;
  entryCandleTimePKT: string;
  candleClosingPrice: number;
  confirmationType: string;
  confirmationDirection: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  isClosedConfirmed: boolean;
  formingBarPending: boolean;
  formingBarClosesAtPKT: string;
  secondsUntilCandleClose: number;
  precisionTimeframe: '1m' | '5m';
  precisionSwingLow: number;
  precisionSwingHigh: number;
  atrBuffer: number;
  spreadBuffer: number;
  suggestedBuySL: number;
  suggestedSellSL: number;
  slTooWide: boolean;
  invalidationReasonBuy: string;
  invalidationReasonSell: string;
}

export interface TradeManagementState {
  effectiveStopLoss: number;
  breakEvenActive: boolean;
  trailingStopEnabled: boolean;
  partialProfitPlan: string;
  managementNote: string;
  lastEvaluatedPrice?: number;
}

export interface SmcZoneBox {
  type: 'BULLISH' | 'BEARISH';
  low: number;
  high: number;
  startTime: number;
  endTime?: number;
  label?: string;
}

export interface StructureEventPoint {
  type: 'BOS' | 'CHOCH' | 'SWEEP';
  direction: 'BULLISH' | 'BEARISH';
  price: number;
  time: number;
  label: string;
}

export interface DetectedTrendline {
  direction: 'BULLISH' | 'BEARISH';
  p1: { time: number; price: number };
  p2: { time: number; price: number };
  label: string;
}

export interface DetectedFibSetup {
  direction: 'BULLISH' | 'BEARISH';
  start: { time: number; price: number };
  end: { time: number; price: number };
  goldenPocketLow: number;
  goldenPocketHigh: number;
}

export interface DetectedPatternItem {
  id: string;
  patternName: string;
  category: 'ICT' | 'SMC' | 'PRICE_ACTION' | 'CANDLESTICK' | 'INDICATOR';
  timeframe: Timeframe;
  priceLocation: string;
  detectionTimestamp: string;
  confirmationStatus: 'CONFIRMED' | 'POSSIBLE';
  reason: string;
  invalidationCondition: string;
}

export interface InstitutionalMethodologies {
  wyckoffPhase: string;
  volumeProfile: {
    poc: number;
    vah: number;
    val: number;
    vsaSignal: string;
  };
  auctionMarketTheory: string;
  elliottWave: string;
  harmonicPattern: string;
  intermarketCorrelation: string;
  marketRegime: {
    regime: 'STRONG_TREND' | 'TRENDING' | 'RANGING';
    adx14: number;
    detail: string;
  };
  volatilityAnalysis: {
    atrPct: number;
    bbWidthPct: number;
    regime: 'SQUEEZE' | 'NORMAL' | 'HIGH_VOLATILITY';
  };
  divergences: string[];
  vwap: number | null;
  sessionLevels: {
    pdh: number | null;
    pdl: number | null;
    pwh: number | null;
    pwl: number | null;
    pmh: number | null;
    pml: number | null;
    londonHigh: number | null;
    londonLow: number | null;
    nyHigh: number | null;
    nyLow: number | null;
  };
  newsRisk: {
    hasHighImpactRisk: boolean;
    warning: string;
    upcomingEvents: string[];
  };
  spreadCheck: string;
  historicalPatternMatch: string;
}

export interface ConfluenceBreakdown {
  decision: 'BUY' | 'SELL' | 'WAIT';
  bullishScore: number;
  bearishScore: number;
  confidenceScore: number;
  selectedMethodology: string;
  confirmingFactors: string[];
  conflictingFactors: string[];
  detectedConcepts: string[];
  setupQualityRank: 'A+' | 'A' | 'B' | 'WAIT';
}

export interface SmcPlaybookTelemetry {
  emaAlignment: 'GOLDEN_BULLISH' | 'GOLDEN_BEARISH' | 'MIXED';
  emaAlignmentDetail: string;
  htfSuperZone: string | null;
  idmLevel: number | null;
  idmSwept: boolean;
  idmDetail: string;
  displacementConfirmed: boolean;
  obFvgOverlapZone: {
    low: number;
    high: number;
    meanThreshold: number;
    direction: 'BULLISH' | 'BEARISH';
  } | null;
  oteZone: {
    direction: 'BULLISH' | 'BEARISH';
    legLow: number;
    legHigh: number;
    pullbackPct: number;
    low62: number;
    sweet705: number;
    high79: number;
    invalidation90: number;
    tp1EndOfLeg: number;
    tp2Ext127: number;
    tp3Ext162: number;
    inOteBand: boolean;
  } | null;
  volumeConfirm: {
    sweepVolumeSpike: boolean;
    chochVolumeRatio: number | null;
    chochVolumeConfirmed: boolean;
    pullbackVolumeCooling: boolean;
    detail: string;
  };
  macdShift: 'BULLISH_SHIFT' | 'BEARISH_SHIFT' | 'NEUTRAL';
  macdShiftDetail: string;
  killzoneStatus: {
    active: boolean;
    sessionName:
      | 'LONDON_OPEN'
      | 'NY_OPEN'
      | 'ASIA_SESSION'
      | 'ROLLOVER_AVOID'
      | 'FRIDAY_LATE_AVOID'
      | 'OFF_SESSION';
    judasSwingWindow: boolean;
    warning: string;
  };
  timeframePlaybook: {
    timeframe: Timeframe;
    biasSource: string;
    zoneSource: string;
    slBufferRule: string;
    minRR: number;
    maxTradesRule: string;
    timeStopRule: string;
    managementRule: string;
  };
  preTradeChecklist: Array<{
    label: string;
    passed: boolean;
    detail: string;
  }>;
}

export interface TechnicalSnapshot {
  symbol: string;
  timeframe: Timeframe;
  price: number;
  ema20: number | null;
  ema50: number | null;
  ema100: number | null;
  ema200: number | null;
  ema500: number | null;
  rsi14: number | null;
  macd: {
    line: number | null;
    signal: number | null;
    histogram: number | null;
  };
  atr14: number | null;
  volumeRatio: number | null;
  structure: {
    trend: 'BULLISH' | 'BEARISH' | 'RANGING';
    bos: string;
    choch: string;
    fvgZones: string[];
    fvgBoxes?: SmcZoneBox[];
    ifvgZones?: string[];
    ifvgBoxes?: SmcZoneBox[];
    orderBlocks?: string[];
    orderBlockBoxes?: SmcZoneBox[];
    breakerBlocks?: string[];
    breakerBlockBoxes?: SmcZoneBox[];
    mitigationBlocks?: string[];
    mitigationBlockBoxes?: SmcZoneBox[];
    supplyZones?: SmcZoneBox[];
    demandZones?: SmcZoneBox[];
    equalHighs?: number[];
    equalLows?: number[];
    structureEvents?: StructureEventPoint[];
    trendlines?: DetectedTrendline[];
    fibSetup?: DetectedFibSetup | null;
    dealingRange?: {
      high: number;
      low: number;
      equilibrium: number;
      startTime?: number;
      zone: 'DISCOUNT' | 'PREMIUM' | 'EQUILIBRIUM';
    };
    recentCandlesSummary?: string[];
    buyLiquidity?: number;
    sellLiquidity?: number;
    liquidityLevels: string[];
    supportLevels: number[];
    resistanceLevels: number[];
    majorSupportLevels?: number[];
    minorSupportLevels?: number[];
    majorResistanceLevels?: number[];
    minorResistanceLevels?: number[];
    breakoutLevel?: number | null;
    retestLevel?: number | null;
    candlePatterns: string[];
    detectedPatterns?: DetectedPatternItem[];
    confidenceScore?: number;
    aiBias?: string;
  };
  mtfAlignment: {
    tf15m: string;
    tf1h: string;
    tf4h: string;
    tf1d?: string;
  };
  methodologies?: InstitutionalMethodologies;
  confluence?: ConfluenceBreakdown;
  smcPlaybook?: SmcPlaybookTelemetry;
  closedCandleConfirmation?: ClosedCandleConfirmation;
  masterStrategies?: {
    ema8?: number | null;
    ema9?: number | null;
    ema13?: number | null;
    ema21?: number | null;
    ema8_13Cross?: 'BULLISH_CROSS' | 'BEARISH_CROSS' | 'NEUTRAL';
    ema9_21Cross?: 'BULLISH_CROSS' | 'BEARISH_CROSS' | 'NEUTRAL';
    emaPullbackRetest?: string;
    pivots?: {
      pp: number;
      r1: number;
      r2: number;
      s1: number;
      s2: number;
    };
    bollinger?: {
      upper: number;
      middle: number;
      lower: number;
      state: 'SQUEEZE' | 'UPPER_BOUNCE' | 'LOWER_BOUNCE' | 'EXPANSION' | 'MID_RANGE';
    };
    vwapBands?: {
      vwap: number;
      upper1: number;
      lower1: number;
      upper2: number;
      lower2: number;
    } | null;
    chartPattern?: string;
    candlePsychology?: string[];
    nyKillzone?: string;
    structuralRRPlan?: {
      direction: 'LONG' | 'SHORT';
      zoneType: 'RESISTANCE_SELL' | 'SUPPORT_BUY';
      entry: number;
      stopLoss: number;
      tp1: number;
      tp2: number;
      tp3: number;
      riskReward: number;
      reason: string;
    };
    bbma?: {
      lwma5High: number | null;
      lwma10High: number | null;
      lwma5Low: number | null;
      lwma10Low: number | null;
      ema50: number | null;
      dailyMa50Bias: 'UPTREND_ABOVE_MA50' | 'DOWNTREND_BELOW_MA50' | 'NEUTRAL';
      bbTop: number;
      bbMid: number;
      bbLow: number;
      bbmaTrend: 'UPTREND' | 'DOWNTREND' | 'SIDEWAYS';
      activeSignal: 'EXTREME_BUY' | 'EXTREME_SELL' | 'MHV_BUY' | 'MHV_SELL' | 'CSDC_BUY' | 'CSDC_SELL' | 'CSM_BUY' | 'CSM_SELL' | 'REENTRY_BUY' | 'REENTRY_SELL' | 'WAIT';
      reentryStrength: 'MOST_POWERFUL_MA5_10_MIDBB_MA50' | 'POWERFUL_MA5_10_MIDBB' | 'STANDARD_MA5_10' | 'NONE';
      reeMtfCascade: string;
      summary: string;
    };
  };
  marketIntelligence?: MarketDataAiContext;
  sentimentAnalysis?: SentimentAiContext;
  providerDiagnostics?: {
    feedMessage:
      | 'Connecting to Market Feed'
      | 'Market Feed Connected'
      | 'Reconnecting to Provider'
      | 'Provider Temporarily Unavailable'
      | 'Insufficient Market Data';
    connectedSources: string[];
    failedSources: string[];
    staleSources: string[];
    analysisEngine: 'PRIMARY_AI' | 'INSTITUTIONAL_FALLBACK';
    note?: string;
  };
  source: string;
  timestamp: string;
}

export interface TradeSignal {
  id: string;
  tradeCode: string;
  version: number;
  symbol: string;
  direction: TradeDirection;
  timeframe: Timeframe;
  entry: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  riskReward: number;
  status: SignalStatus;
  analysisSummary: string;
  evidence: string[];
  invalidationCondition: string;
  dataSource: string;
  marketTimestamp: string;
  createdAt: string;
  updatedAt: string;
  saved?: boolean;
  confirmationStatus?: ConfirmationStatus;
  entryCandleTime?: string;
  candleClosingPrice?: number;
  candleConfirmationType?: string;
  slDistanceText?: string;
  entryTimeframe?: string;
  higherTimeframeBias?: string;
  reasonForEntry?: string;
  reasonForStopLoss?: string;
  confidenceScore?: number;
  breakerBlocks?: string[];
  mitigationBlocks?: string[];
  ifvgZones?: string[];
  selectedMethodology?: string;
  conflictingFactors?: string[];
  detectedConcepts?: string[];
  management?: TradeManagementState;
  previousSignalAnalysis?: string;
  invalidationReasonSummary?: string;
  slApologyMessage?: string;
  outcomeLoggedAt?: string;
  strategyId?: string;
  strategyName?: string;
  detectedPatterns?: DetectedPatternItem[];
}

export type ChartDisplayMode = 'candles' | 'line' | 'candles_line';

export type ChartDrawingType =
  // 2. Trend Line Tools
  | 'trendline'
  | 'info_line'
  | 'extended'
  | 'trend_angle'
  | 'horizontal'
  | 'horizontal_ray'
  | 'vertical'
  | 'cross_line'
  | 'ray'
  | 'arrow'
  // 3. Channels
  | 'channel'
  | 'regression_trend'
  | 'flat_top_bottom'
  | 'horizontal_channel'
  | 'disjoint_channel'
  // 4. Pitchforks
  | 'pitchfork'
  | 'schiff_pitchfork'
  | 'modified_schiff_pitchfork'
  | 'inside_pitchfork'
  // 5. Gann and Fibonacci Tools
  | 'fibonacci'
  | 'fib_extension'
  | 'fib_trend_extension'
  | 'fib_channel'
  | 'fib_timezone'
  | 'fib_fan'
  | 'fib_arc'
  | 'gann_box'
  | 'gann_fan'
  // 6. Patterns
  | 'xabcd_pattern'
  | 'abcd_pattern'
  | 'head_and_shoulders'
  | 'elliott_impulse'
  | 'elliott_correction'
  // 7. Geometric Shapes
  | 'rectangle'
  | 'rotated_rectangle'
  | 'path'
  | 'circle'
  | 'ellipse'
  | 'triangle'
  | 'polyline'
  // 8. Annotation Tools
  | 'text'
  | 'anchored_text'
  | 'note'
  | 'callout'
  | 'price_note'
  | 'signpost'
  | 'price_label'
  | 'arrow_marker'
  // 9. Measurement & Risk/Reward Tools
  | 'price_range'
  | 'date_range'
  | 'date_price_range'
  | 'long_pos'
  | 'short_pos'
  | 'rr_tool'
  | 'entry_sl_tp'
  | 'sl_tool'
  | 'tp_tool'
  // 10. Icons
  | 'icon_arrow'
  | 'icon_shape'
  | 'icon_emoji'
  | 'icon_sticker'
  // 11. Price Action & Freehand Tools
  | 'sr_zone'
  | 'brush'
  | 'highlighter'
  | 'measure'
  // 12. ICT Institutional Tools
  | 'ict_fvg'
  | 'ict_ifvg'
  | 'ict_bull_ob'
  | 'ict_bear_ob'
  | 'ict_breaker'
  | 'ict_mitigation'
  | 'ict_bpr'
  | 'ict_liquidity_zone'
  | 'ict_bsl'
  | 'ict_ssl'
  | 'ict_eqh'
  | 'ict_eql'
  | 'ict_premium_discount'
  | 'ict_pdh'
  | 'ict_pdl'
  | 'ict_pwh'
  | 'ict_pwl'
  | 'ict_asia_hl'
  | 'ict_london_hl'
  | 'ict_ny_hl'
  // 13. Smart Money Concepts (SMC) Tools
  | 'smc_bos'
  | 'smc_choch'
  | 'smc_mss'
  | 'smc_swing_high'
  | 'smc_swing_low'
  | 'smc_internal'
  | 'smc_external'
  | 'smc_supply'
  | 'smc_demand'
  | 'smc_inducement'
  | 'smc_displacement'
  | 'smc_sweep';

export type AiDrawingCategory =
  | 'sr'
  | 'supply_demand'
  | 'order_blocks'
  | 'fvg'
  | 'liquidity'
  | 'bos_choch'
  | 'trendlines'
  | 'fibonacci'
  | 'ai_trade';

export type DrawingLineStyle = 'solid' | 'dashed' | 'dotted' | 'dashdot';

export interface FibLevelConfig {
  value: number;
  label: string;
  color: string;
  enabled: boolean;
  lineStyle?: DrawingLineStyle;
  thickness?: number;
}

export interface DrawingToolStyleDefault {
  color: string;
  fillColor?: string;
  borderColor?: string;
  thickness: number;
  lineStyle: DrawingLineStyle;
  fillOpacity: number;
  borderOpacity: number;
  fillEnabled: boolean;
  borderEnabled: boolean;
  extendLeft: boolean;
  extendRight: boolean;
  extendBoth: boolean;
  showLabel: boolean;
  showPriceLevels: boolean;
  showMeasurements: boolean;
  fontSize: number;
  fontWeight?: 'normal' | 'bold';
  textAlign?: 'left' | 'center' | 'right';
  textBgColor?: string;
  textBgOpacity?: number;
  showText?: boolean;
  textColor?: string;
  labelPosition: 'left' | 'center' | 'right';
  fibLevelsConfig?: FibLevelConfig[];
  fibBackgroundFill?: boolean;
  fibFillOpacity?: number;
}

export interface ChartDrawing {
  id: string;
  symbol?: string;
  type: ChartDrawingType;
  points: Array<{ time: number; price: number }>;
  startTime?: number;
  endTime?: number;
  startPrice?: number;
  endPrice?: number;
  color: string;
  fillColor?: string;
  borderColor?: string;
  fillEnabled?: boolean;
  borderEnabled?: boolean;
  borderOpacity?: number;
  label?: string;
  labelPosition?: 'left' | 'center' | 'right';
  iconSymbol?: string;
  fontSize?: number;
  fontWeight?: 'normal' | 'bold';
  textAlign?: 'left' | 'center' | 'right';
  textBgColor?: string;
  textBgOpacity?: number;
  showText?: boolean;
  textColor?: string;
  thickness?: number;
  lineStyle?: DrawingLineStyle;
  fillOpacity?: number;
  extendLeft?: boolean;
  extendRight?: boolean;
  extendBoth?: boolean;
  showLabel?: boolean;
  showPriceLevels?: boolean;
  showMeasurements?: boolean;
  zIndex?: number;
  fibLevelsConfig?: FibLevelConfig[];
  fibBackgroundFill?: boolean;
  fibFillOpacity?: number;
  locked?: boolean;
  hidden?: boolean;
  isAiGenerated?: boolean;
  aiCategory?: AiDrawingCategory;
  side?: 'LONG' | 'SHORT';
  tp1?: number;
  tp2?: number;
  tp3?: number;
  slEntryPrice?: number;
  slRefPrice?: number;
  structureState?: 'CONFIRMED' | 'POSSIBLE';
  notes?: string;
  timeframe?: Timeframe;
  createdAt?: string;
  riskPct?: number;
  accountBalance?: number;
}

export interface ChartLayersState {
  supportResistance: boolean;
  supplyDemand: boolean;
  orderBlocks: boolean;
  fvgIfvg: boolean;
  liquidity: boolean;
  bosChoch: boolean;
  trendlines: boolean;
  fibonacci: boolean;
  aiTradeLevels: boolean;
  indicators: boolean;
  volume: boolean;
}

export interface ChartIndicatorsState {
  ema8: boolean;
  ema13: boolean;
  ema20: boolean;
  ema50: boolean;
  ema100: boolean;
  ema200: boolean;
  ema500: boolean;
  rsi: boolean;
  macd: boolean;
  bollinger: boolean;
  atr: boolean;
  supertrend: boolean;
  vwap: boolean;
  volume: boolean;
}

export interface IndicatorSettingsConfig {
  ema8Period: number;
  ema13Period: number;
  ema20Period: number;
  ema50Period: number;
  ema100Period: number;
  ema200Period: number;
  ema500Period: number;
  rsiPeriod: number;
  rsiOverbought: number;
  rsiOversold: number;
  macdFast: number;
  macdSlow: number;
  macdSignal: number;
  bbPeriod: number;
  bbStdDev: number;
  atrPeriod: number;
  atrSlMult: number;
  atrTpMult: number;
  supertrendPeriod: number;
  supertrendMult: number;
  volumeSmaPeriod: number;
}

export interface ChartSettingsConfig {
  showGrid: boolean;
  showOrderBlocks: boolean;
  showFvg: boolean;
  showLiquidity: boolean;
  showSupportResistance: boolean;
  showSupplyDemand: boolean;
  showBosChoch: boolean;
  showTrendlines: boolean;
  showFibonacci: boolean;
  showSignals: boolean;
  clockFormat12h: boolean;
  soundAlerts: boolean;
  nativeNotifications: boolean;
}

export interface ChartLayout {
  id: string;
  name: string;
  symbol: string;
  timeframe: Timeframe;
  indicators: ChartIndicatorsState;
  drawings: ChartDrawing[];
  aiDrawings?: ChartDrawing[];
  updatedAt: string;
}

export type ChartThemeId =
  | 'institutional_dark'
  | 'ict_dark'
  | 'midnight_blue'
  | 'pure_black'
  | 'professional_light';

export interface ChartColorThemeConfig {
  id: ChartThemeId;
  name: string;
  bullishCandle: string;
  bearishCandle: string;
  bullishBorder: string;
  bearishBorder: string;
  bullishWick: string;
  bearishWick: string;
  chartBg: string;
  gridLines: string;
  textColor: string;
  crosshairColor: string;
  priceLineColor: string;
  volumeColor: string;
  supportColor: string;
  resistanceColor: string;
  trendlineColor: string;
  supplyZoneColor: string;
  demandZoneColor: string;
}

export interface ChartTemplate {
  id: string;
  name: string;
  themeConfig: ChartColorThemeConfig;
  indicators: ChartIndicatorsState;
  layers: ChartLayersState;
  updatedAt: string;
}

export type ChartLayoutCount = 1 | 2 | 4;

export interface ChartPaneConfig {
  id: string;
  symbol: string;
  timeframe: Timeframe;
}

export interface MultiAssetOpportunity {
  symbol: string;
  name: string;
  timeframe: Timeframe;
  decision: 'BUY' | 'SELL' | 'WAIT';
  confidenceScore: number;
  setupQualityRank: 'A+' | 'A' | 'B' | 'WAIT';
  price: number;
  trend: 'BULLISH' | 'BEARISH' | 'RANGING';
  confirmationType: string;
  selectedMethodology: string;
  riskRewardEstimate: number;
}

export interface JournalEntry {
  id: string;
  symbol: string;
  direction: 'LONG' | 'SHORT';
  entryPrice: number;
  exitPrice: number;
  lotSize: number;
  pnl: number;
  rMultiple: number;
  outcome: 'WIN' | 'LOSS' | 'BREAKEVEN' | 'OPEN';
  timeframe: Timeframe;
  setupTag: string;
  notes: string;
  signalId?: string;
  sourceTradeCode?: string;
  partialTp1Hit?: boolean;
  partialTp2Hit?: boolean;
  partialSlPct?: number;
  tradeDate: string;
  createdAt: string;
}

export interface PriceAlert {
  id: string;
  symbol: string;
  condition: 'ABOVE' | 'BELOW';
  targetPrice: number;
  status: 'ACTIVE' | 'TRIGGERED' | 'CANCELLED';
  note: string;
  triggeredAt?: string;
  createdAt: string;
}

export interface EconomicEvent {
  id: string;
  title: string;
  currency: string;
  impact: 'HIGH' | 'MEDIUM' | 'LOW';
  dateIso: string;
  forecast: string;
  previous: string;
  actual?: string;
  source: string;
}

export interface TerminalNotification {
  id: string;
  title: string;
  detail: string;
  level: 'info' | 'success' | 'warning';
  timestamp: string;
  read: boolean;
}

export interface VipMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: 'ADMIN' | 'VIP' | 'MEMBER';
  text: string;
  mediaUrl?: string;
  mediaType: 'none' | 'image' | 'video';
  replyToId?: string;
  replyPreview?: string;
  pinned: boolean;
  reactions: Record<string, string[]>;
  createdAt: string;
}

export interface VipMember {
  id: string;
  displayName: string;
  email?: string;
  plan: 'FREE' | 'MONTHLY_VIP' | 'QUARTERLY_VIP' | 'LIFETIME_VIP';
  status: 'none' | 'pending' | 'active' | 'muted' | 'blocked' | 'expired';
  amountUsd: number;
  paymentRef?: string;
  expiresAt?: string;
  joinedAt: string;
}

export interface AuditLogEntry {
  id: string;
  actor: string;
  action: string;
  target: string;
  details: string;
  createdAt: string;
}

export interface CustomAiProviderSummary {
  id: string;
  name: string;
  protocol: 'openai' | 'anthropic' | 'gemini';
  baseUrl: string;
  modelId: string;
  keyMasked: string;
  active: boolean;
  createdAt: string;
}

export interface AdminSettings {
  aiModel: string;
  aiThinkingLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  aiSystemNotes: string;
  autoVipOnJoin: boolean;
  pinConfiguredAt: string;
  exnessConfigured: boolean;
  exnessStatusMessage: string;
  activeCustomProviderId?: string | null;
  customProviders?: CustomAiProviderSummary[];
}

export interface UserCustomStrategy {
  id: string;
  name: string;
  rules: string;
  appliedToChart: boolean;
  updatedAt: string;
}

export type MarketDataStatus = 'LIVE' | 'STALE' | 'ESTIMATED' | 'UNAVAILABLE';

export interface MarketDataMeta {
  status: MarketDataStatus;
  source: string;
  timestamp: string;
  ageSec?: number | null;
  reason?: string;
}

export interface MarketDataOpenInterestExchange {
  exchange: string;
  oiUsd: number;
  oiSingleAdjustedUsd: number | null;
  sharePct: number;
  nContracts: number;
  linearUsd: number;
  inverseUsd: number;
  perpetualUsd: number;
  deliveryUsd: number;
  oiSide: string;
  updatedAt: string | null;
  ageSec: number | null;
  isStale: boolean;
}

export interface MarketDataOiHistoryPoint {
  timestamp: number;
  oiUsd: number;
  oiCoin: number | null;
  source: string;
}

export interface MarketDataOpenInterest {
  meta: MarketDataMeta;
  totalUsd: number | null;
  totalSingleAdjustedUsd: number | null;
  doubleSidedExchanges: string[];
  doubleSidedOiUsd: number | null;
  nExchanges: number;
  nContracts: number;
  perpetualUsd: number | null;
  deliveryUsd: number | null;
  linearUsd: number | null;
  inverseUsd: number | null;
  change1hPct: number | null;
  change4hPct: number | null;
  change24hPct: number | null;
  methodNote: string;
  byExchange: MarketDataOpenInterestExchange[];
  history: MarketDataOiHistoryPoint[];
}

export interface MarketDataLiquidityVenue {
  exchange: string;
  market: 'perp' | 'spot';
  symbol: string;
  mid: number | null;
  bestBid: number | null;
  bestAsk: number | null;
  spreadBps: number | null;
  bidDepth05PctUsd: number | null;
  askDepth05PctUsd: number | null;
  bidDepth1PctUsd: number | null;
  askDepth1PctUsd: number | null;
  bidDepth2PctUsd: number | null;
  askDepth2PctUsd: number | null;
  bookBidUsd: number;
  bookAskUsd: number;
  imbalancePct: number;
  slippage100kBuyBps: number | null;
  slippage100kSellBps: number | null;
  slippage1mBuyBps: number | null;
  slippage1mSellBps: number | null;
  ageSec: number | null;
  isStale: boolean;
}

export interface MarketDataOrderBookLevel {
  exchange: string;
  side: 'BID' | 'ASK';
  price: number;
  notionalUsd: number;
  distancePct: number;
}

export interface MarketDataLiquidity {
  meta: MarketDataMeta;
  kindLabel: 'SNAPSHOT' | 'UNAVAILABLE';
  totalBidUsd: number | null;
  totalAskUsd: number | null;
  perpBidUsd: number | null;
  perpAskUsd: number | null;
  spotBidUsd: number | null;
  spotAskUsd: number | null;
  imbalancePct: number | null;
  pressure: 'BID_DOMINANT' | 'ASK_DOMINANT' | 'BALANCED' | 'UNAVAILABLE';
  bestSpreadBps: number | null;
  avgSpreadBps: number | null;
  band1PctBidUsd: number | null;
  band1PctAskUsd: number | null;
  venues: MarketDataLiquidityVenue[];
  largeConcentrations: MarketDataOrderBookLevel[];
}

export interface MarketDataFundingExchange {
  exchange: string;
  symbol: string;
  margin: string;
  kind: string;
  rate: number;
  intervalH: number;
  rate8h: number;
  aprPct: number;
  nextFundingTime: string | null;
  predictedRate: number | null;
  oiUsd: number | null;
  cum7d: number | null;
  cum30d: number | null;
  ageSec: number | null;
  isStale: boolean;
}

export interface MarketDataFundingHistoryPoint {
  timestamp: number;
  rate: number;
  exchange: string;
}

export interface MarketDataFunding {
  meta: MarketDataMeta;
  avg8h: number | null;
  oiWeighted8h: number | null;
  aprPct: number | null;
  nExchanges: number;
  settledCum7dWeighted: number | null;
  settledCum30dWeighted: number | null;
  nextFundingTime: string | null;
  highestPositive: { exchange: string; rate8h: number } | null;
  lowestNegative: { exchange: string; rate8h: number } | null;
  imbalanceSide: 'LONG_CROWDED' | 'SHORT_CROWDED' | 'NEUTRAL' | 'UNAVAILABLE';
  byExchange: MarketDataFundingExchange[];
  history: MarketDataFundingHistoryPoint[];
}

export interface MarketDataLsExchange {
  exchange: string;
  symbol: string;
  longPct: number;
  shortPct: number;
  ratio: number;
  period: string;
  updatedAt: string | null;
  isStale: boolean;
}

export interface MarketDataLsCategory {
  category: 'ALL_ACCOUNTS' | 'TOP_ACCOUNTS' | 'TOP_POSITIONS' | 'ALL_POSITIONS' | 'TAKER_FLOW';
  label: string;
  definition: string;
  longPct: number | null;
  shortPct: number | null;
  ratio: number | null;
  nExchanges: number;
  byExchange: MarketDataLsExchange[];
}

export interface MarketDataLsHistoryPoint {
  timestamp: number;
  globalAccountRatio: number | null;
  topPositionRatio: number | null;
  source: string;
}

export interface MarketDataLongShort {
  meta: MarketDataMeta;
  accounts: MarketDataLsCategory;
  topAccounts: MarketDataLsCategory;
  topPositions: MarketDataLsCategory;
  allPositions: MarketDataLsCategory;
  takerFlow: MarketDataLsCategory;
  history: MarketDataLsHistoryPoint[];
}

export interface MarketDataLiquidationWindow {
  window: '1h' | '4h' | '12h' | '24h';
  longUsd: number | null;
  shortUsd: number | null;
  totalUsd: number | null;
  count: number;
  longPct: number | null;
  maxOrder: {
    exchange: string;
    side: 'LONG' | 'SHORT';
    price: number;
    valueUsd: number;
    timestamp: string;
  } | null;
}

export interface MarketDataLiquidationExchangeRow {
  exchange: string;
  longUsd: number;
  shortUsd: number;
  totalUsd: number;
  count: number;
  sharePct: number;
}

export interface MarketDataLiquidationOrder {
  exchange: string;
  side: 'LONG' | 'SHORT';
  price: number;
  valueUsd: number;
  timestamp: string;
}

export interface MarketDataLiquidations {
  meta: MarketDataMeta;
  windows: Record<'1h' | '4h' | '12h' | '24h', MarketDataLiquidationWindow>;
  byExchange24h: MarketDataLiquidationExchangeRow[];
  byExchange1h: MarketDataLiquidationExchangeRow[];
  recentOrders: MarketDataLiquidationOrder[];
  collectedExchanges: string[];
  unavailableExchanges: Array<{ exchange: string; reason: string }>;
  lastEventAt: string | null;
  methodNote: string;
}

export interface EstimatedLiquidationZone {
  price: number;
  side: 'LONG_LIQ_BELOW' | 'SHORT_LIQ_ABOVE';
  leverageTier: '5x' | '10x' | '20x' | '25x' | '50x' | '100x';
  intensityScore: number;
  estimatedClusterUsd: number | null;
  distancePct: number;
  rationale: string;
}

export interface MarketDataEstimatedLiquidationZones {
  meta: MarketDataMeta;
  label: 'ESTIMATED LIQUIDATION ZONES';
  assumptions: string;
  zones: EstimatedLiquidationZone[];
}

export interface LiquidationHeatmapBand {
  priceCenter: number;
  priceLow: number;
  priceHigh: number;
  side: 'LONG_LIQ_BELOW' | 'SHORT_LIQ_ABOVE';
  dominantLeverage: '5x' | '10x' | '20x' | '25x' | '50x' | '100x';
  leverageLabel: string;
  intensityScore: number;
  estimatedUsd: number | null;
  distancePct: number;
  near24hExtreme: boolean;
  dataType: 'ESTIMATED';
  rationale: string;
}

export interface LiquidationHeatmapRealMarker {
  exchange: string;
  side: 'LONG' | 'SHORT';
  price: number;
  valueUsd: number;
  timestamp: string;
  distancePct: number;
  dataType: 'REAL_FORCE_ORDER';
}

export interface LiquidationHeatmapClusterSummary {
  price: number;
  leverageTier: string;
  intensityScore: number;
  estimatedUsd: number | null;
  distancePct: number;
}

export interface MarketDataLiquidationHeatmap {
  meta: MarketDataMeta;
  label: 'ESTIMATED LIQUIDATION HEATMAP';
  scopeLabel: string;
  assumptions: string;
  currentPrice: number | null;
  high24h: number | null;
  low24h: number | null;
  minPrice: number | null;
  maxPrice: number | null;
  bandStepPrice: number | null;
  bands: LiquidationHeatmapBand[];
  realMarkers: LiquidationHeatmapRealMarker[];
  summary: {
    nearestShortCluster: LiquidationHeatmapClusterSummary | null;
    strongestShortCluster: LiquidationHeatmapClusterSummary | null;
    nearestLongCluster: LiquidationHeatmapClusterSummary | null;
    strongestLongCluster: LiquidationHeatmapClusterSummary | null;
    asymmetry: 'UPSIDE_SHORT_HEAVY' | 'DOWNSIDE_LONG_HEAVY' | 'BALANCED' | 'UNAVAILABLE';
    realActivitySummary: string;
  };
}

export interface MarketDataVolumeExchange {
  exchange: string;
  volUsd: number;
  sharePct: number;
  market: 'futures' | 'spot';
}

export interface MarketDataCvdPoint {
  timestamp: number;
  buyVolUsd: number;
  sellVolUsd: number;
  deltaUsd: number;
  cvdUsd: number;
  source: string;
}

export interface MarketDataVolumeCvd {
  meta: MarketDataMeta;
  cvdMeta: MarketDataMeta;
  futures24hUsd: number | null;
  spot24hUsd: number | null;
  total24hUsd: number | null;
  futuresToSpotRatio: number | null;
  oiToFuturesVolRatio: number | null;
  takerBuyVolUsd: number | null;
  takerSellVolUsd: number | null;
  volumeImbalancePct: number | null;
  latestCvdUsd: number | null;
  cvdSlope: 'ACCUMULATING' | 'DISTRIBUTING' | 'NEUTRAL' | 'UNAVAILABLE';
  aggressorPressure: 'BUYERS_AGGRESSIVE' | 'SELLERS_AGGRESSIVE' | 'BALANCED' | 'UNAVAILABLE';
  futuresByExchange: MarketDataVolumeExchange[];
  spotByExchange: MarketDataVolumeExchange[];
  cvdSeries: MarketDataCvdPoint[];
  methodNote: string;
}

export interface MarketDataExchangeComparisonRow {
  exchange: string;
  oiUsd: number | null;
  oiSharePct: number | null;
  fundingRate8h: number | null;
  futuresVol24hUsd: number | null;
  spotVol24hUsd: number | null;
  perpBidUsd: number | null;
  perpAskUsd: number | null;
  spreadBps: number | null;
  accountLongPct: number | null;
  topPositionLongPct: number | null;
  liq24hUsd: number | null;
  isStale: boolean;
}

export interface MarketDataMetricFact {
  key: 'OPEN_INTEREST' | 'FUNDING_RATE' | 'LONG_SHORT_RATIO' | 'ORDER_BOOK' | 'REAL_LIQUIDATIONS' | 'EST_LIQUIDATION_MAP' | 'VOLUME_CVD';
  label: string;
  valueText: string;
  source: string;
  status: MarketDataStatus;
  factType: 'CONFIRMED_FACT' | 'ANALYTICAL' | 'ESTIMATED' | 'UNAVAILABLE';
}

export interface MarketDataEntryAssessment {
  technicalVerdict: string;
  marketDataVerdict: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'MIXED' | 'UNAVAILABLE';
  effectOnSetup: 'CONFIRMS' | 'WEAKENS' | 'CONTRADICTS' | 'NEUTRAL' | 'UNAVAILABLE';
  actionRecommendation: 'ACCEPT' | 'DELAY' | 'REJECT';
  supportingIndicators: string[];
  opposingIndicators: string[];
  requiredConfirmation: string;
  explanation: string;
  evidenceSummary: {
    technicalAnalysisVerdict: string;
    marketDataVerdict: string;
    liquidityConditions: string;
    openInterestConfirmation: string;
    fundingAndPositioning: string;
    liquidationPressure: string;
    orderBookAndCvdConfirmation: string;
    finalEntryValidation: string;
  };
}

export interface MarketDataAiContext {
  available: boolean;
  status: MarketDataStatus;
  coin: string | null;
  symbol: string;
  timestamp: string;
  sentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'CONFLICTED' | 'UNAVAILABLE';
  verdictLabel?: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'MIXED' | 'UNAVAILABLE';
  sentimentReason: string;
  scoreBias: number; // -15 to +15
  confirmations: string[];
  bullishConfirmations?: string[];
  bearishConfirmations?: string[];
  conflicts: string[];
  limitations: string[];
  compactSummary: string;
  coverage?: {
    oiExchanges: number;
    fundingExchanges: number;
    liquidityVenues: number;
    liquidationExchanges: number;
    summary: string;
  };
  freshness?: {
    status: MarketDataStatus;
    updatedAt: string;
    ageSec: number | null;
    staleFeeds: string[];
    unavailableFeeds: string[];
  };
  exchangePositioningNote?: string;
  metricFacts?: MarketDataMetricFact[];
  entryAssessment?: MarketDataEntryAssessment;
  liquidationMap?: {
    status: MarketDataStatus;
    nearestShortTarget: LiquidationHeatmapClusterSummary | null;
    strongestShortCluster: LiquidationHeatmapClusterSummary | null;
    nearestLongTarget: LiquidationHeatmapClusterSummary | null;
    strongestLongCluster: LiquidationHeatmapClusterSummary | null;
    asymmetry: 'UPSIDE_SHORT_HEAVY' | 'DOWNSIDE_LONG_HEAVY' | 'BALANCED' | 'UNAVAILABLE';
    realLiqActivity: string;
    positioningBias: 'UPSIDE_LIQUIDITY_MAGNET' | 'DOWNSIDE_LIQUIDITY_MAGNET' | 'BALANCED' | 'UNAVAILABLE';
    note: string;
  };
  assetProfile?: MarketAssetProfile;
  assetExtra?: AssetIntelligenceExtra;
  metrics: {
    totalOiUsd: number | null;
    oiChange1hPct: number | null;
    oiChange4hPct: number | null;
    oiChange24hPct: number | null;
    fundingOiWeighted8h: number | null;
    accountLongPct: number | null;
    topPositionLongPct: number | null;
    orderbookImbalancePct: number | null;
    liq1hLongUsd: number | null;
    liq1hShortUsd: number | null;
    liq24hLongUsd: number | null;
    liq24hShortUsd: number | null;
    cvdSlope: string;
    volumeImbalancePct: number | null;
    futuresToSpotRatio: number | null;
  };
}

export type MarketAssetProfile = 'CRYPTO' | 'FOREX' | 'METALS' | 'INDICES';

export interface CurrencyStrengthItem {
  currency: string;
  score: number; // 0 to 100
  change24hPct: number;
  intradayPct: number;
  rank: number;
  bias: 'STRONG' | 'NEUTRAL' | 'WEAK';
  pairsUsed: number;
}

export interface ForexSessionInfo {
  id: string;
  name: string;
  status: 'OPEN' | 'CLOSED';
  volatilityNote: string;
  utcWindow: string;
  pktWindow: string;
  overlapWith?: string;
}

export interface CotPositioningData {
  available: boolean;
  status: MarketDataStatus;
  source: string;
  reportDate: string | null;
  delayDisclosure: string;
  marketName: string;
  contractCode?: string;
  nonCommercialLong: number | null;
  nonCommercialShort: number | null;
  nonCommercialNet: number | null;
  commercialLong: number | null;
  commercialShort: number | null;
  commercialNet: number | null;
  openInterestContracts: number | null;
  netLongPct: number | null;
  netShortPct: number | null;
  reason?: string;
}

export interface FuturesContractTelemetry {
  available: boolean;
  status: MarketDataStatus;
  contractSymbol: string;
  exchangeName: string;
  price: number | null;
  volume: number | null;
  openInterest: number | null;
  timestamp: string;
  label: string;
  note: string;
}

export interface ForexRateDifferential {
  baseCurrency: string;
  quoteCurrency: string;
  baseRatePct: number | null;
  quoteRatePct: number | null;
  differentialPct: number | null;
  carryBias: 'LONG_CARRY' | 'SHORT_CARRY' | 'NEUTRAL' | 'UNAVAILABLE';
  note: string;
}

export interface AssetIntelligenceExtra {
  assetProfile: MarketAssetProfile;
  bid: number | null;
  ask: number | null;
  spreadRaw: number | null;
  spreadPips: number | null;
  volumeTypeLabel: 'TICK_VOLUME' | 'FUTURES_VOLUME' | 'EXCHANGE_VOLUME' | 'UNAVAILABLE';
  intradayVolume: number | null;
  sessionHigh: number | null;
  sessionLow: number | null;
  futuresTelemetry?: FuturesContractTelemetry;
  cotPositioning?: CotPositioningData;
  dxyQuote?: {
    price: number | null;
    change24hPct: number | null;
    status: MarketDataStatus;
    timestamp: string;
  };
  currencyStrength?: CurrencyStrengthItem[];
  forexSessions?: ForexSessionInfo[];
  rateDifferential?: ForexRateDifferential;
  upcomingMacroEventsCount?: number;
}

export interface MarketDataBundle {
  symbol: string;
  coin: string | null;
  assetProfile?: MarketAssetProfile;
  isCryptoDerivativesSupported: boolean;
  interval: string;
  contractFilter: 'ALL' | 'PERPETUAL' | 'DELIVERY';
  exchangeFilter: string;
  overview: {
    meta: MarketDataMeta;
    price: number | null;
    change24hPct: number | null;
    high24h: number | null;
    low24h: number | null;
    futuresVol24hUsd: number | null;
    spotVol24hUsd: number | null;
    totalOiUsd: number | null;
    oiChange24hPct: number | null;
    fundingOiWeighted8h: number | null;
    accountLongShortRatio: number | null;
    topPositionLongShortRatio: number | null;
    liq24hTotalUsd: number | null;
    liquidityCondition: string;
    sentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'CONFLICTED' | 'UNAVAILABLE';
    sentimentSummary: string;
  };
  openInterest: MarketDataOpenInterest;
  liquidity: MarketDataLiquidity;
  funding: MarketDataFunding;
  longShort: MarketDataLongShort;
  liquidations: MarketDataLiquidations;
  estimatedLiquidationZones: MarketDataEstimatedLiquidationZones;
  liquidationHeatmap: MarketDataLiquidationHeatmap;
  volumeCvd: MarketDataVolumeCvd;
  exchangeComparison: MarketDataExchangeComparisonRow[];
  aiContext: MarketDataAiContext;
  assetExtra?: AssetIntelligenceExtra;
  supportedCoins: Array<{ symbol: string; coin: string; name: string }>;
  availableExchanges: string[];
}

// ==========================================
// BACKTESTING MODULE TYPES (STRICTLY SIMULATED)
// ==========================================
export type BacktestStrategyId = 'AH_AI_INSTITUTIONAL' | 'CUSTOM_USER_STRATEGY';

export interface BacktestConfig {
  assetClass: 'FOREX' | 'CRYPTO' | 'GOLD' | 'INDEX';
  symbol: string;
  timeframe: Timeframe;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  strategyId: BacktestStrategyId;
  initialCapital: number;
  riskPerTradePct: number;
  spreadPipsOrBps: number; // Forex/Gold in pips; Crypto in bps
  commissionPerLotOrPct: number; // Forex/Gold USD per lot round-trip; Crypto % per side
  slippagePipsOrBps: number; // Forex/Gold in pips; Crypto in bps
  partialTpEnabled: boolean;
  moveSlToBeOnTp1: boolean;
}

export interface BacktestTrade {
  id: string;
  tradeNumber: number;
  symbol: string;
  direction: 'LONG' | 'SHORT';
  timeframe: Timeframe;
  entryTime: number;
  entryTimeIso: string;
  exitTime: number;
  exitTimeIso: string;
  entryPrice: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  exitPrice: number;
  positionSizeLabel: string;
  unitsOrLots: number;
  riskAmountUsd: number;
  commissionUsd: number;
  slippageCostUsd: number;
  grossPnlUsd: number;
  netPnlUsd: number;
  rMultiple: number;
  balanceAfterUsd: number;
  outcome: 'WIN' | 'LOSS' | 'BREAKEVEN';
  tp1Hit: boolean;
  tp2Hit: boolean;
  tp3Hit: boolean;
  exitReason: string;
  entryReason: string;
  confidenceScore: number;
  methodology: string;
}

export interface BacktestEquityPoint {
  time: number;
  timeIso: string;
  equity: number;
  drawdownPct: number;
}

export interface BacktestMetrics {
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  breakevenTrades: number;
  winRatePct: number;
  netPnlUsd: number;
  netReturnPct: number;
  grossProfitUsd: number;
  grossLossUsd: number;
  profitFactor: number | null;
  maxDrawdownUsd: number;
  maxDrawdownPct: number;
  avgRiskReward: number;
  expectancyUsd: number;
  finalBalanceUsd: number;
  barsEvaluated: number;
}

export interface BacktestResult {
  id: string;
  simulated: true;
  createdAt: string;
  config: BacktestConfig;
  dataSource: string;
  requestedStartIso: string;
  requestedEndIso: string;
  actualCoverageStartIso: string | null;
  actualCoverageEndIso: string | null;
  coverageLimited: boolean;
  coverageMessage?: string;
  dataUnavailable?: boolean;
  metrics: BacktestMetrics;
  equityCurve: BacktestEquityPoint[];
  trades: BacktestTrade[];
  strategyLabel: string;
}

// ==========================================
// PAPER TRADING MODULE TYPES (STRICTLY VIRTUAL)
// ==========================================
export type PaperTradingMode = 'MANUAL' | 'AUTO_AI';

export interface PaperPosition {
  id: string;
  simulated: true;
  symbol: string;
  category: AssetCategory;
  direction: 'LONG' | 'SHORT';
  source: 'MANUAL' | 'AI_AUTO' | 'AI_MANUAL_IMPORT';
  signalId?: string;
  signalTradeCode?: string;
  timeframe: Timeframe;
  entryPrice: number;
  currentPrice: number;
  stopLoss: number;
  effectiveStopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  initialSize: number; // Lots for Forex/Gold, Coin units for Crypto
  remainingSize: number;
  sizeLabel: string;
  leverage: number;
  marginUsedUsd: number;
  spreadApplied: number;
  slippageApplied: number;
  commissionUsd: number;
  unrealizedPnlUsd: number;
  realizedPartialPnlUsd: number;
  tp1Hit: boolean;
  tp2Hit: boolean;
  breakEvenActive: boolean;
  riskAmountUsd: number;
  entryReason: string;
  signalSnapshot?: TradeSignal;
  marketSnapshot?: {
    bid: number;
    ask: number;
    spread: number;
    source: string;
    timestamp: string;
    marketDataVerdict?: string;
  };
  openedAt: string;
  updatedAt: string;
}

export interface PaperClosedTrade {
  id: string;
  simulated: true;
  symbol: string;
  category: AssetCategory;
  direction: 'LONG' | 'SHORT';
  source: 'MANUAL' | 'AI_AUTO' | 'AI_MANUAL_IMPORT';
  signalId?: string;
  signalTradeCode?: string;
  timeframe: Timeframe;
  entryPrice: number;
  exitPrice: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  size: number;
  sizeLabel: string;
  leverage: number;
  riskAmountUsd: number;
  commissionUsd: number;
  grossPnlUsd: number;
  netPnlUsd: number;
  rMultiple: number;
  outcome: 'WIN' | 'LOSS' | 'BREAKEVEN';
  tp1Hit: boolean;
  tp2Hit: boolean;
  tp3Hit: boolean;
  entryReason: string;
  exitReason: string;
  signalSnapshot?: TradeSignal;
  marketSnapshot?: {
    bid: number;
    ask: number;
    spread: number;
    source: string;
    timestamp: string;
    marketDataVerdict?: string;
  };
  openedAt: string;
  closedAt: string;
}

export interface PaperPerformanceStats {
  totalClosedTrades: number;
  winningTrades: number;
  losingTrades: number;
  breakevenTrades: number;
  winRatePct: number;
  realizedPnlUsd: number;
  unrealizedPnlUsd: number;
  netPnlUsd: number;
  profitFactor: number | null;
  maxDrawdownUsd: number;
  maxDrawdownPct: number;
  avgRiskReward: number;
}

export interface PaperAccountConfig {
  startingBalanceUsd: number;
  mode: PaperTradingMode;
  defaultRiskPct: number;
  defaultLeverage: number;
  slippagePipsOrBps: number;
  commissionPerLotUsd: number;
  cryptoFeePct: number;
  partialTpEnabled: boolean;
  moveSlToBeOnTp1: boolean;
  autoExecuteMinConfidence: number;
}

export interface PaperAccountState {
  simulated: true;
  config: PaperAccountConfig;
  availableBalanceUsd: number;
  equityUsd: number;
  usedMarginUsd: number;
  peakEquityUsd: number;
  openPositions: PaperPosition[];
  closedTrades: PaperClosedTrade[];
  stats: PaperPerformanceStats;
  lastTickEvaluatedAt: string | null;
  updatedAt: string;
}

export interface PaperOrderInput {
  symbol: string;
  direction: 'LONG' | 'SHORT';
  timeframe?: Timeframe;
  orderSize?: number; // Lots for FX/Gold, Units for Crypto (optional if riskPct used)
  riskPct?: number;
  leverage?: number;
  stopLoss?: number;
  tp1?: number;
  tp2?: number;
  tp3?: number;
  entryReason?: string;
}

// ==========================================
// MARKET FEED DIAGNOSTICS & SENTIMENT ENGINE
// ==========================================
export type FeedHealthState =
  | 'Connecting to Market Feed'
  | 'Market Feed Connected'
  | 'Reconnecting to Provider'
  | 'Provider Temporarily Unavailable'
  | 'Insufficient Market Data';

export interface FeedProviderStatusItem {
  id: string;
  name: string;
  assetScope: 'CRYPTO' | 'FOREX' | 'GOLD' | 'MACRO';
  status: 'CONNECTED' | 'RECONNECTING' | 'DEGRADED' | 'UNAVAILABLE';
  label: FeedHealthState;
  latencyMs: number | null;
  lastSuccessAt: string | null;
  lastError?: string | null;
}

export interface MarketFeedHealthSummary {
  overallStatus: FeedHealthState;
  connectedCount: number;
  totalCount: number;
  providers: FeedProviderStatusItem[];
  updatedAt: string;
}

export type SentimentMarketType = 'ALL' | 'CRYPTO' | 'FOREX' | 'GOLD' | 'INDEX';
export type SentimentBias = 'BULLISH' | 'BEARISH' | 'NEUTRAL';
export type SentimentHistoryTimeframe = '1H' | '4H' | '12H' | '24H' | '7D' | '30D';
export type SentimentStrengthLabel = 'STRONG' | 'MODERATE' | 'WEAK';
export type SentimentConfidenceLevel = 'HIGH' | 'MEDIUM' | 'LOW';

export interface SentimentTimeframeSummary {
  timeframe: Timeframe;
  score: number;
  bias: SentimentBias;
  strengthLabel: SentimentStrengthLabel;
  confidenceLevel: SentimentConfidenceLevel;
  horizonNote: string;
  priceMomentumPct: number | null;
  candleTrendBias: SentimentBias | 'UNAVAILABLE';
  sourceCoveragePct: number;
}

export interface SentimentComparisonItem {
  symbol: string;
  name: string;
  category: AssetCategory;
  timeframe: Timeframe;
  price: number | null;
  priceChange24hPct: number | null;
  score: number;
  bias: SentimentBias;
  strengthLabel: SentimentStrengthLabel;
  confidenceLevel: SentimentConfidenceLevel;
  retailLongPct: number | null;
  institutionalBias: SentimentBias | 'UNAVAILABLE';
  fearGreedValue: number | null;
  newsBias: SentimentBias | 'UNAVAILABLE';
  divergenceCount: number;
  hasHighDivergence: boolean;
  topDivergenceNote: string | null;
  coveragePct: number;
  updatedAt: string;
}

export interface SentimentSourceMeta {
  status: 'LIVE' | 'STALE' | 'ESTIMATED' | 'UNAVAILABLE';
  source: string;
  timestamp: string;
  freshnessSec: number | null;
  methodologyNote: string;
  unavailableReason?: string;
}

export interface RetailSentimentData {
  meta: SentimentSourceMeta;
  available: boolean;
  longPct: number | null;
  shortPct: number | null;
  longShortRatio: number | null;
  changePct: number | null;
  contrarianSignal: 'BULLISH_CONTRARIAN' | 'BEARISH_CONTRARIAN' | 'NEUTRAL' | 'UNAVAILABLE';
  crowdLabel: string;
  brokerDisclaimer: string;
  venues: Array<{
    venue: string;
    longPct: number;
    shortPct: number;
    ratio: number;
    updatedAt: string | null;
  }>;
}

export interface InstitutionalSentimentData {
  meta: SentimentSourceMeta;
  available: boolean;
  bias: SentimentBias | 'UNAVAILABLE';
  cotMarketName?: string;
  reportDate: string | null;
  delayDisclosure: string;
  commercialLong: number | null;
  commercialShort: number | null;
  commercialNet: number | null;
  nonCommercialLong: number | null;
  nonCommercialShort: number | null;
  nonCommercialNet: number | null;
  openInterestContracts: number | null;
  topTraderLongPct: number | null;
  topTraderShortPct: number | null;
  topTraderRatio: number | null;
  futuresFlowNote: string;
  exchangeBreakdown: Array<{
    exchange: string;
    longPct: number | null;
    shortPct: number | null;
    oiUsd: number | null;
    funding8hPct: number | null;
  }>;
}

export interface NewsSentimentItem {
  id: string;
  title: string;
  source: string;
  publishedAt: string;
  affectedAssets: string[];
  classification: SentimentBias;
  impact: 'HIGH' | 'MEDIUM' | 'LOW';
  url?: string;
  rationale: string;
}

export interface NewsSentimentSummary {
  meta: SentimentSourceMeta;
  available: boolean;
  bullishCount: number;
  bearishCount: number;
  neutralCount: number;
  overallBias: SentimentBias | 'UNAVAILABLE';
  score: number | null;
  items: NewsSentimentItem[];
}

export interface SocialSentimentData {
  meta: SentimentSourceMeta;
  available: boolean;
  market: SentimentMarketType;
  score: number | null;
  bias: SentimentBias | 'UNAVAILABLE';
  discussionVolume: number;
  volumeChangePct: number | null;
  positiveSharePct: number | null;
  negativeSharePct: number | null;
  topics: string[];
  highlights: Array<{
    title: string;
    source: string;
    publishedAt: string;
    sentiment: SentimentBias;
  }>;
}

export interface FearGreedData {
  meta: SentimentSourceMeta;
  available: boolean;
  value: number | null;
  classification: string;
  previousValue: number | null;
  change: number | null;
  isCryptoNative: boolean;
}

export interface SentimentDivergenceItem {
  id: string;
  type: 'RETAIL_VS_INSTITUTIONAL' | 'PRICE_VS_SENTIMENT' | 'CROWDED_LONG' | 'CROWDED_SHORT' | 'EXTREME_FEAR' | 'EXTREME_GREED';
  severity: 'HIGH' | 'MEDIUM' | 'INFO';
  title: string;
  detail: string;
  signalImplication: string;
}

export interface SentimentHistoryPoint {
  timestamp: string;
  score: number;
  bullishPct: number;
  bearishPct: number;
  neutralPct: number;
  price: number | null;
  retailLongPct: number | null;
}

export interface SentimentAlertRule {
  id: string;
  market: SentimentMarketType;
  symbol: string;
  condition: 'EXTREME_GREED' | 'EXTREME_FEAR' | 'RAPID_SHIFT' | 'SCORE_ABOVE' | 'SCORE_BELOW' | 'DIVERGENCE';
  threshold: number;
  active: boolean;
  lastTriggeredAt?: string;
  lastMessage?: string;
  createdAt: string;
}

export interface SentimentAiContext {
  available: boolean;
  market: SentimentMarketType;
  symbol: string;
  score: number; // 0 - 100
  bias: SentimentBias;
  moodLabel: string;
  summary: string;
  supportingReasons: string[];
  warningReasons: string[];
  contradictsTechnical?: boolean;
  freshnessStatus: 'LIVE' | 'STALE' | 'ESTIMATED' | 'UNAVAILABLE';
  dataCoverageLabel: string;
}

export interface SentimentAnalysisBundle {
  market: SentimentMarketType;
  category: AssetCategory;
  symbol: string;
  instrumentName: string;
  analysisTimeframe: Timeframe;
  price: number | null;
  priceChange24hPct: number | null;
  updatedAt: string;
  dashboard: {
    overallBias: SentimentBias;
    score: number; // 0 to 100
    bullishPct: number;
    bearishPct: number;
    neutralPct: number;
    marketMood: string;
    strengthPct: number;
    strengthLabel: SentimentStrengthLabel;
    confidenceLevel: SentimentConfidenceLevel;
    probabilityDisclaimer: string;
    trendDirection: 'RISING' | 'FALLING' | 'FLAT';
    trendDelta: number;
    coveragePct: number;
    connectedSourcesCount: number;
    totalSourcesCount: number;
    freshnessLabel: string;
    methodology: string;
    componentWeights: Array<{
      component: string;
      status: 'LIVE' | 'ESTIMATED' | 'UNAVAILABLE';
      weightPct: number;
      contributionScore: number | null;
      source: string;
    }>;
  };
  timeframeSentiment: SentimentTimeframeSummary;
  multiTimeframeMatrix: SentimentTimeframeSummary[];
  retail: RetailSentimentData;
  institutional: InstitutionalSentimentData;
  news: NewsSentimentSummary;
  social: SocialSentimentData;
  fearGreed: FearGreedData;
  currencyStrength: CurrencyStrengthItem[];
  divergences: SentimentDivergenceItem[];
  historyTimeframe: SentimentHistoryTimeframe;
  history: SentimentHistoryPoint[];
  aiIntegration: SentimentAiContext;
  supportedSymbols: Array<{ symbol: string; name: string; category: AssetCategory }>;
}


