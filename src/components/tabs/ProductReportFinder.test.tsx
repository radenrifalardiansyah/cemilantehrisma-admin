// @vitest-environment jsdom
// Laporan Produk: daftar Finder/Explorer di jendela berchrome (tampilan Tabel); Klasik/Kartu tetap markup lama.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProductReportTab from '@/components/tabs/ProductReportTab';
import { setupKit, rowTexts, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/ProductReportPDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/components/tabs/ClosingPanel', () => ({ default: () => null }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const row = (id: string, name: string) => ({ productId: id, name, qtyPos: 3, qtyOnline: 2, qtyConsignment: 1, qtyTotal: 6, revenue: 60000, cogs: 24000, qtyFree: 1, cogsFree: 0 });
const ROUTES = {
  '/api/analytics/product-report': { products: [row('p1', 'Teh Melati'), row('p2', 'Kopi Gayo')], totalQty: 12, totalRevenue: 120000, trendProducts: [], dailyTrend: [] },
  '/api/products': { products: [{ id: 'p1', emoji: 'x', bgColor: '#fff', category: 'teh' }] },
  '/api/categories': { categories: [{ id: 'teh', name: 'Teh', emoji: 'T' }] },
  '/api/settings': { settings: {} },
};
let kit: Kit;
const setup = (mode: 'table' | 'card' = 'table') => {
  kit = setupKit(ROUTES);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  localStorage.setItem('viewMode:product-report', mode);
};
beforeEach(() => setup());
afterEach(() => kit.cleanup());
const tab = <ProductReportTab creds="x" can={() => true} canWallet={() => true} isSuperAdmin />;
const L = { label: 'Laporan Produk' };
const list = () => document.querySelector('[role="table"][aria-label="Daftar produk terjual"]');
const narrowText = (row: Element) => [...row.querySelectorAll('[role="cell"]')].filter(c => !c.className.includes('fl-hide-')).map(c => c.textContent).join(' ');

describe('Laporan Produk: daftar Finder/Explorer', () => {
  it('role=table, header kolom, satu baris per produk, pencarian menyaring', async () => {
    await kit.show(tab, L);
    expect([...list()!.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['Produk', 'Qty', 'HPP/pcs', 'Total HPP', 'Omzet / Laba']);
    expect(rowTexts()).toHaveLength(2);
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder="Cari produk…"]')!, 'kopi');
    expect(rowTexts()).toHaveLength(1);
  });
  it('lebar sempit: nama, kategori, qty, gratis, kanal, omzet dan laba tanpa sel fl-hide-*; baris total tampil', async () => {
    await kit.show(tab, L);
    const v = narrowText(document.querySelector('.fl-row')!);
    for (const x of ['Teh Melati', 'Teh', '6', '+1 gratis', 'Kasir 3', 'Online 2', 'Mitra 1', 'Rp', 'Laba']) expect(v).toContain(x);
  });
  it('total di FOOTER dalam .fl-list (bukan teks lepas); Klasik tetap punya baris total lama', async () => {
    await kit.show(tab, L);
    const list = document.querySelector('.fl-list')!;
    const foot = list.querySelector('.fl-foot')!;
    expect(list.lastElementChild).toBe(foot);
    // sejajar kolom: satu sel footer per kolom daftar, dan sel Qty memuat total qty
    const heads = list.querySelectorAll('[role="columnheader"]');
    const cells = foot.querySelectorAll('[role="cell"]');
    expect(cells).toHaveLength(heads.length);
    expect(foot.textContent).toContain('Total (2 produk)');
    const idx = [...heads].findIndex(h => h.textContent === 'Qty');
    expect(cells[idx].textContent).toBe('12');
    expect(foot.textContent).toMatch(/Rp.*Laba Rp/);
    expect(document.body.textContent!.split('Total (2 produk)').length - 1).toBe(1);   // tidak ada baris total kedua di luar daftar
    kit.cleanup(); setup();
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('.fl-foot')).toBeNull();
    expect(document.querySelector('tfoot')!.textContent).toContain('Total (2 produk)');
  });
  it('Klasik tanpa chrome dan Kartu: tanpa .fl-list', async () => {
    kit.cleanup(); setup();
    await kit.show(tab, { ...L, chrome: false });
    expect(list()).toBeNull();
    expect(document.querySelector('table')).not.toBeNull();
    kit.cleanup(); setup('card');
    await kit.show(tab, L);
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Teh Melati');
  });
});
