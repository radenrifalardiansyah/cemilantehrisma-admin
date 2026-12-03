// Logika murni UI "PO Berperiode" (PoPeriodsTab): label status, konversi tanggal, validasi form,
// payload, dan ringkasan perubahan kuota untuk dialog konfirmasi. Tanpa React/DOM.

export type PoStatus = 'draft' | 'open' | 'closed';

export function periodBadge(p: { status: PoStatus; effectiveOpen: boolean }): { label: string; cls: string; hint: string } {
  if (p.status === 'draft') return { label: 'Draft', cls: 'badge-gray', hint: 'Belum dibuka: pelanggan belum bisa memesan.' };
  if (p.status === 'closed') return { label: 'Tutup', cls: 'badge-red', hint: 'Periode ditutup.' };
  if (!p.effectiveOpen) return { label: 'Buka (sudah lewat tanggal)', cls: 'badge-amber', hint: 'Status masih Buka tetapi di luar jam buka/tutup, jadi pelanggan tidak bisa memesan. Tekan Tutup untuk merapikan.' };
  return { label: 'Buka', cls: 'badge-green', hint: 'Pelanggan bisa memesan sekarang.' };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** ISO -> "YYYY-MM-DDTHH:mm" waktu lokal browser (nilai DateTimeInput). */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "YYYY-MM-DDTHH:mm" lokal -> ISO UTC; kosong/tidak valid -> ''. */
export function fromLocalInput(local: string): string {
  if (!local) return '';
  const d = new Date(local);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

/** Tanggal ambil dari server (string 'YYYY-MM-DD' atau ISO) -> 'YYYY-MM-DD'. */
export const toDateOnly = (v: string | null | undefined): string => (v ? String(v).slice(0, 10) : '');

export interface FormItem { productId: string; name: string; weight: string; catalogPrice: number; warehouseStock: number; quota: string; price: string; used: number }
export interface PeriodForm {
  name: string; opensAt: string; closesAt: string; pickupDate: string; pickupNote: string; paymentNote: string; items: FormItem[];
}

export const emptyForm = (): PeriodForm => ({ name: '', opensAt: '', closesAt: '', pickupDate: '', pickupNote: '', paymentNote: '', items: [] });

export const MAX_QUOTA = 2147483647;

/** Pesan galat pertama (siap tampil) atau null. Server tetap memvalidasi ulang. */
export function validateForm(f: PeriodForm): string | null {
  if (!f.name.trim()) return 'Nama periode wajib diisi.';
  if (!f.opensAt || !f.closesAt) return 'Waktu buka dan tutup wajib diisi.';
  if (new Date(f.closesAt).getTime() <= new Date(f.opensAt).getTime()) return 'Waktu tutup harus setelah waktu buka.';
  if (f.items.some(it => !it.productId)) return 'Pilih produk pada setiap baris atau hapus baris yang kosong.';
  for (const it of f.items) {
    const q = it.quota.trim();
    if (q === '') return `Kuota ${it.name} wajib diisi (isi 0 bila belum ada kuota).`;
    if (!/^\d+$/.test(q) || Number(q) > MAX_QUOTA) return `Kuota ${it.name} harus bilangan bulat 0 sampai ${MAX_QUOTA.toLocaleString('id-ID')}.`;
    const pr = it.price.trim();
    if (pr !== '' && (!/^\d+$/.test(pr) || Number(pr) <= 0 || !Number.isSafeInteger(Number(pr)))) return `Harga PO ${it.name} harus bilangan bulat lebih dari 0 (kosongkan untuk memakai harga katalog).`;
    if (Number(it.quota) < it.used) return `Kuota ${it.name} tidak boleh di bawah ${it.used} yang sudah dipesan.`;
  }
  return null;
}

export function buildPayload(f: PeriodForm) {
  return {
    name: f.name.trim(),
    opensAt: fromLocalInput(f.opensAt),
    closesAt: fromLocalInput(f.closesAt),
    pickupDate: f.pickupDate || null,
    pickupNote: f.pickupNote.trim() || null,
    paymentNote: f.paymentNote.trim() || null,
    items: f.items.map(i => ({ productId: i.productId, quota: Number(i.quota), priceOverride: i.price.trim() === '' ? null : Number(i.price) })),
  };
}

/** Perubahan kuota (tambah/ubah/hapus produk) dibanding kondisi tersimpan, untuk dialog konfirmasi periode berstatus open. */
export function quotaChanges(before: { productId: string; productName: string; quota: number }[], f: PeriodForm): string[] {
  const out: string[] = [];
  const now = new Map(f.items.map(i => [i.productId, i]));
  for (const b of before) {
    const n = now.get(b.productId);
    if (!n) out.push(`${b.productName}: dihapus dari periode (kuota ${b.quota})`);
    else if (Number(n.quota) !== b.quota) out.push(`${b.productName}: kuota ${b.quota} menjadi ${Number(n.quota)}`);
  }
  const had = new Set(before.map(b => b.productId));
  for (const i of f.items) if (!had.has(i.productId)) out.push(`${i.name}: produk baru, kuota ${Number(i.quota)}`);
  return out;
}

/** Persentase terpakai 0..100 untuk bilah kuota. */
export const usedPercent = (ordered: number, quota: number) => (quota > 0 ? Math.min(100, Math.round((ordered / quota) * 100)) : 0);

/** Periode dianggap tutup saat now >= closes_at (selaras server). */
export const closesAtPassed = (closesAtIso: string, nowMs: number = Date.now()) => nowMs >= new Date(closesAtIso).getTime();

/** Validasi waktu tutup baru (ISO) untuk "Buka kembali": harus > sekarang dan > waktu buka. */
export function validateReopenTime(closesAtIso: string, opensAtIso: string, nowMs: number = Date.now()): string | null {
  const t = new Date(closesAtIso).getTime();
  if (!closesAtIso || Number.isNaN(t)) return 'Waktu tutup baru wajib diisi.';
  if (t <= nowMs) return 'Waktu tutup baru harus setelah sekarang.';
  if (t <= new Date(opensAtIso).getTime()) return 'Waktu tutup baru harus setelah waktu buka.';
  return null;
}

/** Persen diskon harga PO terhadap harga katalog (bulat); null bila PO tidak lebih murah / data tidak valid. */
export function poDiscountPct(catalogPrice: number, override: number | null | undefined): number | null {
  if (!override || !Number.isFinite(override) || !(catalogPrice > 0) || override >= catalogPrice) return null;
  const pct = Math.round((1 - override / catalogPrice) * 100);
  return pct >= 1 ? pct : null;
}

/** Tombol utama berlabel pada daftar periode, menurut status; null bila tidak boleh mengubah. */
export function periodPrimaryAction(status: PoStatus, canEdit: boolean): { action: 'open' | 'close' | 'reopen'; label: string } | null {
  if (!canEdit) return null;
  if (status === 'draft') return { action: 'open', label: 'Buka' };
  if (status === 'open') return { action: 'close', label: 'Tutup' };
  if (status === 'closed') return { action: 'reopen', label: 'Buka kembali' };
  return null;
}
