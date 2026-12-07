import type { MitraPdfTarget } from '@/lib/mitra-pdf-link';

/** Minta tautan PDF publik bertanda tangan dari server. null bila gagal (mis. izin kurang / JWT_SECRET belum diset). */
export async function fetchSignedPdfUrl(headers: Record<string, string>, target: MitraPdfTarget): Promise<string | null> {
  try {
    const r = await fetch('/api/pdf-link', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(target) });
    if (!r.ok) return null;
    const d = await r.json() as { path?: string };
    return d.path ? `${window.location.origin}${d.path}` : null;
  } catch { return null; }
}

/**
 * Buka WhatsApp setelah menunggu tautan bertanda tangan. Jendela dibuka DULU secara sinkron (masih dalam klik pengguna) lalu diarahkan
 * setelah tautan siap — kalau tidak, pemblokir popup (Safari) menolak window.open yang dipanggil setelah await.
 */
export async function openWhatsAppAfter(build: () => Promise<string | null>, onFail: () => void): Promise<void> {
  const w = window.open('', '_blank');
  const url = await build().catch(() => null);
  if (!url) { w?.close(); onFail(); return; }
  if (w) w.location.href = url; else window.open(url, '_blank');
}
