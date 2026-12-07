// @vitest-environment jsdom
// Sidebar jendela berisi sub-tab: Gudang, Titip Jual, Lapak Sendiri (tab NYATA di dalam WindowFrame, fetch di-mock).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard } from 'lucide-react';
import ToastProvider from '@/components/Toast';
import ConfirmProvider from '@/components/Confirm';
import WindowFrame, { type WindowChrome } from '@/components/desktop/WindowFrame';
import { makeArea, type WinState } from '@/components/desktop/window-reducer';
import StockTab from '@/components/tabs/StockTab';
import TitipJualTab from '@/components/tabs/TitipJualTab';
import StallOwnTab from '@/components/tabs/StallOwnTab';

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
  await act(async () => { await new Promise(r => setTimeout(r, 40)); });
};
const click = (el: Element) => act(async () => { (el as HTMLElement).click(); });
const sec = (id: string) => document.querySelector<HTMLButtonElement>(`[data-sec="${id}"]`)!;
const title = () => document.querySelector('.dsk-title')!.textContent;
const labels = (nav: string) => [...document.querySelector(`nav[aria-label="${nav}"]`)!.querySelectorAll('.lbl')].map(l => l.textContent);
const pills = (name: string) => [...document.querySelectorAll('button')].filter(b => b.textContent?.trim() === name && !b.closest('nav'));
const counts = (nav: string) => document.querySelector(`nav[aria-label="${nav}"]`)!.querySelectorAll('.cnt, .dsk-sb-c').length;

function suite(name: string, label: string, nav: string, ui: () => ReactNode, ids: string[], names: string[], second: number) {
  describe(`${name}: sub-tab di sidebar jendela`, () => {
    it('sidebar berisi sub-tab, pill tersembunyi, klik mengganti sub-tab dan judul', async () => {
      await show(ui(), label);
      expect(labels(nav)).toEqual(names);
      expect(counts(nav)).toBe(0);
      expect(pills(names[second])).toHaveLength(0);
      expect(sec(ids[0]).getAttribute('aria-current')).toBe('true');
      expect(title()).toBe(`${label} / ${names[0]}`);
      await click(sec(ids[second]));
      expect(sec(ids[second]).getAttribute('aria-current')).toBe('true');
      expect(sec(ids[0]).getAttribute('aria-current')).toBeNull();
      expect(title()).toBe(`${label} / ${names[second]}`);
    });
    it('Klasik: pill tampil, tanpa sidebar isi', async () => {
      await show(ui(), label, { chrome: false });
      expect(pills(names[second]).length).toBeGreaterThan(0);
      expect(document.querySelector('[data-sec]')).toBeNull();
    });
    it('sidebar tersembunyi (sempit): pill tampil lagi dan bisa ganti sub-tab', async () => {
      await show(ui(), label, { width: 600 });
      expect(document.querySelector('nav')).toBeNull();
      expect(pills(names[second])).toHaveLength(1);
      await click(pills(names[second])[0]);
      expect(pills(names[second])[0].className + pills(names[second])[0].getAttribute('style')).toMatch(/active|white/);
    });
  });
}

suite('Gudang', 'Gudang', 'Sub-menu Gudang', () => <StockTab creds="x" />, ['stok', 'masuk', 'keluar', 'transfer', 'opname'], ['Stok', 'Masuk', 'Keluar', 'Transfer', 'Opname'], 1);
suite('Titip Jual', 'Titip Jual', 'Sub-menu Titip Jual', () => <TitipJualTab creds="x" can={() => true} mode="main" />, ['products', 'consignors', 'stalls', 'stock', 'receipts', 'settlements'], ['Produk', 'Penitip', 'Lapak', 'Stok per Lapak', 'Terima & Retur', 'Rekap & Bayar'], 1);
suite('Lapak Sendiri', 'Lapak Sendiri', 'Sub-menu Lapak Sendiri', () => <StallOwnTab creds="x" can={() => true} />, ['shipments', 'prices', 'settlements'], ['Kirim & Retur', 'Harga di Lapak', 'Setoran Lapak'], 1);

describe('Titip Jual: mode opname/journal tidak mendaftar sidebar', () => {
  for (const mode of ['opname', 'journal'] as const) {
    it(`mode ${mode}: tanpa sidebar isi (fallback daftar menu), judul hanya nama menu`, async () => {
      await show(<TitipJualTab creds="x" can={() => true} mode={mode} />, 'Titip Jual');
      expect(document.querySelector('nav[aria-label="Sub-menu Titip Jual"]')).toBeNull();
      expect(document.querySelector('[data-sec]')).toBeNull();
      expect(title()).toBe('Titip Jual');
    });
  }
});

describe('Gudang: memilih "Stok" di sidebar kembali ke daftar gudang', () => {
  it('dari tampilan stok satu gudang, klik Stok di sidebar menampilkan daftar gudang lagi; chip di Klasik tidak mereset', async () => {
    const wh = { id: 'g1', name: 'Gudang Utama', location: 'Bogor', description: '' };
    const generic = new Proxy({} as Record<string, unknown>, { get: (_t, k) => (k === 'settings' ? {} : []) });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, json: async () => (/\/api\/warehouses(\?|$)/.test(url) ? { warehouses: [wh] } : generic) })));
    await show(<StockTab creds="x" />, 'Gudang');
    const openCard = async () => { await click(document.querySelector('.card.cursor-pointer')!); await act(async () => { await new Promise(r => setTimeout(r, 40)); }); };
    await openCard();
    expect(document.querySelector('button[title="Kembali"]')).not.toBeNull();       // tampilan stok satu gudang
    await click(sec('masuk'));
    await click(sec('stok'));
    expect(document.querySelector('button[title="Kembali"]')).toBeNull();           // kembali ke daftar gudang
    expect(document.querySelector('.card.cursor-pointer')).not.toBeNull();

    // Klasik: chip tidak mereset tampilan (perilaku lama)
    act(() => root.unmount()); root = createRoot(host);
    await show(<StockTab creds="x" />, 'Gudang', { chrome: false });
    await openCard();
    expect(document.querySelector('button[title="Kembali"]')).not.toBeNull();
    await click(pills('Masuk')[0]);
    await click(pills('Stok')[0]);
    expect(document.querySelector('button[title="Kembali"]')).not.toBeNull();
  });
});
