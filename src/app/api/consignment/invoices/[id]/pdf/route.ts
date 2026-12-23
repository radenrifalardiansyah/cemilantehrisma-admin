import { NextRequest, NextResponse } from 'next/server';
import { legacyPdfBlocked } from '@/lib/signed-pdf-link';
import { getSql } from '@/lib/db';
import { wibDateKey } from '@/lib/date';
import { renderMitraInvoicePdf } from '@/lib/mitra-invoice-server';

// PDF invoice tersimpan (rekap berstatus Ditagihkan): hanya rekap di invoice ini yang ditagih, dengan nomor,
// tanggal tagih, dan catatannya. Publik lewat tautan /m/v/... bertanda tangan (dikirim ke mitra via WA);
// dihitung ulang dari data terbaru (pembayaran yang masuk mengurangi sisa tagihan).
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

const dateKey = (d: Date | string | null) => (d == null ? undefined : typeof d === 'string' ? d.slice(0, 10) : wibDateKey(d));

export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    if (legacyPdfBlocked(req)) return new NextResponse('Tautan tidak valid.', { status: 404 });
    const { id } = await ctx.params;
    const sql = getSql();
    const [inv] = await sql<{ id: string; invoice_no: string; location_id: string; billed_date: Date | string; note: string; period_from: Date | string | null; period_to: Date | string | null }[]>`
      select id, invoice_no, location_id, billed_date, note, period_from, period_to from consignment_invoices where id = ${id}
    `;
    if (!inv) return new NextResponse('Invoice tidak ditemukan.', { status: 404 });
    const recaps = await sql<{ id: string }[]>`select id from consignment_recaps where invoice_id = ${id}`;
    return await renderMitraInvoicePdf({
      locationId: inv.location_id, from: dateKey(inv.period_from), to: dateKey(inv.period_to),
      invoice: { no: inv.invoice_no, date: dateKey(inv.billed_date)!, note: inv.note || undefined, recapIds: recaps.map(r => r.id) },
    });
  } catch (err) {
    console.error('[consignment/invoices/pdf]', err);
    return new NextResponse('Gagal membuka invoice.', { status: 500 });
  }
}
