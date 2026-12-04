import { NextRequest, NextResponse } from 'next/server';
import { parseMitraPdfPath } from '@/lib/mitra-pdf-link';
import { GET as sendPdf } from '@/app/api/consignment/send/[id]/pdf/route';
import { GET as recapPdf } from '@/app/api/consignment/recap/pdf/route';
import { GET as invoicePdf } from '@/app/api/consignment/invoice/[locationId]/pdf/route';

export const runtime = 'nodejs';

// Tautan PDF mitra ringkas untuk WA (/m/s|r|i/<kode>, lihat mitra-pdf-link.ts). Publik seperti handler aslinya; kode tak valid -> 404.
export async function GET(req: NextRequest, { params }: { params: Promise<{ p: string[] }> }) {
  const { p } = await params;
  let target;
  try { target = parseMitraPdfPath(p); } catch { target = null; }
  if (!target) return new NextResponse('Dokumen tidak ditemukan.', { status: 404 });
  const url = new URL(req.url);
  if (target.kind === 's') return sendPdf(req, { params: Promise.resolve({ id: target.id }) });
  if (target.kind === 'r') {
    const u = new URL('/api/consignment/recap/pdf', url);
    u.searchParams.set('ids', target.ids.join(','));
    return recapPdf(new NextRequest(u, req));
  }
  const u = new URL(`/api/consignment/invoice/${encodeURIComponent(target.id)}/pdf`, url);
  if (target.from) u.searchParams.set('from', target.from);
  if (target.to) u.searchParams.set('to', target.to);
  return invoicePdf(new NextRequest(u, req), { params: Promise.resolve({ locationId: target.id }) });
}
