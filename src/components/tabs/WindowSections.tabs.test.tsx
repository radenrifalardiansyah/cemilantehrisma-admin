// @vitest-environment jsdom
// Sidebar jendela = isi menu: Dompet (filter) dan Mitra (sub-tab) memakai tab NYATA di dalam WindowFrame (fetch di-mock).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard } from 'lucide-react';
import ToastProvider from '@/components/Toast';
import ConfirmProvider from '@/components/Confirm';
import WindowFrame, { type WindowChrome } from '@/components/desktop/WindowFrame';
import { makeArea, type WinState } from '@/components/desktop/window-reducer';
import WalletsTab from '@/components/tabs/WalletsTab';
import ConsignmentTab from '@/components/tabs/ConsignmentTab';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const w = (id: string, name: string, type: string, isActive: boolean) => ({ id, name, type, icon: 'Wallet', color: '#D4691E', isActive });
const DATA: Record<string, unknown> = {
  '/api/wallets': { wallets: [w('w1', 'Kas Toko', 'cash', true), w('w2', 'BCA Utama', 'bank', true), w('w3', 'BRI Lama', 'bank', false), w('w4', 'Dana', 'ewallet', true)] },
  '/api/wallets/balances': { balances: { w1: 1000, w2: 2000, w3: 300, w4: 40 }, unassigned: 0 },
  '/api/wallet-transfers': { transfers: [] },
  '/api/master-banks': { banks: [] },
  '/api/consignment/locations': { locations: [] },
  '/api/consignment/send': { shipments: [] },
  '/api/consignment/recap': { recaps: [] },
  '/api/consignment/transfers': { transfers: [] },
  '/api/warehouses': { warehouses: [] },
  '/api/settings': { settings: {} },
};

let host: HTMLDivElement; let root: Root;
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, json: async () => DATA[url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]] ?? {} })));
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

const noop = () => {};
const chrome: WindowChrome = { groups: [{ id: 'k', label: 'Keuangan', items: [{ tab: 'wallets', label: 'Dompet', Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 }] }], openTabs: new Set(['wallets']), openCount: 1, collapsed: false, onToggleCollapsed: noop, onPick: noop, nav: { canBack: false, canForward: false, onBack: noop, onForward: noop } };
const item = { tab: 'x', label: 'Dompet', Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 };

const show = async (ui: ReactNode, opts: { chrome?: boolean; width?: number; tab?: string; label?: string } = {}) => {
  const win: WinState = { tabId: opts.tab ?? 'wallets', x: 10, y: 10, w: opts.width ?? 1200, h: 600, z: 1, minimized: false, maximized: false };
  await act(async () => {
    root.render(<ToastProvider><ConfirmProvider>
      <WindowFrame win={win} area={makeArea(1600, 900, 'mac')} item={{ ...item, label: opts.label ?? 'Dompet' }} focused zIndex={1} chrome={opts.chrome === false ? undefined : chrome}
        onFocus={noop} onMinimize={noop} onMaximize={noop} onClose={noop} onMove={noop} onResize={noop}>{ui}</WindowFrame>
    </ConfirmProvider></ToastProvider>);
  });
  await act(async () => { await new Promise(r => setTimeout(r, 40)); });
};
const click = (el: Element) => act(async () => { (el as HTMLElement).click(); });
const sec = (id: string) => document.querySelector<HTMLButtonElement>(`[data-sec="${id}"]`)!;
const rowNames = () => [...document.querySelectorAll('.fl-row')].map(r => r.textContent ?? '');

describe('Dompet: filter di sidebar jendela', () => {
  it('sidebar berisi Semua/Jenis/Status dengan jumlah dari data; tipe diturunkan dari tipe dompet nyata (Lainnya tak muncul bila kosong)', async () => {
    await show(<WalletsTab creds="x" />);
    const nav = document.querySelector('nav[aria-label="Filter Dompet"]')!;
    expect(nav).not.toBeNull();
    expect([...nav.querySelectorAll('.dsk-sb-h')].map(h => h.textContent)).toEqual(['Jenis', 'Status']);
    const lab = (id: string) => sec(id).getAttribute('aria-label');
    expect(lab('all')).toBe('Semua dompet, 4');
    expect(lab('type:cash')).toBe('Tunai, 1');
    expect(lab('type:bank')).toBe('Bank, 2');
    expect(lab('type:ewallet')).toBe('E-Wallet, 1');
    expect(sec('type:other')).toBeNull();
    expect(lab('status:aktif')).toBe('Aktif, 3');
    expect(lab('status:nonaktif')).toBe('Nonaktif, 1');
    expect(sec('all').getAttribute('aria-current')).toBe('true');
    expect(document.querySelector('.dsk-chip')).toBeNull();
  });

  it('klik jenis memfilter daftar; chip, judul toolbar, bilah status ikut; tombol x menghapus filter', async () => {
    await show(<WalletsTab creds="x" />);
    expect(rowNames()).toHaveLength(4);
    await click(sec('type:bank'));
    expect(rowNames()).toHaveLength(2);
    expect(rowNames().join('|')).toContain('BCA Utama');
    expect(rowNames().join('|')).not.toContain('Kas Toko');
    expect(sec('type:bank').getAttribute('aria-current')).toBe('true');
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Bank');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Dompet / Bank');
    expect(document.querySelector('.dsk-status')!.textContent).toContain('2 dari 4 dompet');
    await click(document.querySelector('.dsk-chip button')!);
    expect(rowNames()).toHaveLength(4);
    expect(document.querySelector('.dsk-chip')).toBeNull();
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Dompet');
  });

  it('filter status Nonaktif', async () => {
    await show(<WalletsTab creds="x" />);
    await click(sec('status:nonaktif'));
    expect(rowNames()).toHaveLength(1);
    expect(rowNames()[0]).toContain('BRI Lama');
  });

  it('seleksi dibersihkan saat filter berubah', async () => {
    await show(<WalletsTab creds="x" />);
    const check = () => document.querySelector<HTMLButtonElement>('.fl-row button')!;   // kotak pilih baris pertama
    await click(check());
    expect(document.body.textContent).toContain('1 dipilih');
    await click(sec('type:bank'));
    expect(document.body.textContent).not.toContain('1 dipilih');
  });

  it('bilah status: "Total aktif" hanya menjumlahkan dompet aktif (sama dengan kartu Total Saldo Dompet Aktif), juga di filter Semua', async () => {
    await show(<WalletsTab creds="x" />);
    const status = () => document.querySelector('.dsk-status')!.textContent ?? '';
    expect(status()).toMatch(/Total aktif Rp\s?3\.040/);          // 1000 + 2000 + 40; BRI nonaktif (300) tidak ikut
    expect(status()).not.toMatch(/3\.340/);
    await click(sec('status:nonaktif'));
    expect(status()).toMatch(/Total aktif Rp\s?0/);                // hanya dompet nonaktif -> tidak ada saldo aktif
  });

  it('seleksi dibersihkan saat pencarian berubah (tidak ada baris tersembunyi yang masih terhitung dipilih)', async () => {
    await show(<WalletsTab creds="x" />);
    const rows = () => [...document.querySelectorAll('.fl-row')];
    await click(rows()[1].querySelector('button')!);                 // pilih BCA Utama
    expect(document.body.textContent).toContain('1 dipilih');
    const input = document.querySelector<HTMLInputElement>('input[placeholder="Cari nama atau tipe dompet…"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Kas');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(rowNames().join('|')).not.toContain('BCA Utama');
    expect(document.body.textContent).not.toContain('1 dipilih');
    expect(document.querySelector('.dsk-status')!.textContent).not.toContain('dipilih');
  });

  it('Klasik (tanpa jendela chrome): tidak ada sidebar isi, chip, ataupun filter; daftar penuh', async () => {
    await show(<WalletsTab creds="x" />, { chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelector('.dsk-chip')).toBeNull();
    expect(document.querySelector('select[aria-label="Filter dompet"]')).toBeNull();
    expect(document.body.textContent).toContain('Kas Toko');
    expect(document.body.textContent).toContain('BRI Lama');
  });

  it('sidebar tersembunyi (jendela sempit): tab menampilkan pilihan filter sendiri dan fungsinya tetap jalan', async () => {
    await show(<WalletsTab creds="x" />, { width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    const sel = document.querySelector<HTMLSelectElement>('select[aria-label="Filter dompet"]')!;
    expect(sel).not.toBeNull();
    await act(async () => { sel.value = 'type:cash'; sel.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Tunai');
    expect(document.body.textContent).not.toContain('BCA Utama');
  });
});

describe('Mitra: sub-tab di sidebar jendela', () => {
  const pills = () => [...document.querySelectorAll('button')].filter(b => b.textContent?.trim() === 'Kirim Stok' && !b.closest('nav'));
  it('di jendela chrome dengan sidebar tampil: sub-tab ada di sidebar, pill disembunyikan; klik sidebar mengganti sub-tab dan judul', async () => {
    await show(<ConsignmentTab creds="x" products={[]} can={() => true} />, { tab: 'consignment', label: 'Mitra' });
    const nav = document.querySelector('nav[aria-label="Sub-menu Mitra"]')!;
    expect([...nav.querySelectorAll('.lbl')].map(l => l.textContent)).toEqual(['Lokasi', 'Kirim Stok', 'Transfer Mitra', 'Rekap Harian', 'Piutang Mitra', 'Analitik']);
    expect(pills()).toHaveLength(0);
    expect(sec('lokasi').getAttribute('aria-current')).toBe('true');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Mitra / Lokasi');
    await click(sec('kirim'));
    expect(sec('kirim').getAttribute('aria-current')).toBe('true');
    expect(sec('lokasi').getAttribute('aria-current')).toBeNull();
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Mitra / Kirim Stok');
  });
  it('Klasik: pill tampil, tanpa sidebar isi', async () => {
    await show(<ConsignmentTab creds="x" products={[]} can={() => true} />, { chrome: false, tab: 'consignment', label: 'Mitra' });
    expect(pills()).toHaveLength(1);
    expect(document.querySelector('[data-sec]')).toBeNull();
  });
  it('sidebar tersembunyi (sempit): pill tampil lagi dan masih bisa ganti sub-tab', async () => {
    await show(<ConsignmentTab creds="x" products={[]} can={() => true} />, { width: 600, tab: 'consignment', label: 'Mitra' });
    expect(document.querySelector('nav')).toBeNull();
    expect(pills()).toHaveLength(1);
    await click(pills()[0]);
    expect(pills()[0].style.color).toBe('white');   // pill Kirim Stok kini aktif
  });
});
