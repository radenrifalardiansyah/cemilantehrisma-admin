import { NextRequest } from 'next/server';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';

// Stok per produk di satu gudang, untuk form Mitra > Kirim Stok (info "stok gudang" & "sisa setelah kirim").
// Izin Mitra (consignment.view), bukan settings: pengguna Mitra belum tentu boleh membuka menu Gudang.
// Hanya baca, tanpa cache (form dibuka sesekali; angka harus terkini). Validasi sesungguhnya tetap di approve
// (applyShipmentEffect), angka di sini hanya panduan.
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, 'consignment', 'view');
  if (guard instanceof Response) return guard;
  const warehouseId = new URL(req.url).searchParams.get('warehouseId') ?? '';
  if (!warehouseId) return Response.json({ error: 'warehouseId wajib diisi.' }, { status: 400 });

  const sql = getSql();
  const rows = await sql<{ product_id: string; stock_qty: string }[]>`
    select product_id, stock_qty from warehouse_stock where warehouse_id = ${warehouseId}
  `;
  return Response.json({ stocks: rows.map(r => ({ productId: r.product_id, stockQty: Number(r.stock_qty) || 0 })) });
}
