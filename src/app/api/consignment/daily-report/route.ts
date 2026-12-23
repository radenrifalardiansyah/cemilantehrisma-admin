import { NextRequest } from 'next/server';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { wibDayStart, wibDayEnd } from '@/lib/date';
import { SHIPMENT_APPROVED } from '@/lib/shipment-status';
import { rowToShipment, type ShipmentRow } from '@/lib/shipments-pg';
import { rowToRecap, type RecapRow } from '@/lib/recaps-pg';
import { TRANSFER_APPROVED } from '@/lib/consignment-transfer-status';
import { rowToTransfer, type ConsignmentTransferRow } from '@/lib/consignment-transfers-pg';
import { buildMitraDailyReport, type DailyReportRecap } from '@/lib/mitra-daily-report';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

interface LocationRow { id: string; name: string; code: string | null; contact_name: string | null; contact_phone: string | null; is_active: boolean | null }
interface StockRow { location_id: string; product_id: string; product_name: string; stock_qty: string | number; harga_titip: string | number | null }

// Laporan Harian Mitra: per mitra, per hari, per produk — kirim, transfer masuk/keluar, jual, retur, reject, stok akhir.
// Dihitung di server dalam satu kali jalan (bukan N+1 per mitra). Stok akhir hari D dihitung mundur dari
// stok saat ini, jadi cukup membaca kirim/rekap sejak awal rentang (`from`) — yang lebih lama tidak
// memengaruhi stok akhir hari mana pun di dalam rentang. Izin sendiri ('mitra-report'), terpisah dari Mitra.
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, 'mitra-report', 'view');
  if (guard instanceof Response) return guard;
  const { searchParams } = new URL(req.url);
  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  if (!ISO_DATE.test(from) || !ISO_DATE.test(to) || from > to) {
    return Response.json({ error: 'Rentang tanggal tidak valid.' }, { status: 400 });
  }

  const sql = getSql();
  const since = wibDayStart(from).toDate();
  const until = wibDayEnd(to).toDate();
  const [locRows, stockRows, shipRows, recapRows, transferRows, payRows, walletRows] = await Promise.all([
    sql<LocationRow[]>`select id, name, code, contact_name, contact_phone, is_active from consignment_locations order by name asc`,
    sql<StockRow[]>`select location_id, product_id, product_name, stock_qty, harga_titip from consignment_stock`,
    sql<ShipmentRow[]>`select * from consignment_shipments where created_at >= ${since} and status = ${SHIPMENT_APPROVED}`,
    sql<RecapRow[]>`select * from consignment_recaps where created_at >= ${since}`,
    // Transfer antar mitra approved sejak awal rentang (tanggal dokumen) — mengikuti hitung mundur stok akhir hari.
    sql<ConsignmentTransferRow[]>`select * from consignment_transfers where doc_date >= ${since} and status = ${TRANSFER_APPROVED}`,
    // Status pembayaran rekap yang dibuat pada periode (keterangan di pesan WA ringkasan mitra).
    sql<{ location_id: string; payment_status: string; total_revenue: string; paid: string }[]>`
      select r.location_id, r.payment_status, r.total_revenue,
             coalesce((select sum(p.amount) from consignment_recap_payments p where p.recap_id = r.id and not p.voided), 0) as paid
      from consignment_recaps r where r.created_at >= ${since} and r.created_at <= ${until}`,
    // Nama dompet untuk rincian biaya tambahan Kirim Stok.
    sql<{ id: string; name: string }[]>`select id, name from wallets`,
  ]);
  const walletName = new Map(walletRows.map(w => [w.id, w.name]));
  const payByLocation = new Map<string, { lunasCount: number; lunasTotal: number; belumCount: number; belumTotal: number; belumPaid: number }>();
  for (const r of payRows) {
    const e = payByLocation.get(r.location_id) ?? { lunasCount: 0, lunasTotal: 0, belumCount: 0, belumTotal: 0, belumPaid: 0 };
    const total = Number(r.total_revenue) || 0;
    if (r.payment_status === 'lunas') { e.lunasCount++; e.lunasTotal += total; }
    else { e.belumCount++; e.belumTotal += total; e.belumPaid += Math.min(total, Number(r.paid) || 0); }
    payByLocation.set(r.location_id, e);
  }

  const stockByLocation: Record<string, { productId: string; productName: string; stockQty: number; hargaTitip: number }[]> = {};
  for (const r of stockRows) {
    (stockByLocation[r.location_id] ??= []).push({ productId: r.product_id, productName: r.product_name, stockQty: Number(r.stock_qty), hargaTitip: Number(r.harga_titip) || 0 });
  }

  const sections = buildMitraDailyReport({
    locations: locRows.map(l => ({ id: l.id, name: l.name })),
    stockByLocation,
    shipments: shipRows.map(rowToShipment),
    recaps: recapRows.map(rowToRecap) as unknown as DailyReportRecap[], // items = jsonb RecapItem[]
    transfers: transferRows.map(rowToTransfer),
    from, to,
  });

  const meta = new Map(locRows.map(l => [l.id, l]));
  return Response.json({
    from, to,
    sections: sections.map(s => {
      const m = meta.get(s.locationId)!;
      return {
        ...s,
        extraCosts: s.extraCosts && { ...s.extraCosts, entries: s.extraCosts.entries.map(e => ({ ...e, walletName: walletName.get(e.walletId) ?? '' })) },
        code: m.code ?? '', contactName: m.contact_name ?? '', contactPhone: m.contact_phone ?? '',
        isActive: m.is_active !== false,
        payment: payByLocation.get(s.locationId) ?? { lunasCount: 0, lunasTotal: 0, belumCount: 0, belumTotal: 0, belumPaid: 0 },
      };
    }),
  });
}
