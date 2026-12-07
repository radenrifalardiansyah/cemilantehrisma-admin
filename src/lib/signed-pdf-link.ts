import { createHmac, timingSafeEqual } from 'node:crypto';
import { canonicalTarget, type MitraPdfTarget } from '@/lib/mitra-pdf-link';

// Tanda tangan tautan PDF publik (/m/...). Server-only (memakai JWT_SECRET). Tanpa JWT_SECRET: gagal tertutup (null / false).
// sig = base64url(12 byte pertama HMAC-SHA256(JWT_SECRET, 'mitra-pdf:' + teks kanonik target)) = 16 karakter.
// Prefiks 'mitra-pdf:' memisahkan domain dari 'shopping-pdf:' dan 'closing-pdf:'.
const SIG_BYTES = 12;

const raw = (t: MitraPdfTarget): Buffer | null => {
  const secret = process.env.JWT_SECRET;
  if (!secret) return null;
  return createHmac('sha256', secret).update('mitra-pdf:').update(canonicalTarget(t)).digest().subarray(0, SIG_BYTES);
};

export function signPdfTarget(t: MitraPdfTarget): string | null {
  return raw(t)?.toString('base64url') ?? null;
}

export function verifyPdfTarget(t: MitraPdfTarget, sig: string): boolean {
  if (!/^[A-Za-z0-9_-]{16}$/.test(sig)) return false;
  const expected = raw(t)?.toString('base64url');
  if (!expected) return false;
  const a = Buffer.from(sig), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Rute lama (/api/.../pdf dengan id mentah) tetap terbuka secara bawaan agar tautan yang sudah terkirim tidak mati.
// Setelah tautan lama tidak dipakai lagi, set env PDF_LEGACY_LINKS=off: rute lama menolak akses langsung, dan hanya /m
// (yang sudah memverifikasi tanda tangan) yang boleh memanggilnya. Request internal ditandai lewat WeakSet (tidak bisa dipalsukan dari luar).
const internal = new WeakSet<Request>();
export const markInternalPdfRequest = (req: Request) => { internal.add(req); return req; };
export function legacyPdfBlocked(req: Request): boolean {
  return process.env.PDF_LEGACY_LINKS === 'off' && !internal.has(req);
}
