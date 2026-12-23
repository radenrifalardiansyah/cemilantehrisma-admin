import { beforeEach, describe, expect, it, vi } from 'vitest';

// Sinkron Pengeluaran biaya tambahan Kirim Stok, memakai Postgres palsu di memori. Query tak dikenal melempar
// supaya tidak ada SQL yang lolos diam-diam. Saldo dompet dihitung dari state palsu (awal − pengeluaran).

interface Expense { id: string; category: string; description: string; amount: number; date: string; wallet_id: string; source_type: string; source_id: string }
const h = vi.hoisted(() => ({
  s: { expenses: [] as Expense[], wallets: {} as Record<string, { name: string; initial: number }>, locks: [] as string[] },
}));

vi.mock('@/lib/firebase-admin', () => ({ getDb: () => ({}) }));
vi.mock('@/lib/wallet-balance', () => ({
  computeWalletBalance: vi.fn(async (_db: unknown, walletId: string, initial: number) =>
    initial - h.s.expenses.filter(e => e.wallet_id === walletId).reduce((t, e) => t + e.amount, 0)),
}));

const isTemplate = (a: unknown): a is TemplateStringsArray => Array.isArray(a) && 'raw' in (a as object);
function exec(text: string, v: unknown[]): unknown[] {
  const s = h.s;
  if (text.startsWith('select wallet_id, amount from expenses where source_type = ? and source_id = ?')) {
    return s.expenses.filter(e => e.source_type === v[0] && e.source_id === v[1]).map(e => ({ wallet_id: e.wallet_id, amount: String(e.amount) }));
  }
  if (text.startsWith('select pg_advisory_xact_lock')) { s.locks.push(v[0] as string); return []; }
  if (text.startsWith('delete from expenses where source_type = ? and source_id = ?')) {
    s.expenses = s.expenses.filter(e => !(e.source_type === v[0] && e.source_id === v[1])); return [];
  }
  if (text.startsWith('select initial_balance, name from wallets where id = ?')) {
    const w = s.wallets[v[0] as string];
    return w ? [{ initial_balance: String(w.initial), name: w.name }] : [];
  }
  if (text.startsWith('insert into expenses')) {
    s.expenses.push({ id: v[0] as string, category: v[1] as string, description: v[2] as string, amount: v[3] as number, date: v[4] as string, wallet_id: v[6] as string, source_type: v[7] as string, source_id: v[8] as string });
    return [];
  }
  throw new Error(`SQL tak dikenal di fake: ${text}`);
}
const tx = ((a: unknown, ...v: unknown[]) => {
  if (!isTemplate(a)) return a;
  const text = (a as unknown as string[]).join('?').replace(/\s+/g, ' ').trim();
  try { return Promise.resolve(exec(text, v)); } catch (e) { return Promise.reject(e); }
}) as never;

import { syncShipmentExtraCostExpenses } from './shipment-extra-costs-pg';
import { ShipmentActionError } from './shipment-status';

// 23 Des 2026 10:00 WIB
const createdAt = new Date('2026-12-23T10:00:00+07:00');

beforeEach(() => {
  h.s = {
    expenses: [{ id: 'other', category: 'Sewa', description: '', amount: 1000, date: '2026-12-01', wallet_id: 'w1', source_type: '', source_id: '' }],
    wallets: { w1: { name: 'Kas Toko', initial: 50000 }, w2: { name: 'BCA', initial: 5000 } },
    locks: [],
  };
});

describe('syncShipmentExtraCostExpenses', () => {
  it('approve: satu baris biaya = satu Pengeluaran berkategori sesuai jenis, tanggal kirim (WIB), dompet terpilih', async () => {
    await syncShipmentExtraCostExpenses(tx, { shipmentId: 'S1', locationName: 'Toko Melati', createdAt, costs: [
      { type: 'jastip', label: 'Kurir', amount: 10000, walletId: 'w1' },
      { type: 'admin', label: '', amount: 2500, walletId: 'w2' },
      { type: 'lain', label: 'Parkir', amount: 2000, walletId: 'w1' },
    ] });
    const mine = h.s.expenses.filter(e => e.source_id === 'S1');
    expect(mine.map(e => [e.category, e.amount, e.wallet_id, e.date, e.source_type])).toEqual([
      ['Jastip', 10000, 'w1', '2026-12-23', 'consignment-shipment'],
      ['Biaya Admin', 2500, 'w2', '2026-12-23', 'consignment-shipment'],
      ['Biaya Lain-lain', 2000, 'w1', '2026-12-23', 'consignment-shipment'],
    ]);
    expect(mine[0].description).toBe('Jastip Kirim Stok ke Toko Melati (23 Des 2026) · Kurir');
    // Kunci per dompet, urut (anti-deadlock).
    expect(h.s.locks).toEqual(['w1', 'w2']);
  });

  it('saldo dompet kurang → ditolak, tidak ada yang ditulis', async () => {
    await expect(syncShipmentExtraCostExpenses(tx, { shipmentId: 'S1', locationName: 'X', createdAt, costs: [
      { type: 'admin', label: '', amount: 6000, walletId: 'w2' },
    ] })).rejects.toThrow(/Saldo dompet "BCA" tidak cukup/);
    expect(h.s.expenses.filter(e => e.source_id === 'S1')).toHaveLength(0);
  });

  it('dompet tidak ada → ditolak', async () => {
    await expect(syncShipmentExtraCostExpenses(tx, { shipmentId: 'S1', locationName: 'X', createdAt, costs: [
      { type: 'admin', label: '', amount: 100, walletId: 'nope' },
    ] })).rejects.toBeInstanceOf(ShipmentActionError);
  });

  it('edit: menulis ulang (tidak dobel), saldo lama pengiriman ini dikembalikan dulu sebelum dicek', async () => {
    await syncShipmentExtraCostExpenses(tx, { shipmentId: 'S1', locationName: 'X', createdAt, costs: [{ type: 'admin', label: '', amount: 4000, walletId: 'w2' }] });
    // Saldo w2 sekarang 1000; naik ke 5000 tetap boleh karena 4000 lama dikembalikan dulu.
    await syncShipmentExtraCostExpenses(tx, { shipmentId: 'S1', locationName: 'X', createdAt, costs: [{ type: 'admin', label: '', amount: 5000, walletId: 'w2' }] });
    expect(h.s.expenses.filter(e => e.source_id === 'S1').map(e => e.amount)).toEqual([5000]);
  });

  it('edit yang tidak menambah beban dompet tidak divalidasi saldo (walau dompet sudah minus karena transaksi lain)', async () => {
    await syncShipmentExtraCostExpenses(tx, { shipmentId: 'S1', locationName: 'X', createdAt, costs: [{ type: 'admin', label: '', amount: 4000, walletId: 'w2' }] });
    h.s.expenses.push({ id: 'lain', category: 'Sewa', description: '', amount: 9000, date: '2026-12-24', wallet_id: 'w2', source_type: '', source_id: '' });
    await syncShipmentExtraCostExpenses(tx, { shipmentId: 'S1', locationName: 'Ganti Nama', createdAt, costs: [{ type: 'admin', label: 'ubah ket', amount: 3000, walletId: 'w2' }] });
    const mine = h.s.expenses.filter(e => e.source_id === 'S1');
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ amount: 3000, description: expect.stringContaining('Ganti Nama') });
  });

  it('costs kosong = hapus semua pengeluaran pengiriman ini, yang lain tidak tersentuh', async () => {
    await syncShipmentExtraCostExpenses(tx, { shipmentId: 'S1', locationName: 'X', createdAt, costs: [{ type: 'jastip', label: '', amount: 100, walletId: 'w1' }] });
    await syncShipmentExtraCostExpenses(tx, { shipmentId: 'S1', locationName: 'X', createdAt, costs: [] });
    expect(h.s.expenses.map(e => e.id)).toEqual(['other']);
  });

  it('tanpa biaya lama maupun baru = tidak ada query tulis', async () => {
    await syncShipmentExtraCostExpenses(tx, { shipmentId: 'S9', locationName: 'X', createdAt, costs: [] });
    expect(h.s.locks).toEqual([]);
  });
});
