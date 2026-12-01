import { describe, expect, it } from 'vitest';
import {
  buildRecap, checkQuotaForOrder, decideTransition, isPeriodEffectivelyOpen, parsePeriodBody, quotaBelowUsedProblems,
  recapTotals, remainingOf, sumQtyByProduct, validateKasirPoOrder,
} from './po-periods-pg';

const NOW = new Date('2026-12-01T05:00:00Z');
const period = (over: Partial<{ status: string; opens_at: Date; closes_at: Date; name: string }> = {}) => ({
  name: 'PO Desember', status: 'open', opens_at: new Date('2026-11-30T00:00:00Z'), closes_at: new Date('2026-12-05T00:00:00Z'), ...over,
});

describe('isPeriodEffectivelyOpen', () => {
  it('open dan di dalam rentang waktu', () => expect(isPeriodEffectivelyOpen(period(), NOW)).toBe(true));
  it('status open tapi closes_at lewat = efektif tertutup', () => expect(isPeriodEffectivelyOpen(period({ closes_at: new Date('2026-12-01T04:00:00Z') }), NOW)).toBe(false));
  it('belum waktunya buka', () => expect(isPeriodEffectivelyOpen(period({ opens_at: new Date('2026-12-02T00:00:00Z') }), NOW)).toBe(false));
  it('draft/closed tidak pernah terbuka', () => {
    expect(isPeriodEffectivelyOpen(period({ status: 'draft' }), NOW)).toBe(false);
    expect(isPeriodEffectivelyOpen(period({ status: 'closed' }), NOW)).toBe(false);
  });
});

describe('kuota tidak boleh di bawah terpakai', () => {
  const names = new Map([['a', 'Keripik'], ['b', 'Kacang']]);
  const used = new Map([['a', 10], ['b', 0]]);
  it('menolak kuota di bawah terpakai dengan pesan spesifik', () => {
    const p = quotaBelowUsedProblems([{ productId: 'a', quota: 9, priceOverride: null }], used, names);
    expect(p).toEqual(['Kuota Keripik tidak boleh di bawah 10 yang sudah dipesan']);
  });
  it('kuota sama dengan terpakai diterima', () => {
    expect(quotaBelowUsedProblems([{ productId: 'a', quota: 10, priceOverride: null }], used, names)).toEqual([]);
  });
  it('menghapus produk yang sudah terpesan dianggap kuota 0 (ditolak)', () => {
    expect(quotaBelowUsedProblems([{ productId: 'b', quota: 5, priceOverride: null }], used, names)).toHaveLength(1);
  });
  it('produk tanpa pesanan boleh dihapus/diturunkan ke 0', () => {
    expect(quotaBelowUsedProblems([{ productId: 'b', quota: 0, priceOverride: null }], new Map([['b', 0]]), names)).toEqual([]);
  });
});

describe('checkQuotaForOrder', () => {
  const names = new Map([['a', 'Keripik']]);
  it('qty melebihi sisa -> quota + available', () => {
    expect(checkQuotaForOrder(new Map([['a', 3]]), new Map([['a', 10]]), new Map([['a', 8]]), names)).toEqual([{ name: 'Keripik', reason: 'quota', available: 2 }]);
  });
  it('tepat sama dengan sisa diterima', () => {
    expect(checkQuotaForOrder(new Map([['a', 2]]), new Map([['a', 10]]), new Map([['a', 8]]), names)).toEqual([]);
  });
  it('produk bukan milik periode = mixed', () => {
    expect(checkQuotaForOrder(new Map([['z', 1]]), new Map([['a', 10]]), new Map(), names)[0].reason).toBe('mixed');
  });
  it('remaining tidak pernah negatif', () => expect(remainingOf(5, 9)).toBe(0));
});

describe('sumQtyByProduct', () => {
  it('menjumlah per produk dan melewati qty tak valid', () => {
    const m = sumQtyByProduct([{ productId: 'a', qty: 2 }, { productId: 'a', qty: 3 }, { productId: 'b', qty: 0 }, { qty: 4 }]);
    expect([...m]).toEqual([['a', 5]]);
  });
});

describe('recap & shortage', () => {
  const items = [{ productId: 'a', quota: 20 }, { productId: 'b', quota: 5 }, { productId: 'c', quota: 5 }];
  const products = new Map([['a', { name: 'A', stock: 4 }], ['b', { name: 'B', stock: 50 }]]);
  const rows = buildRecap(items, new Map([['a', 10], ['b', 5]]), products);
  it('shortage = max(0, terpesan - stok gudang)', () => {
    expect(rows[0]).toMatchObject({ productName: 'A', ordered: 10, remaining: 10, warehouseStock: 4, shortage: 6 });
    expect(rows[1]).toMatchObject({ ordered: 5, remaining: 0, shortage: 0 });
  });
  it('produk tanpa pesanan/stok: 0', () => expect(rows[2]).toMatchObject({ ordered: 0, remaining: 5, warehouseStock: 0, shortage: 0 }));
  it('totals', () => expect(recapTotals(rows, 7)).toEqual({ quota: 30, ordered: 15, pending: 15, remaining: 15, shortage: 6, orders: 7 }));
});

describe('parsePeriodBody', () => {
  const ok = { name: 'PO', opensAt: '2026-12-01T00:00:00Z', closesAt: '2026-12-05T00:00:00Z' };
  it('create menerima body valid', () => {
    const r = parsePeriodBody({ ...ok, items: [{ productId: 'a', quota: 5, priceOverride: 12000 }, { productId: 'b', quota: 0 }] }, true);
    expect('value' in r && r.value.items).toEqual([{ productId: 'a', quota: 5, priceOverride: 12000 }, { productId: 'b', quota: 0, priceOverride: null }]);
  });
  it.each([
    [{ ...ok, name: ' ' }, 'Nama'],
    [{ ...ok, closesAt: '2026-11-01T00:00:00Z' }, 'Waktu tutup harus setelah'],
    [{ ...ok, opensAt: 'bukan-tanggal' }, 'Waktu buka'],
    [{ ...ok, pickupDate: '01-12-2026' }, 'Tanggal ambil'],
    [{ ...ok, items: [{ productId: 'a', quota: -1 }] }, 'Kuota'],
    [{ ...ok, items: [{ productId: 'a', quota: 1.5 }] }, 'Kuota'],
    [{ ...ok, items: [{ productId: 'a', quota: 1 }, { productId: 'a', quota: 2 }] }, 'dua kali'],
    [{ ...ok, items: [{ productId: 'a', quota: 1, priceOverride: -5 }] }, 'Harga PO'],
  ])('menolak %j', (body, msg) => {
    const r = parsePeriodBody(body, true);
    expect('error' in r && r.error).toContain(msg);
  });
  it('update parsial tidak mewajibkan field lain', () => {
    expect(parsePeriodBody({ pickupNote: ' ambil di toko ' }, false)).toEqual({ value: { pickupNote: 'ambil di toko' } });
  });
});

describe('validateKasirPoOrder', () => {
  const periodItems = [{ productId: 'a', quota: 5, priceOverride: 9000 }, { productId: 'b', quota: 3, priceOverride: null }];
  const names = new Map([['a', 'A'], ['b', 'B'], ['z', 'Z']]);
  const base = { period: period(), periodItems, used: new Map<string, number>(), names, now: NOW };
  it('campur dengan non-PO ditolak', () => {
    const r = validateKasirPoOrder({ ...base, items: [{ productId: 'a', qty: 1 }, { productId: 'z', qty: 1 }] });
    expect(r.issues).toEqual([{ name: 'Z', reason: 'mixed' }]);
  });
  it('item tanpa productId dianggap campur', () => {
    expect(validateKasirPoOrder({ ...base, items: [{ qty: 1, name: 'Manual' }] }).issues[0]).toEqual({ name: 'Manual', reason: 'mixed' });
  });
  it('periode tutup ditolak', () => {
    const r = validateKasirPoOrder({ ...base, period: period({ status: 'closed' }), items: [{ productId: 'a', qty: 1 }] });
    expect(r.issues).toEqual([{ name: 'PO Desember', reason: 'closed' }]);
  });
  it('kuota habis ditolak dengan sisa', () => {
    const r = validateKasirPoOrder({ ...base, used: new Map([['a', 5]]), items: [{ productId: 'a', qty: 1 }] });
    expect(r.issues).toEqual([{ name: 'A', reason: 'quota', available: 0 }]);
  });
  it('qty baris ganda produk sama dijumlah sebelum cek kuota', () => {
    const r = validateKasirPoOrder({ ...base, items: [{ productId: 'b', qty: 2 }, { productId: 'b', qty: 2 }] });
    expect(r.issues).toEqual([{ name: 'B', reason: 'quota', available: 3 }]);
  });
  it('lolos: harga memakai price_override, katalog dipertahankan bila kosong', () => {
    const r = validateKasirPoOrder({ ...base, items: [{ productId: 'a', qty: 2, price: 15000 }, { productId: 'b', qty: 1, price: 7000 }] });
    expect(r.issues).toEqual([]);
    expect(r.items[0]).toMatchObject({ price: 9000, subtotal: 18000 });
    expect(r.items[1]).toMatchObject({ price: 7000 });
  });
  it('effectiveOpen dari DB menimpa perbandingan jam aplikasi', () => {
    const r = validateKasirPoOrder({ ...base, effectiveOpen: false, items: [{ productId: 'a', qty: 1 }] });
    expect(r.issues[0].reason).toBe('closed');
  });
});

describe('decideTransition', () => {
  const draft = { status: 'draft', closes_at: new Date('2026-12-05T00:00:00Z') };
  it('open ditolak 409 bila periode lain masih open, pesan menyebut namanya', () => {
    const r = decideTransition('open', draft, { name: 'PO Natal' }, 2, NOW);
    expect(r).toEqual({ error: expect.stringContaining('"PO Natal"'), status: 409 });
  });
  it('reopen sama: ditolak bila ada periode lain open', () => {
    expect('error' in decideTransition('reopen', { ...draft, status: 'closed' }, { name: 'X' }, 2, NOW)).toBe(true);
  });
  it('open draft tanpa konflik -> open', () => expect(decideTransition('open', draft, null, 2, NOW)).toEqual({ to: 'open' }));
  it('open tanpa produk ditolak', () => expect(decideTransition('open', draft, null, 0, NOW)).toMatchObject({ status: 400 }));
  it('open dengan closes_at lewat ditolak', () => {
    expect(decideTransition('open', { ...draft, closes_at: new Date('2026-11-01T00:00:00Z') }, null, 2, NOW)).toMatchObject({ status: 400 });
  });
  it('close hanya dari open; open hanya dari draft; reopen hanya dari closed', () => {
    expect(decideTransition('close', draft, null, 1, NOW)).toMatchObject({ status: 409 });
    expect(decideTransition('close', { ...draft, status: 'open' }, null, 1, NOW)).toEqual({ to: 'closed' });
    expect(decideTransition('open', { ...draft, status: 'closed' }, null, 1, NOW)).toMatchObject({ status: 409 });
    expect(decideTransition('reopen', draft, null, 1, NOW)).toMatchObject({ status: 409 });
  });
});

describe('perbaikan review: pending, reopen, validasi, batas waktu', () => {
  it('shortage memakai pending (pesanan Selesai tidak dihitung ganda)', () => {
    const rows = buildRecap([{ productId: 'a', quota: 20 }], new Map([['a', 10]]), new Map([['a', { name: 'A', stock: 4 }]]), new Map([['a', 3]]));
    expect(rows[0]).toMatchObject({ ordered: 10, pending: 3, remaining: 10, shortage: 0 });
  });
  it('tepat di closes_at sudah tutup', () => {
    const p = { status: 'open', opens_at: new Date('2026-12-01T00:00:00Z'), closes_at: new Date('2026-12-05T00:00:00Z') };
    expect(isPeriodEffectivelyOpen(p, new Date('2026-12-05T00:00:00Z'))).toBe(false);
    expect(isPeriodEffectivelyOpen(p, new Date('2026-12-04T23:59:59.999Z'))).toBe(true);
  });
  const closed = { status: 'closed', opens_at: new Date('2026-11-01T00:00:00Z'), closes_at: new Date('2026-11-05T00:00:00Z') };
  it('reopen dengan closes_at lewat butuh closesAt baru', () => {
    expect(decideTransition('reopen', closed, null, 1, NOW)).toEqual({ error: 'Atur waktu tutup baru untuk membuka kembali.', status: 400 });
    expect(decideTransition('reopen', closed, null, 1, NOW, new Date('2026-12-10T00:00:00Z'))).toEqual({ to: 'open' });
    expect(decideTransition('reopen', closed, null, 1, NOW, new Date('2026-11-30T00:00:00Z'))).toMatchObject({ status: 400 });
  });
  it('priceOverride 0/desimal ditolak; kuota kosong ditolak', () => {
    const ok = { name: 'PO', opensAt: '2026-12-01T00:00:00Z', closesAt: '2026-12-05T00:00:00Z' };
    expect('error' in parsePeriodBody({ ...ok, items: [{ productId: 'a', quota: 1, priceOverride: 0 }] }, true)).toBe(true);
    expect('error' in parsePeriodBody({ ...ok, items: [{ productId: 'a', quota: 1, priceOverride: 10.5 }] }, true)).toBe(true);
    expect('value' in parsePeriodBody({ ...ok, items: [{ productId: 'a', quota: 1, priceOverride: 12000 }] }, true)).toBe(true);
    expect('error' in parsePeriodBody({ ...ok, pickupDate: '2026-02-31' }, true)).toBe(true);
  });
});
