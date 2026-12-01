import { beforeEach, describe, expect, it, vi } from 'vitest';

// scripts/add-po-periods-menu.mjs dijalankan dengan `postgres` PALSU (tanpa DB nyata, tanpa membaca .env.local).
// Membuktikan logika per-role dan idempotensi; bukan membuktikan SQL di Postgres sungguhan.

const st = vi.hoisted(() => ({
  roles: [] as { role: string; permissions: unknown }[],
  writes: [] as { text: string; values: unknown[] }[],
  menuOrders: [{ id: 'orders', module_id: 'm1', parent_id: 'g1', order: 3 }] as Record<string, unknown>[],
}));

vi.mock('node:fs', async orig => ({ ...(await orig<typeof import('node:fs')>()), readFileSync: () => '' }));
vi.mock('postgres', () => {
  const tx = (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join('?').replace(/\s+/g, ' ').trim();
    if (text.startsWith('select id, module_id')) return Promise.resolve(st.menuOrders);
    if (text.startsWith('select role, permissions')) return Promise.resolve(st.roles);
    st.writes.push({ text, values });
    return Promise.resolve([]);
  };
  const sql = Object.assign(tx, { begin: async (cb: (t: unknown) => unknown) => cb(tx), end: async () => {} });
  return { default: () => sql };
});

const run = async () => { vi.resetModules(); vi.spyOn(console, 'log').mockImplementation(() => {}); await import('../../scripts/add-po-periods-menu.mjs'); };
const roleUpdates = () => st.writes.filter(w => w.text.startsWith('update role_permissions'));

beforeEach(() => { st.writes = []; st.menuOrders = [{ id: 'orders', module_id: 'm1', parent_id: 'g1', order: 3 }]; });

describe('add-po-periods-menu.mjs', () => {
  it('role dengan akses Pesanan mendapat aksi yang sama persis; role tanpa orders.view tidak disentuh', async () => {
    st.roles = [
      { role: 'kasir', permissions: { orders: { view: true, create: true } } },
      { role: 'owner', permissions: JSON.stringify({ orders: { view: true, create: true, edit: true, delete: true } }) },
      { role: 'gudang', permissions: { products: { view: true } } },
    ];
    await run();
    const ups = roleUpdates();
    expect(ups).toHaveLength(2);
    expect(JSON.parse(ups[0].values[0] as string)['po-periods']).toEqual({ view: true, create: true });
    expect(JSON.parse(ups[1].values[0] as string)['po-periods']).toEqual({ view: true, create: true, edit: true, delete: true });
  });
  it('role yang sudah punya key po-periods dilewati (penyesuaian manual tidak ditimpa), termasuk nilai kosong/false', async () => {
    st.roles = [
      { role: 'a', permissions: { orders: { view: true, edit: true }, 'po-periods': { view: true } } },
      { role: 'b', permissions: { orders: { view: true, edit: true }, 'po-periods': {} } },
    ];
    await run();
    expect(roleUpdates()).toHaveLength(0);
  });
  it('idempoten: dijalankan kedua kali dengan data hasil run pertama tidak mengubah role lagi; menu di-upsert (on conflict)', async () => {
    st.roles = [{ role: 'kasir', permissions: { orders: { view: true } } }];
    await run();
    const first = roleUpdates();
    expect(first).toHaveLength(1);
    st.roles = [{ role: 'kasir', permissions: JSON.parse(first[0].values[0] as string) }];
    st.writes = [];
    await run();
    expect(roleUpdates()).toHaveLength(0);
    expect(st.writes.some(w => w.text.includes('insert into menus') && w.text.includes('on conflict (id) do update'))).toBe(true);
  });
  it('menu Pesanan tidak ada -> script gagal (tidak menulis apa pun)', async () => {
    st.menuOrders = []; st.roles = [];
    await expect(run()).rejects.toThrow(/orders/);
    expect(st.writes).toHaveLength(0);
  });
});
