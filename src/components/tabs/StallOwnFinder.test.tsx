// @vitest-environment jsdom
// Lapak Sendiri: daftar Finder/Explorer (tampilan Tabel di jendela berchrome) untuk Kirim & Retur dan Setoran. Harga di Lapak (input per baris)
// sengaja tidak dikonversi. Klasik/Kartu tetap markup lama.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import StallOwnTab from '@/components/tabs/StallOwnTab';
import { setupKit, click, sec, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));

const ts = { seconds: 1767225600 };
const ROUTES = {
  '/api/stalls': { stalls: [{ id: 's1', code: 'L-1', name: 'Lapak Satu', address: '', warehouseId: 'w1', note: '', isActive: true, invoicePrefix: 'X', usernames: [], balance: 0, showOwnProducts: true, isStore: false, showInStorefront: true, logoUrl: '' }] },
  '/api/warehouses': { warehouses: [{ id: 'w1', name: 'Gudang Lapak' }, { id: 'w2', name: 'Gudang Pusat' }] },
  '/api/stall-own/shipments': { shipments: [
    { id: 'h1', docNumber: 'KRM-001', kind: 'send', stallId: 's1', stallName: 'Lapak Satu', fromWarehouseId: 'w2', fromWarehouseName: 'Gudang Pusat', docDate: '2026-01-02', items: [{ productId: 'p1', name: 'Keripik', qty: 10, price: 5000 }], totalQty: 10, totalValue: 50000, note: 'Kiriman awal', status: 'active', createdBy: 'admin', createdAt: ts },
    { id: 'h2', docNumber: 'RTR-002', kind: 'return', stallId: 's1', stallName: 'Lapak Satu', fromWarehouseId: 'w2', fromWarehouseName: 'Gudang Pusat', docDate: '2026-01-03', items: [{ productId: 'p1', name: 'Keripik', qty: 2, price: 5000 }], totalQty: 2, totalValue: 10000, note: '', status: 'void', createdBy: 'admin', createdAt: ts },
  ] },
  '/api/stall-own/settlements': { payables: [], settlements: [
    { id: 'z1', docNumber: 'STR-001', stallId: 's1', stallName: 'Lapak Satu', periodFrom: '2026-01-01', periodTo: '2026-01-07', totalAmount: 120000, linesCount: 4, items: [], status: 'unpaid', note: '', createdBy: 'admin', createdAt: ts, paidAt: null, paidBy: '' },
    { id: 'z2', docNumber: 'STR-002', stallId: 's1', stallName: 'Lapak Satu', periodFrom: '2026-01-08', periodTo: '2026-01-08', totalAmount: 30000, linesCount: 1, items: [], status: 'paid', note: '', createdBy: 'admin', createdAt: ts, paidAt: ts, paidBy: 'admin' },
  ] },
};

let kit: Kit;
beforeEach(() => { kit = setupKit(ROUTES); });
afterEach(() => kit.cleanup());

const tab = <StallOwnTab creds="x" can={() => true} />;
const L = { label: 'Lapak Sendiri' };
const LABEL: Record<string, string> = { settlements: 'Setoran Lapak', prices: 'Harga di Lapak' };
const byLabel = (root: ParentNode, l: string) => [...root.querySelectorAll('[aria-label]')].find(e => e.getAttribute('aria-label') === l) ?? null;
const go = (id: string) => click(sec(id) ?? byLabel(document, LABEL[id])!);
const T = (name: string) => document.querySelector(`[role="table"][aria-label="${name}"]`)!;
const heads = (name: string) => [...T(name).querySelectorAll('[role="columnheader"]')].map(h => h.textContent);
const rowOf = (text: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(text))!;
const selectAll = () => byLabel(document, 'Pilih semua di halaman ini') as HTMLButtonElement;
const calls = (method: string) => vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === method).map(c => String(c[0]));
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 30)); });
const confirmDanger = async () => { await click([...document.querySelectorAll('[role="alertdialog"] button')].pop()!); await settle(); };

const minOf = (track: string) => Number(/(\d+(?:\.\d+)?)px/.exec(track)![1]);
const tracks = (v: string) => v.match(/minmax\([^)]*\)|\S+/g) ?? [];
const budget = (v: string) => { const t = tracks(v); return t.reduce((a, x) => a + minOf(x), 0) + 8 * (t.length - 1) + 20; };
const expectBudget = (name: string) => {
  const el = T(name) as HTMLElement;
  expect(budget(el.style.getPropertyValue('--fl-cols-md'))).toBeLessThanOrEqual(560);
  expect(budget(el.style.getPropertyValue('--fl-cols-lg'))).toBeLessThanOrEqual(561);
  expect(budget(el.style.getPropertyValue('--fl-cols'))).toBeLessThanOrEqual(761);
};
const visibleText = (row: Element) => [...row.querySelectorAll('[role="cell"]')].filter(c => !c.className.includes('fl-hide-')).map(c => c.textContent).join(' ');

describe('Lapak Sendiri > Kirim & Retur', () => {
  const N = 'Daftar dokumen';
  it('role=table, header, baris, anggaran; info dokumen tetap di lebar sempit', async () => {
    await kit.show(tab, { ...L, width: 420 });
    expect(heads(N)).toEqual(['Pilih', 'Dokumen', 'Qty', 'Nilai', 'Dibuat Oleh', 'Aksi']);
    expect(T(N).querySelectorAll('.fl-row')).toHaveLength(2);
    expectBudget(N);
    const v = visibleText(rowOf('KRM-001'));
    for (const t of ['Kirim ke Lapak', 'Lapak Satu', 'Gudang Pusat', '2026-01-02', 'Keripik ×10', 'Kiriman awal', '10 pcs', '50.000']) expect(v).toContain(t);
    expect(visibleText(rowOf('RTR-002'))).toContain('Dibatalkan');
  });
  it('batalkan hanya untuk dokumen aktif; DELETE dokumen itu saja', async () => {
    await kit.show(tab, L);
    expect(byLabel(rowOf('RTR-002'), 'Batalkan dokumen')).toBeNull();
    await click(byLabel(rowOf('KRM-001'), 'Batalkan dokumen')!);
    await confirmDanger();
    expect(calls('DELETE')).toEqual(['/api/stall-own/shipments/h1']);
  });
  it('detail dibuka lewat chevron; pilih semua berlabel; checkbox unik; aksi sr-only', async () => {
    await kit.show(tab, L);
    await click(byLabel(rowOf('KRM-001'), 'Lihat detail')!);
    expect(document.querySelector('.fl-detail')!.textContent).toContain('Gudang Asal');
    await click(selectAll());
    expect(document.body.textContent).toContain('2 dipilih');
    const labels = [...T(N).querySelectorAll('.fl-row [aria-label^="Pilih "]')].map(b => b.getAttribute('aria-label'));
    expect(new Set(labels).size).toBe(2);
    const hs = [...T(N).querySelectorAll('[role="columnheader"]')];
    expect(hs[hs.length - 1].querySelector('.dsk-sr')!.textContent).toBe('Aksi');
  });
  it('Klasik dan Kartu: tanpa .fl-list; checkbox tanpa label finder', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('KRM-001');
    expect(selectAll()).toBeNull();
    kit.cleanup(); kit = setupKit(ROUTES);
    localStorage.setItem('viewMode:stall-own-shipments', 'card');
    await kit.show(tab, L);
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('KRM-001');
  });
});

describe('Lapak Sendiri > Setoran', () => {
  const N = 'Daftar setoran';
  it('role=table, header, baris, anggaran; status/lapak/periode/total tetap di lebar sempit', async () => {
    await kit.show(tab, { ...L, width: 420 });
    await go('settlements');
    expect(heads(N)).toEqual(['Pilih', 'Setoran', 'Total', 'Transaksi', 'Aksi']);
    expect(T(N).querySelectorAll('.fl-row')).toHaveLength(2);
    expectBudget(N);
    const v = visibleText(rowOf('STR-001'));
    for (const t of ['Belum dibayar', 'Lapak Satu', '2026-01-01 s/d 2026-01-07', '120.000']) expect(v).toContain(t);
    expect(visibleText(rowOf('STR-002'))).toContain('Dibayar');
    // Belum dibayar: Bayar + Batalkan + detail = 3 tombol muat di kolom aksi.
    const last = rowOf('STR-001').querySelector('[role="cell"]:last-child')!;
    expect(last.querySelectorAll('button')).toHaveLength(3);
    expect(minOf(tracks((T(N) as HTMLElement).style.getPropertyValue('--fl-cols')).pop()!)).toBeGreaterThanOrEqual(3 * 28 + 2 * 4);
  });
  it('batalkan setoran belum dibayar: DELETE setoran itu saja; yang dibayar tanpa tombol batal', async () => {
    await kit.show(tab, L);
    await go('settlements');
    expect(byLabel(rowOf('STR-002'), 'Batalkan setoran')).toBeNull();
    await click(byLabel(rowOf('STR-001'), 'Batalkan setoran')!);
    await confirmDanger();
    expect(calls('DELETE')).toEqual(['/api/stall-own/settlements/z1']);
  });
  it('Klasik: tanpa .fl-list', async () => {
    await kit.show(tab, { ...L, chrome: false });
    await go('settlements');
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('STR-001');
  });
});

describe('Lapak Sendiri > Harga di Lapak (tidak dikonversi)', () => {
  it('tetap markup lama (input harga per baris), tanpa .fl-list', async () => {
    await kit.show(tab, L);
    await go('prices');
    expect(document.querySelector('.fl-list')).toBeNull();
  });
});
