// Aturan tampilan daftar Pesanan (murni, tanpa React): tombol utama kontekstual, isi menu "⋯", dan badge pembayaran gabungan.
// Dipisah dari OrdersTab supaya bisa dites dan dipakai bersama oleh tampilan baris dan kartu.
import { nextFulfillmentActions, whatsAppStateOf, type FulfillmentStatus } from './order-fulfillment';
import { dueInfo, formatDueDate } from './receivable';
import { formatRp } from './format';

export interface OrderUiState {
  source?: 'kasir' | 'portal';
  status: string;
  paymentStatus?: 'lunas' | 'belum_lunas';
  deliveryMethod?: 'pickup' | 'delivery';
  fulfillmentStatus?: FulfillmentStatus;
  customerPhone?: string;
  items: { qty: number }[];
}

export type OrderActionId =
  | 'ful:diproses' | 'ful:dikirim' | 'ful:siap_diambil'
  | 'selesai' | 'lunas' | 'bayar' | 'ful-edit' | 'ship-blocked'
  | 'pengingat' | 'wa-status' | 'wa-invoice'
  | 'struk' | 'invoice' | 'retur' | 'edit' | 'riwayat'
  | 'batal' | 'hapus';

export type OrderMenuEntry = OrderActionId | 'sep';

export interface OrderActionPlan {
  /** Slot alur: langkah berikutnya pesanan (fulfillment online, selain itu Tandai Selesai). */
  flow: OrderActionId | null;
  /** Slot pembayaran: Tandai Lunas bila belum lunas dan tidak dibatalkan. */
  pay: 'lunas' | null;
  /** Isi menu "⋯" berurutan; 'sep' memisahkan kelompok (tidak pernah di ujung atau berurutan). */
  menu: OrderMenuEntry[];
}

export const ORDER_ACTION_LABEL: Record<OrderActionId, string> = {
  'ful:diproses': 'Terima Pesanan',
  'ful:dikirim': 'Kirim Pesanan (kurir & resi)',
  'ful:siap_diambil': 'Tandai Siap Diambil',
  selesai: 'Tandai Selesai',
  lunas: 'Tandai Lunas',
  bayar: 'Catat Pembayaran / Cicilan',
  'ful-edit': 'Ubah Kurir / No. Resi',
  'ship-blocked': 'Kirim Pesanan (belum lunas: catat pembayaran dulu)',
  pengingat: 'Kirim Pengingat Tagihan',
  'wa-status': 'Kirim Status Pesanan via WhatsApp',
  'wa-invoice': 'Kirim Invoice via WhatsApp',
  struk: 'Cetak Ulang Struk',
  invoice: 'Cetak Invoice PDF',
  retur: 'Retur Barang',
  edit: 'Edit Pesanan',
  riwayat: 'Riwayat perubahan',
  batal: 'Batalkan Pesanan',
  hapus: 'Hapus Pesanan',
};

/** Label singkat untuk tombol utama (lebar tetap di baris). */
export const ORDER_PRIMARY_LABEL: Partial<Record<OrderActionId, string>> = {
  'ful:diproses': 'Terima',
  'ful:dikirim': 'Kirim',
  'ful:siap_diambil': 'Siap diambil',
  selesai: 'Tandai Selesai',
  lunas: 'Tandai Lunas',
};

const fulId = (s: FulfillmentStatus): OrderActionId => `ful:${s}` as OrderActionId;

export function planOrderActions(o: OrderUiState): OrderActionPlan {
  const cancelled = o.status === 'dibatalkan';
  const unpaid = o.paymentStatus === 'belum_lunas' && !cancelled;
  const next = nextFulfillmentActions(o);

  // Slot alur: satu tombol. Langkah fulfillment pertama; bila tidak ada, Tandai Selesai (status 'baru').
  const flow: OrderActionId | null = next.length > 0 ? fulId(next[0]) : o.status === 'baru' ? 'selesai' : null;
  const pay: 'lunas' | null = unpaid ? 'lunas' : null;

  // Kelompok 1: alur lanjutan yang tidak muat di slot, lalu pembayaran dan komunikasi.
  const flowRest: OrderActionId[] = [];
  next.slice(1).forEach(s => flowRest.push(fulId(s)));
  if (o.status === 'baru' && flow !== 'selesai') flowRest.push('selesai');
  if (o.source === 'portal' && o.status === 'baru' && o.fulfillmentStatus === 'dikirim') flowRest.push('ful-edit');
  if (o.source === 'portal' && o.status === 'baru' && o.deliveryMethod === 'delivery'
    && o.paymentStatus === 'belum_lunas' && !o.fulfillmentStatus?.match(/^(dikirim|siap_diambil)$/)) flowRest.push('ship-blocked');
  const money: OrderActionId[] = [];
  if (unpaid) money.push('bayar');
  if (o.customerPhone && unpaid) money.push('pengingat');
  if (whatsAppStateOf(o) && o.customerPhone) money.push('wa-status');
  if (o.customerPhone) money.push('wa-invoice');
  // Kelompok 2: dokumen dan perubahan data.
  const docs: OrderActionId[] = ['struk', 'invoice'];
  if (!cancelled && o.items.reduce((s, it) => s + it.qty, 0) > 1) docs.push('retur');
  if (!cancelled) docs.push('edit');
  docs.push('riwayat');
  // Kelompok 3: berbahaya.
  const danger: OrderActionId[] = [];
  if (!cancelled) danger.push('batal');
  danger.push('hapus');

  const menu: OrderMenuEntry[] = [];
  for (const g of [[...flowRest, ...money], docs, danger]) {
    if (g.length === 0) continue;
    if (menu.length > 0) menu.push('sep');
    menu.push(...g);
  }
  return { flow, pay, menu };
}

/** Badge selalu merah (belum lunas butuh perhatian); keterlambatan tercermin di label. */
export interface PaymentBadgeInfo { label: string; title: string }

/** Tanggal pendek untuk badge: "16 Des". */
export function formatDueShort(ymd: string): string {
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString('id-ID', { timeZone: 'UTC', day: 'numeric', month: 'short' });
}

/**
 * Satu badge ringkas untuk pesanan belum lunas: "Belum lunas · dibayar Rp20.000 · tempo 16 Des".
 * Semua fakta tetap ada di label; title memuat versi lengkap (tanggal penuh). Null bila lunas.
 */
export function paymentBadgeInfo(
  o: { paymentStatus?: 'lunas' | 'belum_lunas'; dueDate?: string; status?: string; paid?: number },
  now = new Date(),
): PaymentBadgeInfo | null {
  if (o.paymentStatus !== 'belum_lunas') return null;
  const due = o.status === 'dibatalkan' ? null : dueInfo(o.dueDate, now);
  const parts = ['Belum lunas'];
  const full = ['Belum lunas'];
  if (o.paid != null && o.paid > 0) { parts.push(`dibayar ${formatRp(o.paid)}`); full.push(`sudah dibayar ${formatRp(o.paid)}`); }
  if (due?.state === 'overdue') { parts.push(`terlambat ${due.days} hari`); full.push(`terlambat ${due.days} hari (jatuh tempo ${formatDueDate(o.dueDate!)})`); }
  else if (due?.state === 'today') { parts.push('jatuh tempo hari ini'); full.push('jatuh tempo hari ini'); }
  else if (due?.state === 'upcoming' && o.dueDate) { parts.push(`tempo ${formatDueShort(o.dueDate)}`); full.push(`jatuh tempo ${formatDueDate(o.dueDate)}`); }
  return { label: parts.join(' · '), title: full.join(', ') };
}
