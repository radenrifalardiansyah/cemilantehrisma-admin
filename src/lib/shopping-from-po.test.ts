import { describe, expect, it } from 'vitest';
import { assertWithinPo, availableForShopping, planShoppingTrim } from './shopping-from-po';
import { buildGroups, buildShoppingPdfData, type ShoppingItem } from './shopping-pdf-data';
import type { PoItem } from './purchase-orders-pg';

const po: PoItem[] = [
  { materialId: 'tepung', materialName: 'Tepung', unit: 'kg', qty: 10, price: 12000, subtotal: 120000 },
  { materialId: 'gula', materialName: 'Gula', unit: 'kg', qty: 5, price: 15000, subtotal: 75000 },
];

describe('availableForShopping', () => {
  it('sisa = dipesan - diterima - menunggu di daftar belanja; yang habis dibuang', () => {
    const r = availableForShopping(po, new Map([['tepung', 3]]), new Map([['tepung', 2], ['gula', 5]]));
    expect(r).toEqual([{ materialId: 'tepung', materialName: 'Tepung', unit: 'kg', price: 12000, orderedQty: 10, inListQty: 2, qty: 5 }]);
  });
});

describe('assertWithinPo', () => {
  const buy = (materialId: string, qty: number) => ({ materialId, materialName: materialId, qty });
  it('pas dengan sisa boleh', () => expect(() => assertWithinPo('PO-1', po, new Map([['tepung', 4]]), [buy('tepung', 6), buy('gula', 5)])).not.toThrow());
  it('melebihi sisa ditolak, termasuk bila bahan yang sama ada di dua baris', () => {
    expect(() => assertWithinPo('PO-1', po, new Map([['tepung', 4]]), [buy('tepung', 7)])).toThrow(/melebihi sisa PO-1 \(6 kg\)/);
    expect(() => assertWithinPo('PO-1', po, new Map(), [buy('gula', 3), buy('gula', 3)])).toThrow(/melebihi sisa/);
  });
  it('bahan di luar PO ditolak', () => expect(() => assertWithinPo('PO-1', po, new Map(), [buy('susu', 1)])).toThrow(/tidak ada di PO-1/));
});

it('nomor PO asal tampil di grup & PDF daftar belanja', () => {
  const item: ShoppingItem = { id: '1', materialId: 'gula', materialName: 'Gula', unit: 'kg', qty: 1, price: 1, note: 'pagi', shoppingDate: '2026-12-28', supplierName: 'UD A', checked: false, status: 'pending', poId: 'p', poNumber: 'PO-1' };
  const g = buildGroups([item, { ...item, id: '2' }]);
  expect(g[0].poNumbers).toEqual(['PO-1']);
  expect(buildShoppingPdfData('2026-12-28', g, { no: 1, walletNames: {}, generatedAt: '' }).suppliers[0].notes).toBe('pagi · Dari PO-1');
});

describe('planShoppingTrim', () => {
  const row = (id: string, materialId: string, qty: number) => ({ id, materialId, materialName: materialId, unit: 'kg', qty });
  const plan = (received: [string, number][], gr: [string, number][], rows: ReturnType<typeof row>[]) =>
    planShoppingTrim(po, new Map(received), new Map(gr), rows).map(t => [t.id, t.to, t.done]);
  it('masih muat di sisa PO: tidak disentuh', () => expect(plan([['tepung', 4]], [['tepung', 4]], [row('a', 'tepung', 6)])).toEqual([]));
  it('diterima sebagian: dipecah; diterima penuh: jadi selesai', () => {
    expect(plan([['tepung', 7], ['gula', 5]], [['tepung', 7], ['gula', 5]], [row('a', 'tepung', 6), row('b', 'gula', 2)])).toEqual([['a', 3, 3], ['b', 0, 2]]);
  });
  it('bahan sama di dua daftar: yang terlama dipertahankan', () => {
    expect(plan([['tepung', 5]], [['tepung', 5]], [row('a', 'tepung', 4), row('b', 'tepung', 4), row('c', 'tepung', 1)])).toEqual([['b', 1, 3], ['c', 0, 1]]);
  });
  it('yang selesai tidak melebihi qty GR; kelebihan yang tak pernah dibeli dibuang', () => {
    expect(plan([['gula', 5]], [['gula', 2]], [row('a', 'gula', 3), row('b', 'gula', 1)])).toEqual([['a', 0, 2], ['b', 0, 0]]);
  });
});
