'use client';

import { useEffect, useRef } from 'react';
import { useWindowVisible } from '@/components/desktop/window-visible';

// Pauses polling while the tab/window is hidden and immediately re-fires + resumes when it
// becomes visible again. Chat's heartbeat/unread/presence polls used to run full-speed forever
// once mounted (AppShell keeps ChatWidget mounted for the whole session), so a dashboard left
// open in a background tab all day kept hammering Firestore for status nobody was looking at.
//
// Mode jendela: jendela yang DIKECILKAN (komponen tetap terpasang) juga berhenti polling dan langsung memuat ulang
// begitu dibuka lagi — satu jendela tersembunyi tidak lagi menghabiskan request Vercel/Supabase.
export function useVisiblePolling(fn: () => void, intervalMs: number, deps: unknown[]) {
  const windowVisible = useWindowVisible();
  const fnRef = useRef(fn);
  useEffect(() => { fnRef.current = fn; });

  useEffect(() => {
    let id: ReturnType<typeof setInterval> | null = null;
    const tick = () => fnRef.current();
    const start = () => { if (!id) id = setInterval(tick, intervalMs); };
    const stop = () => { if (id) { clearInterval(id); id = null; } };
    const onVisibility = () => {
      if (document.hidden || !windowVisible) stop();
      else { tick(); start(); }
    };

    if (!document.hidden && windowVisible) { tick(); start(); }
    document.addEventListener('visibilitychange', onVisibility);
    return () => { stop(); document.removeEventListener('visibilitychange', onVisibility); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, windowVisible]);
}
