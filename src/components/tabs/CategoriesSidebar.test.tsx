// @vitest-environment jsdom
// Kategori: filter sidebar jendela (Produk/Banner), seleksi, dan aksi massal = seleksi ∩ terfilter. Tab NYATA di WindowFrame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CategoriesTab from '@/components/tabs/CategoriesTab';
import { setupKit, click, sec, secLabel, rowTexts, typeInto, pickSelect, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const cat = (id: string, name: string, bannerUrl?: string) => ({ id, name, emoji: '🏷️', bannerUrl });
const ROUTES = {
  '/api/categories': { categories: [cat('teh', 'Teh', 'https://x/a.png'), cat('kopi', 'Kopi'), cat('snack', 'Snack', 'https://x/b.png'), cat('kosong', 'Kosong')] },
  '/api/products': { products: [{ category: 'teh' }, { category: 'teh' }, { category: 'kopi' }] },
};
let kit: Kit;
beforeEach(() => { kit = setupKit(ROUTES); });
afterEach(() => kit.cleanup());
const tab = <CategoriesTab creds="x" />;
const L = { label: 'Kategori' };

describe('Kategori: sidebar jendela', () => {
  it('berisi Semua/Produk/Banner dengan jumlah dari data nyata', async () => {
    await kit.show(tab, L);
    const nav = document.querySelector('nav[aria-label="Filter Kategori"]')!;
    expect(nav).not.toBeNull();
    expect([...nav.querySelectorAll('.dsk-sb-h')].map(h => h.textContent)).toEqual(['Produk', 'Banner']);
    expect(secLabel('all')).toBe('Semua kategori, 4');
    expect(secLabel('prod:ada')).toBe('Ada produk, 2');
    expect(secLabel('prod:tanpa')).toBe('Tanpa produk, 2');
    expect(secLabel('banner:ada')).toBe('Ada banner, 2');
    expect(secLabel('banner:belum')).toBe('Belum ada banner, 2');
  });

  it('klik memfilter; chip, judul, dan bilah status ikut; x menghapus filter', async () => {
    await kit.show(tab, L);
    expect(rowTexts()).toHaveLength(4);
    await click(sec('prod:tanpa'));
    expect(rowTexts().map(t => t.includes('Kopi') || t.includes('Teh'))).toEqual([false, false]);
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Tanpa produk');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Kategori / Tanpa produk');
    expect(document.querySelector('.dsk-status')!.textContent).toContain('2 dari 4 kategori');
    await click(sec('banner:ada'));
    expect(rowTexts().join('|')).toContain('Teh');
    expect(rowTexts()).toHaveLength(2);
    await click(document.querySelector('.dsk-chip button')!);
    expect(rowTexts()).toHaveLength(4);
    expect(document.querySelector('.dsk-chip')).toBeNull();
  });

  it('seleksi dibersihkan saat filter dan saat pencarian berubah; aksi massal hanya untuk yang terlihat', async () => {
    await kit.show(tab, L);
    await click(document.querySelector('.fl-row button')!);
    expect(document.body.textContent).toContain('1 dipilih');
    await click(sec('banner:ada'));
    expect(document.body.textContent).not.toContain('1 dipilih');
    await click(document.querySelector('.fl-row button')!);
    expect(document.body.textContent).toContain('1 dipilih');
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder="Cari kategori…"]')!, 'Snack');
    expect(document.body.textContent).not.toContain('1 dipilih');
  });

  it('hapus massal hanya mengirim id seleksi ∩ terfilter', async () => {
    await kit.show(tab, L);
    const del = vi.mocked(fetch);
    await click(document.querySelector('.fl-row button')!);          // pilih baris pertama (Teh)
    const bar = [...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? '') && !b.closest('.fl-row'));
    expect(bar).toBeTruthy();
    await click(bar!);
    // dialog konfirmasi: tombol Hapus kedua
    const confirmBtn = [...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '') && !b.closest('.fl-row')).pop()!;
    await click(confirmBtn);
    await new Promise(r => setTimeout(r, 20));
    const deletes = del.mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === 'DELETE').map(c => c[0]);
    expect(deletes).toHaveLength(1);
    expect(deletes.every(u => String(u).endsWith('/api/categories/teh'))).toBe(true);
  });

  it('Klasik: tanpa sidebar, chip, ataupun filter', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelector('.dsk-chip')).toBeNull();
    expect(document.querySelector('select[aria-label="Filter kategori"]')).toBeNull();
    for (const n of ['Teh', 'Kopi', 'Snack', 'Kosong']) expect(document.body.textContent).toContain(n);
  });

  it('sidebar tersembunyi (600px): select sendiri muncul dan berfungsi', async () => {
    await kit.show(tab, { ...L, width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    const sel = document.querySelector<HTMLSelectElement>('select[aria-label="Filter kategori"]')!;
    expect(sel).not.toBeNull();
    await pickSelect(sel, 'banner:belum');
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Belum ada banner');
    expect(rowTexts()).toHaveLength(2);
  });
});

describe('Kategori: jumlah produk belum valid', () => {
  it('bila /api/products gagal: item produk nonaktif tanpa angka, filter banner tetap jalan', async () => {
    kit.cleanup();
    kit = setupKit({ ...ROUTES, '/api/products': { __status: 500 } });
    await kit.show(tab, L);
    expect(secLabel('prod:ada')).toBe('Ada produk');
    expect(sec('prod:ada').disabled).toBe(true);
    expect(secLabel('banner:ada')).toBe('Ada banner, 2');
  });
});
