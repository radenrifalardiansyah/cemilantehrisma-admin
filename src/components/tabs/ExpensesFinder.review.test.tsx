// @vitest-environment jsdom
// Pengeluaran Finder: paritas baris otomatis (checkbox tetap ada seperti tabel lama; server melewati). Tambahan hasil review.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import ExpensesTab from '@/components/tabs/ExpensesTab';
import { setupKit, click, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const today = new Date().toLocaleDateString('en-CA');
const routes = () => ({
  '/api/expenses': { expenses: [
    { id: 'e1', category: 'Sewa', description: 'Sewa Manual', amount: 1000, date: today, note: '', walletId: null },
    { id: 'e2', category: 'Bahan', description: 'Pembelian PO', amount: 2000, date: today, note: '', walletId: null, sourceType: 'po' },
    { id: 'e3', category: 'Prive', description: 'Prive Pemilik', amount: 3000, date: today, note: '', walletId: null, excludeFromPnl: true },
  ] },
  '/api/orders': { orders: [] }, '/api/consignment/recap': { recaps: [] },
  '/api/wallets': { wallets: [] }, '/api/wallets/balances': { balances: {} }, '/api/settings': { settings: {} },
});
let kit: Kit;
beforeEach(() => { kit = setupKit(routes()); });
afterEach(() => kit.cleanup());
const rowOf = (t: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(t))!;

describe('Pengeluaran Finder: baris otomatis', () => {
  it('baris otomatis: badge Otomatis, tanpa Edit/Hapus, checkbox tetap ada (sama dengan tabel lama)', async () => {
    await kit.show(<ExpensesTab creds="x" />, { label: 'Pengeluaran' });
    const r = rowOf('Pembelian PO');
    expect(r.textContent).toContain('Otomatis');
    expect(r.querySelector('[aria-label="Edit"]')).toBeNull();
    expect(r.querySelector('[aria-label="Hapus"]')).toBeNull();
    expect(r.querySelector('[aria-label^="Pilih pengeluaran"]')).not.toBeNull();
    expect(rowOf('Prive Pemilik').textContent).toContain('Non-Operasional');
  });
  it('hapus massal mengirim id otomatis juga (server yang melewati) dan konfirmasi menyebut yang dilewati', async () => {
    await kit.show(<ExpensesTab creds="x" />, { label: 'Pengeluaran' });
    await click(document.querySelector('[aria-label="Pilih semua di halaman ini"]')!);
    await click([...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!);
    expect(document.body.textContent).toContain('1 di antaranya otomatis');
    await click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const call = vi.mocked(fetch).mock.calls.find(c => String(c[0]) === '/api/expenses/bulk-delete')!;
    expect(JSON.parse((call[1] as RequestInit).body as string).ids.sort()).toEqual(['e1', 'e2', 'e3']);
  });
});
