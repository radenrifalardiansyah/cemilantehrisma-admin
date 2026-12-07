// Perkakas tes bersama: render tab NYATA di dalam WindowFrame (jendela chrome) dengan fetch di-mock. Bukan file tes.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard } from 'lucide-react';
import { vi } from 'vitest';
import ToastProvider from '@/components/Toast';
import ConfirmProvider from '@/components/Confirm';
import WindowFrame, { type WindowChrome } from '@/components/desktop/WindowFrame';
import { makeArea, type WinState } from '@/components/desktop/window-reducer';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const noop = () => {};
const chrome: WindowChrome = { groups: [{ id: 'k', label: 'Menu', items: [{ tab: 'x', label: 'X', Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 }] }], openTabs: new Set(['x']), openCount: 1, collapsed: false, onToggleCollapsed: noop, onPick: noop, nav: { canBack: false, canForward: false, onBack: noop, onForward: noop } };

export interface Kit {
  show: (ui: ReactNode, opts?: { chrome?: boolean; width?: number; tab?: string; label?: string }) => Promise<void>;
  cleanup: () => void;
}
/** Panggil di beforeEach; `routes` memetakan path (tanpa host/query) ke JSON balasan, atau fungsi (url, init) -> {ok, body}. */
export function setupKit(routes: Record<string, unknown>): Kit {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
    const hit = routes[path];
    if (hit && typeof hit === 'object' && '__status' in (hit as object)) return { ok: false, status: (hit as { __status: number }).__status, json: async () => ({}) };
    return { ok: true, json: async () => hit ?? {} };
  }));
  const host = document.createElement('div'); document.body.appendChild(host);
  const root: Root = createRoot(host);
  return {
    async show(ui, opts = {}) {
      const win: WinState = { tabId: opts.tab ?? 'x', x: 10, y: 10, w: opts.width ?? 1200, h: 600, z: 1, minimized: false, maximized: false };
      await act(async () => {
        root.render(<ToastProvider><ConfirmProvider>
          <WindowFrame win={win} area={makeArea(1600, 900, 'mac')} item={{ tab: 'x', label: opts.label ?? 'Menu', Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 }} focused zIndex={1} chrome={opts.chrome === false ? undefined : chrome}
            onFocus={noop} onMinimize={noop} onMaximize={noop} onClose={noop} onMove={noop} onResize={noop}>{ui}</WindowFrame>
        </ConfirmProvider></ToastProvider>);
      });
      await act(async () => { await new Promise(r => setTimeout(r, 40)); });
    },
    cleanup() { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; vi.unstubAllGlobals(); },
  };
}
export const click = (el: Element) => act(async () => { (el as HTMLElement).click(); });
export const sec = (id: string) => document.querySelector<HTMLButtonElement>(`[data-sec="${id}"]`)!;
export const secLabel = (id: string) => sec(id)?.getAttribute('aria-label');
export const rowTexts = () => [...document.querySelectorAll('.fl-row')].map(r => r.textContent ?? '');
export const typeInto = (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
export const pickSelect = (sel: HTMLSelectElement, value: string) => act(async () => { sel.value = value; sel.dispatchEvent(new Event('change', { bubbles: true })); });
