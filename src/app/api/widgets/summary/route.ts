import { NextRequest } from 'next/server';
import { getSql } from '@/lib/db';
import { hasPermission, requireSession } from '@/lib/rbac';
import { parseAgendaRange } from '@/lib/agenda';
import { getAgenda, getLowStock, getOrdersPending, getSalesSummary, getWalletSummaryCached } from '@/lib/widget-summary';

// Satu endpoint ringan untuk widget berdata di tampilan depan Desktop. Izin DITEGAKKAN DI SINI per section (server tidak memeriksa izin per type saat
// menyimpan widget): section tanpa izin dikembalikan sebagai { forbidden: true } TANPA data (bukan 403 besar), jadi satu widget tak berizin tidak merusak
// yang lain. Tanpa cache server: query agregat kecil, dan klien polling 60 dtk hanya saat widget terlihat.
//   GET /api/widgets/summary?sections=sales,orders,lowstock,wallets
const SECTIONS = ['sales', 'orders', 'lowstock', 'wallets', 'agenda'] as const;
type Section = (typeof SECTIONS)[number];
const FEATURE: Record<Exclude<Section, 'agenda'>, string> = { sales: 'dashboard', orders: 'orders', lowstock: 'products', wallets: 'wallets' };

const bad = (error: string) => Response.json({ error }, { status: 400 });

export async function GET(req: NextRequest) {
  const guard = await requireSession(req);
  if (guard instanceof Response) return guard;
  const user = guard;

  const params = new URL(req.url).searchParams;
  for (const k of params.keys()) if (k !== 'sections' && k !== 'from' && k !== 'to') return bad('Parameter tidak dikenal.');
  const raw = params.getAll('sections');
  if (raw.length !== 1 || raw[0].length > 64) return bad('Parameter sections wajib diisi satu kali.');
  const asked = raw[0].split(',');
  if (asked.length === 0 || asked.length > SECTIONS.length || asked.some(s => !(SECTIONS as readonly string[]).includes(s))) return bad('Section tidak dikenal.');
  const wanted = [...new Set(asked as Section[])];

  // from/to hanya berlaku bersama section agenda (dan wajib untuknya): tanggal ISO nyata, from <= to, rentang maks 62 hari.
  const hasRange = params.has('from') || params.has('to');
  let range: { from: string; to: string } | null = null;
  if (wanted.includes('agenda') || hasRange) {
    if (!wanted.includes('agenda')) return bad('from/to hanya untuk section agenda.');
    if (params.getAll('from').length !== 1 || params.getAll('to').length !== 1) return bad('from dan to wajib diisi satu kali.');
    range = parseAgendaRange(params.get('from'), params.get('to'));
    if (!range) return bad('Rentang tanggal tidak valid (YYYY-MM-DD, from <= to, maks 62 hari).');
  }

  const sql = getSql();
  const out: Partial<Record<Section, unknown>> = {};
  // Berurutan (bukan Promise.all): pola proyek ini lewat PgBouncer (lihat db-seq.ts).
  for (const s of wanted) {
    if (s === 'agenda') {
      // Izin per sumber: piutang = 'consignment' view, hutang = 'materials' view. Tidak punya keduanya -> forbidden tanpa data.
      const canRecv = await hasPermission(user, 'consignment', 'view');
      const canPay = await hasPermission(user, 'materials', 'view');
      if (!canRecv && !canPay) { out[s] = { forbidden: true }; continue; }
      try { out[s] = await getAgenda(sql, { ...range!, receivables: canRecv, payables: canPay }); }
      catch (err) { console.error("Widget summary 'agenda' gagal", err); out[s] = { error: true }; }
      continue;
    }
    if (!(await hasPermission(user, FEATURE[s], 'view'))) { out[s] = { forbidden: true }; continue; }
    try {
      if (s === 'sales') out[s] = await getSalesSummary(sql);
      else if (s === 'orders') out[s] = await getOrdersPending(sql);
      else if (s === 'lowstock') out[s] = await getLowStock(sql, await hasPermission(user, 'materials', 'view'));
      else out[s] = await getWalletSummaryCached(sql);   // izin 'wallets' sudah diperiksa di atas, sebelum cache dibaca
    } catch (err) {
      console.error(`Widget summary '${s}' gagal`, err);
      out[s] = { error: true };
    }
  }
  return Response.json({ sections: out });
}
