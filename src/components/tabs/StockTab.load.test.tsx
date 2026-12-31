// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupKit } from './sectionTestKit';
import StockTab from './StockTab';

// Hitungan "Aktif" di Gudang: satu request stok untuk semua gudang (dulu satu per gudang).
const WH = ['g1', 'g2', 'g3'].map(id => ({ id, name: `Gudang ${id}`, location: '', description: '' }));
const urls = () => vi.mocked(fetch).mock.calls.map(c => String(c[0]).replace(/^https?:\/\/[^/]+/, ''));
const aktif = () => [...document.querySelectorAll('p,span,div')].find(e => e.textContent === 'Aktif')!.parentElement!.textContent;
let kit: ReturnType<typeof setupKit>;
beforeEach(() => { kit = setupKit({}); });
afterEach(() => kit.cleanup());
const show = async (stock: unknown) => {
  kit.cleanup();
  kit = setupKit({ '/api/warehouses': { warehouses: WH }, '/api/warehouses/stock': stock });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  await kit.show(<StockTab creds="x" products={[]} categories={[]} />);
};

describe('Gudang: muat awal', () => {
  it('satu request stok; gudang di luar daftar tidak ikut dihitung', async () => {
    const s = [{ productId: 'p', productName: 'P', stockQty: 1 }];
    await show({ stock: { g1: s, g3: s, terhapus: s } });
    expect(urls().filter(u => u.startsWith('/api/warehouses')).sort()).toEqual(['/api/warehouses', '/api/warehouses/stock']);
    expect(aktif()).toMatch(/2/);
  });
  it('stok gagal dimuat: daftar gudang tetap tampil', async () => {
    await show({ __status: 500 });
    expect(document.body.textContent).toContain('Gudang g2');
  });
});
