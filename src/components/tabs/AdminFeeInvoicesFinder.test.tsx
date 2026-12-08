// @vitest-environment jsdom
// Admin Fee > Riwayat Invoice: daftar Finder/Explorer di jendela berchrome (tampilan Tabel); Klasik/Kartu tetap markup lama.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import AdminFeeTab from '@/components/tabs/AdminFeeTab';
import { setupKit, click, rowTexts, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const sec1 = { seconds: 1767225600 };
const inv = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
  id, invoiceNo: `INV-${id}`, periodFrom: '2026-01-01', periodTo: '2026-01-31', breakdown: [], totalRevenue: 1000000, totalFee: 50000,
  status, createdAt: sec1, paidAt: null, paidBy: null, cancelledAt: null, cancelledBy: null, note: null, dueDate: null, ...extra,
});
const INVOICES = [
  inv('D', 'draft'),
  inv('I', 'invoiced', { dueDate: '2020-01-01' }),
  inv('P', 'paid', { paidAt: sec1, paidBy: 'Budi' }),
  inv('C', 'cancelled', { cancelledAt: sec1, cancelledBy: 'Ani' }),
];
let kit: Kit;
beforeEach(() => {
  kit = setupKit({ '/api/admin-fee/report': { from: '2026-01-01', to: '2026-01-31', breakdown: [], totalRevenue: 0, totalFee: 0 }, '/api/admin-fee/invoices': { invoices: INVOICES }, '/api/admin-fee/rates': { rates: { online: [], kasir: [], consignment: [], lapak: [] } } });
});
afterEach(() => kit.cleanup());
const tab = <AdminFeeTab creds="x" />;
const L = { label: 'Admin Fee' };
const table = () => document.querySelector('[role="table"][aria-label="Riwayat invoice"]');
const rowOf = (no: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(no))!;
const acts = (no: string) => [...rowOf(no).querySelectorAll('button')].map(b => b.getAttribute('aria-label'));

describe('Admin Fee > Riwayat Invoice: daftar Finder/Explorer', () => {
  it('role=table, header kolom, satu baris per invoice (hook sebelum loading: tanpa error render)', async () => {
    await kit.show(tab, L);
    const t = table()!;
    expect(t).not.toBeNull();
    expect([...t.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['Invoice', 'Keterangan', 'Status', 'Total', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(4);
    expect(rowTexts()[0]).toContain('INV-D');
  });
  it('aksi per status', async () => {
    await kit.show(tab, L);
    expect(acts('INV-D')).toEqual(['Unduh PDF INV-D', 'Tagihkan INV-D', 'Batalkan INV-D']);
    expect(acts('INV-I')).toEqual(['Unduh PDF INV-I', 'Tandai lunas INV-I', 'Batalkan INV-I']);
    expect(acts('INV-P')).toEqual(['Unduh PDF INV-P']);
    expect(acts('INV-C')).toEqual(['Unduh PDF INV-C']);
  });
  it('Terlambat ada di sel status (bukan hanya kolom Keterangan)', async () => {
    await kit.show(tab, L);
    const cells = rowOf('INV-I').querySelectorAll('[role="cell"]');
    const status = cells[2];
    expect(status.textContent).toContain('Terlambat');
    expect(rowOf('INV-D').textContent).not.toContain('Terlambat');
    expect(rowOf('INV-P').textContent).not.toContain('Terlambat');
  });
  it('baris batal diredupkan', async () => {
    await kit.show(tab, L);
    expect(rowOf('INV-C').getAttribute('data-dim')).toBe('true');
  });
  it('Batalkan -> konfirmasi -> PATCH cancelled untuk invoice itu', async () => {
    await kit.show(tab, L);
    await click(rowOf('INV-D').querySelector('[aria-label="Batalkan INV-D"]')!);
    await click([...document.querySelectorAll('button')].filter(b => b.textContent?.trim() === 'Batalkan').pop()!);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const p = vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === 'PATCH');
    expect(p.map(c => String(c[0]))).toEqual(['/api/admin-fee/invoices/D']);
    expect(JSON.parse((p[0][1] as RequestInit).body as string)).toEqual({ status: 'cancelled' });
  });
  it('Klasik (tanpa chrome): tabel lama, tanpa .fl-list', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('INV-D');
    expect(document.body.textContent).toContain('Tandai Lunas');
  });
  it('tampilan Kartu: tanpa .fl-list', async () => {
    localStorage.setItem('viewMode:adminfee-invoices', 'card');
    await kit.show(tab, L);
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('INV-I');
  });
  it('hook useFinderList dipanggil sebelum early return `!booted`', () => {
    const src = readFileSync(join(__dirname, 'AdminFeeTab.tsx'), 'utf8');
    expect(src.indexOf('useFinderList(invoiceView)')).toBeGreaterThan(0);
    expect(src.indexOf('useFinderList(invoiceView)')).toBeLessThan(src.indexOf('if (!booted) return'));
  });
});
