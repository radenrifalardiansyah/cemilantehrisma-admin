// @vitest-environment jsdom
// Celah tes batch 2: jalur di mana keanggotaan filter berubah TANPA membersihkan seleksi (muat ulang data di latar belakang,
// toggle "Hanya yang ada aktivitas"). Di jalur ini "aksi massal = seleksi ∩ terfilter" benar-benar menentukan hasil;
// tes lama tak membedakannya karena filter/pencarian selalu mengosongkan seleksi lebih dulu. Tab NYATA di WindowFrame.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import OrdersTab from '@/components/tabs/OrdersTab';
import ProductsTab from '@/components/tabs/ProductsTab';
import MitraDailyReportTab from '@/components/tabs/MitraDailyReportTab';
import { DataSyncProvider, useBumpData } from '@/lib/data-sync';
import { setupKit, click, sec, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/OrderInvoicePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

let kit: Kit;
afterEach(() => kit.cleanup());
const text = () => document.body.textContent ?? '';
const boxes = () => [...document.querySelectorAll<HTMLButtonElement>('button')].filter(b => b.className.includes('w-[18px]'));   // [0] = pilih semua
const btn = (re: RegExp) => [...document.querySelectorAll('button')].find(b => re.test(b.textContent?.trim() ?? ''));
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 60)); });
const calls = (method: string) => vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === method);

describe('Pesanan: muat ulang di latar belakang mengeluarkan baris terpilih dari filter', () => {
  const od = (id: string, name: string, extra: Record<string, unknown>) => ({
    id, invoiceNo: `INV-${id}`, date: '2026-01-01', customerName: name, customerPhone: '0812', items: [], subtotal: 1000, total: 1000,
    status: 'baru', paymentStatus: 'lunas', createdAt: { seconds: 1767225600 }, source: 'kasir', ...extra,
  });
  const setup = async () => {
    const routes: Record<string, unknown> = {
      '/api/orders': { orders: [od('a', 'Pesanan Alfa', {}), od('b', 'Pesanan Beta', { paymentStatus: 'belum_lunas' }), od('c', 'Pesanan Gamma', { status: 'selesai' })] },
      '/api/wallets': { wallets: [] }, '/api/master-banks': { banks: [] }, '/api/settings': { settings: {} }, '/api/po-periods': { periods: [] },
    };
    kit = setupKit(routes);
    await kit.show(<OrdersTab creds="x" />, { label: 'Pesanan' });
    await click(sec('status:baru'));
    await click(boxes()[0]);
    expect(text()).toContain('2 dipilih');                                  // Alfa + Beta
    // Beta diselesaikan pihak lain (tetap belum lunas), lalu polling memuat ulang: tab disembunyikan, lewat satu interval polling, lalu terlihat lagi
    // (useVisiblePolling memuat segera hanya bila data sudah basi).
    routes['/api/orders'] = { orders: [od('a', 'Pesanan Alfa', {}), od('b', 'Pesanan Beta', { paymentStatus: 'belum_lunas', status: 'selesai' }), od('c', 'Pesanan Gamma', { status: 'selesai' })] };
    const setVis = (v: 'visible' | 'hidden') => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => v === 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); };
    await act(async () => { setVis('hidden'); });
    const realNow = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(realNow + 5 * 60_000);
    await act(async () => { setVis('visible'); await new Promise(r => setTimeout(r, 60)); });
    vi.mocked(Date.now).mockRestore();
  };
  it('jumlah terpilih dan tombol Tandai Lunas hanya menghitung baris yang masih terlihat', async () => {
    await setup();
    expect(text()).toContain('1 dipilih');                                  // bukan 2: Beta sudah tidak terlihat
    expect(text()).not.toContain('Pesanan Beta');
    expect(btn(/^Tandai Lunas/)).toBeUndefined();                           // Alfa sudah lunas; Beta (belum lunas) tersembunyi -> tidak boleh ikut dilunasi
  });
  it('hapus massal hanya menghapus pesanan yang terlihat', async () => {
    await setup();
    await click(btn(/^Hapus$/)!);
    await click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
    await settle();
    expect(calls('DELETE').map(c => String(c[0]))).toEqual(['/api/orders/a']);
  });
});

describe('Produk: muat ulang data (data-sync) mengeluarkan baris terpilih dari filter', () => {
  const pr = (id: string, name: string, extra: Record<string, unknown> = {}) =>
    ({ id, name, description: '', details: [], price: 1000, emoji: '🍵', imageUrls: [], category: 'teh', stock: 'tersedia', gradient: '', bgColor: '', weight: '', stockQty: 5, published: false, ...extra });
  let bump: ReturnType<typeof useBumpData> = () => {};
  const Grab = () => { bump = useBumpData(); return null; };
  const setup = async () => {
    const routes: Record<string, unknown> = {
      '/api/products': { products: [pr('p1', 'Produk Alfa'), pr('p2', 'Produk Beta'), pr('p3', 'Produk Gamma', { published: true })] },
      '/api/categories': { categories: [{ id: 'teh', name: 'Teh', emoji: '🏷️' }] },
      '/api/products/bulk-delete': { deleted: 1 }, '/api/products/bulk-publish': {},
    };
    kit = setupKit(routes);
    const ui: ReactNode = <DataSyncProvider enabled><Grab /><ProductsTab creds="x" /></DataSyncProvider>;
    await kit.show(ui, { label: 'Produk' });
    await click(sec('pub:draft'));
    await click(boxes()[0]);
    expect(text()).toContain('2 dipilih');                                  // Alfa + Beta (draft)
    routes['/api/products'] = { products: [pr('p1', 'Produk Alfa'), pr('p2', 'Produk Beta', { published: true }), pr('p3', 'Produk Gamma', { published: true })] };
    await act(async () => { bump('products', 'jendela-lain'); await new Promise(r => setTimeout(r, 400)); });
    expect(text()).toContain('1 dipilih');                                  // Beta sudah published -> keluar dari filter Belum Publish
  };
  it('hapus massal hanya mengirim id yang masih terlihat', async () => {
    await setup();
    await click(btn(/^Hapus$/)!);
    await click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
    await settle();
    const call = calls('POST').find(c => String(c[0]).endsWith('/api/products/bulk-delete'))!;
    expect(JSON.parse((call[1] as RequestInit).body as string).ids).toEqual(['p1']);
  });
  it('Sembunyikan/Publish massal hanya mengirim id yang masih terlihat', async () => {
    await setup();
    await click(btn(/^Publish$/)!);
    await settle();
    const call = calls('POST').find(c => String(c[0]).endsWith('/api/products/bulk-publish'))!;
    expect(JSON.parse((call[1] as RequestInit).body as string)).toEqual({ ids: ['p1'], published: true });
  });
});

describe('Rekap Harian Mitra: toggle "Hanya yang ada aktivitas" mengosongkan seleksi', () => {
  const sc = (id: string, name: string, days: unknown[]) => ({
    locationId: id, locationName: name, code: id.toUpperCase(), contactName: '', contactPhone: '', isActive: true, days, products: [],
    totals: { kirim: 0, nilaiKirim: 0, jual: 0, nilaiJual: 0, retur: 0, reject: 0, selisih: 0, transferMasuk: 0, transferKeluar: 0 },
    realisasiPct: null, stokAwalPeriode: 0, stokAkhirPeriode: 0, currentStock: 0, currentStockValue: 0,
  });
  it('seleksi dikosongkan saat toggle berubah, jadi Excel/PDF/WA massal tidak menyentuh baris tersembunyi', async () => {
    kit = setupKit({ '/api/consignment/daily-report': { sections: [sc('m1', 'Alpha', [{}]), sc('m2', 'Beta', []), sc('m3', 'Gamma', [{}])] } });
    await kit.show(<MitraDailyReportTab creds="x" />, { label: 'Rekap Harian Mitra' });
    await click(boxes()[0]);
    expect(text()).toContain('3 dipilih');
    await click(document.querySelector('button[aria-label="Hanya yang ada aktivitas"]')!);
    expect(text()).not.toContain('Beta');
    expect(document.querySelector('.dsk-status')!.textContent).toContain('2 dari 3 mitra');
    expect(document.querySelector('.dsk-status')!.textContent).not.toContain('dipilih');   // seleksi dikosongkan (bukan 3, bukan 2)
  });
});
