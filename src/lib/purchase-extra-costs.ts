// Biaya tambahan Pembelian bahan baku & Daftar Belanja (Biaya Admin / Biaya Lain-lain). Murni, aman di klien.
//
// Aturan bisnis (sama dengan biaya tambahan Kirim Stok, lihat shipment-extra-costs.ts):
//  - Biaya = PENGELUARAN toko dari dompet yang dipilih, satu baris biaya = satu baris Pengeluaran per kategori.
//  - TIDAK masuk total pembelian, hutang supplier, maupun harga rata-rata bahan (HPP). Masuk Beban Operasional.
//  - Dicatat saat pembelian disimpan, termasuk pembelian Belum Lunas (biayanya tidak ikut dihutang).
//  - Di Daftar Belanja baru berupa rencana: dompet boleh kosong (= ikut dompet utama saat diproses).

import {
  SHIPMENT_EXTRA_COST_TYPES, normalizeExtraCostsInput, totalExtraCosts,
  type ShipmentExtraCost, type ShipmentExtraCostType,
} from '@/lib/shipment-extra-costs';

export type PurchaseExtraCost = ShipmentExtraCost;
export const PURCHASE_EXTRA_COST_SOURCE = 'material-purchase-cost';
export const PURCHASE_EXTRA_COST_TYPES: ShipmentExtraCostType[] = ['admin', 'lain'];

/** Baris form (nominal masih teks). */
export interface CostRow { type: ShipmentExtraCostType; label: string; amount: string; walletId: string }
export const EMPTY_COST_ROW: CostRow = { type: 'admin', label: '', amount: '', walletId: '' };

export const costsToRows = (costs: PurchaseExtraCost[] | undefined): CostRow[] =>
  (costs ?? []).map(c => ({ type: c.type, label: c.label, amount: String(c.amount), walletId: c.walletId }));

const filled = (r: CostRow) => (parseFloat(r.amount) || 0) > 0;
/** Baris tanpa nominal diabaikan. */
export const rowsToCosts = (rows: CostRow[]): PurchaseExtraCost[] =>
  rows.filter(filled).map(r => ({ type: r.type, label: r.label.trim(), amount: Math.round(parseFloat(r.amount)), walletId: r.walletId }));

/** Pesan kekurangan satu baris, null bila lengkap/diabaikan. `fallbackWallet` = dompet yang dipakai bila baris tidak memilih. */
export function costRowProblem(r: CostRow, fallbackWallet: string | null): string | null {
  if (!filled(r)) return null;
  if (r.type === 'lain' && !r.label.trim()) return 'Isi keterangan untuk Biaya Lain-lain.';
  if (fallbackWallet !== null && !r.walletId && !fallbackWallet) return 'Pilih dompet pembayarannya dulu.';
  return null;
}

/** Validasi input pembelian: dompet kosong diisi `fallbackWallet`, hasilnya selalu berdompet. */
export function normalizePurchaseCosts(raw: unknown, fallbackWallet: string | null | undefined) {
  const r = normalizeExtraCostsInput(raw, { walletOptional: true });
  if ('error' in r) return r;
  const costs = r.costs.map(c => ({ ...c, walletId: c.walletId || fallbackWallet || '' }));
  if (costs.some(c => !c.walletId)) return { error: 'Pilih dompet untuk biaya tambahan.' };
  return { costs };
}
/** Validasi rencana biaya Daftar Belanja: dompet boleh kosong. */
export const normalizePlannedCosts = (raw: unknown) => normalizeExtraCostsInput(raw, { walletOptional: true });

export const costName = (c: Pick<PurchaseExtraCost, 'type' | 'label'>) =>
  `${SHIPMENT_EXTRA_COST_TYPES[c.type].label}${c.label ? ` (${c.label})` : ''}`;

export const purchaseCostDescription = (c: Pick<PurchaseExtraCost, 'type' | 'label'>, supplierName: string) =>
  `${SHIPMENT_EXTRA_COST_TYPES[c.type].label} pembelian bahan baku - ${supplierName.trim() || 'Tanpa nama'}${c.label ? ` · ${c.label}` : ''}`;

export const sameCosts = (a: PurchaseExtraCost[], b: PurchaseExtraCost[]) => {
  const k = (l: PurchaseExtraCost[]) => JSON.stringify(l.map(c => [c.type, c.label, c.amount, c.walletId]));
  return k(a) === k(b);
};
export { totalExtraCosts };
