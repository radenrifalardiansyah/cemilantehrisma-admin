import { NextRequest } from 'next/server';
import { requirePermission } from '@/lib/rbac';
import { buildReceivablesWaPayload } from '@/lib/mitra-invoice-server';

const MAX_MITRA = 100;

// Pesan WA tagihan Piutang Mitra: body { locationIds } → { messages: [{ locationId, locationName, phone, text }], summary, skipped }.
// Body juga { scope: 'billed' | 'unbilled' }: WA tagihan (rekap Ditagihkan, link /m/b) atau WA terpisah rekap belum
// ditagih (link /m/n). Produk dijumlah per nama. Hanya baca (consignment.view).
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, 'consignment', 'view');
  if (guard instanceof Response) return guard;
  const b = await req.json().catch(() => null) as { locationIds?: unknown; scope?: unknown } | null;
  // 'billed' (bawaan) = WA tagihan rekap Ditagihkan; 'unbilled' = WA terpisah untuk rekap belum ditagih.
  const scope = b?.scope === 'unbilled' ? 'unbilled' : 'billed';
  const ids = Array.isArray(b?.locationIds) ? [...new Set(b.locationIds.filter((x): x is string => typeof x === 'string' && x.length > 0))] : [];
  if (ids.length === 0) return Response.json({ error: 'Pilih minimal satu mitra.' }, { status: 400 });
  if (ids.length > MAX_MITRA) return Response.json({ error: `Maksimal ${MAX_MITRA} mitra per kirim.` }, { status: 400 });
  try {
    const payload = await buildReceivablesWaPayload(ids, new URL(req.url).origin, scope);
    if (payload.messages.length === 0) {
      return Response.json({ error: scope === 'billed' ? 'Belum ada rekap Ditagihkan untuk mitra terpilih — tandai dulu di Rekap Harian.' : 'Tidak ada rekap belum ditagih untuk mitra terpilih.' }, { status: 404 });
    }
    if (!payload.signed) return Response.json({ error: 'JWT_SECRET belum dikonfigurasi — link PDF tidak bisa dibuat.' }, { status: 500 });
    return Response.json(payload);
  } catch (err) {
    console.error('[receivables/wa]', err);
    return Response.json({ error: 'Gagal menyusun pesan WA.' }, { status: 500 });
  }
}
