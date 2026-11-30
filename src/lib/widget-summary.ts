import type postgres from 'postgres';
import { wibDateKey, wibDayEnd, wibDayStart } from '@/lib/date';
import { fetchInstallmentPayments } from '@/lib/installment-payments-report';
import { fetchRecapPaymentRecords } from '@/lib/recap-payments-report';
import { computeWalletBalances } from '@/lib/wallet-balances-core';
import { buildAgenda, type AgendaDue } from '@/lib/agenda';
import { buildReceivableItems, type ReceivableRawRow } from '@/lib/mitra-receivables-core';
import { loadPayableRows } from '@/lib/payables-pg';

// Data ringkas untuk widget Desktop (GET /api/widgets/summary). Murni sebisanya; query agregat kecil, tanpa N+1.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- lihat catatan yang sama di src/lib/wallet-balance.ts
type PgClient = postgres.ISql<{}>;

export const WIDGET_ITEM_LIMIT = 8;

// ── Penjualan hari ini ───────────────────────────────────────────────────────────────────────────────────────────────────────────
// DEFINISI OMZET = Dashboard (analytics/overview): channel POS + Online + KONSINYASI (rekap Mitra). Pesanan dihitung bila status != 'baru' (sudah
// dikonfirmasi) dan != 'dibatalkan', payment_status != 'belum_lunas', dan TIDAK punya cicilan; dibucket per hari WIB dari created_at. Pesanan ber-cicilan
// dihitung per pembayaran (order_payments) di hari uang diterima, jadi tidak dobel. Konsinyasi: rekap yang belum 'belum_lunas' dan TANPA pembayaran
// dihitung total_revenue pada hari rekap dibuat; rekap yang punya pembayaran dihitung per pembayaran (nominal + biaya lain sebanding, seperti Dashboard)
// pada hari uang diterima. Pemasukan lain (income) TIDAK ikut. `consignment` = bagian konsinyasi dari total (untuk rincian di widget).
export interface SalesOrderRow { total: number; status: string; paymentStatus: string; hasPayments: boolean; createdAt: Date }
export interface SalesPaymentRow { amount: number; paidAt: Date }
export interface SalesDay { revenue: number; count: number }
export interface SalesRecapRow { totalRevenue: number; paymentStatus: string; hasPayments: boolean; createdAt: Date }
export interface SalesRecapPaymentRow { amount: number; paidAt: Date }   // amount = totalRevenue + totalOtherCosts hasil skala pembayaran (kotor, sama dengan Dashboard)
export interface SalesSummary { date: string; today: SalesDay; yesterday: SalesDay; consignment: { today: SalesDay; yesterday: SalesDay } }

export const isRevenueOrder = (o: Pick<SalesOrderRow, 'status' | 'paymentStatus' | 'hasPayments'>) =>
  o.status !== 'baru' && o.status !== 'dibatalkan' && o.paymentStatus !== 'belum_lunas' && !o.hasPayments;

/** Kunci hari WIB untuk "sekarang" dan "kemarin" (WIB tanpa DST: mundur 24 jam persis satu hari kalender). */
export function wibTodayYesterday(now: Date): { today: string; yesterday: string } {
  return { today: wibDateKey(now), yesterday: wibDateKey(new Date(now.getTime() - 24 * 3600 * 1000)) };
}

/** Rekap konsinyasi yang diakui sebagai omzet pada tanggal rekap: bukan 'belum_lunas' dan tanpa pembayaran (yang berpembayaran dihitung per pembayaran). */
export const isRevenueRecap = (r: Pick<SalesRecapRow, 'paymentStatus' | 'hasPayments'>) => r.paymentStatus !== 'belum_lunas' && !r.hasPayments;

export function bucketSales(
  orders: SalesOrderRow[], payments: SalesPaymentRow[], today: string, yesterday: string,
  recaps: SalesRecapRow[] = [], recapPayments: SalesRecapPaymentRow[] = [],
): SalesSummary {
  const out: SalesSummary = {
    date: today, today: { revenue: 0, count: 0 }, yesterday: { revenue: 0, count: 0 },
    consignment: { today: { revenue: 0, count: 0 }, yesterday: { revenue: 0, count: 0 } },
  };
  const add = (d: Date, amount: number, consignment = false) => {
    const k = wibDateKey(d);
    const slot = k === today ? 'today' : k === yesterday ? 'yesterday' : null;
    if (!slot) return;
    out[slot].revenue += amount; out[slot].count += 1;
    if (consignment) { out.consignment[slot].revenue += amount; out.consignment[slot].count += 1; }
  };
  for (const o of orders) if (isRevenueOrder(o)) add(o.createdAt, o.total);
  for (const p of payments) add(p.paidAt, p.amount);
  for (const r of recaps) if (isRevenueRecap(r)) add(r.createdAt, r.totalRevenue, true);
  for (const p of recapPayments) add(p.paidAt, p.amount, true);
  return out;
}

export async function getSalesSummary(sql: PgClient, now: Date = new Date()): Promise<SalesSummary> {
  const { today, yesterday } = wibTodayYesterday(now);
  const rows = await sql<{ total: string; status: string; payment_status: string; created_at: Date; has_payments: boolean }[]>`
    select total, status, payment_status, created_at, exists(select 1 from order_payments p where p.order_id = orders.id) as has_payments from orders
    where created_at >= ${wibDayStart(yesterday).toDate()} and created_at <= ${wibDayEnd(today).toDate()}
  `;
  const inst = await fetchInstallmentPayments(sql, yesterday, today);
  // Konsinyasi (rekap Mitra): sama dengan analytics/overview. Berurutan (bukan paralel): pola proyek untuk PgBouncer.
  const recapRows = await sql<{ total_revenue: string; payment_status: string; created_at: Date; has_payments: boolean }[]>`
    select total_revenue, payment_status, created_at,
      exists(select 1 from consignment_recap_payments p where p.recap_id = consignment_recaps.id and not p.voided) as has_payments
    from consignment_recaps
    where created_at >= ${wibDayStart(yesterday).toDate()} and created_at <= ${wibDayEnd(today).toDate()}
  `;
  const recapPays = await fetchRecapPaymentRecords(sql, yesterday, today);
  return bucketSales(
    rows.map(r => ({ total: Number(r.total) || 0, status: r.status, paymentStatus: r.payment_status, hasPayments: r.has_payments === true, createdAt: r.created_at })),
    inst.map(p => ({ amount: p.amount, paidAt: new Date(p.paidAtSeconds * 1000) })),
    today, yesterday,
    recapRows.map(r => ({ totalRevenue: Number(r.total_revenue) || 0, paymentStatus: r.payment_status, hasPayments: r.has_payments === true, createdAt: r.created_at })),
    recapPays.map(p => ({ amount: p.totalRevenue + p.totalOtherCosts, paidAt: new Date(p.paidAtSeconds * 1000) })),
  );
}

// ── Pesanan perlu diproses ───────────────────────────────────────────────────────────────────────────────────────────────────────
// Pesanan online (source 'portal') yang belum selesai (status 'baru'), dikelompokkan menurut fulfillment_status (null = menunggu konfirmasi).
export interface OrdersPending { waiting: number; processing: number; shipping: number; ready: number; unpaid: number }
export async function getOrdersPending(sql: PgClient): Promise<OrdersPending> {
  const [r] = await sql<{ waiting: string; processing: string; shipping: string; ready: string; unpaid: string }[]>`
    select
      count(*) filter (where fulfillment_status is null) as waiting,
      count(*) filter (where fulfillment_status = 'diproses') as processing,
      count(*) filter (where fulfillment_status = 'dikirim') as shipping,
      count(*) filter (where fulfillment_status = 'siap_diambil') as ready,
      count(*) filter (where payment_status = 'belum_lunas') as unpaid
    from orders where source = 'portal' and status = 'baru'
  `;
  const n = (v: string | undefined) => Number(v) || 0;
  return { waiting: n(r?.waiting), processing: n(r?.processing), shipping: n(r?.shipping), ready: n(r?.ready), unpaid: n(r?.unpaid) };
}

// ── Stok menipis ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Aturan ambang yang SAMA dengan Dashboard/ProductsTab/MaterialsTab (lib/stock-threshold.ts + stock-helpers.ts): stok > 0, batas minimum > 0, stok <= batas
// (produk "Buka PO" dilewati). Diurutkan dari yang paling tipis (stok/batas).
export interface LowItem { id: string; name: string; qty: number; min: number; unit?: string }
export interface LowList { count: number; items: LowItem[] }
export interface LowStock { products: LowList; materials?: LowList }

export async function getLowStock(sql: PgClient, withMaterials: boolean): Promise<LowStock> {
  const prod = await sql<{ id: string; name: string; stock_qty: string; min_stock: string; total: string }[]>`
    select id, name, stock_qty, min_stock, count(*) over() as total from products
    where not open_po and min_stock > 0 and stock_qty > 0 and stock_qty <= min_stock
    order by (stock_qty::numeric / nullif(min_stock, 0)) asc, name asc, id asc limit ${WIDGET_ITEM_LIMIT}
  `;
  const out: LowStock = {
    products: { count: Number(prod[0]?.total) || 0, items: prod.map(r => ({ id: r.id, name: r.name, qty: Number(r.stock_qty) || 0, min: Number(r.min_stock) || 0 })) },
  };
  if (withMaterials) {
    const mat = await sql<{ id: string; name: string; unit: string | null; stock_qty: string; min_stock: string; total: string }[]>`
      select id, name, unit, stock_qty, min_stock, count(*) over() as total from raw_materials
      where min_stock > 0 and stock_qty > 0 and stock_qty <= min_stock
      order by (stock_qty::numeric / nullif(min_stock, 0)) asc, name asc, id asc limit ${WIDGET_ITEM_LIMIT}
    `;
    out.materials = { count: Number(mat[0]?.total) || 0, items: mat.map(r => ({ id: r.id, name: r.name, unit: r.unit ?? '', qty: Number(r.stock_qty) || 0, min: Number(r.min_stock) || 0 })) };
  }
  return out;
}

// ── Saldo dompet ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Dompet AKTIF saja (dompet nonaktif tidak ikut, sama dengan aturan saldo di WA), saldo dari logika yang sama dengan /api/wallets/balances; bisa negatif.
export interface WalletLine { id: string; name: string; color: string; balance: number }
export interface WalletSummary { wallets: WalletLine[]; total: number }
// Cache in-process singkat KHUSUS hasil widget (saldo = agregat bisnis, bukan per pengguna, jadi satu kunci). Hanya optimasi beban (scan seluruh riwayat tiap
// 60 dtk per pengguna per jendela): bukan sumber kebenaran, TTL pendek, aman di serverless (tiap instance punya cache sendiri). PEMANGGIL WAJIB memeriksa izin
// 'wallets' view SEBELUM memanggil ini, supaya pengguna tanpa izin tidak pernah membaca isi cache. /api/wallets/balances TIDAK memakai cache ini.
export const WALLET_SUMMARY_TTL_MS = 15_000;
let walletCache: { at: number; value: Promise<WalletSummary> } | null = null;
export function resetWalletSummaryCache() { walletCache = null; }
export function getWalletSummaryCached(sql: PgClient): Promise<WalletSummary> {
  const now = Date.now();
  if (walletCache && now - walletCache.at < WALLET_SUMMARY_TTL_MS) return walletCache.value;
  const value = getWalletSummary(sql);
  const entry = { at: now, value };
  walletCache = entry;
  value.catch(() => { if (walletCache === entry) walletCache = null; });   // galat tidak di-cache
  return value;
}

export async function getWalletSummary(sql: PgClient): Promise<WalletSummary> {
  const rows = await sql<{ id: string; name: string; color: string | null }[]>`select id, name, color from wallets where is_active order by sort_order asc, name asc`;
  const { balances } = await computeWalletBalances(sql);
  const wallets = rows.map(w => ({ id: w.id, name: w.name, color: w.color ?? '#D4691E', balance: balances[w.id] ?? 0 }));
  return { wallets, total: wallets.reduce((s, w) => s + w.balance, 0) };
}

// ── Agenda jatuh tempo (widget Kalender) ───────────────────────────────────────────────────────────────────────────────────────────
// Definisi sumber, overdue, dan urutan: lihat src/lib/agenda.ts. Piutang memakai query yang sama dengan GET /api/consignment/receivables (hanya dengan
// jatuh tempo); hutang memakai loadPayableRows (sama dengan Hutang Supplier). Tanpa N+1: satu query per sumber, dibatasi LIMIT.
export const AGENDA_SOURCE_LIMIT = 1000;
export async function getAgenda(sql: PgClient, opts: { from: string; to: string; receivables: boolean; payables: boolean }, now: Date = new Date()): Promise<{ items: AgendaDue[] }> {
  let receivables = null;
  if (opts.receivables) {
    const rows = await sql<{ id: string; location_id: string; location_name: string | null; total_revenue: string; paid_amount: string; due_date: Date; wallet_id: string | null; created_at: Date }[]>`
      select r.id, r.location_id, r.location_name, r.total_revenue, r.due_date, r.wallet_id, r.created_at,
        coalesce((select sum(p.amount) from consignment_recap_payments p where p.recap_id = r.id and not p.voided), 0) as paid_amount
      from consignment_recaps r
      where r.payment_status = 'belum_lunas' and r.due_date is not null
      order by r.due_date asc limit ${AGENDA_SOURCE_LIMIT}
    `;
    const raws: ReceivableRawRow[] = rows.map(r => ({
      recapId: r.id, locationId: r.location_id, locationName: r.location_name ?? '', date: wibDateKey(new Date(r.created_at)),
      total: Number(r.total_revenue), paid: Number(r.paid_amount) || 0,
      // due_date tersimpan 00:00 UTC untuk 'yyyy-mm-dd' -> hari kalender WIB yang sama (sama dengan route receivables).
      dueDate: wibDateKey(new Date(r.due_date)), walletId: r.wallet_id,
    }));
    receivables = buildReceivableItems(raws, now);
  }
  const payables = opts.payables ? (await loadPayableRows(now)).filter(p => p.dueDate).slice(0, AGENDA_SOURCE_LIMIT) : null;
  return { items: buildAgenda({ receivables, payables, from: opts.from, to: opts.to, today: wibDateKey(now) }) };
}
