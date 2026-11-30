import crypto from 'crypto';
import { WALLPAPER_FOLDER, parseWallpaperUrl } from '@/lib/appearance';

const CLOUD = process.env.CLOUDINARY_CLOUD_NAME ?? '';
const KEY   = process.env.CLOUDINARY_API_KEY   ?? '';
const SEC   = process.env.CLOUDINARY_API_SECRET ?? '';

/** Cloud name milik aplikasi (untuk mencocokkan URL gambar yang disimpan pengguna). */
export function cloudinaryCloudName() {
  return CLOUD;
}

export function cloudinaryConfigured() {
  return Boolean(CLOUD && KEY && SEC);
}

export async function uploadToCloudinary(
  buffer: Buffer,
  filename: string,
  folder = 'products',
  mimeType = 'image/jpeg',
): Promise<string> {
  if (!cloudinaryConfigured()) {
    throw new Error('Cloudinary belum dikonfigurasi. Tambahkan CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, dan CLOUDINARY_API_SECRET ke .env.local');
  }

  const timestamp = Math.round(Date.now() / 1000);

  // Signature: sha1 of sorted params + api_secret
  const paramStr = `folder=${folder}&timestamp=${timestamp}${SEC}`;
  const signature = crypto.createHash('sha1').update(paramStr).digest('hex');

  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(buffer)], { type: mimeType }), filename);
  form.append('folder',    folder);
  form.append('timestamp', String(timestamp));
  form.append('api_key',   KEY);
  form.append('signature', signature);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD}/image/upload`, {
    method: 'POST',
    body:   form,
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Cloudinary upload gagal (${res.status}): ${err.slice(0, 200)}`);
  }

  const data = await res.json() as { secure_url: string };
  return data.secure_url;
}

// ── Wallpaper (foto sendiri) ──
// Aset wallpaper dipisah dari foto profil/produk ('uploads'/'products'): folder `wallpaper/u-<16 hex>`, sufiks = HMAC-SHA256(JWT_SECRET, username) dipotong
// 16 hex (64 bit). Berahasia (pengguna lain tidak bisa menghitung folder siapa pun) dan dipakai sebagai bukti kepemilikan: pengguna hanya boleh memasang URL
// di foldernya sendiri dan hanya aset di folder itu yang bisa dihapus lewat jalur ini. GAGAL-AMAN: tanpa JWT_SECRET melempar (tidak jatuh ke hash tanpa
// rahasia); pemanggil menolak unggah/validasi wallpaper dengan galat jelas. Rahasia tidak pernah dilog.
export const WALLPAPER_SECRET_ERROR = 'Konfigurasi server belum lengkap (rahasia sesi). Foto latar tidak dapat diproses.';
export function wallpaperOwnerSegment(username: string): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error(WALLPAPER_SECRET_ERROR);
  return 'u-' + crypto.createHmac('sha256', secret).update(`wallpaper-folder:${username}`).digest('hex').slice(0, 16);
}
export const wallpaperFolderFor = (username: string) => `${WALLPAPER_FOLDER}/${wallpaperOwnerSegment(username)}`;

// Hapus aset wallpaper berdasarkan URL (best-effort: PEMANGGIL membungkus try/catch). Menolak (melempar) bila URL bukan aset wallpaper milik aplikasi ini
// atau bukan di folder pemilik yang diberikan. Tidak pernah menghapus aset di folder lain (foto profil/produk).
export async function deleteWallpaperFromCloudinary(url: string, ownerSegment: string): Promise<void> {
  if (!cloudinaryConfigured()) throw new Error('Cloudinary belum dikonfigurasi');
  const parts = parseWallpaperUrl(url, { cloudName: CLOUD, folder: ownerSegment });
  if (!parts) throw new Error('URL bukan aset wallpaper milik pengguna ini');
  const timestamp = Math.round(Date.now() / 1000);
  const signature = crypto.createHash('sha1').update(`invalidate=true&public_id=${parts.publicId}&timestamp=${timestamp}${SEC}`).digest('hex');
  const form = new FormData();
  form.append('public_id', parts.publicId);
  form.append('invalidate', 'true');
  form.append('timestamp', String(timestamp));
  form.append('api_key', KEY);
  form.append('signature', signature);
  const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD}/image/destroy`, { method: 'POST', body: form, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Cloudinary destroy gagal (${res.status})`);
}
