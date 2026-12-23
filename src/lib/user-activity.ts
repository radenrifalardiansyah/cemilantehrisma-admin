'use client';

import { useSyncExternalStore } from 'react';

// "Pengguna sedang memakai admin?" = tab terlihat DAN jendela browser fokus DAN ada aktivitas (mouse/keyboard/sentuh/gulir) dalam IDLE_AFTER_MS.
// Dipakai semua polling (useVisiblePolling, useWidgetPolling): admin yang dibiarkan terbuka di layar (mis. perangkat kasir, monitor kedua)
// tidak lagi memanggil fungsi Vercel tiap menit seharian. Begitu ada aktivitas lagi, polling yang datanya sudah basi langsung memuat ulang.
//
// Fokus dilacak lewat event (awal dianggap fokus), bukan document.hasFocus() saat start: halaman yang baru dimuat hampir selalu fokus, dan
// jsdom selalu mengembalikan false. Saat blur, document.hasFocus() tetap dicek: fokus yang pindah ke iframe di halaman ini masih dihitung fokus.
export const IDLE_AFTER_MS = 5 * 60_000;

const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;

let idleAfter = IDLE_AFTER_MS;
let installed = false;
let focused = true;
let idle = false;
let lastActivity = 0;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let snapshot = true;
const listeners = new Set<() => void>();

function compute(): boolean {
  if (typeof document === 'undefined') return true;
  return document.visibilityState !== 'hidden' && focused && !idle;
}

function emit() {
  const next = compute();
  if (next === snapshot) return;
  snapshot = next;
  for (const l of [...listeners]) l();
}

function checkIdle() {
  idleTimer = null;
  const left = idleAfter - (Date.now() - lastActivity);
  if (left > 0) { idleTimer = setTimeout(checkIdle, left); return; }
  idle = true;
  emit();
}

function onActivity() {
  lastActivity = Date.now();
  if (!idleTimer && Number.isFinite(idleAfter)) idleTimer = setTimeout(checkIdle, idleAfter);
  if (idle) { idle = false; emit(); }
}

function onFocus() { focused = true; onActivity(); emit(); }
function onBlur() { focused = typeof document.hasFocus === 'function' && document.hasFocus(); emit(); }
function onVisibility() { if (document.visibilityState !== 'hidden') onActivity(); emit(); }

function install() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  for (const e of ACTIVITY_EVENTS) window.addEventListener(e, onActivity, { passive: true, capture: true });
  window.addEventListener('focus', onFocus);
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVisibility);
  onActivity();
  snapshot = compute();
}

export function isUserActive(): boolean {
  install();
  return snapshot;
}

export function subscribeUserActive(cb: () => void): () => void {
  install();
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

/** true bila pengguna sedang memakai admin (tab terlihat, jendela fokus, tidak idle). Server: selalu true. */
export function useUserActive(): boolean {
  return useSyncExternalStore(subscribeUserActive, isUserActive, () => true);
}

/**
 * Hanya untuk tes: kembalikan ke keadaan awal (fokus, aktif), lepas semua listener, dan atur ambang idle (default: tanpa idle, supaya tes
 * polling yang memajukan waktu > 5 menit tidak berhenti karena idle; tes idle memberi IDLE_AFTER_MS). Dipanggil di src/test/setup.ts.
 */
export function resetUserActivityForTests(idleAfterMs = Infinity) {
  if (installed && typeof window !== 'undefined') {
    for (const e of ACTIVITY_EVENTS) window.removeEventListener(e, onActivity, { capture: true });
    window.removeEventListener('focus', onFocus);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onVisibility);
  }
  if (idleTimer) clearTimeout(idleTimer);
  idleAfter = idleAfterMs;
  installed = false; focused = true; idle = false; lastActivity = 0; idleTimer = null; snapshot = true;
  listeners.clear();
}
