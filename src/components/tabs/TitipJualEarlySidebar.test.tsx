// @vitest-environment jsdom
// Titip Jual: sidebar sub-tab terdaftar SEJAK data masih dimuat (tanpa kerangka/daftar menu yang berganti), tanpa fetch tambahan.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import TitipJualTab from '@/components/tabs/TitipJualTab';
import { setupKit, sec, click, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

let kit: Kit;
const resolvers: Array<() => void> = [];
beforeEach(() => {
  kit = setupKit({});
  // Semua fetch tertahan sampai dilepas: meniru data yang lambat.
  vi.stubGlobal('fetch', vi.fn(() => new Promise(res => { resolvers.push(() => res({ ok: true, json: async () => new Proxy({}, { get: () => [] }) })); })));
});
afterEach(() => { resolvers.length = 0; kit.cleanup(); });
const kind = () => document.querySelector<HTMLElement>('nav.dsk-sb')?.dataset.kind;
const ui = (mode: 'main' | 'opname' | 'journal') => <TitipJualTab creds="x" can={() => true} mode={mode} />;

describe('Titip Jual: sidebar terdaftar lebih awal', () => {
  it('mode main: sub-tab ada di sidebar selagi data belum siap (tanpa angka), tidak berkedip setelah data siap, tanpa fetch baru', async () => {
    await kit.show(ui('main'), { tab: 'consign', label: 'Titip Jual' });
    expect(kind()).toBe('sections');
    expect(sec('products')).toBeTruthy();
    expect(sec('settlements')).toBeTruthy();
    expect(document.querySelector('[data-sec] .dsk-sb-n')).toBeNull();
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Titip Jual / Produk');
    const fetches = vi.mocked(fetch).mock.calls.length;
    await act(async () => { resolvers.splice(0).forEach(r => r()); await new Promise(r => setTimeout(r, 40)); });
    expect(kind()).toBe('sections');
    expect(sec('products').getAttribute('aria-current')).toBe('true');
    expect(vi.mocked(fetch).mock.calls.length).toBe(fetches);
  });
  it('mode opname: tidak mendaftar sidebar sub-tab', async () => {
    await kit.show(ui('opname'), { tab: 'consign-opname', label: 'Opname' });
    expect(document.querySelector('[data-sec="products"]')).toBeNull();
  });
  it('mode opname: sidebar filter (Jenis, Periode) terdaftar selagi data tertunda, bukan daftar menu; Lapak terisi setelah data tiba', async () => {
    await kit.show(ui('opname'), { tab: 'consign-opname', label: 'Opname' });
    const nav = document.querySelector<HTMLElement>('nav.dsk-sb')!;
    expect(nav.dataset.kind).toBe('sections');
    expect(nav.getAttribute('aria-label')).toBe('Filter Opname Titipan');
    expect(sec('kind:opname')).toBeTruthy();
    expect(sec('period:month').getAttribute('aria-current')).toBe('true');
    expect(document.querySelector('[data-sec] .dsk-sb-n')).toBeNull();
    await click(sec('kind:damage'));
    expect(sec('kind:damage').getAttribute('aria-current')).toBe('true');
    await act(async () => { resolvers.splice(0).forEach(r => r()); await new Promise(r => setTimeout(r, 40)); });
    expect(kind()).toBe('sections');
    expect(sec('kind:damage').getAttribute('aria-current')).toBe('true');
    expect(sec('period:month').getAttribute('aria-current')).toBe('true');
  });
  it('mode journal: sidebar Dompet terdaftar selagi data tertunda, bukan daftar menu; tetap satu sidebar setelah data tiba', async () => {
    await kit.show(ui('journal'), { tab: 'consign-journal', label: 'Dompet Lapak' });
    const nav = document.querySelector<HTMLElement>('nav.dsk-sb')!;
    expect(nav.dataset.kind).toBe('sections');
    expect(nav.getAttribute('aria-label')).toBe('Filter Dompet Lapak');
    expect(sec('overview').getAttribute('aria-current')).toBe('true');
    await act(async () => { resolvers.splice(0).forEach(r => r()); await new Promise(r => setTimeout(r, 40)); });
    expect(kind()).toBe('sections');
    expect(document.querySelector('nav.dsk-sb')!.getAttribute('aria-label')).toBe('Filter Dompet Lapak');
    expect(sec('overview').getAttribute('aria-current')).toBe('true');
  });
  it('Klasik (tanpa chrome): selagi memuat tidak ada pill; setelah data siap pill tampil', async () => {
    await kit.show(ui('main'), { chrome: false, label: 'Titip Jual' });
    expect(document.querySelector('button[aria-label="Penitip"]')).toBeNull();
    await act(async () => { resolvers.splice(0).forEach(r => r()); await new Promise(r => setTimeout(r, 40)); });
    expect(document.querySelector('button[aria-label="Penitip"]')).not.toBeNull();
  });
});
