// Peserta periode (pesanan dengan po_period_id ini). Pesanan dibatalkan disembunyikan kecuali ?withCancelled=1.
import { NextRequest } from 'next/server';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { getPeriod, loadParticipants } from '@/lib/po-periods-pg';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const guard = await requirePermission(req, 'po-periods', 'view');
  if (guard instanceof Response) return guard;
  const { id } = await ctx.params;
  if (!(await getPeriod(getSql(), id))) return Response.json({ error: 'Periode tidak ditemukan.' }, { status: 404 });
  const withCancelled = new URL(req.url).searchParams.get('withCancelled') === '1';
  return Response.json({ orders: await loadParticipants(getSql(), id, withCancelled) });
}
