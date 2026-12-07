import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as db from './db';
import type { Household, HouseholdChoice, Member, Message, Provision } from './db';

type Toast = { title: string; sub: string } | null;

type Store = {
  ready: boolean;
  house: Household | null;
  /** Every household of the signed-in account (household switcher). */
  households: HouseholdChoice[];
  members: Member[];
  me: Member | null;
  items: Provision[];
  msgs: Message[];
  /** Current local day (YYYY-MM-DD); changes trigger a refresh of streak displays. */
  today: string;
  toast: Toast;
  reload: () => Promise<void>;
  showToast: (title: string, sub?: string) => void;
};

const Ctx = createContext<Store | null>(null);

/** Refresh period for other members' changes (the server has no push channel). */
const POLL_MS = 20_000;

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<Awaited<ReturnType<typeof db.loadAll>> | null>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [today, setToday] = useState(db.dayStr);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((title: string, sub = '') => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ title, sub });
    toastTimer.current = setTimeout(() => setToast(null), 3200);
  }, []);

  const reload = useCallback(async () => {
    const d = await db.loadAll();
    setData(d);
    setToday(db.dayStr());
    if (d.escalated.length) {
      showToast(`⏰➜🚨 Échéance dépassée : ${d.escalated.join(', ')}`, 'C’était pour hier soir : passage automatique en urgence.');
    }
  }, [showToast]);

  useEffect(() => {
    (async () => {
      try {
        await reload();
      } catch {
        /* offline or server down: the error toast is shown, the sign-in screen stays usable */
      } finally {
        setReady(true);
      }
    })();
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, [reload]);

  // API failures: tell the user; an expired session sends back to the sign-in screen
  useEffect(() => db.onApiError(e => {
    if (e.status === 401) reload().catch(() => {});
    else showToast('⚠️ Oups', e.message);
  }), [reload, showToast]);

  // Other members' taps and messages: refresh every 20 s while the app is in the foreground
  useEffect(() => {
    if (!ready) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => { timer ??= setInterval(() => { reload().catch(() => {}); }, POLL_MS); };
    const stop = () => { if (timer) clearInterval(timer); timer = null; };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', st => {
      if (st === 'active') { reload().catch(() => {}); start(); } else stop();
    });
    return () => { stop(); sub.remove(); };
  }, [ready, reload]);

  // Re-render when the calendar day changes: at local midnight, and when the app comes back
  // to the foreground (timers do not fire reliably while the app is suspended).
  useEffect(() => {
    if (!ready) return;
    const refreshIfNewDay = () => { if (db.dayStr() !== today) reload(); };
    const now = new Date();
    const msToMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();
    const timer = setTimeout(refreshIfNewDay, msToMidnight + 1000);
    const sub = AppState.addEventListener('change', st => { if (st === 'active') refreshIfNewDay(); });
    return () => { clearTimeout(timer); sub.remove(); };
  }, [ready, today, reload]);

  const value = useMemo<Store>(() => ({
    ready,
    house: data?.household ?? null,
    households: data?.households ?? [],
    members: data?.members ?? [],
    me: data?.me ?? null,
    items: data?.provisions ?? [],
    msgs: data?.messages ?? [],
    today,
    toast,
    reload,
    showToast,
  }), [ready, data, today, toast, reload, showToast]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore must be used inside <StoreProvider>');
  return s;
}
