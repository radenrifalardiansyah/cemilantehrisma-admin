// @vitest-environment jsdom
// Mitra: daftar Finder/Explorer di jendela berchrome (tampilan Tabel) untuk sub-tab Lokasi, Kirim Stok, Rekap Harian, Transfer Mitra.
// Klasik/Kartu tetap markup lama.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import ConsignmentTab from '@/components/tabs/ConsignmentTab';
import { setupKit, click, sec, rowTexts, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const T0 = 1_760_000_000;
const LOCS = [
  { id: 'L1', name: 'Warung Bu Yanti', code: 'MTR001', contactName: 'Bu Yanti', contactPhone: '0811', address: 'Jl. Melati 5', note: '', waGroup: 'g1' },
  { id: 'L2', name: 'Kios Pak Joko', code: 'MTR002', contactName: 'Pak Joko', contactPhone: '0822', address: 'Jl. Kenanga 2', note: '', isActive: false },
  { id: 'L3', name: 'Toko Sari', code: 'MTR003', contactName: '', contactPhone: '', address: '', note: '' },
];
const item = (n: string, qty: number) => ({ productId: n, productName: n, qty, hargaTitip: 1000, subtotal: qty * 1000 });
const SHIPS = [
  { id: 'S1', locationId: 'L1', locationName: 'Warung Bu Yanti', items: [item('Teh Botol', 10)], status: 'draft', deliverySeq: 3, createdAt: { seconds: T0 } },
  { id: 'S2', locationId: 'L2', locationName: 'Kios Pak Joko', items: [item('Teh Kotak', 5), item('Teh Gelas', 2)], status: 'approved', note: 'titip pagi', createdAt: { seconds: T0 } },
  { id: 'S3', locationId: 'L3', locationName: 'Toko Sari', items: [item('Teh Botol', 1)], status: 'ditolak', rejectedBy: 'Admin', rejectReason: 'stok kurang', createdAt: { seconds: T0 } },
];
const ri = (n: string, sold: number) => ({ productId: n, productName: n, qtySold: sold, qtyRetur: 0, qtyReject: 0, hargaTitip: 1000, revenue: sold * 1000 });
const RECAPS = [
  { id: 'R1', locationId: 'L1', locationName: 'Warung Bu Yanti', items: [ri('Teh Botol', 4)], totalSold: 4, totalRetur: 1, totalReject: 2, totalRevenue: 4000, paymentStatus: 'belum_lunas', paymentState: 'sebagian', paidAmount: 1000, remaining: 3000, hasPayments: true, createdAt: { seconds: T0 } },
  { id: 'R2', locationId: 'L2', locationName: 'Kios Pak Joko', items: [ri('Teh Kotak', 2)], totalSold: 2, totalRetur: 0, totalReject: 0, totalRevenue: 2000, paymentStatus: 'lunas', note: 'lunas tunai', createdAt: { seconds: T0 } },
  { id: 'R3', locationId: 'L3', locationName: 'Toko Sari', items: [ri('Teh Gelas', 1)], totalSold: 1, totalRetur: 0, totalReject: 0, totalRevenue: 1000, paymentStatus: 'belum_lunas', paymentState: 'belum_lunas', remaining: 1000, createdAt: { seconds: T0 } },
];
const tr = (id: string, doc: string, status: string, extra: Record<string, unknown> = {}) => ({ id, docNumber: doc, fromLocationId: 'L1', fromLocationName: 'Warung Bu Yanti', toLocationId: 'L3', toLocationName: 'Toko Sari', items: [{ productId: 'p', productName: 'Teh Botol', qty: 3, hargaTitip: 1000 }], note: null, status, createdAt: { seconds: T0 }, ...extra });
const TRANSFERS = [tr('T1', 'TRF-001', 'draft'), tr('T2', 'TRF-002', 'approved', { approvedBy: 'Admin', approvedAt: { seconds: T0 } }), tr('T3', 'TRF-003', 'ditolak', { rejectedBy: 'Admin', rejectReason: 'salah mitra' })];

let kit: Kit;
beforeEach(() => {
  kit = setupKit({
    '/api/consignment/locations': { locations: LOCS },
    '/api/consignment/stock': { stock: { L1: [{ productId: 'p', productName: 'Teh Botol', stockQty: 7, hargaTitip: 1000 }] } },
    '/api/consignment/send': { shipments: SHIPS },
    '/api/consignment/recap': { recaps: RECAPS },
    '/api/consignment/transfers': { transfers: TRANSFERS },
    '/api/warehouses': { warehouses: [] },
    '/api/wallets': { wallets: [] }, '/api/wallets/balances': { balances: {} },
  });
});
afterEach(() => kit.cleanup());
// Lokasi default-nya Kartu; tes ini membahas tampilan Tabel.
beforeEach(() => { localStorage.setItem('viewMode:consignment-locations', 'table'); });
const tab = <ConsignmentTab creds="x" products={[]} can={() => true} />;
const L = { label: 'Mitra' };
const PILL: Record<string, string> = { lokasi: 'Lokasi', kirim: 'Kirim Stok', rekap: 'Rekap Harian', transfer: 'Transfer Mitra' };
const open = async (sub: string, opts: { chrome?: boolean; width?: number } = {}) => { await kit.show(tab, { ...L, ...opts });
  const pill = sec(sub) ?? [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === PILL[sub]);
  await click(pill); await act(async () => { await new Promise(r => setTimeout(r, 40)); }); };
const table = (name: string) => document.querySelector(`[role="table"][aria-label="${name}"]`);
const rowOf = (text: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(text))!;
const selectAll = () => document.querySelector<HTMLButtonElement>('[aria-label="Pilih semua di halaman ini"]')!;
const calls = (method: string) => vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === method).map(c => String(c[0]));
const heads = (t: Element) => [...t.querySelectorAll('[role="columnheader"]')].map(h => h.textContent);
const narrowText = (row: Element) => [...row.querySelectorAll('[role="cell"]')].filter(c => !c.className.includes('fl-hide-')).map(c => c.textContent).join(' ');
const confirmDelete = () => click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);

describe('Mitra: jumlah request saat dibuka', () => {
  it('stok semua lokasi diambil dengan satu request, bukan satu per lokasi', async () => {
    await open('lokasi');
    const urls = vi.mocked(fetch).mock.calls.map(c => String(c[0]));
    expect(urls.filter(u => u.endsWith('/api/consignment/stock'))).toHaveLength(1);
    expect(urls.filter(u => /\/locations\/[^/]+\/stock/.test(u))).toEqual([]);
    expect(document.body.textContent).toContain('7 pcs');
  });
});

describe('Mitra > Lokasi: daftar Finder/Explorer', () => {
  it('role=table, header kolom, satu baris per lokasi, info utama di sel Lokasi', async () => {
    await open('lokasi');
    const t = table('Daftar lokasi mitra')!;
    expect(t).not.toBeNull();
    expect(heads(t)).toEqual(['Pilih', 'No', 'Lokasi', 'Kontak', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(3);
    const a = rowOf('Warung Bu Yanti').textContent!;
    for (const x of ['MTR001', 'Aktif', 'Grup WA']) expect(a).toContain(x);
    expect(a).not.toContain('Dikirim');                                     // angka ringkasan hanya di kotak-kotak, tidak diulang di baris
    expect(rowOf('Kios Pak Joko').textContent).toContain('Nonaktif');
    expect(rowOf('Kios Pak Joko').getAttribute('data-dim')).toBe('true');
  });
  it('Kirim Stok/Rekap/Transfer dinonaktifkan untuk mitra nonaktif; Edit membuka form', async () => {
    await open('lokasi');
    const off = rowOf('Kios Pak Joko');
    expect(off.querySelector<HTMLButtonElement>('[aria-label="Kirim Stok"]')!.disabled).toBe(true);
    expect(off.querySelector<HTMLButtonElement>('[aria-label="Rekap Harian"]')!.disabled).toBe(true);
    expect(off.querySelector<HTMLButtonElement>('[aria-label="Transfer stok dari mitra ini"]')!.disabled).toBe(true);
    await click(rowOf('Toko Sari').querySelector('[aria-label="Edit"]')!);
    expect(document.querySelector('.modal-title')?.textContent).toContain('Edit Lokasi');
  });
  it('stat tile selalu tampil di bawah baris; kontak muncul lewat chevron dan hilang lagi', async () => {
    await open('lokasi');
    const tiles = () => Array.from(document.querySelectorAll('.fl-detail')).filter(d => d.textContent!.includes('% Terealisasi'));
    expect(tiles().length).toBe(3);                                         // satu per lokasi, tanpa membuka apa pun
    const detailText = () => Array.from(document.querySelectorAll('.fl-detail')).map(d => d.textContent).join(' ');
    expect(detailText()).not.toContain('Jl. Melati 5');
    await click(rowOf('Warung Bu Yanti').querySelector('[aria-label="Lihat detail"]')!);
    expect(detailText()).toContain('Jl. Melati 5');
    expect(tiles().length).toBe(3);
    await click(rowOf('Warung Bu Yanti').querySelector('[aria-label="Sembunyikan detail"]')!);
    expect(detailText()).not.toContain('Jl. Melati 5');
    expect(tiles().length).toBe(3);
  });
  it('hapus per baris mengirim DELETE untuk lokasi itu saja', async () => {
    await open('lokasi');
    await click(rowOf('Toko Sari').querySelector('[aria-label="Hapus"]')!);
    await confirmDelete();
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    expect(calls('DELETE')).toEqual(['/api/consignment/locations/L3']);
  });
  it('pilih semua + hapus massal menghapus lokasi terpilih', async () => {
    await open('lokasi');
    await click(selectAll());
    expect(document.body.textContent).toContain('3 dipilih');
    await click(rowOf('Kios Pak Joko').querySelector('[aria-label="Pilih lokasi Kios Pak Joko"]')!);
    expect(document.body.textContent).toContain('2 dipilih');
    const bar = [...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!;
    await click(bar);
    await confirmDelete();
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    expect(calls('DELETE').sort()).toEqual(['/api/consignment/locations/L1', '/api/consignment/locations/L3']);
  });
  it('a11y: aria-rowcount, checkbox berlabel unik, kolom aksi punya label sr-only', async () => {
    await open('lokasi');
    const t = table('Daftar lokasi mitra')!;
    expect(t.getAttribute('aria-rowcount')).toBe('4');
    const labels = [...t.querySelectorAll('.fl-row [aria-label^="Pilih "]')].map(b => b.getAttribute('aria-label'));
    expect(new Set(labels).size).toBe(3);
    const hs = [...t.querySelectorAll('[role="columnheader"]')];
    expect(hs[hs.length - 1].querySelector('.dsk-sr')!.textContent).toBe('Aksi');
  });
  it('lebar sempit: nama, kode, status tetap terlihat tanpa sel fl-hide-*; kotak ringkasan tetap tampil', async () => {
    await open('lokasi', { width: 420 });
    const v = narrowText(rowOf('Warung Bu Yanti'));
    for (const x of ['Warung Bu Yanti', 'MTR001', 'Aktif', 'Grup WA']) expect(v).toContain(x);
    const tiles = Array.from(document.querySelectorAll('.fl-detail')).map(d => d.textContent).join(' ');
    for (const x of ['Stok Saat Ini', '7 pcs', 'Dikirim', 'Pendapatan']) expect(tiles).toContain(x);   // kotak ringkasan tetap tampil di jendela sempit
    expect(rowOf('Warung Bu Yanti').querySelector('[aria-label="Edit"]')).not.toBeNull();
  });
  it('Klasik (tanpa chrome): tanpa .fl-list dan checkbox tanpa label finder', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Warung Bu Yanti');
    expect(document.querySelector('[aria-label="Pilih semua di halaman ini"]')).toBeNull();
    expect(document.querySelector('[aria-label^="Pilih lokasi"]')).toBeNull();
  });
  it('tampilan Kartu: tanpa .fl-list', async () => {
    localStorage.setItem('viewMode:consignment-locations', 'card');
    await open('lokasi');
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Toko Sari');
  });
});

describe('Mitra > Kirim Stok: daftar Finder/Explorer', () => {
  it('role=table, header, baris, badge status, urutan, nilai, produk, alasan tolak', async () => {
    await open('kirim');
    const t = table('Daftar pengiriman stok titip')!;
    expect(t).not.toBeNull();
    expect(heads(t)).toEqual(['Pilih', 'No', 'Pengiriman', 'Nilai', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(3);
    const [a, b, c] = rowTexts();
    expect(a).toContain('Draft'); expect(a).toContain('Urutan 3'); expect(a).toContain('10 pcs'); expect(a).toContain('Teh Botol (10 pcs)');
    expect(b).toContain('Teh Kotak (5 pcs), Teh Gelas (2 pcs)'); expect(b).toContain('titip pagi'); expect(b).toContain('MTR002');
    expect(c).toContain('Ditolak oleh Admin'); expect(c).toContain('stok kurang');
  });
  it('tombol aksi sesuai status: approve/tolak hanya draft, nota hanya approved, edit tidak untuk ditolak', async () => {
    await open('kirim');
    const draft = rowOf('Urutan 3'), appr = rowOf('titip pagi'), rej = rowOf('stok kurang');
    expect(draft.querySelector('[aria-label="Approve"]')).not.toBeNull();
    expect(draft.querySelector('[aria-label="Tolak"]')).not.toBeNull();
    expect(appr.querySelector('[aria-label="Approve"]')).toBeNull();
    expect(appr.querySelector('[aria-label="Cetak Nota PDF"]')).not.toBeNull();
    expect(rej.querySelector('[aria-label="Edit"]')).toBeNull();
    expect(rej.querySelector('[aria-label="Hapus"]')).not.toBeNull();
  });
  it('Approve per baris mengirim POST approve untuk pengiriman itu saja', async () => {
    await open('kirim');
    await click(rowOf('Urutan 3').querySelector('[aria-label="Approve"]')!);
    await click([...document.querySelectorAll('button')].find(b => /ya, lanjutkan/i.test(b.textContent ?? ''))!);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    expect(calls('POST').filter(u => u.includes('/send/'))).toEqual(['/api/consignment/send/S1/approve']);
  });
  it('hapus per baris mengirim DELETE untuk pengiriman itu saja', async () => {
    await open('kirim');
    await click(rowOf('stok kurang').querySelector('[aria-label="Hapus"]')!);
    await confirmDelete();
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    expect(calls('DELETE')).toEqual(['/api/consignment/send/S3']);
  });
  it('pilih semua + hapus massal: hanya yang masih tercentang', async () => {
    await open('kirim');
    await click(selectAll());
    expect(document.body.textContent).toContain('3 dipilih');
    await click(rowOf('titip pagi').querySelector('[aria-label="Pilih pengiriman Kios Pak Joko"]')!);
    expect(rowOf('titip pagi').getAttribute('data-selected')).toBeNull();
    expect(document.body.textContent).toContain('2 dipilih');
    const bar = [...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!;
    await click(bar);
    await confirmDelete();
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    expect(calls('DELETE').sort()).toEqual(['/api/consignment/send/S1', '/api/consignment/send/S3']);
  });
  it('lebar sempit: nama, status, tanggal, pcs, nilai, produk, alasan tolak tetap terlihat', async () => {
    await open('kirim', { width: 420 });
    const v = narrowText(rowOf('stok kurang'));
    for (const x of ['Toko Sari', 'Ditolak', 'Ditolak oleh Admin', 'stok kurang', '1 pcs', 'Teh Botol (1 pcs)', 'Rp']) expect(v).toContain(x);
    expect(narrowText(rowOf('titip pagi'))).toContain('titip pagi');
  });
  it('Klasik (tanpa chrome): tanpa .fl-list', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
  });
  it('tampilan Kartu: tanpa .fl-list', async () => {
    localStorage.setItem('viewMode:consignment-shipments', 'card');
    await open('kirim');
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Toko Sari');
  });
});

describe('Mitra > Rekap Harian: daftar Finder/Explorer', () => {
  it('role=table, header, baris, badge Sebagian/Belum Lunas, reject, nominal sisa, cicilan', async () => {
    await open('rekap');
    const t = table('Daftar rekap harian')!;
    expect(t).not.toBeNull();
    expect(heads(t)).toEqual(['Pilih', 'No', 'Rekap Harian', 'Jumlah', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(3);
    const [a, b, c] = rowTexts();
    expect(a).toContain('Sebagian'); expect(a).toContain('2 pcs reject'); expect(a).toContain('4 pcs terjual'); expect(a).toContain('1 pcs retur');
    expect(a).toContain('dibayar'); expect(a).toContain('Teh Botol (jual 4)');
    expect(b).toContain('lunas tunai'); expect(b).not.toContain('Belum Lunas'); expect(b).not.toContain('Bayar');
    expect(c).toContain('Belum Lunas');
  });
  it('Bayar/WA hanya untuk belum lunas; Lihat Detail membuka dialog pembayaran', async () => {
    await open('rekap');
    expect(rowOf('lunas tunai').querySelector('[aria-label="Kirim Reminder via WhatsApp"]')).toBeNull();
    expect(rowOf('lunas tunai').querySelector('[aria-label="Lihat Detail"]')).toBeNull();
    expect(rowOf('Toko Sari').querySelector('[aria-label="Kirim Reminder via WhatsApp"]')).not.toBeNull();
    expect(rowOf('Toko Sari').querySelector('[aria-label="Bayar rekap Toko Sari"]')).not.toBeNull();
    expect(rowOf('Sebagian').querySelector('[aria-label="Lihat Detail"]')).not.toBeNull();
  });
  it('hapus per baris mengirim DELETE untuk rekap itu saja', async () => {
    await open('rekap');
    await click(rowOf('lunas tunai').querySelector('[aria-label="Hapus"]')!);
    await confirmDelete();
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    expect(calls('DELETE')).toEqual(['/api/consignment/recap/R2']);
  });
  it('aksi massal = seleksi ∩ terfilter: mengganti pencarian membersihkan centang', async () => {
    await open('rekap');
    await click(selectAll());
    expect(document.body.textContent).toContain('3 dipilih');
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari lokasi"]')!, 'Sari');
    expect(table('Daftar rekap harian')!.querySelectorAll('.fl-row')).toHaveLength(1);
    expect(document.body.textContent).not.toContain('dipilih');
    await click(rowOf('Toko Sari').querySelector('[aria-label="Pilih rekap Toko Sari"]')!);
    expect(document.body.textContent).toContain('1 dipilih');
  });
  it('a11y: checkbox berlabel unik, aksi sr-only', async () => {
    await open('rekap');
    const t = table('Daftar rekap harian')!;
    expect(t.getAttribute('aria-rowcount')).toBe('4');
    const labels = [...t.querySelectorAll('.fl-row [aria-label^="Pilih "]')].map(b => b.getAttribute('aria-label'));
    expect(labels).toEqual(['Pilih rekap Warung Bu Yanti', 'Pilih rekap Kios Pak Joko', 'Pilih rekap Toko Sari']);
    const hs = [...t.querySelectorAll('[role="columnheader"]')];
    expect(hs[hs.length - 1].querySelector('.dsk-sr')!.textContent).toBe('Aksi');
  });
  it('lebar sempit: nama, badge, reject, tanggal, produk, cicilan, nominal tetap terlihat', async () => {
    await open('rekap', { width: 420 });
    const v = narrowText(rowOf('Sebagian'));
    for (const x of ['Warung Bu Yanti', 'Sebagian', '2 pcs reject', '4 pcs terjual', 'Teh Botol (jual 4)', 'dibayar', 'Rp']) expect(v).toContain(x);
  });
  it('Klasik tanpa chrome: tanpa .fl-list dan tanpa label finder pada checkbox', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
  });
  it('tampilan Kartu: tanpa .fl-list', async () => {
    localStorage.setItem('viewMode:consignment-recaps', 'card');
    await open('rekap');
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Toko Sari');
  });
});

describe('Mitra > Transfer Mitra: daftar Finder/Explorer', () => {
  it('role=table, header, baris, rute, status, qty, keterangan status', async () => {
    await open('transfer');
    const t = table('Daftar transfer mitra')!;
    expect(t).not.toBeNull();
    expect(heads(t)).toEqual(['Pilih', 'Transfer', 'Qty', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(3);
    const [a, b, c] = rowTexts();
    expect(a).toContain('Warung Bu Yanti → Toko Sari'); expect(a).toContain('Draft'); expect(a).toContain('TRF-001'); expect(a).toContain('3 pcs'); expect(a).toContain('Teh Botol (3 pcs)');
    expect(b).toContain('Approved oleh Admin');
    expect(c).toContain('Ditolak oleh Admin'); expect(c).toContain('salah mitra');
  });
  it('aksi per status: approve/tolak/edit untuk draft, batalkan untuk approved, hapus untuk draft/ditolak', async () => {
    await open('transfer');
    const d = rowOf('TRF-001'), a = rowOf('TRF-002'), r = rowOf('TRF-003');
    for (const l of ['Approve TRF-001', 'Tolak TRF-001', 'Edit TRF-001', 'Hapus TRF-001']) expect(d.querySelector(`[aria-label="${l}"]`)).not.toBeNull();
    expect(a.querySelector('[aria-label="Batalkan TRF-002"]')).not.toBeNull();
    expect(a.querySelector('[aria-label="Hapus TRF-002"]')).toBeNull();
    expect(r.querySelector('[aria-label="Hapus TRF-003"]')).not.toBeNull();
  });
  it('hapus per baris mengirim DELETE untuk transfer itu saja', async () => {
    await open('transfer');
    await click(rowOf('TRF-003').querySelector('[aria-label="Hapus TRF-003"]')!);
    await confirmDelete();
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    expect(calls('DELETE')).toEqual(['/api/consignment/transfers/T3']);
  });
  it('pilih semua berlabel; checkbox berlabel unik', async () => {
    await open('transfer');
    await click(selectAll());
    expect(document.body.textContent).toContain('3 dipilih');
    const labels = [...table('Daftar transfer mitra')!.querySelectorAll('.fl-row [aria-label^="Pilih "]')].map(b => b.getAttribute('aria-label'));
    expect(labels).toEqual(['Pilih TRF-001', 'Pilih TRF-002', 'Pilih TRF-003']);
  });
  it('lebar sempit: rute, status, no. dokumen, qty, produk, keterangan tetap terlihat', async () => {
    await open('transfer', { width: 420 });
    const v = narrowText(rowOf('TRF-003'));
    for (const x of ['Warung Bu Yanti → Toko Sari', 'Ditolak', 'TRF-003', '3 pcs', 'Teh Botol (3 pcs)', 'salah mitra']) expect(v).toContain(x);
  });
  it('tampilan Kartu: tanpa .fl-list', async () => {
    localStorage.setItem('viewMode:consignment-transfers', 'card');
    await open('transfer');
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('TRF-002');
  });
});
