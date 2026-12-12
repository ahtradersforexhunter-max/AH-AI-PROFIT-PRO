import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, isFirestoreUnavailableError, OperationType } from './firebase';
import type { ChartLayout, JournalEntry, PriceAlert, TradeSignal } from '../types/trading';

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export async function ensureUserProfileInFirestore(): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || isBrowserOffline()) return;
  const uid = sanitizeId(user.uid);
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        uid,
        displayName: (user.displayName || 'AH Trader').slice(0, 80),
        vipStatus: 'none',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: false }
    ).catch(async () => {
      await setDoc(
        doc(db, 'users', uid),
        {
          displayName: (user.displayName || 'AH Trader').slice(0, 80),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    });

    if (user.email) {
      await setDoc(
        doc(db, 'users', uid, 'private', 'info'),
        {
          uid,
          email: user.email.slice(0, 160),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: false }
      ).catch(() => undefined);
    }
  } catch (err) {
    if (isFirestoreUnavailableError(err)) return;
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }
}

export async function syncSignalToFirestore(signal: TradeSignal): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || isBrowserOffline()) return;
  const docId = sanitizeId(signal.id);
  const path = `tradeSignals/${docId}`;
  const docRef = doc(db, 'tradeSignals', docId);
  try {
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data();
      if (existingData?.status === 'CLOSED') return;
      await updateDoc(docRef, {
        status: signal.status,
        version: Math.max(1, Math.floor(signal.version || 1)),
        updatedAt: serverTimestamp(),
      });
      return;
    }

    await setDoc(docRef, {
      tradeCode: (signal.tradeCode || 'AH-TRD-1000').slice(0, 40),
      version: Math.max(1, Math.floor(signal.version || 1)),
      ownerId: sanitizeId(user.uid),
      symbol: (signal.symbol || 'XAUUSD').slice(0, 20),
      direction: signal.direction,
      timeframe: (signal.timeframe || '1H').slice(0, 10),
      entry: Number(signal.entry || 0),
      stopLoss: Number(signal.stopLoss || 0),
      tp1: Number(signal.tp1 || 0),
      tp2: Number(signal.tp2 || 0),
      tp3: Number(signal.tp3 || 0),
      riskReward: Number(signal.riskReward || 0),
      status: signal.status,
      confirmationStatus: signal.confirmationStatus || 'NO_TRADE',
      entryCandleTime: (signal.entryCandleTime || '').slice(0, 80),
      candleClosingPrice: Number(signal.candleClosingPrice ?? signal.entry ?? 0),
      candleConfirmationType: (signal.candleConfirmationType || '').slice(0, 140),
      slDistanceText: (signal.slDistanceText || '').slice(0, 40),
      entryTimeframe: (signal.entryTimeframe || signal.timeframe || '1H').slice(0, 40),
      higherTimeframeBias: (signal.higherTimeframeBias || '').slice(0, 160),
      reasonForEntry: (signal.reasonForEntry || '').slice(0, 1200),
      reasonForStopLoss: (signal.reasonForStopLoss || '').slice(0, 800),
      analysisSummary: (signal.analysisSummary || 'AI market structure analysis.').slice(0, 4000),
      invalidationCondition: (signal.invalidationCondition || 'Structural invalidation').slice(0, 800),
      dataSource: (signal.dataSource || 'OANDA FX Spot').slice(0, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    if (isFirestoreUnavailableError(err)) return;
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function syncJournalToFirestore(entry: JournalEntry): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || isBrowserOffline()) return;
  const docId = sanitizeId(entry.id);
  const path = `journalEntries/${docId}`;
  const docRef = doc(db, 'journalEntries', docId);
  try {
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      await updateDoc(docRef, {
        exitPrice: Number(entry.exitPrice),
        pnl: Number(entry.pnl),
        rMultiple: Number(entry.rMultiple),
        outcome: entry.outcome,
        setupTag: (entry.setupTag || '').slice(0, 80),
        notes: (entry.notes || '').slice(0, 2000),
        updatedAt: serverTimestamp(),
      });
      return;
    }

    await setDoc(docRef, {
      ownerId: sanitizeId(user.uid),
      symbol: entry.symbol.slice(0, 20),
      direction: entry.direction,
      entryPrice: Number(entry.entryPrice),
      exitPrice: Number(entry.exitPrice),
      lotSize: Number(entry.lotSize),
      pnl: Number(entry.pnl),
      rMultiple: Number(entry.rMultiple),
      outcome: entry.outcome,
      timeframe: entry.timeframe.slice(0, 10),
      setupTag: (entry.setupTag || '').slice(0, 80),
      notes: (entry.notes || '').slice(0, 2000),
      tradeDate: entry.tradeDate.slice(0, 32),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    if (isFirestoreUnavailableError(err)) return;
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function syncAlertToFirestore(alert: PriceAlert): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || isBrowserOffline()) return;
  const docId = sanitizeId(alert.id);
  const path = `priceAlerts/${docId}`;
  try {
    await setDoc(doc(db, 'priceAlerts', docId), {
      ownerId: sanitizeId(user.uid),
      symbol: alert.symbol.slice(0, 20),
      condition: alert.condition,
      targetPrice: Number(alert.targetPrice),
      status: alert.status,
      note: (alert.note || '').slice(0, 240),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    if (isFirestoreUnavailableError(err)) return;
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function syncLayoutToFirestore(layout: ChartLayout): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || isBrowserOffline()) return;
  const docId = sanitizeId(layout.id);
  const path = `chartLayouts/${docId}`;
  try {
    await setDoc(doc(db, 'chartLayouts', docId), {
      ownerId: sanitizeId(user.uid),
      name: layout.name.slice(0, 60),
      symbol: layout.symbol.slice(0, 20),
      timeframe: layout.timeframe.slice(0, 10),
      indicatorsJson: JSON.stringify(layout.indicators).slice(0, 2000),
      drawingsJson: JSON.stringify(layout.drawings).slice(0, 16000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    if (isFirestoreUnavailableError(err)) return;
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function loadUserSignalsFromFirestore(): Promise<TradeSignal[]> {
  const user = auth.currentUser;
  if (!user || isBrowserOffline()) return [];
  try {
    const q = query(collection(db, 'tradeSignals'), where('ownerId', '==', sanitizeId(user.uid)));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        tradeCode: data.tradeCode,
        version: data.version,
        symbol: data.symbol,
        direction: data.direction,
        timeframe: data.timeframe,
        entry: data.entry,
        stopLoss: data.stopLoss,
        tp1: data.tp1,
        tp2: data.tp2,
        tp3: data.tp3,
        riskReward: data.riskReward,
        status: data.status,
        analysisSummary: data.analysisSummary,
        evidence: [],
        invalidationCondition: data.invalidationCondition,
        dataSource: data.dataSource,
        marketTimestamp: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        saved: true,
      } as TradeSignal;
    });
  } catch (err) {
    if (isFirestoreUnavailableError(err)) return [];
    handleFirestoreError(err, OperationType.LIST, 'tradeSignals');
  }
}
