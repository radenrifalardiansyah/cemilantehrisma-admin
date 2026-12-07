// @vitest-environment jsdom
// Laporan Stok: filter sidebar jendela (grup Gudang dan Kategori) di atas state chip yang ada. Tab NYATA di WindowFrame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StockReportTab from '@/components/tabs/StockReportTab';
import { setupKit, click, sec, secLabel, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/StockReportPDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/StockCardPDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const pr = (id: string, name: string, category: string) => ({ id, name, emoji: 'x', bgColor: '#fff', category, stock: 'ready', stockQty: 5, costPrice: 1000 });
const PRODUCTS = [pr('p1', 'Teh Melati', 'teh'), pr('p2', 'Teh Tarik', 'teh'), pr('p3', 'Kopi Gayo', 'kopi')];
const CATEGORIES = [{ id: 'teh', label: 'Teh', emoji: 'T' }, { id: 'kopi', label: 'Kopi', emoji: 'K' }, { id: 'kosong', label: 'Kosong', emoji: 'Z' }];
const WH = [{ id: 'g1', name: 'Gudang Utama', location: '', description: '' }, { id: 'g2', name: 'Gudang Cabang', location: '', description: '' }];
const ROUTES = { '/api/warehouses': { warehouses: WH }, '/api/stock': { entries: [] }, '/api/warehouses/g1/stock': { stocks: [] }, '/api/warehouses/g2/stock': { stocks: [] }, '/api/settings': { settings: {} } };
let kit: Kit;
const stubRO = () => vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });   // ScrollChips (tampil di Klasik / sidebar tersembunyi)
beforeEach(() => { kit = setupKit(ROUTES); stubRO(); });
afterEach(() => kit.cleanup());
const tab = <StockReportTab creds="x" products={PRODUCTS} categories={CATEGORIES} />;
const L = { label: 'Laporan Stok' };
const chip = () => document.querySelector('.dsk-chip')?.textContent ?? '';
const chipBtn = (text: string) => [...document.querySelectorAll('button.tab-chip')].find(b => b.textContent?.includes(text)) as HTMLElement | undefined;

describe('Laporan Stok: sidebar jendela', () => {
  it('berisi grup Gudang (tanpa angka) dan Kategori (jumlah produk; kategori tanpa produk tidak ada)', async () => {
    await kit.show(tab, L);
    const nav = document.querySelector('nav[aria-label="Filter Laporan Stok"]')!;
    expect([...nav.querySelectorAll('.dsk-sb-h')].map(h => h.textContent)).toEqual(['Gudang', 'Kategori']);
    expect(secLabel('all')).toBe('Semua stok');
    expect(secLabel('wh:g1')).toBe('Gudang Utama');
    expect(secLabel('wh:g2')).toBe('Gudang Cabang');
    expect(secLabel('cat:teh')).toBe('Teh, 2');
    expect(secLabel('cat:kopi')).toBe('Kopi, 1');
    expect(sec('cat:kosong')).toBeNull();
  });
  it('chip bawaan disembunyikan saat sidebar tampil', async () => {
    await kit.show(tab, L);
    expect(chipBtn('Semua Gudang')).toBeUndefined();
    expect(chipBtn('Gudang Utama')).toBeUndefined();
    expect(chipBtn('Semua (3)')).toBeUndefined();
  });
  it('klik memfilter; satu filter aktif (grup lain mereset); chip dan judul; hapus lewat chip', async () => {
    await kit.show(tab, L);
    await click(sec('cat:kopi'));
    expect(document.body.textContent).toContain('Kopi Gayo');
    expect(document.body.textContent).not.toContain('Teh Melati');
    expect(chip()).toContain('Filter: Kopi');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Laporan Stok / Kopi');
    await click(sec('wh:g1'));
    expect(sec('cat:kopi').getAttribute('aria-current')).toBeNull();
    expect(document.body.textContent).toContain('Teh Melati');                    // kategori direset
    expect(document.body.textContent).toContain('Ringkasan Stok Saat Ini — Gudang Utama');
    expect(chip()).toContain('Filter: Gudang Utama');
    await click(document.querySelector('.dsk-chip button')!);
    expect(document.body.textContent).toContain('Ringkasan Stok Saat Ini — Semua Gudang');
    expect(document.querySelector('.dsk-chip')).toBeNull();
  });
  it('Klasik: tanpa sidebar/chip; chip lama utuh dan berfungsi', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelector('.dsk-chip')).toBeNull();
    expect(chipBtn('Semua Gudang')).toBeDefined();
    await click(chipBtn('Gudang Cabang')!);
    expect(document.body.textContent).toContain('Ringkasan Stok Saat Ini — Gudang Cabang');
    await click(chipBtn('Kopi')!);
    expect(document.body.textContent).not.toContain('Teh Melati');
  });
  it('sidebar tersembunyi (600px): chip lama muncul lagi; kedua filter bisa aktif, chip menyebut keduanya', async () => {
    await kit.show(tab, { ...L, width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    await click(chipBtn('Gudang Utama')!);
    await click(chipBtn('Kopi')!);
    expect(chip()).toContain('Gudang Utama · Kopi');
    await click(document.querySelector('.dsk-chip button')!);
    expect(document.body.textContent).toContain('Teh Melati');
    expect(document.body.textContent).toContain('Ringkasan Stok Saat Ini — Semua Gudang');
  });
  it('tidak ada fetch tambahan dibanding Klasik', async () => {
    const count = () => vi.mocked(fetch).mock.calls.map(c => String(c[0]).split('?')[0]).sort().join(',');
    await kit.show(tab, L);
    const inChrome = count();
    kit.cleanup();
    kit = setupKit(ROUTES); stubRO();
    await kit.show(tab, { ...L, chrome: false });
    expect(inChrome).toBe(count());
  });
});
