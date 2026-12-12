import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import type { JournalEntry, MarketInstrument, MarketQuote } from '../types/trading';
import {
  computeMonthlyJournalStats,
  loadUserAccountBalance,
  saveUserAccountBalance,
  subscribeUserAccountBalance,
} from '../lib/accountBalance';

interface RiskCalculatorViewProps {
  instruments: MarketInstrument[];
  quotes: MarketQuote[];
  journal?: JournalEntry[];
}

export default function RiskCalculatorView({ instruments, quotes, journal = [] }: RiskCalculatorViewProps) {
  const [symbol, setSymbol] = useState('XAUUSD');
  const [balance, setBalance] = useState<string>(() => String(loadUserAccountBalance()));
  const [riskPct, setRiskPct] = useState('1.0');
  const [entryPrice, setEntryPrice] = useState('');
  const [stopLoss, setStopLoss] = useState('');
  const [takeProfit, setTakeProfit] = useState('');

  useEffect(() => {
    return subscribeUserAccountBalance((next) => {
      setBalance(String(next));
    });
  }, []);

  const inst = useMemo(
    () => instruments.find((i) => i.symbol === symbol) || instruments[0],
    [instruments, symbol]
  );
  const liveQuote = useMemo(() => quotes.find((q) => q.symbol === symbol), [quotes, symbol]);

  const effectiveEntry = useMemo(() => {
    const num = Number(entryPrice);
    if (entryPrice.trim() && Number.isFinite(num) && num > 0) return num;
    return liveQuote && liveQuote.price > 0 ? liveQuote.price : 0;
  }, [entryPrice, liveQuote]);

  const effectiveSl = Number(stopLoss) || 0;
  const effectiveTp = Number(takeProfit) || 0;
  const accountBalance = Math.max(0, Number(balance) || 0);
  const riskPercent = Math.max(0, Number(riskPct) || 0);

  const monthlyStats = useMemo(
    () => computeMonthlyJournalStats(journal, accountBalance),
    [journal, accountBalance]
  );

  const currentEquity = accountBalance + monthlyStats.monthlyNetPnl;

  const handleBalanceChange = (rawValue: string) => {
    setBalance(rawValue);
    const num = Number(rawValue);
    if (Number.isFinite(num) && num > 0) {
      saveUserAccountBalance(num);
    }
  };

  const applyBalancePreset = (preset: number) => {
    const saved = saveUserAccountBalance(preset);
    setBalance(String(saved));
  };

  const calc = useMemo(() => {
    const riskDollars = accountBalance * (riskPercent / 100);
    const priceDiff = Math.abs(effectiveEntry - effectiveSl);
    if (!inst || effectiveEntry <= 0 || effectiveSl <= 0 || priceDiff <= 0) {
      return {
        riskDollars,
        stopDistancePoints: 0,
        lotSize: 0,
        units: 0,
        rewardDollars: 0,
        rr: 0,
        direction: '—',
      };
    }

    const direction = effectiveEntry > effectiveSl ? 'LONG' : 'SHORT';
    const stopDistancePoints = priceDiff / inst.pipSize;
    const units = riskDollars / priceDiff;
    const lotSize = units / inst.contractSize;

    const rewardDiff = effectiveTp > 0 ? Math.abs(effectiveTp - effectiveEntry) : 0;
    const rewardDollars = units * rewardDiff;
    const rr = priceDiff > 0 && rewardDiff > 0 ? rewardDiff / priceDiff : 0;

    return {
      riskDollars,
      stopDistancePoints,
      lotSize,
      units,
      rewardDollars,
      rr,
      direction,
    };
  }, [accountBalance, riskPercent, effectiveEntry, effectiveSl, effectiveTp, inst]);

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#F5D76E]">
          Institutional Risk &amp; Lot Size Calculator
        </h1>
        <p className="mt-1 text-sm text-[#A6A6A6]">
          Synced with your Dashboard Account Balance to track live lot sizing, stop distance, R:R, and monthly profit or loss status.
        </p>
      </div>

      {/* Synced Account Capital & Monthly P/L Status Strip */}
      <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-center">
        <div>
          <div className="flex items-center gap-1.5 text-[11px] text-[#A6A6A6]">
            <Wallet className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>Synced Starting Capital</span>
          </div>
          <div className="mt-1 font-mono text-lg font-bold text-[#F5D76E] tabular-nums">
            ${accountBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[#A6A6A6]">{monthlyStats.monthLabel} Net P&amp;L</div>
          <div
            className={`mt-1 font-mono text-lg font-bold tabular-nums ${
              monthlyStats.monthlyNetPnl > 0
                ? 'text-[#00D68F]'
                : monthlyStats.monthlyNetPnl < 0
                ? 'text-[#FF4D5A]'
                : 'text-[#F5F5F5]'
            }`}
          >
            {monthlyStats.monthlyNetPnl >= 0 ? '+' : '-'}$
            {Math.abs(monthlyStats.monthlyNetPnl).toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}{' '}
            <span className="text-xs font-normal">
              ({monthlyStats.monthlyPct >= 0 ? '+' : ''}
              {monthlyStats.monthlyPct.toFixed(2)}%)
            </span>
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[#A6A6A6]">Monthly Equity</div>
          <div
            className={`mt-1 font-mono text-lg font-bold tabular-nums ${
              currentEquity > accountBalance
                ? 'text-[#00D68F]'
                : currentEquity < accountBalance
                ? 'text-[#FF4D5A]'
                : 'text-[#F5F5F5]'
            }`}
          >
            ${currentEquity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>
        <div className="flex flex-col items-start lg:items-end justify-center gap-1">
          <div
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border font-mono text-xs font-semibold ${
              monthlyStats.status === 'PROFIT'
                ? 'border-[#00D68F]/50 bg-[#0B1C16] text-[#00D68F]'
                : monthlyStats.status === 'LOSS'
                ? 'border-[#FF4D5A]/50 bg-[#1F0B0D] text-[#FF4D5A]'
                : 'border-[#D4AF37]/50 bg-[#1A1710] text-[#F5D76E]'
            }`}
          >
            {monthlyStats.status === 'PROFIT' ? (
              <TrendingUp className="w-3.5 h-3.5" />
            ) : monthlyStats.status === 'LOSS' ? (
              <TrendingDown className="w-3.5 h-3.5" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            <span>
              {monthlyStats.status === 'PROFIT'
                ? 'MONTH IN PROFIT'
                : monthlyStats.status === 'LOSS'
                ? 'MONTH IN LOSS'
                : 'BREAKEVEN'}
            </span>
          </div>
          <span className="text-[11px] font-mono text-[#A6A6A6]">
            {monthlyStats.monthlyClosedCount} closed · {monthlyStats.monthlyWinRate}% WR
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-6 space-y-4">
          <div>
            <label className="block text-xs text-[#A6A6A6] mb-1.5">Instrument</label>
            <select
              value={symbol}
              onChange={(e) => {
                setSymbol(e.target.value);
                setEntryPrice('');
                setStopLoss('');
                setTakeProfit('');
              }}
              className="w-full h-10 px-3 rounded-md bg-[#050505] border border-[#302719] text-sm font-mono text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
            >
              {instruments.map((i) => (
                <option key={i.symbol} value={i.symbol}>
                  {i.symbol} — {i.name}
                </option>
              ))}
            </select>
            {liveQuote && liveQuote.price > 0 && (
              <div className="mt-1.5 text-xs font-mono text-[#A6A6A6]">
                Live Market Price: <span className="text-[#F5D76E]">{liveQuote.price.toFixed(inst?.decimals ?? 2)}</span> ({liveQuote.source})
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-[#A6A6A6] mb-1.5">Account Balance (USD · Synced)</label>
              <input
                type="number"
                min={1}
                step="any"
                value={balance}
                onChange={(e) => handleBalanceChange(e.target.value)}
                onBlur={() => setBalance(String(loadUserAccountBalance()))}
                className="w-full h-10 px-3 rounded-md bg-[#050505] border border-[#D4AF37]/60 text-sm font-mono text-[#F5D76E] font-bold focus:outline-none focus:border-[#D4AF37]"
              />
              <div className="mt-1.5 flex flex-wrap items-center gap-1">
                {[500, 1000, 5000, 10000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => applyBalancePreset(preset)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono border cursor-pointer ${
                      accountBalance === preset
                        ? 'border-[#D4AF37] bg-[#1A1710] text-[#F5D76E]'
                        : 'border-[#302719] bg-[#050505] text-[#A6A6A6] hover:text-[#F5F5F5]'
                    }`}
                  >
                    ${preset.toLocaleString('en-US')}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs text-[#A6A6A6] mb-1.5">Risk Per Trade (%)</label>
              <input
                type="number"
                step="0.1"
                value={riskPct}
                onChange={(e) => setRiskPct(e.target.value)}
                className="w-full h-10 px-3 rounded-md bg-[#050505] border border-[#302719] text-sm font-mono text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
              />
              <div className="mt-1.5 flex flex-wrap items-center gap-1">
                {['0.5', '1.0', '2.0', '3.0'].map((rp) => (
                  <button
                    key={rp}
                    type="button"
                    onClick={() => setRiskPct(rp)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono border cursor-pointer ${
                      riskPct === rp
                        ? 'border-[#D4AF37] bg-[#1A1710] text-[#F5D76E]'
                        : 'border-[#302719] bg-[#050505] text-[#A6A6A6] hover:text-[#F5F5F5]'
                    }`}
                  >
                    {rp}%
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#A6A6A6] mb-1.5">
              Entry Price {liveQuote && liveQuote.price > 0 ? `(blank = live ${liveQuote.price.toFixed(inst?.decimals ?? 2)})` : ''}
            </label>
            <input
              type="number"
              step="any"
              value={entryPrice}
              onChange={(e) => setEntryPrice(e.target.value)}
              placeholder={liveQuote && liveQuote.price > 0 ? String(liveQuote.price) : 'Enter price'}
              className="w-full h-10 px-3 rounded-md bg-[#050505] border border-[#302719] text-sm font-mono text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-[#A6A6A6] mb-1.5">Stop Loss Price</label>
              <input
                type="number"
                step="any"
                value={stopLoss}
                onChange={(e) => setStopLoss(e.target.value)}
                placeholder="Required"
                className="w-full h-10 px-3 rounded-md bg-[#050505] border border-[#302719] text-sm font-mono text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A6A6A6] mb-1.5">Take Profit Price</label>
              <input
                type="number"
                step="any"
                value={takeProfit}
                onChange={(e) => setTakeProfit(e.target.value)}
                placeholder="Optional"
                className="w-full h-10 px-3 rounded-md bg-[#050505] border border-[#302719] text-sm font-mono text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
          </div>
        </div>

        <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-6 flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <h2 className="font-display text-lg font-semibold text-[#F5D76E]">Position Sizing Output</h2>

            <div className="grid grid-cols-2 gap-4 border-y border-[#302719] py-4 font-mono">
              <div>
                <div className="text-xs text-[#A6A6A6]">Recommended Lots</div>
                <div className="mt-1 text-2xl font-bold text-[#F5D76E] tabular-nums">
                  {calc.lotSize.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#A6A6A6]">Position Units</div>
                <div className="mt-1 text-2xl font-bold text-[#F5F5F5] tabular-nums">
                  {calc.units.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#A6A6A6]">Capital at Risk</div>
                <div className="mt-1 text-lg font-semibold text-[#FF4D5A] tabular-nums">
                  ${calc.riskDollars.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#A6A6A6]">Stop Distance</div>
                <div className="mt-1 text-lg font-semibold text-[#F5F5F5] tabular-nums">
                  {calc.stopDistancePoints.toFixed(1)} pts/pips
                </div>
              </div>
              <div>
                <div className="text-xs text-[#A6A6A6]">Projected Target P&amp;L</div>
                <div className="mt-1 text-lg font-semibold text-[#00D68F] tabular-nums">
                  ${calc.rewardDollars.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#A6A6A6]">Risk / Reward</div>
                <div className="mt-1 text-lg font-semibold text-[#F5F5F5] tabular-nums">
                  {calc.rr > 0 ? `1 : ${calc.rr.toFixed(2)}` : '—'}
                </div>
              </div>
            </div>
          </div>

          <div className="text-xs font-mono text-[#A6A6A6] space-y-1">
            <div>Direction Bias: {calc.direction}</div>
            <div>Contract Size: {inst?.contractSize} units / lot · Pip Step: {inst?.pipSize}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
