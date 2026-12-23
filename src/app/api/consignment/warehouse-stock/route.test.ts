import { beforeEach, describe, expect, it, vi } from 'vitest';

// Stok gudang untuk form Kirim Stok: izin Mitra (consignment.view), bukan settings; warehouseId wajib.
const h = vi.hoisted(() => ({
  perm: null as null | { feature: unknown; action: unknown },
  denied: false,
  queries: [] as unknown[][],
}));

vi.mock('next/server', () => ({ NextRequest: class {} }));
vi.mock('@/lib/rbac', () => ({
  requirePermission: vi.fn(async (_req: unknown, feature: unknown, action: unknown) => {
    h.perm = { feature, action };
    return h.denied ? new Response('no', { status: 403 }) : { username: 'kasir', role: 'mitra' };
  }),
}));
vi.mock('@/lib/db', () => ({
  getSql: () => (_s: TemplateStringsArray, ...v: unknown[]) => {
    h.queries.push(v);
    return Promise.resolve([{ product_id: 'p1', stock_qty: '120' }, { product_id: 'p2', stock_qty: '0' }]);
  },
}));

import { GET } from './route';

const req = (qs: string) => ({ url: `http://x/api/consignment/warehouse-stock${qs}` }) as never;

beforeEach(() => { h.perm = null; h.denied = false; h.queries = []; });

describe('GET /api/consignment/warehouse-stock', () => {
  it('memakai izin consignment.view dan mengembalikan stok per produk (angka)', async () => {
    const r = await GET(req('?warehouseId=W1'));
    expect(h.perm).toEqual({ feature: 'consignment', action: 'view' });
    expect(await r.json()).toEqual({ stocks: [{ productId: 'p1', stockQty: 120 }, { productId: 'p2', stockQty: 0 }] });
    expect(h.queries).toEqual([['W1']]);
  });

  it('warehouseId kosong → 400 tanpa query', async () => {
    const r = await GET(req(''));
    expect(r.status).toBe(400);
    expect(h.queries).toHaveLength(0);
  });

  it('tanpa izin → respons guard diteruskan', async () => {
    h.denied = true;
    const r = await GET(req('?warehouseId=W1'));
    expect(r.status).toBe(403);
    expect(h.queries).toHaveLength(0);
  });
});
