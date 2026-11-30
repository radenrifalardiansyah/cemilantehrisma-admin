import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
  user: { username: 'rifal', role: 'staff' } as { username: string; role: string } | null,
  perms: new Set<string>(),            // "feature:view"
  stale: false as string | null | false,
  calls: [] as string[],
  fail: null as string | null,
}));

vi.mock('@/lib/rbac', () => ({
  requireSession: vi.fn(async () => (h.user ? (h.stale === false ? h.user : Response.json({ error: 'expired' }, { status: 401 })) : Response.json({ error: 'Unauthorized' }, { status: 401 }))),
  hasPermission: vi.fn(async (_u: unknown, f: string | string[], a: string) => (Array.isArray(f) ? f : [f]).some(k => h.perms.has(`${k}:${a}`))),
}));
vi.mock('@/lib/db', () => ({ getSql: () => ({}) }));
vi.mock('@/lib/widget-summary', () => {
  const run = (name: string, v: unknown) => async () => { h.calls.push(name); if (h.fail === name) throw new Error('db'); return v; };
  return {
    getSalesSummary: run('sales', { date: '2026-11-26', today: { revenue: 100, count: 2 }, yesterday: { revenue: 50, count: 1 } }),
    getOrdersPending: run('orders', { waiting: 1, processing: 2, shipping: 3, ready: 4, unpaid: 5 }),
    getLowStock: vi.fn(async (_s: unknown, withMat: boolean) => { h.calls.push(withMat ? 'lowstock+materials' : 'lowstock'); return { products: { count: 1, items: [] }, ...(withMat ? { materials: { count: 0, items: [] } } : {}) }; }),
    getAgenda: vi.fn(async (_s: unknown, o: { from: string; to: string; receivables: boolean; payables: boolean }) => { h.calls.push(`agenda:${o.receivables ? 'R' : ''}${o.payables ? 'P' : ''}:${o.from}:${o.to}`); if (h.fail === 'agenda') throw new Error('db'); return { items: [] }; }),
    getWalletSummaryCached: run('wallets', { wallets: [], total: 0 }),
  };
});

import { GET } from './route';

const req = (qs: string) => ({ url: `http://x/api/widgets/summary${qs}` }) as unknown as NextRequest;
const ALL = ['dashboard', 'orders', 'products', 'materials', 'wallets', 'consignment'].map(f => `${f}:view`);

describe('GET /api/widgets/summary', () => {
  beforeEach(() => { h.user = { username: 'rifal', role: 'staff' }; h.perms = new Set(ALL); h.stale = false; h.calls = []; h.fail = null; vi.spyOn(console, 'error').mockImplementation(() => {}); });

  it('tanpa token / token usang: 401 tanpa query', async () => {
    h.user = null;
    expect((await GET(req('?sections=sales'))).status).toBe(401);
    h.user = { username: 'a', role: 'x' }; h.stale = 'dicabut';
    expect((await GET(req('?sections=sales'))).status).toBe(401);
    expect(h.calls).toHaveLength(0);
  });

  it('tiap section mengembalikan datanya bila diizinkan', async () => {
    const res = await GET(req('?sections=sales,orders,lowstock,wallets'));
    expect(res.status).toBe(200);
    const { sections } = await res.json();
    expect(sections.sales.today).toEqual({ revenue: 100, count: 2 });
    expect(sections.orders).toEqual({ waiting: 1, processing: 2, shipping: 3, ready: 4, unpaid: 5 });
    expect(sections.lowstock.products.count).toBe(1);
    expect(sections.lowstock.materials).toBeDefined();
    expect(sections.wallets).toEqual({ wallets: [], total: 0 });
  });

  it.each([['sales', 'dashboard'], ['orders', 'orders'], ['lowstock', 'products'], ['wallets', 'wallets']])('izin kurang untuk %s: { forbidden: true } tanpa data dan tanpa query; section lain tetap jalan', async (section, feature) => {
    h.perms.delete(`${feature}:view`);
    const res = await GET(req('?sections=sales,orders,lowstock,wallets'));
    expect(res.status).toBe(200);
    const { sections } = await res.json();
    expect(sections[section]).toEqual({ forbidden: true });
    expect(Object.keys(sections)).toHaveLength(4);
    expect(h.calls.some(c => c.startsWith(section))).toBe(false);
    for (const other of ['sales', 'orders', 'lowstock', 'wallets'].filter(s => s !== section)) expect(sections[other].forbidden).toBeUndefined();
  });

  it('izin wallets kurang: fungsi ber-cache tidak pernah dipanggil (cache tak terbaca pengguna tanpa izin)', async () => {
    h.perms.delete('wallets:view');
    const { sections } = await (await GET(req('?sections=wallets'))).json();
    expect(sections.wallets).toEqual({ forbidden: true });
    expect(h.calls).toEqual([]);
  });

  it('bahan baku hanya disertakan bila pengguna juga punya izin materials', async () => {
    h.perms.delete('materials:view');
    const { sections } = await (await GET(req('?sections=lowstock'))).json();
    expect(sections.lowstock.materials).toBeUndefined();
    expect(h.calls).toEqual(['lowstock']);
  });

  it('hanya section yang diminta yang dijalankan (dan duplikat dilebur)', async () => {
    const { sections } = await (await GET(req('?sections=wallets,wallets'))).json();
    expect(Object.keys(sections)).toEqual(['wallets']);
    expect(h.calls).toEqual(['wallets']);
  });

  it.each([
    ['', 'tanpa sections'],
    ['?sections=', 'sections kosong'],
    ['?sections=hantu', 'section asing'],
    ['?sections=sales,hantu', 'campuran dengan section asing'],
    ['?sections=sales&sections=orders', 'sections berulang'],
    ['?sections=sales&x=1', 'parameter asing'],
    ['?sections=sales,orders,lowstock,wallets,agenda,sales', 'terlalu banyak'],
    ['?sections=__proto__', 'nama prototipe'],
    [`?sections=${'a'.repeat(100)}`, 'terlalu panjang'],
  ])('%s ditolak 400 (%s) tanpa query', async (qs) => {
    expect((await GET(req(qs))).status).toBe(400);
    expect(h.calls).toHaveLength(0);
  });

  it('galat satu section tidak menjatuhkan yang lain (dikembalikan { error: true }, bukan 500)', async () => {
    h.fail = 'orders';
    const res = await GET(req('?sections=sales,orders'));
    expect(res.status).toBe(200);
    const { sections } = await res.json();
    expect(sections.orders).toEqual({ error: true });
    expect(sections.sales.today).toBeDefined();
  });

  describe('section agenda', () => {
    const Q = '?sections=agenda&from=2026-11-01&to=2026-11-30';
    it('mengembalikan items; kedua sumber bila punya kedua izin (piutang: consignment, hutang: materials)', async () => {
      const res = await GET(req(Q));
      expect(res.status).toBe(200);
      expect((await res.json()).sections.agenda).toEqual({ items: [] });
      expect(h.calls).toEqual(['agenda:RP:2026-11-01:2026-11-30']);
    });
    it('hanya satu izin -> hanya sumber itu', async () => {
      h.perms.delete('materials:view');
      await GET(req(Q));
      h.perms.add('materials:view'); h.perms.delete('consignment:view');
      await GET(req(Q));
      expect(h.calls).toEqual(['agenda:R:2026-11-01:2026-11-30', 'agenda:P:2026-11-01:2026-11-30']);
    });
    it('tanpa izin ke keduanya: { forbidden: true } tanpa query', async () => {
      h.perms.delete('materials:view'); h.perms.delete('consignment:view');
      const { sections } = await (await GET(req(Q))).json();
      expect(sections.agenda).toEqual({ forbidden: true });
      expect(h.calls).toHaveLength(0);
    });
    it('galat query -> { error: true } dan section lain tetap jalan', async () => {
      h.fail = 'agenda';
      const { sections } = await (await GET(req(`${Q}&sections=x`.replace('&sections=x', '')) )).json();
      expect(sections.agenda).toEqual({ error: true });
    });
    it('bisa digabung dengan section lain', async () => {
      const { sections } = await (await GET(req('?sections=sales,agenda&from=2026-11-01&to=2026-11-30'))).json();
      expect(Object.keys(sections).sort()).toEqual(['agenda', 'sales']);
    });
    it.each([
      ['?sections=agenda', 'tanpa from/to'],
      ['?sections=agenda&from=2026-11-01', 'tanpa to'],
      ['?sections=agenda&to=2026-11-30', 'tanpa from'],
      ['?sections=agenda&from=2026-11-30&to=2026-11-01', 'from > to'],
      ['?sections=agenda&from=2026-02-31&to=2026-03-10', 'tanggal tidak ada'],
      ['?sections=agenda&from=2026-1-1&to=2026-11-30', 'format salah'],
      ['?sections=agenda&from=2026-01-01&to=2026-03-05', 'rentang 63 hari'],
      ['?sections=agenda&from=2026-11-01&from=2026-11-02&to=2026-11-30', 'from berulang'],
      ['?sections=agenda&from=2026-11-01&to=2026-11-30&x=1', 'parameter asing'],
      ['?sections=sales&from=2026-11-01&to=2026-11-30', 'from/to tanpa agenda'],
    ])('%s ditolak 400 (%s) tanpa query', async qs => {
      expect((await GET(req(qs))).status).toBe(400);
      expect(h.calls).toHaveLength(0);
    });
    it('rentang tepat 62 hari diterima', async () => {
      expect((await GET(req('?sections=agenda&from=2026-01-01&to=2026-03-04'))).status).toBe(200);
    });
  });
});
