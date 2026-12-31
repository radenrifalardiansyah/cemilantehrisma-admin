// @vitest-environment jsdom
// Ringkasan dasbor tampil per bagian: tiap respons API ditahan lalu dilepas satu per satu pada halaman NYATA
// (kerangka aplikasi dan Kasir ditiru, karena bukan yang diuji).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('@/components/AppShell', () => ({
  default: ({ children, onLogout }: { children: ReactNode; onLogout?: () => void }) => <div><button id="logout" onClick={onLogout}>x</button>{children}</div>,
}));
vi.mock('@/components/TopbarPortal', () => ({ default: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('@/components/PayablesAlertBanner', () => ({ default: () => null }));
vi.mock('@/components/DataSyncBridge', () => ({ default: () => null }));
vi.mock('@/components/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {}, info: () => {} }) }));

import AdminPage from './page';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Pending { url: string; resolve: (r: { ok: boolean; status: number; json: () => Promise<unknown> }) => void }
let pending: Pending[] = [];
let host: HTMLDivElement; let root: Root;
const text = () => host.textContent ?? '';
const card = (label: string) => [...host.querySelectorAll('.card')].find(c => c.querySelectorAll('p')[1]?.textContent === label)!;
const value = (label: string) => card(label).querySelector('p')!.textContent;
const isSkeleton = (label: string) => card(label).querySelector('.animate-pulse') !== null;

/** Lepas semua permintaan yang path-nya cocok. */
async function release(prefix: string, body: unknown, status = 200) {
  const hit = pending.filter(p => p.url === prefix || p.url.startsWith(`${prefix}?`));
  expect(hit.length, `permintaan ${prefix}`).toBeGreaterThan(0);
  pending = pending.filter(p => !hit.includes(p));
  await act(async () => { hit.forEach(p => p.resolve({ ok: status < 400, status, json: async () => body })); });
}
const click = (el: Element) => act(async () => { (el as HTMLElement).click(); });
const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === label)!;

const ME = { user: { username: 'u', role: 'super-admin', email: null, avatar: null }, permissions: {}, superAdmin: true };
const ORDERS = { orders: [{ customerName: 'Budi', total: 5000, date: '1 Jan', items: [{ name: 'Keripik', qty: 3, subtotal: 5000 }] }] };
const OMZET = { channels: { pos: 7000, online: 0, consignment: 0, incomeLain: 0, total: 7000 }, dailyTrend: [] };
const PRODUCTS = { products: [{ id: 'p1', name: 'Keripik', stock: 'Terbatas', stockQty: 2, minStock: 5, emoji: 'K', bgColor: '#fff' }] };

beforeEach(async () => {
  pending = [];
  vi.stubGlobal('fetch', vi.fn((url: string) => new Promise(resolve => { pending.push({ url, resolve }); })));
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  window.matchMedia = globalThis.matchMedia;
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  localStorage.setItem('admin_creds', 'token');
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  await act(async () => { root.render(<AdminPage />); });
  await release('/api/me', ME);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); localStorage.clear(); vi.unstubAllGlobals(); });

describe('Ringkasan dasbor per bagian', () => {
  it('kerangka tampil sebelum satu pun data tiba, tanpa angka 0 palsu', () => {
    for (const l of ['Jumlah Pesanan', 'Total Omzet', 'Produk Aktif', 'Total Reseller']) { expect(isSkeleton(l), l).toBe(true); expect(value(l), l).toBe(''); }
    expect(text()).not.toContain('Belum ada transaksi');
    expect(text()).not.toContain('Belum ada data penjualan');
  });

  it('pesanan tampil walau omzet, produk, dan reseller masih dimuat; label stok menunggu produk', async () => {
    await release('/api/orders', ORDERS);
    expect(value('Jumlah Pesanan')).toBe('1');
    expect(text()).toContain('Budi');
    expect(text()).toContain('3 terjual');
    expect(host.querySelector('.badge-green')).toBeNull();
    expect(isSkeleton('Total Omzet')).toBe(true);
    await release('/api/products', PRODUCTS);
    expect(value('Produk Aktif')).toBe('1');
    expect(text()).toContain('Terbatas');
    expect(isSkeleton('Total Reseller')).toBe(true);
  });

  it('stok menipis baru tampil setelah produk dan bahan baku tiba', async () => {
    await release('/api/products', PRODUCTS);
    expect(text()).not.toContain('Stok Menipis');
    await release('/api/materials', { materials: [] });
    expect(text()).toContain('Stok Menipis');
  });

  it('grafik omzet dimuat terpisah: tampil setelah data tiba, bagian lain tidak menunggunya', async () => {
    await release('/api/analytics/overview', { ...OMZET, dailyTrend: [{ date: '2026-12-01', pos: 7000, online: 0, consignment: 0, incomeLain: 0, total: 7000, count: 1 }] });
    expect(value('Total Omzet')).toContain('7.000');
    await act(async () => { await vi.waitFor(() => { if (!host.querySelector('.recharts-responsive-container')) throw new Error('belum'); }, { timeout: 4000 }); });
    expect(host.querySelector('[aria-label="Memuat grafik"]')).toBeNull();
  });

  it('satu bagian gagal: tanda "–" dan pesan, bagian lain tetap tampil', async () => {
    await release('/api/orders', ORDERS);
    await release('/api/analytics/overview', {}, 500);
    expect(value('Total Omzet')).toBe('–');
    expect(text()).toContain('Gagal memuat ringkasan.');
    expect(value('Jumlah Pesanan')).toBe('1');
  });

  it('ganti periode: angka periode lama tidak bercampur dengan periode baru', async () => {
    await release('/api/orders', ORDERS);
    await release('/api/analytics/overview', OMZET);
    expect(value('Total Omzet')).toContain('7.000');
    await click(button('Tahun Ini'));
    await release('/api/orders', { orders: [] });
    expect(value('Jumlah Pesanan')).toBe('0');
    expect(isSkeleton('Total Omzet')).toBe(true);
  });

  it('muat ulang periode yang sama: data lama tetap tampil', async () => {
    await release('/api/orders', ORDERS);
    await release('/api/analytics/overview', OMZET);
    for (const u of ['/api/products', '/api/resellers', '/api/categories', '/api/master-banks', '/api/customers', '/api/materials']) {
      await release(u, { products: [], resellers: [], categories: [], banks: [], customers: [], materials: [] });
    }
    await click(host.querySelector('[aria-label="Refresh"]')!);
    expect(pending.some(p => p.url.startsWith('/api/analytics/overview'))).toBe(true);
    expect(value('Total Omzet')).toContain('7.000');
    expect(value('Produk Aktif')).toBe('0');
  });
});
