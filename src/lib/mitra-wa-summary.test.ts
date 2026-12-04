import { describe, it, expect } from 'vitest';
import { buildMitraWaSummary, paymentNote, periodShort } from './mitra-wa-summary';

const sec = (name: string, jual: number, nilai: number, payment?: any): any => ({
  locationName: name, totals: { jual, nilaiJual: nilai },
  products: [{ productName: 'Mie Kremes', jual, nilaiJual: nilai }], payment,
});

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
