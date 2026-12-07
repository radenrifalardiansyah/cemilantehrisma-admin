import { describe, expect, it } from 'vitest';
import {
  ACCENTS, DEFAULT_APPEARANCE, DIM_ALPHA, MAX_WALLPAPER_URL, WALLPAPER_DIMS, WALLPAPER_DIM_LABELS, WALLPAPER_IDS, WALLPAPER_LABELS, isSavableAppearance, isValidWallpaperUrl, normalizeAppearance, parseWallpaperUrl, LAST_APPEARANCE_KEY, appearanceStorageKey, parseAppearance, parseStrictAppearance, readCachedAppearance,
  readLastAppearance, resolveAppearance, sameAppearance, writeCachedAppearance, type Appearance,
} from './appearance';

const fakeStorage = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m };
};
const full: Appearance = { accent: 'blue', wallpaper: 'waves', density: 'compact', textSize: 'large', wallpaperDim: 'medium', windowSize: 'medium', listView: 'auto', toolbarStyle: 'skin' };

describe('parseAppearance', () => {
  it('nilai valid dipertahankan', () => expect(parseAppearance(full)).toEqual(full));
  it('data rusak / bukan objek -> default', () => {
    for (const v of [null, undefined, 1, 'x', [], '{', true]) expect(parseAppearance(v)).toEqual(DEFAULT_APPEARANCE);
  });
  it('partial di-merge dengan default; field tak dikenal diabaikan; id tak valid -> default field itu', () => {
    expect(parseAppearance({ accent: 'rose', foo: 1 })).toEqual({ ...DEFAULT_APPEARANCE, accent: 'rose' });
    expect(parseAppearance({ accent: 'neon', wallpaper: 'waves', density: 5, textSize: null })).toEqual({ ...DEFAULT_APPEARANCE, wallpaper: 'waves' });
  });
  it('string JSON diterima', () => expect(parseAppearance(JSON.stringify(full))).toEqual(full));
});

describe('parseStrictAppearance', () => {
  it('objek lengkap valid diterima', () => expect(parseStrictAppearance(full)).toEqual(full));
  it('menolak partial, field asing, id tak dikenal, non-objek', () => {
    expect(parseStrictAppearance({ accent: 'blue' })).toBeNull();
    expect(parseStrictAppearance({ ...full, extra: 1 })).toBeNull();
    expect(parseStrictAppearance({ ...full, accent: 'neon' })).toBeNull();
    expect(parseStrictAppearance({ ...full, density: 'huge' })).toBeNull();
    for (const v of [null, undefined, 'x', [], 1]) expect(parseStrictAppearance(v)).toBeNull();
  });
  it('setiap accent dikenal diterima', () => { for (const a of ACCENTS) expect(parseStrictAppearance({ ...full, accent: a })).not.toBeNull(); });
});

describe('cache dan resolusi', () => {
  it('tulis per username juga mengisi "last"; baca; rusak diabaikan', () => {
    const s = fakeStorage();
    expect(readCachedAppearance('a', s)).toBeNull();
    writeCachedAppearance('a', full, s);
    expect(readCachedAppearance('a', s)).toEqual(full);
    expect(readCachedAppearance('b', s)).toBeNull();
    expect(readLastAppearance(s)).toEqual(full);
    s.m.set(appearanceStorageKey('a'), '{rusak');
    expect(readCachedAppearance('a', s)).toEqual(DEFAULT_APPEARANCE);   // parse aman: default, bukan crash
    s.m.set(LAST_APPEARANCE_KEY, '');
    expect(readLastAppearance(s)).toBeNull();
  });
  it('storage yang melempar tidak merusak', () => {
    const bad = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
    expect(readCachedAppearance('a', bad)).toBeNull();
    expect(() => writeCachedAppearance('a', full, bad)).not.toThrow();
    expect(readLastAppearance(null)).toBeNull();
  });
  it('server (objek) menang, lalu cache, lalu default', () => {
    expect(resolveAppearance(full, { ...full, accent: 'rose' })).toEqual(full);
    expect(resolveAppearance(null, { ...full, accent: 'rose' })).toEqual({ ...full, accent: 'rose' });
    expect(resolveAppearance(null, null)).toEqual(DEFAULT_APPEARANCE);
  });
  it('sameAppearance', () => {
    expect(sameAppearance(full, { ...full })).toBe(true);
    expect(sameAppearance(full, { ...full, textSize: 'small' })).toBe(false);
  });
});

// ───────────── Foto sendiri (wallpaper 'custom') ─────────────
const URL_OK = 'https://res.cloudinary.com/democloud/image/upload/v1700000000/wallpaper/u-0a1b2c3d4e5f6a7b/abcdefghij0123456789.jpg';
const custom: Appearance = { ...full, wallpaper: 'custom', wallpaperUrl: URL_OK };

describe('kontrak foto sendiri', () => {
  it("'custom' ada di WALLPAPER_IDS dan berlabel 'Foto sendiri'; dim punya label dan alpha naik (0.15/0.35/0.55)", () => {
    expect(WALLPAPER_IDS).toContain('custom');
    expect(WALLPAPER_LABELS.custom).toBe('Foto sendiri');
    expect(WALLPAPER_DIMS).toEqual(['low', 'medium', 'high']);
    expect(WALLPAPER_DIM_LABELS).toEqual({ low: 'Rendah', medium: 'Sedang', high: 'Tinggi' });
    expect(DIM_ALPHA).toEqual({ low: 0.15, medium: 0.35, high: 0.55 });
    expect(DEFAULT_APPEARANCE.wallpaperDim).toBe('medium');
    expect(DEFAULT_APPEARANCE.wallpaperUrl).toBeUndefined();
  });
});

describe('isValidWallpaperUrl / parseWallpaperUrl', () => {
  it('menerima bentuk hasil unggahan (dengan/tanpa versi, semua ekstensi raster)', () => {
    expect(isValidWallpaperUrl(URL_OK)).toBe(true);
    expect(isValidWallpaperUrl('https://res.cloudinary.com/democloud/image/upload/wallpaper/u-0a1b2c3d4e5f6a7b/abc_DEF-1.webp')).toBe(true);
    for (const ext of ['jpg', 'jpeg', 'png', 'webp', 'gif']) expect(isValidWallpaperUrl(`https://res.cloudinary.com/c/image/upload/v1/wallpaper/u-0000000000000000/x.${ext}`)).toBe(true);
    expect(parseWallpaperUrl(URL_OK)).toEqual({ cloudName: 'democloud', folder: 'u-0a1b2c3d4e5f6a7b', publicId: 'wallpaper/u-0a1b2c3d4e5f6a7b/abcdefghij0123456789' });
  });
  it.each([
    ['javascript:', 'javascript:alert(1)'], ['data:', 'data:image/png;base64,AAAA'], ['blob:', 'blob:https://x/1'], ['http', URL_OK.replace('https', 'http')],
    ['host lain', URL_OK.replace('res.cloudinary.com', 'evil.example.com')], ['subdomain palsu', URL_OK.replace('res.cloudinary.com', 'res.cloudinary.com.evil.com')],
    ['userinfo', URL_OK.replace('https://', 'https://user:pw@')], ['port', URL_OK.replace('.com/', '.com:8443/')],
    ['query', URL_OK + '?x=1'], ['fragment', URL_OK + '#a'], ['kutip ganda', URL_OK.replace('abc', 'a"b')], ['kutip tunggal', URL_OK.replace('abc', "a'b")],
    ['kurung', URL_OK.replace('abc', 'a)b')], ['backslash', URL_OK.replace('abc', 'a\\b')], ['spasi', URL_OK.replace('abc', 'a b')], ['newline', URL_OK.replace('abc', 'a\nb')],
    ['titik-titik path', URL_OK.replace('wallpaper/', '../wallpaper/')], ['folder lain (uploads)', URL_OK.replace('wallpaper/u-0a1b2c3d4e5f6a7b', 'uploads')],
    ['folder tanpa pemilik', URL_OK.replace('/u-0a1b2c3d4e5f6a7b', '')], ['pemilik bukan hex', URL_OK.replace('u-0a1b2c3d4e5f6a7b', 'u-zzzzzzzzzzzzzzzz')],
    ['bukan image/upload', URL_OK.replace('/image/upload/', '/raw/upload/')], ['transformasi di path', URL_OK.replace('/upload/', '/upload/w_100/')],
    ['ekstensi svg', URL_OK.replace('.jpg', '.svg')], ['tanpa ekstensi', URL_OK.replace('.jpg', '')],
    ['terlalu panjang', `https://res.cloudinary.com/c/image/upload/wallpaper/u-0000000000000000/${'a'.repeat(MAX_WALLPAPER_URL)}.jpg`],
    ['kosong', ''], ['bukan string', 5], ['null', null], ['objek', {}],
  ])('menolak %s', (_n, v) => { expect(isValidWallpaperUrl(v)).toBe(false); });
  it('cloudName server dicocokkan persis (huruf besar/kecil) dan folder pemilik', () => {
    expect(isValidWallpaperUrl(URL_OK, { cloudName: 'democloud' })).toBe(true);
    expect(isValidWallpaperUrl(URL_OK, { cloudName: 'orang-lain' })).toBe(false);
    expect(isValidWallpaperUrl(URL_OK, { cloudName: 'DemoCloud' })).toBe(false);
    expect(isValidWallpaperUrl(URL_OK, { cloudName: '' })).toBe(false);          // server tanpa konfigurasi: tidak ada yang lolos
    expect(isValidWallpaperUrl(URL_OK, { cloudName: 'democloud', folder: 'u-0a1b2c3d4e5f6a7b' })).toBe(true);
    expect(isValidWallpaperUrl(URL_OK, { cloudName: 'democloud', folder: 'u-ffffffffffffffff' })).toBe(false);
  });
});

describe('parseAppearance dengan foto sendiri', () => {
  it('data lama (4 field) tetap valid dengan wallpaperDim default', () => {
    expect(parseAppearance({ accent: 'blue', wallpaper: 'waves', density: 'compact', textSize: 'large' })).toEqual(full);
    expect(parseAppearance({ accent: 'blue', wallpaper: 'waves', density: 'compact', textSize: 'large' }).wallpaperDim).toBe('medium');
  });
  it('custom dengan URL valid dipertahankan beserta dim', () => {
    expect(parseAppearance({ ...custom, wallpaperDim: 'high' })).toEqual({ ...custom, wallpaperDim: 'high' });
    expect(parseAppearance(JSON.stringify(custom))).toEqual(custom);
  });
  it('wallpaperDim rusak -> default; wallpaperUrl jahat -> dibuang dan custom kembali ke latar bawaan', () => {
    expect(parseAppearance({ ...custom, wallpaperDim: 'gelap' }).wallpaperDim).toBe('medium');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'http://res.cloudinary.com/c/image/upload/wallpaper/u-0000000000000000/a.jpg', URL_OK + '?x', 5, null]) {
      const r = parseAppearance({ ...custom, wallpaperUrl: bad });
      expect(r.wallpaper).toBe(DEFAULT_APPEARANCE.wallpaper);
      expect(r.wallpaperUrl).toBeUndefined();
    }
    expect(parseAppearance({ ...custom, wallpaperUrl: undefined }).wallpaper).toBe('gradient');
  });
  it('wallpaperUrl pada wallpaper non-custom dibuang', () => {
    const r = parseAppearance({ ...full, wallpaperUrl: URL_OK });
    expect(r).toEqual(full); expect('wallpaperUrl' in r).toBe(false);
  });
});

describe('parseStrictAppearance dengan foto sendiri', () => {
  const opts = { cloudName: 'democloud', folder: 'u-0a1b2c3d4e5f6a7b' };
  it('custom + URL valid diterima; dim opsional (default medium)', () => {
    const { wallpaperDim: _d, ...noDim } = custom; void _d;
    expect(parseStrictAppearance(noDim, opts)).toEqual(custom);
    expect(parseStrictAppearance({ ...custom, wallpaperDim: 'low' }, opts)).toEqual({ ...custom, wallpaperDim: 'low' });
  });
  it('empat field lama tanpa wallpaperDim tetap diterima (default medium)', () => {
    expect(parseStrictAppearance({ accent: 'blue', wallpaper: 'waves', density: 'compact', textSize: 'large' })).toEqual(full);
  });
  it('custom tanpa URL / URL buruk / URL milik cloud atau pengguna lain ditolak', () => {
    const { wallpaperUrl: _u, ...noUrl } = custom; void _u;
    expect(parseStrictAppearance(noUrl, opts)).toBeNull();
    expect(parseStrictAppearance({ ...custom, wallpaperUrl: 'javascript:alert(1)' }, opts)).toBeNull();
    expect(parseStrictAppearance({ ...custom, wallpaperUrl: URL_OK + '?x=1' }, opts)).toBeNull();
    expect(parseStrictAppearance(custom, { ...opts, cloudName: 'lain' })).toBeNull();
    expect(parseStrictAppearance(custom, { ...opts, folder: 'u-ffffffffffffffff' })).toBeNull();
  });
  it('URL tanpa custom ditolak (juga undefined eksplisit); dim tak valid ditolak; kunci asing ditolak', () => {
    expect(parseStrictAppearance({ ...full, wallpaperUrl: URL_OK }, opts)).toBeNull();
    expect(parseStrictAppearance({ ...full, wallpaperUrl: undefined }, opts)).toBeNull();
    expect(parseStrictAppearance({ ...custom, wallpaperDim: 'x' }, opts)).toBeNull();
    expect(parseStrictAppearance({ ...custom, extra: 1 }, opts)).toBeNull();
  });
  it('sameAppearance mencakup field baru', () => {
    expect(sameAppearance(custom, { ...custom })).toBe(true);
    expect(sameAppearance(custom, { ...custom, wallpaperDim: 'high' })).toBe(false);
    expect(sameAppearance(custom, { ...custom, wallpaperUrl: URL_OK.replace('abcdefghij', 'zzzzzzzzzz') })).toBe(false);
    expect(sameAppearance(full, custom)).toBe(false);
  });
});

describe('normalizeAppearance / isSavableAppearance', () => {
  it('membuang URL pada non-custom; custom tanpa URL valid -> bawaan; custom valid utuh', () => {
    expect(normalizeAppearance({ ...full, wallpaperUrl: URL_OK })).toEqual(full);
    expect(normalizeAppearance({ ...full, wallpaper: 'custom' }).wallpaper).toBe('gradient');
    expect(normalizeAppearance(custom)).toEqual(custom);
  });
  it('isSavableAppearance', () => {
    expect(isSavableAppearance(full)).toBe(true);
    expect(isSavableAppearance(custom)).toBe(true);
    expect(isSavableAppearance({ ...full, wallpaper: 'custom' })).toBe(false);
  });
  it('cache menyimpan wallpaperUrl (untuk boot tanpa kilatan) dan membacanya kembali', () => {
    const s = fakeStorage();
    writeCachedAppearance('a', custom, s);
    expect(readCachedAppearance('a', s)).toEqual(custom);
    expect(readLastAppearance(s)).toEqual(custom);
  });
});

describe('listView (tampilan daftar global)', () => {
  const old = { accent: 'blue', wallpaper: 'waves', density: 'compact', textSize: 'large' };
  it('default auto; data lama tanpa field tetap valid', () => {
    expect(DEFAULT_APPEARANCE.listView).toBe('auto');
    expect(parseAppearance(old).listView).toBe('auto');
    expect(parseStrictAppearance(old)?.listView).toBe('auto');
  });
  it('nilai valid dipertahankan; tak valid -> default (parse) / ditolak (strict)', () => {
    for (const v of ['auto', 'table', 'card']) {
      expect(parseAppearance({ ...old, listView: v }).listView).toBe(v);
      expect(parseStrictAppearance({ ...old, listView: v })?.listView).toBe(v);
    }
    expect(parseAppearance({ ...old, listView: 'grid' }).listView).toBe('auto');
    for (const bad of ['grid', '', 1, null]) expect(parseStrictAppearance({ ...old, listView: bad })).toBeNull();
  });
  it('sameAppearance membedakan listView', () => {
    expect(sameAppearance(full, { ...full, listView: 'card' })).toBe(false);
  });
});

describe('toolbarStyle (gaya toolbar jendela)', () => {
  const old = { accent: 'blue', wallpaper: 'waves', density: 'compact', textSize: 'large' };
  it('default skin; data lama valid; nilai tak valid -> default (parse) atau ditolak (strict)', () => {
    expect(DEFAULT_APPEARANCE.toolbarStyle).toBe('skin');
    expect(parseAppearance(old).toolbarStyle).toBe('skin');
    expect(parseStrictAppearance(old)?.toolbarStyle).toBe('skin');
    for (const v of ['skin', 'finder', 'explorer', 'klasik'] as const) {
      expect(parseAppearance({ ...old, toolbarStyle: v }).toolbarStyle).toBe(v);
      expect(parseStrictAppearance({ ...old, toolbarStyle: v })?.toolbarStyle).toBe(v);
    }
    expect(parseAppearance({ ...old, toolbarStyle: 'ribbon' }).toolbarStyle).toBe('skin');
    expect(parseStrictAppearance({ ...old, toolbarStyle: 'ribbon' })).toBeNull();
  });
});
