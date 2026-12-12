import type { TechnicalSnapshot, VipMember } from '../types/trading';

const TRADER_ACCOUNT_KEY_STORAGE = 'ah_trader_account_key_v1';

// Session token kept strictly in JS memory (never localStorage or sessionStorage).
let sessionToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function getOrCreateTraderAccountKey(): string {
  try {
    const existing = localStorage.getItem(TRADER_ACCOUNT_KEY_STORAGE);
    if (existing && existing.trim().length >= 12) {
      return existing.trim();
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `ah-${crypto.randomUUID()}`
        : `ah-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
    localStorage.setItem(TRADER_ACCOUNT_KEY_STORAGE, generated);
    return generated;
  } catch {
    return 'ah-ephemeral-device';
  }
}

export function setSessionToken(token: string | null): void {
  sessionToken = token;
}

export function getSessionToken(): string | null {
  return sessionToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const inflightGetRequests = new Map<string, Promise<unknown>>();
const inflightAiAnalyzeRequests = new Map<string, Promise<unknown>>();

function extractSingleFlightKey(url: string, options: RequestInit): { map: Map<string, Promise<unknown>>; key: string } | null {
  const method = (options.method || 'GET').toUpperCase();
  if (method === 'GET' && !options.signal) {
    return { map: inflightGetRequests, key: `${sessionToken ? 'auth' : 'anon'}:${url}` };
  }
  if (method === 'POST' && url === '/api/ai/analyze' && !options.signal && typeof options.body === 'string') {
    return { map: inflightAiAnalyzeRequests, key: `${sessionToken ? 'auth' : 'anon'}:${url}:${options.body}` };
  }
  return null;
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const dedup = extractSingleFlightKey(url, options);
  if (dedup) {
    const existing = dedup.map.get(dedup.key);
    if (existing) {
      return existing as Promise<T>;
    }
  }

  const execute = async (): Promise<T> => {
    const isPinLoginEndpoint = url.startsWith('/api/auth/pin');
    const isAiEndpoint = url.startsWith('/api/ai/');
    const isBacktestRun = url.startsWith('/api/backtest/run');
    const isGetMethod = !options.method || options.method.toUpperCase() === 'GET';
    // Never blind-retry AI/backtest POST mutations multiple times; only retry idempotent GETs
    const maxAttempts = isGetMethod ? 3 : 1;
    const timeoutMs = isAiEndpoint ? 40_000 : isBacktestRun ? 65_000 : 22_000;

    let lastError: Error | null = null;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const requestToken = sessionToken;
      const headers = new Headers(options.headers || {});
      if (requestToken) {
        headers.set('Authorization', `Bearer ${requestToken}`);
      }
      if (!headers.has('Accept')) {
        headers.set('Accept', 'application/json');
      }
      if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
        headers.set('Content-Type', 'application/json');
      }

      const backoffMs = Math.min(2200, 450 * Math.pow(1.7, attempt)) + Math.floor(Math.random() * 200);

      let res: Response;
      try {
        res = await fetch(url, {
          ...options,
          credentials: 'same-origin',
          cache: 'no-store',
          signal: options.signal ?? AbortSignal.timeout(timeoutMs),
          headers,
        });
      } catch (err) {
        const isTimeout =
          err instanceof Error && (err.name === 'TimeoutError' || /timeout|aborted/i.test(err.message));
        lastError = new Error(
          isTimeout
            ? 'Reconnecting to Provider — request timed out waiting for market data. Please retry.'
            : 'Reconnecting to Provider — network interruption detected. Please retry.'
        );
        if (attempt < maxAttempts - 1) {
          await sleep(backoffMs);
          continue;
        }
        throw lastError;
      }

      const refreshedToken = res.headers.get('X-Session-Token');
      if (res.ok && refreshedToken && sessionToken === requestToken) {
        sessionToken = refreshedToken;
      }

      const rawText = await res.text();
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const looksHtml =
        contentType.includes('text/html') ||
        rawText.trimStart().startsWith('<');

      if (looksHtml) {
        if (attempt < maxAttempts - 1) {
          await sleep(backoffMs);
          continue;
        }
        throw new Error(
          'Provider Temporarily Unavailable — Market Feed server returned an unexpected proxy response. Reconnecting...'
        );
      }

      if ((res.status === 502 || res.status === 503 || res.status === 504 || res.status === 429) && attempt < maxAttempts - 1) {
        await sleep(backoffMs);
        continue;
      }

      let data: Record<string, unknown> = {};
      let parsedJsonOk = true;
      if (rawText) {
        try {
          data = JSON.parse(rawText) as Record<string, unknown>;
        } catch {
          parsedJsonOk = false;
          if (!res.ok) {
            if (attempt < maxAttempts - 1 && (res.status >= 500 || res.status === 408)) {
              await sleep(backoffMs);
              continue;
            }
            throw new Error(`Provider Temporarily Unavailable (${res.status})`);
          }
          throw new Error('Provider Temporarily Unavailable — malformed server response. Please retry.');
        }
      }

      const isTerminalSessionExpiry =
        !isPinLoginEndpoint &&
        parsedJsonOk &&
        contentType.includes('application/json') &&
        (data?.code === 'SESSION_EXPIRED' ||
          data?.code === 'AUTH_REQUIRED' ||
          data?.error === 'Session expired or invalid' ||
          data?.error === 'Authentication required');

      if (res.status === 401 && isTerminalSessionExpiry) {
        if (requestToken && sessionToken === requestToken) {
          sessionToken = null;
          unauthorizedHandler?.();
        }
        throw new Error('Session expired. Please enter PIN to unlock again.');
      }

      if (!res.ok) {
        const errMsg = typeof data?.error === 'string' ? data.error : `Provider Temporarily Unavailable (${res.status})`;
        throw new Error(errMsg);
      }
      return data as T;
    }

    throw lastError || new Error('Provider Temporarily Unavailable. Please retry.');
  };

  if (!dedup) {
    return execute();
  }

  const promise = execute().finally(() => {
    dedup.map.delete(dedup.key);
  });
  dedup.map.set(dedup.key, promise);
  return promise;
}

export function formatSnapshotFeedBanner(snapshot?: TechnicalSnapshot | null): string {
  return snapshot?.providerDiagnostics?.feedMessage || 'Market Feed Connected';
}

export interface RestoreSessionResult {
  authenticated: boolean;
  token?: string;
  session?: { sub: string; role: 'TRADER' | 'ADMIN'; displayName: string };
  member?: VipMember;
}

export async function restoreSession(): Promise<RestoreSessionResult> {
  try {
    const res = await fetch('/api/auth/restore', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(12_000),
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ accountKey: getOrCreateTraderAccountKey() }),
    });
    if (!res.ok) return { authenticated: false };
    const data = (await res.json()) as RestoreSessionResult;
    if (data?.authenticated && data.token && data.session) {
      sessionToken = data.token;
      return data;
    }
    return { authenticated: false };
  } catch {
    return { authenticated: false };
  }
}

export async function logoutSession(revokeAll = false): Promise<void> {
  const token = sessionToken;
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(8_000),
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ revokeAll }),
    });
  } catch {
    // Clear client memory token even if offline
  } finally {
    sessionToken = null;
  }
}
