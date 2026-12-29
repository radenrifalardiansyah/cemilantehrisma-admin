import { describe, expect, it } from 'vitest';
import { draftReserves, sendAvailability } from './shipment-availability';

describe('draftReserves', () => {
  it('menjumlah qty per produk, memisahkan gudang ini dan semua gudang', () => {
    expect(draftReserves([
      { warehouseId: 'W1', items: [{ productId: 'a', qty: 30 }, { productId: 'b', qty: 5 }] },
      { warehouseId: 'W1', items: [{ productId: 'a', qty: 10 }] },
      { warehouseId: 'W2', items: [{ productId: 'a', qty: 7 }] },
    ], 'W1')).toEqual({ a: { warehouse: 40, all: 47 }, b: { warehouse: 5, all: 5 } });
  });
});

describe('sendAvailability', () => {
  it('tanpa draft = min(gudang, toko)', () => {
    expect(sendAvailability(100, 120)).toMatchObject({ available: 100, limitedByStore: false });
    expect(sendAvailability(100, 80)).toMatchObject({ available: 80, stock: 80, limitedByStore: true });
  });
  it('draft lain mengurangi yang tersedia', () => {
    expect(sendAvailability(100, 100, { warehouse: 40, all: 40 })).toMatchObject({ available: 60, stock: 100, draftQty: 40, limitedByStore: false });
  });
  it('draft gudang lain membatasi lewat stok toko', () => {
    expect(sendAvailability(50, 100, { warehouse: 0, all: 70 })).toMatchObject({ available: 30, stock: 100, draftQty: 70, limitedByStore: true });
  });
  it('draft melebihi stok = negatif; stok toko tidak diketahui = pakai gudang', () => {
    expect(sendAvailability(20, null, { warehouse: 50, all: 50 })).toMatchObject({ available: -30, stock: 20, draftQty: 50, limitedByStore: false });
  });
});
