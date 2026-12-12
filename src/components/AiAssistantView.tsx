import React, { useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  ImagePlus,
  LineChart,
  Pencil,
  Send,
  SlidersHorizontal,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type {
  MarketInstrument,
  TechnicalSnapshot,
  Timeframe,
  TradeSignal,
  UserCustomStrategy,
} from '../types/trading';
import { apiFetch } from '../lib/api';
import { syncSignalToFirestore } from '../lib/firestoreSync';
import { ALL_TIMEFRAMES } from '../lib/timezones';
import SignalCard from './SignalCard';

interface ChatTurn {
  id: string;
  role: 'user' | 'model';
  text: string;
  imageDataUrl?: string;
  snapshot?: TechnicalSnapshot;
  signal?: TradeSignal;
  isStrategyStep?: boolean;
  timestamp: string;
}

interface AttachedImage {
  dataUrl: string;
  base64: string;
  mimeType: string;
  name: string;
}

interface AiAssistantViewProps {
  instruments: MarketInstrument[];
  symbol: string;
  timeframe: Timeframe;
  customStrategy: UserCustomStrategy | null;
  onCustomStrategyChange: (strategy: UserCustomStrategy | null) => void;
  onSymbolChange: (symbol: string) => void;
  onTimeframeChange: (tf: Timeframe) => void;
  onSignalCreated: (signal: TradeSignal) => void;
  onViewSignalOnChart: (signal: TradeSignal) => void;
  onOpenLiveChart?: () => void;
  onShareToVip: (signal: TradeSignal) => Promise<void>;
  onNotify?: (
    title: string,
    detail: string,
    level?: 'info' | 'success' | 'warning',
    tag?: string
  ) => void;
}

async function compressGalleryImage(file: File): Promise<AttachedImage> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected photo.'));
    reader.readAsDataURL(file);
  });

  // Resize large phone/desktop screenshots to <= 1280px so upload & vision latency stay fast
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file selected.'));
    el.src = dataUrl;
  });

  const maxDim = 1280;
  let { width, height } = img;
  if (width > maxDim || height > maxDim) {
    if (width >= height) {
      height = Math.round((height * maxDim) / width);
      width = maxDim;
    } else {
      width = Math.round((width * maxDim) / height);
      height = maxDim;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const rawBase64 = dataUrl.split(',')[1] || '';
    return {
      dataUrl,
      base64: rawBase64,
      mimeType: file.type || 'image/jpeg',
      name: file.name,
    };
  }
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const targetMime = file.type === 'image/png' && file.size < 900_000 ? 'image/png' : 'image/jpeg';
  const compressedUrl = canvas.toDataURL(targetMime, 0.86);
  const base64 = compressedUrl.split(',')[1] || '';
  return {
    dataUrl: compressedUrl,
    base64,
    mimeType: targetMime,
    name: file.name,
  };
}

export default function AiAssistantView({
  instruments,
  symbol,
  timeframe,
  customStrategy,
  onCustomStrategyChange,
  onSymbolChange,
  onTimeframeChange,
  onSignalCreated,
  onViewSignalOnChart,
  onOpenLiveChart,
  onShareToVip,
  onNotify,
}: AiAssistantViewProps) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [statusNotice, setStatusNotice] = useState('');

  // Gallery photo state
  const [attachedImage, setAttachedImage] = useState<AttachedImage | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Custom strategy workflow state
  const [strategyCaptureMode, setStrategyCaptureMode] = useState(false);
  const [editingStrategy, setEditingStrategy] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftRules, setDraftRules] = useState('');
  const [savingStrategy, setSavingStrategy] = useState(false);

  const handlePickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file (PNG, JPG, WEBP) from your gallery.');
      return;
    }
    setError('');
    try {
      const processed = await compressGalleryImage(file);
      setAttachedImage(processed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load gallery photo.');
    }
  };

  const handleStartStrategyFlow = () => {
    setError('');
    setStatusNotice('');
    setStrategyCaptureMode(true);
    setTurns((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        role: 'model',
        isStrategyStep: true,
        text: customStrategy
          ? `Aapki saved strategy "${customStrategy.name}" abhi ${customStrategy.appliedToChart ? 'Chart par APPLIED hai' : 'ready hai'}.\n\nAgar aap nayi strategy set karna chahte hain to apni strategy rules likh kar Send karein (maslan: Support & Resistance, EMA 20/50 crossover, RSI confirmation, SL/TP rules), ya upar card se Apply / Edit / Delete karein.`
          : 'Apni trading strategy batayein! Aap kis basis par trade karte hain?\n\nMaslan: Support & Resistance levels, EMA 20/50/200 crossover, RSI 14, Supply/Demand, Liquidity Sweep ya BOS/FVG, aur aapka Entry, SL aur TP rule kya hota hai?\n\nNeeche apni strategy likh kar Send karein — phir "Apply to Chart" par click karte hi Live Chart ka AI Analysis aapki strategy ke mutabiq trade dega.',
        timestamp: new Date().toISOString(),
      },
    ]);
  };

  const handleApplyStrategyToChart = async (overrideName?: string, overrideRules?: string) => {
    const rulesToSave = (overrideRules ?? customStrategy?.rules ?? '').trim();
    const nameToSave = (overrideName ?? customStrategy?.name ?? 'My Custom Strategy').trim();
    if (!rulesToSave) {
      setError('Strategy rules cannot be empty.');
      return;
    }
    setSavingStrategy(true);
    setError('');
    try {
      const res = await apiFetch<{ strategy: UserCustomStrategy }>('/api/ai/strategy', {
        method: 'PUT',
        body: JSON.stringify({
          name: nameToSave,
          rules: rulesToSave,
          appliedToChart: true,
        }),
      });
      onCustomStrategyChange(res.strategy);
      setEditingStrategy(false);
      const msg = `Strategy "${res.strategy.name}" Chart par apply ho gayi hai! Ab Live Chart par AI Analysis click karne par AI aapki strategy ke mutabiq analysis aur trade dega.`;
      setStatusNotice(msg);
      onNotify?.('Custom Strategy Applied', msg, 'success', `strategy-apply-${res.strategy.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply strategy to chart');
    } finally {
      setSavingStrategy(false);
    }
  };

  const handleDeleteStrategy = async () => {
    setSavingStrategy(true);
    setError('');
    try {
      await apiFetch('/api/ai/strategy', { method: 'DELETE' });
      onCustomStrategyChange(null);
      setEditingStrategy(false);
      setStrategyCaptureMode(false);
      setStatusNotice(
        'Custom strategy delete ho gayi hai. Ab AI Analysis dubara apne default institutional analysis ke mutabiq trade dega.'
      );
      setTurns((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'model',
          isStrategyStep: true,
          text: 'Custom strategy delete kar di gayi hai. Ab Live Chart par AI Analysis dubara apne default 15-methodology institutional analysis ke mutabiq trades dega.',
          timestamp: new Date().toISOString(),
        },
      ]);
      onNotify?.(
        'Custom Strategy Removed',
        'Ab AI dubara apne default analysis ke mutabiq trade dega.',
        'info',
        'strategy-deleted'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete strategy');
    } finally {
      setSavingStrategy(false);
    }
  };

  const sendMessage = async (promptText: string) => {
    const clean = promptText.trim();
    if ((!clean && !attachedImage) || loading) return;
    setError('');
    setStatusNotice('');

    if (strategyCaptureMode && clean && !attachedImage) {
      const userTurn: ChatTurn = {
        id: crypto.randomUUID(),
        role: 'user',
        text: clean,
        timestamp: new Date().toISOString(),
      };
      setTurns((prev) => [...prev, userTurn]);
      setInput('');
      setLoading(true);
      try {
        const res = await apiFetch<{ strategy: UserCustomStrategy; reply: string }>(
          '/api/ai/strategy/acknowledge',
          {
            method: 'POST',
            body: JSON.stringify({ rules: clean }),
          }
        );
        onCustomStrategyChange(res.strategy);
        setStrategyCaptureMode(false);
        const replyId = crypto.randomUUID();
        setTurns((prev) => [
          ...prev,
          {
            id: replyId,
            role: 'model',
            isStrategyStep: true,
            text: res.reply,
            timestamp: new Date().toISOString(),
          },
        ]);
        onNotify?.(
          `AH AI Strategy Saved · ${res.strategy.name}`,
          res.reply.slice(0, 140),
          'info',
          `ai-strategy-${replyId}`
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to save strategy');
      } finally {
        setLoading(false);
      }
      return;
    }

    const imageToSend = attachedImage;
    const effectiveText =
      clean ||
      `Analyze this uploaded chart photo for ${symbol} (${timeframe}) and tell me the trade setup (BUY / SELL / WAIT, Entry, SL, TP).`;

    const userTurn: ChatTurn = {
      id: crypto.randomUUID(),
      role: 'user',
      text: effectiveText,
      imageDataUrl: imageToSend?.dataUrl,
      timestamp: new Date().toISOString(),
    };
    setTurns((prev) => [...prev, userTurn]);
    setInput('');
    setAttachedImage(null);
    setLoading(true);

    try {
      const history = turns.slice(-8).map((t) => ({ role: t.role, text: t.text }));
      const res = await apiFetch<{
        reply: string;
        snapshot: TechnicalSnapshot;
        signal?: TradeSignal;
      }>('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: effectiveText,
          symbol,
          timeframe,
          history,
          ...(imageToSend
            ? {
                imageBase64: imageToSend.base64,
                imageMimeType: imageToSend.mimeType,
              }
            : {}),
        }),
      });

      const validSignal = res.signal && res.signal.id ? res.signal : undefined;
      if (validSignal) {
        onSignalCreated(validSignal);
        await syncSignalToFirestore(validSignal).catch(() => undefined);
      }

      const modelTurnId = crypto.randomUUID();
      const modelTurn: ChatTurn = {
        id: modelTurnId,
        role: 'model',
        text: res.reply,
        snapshot: res.snapshot,
        signal: validSignal,
        timestamp: new Date().toISOString(),
      };
      setTurns((prev) => [...prev, modelTurn]);
      const cleanSummary = res.reply.replace(/\s+/g, ' ').trim();
      onNotify?.(
        `AH AI Message · ${symbol} (${timeframe})`,
        cleanSummary.length > 150 ? `${cleanSummary.slice(0, 147)}...` : cleanSummary,
        validSignal ? 'success' : 'info',
        `ai-chat-${modelTurnId}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI assistant error');
    } finally {
      setLoading(false);
    }
  };

  const quickPrompts = [
    `Analyze ${symbol} ${timeframe} Price Action (BOS, CHoCH, FVG, Liquidity, Wyckoff) and plot Entry, SL, TP1/TP2/TP3 Risk/Reward on chart.`,
    `Aane wali High aur Medium impact Economic Events aur News (Islamabad PKT) aur unka ${symbol} par impact batao.`,
    `Upcoming news aur chart confluence ki base par ${symbol} (${timeframe}) ka trade signal aur Entry/SL/TP setup do.`,
    `AH TRADING app ke sab features (Candles + Line Chart, 11 Drawing Categories, Navigation Controls, Custom Strategy & Notifications) kaise kaam karte hain?`,
  ];

  return (
    <div className="flex flex-col h-[calc(100vh-6rem)] min-h-[560px] border border-[#302719] bg-[#0D0D0D] rounded-lg overflow-hidden">
      {/* Context Bar */}
      <div className="px-5 py-3 border-b border-[#302719] flex flex-wrap items-center justify-between gap-3 bg-[#050505]">
        <div>
          <h1 className="font-display text-base font-bold text-[#F5D76E]">AH AI Trading Assistant</h1>
          <p className="text-xs text-[#A6A6A6]">
            Live market feeds, upcoming PKT news &amp; event signals, gallery chart photo vision &amp; custom strategy
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleStartStrategyFlow}
            className={`h-8 px-3 rounded border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              customStrategy?.appliedToChart
                ? 'border-[#00D68F]/70 bg-[#0B1C16] text-[#00D68F] hover:border-[#00D68F]'
                : 'border-[#D4AF37]/70 bg-[#1A1710] text-[#F5D76E] hover:bg-[#D4AF37] hover:text-[#050505]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Trade According Your Strategy</span>
          </button>

          <select
            value={symbol}
            onChange={(e) => onSymbolChange(e.target.value)}
            className="h-8 px-3 rounded bg-[#111111] border border-[#302719] text-xs font-mono text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
          >
            {instruments.map((inst) => (
              <option key={inst.symbol} value={inst.symbol}>
                {inst.symbol} · {inst.category}
              </option>
            ))}
          </select>

          <select
            value={timeframe}
            onChange={(e) => onTimeframeChange(e.target.value as Timeframe)}
            className="h-8 px-3 rounded bg-[#111111] border border-[#302719] text-xs font-mono text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
          >
            {ALL_TIMEFRAMES.map((tf) => (
              <option key={tf} value={tf}>
                {tf}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Saved / Applied Custom Strategy Banner */}
      {customStrategy && (
        <div className="px-5 py-3 border-b border-[#302719] bg-[#111111] space-y-2.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                <span className="font-semibold text-[#F5D76E]">{customStrategy.name}</span>
                {customStrategy.appliedToChart ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#00D68F]/15 border border-[#00D68F]/40 text-[10px] font-bold text-[#00D68F]">
                    <CheckCircle2 className="w-3 h-3" />
                    APPLIED ON CHART (AI ANALYSIS ACTIVE)
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[10px] font-bold text-[#F5D76E]">
                    DRAFT SAVED — CLICK APPLY TO CHART
                  </span>
                )}
              </div>
              {!editingStrategy && (
                <p className="text-xs text-[#E5E5E5] whitespace-pre-wrap line-clamp-3">
                  {customStrategy.rules}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!customStrategy.appliedToChart && !editingStrategy && (
                <button
                  type="button"
                  disabled={savingStrategy}
                  onClick={() => void handleApplyStrategyToChart()}
                  className="h-8 px-3 rounded bg-[#00D68F] hover:bg-[#00F0A0] disabled:opacity-50 text-[#050505] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{savingStrategy ? 'Applying...' : 'Apply to Chart'}</span>
                </button>
              )}

              {customStrategy.appliedToChart && onOpenLiveChart && (
                <button
                  type="button"
                  onClick={onOpenLiveChart}
                  className="h-8 px-3 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <LineChart className="w-3.5 h-3.5" />
                  <span>Open Live Chart</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setDraftName(customStrategy.name);
                  setDraftRules(customStrategy.rules);
                  setEditingStrategy((v) => !v);
                }}
                className="h-8 px-2.5 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-xs text-[#F5F5F5] inline-flex items-center gap-1 cursor-pointer"
              >
                <Pencil className="w-3 h-3 text-[#D4AF37]" />
                <span>{editingStrategy ? 'Cancel' : 'Edit'}</span>
              </button>

              <button
                type="button"
                disabled={savingStrategy}
                onClick={() => void handleDeleteStrategy()}
                className="h-8 px-2.5 rounded border border-[#FF4D5A]/50 bg-[#1B0D10] hover:border-[#FF4D5A] disabled:opacity-50 text-xs text-[#FF4D5A] inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Delete Strategy</span>
              </button>
            </div>
          </div>

          {editingStrategy && (
            <div className="pt-2 border-t border-[#302719] space-y-2">
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="Strategy Name (e.g. Support + EMA 20/50)"
                className="w-full h-8 px-3 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
              />
              <textarea
                rows={3}
                value={draftRules}
                onChange={(e) => setDraftRules(e.target.value)}
                placeholder="Enter your exact entry, indicator, support/resistance, SL & TP rules..."
                className="w-full p-2.5 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={savingStrategy || !draftRules.trim()}
                  onClick={() => void handleApplyStrategyToChart(draftName, draftRules)}
                  className="h-8 px-3.5 rounded bg-[#00D68F] hover:bg-[#00F0A0] disabled:opacity-50 text-[#050505] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{savingStrategy ? 'Applying...' : 'Save & Apply to Chart'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {statusNotice && (
        <div className="mx-5 mt-3 px-3.5 py-2 rounded border border-[#00D68F]/50 bg-[#0B1C16] text-xs text-[#00D68F] flex items-center justify-between gap-2">
          <span>{statusNotice}</span>
          <button
            type="button"
            onClick={() => setStatusNotice('')}
            className="text-[#00D68F] hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Conversation Stream */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {turns.length === 0 ? (
          <div className="max-w-2xl mx-auto py-8 space-y-4">
            <div className="space-y-2">
              <h2 className="font-display text-base font-semibold text-[#F5D76E]">
                Ask AH TRADING AI about {symbol} ({timeframe})
              </h2>
              <p className="text-xs text-[#A6A6A6]">
                Aap Forex trading ke kisi bhi topic, app ke features, ya general sawal pooch sakte hain. Jab trade setup chahiye ho to setup/signal maangein ya gallery se chart ki photo upload karein — aur &ldquo;Trade According Your Strategy&rdquo; se apni strategy Live Chart par apply karein.
              </p>
            </div>
            <div className="space-y-2">
              {quickPrompts.map((p, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => sendMessage(p)}
                  className="w-full text-left px-4 py-3 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-xs text-[#F5F5F5] transition-colors cursor-pointer"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        ) : (
          turns.map((turn) => (
            <div key={turn.id} className="space-y-3">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded border border-[#302719] bg-[#050505] flex items-center justify-center shrink-0 mt-0.5">
                  {turn.role === 'user' ? (
                    <User className="w-4 h-4 text-[#A6A6A6]" />
                  ) : (
                    <Bot className="w-4 h-4 text-[#D4AF37]" />
                  )}
                </div>
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="text-xs font-mono text-[#A6A6A6]">
                    <span className={turn.role === 'model' ? 'text-[#F5D76E] font-semibold' : ''}>
                      {turn.role === 'user' ? 'Trader' : 'AH AI Assistant'}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>{new Date(turn.timestamp).toLocaleTimeString()}</span>
                    {turn.snapshot && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span>
                          {turn.snapshot.symbol} @ {turn.snapshot.price} ({turn.snapshot.source})
                        </span>
                      </>
                    )}
                  </div>
                  {turn.imageDataUrl && (
                    <div className="max-w-sm rounded border border-[#302719] overflow-hidden bg-[#050505]">
                      <img
                        src={turn.imageDataUrl}
                        alt="Uploaded chart screenshot"
                        className="w-full max-h-64 object-contain"
                      />
                    </div>
                  )}
                  <div className="text-xs text-[#F5F5F5] whitespace-pre-wrap leading-relaxed">
                    {turn.text}
                  </div>
                  {turn.isStrategyStep && customStrategy && !customStrategy.appliedToChart && (
                    <div className="pt-1 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={savingStrategy}
                        onClick={() => void handleApplyStrategyToChart()}
                        className="h-8 px-3.5 rounded bg-[#00D68F] hover:bg-[#00F0A0] text-[#050505] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{savingStrategy ? 'Applying...' : 'Apply to Chart'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={savingStrategy}
                        onClick={() => void handleDeleteStrategy()}
                        className="h-8 px-3 rounded border border-[#FF4D5A]/50 bg-[#1B0D10] text-[#FF4D5A] text-xs inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Strategy</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {turn.signal && (
                <div className="pl-11">
                  <SignalCard
                    signal={turn.signal}
                    onViewOnChart={onViewSignalOnChart}
                    onShareSignal={onShareToVip}
                  />
                </div>
              )}
            </div>
          ))
        )}

        {loading && (
          <div className="text-xs font-mono text-[#F5D76E] pl-11">
            {strategyCaptureMode
              ? 'Processing and structuring your custom trading strategy...'
              : `Analyzing ${symbol} (${timeframe}) market data${attachedImage ? ' & chart screenshot' : ''}...`}
          </div>
        )}

        {error && (
          <div className="p-3 rounded bg-[#FF4D5A]/10 border border-[#FF4D5A]/40 text-xs text-[#FF4D5A]">
            {error}
          </div>
        )}
      </div>

      {/* Strategy Capture Prompt Strip */}
      {strategyCaptureMode && (
        <div className="px-4 py-2 border-t border-[#D4AF37]/40 bg-[#1A1710] flex items-center justify-between gap-2 text-xs">
          <span className="text-[#F5D76E]">
            <strong>Strategy Mode:</strong> Apni strategy (Support/Resistance, EMA, RSI, SL/TP) neeche type karein aur Send karein.
          </span>
          <button
            type="button"
            onClick={() => setStrategyCaptureMode(false)}
            className="text-[#A6A6A6] hover:text-[#F5F5F5] text-[11px] font-mono cursor-pointer shrink-0"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Attached Gallery Photo Preview */}
      {attachedImage && (
        <div className="px-4 py-2 border-t border-[#302719] bg-[#0B0B0B] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={attachedImage.dataUrl}
              alt="Selected gallery preview"
              className="w-12 h-12 rounded object-cover border border-[#D4AF37]/60 shrink-0"
            />
            <div className="min-w-0">
              <div className="text-xs font-mono text-[#F5D76E] truncate">{attachedImage.name}</div>
              <div className="text-[10px] text-[#A6A6A6]">
                Photo ready — question likhein ya direct Send dabayein
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setAttachedImage(null)}
            title="Remove photo"
            className="p-1.5 rounded border border-[#302719] text-[#A6A6A6] hover:text-[#FF4D5A] hover:border-[#FF4D5A] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Input Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="p-3.5 border-t border-[#302719] bg-[#050505] flex gap-2"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={(e) => void handlePickPhoto(e)}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={loading || strategyCaptureMode}
          title="Gallery se chart photo upload karein"
          className="h-9 px-3 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] disabled:opacity-40 text-xs text-[#F5D76E] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <ImagePlus className="w-4 h-4" />
          <span className="hidden sm:inline">Photo</span>
        </button>

        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            strategyCaptureMode
              ? 'Apni trading strategy rules likhein (e.g. Support + EMA 20/50 crossover, SL swing low, TP 1:2)...'
              : attachedImage
              ? 'Is photo ke mutabiq kya poochna hai? (optional)...'
              : `Ask any Forex question, app feature detail, or request ${symbol} (${timeframe}) setup / upload photo...`
          }
          className="flex-1 h-9 px-3.5 rounded bg-[#111111] border border-[#302719] text-xs text-[#F5F5F5] placeholder:text-[#A6A6A6] focus:outline-none focus:border-[#D4AF37]"
        />
        <button
          type="submit"
          disabled={loading || (!input.trim() && !attachedImage)}
          className="h-9 px-4 rounded bg-[#D4AF37] hover:bg-[#F5D76E] disabled:opacity-40 text-[#050505] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
        >
          <Send className="w-3.5 h-3.5" />
          <span>Send</span>
        </button>
      </form>
    </div>
  );
}
