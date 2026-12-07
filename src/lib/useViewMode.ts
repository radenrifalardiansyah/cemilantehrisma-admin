'use client';

import { useState, useSyncExternalStore } from 'react';
import { useListViewSetting } from '@/lib/ListViewContext';

export type ViewMode = 'table' | 'card';

export const VIEW_MODE_PREFIX = 'viewMode:';
const NARROW_PX = 640;

// Pilihan eksplisit per menu disimpan di localStorage. Dibaca lewat useSyncExternalStore (bukan state + efek)
// agar nilai tersimpan langsung dipakai saat render klien, tanpa kedipan, dan ikut berubah saat "Terapkan ke semua menu".
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener('storage', cb);
  return () => { listeners.delete(cb); window.removeEventListener('storage', cb); };
}
function readStored(key: string): ViewMode | null {
  try {
    const v = window.localStorage.getItem(VIEW_MODE_PREFIX + key);
    return v === 'table' || v === 'card' ? v : null;
  } catch { return null; }
}

/** Hapus semua pilihan per menu (`viewMode:*`) sehingga semua menu mengikuti setelan global/bawaan. Mengembalikan jumlah yang dihapus. */
export function clearAllViewModes(): number {
  let n = 0;
  try {
    const s = window.localStorage;
    const keys: string[] = [];
    for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k?.startsWith(VIEW_MODE_PREFIX)) keys.push(k); }
    for (const k of keys) { s.removeItem(k); n++; }
  } catch { /* abaikan */ }
  emit();
  return n;
}

// Prioritas: layar sempit (< 640px) = kartu (kecuali pengguna memilih sendiri di sesi ini) > pilihan eksplisit per menu > setelan global (bila bukan 'auto') > defaultMode tab.
export function useViewMode(key: string, defaultMode: ViewMode = 'table'): [ViewMode, (mode: ViewMode) => void] {
  const global = useListViewSetting();
  const stored = useSyncExternalStore(subscribe, () => readStored(key), () => null);
  const narrow = useSyncExternalStore(subscribe, () => window.innerWidth < NARROW_PX, () => false);

  const [picked, setPicked] = useState<ViewMode | null>(null);

  const mode: ViewMode = picked && narrow ? picked : narrow ? 'card' : stored ?? (global === 'auto' ? defaultMode : global);

  const update = (next: ViewMode) => {
    setPicked(next);
    try { window.localStorage.setItem(VIEW_MODE_PREFIX + key, next); } catch { /* abaikan */ }
    emit();
  };

  return [mode, update];
}
