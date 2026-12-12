import type { Timeframe } from '../types/trading';

export const ALL_TIMEFRAMES: Timeframe[] = [
  '1m',
  '3m',
  '5m',
  '15m',
  '30m',
  '1H',
  '2H',
  '4H',
  '1D',
  '1W',
  '1M',
];

export const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  '1m': 60,
  '3m': 180,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1H': 3600,
  '2H': 7200,
  '4H': 14400,
  '1D': 86400,
  '1W': 604800,
  '1M': 2592000,
};

let serverClockOffsetMs = 0;

/**
 * Synchronizes local clock offset with server / exchange UTC time.
 */
export function syncServerClock(serverTimeMs?: number | null): void {
  if (typeof serverTimeMs === 'number' && Number.isFinite(serverTimeMs) && serverTimeMs > 1_000_000_000_000) {
    const rawOffset = serverTimeMs - Date.now();
    // Smooth small jitter while adjusting immediately for larger browser clock skew
    if (Math.abs(rawOffset - serverClockOffsetMs) > 1500) {
      serverClockOffsetMs = rawOffset;
    } else {
      serverClockOffsetMs = serverClockOffsetMs * 0.6 + rawOffset * 0.4;
    }
  }
}

export function getSynchronizedNowMs(): number {
  return Date.now() + serverClockOffsetMs;
}

export function getServerClockOffsetMs(): number {
  return Math.round(serverClockOffsetMs);
}

export function formatZonedClock(
  ms: number,
  timeZone: 'Asia/Karachi' | 'Asia/Kolkata',
  hour12: boolean
): { time: string; date: string } {
  const d = new Date(ms);
  const timeFmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12,
  });
  const dateFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: '2-digit',
    month: 'short',
  });
  return {
    time: timeFmt.format(d),
    date: dateFmt.format(d),
  };
}

export function formatTimestampDualZone(isoOrMs: string | number, hour12 = false): { pkt: string; ist: string } {
  const ms = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs);
  if (!Number.isFinite(ms)) return { pkt: '—', ist: '—' };
  const d = new Date(ms);
  const fmt = (tz: string) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12,
    })
      .format(d)
      .replace(',', '');
  return {
    pkt: `${fmt('Asia/Karachi')} PKT`,
    ist: `${fmt('Asia/Kolkata')} IST`,
  };
}

export interface TradingSessionInfo {
  name: string;
  active: boolean;
  pktWindow: string;
  istWindow: string;
}

function getZonedHourMinute(ms: number, timeZone: string): { hour: number; minute: number; weekday: string } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(ms));
  const map = new Map(parts.map((p) => [p.type, p.value]));
  const hour = Number(map.get('hour') || 0) % 24;
  const minute = Number(map.get('minute') || 0);
  const weekday = map.get('weekday') || 'Mon';
  return { hour, minute, weekday };
}

function findNextSessionBoundaryUtcMs(
  refMs: number,
  targetTz: string,
  targetHour: number,
  targetMinute: number
): number {
  const startDay = new Date(refMs);
  const baseUtc = Date.UTC(startDay.getUTCFullYear(), startDay.getUTCMonth(), startDay.getUTCDate(), 0, 0, 0);
  // Scan today's 48 half-hour slots to find exact UTC timestamp matching target local hour/minute
  for (let mins = -720; mins <= 1440; mins += 30) {
    const candidate = baseUtc + mins * 60_000;
    const z = getZonedHourMinute(candidate, targetTz);
    if (z.hour === targetHour && z.minute === targetMinute) {
      return candidate;
    }
  }
  return baseUtc + targetHour * 3600_000;
}

function formatHm(ms: number, timeZone: string, hour12: boolean): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12,
  }).format(new Date(ms));
}

export function getTradingSessionsStatus(nowMs: number, hour12 = false): TradingSessionInfo[] {
  const lonNow = getZonedHourMinute(nowMs, 'Europe/London');
  const lonWeekend = lonNow.weekday === 'Sat' || lonNow.weekday === 'Sun';
  const lonActive = !lonWeekend && lonNow.hour >= 8 && lonNow.hour < 17;

  const lonOpenMs = findNextSessionBoundaryUtcMs(nowMs, 'Europe/London', 8, 0);
  const lonCloseMs = findNextSessionBoundaryUtcMs(nowMs, 'Europe/London', 17, 0);

  const nyNow = getZonedHourMinute(nowMs, 'America/New_York');
  const nyWeekend = nyNow.weekday === 'Sat' || nyNow.weekday === 'Sun';
  const nyActive = !nyWeekend && nyNow.hour >= 8 && nyNow.hour < 17;

  const nyOpenMs = findNextSessionBoundaryUtcMs(nowMs, 'America/New_York', 8, 0);
  const nyCloseMs = findNextSessionBoundaryUtcMs(nowMs, 'America/New_York', 17, 0);

  return [
    {
      name: 'London',
      active: lonActive,
      pktWindow: `${formatHm(lonOpenMs, 'Asia/Karachi', hour12)}–${formatHm(lonCloseMs, 'Asia/Karachi', hour12)} PKT`,
      istWindow: `${formatHm(lonOpenMs, 'Asia/Kolkata', hour12)}–${formatHm(lonCloseMs, 'Asia/Kolkata', hour12)} IST`,
    },
    {
      name: 'New York',
      active: nyActive,
      pktWindow: `${formatHm(nyOpenMs, 'Asia/Karachi', hour12)}–${formatHm(nyCloseMs, 'Asia/Karachi', hour12)} PKT`,
      istWindow: `${formatHm(nyOpenMs, 'Asia/Kolkata', hour12)}–${formatHm(nyCloseMs, 'Asia/Kolkata', hour12)} IST`,
    },
  ];
}

export function formatCountdownDuration(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const days = Math.floor(s / 86400);
  const hrs = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (days > 0) {
    return `${days}d ${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatPktBoundary(unixSec: number, timeframe: Timeframe, hour12: boolean): string {
  const d = new Date(unixSec * 1000);
  if (timeframe === '1W' || timeframe === '1M') {
    const dt = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Karachi',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12,
    })
      .format(d)
      .replace(',', '');
    return `${dt} PKT`;
  }
  return `${formatHm(unixSec * 1000, 'Asia/Karachi', hour12)} PKT`;
}

/**
 * Computes candle open & close boundaries accurately using exchange/feed UTC candle schedule
 * and synchronized server timestamp, plus exact Islamabad (Asia/Karachi, PKT) close clock time.
 */
export function getCandleTiming(
  timeframe: Timeframe,
  lastCandleTimeSec: number | undefined,
  syncNowMs: number,
  hour12 = false
): {
  openSec: number;
  closeSec: number;
  remainingSec: number;
  countdownText: string;
  opensAtPKT: string;
  closesAtPKT: string;
  isHistoricalBar: boolean;
} {
  const nowSec = Math.floor(syncNowMs / 1000);
  const step = TIMEFRAME_SECONDS[timeframe] || 3600;

  // Monthly candles follow UTC calendar months cleanly
  if (timeframe === '1M') {
    const nowDate = new Date(syncNowMs);
    const utcMonthStart = Math.floor(
      Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), 1, 0, 0, 0) / 1000
    );
    const utcMonthEnd = Math.floor(
      Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth() + 1, 1, 0, 0, 0) / 1000
    );
    const openSec = lastCandleTimeSec ?? utcMonthStart;
    const dOpen = new Date(openSec * 1000);
    const candidateClose = Math.floor(
      Date.UTC(dOpen.getUTCFullYear(), dOpen.getUTCMonth() + 1, 1, 0, 0, 0) / 1000
    );
    const isHistorical = candidateClose <= nowSec;
    const activeClose = isHistorical ? utcMonthEnd : candidateClose;
    const activeOpen = isHistorical ? utcMonthStart : openSec;
    const remainingSec = Math.max(0, activeClose - nowSec);
    return {
      openSec: activeOpen,
      closeSec: activeClose,
      remainingSec,
      countdownText: formatCountdownDuration(remainingSec),
      opensAtPKT: formatPktBoundary(activeOpen, timeframe, hour12),
      closesAtPKT: formatPktBoundary(activeClose, timeframe, hour12),
      isHistoricalBar: isHistorical,
    };
  }

  // Weekly candles: align from Monday 00:00 UTC if falling back
  if (timeframe === '1W') {
    const d = new Date(syncNowMs);
    const utcDay = d.getUTCDay(); // 0=Sun..6=Sat
    const daysSinceMon = (utcDay + 6) % 7;
    const weekOpen = Math.floor(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - daysSinceMon, 0, 0, 0) / 1000
    );
    const weekClose = weekOpen + 604800;
    const candidateClose = lastCandleTimeSec ? lastCandleTimeSec + 604800 : weekClose;
    const isHistorical = candidateClose <= nowSec;
    const activeClose = isHistorical ? weekClose : candidateClose;
    const activeOpen = isHistorical ? weekOpen : lastCandleTimeSec || weekOpen;
    const remainingSec = Math.max(0, activeClose - nowSec);
    return {
      openSec: activeOpen,
      closeSec: activeClose,
      remainingSec,
      countdownText: formatCountdownDuration(remainingSec),
      opensAtPKT: formatPktBoundary(activeOpen, timeframe, hour12),
      closesAtPKT: formatPktBoundary(activeClose, timeframe, hour12),
      isHistoricalBar: isHistorical,
    };
  }

  if (lastCandleTimeSec && lastCandleTimeSec + step > nowSec) {
    const closeSec = lastCandleTimeSec + step;
    const remainingSec = Math.max(0, closeSec - nowSec);
    return {
      openSec: lastCandleTimeSec,
      closeSec,
      remainingSec,
      countdownText: formatCountdownDuration(remainingSec),
      opensAtPKT: formatPktBoundary(lastCandleTimeSec, timeframe, hour12),
      closesAtPKT: formatPktBoundary(closeSec, timeframe, hour12),
      isHistoricalBar: false,
    };
  }

  const alignedOpen = Math.floor(nowSec / step) * step;
  const alignedClose = alignedOpen + step;
  const remainingSec = Math.max(0, alignedClose - nowSec);
  return {
    openSec: alignedOpen,
    closeSec: alignedClose,
    remainingSec,
    countdownText: formatCountdownDuration(remainingSec),
    opensAtPKT: formatPktBoundary(alignedOpen, timeframe, hour12),
    closesAtPKT: formatPktBoundary(alignedClose, timeframe, hour12),
    isHistoricalBar: Boolean(lastCandleTimeSec && lastCandleTimeSec + step <= nowSec),
  };
}
