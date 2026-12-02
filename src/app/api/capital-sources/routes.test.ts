import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from '@/test/capital-fake-sql';

vi.mock('next/cache', () => ({ revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn }));
vi.mock('next/server', () => ({ NextRequest: class {}, after: (fn: () => void) => fn() }));
vi.mock('@/lib/rbac', () => ({ requirePermission: async () => ({ username: 'admin', role: 'admin' }) }));
vi.mock('@/lib/firebase-admin', () => ({ getDb: () => ({}) }));
vi.mock('@/lib/history', () => ({ logHistory: vi.fn(async () => {}) }));
vi.mock('@/lib/db', async () => { const { fake: f } = await import('@/test/capital-fake-sql'); return { getSql: () => f.sql }; });

import { GET, POST } from './route';
import { PUT, DELETE } from './[id]/route';

const R = (b?: unknown) => ({ json: async () => b, url: 'http://x/api' }) as never;
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  fake.reset();
  fake.addSource('s1', 'Dana Darurat', 1);
  fake.addSource('s2', 'Uang Pribadi', 2);
});

describe('GET /api/capital-sources', () => {
  it('menghitung modal/prive/sisa per sumber dan entri semu "Tanpa sumber"; penyesuaian diabaikan', async () => {
    fake.addEntry({ id: 'e1', type: 'modal', amount: 1000, source_id: 's1' });
    fake.addEntry({ id: 'e2', type: 'prive', amount: 400, source_id: 's1' });
    fake.addEntry({ id: 'e3', type: 'prive', amount: 250, source_id: null });
    fake.addEntry({ id: 'e4', type: 'prive', amount: 9999, is_adjustment: true });
    const { sources } = await (await GET(R())).json();
    expect(sources).toEqual([
      { id: 's1', name: 'Dana Darurat', sortOrder: 1, modal: 1000, prive: 400, remaining: 600, entryCount: 2 },
      { id: 's2', name: 'Uang Pribadi', sortOrder: 2, modal: 0, prive: 0, remaining: 0, entryCount: 0 },
      { id: null, name: 'Tanpa sumber', sortOrder: 9999, modal: 0, prive: 250, remaining: -250, entryCount: 1 },
    ]);
  });
  it('penyeimbang bersumber (is_adjustment + source_id) ikut dihitung di sumbernya; penyesuaian tanpa sumber tidak', async () => {
    fake.addEntry({ id: 'a1', type: 'prive', amount: 300, source_id: 's2' });
    fake.addEntry({ id: 'a2', type: 'modal', amount: 300, source_id: 's2', is_adjustment: true });
    fake.addEntry({ id: 'a3', type: 'modal', amount: 7777, is_adjustment: true });
    const { sources } = await (await GET(R())).json();
    expect(sources.find((x: { id: string | null }) => x.id === 's2')).toMatchObject({ modal: 300, prive: 300, remaining: 0, entryCount: 2 });
    expect(sources.some((x: { id: string | null }) => x.id === null)).toBe(false);
  });
  it('tanpa entri semu bila tidak ada entri tanpa sumber', async () => {
    const { sources } = await (await GET(R())).json();
    expect(sources.map((s: { id: string | null }) => s.id)).toEqual(['s1', 's2']);
  });
});

describe('POST /api/capital-sources', () => {
  it('membuat sumber', async () => {
    const res = await POST(R({ name: ' Modal Usaha ' }));
    expect(res.status).toBe(200);
    const { id } = await res.json();
    expect(fake.sources.find(s => s.id === id)?.name).toBe('Modal Usaha');
  });
  it('menolak kosong, >60 karakter', async () => {
    expect((await POST(R({ name: '  ' }))).status).toBe(400);
    expect((await POST(R({ name: 'x'.repeat(61) }))).status).toBe(400);
  });
  it('menolak duplikat case-insensitive', async () => {
    const res = await POST(R({ name: 'dana darurat' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Nama sumber sudah ada.');
    expect(fake.sources).toHaveLength(2);
  });
});

describe('PUT /api/capital-sources/[id]', () => {
  it('mengubah nama', async () => {
    expect((await PUT(R({ name: 'Cadangan' }), ctx('s1'))).status).toBe(200);
    expect(fake.sources[0].name).toBe('Cadangan');
  });
  it('404 bila tak ada, 400 bila duplikat milik sumber lain, boleh nama sendiri (ganti kapital)', async () => {
    expect((await PUT(R({ name: 'X' }), ctx('zzz'))).status).toBe(404);
    expect((await PUT(R({ name: 'UANG PRIBADI' }), ctx('s1'))).status).toBe(400);
    expect((await PUT(R({ name: 'DANA DARURAT' }), ctx('s1'))).status).toBe(200);
  });
});

describe('DELETE /api/capital-sources/[id]', () => {
  it('409 bila dipakai entri, pesan menyebut jumlah', async () => {
    fake.addEntry({ id: 'e1', amount: 1, source_id: 's1' });
    fake.addEntry({ id: 'e2', amount: 1, source_id: 's1' });
    const res = await DELETE(R(), ctx('s1'));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('Sumber dipakai 2 catatan, tidak bisa dihapus.');
    expect(fake.sources).toHaveLength(2);
  });
  it('menghapus sumber tak terpakai (kunci advisory sumber diambil); 404 bila tak ada', async () => {
    expect((await DELETE(R(), ctx('s2'))).status).toBe(200);
    expect(fake.sources.map(s => s.id)).toEqual(['s1']);
    expect(fake.locks).toContain('capital-source:s2');
    expect((await DELETE(R(), ctx('s2'))).status).toBe(404);
  });
});
