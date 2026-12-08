// @vitest-environment jsdom
// Review Aisha: 'tagihan-admin-fee' butuh menu (hanya role 'admin'). Tanpa menu di chrome: tidak menunggu kerangka 2,5 detik; dengan menu: kerangka lalu sidebar isi.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard, Tag } from 'lucide-react';
import WindowFrame, { type WindowChrome } from './WindowFrame';
import { makeArea, type WinState } from './window-reducer';
import type { DesktopGroup } from './types';
import { useWindowSections } from '@/lib/WindowSectionsContext';
import { SECTION_TAB_IDS, SECTION_TABS_NEED_MENU, SECTIONS_GRACE_MS } from './section-tabs';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mk = (tab: string) => ({ tab, label: tab, Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 });
const win = (tabId: string): WinState => ({ tabId, x: 10, y: 10, w: 1100, h: 500, z: 1, minimized: false, maximized: false });
const mkChrome = (groups: DesktopGroup[]): WindowChrome => ({
  groups, openTabs: new Set(), openCount: 1, collapsed: false, onToggleCollapsed: () => {}, onPick: () => {},
  nav: { canBack: false, canForward: false, onBack: () => {}, onForward: () => {} },
});
const withoutMenu = mkChrome([{ id: 'g', label: 'G', items: [mk('pos'), mk('products')] }]);
const withMenu = mkChrome([{ id: 'g', label: 'G', items: [mk('tagihan-admin-fee'), mk('pos')] }]);
function Registers() {
  useWindowSections({ label: 'Filter Tagihan', groups: [{ id: 'a', items: [{ id: 'all', label: 'Semua', Icon: Tag }] }], activeId: 'all', onSelect: () => {} });
  return <p>isi</p>;
}
let host: HTMLDivElement; let root: Root;
beforeEach(() => { vi.useFakeTimers(); host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });
const render = (tab: string, chrome: WindowChrome, child: React.ReactNode) => act(() => root.render(
  <WindowFrame win={win(tab)} area={makeArea(1600, 900, 'mac')} item={mk(tab)} focused zIndex={1} chrome={chrome}
    onFocus={() => {}} onMinimize={() => {}} onMaximize={() => {}} onClose={() => {}} onMove={() => {}} onResize={() => {}}>{child}</WindowFrame>,
));
const nav = () => document.querySelector<HTMLElement>('nav.dsk-sb')!;

describe("WindowFrame: 'tagihan-admin-fee' (role admin) memakai SECTION_TABS_NEED_MENU", () => {
  it('terdaftar di kedua himpunan', () => {
    expect(SECTION_TAB_IDS.has('tagihan-admin-fee')).toBe(true);
    expect(SECTION_TABS_NEED_MENU.has('tagihan-admin-fee')).toBe(true);
  });
  it('pengguna tanpa menu itu: langsung daftar menu, tidak ada kerangka dan tidak menunggu batas 2,5 detik', () => {
    render('tagihan-admin-fee', withoutMenu, <p>kosong</p>);
    expect(document.querySelector('[data-kind="pending"]')).toBeNull();
    expect(document.querySelector('[data-menu-tab="pos"]')).not.toBeNull();
  });
  it('role admin (menu ada di chrome): kerangka dulu, lalu sidebar isi setelah tab mendaftar', () => {
    render('tagihan-admin-fee', withMenu, <p>memuat</p>);
    expect(nav().dataset.kind).toBe('pending');
    render('tagihan-admin-fee', withMenu, <Registers />);
    expect(nav().dataset.kind).toBe('sections');
    expect(document.querySelector('[data-sec="all"]')).not.toBeNull();
  });
  it('role admin tetapi tab tak kunjung mendaftar: kembali ke daftar menu setelah batas tunggu (tidak menggantung)', () => {
    render('tagihan-admin-fee', withMenu, <p>memuat</p>);
    act(() => { vi.advanceTimersByTime(SECTIONS_GRACE_MS + 10); });
    expect(document.querySelector('[data-kind="pending"]')).toBeNull();
    expect(document.querySelector('[data-menu-tab="pos"]')).not.toBeNull();
  });
  it('id laporan periode (product-report, stall-sales-report, stall-report) tidak butuh menu: tetap kerangka walau menunya tak ada di chrome', () => {
    for (const id of ['product-report', 'stall-sales-report', 'stall-report']) {
      expect(SECTION_TAB_IDS.has(id)).toBe(true);
      expect(SECTION_TABS_NEED_MENU.has(id)).toBe(false);
    }
    render('product-report', withoutMenu, <p>memuat</p>);
    expect(nav().dataset.kind).toBe('pending');
  });
});
