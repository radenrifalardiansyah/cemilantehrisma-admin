// @vitest-environment jsdom
// Sidebar jendela berisi filter jenis produk: Kasir Lapak (tab NYATA di dalam WindowFrame, fetch di-mock).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard } from 'lucide-react';
import ToastProvider from '@/components/Toast';
import ConfirmProvider from '@/components/Confirm';
import WindowFrame, { type WindowChrome } from '@/components/desktop/WindowFrame';
import { makeArea, type WinState } from '@/components/desktop/window-reducer';
import KasirLapakTab from '@/components/tabs/KasirLapakTab';

vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement; let root: Root;
beforeEach(() => {
  localStorage.clear();
  const stall = { id: 's1', code: 'L1', name: 'Lapak 1', address: '', warehouseId: 'w1', invoicePrefix: 'L', walletBalance: 0, shift: { id: 'sh', stallId: 's1', openedBy: 'u', openingBalance: 0, openedAt: null, status: 'open' } };
  const items = [
    { kind: 'own', productId: 'p1', name: 'Keripik Toko', code: 'K1', unit: 'pcs', price: 1000, stock: 5 },
    { kind: 'consign', productId: 'p2', name: 'Kue Titipan', code: 'T1', unit: 'pcs', price: 2000, stock: 5, consignorName: 'Bu Ani' },
    { kind: 'consign', productId: 'p3', name: 'Roti Titipan', code: 'T2', unit: 'pcs', price: 3000, stock: 5, consignorName: 'Bu Ani' },
  ];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
    ok: true,
    json: async () => url.includes('/stalls') ? { stalls: [stall] } : url.includes('/catalog') ? { items, hasWarehouse: true } : url.includes('/store') ? { store: { name: 'Toko' } } : {},
  })));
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


const LABEL = 'Kasir Lapak'; const NAV = 'Filter Kasir Lapak';
const IDS = ['all', 'consign', 'own'];
const NAMES = ['Semua', 'Titipan', 'Produk Toko'];
const ui = () => <KasirLapakTab creds="x" can={() => true} />;
const cartText = () => document.body.textContent ?? '';
const addOwn = () => act(async () => { [...document.querySelectorAll<HTMLElement>('.card')].find(e => e.textContent?.includes('Keripik Toko') && !e.textContent.includes('Kue'))?.click(); });

describe('Kasir Lapak: filter jenis produk di sidebar jendela', () => {
  it('grup "Jenis produk" dengan hitungan, aktif Semua, toggle lama tersembunyi', async () => {
    await show(ui(), LABEL);
    expect(labels(NAV)).toEqual(NAMES);
    expect(document.querySelector(`nav[aria-label="${NAV}"]`)!.textContent).toContain('Jenis produk');
    expect([IDS[0], IDS[1], IDS[2]].map(id => sec(id).textContent)).toEqual(['Semua3', 'Titipan2', 'Produk Toko1']);
    expect(pills('Produk Toko')).toHaveLength(0);
    expect(sec('all').getAttribute('aria-current')).toBe('true');
    expect(title()).toBe(`${LABEL} / Semua`);
  });
  it('klik mengganti kind: katalog terfilter dan aria-current pindah', async () => {
    await show(ui(), LABEL);
    expect(cartText()).toContain('Keripik Toko');
    await click(sec('consign'));
    expect(sec('consign').getAttribute('aria-current')).toBe('true');
    expect(sec('all').getAttribute('aria-current')).toBeNull();
    expect(title()).toBe(`${LABEL} / Titipan`);
    expect(cartText()).toContain('Kue Titipan');
    expect(cartText()).not.toContain('Keripik Toko');
    await click(sec('own'));
    expect(cartText()).toContain('Keripik Toko');
    expect(cartText()).not.toContain('Kue Titipan');
  });
  it('keranjang tidak berubah saat kind diganti', async () => {
    await show(ui(), LABEL);
    await addOwn();
    expect(cartText()).toContain('(1 pcs)');
    await click(sec('consign'));
    expect(cartText()).toContain('(1 pcs)');
    await click(sec('all'));
    expect(cartText()).toContain('(1 pcs)');
  });
  it('Klasik: toggle tampil, tanpa sidebar isi', async () => {
    await show(ui(), LABEL, { chrome: false });
    expect(pills('Produk Toko').length).toBeGreaterThan(0);
    expect(document.querySelector('[data-sec]')).toBeNull();
    await click(pills('Titipan')[0]);
    expect(cartText()).toContain('Kue Titipan');
    expect(cartText()).not.toContain('Keripik Toko');
  });
  it('sidebar tersembunyi (sempit): toggle tampil lagi dan bisa ganti kind', async () => {
    await show(ui(), LABEL, { width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    expect(pills('Produk Toko')).toHaveLength(1);
    await click(pills('Produk Toko')[0]);
    expect(cartText()).not.toContain('Kue Titipan');
  });
});
