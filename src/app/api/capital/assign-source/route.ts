import { NextRequest } from 'next/server';
import { revalidateTag } from 'next/cache';
import { getDb } from '@/lib/firebase-admin';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { logHistory } from '@/lib/history';
import { CapitalSourceError, assertSourcesNotWorse, getSourceName, lockSources, snapshotRemainings } from '@/lib/capital-sources-pg';

const MAX_IDS = 500;

// Tetapkan sumber secara massal (terutama entri lama "Tanpa sumber"). Entri penyesuaian ditolak 400.
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, 'capital', 'edit');
  if (guard instanceof Response) return guard;
  const data = await req.json().catch(() => ({})) as { ids?: unknown; sourceId?: unknown };
  if (typeof data.sourceId !== 'string' || !data.sourceId) return Response.json({ error: 'Pilih sumber modal.' }, { status: 400 });
  if (!Array.isArray(data.ids) || data.ids.length === 0) return Response.json({ error: 'Pilih minimal satu catatan.' }, { status: 400 });
  const ids = [...new Set(data.ids.filter((i): i is string => typeof i === 'string' && i !== ''))];
  if (ids.length === 0) return Response.json({ error: 'Pilih minimal satu catatan.' }, { status: 400 });
  if (ids.length > MAX_IDS) return Response.json({ error: `Maksimal ${MAX_IDS} catatan sekali tetapkan.` }, { status: 400 });
  const sourceId = data.sourceId;

  const sql = getSql();
  let updated = 0;
  let targetName = '';
  try {
    await sql.begin(async (pgTx) => {
      // Urutan kunci: baris entri (urut id) -> sumber (urut id, lama + baru).
      const rows = await pgTx<{ id: string; source_id: string | null; is_adjustment: boolean }[]>`
        select id, source_id, is_adjustment from capital_entries where id in ${pgTx(ids)} order by id for update
      `;
      if (rows.length === 0) throw new CapitalSourceError('Data tidak ditemukan.', 404);
      if (rows.some(r => r.is_adjustment)) throw new CapitalSourceError('Penyesuaian saldo tidak punya sumber; keluarkan dari pilihan.');
      const affected = await lockSources(pgTx, [sourceId, ...rows.map(r => r.source_id)]);
      const name = await getSourceName(pgTx, sourceId);
      if (name === null) throw new CapitalSourceError('Sumber modal tidak ditemukan.');
      targetName = name;
      const before = await snapshotRemainings(pgTx, affected);
      await pgTx`update capital_entries set source_id = ${sourceId}, updated_at = now() where id in ${pgTx(rows.map(r => r.id))}`;
      // Sisa sumber lama (kehilangan modal) maupun baru (menerima prive) tidak boleh menjadi minus yang lebih buruk.
      await assertSourcesNotWorse(pgTx, before);
      updated = rows.length;
    });
  } catch (err) {
    if (err instanceof CapitalSourceError) return Response.json({ error: err.message }, { status: err.status });
    throw err;
  }
  try {
    await logHistory(getDb(), {
      entity: 'capital', entityId: ids[0], entityLabel: `Tetapkan sumber ${targetName} untuk ${updated} catatan`,
      action: 'update', actor: guard, after: { sourceId }, meta: { ids, sourceId, updated },
    });
  } catch (err) {
    console.error('Failed to write history for capital assign-source', err);
  }
  revalidateTag('admin-capital', { expire: 0 });
  return Response.json({ updated });
}
