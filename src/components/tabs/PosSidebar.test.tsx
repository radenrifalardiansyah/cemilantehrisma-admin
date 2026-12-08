// @vitest-environment jsdom
// Sidebar jendela Kasir: filter Kategori. PosTab NYATA, dihubungkan seperti AppShell (host stabil + PosHostMount + Provider), fetch di-mock.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard } from 'lucide-react';
import ToastProvider from '@/components/Toast';
import ConfirmProvider from '@/components/Confirm';
import WindowFrame, { type WindowChrome } from '@/components/desktop/WindowFrame';
import PosHostMount, { posSectionsContext } from '@/components/desktop/PosHostMount';
import { makeArea, type WinState } from '@/components/desktop/window-reducer';
import { WindowSectionsContext, type WindowSectionsHost } from '@/lib/WindowSectionsContext';
import type { PosCategory_Entry, PosProduct } from '@/lib/pos-types';
import PosTab from '@/components/tabs/PosTab';

vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cats: PosCategory_Entry[] = [
  { id: 'keripik', label: 'Keripik', emoji: '🥔' },
  { id: 'kue', label: 'Kue', emoji: '🍰' },
  { id: 'kosong', label: 'Kosong', emoji: '📦' },
];
const prod = (id: string, name: string, category: string, extra: Partial<PosProduct> = {}): PosProduct =>
  ({ id, name, price: 1000, emoji: '', imageUrls: [], category, stock: '', bgColor: '', weight: '', stockQty: 9, ...extra });
const products = [prod('p1', 'Keripik Pedas', 'keripik'), prod('p2', 'Keripik Manis', 'keripik'), prod('p3', 'Kue Lapis', 'kue'), prod('p4', 'Kue Tersembunyi', 'kue', { published: false })];

let storeStall: { id: string; name: string } | null = null;
let host: HTMLDivElement; let root: Root;
beforeEach(() => {
  localStorage.clear(); storeStall = null;
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
    ok: true,
    json: async () => url.includes('/consign-catalog') ? { storeStall, items: [] } : url.includes('/pos/shifts') ? { shift: null } : url.includes('/po-periods') ? { period: null } : url.includes('/pos/held') ? { held: [] } : url.includes('/wallets') ? { wallets: [], balances: {} } : {},
  })));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

const noop = () => {};
const chrome: WindowChrome = { groups: [{ id: 'k', label: 'Menu', items: [{ tab: 'pos', label: 'Kasir', Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 }] }], openTabs: new Set(['pos']), openCount: 1, collapsed: false, onToggleCollapsed: noop, onPick: noop, nav: { canBack: false, canForward: false, onBack: noop, onForward: noop } };

interface Opts { windowOpen?: boolean; minimized?: boolean; width?: number; withChrome?: boolean }
// Meniru AppShell: PosTab selalu ter-mount di host stabil; jendela (bila ada) memuat PosHostMount.
function Shell({ windowOpen = true, minimized = false, width = 1200, withChrome = true }: Opts) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [sectionsHost, setSectionsHost] = useState<WindowSectionsHost | null>(null);
  const win: WinState = { tabId: 'pos', x: 10, y: 10, w: width, h: 600, z: 1, minimized, maximized: false };
  const item = { tab: 'pos', label: 'Kasir', Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 };
  return (
    <ToastProvider><ConfirmProvider>
      <main id="main">
        <div ref={hostRef} id="pos-host" style={{ display: 'contents' }}>
          <WindowSectionsContext.Provider value={posSectionsContext(windowOpen, sectionsHost)}>
            <PosTab creds="x" posProducts={products} posCategories={cats} resellerList={[]} customerList={[]} bankOptions={[]} isActive username="u"
              onCartChange={noop} onGoToOrders={noop} onRefresh={noop} onRefreshStock={noop} />
          </WindowSectionsContext.Provider>
        </div>
      </main>
      {windowOpen && (
        <WindowFrame win={win} area={makeArea(1600, 900, 'mac')} item={item} focused zIndex={1} chrome={withChrome ? chrome : undefined}
          onFocus={noop} onMinimize={noop} onMaximize={noop} onClose={noop} onMove={noop} onResize={noop}>
          <PosHostMount hostRef={hostRef} onSectionsHost={setSectionsHost} />
        </WindowFrame>
      )}
    </ConfirmProvider></ToastProvider>
  );
}

const show = async (o: Opts = {}) => {
  await act(async () => { root.render(<Shell {...o} />); });
  await act(async () => { await new Promise(r => setTimeout(r, 60)); });
};
const click = (el: Element) => act(async () => { (el as HTMLElement).click(); });
const sec = (id: string) => document.querySelector<HTMLButtonElement>(`[data-sec="${id}"]`)!;
const title = () => document.querySelector('.dsk-title')!.textContent;
const NAV = 'Filter Kasir';
const labels = () => [...document.querySelector(`nav[aria-label="${NAV}"]`)!.querySelectorAll('.lbl')].map(l => l.textContent);
const chips = (name: string) => [...document.querySelectorAll('button')].filter(b => b.textContent?.includes(name) && b.classList.contains('tab-chip'));
const page = () => document.querySelector('#pos-host')!.textContent ?? '';
const addFirst = () => act(async () => { [...document.querySelectorAll<HTMLElement>('#pos-host p')].find(e => e.textContent === 'Keripik Pedas')!.click(); });
const CART = 'Pesanan (1 pcs)';

describe('Kasir: filter Kategori di sidebar jendela', () => {
  it('terdaftar: Semua + kategori dengan hitungan terpublikasi, judul "Kasir / Semua", chip lama tersembunyi', async () => {
    await show();
    expect(labels()).toEqual(['Semua', 'Keripik', 'Kue', 'Kosong']);
    expect(document.querySelector(`nav[aria-label="${NAV}"]`)!.textContent).toContain('Kategori');
    expect(['semua', 'keripik', 'kue', 'kosong'].map(id => sec(id).textContent)).toEqual(['Semua3', 'Keripik2', 'Kue1', 'Kosong0']);
    expect(sec('semua').getAttribute('aria-current')).toBe('true');
    expect(title()).toBe('Kasir / Semua');
    expect(chips('Keripik')).toHaveLength(0);
    expect(sec('kosong').disabled).toBe(false);
  });

  it('klik kategori memfilter katalog, aria-current pindah, keranjang tidak berubah', async () => {
    await show();
    expect(page()).toContain('Keripik Pedas');
    expect(page()).toContain('Kue Lapis');
    await addFirst();
    expect(page()).toContain(CART);
    await click(sec('kue'));
    expect(sec('kue').getAttribute('aria-current')).toBe('true');
    expect(sec('semua').getAttribute('aria-current')).toBeNull();
    expect(title()).toBe('Kasir / Kue');
    expect(document.querySelector('#pos-host')!.textContent).not.toContain('Keripik Manis');
    expect(page()).toContain('Kue Lapis');
    expect(page()).not.toContain('Kue Tersembunyi');
    expect(page()).toContain(CART);
    await click(sec('kosong'));
    expect(page()).toContain(CART);
    await click(sec('semua'));
    expect(page()).toContain('Keripik Manis');
    expect(page()).toContain(CART);
  });

  it('tutup lalu buka jendela: dicabut lalu didaftar ulang tanpa remount PosTab (keranjang tetap, node host sama)', async () => {
    await show();
    const hostNode = document.querySelector('#pos-host');
    await addFirst();
    await click(sec('kue'));
    await show({ windowOpen: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelector('#pos-host')).toBe(hostNode);
    expect(chips('Keripik').length).toBeGreaterThan(0);
    expect(page()).toContain(CART);
    await show();
    expect(labels()).toEqual(['Semua', 'Keripik', 'Kue', 'Kosong']);
    expect(chips('Keripik')).toHaveLength(0);
    expect(document.querySelector('#pos-host')).toBe(hostNode);
    expect(page()).toContain(CART);
    expect(sec('kue').getAttribute('aria-current')).toBe('true');   // filter aktif ikut awet (state PosTab)
  });

  it('minimize lalu pulihkan: sidebar kembali, keranjang tetap', async () => {
    await show();
    await addFirst();
    await show({ minimized: true });
    await show({ minimized: false });
    expect(labels()).toEqual(['Semua', 'Keripik', 'Kue', 'Kosong']);
    expect(page()).toContain(CART);
  });

  it('tanpa jendela (Klasik): chip lama tampil dan bisa memfilter', async () => {
    await show({ windowOpen: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(chips('Kue').length).toBeGreaterThan(0);
    await click(chips('Kue')[0]);
    expect(page()).not.toContain('Keripik Manis');
  });

  it('jendela tanpa chrome: tanpa sidebar, chip lama tampil', async () => {
    await show({ withChrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(chips('Kue').length).toBeGreaterThan(0);
  });

  it('sidebar tersembunyi (sempit): chip lama tampil lagi dan bisa memfilter', async () => {
    await show({ width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    expect(chips('Kue').length).toBeGreaterThan(0);
    await click(chips('Kue')[0]);
    expect(page()).not.toContain('Keripik Manis');
  });

  it('mode Titipan: semua item disabled, tidak ada yang aktif, judul "Titipan"; kembali ke Produk Toko mengaktifkan lagi', async () => {
    storeStall = { id: 's', name: 'Toko' };
    await show();
    const toggle = (name: string) => [...document.querySelectorAll<HTMLElement>('#pos-host button')].find(b => b.textContent?.trim().startsWith(name))!;
    await click(toggle('Titipan'));
    expect(['semua', 'keripik', 'kue', 'kosong'].every(id => sec(id).disabled)).toBe(true);
    expect(document.querySelector('[aria-current="true"][data-sec]')).toBeNull();
    expect(title()).toBe('Kasir / Titipan');
    await click(toggle('Produk Toko'));
    expect(sec('kue').disabled).toBe(false);
    expect(sec('semua').getAttribute('aria-current')).toBe('true');
  });
});
