import { randomUUID } from 'crypto';
import type postgres from 'postgres';
import { defaultInvoiceNo, uniqueInvoiceNo, type CreateInvoicesInput } from '@/lib/recap-invoices';

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- sama seperti stock-pg.ts
type PgTx = postgres.ISql<{}>;

// Kesalahan yang ditujukan ke pengguna (pesan siap tampil + status HTTP).
export class RecapInvoiceError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export interface CreatedInvoice { id: string; invoiceNo: string; locationId: string; locationName: string; recapIds: string[] }

interface LockedRecap { id: string; location_id: string; location_name: string | null; payment_status: string; invoice_id: string | null }

// Buat invoice (satu per mitra) dan tandai rekapnya Ditagihkan. WAJIB di dalam sql.begin milik pemanggil.
// Rekap dikunci (urut id) supaya dua proses bersamaan tidak menagihkan rekap yang sama ke dua invoice.
export async function createRecapInvoicesTx(pgTx: PgTx, input: CreateInvoicesInput, actor: string): Promise<CreatedInvoice[]> {
  const allIds = input.groups.flatMap(g => g.recapIds).sort();
  const rows = await pgTx<LockedRecap[]>`
    select id, location_id, location_name, payment_status, invoice_id from consignment_recaps where id in ${pgTx(allIds)} order by id for update
  `;
  const byId = new Map(rows.map(r => [r.id, r]));
  const missing = allIds.filter(id => !byId.has(id));
  if (missing.length > 0) throw new RecapInvoiceError(`${missing.length} rekap tidak ditemukan — muat ulang lalu coba lagi.`, 404);

  const billedInvoiceIds = [...new Set(rows.map(r => r.invoice_id).filter((x): x is string => !!x))];
  const billedNo = new Map<string, string>();
  if (billedInvoiceIds.length > 0) {
    const inv = await pgTx<{ id: string; invoice_no: string }[]>`select id, invoice_no from consignment_invoices where id in ${pgTx(billedInvoiceIds)}`;
    inv.forEach(i => billedNo.set(i.id, i.invoice_no));
  }

  const locationIds = [...new Set(input.groups.map(g => g.locationId))];
  const locs = await pgTx<{ id: string; name: string; code: string | null }[]>`select id, name, code from consignment_locations where id in ${pgTx(locationIds)}`;
  const locById = new Map(locs.map(l => [l.id, l]));

  const created: CreatedInvoice[] = [];
  for (const g of input.groups) {
    const loc = locById.get(g.locationId);
    if (!loc) throw new RecapInvoiceError('Mitra tidak ditemukan.', 404);
    const recaps = g.recapIds.map(id => byId.get(id)!);
    const wrongLoc = recaps.filter(r => r.location_id !== g.locationId);
    if (wrongLoc.length > 0) throw new RecapInvoiceError(`Ada rekap yang bukan milik ${loc.name}.`);
    const paid = recaps.filter(r => r.payment_status !== 'belum_lunas');
    if (paid.length > 0) throw new RecapInvoiceError(`${paid.length} rekap ${loc.name} sudah lunas — hanya rekap belum lunas yang bisa ditagihkan.`, 409);
    const already = recaps.filter(r => r.invoice_id);
    if (already.length > 0) {
      const nos = [...new Set(already.map(r => billedNo.get(r.invoice_id!) ?? '?'))].join(', ');
      throw new RecapInvoiceError(`${already.length} rekap ${loc.name} sudah ditagihkan (${nos}). Batalkan dulu bila ingin memindahkannya.`, 409);
    }

    // Nomor: diisi pengguna → harus unik; kosong → otomatis INV-KODE-TANGGAL (+ -2, -3 bila bentrok).
    let invoiceNo = g.invoiceNo;
    if (invoiceNo) {
      const [dup] = await pgTx<{ id: string }[]>`select id from consignment_invoices where lower(invoice_no) = lower(${invoiceNo}) limit 1`;
      if (dup) throw new RecapInvoiceError(`Nomor invoice "${invoiceNo}" sudah dipakai.`, 409);
    } else {
      const base = defaultInvoiceNo(loc, input.billedDate);
      const taken = await pgTx<{ n: string }[]>`select lower(invoice_no) as n from consignment_invoices where lower(invoice_no) like ${`${base.toLowerCase()}%`}`;
      invoiceNo = uniqueInvoiceNo(base, new Set([...taken.map(t => t.n), ...created.map(c => c.invoiceNo.toLowerCase())]));
    }

    const id = randomUUID();
    await pgTx`
      insert into consignment_invoices (id, invoice_no, location_id, location_name, billed_date, note, period_from, period_to, created_by, created_at)
      values (${id}, ${invoiceNo}, ${loc.id}, ${loc.name}, ${input.billedDate}, ${input.note}, ${g.from ?? null}, ${g.to ?? null}, ${actor}, now())
    `;
    await pgTx`update consignment_recaps set invoice_id = ${id}, updated_at = now() where id in ${pgTx(g.recapIds)}`;
    created.push({ id, invoiceNo, locationId: loc.id, locationName: loc.name, recapIds: g.recapIds });
  }
  return created;
}

export interface UnbillResult { unbilled: string[]; skippedPaid: number; deletedInvoices: string[] }

// Batal Ditagihkan: lepas rekap dari invoice-nya. Rekap yang sudah lunas dibiarkan (invoice-nya jadi riwayat).
// Invoice yang tidak punya rekap lagi ikut dihapus. WAJIB di dalam sql.begin milik pemanggil.
export async function unbillRecapsTx(pgTx: PgTx, recapIds: string[]): Promise<UnbillResult> {
  const ids = [...new Set(recapIds)].sort();
  if (ids.length === 0) return { unbilled: [], skippedPaid: 0, deletedInvoices: [] };
  const rows = await pgTx<{ id: string; payment_status: string; invoice_id: string | null }[]>`
    select id, payment_status, invoice_id from consignment_recaps where id in ${pgTx(ids)} order by id for update
  `;
  const billed = rows.filter(r => r.invoice_id);
  const target = billed.filter(r => r.payment_status === 'belum_lunas');
  const skippedPaid = billed.length - target.length;
  if (target.length === 0) return { unbilled: [], skippedPaid, deletedInvoices: [] };
  const invoiceIds = [...new Set(target.map(r => r.invoice_id!))].sort();
  await pgTx`select id from consignment_invoices where id in ${pgTx(invoiceIds)} order by id for update`;
  await pgTx`update consignment_recaps set invoice_id = null, updated_at = now() where id in ${pgTx(target.map(r => r.id))}`;
  const deleted = await pgTx<{ id: string }[]>`
    delete from consignment_invoices i where i.id in ${pgTx(invoiceIds)}
      and not exists (select 1 from consignment_recaps r where r.invoice_id = i.id)
    returning i.id
  `;
  return { unbilled: target.map(r => r.id), skippedPaid, deletedInvoices: deleted.map(d => d.id) };
}
