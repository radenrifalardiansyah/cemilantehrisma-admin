// @vitest-environment jsdom
// Role: daftar Finder/Explorer + sidebar Jenis di jendela berchrome; Klasik/Kartu tetap markup lama.
// Regresi: hapus massal dan export "terpilih" hanya untuk baris terlihat (seleksi ∩ terfilter); seleksi dikosongkan saat cari/filter berubah.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import RolesTab from '@/components/tabs/RolesTab';
import { setupKit, click, sec, secLabel, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const ro = (id: string, name: string, isSystem = false) => ({ id, name, isSystem, description: `deskripsi ${name}` });
const ROLES = [ro('super-admin', 'Super Admin', true), ro('kasir', 'Kasir'), ro('gudang', 'Gudang'), ro('produksi', 'Produksi'), ro('owner', 'Owner', true)];
let kit: Kit;
beforeEach(() => { kit = setupKit({ '/api/roles': { roles: ROLES } }); });
afterEach(() => kit.cleanup());
const L = { label: 'Role' };
const tab = (can: (a: string) => boolean = () => true) => <RolesTab creds="x" can={can as never} />;
const text = () => document.body.textContent ?? '';
const table = () => document.querySelector('[role="table"][aria-label="Daftar role"]');
const rowOf = (name: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(name))!;
const selectAll = () => document.querySelector<HTMLButtonElement>('[aria-label="Pilih semua di halaman ini"]')!;
const calls = (method: string) => vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === method);
const confirmDelete = () => click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });
const bulkDeleteBtn = () => [...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!;

describe('Role: daftar Finder/Explorer', () => {
  it('role=table, header kolom, satu baris per role; role sistem bertanda Sistem + checkbox nonaktif', async () => {
    await kit.show(tab(), L);
    const t = table()!;
    expect(t).not.toBeNull();
    expect([...t.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['Pilih', 'No', 'Role', 'Tipe', 'Dibuat', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(5);
    expect(rowOf('Super Admin').textContent).toContain('Sistem');
    expect(rowOf('Super Admin').querySelector<HTMLButtonElement>('[aria-label="Pilih role Super Admin"]')!.disabled).toBe(true);
    expect(rowOf('Kasir').querySelector<HTMLButtonElement>('[aria-label="Pilih role Kasir"]')!.disabled).toBe(false);
    expect(rowOf('Kasir').textContent).toContain('deskripsi Kasir');
  });
  it('tanpa izin hapus: kolom pilih hilang, tombol Hapus tidak ada', async () => {
    await kit.show(tab(a => a !== 'delete'), L);
    expect([...table()!.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['No', 'Role', 'Tipe', 'Dibuat', 'Aksi']);
    expect(document.querySelector('[aria-label^="Hapus role"]')).toBeNull();
    expect(document.querySelector('[aria-label="Edit role Kasir"]')).not.toBeNull();
  });
  it('hapus per baris mengirim DELETE untuk role itu (loader load() ulang tidak merusak hook)', async () => {
    await kit.show(tab(), L);
    await click(rowOf('Gudang').querySelector('[aria-label="Hapus role Gudang"]')!);
    await confirmDelete(); await settle();
    expect(calls('DELETE').map(c => String(c[0]))).toEqual(['/api/roles/gudang']);
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(5);   // selesai load() ulang: daftar kembali tampil
  });
  it('pilih semua + hapus massal = seleksi ∩ terfilter', async () => {
    await kit.show(tab(), L);
    await click(selectAll());
    expect(text()).toContain('3 dipilih');                       // role sistem tidak terpilih
    await click(sec('system'));
    expect(text()).not.toContain('dipilih');
    await click(selectAll());
    expect(text()).not.toContain('dipilih');                      // semua baris terlihat adalah role sistem
    await click(sec('custom'));
    await click(selectAll());
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama"]')!, 'Kasir');
    expect(text()).not.toContain('dipilih');                      // pencarian mengosongkan seleksi
    await click(selectAll());
    expect(text()).toContain('1 dipilih');
    await click(bulkDeleteBtn()); await confirmDelete(); await settle();
    const bulk = calls('POST').find(c => String(c[0]) === '/api/roles/bulk-delete')!;
    expect(JSON.parse((bulk[1] as RequestInit).body as string)).toEqual({ ids: ['kasir'] });
  });
  it('Klasik (tanpa chrome): tanpa .fl-list dan tanpa sidebar', async () => {
    await kit.show(tab(), { ...L, chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(text()).toContain('deskripsi Kasir');
    expect(document.querySelector('[aria-label="Pilih semua di halaman ini"]')).toBeNull();
  });
  it('tampilan Kartu: tanpa .fl-list', async () => {
    localStorage.setItem('viewMode:roles', 'card');
    await kit.show(tab(), L);
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(text()).toContain('deskripsi Kasir');
  });
  it('lebar sempit: role dan aksi tetap terlihat; hanya no/tipe/dibuat disembunyikan', async () => {
    await kit.show(tab(), { ...L, width: 420 });
    const cells = [...rowOf('Kasir').querySelectorAll('[role="cell"]')];
    expect(cells.map(c => c.className.includes('fl-hide-'))).toEqual([false, true, false, true, true, false]);
    expect(rowOf('Kasir').querySelector('[aria-label="Edit role Kasir"]')).not.toBeNull();
  });
});

describe('Role: sidebar jendela (Jenis)', () => {
  it('berisi Semua/Kustom/Sistem dengan jumlah dari data', async () => {
    await kit.show(tab(), L);
    expect(document.querySelector('nav[aria-label="Filter Role"]')).not.toBeNull();
    expect(text()).toContain('Jenis');
    expect(secLabel('all')).toBe('Semua role, 5');
    expect(secLabel('custom')).toBe('Kustom, 3');
    expect(secLabel('system')).toBe('Sistem, 2');
  });
  it('klik memfilter; chip dan judul; x menghapus', async () => {
    await kit.show(tab(), L);
    await click(sec('system'));
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(2);
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Sistem');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Role / Sistem');
    await click(document.querySelector('.dsk-chip button')!);
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(5);
  });
  it('sidebar tersembunyi (600px): select pengganti tampil dan berfungsi', async () => {
    await kit.show(tab(), { ...L, width: 600 });
    const select = document.querySelector<HTMLSelectElement>('select[aria-label="Filter jenis role"]')!;
    expect(select).not.toBeNull();
    await act(async () => { select.value = 'custom'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(3);
  });
});
