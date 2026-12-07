'use client';

import { createContext, useContext } from 'react';
import type { ListViewId } from '@/lib/appearance';

// Setelan global "Tampilan daftar" (Pengaturan Tampilan, mode Desktop). AppShell hanya memberi nilai selain 'auto'
// saat Desktop tampil; di luar provider (Klasik/mobile/tes) nilainya 'auto' = perilaku bawaan tiap menu.
export const ListViewContext = createContext<ListViewId>('auto');
export const useListViewSetting = () => useContext(ListViewContext);
