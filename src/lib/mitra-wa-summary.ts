import { formatRp } from '@/lib/format';
import type { MitraDailyReportSection } from '@/lib/mitra-daily-report';

// Pesan WA ringkasan penjualan banyak mitra (Laporan Harian Mitra), tanpa nomor tujuan: pengirim memilih kontak sendiri di WhatsApp.
// Status pembayaran = rekap yang dibuat pada periode laporan (lunas / belum / sebagian), hanya sebagai keterangan.

export interface MitraPaymentSummary {
  lunasCount: number; lunasTotal: number;     // rekap lunas
  belumCount: number; belumTotal: number;     // rekap belum lunas / sebagian: nilai penuh
  belumPaid: number;                          // sudah dibayar dari rekap belum lunas (cicilan)
}
export type SummarySection = Pick<MitraDailyReportSection, 'locationName' | 'products' | 'totals'> & { payment?: MitraPaymentSummary };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const dm = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
export function periodShort(from: string, to: string): string {
  if (from === to) return `${dm(from)} ${from.slice(0, 4)}`;
  if (from.slice(0, 4) === to.slice(0, 4)) return `${dm(from)} – ${dm(to)} ${to.slice(0, 4)}`;
  return `${dm(from)} ${from.slice(0, 4)} – ${dm(to)} ${to.slice(0, 4)}`;
}

export function paymentNote(p: MitraPaymentSummary | undefined): string {
  if (!p || (p.lunasCount === 0 && p.belumCount === 0)) return '';
  const sisa = p.belumTotal - p.belumPaid;
  if (p.belumCount === 0) return `Status : Lunas (${p.lunasCount} rekap)`;
  const parts: string[] = [];
  if (p.lunasCount > 0) parts.push(`Lunas ${formatRp(p.lunasTotal)} (${p.lunasCount} rekap)`);
  parts.push(`*Belum lunas ${formatRp(sisa)}* (${p.belumCount} rekap)`);
  if (p.belumPaid > 0) parts.push(`sudah dicicil ${formatRp(p.belumPaid)}`);
  return `Status : ${parts.join(' · ')}`;
}

export function buildMitraWaSummary(opts: { storeName: string; from: string; to: string; sections: SummarySection[]; generatedAt: string }): string {
  const SEP = '─────────────────────';
  const sorted = [...opts.sections].sort((a, b) => a.locationName.localeCompare(b.locationName, 'id', { numeric: true, sensitivity: 'base' }));
  const withSales = sorted.filter(s => s.totals.jual > 0);
  const blocks = withSales.map((s, i) => {
    const lines = s.products.filter(p => p.jual > 0).map(p => `• ${p.productName}   ${p.jual} pcs · ${formatRp(p.nilaiJual)}`);
    const note = paymentNote(s.payment);
    return [`*${i + 1}. ${s.locationName}*`, `Periode : ${periodShort(opts.from, opts.to)}`, ...lines, `Total   : ${s.totals.jual} pcs · *${formatRp(s.totals.nilaiJual)}*`, ...(note ? [note] : [])].join('\n');
  });
  const totalPcs = withSales.reduce((t, s) => t + s.totals.jual, 0);
  const totalRp = withSales.reduce((t, s) => t + s.totals.nilaiJual, 0);
  const skipped = sorted.length - withSales.length;
  return [
    `*${opts.storeName.toUpperCase()}*`, SEP,
    '*Rekap Penjualan Mitra*', `Dibuat: ${opts.generatedAt}`, '',
    blocks.join('\n\n'),
    ...(skipped > 0 ? ['', `_${skipped} mitra tanpa penjualan di periode ini tidak dicantumkan._`] : []),
    '', SEP,
    `*Total semua mitra : ${totalPcs} pcs · ${formatRp(totalRp)}*`,
  ].join('\n');
}

export const waComposeUrl = (text: string) => `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;

// ── Dari rekap (tab Rekap, Mitra): satu pesan gabungan untuk banyak rekap, dikelompokkan per mitra ──
export interface SummaryRecap {
  locationId?: string; locationName: string;
  items: { productName: string; qtySold: number; qtyRetur?: number; revenue: number }[];
  totalRevenue: number;
  paymentStatus?: 'lunas' | 'belum_lunas';
  paidAmount?: number;
  createdAt?: { seconds: number };
}
const wibDay = (seconds: number) => new Date((seconds + 7 * 3600) * 1000).toISOString().slice(0, 10);

export function buildRecapsWaSummary(opts: { storeName: string; recaps: SummaryRecap[]; generatedAt: string }): string {
  const SEP = '─────────────────────';
  const byMitra = new Map<string, SummaryRecap[]>();
  for (const r of opts.recaps) {
    const k = r.locationId ?? r.locationName;
    byMitra.set(k, [...(byMitra.get(k) ?? []), r]);
  }
  const sortedGroups = [...byMitra.values()].sort((a, b) => a[0].locationName.localeCompare(b[0].locationName, 'id', { numeric: true, sensitivity: 'base' }));
  // Mitra tanpa penjualan DAN tanpa retur (rekap kosong) tidak dicantumkan; yang hanya retur tetap tampil agar returnya terlihat.
  const groups = sortedGroups.filter(rs => rs.some(r => r.totalRevenue > 0 || r.items.some(it => it.qtySold > 0 || (it.qtyRetur ?? 0) > 0)));
  const skipped = sortedGroups.length - groups.length;
  let totalPcs = 0, totalRp = 0, totalRetur = 0;
  const blocks = groups.map((rs, i) => {
    const prod = new Map<string, { pcs: number; rp: number; retur: number }>();
    const days: string[] = [];
    const pay: MitraPaymentSummary = { lunasCount: 0, lunasTotal: 0, belumCount: 0, belumTotal: 0, belumPaid: 0 };
    for (const r of rs) {
      for (const it of r.items) {
        const retur = it.qtyRetur ?? 0;
        if (!(it.qtySold > 0) && !(retur > 0)) continue;
        const e = prod.get(it.productName) ?? { pcs: 0, rp: 0, retur: 0 };
        e.pcs += it.qtySold; e.rp += it.revenue; e.retur += retur; prod.set(it.productName, e);
      }
      if (r.createdAt) days.push(wibDay(r.createdAt.seconds));
      if ((r.paymentStatus ?? 'lunas') === 'lunas') { pay.lunasCount++; pay.lunasTotal += r.totalRevenue; }
      else { pay.belumCount++; pay.belumTotal += r.totalRevenue; pay.belumPaid += Math.min(r.totalRevenue, r.paidAmount ?? 0); }
    }
    days.sort();
    const pcs = [...prod.values()].reduce((t, p) => t + p.pcs, 0);
    const retur = [...prod.values()].reduce((t, p) => t + p.retur, 0);
    const rp = rs.reduce((t, r) => t + r.totalRevenue, 0);
    totalPcs += pcs; totalRp += rp; totalRetur += retur;
    const lines = [...prod.entries()].sort(([a], [b]) => a.localeCompare(b, 'id', { sensitivity: 'base' })).map(([n, p]) => `• ${n}   ${p.pcs > 0 ? `${p.pcs} pcs · ${formatRp(p.rp)}` : ''}${p.pcs > 0 && p.retur > 0 ? ' · ' : ''}${p.retur > 0 ? `retur ${p.retur} pcs` : ''}`);
    const note = paymentNote(pay);
    return [`*${i + 1}. ${rs[0].locationName}*`, ...(days.length ? [`Periode : ${periodShort(days[0], days[days.length - 1])}`] : []), ...lines, `Total   : ${pcs} pcs · *${formatRp(rp)}*${retur > 0 ? ` · retur ${retur} pcs` : ''}`, ...(note ? [note] : [])].join('\n');
  });
  return [`*${opts.storeName.toUpperCase()}*`, SEP, '*Rekap Penjualan Mitra*', `Dibuat: ${opts.generatedAt}`, '', blocks.join('\n\n'), ...(skipped > 0 ? ['', `_${skipped} mitra tanpa penjualan di periode ini tidak dicantumkan._`] : []), '', SEP, `*Total semua mitra : ${totalPcs} pcs · ${formatRp(totalRp)}*`, ...(totalRetur > 0 ? [`Retur semua mitra : ${totalRetur} pcs`] : [])].join('\n');
}
