import type postgres from 'postgres';
import { parseJsonb } from '@/lib/db';
import { rowToOrder, type OrderRow } from '@/lib/orders-pg';

// PO (Pre-Order) berperiode: query + logika murni. Tabel `po_periods`/`po_period_items` dan kolom
// `orders.po_period_id` dibuat oleh scripts/create-po-periods.mjs. Kuota TERPAKAI selalu dihitung
// turunan dari `orders.items` (status != 'dibatalkan'), tidak ada counter yang disimpan.
//
// Urutan kunci (WAJIB sama di semua penulis supaya tidak deadlock): baris `po_periods` →
// baris `po_period_items` periode itu → baris `products`. Mengunci baris periode saja sudah
// menserialkan semua checkout PO pada periode yang sama.

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- lihat catatan yang sama di src/lib/orders-pg.ts
export type PgTx = postgres.ISql<{}>;

export type PoStatus = 'draft' | 'open' | 'closed';

export interface PoPeriodRow {
  id: string; name: string; opens_at: Date; closes_at: Date; status: PoStatus;
  pickup_date: string | null; pickup_note: string | null; payment_note: string | null;
  created_by: string | null; closed_at: Date | null; created_at: Date; updated_at: Date;
  // Dihitung di SQL (waktu server), bukan jam klien.
  effective_open?: boolean;
}

export interface PoItemRow {
  id: string; period_id: string; product_id: string; quota: number; price_override: string | null;
}

export type PoIssueReason = 'quota' | 'closed' | 'mixed' | 'not_open';
export interface PoIssue { name: string; reason: PoIssueReason; available?: number }

/** Dilempar dari dalam transaksi; route mengubahnya menjadi 409 `po_issue`. */
export class PoIssueError extends Error {
  constructor(message: string, public items: PoIssue[]) { super(message); this.name = 'PoIssueError'; }
}

// ---------------------------------------------------------------------------------------------
// Logika murni
// ---------------------------------------------------------------------------------------------

/** Periode efektif terbuka = status 'open' DAN opens_at <= sekarang < closes_at (tepat di closes_at sudah TUTUP, sama dengan storefront). */
export function isPeriodEffectivelyOpen(p: { status: string; opens_at: Date; closes_at: Date }, now: Date = new Date()): boolean {
  return p.status === 'open' && now.getTime() >= p.opens_at.getTime() && now.getTime() < p.closes_at.getTime();
}

export function remainingOf(quota: number, used: number): number {
  return Math.max(0, quota - used);
}

export interface PeriodItemInput { productId: string; quota: number; priceOverride: number | null }

/** Jumlahkan qty per produk dari item pesanan (productId kosong / qty tak valid dilewati). */
export function sumQtyByProduct(items: { productId?: string; qty?: unknown }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const it of items) {
    const qty = Number(it.qty);
    if (!it.productId || !Number.isFinite(qty) || qty <= 0) continue;
    out.set(it.productId, (out.get(it.productId) ?? 0) + qty);
  }
  return out;
}

/**
 * Daftar produk yang kuotanya akan jatuh di bawah jumlah terpakai. Produk terpakai yang dihapus dari
 * daftar dianggap kuota 0. Mengembalikan pesan siap tampil (409).
 */
export function quotaBelowUsedProblems(
  next: PeriodItemInput[],
  used: Map<string, number>,
  names: Map<string, string>,
): string[] {
  const nextQuota = new Map(next.map(i => [i.productId, i.quota]));
  const problems: string[] = [];
  for (const [productId, n] of used) {
    if (n <= 0) continue;
    const q = nextQuota.get(productId) ?? 0;
    if (q < n) problems.push(`Kuota ${names.get(productId) ?? productId} tidak boleh di bawah ${n} yang sudah dipesan`);
  }
  return problems;
}

/** Cek kuota untuk qty yang akan dipesan; `quotaByProduct` hanya berisi produk milik periode. */
export function checkQuotaForOrder(
  want: Map<string, number>,
  quotaByProduct: Map<string, number>,
  used: Map<string, number>,
  names: Map<string, string>,
): PoIssue[] {
  const issues: PoIssue[] = [];
  for (const [productId, qty] of want) {
    const quota = quotaByProduct.get(productId);
    const name = names.get(productId) ?? productId;
    if (quota === undefined) { issues.push({ name, reason: 'mixed' }); continue; }
    const remaining = remainingOf(quota, used.get(productId) ?? 0);
    if (qty > remaining) issues.push({ name, reason: 'quota', available: remaining });
  }
  return issues;
}

export interface RecapRow {
  productId: string; productName: string; quota: number;
  /** Total qty pesanan non-batal (termasuk yang sudah Selesai). */
  ordered: number;
  /** Qty pesanan non-batal yang BELUM selesai / belum memotong stok (kebutuhan yang masih harus disiapkan). */
  pending: number;
  remaining: number; warehouseStock: number;
  /** max(0, pending - stok gudang): pesanan Selesai tidak dihitung lagi karena stoknya sudah terpotong. */
  shortage: number;
}

export function buildRecap(
  items: { productId: string; quota: number }[],
  used: Map<string, number>,
  products: Map<string, { name: string; stock: number }>,
  pendingBy?: Map<string, number>,
): RecapRow[] {
  return items.map(it => {
    const ordered = used.get(it.productId) ?? 0;
    const pending = (pendingBy ?? used).get(it.productId) ?? 0;
    const p = products.get(it.productId);
    const warehouseStock = p?.stock ?? 0;
    return {
      productId: it.productId, productName: p?.name ?? it.productId, quota: it.quota, ordered, pending,
      remaining: remainingOf(it.quota, ordered), warehouseStock, shortage: Math.max(0, pending - warehouseStock),
    };
  });
}

export function recapTotals(rows: RecapRow[], orderCount: number) {
  return rows.reduce((t, r) => ({
    quota: t.quota + r.quota, ordered: t.ordered + r.ordered, pending: t.pending + r.pending, remaining: t.remaining + r.remaining,
    shortage: t.shortage + r.shortage, orders: t.orders,
  }), { quota: 0, ordered: 0, pending: 0, remaining: 0, shortage: 0, orders: orderCount });
}

export interface PeriodBody {
  name?: string; opensAt?: Date; closesAt?: Date;
  pickupDate?: string | null; pickupNote?: string | null; paymentNote?: string | null;
  items?: PeriodItemInput[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** yyyy-mm-dd yang benar-benar ada di kalender (31 Februari ditolak; Date saja meluber ke Maret). */
function isRealCalendarDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
const INT4_MAX = 2147483647;

/** Harga PO yang sah: bilangan bulat > 0. Selain itu dianggap tidak ada (pakai harga katalog). */
export function poOverridePrice(v: unknown): number | null {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
const textOrNull = (v: unknown, max: number): string | null => {
  if (v == null) return null;
  const s = String(v).trim().slice(0, max);
  return s === '' ? null : s;
};

/** Validasi body POST/PUT. `requireAll` = true untuk create (nama + tanggal wajib). */
export function parsePeriodBody(raw: unknown, requireAll: boolean): { value: PeriodBody } | { error: string } {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const v: PeriodBody = {};

  if (b.name !== undefined || requireAll) {
    const name = String(b.name ?? '').trim();
    if (!name) return { error: 'Nama periode wajib diisi.' };
    if (name.length > 120) return { error: 'Nama periode maksimal 120 karakter.' };
    v.name = name;
  }
  for (const [key, field, label] of [['opensAt', 'opensAt', 'Waktu buka'], ['closesAt', 'closesAt', 'Waktu tutup']] as const) {
    if (b[key] !== undefined || requireAll) {
      const raw = b[key];
      const d = typeof raw === 'string' || typeof raw === 'number' ? new Date(raw) : null;
      if (!d || isNaN(d.getTime())) return { error: `${label} tidak valid.` };
      v[field] = d;
    }
  }
  if (v.opensAt && v.closesAt && v.closesAt.getTime() <= v.opensAt.getTime()) {
    return { error: 'Waktu tutup harus setelah waktu buka.' };
  }
  if (b.pickupDate !== undefined) {
    const pd = textOrNull(b.pickupDate, 10);
    if (pd !== null && !isRealCalendarDate(pd)) return { error: 'Tanggal ambil tidak valid (yyyy-mm-dd).' };
    v.pickupDate = pd;
  }
  if (b.pickupNote !== undefined) v.pickupNote = textOrNull(b.pickupNote, 500);
  if (b.paymentNote !== undefined) v.paymentNote = textOrNull(b.paymentNote, 500);

  if (b.items !== undefined) {
    if (!Array.isArray(b.items)) return { error: 'Daftar produk tidak valid.' };
    const seen = new Set<string>();
    const items: PeriodItemInput[] = [];
    for (const it of b.items as Record<string, unknown>[]) {
      const productId = typeof it?.productId === 'string' ? it.productId.trim() : '';
      if (!productId) return { error: 'Produk pada daftar periode tidak valid.' };
      if (seen.has(productId)) return { error: 'Satu produk tidak boleh muncul dua kali dalam periode.' };
      seen.add(productId);
      const rawQuota = it.quota;
      const quotaGiven = typeof rawQuota === 'number' || (typeof rawQuota === 'string' && rawQuota.trim() !== '');
      const quota = quotaGiven ? Number(rawQuota) : NaN;
      if (!Number.isInteger(quota) || quota < 0 || quota > INT4_MAX) return { error: `Kuota harus bilangan bulat 0 sampai ${INT4_MAX}.` };
      let priceOverride: number | null = null;
      if (it.priceOverride != null && it.priceOverride !== '') {
        priceOverride = poOverridePrice(it.priceOverride);
        if (priceOverride === null) return { error: 'Harga PO harus bilangan bulat lebih dari 0 (kosongkan untuk memakai harga katalog).' };
      }
      items.push({ productId, quota, priceOverride });
    }
    v.items = items;
  }
  return { value: v };
}

export interface KasirPoItem { productId?: string; qty: number; price?: unknown; subtotal?: unknown; [k: string]: unknown }

/**
 * Validasi pesanan Kasir untuk periode PO: periode harus efektif terbuka, semua item milik periode
 * (tanpa campur), kuota cukup. Mengembalikan harga yang sudah memakai `price_override`.
 */
export function validateKasirPoOrder(args: {
  period: { name: string; status: string; opens_at: Date; closes_at: Date };
  items: KasirPoItem[];
  periodItems: { productId: string; quota: number; priceOverride: number | null }[];
  used: Map<string, number>;
  names: Map<string, string>;
  now?: Date;
  /** Bila diisi (mis. dihitung SQL dengan waktu DB) dipakai alih-alih membandingkan jam aplikasi. */
  effectiveOpen?: boolean;
}): { issues: PoIssue[]; items: KasirPoItem[] } {
  const { period, items, periodItems, used, names } = args;
  const now = args.now ?? new Date();
  if (!(args.effectiveOpen ?? isPeriodEffectivelyOpen(period, now))) {
    return { issues: [{ name: period.name, reason: 'closed' }], items };
  }
  const quotaBy = new Map(periodItems.map(i => [i.productId, i.quota]));
  const priceBy = new Map(periodItems.map(i => [i.productId, i.priceOverride]));
  const want = sumQtyByProduct(items);
  const issues = checkQuotaForOrder(want, quotaBy, used, names);
  // Item tanpa productId tidak bisa jadi bagian periode: dianggap campur.
  for (const it of items) if (!it.productId) issues.push({ name: String(it.name ?? 'Item'), reason: 'mixed' });
  const priced = items.map(it => {
    // Override tak valid (0/desimal/negatif) tidak boleh membuat item gratis: pakai harga katalog (harga item apa adanya).
    const override = poOverridePrice(it.productId ? priceBy.get(it.productId) : null);
    if (override == null) return it;
    return { ...it, price: override, subtotal: override * (Number(it.qty) || 0) };
  });
  return { issues, items: priced };
}

export function poIssueMessage(issues: PoIssue[]): string {
  return issues.map(i => {
    if (i.reason === 'quota') return `Kuota PO ${i.name} tidak cukup (sisa ${i.available ?? 0})`;
    if (i.reason === 'closed') return `Periode PO ${i.name} sudah ditutup`;
    if (i.reason === 'not_open') return `${i.name} tidak ada di periode PO yang terbuka`;
    return `${i.name} bukan produk periode PO ini (PO tidak boleh dicampur dengan non-PO)`;
  }).join('; ');
}

// ---------------------------------------------------------------------------------------------
// Query
// ---------------------------------------------------------------------------------------------

let schemaReadyAt = 0;
let schemaReady = false;
/**
 * True bila migrasi create-po-periods.mjs sudah jalan. Hasil positif di-cache selamanya, negatif
 * dicek ulang tiap 30 detik. Dipakai jalur fitur lama (cron) supaya tidak rusak sebelum migrasi.
 */
export async function poSchemaReady(sql: PgTx): Promise<boolean> {
  if (schemaReady) return true;
  if (Date.now() - schemaReadyAt < 30_000) return false;
  schemaReadyAt = Date.now();
  try {
    const [r] = await sql<{ ok: boolean }[]>`
      select (to_regclass('po_periods') is not null
        and exists (select 1 from information_schema.columns where table_name = 'orders' and column_name = 'po_period_id')) as ok
    `;
    schemaReady = r?.ok === true;
  } catch {
    schemaReady = false;
  }
  return schemaReady;
}

export function _resetPoSchemaCacheForTest() { schemaReady = false; schemaReadyAt = 0; }

const PERIOD_COLS = (sql: PgTx) => sql`p.*, (p.status = 'open' and now() >= p.opens_at and now() < p.closes_at) as effective_open`;

/** Periode yang efektif terbuka sekarang (waktu server), atau null. */
export async function getEffectiveOpenPeriod(sql: PgTx): Promise<PoPeriodRow | null> {
  const [row] = await sql<PoPeriodRow[]>`
    select ${PERIOD_COLS(sql)} from po_periods p
    where p.status = 'open' and now() >= p.opens_at and now() < p.closes_at limit 1
  `;
  return row ?? null;
}

export async function getPeriod(sql: PgTx, id: string, forUpdate = false): Promise<PoPeriodRow | null> {
  const [row] = forUpdate
    ? await sql<PoPeriodRow[]>`select ${PERIOD_COLS(sql)} from po_periods p where p.id = ${id} for update`
    : await sql<PoPeriodRow[]>`select ${PERIOD_COLS(sql)} from po_periods p where p.id = ${id}`;
  return row ?? null;
}

export async function getPeriodItems(sql: PgTx, periodId: string, forUpdate = false): Promise<PoItemRow[]> {
  return forUpdate
    ? sql<PoItemRow[]>`select id, period_id, product_id, quota, price_override from po_period_items where period_id = ${periodId} order by id for update`
    : sql<PoItemRow[]>`select id, period_id, product_id, quota, price_override from po_period_items where period_id = ${periodId} order by created_at, id`;
}

/** Kuota terpakai per produk: SUM(qty) dari pesanan non-batal periode ini (turunan, bukan counter). */
export async function getUsedByProduct(sql: PgTx, periodId: string): Promise<Map<string, number>> {
  const rows = await sql<{ product_id: string; used: string }[]>`
    select it->>'productId' as product_id, sum(coalesce((it->>'qty')::numeric, 0)) as used
    from orders o, jsonb_array_elements(case jsonb_typeof(o.items) when 'array' then o.items when 'string' then (o.items #>> '{}')::jsonb else '[]'::jsonb end) it
    where o.po_period_id = ${periodId} and o.status <> 'dibatalkan' and it->>'productId' is not null
    group by 1
  `;
  return new Map(rows.map(r => [r.product_id, Number(r.used) || 0]));
}

/**
 * Qty per produk dari pesanan non-batal yang BELUM selesai dan belum memotong stok (kebutuhan yang masih
 * harus disiapkan dari gudang). Pesanan Selesai/stock_cut sudah mengurangi stok gudang, jadi tidak dihitung.
 */
export async function getPendingByProduct(sql: PgTx, periodId: string): Promise<Map<string, number>> {
  const rows = await sql<{ product_id: string; used: string }[]>`
    select it->>'productId' as product_id, sum(coalesce((it->>'qty')::numeric, 0)) as used
    from orders o, jsonb_array_elements(case jsonb_typeof(o.items) when 'array' then o.items when 'string' then (o.items #>> '{}')::jsonb else '[]'::jsonb end) it
    where o.po_period_id = ${periodId} and o.status not in ('dibatalkan', 'selesai') and coalesce(o.stock_cut, false) = false and it->>'productId' is not null
    group by 1
  `;
  return new Map(rows.map(r => [r.product_id, Number(r.used) || 0]));
}

export async function countOrders(sql: PgTx, periodId: string, includeCancelled = false): Promise<number> {
  const [r] = includeCancelled
    ? await sql<{ n: number }[]>`select count(*)::int as n from orders where po_period_id = ${periodId}`
    : await sql<{ n: number }[]>`select count(*)::int as n from orders where po_period_id = ${periodId} and status <> 'dibatalkan'`;
  return r?.n ?? 0;
}

export async function getProductInfo(sql: PgTx, ids: string[]): Promise<Map<string, { name: string; stock: number; price: number; weight: string }>> {
  if (ids.length === 0) return new Map();
  const rows = await sql<{ id: string; name: string | null; stock_qty: string; price: string | null; weight: string | null }[]>`
    select id, name, stock_qty, price, weight from products where id in ${sql(ids)}
  `;
  return new Map(rows.map(r => [r.id, { name: r.name ?? r.id, stock: Number(r.stock_qty) || 0, price: Number(r.price) || 0, weight: r.weight ?? '' }]));
}

export function periodToJson(p: PoPeriodRow, now: Date = new Date()) {
  return {
    id: p.id, name: p.name,
    opensAt: p.opens_at.toISOString(), closesAt: p.closes_at.toISOString(),
    status: p.status,
    effectiveOpen: p.effective_open ?? isPeriodEffectivelyOpen(p, now),
    pickupDate: p.pickup_date ?? null, pickupNote: p.pickup_note ?? null, paymentNote: p.payment_note ?? null,
    createdBy: p.created_by ?? null,
    closedAt: p.closed_at ? p.closed_at.toISOString() : null,
    createdAt: p.created_at.toISOString(), updatedAt: p.updated_at.toISOString(),
  };
}

/** Detail periode + item (dengan terpakai/sisa, harga katalog, stok gudang). */
export async function loadPeriodDetail(sql: PgTx, id: string) {
  const p = await getPeriod(sql, id);
  if (!p) return null;
  const [items, used] = await Promise.all([getPeriodItems(sql, id), getUsedByProduct(sql, id)]);
  const info = await getProductInfo(sql, items.map(i => i.product_id));
  return {
    ...periodToJson(p),
    items: items.map(i => {
      const u = used.get(i.product_id) ?? 0;
      const pi = info.get(i.product_id);
      return {
        productId: i.product_id, productName: pi?.name ?? i.product_id, weight: pi?.weight ?? '',
        quota: i.quota, used: u, remaining: remainingOf(i.quota, u),
        priceOverride: i.price_override != null ? Number(i.price_override) : null,
        catalogPrice: pi?.price ?? 0, warehouseStock: pi?.stock ?? 0,
      };
    }),
  };
}

export function parseOrderItems(raw: unknown): { productId?: string; name?: string; weight?: string; qty: number; price: number; subtotal: number }[] {
  const v = parseJsonb(raw as never);
  return Array.isArray(v) ? v : [];
}

/** Postgres unique_violation (indeks po_periods_one_open). */
export function isUniqueViolation(err: unknown): boolean {
  return !!err && typeof err === 'object' && (err as { code?: string }).code === '23505';
}

/**
 * Dipanggil di DALAM transaksi pembuatan pesanan Kasir bertanda `poPeriodId`. Mengunci baris periode →
 * item periode (urutan kunci seragam, lihat catatan atas file), memvalidasi periode terbuka/campur/kuota
 * dan mengembalikan item dengan harga `price_override`. Melempar PoIssueError bila ditolak.
 */
export async function reservePoForKasir(tx: PgTx, periodId: string, items: KasirPoItem[]): Promise<{ periodName: string; items: KasirPoItem[] }> {
  if (!(await poSchemaReady(tx))) throw new Error('Fitur PO berperiode belum aktif (migrasi database belum dijalankan).');
  const period = await getPeriod(tx, periodId, true);
  if (!period) throw new Error('Periode PO tidak ditemukan.');
  const pitems = await getPeriodItems(tx, periodId, true);
  const used = await getUsedByProduct(tx, periodId);
  const ids = [...new Set([...items.map(i => i.productId).filter((x): x is string => !!x), ...pitems.map(i => i.product_id)])];
  const info = await getProductInfo(tx, ids);
  const names = new Map([...info].map(([id, p]) => [id, p.name]));
  const { issues, items: priced } = validateKasirPoOrder({
    period, items, used, names, effectiveOpen: period.effective_open,
    periodItems: pitems.map(i => ({ productId: i.product_id, quota: i.quota, priceOverride: i.price_override != null ? Number(i.price_override) : null })),
  });
  if (issues.length > 0) throw new PoIssueError(poIssueMessage(issues), issues);
  return { periodName: period.name, items: priced };
}

export type PoTransition = 'open' | 'close' | 'reopen';

/** Hasil keputusan transisi status (murni, tanpa DB): pesan error + status HTTP, atau status tujuan. */
export function decideTransition(
  action: PoTransition,
  period: { status: string; closes_at: Date; opens_at?: Date },
  otherOpen: { name: string } | null,
  itemCount: number,
  now: Date = new Date(),
  /** Hanya untuk reopen: waktu tutup baru (menggantikan closes_at yang sudah lewat). */
  newClosesAt?: Date,
): { error: string; status: number } | { to: PoStatus } {
  if (action === 'close') {
    if (period.status !== 'open') return { error: 'Hanya periode yang sedang terbuka yang bisa ditutup.', status: 409 };
    return { to: 'closed' };
  }
  const wantFrom = action === 'open' ? 'draft' : 'closed';
  if (period.status !== wantFrom) {
    return { error: action === 'open' ? 'Hanya periode draft yang bisa dibuka (periode tutup: gunakan Buka ulang).' : 'Hanya periode yang sudah ditutup yang bisa dibuka ulang.', status: 409 };
  }
  if (otherOpen) return { error: `Periode "${otherOpen.name}" masih terbuka. Tutup dulu sebelum membuka periode lain.`, status: 409 };
  if (itemCount === 0) return { error: 'Periode belum punya produk. Tambahkan produk dan kuota dulu.', status: 400 };
  if (action === 'reopen' && newClosesAt) {
    if (newClosesAt.getTime() <= now.getTime()) return { error: 'Waktu tutup baru harus setelah sekarang.', status: 400 };
    if (period.opens_at && newClosesAt.getTime() <= period.opens_at.getTime()) return { error: 'Waktu tutup baru harus setelah waktu buka.', status: 400 };
    return { to: 'open' };
  }
  // Tepat di closes_at sudah tutup (sama dengan storefront), jadi <= di sini = now >= closes_at.
  if (period.closes_at.getTime() <= now.getTime()) {
    return { error: action === 'reopen' ? 'Atur waktu tutup baru untuk membuka kembali.' : 'Waktu tutup periode sudah lewat. Ubah waktu tutup dulu.', status: 400 };
  }
  return { to: 'open' };
}

/** Jalankan transisi open/close/reopen dalam satu transaksi (baris periode dikunci). */
export async function changePeriodStatus(
  sql: { begin: <T>(fn: (tx: PgTx) => Promise<T>) => Promise<T> },
  id: string,
  action: PoTransition,
  opts: { closesAt?: Date } = {},
): Promise<{ error: string; status: number } | { ok: true; status: PoStatus }> {
  try {
    return await sql.begin(async tx => {
      const cur = await getPeriod(tx, id, true);
      if (!cur) return { error: 'Periode tidak ditemukan.', status: 404 };
      let otherOpen: { name: string } | null = null;
      let itemCount = 0;
      if (action !== 'close') {
        const [o] = await tx<{ name: string }[]>`select name from po_periods where status = 'open' and id <> ${id} limit 1`;
        otherOpen = o ?? null;
        const [c] = await tx<{ n: number }[]>`select count(*)::int as n from po_period_items where period_id = ${id}`;
        itemCount = c?.n ?? 0;
      }
      const newClosesAt = action === 'reopen' ? opts.closesAt : undefined;
      const d = decideTransition(action, cur, otherOpen, itemCount, new Date(), newClosesAt);
      if ('error' in d) return d;
      if (d.to === 'closed') await tx`update po_periods set status = 'closed', closed_at = now(), updated_at = now() where id = ${id}`;
      else if (newClosesAt) await tx`update po_periods set status = 'open', closes_at = ${newClosesAt}, closed_at = null, updated_at = now() where id = ${id}`;
      else await tx`update po_periods set status = 'open', closed_at = null, updated_at = now() where id = ${id}`;
      return { ok: true as const, status: d.to };
    });
  } catch (err) {
    // Indeks unik po_periods_one_open: dua permintaan buka bersamaan.
    if (isUniqueViolation(err)) return { error: 'Sudah ada periode PO lain yang terbuka. Tutup dulu sebelum membuka periode lain.', status: 409 };
    throw err;
  }
}

/** Peserta periode; pesanan dibatalkan hanya ikut bila `withCancelled`. */
export async function loadParticipants(sql: PgTx, periodId: string, withCancelled: boolean) {
  const rows = withCancelled
    ? await sql<OrderRow[]>`select * from orders where po_period_id = ${periodId} order by created_at asc`
    : await sql<OrderRow[]>`select * from orders where po_period_id = ${periodId} and status <> 'dibatalkan' order by created_at asc`;
  return rows.map(r => {
    const o = rowToOrder(r);
    return {
      orderId: o.id, invoiceNo: o.invoiceNo, customerName: o.customerName, customerPhone: o.customerPhone,
      source: o.source, items: o.items as { name?: string; weight?: string; qty: number; price: number; subtotal: number }[],
      total: o.total, status: o.status, paymentStatus: o.paymentStatus,
      fulfillmentStatus: o.fulfillmentStatus ?? null, createdAt: r.created_at.toISOString(),
    };
  });
}

/** Rekap per produk + total (terpesan = non-batal, belum selesai = pending, stok = products.stock_qty). */
export async function loadRecap(sql: PgTx, periodId: string) {
  const [items, used, pending, orderCount] = await Promise.all([getPeriodItems(sql, periodId), getUsedByProduct(sql, periodId), getPendingByProduct(sql, periodId), countOrders(sql, periodId)]);
  const info = await getProductInfo(sql, items.map(i => i.product_id));
  const rows = buildRecap(items.map(i => ({ productId: i.product_id, quota: i.quota })), used, info, pending);
  return { recap: rows, totals: recapTotals(rows, orderCount) };
}

/**
 * Dipanggil di DALAM transaksi edit item pesanan ber-`po_period_id` (PUT /api/orders/[id]). Urutan kunci
 * sama dengan reservePoForKasir: periode -> item periode (pesanan itu sendiri sudah dikunci route).
 * Terpakai dihitung TANPA pesanan ini; qty baru tidak boleh melebihi sisa kuota (admin tidak boleh
 * melampaui kuota lewat edit) dan semua item harus produk periode (tanpa campur). Penurunan/tetap qty
 * suatu produk tidak ditolak karena kuota (data lama yang sudah terlanjur melebihi tetap bisa diperbaiki).
 * Harga item PO mengikuti `price_override` (bila ada). Melempar PoIssueError (409) bila ditolak.
 */
export async function enforcePoQuotaForEdit<T extends KasirPoItem>(
  tx: PgTx, periodId: string, orderItemsBefore: { productId?: string; qty?: unknown }[], items: T[],
): Promise<{ items: T[]; priceChanged: boolean }> {
  const period = await getPeriod(tx, periodId, true);
  if (!period) throw new Error('Periode PO pesanan ini tidak ditemukan.');
  const pitems = await getPeriodItems(tx, periodId, true);
  const usedAll = await getUsedByProduct(tx, periodId);
  const oldQty = sumQtyByProduct(orderItemsBefore);
  const usedByOthers = new Map([...usedAll].map(([pid, n]) => [pid, Math.max(0, n - (oldQty.get(pid) ?? 0))]));
  const ids = [...new Set([...items.map(i => i.productId).filter((x): x is string => !!x), ...pitems.map(i => i.product_id)])];
  const info = await getProductInfo(tx, ids);
  const names = new Map([...info].map(([id, p]) => [id, p.name]));
  for (const it of items) if (it.productId && !names.has(it.productId) && typeof it.name === 'string') names.set(it.productId, it.name);
  const quotaBy = new Map(pitems.map(i => [i.product_id, i.quota]));
  const want = sumQtyByProduct(items);
  // Hanya produk yang qty-nya bertambah (atau bukan milik periode) yang diperiksa terhadap kuota.
  const toCheck = new Map([...want].filter(([pid, q]) => !quotaBy.has(pid) || q > (oldQty.get(pid) ?? 0)));
  const issues = checkQuotaForOrder(toCheck, quotaBy, usedByOthers, names);
  for (const it of items) if (!it.productId) issues.push({ name: String(it.name ?? 'Item'), reason: 'mixed' });
  if (issues.length > 0) throw new PoIssueError(poIssueMessage(issues), issues);
  const priceBy = new Map(pitems.map(i => [i.product_id, poOverridePrice(i.price_override)]));
  let priceChanged = false;
  const priced = items.map(it => {
    const override = it.productId ? priceBy.get(it.productId) : null;
    if (override == null || Number(it.price) === override) return it;
    priceChanged = true;
    return { ...it, price: override, subtotal: override * (Number(it.qty) || 0) };
  });
  return { items: priced, priceChanged };
}
