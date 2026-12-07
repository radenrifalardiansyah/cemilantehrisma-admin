// @vitest-environment jsdom
// Pengguna Finder: tombol mengikuti can(); Reset 2FA untuk akun lain. Tambahan hasil review.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import UsersTab from '@/components/tabs/UsersTab';
import { setupKit, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const USERS = [
  { username: 'admin', email: 'a@x.id', role: 'super-admin', twoFactor: true },
  { username: 'kasir1', email: 'k@x.id', role: 'kasir', twoFactor: true },
];
const ROLES = [{ id: 'super-admin', name: 'Super Admin' }, { id: 'kasir', name: 'Kasir' }];
let kit: Kit;
beforeEach(() => { kit = setupKit({ '/api/users': { users: USERS }, '/api/roles': { roles: ROLES } }); });
afterEach(() => kit.cleanup());
const rowOf = (t: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(t))!;

describe('Pengguna Finder: izin', () => {
  it('hanya izin edit: tanpa checkbox/Hapus/pilih-semua; Edit dan Reset 2FA (akun lain) ada', async () => {
    await kit.show(<UsersTab creds="x" currentUsername="admin" can={a => a === 'edit'} />, { label: 'Pengguna' });
    const r = rowOf('kasir1');
    expect(r.querySelector('[aria-label^="Pilih "]')).toBeNull();
    expect(r.querySelector('[aria-label^="Hapus"]')).toBeNull();
    expect(r.querySelector('[aria-label="Edit"]')).not.toBeNull();
    expect(r.querySelector('[aria-label="Reset 2FA"]')).not.toBeNull();
    expect(document.querySelector('[aria-label="Pilih semua di halaman ini"]')).toBeNull();
  });
  it('hanya izin hapus: tanpa Edit/Reset 2FA; Hapus akun lain aktif', async () => {
    await kit.show(<UsersTab creds="x" currentUsername="admin" can={a => a === 'delete'} />, { label: 'Pengguna' });
    const r = rowOf('kasir1');
    expect(r.querySelector('[aria-label="Edit"]')).toBeNull();
    expect(r.querySelector('[aria-label="Reset 2FA"]')).toBeNull();
    expect(r.querySelector<HTMLButtonElement>('[aria-label="Hapus kasir1"]')!.disabled).toBe(false);
  });
});
