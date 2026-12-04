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
