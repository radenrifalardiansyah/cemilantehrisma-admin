// @vitest-environment jsdom
// Pelanggan: filter sidebar jendela (Jenis/Kota/Baru), seleksi ∩ terfilter, detail ditutup saat tersaring. Tab NYATA di WindowFrame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import CustomersTab from '@/components/tabs/CustomersTab';
import { setupKit, click, sec, secLabel, rowTexts, typeInto, pickSelect, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const nowSec = Math.floor(Date.now() / 1000);
const oldSec = Math.floor(new Date(2020, 0, 15, 12).getTime() / 1000);
const cu = (id: string, name: string, p: Record<string, unknown> = {}) => ({ id, name, phone: '0812', code: `PLG${id}`, ...p });
const CUSTOMERS = [
  cu('1', 'Andi', { city: 'Bandung', createdAt: { seconds: nowSec } }),
  cu('2', 'Budi', { type: 'personal', city: 'bandung ', createdAt: { seconds: oldSec } }),
  cu('3', 'CV Maju', { type: 'company', city: 'Jakarta', createdAt: { seconds: oldSec } }),
  cu('4', 'Dedi', { type: 'company' }),
];
let kit: Kit;
beforeEach(() => { kit = setupKit({ '/api/customers': { customers: CUSTOMERS } }); });
afterEach(() => kit.cleanup());
const tab = <CustomersTab creds="x" />;
const L = { label: 'Pelanggan' };
const headerType = () => document.querySelector('input[placeholder="Cari jenis…"]');

describe('Pelanggan: sidebar jendela', () => {
  it('berisi Jenis/Kota/Baru dengan jumlah benar (type kosong = personal; kota digabung tanpa beda huruf; Tanpa kota)', async () => {
    await kit.show(tab, L);
    const nav = document.querySelector('nav[aria-label="Filter Pelanggan"]')!;
    expect([...nav.querySelectorAll('.dsk-sb-h')].map(h => h.textContent)).toEqual(['Jenis', 'Kota', 'Baru']);
    expect(secLabel('all')).toBe('Semua pelanggan, 4');
    expect(secLabel('type:personal')).toBe('Personal, 2');
    expect(secLabel('type:company')).toBe('Perusahaan, 2');
    expect(secLabel('city:bandung')).toBe('Bandung, 2');
    expect(secLabel('city:jakarta')).toBe('Jakarta, 1');
    expect(secLabel('city:')).toBe('Tanpa kota, 1');
    expect(secLabel('new:month')).toBe('Baru bulan ini, 1');
    // urut jumlah menurun: Bandung sebelum Jakarta
    const ids = [...nav.querySelectorAll('[data-sec]')].map(b => b.getAttribute('data-sec'));
    expect(ids.indexOf('city:bandung')).toBeLessThan(ids.indexOf('city:jakarta'));
  });

  it('klik Jenis/Kota/Baru memfilter; hanya satu filter aktif; chip dan judul ikut', async () => {
    await kit.show(tab, L);
    await click(sec('type:company'));
    expect(rowTexts()).toHaveLength(2);
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Pelanggan / Perusahaan');
    await click(sec('city:bandung'));
    expect(rowTexts().join('|')).toContain('Andi');
    expect(rowTexts()).toHaveLength(2);
    expect(sec('type:company').getAttribute('aria-current')).toBeNull();
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Bandung');
    await click(sec('new:month'));
    expect(rowTexts()).toHaveLength(1);
    expect(rowTexts()[0]).toContain('Andi');
    await click(sec('city:'));
    expect(rowTexts()).toHaveLength(1);
    expect(rowTexts()[0]).toContain('Dedi');
    await click(document.querySelector('.dsk-chip button')!);
    expect(rowTexts()).toHaveLength(4);
  });

  it('filter Jenis di header disembunyikan saat sidebar tampil', async () => {
    await kit.show(tab, L);
    expect(headerType()).toBeNull();
    expect(document.body.textContent).not.toContain('Semua Jenis');
  });

  it('seleksi dibersihkan saat filter/pencarian berubah; detail yang terbuka ditutup bila tersaring keluar', async () => {
    await kit.show(tab, L);
    await click(document.querySelector('.fl-row button')!);
    expect(document.body.textContent).toContain('1 dipilih');
    await click(sec('type:company'));
    expect(document.body.textContent).not.toContain('1 dipilih');
    await click(document.querySelector('.fl-row button')!);
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari kode"]')!, 'Dedi');
    expect(document.body.textContent).not.toContain('1 dipilih');
    // buka detail Dedi lalu saring keluar
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari kode"]')!, '');
    await click(sec('all'));
    const row = [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes('Dedi'))!;
    await click(row.querySelector('button[aria-label="Lihat detail"]')!);
    expect(document.querySelector('.fl-detail')).not.toBeNull();
    await click(sec('type:personal'));
    await click(sec('all'));
    expect(document.querySelector('.fl-detail')).toBeNull();
  });

  it('hapus massal hanya mengirim id seleksi ∩ terfilter', async () => {
    await kit.show(tab, L);
    await click(document.querySelector('.fl-row button')!);
    const bar = [...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? '') && !b.closest('.fl-row'))!;
    await click(bar);
    const confirmBtn = [...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '') && !b.closest('.fl-row')).pop()!;
    await click(confirmBtn);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const call = vi.mocked(fetch).mock.calls.find(c => String(c[0]).endsWith('/api/customers/bulk-delete'))!;
    expect(call).toBeTruthy();
    expect(JSON.parse((call[1] as RequestInit).body as string).ids).toEqual(['1']);
  });

  it('Klasik: tanpa sidebar/chip; filter Jenis header tetap ada', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelector('.dsk-chip')).toBeNull();
    expect(document.querySelector('select[aria-label="Filter pelanggan"]')).toBeNull();
    expect(headerType() ?? document.body.textContent?.includes('Semua Jenis')).toBeTruthy();
    expect(document.body.textContent).toContain('Dedi');
  });

  it('sidebar tersembunyi (600px): Jenis header muncul lagi dan select filter sendiri berfungsi', async () => {
    await kit.show(tab, { ...L, width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    expect(document.body.textContent).toContain('Semua Jenis');
    await pickSelect(document.querySelector<HTMLSelectElement>('select[aria-label="Filter pelanggan"]')!, 'city:jakarta');
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Jakarta');
    expect(rowTexts()).toHaveLength(1);
  });
});
