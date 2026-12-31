'use client';

import { useEffect, useRef } from 'react';
import { useWindowVisible } from '@/components/desktop/window-visible';
import { useUserActive } from '@/lib/user-activity';

// Polling yang hanya berjalan saat pengguna MEMAKAI admin: tab terlihat, jendela browser fokus, dan ada aktivitas dalam 5 menit terakhir
// (lihat user-activity.ts). Admin yang dibiarkan terbuka seharian tidak lagi menghabiskan Fluid Active CPU Vercel.
//
// Mode jendela: jendela yang DIKECILKAN (komponen tetap terpasang) juga berhenti polling.
//
// Saat aktif kembali: fn dijalankan segera HANYA bila putaran terakhir sudah lebih lama dari intervalMs; bila belum, putaran berikutnya
// dijadwalkan pada sisa waktunya. Jadi berpindah jendela berkali-kali tidak menambah request. Perubahan `deps` (mis. sub-tab diganti)
// tetap menjalankan fn segera, seperti sebelumnya.
//
// `skipInitial`: untuk komponen yang sudah memuat datanya sendiri saat dibuka. Tanpa ini data yang sama dimuat DUA kali di setiap
// pembukaan (efek pemuat awal + putaran pertama polling). Putaran pertama menunggu satu interval penuh; perubahan `deps` sesudahnya tetap segera.
export function useVisiblePolling(fn: () => void, intervalMs: number, deps: unknown[], { skipInitial = false }: { skipInitial?: boolean } = {}) {
  const windowVisible = useWindowVisible();
  const userActive = useUserActive();
  const fnRef = useRef(fn);
  useEffect(() => { fnRef.current = fn; });
  const lastRun = useRef(0);
  const prevDeps = useRef<unknown[] | null>(null);

  useEffect(() => {
    const mounting = prevDeps.current === null;
    if (mounting && skipInitial) lastRun.current = Date.now(); // pemuat awal milik komponen dihitung sebagai putaran pertama
    const depsChanged = !(mounting && skipInitial) && (prevDeps.current === null || prevDeps.current.length !== deps.length || deps.some((d, i) => !Object.is(d, prevDeps.current![i])));
    prevDeps.current = deps;
    if (!windowVisible || !userActive) return;

    let interval: ReturnType<typeof setInterval> | null = null;
    const tick = () => { lastRun.current = Date.now(); fnRef.current(); };
    const startInterval = () => { interval = setInterval(tick, intervalMs); };

    const wait = depsChanged ? 0 : Math.max(0, intervalMs - (Date.now() - lastRun.current));
    let first: ReturnType<typeof setTimeout> | null = null;
    if (wait === 0) { tick(); startInterval(); }
    else first = setTimeout(() => { first = null; tick(); startInterval(); }, wait);

    return () => {
      if (first) clearTimeout(first);
      if (interval) clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, windowVisible, userActive, intervalMs]);
}
