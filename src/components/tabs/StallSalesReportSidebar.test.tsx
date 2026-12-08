// @vitest-environment jsdom
// Laporan Penjualan Lapak (id tab 'stall-report'): periode di sidebar jendela.
import StallSalesReportTab from '@/components/tabs/StallSalesReportTab';
import { periodSidebarSuite } from '@/components/tabs/periodSidebarSuite';

periodSidebarSuite({
  name: 'Laporan Penjualan Lapak', tabId: 'stall-report', label: 'Penjualan Lapak', nav: 'Periode Laporan Lapak', defaultPeriod: 'month',
  path: '/api/stall-pos/report',
  routes: { '/api/stall-pos/report': { stallOptions: [], summary: { count: 0, revenue: 0, discount: 0, ownRevenue: 0, ownCost: 0, consignSold: 0, consignorShare: 0, ourConsign: 0, lossCompensation: 0, storeShare: 0, grossProfit: 0 }, methods: [], daily: [], stalls: [], products: [], consignors: [] } },
  ui: <StallSalesReportTab creds="x" />,
});
