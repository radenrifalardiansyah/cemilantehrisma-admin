// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard } from 'lucide-react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import WindowFrame from './WindowFrame';
import { makeArea, type WinState } from './window-reducer';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const item = { tab: 'pos', label: 'Kasir', Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 };
const win = (maximized: boolean): WinState => ({ tabId: 'pos', x: 10, y: 10, w: 900, h: 500, z: 1, minimized: false, maximized });
let host: HTMLDivElement; let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });

const fns = { onClose: vi.fn(), onMinimize: vi.fn(), onMaximize: vi.fn() };
const render = (maximized = false) => act(() => root.render(
  <WindowFrame win={win(maximized)} area={makeArea(1600, 900, 'mac')} item={item} focused zIndex={1}
    onFocus={() => {}} onMinimize={fns.onMinimize} onMaximize={fns.onMaximize} onClose={fns.onClose} onMove={() => {}} onResize={() => {}}>x</WindowFrame>,
));
const light = (c: string) => document.querySelector(`.dsk-tl .${c}`) as HTMLButtonElement;

describe('lampu jendela Mac: simbol saat hover', () => {
  it('tiap lampu punya simbol (svg aria-hidden) dan label aksesibel + aksi tetap bekerja', () => {
    render();
    for (const c of ['r', 'y', 'g']) { expect(light(c).querySelector('svg')?.getAttribute('aria-hidden')).toBe('true'); }
    expect(light('r').getAttribute('aria-label')).toBe('Tutup');
    act(() => light('r').click()); act(() => light('y').click()); act(() => light('g').click());
    expect(fns.onClose).toHaveBeenCalledTimes(1); expect(fns.onMinimize).toHaveBeenCalledTimes(1); expect(fns.onMaximize).toHaveBeenCalledTimes(1);
  });

  it('simbol lampu hijau berganti saat jendela maksimal', () => {
    render(false); const a = light('g').innerHTML;
    render(true); expect(light('g').innerHTML).not.toBe(a);
    expect(light('g').getAttribute('aria-label')).toBe('Pulihkan');
  });

  it('CSS: simbol tersembunyi sampai lampu itu sendiri di-hover (atau fokus), bukan seluruh grup', () => {
    const css = readFileSync(join(process.cwd(), 'src/components/desktop/desktop.css'), 'utf8');
    expect(css).toMatch(/\.dsk-tl button svg \{[^}]*opacity: 0/);
    expect(css).toMatch(/\.dsk-tl button:hover svg[^{]*\{[^}]*opacity: 1/);
    expect(css).not.toMatch(/\.dsk-tl:hover button svg/);
  });
});
