import { describe, expect, it } from 'vitest';
import { holidayOn, holidaysInRange, isISODate } from './holidays-id';

describe('isISODate', () => {
  it('menerima tanggal nyata, menolak format salah / tidak ada di kalender / non-string', () => {
    expect(isISODate('2026-02-28')).toBe(true);
    expect(isISODate('2028-02-29')).toBe(true);
    for (const v of ['2026-02-30', '2027-02-29', '2026-13-01', '2026-00-10', '2026-1-1', '26-01-01', '2026/01/01', '2026-01-01T00:00', '', ' 2026-01-01', null, undefined, 5, {}]) expect(isISODate(v), String(v)).toBe(false);
  });
});

describe('holidaysInRange', () => {
  it('tanggal tetap: 17 Agustus dan 25 Desember (2026 dan 2027), 1 Jan, 1 Mei, 1 Jun', () => {
    for (const y of [2026, 2027]) {
      expect(holidayOn(`${y}-08-17`)).toMatchObject({ kind: 'libur', name: 'Hari Kemerdekaan Republik Indonesia' });
      expect(holidayOn(`${y}-12-25`)).toMatchObject({ kind: 'libur', name: 'Hari Raya Natal' });
      expect(holidayOn(`${y}-01-01`)?.kind).toBe('libur');
      expect(holidayOn(`${y}-05-01`)?.name).toContain('Buruh');
      expect(holidayOn(`${y}-06-01`)?.name).toContain('Pancasila');
      for (const d of ['01-01', '05-01', '06-01', '08-17', '12-25']) expect(holidayOn(`${y}-${d}`)?.approx, `${y}-${d}`).toBeUndefined();   // tanggal tetap tidak approx
    }
  });
  it('2026: cuti bersama dibedakan dari libur; cuti bersama Natal 24 Des', () => {
    expect(holidayOn('2026-12-24')).toMatchObject({ kind: 'cuti-bersama' });
    expect(holidayOn('2026-03-23')?.kind).toBe('cuti-bersama');
    expect(holidayOn('2026-03-21')?.kind).toBe('libur');
    const jan = holidaysInRange('2026-01-01', '2026-01-31');
    expect(jan.map(h => h.date)).toEqual(['2026-01-01', '2026-01-16']);
  });
  it('hari raya berbasis rukyat/hijriah diberi approx; tanggal tetap tidak; tidak ada cuti bersama 2027 (belum ditetapkan)', () => {
    for (const d of ['2026-03-21', '2026-05-27', '2026-06-16', '2027-03-10', '2027-05-17']) expect(holidayOn(d)?.approx, d).toBe(true);
    expect(holidaysInRange('2027-01-01', '2027-12-31').some(h => h.kind === 'cuti-bersama')).toBe(false);
  });
  it('rentang lintas bulan dan lintas tahun, inklusif, urut tanggal', () => {
    const r = holidaysInRange('2026-12-20', '2027-01-10');
    expect(r.map(h => h.date)).toEqual(['2026-12-24', '2026-12-25', '2027-01-01', '2027-01-05']);
    expect(holidaysInRange('2026-12-25', '2026-12-25')).toHaveLength(1);
    const sorted = holidaysInRange('2026-01-01', '2027-12-31').map(h => h.date);
    expect([...sorted].sort()).toEqual(sorted);
  });
  it('tahun di luar data -> [] tanpa galat; rentang tanpa libur -> []', () => {
    expect(holidaysInRange('2025-01-01', '2025-12-31')).toEqual([]);
    expect(holidaysInRange('2030-08-17', '2030-08-17')).toEqual([]);
    expect(holidaysInRange('2026-02-02', '2026-02-10')).toEqual([]);
    expect(holidayOn('2030-08-17')).toBeNull();
  });
  it('masukan tidak valid / from > to -> [] (tanpa melempar)', () => {
    expect(holidaysInRange('abc', '2026-12-31')).toEqual([]);
    expect(holidaysInRange('2026-02-30', '2026-12-31')).toEqual([]);
    expect(holidaysInRange('2026-12-31', '2026-01-01')).toEqual([]);
    expect(holidaysInRange(undefined as unknown as string, null as unknown as string)).toEqual([]);
    expect(holidayOn('2026-8-17')).toBeNull();
  });
  it('hasil adalah salinan: memutasi hasil tidak merusak data', () => {
    const a = holidaysInRange('2026-08-17', '2026-08-17');
    a[0].name = 'x';
    expect(holidaysInRange('2026-08-17', '2026-08-17')[0].name).not.toBe('x');
  });
  it('integritas data: tanggal valid, unik per (tanggal, nama), nama tidak kosong', () => {
    const all = holidaysInRange('2000-01-01', '2099-12-31');
    expect(all.length).toBeGreaterThan(30);
    const seen = new Set<string>();
    for (const h of all) { expect(isISODate(h.date)).toBe(true); expect(h.name.length).toBeGreaterThan(0); const k = h.date + h.name; expect(seen.has(k)).toBe(false); seen.add(k); }
  });
});
