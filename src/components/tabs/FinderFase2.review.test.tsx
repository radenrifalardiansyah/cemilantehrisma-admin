// @vitest-environment jsdom
// Review Fase 2 Finder (Aisha): celah yang belum tercakup tes lama.
//  1. FinderList.rowState.edge: atribut/variabel CSS hanya ada bila edge diberikan; urutan aturan CSS agar baris terpilih (garis aksen) menang atas edge.
//  2. Mitra > Lokasi: edge hijau (aktif) / abu-abu (nonaktif) per baris, tetap ada bersama data-selected.
//  3. Laporan Stok: angka Kategori di sidebar saat filter gudang aktif harus konsisten dengan definisi kartu "Jenis Produk" (qty > 0 ATAU open_po).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import FinderList from '@/components/FinderList';
import ConsignmentTab from '@/components/tabs/ConsignmentTab';
import StockReportTab from '@/components/tabs/StockReportTab';
import { setupKit, click, sec, secLabel, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/StockReportPDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/StockCardPDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

let kit: Kit | null = null;
afterEach(() => { kit?.cleanup(); kit = null; });

describe('FinderList.rowState.edge', () => {
  it('tanpa edge: baris tidak memakai data-edge maupun variabel --fl-edge (tab lain tidak berubah)', async () => {
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(<FinderList label="uji" style="finder" rows={['a', 'b']} rowKey={r => r} columns={[{ key: 'k', header: 'K', width: '100px', cell: r => r }]}
        rowState={r => (r === 'a' ? { selected: true } : { edge: 'var(--success)' })} />);
    });
    const [a, b] = [...host.querySelectorAll<HTMLElement>('.fl-row')];
    expect(a.hasAttribute('data-edge')).toBe(false);
    expect(a.style.getPropertyValue('--fl-edge')).toBe('');
    expect(a.getAttribute('data-selected')).toBe('true');
    expect(b.getAttribute('data-edge')).toBe('true');
    expect(b.style.getPropertyValue('--fl-edge')).toBe('var(--success)');
    act(() => root.unmount()); host.remove();
  });
  it('desktop.css: aturan edge ditulis SEBELUM aturan terpilih (spesifisitas sama) sehingga garis aksen baris terpilih menang', () => {
    const css = readFileSync(join(__dirname, '../desktop/desktop.css'), 'utf8');
    const edge = css.indexOf('.fl-row[data-edge="true"]');
    const sel = css.indexOf('.fl-row[data-selected="true"]');
    expect(edge).toBeGreaterThan(-1);
    expect(sel).toBeGreaterThan(edge);
    // keduanya memakai selektor induk yang sama (spesifisitas identik)
    const prefix = (i: number) => css.slice(css.lastIndexOf('\n', i) + 1, i);
    expect(prefix(edge)).toBe(prefix(sel));
  });
});

describe('Mitra > Lokasi: garis edge per baris', () => {
  const LOCS = [
    { id: 'L1', name: 'Warung Aktif', code: 'A1', contactName: '', contactPhone: '', address: '', note: '' },
    { id: 'L2', name: 'Kios Nonaktif', code: 'A2', contactName: '', contactPhone: '', address: '', note: '', isActive: false },
  ];
  const setup = async () => {
    localStorage.setItem('viewMode:consignment-locations', 'table');
    kit = setupKit({
      '/api/consignment/locations': { locations: LOCS }, '/api/consignment/locations/L1/stock': { stock: [] }, '/api/consignment/locations/L2/stock': { stock: [] },
      '/api/consignment/send': { shipments: [] }, '/api/consignment/recap': { recaps: [] }, '/api/consignment/transfers': { transfers: [] },
      '/api/warehouses': { warehouses: [] }, '/api/wallets': { wallets: [] }, '/api/wallets/balances': { balances: {} },
    });
    localStorage.setItem('viewMode:consignment-locations', 'table');
    await kit.show(<ConsignmentTab creds="x" products={[]} can={() => true} />, { label: 'Mitra' });
    await click(sec('lokasi') ?? [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Lokasi')!);
    await act(async () => { await new Promise(r => setTimeout(r, 40)); });
  };
  const rowOf = (t: string) => [...document.querySelectorAll<HTMLElement>('.fl-row')].find(r => r.textContent?.includes(t))!;
  it('aktif = hijau, nonaktif = abu-abu; edge tetap ada saat baris dipilih (CSS yang memilih pemenangnya)', async () => {
    await setup();
    expect(rowOf('Warung Aktif').style.getPropertyValue('--fl-edge')).toBe('var(--success)');
    expect(rowOf('Kios Nonaktif').style.getPropertyValue('--fl-edge')).toBe('var(--border)');
    await click(rowOf('Warung Aktif').querySelector('button[aria-label="Pilih lokasi Warung Aktif"]')!);
    const r = rowOf('Warung Aktif');
    expect(r.getAttribute('data-selected')).toBe('true');
    expect(r.getAttribute('data-edge')).toBe('true');
  });
  it('ringkasan angka (data-fl-merge) berada di bungkus data-fl-edge yang membawa warna edge baris (CSS menukar ke aksen saat terpilih)', async () => {
    await setup();
    const wraps = [...document.querySelectorAll<HTMLElement>('.fl-detail [data-fl-edge]')];
    expect(wraps).toHaveLength(2);
    expect(wraps[0].style.getPropertyValue('--fl-edge')).toBe('var(--success)');
    expect(wraps[1].style.getPropertyValue('--fl-edge')).toBe('var(--border)');
    wraps.forEach(w => expect(w.querySelector('[data-fl-merge]')).not.toBeNull());
  });
});

describe('Laporan Stok: angka Kategori sidebar saat filter gudang aktif', () => {
  const base = { emoji: 'x', bgColor: '#fff', costPrice: 1000 };
  const PRODUCTS = [
    { id: 'p1', name: 'Teh Pesan Dulu', category: 'teh', stock: 'open_po', stockQty: 0, ...base },
    { id: 'p2', name: 'Teh Siap', category: 'teh', stock: 'ready', stockQty: 5, ...base },
  ];
  const CATEGORIES = [{ id: 'teh', label: 'Teh', emoji: 'T' }];
  const WH = [{ id: 'g1', name: 'Gudang Utama', location: '', description: '' }];
  it('produk open_po (qty 0) ikut dihitung seperti kartu "Jenis Produk" (komentar kode: definisi sama)', async () => {
    kit = setupKit({ '/api/warehouses': { warehouses: WH }, '/api/stock': { entries: [] }, '/api/warehouses/g1/stock': { stocks: [{ productId: 'p2', stockQty: 3 }] }, '/api/settings': { settings: {} } });
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    await kit.show(<StockReportTab creds="x" products={PRODUCTS} categories={CATEGORIES} />, { label: 'Laporan Stok' });
    await click(sec('wh:g1'));
    await click(sec('cat:teh'));
    const card = [...document.querySelectorAll('*')].find(e => e.children.length === 0 && e.textContent === 'Jenis Produk')!;
    const cardValue = Number(card.parentElement!.textContent!.replace('Jenis Produk', '').match(/\d+/)?.[0]);
    expect(cardValue).toBe(2);                                    // p2 (qty 3) + p1 (open_po)
    await click(sec('cat:teh'));                                  // lepas filter kategori agar label menampilkan angka, gudang tetap aktif
    expect(secLabel('cat:teh')).toBe(`Teh, ${cardValue}`);
  });
});
