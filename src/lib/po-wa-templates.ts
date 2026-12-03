// Template WhatsApp semi-manual untuk PO berperiode (tombol buka wa.me, TIDAK dikirim otomatis).
// Fungsi murni tanpa DOM; teks Bahasa Indonesia yang sopan. Admin bisa menyunting pesan di WhatsApp sebelum mengirim.
import { poDiscountPct } from '@/lib/po-periods-ui';
import { normalizePhone, isValidIdMobile } from '@/lib/phone';

export interface PoWaPeriod {
  name: string;
  /** 'YYYY-MM-DD' atau ISO; kosong = belum ditentukan. */
  pickupDate?: string | null;
  pickupNote?: string | null;
  paymentNote?: string | null;
}
export interface PoWaOrder {
  customerName: string;
  invoiceNo: string;
  items: { name: string; weight?: string; qty: number; price?: number; subtotal?: number }[];
  total: number;
}
export type PoWaKind = 'confirm' | 'ready' | 'closed' | 'done';

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

const rp = (n: number) => `Rp${Math.round(n).toLocaleString('id-ID')}`;

/** "Senin, 5 Januari 2027" dari 'YYYY-MM-DD' (dihitung tanpa zona waktu supaya tidak bergeser sehari). */
export function formatPickupDate(raw: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw ?? '');
  if (!m) return '';
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
  const dow = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  return `${DAYS[dow]}, ${d} ${MONTHS[mo - 1]} ${y}`;
}

const itemLines = (o: PoWaOrder) => o.items
  .map((it, i) => `${i + 1}. ${it.name}${it.weight ? ` (${it.weight})` : ''} x ${it.qty}${typeof it.subtotal === 'number' ? ` = ${rp(it.subtotal)}` : ''}`)
  .join('\n');

function pickupLine(p: PoWaPeriod): string {
  const date = formatPickupDate(p.pickupDate);
  const note = p.pickupNote?.trim();
  if (!date && !note) return '';
  return `Pengambilan: ${[date, note].filter(Boolean).join(', ')}.`;
}

export function buildPoConfirmMessage(p: PoWaPeriod, o: PoWaOrder): string {
  const pay = p.paymentNote?.trim();
  return [
    `Halo Kak ${o.customerName}, terima kasih sudah memesan di PO ${p.name}.`,
    '',
    `Pesanan Kakak (${o.invoiceNo}):`,
    itemLines(o),
    '',
    `Total: ${rp(o.total)}`,
    pay ? `Pembayaran: ${pay}` : '',
    pickupLine(p),
    '',
    'Mohon konfirmasi bila ada yang perlu diubah. Terima kasih.',
  ].filter((l, i, a) => l !== '' || (a[i - 1] !== '' && i !== a.length - 1)).join('\n').replace(/\n{3,}/g, '\n\n');
}

export function buildPoReadyMessage(p: PoWaPeriod, o: PoWaOrder, method: 'pickup' | 'delivery' = 'pickup'): string {
  const pay = p.paymentNote?.trim();
  return [
    `Halo Kak ${o.customerName}, kabar baik: pesanan PO ${p.name} (${o.invoiceNo}) sudah ${method === 'pickup' ? 'siap diambil' : 'siap dikirim'}.`,
    '',
    `Total: ${rp(o.total)}`,
    method === 'pickup' ? pickupLine(p) : '',
    pay ? `Pembayaran: ${pay}` : '',
    '',
    method === 'pickup' ? 'Silakan datang sesuai jadwal ya, Kak. Terima kasih.' : 'Kami kabari lagi bila sudah dalam pengiriman. Terima kasih.',
  ].filter((l, i, a) => l !== '' || (a[i - 1] !== '' && i !== a.length - 1)).join('\n').replace(/\n{3,}/g, '\n\n');
}

export function buildPoClosedMessage(p: PoWaPeriod, o: PoWaOrder): string {
  return [
    `Halo Kak ${o.customerName}, PO ${p.name} sudah ditutup dan produksi pesanan kita mulai dikerjakan.`,
    '',
    `Pesanan Kakak (${o.invoiceNo}) tercatat dengan total ${rp(o.total)}.`,
    pickupLine(p),
    '',
    'Kami kabari lagi begitu pesanan siap. Terima kasih sudah menunggu.',
  ].filter((l, i, a) => l !== '' || (a[i - 1] !== '' && i !== a.length - 1)).join('\n').replace(/\n{3,}/g, '\n\n');
}

/** Pesanan PO selesai: terima kasih + ajakan ulasan (tautan halaman ulasan storefront; tanpa tautan, hanya ucapan terima kasih). */
export function buildPoDoneMessage(p: PoWaPeriod, o: PoWaOrder, reviewUrl?: string): string {
  return [
    `Halo Kak ${o.customerName}, pesanan PO ${p.name} (${o.invoiceNo}) sudah selesai. Terima kasih sudah memesan di PO kami.`,
    '',
    reviewUrl ? 'Kalau berkenan, mohon beri ulasan ya, Kak. Masuk dengan akun yang sama saat memesan di:' : '',
    reviewUrl ?? '',
    reviewUrl ? 'Masukan Kakak sangat berarti untuk kami.' : '',
  ].filter((l, i, a) => l !== '' || (a[i - 1] !== '' && i !== a.length - 1)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function buildPoMessage(kind: PoWaKind, p: PoWaPeriod, o: PoWaOrder, reviewUrl?: string): string {
  return kind === 'confirm' ? buildPoConfirmMessage(p, o)
    : kind === 'ready' ? buildPoReadyMessage(p, o)
    : kind === 'done' ? buildPoDoneMessage(p, o, reviewUrl)
    : buildPoClosedMessage(p, o);
}

/** Tautan WhatsApp semi-manual; null bila nomor kosong/tidak valid. */
export function poWaLink(phone: string | null | undefined, message: string): string | null {
  const raw = (phone ?? '').trim();
  if (!raw || !isValidIdMobile(raw)) return null;
  return `https://api.whatsapp.com/send?phone=${normalizePhone(raw)}&text=${encodeURIComponent(message)}`;
}

// ── Pengumuman PO untuk dibagikan (grup/status/kontak): tanpa nomor tujuan, WhatsApp yang meminta pemilik memilih penerima. ──

export interface PoAnnounceItem { name: string; weight?: string; quota: number; remaining?: number; price: number; catalogPrice?: number }
export interface PoAnnouncePeriod extends PoWaPeriod { opensAt?: string | null; closesAt: string }

/** "Sabtu, 5 Desember 2026 pukul 23.59 WIB" dari ISO, selalu zona WIB (tidak bergantung zona perangkat). */
export function formatWibDateTime(iso: string | null | undefined): string {
  const d = new Date(iso ?? '');
  if (Number.isNaN(d.getTime())) return '';
  const wib = new Date(d.getTime() + 7 * 3600 * 1000);   // geser ke WIB lalu baca komponen UTC
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${DAYS[wib.getUTCDay()]}, ${wib.getUTCDate()} ${MONTHS[wib.getUTCMonth()]} ${wib.getUTCFullYear()} pukul ${pad(wib.getUTCHours())}.${pad(wib.getUTCMinutes())} WIB`;
}

/** Harga satuan: "~Rp 13.000~ Rp 10.000 (-23%)" (coret WhatsApp) bila PO lebih murah dari katalog; selain itu harga PO saja. */
function priceText(it: PoAnnounceItem): string {
  const pct = it.catalogPrice ? poDiscountPct(it.catalogPrice, it.price) : null;
  return pct !== null && it.catalogPrice ? `~${rp(it.catalogPrice)}~ ${rp(it.price)} (-${pct}%)` : rp(it.price);
}

export function buildPoAnnouncement(p: PoAnnouncePeriod, items: PoAnnounceItem[], siteUrl: string): string {
  const pay = p.paymentNote?.trim();
  const sorted = [...items].sort((a, b) => a.name.localeCompare(b.name, 'id', { sensitivity: 'base', numeric: true }) || (a.weight ?? '').localeCompare(b.weight ?? '', 'id', { numeric: true }));
  const lines = sorted.map((it, i) => `${i + 1}. ${it.name}${it.weight ? ` (${it.weight})` : ''} - ${priceText(it)}${it.quota > 0 ? ` (kuota ${it.quota})` : ''}`);
  return [
    `*PO ${p.name} DIBUKA!*`,
    '',
    `Pesan sekarang di: ${siteUrl}`,
    `Pemesanan ditutup: ${formatWibDateTime(p.closesAt)}`,
    '',
    'Produk PO:',
    ...lines,
    '',
    pickupLine(p),
    pay ? `Pembayaran: ${pay}` : '',
    '',
    'Kuota terbatas, yuk pesan sebelum kehabisan!',
  ].filter((l, i, a) => l !== '' || (a[i - 1] !== '' && i !== a.length - 1)).join('\n').replace(/\n{3,}/g, '\n\n');
}

/** Tautan bagikan WhatsApp (tanpa nomor): pemilik memilih kontak/grup di WhatsApp lalu menekan Kirim sendiri. */
export const poShareLink = (message: string) => `https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`;

// ── Rekap pesanan PO untuk admin (kirim WA ke nomor admin/toko): siapa saja yang pesan dan produk apa yang harus disiapkan. ──

export interface PoAdminOrder {
  customerName: string; customerPhone?: string | null;
  items: { name: string; weight?: string; qty: number }[];
  total: number; status: string; paymentStatus: string;
}

const isDone = (status: string) => status === 'selesai' || status === 'done';
const byName = (a: string, b: string) => a.localeCompare(b, 'id', { sensitivity: 'base', numeric: true });

/** Total per produk yang MASIH harus disiapkan (pesanan belum selesai), urut abjad. */
export function poPrepTotals(orders: PoAdminOrder[]): { label: string; qty: number }[] {
  const m = new Map<string, number>();
  for (const o of orders) {
    if (o.status === 'dibatalkan' || isDone(o.status)) continue;
    for (const it of o.items) {
      const label = `${it.name}${it.weight ? ` (${it.weight})` : ''}`;
      m.set(label, (m.get(label) ?? 0) + it.qty);
    }
  }
  return [...m].map(([label, qty]) => ({ label, qty })).sort((a, b) => byName(a.label, b.label));
}

/**
 * Pesan rekap untuk admin. `maxEncoded` membatasi panjang setelah URL-encode (tautan WhatsApp terlalu panjang bisa gagal):
 * bila daftar pemesan terlalu panjang, yang dikirim hanya ringkasan produk + jumlah pemesan.
 */
export function buildPoAdminSummary(p: PoWaPeriod & { closesAt?: string | null }, orders: PoAdminOrder[], now: Date = new Date(), maxEncoded = 5500): string {
  const active = orders.filter(o => o.status !== 'dibatalkan');
  const prep = poPrepTotals(active);
  const prepQty = prep.reduce((n, x) => n + x.qty, 0);
  const pickup = pickupLine(p);
  const head = [`*REKAP PO ${p.name}*`, `Per ${formatWibDateTime(now.toISOString())}`, `Pemesan: ${active.length} pesanan`];
  const prepBlock = prep.length === 0
    ? ['*Yang perlu disiapkan*', 'Belum ada pesanan yang perlu disiapkan.']
    : ['*Yang perlu disiapkan*', ...prep.map(x => `- ${x.label}: ${x.qty} pcs`), `Total: ${prepQty} pcs`];
  const tail = [pickup].filter(Boolean);
  const peopleLines = [...active].map((o, i) => {
    const items = o.items.map(it => `${it.name}${it.weight ? ` (${it.weight})` : ''} x${it.qty}`).join(', ');
    const flags = [isDone(o.status) ? 'selesai' : '', o.paymentStatus === 'lunas' ? 'lunas' : 'belum lunas'].filter(Boolean).join(', ');
    return `${i + 1}. ${o.customerName}: ${items} - ${rp(o.total)} (${flags})`;
  });
  const full = [...head, '', '*Daftar pemesan*', ...peopleLines, '', ...prepBlock, '', ...tail].join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (encodeURIComponent(full).length <= maxEncoded) return full;
  return [...head, '', ...prepBlock, '', 'Daftar pemesan lengkap ada di menu PO Berperiode > Peserta (atau ekspor Excel).', '', ...tail].join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
