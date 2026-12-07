import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
  user: { username: 'rifal', role: 'admin' } as { username: string; role: string } | null,
  stale: false as string | null | false,
  queries: [] as unknown[][],
  count: 1,
  dbError: false,
  previous: null as unknown,
  selectFails: false,
  deleteFails: false,
  deleted: [] as unknown[][],
}));

vi.mock('@/lib/admin-auth', () => ({ getAuthUser: vi.fn(() => h.user), unauthorized: () => Response.json({ error: 'Unauthorized' }, { status: 401 }) }));
vi.mock('@/lib/rbac', () => ({
  staleSessionReason: vi.fn(async () => h.stale),
  sessionExpired: (reason?: string | null) => Response.json({ error: reason || 'expired' }, { status: 401 }),
}));
vi.mock('@/lib/db', () => ({
  getSql: () => async (strings: TemplateStringsArray, ...values: unknown[]) => {
    if (h.dbError) throw new Error('column "ui_appearance" does not exist');
    const text = strings.join('?');
    if (text.includes('select ui_appearance')) {
      if (h.selectFails) throw new Error('select gagal');
      return h.previous === undefined ? [] : [{ ui_appearance: h.previous }];
    }
    h.queries.push([text, ...values]);
    return Object.assign([], { count: h.count });
  },
  parseJsonb: <T,>(v: T | string | null) => (v === null ? null : typeof v === 'string' ? JSON.parse(v) as T : v),
}));
vi.mock('@/lib/cloudinary', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/cloudinary')>()),
  cloudinaryCloudName: () => 'democloud',
  deleteWallpaperFromCloudinary: vi.fn(async (...args: unknown[]) => { h.deleted.push(args); if (h.deleteFails) throw new Error('cloudinary 500'); }),
}));

import { PUT } from './route';
import { wallpaperOwnerSegment } from '@/lib/cloudinary';

process.env.JWT_SECRET = 'jwt-test-secret';

const req = (body: unknown, raw = false) => ({ json: async () => { if (raw) throw new SyntaxError('bad'); return body; } }) as unknown as NextRequest;
const ok = { accent: 'blue', wallpaper: 'waves', density: 'compact', textSize: 'large' };
const OWNER = wallpaperOwnerSegment('rifal');
const urlFor = (owner: string, id = 'abc123', cloud = 'democloud') => `https://res.cloudinary.com/${cloud}/image/upload/v1/wallpaper/${owner}/${id}.jpg`;
const photo = (id = 'abc123') => ({ ...ok, wallpaper: 'custom', wallpaperDim: 'high', windowSize: 'medium', listView: 'auto', toolbarStyle: 'skin', wallpaperUrl: urlFor(OWNER, id) });

describe('PUT /api/me/appearance', () => {
  beforeEach(() => { h.user = { username: 'rifal', role: 'admin' }; h.stale = false; h.queries = []; h.count = 1; h.dbError = false; h.previous = null; h.selectFails = false; h.deleteFails = false; h.deleted = []; vi.spyOn(console, 'error').mockImplementation(() => {}); });

  it('tanpa token: 401 tanpa DB', async () => { h.user = null; expect((await PUT(req({ appearance: ok }))).status).toBe(401); expect(h.queries).toHaveLength(0); });
  it('token dicabut: 401 tanpa DB', async () => { h.stale = 'dicabut'; expect((await PUT(req({ appearance: ok }))).status).toBe(401); expect(h.queries).toHaveLength(0); });

  it('valid: 200, menyimpan objek terparse untuk username milik token', async () => {
    const res = await PUT(req({ appearance: ok, username: 'orang-lain' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, appearance: { ...ok, wallpaperDim: 'medium', windowSize: 'medium', listView: 'auto', toolbarStyle: 'skin' } });
    expect(h.queries).toHaveLength(1);
    expect(JSON.parse(h.queries[0][1] as string)).toEqual({ ...ok, wallpaperDim: 'medium', windowSize: 'medium', listView: 'auto', toolbarStyle: 'skin' });
    expect(h.queries[0][2]).toBe('rifal');
  });

  it.each([
    [{ appearance: { ...ok, extra: 1 } }], [{ appearance: { accent: 'blue' } }], [{ appearance: { ...ok, accent: 'neon' } }],
    [{ appearance: { ...ok, density: 'huge' } }], [{ appearance: 'x' }], [{ appearance: null }], [{}], [null],
  ])('tidak valid %j: 400 tanpa query', async body => {
    expect((await PUT(req(body))).status).toBe(400);
    expect(h.queries).toHaveLength(0);
  });

  it('body bukan JSON: 400', async () => { expect((await PUT(req(null, true))).status).toBe(400); });
  it('profil tidak ada: 404', async () => { h.count = 0; expect((await PUT(req({ appearance: ok }))).status).toBe(404); });
  it('kolom belum ada / DB error: 500', async () => { h.dbError = true; expect((await PUT(req({ appearance: ok }))).status).toBe(500); });

  describe('foto sendiri', () => {
    it('custom + URL di folder pengguna sendiri: 200 dan tersimpan; tanpa foto lama tidak ada penghapusan', async () => {
      const res = await PUT(req({ appearance: photo() }));
      expect(res.status).toBe(200);
      expect(JSON.parse(h.queries[0][1] as string)).toEqual(photo());
      expect(h.deleted).toHaveLength(0);
    });

    it.each([
      ['custom tanpa URL', { ...ok, wallpaper: 'custom' }],
      ['URL tanpa custom', { ...ok, wallpaperUrl: urlFor(OWNER) }],
      ['URL host lain', { ...photo(), wallpaperUrl: 'https://evil.example.com/a.jpg' }],
      ['URL javascript:', { ...photo(), wallpaperUrl: 'javascript:alert(1)' }],
      ['URL dengan query', { ...photo(), wallpaperUrl: urlFor(OWNER) + '?x=1' }],
      ['cloud name bukan milik aplikasi', { ...photo(), wallpaperUrl: urlFor(OWNER, 'abc123', 'orang-lain') }],
      ['folder pengguna lain', { ...photo(), wallpaperUrl: urlFor('u-ffffffffffffffff') }],
      ['dim tidak valid', { ...photo(), wallpaperDim: 'x' }],
      ['listView tidak valid', { ...ok, listView: 'grid' }],
      ['toolbarStyle tidak valid', { ...ok, toolbarStyle: 'ribbon' }],
    ])('ditolak (%s): 400 tanpa query dan tanpa penghapusan', async (_n, appearance) => {
      expect((await PUT(req({ appearance }))).status).toBe(400);
      expect(h.queries).toHaveLength(0); expect(h.deleted).toHaveLength(0);
    });

    it('listView valid disimpan; klien lama tanpa listView tetap diterima dengan default auto', async () => {
      const res = await PUT(req({ appearance: { ...ok, listView: 'card' } }));
      expect(res.status).toBe(200);
      expect(JSON.parse(h.queries[0][1] as string).listView).toBe('card');
      h.queries = [];
      expect((await PUT(req({ appearance: ok }))).status).toBe(200);
      expect(JSON.parse(h.queries[0][1] as string).listView).toBe('auto');
    });

    it('toolbarStyle valid disimpan; klien lama tanpa toolbarStyle diterima dengan default skin', async () => {
      expect((await PUT(req({ appearance: { ...ok, toolbarStyle: 'explorer' } }))).status).toBe(200);
      expect(JSON.parse(h.queries[0][1] as string).toolbarStyle).toBe('explorer');
      h.queries = [];
      expect((await PUT(req({ appearance: ok }))).status).toBe(200);
      expect(JSON.parse(h.queries[0][1] as string).toolbarStyle).toBe('skin');
    });

    it('mengganti foto: SETELAH update sukses, foto lama (dari DB, bukan body) dihapus dengan folder pemilik', async () => {
      h.previous = photo('lama01');
      const res = await PUT(req({ appearance: photo('baru01') }));
      expect(res.status).toBe(200);
      expect(h.deleted).toEqual([[urlFor(OWNER, 'lama01'), OWNER]]);
    });

    it('pindah dari custom ke latar lain: foto lama dihapus; tersimpan tanpa wallpaperUrl', async () => {
      h.previous = JSON.stringify(photo('lama01'));          // string mentah dari pooler
      await PUT(req({ appearance: ok }));
      expect(h.deleted).toEqual([[urlFor(OWNER, 'lama01'), OWNER]]);
      expect(JSON.parse(h.queries[0][1] as string).wallpaperUrl).toBeUndefined();
    });

    it('URL sama (hanya ubah dim/aksen): tidak ada penghapusan', async () => {
      h.previous = photo('sama01');
      await PUT(req({ appearance: { ...photo('sama01'), wallpaperDim: 'low', accent: 'rose' } }));
      expect(h.deleted).toHaveLength(0);
    });

    it('nilai lama bukan custom / kosong / rusak: tidak ada penghapusan', async () => {
      for (const prev of [null, undefined, ok, { ...ok, wallpaperUrl: urlFor(OWNER, 'nyasar') }, 'bukan json{']) {
        h.deleted = []; h.previous = prev === 'bukan json{' ? JSON.stringify(prev) : prev;
        if (prev === 'bukan json{') h.previous = '{rusak';
        await PUT(req({ appearance: photo('baru01') })).catch(() => {});
        expect(h.deleted, String(prev)).toHaveLength(0);
      }
    });

    it('URL lama milik folder pengguna lain di DB: tetap dipanggil dengan folder pemilik (helper yang menolak), tidak menggagalkan respons', async () => {
      h.previous = { ...photo(), wallpaperUrl: urlFor('u-ffffffffffffffff') };   // parseAppearance menerima bentuk generik
      const res = await PUT(req({ appearance: photo('baru01') }));
      expect(res.status).toBe(200);
      for (const call of h.deleted) expect(call[1]).toBe(OWNER);          // selalu dibatasi ke folder pengguna ini
    });

    it('penghapusan gagal: tetap 200 (hanya dilog)', async () => {
      h.previous = photo('lama01'); h.deleteFails = true;
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const res = await PUT(req({ appearance: photo('baru01') }));
      expect(res.status).toBe(200);
      expect(warn).toHaveBeenCalled();
    });

    it('update DB gagal (500) atau profil tidak ada (404): foto lama TIDAK dihapus', async () => {
      h.previous = photo('lama01'); h.count = 0;
      expect((await PUT(req({ appearance: photo('baru01') }))).status).toBe(404);
      h.dbError = true;
      expect((await PUT(req({ appearance: photo('baru01') }))).status).toBe(500);
      expect(h.deleted).toHaveLength(0);
    });

    it('gagal membaca nilai lama: tetap menyimpan (foto lama hanya tidak dibersihkan)', async () => {
      h.selectFails = true; vi.spyOn(console, 'warn').mockImplementation(() => {});
      expect((await PUT(req({ appearance: photo() }))).status).toBe(200);
      expect(h.deleted).toHaveLength(0);
    });
  });

  it('gagal-aman tanpa rahasia server: foto sendiri 500 jelas tanpa query; pengaturan non-custom tetap tersimpan tanpa penghapusan', async () => {
    const saved = process.env.JWT_SECRET;
    h.previous = photo('lama01');
    const body = photo('baru01');                                  // dihitung dengan rahasia
    delete process.env.JWT_SECRET;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = await PUT(req({ appearance: body }));
      expect(res.status).toBe(500);
      expect((await res.json()).error).toContain('Konfigurasi server');
      expect(h.queries).toHaveLength(0);
      expect((await PUT(req({ appearance: ok }))).status).toBe(200);
      expect(h.deleted).toHaveLength(0);                           // tanpa folder pemilik tidak ada yang dihapus
    } finally { process.env.JWT_SECRET = saved; }
  });
});
