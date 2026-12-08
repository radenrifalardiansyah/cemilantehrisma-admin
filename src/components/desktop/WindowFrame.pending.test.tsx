// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard, Tag } from 'lucide-react';
import WindowFrame, { type WindowChrome } from './WindowFrame';
import { makeArea, type WinState } from './window-reducer';
import type { DesktopGroup } from './types';
import { useWindowSections } from '@/lib/WindowSectionsContext';
import { SECTIONS_GRACE_MS } from './section-tabs';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mk = (tab: string) => ({ tab, label: tab, Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 });
const groups: DesktopGroup[] = [{ id: 'g', label: 'G', items: [mk('products'), mk('pos'), mk('opname-report')] }];
const win = (tabId: string): WinState => ({ tabId, x: 10, y: 10, w: 1100, h: 500, z: 1, minimized: false, maximized: false });
const chrome: WindowChrome = {
  groups, openTabs: new Set(['products']), openCount: 1, collapsed: false, onToggleCollapsed: () => {}, onPick: () => {},
  nav: { canBack: false, canForward: false, onBack: () => {}, onForward: () => {} },
};
function Registers() {
  useWindowSections({ label: 'Filter Produk', groups: [{ id: 'a', items: [{ id: 'all', label: 'Semua', Icon: Tag }] }], activeId: 'all', onSelect: () => {} });
  return <p>isi</p>;
}
let host: HTMLDivElement; let root: Root;
beforeEach(() => { vi.useFakeTimers(); host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });
const render = (tab: string, child: React.ReactNode) => act(() => root.render(
  <WindowFrame win={win(tab)} area={makeArea(1600, 900, 'mac')} item={mk(tab)} focused zIndex={1} chrome={chrome}
    onFocus={() => {}} onMinimize={() => {}} onMaximize={() => {}} onClose={() => {}} onMove={() => {}} onResize={() => {}}>{child}</WindowFrame>,
));
const nav = () => document.querySelector<HTMLElement>('nav.dsk-sb')!;

describe('sidebar jendela: kerangka selama tab lazy belum mendaftar', () => {
  it('tab terdaftar yang belum mendaftar: kerangka (bukan daftar menu), lalu isi menu setelah mendaftar', () => {
    render('products', <p>memuat</p>);
    expect(nav().dataset.kind).toBe('pending'); expect(document.querySelector('[data-menu-tab]')).toBeNull();
    render('products', <Registers />);
    expect(nav().dataset.kind).toBe('sections'); expect(document.querySelector('[data-sec="all"]')).not.toBeNull();
  });
  it('lewat batas tunggu tanpa mendaftar: kembali ke daftar menu', () => {
    render('products', <p>memuat</p>);
    act(() => { vi.advanceTimersByTime(SECTIONS_GRACE_MS + 10); });
    expect(nav().dataset.kind).not.toBe('pending'); expect(document.querySelector('[data-menu-tab="pos"]')).not.toBeNull();
  });
  it('tab yang memang tidak mendaftar: langsung daftar menu, tanpa kerangka', () => {
    render('opname-report', <p>isi</p>);
    expect(document.querySelector('[data-kind="pending"]')).toBeNull(); expect(document.querySelector('[data-menu-tab="pos"]')).not.toBeNull();
  });
  it('tab yang hanya mendaftar untuk pemilik menunya (Admin Fee): menu tidak ada di chrome -> langsung daftar menu; ada -> kerangka', () => {
    render('admin-fee', <p>kosong</p>);
    expect(document.querySelector('[data-kind="pending"]')).toBeNull(); expect(document.querySelector('[data-menu-tab="pos"]')).not.toBeNull();
    const withMenu: WindowChrome = { ...chrome, groups: [{ id: 'g', label: 'G', items: [mk('admin-fee'), mk('pos')] }] };
    act(() => root.render(
      <WindowFrame win={win('admin-fee')} area={makeArea(1600, 900, 'mac')} item={mk('admin-fee')} focused zIndex={1} chrome={withMenu}
        onFocus={() => {}} onMinimize={() => {}} onMaximize={() => {}} onClose={() => {}} onMove={() => {}} onResize={() => {}}><p>memuat</p></WindowFrame>,
    ));
    expect(nav().dataset.kind).toBe('pending');
  });
});
