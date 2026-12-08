// @vitest-environment jsdom
// Produksi: filter status stok (Semua / Stok Tersedia / Tercampur / Habis) di toolbar daftar.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProductionTab from '@/components/tabs/ProductionTab';
import { setupKit, click, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const b = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, date: '2026-12-01', materialsUsed: [{ materialId: 'm1', materialName: 'Tepung', unit: 'kg', qty: 1, costPerUnit: 1, cost: 1 }],
  materialCost: 1, otherCost: 0, totalCost: 1, costPerPcs: 1, outputs: [{ productId: id, productName: name, yieldQty: 10, costPerPcs: 1 }],
  totalYieldQty: 10, warehouseId: 'w1', warehouseName: 'Gudang', ...extra,
});
const BATCHES = [
  b('b1', 'Keripik Alfa'),
  b('b2', 'Keripik Beta', { mixed: true }),
  b('b3', 'Keripik Gamma', { closed: true }),
  b('b4', 'Keripik Delta', { warehouseId: undefined, warehouseName: undefined }),
];
let kit: Kit;
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  kit = setupKit({ '/api/production': { batches: BATCHES }, '/api/materials': { materials: [] }, '/api/warehouses': { warehouses: [] } });
});
afterEach(() => kit.cleanup());
const chip = (k: string) => document.querySelector<HTMLButtonElement>(`[data-stock-filter="${k}"]`)!;
const names = () => ['Alfa', 'Beta', 'Gamma', 'Delta'].filter(n => document.body.textContent!.includes(`Keripik ${n}`));
const tab = <ProductionTab creds="x" products={[]} />;

describe('Produksi: filter status stok', () => {
  it('awal Semua: semua batch tampil, chip membawa hitungan', async () => {
    await kit.show(tab, { chrome: false });
    expect(chip('all').getAttribute('aria-pressed')).toBe('true');
    expect(names()).toEqual(['Alfa', 'Beta', 'Gamma', 'Delta']);
    expect(chip('available').textContent).toContain('1');
    expect(chip('all').textContent).toContain('4');
  });
  it('Stok Tersedia / Tercampur / Habis menyaring sesuai closed dan mixed; batch tanpa gudang hanya di Semua', async () => {
    await kit.show(tab, { chrome: false });
    await click(chip('available')); expect(names()).toEqual(['Alfa']);
    await click(chip('mixed'));     expect(names()).toEqual(['Beta']);
    await click(chip('closed'));    expect(names()).toEqual(['Gamma']);
    await click(chip('all'));       expect(names()).toHaveLength(4);
  });
  it('digabung (AND) dengan pencarian', async () => {
    await kit.show(tab, { chrome: false });
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama produk"]')!, 'beta');
    await click(chip('closed'));
    expect(document.body.textContent).toContain('Tidak ada riwayat produksi yang cocok');
    await click(chip('mixed'));
    expect(names()).toEqual(['Beta']);
  });
  it('seleksi dikosongkan saat filter berubah', async () => {
    await kit.show(tab, { chrome: false });
    const cb = () => [...document.querySelectorAll<HTMLButtonElement>('button.flex-shrink-0.rounded-\\[5px\\]')];
    await click(cb()[1]); // checkbox "pilih semua" dulu, lalu satu baris
    expect(document.body.textContent).toMatch(/\d+ dipilih/);
    await click(chip('closed'));
    expect(document.body.textContent).not.toMatch(/\d+ dipilih/);
  });
});
