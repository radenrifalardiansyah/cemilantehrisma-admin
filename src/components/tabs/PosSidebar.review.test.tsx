// @vitest-environment jsdom
// Review Aisha: PosTab + useWindowSections dengan host spy. Menghitung panggilan `set` (tidak boleh berulang tiap render), hitungan tidak ikut pencarian, kategori hilang.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import ToastProvider from '@/components/Toast';
import ConfirmProvider from '@/components/Confirm';
import { WindowSectionsContext, type RegisteredSections, type WindowSectionsHost } from '@/lib/WindowSectionsContext';
import type { PosCategory_Entry, PosProduct } from '@/lib/pos-types';
import PosTab from '@/components/tabs/PosTab';

vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cats: PosCategory_Entry[] = [{ id: 'keripik', label: 'Keripik', emoji: '' }, { id: 'kue', label: 'Kue', emoji: '' }];
const prod = (id: string, name: string, category: string): PosProduct =>
  ({ id, name, price: 1000, emoji: '', imageUrls: [], category, stock: '', bgColor: '', weight: '', stockQty: 9 });
const products = [prod('p1', 'Keripik Pedas', 'keripik'), prod('p2', 'Keripik Manis', 'keripik'), prod('p3', 'Kue Lapis', 'kue')];
const noop = () => {};

let host: HTMLDivElement; let root: Root;
const sets: (RegisteredSections | null)[] = [];
const hostObj: WindowSectionsHost = { set: s => { sets.push(s); }, sidebarVisible: true };
beforeEach(() => {
  sets.length = 0; localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
    ok: true,
    json: async () => url.includes('/consign-catalog') ? { storeStall: null, items: [] } : url.includes('/pos/shifts') ? { shift: null } : url.includes('/po-periods') ? { period: null } : url.includes('/pos/held') ? { held: [] } : url.includes('/wallets') ? { wallets: [], balances: {} } : {},
  })));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

const view = (cs: PosCategory_Entry[] = cats, ps: PosProduct[] = products) => (
  <ToastProvider><ConfirmProvider><WindowSectionsContext.Provider value={hostObj}>
    <PosTab creds="x" posProducts={ps} posCategories={cs} resellerList={[]} customerList={[]} bankOptions={[]} isActive username="u"
      onCartChange={noop} onGoToOrders={noop} onRefresh={noop} onRefreshStock={noop} />
  </WindowSectionsContext.Provider></ConfirmProvider></ToastProvider>
);
const show = async (cs?: PosCategory_Entry[], ps?: PosProduct[]) => { await act(async () => { root.render(view(cs, ps)); }); await act(async () => { await new Promise(r => setTimeout(r, 60)); }); };
const type = async (el: HTMLInputElement, v: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const search = () => document.querySelector<HTMLInputElement>('input[type="search"], input[placeholder*="Cari"]')!;
const last = () => sets.filter(Boolean).at(-1)!;

describe('Kasir sidebar: frekuensi set & hitungan', () => {
  it('mengetik pencarian 6 karakter tidak memanggil set ulang (isi konfigurasi sama)', async () => {
    await show();
    const before = sets.length;
    expect(before).toBeGreaterThanOrEqual(1);
    for (const v of ['k', 'ke', 'ker', 'keri', 'kerip', 'keripi']) await type(search(), v);
    expect(sets.length).toBe(before);
  });

  it('hitungan kategori tidak berubah saat pencarian tidak cocok apa pun', async () => {
    await show();
    await type(search(), 'zzzzzz');
    expect(last().groups[0].items.map(i => i.count)).toEqual([3, 2, 1]);
  });

  it('kategori aktif dihapus dari daftar (refresh): penanda jatuh ke Semua dan katalog ikut menampilkan semua produk', async () => {
    await show();
    await act(async () => { last().onSelect('kue'); });
    expect(last().activeId).toBe('kue');
    await show([cats[0]], products);
    expect(last().activeId).toBe('semua');
    // Katalog memperlakukan kategori yang sudah hilang sebagai Semua (state activeCat tidak diubah).
    expect(document.body.textContent).toContain('Kue Lapis');
    expect(document.body.textContent).toContain('Keripik Pedas');
  });
});
