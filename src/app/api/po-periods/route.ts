import { NextRequest, after } from 'next/server';
import { randomUUID } from 'crypto';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { revalidateStorefront } from '@/lib/revalidate';
import { getProductInfo, loadPeriodDetail, parsePeriodBody, periodToJson, remainingOf, type PoPeriodRow } from '@/lib/po-periods-pg';

// GET: daftar periode + ringkasan (jumlah produk, total kuota, total terpesan, jumlah pesanan non-batal).
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, 'po-periods', 'view');
  if (guard instanceof Response) return guard;
  const sql = getSql();
  const rows = await sql<(PoPeriodRow & { item_count: number; total_quota: string; total_ordered: string; order_count: number })[]>`
    select p.*, (p.status = 'open' and now() >= p.opens_at and now() < p.closes_at) as effective_open,
      (select count(*)::int from po_period_items i where i.period_id = p.id) as item_count,
      (select coalesce(sum(i.quota), 0) from po_period_items i where i.period_id = p.id) as total_quota,
      (select coalesce(sum(coalesce((e->>'qty')::numeric, 0)), 0)
         from orders o, jsonb_array_elements(case jsonb_typeof(o.items) when 'array' then o.items when 'string' then (o.items #>> '{}')::jsonb else '[]'::jsonb end) e
         where o.po_period_id = p.id and o.status <> 'dibatalkan') as total_ordered,
      (select count(*)::int from orders o where o.po_period_id = p.id and o.status <> 'dibatalkan') as order_count
    from po_periods p order by p.opens_at desc, p.created_at desc
  `;
  return Response.json({
    periods: rows.map(r => ({
      ...periodToJson(r),
      itemCount: r.item_count, totalQuota: Number(r.total_quota) || 0,
      totalOrdered: Number(r.total_ordered) || 0,
      totalRemaining: remainingOf(Number(r.total_quota) || 0, Number(r.total_ordered) || 0),
      orderCount: r.order_count,
    })),
  });
}

// POST: buat periode (selalu berstatus draft). Body: {name, opensAt, closesAt, pickupDate?, pickupNote?, paymentNote?, items?}.
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, 'po-periods', 'create');
  if (guard instanceof Response) return guard;
  const parsed = parsePeriodBody(await req.json().catch(() => null), true);
  if ('error' in parsed) return Response.json({ error: parsed.error }, { status: 400 });
  const v = parsed.value;
  const sql = getSql();
  const items = v.items ?? [];
  if (items.length > 0) {
    const info = await getProductInfo(sql, items.map(i => i.productId));
    const missing = items.find(i => !info.has(i.productId));
    if (missing) return Response.json({ error: 'Ada produk dalam daftar yang tidak ditemukan.' }, { status: 400 });
  }
  const id = randomUUID();
  await sql.begin(async tx => {
    await tx`
      insert into po_periods (id, name, opens_at, closes_at, status, pickup_date, pickup_note, payment_note, created_by)
      values (${id}, ${v.name!}, ${v.opensAt!}, ${v.closesAt!}, 'draft', ${v.pickupDate ?? null}, ${v.pickupNote ?? null}, ${v.paymentNote ?? null}, ${guard.username})
    `;
    for (const it of items) {
      await tx`
        insert into po_period_items (id, period_id, product_id, quota, price_override)
        values (${randomUUID()}, ${id}, ${it.productId}, ${it.quota}, ${it.priceOverride})
      `;
    }
  });
  after(() => revalidateStorefront('po'));
  return Response.json({ id, period: await loadPeriodDetail(sql, id) });
}
