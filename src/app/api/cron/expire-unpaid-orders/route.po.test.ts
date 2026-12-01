import { beforeEach, describe, expect, it, vi } from 'vitest';

// Cron kedaluwarsa: pesanan PO berperiode dikecualikan (query kandidat + cek ulang dalam transaksi), dan jalur
// lama tidak rusak sebelum migrasi (kolom po_period_id belum ada -> filter dilewati).

const st = vi.hoisted(() => ({
  ready: true, queries: [] as string[], candidates: [{ id: 'o1' }] as { id: string }[],
  order: null as Record<string, unknown> | null, cancelled: 0,
}));

vi.mock('@/lib/firebase-admin', () => ({ getDb: () => ({}) }));
vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));
vi.mock('next/server', () => ({ NextRequest: class {}, after: (fn: () => void) => fn() }));
vi.mock('@/lib/notifications', () => ({ notify: vi.fn(async () => {}) }));
vi.mock('@/lib/history', () => ({ logHistory: vi.fn(async () => {}) }));
vi.mock('@/lib/closing', () => ({ orderClosingLock: async () => null }));
vi.mock('@/lib/order-payments-pg', () => ({ paidAmountOf: async () => 0 }));
vi.mock('@/lib/order-cancel', () => ({ applyOrderCancellationInTx: async () => { st.cancelled++; return {}; } }));
vi.mock('@/lib/revalidate', () => ({ revalidateProductStock: vi.fn(), revalidateStorefront: vi.fn() }));
vi.mock('@/lib/db', () => {
  const tx = (strings: TemplateStringsArray | unknown[], ...values: unknown[]) => {
    if (!(strings as { raw?: unknown }).raw) return { helper: strings, values };
    const text = (strings as unknown as string[]).join('?').replace(/\s+/g, ' ').trim();
    if (!/^(select|insert|update|delete|with)/i.test(text)) return { frag: text };
    st.queries.push(text + ' ' + values.map(v => (v && typeof v === 'object' && 'frag' in v ? (v as { frag: string }).frag : '')).join(' '));
    if (text.includes("to_regclass('po_periods')")) return Promise.resolve([{ ok: st.ready }]);
    if (text.includes('select o.id from orders o')) return Promise.resolve(st.candidates);
    if (text.startsWith('select * from orders where id')) return Promise.resolve(st.order ? [st.order] : []);
    return Promise.resolve([]);
  };
  return { getSql: () => Object.assign(tx, { begin: async (cb: (t: unknown) => unknown) => cb(tx) }), parseJsonb: (v: unknown) => v };
});

import { GET } from './route';
import { _resetPoSchemaCacheForTest } from '@/lib/po-periods-pg';

const req = { headers: { get: () => 'Bearer s3cret' } } as never;
const order = (over: Record<string, unknown> = {}) => ({
  id: 'o1', invoice_no: 'INV-1', source: 'portal', status: 'baru', payment_status: 'belum_lunas', transfer_proof_url: null,
  fulfillment_status: null, items: [], created_at: new Date(Date.now() - 48 * 3600_000), updated_at: null, ...over,
});

beforeEach(() => {
  process.env.CRON_SECRET = 's3cret';
  st.ready = true; st.queries = []; st.cancelled = 0; st.order = order(); st.candidates = [{ id: 'o1' }];
  _resetPoSchemaCacheForTest();
});

describe('cron expire-unpaid-orders dan PO', () => {
  it('query kandidat mengecualikan po_period_id bila migrasi sudah jalan', async () => {
    await GET(req);
    expect(st.queries.find(q => q.includes('select o.id from orders o'))).toContain('po_period_id is null');
  });
  it('sebelum migrasi: filter PO dilewati tapi cron lama tetap membatalkan pesanan kedaluwarsa', async () => {
    st.ready = false;
    const res = await GET(req);
    expect(st.queries.find(q => q.includes('select o.id from orders o'))).not.toContain('po_period_id');
    expect((await res.json()).cancelled).toBe(1);
    expect(st.cancelled).toBe(1);
  });
  it('cek ulang dalam transaksi: pesanan PO yang lolos jadi kandidat tidak dibatalkan', async () => {
    st.order = order({ po_period_id: 'p1' });
    const res = await GET(req);
    const j = await res.json();
    expect(j).toMatchObject({ cancelled: 0, skipped: 1 });
    expect(st.cancelled).toBe(0);
  });
  it('pesanan non-PO kedaluwarsa tetap dibatalkan', async () => {
    const j = await (await GET(req)).json();
    expect(j.cancelled).toBe(1);
  });
});
