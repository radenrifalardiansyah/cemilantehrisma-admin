'use client';

import { useEffect, useRef } from 'react';
import { formatRp } from './format';
import { useUserActive } from './user-activity';

// Kembali ke layar saat form terbuka: muat ulang hanya bila saldo terakhir diminta lebih lama dari ini (hemat CPU Vercel).
export const BALANCE_FOCUS_STALE_MS = 30_000;

/**
 * Saldo dompet di form transaksi harus terkini SAAT DIPILIH: `refetch` dipanggil ketika form dibuka (tertutup → terbuka)
 * dan ketika pengguna kembali ke layar selagi form terbuka. Bukan polling. Form yang sudah terbuka saat mount dilewati,
 * karena saldonya memang dimuat saat mount.
 */
export function useBalanceRefresh(open: boolean, refetch: () => void) {
  const active = useUserActive();
  const fn = useRef(refetch);
  useEffect(() => { fn.current = refetch; });
  const prev = useRef({ open, active });
  const lastRun = useRef<number | null>(null);
  useEffect(() => {
    if (lastRun.current === null) lastRun.current = Date.now(); // mount = saldo baru saja diminta
    const { open: wasOpen, active: wasActive } = prev.current;
    prev.current = { open, active };
    if (!open) return;
    const opened = !wasOpen;
    const returned = active && !wasActive && Date.now() - lastRun.current >= BALANCE_FOCUS_STALE_MS;
    if (!opened && !returned) return;
    lastRun.current = Date.now();
    fn.current();
  }, [open, active]);
}

/** Teks saldo dompet; belum termuat → "memuat…", bukan Rp0 yang menyesatkan. */
export function balanceText(balances: Record<string, number>, walletId: string): string {
  const v = balances[walletId];
  return v === undefined ? 'memuat…' : formatRp(v);
}
