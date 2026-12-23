import { describe, expect, it } from 'vitest';
import { buildMitraReceivableWa, buildReceivablesWaSummary, tallyMitraReceivable, type WaReceivableRecap } from './receivables-wa';
import { buildOutstandingInvoiceData } from './mitra-invoice';
import { canonicalTarget, mitraPdfPath, parseMitraPdfPath } from './mitra-pdf-link';
import { formatRp as rp } from './format';

const at = (iso: string) => ({ seconds: Math.floor(new Date(`${iso}+07:00`).getTime() / 1000) });
const recaps: WaReceivableRecap[] = [
  { createdAt: at('2026-12-01T10:00:00'), totalRevenue: 150_000, remaining: 100_000, invoice: { no: 'INV-BGM1-20261210', date: '2026-12-10' },
    items: [{ productName: 'Keripik', qtySold: 20, revenue: 100_000 }, { productName: 'Basreng', qtySold: 10, qtyRetur: 2, revenue: 50_000 }] },
  { createdAt: at('2026-12-05T10:00:00'), totalRevenue: 60_000, remaining: 60_000, invoice: null,
    items: [{ productName: 'Keripik', qtySold: 12, revenue: 60_000 }] },
];
const store = { name: 'Cemilan Teh Risma', bank: { name: 'BCA', accountNumber: '123', accountHolder: 'Risma' } };

describe('WA tagihan piutang', () => {
  it('produk dijumlah per nama, sisa = total − dibayar, invoice & belum ditagih tercatat', () => {
    const t = tallyMitraReceivable(recaps);
    expect(t.products).toEqual([
      { name: 'Basreng', pcs: 10, rp: 50_000, retur: 2 },
      { name: 'Keripik', pcs: 32, rp: 160_000, retur: 0 },
    ]);
    expect(t).toMatchObject({ pcs: 42, rp: 210_000, remaining: 160_000, paid: 50_000, recapCount: 2, unbilledCount: 1 });
    expect(t.invoices.map(i => i.no)).toEqual(['INV-BGM1-20261210']);
  });

  it('pesan per mitra memuat sisa tagihan, rekening, dan link PDF', () => {
    const text = buildMitraReceivableWa(store, { locationName: 'BGM 1', contactName: 'Bu Ani', recaps, pdfUrl: 'https://x/m/u/abc/sig' });
    expect(text).toContain('Halo *Bu Ani*!');
    expect(text).toContain(`• Keripik   32 pcs · ${rp(160000)}`);
    expect(text).toContain(`• Basreng   10 pcs · ${rp(50000)} · retur 2 pcs`);
    expect(text).toContain('Invoice : INV-BGM1-20261210 (10 Des 2026)');
    expect(text).toContain('Belum ditagih : 1 rekap');
    expect(text).toContain(`Sudah dibayar : ${rp(50000)}`);
    expect(text).toContain(`*Sisa Tagihan : ${rp(160000)}*`);
    expect(text).toContain('BCA 123 a.n. Risma');
    expect(text).toContain('https://x/m/u/abc/sig');
  });

  it('ringkasan massal: per mitra + link PDF masing-masing + total sisa', () => {
    const text = buildReceivablesWaSummary(store, [
      { locationName: 'BGM 2', recaps: [recaps[1]], pdfUrl: 'https://x/2' },
      { locationName: 'BGM 1', recaps: [recaps[0]], pdfUrl: 'https://x/1' },
    ], '23 Desember 2026');
    expect(text.indexOf('*1. BGM 1*')).toBeLessThan(text.indexOf('*2. BGM 2*'));
    expect(text).toContain('PDF : https://x/1');
    expect(text).toContain('PDF : https://x/2');
    expect(text).toContain(`*Total sisa 2 mitra : ${rp(160000)}*`);
  });
});

describe('PDF semua sisa piutang', () => {
  const recap = (id: string, date: string, revenue: number, paymentStatus: string, invoice: { no: string } | null = null) => ({
    id, createdAt: at(`${date}T10:00:00`), items: [], totalSold: 1, totalRetur: 0, totalReject: 0, totalRevenue: revenue, paymentStatus, invoice,
  });
  const base = { location: { id: 'L1', name: 'BGM 1', code: 'BGM1' }, shipments: [], now: new Date('2026-12-23T10:00:00+07:00') };

  it('menagih semua rekap belum lunas (sudah & belum ditagihkan); nomor PTG; periode dari rekap tertua', () => {
    const d = buildOutstandingInvoiceData({ ...base, recaps: [
      recap('r0', '2026-11-01', 10_000, 'lunas'),
      recap('r1', '2026-12-01', 100_000, 'belum_lunas', { no: 'INV-A' }),
      recap('r2', '2026-12-05', 50_000, 'belum_lunas'),
      recap('r3', '2026-12-10', 30_000, 'lunas'),
    ] })!;
    expect(d.total).toBe(150_000);
    expect(d.docNo).toBe('PTG-BGM1-20261223');
    expect(d.periodText).toMatch(/1 Des 2026/);
    // Nomor invoice ikut di baris rekap yang sudah ditagihkan.
    expect(d.unpaid.find(u => u.totalRevenue === 100_000)!.docNo).toContain('INV-A');
    // Lunas sebelum rekap belum lunas tertua tidak ikut ringkasan; yang sesudahnya ikut.
    expect(d.paidValue).toBe(30_000);
  });

  it('tanpa piutang → null', () => {
    expect(buildOutstandingInvoiceData({ ...base, recaps: [recap('r0', '2026-11-01', 10_000, 'lunas')] })).toBeNull();
  });
});

describe('tautan /m/u (semua sisa piutang satu mitra)', () => {
  it('jalur bolak-balik', () => {
    const id = 'loc-abc-123';
    const path = mitraPdfPath({ kind: 'u', id });
    expect(path).toBe('/m/u/loc-abc-123');
    expect(parseMitraPdfPath(['u', 'loc-abc-123', 'sig'])?.target).toEqual({ kind: 'u', id });
    expect(canonicalTarget({ kind: 'u', id })).toBe('u:loc-abc-123');
  });
});
