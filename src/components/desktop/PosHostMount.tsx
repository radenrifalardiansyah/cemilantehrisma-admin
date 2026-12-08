'use client';

import { useContext, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { WindowSectionsContext, type WindowSectionsHost } from '@/lib/WindowSectionsContext';

// Kasir (PosTab) harus tetap SATU instance yang ter-mount terus (keranjang awet), jadi tidak bisa dirender ulang di
// dalam jendela. Elemen host-nya (dimiliki AppShell, display:contents di kerangka Klasik) dipindahkan secara DOM ke
// slot jendela saat jendela dibuka, dan dikembalikan ke posisi semula saat jendela ditutup / DesktopShell dilepas.
// Pemindahan DOM tidak me-remount fiber React; cleanup layout-effect berjalan sebelum node jendela dicabut.
export default function PosHostMount({ hostRef, onSectionsHost }: { hostRef: RefObject<HTMLDivElement | null>; onSectionsHost?: (h: WindowSectionsHost | null) => void }) {
  const slot = useRef<HTMLDivElement>(null);
  // Jembatan sidebar jendela: PosTab hidup di luar pohon WindowFrame (host DOM-nya dipindah), jadi konteks sidebar
  // jendela diteruskan ke AppShell lewat callback ini. Dua efek terpisah: yang pertama hanya MENGATUR (tanpa null saat
  // sidebarVisible berubah, supaya tidak berkedip), yang kedua hanya MENCABUT saat unmount.
  const host = useContext(WindowSectionsContext);
  const onSectionsHostRef = useRef(onSectionsHost);
  useEffect(() => { onSectionsHostRef.current = onSectionsHost; });
  // Layout effect: host sudah terlapor sebelum paint pertama, jadi chip kategori lama tidak sempat berkedip saat jendela dibuka.
  useLayoutEffect(() => { onSectionsHostRef.current?.(host); }, [host]);
  useEffect(() => () => { onSectionsHostRef.current?.(null); }, []);
  useLayoutEffect(() => {
    const host = hostRef.current;
    const target = slot.current;
    if (!host || !target) return;
    const parent = host.parentNode;
    const next = host.nextSibling;
    host.style.display = 'flex';
    host.style.flexDirection = 'column';
    host.style.flex = '1 1 0';
    host.style.minHeight = '0';
    target.appendChild(host);
    return () => {
      host.style.display = 'contents';
      host.style.flexDirection = '';
      host.style.flex = '';
      host.style.minHeight = '';
      if (parent) parent.insertBefore(host, next && next.parentNode === parent ? next : null);
    };
  }, [hostRef]);
  return <div ref={slot} className="dsk-pos-slot" />;
}

// Nilai TopbarSlotContext untuk PosTab: tanpa jendela Kasir (Klasik / jendela ditutup) = undefined (pakai #topbar-slot);
// jendela Kasir ada tapi slotnya belum dilaporkan = null (TopbarPortal menunggu, tidak jatuh ke slot Klasik).
export function posTopbarContext(windowOpen: boolean, slot: HTMLElement | null | undefined): HTMLElement | null | undefined {
  return windowOpen ? (slot ?? null) : undefined;
}

// Nilai WindowSectionsContext untuk PosTab: hanya saat jendela Kasir ada (host sidebar milik WindowFrame-nya); selain itu null (Klasik).
export function posSectionsContext(windowOpen: boolean, host: WindowSectionsHost | null): WindowSectionsHost | null {
  return windowOpen ? host : null;
}
