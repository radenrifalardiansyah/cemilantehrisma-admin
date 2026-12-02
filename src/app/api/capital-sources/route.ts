import { NextRequest } from 'next/server';
import { revalidateTag } from 'next/cache';
import { randomUUID } from 'crypto';
import { getDb } from '@/lib/firebase-admin';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { logHistory } from '@/lib/history';
import { computeSourceRemaining, parseSourceName, CapitalSourceError } from '@/lib/capital-sources-pg';

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, 'capital', 'view');
  if (guard instanceof Response) return guard;
  const sql = getSql();
  const [sources, totals] = await Promise.all([
    sql<{ id: string; name: string; sort_order: number }[]>`select id, name, sort_order from capital_sources order by sort_order, lower(name)`,
    // Agregat per (sumber, jenis) — penyesuaian tanpa sumber dikecualikan; baris source_id NULL = "Tanpa sumber".
    sql<{ source_id: string | null; type: string; total: string; n: number }[]>`
      select source_id, type, sum(amount) as total, count(*)::int as n
      from capital_entries where (not is_adjustment or source_id is not null) group by source_id, type
    `,
  ]);
  const byId = computeSourceRemaining(totals.map(t => ({ type: t.type, amount: Number(t.total), sourceId: t.source_id, isAdjustment: false, count: t.n })));
  const zero = { modal: 0, prive: 0, remaining: 0, entryCount: 0 };
  const list = sources.map(s => ({ id: s.id as string | null, name: s.name, sortOrder: s.sort_order, ...(byId.get(s.id) ?? zero) }));
  const orphan = byId.get(null);
  if (orphan) list.push({ id: null, name: 'Tanpa sumber', sortOrder: 9999, ...orphan });
  return Response.json({ sources: list });
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, 'capital', 'create');
  if (guard instanceof Response) return guard;
  const data = await req.json().catch(() => ({})) as Record<string, unknown>;
  const parsed = parseSourceName(data.name);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const id = randomUUID();
  const sql = getSql();
  try {
    await sql.begin(async (pgTx) => {
      // Kunci nama (lower) supaya dua POST nama sama yang bersamaan tidak lolos cek; indeks unik jadi jaring terakhir.
      await pgTx`select pg_advisory_xact_lock(hashtext(${'capital-source-name:' + parsed.name.toLowerCase()}))`;
      const [dup] = await pgTx`select 1 from capital_sources where lower(name) = lower(${parsed.name})`;
      if (dup) throw new CapitalSourceError('Nama sumber sudah ada.');
      const [{ next }] = await pgTx<{ next: number }[]>`select coalesce(max(sort_order), 0) + 1 as next from capital_sources`;
      await pgTx`insert into capital_sources (id, name, sort_order, created_at, updated_at) values (${id}, ${parsed.name}, ${next}, now(), now())`;
    });
  } catch (err) {
    if (err instanceof CapitalSourceError) return Response.json({ error: err.message }, { status: 400 });
    if ((err as { code?: string }).code === '23505') return Response.json({ error: 'Nama sumber sudah ada.' }, { status: 400 });
    throw err;
  }
  try {
    await logHistory(getDb(), { entity: 'capital-source', entityId: id, entityLabel: `Sumber modal ${parsed.name}`, action: 'create', actor: guard, after: { name: parsed.name } });
  } catch (err) {
    console.error('Failed to write history for capital source create', err);
  }
  revalidateTag('admin-capital', { expire: 0 });
  return Response.json({ id });
}

