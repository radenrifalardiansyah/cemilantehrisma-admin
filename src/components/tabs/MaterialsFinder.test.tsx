// @vitest-environment jsdom
// Bahan Baku: daftar Finder/Explorer di jendela berchrome (tampilan Tabel) untuk sub-tab Stok dan Pembelian.
// Klasik/Kartu tetap markup lama. Daftar Belanja dan Hutang Supplier bukan tabel bertoggle (tidak dikonversi).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import MaterialsTab from '@/components/tabs/MaterialsTab';
import { setupKit, click, sec, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const T0 = 1_760_000_000;
const MATS = [
  { id: 'M1', name: 'Gula Pasir', unit: 'kg', stockQty: 5, avgCost: 14000, minStock: 10 },
  { id: 'M2', name: 'Teh Hitam', unit: 'kg', stockQty: 20, avgCost: 60000 },
  { id: 'M3', name: 'Susu Kental', unit: 'kaleng', stockQty: 0, avgCost: 12000 },
];
const pitem = (name: string, qty: number) => ({ materialId: 'M1', materialName: name, unit: 'kg', qty, price: 14000, subtotal: qty * 14000 });
const PURCH = [
  { id: 'P1', supplierName: 'Toko Makmur', items: [pitem('Gula Pasir', 3)], total: 42000, date: '2026-12-01', paymentStatus: 'belum_lunas', paymentState: 'sebagian', paidAmount: 10000, remaining: 32000, dueDate: '2026-12-20', createdAt: { seconds: T0 } },
  { id: 'P2', supplierName: 'CV Sentosa', items: [pitem('Teh Hitam', 2)], total: 120000, date: '2026-12-02', paymentStatus: 'lunas', createdAt: { seconds: T0 } },
  { id: 'P3', supplierName: 'UD Jaya', items: [pitem('Susu Kental', 1)], total: 12000, date: '2026-12-03', paymentStatus: 'lunas', voided: true, voidNote: 'salah input', createdAt: { seconds: T0 } },
  { id: 'P4', supplierName: 'PT Dari GR', items: [pitem('Gula Pasir', 1)], total: 14000, date: '2026-12-04', paymentStatus: 'lunas', grId: 'G1', poNumber: 'PO-7', grNumber: 'GR-9', createdAt: { seconds: T0 } },
];

let kit: Kit;
beforeEach(() => {
  kit = setupKit({
    '/api/materials': { materials: MATS },
    '/api/material-purchases': { purchases: PURCH },
    '/api/suppliers': { suppliers: [] },
    '/api/settings': { settings: {} },
    '/api/wallets': { wallets: [] }, '/api/wallets/balances': { balances: {} },
  });
  localStorage.setItem('viewMode:materials', 'table');
  localStorage.setItem('viewMode:material-purchases', 'table');
});
afterEach(() => kit.cleanup());

const tab = <MaterialsTab creds="x" />;
const open = async (subId: string, opts: { chrome?: boolean; width?: number } = {}) => {
  await kit.show(tab, { label: 'Bahan Baku', ...opts });
  const pill = sec(subId) ?? [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === (subId === 'stok' ? 'Stok' : 'Pembelian'));
  await click(pill); await act(async () => { await new Promise(r => setTimeout(r, 40)); });
};
const table = (name: string) => document.querySelector(`[role="table"][aria-label="${name}"]`);
const rowOf = (text: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(text))!;
const selectAll = () => document.querySelector<HTMLButtonElement>('[aria-label="Pilih semua di halaman ini"]')!;
const calls = (method: string) => vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === method);
const heads = (t: Element) => [...t.querySelectorAll('[role="columnheader"]')].map(h => h.textContent);
const narrowText = (row: Element) => [...row.querySelectorAll('[role="cell"]')].filter(c => !c.className.includes('fl-hide-')).map(c => c.textContent).join(' ');
const confirmDelete = () => click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
// Dialog konfirmasi dirender sebelum bar aksi massal di DOM: tombol Hapus pertama milik dialog.
const confirmBulk = () => click([...document.querySelectorAll('button')].filter(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))[0]);
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });
const bulkBtn = () => [...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!;

describe('Bahan Baku > Stok: daftar Finder/Explorer', () => {
  it('role=table, header, satu baris per bahan (urut nama), info utama di sel Bahan Baku', async () => {
    await open('stok');
    const t = table('Daftar bahan baku')!;
    expect(t).not.toBeNull();
    expect(heads(t)).toEqual(['Pilih', 'No', 'Bahan Baku', 'Nilai Stok', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(3);
    expect([...t.querySelectorAll('.fl-row')].map(r => r.textContent!.match(/Gula|Susu|Teh/)![0])).toEqual(['Gula', 'Susu', 'Teh']);
    const g = rowOf('Gula Pasir').textContent!;
    for (const x of ['Stok Menipis', 'Stok 5 kg', 'Rata-rata', '14.000']) expect(g).toContain(x);
    expect(rowOf('Teh Hitam').textContent).not.toContain('Stok Menipis');
  });
  it('aksi baris: Edit membuka form, Koreksi membuka dialog, Hapus mengirim DELETE bahan itu saja', async () => {
    await open('stok');
    await click(rowOf('Teh Hitam').querySelector('[aria-label="Edit"]')!);
    expect(document.querySelector('.modal-title')?.textContent).toMatch(/Edit/);
    await click([...document.querySelectorAll('button')].find(b => /^batal$/i.test(b.textContent?.trim() ?? ''))!);
    await click(rowOf('Susu Kental').querySelector('[aria-label="Hapus"]')!);
    await confirmDelete(); await settle();
    expect(calls('DELETE').map(c => String(c[0]).replace(/^https?:\/\/[^/]+/, ''))).toEqual(['/api/materials/M3']);
  });
  it('hapus massal = seleksi ∩ terfilter: centang semua lalu cari, hanya baris terlihat yang terkirim', async () => {
    await open('stok');
    await click(selectAll());
    expect(document.body.textContent).toContain('3 dipilih');
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama bahan"]')!, 'Teh');
    expect(table('Daftar bahan baku')!.querySelectorAll('.fl-row')).toHaveLength(1);
    expect(document.body.textContent).not.toContain('dipilih');
    await click(rowOf('Teh Hitam').querySelector('[aria-label="Pilih bahan baku Teh Hitam"]')!);
    expect(document.body.textContent).toContain('1 dipilih');
    await click(bulkBtn()); await confirmBulk(); await settle();
    const bulk = calls('POST').find(c => String(c[0]).endsWith('/api/materials/bulk-delete'))!;
    expect(JSON.parse((bulk[1] as RequestInit).body as string)).toEqual({ ids: ['M2'] });
  });
  it('filter Ada Stok juga membersihkan centang', async () => {
    await open('stok');
    await click(selectAll());
    expect(document.body.textContent).toContain('3 dipilih');
    await click(document.querySelector('[aria-label="Hanya yang ada stok"]')!);
    expect(table('Daftar bahan baku')!.querySelectorAll('.fl-row')).toHaveLength(2);
    expect(document.body.textContent).not.toContain('dipilih');
  });
  it('a11y: aria-rowcount, checkbox berlabel unik, kolom aksi punya label sr-only', async () => {
    await open('stok');
    const t = table('Daftar bahan baku')!;
    expect(t.getAttribute('aria-rowcount')).toBe('4');
    const labels = [...t.querySelectorAll('.fl-row [aria-label^="Pilih "]')].map(b => b.getAttribute('aria-label'));
    expect(labels).toEqual(['Pilih bahan baku Gula Pasir', 'Pilih bahan baku Susu Kental', 'Pilih bahan baku Teh Hitam']);
    const hs = [...t.querySelectorAll('[role="columnheader"]')];
    expect(hs[hs.length - 1].querySelector('.dsk-sr')!.textContent).toBe('Aksi');
    expect(rowOf('Gula Pasir').querySelectorAll('[aria-label="Koreksi Stok/Harga"], [aria-label="Edit"], [aria-label="Hapus"]')).toHaveLength(3);
  });
  it('lebar sempit: nama, badge Stok Menipis, stok, rata-rata, nilai tetap terlihat tanpa sel fl-hide-*', async () => {
    await open('stok', { width: 420 });
    const v = narrowText(rowOf('Gula Pasir'));
    for (const x of ['Gula Pasir', 'Stok Menipis', 'Stok 5 kg', 'Rata-rata', 'Rp']) expect(v).toContain(x);
    expect(rowOf('Gula Pasir').querySelector('[aria-label="Edit"]')).not.toBeNull();
  });
  it('Klasik (tanpa chrome): tanpa .fl-list dan checkbox tanpa label finder', async () => {
    await open('stok', { chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Gula Pasir');
    expect(document.querySelector('[aria-label="Pilih semua di halaman ini"]')).toBeNull();
    expect(document.querySelector('[aria-label^="Pilih bahan baku"]')).toBeNull();
  });
  it('tampilan Kartu: tanpa .fl-list', async () => {
    localStorage.setItem('viewMode:materials', 'card');
    await open('stok');
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Gula Pasir');
  });
});

describe('Bahan Baku > Pembelian: daftar Finder/Explorer', () => {
  it('role=table, header, satu baris per pembelian, info utama di sel Pembelian', async () => {
    await open('pembelian');
    const t = table('Daftar pembelian bahan baku')!;
    expect(t).not.toBeNull();
    expect(heads(t)).toEqual(['Pilih', 'No', 'Pembelian', 'Total', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(4);
    const a = rowOf('Toko Makmur').textContent!;
    for (const x of ['Sebagian', 'Sisa', 'dibayar', 'jatuh tempo', 'Gula Pasir (3 kg)', '42.000']) expect(a).toContain(x);
    expect(rowOf('UD Jaya').textContent).toContain('Dibatalkan');
    expect(rowOf('UD Jaya').textContent).toContain('Alasan batal: salah input');
    expect(rowOf('UD Jaya').getAttribute('data-dim')).toBe('true');
    expect(rowOf('PT Dari GR').textContent).toContain('dari PO-7 · GR-9');
  });
  it('aksi baris mengikuti status: pembelian GR tanpa Edit/Hapus/Batalkan, batal tanpa aksi, belum lunas punya Bayar+Tandai Lunas', async () => {
    await open('pembelian');
    const gr = rowOf('PT Dari GR');
    for (const l of ['Edit', 'Hapus', 'Batalkan pembelian']) expect(gr.querySelector(`[aria-label="${l}"]`)).toBeNull();
    expect(gr.querySelector('[aria-label="Download PDF nota"]')).not.toBeNull();
    const voided = rowOf('UD Jaya');
    expect(voided.querySelector('[aria-label="Hapus"]')).toBeNull();
    expect(voided.querySelector('[aria-label="Lihat Detail"]')).not.toBeNull();
    const debt = rowOf('Toko Makmur');
    const txt = [...debt.querySelectorAll('button')].map(b => b.textContent?.trim());
    expect(txt).toContain('Bayar'); expect(txt).toContain('Tandai Lunas');
    for (const l of ['Edit', 'Hapus', 'Batalkan pembelian']) expect(debt.querySelector(`[aria-label="${l}"]`)).not.toBeNull();
  });
  it('detail dibuka lewat Lihat Detail dan ditutup lagi', async () => {
    await open('pembelian');
    expect(document.querySelector('.fl-detail')).toBeNull();
    await click(rowOf('CV Sentosa').querySelector('[aria-label="Lihat Detail"]')!);
    expect(document.querySelector('.fl-detail')).not.toBeNull();
    expect(rowOf('CV Sentosa').querySelector('[aria-label="Lihat Detail"]')!.getAttribute('aria-expanded')).toBe('true');
    await click(rowOf('CV Sentosa').querySelector('[aria-label="Lihat Detail"]')!);
    expect(document.querySelector('.fl-detail')).toBeNull();
  });
  it('hapus per baris mengirim DELETE untuk pembelian itu saja', async () => {
    await open('pembelian');
    await click(rowOf('CV Sentosa').querySelector('[aria-label="Hapus"]')!);
    await confirmDelete(); await settle();
    expect(calls('DELETE').map(c => String(c[0]).replace(/^https?:\/\/[^/]+/, ''))).toEqual(['/api/material-purchases/P2']);
  });
  it('hapus massal = seleksi ∩ terfilter: centang semua lalu cari, hanya baris terlihat yang dihapus', async () => {
    await open('pembelian');
    await click(selectAll());
    expect(document.body.textContent).toContain('4 dipilih');
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama supplier"]')!, 'Sentosa');
    expect(table('Daftar pembelian bahan baku')!.querySelectorAll('.fl-row')).toHaveLength(1);
    expect(document.body.textContent).not.toContain('dipilih');
    await click(rowOf('CV Sentosa').querySelector('[aria-label^="Pilih pembelian CV Sentosa"]')!);
    expect(document.body.textContent).toContain('1 dipilih');
    await click(bulkBtn()); await confirmBulk(); await settle();
    expect(calls('DELETE').map(c => String(c[0]).replace(/^https?:\/\/[^/]+/, ''))).toEqual(['/api/material-purchases/P2']);
  });
  it('a11y: checkbox berlabel unik, kolom aksi sr-only', async () => {
    await open('pembelian');
    const t = table('Daftar pembelian bahan baku')!;
    expect(t.getAttribute('aria-rowcount')).toBe('5');
    const labels = [...t.querySelectorAll('.fl-row [aria-label^="Pilih "]')].map(b => b.getAttribute('aria-label'));
    expect(new Set(labels).size).toBe(4);
    const hs = [...t.querySelectorAll('[role="columnheader"]')];
    expect(hs[hs.length - 1].querySelector('.dsk-sr')!.textContent).toBe('Aksi');
  });
  it('lebar sempit: supplier, status, tanggal, sisa hutang, barang, GR, alasan batal, total tetap terlihat', async () => {
    await open('pembelian', { width: 420 });
    const v = narrowText(rowOf('Toko Makmur'));
    for (const x of ['Toko Makmur', 'Sebagian', 'Sisa', 'jatuh tempo', 'Gula Pasir (3 kg)', 'Rp']) expect(v).toContain(x);
    expect(narrowText(rowOf('UD Jaya'))).toContain('Alasan batal: salah input');
    expect(narrowText(rowOf('PT Dari GR'))).toContain('GR-9');
  });
  it('Klasik (tanpa chrome): tanpa .fl-list dan checkbox tanpa label finder', async () => {
    await open('pembelian', { chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Toko Makmur');
    expect(document.querySelector('[aria-label="Pilih semua di halaman ini"]')).toBeNull();
    expect(document.querySelector('[aria-label^="Pilih pembelian"]')).toBeNull();
  });
  it('tampilan Kartu: tanpa .fl-list', async () => {
    localStorage.setItem('viewMode:material-purchases', 'card');
    await open('pembelian');
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Toko Makmur');
  });
});
