// @vitest-environment jsdom
// Review Aisha: Tagihan Admin Fee, sidebar status. Jumlah/badge terlambat dan jalur bayar yang tidak boleh berubah. Fetch di-mock.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatRp } from '@/lib/format';
import AdminFeeBillingTab from '@/components/tabs/AdminFeeBillingTab';
import { setupKit, click, sec, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/AdminFeeInvoicePDF', () => ({ default: () => null }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const todayLocal = () => new Date().toLocaleDateString('en-CA');
const INV = (o: Record<string, unknown>) => ({ id: 'i', invoiceNo: 'INV', periodFrom: '2026-01-01', periodTo: '2026-01-31', breakdown: [], totalRevenue: 0, totalFee: 100000, status: 'invoiced', createdAt: null, paidAt: null, paidBy: null, note: null, dueDate: null, ...o });

let kit: Kit;
let invoices: unknown[] = [];
let paymentInfo: Record<string, string> | null = null;
const posts: { url: string; method?: string }[] = [];
beforeEach(() => {
  posts.length = 0; paymentInfo = null;
  kit = setupKit({ '/api/settings': { settings: {} }, '/api/admin-fee/payment-info': {} });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const path = String(url).split('?')[0];
    if (init?.method === 'POST') { posts.push({ url: path, method: init.method }); return { ok: true, json: async () => ({}) }; }
    if (path === '/api/admin-fee/payment-info') return { ok: true, json: async () => (paymentInfo ? { paymentInfo } : {}) };
    if (path === '/api/admin-fee/invoices') return { ok: true, json: async () => ({ invoices }) };
    return { ok: true, json: async () => ({}) };
  }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => kit.cleanup());
const show = (opts: { chrome?: boolean; width?: number } = {}) => kit.show(<AdminFeeBillingTab creds="x" />, { label: 'Tagihan Admin Fee', ...opts });
const badge = () => sec('invoiced').querySelector('.dsk-sb-badge')?.textContent ?? null;

describe('Tagihan Admin Fee: badge terlambat sidebar (dueDate < hari ini, hanya tagihan belum dibayar)', () => {
  it('menghitung hanya status invoiced dengan dueDate lampau; jatuh tempo hari ini, tanpa dueDate, dan yang sudah Lunas tidak dihitung', async () => {
    invoices = [
      INV({ id: 'late1', invoiceNo: 'LATE-1', dueDate: '2000-01-01' }),
      INV({ id: 'late2', invoiceNo: 'LATE-2', dueDate: '2001-01-01' }),
      INV({ id: 'today', invoiceNo: 'TODAY', dueDate: todayLocal() }),
      INV({ id: 'nodue', invoiceNo: 'NODUE', dueDate: null }),
      INV({ id: 'future', invoiceNo: 'FUTURE', dueDate: '2999-01-01' }),
      INV({ id: 'paidold', invoiceNo: 'PAIDOLD', status: 'paid', dueDate: '2000-01-01' }),
    ];
    await show();
    expect(badge()).toBe('2');
    expect(sec('invoiced').getAttribute('aria-label')).toContain('5');   // jumlah belum dibayar = 5
    expect(sec('paid').getAttribute('aria-label')).toContain('1');
    expect(sec('all').getAttribute('aria-label')).toContain('6');
    expect(sec('paid').querySelector('.dsk-sb-badge')).toBeNull();
  });
  it('tanpa tagihan terlambat: tidak ada badge', async () => {
    invoices = [INV({ id: 'a', dueDate: '2999-01-01' }), INV({ id: 'b', status: 'paid', dueDate: '2000-01-01' })];
    await show();
    expect(badge()).toBeNull();
  });
  it('daftar kosong: semua jumlah 0, filter Lunas/Belum Dibayar menampilkan keadaan kosong kartunya', async () => {
    invoices = [];
    await show();
    expect(sec('all').getAttribute('aria-label')).toContain('0');
    await click(sec('paid'));
    expect(document.body.textContent).toContain('Riwayat Pembayaran');
    await click(sec('invoiced'));
    expect(document.body.textContent).toContain('Tidak ada tagihan yang belum dibayar.');
  });
});

describe('Tagihan Admin Fee: jalur uang tidak berubah oleh filter', () => {
  it('Bayar tampil hanya untuk tagihan invoiced (tidak untuk Lunas) di filter Semua maupun Belum Dibayar, dan memanggil POST /pay untuk id yang benar setelah konfirmasi', async () => {
    invoices = [INV({ id: 'inv-1', invoiceNo: 'INV-1' }), INV({ id: 'inv-2', invoiceNo: 'INV-2', status: 'paid' })];
    await show();
    const bayar = () => [...document.querySelectorAll('button')].filter(b => b.textContent?.trim() === 'Bayar');
    expect(bayar()).toHaveLength(1);
    await click(sec('invoiced'));
    expect(bayar()).toHaveLength(1);
    await click(bayar()[0]);
    const ok = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Sudah Saya Bayar')!;
    expect(ok).toBeTruthy();
    await click(ok);
    expect(posts).toEqual([{ url: '/api/admin-fee/invoices/inv-1/pay', method: 'POST' }]);
  });
  it('membatalkan konfirmasi tidak mengirim pembayaran', async () => {
    invoices = [INV({ id: 'inv-1', invoiceNo: 'INV-1' })];
    await show();
    await click([...document.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Bayar')!);
    const batal = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Batal')!;
    expect(batal).toBeTruthy();
    await click(batal);
    expect(posts).toEqual([]);
  });
  it('filter Lunas: banner berganti ke total sudah dibayar (jumlah paid saja), banner belum dibayar tidak tampil; Semua/Belum Dibayar tetap banner belum dibayar', async () => {
    invoices = [INV({ id: 'a' }), INV({ id: 'b', status: 'paid', totalFee: 250000 }), INV({ id: 'c', status: 'paid', totalFee: 50000 })];
    await show();
    expect(document.body.textContent).toContain('Total belum dibayar (1 tagihan)');
    expect(document.body.textContent).not.toContain('Total sudah dibayar');
    await click(sec('paid'));
    expect(document.body.textContent).toContain('Total sudah dibayar (2 tagihan)');
    expect(document.body.textContent).toContain(formatRp(300000));
    expect(document.body.textContent).not.toContain('Total belum dibayar');
    await click(sec('invoiced'));
    expect(document.body.textContent).toContain('Total belum dibayar (1 tagihan)');
    expect(document.body.textContent).not.toContain('Total sudah dibayar');
  });
  it('filter Lunas tanpa tagihan lunas: tidak ada banner total', async () => {
    invoices = [INV({ id: 'a' })];
    await show();
    await click(sec('paid'));
    expect(document.body.textContent).not.toContain('Total sudah dibayar');
    expect(document.body.textContent).not.toContain('Total belum dibayar');
  });
  it('kartu "Transfer Biaya Admin ke" tampil di Semua/Belum Dibayar tetapi disembunyikan di filter Lunas (hanya jendela chrome)', async () => {
    paymentInfo = { bankName: 'BCA', accountNumber: '123456', accountHolder: 'PT Contoh' };
    invoices = [INV({ id: 'a' }), INV({ id: 'b', status: 'paid', totalFee: 250000 })];
    await show();
    expect(document.body.textContent).toContain('Transfer Biaya Admin ke');
    await click(sec('paid'));
    expect(document.body.textContent).not.toContain('Transfer Biaya Admin ke');
    await click(sec('invoiced'));
    expect(document.body.textContent).toContain('Transfer Biaya Admin ke');
  });
  it('Klasik (tanpa chrome): kartu Transfer tetap tampil selama ada tagihan belum dibayar', async () => {
    paymentInfo = { bankName: 'BCA', accountNumber: '123456', accountHolder: 'PT Contoh' };
    invoices = [INV({ id: 'a' })];
    await show({ chrome: false });
    expect(document.body.textContent).toContain('Transfer Biaya Admin ke');
  });
});
