import { describe, expect, it } from 'vitest';
import {
  normalizeExtraCostsInput, parseStoredExtraCosts, totalExtraCosts, extraCostTotalsByType, extraCostExpenseDescription,
  SHIPMENT_EXTRA_COST_MAX_ROWS,
} from './shipment-extra-costs';
import { buildMitraDailyReport } from './mitra-daily-report';

describe('normalizeExtraCostsInput', () => {
  it('kosong/undefined = tanpa biaya', () => {
    expect(normalizeExtraCostsInput(undefined)).toEqual({ costs: [] });
    expect(normalizeExtraCostsInput(null)).toEqual({ costs: [] });
    expect(normalizeExtraCostsInput([])).toEqual({ costs: [] });
  });

  it('menerima beberapa baris, membulatkan nominal, merapikan keterangan', () => {
    const r = normalizeExtraCostsInput([
      { type: 'jastip', amount: 10000.4, walletId: 'w1', label: '  Pak Budi ' },
      { type: 'admin', amount: '2.500', walletId: 'w2' },
      { type: 'lain', amount: 3000, walletId: 'w1', label: 'Parkir' },
    ]);
    expect(r).toEqual({ costs: [
      { type: 'jastip', label: 'Pak Budi', amount: 10000, walletId: 'w1' },
      { type: 'admin', label: '', amount: 2500, walletId: 'w2' },
      { type: 'lain', label: 'Parkir', amount: 3000, walletId: 'w1' },
    ] });
  });

  it('dompet wajib dipilih', () => {
    expect(normalizeExtraCostsInput([{ type: 'jastip', amount: 5000, walletId: '' }])).toEqual({ error: expect.stringContaining('dompet') });
  });

  it('nominal harus > 0, jenis harus dikenal, Lain-lain wajib keterangan', () => {
    expect(normalizeExtraCostsInput([{ type: 'jastip', amount: 0, walletId: 'w' }])).toHaveProperty('error');
    expect(normalizeExtraCostsInput([{ type: 'ongkir', amount: 100, walletId: 'w' }])).toHaveProperty('error');
    expect(normalizeExtraCostsInput([{ type: 'lain', amount: 100, walletId: 'w', label: ' ' }])).toEqual({ error: expect.stringContaining('keterangan') });
    expect(normalizeExtraCostsInput('x')).toHaveProperty('error');
  });

  it('dibatasi jumlah barisnya', () => {
    const rows = Array.from({ length: SHIPMENT_EXTRA_COST_MAX_ROWS + 1 }, () => ({ type: 'admin', amount: 1, walletId: 'w' }));
    expect(normalizeExtraCostsInput(rows)).toHaveProperty('error');
  });
});

describe('parseStoredExtraCosts', () => {
  it('membaca jsonb array maupun string, membuang baris rusak', () => {
    const stored = [{ type: 'jastip', amount: 5000, walletId: 'w', label: '' }, { type: 'x', amount: 1 }, { type: 'admin', amount: -1 }];
    expect(parseStoredExtraCosts(stored)).toEqual([{ type: 'jastip', amount: 5000, walletId: 'w', label: '' }]);
    expect(parseStoredExtraCosts(JSON.stringify(stored))).toHaveLength(1);
    expect(parseStoredExtraCosts(undefined)).toEqual([]);
    expect(parseStoredExtraCosts('bukan json')).toEqual([]);
  });
});

describe('total & deskripsi', () => {
  const costs = [
    { type: 'jastip' as const, label: '', amount: 10000, walletId: 'w' },
    { type: 'jastip' as const, label: '', amount: 5000, walletId: 'w' },
    { type: 'lain' as const, label: 'Parkir', amount: 2000, walletId: 'w' },
  ];
  it('menjumlah total dan per jenis', () => {
    expect(totalExtraCosts(costs)).toBe(17000);
    expect(extraCostTotalsByType(costs)).toEqual({ jastip: 15000, admin: 0, lain: 2000 });
  });
  it('deskripsi Pengeluaran memuat jenis, mitra, tanggal, keterangan', () => {
    expect(extraCostExpenseDescription({ type: 'jastip', label: '' }, 'Toko Melati', '2026-12-23')).toBe('Jastip Kirim Stok ke Toko Melati (23 Des 2026)');
    expect(extraCostExpenseDescription({ type: 'lain', label: 'Parkir' }, 'Toko Melati', '2026-12-23')).toBe('Biaya Lain-lain Kirim Stok ke Toko Melati (23 Des 2026) · Parkir');
  });
});

describe('Laporan Harian Mitra — biaya tambahan', () => {
  const at = (iso: string) => ({ seconds: Math.floor(new Date(`${iso}+07:00`).getTime() / 1000) });
  const item = { productId: 'p', productName: 'Keripik', qty: 10, hargaTitip: 5000, subtotal: 50000 };
  const input = {
    locations: [{ id: 'L1', name: 'BGM 1' }],
    stockByLocation: { L1: [{ productId: 'p', productName: 'Keripik', stockQty: 30, hargaTitip: 5000 }] },
    shipments: [
      // Sebelum periode: dibaca untuk hitung stok, tapi biayanya TIDAK ikut periode.
      { locationId: 'L1', createdAt: at('2026-11-30T08:00:00'), items: [item], extraCosts: [{ type: 'jastip' as const, label: '', amount: 9999, walletId: 'w1' }] },
      { locationId: 'L1', createdAt: at('2026-12-02T08:00:00'), items: [item], extraCosts: [
        { type: 'jastip' as const, label: 'Kurir', amount: 10000, walletId: 'w1' },
        { type: 'admin' as const, label: '', amount: 2500, walletId: 'w2' },
      ] },
      // Draft tidak dihitung sama sekali.
      { status: 'draft', locationId: 'L1', createdAt: at('2026-12-03T08:00:00'), items: [item], extraCosts: [{ type: 'lain' as const, label: 'x', amount: 7000, walletId: 'w1' }] },
    ],
    recaps: [],
    from: '2026-12-01', to: '2026-12-31',
  };

  it('menjumlah biaya per jenis di periode, tanpa mengubah nilai kirim/selisih', () => {
    const [l1] = buildMitraDailyReport(input);
    expect(l1.extraCosts).toEqual({
      total: 12500,
      byType: { jastip: 10000, admin: 2500, lain: 0 },
      entries: [
        { date: '2026-12-02', type: 'jastip', label: 'Kurir', amount: 10000, walletId: 'w1' },
        { date: '2026-12-02', type: 'admin', label: '', amount: 2500, walletId: 'w2' },
      ],
    });
    // Nilai kirim & harga per pcs tetap murni dari barang.
    expect(l1.totals.nilaiKirim).toBe(50000);
    expect(l1.totals.selisih).toBe(50000);
    expect(l1.products[0].harga).toBe(5000);
  });
});
