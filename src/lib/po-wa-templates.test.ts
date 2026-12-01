import { describe, expect, it } from 'vitest';
import { buildPoClosedMessage, buildPoConfirmMessage, buildPoMessage, buildPoReadyMessage, formatPickupDate, poWaLink } from './po-wa-templates';

const period = { name: 'Lebaran 2027', pickupDate: '2027-03-08', pickupNote: 'di toko pukul 09.00-15.00', paymentNote: 'Bayar saat ambil atau transfer BCA 123' };
const order = { customerName: 'Sari', invoiceNo: 'INV-1', total: 45000, items: [{ name: 'Nastar', weight: '500g', qty: 2, subtotal: 40000 }, { name: 'Kastengel', qty: 1, subtotal: 5000 }] };

describe('formatPickupDate', () => {
  it('format panjang tanpa pergeseran zona waktu', () => {
    expect(formatPickupDate('2027-03-08')).toBe('Senin, 8 Maret 2027');
    expect(formatPickupDate('2027-01-01T00:00:00.000Z')).toBe('Jumat, 1 Januari 2027');
  });
  it('kosong/tidak valid -> string kosong', () => {
    expect(formatPickupDate(null)).toBe('');
    expect(formatPickupDate('ngawur')).toBe('');
    expect(formatPickupDate('2027-13-40')).toBe('');
  });
});

describe('template', () => {
  it('konfirmasi memuat periode, rincian, total, cara bayar, dan tanggal ambil', () => {
    const m = buildPoConfirmMessage(period, order);
    expect(m).toContain('PO Lebaran 2027');
    expect(m).toContain('1. Nastar (500g) x 2 = Rp40.000');
    expect(m).toContain('2. Kastengel x 1');
    expect(m).toContain('Total: Rp45.000');
    expect(m).toContain('Pembayaran: Bayar saat ambil atau transfer BCA 123');
    expect(m).toContain('Senin, 8 Maret 2027, di toko pukul 09.00-15.00');
    expect(m).not.toMatch(/\n{3,}/);
  });
  it('tanpa catatan: baris pembayaran dan pengambilan hilang tanpa baris kosong ganda', () => {
    const m = buildPoConfirmMessage({ name: 'X' }, order);
    expect(m).not.toContain('Pembayaran:');
    expect(m).not.toContain('Pengambilan:');
    expect(m).not.toMatch(/\n{3,}/);
  });
  it('siap diambil vs siap dikirim', () => {
    expect(buildPoReadyMessage(period, order)).toContain('siap diambil');
    expect(buildPoReadyMessage(period, order, 'delivery')).toContain('siap dikirim');
  });
  it('ditutup/produksi dimulai', () => {
    expect(buildPoClosedMessage(period, order)).toContain('sudah ditutup');
    expect(buildPoMessage('closed', period, order)).toBe(buildPoClosedMessage(period, order));
  });
});

describe('poWaLink', () => {
  it('menormalkan nomor dan meng-encode teks', () => {
    expect(poWaLink('0812-3456-7890', 'Halo & hai')).toBe('https://api.whatsapp.com/send?phone=6281234567890&text=Halo%20%26%20hai');
  });
  it('nomor kosong/tidak valid -> null', () => {
    expect(poWaLink('', 'x')).toBeNull();
    expect(poWaLink(null, 'x')).toBeNull();
    expect(poWaLink('123', 'x')).toBeNull();
  });
});
