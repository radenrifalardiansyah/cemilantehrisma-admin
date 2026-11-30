import { describe, expect, it } from 'vitest';
import { AGENDA_MAX_ITEMS, buildAgenda, parseAgendaRange } from './agenda';
import { buildReceivableItems, type ReceivableRawRow } from './mitra-receivables-core';
import { buildPayableRow, type PayableRawRow } from './payables-core';

const NOW = new Date('2026-11-15T10:00:00+07:00');
const recv = (o: Partial<ReceivableRawRow> & { recapId: string }): ReceivableRawRow => ({ locationId: 'l1', locationName: 'Mitra A', date: '2026-10-01', total: 1000, paid: 0, dueDate: '2026-11-20', walletId: null, ...o });
const pay = (o: Partial<PayableRawRow> & { id: string }): PayableRawRow => ({ supplierId: 's1', supplierName: 'Toko Gula', poNumber: null, grNumber: null, date: '2026-10-01', total: 500, paid: 0, dueDate: '2026-11-20', walletId: null, ...o });
const R = (...rows: ReceivableRawRow[]) => buildReceivableItems(rows, NOW);
const P = (...rows: PayableRawRow[]) => rows.flatMap(r => { const x = buildPayableRow(r, NOW); return x ? [x] : []; });
const base = { from: '2026-11-01', to: '2026-11-30', today: '2026-11-15' };

describe('parseAgendaRange', () => {
  it('valid / tidak valid', () => {
    expect(parseAgendaRange('2026-11-01', '2026-11-30')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(parseAgendaRange('2026-11-01', '2026-11-01')).toEqual({ from: '2026-11-01', to: '2026-11-01' });
    expect(parseAgendaRange('2026-01-01', '2026-03-04')).not.toBeNull();   // 62 hari
    expect(parseAgendaRange('2026-01-01', '2026-03-05')).toBeNull();       // 63 hari
    for (const [a, b] of [['2026-11-30', '2026-11-01'], ['2026-02-31', '2026-03-01'], ['x', '2026-11-01'], [undefined, '2026-11-01'], ['2026-11-01', null], ['2026-11-1', '2026-11-30']]) {
      expect(parseAgendaRange(a, b)).toBeNull();
    }
  });
});

describe('buildAgenda', () => {
  it('piutang dan hutang dalam rentang menjadi butir pada tanggal jatuh tempo dengan title dan tab yang benar', () => {
    const a = buildAgenda({ ...base, receivables: R(recv({ recapId: 'r1' })), payables: P(pay({ id: 'p1' })) });
    expect(a).toEqual([
      { date: '2026-11-20', kind: 'receivable', title: 'Piutang Mitra A', amount: 1000, tab: 'consignment', overdue: false },
      { date: '2026-11-20', kind: 'payable', title: 'Hutang Toko Gula', amount: 500, tab: 'materials', overdue: false },
    ]);
  });
  it('jumlah = sisa (cicilan dikurangi); yang lunas tidak muncul', () => {
    const a = buildAgenda({ ...base, receivables: R(recv({ recapId: 'r1', paid: 400 }), recv({ recapId: 'r2', paid: 1000 })), payables: P(pay({ id: 'p1', paid: 500 })) });
    expect(a.map(x => x.amount)).toEqual([600]);
  });
  it('batas hari WIB: jatuh tempo hari ini BUKAN overdue; kemarin overdue', () => {
    const a = buildAgenda({ ...base, receivables: R(recv({ recapId: 'r1', dueDate: '2026-11-15' }), recv({ recapId: 'r2', dueDate: '2026-11-14', locationName: 'B' })), payables: null });
    expect(a.find(x => x.date === '2026-11-15')!.overdue).toBe(false);
    expect(a.find(x => x.date === '2026-11-14')!.overdue).toBe(true);
  });
  it('lewat sebelum from: digabung jadi satu butir per jenis pada tanggal from, overdue true; setelah to tidak ditampilkan', () => {
    const a = buildAgenda({
      ...base,
      receivables: R(recv({ recapId: 'r1', dueDate: '2026-10-10', total: 300 }), recv({ recapId: 'r2', dueDate: '2026-09-01', total: 200 }), recv({ recapId: 'r3', dueDate: '2026-12-05' })),
      payables: P(pay({ id: 'p1', dueDate: '2026-10-20', total: 70 })),
    });
    expect(a).toEqual([
      { date: '2026-11-01', kind: 'receivable', title: 'Piutang lewat jatuh tempo (2 rekap)', amount: 500, tab: 'consignment', overdue: true },
      { date: '2026-11-01', kind: 'payable', title: 'Hutang lewat jatuh tempo (1 pembelian)', amount: 70, tab: 'materials', overdue: true },
    ]);
  });
  it('tanpa jatuh tempo tidak muncul; sumber null (tanpa izin) dilewati', () => {
    expect(buildAgenda({ ...base, receivables: R(recv({ recapId: 'r1', dueDate: null })), payables: null })).toEqual([]);
    expect(buildAgenda({ ...base, receivables: null, payables: null })).toEqual([]);
  });
  it('urut tanggal lalu jumlah turun, dibatasi 50 (yang paling akhir terpotong)', () => {
    const rows = Array.from({ length: 60 }, (_, i) => recv({ recapId: `r${i}`, locationName: `M${i}`, dueDate: `2026-11-${String((i % 28) + 1).padStart(2, '0')}`, total: 1000 + i }));
    const a = buildAgenda({ ...base, receivables: R(...rows), payables: null });
    expect(a).toHaveLength(AGENDA_MAX_ITEMS);
    for (let i = 1; i < a.length; i++) expect(a[i - 1].date <= a[i].date).toBe(true);
    const same = a.filter(x => x.date === '2026-11-01');
    expect(same.map(x => x.amount)).toEqual([...same.map(x => x.amount)].sort((x, y) => y - x));
  });
});
