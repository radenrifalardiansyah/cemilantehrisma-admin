import { randomUUID } from 'crypto';
import { getDb } from '@/lib/firebase-admin';
import { computeWalletBalance } from '@/lib/wallet-balance';
import { wibDateKey } from '@/lib/date';
import { ShipmentActionError } from '@/lib/shipment-status';
import {
  SHIPMENT_EXTRA_COST_SOURCE, SHIPMENT_EXTRA_COST_TYPES, extraCostExpenseDescription, type ShipmentExtraCost,
} from '@/lib/shipment-extra-costs';

type PgTx = NonNullable<Parameters<typeof computeWalletBalance>[5]>;

// Tulis ulang Pengeluaran milik sebuah Kirim Stok supaya sama persis dengan `costs` (approve, edit
// pengiriman approved). Dipanggil DI DALAM transaksi pengiriman, jadi efek stok + pengeluaran
// commit/rollback bersama. `costs` kosong = hapus semua pengeluarannya (dipakai juga saat hapus).
//
// Saldo: dompet dikunci (advisory lock, urut) seperti POST Pengeluaran. Hanya dompet yang bebannya
// NAIK dibanding sebelumnya yang divalidasi — edit yang tidak menambah biaya tidak boleh terblokir
// hanya karena saldo dompet itu sudah terpakai transaksi lain.
export async function syncShipmentExtraCostExpenses(pgTx: PgTx, s: {
  shipmentId: string; locationName: string; createdAt: Date; costs: ShipmentExtraCost[];
}): Promise<void> {
  const old = await pgTx<{ wallet_id: string | null; amount: string }[]>`
    select wallet_id, amount from expenses where source_type = ${SHIPMENT_EXTRA_COST_SOURCE} and source_id = ${s.shipmentId}
  `;
  if (old.length === 0 && s.costs.length === 0) return;

  const sumBy = (rows: { walletId: string | null; amount: number }[]) => {
    const m = new Map<string, number>();
    for (const r of rows) if (r.walletId) m.set(r.walletId, (m.get(r.walletId) ?? 0) + r.amount);
    return m;
  };
  const oldByWallet = sumBy(old.map(r => ({ walletId: r.wallet_id, amount: Number(r.amount) || 0 })));
  const newByWallet = sumBy(s.costs);
  const walletIds = [...new Set([...oldByWallet.keys(), ...newByWallet.keys()])].sort();
  for (const id of walletIds) await pgTx`select pg_advisory_xact_lock(hashtext(${id}))`;

  await pgTx`delete from expenses where source_type = ${SHIPMENT_EXTRA_COST_SOURCE} and source_id = ${s.shipmentId}`;

  const db = getDb();
  for (const [walletId, need] of newByWallet) {
    const [w] = await pgTx<{ initial_balance: string; name: string }[]>`select initial_balance, name from wallets where id = ${walletId}`;
    if (!w) throw new ShipmentActionError('Dompet untuk biaya tambahan tidak ditemukan — pilih ulang dompetnya.');
    if (need <= (oldByWallet.get(walletId) ?? 0)) continue;
    // Pengeluaran lama pengiriman ini sudah dihapus di atas → saldo di sini sudah "mengembalikan" bagian lamanya.
    const balance = await computeWalletBalance(db, walletId, Number(w.initial_balance) || 0, undefined, undefined, pgTx);
    if (need > balance) {
      throw new ShipmentActionError(
        `Saldo dompet "${w.name}" tidak cukup untuk biaya tambahan kirim (butuh Rp${need.toLocaleString('id-ID')}, saldo Rp${Math.round(balance).toLocaleString('id-ID')}).`,
      );
    }
  }

  const dateKey = wibDateKey(s.createdAt);
  for (const c of s.costs) {
    await pgTx`
      insert into expenses (id, category, description, amount, date, note, wallet_id, source_type, source_id, created_at, updated_at)
      values (${randomUUID()}, ${SHIPMENT_EXTRA_COST_TYPES[c.type].category}, ${extraCostExpenseDescription(c, s.locationName, dateKey)},
        ${c.amount}, ${dateKey}, ${'Otomatis dari Mitra > Kirim Stok. Tidak mengubah harga titip / nilai titip pengiriman.'},
        ${c.walletId}, ${SHIPMENT_EXTRA_COST_SOURCE}, ${s.shipmentId}, now(), now())
    `;
  }
}
