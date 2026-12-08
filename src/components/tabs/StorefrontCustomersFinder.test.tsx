// @vitest-environment jsdom
// Akun Storefront: daftar Finder/Explorer + sidebar Metode daftar di jendela berchrome; Klasik/Kartu tetap markup lama.
// Regresi utama: hapus massal hanya untuk akun yang terlihat (seleksi ∩ terfilter) dan seleksi dikosongkan saat cari/filter berubah.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import StorefrontCustomersTab from '@/components/tabs/StorefrontCustomersTab';
import { setupKit, click, sec, secLabel, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const cu = (id: string, name: string, google = false) => ({ id, name, phone: google ? '' : `08${id}`, email: google ? `${name.toLowerCase()}@mail.test` : undefined, authProvider: google ? 'google' : undefined });
const CUSTOMERS = [cu('1', 'Ani'), cu('2', 'Bima', true), cu('3', 'Cici', true), cu('4', 'Dodi'), cu('5', 'Edo')];
let kit: Kit;
beforeEach(() => { kit = setupKit({ '/api/storefront-customers': { customers: CUSTOMERS } }); });
afterEach(() => kit.cleanup());
const tab = <StorefrontCustomersTab creds="x" />;
const L = { label: 'Akun Storefront' };
const text = () => document.body.textContent ?? '';
const table = () => document.querySelector('[role="table"][aria-label="Daftar akun storefront"]');
const rowOf = (name: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(name))!;
const selectAll = () => document.querySelector<HTMLButtonElement>('[aria-label="Pilih semua di halaman ini"]')!;
const calls = (method: string) => vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === method);
const confirmDelete = () => click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });
const bulkDeleteBtn = () => [...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!;

describe('Akun Storefront: daftar Finder/Explorer', () => {
  it('role=table, header kolom, satu baris per akun (hook aman melewati loader awal)', async () => {
    await kit.show(tab, L);
    const t = table()!;
    expect(t).not.toBeNull();
    expect([...t.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['Pilih', 'No', 'Akun', 'Metode', 'Daftar', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(5);
    expect(rowOf('Ani').textContent).toContain('08' + '1');
    expect(rowOf('Bima').textContent).toContain('Google');
    expect(rowOf('Ani').textContent).toContain('HP + Password');
  });
  it('hapus per baris mengirim DELETE untuk akun itu saja', async () => {
    await kit.show(tab, L);
    await click(rowOf('Cici').querySelector('[aria-label="Hapus akun Cici"]')!);
    await confirmDelete(); await settle();
    expect(calls('DELETE').map(c => String(c[0]))).toEqual(['/api/storefront-customers/3']);
  });
  it('pilih semua + hapus massal = seleksi ∩ terfilter (akun tersembunyi tidak ikut terhapus)', async () => {
    await kit.show(tab, L);
    await click(selectAll());
    expect(text()).toContain('5 dipilih');
    await click(sec('google'));
    expect(text()).not.toContain('dipilih');            // seleksi dikosongkan saat filter berubah
    await click(selectAll());
    expect(text()).toContain('2 dipilih');
    await click(bulkDeleteBtn()); await confirmDelete(); await settle();
    expect(calls('DELETE').map(c => String(c[0])).sort()).toEqual(['/api/storefront-customers/2', '/api/storefront-customers/3']);
  });
  it('seleksi dikosongkan saat pencarian berubah, sehingga akun tersembunyi tak bisa terhapus', async () => {
    await kit.show(tab, L);
    await click(selectAll());
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama"]')!, 'Ani');
    expect(text()).not.toContain('dipilih');
    expect([...document.querySelectorAll('button')].some(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))).toBe(false);
    expect(calls('DELETE')).toHaveLength(0);
  });
  it('Klasik (tanpa chrome): tanpa .fl-list, tanpa sidebar, hitungan dipilih mengikuti irisan', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(text()).toContain('Ani');
    expect(document.querySelector('[aria-label="Pilih semua di halaman ini"]')).toBeNull();
    const boxes = () => [...document.querySelectorAll<HTMLButtonElement>('button')].filter(b => b.className.includes('w-[18px]'));
    await click(boxes()[0]);
    expect(text()).toContain('5 dipilih');
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama"]')!, 'Bima');
    expect(text()).not.toContain('dipilih');
  });
  it('tampilan Kartu: tanpa .fl-list', async () => {
    localStorage.setItem('viewMode:storefront-customers', 'card');
    await kit.show(tab, L);
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(text()).toContain('Bima');
  });
  it('a11y: aria-rowcount, checkbox berlabel unik, kolom aksi punya label sr-only', async () => {
    await kit.show(tab, L);
    expect(table()!.getAttribute('aria-rowcount')).toBe('6');
    const labels = [...table()!.querySelectorAll('.fl-row [aria-label^="Pilih "]')].map(b => b.getAttribute('aria-label'));
    expect(new Set(labels).size).toBe(5);
    const heads = [...table()!.querySelectorAll('[role="columnheader"]')];
    expect(heads[heads.length - 1].querySelector('.dsk-sr')!.textContent).toBe('Aksi');
  });
  it('lebar sempit: akun dan tombol hapus tetap terlihat kolom no/metode/daftar disembunyikan', async () => {
    await kit.show(tab, { ...L, width: 420 });
    const row = rowOf('Ani');
    const cells = [...row.querySelectorAll('[role="cell"]')];   // pilih, no, akun, metode, daftar, aksi: hanya no/metode/daftar yang boleh hilang
    expect(cells.map(c => c.className.includes('fl-hide-'))).toEqual([false, true, false, true, true, false]);
    expect(row.textContent).toContain('Ani');
    expect(row.querySelector('[aria-label="Hapus akun Ani"]')).not.toBeNull();
  });
});

describe('Akun Storefront: sidebar jendela (Metode daftar)', () => {
  it('berisi Semua/Google/HP + Password dengan jumlah dari data', async () => {
    await kit.show(tab, L);
    expect(document.querySelector('nav[aria-label="Filter Akun Storefront"]')).not.toBeNull();
    expect(text()).toContain('Metode daftar');
    expect(secLabel('all')).toBe('Semua akun, 5');
    expect(secLabel('google')).toBe('Google, 2');
    expect(secLabel('phone')).toBe('HP + Password, 3');
  });
  it('klik memfilter; chip dan judul; x menghapus', async () => {
    await kit.show(tab, L);
    await click(sec('phone'));
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(3);
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: HP + Password');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Akun Storefront / HP + Password');
    expect(document.querySelector('.dsk-status')!.textContent).toContain('3 dari 5 akun');
    await click(document.querySelector('.dsk-chip button')!);
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(5);
  });
  it('sidebar tersembunyi (600px): select pengganti tampil dan berfungsi', async () => {
    await kit.show(tab, { ...L, width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    const select = document.querySelector<HTMLSelectElement>('select[aria-label="Filter metode daftar"]')!;
    expect(select).not.toBeNull();
    await act(async () => { select.value = 'google'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(2);
  });
});
