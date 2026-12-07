import { describe, it, expect } from 'vitest';
import { buildMitraWaSummary, paymentNote, periodShort, type MitraPaymentSummary, type SummarySection, type SummaryRecap } from './mitra-wa-summary';

const sec = (name: string, jual: number, nilai: number, payment?: MitraPaymentSummary) => ({
  locationName: name, totals: { jual, nilaiJual: nilai },
  products: [{ productName: 'Mie Kremes', jual, nilaiJual: nilai }], payment,
}) as unknown as SummarySection;

describe('mitra-wa-summary', () => {
  it('periode ringkas', () => {
    expect(periodShort('2026-12-01', '2026-12-10')).toBe('1 Des – 10 Des 2026');
    expect(periodShort('2026-12-01', '2026-12-01')).toBe('1 Des 2026');
  });
  it('keterangan status', () => {
    expect(paymentNote({ lunasCount: 2, lunasTotal: 100, belumCount: 0, belumTotal: 0, belumPaid: 0 })).toContain('Lunas (2 rekap)');
    const n = paymentNote({ lunasCount: 1, lunasTotal: 50000, belumCount: 1, belumTotal: 90000, belumPaid: 30000 });
    expect(n).toMatch(/Belum lunas Rp\s?60\.000/);
    expect(n).toContain('dicicil');
    expect(paymentNote(undefined)).toBe('');
  });
  it('urut alami, lewati mitra tanpa penjualan, total gabungan', () => {
    const msg = buildMitraWaSummary({ storeName: 'Toko', from: '2026-12-01', to: '2026-12-10', generatedAt: 'x', sections: [sec('Masmus 10', 2, 20000), sec('Masmus 2', 10, 90000), sec('Masmus 3', 0, 0)] });
    expect(msg.indexOf('Masmus 2')).toBeLessThan(msg.indexOf('Masmus 10'));
    expect(msg).not.toContain('Masmus 3');
    expect(msg).toContain('1 mitra tanpa penjualan');
    expect(msg).toContain('12 pcs');
  });
});

import { buildRecapsWaSummary } from './mitra-wa-summary';
describe('buildRecapsWaSummary', () => {
  const rc = (loc: string, sold: number, rev: number, st: 'lunas' | 'belum_lunas', day: number, paid = 0): SummaryRecap => ({
    locationId: loc, locationName: loc, items: [{ productName: 'Mie', qtySold: sold, revenue: rev }], totalRevenue: rev, paymentStatus: st, paidAmount: paid,
    createdAt: { seconds: Date.UTC(2026, 11, day, 5) / 1000 },
  });
  it('gabung per mitra, urut alami, periode & status', () => {
    const m = buildRecapsWaSummary({ storeName: 'Toko', generatedAt: 'x', recaps: [rc('Masmus 10', 1, 9000, 'lunas', 5), rc('Masmus 2', 6, 54000, 'belum_lunas', 1, 4000), rc('Masmus 2', 4, 36000, 'lunas', 10)] });
    expect(m.indexOf('Masmus 2')).toBeLessThan(m.indexOf('Masmus 10'));
    expect(m).toContain('Periode : 1 Des – 10 Des 2026');
    expect(m).toContain('10 pcs');
    expect(m).toMatch(/Belum lunas Rp\s?50\.000/);
    expect(m).toContain('Total semua mitra : 11 pcs');
  });
  it('mitra benar-benar kosong dilewati dengan catatan; mitra hanya-retur tetap tampil', () => {
    const kosong = { ...rc('Masmus 4', 0, 0, 'lunas', 5), items: [{ productName: 'Mie', qtySold: 0, revenue: 0 }] };
    const m = buildRecapsWaSummary({ storeName: 'Toko', generatedAt: 'x', recaps: [rc('Masmus 2', 6, 54000, 'lunas', 1), kosong] });
    expect(m).not.toContain('Masmus 4');
    expect(m).toContain('1 mitra tanpa penjualan');
    expect(m).toContain('Total semua mitra : 6 pcs');
    expect(m).not.toContain('Retur semua mitra');
  });
  it('retur ditampilkan per produk, per mitra, dan total', () => {
    const withRetur = (loc: string, sold: number, retur: number, rev: number): SummaryRecap => ({ ...rc(loc, sold, rev, 'lunas', 5), items: [{ productName: 'Mie Kremes', qtySold: sold, qtyRetur: retur, revenue: rev }] });
    const m = buildRecapsWaSummary({ storeName: 'Toko', generatedAt: 'x', recaps: [withRetur('BGM 1', 3, 3, 27000), withRetur('Masmus 4', 0, 3, 0), withRetur('Spot', 2, 0, 18000)] });
    expect(m).toMatch(/Mie Kremes {3}3 pcs · Rp\s?27\.000 · retur 3 pcs/);   // terjual + retur
    expect(m).toMatch(/Mie Kremes {3}retur 3 pcs/);                          // hanya retur (Masmus 4)
    expect(m).toMatch(/Total {3}: 3 pcs · \*Rp\s?27\.000\* · retur 3 pcs/);
    expect(m).toContain('Masmus 4');
    expect(m).toMatch(/Total {3}: 0 pcs · \*Rp\s?0\* · retur 3 pcs/);
    expect(m).toMatch(/Spot[\s\S]*Total {3}: 2 pcs · \*Rp\s?18\.000\*\n/);   // tanpa retur: tidak ada akhiran retur
    expect(m).toContain('Retur semua mitra : 6 pcs');
    expect(m).toContain('Total semua mitra : 5 pcs');
  });
});
