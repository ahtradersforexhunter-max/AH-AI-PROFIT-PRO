import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CalendarClock, RefreshCw } from 'lucide-react';
import type { EconomicEvent } from '../types/trading';
import { apiFetch } from '../lib/api';
import { formatTimestampDualZone } from '../lib/timezones';

interface EconomicCalendarViewProps {
  clockFormat12h: boolean;
}

export default function EconomicCalendarView({ clockFormat12h }: EconomicCalendarViewProps) {
  const [events, setEvents] = useState<EconomicEvent[]>([]);
  const [source, setSource] = useState('');
  const [unavailableReason, setUnavailableReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [currencyFilter, setCurrencyFilter] = useState('ALL');
  const [impactFilter, setImpactFilter] = useState<'ALL' | 'HIGH' | 'MEDIUM' | 'LOW'>('ALL');

  const loadCalendar = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        events: EconomicEvent[];
        source: string;
        unavailableReason?: string;
      }>('/api/calendar');
      setEvents(res.events || []);
      setSource(res.source || '');
      setUnavailableReason(res.unavailableReason || '');
    } catch (err) {
      setUnavailableReason(
        err instanceof Error ? err.message : 'Unable to reach live economic calendar endpoint.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCalendar();
  }, [loadCalendar]);

  const currencies = useMemo(() => {
    const set = new Set(events.map((e) => e.currency));
    return ['ALL', ...Array.from(set).sort()];
  }, [events]);

  const filtered = useMemo(() => {
    return events.filter((ev) => {
      if (currencyFilter !== 'ALL' && ev.currency !== currencyFilter) return false;
      if (impactFilter !== 'ALL' && ev.impact !== impactFilter) return false;
      return true;
    });
  }, [events, currencyFilter, impactFilter]);

  return (
    <div className="space-y-4">
      <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-[#D4AF37]" />
            <h1 className="font-display text-lg font-bold text-[#F5D76E]">
              Economic Calendar (PKT &amp; IST Synchronized)
            </h1>
          </div>
          <p className="text-xs text-[#A6A6A6] mt-0.5">
            {source || 'Live macroeconomic schedule'} · High/Medium/Low volatility catalysts
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={currencyFilter}
            onChange={(e) => setCurrencyFilter(e.target.value)}
            className="h-8 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
          >
            {currencies.map((c) => (
              <option key={c} value={c}>
                {c === 'ALL' ? 'All Currencies' : c}
              </option>
            ))}
          </select>

          <select
            value={impactFilter}
            onChange={(e) => setImpactFilter(e.target.value as 'ALL' | 'HIGH' | 'MEDIUM' | 'LOW')}
            className="h-8 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
          >
            <option value="ALL">All Impact</option>
            <option value="HIGH">High Impact</option>
            <option value="MEDIUM">Medium Impact</option>
            <option value="LOW">Low Impact</option>
          </select>

          <button
            type="button"
            onClick={loadCalendar}
            disabled={loading}
            className="h-8 px-3 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-xs text-[#F5F5F5] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#D4AF37] ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {unavailableReason && (
        <div className="bg-[#0D0D0D] border border-[#D4AF37]/40 rounded-lg p-4 flex items-start gap-2.5 text-xs text-[#F5D76E]">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>{unavailableReason}</div>
        </div>
      )}

      <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#111111] border-b border-[#302719] font-mono text-[11px] text-[#A6A6A6]">
                <th className="py-2.5 px-3">PKT (Islamabad)</th>
                <th className="py-2.5 px-3">IST (India)</th>
                <th className="py-2.5 px-3">Currency</th>
                <th className="py-2.5 px-3">Impact</th>
                <th className="py-2.5 px-3">Economic Event</th>
                <th className="py-2.5 px-3 text-right">Forecast</th>
                <th className="py-2.5 px-3 text-right">Previous</th>
                <th className="py-2.5 px-3 text-right">Actual</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#302719]/60">
              {loading && events.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center font-mono text-[#A6A6A6]">
                    Loading live economic calendar...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[#A6A6A6]">
                    No events matching current currency/impact filters.
                  </td>
                </tr>
              ) : (
                filtered.map((ev) => {
                  const times = formatTimestampDualZone(ev.dateIso, clockFormat12h);
                  const impactColor =
                    ev.impact === 'HIGH'
                      ? 'text-[#FF4D5A] border-[#FF4D5A]/40 bg-[#FF4D5A]/10'
                      : ev.impact === 'MEDIUM'
                      ? 'text-[#F5D76E] border-[#D4AF37]/40 bg-[#D4AF37]/10'
                      : 'text-[#A6A6A6] border-[#302719] bg-[#050505]';
                  return (
                    <tr key={ev.id} className="hover:bg-[#111111]">
                      <td className="py-2.5 px-3 font-mono text-[11px] text-[#F5F5F5] whitespace-nowrap">
                        {times.pkt}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-[#A6A6A6] whitespace-nowrap">
                        {times.ist}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-[#F5D76E]">
                        {ev.currency}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-semibold ${impactColor}`}>
                          {ev.impact}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-[#F5F5F5] font-medium">{ev.title}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-[#A6A6A6] tabular-nums">
                        {ev.forecast}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-[#A6A6A6] tabular-nums">
                        {ev.previous}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#00D68F] tabular-nums">
                        {ev.actual || '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
