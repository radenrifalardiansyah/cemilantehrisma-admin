import { describe, expect, it } from 'vitest';
import { buildPoClosedMessage, buildPoConfirmMessage, buildPoDoneMessage, buildPoMessage, buildPoReadyMessage, buildPoAdminSummary, buildPoAnnouncement, poPrepTotals, formatPickupDate, formatWibDateTime, poShareLink, poWaLink } from './po-wa-templates';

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

describe('pengumuman PO untuk dibagikan', () => {
  const period = { name: 'PO Desember', closesAt: '2026-12-05T17:00:00.000Z', pickupDate: '2026-12-13', pickupNote: 'Pengambilan di Kantor', paymentNote: 'BCA 123 a.n. Sindy' };
  const items = [{ name: 'Mie Kremes BBQ', weight: '150g', quota: 10, price: 10000 }, { name: 'Keripik Basreng', quota: 0, price: 15000 }];
  it('waktu tutup dalam WIB (17.00 UTC = 00.00 WIB hari berikutnya)', () => {
    expect(formatWibDateTime('2026-12-05T17:00:00.000Z')).toBe('Minggu, 6 Desember 2026 pukul 00.00 WIB');
    expect(formatWibDateTime('2026-12-05T16:59:00.000Z')).toBe('Sabtu, 5 Desember 2026 pukul 23.59 WIB');
    expect(formatWibDateTime('bukan tanggal')).toBe('');
  });
  it('memuat nama periode, tautan toko, batas tutup, produk berharga + kuota, pengambilan dan pembayaran', () => {
    const m = buildPoAnnouncement(period, items, 'https://toko.test');
    expect(m).toContain('*PO PO Desember DIBUKA!*');
    expect(m).toContain('https://toko.test');
    expect(m).toContain('Minggu, 6 Desember 2026 pukul 00.00 WIB');
    expect(m).toContain('1. Keripik Basreng - Rp15.000');
    expect(m).toContain('2. Mie Kremes BBQ (150g) - Rp10.000 (kuota 10)');
    expect(m).not.toContain('Keripik Basreng - Rp15.000 (kuota');
    expect(m).toContain('Pengambilan: Minggu, 13 Desember 2026, Pengambilan di Kantor.');
    expect(m).toContain('Pembayaran: BCA 123 a.n. Sindy');
    expect(m).not.toMatch(/\n{3,}/);
  });
  it('tanpa info ambil dan bayar: baris itu dihilangkan tanpa baris kosong ganda', () => {
    const m = buildPoAnnouncement({ name: 'X', closesAt: '2026-12-05T17:00:00.000Z' }, items, 'https://t.test');
    expect(m).not.toContain('Pengambilan');
    expect(m).not.toContain('Pembayaran');
    expect(m).not.toMatch(/\n{3,}/);
  });
  it('tautan bagikan tanpa nomor dan teks ter-encode utuh', () => {
    const link = poShareLink('Halo & selamat #1\nbaris');
    expect(link.startsWith('https://api.whatsapp.com/send?text=')).toBe(true);
    expect(link).not.toContain('phone=');
    expect(decodeURIComponent(link.split('text=')[1])).toBe('Halo & selamat #1\nbaris');
  });
});

describe('buildPoAnnouncement diskon', () => {
  it('mencoret harga normal (~...~) dan menulis persen diskon bila harga PO lebih murah', () => {
    const m = buildPoAnnouncement({ name: 'X', closesAt: '2026-12-05T17:00:00.000Z' }, [{ name: 'Keripik', quota: 10, price: 20000, catalogPrice: 25000 }], 'https://t.test');
    expect(m).toMatch(/~.*25\.000~ .*20\.000 \(-20%\)/);
  });
  it('tanpa keterangan diskon bila harga PO sama atau lebih mahal', () => {
    const m = buildPoAnnouncement({ name: 'X', closesAt: '2026-12-05T17:00:00.000Z' }, [{ name: 'Keripik', quota: 10, price: 25000, catalogPrice: 25000 }], 'https://t.test');
    expect(m).not.toMatch(/diskon/);
  });
});

describe('buildPoAnnouncement urutan', () => {
  it('mengurutkan produk sesuai abjad (nama, lalu berat) dan menomori ulang', () => {
    const m = buildPoAnnouncement({ name: 'X', closesAt: '2026-12-05T17:00:00.000Z' }, [
      { name: 'Mie Kremes Original', weight: '150g', quota: 1, price: 10000 },
      { name: 'keripik Basreng', weight: '180 gram', quota: 1, price: 15000 },
      { name: 'Mie Kremes BBQ', weight: '150g', quota: 1, price: 10000 },
    ], 'https://t.test');
    const lines = m.split('\n').filter(l => /^\d+\. /.test(l));
    expect(lines.map(l => l.replace(/^\d+\. /, '').split(' (')[0])).toEqual(['keripik Basreng', 'Mie Kremes BBQ', 'Mie Kremes Original']);
    expect(lines[0].startsWith('1. ')).toBe(true);
  });
});

describe('rekap PO untuk admin', () => {
  const o = (name: string, items: { name: string; weight?: string; qty: number }[], extra: Partial<{ total: number; status: string; paymentStatus: string }> = {}) =>
    ({ customerName: name, items, total: 30000, status: 'baru', paymentStatus: 'belum_lunas', ...extra });
  const orders = [
    o('Sari', [{ name: 'Mie Kremes BBQ', weight: '150g', qty: 2 }, { name: 'Keripik Basreng', weight: '180 gram', qty: 1 }]),
    o('Budi', [{ name: 'Mie Kremes BBQ', weight: '150g', qty: 3 }], { paymentStatus: 'lunas' }),
    o('Selesai', [{ name: 'Mie Kremes BBQ', weight: '150g', qty: 9 }], { status: 'selesai' }),
    o('Batal', [{ name: 'Mie Kremes BBQ', weight: '150g', qty: 7 }], { status: 'dibatalkan' }),
  ];
  it('total siapkan: abaikan dibatalkan dan selesai, urut abjad', () => {
    expect(poPrepTotals(orders)).toEqual([{ label: 'Keripik Basreng (180 gram)', qty: 1 }, { label: 'Mie Kremes BBQ (150g)', qty: 5 }]);
  });
  it('memuat daftar pemesan (tanpa yang dibatalkan) dan produk yang perlu disiapkan', () => {
    const m = buildPoAdminSummary({ name: 'Desember Ceria' }, orders, new Date('2026-12-01T05:00:00.000Z'));
    expect(m).toContain('*REKAP PO Desember Ceria*');
    expect(m).toContain('Pemesan: 3 pesanan');
    expect(m).toContain('1. Sari: Mie Kremes BBQ (150g) x2, Keripik Basreng (180 gram) x1');
    expect(m).toContain('(lunas)');
    expect(m).not.toContain('Batal');
    expect(m).toContain('- Mie Kremes BBQ (150g): 5 pcs');
    expect(m).toContain('Total: 6 pcs');
  });
  it('terlalu panjang: hanya ringkasan produk, daftar pemesan dilewati', () => {
    const many = Array.from({ length: 200 }, (_, i) => o(`Pembeli ${i}`, [{ name: 'Mie Kremes BBQ', weight: '150g', qty: 1 }]));
    const m = buildPoAdminSummary({ name: 'X' }, many, new Date('2026-12-01T05:00:00.000Z'));
    expect(m).not.toContain('*Daftar pemesan*');
    expect(m).toContain('Mie Kremes BBQ (150g): 200 pcs');
    expect(encodeURIComponent(m).length).toBeLessThan(5500);
  });
  it('tanpa pesanan: tetap menghasilkan pesan yang jelas', () => {
    expect(buildPoAdminSummary({ name: 'X' }, [], new Date())).toContain('Belum ada pesanan yang perlu disiapkan.');
  });
});

describe('pesan PO selesai + ulasan', () => {
  it('memuat ucapan terima kasih, ajakan ulasan, dan tautan; tanpa baris kosong ganda', () => {
    const m = buildPoDoneMessage(period, order, 'https://toko.test/pesanan');
    expect(m).toContain('Halo Kak Sari, pesanan PO Lebaran 2027 (INV-1) sudah selesai.');
    expect(m).toContain('mohon beri ulasan ya, Kak. Masuk dengan akun yang sama saat memesan di:\nhttps://toko.test/pesanan');
    expect(m).toContain('Masukan Kakak sangat berarti untuk kami.');
    expect(m).not.toMatch(/\n{3,}/);
  });
  it('tanpa reviewUrl: hanya ucapan terima kasih', () => {
    const m = buildPoDoneMessage(period, order);
    expect(m).toBe('Halo Kak Sari, pesanan PO Lebaran 2027 (INV-1) sudah selesai. Terima kasih sudah memesan di PO kami.');
    expect(m).not.toContain('ulasan');
  });
  it("buildPoMessage('done') meneruskan reviewUrl; jenis lain tidak memuat ulasan", () => {
    expect(buildPoMessage('done', period, order, 'https://toko.test/pesanan')).toBe(buildPoDoneMessage(period, order, 'https://toko.test/pesanan'));
    for (const k of ['confirm', 'ready', 'closed'] as const) expect(buildPoMessage(k, period, order, 'https://toko.test/pesanan')).not.toContain('ulasan');
  });
});
