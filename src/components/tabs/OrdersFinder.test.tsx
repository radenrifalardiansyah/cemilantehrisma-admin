// @vitest-environment jsdom
// Pesanan: daftar Finder/Explorer di jendela berchrome (tampilan Tabel); Klasik/Kartu tetap markup lama.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import OrdersTab from '@/components/tabs/OrdersTab';
import { setupKit, click, sec, rowTexts, type Kit } from '@/components/tabs/sectionTestKit';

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
  od('Pesanan Alfa', { status: 'baru', source: 'portal', paymentStatus: 'belum_lunas' }),
  od('Pesanan Beta', { status: 'selesai', source: 'kasir' }),
  od('Pesanan Gamma', { status: 'selesai', paymentMethod: 'kredit', paymentStatus: 'belum_lunas' }),
  od('Pesanan Delta', { status: 'dibatalkan', source: 'portal' }),
]; };
let kit: Kit;
const scrollSpy = vi.fn();
beforeEach(() => { scrollSpy.mockClear(); Element.prototype.scrollIntoView = scrollSpy; kit = setupKit({ '/api/orders': { orders: mk() }, '/api/wallets': { wallets: [] }, '/api/master-banks': { banks: [] }, '/api/settings': { settings: {} }, '/api/po-periods': { periods: [] } }); });
afterEach(() => kit.cleanup());
const L = { label: 'Pesanan' };
const table = () => document.querySelector('[role="table"][aria-label="Daftar pesanan"]');
const detailBtn = (i: number) => document.querySelectorAll<HTMLElement>('.fl-row button[aria-label="Lihat Detail"]')[i];
const selectAll = () => [...document.querySelectorAll<HTMLButtonElement>('button')].find(b => b.className.includes('w-[18px]'))!;

describe('Pesanan: daftar Finder/Explorer', () => {
  it('jendela chrome + Tabel: role=table, header kolom, satu baris per pesanan', async () => {
    await kit.show(<OrdersTab creds="x" />, L);
    const t = table()!;
    expect(t).not.toBeNull();
    expect([...t.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['Pilih', 'Pesanan', 'Tanggal', 'Produk', 'Total', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(4);
    expect(rowTexts()[0]).toContain('Pesanan Alfa');
    expect(t.querySelector('button[aria-label="Pilih pesanan INV-1"]')).not.toBeNull();
  });
  it('baris mengikuti filter sidebar', async () => {
    await kit.show(<OrdersTab creds="x" />, L);
    await click(sec('status:selesai'));
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(2);
  });
  it('tombol detail meng-expand detail selebar baris; klik lagi menutup', async () => {
    await kit.show(<OrdersTab creds="x" />, L);
    expect(document.querySelectorAll('.fl-detail')).toHaveLength(0);
    await click(detailBtn(1));
    expect(document.querySelectorAll('.fl-detail')).toHaveLength(1);
    expect(detailBtn(1).getAttribute('aria-expanded')).toBe('true');
    await click(detailBtn(1));
    expect(document.querySelectorAll('.fl-detail')).toHaveLength(0);
  });
  it('centang baris + hapus massal = seleksi ∩ terfilter', async () => {
    await kit.show(<OrdersTab creds="x" />, L);
    await click(table()!.querySelector('button[aria-label="Pilih pesanan INV-2"]')!);
    expect(document.querySelector('.fl-row[data-selected="true"]')!.textContent).toContain('Pesanan Beta');
    await click(selectAll());
    await click(sec('status:selesai'));
    expect(document.body.textContent).not.toContain('dipilih');
    await click(table()!.querySelector('button[aria-label="Pilih pesanan INV-3"]')!);
    const bar = [...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!;
    await click(bar);
    await click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const dels = vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === 'DELETE').map(c => String(c[0]));
    expect(dels).toEqual(['/api/orders/o3']);
  });
  it('Klasik (tanpa chrome): markup lama, tanpa FinderList', async () => {
    await kit.show(<OrdersTab creds="x" />, { ...L, chrome: false });
    expect(table()).toBeNull();
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Pesanan Alfa');
  });
  it('tampilan Kartu: grid lama, tanpa FinderList', async () => {
    localStorage.setItem('viewMode:orders', 'card');
    await kit.show(<OrdersTab creds="x" />, L);
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.querySelector('.grid.lg\\:grid-cols-3')).not.toBeNull();
    expect(document.body.textContent).toContain('Pesanan Beta');
  });
  it('highlight dari luar (highlightOrderId / highlightInvoice) meng-expand pesanan di daftar Finder', async () => {
    const done = vi.fn();
    await kit.show(<OrdersTab creds="x" highlightOrderId="o2" onHighlightHandled={done} />, L);
    expect(done).toHaveBeenCalled();
    expect(document.querySelectorAll('.fl-detail')).toHaveLength(1);
    expect(detailBtn(1).getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelectorAll('.fl-row')[1].getAttribute('data-selected')).toBe('true');
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(scrollSpy).toHaveBeenCalled();
  });
  it('highlightInvoice juga bekerja', async () => {
    await kit.show(<OrdersTab creds="x" highlightInvoice="INV-3" onHighlightHandled={() => {}} />, L);
    expect(detailBtn(2).getAttribute('aria-expanded')).toBe('true');
  });

  it('highlight hanya menandai tampilan: baris TIDAK dihitung terpilih untuk aksi massal', async () => {
    await kit.show(<OrdersTab creds="x" highlightOrderId="o2" onHighlightHandled={() => {}} />, L);
    expect(document.querySelectorAll('.fl-row')[1].getAttribute('data-selected')).toBe('true');
    expect(document.body.textContent).not.toContain('dipilih');
    expect([...document.querySelectorAll('button')].some(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))).toBe(false);
  });
  it('highlight hilang setelah 2,5 dtk tetapi detail tetap terbuka', async () => {
    await kit.show(<OrdersTab creds="x" highlightOrderId="o2" onHighlightHandled={() => {}} />, L);
    expect(document.querySelectorAll('.fl-row')[1].getAttribute('data-selected')).toBe('true');
    await act(async () => { await new Promise(r => setTimeout(r, 2600)); });
    expect(document.querySelectorAll('.fl-row')[1].getAttribute('data-selected')).toBeNull();
    expect(document.querySelectorAll('.fl-detail')).toHaveLength(1);
  }, 10000);
  it('scrollIntoView dipanggil pada elemen di dalam baris pesanan yang di-highlight', async () => {
    await kit.show(<OrdersTab creds="x" highlightOrderId="o2" onHighlightHandled={() => {}} />, L);
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    const target = scrollSpy.mock.contexts[0] as HTMLElement;
    expect(target.closest('.fl-row')!.textContent).toContain('Pesanan Beta');
  });
  it('a11y: aria-rowcount = baris + header; tiap checkbox berlabel unik; kolom pilih/aksi punya label sr-only', async () => {
    await kit.show(<OrdersTab creds="x" />, L);
    expect(table()!.getAttribute('aria-rowcount')).toBe('5');
    const labels = [...table()!.querySelectorAll('.fl-row [aria-label^="Pilih pesanan "]')].map(b => b.getAttribute('aria-label'));
    expect(labels).toHaveLength(4);
    expect(new Set(labels).size).toBe(4);
    const heads = [...table()!.querySelectorAll('[role="columnheader"]')];
    expect(heads[0].querySelector('.dsk-sr')!.textContent).toBe('Pilih');
    expect(heads[heads.length - 1].querySelector('.dsk-sr')!.textContent).toBe('Aksi');
  });
  it('paritas aksi: kumpulan tombol ber-aria-label di jalur Finder sama dengan tabel Klasik', async () => {
    const labelsOf = () => new Set([...document.querySelectorAll('button[aria-label]')].map(b => b.getAttribute('aria-label')!).filter(l => !l.startsWith('Pilih') && !l.startsWith('Halaman') && l !== 'Belum lunas'));
    await kit.show(<OrdersTab creds="x" />, { ...L, chrome: false });
    const klasik = labelsOf();
    kit.cleanup();
    kit = setupKit({ '/api/orders': { orders: mk() }, '/api/wallets': { wallets: [] }, '/api/master-banks': { banks: [] }, '/api/settings': { settings: {} }, '/api/po-periods': { periods: [] } });
    await kit.show(<OrdersTab creds="x" />, L);
    expect(document.querySelector('.fl-list')).not.toBeNull();
    const finder = labelsOf();
    for (const l of ['Lihat Detail', 'Aksi lainnya']) { expect(klasik.has(l)).toBe(true); expect(finder.has(l)).toBe(true); }
    expect([...klasik].filter(l => !finder.has(l))).toEqual([]);
  });
  it('menu ⋯ > Riwayat perubahan membuka panel riwayat di detail baris Finder', async () => {
    kit.cleanup();
    kit = setupKit({ '/api/orders': { orders: mk() }, '/api/wallets': { wallets: [] }, '/api/master-banks': { banks: [] }, '/api/settings': { settings: {} }, '/api/po-periods': { periods: [] }, '/api/history': { entries: [] } });
    await kit.show(<OrdersTab creds="x" />, L);
    const row = document.querySelectorAll('.fl-row')[1];
    await click(row.querySelector('button[aria-label="Aksi lainnya"]')!);
    const item = [...document.querySelectorAll('[role="menuitem"]')].find(i => /Riwayat perubahan/.test(i.textContent ?? ''))!;
    expect(item).toBeTruthy();
    await click(item);
    await act(async () => { await new Promise(r => setTimeout(r, 30)); });
    expect(document.querySelectorAll('.fl-detail')).toHaveLength(1);
    expect(vi.mocked(fetch).mock.calls.some(c => String(c[0]).includes('/api/history') && String(c[0]).includes('o2'))).toBe(true);
  });
  it('menu ⋯ > Hapus Pesanan di baris Finder mengirim DELETE untuk pesanan itu saja', async () => {
    await kit.show(<OrdersTab creds="x" />, L);
    await click(document.querySelectorAll('.fl-row')[1].querySelector('button[aria-label="Aksi lainnya"]')!);
    await click([...document.querySelectorAll('[role="menuitem"]')].find(i => /Hapus Pesanan/.test(i.textContent ?? ''))!);
    await click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const dels = vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === 'DELETE').map(c => String(c[0]));
    expect(dels).toEqual(['/api/orders/o2']);
  });
  it('paginasi: 12 pesanan = 10 baris di halaman 1, 2 baris di halaman 2', async () => {
    seq = 0;
    const many = Array.from({ length: 12 }, (_, i) => od(`Banyak ${i + 1}`));
    kit.cleanup();
    kit = setupKit({ '/api/orders': { orders: many }, '/api/wallets': { wallets: [] }, '/api/master-banks': { banks: [] }, '/api/settings': { settings: {} }, '/api/po-periods': { periods: [] } });
    await kit.show(<OrdersTab creds="x" />, L);
    expect(document.querySelectorAll('.fl-row')).toHaveLength(10);
    expect(table()!.getAttribute('aria-rowcount')).toBe('11');
    await click(document.querySelector('button[aria-label="Halaman berikutnya"]')!);
    expect(document.querySelectorAll('.fl-row')).toHaveLength(2);
  });
  it('lebar sempit: invoice masih dapat dikenali di baris (kolom Invoice disembunyikan di <560px)', async () => {
    await kit.show(<OrdersTab creds="x" />, { ...L, width: 420 });
    const row = document.querySelector('.fl-row')!;
    const visibleText = [...row.querySelectorAll('[role="cell"]')].filter(c => !c.className.includes('fl-hide-')).map(c => c.textContent).join(' ');
    expect(visibleText).toContain('INV-1');
  });
});
