// @vitest-environment jsdom
// Pesanan: filter Status / Perlu perhatian / Jenis di sidebar jendela; satu filter dari sidebar; aksi massal = seleksi ∩ terfilter.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import OrdersTab from '@/components/tabs/OrdersTab';
import { setupKit, click, sec, secLabel, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/OrderInvoicePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

let seq = 0;
const od = (name: string, extra: Record<string, unknown> = {}) => ({
  id: `o${++seq}`, invoiceNo: `INV-${seq}`, date: '2026-01-01', customerName: name, customerPhone: '0812', items: [], subtotal: 1000, total: 1000,
  status: 'selesai', paymentStatus: 'lunas', createdAt: { seconds: 1767225600 + seq }, ...extra,
});
const mk = () => { seq = 0; return [
  od('Pesanan Alfa', { status: 'baru', source: 'portal', paymentStatus: 'belum_lunas', transferProofUrl: 'https://x/b.png' }),
  od('Pesanan Beta', { status: 'selesai', source: 'kasir' }),
  od('Pesanan Gamma', { status: 'selesai', paymentMethod: 'kredit', paymentStatus: 'belum_lunas' }),
  od('Pesanan Delta', { status: 'dibatalkan', source: 'portal', poPeriodId: 'per1' }),
]; };
let kit: Kit;
beforeEach(() => { kit = setupKit({ '/api/orders': { orders: mk() }, '/api/wallets': { wallets: [] }, '/api/master-banks': { banks: [] }, '/api/settings': { settings: {} }, '/api/po-periods': { periods: [{ id: 'per1', name: 'PO Satu' }] } }); });
afterEach(() => kit.cleanup());
const tab = <OrdersTab creds="x" />;
const L = { label: 'Pesanan' };
const text = () => document.body.textContent ?? '';
const shown = () => ['Alfa', 'Beta', 'Gamma', 'Delta'].filter(n => text().includes(`Pesanan ${n}`));
const headerPill = () => document.querySelector('button[aria-label="Belum lunas"]');
const fetchCount = () => vi.mocked(fetch).mock.calls.length;

describe('Pesanan: sidebar jendela', () => {
  it('berisi Status, Perlu perhatian, Jenis dengan jumlah dari data termuat (from=2000-01-01 = tanpa limit)', async () => {
    await kit.show(tab, L);
    const nav = document.querySelector('nav[aria-label="Filter Pesanan"]')!;
    expect([...nav.querySelectorAll('.dsk-sb-h')].map(h => h.textContent)).toEqual(['Status', 'Perlu perhatian', 'Jenis']);
    expect(secLabel('all')).toBe('Semua pesanan, 4');
    expect(secLabel('status:baru')).toBe('Baru, 1');
    expect(secLabel('status:selesai')).toBe('Selesai, 2');
    expect(secLabel('status:dibatalkan')).toBe('Dibatalkan, 1');
    expect(secLabel('attn:belumlunas')).toBe('Belum lunas, 2');
    expect(secLabel('attn:proof')).toBe('Bukti transfer menunggu, 1');
    expect(secLabel('type:po')).toBe('PO, 1');
    expect(secLabel('src:kasir')).toBe('Kasir, 2');
    expect(secLabel('src:portal')).toBe('Website, 2');
    expect(vi.mocked(fetch).mock.calls.some(c => String(c[0]).includes('/api/orders?from=2000-01-01'))).toBe(true);
  });
  it('klik memfilter; SATU filter aktif (memilih item mereset yang lain); chip dan judul; tanpa fetch tambahan', async () => {
    await kit.show(tab, L);
    const before = fetchCount();
    await click(sec('attn:belumlunas'));
    expect(shown()).toEqual(['Alfa', 'Gamma']);
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Belum lunas');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Pesanan / Belum lunas');
    await click(sec('src:portal'));
    expect(shown()).toEqual(['Alfa', 'Delta']);
    expect(sec('attn:belumlunas').getAttribute('aria-current')).toBeNull();
    await click(sec('attn:proof'));
    expect(shown()).toEqual(['Alfa']);
    await click(sec('type:po'));
    expect(shown()).toEqual(['Delta']);
    await click(sec('status:selesai'));
    expect(shown()).toEqual(['Beta', 'Gamma']);
    expect(document.querySelector('.dsk-status')!.textContent).toContain('2 dari 4 pesanan');
    await click(sec('src:kasir')); // sumber kosong = kasir
    expect(shown()).toEqual(['Beta', 'Gamma']);
    await click(document.querySelector('.dsk-chip button')!);
    expect(shown()).toHaveLength(4);
    expect(fetchCount()).toBe(before);
  });
  it('pill header (Belum Lunas/Bukti/PO) disembunyikan saat sidebar tampil', async () => {
    await kit.show(tab, L);
    expect(headerPill()).toBeNull();
    expect(text()).not.toContain('Hanya PO');
  });
  it('seleksi dibersihkan saat filter/pencarian berubah; hapus massal = seleksi ∩ terfilter', async () => {
    await kit.show(tab, L);
    const selectAll = () => [...document.querySelectorAll<HTMLButtonElement>('button')].find(b => b.className.includes('w-[18px]'))!;
    await click(selectAll());
    expect(text()).toContain('4 dipilih');
    await click(sec('status:selesai'));
    expect(text()).not.toContain('dipilih');
    await click(selectAll());
    expect(text()).toContain('2 dipilih');
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama"]')!, 'Gamma');
    expect(text()).not.toContain('dipilih');
    await click(selectAll());
    const bar = [...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!;
    await click(bar);
    const confirmBtn = [...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!;
    await click(confirmBtn);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const dels = vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === 'DELETE').map(c => String(c[0]));
    expect(dels).toEqual(['/api/orders/o3']);
  });
  it('Klasik: tanpa sidebar/chip/select; pill header utuh dan daftar penuh', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelector('.dsk-chip')).toBeNull();
    expect(document.querySelector('select[aria-label="Filter pesanan"]')).toBeNull();
    expect(headerPill()).not.toBeNull();
    expect(text()).toContain('Hanya PO');
    expect(shown()).toHaveLength(4);
  });
  it('sidebar tersembunyi (600px): pill header muncul lagi dan chip menyebut semua filter aktif', async () => {
    await kit.show(tab, { ...L, width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    expect(headerPill()).not.toBeNull();
    await click(headerPill()!);
    await click([...document.querySelectorAll('button')].find(b => b.textContent?.includes('Hanya PO'))!);
    expect(shown()).toEqual([]);
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Belum lunas · PO');
    await click(document.querySelector('.dsk-chip button')!);
    expect(shown()).toHaveLength(4);
    await act(async () => {});
  });
});
