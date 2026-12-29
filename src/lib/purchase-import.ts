import type { Worksheet } from 'exceljs';
import { normName } from '@/lib/consignment-import';

// Template & pembaca Excel Import Pembelian Bahan Baku.
export const PURCHASE_TEMPLATE_COLS = [
  { header: 'Tanggal (YYYY-MM-DD)', key: 'date',          width: 20 },
  { header: 'Supplier',             key: 'supplierName',  width: 22 },
  { header: 'Bahan Baku*',          key: 'materialName',  width: 24 },
  { header: 'Qty*',                 key: 'qty',           width: 10 },
  { header: 'Harga Satuan*',        key: 'price',         width: 16 },
  { header: 'Status Pembayaran',    key: 'paymentStatus', width: 18 },
  { header: 'Dompet (wajib bila Lunas)', key: 'wallet',   width: 26 },
  { header: 'Catatan',              key: 'note',          width: 28 },
] as const;
export type PurchaseTemplateKey = typeof PURCHASE_TEMPLATE_COLS[number]['key'];

function detectPurchaseColumn(header: string): PurchaseTemplateKey | null {
  const h = header.toLowerCase();
  if (h.includes('dompet')) return 'wallet'; // sebelum 'bayar'/'lunas': judulnya memuat kata Lunas
  if (h.includes('tanggal') || h.includes('date')) return 'date';
  if (h.includes('supplier')) return 'supplierName';
  if (h.includes('bahan')) return 'materialName';
  if (h.includes('qty') || h.includes('jumlah')) return 'qty';
  if (h.includes('harga')) return 'price';
  if (h.includes('status') || h.includes('bayar') || h.includes('lunas')) return 'paymentStatus';
  if (h.includes('catatan') || h.includes('note')) return 'note';
  return null;
}

/**
 * Cari baris judul kolom (10 baris pertama). Wajib memuat Bahan Baku, Qty, DAN Harga: judul template & petunjuknya juga
 * memuat kata "bahan", dan sel gabungan mengulang teks itu di semua kolom.
 */
export function findPurchaseHeader(ws: Worksheet): { rowNumber: number; columns: Map<number, PurchaseTemplateKey> } | null {
  for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
    const columns = new Map<number, PurchaseTemplateKey>();
    ws.getRow(r).eachCell((cell, colNumber) => {
      const field = detectPurchaseColumn(cell.value?.toString() ?? '');
      if (field) columns.set(colNumber, field);
    });
    const fields = new Set(columns.values());
    if (fields.has('materialName') && fields.has('qty') && fields.has('price')) return { rowNumber: r, columns };
  }
  return null;
}

/**
 * Dompet untuk satu baris Import Pembelian. Lunas = uang keluar sekarang, jadi dompet wajib diisi dan harus aktif.
 * Belum Lunas: dompet diabaikan (dipilih nanti saat hutangnya dibayar).
 */
export function resolvePurchaseImportWallet(
  name: string, paymentStatus: 'lunas' | 'belum_lunas', wallets: { id: string; name: string; isActive: boolean }[],
): { walletId: string | null } | { error: string } {
  if (paymentStatus === 'belum_lunas') return { walletId: null };
  if (!name.trim()) return { error: 'kolom Dompet wajib diisi untuk pembelian Lunas' };
  const matches = wallets.filter(w => w.isActive && normName(w.name) === normName(name));
  if (matches.length === 0) return { error: `dompet "${name.trim()}" tidak ditemukan atau nonaktif` };
  if (matches.length > 1) return { error: `ada lebih dari satu dompet bernama "${name.trim()}"` };
  return { walletId: matches[0].id };
}
