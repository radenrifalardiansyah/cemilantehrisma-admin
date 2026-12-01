import { NextRequest, after } from 'next/server';
import { randomUUID } from 'crypto';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { revalidateStorefront } from '@/lib/revalidate';
import {
  countOrders, getPeriod, getPeriodItems, getProductInfo, getUsedByProduct, loadPeriodDetail, parsePeriodBody,
  quotaBelowUsedProblems, type PeriodItemInput,
} from '@/lib/po-periods-pg';

type Ctx = { params: Promise<{ id: string }> };

class HttpError extends Error { constructor(message: string, public status: number) { super(message); } }

export async function GET(req: NextRequest, ctx: Ctx) {
  const guard = await requirePermission(req, 'po-periods', 'view');
  if (guard instanceof Response) return guard;
  const { id } = await ctx.params;
  const period = await loadPeriodDetail(getSql(), id);
  if (!period) return Response.json({ error: 'Periode tidak ditemukan.' }, { status: 404 });
  return Response.json({ period });
}

// PUT: ubah nama/tanggal/info dan (opsional) ganti daftar produk. Kuota tidak boleh di bawah jumlah terpesan (409).
// Aman dari race dengan checkout: baris periode dikunci lebih dulu, sama seperti checkout.
export async function PUT(req: NextRequest, ctx: Ctx) {
  const guard = await requirePermission(req, 'po-periods', 'edit');
  if (guard instanceof Response) return guard;
  const { id } = await ctx.params;
  const parsed = parsePeriodBody(await req.json().catch(() => null), false);
  if ('error' in parsed) return Response.json({ error: parsed.error }, { status: 400 });
  const v = parsed.value;
  const sql = getSql();
  try {
    await sql.begin(async tx => {
      const cur = await getPeriod(tx, id, true);
      if (!cur) throw new HttpError('Periode tidak ditemukan.', 404);
      if (cur.status === 'closed') throw new HttpError('Periode sudah ditutup. Buka ulang dulu untuk mengubahnya.', 409);
      const opensAt = v.opensAt ?? cur.opens_at;
      const closesAt = v.closesAt ?? cur.closes_at;
      if (closesAt.getTime() <= opensAt.getTime()) throw new HttpError('Waktu tutup harus setelah waktu buka.', 400);

      if (v.items) {
        const existing = await getPeriodItems(tx, id, true);
        const used = await getUsedByProduct(tx, id);
        const info = await getProductInfo(tx, [...new Set([...v.items.map(i => i.productId), ...existing.map(i => i.product_id)])]);
        if (v.items.some(i => !info.has(i.productId))) throw new HttpError('Ada produk dalam daftar yang tidak ditemukan.', 400);
        const names = new Map([...info].map(([pid, p]) => [pid, p.name]));
        const problems = quotaBelowUsedProblems(v.items, used, names);
        if (problems.length > 0) throw new HttpError(problems.join('. ') + '.', 409);
        await syncItems(tx, id, existing.map(e => e.product_id), v.items);
      }

      await tx`
        update po_periods set
          name = ${v.name ?? cur.name}, opens_at = ${opensAt}, closes_at = ${closesAt},
          pickup_date = ${v.pickupDate !== undefined ? v.pickupDate : cur.pickup_date},
          pickup_note = ${v.pickupNote !== undefined ? v.pickupNote : cur.pickup_note},
          payment_note = ${v.paymentNote !== undefined ? v.paymentNote : cur.payment_note},
          updated_at = now()
        where id = ${id}
      `;
    });
  } catch (err) {
    if (err instanceof HttpError) return Response.json({ error: err.message }, { status: err.status });
    throw err;
  }
  after(() => revalidateStorefront('po'));
  return Response.json({ ok: true, period: await loadPeriodDetail(sql, id) });
}

async function syncItems(tx: Parameters<Parameters<ReturnType<typeof getSql>['begin']>[1]>[0], periodId: string, existingIds: string[], next: PeriodItemInput[]) {
  const keep = new Set(next.map(i => i.productId));
  for (const pid of existingIds) {
    if (!keep.has(pid)) await tx`delete from po_period_items where period_id = ${periodId} and product_id = ${pid}`;
  }
  for (const it of next) {
    await tx`
      insert into po_period_items (id, period_id, product_id, quota, price_override)
      values (${randomUUID()}, ${periodId}, ${it.productId}, ${it.quota}, ${it.priceOverride})
      on conflict (period_id, product_id) do update set quota = excluded.quota, price_override = excluded.price_override, updated_at = now()
    `;
  }
}

// DELETE: hanya bila periode belum punya pesanan terkait (termasuk yang dibatalkan, supaya jejaknya tidak yatim).
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const guard = await requirePermission(req, 'po-periods', 'delete');
  if (guard instanceof Response) return guard;
  const { id } = await ctx.params;
  const sql = getSql();
  try {
    await sql.begin(async tx => {
      const cur = await getPeriod(tx, id, true);
      if (!cur) throw new HttpError('Periode tidak ditemukan.', 404);
      const n = await countOrders(tx, id, true);
      if (n > 0) throw new HttpError(`Periode tidak bisa dihapus karena sudah punya ${n} pesanan.`, 409);
      await tx`delete from po_periods where id = ${id}`;
    });
  } catch (err) {
    if (err instanceof HttpError) return Response.json({ error: err.message }, { status: err.status });
    throw err;
  }
  after(() => revalidateStorefront('po'));
  return Response.json({ ok: true });
}
