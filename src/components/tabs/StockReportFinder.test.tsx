// @vitest-environment jsdom
// Laporan Stok: Riwayat Mutasi sebagai daftar Finder/Explorer di jendela berchrome (tampilan Tabel); Klasik/Kartu tetap markup lama.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StockReportTab from '@/components/tabs/StockReportTab';
import { act } from 'react';
import { setupKit, rowTexts, click, sec, secLabel, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/StockReportPDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/StockCardPDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const PRODUCTS = [{ id: 'p1', name: 'Teh Melati', emoji: 'x', bgColor: '#fff', category: 'teh', stock: 'ready', stockQty: 5, costPrice: 1000 }];
const WH = [{ id: 'g1', name: 'Gudang Utama', location: '', description: '' }, { id: 'g2', name: 'Gudang Cabang', location: '', description: '' }];
const ENTRIES = [
  { id: 'e1', type: 'in', warehouseId: 'g1', warehouseName: 'Gudang Utama', productId: 'p1', productName: 'Teh Melati', qty: 5, note: 'restok', createdAt: { seconds: 1796000000 } },
  { id: 'e2', type: 'transfer', fromWarehouseId: 'g1', fromWarehouseName: 'Gudang Utama', toWarehouseId: 'g2', toWarehouseName: 'Gudang Cabang', productId: 'p1', productName: 'Teh Melati', qty: 2, createdAt: { seconds: 1796000100 } },
];
const ROUTES = { '/api/warehouses': { warehouses: WH }, '/api/stock': { entries: ENTRIES }, '/api/warehouses/g1/stock': { stocks: [] }, '/api/warehouses/g2/stock': { stocks: [] }, '/api/settings': { settings: {} } };
let kit: Kit;
const setup = (mode: 'table' | 'card' = 'table') => {
  kit = setupKit(ROUTES);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  localStorage.setItem('viewMode:stock-history', mode);
};
beforeEach(() => setup());
afterEach(() => kit.cleanup());
const tab = <StockReportTab creds="x" products={PRODUCTS} categories={[{ id: 'teh', label: 'Teh', emoji: 'T' }]} />;
const L = { label: 'Laporan Stok' };
const hist = () => document.querySelector('[role="table"][aria-label="Daftar riwayat mutasi"]');

describe('Laporan Stok: Riwayat Mutasi sebagai daftar Finder/Explorer', () => {
  it('role=table, header, satu baris per mutasi; hanya riwayat yang berubah (tabel pivot tetap)', async () => {
    await kit.show(tab, L);
    const t = hist()!;
    expect(t).not.toBeNull();
    expect([...t.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['No', 'Produk', 'Jumlah', 'Tanggal']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(2);
    expect(document.querySelectorAll('.fl-list')).toHaveLength(1);
  });
  it('lebar sempit: jenis, lokasi, catatan, jumlah, tanggal tetap terlihat tanpa sel fl-hide-*', async () => {
    await kit.show(tab, L);
    const rows = [...hist()!.querySelectorAll('.fl-row')];
    const v = rows.map(r => r.textContent).join(' ');
    for (const x of ['Masuk', 'Transfer', 'Gudang Utama', 'Gudang Cabang', 'restok', '+5 unit', '2 unit', '2026']) expect(v).toContain(x);
    expect(hist()!.querySelector('[class*="fl-hide-"]')).toBeNull();
    expect(rowTexts().length).toBeGreaterThan(0);
  });
  it('sel Produk memuat thumbnail 32px (emoji bila tanpa foto) dan tidak menambah kolom', async () => {
    await kit.show(tab, L);
    const rows = [...hist()!.querySelectorAll('.fl-row')];
    for (const r of rows) {
      const thumb = r.querySelectorAll('[role="cell"]')[1].querySelector('.w-8.h-8');
      expect(thumb).not.toBeNull();
      expect(thumb!.textContent).toBe('x');
    }
  });
  it('Klasik tanpa chrome dan Kartu: tanpa daftar Finder', async () => {
    kit.cleanup(); setup();
    await kit.show(tab, { ...L, chrome: false });
    expect(hist()).toBeNull();
    expect(document.body.textContent).toContain('restok');
    kit.cleanup(); setup('card');
    await kit.show(tab, L);
    expect(hist()).toBeNull();
    expect(document.body.textContent).toContain('restok');
  });
});

describe('Laporan Stok: status loading stok per gudang (turunan, tak bisa macet)', () => {
  it('angka Kategori saat filter gudang kosong selama stok gudang dimuat, lalu terisi setelah selesai', async () => {
    let release!: () => void;
    const gate = new Promise<void>(r => { release = r; });
    kit = setupKit(ROUTES);
    const base = globalThis.fetch as unknown as (u: string) => Promise<unknown>;
    vi.stubGlobal('fetch', vi.fn(async (u: string) => {
      if (u.includes('/api/warehouses/g1/stock')) { await gate; return { ok: true, json: async () => ({ stocks: [{ productId: 'p1', stockQty: 3 }] }) }; }
      return base(u);
    }));
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    await kit.show(tab, L);
    await click(sec('wh:g1'));
    expect(secLabel('cat:teh')).toBe('Teh');          // masih memuat: tanpa angka
    await act(async () => { release(); await new Promise(r => setTimeout(r, 20)); });
    expect(secLabel('cat:teh')).toBe('Teh, 1');       // selesai: angka muncul (loading tidak tertinggal true)
  });
});
