import { legacyPdfBlocked } from '@/lib/signed-pdf-link';
import { NextRequest, NextResponse } from 'next/server';
import { renderMitraInvoicePdf } from '@/lib/mitra-invoice-server';

// Rute publik (tanpa x-admin-auth) — link invoice ini dikirim ke mitra lewat WhatsApp. Selalu
// dihitung ulang dari data terbaru; hanya di-cache CDN 60 detik (s-maxage) agar tautan yang dibuka berulang tidak
// merender PDF ulang, dan jumlah tagihan tidak basi lebih dari semenit setelah ada rekap baru atau pembayaran.
export const runtime = 'nodejs';


export async function GET(req: NextRequest, { params }: { params: Promise<{ locationId: string }> }) {
  try {
    if (legacyPdfBlocked(req)) return new NextResponse('Tautan tidak valid.', { status: 404 }); // PDF_LEGACY_LINKS=off: hanya lewat /m bertanda tangan
    const { locationId } = await params;
    const dateParam = (k: string) => { const v = req.nextUrl.searchParams.get(k) ?? ''; return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined; };
    const from = dateParam('from');
    const to = dateParam('to');
    return await renderMitraInvoicePdf({ locationId, from, to });
  } catch (err) {
    console.error('[consignment/invoice/pdf]', err);
    return new NextResponse('Gagal membuka invoice.', { status: 500 });
  }
}
