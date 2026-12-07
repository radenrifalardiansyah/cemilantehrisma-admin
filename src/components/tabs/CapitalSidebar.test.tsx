// @vitest-environment jsdom
// Modal & Prive: filter Tipe/Sumber di sidebar jendela; aksi massal = seleksi ∩ terfilter. Tab NYATA di WindowFrame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import CapitalTab from '@/components/tabs/CapitalTab';
import { setupKit, click, sec, secLabel, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const en = (id: string, type: 'modal' | 'prive', amount: number, note: string, sourceId: string | null, extra: Record<string, unknown> = {}) =>
  ({ id, type, amount, date: '2026-01-10', note, walletId: null, sourceId, sourceName: sourceId, ...extra });
const ENTRIES = [
  en('e1', 'modal', 1100000, 'Catatan Satu', 's1'),
  en('e2', 'modal', 2200000, 'Catatan Dua', 's2'),
  en('e3', 'prive', 4400000, 'Catatan Tiga', 's1'),
  en('e4', 'prive', 8800000, 'Catatan Empat', null),
];
const src = (id: string | null, name: string) => ({ id, name, sortOrder: 0, modal: 0, prive: 0, remaining: 0, entryCount: 99 });
const SOURCES = [src('s1', 'Sumber A'), src('s2', 'Sumber B'), src(null, 'Tanpa sumber')];
let kit: Kit;
beforeEach(() => { kit = setupKit({ '/api/capital': { entries: ENTRIES }, '/api/capital-sources': { sources: SOURCES }, '/api/wallets': { wallets: [] } }); });
afterEach(() => kit.cleanup());
const tab = <CapitalTab creds="x" />;
const L = { label: 'Modal & Prive' };
const text = () => document.body.textContent ?? '';
const shown = () => ['1.100.000', '2.200.000', '4.400.000', '8.800.000'].filter(n => text().includes(n));
const fetchCount = () => vi.mocked(fetch).mock.calls.length;
const allBox = () => [...document.querySelectorAll<HTMLButtonElement>('button')].find(b => b.className.includes('w-[18px]'))!;

describe('Modal & Prive: sidebar jendela', () => {
  it('berisi grup Tipe dan Sumber dengan jumlah dari data termuat (bukan dari entryCount server)', async () => {
    await kit.show(tab, L);
    const nav = [...document.querySelectorAll('nav')].find(n => n.getAttribute('aria-label') === 'Filter Modal & Prive')!;
    expect([...nav.querySelectorAll('.dsk-sb-h')].map(h => h.textContent)).toEqual(['Tipe', 'Sumber']);
    expect(secLabel('all')).toBe('Semua catatan, 4');
    expect(secLabel('type:modal')).toBe('Modal Masuk, 2');
    expect(secLabel('type:prive')).toBe('Prive, 2');
    expect(secLabel('src:s1')).toBe('Sumber A, 2');
    expect(secLabel('src:s2')).toBe('Sumber B, 1');
    expect(secLabel('src:none')).toBe('Tanpa sumber, 1');
    expect(sec('all').getAttribute('aria-current')).toBe('true');
  });
  it('klik memfilter; satu filter aktif; chip dan judul; x menghapus; tanpa fetch tambahan', async () => {
    await kit.show(tab, L);
    const before = fetchCount();
    await click(sec('type:prive'));
    expect(shown()).toEqual(['4.400.000', '8.800.000']);
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Tipe Prive');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Modal & Prive / Tipe Prive');
    await click(sec('src:s1'));
    expect(shown()).toEqual(['1.100.000', '4.400.000']);
    expect(sec('type:prive').getAttribute('aria-current')).toBeNull();
    expect(document.querySelector('.dsk-status')!.textContent).toContain('2 dari 4 catatan');
    await click(document.querySelector('.dsk-chip button')!);
    expect(shown()).toHaveLength(4);
    expect(fetchCount()).toBe(before);
  });
  it('filter Tipe/Sumber header disembunyikan saat sidebar tampil', async () => {
    await kit.show(tab, L);
    expect(text()).not.toContain('Semua Tipe');
    expect(text()).not.toContain('Semua Sumber');
  });
  it('seleksi dibersihkan saat filter/pencarian berubah', async () => {
    await kit.show(tab, L);
    await click(allBox());
    expect(text()).toContain('4 dipilih');
    await click(sec('type:prive'));
    expect(text()).not.toContain('dipilih');
    await click(allBox());
    expect(text()).toContain('2 dipilih');
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder="Cari catatan…"]')!, 'Tiga');
    expect(text()).not.toContain('dipilih');
  });
  it('hapus massal hanya mengirim id yang terlihat (seleksi ∩ terfilter)', async () => {
    await kit.show(tab, L);
    await click(sec('type:modal'));
    await click(allBox());
    expect(text()).toContain('2 dipilih');
    const bar = [...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!;
    await click(bar);
    const confirmBtn = [...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!;
    await click(confirmBtn);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const call = vi.mocked(fetch).mock.calls.find(c => String(c[0]).endsWith('/api/capital/bulk-delete'))!;
    expect(call).toBeTruthy();
    expect(JSON.parse((call[1] as RequestInit).body as string).ids).toEqual(['e1', 'e2']);
  });
  it('Klasik: tanpa sidebar/chip; filter header tetap ada dan daftar penuh', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelector('.dsk-chip')).toBeNull();
    expect(text()).toContain('Semua Tipe');
    expect(text()).toContain('Semua Sumber');
    expect(shown()).toHaveLength(4);
  });
  it('sidebar tersembunyi (600px): filter header muncul lagi', async () => {
    await kit.show(tab, { ...L, width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    expect(text()).toContain('Semua Tipe');
    expect(text()).toContain('Semua Sumber');
    expect(shown()).toHaveLength(4);
  });
});
