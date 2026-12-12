import React, { useState } from 'react';
import { Bell, ChevronDown, ChevronUp, LineChart, RefreshCw, Terminal } from 'lucide-react';
import type { JournalEntry, PriceAlert, TerminalNotification, TradeSignal } from '../types/trading';

interface BottomTradeTerminalProps {
  signals: TradeSignal[];
  journal: JournalEntry[];
  alerts: PriceAlert[];
  notifications: TerminalNotification[];
  open: boolean;
  onToggleOpen: () => void;
  onViewSignalOnChart: (sig: TradeSignal) => void;
  onEvaluateSignal: (id: string) => Promise<void>;
  onOpenAlertsPage: () => void;
}

type BottomTab = 'signals' | 'journal' | 'alerts' | 'notifications';

export default function BottomTradeTerminal({
  signals,
  journal,
  alerts,
  notifications,
  open,
  onToggleOpen,
  onViewSignalOnChart,
  onEvaluateSignal,
  onOpenAlertsPage,
}: BottomTradeTerminalProps) {
  const [tab, setTab] = useState<BottomTab>('signals');
  const [evaluatingId, setEvaluatingId] = useState<string | null>(null);

  const validSignals = signals.filter((s): s is TradeSignal => Boolean(s && s.id));
  const activeAlerts = alerts.filter((a) => a.status === 'ACTIVE');

  return (
    <div className="bg-[#0D0D0D] border-t border-[#302719] shrink-0">
      {/* Terminal Header Strip */}
      <div className="h-8 px-3 flex items-center justify-between gap-3 border-b border-[#302719]">
        <div className="flex items-center gap-1 overflow-x-auto">
          <Terminal className="w-3.5 h-3.5 text-[#D4AF37] mr-1 shrink-0" />
          {(
            [
              ['signals', `Signals (${validSignals.length})`],
              ['journal', `Journal Trades (${journal.length})`],
              ['alerts', `Price Alerts (${activeAlerts.length})`],
              ['notifications', `Notifications (${notifications.length})`],
            ] as Array<[BottomTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                if (!open) onToggleOpen();
              }}
              className={`h-6 px-2.5 rounded text-[11px] font-mono whitespace-nowrap cursor-pointer ${
                tab === id && open
                  ? 'bg-[#1A1710] text-[#F5D76E] border border-[#D4AF37]/60'
                  : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onToggleOpen}
          title={open ? 'Collapse Trade Terminal' : 'Expand Trade Terminal'}
          className="h-6 px-2 rounded hover:bg-[#1A1710] text-[#A6A6A6] hover:text-[#F5D76E] flex items-center gap-1 text-[11px] font-mono cursor-pointer shrink-0"
        >
          <span>{open ? 'Hide' : 'Terminal'}</span>
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Collapsible Table Body */}
      {open && (
        <div className="h-44 overflow-auto bg-[#050505] text-xs">
          {tab === 'signals' && (
            <table className="w-full text-left border-collapse font-mono text-[11px]">
              <thead className="sticky top-0 bg-[#0D0D0D] border-b border-[#302719] text-[#A6A6A6]">
                <tr>
                  <th className="py-1.5 px-3">Code</th>
                  <th className="py-1.5 px-2">Symbol</th>
                  <th className="py-1.5 px-2">Confirmation</th>
                  <th className="py-1.5 px-2 text-right">Entry</th>
                  <th className="py-1.5 px-2 text-right">SL</th>
                  <th className="py-1.5 px-2 text-right">TP1</th>
                  <th className="py-1.5 px-2 text-right">TP2</th>
                  <th className="py-1.5 px-2 text-right">R:R</th>
                  <th className="py-1.5 px-2">Status</th>
                  <th className="py-1.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#302719]/60">
                {validSignals.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-6 text-center text-[#A6A6A6] font-sans">
                      No AI signals yet. Click AI Analysis on the chart toolbar to generate a closed-candle setup.
                    </td>
                  </tr>
                ) : (
                  validSignals.slice(0, 12).map((s) => (
                    <tr key={s.id} className="hover:bg-[#111111]">
                      <td className="py-1.5 px-3 text-[#D4AF37] font-semibold">{s.tradeCode}</td>
                      <td className="py-1.5 px-2 font-semibold text-[#F5F5F5]">
                        {s.symbol} · {s.timeframe}
                      </td>
                      <td
                        className={`py-1.5 px-2 ${
                          s.confirmationStatus === 'CONFIRMED BUY'
                            ? 'text-[#00D68F]'
                            : s.confirmationStatus === 'CONFIRMED SELL'
                            ? 'text-[#FF4D5A]'
                            : 'text-[#F5D76E]'
                        }`}
                      >
                        {s.confirmationStatus === 'WAITING FOR CANDLE CLOSE' && (s.direction === 'LONG' || s.direction === 'SHORT')
                          ? `WAIT CLOSE ${s.direction === 'LONG' ? '≥' : '≤'} ${s.entry} → ${s.direction}`
                          : s.confirmationStatus || s.direction}
                      </td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#F5F5F5]">{s.entry}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#FF4D5A]">
                        {s.management?.effectiveStopLoss ?? s.stopLoss}
                      </td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#00D68F]">{s.tp1}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#00D68F]">{s.tp2}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#F5F5F5]">1:{s.riskReward}</td>
                      <td
                        className={`py-1.5 px-2 ${
                          s.status === 'SL_HIT'
                            ? 'text-[#FF4D5A] font-semibold'
                            : s.status.startsWith('TP')
                            ? 'text-[#00D68F]'
                            : 'text-[#A6A6A6]'
                        }`}
                      >
                        {s.status}
                      </td>
                      <td className="py-1.5 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onViewSignalOnChart(s)}
                            className="px-2 py-0.5 rounded bg-[#111111] border border-[#302719] hover:border-[#D4AF37] text-[#F5F5F5] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <LineChart className="w-3 h-3 text-[#D4AF37]" />
                            <span>Plot</span>
                          </button>
                          {s.direction !== 'NO_TRADE' && (
                            <button
                              type="button"
                              disabled={evaluatingId === s.id}
                              onClick={async () => {
                                setEvaluatingId(s.id);
                                try {
                                  await onEvaluateSignal(s.id);
                                } finally {
                                  setEvaluatingId(null);
                                }
                              }}
                              className="px-2 py-0.5 rounded bg-[#0D0D0D] border border-[#302719] hover:border-[#D4AF37] text-[#A6A6A6] hover:text-[#F5D76E] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RefreshCw className={`w-3 h-3 ${evaluatingId === s.id ? 'animate-spin' : ''}`} />
                              <span>Check</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {tab === 'journal' && (
            <table className="w-full text-left border-collapse font-mono text-[11px]">
              <thead className="sticky top-0 bg-[#0D0D0D] border-b border-[#302719] text-[#A6A6A6]">
                <tr>
                  <th className="py-1.5 px-3">Date</th>
                  <th className="py-1.5 px-2">Symbol</th>
                  <th className="py-1.5 px-2">Side</th>
                  <th className="py-1.5 px-2 text-right">Entry</th>
                  <th className="py-1.5 px-2 text-right">Exit</th>
                  <th className="py-1.5 px-2 text-right">Lots</th>
                  <th className="py-1.5 px-2 text-right">P&amp;L</th>
                  <th className="py-1.5 px-3">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#302719]/60">
                {journal.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-6 text-center text-[#A6A6A6] font-sans">
                      No journal trades logged yet.
                    </td>
                  </tr>
                ) : (
                  journal.slice(0, 15).map((j) => (
                    <tr key={j.id} className="hover:bg-[#111111]">
                      <td className="py-1.5 px-3 text-[#A6A6A6]">{j.tradeDate}</td>
                      <td className="py-1.5 px-2 text-[#F5F5F5] font-semibold">{j.symbol}</td>
                      <td className={`py-1.5 px-2 ${j.direction === 'LONG' ? 'text-[#00D68F]' : 'text-[#FF4D5A]'}`}>
                        {j.direction}
                      </td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#F5F5F5]">{j.entryPrice}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#F5F5F5]">{j.exitPrice || '—'}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#A6A6A6]">{j.lotSize}</td>
                      <td
                        className={`py-1.5 px-2 text-right tabular-nums ${
                          j.pnl >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                        }`}
                      >
                        ${j.pnl.toFixed(2)}
                      </td>
                      <td className="py-1.5 px-3 text-[#A6A6A6]">{j.outcome}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {tab === 'alerts' && (
            <div className="p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[#A6A6A6] font-mono text-[11px]">
                  Active Server-Monitored Price Alerts
                </span>
                <button
                  type="button"
                  onClick={onOpenAlertsPage}
                  className="text-[11px] text-[#D4AF37] hover:underline cursor-pointer"
                >
                  Manage Alerts in Journal
                </button>
              </div>
              {alerts.length === 0 ? (
                <div className="py-4 text-center text-[#A6A6A6]">No price alerts configured.</div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {alerts.map((a) => (
                    <div
                      key={a.id}
                      className="px-2.5 py-2 rounded border border-[#302719] bg-[#111111] flex items-center justify-between font-mono text-[11px]"
                    >
                      <div>
                        <span className="text-[#F5F5F5] font-semibold">{a.symbol}</span>{' '}
                        <span className="text-[#A6A6A6]">{a.condition}</span>{' '}
                        <span className="text-[#F5D76E]">{a.targetPrice}</span>
                      </div>
                      <span
                        className={
                          a.status === 'TRIGGERED' ? 'text-[#00D68F]' : 'text-[#D4AF37]'
                        }
                      >
                        {a.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'notifications' && (
            <div className="p-3 space-y-1.5">
              {notifications.length === 0 ? (
                <div className="py-5 text-center text-[#A6A6A6] flex items-center justify-center gap-1.5">
                  <Bell className="w-3.5 h-3.5" />
                  <span>No notifications yet.</span>
                </div>
              ) : (
                notifications.slice(0, 20).map((n) => (
                  <div
                    key={n.id}
                    className="px-2.5 py-1.5 rounded border border-[#302719] bg-[#111111] flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="truncate">
                      <span className="font-semibold text-[#F5D76E]">{n.title}: </span>
                      <span className="text-[#A6A6A6]">{n.detail}</span>
                    </div>
                    <span className="font-mono text-[10px] text-[#A6A6A6] shrink-0">
                      {new Date(n.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
