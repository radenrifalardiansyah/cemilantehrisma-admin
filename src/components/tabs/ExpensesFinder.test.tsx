// @vitest-environment jsdom
// Pengeluaran: daftar Finder/Explorer di jendela berchrome (tampilan Tabel); Klasik/Kartu tetap markup lama.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import ExpensesTab from '@/components/tabs/ExpensesTab';
import { setupKit, click, sec, rowTexts, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const today = new Date().toLocaleDateString('en-CA');
const wallets = [{ id: 'w1', name: 'Kas Toko', type: 'cash', icon: 'x', color: '#000', initialBalance: 0, isActive: true, order: 1 }, { id: 'w2', name: 'BCA Utama', type: 'bank', icon: 'x', color: '#000', initialBalance: 0, isActive: true, order: 2 }];
const rows = () => [
  { id: 'a1', category: 'Sewa', description: 'Sewa Alfa', amount: 150000, date: today, note: 'Catatan alfa', walletId: 'w1' },
  { id: 'a2', category: 'Listrik', description: 'Listrik Beta', amount: 250000, date: today, note: '', walletId: 'w2' },
  { id: 'a3', category: 'Sewa', description: 'Sewa Gamma', amount: 350000, date: today, note: '', walletId: 'w2' },
];
const routes = () => ({ '/api/expenses': { expenses: rows() }, '/api/orders': { orders: [] }, '/api/consignment/recap': { recaps: [] }, '/api/wallets': { wallets }, '/api/wallets/balances': { balances: {} }, '/api/settings': { settings: {} } });
let kit: Kit;
beforeEach(() => { kit = setupKit(routes()); });
afterEach(() => kit.cleanup());
const L = { label: 'Pengeluaran' };
const table = () => document.querySelector('[role="table"][aria-label="Daftar pengeluaran"]');
const rowEl = (i: number) => document.querySelectorAll('.fl-row')[i];
const selectAll = () => document.querySelector<HTMLButtonElement>('button[aria-label="Pilih semua di halaman ini"]')!;
const dels = () => vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === 'DELETE').map(c => String(c[0]));

describe('Pengeluaran: daftar Finder/Explorer', () => {
  it('jendela chrome + Tabel: role=table, header kolom, satu baris per data', async () => {
    await kit.show(<ExpensesTab creds="x" />, L);
    const t = table()!;
    expect(t).not.toBeNull();
    expect([...t.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['Pilih', 'Keterangan', 'Tanggal', 'Jumlah', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(3);
    expect(t.getAttribute('aria-rowcount')).toBe('4');
    expect(rowTexts()[0]).toContain('Sewa Alfa');
    expect(rowTexts()[0]).toContain('150.000');
  });
  it('baris mengikuti filter sidebar (kategori dan dompet)', async () => {
    await kit.show(<ExpensesTab creds="x" />, L);
    await click(sec('cat:Sewa'));
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(2);
    await click(sec('wal:w2'));
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(2);
    expect(rowTexts().join(' ')).toContain('Listrik Beta');
  });
  it('aksi baris: Edit membuka form edit; Hapus mengirim DELETE untuk baris itu saja', async () => {
    await kit.show(<ExpensesTab creds="x" />, L);
    await click(rowEl(1).querySelector('button[aria-label="Edit"]')!);
    expect(document.body.textContent).toContain('Edit Pengeluaran');
    await click([...document.querySelectorAll('button[aria-label="Tutup"]')].pop()!);
    await click(rowEl(1).querySelector('button[aria-label="Hapus"]')!);
    await click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    expect(dels()).toEqual(['/api/expenses/a2']);
  });
  it('tombol catatan membuka detail selebar baris; klik lagi menutup', async () => {
    await kit.show(<ExpensesTab creds="x" />, L);
    const btn = () => rowEl(0).querySelector<HTMLElement>('button[aria-label="Lihat catatan"]')!;
    expect(document.querySelectorAll('.fl-detail')).toHaveLength(0);
    await click(btn());
    expect(document.querySelector('.fl-detail')!.textContent).toContain('Catatan alfa');
    expect(btn().getAttribute('aria-expanded')).toBe('true');
    await click(btn());
    expect(document.querySelectorAll('.fl-detail')).toHaveLength(0);
  });
  it('hapus massal = seleksi ∩ terfilter (id benar)', async () => {
    await kit.show(<ExpensesTab creds="x" />, L);
    await click(selectAll());
    expect(document.body.textContent).toContain('3 dipilih');
    await click(sec('cat:Sewa'));
    // filter sidebar mengosongkan seleksi; pilih satu baris saja di hasil terfilter
    expect(document.body.textContent).not.toContain('dipilih');
    await click(table()!.querySelector('button[aria-label^="Pilih pengeluaran Sewa Gamma"]')!);
    expect(document.querySelector('.fl-row[data-selected="true"]')!.textContent).toContain('Sewa Gamma');
    await click([...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!);
    await click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const call = vi.mocked(fetch).mock.calls.find(c => String(c[0]) === '/api/expenses/bulk-delete')!;
    expect(JSON.parse((call[1] as RequestInit).body as string)).toEqual({ ids: ['a3'] });
  });
  it('Klasik (tanpa chrome): markup lama, tanpa FinderList', async () => {
    await kit.show(<ExpensesTab creds="x" />, { ...L, chrome: false });
    expect(table()).toBeNull();
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Sewa Alfa');
  });
  it('tampilan Kartu: grid lama, tanpa FinderList', async () => {
    localStorage.setItem('viewMode:expenses', 'card');
    await kit.show(<ExpensesTab creds="x" />, L);
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.querySelector('.grid.lg\\:grid-cols-3')).not.toBeNull();
    expect(document.body.textContent).toContain('Listrik Beta');
  });
  it('a11y: checkbox berlabel unik, kolom pilih/aksi punya label sr-only', async () => {
    await kit.show(<ExpensesTab creds="x" />, L);
    const labels = [...table()!.querySelectorAll('.fl-row button[aria-label^="Pilih pengeluaran "]')].map(b => b.getAttribute('aria-label'));
    expect(labels).toHaveLength(3);
    expect(new Set(labels).size).toBe(3);
    const heads = [...table()!.querySelectorAll('[role="columnheader"]')];
    expect(heads[0].querySelector('.dsk-sr')!.textContent).toBe('Pilih');
    expect(heads[heads.length - 1].querySelector('.dsk-sr')!.textContent).toBe('Aksi');
  });
  it('paginasi: 12 data = 10 baris di halaman 1, 2 di halaman 2', async () => {
    kit.cleanup();
    const many = Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, category: 'Sewa', description: `Banyak ${i}`, amount: 1000, date: today, note: '', walletId: 'w1' }));
    kit = setupKit({ ...routes(), '/api/expenses': { expenses: many } });
    await kit.show(<ExpensesTab creds="x" />, L);
    expect(document.querySelectorAll('.fl-row')).toHaveLength(10);
    await click(document.querySelector('button[aria-label="Halaman berikutnya"]')!);
    expect(document.querySelectorAll('.fl-row')).toHaveLength(2);
  });
  it('lebar sempit: tanggal, keterangan, kategori, dompet, jumlah tetap ada di sel tanpa kelas fl-hide-*', async () => {
    await kit.show(<ExpensesTab creds="x" />, { ...L, width: 420 });
    expect(document.querySelector('[class*="fl-hide-"]')).toBeNull();
    const row = rowEl(0);
    const visible = [...row.querySelectorAll('[role="cell"]')].filter(c => !c.className.includes('fl-hide-')).map(c => c.textContent).join(' ');
    expect(visible).toContain('Sewa Alfa');
    expect(visible).toContain('Sewa');
    expect(visible).toContain('Kas Toko');
    expect(visible).toContain('150.000');
    expect(visible).toMatch(/20\d\d/);
  });
});
