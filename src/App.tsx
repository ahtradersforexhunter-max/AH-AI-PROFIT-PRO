import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { X } from 'lucide-react';
import type {
  ChartIndicatorsState,
  ChartSettingsConfig,
  IndicatorSettingsConfig,
  JournalEntry,
  LiveCandleUpdate,
  MarketInstrument,
  MarketQuote,
  MarketTick,
  PaperAccountState,
  PriceAlert,
  SentimentAlertRule,
  TechnicalSnapshot,
  TerminalNotification,
  Timeframe,
  TradeSignal,
  UserCustomStrategy,
  VipMember,
  VipMessage,
} from './types/trading';
import { DEFAULT_CHART_INDICATORS, DEFAULT_INDICATOR_SETTINGS } from './lib/indicators';
import {
  apiFetch,
  getSessionToken,
  logoutSession,
  restoreSession,
  setUnauthorizedHandler,
} from './lib/api';
import { auth, signInWithGooglePopup, testFirestoreConnection } from './lib/firebase';
import ahTradingLogo from './assets/images/ah_trading_logo_1795967832410.jpg';
import { ensureUserProfileInFirestore, syncJournalToFirestore, syncSignalToFirestore } from './lib/firestoreSync';
import { syncServerClock } from './lib/timezones';
import {
  applyAppThemeMode,
  loadAppThemeMode,
  saveAppThemeMode,
  type AppThemeMode,
} from './lib/appTheme';
import {
  getNotificationPermission,
  isDesktopApp,
  requestNativeNotificationPermission,
  showNativeSystemNotification,
  type NativeNotificationPermission,
} from './lib/nativeNotifications';
import ErrorBoundary from './components/ErrorBoundary';
import PinGate from './components/PinGate';
import TerminalHeader from './components/TerminalHeader';
import TerminalSidebar, { type SidebarTabId } from './components/TerminalSidebar';
import DashboardView from './components/DashboardView';
import MarketWatchView from './components/MarketWatchView';
import MarketDataView from './components/MarketDataView';
import SentimentAnalysisView from './components/SentimentAnalysisView';
import LiveChartView from './components/LiveChartView';
import RightAiPanel from './components/RightAiPanel';
import BottomTradeTerminal from './components/BottomTradeTerminal';
import AiAssistantView from './components/AiAssistantView';
import AiAnalysisView from './components/AiAnalysisView';
import SignalsView from './components/SignalsView';
import VipCommunityView from './components/VipCommunityView';
import RiskCalculatorView from './components/RiskCalculatorView';
import EconomicCalendarView from './components/EconomicCalendarView';
import TradingJournalView from './components/TradingJournalView';
import AdminDashboardView from './components/AdminDashboardView';
import BacktestingView from './components/BacktestingView';
import PaperTradingView from './components/PaperTradingView';
import {
  ChartSettingsView,
  IndicatorsConfigView,
  NotificationsView,
  TerminalSettingsView,
} from './components/TerminalUtilityViews';
import { OfflineIndicator } from './components/PWAInstallButton';
import SmartSearchModal from './components/SmartSearchModal';

const SETTINGS_KEY = 'ah_ai_chart_settings_v1';
const INDICATORS_KEY = 'ah_ai_indicators_v1';
const INDICATOR_SETTINGS_KEY = 'ah_ai_indicator_settings_v1';

const DEFAULT_SETTINGS: ChartSettingsConfig = {
  showGrid: true,
  showOrderBlocks: true,
  showFvg: true,
  showLiquidity: true,
  showSupportResistance: true,
  showSupplyDemand: true,
  showBosChoch: true,
  showTrendlines: true,
  showFibonacci: true,
  showSignals: true,
  clockFormat12h: false,
  soundAlerts: true,
  nativeNotifications: true,
};

const DEFAULT_INDICATORS: ChartIndicatorsState = DEFAULT_CHART_INDICATORS;

function playSubtleChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.04, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
  } catch {
    // Ignore audio context restrictions
  }
}

function MainWorkspace({
  session,
  initialVipMember,
  onSessionUpdate,
  onLogout,
}: {
  session: { sub: string; role: 'TRADER' | 'ADMIN'; displayName: string };
  initialVipMember: VipMember | null;
  onSessionUpdate: (s: { sub: string; role: 'TRADER' | 'ADMIN'; displayName: string }) => void;
  onLogout: (revokeAll?: boolean) => Promise<void>;
}) {
  const [activeTab, setActiveTab] = useState<SidebarTabId>('charts');
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [rightPanelOpen, setRightPanelOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );
  const [bottomTerminalOpen, setBottomTerminalOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  const [instruments, setInstruments] = useState<MarketInstrument[]>([]);
  const [exnessStatus, setExnessStatus] = useState({ configured: false, message: '' });
  const [quotes, setQuotes] = useState<MarketQuote[]>([]);
  const [loadingQuotes, setLoadingQuotes] = useState(false);

  const [selectedSymbol, setSelectedSymbol] = useState('XAUUSD');
  const [selectedTimeframe, setSelectedTimeframe] = useState<Timeframe>('1H');
  const [activeChartSignal, setActiveChartSignal] = useState<TradeSignal | null>(null);
  const [latestSnapshot, setLatestSnapshot] = useState<TechnicalSnapshot | null>(null);
  const [chartAiRunning, setChartAiRunning] = useState(false);

  const [smartSearchOpen, setSmartSearchOpen] = useState(false);

  const [indicators, setIndicators] = useState<ChartIndicatorsState>(() => {
    try {
      const raw = localStorage.getItem(INDICATORS_KEY);
      return raw ? { ...DEFAULT_INDICATORS, ...(JSON.parse(raw) as Partial<ChartIndicatorsState>) } : DEFAULT_INDICATORS;
    } catch {
      return DEFAULT_INDICATORS;
    }
  });

  const [indicatorSettings, setIndicatorSettings] = useState<IndicatorSettingsConfig>(() => {
    try {
      const raw = localStorage.getItem(INDICATOR_SETTINGS_KEY);
      return raw
        ? { ...DEFAULT_INDICATOR_SETTINGS, ...(JSON.parse(raw) as Partial<IndicatorSettingsConfig>) }
        : DEFAULT_INDICATOR_SETTINGS;
    } catch {
      return DEFAULT_INDICATOR_SETTINGS;
    }
  });

  const [chartSettings, setChartSettings] = useState<ChartSettingsConfig>(() => {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      return raw ? { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<ChartSettingsConfig>) } : DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  });

  const [themeMode, setThemeMode] = useState<AppThemeMode>(() => loadAppThemeMode());

  useEffect(() => {
    applyAppThemeMode(themeMode);
  }, [themeMode]);

  const handleChangeThemeMode = useCallback((nextMode: AppThemeMode) => {
    setThemeMode(nextMode);
    saveAppThemeMode(nextMode);
  }, []);

  const soundAlertsRef = useRef(chartSettings.soundAlerts);
  soundAlertsRef.current = chartSettings.soundAlerts;
  const nativeNotificationsRef = useRef(chartSettings.nativeNotifications);
  nativeNotificationsRef.current = chartSettings.nativeNotifications;
  const [notificationPermission, setNotificationPermission] = useState<NativeNotificationPermission>(() =>
    getNotificationPermission()
  );

  // Auto-enable native notifications in Desktop app & gracefully prompt once on first mobile/web user interaction
  useEffect(() => {
    if (isDesktopApp()) {
      setNotificationPermission('granted');
      setChartSettings((prev) => (prev.nativeNotifications ? prev : { ...prev, nativeNotifications: true }));
      nativeNotificationsRef.current = true;
      return;
    }
    if (getNotificationPermission() !== 'default') return;
    let prompted = false;
    const triggerOnce = () => {
      if (prompted) return;
      prompted = true;
      window.removeEventListener('pointerdown', triggerOnce);
      window.removeEventListener('keydown', triggerOnce);
      requestNativeNotificationPermission()
        .then((res) => {
          setNotificationPermission(res);
          if (res === 'granted') {
            setChartSettings((prev) => (prev.nativeNotifications ? prev : { ...prev, nativeNotifications: true }));
            nativeNotificationsRef.current = true;
          }
        })
        .catch(() => undefined);
    };
    window.addEventListener('pointerdown', triggerOnce, { once: true, passive: true });
    window.addEventListener('keydown', triggerOnce, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', triggerOnce);
      window.removeEventListener('keydown', triggerOnce);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(INDICATORS_KEY, JSON.stringify(indicators));
    } catch {
      // Ignore quota errors
    }
  }, [indicators]);

  useEffect(() => {
    try {
      localStorage.setItem(INDICATOR_SETTINGS_KEY, JSON.stringify(indicatorSettings));
    } catch {
      // Ignore quota errors
    }
  }, [indicatorSettings]);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(chartSettings));
    } catch {
      // Ignore quota errors
    }
  }, [chartSettings]);

  const [signals, setSignals] = useState<TradeSignal[]>([]);
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [priceAlerts, setPriceAlerts] = useState<PriceAlert[]>([]);
  const [notifications, setNotifications] = useState<TerminalNotification[]>([]);
  const [customStrategy, setCustomStrategy] = useState<UserCustomStrategy | null>(null);
  const [paperState, setPaperState] = useState<PaperAccountState | null>(null);

  // VIP & Market WebSocket State
  const wsRef = useRef<WebSocket | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [latestTick, setLatestTick] = useState<MarketTick | null>(null);
  const [latestLiveCandle, setLatestLiveCandle] = useState<LiveCandleUpdate | null>(null);
  const selectedSymbolRef = useRef(selectedSymbol);
  selectedSymbolRef.current = selectedSymbol;
  const selectedTimeframeRef = useRef(selectedTimeframe);
  selectedTimeframeRef.current = selectedTimeframe;
  const [vipMessages, setVipMessages] = useState<VipMessage[]>([]);
  const seenVipIdsRef = useRef<Set<string>>(new Set());
  const [vipMember, setVipMember] = useState<VipMember | null>(initialVipMember);
  const [onlineCount, setOnlineCount] = useState(1);

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [notice, setNotice] = useState<string>('');

  const pushNotification = useCallback(
    (
      title: string,
      detail: string,
      level: 'info' | 'success' | 'warning' = 'info',
      tag?: string
    ) => {
      setNotifications((prev) => [
        {
          id: crypto.randomUUID(),
          title,
          detail,
          level,
          timestamp: new Date().toISOString(),
          read: false,
        },
        ...prev.slice(0, 49),
      ]);
      if (soundAlertsRef.current) {
        playSubtleChime();
      }
      if (nativeNotificationsRef.current && getNotificationPermission() === 'granted') {
        void showNativeSystemNotification({
          title,
          body: detail,
          tag,
        });
      }
    },
    []
  );

  const handleEnableNativeNotifications = useCallback(async () => {
    const result = await requestNativeNotificationPermission();
    setNotificationPermission(result);
    if (result === 'granted') {
      setChartSettings((prev) => ({ ...prev, nativeNotifications: true }));
      nativeNotificationsRef.current = true;
      pushNotification(
        'AH TRADING Alerts Enabled',
        'Mobile aur Desktop notifications active ho gayi hain. Ab har AI message, setup, TP/SL aur VIP trade popup show hoga.',
        'success',
        'ah-notifications-enabled'
      );
    } else if (result === 'denied') {
      setNotice('Notifications are blocked by browser settings. Enable them from the address bar site settings.');
    }
  }, [pushNotification]);

  const handleTestNativeNotification = useCallback(() => {
    if (getNotificationPermission() !== 'granted') {
      void handleEnableNativeNotifications();
      return;
    }
    pushNotification(
      `AH TRADING Test · ${selectedSymbol}`,
      'Real Mobile & Desktop notification active hai — AI messages, setups, SL/TP aur VIP trades yahan show honge.',
      'success',
      `ah-test-${Date.now()}`
    );
  }, [handleEnableNativeNotifications, pushNotification, selectedSymbol]);

  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (user) {
        ensureUserProfileInFirestore().catch(() => undefined);
        apiFetch<{ member: VipMember }>('/api/vip/link-firebase', {
          method: 'POST',
          body: JSON.stringify({
            firebaseUid: user.uid,
            email: user.email || undefined,
            displayName: user.displayName || undefined,
          }),
        })
          .then((res) => {
            if (res?.member) setVipMember(res.member);
          })
          .catch(() => undefined);
      }
    });
    return () => unsub();
  }, []);

  const loadPlatformData = useCallback(async () => {
    try {
      const [instRes, sigRes, jRes, aRes, vipRes, stratRes, paperRes] = await Promise.all([
        apiFetch<{ instruments: MarketInstrument[]; exness: { configured: boolean; message: string } }>(
          '/api/market/instruments'
        ),
        apiFetch<{ signals: TradeSignal[] }>('/api/signals'),
        apiFetch<{ entries: JournalEntry[] }>('/api/journal'),
        apiFetch<{ alerts: PriceAlert[] }>('/api/alerts'),
        apiFetch<{ member: VipMember; messages: VipMessage[]; membersCount: number }>('/api/vip/status'),
        apiFetch<{ strategy: UserCustomStrategy | null }>('/api/ai/strategy').catch(() => ({ strategy: null })),
        apiFetch<{ state: PaperAccountState }>('/api/paper/state').catch(() => ({ state: null })),
      ]);
      setInstruments(instRes.instruments);
      setExnessStatus(instRes.exness);
      setSignals((sigRes.signals || []).filter((s): s is TradeSignal => Boolean(s && s.id)));
      setJournalEntries(jRes.entries);
      setPriceAlerts(aRes.alerts);
      setVipMember(vipRes.member);
      (vipRes.messages || []).forEach((x) => {
        if (x?.id) seenVipIdsRef.current.add(x.id);
      });
      setVipMessages(vipRes.messages);
      setCustomStrategy(stratRes?.strategy || null);
      if (paperRes?.state) setPaperState(paperRes.state);
    } catch {
      // Handled by individual views
    }
  }, []);

  const refreshQuotes = useCallback(async () => {
    setLoadingQuotes(true);
    try {
      const res = await apiFetch<{ quotes: MarketQuote[]; serverTimeMs?: number }>('/api/market/quotes');
      syncServerClock(res.serverTimeMs);
      setQuotes(res.quotes);
    } catch {
      // Keep prior quotes on temporary upstream hiccup
    } finally {
      setLoadingQuotes(false);
    }
  }, []);

  useEffect(() => {
    loadPlatformData();
    refreshQuotes();
    const qTimer = setInterval(refreshQuotes, 12_000);
    return () => clearInterval(qTimer);
  }, [loadPlatformData, refreshQuotes]);

  // WebSocket Connection (Real-Time VIP Chat & Live Market Events)
  useEffect(() => {
    const token = getSessionToken();
    if (!token) return;

    let closedByCleanup = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let reconnectAttempts = 0;

    const clearTimers = () => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
    };

    const connect = () => {
      if (closedByCleanup) return;
      const existing = wsRef.current;
      if (existing && (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)) {
        return;
      }

      const liveToken = getSessionToken();
      if (!liveToken) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws?token=${encodeURIComponent(liveToken)}`;
      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        if (!closedByCleanup && !reconnectTimer) {
          const attempt = Math.min(reconnectAttempts++, 5);
          const delay = Math.min(12_000, 1200 * Math.pow(1.8, attempt));
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            connect();
          }, delay);
        }
        return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        reconnectAttempts = 0;
        setWsConnected(true);
        try {
          ws.send(
            JSON.stringify({
              type: 'market:subscribe',
              payload: { symbol: selectedSymbolRef.current, timeframe: selectedTimeframeRef.current },
            })
          );
        } catch {
          // Ignore send errors on closing socket
        }

        if (pingTimer) clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(JSON.stringify({ type: 'ping' }));
            } catch {
              // Ignore ping failure
            }
          }
        }, 15_000);
      };

      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          // Ignore close error
        }
      };

      ws.onclose = (ev) => {
        setWsConnected(false);
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (ev.code === 4001) {
          return;
        }
        if (!closedByCleanup && !reconnectTimer) {
          const attempt = Math.min(reconnectAttempts++, 5);
          const delay = Math.min(15_000, 1500 * Math.pow(2, attempt)) + Math.floor(Math.random() * 500);
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            connect();
          }, delay);
        }
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data) as { type: string; payload: unknown };
          if (msg.type === 'pong') {
            const p = msg.payload as { serverTimeMs?: number } | undefined;
            syncServerClock(p?.serverTimeMs);
          } else if (msg.type === 'vip:init') {
            const p = msg.payload as {
              messages: VipMessage[];
              member: VipMember;
              onlineCount: number;
              serverTimeMs?: number;
            };
            syncServerClock(p.serverTimeMs);
            (p.messages || []).forEach((x) => {
              if (x?.id) seenVipIdsRef.current.add(x.id);
            });
            setVipMessages(p.messages);
            setVipMember(p.member);
            setOnlineCount(p.onlineCount);
          } else if (msg.type === 'vip:presence') {
            const p = msg.payload as { onlineCount: number };
            setOnlineCount(p.onlineCount);
          } else if (msg.type === 'vip:message') {
            const m = msg.payload as VipMessage | undefined;
            if (!m || !m.id) return;
            const isNewMessage = !seenVipIdsRef.current.has(m.id);
            seenVipIdsRef.current.add(m.id);
            setVipMessages((prev) => (prev.some((x) => x && x.id === m.id) ? prev : [...prev, m]));
            if (isNewMessage && m.senderId !== session.sub) {
              const previewText =
                (m.text && m.text.trim()) ||
                (m.mediaType === 'image'
                  ? 'Shared a chart photo in VIP Community'
                  : m.mediaType === 'video'
                  ? 'Shared a video in VIP Community'
                  : 'New VIP Community message');
              const looksLikeTrade =
                /\b(ENTRY|SL|TP1|LONG|SHORT)\b/i.test(previewText) || /AH-\d+/i.test(previewText);
              pushNotification(
                looksLikeTrade ? `VIP Trade · ${m.senderName}` : `VIP Message · ${m.senderName}`,
                previewText.length > 150 ? `${previewText.slice(0, 147)}...` : previewText,
                looksLikeTrade ? 'success' : 'info',
                `vip-${m.id}`
              );
            }
          } else if (msg.type === 'vip:updated') {
            const m = msg.payload as VipMessage | undefined;
            if (!m || !m.id) return;
            setVipMessages((prev) => prev.map((x) => (x && x.id === m.id ? m : x)));
          } else if (msg.type === 'vip:deleted') {
            const p = msg.payload as { id?: string } | undefined;
            if (!p?.id) return;
            setVipMessages((prev) => prev.filter((x) => x && x.id !== p.id));
          } else if (msg.type === 'vip:member_updated') {
            const mem = msg.payload as VipMember | undefined;
            if (mem && mem.id === session.sub) setVipMember(mem);
          } else if (msg.type === 'vip:error') {
            setNotice(String(msg.payload));
          } else if (msg.type === 'market:quotes') {
            const p = msg.payload as { quotes?: MarketQuote[]; serverTimeMs?: number } | MarketQuote[];
            if (Array.isArray(p)) {
              setQuotes(p);
            } else if (p && Array.isArray(p.quotes)) {
              syncServerClock(p.serverTimeMs);
              setQuotes(p.quotes);
            }
          } else if (msg.type === 'market:tick') {
            const tick = msg.payload as MarketTick | undefined;
            if (!tick || !tick.symbol || !Number.isFinite(tick.price)) return;
            syncServerClock(tick.serverTimeMs);
            setLatestTick(tick);
            setQuotes((prev) =>
              prev.map((q) =>
                q.symbol === tick.symbol
                  ? {
                      ...q,
                      price: tick.price,
                      bid: tick.bid,
                      ask: tick.ask,
                      change24hPct: tick.change24hPct || q.change24hPct,
                      timestamp: tick.timestamp,
                      source: tick.source,
                      connectionStatus: 'CONNECTED',
                      marketStatus: tick.marketStatus || q.marketStatus,
                      latencyMs: tick.latencyMs ?? q.latencyMs,
                    }
                  : q
              )
            );
          } else if (msg.type === 'market:candle') {
            const p = msg.payload as LiveCandleUpdate | undefined;
            if (!p || !p.symbol || !p.timeframe || !p.candle) return;
            syncServerClock(p.serverTimeMs);
            setLatestLiveCandle(p);
          } else if (msg.type === 'signal:created') {
            const sig = msg.payload as TradeSignal | undefined;
            if (!sig || !sig.id) return;
            setSignals((prev) => {
              const clean = prev.filter((s): s is TradeSignal => Boolean(s && s.id));
              return clean.some((s) => s.id === sig.id) ? clean : [sig, ...clean];
            });
            pushNotification(
              `AI Setup ${sig.tradeCode}`,
              `${sig.symbol} (${sig.timeframe}) · ${sig.confirmationStatus || sig.direction}`,
              'info',
              `signal-created-${sig.id}`
            );
          } else if (msg.type === 'signal:updated') {
            const sig = msg.payload as TradeSignal | undefined;
            if (!sig || !sig.id) return;
            let wasWaiting = false;
            setSignals((prev) =>
              prev.filter((s): s is TradeSignal => Boolean(s && s.id)).map((s) => {
                if (s.id === sig.id) {
                  wasWaiting = s.confirmationStatus === 'WAITING FOR CANDLE CLOSE';
                  return sig;
                }
                return s;
              })
            );
            setActiveChartSignal((cur) => (cur && cur.id === sig.id ? sig : cur));
            syncSignalToFirestore(sig).catch(() => undefined);

            if (
              wasWaiting &&
              (sig.confirmationStatus === 'CONFIRMED BUY' || sig.confirmationStatus === 'CONFIRMED SELL')
            ) {
              const txt = `${sig.tradeCode} (${sig.symbol}) CONFIRMED ${sig.direction} (${sig.confirmationStatus}) on candle close @ ${sig.candleClosingPrice ?? sig.entry}!`;
              setNotice(txt);
              pushNotification(`Candle Confirmed · ${sig.symbol}`, txt, 'success', `signal-confirmed-${sig.id}`);
            } else if (sig.status === 'SL_HIT') {
              const apology =
                sig.slApologyMessage ||
                "AH AI Trading Assistant — STOP LOSS HIT: I'm sorry. Our trade setup has reached its Stop Loss. The trade is closed, and the loss has been recorded in your trading history. We will reassess the market before suggesting another setup.";
              setNotice(apology);
              pushNotification(`${sig.tradeCode} (${sig.symbol}) · SL HIT`, apology, 'warning', `signal-sl-${sig.id}`);
            } else {
              const txt = `${sig.tradeCode} (${sig.symbol}) updated: ${sig.status}`;
              setNotice(txt);
              pushNotification(
                'Signal Update',
                txt,
                sig.status.startsWith('TP') ? 'success' : 'warning',
                `signal-status-${sig.id}-${sig.status}`
              );
            }
          } else if (msg.type === 'journal:created') {
            const entry = msg.payload as JournalEntry | undefined;
            if (!entry || !entry.id) return;
            syncJournalToFirestore(entry).catch(() => undefined);
            setJournalEntries((prev) => (prev.some((e) => e && e.id === entry.id) ? prev : [entry, ...prev]));
          } else if (msg.type === 'journal:updated') {
            const entry = msg.payload as JournalEntry | undefined;
            if (!entry || !entry.id) return;
            syncJournalToFirestore(entry).catch(() => undefined);
            setJournalEntries((prev) =>
              prev.some((e) => e && e.id === entry.id)
                ? prev.map((e) => (e && e.id === entry.id ? entry : e))
                : [entry, ...prev]
            );
          } else if (msg.type === 'strategy:updated') {
            const nextStrat = (msg.payload as UserCustomStrategy | null) ?? null;
            setCustomStrategy(nextStrat);
          } else if (msg.type === 'paper:updated') {
            const nextPaper = msg.payload as PaperAccountState | undefined;
            if (nextPaper && Array.isArray(nextPaper.openPositions)) {
              setPaperState(nextPaper);
            }
          } else if (msg.type === 'alert:triggered') {
            const alert = msg.payload as PriceAlert | undefined;
            if (!alert || !alert.id) return;
            setPriceAlerts((prev) => prev.map((a) => (a && a.id === alert.id ? alert : a)));
            const txt = `${alert.symbol} ${alert.condition} ${alert.targetPrice}`;
            setNotice(`Price Alert Triggered: ${txt}`);
            pushNotification('Price Alert Triggered', txt, 'warning', `alert-${alert.id}`);
          } else if (msg.type === 'sentiment:alert') {
            const sa = msg.payload as SentimentAlertRule | undefined;
            if (!sa || !sa.id) return;
            const txt = sa.lastMessage || `${sa.symbol} ${sa.condition} (${sa.threshold})`;
            setNotice(`Sentiment Alert: ${txt}`);
            pushNotification('Sentiment Alert', txt, 'warning', `sentiment-alert-${sa.id}-${sa.lastTriggeredAt || ''}`);
          }
        } catch {
          // Ignore invalid WS messages
        }
      };
    };

    const handleResume = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        reconnectAttempts = 0;
        const current = wsRef.current;
        if (current && current.readyState === WebSocket.OPEN) {
          try {
            current.send(JSON.stringify({ type: 'ping' }));
          } catch {
            connect();
          }
        } else {
          connect();
        }
      }
    };

    connect();
    window.addEventListener('online', handleResume);
    document.addEventListener('visibilitychange', handleResume);

    return () => {
      closedByCleanup = true;
      window.removeEventListener('online', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
      clearTimers();
      wsRef.current?.close();
    };
  }, [session.sub, session.role, pushNotification]);

  useEffect(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'market:subscribe',
          payload: { symbol: selectedSymbol, timeframe: selectedTimeframe },
        })
      );
    }
  }, [selectedSymbol, selectedTimeframe]);

  const handleViewSignalOnChart = (signal: TradeSignal) => {
    if (!signal || !signal.symbol) return;
    setSelectedSymbol(signal.symbol);
    setSelectedTimeframe(signal.timeframe);
    setActiveChartSignal(signal);
    setActiveTab('charts');
  };

  const handleSignalCreated = (sig: TradeSignal | undefined) => {
    if (!sig || !sig.id) return;
    setSignals((prev) => {
      const clean = prev.filter((s): s is TradeSignal => Boolean(s && s.id));
      return clean.some((s) => s.id === sig.id) ? clean : [sig, ...clean];
    });
  };

  const handleEvaluateSignal = async (signalId: string) => {
    const res = await apiFetch<{ signal?: TradeSignal; livePrice?: number }>(
      `/api/signals/${signalId}/evaluate`,
      { method: 'POST' }
    );
    if (!res?.signal?.id) {
      throw new Error('Signal evaluation returned an empty payload.');
    }
    setSignals((prev) =>
      prev.filter((s): s is TradeSignal => Boolean(s && s.id)).map((s) => (s.id === res.signal!.id ? res.signal! : s))
    );
    setNotice(`${res.signal.tradeCode} evaluated at live price ${res.livePrice}: ${res.signal.status}`);
  };

  const handleRunAiFromChart = async (sym: string, tf: Timeframe) => {
    setChartAiRunning(true);
    try {
      const res = await apiFetch<{
        signal?: TradeSignal;
        snapshot?: TechnicalSnapshot;
        lockedExisting?: boolean;
        message?: string;
      }>('/api/ai/analyze', {
        method: 'POST',
        body: JSON.stringify({ symbol: sym, timeframe: tf }),
      });
      if (res?.snapshot) setLatestSnapshot(res.snapshot);
      if (!res?.signal?.id) {
        throw new Error('AI analysis completed without a trade signal payload. Please try again.');
      }
      handleSignalCreated(res.signal);
      setActiveChartSignal(res.signal);
      await syncSignalToFirestore(res.signal).catch(() => undefined);
      if (res.lockedExisting) {
        setNotice(
          res.message ||
            `Existing setup ${res.signal.tradeCode} (${res.signal.symbol}) remains valid and locked until invalidated or closed.`
        );
      } else {
        setNotice(`${res.signal.tradeCode}: ${res.signal.confirmationStatus || res.signal.direction} on ${sym} (${tf})`);
      }
      return { signal: res.signal, snapshot: res.snapshot };
    } finally {
      setChartAiRunning(false);
    }
  };

  const handleRefreshSnapshot = async () => {
    try {
      const res = await apiFetch<{ snapshot: TechnicalSnapshot }>(
        `/api/market/technical?symbol=${encodeURIComponent(selectedSymbol)}&timeframe=${encodeURIComponent(selectedTimeframe)}`
      );
      if (res.snapshot) setLatestSnapshot(res.snapshot);
    } catch {
      // Ignore silent refresh error
    }
  };

  const handlePaperTradeSignal = async (sig: TradeSignal) => {
    try {
      const res = await apiFetch<{ state: PaperAccountState }>('/api/paper/execute-signal', {
        method: 'POST',
        body: JSON.stringify({ signalId: sig.id }),
      });
      setPaperState(res.state);
      setNotice(`Virtual paper trade opened for ${sig.tradeCode} (${sig.symbol}).`);
      setActiveTab('paper');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to execute paper trade.');
    }
  };

  const handleShareToVip = async (sig: TradeSignal) => {
    if (wsRef.current?.readyState === WebSocket.OPEN && (session.role === 'ADMIN' || vipMember?.status === 'active')) {
      wsRef.current.send(
        JSON.stringify({
          type: 'vip:message',
          payload: {
            text: `${sig.tradeCode} (v${sig.version}) · ${sig.symbol} ${sig.direction} (${sig.timeframe}) | Entry: ${sig.entry} | SL: ${sig.stopLoss} | TP1: ${sig.tp1} | TP2: ${sig.tp2} | TP3: ${sig.tp3} | R:R 1:${sig.riskReward}`,
            mediaType: 'none',
          },
        })
      );
      setNotice(`Shared ${sig.tradeCode} to VIP Community.`);
    } else {
      setNotice(`Copied ${sig.tradeCode} to clipboard.`);
    }
  };

  const sendVipWsMessage = (payload: {
    text: string;
    mediaUrl?: string;
    mediaType: 'none' | 'image' | 'video';
    replyToId?: string;
    replyPreview?: string;
  }) => {
    wsRef.current?.send(JSON.stringify({ type: 'vip:message', payload }));
  };

  const handleGoogleSync = async () => {
    try {
      await signInWithGooglePopup();
      setNotice('Cloud sync connected via Google.');
    } catch {
      setNotice('Google sign-in popup cancelled or blocked.');
    }
  };

  const activeInstrument = useMemo(
    () => instruments.find((i) => i.symbol === selectedSymbol) || instruments[0],
    [instruments, selectedSymbol]
  );
  const activeQuote = useMemo(
    () => quotes.find((q) => q.symbol === selectedSymbol),
    [quotes, selectedSymbol]
  );

  const unreadNotifications = notifications.filter((n) => !n.read).length;
  const activeSignalsCount = signals.filter(
    (s) => s && !['CLOSED', 'SL_HIT', 'TP3_HIT', 'INVALIDATED'].includes(s.status)
  ).length;

  return (
    <div className="min-h-screen bg-[#080808] text-[#F5F5F5] flex flex-col">
      {/* Fixed Broker Terminal Header */}
      <TerminalHeader
        selectedSymbol={selectedSymbol}
        activeInstrument={activeInstrument}
        activeQuote={activeQuote}
        wsConnected={wsConnected}
        clockFormat12h={chartSettings.clockFormat12h}
        firebaseConnected={Boolean(firebaseUser)}
        unreadNotifications={unreadNotifications}
        notificationPermission={notificationPermission}
        nativeNotificationsEnabled={chartSettings.nativeNotifications}
        onEnableNativeNotifications={() => void handleEnableNativeNotifications()}
        onOpenNotifications={() => {
          setActiveTab('notifications');
          setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
        }}
        onToggleClockFormat={() =>
          setChartSettings((prev) => ({ ...prev, clockFormat12h: !prev.clockFormat12h }))
        }
        onToggleMobileSidebar={() => setMobileMenuOpen((v) => !v)}
        onOpenGoogleSync={handleGoogleSync}
        onOpenCharts={() => setActiveTab('charts')}
        onOpenMarketWatch={() => setActiveTab('marketwatch')}
        onOpenSmartSearch={() => setSmartSearchOpen(true)}
      />

      {/* Fixed Vertical Left Sidebar */}
      <TerminalSidebar
        activeTab={activeTab}
        expanded={sidebarExpanded}
        mobileOpen={mobileMenuOpen}
        unreadNotifications={unreadNotifications}
        activeSignalsCount={activeSignalsCount}
        paperPositionsCount={paperState?.openPositions.length ?? 0}
        isAdmin={session.role === 'ADMIN'}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          if (tab === 'notifications') {
            setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
          }
        }}
        onToggleExpand={() => setSidebarExpanded((v) => !v)}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Terminal Content Shell offset for fixed header (h-12) and desktop sidebar */}
      <div
        className={`pt-12 flex-1 flex flex-col min-w-0 overflow-x-clip transition-all duration-200 ${
          sidebarExpanded ? 'lg:pl-52' : 'lg:pl-14'
        }`}
      >
        {/* Real-time Toast Strip */}
        {notice && (
          <div className="px-3 pt-2 shrink-0">
            <div className="flex items-center justify-between px-3 py-1.5 rounded border border-[#D4AF37] bg-[#111111] text-xs text-[#F5F5F5]">
              <span>{notice}</span>
              <button
                type="button"
                onClick={() => setNotice('')}
                className="text-[#A6A6A6] hover:text-[#F5D76E] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Live Charts Terminal Mode: Full Desktop Workstation */}
        {activeTab === 'charts' ? (
          <div className="flex-1 flex flex-col min-h-[calc(100vh-3rem)]">
            <div className="flex-1 flex flex-col xl:flex-row min-h-0">
              <div className="flex-1 flex flex-col min-w-0 min-h-0">
                <LiveChartView
                  instruments={instruments}
                  symbol={selectedSymbol}
                  timeframe={selectedTimeframe}
                  onSymbolChange={setSelectedSymbol}
                  onTimeframeChange={setSelectedTimeframe}
                  activeSignal={activeChartSignal}
                  latestTick={latestTick}
                  latestLiveCandle={latestLiveCandle}
                  wsConnected={wsConnected}
                  indicators={indicators}
                  onIndicatorsChange={setIndicators}
                  indicatorSettings={indicatorSettings}
                  onIndicatorSettingsChange={setIndicatorSettings}
                  chartSettings={chartSettings}
                  onChartSettingsChange={setChartSettings}
                  onSnapshotLoaded={setLatestSnapshot}
                  onClearActiveSignal={() => setActiveChartSignal(null)}
                  onRunAiSetup={handleRunAiFromChart}
                  customStrategy={customStrategy}
                />
              </div>

              <RightAiPanel
                symbol={selectedSymbol}
                timeframe={selectedTimeframe}
                technical={latestSnapshot}
                activeSignal={activeChartSignal}
                aiRunning={chartAiRunning}
                open={rightPanelOpen}
                customStrategy={customStrategy}
                onToggleOpen={() => setRightPanelOpen((v) => !v)}
                onRunAiAnalysis={() => handleRunAiFromChart(selectedSymbol, selectedTimeframe)}
                onRefreshSnapshot={handleRefreshSnapshot}
              />
            </div>

            <BottomTradeTerminal
              signals={signals}
              journal={journalEntries}
              alerts={priceAlerts}
              notifications={notifications}
              open={bottomTerminalOpen}
              onToggleOpen={() => setBottomTerminalOpen((v) => !v)}
              onViewSignalOnChart={handleViewSignalOnChart}
              onEvaluateSignal={handleEvaluateSignal}
              onOpenAlertsPage={() => setActiveTab('journal')}
            />
          </div>
        ) : (
          <main className="flex-1 w-full max-w-[1600px] mx-auto px-4 sm:px-6 py-4">
            {activeTab === 'dashboard' && (
              <DashboardView
                instruments={instruments}
                quotes={quotes}
                signals={signals}
                journal={journalEntries}
                exnessStatus={exnessStatus}
                loadingQuotes={loadingQuotes}
                onRefreshQuotes={refreshQuotes}
                onOpenChart={(sym) => {
                  setSelectedSymbol(sym);
                  setActiveChartSignal(null);
                  setActiveTab('charts');
                }}
                onOpenAssistant={(sym) => {
                  setSelectedSymbol(sym);
                  setActiveTab('assistant');
                }}
                onViewSignalOnChart={handleViewSignalOnChart}
                onEvaluateSignal={handleEvaluateSignal}
                onOpenJournal={() => setActiveTab('journal')}
              />
            )}

            {activeTab === 'marketwatch' && (
              <MarketWatchView
                instruments={instruments}
                quotes={quotes}
                loadingQuotes={loadingQuotes}
                onRefreshQuotes={refreshQuotes}
                onOpenChart={(sym) => {
                  setSelectedSymbol(sym);
                  setActiveChartSignal(null);
                  setActiveTab('charts');
                }}
                onOpenAnalysis={(sym) => {
                  setSelectedSymbol(sym);
                  setActiveTab('analysis');
                }}
              />
            )}

            {activeTab === 'marketdata' && (
              <MarketDataView
                instruments={instruments}
                selectedSymbol={selectedSymbol}
                selectedTimeframe={selectedTimeframe}
                onSymbolChange={setSelectedSymbol}
                onTimeframeChange={setSelectedTimeframe}
              />
            )}

            {activeTab === 'sentiment' && (
              <SentimentAnalysisView
                instruments={instruments}
                selectedSymbol={selectedSymbol}
                onSymbolChange={setSelectedSymbol}
                onOpenCharts={() => setActiveTab('charts')}
                onOpenAiAnalysis={() => setActiveTab('analysis')}
                onNotify={pushNotification}
              />
            )}

            {activeTab === 'assistant' && (
              <AiAssistantView
                instruments={instruments}
                symbol={selectedSymbol}
                timeframe={selectedTimeframe}
                customStrategy={customStrategy}
                onCustomStrategyChange={setCustomStrategy}
                onSymbolChange={setSelectedSymbol}
                onTimeframeChange={setSelectedTimeframe}
                onSignalCreated={handleSignalCreated}
                onViewSignalOnChart={handleViewSignalOnChart}
                onOpenLiveChart={() => setActiveTab('charts')}
                onShareToVip={handleShareToVip}
                onNotify={pushNotification}
              />
            )}

            {activeTab === 'analysis' && (
              <AiAnalysisView
                instruments={instruments}
                symbol={selectedSymbol}
                timeframe={selectedTimeframe}
                signals={signals}
                customStrategy={customStrategy}
                onSymbolChange={setSelectedSymbol}
                onTimeframeChange={setSelectedTimeframe}
                onSignalCreated={handleSignalCreated}
                onViewSignalOnChart={handleViewSignalOnChart}
                onEvaluateSignal={handleEvaluateSignal}
                onShareToVip={handleShareToVip}
              />
            )}

            {activeTab === 'backtesting' && (
              <BacktestingView
                instruments={instruments}
                defaultSymbol={selectedSymbol}
                defaultTimeframe={selectedTimeframe}
                customStrategy={customStrategy}
              />
            )}

            {activeTab === 'paper' && (
              <PaperTradingView
                instruments={instruments}
                quotes={quotes}
                latestTick={latestTick}
                signals={signals}
                paperState={paperState}
                defaultSymbol={selectedSymbol}
                defaultTimeframe={selectedTimeframe}
                onPaperStateChange={setPaperState}
                onNotify={pushNotification}
              />
            )}

            {activeTab === 'signals' && (
              <SignalsView
                signals={signals}
                onViewSignalOnChart={handleViewSignalOnChart}
                onEvaluateSignal={handleEvaluateSignal}
                onShareToVip={handleShareToVip}
                onPaperTrade={handlePaperTradeSignal}
                onGoToAnalysis={() => setActiveTab('analysis')}
              />
            )}

            {activeTab === 'vip' && (
              <VipCommunityView
                messages={vipMessages}
                member={vipMember}
                onlineCount={onlineCount}
                wsConnected={wsConnected}
                isAdmin={session.role === 'ADMIN'}
                signals={signals}
                onSendMessage={sendVipWsMessage}
                onReact={(id, emoji) =>
                  wsRef.current?.send(JSON.stringify({ type: 'vip:react', payload: { messageId: id, emoji } }))
                }
                onPin={(id) =>
                  wsRef.current?.send(JSON.stringify({ type: 'vip:pin', payload: { messageId: id } }))
                }
                onDelete={(id) =>
                  wsRef.current?.send(JSON.stringify({ type: 'vip:delete', payload: { messageId: id } }))
                }
                onMemberUpdated={(mem) => setVipMember(mem)}
                onViewSignalOnChart={handleViewSignalOnChart}
                onEvaluateSignal={handleEvaluateSignal}
              />
            )}

            {activeTab === 'calculator' && (
              <RiskCalculatorView instruments={instruments} quotes={quotes} journal={journalEntries} />
            )}

            {activeTab === 'calendar' && (
              <EconomicCalendarView clockFormat12h={chartSettings.clockFormat12h} />
            )}

            {activeTab === 'journal' && (
              <TradingJournalView
                instruments={instruments}
                entries={journalEntries}
                alerts={priceAlerts}
                signals={signals}
                onEntriesChange={setJournalEntries}
                onAlertsChange={setPriceAlerts}
              />
            )}

            {activeTab === 'indicators' && (
              <IndicatorsConfigView
                indicators={indicators}
                indicatorSettings={indicatorSettings}
                onChangeIndicators={setIndicators}
                onChangeIndicatorSettings={setIndicatorSettings}
                onOpenCharts={() => setActiveTab('charts')}
              />
            )}

            {activeTab === 'chartsettings' && (
              <ChartSettingsView
                settings={chartSettings}
                onChangeSettings={setChartSettings}
                onOpenCharts={() => setActiveTab('charts')}
              />
            )}

            {activeTab === 'notifications' && (
              <NotificationsView
                notifications={notifications}
                clockFormat12h={chartSettings.clockFormat12h}
                nativeNotificationsEnabled={chartSettings.nativeNotifications}
                notificationPermission={notificationPermission}
                onEnableNativeNotifications={() => void handleEnableNativeNotifications()}
                onToggleNativeNotifications={() =>
                  setChartSettings((prev) => ({
                    ...prev,
                    nativeNotifications: !prev.nativeNotifications,
                  }))
                }
                onTestNativeNotification={handleTestNativeNotification}
                onMarkAllRead={() =>
                  setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
                }
                onClearAll={() => setNotifications([])}
              />
            )}

            {activeTab === 'settings' && (
              <TerminalSettingsView
                settings={chartSettings}
                onChangeSettings={setChartSettings}
                themeMode={themeMode}
                onChangeThemeMode={handleChangeThemeMode}
                wsConnected={wsConnected}
                exnessStatus={exnessStatus}
                notificationPermission={notificationPermission}
                onEnableNativeNotifications={() => void handleEnableNativeNotifications()}
                onTestNativeNotification={handleTestNativeNotification}
                session={session}
                vipMember={vipMember}
                onLogout={onLogout}
              />
            )}

            {activeTab === 'admin' && (
              <AdminDashboardView
                isAdmin={session.role === 'ADMIN'}
                onAdminAuthenticated={(newSession) => onSessionUpdate(newSession)}
              />
            )}
          </main>
        )}
      </div>

      <SmartSearchModal
        open={smartSearchOpen}
        onClose={() => setSmartSearchOpen(false)}
        signals={signals}
        onApplyPresetToChart={(preset) => {
          setIndicators({
            ...DEFAULT_INDICATORS,
            ema20: false,
            ema50: false,
            volume: false,
            ...preset,
          });
          setActiveTab('charts');
        }}
        onOpenChartSymbol={(sym, tf) => {
          setSelectedSymbol(sym);
          if (tf) setSelectedTimeframe(tf);
          setActiveChartSignal(null);
          setActiveTab('charts');
        }}
        onViewSignalOnChart={handleViewSignalOnChart}
      />
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState<{
    sub: string;
    role: 'TRADER' | 'ADMIN';
    displayName: string;
  } | null>(null);
  const [restoredMember, setRestoredMember] = useState<VipMember | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [sessionNotice, setSessionNotice] = useState('');

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setSession(null);
      setRestoredMember(null);
      setSessionNotice('Your terminal session expired. Enter your PIN to continue.');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    let active = true;
    restoreSession()
      .then((res) => {
        if (!active) return;
        if (res.authenticated && res.session) {
          setSession(res.session);
          setRestoredMember(res.member || null);
          setSessionNotice('');
        }
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleLogout = useCallback(async (revokeAll = false) => {
    await logoutSession(revokeAll);
    setSession(null);
    setRestoredMember(null);
    setSessionNotice(
      revokeAll
        ? 'All remembered devices have been logged out. Enter your PIN to unlock.'
        : 'Terminal locked. Enter your PIN to unlock.'
    );
  }, []);

  return (
    <ErrorBoundary>
      {checkingSession ? (
        <div className="min-h-screen w-full bg-[#050505] text-[#F5F5F5] flex flex-col items-center justify-center px-6">
          <div className="w-full max-w-sm border border-[#302719] bg-[#0D0D0D] p-8 rounded-lg shadow-2xl text-center space-y-4">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-xl bg-[#050505] border border-[#D4AF37]/50 overflow-hidden shadow-lg mx-auto">
              <img src={ahTradingLogo} alt="AH TRADING" className="w-full h-full object-cover" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold tracking-tight text-[#F5D76E]">AH TRADING</h1>
              <p className="mt-1 text-xs font-mono text-[#A6A6A6]">Restoring Remembered Terminal Session...</p>
            </div>
            <div className="w-24 h-1 bg-[#1A1710] rounded-full overflow-hidden mx-auto">
              <div className="w-1/2 h-full bg-[#D4AF37] animate-pulse rounded-full" />
            </div>
          </div>
        </div>
      ) : !session ? (
        <PinGate
          notice={sessionNotice}
          onUnlocked={(s, mem) => {
            setSessionNotice('');
            setRestoredMember(mem || null);
            setSession(s);
          }}
        />
      ) : (
        <MainWorkspace
          session={session}
          initialVipMember={restoredMember}
          onSessionUpdate={(s) => setSession(s)}
          onLogout={handleLogout}
        />
      )}
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
