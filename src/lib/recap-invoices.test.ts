import { describe, expect, it } from 'vitest';
import {
  canBillRecap, defaultInvoiceNo, isRecapBilled, parseCreateInvoicesInput, uniqueInvoiceNo, formatInvoiceDate,
} from './recap-invoices';
import { buildMitraInvoiceData } from './mitra-invoice';
import {
  buildReceivableItems, filterReceivables, groupReceivablesByMitra, splitReceivablesByInvoice, summarizeReceivables,
} from './mitra-receivables-core';
import { mitraPdfPath, parseMitraPdfPath, canonicalTarget } from './mitra-pdf-link';

const inv = { id: 'I1', no: 'INV-A-20261223', date: '2026-12-23', note: 'via WA' };

describe('status Ditagihkan', () => {
  it('ditagihkan = punya invoice dan belum lunas', () => {
    expect(isRecapBilled({ invoice: inv, paymentStatus: 'belum_lunas', paymentState: 'sebagian' })).toBe(true);
    expect(isRecapBilled({ invoice: inv, paymentStatus: 'belum_lunas' })).toBe(true);
    expect(isRecapBilled({ invoice: inv, paymentStatus: 'lunas', paymentState: 'lunas' })).toBe(false);
    expect(isRecapBilled({ invoice: null, paymentStatus: 'belum_lunas' })).toBe(false);
  });
  it('bisa ditagihkan = belum lunas & belum punya invoice', () => {
    expect(canBillRecap({ paymentStatus: 'belum_lunas' })).toBe(true);
    expect(canBillRecap({ paymentStatus: 'belum_lunas', invoice: inv })).toBe(false);
    expect(canBillRecap({ paymentStatus: 'lunas' })).toBe(false);
  });
});

describe('nomor invoice', () => {
  it('default INV-KODE-YYYYMMDD (fallback 4 karakter id)', () => {
    expect(defaultInvoiceNo({ id: 'x', code: 'bgm1' }, '2026-12-23')).toBe('INV-BGM1-20261223');
    expect(defaultInvoiceNo({ id: 'abcd1234', code: null }, '2026-12-23')).toBe('INV-1234-20261223');
  });
  it('unik: tambah -2, -3 tanpa beda huruf besar/kecil', () => {
    expect(uniqueInvoiceNo('INV-A', new Set())).toBe('INV-A');
    expect(uniqueInvoiceNo('INV-A', new Set(['inv-a', 'inv-a-2']))).toBe('INV-A-3');
  });
  it('format tanggal tagih', () => {
    expect(formatInvoiceDate('2026-12-23')).toBe('23 Des 2026');
  });
});

describe('parseCreateInvoicesInput', () => {
  const ok = { billedDate: '2026-12-23', note: ' catatan ', groups: [{ locationId: 'L1', invoiceNo: '  INV 01 ', recapIds: ['r1', 'r2', 'r1'] }] };
  it('merapikan input', () => {
    expect(parseCreateInvoicesInput(ok)).toEqual({
      billedDate: '2026-12-23', note: 'catatan',
      groups: [{ locationId: 'L1', invoiceNo: 'INV 01', recapIds: ['r1', 'r2'], from: undefined, to: undefined }],
    });
  });
  it('menolak tanggal kosong, tanpa rekap, rekap ganda lintas invoice, nomor ganda, mitra ganda', () => {
    expect(parseCreateInvoicesInput({ ...ok, billedDate: '' })).toHaveProperty('error');
    expect(parseCreateInvoicesInput({ ...ok, groups: [] })).toHaveProperty('error');
    expect(parseCreateInvoicesInput({ ...ok, groups: [{ locationId: 'L1', recapIds: [] }] })).toHaveProperty('error');
    expect(parseCreateInvoicesInput({ ...ok, groups: [{ locationId: 'L1', recapIds: ['r1'] }, { locationId: 'L2', recapIds: ['r1'] }] })).toHaveProperty('error');
    expect(parseCreateInvoicesInput({ ...ok, groups: [{ locationId: 'L1', invoiceNo: 'X', recapIds: ['a'] }, { locationId: 'L2', invoiceNo: 'x', recapIds: ['b'] }] })).toHaveProperty('error');
    expect(parseCreateInvoicesInput({ ...ok, groups: [{ locationId: 'L1', recapIds: ['a'] }, { locationId: 'L1', recapIds: ['b'] }] })).toHaveProperty('error');
  });
});

describe('invoice PDF dari invoice tersimpan', () => {
  const at = (iso: string) => ({ seconds: Math.floor(new Date(`${iso}+07:00`).getTime() / 1000) });
  const recap = (id: string, date: string, revenue: number, paymentStatus: string) => ({
    id, createdAt: at(`${date}T10:00:00`), items: [], totalSold: 1, totalRetur: 0, totalReject: 0, totalRevenue: revenue, paymentStatus,
  });
  const input = {
    location: { id: 'L1', name: 'BGM 1', code: 'BGM1' }, shipments: [],
    recaps: [recap('r1', '2026-12-01', 100_000, 'belum_lunas'), recap('r2', '2026-12-02', 50_000, 'belum_lunas'), recap('r3', '2026-12-03', 30_000, 'lunas')],
    now: new Date('2026-12-23T10:00:00+07:00'),
  };

  it('tanpa invoice: semua rekap belum lunas ditagih (perilaku lama)', () => {
    expect(buildMitraInvoiceData(input).total).toBe(150_000);
  });

  it('dengan invoice: hanya rekap terpilih yang ditagih; nomor, tanggal, catatan ikut', () => {
    const d = buildMitraInvoiceData({ ...input, invoice: { no: 'INV-X-1', date: '2026-12-20', note: 'Termin 1', recapIds: ['r2'] } });
    expect(d.total).toBe(50_000);
    expect(d.unpaid.map(u => u.totalRevenue)).toEqual([50_000]);
    expect(d.docNo).toBe('INV-X-1');
    expect(d.date).toBe('20 Desember 2026');
    expect(d.note).toBe('Termin 1');
    // Rekap belum lunas yang tidak dipilih tidak ikut ringkasan; yang lunas tetap.
    expect(d.revenueAll).toBe(80_000);
    expect(d.paidValue).toBe(30_000);
  });

  it('rekap terpilih di luar periode tetap ditagih', () => {
    const d = buildMitraInvoiceData({ ...input, from: '2026-12-02', to: '2026-12-31', invoice: { no: 'N', date: '2026-12-20', recapIds: ['r1'] } });
    expect(d.total).toBe(100_000);
  });
});

describe('Piutang Mitra: sudah ditagih vs belum', () => {
  const now = new Date('2026-12-23T10:00:00+07:00');
  const raw = (recapId: string, remaining: number, invoice: typeof inv | null, date = '2026-12-01') => ({
    recapId, locationId: 'L1', locationName: 'BGM 1', date, total: remaining, paid: 0, dueDate: null, walletId: null, invoice,
  });
  const items = buildReceivableItems([
    raw('r1', 100_000, inv), raw('r2', 50_000, inv, '2026-12-02'), raw('r3', 20_000, null),
    raw('r4', 5_000, { ...inv, id: 'I0', no: 'INV-A-20261201', date: '2026-12-01' }),
  ], now);

  it('ringkasan & per mitra memisahkan ditagih / belum ditagih', () => {
    const s = summarizeReceivables(items);
    expect(s.billed).toEqual({ count: 3, amount: 155_000 });
    expect(s.unbilled).toEqual({ count: 1, amount: 20_000 });
    const [g] = groupReceivablesByMitra(items);
    expect(g).toMatchObject({ billedAmount: 155_000, billedCount: 3, unbilledAmount: 20_000, unbilledCount: 1, totalReceivable: 175_000 });
  });

  it('detail dikelompokkan per invoice (urut tanggal tagih) + belum ditagih', () => {
    const { invoices, unbilled } = splitReceivablesByInvoice(items);
    expect(invoices.map(g => [g.invoice.no, g.amount, g.items.length])).toEqual([['INV-A-20261201', 5_000, 1], ['INV-A-20261223', 150_000, 2]]);
    expect(unbilled.map(r => r.recapId)).toEqual(['r3']);
  });

  it('filter status tagih & cari nomor invoice', () => {
    expect(filterReceivables(items, { billing: 'billed' })).toHaveLength(3);
    expect(filterReceivables(items, { billing: 'unbilled' }).map(r => r.recapId)).toEqual(['r3']);
    expect(filterReceivables(items, { search: '20261201' }).map(r => r.recapId)).toEqual(['r4']);
  });
});

describe('tautan PDF invoice tersimpan (/m/v)', () => {
  it('jalur bolak-balik dan teks kanonik', () => {
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
    const path = mitraPdfPath({ kind: 'v', id });
    expect(path.startsWith('/m/v/')).toBe(true);
    const parsed = parseMitraPdfPath([...path.split('/').slice(2), 'SIGNATURE_xxxxxx']);
    expect(parsed?.target).toEqual({ kind: 'v', id });
    expect(canonicalTarget({ kind: 'v', id })).toBe(`v:${id}`);
  });
});
