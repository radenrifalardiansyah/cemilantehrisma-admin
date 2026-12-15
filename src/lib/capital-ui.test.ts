import { describe, it, expect } from 'vitest';
import {
  availableForSource, validatePriveAmount, matchSourceFilter, splitAssignable, sourceLabel, summarizeSources,
} from './capital-ui';

describe('availableForSource', () => {
  it('entri baru: sisa apa adanya', () => expect(availableForSource(500, 's1', null)).toBe(500));
  it('edit prive sumber sama: sisa + jumlah lama', () =>
    expect(availableForSource(200, 's1', { type: 'prive', amount: 300, sourceId: 's1' })).toBe(500));
  it('edit modal sumber sama: sisa - jumlah lama', () =>
    expect(availableForSource(800, 's1', { type: 'modal', amount: 300, sourceId: 's1' })).toBe(500));
  it('sumber berbeda atau entri lama tanpa sumber: tidak disesuaikan', () => {
    expect(availableForSource(200, 's2', { type: 'prive', amount: 300, sourceId: 's1' })).toBe(200);
    expect(availableForSource(200, 's1', { type: 'prive', amount: 300, sourceId: null })).toBe(200);
  });
  it('tanpa sumber terpilih: sisa apa adanya', () =>
    expect(availableForSource(0, null, { type: 'prive', amount: 5, sourceId: 's1' })).toBe(0));
});

describe('validatePriveAmount', () => {
  it('jumlah 0/kosong tidak diberi galat', () => expect(validatePriveAmount(0, 100, 'A')).toBeNull());
  it('sisa <= 0', () => {
    expect(validatePriveAmount(10, 0, 'A')).toMatch(/tidak punya sisa/);
    expect(validatePriveAmount(10, -50, 'A')).toMatch(/tidak punya sisa/);
  });
  it('melebihi sisa menyebut nama dan sisa', () =>
    expect(validatePriveAmount(150, 100, 'Dana Darurat')).toBe('Prive melebihi sisa sumber Dana Darurat (sisa Rp100).'));
  it('pas sama dengan sisa boleh', () => expect(validatePriveAmount(100, 100, 'A')).toBeNull());
});

describe('matchSourceFilter', () => {
  const adj = { type: 'prive' as const, amount: 1, sourceId: null, isAdjustment: true };
  const lama = { type: 'modal' as const, amount: 1, sourceId: null };
  const baru = { type: 'modal' as const, amount: 1, sourceId: 's1' };
  it('semua', () => expect([adj, lama, baru].every(e => matchSourceFilter(e, 'semua'))).toBe(true));
  it('none: hanya non-penyesuaian tanpa sumber', () => {
    expect(matchSourceFilter(lama, 'none')).toBe(true);
    expect(matchSourceFilter(adj, 'none')).toBe(false);
    expect(matchSourceFilter(baru, 'none')).toBe(false);
  });
  it('per id', () => { expect(matchSourceFilter(baru, 's1')).toBe(true); expect(matchSourceFilter(lama, 's1')).toBe(false); });
});

describe('splitAssignable & sourceLabel', () => {
  it('memisahkan penyesuaian', () => {
    const r = splitAssignable([{ id: 'a' }, { id: 'b', isAdjustment: true }, { id: 'c' }], new Set(['a', 'b']));
    expect(r).toEqual({ ids: ['a'], skipped: 1 });
  });
  it('label ekspor', () => {
    expect(sourceLabel({ isAdjustment: true })).toBe('–');
    expect(sourceLabel({ sourceName: null })).toBe('Tanpa sumber');
    expect(sourceLabel({ sourceName: 'X' })).toBe('X');
  });
});

describe('summarizeSources', () => {
  const sources = [{ modal: 1685000, prive: 685000 }, { modal: 649735, prive: 453466 }];
  it('total dipinjam, dikembalikan, sisa; tanpa penyesuaian net = sisa', () =>
    expect(summarizeSources(sources, [])).toEqual({ borrowed: 2334735, returned: 1138466, remaining: 1196269, adjustment: 0, adjustmentCount: 0, net: 1196269 }));
  it('hanya penyesuaian tanpa sumber yang dihitung (modal +, prive -)', () => {
    const r = summarizeSources(sources, [
      { type: 'modal', amount: 500, isAdjustment: true, sourceId: null },
      { type: 'prive', amount: 200, isAdjustment: true, sourceId: null },
      { type: 'modal', amount: 999, isAdjustment: true, sourceId: 's1' },
      { type: 'modal', amount: 999, sourceId: null },
    ]);
    expect([r.adjustment, r.adjustmentCount, r.net]).toEqual([300, 2, 1196569]);
  });
});
