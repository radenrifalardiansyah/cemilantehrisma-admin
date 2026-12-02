import { NextRequest } from 'next/server';
import { unstable_cache, revalidateTag } from 'next/cache';
import { randomUUID } from 'crypto';
import { getDb } from '@/lib/firebase-admin';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { parseMoneyAmount, parseDateKey } from '@/lib/validate-input';
import { logHistory } from '@/lib/history';
import { notify } from '@/lib/notifications';
import { computeWalletBalance } from '@/lib/wallet-balance';
import {
  CapitalSourceError, assertPriveWithinRemaining, assertSourcesNotWorse, getSourceNameMap, snapshotRemainings, lockSources, requireExistingSource,
} from '@/lib/capital-sources-pg';

// Kegagalan validasi yang diketahui (saldo kurang) — dilempar dari dalam transaksi supaya bisa
// dibedakan dari error tak terduga dan diterjemahkan ke respons 400.
class CapitalValidationError extends Error {}

interface CapitalEntryRow {
  id: string; type: string; amount: string; date: string; note: string | null; wallet_id: string | null; source_id?: string | null;
  is_adjustment: boolean;
  created_at: Date; updated_at: Date | null;
}

function toTimestamp(d: Date | null) {
  if (!d) return null;
  return { seconds: Math.floor(d.getTime() / 1000), nanoseconds: 0 };
}

function toEntry(r: CapitalEntryRow) {
  return {
    id: r.id,
    type: r.type,
    amount: Number(r.amount),
    date: r.date,
    note: r.note ?? '',
    walletId: r.wallet_id,
    sourceId: r.source_id ?? null,
    isAdjustment: r.is_adjustment,
    createdAt: toTimestamp(r.created_at),
    updatedAt: toTimestamp(r.updated_at),
  };
}

// Migrated dari Firestore ke Postgres (Tahap 2 migrasi) — lihat plan gleaming-wondering-quokka.md.
// CapitalTab selalu fetch tanpa from/to dan menjumlah SELURUH hasil di client untuk kartu
// "Total Modal"/"Total Prive"/"Saldo Modal" — cache tetap dipertahankan (arguments jadi bagian
// cache key) supaya banyak tab yang dibuka bersamaan berbagi satu query, bukan query per-tab.
const getCachedCapitalEntries = unstable_cache(
  async (from: string | null, to: string | null) => {
    const sql = getSql();
    const rows = await (from && to
      ? sql<CapitalEntryRow[]>`select * from capital_entries where date >= ${from} and date <= ${to} order by date desc`
      : from
      ? sql<CapitalEntryRow[]>`select * from capital_entries where date >= ${from} order by date desc`
      : to
      ? sql<CapitalEntryRow[]>`select * from capital_entries where date <= ${to} order by date desc`
      : sql<CapitalEntryRow[]>`select * from capital_entries order by date desc`);
    return rows.map(toEntry);
  },
  ['admin-capital-entries'],
  { revalidate: 15, tags: ['admin-capital'] },
);

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, 'capital', 'view');
  if (guard instanceof Response) return guard;
  const { searchParams } = new URL(req.url);
  const from = searchParams.get('from'); // ISO yyyy-mm-dd
  const to   = searchParams.get('to');

  // Nama sumber diambil terpisah (tidak ikut cache entri) supaya ganti nama sumber langsung terlihat.
  const [entries, sourceNames] = await Promise.all([getCachedCapitalEntries(from, to), getSourceNameMap(getSql())]);
  return Response.json({
    entries: entries.map(e => ({ ...e, sourceName: e.sourceId ? sourceNames.get(e.sourceId) ?? null : null })),
  });
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, 'capital', 'create');
  if (guard instanceof Response) return guard;
  const data = await req.json() as Record<string, unknown>;
  const amount = parseMoneyAmount(data.amount) ?? 0;
  if (amount <= 0) return Response.json({ error: 'Jumlah harus lebih dari 0.' }, { status: 400 });
  const date = parseDateKey(data.date, true);
  if (!date) return Response.json({ error: 'Tanggal tidak valid (format YYYY-MM-DD).' }, { status: 400 });
  const payload = {
    type: (data.type === 'prive' ? 'prive' : 'modal') as 'modal' | 'prive',
    amount,
    date,
    note: (data.note as string | undefined) ?? '',
    walletId: (data.walletId as string | null | undefined) ?? null,
    // Entri penyeimbang dari tombol "Nolkan Saldo" — murni pembukuan Modal & Prive, bukan
    // pergerakan kas riil, jadi harus dikecualikan dari Jurnal Kas/Saldo Kas (lihat filter
    // is_adjustment di wallets/balances/route.ts & FinanceReportTab.tsx).
    isAdjustment: data.isAdjustment === true,
    // Penyesuaian tidak punya sumber (sourceId diabaikan); selain itu wajib & divalidasi di transaksi.
    sourceId: data.isAdjustment === true ? null : (typeof data.sourceId === 'string' && data.sourceId ? data.sourceId : null),
  };
  const id = randomUUID();
  const sql = getSql();
  const db = getDb();

  let sourceBefore = new Map<string, number>();
  try {
    await sql.begin(async (pgTx) => {
      // Sumber modal: kunci dulu (sebelum kunci dompet), pastikan ada, dan prive tidak melebihi sisanya.
      if (!payload.isAdjustment) {
        await lockSources(pgTx, [payload.sourceId]);
        await requireExistingSource(pgTx, payload.type, payload.sourceId);
        if (payload.type === 'prive') await assertPriveWithinRemaining(pgTx, payload.sourceId!, payload.amount);
        sourceBefore = await snapshotRemainings(pgTx, [payload.sourceId]);
      }
      // Prive (penarikan modal) mengurangi saldo dompet — validasi supaya tidak menembus saldo
      // yang benar-benar ada, sama seperti Transfer Antar Dompet. Modal Masuk tidak perlu validasi
      // (menambah saldo). Dikunci per-dompet (pg_advisory_xact_lock) supaya dua Prive/Pengeluaran
      // yang tiba hampir bersamaan dari dompet yang sama tidak lolos validasi berdasarkan saldo
      // yang sama (TOCTOU) — lihat pola sama di wallet-transfers.
      if (payload.type === 'prive' && payload.walletId) {
        await pgTx`select pg_advisory_xact_lock(hashtext(${payload.walletId}))`;
        const [walletRow] = await pgTx<{ initial_balance: string }[]>`select initial_balance from wallets where id = ${payload.walletId}`;
        const initialBalance = Number(walletRow?.initial_balance) || 0;
        const balance = await computeWalletBalance(db, payload.walletId, initialBalance, undefined, undefined, pgTx);
        if (payload.amount > balance) {
          throw new CapitalValidationError(`Saldo dompet tidak cukup untuk Prive ini (saldo saat ini Rp${Math.round(balance).toLocaleString('id-ID')}).`);
        }
      }
      await pgTx`
        insert into capital_entries (id, type, amount, date, note, wallet_id, source_id, is_adjustment, created_at, updated_at)
        values (${id}, ${payload.type}, ${payload.amount}, ${payload.date}, ${payload.note}, ${payload.walletId}, ${payload.sourceId}, ${payload.isAdjustment}, now(), now())
      `;
      if (!payload.isAdjustment) await assertSourcesNotWorse(pgTx, sourceBefore);
    });
  } catch (err) {
    if (err instanceof CapitalSourceError) return Response.json({ error: err.message }, { status: err.status });
    if (err instanceof CapitalValidationError) return Response.json({ error: err.message }, { status: 400 });
    throw err;
  }

  const typeLabel = payload.type === 'prive' ? 'Modal Keluar' : 'Modal Masuk';
  try {
    await logHistory(db, {
      entity: 'capital',
      entityId: id,
      entityLabel: `${typeLabel} Rp ${(payload.amount ?? 0).toLocaleString('id-ID')}`,
      action: 'create',
      actor: guard,
      after: payload,
    });
  } catch (err) {
    console.error('Failed to write history for capital create', err);
  }
  try {
    await notify(db, {
      type: 'capital_new',
      title: `${typeLabel} baru`,
      message: `${guard.username} mencatat ${typeLabel.toLowerCase()} Rp${(payload.amount ?? 0).toLocaleString('id-ID')}.`,
      link: 'capital',
      entityCollection: 'capitalEntries', entityId: id,
      actor: guard,
    });
  } catch (err) {
    console.error('Failed to write notification for capital create', err);
  }
  revalidateTag('admin-capital', { expire: 0 });
  revalidateTag('admin-analytics', { expire: 0 });
  return Response.json({ id });
}
