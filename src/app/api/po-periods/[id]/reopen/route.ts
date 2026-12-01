import { NextRequest, after } from 'next/server';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { revalidateStorefront } from '@/lib/revalidate';
import { changePeriodStatus, loadPeriodDetail } from '@/lib/po-periods-pg';

type Ctx = { params: Promise<{ id: string }> };

// POST: transisi status "reopen" (lihat decideTransition di src/lib/po-periods-pg.ts untuk aturannya).
// Body opsional `{ closesAt?: ISO }`: wajib bila closes_at periode sudah lewat; diperbarui bersama reopen (satu transaksi).
// Waktu tutup baru harus > sekarang dan > opens_at (400 bila tidak).
export async function POST(req: NextRequest, ctx: Ctx) {
  const guard = await requirePermission(req, 'po-periods', 'edit');
  if (guard instanceof Response) return guard;
  const { id } = await ctx.params;
  const body = await req.json().catch(() => null) as { closesAt?: unknown } | null;
  let closesAt: Date | undefined;
  if (body && body.closesAt != null && body.closesAt !== '') {
    const d = typeof body.closesAt === 'string' || typeof body.closesAt === 'number' ? new Date(body.closesAt) : null;
    if (!d || isNaN(d.getTime())) return Response.json({ error: 'Waktu tutup tidak valid.' }, { status: 400 });
    closesAt = d;
  }
  const sql = getSql();
  const r = await changePeriodStatus(sql, id, 'reopen', { closesAt });
  if ('error' in r) return Response.json({ error: r.error }, { status: r.status });
  after(() => revalidateStorefront('po'));
  return Response.json({ ok: true, period: await loadPeriodDetail(sql, id) });
}
