// Tautan PDF publik mitra yang diperpendek untuk pesan WA: /m/<jenis>/<kode>.
//   s = nota kirim   : /m/s/<id>/<tt>
//   r = nota rekap   : /m/r/<id1>.<id2>.../<tt>
//   i = invoice      : /m/i/<id>[.<dari YYYYMMDD>.<sampai YYYYMMDD>]/<tt>
//   o = invoice pesanan : /m/o/<id>/<tt>      p = nota pembelian bahan : /m/p/<id>/<tt>
//   v = invoice tersimpan (rekap Ditagihkan)  : /m/v/<id invoice>/<tt>
//   u = semua sisa piutang satu mitra (Piutang Mitra) : /m/u/<id mitra>/<tt>
//   b = sisa piutang yang DITAGIHKAN saja satu mitra (link di WA tagihan Piutang Mitra) : /m/b/<id mitra>/<tt>
//   n = sisa piutang yang BELUM DITAGIH saja satu mitra (link di WA belum ditagih)      : /m/n/<id mitra>/<tt>
// <tt> = tanda tangan HMAC (signed-pdf-link.ts, server-only) atas target-nya: tanpa tanda tangan yang cocok -> 404.
// <id> = UUID dipadatkan ke base64url 22 karakter (selain UUID dipakai apa adanya). Rute /m meneruskan ke handler PDF yang sama.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const B64_RE = /^[A-Za-z0-9_-]{22}$/;

export function packId(id: string): string {
  if (!UUID_RE.test(id)) return encodeURIComponent(id);
  return btoa(String.fromCharCode(...(id.replace(/-/g, '').match(/../g) ?? []).map(h => parseInt(h, 16))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function unpackId(code: string): string {
  if (!B64_RE.test(code)) return decodeURIComponent(code);
  const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/') + '==');
  const hex = [...bin].map(c => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const compactDate = (d: string) => d.replace(/-/g, '');
const expandDate = (d: string) => (/^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : '');

export type MitraPdfTarget =
  | { kind: 's' | 'o' | 'p' | 'v' | 'u' | 'b' | 'n'; id: string }
  | { kind: 'r'; ids: string[] }
  | { kind: 'i'; id: string; from: string; to: string };

/** Teks kanonik target — dasar tanda tangan (urutan id rekap tidak berpengaruh). */
export function canonicalTarget(t: MitraPdfTarget): string {
  if (t.kind === 'r') return `r:${[...t.ids].sort().join(',')}`;
  if (t.kind === 'i') return `i:${t.id}:${t.from}:${t.to}`;
  return `${t.kind}:${t.id}`;
}

/** Jalur /m TANPA tanda tangan; tambahkan `/${sig}` dari signed-pdf-link.ts. */
export function mitraPdfPath(t: MitraPdfTarget): string {
  if (t.kind === 'r') return `/m/r/${t.ids.map(packId).join('.')}`;
  if (t.kind === 'i') return `/m/i/${packId(t.id)}${t.from || t.to ? `.${t.from ? compactDate(t.from) : '0'}.${t.to ? compactDate(t.to) : '0'}` : ''}`;
  return `/m/${t.kind}/${packId(t.id)}`;
}

/** Urai segmen /m/<kind>/<kode>/<tt> -> target + tanda tangan yang diklaim. */
export function parseMitraPdfPath(segments: string[]): { target: MitraPdfTarget; sig: string } | null {
  if (segments.length !== 3) return null;
  const [kind, code, sig] = segments;
  const parts = code.split('.').filter(Boolean);
  if (parts.length === 0) return null;
  let target: MitraPdfTarget | null = null;
  if ((kind === 's' || kind === 'o' || kind === 'p' || kind === 'v' || kind === 'u' || kind === 'b' || kind === 'n') && parts.length === 1) target = { kind, id: unpackId(parts[0]) };
  else if (kind === 'r') target = { kind, ids: parts.map(unpackId) };
  else if (kind === 'i' && (parts.length === 1 || parts.length === 3)) target = { kind, id: unpackId(parts[0]), from: expandDate(parts[1] ?? ''), to: expandDate(parts[2] ?? '') };
  return target ? { target, sig } : null;
}
