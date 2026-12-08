'use client';

import { createContext, useContext, useEffect, useMemo, useRef, type ComponentType } from 'react';

// "Isi menu" untuk sidebar jendela Desktop bergaya Finder/Explorer. Sebuah tab mendaftarkan sub-tab atau filternya lewat
// useWindowSections(); WindowFrame (penyedia konteks per jendela) merender daftar itu di sidebar. Di luar jendela bergaya
// itu (Klasik, mobile, AppShell, tes) tidak ada penyedia: hook no-op dan `active` false, jadi tab menampilkan pill/filter lamanya.

export type SectionIcon = ComponentType<{ size?: number; className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;

export interface SectionItem {
  id: string;
  label: string;
  Icon: SectionIcon;
  /** Jumlah di kanan label (mis. jumlah dompet). Dibacakan: "Bank, 3". */
  count?: number;
  /** Penanda perlu-perhatian (bulat merah), mis. piutang belum lunas. */
  badge?: number;
  disabled?: boolean;
}
export interface SectionGroup {
  id: string;
  /** Kosong = grup tanpa judul. */
  label?: string;
  items: SectionItem[];
}
export interface WindowSectionsConfig {
  /** aria-label nav sidebar, mis. "Filter Dompet" / "Sub-menu Mitra". */
  label: string;
  groups: SectionGroup[];
  /** id item aktif; null = tidak ada yang ditandai. */
  activeId: string | null;
  /** Opsional: beberapa item aktif sekaligus (filter yang bisa digabung, mis. Kategori + Publikasi). Bila ada, menggantikan activeId untuk penandaan di sidebar. */
  activeIds?: readonly string[];
  onSelect: (id: string) => void;
  /** Teks setelah nama menu di judul toolbar ("Dompet / Bank"). Kosong = hanya nama menu. */
  title?: string;
  /** Mengganti teks bilah status. Kosong = bilah status bawaan jendela. */
  statusText?: string;
}
/** Bentuk terdaftar di jendela: sama dengan konfigurasi (onSelect-nya sudah dibuat stabil). */
export type RegisteredSections = WindowSectionsConfig;

export interface WindowSectionsHost {
  /** Daftarkan (atau cabut dengan null). Harus stabil. */
  set: (s: RegisteredSections | null) => void;
  /** true bila sidebar jendela sedang tampil (tidak tersembunyi karena jendela sempit). */
  sidebarVisible: boolean;
}
export const WindowSectionsContext = createContext<WindowSectionsHost | null>(null);

function sameGroups(a: SectionGroup[], b: SectionGroup[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((g, i) => {
    const h = b[i];
    return g.id === h.id && g.label === h.label && g.items.length === h.items.length
      && g.items.every((it, j) => { const k = h.items[j]; return it.id === k.id && it.label === k.label && it.Icon === k.Icon && it.count === k.count && it.badge === k.badge && it.disabled === k.disabled; });
  });
}
const sameIds = (a?: readonly string[], b?: readonly string[]) => a === b || (!!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]));
const same = (a: RegisteredSections, b: WindowSectionsConfig) =>
  a.label === b.label && a.activeId === b.activeId && sameIds(a.activeIds, b.activeIds) && a.title === b.title && a.statusText === b.statusText && sameGroups(a.groups, b.groups);

export interface WindowSectionsState {
  /** Ada jendela bergaya Finder/Explorer yang bisa menampung isi ini. */
  active: boolean;
  /** Isi tampil di sidebar jendela sekarang. Bila false (tanpa jendela chrome, atau sidebar tersembunyi karena sempit) tab HARUS menampilkan kontrolnya sendiri. */
  inSidebar: boolean;
}

/** Daftarkan isi menu ke sidebar jendela. Pendaftaran diperbarui hanya bila ISI konfigurasi berubah (bukan identitas objek/handler), dicabut saat tab unmount. */
export function useWindowSections(config: WindowSectionsConfig): WindowSectionsState {
  const host = useContext(WindowSectionsContext);
  const onSelectRef = useRef(config.onSelect);
  useEffect(() => { onSelectRef.current = config.onSelect; });
  const stableSelect = useRef((id: string) => onSelectRef.current(id)).current;
  const last = useRef<RegisteredSections | null>(null);
  const set = host?.set;

  useEffect(() => {
    if (!set) return;
    if (last.current && same(last.current, config)) return;
    last.current = { ...config, onSelect: stableSelect };
    set(last.current);
  });
  useEffect(() => {
    if (!set) return;
    return () => { last.current = null; set(null); };
  }, [set]);

  return useMemo(() => ({ active: !!host, inSidebar: !!host && host.sidebarVisible }), [host]);
}

/** Konteks untuk tes/penyedia: nilai host stabil per (set, sidebarVisible). */
export function useSectionsHostValue(set: WindowSectionsHost['set'], sidebarVisible: boolean): WindowSectionsHost {
  return useMemo(() => ({ set, sidebarVisible }), [set, sidebarVisible]);
}
