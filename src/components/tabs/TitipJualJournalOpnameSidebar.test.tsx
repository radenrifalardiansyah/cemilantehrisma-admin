// @vitest-environment jsdom
// Titip Jual mode 'opname' (menu consign-opname) dan 'journal' (menu consign-journal, Dompet Lapak/Jurnal): filter di sidebar jendela.
// Kontrol lama di konten disembunyikan hanya saat sidebar tampil; Klasik/mobile/jendela sempit tidak berubah.
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act } from 'react';
import TitipJualTab, { type TitipJualMode } from '@/components/tabs/TitipJualTab';
import { SECTION_TAB_IDS } from '@/components/desktop/section-tabs';
import { setupKit, click, sec, rowTexts, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const stall = (id: string, name: string) => ({ id, code: `L-${id}`, name, address: '', warehouseId: '', note: '', isActive: true, invoicePrefix: 'X', usernames: [], balance: 150000, showOwnProducts: false, isStore: false, showInStorefront: true, logoUrl: '' });
const ts = { seconds: 1767225600 };
const adj = (id: string, kind: string, stallId: string, stallName: string) => ({ id, docNumber: id.toUpperCase(), kind, stallId, stallName, bearer: 'none', docDate: '2026-01-04', items: [{ productId: 'p1', productName: 'Keripik', unit: 'pcs', consignorName: 'Alfa', before: 5, after: 3, delta: -2, compensation: 0 }], totalDelta: -2, totalCompensation: 0, note: '', createdBy: 'admin' });
const entry = (id: string, kind: string, category: string, stallId: string, stallName: string) => ({ id, stallId, stallName, kind, amount: 1000, note: `cat-${id}`, category, createdBy: 'admin', createdAt: ts, balanceAfter: 1000 });

const ROUTES = {
  '/api/stalls': { stalls: [stall('s1', 'Lapak Satu'), stall('s2', 'Lapak Dua')] },
  '/api/consignors': { consignors: [] }, '/api/consign/products': { products: [], stallItems: [] },
  '/api/warehouses': { warehouses: [] }, '/api/master-banks': { banks: [] }, '/api/stalls/assignable-users': { users: [] }, '/api/categories': { categories: [] },
  '/api/consign/settlements': { payables: [], settlements: [] },
  '/api/consign/adjustments': { hasAny: true, adjustments: [adj('adj-1', 'damage', 's1', 'Lapak Satu'), adj('adj-2', 'opname', 's1', 'Lapak Satu'), adj('adj-3', 'damage', 's2', 'Lapak Dua')] },
  '/api/consign/wallet-journal': { summary: { openingBalance: 0, inflow: 1, outflow: 0, currentBalance: 1 }, entries: [
    entry('e1', 'manual', 'modal', 's1', 'Lapak Satu'), entry('e2', 'sale', '', 's1', 'Lapak Satu'), entry('e3', 'manual', 'operasional', 's2', 'Lapak Dua'),
  ] },
};

let kit: Kit;
beforeEach(() => { kit = setupKit(ROUTES); });
afterEach(() => kit.cleanup());

const ui = (mode: TitipJualMode) => <TitipJualTab creds="x" can={() => true} mode={mode} />;
const nav = (label: string) => document.querySelector(`nav[aria-label="${label}"]`);
const cur = (id: string) => sec(id).getAttribute('aria-current');
const urls = (path: string) => (fetch as unknown as Mock).mock.calls.map(c => String(c[0])).filter(u => u.split('?')[0] === path);
const docs = () => rowTexts().map(t => /ADJ-\d/.exec(t)?.[0]).join(',');
const notes = () => rowTexts().map(t => /cat-e\d/.exec(t)?.[0]).join(',');
const clearChip = () => document.querySelector<HTMLButtonElement>('button[aria-label="Hapus filter"]');
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 30)); });
const text = () => document.body.textContent ?? '';

describe('id tab terdaftar', () => {
  it('consign-journal dan consign-opname ada di SECTION_TAB_IDS', () => {
    expect(SECTION_TAB_IDS.has('consign-journal')).toBe(true);
    expect(SECTION_TAB_IDS.has('consign-opname')).toBe(true);
  });
});

describe('Opname Titipan: sidebar', () => {
  const L = { tab: 'consign-opname', label: 'Opname Titipan' };
  it('grup Jenis, Lapak, Periode; periode bulan ini aktif; filter toolbar lama dan pill periode tersembunyi', async () => {
    await kit.show(ui('opname'), L);
    const n = nav('Filter Opname Titipan')!;
    expect(n).not.toBeNull();
    for (const g of ['Jenis', 'Lapak', 'Periode']) expect(n.textContent).toContain(g);
    expect(cur('period:month')).toBe('true');
    expect(cur('kind:damage')).toBeNull();
    expect(docs()).toBe('ADJ-1,ADJ-2,ADJ-3');
    expect(text()).not.toContain('Semua jenis');
    expect(text()).not.toContain('Semua lapak');
    expect([...document.querySelectorAll('button')].filter(b => b.textContent?.trim() === 'Hari Ini' && !b.closest('nav'))).toHaveLength(0);
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Opname Titipan / Bulan Ini');
  });
  it('memilih Jenis dan Lapak mengubah daftar (digabung), klik lagi melepas, chip Hapus filter mengosongkan', async () => {
    await kit.show(ui('opname'), L);
    await click(sec('kind:damage'));
    expect(cur('kind:damage')).toBe('true');
    expect(docs()).toBe('ADJ-1,ADJ-3');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Opname Titipan / Rusak');
    await click(sec('stall:s2'));
    expect(docs()).toBe('ADJ-3');
    expect(clearChip()).not.toBeNull();
    await click(sec('stall:s2'));
    expect(docs()).toBe('ADJ-1,ADJ-3');
    await click(clearChip()!);
    expect(docs()).toBe('ADJ-1,ADJ-2,ADJ-3');
    expect(clearChip()).toBeNull();
  });
  it('memilih Periode memuat ulang dokumen dengan rentang baru', async () => {
    await kit.show(ui('opname'), L);
    await click(sec('period:year'));
    expect(cur('period:year')).toBe('true');
    expect(cur('period:month')).toBeNull();
    expect(urls('/api/consign/adjustments').at(-1)).toMatch(/from=\d{4}-01-01&to=\d{4}-12-31/);
    await click(sec('period:custom'));
    expect(text()).toContain('s/d');
  });
  it('mengganti filter mengosongkan seleksi', async () => {
    await kit.show(ui('opname'), L);
    await click(document.querySelector('[aria-label="Pilih semua di halaman ini"]')!);
    expect(text()).toContain('3 dipilih');
    await click(sec('kind:opname'));
    expect(text()).not.toContain('dipilih');
  });
  it('Klasik (tanpa chrome): filter dan pill periode lama tetap, tanpa sidebar', async () => {
    await kit.show(ui('opname'), { ...L, chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(text()).toContain('Semua jenis');
    expect(text()).toContain('Semua lapak');
    expect([...document.querySelectorAll('button')].filter(b => b.textContent?.trim() === 'Hari Ini')).toHaveLength(1);
    for (const d of ['ADJ-1', 'ADJ-2', 'ADJ-3']) expect(text()).toContain(d);
  });
  it('jendela sempit (sidebar tersembunyi): kontrol lama kembali', async () => {
    await kit.show(ui('opname'), { ...L, width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    expect(text()).toContain('Semua jenis');
    expect([...document.querySelectorAll('button')].filter(b => b.textContent?.trim() === 'Hari Ini')).toHaveLength(1);
  });
});

describe('Dompet Lapak / Jurnal: sidebar', () => {
  const L = { tab: 'consign-journal', label: 'Dompet Lapak' };
  it('ringkasan: sidebar berisi grup Dompet saja (Semua dompet aktif, tanpa filter jurnal)', async () => {
    await kit.show(ui('journal'), L);
    const n = nav('Filter Dompet Lapak')!;
    expect(n).not.toBeNull();
    expect(n.textContent).toContain('Dompet');
    expect(n.textContent).not.toContain('Kategori');
    expect(cur('overview')).toBe('true');
    expect(sec('stall:s1')).toBeTruthy();
    expect(urls('/api/consign/wallet-journal')).toHaveLength(0);
  });
  it('memilih lapak membuka jurnalnya; Jenis/Kategori/Periode muncul; kontrol toolbar lama tersembunyi', async () => {
    await kit.show(ui('journal'), L);
    await click(sec('stall:s1'));
    await settle();
    expect(urls('/api/consign/wallet-journal').at(-1)).toContain('stallId=s1');
    expect(cur('stall:s1')).toBe('true');
    expect(cur('period:month')).toBe('true');
    for (const g of ['Jenis', 'Kategori', 'Periode']) expect(nav('Filter Dompet Lapak')!.textContent).toContain(g);
    expect(text()).not.toContain('Semua jenis');
    expect(text()).not.toContain('Semua kategori');
    expect(text()).not.toContain('Semua lapak');   // FilterSelect lapak tersembunyi; judul header memakai nama lapak
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Dompet Lapak / Lapak Satu');
  });
  it('memilih Jenis/Kategori menyaring entri; chip Hapus filter; ganti lapak lewat sidebar memuat ulang dengan lapak baru dan menjaga filter', async () => {
    await kit.show(ui('journal'), L);
    await click(sec('stall:s1'));
    await settle();
    expect(notes()).toBe('cat-e1,cat-e2,cat-e3');   // mock tidak menyaring lapak; yang diuji adalah filter klien dan parameter
    await click(sec('kind:manual'));
    expect(notes()).toBe('cat-e1,cat-e3');
    await click(sec('cat:operasional'));
    expect(notes()).toBe('cat-e3');
    await click(clearChip()!);
    expect(notes()).toBe('cat-e1,cat-e2,cat-e3');
    await click(sec('kind:manual'));
    await click(sec('stall:s2'));
    await settle();
    expect(urls('/api/consign/wallet-journal').at(-1)).toContain('stallId=s2');
    expect(cur('kind:manual')).toBe('true');
    expect(cur('stall:s2')).toBe('true');
    expect(cur('stall:s1')).toBeNull();
  });
  it('Periode di sidebar memuat ulang jurnal; Jurnal semua lapak = stallId kosong; Semua dompet kembali ke ringkasan', async () => {
    await kit.show(ui('journal'), L);
    await click(sec('stall:s1'));
    await settle();
    await click(sec('period:year'));
    await settle();
    expect(urls('/api/consign/wallet-journal').at(-1)).toMatch(/from=\d{4}-01-01&to=\d{4}-12-31&stallId=s1/);
    await click(sec('stall:*'));
    await settle();
    expect(urls('/api/consign/wallet-journal').at(-1)).toMatch(/stallId=$/);
    expect(cur('stall:*')).toBe('true');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Dompet Lapak / Semua lapak');
    await click(sec('overview'));
    expect(cur('overview')).toBe('true');
    expect(document.querySelector('[data-sec="kind:manual"]')).toBeNull();
  });
  it('mengganti filter mengosongkan seleksi', async () => {
    await kit.show(ui('journal'), L);
    await click(sec('stall:s1'));
    await settle();
    await click(document.querySelector('[aria-label="Pilih semua di halaman ini"]')!);
    expect(text()).toContain('3 dipilih');
    await click(sec('kind:sale'));
    expect(text()).not.toContain('dipilih');
  });
  it('Klasik (tanpa chrome): tombol Lihat jurnal membuka jurnal dengan filter Lapak/Jenis/Kategori dan pill periode lama; kembali lalu buka lagi mereset filter', async () => {
    await kit.show(ui('journal'), { ...L, chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    await click(document.querySelector('[aria-label="Lihat jurnal kas"]')!);
    await settle();
    expect(urls('/api/consign/wallet-journal').at(-1)).toContain('stallId=s1');
    for (const t of ['Semua jenis', 'Semua kategori']) expect(text()).toContain(t);   // filter Lapak menampilkan lapak terpilih
    expect([...document.querySelectorAll('button')].filter(b => b.textContent?.trim() === 'Tahun Ini')).toHaveLength(1);
    await click([...document.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Tahun Ini')!);
    await settle();
    expect(urls('/api/consign/wallet-journal').at(-1)).toMatch(/from=\d{4}-01-01/);
    await click([...document.querySelectorAll('button')].find(b => /Semua Dompet/.test(b.textContent ?? ''))!);
    await click(document.querySelector('[aria-label="Lihat jurnal kas"]')!);
    await settle();
    expect(urls('/api/consign/wallet-journal').at(-1)).not.toMatch(/from=\d{4}-01-01/);
  });
  it('jendela sempit (sidebar tersembunyi): filter jurnal lama tampil', async () => {
    await kit.show(ui('journal'), { ...L, width: 600 });
    await click(document.querySelector('[aria-label="Lihat jurnal kas"]')!);
    await settle();
    expect(document.querySelector('nav')).toBeNull();
    for (const t of ['Semua jenis', 'Semua kategori']) expect(text()).toContain(t);   // filter Lapak menampilkan lapak terpilih
  });
});
