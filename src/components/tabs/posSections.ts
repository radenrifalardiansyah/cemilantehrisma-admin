import { LayoutGrid, Tag } from 'lucide-react';
import type { SectionGroup } from '@/lib/WindowSectionsContext';
import { POS_CAT_ALL, type PosCategory_Entry, type PosProduct } from '@/lib/pos-types';

// Isi sidebar jendela Kasir: satu grup "Kategori" (Semua + kategori produk). Murni; state filter-nya (activeCat) tetap milik PosTab.
// Icon harus referensi modul-level yang stabil: useWindowSections membandingkan Icon dengan ===.

/** Id penanda aktif: kategori yang sudah tidak ada di daftar jatuh ke Semua (hanya penanda, filter katalog tidak diubah). */
export function posActiveSectionId(activeCat: string, categories: PosCategory_Entry[], locked: boolean): string | null {
  if (locked) return null;
  return activeCat === POS_CAT_ALL.id || categories.some(c => c.id === activeCat) ? activeCat : POS_CAT_ALL.id;
}

export function buildPosCategoryGroups(
  categories: PosCategory_Entry[],
  products: PosProduct[],
  opts: { locked: boolean; loading: boolean },
): SectionGroup[] {
  const { locked, loading } = opts;
  // Hitungan selaras katalog Kasir (hanya produk terpublikasi; tidak terpengaruh kolom cari).
  const published = products.filter(p => p.published !== false);
  const known = !loading && products.length > 0;
  const cnt = (f: (p: PosProduct) => boolean) => (known ? published.filter(f).length : undefined);
  return [{
    id: 'kategori',
    label: 'Kategori',
    items: [
      { id: POS_CAT_ALL.id, label: POS_CAT_ALL.label, Icon: LayoutGrid, count: cnt(() => true), disabled: locked },
      ...categories.map(c => ({ id: c.id, label: c.label, Icon: Tag, count: cnt(p => p.category === c.id), disabled: locked })),
    ],
  }];
}
