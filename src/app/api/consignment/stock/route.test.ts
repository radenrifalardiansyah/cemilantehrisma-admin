import { beforeEach, describe, expect, it, vi } from 'vitest';

// Stok titip semua lokasi: satu query, izin Mitra (consignment.view), dikelompokkan per lokasi, angka (bukan string numeric).
const h = vi.hoisted(() => ({ perm: null as null | unknown[], denied: false, queries: 0 }));
vi.mock('next/server', () => ({ NextRequest: class {} }));
vi.mock('@/lib/rbac', () => ({
  requirePermission: vi.fn(async (_req: unknown, ...p: unknown[]) => { h.perm = p; return h.denied ? new Response('no', { status: 403 }) : { username: 'u', role: 'mitra' }; }),
}));
vi.mock('@/lib/db', () => ({
  getSql: () => () => {
    h.queries++;
    return Promise.resolve([
      { locationId: 'L1', productId: 'a', productName: 'A', stockQty: '7', hargaTitip: '1000' },
      { locationId: 'L1', productId: 'b', productName: 'B', stockQty: '2', hargaTitip: '500' },
      { locationId: 'L2', productId: 'a', productName: 'A', stockQty: '1', hargaTitip: '1200' },
    ]);
  },
}));
import { GET } from './route';

beforeEach(() => { h.perm = null; h.denied = false; h.queries = 0; });

describe('GET /api/consignment/stock', () => {
  it('satu query, dikelompokkan per lokasi, angka', async () => {
    const { stock } = await (await GET({} as never)).json();
    expect(h.perm).toEqual(['consignment', 'view']);
    expect(h.queries).toBe(1);
    expect(Object.keys(stock)).toEqual(['L1', 'L2']);
    expect(stock.L1.map((s: { productId: string }) => s.productId)).toEqual(['a', 'b']);
    expect(stock.L2).toEqual([{ locationId: 'L2', productId: 'a', productName: 'A', stockQty: 1, hargaTitip: 1200 }]);
  });
  it('tanpa izin: respons guard diteruskan, tanpa query', async () => {
    h.denied = true;
    expect((await GET({} as never)).status).toBe(403);
    expect(h.queries).toBe(0);
  });
});
