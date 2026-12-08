// @vitest-environment jsdom
// Produksi: filter status stok di sidebar jendela (Semua / Stok Tersedia / Tercampur / Habis). Tab NYATA di WindowFrame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProductionTab from '@/components/tabs/ProductionTab';
import { setupKit, click, sec, secLabel, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const b = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, date: '2026-12-01', materialsUsed: [{ materialId: 'm1', materialName: 'Tepung', unit: 'kg', qty: 1, costPerUnit: 1, cost: 1 }],
  materialCost: 1, otherCost: 0, totalCost: 1, costPerPcs: 1, outputs: [{ productId: id, productName: name, yieldQty: 10, costPerPcs: 1 }],
  totalYieldQty: 10, warehouseId: 'w1', warehouseName: 'Gudang', ...extra,
});
const BATCHES = [b('b1', 'Keripik Alfa'), b('b2', 'Keripik Beta', { mixed: true }), b('b3', 'Keripik Gamma', { closed: true }), b('b4', 'Keripik Delta', { warehouseId: undefined })];
let kit: Kit;
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  kit = setupKit({ '/api/production': { batches: BATCHES }, '/api/materials': { materials: [] }, '/api/warehouses': { warehouses: [] } });
});
afterEach(() => kit.cleanup());
const tab = <ProductionTab creds="x" products={[]} />;
const L = { label: 'Produksi' };
const text = () => document.body.textContent ?? '';
const shown = () => ['Alfa', 'Beta', 'Gamma', 'Delta'].filter(n => text().includes(`Keripik ${n}`));
const pill = (label: string) => [...document.querySelectorAll('button')].find(x => x.textContent?.startsWith(label) && !x.closest('nav') && x.hasAttribute('data-stock-filter'));

describe('Produksi: sidebar jendela', () => {
  it('grup Status stok dengan jumlah dari data; chip dalam daftar disembunyikan', async () => {
    await kit.show(tab, L);
    expect(document.querySelector('nav[aria-label="Filter Produksi"]')).not.toBeNull();
    expect(text()).toContain('Status stok');
    expect(secLabel('all')).toBe('Semua, 4');
    expect(secLabel('available')).toBe('Stok Tersedia, 1');
    expect(secLabel('mixed')).toBe('Tercampur, 1');
    expect(secLabel('closed')).toBe('Habis, 1');
    expect(document.querySelector('[role="group"][aria-label="Filter status stok"]')).toBeNull();
  });
  it('angka mengikuti pencarian', async () => {
    await kit.show(tab, L);
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama produk"]')!, 'beta');
    expect(secLabel('all')).toBe('Semua, 1');
    expect(secLabel('mixed')).toBe('Tercampur, 1');
    expect(secLabel('closed')).toBe('Habis, 0');
  });
  it('klik memfilter; chip, judul, status; x menghapus', async () => {
    await kit.show(tab, L);
    await click(sec('mixed'));
    expect(shown()).toEqual(['Beta']);
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Tercampur');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Produksi / Tercampur');
    expect(document.querySelector('.dsk-status')!.textContent).toContain('1 dari 4 batch');
    await click(document.querySelector('.dsk-chip button')!);
    expect(shown()).toHaveLength(4);
  });
  it('seleksi dibersihkan saat filter sidebar dan pencarian berubah', async () => {
    await kit.show(tab, L);
    const box = () => [...document.querySelectorAll<HTMLButtonElement>('button')].filter(x => x.className.includes('w-[18px]'))[1];
    await click(box());
    expect(text()).toContain('1 dipilih');
    await click(sec('available'));
    expect(text()).not.toContain('1 dipilih');
    await click(box());
    expect(text()).toContain('1 dipilih');
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama produk"]')!, 'alfa');
    expect(text()).not.toContain('1 dipilih');
  });
  it('Klasik: chip lama ada, tanpa sidebar', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelector('.dsk-chip')).toBeNull();
    expect(pill('Habis')).toBeTruthy();
    expect(shown()).toHaveLength(4);
  });
  it('sidebar tersembunyi (600px): chip lama tampil lagi dan berfungsi', async () => {
    await kit.show(tab, { ...L, width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    await click(pill('Habis')!);
    expect(shown()).toEqual(['Gamma']);
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Habis');
  });
});
