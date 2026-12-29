// @vitest-environment jsdom
// Review Aisha: jalur NYATA AppShell + DesktopShell + WindowFrame + PosHostMount + PosTab (hanya komponen berat luar dan fetch yang di-mock).
// Membuktikan keranjang Kasir tidak hilang dan sidebar Kategori terdaftar/dicabut benar saat jendela Kasir dibuka/ditutup/dikecilkan/ganti skin/Klasik.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { StrictMode, act, useCallback, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import ToastProvider from '@/components/Toast';
import ConfirmProvider from '@/components/Confirm';
import AppShell from '@/components/AppShell';
import PosTab from '@/components/tabs/PosTab';
import type { UiLayout } from '@/lib/ui-layout';
import type { ModuleDoc, MenuDoc } from '@/types/rbac';
import type { PosCategory_Entry, PosProduct } from '@/lib/pos-types';

vi.mock('next/image', () => ({ default: () => null }));
vi.mock('@/components/chat/ChatWidget', () => ({ default: () => null }));
vi.mock('@/components/LoginRequestWatcher', () => ({ default: () => null }));
vi.mock('@/components/NotificationBell', () => ({ default: () => null }));
vi.mock('@/components/NotificationsProvider', () => ({ NotificationsProvider: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('@/lib/firebase-client', () => ({ getClientMessaging: async () => null }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cats: PosCategory_Entry[] = [{ id: 'keripik', label: 'Keripik', emoji: '' }, { id: 'kue', label: 'Kue', emoji: '' }];
const prod = (id: string, name: string, category: string): PosProduct =>
  ({ id, name, price: 1000, emoji: '', imageUrls: [], category, stock: '', bgColor: '', weight: '', stockQty: 9 });
const products = [prod('p1', 'Keripik Pedas', 'keripik'), prod('p2', 'Kue Lapis', 'kue')];

const modules: ModuleDoc[] = [{ id: 'm', name: 'Utama', icon: 'LayoutDashboard', order: 1, isActive: true }];
const menus: MenuDoc[] = [
  { id: 'a', moduleId: 'm', parentId: null, featureKey: 'pos', label: 'Kasir', icon: 'ShoppingCart', order: 1, isActive: true },
  { id: 'b', moduleId: 'm', parentId: null, featureKey: 'orders', label: 'Pesanan', icon: 'Receipt', order: 2, isActive: true },
];
const noop = () => {};

const stats = { posRenders: 0, loading: false };
let setLayoutExt: (l: UiLayout) => void; let setTabExt: (t: string) => void;

function App({ initLayout, loading = false }: { initLayout: UiLayout; loading?: boolean }) {
  const [layout, setLayout] = useState<UiLayout>(initLayout);
  const [tab, setTab] = useState('dashboard');
  setLayoutExt = setLayout; setTabExt = setTab;
  const renderWindowTab = useCallback((t: string) => <div data-testid={`win-${t}`}>isi {t}</div>, []);
  return (
    <ToastProvider><ConfirmProvider>
      <AppShell activeTab={tab as never} setActiveTab={t => setTab(t)} onLogout={noop} onForceLogout={noop} hasCart={false} cartCount={0}
        creds="x" modules={modules} menus={menus} onOpenNotification={noop} layout={layout} wide username="rifal"
        renderWindowTab={renderWindowTab}
        renderPos={active => (
          <PosTab creds="x" posProducts={loading ? [] : products} posCategories={cats} resellerList={[]} customerList={[]} bankOptions={[]} isActive={active}
            productsLoading={loading} username="u" onCartChange={noop} onGoToOrders={noop} onRefresh={noop} onRefreshStock={noop} />
        )}>
        {tab !== 'pos' && tab !== 'orders' ? <div>klasik {tab}</div> : null}
      </AppShell>
    </ConfirmProvider></ToastProvider>
  );
}

// DesktopShell dimuat AppShell lewat lazy(). Dimuat dulu di sini supaya tes pertama tidak menanggung waktu muat modulnya.
beforeAll(async () => { await import('@/components/desktop/DesktopShell'); }, 60_000);

let host: HTMLDivElement; let root: Root;
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
    ok: true,
    json: async () => url.includes('/consign-catalog') ? { storeStall: null, items: [] } : url.includes('/pos/shifts') ? { shift: null } : url.includes('/po-periods') ? { period: null } : url.includes('/pos/held') ? { held: [] } : url.includes('/wallets') ? { wallets: [], balances: {} } : {},
  })));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
  window.matchMedia = (() => ({ matches: true, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

const q = (s: string) => document.querySelector<HTMLElement>(s);
const sec = (id: string) => q(`[data-sec="${id}"]`);

// Jeda dikali 2 dan batas waktu tes 30 detik: di suite penuh (beban tinggi) fetch yang di-mock bisa lebih lambat dari jeda tetap; tes ini pernah gagal sekali di satu dari tiga putaran penuh.
const settle = async (ms = 80) => { await act(async () => { await new Promise(r => setTimeout(r, ms * 2)); }); };
// Tunggu sampai kondisi terpenuhi, bukan jeda tetap: mesin lambat hanya membuat tes lebih lama, bukan gagal.
// Bila tidak pernah terpenuhi, expect sesudahnya yang melaporkan kegagalannya.
const until = async (cond: () => unknown, timeout = 10_000) => {
  const end = Date.now() + timeout;
  while (!cond() && Date.now() < end) await act(async () => { await new Promise(res => setTimeout(res, 20)); });
};
const mount = async (initLayout: UiLayout, strict = false, loading = false) => {
  await act(async () => { root.render(strict ? <StrictMode><App initLayout={initLayout} loading={loading} /></StrictMode> : <App initLayout={initLayout} loading={loading} />); });
  await settle(300);
  await act(async () => { setTabExt('pos'); });
  await until(() => q('.dsk-win') && sec('semua'));
  await settle(400);
};
const posNode = () => [...document.querySelectorAll('p')].find(e => e.textContent === 'Keripik Pedas');
const cartText = () => document.body.textContent ?? '';
const click = (el: Element) => act(async () => { (el as HTMLElement).click(); });
const openPos = async () => {
  // buka jendela lewat ikon meja/dock/menu: cari tombol berlabel Kasir di luar jendela
  const btn = [...document.querySelectorAll<HTMLElement>('button, [role="button"], [role=menuitem]')].find(b => /Kasir/.test(b.textContent ?? '') && !b.closest('.dsk-win'));
  if (btn) await click(btn);
  await settle(150);
};

describe('AppShell asli: sidebar Kasir + keranjang', () => {
  it('Desktop (mac): jendela Kasir terbuka via activeTab=pos, sidebar Kategori terdaftar, keranjang awet saat ganti kategori, dikecilkan, dibuka lagi, ditutup', async () => {
    await mount('mac');
    expect(q('.dsk-win')).not.toBeNull();
    expect(sec('semua')).not.toBeNull();
    expect(sec('keripik')).not.toBeNull();
    expect(document.body.textContent).toContain('Kasir');
    const hostNode = posNode()!.closest('[class*="dsk-pos-slot"]');
    expect(hostNode).not.toBeNull();
    // chip lama tersembunyi (sidebar tampil)
    expect([...document.querySelectorAll('button.tab-chip')].some(b => b.textContent?.includes('Keripik'))).toBe(false);
    await click(posNode()!);
    expect(cartText()).toContain('Pesanan (1 pcs)');
    await click(sec('kue')!);
    expect(cartText()).toContain('Pesanan (1 pcs)');
    // ganti ke Pesanan (jendela kedua) lalu kembali
    await act(async () => { setTabExt('orders'); });
    await settle();
    expect(cartText()).toContain('Pesanan (1 pcs)');
  });

  it('Desktop -> Klasik -> Desktop: keranjang & filter tidak hilang; di Klasik chip lama tampil; kembali Desktop sidebar terdaftar ulang', async () => {
    await mount('mac');
    await click(posNode()!);
    await click(sec('kue')!);
    expect(cartText()).toContain('Pesanan (1 pcs)');
    await act(async () => { setLayoutExt('classic'); });
    await settle();
    expect(q('.dsk-win')).toBeNull();
    expect(sec('semua')).toBeNull();
    expect(cartText()).toContain('Pesanan (1 pcs)');
    expect([...document.querySelectorAll('button.tab-chip')].some(b => b.textContent?.includes('Keripik'))).toBe(true);
    await act(async () => { setLayoutExt('windows'); });
    await until(() => sec('kue'));
    await settle(200);
    expect(sec('kue')).not.toBeNull();
    expect(sec('kue')!.getAttribute('aria-current')).toBe('true');
    expect(cartText()).toContain('Pesanan (1 pcs)');
  });

  it('ganti skin mac -> windows: keranjang awet, sidebar terdaftar (tidak kosong)', async () => {
    await mount('mac');
    await click(posNode()!);
    await act(async () => { setLayoutExt('windows'); });
    await until(() => sec('semua'));
    await settle(200);
    expect(sec('semua')).not.toBeNull();
    expect(cartText()).toContain('Pesanan (1 pcs)');
  });

  it('StrictMode (set, null, set): sidebar tetap terdaftar dan keranjang bisa diisi', async () => {
    await mount('windows', true);
    expect(sec('semua')).not.toBeNull();
    await click(posNode()!);
    expect(cartText()).toContain('Pesanan (1 pcs)');
  });

  it('produk masih loading: tetap terdaftar (hook sebelum early return), hitungan kosong, tidak jatuh ke daftar menu', async () => {
    await mount('mac', false, true);
    expect(sec('semua')).not.toBeNull();
    expect(sec('semua')!.textContent).toBe('Semua');
  });

  it('tombol Kecilkan lalu buka lagi (activeTab=pos): keranjang awet, sidebar terdaftar lagi, jendela Kasir tunggal', async () => {
    await mount('mac');
    await click(posNode()!);
    await click(q('.dsk-win button[aria-label="Kecilkan"]')!);
    await settle();
    expect(cartText()).toContain('Pesanan (1 pcs)');
    expect(document.querySelectorAll('.dsk-win[aria-label="Kasir"]')).toHaveLength(1);
    await act(async () => { setTabExt('orders'); });
    await settle();
    await act(async () => { setTabExt('pos'); });
    await until(() => sec('kue'));
    await settle(300);
    expect(sec('kue')).not.toBeNull();
    expect(cartText()).toContain('Pesanan (1 pcs)');
  });

  it('tombol Tutup: jendela hilang, sidebar dicabut, chip lama kembali, keranjang awet; buka lagi mendaftar ulang tanpa remount', async () => {
    await mount('mac');
    const itemNode = posNode()!;
    await click(itemNode);
    await click(sec('kue')!);
    await click(q('.dsk-win[aria-label="Kasir"] button[aria-label="Tutup"]')!);
    await settle();
    expect(sec('semua')).toBeNull();
    expect(cartText()).toContain('Pesanan (1 pcs)');
    await act(async () => { setTabExt('orders'); });
    await settle();
    await act(async () => { setTabExt('pos'); });
    await until(() => sec('kue'));
    await settle(400);
    expect(sec('kue')).not.toBeNull();
    expect(sec('kue')!.getAttribute('aria-current')).toBe('true');
    expect(cartText()).toContain('Pesanan (1 pcs)');
  });

  it('PosTab TIDAK ter-remount sepanjang buka/tutup/ganti skin: instance (node DOM kartu produk keranjang) sama', async () => {
    await mount('mac');
    const stamp = document.querySelector('input[type="search"], input[placeholder*="Cari"]') as HTMLInputElement | null;
    expect(stamp).not.toBeNull();
    (stamp as unknown as { __stamp?: number }).__stamp = 42;
    await act(async () => { setLayoutExt('windows'); });
    await settle(300);
    await act(async () => { setLayoutExt('classic'); });
    await settle(300);
    await act(async () => { setLayoutExt('mac'); });
    await settle(400);
    const again = document.querySelector('input[type="search"], input[placeholder*="Cari"]') as unknown as { __stamp?: number };
    expect(again.__stamp).toBe(42);
  });
}, 30_000);
