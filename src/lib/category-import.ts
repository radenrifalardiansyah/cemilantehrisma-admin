import ExcelJS from 'exceljs';
import { cellText } from '@/lib/excel-cell';
import { findHeaderRow } from '@/lib/import-header';

// Template & pembaca Excel Import Kategori.
const CATEGORY_TEMPLATE_COLS = [
  { header: 'Nama*',     key: 'name',        width: 24 },
  { header: 'ID/Slug',   key: 'slug',        width: 16 },
  { header: 'Emoji',     key: 'emoji',       width: 10 },
  { header: 'Deskripsi', key: 'description', width: 36 },
] as const;

type CategoryTemplateKey = typeof CATEGORY_TEMPLATE_COLS[number]['key'];

function detectCategoryColumn(header: string): CategoryTemplateKey | null {
  const h = header.toLowerCase();
  if (h.includes('nama')) return 'name';
  if (h.includes('slug') || h.includes('id')) return 'slug';
  if (h.includes('emoji')) return 'emoji';
  if (h.includes('deskripsi')) return 'description';
  return null;
}

export function buildCategoryTemplate(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Cemilan Teh Risma Admin';
  wb.created = new Date();
  const ws = wb.addWorksheet('Template Kategori');
  const colCount = CATEGORY_TEMPLATE_COLS.length;
  ws.columns = CATEGORY_TEMPLATE_COLS.map(c => ({ key: c.key, width: c.width }));

  ws.mergeCells(1, 1, 1, colCount);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = 'TEMPLATE IMPORT DATA KATEGORI — CEMILAN TEH RISMA';
  titleCell.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC96018' } };
  ws.getRow(1).height = 26;

  ws.mergeCells(2, 1, 2, colCount);
  const noteCell = ws.getCell(2, 1);
  noteCell.value =
    'PETUNJUK: Kolom bertanda (*) wajib diisi. Jangan mengubah judul kolom di baris 3. '
    + 'Kolom ID/Slug boleh dikosongkan — akan dibuat otomatis dari nama.';
  noteCell.font = { italic: true, size: 10, color: { argb: 'FF6B7280' } };
  noteCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  noteCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF2E9' } };
  ws.getRow(2).height = 34;

  const HEADER_ROW_NUM = 3;
  const headerRow = ws.getRow(HEADER_ROW_NUM);
  CATEGORY_TEMPLATE_COLS.forEach((c, i) => { headerRow.getCell(i + 1).value = c.header; });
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

  const exampleRow = ws.addRow({
    name: 'Keripik', slug: 'keripik', emoji: '🥔', description: 'Keripik Talas Renyah — contoh, timpa dengan data Anda',
  });
  exampleRow.eachCell(cell => { cell.font = { italic: true, color: { argb: 'FF9CA3AF' } }; });
  return wb;
}

/** Baris data dari sheet; null bila baris judul kolom tidak ditemukan. */
export function readCategoryRows(ws: ExcelJS.Worksheet) {
  const header = findHeaderRow(ws, detectCategoryColumn, ['name']);
  if (!header) return null;

  const rows: Record<string, string>[] = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber <= header.rowNumber) return;
    const raw: Record<string, string> = Object.fromEntries(CATEGORY_TEMPLATE_COLS.map(c => [c.key, '']));
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const field = header.columns.get(colNumber);
      if (!field) return;
      raw[field] = cellText(cell.value);
    });
    if (raw.name.trim()) rows.push(raw);
  });
  return rows;
}
