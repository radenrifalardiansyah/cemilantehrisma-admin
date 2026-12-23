import { NextRequest } from 'next/server';
import { getDb } from '@/lib/firebase-admin';
import { getSql } from '@/lib/db';
import { withDeadlockRetry } from '@/lib/db-retry';
import { requirePermission } from '@/lib/rbac';
import { logHistory } from '@/lib/history';
import { parseCreateInvoicesInput } from '@/lib/recap-invoices';
import { createRecapInvoicesTx, RecapInvoiceError, type CreatedInvoice } from '@/lib/recap-invoices-pg';

// Tandai rekap belum lunas sebagai Ditagihkan: buat satu invoice per mitra (nomor, tanggal tagih, catatan) dan
// tautkan rekapnya. Dipakai aksi massal (centang) / per baris di Rekap Harian dan dialog Invoice di riwayat lokasi.
// Body: { billedDate: 'yyyy-mm-dd', note?, groups: [{ locationId, invoiceNo?, recapIds, from?, to? }] }.
// Status bayar, saldo dompet, dan laporan tidak berubah.
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, 'consignment', 'edit');
  if (guard instanceof Response) return guard;
  const parsed = parseCreateInvoicesInput(await req.json().catch(() => null));
  if ('error' in parsed) return Response.json({ error: parsed.error }, { status: 400 });

  const sql = getSql();
  let created: CreatedInvoice[];
  try {
    created = await withDeadlockRetry(() => sql.begin(pgTx => createRecapInvoicesTx(pgTx, parsed, guard.username)));
  } catch (err) {
    if (err instanceof RecapInvoiceError) return Response.json({ error: err.message }, { status: err.status });
    console.error('Gagal membuat invoice rekap', err);
    return Response.json({ error: 'Gagal menyimpan invoice, coba lagi.' }, { status: 500 });
  }

  const db = getDb();
  await Promise.allSettled(created.map(inv => logHistory(db, {
    entity: 'consignment', entityCollection: 'consignmentInvoices', entityId: inv.id,
    entityLabel: `${inv.invoiceNo} - ${inv.locationName}`,
    action: 'create', actor: guard,
    after: { invoiceNo: inv.invoiceNo, locationId: inv.locationId, billedDate: parsed.billedDate, note: parsed.note, recapIds: inv.recapIds },
    meta: { transition: 'ditagihkan', recapCount: inv.recapIds.length },
  }).catch(err => console.error('Failed to write history for recap invoice', err))));

  return Response.json({ invoices: created });
}
