import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as db from './db';
import { onPushReceived, setBadge, syncPush } from './push';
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
  /** Shows a tile's new state right away, before the server confirms it (the next reload has the last word). */
  patchItem: (id: string, patch: Partial<Provision>) => void;
  showToast: (title: string, sub?: string) => void;
};

const Ctx = createContext<Store | null>(null);

/**
 * Period of the change check for other members' changes. The check reads the household's version from the
 * CDN cache (no function, no database); the full state is reloaded only when the version changed. A check
 * costs only a few hundred bytes of CDN bandwidth, so it can run often: function invocations and database
 * reads depend on the number of changes, not on this period.
 */
const POLL_MS = 5_000;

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

  const patchItem = useCallback((id: string, patch: Partial<Provision>) => {
    setData(d => d && { ...d, provisions: d.provisions.map(p => (p.id === id ? { ...p, ...patch } : p)) });
  }, []);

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

  // Other members' taps and messages: check the household version every few seconds while the app is in the
  // foreground, and reload only when it changed. If the version can't be read, fall back to a reload.
  const houseId = data?.household?.id ?? null;
  // Notifications follow the household selected on this device (after a sign-in or a household switch)
  useEffect(() => { if (houseId) syncPush(); }, [houseId]);
  useEffect(() => {
    if (!ready || !houseId) return;
    let lastVersion: number | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    const check = async () => {
      try {
        const v = await db.householdVersion(houseId);
        const changed = lastVersion !== null && v !== lastVersion;
        lastVersion = v;
        if (changed) await reload();
      } catch {
        await reload().catch(() => {});
      }
    };
    const start = () => { timer ??= setInterval(() => { check(); }, POLL_MS); };
    const stop = () => { if (timer) clearInterval(timer); timer = null; };
    check(); // baseline for this household, right after its state was loaded
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', st => {
      if (st === 'active') { reload().catch(() => {}); start(); } else stop();
    });
    // Push received while the app is open: reload at once. The CDN version may not be purged yet at that
    // moment, so this reloads directly rather than checking it.
    const offPush = onPushReceived(() => { reload().catch(() => {}); });
    return () => { stop(); sub.remove(); offPush(); };
  }, [ready, houseId, reload]);

  // Icon badge: the household's emergencies + messages this member hasn't read (same count as the server's)
  const badge = data?.me
    ? data.provisions.filter(p => p.status === 'urgent').length + db.unreadCount(data.messages, data.me)
    : 0;
  useEffect(() => { setBadge(badge); }, [badge]);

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
    patchItem,
    showToast,
  }), [ready, data, today, toast, reload, patchItem, showToast]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore must be used inside <StoreProvider>');
  return s;
}
