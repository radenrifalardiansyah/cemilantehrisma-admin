import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from '@/test/capital-fake-sql';

vi.mock('next/cache', () => ({ revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn }));
vi.mock('next/server', () => ({ NextRequest: class {}, after: (fn: () => void) => fn() }));
vi.mock('@/lib/rbac', () => ({ requirePermission: async () => ({ username: 'admin', role: 'admin' }) }));
vi.mock('@/lib/firebase-admin', () => ({ getDb: () => ({}) }));
vi.mock('@/lib/history', () => ({ logHistory: vi.fn(async () => {}) }));
vi.mock('@/lib/notifications', () => ({ notify: vi.fn(async () => {}) }));
vi.mock('@/lib/wallet-balance', () => ({
  WalletBalanceError: class extends Error {},
  computeWalletBalance: async () => 1e12,
  guardWalletBalances: async (_t: unknown, _w: unknown, mutate: () => Promise<void>) => mutate(),
}));
vi.mock('@/lib/db', async () => { const { fake: f } = await import('@/test/capital-fake-sql'); return { getSql: () => f.sql }; });

import { GET, POST } from './route';
import { PUT, DELETE } from './[id]/route';
import { POST as bulkDelete } from './bulk-delete/route';
import { POST as assign } from './assign-source/route';

const R = (b?: unknown) => ({ json: async () => b, url: 'http://x/api' }) as never;
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const body = (over: Record<string, unknown> = {}) => ({ type: 'modal', amount: 100, date: '2026-12-01', note: '', sourceId: 's1', ...over });

beforeEach(() => {
  fake.reset();
  fake.addSource('s1', 'Dana Darurat', 1);
  fake.addSource('s2', 'Uang Pribadi', 2);
});

describe('GET /api/capital', () => {
  it('menyertakan sourceId & sourceName (null untuk entri lama)', async () => {
    fake.addEntry({ id: 'e1', amount: 5, source_id: 's1' });
    fake.addEntry({ id: 'e2', amount: 5, source_id: null });
    const { entries } = await (await GET(R())).json();
    expect(entries.map((e: { sourceId: string | null; sourceName: string | null }) => [e.sourceId, e.sourceName])).toEqual([['s1', 'Dana Darurat'], [null, null]]);
  });
});

describe('POST /api/capital', () => {
  it('sumber wajib untuk modal dan prive (400), tidak ada entri tersimpan', async () => {
    expect((await POST(R(body({ sourceId: undefined })))).status).toBe(400);
    expect((await POST(R(body({ type: 'prive', sourceId: '' })))).status).toBe(400);
    expect(fake.entries).toHaveLength(0);
  });
  it('sumber tak ada = 400', async () => {
    expect((await POST(R(body({ sourceId: 'nope' })))).status).toBe(400);
  });
  it('modal valid tersimpan dengan source_id dan mengunci sumber', async () => {
    const res = await POST(R(body()));
    expect(res.status).toBe(200);
    expect(fake.entries[0].source_id).toBe('s1');
    expect(fake.locks).toContain('capital-source:s1');
  });
  it('prive melebihi sisa = 400 dengan nama sumber; sama dengan sisa diterima', async () => {
    fake.addEntry({ id: 'm', amount: 500, source_id: 's1' });
    const res = await POST(R(body({ type: 'prive', amount: 501 })));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('Dana Darurat');
    expect(fake.entries).toHaveLength(1);
    expect((await POST(R(body({ type: 'prive', amount: 500 })))).status).toBe(200);
    expect(fake.remaining('s1')).toBe(0);
  });
  it('penyesuaian: sourceId diabaikan, disimpan NULL, tanpa wajib sumber', async () => {
    const res = await POST(R(body({ type: 'prive', isAdjustment: true, sourceId: 's1', amount: 99999 })));
    expect(res.status).toBe(200);
    expect(fake.entries[0].source_id).toBeNull();
    expect((await POST(R(body({ isAdjustment: true, sourceId: undefined })))).status).toBe(200);
  });
  it('sumber dengan sisa minus: modal baru boleh, prive baru ditolak', async () => {
    fake.addEntry({ id: 'p', type: 'prive', amount: 300, source_id: 's1' }); // sisa -300 (data lama)
    expect((await POST(R(body({ amount: 50 })))).status).toBe(200);
    expect((await POST(R(body({ type: 'prive', amount: 1 })))).status).toBe(400);
  });
});

describe('PUT /api/capital/[id]', () => {
  it('modal dikurangi sampai sisa minus = 400 dan state tidak berubah (rollback)', async () => {
    fake.addEntry({ id: 'm', amount: 500, source_id: 's1' });
    fake.addEntry({ id: 'p', type: 'prive', amount: 400, source_id: 's1' });
    const res = await PUT(R(body({ amount: 300 })), ctx('m'));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('Dana Darurat');
    expect(fake.entries.find(e => e.id === 'm')?.amount).toBe(500);
  });
  it('mengubah jenis modal menjadi prive yang membuat sisa minus ditolak', async () => {
    fake.addEntry({ id: 'm', amount: 500, source_id: 's1' });
    expect((await PUT(R(body({ type: 'prive', amount: 500 })), ctx('m'))).status).toBe(400);
  });
  it('memindahkan modal ke sumber lain yang membuat sisa sumber lama minus ditolak', async () => {
    fake.addEntry({ id: 'm', amount: 500, source_id: 's1' });
    fake.addEntry({ id: 'p', type: 'prive', amount: 100, source_id: 's1' });
    expect((await PUT(R(body({ amount: 500, sourceId: 's2' })), ctx('m'))).status).toBe(400);
  });
  it('edit prive melebihi sisa ditolak', async () => {
    fake.addEntry({ id: 'm', amount: 500, source_id: 's1' });
    fake.addEntry({ id: 'p', type: 'prive', amount: 100, source_id: 's1' });
    expect((await PUT(R(body({ type: 'prive', amount: 501 })), ctx('p'))).status).toBe(400);
    expect((await PUT(R(body({ type: 'prive', amount: 500 })), ctx('p'))).status).toBe(200);
  });
  it('entri lama tanpa sumber diedit tanpa sourceId ditolak; dengan sourceId diterima', async () => {
    fake.addEntry({ id: 'old', amount: 100, source_id: null });
    const res = await PUT(R(body({ sourceId: undefined })), ctx('old'));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('sumber');
    expect((await PUT(R(body()), ctx('old'))).status).toBe(200);
    expect(fake.entries[0].source_id).toBe('s1');
  });
  it('penyesuaian diedit tanpa sourceId diterima dan tetap NULL', async () => {
    fake.addEntry({ id: 'adj', type: 'prive', amount: 100, is_adjustment: true });
    expect((await PUT(R(body({ type: 'prive', sourceId: 's1' })), ctx('adj'))).status).toBe(200);
    expect(fake.entries[0].source_id).toBeNull();
  });
  it('sumber sisa minus: edit catatan saja boleh; edit yang memperburuk ditolak', async () => {
    fake.addEntry({ id: 'm', amount: 100, source_id: 's1' });
    fake.addEntry({ id: 'p', type: 'prive', amount: 300, source_id: 's1' }); // sisa -200
    expect((await PUT(R(body({ type: 'prive', amount: 300, note: 'catatan' })), ctx('p'))).status).toBe(200);
    expect((await PUT(R(body({ type: 'prive', amount: 350 })), ctx('p'))).status).toBe(400);
    expect((await PUT(R(body({ amount: 100, note: 'x' })), ctx('m'))).status).toBe(200);
    expect((await PUT(R(body({ amount: 50 })), ctx('m'))).status).toBe(400);
  });
  it('404 bila entri tak ada', async () => {
    expect((await PUT(R(body()), ctx('zzz'))).status).toBe(404);
  });
});

describe('DELETE /api/capital/[id]', () => {
  it('hapus modal yang membuat sisa minus = 400, entri tetap ada', async () => {
    fake.addEntry({ id: 'm', amount: 500, source_id: 's1' });
    fake.addEntry({ id: 'p', type: 'prive', amount: 100, source_id: 's1' });
    const res = await DELETE(R(), ctx('m'));
    expect(res.status).toBe(400);
    expect(fake.entries).toHaveLength(2);
  });
  it('hapus prive dan hapus modal tak terpakai boleh; penyesuaian boleh', async () => {
    fake.addEntry({ id: 'm', amount: 500, source_id: 's1' });
    fake.addEntry({ id: 'p', type: 'prive', amount: 100, source_id: 's1' });
    fake.addEntry({ id: 'adj', type: 'prive', amount: 5, is_adjustment: true });
    expect((await DELETE(R(), ctx('p'))).status).toBe(200);
    expect((await DELETE(R(), ctx('adj'))).status).toBe(200);
    expect((await DELETE(R(), ctx('m'))).status).toBe(200);
  });
  it('sumber sisa minus: hapus prive boleh, hapus modal yang memperburuk ditolak', async () => {
    fake.addEntry({ id: 'm', amount: 100, source_id: 's1' });
    fake.addEntry({ id: 'p', type: 'prive', amount: 300, source_id: 's1' });
    expect((await DELETE(R(), ctx('m'))).status).toBe(400);
    expect((await DELETE(R(), ctx('p'))).status).toBe(200);
  });
  it('404 bila tak ada', async () => {
    expect((await DELETE(R(), ctx('zzz'))).status).toBe(404);
  });
});

describe('POST /api/capital/bulk-delete', () => {
  it('menolak bila hapus massal membuat sumber minus, tidak ada yang terhapus', async () => {
    fake.addEntry({ id: 'm', amount: 500, source_id: 's1' });
    fake.addEntry({ id: 'p', type: 'prive', amount: 100, source_id: 's1' });
    fake.addEntry({ id: 'o', amount: 10, source_id: 's2' });
    const res = await bulkDelete(R({ ids: ['m', 'o'] }));
    expect(res.status).toBe(400);
    expect(fake.entries).toHaveLength(3);
  });
  it('modal+prive terkait dihapus bersamaan = boleh (hasil akhir tidak minus)', async () => {
    fake.addEntry({ id: 'm', amount: 500, source_id: 's1' });
    fake.addEntry({ id: 'p', type: 'prive', amount: 100, source_id: 's1' });
    fake.addEntry({ id: 'adj', type: 'prive', amount: 5, is_adjustment: true });
    const res = await bulkDelete(R({ ids: ['m', 'p', 'adj'] }));
    expect(await res.json()).toEqual({ deleted: 3 });
  });
});

describe('POST /api/capital/assign-source', () => {
  it('menetapkan sumber ke entri lama, hasil { updated }', async () => {
    fake.addEntry({ id: 'a', amount: 100, source_id: null });
    fake.addEntry({ id: 'b', amount: 200, source_id: null });
    const res = await assign(R({ ids: ['a', 'b'], sourceId: 's2' }));
    expect(await res.json()).toEqual({ updated: 2 });
    expect(fake.entries.every(e => e.source_id === 's2')).toBe(true);
    expect(fake.locks).toContain('capital-source:s2');
  });
  it('ditolak 400: sumber/ids kosong, >500 id, sumber tak ada, ada penyesuaian', async () => {
    fake.addEntry({ id: 'a', amount: 100 });
    fake.addEntry({ id: 'adj', amount: 100, is_adjustment: true });
    expect((await assign(R({ ids: ['a'] }))).status).toBe(400);
    expect((await assign(R({ ids: [], sourceId: 's1' }))).status).toBe(400);
    expect((await assign(R({ ids: Array.from({ length: 501 }, (_, i) => `i${i}`), sourceId: 's1' }))).status).toBe(400);
    expect((await assign(R({ ids: ['a'], sourceId: 'nope' }))).status).toBe(400);
    const adj = await assign(R({ ids: ['a', 'adj'], sourceId: 's1' }));
    expect(adj.status).toBe(400);
    expect(fake.entries.find(e => e.id === 'a')?.source_id).toBeNull();
  });
  it('prive yang dipindah ke sumber tanpa cukup sisa ditolak (state di-rollback)', async () => {
    fake.addEntry({ id: 'p', type: 'prive', amount: 100, source_id: null });
    fake.addEntry({ id: 'm', amount: 50, source_id: 's1' });
    expect((await assign(R({ ids: ['p'], sourceId: 's1' }))).status).toBe(400);
    expect(fake.entries.find(e => e.id === 'p')?.source_id).toBeNull();
  });
  it('modal yang dipindah keluar dari sumber yang punya prive ditolak', async () => {
    fake.addEntry({ id: 'm', amount: 100, source_id: 's1' });
    fake.addEntry({ id: 'p', type: 'prive', amount: 100, source_id: 's1' });
    expect((await assign(R({ ids: ['m'], sourceId: 's2' }))).status).toBe(400);
  });
  it('404 bila tak ada satu pun id', async () => {
    expect((await assign(R({ ids: ['zzz'], sourceId: 's1' }))).status).toBe(404);
  });
});
