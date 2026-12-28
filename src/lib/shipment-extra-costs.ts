// Biaya tambahan Kirim Stok mitra (Jastip / Biaya Admin / Biaya Lain-lain).
//
// Aturan bisnis:
//  - Biaya ini PENGELUARAN toko (dibayar dari dompet yang dipilih), BUKAN potongan nilai titip:
//    harga titip per pcs, subtotal, dan total nilai titip pengiriman tidak berubah sama sekali.
//  - Draft hanya menyimpan rinciannya. Pengeluaran baru tercatat saat pengiriman di-approve
//    (sama seperti efek stok), lewat `syncShipmentExtraCostExpenses` (shipment-extra-costs-pg.ts).
//  - Satu baris biaya = satu baris Pengeluaran (source_type 'consignment-shipment', source_id = id
//    pengiriman), kategori sesuai jenisnya, supaya di Laporan Keuangan terlihat terpisah per jenis.
//
// File ini murni (tanpa akses DB) supaya bisa dipakai UI dan server.

import { parseMoneyAmount } from '@/lib/money-input';

export type ShipmentExtraCostType = 'jastip' | 'admin' | 'lain';

export interface ShipmentExtraCost {
  type: ShipmentExtraCostType;
  label: string;    // keterangan bebas (opsional untuk jastip/admin, wajib untuk lain-lain)
  amount: number;   // Rupiah bulat > 0
  walletId: string; // dompet sumber pembayaran (wajib)
}

export const SHIPMENT_EXTRA_COST_SOURCE = 'consignment-shipment';
export const SHIPMENT_EXTRA_COST_MAX_ROWS = 20;

export const SHIPMENT_EXTRA_COST_TYPES: Record<ShipmentExtraCostType, { label: string; category: string }> = {
  jastip: { label: 'Jastip', category: 'Jastip' },
  admin:  { label: 'Biaya Admin', category: 'Biaya Admin' },
  lain:   { label: 'Biaya Lain-lain', category: 'Biaya Lain-lain' },
};
export const SHIPMENT_EXTRA_COST_TYPE_ORDER: ShipmentExtraCostType[] = ['jastip', 'admin', 'lain'];

const isType = (v: unknown): v is ShipmentExtraCostType => v === 'jastip' || v === 'admin' || v === 'lain';

// Baca kolom jsonb (atau input lama) dengan toleran: baris rusak dibuang, bukan melempar.
export function parseStoredExtraCosts(raw: unknown): ShipmentExtraCost[] {
  let v = raw;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return []; } }
  if (!Array.isArray(v)) return [];
  return v.flatMap(x => {
    if (!x || typeof x !== 'object') return [];
    const o = x as Record<string, unknown>;
    const amount = Math.round(Number(o.amount));
    if (!isType(o.type) || !Number.isFinite(amount) || amount <= 0) return [];
    return [{ type: o.type, label: typeof o.label === 'string' ? o.label : '', amount, walletId: typeof o.walletId === 'string' ? o.walletId : '' }];
  });
}

// Validasi input dari klien (POST/PUT Kirim Stok). `undefined` = kunci tidak dikirim (pakai nilai lama).
// `walletOptional`: dompet boleh kosong (rencana biaya Daftar Belanja, lihat purchase-extra-costs.ts).
export function normalizeExtraCostsInput(raw: unknown, opts: { walletOptional?: boolean } = {}): { costs: ShipmentExtraCost[] } | { error: string } {
  if (raw === undefined || raw === null) return { costs: [] };
  if (!Array.isArray(raw)) return { error: 'Format biaya tambahan tidak valid.' };
  if (raw.length > SHIPMENT_EXTRA_COST_MAX_ROWS) return { error: `Maksimal ${SHIPMENT_EXTRA_COST_MAX_ROWS} baris biaya tambahan.` };
  const costs: ShipmentExtraCost[] = [];
  for (let i = 0; i < raw.length; i++) {
    const o = (raw[i] ?? {}) as Record<string, unknown>;
    const n = i + 1;
    if (!isType(o.type)) return { error: `Biaya tambahan baris ${n}: pilih jenis biaya.` };
    // Angka dari klien; string dibaca sebagai format Indonesia ("2.500" = 2500, "2.500,5" = 2500,5).
    const amount = parseMoneyAmount(typeof o.amount === 'string' ? o.amount.trim().replace(/\./g, '').replace(',', '.') : o.amount) ?? NaN;
    if (!Number.isFinite(amount) || Math.round(amount) <= 0) return { error: `Biaya tambahan baris ${n}: nominal harus lebih dari 0.` };
    const walletId = typeof o.walletId === 'string' ? o.walletId.trim() : '';
    if (!walletId && !opts.walletOptional) return { error: `Biaya tambahan baris ${n}: pilih dompet pembayarannya.` };
    const label = (typeof o.label === 'string' ? o.label : '').trim().slice(0, 100);
    if (o.type === 'lain' && !label) return { error: `Biaya tambahan baris ${n}: isi keterangan untuk Biaya Lain-lain.` };
    costs.push({ type: o.type, label, amount: Math.round(amount), walletId });
  }
  return { costs };
}

export function totalExtraCosts(costs: ShipmentExtraCost[]): number {
  return costs.reduce((t, c) => t + c.amount, 0);
}

export function extraCostTotalsByType(costs: ShipmentExtraCost[]): Record<ShipmentExtraCostType, number> {
  const out: Record<ShipmentExtraCostType, number> = { jastip: 0, admin: 0, lain: 0 };
  for (const c of costs) out[c.type] += c.amount;
  return out;
}

// Teks deskripsi Pengeluaran: jelas asalnya saat dibaca di Pengeluaran / Jurnal Kas / Laporan Keuangan.
// Mis. "Jastip Kirim Stok ke Toko Melati (23 Des 2026) · kurir Pak Budi".
export function extraCostExpenseDescription(c: Pick<ShipmentExtraCost, 'type' | 'label'>, locationName: string, dateKey: string): string {
  const d = new Date(`${dateKey}T12:00:00Z`);
  const dateText = isNaN(d.getTime()) ? dateKey : d.toLocaleDateString('id-ID', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
  const base = `${SHIPMENT_EXTRA_COST_TYPES[c.type].label} Kirim Stok ke ${locationName || 'Mitra'} (${dateText})`;
  return c.label ? `${base} · ${c.label}` : base;
}
