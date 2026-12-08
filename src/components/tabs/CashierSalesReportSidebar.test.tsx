// @vitest-environment jsdom
// Laporan Penjualan per Kasir (id tab 'stall-sales-report'): periode di sidebar jendela.
import CashierSalesReportTab from '@/components/tabs/CashierSalesReportTab';
import { periodSidebarSuite } from '@/components/tabs/periodSidebarSuite';

periodSidebarSuite({
  name: 'Laporan Penjualan Kasir Lapak', tabId: 'stall-sales-report', label: 'Penjualan Kasir', nav: 'Periode Laporan Kasir Lapak', defaultPeriod: 'today',
  path: '/api/stall-pos/cashier-report',
  routes: { '/api/stall-pos/cashier-report': { stalls: [], names: {}, summary: { count: 0, revenue: 0, discount: 0 }, cashiers: [], shifts: [] } },
  ui: <CashierSalesReportTab creds="x" />,
});
