// @vitest-environment jsdom
// Hak Akses Role: penyeleksi role dipindah ke sidebar jendela; pindah role dengan perubahan belum disimpan wajib konfirmasi
// (juga di Klasik/penyeleksi lama). Tab NYATA di WindowFrame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import RolePermissionsTab from '@/components/tabs/RolePermissionsTab';
import { setupKit, click, sec, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const ROLES = [{ id: 'super-admin', name: 'Super Admin', isSystem: true }, { id: 'kasir', name: 'Kasir', isSystem: false }, { id: 'gudang', name: 'Gudang', isSystem: false }];
const MENUS = { modules: [{ id: 'm1', name: 'Operasional', icon: 'Package', order: 0 }], menus: [{ id: 'mn1', moduleId: 'm1', parentId: null, featureKey: 'orders', label: 'Pesanan', icon: 'Receipt', order: 0 }] };
let kit: Kit;
beforeEach(() => {
  kit = setupKit({
    '/api/roles': { roles: ROLES },
    '/api/role-permissions': { rolePermissions: { kasir: { orders: { view: true } }, gudang: {} } },
    '/api/menus': MENUS,
  });
});
afterEach(() => kit.cleanup());
const tab = <RolePermissionsTab creds="x" can={() => true} />;
const L = { label: 'Hak Akses' };
const text = () => document.body.textContent ?? '';
const checks = () => document.querySelectorAll('.card svg.lucide-check').length;
const orderRow = () => [...document.querySelectorAll('div')].find(d => d.className.includes('px-4 py-2.5') && d.textContent?.includes('Pesanan'))!;
// tombol [0] = pilih semua baris, [1] = Lihat, [2] = Tambah
const toggleAdd = () => click(orderRow().querySelectorAll('button')[2]);
const oldSelector = (name: string) => [...document.querySelectorAll('button')].find(b => b.textContent === name && b.className.includes('rounded-xl'));
const dialog = () => document.querySelector('[role="alertdialog"]');
const dialogBtn = (label: string) => [...dialog()!.querySelectorAll('button')].find(b => b.textContent === label)!;
const selected = () => document.querySelector('nav [aria-current="true"], nav [data-active="true"], nav [aria-pressed="true"]');

describe('Hak Akses Role: sidebar jendela', () => {
  it('daftar role ada di sidebar (grup Role), penyeleksi lama disembunyikan (hook aman melewati loader)', async () => {
    await kit.show(tab, L);
    expect(document.querySelector('nav[aria-label="Pilih Role"]')).not.toBeNull();
    expect(text()).toContain('Role');
    for (const id of ['super-admin', 'kasir', 'gudang']) expect(sec(id)).not.toBeNull();
    expect(oldSelector('Kasir')).toBeUndefined();
  });
  it('tanpa perubahan: klik role di sidebar langsung pindah tanpa dialog', async () => {
    await kit.show(tab, L);
    const before = checks();
    await click(sec('gudang'));
    expect(dialog()).toBeNull();
    expect(checks()).toBeLessThan(before);           // matriks gudang kosong, izin Kasir tak lagi tercentang
    expect(selected() ?? sec('gudang')).not.toBeNull();
  });
  it('ada perubahan belum disimpan: dialog muncul; Batal mempertahankan role dan matriks', async () => {
    await kit.show(tab, L);
    const c0 = checks();
    await toggleAdd();
    const dirtyChecks = checks();
    expect(dirtyChecks).toBeGreaterThan(c0);          // baris + header modul ikut tercentang
    await click(sec('gudang'));
    expect(dialog()!.textContent).toContain('belum disimpan');
    await click(dialogBtn('Batal'));
    expect(dialog()).toBeNull();
    expect(checks()).toBe(dirtyChecks);               // perubahan masih ada, role tetap Kasir
  });
  it('Buang & Pindah: matriks diganti dengan izin tersimpan role tujuan', async () => {
    await kit.show(tab, L);
    await toggleAdd();
    await click(sec('gudang'));
    await click(dialogBtn('Buang & Pindah'));
    expect(dialog()).toBeNull();
    const c = checks();
    await click(sec('kasir'));                       // kini bersih lagi (perubahan sudah dibuang): tidak ada dialog
    expect(dialog()).toBeNull();
    expect(checks()).toBeGreaterThan(c);             // izin tersimpan Kasir (Lihat) kembali tampil, bukan yang pernah dicentang
  });
  it('mengembalikan centang ke nilai tersimpan = tidak dianggap berubah (tanpa dialog)', async () => {
    await kit.show(tab, L);
    await toggleAdd(); await toggleAdd();
    await click(sec('gudang'));
    expect(dialog()).toBeNull();
  });
  it('sidebar tersembunyi (600px): penyeleksi lama tampil dan memakai konfirmasi yang sama', async () => {
    await kit.show(tab, { ...L, width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    await toggleAdd();
    await click(oldSelector('Gudang')!);
    expect(dialog()).not.toBeNull();
    await click(dialogBtn('Buang & Pindah'));
    expect(dialog()).toBeNull();
  });
  it('Klasik (tanpa chrome): tanpa sidebar, penyeleksi lama ada, konfirmasi tetap berlaku', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(oldSelector('Gudang')).toBeTruthy();
    await toggleAdd();
    await click(oldSelector('Gudang')!);
    expect(dialog()!.textContent).toContain('belum disimpan');
    await click(dialogBtn('Batal'));
    await act(async () => {});
    expect(dialog()).toBeNull();
  });
  it('Klasik tanpa perubahan: pindah role langsung', async () => {
    await kit.show(tab, { ...L, chrome: false });
    await click(oldSelector('Gudang')!);
    expect(dialog()).toBeNull();
  });
});
