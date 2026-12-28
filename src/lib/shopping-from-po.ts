import type { PgTx } from '@/lib/doc-number';
import { parseJsonb } from '@/lib/db';
import { pruneShoppingCostsTx, type ShoppingListRef } from '@/lib/purchase-extra-costs-pg';
import { mergePoItems, receivedByMaterial, remainingItems, type PoItem, type PoRow } from '@/lib/purchase-orders-pg';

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


export interface ShoppingTrim { id: string; materialName: string; unit: string; from: number; to: number }
/**
 * Item PO yang menunggu di Daftar Belanja disesuaikan dengan sisa PO per bahan. `rows` urut terlama dulu: item terlama
 * dipertahankan, kelebihannya dipotong dari yang terbaru. `to` = 0 berarti item dihapus. Yang masih muat tidak dikembalikan.
 */
export function planShoppingTrim(poItems: PoItem[], received: Map<string, number>, rows: { id: string; materialId: string; materialName: string; unit: string; qty: number }[]): ShoppingTrim[] {
  const left = new Map(remainingItems(poItems, received).map(it => [it.materialId, it.qty]));
  return rows.flatMap(r => {
    const room = left.get(r.materialId) ?? 0;
    const to = Math.min(r.qty, room > EPS ? room : 0);
    left.set(r.materialId, room - to);
    return r.qty - to > EPS ? [{ id: r.id, materialName: r.materialName, unit: r.unit, from: r.qty, to }] : [];
  });
}

/** Dipanggil setelah GR di-approve (baris PO sudah dikunci pemanggil): hapus/kurangi item PO yang tak lagi perlu dibelanjakan. */
export async function trimShoppingToPoTx(pgTx: PgTx, poId: string, poItems: PoItem[]): Promise<ShoppingTrim[]> {
  const rows = await pgTx<({ id: string; material_id: string; name: string; unit: string; qty: string } & ShoppingListRef)[]>`
    select s.id, s.material_id, m.name, m.unit, s.qty, s.shopping_date, s.supplier_id, s.supplier_name
    from material_shopping_items s join raw_materials m on m.id = s.material_id
    where s.po_id = ${poId} and s.status = 'pending' order by s.created_at, s.id for update of s
  `;
  if (rows.length === 0) return [];
  const trims = planShoppingTrim(poItems, await receivedByMaterial(pgTx, poId),
    rows.map(r => ({ id: r.id, materialId: r.material_id, materialName: r.name, unit: r.unit, qty: Number(r.qty) })));
  for (const t of trims) {
    if (t.to > 0) await pgTx`update material_shopping_items set qty = ${t.to} where id = ${t.id}`;
    else await pgTx`delete from material_shopping_items where id = ${t.id}`;
  }
  const gone = new Set(trims.filter(t => t.to === 0).map(t => t.id));
  if (gone.size > 0) await pruneShoppingCostsTx(pgTx, rows.filter(r => gone.has(r.id)));
  return trims;
}
