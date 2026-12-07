// @vitest-environment jsdom
// Supplier: daftar Finder + filter sidebar jendela berbasis hutang NYATA (/api/material-purchases/payables). Tab NYATA di WindowFrame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import SuppliersTab from '@/components/tabs/SuppliersTab';
import { setupKit, click, sec, secLabel, rowTexts, typeInto, pickSelect, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const sp = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, name, code: `SUP${id}`, pic: 'Pak X', phone: '0812', address: 'Jl. A', note: '', ...extra });
const SUPPLIERS = [sp('s1', 'UD Tani'), sp('s2', 'CV Gula'), sp('s3', 'Toko Kemasan'), sp('s4', 'PT Susu')];
const grp = (supplierId: string | null, supplierName: string) => ({ key: supplierId ?? supplierName, supplierId, supplierName, totalDebt: 100, count: 1, nearestDue: null, overdueCount: 0, overdueAmount: 0, items: [] });
// s1 berutang lewat id; s3 berutang lewat pembelian tanpa supplierId (dicocokkan nama)
const PAYABLES = { summary: {}, suppliers: [grp('s1', 'UD Tani'), grp(null, ' toko kemasan ')] };
let kit: Kit;
beforeEach(() => { kit = setupKit({ '/api/suppliers': { suppliers: SUPPLIERS }, '/api/material-purchases/payables': PAYABLES }); });
afterEach(() => kit.cleanup());
const tab = <SuppliersTab creds="x" />;
const L = { label: 'Supplier' };

describe('Supplier: daftar Finder', () => {
  it('di jendela chrome: FinderList dengan kolom Nama/Kode/PIC/No. HP/Alamat/Bergabung', async () => {
    await kit.show(tab, L);
    expect(document.querySelector('.fl-list')).not.toBeNull();
    const heads = [...document.querySelectorAll('.fl-head [role=columnheader]')].map(h => h.textContent?.trim());
    for (const h of ['Nama', 'Kode', 'PIC', 'No. HP', 'Alamat', 'Bergabung']) expect(heads).toContain(h);
    expect(rowTexts()).toHaveLength(4);
  });
  it('detail dibuka dari tombol detail', async () => {
    await kit.show(tab, L);
    await click(document.querySelector('.fl-row button[aria-label="Lihat detail"]')!);
    expect(document.querySelector('.fl-detail')!.textContent).toContain('Kode Supplier');
  });
  it('Klasik: tidak ada FinderList (markup lama)', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('UD Tani');
  });
});

describe('Supplier: sidebar jendela', () => {
  it('Semua/Punya hutang/Lunas dengan jumlah dari data hutang (cocok lewat id dan nama)', async () => {
    await kit.show(tab, L);
    expect(secLabel('all')).toBe('Semua supplier, 4');
    expect(secLabel('debt:ada')).toBe('Punya hutang, 2');
    expect(secLabel('debt:lunas')).toBe('Lunas / tanpa hutang, 2');
  });
  it('klik memfilter; chip, judul, status; seleksi dibersihkan; hapus massal ∩ terfilter', async () => {
    await kit.show(tab, L);
    await click(document.querySelector('.fl-row button')!);          // pilih UD Tani? (urut nama: CV Gula dulu)
    expect(document.body.textContent).toContain('1 dipilih');
    await click(sec('debt:ada'));
    expect(document.body.textContent).not.toContain('1 dipilih');
    expect(rowTexts().join('|')).toContain('UD Tani');
    expect(rowTexts().join('|')).toContain('Toko Kemasan');
    expect(rowTexts()).toHaveLength(2);
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Punya hutang');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Supplier / Punya hutang');
    expect(document.querySelector('.dsk-status')!.textContent).toContain('2 dari 4 supplier');
    await click(document.querySelector('.fl-row button')!);
    const bar = [...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? '') && !b.closest('.fl-row'))!;
    await click(bar);
    await click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '') && !b.closest('.fl-row')).pop()!);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const call = vi.mocked(fetch).mock.calls.find(c => String(c[0]).endsWith('/api/suppliers/bulk-delete'))!;
    expect(JSON.parse((call[1] as RequestInit).body as string).ids).toEqual(['s3']);   // Toko Kemasan urut sebelum UD Tani
    await click(sec('debt:lunas'));
    expect(rowTexts().join('|')).toContain('CV Gula');
    expect(rowTexts()).toHaveLength(2);
  });
  it('seleksi dibersihkan saat pencarian berubah', async () => {
    await kit.show(tab, L);
    await click(document.querySelector('.fl-row button')!);
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama"]')!, 'Gula');
    expect(document.body.textContent).not.toContain('1 dipilih');
  });
  it('detail yang terbuka ditutup bila tersaring keluar', async () => {
    await kit.show(tab, L);
    await click(document.querySelector('.fl-row button[aria-label="Lihat detail"]')!);   // CV Gula (tanpa hutang)
    expect(document.querySelector('.fl-detail')).not.toBeNull();
    await click(sec('debt:ada'));
    expect(document.querySelector('.fl-detail')).toBeNull();
    await click(sec('debt:lunas'));
    expect(document.querySelector('.fl-detail')).toBeNull();
  });
  it('Klasik: tanpa sidebar, chip, filter', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelector('.dsk-chip')).toBeNull();
    expect(document.querySelector('select[aria-label="Filter supplier"]')).toBeNull();
  });
  it('sidebar tersembunyi (600px): select sendiri muncul dan berfungsi', async () => {
    await kit.show(tab, { ...L, width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    await pickSelect(document.querySelector<HTMLSelectElement>('select[aria-label="Filter supplier"]')!, 'debt:lunas');
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Lunas / tanpa hutang');
    expect(rowTexts()).toHaveLength(2);
  });
  it('fetch hutang gagal: hanya "Semua", tanpa grup hutang, tanpa angka salah; daftar tetap penuh', async () => {
    kit.cleanup();
    kit = setupKit({ '/api/suppliers': { suppliers: SUPPLIERS }, '/api/material-purchases/payables': { __status: 403 } });
    await kit.show(tab, L);
    expect(secLabel('all')).toBe('Semua supplier, 4');
    expect(sec('debt:ada')).toBeNull();
    expect([...document.querySelectorAll('.dsk-sb-h')]).toHaveLength(0);
    expect(rowTexts()).toHaveLength(4);
  });
});
