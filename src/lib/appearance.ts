// Kontrak pengaturan tampilan (mode Desktop Windows/Mac). Ditulis lebih dulu agar beberapa agent bisa bekerja paralel.
// Pemilik berkas ini: Rheval (boleh melengkapi: parse, cache localStorage, merge). Jangan ubah nama/nilai id tanpa
// menyelaraskan src/lib/wallpapers.ts dan AppearanceDialog.tsx.

export const ACCENTS = ['brand', 'blue', 'teal', 'green', 'graphite', 'purple', 'rose'] as const;
export type AccentId = (typeof ACCENTS)[number];

export const WALLPAPER_IDS = ['gradient', 'waves', 'network', 'geometric', 'nature', 'city', 'architecture', 'office', 'team', 'custom'] as const;
export type WallpaperId = (typeof WALLPAPER_IDS)[number];

// ── FOTO SENDIRI (wallpaper 'custom') — KONTRAK untuk AppearanceDialog (Sindy) dan penerap (Rheval) ──
// - wallpaper === 'custom' WAJIB punya `wallpaperUrl` valid (lihat isValidWallpaperUrl); wallpaper lain TIDAK boleh punya wallpaperUrl
//   (parseAppearance membuangnya, PUT menolaknya). normalizeAppearance() menerapkan aturan itu: dialog sebaiknya menyimpan URL yang baru diunggah di
//   state lokalnya sendiri dan mengirim onChange({ wallpaper: 'custom', wallpaperUrl }) hanya saat URL sudah ada (mis. setelah onUploadWallpaper berhasil).
//   Berpindah ke wallpaper lain lewat onChange({ wallpaper }) otomatis membuang wallpaperUrl dari draft (hook useAppearance menormalkan).
// - wallpaperDim ('low' | 'medium' | 'high') = kegelapan lapisan di atas foto (DIM_ALPHA). Selalu ada setelah parse (default 'medium'); hanya berefek pada 'custom'.
// - Thumbnail/pratinjau: wallpaperBackground('custom', accent, { url: value.wallpaperUrl, dim: value.wallpaperDim }) dari src/lib/wallpapers.ts.
// - Unggah: prop AppShell `onUploadWallpaper(blob) => Promise<string>` (POST /api/upload dengan folder 'wallpaper'), mengembalikan URL yang sudah valid.
export const WALLPAPER_DIMS = ['low', 'medium', 'high'] as const;
export type WallpaperDim = (typeof WALLPAPER_DIMS)[number];
export const WALLPAPER_DIM_LABELS: Record<WallpaperDim, string> = { low: 'Rendah', medium: 'Sedang', high: 'Tinggi' };
/** Opasitas lapisan hitam di atas foto. */
export const DIM_ALPHA: Record<WallpaperDim, number> = { low: 0.15, medium: 0.35, high: 0.55 };

export const DENSITIES = ['compact', 'standard', 'relaxed'] as const;
export type DensityId = (typeof DENSITIES)[number];

export const TEXT_SIZES = ['small', 'standard', 'large'] as const;
export type TextSizeId = (typeof TEXT_SIZES)[number];

export const WINDOW_SIZES = ['small', 'medium', 'full'] as const;
export type WindowSizeId = (typeof WINDOW_SIZES)[number];
export const WINDOW_SIZE_LABELS: Record<WindowSizeId, string> = { small: 'Kecil', medium: 'Sedang', full: 'Penuh' };

export const LIST_VIEWS = ['auto', 'table', 'card'] as const;
export type ListViewId = (typeof LIST_VIEWS)[number];
export const LIST_VIEW_LABELS: Record<ListViewId, string> = { auto: 'Otomatis', table: 'Tabel', card: 'Kartu' };

// Gaya bingkai jendela: skin = Finder di Mac / Explorer di Windows (dengan sidebar menu); klasik = bingkai lama tanpa sidebar.
export const TOOLBAR_STYLES = ['skin', 'finder', 'explorer', 'klasik'] as const;
export type ToolbarStyleId = (typeof TOOLBAR_STYLES)[number];
export const TOOLBAR_STYLE_LABELS: Record<ToolbarStyleId, string> = { skin: 'Ikuti skin', finder: 'Finder', explorer: 'Explorer', klasik: 'Klasik' };

export interface Appearance {
  accent: AccentId;
  wallpaper: WallpaperId;
  density: DensityId;
  textSize: TextSizeId;
  /** Kegelapan lapisan di atas foto (hanya berefek bila wallpaper === 'custom'). Selalu ada setelah parse. */
  wallpaperDim: WallpaperDim;
  /** Ukuran awal jendela tab (mode desktop): sama untuk semua tab; 'full' = langsung maksimal. Selalu ada setelah parse. */
  windowSize: WindowSizeId;
  /** Tampilan daftar global (mode desktop): 'auto' = ikuti bawaan tiap menu; pilihan per menu yang sudah dibuat tetap menang. Selalu ada setelah parse. */
  listView: ListViewId;
  /** Gaya bingkai jendela (sidebar menu, toolbar, kontrol Tabel/Kartu): 'skin' = Finder di Mac, Explorer di Windows; 'klasik' = bingkai lama tanpa sidebar. Selalu ada setelah parse. */
  toolbarStyle: ToolbarStyleId;
  /** URL foto sendiri; hanya ada (dan wajib ada) bila wallpaper === 'custom'. */
  wallpaperUrl?: string;
}

// 'brand' = oranye karamel bawaan aplikasi sekarang; 'gradient' = latar gelap-cokelat bawaan desktop sekarang.
export const DEFAULT_APPEARANCE: Appearance = { accent: 'brand', wallpaper: 'gradient', density: 'standard', textSize: 'standard', wallpaperDim: 'medium', windowSize: 'medium', listView: 'auto', toolbarStyle: 'skin' };

// Label tampilan (Bahasa Indonesia) dan warna contoh untuk pemilih warna dasar.
// Swatch dipilih agar teks putih di atas aksen/ujung terang gradien tombol dan aksen di atas --accent-bg >= 4.5:1 (ada tesnya).
export const ACCENT_META: Record<AccentId, { label: string; swatch: string }> = {
  brand:    { label: 'Karamel', swatch: '#D4691E' },
  blue:     { label: 'Biru',    swatch: '#2D69A4' },
  teal:     { label: 'Teal',    swatch: '#2B716B' },
  green:    { label: 'Hijau',   swatch: '#357138' },
  graphite: { label: 'Grafit',  swatch: '#4A5568' },
  purple:   { label: 'Ungu',    swatch: '#5B4BA8' },
  rose:     { label: 'Rose',    swatch: '#9B4468' },
};

export const WALLPAPER_LABELS: Record<WallpaperId, string> = {
  gradient: 'Gradasi', waves: 'Gelombang', network: 'Jaringan', geometric: 'Geometri', nature: 'Alam',
  city: 'Kota', architecture: 'Arsitektur', office: 'Kantor', team: 'Tim', custom: 'Foto sendiri',
};

export const DENSITY_LABELS: Record<DensityId, string> = { compact: 'Rapat', standard: 'Standar', relaxed: 'Lega' };
export const TEXT_SIZE_LABELS: Record<TextSizeId, string> = { small: 'Kecil', standard: 'Standar', large: 'Besar' };

// ───────────────────────── parse / validasi / cache (dilengkapi Rheval) ─────────────────────────
export const APPEARANCE_KEYS = ['accent', 'wallpaper', 'density', 'textSize', 'wallpaperDim', 'windowSize', 'listView', 'toolbarStyle', 'wallpaperUrl'] as const;
const REQUIRED_KEYS = ['accent', 'wallpaper', 'density', 'textSize'] as const;

const has = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);

// ── Validasi URL foto sendiri: SANGAT ketat supaya tidak ada alamat sembarang (SSRF/pelacakan/URL liar) di CSS background. ──
// Bentuk persis yang dihasilkan unggahan wallpaper: https://res.cloudinary.com/<cloud>/image/upload/[v123/]wallpaper/u-<16 hex>/<id>.<ext>
// Hanya karakter [A-Za-z0-9_-] dan '/', '.', ':' sebagai pemisah: tanpa query, fragment, userinfo, port, kutip, kurung, backslash, spasi, kontrol.
export const WALLPAPER_FOLDER = 'wallpaper';
export const MAX_WALLPAPER_URL = 300;
const WALLPAPER_URL_RE = /^https:\/\/res\.cloudinary\.com\/([A-Za-z0-9_-]{1,64})\/image\/upload\/(?:v\d{1,12}\/)?wallpaper\/(u-[0-9a-f]{16})\/([A-Za-z0-9_-]{1,80})\.(?:jpe?g|png|webp|gif)$/;

export interface WallpaperUrlParts { cloudName: string; folder: string; publicId: string }
export interface WallpaperUrlOpts {
  /** Cloud name milik aplikasi. Server WAJIB mengisinya (string kosong = tidak ada yang cocok); klien (tanpa cloud name) boleh mengosongkan opsi ini. */
  cloudName?: string;
  /** Subfolder pemilik (`u-xxxxxxxx`): bila diisi, URL harus berada di folder pengguna itu. */
  folder?: string;
}

export function parseWallpaperUrl(v: unknown, opts: WallpaperUrlOpts = {}): WallpaperUrlParts | null {
  if (typeof v !== 'string' || v.length > MAX_WALLPAPER_URL) return null;
  const m = WALLPAPER_URL_RE.exec(v);
  if (!m) return null;
  if (opts.cloudName !== undefined && m[1] !== opts.cloudName) return null;
  if (opts.folder !== undefined && m[2] !== opts.folder) return null;
  return { cloudName: m[1], folder: m[2], publicId: `${WALLPAPER_FOLDER}/${m[2]}/${m[3]}` };
}
export const isValidWallpaperUrl = (v: unknown, opts: WallpaperUrlOpts = {}): v is string => parseWallpaperUrl(v, opts) !== null;

/** Terapkan aturan 'custom': wallpaperUrl dibuang bila wallpaper bukan 'custom'; 'custom' tanpa URL valid kembali ke wallpaper bawaan. Murni. */
export function normalizeAppearance(a: Appearance): Appearance {
  const { wallpaperUrl, ...rest } = a;
  if (a.wallpaper === 'custom') return isValidWallpaperUrl(wallpaperUrl) ? { ...rest, wallpaperUrl } : { ...rest, wallpaper: DEFAULT_APPEARANCE.wallpaper };
  return rest;
}

/** Siap disimpan ke server: bukan 'custom', atau 'custom' dengan URL valid. */
export const isSavableAppearance = (a: Appearance) => a.wallpaper !== 'custom' || isValidWallpaperUrl(a.wallpaperUrl);

// Aman terhadap data rusak: bukan objek -> default; field tak dikenal diabaikan; field tak valid/kurang -> nilai default field itu.
// Data lama (empat field) tetap valid (wallpaperDim default). 'custom' tanpa URL valid -> wallpaper bawaan; wallpaperUrl selain untuk 'custom' dibuang.
export function parseAppearance(raw: unknown): Appearance {
  let src: unknown = raw;
  if (typeof raw === 'string') { try { src = JSON.parse(raw); } catch { src = null; } }
  const o = (src && typeof src === 'object' && !Array.isArray(src) ? src : {}) as Record<string, unknown>;
  return normalizeAppearance({
    accent: has(ACCENTS, o.accent) ? o.accent : DEFAULT_APPEARANCE.accent,
    wallpaper: has(WALLPAPER_IDS, o.wallpaper) ? o.wallpaper : DEFAULT_APPEARANCE.wallpaper,
    density: has(DENSITIES, o.density) ? o.density : DEFAULT_APPEARANCE.density,
    textSize: has(TEXT_SIZES, o.textSize) ? o.textSize : DEFAULT_APPEARANCE.textSize,
    wallpaperDim: has(WALLPAPER_DIMS, o.wallpaperDim) ? o.wallpaperDim : DEFAULT_APPEARANCE.wallpaperDim,
    windowSize: has(WINDOW_SIZES, o.windowSize) ? o.windowSize : DEFAULT_APPEARANCE.windowSize,
    listView: has(LIST_VIEWS, o.listView) ? o.listView : DEFAULT_APPEARANCE.listView,
    toolbarStyle: has(TOOLBAR_STYLES, o.toolbarStyle) ? o.toolbarStyle : DEFAULT_APPEARANCE.toolbarStyle,
    wallpaperUrl: isValidWallpaperUrl(o.wallpaperUrl) ? o.wallpaperUrl : undefined,
  });
}

// Validasi KETAT untuk PUT: empat field wajib valid + wallpaperDim/windowSize/listView (opsional, ada default) + wallpaperUrl (opsional); kunci asing ditolak.
// wallpaper 'custom' WAJIB punya wallpaperUrl valid; wallpaper lain dengan wallpaperUrl ditolak. `opts` (server): cloudName/folder pemilik untuk URL.
// null bila tidak valid.
export function parseStrictAppearance(raw: unknown, opts: WallpaperUrlOpts = {}): Appearance | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const keys = Object.keys(o);
  if (!keys.every(k => (APPEARANCE_KEYS as readonly string[]).includes(k))) return null;
  if (!REQUIRED_KEYS.every(k => k in o)) return null;
  if (!has(ACCENTS, o.accent) || !has(WALLPAPER_IDS, o.wallpaper) || !has(DENSITIES, o.density) || !has(TEXT_SIZES, o.textSize)) return null;
  if ('wallpaperDim' in o && !has(WALLPAPER_DIMS, o.wallpaperDim)) return null;
  if ('windowSize' in o && !has(WINDOW_SIZES, o.windowSize)) return null;
  if ('listView' in o && !has(LIST_VIEWS, o.listView)) return null;
  if ('toolbarStyle' in o && !has(TOOLBAR_STYLES, o.toolbarStyle)) return null;
  const out: Appearance = { accent: o.accent, wallpaper: o.wallpaper, density: o.density, textSize: o.textSize, wallpaperDim: has(WALLPAPER_DIMS, o.wallpaperDim) ? o.wallpaperDim : DEFAULT_APPEARANCE.wallpaperDim, windowSize: has(WINDOW_SIZES, o.windowSize) ? o.windowSize : DEFAULT_APPEARANCE.windowSize, listView: has(LIST_VIEWS, o.listView) ? o.listView : DEFAULT_APPEARANCE.listView, toolbarStyle: has(TOOLBAR_STYLES, o.toolbarStyle) ? o.toolbarStyle : DEFAULT_APPEARANCE.toolbarStyle };
  if (o.wallpaper === 'custom') {
    if (!isValidWallpaperUrl(o.wallpaperUrl, opts)) return null;
    out.wallpaperUrl = o.wallpaperUrl;
  } else if ('wallpaperUrl' in o) return null;
  return out;
}

export const sameAppearance = (a: Appearance, b: Appearance) => APPEARANCE_KEYS.every(k => a[k] === b[k]);

// Nilai dari server bila ada (objek), selain itu cache perangkat, terakhir default.
export function resolveAppearance(server: unknown, cached: Appearance | null): Appearance {
  if (server && typeof server === 'object') return parseAppearance(server);
  return cached ?? DEFAULT_APPEARANCE;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;
const defaultStorage = (): StorageLike | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

export const appearanceStorageKey = (username: string) => `ui-appearance:${username}`;
export const LAST_APPEARANCE_KEY = 'ui-appearance:last';

function readKey(key: string, storage: StorageLike | null): Appearance | null {
  try {
    const raw = storage?.getItem(key);
    return raw ? parseAppearance(raw) : null;
  } catch { return null; }
}
export const readCachedAppearance = (username: string, storage: StorageLike | null = defaultStorage()) => readKey(appearanceStorageKey(username), storage);
export const readLastAppearance = (storage: StorageLike | null = defaultStorage()) => readKey(LAST_APPEARANCE_KEY, storage);
export function writeLastAppearance(a: Appearance, storage: StorageLike | null = defaultStorage()): void {
  try { storage?.setItem(LAST_APPEARANCE_KEY, JSON.stringify(a)); } catch { /* abaikan */ }
}
export function writeCachedAppearance(username: string, a: Appearance, storage: StorageLike | null = defaultStorage()): void {
  try { storage?.setItem(appearanceStorageKey(username), JSON.stringify(a)); } catch { /* abaikan */ }
  writeLastAppearance(a, storage);
}
