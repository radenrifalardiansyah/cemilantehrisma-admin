import { beforeEach, describe, expect, it, vi } from 'vitest';

// Tes PUT /api/orders/[id] (edit item) pada pesanan PO berperiode. DB palsu (cocokkan teks SQL).
// Kuota PO menurut kontrak: tidak boleh terlampaui oleh jalur mana pun yang mengubah qty pesanan non-batal.
// Tes yang GAGAL menandai celah nyata (lihat laporan review); jangan di-skip.

const st = vi.hoisted(() => ({
  order: null as Record<string, unknown> | null,
  quota: 10,
  usedByOthers: 0,
  updates: [] as string[],
  queries: [] as string[],
}));

vi.mock('@/lib/firebase-admin', () => ({ getDb: () => ({}) }));
vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));
vi.mock('next/server', () => ({ NextRequest: class {}, after: (fn: () => void) => fn() }));
vi.mock('@/lib/rbac', () => ({ requirePermission: async () => ({ username: 'admin', role: 'admin' }) }));
vi.mock('@/lib/history', () => ({ logHistory: async () => {} }));
vi.mock('@/lib/low-stock', () => ({ notifyProductLowStock: vi.fn() }));
vi.mock('@/lib/settings-pg', () => ({ getSettings: async () => ({}) }));
vi.mock('@/lib/revalidate', () => ({ revalidateProductStock: vi.fn(), revalidateStorefront: vi.fn() }));
vi.mock('@/lib/store-consign', () => ({ voidStoreConsignSaleForOrder: vi.fn() }));
vi.mock('@/lib/closing', () => ({ orderClosingLock: async () => null }));
vi.mock('@/lib/order-payments-pg', () => ({ paidAmountOf: async () => 0 }));
vi.mock('@/lib/order-stock-pg', () => ({ restoreOrderStockInTxPg: vi.fn() }));
vi.mock('@/lib/stock-pg', () => ({
  readProductsForDeltasPg: async () => ({ products: new Map(), shortages: [] }),
  readWarehouseShortagesPg: async () => [],
  applyStockDeltaPg: vi.fn(), writeStockLedgerEntryPg: vi.fn(),
}));
vi.mock('@/lib/db', () => {
  const tx = (strings: TemplateStringsArray | unknown[], ...values: unknown[]) => {
    if (!(strings as { raw?: unknown }).raw) return { helper: strings, values };
    const text = (strings as unknown as string[]).join('?').replace(/\s+/g, ' ').trim();
    if (!/^(select|insert|update|delete|with)/i.test(text)) return { frag: text, values };
    st.queries.push(text);
    if (text.startsWith('select * from orders where id = ?')) return Promise.resolve(st.order ? [st.order] : []);
    if (text.startsWith('update orders set')) st.updates.push(text);
    if (text.includes('from po_periods p where p.id = ?')) {
      return Promise.resolve([{ id: 'p1', name: 'PO', status: 'open', effective_open: true, opens_at: new Date('2026-11-30'), closes_at: new Date('2027-01-01') }]);
    }
    if (text.includes('from po_period_items')) return Promise.resolve([{ id: 'i1', period_id: 'p1', product_id: 'a', quota: st.quota, price_override: '12000' }]);
    if (text.includes('jsonb_array_elements')) return Promise.resolve([{ product_id: 'a', used: String(st.usedByOthers + 2) }]);
    return Promise.resolve([]);
  };
  const sql = Object.assign(tx, { begin: async (cb: (t: unknown) => unknown) => cb(tx) });
  return { getSql: () => sql, parseJsonb: (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v) };
});

import { PUT } from './route';

const ctx = { params: Promise.resolve({ id: 'o1' }) };
const poOrder = () => ({
  id: 'o1', invoice_no: 'INV-1', date: null, customer_name: 'Budi', customer_phone: '0812', customer_id: null,
  items: JSON.stringify([{ productId: 'a', name: 'Keripik', weight: '', qty: 2, price: 12000, subtotal: 24000 }]),
  subtotal: '24000', discount: null, total: '24000', pdf_url: null, status: 'baru', source: 'portal', delivery_method: null,
  address: null, note: null, payment_method: null, payment_status: 'belum_lunas', amount_paid: null, change_amount: null,
  transfer_bank: null, transfer_amount: null, transfer_proof_url: null, stock_cut: false, stock_restored: false,
  warehouse_id: null, warehouse_name: null, wallet_id: null, shift_id: null, po_period_id: 'p1',
  created_at: new Date('2026-12-01T05:00:00Z'), updated_at: null,
});
const edit = (qty: number, extra: Record<string, unknown> = {}) => PUT({
  json: async () => ({
    customerName: 'Budi', subtotal: 12000 * qty, total: 12000 * qty,
    items: [{ productId: 'a', name: 'Keripik', weight: '', qty, price: 12000, subtotal: 12000 * qty }], ...extra,
  }),
} as never, ctx);

beforeEach(() => { st.order = poOrder(); st.quota = 10; st.usedByOthers = 0; st.updates = []; st.queries = []; });

describe('PUT /api/orders/[id] pada pesanan PO berperiode', () => {
  it('menaikkan qty melewati sisa kuota periode ditolak (kuota 10, pesanan ini 2 -> 50)', async () => {
    const res = await edit(50);
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(st.updates).toEqual([]);
  });
  it('menaikkan qty sampai tepat kuota (2 -> 10) diterima', async () => {
    const res = await edit(10);
    expect(res.status).toBe(200);
  });
  it('mengurangi qty (2 -> 1) selalu diterima', async () => {
    expect((await edit(1)).status).toBe(200);
  });
  it('edit item pesanan PO mengunci baris periode lebih dulu (urutan kunci periode -> item -> produk)', async () => {
    await edit(3);
    const lockedPeriod = st.queries.findIndex(q => q.includes('from po_periods p where p.id = ? for update'));
    expect(lockedPeriod).toBeGreaterThanOrEqual(0);
  });
  it('pesanan non-PO: edit item tidak menyentuh tabel PO (alur lama tidak berubah)', async () => {
    st.order = { ...poOrder(), po_period_id: null };
    const res = await edit(50);
    expect(res.status).toBe(200);
    expect(st.queries.some(q => q.includes('po_period'))).toBe(false);
  });
});
