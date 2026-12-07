// @vitest-environment jsdom
// Rekap Harian Mitra: filter status di sidebar jendela di atas state yang sama dengan filter header; seleksi ∩ terfilter. Tab NYATA di WindowFrame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MitraDailyReportTab from '@/components/tabs/MitraDailyReportTab';
import { setupKit, click, sec, secLabel, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const sc = (id: string, name: string, isActive: boolean) => ({
  locationId: id, locationName: name, code: id.toUpperCase(), contactName: '', contactPhone: '', isActive, days: [], products: [],
  totals: { kirim: 0, nilaiKirim: 0, jual: 0, nilaiJual: 0, retur: 0, reject: 0, selisih: 0, transferMasuk: 0, transferKeluar: 0 },
  realisasiPct: null, stokAwalPeriode: 0, stokAkhirPeriode: 0, currentStock: 0, currentStockValue: 0,
});
const SECTIONS = [sc('m1', 'Alpha', true), sc('m2', 'Beta', true), sc('m3', 'Gamma', true), sc('m4', 'Delta', false)];
const ROUTES = { '/api/consignment/daily-report': { sections: SECTIONS } };
let kit: Kit;
beforeEach(() => { kit = setupKit(ROUTES); });
afterEach(() => kit.cleanup());
const tab = <MitraDailyReportTab creds="x" />;
const L = { label: 'Rekap Harian Mitra' };
const chip = () => document.querySelector('.dsk-chip')?.textContent ?? '';
const boxes = () => [...document.querySelectorAll('button')].filter(b => b.className.includes('w-[18px]'));   // [0] = pilih semua
const headerStatus = (text: string) => [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === text && !b.closest('nav') && !b.closest('[data-popover-layer]'));
const has = (name: string) => (document.body.textContent ?? '').includes(name);

describe('Rekap Harian Mitra: sidebar jendela', () => {
  it('Semua/Aktif/Nonaktif dengan jumlah dari daftar mitra termuat', async () => {
    await kit.show(tab, L);
    expect(secLabel('semua')).toBe('Semua mitra, 4');
    expect(secLabel('aktif')).toBe('Mitra aktif, 3');
    expect(secLabel('nonaktif')).toBe('Mitra nonaktif, 1');
    expect(headerStatus('Semua Status')).toBeUndefined();               // filter header disembunyikan
  });
  it('klik memfilter; chip, judul, status; hapus lewat chip', async () => {
    await kit.show(tab, L);
    await click(sec('nonaktif'));
    expect(has('Delta')).toBe(true);
    expect(has('Alpha')).toBe(false);
    expect(chip()).toContain('Filter: Mitra Nonaktif');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Rekap Harian Mitra / Mitra Nonaktif');
    expect(document.querySelector('.dsk-status')!.textContent).toContain('1 dari 4 mitra');
    await click(document.querySelector('.dsk-chip button')!);
    expect(has('Alpha')).toBe(true);
    expect(document.querySelector('.dsk-chip')).toBeNull();
  });
  it('seleksi dibersihkan saat filter/pencarian berubah; pilih semua hanya baris terfilter', async () => {
    await kit.show(tab, L);
    await click(boxes()[1]);
    expect(has('1 dipilih')).toBe(true);
    await click(sec('aktif'));
    expect(has('dipilih')).toBe(false);
    await click(boxes()[0]);
    expect(document.querySelector('.dsk-status')!.textContent).toContain('3 dari 4 mitra · 3 dipilih');   // bukan 4
    await click(sec('nonaktif'));
    expect(has('dipilih')).toBe(false);
    await click(boxes()[0]);
    expect(document.querySelector('.dsk-status')!.textContent).toContain('1 dari 4 mitra · 1 dipilih');
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama mitra"]')!, 'zzz');
    expect(has('dipilih')).toBe(false);
  });
  it('Klasik: tanpa sidebar/chip; FilterSelect lama utuh dan berfungsi', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelector('.dsk-chip')).toBeNull();
    await click(headerStatus('Semua Status')!);
    await click([...document.querySelectorAll<HTMLElement>('[data-popover-layer] button')].find(b => b.textContent?.trim() === 'Mitra Nonaktif')!);
    expect(has('Delta')).toBe(true);
    expect(has('Alpha')).toBe(false);
  });
  it('sidebar tersembunyi (600px): FilterSelect muncul lagi dan memunculkan chip', async () => {
    await kit.show(tab, { ...L, width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    await click(headerStatus('Semua Status')!);
    await click([...document.querySelectorAll<HTMLElement>('[data-popover-layer] button')].find(b => b.textContent?.trim() === 'Mitra Aktif')!);
    expect(has('Delta')).toBe(false);
    expect(chip()).toContain('Filter: Mitra Aktif');
  });
  it('laporan gagal dimuat: tanpa angka', async () => {
    kit.cleanup();
    kit = setupKit({ '/api/consignment/daily-report': { __status: 500 } });
    await kit.show(tab, L);
    expect(secLabel('semua')).toBe('Semua mitra');
    expect(secLabel('aktif')).toBe('Mitra aktif');
  });
  it('tidak ada fetch tambahan dibanding Klasik', async () => {
    const count = () => vi.mocked(fetch).mock.calls.map(c => String(c[0]).split('?')[0]).sort().join(',');
    await kit.show(tab, L);
    const inChrome = count();
    kit.cleanup();
    kit = setupKit(ROUTES);
    await kit.show(tab, { ...L, chrome: false });
    expect(inChrome).toBe(count());
  });
});
