// @vitest-environment jsdom
// Review Finder (Titip Jual, Lapak Sendiri, Mitra): (1) aksi massal harus = seleksi ∩ terfilter; (2) kolom Aksi harus cukup untuk semua tombol.
// Tes (1) menjelaskan PERILAKU LAMA (juga ada di Klasik/Kartu sebelum perubahan Finder): sengaja dibiarkan gagal sampai diperbaiki.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import ConsignmentTab from '@/components/tabs/ConsignmentTab';
import TitipJualTab from '@/components/tabs/TitipJualTab';
import { setupKit, click, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const T0 = 1_760_000_000;
const LOCS = [
  { id: 'L1', name: 'Warung Bu Yanti', code: 'MTR001', contactName: '', contactPhone: '', address: '', note: '' },
  { id: 'L2', name: 'Kios Pak Joko', code: 'MTR002', contactName: '', contactPhone: '', address: '', note: '' },
  { id: 'L3', name: 'Toko Sari', code: 'MTR003', contactName: '', contactPhone: '', address: '', note: '' },
];
const item = (n: string, qty: number) => ({ productId: n, productName: n, qty, hargaTitip: 1000, subtotal: qty * 1000 });
const SHIPS = [
  { id: 'S1', locationId: 'L1', locationName: 'Warung Bu Yanti', items: [item('Teh Botol', 10)], status: 'draft', createdAt: { seconds: T0 } },
  { id: 'S2', locationId: 'L2', locationName: 'Kios Pak Joko', items: [item('Teh Kotak', 5)], status: 'draft', createdAt: { seconds: T0 } },
  { id: 'S3', locationId: 'L3', locationName: 'Toko Sari', items: [item('Teh Gelas', 1)], status: 'draft', createdAt: { seconds: T0 } },
];
const tr = (id: string, doc: string, to: string) => ({ id, docNumber: doc, fromLocationId: 'L1', fromLocationName: 'Warung Bu Yanti', toLocationId: 'L3', toLocationName: to, items: [{ productId: 'p', productName: 'Teh Botol', qty: 3, hargaTitip: 1000 }], note: null, status: 'draft', createdAt: { seconds: T0 } });
const TRANSFERS = [tr('T1', 'TRF-001', 'Toko Sari'), tr('T2', 'TRF-002', 'Kios Pak Joko'), tr('T3', 'TRF-003', 'Toko Sari')];

const stall = (id: string, name: string) => ({ id, code: `L-${id}`, name, address: '', warehouseId: '', note: '', isActive: true, invoicePrefix: 'X', usernames: [], balance: 0, showOwnProducts: false, isStore: false, showInStorefront: true, logoUrl: '' });
const consignor = { id: 'c1', code: 'P-1', name: 'Penitip Alfa', phone: '', address: '', bankName: '', bankAccount: '', bankHolder: '', note: '', logoUrl: '', scheme: 'commission', schemeValue: 20, isActive: true };
const product = (id: string, name: string) => ({ id, code: `K-${id}`, consignorId: 'c1', name, unit: 'pcs', defaultPrice: 10000, scheme: null, schemeValue: null, note: '', isActive: true, minStock: 0, imageUrl: '', category: '', weight: '', description: '' });

let kit: Kit;
const ROUTES = {
  '/api/consignment/locations': { locations: LOCS },
  '/api/consignment/locations/L1/stock': { stock: [] }, '/api/consignment/locations/L2/stock': { stock: [] }, '/api/consignment/locations/L3/stock': { stock: [] },
  '/api/consignment/send': { shipments: SHIPS }, '/api/consignment/recap': { recaps: [] }, '/api/consignment/transfers': { transfers: TRANSFERS },
  '/api/warehouses': { warehouses: [] }, '/api/wallets': { wallets: [] }, '/api/wallets/balances': { balances: {} },
  '/api/stalls': { stalls: [stall('s1', 'Lapak Satu')] }, '/api/consignors': { consignors: [consignor] },
  '/api/consign/products': { products: [product('p1', 'Keripik Pisang'), product('p2', 'Kue Kering'), product('p3', 'Dodol')], stallItems: [] },
  '/api/consign/stall-stats': { stats: {} }, '/api/master-banks': { banks: [] }, '/api/stalls/assignable-users': { users: [] }, '/api/categories': { categories: [] },
};
beforeEach(() => { kit = setupKit(ROUTES); localStorage.setItem('viewMode:consignment-locations', 'table'); });
afterEach(() => kit.cleanup());

const settle = () => act(async () => { await new Promise(r => setTimeout(r, 30)); });
const calls = (method: string) => vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === method).map(c => String(c[0]));
const mitra = <ConsignmentTab creds="x" products={[]} can={() => true} />;
const PILL: Record<string, string> = { lokasi: 'Lokasi', kirim: 'Kirim Stok', transfer: 'Transfer Mitra' };
const openMitra = async (sub: string) => {
  await kit.show(mitra, { label: 'Mitra' });
  await click([...document.querySelectorAll('button')].find(b => b.textContent?.trim() === PILL[sub] || b.getAttribute('data-sec') === sub)!);
  await settle();
};
const selectAll = () => click(document.querySelector('[aria-label="Pilih semua di halaman ini"]')!);
const bulkHapus = () => click([...document.querySelectorAll('button')].find(b => /^hapus(\s*\(\d+\))?$/i.test(b.textContent?.trim() ?? ''))!);
const confirmDanger = async () => {
  const dlg = [...document.querySelectorAll('[role="alertdialog"] button')];
  await click((dlg.length ? dlg : [...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? ''))).pop()!);
  await settle();
};
const rows = () => document.querySelectorAll('.fl-row').length;

describe('Aksi massal = seleksi ∩ terfilter (pencarian membersihkan seleksi; aksi massal hanya baris yang terlihat)', () => {
  it('Lokasi: centang semua, cari "Sari", Hapus massal hanya boleh menghapus lokasi yang terlihat', async () => {
    await openMitra('lokasi');
    await selectAll();
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama lokasi"]')!, 'Sari');
    expect(rows()).toBe(1);
    await bulkHapus(); await confirmDanger();
    expect(calls('DELETE')).toEqual(['/api/consignment/locations/L3']);
  });
  it('Kirim Stok: centang semua, cari "Sari", Hapus massal hanya boleh menghapus pengiriman yang terlihat', async () => {
    await openMitra('kirim');
    await selectAll();
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari lokasi, produk"]')!, 'Sari');
    expect(rows()).toBe(1);
    await bulkHapus(); await confirmDanger();
    expect(calls('DELETE')).toEqual(['/api/consignment/send/S3']);
  });
  it('Transfer Mitra: centang semua, cari "TRF-003", Hapus massal hanya boleh menghapus transfer yang terlihat', async () => {
    await openMitra('transfer');
    await selectAll();
    await typeInto(document.querySelector<HTMLInputElement>('input[aria-label="Cari transfer"]')!, 'TRF-003');
    expect(rows()).toBe(1);
    await bulkHapus(); await confirmDanger();
    expect(calls('DELETE')).toEqual(['/api/consignment/transfers/T3']);
  });
  it('Titip Jual > Produk (DataList, dipakai ~10 section): centang semua, cari "Dodol", Hapus massal hanya produk yang terlihat', async () => {
    await kit.show(<TitipJualTab creds="x" can={() => true} mode="main" />, { label: 'Titip Jual' });
    await selectAll();
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari produk"]')!, 'Dodol');
    expect(rows()).toBe(1);
    expect(document.body.textContent).not.toContain('dipilih');   // pencarian membersihkan seleksi
    await selectAll();                                             // pilih ulang: hanya baris yang terlihat
    await bulkHapus(); await confirmDanger();
    expect(calls('DELETE')).toEqual(['/api/consign/products/p3']);
  });
});

describe('Kolom Aksi cukup untuk semua tombol (tombol ~28px + jarak 4px)', () => {
  it('Transfer Mitra: baris draft dengan izin penuh (Approve, Tolak, Edit, Hapus) muat di trek Aksi', async () => {
    await openMitra('transfer');
    const list = document.querySelector<HTMLElement>('[role="table"][aria-label="Daftar transfer mitra"]')!;
    const track = list.style.getPropertyValue('--fl-cols').split(/\s+/).pop()!;
    const n = document.querySelector('.fl-row [role="cell"]:last-child')!.querySelectorAll('button').length;
    expect(n).toBe(4);
    expect(n * 28 + (n - 1) * 4).toBeLessThanOrEqual(Number(/(\d+)px/.exec(track)![1]));
  });
});
