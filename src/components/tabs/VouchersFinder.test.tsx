// @vitest-environment jsdom
// Pengaturan > Voucher: daftar Finder/Explorer (tanpa sidebar/hapus massal), filter status, Hapus dikunci bila sudah dipakai.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsTab from '@/components/tabs/SettingsTab';
import { setupKit, click, sec, rowTexts, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const V = (o: Partial<Record<string, unknown>>) => ({ code: 'X', description: '', type: 'percent', value: 10, minPurchase: 0, maxDiscount: 0, validFrom: '', validUntil: '', usageLimit: 0, perCustomerLimit: 0, usedCount: 0, isActive: true, ...o });
const VOUCHERS = [
  V({ code: 'HEMAT10', description: 'Promo Lebaran', maxDiscount: 20000, minPurchase: 50000, usedCount: 3, validFrom: '2020-01-01', validUntil: '2999-12-31' }),
  V({ code: 'MATI', isActive: false }),
  V({ code: 'LAMA', validUntil: '2000-01-01' }),
  V({ code: 'RP5K', type: 'nominal', value: 5000, usageLimit: 2, usedCount: 2 }),
];
let kit: Kit;
const deletes: string[] = [];
beforeEach(() => {
  deletes.length = 0;
  kit = setupKit({ '/api/vouchers': { vouchers: VOUCHERS }, '/api/settings': { settings: {} }, '/api/warehouses': { warehouses: [] } });
  const base = vi.mocked(fetch).getMockImplementation()!;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'DELETE') { deletes.push(String(url)); return { ok: true, json: async () => ({}) }; }
    return base(url, init as never);
  }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => kit.cleanup());
const open = async (opts: { chrome?: boolean; width?: number } = {}) => {
  await kit.show(<SettingsTab creds="x" />, { label: 'Pengaturan', ...opts });
  await click(opts.chrome === false ? [...document.querySelectorAll('button.tab-chip')].find(b => b.textContent?.includes('Voucher'))! : sec('vouchers'));
};
const table = () => document.querySelector('[role="table"][aria-label="Daftar voucher"]');
const chip = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('[aria-label="Filter status voucher"] button')].find(b => b.textContent === name)!;

describe('Pengaturan: voucher (Finder)', () => {
  it('role=table, header kolom, satu baris per voucher, tanpa kolom pilih/hapus massal', async () => {
    await open();
    expect([...table()!.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['Kode', 'Diskon', 'Status', 'Dipakai', 'Berlaku', 'Aksi']);
    expect(rowTexts()).toHaveLength(4);
    expect(rowTexts()[0]).toContain('Promo Lebaran');
    expect(rowTexts()[0]).toContain('maks');
    expect(document.querySelector('.bulk-action-bar')).toBeNull();
    expect(table()!.querySelector('input[type="checkbox"]')).toBeNull();
  });
  it('badge status mengikuti status(v)', async () => {
    await open();
    const t = rowTexts();
    expect(t[0]).toContain('Aktif'); expect(t[1]).toContain('Nonaktif'); expect(t[2]).toContain('Kedaluwarsa'); expect(t[3]).toContain('Kuota habis');
  });
  it('chip filter status menyaring baris', async () => {
    await open();
    await click(chip('Nonaktif'));
    expect(rowTexts()).toHaveLength(1);
    await click(chip('Habis/Kedaluwarsa'));
    expect(rowTexts()).toHaveLength(2);
    await click(chip('Aktif'));
    expect(rowTexts()).toHaveLength(1);
    await click(chip('Semua'));
    expect(rowTexts()).toHaveLength(4);
  });
  it('Hapus dikunci untuk voucher yang sudah dipakai; yang belum dipakai tetap bisa dihapus', async () => {
    await open();
    const del = (code: string) => document.querySelector<HTMLButtonElement>(`[aria-label^="Hapus voucher ${code}"]`)!;
    expect(del('HEMAT10').disabled).toBe(true);
    expect(del('RP5K').disabled).toBe(true);
    expect(del('MATI').disabled).toBe(false);
    await click(del('HEMAT10'));
    expect(deletes).toEqual([]);
  });
  it('Klasik (tanpa chrome): tanpa .fl-list dan tanpa chip filter; Hapus tetap aktif untuk semua', async () => {
    await open({ chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(chip('Semua')).toBeUndefined();
    expect(document.body.textContent).toContain('HEMAT10');
    expect(document.querySelector<HTMLButtonElement>('[aria-label="Hapus"]')!.disabled).toBe(false);
  });
  it('tampilan Kartu: tanpa .fl-list', async () => {
    localStorage.setItem('viewMode:vouchers', 'card');
    await open();
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('RP5K');
  });
});
