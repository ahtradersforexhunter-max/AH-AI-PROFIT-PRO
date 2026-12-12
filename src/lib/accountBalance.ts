import type { JournalEntry } from '../types/trading';

const ACCOUNT_BALANCE_KEY = 'ah_user_account_balance_v1';
const DEFAULT_ACCOUNT_BALANCE = 1000;
export const ACCOUNT_BALANCE_EVENT = 'ah:account-balance-changed';

export function loadUserAccountBalance(): number {
  try {
    const raw = localStorage.getItem(ACCOUNT_BALANCE_KEY);
    if (raw !== null) {
      const n = Number(raw);
      if (Number.isFinite(n) && n > 0) return n;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_ACCOUNT_BALANCE;
}

export function saveUserAccountBalance(amount: number): number {
  const safe = Number.isFinite(amount) && amount > 0 ? Number(amount.toFixed(2)) : DEFAULT_ACCOUNT_BALANCE;
  try {
    localStorage.setItem(ACCOUNT_BALANCE_KEY, String(safe));
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<number>(ACCOUNT_BALANCE_EVENT, { detail: safe }));
  }
  return safe;
}

export function subscribeUserAccountBalance(callback: (balance: number) => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const onCustom = (e: Event) => {
    const next = (e as CustomEvent<number>).detail;
    if (typeof next === 'number' && Number.isFinite(next) && next > 0) {
      callback(next);
    } else {
      callback(loadUserAccountBalance());
    }
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === ACCOUNT_BALANCE_KEY) {
      callback(loadUserAccountBalance());
    }
  };
  window.addEventListener(ACCOUNT_BALANCE_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(ACCOUNT_BALANCE_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}

export interface MonthlyJournalSummary {
  monthLabel: string;
  monthlyNetPnl: number;
  monthlyPct: number;
  monthlyWins: number;
  monthlyLosses: number;
  monthlyClosedCount: number;
  monthlyWinRate: number;
  status: 'PROFIT' | 'LOSS' | 'BREAKEVEN';
}

export function computeMonthlyJournalStats(
  journal: JournalEntry[],
  accountBalance: number
): MonthlyJournalSummary {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const monthLabel = now.toLocaleString('en-US', { month: 'long', year: 'numeric' });
  const closed = journal.filter((j) => {
    if (j.outcome === 'OPEN') return false;
    const d = new Date(j.createdAt);
    return !Number.isNaN(d.getTime()) && d.getFullYear() === y && d.getMonth() === m;
  });
  let net = 0;
  let wins = 0;
  let losses = 0;
  for (const j of closed) {
    if (j.outcome === 'WIN') wins += 1;
    else if (j.outcome === 'LOSS') losses += 1;
    if (typeof j.pnl === 'number' && Number.isFinite(j.pnl)) {
      net += j.pnl;
    } else if (typeof j.rMultiple === 'number' && Number.isFinite(j.rMultiple)) {
      net += accountBalance * 0.01 * j.rMultiple;
    }
  }
  const monthlyNetPnl = Number(net.toFixed(2));
  const monthlyPct = accountBalance > 0 ? Number(((monthlyNetPnl / accountBalance) * 100).toFixed(2)) : 0;
  const decided = wins + losses;
  const monthlyWinRate = decided > 0 ? Math.round((wins / decided) * 100) : 0;
  const status: MonthlyJournalSummary['status'] =
    monthlyNetPnl > 0.005 ? 'PROFIT' : monthlyNetPnl < -0.005 ? 'LOSS' : 'BREAKEVEN';

  return {
    monthLabel,
    monthlyNetPnl,
    monthlyPct,
    monthlyWins: wins,
    monthlyLosses: losses,
    monthlyClosedCount: closed.length,
    monthlyWinRate,
    status,
  };
}
