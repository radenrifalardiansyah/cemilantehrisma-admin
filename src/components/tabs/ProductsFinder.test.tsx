// @vitest-environment jsdom
// Produk: daftar Finder/Explorer di jendela chrome (tab NYATA di WindowFrame). Klasik/Kartu memakai markup lama.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import ProductsTab from '@/components/tabs/ProductsTab';
import { setupKit, click, sec, rowTexts, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const pr = (id: string, name: string, category: string, extra: Record<string, unknown> = {}) =>
  ({ id, name, description: '', details: [], price: 1000, emoji: '🍵', imageUrls: [], category, stock: 'tersedia', gradient: '', bgColor: '', weight: '', stockQty: 5, ...extra });
const PRODUCTS = [
  pr('p1', 'Produk Alfa', 'teh'),
  pr('p2', 'Produk Beta', 'teh', { published: false }),
  pr('p3', 'Produk Gamma', 'kopi'),
];
const CATS = [{ id: 'teh', name: 'Teh', emoji: '🏷️' }, { id: 'kopi', name: 'Kopi', emoji: '🏷️' }];
let kit: Kit;
beforeEach(() => { kit = setupKit({ '/api/products': { products: PRODUCTS }, '/api/categories': { categories: CATS }, '/api/products/bulk-delete': { deleted: 2 } }); });
afterEach(() => kit.cleanup());
const tab = <ProductsTab creds="x" />;
const L = { label: 'Produk' };
const table = () => document.querySelector('[role="table"][aria-label="Daftar produk"]');
const heads = () => [...table()!.querySelectorAll('[role="columnheader"]')].map(h => h.textContent);
const rowBtn = (row: Element, label: string) => row.querySelector<HTMLElement>(`[aria-label="${label}"]`)!;

describe('Produk: daftar Finder/Explorer', () => {
  it('jendela chrome + Tabel: role=table dengan header kolom benar dan baris sesuai data', async () => {
    await kit.show(tab, L);
    expect(table()!.getAttribute('data-style')).toBe('finder');
    expect(heads()).toEqual(['Pilih', 'No', 'Foto', 'Nama', 'Kategori', 'Harga', 'Stok', 'Berat', 'Aksi']);
    expect(rowTexts()).toHaveLength(3);
    expect(rowTexts()[0]).toContain('Produk Alfa');
  });
  it('nomor urut berurutan (kolom No disembunyikan di <=760px lewat hideBelow lg) dan foto 32px', async () => {
    await kit.show(tab, L);
    const rows = [...document.querySelectorAll('.fl-row')];
    expect(rows.map(r => r.querySelector('.fl-hide-lg')?.textContent)).toEqual(['1', '2', '3']);
    expect(rows[0].querySelector('[aria-label^="Lihat foto"]')!.className).toContain('w-8 h-8');
  });
  it('jumlah baris mengikuti filter sidebar', async () => {
    await kit.show(tab, L);
    await click(sec('cat:teh'));
    expect(rowTexts()).toHaveLength(2);
    await click(sec('pub:draft'));
    expect(rowTexts()).toHaveLength(1);
    expect(rowTexts()[0]).toContain('Produk Beta');
  });
  it('aksi baris: Lihat detail membuka detail; Edit membuka form', async () => {
    await kit.show(tab, L);
    const row = document.querySelector('.fl-row')!;
    expect(document.querySelector('.fl-detail')).toBeNull();
    await click(rowBtn(row, 'Lihat detail'));
    expect(document.querySelector('.fl-detail')).not.toBeNull();
    await click(rowBtn(document.querySelector('.fl-row')!, 'Edit'));
    expect(document.body.textContent).toMatch(/Edit Produk/i);
  });
  it('checkbox berlabel; pilih semua + hapus massal = seleksi ∩ terfilter', async () => {
    await kit.show(tab, L);
    await click(sec('cat:teh'));
    const sel = document.querySelector('.fl-row')!.querySelector('[aria-label="Pilih Produk Alfa"]');
    expect(sel).not.toBeNull();
    await click(document.querySelector('[aria-label="Pilih semua di halaman ini"]')!);
    expect(document.body.textContent).toContain('2 dipilih');
    await click([...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!);
    await click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const call = vi.mocked(fetch).mock.calls.find(c => String(c[0]).endsWith('/api/products/bulk-delete'))!;
    expect(JSON.parse((call[1] as RequestInit).body as string).ids).toEqual(['p1', 'p2']);
  });
  it('Klasik (tanpa chrome): markup lama, tanpa role=table', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(table()).toBeNull();
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Produk Alfa');
  });
  it('Kartu: tidak memakai FinderList', async () => {
    localStorage.setItem('viewMode:products', 'card');
    await kit.show(tab, L);
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Produk Alfa');
  });

  it('aksi baris: QR membuka modal QR; Hapus meminta konfirmasi lalu DELETE produk itu saja', async () => {
    await kit.show(tab, L);
    await click(rowBtn(document.querySelectorAll('.fl-row')[0], 'QR Code'));
    expect(document.body.textContent).toMatch(/QR/);
    kit.cleanup();
    kit = setupKit({ '/api/products': { products: PRODUCTS }, '/api/categories': { categories: CATS } });
    await kit.show(tab, L);
    await click(rowBtn(document.querySelectorAll('.fl-row')[1], 'Hapus'));
    await click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const dels = vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === 'DELETE').map(c => String(c[0]));
    expect(dels).toEqual(['/api/products/p2']);
  });
  it('Salin produk muncul hanya bila boleh membuat (can("create"))', async () => {
    await kit.show(<ProductsTab creds="x" can={() => false} />, L);
    expect(document.querySelector('.fl-row [aria-label="Salin produk"]')).toBeNull();
    kit.cleanup();
    kit = setupKit({ '/api/products': { products: PRODUCTS }, '/api/categories': { categories: CATS } });
    await kit.show(<ProductsTab creds="x" can={() => true} />, L);
    expect(document.querySelectorAll('.fl-row [aria-label="Salin produk"]')).toHaveLength(3);
  });
  it('tombol foto: nonaktif tanpa gambar; dengan gambar membuka lightbox', async () => {
    kit.cleanup();
    kit = setupKit({ '/api/products': { products: [pr('p1', 'Produk Foto', 'teh', { imageUrls: ['https://x/a.png', 'https://x/b.png'] }), pr('p2', 'Produk Polos', 'teh')] }, '/api/categories': { categories: CATS } });
    await kit.show(tab, L);
    const rows = document.querySelectorAll('.fl-row');
    expect(rowBtn(rows[1], 'Lihat foto Produk Polos').hasAttribute('disabled')).toBe(true);
    await click(rowBtn(rows[0], 'Lihat foto Produk Foto'));
    expect(document.querySelector('.fixed.inset-0.z-\\[100\\]')?.textContent).toContain('Produk Foto');
  });
  it('paginasi: 12 produk = 10 baris di halaman 1 dan 2 di halaman 2', async () => {
    kit.cleanup();
    kit = setupKit({ '/api/products': { products: Array.from({ length: 12 }, (_, i) => pr(`q${i}`, `Banyak ${i}`, 'teh')) }, '/api/categories': { categories: CATS } });
    await kit.show(tab, L);
    expect(rowTexts()).toHaveLength(10);
    expect(table()!.getAttribute('aria-rowcount')).toBe('11');
    await click(document.querySelector('button[aria-label="Halaman berikutnya"]')!);
    expect(rowTexts()).toHaveLength(2);
  });
  it('lebar sempit: status Draft/Publish dan kategori tetap dapat dikenali di baris (kolom disembunyikan di <560px)', async () => {
    await kit.show(tab, { ...L, width: 420 });
    const row = document.querySelectorAll('.fl-row')[1];
    const visible = [...row.querySelectorAll('[role="cell"]')].filter(c => !c.className.includes('fl-hide-')).map(c => c.textContent).join(' ');
    expect(visible).toMatch(/Draft/);
  });
  it('highlight bukan konsep di Produk; seleksi hanya dari centang (data-selected sinkron)', async () => {
    await kit.show(tab, L);
    await click(document.querySelectorAll('.fl-row')[2].querySelector('[aria-label="Pilih Produk Gamma"]')!);
    expect([...document.querySelectorAll('.fl-row')].map(r => r.getAttribute('data-selected'))).toEqual([null, null, 'true']);
    expect(document.body.textContent).toContain('1 dipilih');
  });
});
