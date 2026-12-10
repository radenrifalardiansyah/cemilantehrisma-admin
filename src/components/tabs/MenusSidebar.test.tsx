// @vitest-environment jsdom
// Struktur Menu (menu menus): sidebar jendela berisi satu item per Modul (jumlah menu) dan lompat ke kartu modulnya. Murni navigasi; Klasik/tanpa chrome tidak berubah.
import { afterEach, describe, expect, it, vi } from 'vitest';
import MenusTab from '@/components/tabs/MenusTab';
import { SECTION_TAB_IDS } from '@/components/desktop/section-tabs';
import { setupKit, click, sec, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const mod = (id: string, name: string, order: number) => ({ id, name, order, isActive: true });
const menu = (id: string, moduleId: string, label: string, order: number) => ({ id, moduleId, parentId: null, featureKey: 'orders', label, icon: 'Package', order, isActive: true, isFolder: false });
const routes = { '/api/menus': {
  modules: [mod('m1', 'Penjualan', 0), mod('m2', 'Gudang', 1)],
  menus: [menu('a', 'm1', 'Pesanan', 0), menu('b', 'm1', 'Produk', 1), menu('c', 'm2', 'Stok', 0)],
} };
const L = { tab: 'menus', label: 'Struktur Menu' };
const ui = <MenusTab creds="x" can={() => true} />;
const ids = () => [...document.querySelectorAll('[data-sec]')].map(b => b.getAttribute('data-sec'));
const card = (id: string) => document.querySelector<HTMLElement>(`[data-menu-mod="${id}"]`)!;

let kit: Kit | undefined;
const mount = async (opts: Parameters<Kit['show']>[1] = L) => { kit = setupKit(routes); await kit.show(ui, opts); };
afterEach(() => { kit?.cleanup(); kit = undefined; vi.restoreAllMocks(); });

describe('Struktur Menu: sidebar', () => {
  it('terdaftar di SECTION_TAB_IDS', () => { expect(SECTION_TAB_IDS.has('menus')).toBe(true); });
  it('sidebar Modul terdaftar (bukan daftar menu), satu item per modul dengan jumlah menu', async () => {
    await mount();
    expect(document.querySelector('nav[aria-label="Modul Struktur Menu"]')).not.toBeNull();
    expect(document.querySelector('[data-menu-tab]')).toBeNull();
    expect(ids()).toEqual(['m1', 'm2']);
    expect(sec('m1').textContent).toContain('Penjualan');
    expect(sec('m1').textContent).toContain('2');
    expect(sec('m2').textContent).toContain('1');
    expect(sec('m1').getAttribute('aria-current')).toBeTruthy();
  });
  it('klik item memanggil scrollIntoView pada kartu modul yang benar dan menandai item aktif', async () => {
    await mount();
    const calls: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { calls.push(this); };
    await click(sec('m2'));
    expect(calls).toEqual([card('m2')]);
    expect(sec('m2').getAttribute('aria-current')).toBeTruthy();
    expect(sec('m1').getAttribute('aria-current')).toBeFalsy();
  });
  it('semua kartu modul tetap tampil; Klasik tanpa chrome tidak punya sidebar', async () => {
    await mount();
    expect(card('m1')).not.toBeNull(); expect(card('m2')).not.toBeNull();
    kit!.cleanup();
    kit = setupKit(routes); await kit.show(ui, { ...L, chrome: false });
    expect(document.querySelector('nav[aria-label="Modul Struktur Menu"]')).toBeNull();
    expect(card('m1')).not.toBeNull(); expect(card('m2')).not.toBeNull();
  });
});
