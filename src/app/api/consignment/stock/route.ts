import { NextRequest } from 'next/server';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';

// Stok titip SEMUA lokasi dalam satu query, dikelompokkan per lokasi. Dipakai daftar Lokasi di tab Mitra, yang dulu memanggil
// /api/consignment/locations/[id]/stock sekali per lokasi (puluhan request setiap tab dibuka dan setiap polling).
// Lokasi tanpa stok tidak punya entri. Isi dan urutan per lokasi sama dengan endpoint per lokasi.
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, 'consignment', 'view');
  if (guard instanceof Response) return guard;
  const sql = getSql();
  const rows = await sql<{ locationId: string; productId: string; productName: string; stockQty: string; hargaTitip: string }[]>`
    select location_id as "locationId", product_id as "productId", product_name as "productName",
      stock_qty as "stockQty", harga_titip as "hargaTitip"
    from consignment_stock where stock_qty > 0
    order by location_id, product_name
  `;
  const stock: Record<string, { locationId: string; productId: string; productName: string; stockQty: number; hargaTitip: number }[]> = {};
  for (const r of rows) (stock[r.locationId] ??= []).push({ ...r, stockQty: Number(r.stockQty), hargaTitip: Number(r.hargaTitip) });
  return Response.json({ stock });
}
