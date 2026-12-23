// Status "Ditagihkan" Rekap Harian mitra (bagian MURNI, aman untuk klien & server).
//
// Aturan bisnis:
//  - Penanda terpisah dari status bayar. Hanya rekap BELUM LUNAS / SEBAGIAN yang bisa ditandai ditagihkan.
//  - Satu invoice = satu mitra: nomor invoice (unik), tanggal tagih, catatan, dan rekap-rekap yang ditagihkan.
//  - Rekap yang sudah lunas tetap menyimpan invoice-nya sebagai riwayat, tapi statusnya tampil "Lunas".
//  - "Batal Ditagihkan" melepas rekap dari invoice; invoice tanpa rekap lagi ikut dihapus.
// Akses DB ada di recap-invoices-pg.ts; route di src/app/api/consignment/invoices/**.

export interface RecapInvoiceInfo {
  id: string;
  no: string;
  date: string; // tanggal tagih yyyy-mm-dd
  note: string;
}

export const INVOICE_NO_MAX = 60;
export const INVOICE_NOTE_MAX = 500;
export const INVOICE_MAX_RECAPS = 500;
export const INVOICE_MAX_GROUPS = 50;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Format sama dengan nomor invoice lama di PDF (buildMitraInvoiceData): INV-<KODE MITRA>-<YYYYMMDD>.
export function defaultInvoiceNo(location: { id: string; code?: string | null }, dateKey: string): string {
  return `INV-${(location.code || location.id.slice(-4)).toUpperCase()}-${dateKey.replace(/-/g, '')}`;
}

export function normalizeInvoiceNo(raw: unknown): string {
  return (typeof raw === 'string' ? raw : '').replace(/\s+/g, ' ').trim().slice(0, INVOICE_NO_MAX);
}

// Ditagihkan = punya invoice DAN belum lunas. Rekap lunas tampil "Lunas" walau dulu pernah ditagihkan.
export function isRecapBilled(r: { invoice?: RecapInvoiceInfo | null; paymentStatus?: string | null; paymentState?: string | null }): boolean {
  if (!r.invoice) return false;
  const state = r.paymentState ?? (r.paymentStatus === 'belum_lunas' ? 'belum_lunas' : 'lunas');
  return state !== 'lunas';
}

// Rekap yang boleh ditandai ditagihkan: belum lunas (termasuk sebagian) dan belum punya invoice.
export function canBillRecap(r: { invoice?: RecapInvoiceInfo | null; paymentStatus?: string | null }): boolean {
  return r.paymentStatus === 'belum_lunas' && !r.invoice;
}

export interface CreateInvoiceGroup {
  locationId: string;
  invoiceNo: string; // kosong = dibuat otomatis oleh server
  recapIds: string[];
  from?: string; to?: string; // periode invoice (opsional, info PDF)
}
export interface CreateInvoicesInput { billedDate: string; note: string; groups: CreateInvoiceGroup[] }

// Validasi body POST /api/consignment/invoices.
export function parseCreateInvoicesInput(body: unknown): CreateInvoicesInput | { error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const billedDate = typeof b.billedDate === 'string' ? b.billedDate : '';
  if (!DATE_RE.test(billedDate) || isNaN(Date.parse(`${billedDate}T00:00:00Z`))) return { error: 'Tanggal tagih tidak valid.' };
  const note = (typeof b.note === 'string' ? b.note : '').trim().slice(0, INVOICE_NOTE_MAX);
  if (!Array.isArray(b.groups) || b.groups.length === 0) return { error: 'Pilih minimal satu rekap untuk ditagihkan.' };
  if (b.groups.length > INVOICE_MAX_GROUPS) return { error: `Maksimal ${INVOICE_MAX_GROUPS} mitra per proses.` };
  const groups: CreateInvoiceGroup[] = [];
  const seenRecaps = new Set<string>();
  const seenNos = new Set<string>();
  let recapCount = 0;
  for (const g of b.groups as unknown[]) {
    const o = (g ?? {}) as Record<string, unknown>;
    const locationId = typeof o.locationId === 'string' ? o.locationId.trim() : '';
    if (!locationId) return { error: 'Mitra invoice tidak valid.' };
    if (groups.some(x => x.locationId === locationId)) return { error: 'Satu mitra hanya boleh satu invoice per proses.' };
    const recapIds = Array.isArray(o.recapIds) ? [...new Set(o.recapIds.filter((x): x is string => typeof x === 'string' && x.length > 0))] : [];
    if (recapIds.length === 0) return { error: 'Setiap invoice minimal berisi satu rekap.' };
    for (const id of recapIds) {
      if (seenRecaps.has(id)) return { error: 'Satu rekap tidak boleh masuk dua invoice.' };
      seenRecaps.add(id);
    }
    recapCount += recapIds.length;
    const invoiceNo = normalizeInvoiceNo(o.invoiceNo);
    if (invoiceNo) {
      const key = invoiceNo.toLowerCase();
      if (seenNos.has(key)) return { error: `Nomor invoice "${invoiceNo}" dipakai dua kali.` };
      seenNos.add(key);
    }
    const from = typeof o.from === 'string' && DATE_RE.test(o.from) ? o.from : undefined;
    const to = typeof o.to === 'string' && DATE_RE.test(o.to) ? o.to : undefined;
    groups.push({ locationId, invoiceNo, recapIds, from, to });
  }
  if (recapCount > INVOICE_MAX_RECAPS) return { error: `Maksimal ${INVOICE_MAX_RECAPS} rekap per proses.` };
  return { billedDate, note, groups };
}

// Nomor unik: pakai `base`, atau base-2, base-3, ... bila sudah terpakai (perbandingan tanpa beda huruf besar/kecil).
export function uniqueInvoiceNo(base: string, taken: Set<string>): string {
  const lower = (s: string) => s.toLowerCase();
  if (!taken.has(lower(base))) return base;
  for (let i = 2; i < 1000; i++) {
    const c = `${base}-${i}`.slice(0, INVOICE_NO_MAX);
    if (!taken.has(lower(c))) return c;
  }
  return `${base}-${Date.now()}`.slice(0, INVOICE_NO_MAX);
}

// "23 Des 2026" dari yyyy-mm-dd (tanpa geser zona waktu).
export function formatInvoiceDate(dateKey: string): string {
  const d = new Date(`${dateKey}T12:00:00Z`);
  return isNaN(d.getTime()) ? dateKey : d.toLocaleDateString('id-ID', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
}
