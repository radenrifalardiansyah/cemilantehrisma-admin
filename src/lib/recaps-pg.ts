import { parseJsonb } from '@/lib/db';
import { toTimestamp } from '@/lib/orders-pg';
import { recapPaymentState, recapRemaining } from '@/lib/recap-payments-core';
import type { RecapInvoiceInfo } from '@/lib/recap-invoices';

// Versi Postgres dari dokumen `consignmentRecaps` (Tahap 13 migrasi Fase 2, lihat plan
// gleaming-wondering-quokka.md). Shape JSON yang dikembalikan ke frontend dipertahankan sama
// persis seperti dokumen Firestore lama (camelCase, createdAt/dueDate/updatedAt/overdueNotifiedAt
// sebagai {seconds,nanoseconds}) supaya UI tidak perlu berubah — pola sama seperti orders-pg.ts.

export interface RecapOtherCost { label: string; amount: number }

// Biaya lain-lain rekap (biaya admin, ongkir, dll.) — memotong jumlah rekap. Baris kosong/<=0 dibuang.
export function sanitizeOtherCosts(input: unknown): RecapOtherCost[] {
  if (!Array.isArray(input)) return [];
  return input
    .map(c => ({ label: String((c as RecapOtherCost)?.label ?? '').trim().slice(0, 80), amount: Math.round(Number((c as RecapOtherCost)?.amount) || 0) }))
    .filter(c => c.amount > 0)
    .map(c => ({ ...c, label: c.label || 'Biaya lain' }));
}

export interface RecapRow {
  id: string;
  location_id: string;
  location_name: string;
  items: unknown;
  total_sold: string;
  total_retur: string;
  total_reject: string;
  total_revenue: string;
  other_costs: unknown;
  total_other_costs: string | null;
  payment_status: string;
  warehouse_id: string | null;
  warehouse_name: string | null;
  note: string | null;
  wallet_id: string | null;
  due_date: Date | null;
  overdue_notified_at: Date | null;
  created_at: Date;
  updated_at: Date | null;
  // Closing HPP (scripts/add-closings.mjs): tanggal pelunasan lewat Tandai Lunas (null = lunas sejak dibuat) & closing aktif.
  paid_at?: Date | null;
  closing_id?: string | null;
  // Pembayaran sebagian (scripts/add-recap-payments.mjs): hanya terisi oleh query daftar rekap (subquery jumlah pembayaran aktif).
  paid_amount?: string | null;
  has_payments?: boolean | null;
  // Status Ditagihkan (scripts/add-recap-invoices.mjs). invoice_no/billed/note hanya terisi oleh query yang join
  // consignment_invoices (daftar rekap); query lain cukup punya invoice_id.
  invoice_id?: string | null;
  invoice_no?: string | null;
  invoice_billed_date?: Date | string | null;
  invoice_note?: string | null;
}

// Kolom `date` Postgres dibaca postgres.js sebagai Date 00:00 UTC — ambil hari kalender WIB-nya (sama dengan tanggal yang disimpan).
const dateKeyOf = (d: Date | string) => (typeof d === 'string' ? d.slice(0, 10) : d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }));

function invoiceField(r: RecapRow): RecapInvoiceInfo | null {
  if (!r.invoice_id || !r.invoice_no || !r.invoice_billed_date) return null;
  return { id: r.invoice_id, no: r.invoice_no, date: dateKeyOf(r.invoice_billed_date), note: r.invoice_note ?? '' };
}

// Ringkasan pembayaran sebagian (hanya bila query menyertakan paid_amount): dibayar, sisa piutang, status turunan.
function paymentFields(r: RecapRow) {
  if (r.paid_amount === undefined || r.paid_amount === null) return {};
  const total = Number(r.total_revenue);
  const paid = Number(r.paid_amount) || 0;
  const base = { paymentStatus: r.payment_status, total, paid };
  return { paidAmount: paid, hasPayments: r.has_payments === true, remaining: recapRemaining(base), paymentState: recapPaymentState(base) };
}

export function rowToRecap(r: RecapRow) {
  return {
    id: r.id,
    locationId: r.location_id,
    locationName: r.location_name,
    items: parseJsonb(r.items) ?? [],
    totalSold: Number(r.total_sold),
    totalRetur: Number(r.total_retur),
    totalReject: Number(r.total_reject),
    // totalRevenue = NETTO (sudah dipotong biaya lain-lain) — inilah yang dibaca saldo dompet & laporan.
    totalRevenue: Number(r.total_revenue),
    otherCosts: (parseJsonb(r.other_costs) ?? []) as RecapOtherCost[],
    totalOtherCosts: Number(r.total_other_costs ?? 0),
    grossRevenue: Number(r.total_revenue) + Number(r.total_other_costs ?? 0),
    paymentStatus: r.payment_status,
    ...paymentFields(r),
    invoice: invoiceField(r),
    warehouseId: r.warehouse_id ?? '',
    warehouseName: r.warehouse_name ?? '',
    note: r.note ?? '',
    walletId: r.wallet_id,
    dueDate: toTimestamp(r.due_date),
    overdueNotifiedAt: toTimestamp(r.overdue_notified_at),
    createdAt: toTimestamp(r.created_at),
    updatedAt: toTimestamp(r.updated_at),
  };
}
