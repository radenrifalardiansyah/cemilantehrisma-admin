import { describe, expect, it } from 'vitest';
import {
  DEFAULT_APPEARANCE, LAST_APPEARANCE_KEY, appearanceStorageKey, isValidWallpaperUrl, parseAppearance, parseStrictAppearance,
  readCachedAppearance, readLastAppearance,
} from '@/lib/appearance';
import { appearanceStyle } from '@/lib/appearance-style';
import { WALLPAPER_COMPRESS } from '@/lib/image-compress';

// Tambahan uji adversarial untuk foto sendiri (melengkapi appearance.test.ts): varian URL yang belum tercakup, jalur cache localStorage
// (cache rusak/jahat tidak boleh menjadi CSS), dan kecocokan batas kompres klien dengan batas /api/upload.
const OK = 'https://res.cloudinary.com/democloud/image/upload/v1/wallpaper/u-0a1b2c3d4e5f6a7b/abc123.jpg';

describe('URL foto sendiri: varian jahat tambahan', () => {
  it.each([
    ['newline di AKHIR (JS $ tidak boleh lolos)', OK + '\n'],
    ['carriage return di akhir', OK + '\r'],
    ['null byte', OK.replace('abc123', 'abc\u0000123')],
    ['%2e%2e (encoding titik)', OK.replace('abc123', '%2e%2e')],
    ['%2F di dalam id', OK.replace('abc123', 'a%2Fb')],
    ['double encoding %252e', OK.replace('abc123', '%252e')],
    ['folder pemilik huruf besar (hex harus huruf kecil)', OK.replace('u-0a1b2c3d4e5f6a7b', 'u-0A1B2C3D4E5F6A7B')],
    ['folder pemilik 9 hex', OK.replace('u-0a1b2c3d4e5f6a7b', 'u-0a1b2c3d4e5f6a7b8')],
    ['folder pemilik 7 hex', OK.replace('u-0a1b2c3d4e5f6a7b', 'u-0a1b2c3d4e5f6a7')],
    ['folder bersarang di bawah pemilik', OK.replace('abc123', 'sub/abc123')],
    ['slash ganda', OK.replace('/wallpaper/', '//wallpaper/')],
    ['versi 13 digit', OK.replace('/v1/', '/v1234567890123/')],
    ['versi tanpa digit', OK.replace('/v1/', '/v/')],
    ['ekstensi huruf besar', OK.replace('.jpg', '.JPG')],
    ['ekstensi ganda', OK.replace('.jpg', '.jpg.php')],
    ['ekstensi avif/svg/html', OK.replace('.jpg', '.html')],
    ['digit Unicode penuh-lebar pada versi', OK.replace('/v1/', '/v１/')],
    ['huruf Unicode pada id', OK.replace('abc123', 'abç123')],
    ['cloud name berisi titik', OK.replace('democloud', 'demo.cloud')],
    ['host huruf besar', OK.replace('res.cloudinary.com', 'RES.cloudinary.com')],
    ['spasi di awal', ' ' + OK],
    ['id kosong', OK.replace('abc123.jpg', '.jpg')],
    ['id 81 karakter', OK.replace('abc123', 'a'.repeat(81))],
  ])('menolak: %s', (_n, v) => { expect(isValidWallpaperUrl(v), _n).toBe(false); });

  it('batas id 80 karakter dan cloud name 64 karakter diterima (bukan terlalu ketat)', () => {
    expect(isValidWallpaperUrl(OK.replace('abc123', 'a'.repeat(80)))).toBe(true);
    expect(isValidWallpaperUrl(OK.replace('democloud', 'c'.repeat(64)))).toBe(true);
    expect(isValidWallpaperUrl(OK.replace('democloud', 'c'.repeat(65)))).toBe(false);
  });

  it('PUT ketat: URL di folder pengguna lain / cloud lain / tanpa wallpaper ditolak walau bentuknya sah', () => {
    const base = { accent: 'brand', wallpaper: 'custom', density: 'standard', textSize: 'standard', wallpaperDim: 'medium' };
    const opts = { cloudName: 'democloud', folder: 'u-0a1b2c3d4e5f6a7b' };
    expect(parseStrictAppearance({ ...base, wallpaperUrl: OK }, opts)).not.toBeNull();
    expect(parseStrictAppearance({ ...base, wallpaperUrl: OK.replace('u-0a1b2c3d4e5f6a7b', 'u-0a1b2c3d4e5f6a7c') }, opts)).toBeNull();
    expect(parseStrictAppearance({ ...base, wallpaperUrl: OK.replace('democloud', 'lain') }, opts)).toBeNull();
    expect(parseStrictAppearance({ ...base, wallpaperUrl: OK.replace('wallpaper/u-0a1b2c3d4e5f6a7b', 'uploads') }, opts)).toBeNull();
    // Tanpa opts (cloud name server tidak terkonfigurasi di sisi pemanggil) validasi pemilik tidak boleh diam-diam dilonggarkan oleh route:
    // route selalu mengisi folder + cloudName (diuji di route.test.ts); di sini hanya memastikan nilai opts menyempitkan, bukan meluaskan.
    expect(parseStrictAppearance({ ...base, wallpaperUrl: OK }, { cloudName: '' })).toBeNull();
  });
});

describe('cache localStorage tidak boleh menjadi CSS liar', () => {
  const storage = (map: Record<string, string>) => ({ getItem: (k: string) => map[k] ?? null, setItem: () => {} });
  const evil = 'https://res.cloudinary.com/c/image/upload/wallpaper/u-0000000000000000/a.jpg") , url("https://evil.example/x';
  const poisoned = (url: unknown) => JSON.stringify({ accent: 'brand', wallpaper: 'custom', density: 'standard', textSize: 'standard', wallpaperDim: 'high', wallpaperUrl: url });

  it.each([
    ['kutip keluar', evil], ['javascript:', 'javascript:alert(1)'], ['host lain', 'https://evil.example/a.jpg'],
    ['bukan string', { toString: 'x' }], ['query', OK + '?a=1'], ['panjang', OK.replace('abc123', 'a'.repeat(400))],
  ])('cache "last" dan cache per pengguna dengan URL %s: dibuang, kembali ke latar bawaan, tanpa url() di CSS', (_n, url) => {
    const s = storage({ [LAST_APPEARANCE_KEY]: poisoned(url), [appearanceStorageKey('rifal')]: poisoned(url) });
    for (const a of [readLastAppearance(s), readCachedAppearance('rifal', s)]) {
      expect(a).not.toBeNull();
      expect(a!.wallpaper).toBe(DEFAULT_APPEARANCE.wallpaper);
      expect(a!.wallpaperUrl).toBeUndefined();
      expect(JSON.stringify(appearanceStyle(a!))).not.toContain('evil');
      expect(appearanceStyle(a!)['--dsk-wallpaper']).toBeUndefined();
    }
  });

  it('cache valid menghasilkan url("...") berkutip utuh tanpa karakter pemecah kutip', () => {
    const a = parseAppearance(poisoned(OK));
    const css = appearanceStyle(a)['--dsk-wallpaper'];
    expect(css).toContain(`url("${OK}")`);
    expect((css.match(/url\(/g) ?? []).length).toBe(1);
  });
});

describe('batas kompres klien vs batas /api/upload', () => {
  it('maxBytes kompres + margin multipart tetap di bawah batas keras 900.000 byte server', () => {
    const SERVER_MAX_BYTES = 900_000;   // sama dengan MAX_BYTES di src/app/api/upload/route.ts
    expect(WALLPAPER_COMPRESS.maxBytes).toBeLessThanOrEqual(SERVER_MAX_BYTES - 20_000);
  });
});
