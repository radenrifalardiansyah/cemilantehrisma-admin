import { describe, expect, it } from 'vitest';
import { formatDueShort, paymentBadgeInfo, planOrderActions, type OrderUiState } from './order-ui';

const base = (o: Partial<OrderUiState> = {}): OrderUiState => ({ source: 'kasir', status: 'selesai', paymentStatus: 'lunas', items: [{ qty: 1 }], ...o });
const ids = (o: OrderUiState) => planOrderActions(o).menu.filter(e => e !== 'sep');

describe('planOrderActions: tombol utama', () => {
  it('Kasir selesai & lunas: tanpa tombol utama', () => {
    const p = planOrderActions(base());
    expect(p.flow).toBeNull(); expect(p.pay).toBeNull();
  });
  it("status 'baru' non-online: slot alur = Tandai Selesai", () => {
    expect(planOrderActions(base({ status: 'baru' })).flow).toBe('selesai');
  });
  it('online baru, belum dikonfirmasi: slot alur = Terima; Kirim/Selesai pindah ke menu', () => {
    const o = base({ source: 'portal', status: 'baru', deliveryMethod: 'delivery' });
    const p = planOrderActions(o);
    expect(p.flow).toBe('ful:diproses');
    expect(p.menu).toContain('ful:dikirim');
    expect(p.menu).toContain('selesai');
  });
  it('online diproses + pickup: slot alur = Siap diambil', () => {
    expect(planOrderActions(base({ source: 'portal', status: 'baru', deliveryMethod: 'pickup', fulfillmentStatus: 'diproses' })).flow).toBe('ful:siap_diambil');
  });
  it('online sudah dikirim: alur = Tandai Selesai, Ubah Kurir di menu', () => {
    const p = planOrderActions(base({ source: 'portal', status: 'baru', deliveryMethod: 'delivery', fulfillmentStatus: 'dikirim' }));
    expect(p.flow).toBe('selesai');
    expect(p.menu).toContain('ful-edit');
  });
  it('delivery belum lunas: Kirim diblokir (item menu nonaktif), bukan tombol utama', () => {
    const p = planOrderActions(base({ source: 'portal', status: 'baru', deliveryMethod: 'delivery', fulfillmentStatus: 'diproses', paymentStatus: 'belum_lunas' }));
    expect(p.flow).toBe('selesai');
    expect(p.menu).toContain('ship-blocked');
    expect(p.pay).toBe('lunas');
  });
  it('belum lunas dan tidak dibatalkan: slot pembayaran = Tandai Lunas; dibatalkan: tidak ada', () => {
    expect(planOrderActions(base({ paymentStatus: 'belum_lunas' })).pay).toBe('lunas');
    expect(planOrderActions(base({ paymentStatus: 'belum_lunas', status: 'dibatalkan' })).pay).toBeNull();
  });
  it('tidak pernah lebih dari 2 tombol utama (flow + pay)', () => {
    const p = planOrderActions(base({ source: 'portal', status: 'baru', deliveryMethod: 'pickup', paymentStatus: 'belum_lunas' }));
    expect([p.flow, p.pay].filter(Boolean).length).toBeLessThanOrEqual(2);
  });
});

describe('planOrderActions: isi menu', () => {
  it('dasar: struk, invoice, riwayat, hapus, batal, edit', () => {
    expect(ids(base())).toEqual(['struk', 'invoice', 'edit', 'riwayat', 'batal', 'hapus']);
  });
  it('retur hanya bila total qty > 1', () => {
    expect(ids(base({ items: [{ qty: 1 }] }))).not.toContain('retur');
    expect(ids(base({ items: [{ qty: 1 }, { qty: 1 }] }))).toContain('retur');
  });
  it('pengingat hanya bila ada HP dan belum lunas; invoice WA bila ada HP', () => {
    expect(ids(base({ customerPhone: '0812', paymentStatus: 'belum_lunas' }))).toEqual(expect.arrayContaining(['bayar', 'pengingat', 'wa-invoice']));
    const lunas = ids(base({ customerPhone: '0812' }));
    expect(lunas).toContain('wa-invoice'); expect(lunas).not.toContain('pengingat'); expect(lunas).not.toContain('bayar');
    expect(ids(base({ paymentStatus: 'belum_lunas' }))).not.toContain('pengingat');
  });
  it('WA status hanya untuk pesanan Website dengan HP dan status bermakna', () => {
    expect(ids(base({ source: 'portal', customerPhone: '0812' }))).toContain('wa-status'); // selesai
    expect(ids(base({ source: 'kasir', customerPhone: '0812' }))).not.toContain('wa-status');
    expect(ids(base({ source: 'portal', status: 'dibatalkan', customerPhone: '0812' }))).not.toContain('wa-status');
  });
  it('dibatalkan: tanpa batal, edit, retur, bayar; tetap ada hapus dan riwayat', () => {
    const m = ids(base({ status: 'dibatalkan', paymentStatus: 'belum_lunas', items: [{ qty: 3 }] }));
    for (const x of ['batal', 'edit', 'retur', 'bayar', 'pengingat'] as const) expect(m).not.toContain(x);
    expect(m).toEqual(expect.arrayContaining(['hapus', 'riwayat']));
  });
  it('item berbahaya di akhir, dipisah separator; separator tidak di ujung atau berurutan', () => {
    const m = planOrderActions(base({ status: 'baru', customerPhone: '0812' })).menu;
    expect(m.slice(-3)).toEqual(['sep', 'batal', 'hapus']);
    expect(m[0]).not.toBe('sep'); expect(m[m.length - 1]).not.toBe('sep');
    m.forEach((e, i) => { if (e === 'sep') expect(m[i + 1]).not.toBe('sep'); });
  });
});

describe('paymentBadgeInfo', () => {
  const now = new Date('2026-12-03T05:00:00Z');
  it('lunas: tidak ada badge', () => {
    expect(paymentBadgeInfo({ paymentStatus: 'lunas' }, now)).toBeNull();
    expect(paymentBadgeInfo({}, now)).toBeNull();
  });
  it('belum lunas polos', () => {
    expect(paymentBadgeInfo({ paymentStatus: 'belum_lunas' }, now)).toMatchObject({ label: 'Belum lunas' });
  });
  it('gabungan dibayar + tempo mendatang, fakta lengkap di title', () => {
    const b = paymentBadgeInfo({ paymentStatus: 'belum_lunas', paid: 20000, dueDate: '2026-12-16', status: 'baru' }, now)!;
    expect(b.label).toContain('Belum lunas · dibayar ');
    expect(b.label).toContain('20.000');
    expect(b.label.endsWith(`tempo ${formatDueShort('2026-12-16')}`)).toBe(true);
    expect(formatDueShort('2026-12-16')).toMatch(/^16 Des/);
    expect(b.title).toContain('16 Desember 2026');
  });
  it('terlambat, hari ini; dibatalkan mengabaikan tempo', () => {
    expect(paymentBadgeInfo({ paymentStatus: 'belum_lunas', dueDate: '2026-11-30' }, now)!.label).toBe('Belum lunas · terlambat 3 hari');
    expect(paymentBadgeInfo({ paymentStatus: 'belum_lunas', dueDate: '2026-12-03' }, now)!.label).toBe('Belum lunas · jatuh tempo hari ini');
    expect(paymentBadgeInfo({ paymentStatus: 'belum_lunas', dueDate: '2026-11-30', status: 'dibatalkan' }, now)!.label).toBe('Belum lunas');
  });
  it('paid 0 atau kosong tidak ditampilkan', () => {
    expect(paymentBadgeInfo({ paymentStatus: 'belum_lunas', paid: 0 }, now)!.label).toBe('Belum lunas');
  });
});
