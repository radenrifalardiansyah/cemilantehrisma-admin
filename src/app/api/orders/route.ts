import { NextRequest } from 'next/server';
import { revalidateTag } from 'next/cache';
import { randomUUID } from 'crypto';
import { getDb } from '@/lib/firebase-admin';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { withDeadlockRetry } from '@/lib/db-retry';
import { invalidQtyMessage } from '@/lib/validate-items';
import { readProductsForDeltasPg, readWarehouseShortagesPg, applyStockDeltaPg, writeStockLedgerEntryPg } from '@/lib/stock-pg';
import { revalidateProductStock } from '@/lib/revalidate';
import { wibDayStart, wibDayEnd } from '@/lib/date';
import { logHistory } from '@/lib/history';
import { notify } from '@/lib/notifications';
import { notifyProductLowStock } from '@/lib/low-stock';
import { isValidDueDate } from '@/lib/receivable';
import { paymentProblem } from '@/lib/installment';
import { computeVoucherDiscount, normalizeVoucherCode, voucherDiscountLabel } from '@/lib/voucher';
import { voucherProblem, voucherRule, customerVoucherUses, hasVoucherIdentity, type VoucherRow } from '@/lib/vouchers-pg';
import { rowToOrder, resolveUniqueInvoiceNo, OrderRow } from '@/lib/orders-pg';
import { createStoreConsignSale, type StoreConsignLine } from '@/lib/store-consign';
import { auditConsign } from '@/lib/consign-audit';
import { notifyConsignLowStock } from '@/lib/low-stock-consign';
import { reservePoForKasir, PoIssueError, type KasirPoItem } from '@/lib/po-periods-pg';

// `orders` dibaca dengan from=2000-01-01 (seluruh riwayat) oleh useWalletBalances di 7 tab
// berbeda (Kasir, Pesanan, Pemasukan, Pengeluaran, Modal, Bahan Baku, Mitra) SETIAP kali ada
// transaksi baru dimanapun, dan ditulis dari banyak endpoint (checkout kasir, edit/hapus/ubah
// status pesanan, impor massal, checkout storefront). Tidak di-cache sama sekali — tag cache
// gampang kelewat dipasang di salah satu titik tulis itu dan diam-diam jadi stale permanen,
// sedangkan cache TTL murni tetap punya jeda basi. Baca langsung dari database supaya selalu up
// to date. (Tahap 12 migrasi Fase 2 — lihat plan gleaming-wondering-quokka.md.)
async function fetchOrders(from: string | null, to: string | null, limit: number) {
  const sql = getSql();
  const paid = sql`(select coalesce(sum(amount), 0) from order_payments p where p.order_id = o.id)`;
  let rows: OrderRow[];
  if (from && to) {
    rows = await sql<OrderRow[]>`select o.*, ${paid} as paid_amount from orders o where created_at >= ${wibDayStart(from).toDate()} and created_at <= ${wibDayEnd(to).toDate()} order by created_at desc`;
  } else if (from) {
    rows = await sql<OrderRow[]>`select o.*, ${paid} as paid_amount from orders o where created_at >= ${wibDayStart(from).toDate()} order by created_at desc`;
  } else if (to) {
    rows = await sql<OrderRow[]>`select o.*, ${paid} as paid_amount from orders o where created_at <= ${wibDayEnd(to).toDate()} order by created_at desc`;
  } else {
    rows = await sql<OrderRow[]>`select o.*, ${paid} as paid_amount from orders o order by created_at desc limit ${limit}`;
  }
  return rows.map(rowToOrder);
}

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, 'orders', 'view');
  if (guard instanceof Response) return guard;
  const { searchParams } = new URL(req.url);
  const from = searchParams.get('from'); // ISO yyyy-mm-dd — dipakai Laporan Keuangan untuk filter per periode
  const to   = searchParams.get('to');
  const limit = parseInt(searchParams.get('limit') ?? '50');

  const orders = await fetchOrders(from, to, limit);
  return Response.json({ orders });
}

interface OrderItemInput { productId?: string; qty: number; [key: string]: unknown }
interface OrderCreateBody {
  date?: string; customerName?: string; customerPhone?: string; customerId?: string;
  subtotal?: number; discount?: { amount: number; label: string } | null; total?: number;
  deliveryMethod?: 'pickup' | 'delivery'; address?: string; note?: string;
  paymentMethod?: string; paymentStatus?: string; amountPaid?: number; changeAmount?: number;
  transferBank?: string; transferAmount?: number; transferProofUrl?: string;
  warehouseId?: string; warehouseName?: string; walletId?: string | null; shiftId?: string;
  invoiceNo?: string; dueDate?: string; voucherCode?: string;
  // Transaksi gratis (sample/kompensasi/dll) — penanda eksplisit, BUKAN diskon 100%.
  isFree?: boolean; freeReason?: string;
  // DP kredit dari Kasir — dicatat sebagai pembayaran pertama (cicilan) di transaksi yang sama.
  downPayment?: { amount: number; walletId: string }; transactionAt?: string; items?: OrderItemInput[]; isPreOrder?: boolean;
  // Barang titipan dari lapak bertanda Toko (satu keranjang): dicatat sebagai penjualan lapak Toko yang
  // dibayar penuh saat itu juga — bukan bagian pesanan (total/item/laporan toko tidak ikut berubah).
  consignItems?: { productId?: string; qty?: number }[]; consignPaymentMethod?: string;
  // PO berperiode: bila ada, pesanan menjadi peserta periode itu (semua item harus produk periode, kuota dihitung).
  poPeriodId?: string;
}

interface ConsignOutcome { saleId: string; invoiceNo: string; total: number; items: { name: string; qty: number; price: number; subtotal: number }[] }

export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, 'orders', 'create');
  if (guard instanceof Response) return guard;
  const data = await req.json() as OrderCreateBody;
  const qtyError = invalidQtyMessage(data.items);
  if (qtyError) return Response.json({ error: qtyError }, { status: 400 });
  const db = getDb();
  const sql = getSql();
  // Kasir bisa mengedit tanggal & jam transaksi (mis. transaksi baru sempat diinput belakangan) —
  // kalau dikirim, itu yang jadi created_at (dipakai buat urutan & filter periode di Pesanan/
  // Laporan Keuangan). Kalau tidak dikirim, pakai waktu server seperti biasa.
  const createdAt = data.transactionAt ? new Date(data.transactionAt) : new Date();

  // Jatuh tempo hanya bermakna untuk pesanan belum lunas (kredit) — kolomnya baru ada setelah
  // scripts/add-order-due-date.mjs dijalankan, jadi tidak disertakan di INSERT bila kosong.
  const dueDate = data.isFree !== true && isValidDueDate(data.dueDate) && (data.paymentStatus ?? (data.paymentMethod === 'kredit' ? 'belum_lunas' : 'lunas')) === 'belum_lunas' ? data.dueDate : undefined;

  const deltas = new Map<string, number>();
  for (const item of data.items ?? []) {
    if (!item.productId || !item.qty) continue;
    deltas.set(item.productId, (deltas.get(item.productId) ?? 0) - item.qty);
  }

  const poPeriodId = typeof data.poPeriodId === 'string' && data.poPeriodId.trim() ? data.poPeriodId.trim() : null;
  if (poPeriodId && (data.items ?? []).length === 0) return Response.json({ error: 'Pesanan PO harus berisi produk.' }, { status: 400 });
  let poPeriodName = '';
  // Item yang dipakai di bawah: untuk PO, harga diambil dari price_override periode (server menentukan).
  let orderItems: OrderItemInput[] = data.items ?? [];
  let isPreOrder = false;
  let itemsWithCost: OrderItemInput[] = [];
  let finalInvoiceNo: string | undefined;
  let orderId = '';
  // Voucher dihitung ulang di server dari item pesanan (bukan percaya angka klien), dan kuotanya
  // diambil atomik di transaksi yang sama dengan pembuatan pesanan.
  const isFree = data.isFree === true;
  const freeReason = (data.freeReason ?? '').trim().slice(0, 200);
  if (isFree && !freeReason) return Response.json({ error: 'Alasan transaksi gratis wajib diisi.' }, { status: 400 });
  if (isFree && data.downPayment) return Response.json({ error: 'Transaksi gratis tidak bisa memakai DP.' }, { status: 400 });
  const consignMerged = new Map<string, number>();
  for (const c of data.consignItems ?? []) {
    const qty = Number(c.qty);
    if (!c.productId || !Number.isFinite(qty) || qty <= 0) return Response.json({ error: 'Jumlah barang titipan harus lebih dari 0.' }, { status: 400 });
    consignMerged.set(c.productId, (consignMerged.get(c.productId) ?? 0) + qty);
  }
  const consignLines: StoreConsignLine[] = [...consignMerged].map(([productId, qty]) => ({ productId, qty }));
  if (consignLines.length > 0) {
    if (isFree) return Response.json({ error: 'Transaksi gratis tidak bisa memuat barang titipan.' }, { status: 400 });
    if (data.consignPaymentMethod !== 'cash' && data.consignPaymentMethod !== 'transfer') return Response.json({ error: 'Metode bayar barang titipan tidak valid.' }, { status: 400 });
  }
  const consignMethod = data.consignPaymentMethod === 'transfer' ? 'transfer' as const : 'cash' as const;
  let consignOutcome: ConsignOutcome | null = null;
  let consignStall: { id: string; name: string } | null = null;
  const consignResult = (r: { saleId: string; invoiceNo: string; total: number; items: { name: string; qty: number; price: number; subtotal: number }[] }): ConsignOutcome =>
    ({ saleId: r.saleId, invoiceNo: r.invoiceNo, total: r.total, items: r.items.map(i => ({ name: i.name, qty: i.qty, price: i.price, subtotal: i.subtotal })) });

  // Keranjang hanya berisi barang titipan: tidak ada pesanan toko, cukup penjualan lapak Toko.
  if (consignLines.length > 0 && (data.items ?? []).length === 0) {
    try {
      const sale = await withDeadlockRetry(() => sql.begin(async tx => createStoreConsignSale(tx, {
        username: guard.username, lines: consignLines, paymentMethod: consignMethod, orderId: null, posShiftId: data.shiftId ?? null,
        customerName: data.customerName ?? '', customerPhone: data.customerPhone ?? '', note: 'Kasir toko',
      })));
      await auditConsign(guard, 'create', 'stall-sales', sale.saleId, `Penjualan titipan Kasir toko ${sale.invoiceNo}`, null, { total: sale.total, items: sale.items.length });
      await notifyConsignLowStock(db, sale.stall, new Map(consignLines.map(l => [l.productId, l.qty])), guard, `penjualan titipan ${sale.invoiceNo}`);
      return Response.json({ id: null, consign: consignResult(sale) });
    } catch (err) {
      return Response.json({ error: err instanceof Error ? err.message : 'Gagal menyimpan transaksi.' }, { status: 400 });
    }
  }

  // Transaksi gratis tidak memakai voucher/diskon — total dipaksa Rp0 di bawah.
  const voucherCode = isFree ? undefined : normalizeVoucherCode(data.voucherCode);
  let finalSubtotal = Number(data.subtotal) || 0;
  let finalDiscount: { amount: number; label: string } | null = data.discount ?? null;
  let finalTotal = Number(data.total) || 0;
  if (isFree) {
    finalSubtotal = (data.items ?? []).reduce((s, it) => s + (Number(it.price) || 0) * (Number(it.qty) || 0), 0);
    finalDiscount = null;
    finalTotal = 0;
  }

  // Stok DAN dokumen order sekarang sama-sama di Postgres (Tahap 9-12 Fase 2 — lihat plan
  // gleaming-wondering-quokka.md), jadi bisa digabung jadi SATU transaksi atomic — tidak ada lagi
  // kompensasi cross-database seperti versi sebelumnya (order Firestore + stok Postgres terpisah).
  try {
    orderId = await withDeadlockRetry(() => sql.begin(async pgTx => {
      // PO berperiode: periode/item dikunci DULU (sebelum baris produk) lalu kuota divalidasi atomik.
      orderItems = data.items ?? [];
      if (poPeriodId) {
        const po = await reservePoForKasir(pgTx, poPeriodId, orderItems as KasirPoItem[]);
        poPeriodName = po.periodName;
        const priceChanged = po.items.some((it, i) => it.price !== orderItems[i].price);
        orderItems = po.items as OrderItemInput[];
        if (priceChanged && !isFree) {
          finalSubtotal = orderItems.reduce((s, it) => s + (Number(it.price) || 0) * (Number(it.qty) || 0), 0);
          finalTotal = Math.max(0, finalSubtotal - (finalDiscount?.amount ?? 0));
        }
      }
      const { products, shortageDetails } = await readProductsForDeltasPg(pgTx, deltas);
      // "Jual sebagai PO" adalah pilihan manual kasir (lihat checkbox di PosTab.tsx), lepas dari
      // stok saat ini — sengaja TIDAK otomatis dipicu oleh stok habis, supaya kasir yang menentukan
      // kapan suatu transaksi perlu jadi PO. Kalau dicentang, pesanan disimpan sebagai 'baru' tanpa
      // memotong stok sekarang (persis pesanan Website), baru dipotong begitu admin menandai
      // Selesai di menu Pesanan (lihat PUT /api/orders/[id]). Cek `hasOpenPOItem` di sini cuma
      // jaga-jaga kalau body dikirim manual (bukan lewat UI) tanpa produk "Buka PO" sama sekali.
      const hasOpenPOItem = [...deltas.keys()].some(pid => !!products.get(pid)?.openPO);
      isPreOrder = poPeriodId ? true : data.isPreOrder === true && hasOpenPOItem;
      if (!isPreOrder && shortageDetails.length > 0) throw new Error(`Stok tidak cukup: ${shortageDetails.map(s => s.message).join(', ')}`);
      if (!isPreOrder) {
        const names = new Map([...products].map(([pid, p]) => [pid, p.name]));
        const wsShortages = await readWarehouseShortagesPg(pgTx, data.warehouseId, deltas, names);
        if (wsShortages.length > 0) throw new Error(`Stok gudang tidak cukup: ${wsShortages.join(', ')}`);
      }

      // Snapshot HPP (costPrice) tiap item saat transaksi terjadi — costPrice produk adalah
      // rata-rata bergerak yang berubah tiap ada produksi baru, jadi HPP historis tidak bisa
      // direkonstruksi ulang secara akurat kalau tidak disimpan di sini (dipakai Laporan Keuangan).
      itemsWithCost = orderItems.map(item => ({
        ...item,
        costPrice: item.productId ? (products.get(item.productId)?.costPrice ?? 0) : 0,
      }));

      if (!isPreOrder) {
        for (const [productId, delta] of deltas) {
          const product = products.get(productId)!;
          await applyStockDeltaPg(pgTx, { productId, product, warehouseId: data.warehouseId, delta });
          await writeStockLedgerEntryPg(pgTx, {
            productId, productName: product.name, warehouseId: data.warehouseId, warehouseName: data.warehouseName,
            type: 'out', qty: delta,
            note: `Penjualan Kasir - ${data.invoiceNo ?? ''}`,
          });
        }
      }

      if (voucherCode) {
        const itemsSubtotal = orderItems.reduce((s, it) => s + (Number(it.price) || 0) * (Number(it.qty) || 0), 0);
        const [voucher] = await pgTx<VoucherRow[]>`select * from vouchers where code = ${voucherCode} for update`;
        const uses = voucher ? await customerVoucherUses(pgTx, voucherCode, { customerId: data.customerId, phone: data.customerPhone }) : 0;
        const problem = voucherProblem(voucher, itemsSubtotal, new Date(), uses, hasVoucherIdentity({ customerId: data.customerId, phone: data.customerPhone }));
        if (problem) throw new Error(problem);
        const amount = computeVoucherDiscount(voucherRule(voucher), itemsSubtotal);
        finalSubtotal = itemsSubtotal;
        finalDiscount = { amount, label: voucherDiscountLabel(voucherCode) };
        finalTotal = itemsSubtotal - amount;
        await pgTx`update vouchers set used_count = used_count + 1, updated_at = now() where code = ${voucherCode}`;
      }

      finalInvoiceNo = await resolveUniqueInvoiceNo(pgTx, data.invoiceNo);
      const id = randomUUID();
      await pgTx`
        insert into orders (
          id, invoice_no, date, customer_name, customer_phone, customer_id, items, subtotal, discount, total,
          status, source, delivery_method, address, note, payment_method, payment_status,
          amount_paid, change_amount, transfer_bank, transfer_amount, transfer_proof_url,
          stock_cut, warehouse_id, warehouse_name, wallet_id, shift_id, created_at${isFree ? pgTx`, is_free, free_reason` : pgTx``}${dueDate ? pgTx`, due_date` : pgTx``}${voucherCode ? pgTx`, voucher_code` : pgTx``}${poPeriodId ? pgTx`, po_period_id` : pgTx``}
        ) values (
          ${id}, ${finalInvoiceNo ?? null}, ${data.date ?? null},
          ${data.customerName ?? ''}, ${data.customerPhone ?? null}, ${data.customerId ?? null},
          ${JSON.stringify(itemsWithCost)}, ${finalSubtotal}, ${finalDiscount ? JSON.stringify(finalDiscount) : null}, ${finalTotal},
          ${isPreOrder ? 'baru' : 'selesai'}, 'kasir',
          ${data.deliveryMethod ?? null}, ${data.address ?? null}, ${data.note ?? null},
          ${isFree ? 'gratis' : (data.paymentMethod ?? null)}, ${isFree ? 'lunas' : (data.paymentStatus ?? (data.paymentMethod === 'kredit' ? 'belum_lunas' : 'lunas'))},
          ${data.amountPaid ?? null}, ${data.changeAmount ?? null},
          ${data.transferBank ?? null}, ${data.transferAmount ?? null}, ${data.transferProofUrl ?? null},
          ${!isPreOrder}, ${data.warehouseId ?? null}, ${data.warehouseName ?? null},
          ${isFree ? null : (data.walletId ?? null)}, ${data.shiftId ?? null}, ${createdAt}${isFree ? pgTx`, true, ${freeReason}` : pgTx``}${dueDate ? pgTx`, ${dueDate}` : pgTx``}${voucherCode ? pgTx`, ${voucherCode}` : pgTx``}${poPeriodId ? pgTx`, ${poPeriodId}` : pgTx``}
        )
      `;
      // DP (bayar di muka) pada transaksi kredit: baris pembayaran pertama, atomik dengan pesanannya.
      if (data.downPayment) {
        const dp = data.downPayment;
        const isCredit = (data.paymentStatus ?? (data.paymentMethod === 'kredit' ? 'belum_lunas' : 'lunas')) === 'belum_lunas';
        if (!isCredit) throw new Error('DP hanya untuk transaksi kredit.');
        const problem = paymentProblem(finalTotal, 0, dp.amount);
        if (problem) throw new Error(problem);
        if (Number(dp.amount) >= finalTotal) throw new Error('DP harus lebih kecil dari total — untuk bayar penuh pilih metode Tunai/Transfer/QRIS.');
        const [wallet] = await pgTx<{ id: string; is_active: boolean | null }[]>`select id, is_active from wallets where id = ${dp.walletId ?? ''}`;
        if (!wallet || wallet.is_active === false) throw new Error('Dompet DP tidak valid.');
        await pgTx`
          insert into order_payments (id, order_id, wallet_id, amount, paid_at, note, created_by)
          values (${randomUUID()}, ${id}, ${dp.walletId}, ${Number(dp.amount)}, now(), 'DP (Kasir)', ${guard.username})
        `;
      }
      // Bagian titipan: penjualan lapak Toko, dibayar penuh sekarang (uangnya ke dompet lapak Toko).
      if (consignLines.length > 0) {
        const sale = await createStoreConsignSale(pgTx, {
          username: guard.username, lines: consignLines, paymentMethod: consignMethod, orderId: id, posShiftId: data.shiftId ?? null,
          customerName: data.customerName ?? '', customerPhone: data.customerPhone ?? '', note: `Kasir toko · ${finalInvoiceNo ?? ''}`,
        });
        consignOutcome = consignResult(sale);
        consignStall = sale.stall;
      }
      return id;
    }));
  } catch (err) {
    if (err instanceof PoIssueError) return Response.json({ error: err.message, code: 'po_issue', items: err.items }, { status: 409 });
    return Response.json({ error: err instanceof Error ? err.message : 'Gagal menyimpan transaksi.' }, { status: 400 });
  }

  // History/notifikasi tetap Firestore (di luar cakupan Tahap 12) — best-effort setelah transaksi
  // Postgres commit, sama pola dengan logHistory di wallet-transfers/route.ts.
  try {
    await logHistory(db, {
      entity: 'orders', entityId: orderId, entityLabel: `Pesanan ${finalInvoiceNo ?? orderId}`,
      action: 'create', actor: guard, after: { ...data, invoiceNo: finalInvoiceNo, items: itemsWithCost },
    });
  } catch (err) {
    console.error('Failed to write history for order create', err);
  }
  try {
    await notify(db, {
      type: 'order_new',
      title: poPeriodName ? 'Pesanan PO baru' : 'Pesanan baru',
      message: `${poPeriodName ? `Pesanan PO ${poPeriodName} — ` : ''}Pesanan ${finalInvoiceNo ?? orderId} senilai Rp${finalTotal.toLocaleString('id-ID')} — oleh ${guard.username}.`,
      link: 'orders',
      entityCollection: 'orders', entityId: orderId,
      actor: guard,
    });
  } catch (err) {
    console.error('Failed to send notification for new order', err);
  }

  if (!isPreOrder && deltas.size > 0) {
    revalidateProductStock();
    await notifyProductLowStock(db, deltas, guard, `penjualan ${finalInvoiceNo ?? ''}`.trim());
  }
  if (consignOutcome && consignStall) {
    const co: ConsignOutcome = consignOutcome;
    await auditConsign(guard, 'create', 'stall-sales', co.saleId, `Penjualan titipan Kasir toko ${co.invoiceNo}`, null, { total: co.total, orderInvoice: finalInvoiceNo ?? '' });
    await notifyConsignLowStock(db, consignStall, new Map(consignLines.map(l => [l.productId, l.qty])), guard, `penjualan titipan ${co.invoiceNo}`);
  }
  revalidateTag('admin-analytics', { expire: 0 });

  return Response.json({ id: orderId, ...(consignOutcome ? { consign: consignOutcome } : {}) });
}
