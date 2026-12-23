import { NextRequest, NextResponse } from 'next/server';
import { parseMitraPdfPath } from '@/lib/mitra-pdf-link';
import { markInternalPdfRequest, verifyPdfTarget } from '@/lib/signed-pdf-link';
import { GET as sendPdf } from '@/app/api/consignment/send/[id]/pdf/route';
import { GET as recapPdf } from '@/app/api/consignment/recap/pdf/route';
import { GET as invoicePdf } from '@/app/api/consignment/invoice/[locationId]/pdf/route';
import { GET as orderPdf } from '@/app/api/orders/[id]/pdf/route';
import { GET as materialPdf } from '@/app/api/material-purchases/[id]/pdf/route';
import { GET as savedInvoicePdf } from '@/app/api/consignment/invoices/[id]/pdf/route';
import { renderOutstandingInvoicesPdf } from '@/lib/mitra-invoice-server';

export const runtime = 'nodejs';

// Tautan PDF publik ringkas untuk WA: /m/<jenis>/<kode>/<tanda tangan> (lihat mitra-pdf-link.ts + signed-pdf-link.ts).
// Tanda tangan HMAC diverifikasi SEBELUM menyentuh database; kode/tanda tangan salah -> 404 seragam.
const notFound = () => new NextResponse('Dokumen tidak ditemukan.', { status: 404 });

export async function GET(req: NextRequest, { params }: { params: Promise<{ p: string[] }> }) {
  const { p } = await params;
  let parsed;
  try { parsed = parseMitraPdfPath(p); } catch { parsed = null; }
  if (!parsed || !verifyPdfTarget(parsed.target, parsed.sig)) return notFound();
  const t = parsed.target;
  const url = new URL(req.url);
  const idCtx = (id: string) => ({ params: Promise.resolve({ id }) });
  if (t.kind === 's') return sendPdf(markInternalPdfRequest(req) as NextRequest, idCtx(t.id));
  if (t.kind === 'o') return orderPdf(markInternalPdfRequest(req) as NextRequest, idCtx(t.id));
  if (t.kind === 'p') return materialPdf(markInternalPdfRequest(req) as NextRequest, idCtx(t.id));
  if (t.kind === 'v') return savedInvoicePdf(markInternalPdfRequest(req) as NextRequest, idCtx(t.id));
  if (t.kind === 'u' || t.kind === 'b' || t.kind === 'n') {
    try { return await renderOutstandingInvoicesPdf([t.id], 'public', { scope: t.kind === 'b' ? 'billed' : t.kind === 'n' ? 'unbilled' : undefined }); }
    catch (err) { console.error('[m/u] tagihan piutang', err); return new NextResponse('Gagal membuka tagihan.', { status: 500 }); }
  }
  if (t.kind === 'r') {
    const u = new URL('/api/consignment/recap/pdf', url);
    u.searchParams.set('ids', t.ids.join(','));
    return recapPdf(markInternalPdfRequest(new NextRequest(u, req)) as NextRequest);
  }
  if (t.kind !== 'i') return notFound();
  const u = new URL(`/api/consignment/invoice/${encodeURIComponent(t.id)}/pdf`, url);
  if (t.from) u.searchParams.set('from', t.from);
  if (t.to) u.searchParams.set('to', t.to);
  return invoicePdf(markInternalPdfRequest(new NextRequest(u, req)) as NextRequest, { params: Promise.resolve({ locationId: t.id }) });
}
