import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AdminSettings,
  AuditLogEntry,
  BacktestResult,
  ChartLayout,
  ChartTemplate,
  CustomAiProviderSummary,
  JournalEntry,
  PaperAccountState,
  PriceAlert,
  SentimentAlertRule,
  SentimentHistoryPoint,
  SentimentHistoryTimeframe,
  TradeSignal,
  UserCustomStrategy,
  VipMember,
  VipMessage,
} from '../src/types/trading.ts';
import { getExnessIntegrationStatus } from './marketData.ts';
import {
  generateRememberToken,
  getPinConfiguredAt,
  hashRememberToken,
  REMEMBER_TTL_MS,
} from './auth.ts';

// Authoritative server-side runtime state persisted to .data/store.json (never fabricated demo data).
// Real signals, journal entries, alerts, VIP messages, and layouts created by users
// are shared across traders and synchronized with Firebase Firestore when signed in.

const DATA_DIR = path.resolve(process.env.AH_DATA_DIR || path.resolve(process.cwd(), '.data'));
const STORE_PATH = path.join(DATA_DIR, 'store.json');

export interface CustomAiProviderRecord {
  id: string;
  name: string;
  protocol: 'openai' | 'anthropic' | 'gemini';
  baseUrl: string;
  modelId: string;
  apiKey: string;
  createdAt: string;
}

export interface TraderAccountRecord {
  traderId: string;
  accountKey: string;
  firebaseUid?: string;
  email?: string;
  displayName: string;
  createdAt: string;
  lastLoginAt: string;
}

export interface RememberTokenRecord {
  tokenHash: string;
  traderId: string;
  role: 'TRADER' | 'ADMIN';
  displayName: string;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string;
}

const tradeSignals: TradeSignal[] = [];
const journalEntries: JournalEntry[] = [];
const priceAlerts: PriceAlert[] = [];
const chartLayouts: ChartLayout[] = [];
const chartTemplates: ChartTemplate[] = [];
const vipMessages: VipMessage[] = [];
const vipMembers = new Map<string, VipMember>();
const traderAccounts = new Map<string, TraderAccountRecord>();
const rememberTokens = new Map<string, RememberTokenRecord>();
const auditLogs: AuditLogEntry[] = [];
const customAiProviders: CustomAiProviderRecord[] = [];
let activeCustomProviderId: string | null = null;
let userCustomStrategy: UserCustomStrategy | null = null;
const backtestHistory: BacktestResult[] = [];
let persistedPaperAccountState: PaperAccountState | null = null;
const sentimentHistoryStore = new Map<string, SentimentHistoryPoint[]>();
const sentimentAlerts: SentimentAlertRule[] = [];

let signalCounter = 1000;

const ALLOWED_GEMINI_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-4-neon',
  'gemini-4-carbon',
];

const adminSettings: AdminSettings = {
  aiModel: 'gemini-4-hydrogen',
  aiThinkingLevel: 'MEDIUM',
  aiSystemNotes: '',
  autoVipOnJoin: true,
  pinConfiguredAt: getPinConfiguredAt(),
  exnessConfigured: getExnessIntegrationStatus().configured,
  exnessStatusMessage: getExnessIntegrationStatus().message,
};

function maskSecretKey(raw: string): string {
  const clean = raw.trim();
  if (clean.length <= 8) return '••••••••';
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

function loadPersistedStore(): void {
  try {
    if (!fs.existsSync(STORE_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) as {
      signalCounter?: number;
      tradeSignals?: TradeSignal[];
      journalEntries?: JournalEntry[];
      priceAlerts?: PriceAlert[];
      chartLayouts?: ChartLayout[];
      chartTemplates?: ChartTemplate[];
      vipMessages?: VipMessage[];
      vipMembers?: Array<[string, VipMember]>;
      traderAccounts?: Array<[string, TraderAccountRecord]>;
      rememberTokens?: Array<[string, RememberTokenRecord]>;
      auditLogs?: AuditLogEntry[];
      customAiProviders?: CustomAiProviderRecord[];
      activeCustomProviderId?: string | null;
      userCustomStrategy?: UserCustomStrategy | null;
      backtestHistory?: BacktestResult[];
      paperAccountState?: PaperAccountState | null;
      sentimentHistory?: Array<[string, SentimentHistoryPoint[]]>;
      sentimentAlerts?: SentimentAlertRule[];
      adminSettings?: Partial<Pick<AdminSettings, 'aiModel' | 'aiThinkingLevel' | 'aiSystemNotes' | 'autoVipOnJoin'>>;
    };
    if (typeof raw.signalCounter === 'number' && raw.signalCounter >= 1000) {
      signalCounter = raw.signalCounter;
    }
    if (Array.isArray(raw.tradeSignals)) tradeSignals.push(...raw.tradeSignals.filter((s) => s && s.id));
    if (Array.isArray(raw.journalEntries)) journalEntries.push(...raw.journalEntries);
    if (Array.isArray(raw.priceAlerts)) priceAlerts.push(...raw.priceAlerts);
    if (Array.isArray(raw.chartLayouts)) chartLayouts.push(...raw.chartLayouts);
    if (Array.isArray(raw.chartTemplates)) chartTemplates.push(...raw.chartTemplates);
    if (Array.isArray(raw.vipMessages)) vipMessages.push(...raw.vipMessages);
    if (Array.isArray(raw.auditLogs)) auditLogs.push(...raw.auditLogs.slice(0, 250));
    if (Array.isArray(raw.customAiProviders)) {
      customAiProviders.push(...raw.customAiProviders.filter((p) => p && p.id && p.apiKey));
    }
    if (typeof raw.activeCustomProviderId === 'string' || raw.activeCustomProviderId === null) {
      activeCustomProviderId = raw.activeCustomProviderId;
    }
    if (raw.userCustomStrategy && typeof raw.userCustomStrategy.rules === 'string' && raw.userCustomStrategy.rules.trim()) {
      userCustomStrategy = raw.userCustomStrategy;
    }
    if (Array.isArray(raw.backtestHistory)) {
      backtestHistory.push(...raw.backtestHistory.slice(0, 25));
    }
    if (raw.paperAccountState && typeof raw.paperAccountState.availableBalanceUsd === 'number') {
      persistedPaperAccountState = raw.paperAccountState;
    }
    if (Array.isArray(raw.vipMembers)) {
      for (const [k, v] of raw.vipMembers) {
        if (k && v) vipMembers.set(k, v);
      }
    }
    if (Array.isArray(raw.traderAccounts)) {
      for (const [k, v] of raw.traderAccounts) {
        if (k && v && v.traderId) traderAccounts.set(k, v);
      }
    }
    if (Array.isArray(raw.rememberTokens)) {
      const nowMs = Date.now();
      for (const [k, v] of raw.rememberTokens) {
        if (k && v && v.tokenHash && v.traderId) {
          const expMs = Date.parse(v.expiresAt);
          if (Number.isFinite(expMs) && expMs > nowMs) {
            rememberTokens.set(k, v);
          }
        }
      }
    }
    if (Array.isArray(raw.sentimentHistory)) {
      for (const [k, list] of raw.sentimentHistory) {
        if (k && Array.isArray(list)) {
          sentimentHistoryStore.set(k, list.slice(-500));
        }
      }
    }
    if (Array.isArray(raw.sentimentAlerts)) {
      sentimentAlerts.push(...raw.sentimentAlerts.filter((a) => a && a.id && a.symbol).slice(0, 100));
    }
    if (raw.adminSettings) {
      if (raw.adminSettings.aiModel && ALLOWED_GEMINI_MODELS.includes(raw.adminSettings.aiModel)) {
        adminSettings.aiModel = raw.adminSettings.aiModel;
      }
      if (raw.adminSettings.aiThinkingLevel && ['LOW', 'MEDIUM', 'HIGH'].includes(raw.adminSettings.aiThinkingLevel)) {
        adminSettings.aiThinkingLevel = raw.adminSettings.aiThinkingLevel;
      }
      if (typeof raw.adminSettings.aiSystemNotes === 'string') {
        adminSettings.aiSystemNotes = raw.adminSettings.aiSystemNotes;
      }
      if (typeof raw.adminSettings.autoVipOnJoin === 'boolean') {
        adminSettings.autoVipOnJoin = raw.adminSettings.autoVipOnJoin;
      }
    }
  } catch {
    // Start cleanly if persisted store is unreadable
  }
}

function buildStorePayloadJson(): string {
  const nowMs = Date.now();
  for (const [hash, rec] of rememberTokens.entries()) {
    const expMs = Date.parse(rec.expiresAt);
    if (!Number.isFinite(expMs) || expMs <= nowMs) {
      rememberTokens.delete(hash);
    }
  }
  return JSON.stringify({
    signalCounter,
    tradeSignals: tradeSignals.slice(0, 250),
    journalEntries: journalEntries.slice(0, 500),
    priceAlerts: priceAlerts.slice(0, 200),
    chartLayouts: chartLayouts.slice(0, 100),
    chartTemplates: chartTemplates.slice(0, 50),
    vipMessages: vipMessages.slice(-300),
    vipMembers: Array.from(vipMembers.entries()),
    traderAccounts: Array.from(traderAccounts.entries()).slice(0, 1000),
    rememberTokens: Array.from(rememberTokens.entries()).slice(-500),
    auditLogs: auditLogs.slice(0, 250),
    customAiProviders: customAiProviders.slice(0, 25),
    activeCustomProviderId,
    userCustomStrategy,
    backtestHistory: backtestHistory.slice(0, 25),
    paperAccountState: persistedPaperAccountState,
    sentimentHistory: Array.from(sentimentHistoryStore.entries()).slice(0, 80).map(([k, list]) => [k, list.slice(-500)]),
    sentimentAlerts: sentimentAlerts.slice(0, 100),
    adminSettings: {
      aiModel: adminSettings.aiModel,
      aiThinkingLevel: adminSettings.aiThinkingLevel,
      aiSystemNotes: adminSettings.aiSystemNotes,
      autoVipOnJoin: adminSettings.autoVipOnJoin,
    },
  });
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;
let persistWriting = false;
let persistDirty = false;

async function writeStoreAtomically(): Promise<void> {
  if (persistWriting) {
    persistDirty = true;
    return;
  }
  persistWriting = true;
  try {
    do {
      persistDirty = false;
      await fs.promises.mkdir(DATA_DIR, { recursive: true });
      const tmpPath = `${STORE_PATH}.tmp`;
      await fs.promises.writeFile(tmpPath, buildStorePayloadJson(), 'utf8');
      await fs.promises.rename(tmpPath, STORE_PATH);
    } while (persistDirty);
  } catch {
    // Non-fatal persistence error
  } finally {
    persistWriting = false;
  }
}

export function flushStoreSync(): void {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, buildStorePayloadJson(), 'utf8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch {
    // Non-fatal persistence error on shutdown
  }
}

function schedulePersist(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void writeStoreAtomically();
  }, 400);
}

loadPersistedStore();

export function listCustomAiProviderSummaries(): CustomAiProviderSummary[] {
  return customAiProviders.map((p) => ({
    id: p.id,
    name: p.name,
    protocol: p.protocol,
    baseUrl: p.baseUrl,
    modelId: p.modelId,
    keyMasked: maskSecretKey(p.apiKey),
    active: activeCustomProviderId === p.id,
    createdAt: p.createdAt,
  }));
}

export function getActiveCustomAiProvider(): CustomAiProviderRecord | null {
  if (!activeCustomProviderId) return null;
  return customAiProviders.find((p) => p.id === activeCustomProviderId) || null;
}

export function getCustomAiProviderById(providerId: string): CustomAiProviderRecord | null {
  return customAiProviders.find((p) => p.id === providerId) || null;
}

export function addCustomAiProvider(input: {
  name: string;
  protocol: 'openai' | 'anthropic' | 'gemini';
  baseUrl: string;
  modelId: string;
  apiKey: string;
  activate?: boolean;
}): CustomAiProviderSummary {
  const created: CustomAiProviderRecord = {
    id: crypto.randomUUID(),
    name: input.name.trim().slice(0, 60),
    protocol: input.protocol,
    baseUrl: input.baseUrl.trim().slice(0, 240),
    modelId: input.modelId.trim().slice(0, 100),
    apiKey: input.apiKey.trim(),
    createdAt: new Date().toISOString(),
  };
  customAiProviders.unshift(created);
  if (input.activate !== false) {
    activeCustomProviderId = created.id;
  }
  schedulePersist();
  return {
    id: created.id,
    name: created.name,
    protocol: created.protocol,
    baseUrl: created.baseUrl,
    modelId: created.modelId,
    keyMasked: maskSecretKey(created.apiKey),
    active: activeCustomProviderId === created.id,
    createdAt: created.createdAt,
  };
}

export function setActiveCustomAiProvider(providerId: string | null): boolean {
  if (providerId === null || providerId === 'builtin-gemini') {
    activeCustomProviderId = null;
    schedulePersist();
    return true;
  }
  const found = customAiProviders.find((p) => p.id === providerId);
  if (!found) return false;
  activeCustomProviderId = found.id;
  schedulePersist();
  return true;
}

export function deleteCustomAiProvider(providerId: string): boolean {
  const idx = customAiProviders.findIndex((p) => p.id === providerId);
  if (idx === -1) return false;
  customAiProviders.splice(idx, 1);
  if (activeCustomProviderId === providerId) {
    activeCustomProviderId = null;
  }
  schedulePersist();
  return true;
}

export function getUserCustomStrategy(): UserCustomStrategy | null {
  return userCustomStrategy ? { ...userCustomStrategy } : null;
}

export function saveUserCustomStrategy(input: {
  name?: string;
  rules: string;
  appliedToChart?: boolean;
}): UserCustomStrategy {
  const cleanRules = input.rules.trim().slice(0, 2000);
  const cleanName = (input.name || 'My Custom Strategy').trim().slice(0, 80) || 'My Custom Strategy';
  const next: UserCustomStrategy = {
    id: crypto.randomUUID(),
    name: cleanName,
    rules: cleanRules,
    appliedToChart: input.appliedToChart !== false,
    updatedAt: new Date().toISOString(),
  };
  userCustomStrategy = next;
  schedulePersist();
  return { ...next };
}

export function deleteUserCustomStrategy(): boolean {
  const had = Boolean(userCustomStrategy);
  userCustomStrategy = null;
  schedulePersist();
  return had;
}

export function getAdminSettings(): AdminSettings {
  const exness = getExnessIntegrationStatus();
  adminSettings.pinConfiguredAt = getPinConfiguredAt();
  adminSettings.exnessConfigured = exness.configured;
  adminSettings.exnessStatusMessage = exness.message;
  return {
    ...adminSettings,
    activeCustomProviderId,
    customProviders: listCustomAiProviderSummaries(),
  };
}

export function updateAdminSettings(patch: Partial<Pick<AdminSettings, 'aiModel' | 'aiThinkingLevel' | 'aiSystemNotes' | 'autoVipOnJoin'>>): AdminSettings {
  if (patch.aiModel && ALLOWED_GEMINI_MODELS.includes(patch.aiModel)) {
    adminSettings.aiModel = patch.aiModel;
  }
  if (patch.aiThinkingLevel && ['LOW', 'MEDIUM', 'HIGH'].includes(patch.aiThinkingLevel)) {
    adminSettings.aiThinkingLevel = patch.aiThinkingLevel;
  }
  if (typeof patch.aiSystemNotes === 'string') {
    adminSettings.aiSystemNotes = patch.aiSystemNotes.slice(0, 600);
  }
  if (typeof patch.autoVipOnJoin === 'boolean') {
    adminSettings.autoVipOnJoin = patch.autoVipOnJoin;
  }
  schedulePersist();
  return getAdminSettings();
}

export function addAuditLog(actor: string, action: string, target: string, details: string): AuditLogEntry {
  const entry: AuditLogEntry = {
    id: crypto.randomUUID(),
    actor,
    action,
    target,
    details,
    createdAt: new Date().toISOString(),
  };
  auditLogs.unshift(entry);
  if (auditLogs.length > 250) auditLogs.pop();
  schedulePersist();
  return entry;
}

export function listAuditLogs(): AuditLogEntry[] {
  return [...auditLogs];
}

export function createSavedSignal(
  payload: Omit<TradeSignal, 'id' | 'tradeCode' | 'version' | 'createdAt' | 'updatedAt'>
): TradeSignal {
  signalCounter += 1;
  const now = new Date().toISOString();
  const signal: TradeSignal = {
    ...payload,
    id: crypto.randomUUID(),
    tradeCode: `AH-TRD-${signalCounter}`,
    version: 1,
    createdAt: now,
    updatedAt: now,
    saved: true,
  };
  tradeSignals.unshift(signal);
  schedulePersist();
  return signal;
}

export function listSignals(): TradeSignal[] {
  return [...tradeSignals];
}

export function getSignalById(id: string): TradeSignal | undefined {
  return tradeSignals.find((s) => s.id === id);
}

export function findActiveSignalForSetup(symbol: string, timeframe?: string): TradeSignal | undefined {
  const cleanSym = symbol.toUpperCase();
  return tradeSignals.find(
    (s) =>
      s.symbol === cleanSym &&
      (!timeframe || s.timeframe === timeframe) &&
      s.direction !== 'NO_TRADE' &&
      (s.status === 'ACTIVE' || s.status === 'TP1_HIT' || s.status === 'TP2_HIT')
  );
}

export function getLastSignalForSetup(symbol: string, timeframe?: string): TradeSignal | undefined {
  const cleanSym = symbol.toUpperCase();
  return tradeSignals.find((s) => s.symbol === cleanSym && (!timeframe || s.timeframe === timeframe));
}

export function updateSignal(id: string, patch: Partial<TradeSignal>): TradeSignal | null {
  const idx = tradeSignals.findIndex((s) => s.id === id);
  if (idx === -1) return null;
  const current = tradeSignals[idx];
  const next: TradeSignal = {
    ...current,
    ...patch,
    version: current.version + 1,
    updatedAt: new Date().toISOString(),
  };
  tradeSignals[idx] = next;
  schedulePersist();
  return next;
}

export function hasJournalForSignal(signalId: string): boolean {
  return journalEntries.some((j) => j.signalId === signalId);
}

export function findJournalBySignalId(signalId: string): JournalEntry | undefined {
  return journalEntries.find((j) => j.signalId === signalId);
}

export function listJournalEntries(): JournalEntry[] {
  return [...journalEntries];
}

export function addJournalEntry(entry: Omit<JournalEntry, 'id' | 'createdAt'>): JournalEntry {
  const item: JournalEntry = {
    ...entry,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
  journalEntries.unshift(item);
  schedulePersist();
  return item;
}

export function updateJournalEntry(id: string, patch: Partial<JournalEntry>): JournalEntry | null {
  const idx = journalEntries.findIndex((j) => j.id === id);
  if (idx === -1) return null;
  journalEntries[idx] = { ...journalEntries[idx], ...patch };
  schedulePersist();
  return journalEntries[idx];
}

export function deleteJournalEntry(id: string): boolean {
  const idx = journalEntries.findIndex((j) => j.id === id);
  if (idx === -1) return false;
  journalEntries.splice(idx, 1);
  schedulePersist();
  return true;
}

export function listPriceAlerts(): PriceAlert[] {
  return [...priceAlerts];
}

export function addPriceAlert(alert: Omit<PriceAlert, 'id' | 'status' | 'createdAt'>): PriceAlert {
  const item: PriceAlert = {
    ...alert,
    id: crypto.randomUUID(),
    status: 'ACTIVE',
    createdAt: new Date().toISOString(),
  };
  priceAlerts.unshift(item);
  schedulePersist();
  return item;
}

export function updatePriceAlert(id: string, patch: Partial<PriceAlert>): PriceAlert | null {
  const idx = priceAlerts.findIndex((a) => a.id === id);
  if (idx === -1) return null;
  priceAlerts[idx] = { ...priceAlerts[idx], ...patch };
  schedulePersist();
  return priceAlerts[idx];
}

export function deletePriceAlert(id: string): boolean {
  const idx = priceAlerts.findIndex((a) => a.id === id);
  if (idx === -1) return false;
  priceAlerts.splice(idx, 1);
  schedulePersist();
  return true;
}

export function listChartLayouts(): ChartLayout[] {
  return [...chartLayouts];
}

export function saveChartLayout(layout: Omit<ChartLayout, 'id' | 'updatedAt'>): ChartLayout {
  const existingIdx = chartLayouts.findIndex((l) => l.name.toLowerCase() === layout.name.toLowerCase());
  const now = new Date().toISOString();
  if (existingIdx !== -1) {
    chartLayouts[existingIdx] = { ...chartLayouts[existingIdx], ...layout, updatedAt: now };
    schedulePersist();
    return chartLayouts[existingIdx];
  }
  const created: ChartLayout = {
    ...layout,
    id: crypto.randomUUID(),
    updatedAt: now,
  };
  chartLayouts.unshift(created);
  schedulePersist();
  return created;
}

export function deleteChartLayout(id: string): boolean {
  const idx = chartLayouts.findIndex((l) => l.id === id);
  if (idx === -1) return false;
  chartLayouts.splice(idx, 1);
  schedulePersist();
  return true;
}

export function listChartTemplates(): ChartTemplate[] {
  return [...chartTemplates];
}

export function saveChartTemplate(tpl: Omit<ChartTemplate, 'id' | 'updatedAt'>): ChartTemplate {
  const existingIdx = chartTemplates.findIndex((t) => t.name.toLowerCase() === tpl.name.toLowerCase());
  const now = new Date().toISOString();
  if (existingIdx !== -1) {
    chartTemplates[existingIdx] = { ...chartTemplates[existingIdx], ...tpl, updatedAt: now };
    schedulePersist();
    return chartTemplates[existingIdx];
  }
  const created: ChartTemplate = {
    ...tpl,
    id: crypto.randomUUID(),
    updatedAt: now,
  };
  chartTemplates.unshift(created);
  schedulePersist();
  return created;
}

export function deleteChartTemplate(id: string): boolean {
  const idx = chartTemplates.findIndex((t) => t.id === id);
  if (idx === -1) return false;
  chartTemplates.splice(idx, 1);
  schedulePersist();
  return true;
}

export function getOrCreateVipMember(id: string, displayName: string, email?: string): VipMember {
  const existing = vipMembers.get(id);
  if (existing) {
    let changed = false;
    const cleanName = (displayName || '').trim();
    if (cleanName && cleanName !== 'AH Trader' && existing.displayName !== cleanName) {
      existing.displayName = cleanName;
      changed = true;
    } else if (!existing.displayName && cleanName) {
      existing.displayName = cleanName;
      changed = true;
    }
    if (email && !existing.email) {
      existing.email = email;
      changed = true;
    }
    // Check expiration
    if (existing.status === 'active' && existing.expiresAt && new Date(existing.expiresAt).getTime() < Date.now()) {
      existing.status = 'expired';
      changed = true;
    }
    if (changed) schedulePersist();
    return existing;
  }
  const created: VipMember = {
    id,
    displayName: (displayName || '').trim() || 'AH Trader',
    email,
    plan: 'FREE',
    status: 'none',
    amountUsd: 0,
    joinedAt: new Date().toISOString(),
  };
  vipMembers.set(id, created);
  schedulePersist();
  return created;
}

export function listVipMembers(): VipMember[] {
  return Array.from(vipMembers.values());
}

export function updateVipMember(id: string, patch: Partial<VipMember>): VipMember | null {
  const m = vipMembers.get(id);
  if (!m) return null;
  const updated = { ...m, ...patch };
  vipMembers.set(id, updated);
  schedulePersist();
  return updated;
}

export function removeVipMember(id: string): boolean {
  const ok = vipMembers.delete(id);
  if (ok) schedulePersist();
  return ok;
}

export function listVipMessages(): VipMessage[] {
  return [...vipMessages];
}

export function addVipMessage(msg: Omit<VipMessage, 'id' | 'pinned' | 'reactions' | 'createdAt'>): VipMessage {
  const item: VipMessage = {
    ...msg,
    id: crypto.randomUUID(),
    pinned: false,
    reactions: {},
    createdAt: new Date().toISOString(),
  };
  vipMessages.push(item);
  if (vipMessages.length > 300) vipMessages.shift();
  schedulePersist();
  return item;
}

export function toggleVipReaction(messageId: string, emoji: string, userId: string): VipMessage | null {
  const msg = vipMessages.find((m) => m.id === messageId);
  if (!msg) return null;
  const list = msg.reactions[emoji] || [];
  if (list.includes(userId)) {
    msg.reactions[emoji] = list.filter((u) => u !== userId);
    if (msg.reactions[emoji].length === 0) delete msg.reactions[emoji];
  } else {
    msg.reactions[emoji] = [...list, userId];
  }
  schedulePersist();
  return msg;
}

export function toggleVipPin(messageId: string): VipMessage | null {
  const msg = vipMessages.find((m) => m.id === messageId);
  if (!msg) return null;
  msg.pinned = !msg.pinned;
  schedulePersist();
  return msg;
}

export function deleteVipMessage(messageId: string): boolean {
  const idx = vipMessages.findIndex((m) => m.id === messageId);
  if (idx === -1) return false;
  vipMessages.splice(idx, 1);
  schedulePersist();
  return true;
}

export function listBacktestHistory(): BacktestResult[] {
  return [...backtestHistory];
}

export function getBacktestResultById(id: string): BacktestResult | undefined {
  return backtestHistory.find((b) => b.id === id);
}

export function saveBacktestResult(result: BacktestResult): BacktestResult {
  backtestHistory.unshift(result);
  if (backtestHistory.length > 25) backtestHistory.pop();
  schedulePersist();
  return result;
}

export function deleteBacktestResult(id: string): boolean {
  const idx = backtestHistory.findIndex((b) => b.id === id);
  if (idx === -1) return false;
  backtestHistory.splice(idx, 1);
  schedulePersist();
  return true;
}

export function getPersistedPaperState(): PaperAccountState | null {
  return persistedPaperAccountState;
}

export function savePersistedPaperState(state: PaperAccountState): void {
  persistedPaperAccountState = state;
  schedulePersist();
}

const SENTIMENT_WINDOW_MS: Record<SentimentHistoryTimeframe, number> = {
  '1H': 3600_000,
  '4H': 4 * 3600_000,
  '12H': 12 * 3600_000,
  '24H': 24 * 3600_000,
  '7D': 7 * 86400_000,
  '30D': 30 * 86400_000,
};

export function appendSentimentHistoryPoint(
  key: string,
  point: SentimentHistoryPoint,
  minIntervalMs = 5 * 60_000
): SentimentHistoryPoint[] {
  const existing = sentimentHistoryStore.get(key) || [];
  const last = existing[existing.length - 1];
  const pointMs = Date.parse(point.timestamp) || Date.now();
  const lastMs = last ? Date.parse(last.timestamp) : 0;

  if (!last || !Number.isFinite(lastMs) || pointMs - lastMs >= minIntervalMs) {
    existing.push(point);
    if (existing.length > 500) {
      existing.splice(0, existing.length - 500);
    }
    sentimentHistoryStore.set(key, existing);
    schedulePersist();
  } else {
    // Update the most recent bucket in-memory so score stays current without spamming disk
    existing[existing.length - 1] = point;
    sentimentHistoryStore.set(key, existing);
  }
  return [...existing];
}

export function getSentimentHistorySeries(
  key: string,
  timeframe: SentimentHistoryTimeframe = '24H'
): SentimentHistoryPoint[] {
  const list = sentimentHistoryStore.get(key) || [];
  if (list.length === 0) return [];
  const cutoff = Date.now() - (SENTIMENT_WINDOW_MS[timeframe] || 24 * 3600_000);
  const filtered = list.filter((pt) => {
    const ms = Date.parse(pt.timestamp);
    return Number.isFinite(ms) && ms >= cutoff;
  });
  return filtered.length > 0 ? filtered : list.slice(-24);
}

export function listSentimentAlerts(): SentimentAlertRule[] {
  return [...sentimentAlerts];
}

export function createSentimentAlert(
  input: Omit<SentimentAlertRule, 'id' | 'active' | 'createdAt'>
): SentimentAlertRule {
  const created: SentimentAlertRule = {
    ...input,
    id: crypto.randomUUID(),
    active: true,
    createdAt: new Date().toISOString(),
  };
  sentimentAlerts.unshift(created);
  if (sentimentAlerts.length > 100) sentimentAlerts.pop();
  schedulePersist();
  return created;
}

export function updateSentimentAlert(
  id: string,
  patch: Partial<SentimentAlertRule>
): SentimentAlertRule | null {
  const idx = sentimentAlerts.findIndex((a) => a.id === id);
  if (idx === -1) return null;
  sentimentAlerts[idx] = { ...sentimentAlerts[idx], ...patch };
  schedulePersist();
  return sentimentAlerts[idx];
}

export function deleteSentimentAlert(id: string): boolean {
  const idx = sentimentAlerts.findIndex((a) => a.id === id);
  if (idx === -1) return false;
  sentimentAlerts.splice(idx, 1);
  schedulePersist();
  return true;
}

const VIP_STATUS_RANK: Record<VipMember['status'], number> = {
  blocked: 5,
  active: 4,
  pending: 3,
  muted: 2,
  expired: 1,
  none: 0,
};

const VIP_PLAN_RANK: Record<VipMember['plan'], number> = {
  LIFETIME_VIP: 4,
  QUARTERLY_VIP: 3,
  MONTHLY_VIP: 2,
  FREE: 1,
};

function mergeHigherVipMembership(target: VipMember, source: VipMember): VipMember {
  // Normalize expiration on source first
  let srcStatus = source.status;
  if (srcStatus === 'active' && source.expiresAt && Date.parse(source.expiresAt) < Date.now()) {
    srcStatus = 'expired';
  }
  let tgtStatus = target.status;
  if (tgtStatus === 'active' && target.expiresAt && Date.parse(target.expiresAt) < Date.now()) {
    tgtStatus = 'expired';
  }

  const pickSourceStatus = VIP_STATUS_RANK[srcStatus] > VIP_STATUS_RANK[tgtStatus];
  const pickSourcePlan = VIP_PLAN_RANK[source.plan] > VIP_PLAN_RANK[target.plan];

  const merged: VipMember = {
    ...target,
    displayName:
      target.displayName && target.displayName !== 'AH Trader'
        ? target.displayName
        : source.displayName || target.displayName,
    email: target.email || source.email,
    status: pickSourceStatus ? srcStatus : tgtStatus,
    plan: pickSourcePlan || pickSourceStatus ? source.plan : target.plan,
    amountUsd: Math.max(target.amountUsd || 0, source.amountUsd || 0),
    paymentRef: target.paymentRef || source.paymentRef,
    expiresAt:
      (pickSourcePlan ? source.plan : target.plan) === 'LIFETIME_VIP'
        ? undefined
        : target.expiresAt && source.expiresAt
        ? Date.parse(source.expiresAt) > Date.parse(target.expiresAt)
          ? source.expiresAt
          : target.expiresAt
        : target.expiresAt || source.expiresAt,
  };
  return merged;
}

export function findVipMemberByIdentity(
  traderId: string,
  firebaseUid?: string,
  email?: string
): VipMember {
  const account = traderAccounts.get(traderId);
  const cleanUid = (firebaseUid || account?.firebaseUid || '').trim();
  const cleanEmail = (email || account?.email || '').trim().toLowerCase();
  const displayName = account?.displayName || 'AH Trader';

  let primary = getOrCreateVipMember(traderId, displayName, cleanEmail || undefined);

  const candidates: VipMember[] = [];
  if (cleanUid) {
    const byUid = vipMembers.get(cleanUid);
    if (byUid && byUid.id !== traderId) candidates.push(byUid);
    for (const acc of traderAccounts.values()) {
      if (acc.firebaseUid === cleanUid && acc.traderId !== traderId) {
        const m = vipMembers.get(acc.traderId);
        if (m) candidates.push(m);
      }
    }
  }
  if (cleanEmail) {
    for (const m of vipMembers.values()) {
      if (m.id !== traderId && m.email && m.email.trim().toLowerCase() === cleanEmail) {
        candidates.push(m);
      }
    }
  }

  let updated = primary;
  for (const cand of candidates) {
    updated = mergeHigherVipMembership(updated, cand);
  }
  if (JSON.stringify(updated) !== JSON.stringify(primary)) {
    vipMembers.set(traderId, updated);
    schedulePersist();
  }
  return updated;
}

export function resolveOrCreateTraderAccount(input: {
  accountKey?: string;
  firebaseUid?: string;
  email?: string;
  displayName?: string;
}): TraderAccountRecord {
  const nowIso = new Date().toISOString();
  const cleanKey = (input.accountKey || '').trim().replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 120);
  const cleanUid = (input.firebaseUid || '').trim().slice(0, 128);
  const cleanEmail = (input.email || '').trim().toLowerCase().slice(0, 160);
  const cleanName = (input.displayName || '').trim().slice(0, 80);

  let found: TraderAccountRecord | undefined;
  if (cleanUid) {
    for (const acc of traderAccounts.values()) {
      if (acc.firebaseUid === cleanUid) {
        found = acc;
        break;
      }
    }
  }
  if (!found && cleanKey) {
    for (const acc of traderAccounts.values()) {
      if (acc.accountKey === cleanKey) {
        found = acc;
        break;
      }
    }
  }
  if (!found && cleanEmail) {
    for (const acc of traderAccounts.values()) {
      if (acc.email && acc.email.toLowerCase() === cleanEmail) {
        found = acc;
        break;
      }
    }
  }

  if (found) {
    found.lastLoginAt = nowIso;
    if (cleanKey && (!found.accountKey || found.accountKey.startsWith('ip-'))) {
      found.accountKey = cleanKey;
    }
    if (cleanUid && !found.firebaseUid) found.firebaseUid = cleanUid;
    if (cleanEmail && !found.email) found.email = cleanEmail;
    if (cleanName && cleanName !== 'AH Trader') found.displayName = cleanName;
    findVipMemberByIdentity(found.traderId, found.firebaseUid, found.email);
    schedulePersist();
    return found;
  }

  const seed = cleanUid || cleanKey || cleanEmail || 'shared-terminal-device';
  const traderId = `trader-${crypto.createHash('sha256').update(seed).digest('hex').slice(0, 16)}`;
  const existingById = traderAccounts.get(traderId);
  if (existingById) {
    existingById.lastLoginAt = nowIso;
    if (cleanUid && !existingById.firebaseUid) existingById.firebaseUid = cleanUid;
    if (cleanEmail && !existingById.email) existingById.email = cleanEmail;
    if (cleanName && cleanName !== 'AH Trader') existingById.displayName = cleanName;
    findVipMemberByIdentity(existingById.traderId, existingById.firebaseUid, existingById.email);
    schedulePersist();
    return existingById;
  }

  const created: TraderAccountRecord = {
    traderId,
    accountKey: cleanKey || seed,
    firebaseUid: cleanUid || undefined,
    email: cleanEmail || undefined,
    displayName: cleanName || 'AH Trader',
    createdAt: nowIso,
    lastLoginAt: nowIso,
  };
  traderAccounts.set(traderId, created);
  findVipMemberByIdentity(traderId, created.firebaseUid, created.email);
  schedulePersist();
  return created;
}

export function issueRememberToken(input: {
  traderId: string;
  role: 'TRADER' | 'ADMIN';
  displayName: string;
  ttlMs?: number;
}): { rawToken: string; expiresAt: string } {
  const ttlMs = input.ttlMs ?? REMEMBER_TTL_MS;
  const rawToken = generateRememberToken();
  const tokenHash = hashRememberToken(rawToken);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();

  // Cap remember tokens per trader to 25 (prune oldest)
  const forTrader = Array.from(rememberTokens.values())
    .filter((t) => t.traderId === input.traderId)
    .sort((a, b) => Date.parse(a.lastUsedAt) - Date.parse(b.lastUsedAt));
  while (forTrader.length >= 25) {
    const oldest = forTrader.shift();
    if (oldest) rememberTokens.delete(oldest.tokenHash);
  }

  rememberTokens.set(tokenHash, {
    tokenHash,
    traderId: input.traderId,
    role: input.role,
    displayName: input.displayName || 'AH Trader',
    createdAt: nowIso,
    expiresAt,
    lastUsedAt: nowIso,
  });
  schedulePersist();
  return { rawToken, expiresAt };
}

export function verifyAndRotateRememberToken(rawToken: string): {
  traderId: string;
  role: 'TRADER' | 'ADMIN';
  displayName: string;
  newRawToken: string;
  expiresAt: string;
} | null {
  if (!rawToken || typeof rawToken !== 'string' || rawToken.length < 16) return null;
  const tokenHash = hashRememberToken(rawToken);
  const existing = rememberTokens.get(tokenHash);
  if (!existing) return null;
  const expMs = Date.parse(existing.expiresAt);
  if (!Number.isFinite(expMs) || expMs <= Date.now()) {
    rememberTokens.delete(tokenHash);
    schedulePersist();
    return null;
  }

  // Rotate token on restore for replay protection
  rememberTokens.delete(tokenHash);
  const rotated = issueRememberToken({
    traderId: existing.traderId,
    role: existing.role,
    displayName: existing.displayName,
  });

  const account = traderAccounts.get(existing.traderId);
  if (account) {
    account.lastLoginAt = new Date().toISOString();
    schedulePersist();
  }

  return {
    traderId: existing.traderId,
    role: existing.role,
    displayName: account?.displayName || existing.displayName,
    newRawToken: rotated.rawToken,
    expiresAt: rotated.expiresAt,
  };
}

export function revokeRememberToken(rawToken: string): boolean {
  if (!rawToken || typeof rawToken !== 'string') return false;
  const tokenHash = hashRememberToken(rawToken);
  const deleted = rememberTokens.delete(tokenHash);
  if (deleted) schedulePersist();
  return deleted;
}

export function revokeAllRememberTokensForTrader(traderId: string): number {
  let count = 0;
  for (const [hash, rec] of rememberTokens.entries()) {
    if (rec.traderId === traderId) {
      rememberTokens.delete(hash);
      count += 1;
    }
  }
  if (count > 0) schedulePersist();
  return count;
}

export function linkFirebaseToTrader(input: {
  traderId: string;
  firebaseUid: string;
  email?: string;
  displayName?: string;
}): VipMember {
  const cleanUid = input.firebaseUid.trim().slice(0, 128);
  const cleanEmail = input.email?.trim().toLowerCase().slice(0, 160);
  const cleanName = input.displayName?.trim().slice(0, 80);
  const nowIso = new Date().toISOString();

  let account = traderAccounts.get(input.traderId);
  if (!account) {
    account = {
      traderId: input.traderId,
      accountKey: cleanUid || input.traderId,
      firebaseUid: cleanUid,
      email: cleanEmail,
      displayName: cleanName || 'AH Trader',
      createdAt: nowIso,
      lastLoginAt: nowIso,
    };
    traderAccounts.set(input.traderId, account);
  } else {
    account.firebaseUid = cleanUid || account.firebaseUid;
    if (cleanEmail) account.email = cleanEmail;
    if (cleanName && cleanName !== 'AH Trader') account.displayName = cleanName;
    account.lastLoginAt = nowIso;
  }

  const mergedMember = findVipMemberByIdentity(input.traderId, cleanUid, cleanEmail);
  // Propagate active status back to any duplicate records sharing the same UID/email
  for (const acc of traderAccounts.values()) {
    if (acc.traderId !== input.traderId && acc.firebaseUid === cleanUid) {
      const m = vipMembers.get(acc.traderId);
      if (m) {
        vipMembers.set(acc.traderId, mergeHigherVipMembership(m, mergedMember));
      }
    }
  }
  schedulePersist();
  return mergedMember;
}
