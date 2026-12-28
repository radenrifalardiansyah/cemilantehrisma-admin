import { randomUUID } from 'crypto';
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

/** `to` = sisa yang tetap Menunggu, `done` = bagian yang diterima lewat GR (jadi Selesai). Keduanya 0 = item dibuang. */
export interface ShoppingTrim { id: string; materialName: string; unit: string; from: number; to: number; done: number }
/**
 * Item PO yang menunggu di Daftar Belanja disesuaikan dengan sisa PO per bahan. `rows` urut terlama dulu: item terlama
 * dipertahankan, kelebihannya diambil dari yang terbaru. Kelebihan itu jadi Selesai sebanyak yang benar-benar masuk lewat
 * GR ini (`grQty`); selebihnya (qty daftar pernah dinaikkan melebihi PO) tidak pernah dibeli, jadi dibuang.
 * Yang masih muat di sisa PO tidak dikembalikan.
 */
export function planShoppingTrim(poItems: PoItem[], received: Map<string, number>, grQty: Map<string, number>, rows: { id: string; materialId: string; materialName: string; unit: string; qty: number }[]): ShoppingTrim[] {
  const left = new Map(remainingItems(poItems, received).map(it => [it.materialId, it.qty]));
  const arrived = new Map(grQty);
  return rows.flatMap(r => {
    const room = left.get(r.materialId) ?? 0;
    const to = Math.min(r.qty, room > EPS ? room : 0);
    left.set(r.materialId, room - to);
    if (r.qty - to <= EPS) return [];
    const got = arrived.get(r.materialId) ?? 0;
    const done = got > EPS ? Math.min(r.qty - to, got) : 0;
    arrived.set(r.materialId, got - done);
    return [{ id: r.id, materialName: r.materialName, unit: r.unit, from: r.qty, to, done }];
  });
}

/**
 * Dipanggil setelah GR di-approve (baris PO sudah dikunci pemanggil): item PO yang barangnya sudah datang jadi Selesai dan
 * terhubung ke pembelian GR (harga mengikuti GR). Diterima sebagian = barisnya dipecah, sisanya tetap Menunggu.
 */
export async function trimShoppingToPoTx(pgTx: PgTx, poId: string, poItems: PoItem[], gr: { purchaseId: string; items: { materialId: string; qty: number; price: number }[] }): Promise<ShoppingTrim[]> {
  const rows = await pgTx<({ id: string; material_id: string; name: string; unit: string; qty: string } & ShoppingListRef)[]>`
    select s.id, s.material_id, m.name, m.unit, s.qty, s.shopping_date, s.supplier_id, s.supplier_name
    from material_shopping_items s join raw_materials m on m.id = s.material_id
    where s.po_id = ${poId} and s.status = 'pending' order by s.created_at, s.id for update of s
  `;
  if (rows.length === 0) return [];
  const grQty = new Map<string, number>();
  for (const it of gr.items) grQty.set(it.materialId, (grQty.get(it.materialId) ?? 0) + it.qty);
  const priceOf = new Map(gr.items.map(it => [it.materialId, it.price]));
  const materialOf = new Map(rows.map(r => [r.id, r.material_id]));
  const trims = planShoppingTrim(poItems, await receivedByMaterial(pgTx, poId), grQty,
    rows.map(r => ({ id: r.id, materialId: r.material_id, materialName: r.name, unit: r.unit, qty: Number(r.qty) })));
  for (const t of trims) {
    const price = priceOf.get(materialOf.get(t.id)!) ?? null;
    if (t.to > 0) {
      if (t.done > 0) await pgTx`
        insert into material_shopping_items (id, material_id, qty, price, note, shopping_date, supplier_id, supplier_name, created_by, created_at, po_id, status, checked, purchase_id, done_at)
        select ${randomUUID()}, material_id, ${t.done}, ${price}, note, shopping_date, supplier_id, supplier_name, created_by, created_at, po_id, 'done', true, ${gr.purchaseId}, now()
        from material_shopping_items where id = ${t.id}
      `;
      await pgTx`update material_shopping_items set qty = ${t.to} where id = ${t.id}`;
    } else if (t.done > 0) {
      await pgTx`
        update material_shopping_items set qty = ${t.done}, price = ${price}, status = 'done', checked = true, purchase_id = ${gr.purchaseId}, done_at = now()
        where id = ${t.id}
      `;
    } else await pgTx`delete from material_shopping_items where id = ${t.id}`;
  }
  const closed = new Set(trims.filter(t => t.to === 0).map(t => t.id));
  if (closed.size > 0) await pruneShoppingCostsTx(pgTx, rows.filter(r => closed.has(r.id)));
  return trims;
}

/**
 * Kebalikannya, dipanggil saat GR dibatalkan/di-rollback: item Selesai dari pembelian GR itu kembali Menunggu, dan pecahan
 * digabung lagi ke baris sisanya bila masih ada di daftar yang sama. Mengembalikan jumlah item yang berubah.
 */
export async function reopenShoppingFromGrTx(pgTx: PgTx, purchaseId: string): Promise<number> {
  const rows = await pgTx<{ id: string; qty: string }[]>`
    select id, qty from material_shopping_items where purchase_id = ${purchaseId} and status = 'done' order by created_at, id for update
  `;
  for (const r of rows) {
    const [rest] = await pgTx<{ id: string }[]>`
      select p.id from material_shopping_items p join material_shopping_items d on d.id = ${r.id}
      where p.status = 'pending' and p.po_id = d.po_id and p.material_id = d.material_id and p.shopping_date = d.shopping_date
        and p.supplier_id is not distinct from d.supplier_id and p.supplier_name = d.supplier_name
      order by p.created_at, p.id limit 1 for update of p
    `;
    if (rest) {
      await pgTx`update material_shopping_items set qty = qty + ${Number(r.qty)} where id = ${rest.id}`;
      await pgTx`delete from material_shopping_items where id = ${r.id}`;
    } else await pgTx`update material_shopping_items set status = 'pending', checked = false, purchase_id = null, done_at = null where id = ${r.id}`;
  }
  return rows.length;
}
