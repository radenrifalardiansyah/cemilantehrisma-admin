// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard } from 'lucide-react';
import WindowFrame, { type WindowChrome } from './WindowFrame';
import { makeArea, type WinState } from './window-reducer';
import type { DesktopGroup } from './types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const item = { tab: 'locations', label: 'Lokasi', Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 };
const other = { tab: 'pos', label: 'Kasir', Icon: LayoutDashboard, color: '#0284C7', windowed: true, badge: 0 };
const groups: DesktopGroup[] = [{ id: 'mitra', label: 'Mitra', items: [item, other] }];
const win = (w: number, over: Partial<WinState> = {}): WinState => ({ tabId: 'locations', x: 10, y: 10, w, h: 500, z: 1, minimized: false, maximized: false, ...over });
let host: HTMLDivElement; let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });

const fns = { onClose: vi.fn(), onMinimize: vi.fn(), onMaximize: vi.fn(), onPick: vi.fn(), onBack: vi.fn(), onForward: vi.fn(), onToggle: vi.fn() };
const chrome = (over: Partial<WindowChrome> = {}): WindowChrome => ({
  groups, openTabs: new Set(['locations', 'pos']), openCount: 2, collapsed: false, onToggleCollapsed: fns.onToggle, onPick: fns.onPick,
  nav: { canBack: true, canForward: false, onBack: fns.onBack, onForward: fns.onForward }, ...over,
});
const render = (w: number, c?: WindowChrome, over: Partial<WinState> = {}) => act(() => root.render(
  <WindowFrame win={win(w, over)} area={makeArea(1600, 900, 'mac')} item={item} focused zIndex={1} chrome={c}
    onFocus={() => {}} onMinimize={fns.onMinimize} onMaximize={fns.onMaximize} onClose={fns.onClose} onMove={() => {}} onResize={() => {}}>
    <p data-testid="isi">isi</p>
  </WindowFrame>,
));
const q = (sel: string) => document.querySelector<HTMLElement>(sel);
const winEl = () => q('.dsk-win')!;

describe('WindowFrame: bingkai Finder/Explorer', () => {
  beforeEach(() => Object.values(fns).forEach(f => f.mockClear()));

  it('gaya klasik (tanpa chrome): tanpa sidebar, tombol mundur/maju, dan bilah status', () => {
    render(1100);
    expect(winEl().dataset.chrome).toBe('classic');
    expect(q('nav')).toBeNull(); expect(q('.dsk-nav')).toBeNull(); expect(q('.dsk-status')).toBeNull();
    expect(q('[data-testid="isi"]')).not.toBeNull();
  });

  it('lebar: >= 900 penuh, 760-899 ringkas, < 760 tersembunyi (tanpa kehilangan isi)', () => {
    render(1100, chrome()); expect(winEl().dataset.sb).toBe('full'); expect(q('nav')!.dataset.mode).toBe('full');
    render(850, chrome()); expect(winEl().dataset.sb).toBe('compact'); expect(q('nav')!.dataset.mode).toBe('compact');
    render(700, chrome()); expect(winEl().dataset.sb).toBe('hidden'); expect(q('nav')).toBeNull();
    expect(q('[data-testid="isi"]')).not.toBeNull();
  });

  it('sidebar menyorot menu jendela ini dan klik item memanggil onPick sekali', () => {
    render(1100, chrome());
    expect(q('nav [aria-current="page"]')!.dataset.menuTab).toBe('locations');
    act(() => q('nav [data-menu-tab="pos"]')!.click());
    expect(fns.onPick).toHaveBeenCalledTimes(1);
    expect(fns.onPick).toHaveBeenCalledWith(other);
  });

  it('tombol lipat: berlabel + aria-expanded, memanggil callback; dilipat = ringkas; tak ada di jendela sempit', () => {
    render(1100, chrome());
    const t = q('.dsk-nav button[aria-expanded]')!;
    expect(t.getAttribute('aria-label')).toBe('Ciutkan sidebar'); expect(t.getAttribute('aria-expanded')).toBe('true');
    act(() => t.click()); expect(fns.onToggle).toHaveBeenCalledTimes(1);
    render(1100, chrome({ collapsed: true }));
    expect(winEl().dataset.sb).toBe('compact');
    expect(q('.dsk-nav button[aria-expanded]')!.getAttribute('aria-label')).toBe('Perluas sidebar');
    render(850, chrome()); expect(q('.dsk-nav button[aria-expanded]')).toBeNull();
  });

  it('mundur/maju: nonaktif sesuai riwayat dan memanggil callback', () => {
    render(1100, chrome());
    const back = q('.dsk-nav [aria-label="Mundur"]') as HTMLButtonElement; const fwd = q('.dsk-nav [aria-label="Maju"]') as HTMLButtonElement;
    expect(back.disabled).toBe(false); expect(fwd.disabled).toBe(true);
    act(() => back.click()); expect(fns.onBack).toHaveBeenCalledTimes(1);
    act(() => fwd.click()); expect(fns.onForward).not.toHaveBeenCalled();
  });

  it('bilah status memuat nama menu dan jumlah jendela terbuka', () => {
    render(1100, chrome({ openCount: 3 }));
    expect(q('.dsk-status')!.textContent).toBe('Lokasi · 3 jendela terbuka');
  });

  it('lampu jendela dan kontrol tetap berfungsi dengan chrome; slot topbar tetap ada', () => {
    render(1100, chrome());
    act(() => q('.dsk-tl .r')!.click()); act(() => q('.dsk-tl .y')!.click()); act(() => q('.dsk-tl .g')!.click());
    expect(fns.onClose).toHaveBeenCalledTimes(1); expect(fns.onMinimize).toHaveBeenCalledTimes(1); expect(fns.onMaximize).toHaveBeenCalledTimes(1);
    expect(q('.dsk-tbslot')).not.toBeNull();
    expect(q('.dsk-tb')!.getAttribute('data-drag')).toBe('move');
    expect(q('nav')!.closest('.dsk-tb')).toBeNull();     // sidebar di luar titlebar: tidak ikut area geser
  });
});
