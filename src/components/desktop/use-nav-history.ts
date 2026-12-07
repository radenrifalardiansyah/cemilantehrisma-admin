import { useCallback, useMemo, useState } from 'react';

// Riwayat menu yang difokuskan pengguna dalam sesi ini (tombol mundur/maju di toolbar jendela). Sederhana dan berbatas:
// hanya id tab, maksimal MAX entri, tidak disimpan. Entri yang jendelanya sudah ditutup, atau yang sama dengan menu aktif, dilewati saat mundur/maju (tombol tidak aktif bila tak ada tujuan nyata).
export const NAV_HISTORY_MAX = 20;

interface H { stack: string[]; idx: number; last: string | null }

export interface NavHistory {
  canBack: boolean;
  canForward: boolean;
  back: () => void;
  forward: () => void;
}

/** `current` = tab yang sedang fokus (null bila tak ada); `isOpen` = apakah tab itu masih punya jendela; `go` = fokuskan tab. */
export function useNavHistory(current: string | null, isOpen: (tab: string) => boolean, go: (tab: string) => void): NavHistory {
  const [h, setH] = useState<H>({ stack: current ? [current] : [], idx: current ? 0 : -1, last: current });
  // Menyesuaikan state saat render (pola resmi React): fokus berubah karena pengguna (bukan karena mundur/maju) = entri baru, riwayat maju dibuang.
  let cur = h;
  if (current !== h.last) {
    if (current && h.stack[h.idx] !== current) {
      const stack = [...h.stack.slice(0, h.idx + 1), current].slice(-NAV_HISTORY_MAX);
      cur = { stack, idx: stack.length - 1, last: current };
    } else cur = { ...h, last: current };
    setH(cur);
  }
  const find = (dir: -1 | 1) => {
    for (let i = cur.idx + dir; i >= 0 && i < cur.stack.length; i += dir) if (cur.stack[i] !== current && isOpen(cur.stack[i])) return i;
    return -1;
  };
  const prev = find(-1), next = find(1);
  const move = useCallback((i: number) => {
    if (i < 0) return;
    const tab = cur.stack[i];
    setH({ ...cur, idx: i, last: tab });
    go(tab);
  }, [cur, go]);
  return useMemo(() => ({ canBack: prev >= 0, canForward: next >= 0, back: () => move(prev), forward: () => move(next) }), [prev, next, move]);
}
