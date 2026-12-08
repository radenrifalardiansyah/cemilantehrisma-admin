// @vitest-environment jsdom
// Pengguna: daftar Finder/Explorer di jendela berchrome (tampilan Tabel); Klasik/Kartu tetap markup lama.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import UsersTab from '@/components/tabs/UsersTab';
import { setupKit, click, sec, rowTexts, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const us = (username: string, role: string, extra: Record<string, unknown> = {}) => ({ username, email: `${username}@x.id`, role, ...extra });
const USERS = [us('admin', 'super-admin', { fullName: 'Admin Utama', twoFactor: true }), us('kasir1', 'kasir'), us('kasir2', 'kasir'), us('gudang1', 'gudang')];
const ROLES = [{ id: 'super-admin', name: 'Super Admin' }, { id: 'kasir', name: 'Kasir' }, { id: 'gudang', name: 'Gudang' }];
let kit: Kit;
beforeEach(() => { kit = setupKit({ '/api/users': { users: USERS }, '/api/roles': { roles: ROLES } }); });
afterEach(() => kit.cleanup());
const tab = <UsersTab creds="x" currentUsername="admin" can={() => true} />;
const L = { label: 'Pengguna' };
const table = () => document.querySelector('[role="table"][aria-label="Daftar pengguna"]');
const rowOf = (name: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(name))!;
const selectAll = () => document.querySelector<HTMLButtonElement>('[aria-label="Pilih semua di halaman ini"]')!;
const dels = () => vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === 'DELETE').map(c => String(c[0]));

describe('Pengguna: daftar Finder/Explorer', () => {
  it('role=table, header kolom, satu baris per pengguna', async () => {
    await kit.show(tab, L);
    const t = table()!;
    expect(t).not.toBeNull();
    expect([...t.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['Pilih', 'No', 'Pengguna', 'Peran', 'Terdaftar', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(4);
    expect(rowTexts()[0]).toContain('Admin Utama');
    expect(rowTexts()[0]).toContain('Super Admin');
  });
  it('baris mengikuti filter peran sidebar', async () => {
    await kit.show(tab, L);
    await click(sec('role:kasir'));
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(2);
  });
  it('akun sendiri: checkbox dan hapus terkunci; Edit tetap aktif; badge Anda', async () => {
    await kit.show(tab, L);
    const r = rowOf('Admin Utama');
    expect(r.querySelector<HTMLButtonElement>('[aria-label="Pilih admin"]')!.disabled).toBe(true);
    expect(r.querySelector<HTMLButtonElement>('[aria-label="Hapus admin"]')!.disabled).toBe(true);
    expect(r.querySelector<HTMLButtonElement>('[aria-label="Edit"]')!.disabled).toBe(false);
    expect(r.querySelector('[aria-label="Reset 2FA"]')).toBeNull();
    expect(r.textContent).toContain('Anda');
    expect(r.textContent).toContain('2FA');
    expect(rowOf('kasir1').querySelector<HTMLButtonElement>('[aria-label="Hapus kasir1"]')!.disabled).toBe(false);
  });
  it('hapus per baris mengirim DELETE untuk pengguna itu saja', async () => {
    await kit.show(tab, L);
    await click(rowOf('kasir1').querySelector('[aria-label="Hapus kasir1"]')!);
    await click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    expect(dels().some(u => u.endsWith('/api/users/kasir1'))).toBe(true);
    expect(dels().filter(u => !u.endsWith('/kasir1'))).toEqual([]);
  });
  it('Edit membuka form pengguna', async () => {
    await kit.show(tab, L);
    await click(rowOf('kasir2').querySelector('[aria-label="Edit"]')!);
    expect(document.body.textContent).toContain('kasir2');
    expect(document.querySelector('input[value="kasir2@x.id"]')).not.toBeNull();
  });
  it('pilih semua (akun sendiri tidak ikut) + hapus massal = seleksi ∩ terfilter', async () => {
    await kit.show(tab, L);
    await click(selectAll());
    expect(document.body.textContent).toContain('3 dipilih');
    await click(sec('role:kasir'));
    expect(document.body.textContent).not.toContain('dipilih');
    await click(rowOf('kasir2').querySelector('[aria-label="Pilih kasir2"]')!);
    expect(rowOf('kasir2').getAttribute('data-selected')).toBe('true');
    const bar = [...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!;
    await click(bar);
    await click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const call = vi.mocked(fetch).mock.calls.find(c => String(c[0]).endsWith('/api/users/bulk-delete'))!;
    expect(JSON.parse((call[1] as RequestInit).body as string).ids).toEqual(['kasir2']);
  });
  it('Klasik (tanpa chrome): tanpa .fl-list', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(table()).toBeNull();
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('kasir1@x.id');
    expect(document.querySelector('[aria-label="Pilih semua di halaman ini"]')).toBeNull();
  });
  it('tampilan Kartu: tanpa .fl-list', async () => {
    localStorage.setItem('viewMode:users', 'card');
    await kit.show(tab, L);
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('kasir2@x.id');
  });
  it('a11y: aria-rowcount, checkbox berlabel unik, kolom aksi punya label sr-only', async () => {
    await kit.show(tab, L);
    expect(table()!.getAttribute('aria-rowcount')).toBe('5');
    const labels = [...table()!.querySelectorAll('.fl-row [aria-label^="Pilih "]')].map(b => b.getAttribute('aria-label'));
    expect(labels).toHaveLength(4);
    expect(new Set(labels).size).toBe(4);
    const heads = [...table()!.querySelectorAll('[role="columnheader"]')];
    expect(heads[heads.length - 1].querySelector('.dsk-sr')!.textContent).toBe('Aksi');
  });
  it('paginasi: 12 pengguna = 10 baris di halaman 1, 2 di halaman 2', async () => {
    kit.cleanup();
    const many = Array.from({ length: 12 }, (_, i) => us(`user${i + 1}`, 'kasir'));
    kit = setupKit({ '/api/users': { users: many }, '/api/roles': { roles: ROLES } });
    await kit.show(tab, L);
    expect(document.querySelectorAll('.fl-row')).toHaveLength(10);
    await click(document.querySelector('button[aria-label="Halaman berikutnya"]')!);
    expect(document.querySelectorAll('.fl-row')).toHaveLength(2);
  });
  it('lebar sempit: nama, username, email, peran, badge tetap terlihat tanpa sel fl-hide-*', async () => {
    await kit.show(tab, { ...L, width: 420 });
    const row = rowOf('Admin Utama');
    const visible = [...row.querySelectorAll('[role="cell"]')].filter(c => !c.className.includes('fl-hide-')).map(c => c.textContent).join(' ');
    for (const t of ['Admin Utama', '@admin', 'admin@x.id', 'Super Admin', 'Anda', '2FA']) expect(visible).toContain(t);
    expect(row.querySelector('[aria-label="Edit"]')).not.toBeNull();
  });
});
