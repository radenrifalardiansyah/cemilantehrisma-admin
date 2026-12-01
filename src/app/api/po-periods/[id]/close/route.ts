import { NextRequest, after } from 'next/server';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { revalidateStorefront } from '@/lib/revalidate';
import { changePeriodStatus, loadPeriodDetail } from '@/lib/po-periods-pg';

type Ctx = { params: Promise<{ id: string }> };

// POST: transisi status "close" (lihat decideTransition di src/lib/po-periods-pg.ts untuk aturannya).
export async function POST(req: NextRequest, ctx: Ctx) {
  const guard = await requirePermission(req, 'po-periods', 'edit');
  if (guard instanceof Response) return guard;
  const { id } = await ctx.params;
  const sql = getSql();
  const r = await changePeriodStatus(sql, id, 'close');
  if ('error' in r) return Response.json({ error: r.error }, { status: r.status });
  after(() => revalidateStorefront('po'));
  return Response.json({ ok: true, period: await loadPeriodDetail(sql, id) });
}
