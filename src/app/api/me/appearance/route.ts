import { NextRequest } from 'next/server';
import { getAuthUser, unauthorized } from '@/lib/admin-auth';
import { getSql, parseJsonb } from '@/lib/db';
import { staleSessionReason, sessionExpired } from '@/lib/rbac';
import { parseAppearance, parseStrictAppearance, type Appearance } from '@/lib/appearance';
import { cloudinaryCloudName, deleteWallpaperFromCloudinary, wallpaperOwnerSegment } from '@/lib/cloudinary';

// Simpan pengaturan tampilan Desktop milik pengguna yang sedang login (profiles.ui_appearance). Hanya butuh sesi
// (preferensi tampilan, bukan data bisnis), pola sama dengan /api/me/layout. Validasi ketat: empat field wajib valid, wallpaperDim/wallpaperUrl opsional,
// kunci asing ditolak. Foto sendiri ('custom'): URL harus aset wallpaper di Cloudinary milik aplikasi DAN di folder milik pengguna ini.
//
// Foto lama dihapus best-effort SETELAH update DB sukses: hanya URL yang sebelumnya tersimpan di profil pengguna yang sama (dibaca dari DB sebelum
// update, bukan dari body) dan hanya bila berfolder wallpaper milik pengguna itu. Kegagalan hapus hanya dilog, tidak menggagalkan respons.
export async function PUT(req: NextRequest) {
  const authUser = getAuthUser(req);
  if (!authUser) return unauthorized();
  const staleReason = await staleSessionReason(authUser);
  if (staleReason !== false) return sessionExpired(staleReason);

  let body: { appearance?: unknown } | null = null;
  try { body = await req.json() as { appearance?: unknown } | null; } catch { /* body bukan JSON */ }
  // Folder pemilik berasal dari HMAC rahasia server. Gagal-aman: tanpa rahasia, foto sendiri tidak bisa diproses (500 jelas), pengaturan lain tetap bisa disimpan.
  let owner: string | null = null;
  try { owner = wallpaperOwnerSegment(authUser.username); }
  catch (err) { console.error('Folder wallpaper tidak tersedia:', err instanceof Error ? err.message : 'galat'); }
  const rawAp = body?.appearance;
  if (!owner && rawAp && typeof rawAp === 'object' && (rawAp as { wallpaper?: unknown }).wallpaper === 'custom') {
    return Response.json({ error: 'Konfigurasi server belum lengkap. Foto latar tidak dapat disimpan.' }, { status: 500 });
  }
  const appearance = parseStrictAppearance(rawAp, { cloudName: cloudinaryCloudName(), folder: owner ?? '' });
  if (!appearance) return Response.json({ error: 'Pengaturan tampilan tidak valid.' }, { status: 400 });

  let previous: Appearance | null = null;
  try {
    const sql = getSql();
    // Nilai lama (untuk menghapus foto yang tidak dipakai lagi). Gagal membaca tidak menghalangi simpan; foto lama hanya tidak dibersihkan.
    try {
      const rows = await sql<{ ui_appearance: unknown }[]>`select ui_appearance from profiles where username = ${authUser.username}`;
      let v: unknown = parseJsonb(rows?.[0]?.ui_appearance ?? null);
      if (typeof v === 'string') v = parseJsonb(v);
      previous = v ? parseAppearance(v) : null;
    } catch (err) { console.warn('Tidak bisa membaca ui_appearance lama', err); }
    const res = await sql`update profiles set ui_appearance = ${JSON.stringify(appearance)}::jsonb, updated_at = now() where username = ${authUser.username}`;
    if (res.count === 0) return Response.json({ error: 'Profil tidak ditemukan.' }, { status: 404 });
  } catch (err) {
    // Paling mungkin: migrasi scripts/add-profile-ui-appearance.mjs belum dijalankan.
    console.error('Gagal menyimpan ui_appearance', err);
    return Response.json({ error: 'Gagal menyimpan pengaturan tampilan.' }, { status: 500 });
  }

  const oldUrl = previous?.wallpaper === 'custom' ? previous.wallpaperUrl : undefined;
  if (owner && oldUrl && oldUrl !== appearance.wallpaperUrl) {
    try { await deleteWallpaperFromCloudinary(oldUrl, owner); }
    catch (err) { console.warn('Gagal menghapus foto wallpaper lama (diabaikan)', err); }
  }
  return Response.json({ ok: true, appearance });
}
