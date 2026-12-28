import { NextRequest } from 'next/server';
import { randomUUID } from 'crypto';
import { revalidateTag } from 'next/cache';
import { getDb } from '@/lib/firebase-admin';
import { getSql, parseJsonb } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { revalidateShoppingPdf } from '@/lib/shopping-pdf-link';
import { guardWalletBalances } from '@/lib/wallet-balance';
import { invalidPurchaseItemMessage } from '@/lib/validate-items';
import { logHistory } from '@/lib/history';
import { rowToPurchase, type PurchaseRow } from '@/lib/materials-pg';
import { wibDateKey } from '@/lib/date';
import { isValidDueDate } from '@/lib/receivable';
import { parseDueDate } from '@/lib/payables-core';
import { removePurchasePaymentsTx } from '@/lib/purchase-payments';
import { normalizePurchaseCosts, sameCosts } from '@/lib/purchase-extra-costs';
import { receivedByMaterial, recalcPoStatus, type PoRow } from '@/lib/purchase-orders-pg';
import { assertWithinPo, parsePoItems } from '@/lib/shopping-from-po';
import { replacePurchaseCostExpensesTx } from '@/lib/purchase-extra-costs-pg';

type Ctx = { params: Promise<{ id: string }> };

interface PurchaseItem { materialId: string; materialName: string; unit: string; qty: number; price: number }

const itemsKey = (items: PurchaseItem[]) =>
  JSON.stringify(items.map(it => ({ materialId: it.materialId, qty: it.qty, price: it.price })));

// Edit — kalau daftar bahan baku/qty/harga berubah, HANYA diizinkan kalau tidak ada pembelian/produksi
// lain yang menyentuh salah satu bahan baku (lama maupun baru) SETELAH transaksi ini dibuat, supaya
// stok & harga rata-rata (avgCost) bisa dihitung ulang dengan tepat. Kalau cuma ganti supplier/tanggal/
// catatan/status bayar tanpa mengubah barang, selalu boleh (tidak menyentuh stok).
//
// Bahan baku, dokumen pembelian, DAN pengeluaran otomatis (expenses) sekarang sama-sama Postgres
// (Tahap 18b) — digabung jadi SATU transaksi. Kunci baris raw_materials (FOR UPDATE) diambil
// SEBELUM cek "sudah disentuh transaksi lain setelah ini" — itu menyerialkan pembelian/produksi lain
// yang menyentuh material yang sama, menutup celah race yang dulu diandalkan pada auto-retry
// transaksi Firestore.
export async function PUT(req: NextRequest, ctx: Ctx) {
  const guard = await requirePermission(req, 'materials', 'edit');
  if (guard instanceof Response) return guard;
  const { id } = await ctx.params;
  const data = await req.json() as {
    supplierId?: string; supplierName: string; date?: string; note?: string;
    items: PurchaseItem[]; paymentStatus?: 'lunas' | 'belum_lunas'; walletId?: string | null; dueDate?: string | null;
    extraCosts?: unknown; // tidak dikirim = biaya tambahan lama dipertahankan
  };
  const newItems = data.items ?? [];
  if (newItems.length === 0) return Response.json({ error: 'Minimal 1 bahan baku.' }, { status: 400 });
  const itemError = invalidPurchaseItemMessage(newItems);
  if (itemError) return Response.json({ error: itemError }, { status: 400 });
  const newPaymentStatus = data.paymentStatus === 'belum_lunas' ? 'belum_lunas' : 'lunas';
  const date = data.date || wibDateKey(new Date());
  const dueParsed = parseDueDate(data.dueDate);
  if (dueParsed && 'error' in dueParsed) return Response.json({ error: dueParsed.error }, { status: 400 });
  const extra = data.extraCosts === undefined ? null : normalizePurchaseCosts(data.extraCosts, data.walletId);
  if (extra && 'error' in extra) return Response.json({ error: extra.error }, { status: 400 });

  const db = getDb();
  const sql = getSql();
  const newExpenseId = randomUUID();

  let before: ReturnType<typeof rowToPurchase>;
  let purchaseUpdate: Record<string, unknown>;
  let expenseChanged: boolean;

  try {
    ({ before, purchaseUpdate, expenseChanged } = await sql.begin(async pgTx => {
      const [row] = await pgTx<PurchaseRow[]>`select * from material_purchases where id = ${id} for update`;
      if (!row) throw new Error('Pembelian tidak ditemukan.');
      const purchase = rowToPurchase(row);
      if (row.gr_id) throw new Error('Pembelian ini berasal dari Penerimaan Barang (GR) — ubah/batalkan lewat GR-nya supaya status PO ikut benar.');
      if (purchase.voided) throw new Error('Pembelian ini sudah dibatalkan dan tidak bisa diedit.');
      let expenseChangedLocal = false;
      const oldItems = purchase.items;
      const itemsChanged = itemsKey(oldItems) !== itemsKey(newItems);

      // Pembelian yang sudah punya pembayaran/cicilan (hutang supplier): barang & total dikunci karena pengeluaran cicilan
      // sudah tercatat, dan status bayar mengikuti cicilan (bukan dari form). Batalkan cicilannya dulu bila perlu mengubahnya.
      const [{ n: paymentCount }] = await pgTx<{ n: number }[]>`select count(*)::int as n from material_purchase_payments where purchase_id = ${id} and not voided`;
      const hasPayments = paymentCount > 0;
      if (hasPayments && itemsChanged) throw new Error('Pembelian ini sudah punya pembayaran/cicilan — barang & harga tidak bisa diubah. Batalkan pembayarannya dulu lewat tombol Riwayat pembayaran di daftar Pembelian atau di Hutang Supplier.');
      const effectiveStatus = hasPayments ? purchase.paymentStatus : newPaymentStatus;

      // Belanja langsung dari PO (tanpa GR): barang yang diubah tetap tidak boleh melebihi sisa PO.
      const directPoId = row.po_id ?? null;
      if (directPoId && itemsChanged) {
        const [po] = await pgTx<PoRow[]>`select * from purchase_orders where id = ${directPoId} for update`;
        if (po) assertWithinPo(po.po_number, parsePoItems(po.items), await receivedByMaterial(pgTx, directPoId, undefined, id), newItems);
      }

      let itemsWithSubtotal = oldItems.map(it => ({ ...it, subtotal: it.qty * it.price }));
      let total = purchase.total;

      if (itemsChanged) {
        const materialIds = [...new Set([...oldItems.map(it => it.materialId), ...newItems.map(it => it.materialId)])];
        const materialRows = await pgTx<{ id: string; stock_qty: string; avg_cost: string }[]>`
          select id, stock_qty, avg_cost from raw_materials where id in ${pgTx(materialIds)} order by id for update
        `;
        const materialById = new Map(materialRows.map(r => [r.id, r]));
        newItems.forEach(it => { if (!materialById.has(it.materialId)) throw new Error(`Bahan baku "${it.materialName}" tidak ditemukan.`); });

        const [laterPurchaseRows, laterBatchRows] = await Promise.all([
          // Perbandingan lewat subquery (bukan JS Date yang dibaca balik dari `row.created_at`)
          // supaya presisi mikrodetik asli `timestamptz` tidak hilang — postgres.js/JS Date cuma
          // presisi milidetik, jadi meneruskan balik `row.created_at` sebagai parameter bisa
          // membuat baris ITU SENDIRI lolos `created_at > $1` (nilai tersimpan sesungguhnya
          // sedikit lebih besar dari versi yang dibulatkan ke bawah). `id != ${id}` sebagai jaring
          // pengaman tambahan.
          pgTx<{ items: unknown }[]>`select items from material_purchases where created_at > (select created_at from material_purchases where id = ${id}) and id != ${id}`,
          pgTx<{ materials_used: unknown }[]>`select materials_used from production_batches where created_at > (select created_at from material_purchases where id = ${id})`,
        ]);
        const touchedAfter = new Set<string>();
        laterPurchaseRows.forEach(r => {
          ((parseJsonb(r.items) as { materialId: string }[] | null) ?? []).forEach(it => touchedAfter.add(it.materialId));
        });
        laterBatchRows.forEach(r => {
          ((parseJsonb(r.materials_used) as { materialId: string }[] | null) ?? []).forEach(m => touchedAfter.add(m.materialId));
        });
        const blocked = materialIds.filter(mid => touchedAfter.has(mid));
        if (blocked.length > 0) {
          const names = [...oldItems, ...newItems].filter(it => blocked.includes(it.materialId)).map(it => it.materialName);
          throw new Error(`Tidak bisa diedit — bahan baku sudah dibeli/dipakai lagi setelah transaksi ini: ${[...new Set(names)].join(', ')}.`);
        }

        const finalState = new Map<string, { qty: number; avg: number }>();
        materialIds.forEach(mid => {
          const m = materialById.get(mid)!;
          finalState.set(mid, { qty: Number(m.stock_qty) || 0, avg: Number(m.avg_cost) || 0 });
        });

        // Kembalikan dulu efek barang lama, baru terapkan barang baru — persis reversal+forward
        // yang dipakai di DELETE & POST, supaya avgCost tetap konsisten.
        oldItems.forEach(it => {
          const st = finalState.get(it.materialId)!;
          const qty = st.qty - it.qty;
          const avg = qty > 0 ? (st.avg * st.qty - it.qty * it.price) / qty : 0;
          finalState.set(it.materialId, { qty, avg });
        });
        newItems.forEach(it => {
          const st = finalState.get(it.materialId)!;
          const qty = st.qty + it.qty;
          const avg = qty > 0 ? (st.avg * st.qty + it.qty * it.price) / qty : 0;
          finalState.set(it.materialId, { qty, avg });
        });

        for (const mid of materialIds) {
          const st = finalState.get(mid)!;
          await pgTx`update raw_materials set stock_qty = ${Math.max(0, st.qty)}, avg_cost = ${Math.max(0, st.avg)}, updated_at = now() where id = ${mid}`;
        }

        itemsWithSubtotal = newItems.map(it => ({ ...it, subtotal: it.qty * it.price }));
        total = itemsWithSubtotal.reduce((s, it) => s + it.subtotal, 0);
      }

      // Sinkronkan Pengeluaran otomatis dengan status pembayaran & total terbaru. Expense lama
      // dianggap "ada" hanya kalau benar-benar masih ada di database (bisa saja sudah dihapus
      // manual dari menu Pengeluaran) — kalau sudah tidak ada, dibuatkan baru, bukan update
      // yang akan gagal karena baris-nya tidak ada.
      const oldExpenseId = purchase.expenseId;
      const [oldExpenseRow] = oldExpenseId ? await pgTx<{ id: string }[]>`select id from expenses where id = ${oldExpenseId}` : [];
      const oldExpenseExists = !!oldExpenseRow;
      let expenseIdToStore: string | null = oldExpenseExists ? (oldExpenseId ?? null) : null;
      const supplierName = data.supplierName ?? purchase.supplierName ?? '';
      // Dompet dikunci bila sudah ada cicilan (dompet bayar tiap cicilan dipilih saat membayar; ini hanya default).
      const walletId = hasPayments ? (purchase.walletId ?? null) : (data.walletId !== undefined ? data.walletId : (purchase.walletId ?? null));

      // Biaya tambahan boleh diubah walau sudah ada cicilan (bukan bagian hutang). Pengeluarannya selalu ditulis ulang
      // supaya tanggal & nama supplier ikut benar. Satu cek saldo untuk semuanya: yang dinilai hasil akhir tiap dompet.
      const extraCosts = extra ? extra.costs : purchase.extraCosts;
      const hasCosts = extraCosts.length > 0 || purchase.extraCosts.length > 0;
      const guardedWallets = [
        ...(hasPayments ? [] : [purchase.walletId ?? null, walletId]),
        ...[...purchase.extraCosts, ...extraCosts].map(c => c.walletId),
      ];
      if (!hasPayments || hasCosts) await guardWalletBalances(pgTx, guardedWallets, async () => {
        if (hasCosts) {
          expenseChangedLocal = true;
          await replacePurchaseCostExpensesTx(pgTx, { purchaseId: id, supplierName, date, costs: extraCosts });
        }
        if (hasPayments) return;
        if (newPaymentStatus === 'lunas') {
          expenseChangedLocal = true;
          if (oldExpenseExists && oldExpenseId) {
            await pgTx`update expenses set description = ${`Pembelian bahan baku - ${supplierName || 'Tanpa nama'}`}, amount = ${total}, date = ${date}, wallet_id = ${walletId}, updated_at = now() where id = ${oldExpenseId}`;
          } else {
            expenseIdToStore = newExpenseId;
            const itemNames = itemsWithSubtotal.map(it => it.materialName).join(', ');
            await pgTx`
              insert into expenses (id, category, description, amount, date, note, wallet_id, source_type, source_id, created_at, updated_at)
              values (${newExpenseId}, 'Bahan Baku', ${`Pembelian bahan baku - ${supplierName || 'Tanpa nama'}`}, ${total}, ${date}, ${`Otomatis dari pembelian bahan baku (${itemNames})`}, ${walletId}, 'material-purchase', ${id}, now(), now())
            `;
          }
        } else if (oldExpenseExists && oldExpenseId) {
          expenseChangedLocal = true;
          await pgTx`delete from expenses where id = ${oldExpenseId}`;
          expenseIdToStore = null;
        }
      });

      // Jatuh tempo hanya bermakna untuk hutang; tanpa cicilan, pembelian lunas membuangnya. Tidak dikirim = tetap.
      const dueDateToStore = !hasPayments && effectiveStatus !== 'belum_lunas' ? null : (dueParsed ? dueParsed.value : (row.due_date ?? null));
      const purchaseUpdateLocal = {
        supplierId: data.supplierId ?? null, supplierName, items: itemsWithSubtotal, total, date,
        paymentStatus: effectiveStatus, dueDate: dueDateToStore, expenseId: expenseIdToStore, note: data.note ?? '', walletId, extraCosts,
      };
      await pgTx`
        update material_purchases set
          supplier_id = ${data.supplierId ?? null}, supplier_name = ${supplierName},
          items = ${JSON.stringify(itemsWithSubtotal)}, total = ${total}, date = ${date},
          payment_status = ${effectiveStatus}, due_date = ${dueDateToStore}, expense_id = ${expenseIdToStore}, note = ${data.note ?? ''},
          wallet_id = ${walletId}, updated_at = now()
        where id = ${id}
      `;
      if (!sameCosts(extraCosts, purchase.extraCosts)) await pgTx`update material_purchases set extra_costs = ${JSON.stringify(extraCosts)} where id = ${id}`;
      if (directPoId && itemsChanged) await recalcPoStatus(pgTx, directPoId);
      return { before: purchase, purchaseUpdate: purchaseUpdateLocal, expenseChanged: expenseChangedLocal };
    }));
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : 'Gagal menyimpan perubahan.' }, { status: 400 });
  }

  try {
    await logHistory(db, {
      entity: 'material-purchases',
      entityId: id,
      entityLabel: `${(purchaseUpdate.supplierName as string) || 'Tanpa nama'} - Rp${purchaseUpdate.total}`,
      action: 'update',
      actor: guard,
      before,
      after: { ...before, ...purchaseUpdate },
    });
  } catch (err) {
    console.error('Failed to write history for material purchase update', err);
  }
  // Pembelian yang berasal dari Daftar Belanja: samakan qty & harga item daftar dengan hasil edit,
  // supaya tab Daftar Belanja tidak menampilkan angka lama. Best-effort — gagal di sini tidak
  // boleh membatalkan edit pembelian yang sudah tersimpan.
  try {
    for (const it of newItems) {
      await sql`
        update material_shopping_items set qty = ${it.qty}, price = ${it.price}
        where id = (select id from material_shopping_items where purchase_id = ${id} and material_id = ${it.materialId} order by created_at limit 1)
      `;
    }
  } catch (err) {
    console.error('Failed to sync shopping list items for purchase edit', err);
  }
  revalidateShoppingPdf();
  revalidateTag('admin-materials', { expire: 0 });
  if (expenseChanged) revalidateTag('admin-expenses', { expire: 0 });
  revalidateTag('admin-analytics', { expire: 0 });

  return Response.json({ ok: true });
}

// Hapus — HANYA diizinkan kalau tidak ada pembelian/produksi lain yang menyentuh salah satu bahan
// baku di transaksi ini SETELAH transaksi ini dibuat. Kalau aman, stok & harga rata-rata (avgCost)
// tiap bahan baku dikembalikan persis seperti sebelum pembelian ini, dan Pengeluaran otomatisnya
// (kalau ada) ikut dihapus — semuanya dalam satu transaksi Postgres (Tahap 18b).
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const guard = await requirePermission(req, 'materials', 'delete');
  if (guard instanceof Response) return guard;
  const { id } = await ctx.params;
  const db = getDb();
  const sql = getSql();

  let before: ReturnType<typeof rowToPurchase>;
  let expenseDeleted: boolean;

  try {
    ({ before, expenseDeleted } = await sql.begin(async pgTx => {
      const [row] = await pgTx<PurchaseRow[]>`select * from material_purchases where id = ${id} for update`;
      if (!row) throw new Error('Pembelian tidak ditemukan.');
      const purchase = rowToPurchase(row);
      if (row.gr_id) throw new Error('Pembelian ini berasal dari Penerimaan Barang (GR) — ubah/batalkan lewat GR-nya supaya status PO ikut benar.');
      let deleted = false;
      const directPoId = !purchase.voided && row.po_id ? row.po_id : null;
      if (directPoId) await pgTx`select id from purchase_orders where id = ${directPoId} for update`;
      // Pembelian yang sudah di-void stoknya SUDAH dikembalikan oleh route void (atau sengaja
      // dibiarkan kalau reversal-nya dilewati) — jangan dikembalikan lagi di sini, cukup hapus
      // barisnya. Tanpa ini, stok bahan baku berkurang dua kali.
      const items = purchase.voided ? [] : purchase.items;

      const materialIds = items.map(it => it.materialId);
      const materialRows = materialIds.length > 0
        ? await pgTx<{ id: string; stock_qty: string; avg_cost: string }[]>`select id, stock_qty, avg_cost from raw_materials where id in ${pgTx(materialIds)} order by id for update`
        : [];
      const materialById = new Map(materialRows.map(r => [r.id, r]));

      // Perbandingan lewat subquery, bukan JS Date `row.created_at` — lihat komentar sama di PUT.
      const [laterPurchaseRows, laterBatchRows] = await Promise.all([
        pgTx<{ items: unknown }[]>`select items from material_purchases where created_at > (select created_at from material_purchases where id = ${id}) and id != ${id}`,
        pgTx<{ materials_used: unknown }[]>`select materials_used from production_batches where created_at > (select created_at from material_purchases where id = ${id})`,
      ]);
      const touchedAfter = new Set<string>();
      laterPurchaseRows.forEach(r => {
        ((parseJsonb(r.items) as { materialId: string }[] | null) ?? []).forEach(it => touchedAfter.add(it.materialId));
      });
      laterBatchRows.forEach(r => {
        ((parseJsonb(r.materials_used) as { materialId: string }[] | null) ?? []).forEach(m => touchedAfter.add(m.materialId));
      });
      const blockedNames = items.filter(it => touchedAfter.has(it.materialId)).map(it => it.materialName);
      if (blockedNames.length > 0) {
        throw new Error(`Tidak bisa dihapus — bahan baku sudah dibeli/dipakai lagi setelah transaksi ini: ${blockedNames.join(', ')}.`);
      }

      // State berjalan per bahan baku, dibalik dari baris terakhir — bahan yang sama bisa muncul di
      // lebih dari satu baris, jadi tiap reversal harus melihat hasil reversal sebelumnya.
      const state = new Map([...materialById].map(([mid, m]) => [mid, { qty: Number(m.stock_qty) || 0, avg: Number(m.avg_cost) || 0 }]));
      for (const it of [...items].reverse()) {
        const st = state.get(it.materialId);
        if (!st) continue;
        const qty = st.qty - it.qty;
        // Kebalikan dari rumus rata-rata tertimbang saat pembelian: curAvg = (oldQty*oldAvg + qty*price) / curQty
        const avg = qty > 0 ? (st.avg * st.qty - it.qty * it.price) / qty : 0;
        state.set(it.materialId, { qty, avg });
      }
      for (const [mid, st] of state) {
        await pgTx`update raw_materials set stock_qty = ${Math.max(0, st.qty)}, avg_cost = ${Math.max(0, st.avg)}, updated_at = now() where id = ${mid}`;
      }

      if (purchase.expenseId) {
        const [expenseRow] = await pgTx<{ id: string }[]>`select id from expenses where id = ${purchase.expenseId}`;
        if (expenseRow) {
          await pgTx`delete from expenses where id = ${purchase.expenseId}`;
          deleted = true;
        }
      }

      // Cicilan hutang supplier: pengeluarannya dihapus dan barisnya dibuang sebelum pembelian dihapus (FK restrict).
      const paid = await removePurchasePaymentsTx(pgTx, id, 'delete');
      if (paid.count > 0) deleted = true;
      if (purchase.extraCosts.length > 0) {
        await replacePurchaseCostExpensesTx(pgTx, { purchaseId: id, supplierName: purchase.supplierName, date: purchase.date, costs: [] });
        deleted = true;
      }

      await pgTx`delete from material_purchases where id = ${id}`;
      if (directPoId) await recalcPoStatus(pgTx, directPoId);
      return { before: purchase, expenseDeleted: deleted };
    }));
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : 'Gagal menghapus pembelian.' }, { status: 400 });
  }

  try {
    await logHistory(db, {
      entity: 'material-purchases',
      entityId: id,
      entityLabel: `${before.supplierName?.trim() || 'Tanpa nama'} - Rp${before.total}`,
      action: 'delete',
      actor: guard,
      before,
    });
  } catch (err) {
    console.error('Failed to write history for material purchase delete', err);
  }
  revalidateShoppingPdf();
  revalidateTag('admin-materials', { expire: 0 });
  if (expenseDeleted) revalidateTag('admin-expenses', { expire: 0 });
  revalidateTag('admin-analytics', { expire: 0 });

  return Response.json({ ok: true });
}

// Ubah HANYA jatuh tempo hutang — boleh juga untuk pembelian dari GR (yang tidak bisa diedit penuh di sini). Body: { dueDate: 'yyyy-mm-dd' | null }.
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const guard = await requirePermission(req, 'materials', 'edit');
  if (guard instanceof Response) return guard;
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({})) as { dueDate?: unknown };
  if (body.dueDate === undefined) return Response.json({ error: 'dueDate wajib dikirim (yyyy-mm-dd atau null).' }, { status: 400 });
  const parsed = parseDueDate(body.dueDate);
  if (parsed && 'error' in parsed) return Response.json({ error: parsed.error }, { status: 400 });
  const dueDate = parsed && 'value' in parsed ? parsed.value : null;
  if (dueDate !== null && !isValidDueDate(dueDate)) return Response.json({ error: 'Tanggal jatuh tempo tidak valid.' }, { status: 400 });

  const sql = getSql();
  let before: ReturnType<typeof rowToPurchase>;
  try {
    before = await sql.begin(async pgTx => {
      const [row] = await pgTx<PurchaseRow[]>`select * from material_purchases where id = ${id} for update`;
      if (!row) throw new Error('Pembelian tidak ditemukan.');
      if (row.voided) throw new Error('Pembelian ini sudah dibatalkan.');
      if (row.payment_status === 'lunas') throw new Error('Pembelian ini sudah lunas — jatuh tempo tidak berlaku.');
      await pgTx`update material_purchases set due_date = ${dueDate}, updated_at = now() where id = ${id}`;
      // Pembelian dari GR: samakan jatuh tempo di GR-nya supaya tampilan GR tidak menyimpang.
      if (row.gr_id) await pgTx`update goods_receipts set due_date = ${dueDate}, updated_at = now() where id = ${row.gr_id}`;
      return rowToPurchase(row);
    });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : 'Gagal mengubah jatuh tempo.' }, { status: 400 });
  }
  try {
    await logHistory(getDb(), {
      entity: 'material-purchases', entityId: id,
      entityLabel: `${before.supplierName?.trim() || 'Tanpa nama'} - Rp${before.total}`,
      action: 'update', actor: guard, before, after: { ...before, dueDate },
    });
  } catch (err) {
    console.error('Failed to write history for material purchase due date', err);
  }
  revalidateTag('admin-materials', { expire: 0 });
  return Response.json({ ok: true });
}
