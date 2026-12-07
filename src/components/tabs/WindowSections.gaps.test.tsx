// @vitest-environment jsdom
// Celah tes isi-menu sidebar: resize melewati ambang pada tab yang SAMA (state bertahan), mode ringkas, invarian "tepat satu kontrol tampil",
// pencabutan saat tab diganti, StrictMode, tipe 'Lainnya', irisan filter dengan pencarian. Tab nyata di dalam WindowFrame (fetch di-mock).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StrictMode, act, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard, Store } from 'lucide-react';
import ToastProvider from '@/components/Toast';
import ConfirmProvider from '@/components/Confirm';
import WindowFrame, { type WindowChrome } from '@/components/desktop/WindowFrame';
import { makeArea, type WinState } from '@/components/desktop/window-reducer';
import WalletsTab from '@/components/tabs/WalletsTab';
import ConsignmentTab from '@/components/tabs/ConsignmentTab';
import { WindowSectionsContext, useWindowSections, type RegisteredSections } from '@/lib/WindowSectionsContext';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const w = (id: string, name: string, type: string, isActive: boolean) => ({ id, name, type, icon: 'Wallet', color: '#D4691E', isActive });
let wallets = [w('w1', 'Kas Toko', 'cash', true), w('w2', 'BCA Utama', 'bank', true), w('w3', 'BRI Lama', 'bank', false), w('w4', 'Dana', 'ewallet', true)];
const data = (): Record<string, unknown> => ({
  '/api/wallets': { wallets },
  '/api/wallets/balances': { balances: { w1: 1000, w2: 2000, w3: 300, w4: 40, w5: 5 }, unassigned: 0 },
  '/api/wallet-transfers': { transfers: [] },
  '/api/master-banks': { banks: [] },
  '/api/consignment/locations': { locations: [] },
  '/api/consignment/send': { shipments: [] },
  '/api/consignment/recap': { recaps: [] },
  '/api/consignment/transfers': { transfers: [] },
  '/api/warehouses': { warehouses: [] },
  '/api/settings': { settings: {} },
});

let host: HTMLDivElement; let root: Root;
beforeEach(() => {
  localStorage.clear();
  wallets = [w('w1', 'Kas Toko', 'cash', true), w('w2', 'BCA Utama', 'bank', true), w('w3', 'BRI Lama', 'bank', false), w('w4', 'Dana', 'ewallet', true)];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, json: async () => data()[url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]] ?? {} })));
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

const noop = () => {};
const chrome: WindowChrome = { groups: [{ id: 'k', label: 'Keuangan', items: [{ tab: 'wallets', label: 'Dompet', Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 }] }], openTabs: new Set(['wallets']), openCount: 1, collapsed: false, onToggleCollapsed: noop, onPick: noop, nav: { canBack: false, canForward: false, onBack: noop, onForward: noop } };
const item = { tab: 'x', label: 'Dompet', Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 };

const show = async (ui: ReactNode, opts: { width?: number; tab?: string; label?: string; strict?: boolean } = {}) => {
  const win: WinState = { tabId: opts.tab ?? 'wallets', x: 10, y: 10, w: opts.width ?? 1200, h: 600, z: 1, minimized: false, maximized: false };
  const tree = <ToastProvider><ConfirmProvider>
    <WindowFrame win={win} area={makeArea(1600, 900, 'mac')} item={{ ...item, label: opts.label ?? 'Dompet' }} focused zIndex={1} chrome={chrome}
      onFocus={noop} onMinimize={noop} onMaximize={noop} onClose={noop} onMove={noop} onResize={noop}>{ui}</WindowFrame>
  </ConfirmProvider></ToastProvider>;
  await act(async () => { root.render(opts.strict ? <StrictMode>{tree}</StrictMode> : tree); });
  await act(async () => { await new Promise(r => setTimeout(r, 40)); });
};
const click = (el: Element) => act(async () => { (el as HTMLElement).click(); });
const sec = (id: string) => document.querySelector<HTMLButtonElement>(`[data-sec="${id}"]`)!;
const rowNames = () => [...document.querySelectorAll('.fl-row')].map(r => r.textContent ?? '');
const pills = () => [...document.querySelectorAll('button')].filter(b => b.textContent?.trim() === 'Kirim Stok' && !b.closest('nav'));
const filterSelect = () => document.querySelector<HTMLSelectElement>('select[aria-label="Filter dompet"]');
const sectionsNav = () => document.querySelector('nav[data-kind="sections"]');
const mitra = <ConsignmentTab creds="x" products={[]} can={() => true} />;

describe('resize melewati ambang pada tab yang sama', () => {
  it('Dompet: filter terpilih bertahan saat sidebar hilang (select tampil dengan nilai sama) lalu kembali', async () => {
    await show(<WalletsTab creds="x" />, { width: 1200 });
    await click(sec('type:bank'));
    expect(rowNames()).toHaveLength(2);
    await show(<WalletsTab creds="x" />, { width: 600 });
    expect(sectionsNav()).toBeNull();
    expect(filterSelect()!.value).toBe('type:bank');
    expect(rowNames()).toHaveLength(2);
    await show(<WalletsTab creds="x" />, { width: 1200 });
    expect(filterSelect()).toBeNull();
    expect(sec('type:bank').getAttribute('aria-current')).toBe('true');
    expect(rowNames()).toHaveLength(2);
  });

  it('Mitra: sub-tab terpilih bertahan melewati ambang; sidebar <-> pill', async () => {
    await show(mitra, { width: 1200, tab: 'consignment', label: 'Mitra' });
    await click(sec('kirim'));
    await show(mitra, { width: 600, tab: 'consignment', label: 'Mitra' });
    expect(sectionsNav()).toBeNull();
    expect(pills()).toHaveLength(1);
    expect(pills()[0].style.color).toBe('white');
    await show(mitra, { width: 1200, tab: 'consignment', label: 'Mitra' });
    expect(pills()).toHaveLength(0);
    expect(sec('kirim').getAttribute('aria-current')).toBe('true');
  });

  it('invarian: untuk setiap lebar, TEPAT SATU dari (sidebar isi, pill) tampil; select Dompet tampil iff sidebar isi tidak', async () => {
    for (const width of [500, 759, 760, 800, 899, 900, 1200]) {
      await show(mitra, { width, tab: 'consignment', label: 'Mitra' });
      expect(Number(!!sectionsNav()) + pills().length, `Mitra lebar ${width}`).toBe(1);
    }
    for (const width of [500, 759, 760, 800, 899, 900, 1200]) {
      await show(<WalletsTab creds="x" />, { width });
      expect(Number(!!sectionsNav()) + Number(!!filterSelect()), `Dompet lebar ${width}`).toBe(1);
    }
  });
});

describe('mode ringkas (sidebar tampil tanpa teks)', () => {
  it('Mitra: sidebar isi tampil ringkas, pill tersembunyi; Dompet: tanpa select', async () => {
    await show(mitra, { width: 800, tab: 'consignment', label: 'Mitra' });
    const nav = sectionsNav();
    expect(nav!.getAttribute('data-mode')).toBe('compact');
    expect(pills()).toHaveLength(0);
    await show(<WalletsTab creds="x" />, { width: 800 });
    expect(sectionsNav()!.getAttribute('data-mode')).toBe('compact');
    expect(filterSelect()).toBeNull();
  });
});

describe('pendaftaran di jendela', () => {
  it('tab diganti/unmount: tidak menyisakan isi lama (kerangka "Memuat isi menu" selama menunggu pendaftaran tab terdaftar berikutnya)', async () => {
    await show(<WalletsTab creds="x" />);
    expect(sectionsNav()).not.toBeNull();
    await show(<div>kosong</div>);
    expect(sectionsNav()).toBeNull();
    expect(document.querySelector('nav')!.getAttribute('aria-label')).toBe('Memuat isi menu');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Dompet');
  });

  it('StrictMode: pendaftaran akhir tetap ada (bukan null) setelah mount-unmount-mount simulasi', async () => {
    await show(<WalletsTab creds="x" />, { strict: true });
    expect(sectionsNav()).not.toBeNull();
    await click(sec('status:aktif'));
    expect(rowNames()).toHaveLength(3);
  });

  it('hook murni di StrictMode: registrasi terakhir non-null dan berisi konfigurasi terbaru', async () => {
    const calls: Array<RegisteredSections | null> = [];
    function Probe() {
      const [n, setN] = useState(0);
      useWindowSections({ label: `L${n}`, groups: [{ id: 'g', items: [{ id: 'a', label: 'A', Icon: Store }] }], activeId: 'a', onSelect: noop });
      return <button id="p" onClick={() => setN(1)} />;
    }
    const set = (s: RegisteredSections | null) => { calls.push(s); };
    await act(async () => { root.render(<StrictMode><WindowSectionsContext.Provider value={{ set, sidebarVisible: true }}><Probe /></WindowSectionsContext.Provider></StrictMode>); });
    expect(calls.at(-1)?.label).toBe('L0');
    await click(document.getElementById('p')!);
    expect(calls.at(-1)?.label).toBe('L1');
  });
});

describe('Dompet: tipe, pencarian, jumlah', () => {
  it("'Lainnya' muncul (dengan jumlahnya) bila ada dompet bertipe other, dan memfilter benar", async () => {
    wallets = [...wallets, w('w5', 'Titipan', 'other', true)];
    await show(<WalletsTab creds="x" />);
    expect(sec('type:other').getAttribute('aria-label')).toBe('Lainnya, 1');
    await click(sec('type:other'));
    expect(rowNames()).toHaveLength(1);
    expect(rowNames()[0]).toContain('Titipan');
  });

  it('filter sidebar beririsan dengan pencarian; bilah status menghitung hasil irisan terhadap seluruh dompet', async () => {
    await show(<WalletsTab creds="x" />);
    await click(sec('type:bank'));
    const input = document.querySelector<HTMLInputElement>('input[type="text"], input:not([type])')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'BCA');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(rowNames()).toHaveLength(1);
    expect(rowNames()[0]).toContain('BCA Utama');
    expect(document.querySelector('.dsk-status')!.textContent).toContain('1 dari 4 dompet');
    // jumlah di sidebar tidak ikut pencarian (jumlah per kategori terhadap data termuat)
    expect(sec('type:bank').getAttribute('aria-label')).toBe('Bank, 2');
  });

  it('opsi select pengganti membawa jumlah per kategori', async () => {
    await show(<WalletsTab creds="x" />, { width: 600 });
    const labels = [...filterSelect()!.options].map(o => o.textContent);
    expect(labels).toContain('Semua dompet (4)');
    expect(labels).toContain('Bank (2)');
    expect(labels).toContain('Nonaktif (1)');
  });
});
