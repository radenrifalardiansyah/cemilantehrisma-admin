// @vitest-environment jsdom
// Review Aisha: sidebar Periode: tanggal Custom tetap berfungsi saat sidebar tampil, tidak ada refetch ganda, ProductReport mereset halaman, dan urutan hook.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import CashierSalesReportTab from '@/components/tabs/CashierSalesReportTab';
import StallSalesReportTab from '@/components/tabs/StallSalesReportTab';
import ProductReportTab from '@/components/tabs/ProductReportTab';
import { setupKit, click, sec, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/ProductReportPDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/components/tabs/ClosingPanel', () => ({ default: () => null }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const SUMMARY = { count: 0, revenue: 0, discount: 0, ownRevenue: 0, ownCost: 0, consignSold: 0, consignorShare: 0, ourConsign: 0, lossCompensation: 0, storeShare: 0, grossProfit: 0 };
const manyProducts = Array.from({ length: 45 }, (_, i) => ({ productId: `p${i}`, name: `Produk ${i}`, qtyPos: 1, qtyOnline: 0, qtyConsignment: 0, qtyTotal: 1, revenue: 1000, cogs: 500, qtyFree: 0, cogsFree: 0 }));

interface Case { name: string; tabId: string; label: string; path: string; routes: Record<string, unknown>; ui: React.ReactNode }
const CASES: Case[] = [
  { name: 'Kasir Lapak', tabId: 'stall-sales-report', label: 'Penjualan Kasir', path: '/api/stall-pos/cashier-report', ui: <CashierSalesReportTab creds="x" />,
    routes: { '/api/stall-pos/cashier-report': { stalls: [], names: {}, summary: { count: 0, revenue: 0, discount: 0 }, cashiers: [], shifts: [] } } },
  { name: 'Penjualan Lapak', tabId: 'stall-report', label: 'Penjualan Lapak', path: '/api/stall-pos/report', ui: <StallSalesReportTab creds="x" />,
    routes: { '/api/stall-pos/report': { stallOptions: [], summary: SUMMARY, methods: [], daily: [], stalls: [], products: [], consignors: [] } } },
  { name: 'Laporan Produk', tabId: 'product-report', label: 'Laporan Produk', path: '/api/analytics/product-report', ui: <ProductReportTab creds="x" can={() => true} canWallet={() => true} isSuperAdmin />,
    routes: { '/api/analytics/product-report': { products: [], totalQty: 0, totalRevenue: 0, trendProducts: [], dailyTrend: [] }, '/api/products': { products: [] }, '/api/categories': { categories: [] }, '/api/settings': { settings: {} } } },
];

let kit: Kit;
beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }); });
afterEach(() => kit?.cleanup());
const urls = (path: string) => (fetch as unknown as Mock).mock.calls.map(c => String(c[0])).filter(u => u.split('?')[0].endsWith(path));

for (const c of CASES) {
  describe(`${c.name}: sidebar Periode`, () => {
    it('memilih periode lain hanya memuat SATU kali per perubahan (tanpa refetch ganda/berkedip)', async () => {
      kit = setupKit(c.routes);
      await kit.show(c.ui, { label: c.label, tab: c.tabId });
      const before = urls(c.path).length;
      await click(sec('year'));
      expect(urls(c.path).length - before).toBe(1);
      await click(sec('year'));   // klik periode yang sama: tidak memuat ulang
      expect(urls(c.path).length - before).toBe(1);
    });
    it('Custom lalu kembali ke preset: input tanggal hilang, laporan memakai rentang preset lagi', async () => {
      kit = setupKit(c.routes);
      await kit.show(c.ui, { label: c.label, tab: c.tabId });
      await click(sec('custom'));
      expect(document.body.textContent).toContain('s/d');
      await click(sec('7d'));
      expect(document.body.textContent).not.toContain('s/d');
      expect(sec('7d').getAttribute('aria-current')).toBe('true');
    });
    it('Custom dengan sidebar tampil: dua pemilih tanggal ada (bukan hanya teks "s/d") dan tidak ada pill periode ganda', async () => {
      kit = setupKit(c.routes);
      await kit.show(c.ui, { label: c.label, tab: c.tabId });
      await click(sec('custom'));
      const pickers = [...document.querySelectorAll('button')].filter(b => !b.closest('nav') && /^(dd\/mm\/yyyy|\d{2}\/\d{2}\/\d{4})$/.test(b.textContent?.trim() ?? ''));
      expect(pickers.length).toBeGreaterThanOrEqual(2);
      expect([...document.querySelectorAll('button')].filter(b => !b.closest('nav') && b.textContent?.trim() === 'Custom')).toHaveLength(0);
    });
  });
}

describe('Laporan Produk: ganti periode lewat sidebar mereset halaman (seperti pill lama)', () => {
  it('di halaman 3, klik periode di sidebar kembali ke halaman 1', async () => {
    kit = setupKit({ ...CASES[2].routes, '/api/analytics/product-report': { products: manyProducts, totalQty: 45, totalRevenue: 45000, trendProducts: [], dailyTrend: [] } });
    await kit.show(CASES[2].ui, { label: 'Laporan Produk', tab: 'product-report' });
    expect(document.body.textContent).toContain('halaman 1 dari 3');
    await click([...document.querySelectorAll('button')].find(b => b.textContent?.trim() === '3')!);
    expect(document.body.textContent).toContain('halaman 3 dari 3');
    await click(sec('30d'));
    expect(document.body.textContent).toContain('halaman 1 dari 3');
  });
});

describe('Urutan hook: useWindowSections dipanggil tanpa syarat sebelum return awal', () => {
  const tabs = ['CashierSalesReportTab', 'StallSalesReportTab', 'ProductReportTab', 'AdminFeeBillingTab'];
  for (const f of tabs) {
    it(`${f}: useWindowSections muncul sebelum return <PageLoader /> pertama dan tidak di dalam kondisi`, () => {
      const src = readFileSync(join(__dirname, `${f}.tsx`), 'utf8');
      const hook = src.indexOf('useWindowSections({');
      expect(hook).toBeGreaterThan(-1);
      const earlyReturn = src.search(/^\s*if \(.*\) return <PageLoader/m);
      expect(earlyReturn).toBeGreaterThan(hook);
      const lineStart = src.lastIndexOf('\n', hook) + 1;
      expect(src.slice(lineStart, hook)).toMatch(/^\s*const sections = $/);   // statement tingkat atas, bukan di dalam if/&&/?:
      expect(src.match(/useWindowSections\(/g)).toHaveLength(1);
    });
  }
});
