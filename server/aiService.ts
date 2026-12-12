import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { TechnicalSnapshot, Timeframe, TradeSignal } from '../src/types/trading.ts';
import { getEconomicCalendar, INSTRUMENTS } from './marketData.ts';
import {
  analyzeTechnicalSnapshot,
  checkSignalStructuralInvalidation,
  evaluateSignalWithManagement,
} from './taEngine.ts';
import {
  addAuditLog,
  findActiveSignalForSetup,
  getActiveCustomAiProvider,
  getAdminSettings,
  getLastSignalForSetup,
  getUserCustomStrategy,
  updateSignal,
} from './store.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function resolveThinkingLevel(level: 'LOW' | 'MEDIUM' | 'HIGH'): ThinkingLevel {
  if (level === 'LOW') return ThinkingLevel.LOW;
  if (level === 'MEDIUM') return ThinkingLevel.MEDIUM;
  return ThinkingLevel.HIGH;
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err || 'AI request failed');
  const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(raw);
  try {
    const parsed = JSON.parse(raw) as { error?: { code?: number; message?: string } };
    if (parsed?.error?.message) {
      const firstLine = parsed.error.message.split('\n')[0];
      return {
        status: parsed.error.code === 429 || isQuota ? 429 : 502,
        message: isQuota
          ? `AI rate/quota limit reached (${firstLine}). Please wait a moment or switch model in Admin Settings.`
          : firstLine,
      };
    }
  } catch {
    // Raw message is not JSON
  }
  return {
    status: isQuota ? 429 : 502,
    message: isQuota
      ? 'AI free-tier request limit reached. Please retry shortly.'
      : raw,
  };
}

const modelCooldownUntil = new Map<string, number>();

async function generateContentWithQuotaFallback(
  ai: GoogleGenAI,
  primaryModel: string,
  params: Omit<Parameters<GoogleGenAI['models']['generateContent']>[0], 'model'>
) {
  const now = Date.now();
  const allCandidates = Array.from(
    new Set([primaryModel || 'gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'])
  );
  const available = allCandidates.filter((m) => (modelCooldownUntil.get(m) || 0) <= now);
  const candidates = available.length > 0 ? available : allCandidates;

  let lastErr: unknown;
  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    try {
      return await ai.models.generateContent({
        ...params,
        model,
      });
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isQuotaOrOverload = /429|RESOURCE_EXHAUSTED|quota|503|UNAVAILABLE/i.test(msg);
      if (isQuotaOrOverload) {
        modelCooldownUntil.set(model, Date.now() + 5 * 60_000);
      }
      if (!isQuotaOrOverload || i === candidates.length - 1) {
        const formatted = formatGeminiError(err);
        const outErr = new Error(formatted.message) as Error & { statusCode?: number };
        outErr.statusCode = formatted.status;
        throw outErr;
      }
    }
  }
  const formatted = formatGeminiError(lastErr);
  const outErr = new Error(formatted.message) as Error & { statusCode?: number };
  outErr.statusCode = formatted.status;
  throw outErr;
}

function resolveEffectiveCustomProtocol(custom: {
  protocol: 'openai' | 'anthropic' | 'gemini';
  baseUrl: string;
  modelId: string;
  apiKey: string;
}): 'openai' | 'anthropic' | 'gemini' {
  const hasCustomBase = Boolean(custom.baseUrl?.trim());
  if (custom.protocol === 'openai' && !hasCustomBase) {
    if (/^gemini/i.test(custom.modelId) || /^(AIza|AQ\.Ab8)/i.test(custom.apiKey)) {
      return 'gemini';
    }
    if (/^claude/i.test(custom.modelId) || /^sk-ant-/i.test(custom.apiKey)) {
      return 'anthropic';
    }
  }
  return custom.protocol;
}

function extractCleanUpstreamMessage(rawMsg: string): string {
  try {
    const parsed = JSON.parse(rawMsg) as { error?: { message?: string } };
    if (parsed?.error?.message) {
      return parsed.error.message.split('\n')[0].trim();
    }
  } catch {
    // Not raw JSON
  }
  return rawMsg.split('\n')[0].trim();
}

async function callCustomProviderText(
  custom: {
    id: string;
    name: string;
    protocol: 'openai' | 'anthropic' | 'gemini';
    baseUrl: string;
    modelId: string;
    apiKey: string;
  },
  params: {
    systemInstruction: string;
    prompt: string;
    primaryModel: string;
    thinkingLevel: 'LOW' | 'MEDIUM' | 'HIGH';
    expectJson?: boolean;
    responseSchema?: Record<string, unknown>;
    imageBase64?: string;
    imageMimeType?: string;
  }
): Promise<string> {
  const hasImage = Boolean(params.imageBase64 && params.imageBase64.length > 20);
  const mime = params.imageMimeType || 'image/jpeg';
  const geminiContents = hasImage
    ? {
        parts: [
          {
            inlineData: {
              mimeType: mime,
              data: params.imageBase64!,
            },
          },
          { text: params.prompt },
        ],
      }
    : params.prompt;

  const effectiveProtocol = resolveEffectiveCustomProtocol(custom);

  try {
    if (effectiveProtocol === 'gemini') {
      const customAi = new GoogleGenAI({
        apiKey: custom.apiKey,
        httpOptions: {
          ...(custom.baseUrl ? { baseUrl: custom.baseUrl.replace(/\/+$/, '') } : {}),
          headers: { 'User-Agent': 'aistudio-build' },
        },
      });
      const targetModel = custom.modelId || params.primaryModel || 'gemini-4-hydrogen';
      const config: Record<string, unknown> = {
        systemInstruction: params.systemInstruction,
      };
      if (/^gemini-(3|4)/i.test(targetModel)) {
        config.thinkingConfig = { thinkingLevel: resolveThinkingLevel(params.thinkingLevel) };
      }
      if (params.expectJson) {
        config.responseMimeType = 'application/json';
        if (params.responseSchema) {
          config.responseSchema = params.responseSchema;
        }
      }
      try {
        const res = await customAi.models.generateContent({
          model: targetModel,
          contents: geminiContents,
          config,
        });
        return (res.text ?? '').trim();
      } catch (innerErr) {
        const innerMsg = innerErr instanceof Error ? innerErr.message : String(innerErr);
        if (/thinking/i.test(innerMsg) && config.thinkingConfig) {
          const fallbackConfig = { ...config };
          delete fallbackConfig.thinkingConfig;
          const res = await customAi.models.generateContent({
            model: targetModel,
            contents: geminiContents,
            config: fallbackConfig,
          });
          return (res.text ?? '').trim();
        }
        throw innerErr;
      }
    }

    if (effectiveProtocol === 'anthropic') {
      const root = (custom.baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '');
      const endpoint = root.endsWith('/v1') ? `${root}/messages` : `${root}/v1/messages`;
      const sysPrompt = params.expectJson
        ? `${params.systemInstruction}\n\nIMPORTANT: Output ONLY a single valid JSON object with no markdown fences.`
        : params.systemInstruction;
      const anthropicContent = hasImage
        ? [
            {
              type: 'image',
              source: { type: 'base64', media_type: mime, data: params.imageBase64 },
            },
            { type: 'text', text: params.prompt },
          ]
        : params.prompt;
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': custom.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: custom.modelId,
          max_tokens: 2048,
          system: sysPrompt,
          messages: [{ role: 'user', content: anthropicContent }],
        }),
        signal: AbortSignal.timeout(35_000),
      });
      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        throw new Error(`HTTP ${resp.status}: ${errBody.slice(0, 180)}`);
      }
      const data = (await resp.json()) as { content?: Array<{ type?: string; text?: string }> };
      const text = (data.content || [])
        .filter((b) => b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('\n')
        .trim();
      return text;
    }

    // OpenAI-compatible protocol (OpenAI, DeepSeek, Groq, OpenRouter, Together, xAI, etc.)
    const root = (custom.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const endpoint = root.endsWith('/chat/completions') ? root : `${root}/chat/completions`;
    const sysPrompt = params.expectJson
      ? `${params.systemInstruction}\n\nIMPORTANT: Return ONLY a valid JSON object matching the requested schema.`
      : params.systemInstruction;
    const openAiUserContent = hasImage
      ? [
          { type: 'text', text: params.prompt },
          { type: 'image_url', image_url: { url: `data:${mime};base64,${params.imageBase64}` } },
        ]
      : params.prompt;
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${custom.apiKey}`,
      },
      body: JSON.stringify({
        model: custom.modelId,
        temperature: 0.2,
        messages: [
          { role: 'system', content: sysPrompt },
          { role: 'user', content: openAiUserContent },
        ],
        ...(params.expectJson ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: AbortSignal.timeout(35_000),
    });
    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      throw new Error(`HTTP ${resp.status}: ${errBody.slice(0, 180)}`);
    }
    const data = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return (data.choices?.[0]?.message?.content ?? '').trim();
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const cleanMsg = extractCleanUpstreamMessage(rawMsg);
    addAuditLog('AH_AI_ENGINE', 'CUSTOM_AI_ERROR', custom.name, cleanMsg.slice(0, 220));
    const isQuota = /429|RESOURCE_EXHAUSTED|rate|quota/i.test(rawMsg);
    const isOverload = /503|UNAVAILABLE|high demand/i.test(rawMsg);
    const isAuth = /401|403|unauthorized|unauthenticated|permission_denied|invalid api key|api_key_invalid|api_key|incorrect api key/i.test(
      rawMsg
    );
    const isNotFound = /404|not_found|no longer available|model.*not/i.test(rawMsg);
    let status = 502;
    let userMsg = `Custom AI Provider Error (${custom.name}): ${cleanMsg}`;
    if (isQuota) {
      status = 429;
      userMsg =
        effectiveProtocol === 'gemini'
          ? `Quota/rate limit reached (429) on "${custom.modelId}" for "${custom.name}". Your API key works, but this model has 0/exhausted quota — try "gemini-3.5-flash-lite" or "gemini-4-hydrogen", or enable billing.`
          : `AI engine rate/quota limit reached (${custom.name}). Please try again in a moment.`;
    } else if (isOverload) {
      status = 503;
      userMsg = `Model "${custom.modelId}" on "${custom.name}" is temporarily experiencing high demand (503). Please retry shortly.`;
    } else if (isAuth) {
      status = 422;
      userMsg = `Authentication failed for "${custom.name}". Verify your API key, Model ID, and Protocol (select "Google Gemini Key" for AIza/AQ.Ab8 keys).`;
    } else if (isNotFound) {
      status = 400;
      userMsg = `Model ID "${custom.modelId}" was not found or is unavailable on "${custom.name}". ${cleanMsg}`;
    }
    const outErr = new Error(userMsg) as Error & { statusCode?: number };
    outErr.statusCode = status;
    throw outErr;
  }
}

export async function testCustomAiProvider(custom: {
  id: string;
  name: string;
  protocol: 'openai' | 'anthropic' | 'gemini';
  baseUrl: string;
  modelId: string;
  apiKey: string;
}): Promise<{ ok: true; effectiveProtocol: string; modelId: string; reply: string }> {
  const effectiveProtocol = resolveEffectiveCustomProtocol(custom);
  const reply = await callCustomProviderText(custom, {
    systemInstruction: 'Respond briefly.',
    prompt: 'Reply with OK',
    primaryModel: custom.modelId,
    thinkingLevel: 'LOW',
  });
  return {
    ok: true,
    effectiveProtocol,
    modelId: custom.modelId,
    reply: reply.slice(0, 80) || 'OK',
  };
}

function hasConfiguredAiBackend(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim() || getActiveCustomAiProvider());
}

function withAiTimeout<T>(promise: Promise<T>, timeoutMs = 18_000, label = 'AI provider'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error(`Provider Temporarily Unavailable — ${label} timed out after ${Math.round(timeoutMs / 1000)}s`) as Error & { statusCode?: number };
      err.statusCode = 504;
      reject(err);
    }, timeoutMs);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

async function invokeActiveAiText(params: {
  systemInstruction: string;
  prompt: string;
  primaryModel: string;
  thinkingLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  expectJson?: boolean;
  responseSchema?: Record<string, unknown>;
  imageBase64?: string;
  imageMimeType?: string;
}): Promise<string> {
  const hasImage = Boolean(params.imageBase64 && params.imageBase64.length > 20);
  const mime = params.imageMimeType || 'image/jpeg';
  const geminiContents = hasImage
    ? {
        parts: [
          {
            inlineData: {
              mimeType: mime,
              data: params.imageBase64!,
            },
          },
          { text: params.prompt },
        ],
      }
    : params.prompt;

  const custom = getActiveCustomAiProvider();
  if (!custom) {
    const ai = getGeminiClient();
    const config: Record<string, unknown> = {
      systemInstruction: params.systemInstruction,
      thinkingConfig: { thinkingLevel: resolveThinkingLevel(params.thinkingLevel) },
    };
    if (params.expectJson) {
      config.responseMimeType = 'application/json';
      if (params.responseSchema) {
        config.responseSchema = params.responseSchema;
      }
    }
    const response = await withAiTimeout(
      generateContentWithQuotaFallback(ai, params.primaryModel || 'gemini-4-hydrogen', {
        contents: geminiContents,
        config,
      }),
      18_000,
      'Gemini AI'
    );
    return (response.text ?? '').trim();
  }

  return withAiTimeout(callCustomProviderText(custom, params), 20_000, custom.name);
}

function validateAndNormalizeSignal(params: {
  parsed: Partial<{
    direction: 'LONG' | 'SHORT' | 'NO_TRADE';
    entry: number;
    stopLoss: number;
    tp1: number;
    tp2: number;
    tp3: number;
    riskReward: number;
    candleConfirmationType: string;
    higherTimeframeBias: string;
    entryTimeframe: string;
    reasonForEntry: string;
    reasonForStopLoss: string;
    analysisSummary: string;
    evidence: string[];
    invalidationCondition: string;
    selectedMethodology: string;
  }>;
  snapshot: TechnicalSnapshot;
  decimals: number;
  pipSize: number;
  customStrategyActive?: boolean;
}): Omit<TradeSignal, 'id' | 'tradeCode' | 'version' | 'createdAt' | 'updatedAt'> {
  const { parsed, snapshot, decimals, pipSize, customStrategyActive } = params;
  const toNum = (val: unknown, fallback: number, dec = decimals) => {
    const n = Number(val);
    return Number.isFinite(n) ? Number(n.toFixed(dec)) : Number(fallback.toFixed(dec));
  };

  let direction: 'LONG' | 'SHORT' | 'NO_TRADE' =
    parsed.direction === 'LONG' || parsed.direction === 'SHORT' ? parsed.direction : 'NO_TRADE';
  let entry = toNum(parsed.entry, snapshot.price);
  let stopLoss = toNum(parsed.stopLoss, snapshot.price);
  let tp1 = toNum(parsed.tp1, snapshot.price);
  let tp2 = toNum(parsed.tp2, snapshot.price);
  let tp3 = toNum(parsed.tp3, snapshot.price);
  let riskReward = toNum(parsed.riskReward, 0, 2);

  const atr = snapshot.atr14 || Math.max(pipSize * 15, snapshot.price * 0.003);
  const closed = snapshot.closedCandleConfirmation;
  const conf = snapshot.confluence;
  const structPlan = snapshot.masterStrategies?.structuralRRPlan;
  const minRRRequired = snapshot.timeframe === '1m' || snapshot.timeframe === '5m' ? 1.5 : 2.0;

  const strongMarketDataReject =
    !customStrategyActive &&
    snapshot.marketIntelligence?.available &&
    snapshot.marketIntelligence?.entryAssessment?.actionRecommendation === 'REJECT';

  // Enforce Confluence Engine safety for default mode: never force immediate market entry when closed-candle trigger is missing or Market Data strongly contradicts
  if (!customStrategyActive && conf && conf.decision === 'WAIT' && direction !== 'NO_TRADE') {
    if (strongMarketDataReject || (closed && (closed.slTooWide || !closed.isClosedConfirmed))) {
      direction = 'NO_TRADE';
    }
  }
  if (strongMarketDataReject && direction !== 'NO_TRADE') {
    direction = 'NO_TRADE';
  }

  let isStructuralPendingPlan = false;
  if (direction === 'NO_TRADE' && structPlan && !strongMarketDataReject) {
    direction = structPlan.direction;
    entry = structPlan.entry;
    stopLoss = structPlan.stopLoss;
    tp1 = structPlan.tp1;
    tp2 = structPlan.tp2;
    tp3 = structPlan.tp3;
    riskReward = structPlan.riskReward;
    isStructuralPendingPlan = true;
  }

  if (direction === 'LONG') {
    if (Math.abs(entry - snapshot.price) > atr * 5.0 || entry <= 0) {
      entry = snapshot.price;
    }
    if (!(stopLoss < entry && entry < tp1 && tp1 < tp2 && tp2 < tp3)) {
      stopLoss =
        closed && closed.suggestedBuySL < entry
          ? closed.suggestedBuySL
          : Number((entry - atr * 1.15).toFixed(decimals));
      const riskTmp = Math.max(entry - stopLoss, atr * 0.45);
      tp1 = Number((entry + riskTmp * 1.35).toFixed(decimals));
      tp2 = Number((entry + riskTmp * Math.max(2.1, minRRRequired)).toFixed(decimals));
      tp3 = Number((entry + riskTmp * Math.max(3.2, minRRRequired + 1.1)).toFixed(decimals));
    } else if (!isStructuralPendingPlan && closed && closed.suggestedBuySL < entry) {
      const aiRisk = Math.abs(entry - stopLoss);
      const precRisk = Math.abs(entry - closed.suggestedBuySL);
      if (aiRisk > atr * 1.85 && precRisk >= atr * 0.35 && precRisk < aiRisk) {
        stopLoss = closed.suggestedBuySL;
      }
    }
    const risk = Math.abs(entry - stopLoss);
    riskReward = risk > 0 ? Number((Math.abs(tp2 - entry) / risk).toFixed(2)) : 0;
    if (risk > 0 && riskReward < minRRRequired) {
      tp2 = Number((entry + risk * minRRRequired).toFixed(decimals));
      tp3 = Number(Math.max(tp3, entry + risk * (minRRRequired + 1.0)).toFixed(decimals));
      riskReward = Number((Math.abs(tp2 - entry) / risk).toFixed(2));
    }
  } else if (direction === 'SHORT') {
    if (Math.abs(entry - snapshot.price) > atr * 5.0 || entry <= 0) {
      entry = snapshot.price;
    }
    if (!(stopLoss > entry && entry > tp1 && tp1 > tp2 && tp2 > tp3)) {
      stopLoss =
        closed && closed.suggestedSellSL > entry
          ? closed.suggestedSellSL
          : Number((entry + atr * 1.15).toFixed(decimals));
      const riskTmp = Math.max(stopLoss - entry, atr * 0.45);
      tp1 = Number((entry - riskTmp * 1.35).toFixed(decimals));
      tp2 = Number((entry - riskTmp * Math.max(2.1, minRRRequired)).toFixed(decimals));
      tp3 = Number((entry - riskTmp * Math.max(3.2, minRRRequired + 1.1)).toFixed(decimals));
    } else if (!isStructuralPendingPlan && closed && closed.suggestedSellSL > entry) {
      const aiRisk = Math.abs(stopLoss - entry);
      const precRisk = Math.abs(closed.suggestedSellSL - entry);
      if (aiRisk > atr * 1.85 && precRisk >= atr * 0.35 && precRisk < aiRisk) {
        stopLoss = closed.suggestedSellSL;
      }
    }
    const risk = Math.abs(stopLoss - entry);
    riskReward = risk > 0 ? Number((Math.abs(entry - tp2) / risk).toFixed(2)) : 0;
    if (risk > 0 && riskReward < minRRRequired) {
      tp2 = Number((entry - risk * minRRRequired).toFixed(decimals));
      tp3 = Number(Math.min(tp3, entry - risk * (minRRRequired + 1.0)).toFixed(decimals));
      riskReward = Number((Math.abs(entry - tp2) / risk).toFixed(2));
    }
  } else {
    direction = 'NO_TRADE';
    entry = snapshot.price;
    stopLoss = snapshot.price;
    tp1 = snapshot.price;
    tp2 = snapshot.price;
    tp3 = snapshot.price;
    riskReward = 0;
  }

  const slDistance = Math.abs(entry - stopLoss);
  const slTooWideForEntry = direction !== 'NO_TRADE' && slDistance > atr * 2.5;

  const isDirectionConfirmedByClosedCandle = Boolean(
    !isStructuralPendingPlan &&
      closed &&
      closed.isClosedConfirmed &&
      ((direction === 'LONG' && closed.confirmationDirection === 'BULLISH') ||
        (direction === 'SHORT' && closed.confirmationDirection === 'BEARISH'))
  );

  let confirmationStatus: TradeSignal['confirmationStatus'] = 'NO_TRADE';
  if (direction === 'LONG' || direction === 'SHORT') {
    if (isDirectionConfirmedByClosedCandle && !slTooWideForEntry && riskReward >= 1.4 && Math.abs(entry - snapshot.price) <= atr * 0.9) {
      confirmationStatus = direction === 'LONG' ? 'CONFIRMED BUY' : 'CONFIRMED SELL';
    } else {
      confirmationStatus = 'WAITING FOR CANDLE CLOSE';
    }
  }

  const slDistanceText =
    direction === 'NO_TRADE'
      ? '0'
      : pipSize < 0.01
      ? `${(slDistance / pipSize).toFixed(1)} pips`
      : `${slDistance.toFixed(decimals)} pts`;

  const entryCandleTime = closed?.entryCandleTimePKT || snapshot.timestamp;
  const candleClosingPrice = closed?.candleClosingPrice ?? snapshot.price;
  const candleConfirmationType = isStructuralPendingPlan && structPlan
    ? structPlan.zoneType === 'RESISTANCE_SELL'
      ? 'Pending Limit R:R @ Overhead Resistance (Sell)'
      : 'Pending Limit R:R @ Key Support (Buy)'
    : parsed.candleConfirmationType ||
      closed?.confirmationType ||
      'Waiting for Closed Candle Confirmation';

  const shortBias = (s?: string) => (s ? s.split(' ')[0] : 'N/A');
  const higherTimeframeBias =
    parsed.higherTimeframeBias ||
    `15m ${shortBias(snapshot.mtfAlignment.tf15m)} | 1H ${shortBias(snapshot.mtfAlignment.tf1h)} | 4H ${shortBias(snapshot.mtfAlignment.tf4h)} | 1D ${shortBias(snapshot.mtfAlignment.tf1d)}`;

  const entryTimeframe =
    parsed.entryTimeframe ||
    `${snapshot.timeframe} (${closed?.precisionTimeframe || '5m'} precision)`;

  const reasonForEntry = isStructuralPendingPlan && structPlan
    ? structPlan.reason
    : parsed.reasonForEntry ||
      parsed.analysisSummary ||
      `Closed-candle ${candleConfirmationType} aligned with ${snapshot.structure.trend} structure.`;

  const reasonForStopLoss = isStructuralPendingPlan
    ? direction === 'SHORT'
      ? `Placed above overhead structural resistance (${stopLoss}) to protect against stop-hunts while maintaining 1:${riskReward} R:R.`
      : `Placed below structural support/demand (${stopLoss}) with ATR buffer while maintaining 1:${riskReward} R:R.`
    : parsed.reasonForStopLoss ||
      (direction === 'LONG'
        ? closed?.invalidationReasonBuy || 'Below confirmed entry candle low + ATR/spread buffer.'
        : direction === 'SHORT'
        ? closed?.invalidationReasonSell || 'Above confirmed entry candle high + ATR/spread buffer.'
        : 'No active trade risk.');

  const baseSummary = isStructuralPendingPlan && structPlan
    ? `${parsed.analysisSummary && !/NO_TRADE/i.test(parsed.analysisSummary) ? `${parsed.analysisSummary} · ` : ''}${structPlan.reason}`
    : parsed.analysisSummary || 'Analysis completed from verified market structure.';
  const finalSummary =
    confirmationStatus === 'WAITING FOR CANDLE CLOSE'
      ? `[${isStructuralPendingPlan ? 'PENDING LIMIT R:R ZONE' : 'WAITING FOR CANDLE CLOSE'} · Next close ${closed?.formingBarClosesAtPKT || 'PKT'}] ${baseSummary}`
      : baseSummary;

  const minTargetRR = snapshot.smcPlaybook?.timeframePlaybook.minRR ?? minRRRequired;
  const tpPlanText =
    snapshot.smcPlaybook?.oteZone?.inOteBand
      ? 'TP1: Book 50% at Leg End (>=1R) & Move SL to BE | TP2: 1.27 Ext | TP3: 1.62 Ext'
      : `TP1: Book 50% at >=1R & Move SL to Entry (BE) | TP2: Target 1:${minTargetRR}+ Liquidity | TP3: Final Liquidity Runner`;

  return {
    symbol: snapshot.symbol,
    direction,
    timeframe: snapshot.timeframe,
    entry,
    stopLoss,
    tp1,
    tp2,
    tp3,
    riskReward,
    status: direction === 'NO_TRADE' ? 'CLOSED' : 'ACTIVE',
    analysisSummary: finalSummary,
    evidence:
      isStructuralPendingPlan && structPlan
        ? [
            ...(Array.isArray(parsed.evidence) ? parsed.evidence : []),
            `Structural ${structPlan.zoneType === 'RESISTANCE_SELL' ? 'Resistance' : 'Support'} Limit Entry: ${entry} | SL: ${stopLoss} | TP2: ${tp2} (1:${riskReward} R:R)`,
          ]
        : Array.isArray(parsed.evidence)
        ? parsed.evidence
        : [],
    invalidationCondition: parsed.invalidationCondition || reasonForStopLoss,
    dataSource: snapshot.source,
    marketTimestamp: snapshot.timestamp,
    confirmationStatus,
    entryCandleTime,
    candleClosingPrice,
    candleConfirmationType,
    slDistanceText,
    entryTimeframe,
    higherTimeframeBias,
    reasonForEntry,
    reasonForStopLoss,
    confidenceScore: conf?.confidenceScore ?? snapshot.structure.confidenceScore ?? (direction === 'NO_TRADE' ? 40 : 72),
    breakerBlocks: snapshot.structure.breakerBlocks || [],
    mitigationBlocks: snapshot.structure.mitigationBlocks || [],
    ifvgZones: snapshot.structure.ifvgZones || [],
    selectedMethodology:
      isStructuralPendingPlan
        ? `Master Multi-Strategy · Pending ${structPlan?.zoneType === 'RESISTANCE_SELL' ? 'Overhead Resistance' : 'Key Support'} R:R Plan`
        : parsed.selectedMethodology || conf?.selectedMethodology || 'Master Multi-Strategy + 3-Layer SMC Confluence',
    conflictingFactors: Array.from(
      new Set([
        ...(conf?.conflictingFactors || []),
        ...(snapshot.sentimentAnalysis?.contradictsTechnical && snapshot.sentimentAnalysis.warningReasons?.[0]
          ? [`Sentiment Conflict: ${snapshot.sentimentAnalysis.warningReasons[0]}`]
          : []),
      ])
    ).slice(0, 6),
    detectedConcepts: conf?.detectedConcepts || [],
    detectedPatterns: snapshot.structure.detectedPatterns || [],
    management: {
      effectiveStopLoss: stopLoss,
      breakEvenActive: false,
      trailingStopEnabled: false,
      partialProfitPlan: tpPlanText,
      managementNote:
        confirmationStatus === 'WAITING FOR CANDLE CLOSE'
          ? `Awaiting ${snapshot.timeframe} candle close (${closed?.formingBarClosesAtPKT || 'Islamabad PKT'}) before execution.`
          : `Confirmed on closed candle. Move SL to Break-Even after +1R / TP1 (${snapshot.smcPlaybook?.timeframePlaybook.timeStopRule || 'monitor liquidity'}).`,
    },
  };
}

function safeParseJsonObject(rawText: string): Record<string, unknown> {
  const cleanedJson = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const jsonStart = cleanedJson.indexOf('{');
  const jsonEnd = cleanedJson.lastIndexOf('}');
  const jsonSlice =
    jsonStart !== -1 && jsonEnd > jsonStart ? cleanedJson.slice(jsonStart, jsonEnd + 1) : '{}';
  try {
    return JSON.parse(jsonSlice) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function buildInstitutionalSnapshotPrompt(snapshot: TechnicalSnapshot, instName: string): string {
  const dr = snapshot.structure.dealingRange;
  const cc = snapshot.closedCandleConfirmation;
  const m = snapshot.methodologies;
  const c = snapshot.confluence;
  const pb = snapshot.smcPlaybook;
  const checklistPassCount = pb ? pb.preTradeChecklist.filter((x) => x.passed).length : 0;

  const ms = snapshot.masterStrategies;
  return `Verified Live Market Snapshot (${snapshot.source} at ${snapshot.timestamp}):
Symbol: ${snapshot.symbol} (${instName}) | Timeframe: ${snapshot.timeframe}
Current Live Price: ${snapshot.price}

CONFLUENCE ENGINE SUMMARY:
  - Engine Decision: ${c?.decision ?? 'WAIT'} (Rank ${c?.setupQualityRank ?? 'WAIT'} | Bull Score=${c?.bullishScore ?? 0} vs Bear Score=${c?.bearishScore ?? 0} | Confidence=${c?.confidenceScore ?? 60}%)
  - Primary Methodology: ${c?.selectedMethodology ?? 'Master Multi-Strategy + 3-Layer SMC Confluence'}
  - Confirming Factors: ${c?.confirmingFactors?.join('; ') || 'None'}
  - Conflicting Factors: ${c?.conflictingFactors?.join('; ') || 'None'}
  - Detected Chart Objects: ${c?.detectedConcepts?.join(', ') || 'Major S/R'}

MASTER MULTI-STRATEGY TELEMETRY (MTF + EMA + S/R + PIVOTS + PATTERNS + VWAP + BOLLINGER + ICT KILLZONE):
  - Fast EMAs: EMA8=${ms?.ema8 ?? 'N/A'}, EMA13=${ms?.ema13 ?? 'N/A'} (${ms?.ema8_13Cross ?? 'NEUTRAL'}) | EMA9=${ms?.ema9 ?? 'N/A'}, EMA21=${ms?.ema21 ?? 'N/A'} (${ms?.ema9_21Cross ?? 'NEUTRAL'})
  - EMA Pullback/Retest: ${ms?.emaPullbackRetest ?? 'N/A'}
  - Daily Pivot Points: PP=${ms?.pivots?.pp ?? 'N/A'} | R1=${ms?.pivots?.r1 ?? 'N/A'}, R2=${ms?.pivots?.r2 ?? 'N/A'} | S1=${ms?.pivots?.s1 ?? 'N/A'}, S2=${ms?.pivots?.s2 ?? 'N/A'}
  - Bollinger Bands (20,2): Upper=${ms?.bollinger?.upper ?? 'N/A'}, Mid=${ms?.bollinger?.middle ?? 'N/A'}, Lower=${ms?.bollinger?.lower ?? 'N/A'} (${ms?.bollinger?.state ?? 'N/A'})
  - VWAP SD Bands: ${ms?.vwapBands ? `VWAP=${ms.vwapBands.vwap} | +1SD=${ms.vwapBands.upper1}, -1SD=${ms.vwapBands.lower1} | +2SD=${ms.vwapBands.upper2}, -2SD=${ms.vwapBands.lower2}` : 'N/A'}
  - Chart Pattern & Candle Psychology: ${ms?.chartPattern ?? 'Developing'} | Candles=[${ms?.candlePsychology?.join(', ') || 'N/A'}]
  - NY Killzone Clock: ${ms?.nyKillzone ?? 'N/A'}
  - BBMA (Oma Ally) Cycle: ${ms?.bbma?.summary ?? 'N/A'} | LWMA5H=${ms?.bbma?.lwma5High ?? 'N/A'}, LWMA10H=${ms?.bbma?.lwma10High ?? 'N/A'}, LWMA5L=${ms?.bbma?.lwma5Low ?? 'N/A'}, LWMA10L=${ms?.bbma?.lwma10Low ?? 'N/A'}, EMA50=${ms?.bbma?.ema50 ?? 'N/A'}, BB(${ms?.bbma?.bbLow ?? 'N/A'} / ${ms?.bbma?.bbMid ?? 'N/A'} / ${ms?.bbma?.bbTop ?? 'N/A'}) | REE MTF: ${ms?.bbma?.reeMtfCascade ?? 'N/A'}
  - Structural Pending Limit R:R Plan (if current price has no immediate market trigger): ${ms?.structuralRRPlan ? `${ms.structuralRRPlan.direction} @ ${ms.structuralRRPlan.entry} (${ms.structuralRRPlan.zoneType}), SL=${ms.structuralRRPlan.stopLoss}, TP1=${ms.structuralRRPlan.tp1}, TP2=${ms.structuralRRPlan.tp2}, TP3=${ms.structuralRRPlan.tp3}, R:R 1:${ms.structuralRRPlan.riskReward}` : 'N/A'}

3-LAYER CONFLUENCE & SMC PLAYBOOK (${snapshot.timeframe}):
  - LAYER 1 (Macro Trend & Location): ${pb?.emaAlignmentDetail ?? 'N/A'} | A+ Super Zone: ${pb?.htfSuperZone ?? 'None'}
  - LAYER 2 (Institutional Footprint):
    * Inducement (IDM): ${pb?.idmDetail ?? 'N/A'} (Swept=${pb?.idmSwept ?? false})
    * CHoCH/BOS Displacement Confirmed: ${pb?.displacementConfirmed ?? false}
    * OB+FVG Overlap & 50% Mean Threshold: ${pb?.obFvgOverlapZone ? `${pb.obFvgOverlapZone.direction} ${pb.obFvgOverlapZone.low}-${pb.obFvgOverlapZone.high} (50% MT=${pb.obFvgOverlapZone.meanThreshold})` : 'None'}
    * OTE Impulse Leg (62%-79% / 70.5% Sweet Spot): ${pb?.oteZone ? `${pb.oteZone.direction} Leg ${pb.oteZone.legLow}-${pb.oteZone.legHigh} | Pullback=${pb.oteZone.pullbackPct}% | OTE Band=${pb.oteZone.low62}-${pb.oteZone.high79} (Sweet 70.5%=${pb.oteZone.sweet705}, 90% Invalid=${pb.oteZone.invalidation90}, TP1=${pb.oteZone.tp1EndOfLeg}, 1.27=${pb.oteZone.tp2Ext127}, 1.62=${pb.oteZone.tp3Ext162}, InBand=${pb.oteZone.inOteBand})` : 'No active OTE impulse leg'}
    * Killzone & Session Filter: ${pb?.killzoneStatus.sessionName ?? 'N/A'} (Active=${pb?.killzoneStatus.active ?? false}, Judas=${pb?.killzoneStatus.judasSwingWindow ?? false}) — ${pb?.killzoneStatus.warning ?? ''}
  - LAYER 3 (Momentum, Volume & Divergence):
    * Volume Verification: ${pb?.volumeConfirm.detail ?? 'N/A'} (SweepSpike=${pb?.volumeConfirm.sweepVolumeSpike ?? false})
    * RSI(14) & Divergences: RSI=${snapshot.rsi14 ?? 'N/A'} | ${m?.divergences.join('; ') || 'None'}
    * MACD (12,26,9) Shift: ${pb?.macdShift ?? 'NEUTRAL'} — ${pb?.macdShiftDetail ?? 'N/A'}
  - TIMEFRAME PLAYBOOK RULES (${pb?.timeframePlaybook.timeframe ?? snapshot.timeframe}):
    * Bias From: ${pb?.timeframePlaybook.biasSource ?? 'HTF'} | Zone From: ${pb?.timeframePlaybook.zoneSource ?? 'OB/FVG'}
    * SL Buffer: ${pb?.timeframePlaybook.slBufferRule ?? 'ATR/Spread buffer'} | Min R:R >= 1:${pb?.timeframePlaybook.minRR ?? 2.0}
    * Management: ${pb?.timeframePlaybook.managementRule ?? '50% off @ TP1, SL to BE'} | Time Stop: ${pb?.timeframePlaybook.timeStopRule ?? 'N/A'}
  - PRE-TRADE CHECKLIST (${checklistPassCount}/${pb?.preTradeChecklist.length ?? 9} Passed):
${pb ? pb.preTradeChecklist.map((item) => `    [${item.passed ? 'PASS' : 'MISS'}] ${item.label}: ${item.detail}`).join('\n') : '    N/A'}

CLOSED-CANDLE CONFIRMATION (Islamabad PKT):
  - Entry Candle Time: ${cc?.entryCandleTimePKT ?? 'N/A'} | Close: ${cc?.candleClosingPrice ?? snapshot.price}
  - Confirmation Type: ${cc?.confirmationType ?? 'N/A'} (Dir=${cc?.confirmationDirection ?? 'NEUTRAL'}, Confirmed=${cc?.isClosedConfirmed ?? false})
  - Forming Bar Pending: ${cc?.formingBarPending ?? true} (Closes: ${cc?.formingBarClosesAtPKT ?? 'N/A'} in ${cc?.secondsUntilCandleClose ?? 0}s)
  - 1m/5m Precision SL (${cc?.precisionTimeframe ?? '5m'}): BuySL=${cc?.suggestedBuySL ?? 'N/A'}, SellSL=${cc?.suggestedSellSL ?? 'N/A'}, ATRBuf=${cc?.atrBuffer ?? 'N/A'}, SpreadBuf=${cc?.spreadBuffer ?? 'N/A'}, SLTooWide=${cc?.slTooWide ?? false}

15 INSTITUTIONAL METHODOLOGIES:
  1. SMC / ICT: Trend=${snapshot.structure.trend} | BOS=${snapshot.structure.bos} | CHoCH=${snapshot.structure.choch}
  2. Order Blocks / Breakers / Mitigation: OB=[${snapshot.structure.orderBlocks?.join('; ') || 'None'}] | Breaker=[${snapshot.structure.breakerBlocks?.join('; ') || 'None'}] | Mitigation=[${snapshot.structure.mitigationBlocks?.join('; ') || 'None'}]
  3. FVG / IFVG: FVG=[${snapshot.structure.fvgZones.join('; ') || 'None'}] | IFVG=[${snapshot.structure.ifvgZones?.join('; ') || 'None'}]
  4. Liquidity & Dealing Range: ${snapshot.structure.liquidityLevels.join('; ')} | Range=${dr?.low ?? 'N/A'}-${dr?.high ?? 'N/A'} (Eq=${dr?.equilibrium ?? 'N/A'}, Zone=${dr?.zone ?? 'N/A'})
  5. Wyckoff Phase: ${m?.wyckoffPhase ?? 'N/A'}
  6. Volume Profile & VSA: POC=${m?.volumeProfile.poc ?? 'N/A'}, VAH=${m?.volumeProfile.vah ?? 'N/A'}, VAL=${m?.volumeProfile.val ?? 'N/A'} | ${m?.volumeProfile.vsaSignal ?? 'N/A'}
  7. Auction Market Theory: ${m?.auctionMarketTheory ?? 'N/A'}
  8. Elliott Wave: ${m?.elliottWave ?? 'N/A'}
  9. Harmonic Pattern: ${m?.harmonicPattern ?? 'N/A'}
  10. Intermarket Correlation: ${m?.intermarketCorrelation ?? 'N/A'}
  11. Market Regime & Volatility: ${m?.marketRegime.detail ?? 'N/A'} | ATR%=${m?.volatilityAnalysis.atrPct ?? 0}% | BBWidth=${m?.volatilityAnalysis.bbWidthPct ?? 0}% (${m?.volatilityAnalysis.regime ?? 'NORMAL'})
  12. Divergences & VWAP: ${m?.divergences.join('; ') || 'None'} | VWAP=${m?.vwap ?? 'N/A'}
  13. Session / Daily / Weekly / Monthly Levels: PDH=${m?.sessionLevels.pdh ?? 'N/A'}, PDL=${m?.sessionLevels.pdl ?? 'N/A'}, PWH=${m?.sessionLevels.pwh ?? 'N/A'}, PWL=${m?.sessionLevels.pwl ?? 'N/A'}, PMH=${m?.sessionLevels.pmh ?? 'N/A'}, PML=${m?.sessionLevels.pml ?? 'N/A'}, London=${m?.sessionLevels.londonLow ?? 'N/A'}-${m?.sessionLevels.londonHigh ?? 'N/A'}, NY=${m?.sessionLevels.nyLow ?? 'N/A'}-${m?.sessionLevels.nyHigh ?? 'N/A'}
  14. Economic News Risk: ${m?.newsRisk.warning ?? 'None'}
  15. Historical Pattern & Spread: ${m?.historicalPatternMatch ?? 'N/A'} | ${m?.spreadCheck ?? 'Normal'}

INDICATORS & MTF:
  - EMA20=${snapshot.ema20 ?? 'N/A'}, EMA50=${snapshot.ema50 ?? 'N/A'}, EMA100=${snapshot.ema100 ?? 'N/A'}, EMA200=${snapshot.ema200 ?? 'N/A'}, EMA500=${snapshot.ema500 ?? 'N/A'}, RSI14=${snapshot.rsi14 ?? 'N/A'}, MACD_Hist=${snapshot.macd.histogram ?? 'N/A'}, ATR14=${snapshot.atr14 ?? 'N/A'}
  - Major Support=[${snapshot.structure.majorSupportLevels?.join(', ') || snapshot.structure.supportLevels.join(', ') || 'None'}], Major Resistance=[${snapshot.structure.majorResistanceLevels?.join(', ') || snapshot.structure.resistanceLevels.join(', ') || 'None'}]
  - MTF: 15m=${snapshot.mtfAlignment.tf15m} | 1H=${snapshot.mtfAlignment.tf1h} | 4H=${snapshot.mtfAlignment.tf4h} | 1D=${snapshot.mtfAlignment.tf1d ?? 'N/A'}
  - Patterns: ${snapshot.structure.candlePatterns.join(', ')}

DERIVATIVES & MARKET DATA CONFLUENCE (OI + Funding + L/S + OrderBook + Real Liquidations + Est. Liquidation Heatmap + Volume/Real CVD):
${
  snapshot.marketIntelligence
    ? `${snapshot.marketIntelligence.compactSummary}
  - Market Data Verdict: ${snapshot.marketIntelligence.verdictLabel || snapshot.marketIntelligence.sentiment} | Freshness: ${snapshot.marketIntelligence.freshness?.status || snapshot.marketIntelligence.status} | Coverage: ${snapshot.marketIntelligence.coverage?.summary || 'N/A'}
  - Bullish Confirmations: ${snapshot.marketIntelligence.bullishConfirmations?.join('; ') || 'None'}
  - Bearish Confirmations: ${snapshot.marketIntelligence.bearishConfirmations?.join('; ') || 'None'}
  - Conflicting Signals: ${snapshot.marketIntelligence.conflicts.join('; ') || 'None'}
  - Limitations / Stale / Unavailable Feeds (NEVER count as confirmations): ${snapshot.marketIntelligence.limitations.join('; ') || 'None'}
  - Exchange Positioning: ${snapshot.marketIntelligence.exchangePositioningNote || 'N/A'}
  - Estimated Liquidation Heatmap (ANALYTICAL MODEL ONLY — NOT confirmed resting liquidation orders): ${snapshot.marketIntelligence.liquidationMap ? `${snapshot.marketIntelligence.liquidationMap.asymmetry} | Bias=${snapshot.marketIntelligence.liquidationMap.positioningBias} | NearestShort=${snapshot.marketIntelligence.liquidationMap.nearestShortTarget ? `$${snapshot.marketIntelligence.liquidationMap.nearestShortTarget.price} (${snapshot.marketIntelligence.liquidationMap.nearestShortTarget.leverageTier})` : 'None'} | NearestLong=${snapshot.marketIntelligence.liquidationMap.nearestLongTarget ? `$${snapshot.marketIntelligence.liquidationMap.nearestLongTarget.price} (${snapshot.marketIntelligence.liquidationMap.nearestLongTarget.leverageTier})` : 'None'} | RealLiqActivity=${snapshot.marketIntelligence.liquidationMap.realLiqActivity}` : 'UNAVAILABLE'}
  - Entry Confluence Assessment: ${snapshot.marketIntelligence.entryAssessment ? `${snapshot.marketIntelligence.entryAssessment.effectOnSetup} -> ${snapshot.marketIntelligence.entryAssessment.actionRecommendation} | ${snapshot.marketIntelligence.entryAssessment.explanation} | Next: ${snapshot.marketIntelligence.entryAssessment.requiredConfirmation}` : 'N/A'}`
    : '  - Market Data: UNAVAILABLE'
}

SENTIMENT ENGINE SUMMARY (${snapshot.sentimentAnalysis?.market ?? 'MACRO'}):
${
  snapshot.sentimentAnalysis?.available
    ? `  - Composite Score: ${snapshot.sentimentAnalysis.score}/100 (${snapshot.sentimentAnalysis.bias}) — ${snapshot.sentimentAnalysis.moodLabel}
  - Coverage: ${snapshot.sentimentAnalysis.dataCoverageLabel} (${snapshot.sentimentAnalysis.freshnessStatus})
  - Technical Alignment: ${snapshot.sentimentAnalysis.contradictsTechnical ? 'CONTRADICTS TECHNICAL BIAS (Exercise caution / reduce size)' : 'Aligned or Neutral'}
  - Supporting Sentiment Factors: ${snapshot.sentimentAnalysis.supportingReasons.join('; ') || 'None'}
  - Sentiment Warnings: ${snapshot.sentimentAnalysis.warningReasons.join('; ') || 'None'}`
    : '  - Sentiment Feeds: UNAVAILABLE'
}

Recent 10 Closed Candles (PKT):
${(snapshot.structure.recentCandlesSummary || []).slice(-10).join('\n')}`;
}

function buildDeterministicFallbackSignal(params: {
  snapshot: TechnicalSnapshot;
  decimals: number;
  pipSize: number;
  customStrategyActive: boolean;
  customStrategyName?: string;
  unavailableReason: string;
}): Omit<TradeSignal, 'id' | 'tradeCode' | 'version' | 'createdAt' | 'updatedAt'> {
  const { snapshot, decimals, pipSize, customStrategyActive, customStrategyName, unavailableReason } = params;
  const conf = snapshot.confluence;
  const closed = snapshot.closedCandleConfirmation;
  const structPlan = snapshot.masterStrategies?.structuralRRPlan;
  const minRRRequired = snapshot.timeframe === '1m' || snapshot.timeframe === '5m' ? 1.5 : 2.0;
  const atr = snapshot.atr14 || Math.max(pipSize * 15, snapshot.price * 0.003);
  const marketReject =
    !customStrategyActive &&
    snapshot.marketIntelligence?.available &&
    snapshot.marketIntelligence?.entryAssessment?.actionRecommendation === 'REJECT';

  let direction: 'LONG' | 'SHORT' | 'NO_TRADE' = 'NO_TRADE';
  let entry = snapshot.price;
  let stopLoss = snapshot.price;
  let tp1 = snapshot.price;
  let tp2 = snapshot.price;
  let tp3 = snapshot.price;
  let riskReward = 0;

  if (!marketReject && conf && (conf.decision === 'BUY' || conf.decision === 'SELL') && !(closed && closed.slTooWide)) {
    direction = conf.decision === 'BUY' ? 'LONG' : 'SHORT';
    entry = snapshot.price;
    if (direction === 'LONG') {
      stopLoss =
        closed && closed.suggestedBuySL < entry
          ? closed.suggestedBuySL
          : Number((entry - atr * 1.2).toFixed(decimals));
      const risk = Math.max(entry - stopLoss, atr * 0.45);
      tp1 = Number((entry + risk * 1.35).toFixed(decimals));
      tp2 = Number((entry + risk * Math.max(2.1, minRRRequired)).toFixed(decimals));
      tp3 = Number((entry + risk * Math.max(3.2, minRRRequired + 1.1)).toFixed(decimals));
      riskReward = risk > 0 ? Number(((tp2 - entry) / risk).toFixed(2)) : minRRRequired;
    } else {
      stopLoss =
        closed && closed.suggestedSellSL > entry
          ? closed.suggestedSellSL
          : Number((entry + atr * 1.2).toFixed(decimals));
      const risk = Math.max(stopLoss - entry, atr * 0.45);
      tp1 = Number((entry - risk * 1.35).toFixed(decimals));
      tp2 = Number((entry - risk * Math.max(2.1, minRRRequired)).toFixed(decimals));
      tp3 = Number((entry - risk * Math.max(3.2, minRRRequired + 1.1)).toFixed(decimals));
      riskReward = risk > 0 ? Number(((entry - tp2) / risk).toFixed(2)) : minRRRequired;
    }
  } else if (!marketReject && structPlan) {
    direction = structPlan.direction;
    entry = structPlan.entry;
    stopLoss = structPlan.stopLoss;
    tp1 = structPlan.tp1;
    tp2 = structPlan.tp2;
    tp3 = structPlan.tp3;
    riskReward = structPlan.riskReward;
  }

  const diag = snapshot.providerDiagnostics;
  const connectedTxt = diag?.connectedSources?.length ? diag.connectedSources.join(', ') : snapshot.source;
  const failedTxt = diag?.failedSources?.length ? diag.failedSources.join('; ') : 'None';
  const sent = snapshot.sentimentAnalysis;
  const evidence = [
    ...(conf?.confirmingFactors || []).slice(0, 4),
    ...(sent?.available ? [`Sentiment (${sent.score}/100 ${sent.bias}): ${sent.supportingReasons[0] || sent.moodLabel}`] : []),
    `Connected Data Sources: ${connectedTxt}`,
    ...(diag?.failedSources?.length ? [`Unavailable/Degraded Sources: ${failedTxt}`] : []),
    `Engine Mode: Deterministic Institutional Confluence Engine (${unavailableReason})`,
  ];

  const summary =
    direction === 'NO_TRADE'
      ? `NO TRADE / Insufficient Confluence (${unavailableReason}). Holding capital safety on ${snapshot.symbol} ${snapshot.timeframe}. Connected feeds: ${connectedTxt}.`
      : `Deterministic Institutional Setup (${direction}) generated from verified ${snapshot.source} OHLC & 3-Layer SMC Confluence (${unavailableReason}).`;

  return validateAndNormalizeSignal({
    parsed: {
      direction,
      entry,
      stopLoss,
      tp1,
      tp2,
      tp3,
      riskReward,
      selectedMethodology: customStrategyActive && customStrategyName
        ? `Custom Strategy (${customStrategyName}) · Institutional TA Fallback`
        : conf?.selectedMethodology || '3-Layer Institutional TA Confluence Engine',
      candleConfirmationType: closed?.confirmationType || 'Closed-Candle Institutional Analysis',
      reasonForEntry:
        direction === 'NO_TRADE'
          ? marketReject
            ? `Market Data strongly opposes technical lean (${snapshot.marketIntelligence?.entryAssessment?.explanation || 'derivatives conflict'}).`
            : `No clean closed-candle confluence trigger right now (${conf?.conflictingFactors?.[0] || 'waiting for structure/killzone alignment'}).`
          : structPlan && conf?.decision === 'WAIT'
          ? structPlan.reason
          : `${conf?.confirmingFactors?.slice(0, 2).join(' · ') || snapshot.structure.aiBias}.`,
      reasonForStopLoss:
        direction === 'LONG'
          ? closed?.invalidationReasonBuy || 'Placed below confirmed structural swing low + ATR/spread buffer.'
          : direction === 'SHORT'
          ? closed?.invalidationReasonSell || 'Placed above confirmed structural swing high + ATR/spread buffer.'
          : 'No active trade risk.',
      analysisSummary: summary,
      evidence,
      invalidationCondition:
        direction === 'LONG'
          ? `Closed candle below structural SL (${stopLoss})`
          : direction === 'SHORT'
          ? `Closed candle above structural SL (${stopLoss})`
          : 'Re-evaluate once closed-candle confluence + verified data align.',
    },
    snapshot,
    decimals,
    pipSize,
    customStrategyActive,
  });
}

const inflightAiAnalyzeMap = new Map<
  string,
  Promise<{
    signal: Omit<TradeSignal, 'id' | 'tradeCode' | 'version' | 'createdAt' | 'updatedAt'>;
    snapshot: TechnicalSnapshot;
    existingLockedSignal?: TradeSignal;
    lockReason?: string;
    finalizedPriorSignal?: TradeSignal;
  }>
>();

export async function generateStructuredTradeSetup(
  symbol: string,
  timeframe: Timeframe,
  customPrompt?: string,
  precomputedSnapshot?: TechnicalSnapshot
): Promise<{
  signal: Omit<TradeSignal, 'id' | 'tradeCode' | 'version' | 'createdAt' | 'updatedAt'>;
  snapshot: TechnicalSnapshot;
  existingLockedSignal?: TradeSignal;
  lockReason?: string;
  finalizedPriorSignal?: TradeSignal;
}> {
  const dedupKey = `${symbol.toUpperCase()}:${timeframe}:${customPrompt || ''}`;
  if (!precomputedSnapshot) {
    const existingCall = inflightAiAnalyzeMap.get(dedupKey);
    if (existingCall) return existingCall;
  }

  const execute = async () => {
  const snapshot = precomputedSnapshot || (await analyzeTechnicalSnapshot(symbol, timeframe));
  const inst = INSTRUMENTS.find((i) => i.symbol === snapshot.symbol) || INSTRUMENTS[0];
  const adminCfg = getAdminSettings();
  const savedStrategy = getUserCustomStrategy();
  const appliedStrategy =
    savedStrategy && savedStrategy.appliedToChart && savedStrategy.rules.trim()
      ? savedStrategy
      : null;

  let previousSignalAnalysis: string | undefined;
  let invalidationReasonSummary: string | undefined;
  let finalizedPriorSignal: TradeSignal | undefined;

  const activeExisting = findActiveSignalForSetup(snapshot.symbol, timeframe);
  if (activeExisting) {
    const strategyModeChanged = (activeExisting.strategyId || null) !== (appliedStrategy?.id || null);
    const evalRes = evaluateSignalWithManagement(activeExisting, snapshot.price);
    if (strategyModeChanged) {
      const switchReason = appliedStrategy
        ? `Replaced because trader applied Custom Strategy (${appliedStrategy.name}) to chart.`
        : 'Replaced because trader deleted Custom Strategy and reverted to Default AI Analysis.';
      const invalidated = updateSignal(activeExisting.id, {
        status: 'INVALIDATED',
        invalidationReasonSummary: switchReason,
        management: {
          ...(activeExisting.management || {
            effectiveStopLoss: activeExisting.stopLoss,
            breakEvenActive: false,
            trailingStopEnabled: false,
            partialProfitPlan: 'TP1 40% | TP2 35% | TP3 25%',
            managementNote: switchReason,
          }),
          managementNote: switchReason,
          lastEvaluatedPrice: snapshot.price,
        },
        outcomeLoggedAt: new Date().toISOString(),
      });
      if (invalidated) {
        finalizedPriorSignal = invalidated;
        previousSignalAnalysis = `Prior ${invalidated.tradeCode} (${invalidated.direction} @ ${invalidated.entry}) replaced on strategy switch.`;
        invalidationReasonSummary = switchReason;
        addAuditLog('AH_AI_ENGINE', 'SIGNAL_STRATEGY_SWITCHED', invalidated.tradeCode, switchReason);
      }
    } else if (
      evalRes.changed &&
      (evalRes.nextStatus === 'SL_HIT' || evalRes.nextStatus === 'TP3_HIT' || evalRes.nextStatus === 'CLOSED')
    ) {
      const finalized = updateSignal(activeExisting.id, {
        status: evalRes.nextStatus,
        management: evalRes.management,
        slApologyMessage: evalRes.slApologyMessage,
        outcomeLoggedAt: new Date().toISOString(),
      });
      if (finalized) {
        finalizedPriorSignal = finalized;
        previousSignalAnalysis = `${finalized.tradeCode} (${finalized.direction} @ ${finalized.entry}) finalized as ${finalized.status}.`;
        invalidationReasonSummary = evalRes.slApologyMessage || evalRes.management.managementNote;
      }
    } else {
      const invCheck = checkSignalStructuralInvalidation(activeExisting, snapshot);
      if (!invCheck.invalidated) {
        return {
          signal: activeExisting,
          snapshot,
          existingLockedSignal: activeExisting,
          lockReason: `Active ${activeExisting.tradeCode} (${activeExisting.direction} @ ${activeExisting.entry}, SL ${activeExisting.stopLoss}) remains valid and protected. AH TRADING locks existing setups until TP/SL or structural invalidation.`,
        };
      }
      const invalidated = updateSignal(activeExisting.id, {
        status: 'INVALIDATED',
        invalidationReasonSummary: invCheck.reason,
        management: {
          ...(activeExisting.management || {
            effectiveStopLoss: activeExisting.stopLoss,
            breakEvenActive: false,
            trailingStopEnabled: false,
            partialProfitPlan: 'TP1 40% | TP2 35% | TP3 25%',
            managementNote: invCheck.reason,
          }),
          managementNote: invCheck.reason,
          lastEvaluatedPrice: snapshot.price,
        },
        outcomeLoggedAt: new Date().toISOString(),
      });
      if (invalidated) {
        finalizedPriorSignal = invalidated;
        previousSignalAnalysis = `Prior ${invalidated.tradeCode} (${invalidated.direction} @ ${invalidated.entry}) closed/invalidated.`;
        invalidationReasonSummary = invCheck.reason;
        addAuditLog('AH_AI_ENGINE', 'SIGNAL_INVALIDATED', invalidated.tradeCode, invCheck.reason);
      }
    }
  } else {
    const lastSig = getLastSignalForSetup(snapshot.symbol, timeframe);
    if (lastSig && lastSig.direction !== 'NO_TRADE') {
      previousSignalAnalysis = `Previous ${lastSig.tradeCode} (${lastSig.direction} @ ${lastSig.entry}) ended with status ${lastSig.status}.`;
      invalidationReasonSummary = lastSig.invalidationReasonSummary || lastSig.slApologyMessage || lastSig.management?.managementNote;
    }
  }

  const strategyDirective = appliedStrategy
    ? `\n\nCRITICAL OVERRIDE — TRADER CUSTOM STRATEGY APPLIED TO CHART:
Strategy Name: "${appliedStrategy.name}"
Trader's Exact Strategy Rules:
"""
${appliedStrategy.rules}
"""
You MUST analyze the verified live & closed OHLC data, Support/Resistance levels, EMA20/EMA50/EMA200, RSI14, MACD, ATR, and candle patterns STRICTLY according to this trader's custom strategy above instead of defaulting to generic setups.
- Evaluate whether each rule in the trader's strategy is satisfied RIGHT NOW on ${snapshot.symbol} (${snapshot.timeframe}).
- Set Entry, Stop Loss, and TP1/TP2/TP3 strictly per the trader's strategy logic and live levels.
- Set selectedMethodology to "Custom Strategy: ${appliedStrategy.name}" and explain in reasonForEntry & evidence exactly how the live price/EMA/S&R/candles satisfy (or do not yet satisfy) the trader's rules.`
    : '';

  const minRR = snapshot.timeframe === '1m' || snapshot.timeframe === '5m' ? 1.5 : 2.0;
  const systemInstruction = `You are AH TRADING's senior institutional multi-strategy quant & 3-Layer SMC/Price Action/BBMA analyst (powered by AH TRADERS).
You ONLY analyze verified live & CLOSED OHLC candle data provided in the prompt (Islamabad PKT UTC+5). NEVER fabricate prices, NEVER auto-execute trades, and NEVER confirm entries from unfinished candle wicks.${strategyDirective}
Master Multi-Strategy Rules:
1. ${appliedStrategy ? 'CUSTOM STRATEGY PRIORITY: Follow the Trader Custom Strategy rules above as your primary decision framework.' : 'UNIFIED CONFLUENCE ENGINE: Combine MTF Top-Down (1H 200 EMA & Major S/R -> 15m HH/HL/Sweeps/Displacement -> 5m/1m Entry), EMA 8/13 & 9/21 Crossover + Pullback Retest (wait for pullback bounce/retest), BBMA Oma Ally (LWMA 5/10 High & Low, EMA 50 Daily bias, BB(20,2) Mid/Top/Low — Extreme scalps TP at MA5 opp, MHV failed close outside BB, CSDC, CSM, Re-Entry at MA5/10 especially when MA5/10 + Mid BB + MA50 collide, and REE H4->H1->M15 cascade), S/R (A-B-C Range, Breakout+Retest Role Reversal, Daily Pivot Points PP/R1/S1, Fibonacci 38.2/50/61.8%), SMC+ICT (Liquidity Sweep -> Displacement+FVG+BOS/CHoCH -> OB/FVG 50% Mean Threshold / OTE 62-79% / 70.5% + NY/London Killzones), Candlestick Psychology (Pin Bar, Engulfing, Inside Bar, Morning/Evening Star, Tweezer Top/Bottom), Chart Patterns (Double Top/Bottom, H&S, Flags, Triangles), and Indicators (VWAP ±1/±2 SD, Bollinger Squeeze/Bounce, Volume >=1.5x, RSI Divergence, MACD, News Wait-and-React).'}
2. CANDLE CLOSING, MARKET DATA CONFLUENCE & LIQUIDATION HEATMAP: Evaluate Price Action + Technical Indicators + SMC/ICT (3-Layer Confluence) + Market Data Intelligence (Open Interest & OI changes, Funding Rate, Retail vs Top Trader L/S, Real Liquidations, Estimated Liquidation Heatmap clusters, Order Book Liquidity Imbalance, Volume & Real CVD) TOGETHER. Highlight confirmations AND conflicts honestly in reasonForEntry and evidence. Estimated Liquidation Heatmap zones are analytical leverage models only — NEVER claim they are confirmed resting liquidation orders. If Market Data is UNAVAILABLE or STALE, do NOT count unavailable/stale feeds as confirmations and NEVER invent derivatives metrics. Do NOT force a BUY or SELL when Technical Analysis and Market Data strongly conflict (Entry Confluence = REJECT / CONTRADICTS -> return NO_TRADE). Only confirm immediate market LONG/SHORT when closed candle confirmation matches direction and Market Data does not strongly oppose. If immediate price lacks confirmation and Market Data does NOT contradict (Action != REJECT), use the Structural Pending Limit R:R Plan at Overhead Resistance (SHORT, R:R >= 1:${minRR}) or Key Support (LONG, R:R >= 1:${minRR}).
3. PRECISION ENTRY & STOP LOSS: Prefer 50% Mean Threshold of OB/FVG overlap (or BBMA MA5/10 Re-Entry / 70.5% OTE band / EMA 8-13 & 9-21 retest / key S/R). Place Stop Loss beyond sweep high/low, Extreme wick, OB edge, or structural resistance/support + buffer (${snapshot.smcPlaybook?.timeframePlaybook.slBufferRule || 'ATR/Spread buffer'}).
4. SMART TAKE PROFIT & MANAGEMENT: TP1 >= 1R (book 40-50% & move SL to Break-Even), TP2 >= 1:${minRR} at opposing liquidity/S&R, TP3 runner.
5. For LONG: stopLoss < entry < tp1 < tp2 < tp3. For SHORT: stopLoss > entry > tp1 > tp2 > tp3. Round every price to ${inst.decimals} decimals.
6. Return valid JSON with keys: direction ("LONG" | "SHORT" | "NO_TRADE"), entry (number), stopLoss (number), tp1 (number), tp2 (number), tp3 (number), riskReward (number), selectedMethodology (string), candleConfirmationType (string), higherTimeframeBias (string), entryTimeframe (string), reasonForEntry (string), reasonForStopLoss (string), analysisSummary (string), evidence (string[]), invalidationCondition (string).
${adminCfg.aiSystemNotes ? `Admin Directive: ${adminCfg.aiSystemNotes}` : ''}`;

  const prompt = `${buildInstitutionalSnapshotPrompt(snapshot, inst.name)}
${previousSignalAnalysis ? `\nPrior Setup Context: ${previousSignalAnalysis}${invalidationReasonSummary ? ` | Reason: ${invalidationReasonSummary}` : ''}` : ''}

${appliedStrategy ? `EXECUTE STRICTLY USING APPLIED TRADER STRATEGY "${appliedStrategy.name}": ${appliedStrategy.rules}\n` : ''}${customPrompt ? `User Request Context: ${customPrompt}` : appliedStrategy ? `Evaluate ${snapshot.symbol} (${snapshot.timeframe}) strictly against the applied strategy "${appliedStrategy.name}" and return LONG, SHORT, or NO_TRADE with Entry, SL, TP1, TP2, TP3, and rule-by-rule evidence.` : 'Synthesize ALL technical indicators, Price Action, SMC/ICT (Layer 1-3), the 15 institutional methodologies, the 9-Point Pre-Trade Checklist, AND the Market Data Intelligence (OI, Funding, L/S, Order Book, Liquidations, Real CVD) above to generate ONE clear decision (LONG, SHORT, or NO_TRADE) with Entry, Stop Loss, TP1, TP2, TP3, Selected Methodology, Reason for Entry, and Reason for Stop Loss.'}`;

  if (!hasConfiguredAiBackend()) {
    const fallbackSig = buildDeterministicFallbackSignal({
      snapshot,
      decimals: inst.decimals,
      pipSize: inst.pipSize,
      customStrategyActive: Boolean(appliedStrategy),
      customStrategyName: appliedStrategy?.name,
      unavailableReason: 'Deterministic Engine Active',
    });
    if (snapshot.providerDiagnostics) {
      snapshot.providerDiagnostics.analysisEngine = 'INSTITUTIONAL_FALLBACK';
    }
    return {
      signal: {
        ...fallbackSig,
        ...(appliedStrategy ? { strategyId: appliedStrategy.id, strategyName: appliedStrategy.name } : {}),
        previousSignalAnalysis,
        invalidationReasonSummary,
      },
      snapshot,
      finalizedPriorSignal,
    };
  }

  let rawJsonText = '';
  try {
    rawJsonText = await invokeActiveAiText({
      systemInstruction,
      prompt,
      primaryModel: adminCfg.aiModel || 'gemini-4-hydrogen',
      thinkingLevel: adminCfg.aiThinkingLevel,
      expectJson: true,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          direction: { type: Type.STRING, enum: ['LONG', 'SHORT', 'NO_TRADE'] },
          entry: { type: Type.NUMBER },
          stopLoss: { type: Type.NUMBER },
          tp1: { type: Type.NUMBER },
          tp2: { type: Type.NUMBER },
          tp3: { type: Type.NUMBER },
          riskReward: { type: Type.NUMBER },
          selectedMethodology: { type: Type.STRING },
          candleConfirmationType: { type: Type.STRING },
          higherTimeframeBias: { type: Type.STRING },
          entryTimeframe: { type: Type.STRING },
          reasonForEntry: { type: Type.STRING },
          reasonForStopLoss: { type: Type.STRING },
          analysisSummary: { type: Type.STRING },
          evidence: { type: Type.ARRAY, items: { type: Type.STRING } },
          invalidationCondition: { type: Type.STRING },
        },
        required: [
          'direction',
          'entry',
          'stopLoss',
          'tp1',
          'tp2',
          'tp3',
          'riskReward',
          'selectedMethodology',
          'candleConfirmationType',
          'higherTimeframeBias',
          'reasonForEntry',
          'reasonForStopLoss',
          'analysisSummary',
          'evidence',
          'invalidationCondition',
        ],
      },
    });
  } catch (aiErr) {
    const errMsg = aiErr instanceof Error ? aiErr.message : 'AI provider temporarily unavailable';
    addAuditLog('AH_AI_ENGINE', 'AI_FALLBACK_ENGAGED', snapshot.symbol, errMsg.slice(0, 180));
    const fallbackSig = buildDeterministicFallbackSignal({
      snapshot,
      decimals: inst.decimals,
      pipSize: inst.pipSize,
      customStrategyActive: Boolean(appliedStrategy),
      customStrategyName: appliedStrategy?.name,
      unavailableReason: errMsg.slice(0, 90),
    });
    if (snapshot.providerDiagnostics) {
      snapshot.providerDiagnostics.analysisEngine = 'INSTITUTIONAL_FALLBACK';
      snapshot.providerDiagnostics.failedSources = Array.from(
        new Set([...snapshot.providerDiagnostics.failedSources, `LLM Upstream (${errMsg.slice(0, 60)})`])
      );
    }
    return {
      signal: {
        ...fallbackSig,
        ...(appliedStrategy ? { strategyId: appliedStrategy.id, strategyName: appliedStrategy.name } : {}),
        previousSignalAnalysis,
        invalidationReasonSummary,
      },
      snapshot,
      finalizedPriorSignal,
    };
  }

  const parsed = safeParseJsonObject(rawJsonText || '{}') as Partial<{
    direction: 'LONG' | 'SHORT' | 'NO_TRADE';
    entry: number;
    stopLoss: number;
    tp1: number;
    tp2: number;
    tp3: number;
    riskReward: number;
    selectedMethodology: string;
    candleConfirmationType: string;
    higherTimeframeBias: string;
    entryTimeframe: string;
    reasonForEntry: string;
    reasonForStopLoss: string;
    analysisSummary: string;
    evidence: string[];
    invalidationCondition: string;
  }>;

  if (!parsed.direction) {
    parsed.direction = 'NO_TRADE';
    parsed.analysisSummary = parsed.analysisSummary || 'AI response could not be parsed cleanly; returning NO_TRADE for capital protection.';
    parsed.invalidationCondition = parsed.invalidationCondition || 'Retry with live market data.';
  }

  const normalized = validateAndNormalizeSignal({
    parsed,
    snapshot,
    decimals: inst.decimals,
    pipSize: inst.pipSize,
    customStrategyActive: Boolean(appliedStrategy),
  });

  return {
    signal: {
      ...normalized,
      ...(appliedStrategy
        ? {
            strategyId: appliedStrategy.id,
            strategyName: appliedStrategy.name,
            selectedMethodology:
              normalized.selectedMethodology && normalized.selectedMethodology.toLowerCase().includes('custom')
                ? normalized.selectedMethodology
                : `Custom Strategy: ${appliedStrategy.name}`,
          }
        : {}),
      previousSignalAnalysis,
      invalidationReasonSummary,
    },
    snapshot,
    finalizedPriorSignal,
  };
  };

  if (precomputedSnapshot) {
    return execute();
  }
  const promise = execute().finally(() => {
    inflightAiAnalyzeMap.delete(dedupKey);
  });
  inflightAiAnalyzeMap.set(dedupKey, promise);
  return promise;
}

export async function acknowledgeUserStrategy(rawStrategyText: string): Promise<{
  strategyName: string;
  formattedRules: string;
  reply: string;
}> {
  const adminCfg = getAdminSettings();
  const clean = rawStrategyText.trim().slice(0, 2000);
  if (!hasConfiguredAiBackend()) {
    return {
      strategyName: 'My Custom Strategy',
      formattedRules: clean,
      reply:
        'Aapki trading strategy rules save ho gayi hain. Neeche "Apply to Chart" par click karein taake Live Chart aur Institutional Engine aapke rules ke mutabiq setup evaluate karein.',
    };
  }
  try {
    const raw = await invokeActiveAiText({
      systemInstruction: `You are AH AI Trading Assistant. A trader just described their personal trading strategy (which may include Support/Resistance, EMA crossovers, RSI, Supply/Demand, BOS/FVG, SL/TP rules, etc., possibly in Roman Urdu or English).
Extract a concise 2-5 word strategyName, normalize their clear bullet/line rules into formattedRules, and write a helpful confirmation reply in the same language (Roman Urdu or English) confirming every condition understood and telling them to click "Apply to Chart" to activate this strategy on the Live Chart's AI Analysis button.
Return ONLY valid JSON: { "strategyName": string, "formattedRules": string, "reply": string }.`,
      prompt: `Trader's Strategy Description:\n${clean}`,
      primaryModel: adminCfg.aiModel || 'gemini-4-hydrogen',
      thinkingLevel: 'LOW',
      expectJson: true,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          strategyName: { type: Type.STRING },
          formattedRules: { type: Type.STRING },
          reply: { type: Type.STRING },
        },
        required: ['strategyName', 'formattedRules', 'reply'],
      },
    });

    const parsed = safeParseJsonObject(raw || '{}') as Partial<{
      strategyName: string;
      formattedRules: string;
      reply: string;
    }>;

    return {
      strategyName: (parsed.strategyName || 'My Custom Strategy').trim().slice(0, 80),
      formattedRules: (parsed.formattedRules || clean).trim().slice(0, 2000),
      reply:
        (parsed.reply || '').trim() ||
        'Aapki trading strategy samajh li gayi hai. Ab neeche "Apply to Chart" button par click karein taake Live Chart par AI Analysis is strategy ke mutabiq trade de.',
    };
  } catch {
    return {
      strategyName: 'My Custom Strategy',
      formattedRules: clean,
      reply:
        'Strategy rules note kar li gayi hain. "Apply to Chart" dabakar Live Chart AI Analysis par active karein.',
    };
  }
}

function isExplicitSetupRequest(message: string, hasImage: boolean): boolean {
  const text = (message || '').trim();
  if (hasImage) {
    // Only skip setup mode on an image if the user explicitly asks about app UI/settings rather than chart/trade analysis
    const pureAppQuestion =
      /\b(app|button|setting|settings|feature|error|bug|apk|notification|install)\b/i.test(text) &&
      !/\b(chart|trade|setup|signal|entry|buy|sell|long|short|sl|tp|candle|price|analysis|analyze|trend|zone|level)\b/i.test(
        text
      );
    return !pureAppQuestion;
  }
  if (!text) return false;

  // News / event + signal/setup explicit requests
  if (
    /\b(?:news|event|events|calendar|cpi|nfp|fomc|fed|ecb|boe|gdp)\b.*\b(?:signal|setup|trade|entry|buy|sell|long|short)\b|\b(?:signal|setup|trade|entry)\b.*\b(?:news|event|events|calendar|cpi|nfp|fomc)\b/i.test(
      text
    )
  ) {
    return true;
  }

  // Explicit setup/signal request phrases (English & Roman Urdu)
  const explicitSetupPattern =
    /\b(trade\s*setup|setup\s+(do|de|da|dena|dijiye|batao|btya|btana|banao|nikalo|chahiye|mil|milega)|signal\s+(do|de|da|dena|dijiye|batao|btya|btana|banao|nikalo|chahiye|la|lo|len)|give\s+(me\s+)?(a\s+)?(trade|setup|signal)|find\s+(me\s+)?(a\s+)?(trade|setup|signal)|scan\s+(for\s+)?(a\s+)?(trade|setup|signal)|plot\s+(entry|sl|tp|setup|signal)|entry\s*,?\s*sl|buy\s+or\s+sell|sell\s+or\s+buy|long\s+or\s+short|short\s+or\s+long|should\s+i\s+(buy|sell|enter|long|short)|abhi\s+(buy|sell|long|short)|(?:buy|sell|long|short)\s+(?:karu|kro|karen|karein|kru|lun|lu|len|banta|ya\s+(?:buy|sell|long|short))|kya\s+(?:[a-z0-9]+\s+)?(?:buy|sell|long|short)\s+(?:karu|kro|karen|karein|kru|lun|lu|banta|sahi)|trade\s+(do|de|da|dena|dijiye|chahiye|nikalo|banao)\b|koi\s+(acha\s+|best\s+)?(trade|setup|signal)\b|aaj\s+(ka|ki)\s+(trade|setup|signal)|next\s+(trade|setup|signal)|current\s+(trade\s+)?setup|entry\s+(point|price|level)\s+(batao|do|de|kahan)|confluence\s+zones\s+on|multi-?timeframe\s+alignment\s+for)\b/i;

  if (explicitSetupPattern.test(text)) {
    return true;
  }

  // Direct symbol + setup/action command e.g. "XAUUSD setup", "EURUSD buy signal", "gold trade"
  const symbolCommandPattern =
    /^(xauusd|eurusd|gbpusd|usdjpy|gbpjpy|audusd|usdcad|nzdusd|usdchf|eurjpy|eurgbp|gold|btc|btcusd|ethusd|nas100|us30|spx500)\s+(ka\s+)?(setup|signal|trade|buy|sell|long|short|analysis|entry)\b/i;
  if (symbolCommandPattern.test(text) && text.split(/\s+/).length <= 7) {
    return true;
  }

  // "Analyze <pair/timeframe> ... plot/setup/signal/entry/tp/sl"
  if (
    /\b(analyze|analyse)\b/i.test(text) &&
    /\b(setup|signal|entry|sl|tp|tp1|tp2|tp3|buy|sell|long|short|plot)\b/i.test(text)
  ) {
    return true;
  }

  return false;
}

const PKT_EVENT_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Karachi',
  weekday: 'short',
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

async function buildUpcomingNewsContext(symbol: string): Promise<string> {
  const cal = await getEconomicCalendar().catch(() => ({
    events: [],
    source: 'ForexFactory Weekly Feed',
    fetchedAt: new Date().toISOString(),
    unavailableReason: 'Calendar feed unreachable',
  }));
  if (!cal.events || cal.events.length === 0) {
    return `Upcoming Economic Events & News (${cal.source}): ${cal.unavailableReason || 'No scheduled weekly events loaded right now.'}`;
  }

  const nowMs = Date.now();
  const symUpper = symbol.toUpperCase();
  const relevantCurrencies = new Set<string>(['USD']);
  ['EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'CHF', 'NZD'].forEach((ccy) => {
    if (symUpper.includes(ccy)) relevantCurrencies.add(ccy);
  });

  const upcoming = cal.events
    .map((ev) => ({ ev, ts: Date.parse(ev.dateIso) }))
    .filter((item) => Number.isFinite(item.ts) && item.ts >= nowMs - 2 * 3600_000)
    .sort((a, b) => {
      const aHigh = a.ev.impact === 'HIGH' ? 0 : a.ev.impact === 'MEDIUM' ? 1 : 2;
      const bHigh = b.ev.impact === 'HIGH' ? 0 : b.ev.impact === 'MEDIUM' ? 1 : 2;
      if (a.ts !== b.ts) return a.ts - b.ts;
      return aHigh - bHigh;
    });

  const filtered = upcoming.filter(
    (item) => item.ev.impact === 'HIGH' || item.ev.impact === 'MEDIUM' || relevantCurrencies.has(item.ev.currency)
  );
  const picked = (filtered.length > 0 ? filtered : upcoming).slice(0, 14);

  if (picked.length === 0) {
    return `Upcoming Economic Events & News (${cal.source}): No remaining High/Medium events scheduled for the rest of this week.`;
  }

  const lines = picked.map(({ ev, ts }) => {
    const pktTime = PKT_EVENT_FMT.format(new Date(ts));
    const diffMin = Math.round((ts - nowMs) / 60_000);
    const rel =
      diffMin >= 60
        ? `in ${Math.floor(diffMin / 60)}h ${diffMin % 60}m`
        : diffMin >= 0
        ? `in ${diffMin}m`
        : `${Math.abs(diffMin)}m ago`;
    const actualStr = ev.actual ? ` | Actual: ${ev.actual}` : '';
    return `- [${ev.impact}] ${ev.currency} | ${ev.title} | ${pktTime} PKT (${rel}) | Forecast: ${ev.forecast} | Previous: ${ev.previous}${actualStr}`;
  });

  return `Verified Live Economic Calendar (${cal.source}, formatted in Islamabad PKT UTC+5):\n${lines.join('\n')}`;
}

const AH_TRADING_PLATFORM_GUIDE = `AH TRADING Platform Features Reference (answer accurately whenever user asks about this app):
- Live Charts & Display Modes: Real-time OANDA / market feeds for Forex pairs (EURUSD, GBPUSD, USDJPY, GBPJPY, XAUUSD Gold, etc.), Crypto, and Indices; timeframes 1m to 1W; switch cleanly between Candles, Line Chart, and Candles + Line overlay; EMA 20/50/100/200/500, Volume, RSI(14), MACD(12,26,9); live Islamabad Pakistan Time (PKT UTC+5) candle-close countdown timer on the chart.
- Advanced Chart Navigation Controls: Dedicated Navigation panel supporting Zoom In, Zoom Out, Horizontal Panning (Drag Left/Right), Vertical Panning (Drag Up/Down), Chart Panning toggle, Bar Spacing slider, Price Scale Zoom (+/-/Auto), Historical Chart Navigation, Reset Chart View, Mouse Wheel Zoom, Touchscreen Pinch Zoom, Auto Scroll, Go to Real-Time, and Crosshair Navigation.
- 11-Category Drawing Toolkit: Full left-rail TradingView-style toolkit covering (1) Cursor (Cross, Dot, Arrow), (2) Trend Line Tools (Trend Line, Info Line, Extended Line, Trend Angle, Horizontal Line, Horizontal Ray, Vertical Line, Cross Line), (3) Channels (Parallel Channel, Regression Trend, Flat Top/Bottom, Disjoint Channel), (4) Pitchforks (Pitchfork, Schiff, Modified Schiff, Inside), (5) Gann & Fibonacci (Retracement, Extension, Channel, Time Zone, Gann Box, Gann Fan), (6) Patterns (XABCD, ABCD, Head & Shoulders, Elliott Impulse/Correction), (7) Geometric Shapes (Rectangle, Rotated Rectangle, Path, Circle, Ellipse, Triangle, Polyline), (8) Annotations (Text, Anchored Text, Note, Callout, Price Note, Signpost), (9) Measurement (Price Range, Date Range, Date & Price Range, Long/Short Position), (10) Icons (Arrows, Shapes, Emojis, Stickers), and (11) Brush, Highlighter, Path & Measure.
- AI Analysis & 3-Layer SMC Confluence Engine: Live Chart's "AI Analysis" button runs 15 institutional methodologies PLUS the 3-Layer Confluence System (Layer 1: HTF S/R + EMA 100/200/500 Golden Alignment; Layer 2: Liquidity Sweeps, Inducement IDM, CHoCH+Displacement, OB/FVG 50% Mean Threshold, OTE 62-79% / 70.5% Handcuffed Leg, London/NY Killzones; Layer 3: Volume Spike/Cooling, RSI Divergence, MACD Shift) strictly on CLOSED candles.
- AH AI Assistant (this chat): Answers ANY forex trading question, upcoming high/medium-impact economic news & event schedules (in PKT UTC+5), news-driven trade signals, education/strategy/risk questions, or app feature question naturally in English, Roman Urdu, or Urdu.
- Gallery Chart Photo Vision & Custom Strategy: Upload chart screenshots via "Photo" or define your own rules via "Trade According Your Strategy" ("Apply to Chart" / "Delete Strategy").
- Signals, AI PnL Dashboard, Journal, VIP Trades & Notifications: Tracks win rate and PnL across Today / Week / Month / 3 Months, with real native Mobile & Desktop notifications for AI messages, setups, VIP trades, TP/SL hits.`;

export async function runConversationalTradingChat(params: {
  message: string;
  symbol: string;
  timeframe: Timeframe;
  history: Array<{ role: 'user' | 'model'; text: string }>;
  imageBase64?: string;
  imageMimeType?: string;
}): Promise<{ reply: string; snapshot: TechnicalSnapshot; suggestedSignal?: Omit<TradeSignal, 'id' | 'tradeCode' | 'version' | 'createdAt' | 'updatedAt'> }> {
  const [snapshot, upcomingNewsContext] = await Promise.all([
    analyzeTechnicalSnapshot(params.symbol, params.timeframe),
    buildUpcomingNewsContext(params.symbol),
  ]);
  const inst = INSTRUMENTS.find((i) => i.symbol === snapshot.symbol) || INSTRUMENTS[0];
  const adminCfg = getAdminSettings();
  const savedStrategy = getUserCustomStrategy();
  const appliedStrategy =
    savedStrategy && savedStrategy.appliedToChart && savedStrategy.rules.trim()
      ? savedStrategy
      : null;

  const hasImage = Boolean(params.imageBase64 && params.imageBase64.length > 20);
  const wantsSetup = isExplicitSetupRequest(params.message, hasImage);

  const historyText = params.history
    .slice(-8)
    .map((h) => `${h.role === 'user' ? 'Trader' : 'AH AI'}: ${h.text}`)
    .join('\n');

  const strategyBlock = appliedStrategy
    ? `\nACTIVE TRADER CUSTOM STRATEGY APPLIED TO CHART ("${appliedStrategy.name}"):
${appliedStrategy.rules}
Follow these strategy rules as primary logic whenever evaluating setups.\n`
    : '';

  const activeExisting = findActiveSignalForSetup(snapshot.symbol, params.timeframe);
  if (!hasImage && wantsSetup && activeExisting) {
    const invCheck = checkSignalStructuralInvalidation(activeExisting, snapshot);
    if (!invCheck.invalidated) {
      return {
        reply: `Setup Locked (${activeExisting.tradeCode} ${activeExisting.direction} @ ${activeExisting.entry}, SL ${activeExisting.stopLoss}, TP1 ${activeExisting.tp1}, TP2 ${activeExisting.tp2}, TP3 ${activeExisting.tp3}). This active setup is still valid and has not hit SL/TP or invalidated structurally (${activeExisting.management?.managementNote || 'Monitoring live price'}). AH TRADING will not flip directions until this setup completes or invalidates.`,
        snapshot,
      };
    }
  }

  if (wantsSetup) {
    const setupContext = `${buildInstitutionalSnapshotPrompt(snapshot, inst.name)}
${upcomingNewsContext}
${strategyBlock}
Recent Conversation:
${historyText || '(New conversation)'}

Trader Question: ${params.message || 'Please analyze this chart screenshot and tell me the trade setup.'}`;

    const imageRules = hasImage
      ? `\nIMAGE / GALLERY SCREENSHOT ANALYSIS RULES:
- The trader attached a chart/gallery photo. Carefully inspect the image: identify the asset/timeframe shown, candlestick structure, trend, Support/Resistance, EMAs/indicators, order blocks/FVG, and exact price zones visible in the photo.
- In "reply", give a clear, complete visual trade answer (BUY / SELL / WAIT, Entry, SL, TP1/TP2, and why) based on what you see in the photo${appliedStrategy ? ` AND the trader's applied strategy "${appliedStrategy.name}"` : ''}.
- IMPORTANT: Only populate structured JSON direction as LONG or SHORT if the chart screenshot matches ${snapshot.symbol} near current price (${snapshot.price}). If the uploaded photo shows a different pair or different price range, explain the photo trade fully in "reply" and set JSON "direction" to "NO_TRADE" so the live ${snapshot.symbol} terminal signal is not overwritten by another pair's price.`
      : '';

    const minChatRR = snapshot.timeframe === '1m' || snapshot.timeframe === '5m' ? 1.5 : 2.0;
    if (!hasConfiguredAiBackend()) {
      const fb = buildDeterministicFallbackSignal({
        snapshot,
        decimals: inst.decimals,
        pipSize: inst.pipSize,
        customStrategyActive: Boolean(appliedStrategy),
        customStrategyName: appliedStrategy?.name,
        unavailableReason: 'Deterministic Institutional Engine',
      });
      return {
        reply: `${fb.direction} (${fb.confirmationStatus}) · ${snapshot.symbol} ${snapshot.timeframe} @ ${snapshot.price}\nEntry: ${fb.entry} | SL: ${fb.stopLoss} | TP1: ${fb.tp1} | TP2: ${fb.tp2} | TP3: ${fb.tp3} (R:R 1:${fb.riskReward})\n${fb.reasonForEntry}`,
        snapshot,
        suggestedSignal: hasImage && fb.direction === 'NO_TRADE' ? undefined : {
          ...fb,
          ...(appliedStrategy ? { strategyId: appliedStrategy.id, strategyName: appliedStrategy.name } : {}),
        },
      };
    }

    try {
      const rawChatJson = await invokeActiveAiText({
        systemInstruction: `You are AH TRADING's senior institutional trading assistant powered by AH TRADERS.
Analyze ONLY the verified live & CLOSED candle OHLC (Islamabad PKT UTC+5), Master Multi-Strategy Telemetry (1H->15m->5m/1m MTF, EMA 8/13 & 9/21 cross+retest, 200 EMA, BBMA Oma Ally [LWMA 5/10 High & Low, EMA 50 Daily, BB(20,2) Extreme/MHV/CSDC/CSM/Re-Entry & REE H4->H1->M15], S/R A-B-C & Breakout+Retest, Daily Pivots, Fibonacci 38.2/50/61.8%, SMC+ICT 3-Act Sweep->Displacement->OB/FVG 50% MT / OTE 62-79% / Killzones, Candle Psychology, Chart Patterns, VWAP SD, Bollinger, Volume, RSI Div, News Wait-and-React), Market Data Confluence (Open Interest, Funding Rate, Retail vs Top L/S Ratio, Order Book Liquidity, Real Liquidations, Estimated Liquidation Heatmap targets clearly labeled as analytical estimates — NEVER resting orders, Real CVD — clearly noting when unavailable or stale without counting stale metrics as confirmations), and economic news risk provided${hasImage ? ' together with the uploaded gallery chart screenshot' : ''}. NEVER confirm trades from unfinished candle wicks, NEVER auto-execute live trades, NEVER force BUY/SELL if Technicals and Market Data strongly conflict (REJECT -> NO_TRADE), and NEVER fabricate prices or derivatives metrics.${imageRules}
If the trader writes in Roman Urdu or English, respond clearly in a matching natural tone, stating whether the setup is CONFIRMED on closed candle or a PENDING LIMIT R:R ZONE at Overhead Resistance (SHORT) / Key Support (LONG) or NO_TRADE due to conflict, highlighting Technical + SMC + Price Action + Market Data confirmations, conflicts, and effect on entry (Accept/Delay/Reject), plus Reason for Entry, Reason for Stop Loss, and invalidation.
Output ONE high-conviction setup using tight structural SL + buffer. If immediate price lacks trigger and Market Data does not reject, place the Pending Limit R:R at nearest Overhead Resistance (SHORT) or Key Support (LONG) with R:R >= 1:${minChatRR}. For LONG: stopLoss < entry < tp1 < tp2 < tp3. For SHORT: stopLoss > entry > tp1 > tp2 > tp3. Round prices to ${inst.decimals} decimals.
Return valid JSON with keys: reply, direction ("LONG"|"SHORT"|"NO_TRADE"), entry, stopLoss, tp1, tp2, tp3, riskReward, selectedMethodology, candleConfirmationType, higherTimeframeBias, entryTimeframe, reasonForEntry, reasonForStopLoss, analysisSummary, evidence (string[]), invalidationCondition.
${adminCfg.aiSystemNotes ? `Admin Notes: ${adminCfg.aiSystemNotes}` : ''}`,
        prompt: setupContext,
        primaryModel: adminCfg.aiModel || 'gemini-4-hydrogen',
        thinkingLevel: adminCfg.aiThinkingLevel,
        expectJson: true,
        imageBase64: params.imageBase64,
        imageMimeType: params.imageMimeType,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: { type: Type.STRING },
            direction: { type: Type.STRING, enum: ['LONG', 'SHORT', 'NO_TRADE'] },
            entry: { type: Type.NUMBER },
            stopLoss: { type: Type.NUMBER },
            tp1: { type: Type.NUMBER },
            tp2: { type: Type.NUMBER },
            tp3: { type: Type.NUMBER },
            riskReward: { type: Type.NUMBER },
            selectedMethodology: { type: Type.STRING },
            candleConfirmationType: { type: Type.STRING },
            higherTimeframeBias: { type: Type.STRING },
            entryTimeframe: { type: Type.STRING },
            reasonForEntry: { type: Type.STRING },
            reasonForStopLoss: { type: Type.STRING },
            analysisSummary: { type: Type.STRING },
            evidence: { type: Type.ARRAY, items: { type: Type.STRING } },
            invalidationCondition: { type: Type.STRING },
          },
          required: [
            'reply',
            'direction',
            'entry',
            'stopLoss',
            'tp1',
            'tp2',
            'tp3',
            'riskReward',
            'selectedMethodology',
            'candleConfirmationType',
            'higherTimeframeBias',
            'reasonForEntry',
            'reasonForStopLoss',
            'analysisSummary',
            'evidence',
            'invalidationCondition',
          ],
        },
      });

      const parsed = safeParseJsonObject(rawChatJson || '{}') as Partial<{
        reply: string;
        direction: 'LONG' | 'SHORT' | 'NO_TRADE';
        entry: number;
        stopLoss: number;
        tp1: number;
        tp2: number;
        tp3: number;
        riskReward: number;
        selectedMethodology: string;
        candleConfirmationType: string;
        higherTimeframeBias: string;
        entryTimeframe: string;
        reasonForEntry: string;
        reasonForStopLoss: string;
        analysisSummary: string;
        evidence: string[];
        invalidationCondition: string;
      }>;

      const normalized = validateAndNormalizeSignal({
        parsed,
        snapshot,
        decimals: inst.decimals,
        pipSize: inst.pipSize,
        customStrategyActive: Boolean(appliedStrategy),
      });

      const suggestedSignal =
        hasImage && normalized.direction === 'NO_TRADE'
          ? undefined
          : {
              ...normalized,
              ...(appliedStrategy
                ? {
                    strategyId: appliedStrategy.id,
                    strategyName: appliedStrategy.name,
                  }
                : {}),
            };

      return {
        reply: parsed.reply || normalized.analysisSummary,
        snapshot,
        suggestedSignal,
      };
    } catch (chatErr) {
      const fb = buildDeterministicFallbackSignal({
        snapshot,
        decimals: inst.decimals,
        pipSize: inst.pipSize,
        customStrategyActive: Boolean(appliedStrategy),
        customStrategyName: appliedStrategy?.name,
        unavailableReason: chatErr instanceof Error ? chatErr.message.slice(0, 80) : 'Institutional TA Fallback',
      });
      return {
        reply: `${fb.direction} (${fb.confirmationStatus}) · ${snapshot.symbol} ${snapshot.timeframe} @ ${snapshot.price}\nEntry: ${fb.entry} | SL: ${fb.stopLoss} | TP1: ${fb.tp1} | TP2: ${fb.tp2} | TP3: ${fb.tp3}\n${fb.analysisSummary}`,
        snapshot,
        suggestedSignal: hasImage && fb.direction === 'NO_TRADE' ? undefined : fb,
      };
    }
  }

  // General conversation, upcoming events/news briefing, Forex trading education, risk management, market info & AH TRADING app feature Q&A
  const lightMarketContext = `Active Chart Reference (use ONLY if relevant to the user's question):
- Pair: ${snapshot.symbol} (${inst.name}) | Timeframe: ${snapshot.timeframe} | Live Price: ${snapshot.price} (${snapshot.source} at ${snapshot.timestamp})
- Trend: ${snapshot.structure.trend} | RSI14: ${snapshot.rsi14 ?? 'N/A'} | EMA20/50/100/200/500: ${snapshot.ema20 ?? 'N/A'} / ${snapshot.ema50 ?? 'N/A'} / ${snapshot.ema100 ?? 'N/A'} / ${snapshot.ema200 ?? 'N/A'} / ${snapshot.ema500 ?? 'N/A'}
- Killzone: ${snapshot.smcPlaybook?.killzoneStatus.sessionName ?? 'N/A'} | Next Candle Close (PKT): ${snapshot.closedCandleConfirmation?.formingBarClosesAtPKT ?? 'N/A'} (in ${snapshot.closedCandleConfirmation?.secondsUntilCandleClose ?? 0}s)
- News Risk: ${snapshot.methodologies?.newsRisk.warning || 'None'}
${snapshot.marketIntelligence ? `- Derivatives & Market Data:\n${snapshot.marketIntelligence.compactSummary}\n` : ''}${appliedStrategy ? `- Applied Custom Strategy: "${appliedStrategy.name}" (${appliedStrategy.rules})\n` : ''}
${upcomingNewsContext}`;

  if (!hasConfiguredAiBackend()) {
    return {
      reply: `${snapshot.symbol} (${snapshot.timeframe}) Live Feed Summary: Price ${snapshot.price} (${snapshot.source}) · Trend ${snapshot.structure.trend} · RSI14 ${snapshot.rsi14 ?? 'N/A'} · Decision: ${snapshot.confluence?.decision || 'WAIT'} (${snapshot.confluence?.confidenceScore ?? 50}% conf).\n\n${upcomingNewsContext}\n\nNote: Running on live Market Feed + Deterministic Institutional Engine.`,
      snapshot,
    };
  }

  const conversationalPrompt = `${lightMarketContext}
Recent Conversation:
${historyText || '(New conversation)'}

User Message: ${params.message}`;

  try {
    const replyText = await invokeActiveAiText({
      systemInstruction: `You are AH AI Assistant inside AH TRADING (powered by AH TRADERS) — a knowledgeable, friendly, and clear Forex & Financial Markets Mentor as well as the official AH TRADING App Guide.

CRITICAL BEHAVIOR RULES:
1. Answer the user's ACTUAL question directly, thoroughly, and clearly in the SAME language/style the user used (Roman Urdu, Urdu, or English).
2. DO NOT force or invent a trade setup (no Entry / SL / TP1 / TP2 / TP3 / "NO_TRADE" / "WAITING FOR CANDLE CLOSE" template) unless the user specifically asked for a trade setup, signal, or current price direction.
3. If the user asks about UPCOMING NEWS, ECONOMIC EVENTS, CALENDAR, CPI, NFP, FOMC, or market-moving releases:
   - List the relevant upcoming events from the Verified Live Economic Calendar above with exact Islamabad PKT time, Currency, Impact level (HIGH/MEDIUM), Forecast, and Previous (never fabricate fake events).
   - Explain clearly what bullish vs bearish deviation could mean for USD, Gold (XAUUSD), and Forex pairs, plus volatility/spread caution before high-impact releases.
   - Mention that if they want a live signal based on upcoming news + chart confluence, they can ask "news ke mutabiq signal do".
4. If the user asks about Forex trading concepts (e.g., pips, lot size, leverage, margin, spreads, sessions in PKT, risk management, SMC/ICT, Wyckoff, EMA, RSI, trading psychology), give a clear, practical explanation with examples.
5. If the user asks about any AH TRADING app feature (Candles + Line chart, 11 drawing categories, Chart Navigation Controls, custom strategy, gallery photo upload, notifications, journal, VIP trades), answer accurately using the Platform Reference below.
6. Quote ONLY verified live prices and calendar values from the context above. Never guarantee profits. Keep formatting clean and readable.

${AH_TRADING_PLATFORM_GUIDE}
${adminCfg.aiSystemNotes ? `\nAdmin Notes: ${adminCfg.aiSystemNotes}` : ''}`,
      prompt: conversationalPrompt,
      primaryModel: adminCfg.aiModel || 'gemini-4-hydrogen',
      thinkingLevel: 'LOW',
      expectJson: false,
      imageBase64: hasImage ? params.imageBase64 : undefined,
      imageMimeType: hasImage ? params.imageMimeType : undefined,
    });

    return {
      reply: replyText || 'Main aapki madad ke liye hazir hoon — aap Forex trading, app features, ya kisi pair ke trade setup ke baare mein pooch sakte hain.',
      snapshot,
    };
  } catch {
    return {
      reply: `${snapshot.symbol} (${snapshot.timeframe}) Live Market Snapshot: Price ${snapshot.price} (${snapshot.source}) · Structure ${snapshot.structure.trend} · RSI14 ${snapshot.rsi14 ?? 'N/A'} · Confluence ${snapshot.confluence?.decision || 'WAIT'} (${snapshot.confluence?.confidenceScore ?? 50}%).\n\n${upcomingNewsContext}`,
      snapshot,
    };
  }
}
