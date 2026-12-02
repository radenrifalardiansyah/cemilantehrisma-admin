import { NextRequest } from 'next/server';
import { revalidateTag } from 'next/cache';
import { getDb } from '@/lib/firebase-admin';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { parseMoneyAmount, parseDateKey } from '@/lib/validate-input';
import { logHistory } from '@/lib/history';
import { computeWalletBalance, guardWalletBalances, WalletBalanceError } from '@/lib/wallet-balance';
import {
  CapitalSourceError, assertSourcesNotWorse, lockSources, requireExistingSource, snapshotRemainings,
} from '@/lib/capital-sources-pg';

type Ctx = { params: Promise<{ id: string }> };

class CapitalValidationError extends Error {}
class CapitalNotFoundError extends Error {}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const guard = await requirePermission(req, 'capital', 'edit');
  if (guard instanceof Response) return guard;
  const { id } = await ctx.params;
  const data = await req.json() as Record<string, unknown>;
  const amount = parseMoneyAmount(data.amount) ?? 0;
  if (amount <= 0) return Response.json({ error: 'Jumlah harus lebih dari 0.' }, { status: 400 });
  const sql = getSql();
  const date = parseDateKey(data.date, false);
  if (!date) return Response.json({ error: 'Tanggal tidak valid (format YYYY-MM-DD).' }, { status: 400 });
  const payload = {
    type: (data.type === 'prive' ? 'prive' : 'modal') as 'modal' | 'prive',
    amount,
    date,
    note: (data.note as string | undefined) ?? '',
    walletId: (data.walletId as string | null | undefined) ?? null,
    sourceId: typeof data.sourceId === 'string' && data.sourceId ? data.sourceId : null as string | null,
  };
  const db = getDb();
  type Before = { type: string; amount: string; date: string; note: string | null; wallet_id: string | null; source_id: string | null; is_adjustment: boolean };
  let before: Before | undefined;
  let sourceBefore = new Map<string, number>();

  try {
    await sql.begin(async (pgTx) => {
      // Urutan kunci: baris entri -> sumber (urut id) -> dompet.
      [before] = await pgTx<Before[]>`select * from capital_entries where id = ${id} for update`;
      if (!before) throw new CapitalNotFoundError('Data tidak ditemukan.');
      const adjustment = before.is_adjustment === true;
      // Entri penyesuaian tidak punya sumber (sourceId diabaikan); selain itu sumber wajib (termasuk entri lama
      // tanpa sumber yang diedit) dan harus ada.
      const oldSourceId = before.source_id ?? null;
      // Penyeimbang bersumber (skrip data lama) mempertahankan sumbernya; penyesuaian murni tetap tanpa sumber.
      if (adjustment) payload.sourceId = oldSourceId;
      if (!adjustment || oldSourceId) {
        await lockSources(pgTx, [oldSourceId, payload.sourceId]);
        await requireExistingSource(pgTx, payload.type, payload.sourceId);
        sourceBefore = await snapshotRemainings(pgTx, [oldSourceId, payload.sourceId]);
      }

      // Sama seperti POST — kunci &amp; validasi saldo hanya untuk Prive (penarikan). Kontribusi lama
      // entri ini sendiri dikeluarkan (excludeCapitalEntryId) supaya edit yang cuma ganti catatan
      // tidak keblokir oleh saldo yang sudah termasuk dirinya sendiri.
      if (payload.type === 'prive' && payload.walletId) {
        await pgTx`select pg_advisory_xact_lock(hashtext(${payload.walletId}))`;
        const [walletRow] = await pgTx<{ initial_balance: string }[]>`select initial_balance from wallets where id = ${payload.walletId}`;
        const initialBalance = Number(walletRow?.initial_balance) || 0;
        const balance = await computeWalletBalance(db, payload.walletId, initialBalance, undefined, undefined, pgTx, id);
        if (payload.amount > balance) {
          throw new CapitalValidationError(`Saldo dompet tidak cukup untuk Prive ini (saldo saat ini Rp${Math.round(balance).toLocaleString('id-ID')}).`);
        }
      }

      await guardWalletBalances(pgTx, [before?.wallet_id, payload.walletId], async () => {
        await pgTx`
          update capital_entries
          set type = ${payload.type}, amount = ${payload.amount}, date = ${payload.date},
              note = ${payload.note}, wallet_id = ${payload.walletId}, source_id = ${payload.sourceId}, updated_at = now()
          where id = ${id}
        `;
        // Sisa sumber lama & baru tidak boleh minus setelah perubahan (mis. modal diperkecil/dipindah/diubah jadi prive).
        if (!adjustment) await assertSourcesNotWorse(pgTx, sourceBefore);
      });
    });
  } catch (err) {
    if (err instanceof CapitalNotFoundError) return Response.json({ error: err.message }, { status: 404 });
    if (err instanceof WalletBalanceError) return Response.json({ error: err.message }, { status: 400 });
    if (err instanceof CapitalSourceError) return Response.json({ error: err.message }, { status: err.status });
    if (err instanceof CapitalValidationError) return Response.json({ error: err.message }, { status: 400 });
    throw err;
  }

  try {
    const typeLabel = payload.type === 'prive' ? 'Modal Keluar' : 'Modal Masuk';
    await logHistory(db, {
      entity: 'capital',
      entityId: id,
      entityLabel: `${typeLabel} Rp ${Number(payload.amount ?? 0).toLocaleString('id-ID')}`,
      action: 'update',
      actor: guard,
      before: before ? { type: before.type, amount: Number(before.amount), date: before.date, note: before.note, walletId: before.wallet_id, sourceId: before.source_id ?? null } : null,
      after: payload,
    });
  } catch (err) {
    console.error('Failed to write history for capital update', err);
  }
  revalidateTag('admin-capital', { expire: 0 });
  revalidateTag('admin-analytics', { expire: 0 });
  return Response.json({ ok: true });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const guard = await requirePermission(req, 'capital', 'delete');
  if (guard instanceof Response) return guard;
  const { id } = await ctx.params;
  const sql = getSql();
  let before: Record<string, unknown> | undefined;
  try {
    await sql.begin(async pgTx => {
      // Baris dikunci dulu (supaya sumbernya tidak berubah dari bawah kita), lalu sumber, lalu dompet.
      [before] = await pgTx`select * from capital_entries where id = ${id} for update`;
      if (!before) throw new CapitalNotFoundError('Data tidak ditemukan.');
      const sourceId = (before.source_id as string | null | undefined) ?? null;
      await lockSources(pgTx, [sourceId]);
      const sourceBefore = await snapshotRemainings(pgTx, [sourceId]);
      await guardWalletBalances(pgTx, [before.wallet_id as string | null], async () => {
        await pgTx`delete from capital_entries where id = ${id}`;
        // Menghapus modal bisa membuat sisa sumber minus (prive terkait masih ada).
        await assertSourcesNotWorse(pgTx, sourceBefore);
      });
    });
  } catch (err) {
    if (err instanceof CapitalNotFoundError) return Response.json({ error: err.message }, { status: 404 });
    if (err instanceof CapitalSourceError) return Response.json({ error: err.message }, { status: err.status });
    if (err instanceof WalletBalanceError) return Response.json({ error: err.message }, { status: 400 });
    throw err;
  }
  try {
    const db = getDb();
    const typeLabel = before?.type === 'prive' ? 'Modal Keluar' : 'Modal Masuk';
    await logHistory(db, {
      entity: 'capital',
      entityId: id,
      entityLabel: `${typeLabel} Rp ${Number(before?.amount ?? 0).toLocaleString('id-ID')}`,
      action: 'delete',
      actor: guard,
      before: before ? { type: before.type, amount: Number(before.amount), date: before.date, note: before.note, walletId: before.wallet_id, sourceId: before.source_id ?? null } : null,
    });
  } catch (err) {
    console.error('Failed to write history for capital delete', err);
  }
  revalidateTag('admin-capital', { expire: 0 });
  revalidateTag('admin-analytics', { expire: 0 });
  return Response.json({ ok: true });
}
