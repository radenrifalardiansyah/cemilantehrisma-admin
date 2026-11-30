'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { isWindowTab } from '@/lib/ui-layout';

// Menu yang terakhir dibuka (per pengguna, hanya di perangkat ini) untuk kartu Sambutan ("Lanjutkan pekerjaan").
// Disimpan di localStorage `ui-recent-tabs:<username>`: array {tab, ts} terbaru dulu, unik per tab, maks MAX_RECENT. Data dari penyimpanan tidak dipercaya.
export interface RecentTab { tab: string; ts: number /* ms epoch */ }
export const MAX_RECENT = 8;
export const RECENT_EVENT = 'ui-recent-tabs-changed';
export const recentTabsKey = (username: string) => `ui-recent-tabs:${username}`;

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;
const defaultStorage = (): StorageLike | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

const MIN_TS = 946684800000;                 // 2000-01-01
const FUTURE_SKEW_MS = 24 * 3600 * 1000;

/** Baca toleran: bukan array/rusak -> []; id yang bukan tab berjendela dikenal dan ts tak masuk akal dibuang; unik per tab (terbaru menang); terbaru dulu; maks 8. */
export function parseRecentTabs(raw: unknown, now: number = Date.now()): RecentTab[] {
  let v: unknown = raw;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return []; } }
  if (!Array.isArray(v)) return [];
  const best = new Map<string, number>();
  for (const x of v) {
    if (!x || typeof x !== 'object') continue;
    const { tab, ts } = x as { tab?: unknown; ts?: unknown };
    if (typeof tab !== 'string' || !isWindowTab(tab)) continue;
    if (typeof ts !== 'number' || !Number.isFinite(ts) || ts < MIN_TS || ts > now + FUTURE_SKEW_MS) continue;
    if (!best.has(tab) || ts > best.get(tab)!) best.set(tab, ts);
  }
  return [...best.entries()].map(([tab, ts]) => ({ tab, ts })).sort((a, b) => b.ts - a.ts).slice(0, MAX_RECENT);
}

export function readRecentTabs(username: string, storage: StorageLike | null = defaultStorage(), now: number = Date.now()): RecentTab[] {
  try { const r = storage?.getItem(recentTabsKey(username)); return r ? parseRecentTabs(r, now) : []; } catch { return []; }
}

/** Catat tab dibuka sekarang. Murni terhadap React (aman dipanggil dari event/efek tanpa render): menulis storage lalu memberi tahu pendengar. */
export function recordRecentTab(username: string | undefined, tab: string, now: number = Date.now(), storage: StorageLike | null = defaultStorage()): void {
  if (!username || !isWindowTab(tab)) return;
  const next = parseRecentTabs([{ tab, ts: now }, ...readRecentTabs(username, storage, now)], now);
  try { storage?.setItem(recentTabsKey(username), JSON.stringify(next)); } catch { return; }
  try { if (typeof window !== 'undefined') window.dispatchEvent(new Event(RECENT_EVENT)); } catch { /* abaikan */ }
}

const EMPTY: RecentTab[] = [];
const cache = new Map<string, { raw: string | null; value: RecentTab[] }>();
function snapshot(username: string | undefined): RecentTab[] {
  if (!username) return EMPTY;
  const st = defaultStorage();
  let raw: string | null = null;
  try { raw = st?.getItem(recentTabsKey(username)) ?? null; } catch { return EMPTY; }
  const hit = cache.get(username);
  if (hit && hit.raw === raw) return hit.value;
  const value = raw ? parseRecentTabs(raw) : EMPTY;
  cache.set(username, { raw, value });
  return value;
}
const subscribe = (cb: () => void) => {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('storage', cb);
  window.addEventListener(RECENT_EVENT, cb);
  return () => { window.removeEventListener('storage', cb); window.removeEventListener(RECENT_EVENT, cb); };
};

// Hook untuk tampilan (WelcomeWidget): `recent` otomatis diperbarui saat jendela baru dibuka (event kustom) atau tab lain menulis (event storage).
// SSR-safe (snapshot server = []). `record` hanya mencatat tab berjendela yang dikenal.
export function useRecentTabs(username: string | undefined): { recent: RecentTab[]; record: (tab: string) => void } {
  const recent = useSyncExternalStore(subscribe, () => snapshot(username), () => EMPTY);
  const record = useCallback((tab: string) => recordRecentTab(username, tab), [username]);
  return { recent, record };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const WIB_MS = 7 * 3600 * 1000;
const wibDay = (ms: number) => Math.floor((ms + WIB_MS) / 86_400_000);

/** "baru saja", "5 menit lalu", "3 jam lalu", "kemarin", "3 hari lalu"; lebih dari 30 hari: tanggal pendek ("5 Okt 2026"). Hari dihitung di WIB. */
export function formatAgo(ts: number, now: number): string {
  const diff = now - ts;
  if (!Number.isFinite(diff) || diff < 60_000) return 'baru saja';
  const min = Math.floor(diff / 60_000);
  if (min < 60) return `${min} menit lalu`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = wibDay(now) - wibDay(ts);
  if (days <= 1) return 'kemarin';
  if (days <= 30) return `${days} hari lalu`;
  const d = new Date(ts + WIB_MS);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
