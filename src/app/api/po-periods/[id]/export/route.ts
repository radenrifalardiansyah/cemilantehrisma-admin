import { NextRequest } from 'next/server';
import ExcelJS from 'exceljs';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { getPeriod, loadParticipants, loadRecap } from '@/lib/po-periods-pg';

type Ctx = { params: Promise<{ id: string }> };

// Waktu WIB 'YYYY-MM-DD HH:mm' (Asia/Jakarta). exceljs menulis string sebagai shared string (teks), bukan
// rumus, jadi nilai teks (nama berawalan =, telepon berawalan +) disimpan apa adanya tanpa awalan apostrof.
const wibFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function toWib(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const p = Object.fromEntries(wibFmt.formatToParts(d).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

export async function GET(req: NextRequest, ctx: Ctx) {
  const guard = await requirePermission(req, 'po-periods', 'view');
  if (guard instanceof Response) return guard;
  const { id } = await ctx.params;
  const sql = getSql();
  const period = await getPeriod(sql, id);
  if (!period) return Response.json({ error: 'Periode tidak ditemukan.' }, { status: 404 });
  const [orders, { recap, totals }] = await Promise.all([loadParticipants(sql, id, false), loadRecap(sql, id)]);

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Peserta');
  ws.columns = [
    { header: 'No', key: 'no', width: 5 }, { header: 'Invoice', key: 'inv', width: 20 },
    { header: 'Pelanggan', key: 'name', width: 24 }, { header: 'Telepon', key: 'phone', width: 16 },
    { header: 'Sumber', key: 'src', width: 10 }, { header: 'Pesanan', key: 'items', width: 48 },
    { header: 'Total', key: 'total', width: 14 }, { header: 'Status', key: 'status', width: 12 },
    { header: 'Pembayaran', key: 'pay', width: 14 }, { header: 'Pemenuhan', key: 'ful', width: 14 },
    { header: 'Dibuat', key: 'at', width: 20 },
  ];
  orders.forEach((o, i) => ws.addRow({
    no: i + 1, inv: o.invoiceNo, name: o.customerName, phone: o.customerPhone ?? '', src: o.source,
    items: o.items.map(it => `${it.name ?? ''}${it.weight ? ` ${it.weight}` : ''} x${it.qty}`).join('; '),
    total: o.total, status: o.status, pay: o.paymentStatus, ful: o.fulfillmentStatus ?? '', at: toWib(o.createdAt),
  }));
  ws.getRow(1).font = { bold: true };
  ws.getColumn('total').numFmt = '#,##0';

  const wr = wb.addWorksheet('Rekap');
  wr.columns = [
    { header: 'Produk', key: 'p', width: 32 }, { header: 'Kuota', key: 'q', width: 10 }, { header: 'Terpesan', key: 'o', width: 10 },
    { header: 'Sisa', key: 'r', width: 10 }, { header: 'Belum selesai', key: 'u', width: 14 },
    { header: 'Stok gudang', key: 's', width: 12 }, { header: 'Kekurangan', key: 'k', width: 12 },
  ];
  recap.forEach(r => wr.addRow({ p: r.productName, q: r.quota, o: r.ordered, r: r.remaining, u: r.pending, s: r.warehouseStock, k: r.shortage }));
  wr.addRow({ p: 'TOTAL', q: totals.quota, o: totals.ordered, r: totals.remaining, u: totals.pending, s: '', k: totals.shortage });
  wr.getRow(1).font = { bold: true };
  wr.getRow(wr.rowCount).font = { bold: true };

  const buf = await wb.xlsx.writeBuffer();
  const fileName = `PO-${period.name.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'periode'}.xlsx`;
  return new Response(buf as ArrayBuffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'Cache-Control': 'no-store',
    },
  });
}
