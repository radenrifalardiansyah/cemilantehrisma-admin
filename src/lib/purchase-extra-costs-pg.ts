import { randomUUID } from 'crypto';
import type { PgTx } from '@/lib/doc-number';
import type { getSql } from '@/lib/db';
import { SHIPMENT_EXTRA_COST_TYPES, parseStoredExtraCosts } from '@/lib/shipment-extra-costs';
import { PURCHASE_EXTRA_COST_SOURCE, purchaseCostDescription, type PurchaseExtraCost } from '@/lib/purchase-extra-costs';
import { supplierKeyOf } from '@/lib/shopping-pdf-data';

type Db = PgTx | ReturnType<typeof getSql>;

// Hapus lalu tulis ulang Pengeluaran biaya tambahan milik satu pembelian supaya sama persis dengan `costs`
// (kosong = hapus semua). Saldo dompet TIDAK dicek di sini: panggil di dalam guardWalletBalances milik pemanggil.
export async function replacePurchaseCostExpensesTx(pgTx: PgTx, a: {
  purchaseId: string; supplierName: string; date: string; costs: PurchaseExtraCost[];
}): Promise<void> {
  await pgTx`delete from expenses where source_type = ${PURCHASE_EXTRA_COST_SOURCE} and source_id = ${a.purchaseId}`;
  if (a.costs.length === 0) return;
  const walletIds = [...new Set(a.costs.map(c => c.walletId))];
  const found = await pgTx<{ id: string }[]>`select id from wallets where id in ${pgTx(walletIds)}`;
  if (found.length !== walletIds.length) throw new Error('Dompet untuk biaya tambahan tidak ditemukan — pilih ulang dompetnya.');
  for (const c of a.costs) {
    await pgTx`
      insert into expenses (id, category, description, amount, date, note, wallet_id, source_type, source_id, created_at, updated_at)
      values (${randomUUID()}, ${SHIPMENT_EXTRA_COST_TYPES[c.type].category}, ${purchaseCostDescription(c, a.supplierName)}, ${c.amount}, ${a.date},
        ${'Otomatis dari biaya tambahan pembelian bahan baku. Tidak mengubah total pembelian / harga bahan.'}, ${c.walletId}, ${PURCHASE_EXTRA_COST_SOURCE}, ${a.purchaseId}, now(), now())
    `;
  }
}

// ── Rencana biaya Daftar Belanja (tabel material_shopping_costs), satu baris per daftar = tanggal + supplier ──

export interface ShoppingListRef { shopping_date: string; supplier_id: string | null; supplier_name: string }
/** Kunci daftar, identik dengan ShoppingGroup.key di klien. */
export const shoppingListKey = (r: ShoppingListRef) =>
  `${r.shopping_date}|${supplierKeyOf({ supplierId: r.supplier_id ?? undefined, supplierName: r.supplier_name ?? '' })}`;

export async function loadShoppingCosts(db: Db, date?: string): Promise<Record<string, PurchaseExtraCost[]>> {
  const rows = date
    ? await db<{ key: string; extra_costs: unknown }[]>`select key, extra_costs from material_shopping_costs where shopping_date = ${date}`
    : await db<{ key: string; extra_costs: unknown }[]>`select key, extra_costs from material_shopping_costs`;
  return Object.fromEntries(rows.map(r => [r.key, parseStoredExtraCosts(r.extra_costs)]));
}

/** Ambil lalu hapus rencana biaya sebuah daftar (baris dikunci oleh delete). */
export async function takeShoppingCostsTx(pgTx: PgTx, key: string): Promise<PurchaseExtraCost[]> {
  const rows = await pgTx<{ extra_costs: unknown }[]>`delete from material_shopping_costs where key = ${key} returning extra_costs`;
  return rows.flatMap(r => parseStoredExtraCosts(r.extra_costs));
}

/** Tambahkan biaya ke rencana daftar (digabung bila daftar tanggal + supplier itu sudah punya rencana). */
export async function addShoppingCostsTx(pgTx: PgTx, key: string, costs: PurchaseExtraCost[]): Promise<void> {
  if (costs.length === 0) return;
  const all = [...await takeShoppingCostsTx(pgTx, key), ...costs];
  await pgTx`
    insert into material_shopping_costs (key, shopping_date, extra_costs, updated_at)
    values (${key}, ${key.slice(0, 10)}, ${JSON.stringify(all)}, now())
    on conflict (key) do update set extra_costs = excluded.extra_costs, updated_at = now()
  `;
}

/** Buang rencana biaya bila daftarnya tidak lagi punya item menunggu, supaya tidak muncul di daftar baru berkunci sama. */
export async function pruneShoppingCostsTx(pgTx: PgTx, refs: ShoppingListRef[]): Promise<void> {
  for (const key of new Set(refs.map(shoppingListKey))) {
    const rows = await pgTx<ShoppingListRef[]>`
      select shopping_date, supplier_id, supplier_name from material_shopping_items where shopping_date = ${key.slice(0, 10)} and status = 'pending'
    `;
    if (!rows.some(r => shoppingListKey(r) === key)) await takeShoppingCostsTx(pgTx, key);
  }
}
