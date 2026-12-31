import { beforeEach, describe, expect, it, vi } from 'vitest';

// Stok semua gudang: satu query, izin sama dengan endpoint per gudang (settings.view), dikelompokkan per gudang dan urut nama.
const h = vi.hoisted(() => ({ perm: null as null | unknown[], denied: false, queries: 0 }));
vi.mock('next/server', () => ({ NextRequest: class {} }));
vi.mock('@/lib/rbac', () => ({
  requirePermission: vi.fn(async (_req: unknown, ...p: unknown[]) => { h.perm = p; return h.denied ? new Response('no', { status: 403 }) : { username: 'u', role: 'admin' }; }),
}));
vi.mock('@/lib/db', () => ({
  getSql: () => () => {
    h.queries++;
    return Promise.resolve([
      { warehouse_id: 'g1', product_id: 'b', product_name: 'Nama Lama', stock_qty: '2', name: 'Teh' },
      { warehouse_id: 'g1', product_id: 'a', product_name: 'Produk Terhapus', stock_qty: '7', name: null },
      { warehouse_id: 'g2', product_id: 'a', product_name: null, stock_qty: '1', name: 'Kopi' },
    ]);
  },
}));
import { GET } from './route';

beforeEach(() => { h.perm = null; h.denied = false; h.queries = 0; });

describe('GET /api/warehouses/stock', () => {
  it('satu query, dikelompokkan per gudang, urut nama, nama terbaru dipakai, angka', async () => {
    const { stock } = await (await GET({} as never)).json();
    expect(h.perm).toEqual(['settings', 'view']);
    expect(h.queries).toBe(1);
    expect(stock).toEqual({
      g1: [{ productId: 'a', productName: 'Produk Terhapus', stockQty: 7 }, { productId: 'b', productName: 'Teh', stockQty: 2 }],
      g2: [{ productId: 'a', productName: 'Kopi', stockQty: 1 }],
    });
  });
  it('tanpa izin: respons guard diteruskan, tanpa query', async () => {
    h.denied = true;
    expect((await GET({} as never)).status).toBe(403);
    expect(h.queries).toBe(0);
  });
});
