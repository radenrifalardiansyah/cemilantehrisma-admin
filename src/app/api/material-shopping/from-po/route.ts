import { NextRequest } from 'next/server';
import { randomUUID } from 'crypto';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { revalidateShoppingPdf } from '@/lib/shopping-pdf-link';
import { loadReceivedByPo, receivedByMaterial, type PoRow } from '@/lib/purchase-orders-pg';
import { SHOPPABLE_PO_STATUSES, availableForShopping, lockShoppablePoTx, parsePoItems, pendingInShopping } from '@/lib/shopping-from-po';

// PO bahan baku yang masih punya sisa untuk dibelanjakan (dipesan - diterima - sudah ada di Daftar Belanja).
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, 'materials', 'view');
  if (guard instanceof Response) return guard;
  const poGuard = await requirePermission(req, 'purchase-orders', 'view');
  if (poGuard instanceof Response) return poGuard;
  const sql = getSql();
  const [pos, received, waitingRows] = await Promise.all([
    sql<PoRow[]>`select * from purchase_orders where status in ${sql(SHOPPABLE_PO_STATUSES)} order by date desc, created_at desc`,
    loadReceivedByPo(sql),
    sql<{ po_id: string; material_id: string; qty: string }[]>`
      select po_id, material_id, sum(qty) as qty from material_shopping_items where po_id is not null and status = 'pending' group by po_id, material_id
    `,
  ]);
  const waiting = new Map<string, Map<string, number>>();
  for (const w of waitingRows) waiting.set(w.po_id, (waiting.get(w.po_id) ?? new Map()).set(w.material_id, Number(w.qty)));
  return Response.json({
    purchaseOrders: pos.flatMap(p => {
      const items = availableForShopping(parsePoItems(p.items), new Map(Object.entries(received.get(p.id) ?? {})), waiting.get(p.id) ?? new Map());
      return items.length === 0 ? [] : [{ id: p.id, poNumber: p.po_number, supplierName: p.supplier_name, date: p.date, expectedDate: p.expected_date, items }];
    }),
  });
}

// Salin sisa item satu PO ke Daftar Belanja (supplier & harga dari PO). Belum mengubah stok/keuangan/status PO.
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, 'materials', 'create');
  if (guard instanceof Response) return guard;
  const poGuard = await requirePermission(req, 'purchase-orders', 'view');
  if (poGuard instanceof Response) return poGuard;
  const data = await req.json() as { poId?: string; date?: string; items?: { materialId: string; qty: number }[] };
  const items = Array.isArray(data.items) ? data.items : [];
  if (!data.poId) return Response.json({ error: 'Pilih PO dulu.' }, { status: 400 });
  if (!data.date || !/^\d{4}-\d{2}-\d{2}$/.test(data.date)) return Response.json({ error: 'Tanggal wajib diisi.' }, { status: 400 });
  if (items.length === 0) return Response.json({ error: 'Pilih minimal 1 bahan baku.' }, { status: 400 });
  if (new Set(items.map(i => i.materialId)).size !== items.length) return Response.json({ error: 'Ada bahan baku yang dikirim dua kali.' }, { status: 400 });
  const { poId, date } = data;
  try {
    await getSql().begin(async pgTx => {
      const po = await lockShoppablePoTx(pgTx, poId);
      const available = new Map(availableForShopping(parsePoItems(po.items), await receivedByMaterial(pgTx, poId), await pendingInShopping(pgTx, poId)).map(i => [i.materialId, i]));
      for (const it of items) {
        const qty = Number(it.qty);
        const av = available.get(it.materialId);
        if (!av) throw new Error('Ada bahan yang sudah diterima atau sudah ada di Daftar Belanja. Muat ulang daftar PO.');
        if (!Number.isFinite(qty) || qty <= 0) throw new Error(`Qty "${av.materialName}" harus lebih dari 0.`);
        if (qty > av.qty + 1e-9) throw new Error(`Qty "${av.materialName}" melebihi sisa ${po.po_number} (${av.qty} ${av.unit}).`);
        await pgTx`
          insert into material_shopping_items (id, material_id, qty, price, note, shopping_date, supplier_id, supplier_name, created_by, po_id)
          values (${randomUUID()}, ${it.materialId}, ${qty}, ${av.price > 0 ? av.price : null}, ${null}, ${date}, ${po.supplier_id}, ${po.supplier_name.trim().slice(0, 120)}, ${guard.username}, ${poId})
        `;
      }
    });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : 'Gagal mengambil item PO.' }, { status: 400 });
  }
  revalidateShoppingPdf();
  return Response.json({ created: items.length });
}
