import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
  oldDocs: [] as { ref: string }[],
  queryError: false,
  where: [] as unknown[][],
  deleted: [] as string[],
  commits: 0,
  notified: 0,
  alert: '' as string,
}));

vi.mock('@/lib/firebase-admin', () => ({
  getDb: () => ({
    collection: (name: string) => name === 'notifications'
      ? { where: (...a: unknown[]) => { h.where.push(a); return { orderBy: () => ({ limit: (n: number) => ({ get: async () => { if (h.queryError) throw new Error('index belum ada'); h.where.push(['limit', n]); return { empty: h.oldDocs.length === 0, docs: h.oldDocs.map(d => ({ ref: d.ref })) }; } }) }) }; } }
      : { doc: () => ({ create: async () => {}, delete: async () => {} }) },
    batch: () => ({ delete: (ref: string) => { h.deleted.push(ref); }, commit: async () => { h.commits++; } }),
  }),
}));
vi.mock('@/lib/notifications', () => ({ notify: vi.fn(async () => { h.notified++; }) }));
vi.mock('@/lib/payables-pg', () => ({ loadPayableRows: async () => [] }));
vi.mock('@/lib/payables-core', () => ({
  summarizePayables: () => ({ alertCount: h.alert ? 1 : 0, alertAmount: 0 }),
  alertMessage: () => h.alert,
}));

import { GET } from './route';

const req = (auth = 'Bearer rahasia-cron') => ({ headers: new Headers({ authorization: auth }), url: 'https://admin.test/api/cron/payables-due' }) as unknown as NextRequest;

describe('cron payables-due: pembersihan notifikasi lama', () => {
  beforeEach(() => {
    Object.assign(h, { oldDocs: [], queryError: false, where: [], deleted: [], commits: 0, notified: 0, alert: '' });
    process.env.CRON_SECRET = 'rahasia-cron';
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('tanpa/salah CRON_SECRET: 401 dan tidak menghapus apa pun', async () => {
    expect((await GET(req('Bearer salah'))).status).toBe(401);
    delete process.env.CRON_SECRET;
    expect((await GET(req())).status).toBe(401);
    expect(h.where).toHaveLength(0);
    expect(h.commits).toBe(0);
  });
  it('menghapus notifikasi lebih tua dari 90 hari, maksimal 400 per jalan', async () => {
    h.oldDocs = [{ ref: 'n1' }, { ref: 'n2' }];
    const before = Date.now();
    expect((await GET(req())).status).toBe(200);
    const [field, op, cutoff] = h.where[0] as [string, string, Date];
    expect([field, op]).toEqual(['createdAt', '<']);
    const ageDays = (before - cutoff.getTime()) / 86_400_000;
    expect(ageDays).toBeGreaterThan(89.9);
    expect(ageDays).toBeLessThan(90.1);
    expect(h.where.find(w => w[0] === 'limit')).toEqual(['limit', 400]);
    expect(h.deleted).toEqual(['n1', 'n2']);
    expect(h.commits).toBe(1);
  });
  it('tidak ada yang lama: tidak ada batch/commit', async () => {
    expect((await GET(req())).status).toBe(200);
    expect(h.commits).toBe(0);
  });
  it('pembersihan gagal tidak menggagalkan pengingat hutang harian', async () => {
    h.queryError = true;
    h.alert = 'Ada hutang jatuh tempo.';
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect((await res.json() as { notified: boolean }).notified).toBe(true);
    expect(h.notified).toBe(1);
  });
});
