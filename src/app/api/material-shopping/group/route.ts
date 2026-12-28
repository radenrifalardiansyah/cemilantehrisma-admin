import { NextRequest } from 'next/server';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { revalidateShoppingPdf } from '@/lib/shopping-pdf-link';
import { normalizePlannedCosts } from '@/lib/purchase-extra-costs';
import { addShoppingCostsTx, pruneShoppingCostsTx, shoppingListKey, takeShoppingCostsTx, type ShoppingListRef } from '@/lib/purchase-extra-costs-pg';

// Aksi untuk satu daftar belanja (kumpulan item dengan tanggal + supplier yang sama), dikirim
// sebagai daftar id item — hanya item yang masih menunggu (belum diproses) yang terpengaruh.

// Ubah tanggal / supplier / catatan / rencana biaya tambahan satu daftar.
export async function PUT(req: NextRequest) {
  const guard = await requirePermission(req, 'materials', 'edit');
  if (guard instanceof Response) return guard;
  const data = await req.json() as { ids?: string[]; date?: string; supplierId?: string; supplierName?: string; note?: string; extraCosts?: unknown };
  const ids = Array.isArray(data.ids) ? data.ids : [];
  if (ids.length === 0) return Response.json({ error: 'Tidak ada item.' }, { status: 400 });
  if (!data.date || !/^\d{4}-\d{2}-\d{2}$/.test(data.date)) return Response.json({ error: 'Tanggal wajib diisi.' }, { status: 400 });
  const extra = data.extraCosts === undefined ? null : normalizePlannedCosts(data.extraCosts);
  if (extra && 'error' in extra) return Response.json({ error: extra.error }, { status: 400 });
  const date = data.date;
  const supplierId = data.supplierId || null;
  const supplierName = (data.supplierName ?? '').trim().slice(0, 120);
  await getSql().begin(async tx => {
    const old = await tx<ShoppingListRef[]>`
      select shopping_date, supplier_id, supplier_name from material_shopping_items where id in ${tx(ids)} and status = 'pending' for update
    `;
    if (old.length === 0) return;
    await tx`
      update material_shopping_items set
        shopping_date = ${date}, supplier_id = ${supplierId},
        supplier_name = ${supplierName}, note = ${data.note?.trim().slice(0, 200) || null}
      where id in ${tx(ids)} and status = 'pending'
    `;
    // Rencana biaya ikut pindah bersama daftarnya; bila daftar tujuan sudah punya rencana, digabung.
    const stored = [];
    for (const key of new Set(old.map(shoppingListKey))) stored.push(...await takeShoppingCostsTx(tx, key));
    await addShoppingCostsTx(tx, shoppingListKey({ shopping_date: date, supplier_id: supplierId, supplier_name: supplierName }), extra ? extra.costs : stored);
  });
  revalidateShoppingPdf();
  return Response.json({ ok: true });
}

// Hapus satu daftar (semua item yang belum diproses di dalamnya).
export async function DELETE(req: NextRequest) {
  const guard = await requirePermission(req, 'materials', 'delete');
  if (guard instanceof Response) return guard;
  const { ids } = await req.json() as { ids?: string[] };
  if (!Array.isArray(ids) || ids.length === 0) return Response.json({ error: 'Tidak ada item.' }, { status: 400 });
  await getSql().begin(async tx => {
    const gone = await tx<ShoppingListRef[]>`
      delete from material_shopping_items where id in ${tx(ids)} and status = 'pending' returning shopping_date, supplier_id, supplier_name
    `;
    await pruneShoppingCostsTx(tx, gone);
  });
  revalidateShoppingPdf();
  return Response.json({ ok: true });
}
