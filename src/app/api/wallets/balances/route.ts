import { NextRequest } from 'next/server';
import { getSql } from '@/lib/db';
import { requirePermission } from '@/lib/rbac';
import { computeWalletBalances } from '@/lib/wallet-balances-core';

// Tahap 6 migrasi (lihat plan gleaming-wondering-quokka.md) — pengganti pola lama yang ternyata
// diduplikasi di 3 tempat (useWalletBalances di src/lib/useWallets.ts, WalletsTab.tsx, dan
// FinanceReportTab.tsx "Saldo Kas Saat Ini"): masing-masing fetch SELURUH histori income/expenses/
// capital/orders/consignment-recap/wallet-transfers (from=2000-01-01) lalu hitung saldo di browser.
// Sekarang: 1 endpoint, hitung di server — SEMUA sumber (income/expenses/capital/wallet_transfers/
// orders/consignment_recaps, sejak Tahap 12 & 13) sudah di Postgres, dihitung SQL SUM langsung
// tiap request (murah, tidak ada quota harian di Postgres, jadi selalu fresh tanpa perlu
// cache/invalidasi manual sama sekali).
//
// Ke-6 tabel Postgres digabung jadi SATU query (UNION ALL + SUM ... FILTER) alih-alih beberapa
// query terpisah lewat Promise.all — bukan cuma soal efisiensi (1 round trip), tapi wajib:
// beberapa query Postgres konkuren lewat 1 koneksi pool bergantung pada pipelining postgres.js,
// dan pipelining itu terbukti macet total (bukan cuma lambat) lewat PgBouncer transaction-mode
// Supabase — lihat komentar di src/lib/db.ts. 1 query = tidak ada yang perlu dipipeline sama sekali.
//
// Response:
// - `balances`: saldo per walletId (initialBalance dompet + semua transaksi milik dompet itu).
// - `unassigned`: entri lama tanpa walletId (dari sebelum fitur Dompet ada) — dipakai WalletsTab &
//   FinanceReportTab untuk bucket "Belum Ditentukan". Transfer antar dompet tidak pernah masuk
//   sini (selalu antara 2 dompet nyata). Entri capital_entries ber-`is_adjustment` (tombol
//   "Nolkan Saldo" di Modal & Prive) dikecualikan total dari modal/prive di bawah — itu murni
//   penyeimbang pembukuan tanpa dompet, bukan kas riil yang "belum ditentukan dompetnya".
// - `totalTx`: total transaksi SEMUA dompet + unassigned digabung, TANPA initialBalance dompet
//   manapun dan TANPA transfer (saling meniadakan kalau dijumlah semua dompet) — dipakai
//   FinanceReportTab untuk "allTimeTxSaldo" (ditambah `saldoAwal` terpisah di sana).

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, 'wallets', 'view');
  if (guard instanceof Response) return guard;

  // `?before=yyyy-mm-dd` (opsional) — hanya hitung transaksi SEBELUM hari itu (hari kalender WIB).
  // Dipakai Jurnal Kas di Laporan Keuangan untuk saldo pembuka periode: saldoAwal + totalTx
  // sebelum tanggal `from` periode yang dipilih.
  const beforeParam = req.nextUrl.searchParams.get('before');
  const before = beforeParam && /^\d{4}-\d{2}-\d{2}$/.test(beforeParam) ? beforeParam : null;

  return Response.json(await computeWalletBalances(getSql(), before));
}
