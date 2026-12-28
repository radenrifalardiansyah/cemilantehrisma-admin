import { describe, expect, it } from 'vitest';
import {
  costRowProblem, costsToRows, normalizePlannedCosts, normalizePurchaseCosts, purchaseCostDescription, rowsToCosts, type PurchaseExtraCost,
} from './purchase-extra-costs';
import { buildGroups, buildShoppingPdfData, type ShoppingItem } from './shopping-pdf-data';
import { buildShoppingWaDayMessage, buildShoppingWaMessage } from './shopping-wa';

const admin: PurchaseExtraCost = { type: 'admin', label: '', amount: 2500, walletId: 'bca' };
const ongkir: PurchaseExtraCost = { type: 'lain', label: 'Ongkir', amount: 10000, walletId: '' };

describe('validasi biaya tambahan pembelian', () => {
  it('dompet kosong ikut dompet utama; tanpa dompet utama ditolak', () => {
    expect(normalizePurchaseCosts([ongkir], 'kas')).toEqual({ costs: [{ ...ongkir, walletId: 'kas' }] });
    expect(normalizePurchaseCosts([ongkir], null)).toEqual({ error: expect.stringContaining('dompet') });
    expect(normalizePurchaseCosts([admin], 'kas')).toEqual({ costs: [admin] });
  });
  it('rencana di Daftar Belanja boleh tanpa dompet, tapi nominal & keterangan tetap divalidasi', () => {
    expect(normalizePlannedCosts([ongkir])).toEqual({ costs: [ongkir] });
    expect(normalizePlannedCosts([{ ...ongkir, label: '' }])).toEqual({ error: expect.stringContaining('keterangan') });
    expect(normalizePlannedCosts([{ ...admin, amount: 0 }])).toEqual({ error: expect.stringContaining('nominal') });
    expect(normalizePlannedCosts(undefined)).toEqual({ costs: [] });
  });
  it('baris form: tanpa nominal diabaikan, bolak-balik tidak mengubah data', () => {
    expect(rowsToCosts([...costsToRows([admin, ongkir]), { type: 'lain', label: '', amount: '', walletId: '' }])).toEqual([admin, ongkir]);
    const r = costsToRows([ongkir])[0];
    expect(costRowProblem(r, null)).toBeNull();
    expect(costRowProblem(r, '')).toContain('dompet');
    expect(costRowProblem(r, 'kas')).toBeNull();
    expect(costRowProblem({ ...r, label: ' ' }, 'kas')).toContain('keterangan');
  });
  it('deskripsi Pengeluaran menyebut jenis, supplier, keterangan', () => {
    expect(purchaseCostDescription(ongkir, 'UD A')).toBe('Biaya Lain-lain pembelian bahan baku - UD A · Ongkir');
  });
});

const item = (o: Partial<ShoppingItem>): ShoppingItem => ({
  id: 'i', materialId: 'm', materialName: 'Gula', unit: 'kg', qty: 2, price: 10000, note: '', shoppingDate: '2026-12-28', supplierName: 'UD A',
  checked: false, status: 'pending', ...o,
});
const KEY = '2026-12-28|n:ud a';

describe('biaya tambahan di Daftar Belanja', () => {
  it('rencana + biaya tercatat dijumlah sekali per pembelian, total barang tidak berubah', () => {
    const [g] = buildGroups([
      item({ id: '1', status: 'done', purchaseId: 'p1', purchaseExtraCosts: [admin] }),
      item({ id: '2', status: 'done', purchaseId: 'p1', purchaseExtraCosts: [admin] }),
      item({ id: '3' }),
    ], { [KEY]: [ongkir] });
    expect(g).toMatchObject({ key: KEY, total: 60000, extraTotal: 12500, grandTotal: 72500, paidCosts: [admin], plannedCosts: [ongkir] });
    const pdf = buildShoppingPdfData('2026-12-28', [g], { no: 1, walletNames: {}, generatedAt: '' });
    expect(pdf.grandTotal).toBe(72500);
    expect(pdf.suppliers[0].costs).toEqual([{ name: 'Biaya Admin', amount: 2500 }, { name: 'Biaya Lain-lain (Ongkir)', amount: 10000 }]);
  });
  it('tanpa biaya: angka sama seperti sebelumnya', () => {
    expect(buildGroups([item({})])[0]).toMatchObject({ total: 20000, grandTotal: 20000, extraTotal: 0 });
  });
  it('WA: daftar berjalan memuat rencana biaya, daftar selesai memuat biaya tercatat', () => {
    const costs = { plannedCosts: [{ name: 'Biaya Lain-lain (Ongkir)', amount: 10000 }], paidCosts: [{ name: 'Biaya Admin', amount: 2500 }] };
    const base = { supplierName: 'UD A', registeredSupplier: true, notes: [], ...costs };
    const pending = buildShoppingWaMessage({ ...base, date: '2026-12-28', items: [item({})] });
    expect(pending).toContain('Biaya Lain-lain (Ongkir): Rp 10.000');
    expect(pending).toContain('*Total: Rp 30.000*');
    expect(pending).not.toContain('Biaya Admin');
    expect(buildShoppingWaMessage({ ...base, date: '2026-12-28', items: [item({ status: 'done' })] })).toContain('*Total: Rp 22.500*');
    expect(buildShoppingWaDayMessage('2026-12-28', [{ ...base, items: [item({})] }])).toContain('*Total semua: Rp 30.000*');
  });
});
