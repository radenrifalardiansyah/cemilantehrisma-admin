import { beforeEach, describe, expect, it, vi } from 'vitest';

// Import pembelian: Lunas wajib berdompet, pengeluarannya memotong dompet itu, dan alasan gagal per baris dikembalikan.
const h = vi.hoisted(() => ({ expenses: [] as unknown[][], purchases: 0, guarded: [] as unknown[], short: false }));

vi.mock('next/server', () => ({ NextRequest: class {} }));
vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));
vi.mock('@/lib/firebase-admin', () => ({ getDb: () => ({}) }));
vi.mock('@/lib/history', () => ({ logHistory: async () => {} }));
vi.mock('@/lib/rbac', () => ({ requirePermission: async () => ({ username: 'a', role: 'admin' }) }));
vi.mock('@/lib/wallet-balance', () => {
  class WalletBalanceError extends Error {}
  return {
    WalletBalanceError,
    guardWalletBalances: async (_t: unknown, ids: unknown[], mutate: () => Promise<void>) => {
      h.guarded.push(...ids);
      if (h.short) throw new WalletBalanceError('Saldo dompet "Kas" akan menjadi minus');
      await mutate();
    },
  };
});
vi.mock('@/lib/db', () => {
  const tx = (s: TemplateStringsArray, ...v: unknown[]) => {
    const text = s.join('?');
    if (text.includes('from raw_materials')) return Promise.resolve([{ stock_qty: '0', avg_cost: '0' }]);
    if (text.includes('insert into expenses')) h.expenses.push(v);
    if (text.includes('insert into material_purchases')) h.purchases++;
    return Promise.resolve([]);
  };
  return { getSql: () => Object.assign(tx, { begin: async (fn: (t: unknown) => unknown) => fn(tx) }) };
});

import { POST } from './route';

const row = (o: object = {}) => ({ rowNumber: 4, materialId: 'm1', materialName: 'Tepung', unit: 'kg', qty: 2, price: 1000, paymentStatus: 'lunas', walletId: 'kas', ...o });
const run = async (...rows: object[]) => (await POST({ json: async () => ({ purchases: rows }) } as never)).json();
beforeEach(() => { h.expenses = []; h.purchases = 0; h.guarded = []; h.short = false; });

describe('POST /api/material-purchases/bulk-import', () => {
  it('Lunas berdompet: pengeluaran tercatat di dompet itu dengan cek saldo', async () => {
    expect(await run(row())).toEqual({ created: 1, skippedInvalid: 0, errors: [] });
    expect(h.guarded).toEqual(['kas']);
    expect(h.expenses).toHaveLength(1);
    expect(h.expenses[0]).toContain('kas');
  });
  it('Lunas tanpa dompet dilewati dengan alasan, baris lain tetap masuk', async () => {
    const r = await run(row({ walletId: null }), row({ rowNumber: 5 }));
    expect(r).toMatchObject({ created: 1, skippedInvalid: 1 });
    expect(r.errors[0]).toMatch(/^Baris 4 \(Tepung\): .*Dompet/);
  });
  it('saldo kurang: alasannya dikembalikan', async () => {
    h.short = true;
    const r = await run(row());
    expect(r.created).toBe(0);
    expect(r.errors[0]).toContain('minus');
  });
  it('Belum Lunas tanpa dompet: masuk tanpa pengeluaran', async () => {
    expect(await run(row({ paymentStatus: 'belum_lunas', walletId: null }))).toMatchObject({ created: 1, skippedInvalid: 0 });
    expect(h.expenses).toHaveLength(0);
    expect(h.purchases).toBe(1);
  });
});
