// Tautan PDF publik mitra yang diperpendek untuk pesan WA: /m/<jenis>/<kode>.
//   s = nota kirim   : /m/s/<id>
//   r = nota rekap   : /m/r/<id1>.<id2>...
//   i = invoice      : /m/i/<id>[.<dari YYYYMMDD>.<sampai YYYYMMDD>]
// <id> = UUID dipadatkan ke base64url 22 karakter (selain UUID dipakai apa adanya). Rute /m meneruskan ke handler /api/consignment/*
// yang sama (publik, tanpa tanda tangan, seperti tautan panjang sebelumnya), jadi tidak ada data baru dan tautan lama tetap jalan.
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

export const shortShipmentPath = (id: string) => `/m/s/${packId(id)}`;
export const shortRecapPath = (ids: string[]) => `/m/r/${ids.map(packId).join('.')}`;
export const shortInvoicePath = (locationId: string, from?: string, to?: string) =>
  `/m/i/${packId(locationId)}${from || to ? `.${from ? compactDate(from) : '0'}.${to ? compactDate(to) : '0'}` : ''}`;

export type MitraPdfTarget =
  | { kind: 's'; id: string }
  | { kind: 'r'; ids: string[] }
  | { kind: 'i'; id: string; from: string; to: string };

export function parseMitraPdfPath(segments: string[]): MitraPdfTarget | null {
  if (segments.length !== 2) return null;
  const [kind, code] = segments;
  const parts = code.split('.').filter(Boolean);
  if (parts.length === 0) return null;
  if (kind === 's' && parts.length === 1) return { kind, id: unpackId(parts[0]) };
  if (kind === 'r') return { kind, ids: parts.map(unpackId) };
  if (kind === 'i' && (parts.length === 1 || parts.length === 3)) return { kind, id: unpackId(parts[0]), from: expandDate(parts[1] ?? ''), to: expandDate(parts[2] ?? '') };
  return null;
}
