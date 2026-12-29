import type { TransactionSql } from 'postgres';
import type { rowToOrder } from '@/lib/orders-pg';

type OrderRowView = Pick<ReturnType<typeof rowToOrder>, 'status' | 'paymentStatus' | 'walletId'>;

// Dompet yang saldonya memuat uang pesanan ini (syarat sama dengan computeWalletBalance); null = belum dihitung di dompet.
// Pembayaran cicilan dijaga terpisah: pesanan bercicilan tidak bisa dibatalkan/dihapus sebelum pembayarannya dibatalkan.
export function orderMoneyWallet(o: OrderRowView): string | null {
  return o.walletId && o.status !== 'baru' && o.status !== 'dibatalkan' && o.paymentStatus !== 'belum_lunas' ? o.walletId : null;
}

/**
 * Kunci dompet pesanan SEBELUM baris stok dikunci (urutan sama dengan retur: pesanan → dompet → stok, supaya tidak deadlock).
 * Hasilnya diberikan ke guardWalletBalances saat menulis perubahan pesanan.
 */
export async function lockOrderWallet(pgTx: TransactionSql, o: OrderRowView): Promise<string | null> {
  const walletId = orderMoneyWallet(o);
  if (walletId) await pgTx`select pg_advisory_xact_lock(hashtext(${walletId}))`;
  return walletId;
}
