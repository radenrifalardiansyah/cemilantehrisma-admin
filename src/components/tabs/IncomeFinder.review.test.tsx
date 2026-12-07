// @vitest-environment jsdom
// Pemasukan Finder: paritas baris otomatis (pesanan/rekap) dan sinkron dompet. Tambahan hasil review.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import IncomeTab from '@/components/tabs/IncomeTab';
import { setupKit, click, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const today = new Date().toLocaleDateString('en-CA');
const sec0 = Math.floor(Date.now() / 1000);
const routes = () => ({
  '/api/income': { income: [{ id: 'm1', category: 'Komisi', description: 'Komisi Manual', amount: 1000, date: today, note: '', walletId: null }] },
  '/api/orders': { orders: [{ id: 'o1', source: 'portal', status: 'selesai', paymentStatus: 'lunas', total: 5000, invoiceNo: 'INV-1', customerName: 'Budi', createdAt: { seconds: sec0 }, walletId: null }] },
  '/api/consignment/recap': { recaps: [{ id: 'r1', paymentStatus: 'lunas', totalRevenue: 7000, locationName: 'Lapak A', createdAt: { seconds: sec0 }, walletId: null }] },
  '/api/wallets': { wallets: [{ id: 'w1', name: 'Kas', type: 'cash', icon: 'x', color: '#000', initialBalance: 0, isActive: true, order: 1 }] }, '/api/wallets/balances': { balances: {} }, '/api/settings': { settings: {} },
});
let kit: Kit;
beforeEach(() => { kit = setupKit(routes()); });
afterEach(() => kit.cleanup());
const rowOf = (t: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(t))!;

describe('Pemasukan Finder: baris otomatis', () => {
  it('baris otomatis (pesanan/rekap): ikon gembok, tanpa checkbox/Edit/Hapus; baris manual tetap lengkap', async () => {
    await kit.show(<IncomeTab creds="x" />, { label: 'Pemasukan' });
    expect(document.querySelectorAll('.fl-row')).toHaveLength(3);
    for (const t of ['INV-1', 'Lapak A']) {
      const r = rowOf(t);
      expect(r.querySelector('[aria-label^="Pilih pemasukan"]')).toBeNull();
      expect(r.querySelector('[aria-label^="Otomatis dari"]')).not.toBeNull();
      expect(r.querySelector('[aria-label="Edit"]')).toBeNull();
      expect(r.querySelector('[aria-label="Hapus"]')).toBeNull();
      expect(r.querySelector('[aria-label="Catatan"]')).not.toBeNull();
    }
    const m = rowOf('Komisi Manual');
    expect(m.querySelector('[aria-label^="Pilih pemasukan"]')).not.toBeNull();
    expect(m.querySelector('[aria-label="Edit"]')).not.toBeNull();
    expect(m.querySelector('[aria-label="Hapus"]')).not.toBeNull();
  });
  it('pilih semua + hapus massal tidak menyertakan id otomatis (order-/recap-)', async () => {
    await kit.show(<IncomeTab creds="x" />, { label: 'Pemasukan' });
    await click(document.querySelector('[aria-label="Pilih semua di halaman ini"]')!);
    expect(document.body.textContent).toContain('1 dipilih');
    await click([...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!);
    await click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const call = vi.mocked(fetch).mock.calls.find(c => String(c[0]) === '/api/income/bulk-delete')!;
    expect(JSON.parse((call[1] as RequestInit).body as string)).toEqual({ ids: ['m1'] });
  });
  it('hapus per baris memuat ulang saldo dompet (sinkron dompet)', async () => {
    await kit.show(<IncomeTab creds="x" />, { label: 'Pemasukan' });
    const before = vi.mocked(fetch).mock.calls.filter(c => String(c[0]).includes('/api/wallets/balances')).length;
    await click(rowOf('Komisi Manual').querySelector('[aria-label="Hapus"]')!);
    await click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    const after = vi.mocked(fetch).mock.calls.filter(c => String(c[0]).includes('/api/wallets/balances')).length;
    expect(after).toBeGreaterThan(before);
  });
  it('jam (createdAt) dari baris otomatis tidak hilang dari DOM (tooltip tanggal)', async () => {
    await kit.show(<IncomeTab creds="x" />, { label: 'Pemasukan' });
    const t = rowOf('INV-1').querySelector('[role="cell"] [title*=":"], [role="cell"] [title*="."]');
    expect(t?.getAttribute('title') ?? '').toMatch(/\d{2}[.:]\d{2}/);
  });
});
