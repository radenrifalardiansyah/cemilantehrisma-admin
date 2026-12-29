import { NextRequest } from 'next/server';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { rowToShipment, type ShipmentRow } from '@/lib/shipments-pg';
import { draftReserves } from '@/lib/shipment-availability';

// Stok per produk di satu gudang, untuk form Mitra > Kirim Stok (info "stok gudang" & "sisa setelah kirim").
// Izin Mitra (consignment.view), bukan settings: pengguna Mitra belum tentu boleh membuka menu Gudang.
// `drafts` = pcs per produk di draft Kirim Stok yang belum di-approve (semua tanggal); `excludeShipmentId` =
// draft yang sedang diedit, supaya tidak menghitung dirinya sendiri.
// Hanya baca, tanpa cache (form dibuka sesekali; angka harus terkini). Validasi sesungguhnya tetap di approve
// (applyShipmentEffect), angka di sini hanya panduan.
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, 'consignment', 'view');
  if (guard instanceof Response) return guard;
  const { searchParams } = new URL(req.url);
  const warehouseId = searchParams.get('warehouseId') ?? '';
  const excludeId = searchParams.get('excludeShipmentId') ?? '';
  if (!warehouseId) return Response.json({ error: 'warehouseId wajib diisi.' }, { status: 400 });

  const sql = getSql();
  const [rows, draftRows] = await Promise.all([
    sql<{ product_id: string; stock_qty: string }[]>`
      select product_id, stock_qty from warehouse_stock where warehouse_id = ${warehouseId}
    `,
    sql<ShipmentRow[]>`select * from consignment_shipments where status = 'draft'`,
  ]);
  return Response.json({
    stocks: rows.map(r => ({ productId: r.product_id, stockQty: Number(r.stock_qty) || 0 })),
    drafts: draftReserves(draftRows.filter(r => r.id !== excludeId).map(rowToShipment), warehouseId),
  });
}
