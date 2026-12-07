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
const other = { tab: 'pos', label: 'Kasir', Icon: LayoutDashboard, color: '#0284C7', windowed: true, badge: 2 };
const groups: DesktopGroup[] = [{ id: 'mitra', label: 'Mitra', items: [item, other] }];
const win = (w: number): WinState => ({ tabId: 'locations', x: 10, y: 10, w, h: 500, z: 1, minimized: false, maximized: false });
let host: HTMLDivElement; let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });

const onMaximize = vi.fn();
const chrome: WindowChrome = {
  groups, openTabs: new Set(['locations', 'pos']), openCount: 2, collapsed: false, onToggleCollapsed: () => {}, onPick: () => {},
  nav: { canBack: true, canForward: true, onBack: () => {}, onForward: () => {} },
};
const render = (w: number) => act(() => root.render(
  <WindowFrame win={win(w)} area={makeArea(1600, 900, 'mac')} item={item} focused zIndex={1} chrome={chrome}
    onFocus={() => {}} onMinimize={() => {}} onMaximize={onMaximize} onClose={() => {}} onMove={() => {}} onResize={() => {}}>
    <p>isi</p>
  </WindowFrame>,
));
const q = (sel: string) => document.querySelector<HTMLElement>(sel)!;
const fire = (el: Element, type: string) => act(() => { el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 50, clientY: 20 })); });

describe('WindowFrame: tombol mundur/maju/lipat di titlebar tidak ikut perilaku titlebar', () => {
  beforeEach(() => onMaximize.mockClear());

  it.each(['Mundur', 'Maju', 'Ciutkan sidebar'])('tekan pointer pada tombol "%s" tidak memulai geser jendela', label => {
    render(1100);
    fire(q(`.dsk-nav [aria-label="${label}"]`), 'pointerdown');
    expect(q('.dsk-tb').dataset.dragging).toBe('false');
  });

  it.each(['Mundur', 'Maju', 'Ciutkan sidebar'])('dobel-klik cepat pada tombol "%s" tidak memaksimalkan jendela', label => {
    render(1100);
    fire(q(`.dsk-nav [aria-label="${label}"]`), 'dblclick');
    expect(onMaximize).not.toHaveBeenCalled();
  });

  it('kontrol: dobel-klik pada area kosong titlebar tetap memaksimalkan', () => {
    render(1100);
    fire(q('.dsk-title'), 'dblclick');
    expect(onMaximize).toHaveBeenCalledTimes(1);
  });
});

describe('WindowSidebar (mode ringkas) aksesibilitas', () => {
  it('baris menu yang jendelanya terbuka tetap diumumkan "terbuka" dan badge-nya terbaca pada mode ringkas', () => {
    render(850);
    expect(q('nav').dataset.mode).toBe('compact');
    const name = q('nav [data-menu-tab="pos"]').getAttribute('aria-label') ?? q('nav [data-menu-tab="pos"]').textContent ?? '';
    expect(name).toMatch(/Kasir/);
    expect(name).toMatch(/terbuka/);
    expect(name).toMatch(/2/);
  });
});
