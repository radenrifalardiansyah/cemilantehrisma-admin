import type { PgTx } from '@/lib/doc-number';
import { parseJsonb } from '@/lib/db';
import { mergePoItems, remainingItems, type PoItem, type PoRow } from '@/lib/purchase-orders-pg';

// Purchase Order (bahan baku) → Daftar Belanja. Item yang diambil menyimpan `po_id`; saat diproses jadi pembelian,
// pembelian itu dihitung sebagai penerimaan PO (lihat receivedByMaterial), jadi sisa PO dipakai bersama GR dan
// daftar belanja: barang yang sama tidak bisa masuk stok dua kali.

/** PO yang boleh dibelanjakan: sudah di-approve dan belum diterima penuh / dibatalkan (sama dengan syarat Buat GR). */
export const SHOPPABLE_PO_STATUSES = ['disetujui', 'terkirim', 'diterima_sebagian'];
const EPS = 1e-9;
const fmt = (n: number) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(n);

export const parsePoItems = (raw: unknown): PoItem[] => (parseJsonb(raw as string | PoItem[] | null) as PoItem[] | null) ?? [];

export interface PoAvailableItem { materialId: string; materialName: string; unit: string; price: number; orderedQty: number; inListQty: number; qty: number }
/** Sisa PO yang masih bisa diambil = dipesan - diterima - yang sudah menunggu di Daftar Belanja. */
export function availableForShopping(poItems: PoItem[], received: Map<string, number>, inList: Map<string, number>): PoAvailableItem[] {
  return remainingItems(poItems, received).flatMap(it => {
    const waiting = inList.get(it.materialId) ?? 0;
    const qty = it.qty - waiting;
    return qty > EPS ? [{ materialId: it.materialId, materialName: it.materialName, unit: it.unit, price: it.price, orderedQty: it.orderedQty, inListQty: waiting, qty }] : [];
  });
}

/** Tolak bila item melebihi sisa PO (mis. sudah diterima lewat GR) atau bukan bagian PO. */
export function assertWithinPo(poNumber: string, poItems: PoItem[], received: Map<string, number>, items: { materialId: string; materialName: string; qty: number }[]): void {
  const ordered = new Map(mergePoItems(poItems).map(it => [it.materialId, it]));
  const want = new Map<string, number>();
  for (const it of items) want.set(it.materialId, (want.get(it.materialId) ?? 0) + it.qty);
  for (const [mid, qty] of want) {
    const name = items.find(i => i.materialId === mid)!.materialName;
    const po = ordered.get(mid);
    if (!po) throw new Error(`"${name}" tidak ada di ${poNumber}. Catat sebagai item belanja terpisah.`);
    const left = Math.max(0, po.qty - (received.get(mid) ?? 0));
    if (qty > left + EPS) throw new Error(`Jumlah "${name}" (${fmt(qty)} ${po.unit}) melebihi sisa ${poNumber} (${fmt(left)} ${po.unit}). Kurangi qty; kelebihannya tambahkan sebagai item belanja terpisah.`);
  }
}

/** Kunci PO lalu pastikan masih boleh dibelanjakan. */
export async function lockShoppablePoTx(pgTx: PgTx, poId: string): Promise<PoRow> {
  const [po] = await pgTx<PoRow[]>`select * from purchase_orders where id = ${poId} for update`;
  if (!po) throw new Error('PO tidak ditemukan.');
  if (po.status === 'draft') throw new Error(`${po.po_number} belum di-approve.`);
  if (po.status === 'batal') throw new Error(`${po.po_number} sudah dibatalkan.`);
  if (po.status === 'diterima') throw new Error(`${po.po_number} sudah diterima penuh, jadi itemnya tidak perlu dibelanjakan lagi. Hapus itemnya dari daftar.`);
  return po;
}

/** Qty item PO yang masih menunggu di Daftar Belanja, per bahan. */
export async function pendingInShopping(pgTx: PgTx, poId: string): Promise<Map<string, number>> {
  const rows = await pgTx<{ material_id: string; qty: string }[]>`
    select material_id, sum(qty) as qty from material_shopping_items where po_id = ${poId} and status = 'pending' group by material_id
  `;
  return new Map(rows.map(r => [r.material_id, Number(r.qty)]));
}

/** Dipakai batal & rollback PO: tolak bila PO sudah dibelanjakan atau masih menunggu di Daftar Belanja. */
export async function assertPoNotInShoppingTx(pgTx: PgTx, poId: string): Promise<void> {
  const [r] = await pgTx<{ bought: boolean; waiting: boolean }[]>`
    select exists(select 1 from material_purchases where po_id = ${poId} and gr_id is null and not voided) as bought,
      exists(select 1 from material_shopping_items where po_id = ${poId} and status = 'pending') as waiting
  `;
  if (r.bought) throw new Error('PO ini sudah dibelanjakan lewat Daftar Belanja. Kembalikan daftarnya ke Menunggu atau batalkan pembeliannya dulu.');
  if (r.waiting) throw new Error('PO ini masih ada di Daftar Belanja. Hapus itemnya dari daftar dulu.');
}

