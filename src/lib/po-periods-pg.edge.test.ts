import { describe, expect, it } from 'vitest';
import {
  checkQuotaForOrder, decideTransition, isPeriodEffectivelyOpen, parsePeriodBody, remainingOf, sumQtyByProduct, validateKasirPoOrder,
} from './po-periods-pg';

// Kasus tepi tambahan PO berperiode (review QA). Tes yang GAGAL di sini menandai celah nyata di kode produksi
// (lihat laporan review); jangan di-skip. Semua murni, tanpa DB.

const NOW = new Date('2026-12-01T05:00:00Z');
const ok = { name: 'PO', opensAt: '2026-12-01T00:00:00Z', closesAt: '2026-12-05T00:00:00Z' };

describe('periode efektif terbuka: opens_at inklusif, closes_at eksklusif (keputusan pemilik)', () => {
  const p = { status: 'open', opens_at: new Date('2026-12-01T00:00:00Z'), closes_at: new Date('2026-12-05T00:00:00Z') };
  it('tepat di opens_at sudah terbuka; tepat di closes_at sudah TUTUP', () => {
    expect(isPeriodEffectivelyOpen(p, new Date('2026-12-01T00:00:00Z'))).toBe(true);
    expect(isPeriodEffectivelyOpen(p, new Date('2026-12-05T00:00:00Z'))).toBe(false);
  });
  it('1 ms sebelum closes_at masih terbuka; 1 ms sebelum opens_at belum buka', () => {
    expect(isPeriodEffectivelyOpen(p, new Date('2026-12-04T23:59:59.999Z'))).toBe(true);
    expect(isPeriodEffectivelyOpen(p, new Date('2026-11-30T23:59:59.999Z'))).toBe(false);
  });
});

describe('kuota tepat sisa dan qty ganda produk sama', () => {
  const names = new Map([['a', 'Keripik']]);
  const quota = new Map([['a', 10]]);
  it('tepat sisa lolos, sisa + 1 ditolak dengan available benar', () => {
    const used = new Map([['a', 7]]);
    expect(checkQuotaForOrder(new Map([['a', 3]]), quota, used, names)).toEqual([]);
    expect(checkQuotaForOrder(new Map([['a', 4]]), quota, used, names)).toEqual([{ name: 'Keripik', reason: 'quota', available: 3 }]);
  });
  it('terpakai sudah melebihi kuota (data lama) -> available 0, bukan negatif', () => {
    expect(checkQuotaForOrder(new Map([['a', 1]]), quota, new Map([['a', 12]]), names)).toEqual([{ name: 'Keripik', reason: 'quota', available: 0 }]);
    expect(remainingOf(10, 12)).toBe(0);
  });
  it('tiga baris produk sama (2+2+2) dijumlah 6 lalu dibandingkan dengan sisa 5', () => {
    const want = sumQtyByProduct([{ productId: 'a', qty: 2 }, { productId: 'a', qty: 2 }, { productId: 'a', qty: 2 }]);
    expect(want.get('a')).toBe(6);
    expect(checkQuotaForOrder(want, quota, new Map([['a', 5]]), names)).toEqual([{ name: 'Keripik', reason: 'quota', available: 5 }]);
  });
  it('qty berupa string numerik dihitung (sama dengan perilaku ::numeric di SQL)', () => {
    expect(sumQtyByProduct([{ productId: 'a', qty: '3' }]).get('a')).toBe(3);
  });
  it('qty negatif/NaN/Infinity dilewati: tidak mengurangi kebutuhan kuota', () => {
    const m = sumQtyByProduct([{ productId: 'a', qty: 2 }, { productId: 'a', qty: -2 }, { productId: 'a', qty: NaN }]);
    expect(m.get('a')).toBe(2);
  });
});

describe('validateKasirPoOrder: harga dan batas', () => {
  const names = new Map([['a', 'A']]);
  const base = { period: { name: 'PO', status: 'open', opens_at: new Date('2026-11-30T00:00:00Z'), closes_at: new Date('2026-12-05T00:00:00Z') }, used: new Map<string, number>(), names, now: NOW };
  it('override tidak valid (0, desimal, negatif) memakai harga katalog item, TIDAK gratis (keputusan pemilik)', () => {
    for (const bad of [0, 0.5, -1000]) {
      const r = validateKasirPoOrder({ ...base, periodItems: [{ productId: 'a', quota: 5, priceOverride: bad }], items: [{ productId: 'a', qty: 2, price: 15000, subtotal: 30000 }] });
      expect(r.issues).toEqual([]);
      expect(r.items[0]).toMatchObject({ price: 15000, subtotal: 30000 });
    }
  });
  it('override valid (bulat > 0) menimpa harga dan subtotal dihitung ulang', () => {
    const r = validateKasirPoOrder({ ...base, periodItems: [{ productId: 'a', quota: 5, priceOverride: 12000 }], items: [{ productId: 'a', qty: 2, price: 15000 }] });
    expect(r.items[0]).toMatchObject({ price: 12000, subtotal: 24000 });
  });
  it('keranjang kosong tidak menghasilkan isu (route yang menolak 400)', () => {
    expect(validateKasirPoOrder({ ...base, periodItems: [{ productId: 'a', quota: 5, priceOverride: null }], items: [] }).issues).toEqual([]);
  });
  it('periode tepat di closes_at sudah tutup untuk pesanan Kasir; 1 ms sebelumnya masih diterima', () => {
    const pi = [{ productId: 'a', quota: 5, priceOverride: null }];
    const items = [{ productId: 'a', qty: 1 }];
    expect(validateKasirPoOrder({ ...base, now: new Date('2026-12-05T00:00:00Z'), periodItems: pi, items }).issues).toEqual([{ name: 'PO', reason: 'closed' }]);
    expect(validateKasirPoOrder({ ...base, now: new Date('2026-12-04T23:59:59.999Z'), periodItems: pi, items }).issues).toEqual([]);
  });
});

describe('transisi status: kasus ilegal', () => {
  const closes = new Date('2026-12-05T00:00:00Z');
  it('open pada periode yang SUDAH open ditolak 409 (bukan dianggap sukses)', () => {
    expect(decideTransition('open', { status: 'open', closes_at: closes }, null, 2, NOW)).toMatchObject({ status: 409 });
  });
  it('close pada periode closed ditolak 409', () => {
    expect(decideTransition('close', { status: 'closed', closes_at: closes }, null, 2, NOW)).toMatchObject({ status: 409 });
  });
  it('reopen pada periode open atau draft ditolak 409', () => {
    expect(decideTransition('reopen', { status: 'open', closes_at: closes }, null, 2, NOW)).toMatchObject({ status: 409 });
    expect(decideTransition('reopen', { status: 'draft', closes_at: closes }, null, 2, NOW)).toMatchObject({ status: 409 });
  });
  it('status tidak dikenal tidak bisa dibuka', () => {
    expect(decideTransition('open', { status: 'archived', closes_at: closes }, null, 2, NOW)).toMatchObject({ status: 409 });
  });
  it('close tidak peduli periode lain/jumlah item (selalu boleh dari open)', () => {
    expect(decideTransition('close', { status: 'open', closes_at: closes }, { name: 'X' }, 0, NOW)).toEqual({ to: 'closed' });
  });
});

describe('parsePeriodBody: validasi yang lolos tetapi gagal di database (jadi 500, bukan 400)', () => {
  it('tanggal ambil yang tidak ada di kalender (31 Februari) ditolak', () => {
    // new Date('2026-02-31T00:00:00Z') valid di V8 (meluber ke 3 Maret), tetapi Postgres menolak "2026-02-31"
    // (date/time field value out of range) -> INSERT/UPDATE melempar -> HTTP 500.
    const r = parsePeriodBody({ ...ok, pickupDate: '2026-02-31' }, true);
    expect('error' in r && r.error).toContain('Tanggal ambil');
  });
  it('tanggal ambil 31 April dan 30 Februari juga ditolak', () => {
    expect('error' in parsePeriodBody({ ...ok, pickupDate: '2026-04-31' }, true)).toBe(true);
    expect('error' in parsePeriodBody({ ...ok, pickupDate: '2026-02-30' }, true)).toBe(true);
    expect('error' in parsePeriodBody({ ...ok, pickupDate: '2027-02-29' }, true)).toBe(true);
  });
  it('kuota di atas batas integer Postgres (2147483647) ditolak', () => {
    // kolom quota bertipe integer; 2147483648 -> "integer out of range" -> HTTP 500.
    const r = parsePeriodBody({ ...ok, items: [{ productId: 'a', quota: 2147483648 }] }, true);
    expect('error' in r && r.error).toContain('Kuota');
  });
  it('kuota 2147483647 (batas) masih diterima', () => {
    expect('value' in parsePeriodBody({ ...ok, items: [{ productId: 'a', quota: 2147483647 }] }, true)).toBe(true);
  });
  it('kuota kosong/null tidak diam-diam menjadi 0', () => {
    // Number('') dan Number(null) = 0: klien yang lupa mengirim kuota membuat produk berkuota 0 tanpa pesan.
    expect('error' in parsePeriodBody({ ...ok, items: [{ productId: 'a', quota: null }] }, true)).toBe(true);
    expect('error' in parsePeriodBody({ ...ok, items: [{ productId: 'a', quota: '' }] }, true)).toBe(true);
  });
  it('tanggal ambil valid (29 Februari tahun kabisat) diterima', () => {
    expect('value' in parsePeriodBody({ ...ok, pickupDate: '2028-02-29' }, true)).toBe(true);
  });
});
