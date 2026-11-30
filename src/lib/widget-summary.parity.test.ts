import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isRevenueOrder, isRevenueRecap } from '@/lib/widget-summary';

// Penjaga drift: widget "Penjualan hari ini" menyalin predikat omzet dari analytics/overview. Bila salah satu berubah tanpa yang lain,
// angka widget dan Dashboard akan berbeda. Dibaca sebagai teks (predikat overview adalah ekspresi inline, tidak diekspor).
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\s+/g, ' ');

describe('widget-summary vs Dashboard (analytics/overview)', () => {
  it('predikat omzet pesanan di overview masih persis: != baru, != dibatalkan, != belum_lunas, tanpa cicilan', () => {
    expect(read('src/app/api/analytics/overview/route.ts'))
      .toContain("orders.filter(o => (o.status !== 'baru') && o.paymentStatus !== 'belum_lunas' && o.status !== 'dibatalkan' && !o.hasPayments)");
  });
  it('isRevenueOrder memberi hasil sama untuk semua kombinasi status x pembayaran x cicilan', () => {
    for (const status of ['baru', 'dibatalkan', 'selesai', 'diproses', 'dikirim']) for (const paymentStatus of ['lunas', 'belum_lunas']) for (const hasPayments of [true, false]) {
      const dashboard = (status !== 'baru') && paymentStatus !== 'belum_lunas' && status !== 'dibatalkan' && !hasPayments;
      expect(isRevenueOrder({ status, paymentStatus, hasPayments }), `${status}/${paymentStatus}/${hasPayments}`).toBe(dashboard);
    }
  });
  it('ambang stok menipis di SQL widget sama dengan hitungan produk/bahan di overview', () => {
    const w = read('src/lib/widget-summary.ts'), o = read('src/app/api/analytics/overview/route.ts');
    expect(o).toContain('not open_po and min_stock > 0 and stock_qty > 0 and stock_qty <= min_stock');
    expect(w).toContain('where not open_po and min_stock > 0 and stock_qty > 0 and stock_qty <= min_stock');
    expect(w).toContain('where min_stock > 0 and stock_qty > 0 and stock_qty <= min_stock');
  });
  it('konsinyasi: predikat rekap di overview masih persis (bukan belum_lunas; rekap berpembayaran dihitung per pembayaran dengan nominal + biaya lain)', () => {
    const src = read('src/app/api/analytics/overview/route.ts');
    expect(src).toContain("const countedRecaps = recaps.filter(r => r.paymentStatus !== 'belum_lunas');");
    expect(src).toContain('...recapDocs.filter(r => !r.hasPayments),');
    expect(src).toContain('totalRevenue: p.totalRevenue + p.totalOtherCosts');
    for (const paymentStatus of ['lunas', 'sebagian', 'belum_lunas']) for (const hasPayments of [true, false]) {
      const dashboard = !hasPayments && paymentStatus !== 'belum_lunas';
      expect(isRevenueRecap({ paymentStatus, hasPayments }), `${paymentStatus}/${hasPayments}`).toBe(dashboard);
    }
  });
});
