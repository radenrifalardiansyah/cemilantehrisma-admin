// @vitest-environment jsdom
// Reseller: filter Status/Jenis di sidebar jendela (daftar tidak dikonversi ke FinderList). Tab NYATA di WindowFrame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import ResellersTab from '@/components/tabs/ResellersTab';
import { setupKit, click, sec, secLabel, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const rs = (id: string, name: string, status: string, extra: Record<string, unknown> = {}) => ({ id, name, phone: '0812', status, ...extra });
const RESELLERS = [
  rs('r1', 'Reseller Alfa', 'pending'),
  rs('r2', 'Reseller Beta', 'approved', { type: 'company' }),
  rs('r3', 'Reseller Gamma', 'approved', { type: 'personal' }),
  rs('r4', 'Reseller Delta', 'rejected', { type: 'company' }),
];
let kit: Kit;
beforeEach(() => { kit = setupKit({ '/api/resellers': { resellers: RESELLERS }, '/api/customers': { customers: [] }, '/api/master-banks': { banks: [] } }); });
afterEach(() => kit.cleanup());
const tab = <ResellersTab creds="x" />;
const L = { label: 'Reseller' };
const text = () => document.body.textContent ?? '';
const shown = () => ['Alfa', 'Beta', 'Gamma', 'Delta'].filter(n => text().includes(`Reseller ${n}`));
const headerStatus = () => text().includes('Semua Status');

describe('Reseller: sidebar jendela', () => {
  it('berisi Status dan Jenis dengan jumlah dari data (type kosong = personal)', async () => {
    await kit.show(tab, L);
    const nav = document.querySelector('nav[aria-label="Filter Reseller"]')!;
    expect([...nav.querySelectorAll('.dsk-sb-h')].map(h => h.textContent)).toEqual(['Status', 'Jenis']);
    expect(secLabel('all')).toBe('Semua reseller, 4');
    expect(secLabel('status:pending')).toBe('Menunggu, 1');
    expect(secLabel('status:approved')).toBe('Disetujui, 2');
    expect(secLabel('status:rejected')).toBe('Ditolak, 1');
    expect(secLabel('type:personal')).toBe('Personal, 2');
    expect(secLabel('type:company')).toBe('Perusahaan, 2');
  });
  it('klik memfilter; satu filter aktif; chip dan judul; x menghapus', async () => {
    await kit.show(tab, L);
    await click(sec('status:approved'));
    expect(shown()).toEqual(['Beta', 'Gamma']);
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Disetujui');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Reseller / Disetujui');
    await click(sec('type:company'));
    expect(shown()).toEqual(['Beta', 'Delta']);
    expect(sec('status:approved').getAttribute('aria-current')).toBeNull();
    expect(document.querySelector('.dsk-status')!.textContent).toContain('2 dari 4 reseller');
    await click(document.querySelector('.dsk-chip button')!);
    expect(shown()).toHaveLength(4);
    expect(document.querySelector('.dsk-chip')).toBeNull();
  });
  it('filter Status/Jenis di header disembunyikan saat sidebar tampil', async () => {
    await kit.show(tab, L);
    expect(headerStatus()).toBe(false);
    expect(text()).not.toContain('Semua Jenis');
  });
  it('seleksi dibersihkan saat filter berubah', async () => {
    await kit.show(tab, L);
    const checkbox = () => document.querySelector<HTMLElement>('.fl-row [aria-label^="Pilih reseller "]') ?? [...document.querySelectorAll<HTMLButtonElement>('button')].find(b => b.className.includes('w-[18px]') && b.closest('.card') && !b.closest('.card')!.textContent?.includes('di halaman ini'));
    expect(checkbox()).toBeTruthy();
    await click(checkbox()!);
    expect(text()).toContain('1 dipilih');
    await click(sec('status:rejected'));
    expect(text()).not.toContain('1 dipilih');
    await click(checkbox()!);
    expect(text()).toContain('1 dipilih');
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama"]')!, 'Delta');
    expect(text()).not.toContain('1 dipilih');
  });
  it('Klasik: tanpa sidebar/chip; filter header tetap ada dan daftar penuh', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelector('.dsk-chip')).toBeNull();
    expect(headerStatus()).toBe(true);
    expect(shown()).toHaveLength(4);
  });
  it('sidebar tersembunyi (600px): filter header muncul lagi dan chip tampil bila aktif', async () => {
    await kit.show(tab, { ...L, width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    expect(headerStatus()).toBe(true);
    expect(text()).toContain('Semua Jenis');
    await act(async () => {});
    expect(shown()).toHaveLength(4);
  });
});
