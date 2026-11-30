import type postgres from 'postgres';
import { wibDayStart } from '@/lib/date';

// Perhitungan saldo dompet (satu query UNION ALL, lihat komentar panjang di src/app/api/wallets/balances/route.ts). Dipisah supaya route itu dan
// widget Saldo Dompet (/api/widgets/summary) memakai logika yang SAMA persis.

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- lihat catatan yang sama di src/lib/wallet-balance.ts
type PgClient = postgres.ISql<{}>;

interface PgTotalsRow {
  wallet_id: string | null;
  initial: string | null;
  income: string | null; expense: string | null;
  modal: string | null; prive: string | null;
  transfer_in: string | null; transfer_out: string | null;
  order_revenue: string | null; recap_revenue: string | null;
}
interface WalletTotals { initial: number; income: number; expense: number; modal: number; prive: number; transferIn: number; transferOut: number; orderRevenue: number; recapRevenue: number }

const EMPTY_TOTALS: WalletTotals = { initial: 0, income: 0, expense: 0, modal: 0, prive: 0, transferIn: 0, transferOut: 0, orderRevenue: 0, recapRevenue: 0 };

export interface WalletBalancesResult { balances: Record<string, number>; unassigned: number; totalTx: number }

/** `before` (yyyy-mm-dd, opsional): hanya transaksi SEBELUM hari kalender WIB itu. */
export async function computeWalletBalances(sql: PgClient, before: string | null = null): Promise<WalletBalancesResult> {
  const byDate = before ? sql`and date < ${before}` : sql``;
  const byPaidAt = before ? sql`and paid_at < ${wibDayStart(before).toDate()}` : sql``;
  const byCreatedAt = before ? sql`and created_at < ${wibDayStart(before).toDate()}` : sql``;

  // `wallets.initial_balance` digabung jadi salah satu "kind" di UNION ALL yang sama (bukan
  // query terpisah) — supaya SETIAP dompet (bahkan yang belum ada transaksi sama sekali) tetap
  // muncul di hasil group-by, dan tidak perlu lagi query daftar dompet secara terpisah.
  const pgRows = await sql<PgTotalsRow[]>`
    select
      wallet_id,
      sum(amount) filter (where kind = 'initial') as initial,
      sum(amount) filter (where kind = 'income') as income,
      sum(amount) filter (where kind = 'expense') as expense,
      sum(amount) filter (where kind = 'modal') as modal,
      sum(amount) filter (where kind = 'prive') as prive,
      sum(amount) filter (where kind = 'transfer_in') as transfer_in,
      sum(amount) filter (where kind = 'transfer_out') as transfer_out,
      sum(amount) filter (where kind = 'order_revenue') as order_revenue,
      sum(amount) filter (where kind = 'recap_revenue') as recap_revenue
    from (
      select id as wallet_id, initial_balance as amount, 'initial' as kind from wallets
      union all
      select wallet_id, amount, 'income' as kind from income where true ${byDate}
      union all
      select wallet_id, amount, 'expense' as kind from expenses where true ${byDate}
      union all
      select wallet_id, amount, 'modal' as kind from capital_entries where type = 'modal' and not is_adjustment ${byDate}
      union all
      select wallet_id, amount, 'prive' as kind from capital_entries where type = 'prive' and not is_adjustment ${byDate}
      union all
      select to_wallet_id as wallet_id, amount, 'transfer_in' as kind from wallet_transfers where true ${byDate}
      union all
      select from_wallet_id as wallet_id, amount, 'transfer_out' as kind from wallet_transfers where true ${byDate}
      union all
      select wallet_id, total as amount, 'order_revenue' as kind from orders
        where status != 'baru' and payment_status != 'belum_lunas' and status != 'dibatalkan'
          and not exists (select 1 from order_payments p where p.order_id = orders.id) ${byCreatedAt}
      union all
      select wallet_id, amount, 'order_revenue' as kind from order_payments where true ${byPaidAt}
      union all
      select wallet_id, total_revenue as amount, 'recap_revenue' as kind from consignment_recaps r
        where payment_status != 'belum_lunas'
          and not exists (select 1 from consignment_recap_payments p where p.recap_id = r.id and not p.voided) ${byCreatedAt}
      union all
      select wallet_id, amount, 'recap_revenue' as kind from consignment_recap_payments where not voided ${byPaidAt}
    ) combined
    group by wallet_id
  `;

  const pgByWallet = new Map<string, WalletTotals>();
  let pgUnassigned: WalletTotals = EMPTY_TOTALS;
  pgRows.forEach(r => {
    const totals: WalletTotals = {
      initial: Number(r.initial) || 0,
      income: Number(r.income) || 0, expense: Number(r.expense) || 0,
      modal: Number(r.modal) || 0, prive: Number(r.prive) || 0,
      transferIn: Number(r.transfer_in) || 0, transferOut: Number(r.transfer_out) || 0,
      orderRevenue: Number(r.order_revenue) || 0, recapRevenue: Number(r.recap_revenue) || 0,
    };
    if (r.wallet_id) pgByWallet.set(r.wallet_id, totals);
    else pgUnassigned = totals;
  });

  const balances: Record<string, number> = {};
  pgByWallet.forEach((t, id) => {
    balances[id] = t.initial
      + t.income + t.modal + t.transferIn + t.orderRevenue + t.recapRevenue
      - t.expense - t.prive - t.transferOut;
  });

  const unassigned = pgUnassigned.income + pgUnassigned.modal + pgUnassigned.orderRevenue + pgUnassigned.recapRevenue
    - pgUnassigned.expense - pgUnassigned.prive;

  let totalTx = 0;
  for (const t of [...pgByWallet.values(), pgUnassigned]) {
    totalTx += t.income + t.modal + t.orderRevenue + t.recapRevenue - t.expense - t.prive;
  }

  return { balances, unassigned, totalTx };
}
