import React, { useEffect, useMemo, useState } from 'react';
import { Bell, BellOff, BellRing, Clock, Cloud, Menu, Radio, Sparkles, Wifi, WifiOff } from 'lucide-react';
import type { MarketInstrument, MarketQuote } from '../types/trading';
import ahTradingLogo from '../assets/images/ah_trading_logo_1795967832410.jpg';
import {
  formatZonedClock,
  getSynchronizedNowMs,
  getTradingSessionsStatus,
} from '../lib/timezones';
import type { NativeNotificationPermission } from '../lib/nativeNotifications';
import { PWAInstallButton } from './PWAInstallButton';

interface TerminalHeaderProps {
  selectedSymbol: string;
  activeInstrument?: MarketInstrument;
  activeQuote?: MarketQuote;
  wsConnected: boolean;
  clockFormat12h: boolean;
  firebaseConnected: boolean;
  unreadNotifications: number;
  notificationPermission: NativeNotificationPermission;
  nativeNotificationsEnabled: boolean;
  onEnableNativeNotifications: () => void;
  onOpenNotifications: () => void;
  onToggleClockFormat: () => void;
  onToggleMobileSidebar: () => void;
  onOpenGoogleSync: () => void;
  onOpenCharts: () => void;
  onOpenMarketWatch: () => void;
  onOpenSmartSearch: () => void;
}

export default function TerminalHeader({
  selectedSymbol,
  activeInstrument,
  activeQuote,
  wsConnected,
  clockFormat12h,
  firebaseConnected,
  unreadNotifications,
  notificationPermission,
  nativeNotificationsEnabled,
  onEnableNativeNotifications,
  onOpenNotifications,
  onToggleClockFormat,
  onToggleMobileSidebar,
  onOpenGoogleSync,
  onOpenCharts,
  onOpenMarketWatch,
  onOpenSmartSearch,
}: TerminalHeaderProps) {
  const [syncNowMs, setSyncNowMs] = useState<number>(() => getSynchronizedNowMs());

  useEffect(() => {
    const updateClock = () => setSyncNowMs(getSynchronizedNowMs());
    updateClock();
    const id = setInterval(updateClock, 1000);
    const onVis = () => {
      if (document.visibilityState === 'visible') updateClock();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const pkt = useMemo(() => formatZonedClock(syncNowMs, 'Asia/Karachi', clockFormat12h), [syncNowMs, clockFormat12h]);
  const ist = useMemo(() => formatZonedClock(syncNowMs, 'Asia/Kolkata', clockFormat12h), [syncNowMs, clockFormat12h]);
  const sessions = useMemo(() => getTradingSessionsStatus(syncNowMs, clockFormat12h), [syncNowMs, clockFormat12h]);

  const decimals = activeInstrument?.decimals ?? 2;
  const feedStatus = activeQuote?.marketStatus || (wsConnected ? 'LIVE' : 'DELAYED');

  return (
    <header className="fixed top-0 left-0 right-0 z-50 h-12 bg-[#0D0D0D] border-b border-[#302719] px-2 sm:px-3 flex items-center justify-between gap-1.5 sm:gap-3">
      {/* Left: Brand + Active Ticker Strip */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <button
          type="button"
          onClick={onToggleMobileSidebar}
          aria-label="Open navigation menu"
          className="lg:hidden w-8 h-8 rounded border border-[#302719] bg-[#111111] flex items-center justify-center text-[#F5F5F5] cursor-pointer shrink-0"
        >
          <Menu className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onOpenCharts}
          className="flex items-center gap-2 cursor-pointer shrink-0 group"
        >
          <img
            src={ahTradingLogo}
            alt="AH TRADING"
            className="w-7 h-7 rounded border border-[#D4AF37]/50 object-cover"
          />
          <div className="flex flex-col text-left leading-none">
            <span className="font-display text-sm font-bold tracking-tight text-[#F5D76E] group-hover:text-[#FFD700] whitespace-nowrap">
              AH TRADING
            </span>
            <span className="text-[9px] font-mono tracking-wider text-[#A6A6A6] hidden sm:inline">
              INSTITUTIONAL DESK
            </span>
          </div>
        </button>

        <div className="hidden sm:block h-5 w-px bg-[#302719]" />

        {/* Active Instrument Quick Quote */}
        <button
          type="button"
          onClick={onOpenMarketWatch}
          title="Open Market Watch"
          className="hidden sm:flex items-center gap-2.5 px-2.5 py-1 rounded bg-[#111111] border border-[#302719] hover:border-[#D4AF37] text-xs font-mono cursor-pointer shrink-0"
        >
          <span className="font-semibold text-[#F5D76E]">{selectedSymbol}</span>
          {activeQuote && activeQuote.price > 0 ? (
            <>
              <span className="text-[#F5F5F5] tabular-nums">{activeQuote.price.toFixed(decimals)}</span>
              <span
                className={
                  activeQuote.change24hPct >= 0 ? 'text-[#00D68F] tabular-nums' : 'text-[#FF4D5A] tabular-nums'
                }
              >
                {activeQuote.change24hPct >= 0 ? '+' : ''}
                {activeQuote.change24hPct.toFixed(2)}%
              </span>
              {activeQuote.spread !== undefined && (
                <span className="hidden xl:inline text-[11px] text-[#A6A6A6]">
                  Spr {activeQuote.spread}
                </span>
              )}
            </>
          ) : (
            <span className="text-[#A6A6A6]">Loading...</span>
          )}
        </button>

        {/* London & New York Sessions converted to PKT & IST */}
        <div className="hidden 2xl:flex items-center gap-2 text-[11px] font-mono">
          {sessions.map((s) => (
            <div
              key={s.name}
              title={`${s.name} Session: ${s.pktWindow} | ${s.istWindow}`}
              className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#050505] border border-[#302719]"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  s.active ? 'bg-[#00D68F]' : 'bg-[#A6A6A6]/40'
                }`}
              />
              <span className={s.active ? 'text-[#F5F5F5] font-semibold' : 'text-[#A6A6A6]'}>
                {s.name}
              </span>
              <span className="text-[#A6A6A6]">{s.pktWindow}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Right: Dual Live Clocks (PKT & IST) + Feed Telemetry + Cloud Sync */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {/* Dual Clocks: Pakistan (PKT) & India (IST) */}
        <button
          type="button"
          onClick={onToggleClockFormat}
          title="Click to toggle 12h / 24h clock format"
          className="flex items-center gap-1.5 sm:gap-2.5 px-1.5 sm:px-2.5 py-1 rounded bg-[#050505] border border-[#302719] hover:border-[#D4AF37] text-[10px] sm:text-[11px] font-mono cursor-pointer whitespace-nowrap"
        >
          <Clock className="w-3.5 h-3.5 text-[#D4AF37] hidden md:block shrink-0" />
          <div className="flex items-center gap-1">
            <span className="text-[#A6A6A6]">PKT</span>
            <span className="text-[#F5F5F5] font-semibold tabular-nums">{pkt.time}</span>
            <span className="hidden xl:inline text-[#A6A6A6] text-[10px]">{pkt.date}</span>
          </div>
          <span className="hidden sm:inline text-[#302719]">|</span>
          <div className="hidden sm:flex items-center gap-1">
            <span className="text-[#A6A6A6]">IST</span>
            <span className="text-[#F5F5F5] font-semibold tabular-nums">{ist.time}</span>
            <span className="hidden xl:inline text-[#A6A6A6] text-[10px]">{ist.date}</span>
          </div>
        </button>

        {/* Feed Status & Latency Indicator */}
        {(() => {
          const feedLabel = !wsConnected
            ? 'Reconnecting to Provider'
            : feedStatus === 'LIVE'
            ? 'Market Feed Connected'
            : feedStatus === 'DELAYED'
            ? 'Reconnecting to Provider'
            : feedStatus === 'DISCONNECTED'
            ? 'Provider Temporarily Unavailable'
            : 'Connecting to Market Feed';
          return (
            <div
              title={`${feedLabel} · ${activeQuote?.source || 'Market Feed'}`}
              className="hidden md:flex items-center gap-1.5 px-2 py-1 rounded bg-[#050505] border border-[#302719] text-[11px] font-mono"
            >
              {wsConnected ? (
                <Radio
                  className={`w-3 h-3 ${
                    feedStatus === 'LIVE'
                      ? 'text-[#00D68F]'
                      : feedStatus === 'DELAYED'
                      ? 'text-[#D4AF37]'
                      : 'text-[#FF4D5A]'
                  }`}
                />
              ) : (
                <WifiOff className="w-3 h-3 text-[#FF4D5A]" />
              )}
              <span
                className={
                  !wsConnected || feedStatus === 'DELAYED'
                    ? 'text-[#D4AF37] font-semibold'
                    : feedStatus === 'LIVE'
                    ? 'text-[#00D68F] font-semibold'
                    : 'text-[#FF4D5A] font-semibold'
                }
              >
                {feedStatus === 'LIVE' && wsConnected ? 'LIVE' : feedLabel}
              </span>
              {activeQuote?.latencyMs !== undefined && activeQuote.latencyMs > 0 && (
                <span className="text-[#A6A6A6] tabular-nums">{activeQuote.latencyMs}ms</span>
              )}
            </div>
          );
        })()}

        <button
          type="button"
          onClick={onOpenSmartSearch}
          title="Smart Search & Match (Strategies, Signals, Journal & Chart/Audio Upload)"
          className="inline-flex h-7 px-2 rounded border border-[#D4AF37]/50 bg-[#14110A] hover:bg-[#D4AF37] hover:text-[#050505] text-[#F5D76E] text-[11px] font-semibold items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Smart Search</span>
        </button>

        {notificationPermission === 'default' ? (
          <button
            type="button"
            onClick={onEnableNativeNotifications}
            title="Enable Real Mobile & Desktop Notifications (AI, VIP, SL/TP)"
            className="inline-flex h-7 px-2 rounded border border-[#D4AF37]/70 bg-[#1A1710] hover:bg-[#D4AF37] hover:text-[#050505] text-[#F5D76E] text-[11px] font-semibold items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
          >
            <BellRing className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Enable Alerts</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenNotifications}
            title={
              notificationPermission === 'granted' && nativeNotificationsEnabled
                ? 'Mobile & Desktop OS Notifications Active'
                : notificationPermission === 'denied'
                ? 'Notifications blocked in browser settings'
                : 'Open Notifications'
            }
            className="relative inline-flex h-7 px-2 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-[#F5F5F5] text-[11px] items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            {notificationPermission === 'denied' ? (
              <BellOff className="w-3.5 h-3.5 text-[#FF4D5A]" />
            ) : (
              <Bell
                className={`w-3.5 h-3.5 ${
                  notificationPermission === 'granted' && nativeNotificationsEnabled
                    ? 'text-[#00D68F]'
                    : 'text-[#D4AF37]'
                }`}
              />
            )}
            {unreadNotifications > 0 && (
              <span className="px-1 rounded bg-[#D4AF37] text-[#050505] font-mono text-[10px] font-bold leading-4">
                {unreadNotifications > 99 ? '99+' : unreadNotifications}
              </span>
            )}
          </button>
        )}

        <PWAInstallButton compact />

        {!firebaseConnected ? (
          <button
            type="button"
            onClick={onOpenGoogleSync}
            title="Connect Google Cloud Sync"
            className="hidden sm:inline-flex h-7 px-2.5 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-[11px] text-[#F5F5F5] items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Cloud className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>Sync</span>
          </button>
        ) : (
          <div
            title="Cloud Firestore Sync Connected"
            className="hidden sm:inline-flex h-7 px-2 rounded border border-[#302719] bg-[#050505] text-[11px] font-mono text-[#00D68F] items-center gap-1"
          >
            <Wifi className="w-3 h-3" />
            <span className="hidden xl:inline">Synced</span>
          </div>
        )}
      </div>
    </header>
  );
}
