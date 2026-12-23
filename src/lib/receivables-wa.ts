import { formatRp } from '@/lib/format';
import { formatInvoiceDate } from '@/lib/recap-invoices';

// Pesan WA tagihan piutang mitra (Piutang Mitra). MURNI — dibangun di server (butuh link PDF bertanda tangan),
// diuji langsung. Produk DIJUMLAH per nama (seperti WA ringkasan Rekap Harian), bukan per rekap.

export interface WaReceivableRecap {
  createdAt?: { seconds: number } | null;
  items: { productName: string; qtySold: number; qtyRetur?: number; revenue: number }[];
  totalRevenue: number;
  remaining: number; // sisa piutang rekap ini
  invoice?: { no: string; date: string } | null;
}
export interface WaReceivableMitra {
  locationName: string; contactName?: string | null;
  recaps: WaReceivableRecap[]; // rekap belum lunas pada cakupan pesan (Ditagihkan ATAU belum ditagih)
  pdfUrl: string | null;
}
export interface WaStore { name: string; bank?: { name: string; accountNumber: string; accountHolder?: string } }

const SEP = '─────────────────────';
const wibDay = (sec: number) => new Date((sec + 7 * 3600) * 1000).toISOString().slice(0, 10);
const shortDay = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('id-ID', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
const period = (days: string[]) => days.length === 0 ? '' : days[0] === days[days.length - 1] ? shortDay(days[0]) : `${shortDay(days[0])} – ${shortDay(days[days.length - 1])}`;

export interface MitraTally {
  products: { name: string; pcs: number; rp: number; retur: number }[];
  pcs: number; rp: number; retur: number; remaining: number; paid: number; recapCount: number; periodText: string;
  invoices: { no: string; date: string }[]; unbilledCount: number;
}

export function tallyMitraReceivable(recaps: WaReceivableRecap[]): MitraTally {
  const prod = new Map<string, { pcs: number; rp: number; retur: number }>();
  const days: string[] = [];
  const invoices = new Map<string, { no: string; date: string }>();
  let unbilledCount = 0;
  for (const r of recaps) {
    for (const it of r.items) {
      const retur = it.qtyRetur ?? 0;
      if (!(it.qtySold > 0) && !(retur > 0)) continue;
      const e = prod.get(it.productName) ?? { pcs: 0, rp: 0, retur: 0 };
      e.pcs += it.qtySold; e.rp += it.revenue; e.retur += retur;
      prod.set(it.productName, e);
    }
    if (r.createdAt?.seconds) days.push(wibDay(r.createdAt.seconds));
    if (r.invoice) invoices.set(r.invoice.no, r.invoice); else unbilledCount++;
  }
  days.sort();
  const products = [...prod.entries()].map(([name, p]) => ({ name, ...p })).sort((a, b) => a.name.localeCompare(b.name, 'id', { sensitivity: 'base' }));
  const rp = recaps.reduce((t, r) => t + r.totalRevenue, 0);
  const remaining = recaps.reduce((t, r) => t + r.remaining, 0);
  return {
    products, pcs: products.reduce((t, p) => t + p.pcs, 0), retur: products.reduce((t, p) => t + p.retur, 0),
    rp, remaining, paid: Math.max(0, rp - remaining), recapCount: recaps.length, periodText: period(days),
    invoices: [...invoices.values()].sort((a, b) => a.date.localeCompare(b.date) || a.no.localeCompare(b.no)), unbilledCount,
  };
}

const productLines = (t: MitraTally) => t.products.map(p =>
  `• ${p.name}   ${p.pcs > 0 ? `${p.pcs} pcs · ${formatRp(p.rp)}` : ''}${p.pcs > 0 && p.retur > 0 ? ' · ' : ''}${p.retur > 0 ? `retur ${p.retur} pcs` : ''}`);
const invoiceLine = (t: MitraTally) => t.invoices.length === 0 ? [] : [
  `Invoice : ${t.invoices.map(i => `${i.no}${i.date ? ` (${formatInvoiceDate(i.date)})` : ''}`).join(', ')}`,
];
// Dua jenis WA terpisah: 'billed' = tagihan (rekap Ditagihkan), 'unbilled' = rekap penjualan yang belum ditagihkan.
export type WaScope = 'billed' | 'unbilled';
const WA_TEXT: Record<WaScope, { intro: (name: string) => string; total: string; pdf: string; title: string; totalAll: string }> = {
  billed: { intro: n => `Berikut tagihan konsinyasi *${n}* yang belum dibayar:`, total: 'Sisa Tagihan', pdf: 'Rincian tagihan (PDF):', title: 'Tagihan Piutang Mitra', totalAll: 'Total sisa' },
  unbilled: { intro: n => `Berikut rekap penjualan konsinyasi *${n}* yang belum ditagihkan:`, total: 'Total Belum Ditagih', pdf: 'Rincian rekap (PDF):', title: 'Rekap Belum Ditagihkan', totalAll: 'Total belum ditagih' },
};

// WA ke nomor mitra (per baris Piutang Mitra).
export function buildMitraReceivableWa(store: WaStore, m: WaReceivableMitra, scope: WaScope = 'billed'): string {
  const txt = WA_TEXT[scope];
  const t = tallyMitraReceivable(m.recaps);
  const bank = store.bank?.accountNumber
    ? [`Transfer ke:`, `${store.bank.name} ${store.bank.accountNumber}${store.bank.accountHolder ? ` a.n. ${store.bank.accountHolder}` : ''}`, SEP]
    : [];
  return [
    `*${store.name.toUpperCase()}*`, SEP, '',
    `Halo *${m.contactName || m.locationName}*!`,
    txt.intro(m.locationName), '',
    `Rekap : ${t.recapCount} rekap${t.periodText ? ` · ${t.periodText}` : ''}`,
    ...invoiceLine(t),
    ...productLines(t),
    `Total : ${t.pcs} pcs · ${formatRp(t.rp)}${t.retur > 0 ? ` · retur ${t.retur} pcs` : ''}`,
    ...(t.paid > 0 ? [`Sudah dibayar : ${formatRp(t.paid)}`] : []),
    SEP, `*${txt.total} : ${formatRp(t.remaining)}*`, SEP,
    ...bank,
    ...(m.pdfUrl ? [txt.pdf, m.pdfUrl, ''] : []),
    'Terima kasih!', `_${store.name}_`,
  ].join('\n');
}

// WA ringkasan beberapa mitra (aksi massal) — satu pesan, tujuan dipilih sendiri (kontak/grup).
export function buildReceivablesWaSummary(store: WaStore, mitras: WaReceivableMitra[], generatedAt: string, scope: WaScope = 'billed'): string {
  const txt = WA_TEXT[scope];
  const sorted = [...mitras].sort((a, b) => a.locationName.localeCompare(b.locationName, 'id', { numeric: true, sensitivity: 'base' }));
  let total = 0, totalPcs = 0;
  const blocks = sorted.map((m, i) => {
    const t = tallyMitraReceivable(m.recaps);
    total += t.remaining; totalPcs += t.pcs;
    return [
      `*${i + 1}. ${m.locationName}*`,
      `Rekap : ${t.recapCount} rekap${t.periodText ? ` · ${t.periodText}` : ''}`,
      ...invoiceLine(t),
      ...productLines(t),
      `Total : ${t.pcs} pcs · ${formatRp(t.rp)}${t.retur > 0 ? ` · retur ${t.retur} pcs` : ''}`,
      ...(t.paid > 0 ? [`Sudah dibayar : ${formatRp(t.paid)}`] : []),
      `${txt.total} : *${formatRp(t.remaining)}*`,
      ...(m.pdfUrl ? [`PDF : ${m.pdfUrl}`] : []),
    ].join('\n');
  });
  return [
    `*${store.name.toUpperCase()}*`, SEP, `*${txt.title}*`, `Dibuat: ${generatedAt}`, '',
    blocks.join('\n\n'), '', SEP,
    `*${txt.totalAll} ${sorted.length} mitra : ${formatRp(total)}*`, `Barang terjual : ${totalPcs} pcs`,
  ].join('\n');
}
