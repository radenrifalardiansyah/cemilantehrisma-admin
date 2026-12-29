import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { buildCategoryTemplate, readCategoryRows } from './category-import';
import { buildResellerTemplate, readResellerRows } from './reseller-import';

// File ditulis lalu dibaca ulang, sama seperti pengguna mengunduh template, mengisi, dan mengimpornya.
const reload = async (wb: ExcelJS.Workbook) => {
  const back = new ExcelJS.Workbook(); await back.xlsx.load(await wb.xlsx.writeBuffer());
  return back.worksheets[0];
};
const sheet = (rows: string[][]) => {
  const wb = new ExcelJS.Workbook(); wb.addWorksheet('T').addRows(rows);
  return reload(wb);
};

describe('Import Kategori', () => {
  it('template resmi: judul & petunjuk dilewati, tiap kolom masuk ke tempatnya', async () => {
    const wb = buildCategoryTemplate();
    wb.worksheets[0].addRow(['Basreng', '', '', 'Bakso goreng']);
    expect(readCategoryRows(await reload(wb))).toEqual([
      { name: 'Keripik', slug: 'keripik', emoji: '🥔', description: 'Keripik Talas Renyah — contoh, timpa dengan data Anda' },
      { name: 'Basreng', slug: '', emoji: '', description: 'Bakso goreng' },
    ]);
  });
  it('petunjuk yang sel gabungannya dilepas tetap tidak dianggap judul kolom', async () => {
    const wb = buildCategoryTemplate();
    wb.worksheets[0].unMergeCells(1, 1, 1, 4); wb.worksheets[0].unMergeCells(2, 1, 2, 4);
    expect(readCategoryRows(await reload(wb))?.map(r => r.name)).toEqual(['Keripik']);
  });
  it('file buatan sendiri: hanya kolom Nama tetap terbaca; tanpa kolom Nama = null', async () => {
    expect((await sheet([['Nama'], ['Keripik'], ['Nama Baru']]).then(readCategoryRows))?.map(r => r.name)).toEqual(['Keripik', 'Nama Baru']);
    expect(readCategoryRows(await sheet([['Emoji', 'Deskripsi'], ['x', 'y']]))).toBeNull();
  });
});

describe('Import Reseller', () => {
  it('template resmi: judul & petunjuk dilewati, tiap kolom masuk ke tempatnya', async () => {
    const wb = buildResellerTemplate();
    wb.worksheets[0].addRow(['089876543210', 'Siti', 'Garut', '', '', '', '', 'Disetujui']);
    expect(readResellerRows(await reload(wb))).toEqual([
      { phone: '081234567890', name: 'Budi Santoso', city: 'Bandung', address: 'Jl. Merdeka No. 1', bankName: 'BCA', bankAccount: '1234567890', bankHolder: 'Budi Santoso', status: 'pending' },
      { phone: '089876543210', name: 'Siti', city: 'Garut', address: '', bankName: '', bankAccount: '', bankHolder: '', status: 'approved' },
    ]);
  });
  it('file buatan sendiri: cukup No. HP atau Nama; tanpa keduanya = null', async () => {
    expect(readResellerRows(await sheet([['Telp'], ['0811']]))).toMatchObject([{ phone: '0811', name: '' }]);
    expect(readResellerRows(await sheet([['Nama', 'Kota'], ['Siti', 'Garut']]))).toMatchObject([{ name: 'Siti', city: 'Garut' }]);
    expect(readResellerRows(await sheet([['Kota', 'Alamat'], ['Garut', 'Jl. A']]))).toBeNull();
  });
});
