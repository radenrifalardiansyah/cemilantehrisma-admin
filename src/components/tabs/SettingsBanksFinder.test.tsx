// @vitest-environment jsdom
// Pengaturan > Sinkronisasi Data (master bank): daftar Finder/Explorer + seleksi hanya atas baris terfilter.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsTab from '@/components/tabs/SettingsTab';
import { setupKit, click, sec, rowTexts, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const BANKS = [
  { id: '1', code: 'bca', name: 'BCA', bankCode: '014', ewallet: false },
  { id: '2', code: 'bri', name: 'BRI', bankCode: '002', ewallet: false },
  { id: '3', code: 'dana', name: 'DANA', bankCode: '', ewallet: true },
];
let kit: Kit;
const bulkBodies: unknown[] = [];
beforeEach(() => {
  bulkBodies.length = 0;
  kit = setupKit({ '/api/master-banks': { banks: BANKS }, '/api/settings': { settings: {} }, '/api/warehouses': { warehouses: [] } });
  const base = vi.mocked(fetch).getMockImplementation()!;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).includes('/api/master-banks/bulk-delete')) { bulkBodies.push(JSON.parse(String(init?.body))); return { ok: true, json: async () => ({ deleted: 1 }) }; }
    return base(url, init as never);
  }));
});
afterEach(() => kit.cleanup());
beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }); });
const L = { label: 'Pengaturan' };
const table = () => document.querySelector('[role="table"][aria-label="Daftar bank"]');
const open = async (opts: { chrome?: boolean; width?: number } = {}) => {
  await kit.show(<SettingsTab creds="x" />, { ...L, ...opts });
  await click(opts.chrome === false ? [...document.querySelectorAll('button.tab-chip')].find(b => b.textContent?.includes('Sinkronisasi Data'))! : sec('sync'));
};
const rowChecks = () => [...document.querySelectorAll<HTMLElement>('.fl-row [aria-label^="Pilih bank"]')];
const search = () => document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama atau kode bank"]')!;

describe('Pengaturan: master bank (Finder)', () => {
  it('role=table, header kolom, satu baris per bank', async () => {
    await open();
    expect([...table()!.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['Pilih', 'Bank', 'Jenis', 'Kode', 'Aksi']);
    expect(rowTexts()).toHaveLength(3);
    expect(rowTexts()[2]).toContain('E-Wallet');
  });
  it('Klasik (tanpa chrome): tanpa .fl-list, daftar lama tetap tampil', async () => {
    await open({ chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('BCA');
  });
  it('tampilan Kartu: tanpa .fl-list', async () => {
    localStorage.setItem('viewMode:master-banks', 'card');
    await open();
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('DANA');
  });
  it('hapus massal hanya mengirim bank terfilter; pencarian mengosongkan seleksi', async () => {
    await open();
    await click(rowChecks()[0]); await click(rowChecks()[1]);
    expect(document.body.textContent).toContain('2 dipilih');
    await typeInto(search(), 'BCA');
    expect(document.body.textContent).not.toContain('2 dipilih');
    expect(rowTexts()).toHaveLength(1);
    await click(rowChecks()[0]);
    const del = [...document.querySelectorAll('.bulk-action-bar button')].find(b => b.textContent?.includes('Hapus'))!;
    await click(del);
    // Konfirmasi
    const ok = [...document.querySelectorAll('button')].find(b => /^(Hapus|Ya|OK)/i.test(b.textContent?.trim() ?? '') && !b.closest('.bulk-action-bar') && !b.closest('.fl-row'));
    if (ok) await click(ok);
    expect(bulkBodies).toEqual([{ codes: ['bca'] }]);
  });
  it('seleksi dikosongkan saat pindah grup', async () => {
    await open();
    await click(rowChecks()[0]);
    expect(document.body.textContent).toContain('1 dipilih');
    await click(sec('store'));
    await click(sec('sync'));
    expect(document.body.textContent).not.toContain('1 dipilih');
  });
});
