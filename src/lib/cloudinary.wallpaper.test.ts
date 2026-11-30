import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let mod: typeof import('./cloudinary');
beforeEach(async () => {
  vi.resetModules();
  process.env.CLOUDINARY_CLOUD_NAME = 'democloud'; process.env.CLOUDINARY_API_KEY = 'key'; process.env.CLOUDINARY_API_SECRET = 'secret'; process.env.JWT_SECRET = 'jwt-test-secret';
  mod = await import('./cloudinary');
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.CLOUDINARY_CLOUD_NAME; delete process.env.CLOUDINARY_API_KEY; delete process.env.CLOUDINARY_API_SECRET; delete process.env.JWT_SECRET; });

const urlFor = (owner: string, id = 'abc123', cloud = 'democloud') => `https://res.cloudinary.com/${cloud}/image/upload/v1/wallpaper/${owner}/${id}.jpg`;

describe('folder wallpaper per pengguna', () => {
  it('wallpaperFolderFor = wallpaper/u-<16 hex> stabil per pengguna dan berbeda antar pengguna', () => {
    expect(mod.wallpaperFolderFor('rifal')).toMatch(/^wallpaper\/u-[0-9a-f]{16}$/);
    expect(mod.wallpaperFolderFor('rifal')).toBe(mod.wallpaperFolderFor('rifal'));
    expect(mod.wallpaperFolderFor('rifal')).not.toBe(mod.wallpaperFolderFor('budi'));
    expect(mod.cloudinaryCloudName()).toBe('democloud');
  });
});

describe('derivasi folder pemilik (HMAC berahasia)', () => {
  it('u-<16 hex> = HMAC-SHA256(JWT_SECRET, "wallpaper-folder:"+username) dipotong 16 hex', async () => {
    const { createHmac } = await import('crypto');
    expect(mod.wallpaperOwnerSegment('rifal')).toBe('u-' + createHmac('sha256', 'jwt-test-secret').update('wallpaper-folder:rifal').digest('hex').slice(0, 16));
    expect(mod.wallpaperOwnerSegment('rifal')).toMatch(/^u-[0-9a-f]{16}$/);
  });
  it('bergantung pada rahasia server: rahasia lain -> folder lain; tidak sama dengan sha1 tanpa rahasia lama', async () => {
    const a = mod.wallpaperOwnerSegment('rifal');
    process.env.JWT_SECRET = 'rahasia-lain';
    expect(mod.wallpaperOwnerSegment('rifal')).not.toBe(a);
    const { createHash } = await import('crypto');
    expect(a.slice(2, 10)).not.toBe(createHash('sha1').update('wallpaper:rifal').digest('hex').slice(0, 8));
  });
  it('gagal-aman: tanpa JWT_SECRET melempar galat jelas (tidak jatuh ke hash tanpa rahasia); rahasia tidak muncul di pesan', () => {
    delete process.env.JWT_SECRET;
    expect(() => mod.wallpaperOwnerSegment('rifal')).toThrow(mod.WALLPAPER_SECRET_ERROR);
    expect(() => mod.wallpaperFolderFor('rifal')).toThrow();
    process.env.JWT_SECRET = '';
    expect(() => mod.wallpaperOwnerSegment('rifal')).toThrow();
  });
});

describe('deleteWallpaperFromCloudinary', () => {
  it('menghapus public_id folder wallpaper milik pemilik lewat destroy bertanda tangan', async () => {
    const f = vi.fn(async () => ({ ok: true, status: 200 })); vi.stubGlobal('fetch', f);
    const owner = mod.wallpaperOwnerSegment('rifal');
    await mod.deleteWallpaperFromCloudinary(urlFor(owner, 'lama01'), owner);
    expect(f).toHaveBeenCalledTimes(1);
    const [endpoint, init] = f.mock.calls[0] as unknown as [string, { method: string; body: FormData }];
    expect(endpoint).toBe('https://api.cloudinary.com/v1_1/democloud/image/destroy');
    expect(init.body.get('public_id')).toBe(`wallpaper/${owner}/lama01`);
    expect(init.body.get('signature')).toMatch(/^[0-9a-f]{40}$/);
    expect(init.body.get('api_key')).toBe('key');
  });

  it.each([
    ['folder pengguna lain', (o: string) => urlFor('u-ffffffffffffffff') + o.slice(0, 0)],
    ['cloud lain', (o: string) => urlFor(o, 'a', 'orang-lain')],
    ['folder foto profil/produk (uploads)', () => 'https://res.cloudinary.com/democloud/image/upload/v1/uploads/abc123.jpg'],
    ['folder products', () => 'https://res.cloudinary.com/democloud/image/upload/v1/products/abc123.jpg'],
    ['host lain', (o: string) => urlFor(o).replace('res.cloudinary.com', 'evil.example.com')],
    ['traversal', (o: string) => urlFor(o).replace('abc123', '..')],
  ])('menolak (melempar, tanpa request): %s', async (_n, make) => {
    const f = vi.fn(); vi.stubGlobal('fetch', f);
    const owner = mod.wallpaperOwnerSegment('rifal');
    await expect(mod.deleteWallpaperFromCloudinary(make(owner), owner)).rejects.toThrow();
    expect(f).not.toHaveBeenCalled();
  });

  it('respons non-OK melempar (pemanggil yang menelan)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500 })));
    const owner = mod.wallpaperOwnerSegment('rifal');
    await expect(mod.deleteWallpaperFromCloudinary(urlFor(owner), owner)).rejects.toThrow();
  });
});
