// @vitest-environment jsdom
// Hak Akses Role: kasus tepi konfirmasi pindah role (role sama, super-admin, klik ganda, simpan lalu pindah, dan balapan
// dengan useOnDataRevision('roles') saat dialog terbuka). Tab NYATA di WindowFrame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { DataSyncProvider, useBumpData } from '@/lib/data-sync';
import RolePermissionsTab from '@/components/tabs/RolePermissionsTab';
import { setupKit, click, sec, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const MENUS = { modules: [{ id: 'm1', name: 'Operasional', icon: 'Package', order: 0 }], menus: [{ id: 'mn1', moduleId: 'm1', parentId: null, featureKey: 'orders', label: 'Pesanan', icon: 'Receipt', order: 0 }] };
const ALL_ROLES = [{ id: 'super-admin', name: 'Super Admin', isSystem: true }, { id: 'kasir', name: 'Kasir', isSystem: false }, { id: 'gudang', name: 'Gudang', isSystem: false }];
let rolesBody: { roles: typeof ALL_ROLES };
let kit: Kit;
beforeEach(() => {
  rolesBody = { roles: [...ALL_ROLES] };
  kit = setupKit({
    '/api/roles': rolesBody,
    '/api/role-permissions': { rolePermissions: { kasir: { orders: { view: true } }, gudang: {} } },
    '/api/menus': MENUS,
  });
});
afterEach(() => kit.cleanup());

function Bumper() { const bump = useBumpData(); return <button id="bump-roles" onClick={() => bump('roles', 'roles-tab')}>b</button>; }
const tab = <DataSyncProvider enabled><Bumper /><RolePermissionsTab creds="x" can={() => true} /></DataSyncProvider>;
const L = { label: 'Hak Akses' };
const checks = () => document.querySelectorAll('.card svg.lucide-check').length;
const orderRow = () => [...document.querySelectorAll('div')].find(d => d.className.includes('px-4 py-2.5') && d.textContent?.includes('Pesanan'))!;
const toggleAdd = () => click(orderRow().querySelectorAll('button')[2]);
const dialogs = () => document.querySelectorAll('[role="alertdialog"]');
const dialog = () => document.querySelector('[role="alertdialog"]');
const dialogBtn = (label: string) => [...dialog()!.querySelectorAll('button')].find(b => b.textContent === label)!;
const activeSec = () => document.querySelector('[data-sec][data-active="true"]')?.getAttribute('data-sec') ?? null;
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 300)); });

describe('Hak Akses Role: kasus tepi konfirmasi pindah role', () => {
  it('klik role yang sedang dipilih (sidebar) bukan perpindahan: tanpa dialog dan perubahan belum disimpan tetap ada', async () => {
    await kit.show(tab, L);
    await toggleAdd();
    const dirty = checks();
    await click(sec('kasir'));
    expect(dialog()).toBeNull();
    expect(checks()).toBe(dirty);
  });

  it('super-admin tidak pernah dianggap berubah: pindah dari super-admin tanpa dialog', async () => {
    await kit.show(tab, L);
    await click(sec('super-admin'));
    expect(dialog()).toBeNull();
    expect(activeSec()).toBe('super-admin');
    await click(sec('gudang'));
    expect(dialog()).toBeNull();
    expect(activeSec()).toBe('gudang');
  });

  it('perubahan belum disimpan lalu pindah ke super-admin: tetap minta konfirmasi', async () => {
    await kit.show(tab, L);
    await toggleAdd();
    await click(sec('super-admin'));
    expect(dialog()).not.toBeNull();
    await click(dialogBtn('Buang & Pindah'));
    expect(activeSec()).toBe('super-admin');
  });

  it('klik ganda role tujuan saat dialog terbuka tidak membuka dialog kedua', async () => {
    await kit.show(tab, L);
    await toggleAdd();
    await click(sec('gudang'));
    await click(sec('gudang'));
    expect(dialogs().length).toBe(1);
    await click(dialogBtn('Batal'));
    expect(dialog()).toBeNull();
    expect(activeSec()).toBe('kasir');
  });

  it('setelah Simpan, perubahan dianggap tersimpan: pindah role tanpa dialog', async () => {
    await kit.show(tab, L);
    await toggleAdd();
    const save = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('Simpan Hak Akses'))!;
    await click(save);
    await settle();
    await click(sec('gudang'));
    expect(dialog()).toBeNull();
    expect(activeSec()).toBe('gudang');
  });

  it('Batal tidak menghapus perubahan dan pilihan sidebar tetap pada role asal', async () => {
    await kit.show(tab, L);
    await toggleAdd();
    const dirty = checks();
    await click(sec('gudang'));
    await click(dialogBtn('Batal'));
    expect(activeSec()).toBe('kasir');
    expect(checks()).toBe(dirty);
  });

  it('balapan: role tujuan dihapus di jendela lain saat dialog terbuka; Buang & Pindah tidak boleh memilih role hantu', async () => {
    await kit.show(tab, L);
    await toggleAdd();
    await click(sec('gudang'));
    expect(dialog()).not.toBeNull();
    // jendela Role menghapus 'gudang', lalu menyiarkan revisi roles
    rolesBody.roles = ALL_ROLES.filter(r => r.id !== 'gudang');
    await click(document.getElementById('bump-roles')!);
    await settle();
    await click(dialogBtn('Buang & Pindah'));
    await settle();
    expect(sec('gudang')).toBeNull();
    // pilihan aktif harus role yang masih ada di sidebar, bukan id yang sudah dihapus (tombol Simpan akan diam-diam tak berfungsi)
    expect(activeSec(), 'tidak ada role aktif di sidebar = selectedRoleId menunjuk role hantu').not.toBeNull();
  });
});
