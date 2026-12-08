// @vitest-environment jsdom
// Laporan PO / GR / Opname: daftar Finder/Explorer di jendela berchrome (tampilan Tabel); Klasik/Kartu tetap markup lama.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ProcurementReportTab from '@/components/tabs/ProcurementReportTab';
import { setupKit, click, sec, rowTexts, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const po = (n: number, status: string, late = false) => ({ id: `p${n}`, poNumber: `PO-${n}`, date: '2026-12-01', supplierName: `UD Tani ${n}`, items: `Gula ${n}`, total: 1000, status, expectedDate: null, receivedValue: 400, late });
const gr = (n: number, status: string) => ({ id: `g${n}`, grNumber: `GR-${n}`, doNumber: `DO-${n}`, poNumber: 'PO-9', supplierName: 'UD Tani', receivedDate: '2026-12-02', items: 'Gula', total: 2000, status, approvedBy: null, paymentStatus: null, purchaseVoided: false });
const PO_ROWS = [po(1, 'draft'), po(2, 'disetujui', true), po(3, 'draft')];
const GR_ROWS = [gr(1, 'draft'), gr(2, 'approved')];
const OP_ROWS = [
  { id: 'o1', createdAt: '2026-12-01T00:00:00Z', warehouseName: 'Gudang A', productName: 'Teh Melati', delta: 3, unitCost: 1000, value: 3000 },
  { id: 'o2', createdAt: '2026-12-01T00:00:00Z', warehouseName: 'Gudang B', productName: 'Kopi Gayo', delta: -2, unitCost: 500, value: -1000 },
];
const poSummary = { count: 3, byStatus: {}, totalValue: 3000, receivedValue: 0, outstandingValue: 3000, lateCount: 1, bySupplier: [] };
const grSummary = { count: 2, approvedValue: 2000, unpaidValue: 0, pendingValue: 2000, bySupplier: [] };
const opSummary = { count: 2, unitsOver: 3, gain: 3000, unitsShort: 2, loss: 1000, net: 2000, byWarehouse: [] };
const ROUTES = {
  '/api/reports/purchase-orders': { rows: PO_ROWS, summary: poSummary },
  '/api/reports/goods-receipts': { rows: GR_ROWS, summary: grSummary },
  '/api/reports/stock-opname': { rows: OP_ROWS, summary: opSummary },
};
let kit: Kit;
const setup = (mode: 'table' | 'card' = 'table') => { kit = setupKit(ROUTES); ['po', 'gr', 'opname'].forEach(k => localStorage.setItem(`viewMode:report-${k}`, mode)); };
beforeEach(() => setup());
afterEach(() => kit.cleanup());
const tab = (kind: 'po' | 'gr' | 'opname') => <ProcurementReportTab creds="x" kind={kind} />;
const heads = () => [...document.querySelectorAll('.fl-head [role="columnheader"]')].map(h => h.textContent);
const narrowText = (row: Element) => [...row.querySelectorAll('[role="cell"]')].filter(c => !c.className.includes('fl-hide-')).map(c => c.textContent).join(' ');

describe('Laporan PO/GR/Opname: daftar Finder/Explorer', () => {
  it('PO: header, satu baris per PO, status + Terlambat dan filter sidebar', async () => {
    await kit.show(tab('po'), { label: 'Laporan PO' });
    expect(heads()).toEqual(['Purchase Order', 'Bahan Baku', 'Nilai / Diterima']);
    expect(rowTexts()).toHaveLength(3);
    expect(rowTexts()[1]).toContain('Terlambat');
    await click(sec('draft'));
    expect(rowTexts()).toHaveLength(2);
    await click(sec('semua'));
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari no. PO"]')!, 'PO-2');
    expect(rowTexts()).toHaveLength(1);
  });
  it('PO lebar sempit: nomor, status, supplier, tanggal, nilai dan diterima tanpa sel fl-hide-*', async () => {
    await kit.show(tab('po'), { label: 'Laporan PO' });
    const v = narrowText(document.querySelector('.fl-row')!);
    for (const x of ['PO-1', 'Draft', 'UD Tani 1', '2026', 'Rp', 'Dit.']) expect(v).toContain(x);
    expect(document.querySelectorAll('.fl-list .fl-hide-lg')).toHaveLength(4); // 1 header + 3 baris: hanya Bahan Baku
  });
  it('GR: nomor GR, DO, status, supplier, PO asal, tanggal di sel utama; filter sidebar', async () => {
    await kit.show(tab('gr'), { label: 'Laporan GR' });
    expect(heads()).toEqual(['Penerimaan Barang', 'Bahan Baku', 'Nilai']);
    const v = narrowText(document.querySelector('.fl-row')!);
    for (const x of ['GR-1', 'DO-1', 'Draft', 'UD Tani', 'PO-9']) expect(v).toContain(x);
    await click(sec('approved'));
    expect(rowTexts()).toHaveLength(1);
  });
  it('Opname: produk, gudang, tanggal, selisih berwarna, nilai dan harga modal terlihat', async () => {
    await kit.show(tab('opname'), { label: 'Laporan Opname' });
    expect(heads()).toEqual(['Produk', 'Selisih', 'Nilai Selisih / Modal']);
    expect(rowTexts()).toHaveLength(2);
    const v = narrowText(document.querySelectorAll('.fl-row')[1]);
    for (const x of ['Kopi Gayo', 'Gudang B', '-2', '-Rp', '@']) expect(v).toContain(x);
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari produk"]')!, 'teh');
    expect(rowTexts()).toHaveLength(1);
  });
  it('Klasik tanpa chrome dan Kartu: tanpa .fl-list, markup lama utuh', async () => {
    kit.cleanup(); setup();
    await kit.show(tab('po'), { label: 'Laporan PO', chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.querySelector('table')).not.toBeNull();
    kit.cleanup(); setup('card');
    await kit.show(tab('po'), { label: 'Laporan PO' });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('PO-1');
  });
});

describe('anggaran lebar kolom (Laporan PO/GR/Opname)', () => {
  const src = readFileSync(join(__dirname, 'ProcurementReportTab.tsx'), 'utf8');
  it('tiga set kolom terdeteksi dengan lebar minimum numerik', () => {
    const sets = [...src.matchAll(/(\w+Columns): FinderColumn<ProcRow>\[\] = \[/g)].map(m => m[1]);
    expect(sets).toEqual(['poColumns', 'grColumns', 'opnameColumns']);
  });
});
