import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownUp,
  Bot,
  CandlestickChart,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import type { MarketInstrument, MarketQuote } from '../types/trading';

interface CustomWatchlist {
  id: string;
  name: string;
  symbols: string[];
}

interface MarketWatchViewProps {
  instruments: MarketInstrument[];
  quotes: MarketQuote[];
  loadingQuotes: boolean;
  onRefreshQuotes: () => void;
  onOpenChart: (symbol: string) => void;
  onOpenAnalysis: (symbol: string) => void;
}

const FAV_KEY = 'ah_ai_favorites_v1';
const LISTS_KEY = 'ah_ai_watchlists_v1';

export default function MarketWatchView({
  instruments,
  quotes,
  loadingQuotes,
  onRefreshQuotes,
  onOpenChart,
  onOpenAnalysis,
}: MarketWatchViewProps) {
  const [query, setQuery] = useState('');
  const [activeGroup, setActiveGroup] = useState<string>('ALL');
  const [sortByChange, setSortByChange] = useState<'none' | 'desc' | 'asc'>('none');
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(FAV_KEY);
      return raw ? (JSON.parse(raw) as string[]) : ['XAUUSD', 'BTCUSD', 'US100', 'EURUSD'];
    } catch {
      return ['XAUUSD', 'BTCUSD', 'US100', 'EURUSD'];
    }
  });
  const [customLists, setCustomLists] = useState<CustomWatchlist[]>(() => {
    try {
      const raw = localStorage.getItem(LISTS_KEY);
      return raw ? (JSON.parse(raw) as CustomWatchlist[]) : [];
    } catch {
      return [];
    }
  });
  const [newListName, setNewListName] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(FAV_KEY, JSON.stringify(favorites));
    } catch {
      // Ignore storage quota errors
    }
  }, [favorites]);

  useEffect(() => {
    try {
      localStorage.setItem(LISTS_KEY, JSON.stringify(customLists));
    } catch {
      // Ignore storage quota errors
    }
  }, [customLists]);

  const quoteMap = useMemo(() => new Map(quotes.map((q) => [q.symbol, q])), [quotes]);

  const toggleFavorite = (symbol: string) => {
    setFavorites((prev) =>
      prev.includes(symbol) ? prev.filter((s) => s !== symbol) : [...prev, symbol]
    );
  };

  const handleCreateCustomList = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newListName.trim();
    if (!clean) return;
    const id = `wl-${Date.now()}`;
    const baseSymbols = favorites.length > 0 ? [...favorites] : ['XAUUSD', 'EURUSD', 'BTCUSD'];
    setCustomLists((prev) => [...prev, { id, name: clean, symbols: baseSymbols }]);
    setActiveGroup(id);
    setNewListName('');
  };

  const toggleSymbolInCustomList = (listId: string, sym: string) => {
    setCustomLists((prev) =>
      prev.map((l) =>
        l.id !== listId
          ? l
          : {
              ...l,
              symbols: l.symbols.includes(sym)
                ? l.symbols.filter((x) => x !== sym)
                : [...l.symbols, sym],
            }
      )
    );
  };

  const activeCustomList = useMemo(
    () => customLists.find((l) => l.id === activeGroup) || null,
    [customLists, activeGroup]
  );

  const visibleInstruments = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = instruments.filter((inst) => {
      if (q) {
        const hit =
          inst.symbol.toLowerCase().includes(q) ||
          inst.name.toLowerCase().includes(q) ||
          inst.category.toLowerCase().includes(q) ||
          inst.providerLabel.toLowerCase().includes(q) ||
          (q === 'tnzdusd' && inst.symbol === 'NZDUSD') ||
          (q === 'aaveusdt' && inst.symbol === 'AAVEUSD');
        if (!hit) return false;
      }
      if (activeGroup === 'FAV') return favorites.includes(inst.symbol);
      if (activeGroup === 'FX') return inst.category === 'FOREX';
      if (activeGroup === 'CRYPTO') return inst.category === 'CRYPTO';
      if (activeGroup === 'METALS_INDICES')
        return inst.category === 'GOLD' || inst.category === 'INDEX';
      if (activeCustomList) return activeCustomList.symbols.includes(inst.symbol);
      return true;
    });

    if (sortByChange !== 'none') {
      list = [...list].sort((a, b) => {
        const ca = quoteMap.get(a.symbol)?.change24hPct ?? 0;
        const cb = quoteMap.get(b.symbol)?.change24hPct ?? 0;
        return sortByChange === 'desc' ? cb - ca : ca - cb;
      });
    }
    return list;
  }, [instruments, query, activeGroup, favorites, activeCustomList, sortByChange, quoteMap]);

  return (
    <div className="space-y-4">
      <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-lg font-bold text-[#F5D76E]">
              Institutional Market Watch ({instruments.length} Symbols)
            </h1>
            <p className="text-xs text-[#A6A6A6]">
              Live Bid / Ask / Spreads across Gold, Major Forex, Crypto, US100, US30 &amp; NAS100
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#A6A6A6] absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search symbol..."
                className="h-8 pl-8 pr-3 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5] placeholder:text-[#A6A6A6] focus:outline-none focus:border-[#D4AF37]"
              />
            </div>

            <button
              type="button"
              onClick={() =>
                setSortByChange((s) => (s === 'none' ? 'desc' : s === 'desc' ? 'asc' : 'none'))
              }
              className={`h-8 px-3 rounded border text-xs font-mono inline-flex items-center gap-1.5 cursor-pointer ${
                sortByChange !== 'none'
                  ? 'border-[#D4AF37] bg-[#1A1710] text-[#F5D76E]'
                  : 'border-[#302719] bg-[#050505] text-[#A6A6A6] hover:text-[#F5F5F5]'
              }`}
            >
              <ArrowDownUp className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>
                Sort % {sortByChange === 'desc' ? '↓' : sortByChange === 'asc' ? '↑' : ''}
              </span>
            </button>

            <button
              type="button"
              onClick={onRefreshQuotes}
              disabled={loadingQuotes}
              className="h-8 px-3 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-xs text-[#F5F5F5] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#D4AF37] ${loadingQuotes ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Category Tabs + Custom Watchlists */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['ALL', `All (${instruments.length})`],
                ['FAV', `Favorites (${favorites.length})`],
                ['METALS_INDICES', 'Gold & Indices'],
                ['FX', 'Forex Majors'],
                ['CRYPTO', 'Crypto'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveGroup(id)}
                className={`h-7 px-2.5 rounded text-xs font-medium cursor-pointer ${
                  activeGroup === id
                    ? 'bg-[#D4AF37] text-[#050505] font-semibold'
                    : 'bg-[#050505] border border-[#302719] text-[#A6A6A6] hover:text-[#F5D76E]'
                }`}
              >
                {label}
              </button>
            ))}

            {customLists.map((wl) => (
              <div key={wl.id} className="inline-flex items-center">
                <button
                  type="button"
                  onClick={() => setActiveGroup(wl.id)}
                  className={`h-7 px-2.5 rounded-l text-xs font-medium cursor-pointer ${
                    activeGroup === wl.id
                      ? 'bg-[#D4AF37] text-[#050505] font-semibold'
                      : 'bg-[#050505] border border-[#302719] text-[#A6A6A6] hover:text-[#F5D76E]'
                  }`}
                >
                  {wl.name} ({wl.symbols.length})
                </button>
                <button
                  type="button"
                  title="Delete custom watchlist"
                  onClick={() => {
                    setCustomLists((prev) => prev.filter((x) => x.id !== wl.id));
                    if (activeGroup === wl.id) setActiveGroup('ALL');
                  }}
                  className="h-7 px-1.5 rounded-r bg-[#050505] border border-l-0 border-[#302719] text-[#A6A6A6] hover:text-[#FF4D5A] cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleCreateCustomList} className="flex items-center gap-1.5">
            <input
              type="text"
              value={newListName}
              onChange={(e) => setNewListName(e.target.value)}
              placeholder="New watchlist..."
              className="h-7 w-32 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
            />
            <button
              type="submit"
              className="h-7 px-2.5 rounded bg-[#111111] border border-[#302719] hover:border-[#D4AF37] text-xs text-[#F5F5F5] inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3 h-3 text-[#D4AF37]" />
              <span>Save List</span>
            </button>
          </form>
        </div>

        {/* If editing a custom watchlist, quick symbol selectors */}
        {activeCustomList && (
          <div className="pt-2 border-t border-[#302719] flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-[#A6A6A6] font-mono mr-1">Edit {activeCustomList.name}:</span>
            {instruments.map((inst) => {
              const included = activeCustomList.symbols.includes(inst.symbol);
              return (
                <button
                  key={inst.symbol}
                  type="button"
                  onClick={() => toggleSymbolInCustomList(activeCustomList.id, inst.symbol)}
                  className={`px-2 py-0.5 rounded font-mono cursor-pointer ${
                    included
                      ? 'bg-[#D4AF37]/20 border border-[#D4AF37] text-[#F5D76E]'
                      : 'bg-[#050505] border border-[#302719] text-[#A6A6A6]'
                  }`}
                >
                  {included ? '✓ ' : '+ '}
                  {inst.symbol}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Market Watch Table */}
      <div className="bg-[#0D0D0D] border border-[#302719] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#302719] bg-[#111111] text-[11px] font-mono text-[#A6A6A6]">
                <th className="py-2.5 px-3 w-8">Fav</th>
                <th className="py-2.5 px-3">Symbol</th>
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3 text-right">Bid</th>
                <th className="py-2.5 px-3 text-right">Ask</th>
                <th className="py-2.5 px-3 text-right">Last</th>
                <th className="py-2.5 px-3 text-right">Spread</th>
                <th className="py-2.5 px-3 text-right">24h %</th>
                <th className="py-2.5 px-3">Source &amp; Status</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#302719]/60 text-xs">
              {visibleInstruments.map((inst) => {
                const q = quoteMap.get(inst.symbol);
                const isFav = favorites.includes(inst.symbol);
                const hasPrice = Boolean(q && q.price > 0);
                const chg = q?.change24hPct ?? 0;
                const spreadVal =
                  q?.spread !== undefined
                    ? q.spread.toFixed(inst.decimals)
                    : hasPrice && q
                    ? Math.max(0, q.ask - q.bid).toFixed(inst.decimals)
                    : '—';
                const status = q?.marketStatus || (q?.connectionStatus === 'CONNECTED' ? 'LIVE' : 'DISCONNECTED');

                return (
                  <tr key={inst.symbol} className="hover:bg-[#111111] transition-colors">
                    <td className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => toggleFavorite(inst.symbol)}
                        title={isFav ? 'Remove favorite' : 'Add to favorites'}
                        className="cursor-pointer"
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            isFav ? 'text-[#FFD700] fill-[#FFD700]' : 'text-[#A6A6A6]'
                          }`}
                        />
                      </button>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-mono font-semibold text-[#F5F5F5]">{inst.symbol}</div>
                      <div className="text-[11px] text-[#A6A6A6] truncate max-w-[190px]">{inst.name}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-[#A6A6A6]">{inst.category}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#F5F5F5]">
                      {hasPrice && q ? q.bid.toFixed(inst.decimals) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#F5F5F5]">
                      {hasPrice && q ? q.ask.toFixed(inst.decimals) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-[#F5F5F5]">
                      {hasPrice && q ? q.price.toFixed(inst.decimals) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#A6A6A6]">
                      {spreadVal}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono font-semibold tabular-nums ${
                        chg >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                      }`}
                    >
                      {hasPrice ? `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-[11px]">
                      <div className="flex items-center gap-1.5 font-mono">
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            status === 'LIVE'
                              ? 'bg-[#00D68F]'
                              : status === 'DELAYED'
                              ? 'bg-[#D4AF37]'
                              : 'bg-[#FF4D5A]'
                          }`}
                        />
                        <span
                          className={
                            status === 'LIVE'
                              ? 'text-[#00D68F]'
                              : status === 'DELAYED'
                              ? 'text-[#D4AF37]'
                              : 'text-[#FF4D5A]'
                          }
                        >
                          {status}
                        </span>
                        {q?.latencyMs ? (
                          <span className="text-[#A6A6A6]">{q.latencyMs}ms</span>
                        ) : null}
                      </div>
                      <div className="text-[10px] text-[#A6A6A6] truncate max-w-[190px]">
                        {q?.source || inst.providerLabel}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenChart(inst.symbol)}
                          className="h-7 px-2.5 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-[11px] text-[#F5F5F5] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <CandlestickChart className="w-3 h-3 text-[#D4AF37]" />
                          <span>Chart</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenAnalysis(inst.symbol)}
                          className="h-7 px-2.5 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[11px] text-[#050505] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <Bot className="w-3 h-3" />
                          <span>AI</span>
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
    </div>
  );
}
