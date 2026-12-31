/** Tanggal pendek untuk sumbu grafik, mis. '5 Jan'. */
export function shortDate(raw: string) {
  try {
    const dt = new Date(raw);
    if (!isNaN(dt.getTime()))
      return dt.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  } catch {}
  const p = raw.split(/[\s-]/);
  return p.length >= 2 ? `${p[p.length - 1]} ${p[1]?.slice(0, 3) ?? ''}`.trim() : raw.slice(0, 5);
}
