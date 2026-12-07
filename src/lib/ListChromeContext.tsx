'use client';

import { createContext, useContext } from 'react';
import type { ViewMode } from '@/lib/useViewMode';

// Gaya bingkai jendela Desktop yang memuat sebuah tab: 'finder' (skin Mac / pilihan Finder) atau 'explorer' (skin Windows / pilihan
// Explorer). null = di luar jendela bergaya itu (Klasik, mobile, AppShell biasa, tes), tab memakai tampilan lamanya.
export type ListChrome = 'finder' | 'explorer' | null;
export const ListChromeContext = createContext<ListChrome>(null);

/** Gaya daftar ala Finder/Explorer untuk tab ini, atau null bila harus tampil seperti biasa. Aktif hanya bila jendela bergaya Finder/Explorer DAN mode tampilan 'table'. */
export function useFinderList(view: ViewMode): Exclude<ListChrome, null> | null {
  const chrome = useContext(ListChromeContext);
  return view === 'table' ? chrome : null;
}
