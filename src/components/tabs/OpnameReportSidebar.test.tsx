// @vitest-environment jsdom
// Laporan Stok Opname (id tab 'opname-report'): periode di sidebar jendela; ganti periode mereset halaman seperti pill lama.
import { vi } from 'vitest';
import ProcurementReportTab from '@/components/tabs/ProcurementReportTab';
import { periodSidebarSuite } from '@/components/tabs/periodSidebarSuite';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

periodSidebarSuite({
  name: 'Laporan Stok Opname', tabId: 'opname-report', label: 'Laporan Opname', nav: 'Periode Laporan Stok Opname', defaultPeriod: 'month',
  path: '/api/reports/stock-opname',
  routes: {
    '/api/reports/stock-opname': {
      rows: [{ id: 'o1', createdAt: '2026-12-01T00:00:00Z', warehouseName: 'Gudang A', productName: 'Teh', delta: 1, unitCost: 1000, value: 1000 }],
      summary: { count: 1, unitsOver: 1, gain: 1000, unitsShort: 0, loss: 0, net: 1000, byWarehouse: [] },
    },
  },
  ui: <ProcurementReportTab creds="x" kind="opname" />,
});
