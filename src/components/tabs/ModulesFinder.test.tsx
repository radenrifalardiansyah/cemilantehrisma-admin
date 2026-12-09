// @vitest-environment jsdom
// Modul: daftar Finder/Explorer + sidebar Status di jendela berchrome; Klasik/Kartu tetap markup lama.
// Regresi: hapus massal dan export "terpilih" hanya untuk baris terlihat (seleksi ∩ terfilter); seleksi dikosongkan saat cari/filter berubah; urutan terkunci saat difilter.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import ModulesTab from '@/components/tabs/ModulesTab';
import { SECTION_TAB_IDS } from '@/components/desktop/section-tabs';
import { setupKit, click, sec, secLabel, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const mo = (id: string, name: string, order: number, isActive = true) => ({ id, name, order, isActive, icon: 'Blocks' });
const MODULES = [mo('penjualan', 'Penjualan', 0), mo('gudang', 'Gudang', 1), mo('produksi', 'Produksi', 2, false), mo('mitra', 'Mitra', 3), mo('lama', 'Lama', 4, false)];
let kit: Kit;
beforeEach(() => { kit = setupKit({ '/api/modules': { modules: MODULES }, '/api/modules/reorder': {} }); });
afterEach(() => kit.cleanup());
const L = { label: 'Modul' };
const onChanged = vi.fn();
const tab = (can: (a: string) => boolean = () => true) => <ModulesTab creds="x" can={can as never} onChanged={onChanged} />;
const text = () => document.body.textContent ?? '';
const table = () => document.querySelector('[role="table"][aria-label="Daftar modul"]');
const rowOf = (name: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(name))!;
const selectAll = () => document.querySelector<HTMLButtonElement>('[aria-label="Pilih semua di halaman ini"]')!;
const calls = (method: string) => vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === method);
const confirmDelete = () => click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });
const bulkDeleteBtn = () => [...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!;

describe('Modul: daftar Finder/Explorer', () => {
  it('role=table, header kolom, satu baris per modul; nonaktif bertanda', async () => {
    await kit.show(tab(), L);
    const t = table()!;
    expect(t).not.toBeNull();
    expect([...t.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['Pilih', 'Urut', 'Modul', 'Status', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(5);
    expect(rowOf('Produksi').textContent).toContain('Nonaktif');
    expect(rowOf('Gudang').textContent).toContain('Aktif');
  });
  it('tanpa izin hapus: kolom pilih hilang, tombol Hapus tidak ada', async () => {
    await kit.show(tab(a => a !== 'delete'), L);
    expect([...table()!.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['Urut', 'Modul', 'Status', 'Aksi']);
    expect(document.querySelector('[aria-label^="Hapus modul"]')).toBeNull();
    expect(document.querySelector('[aria-label="Edit modul Gudang"]')).not.toBeNull();
  });
  it('hapus per baris mengirim DELETE dan memanggil onChanged', async () => {
    await kit.show(tab(), L);
    onChanged.mockClear();
    await click(rowOf('Gudang').querySelector('[aria-label="Hapus modul Gudang"]')!);
    await confirmDelete(); await settle();
    expect(calls('DELETE').map(c => String(c[0]))).toEqual(['/api/modules/gudang']);
    expect(onChanged).toHaveBeenCalled();
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(5);
  });
  it('naik/turun memakai move(): kirim urutan baru; baris pertama tidak bisa naik', async () => {
    await kit.show(tab(), L);
    expect(rowOf('Penjualan').querySelector<HTMLButtonElement>('[aria-label="Naikkan modul Penjualan"]')!.disabled).toBe(true);
    await click(rowOf('Gudang').querySelector('[aria-label="Naikkan modul Gudang"]')!); await settle();
    const r = calls('POST').find(c => String(c[0]) === '/api/modules/reorder')!;
    expect(JSON.parse((r[1] as RequestInit).body as string).orders.slice(0, 2)).toEqual([{ id: 'gudang', order: 0 }, { id: 'penjualan', order: 1 }]);
  });
  it('urutan terkunci saat filter status aktif', async () => {
    await kit.show(tab(), L);
    await click(sec('active'));
    expect(rowOf('Gudang').querySelector<HTMLButtonElement>('button[aria-label^="Kosongkan"]')!.disabled).toBe(true);
  });
  it('pilih semua + hapus massal = seleksi ∩ terfilter', async () => {
    await kit.show(tab(), L);
    await click(selectAll());
    expect(text()).toContain('5 dipilih');
    await click(sec('inactive'));
    expect(text()).not.toContain('dipilih');                      // ganti filter mengosongkan seleksi
    await click(selectAll());
    expect(text()).toContain('2 dipilih');
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama"]')!, 'Lama');
    expect(text()).not.toContain('dipilih');                      // pencarian mengosongkan seleksi
    await click(selectAll());
    expect(text()).toContain('1 dipilih');
    await click(bulkDeleteBtn()); await confirmDelete(); await settle();
    const bulk = calls('POST').find(c => String(c[0]) === '/api/modules/bulk-delete')!;
    expect(JSON.parse((bulk[1] as RequestInit).body as string)).toEqual({ ids: ['lama'] });
  });
  it('Klasik (tanpa chrome): tanpa .fl-list dan tanpa sidebar', async () => {
    await kit.show(tab(), { ...L, chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(text()).toContain('Gudang');
    expect(document.querySelector('[aria-label="Pilih semua di halaman ini"]')).toBeNull();
  });
  it('tampilan Kartu: tanpa .fl-list', async () => {
    localStorage.setItem('viewMode:modules', 'card');
    await kit.show(tab(), L);
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(text()).toContain('Gudang');
  });
  it('lebar sempit: modul dan aksi tetap terlihat; hanya urut/status disembunyikan', async () => {
    await kit.show(tab(), { ...L, width: 420 });
    const cells = [...rowOf('Gudang').querySelectorAll('[role="cell"]')];
    expect(cells.map(c => c.className.includes('fl-hide-'))).toEqual([false, true, false, true, false]);
    expect(rowOf('Gudang').querySelector('[aria-label="Edit modul Gudang"]')).not.toBeNull();
  });
});

describe('Modul: sidebar jendela (Status)', () => {
  it('terdaftar di SECTION_TAB_IDS; berisi Semua/Aktif/Nonaktif dengan jumlah dari data', async () => {
    expect(SECTION_TAB_IDS.has('modules')).toBe(true);
    await kit.show(tab(), L);
    expect(document.querySelector('nav[aria-label="Filter Modul"]')).not.toBeNull();
    expect(secLabel('all')).toBe('Semua modul, 5');
    expect(secLabel('active')).toBe('Aktif, 3');
    expect(secLabel('inactive')).toBe('Nonaktif, 2');
  });
  it('klik memfilter; chip dan judul; x menghapus', async () => {
    await kit.show(tab(), L);
    await click(sec('inactive'));
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(2);
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Nonaktif');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Modul / Nonaktif');
    await click(document.querySelector('.dsk-chip button')!);
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(5);
  });
  it('sidebar tersembunyi (600px): select pengganti tampil dan berfungsi', async () => {
    await kit.show(tab(), { ...L, width: 600 });
    const select = document.querySelector<HTMLSelectElement>('select[aria-label="Filter status modul"]')!;
    expect(select).not.toBeNull();
    await act(async () => { select.value = 'active'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(3);
  });
});
