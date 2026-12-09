// @vitest-environment jsdom
// Laporan PO / GR / Opname: filter status di sidebar jendela (PO dan GR); opname: sidebar Periode (tanpa filter status). Tab NYATA di WindowFrame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProcurementReportTab from '@/components/tabs/ProcurementReportTab';
import { setupKit, click, sec, secLabel, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const po = (n: number, status: string) => ({ id: `p${n}`, poNumber: `PO-${n}`, date: '2026-12-01', supplierName: 'UD Tani', items: 'Gula', total: 1000, status, expectedDate: null, receivedValue: 0, late: false });
const gr = (n: number, status: string) => ({ id: `g${n}`, grNumber: `GR-${n}`, doNumber: `DO-${n}`, poNumber: 'PO-1', supplierName: 'UD Tani', receivedDate: '2026-12-01', items: 'Gula', total: 1000, status, approvedBy: null, paymentStatus: null, purchaseVoided: false });
const PO_ROWS = [po(1, 'draft'), po(2, 'draft'), po(3, 'disetujui'), po(4, 'terkirim'), po(5, 'batal')];
const GR_ROWS = [gr(1, 'draft'), gr(2, 'approved'), gr(3, 'approved'), gr(4, 'dibatalkan')];
const poSummary = { count: 5, byStatus: {}, totalValue: 4000, receivedValue: 0, outstandingValue: 4000, lateCount: 0, bySupplier: [] };
const grSummary = { count: 4, approvedValue: 2000, unpaidValue: 0, pendingValue: 1000, bySupplier: [] };
const opSummary = { count: 1, unitsOver: 1, gain: 1000, unitsShort: 0, loss: 0, net: 1000, byWarehouse: [] };
const routesFor = (poRows: unknown[] = PO_ROWS) => ({
  '/api/reports/purchase-orders': { rows: poRows, summary: poSummary },
  '/api/reports/goods-receipts': { rows: GR_ROWS, summary: grSummary },
  '/api/reports/stock-opname': { rows: [{ id: 'o1', createdAt: '2026-12-01T00:00:00Z', warehouseName: 'Gudang A', productName: 'Teh', delta: 1, unitCost: 1000, value: 1000 }], summary: opSummary },
});
let kit: Kit;
beforeEach(() => { kit = setupKit(routesFor()); });
afterEach(() => kit.cleanup());
const poTab = <ProcurementReportTab creds="x" kind="po" />;
const grTab = <ProcurementReportTab creds="x" kind="gr" />;
const chip = () => document.querySelector('.dsk-chip')?.textContent ?? '';
const rowCount = () => Number(/Rincian \((\d+)\)/.exec(document.body.textContent ?? '')?.[1]);
const headerStatus = (text: string) => [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === text && !b.closest('nav') && !b.closest('[data-popover-layer]'));

describe('Laporan PO: filter status di sidebar', () => {
  it('Semua + semua status nyata dengan jumlah dari baris periode termuat (nol redup tapi bisa diklik)', async () => {
    await kit.show(poTab, { label: 'Laporan PO' });
    expect(secLabel('semua')).toBe('Semua PO, 5');
    expect(secLabel('draft')).toBe('Draft, 2');
    expect(secLabel('disetujui')).toBe('Disetujui, 1');
    expect(secLabel('terkirim')).toBe('Terkirim, 1');
    expect(secLabel('batal')).toBe('Dibatalkan, 1');
    expect(secLabel('diterima')).toBe('Diterima Penuh, 0');
    expect(sec('diterima').getAttribute('data-zero')).toBe('true');
    expect(sec('diterima').disabled).toBe(false);
    expect(document.querySelectorAll('nav[aria-label="Filter Laporan PO"] [data-sec]')).toHaveLength(7);
  });
  it('klik memfilter rincian; chip, judul; hapus lewat chip; filter header disembunyikan', async () => {
    await kit.show(poTab, { label: 'Laporan PO' });
    expect(headerStatus('Semua status')).toBeUndefined();
    expect(rowCount()).toBe(5);
    await click(sec('draft'));
    expect(rowCount()).toBe(2);
    expect(chip()).toContain('Filter: Draft');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Laporan PO / Draft');
    await click(sec('diterima'));                                            // nol: tetap bisa diklik, hasil kosong
    expect(document.body.textContent).toContain('Tidak ada data yang cocok');
    await click(document.querySelector('.dsk-chip button')!);
    expect(rowCount()).toBe(5);
    expect(document.querySelector('.dsk-chip')).toBeNull();
  });
  it('baris mencapai batas server (5000): tanpa angka', async () => {
    kit.cleanup();
    kit = setupKit(routesFor(Array.from({ length: 5000 }, (_, i) => po(i, 'draft'))));
    await kit.show(poTab, { label: 'Laporan PO' });
    expect(secLabel('draft')).toBe('Draft');
    expect(secLabel('semua')).toBe('Semua PO');
  }, 30000);
  it('laporan gagal dimuat: tanpa angka', async () => {
    kit.cleanup();
    kit = setupKit({ ...routesFor(), '/api/reports/purchase-orders': { __status: 500 } });
    await kit.show(poTab, { label: 'Laporan PO' });
    expect(secLabel('draft')).toBe('Draft');
  });
  it('Klasik: tanpa sidebar/chip; FilterSelect status lama utuh', async () => {
    await kit.show(poTab, { label: 'Laporan PO', chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelector('.dsk-chip')).toBeNull();
    expect(headerStatus('Semua status')).toBeDefined();
    await click(headerStatus('Semua status')!);
    await click([...document.querySelectorAll<HTMLElement>('[data-popover-layer] button')].find(b => b.textContent?.trim() === 'Draft')!);
    expect(rowCount()).toBe(2);
  });
  it('sidebar tersembunyi (600px): FilterSelect status muncul lagi dan memunculkan chip', async () => {
    await kit.show(poTab, { label: 'Laporan PO', width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    await click(headerStatus('Semua status')!);
    await click([...document.querySelectorAll<HTMLElement>('[data-popover-layer] button')].find(b => b.textContent?.trim() === 'Disetujui')!);
    expect(rowCount()).toBe(1);
    expect(chip()).toContain('Filter: Disetujui');
  });
  it('tidak ada fetch tambahan dibanding Klasik', async () => {
    const count = () => vi.mocked(fetch).mock.calls.map(c => String(c[0]).split('?')[0]).sort().join(',');
    await kit.show(poTab, { label: 'Laporan PO' });
    const inChrome = count();
    kit.cleanup();
    kit = setupKit(routesFor());
    await kit.show(poTab, { label: 'Laporan PO', chrome: false });
    expect(inChrome).toBe(count());
  });
});

describe('Laporan GR dan Opname', () => {
  it('GR: status GR nyata (Draft/Approved/Dibatalkan) dengan jumlah; klik memfilter', async () => {
    await kit.show(grTab, { label: 'Laporan GR' });
    expect(secLabel('semua')).toBe('Semua GR, 4');
    expect(secLabel('draft')).toBe('Draft, 1');
    expect(secLabel('approved')).toBe('Approved, 2');
    expect(secLabel('dibatalkan')).toBe('Dibatalkan, 1');
    expect(sec('batal')).toBeNull();                       // status PO tidak bocor ke GR
    await click(sec('approved'));
    expect(rowCount()).toBe(2);
    expect(chip()).toContain('Filter: Approved');
  });
  it('Opname: tanpa filter status/Filter; sidebar-nya berisi Periode (lihat OpnameReportSidebar.test.tsx), judul = menu / periode', async () => {
    await kit.show(<ProcurementReportTab creds="x" kind="opname" />, { label: 'Laporan Opname' });
    expect(document.querySelector('nav[aria-label^="Filter Laporan"]')).toBeNull();
    expect(document.querySelector('nav[aria-label="Periode Laporan Stok Opname"]')).not.toBeNull();
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Laporan Opname / Bulan Ini');
    expect(document.querySelector('.dsk-chip')).toBeNull();
  });
});
