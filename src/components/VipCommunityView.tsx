import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Paperclip,
  Pin,
  Reply,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { TradeSignal, VipMember, VipMessage } from '../types/trading';
import { apiFetch } from '../lib/api';
import SignalCard from './SignalCard';

interface VipCommunityViewProps {
  messages: VipMessage[];
  member: VipMember | null;
  onlineCount: number;
  wsConnected: boolean;
  isAdmin: boolean;
  signals: TradeSignal[];
  onSendMessage: (payload: {
    text: string;
    mediaUrl?: string;
    mediaType: 'none' | 'image' | 'video';
    replyToId?: string;
    replyPreview?: string;
  }) => void;
  onReact: (messageId: string, emoji: string) => void;
  onPin: (messageId: string) => void;
  onDelete: (messageId: string) => void;
  onMemberUpdated: (member: VipMember) => void;
  onViewSignalOnChart: (signal: TradeSignal) => void;
  onEvaluateSignal: (signalId: string) => Promise<void>;
}

const REACTIONS = ['👍', '🔥', '🎯', '✅'];

function renderTextWithLinks(text: string) {
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  const parts = text.split(urlRegex);
  return parts.map((part, idx) => {
    if (/^https?:\/\/[^\s]+$/.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#F5D76E] underline hover:text-[#FFD700] break-all"
        >
          {part}
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export default function VipCommunityView({
  messages,
  member,
  onlineCount,
  wsConnected,
  isAdmin,
  signals,
  onSendMessage,
  onReact,
  onPin,
  onDelete,
  onMemberUpdated,
  onViewSignalOnChart,
  onEvaluateSignal,
}: VipCommunityViewProps) {
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<VipMessage | null>(null);
  const [uploading, setUploading] = useState(false);
  const [pendingMedia, setPendingMedia] = useState<{ url: string; mediaType: 'image' | 'video' } | null>(null);
  const [joinOpen, setJoinOpen] = useState(false);
  const [plan, setPlan] = useState<'MONTHLY_VIP' | 'QUARTERLY_VIP' | 'LIFETIME_VIP'>('MONTHLY_VIP');
  const [displayName, setDisplayName] = useState(member?.displayName || 'AH Trader');
  const [paymentRef, setPaymentRef] = useState('');
  const [joinLoading, setJoinLoading] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'chat' | 'signals'>('chat');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pinnedMessages = useMemo(() => messages.filter((m) => m.pinned), [messages]);
  const validSignals = useMemo(
    () => signals.filter((s): s is TradeSignal => Boolean(s && s.id)),
    [signals]
  );
  const canPost = isAdmin || member?.status === 'active';

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await apiFetch<{ url: string; mediaType: 'image' | 'video' }>('/api/uploads', {
        method: 'POST',
        body: form,
      });
      setPendingMedia(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canPost) {
      setJoinOpen(true);
      return;
    }
    if (!text.trim() && !pendingMedia) return;
    onSendMessage({
      text: text.trim(),
      mediaUrl: pendingMedia?.url,
      mediaType: pendingMedia?.mediaType || 'none',
      replyToId: replyTo?.id,
      replyPreview: replyTo ? `${replyTo.senderName}: ${replyTo.text.slice(0, 70)}` : undefined,
    });
    setText('');
    setPendingMedia(null);
    setReplyTo(null);
  };

  const handleJoinVip = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ member: VipMember }>('/api/vip/join', {
        method: 'POST',
        body: JSON.stringify({
          plan,
          displayName: displayName.trim() || 'AH Trader',
          paymentRef: paymentRef.trim() || undefined,
        }),
      });
      onMemberUpdated(res.member);
      setJoinOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to join VIP');
    } finally {
      setJoinLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-[#F5D76E]">VIP Trades &amp; Community</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#A6A6A6]">
            <span className="inline-flex items-center gap-1.5 font-mono">
              <span className={`w-1.5 h-1.5 rounded-full ${wsConnected ? 'bg-[#00D68F]' : 'bg-[#FF4D5A]'}`} />
              <span>{wsConnected ? 'WebSocket Connected' : 'Reconnecting...'}</span>
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 font-mono">
              <Users className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>{onlineCount} online</span>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">
              VIP Status: <strong className="text-[#F5F5F5]">{isAdmin ? 'ADMIN' : (member?.status || 'none').toUpperCase()}</strong>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-md bg-[#050505] border border-[#302719]">
            <button
              type="button"
              onClick={() => setTab('chat')}
              className={`h-8 px-3 rounded text-xs font-medium cursor-pointer ${
                tab === 'chat' ? 'bg-[#D4AF37] text-[#050505] font-semibold' : 'text-[#A6A6A6] hover:text-[#F5D76E]'
              }`}
            >
              VIP Chat ({messages.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('signals')}
              className={`h-8 px-3 rounded text-xs font-medium cursor-pointer ${
                tab === 'signals' ? 'bg-[#D4AF37] text-[#050505] font-semibold' : 'text-[#A6A6A6] hover:text-[#F5D76E]'
              }`}
            >
              VIP Trade Setups ({validSignals.length})
            </button>
          </div>

          {member?.status !== 'active' && !isAdmin && (
            <button
              type="button"
              onClick={() => setJoinOpen(true)}
              className="h-9 px-4 rounded-md bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Join VIP
            </button>
          )}
        </div>
      </div>

      {/* Join VIP Modal */}
      {joinOpen && (
        <div className="border border-[#D4AF37] bg-[#0D0D0D] rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[#F5D76E]">Join AH TRADERS VIP</h2>
            <button
              type="button"
              onClick={() => setJoinOpen(false)}
              className="text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <form onSubmit={handleJoinVip} className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-[#A6A6A6] mb-1.5">Display Name</label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full h-10 px-3 rounded bg-[#050505] border border-[#302719] text-sm text-[#F5F5F5]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A6A6A6] mb-1.5">Membership Plan</label>
              <select
                value={plan}
                onChange={(e) => setPlan(e.target.value as typeof plan)}
                className="w-full h-10 px-3 rounded bg-[#050505] border border-[#302719] text-sm text-[#F5F5F5]"
              >
                <option value="MONTHLY_VIP">Monthly VIP ($99 / 30d)</option>
                <option value="QUARTERLY_VIP">Quarterly VIP ($249 / 90d)</option>
                <option value="LIFETIME_VIP">Lifetime VIP ($799)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#A6A6A6] mb-1.5">Payment Reference (Optional)</label>
              <input
                type="text"
                value={paymentRef}
                onChange={(e) => setPaymentRef(e.target.value)}
                placeholder="TX / Invoice ID"
                className="w-full h-10 px-3 rounded bg-[#050505] border border-[#302719] text-sm text-[#F5F5F5]"
              />
            </div>
            <div className="md:col-span-3 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setJoinOpen(false)}
                className="h-9 px-4 rounded border border-[#302719] text-xs text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={joinLoading}
                className="h-9 px-5 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-xs font-semibold text-[#050505] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{joinLoading ? 'Processing...' : 'Confirm Join VIP'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-md bg-[#FF4D5A]/10 border border-[#FF4D5A]/40 text-xs text-[#FF4D5A]">
          {error}
        </div>
      )}

      {tab === 'signals' ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {validSignals.length === 0 ? (
            <div className="xl:col-span-2 border border-[#302719] bg-[#0D0D0D] rounded-lg p-8 text-center text-sm text-[#A6A6A6]">
              No VIP trade setups published yet. Generate setups in AI Assistant or AI Analysis and click Share Trade.
            </div>
          ) : (
            validSignals.map((sig) => (
              <SignalCard
                key={sig.id}
                signal={sig}
                onViewOnChart={onViewSignalOnChart}
                onEvaluateSignal={onEvaluateSignal}
              />
            ))
          )}
        </div>
      ) : (
        <div className="flex flex-col h-[calc(100vh-14rem)] min-h-[460px] border border-[#302719] bg-[#0D0D0D] rounded-lg overflow-hidden">
          {pinnedMessages.length > 0 && (
            <div className="px-4 py-2.5 bg-[#1A1710] border-b border-[#302719] text-xs flex items-center gap-2 text-[#F5F5F5]">
              <Pin className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
              <span className="font-semibold text-[#F5D76E]">Pinned:</span>
              <span className="truncate">{pinnedMessages[pinnedMessages.length - 1].text}</span>
            </div>
          )}

          {/* Messages List */}
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {messages.length === 0 ? (
              <div className="text-center py-12 text-sm text-[#A6A6A6]">
                Real-time VIP Community channel is live. {canPost ? 'Send the first message below.' : 'Click Join VIP above to participate.'}
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`border border-[#302719] rounded-lg p-4 space-y-2 ${
                    msg.pinned ? 'bg-[#1A1710]' : 'bg-[#050505]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[#F5F5F5]">{msg.senderName}</span>
                      <span className="font-mono text-[11px] text-[#F5D76E]">{msg.senderRole}</span>
                      <span className="text-[#A6A6A6] font-mono">
                        {new Date(msg.createdAt).toLocaleTimeString()}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setReplyTo(msg)}
                        title="Reply"
                        className="p-1 text-[#A6A6A6] hover:text-[#F5D76E] cursor-pointer"
                      >
                        <Reply className="w-3.5 h-3.5" />
                      </button>
                      {isAdmin && (
                        <>
                          <button
                            type="button"
                            onClick={() => onPin(msg.id)}
                            title="Pin / Unpin"
                            className="p-1 text-[#A6A6A6] hover:text-[#D4AF37] cursor-pointer"
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDelete(msg.id)}
                            title="Delete"
                            className="p-1 text-[#A6A6A6] hover:text-[#FF4D5A] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {msg.replyPreview && (
                    <div className="px-3 py-1.5 rounded bg-[#0D0D0D] border border-[#302719] text-xs text-[#A6A6A6]">
                      Replying to {msg.replyPreview}
                    </div>
                  )}

                  {msg.text && (
                    <div className="text-sm text-[#F5F5F5] whitespace-pre-wrap leading-relaxed">
                      {renderTextWithLinks(msg.text)}
                    </div>
                  )}

                  {msg.mediaUrl && msg.mediaType === 'image' && (
                    <img
                      src={msg.mediaUrl}
                      alt="VIP shared media"
                      referrerPolicy="no-referrer"
                      className="max-h-72 rounded-md border border-[#302719] object-contain"
                    />
                  )}

                  {msg.mediaUrl && msg.mediaType === 'video' && (
                    <video
                      src={msg.mediaUrl}
                      controls
                      className="max-h-72 rounded-md border border-[#302719]"
                    />
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {REACTIONS.map((emoji) => {
                      const count = msg.reactions[emoji]?.length || 0;
                      return (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => onReact(msg.id, emoji)}
                          className={`h-7 px-2 rounded border text-xs font-mono cursor-pointer transition-colors ${
                            count > 0
                              ? 'border-[#D4AF37] bg-[#1A1710] text-[#F5D76E]'
                              : 'border-[#302719] bg-[#0D0D0D] text-[#A6A6A6] hover:text-[#F5F5F5]'
                          }`}
                        >
                          {emoji} {count > 0 ? count : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Composer */}
          <div className="border-t border-[#302719] bg-[#050505] p-4 space-y-2">
            {replyTo && (
              <div className="flex items-center justify-between px-3 py-1.5 rounded bg-[#0D0D0D] border border-[#302719] text-xs text-[#F5F5F5]">
                <span>Replying to {replyTo.senderName}</span>
                <button type="button" onClick={() => setReplyTo(null)} className="text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {pendingMedia && (
              <div className="flex items-center justify-between px-3 py-1.5 rounded bg-[#0D0D0D] border border-[#D4AF37] text-xs text-[#F5F5F5]">
                <span>Attached {pendingMedia.mediaType}: {pendingMedia.url}</span>
                <button type="button" onClick={() => setPendingMedia(null)} className="text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <form onSubmit={handleSubmit} className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={!canPost || uploading}
                onClick={() => fileInputRef.current?.click()}
                title="Attach photo or video"
                className="h-10 w-10 rounded-md border border-[#302719] bg-[#0D0D0D] hover:bg-[#1A1710] disabled:opacity-40 text-[#F5F5F5] flex items-center justify-center cursor-pointer"
              >
                <Paperclip className="w-4 h-4 text-[#D4AF37]" />
              </button>
              <input
                type="text"
                disabled={!canPost}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={
                  canPost
                    ? 'Message VIP Community (links auto-highlight in gold)...'
                    : 'Click Join VIP above to unlock messaging'
                }
                className="flex-1 h-10 px-3.5 rounded-md bg-[#0D0D0D] border border-[#302719] text-sm text-[#F5F5F5] disabled:opacity-50 focus:outline-none focus:border-[#D4AF37]"
              />
              <button
                type="submit"
                disabled={!canPost && !text.trim()}
                className="h-10 px-4 rounded-md bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{canPost ? 'Send' : 'Join VIP'}</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
