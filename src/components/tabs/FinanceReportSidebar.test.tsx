// @vitest-environment jsdom
// Sidebar jendela berisi sub-tab: Laporan Keuangan (tab NYATA di dalam WindowFrame, fetch di-mock).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard } from 'lucide-react';
import ToastProvider from '@/components/Toast';
import ConfirmProvider from '@/components/Confirm';
import WindowFrame, { type WindowChrome } from '@/components/desktop/WindowFrame';
import { makeArea, type WinState } from '@/components/desktop/window-reducer';
import FinanceReportTab from '@/components/tabs/FinanceReportTab';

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

const LABEL = 'Laporan Keuangan'; const NAV = 'Sub-menu Laporan Keuangan';
const IDS = ['laba-rugi', 'jurnal'];
const NAMES = ['Laba Rugi', 'Jurnal Kas'];
const SECOND = 1;
const PERIODS = ['Hari Ini', '7 Hari', '30 Hari', 'Bulan Ini', 'Tahun Ini', 'Custom'];
const ui = () => <FinanceReportTab creds="x" />;

describe('Laporan Keuangan: sub-tab di sidebar jendela', () => {
  it('sidebar berisi sub-tab, pill tersembunyi, klik mengganti sub-tab dan judul', async () => {
    await show(ui(), LABEL);
    expect(labels(NAV)).toEqual([...NAMES, ...PERIODS]);
    expect(counts(NAV)).toBe(0);
    expect(pills(NAMES[SECOND])).toHaveLength(0);
    expect(sec(IDS[0]).getAttribute('aria-current')).toBe('true');
    expect(title()).toBe(`${LABEL} / ${NAMES[0]} · Bulan Ini`);
    await click(sec(IDS[SECOND]));
    expect(sec(IDS[SECOND]).getAttribute('aria-current')).toBe('true');
    expect(sec(IDS[0]).getAttribute('aria-current')).toBeNull();
    expect(title()).toBe(`${LABEL} / ${NAMES[SECOND]} · Bulan Ini`);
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
  it('grup Periode di sidebar (sama seperti Laporan Produk): pill periode tersembunyi, memilih mengganti periode, sub-tab tetap', async () => {
    await show(ui(), LABEL);
    expect(pills('7 Hari')).toHaveLength(0);                         // pill periode di konten hanya saat sidebar tidak tampil
    expect(sec('month').getAttribute('aria-current')).toBe('true');
    expect(sec('laba-rugi').getAttribute('aria-current')).toBe('true'); // sub-tab dan periode aktif bersamaan
    await click(sec('7d'));
    expect(sec('7d').getAttribute('aria-current')).toBe('true');
    expect(sec('month').getAttribute('aria-current')).toBeNull();
    expect(sec('laba-rugi').getAttribute('aria-current')).toBe('true');
    expect(title()).toBe(`${LABEL} / Laba Rugi · 7 Hari`);
  });
  it('Custom: input tanggal tetap tampil di konten walau sidebar ada', async () => {
    await show(ui(), LABEL);
    await click(sec('custom'));
    expect(title()).toBe(`${LABEL} / Laba Rugi · Custom`);
    expect(document.body.textContent).toContain('s/d');
  });
  it('Klasik: pill periode tampil seperti semula', async () => {
    await show(ui(), LABEL, { chrome: false });
    expect(pills('7 Hari').length).toBeGreaterThan(0);
  });
  it('sidebar tersembunyi (sempit): pill periode tampil lagi dan bisa dipakai', async () => {
    await show(ui(), LABEL, { width: 600 });
    expect(pills('7 Hari')).toHaveLength(1);
    await click(pills('7 Hari')[0]);
    expect(pills('7 Hari')).toHaveLength(1);
  });
});
