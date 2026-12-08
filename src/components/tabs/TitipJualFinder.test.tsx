// @vitest-environment jsdom
// Titip Jual: daftar Finder/Explorer (tampilan Tabel di jendela berchrome) untuk Produk, Penitip, Lapak, Terima & Retur, Rekap & Bayar,
// Opname, dan Dompet/Jurnal. Klasik/Kartu tetap markup lama. Anggaran lebar kolom dihitung dari variabel CSS yang dirender FinderList.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import TitipJualTab, { type TitipJualMode } from '@/components/tabs/TitipJualTab';
import { setupKit, click, sec, rowTexts, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const stall = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, code: `L-${id}`, name, address: 'Jl. Mawar', warehouseId: '', note: '', isActive: true, invoicePrefix: 'X', usernames: ['kasir1'], balance: 150000, showOwnProducts: false, isStore: false, showInStorefront: true, logoUrl: '', ...extra });
const consignor = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, code: `P-${id}`, name, phone: '0812', address: '', bankName: 'BCA', bankAccount: '123', bankHolder: '', note: '', logoUrl: '', scheme: 'commission', schemeValue: 20, isActive: true, ...extra });
const product = (id: string, name: string, consignorId: string, extra: Record<string, unknown> = {}) => ({ id, code: `K-${id}`, consignorId, name, unit: 'pcs', defaultPrice: 10000, scheme: null, schemeValue: null, note: '', isActive: true, minStock: 0, imageUrl: '', category: '', weight: '', description: '', ...extra });
const ts = { seconds: 1767225600 };

const ROUTES = {
  '/api/stalls': { stalls: [stall('s1', 'Lapak Satu'), stall('s2', 'Lapak Dua', { isActive: false, balance: -5000 })] },
  '/api/consignors': { consignors: [consignor('c1', 'Penitip Alfa'), consignor('c2', 'Penitip Beta', { scheme: null, schemeValue: 0, isActive: false })] },
  '/api/consign/products': {
    products: [product('p1', 'Keripik Pisang', 'c1', { minStock: 5 }), product('p2', 'Kue Kering', 'c1'), product('p3', 'Dodol', 'c2')],
    stallItems: [{ id: 'i1', productId: 'p1', stallId: 's1', price: null, scheme: null, schemeValue: null, stockQty: 3 }],
  },
  '/api/consign/stall-stats': { stats: {} },
  '/api/warehouses': { warehouses: [] }, '/api/master-banks': { banks: [] }, '/api/stalls/assignable-users': { users: [] }, '/api/categories': { categories: [] },
  '/api/consign/receipts': { hasAny: true, receipts: [
    { id: 'r1', docNumber: 'TRM-001', kind: 'in', consignorId: 'c1', consignorName: 'Penitip Alfa', stallId: 's1', stallName: 'Lapak Satu', toStallId: '', toStallName: '', docDate: '2026-01-02', items: [{ productId: 'p1', productName: 'Keripik Pisang', unit: 'pcs', qty: 10 }], totalQty: 10, note: 'Catatan masuk', createdBy: 'admin' },
    { id: 'r2', docNumber: 'RTR-002', kind: 'return', consignorId: 'c1', consignorName: 'Penitip Alfa', stallId: 's1', stallName: 'Lapak Satu', toStallId: '', toStallName: '', docDate: '2026-01-03', items: [{ productId: 'p2', productName: 'Kue Kering', unit: 'pcs', qty: 2 }], totalQty: 2, note: '', createdBy: 'admin' },
  ] },
  '/api/consign/settlements': { payables: [], settlements: [
    { id: 'z1', docNumber: 'RKP-001', stallId: 's1', stallName: 'Lapak Satu', consignorId: 'c1', consignorName: 'Penitip Alfa', periodFrom: '2026-01-01', periodTo: '2026-01-07', totalAmount: 250000, linesCount: 5, items: [], status: 'unpaid', note: '', createdBy: 'admin', createdAt: ts, paidAt: null, paidBy: '' },
    { id: 'z2', docNumber: 'RKP-002', stallId: 's1', stallName: 'Lapak Satu', consignorId: 'c2', consignorName: 'Penitip Beta', periodFrom: '2026-01-01', periodTo: '2026-01-01', totalAmount: 90000, linesCount: 2, items: [], status: 'paid', note: '', createdBy: 'admin', createdAt: ts, paidAt: ts, paidBy: 'admin' },
  ] },
  '/api/consign/adjustments': { hasAny: true, adjustments: [
    { id: 'a1', docNumber: 'ADJ-001', kind: 'damage', stallId: 's1', stallName: 'Lapak Satu', bearer: 'toko', docDate: '2026-01-04', items: [{ productId: 'p1', productName: 'Keripik Pisang', unit: 'pcs', consignorName: 'Penitip Alfa', before: 5, after: 3, delta: -2, compensation: 4000 }], totalDelta: -2, totalCompensation: 4000, note: 'Pecah', createdBy: 'admin' },
    { id: 'a2', docNumber: 'ADJ-002', kind: 'opname', stallId: 's1', stallName: 'Lapak Satu', bearer: 'none', docDate: '2026-01-05', items: [{ productId: 'p2', productName: 'Kue Kering', unit: 'pcs', consignorName: 'Penitip Alfa', before: 1, after: 2, delta: 1, compensation: 0 }], totalDelta: 1, totalCompensation: 0, note: '', createdBy: 'admin' },
  ] },
  '/api/consign/wallet-journal': { summary: { openingBalance: 0, inflow: 100000, outflow: 20000, currentBalance: 80000 }, entries: [
    { id: 'e1000', stallId: 's1', stallName: 'Lapak Satu', kind: 'manual_in', amount: 100000, note: 'Modal awal', category: 'modal', createdBy: 'admin', createdAt: ts, balanceAfter: 100000 },
    { id: 'e2000', stallId: 's1', stallName: 'Lapak Satu', kind: 'manual_out', amount: -20000, note: 'Beli plastik', category: 'operasional', createdBy: 'kasir1', createdAt: ts, balanceAfter: 80000 },
  ] },
};

let kit: Kit;
beforeEach(() => { kit = setupKit(ROUTES); });
afterEach(() => kit.cleanup());

const tab = (mode: TitipJualMode = 'main') => <TitipJualTab creds="x" can={() => true} mode={mode} />;
const L = { label: 'Titip Jual' };
const T = (name: string) => document.querySelector(`[role="table"][aria-label="${name}"]`)!;
const heads = (name: string) => [...T(name).querySelectorAll('[role="columnheader"]')].map(h => h.textContent);
const rowOf = (text: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(text))!;
const selectAll = () => document.querySelector<HTMLButtonElement>('[aria-label="Pilih semua di halaman ini"]')!;
const calls = (method: string) => vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === method).map(c => String(c[0]));
const LABEL: Record<string, string> = { consignors: 'Penitip', stalls: 'Lapak', receipts: 'Terima & Retur', settlements: 'Rekap & Bayar' };
// Sidebar bila tampil; di lebar sempit sidebar tidak ada, pakai pill sub-tab bawaan.
const byLabel = (root: ParentNode, l: string) => [...root.querySelectorAll('[aria-label]')].find(e => e.getAttribute('aria-label') === l) ?? null;
const go = (id: string) => click(sec(id) ?? byLabel(document, LABEL[id])!);
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 30)); });
const confirmDanger = async () => { await click([...document.querySelectorAll('[role="alertdialog"] button')].pop()!); await settle(); };

// Anggaran lebar: jumlah lebar minimum kolom + jarak 8px antar kolom + padding 20px.
const minOf = (track: string) => Number(/(\d+(?:\.\d+)?)px/.exec(track)![1]);
const tracks = (v: string) => v.match(/minmax\([^)]*\)|\S+/g) ?? [];
const budget = (v: string) => { const t = tracks(v); return t.reduce((a, x) => a + minOf(x), 0) + 8 * (t.length - 1) + 20; };
const budgets = (name: string) => {
  const el = T(name) as HTMLElement;
  return { md: budget(el.style.getPropertyValue('--fl-cols-md')), lg: budget(el.style.getPropertyValue('--fl-cols-lg')), full: budget(el.style.getPropertyValue('--fl-cols')) };
};
const expectBudget = (name: string) => { const b = budgets(name); expect(b.md).toBeLessThanOrEqual(560); expect(b.lg).toBeLessThanOrEqual(561); expect(b.full).toBeLessThanOrEqual(761); };
const visibleText = (row: Element) => [...row.querySelectorAll('[role="cell"]')].filter(c => !c.className.includes('fl-hide-')).map(c => c.textContent).join(' ');

describe('Titip Jual > Produk', () => {
  const N = 'Daftar produk';
  it('role=table, header, baris; anggaran lebar', async () => {
    await kit.show(tab(), L);
    expect(heads(N)).toEqual(['Pilih', 'Produk', 'Kategori', 'Stok', 'Aksi']);
    expect(T(N).querySelectorAll('.fl-row')).toHaveLength(3);
    expect(rowTexts().join('|')).toContain('Keripik Pisang');
    expectBudget(N);
  });
  it('lebar sempit: nama, kode, penitip, harga, skema, stok tetap terlihat tanpa sel fl-hide-*', async () => {
    await kit.show(tab(), { ...L, width: 420 });
    const v = visibleText(rowOf('Keripik Pisang'));
    for (const t of ['Keripik Pisang', 'K-p1', 'Penitip Alfa', 'Rp', 'pcs', 'Komisi 20%', '3', 'di 1 lapak']) expect(v).toContain(t);
    expect(visibleText(rowOf('Kue Kering'))).toContain('Belum ada lapak');
  });
  it('detail dibuka lewat chevron; hapus per baris DELETE produk itu saja', async () => {
    await kit.show(tab(), L);
    await click(rowOf('Dodol').querySelector('[aria-label="Lihat detail"]')!);
    expect(document.querySelector('.fl-detail')!.textContent).toContain('Kode Produk');
    await click(rowOf('Dodol').querySelector('[aria-label="Hapus"]')!);
    await confirmDanger();
    expect(calls('DELETE')).toEqual(['/api/consign/products/p3']);
  });
  it('pilih semua -> N dipilih; hapus massal hanya untuk yang dipilih', async () => {
    await kit.show(tab(), L);
    await click(selectAll());
    expect(document.body.textContent).toContain('3 dipilih');
    await click(selectAll());
    await click(rowOf('Kue Kering').querySelector('[aria-label="Pilih Kue Kering"]')!);
    expect(rowOf('Kue Kering').getAttribute('data-selected')).toBe('true');
    expect(document.body.textContent).toContain('1 dipilih');
    await click([...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!);
    await confirmDanger();
    expect(calls('DELETE')).toEqual(['/api/consign/products/p2']);
  });
  it('a11y: checkbox berlabel unik, kolom aksi punya label sr-only', async () => {
    await kit.show(tab(), L);
    const labels = [...T(N).querySelectorAll('.fl-row [aria-label^="Pilih "]')].map(b => b.getAttribute('aria-label'));
    expect(new Set(labels).size).toBe(3);
    const hs = [...T(N).querySelectorAll('[role="columnheader"]')];
    expect(hs[hs.length - 1].querySelector('.dsk-sr')!.textContent).toBe('Aksi');
    expect(T(N).getAttribute('aria-rowcount')).toBe('4');
  });
  it('Klasik dan Kartu: tanpa .fl-list; checkbox tanpa label finder', async () => {
    await kit.show(tab(), { ...L, chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Keripik Pisang');
    expect(document.querySelector('[aria-label="Pilih semua di halaman ini"]')).toBeNull();
    kit.cleanup(); kit = setupKit(ROUTES);
    localStorage.setItem('viewMode:consign-products', 'card');
    await kit.show(tab(), L);
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Keripik Pisang');
  });
});

describe('Titip Jual > Penitip', () => {
  const N = 'Daftar penitip';
  it('header, baris, anggaran; skema/status tetap di lebar sempit', async () => {
    await kit.show(tab(), { ...L, width: 420 });
    await go('consignors');
    expect(heads(N)).toEqual(['Pilih', 'Penitip', 'Skema', 'Produk', 'Aksi']);
    expect(T(N).querySelectorAll('.fl-row')).toHaveLength(2);
    expectBudget(N);
    const v = visibleText(rowOf('Penitip Alfa'));
    for (const t of ['P-c1', '0812', 'BCA 123', 'Komisi 20%']) expect(v).toContain(t);
    const b = visibleText(rowOf('Penitip Beta'));
    for (const t of ['Nonaktif', 'Belum ditentukan']) expect(b).toContain(t);
    for (const l of ['Riwayat & ringkasan', 'Edit', 'Hapus', 'Lihat detail']) expect(byLabel(rowOf('Penitip Alfa'), l), l).not.toBeNull();
  });
  it('hapus per baris DELETE penitip itu saja; Klasik tanpa .fl-list', async () => {
    await kit.show(tab(), L);
    await go('consignors');
    await click(rowOf('Penitip Beta').querySelector('[aria-label="Hapus"]')!);
    await confirmDanger();
    expect(calls('DELETE')).toEqual(['/api/consignors/c2']);
    kit.cleanup(); kit = setupKit(ROUTES);
    await kit.show(tab(), { ...L, chrome: false });
    await go('consignors');
    expect(document.querySelector('.fl-list')).toBeNull();
  });
});

describe('Titip Jual > Lapak', () => {
  const N = 'Daftar lapak';
  it('header, baris, anggaran; dompet, stok, petugas, statistik tetap di lebar sempit', async () => {
    await kit.show(tab(), { ...L, width: 420 });
    await go('stalls');
    expect(heads(N)).toEqual(['Pilih', 'Lapak', 'Dompet', 'Stok', 'Aksi']);
    expect(T(N).querySelectorAll('.fl-row')).toHaveLength(2);
    expectBudget(N);
    const v = visibleText(rowOf('Lapak Satu'));
    for (const t of ['L-s1', 'Jl. Mawar', '1 petugas', '150.000', 'Pendapatan', 'Penitip']) expect(v).toContain(t);
    expect(visibleText(rowOf('Lapak Dua'))).toContain('Nonaktif');
  });
  it('hapus per baris DELETE lapak itu saja', async () => {
    await kit.show(tab(), L);
    await go('stalls');
    await click(rowOf('Lapak Dua').querySelector('[aria-label="Hapus"]')!);
    await confirmDanger();
    expect(calls('DELETE')).toEqual(['/api/stalls/s2']);
  });
});

describe('Titip Jual > Terima & Retur', () => {
  const N = 'Daftar dokumen';
  it('header, baris, anggaran; info dokumen tetap di lebar sempit', async () => {
    await kit.show(tab(), { ...L, width: 420 });
    await go('receipts');
    expect(heads(N)).toEqual(['Pilih', 'Dokumen', 'Tanggal', 'Total', 'Dibuat Oleh', 'Aksi']);
    expect(T(N).querySelectorAll('.fl-row')).toHaveLength(2);
    expectBudget(N);
    const v = visibleText(rowOf('TRM-001'));
    for (const t of ['Terima', 'Lapak Satu', 'Penitip Alfa', 'Keripik Pisang ×10', 'Catatan masuk', '10']) expect(v).toContain(t);
  });
  it('hapus per baris DELETE dokumen itu saja', async () => {
    await kit.show(tab(), L);
    await go('receipts');
    await click(rowOf('RTR-002').querySelector('[aria-label="Hapus dokumen (stok dikembalikan)"]')!);
    await confirmDanger();
    expect(calls('DELETE')).toEqual(['/api/consign/receipts/r2']);
  });
});

describe('Titip Jual > Rekap & Bayar', () => {
  const N = 'Daftar rekap';
  it('header, baris, anggaran (6 tombol aksi muat); status/penitip/periode/total tetap di lebar sempit', async () => {
    await kit.show(tab(), { ...L, width: 420 });
    await go('settlements');
    expect(heads(N)).toEqual(['Pilih', 'Rekap', 'Total', 'Penjualan', 'Aksi']);
    expect(T(N).querySelectorAll('.fl-row')).toHaveLength(2);
    expectBudget(N);
    const act6 = (T(N).querySelector('.fl-row [role="cell"]:last-child') as HTMLElement);
    expect(act6.querySelectorAll('button')).toHaveLength(6);
    const track = tracks((T(N) as HTMLElement).style.getPropertyValue('--fl-cols')).pop()!;
    expect(minOf(track)).toBeGreaterThanOrEqual(6 * 28 + 5 * 4);
    const v = visibleText(rowOf('RKP-001'));
    for (const t of ['Belum dibayar', 'Penitip Alfa', 'Lapak Satu', '2026-01-01 s/d 2026-01-07', '250.000']) expect(v).toContain(t);
    expect(visibleText(rowOf('RKP-002'))).toContain('Dibayar');
  });
  it('hapus rekap belum dibayar DELETE rekap itu saja', async () => {
    await kit.show(tab(), L);
    await go('settlements');
    await click(rowOf('RKP-001').querySelector('[aria-label="Hapus rekap (penjualan bisa direkap ulang)"]')!);
    await confirmDanger();
    expect(calls('DELETE')).toEqual(['/api/consign/settlements/z1']);
  });
  it('pilih semua + aksi massal muncul', async () => {
    await kit.show(tab(), L);
    await go('settlements');
    await click(selectAll());
    expect(document.body.textContent).toContain('2 dipilih');
    expect(document.body.textContent).toContain('Bayar (1)');
  });
});

describe('Titip Jual > Opname & Penyesuaian', () => {
  const N = 'Daftar dokumen';
  it('header, baris, anggaran; jenis, penanggung, kompensasi, catatan tetap di lebar sempit', async () => {
    await kit.show(tab('opname'), { ...L, width: 420 });
    expect(heads(N)).toEqual(['Pilih', 'Dokumen', 'Tanggal', 'Selisih', 'Dibuat Oleh', 'Aksi']);
    expect(T(N).querySelectorAll('.fl-row')).toHaveLength(2);
    expectBudget(N);
    const v = visibleText(rowOf('ADJ-001'));
    for (const t of ['Rusak', 'Ditanggung toko', 'Lapak Satu', 'Keripik Pisang -2', 'Kompensasi ke penitip', 'Pecah', '-2']) expect(v).toContain(t);
  });
  it('batalkan per baris DELETE dokumen itu saja', async () => {
    await kit.show(tab('opname'), L);
    await click(rowOf('ADJ-002').querySelector('[aria-label="Batalkan dokumen"]')!);
    await confirmDanger();
    expect(calls('DELETE')).toEqual(['/api/consign/adjustments/a2']);
  });
});

describe('Titip Jual > Dompet & Jurnal', () => {
  it('daftar dompet: header, baris, anggaran, aksi jurnal membuka jurnal kas', async () => {
    await kit.show(tab('journal'), { ...L, width: 420 });
    const N = 'Daftar dompet';
    expect(heads(N)).toEqual(['Pilih', 'Dompet lapak', 'Saldo', 'Aksi']);
    expect(T(N).querySelectorAll('.fl-row')).toHaveLength(2);
    expectBudget(N);
    const v = visibleText(rowOf('Lapak Dua'));
    for (const t of ['Dompet Lapak', 'Nonaktif', 'L-s2', '5.000']) expect(v).toContain(t);
    await click(rowOf('Lapak Satu').querySelector('[aria-label="Lihat jurnal kas"]')!);
    await settle();
    expect(heads('Daftar entri kas')).toEqual(['Pilih', 'Jenis', 'Waktu', 'Jumlah']);
  });
  it('jurnal kas: baris, anggaran, jumlah + saldo + keterangan tetap di lebar sempit; tanpa kolom aksi', async () => {
    await kit.show(tab('journal'), { ...L, width: 420 });
    await click(rowOf('Lapak Satu').querySelector('[aria-label="Lihat jurnal kas"]')!);
    await settle();
    const N = 'Daftar entri kas';
    expect(T(N).querySelectorAll('.fl-row')).toHaveLength(2);
    expectBudget(N);
    const v = visibleText(rowOf('Modal awal'));
    for (const t of ['Modal awal', '+Rp', '100.000', 'saldo', 'admin']) expect(v).toContain(t);
    expect(visibleText(rowOf('Beli plastik'))).toContain('-Rp');
    const labels = [...T(N).querySelectorAll('.fl-row [aria-label^="Pilih "]')].map(b => b.getAttribute('aria-label'));
    expect(new Set(labels).size).toBe(2);
  });
  it('Klasik: tanpa .fl-list', async () => {
    await kit.show(tab('journal'), { ...L, chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Lapak Satu');
  });
});
