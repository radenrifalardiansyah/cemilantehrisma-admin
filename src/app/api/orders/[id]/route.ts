import { randomUUID } from 'crypto';
import { NextRequest, after } from 'next/server';
import { revalidateTag } from 'next/cache';
import { getDb } from '@/lib/firebase-admin';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { invalidQtyMessage } from '@/lib/validate-items';
import { restoreOrderStockInTxPg } from '@/lib/order-stock-pg';
import { readProductsForDeltasPg, readWarehouseShortagesPg, applyStockDeltaPg, writeStockLedgerEntryPg } from '@/lib/stock-pg';
import { logHistory } from '@/lib/history';
import { getSettings } from '@/lib/settings-pg';
import { revalidateStorefront, revalidateProductStock } from '@/lib/revalidate';
import { rowToOrder, syncInvoicePaymentStatus, OrderRow } from '@/lib/orders-pg';
import { notifyProductLowStock } from '@/lib/low-stock';
import { isValidDueDate } from '@/lib/receivable';
import { paidAmountOf } from '@/lib/order-payments-pg';
import { voidStoreConsignSaleForOrder } from '@/lib/store-consign';
import { orderClosingLock } from '@/lib/closing';
import { guardWalletBalances } from '@/lib/wallet-balance';
import { lockOrderWallet } from '@/lib/order-wallet-guard';
import { applyOrderCancellationInTx, toRestorable } from '@/lib/order-cancel';
import { hasFulfillmentKeys, validateFulfillmentUpdate } from '@/lib/order-fulfillment';
import { enforcePoQuotaForEdit, PoIssueError, type KasirPoItem } from '@/lib/po-periods-pg';

type Ctx = { params: Promise<{ id: string }> };

interface OrderItemInput { productId?: string; name: string; weight: string; qty: number; price: number; subtotal: number; costPrice?: number }
interface OrderEditInput {
  customerName: string; customerPhone?: string; items: OrderItemInput[];
  subtotal: number; discount?: { amount: number; label: string }; total: number;
  paymentMethod?: 'cash' | 'transfer' | 'qris' | 'kredit';
  amountPaid?: number; changeAmount?: number;
  transferBank?: string; transferAmount?: number; transferProofUrl?: string;
  paymentStatus?: 'lunas' | 'belum_lunas'; note?: string;
  date?: string; transactionAt?: string; walletId?: string | null;
  // yyyy-mm-dd; string kosong = hapus jatuh tempo.
  dueDate?: string;
}

// Kegagalan yang diketahui (bukan/sudah dibatalkan, stok kurang) — dilempar dari dalam transaksi
// supaya bisa dibedakan dari error tak terduga dan diterjemahkan ke status HTTP yang tepat, sama
// pola dengan TransferValidationError di wallet-transfers/route.ts.
class OrderNotFoundError extends Error {}
class OrderValidationError extends Error {}

function qtyByProduct(items: OrderItemInput[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const it of items) {
    if (!it.productId || !it.qty) continue;
    map.set(it.productId, (map.get(it.productId) ?? 0) + it.qty);
  }
  return map;
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const guard = await requirePermission(req, 'orders', 'edit');
  if (guard instanceof Response) return guard;
  const { id } = await ctx.params;
  const body = await req.json() as { status?: string; paymentStatus?: string; walletId?: string | null; rejectProof?: boolean; items?: OrderItemInput[] } & Partial<OrderEditInput>;
  const qtyError = invalidQtyMessage(body.items);
  if (qtyError) return Response.json({ error: qtyError }, { status: 400 });
  const db = getDb();
  const sql = getSql();

  // Order dan stok sekarang sama-sama di Postgres (Tahap 9-12 Fase 2 — lihat plan
  // gleaming-wondering-quokka.md), jadi satu transaksi (`sql.begin`) sudah cukup — baris order
  // dikunci (`for update`) di awal, jadi tidak perlu lagi baca-ulang "fresh" di tengah untuk cegah
  // race seperti versi Firestore sebelumnya, dan tidak ada lagi kompensasi cross-database.
  if (Array.isArray(body.items)) {
    if (hasFulfillmentKeys(body)) return Response.json({ error: 'Status layanan tidak boleh digabung dengan edit item.' }, { status: 400 });
    const data = body as OrderEditInput;
    let txResult: { orderBefore: ReturnType<typeof rowToOrder>; orderAfter: Record<string, unknown>; stockDeltas: Map<string, number> };

    try {
      txResult = await sql.begin(async pgTx => {
        const [orderRow] = await pgTx<OrderRow[]>`select * from orders where id = ${id} for update`;
        if (!orderRow) throw new OrderNotFoundError('Pesanan tidak ditemukan.');
        const order = rowToOrder(orderRow);
        if (order.status === 'dibatalkan') throw new OrderValidationError('Pesanan yang sudah dibatalkan tidak bisa diedit.');
        // Pesanan yang sudah masuk Closing (atau salah satu cicilannya) terkunci — nilai/status/tanggalnya tidak boleh berubah.
        const closingLock = await orderClosingLock(pgTx, id);
        if (closingLock) throw new OrderValidationError(closingLock);
        const moneyWallet = await lockOrderWallet(pgTx, order);
        const [withConsign] = await pgTx`select 1 from stall_sales where order_id = ${id} and status = 'paid' limit 1`;
        if (withConsign) throw new OrderValidationError('Pesanan ini memuat barang titipan — item tidak bisa diedit. Batalkan pesanan lalu buat ulang.');
        // Pesanan PO berperiode: edit item tidak boleh melampaui kuota (dihitung tanpa pesanan ini), tidak boleh
        // memuat produk di luar periode, dan harga item PO mengikuti price_override. Dijalankan sebelum cek
        // pembayaran karena harga PO bisa mengubah subtotal/total.
        if (order.poPeriodId) {
          const po = await enforcePoQuotaForEdit(pgTx, order.poPeriodId, (order.items as OrderItemInput[]) ?? [], data.items as unknown as KasirPoItem[]);
          data.items = po.items as unknown as OrderItemInput[];
          if (po.priceChanged) {
            const sub = data.items.reduce((sum, it) => sum + (Number(it.price) || 0) * (Number(it.qty) || 0), 0);
            const discountAmount = data.discount !== undefined ? Number(data.discount?.amount) || 0 : Number((order.discount as { amount?: number } | null)?.amount) || 0;
            data.subtotal = sub;
            data.total = Math.max(0, sub - discountAmount);
          }
        }
        // Pesanan yang sudah menerima cicilan: status/metode bayar hanya berubah lewat pembayaran
        // (Catat Pembayaran), dan total tidak boleh di bawah uang yang sudah diterima.
        const paidSoFar = await paidAmountOf(pgTx, id);
        if (paidSoFar > 0) {
          if (data.paymentMethod !== undefined && data.paymentMethod !== 'kredit') {
            throw new OrderValidationError('Pesanan ini sudah ada pembayaran cicilan — metode bayar tidak bisa diubah dari Kredit.');
          }
          if (data.paymentStatus !== undefined && data.paymentStatus !== order.paymentStatus) {
            throw new OrderValidationError('Pesanan ini sudah ada pembayaran cicilan — ubah status lewat Catat Pembayaran / batalkan pembayarannya.');
          }
          if (data.total !== undefined && data.total < paidSoFar) {
            throw new OrderValidationError(`Total baru di bawah uang yang sudah diterima (Rp${paidSoFar.toLocaleString('id-ID')}) — batalkan sebagian pembayaran dulu.`);
          }
        }

        // Pertahankan snapshot HPP (costPrice) tiap item lama — costPrice produk adalah rata-rata
        // bergerak, jadi baris yang qty/harganya diedit tetap pakai costPrice lama; hanya baris
        // produk yang BENAR-BENAR baru yang costPrice-nya diambil dari HPP produk saat ini.
        const oldCostByProductId = new Map<string, number>();
        (order.items as OrderItemInput[]).forEach(it => {
          if (it.productId) oldCostByProductId.set(it.productId, Number(it.costPrice) || 0);
        });
        const newProductIds = [...new Set(
          data.items.map(it => it.productId).filter((pid): pid is string => !!pid && !oldCostByProductId.has(pid)),
        )];
        const freshCostRows = newProductIds.length > 0
          ? await pgTx<{ id: string; cost_price: string | null }[]>`select id, cost_price from products where id in ${pgTx(newProductIds)}`
          : [];
        const freshCostByProductId = new Map(freshCostRows.map(r => [r.id, r.cost_price != null ? Number(r.cost_price) : 0]));

        const stockCut = order.stockCut === true || (order.source === 'kasir' && order.stockCut === undefined);
        const deltas = new Map<string, number>();
        if (stockCut) {
          const oldQty = qtyByProduct((order.items as OrderItemInput[]) ?? []);
          const newQty = qtyByProduct(data.items);
          const productIds = new Set([...oldQty.keys(), ...newQty.keys()]);
          for (const pid of productIds) {
            const delta = (newQty.get(pid) ?? 0) - (oldQty.get(pid) ?? 0);
            if (delta !== 0) deltas.set(pid, delta);
          }
        }

        if (deltas.size > 0) {
          // qtyByProduct delta di atas positif = lebih banyak dipesan = stok berkurang, jadi
          // dibalik tandanya untuk dipakai sebagai delta stok (negatif = keluar).
          const stockDeltas = new Map([...deltas].map(([pid, d]) => [pid, -d] as [string, number]));
          const { products, shortages } = await readProductsForDeltasPg(pgTx, stockDeltas);
          if (shortages.length > 0) throw new OrderValidationError(`Stok tidak cukup: ${shortages.join(', ')}`);
          const wsShortages = await readWarehouseShortagesPg(pgTx, order.warehouseId, stockDeltas, new Map([...products].map(([pid, p]) => [pid, p.name])));
          if (wsShortages.length > 0) throw new OrderValidationError(`Stok gudang tidak cukup: ${wsShortages.join(', ')}`);
          for (const [pid, stockDelta] of stockDeltas) {
            const product = products.get(pid)!;
            await applyStockDeltaPg(pgTx, { productId: pid, product, warehouseId: order.warehouseId, delta: stockDelta });
            await writeStockLedgerEntryPg(pgTx, {
              productId: pid, productName: product.name, warehouseId: order.warehouseId, warehouseName: order.warehouseName,
              type: stockDelta < 0 ? 'out' : 'in', qty: stockDelta,
              note: `Edit pesanan ${order.invoiceNo ?? ''}`,
            });
          }
        }

        const items = data.items.map(it => ({
          ...it,
          subtotal: it.price * it.qty,
          costPrice: it.productId ? (oldCostByProductId.get(it.productId) ?? freshCostByProductId.get(it.productId) ?? 0) : 0,
        }));

        const updateCols: Record<string, unknown> = { items: JSON.stringify(items), updated_at: new Date() };
        // Kredit → cash/transfer/qris: uang diterima sekarang, jadi lunas — kecuali pemanggil menentukan status sendiri.
        if (data.paymentStatus === undefined && order.paymentMethod === 'kredit' && data.paymentMethod !== undefined && data.paymentMethod !== 'kredit') {
          data.paymentStatus = 'lunas';
        }
        if (data.customerName !== undefined) updateCols.customer_name = data.customerName;
        if (data.customerPhone !== undefined) updateCols.customer_phone = data.customerPhone;
        if (data.subtotal !== undefined) updateCols.subtotal = data.subtotal;
        if (data.discount !== undefined) updateCols.discount = data.discount ? JSON.stringify(data.discount) : null;
        if (data.total !== undefined) updateCols.total = data.total;
        if (data.paymentMethod !== undefined) updateCols.payment_method = data.paymentMethod;
        if (data.amountPaid !== undefined) updateCols.amount_paid = data.amountPaid;
        if (data.changeAmount !== undefined) updateCols.change_amount = data.changeAmount;
        if (data.transferBank !== undefined) updateCols.transfer_bank = data.transferBank;
        if (data.transferAmount !== undefined) updateCols.transfer_amount = data.transferAmount;
        if (data.transferProofUrl !== undefined) updateCols.transfer_proof_url = data.transferProofUrl;
        if (data.paymentStatus !== undefined) updateCols.payment_status = data.paymentStatus;
        if (data.note !== undefined) updateCols.note = data.note;
        if (data.walletId !== undefined) updateCols.wallet_id = data.walletId;
        if (data.date !== undefined) updateCols.date = data.date;
        if (data.dueDate !== undefined) {
          if (data.dueDate !== '' && !isValidDueDate(data.dueDate)) throw new OrderValidationError('Format jatuh tempo tidak valid.');
          updateCols.due_date = data.dueDate || null;
        }
        if (data.transactionAt !== undefined) updateCols.created_at = new Date(data.transactionAt);

        if (paidSoFar > 0 && data.total !== undefined) {
          updateCols.payment_status = paidSoFar >= data.total ? 'lunas' : 'belum_lunas';
        }
        // Tanggal pelunasan untuk pesanan tanpa cicilan (dasar tanggal bayar di Closing): isi saat berubah jadi lunas, kosongkan saat kembali belum lunas.
        const nextPaymentStatus = (updateCols.payment_status as string | undefined) ?? order.paymentStatus;
        if (paidSoFar === 0 && nextPaymentStatus !== order.paymentStatus) updateCols.paid_at = nextPaymentStatus === 'lunas' ? new Date() : null;

        // Total turun / jadi belum lunas / pindah dompet = uang keluar dari dompet lama: tolak bila saldonya jadi minus.
        await guardWalletBalances(pgTx, [moneyWallet], async () => {
          await pgTx`update orders set ${pgTx(updateCols, ...Object.keys(updateCols))} where id = ${id}`;
        });
        const stockDeltas = new Map([...deltas].map(([pid, d]) => [pid, -d] as [string, number]));
        return { orderBefore: order, orderAfter: { ...order, ...updateCols, items }, stockDeltas };
      });
    } catch (err) {
      if (err instanceof OrderNotFoundError) return Response.json({ error: err.message }, { status: 404 });
      if (err instanceof OrderValidationError) return Response.json({ error: err.message }, { status: 400 });
      if (err instanceof PoIssueError) return Response.json({ error: err.message, code: 'po_issue', items: err.items }, { status: 409 });
      return Response.json({ error: err instanceof Error ? err.message : 'Gagal menyimpan perubahan.' }, { status: 400 });
    }

    try {
      await logHistory(db, {
        entity: 'orders', entityId: id, entityLabel: `Pesanan ${txResult.orderBefore.invoiceNo ?? id}`,
        action: 'update', actor: guard, before: txResult.orderBefore, after: txResult.orderAfter,
      });
    } catch (err) {
      console.error('Failed to write history for order edit', err);
    }
    await syncInvoicePaymentStatus(sql, txResult.orderBefore.invoiceNo, data.paymentStatus);
    revalidateProductStock();
    await notifyProductLowStock(db, txResult.stockDeltas, guard, `edit pesanan ${txResult.orderBefore.invoiceNo ?? ''}`.trim());
    revalidateTag('admin-analytics', { expire: 0 });
    return Response.json({ ok: true });
  }

  // Status layanan/pengiriman pesanan website (diproses/dikirim/siap diambil). Jalur terpisah: hanya
  // menyentuh 3 kolom fulfillment — TIDAK memotong stok dan tidak mengubah nilai uang/status pesanan,
  // jadi kunci Closing (orderClosingLock) sengaja tidak dicek di sini. Tidak boleh digabung dengan status/pembayaran.
  if (hasFulfillmentKeys(body)) {
    if (body.status !== undefined || body.paymentStatus !== undefined || body.walletId !== undefined) {
      return Response.json({ error: 'Status layanan harus diubah terpisah dari status pesanan/pembayaran.' }, { status: 400 });
    }
    let fulfillmentBefore: ReturnType<typeof rowToOrder>;
    let columns: { fulfillment_status: string; shipping_courier: string | null; tracking_no: string | null };
    try {
      ({ before: fulfillmentBefore, columns } = await sql.begin(async pgTx => {
        const [orderRow] = await pgTx<OrderRow[]>`select * from orders where id = ${id} for update`;
        if (!orderRow) throw new OrderNotFoundError('Pesanan tidak ditemukan.');
        const order = rowToOrder(orderRow);
        const result = validateFulfillmentUpdate(
          { source: order.source, status: order.status, deliveryMethod: order.deliveryMethod, fulfillmentStatus: order.fulfillmentStatus, paymentStatus: order.paymentStatus },
          body as { fulfillmentStatus?: unknown; shippingCourier?: unknown; trackingNo?: unknown },
        );
        if (!result.ok) throw new OrderValidationError(result.error);
        const updateCols: Record<string, unknown> = { ...result.columns, updated_at: new Date() };
        await pgTx`update orders set ${pgTx(updateCols, ...Object.keys(updateCols))} where id = ${id}`;
        return { before: order, columns: result.columns };
      }));
    } catch (err) {
      if (err instanceof OrderNotFoundError) return Response.json({ error: err.message }, { status: 404 });
      if (err instanceof OrderValidationError) return Response.json({ error: err.message }, { status: 400 });
      return Response.json({ error: err instanceof Error ? err.message : 'Gagal memperbarui status layanan.' }, { status: 400 });
    }
    try {
      await logHistory(db, {
        entity: 'orders', entityId: id, entityLabel: `Pesanan ${fulfillmentBefore.invoiceNo ?? id}`,
        action: 'update', actor: guard, before: fulfillmentBefore,
        after: { fulfillmentStatus: columns.fulfillment_status, shippingCourier: columns.shipping_courier, trackingNo: columns.tracking_no },
      });
    } catch (err) {
      console.error('Failed to write history for order fulfillment update', err);
    }
    return Response.json({ ok: true });
  }

  // Tolak bukti transfer pelanggan (pesanan website): kosongkan bukti saja (metode/bank dibiarkan: itu pilihan pelanggan saat checkout) supaya pelanggan kembali
  // melihat "belum bayar". Hanya untuk pesanan aktif, belum lunas, tanpa cicilan, dan belum masuk Closing.
  if (body.rejectProof === true) {
    if (body.status !== undefined || body.paymentStatus !== undefined || body.walletId !== undefined) {
      return Response.json({ error: 'Tolak bukti harus dilakukan terpisah dari perubahan status.' }, { status: 400 });
    }
    let proofBefore: ReturnType<typeof rowToOrder>;
    try {
      proofBefore = await sql.begin(async pgTx => {
        const [orderRow] = await pgTx<OrderRow[]>`select * from orders where id = ${id} for update`;
        if (!orderRow) throw new OrderNotFoundError('Pesanan tidak ditemukan.');
        const order = rowToOrder(orderRow);
        if (order.status === 'dibatalkan') throw new OrderValidationError('Pesanan yang sudah dibatalkan tidak bisa diubah.');
        if (order.paymentStatus === 'lunas') throw new OrderValidationError('Pesanan sudah lunas — bukti tidak bisa ditolak.');
        if (!order.transferProofUrl) throw new OrderValidationError('Pesanan ini tidak punya bukti transfer.');
        const closingLock = await orderClosingLock(pgTx, id);
        if (closingLock) throw new OrderValidationError(closingLock);
        if (await paidAmountOf(pgTx, id) > 0) throw new OrderValidationError('Pesanan ini sudah ada pembayaran cicilan — bukti tidak bisa ditolak.');
        await pgTx`update orders set transfer_proof_url = null, updated_at = ${new Date()} where id = ${id}`;
        return order;
      });
    } catch (err) {
      if (err instanceof OrderNotFoundError) return Response.json({ error: err.message }, { status: 404 });
      if (err instanceof OrderValidationError) return Response.json({ error: err.message }, { status: 400 });
      return Response.json({ error: err instanceof Error ? err.message : 'Gagal menolak bukti.' }, { status: 400 });
    }
    try {
      await logHistory(db, {
        entity: 'orders', entityId: id, entityLabel: `Pesanan ${proofBefore.invoiceNo ?? id}`,
        action: 'update', actor: guard, before: proofBefore,
        after: { transferProofUrl: null, note: 'Bukti transfer ditolak admin' },
      });
    } catch (err) {
      console.error('Failed to write history for order proof rejection', err);
    }
    revalidateTag('admin-analytics', { expire: 0 });
    return Response.json({ ok: true });
  }

  // Update status/paymentStatus saja (batalkan, tandai selesai, tandai lunas)
  const { status, paymentStatus, walletId } = body;
  // Hanya status yang dikenali — status sembarang (typo) membuat pesanan lepas dari semua filter,
  // dan 'selesai' memicu pemotongan stok.
  if (status !== undefined && !['baru', 'selesai', 'dibatalkan'].includes(status)) {
    return Response.json({ error: 'Status pesanan tidak valid.' }, { status: 400 });
  }
  if (paymentStatus !== undefined && !['lunas', 'belum_lunas'].includes(paymentStatus)) {
    return Response.json({ error: 'Status pembayaran tidak valid.' }, { status: 400 });
  }
  let statusResult: { orderBefore: ReturnType<typeof rowToOrder>; stockTouched: boolean; stockDeltas: Map<string, number> };

  try {
    statusResult = await sql.begin(async pgTx => {
      let stockTouched = false;
      let stockDeltas = new Map<string, number>();
      const [orderRow] = await pgTx<OrderRow[]>`select * from orders where id = ${id} for update`;
      if (!orderRow) throw new OrderNotFoundError('Pesanan tidak ditemukan.');
      const order = rowToOrder(orderRow);
      if (status !== undefined && order.status === 'dibatalkan') {
        throw new OrderValidationError('Pesanan yang sudah dibatalkan tidak bisa diubah statusnya lagi.');
      }
      if (status === 'baru' && order.status === 'selesai') {
        throw new OrderValidationError('Pesanan yang sudah selesai tidak bisa dikembalikan ke status baru.');
      }
      if (paymentStatus !== undefined && order.status === 'dibatalkan') {
        throw new OrderValidationError('Pesanan yang sudah dibatalkan tidak bisa diubah status pembayarannya.');
      }
      const paidSoFar = await paidAmountOf(pgTx, id);
      // Pesanan yang sudah masuk Closing terkunci. Satu-satunya yang boleh: melunasi SISA cicilan (menambah baris
      // pembayaran baru, tidak mengubah apa pun yang sudah closing) atau perubahan yang tidak mengubah status.
      const closingLock = await orderClosingLock(pgTx, id);
      if (closingLock) {
        const sameStatus = status === undefined || status === order.status;
        const samePayment = paymentStatus === undefined || paymentStatus === order.paymentStatus;
        const settlingRest = sameStatus && paymentStatus === 'lunas' && order.paymentStatus === 'belum_lunas' && paidSoFar > 0;
        if (!settlingRest && !(sameStatus && samePayment)) throw new OrderValidationError(closingLock);
      }
      const moneyWallet = await lockOrderWallet(pgTx, order);
      if (paidSoFar > 0) {
        if (status === 'dibatalkan') {
          throw new OrderValidationError(`Pesanan ini sudah menerima cicilan Rp${paidSoFar.toLocaleString('id-ID')} — batalkan pembayarannya dulu (uang dikembalikan ke pelanggan), baru pesanan dibatalkan.`);
        }
        if (paymentStatus === 'belum_lunas' && order.paymentStatus === 'lunas') {
          throw new OrderValidationError('Pesanan ini lunas lewat cicilan — batalkan pembayarannya di Riwayat Pembayaran.');
        }
      }

      const updateCols: Record<string, unknown> = { updated_at: new Date() };
      if (status !== undefined) updateCols.status = status;
      if (paymentStatus !== undefined) updateCols.payment_status = paymentStatus;
      if (walletId !== undefined) updateCols.wallet_id = walletId;
      // "Tandai Lunas" tanpa cicilan: simpan tanggal bayar (dasar Closing). Pesanan ber-cicilan memakai paid_at tiap baris order_payments.
      if (paidSoFar === 0 && paymentStatus !== undefined && paymentStatus !== order.paymentStatus) {
        updateCols.paid_at = paymentStatus === 'lunas' ? new Date() : null;
      }
      // "Tandai Lunas" pada pesanan yang sudah dicicil: sisa tagihan dicatat sebagai pembayaran
      // terakhir ke dompet yang dipilih (bukan total penuh lagi — sebagian sudah masuk dompet).
      if (paymentStatus === 'lunas' && order.paymentStatus === 'belum_lunas' && paidSoFar > 0 && order.total > paidSoFar) {
        if (!walletId) throw new OrderValidationError('Pilih dompet untuk pelunasan sisa tagihan.');
        await pgTx`
          insert into order_payments (id, order_id, wallet_id, amount, paid_at, note, created_by)
          values (${randomUUID()}, ${id}, ${walletId}, ${order.total - paidSoFar}, now(), 'Pelunasan', ${guard.username})
        `;
      }

      // Pesanan (online ATAU kasir "Buka PO") ditandai selesai → baru sekarang stoknya dipotong.
      if (status === 'selesai' && !order.stockCut) {
        const settings = await getSettings();
        const warehouseId = settings.posWarehouseId as string | undefined;
        const warehouseName = settings.posWarehouseName as string | undefined;

        const items = (order.items as OrderItemInput[]) ?? [];
        const resolved = await Promise.all(items.map(async item => {
          if (item.productId || !item.qty) return item;
          const rows = await pgTx<{ id: string }[]>`select id from products where name = ${item.name} limit 2`;
          if (rows.length !== 1) return item;
          return { ...item, productId: rows[0].id };
        }));

        const deltas = new Map<string, number>();
        for (const item of resolved) {
          if (!item.productId || !item.qty) continue;
          deltas.set(item.productId, (deltas.get(item.productId) ?? 0) - item.qty);
        }

        if (deltas.size > 0) {
          const { products, shortages } = await readProductsForDeltasPg(pgTx, deltas);
          if (shortages.length > 0) throw new OrderValidationError(`Stok tidak cukup: ${shortages.join(', ')}`);
          const wsShortages = await readWarehouseShortagesPg(pgTx, warehouseId, deltas, new Map([...products].map(([pid, p]) => [pid, p.name])));
          if (wsShortages.length > 0) throw new OrderValidationError(`Stok gudang tidak cukup: ${wsShortages.join(', ')}`);
          for (const [productId, delta] of deltas) {
            const product = products.get(productId)!;
            await applyStockDeltaPg(pgTx, { productId, product, warehouseId, delta });
            await writeStockLedgerEntryPg(pgTx, {
              productId, productName: product.name, warehouseId, warehouseName, type: 'out', qty: delta,
              note: `Penjualan Online - ${order.invoiceNo ?? ''}`,
            });
          }
          stockTouched = true;
          stockDeltas = deltas;
        }

        updateCols.stock_cut = true;
        if (warehouseId) { updateCols.warehouse_id = warehouseId; updateCols.warehouse_name = warehouseName ?? ''; }
      }

      // Batalkan pesanan → kembalikan stok yang sudah dipotong (sekali saja per pesanan)
      if (status === 'dibatalkan') {
        Object.assign(updateCols, await applyOrderCancellationInTx(pgTx, order, { orderId: id, username: guard.username }));
        stockTouched = true;
      }

      // Pesanan lunas yang dibatalkan / dikembalikan ke belum lunas menarik uangnya dari dompet: tolak bila jadi minus.
      await guardWalletBalances(pgTx, [moneyWallet], async () => {
        await pgTx`update orders set ${pgTx(updateCols, ...Object.keys(updateCols))} where id = ${id}`;
      });
      return { orderBefore: order, stockTouched, stockDeltas };
    });
  } catch (err) {
    if (err instanceof OrderNotFoundError) return Response.json({ error: err.message }, { status: 404 });
    if (err instanceof OrderValidationError) return Response.json({ error: err.message }, { status: 400 });
    return Response.json({ error: err instanceof Error ? err.message : 'Gagal memperbarui pesanan.' }, { status: 400 });
  }

  try {
    await logHistory(db, {
      entity: 'orders', entityId: id, entityLabel: `Pesanan ${statusResult.orderBefore.invoiceNo ?? id}`,
      action: 'update', actor: guard, before: statusResult.orderBefore, after: { status, paymentStatus, walletId },
    });
  } catch (err) {
    console.error('Failed to write history for order status update', err);
  }

  await syncInvoicePaymentStatus(sql, statusResult.orderBefore.invoiceNo, paymentStatus);
  if (statusResult.stockTouched) revalidateProductStock();
  await notifyProductLowStock(db, statusResult.stockDeltas, guard, `pesanan ${statusResult.orderBefore.invoiceNo ?? ''} selesai`.trim());
  revalidateTag('admin-analytics', { expire: 0 });
  // "Terjual" di beranda storefront dihitung dari qty pesanan berstatus 'selesai' — status
  // apapun yang berubah di sini bisa menggeser hitungan itu (jadi/lepas dari 'selesai').
  if (status !== undefined) after(() => revalidateStorefront('stats'));
  return Response.json({ ok: true });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const guard = await requirePermission(req, 'orders', 'delete');
  if (guard instanceof Response) return guard;
  const { id } = await ctx.params;
  const db = getDb();
  const sql = getSql();

  let orderBefore: ReturnType<typeof rowToOrder> | null;
  try {
    orderBefore = await sql.begin(async pgTx => {
      const [orderRow] = await pgTx<OrderRow[]>`select * from orders where id = ${id} for update`;
      if (!orderRow) return null; // sudah tidak ada — hapus dianggap sukses (idempotent)
      const order = rowToOrder(orderRow);
      const closingLock = await orderClosingLock(pgTx, id);
      if (closingLock) throw new Error(closingLock);
      if (await paidAmountOf(pgTx, id) > 0) {
        throw new Error('Pesanan ini punya catatan pembayaran cicilan — batalkan pembayarannya dulu sebelum menghapus pesanan.');
      }
      const moneyWallet = await lockOrderWallet(pgTx, order);
      await restoreOrderStockInTxPg(pgTx, toRestorable(order));
      await voidStoreConsignSaleForOrder(pgTx, { orderId: id, username: guard.username, reason: 'Pesanan dihapus' });
      if (order.voucherCode) await pgTx`update vouchers set used_count = greatest(used_count - 1, 0) where code = ${order.voucherCode}`;
      await guardWalletBalances(pgTx, [moneyWallet], async () => { await pgTx`delete from orders where id = ${id}`; });
      return order;
    });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : 'Gagal menghapus pesanan.' }, { status: 400 });
  }

  if (orderBefore) {
    try {
      await logHistory(db, {
        entity: 'orders', entityId: id, entityLabel: `Pesanan ${orderBefore.invoiceNo ?? id}`,
        action: 'delete', actor: guard, before: orderBefore,
      });
    } catch (err) {
      console.error('Failed to write history for order delete', err);
    }
  }

  revalidateProductStock();
  revalidateTag('admin-analytics', { expire: 0 });
  return Response.json({ ok: true });
}
