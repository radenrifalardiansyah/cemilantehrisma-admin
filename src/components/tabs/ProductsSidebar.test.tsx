// @vitest-environment jsdom
// Produk: filter Kategori/Publikasi di sidebar jendela; aksi massal = seleksi ∩ terfilter. Tab NYATA di WindowFrame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import ProductsTab from '@/components/tabs/ProductsTab';
import { setupKit, click, sec, secLabel, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const pr = (id: string, name: string, category: string, extra: Record<string, unknown> = {}) =>
  ({ id, name, description: '', details: [], price: 1000, emoji: '🍵', imageUrls: [], category, stock: 'tersedia', gradient: '', bgColor: '', weight: '', stockQty: 5, ...extra });
const cat = (id: string, name: string) => ({ id, name, emoji: '🏷️' });
const PRODUCTS = [
  pr('p1', 'Produk Alfa', 'teh'),
  pr('p2', 'Produk Beta', 'teh', { published: false }),
  pr('p3', 'Produk Gamma', 'kopi'),
  pr('p4', 'Produk Delta', '', { published: false }),
];
const CATS = [cat('teh', 'Teh'), cat('kopi', 'Kopi'), cat('kosong', 'Kosong')];
let kit: Kit;
beforeEach(() => { kit = setupKit({ '/api/products': { products: PRODUCTS }, '/api/categories': { categories: CATS } }); });
afterEach(() => kit.cleanup());
const tab = <ProductsTab creds="x" />;
const L = { label: 'Produk' };
const text = () => document.body.textContent ?? '';
const shown = () => ['Alfa', 'Beta', 'Gamma', 'Delta'].filter(n => text().includes(`Produk ${n}`));
const fetchCount = () => vi.mocked(fetch).mock.calls.length;

describe('Produk: sidebar jendela', () => {
  it('berisi Kategori (nyata, urut jumlah, + Tanpa kategori) dan Publikasi dengan jumlah dari data', async () => {
    await kit.show(tab, L);
    const nav = document.querySelector('nav[aria-label="Filter Produk"]')!;
    expect([...nav.querySelectorAll('.dsk-sb-h')].map(h => h.textContent)).toEqual(['Kategori', 'Publikasi']);
    expect(secLabel('all')).toBe('Semua produk, 4');
    expect(secLabel('cat:teh')).toBe('Teh, 2');
    expect(secLabel('cat:kopi')).toBe('Kopi, 1');
    expect(secLabel('cat:kosong')).toBe('Kosong, 0');
    expect(secLabel('cat:__none')).toBe('Tanpa kategori, 1');
    expect(secLabel('pub:published')).toBe('Published, 2');
    expect(secLabel('pub:draft')).toBe('Belum Publish, 2');
  });
  it('kategori dibatasi 8 teratas menurut jumlah', async () => {
    kit.cleanup();
    const many = Array.from({ length: 10 }, (_, i) => cat(`c${i}`, `Kat${i}`));
    kit = setupKit({ '/api/products': { products: [pr('a', 'Produk Alfa', 'c9')] }, '/api/categories': { categories: many } });
    await kit.show(tab, L);
    expect(document.querySelectorAll('[data-sec^="cat:"]')).toHaveLength(8);
    expect(sec('cat:c9')).toBeTruthy();
  });
  it('klik memfilter; satu filter aktif; chip dan judul; x menghapus; tanpa fetch tambahan', async () => {
    await kit.show(tab, L);
    const before = fetchCount();
    await click(sec('cat:teh'));
    expect(shown()).toEqual(['Alfa', 'Beta']);
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Teh');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Produk / Teh');
    await click(sec('pub:draft'));
    expect(shown()).toEqual(['Beta', 'Delta']);
    expect(sec('cat:teh').getAttribute('aria-current')).toBeNull();
    await click(sec('cat:__none'));
    expect(shown()).toEqual(['Delta']);
    expect(document.querySelector('.dsk-status')!.textContent).toContain('1 dari 4 produk');
    await click(document.querySelector('.dsk-chip button')!);
    expect(shown()).toHaveLength(4);
    expect(fetchCount()).toBe(before);
  });
  it('filter kategori/publikasi header disembunyikan saat sidebar tampil', async () => {
    await kit.show(tab, L);
    expect(text()).not.toContain('Semua Kategori');
    expect(text()).not.toContain('Semua Status');
  });
  it('seleksi dibersihkan saat filter/pencarian berubah dan aksi massal = seleksi ∩ terfilter', async () => {
    await kit.show(tab, L);
    const checkbox = () => [...document.querySelectorAll<HTMLButtonElement>('button')].find(b => b.className.includes('w-[18px]') && b.closest('.card') && !b.closest('.card')!.textContent?.includes('di halaman ini') && !b.closest('.card')!.textContent?.includes('dipilih'));
    await click(checkbox()!);
    expect(text()).toContain('1 dipilih');
    await click(sec('pub:draft'));
    expect(text()).not.toContain('1 dipilih');
    await click(checkbox()!);
    expect(text()).toContain('1 dipilih');
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder="Cari produk…"]')!, 'Delta');
    expect(text()).not.toContain('1 dipilih');
  });
  it('hapus massal hanya mengirim id yang terlihat (seleksi ∩ terfilter)', async () => {
    await kit.show(tab, L);
    await click(sec('cat:teh'));
    const all = [...document.querySelectorAll<HTMLButtonElement>('button')].find(b => b.className.includes('w-[18px]'))!;
    await click(all);
    expect(text()).toContain('2 dipilih');
    const bar = [...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!;
    await click(bar);
    const confirmBtn = [...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!;
    await click(confirmBtn);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const call = vi.mocked(fetch).mock.calls.find(c => String(c[0]).endsWith('/api/products/bulk-delete'))!;
    expect(call).toBeTruthy();
    expect(JSON.parse((call[1] as RequestInit).body as string).ids).toEqual(['p1', 'p2']);
  });
  it('Klasik: tanpa sidebar/chip; filter header tetap ada dan daftar penuh', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelector('.dsk-chip')).toBeNull();
    expect(text()).toContain('Semua Kategori');
    expect(text()).toContain('Semua Status');
    expect(shown()).toHaveLength(4);
  });
  it('sidebar tersembunyi (600px): filter header muncul lagi', async () => {
    await kit.show(tab, { ...L, width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    expect(text()).toContain('Semua Kategori');
    expect(text()).toContain('Semua Status');
    await act(async () => {});
    expect(shown()).toHaveLength(4);
  });
});
