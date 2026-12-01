import { beforeEach, describe, expect, it, vi } from 'vitest';

// Tes route /api/po-periods dengan DB palsu (cocokkan teks SQL). Membuktikan keputusan route (409/404/200) dan
// SQL yang dijalankan, BUKAN penguncian/indeks unik Postgres sungguhan.

const st = vi.hoisted(() => ({
  period: null as Record<string, unknown> | null,
  other: null as { name: string } | null,
  items: [] as Record<string, unknown>[],
  used: [] as { product_id: string; used: string }[],
  orderCount: 0,
  itemCount: 1,
  queries: [] as string[],
  uniqueViolationOnUpdate: false,
  revalidated: [] as string[],
}));

vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));
vi.mock('next/server', () => ({ NextRequest: class {}, after: (fn: () => void) => fn() }));
vi.mock('@/lib/rbac', () => ({ requirePermission: async () => ({ username: 'admin', role: 'admin' }) }));
vi.mock('@/lib/revalidate', () => ({ revalidateStorefront: (t: string) => { st.revalidated.push(t); } }));
vi.mock('@/lib/db', () => {
  const tx = (strings: TemplateStringsArray | unknown[]) => {
    if (!(strings as { raw?: unknown }).raw) return { helper: strings };
    const text = (strings as unknown as string[]).join('?').replace(/\s+/g, ' ').trim();
    st.queries.push(text);
    if (text.includes('from po_periods p where p.id = ?')) return Promise.resolve(st.period ? [st.period] : []);
    if (text.includes("from po_periods where status = 'open'")) return Promise.resolve(st.other ? [st.other] : []);
    if (text.includes('select count(*)::int as n from po_period_items')) return Promise.resolve([{ n: st.itemCount }]);
    if (text.includes('from po_period_items')) return Promise.resolve(st.items);
    if (text.includes('jsonb_array_elements')) return Promise.resolve(st.used);
    if (text.includes('select count(*)::int as n from orders')) return Promise.resolve([{ n: st.orderCount }]);
    if (text.includes('from products where id in')) return Promise.resolve([{ id: 'a', name: 'Keripik', stock_qty: '3', price: '15000', weight: '' }, { id: 'b', name: 'Kacang', stock_qty: '0', price: '7000', weight: '' }]);
    if (text.startsWith("update po_periods set status = 'open'") && st.uniqueViolationOnUpdate) return Promise.reject(Object.assign(new Error('dup'), { code: '23505' }));
    return Promise.resolve([]);
  };
  const sql = Object.assign(tx, { begin: async (cb: (t: unknown) => unknown) => cb(tx) });
  return { getSql: () => sql, parseJsonb: (v: unknown) => v };
});

import { PUT, DELETE } from './[id]/route';
import { POST as openPost } from './[id]/open/route';
import { POST as closePost } from './[id]/close/route';
import { POST as reopenPost } from './[id]/reopen/route';
import { GET as recapGet } from './[id]/recap/route';

const ctx = { params: Promise.resolve({ id: 'p1' }) };
const R = (b?: unknown) => ({ json: async () => b, url: 'http://x/api' }) as never;
const P = (over: Record<string, unknown> = {}) => ({
  id: 'p1', name: 'PO Desember', status: 'open', effective_open: true, opens_at: new Date('2026-11-30'), closes_at: new Date('2027-01-01'),
  pickup_date: null, pickup_note: null, payment_note: null, created_by: 'a', closed_at: null, created_at: new Date(), updated_at: new Date(), ...over,
});

beforeEach(() => {
  st.period = P(); st.other = null; st.orderCount = 0; st.itemCount = 1; st.used = []; st.queries = []; st.revalidated = []; st.uniqueViolationOnUpdate = false;
  st.items = [{ id: 'i1', period_id: 'p1', product_id: 'a', quota: 10, price_override: null }];
});

describe('PUT /api/po-periods/[id]', () => {
  it('menolak kuota di bawah terpakai dengan 409 dan pesan spesifik; tidak ada update', async () => {
    st.used = [{ product_id: 'a', used: '7' }];
    const res = await PUT(R({ items: [{ productId: 'a', quota: 6 }] }), ctx);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('Kuota Keripik tidak boleh di bawah 7 yang sudah dipesan.');
    expect(st.queries.some(q => q.startsWith('update po_periods set name'))).toBe(false);
    expect(st.revalidated).toEqual([]);
  });
  it('menghapus produk yang sudah terpesan ditolak 409', async () => {
    st.used = [{ product_id: 'a', used: '2' }];
    const res = await PUT(R({ items: [{ productId: 'b', quota: 5 }] }), ctx);
    expect(res.status).toBe(409);
  });
  it('kuota >= terpakai diterima, item di-upsert dan storefront di-revalidate tag po', async () => {
    st.used = [{ product_id: 'a', used: '7' }];
    const res = await PUT(R({ name: 'Baru', items: [{ productId: 'a', quota: 7, priceOverride: 12000 }] }), ctx);
    expect(res.status).toBe(200);
    expect(st.queries.some(q => q.startsWith('insert into po_period_items') && q.includes('on conflict (period_id, product_id)'))).toBe(true);
    expect(st.queries.some(q => q.startsWith('update po_periods set name'))).toBe(true);
    expect(st.revalidated).toEqual(['po']);
  });
  it('periode ditutup tidak bisa diubah (409); tidak ada -> 404; body invalid -> 400', async () => {
    st.period = P({ status: 'closed', effective_open: false });
    expect((await PUT(R({ name: 'x' }), ctx)).status).toBe(409);
    st.period = null;
    expect((await PUT(R({ name: 'x' }), ctx)).status).toBe(404);
    st.period = P();
    expect((await PUT(R({ items: [{ productId: 'a', quota: -2 }] }), ctx)).status).toBe(400);
  });
  it('waktu tutup <= waktu buka (gabungan nilai lama) ditolak 400', async () => {
    expect((await PUT(R({ closesAt: '2026-01-01T00:00:00Z' }), ctx)).status).toBe(400);
  });
});

describe('DELETE /api/po-periods/[id]', () => {
  it('ditolak 409 bila sudah punya pesanan', async () => {
    st.orderCount = 2;
    const res = await DELETE(R(), ctx);
    expect(res.status).toBe(409);
    expect(st.queries.some(q => q.startsWith('delete from po_periods'))).toBe(false);
  });
  it('dihapus bila tanpa pesanan', async () => {
    const res = await DELETE(R(), ctx);
    expect(res.status).toBe(200);
    expect(st.queries.some(q => q.startsWith('delete from po_periods'))).toBe(true);
    expect(st.revalidated).toEqual(['po']);
  });
});

describe('open / close / reopen', () => {
  it('open ditolak 409 bila periode lain masih open (pesan menyebut namanya)', async () => {
    st.period = P({ status: 'draft', effective_open: false });
    st.other = { name: 'PO Natal' };
    const res = await openPost(R(), ctx);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain('PO Natal');
    expect(st.queries.some(q => q.startsWith("update po_periods set status = 'open'"))).toBe(false);
  });
  it('reopen ditolak 409 bila periode lain open', async () => {
    st.period = P({ status: 'closed', effective_open: false });
    st.other = { name: 'PO Natal' };
    expect((await reopenPost(R(), ctx)).status).toBe(409);
  });
  it('open draft tanpa konflik -> 200 dan revalidate po', async () => {
    st.period = P({ status: 'draft', effective_open: false });
    const res = await openPost(R(), ctx);
    expect(res.status).toBe(200);
    expect(st.queries.some(q => q.startsWith("update po_periods set status = 'open'"))).toBe(true);
    expect(st.revalidated).toEqual(['po']);
  });
  it('dua open bersamaan: pelanggaran indeks unik dipetakan ke 409 (bukan 500)', async () => {
    st.period = P({ status: 'draft', effective_open: false });
    st.uniqueViolationOnUpdate = true;
    expect((await openPost(R(), ctx)).status).toBe(409);
  });
  it('close dari open -> 200; close dari draft -> 409; periode tidak ada -> 404', async () => {
    expect((await closePost(R(), ctx)).status).toBe(200);
    expect(st.queries.some(q => q.startsWith("update po_periods set status = 'closed'"))).toBe(true);
    st.period = P({ status: 'draft' });
    expect((await closePost(R(), ctx)).status).toBe(409);
    st.period = null;
    expect((await closePost(R(), ctx)).status).toBe(404);
  });
  it('open tanpa produk ditolak 400', async () => {
    st.period = P({ status: 'draft' }); st.itemCount = 0;
    expect((await openPost(R(), ctx)).status).toBe(400);
  });
});

describe('GET recap', () => {
  it('menghitung ordered/remaining/shortage + totals', async () => {
    st.items = [{ id: 'i1', period_id: 'p1', product_id: 'a', quota: 10, price_override: null }, { id: 'i2', period_id: 'p1', product_id: 'b', quota: 4, price_override: null }];
    st.used = [{ product_id: 'a', used: '8' }];
    st.orderCount = 3;
    const res = await recapGet(R(), ctx);
    const j = await res.json();
    expect(j.recap[0]).toMatchObject({ productId: 'a', productName: 'Keripik', quota: 10, ordered: 8, remaining: 2, warehouseStock: 3, shortage: 5 });
    expect(j.recap[1]).toMatchObject({ ordered: 0, remaining: 4, shortage: 0 });
    expect(j.totals).toEqual({ quota: 14, ordered: 8, pending: 8, remaining: 6, shortage: 5, orders: 3 });
  });
});
