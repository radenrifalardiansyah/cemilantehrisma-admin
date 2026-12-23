import { NextRequest } from 'next/server';
import { getDb } from '@/lib/firebase-admin';
import { getSql } from '@/lib/db';
import { withDeadlockRetry } from '@/lib/db-retry';
import { requirePermission } from '@/lib/rbac';
import { logHistory } from '@/lib/history';
import { INVOICE_MAX_RECAPS } from '@/lib/recap-invoices';
import { unbillRecapsTx, type UnbillResult } from '@/lib/recap-invoices-pg';

// Batal Ditagihkan: lepas rekap (belum lunas) dari invoice-nya; invoice kosong ikut dihapus.
// Body: { recapIds: string[] }. Rekap lunas dilewati (invoice-nya tetap sebagai riwayat).
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, 'consignment', 'edit');
  if (guard instanceof Response) return guard;
  const b = await req.json().catch(() => null) as { recapIds?: unknown } | null;
  const recapIds = Array.isArray(b?.recapIds) ? b.recapIds.filter((x): x is string => typeof x === 'string' && x.length > 0) : [];
  if (recapIds.length === 0) return Response.json({ error: 'Pilih rekap yang akan dibatalkan tagihannya.' }, { status: 400 });
  if (recapIds.length > INVOICE_MAX_RECAPS) return Response.json({ error: `Maksimal ${INVOICE_MAX_RECAPS} rekap per proses.` }, { status: 400 });

  const sql = getSql();
  let result: UnbillResult;
  try {
    result = await withDeadlockRetry(() => sql.begin(pgTx => unbillRecapsTx(pgTx, recapIds)));
  } catch (err) {
    console.error('Gagal membatalkan tagihan rekap', err);
    return Response.json({ error: 'Gagal membatalkan tagihan, coba lagi.' }, { status: 500 });
  }

  if (result.unbilled.length > 0) {
    await logHistory(getDb(), {
      entity: 'consignment', entityCollection: 'consignmentInvoices', entityId: result.unbilled[0],
      entityLabel: `Batal ditagihkan - ${result.unbilled.length} rekap`,
      action: 'update', actor: guard,
      after: { recapIds: result.unbilled, deletedInvoices: result.deletedInvoices },
      meta: { transition: 'batal-ditagihkan' },
    }).catch(err => console.error('Failed to write history for recap unbill', err));
  }
  return Response.json({ unbilled: result.unbilled.length, skippedPaid: result.skippedPaid, deletedInvoices: result.deletedInvoices.length });
}
