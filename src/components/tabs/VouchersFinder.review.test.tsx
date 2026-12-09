// @vitest-environment jsdom
// Review Aisha: Voucher di dalam Pengaturan. VouchersPanel TIDAK boleh mendaftar sections (slot tunggal milik SettingsTab) dan ViewToggle tidak boleh merusak sub-menu Pengaturan.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsTab from '@/components/tabs/SettingsTab';
import { setupKit, click, sec, rowTexts, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const V = (o: Partial<Record<string, unknown>>) => ({ code: 'X', description: '', type: 'percent', value: 10, minPurchase: 0, maxDiscount: 0, validFrom: '', validUntil: '', usageLimit: 0, perCustomerLimit: 0, usedCount: 0, isActive: true, ...o });
const VOUCHERS = [
  V({ code: 'HEMAT10', usedCount: 3 }),
  V({ code: 'MATI', isActive: false }),
  V({ code: 'LAMA', validUntil: '2000-01-01' }),
  V({ code: 'HABIS', usageLimit: 2, usedCount: 2 }),
  V({ code: 'NANTI', validFrom: '2999-01-01' }),
  V({ code: 'BAWAAN' }),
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
const open = async () => { await kit.show(<SettingsTab creds="x" />, { label: 'Pengaturan' }); await click(sec('vouchers')); };
const nav = () => document.querySelector('nav[aria-label="Sub-menu Pengaturan"]');
const toggle = (name: 'Tabel' | 'Kartu') => document.querySelector<HTMLButtonElement>(`[aria-label="Tampilan daftar"] button[aria-label="Tampilan ${name.toLowerCase()}"]`)!;
const chip = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('[aria-label="Filter status voucher"] button')].find(b => b.textContent === name)!;

describe('Voucher: sidebar Pengaturan tidak tertimpa', () => {
  it('VouchersPanel tidak memanggil useWindowSections (slot tunggal dipegang SettingsTab)', () => {
    const src = readFileSync(join(__dirname, '..', 'VouchersPanel.tsx'), 'utf8');
    expect(src).not.toMatch(/useWindowSections/);
    expect(src).not.toMatch(/WindowSectionsContext/);
  });
  it('saat Voucher terbuka sidebar tetap "Sub-menu Pengaturan" dengan Voucher aktif; pindah Tabel/Kartu tidak mengubahnya', async () => {
    await open();
    expect(nav()).not.toBeNull();
    expect(sec('vouchers').getAttribute('aria-current')).toBe('true');
    expect(document.querySelector('.dsk-title')!.textContent).toContain('Voucher');
    await click(toggle('Kartu'));
    expect(nav()).not.toBeNull();
    expect(sec('vouchers').getAttribute('aria-current')).toBe('true');
    await click(toggle('Tabel'));
    expect(nav()).not.toBeNull();
    expect(sec('vouchers').getAttribute('aria-current')).toBe('true');
    expect(document.querySelectorAll('[data-sec]').length).toBeGreaterThan(3);
  });
  it('ViewToggle voucher dirender ke titlebar (satu saja) dan lepas saat pindah ke grup lain (Info Toko)', async () => {
    await open();
    expect(document.querySelectorAll('[aria-label="Tampilan daftar"]')).toHaveLength(1);
    expect(document.querySelector('.dsk-vt')).not.toBeNull();
    await click(sec('store'));
    expect(document.querySelector('[aria-label="Filter status voucher"]')).toBeNull();
    expect(document.querySelectorAll('[aria-label="Tampilan daftar"]')).toHaveLength(0);
  });
});

describe('Voucher: Finder vs Kartu dan Hapus', () => {
  it('mode Kartu memakai daftar lama (Hapus tetap aktif untuk voucher yang sudah dipakai, tanpa chip) dan kembali ke Tabel memulihkan Finder', async () => {
    await open();
    expect(document.querySelector<HTMLButtonElement>('[aria-label^="Hapus voucher HEMAT10"]')!.disabled).toBe(true);
    await click(toggle('Kartu'));
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(chip('Semua')).toBeUndefined();
    expect([...document.querySelectorAll<HTMLButtonElement>('[aria-label="Hapus"]')].every(b => !b.disabled)).toBe(true);
    expect(document.body.textContent).toContain('NANTI');
    await click(toggle('Tabel'));
    expect(document.querySelector('[role="table"][aria-label="Daftar voucher"]')).not.toBeNull();
  });
  it('filter tetap tersimpan setelah bolak-balik Tabel/Kartu (state panel tidak ter-reset) dan baris sesuai filter', async () => {
    await open();
    await click(chip('Nonaktif'));
    expect(rowTexts()).toHaveLength(1);
    await click(toggle('Kartu'));
    await click(toggle('Tabel'));
    expect(chip('Nonaktif').getAttribute('aria-pressed')).toBe('true');
    expect(rowTexts()).toHaveLength(1);
    expect(rowTexts()[0]).toContain('MATI');
  });
  it('Habis/Kedaluwarsa memuat kuota habis dan kedaluwarsa; "Belum mulai" punya chip sendiri dan hanya muncul di Semua dan chipnya', async () => {
    await open();
    expect(rowTexts().some(t => t.includes('NANTI') && t.includes('Belum mulai'))).toBe(true);
    await click(chip('Habis/Kedaluwarsa'));
    const t = rowTexts();
    expect(t).toHaveLength(2);
    expect(t.some(x => x.includes('LAMA'))).toBe(true);
    expect(t.some(x => x.includes('HABIS'))).toBe(true);
    for (const name of ['Aktif', 'Nonaktif', 'Habis/Kedaluwarsa']) {
      await click(chip(name));
      expect(rowTexts().some(x => x.includes('NANTI'))).toBe(false);
    }
    await click(chip('Belum mulai'));
    expect(chip('Belum mulai').getAttribute('aria-pressed')).toBe('true');
    expect(rowTexts()).toHaveLength(1);
    expect(rowTexts()[0]).toContain('NANTI');
    await click(chip('Aktif'));
    expect(rowTexts().some(x => x.includes('NANTI'))).toBe(false);
  });
  it('Hapus voucher belum dipakai di Finder: setelah konfirmasi memanggil DELETE untuk kodenya; yang sudah dipakai tidak mengirim apa pun', async () => {
    await open();
    await click(document.querySelector('[aria-label^="Hapus voucher HEMAT10"]')!);
    expect(deletes).toEqual([]);
    await click(document.querySelector('[aria-label^="Hapus voucher BAWAAN"]')!);
    const ya = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Hapus' && !b.getAttribute('aria-label'))!;
    expect(ya).toBeTruthy();
    await click(ya);
    expect(deletes).toEqual(['/api/vouchers/BAWAAN']);
  });
});
