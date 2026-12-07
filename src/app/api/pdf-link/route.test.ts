import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
  guard: 'ok' as 'ok' | 'unauth' | 'forbidden',
  requested: [] as [string | string[], string][],
}));

vi.mock('@/lib/rbac', () => ({
  requirePermission: vi.fn(async (_req: Request, key: string | string[], action: string) => {
    h.requested.push([key, action]);
    if (h.guard === 'unauth') return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (h.guard === 'forbidden') return Response.json({ error: 'Forbidden' }, { status: 403 });
    return { username: 'rifal', role: 'admin' };
  }),
}));

import { POST } from './route';
import { parseMitraPdfPath } from '@/lib/mitra-pdf-link';
import { verifyPdfTarget } from '@/lib/signed-pdf-link';

const ID = '3f2b8c1e-9a4d-4e6f-8b7c-1d2e3f4a5b6c';
const ID2 = 'ffffffff-0000-4000-8000-123456789abc';
const req = (body: unknown) => ({ json: async () => body }) as unknown as NextRequest;
const parse = async (res: Response) => { const { path } = await res.json() as { path: string }; return parseMitraPdfPath(path.split('/').slice(2))!; };

describe('POST /api/pdf-link', () => {
  beforeEach(() => { h.guard = 'ok'; h.requested = []; process.env.JWT_SECRET = 'rahasia-uji'; });

  it('jenis tidak dikenal / body kosong: 400 tanpa cek izin', async () => {
    expect((await POST(req({ kind: 'x', id: ID }))).status).toBe(400);
    expect((await POST(req(null))).status).toBe(400);
    expect(h.requested).toHaveLength(0);
  });
  it('tanpa login: 401, tanpa tautan', async () => {
    h.guard = 'unauth';
    const res = await POST(req({ kind: 'o', id: ID }));
    expect(res.status).toBe(401);
    expect(await res.json()).not.toHaveProperty('path');
  });
  it('tanpa izin fitur: 403', async () => {
    h.guard = 'forbidden';
    expect((await POST(req({ kind: 's', id: ID }))).status).toBe(403);
  });
  it('izin yang diminta sesuai jenis (consignment / orders / materials, aksi view)', async () => {
    for (const [kind, feature] of [['s', 'consignment'], ['i', 'consignment'], ['o', 'orders'], ['p', 'materials']] as const) {
      h.requested = [];
      await POST(req({ kind, id: ID }));
      expect(h.requested).toEqual([[feature, 'view']]);
    }
    h.requested = [];
    await POST(req({ kind: 'r', ids: [ID] }));
    expect(h.requested).toEqual([['consignment', 'view']]);
  });
  it('tautan yang dihasilkan lolos verifikasi dan memuat target yang diminta', async () => {
    const o = await parse(await POST(req({ kind: 'o', id: ID })));
    expect(o.target).toEqual({ kind: 'o', id: ID });
    expect(verifyPdfTarget(o.target, o.sig)).toBe(true);

    const r = await parse(await POST(req({ kind: 'r', ids: [ID, ID2, ID] })));   // duplikat dibuang
    expect(r.target).toEqual({ kind: 'r', ids: [ID, ID2] });
    expect(verifyPdfTarget(r.target, r.sig)).toBe(true);

    const i = await parse(await POST(req({ kind: 'i', id: ID, from: '2026-01-01', to: 'bukan-tanggal' })));
    expect(i.target).toEqual({ kind: 'i', id: ID, from: '2026-01-01', to: '' });   // tanggal rusak diabaikan
    expect(verifyPdfTarget(i.target, i.sig)).toBe(true);
  });
  it('tanda tangan satu target tidak berlaku untuk target lain', async () => {
    const o = await parse(await POST(req({ kind: 'o', id: ID })));
    expect(verifyPdfTarget({ kind: 'o', id: ID2 }, o.sig)).toBe(false);
    expect(verifyPdfTarget({ kind: 'p', id: ID }, o.sig)).toBe(false);
  });
  it('id tidak valid: 400', async () => {
    expect((await POST(req({ kind: 'o', id: '../../etc' }))).status).toBe(400);
    expect((await POST(req({ kind: 'o' }))).status).toBe(400);
    expect((await POST(req({ kind: 'r', ids: [] }))).status).toBe(400);
    expect((await POST(req({ kind: 'r', ids: [ID, '../x'] }))).status).toBe(400);
    expect((await POST(req({ kind: 'r', ids: 'bukan-array' }))).status).toBe(400);
  });
  it('JWT_SECRET kosong: gagal tertutup 500', async () => {
    delete process.env.JWT_SECRET;
    const res = await POST(req({ kind: 'o', id: ID }));
    expect(res.status).toBe(500);
    expect(await res.json()).not.toHaveProperty('path');
  });
});
