import { isValidDueDate } from '@/lib/receivable';
import type { PayableRow } from '@/lib/payables-core';
import type { ReceivableItem } from '@/lib/mitra-receivables-core';

// Agenda jatuh tempo untuk widget Kalender (section `agenda` di /api/widgets/summary). Modul MURNI (aman diimpor klien dan server).
//
// SUMBER: (a) piutang rekap Mitra yang belum lunas dan punya jatuh tempo (izin 'consignment' view; title "Piutang <lokasi>"; tab 'consignment'),
//         (b) hutang pembelian bahan baku yang belum lunas dan punya jatuh tempo (izin 'materials' view, sama dengan tab Bahan Baku > Hutang;
//             title "Hutang <pemasok>"; tab 'materials'). Jumlah = SISA (bukan total). Yang lunas (sisa <= toleransi) tidak muncul.
// TANGGAL & OVERDUE: tanggal jatuh tempo adalah hari kalender WIB (yyyy-mm-dd). overdue = jatuh tempo < hari ini (WIB); hari jatuh tempo itu sendiri BELUM overdue.
//   - jatuh tempo di dalam [from, to]  -> satu butir per rekap/pembelian pada tanggal jatuh temponya (overdue true bila sudah lewat dari hari ini);
//   - jatuh tempo SEBELUM `from` dan masih belum lunas (pasti overdue bila from <= hari ini; dilaporkan overdue true) -> digabung jadi SATU butir per jenis pada
//     tanggal `from`: "Piutang lewat jatuh tempo (N rekap)" / "Hutang lewat jatuh tempo (N pembelian)", jumlah = total sisa;
//   - jatuh tempo setelah `to` tidak ditampilkan.
// URUTAN & BATAS: tanggal naik, lalu jumlah turun, lalu jenis (piutang dulu) dan judul; maksimal AGENDA_MAX_ITEMS butir (yang tanggalnya paling akhir terpotong).

export interface AgendaDue {
  /** YYYY-MM-DD (hari kalender WIB) */
  date: string;
  kind: 'receivable' | 'payable';
  title: string;
  /** sisa yang harus dibayar/diterima (Rupiah) */
  amount: number;
  /** id tab untuk openTab */
  tab: string;
  overdue: boolean;
}

export const AGENDA_MAX_ITEMS = 50;
export const AGENDA_MAX_SPAN_DAYS = 62;   // to - from (hari) maksimal

const dayNum = (ymd: string) => Math.floor(Date.parse(`${ymd}T00:00:00Z`) / 86_400_000);

/** Validasi from/to: tanggal ISO nyata, from <= to, rentang (to - from) maks AGENDA_MAX_SPAN_DAYS hari. null = tidak valid. */
export function parseAgendaRange(from: unknown, to: unknown): { from: string; to: string } | null {
  if (!isValidDueDate(from) || !isValidDueDate(to)) return null;
  const span = dayNum(to) - dayNum(from);
  if (span < 0 || span > AGENDA_MAX_SPAN_DAYS) return null;
  return { from, to };
}

export interface AgendaInput { receivables: ReceivableItem[] | null; payables: PayableRow[] | null; from: string; to: string; today: string }

export function buildAgenda({ receivables, payables, from, to, today }: AgendaInput): AgendaDue[] {
  const out: AgendaDue[] = [];
  const r2 = (n: number) => Math.round(n * 100) / 100;

  const add = <T extends { dueDate: string | null; remaining: number }>(
    rows: T[] | null, kind: AgendaDue['kind'], tab: string, titleOf: (r: T) => string, lateLabel: (n: number) => string,
  ) => {
    if (!rows) return;
    let lateCount = 0, lateSum = 0;
    for (const r of rows) {
      if (!r.dueDate) continue;
      if (r.dueDate > to) continue;
      if (r.dueDate < from) { lateCount += 1; lateSum += r.remaining; continue; }
      out.push({ date: r.dueDate, kind, title: titleOf(r), amount: r.remaining, tab, overdue: r.dueDate < today });
    }
    if (lateCount > 0) out.push({ date: from, kind, title: lateLabel(lateCount), amount: r2(lateSum), tab, overdue: true });
  };

  add(receivables, 'receivable', 'consignment', r => `Piutang ${(r as unknown as ReceivableItem).locationName.trim() || 'Mitra'}`, n => `Piutang lewat jatuh tempo (${n} rekap)`);
  add(payables, 'payable', 'materials', r => `Hutang ${(r as unknown as PayableRow).supplierName.trim() || 'Pemasok'}`, n => `Hutang lewat jatuh tempo (${n} pembelian)`);

  out.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount || a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title, 'id'));
  return out.slice(0, AGENDA_MAX_ITEMS);
}
