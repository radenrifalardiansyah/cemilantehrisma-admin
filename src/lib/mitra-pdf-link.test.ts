import { describe, it, expect } from 'vitest';
import { packId, unpackId, shortRecapPath, shortInvoicePath, shortShipmentPath, parseMitraPdfPath } from './mitra-pdf-link';

const A = '3f2b8c1e-9a4d-4e6f-8b7c-1d2e3f4a5b6c';
const B = 'ffffffff-0000-4000-8000-123456789abc';
const seg = (path: string) => path.split('/').slice(2);

describe('mitra-pdf-link', () => {
  it('UUID dipadatkan 22 karakter dan bisa dikembalikan', () => {
    expect(packId(A)).toHaveLength(22);
    expect(unpackId(packId(A))).toBe(A);
    expect(unpackId(packId(B))).toBe(B);
  });
  it('nota kirim & rekap (banyak id)', () => {
    expect(parseMitraPdfPath(seg(shortShipmentPath(A)))).toEqual({ kind: 's', id: A });
    expect(parseMitraPdfPath(seg(shortRecapPath([A, B])))).toEqual({ kind: 'r', ids: [A, B] });
  });
  it('invoice dengan/tanpa periode', () => {
    expect(parseMitraPdfPath(seg(shortInvoicePath(A)))).toEqual({ kind: 'i', id: A, from: '', to: '' });
    expect(parseMitraPdfPath(seg(shortInvoicePath(A, '2026-01-01', '2026-01-31')))).toEqual({ kind: 'i', id: A, from: '2026-01-01', to: '2026-01-31' });
    expect(parseMitraPdfPath(seg(shortInvoicePath(A, undefined, '2026-01-31')))).toEqual({ kind: 'i', id: A, from: '', to: '2026-01-31' });
  });
  it('kode tidak valid -> null', () => {
    expect(parseMitraPdfPath(['x', 'abc'])).toBeNull();
    expect(parseMitraPdfPath(['s'])).toBeNull();
  });
});
