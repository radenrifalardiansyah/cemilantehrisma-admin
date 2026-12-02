import { NextRequest } from 'next/server';
import { revalidateTag } from 'next/cache';
import { getDb } from '@/lib/firebase-admin';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { logHistory } from '@/lib/history';
import { lockSources, parseSourceName, CapitalSourceError } from '@/lib/capital-sources-pg';

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(req: NextRequest, ctx: Ctx) {
  const guard = await requirePermission(req, 'capital', 'edit');
  if (guard instanceof Response) return guard;
  const { id } = await ctx.params;
  const data = await req.json().catch(() => ({})) as Record<string, unknown>;
  const parsed = parseSourceName(data.name);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const sql = getSql();
  let beforeName = '';
  try {
    await sql.begin(async (pgTx) => {
      await lockSources(pgTx, [id]);
      await pgTx`select pg_advisory_xact_lock(hashtext(${'capital-source-name:' + parsed.name.toLowerCase()}))`;
      const [before] = await pgTx<{ name: string }[]>`select name from capital_sources where id = ${id}`;
      if (!before) throw new CapitalSourceError('Sumber modal tidak ditemukan.', 404);
      beforeName = before.name;
      const [dup] = await pgTx`select 1 from capital_sources where lower(name) = lower(${parsed.name}) and id != ${id}`;
      if (dup) throw new CapitalSourceError('Nama sumber sudah ada.');
      await pgTx`update capital_sources set name = ${parsed.name}, updated_at = now() where id = ${id}`;
    });
  } catch (err) {
    if (err instanceof CapitalSourceError) return Response.json({ error: err.message }, { status: err.status });
    if ((err as { code?: string }).code === '23505') return Response.json({ error: 'Nama sumber sudah ada.' }, { status: 400 });
    throw err;
  }
  try {
    await logHistory(getDb(), { entity: 'capital-source', entityId: id, entityLabel: `Sumber modal ${parsed.name}`, action: 'update', actor: guard, before: { name: beforeName }, after: { name: parsed.name } });
  } catch (err) {
    console.error('Failed to write history for capital source update', err);
  }
  // Nama sumber tampil di daftar entri (sourceName) — buang cache entri.
  revalidateTag('admin-capital', { expire: 0 });
  return Response.json({ ok: true });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const guard = await requirePermission(req, 'capital', 'delete');
  if (guard instanceof Response) return guard;
  const { id } = await ctx.params;
  const sql = getSql();
  let name = '';
  try {
    await sql.begin(async (pgTx) => {
      // Kunci sumber yang sama dengan POST/PUT entri, supaya entri baru tidak menempel ke sumber yang sedang dihapus.
      await lockSources(pgTx, [id]);
      const [row] = await pgTx<{ name: string }[]>`select name from capital_sources where id = ${id}`;
      if (!row) throw new CapitalSourceError('Sumber modal tidak ditemukan.', 404);
      name = row.name;
      const [{ n }] = await pgTx<{ n: number }[]>`select count(*)::int as n from capital_entries where source_id = ${id}`;
      if (n > 0) throw new CapitalSourceError(`Sumber dipakai ${n} catatan, tidak bisa dihapus.`, 409);
      await pgTx`delete from capital_sources where id = ${id}`;
    });
  } catch (err) {
    if (err instanceof CapitalSourceError) return Response.json({ error: err.message }, { status: err.status });
    throw err;
  }
  try {
    await logHistory(getDb(), { entity: 'capital-source', entityId: id, entityLabel: `Sumber modal ${name}`, action: 'delete', actor: guard, before: { name } });
  } catch (err) {
    console.error('Failed to write history for capital source delete', err);
  }
  revalidateTag('admin-capital', { expire: 0 });
  return Response.json({ ok: true });
}
