import { describe, expect, it } from 'vitest';
import { enforcePoQuotaForEdit, getPendingByProduct, getUsedByProduct, PoIssueError, type PgTx } from './po-periods-pg';

// Putaran 2 (QA): enforcePoQuotaForEdit + getPendingByProduct dengan tx palsu (cocokkan teks SQL).
// Tidak membuktikan penguncian/SQL Postgres sungguhan; hanya urutan query, logika kuota, dan bentuk SQL.

interface Fake { queries: string[]; used: { product_id: string; used: string }[]; items: Record<string, unknown>[]; products: Record<string, unknown>[] }
function fakeTx(f: Fake): PgTx {
  const tx = (strings: TemplateStringsArray | unknown[]) => {
    if (!(strings as { raw?: unknown }).raw) return { helper: strings };
    const text = (strings as unknown as string[]).join('?').replace(/\s+/g, ' ').trim();
    f.queries.push(text);
    if (text.includes('from po_periods p where p.id = ?')) return Promise.resolve([{ id: 'p1', name: 'PO', status: 'open', effective_open: true, opens_at: new Date('2026-11-30'), closes_at: new Date('2027-01-01') }]);
    if (text.includes('from po_period_items')) return Promise.resolve(f.items);
    if (text.includes('jsonb_array_elements')) return Promise.resolve(f.used);
    if (text.includes('from products where id in')) return Promise.resolve(f.products);
    return Promise.resolve([]);
  };
  return tx as unknown as PgTx;
}
const mk = (over: Partial<Fake> = {}): Fake => ({
  queries: [], used: [{ product_id: 'a', used: '7' }],
  items: [
    { id: 'i1', period_id: 'p1', product_id: 'a', quota: 10, price_override: '12000' },
    { id: 'i2', period_id: 'p1', product_id: 'b', quota: 5, price_override: null },
  ],
  products: [{ id: 'a', name: 'Keripik', stock_qty: '0', price: '15000', weight: '' }, { id: 'b', name: 'Basreng', stock_qty: '0', price: '9000', weight: '' }, { id: 'z', name: 'Luar', stock_qty: '9', price: '1000', weight: '' }],
  ...over,
});
const line = (productId: string, qty: number, price: number) => ({ productId, name: productId, qty, price, subtotal: price * qty });

describe('enforcePoQuotaForEdit', () => {
  it('terpakai dihitung TANPA pesanan ini: kuota 10, total terpakai 7 (pesanan ini 2) -> boleh naik ke 5, ke 6 ditolak', async () => {
    const before = [{ productId: 'a', qty: 2 }];
    const ok = await enforcePoQuotaForEdit(fakeTx(mk()), 'p1', before, [line('a', 5, 12000)]);
    expect(ok.items[0].qty).toBe(5);
    await expect(enforcePoQuotaForEdit(fakeTx(mk()), 'p1', before, [line('a', 6, 12000)])).rejects.toBeInstanceOf(PoIssueError);
  });
  it('penolakan membawa available = sisa tanpa pesanan ini dan pesan menyebut produk', async () => {
    const err = await enforcePoQuotaForEdit(fakeTx(mk()), 'p1', [{ productId: 'a', qty: 2 }], [line('a', 9, 12000)]).catch(e => e as PoIssueError);
    expect(err).toBeInstanceOf(PoIssueError);
    expect((err as PoIssueError).items).toEqual([{ name: 'Keripik', reason: 'quota', available: 5 }]);
  });
  it('produk di luar periode ditolak (mixed) walau qty tidak berubah dari sebelumnya', async () => {
    const err = await enforcePoQuotaForEdit(fakeTx(mk()), 'p1', [{ productId: 'z', qty: 1 }], [line('z', 1, 1000)]).catch(e => e as PoIssueError);
    expect((err as PoIssueError).items).toEqual([{ name: 'Luar', reason: 'mixed' }]);
  });
  it('item tanpa productId (custom) ditolak sebagai mixed', async () => {
    await expect(enforcePoQuotaForEdit(fakeTx(mk()), 'p1', [], [{ name: 'Custom', qty: 1, price: 1000 }])).rejects.toBeInstanceOf(PoIssueError);
  });
  it('menurunkan/menyamakan qty pada data lama yang sudah melebihi kuota tidak ditolak (disengaja)', async () => {
    const f = mk({ used: [{ product_id: 'a', used: '14' }] }); // kuota 10, terpakai 14 (pesanan ini 4)
    const before = [{ productId: 'a', qty: 4 }];
    await expect(enforcePoQuotaForEdit(fakeTx(f), 'p1', before, [line('a', 3, 12000)])).resolves.toBeTruthy();
    await expect(enforcePoQuotaForEdit(fakeTx(mk({ used: [{ product_id: 'a', used: '14' }] })), 'p1', before, [line('a', 4, 12000)])).resolves.toBeTruthy();
  });
  it('mixed: produk A naik melebihi sisa DAN produk B turun -> hanya A yang jadi isu', async () => {
    const f = mk({ used: [{ product_id: 'a', used: '10' }, { product_id: 'b', used: '5' }] });
    const err = await enforcePoQuotaForEdit(fakeTx(f), 'p1', [{ productId: 'a', qty: 1 }, { productId: 'b', qty: 3 }], [line('a', 2, 12000), line('b', 1, 9000)]).catch(e => e as PoIssueError);
    expect((err as PoIssueError).items).toEqual([{ name: 'Keripik', reason: 'quota', available: 1 }]);
  });
  it('dua baris produk sama dijumlah sebelum dibandingkan (3+3 = 6 > sisa 5)', async () => {
    await expect(enforcePoQuotaForEdit(fakeTx(mk()), 'p1', [{ productId: 'a', qty: 2 }], [line('a', 3, 12000), line('a', 3, 12000)])).rejects.toBeInstanceOf(PoIssueError);
  });
  it('harga item PO mengikuti price_override; produk tanpa override dan harga yang sudah sama tidak ditandai berubah', async () => {
    const r = await enforcePoQuotaForEdit(fakeTx(mk()), 'p1', [{ productId: 'a', qty: 2 }], [line('a', 2, 15000), line('b', 1, 9000)]);
    expect(r.priceChanged).toBe(true);
    expect(r.items[0]).toMatchObject({ price: 12000, subtotal: 24000 });
    expect(r.items[1]).toMatchObject({ price: 9000 });
    const same = await enforcePoQuotaForEdit(fakeTx(mk()), 'p1', [{ productId: 'a', qty: 2 }], [line('a', 2, 12000)]);
    expect(same.priceChanged).toBe(false);
  });
  it('override tidak valid (0/desimal) di DB diabaikan: harga item dipertahankan, bukan gratis', async () => {
    for (const bad of ['0', '0.5']) {
      const f = mk({ items: [{ id: 'i1', period_id: 'p1', product_id: 'a', quota: 10, price_override: bad }] });
      const r = await enforcePoQuotaForEdit(fakeTx(f), 'p1', [{ productId: 'a', qty: 2 }], [line('a', 2, 15000)]);
      expect(r.items[0]).toMatchObject({ price: 15000 });
      expect(r.priceChanged).toBe(false);
    }
  });
  it('urutan kunci: periode (for update) -> item periode (for update) -> baru kemudian produk', async () => {
    const f = mk();
    await enforcePoQuotaForEdit(fakeTx(f), 'p1', [{ productId: 'a', qty: 2 }], [line('a', 2, 12000)]);
    const iPeriod = f.queries.findIndex(q => q.includes('from po_periods p where p.id = ?') && q.endsWith('for update'));
    const iItems = f.queries.findIndex(q => q.includes('from po_period_items') && q.endsWith('for update'));
    const iProd = f.queries.findIndex(q => q.includes('from products'));
    expect(iPeriod).toBeGreaterThanOrEqual(0);
    expect(iItems).toBeGreaterThan(iPeriod);
    expect(iProd).toBeGreaterThan(iItems);
  });
});

describe('getPendingByProduct / getUsedByProduct (bentuk SQL)', () => {
  it('pending hanya pesanan non-batal, belum selesai, dan stok belum terpotong', async () => {
    const f = mk({ used: [{ product_id: 'a', used: '3' }] });
    const m = await getPendingByProduct(fakeTx(f), 'p1');
    expect(m.get('a')).toBe(3);
    const q = f.queries[0];
    expect(q).toContain("o.status not in ('dibatalkan', 'selesai')");
    expect(q).toContain('coalesce(o.stock_cut, false) = false');
    expect(q).toContain('o.po_period_id = ?');
  });
  it('terpakai (kuota) mengecualikan HANYA dibatalkan: pesanan selesai tetap memakan kuota', async () => {
    const f = mk();
    await getUsedByProduct(fakeTx(f), 'p1');
    expect(f.queries[0]).toContain("o.status <> 'dibatalkan'");
    expect(f.queries[0]).not.toContain('stock_cut');
  });
});
