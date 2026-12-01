import { describe, expect, it } from 'vitest';
import { buildPoCatalog, poIssueMessage, poMaxQty, type PoActivePeriod } from './po-pos';
import type { PosProduct } from './pos-types';

const prod = (id: string, price: number): PosProduct => ({ id, name: id, price, emoji: '', imageUrls: [], category: 'c', stock: 'ready', bgColor: '#fff', weight: '' });
const period: PoActivePeriod = {
  id: 'p1', name: 'Lebaran', opensAt: '', closesAt: '', pickupDate: null, pickupNote: null, paymentNote: null,
  items: [
    { productId: 'a', productName: 'A', quota: 10, used: 4, remaining: 6, priceOverride: 9000 },
    { productId: 'b', productName: 'B', quota: 5, used: 5, remaining: 0, priceOverride: null },
  ],
};

describe('buildPoCatalog', () => {
  it('hanya produk periode, harga PO menggantikan harga katalog, sisa kuota dibawa', () => {
    const r = buildPoCatalog([prod('a', 12000), prod('b', 7000), prod('z', 1)], period);
    expect(r.map(p => p.id)).toEqual(['a', 'b']);
    expect(r[0]).toMatchObject({ price: 9000, poRemaining: 6, openPO: true });
    expect(r[1]).toMatchObject({ price: 7000, poRemaining: 0 });
  });
  it('tanpa periode: kosong', () => expect(buildPoCatalog([prod('a', 1)], null)).toEqual([]));
});

describe('poMaxQty', () => {
  it('sisa kuota; produk di luar periode 0', () => {
    expect(poMaxQty(period, 'a')).toBe(6);
    expect(poMaxQty(period, 'x')).toBe(0);
    expect(poMaxQty(null, 'a')).toBe(0);
  });
});

describe('poIssueMessage', () => {
  it('menyertakan rincian produk', () => {
    const m = poIssueMessage({ error: 'Kuota habis.', code: 'po_issue', items: [{ name: 'A', reason: 'quota', available: 2 }, { name: 'B', reason: 'closed' }] });
    expect(m).toBe('Kuota habis. A: kuota tidak cukup (sisa 2); B: periode sudah tutup.');
  });
  it('pesan biasa tanpa rincian', () => {
    expect(poIssueMessage({ error: 'x' })).toBe('x');
    expect(poIssueMessage({})).toBe('Pesanan PO ditolak.');
  });
});
