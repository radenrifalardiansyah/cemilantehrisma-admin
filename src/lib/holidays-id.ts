// Hari libur nasional dan cuti bersama Indonesia (data statis) untuk widget Kalender.
// DATA HARUS DIPERBARUI TIAP TAHUN setelah SKB 3 Menteri terbit (biasanya akhir tahun sebelumnya). Tahun di luar data -> [] (tanpa galat).
//
// Sumber/ketepatan:
// - 2026: mengikuti SKB 3 Menteri tentang Hari Libur Nasional dan Cuti Bersama 2026 sejauh diketahui penulis. Tanggal hari raya berbasis rukyat/hijriah
//   (Isra Mikraj, Idul Fitri, Idul Adha, Tahun Baru Islam, Maulid) dan Waisak diberi `approx: true`: penetapan sebenarnya (sidang isbat/pemerintah) bisa
//   bergeser satu hari dan harus dicek ulang terhadap SKB yang berlaku. Cuti bersama yang menempel pada hari raya itu ikut `approx`.
// - 2027: SKB belum diverifikasi saat data ini ditulis. HANYA tanggal tetap (1 Jan, 1 Mei, 1 Jun, 17 Agu, 25 Des) yang pasti; hari raya lain berupa
//   PERKIRAAN astronomi/kalender (`approx: true`) dan TIDAK ada cuti bersama 2027 (belum ditetapkan, tidak dikarang). Perbarui setelah SKB 2027 terbit.

export type HolidayKind = 'libur' | 'cuti-bersama';
export interface Holiday { date: string; name: string; kind: HolidayKind; approx?: boolean }

const L = (date: string, name: string, approx?: boolean): Holiday => ({ date, name, kind: 'libur', ...(approx ? { approx: true } : {}) });
const C = (date: string, name: string, approx?: boolean): Holiday => ({ date, name, kind: 'cuti-bersama', ...(approx ? { approx: true } : {}) });

const DATA: Holiday[] = [
  // ── 2026 ──
  L('2026-01-01', 'Tahun Baru 2026 Masehi'),
  L('2026-01-16', 'Isra Mikraj Nabi Muhammad SAW', true),
  L('2026-02-17', 'Tahun Baru Imlek 2577 Kongzili'),
  C('2026-02-16', 'Cuti Bersama Tahun Baru Imlek'),
  L('2026-03-19', 'Hari Suci Nyepi (Tahun Baru Saka 1948)'),
  C('2026-03-18', 'Cuti Bersama Hari Suci Nyepi'),
  C('2026-03-20', 'Cuti Bersama Idul Fitri 1447 H', true),
  L('2026-03-21', 'Idul Fitri 1447 H', true),
  L('2026-03-22', 'Idul Fitri 1447 H', true),
  C('2026-03-23', 'Cuti Bersama Idul Fitri 1447 H', true),
  C('2026-03-24', 'Cuti Bersama Idul Fitri 1447 H', true),
  L('2026-04-03', 'Wafat Yesus Kristus'),
  L('2026-04-05', 'Hari Paskah'),
  L('2026-05-01', 'Hari Buruh Internasional'),
  L('2026-05-14', 'Kenaikan Yesus Kristus'),
  C('2026-05-15', 'Cuti Bersama Kenaikan Yesus Kristus'),
  L('2026-05-27', 'Idul Adha 1447 H', true),
  C('2026-05-28', 'Cuti Bersama Idul Adha 1447 H', true),
  L('2026-05-31', 'Hari Raya Waisak 2570 BE', true),
  L('2026-06-01', 'Hari Lahir Pancasila'),
  L('2026-06-16', 'Tahun Baru Islam 1448 H', true),
  L('2026-08-17', 'Hari Kemerdekaan Republik Indonesia'),
  L('2026-08-25', 'Maulid Nabi Muhammad SAW', true),
  L('2026-12-25', 'Hari Raya Natal'),
  C('2026-12-24', 'Cuti Bersama Hari Raya Natal'),
  // ── 2027 (tanggal tetap pasti; lainnya perkiraan, lihat komentar kepala) ──
  L('2027-01-01', 'Tahun Baru 2027 Masehi'),
  L('2027-01-05', 'Isra Mikraj Nabi Muhammad SAW', true),
  L('2027-02-06', 'Tahun Baru Imlek 2578 Kongzili', true),
  L('2027-03-09', 'Hari Suci Nyepi (Tahun Baru Saka 1949)', true),
  L('2027-03-10', 'Idul Fitri 1448 H', true),
  L('2027-03-11', 'Idul Fitri 1448 H', true),
  L('2027-03-26', 'Wafat Yesus Kristus', true),
  L('2027-03-28', 'Hari Paskah', true),
  L('2027-05-01', 'Hari Buruh Internasional'),
  L('2027-05-06', 'Kenaikan Yesus Kristus', true),
  L('2027-05-17', 'Idul Adha 1448 H', true),
  L('2027-05-20', 'Hari Raya Waisak 2571 BE', true),
  L('2027-06-01', 'Hari Lahir Pancasila'),
  L('2027-06-06', 'Tahun Baru Islam 1449 H', true),
  L('2027-08-15', 'Maulid Nabi Muhammad SAW', true),
  L('2027-08-17', 'Hari Kemerdekaan Republik Indonesia'),
  L('2027-12-25', 'Hari Raya Natal'),
].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

/** YYYY-MM-DD yang benar-benar ada di kalender (menolak 2026-02-30, format lain, dan non-string). */
export function isISODate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Libur/cuti bersama pada rentang [fromISO, toISO] (inklusif), urut tanggal. Masukan tidak valid atau from > to -> []. */
export function holidaysInRange(fromISO: string, toISO: string): Holiday[] {
  if (!isISODate(fromISO) || !isISODate(toISO) || fromISO > toISO) return [];
  return DATA.filter(h => h.date >= fromISO && h.date <= toISO).map(h => ({ ...h }));
}

/** Entri pertama pada tanggal itu (libur nasional didahulukan bila ada keduanya), atau null. */
export function holidayOn(dateISO: string): Holiday | null {
  if (!isISODate(dateISO)) return null;
  const hits = DATA.filter(h => h.date === dateISO);
  return hits.find(h => h.kind === 'libur') ?? hits[0] ?? null;
}
