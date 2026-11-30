import { describe, expect, it } from 'vitest';
import { ACCENTS, ACCENT_META, DEFAULT_APPEARANCE, WALLPAPER_IDS } from './appearance';
import { accentVars, appearanceStyle } from './appearance-style';
import { wallpaperBackground } from './wallpapers';

describe('appearanceStyle', () => {
  it('default (brand + gradient) tidak menimpa apa pun: tampilan sama dengan sekarang', () => {
    expect(appearanceStyle(DEFAULT_APPEARANCE)).toEqual({});
  });
  it('aksen non-brand menimpa seluruh variabel aksen turunan', () => {
    const v = appearanceStyle({ ...DEFAULT_APPEARANCE, accent: 'blue' });
    for (const k of ['--accent', '--accent-dark', '--accent-light', '--accent-bg', '--accent-border', '--accent-grad', '--accent-grad-hover']) expect(v[k], k).toBeTruthy();
    expect(v['--accent']).toBe(ACCENT_META.blue.swatch);
    expect(v['--dsk-wallpaper']).toBeUndefined();
  });
  it('latar non-gradient memasang --dsk-wallpaper dari wallpaperBackground', () => {
    const v = appearanceStyle({ ...DEFAULT_APPEARANCE, wallpaper: 'waves' });
    expect(v['--dsk-wallpaper']).toBe(wallpaperBackground('waves', ACCENT_META.brand.swatch));
  });
  it('tiap aksen: teks putih terbaca di atas aksen (kontras >= 4.5)', () => {
    const lum = (hex: string) => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    for (const a of ACCENTS.filter(x => x !== 'brand')) {   // brand = warna bawaan sekarang (tidak di-override)
      const vars = accentVars(ACCENT_META[a].swatch);
      expect(1.05 / (lum(vars['--accent']) + 0.05), a).toBeGreaterThanOrEqual(4.5);
    }
  });
  const lum = (hex: string) => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  it('tombol primer: teks putih terbaca di ujung terang gradien --accent-grad (komentar sumber menjanjikan >= 4.5 untuk "aksen/gradiennya")', () => {
    for (const a of ACCENTS.filter(x => x !== 'brand')) {
      const first = /linear-gradient\(135deg, (#[0-9a-f]{6}),/.exec(accentVars(ACCENT_META[a].swatch)['--accent-grad'])![1];
      expect(contrast('#ffffff', first), a).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('opsi terpilih di dialog: teks --accent di atas --accent-bg terbaca (>= 4.5)', () => {
    for (const a of ACCENTS.filter(x => x !== 'brand')) {
      const v = accentVars(ACCENT_META[a].swatch);
      expect(contrast(v['--accent'], v['--accent-bg']), a).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('WALLPAPER_IDS sama dengan yang dihasilkan wallpapers.ts: tiap id punya latar tak kosong', () => {
    for (const id of WALLPAPER_IDS) expect(typeof wallpaperBackground(id, '#D4691E') === 'string' && wallpaperBackground(id).length > 0, id).toBe(true);
  });
});

describe('foto sendiri (custom)', () => {
  const URL_OK = 'https://res.cloudinary.com/democloud/image/upload/v1/wallpaper/u-0a1b2c3d4e5f6a7b/abc123.jpg';
  const custom = { ...DEFAULT_APPEARANCE, wallpaper: 'custom' as const, wallpaperUrl: URL_OK };
  it('memasang --dsk-wallpaper: peredam kiri/bawah + lapisan dim + url("...") cover no-repeat + warna fallback gelap', () => {
    const w = appearanceStyle(custom)['--dsk-wallpaper'];
    expect(w).toContain(`url("${URL_OK}") center / cover no-repeat`);
    expect(w).toMatch(/^linear-gradient\(to right, rgba\(13,7,4,\.55\)/);        // peredam kiri (ikon meja)
    expect(w).toMatch(/linear-gradient\(to top, rgba\(0,0,0,\.4\)/);               // peredam bawah (taskbar/dock)
    expect(w).toMatch(/, #1a0d06$/);                                                // fallback gelap, bukan putih
    expect(w!.indexOf('rgba(0,0,0,0.35)')).toBeGreaterThan(-1);                     // dim bawaan 'medium'
    expect(w!.indexOf('rgba(0,0,0,0.35)')).toBeLessThan(w!.indexOf('url('));        // lapisan dim DI ATAS foto
  });
  it('dim mengikuti wallpaperDim: low/medium/high = 0.15/0.35/0.55 dan makin gelap', () => {
    const alpha = (dim: 'low' | 'medium' | 'high') => Number(/linear-gradient\(rgba\(0,0,0,([\d.]+)\)/.exec(appearanceStyle({ ...custom, wallpaperDim: dim })['--dsk-wallpaper'])![1]);
    expect([alpha('low'), alpha('medium'), alpha('high')]).toEqual([0.15, 0.35, 0.55]);
  });
  it('berlaku sama untuk kedua skin (variabel inline; CSS skin memakai var(--dsk-wallpaper))', () => {
    expect(appearanceStyle(custom)['--dsk-wallpaper']).toBeTruthy();
  });
  it('URL tidak valid/kosong/jahat: tidak menimpa latar (tidak pernah layar kosong), tidak ada url() liar', () => {
    for (const bad of [undefined, 'javascript:alert(1)', 'https://evil.example.com/a.jpg', 'https://res.cloudinary.com/c/image/upload/wallpaper/u-0000000000000000/a.jpg") ,url("https://evil', URL_OK + '?x=1']) {
      const v = appearanceStyle({ ...custom, wallpaperUrl: bad });
      expect(v['--dsk-wallpaper'], String(bad)).toBeUndefined();
    }
  });
  it('wallpaperBackground("custom"): url jahat menghasilkan gradasi bawaan, bukan url()', () => {
    const bad = wallpaperBackground('custom', undefined, { url: 'x") ,url("https://evil' });
    expect(bad).not.toContain('evil'); expect(bad).toContain('radial-gradient');
    expect(wallpaperBackground('custom')).not.toContain('url(');
  });
  it('non-custom dengan wallpaperUrl nyasar: URL tidak ikut dipasang', () => {
    expect(appearanceStyle({ ...DEFAULT_APPEARANCE, wallpaper: 'waves', wallpaperUrl: URL_OK })['--dsk-wallpaper']).not.toContain('cloudinary');
  });
});
