// @vitest-environment jsdom
// Laporan Produk (id tab 'product-report'): periode di sidebar jendela; ganti periode juga mereset halaman seperti pill lama.
import { vi } from 'vitest';
import ProductReportTab from '@/components/tabs/ProductReportTab';
import { periodSidebarSuite } from '@/components/tabs/periodSidebarSuite';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/ProductReportPDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/components/tabs/ClosingPanel', () => ({ default: () => null }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

periodSidebarSuite({
  name: 'Laporan Produk', tabId: 'product-report', label: 'Laporan Produk', nav: 'Periode Laporan Produk', defaultPeriod: 'month',
  path: '/api/analytics/product-report',
  routes: {
    '/api/analytics/product-report': { products: [], totalQty: 0, totalRevenue: 0, trendProducts: [], dailyTrend: [] },
    '/api/products': { products: [] }, '/api/categories': { categories: [] }, '/api/settings': { settings: {} },
  },
  ui: <ProductReportTab creds="x" can={() => true} canWallet={() => true} isSuperAdmin />,
});
