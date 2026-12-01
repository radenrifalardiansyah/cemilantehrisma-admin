import { NextRequest } from 'next/server';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { getEffectiveOpenPeriod, getPeriodItems, getProductInfo, getUsedByProduct, remainingOf } from '@/lib/po-periods-pg';

// Periode PO yang efektif terbuka sekarang + produk, kuota, terpakai, sisa, harga PO (untuk Kasir).
// Kasir boleh membacanya dengan izin 'pos' (tanpa perlu akses menu PO Berperiode).
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, ['po-periods', 'pos'], 'view');
  if (guard instanceof Response) return guard;
  const sql = getSql();
  const p = await getEffectiveOpenPeriod(sql);
  if (!p) return Response.json({ period: null }, { headers: { 'Cache-Control': 'no-store' } });
  const [items, used] = await Promise.all([getPeriodItems(sql, p.id), getUsedByProduct(sql, p.id)]);
  const info = await getProductInfo(sql, items.map(i => i.product_id));
  return Response.json({
    period: {
      id: p.id, name: p.name, opensAt: p.opens_at.toISOString(), closesAt: p.closes_at.toISOString(),
      pickupDate: p.pickup_date ?? null, pickupNote: p.pickup_note ?? null, paymentNote: p.payment_note ?? null,
      items: items.map(i => {
        const u = used.get(i.product_id) ?? 0;
        return {
          productId: i.product_id, productName: info.get(i.product_id)?.name ?? i.product_id,
          quota: i.quota, used: u, remaining: remainingOf(i.quota, u),
          priceOverride: i.price_override != null ? Number(i.price_override) : null,
        };
      }),
    },
  }, { headers: { 'Cache-Control': 'no-store' } });
}
