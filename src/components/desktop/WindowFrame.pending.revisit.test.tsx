// @vitest-environment jsdom
// Review batch 3: batas tunggu (graceDone) disimpan per tabId dan tak pernah direset, jadi membuka KEMBALI tab yang pernah melewati batas
// (A -> tab lain -> A) kehilangan kerangka: daftar menu berkedip lagi sebelum tab mendaftar.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard, Tag } from 'lucide-react';
import WindowFrame, { type WindowChrome } from './WindowFrame';
import { makeArea, type WinState } from './window-reducer';
import type { DesktopGroup } from './types';
import { useWindowSections } from '@/lib/WindowSectionsContext';
import { SECTIONS_GRACE_MS } from './section-tabs';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mk = (tab: string) => ({ tab, label: tab, Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 });
const groups: DesktopGroup[] = [{ id: 'g', items: [mk('products'), mk('pos')], label: 'G' }];
const win = (tabId: string): WinState => ({ tabId, x: 10, y: 10, w: 1100, h: 500, z: 1, minimized: false, maximized: false });
const chrome: WindowChrome = {
  groups, openTabs: new Set(['products']), openCount: 1, collapsed: false, onToggleCollapsed: () => {}, onPick: () => {},
  nav: { canBack: false, canForward: false, onBack: () => {}, onForward: () => {} },
};
/** Tab lazy: mendaftar baru setelah `delay` ms (meniru chunk/data yang lambat). */
function LateRegisters({ delay }: { delay: number }) {
  const [ready, setReady] = useState(false);
  useEffect(() => { const t = setTimeout(() => setReady(true), delay); return () => clearTimeout(t); }, [delay]);
  return ready ? <Registers /> : <p>memuat</p>;
}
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
const kind = () => document.querySelector<HTMLElement>('nav.dsk-sb')!.dataset.kind;

describe('kerangka sidebar: buka kembali tab yang pernah melewati batas tunggu', () => {
  it('A (lambat, lewat batas) -> tab lain yang mendaftar -> A lagi: kerangka tampil lagi selama A belum mendaftar', () => {
    render('products', <LateRegisters delay={SECTIONS_GRACE_MS + 500} />);
    act(() => { vi.advanceTimersByTime(SECTIONS_GRACE_MS + 10); });
    expect(kind()).toBeUndefined();                                 // batas lewat -> daftar menu (perilaku yang dirancang)
    act(() => { vi.advanceTimersByTime(600); });
    expect(kind()).toBe('sections');                               // akhirnya mendaftar
    render('pos', <Registers />);                                  // tab lain
    render('products', <LateRegisters delay={500} />);             // buka kembali, kini mendaftar setelah 500 ms
    expect(kind()).toBe('pending');                                // diharapkan kerangka, bukan daftar menu
  });
});
