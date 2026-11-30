import { NextRequest } from 'next/server';
import { getSql } from '@/lib/db';
import { hasPermission, requireSession } from '@/lib/rbac';
import { getLowStock, getOrdersPending, getSalesSummary, getWalletSummaryCached } from '@/lib/widget-summary';

// Satu endpoint ringan untuk widget berdata di tampilan depan Desktop. Izin DITEGAKKAN DI SINI per section (server tidak memeriksa izin per type saat
// menyimpan widget): section tanpa izin dikembalikan sebagai { forbidden: true } TANPA data (bukan 403 besar), jadi satu widget tak berizin tidak merusak
// yang lain. Tanpa cache server: query agregat kecil, dan klien polling 60 dtk hanya saat widget terlihat.
//   GET /api/widgets/summary?sections=sales,orders,lowstock,wallets
const SECTIONS = ['sales', 'orders', 'lowstock', 'wallets'] as const;
type Section = (typeof SECTIONS)[number];
const FEATURE: Record<Section, string> = { sales: 'dashboard', orders: 'orders', lowstock: 'products', wallets: 'wallets' };

const bad = (error: string) => Response.json({ error }, { status: 400 });

export async function GET(req: NextRequest) {
  const guard = await requireSession(req);
  if (guard instanceof Response) return guard;
  const user = guard;

  const params = new URL(req.url).searchParams;
  for (const k of params.keys()) if (k !== 'sections') return bad('Parameter tidak dikenal.');
  const raw = params.getAll('sections');
  if (raw.length !== 1 || raw[0].length > 64) return bad('Parameter sections wajib diisi satu kali.');
  const asked = raw[0].split(',');
  if (asked.length === 0 || asked.length > SECTIONS.length || asked.some(s => !(SECTIONS as readonly string[]).includes(s))) return bad('Section tidak dikenal.');
  const wanted = [...new Set(asked as Section[])];

  const sql = getSql();
  const out: Partial<Record<Section, unknown>> = {};
  // Berurutan (bukan Promise.all): pola proyek ini lewat PgBouncer (lihat db-seq.ts).
  for (const s of wanted) {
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
