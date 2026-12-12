import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  LineChart,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { JournalEntry, MarketInstrument, MarketQuote, TradeSignal } from '../types/trading';
import {
  loadUserAccountBalance,
  saveUserAccountBalance,
  subscribeUserAccountBalance,
} from '../lib/accountBalance';
import SignalCard from './SignalCard';

interface DashboardViewProps {
  instruments: MarketInstrument[];
  quotes: MarketQuote[];
  signals: TradeSignal[];
  journal: JournalEntry[];
  exnessStatus: { configured: boolean; message: string };
  loadingQuotes: boolean;
  onRefreshQuotes: () => void;
  onOpenChart: (symbol: string) => void;
  onOpenAssistant: (symbol: string) => void;
  onViewSignalOnChart: (signal: TradeSignal) => void;
  onEvaluateSignal: (signalId: string) => Promise<void>;
  onOpenJournal?: () => void;
}

interface PeriodBucket {
  label: string;
  sublabel: string;
  pnl: number;
  trades: number;
  tpCount: number;
  slCount: number;
  winRate: number;
}

export default function DashboardView({
  instruments,
  quotes,
  signals,
  journal,
  exnessStatus,
  loadingQuotes,
  onRefreshQuotes,
  onOpenChart,
  onOpenAssistant,
  onViewSignalOnChart,
  onEvaluateSignal,
  onOpenJournal,
}: DashboardViewProps) {
  const [boardTab, setBoardTab] = useState<'active' | 'tp' | 'sl' | 'journal'>('active');
  const [accountBalance, setAccountBalance] = useState<number>(() => loadUserAccountBalance());
  const [balanceInput, setBalanceInput] = useState<string>(() => String(loadUserAccountBalance()));

  useEffect(() => {
    return subscribeUserAccountBalance((next) => {
      setAccountBalance(next);
      setBalanceInput(String(next));
    });
  }, []);

  const validSignals = useMemo(
    () => signals.filter((s): s is TradeSignal => Boolean(s && s.id)),
    [signals]
  );

  const quoteMap = useMemo(() => new Map(quotes.map((q) => [q.symbol, q])), [quotes]);
  const instMap = useMemo(() => new Map(instruments.map((i) => [i.symbol, i])), [instruments]);
  const journalBySignalId = useMemo(() => {
    const m = new Map<string, JournalEntry>();
    for (const j of journal) {
      if (j.signalId) m.set(j.signalId, j);
    }
    return m;
  }, [journal]);

  const stats = useMemo(() => {
    const realizedEntries = journal.filter(
      (j) => j.outcome !== 'OPEN' || Boolean(j.partialTp1Hit || j.partialTp2Hit)
    );
    const closed = journal.filter((j) => j.outcome !== 'OPEN');
    const wins = closed.filter((j) => j.outcome === 'WIN');
    const losses = closed.filter((j) => j.outcome === 'LOSS');
    const breakevens = closed.filter((j) => j.outcome === 'BREAKEVEN');

    const grossProfit = realizedEntries.filter((j) => j.pnl > 0).reduce((s, j) => s + j.pnl, 0);
    const grossLoss = Math.abs(realizedEntries.filter((j) => j.pnl < 0).reduce((s, j) => s + j.pnl, 0));
    const netPnl = realizedEntries.reduce((s, j) => s + j.pnl, 0);
    const winRate = closed.length > 0 ? (wins.length / closed.length) * 100 : 0;
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? grossProfit : 0;

    const now = new Date();
    const todayIso = now.toISOString().slice(0, 10);
    const weekAgoMs = now.getTime() - 7 * 86400_000;
    const monthPrefix = todayIso.slice(0, 7);
    const threeMonthsAgoMs = now.getTime() - 90 * 86400_000;

    const entryTimeMs = (j: JournalEntry) => {
      const parsed = Date.parse(j.createdAt || j.tradeDate);
      return Number.isFinite(parsed) ? parsed : Date.parse(j.tradeDate);
    };

    const computeBucket = (label: string, sublabel: string, filterFn: (j: JournalEntry) => boolean): PeriodBucket => {
      const list = journal.filter(filterFn);
      const realized = list.filter((j) => j.outcome !== 'OPEN' || Boolean(j.partialTp1Hit || j.partialTp2Hit));
      const closedList = list.filter((j) => j.outcome !== 'OPEN');
      const tpHits = list.filter((j) => j.outcome === 'WIN' || Boolean(j.partialTp1Hit || j.partialTp2Hit));
      const slHits = list.filter((j) => j.outcome === 'LOSS');
      const pnl = realized.reduce((s, j) => s + j.pnl, 0);
      const wr = closedList.length > 0 ? (closedList.filter((j) => j.outcome === 'WIN').length / closedList.length) * 100 : tpHits.length > 0 ? 100 : 0;
      return {
        label,
        sublabel,
        pnl,
        trades: list.length,
        tpCount: tpHits.length,
        slCount: slHits.length,
        winRate: wr,
      };
    };

    const todayBucket = computeBucket('Today P&L', todayIso, (j) => (j.tradeDate || j.createdAt.slice(0, 10)) === todayIso);
    const weekBucket = computeBucket('This Week (7D)', 'Last 7 days', (j) => {
      const t = entryTimeMs(j);
      return Number.isFinite(t) && t >= weekAgoMs;
    });
    const monthBucket = computeBucket('This Month', monthPrefix, (j) => (j.tradeDate || j.createdAt).startsWith(monthPrefix));
    const threeMonthBucket = computeBucket('Last 3 Months', 'Rolling 90 days', (j) => {
      const t = entryTimeMs(j);
      return Number.isFinite(t) && t >= threeMonthsAgoMs;
    });

    let bestTrade = realizedEntries.length > 0 ? realizedEntries[0].pnl : 0;
    let worstTrade = realizedEntries.length > 0 ? realizedEntries[0].pnl : 0;
    let rSum = 0;
    let rCount = 0;

    for (const j of realizedEntries) {
      if (j.pnl > bestTrade) bestTrade = j.pnl;
      if (j.pnl < worstTrade) worstTrade = j.pnl;
      if (Number.isFinite(j.rMultiple) && j.rMultiple !== 0) {
        rSum += j.rMultiple;
        rCount++;
      }
    }

    const chronological = [...realizedEntries].sort((a, b) =>
      (a.tradeDate || a.createdAt).localeCompare(b.tradeDate || b.createdAt)
    );
    let equity = 0;
    let peak = 0;
    let maxDrawdown = 0;
    let maxDrawdownPct = 0;
    let curWinStreak = 0;
    let maxWinStreak = 0;
    let curLossStreak = 0;
    let maxLossStreak = 0;

    for (const t of chronological) {
      equity += t.pnl;
      if (equity > peak) peak = equity;
      const dd = peak - equity;
      if (dd > maxDrawdown) {
        maxDrawdown = dd;
        maxDrawdownPct = peak > 0 ? (dd / peak) * 100 : 0;
      }
      if (t.outcome === 'WIN') {
        curWinStreak++;
        curLossStreak = 0;
        if (curWinStreak > maxWinStreak) maxWinStreak = curWinStreak;
      } else if (t.outcome === 'LOSS') {
        curLossStreak++;
        curWinStreak = 0;
        if (curLossStreak > maxLossStreak) maxLossStreak = curLossStreak;
      } else {
        curWinStreak = 0;
        curLossStreak = 0;
      }
    }

    const activeSignals = validSignals.filter(
      (s) => ['ACTIVE', 'TP1_HIT', 'TP2_HIT'].includes(s.status) && s.direction !== 'NO_TRADE'
    );
    const waitingSignals = activeSignals.filter((s) => s.confirmationStatus === 'WAITING FOR CANDLE CLOSE');
    const confirmedActiveSignals = activeSignals.filter((s) => s.confirmationStatus !== 'WAITING FOR CANDLE CLOSE');

    // Today's signals & journal metrics
    const todaySignals = validSignals.filter(
      (s) => s.direction !== 'NO_TRADE' && (s.createdAt || '').slice(0, 10) === todayIso
    );
    const todayTradeIds = new Set<string>([
      ...todaySignals.map((s) => s.id),
      ...journal
        .filter((j) => (j.tradeDate || j.createdAt.slice(0, 10)) === todayIso)
        .map((j) => j.signalId || j.id),
    ]);
    const todaySlIds = new Set<string>([
      ...todaySignals.filter((s) => s.status === 'SL_HIT').map((s) => s.id),
      ...validSignals
        .filter((s) => s.status === 'SL_HIT' && (s.outcomeLoggedAt || s.updatedAt || '').slice(0, 10) === todayIso)
        .map((s) => s.id),
      ...journal
        .filter((j) => j.outcome === 'LOSS' && (j.tradeDate || j.createdAt.slice(0, 10)) === todayIso)
        .map((j) => j.signalId || j.id),
    ]);
    const todayTpIds = new Set<string>([
      ...validSignals
        .filter(
          (s) =>
            ['TP1_HIT', 'TP2_HIT', 'TP3_HIT'].includes(s.status) &&
            (s.outcomeLoggedAt || s.updatedAt || s.createdAt || '').slice(0, 10) === todayIso
        )
        .map((s) => s.id),
      ...journal
        .filter(
          (j) =>
            (j.outcome === 'WIN' || Boolean(j.partialTp1Hit || j.partialTp2Hit)) &&
            (j.tradeDate || j.createdAt.slice(0, 10)) === todayIso
        )
        .map((j) => j.signalId || j.id),
    ]);

    // TP Done & SL Hit unified lists (deduped across signals + journal)
    const tpDoneSignalIds = new Set<string>();
    const tpDoneItems: Array<{
      id: string;
      code: string;
      symbol: string;
      timeframe: string;
      direction: 'LONG' | 'SHORT';
      tpStage: string;
      entry: number;
      exit: number;
      pnl: number;
      rMultiple: number;
      date: string;
      signal?: TradeSignal;
    }> = [];

    for (const s of validSignals) {
      if (s.direction === 'NO_TRADE') continue;
      const linkedJ = journalBySignalId.get(s.id);
      const hasTp =
        ['TP1_HIT', 'TP2_HIT', 'TP3_HIT'].includes(s.status) ||
        linkedJ?.outcome === 'WIN' ||
        Boolean(linkedJ?.partialTp1Hit || linkedJ?.partialTp2Hit);
      if (!hasTp) continue;
      tpDoneSignalIds.add(s.id);
      const tpStage =
        s.status === 'TP3_HIT'
          ? 'TP3 Done (100%)'
          : s.status === 'TP2_HIT' || linkedJ?.partialTp2Hit
          ? 'TP2 Done (75%)'
          : s.status === 'TP1_HIT' || linkedJ?.partialTp1Hit
          ? 'TP1 Done (40%)'
          : 'TP Done';
      tpDoneItems.push({
        id: s.id,
        code: s.tradeCode,
        symbol: s.symbol,
        timeframe: s.timeframe,
        direction: s.direction,
        tpStage,
        entry: s.entry,
        exit: linkedJ?.exitPrice || (s.status === 'TP3_HIT' ? s.tp3 : s.status === 'TP2_HIT' ? s.tp2 : s.tp1),
        pnl: linkedJ?.pnl ?? 0,
        rMultiple: linkedJ?.rMultiple ?? s.riskReward,
        date: (s.outcomeLoggedAt || s.updatedAt || s.createdAt).slice(0, 10),
        signal: s,
      });
    }
    for (const j of journal) {
      if (j.signalId && tpDoneSignalIds.has(j.signalId)) continue;
      if (j.outcome !== 'WIN' && !j.partialTp1Hit && !j.partialTp2Hit) continue;
      tpDoneItems.push({
        id: j.id,
        code: j.sourceTradeCode || 'MANUAL',
        symbol: j.symbol,
        timeframe: j.timeframe,
        direction: j.direction,
        tpStage: j.partialTp2Hit ? 'TP2 Done' : j.partialTp1Hit ? 'TP1 Done' : 'WIN (TP)',
        entry: j.entryPrice,
        exit: j.exitPrice,
        pnl: j.pnl,
        rMultiple: j.rMultiple,
        date: j.tradeDate,
      });
    }

    const slSignalIds = new Set<string>();
    const slHitItems: Array<{
      id: string;
      code: string;
      symbol: string;
      timeframe: string;
      direction: 'LONG' | 'SHORT';
      entry: number;
      sl: number;
      pnl: number;
      date: string;
      reason: string;
      signal?: TradeSignal;
    }> = [];

    for (const s of validSignals) {
      if (s.direction === 'NO_TRADE') continue;
      const linkedJ = journalBySignalId.get(s.id);
      if (s.status !== 'SL_HIT' && linkedJ?.outcome !== 'LOSS') continue;
      slSignalIds.add(s.id);
      slHitItems.push({
        id: s.id,
        code: s.tradeCode,
        symbol: s.symbol,
        timeframe: s.timeframe,
        direction: s.direction,
        entry: s.entry,
        sl: s.stopLoss,
        pnl: linkedJ?.pnl ?? 0,
        date: (s.outcomeLoggedAt || s.updatedAt || s.createdAt).slice(0, 10),
        reason: s.slApologyMessage || s.reasonForStopLoss || 'Stop Loss Hit',
        signal: s,
      });
    }
    for (const j of journal) {
      if (j.signalId && slSignalIds.has(j.signalId)) continue;
      if (j.outcome !== 'LOSS') continue;
      slHitItems.push({
        id: j.id,
        code: j.sourceTradeCode || 'MANUAL',
        symbol: j.symbol,
        timeframe: j.timeframe,
        direction: j.direction,
        entry: j.entryPrice,
        sl: j.exitPrice,
        pnl: j.pnl,
        date: j.tradeDate,
        reason: j.notes || 'Recorded Loss',
      });
    }

    const manualOpenJournal = journal.filter((j) => j.outcome === 'OPEN' && !j.signalId);

    return {
      totalClosed: closed.length,
      activeCount: activeSignals.length + manualOpenJournal.length,
      confirmedActiveCount: confirmedActiveSignals.length,
      waitingCount: waitingSignals.length,
      tpCount: wins.length,
      slCount: losses.length,
      beCount: breakevens.length,
      winRate,
      profitFactor,
      netPnl,
      periodBuckets: [todayBucket, weekBucket, monthBucket, threeMonthBucket],
      todayTotalTrades: todayTradeIds.size,
      todaySlCount: todaySlIds.size,
      todayTpCount: todayTpIds.size,
      activeSignals,
      manualOpenJournal,
      tpDoneItems,
      slHitItems,
      avgRR: rCount > 0 ? rSum / rCount : 0,
      bestTrade,
      worstTrade,
      maxWinStreak,
      maxLossStreak,
      maxDrawdown,
      maxDrawdownPct,
    };
  }, [journal, validSignals, journalBySignalId]);

  const connectedCount = quotes.filter((q) => q.connectionStatus === 'CONNECTED').length;

  const monthPnl = stats.periodBuckets[2]?.pnl ?? 0;
  const monthReturnPct = accountBalance > 0 ? (monthPnl / accountBalance) * 100 : 0;
  const monthCurrentBalance = accountBalance + monthPnl;
  const allTimeEquity = accountBalance + stats.netPnl;
  const monthStatus: 'PROFIT' | 'LOSS' | 'BREAKEVEN' =
    monthPnl > 0 ? 'PROFIT' : monthPnl < 0 ? 'LOSS' : 'BREAKEVEN';

  const commitBalanceEdit = (rawValue: string) => {
    const parsed = Number(rawValue);
    if (Number.isFinite(parsed) && parsed > 0) {
      const saved = saveUserAccountBalance(parsed);
      setAccountBalance(saved);
      setBalanceInput(String(saved));
    } else {
      setBalanceInput(String(accountBalance));
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Overview Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#302719] pb-4">
        <div>
          <p className="text-xs font-mono text-[#D4AF37]">AH AI PROFIT · Institutional P&amp;L &amp; Auto-Journal Desk</p>
          <h1 className="mt-0.5 font-display text-xl sm:text-2xl font-bold tracking-tight text-[#F5F5F5]">
            Institutional Trading Desk
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-xs font-mono text-[#A6A6A6] flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${
                connectedCount > 0 ? 'bg-[#00D68F]' : 'bg-[#FF4D5A]'
              }`}
            />
            <span>
              {connectedCount}/{instruments.length} Live Feeds Connected
            </span>
          </div>
          <button
            type="button"
            onClick={onRefreshQuotes}
            disabled={loadingQuotes}
            className="h-8 px-3 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-xs font-medium text-[#F5F5F5] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#D4AF37] ${loadingQuotes ? 'animate-spin' : ''}`} />
            <span>Refresh Feeds</span>
          </button>
        </div>
      </div>

      {/* Your Account Balance & Monthly Profit/Loss Equity Tracker */}
      <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#302719]/70">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-[#D4AF37]" />
            <div>
              <h2 className="font-display text-sm font-semibold text-[#F5F5F5]">
                Your Account Balance
              </h2>
              <p className="text-[11px] text-[#A6A6A6]">
                Set your starting capital to automatically track monthly profit or loss and sync R:R position sizing.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border font-mono text-xs font-semibold tabular-nums ${
                monthStatus === 'PROFIT'
                  ? 'border-[#00D68F]/50 bg-[#0B1C16] text-[#00D68F]'
                  : monthStatus === 'LOSS'
                  ? 'border-[#FF4D5A]/50 bg-[#1F0B0D] text-[#FF4D5A]'
                  : 'border-[#D4AF37]/50 bg-[#1A1710] text-[#F5D76E]'
              }`}
            >
              {monthStatus === 'PROFIT' ? (
                <TrendingUp className="w-3.5 h-3.5" />
              ) : monthStatus === 'LOSS' ? (
                <TrendingDown className="w-3.5 h-3.5" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              <span>
                THIS MONTH: {monthStatus === 'PROFIT' ? 'IN PROFIT' : monthStatus === 'LOSS' ? 'IN LOSS' : 'BREAKEVEN'} (
                {monthReturnPct >= 0 ? '+' : ''}
                {monthReturnPct.toFixed(2)}%)
              </span>
            </div>
          </div>
        </div>

        <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-center">
          <div>
            <label htmlFor="dashboard-account-balance" className="text-[11px] text-[#A6A6A6]">
              Editable Account Balance (USD)
            </label>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                commitBalanceEdit(balanceInput);
              }}
              className="mt-1 flex items-center gap-1.5"
            >
              <span className="text-sm font-mono text-[#D4AF37]">$</span>
              <input
                id="dashboard-account-balance"
                type="number"
                min={1}
                step="any"
                value={balanceInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setBalanceInput(val);
                  const n = Number(val);
                  if (Number.isFinite(n) && n > 0) {
                    const saved = saveUserAccountBalance(n);
                    setAccountBalance(saved);
                  }
                }}
                onBlur={() => commitBalanceEdit(balanceInput)}
                className="h-8 w-36 px-2.5 rounded bg-[#050505] border border-[#D4AF37]/70 focus:border-[#D4AF37] font-mono text-sm font-bold text-[#F5D76E] tabular-nums focus:outline-none"
              />
              <button
                type="submit"
                title="Apply balance"
                className="h-8 px-2.5 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Sync</span>
              </button>
            </form>
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {[500, 1000, 5000, 10000].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => commitBalanceEdit(String(preset))}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono border cursor-pointer ${
                    accountBalance === preset
                      ? 'border-[#D4AF37] bg-[#1A1710] text-[#F5D76E]'
                      : 'border-[#302719] bg-[#050505] text-[#A6A6A6] hover:text-[#F5F5F5]'
                  }`}
                >
                  ${preset.toLocaleString('en-US')}
                </button>
              ))}
              <span className="text-[10px] font-mono text-[#A6A6A6] ml-1">
                1% Risk: ${(accountBalance * 0.01).toFixed(2)}
              </span>
            </div>
          </div>

          <div>
            <div className="text-[11px] text-[#A6A6A6]">This Month Net P&amp;L</div>
            <div
              className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                monthPnl > 0 ? 'text-[#00D68F]' : monthPnl < 0 ? 'text-[#FF4D5A]' : 'text-[#F5F5F5]'
              }`}
            >
              {monthPnl >= 0 ? '+' : '-'}${Math.abs(monthPnl).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div className="mt-1 text-[11px] font-mono text-[#A6A6A6]">
              {stats.periodBuckets[2]?.trades ?? 0} trades this month ({stats.periodBuckets[2]?.sublabel})
            </div>
          </div>

          <div>
            <div className="text-[11px] text-[#A6A6A6]">Current Monthly Balance</div>
            <div
              className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                monthCurrentBalance > accountBalance
                  ? 'text-[#00D68F]'
                  : monthCurrentBalance < accountBalance
                  ? 'text-[#FF4D5A]'
                  : 'text-[#F5F5F5]'
              }`}
            >
              ${monthCurrentBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div className="mt-1 text-[11px] font-mono text-[#A6A6A6]">
              Starting Capital + Month P&amp;L
            </div>
          </div>

          <div>
            <div className="text-[11px] text-[#A6A6A6]">Total Equity (All-Time)</div>
            <div
              className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                allTimeEquity > accountBalance
                  ? 'text-[#00D68F]'
                  : allTimeEquity < accountBalance
                  ? 'text-[#FF4D5A]'
                  : 'text-[#F5F5F5]'
              }`}
            >
              ${allTimeEquity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div className="mt-1 text-[11px] font-mono text-[#A6A6A6]">
              All-time P&amp;L: {stats.netPnl >= 0 ? '+' : '-'}${Math.abs(stats.netPnl).toFixed(2)}
            </div>
          </div>
        </div>
      </div>

      {/* AI P&L Period Breakdown: Today / This Week / This Month / Last 3 Months */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#D4AF37]" />
            <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
              AI P&amp;L Performance Breakdown (Today · Week · Month · Last 3 Months)
            </h2>
          </div>
          <span className="text-[11px] font-mono text-[#A6A6A6]">
            Net Realized P&amp;L:{' '}
            <span className={stats.netPnl >= 0 ? 'text-[#00D68F] font-bold' : 'text-[#FF4D5A] font-bold'}>
              {stats.netPnl >= 0 ? '+' : ''}${stats.netPnl.toFixed(2)}
            </span>{' '}
            · WR {stats.winRate.toFixed(1)}% · PF {stats.profitFactor.toFixed(2)}
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {stats.periodBuckets.map((b) => (
            <div key={b.label} className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#A6A6A6]">{b.label}</span>
                <span className="text-[10px] font-mono text-[#A6A6A6]/80">{b.sublabel}</span>
              </div>
              <div
                className={`mt-1.5 font-mono text-xl font-bold tabular-nums ${
                  b.pnl > 0 ? 'text-[#00D68F]' : b.pnl < 0 ? 'text-[#FF4D5A]' : 'text-[#F5F5F5]'
                }`}
              >
                {b.pnl >= 0 ? '+' : ''}${b.pnl.toFixed(2)}
              </div>
              <div className="mt-1 text-[11px] font-mono text-[#A6A6A6] flex items-center justify-between gap-2">
                <span>
                  {b.trades} Trades · <span className="text-[#00D68F]">{b.tpCount} TP</span> ·{' '}
                  <span className="text-[#FF4D5A]">{b.slCount} SL</span>
                </span>
                <span className="text-[#F5D76E]">{b.winRate.toFixed(0)}%</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Today's Activity & Live Status Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs">
        <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-3.5">
          <div className="text-[11px] font-sans text-[#A6A6A6]">Today Trades</div>
          <div className="mt-1 text-lg font-bold text-[#F5F5F5] tabular-nums">
            {stats.todayTotalTrades}
          </div>
          <div className="text-[10px] text-[#A6A6A6]">
            {stats.todayTpCount} TP Done · {stats.todaySlCount} SL Hit Today
          </div>
        </div>

        <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-3.5">
          <div className="text-[11px] font-sans text-[#A6A6A6]">Active Now</div>
          <div className="mt-1 text-lg font-bold text-[#F5D76E] tabular-nums">
            {stats.activeCount}
          </div>
          <div className="text-[10px] text-[#A6A6A6]">
            {stats.confirmedActiveCount} Live · {stats.waitingCount} Wait Close
          </div>
        </div>

        <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-3.5">
          <div className="text-[11px] font-sans text-[#A6A6A6]">TP Done Trades</div>
          <div className="mt-1 text-lg font-bold text-[#00D68F] tabular-nums">
            {stats.tpDoneItems.length}
          </div>
          <div className="text-[10px] text-[#A6A6A6]">
            Avg R:R {stats.avgRR.toFixed(2)}R · Best +${stats.bestTrade.toFixed(0)}
          </div>
        </div>

        <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-3.5">
          <div className="text-[11px] font-sans text-[#A6A6A6]">SL Hit Trades</div>
          <div className="mt-1 text-lg font-bold text-[#FF4D5A] tabular-nums">
            {stats.slHitItems.length}
          </div>
          <div className="text-[10px] text-[#A6A6A6]">
            Max DD -${stats.maxDrawdown.toFixed(0)} · {exnessStatus.configured ? 'Exness' : 'OANDA Real'}
          </div>
        </div>
      </div>

      {/* Live Trade Status Board: Active / TP Done / SL Hit / AI Journal */}
      <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[#302719] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['active', `Active Setups (${stats.activeCount})`],
                ['tp', `TP Done (${stats.tpDoneItems.length})`],
                ['sl', `SL Hit (${stats.slHitItems.length})`],
                ['journal', `AI Auto-Journal (${journal.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setBoardTab(id)}
                className={`h-7 px-3 rounded text-xs font-mono cursor-pointer transition-colors ${
                  boardTab === id
                    ? 'bg-[#D4AF37] text-[#050505] font-semibold'
                    : 'bg-[#050505] border border-[#302719] text-[#A6A6A6] hover:text-[#F5D76E]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {onOpenJournal && (
            <button
              type="button"
              onClick={onOpenJournal}
              className="text-xs font-mono text-[#D4AF37] hover:text-[#F5D76E] inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Open Full AI Journal</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          {boardTab === 'active' && (
            stats.activeSignals.length === 0 && stats.manualOpenJournal.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#A6A6A6]">
                No active trades running right now. Any confirmed setup or pending candle-close setup appears here live.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs font-mono">
                <thead>
                  <tr className="border-b border-[#302719] text-[11px] text-[#A6A6A6]">
                    <th className="py-2.5 px-4">Code / Asset</th>
                    <th className="py-2.5 px-3">Confirmation</th>
                    <th className="py-2.5 px-3 text-right">Entry / Live</th>
                    <th className="py-2.5 px-3 text-right">Protected SL</th>
                    <th className="py-2.5 px-3 text-right">TP1 / TP2 / TP3</th>
                    <th className="py-2.5 px-3 text-right">Live P&amp;L</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#302719]/60">
                  {stats.activeSignals.map((s) => {
                    const q = quoteMap.get(s.symbol);
                    const inst = instMap.get(s.symbol);
                    const livePx = q?.price ?? 0;
                    const dec = inst?.decimals ?? 2;
                    const contract = inst?.contractSize ?? 100;
                    const isWaiting = s.confirmationStatus === 'WAITING FOR CANDLE CLOSE';
                    const slDist = Math.abs(s.entry - (s.management?.effectiveStopLoss ?? s.stopLoss));
                    const riskDollars = accountBalance * 0.01;
                    const estLots =
                      slDist > 0 && contract > 0
                        ? Math.max(0.01, Math.min(50, Number((riskDollars / (slDist * contract)).toFixed(2))))
                        : 0.01;
                    const diff = s.direction === 'LONG' ? livePx - s.entry : s.entry - livePx;
                    const estPnl = !isWaiting && livePx > 0 ? Number((diff * contract * estLots).toFixed(2)) : 0;
                    const linkedJ = journalBySignalId.get(s.id);
                    const displayPnl = linkedJ && linkedJ.pnl !== 0 ? linkedJ.pnl : estPnl;
                    return (
                      <tr key={s.id} className="hover:bg-[#111111]">
                        <td className="py-2.5 px-4">
                          <div className="text-[#D4AF37] font-semibold">{s.tradeCode}</div>
                          <div className="text-[#F5F5F5]">
                            {s.symbol} · {s.timeframe}{' '}
                            <span className={s.direction === 'LONG' ? 'text-[#00D68F]' : 'text-[#FF4D5A]'}>
                              {s.direction}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] ${
                              isWaiting
                                ? 'border-[#D4AF37]/50 bg-[#D4AF37]/10 text-[#F5D76E]'
                                : s.direction === 'LONG'
                                ? 'border-[#00D68F]/40 bg-[#00D68F]/10 text-[#00D68F]'
                                : 'border-[#FF4D5A]/40 bg-[#FF4D5A]/10 text-[#FF4D5A]'
                            }`}
                          >
                            <Clock className="w-3 h-3" />
                            <span>
                              {isWaiting
                                ? `WAIT CLOSE ${s.direction === 'LONG' ? '≥' : '≤'} ${s.entry}`
                                : `${s.confirmationStatus || s.direction} (${s.status})`}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#F5F5F5]">
                          <div>{s.entry}</div>
                          <div className="text-[10px] text-[#A6A6A6]">
                            Live: {livePx > 0 ? livePx.toFixed(dec) : '—'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#FF4D5A]">
                          {s.management?.effectiveStopLoss ?? s.stopLoss}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#00D68F]">
                          {s.tp1} / {s.tp2} / {s.tp3}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right tabular-nums font-semibold ${
                            isWaiting
                              ? 'text-[#A6A6A6]'
                              : displayPnl >= 0
                              ? 'text-[#00D68F]'
                              : 'text-[#FF4D5A]'
                          }`}
                        >
                          {isWaiting ? (
                            'Pending'
                          ) : (
                            <div>
                              <div>{displayPnl >= 0 ? '+' : ''}${displayPnl.toFixed(2)}</div>
                              <div className="text-[10px] font-normal text-[#A6A6A6]">{estLots.toFixed(2)} lots (1%)</div>
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onViewSignalOnChart(s)}
                              className="h-7 px-2.5 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-[#F5F5F5] cursor-pointer"
                            >
                              Chart
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void onEvaluateSignal(s.id);
                              }}
                              className="h-7 px-2.5 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] font-semibold cursor-pointer"
                            >
                              Check
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {stats.manualOpenJournal.map((j) => (
                    <tr key={j.id} className="hover:bg-[#111111]">
                      <td className="py-2.5 px-4">
                        <div className="text-[#A6A6A6]">MANUAL</div>
                        <div className="text-[#F5F5F5]">
                          {j.symbol} · {j.timeframe} {j.direction}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-[#F5D76E]">OPEN</td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#F5F5F5]">{j.entryPrice}</td>
                      <td className="py-2.5 px-3 text-right text-[#A6A6A6]">—</td>
                      <td className="py-2.5 px-3 text-right text-[#A6A6A6]">—</td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#F5F5F5]">${j.pnl.toFixed(2)}</td>
                      <td className="py-2.5 px-4 text-right text-[#A6A6A6]">{j.tradeDate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {boardTab === 'tp' && (
            stats.tpDoneItems.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#A6A6A6]">
                No TP hits recorded yet. When any active setup reaches TP1, TP2, or TP3, it is logged automatically here.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs font-mono">
                <thead>
                  <tr className="border-b border-[#302719] text-[11px] text-[#A6A6A6]">
                    <th className="py-2.5 px-4">Code / Date</th>
                    <th className="py-2.5 px-3">Symbol / Side</th>
                    <th className="py-2.5 px-3">TP Stage Done</th>
                    <th className="py-2.5 px-3 text-right">Entry → Exit</th>
                    <th className="py-2.5 px-3 text-right">R-Multiple</th>
                    <th className="py-2.5 px-4 text-right">Booked P&amp;L</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#302719]/60">
                  {stats.tpDoneItems.map((item) => (
                    <tr key={item.id} className="hover:bg-[#111111]">
                      <td className="py-2.5 px-4">
                        <div className="text-[#D4AF37] font-semibold">{item.code}</div>
                        <div className="text-[10px] text-[#A6A6A6]">{item.date}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="text-[#F5F5F5] font-semibold">{item.symbol}</span>{' '}
                        <span className={item.direction === 'LONG' ? 'text-[#00D68F]' : 'text-[#FF4D5A]'}>
                          {item.direction}
                        </span>{' '}
                        <span className="text-[#A6A6A6]">({item.timeframe})</span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#00D68F]/40 bg-[#00D68F]/10 text-[#00D68F] text-[10px] font-semibold">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>{item.tpStage}</span>
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#F5F5F5]">
                        {item.entry} → {item.exit}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#F5D76E]">
                        +{item.rMultiple.toFixed(2)}R
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums text-[#00D68F] font-semibold">
                        +${item.pnl.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {boardTab === 'sl' && (
            stats.slHitItems.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#A6A6A6]">
                Zero Stop Loss hits recorded.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs font-mono">
                <thead>
                  <tr className="border-b border-[#302719] text-[11px] text-[#A6A6A6]">
                    <th className="py-2.5 px-4">Code / Date</th>
                    <th className="py-2.5 px-3">Symbol / Side</th>
                    <th className="py-2.5 px-3 text-right">Entry / SL</th>
                    <th className="py-2.5 px-3 text-right">Loss P&amp;L</th>
                    <th className="py-2.5 px-4">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#302719]/60">
                  {stats.slHitItems.map((item) => (
                    <tr key={item.id} className="hover:bg-[#111111]">
                      <td className="py-2.5 px-4">
                        <div className="text-[#FF4D5A] font-semibold">{item.code}</div>
                        <div className="text-[10px] text-[#A6A6A6]">{item.date}</div>
                      </td>
                      <td className="py-2.5 px-3 text-[#F5F5F5]">
                        {item.symbol} · {item.direction} ({item.timeframe})
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#F5F5F5]">
                        {item.entry} / <span className="text-[#FF4D5A]">{item.sl}</span>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#FF4D5A] font-semibold">
                        ${item.pnl.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-4 font-sans text-[11px] text-[#A6A6A6] max-w-xs truncate">
                        <span className="inline-flex items-center gap-1">
                          <ShieldAlert className="w-3 h-3 text-[#FF4D5A] shrink-0" />
                          <span>{item.reason}</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {boardTab === 'journal' && (
            journal.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#A6A6A6]">
                No AI Auto-Journal entries yet. Confirmed AI setups are automatically logged and updated here.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs font-mono">
                <thead>
                  <tr className="border-b border-[#302719] text-[11px] text-[#A6A6A6]">
                    <th className="py-2.5 px-4">Date / Source</th>
                    <th className="py-2.5 px-3">Asset / Side</th>
                    <th className="py-2.5 px-3 text-right">Entry → Exit</th>
                    <th className="py-2.5 px-3">TP / Outcome</th>
                    <th className="py-2.5 px-4 text-right">P&amp;L</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#302719]/60">
                  {journal.slice(0, 12).map((j) => (
                    <tr key={j.id} className="hover:bg-[#111111]">
                      <td className="py-2.5 px-4">
                        <div className="text-[#A6A6A6]">{j.tradeDate}</div>
                        <span
                          className={`inline-block mt-0.5 px-1.5 py-0.2 rounded text-[9px] border ${
                            j.sourceTradeCode
                              ? 'border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#F5D76E]'
                              : 'border-[#302719] text-[#A6A6A6]'
                          }`}
                        >
                          {j.sourceTradeCode ? `AI AUTO · ${j.sourceTradeCode}` : 'MANUAL'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="text-[#F5F5F5] font-semibold">{j.symbol}</span>{' '}
                        <span className={j.direction === 'LONG' ? 'text-[#00D68F]' : 'text-[#FF4D5A]'}>
                          {j.direction}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#F5F5F5]">
                        {j.entryPrice} → {j.exitPrice || '—'}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={
                            j.outcome === 'WIN'
                              ? 'text-[#00D68F]'
                              : j.outcome === 'LOSS'
                              ? 'text-[#FF4D5A]'
                              : 'text-[#F5D76E]'
                          }
                        >
                          {j.outcome}
                        </span>
                        {(j.partialTp1Hit || j.partialTp2Hit) && (
                          <span className="ml-1.5 text-[10px] text-[#00D68F]">
                            ({j.partialTp2Hit ? 'TP1+TP2' : 'TP1'})
                          </span>
                        )}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right tabular-nums font-semibold ${
                          j.pnl > 0 ? 'text-[#00D68F]' : j.pnl < 0 ? 'text-[#FF4D5A]' : 'text-[#A6A6A6]'
                        }`}
                      >
                        {j.pnl >= 0 ? '+' : ''}${j.pnl.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}
        </div>
      </div>

      {/* Secondary Real Risk & Streak Telemetry */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs">
        <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg px-3.5 py-2.5 flex items-center justify-between">
          <span className="text-[#A6A6A6]">Best Trade</span>
          <span className="text-[#00D68F] font-semibold tabular-nums">
            ${stats.bestTrade.toFixed(2)}
          </span>
        </div>
        <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg px-3.5 py-2.5 flex items-center justify-between">
          <span className="text-[#A6A6A6]">Worst Trade</span>
          <span className="text-[#FF4D5A] font-semibold tabular-nums">
            ${stats.worstTrade.toFixed(2)}
          </span>
        </div>
        <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg px-3.5 py-2.5 flex items-center justify-between">
          <span className="text-[#A6A6A6]">Win Streak</span>
          <span className="text-[#F5D76E] font-semibold tabular-nums">{stats.maxWinStreak}</span>
        </div>
        <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg px-3.5 py-2.5 flex items-center justify-between">
          <span className="text-[#A6A6A6]">Loss Streak</span>
          <span className="text-[#FF4D5A] font-semibold tabular-nums">{stats.maxLossStreak}</span>
        </div>
      </div>

      {/* Live Watchlist Table */}
      <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[#302719] flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
            Verified Market Watchlist
          </h2>
          <span className="text-xs text-[#A6A6A6]">
            Gold · Forex · Crypto · US100 · US30 · NAS100
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#302719] text-[11px] font-mono text-[#A6A6A6]">
                <th className="py-3 px-5 font-medium">Symbol</th>
                <th className="py-3 px-4 font-medium">Category</th>
                <th className="py-3 px-4 font-medium text-right">Last Price</th>
                <th className="py-3 px-4 font-medium text-right">24h %</th>
                <th className="py-3 px-4 font-medium">Verified Source</th>
                <th className="py-3 px-5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#302719]/60 text-sm">
              {instruments.map((inst) => {
                const q = quoteMap.get(inst.symbol);
                const priceStr = q && q.price > 0 ? q.price.toFixed(inst.decimals) : '—';
                const chg = q ? q.change24hPct : 0;
                return (
                  <tr key={inst.symbol} className="hover:bg-[#111111] transition-colors">
                    <td className="py-3 px-5">
                      <div className="font-mono font-semibold text-[#F5F5F5]">{inst.symbol}</div>
                      <div className="text-xs text-[#A6A6A6]">{inst.name}</div>
                    </td>
                    <td className="py-3 px-4 text-xs font-mono text-[#A6A6A6]">
                      {inst.category}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-[#F5F5F5] tabular-nums">
                      {priceStr}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono text-xs tabular-nums ${
                        chg >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                      }`}
                    >
                      {q && q.price > 0 ? `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%` : '—'}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#A6A6A6]">
                      <div>{q?.source || inst.providerLabel}</div>
                      {q?.timestamp && (
                        <div className="text-[11px] font-mono text-[#A6A6A6]/70">
                          {new Date(q.timestamp).toLocaleTimeString()}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenChart(inst.symbol)}
                          className="h-8 px-3 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-xs text-[#F5F5F5] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <LineChart className="w-3.5 h-3.5 text-[#D4AF37]" />
                          <span>Chart</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenAssistant(inst.symbol)}
                          className="h-8 px-3 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-xs font-semibold text-[#050505] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <Bot className="w-3.5 h-3.5" />
                          <span>Analyze</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Saved AI Setups */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-[#F5D76E]">
            Recent AI Trade Setups
          </h2>
          <button
            type="button"
            onClick={() => onOpenAssistant(instruments[0]?.symbol || 'XAUUSD')}
            className="text-xs text-[#F5D76E] hover:text-[#FFD700] inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Generate New Analysis</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {validSignals.length === 0 ? (
          <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-8 text-center">
            <p className="text-sm text-[#A6A6A6]">
              No AI trade setups recorded yet. Run a live technical analysis in AI Assistant or AI Analysis to plot verified Entry, SL, and TP levels on the chart.
            </p>
            <button
              type="button"
              onClick={() => onOpenAssistant('XAUUSD')}
              className="mt-4 h-9 px-4 rounded-md bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-xs font-semibold cursor-pointer"
            >
              Open AI Assistant
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {validSignals.slice(0, 4).map((sig) => (
              <SignalCard
                key={sig.id}
                signal={sig}
                onViewOnChart={onViewSignalOnChart}
                onEvaluateSignal={onEvaluateSignal}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
