import React, { useState } from 'react';
import { Image as ImageIcon, Loader2, Mic, Search, Sparkles, X } from 'lucide-react';
import type { ChartIndicatorsState, Timeframe, TradeSignal } from '../types/trading';
import { apiFetch } from '../lib/api';

interface SemanticMatchResult {
  id: string;
  category: 'strategy' | 'signal' | 'journal';
  title: string;
  subtitle: string;
  description: string;
  tags: string[];
  score: number;
  scorePct: number;
  symbol?: string;
  timeframe?: string;
  signalId?: string;
  strategyPreset?: Partial<ChartIndicatorsState>;
}

interface SmartSearchModalProps {
  open: boolean;
  onClose: () => void;
  signals: TradeSignal[];
  onApplyPresetToChart: (preset: Partial<ChartIndicatorsState>) => void;
  onOpenChartSymbol: (symbol: string, timeframe?: Timeframe) => void;
  onViewSignalOnChart: (signal: TradeSignal) => void;
}

export default function SmartSearchModal({
  open,
  onClose,
  signals,
  onApplyPresetToChart,
  onOpenChartSymbol,
  onViewSignalOnChart,
}: SmartSearchModalProps) {
  const [queryText, setQueryText] = useState('');
  const [selectedCats, setSelectedCats] = useState<Array<'strategy' | 'signal' | 'journal'>>([]);
  const [imageDataUrl, setImageDataUrl] = useState('');
  const [imageMime, setImageMime] = useState('');
  const [imageName, setImageName] = useState('');
  const [audioDataUrl, setAudioDataUrl] = useState('');
  const [audioMime, setAudioMime] = useState('');
  const [audioName, setAudioName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [matches, setMatches] = useState<SemanticMatchResult[]>([]);
  const [indexedCount, setIndexedCount] = useState<number | null>(null);

  if (!open) return null;

  const toggleCategory = (cat: 'strategy' | 'signal' | 'journal') => {
    setSelectedCats((prev) => (prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]));
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>, kind: 'image' | 'audio') => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 7 * 1024 * 1024) {
      setError('Attachment must be under 7 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) return;
      if (kind === 'image') {
        setImageDataUrl(result);
        setImageMime(file.type || 'image/png');
        setImageName(file.name);
      } else {
        setAudioDataUrl(result);
        setAudioMime(file.type || 'audio/mpeg');
        setAudioName(file.name);
      }
      setError('');
    };
    reader.readAsDataURL(file);
  };

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!queryText.trim() && !imageDataUrl && !audioDataUrl) {
      setError('Type a trading setup, symbol, or rule — or attach a chart photo or audio clip.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{
        model: string;
        matches: SemanticMatchResult[];
        totalIndexed: number;
      }>('/api/ai/semantic-search', {
        method: 'POST',
        body: JSON.stringify({
          queryText: queryText.trim(),
          imageBase64: imageDataUrl || undefined,
          imageMimeType: imageMime || undefined,
          audioBase64: audioDataUrl || undefined,
          audioMimeType: audioMime || undefined,
          categories: selectedCats,
          limit: 10,
        }),
      });
      setMatches(res.matches || []);
      setIndexedCount(res.totalIndexed ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Smart search failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-start justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="w-full max-w-3xl bg-[#0D0D0D] border border-[#D4AF37]/60 rounded-xl shadow-2xl overflow-hidden my-4">
        <div className="px-4 py-3 border-b border-[#302719] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#D4AF37]" />
            <div>
              <h2 className="font-display text-sm font-bold text-[#F5D76E]">
                Smart Search &amp; Match
              </h2>
              <p className="text-[11px] text-[#A6A6A6]">
                Semantic &amp; multimodal similarity search across strategies, live signals, and journal logs
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-[#A6A6A6] hover:text-[#F5F5F5] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSearch} className="p-4 space-y-3 border-b border-[#302719]">
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-[#A6A6A6] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder="Search e.g. 'Gold pullback EMA 8 13 with tight ATR stop' or 'XAUUSD sweep'..."
                className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#050505] border border-[#302719] focus:border-[#D4AF37] text-xs sm:text-sm text-[#F5F5F5] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="h-10 px-4 rounded-lg bg-[#D4AF37] hover:bg-[#F5D76E] disabled:opacity-60 text-[#050505] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              <span>{loading ? 'Matching...' : 'Match'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[#A6A6A6] mr-1">Filter:</span>
              {(
                [
                  ['strategy', 'Strategies'],
                  ['signal', 'AI Signals'],
                  ['journal', 'Journal'],
                ] as const
              ).map(([cat, label]) => {
                const active = selectedCats.includes(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => toggleCategory(cat)}
                    className={`px-2 py-0.5 rounded border font-mono cursor-pointer ${
                      active
                        ? 'border-[#D4AF37] bg-[#1A1710] text-[#F5D76E]'
                        : 'border-[#302719] bg-[#050505] text-[#A6A6A6] hover:text-[#F5F5F5]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="h-7 px-2.5 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-[#F5F5F5] inline-flex items-center gap-1 cursor-pointer">
                <ImageIcon className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>{imageName ? imageName.slice(0, 14) : 'Chart Image'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={(e) => handleFileUpload(e, 'image')}
                  className="hidden"
                />
              </label>
              {imageDataUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setImageDataUrl('');
                    setImageName('');
                  }}
                  className="text-[#FF4D5A] hover:underline cursor-pointer"
                >
                  Clear Img
                </button>
              )}

              <label className="h-7 px-2.5 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-[#F5F5F5] inline-flex items-center gap-1 cursor-pointer">
                <Mic className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>{audioName ? audioName.slice(0, 14) : 'Audio Clip'}</span>
                <input
                  type="file"
                  accept="audio/*"
                  onChange={(e) => handleFileUpload(e, 'audio')}
                  className="hidden"
                />
              </label>
              {audioDataUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setAudioDataUrl('');
                    setAudioName('');
                  }}
                  className="text-[#FF4D5A] hover:underline cursor-pointer"
                >
                  Clear Audio
                </button>
              )}
            </div>
          </div>

          {/* Quick Example Queries */}
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
            <span className="text-[#A6A6A6]">Try:</span>
            {[
              'EMA 8 13 pullback scalp',
              'Supertrend trending trailing stop',
              'BBMA MHV reversal Bollinger',
              'XAUUSD bullish setup',
            ].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => setQueryText(sample)}
                className="px-2 py-0.5 rounded bg-[#111111] border border-[#302719] hover:border-[#D4AF37] text-[#A6A6A6] hover:text-[#F5D76E] cursor-pointer"
              >
                {sample}
              </button>
            ))}
          </div>

          {error && (
            <div className="px-3 py-2 rounded border border-[#FF4D5A]/50 bg-[#1F0B0D] text-xs text-[#FF4D5A]">
              {error}
            </div>
          )}
        </form>

        <div className="p-4 max-h-[55vh] overflow-y-auto space-y-2.5">
          {matches.length === 0 && !loading ? (
            <div className="py-8 text-center text-xs text-[#A6A6A6]">
              Enter a description or attach a chart screenshot / audio note to find the closest strategies, signals, or past trades ranked by cosine similarity.
            </div>
          ) : (
            <>
              {indexedCount !== null && (
                <div className="text-[11px] font-mono text-[#A6A6A6]">
                  Top {matches.length} semantic matches across {indexedCount} indexed playbooks, signals &amp; journal logs
                </div>
              )}
              {matches.map((m) => (
                <div
                  key={m.id}
                  className="border border-[#302719] bg-[#080808] hover:border-[#D4AF37]/60 rounded-lg p-3 space-y-1.5 transition-colors"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase font-bold ${
                          m.category === 'strategy'
                            ? 'bg-[#1A1710] text-[#F5D76E] border border-[#D4AF37]/40'
                            : m.category === 'signal'
                            ? 'bg-[#0B1C16] text-[#00D68F] border border-[#00D68F]/40'
                            : 'bg-[#111827] text-[#38BDF8] border border-[#38BDF8]/40'
                        }`}
                      >
                        {m.category}
                      </span>
                      <span className="text-xs sm:text-sm font-semibold text-[#F5F5F5] truncate">
                        {m.title}
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-[#111111] border border-[#302719] font-mono text-[11px] font-bold text-[#00D68F] shrink-0">
                      {m.scorePct}% Match
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-[#D4AF37]">{m.subtitle}</div>
                  <p className="text-xs text-[#A6A6A6] leading-relaxed">{m.description}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap gap-1">
                      {m.tags.slice(0, 5).map((tag) => (
                        <span
                          key={tag}
                          className="px-1.5 py-0.5 rounded bg-[#111111] border border-[#302719] text-[10px] font-mono text-[#A6A6A6]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {m.strategyPreset && (
                        <button
                          type="button"
                          onClick={() => {
                            onApplyPresetToChart(m.strategyPreset!);
                            onClose();
                          }}
                          className="h-7 px-2.5 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-[11px] font-semibold cursor-pointer"
                        >
                          Apply Preset &amp; Open Chart
                        </button>
                      )}
                      {m.signalId && (
                        <button
                          type="button"
                          onClick={() => {
                            const found = signals.find((s) => s.id === m.signalId);
                            if (found) {
                              onViewSignalOnChart(found);
                              onClose();
                            } else if (m.symbol) {
                              onOpenChartSymbol(m.symbol, m.timeframe as Timeframe | undefined);
                              onClose();
                            }
                          }}
                          className="h-7 px-2.5 rounded border border-[#00D68F]/50 bg-[#0B1C16] hover:bg-[#00D68F] hover:text-[#050505] text-[#00D68F] text-[11px] font-semibold cursor-pointer"
                        >
                          Open Signal on Chart
                        </button>
                      )}
                      {m.symbol && !m.signalId && (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenChartSymbol(m.symbol!, m.timeframe as Timeframe | undefined);
                            onClose();
                          }}
                          className="h-7 px-2.5 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-[#F5F5F5] text-[11px] cursor-pointer"
                        >
                          Open {m.symbol} Chart
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
