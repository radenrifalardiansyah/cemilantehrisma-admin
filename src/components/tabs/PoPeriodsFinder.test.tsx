// @vitest-environment jsdom
// PO Berperiode: daftar Finder/Explorer di jendela berchrome (tampilan Tabel) untuk daftar periode, Produk & Kuota, Peserta, Rekap Produksi.
// Klasik/Kartu tetap markup lama. Tab ini tidak punya seleksi/aksi massal (hanya WA per baris), jadi tak ada tes seleksi.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PoPeriodsTab from '@/components/tabs/PoPeriodsTab';
import { setupKit, click, sec, rowTexts, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const per = (id: string, name: string, status: string, effectiveOpen: boolean) =>
  ({ id, name, status, effectiveOpen, opensAt: '2026-01-01T00:00:00Z', closesAt: '2026-02-01T00:00:00Z', pickupDate: null, pickupNote: null, paymentNote: null, itemCount: 2, totalQuota: 10, totalOrdered: 2, orderCount: 1 });
const PERIODS = [per('a', 'Periode Alfa', 'draft', false), per('b', 'Periode Beta', 'open', true), per('c', 'Periode Gamma', 'closed', false)];
const ITEMS = [
  { productId: 'p1', productName: 'Brownies', weight: '250g', quota: 10, used: 4, remaining: 6, priceOverride: 45000, catalogPrice: 50000, warehouseStock: 3 },
  { productId: 'p2', productName: 'Bolu Habis', weight: '', quota: 5, used: 5, remaining: 0, priceOverride: null, catalogPrice: 30000, warehouseStock: 0 },
];
const order = (id: string, name: string, phone: string, status: string, payment: string) =>
  ({ orderId: id, invoiceNo: 'INV-' + id, customerName: name, customerPhone: phone, source: 'portal', items: [{ name: 'Brownies', qty: 2 }], total: 90000, status, paymentStatus: payment, fulfillmentStatus: null, createdAt: '2026-01-02T00:00:00Z' });
const ORDERS = [order('o1', 'Siti', '081234567890', 'baru', 'lunas'), order('o2', 'Tono', '', 'baru', 'belum'), order('o3', 'Umi', '081234567891', 'dibatalkan', 'belum')];
const RECAP = {
  recap: [
    { productId: 'p1', productName: 'Brownies', quota: 10, ordered: 4, pending: 3, remaining: 6, warehouseStock: 1, shortage: 2 },
    { productId: 'p2', productName: 'Bolu Habis', quota: 5, ordered: 5, pending: 0, remaining: 0, warehouseStock: 9, shortage: 0 },
  ],
  totals: { quota: 15, ordered: 9, pending: 3, remaining: 6, shortage: 2, orders: 3 },
};
const routes = () => ({
  '/api/po-periods': { periods: PERIODS },
  '/api/po-periods/b': { period: { ...PERIODS[1], items: ITEMS } },
  '/api/po-periods/b/orders': { orders: ORDERS },
  '/api/po-periods/b/recap': RECAP,
});
let kit: Kit;
const setViews = (v: 'table' | 'card') => { for (const k of ['po-periods', 'po-items', 'po-participants', 'po-recap']) localStorage.setItem('viewMode:' + k, v); };
beforeEach(() => { kit = setupKit(routes()); setViews('table'); });
afterEach(() => kit.cleanup());
const tab = <PoPeriodsTab creds="x" can={() => true} />;
const L = { label: 'PO Berperiode' };
const table = (label: string) => document.querySelector('[role="table"][aria-label="' + label + '"]');
const heads = (t: Element) => [...t.querySelectorAll('[role="columnheader"]')].map(h => h.textContent);
const rowOf = (t: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(t))!;
const narrowText = (row: Element) => [...row.querySelectorAll('[role="cell"]')].filter(c => !c.className.includes('fl-hide-')).map(c => c.textContent).join(' ');
const openBeta = async () => { await kit.show(tab, L); await click(rowOf('Periode Beta').querySelector('button[aria-label="Lihat Detail"]')!); };

describe('PO Berperiode: daftar periode', () => {
  it('role=table, header, satu baris per periode; filter sidebar mempersempit baris', async () => {
    await kit.show(tab, L);
    const t = table('Daftar periode PO')!;
    expect(t).not.toBeNull();
    expect(heads(t)).toEqual(['No', 'Periode', 'Kuota', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(3);
    await click(sec('draft'));
    expect(rowTexts()).toHaveLength(1);
    await click(sec('all'));
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama periode"]')!, 'gamma');
    expect(rowTexts()).toHaveLength(1);
  });
  it('lebar sempit: nama, status, jadwal, produk/pesanan, kuota, aksi tetap terlihat tanpa sel fl-hide-*', async () => {
    await kit.show(tab, L);
    const row = rowOf('Periode Beta');
    const v = narrowText(row);
    for (const x of ['Periode Beta', 'Buka', '2026', '2 produk · 1 pesanan', '2/10']) expect(v).toContain(x);
    expect(document.querySelector('.fl-list [class*="fl-hide-"]')).toBeNull();
    expect(row.querySelector('button[aria-label="Lihat Detail"]')).not.toBeNull();
    expect(row.querySelector('button[aria-label="Aksi lainnya"]')).not.toBeNull();
    expect(row.querySelector('[role="progressbar"]')).not.toBeNull();
  });
});

describe('PO Berperiode: detail', () => {
  it('Produk & Kuota: header, baris, diskon/kuota habis/sisa/harga di sel', async () => {
    await openBeta();
    const t = table('Daftar produk periode')!;
    expect(heads(t)).toEqual(['No', 'Produk', 'Harga']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(2);
    const a = narrowText(rowOf('Brownies')).replace(/ /g, ' ');
    for (const x of ['(250g)', 'Diskon 10%', 'Kuota 10 · terpakai 4 · sisa 6', 'Rp 45.000', 'katalog']) expect(a).toContain(x);
    expect(rowOf('Bolu Habis').textContent).toContain('Kuota habis');
    expect(rowOf('Bolu Habis').textContent).toContain('harga katalog');
  });
  it('Peserta: header, badge, invoice, HP, barang, total, WA; dibatalkan diredupkan; tanpa nomor valid tanpa tombol WA', async () => {
    await openBeta();
    await click(sec('peserta'));
    const t = table('Daftar peserta PO')!;
    expect(heads(t)).toEqual(['No', 'Peserta', 'Total', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(3);
    const v = narrowText(rowOf('Siti'));
    for (const x of ['Website', 'Baru', 'Lunas', 'INV-o1', '081234567890', 'Brownies x2', '1 produk']) expect(v).toContain(x);
    expect(rowOf('Siti').querySelector('a[aria-label="Kirim WhatsApp ke Siti"]')).not.toBeNull();
    expect(rowOf('Tono').textContent).toContain('Tanpa nomor HP');
    expect(rowOf('Tono').querySelector('a[aria-label^="Kirim WhatsApp"]')).toBeNull();
    expect(rowOf('Umi').getAttribute('data-dim')).toBe('true');
    expect(rowOf('Siti').getAttribute('data-dim')).toBeNull();
    expect(document.querySelector('.fl-list [class*="fl-hide-"]')).toBeNull();
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama pembeli"]')!, 'tono');
    expect(rowTexts()).toHaveLength(1);
  });
  it('Rekap Produksi: header, badge Kurang/Cukup, dipesan/belum selesai/stok gudang, kuota', async () => {
    await openBeta();
    await click(sec('rekap'));
    const t = table('Rekap produksi')!;
    expect(heads(t)).toEqual(['No', 'Produk', 'Kuota']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(2);
    const v = narrowText(rowOf('Brownies'));
    for (const x of ['Kurang 2', 'Dipesan 4 · belum selesai 3 · stok gudang 1', '4/10', 'sisa kuota 6']) expect(v).toContain(x);
    expect(rowOf('Bolu Habis').textContent).toContain('Cukup');
  });
});

describe('PO Berperiode: Klasik dan Kartu', () => {
  it('Klasik tanpa chrome: tanpa .fl-list di daftar maupun detail', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Periode Beta');
    await click(document.querySelector<HTMLButtonElement>('button[aria-label="Lihat Detail"]')!);
    expect(document.querySelector('.fl-list')).toBeNull();
  });
  it('Kartu di jendela: tanpa .fl-list di daftar maupun detail', async () => {
    kit.cleanup(); kit = setupKit(routes()); setViews('card');
    await kit.show(tab, L);
    await click(document.querySelectorAll<HTMLButtonElement>('button[aria-label="Lihat Detail"]')[1]);
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Brownies');
    await click(sec('peserta'));
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Siti');
  });
});
