// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard, Store } from 'lucide-react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import WindowSidebar, { SIDEBAR_COMPACT_PX, SIDEBAR_FULL_PX, sidebarModeFor } from './WindowSidebar';
import type { DesktopGroup, DesktopItem } from './types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mk = (tab: string, label: string, over: Partial<DesktopItem> = {}): DesktopItem => ({ tab, label, Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0, ...over });
const pos = mk('pos', 'Kasir', { badge: 3 });
const lokasi = mk('locations', 'Lokasi', { Icon: Store });
const laporan = mk('reports', 'Laporan', { windowed: false });
const groups: DesktopGroup[] = [
  { id: 'jual', label: 'Penjualan', items: [pos, laporan] },
  { id: 'mitra', label: 'Mitra', items: [lokasi] },
  { id: 'kosong', label: 'Kosong', items: [] },
];
let host: HTMLDivElement; let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });

const onPick = vi.fn();
const render = (over: Partial<React.ComponentProps<typeof WindowSidebar>> = {}) => act(() => root.render(
  <WindowSidebar mode="full" groups={groups} openTabs={new Set(['pos', 'locations'])} activeTab="locations" onPick={onPick} bodyId="body-x" {...over} />,
));
const row = (tab: string, prefix?: string) => document.querySelector<HTMLButtonElement>(prefix === 'fav' ? `.dsk-sb-i[data-fav-tab="${tab}"]` : `.dsk-sb-i[data-menu-tab="${tab}"]${prefix ? `[data-row="${prefix}"]` : ''}`)!;

describe('WindowSidebar', () => {
  beforeEach(() => onPick.mockClear());

  it('nav berlabel "Menu" memuat grup berlabel dan semua item (grup kosong dilewati)', () => {
    render();
    const nav = document.querySelector('nav')!;
    expect(nav.getAttribute('aria-label')).toBe('Menu');
    expect([...nav.querySelectorAll('.dsk-sb-h')].map(h => h.textContent)).toEqual(['Penjualan', 'Mitra']);
    expect([...nav.querySelectorAll('.dsk-sb-i .lbl')].map(l => l.textContent)).toEqual(['Kasir', 'Laporan', 'Lokasi']);
  });

  it('klik item memanggil onPick sekali dengan item itu; item non-windowed ikut dan bertanda Klasik', () => {
    render();
    act(() => row('pos').click());
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith(pos);
    act(() => row('reports').click());
    expect(onPick).toHaveBeenLastCalledWith(laporan);
    expect(row('reports').querySelector('.tag')?.textContent).toBe('Klasik');
    expect(row('pos').querySelector('.tag')).toBeNull();
  });

  it('hanya item jendela ini ber-aria-current; penanda terbuka mengikuti openTabs', () => {
    render();
    expect(row('locations').getAttribute('aria-current')).toBe('page');
    expect(row('pos').getAttribute('aria-current')).toBeNull();
    expect(row('pos').dataset.open).toBe('true');
    expect(row('pos').textContent).toContain('terbuka');
    expect(row('reports').dataset.open).toBe('false');
    expect(row('reports').querySelector('.dsk-sb-dot')).toBeNull();
  });

  it('badge tampil bila > 0 dan dibatasi 99+', () => {
    render({ groups: [{ id: 'a', label: 'A', items: [pos, mk('x', 'X', { badge: 150 }), lokasi] }] });
    expect(row('pos').querySelector('.dsk-sb-badge')?.textContent).toBe('3');
    expect(row('x').querySelector('.dsk-sb-badge')?.textContent).toBe('99+');
    expect(row('locations').querySelector('.dsk-sb-badge')).toBeNull();
  });

  it('Favorit dari pins: hanya menu berjendela, berurutan; tanpa pin tidak ada grup Favorit', () => {
    render();
    expect(document.querySelector('[aria-label="Favorit"]')).toBeNull();
    render({ pins: new Set(['locations', 'reports', 'hilang', 'pos']) });
    const fav = document.querySelector('[role="group"][aria-label="Favorit"]')!;
    expect([...fav.querySelectorAll('.lbl')].map(l => l.textContent)).toEqual(['Lokasi', 'Kasir']);
    act(() => row('locations', 'fav').click());
    expect(onPick).toHaveBeenCalledWith(lokasi);
  });

  it('mode ringkas: hanya ikon, label tetap sebagai aria-label', () => {
    render({ mode: 'compact' });
    expect(document.querySelector('.dsk-sb-i .lbl')).toBeNull();
    expect(row('pos').getAttribute('aria-label')).toBe('Kasir, terbuka, 3 baru');
    expect(row('locations').getAttribute('aria-label')).toBe('Lokasi, terbuka');
    expect(row('reports').getAttribute('aria-label')).toBe('Laporan, dibuka dengan tampilan Klasik');
    expect(document.querySelector('nav')!.getAttribute('data-mode')).toBe('compact');
  });
});

describe('sidebarModeFor: ambang lebar', () => {
  it('penuh >= 900, ringkas 760-899, tersembunyi < 760', () => {
    expect(sidebarModeFor(1100, 320, false)).toBe('full');
    expect(sidebarModeFor(900, 320, false)).toBe('full');
    expect(sidebarModeFor(899, 320, false)).toBe('compact');
    expect(sidebarModeFor(760, 320, false)).toBe('compact');
    expect(sidebarModeFor(759, 320, false)).toBe('hidden');
  });
  it('dilipat pengguna = ringkas (bukan tersembunyi)', () => {
    expect(sidebarModeFor(1100, 320, true)).toBe('compact');
    expect(sidebarModeFor(700, 320, true)).toBe('hidden');
  });
  it('tidak pernah menyisakan isi lebih sempit dari minimum tab (Kasir 820)', () => {
    expect(sidebarModeFor(900, 820, false)).toBe('compact');   // 900-188 < 820
    expect(sidebarModeFor(1008, 820, false)).toBe('full');
    expect(sidebarModeFor(850, 820, false)).toBe('hidden');    // 850-76 = 774 < 820
  });
});

describe('sinkron CSS', () => {
  it('lebar sidebar di desktop.css sama dengan konstanta yang dipakai sidebarModeFor', () => {
    const css = readFileSync(join(process.cwd(), 'src/components/desktop/desktop.css'), 'utf8');
    expect(css).toMatch(new RegExp(`\\.dsk-win\\[data-chrome="sidebar"\\] \\{ --dsk-sbw: ${SIDEBAR_FULL_PX}px`));
    expect(css).toMatch(new RegExp(`\\[data-sb="compact"\\] \\{ --dsk-sbw: ${SIDEBAR_COMPACT_PX}px`));
  });
});

describe('WindowSidebar: menu ganda Favorit + grup', () => {
  it('menu aktif yang juga disematkan: aria-current dan data-menu-tab hanya sekali; baris Favorit tetap disorot visual', () => {
    render({ pins: new Set(['locations']) });
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-menu-tab="locations"]')).toHaveLength(1);
    expect(row('locations', 'fav').dataset.active).toBe('true');
    expect(row('locations', 'fav').getAttribute('aria-current')).toBeNull();
  });
  it('judul grup bukan heading (nav tanpa h1-h3 tidak memakai h4)', () => {
    render({ pins: new Set(['locations']) });
    expect(document.querySelector('nav h1, nav h2, nav h3, nav h4, nav h5, nav h6')).toBeNull();
  });
});

describe('WindowSidebar: pencarian menu', () => {
  const input = () => document.querySelector<HTMLInputElement>('nav input[type="search"]')!;
  const type = (v: string) => act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    set.call(input(), v); input().dispatchEvent(new Event('input', { bubbles: true }));
  });
  const labels = () => [...document.querySelectorAll('.dsk-sb-i .lbl')].map(l => l.textContent);
  const groupNames = () => [...document.querySelectorAll('nav [role="group"]')].map(g => g.getAttribute('aria-label'));

  it('menyaring per label tanpa peduli huruf besar/kecil, grup kosong disembunyikan', () => {
    render();
    type('kASir');
    expect(labels()).toEqual(['Kasir']);
    expect(groupNames()).toEqual(['Penjualan']);
  });
  it('Favorit ikut disaring', () => {
    render({ pins: new Set(['locations', 'pos']) });
    type('lok');
    expect(groupNames()).toEqual(['Favorit', 'Mitra']);
    expect(labels()).toEqual(['Lokasi', 'Lokasi']);
  });
  it('tanpa hasil: pesan "Tidak ada menu"; kosong lagi: pesan hilang', () => {
    render();
    type('zzz');
    expect(document.querySelector('.dsk-sb-empty')?.textContent).toBe('Tidak ada menu');
    expect(document.querySelectorAll('.dsk-sb-i')).toHaveLength(0);
    type('');
    expect(document.querySelector('.dsk-sb-empty')).toBeNull();
    expect(labels()).toHaveLength(3);
  });
  it('tombol hapus (x) muncul hanya saat ada teks dan mengosongkan serta mengembalikan fokus ke kolom', () => {
    render();
    expect(document.querySelector('.dsk-sb-sx')).toBeNull();
    type('lok');
    act(() => document.querySelector<HTMLButtonElement>('.dsk-sb-sx')!.click());
    expect(input().value).toBe('');
    expect(labels()).toHaveLength(3);
    expect(document.activeElement).toBe(input());
  });
  it('Escape mengosongkan; bila sudah kosong tidak ditelan (merambat ke induk)', () => {
    const outer = vi.fn();
    render();
    document.addEventListener('keydown', outer);
    type('lok');
    act(() => { input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    expect(input().value).toBe('');
    expect(outer).not.toHaveBeenCalled();
    act(() => { input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    expect(outer).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', outer);
  });
  it('mode ringkas: tanpa kolom cari dan semua menu tetap tampil', () => {
    render({ mode: 'compact' });
    expect(document.querySelector('nav input')).toBeNull();
    expect(document.querySelectorAll('.dsk-sb-i')).toHaveLength(3);
  });
});
