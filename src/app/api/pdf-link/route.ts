import { NextRequest } from 'next/server';
import { requirePermission } from '@/lib/rbac';
import { mitraPdfPath, type MitraPdfTarget } from '@/lib/mitra-pdf-link';
import { signPdfTarget } from '@/lib/signed-pdf-link';

// Membuat tautan PDF publik bertanda tangan (/m/<jenis>/<kode>/<tt>) untuk pesan WA. Hanya pengguna dengan izin lihat fitur terkait.
// Body: { kind: 's'|'o'|'p'|'v'|'u'|'b'|'n', id } | { kind: 'r', ids: string[] } | { kind: 'i', id, from?, to? }.
const FEATURE: Record<MitraPdfTarget['kind'], string> = { s: 'consignment', r: 'consignment', i: 'consignment', v: 'consignment', u: 'consignment', b: 'consignment', n: 'consignment', o: 'orders', p: 'materials' };
const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null) as { kind?: string; id?: unknown; ids?: unknown; from?: unknown; to?: unknown } | null;
  const kind = b?.kind as MitraPdfTarget['kind'] | undefined;
  if (!b || !kind || !(kind in FEATURE)) return Response.json({ error: 'Jenis tautan tidak valid.' }, { status: 400 });
  const guard = await requirePermission(req, FEATURE[kind], 'view');
  if (guard instanceof Response) return guard;

  let target: MitraPdfTarget;
  if (kind === 'r') {
    const ids = Array.isArray(b.ids) ? b.ids.filter((x): x is string => typeof x === 'string' && ID_RE.test(x)) : [];
    if (ids.length === 0 || ids.length > 200 || ids.length !== (b.ids as unknown[]).length) return Response.json({ error: 'ID rekap tidak valid.' }, { status: 400 });
    target = { kind, ids: [...new Set(ids)] };
  } else {
    if (typeof b.id !== 'string' || !ID_RE.test(b.id)) return Response.json({ error: 'ID tidak valid.' }, { status: 400 });
    if (kind === 'i') {
      const from = typeof b.from === 'string' && DATE_RE.test(b.from) ? b.from : '';
      const to = typeof b.to === 'string' && DATE_RE.test(b.to) ? b.to : '';
      target = { kind, id: b.id, from, to };
    } else target = { kind, id: b.id };
  }
  const sig = signPdfTarget(target);
  if (!sig) return Response.json({ error: 'JWT_SECRET belum dikonfigurasi di server.' }, { status: 500 });
  return Response.json({ path: `${mitraPdfPath(target)}/${sig}` });
}
