import { NextRequest } from 'next/server';
import { revalidateTag } from 'next/cache';
import { getDb } from '@/lib/firebase-admin';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { guardWalletBalances, WalletBalanceError } from '@/lib/wallet-balance';
import { lockTransferRow, releaseTransferLinks } from '@/lib/closing-settlement';
import { logLinkChanges } from '@/lib/closing-settlement-history';

export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, 'wallets', 'delete');
  if (guard instanceof Response) return guard;
  const { ids } = await req.json() as { ids: string[] };
  if (!Array.isArray(ids) || ids.length === 0)
    return Response.json({ error: 'ids required' }, { status: 400 });

  const sql = getSql();
  // Tautan closing ikut dilepas (FK RESTRICT). Baris transfer dikunci dulu (urut id) supaya tautan yang dibuat
  // bersamaan tidak menyelinap antara pelepasan dan penghapusan.
  // Sama seperti hapus satuan: ditolak bila uang yang sudah terpakai membuat saldo dompet minus (semua batal, tidak sebagian).
  const uniqueIds = [...new Set(ids.map(String))].sort();
  const wallets = await sql<{ from_wallet_id: string; to_wallet_id: string }[]>`select from_wallet_id, to_wallet_id from wallet_transfers where id in ${sql(uniqueIds)}`;
  const walletIds = new Set(wallets.flatMap(w => [w.from_wallet_id, w.to_wallet_id]));
  let released: Awaited<ReturnType<typeof releaseTransferLinks>> = [];
  try {
    await sql.begin(async tx => {
      await guardWalletBalances(tx, [...walletIds], async () => {
        for (const id of uniqueIds) {
          const t = await lockTransferRow(tx, id);
          if (t && !(walletIds.has(t.from_wallet_id) && walletIds.has(t.to_wallet_id))) {
            throw new WalletBalanceError('Transfer baru saja diubah — muat ulang lalu coba lagi.');
          }
        }
        released = await releaseTransferLinks(tx, uniqueIds);
        await tx`delete from wallet_transfers where id in ${tx(uniqueIds)}`;
      });
    });
  } catch (err) {
    if (err instanceof WalletBalanceError) return Response.json({ error: err.message }, { status: 400 });
    throw err;
  }
  const byTransfer = new Map<string, typeof released>();
  for (const r of released) { const a = byTransfer.get(r.transferId); if (a) a.push(r); else byTransfer.set(r.transferId, [r]); }
  for (const [transferId, rows] of byTransfer) {
    await logLinkChanges(getDb(), guard, {
      transferId, transferLabel: '', reason: 'Transfer dihapus',
      diff: { added: [], changed: [], removed: rows.map(r => ({ closingId: r.closingId, amount: r.amount })) },
      periodTo: Object.fromEntries(rows.map(r => [r.closingId, r.periodTo])),
    });
  }
  revalidateTag('admin-wallet-transfers', { expire: 0 });
  return Response.json({ deleted: ids.length });
}
