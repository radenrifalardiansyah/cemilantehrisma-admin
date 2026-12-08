// @vitest-environment jsdom
// Produksi: daftar Finder/Explorer di jendela chrome (tampilan Tabel); Klasik/Kartu tetap markup lama.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ProductionTab from '@/components/tabs/ProductionTab';
import { setupKit, click, sec, rowTexts, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const b = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, date: '2026-12-01', materialsUsed: [{ materialId: 'm1', materialName: 'Tepung', unit: 'kg', qty: 1, costPerUnit: 1, cost: 1 }],
  materialCost: 1, otherCost: 0, totalCost: 1000, costPerPcs: 100, outputs: [{ productId: id, productName: name, yieldQty: 10, costPerPcs: 100 }],
  totalYieldQty: 10, warehouseId: 'w1', warehouseName: 'Gudang', ...extra,
});
const BATCHES = [
  b('b1', 'Keripik Alfa'),
  b('b2', 'Keripik Beta', { mixed: true }),
  b('b3', 'Keripik Gamma', { closed: true }),
  b('b4', 'Keripik Delta', { warehouseId: undefined, warehouseName: undefined, outputs: undefined, productName: 'Keripik Delta', yieldQty: 10 }),
];
let kit: Kit;
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  kit = setupKit({ '/api/production': { batches: BATCHES }, '/api/materials': { materials: [] }, '/api/warehouses': { warehouses: [] }, '/api/history': { entries: [] } });
});
afterEach(() => kit.cleanup());
const tab = <ProductionTab creds="x" products={[]} />;
const L = { label: 'Produksi' };
const table = () => document.querySelector('[role="table"][aria-label="Daftar produksi"]');
const rowOf = (name: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(name))!;
const selectAll = () => document.querySelector<HTMLButtonElement>('[aria-label="Pilih semua di halaman ini"]')!;
const calls = (method: string) => vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === method);
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });
// Tombol konfirmasi ada di modal Confirm (DOM lebih awal dari bar aksi massal), jadi ambil yang pertama.
const confirmDelete = () => click([...document.querySelectorAll('button')].find(x => /^hapus$/i.test(x.textContent?.trim() ?? ''))!);

describe('Produksi: daftar Finder/Explorer', () => {
  it('role=table, header kolom, satu baris per batch', async () => {
    await kit.show(tab, L);
    expect([...table()!.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['Pilih', 'No', 'Produk', 'Status', 'Hasil', 'Biaya', 'Aksi']);
    expect(rowTexts()).toHaveLength(4);
    expect(rowTexts()[0]).toContain('Keripik Alfa');
    expect(rowTexts()[0]).toContain('+10 pcs');
  });
  it('status: label penuh bagi Tercampur Produksi Lain (title), batch tanpa gudang tanpa lencana', async () => {
    await kit.show(tab, L);
    const badge = rowOf('Beta').querySelector('.badge')!;
    expect(badge.textContent).toBe('Tercampur Produksi Lain');
    expect(badge.getAttribute('title')).toBe('Tercampur Produksi Lain');
    expect(badge.className).toContain('truncate');
    expect(rowOf('Delta').querySelector('.badge')).toBeNull();
    expect(rowOf('Delta').textContent).toContain('Data lama');
    expect(rowOf('Gamma').textContent).toContain('Stok sudah habis');
  });
  it('baris closed: tanpa checkbox dan tanpa Edit/Hapus; batch aktif punya semuanya', async () => {
    await kit.show(tab, L);
    const g = rowOf('Gamma');
    expect(g.querySelector('[aria-label^="Pilih "]')).toBeNull();
    expect(g.querySelector('[aria-label="Edit"]')).toBeNull();
    expect(g.querySelector('[aria-label="Hapus"]')).toBeNull();
    expect(g.querySelector('[aria-label="Lihat detail"]')).not.toBeNull();
    const a = rowOf('Alfa');
    for (const l of ['Pilih batch Keripik Alfa', 'Edit', 'Hapus', 'Lihat detail', 'Riwayat perubahan']) expect(a.querySelector(`[aria-label="${l}"]`)).not.toBeNull();
  });
  it('Lihat detail dan Riwayat membuka .fl-detail', async () => {
    await kit.show(tab, L);
    expect(document.querySelector('.fl-detail')).toBeNull();
    await click(rowOf('Alfa').querySelector('[aria-label="Lihat detail"]')!);
    expect(document.querySelector('.fl-detail')!.textContent).toContain('Bahan Baku Dipakai');
    await click(rowOf('Alfa').querySelector('[aria-label="Riwayat perubahan"]')!);
    expect(document.querySelectorAll('.fl-detail').length).toBe(1);
    await click(rowOf('Alfa').querySelector('[aria-label="Lihat detail"]')!);
    expect(document.querySelector('.fl-detail')).not.toBeNull();   // riwayat masih terbuka
  });
  it('pilih semua hanya batch !closed; hapus massal = seleksi ∩ terfilter', async () => {
    await kit.show(tab, L);
    await click(selectAll());
    expect(document.body.textContent).toContain('3 dipilih');
    await click(sec('mixed'));
    expect(document.body.textContent).not.toContain('dipilih');
    await click(selectAll());
    expect(document.body.textContent).toContain('1 dipilih');
    const bar = [...document.querySelectorAll('button')].find(x => /^hapus$/i.test(x.textContent?.trim() ?? ''))!;
    await click(bar); await confirmDelete(); await settle();
    expect(calls('DELETE').map(c => String(c[0]))).toEqual(['/api/production/b2']);
  });
  it('hapus per baris mengirim DELETE untuk batch itu saja', async () => {
    await kit.show(tab, L);
    await click(rowOf('Alfa').querySelector('[aria-label="Hapus"]')!);
    await confirmDelete(); await settle();
    expect(calls('DELETE').map(c => String(c[0]))).toEqual(['/api/production/b1']);
  });
  it('Klasik (tanpa chrome): tanpa .fl-list dan tanpa label pilih semua', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Keripik Alfa');
    expect(document.querySelector('[aria-label="Pilih semua di halaman ini"]')).toBeNull();
  });
  it('tampilan Kartu: tanpa .fl-list', async () => {
    localStorage.setItem('viewMode:production', 'card');
    await kit.show(tab, L);
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Keripik Beta');
  });
  it('a11y: aria-rowcount, checkbox berlabel unik, kolom aksi punya label sr-only', async () => {
    await kit.show(tab, L);
    expect(table()!.getAttribute('aria-rowcount')).toBe('5');
    const labels = [...table()!.querySelectorAll('.fl-row [aria-label^="Pilih "]')].map(x => x.getAttribute('aria-label'));
    expect(new Set(labels).size).toBe(3);
    const heads = [...table()!.querySelectorAll('[role="columnheader"]')];
    expect(heads[heads.length - 1].querySelector('.dsk-sr')!.textContent).toBe('Aksi');
  });
  it('lebar sempit: kolom tak disembunyikan di JS; sel hideBelow lg memakai kelas fl-hide-lg', async () => {
    await kit.show(tab, { ...L, width: 420 });
    const hidden = [...rowOf('Alfa').querySelectorAll('[role="cell"]')].filter(c => c.className.includes('fl-hide-'));
    expect(hidden.every(c => c.className.includes('fl-hide-lg'))).toBe(true);
    for (const x of ['Keripik Alfa', 'Stok Tersedia', '+10 pcs']) expect(rowOf('Alfa').textContent).toContain(x);
  });
});

describe('anggaran lebar kolom Produksi', () => {
  const src = readFileSync(join(__dirname, 'ProductionTab.tsx'), 'utf8');
  const body = src.slice(src.indexOf('const productionColumns'), src.indexOf('// Muatan awal'));
  const cols = body.split('\n').flatMap(line => {
    const m = line.match(/\{ key: '(\w+)'[^\n]*?width: '(?:minmax\()?(\d+)px/);
    return m ? [{ key: m[1], min: Number(m[2]), hide: /hideBelow: 'lg'/.test(line) ? 'lg' : undefined }] : [];
  });
  const need = (list: typeof cols) => list.reduce((s, c) => s + c.min, 0) + 8 * (list.length - 1) + 20;
  it('terdeteksi 7 kolom; md/lg <=560 dan penuh <=761', () => {
    expect(cols.map(c => c.key)).toEqual(['sel', 'no', 'product', 'status', 'yield', 'cost', 'actions']);
    const noHide = cols.filter(c => !c.hide);
    expect(need(noHide)).toBe(534);
    expect(need(noHide)).toBeLessThanOrEqual(560);
    expect(need(cols)).toBe(712);
    expect(need(cols)).toBeLessThanOrEqual(761);
  });
});
