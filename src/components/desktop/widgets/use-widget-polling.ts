'use client';

import { useEffect, useRef } from 'react';
import { isUserActive, subscribeUserActive } from '@/lib/user-activity';

export interface PollContext {
  signal: AbortSignal;
  /** false bila sudah ada putaran lebih baru, polling dihentikan, atau komponen unmount: buang hasilnya (penjaga urutan respons). */
  isLatest: () => boolean;
}

const POLL_TIMEOUT_MS = 15_000;

/**
 * Polling untuk widget berdata. Berjalan hanya bila `active` DAN tab browser terlihat DAN jendela browser fokus DAN pengguna tidak idle
 * (user-activity.ts); saat itu berhenti (timer dibersihkan, request berjalan dibatalkan). Saat aktif kembali fn dijalankan segera bila putaran
 * terakhir sudah lebih lama dari intervalMs, selain itu menunggu sisa waktunya (berpindah jendela tidak menambah request). Tidak pernah dua fn berjalan bersamaan (tik dilewati bila masih berjalan).
 * fn mengerjakan fetch dengan ctx.signal dan hanya menulis state bila ctx.isLatest(). Galat dari fn ditangkap dan dilog (fn sebaiknya menanganinya sendiri).
 */
export function useWidgetPolling(fn: (ctx: PollContext) => Promise<void> | void, intervalMs: number, active: boolean): void {
  const fnRef = useRef(fn);
  useEffect(() => { fnRef.current = fn; });
  const lastRun = useRef(0);

  useEffect(() => {
    if (!active) return;
    let run = 0;
    let busy = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    let first: ReturnType<typeof setTimeout> | null = null;
    let started = false;
    let ctrl: AbortController | null = null;
    let disposed = false;

    const tick = async () => {
      if (busy || disposed) return;
      busy = true;
      lastRun.current = Date.now();
      const mine = ++run;
      const c = new AbortController();
      ctrl = c;
      const timeout = setTimeout(() => c.abort(), POLL_TIMEOUT_MS);
      try {
        await fnRef.current({ signal: c.signal, isLatest: () => !disposed && mine === run && !c.signal.aborted });
      } catch (err) {
        if (!c.signal.aborted) console.warn('Polling widget gagal', err);
      } finally {
        clearTimeout(timeout);
        busy = false;
      }
    };
    const running = () => document.visibilityState !== 'hidden' && document.hasFocus() && isUserActive();
    const stop = () => {
      started = false;
      if (first) { clearTimeout(first); first = null; }
      if (timer) { clearInterval(timer); timer = null; }
      if (busy) lastRun.current = 0;   // putaran dibatalkan sebelum selesai: datanya tidak pernah tiba, muat segera saat aktif lagi
      ctrl?.abort();
      run++;   // hasil putaran yang masih berjalan menjadi usang
    };
    const begin = () => { first = null; void tick(); timer = setInterval(() => { void tick(); }, intervalMs); };
    const start = () => {
      if (started || disposed) return;
      started = true;
      const wait = Math.max(0, intervalMs - (Date.now() - lastRun.current));
      if (wait === 0) begin(); else first = setTimeout(begin, wait);
    };
    const sync = () => { if (running()) start(); else stop(); };

    sync();
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('focus', sync);
    window.addEventListener('blur', sync);
    const unsubActive = subscribeUserActive(sync);
    return () => {
      unsubActive();
      disposed = true;
      stop();
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('focus', sync);
      window.removeEventListener('blur', sync);
    };
  }, [active, intervalMs]);
}
