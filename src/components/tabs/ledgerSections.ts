import { LayoutGrid, Tag, Wallet, CircleSlash } from 'lucide-react';
import type { SectionGroup, SectionItem } from '@/lib/WindowSectionsContext';

// Isi sidebar jendela untuk Pemasukan dan Pengeluaran: grup "Kategori" dan "Dompet" dari data termuat.
// Sidebar mengendalikan SATU filter; state-nya sama dengan filter header (categoryFilter/walletFilter): memilih dari grup lain
// mereset yang lama. Bila header (jendela sempit) mengaktifkan keduanya, id aktif 'both' (tak ada item, chip menyebut keduanya).
export const LEDGER_NONE_CATEGORY = '__none';   // nilai categoryFilter untuk transaksi tanpa kategori
export const LEDGER_MAX_ITEMS = 8;

interface Row { category: string; walletId?: string | null }
interface WalletLite { id: string; name: string; isActive: boolean }

const walletLabel = (w: WalletLite) => (w.isActive ? w.name : `${w.name} (nonaktif)`);

export function ledgerCategoryOf(r: Row, filter: string) {
  return filter === 'semua' || (filter === LEDGER_NONE_CATEGORY ? !r.category : r.category === filter);
}

export function ledgerActiveId(catFilter: string, walletFilter: string): string {
  if (catFilter !== 'semua' && walletFilter !== 'semua') return 'both';
  if (catFilter !== 'semua') return `cat:${catFilter}`;
  if (walletFilter !== 'semua') return `wal:${walletFilter}`;
  return 'all';
}

export function ledgerActiveLabel(catFilter: string, walletFilter: string, wallets: WalletLite[], noun: string): string {
  const parts: string[] = [];
  if (catFilter !== 'semua') parts.push(`Kategori ${catFilter === LEDGER_NONE_CATEGORY ? 'kosong' : catFilter}`);
  if (walletFilter !== 'semua') {
    const w = wallets.find(x => x.id === walletFilter);
    parts.push(`Dompet ${walletFilter === 'tanpa' ? 'kosong' : w ? walletLabel(w) : walletFilter}`);
  }
  return parts.length ? parts.join(' · ') : `Semua ${noun}`;
}

/** Terjemahkan id item sidebar menjadi pasangan filter baru [kategori, dompet]; satu grup aktif, yang lain direset. */
export function ledgerPick(id: string): [string, string] | null {
  if (id === 'all') return ['semua', 'semua'];
  if (id.startsWith('cat:')) return [id.slice(4), 'semua'];
  if (id.startsWith('wal:')) return ['semua', id.slice(4)];
  return null;
}

export function buildLedgerGroups(p: {
  rows: Row[]; loaded: boolean; categories: string[]; wallets: WalletLite[];
  catFilter: string; walletFilter: string; allLabel: string;
}): SectionGroup[] {
  const { rows, loaded, wallets } = p;
  const cnt = (f: (r: Row) => boolean) => (loaded ? rows.filter(f).length : undefined);
  const top = (items: (SectionItem & { n: number })[], activeId: string): SectionItem[] => {
    const sorted = [...items].sort((a, b) => b.n - a.n);   // sort stabil: urutan asal dipertahankan untuk jumlah sama
    const keep = sorted.slice(0, LEDGER_MAX_ITEMS);
    const active = sorted.find(i => i.id === activeId);
    if (active && !keep.includes(active)) keep.push(active);
    return keep.map(i => ({ id: i.id, label: i.label, Icon: i.Icon, count: i.count }));
  };
  const groups: SectionGroup[] = [{ id: 'all', items: [{ id: 'all', label: p.allLabel, Icon: LayoutGrid, count: loaded ? rows.length : undefined }] }];

  const cats: (SectionItem & { n: number })[] = [...new Set(p.categories.filter(Boolean))].map(c => {
    const n = rows.filter(r => r.category === c).length;
    return { id: `cat:${c}`, label: c, Icon: Tag, count: cnt(r => r.category === c), n };
  });
  const noCat = rows.filter(r => !r.category).length;
  if ((loaded && noCat > 0) || p.catFilter === LEDGER_NONE_CATEGORY) cats.push({ id: `cat:${LEDGER_NONE_CATEGORY}`, label: 'Tanpa kategori', Icon: CircleSlash, count: loaded ? noCat : undefined, n: noCat });
  const catItems = top(cats, `cat:${p.catFilter}`);
  if (catItems.length) groups.push({ id: 'cat', label: 'Kategori', items: catItems });

  if (wallets.length > 0) {
    const wals: (SectionItem & { n: number })[] = wallets.map(w => {
      const n = rows.filter(r => r.walletId === w.id).length;
      return { id: `wal:${w.id}`, label: walletLabel(w), Icon: Wallet, count: cnt(r => r.walletId === w.id), n };
    });
    const noWal = rows.filter(r => !r.walletId).length;
    if ((loaded && noWal > 0) || p.walletFilter === 'tanpa') wals.push({ id: 'wal:tanpa', label: 'Tanpa dompet', Icon: CircleSlash, count: loaded ? noWal : undefined, n: noWal });
    const walItems = top(wals, `wal:${p.walletFilter}`);
    if (walItems.length) groups.push({ id: 'wal', label: 'Dompet', items: walItems });
  }
  return groups;
}
