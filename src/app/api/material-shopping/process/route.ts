import { NextRequest } from 'next/server';
import { randomUUID } from 'crypto';
import { revalidateTag } from 'next/cache';
import { getDb } from '@/lib/firebase-admin';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { revalidateShoppingPdf } from '@/lib/shopping-pdf-link';
import { createPurchaseTx, type PurchaseItemInput } from '@/lib/material-purchase-core';
import { invalidPurchaseItemMessage } from '@/lib/validate-items';
import { logHistory } from '@/lib/history';
import { wibDateKey } from '@/lib/date';
import { receivedByMaterial, recalcPoStatus } from '@/lib/purchase-orders-pg';
import { assertWithinPo, lockShoppablePoTx, parsePoItems } from '@/lib/shopping-from-po';
import { normalizePurchaseCosts, type PurchaseExtraCost } from '@/lib/purchase-extra-costs';
import { shoppingListKey, takeShoppingCostsTx, type ShoppingListRef } from '@/lib/purchase-extra-costs-pg';

// Proses item Daftar Belanja yang dicentang jadi pembelian bahan baku — lewat createPurchaseTx
// yang sama dengan Pembelian manual (stok, harga rata-rata, pengeluaran). Dompet bisa dipilih
// per item (`itemWallets`); item dengan dompet (dan PO asal) yang sama digabung jadi satu pembelian, jadi satu
// proses bisa menghasilkan beberapa pembelian (semuanya dalam satu transaksi database).
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, 'materials', 'create');
  if (guard instanceof Response) return guard;
  const data = await req.json() as {
    ids?: string[]; supplierId?: string; supplierName?: string; date?: string; note?: string;
    paymentStatus?: 'lunas' | 'belum_lunas'; walletId?: string | null; itemWallets?: Record<string, string>;
    // Qty & harga seperti yang tampil di layar saat menekan simpan. Disimpan di transaksi yang sama
    // sebelum diproses, supaya tidak balapan dengan simpan-saat-blur di klien (yang bisa belum selesai).
    items?: { id: string; qty: number; price: number | null }[];
    // Biaya tambahan seperti yang tampil di layar; tidak dikirim = pakai rencana yang tersimpan di daftar.
    extraCosts?: unknown;
  };
  const ids = Array.isArray(data.ids) ? data.ids : [];
  if (ids.length === 0) return Response.json({ error: 'Centang minimal 1 item.' }, { status: 400 });
  if (!data.supplierName?.trim()) return Response.json({ error: 'Nama toko/supplier wajib diisi.' }, { status: 400 });
  const paymentStatus = data.paymentStatus === 'belum_lunas' ? 'belum_lunas' : 'lunas';
  const date = data.date || wibDateKey(new Date());
  const itemWallets = data.itemWallets ?? {};
  const walletFor = (id: string) => itemWallets[id] || data.walletId || '';
  if (ids.some(id => !walletFor(id))) return Response.json({ error: 'Pilih dompet untuk semua item.' }, { status: 400 });

  const sql = getSql();
  const created: { purchaseId: string; data: Record<string, unknown> }[] = [];
  try {
    await sql.begin(async pgTx => {
      // PO dikunci SEBELUM item daftar (urutan sama dengan approve GR yang menyesuaikan daftar) supaya tidak deadlock.
      await pgTx`select id from purchase_orders where id in (select po_id from material_shopping_items where id in ${pgTx(ids)}) order by id for update`;
      for (const it of data.items ?? []) {
        if (!ids.includes(it.id)) continue;
        const qty = Number(it.qty);
        const price = it.price == null ? null : Number(it.price);
        if (!Number.isFinite(qty) || qty <= 0) throw new Error('Qty harus lebih dari 0.');
        if (price != null && (!Number.isFinite(price) || price < 0)) throw new Error('Harga tidak valid.');
        await pgTx`update material_shopping_items set qty = ${qty}, price = ${price} where id = ${it.id} and status = 'pending'`;
      }
      // Kunci baris daftar supaya tidak diproses dua kali (mis. dobel klik / dua perangkat).
      const rows = await pgTx<({ id: string; material_id: string; qty: string; price: string | null; name: string; unit: string; po_id: string | null } & ShoppingListRef)[]>`
        select s.id, s.material_id, s.qty, s.price, s.po_id, s.shopping_date, s.supplier_id, s.supplier_name, m.name, m.unit
        from material_shopping_items s join raw_materials m on m.id = s.material_id
        where s.id in ${pgTx(ids)} and s.status = 'pending' order by s.created_at for update of s
      `;
      if (rows.length !== ids.length) throw new Error('Sebagian item sudah diproses atau dihapus. Muat ulang daftar.');

      // Item dari PO: kunci PO-nya lalu cek sisa terkini (GR atau daftar lain bisa sudah menerima lebih dulu).
      const poNumbers = new Map<string, string>();
      for (const poId of [...new Set(rows.map(r => r.po_id).filter((p): p is string => !!p))].sort()) {
        const po = await lockShoppablePoTx(pgTx, poId);
        assertWithinPo(po.po_number, parsePoItems(po.items), await receivedByMaterial(pgTx, poId),
          rows.filter(r => r.po_id === poId).map(r => ({ materialId: r.material_id, materialName: r.name, qty: Number(r.qty) })));
        poNumbers.set(poId, po.po_number);
      }

      // Kelompokkan per dompet + PO asal → satu pembelian per kelompok.
      const groups = new Map<string, { walletId: string; poId: string | null; rows: { id: string; item: PurchaseItemInput }[] }>();
      for (const r of rows) {
        const item: PurchaseItemInput = { materialId: r.material_id, materialName: r.name, unit: r.unit, qty: Number(r.qty), price: Number(r.price ?? 0) };
        const itemError = invalidPurchaseItemMessage([item]);
        if (itemError) throw new Error(itemError);
        if (!(item.price > 0)) throw new Error(`Harga "${item.materialName}" belum diisi.`);
        const w = walletFor(r.id);
        const key = `${w}|${r.po_id ?? ''}`;
        const g = groups.get(key) ?? { walletId: w, poId: r.po_id, rows: [] };
        g.rows.push({ id: r.id, item });
        groups.set(key, g);
      }

      // Biaya tambahan dicatat SEKALI, di pembelian pertama yang terbentuk; rencananya di daftar dihabiskan di transaksi ini.
      const planned: PurchaseExtraCost[] = [];
      for (const key of new Set(rows.map(shoppingListKey))) planned.push(...await takeShoppingCostsTx(pgTx, key));
      const extra = normalizePurchaseCosts(data.extraCosts === undefined ? planned : data.extraCosts, data.walletId);
      if ('error' in extra) throw new Error(extra.error);

      for (const { walletId, poId, rows: group } of groups.values()) {
        const purchaseId = randomUUID();
        const purchaseData = await createPurchaseTx(pgTx, {
          purchaseId, expenseId: randomUUID(),
          supplierId: data.supplierId || null,
          supplierName: data.supplierName!.trim(),
          items: group.map(g => g.item), date, paymentStatus,
          note: data.note?.trim() || `Dari Daftar Belanja${poId ? ` (${poNumbers.get(poId)})` : ''}`,
          walletId, poId,
          extraCosts: created.length === 0 ? extra.costs : [],
        });
        await pgTx`
          update material_shopping_items set status = 'done', purchase_id = ${purchaseId}, done_at = now(), checked = true
          where id in ${pgTx(group.map(g => g.id))}
        `;
        created.push({ purchaseId, data: purchaseData });
      }
      // Belanja langsung dihitung sebagai penerimaan PO (lihat receivedByMaterial).
      for (const poId of poNumbers.keys()) await recalcPoStatus(pgTx, poId);
    });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : 'Gagal memproses daftar belanja.' }, { status: 400 });
  }

  for (const c of created) {
    try {
      await logHistory(getDb(), {
        entity: 'material-purchases', entityId: c.purchaseId,
        entityLabel: `${data.supplierName!.trim()} - Rp${c.data.total} (Daftar Belanja)`,
        action: 'create', actor: guard, after: c.data,
      });
    } catch (err) {
      console.error('Failed to write history for shopping-list purchase', err);
    }
  }
  revalidateShoppingPdf();
  revalidateTag('admin-materials', { expire: 0 });
  if (created.some(c => c.data.expenseId || c.data.extraCosts)) revalidateTag('admin-expenses', { expire: 0 });
  revalidateTag('admin-analytics', { expire: 0 });
  return Response.json({ id: created[0]?.purchaseId, ids: created.map(c => c.purchaseId), purchases: created.length });
}
