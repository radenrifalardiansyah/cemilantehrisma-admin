import { beforeEach, describe, expect, it, vi } from 'vitest';

// Rute yang menarik uang dari dompet harus menolak bila saldonya jadi minus. guardWalletBalances & computeWalletBalance
// NYATA; Postgres palsu di memori (transaksi menyalin state, rollback saat error). Penguncian baris tidak ditiru.
interface Transfer { id: string; from_wallet_id: string; to_wallet_id: string; amount: string; date: string; note: string }
const h = vi.hoisted(() => ({ s: null as unknown as { transfers: Record<string, Transfer>; order: Record<string, unknown> | null; spent: Record<string, number>; initial: Record<string, number> } }));

vi.mock('@/lib/db', async orig => {
  const exec = (text: string, v: unknown[]): unknown[] => {
    const s = h.s;
    const ids = (x: unknown) => (x as { args: unknown[] }).args[0] as string[];
    if (text.includes('as total_modal')) {
      const w = v[0]; const ex = v[5];
      const ts = Object.values(s.transfers).filter(t => t.id !== ex);
      const o = s.order;
      const orders = o && o.wallet_id === w && o.status === 'selesai' && o.payment_status !== 'belum_lunas' ? Number(o.total) : 0;
      const sum = (l: Transfer[]) => l.reduce((n, t) => n + Number(t.amount), 0);
      return [{ total_in: sum(ts.filter(t => t.to_wallet_id === w)), total_out: sum(ts.filter(t => t.from_wallet_id === w)), total_expenses: s.spent[w as string] ?? 0, total_orders: orders }];
    }
    if (/^select (initial_balance, name|name, initial_balance|name) from wallets/.test(text)) return [{ name: String(v[0]), initial_balance: String(h.s.initial[v[0] as string] ?? 0) }];
    if (text.includes('from wallet_transfers where id in')) {
      if (text.startsWith('delete')) { ids(v[0]).forEach(id => delete s.transfers[id]); return []; }
      return ids(v[0]).map(id => s.transfers[id]).filter(Boolean);
    }
    if (text.startsWith('select') && text.includes('from wallet_transfers where id = ?')) return [s.transfers[v[0] as string]].filter(Boolean);
    if (text.startsWith('update wallet_transfers')) { Object.assign(s.transfers[v[5] as string], { from_wallet_id: v[0], to_wallet_id: v[1], amount: String(v[2]) }); return []; }
    if (text.startsWith('select * from orders')) return s.order ? [{ ...s.order }] : [];
    if (text.startsWith('update orders set')) { Object.assign(s.order!, (v[0] as { args: unknown[] }).args[0]); return []; }
    if (text.startsWith('delete from orders')) { s.order = null; return []; }
    if (text.includes('coalesce(sum(amount), 0) as s')) return [{ s: '0' }];
    return [];
  };
  const tx = (strings: unknown, ...values: unknown[]) => (strings as { raw?: unknown }).raw
    ? Promise.resolve(exec((strings as string[]).join('?').replace(/\s+/g, ' ').trim(), values))
    : { args: [strings, ...values] };
  return {
    ...(await orig<typeof import('@/lib/db')>()),
    getSql: () => Object.assign(tx, { begin: async (fn: (t: unknown) => unknown) => { const snap = structuredClone(h.s); try { return await fn(tx); } catch (e) { h.s = snap; throw e; } } }),
  };
});
vi.mock('next/server', () => ({ NextRequest: class {}, after: (fn: () => void) => fn() }));
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn, revalidateTag: vi.fn() }));
vi.mock('@/lib/firebase-admin', () => ({ getDb: () => ({}) }));
vi.mock('@/lib/rbac', () => ({ requirePermission: async () => ({ username: 'a', role: 'admin' }), hasPermission: async () => true }));
vi.mock('@/lib/history', () => ({ logHistory: async () => {} }));
vi.mock('@/lib/closing-settlement-history', () => ({ logLinkChanges: async () => {} }));
vi.mock('@/lib/low-stock', () => ({ notifyProductLowStock: vi.fn() }));
vi.mock('@/lib/settings-pg', () => ({ getSettings: async () => ({}) }));
vi.mock('@/lib/revalidate', () => ({ revalidateProductStock: vi.fn(), revalidateStorefront: vi.fn() }));
vi.mock('@/lib/store-consign', () => ({ voidStoreConsignSaleForOrder: vi.fn() }));
vi.mock('@/lib/closing', () => ({ orderClosingLock: async () => null }));
vi.mock('@/lib/order-payments-pg', () => ({ paidAmountOf: async () => 0 }));
vi.mock('@/lib/order-stock-pg', () => ({ restoreOrderStockInTxPg: vi.fn() }));

import { PUT as transferPut } from '@/app/api/wallet-transfers/[id]/route';
import { POST as bulkDelete } from '@/app/api/wallet-transfers/bulk-delete/route';
import { PUT as orderPut, DELETE as orderDelete } from '@/app/api/orders/[id]/route';

const req = (body: unknown) => ({ json: async () => body }) as never;
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const t = (id: string, amount: number): Transfer => ({ id, from_wallet_id: 'kas', to_wallet_id: 'bca', amount: String(amount), date: '2026-12-01', note: '' });

beforeEach(() => {
  h.s = {
    initial: { kas: 1_000_000 }, spent: {},
    transfers: { t1: t('t1', 300_000), t2: t('t2', 200_000) },
    order: { id: 'o1', invoice_no: 'INV-1', items: '[]', subtotal: '50000', total: '50000', status: 'selesai', source: 'kasir', payment_status: 'lunas', payment_method: 'cash', wallet_id: 'laci', stock_cut: true, created_at: new Date(), updated_at: null },
  };
});

describe('transfer dompet: uang di dompet tujuan sudah terpakai', () => {
  const put = (b: object) => transferPut(req({ fromWalletId: 'kas', toWalletId: 'bca', amount: 300_000, date: '2026-12-01', ...b }), ctx('t1'));

  it('hapus massal ditolak seluruhnya bila saldo jadi minus', async () => {
    h.s.spent.bca = 400_000;
    const r = await bulkDelete(req({ ids: ['t1', 't2'] }));
    expect(r.status).toBe(400);
    expect((await r.json()).error).toContain('minus');
    expect(Object.keys(h.s.transfers)).toEqual(['t1', 't2']);
  });
  it('hapus massal diterima bila uangnya belum terpakai', async () => {
    expect((await bulkDelete(req({ ids: ['t1', 't2'] }))).status).toBe(200);
    expect(h.s.transfers).toEqual({});
  });
  it('mengecilkan jumlah atau mengganti dompet tujuan ditolak bila dompet tujuan lama jadi minus', async () => {
    h.s.spent.bca = 400_000;
    expect((await put({ amount: 100_000 })).status).toBe(400);
    expect((await put({ toWalletId: 'dana' })).status).toBe(400);
    expect(h.s.transfers.t1).toMatchObject({ amount: '300000', to_wallet_id: 'bca' });
  });
  it('ganti catatan dan pengecilan yang masih cukup diterima; transfer tidak ada = 404', async () => {
    h.s.spent.bca = 400_000;
    expect((await put({ note: 'x' })).status).toBe(200);
    expect((await put({ amount: 200_000 })).status).toBe(200);
    expect((await transferPut(req({ fromWalletId: 'kas', toWalletId: 'bca', amount: 1 }), ctx('zz'))).status).toBe(404);
  });
});

describe('pesanan lunas: uangnya sudah terpakai', () => {
  const edit = (total: number) => orderPut(req({ customerName: 'B', items: [{ name: 'x', weight: '', qty: 1, price: total, subtotal: total }], subtotal: total, total }), ctx('o1'));

  it('batal, hapus, belum lunas, dan edit total turun ditolak; pesanan tidak berubah', async () => {
    h.s.spent.laci = 50_000;
    const before = structuredClone(h.s.order);
    for (const r of [
      await orderPut(req({ status: 'dibatalkan' }), ctx('o1')), await orderDelete(req({}), ctx('o1')),
      await orderPut(req({ paymentStatus: 'belum_lunas' }), ctx('o1')), await edit(10_000),
    ]) {
      expect(r.status).toBe(400);
      expect((await r.json()).error).toContain('minus');
    }
    expect(h.s.order).toEqual(before);
  });
  it('edit total naik tetap diterima', async () => {
    h.s.spent.laci = 50_000;
    expect((await edit(60_000)).status).toBe(200);
  });
  it('saldo cukup: batal diterima', async () => {
    expect((await orderPut(req({ status: 'dibatalkan' }), ctx('o1'))).status).toBe(200);
    expect(h.s.order!.status).toBe('dibatalkan');
  });
  it('pesanan belum lunas: hapus tidak terhalang saldo dompet', async () => {
    h.s.spent.laci = 50_000; h.s.order!.payment_status = 'belum_lunas';
    expect((await orderDelete(req({}), ctx('o1'))).status).toBe(200);
  });
});
