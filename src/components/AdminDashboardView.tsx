import React, { useCallback, useEffect, useState } from 'react';
import { Bot, CheckCircle2, KeyRound, Lock, Plus, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import type {
  AdminSettings,
  AuditLogEntry,
  TradeSignal,
  VipMember,
  VipMessage,
} from '../types/trading';
import { apiFetch, setSessionToken } from '../lib/api';

interface AdminOverview {
  settings: AdminSettings;
  members: VipMember[];
  signals: TradeSignal[];
  messages: VipMessage[];
  auditLogs: AuditLogEntry[];
  health: {
    uptimeSec: number;
    memoryMb: number;
    wsClients: number;
    geminiConfigured: boolean;
    exness: { configured: boolean; message: string };
    timestamp: string;
  };
}

interface AdminDashboardViewProps {
  isAdmin: boolean;
  onAdminAuthenticated: (session: { sub: string; role: 'TRADER' | 'ADMIN'; displayName: string }) => void;
}

export default function AdminDashboardView({ isAdmin, onAdminAuthenticated }: AdminDashboardViewProps) {
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [pinMsg, setPinMsg] = useState('');
  const [aiModel, setAiModel] = useState('gemini-4-hydrogen');
  const [aiThinkingLevel, setAiThinkingLevel] = useState<'LOW' | 'MEDIUM' | 'HIGH'>('HIGH');
  const [aiNotes, setAiNotes] = useState('');
  const [autoVip, setAutoVip] = useState(true);
  const [aiConfigMsg, setAiConfigMsg] = useState('');

  // Custom AI Engine state (Admin-only, hidden from regular traders)
  const [provName, setProvName] = useState('');
  const [provProtocol, setProvProtocol] = useState<'openai' | 'anthropic' | 'gemini'>('openai');
  const [provBaseUrl, setProvBaseUrl] = useState('');
  const [provModelId, setProvModelId] = useState('');
  const [provApiKey, setProvApiKey] = useState('');
  const [provActivate, setProvActivate] = useState(true);
  const [provMsg, setProvMsg] = useState('');
  const [provErr, setProvErr] = useState('');
  const [provSaving, setProvSaving] = useState(false);
  const [testingProviderId, setTestingProviderId] = useState<string | null>(null);

  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberEmail, setNewMemberEmail] = useState('');
  const [newMemberPlan, setNewMemberPlan] = useState<'MONTHLY_VIP' | 'QUARTERLY_VIP' | 'LIFETIME_VIP'>('MONTHLY_VIP');

  const loadOverview = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const data = await apiFetch<AdminOverview>('/api/admin/overview');
      setOverview(data);
      setAiModel(data.settings.aiModel);
      setAiThinkingLevel(data.settings.aiThinkingLevel);
      setAiNotes(data.settings.aiSystemNotes);
      setAutoVip(data.settings.autoVipOnJoin);
    } catch {
      // Handled via UI state
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin) loadOverview();
  }, [isAdmin, loadOverview]);

  const handleAdminAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError('');
    try {
      const res = await apiFetch<{
        token: string;
        session: { sub: string; role: 'TRADER' | 'ADMIN'; displayName: string };
      }>('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ passcode }),
      });
      setSessionToken(res.token);
      setPasscode('');
      onAdminAuthenticated(res.session);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Admin authentication failed');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLockConsole = async () => {
    try {
      const res = await apiFetch<{
        token: string;
        session: { sub: string; role: 'TRADER' | 'ADMIN'; displayName: string };
      }>('/api/admin/logout', { method: 'POST' });
      setSessionToken(res.token);
      setOverview(null);
      onAdminAuthenticated(res.session);
    } catch {
      // Ignore logout failure
    }
  };

  const handleUpdatePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinMsg('');
    try {
      await apiFetch('/api/admin/pin', {
        method: 'POST',
        body: JSON.stringify({ newPin }),
      });
      setPinMsg('Platform access PIN updated securely.');
      setNewPin('');
      loadOverview();
    } catch (err) {
      setPinMsg(err instanceof Error ? err.message : 'Failed to update PIN');
    }
  };

  const handleSaveAiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiConfigMsg('');
    await apiFetch('/api/admin/settings', {
      method: 'PATCH',
      body: JSON.stringify({
        aiModel,
        aiThinkingLevel,
        aiSystemNotes: aiNotes,
        autoVipOnJoin: autoVip,
      }),
    });
    setAiConfigMsg('AI & VIP configuration saved.');
    loadOverview();
  };

  const handleAddCustomProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    setProvMsg('');
    setProvErr('');
    setProvSaving(true);
    try {
      await apiFetch('/api/admin/ai-providers', {
        method: 'POST',
        body: JSON.stringify({
          name: provName.trim(),
          protocol: provProtocol,
          baseUrl: provBaseUrl.trim(),
          modelId: provModelId.trim(),
          apiKey: provApiKey.trim(),
          activate: provActivate,
        }),
      });
      setProvName('');
      setProvBaseUrl('');
      setProvModelId('');
      setProvApiKey('');
      setProvMsg('Custom AI engine saved securely on server (hidden from traders).');
      loadOverview();
    } catch (err) {
      setProvErr(err instanceof Error ? err.message : 'Failed to add custom AI engine');
    } finally {
      setProvSaving(false);
    }
  };

  const handleActivateProvider = async (providerId: string) => {
    setProvMsg('');
    setProvErr('');
    try {
      await apiFetch(`/api/admin/ai-providers/${encodeURIComponent(providerId)}/activate`, {
        method: 'POST',
      });
      setProvMsg(
        providerId === 'builtin-gemini'
          ? 'Switched active AI engine back to Built-in Gemini AI.'
          : 'Activated selected custom AI engine.'
      );
      loadOverview();
    } catch (err) {
      setProvErr(err instanceof Error ? err.message : 'Failed to activate AI engine');
    }
  };

  const handleDeleteProvider = async (providerId: string) => {
    setProvMsg('');
    setProvErr('');
    try {
      await apiFetch(`/api/admin/ai-providers/${encodeURIComponent(providerId)}`, {
        method: 'DELETE',
      });
      setProvMsg('Custom AI engine removed.');
      loadOverview();
    } catch (err) {
      setProvErr(err instanceof Error ? err.message : 'Failed to remove AI engine');
    }
  };

  const handleTestProvider = async (providerId: string, name: string) => {
    setProvMsg('');
    setProvErr('');
    setTestingProviderId(providerId);
    try {
      const res = await apiFetch<{ ok: boolean; effectiveProtocol: string; modelId: string; reply: string }>(
        `/api/admin/ai-providers/${encodeURIComponent(providerId)}/test`,
        { method: 'POST' }
      );
      setProvMsg(
        `Connection OK for "${name}" (${res.effectiveProtocol} · ${res.modelId}) — replied "${res.reply}".`
      );
    } catch (err) {
      setProvErr(err instanceof Error ? err.message : `Connection test failed for "${name}"`);
    } finally {
      setTestingProviderId(null);
    }
  };

  const handleMemberAction = async (id: string, patch: Partial<VipMember>) => {
    await apiFetch(`/api/admin/members/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    loadOverview();
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemberName.trim()) return;
    await apiFetch('/api/admin/members', {
      method: 'POST',
      body: JSON.stringify({
        displayName: newMemberName.trim(),
        email: newMemberEmail.trim() || undefined,
        plan: newMemberPlan,
      }),
    });
    setNewMemberName('');
    setNewMemberEmail('');
    loadOverview();
  };

  const handleDeleteMessage = async (id: string) => {
    await apiFetch(`/api/admin/vip/messages/${id}`, { method: 'DELETE' });
    loadOverview();
  };

  if (!isAdmin) {
    return (
      <div className="max-w-md mx-auto py-12">
        <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-7 space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#1A1710] border border-[#302719] flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-[#D4AF37]" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold text-[#F5D76E]">
                Admin Console Locked
              </h1>
              <p className="text-xs text-[#A6A6A6]">
                Authorized administrator access only. Enter server-verified Admin Passcode.
              </p>
            </div>
          </div>

          <form onSubmit={handleAdminAuth} className="space-y-4">
            <input
              type="password"
              required
              minLength={5}
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="Enter admin passcode..."
              className="w-full h-11 px-3.5 rounded-md bg-[#050505] border border-[#302719] text-sm text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
            />
            {authError && (
              <div className="p-2.5 rounded bg-[#FF4D5A]/10 border border-[#FF4D5A]/40 text-xs text-[#FF4D5A]">
                {authError}
              </div>
            )}
            <button
              type="submit"
              disabled={authLoading}
              className="w-full h-10 rounded-md bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-sm font-semibold cursor-pointer"
            >
              {authLoading ? 'Verifying...' : 'Unlock Admin Console'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const activeCustomEngine = overview?.settings.customProviders?.find((p) => p.active) || null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#302719] pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#F5D76E]">Admin Console</h1>
          <p className="text-xs text-[#A6A6A6]">
            PIN security, AI model &amp; custom engine routing, VIP moderation, and audit logs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadOverview}
            disabled={loading}
            className="h-9 px-3.5 rounded-md border border-[#302719] bg-[#0D0D0D] hover:border-[#D4AF37] text-xs text-[#F5F5F5] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#D4AF37] ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Console</span>
          </button>
          <button
            type="button"
            onClick={handleLockConsole}
            className="h-9 px-3.5 rounded-md border border-[#FF4D5A]/40 bg-[#FF4D5A]/10 hover:bg-[#FF4D5A]/20 text-xs text-[#FF4D5A] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Lock Console</span>
          </button>
        </div>
      </div>

      {overview && (
        <>
          {/* System Health & Market Monitoring */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 font-mono text-xs">
            <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-4">
              <div className="font-sans text-[#A6A6A6]">Server Uptime</div>
              <div className="mt-1 text-lg font-bold text-[#F5F5F5]">{overview.health.uptimeSec}s</div>
              <div className="text-[11px] text-[#A6A6A6]">RSS {overview.health.memoryMb} MB</div>
            </div>
            <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-4">
              <div className="font-sans text-[#A6A6A6]">WebSocket Clients</div>
              <div className="mt-1 text-lg font-bold text-[#F5D76E]">{overview.health.wsClients}</div>
              <div className="text-[11px] text-[#A6A6A6]">VIP Real-time Socket</div>
            </div>
            <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-4">
              <div className="font-sans text-[#A6A6A6]">Active AI Engine</div>
              <div
                className={`mt-1 text-lg font-bold ${
                  activeCustomEngine || overview.health.geminiConfigured ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                }`}
              >
                {activeCustomEngine
                  ? activeCustomEngine.name.toUpperCase()
                  : overview.health.geminiConfigured
                  ? 'GEMINI ACTIVE'
                  : 'KEY MISSING'}
              </div>
              <div className="text-[11px] text-[#A6A6A6]">
                {activeCustomEngine
                  ? `${activeCustomEngine.protocol} · ${activeCustomEngine.modelId}`
                  : overview.settings.aiModel}
              </div>
            </div>
            <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-4">
              <div className="font-sans text-[#A6A6A6]">Market Feed</div>
              <div className="mt-1 text-sm font-bold text-[#F5F5F5]">
                {overview.health.exness.configured ? 'Configured' : 'OANDA & Live Spot'}
              </div>
              <div className="text-[11px] text-[#A6A6A6] line-clamp-2">{overview.health.exness.message}</div>
            </div>
          </div>

          {/* PIN & AI Configuration */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form onSubmit={handleUpdatePin} className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-5 space-y-4">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#D4AF37]" />
                <h2 className="font-display text-base font-semibold text-[#F5D76E]">Platform Access PIN Configuration</h2>
              </div>
              <p className="text-xs text-[#A6A6A6]">
                Last configured: <span className="font-mono">{new Date(overview.settings.pinConfiguredAt).toLocaleString()}</span>
              </p>
              <div className="flex gap-2">
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="\d{4,12}"
                  required
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                  placeholder="New 4-12 digit PIN"
                  className="flex-1 h-10 px-3 rounded bg-[#050505] border border-[#302719] text-sm font-mono text-[#F5F5F5]"
                />
                <button
                  type="submit"
                  className="h-10 px-4 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-xs font-semibold text-[#050505] cursor-pointer"
                >
                  Rotate PIN
                </button>
              </div>
              {pinMsg && <div className="text-xs text-[#00D68F]">{pinMsg}</div>}
            </form>

            <form onSubmit={handleSaveAiConfig} className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-5 space-y-3">
              <h2 className="font-display text-base font-semibold text-[#F5D76E]">AI &amp; VIP Automation Config</h2>
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={aiModel}
                  onChange={(e) => setAiModel(e.target.value)}
                  className="h-9 px-3 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
                >
                  <option value="gemini-4-hydrogen">gemini-4-hydrogen</option>
                  <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite</option>
                  <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite</option>
                  <option value="gemini-4-neon">gemini-4-neon</option>
                  <option value="gemini-4-carbon">gemini-4-carbon</option>
                </select>
                <select
                  value={aiThinkingLevel}
                  onChange={(e) => setAiThinkingLevel(e.target.value as 'LOW' | 'MEDIUM' | 'HIGH')}
                  className="h-9 px-3 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
                >
                  <option value="HIGH">Thinking: HIGH</option>
                  <option value="MEDIUM">Thinking: MEDIUM</option>
                  <option value="LOW">Thinking: LOW</option>
                </select>
              </div>
              <input
                type="text"
                value={aiNotes}
                onChange={(e) => setAiNotes(e.target.value)}
                placeholder="Custom AI system directive..."
                className="w-full h-9 px-3 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5]"
              />
              <label className="flex items-center gap-2 text-xs text-[#F5F5F5] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoVip}
                  onChange={(e) => setAutoVip(e.target.checked)}
                  className="accent-[#D4AF37]"
                />
                <span>Auto-approve eligible users on Join VIP</span>
              </label>
              <div className="flex items-center gap-3">
                <button
                  type="submit"
                  className="h-9 px-4 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-xs font-semibold text-[#050505] cursor-pointer"
                >
                  Save Configuration
                </button>
                {aiConfigMsg && <span className="text-xs text-[#00D68F]">{aiConfigMsg}</span>}
              </div>
            </form>
          </div>

          {/* Custom AI Engine Manager (Admin Only — Hidden from Regular Traders) */}
          <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Bot className="w-4 h-4 text-[#D4AF37]" />
                <div>
                  <h2 className="font-display text-base font-semibold text-[#F5D76E]">
                    AI &amp; VIP Automation Config — Custom AI Engine Manager
                  </h2>
                  <p className="text-xs text-[#A6A6A6]">
                    Save external AI keys by name and switch engines anytime. Regular traders never see which AI model or key is active.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded border border-[#302719] bg-[#050505] font-mono text-[11px] text-[#F5D76E]">
                  Active: {activeCustomEngine ? `${activeCustomEngine.name} (${activeCustomEngine.modelId})` : `Built-in Gemini (${overview.settings.aiModel})`}
                </span>
                {activeCustomEngine && (
                  <button
                    type="button"
                    onClick={() => handleActivateProvider('builtin-gemini')}
                    className="h-8 px-3 rounded border border-[#D4AF37]/50 bg-[#1A1710] hover:bg-[#D4AF37] hover:text-[#050505] text-xs font-medium text-[#F5D76E] cursor-pointer"
                  >
                    Use Built-in Gemini
                  </button>
                )}
              </div>
            </div>

            <form onSubmit={handleAddCustomProvider} className="grid grid-cols-1 md:grid-cols-6 gap-2.5">
              <input
                type="text"
                required
                value={provName}
                onChange={(e) => setProvName(e.target.value)}
                placeholder="Engine Name (e.g. DeepSeek V3)"
                className="h-9 px-3 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5]"
              />
              <select
                value={provProtocol}
                onChange={(e) => setProvProtocol(e.target.value as 'openai' | 'anthropic' | 'gemini')}
                className="h-9 px-3 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
              >
                <option value="openai">OpenAI / DeepSeek / Groq</option>
                <option value="anthropic">Anthropic (Claude)</option>
                <option value="gemini">Google Gemini Key</option>
              </select>
              <input
                type="text"
                value={provBaseUrl}
                onChange={(e) => setProvBaseUrl(e.target.value)}
                placeholder={
                  provProtocol === 'anthropic'
                    ? 'Base URL (https://api.anthropic.com)'
                    : provProtocol === 'gemini'
                    ? 'Base URL (optional)'
                    : 'Base URL (https://api.openai.com/v1)'
                }
                className="h-9 px-3 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
              />
              <input
                type="text"
                required
                value={provModelId}
                onChange={(e) => {
                  const val = e.target.value;
                  setProvModelId(val);
                  if (!provBaseUrl.trim()) {
                    if (/^gemini/i.test(val.trim())) setProvProtocol('gemini');
                    else if (/^claude/i.test(val.trim())) setProvProtocol('anthropic');
                  }
                }}
                placeholder={
                  provProtocol === 'gemini'
                    ? 'Model ID (e.g. gemini-3.5-flash-lite)'
                    : provProtocol === 'anthropic'
                    ? 'Model ID (e.g. claude-sonnet-4-5)'
                    : 'Model ID (e.g. gpt-4o)'
                }
                className="h-9 px-3 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
              />
              <input
                type="password"
                required
                value={provApiKey}
                onChange={(e) => {
                  const val = e.target.value;
                  setProvApiKey(val);
                  const trimmed = val.trim();
                  if (/^(AIza|AQ\.Ab8)/i.test(trimmed) && !provBaseUrl.trim()) {
                    setProvProtocol('gemini');
                  } else if (/^sk-ant-/i.test(trimmed) && !provBaseUrl.trim()) {
                    setProvProtocol('anthropic');
                  } else if (/^sk-or-/i.test(trimmed)) {
                    setProvProtocol('openai');
                    if (!provBaseUrl.trim()) setProvBaseUrl('https://openrouter.ai/api/v1');
                  } else if (/^gsk_/i.test(trimmed)) {
                    setProvProtocol('openai');
                    if (!provBaseUrl.trim()) setProvBaseUrl('https://api.groq.com/openai/v1');
                  }
                }}
                placeholder="Paste Secret API Key..."
                className="h-9 px-3 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
              />
              <button
                type="submit"
                disabled={provSaving}
                className="h-9 px-3 rounded bg-[#D4AF37] hover:bg-[#F5D76E] disabled:opacity-50 text-xs font-semibold text-[#050505] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{provSaving ? 'Saving...' : 'Save AI Engine'}</span>
              </button>
            </form>

            <p className="text-[11px] text-[#A6A6A6]">
              For Google Gemini keys (<span className="font-mono text-[#F5D76E]">AIza...</span> or <span className="font-mono text-[#F5D76E]">AQ.Ab8...</span>): select <span className="text-[#F5F5F5]">Google Gemini Key</span>, leave Base URL blank, and use a supported model like <span className="font-mono text-[#F5D76E]">gemini-3.5-flash-lite</span> or <span className="font-mono text-[#F5D76E]">gemini-4-hydrogen</span> (billing required for <span className="font-mono">gemini-4-carbon</span>).
            </p>

            <label className="inline-flex items-center gap-2 text-xs text-[#A6A6A6] cursor-pointer">
              <input
                type="checkbox"
                checked={provActivate}
                onChange={(e) => setProvActivate(e.target.checked)}
                className="accent-[#D4AF37]"
              />
              <span>Activate immediately after saving</span>
            </label>

            {provMsg && <div className="text-xs text-[#00D68F]">{provMsg}</div>}
            {provErr && <div className="text-xs text-[#FF4D5A]">{provErr}</div>}

            {(overview.settings.customProviders?.length || 0) > 0 && (
              <div className="overflow-x-auto border-t border-[#302719] pt-3">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#302719] font-mono text-[#A6A6A6]">
                      <th className="py-2 px-3">Saved Engine</th>
                      <th className="py-2 px-3">Protocol</th>
                      <th className="py-2 px-3">Model ID</th>
                      <th className="py-2 px-3">API Key</th>
                      <th className="py-2 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#302719]/60">
                    {overview.settings.customProviders!.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2 px-3 font-medium text-[#F5F5F5]">
                          <div className="flex items-center gap-2">
                            <span>{p.name}</span>
                            {p.active && (
                              <span className="px-1.5 py-0.5 rounded bg-[#00D68F]/15 border border-[#00D68F]/40 text-[10px] font-mono text-[#00D68F] inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3" /> ACTIVE
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-3 font-mono text-[#A6A6A6]">{p.protocol}</td>
                        <td className="py-2 px-3 font-mono text-[#F5D76E]">{p.modelId}</td>
                        <td className="py-2 px-3 font-mono text-[#A6A6A6]">{p.keyMasked}</td>
                        <td className="py-2 px-3 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={testingProviderId === p.id}
                            onClick={() => handleTestProvider(p.id, p.name)}
                            className="px-2.5 py-1 rounded bg-[#1A1710] border border-[#302719] hover:border-[#D4AF37] text-[#F5F5F5] disabled:opacity-50 cursor-pointer"
                          >
                            {testingProviderId === p.id ? 'Testing...' : 'Test'}
                          </button>
                          {!p.active && (
                            <button
                              type="button"
                              onClick={() => handleActivateProvider(p.id)}
                              className="px-2.5 py-1 rounded bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#F5D76E] hover:bg-[#D4AF37] hover:text-[#050505] cursor-pointer"
                            >
                              Activate
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteProvider(p.id)}
                            className="px-2 py-1 rounded bg-[#FF4D5A]/15 border border-[#FF4D5A]/40 text-[#FF4D5A] hover:bg-[#FF4D5A]/30 cursor-pointer"
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* VIP Member & Subscription Management */}
          <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-[#F5D76E]">
                VIP Members &amp; Subscriptions ({overview.members.length})
              </h2>
              <form onSubmit={handleAddMember} className="flex flex-wrap gap-2">
                <input
                  type="text"
                  placeholder="Member name"
                  value={newMemberName}
                  onChange={(e) => setNewMemberName(e.target.value)}
                  className="h-8 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5]"
                />
                <input
                  type="email"
                  placeholder="Email (optional)"
                  value={newMemberEmail}
                  onChange={(e) => setNewMemberEmail(e.target.value)}
                  className="h-8 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5]"
                />
                <select
                  value={newMemberPlan}
                  onChange={(e) => setNewMemberPlan(e.target.value as typeof newMemberPlan)}
                  className="h-8 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5]"
                >
                  <option value="MONTHLY_VIP">Monthly</option>
                  <option value="QUARTERLY_VIP">Quarterly</option>
                  <option value="LIFETIME_VIP">Lifetime</option>
                </select>
                <button type="submit" className="h-8 px-3 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-xs text-[#050505] font-semibold cursor-pointer">
                  Add VIP
                </button>
              </form>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#302719] font-mono text-[#A6A6A6]">
                    <th className="py-2.5 px-3">Member</th>
                    <th className="py-2.5 px-3">Plan / Amount</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Expiration</th>
                    <th className="py-2.5 px-3 text-right">Moderation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#302719]/60">
                  {overview.members.map((m) => (
                    <tr key={m.id}>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-[#F5F5F5]">{m.displayName}</div>
                        <div className="font-mono text-[11px] text-[#A6A6A6]">{m.id}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[#F5F5F5]">
                        {m.plan} (${m.amountUsd})
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[#F5D76E]">{m.status.toUpperCase()}</td>
                      <td className="py-2.5 px-3 font-mono text-[#A6A6A6]">
                        {m.expiresAt ? new Date(m.expiresAt).toLocaleDateString() : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right space-x-1.5">
                        <button
                          type="button"
                          onClick={() => handleMemberAction(m.id, { status: 'active' })}
                          className="px-2 py-1 rounded bg-[#00D68F]/15 border border-[#00D68F]/40 text-[#00D68F] cursor-pointer"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMemberAction(m.id, { status: 'muted' })}
                          className="px-2 py-1 rounded bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#F5D76E] cursor-pointer"
                        >
                          Mute
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMemberAction(m.id, { status: 'blocked' })}
                          className="px-2 py-1 rounded bg-[#FF4D5A]/15 border border-[#FF4D5A]/40 text-[#FF4D5A] cursor-pointer"
                        >
                          Block
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Community Moderation & Audit Logs */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-5 space-y-3">
              <h2 className="font-display text-base font-semibold text-[#F5D76E]">
                VIP Message Moderation ({overview.messages.length})
              </h2>
              <div className="max-h-60 overflow-y-auto divide-y divide-[#302719]/60 text-xs">
                {overview.messages.length === 0 ? (
                  <div className="text-[#A6A6A6] py-4">No VIP messages recorded.</div>
                ) : (
                  overview.messages.map((msg) => (
                    <div key={msg.id} className="py-2.5 flex items-start justify-between gap-3">
                      <div>
                        <span className="font-semibold text-[#F5F5F5]">{msg.senderName}: </span>
                        <span className="text-[#A6A6A6]">{msg.text || `[${msg.mediaType}]`}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteMessage(msg.id)}
                        className="text-[#A6A6A6] hover:text-[#FF4D5A] shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-5 space-y-3">
              <h2 className="font-display text-base font-semibold text-[#F5D76E]">
                Audit Logs ({overview.auditLogs.length})
              </h2>
              <div className="max-h-60 overflow-y-auto divide-y divide-[#302719]/60 text-xs font-mono">
                {overview.auditLogs.length === 0 ? (
                  <div className="text-[#A6A6A6] py-4 font-sans">No audit events recorded yet.</div>
                ) : (
                  overview.auditLogs.map((log) => (
                    <div key={log.id} className="py-2">
                      <div className="text-[#D4AF37]">
                        {log.action} · {new Date(log.createdAt).toLocaleTimeString()}
                      </div>
                      <div className="text-[#A6A6A6] truncate">{log.details}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
