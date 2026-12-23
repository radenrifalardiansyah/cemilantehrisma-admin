import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/rbac';
import { renderOutstandingInvoicesPdf } from '@/lib/mitra-invoice-server';

export const runtime = 'nodejs';
// Banyak mitra sekaligus = banyak halaman; beri ruang di atas default.
export const maxDuration = 60;

const MAX_MITRA = 100;

// PDF "semua sisa piutang" Piutang Mitra: satu file untuk satu atau beberapa mitra (?locationIds=a,b,c), tiap mitra
// halaman baru. Hanya pengguna Mitra (consignment.view); tidak di-cache (data piutang selalu terkini).
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, 'consignment', 'view');
  if (guard instanceof Response) return guard;
  const ids = (new URL(req.url).searchParams.get('locationIds') ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (ids.length === 0) return Response.json({ error: 'Pilih minimal satu mitra.' }, { status: 400 });
  if (ids.length > MAX_MITRA) return Response.json({ error: `Maksimal ${MAX_MITRA} mitra per cetak.` }, { status: 400 });
  try {
    return await renderOutstandingInvoicesPdf(ids, 'private');
  } catch (err) {
    console.error('[receivables/pdf]', err);
    return new NextResponse('Gagal membuat PDF tagihan.', { status: 500 });
  }
}
