// @vitest-environment jsdom
// Sidebar jendela berisi sub-tab: Bahan Baku (tab NYATA di dalam WindowFrame, fetch di-mock).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard } from 'lucide-react';
import ToastProvider from '@/components/Toast';
import ConfirmProvider from '@/components/Confirm';
import WindowFrame, { type WindowChrome } from '@/components/desktop/WindowFrame';
import { makeArea, type WinState } from '@/components/desktop/window-reducer';
import MaterialsTab from '@/components/tabs/MaterialsTab';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement; let root: Root;
beforeEach(() => {
  localStorage.clear();
  // Respons generik: properti apa pun berisi larik kosong (settings = objek kosong).
  const body = new Proxy({} as Record<string, unknown>, { get: (_t, k) => (k === 'settings' ? {} : []) });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => body })));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

const noop = () => {};
const chrome: WindowChrome = { groups: [{ id: 'k', label: 'Menu', items: [{ tab: 'x', label: 'X', Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 }] }], openTabs: new Set(['x']), openCount: 1, collapsed: false, onToggleCollapsed: noop, onPick: noop, nav: { canBack: false, canForward: false, onBack: noop, onForward: noop } };

const show = async (ui: ReactNode, label: string, opts: { chrome?: boolean; width?: number } = {}) => {
  const win: WinState = { tabId: 'x', x: 10, y: 10, w: opts.width ?? 1200, h: 600, z: 1, minimized: false, maximized: false };
  const item = { tab: 'x', label, Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 };
  await act(async () => {
    root.render(<ToastProvider><ConfirmProvider>
      <WindowFrame win={win} area={makeArea(1600, 900, 'mac')} item={item} focused zIndex={1} chrome={opts.chrome === false ? undefined : chrome}
        onFocus={noop} onMinimize={noop} onMaximize={noop} onClose={noop} onMove={noop} onResize={noop}>{ui}</WindowFrame>
    </ConfirmProvider></ToastProvider>);
  });
  await act(async () => { await new Promise(r => setTimeout(r, 60)); });
};
const click = (el: Element) => act(async () => { (el as HTMLElement).click(); });
const sec = (id: string) => document.querySelector<HTMLButtonElement>(`[data-sec="${id}"]`)!;
const title = () => document.querySelector('.dsk-title')!.textContent;
const labels = (nav: string) => [...document.querySelector(`nav[aria-label="${nav}"]`)!.querySelectorAll('.lbl')].map(l => l.textContent);
const pills = (name: string) => [...document.querySelectorAll('button')].filter(b => b.textContent?.trim() === name && !b.closest('nav'));
const counts = (nav: string) => document.querySelector(`nav[aria-label="${nav}"]`)!.querySelectorAll('.cnt, .dsk-sb-c').length;

const LABEL = 'Bahan Baku'; const NAV = 'Sub-menu Bahan Baku';
const IDS = ['stok', 'belanja', 'pembelian', 'hutang'];
const NAMES = ['Stok', 'Daftar Belanja', 'Pembelian', 'Hutang Supplier'];
const SECOND = 1;
const ui = () => <MaterialsTab creds="x" />;

describe('Bahan Baku: sub-tab di sidebar jendela', () => {
  it('sidebar berisi sub-tab, pill tersembunyi, klik mengganti sub-tab dan judul', async () => {
    await show(ui(), LABEL);
    expect(labels(NAV)).toEqual(NAMES);
    expect(counts(NAV)).toBe(0);
    expect(pills(NAMES[SECOND])).toHaveLength(0);
    expect(sec(IDS[0]).getAttribute('aria-current')).toBe('true');
    expect(title()).toBe(`${LABEL} / ${NAMES[0]}`);
    await click(sec(IDS[SECOND]));
    expect(sec(IDS[SECOND]).getAttribute('aria-current')).toBe('true');
    expect(sec(IDS[0]).getAttribute('aria-current')).toBeNull();
    expect(title()).toBe(`${LABEL} / ${NAMES[SECOND]}`);
  });
  it('Klasik: pill tampil, tanpa sidebar isi', async () => {
    await show(ui(), LABEL, { chrome: false });
    expect(pills(NAMES[SECOND]).length).toBeGreaterThan(0);
    expect(document.querySelector('[data-sec]')).toBeNull();
  });
  it('sidebar tersembunyi (sempit): pill tampil lagi dan bisa ganti sub-tab', async () => {
    await show(ui(), LABEL, { width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    expect(pills(NAMES[SECOND])).toHaveLength(1);
    await click(pills(NAMES[SECOND])[0]);
    expect((pills(NAMES[SECOND])[0].className + pills(NAMES[SECOND])[0].getAttribute('style')).match(/active|white|surface\)/)).toBeTruthy();
  });
});

describe('Bahan Baku: openSubTab dari luar tetap berfungsi dengan sidebar', () => {
  it('openSubTab=hutang memilih sub-tab Hutang Supplier di sidebar dan memanggil onSubTabOpened', async () => {
    const opened = vi.fn();
    await show(<MaterialsTab creds="x" openSubTab="hutang" onSubTabOpened={opened} />, LABEL);
    expect(opened).toHaveBeenCalled();
    expect(sec('hutang').getAttribute('aria-current')).toBe('true');
    expect(title()).toBe(`${LABEL} / Hutang Supplier`);
  });
  it('perubahan openSubTab setelah mount ikut berpindah (Klasik: pill aktif)', async () => {
    const opened = vi.fn();
    await show(<MaterialsTab creds="x" openSubTab={null} onSubTabOpened={opened} />, LABEL);
    expect(sec('stok').getAttribute('aria-current')).toBe('true');
    await show(<MaterialsTab creds="x" openSubTab="pembelian" onSubTabOpened={opened} />, LABEL);
    expect(sec('pembelian').getAttribute('aria-current')).toBe('true');
    expect(opened).toHaveBeenCalledTimes(1);
  });
});
