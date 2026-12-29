import ExcelJS from 'exceljs';
import { cellText } from '@/lib/excel-cell';
import { findHeaderRow } from '@/lib/import-header';

// Template & pembaca Excel Import Lokasi mitra.
const LOCATION_TEMPLATE_COLS = [
  { header: 'Nama Lokasi*', key: 'name',        width: 24 },
  { header: 'Nama Kontak',  key: 'contactName', width: 20 },
  { header: 'Telepon',      key: 'contactPhone', width: 18 },
  { header: 'Alamat',       key: 'address',     width: 32 },
  { header: 'Catatan',      key: 'note',        width: 28 },
] as const;

type LocationTemplateKey = typeof LOCATION_TEMPLATE_COLS[number]['key'];

function detectLocationColumn(header: string): LocationTemplateKey | null {
  const h = header.toLowerCase();
  if (h.includes('lokasi')) return 'name';
  if (h.includes('kontak')) return 'contactName';
  if (h.includes('telepon') || h.includes('hp') || h.includes('whatsapp') || h.includes('phone')) return 'contactPhone';
  if (h.includes('alamat') || h.includes('address')) return 'address';
  if (h.includes('catatan') || h.includes('note')) return 'note';
  if (h.includes('nama')) return 'name';
  return null;
}

export function buildLocationTemplate(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Cemilan Teh Risma Admin';
  wb.created = new Date();
  const ws = wb.addWorksheet('Template Lokasi');
  const colCount = LOCATION_TEMPLATE_COLS.length;
  ws.columns = LOCATION_TEMPLATE_COLS.map(c => ({ key: c.key, width: c.width }));

  ws.mergeCells(1, 1, 1, colCount);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = 'TEMPLATE IMPORT LOKASI KONSINYASI — CEMILAN TEH RISMA';
  titleCell.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC96018' } };
  ws.getRow(1).height = 26;

  ws.mergeCells(2, 1, 2, colCount);
  const noteCell = ws.getCell(2, 1);
  noteCell.value =
    'PETUNJUK: Kolom bertanda (*) wajib diisi. Jangan mengubah judul kolom di baris 3.';
  noteCell.font = { italic: true, size: 10, color: { argb: 'FF6B7280' } };
  noteCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  noteCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF2E9' } };
  ws.getRow(2).height = 30;

  const HEADER_ROW_NUM = 3;
  const headerRow = ws.getRow(HEADER_ROW_NUM);
  LOCATION_TEMPLATE_COLS.forEach((c, i) => { headerRow.getCell(i + 1).value = c.header; });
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
  ws.getColumn('contactPhone').numFmt = '@';

  const exampleRow = ws.addRow({
    name: 'Warung Bu Yanti', contactName: 'Bu Yanti', contactPhone: '081234567890',
    address: 'Jl. Melati No. 3', note: '',
  });
  exampleRow.eachCell(cell => { cell.font = { italic: true, color: { argb: 'FF9CA3AF' } }; });
  return wb;
}

/** Baris data dari sheet; null bila baris judul kolom tidak ditemukan. */
export function readLocationRows(ws: ExcelJS.Worksheet) {
  const header = findHeaderRow(ws, detectLocationColumn, ['name']);
  if (!header) return null;

  const rows: Record<LocationTemplateKey, string>[] = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber <= header.rowNumber) return;
    const raw = Object.fromEntries(LOCATION_TEMPLATE_COLS.map(c => [c.key, ''])) as Record<LocationTemplateKey, string>;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const field = header.columns.get(colNumber);
      if (!field) return;
      raw[field] = cellText(cell.value);
    });
    if (!raw.name.trim()) return;
    rows.push(raw);
  });
  return rows;
}
