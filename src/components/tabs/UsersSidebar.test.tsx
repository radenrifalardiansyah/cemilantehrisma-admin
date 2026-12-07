// @vitest-environment jsdom
// Pengguna: filter Peran di sidebar jendela; seleksi dan aksi massal = seleksi ∩ terfilter. Tab NYATA di WindowFrame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import UsersTab from '@/components/tabs/UsersTab';
import { setupKit, click, sec, secLabel, typeInto, pickSelect, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const us = (username: string, role: string) => ({ username, email: `${username}@x.id`, role });
const USERS = [us('admin', 'super-admin'), us('kasir1', 'kasir'), us('kasir2', 'kasir'), us('gudang1', 'gudang'), us('lama1', 'role-hilang')];
const ROLES = [{ id: 'super-admin', name: 'Super Admin' }, { id: 'kasir', name: 'Kasir' }, { id: 'gudang', name: 'Gudang' }, { id: 'kosong', name: 'Kosong' }];
let kit: Kit;
beforeEach(() => { kit = setupKit({ '/api/users': { users: USERS }, '/api/roles': { roles: ROLES } }); });
afterEach(() => kit.cleanup());
const tab = <UsersTab creds="x" currentUsername="admin" can={() => true} />;
const L = { label: 'Pengguna' };
const text = () => document.body.textContent ?? '';
const shown = () => ['admin', 'kasir1', 'kasir2', 'gudang1', 'lama1'].filter(n => text().includes(`${n}@x.id`));
const fetchCount = () => vi.mocked(fetch).mock.calls.length;

describe('Pengguna: sidebar jendela', () => {
  it('berisi Peran dari role nyata (+ role tak dikenal pakai id) dengan jumlah dari data', async () => {
    await kit.show(tab, L);
    const nav = document.querySelector('nav[aria-label="Filter Pengguna"]')!;
    expect([...nav.querySelectorAll('.dsk-sb-h')].map(h => h.textContent)).toEqual(['Peran']);
    expect(secLabel('all')).toBe('Semua pengguna, 5');
    expect(secLabel('role:kasir')).toBe('Kasir, 2');
    expect(secLabel('role:super-admin')).toBe('Super Admin, 1');
    expect(secLabel('role:kosong')).toBe('Kosong, 0');
    expect(secLabel('role:role-hilang')).toBe('role-hilang, 1');
  });
  it('klik memfilter; chip dan judul; x menghapus; tanpa fetch tambahan', async () => {
    await kit.show(tab, L);
    const before = fetchCount();
    await click(sec('role:kasir'));
    expect(shown()).toEqual(['kasir1', 'kasir2']);
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Kasir');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Pengguna / Kasir');
    expect(document.querySelector('.dsk-status')!.textContent).toContain('2 dari 5 pengguna');
    await click(sec('role:gudang'));
    expect(shown()).toEqual(['gudang1']);
    await click(document.querySelector('.dsk-chip button')!);
    expect(shown()).toHaveLength(5);
    expect(fetchCount()).toBe(before);
  });
  it('seleksi dibersihkan saat filter/pencarian berubah; hapus massal = seleksi ∩ terfilter', async () => {
    await kit.show(tab, L);
    const selectAll = () => [...document.querySelectorAll<HTMLButtonElement>('button')].find(b => b.className.includes('w-[18px]'))!;
    await click(selectAll());
    expect(text()).toContain('4 dipilih'); // akun sendiri tidak ikut
    await click(sec('role:kasir'));
    expect(text()).not.toContain('dipilih');
    await click(selectAll());
    expect(text()).toContain('2 dipilih');
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama"]')!, 'kasir1');
    expect(text()).not.toContain('dipilih');
    await click(selectAll());
    const bar = [...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!;
    await click(bar);
    const confirmBtn = [...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!;
    await click(confirmBtn);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const call = vi.mocked(fetch).mock.calls.find(c => String(c[0]).endsWith('/api/users/bulk-delete'))!;
    expect(call).toBeTruthy();
    expect(JSON.parse((call[1] as RequestInit).body as string).ids).toEqual(['kasir1']);
  });
  it('Klasik: tanpa sidebar/chip/select filter; daftar penuh', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelector('.dsk-chip')).toBeNull();
    expect(document.querySelector('select[aria-label="Filter peran"]')).toBeNull();
    expect(shown()).toHaveLength(5);
  });
  it('sidebar tersembunyi (600px): select filter sendiri muncul dan berfungsi', async () => {
    await kit.show(tab, { ...L, width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    const sel = document.querySelector<HTMLSelectElement>('select[aria-label="Filter peran"]')!;
    expect(sel).not.toBeNull();
    await pickSelect(sel, 'role:gudang');
    expect(shown()).toEqual(['gudang1']);
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Gudang');
  });
});
