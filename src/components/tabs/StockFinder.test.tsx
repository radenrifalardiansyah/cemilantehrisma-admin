// @vitest-environment jsdom
// Stok: riwayat transaksi (Masuk/Keluar/Transfer) memakai daftar Finder/Explorer di jendela berchrome (tampilan Tabel).
// Daftar Gudang dan stok per gudang hanya berupa Kartu (tanpa Tabel) sehingga tidak dikonversi.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StockTab from '@/components/tabs/StockTab';
import { setupKit, click, sec, rowTexts, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const WH = [{ id: 'g1', name: 'Gudang Utama', location: 'Bogor', description: '' }, { id: 'g2', name: 'Gudang Cabang', location: '', description: '' }];
const tx = (id: string, type: string, extra: Record<string, unknown> = {}) => ({ id, type, productId: 'p1', productName: `Produk ${id}`, qty: 5, createdAt: { seconds: 1760000000 }, ...extra });
const ENTRIES = [
  tx('a1', 'in', { warehouseId: 'g1', warehouseName: 'Gudang Utama', note: 'Restock minggu ini' }),
  tx('a2', 'in', { warehouseId: 'g2', warehouseName: 'Gudang Cabang' }),
  tx('b1', 'out', { warehouseId: 'g1', warehouseName: 'Gudang Utama', qty: 3 }),
  tx('t1', 'transfer', { fromWarehouseName: 'Gudang Utama', toWarehouseName: 'Gudang Cabang', qty: 7 }),
];
let kit: Kit;
beforeEach(() => { kit = setupKit({ '/api/warehouses': { warehouses: WH }, '/api/stock': { entries: ENTRIES }, '/api/warehouses/stock': { stock: {} }, '/api/warehouses/g1/stock': { stocks: [] }, '/api/warehouses/g2/stock': { stocks: [] }, '/api/products': { products: [] }, '/api/categories': { categories: [] } });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => kit.cleanup());
const tab = <StockTab creds="x" />;
const L = { label: 'Gudang' };
const table = () => document.querySelector('[role="table"][aria-label="Daftar transaksi stok"]');

describe('Stok: riwayat transaksi sebagai daftar Finder/Explorer', () => {
  it('role=table, header kolom, jumlah baris mengikuti sub-tab sidebar', async () => {
    await kit.show(tab, L);
    await click(sec('masuk'));
    const t = table()!;
    expect(t).not.toBeNull();
    expect([...t.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['No', 'Produk', 'Jumlah', 'Tanggal']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(2);
    expect(t.getAttribute('aria-rowcount')).toBe('3');
    await click(sec('keluar'));
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(1);
    expect(rowTexts()[0]).toContain('–3 unit');
    await click(sec('transfer'));
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(1);
    expect(rowTexts()[0]).toContain('Gudang Utama  →  Gudang Cabang');
    expect(rowTexts()[0]).toContain('7 unit');
  });
  it('pencarian mempersempit baris', async () => {
    await kit.show(tab, L);
    await click(sec('masuk'));
    const input = document.querySelector<HTMLInputElement>('input[placeholder^="Cari produk"]')!;
    await typeInto(input, 'Cabang');
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(1);
  });
  it('Klasik (tanpa chrome): tanpa .fl-list', async () => {
    await kit.show(tab, { ...L, chrome: false });
    await click([...document.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Masuk')!);
    expect(document.body.textContent).toContain('Produk a1');
    expect(document.querySelector('.fl-list')).toBeNull();
  });
  it('tampilan Kartu: tanpa .fl-list', async () => {
    localStorage.setItem('viewMode:stock-history', 'card');
    await kit.show(tab, L);
    await click(sec('masuk'));
    expect(document.body.textContent).toContain('Produk a1');
    expect(document.querySelector('.fl-list')).toBeNull();
  });
  it('lebar sempit: jenis, produk, lokasi, catatan, jumlah, tanggal tetap terlihat tanpa sel fl-hide-*', async () => {
    await kit.show(tab, { ...L, width: 420 });   // sidebar tersembunyi: pakai chip sub-tab
    await click([...document.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Masuk')!);
    const row = document.querySelector('.fl-row')!;
    expect(row.querySelectorAll('[class*="fl-hide-"]')).toHaveLength(0);
    const visible = [...row.querySelectorAll('[role="cell"]')].map(c => c.textContent).join(' ');
    for (const t of ['Produk a1', 'Masuk', 'Gudang Utama', 'Restock minggu ini', '+5 unit', '2025']) expect(visible).toContain(t);
  });
});
