import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/wallet-balances-core', () => ({ computeWalletBalances: vi.fn(async () => ({ balances: { a: 1500, b: -200, n: 999999 }, unassigned: 0, totalTx: 0 })) }));
vi.mock('@/lib/payables-pg', () => ({ loadPayableRows: vi.fn(async () => [{ id: 'p1', supplierId: 's', supplierName: 'Toko Gula', poNumber: null, grNumber: null, date: '2026-10-01', total: 500, paid: 100, dueDate: '2026-11-20', walletId: null, remaining: 400, state: 'sebagian', dueStatus: 'later', dueDays: 5 }]) }));
vi.mock('@/lib/installment-payments-report', () => ({ fetchInstallmentPayments: vi.fn(async () => []) }));

import { bucketSales, isRevenueRecap, getOrdersPending, getWalletSummary, getWalletSummaryCached, getLowStock, isRevenueOrder, resetWalletSummaryCache, wibTodayYesterday, WALLET_SUMMARY_TTL_MS } from './widget-summary';
import { computeWalletBalances } from '@/lib/wallet-balances-core';
import { loadPayableRows } from '@/lib/payables-pg';
import { getAgenda } from './widget-summary';

const at = (iso: string) => new Date(iso);
const order = (over: Partial<{ total: number; status: string; paymentStatus: string; hasPayments: boolean; createdAt: Date }> = {}) =>
  ({ total: 100, status: 'selesai', paymentStatus: 'lunas', hasPayments: false, createdAt: at('2026-11-26T05:00:00+07:00'), ...over });

describe('wibTodayYesterday', () => {
  it('memakai hari kalender WIB (bukan UTC)', () => {
    // 00:30 WIB tanggal 27 = 17:30 UTC tanggal 26
    expect(wibTodayYesterday(at('2026-11-26T17:30:00Z'))).toEqual({ today: '2026-11-27', yesterday: '2026-11-26' });
    // 23:30 WIB tanggal 26 = 16:30 UTC tanggal 26
    expect(wibTodayYesterday(at('2026-11-26T16:30:00Z'))).toEqual({ today: '2026-11-26', yesterday: '2026-11-25' });
  });
});

describe('isRevenueOrder (definisi omzet = Dashboard)', () => {
  it('baru, dibatalkan, belum lunas, dan ber-cicilan tidak dihitung', () => {
    expect(isRevenueOrder(order())).toBe(true);
    expect(isRevenueOrder(order({ status: 'baru' }))).toBe(false);
    expect(isRevenueOrder(order({ status: 'dibatalkan' }))).toBe(false);
    expect(isRevenueOrder(order({ paymentStatus: 'belum_lunas' }))).toBe(false);
    expect(isRevenueOrder(order({ hasPayments: true }))).toBe(false);
  });
});

describe('bucketSales: batas hari WIB', () => {
  const T = '2026-11-26', Y = '2026-11-25';
  it('transaksi 23:59 WIB masuk hari itu, 00:01 WIB masuk hari berikutnya (bukan terbelah di tengah malam UTC)', () => {
    const s = bucketSales([
      order({ total: 10, createdAt: at('2026-11-25T23:59:00+07:00') }),   // kemarin
      order({ total: 20, createdAt: at('2026-11-26T00:01:00+07:00') }),   // hari ini
      order({ total: 30, createdAt: at('2026-11-26T23:59:59+07:00') }),   // hari ini
      order({ total: 40, createdAt: at('2026-11-27T00:01:00+07:00') }),   // besok: tidak ikut
      order({ total: 50, createdAt: at('2026-11-24T23:59:00+07:00') }),   // lusa-kemarin: tidak ikut
    ], [], T, Y);
    expect(s.today).toEqual({ revenue: 50, count: 2 });
    expect(s.yesterday).toEqual({ revenue: 10, count: 1 });
  });
  it('cicilan dihitung di hari uang diterima, dan pesanannya sendiri tidak dihitung dua kali', () => {
    const s = bucketSales(
      [order({ total: 1000, hasPayments: true, createdAt: at('2026-11-25T10:00:00+07:00') })],
      [{ amount: 400, paidAt: at('2026-11-25T11:00:00+07:00') }, { amount: 600, paidAt: at('2026-11-26T09:00:00+07:00') }],
      T, Y,
    );
    expect(s.yesterday).toEqual({ revenue: 400, count: 1 });
    expect(s.today).toEqual({ revenue: 600, count: 1 });
  });
  it('pesanan tidak sah tidak masuk; kosong menghasilkan nol', () => {
    expect(bucketSales([order({ status: 'baru' }), order({ status: 'dibatalkan' })], [], T, Y).today).toEqual({ revenue: 0, count: 0 });
  });
});

describe('bucketSales: konsinyasi (rekap Mitra) sama dengan Dashboard', () => {
  const T = '2026-11-26', Y = '2026-11-25';
  const recap = (o: Partial<{ totalRevenue: number; paymentStatus: string; hasPayments: boolean; createdAt: Date }> = {}) =>
    ({ totalRevenue: 100_000, paymentStatus: 'lunas', hasPayments: false, createdAt: at('2026-11-26T10:00:00+07:00'), ...o });
  it('isRevenueRecap: belum_lunas tidak dihitung; rekap yang punya pembayaran dihitung per pembayaran, bukan lewat total rekap', () => {
    expect(isRevenueRecap({ paymentStatus: 'lunas', hasPayments: false })).toBe(true);
    expect(isRevenueRecap({ paymentStatus: 'sebagian', hasPayments: false })).toBe(true);      // selain belum_lunas dihitung (seperti overview)
    expect(isRevenueRecap({ paymentStatus: 'belum_lunas', hasPayments: false })).toBe(false);
    expect(isRevenueRecap({ paymentStatus: 'lunas', hasPayments: true })).toBe(false);
  });
  it('rekap lunas ikut total hari rekap dibuat dan tercatat di rincian konsinyasi; pesanan POS/Online tidak masuk rincian konsinyasi', () => {
    const s = bucketSales([order({ total: 50_000 })], [], T, Y, [recap({ totalRevenue: 250_000 })]);
    expect(s.today).toEqual({ revenue: 300_000, count: 2 });
    expect(s.consignment.today).toEqual({ revenue: 250_000, count: 1 });
    expect(s.consignment.yesterday).toEqual({ revenue: 0, count: 0 });
  });
  it('rekap belum lunas dan rekap yang punya pembayaran TIDAK dihitung lewat total rekap; pembayarannya dihitung di hari uang diterima', () => {
    const s = bucketSales([], [], T, Y,
      [recap({ paymentStatus: 'belum_lunas' }), recap({ hasPayments: true, totalRevenue: 900_000 })],
      [{ amount: 400_000, paidAt: at('2026-11-25T15:00:00+07:00') }, { amount: 500_000, paidAt: at('2026-11-26T09:00:00+07:00') }]);
    expect(s.yesterday).toEqual({ revenue: 400_000, count: 1 });
    expect(s.today).toEqual({ revenue: 500_000, count: 1 });
    expect(s.consignment.today).toEqual({ revenue: 500_000, count: 1 });
    expect(s.consignment.yesterday).toEqual({ revenue: 400_000, count: 1 });
  });
  it('batas hari WIB untuk rekap: 23:59 WIB kemarin vs 00:01 WIB hari ini; hari lain tidak ikut', () => {
    const s = bucketSales([], [], T, Y, [
      recap({ totalRevenue: 1, createdAt: at('2026-11-25T23:59:00+07:00') }),
      recap({ totalRevenue: 2, createdAt: at('2026-11-26T00:01:00+07:00') }),
      recap({ totalRevenue: 4, createdAt: at('2026-11-27T00:01:00+07:00') }),
      recap({ totalRevenue: 8, createdAt: at('2026-11-24T23:59:00+07:00') }),
    ]);
    expect(s.yesterday).toEqual({ revenue: 1, count: 1 });
    expect(s.today).toEqual({ revenue: 2, count: 1 });
  });
  it('tanpa data konsinyasi: perilaku lama tidak berubah dan rincian konsinyasi nol', () => {
    const s = bucketSales([order({ total: 70 })], [], T, Y);
    expect(s.today).toEqual({ revenue: 70, count: 1 });
    expect(s.consignment).toEqual({ today: { revenue: 0, count: 0 }, yesterday: { revenue: 0, count: 0 } });
  });
});

// sql tiruan: mengembalikan baris sesuai potongan teks query.
const fakeSql = (handler: (q: string, values: unknown[]) => unknown[]) => ((s: TemplateStringsArray, ...v: unknown[]) => Promise.resolve(handler(s.join('?'), v))) as never;

describe('getWalletSummary', () => {
  it('hanya dompet aktif (filter di query) dan total = jumlah saldo dompet aktif, termasuk negatif; saldo dompet nonaktif tidak masuk total', async () => {
    const all = [{ id: 'a', name: 'Kas', color: null, active: true }, { id: 'b', name: 'BCA', color: '#fff', active: true }, { id: 'n', name: 'Lama', color: null, active: false }];
    const sql = fakeSql(q => {
      expect(q).toContain('where is_active');
      return all.filter(w => w.active);
    });
    const r = await getWalletSummary(sql);
    expect(r.wallets.map(w => w.id)).toEqual(['a', 'b']);
    expect(r.total).toBe(1300);
    expect(r.wallets[0].color).toBe('#D4691E');
    expect(r.wallets[1].balance).toBe(-200);
  });
  it('dompet aktif tanpa transaksi bersaldo 0', async () => {
    const r = await getWalletSummary(fakeSql(() => [{ id: 'z', name: 'Baru', color: null }]));
    expect(r.wallets[0].balance).toBe(0);
  });
});

describe('getOrdersPending / getLowStock', () => {
  it('menormalkan hitungan string ke angka; baris kosong -> nol', async () => {
    expect(await getOrdersPending(fakeSql(() => [{ waiting: '3', processing: '2', shipping: '1', ready: '0', unpaid: '4' }]))).toEqual({ waiting: 3, processing: 2, shipping: 1, ready: 0, unpaid: 4 });
    expect(await getOrdersPending(fakeSql(() => []))).toEqual({ waiting: 0, processing: 0, shipping: 0, ready: 0, unpaid: 0 });
  });
  it('aturan ambang sama dengan Dashboard dan bahan baku hanya bila diminta', async () => {
    const queries: string[] = [];
    const sql = fakeSql(q => { queries.push(q); return q.includes('from products') ? [{ id: 'p', name: 'Teh', stock_qty: '2', min_stock: '5', total: '7' }] : [{ id: 'm', name: 'Gula', unit: 'kg', stock_qty: '1', min_stock: '3', total: '1' }]; });
    const only = await getLowStock(sql, false);
    expect(only.materials).toBeUndefined();
    expect(only.products).toEqual({ count: 7, items: [{ id: 'p', name: 'Teh', qty: 2, min: 5 }] });
    expect(queries[0]).toContain('not open_po and min_stock > 0 and stock_qty > 0 and stock_qty <= min_stock');
    const both = await getLowStock(sql, true);
    expect(both.materials?.items[0]).toEqual({ id: 'm', name: 'Gula', unit: 'kg', qty: 1, min: 3 });
    expect(queries[queries.length - 1]).toContain('min_stock > 0 and stock_qty > 0 and stock_qty <= min_stock');
  });
});

describe('urutan stok menipis: rasio numerik (bukan pembagian bulat)', () => {
  it('query memakai ::numeric / nullif dan tie-break nama lalu id; aturan ambang tidak berubah', async () => {
    const queries: string[] = [];
    const sql = fakeSql(q => { queries.push(q); return []; });
    await getLowStock(sql, true);
    for (const q of queries) {
      expect(q).toContain('order by (stock_qty::numeric / nullif(min_stock, 0)) asc, name asc, id asc');
      expect(q).not.toContain('order by (stock_qty / min_stock)');
      expect(q).toContain('min_stock > 0 and stock_qty > 0 and stock_qty <= min_stock');
    }
  });
});

describe('getWalletSummaryCached (cache singkat 15 dtk, khusus widget)', () => {
  const sql = fakeSql(() => [{ id: 'a', name: 'Kas', color: null }]);
  const compute = vi.mocked(computeWalletBalances);
  const setup = () => { vi.useFakeTimers(); resetWalletSummaryCache(); compute.mockClear(); };
  const teardown = () => { vi.useRealTimers(); resetWalletSummaryCache(); };

  it('dua panggilan dalam TTL memanggil compute sekali (dan berbagi hasil); setelah TTL memanggil lagi', async () => {
    setup();
    try {
      const a = await getWalletSummaryCached(sql);
      const b = await getWalletSummaryCached(sql);
      expect(compute).toHaveBeenCalledTimes(1);
      expect(b).toBe(a);
      vi.advanceTimersByTime(WALLET_SUMMARY_TTL_MS - 1);
      await getWalletSummaryCached(sql);
      expect(compute).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(2);
      await getWalletSummaryCached(sql);
      expect(compute).toHaveBeenCalledTimes(2);
    } finally { teardown(); }
  });
  it('panggilan serentak berbagi satu perhitungan; galat tidak di-cache', async () => {
    setup();
    try {
      await Promise.all([getWalletSummaryCached(sql), getWalletSummaryCached(sql)]);
      expect(compute).toHaveBeenCalledTimes(1);
      resetWalletSummaryCache(); compute.mockClear();
      compute.mockRejectedValueOnce(new Error('db'));
      await expect(getWalletSummaryCached(sql)).rejects.toThrow('db');
      await getWalletSummaryCached(sql);
      expect(compute).toHaveBeenCalledTimes(2);
    } finally { teardown(); }
  });
});

describe('getAgenda (sumber server)', () => {
  const NOW = new Date('2026-11-15T10:00:00+07:00');
  const recapRows = [
    { id: 'r1', location_id: 'l1', location_name: 'Mitra A', total_revenue: '1000', paid_amount: '250', due_date: new Date('2026-11-20T00:00:00Z'), wallet_id: null, created_at: new Date('2026-10-01T03:00:00Z') },
    { id: 'r2', location_id: 'l1', location_name: 'Mitra A', total_revenue: '500', paid_amount: '500', due_date: new Date('2026-11-21T00:00:00Z'), wallet_id: null, created_at: new Date('2026-10-02T03:00:00Z') },   // lunas
  ];
  it('piutang: due_date (00:00 UTC) dibaca sebagai hari kalender WIB yang sama; sisa dihitung; yang lunas tidak muncul; query berfilter belum lunas + punya jatuh tempo', async () => {
    const qs: string[] = [];
    const sql = fakeSql(q => { qs.push(q); return recapRows; });
    const r = await getAgenda(sql, { from: '2026-11-01', to: '2026-11-30', receivables: true, payables: false }, NOW);
    expect(r.items).toEqual([{ date: '2026-11-20', kind: 'receivable', title: 'Piutang Mitra A', amount: 750, tab: 'consignment', overdue: false }]);
    expect(qs[0]).toContain("payment_status = 'belum_lunas' and r.due_date is not null");
    expect(qs[0]).toContain('limit');
    expect(loadPayableRows).not.toHaveBeenCalled();
  });
  it('hutang saja: tidak menjalankan query piutang; memakai sisa pembelian', async () => {
    const qs: string[] = [];
    vi.mocked(loadPayableRows).mockClear();
    const r = await getAgenda(fakeSql(q => { qs.push(q); return []; }), { from: '2026-11-01', to: '2026-11-30', receivables: false, payables: true }, NOW);
    expect(qs).toHaveLength(0);
    expect(r.items).toEqual([{ date: '2026-11-20', kind: 'payable', title: 'Hutang Toko Gula', amount: 400, tab: 'materials', overdue: false }]);
  });
  it('hari WIB: jatuh tempo 23:59 WIB tanggal X tetap tanggal X, dan "hari ini" ditentukan WIB (bukan UTC)', async () => {
    // 2026-11-15T17:30Z = 00:30 WIB tanggal 16 -> hari ini 16, jatuh tempo 15 sudah overdue
    const r = await getAgenda(fakeSql(() => [{ ...recapRows[0], due_date: new Date('2026-11-15T00:00:00Z') }]), { from: '2026-11-01', to: '2026-11-30', receivables: true, payables: false }, new Date('2026-11-15T17:30:00Z'));
    expect(r.items[0]).toMatchObject({ date: '2026-11-15', overdue: true });
    const r2 = await getAgenda(fakeSql(() => [{ ...recapRows[0], due_date: new Date('2026-11-15T00:00:00Z') }]), { from: '2026-11-01', to: '2026-11-30', receivables: true, payables: false }, new Date('2026-11-15T16:30:00Z'));
    expect(r2.items[0]).toMatchObject({ date: '2026-11-15', overdue: false });   // 23:30 WIB tanggal 15 = hari jatuh tempo, belum overdue
  });
});
