import { parseJsonb } from '@/lib/db';
import { toTimestamp } from '@/lib/orders-pg';
import { normalizeShipmentStatus } from '@/lib/shipment-status';
import { parseStoredExtraCosts } from '@/lib/shipment-extra-costs';

// Versi Postgres dari dokumen `consignmentShipments` (Tahap 18a migrasi Fase 2, lihat plan
// gleaming-wondering-quokka.md). Shape JSON yang dikembalikan ke frontend dipertahankan sama
// persis seperti dokumen Firestore lama (camelCase, createdAt/updatedAt sebagai
// {seconds,nanoseconds}) supaya UI (ConsignmentTab) tidak perlu berubah — pola sama seperti
// recaps-pg.ts/orders-pg.ts.

export interface ShipmentItemRow { productId: string; productName: string; qty: number; hargaTitip: number; subtotal: number }

export interface ShipmentRow {
  id: string;
  location_id: string | null;
  location_name: string | null;
  warehouse_id: string | null;
  warehouse_name: string | null;
  items: unknown;
  note: string | null;
  created_at: Date;
  updated_at: Date | null;
  // Status dokumen (lihat shipment-status.ts). Default kolom 'approved' supaya baris lama aman.
  status: string | null;
  approved_by: string | null;
  approved_at: Date | null;
  rejected_by: string | null;
  rejected_at: Date | null;
  reject_reason: string | null;
  created_by: string | null;
  // Nomor urutan pengiriman (opsional); kolom baru bisa undefined bila migrasi belum dijalankan (`select *`).
  delivery_seq?: number | null;
  // Biaya tambahan (Jastip/Admin/Lain-lain) — lihat shipment-extra-costs.ts. Undefined bila migrasi belum jalan.
  extra_costs?: unknown;
}

export function rowToShipment(r: ShipmentRow) {
  return {
    id: r.id,
    locationId: r.location_id,
    locationName: r.location_name,
    warehouseId: r.warehouse_id,
    warehouseName: r.warehouse_name ?? '',
    items: (parseJsonb(r.items as string | ShipmentItemRow[] | null) as ShipmentItemRow[] | null) ?? [],
    note: r.note ?? '',
    createdAt: toTimestamp(r.created_at),
    updatedAt: toTimestamp(r.updated_at),
    status: normalizeShipmentStatus(r.status),
    approvedBy: r.approved_by ?? null,
    approvedAt: toTimestamp(r.approved_at),
    rejectedBy: r.rejected_by ?? null,
    rejectedAt: toTimestamp(r.rejected_at),
    rejectReason: r.reject_reason ?? null,
    createdBy: r.created_by ?? null,
    deliverySeq: r.delivery_seq ?? null,
    extraCosts: parseStoredExtraCosts(r.extra_costs),
  };
}
