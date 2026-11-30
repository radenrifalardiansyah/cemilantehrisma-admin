import { NextRequest } from 'next/server';
import { requireSession } from '@/lib/rbac';
import { uploadToCloudinary, cloudinaryConfigured, wallpaperFolderFor } from '@/lib/cloudinary';

// Browser compresses before sending (max ~1200px, quality 0.82) so typical upload is 80–200 KB.
// 900 KB is a hard guard in case someone uploads without the client-side compress path.
const MAX_BYTES = 900_000;
// Margin di atas MAX_BYTES untuk overhead multipart (boundary, header tiap field) — dicek dari
// Content-Length SEBELUM body dibaca ke memori lewat req.formData(), supaya payload yang jelas
// kelewat besar ditolak tanpa perlu dibuffer penuh dulu. Content-Length dikontrol klien (bisa
// tidak akurat/absen), jadi ini pemeriksaan awal murah, bukan pengganti cek buffer.byteLength di
// bawah yang tetap jadi batas sebenarnya.
const MAX_BODY_BYTES = MAX_BYTES + 50_000;

// Allowlist format raster saja — SVG sengaja tidak diizinkan (bisa memuat script), dan `file.type`
// dikontrol klien sehingga tipe sebenarnya ditentukan dari magic bytes isi file, bukan dari header.
function detectImageType(b: Buffer): string | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length >= 6 && /^GIF8[79]a$/.test(b.subarray(0, 6).toString('latin1'))) return 'image/gif';
  if (b.length >= 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

export async function POST(req: NextRequest) {
  const session = await requireSession(req);
  if (session instanceof Response) return session;

  if (!cloudinaryConfigured()) {
    return Response.json(
      { error: 'Cloudinary belum dikonfigurasi. Tambahkan CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, dan CLOUDINARY_API_SECRET ke environment variables.' },
      { status: 500 },
    );
  }

  const contentLength = Number(req.headers.get('content-length') ?? '0');
  if (contentLength > MAX_BODY_BYTES) {
    return Response.json(
      { error: `Payload terlalu besar (${(contentLength / 1024).toFixed(0)} KB). Maks 900 KB. Kompres gambar di browser gagal — coba pilih file yang lebih kecil.` },
      { status: 413 },
    );
  }

  const form = await req.formData();
  const file = form.get('file') as File | null;
  if (!file) return Response.json({ error: 'No file' }, { status: 400 });

  const buffer = Buffer.from(await file.arrayBuffer());

  if (buffer.byteLength > MAX_BYTES) {
    return Response.json(
      { error: `Gambar terlalu besar (${(buffer.byteLength / 1024).toFixed(0)} KB). Maks 900 KB. Kompres gambar di browser gagal — coba pilih file yang lebih kecil.` },
      { status: 413 },
    );
  }

  const detectedType = detectImageType(buffer);
  if (!detectedType) {
    return Response.json({ error: 'Format gambar tidak didukung. Gunakan JPG, PNG, WebP, atau GIF.' }, { status: 400 });
  }

  // Folder: allowlist. Bawaan 'uploads' (foto profil/produk/dll.). 'wallpaper' (foto latar Desktop) masuk ke folder per pengguna
  // `wallpaper/u-<hash>` supaya terpisah dari aset lain dan hanya pemiliknya yang bisa memakai/menghapusnya. Nilai lain ditolak.
  const requested = form.get('folder');
  let folder = 'uploads';
  if (requested !== null && requested !== '') {
    if (requested !== 'wallpaper') return Response.json({ error: 'Folder unggahan tidak dikenal.' }, { status: 400 });
    try { folder = wallpaperFolderFor(session.username); }
    catch (err) {
      // Gagal-aman: tanpa rahasia server tidak ada folder wallpaper (jangan jatuh ke folder tanpa rahasia). Hanya pesan yang dilog.
      console.error('Folder wallpaper tidak tersedia:', err instanceof Error ? err.message : 'galat');
      return Response.json({ error: 'Konfigurasi server belum lengkap. Foto latar tidak dapat diunggah.' }, { status: 500 });
    }
  }

  try {
    const url = await uploadToCloudinary(buffer, file.name, folder, detectedType);
    return Response.json({ url });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : 'Upload ke Cloudinary gagal.' }, { status: 502 });
  }
}
