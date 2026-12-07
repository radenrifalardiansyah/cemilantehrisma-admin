import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({ calls: [] as { name: string; arg: string; internal: boolean }[] }));

// Handler asli dipalsukan: yang diuji hanya gerbang tanda tangan + penerusan target + penandaan request internal.
vi.mock('@/app/api/consignment/send/[id]/pdf/route', () => ({ GET: vi.fn(async (_r: Request, c: { params: Promise<{ id: string }> }) => { h.calls.push({ name: 'send', arg: (await c.params).id, internal: false }); return new Response('pdf'); }) }));
vi.mock('@/app/api/orders/[id]/pdf/route', () => ({ GET: vi.fn(async (_r: Request, c: { params: Promise<{ id: string }> }) => { h.calls.push({ name: 'order', arg: (await c.params).id, internal: false }); return new Response('pdf'); }) }));
vi.mock('@/app/api/material-purchases/[id]/pdf/route', () => ({ GET: vi.fn(async (_r: Request, c: { params: Promise<{ id: string }> }) => { h.calls.push({ name: 'material', arg: (await c.params).id, internal: false }); return new Response('pdf'); }) }));
vi.mock('@/app/api/consignment/recap/pdf/route', () => ({ GET: vi.fn(async (r: Request) => { h.calls.push({ name: 'recap', arg: new URL(r.url).searchParams.get('ids') ?? '', internal: false }); return new Response('pdf'); }) }));
vi.mock('@/app/api/consignment/invoice/[locationId]/pdf/route', () => ({ GET: vi.fn(async (r: Request, c: { params: Promise<{ locationId: string }> }) => { const u = new URL(r.url); h.calls.push({ name: 'invoice', arg: `${(await c.params).locationId}|${u.searchParams.get('from') ?? ''}|${u.searchParams.get('to') ?? ''}`, internal: false }); return new Response('pdf'); }) }));

import { GET } from './route';
import { mitraPdfPath, type MitraPdfTarget } from '@/lib/mitra-pdf-link';
import { signPdfTarget } from '@/lib/signed-pdf-link';

const ID = '3f2b8c1e-9a4d-4e6f-8b7c-1d2e3f4a5b6c';
const ID2 = 'ffffffff-0000-4000-8000-123456789abc';
const signed = (t: MitraPdfTarget) => `${mitraPdfPath(t)}/${signPdfTarget(t)}`;
const call = (path: string) => {
  const req = new Request(`https://admin.test${path}`) as unknown as NextRequest;
  return GET(req, { params: Promise.resolve({ p: path.split('/').slice(2) }) });
};

describe('GET /m/<jenis>/<kode>/<tt>', () => {
  beforeEach(() => { h.calls = []; process.env.JWT_SECRET = 'rahasia-uji'; });

  it('tautan bertanda tangan benar diteruskan ke handler yang tepat dengan id/parameter aslinya', async () => {
    expect((await call(signed({ kind: 's', id: ID }))).status).toBe(200);
    expect((await call(signed({ kind: 'o', id: ID }))).status).toBe(200);
    expect((await call(signed({ kind: 'p', id: ID2 }))).status).toBe(200);
    expect((await call(signed({ kind: 'r', ids: [ID, ID2] }))).status).toBe(200);
    expect((await call(signed({ kind: 'i', id: ID, from: '2026-01-01', to: '2026-01-31' }))).status).toBe(200);
    expect(h.calls.map(c => [c.name, c.arg])).toEqual([
      ['send', ID], ['order', ID], ['material', ID2], ['recap', `${ID},${ID2}`], ['invoice', `${ID}|2026-01-01|2026-01-31`],
    ]);
  });
  it('tanpa tanda tangan / tanda tangan salah / diubah satu huruf: 404 dan handler tidak dipanggil', async () => {
    const good = signed({ kind: 'o', id: ID });
    const sig = good.split('/').pop()!;
    const flipped = good.slice(0, -1) + (sig.endsWith('A') ? 'B' : 'A');
    for (const path of [mitraPdfPath({ kind: 'o', id: ID }), `${mitraPdfPath({ kind: 'o', id: ID })}/AAAAAAAAAAAAAAAA`, flipped]) {
      expect((await call(path)).status).toBe(404);
    }
    expect(h.calls).toHaveLength(0);
  });
  it('tanda tangan jenis/id lain tidak berlaku (tidak bisa menukar dokumen)', async () => {
    const sigOrder = signed({ kind: 'o', id: ID }).split('/').pop();
    expect((await call(`${mitraPdfPath({ kind: 'o', id: ID2 })}/${sigOrder}`)).status).toBe(404);   // id lain
    expect((await call(`${mitraPdfPath({ kind: 's', id: ID })}/${sigOrder}`)).status).toBe(404);    // jenis lain
    expect(h.calls).toHaveLength(0);
  });
  it('kode rusak / jenis tak dikenal: 404, bukan 500', async () => {
    expect((await call('/m/z/abc/AAAAAAAAAAAAAAAA')).status).toBe(404);
    expect((await call('/m/s/%E0%A4%A/AAAAAAAAAAAAAAAA')).status).toBe(404);
    expect((await call('/m/s/abc')).status).toBe(404);
  });
  it('tanpa JWT_SECRET: semua tautan ditolak (gagal tertutup)', async () => {
    const path = signed({ kind: 'o', id: ID });
    delete process.env.JWT_SECRET;
    expect((await call(path)).status).toBe(404);
    expect(h.calls).toHaveLength(0);
  });
});
