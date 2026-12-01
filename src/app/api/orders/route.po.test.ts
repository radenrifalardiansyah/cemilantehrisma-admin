import { beforeEach, describe, expect, it, vi } from 'vitest';

// Tes POST /api/orders untuk Kasir dengan poPeriodId. DB palsu (cocokkan teks SQL) + semua layanan luar di-mock.
// Membuktikan alur validasi dan SQL yang dijalankan, BUKAN penguncian baris Postgres sungguhan.

const st = vi.hoisted(() => ({
  period: null as Record<string, unknown> | null,
  items: [] as Record<string, unknown>[],
  used: [] as { product_id: string; used: string }[],
  inserts: [] as { text: string; values: unknown[] }[],
  queries: [] as string[],
  schemaReady: true,
}));

vi.mock('@/lib/firebase-admin', () => ({ getDb: () => ({}) }));
vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));
vi.mock('next/server', () => ({ NextRequest: class {}, after: (fn: () => void) => fn() }));
vi.mock('@/lib/rbac', () => ({ requirePermission: async () => ({ username: 'kasir1', role: 'kasir' }) }));
vi.mock('@/lib/history', () => ({ logHistory: async () => {} }));
vi.mock('@/lib/notifications', () => ({ notify: vi.fn(async () => {}) }));
vi.mock('@/lib/low-stock', () => ({ notifyProductLowStock: vi.fn() }));
vi.mock('@/lib/low-stock-consign', () => ({ notifyConsignLowStock: vi.fn() }));
vi.mock('@/lib/consign-audit', () => ({ auditConsign: vi.fn() }));
vi.mock('@/lib/store-consign', () => ({ createStoreConsignSale: vi.fn() }));
vi.mock('@/lib/revalidate', () => ({ revalidateProductStock: vi.fn(), revalidateStorefront: vi.fn() }));
vi.mock('@/lib/stock-pg', () => ({
  readProductsForDeltasPg: async (_tx: unknown, deltas: Map<string, number>) => ({
    products: new Map([...deltas.keys()].map(id => [id, { id, exists: true, currentQty: 0, name: `Produk ${id}`, openPO: false, costPrice: 100 }])),
    shortages: [], shortageDetails: [{ productId: 'x', message: 'stok 0' }],
  }),
  readWarehouseShortagesPg: async () => ['gudang kosong'],
  applyStockDeltaPg: vi.fn(), writeStockLedgerEntryPg: vi.fn(),
}));
vi.mock('@/lib/db', () => {
  const tx = (strings: TemplateStringsArray | unknown[], ...values: unknown[]) => {
    if (!(strings as { raw?: unknown }).raw) return { helper: strings };
    const text = (strings as unknown as string[]).join('?').replace(/\s+/g, ' ').trim();
    if (!/^(select|insert|update|delete|with)/i.test(text)) return { frag: text, values };
    st.queries.push(text);
    if (text.includes("to_regclass('po_periods')")) return Promise.resolve([{ ok: st.schemaReady }]);
    if (text.includes('from po_periods p where p.id = ? for update')) return Promise.resolve(st.period ? [st.period] : []);
    if (text.includes('from po_period_items')) return Promise.resolve(st.items);
    if (text.includes('jsonb_array_elements')) return Promise.resolve(st.used);
    if (text.includes('from products where id in')) return Promise.resolve([
      { id: 'a', name: 'Keripik', stock_qty: '0', price: '15000', weight: '250g' }, { id: 'b', name: 'Kacang', stock_qty: '0', price: '7000', weight: '' },
      { id: 'z', name: 'Non PO', stock_qty: '9', price: '5000', weight: '' },
    ]);
    if (text.startsWith('insert into orders')) st.inserts.push({ text, values });
    return Promise.resolve([]);
  };
  return { getSql: () => ({ begin: async (cb: (t: unknown) => unknown) => cb(tx), ...{} }), parseJsonb: (v: unknown) => v };
});

import { POST } from './route';

const body = (over: Record<string, unknown> = {}) => ({
  poPeriodId: 'p1', date: '2026-12-01', customerName: 'Budi', paymentMethod: 'tunai', subtotal: 30000, total: 30000,
  warehouseId: 'w1', items: [{ productId: 'a', name: 'Keripik', qty: 2, price: 15000, subtotal: 30000 }], ...over,
});
const call = (b: unknown) => POST({ json: async () => b } as never);
const OPEN = { id: 'p1', name: 'PO Desember', status: 'open', effective_open: true, opens_at: new Date('2026-11-30'), closes_at: new Date('2027-01-01') };

beforeEach(() => {
  st.period = { ...OPEN };
  st.items = [{ id: 'i1', period_id: 'p1', product_id: 'a', quota: 5, price_override: '12000' }, { id: 'i2', period_id: 'p1', product_id: 'b', quota: 3, price_override: null }];
  st.used = []; st.inserts = []; st.queries = []; st.schemaReady = true;
});

describe('POST /api/orders dengan poPeriodId', () => {
  it('sukses: tersimpan po_period_id, status baru (stok tidak dipotong), harga dari price_override, total dihitung ulang', async () => {
    const res = await call(body());
    expect(res.status).toBe(200);
    expect(st.inserts).toHaveLength(1);
    const { text, values } = st.inserts[0];
    expect(text).toContain('created_at');
    expect(values).toContain('baru');
    expect(values).toContain(false); // stock_cut = false: stok baru dipotong saat Selesai
    const poFrag = values.filter((v): v is { frag: string; values: unknown[] } => !!v && typeof v === 'object' && 'frag' in v);
    expect(poFrag.some(f => f.frag.includes('po_period_id'))).toBe(true);
    expect(poFrag.some(f => f.values.includes('p1'))).toBe(true);
    const items = JSON.parse(values.find(v => typeof v === 'string' && v.startsWith('[')) as string);
    expect(items[0]).toMatchObject({ productId: 'a', price: 12000, subtotal: 24000 });
    expect(values).toContain(24000); // subtotal & total
    expect(st.queries.some(q => q.includes('update products'))).toBe(false);
  });

  it('campur produk non-PO ditolak 409 po_issue/mixed dan tidak menyimpan pesanan', async () => {
    const res = await call(body({ items: [{ productId: 'a', qty: 1, price: 1 }, { productId: 'z', name: 'Non PO', qty: 1, price: 5000 }] }));
    expect(res.status).toBe(409);
    const j = await res.json();
    expect(j).toMatchObject({ code: 'po_issue', items: [{ name: 'Non PO', reason: 'mixed' }] });
    expect(st.inserts).toHaveLength(0);
  });

  it('periode tidak efektif terbuka ditolak (closed)', async () => {
    st.period = { ...OPEN, status: 'closed', effective_open: false };
    const res = await call(body());
    expect(res.status).toBe(409);
    expect((await res.json()).items).toEqual([{ name: 'PO Desember', reason: 'closed' }]);
    expect(st.inserts).toHaveLength(0);
  });

  it('kuota habis ditolak dengan sisa; kuota dihitung termasuk yang sudah terpakai', async () => {
    st.used = [{ product_id: 'a', used: '4' }];
    const res = await call(body());
    expect(res.status).toBe(409);
    expect((await res.json()).items).toEqual([{ name: 'Keripik', reason: 'quota', available: 1 }]);
    expect(st.inserts).toHaveLength(0);
  });

  it('periode dan item dikunci for update sebelum produk dibaca', async () => {
    await call(body());
    const iPeriod = st.queries.findIndex(q => q.includes('from po_periods p where p.id = ? for update'));
    const iItems = st.queries.findIndex(q => q.includes('from po_period_items') && q.includes('for update'));
    expect(iPeriod).toBeGreaterThanOrEqual(0);
    expect(iItems).toBeGreaterThan(iPeriod);
  });

  it('periode tidak ada -> 400; migrasi belum jalan -> 400 dengan pesan jelas', async () => {
    st.period = null;
    expect((await call(body())).status).toBe(400);
    st.schemaReady = false;
    const { _resetPoSchemaCacheForTest } = await import('@/lib/po-periods-pg');
    _resetPoSchemaCacheForTest();
    const res = await call(body());
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('migrasi');
  });

  it('poPeriodId tanpa item ditolak 400', async () => {
    expect((await call(body({ items: [] }))).status).toBe(400);
  });

  it('tanpa poPeriodId alur lama tidak menyentuh tabel PO (stok kurang tetap ditolak seperti biasa)', async () => {
    const res = await call(body({ poPeriodId: undefined }));
    expect(res.status).toBe(400);
    expect(st.queries.some(q => q.includes('po_period'))).toBe(false);
  });
});
