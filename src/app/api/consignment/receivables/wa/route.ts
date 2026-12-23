import { NextRequest } from 'next/server';
import { requirePermission } from '@/lib/rbac';
import { buildReceivablesWaPayload } from '@/lib/mitra-invoice-server';

const MAX_MITRA = 100;

// Pesan WA tagihan Piutang Mitra: body { locationIds } → { messages: [{ locationId, locationName, phone, text }], summary, skipped }.
// Hanya rekap Ditagihkan yang ditagih (belum ditagih disebut terpisah); produk dijumlah per nama; link PDF bertanda
// tangan (/m/b) ikut di pesan. Hanya baca (consignment.view).
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, 'consignment', 'view');
  if (guard instanceof Response) return guard;
  const b = await req.json().catch(() => null) as { locationIds?: unknown } | null;
  const ids = Array.isArray(b?.locationIds) ? [...new Set(b.locationIds.filter((x): x is string => typeof x === 'string' && x.length > 0))] : [];
  if (ids.length === 0) return Response.json({ error: 'Pilih minimal satu mitra.' }, { status: 400 });
  if (ids.length > MAX_MITRA) return Response.json({ error: `Maksimal ${MAX_MITRA} mitra per kirim.` }, { status: 400 });
  try {
    const payload = await buildReceivablesWaPayload(ids, new URL(req.url).origin);
    if (payload.messages.length === 0) return Response.json({ error: 'Belum ada rekap Ditagihkan untuk mitra terpilih — tandai dulu di Rekap Harian.' }, { status: 404 });
    if (!payload.signed) return Response.json({ error: 'JWT_SECRET belum dikonfigurasi — link PDF tidak bisa dibuat.' }, { status: 500 });
    return Response.json(payload);
  } catch (err) {
    console.error('[receivables/wa]', err);
    return Response.json({ error: 'Gagal menyusun pesan WA.' }, { status: 500 });
  }
}
