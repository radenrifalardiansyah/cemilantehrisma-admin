import type { Worksheet } from 'exceljs';
import { cellText } from '@/lib/excel-cell';

/**
 * Cari baris judul kolom (10 baris pertama): baris yang mengenali kolom BERBEDA paling banyak dan memuat salah satu
 * kolom `required`; bila sama banyak, yang paling atas. Tidak cukup mengambil baris pertama yang cocok: judul &
 * petunjuk template juga memuat kata seperti "nama" atau "No. HP", dan sel gabungan mengulang teks itu di semua kolom.
 */
export function findHeaderRow<K extends string>(
  ws: Worksheet, detect: (header: string) => K | null, required: K[],
): { rowNumber: number; columns: Map<number, K> } | null {
  let best: { rowNumber: number; columns: Map<number, K> } | null = null;
  let bestCount = 0;
  for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
    const columns = new Map<number, K>();
    ws.getRow(r).eachCell((cell, colNumber) => {
      const field = detect(cellText(cell.value));
      if (field) columns.set(colNumber, field);
    });
    const fields = new Set(columns.values());
    if (fields.size > bestCount && required.some(k => fields.has(k))) { best = { rowNumber: r, columns }; bestCount = fields.size; }
  }
  return best;
}
