import { describe, expect, it } from 'vitest';
import { LayoutGrid, Tag } from 'lucide-react';
import { buildPosCategoryGroups, posActiveSectionId } from './posSections';
import { buildPoCatalog, type PoActivePeriod } from '@/lib/po-pos';
import type { PosCategory_Entry, PosProduct } from '@/lib/pos-types';

const cats: PosCategory_Entry[] = [
  { id: 'keripik', label: 'Keripik', emoji: '🥔' },
  { id: 'kue', label: 'Kue', emoji: '🍰' },
  { id: 'kosong', label: 'Kosong', emoji: '📦' },
];
const prod = (id: string, category: string, extra: Partial<PosProduct> = {}): PosProduct =>
  ({ id, name: id, price: 1000, emoji: '', imageUrls: [], category, stock: '', bgColor: '', weight: '', ...extra });
const products = [prod('a', 'keripik'), prod('b', 'keripik'), prod('c', 'kue'), prod('d', 'kue', { published: false }), prod('e', 'kue', { published: true })];

const items = (g: ReturnType<typeof buildPosCategoryGroups>) => g[0].items;

describe('buildPosCategoryGroups', () => {
  it('satu grup "Kategori": Semua lebih dulu, lalu tiap kategori; ikon modul-level stabil; label tanpa emoji', () => {
    const g = buildPosCategoryGroups(cats, products, { locked: false, loading: false });
    expect(g).toHaveLength(1);
    expect(g[0].id).toBe('kategori');
    expect(g[0].label).toBe('Kategori');
    expect(items(g).map(i => i.id)).toEqual(['semua', 'keripik', 'kue', 'kosong']);
    expect(items(g).map(i => i.label)).toEqual(['Semua', 'Keripik', 'Kue', 'Kosong']);
    expect(items(g)[0].Icon).toBe(LayoutGrid);
    expect(items(g).slice(1).every(i => i.Icon === Tag)).toBe(true);
    const g2 = buildPosCategoryGroups(cats, products, { locked: false, loading: false });
    expect(items(g2).map(i => i.Icon)).toEqual(items(g).map(i => i.Icon));
  });

  it('hitungan hanya produk terpublikasi; kategori kosong = 0 dan tidak disabled', () => {
    const it = items(buildPosCategoryGroups(cats, products, { locked: false, loading: false }));
    expect(it.map(i => i.count)).toEqual([4, 2, 2, 0]);
    expect(it.every(i => !i.disabled)).toBe(true);
  });

  it('mode PO: hitungan dari poCatalog (hanya produk periode)', () => {
    const period = { id: 'p', name: 'PO', opensAt: '', closesAt: '', pickupDate: null, pickupNote: null, paymentNote: null,
      items: [{ productId: 'a', productName: 'a', quota: 5, used: 0, remaining: 5, priceOverride: null }, { productId: 'c', productName: 'c', quota: 5, used: 0, remaining: 5, priceOverride: 900 }] } as PoActivePeriod;
    const it = items(buildPosCategoryGroups(cats, buildPoCatalog(products, period), { locked: false, loading: false }));
    expect(it.map(i => i.count)).toEqual([2, 1, 1, 0]);
  });

  it('loading atau produk belum ada: count undefined (bukan 0)', () => {
    expect(items(buildPosCategoryGroups(cats, products, { locked: false, loading: true })).map(i => i.count)).toEqual([undefined, undefined, undefined, undefined]);
    expect(items(buildPosCategoryGroups(cats, [], { locked: false, loading: false })).map(i => i.count)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('locked (Titipan): semua item disabled', () => {
    expect(items(buildPosCategoryGroups(cats, products, { locked: true, loading: false })).every(i => i.disabled === true)).toBe(true);
  });
});

describe('posActiveSectionId', () => {
  it('kategori ada = dirinya; tak ada lagi = semua; locked = null', () => {
    expect(posActiveSectionId('kue', cats, false)).toBe('kue');
    expect(posActiveSectionId('semua', cats, false)).toBe('semua');
    expect(posActiveSectionId('hilang', cats, false)).toBe('semua');
    expect(posActiveSectionId('kue', cats, true)).toBeNull();
  });
});
