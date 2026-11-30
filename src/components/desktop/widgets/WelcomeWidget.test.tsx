// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard, Receipt } from 'lucide-react';
import WelcomeWidget, { dayPart, firstName, wibHour } from './WelcomeWidget';
import type { WidgetEnv, WidgetProps } from './registry';
import { recentTabsKey } from '@/lib/recent-tabs';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement; let root: Root;
const NOW = Date.UTC(2026, 10, 30, 5, 0, 0);   // 12:00 WIB
const menu: Record<string, { label: string; Icon: typeof Receipt; color: string }> = {
  dashboard: { label: 'Analitik', Icon: LayoutDashboard, color: '#D4691E' },
  orders: { label: 'Pesanan', Icon: Receipt, color: '#0284C7' },
};
const env = (over: Partial<WidgetEnv> = {}): WidgetEnv => ({ username: 'rifal', storeName: 'Toko Uji', lookup: t => menu[t], openSearch: vi.fn(), openAppearance: vi.fn(), ...over });
const openTab = vi.fn();
function mount(over: Partial<WidgetProps> = {}, utc = NOW) {
  vi.setSystemTime(utc);
  const p: WidgetProps = { id: 'w', size: 'm', config: {}, onConfigChange: () => {}, active: true, creds: '', can: () => true, openTab, env: env(), ...over };
  act(() => root.render(<WelcomeWidget {...p} />));
  return p;
}
const q = (s: string) => document.querySelector<HTMLElement>(s)!;
const click = (el: Element | null) => act(() => { (el as HTMLElement).click(); });
const seed = (rows: { tab: string; ts: number }[]) => localStorage.setItem(recentTabsKey('rifal'), JSON.stringify(rows));

beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); openTab.mockReset(); host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

describe('helper sapaan', () => {
  it('batas waktu WIB: pagi 04-10, siang 11-14, sore 15-17, malam 18-03', () => {
    const at = (h: number) => dayPart(h);
    expect([3, 4, 10, 11, 14, 15, 17, 18, 23, 0].map(at)).toEqual(['malam', 'pagi', 'pagi', 'siang', 'siang', 'sore', 'sore', 'malam', 'malam', 'malam']);
    expect(wibHour(new Date(Date.UTC(2026, 10, 30, 22, 0, 0)))).toBe(5);   // 22:00 UTC = 05:00 WIB hari berikutnya
  });
  it('nama depan: huruf kapital awal, pisah spasi/titik/garis; kosong bila tak ada', () => {
    expect(firstName('rifal.admin')).toBe('Rifal');
    expect(firstName('  budi santoso')).toBe('Budi');
    expect(firstName(undefined)).toBe('');
    // gelar di depan nama dilewati; bila hanya gelar, tetap ada nama (bukan kosong)
    expect(firstName('Rd Rifal Ardiansyah')).toBe('Rifal');
    expect(firstName('Raden Rifal')).toBe('Rifal');
    expect(firstName('H. Ahmad Fauzi')).toBe('Ahmad');
    expect(firstName('Dr. Siti Aminah')).toBe('Siti');
    expect(firstName('Rd')).toBe('Rd');
    expect(firstName('Radenti Putri')).toBe('Radenti');   // bukan awalan gelar: tidak ikut dilewati
  });
});

describe('WelcomeWidget', () => {
  it.each([[22, 'pagi'], [5, 'siang'], [9, 'sore'], [13, 'malam']])('sapaan %i UTC = Selamat %s', (utcH, part) => {
    mount({}, Date.UTC(2026, 10, 30, utcH, 0, 0));
    expect(q('.dsk-wg-greet').textContent).toBe(`Selamat ${part}, Rifal`);
  });

  it('jam HH:mm, tanggal lengkap WIB, nama toko; fallback "Selamat datang" tanpa nama', () => {
    mount();
    expect(q('.dsk-wg-time').textContent).toBe('12:00');
    expect(q('.dsk-wg-date').textContent).toBe('Senin, 30 November 2026');
    expect(q('.dsk-wg-store').textContent).toBe('Toko Uji');
    mount({ env: env({ username: undefined }) });
    expect(q('.dsk-wg-greet').textContent).toBe('Selamat datang');
  });

  it('nama depan memakai displayName bila ada', () => {
    mount({ env: env({ displayName: 'Siti Aminah' }) });
    expect(q('.dsk-wg-greet').textContent).toBe('Selamat siang, Siti');
  });

  it('jam diperbarui tiap menit saat active, berhenti saat tidak active', () => {
    mount();
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(q('.dsk-wg-time').textContent).toBe('12:01');
    mount({ active: false });
    const t = q('.dsk-wg-time').textContent;
    act(() => { vi.advanceTimersByTime(180_000); });
    expect(q('.dsk-wg-time').textContent).toBe(t);
  });

  it('tiga tombol ikon: Notifikasi membuka tab, Cari menu dan Personalisasi memanggil aksi', () => {
    const e = env();
    mount({ env: e });
    click(q('button[aria-label="Notifikasi"]'));
    expect(openTab).toHaveBeenCalledWith('notifications');
    click(q('button[aria-label="Cari menu"]'));
    click(q('button[aria-label="Personalisasi"]'));
    expect(e.openSearch).toHaveBeenCalled();
    expect(e.openAppearance).toHaveBeenCalled();
  });

  it('terakhir dibuka: berurutan dengan formatAgo, klik membuka tab, tab tak diizinkan disaring, maks 3 (m) / 4 (t)', () => {
    seed([{ tab: 'orders', ts: NOW - 5 * 60_000 }, { tab: 'x-tak-ada', ts: NOW - 6 * 60_000 }, { tab: 'dashboard', ts: NOW - 3 * 3600_000 }]);
    mount();
    const rows = Array.from(document.querySelectorAll('.dsk-wg-ritem'));
    expect(rows.map(r => [r.querySelector('.nm')!.textContent, r.querySelector('.ago')!.textContent])).toEqual([['Pesanan', '5 menit lalu'], ['Analitik', '3 jam lalu']]);
    click(rows[0]);
    expect(openTab).toHaveBeenCalledWith('orders');
    const tabs = ['dashboard', 'orders', 'products', 'categories', 'customers', 'resellers', 'reviews'];
    const big = Object.fromEntries(tabs.map(k => [k, menu.orders]));
    const many = tabs;
    seed(many.map((tab, i) => ({ tab, ts: NOW - (i + 1) * 60_000 })));
    mount({ env: env({ lookup: t => big[t] }) });
    expect(document.querySelectorAll('.dsk-wg-ritem')).toHaveLength(3);
    mount({ size: 't', env: env({ lookup: t => big[t] }) });
    expect(document.querySelectorAll('.dsk-wg-ritem')).toHaveLength(4);
  });

  it('kosong: petunjuk; tombol Sembunyikan/Tampilkan melipat daftar (state sesi)', () => {
    mount();
    expect(q('.dsk-wg-hint').textContent).toBe('Belum ada menu yang dibuka');
    seed([{ tab: 'orders', ts: NOW - 60_000 }]);
    mount();
    expect(document.querySelectorAll('.dsk-wg-ritem')).toHaveLength(1);
    click(q('.dsk-wg-tbtn'));
    expect(document.querySelectorAll('.dsk-wg-ritem')).toHaveLength(0);
    expect(q('.dsk-wg-tbtn').textContent).toContain('Tampilkan');
    expect(q('.dsk-wg-tbtn').getAttribute('aria-expanded')).toBe('false');
    click(q('.dsk-wg-tbtn'));
    expect(document.querySelectorAll('.dsk-wg-ritem')).toHaveLength(1);
  });
});
