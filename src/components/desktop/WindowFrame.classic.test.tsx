// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LayoutDashboard } from 'lucide-react';
import WindowFrame, { type WindowChrome } from './WindowFrame';
import { makeArea, type WinState } from './window-reducer';
import type { DesktopGroup } from './types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const item = { tab: 'locations', label: 'Lokasi', Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 };
const groups: DesktopGroup[] = [{ id: 'mitra', label: 'Mitra', items: [item, { ...item, tab: 'pos', label: 'Kasir' }] }];
const win: WinState = { tabId: 'locations', x: 10, y: 10, w: 1100, h: 500, z: 1, minimized: false, maximized: false };
let host: HTMLDivElement; let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });

const chrome: WindowChrome = {
  groups, openTabs: new Set(['locations', 'pos']), openCount: 2, collapsed: false, onToggleCollapsed: () => {}, onPick: () => {},
  nav: { canBack: false, canForward: false, onBack: () => {}, onForward: () => {} },
};
const render = (c?: WindowChrome) => act(() => root.render(
  <WindowFrame win={win} area={makeArea(1600, 900, 'mac')} item={item} focused zIndex={1} chrome={c}
    onFocus={() => {}} onMinimize={() => {}} onMaximize={() => {}} onClose={() => {}} onMove={() => {}} onResize={() => {}}>
    <p>isi</p>
  </WindowFrame>,
));
const winEl = () => document.querySelector<HTMLElement>('.dsk-win')!;

describe('WindowFrame gaya klasik = bingkai lama', () => {
  it('anak langsung .dsk-win: .dsk-tb, .dsk-body, lalu 8 pegangan; tanpa .dsk-main, id, atau tabindex pada body', () => {
    render();
    const kids = [...winEl().children].map(c => c.className);
    expect(kids).toEqual(['dsk-tb', 'dsk-body', ...['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map(e => `dsk-rs ${e}`)]);
    expect(document.querySelector('.dsk-main')).toBeNull();
    const body = winEl().querySelector('.dsk-body')!;
    expect(body.hasAttribute('id')).toBe(false);
    expect(body.hasAttribute('tabindex')).toBe(false);
    expect(body.parentElement).toBe(winEl());
    expect(body.innerHTML).toBe('<p>isi</p>');
  });
  it('dengan chrome: .dsk-body dibungkus .dsk-main dan bilah status ada', () => {
    render(chrome);
    expect(winEl().querySelector(':scope > .dsk-main > .dsk-body')).not.toBeNull();
    expect(winEl().querySelector(':scope > .dsk-status')).not.toBeNull();
  });
  it('CSS: aturan .dsk-body polos persis seperti sebelum bingkai baru (tanpa min-width), min-width hanya di bawah .dsk-main', () => {
    const css = readFileSync(join(process.cwd(), 'src/components/desktop/desktop.css'), 'utf8');
    expect(css).toMatch(/^\.dsk-body \{ flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; \}$/m);
    expect(css).toMatch(/^\.dsk-main > \.dsk-body \{ min-width: 0; \}$/m);
  });
});

describe('WindowFrame: tautan "Lewati ke isi jendela"', () => {
  it('elemen pertama yang bisa difokus di sidebar; mengaktifkannya memindahkan fokus ke .dsk-body jendela itu', () => {
    render(chrome);
    const focusables = document.querySelectorAll<HTMLElement>('nav a[href], nav button, nav input');
    const skip = focusables[0] as HTMLAnchorElement;
    expect(skip.textContent).toBe('Lewati ke isi jendela');
    const body = winEl().querySelector<HTMLElement>('.dsk-body')!;
    expect(body.tabIndex).toBe(-1);
    expect(skip.getAttribute('href')).toBe(`#${body.id}`);
    expect(document.activeElement).not.toBe(body);
    act(() => { skip.focus(); skip.click(); });   // Enter pada tautan = klik
    expect(document.activeElement).toBe(body);
  });
  it('id body unik per jendela', () => {
    act(() => root.render(<>
      {[1, 2].map(n => (
        <WindowFrame key={n} win={{ ...win, tabId: n === 1 ? 'locations' : 'pos' }} area={makeArea(1600, 900, 'mac')} item={item} focused zIndex={n} chrome={chrome}
          onFocus={() => {}} onMinimize={() => {}} onMaximize={() => {}} onClose={() => {}} onMove={() => {}} onResize={() => {}}><p>x</p></WindowFrame>
      ))}
    </>));
    const ids = [...document.querySelectorAll('.dsk-body')].map(b => b.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });
});
