import { useState } from 'react';
import type { DesktopGroup } from './types';

/** Sama isi (bukan sama identitas): id/label grup dan tiap item (tab, label, ikon, warna, windowed, badge). */
export function sameGroups(a: readonly DesktopGroup[], b: readonly DesktopGroup[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((g, gi) => {
    const h = b[gi];
    return g.id === h.id && g.label === h.label && g.items.length === h.items.length
      && g.items.every((i, ii) => { const j = h.items[ii]; return i.tab === j.tab && i.label === j.label && i.Icon === j.Icon && i.color === j.color && i.windowed === j.windowed && i.badge === j.badge; });
  });
}

/** Mengembalikan objek lama selama isinya sama, supaya pemanggil yang membangun array baru tiap render tidak memicu render ulang turunan yang di-memo. */
export function useStableGroups(next: DesktopGroup[]): DesktopGroup[] {
  const [stable, setStable] = useState(next);
  if (stable !== next && !sameGroups(stable, next)) setStable(next);
  return sameGroups(stable, next) ? stable : next;
}
