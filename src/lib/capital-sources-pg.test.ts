import { describe, expect, it } from 'vitest';
import {
  computeSourceRemaining, isWorseAndNegative, parseSourceName, priveExceedsMessage, sortedUniqueIds, sourceNegativeMessage,
} from './capital-sources-pg';

describe('parseSourceName', () => {
  it('trim dan rapikan spasi', () => expect(parseSourceName('  Dana   Darurat ')).toEqual({ ok: true, name: 'Dana Darurat' }));
  it('menolak kosong/bukan string', () => {
    expect(parseSourceName('   ').ok).toBe(false);
    expect(parseSourceName(undefined).ok).toBe(false);
    expect(parseSourceName(5).ok).toBe(false);
  });
  it('menolak > 60 karakter, 60 diterima', () => {
    expect(parseSourceName('a'.repeat(61)).ok).toBe(false);
    expect(parseSourceName('a'.repeat(60)).ok).toBe(true);
  });
});

describe('computeSourceRemaining', () => {
  const rows = [
    { type: 'modal', amount: 1000, sourceId: 'a', isAdjustment: false },
    { type: 'prive', amount: 300, sourceId: 'a', isAdjustment: false },
    { type: 'modal', amount: 500, sourceId: 'b', isAdjustment: false },
    { type: 'prive', amount: 900, sourceId: null, isAdjustment: false },
    { type: 'prive', amount: 7777, sourceId: null, isAdjustment: true },
  ];
  const m = computeSourceRemaining(rows);
  it('menghitung per sumber', () => {
    expect(m.get('a')).toEqual({ modal: 1000, prive: 300, remaining: 700, entryCount: 2 });
    expect(m.get('b')).toEqual({ modal: 500, prive: 0, remaining: 500, entryCount: 1 });
  });
  it('tanpa sumber boleh minus; penyesuaian diabaikan', () => {
    expect(m.get(null)).toEqual({ modal: 0, prive: 900, remaining: -900, entryCount: 1 });
  });
  it('baris agregat memakai count', () => {
    expect(computeSourceRemaining([{ type: 'modal', amount: 10, sourceId: 'x', isAdjustment: false, count: 4 }]).get('x')?.entryCount).toBe(4);
  });
});

describe('isWorseAndNegative', () => {
  it('minus dan memburuk = ditolak', () => expect(isWorseAndNegative(-50, -80)).toBe(true));
  it('turun tapi tetap >= 0 = boleh', () => expect(isWorseAndNegative(100, 0)).toBe(false));
  it('turun dari positif ke minus = ditolak', () => expect(isWorseAndNegative(20, -1)).toBe(true));
  it('minus tapi sama/membaik = boleh', () => {
    expect(isWorseAndNegative(-50, -50)).toBe(false);
    expect(isWorseAndNegative(-50, -10)).toBe(false);
  });
});

describe('util', () => {
  it('sortedUniqueIds', () => expect(sortedUniqueIds(['b', null, 'a', 'b', undefined, ''])).toEqual(['a', 'b']));
  it('pesan menyebut nama sumber dan sisa', () => {
    expect(sourceNegativeMessage('Dana Darurat', -1500)).toContain('Dana Darurat');
    expect(sourceNegativeMessage('Dana Darurat', -1500)).toContain('-1.500');
    expect(priveExceedsMessage('Uang Pribadi', 2000)).toContain('Uang Pribadi');
  });
});
