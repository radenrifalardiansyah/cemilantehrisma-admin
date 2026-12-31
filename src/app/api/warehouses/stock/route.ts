import { NextRequest } from 'next/server';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';

// Stok SEMUA gudang dalam satu query, dikelompokkan per gudang. Dipakai Gudang (hitungan gudang aktif) dan Laporan Stok, yang dulu
// memanggil /api/warehouses/[id]/stock sekali per gudang. Izin, isi, dan urutan per gudang sama dengan endpoint per gudang;
// gudang tanpa stok tidak punya entri.
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, 'settings', 'view');
  if (guard instanceof Response) return guard;
  const sql = getSql();
  const rows = await sql<{ warehouse_id: string; product_id: string; product_name: string | null; stock_qty: string; name: string | null }[]>`
    select ws.warehouse_id, ws.product_id, ws.product_name, ws.stock_qty, p.name
    from warehouse_stock ws
    left join products p on p.id = ws.product_id
    where ws.stock_qty > 0
  `;
  const stock: Record<string, { productId: string; productName: string; stockQty: number }[]> = {};
  for (const r of rows) {
    (stock[r.warehouse_id] ??= []).push({ productId: r.product_id, productName: r.name ?? r.product_name ?? '', stockQty: Number(r.stock_qty) || 0 });
  }
  for (const list of Object.values(stock)) list.sort((a, b) => a.productName.localeCompare(b.productName));
  return Response.json({ stock });
}
