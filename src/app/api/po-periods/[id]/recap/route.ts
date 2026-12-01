import { NextRequest } from 'next/server';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { getPeriod, loadRecap } from '@/lib/po-periods-pg';

type Ctx = { params: Promise<{ id: string }> };

// Rekap kebutuhan per produk: kuota, terpesan (non-batal), belum selesai (pending), sisa, stok gudang,
// kekurangan (shortage = max(0, pending - stok); pesanan Selesai sudah memotong stok jadi tidak dihitung lagi).
export async function GET(req: NextRequest, ctx: Ctx) {
  const guard = await requirePermission(req, 'po-periods', 'view');
  if (guard instanceof Response) return guard;
  const { id } = await ctx.params;
  const sql = getSql();
  if (!(await getPeriod(sql, id))) return Response.json({ error: 'Periode tidak ditemukan.' }, { status: 404 });
  return Response.json(await loadRecap(sql, id));
}
