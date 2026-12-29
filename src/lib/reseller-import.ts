import ExcelJS from 'exceljs';
import { cellText } from '@/lib/excel-cell';
import { findHeaderRow } from '@/lib/import-header';
import type { ResellerStatus } from '@/lib/resellers';

// Template & pembaca Excel Import Reseller.
const RESELLER_TEMPLATE_COLS = [
  { header: 'No. HP*',       key: 'phone',       width: 18 },
  { header: 'Nama*',         key: 'name',        width: 24 },
  { header: 'Kota',          key: 'city',        width: 16 },
  { header: 'Alamat',        key: 'address',     width: 32 },
  { header: 'Bank',          key: 'bankName',    width: 16 },
  { header: 'No. Rekening',  key: 'bankAccount', width: 18 },
  { header: 'Atas Nama',     key: 'bankHolder',  width: 20 },
  { header: 'Status',        key: 'status',      width: 14 },
] as const;

type ResellerTemplateKey = typeof RESELLER_TEMPLATE_COLS[number]['key'];

function detectResellerColumn(header: string): ResellerTemplateKey | null {
  const h = header.toLowerCase();
  if (h.includes('hp') || h.includes('whatsapp') || h.includes('telp') || h.includes('phone')) return 'phone';
  if (h.includes('rekening')) return 'bankAccount';
  if (h.includes('atas nama')) return 'bankHolder';
  if (h.includes('bank')) return 'bankName';
  if (h.includes('kota') || h.includes('city')) return 'city';
  if (h.includes('alamat') || h.includes('address')) return 'address';
  if (h.includes('status')) return 'status';
  if (h.includes('nama')) return 'name';
  return null;
}

function normalizeResellerStatus(v: string): ResellerStatus {
  const s = v.toLowerCase();
  if (s.includes('setuju')) return 'approved';
  if (s.includes('tolak')) return 'rejected';
  return 'pending';
}

export function buildResellerTemplate(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Cemilan Teh Risma Admin';
  wb.created = new Date();
  const ws = wb.addWorksheet('Template Reseller');
  const colCount = RESELLER_TEMPLATE_COLS.length;
  ws.columns = RESELLER_TEMPLATE_COLS.map(c => ({ key: c.key, width: c.width }));

  ws.mergeCells(1, 1, 1, colCount);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = 'TEMPLATE IMPORT DATA RESELLER — CEMILAN TEH RISMA';
  titleCell.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC96018' } };
  ws.getRow(1).height = 26;

  ws.mergeCells(2, 1, 2, colCount);
  const noteCell = ws.getCell(2, 1);
  noteCell.value =
    'PETUNJUK: Kolom bertanda (*) wajib diisi. Jangan mengubah judul kolom di baris 3. '
    + 'Jika No. HP sudah terdaftar sebagai pelanggan, reseller akan ditautkan ke pelanggan tersebut — jika belum, pelanggan baru dibuat otomatis. '
    + 'Kolom Status diisi "Menunggu", "Disetujui", atau "Ditolak" (kosong dianggap Menunggu).';
  noteCell.font = { italic: true, size: 10, color: { argb: 'FF6B7280' } };
  noteCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  noteCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF2E9' } };
  ws.getRow(2).height = 34;

  const HEADER_ROW_NUM = 3;
  const headerRow = ws.getRow(HEADER_ROW_NUM);
  RESELLER_TEMPLATE_COLS.forEach((c, i) => { headerRow.getCell(i + 1).value = c.header; });
  headerRow.height = 24;
  headerRow.eachCell(cell => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8821A' } };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFC96018' } },
      bottom: { style: 'thin', color: { argb: 'FFC96018' } },
      left: { style: 'thin', color: { argb: 'FFC96018' } },
      right: { style: 'thin', color: { argb: 'FFC96018' } },
    };
  });
  ws.views = [{ state: 'frozen', ySplit: HEADER_ROW_NUM }];
  ws.getColumn('phone').numFmt = '@';

  const exampleRow = ws.addRow({
    phone: '081234567890', name: 'Budi Santoso', city: 'Bandung', address: 'Jl. Merdeka No. 1',
    bankName: 'BCA', bankAccount: '1234567890', bankHolder: 'Budi Santoso', status: 'Menunggu',
  });
  exampleRow.eachCell(cell => { cell.font = { italic: true, color: { argb: 'FF9CA3AF' } }; });
  return wb;
}

/** Baris data dari sheet; null bila baris judul kolom tidak ditemukan. */
export function readResellerRows(ws: ExcelJS.Worksheet) {
  const header = findHeaderRow(ws, detectResellerColumn, ['phone', 'name']);
  if (!header) return null;

  const rows: Record<string, unknown>[] = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber <= header.rowNumber) return;
    const raw: Record<string, string> = Object.fromEntries(RESELLER_TEMPLATE_COLS.map(c => [c.key, '']));
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const field = header.columns.get(colNumber);
      if (!field) return;
      raw[field] = cellText(cell.value);
    });
    if (!raw.phone.trim() && !raw.name.trim()) return;
    rows.push({
      phone: raw.phone, name: raw.name, city: raw.city, address: raw.address,
      bankName: raw.bankName, bankAccount: raw.bankAccount, bankHolder: raw.bankHolder,
      status: normalizeResellerStatus(raw.status),
    });
  });
  return rows;
}
