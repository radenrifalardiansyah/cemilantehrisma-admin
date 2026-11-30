// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DataSyncProvider, useBumpData, type DataDomain } from '@/lib/data-sync';
import { formatRp } from '@/lib/format';
import SalesTodayWidget, { salesDelta } from './SalesTodayWidget';
import OrdersPendingWidget from './OrdersPendingWidget';
import LowStockWidget, { mergeLowRows } from './LowStockWidget';
import WalletBalanceWidget from './WalletBalanceWidget';
import type { WidgetProps } from './registry';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement; let root: Root;
let calls: string[]; let body: Record<string, unknown>; let httpOk: boolean; let hold: ((v: unknown) => void) | null;
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  calls = []; httpOk = true; hold = null; body = {};
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    calls.push(url);
    if (hold) return new Promise(res => { const r = hold; hold = null; void r; res(undefined); });
    return { ok: httpOk, json: async () => ({ sections: body }) };
  }));
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const props = (over: Partial<WidgetProps> = {}): WidgetProps => ({ id: 'w', size: 'm', config: {}, onConfigChange: () => {}, active: true, creds: 't', can: () => true, openTab: () => {}, ...over });
const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const mount = async (ui: ReactElement) => { await act(async () => { root.render(ui); }); await flush(); };
const text = () => document.body.textContent ?? '';
const click = (el: Element | null) => act(async () => { (el as HTMLElement).click(); });

const SALES_KONS = { sales: { date: '2026-11-26', today: { revenue: 1250000, count: 7 }, yesterday: { revenue: 1000000, count: 5 }, consignment: { today: { revenue: 300000, count: 2 }, yesterday: { revenue: 0, count: 0 } } } };
const SALES = { sales: { date: '2026-11-26', today: { revenue: 1250000, count: 7 }, yesterday: { revenue: 1000000, count: 5 } } };
const ORDERS = { orders: { waiting: 3, processing: 2, shipping: 1, ready: 4, unpaid: 2 } };
const LOW = { lowstock: { products: { count: 2, items: [{ id: 'p1', name: 'Teh Melati', qty: 3, min: 10 }, { id: 'p2', name: 'Keripik', qty: 8, min: 10 }] }, materials: { count: 1, items: [{ id: 'm1', name: 'Gula', unit: 'kg', qty: 1, min: 5 }] } } };
const WALLET = { wallets: { wallets: [{ id: 'a', name: 'Kas', color: '#D4691E', balance: 1500000 }, { id: 'b', name: 'BCA', color: '#0284C7', balance: -250000 }], total: 1250000 } };

type Case = { name: string; section: string; ui: (p?: Partial<WidgetProps>) => ReactElement; data: Record<string, unknown>; shows: string[]; clickSel: string; tab: string };
const CASES: Case[] = [
  { name: 'SalesTodayWidget', section: 'sales', ui: p => <SalesTodayWidget {...props(p)} />, data: SALES, shows: [formatRp(1250000), '7 transaksi', 'POS + Online', 'Naik'], clickSel: '.dsk-wg-stat', tab: 'orders' },
  { name: 'OrdersPendingWidget', section: 'orders', ui: p => <OrdersPendingWidget {...props(p)} />, data: ORDERS, shows: ['10', 'Pesanan website', 'Menunggu konfirmasi', 'Belum lunas'], clickSel: '.dsk-wg-stat', tab: 'orders' },
  { name: 'LowStockWidget', section: 'lowstock', ui: p => <LowStockWidget {...props(p)} />, data: LOW, shows: ['Teh Melati', 'Gula'], clickSel: '.dsk-wg-row', tab: 'materials' },
  { name: 'WalletBalanceWidget', section: 'wallets', ui: p => <WalletBalanceWidget {...props(p)} />, data: WALLET, shows: [formatRp(1250000), 'Kas', 'BCA'], clickSel: '.dsk-wg-stat', tab: 'wallets' },
];

describe.each(CASES)('$name', c => {
  it('memuat segera saat active, menampilkan skeleton lalu data, memanggil section yang benar', async () => {
    let release!: () => void;
    vi.stubGlobal('fetch', vi.fn((url: string) => { calls.push(url); return new Promise(res => { release = () => res({ ok: true, json: async () => ({ sections: c.data }) }); }); }));
    await act(async () => { root.render(c.ui()); });
    expect(document.querySelector('.dsk-wg-skel')).not.toBeNull();   // belum ada data: skeleton ringan
    await act(async () => { release(); await vi.advanceTimersByTimeAsync(0); });
    expect(document.querySelector('.dsk-wg-skel')).toBeNull();
    for (const t of c.shows) expect(text()).toContain(t);
    expect(calls).toEqual([`/api/widgets/summary?sections=${c.section}`]);
  });

  it('refresh gagal mempertahankan data lama dan menampilkan penanda kecil "gagal memuat"', async () => {
    body = c.data;
    await mount(c.ui());
    httpOk = false;
    await flush(60_000);
    expect(calls).toHaveLength(2);
    for (const t of c.shows) expect(text()).toContain(t);
    expect(text()).toContain('gagal memuat');
  });

  it('gagal sebelum ada data: pesan gagal dengan tombol coba lagi (bukan layar kosong), lalu pulih', async () => {
    httpOk = false;
    await mount(c.ui());
    expect(text()).toContain('Gagal memuat');
    body = c.data; httpOk = true;
    await click([...document.querySelectorAll('button')].find(b => b.textContent === 'Coba lagi') ?? null);
    await flush();
    for (const t of c.shows) expect(text()).toContain(t);
  });

  it('section { forbidden: true } menampilkan "Tidak ada akses" tanpa data', async () => {
    body = { [c.section]: { forbidden: true } };
    await mount(c.ui());
    expect(text()).toContain('Tidak ada akses');
    expect(document.querySelector('.dsk-wg-skel')).toBeNull();
  });

  it('section { error: true } diperlakukan sebagai gagal (data lama tetap)', async () => {
    body = c.data;
    await mount(c.ui());
    body = { [c.section]: { error: true } };
    await flush(60_000);
    for (const t of c.shows) expect(text()).toContain(t);
    expect(text()).toContain('gagal memuat');
  });

  it('klik membuka jendela terkait lewat openTab (elemen klik adalah <button> beraria-label)', async () => {
    body = c.data;
    const openTab = vi.fn();
    await mount(c.ui({ openTab }));
    const el = document.querySelector(c.clickSel)!;
    expect(el.tagName).toBe('BUTTON');
    expect(el.getAttribute('aria-label')).toBeTruthy();
    await click(el);
    expect(openTab).toHaveBeenCalledWith(c.tab);
  });

  it('polling 60 dtk saat active; berhenti saat active=false dan lanjut segera saat aktif lagi', async () => {
    body = c.data;
    await mount(c.ui());
    expect(calls).toHaveLength(1);
    await flush(60_000);
    expect(calls).toHaveLength(2);
    await act(async () => { root.render(c.ui({ active: false })); });
    await flush(180_000);
    expect(calls).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => { root.render(c.ui({ active: true })); });
    await flush();
    expect(calls).toHaveLength(3);
  });

  it('tidak memuat bila tidak active sejak awal', async () => {
    body = c.data;
    await mount(c.ui({ active: false }));
    expect(calls).toHaveLength(0);
  });

  it('respons polling lama yang lambat tidak menimpa respons muat-ulang data-sync yang lebih baru (penjaga urutan)', async () => {
    let releaseFirst!: () => void;
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      n++;
      if (n === 1) return new Promise(res => { releaseFirst = () => res({ ok: true, json: async () => ({ sections: { [c.section]: { forbidden: true } } }) }); });
      return { ok: true, json: async () => ({ sections: c.data }) };
    }));
    const bumpDomain: DataDomain = c.section === 'wallets' ? 'wallets' : 'products';
    await mount(<DataSyncProvider enabled><Bumper domain={bumpDomain} />{c.ui()}</DataSyncProvider>);   // putaran polling 1 tertahan
    await click(document.getElementById('bump'));
    await flush(300);                                                                                    // muat-ulang kedua selesai dengan data
    for (const t of c.shows) expect(text()).toContain(t);
    await act(async () => { releaseFirst?.(); await vi.advanceTimersByTimeAsync(0); });                  // yang lama tiba terlambat
    for (const t of c.shows) expect(text()).toContain(t);
    expect(text()).not.toContain('Tidak ada akses');
  });
});

// Data-sync: bump domain dari jendela lain memuat ulang sekali (senyap), Klasik (provider enabled=false) tidak.
function Bumper({ domain }: { domain: DataDomain }) { const bump = useBumpData(); return <button id="bump" onClick={() => bump(domain, 'tab-lain')}>bump</button>; }
const SYNC: { name: string; ui: (p?: Partial<WidgetProps>) => ReactElement; data: Record<string, unknown>; domains: DataDomain[]; ignored: DataDomain }[] = [
  { name: 'sales-today', ui: p => <SalesTodayWidget {...props(p)} />, data: SALES, domains: ['products', 'wallets'], ignored: 'customers' },
  { name: 'orders-pending', ui: p => <OrdersPendingWidget {...props(p)} />, data: ORDERS, domains: ['products', 'wallets'], ignored: 'customers' },
  { name: 'low-stock', ui: p => <LowStockWidget {...props(p)} />, data: LOW, domains: ['products', 'procurement'], ignored: 'wallets' },
  { name: 'wallet-balance', ui: p => <WalletBalanceWidget {...props(p)} />, data: WALLET, domains: ['wallets'], ignored: 'products' },
];
describe.each(SYNC)('data-sync: $name', s => {
  it.each(s.domains)('bump domain %s memuat ulang sekali tanpa spinner penuh', async domain => {
    body = s.data;
    await mount(<DataSyncProvider enabled><Bumper domain={domain} />{s.ui()}</DataSyncProvider>);
    expect(calls).toHaveLength(1);
    await click(document.getElementById('bump'));
    await flush(300);
    expect(calls).toHaveLength(2);
    expect(document.querySelector('.dsk-wg-skel')).toBeNull();
  });
  it('domain lain tidak memicu muat ulang', async () => {
    body = s.data;
    await mount(<DataSyncProvider enabled><Bumper domain={s.ignored} />{s.ui()}</DataSyncProvider>);
    await click(document.getElementById('bump'));
    await flush(300);
    expect(calls).toHaveLength(1);
  });
  it('Klasik (enabled=false): bump no-op, tidak ada muat ulang', async () => {
    body = s.data;
    await mount(<DataSyncProvider enabled={false}><Bumper domain={s.domains[0]} />{s.ui()}</DataSyncProvider>);
    await click(document.getElementById('bump'));
    await flush(300);
    expect(calls).toHaveLength(1);
  });
  it('tidak memuat ulang karena bump bila widget tidak active', async () => {
    body = s.data;
    await mount(<DataSyncProvider enabled><Bumper domain={s.domains[0]} />{s.ui({ active: false })}</DataSyncProvider>);
    await click(document.getElementById('bump'));
    await flush(300);
    expect(calls).toHaveLength(0);
  });
});

describe('logika murni widget', () => {
  it('salesDelta: naik, turun, sama, dan kemarin 0 (persen tak terdefinisi)', () => {
    expect(salesDelta(150, 100)).toEqual({ dir: 'up', diff: 50, pct: 50 });
    expect(salesDelta(50, 100)).toEqual({ dir: 'down', diff: -50, pct: -50 });
    expect(salesDelta(100, 100)).toEqual({ dir: 'flat', diff: 0, pct: 0 });
    expect(salesDelta(100, 0)).toEqual({ dir: 'up', diff: 100, pct: null });
  });
  it('mergeLowRows: gabung produk+bahan baku, paling tipis dulu, dibatasi', () => {
    const rows = mergeLowRows(LOW.lowstock as never, 2);
    expect(rows.map(r => r.item.id)).toEqual(['m1', 'p1']);   // 1/5=.2, 3/10=.3, 8/10=.8
  });
  it('SalesToday: ukuran s tidak menampilkan baris kemarin, m menampilkannya; turun memakai kata "Turun"', async () => {
    body = { sales: { date: 'x', today: { revenue: 500, count: 1 }, yesterday: { revenue: 1000, count: 4 } } };
    await mount(<SalesTodayWidget {...props({ size: 's' })} />);
    expect(text()).toContain('Turun');
    expect(text()).not.toContain('Kemarin:');
    await act(async () => { root.render(<SalesTodayWidget {...props({ size: 'm' })} />); });
    expect(text()).toContain('Kemarin:');
  });
  it('SalesToday: baris Konsinyasi tampil pada ukuran m bila ada rincian, tidak pada s, dan aman tanpa rincian', async () => {
    body = SALES_KONS;
    await mount(<SalesTodayWidget {...props({ size: 's' })} />);
    expect(text()).not.toContain('Konsinyasi:');
    await act(async () => { root.render(<SalesTodayWidget {...props({ size: 'm' })} />); });
    expect(text()).toContain('Konsinyasi:');
    expect(text()).toContain(formatRp(300000));
    body = { sales: { date: 'x', today: { revenue: 500, count: 1 }, yesterday: { revenue: 1000, count: 4 } } };
    await act(async () => { root.render(<SalesTodayWidget {...props({ size: 'm', creds: 'k2' })} />); });
    await flush(60_000);
    expect(text()).not.toContain('Konsinyasi:');
  });
  it('LowStock: batas baris 5 pada m dan 8 pada l; produk-saja bila tanpa bahan baku; aman bila kosong', async () => {
    const items = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, name: `Produk ${i}`, qty: i + 1, min: 20 }));
    body = { lowstock: { products: { count: 12, items } } };
    await mount(<LowStockWidget {...props({ size: 'm' })} />);
    expect(document.querySelectorAll('.dsk-wg-row')).toHaveLength(5);
    expect(text()).toContain('+7 lainnya');
    await act(async () => { root.render(<LowStockWidget {...props({ size: 'l' })} />); });
    expect(document.querySelectorAll('.dsk-wg-row')).toHaveLength(8);
    body = { lowstock: { products: { count: 0, items: [] } } };
    await act(async () => { root.render(<LowStockWidget {...props({ size: 'l', creds: 'baru' })} />); });
    await flush(60_000);
    expect(text()).toContain('Semua stok aman');
  });
  it('WalletBalance: saldo negatif ditandai dan total tampil; tanpa dompet aktif ada pesan', async () => {
    body = WALLET;
    await mount(<WalletBalanceWidget {...props()} />);
    expect(document.querySelector('.dsk-wg-rval[data-neg="true"]')?.textContent).toBe(formatRp(-250000));
    body = { wallets: { wallets: [], total: 0 } };
    await act(async () => { root.render(<WalletBalanceWidget {...props({ creds: 'x2' })} />); });
    await flush(60_000);
    expect(text()).toContain('Belum ada dompet aktif');
  });
});
