import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { PURCHASE_TEMPLATE_COLS, findPurchaseHeader, resolvePurchaseImportWallet as resolve } from './purchase-import';

const W = [{ id: 'k', name: 'Kas Tunai', isActive: true }, { id: 'o', name: 'Lama', isActive: false }, { id: 'b1', name: 'BCA', isActive: true }, { id: 'b2', name: 'bca', isActive: true }];

describe('resolvePurchaseImportWallet', () => {
  it('Lunas: nama dicocokkan tanpa beda huruf besar/spasi', () => expect(resolve('  kas  TUNAI ', 'lunas', W)).toEqual({ walletId: 'k' }));
  it('Lunas: kosong, tidak dikenal, nonaktif, atau nama ganda = error', () => {
    for (const n of ['', 'Dana', 'Lama', 'BCA']) expect(resolve(n, 'lunas', W)).toHaveProperty('error');
  });
  it('Belum Lunas: dompet diabaikan', () => {
    expect(resolve('', 'belum_lunas', W)).toEqual({ walletId: null });
    expect(resolve('Dana', 'belum_lunas', W)).toEqual({ walletId: null });
  });
});

describe('findPurchaseHeader (file Excel ditulis lalu dibaca ulang)', () => {
  const load = async (build: (ws: ExcelJS.Worksheet) => void) => {
    const wb = new ExcelJS.Workbook(); build(wb.addWorksheet('T'));
    const back = new ExcelJS.Workbook(); await back.xlsx.load(await wb.xlsx.writeBuffer());
    return back.worksheets[0];
  };
  it('template: judul & petunjuk yang memuat "bahan" dilewati, semua kolom dikenali urut', async () => {
    const n = PURCHASE_TEMPLATE_COLS.length;
    const ws = await load(w => {
      w.mergeCells(1, 1, 1, n); w.getCell(1, 1).value = 'TEMPLATE IMPORT PEMBELIAN BAHAN BAKU';
      w.mergeCells(2, 1, 2, n); w.getCell(2, 1).value = 'PETUNJUK: Kolom Bahan Baku, Qty, Harga, Dompet';
      PURCHASE_TEMPLATE_COLS.forEach((c, i) => { w.getRow(3).getCell(i + 1).value = c.header; });
    });
    // Bukti sel gabungan mengulang teks: inilah yang dulu membuat baris 1 dianggap judul kolom.
    expect(ws.getCell(1, 3).value).toBe('TEMPLATE IMPORT PEMBELIAN BAHAN BAKU');
    const header = findPurchaseHeader(ws);
    expect(header?.rowNumber).toBe(3);
    expect([...header!.columns.values()]).toEqual(PURCHASE_TEMPLATE_COLS.map(c => c.key));
  });
  it('template lama tanpa kolom Dompet tetap terbaca; file asing = null', async () => {
    const old = await load(w => { w.addRow(['Tanggal', 'Supplier', 'Bahan Baku*', 'Qty*', 'Harga Satuan*', 'Status Pembayaran']); });
    expect([...findPurchaseHeader(old)!.columns.values()]).not.toContain('wallet');
    expect(findPurchaseHeader(await load(w => { w.addRow(['Nama', 'Bahan']); }))).toBeNull();
  });
});
