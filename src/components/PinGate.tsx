import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { VipMember } from '../types/trading';
import { apiFetch, getOrCreateTraderAccountKey, setSessionToken } from '../lib/api';
import { auth } from '../lib/firebase';
import ahTradingLogo from '../assets/images/ah_trading_logo_1795967832410.jpg';
import { PWAInstallButton } from './PWAInstallButton';

interface PinGateProps {
  notice?: string;
  onUnlocked: (
    session: { sub: string; role: 'TRADER' | 'ADMIN'; displayName: string },
    member?: VipMember
  ) => void;
}

export default function PinGate({ notice, onUnlocked }: PinGateProps) {
  const [pin, setPin] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pin.trim() || loading) return;
    setLoading(true);
    setError('');
    try {
      const fbUser = auth.currentUser;
      const res = await apiFetch<{
        token: string;
        session: { sub: string; role: 'TRADER' | 'ADMIN'; displayName: string };
        member?: VipMember;
      }>('/api/auth/pin', {
        method: 'POST',
        body: JSON.stringify({
          pin: pin.trim(),
          accountKey: getOrCreateTraderAccountKey(),
          rememberMe,
          firebaseUid: fbUser?.uid || undefined,
          email: fbUser?.email || undefined,
          displayName: fbUser?.displayName || undefined,
        }),
      });
      setSessionToken(res.token);
      onUnlocked(res.session, res.member);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'WRONG PIN');
      setPin('');
    } finally {
      setLoading(false);
    }
  };

  const showReloadButton = error.toLowerCase().includes('reload');

  return (
    <div className="min-h-screen w-full bg-[#050505] text-[#F5F5F5] flex flex-col items-center justify-center px-6">
      <div className="w-full max-w-sm border border-[#302719] bg-[#0D0D0D] p-8 rounded-lg shadow-2xl">
        <div className="mb-8 text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-xl bg-[#050505] border border-[#D4AF37]/50 mb-4 overflow-hidden shadow-lg">
            <img
              src={ahTradingLogo}
              alt="AH TRADING"
              className="w-full h-full object-cover"
            />
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F5D76E]">
            AH TRADING
          </h1>
          <p className="mt-1 text-xs tracking-wide text-[#A6A6A6]">
            Powered by AH TRADERS
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {notice && !error && (
            <div className="py-2 px-3 rounded-md bg-[#1A1710] border border-[#D4AF37]/40 text-[#F5D76E] text-xs text-center">
              {notice}
            </div>
          )}

          <div>
            <label htmlFor="access-pin" className="block text-xs font-medium text-[#A6A6A6] mb-2">
              Access PIN
            </label>
            <input
              id="access-pin"
              type="password"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="••••"
              maxLength={12}
              className="w-full h-12 px-4 rounded-md bg-[#050505] border border-[#302719] text-[#F5F5F5] text-center font-mono text-lg tracking-[0.35em] focus:outline-none focus:border-[#D4AF37] transition-colors"
            />
          </div>

          <label className="flex items-center gap-2.5 text-xs text-[#C8C8C8] select-none cursor-pointer">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className="w-4 h-4 rounded accent-[#D4AF37] cursor-pointer"
            />
            <span>Remember Me on this device (Auto-Login 30 days)</span>
          </label>

          {error && (
            <div
              role="alert"
              className="py-2.5 px-3 rounded-md bg-[#FF4D5A]/10 border border-[#FF4D5A]/40 text-[#FF4D5A] text-xs font-mono text-center font-medium space-y-2"
            >
              <div>{error}</div>
              {showReloadButton && (
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="px-3 py-1 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] font-sans text-xs font-semibold cursor-pointer"
                >
                  Reload Page
                </button>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || pin.trim().length === 0}
            className="w-full h-11 rounded-md bg-[#D4AF37] hover:bg-[#F5D76E] disabled:opacity-40 disabled:cursor-not-allowed text-[#050505] text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>{loading ? 'Verifying...' : 'Unlock Terminal'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="mt-5 pt-4 border-t border-[#302719] flex items-center justify-between gap-2">
          <span className="text-[11px] text-[#A6A6A6]">Mobile &amp; Desktop App</span>
          <PWAInstallButton compact />
        </div>
      </div>
    </div>
  );
}
