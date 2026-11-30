import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({ session: { username: 'rifal', role: 'admin' } as unknown, uploads: [] as unknown[][], noSecret: false }));
vi.mock('@/lib/rbac', () => ({ requireSession: vi.fn(async () => h.session) }));
vi.mock('@/lib/cloudinary', () => ({
  cloudinaryConfigured: () => true,
  wallpaperFolderFor: (u: string) => { if (h.noSecret) throw new Error('rahasia hilang'); return `wallpaper/u-${u.length.toString(16).padStart(16, '0')}`; },
  uploadToCloudinary: vi.fn(async (...args: unknown[]) => { h.uploads.push(args); return 'https://res.cloudinary.com/democloud/image/upload/v1/x.jpg'; }),
}));
import { POST } from './route';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const req = (fields: Record<string, string | Blob>, headers: Record<string, string> = {}) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v, ...(v instanceof Blob ? ['a.jpg'] : []) as []);
  return { headers: new Headers(headers), formData: async () => form } as unknown as NextRequest;
};
const file = (b: Uint8Array = JPEG) => new Blob([b as BlobPart], { type: 'image/jpeg' });

describe('POST /api/upload: folder', () => {
  beforeEach(() => { h.session = { username: 'rifal', role: 'admin' }; h.uploads = []; h.noSecret = false; });

  it('tanpa folder: tetap ke "uploads" (perilaku lama)', async () => {
    const res = await POST(req({ file: file() }));
    expect(res.status).toBe(200);
    expect(h.uploads[0][2]).toBe('uploads');
  });
  it('folder=wallpaper: ke folder per pengguna dari sesi (bukan dari body)', async () => {
    const res = await POST(req({ file: file(), folder: 'wallpaper' }));
    expect(res.status).toBe(200);
    expect(h.uploads[0][2]).toBe('wallpaper/u-0000000000000005');
  });
  it('folder lain (products, ../, wallpaper/u-xxxx, uploads) ditolak 400 tanpa mengunggah', async () => {
    for (const f of ['products', '../x', 'wallpaper/u-ffffffffffffffff', 'uploads', 'Wallpaper']) {
      expect((await POST(req({ file: file(), folder: f }))).status, f).toBe(400);
    }
    expect(h.uploads).toHaveLength(0);
  });
  it('batas lama tetap berlaku untuk wallpaper: SVG/bukan raster 400, > 900 KB 413', async () => {
    expect((await POST(req({ file: new Blob(['<svg onload=alert(1)>'], { type: 'image/svg+xml' }), folder: 'wallpaper' }))).status).toBe(400);
    expect((await POST(req({ file: new Blob([new Uint8Array(900_001).fill(1)]), folder: 'wallpaper' }))).status).toBe(413);
    expect((await POST(req({ file: file(png), folder: 'wallpaper' }))).status).toBe(200);
  });
  it('tanpa sesi: respons sesi diteruskan, tidak mengunggah', async () => {
    h.session = Response.json({ error: 'Unauthorized' }, { status: 401 });
    expect((await POST(req({ file: file(), folder: 'wallpaper' }))).status).toBe(401);
    expect(h.uploads).toHaveLength(0);
  });
  it('gagal-aman: tanpa rahasia server, unggah wallpaper ditolak 500 (tidak jatuh ke folder lain); unggahan biasa tetap jalan', async () => {
    h.noSecret = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await POST(req({ file: file(), folder: 'wallpaper' }));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toContain('Konfigurasi server');
    expect(h.uploads).toHaveLength(0);
    expect((await POST(req({ file: file() }))).status).toBe(200);
  });
});
