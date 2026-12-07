// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, useContext } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard } from 'lucide-react';
import WindowFrame, { type WindowChrome } from './WindowFrame';
import { makeArea, type WinState } from './window-reducer';
import { ListChromeContext } from '@/lib/ListChromeContext';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const item = { tab: 'wallets', label: 'Dompet', Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 };
const win: WinState = { tabId: 'wallets', x: 10, y: 10, w: 1100, h: 500, z: 1, minimized: false, maximized: false };
const noop = () => {};
const base: WindowChrome = { groups: [], openTabs: new Set(), openCount: 1, collapsed: false, onToggleCollapsed: noop, onPick: noop, nav: { canBack: false, canForward: false, onBack: noop, onForward: noop } };
const Probe = () => <i data-testid="v">{String(useContext(ListChromeContext))}</i>;

let host: HTMLDivElement; let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const val = (chrome?: WindowChrome) => {
  act(() => root.render(
    <WindowFrame win={win} area={makeArea(1600, 900, 'mac')} item={item} focused zIndex={1} chrome={chrome} onFocus={noop} onMinimize={noop} onMaximize={noop} onClose={noop} onMove={noop} onResize={noop}><Probe /></WindowFrame>,
  ));
  return document.querySelector('[data-testid="v"]')!.textContent;
};

describe('WindowFrame menyediakan ListChromeContext', () => {
  it('Klasik = null; finder/explorer sesuai chrome.style; tanpa style = finder', () => {
    expect(val(undefined)).toBe('null');
    expect(val({ ...base, style: 'explorer' })).toBe('explorer');
    expect(val({ ...base, style: 'finder' })).toBe('finder');
    expect(val(base)).toBe('finder');
  });
});
