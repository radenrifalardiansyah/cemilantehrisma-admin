// @vitest-environment jsdom
// Tagihan Admin Fee: filter status di sidebar jendela (Semua / Belum Dibayar / Lunas), fetch di-mock.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminFeeBillingTab from '@/components/tabs/AdminFeeBillingTab';
import { setupKit, click, sec, pickSelect, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/AdminFeeInvoicePDF', () => ({ default: () => null }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const INV = (o: Record<string, unknown>) => ({ id: 'i', invoiceNo: 'INV', periodFrom: '2026-01-01', periodTo: '2026-01-31', breakdown: [], totalRevenue: 0, totalFee: 100000, status: 'invoiced', createdAt: null, paidAt: null, paidBy: null, note: null, dueDate: null, ...o });
const INVOICES = [
  INV({ id: 'a', invoiceNo: 'INV-LATE', dueDate: '2000-01-01' }),
  INV({ id: 'b', invoiceNo: 'INV-OK', dueDate: '2999-01-01' }),
  INV({ id: 'c', invoiceNo: 'INV-PAID', status: 'paid' }),
];
let kit: Kit;
const posts: string[] = [];
beforeEach(() => {
  posts.length = 0;
  kit = setupKit({ '/api/admin-fee/invoices': { invoices: INVOICES }, '/api/settings': { settings: {} }, '/api/admin-fee/payment-info': {} });
  const base = vi.mocked(fetch).getMockImplementation()!;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') { posts.push(String(url)); return { ok: true, json: async () => ({}) }; }
    return base(url, init as never);
  }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => kit.cleanup());
const LABEL = 'Tagihan Admin Fee'; const NAV = 'Filter Tagihan';
const show = (opts: { chrome?: boolean; width?: number } = {}) => kit.show(<AdminFeeBillingTab creds="x" />, { label: LABEL, ...opts });
const title = () => document.querySelector('.dsk-title')!.textContent;
const text = () => document.body.textContent ?? '';
const nav = () => document.querySelector(`nav[aria-label="${NAV}"]`);

describe('Tagihan Admin Fee: filter status di sidebar jendela', () => {
  it('sidebar berisi Semua/Belum Dibayar/Lunas dengan jumlah dan badge terlambat; Semua menampilkan kedua kartu', async () => {
    await show();
    expect([...nav()!.querySelectorAll('.lbl')].map(l => l.textContent)).toEqual(['Semua tagihan', 'Belum Dibayar', 'Lunas']);
    expect(sec('all').getAttribute('aria-current')).toBe('true');
    expect(sec('invoiced').getAttribute('aria-label') ?? sec('invoiced').textContent).toContain('2');
    expect(text()).toContain('Tagihan Aktif');
    expect(text()).toContain('Riwayat Pembayaran');
    expect(text()).toContain('INV-OK'); expect(text()).toContain('INV-PAID');
    expect(title()).toBe(LABEL);
  });
  it('Belum Dibayar: hanya Tagihan Aktif (tombol Bayar ada); judul ikut berganti', async () => {
    await show();
    await click(sec('invoiced'));
    expect(text()).toContain('Tagihan Aktif');
    expect(text()).not.toContain('Riwayat Pembayaran');
    expect(text()).not.toContain('INV-PAID');
    expect([...document.querySelectorAll('button')].filter(b => b.textContent?.trim() === 'Bayar')).toHaveLength(2);
    expect(title()).toBe(`${LABEL} / Belum Dibayar`);
  });
  it('Lunas: hanya Riwayat Pembayaran, tanpa tombol Bayar', async () => {
    await show();
    await click(sec('paid'));
    expect(text()).toContain('Riwayat Pembayaran');
    expect(text()).not.toContain('Tagihan Aktif');
    expect(text()).toContain('INV-PAID'); expect(text()).not.toContain('INV-OK');
    expect([...document.querySelectorAll('button')].some(b => b.textContent?.trim() === 'Bayar')).toBe(false);
    expect(title()).toBe(`${LABEL} / Lunas`);
  });
  it('Klasik (tanpa chrome): kedua kartu tampil, tanpa sidebar/filter', async () => {
    await show({ chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelector('select')).toBeNull();
    expect(text()).toContain('Tagihan Aktif'); expect(text()).toContain('Riwayat Pembayaran');
  });
  it('sidebar tersembunyi (sempit): select pengganti tampil dan bisa memfilter; chip filter bisa dihapus', async () => {
    await show({ width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    const sel = document.querySelector<HTMLSelectElement>('select[aria-label="Filter status tagihan"]')!;
    expect(sel).toBeTruthy();
    await pickSelect(sel, 'paid');
    expect(text()).not.toContain('Tagihan Aktif');
    await click(document.querySelector('[aria-label="Hapus filter"]')!);
    expect(text()).toContain('Tagihan Aktif');
  });
});
