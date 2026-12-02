import type postgres from 'postgres';

// Sumber Modal: logika murni + query. Tabel `capital_sources` dan kolom `capital_entries.source_id`
// dibuat oleh scripts/add-capital-sources.mjs. Sisa per sumber SELALU turunan:
//   sisa = SUM(modal non-penyesuaian) - SUM(prive non-penyesuaian) dengan source_id itu.
// Entri penyesuaian murni (is_adjustment, tombol "Nolkan Saldo") tidak punya sumber dan tidak ikut hitungan per sumber.
// Entri penyeimbang BERSUMBER (is_adjustment + source_id, dari skrip penetapan data lama) ikut dihitung di sumbernya.
//
// Urutan kunci (WAJIB sama di semua penulis supaya tidak deadlock): baris capital_entries
// (`for update`, urut id) -> advisory lock sumber (urut id) -> advisory lock dompet.

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- lihat catatan yang sama di src/lib/orders-pg.ts
export type PgTx = postgres.ISql<{}>;

export const SOURCE_NAME_MAX = 60;

/** Dilempar dari dalam transaksi; route mengubahnya menjadi 400. */
export class CapitalSourceError extends Error {
  constructor(message: string, public status: 400 | 404 | 409 = 400) { super(message); this.name = 'CapitalSourceError'; }
}

export const fmtRp = (n: number) => `Rp${Math.round(n).toLocaleString('id-ID')}`;

// ---------------------------------------------------------------------------------------------
// Logika murni
// ---------------------------------------------------------------------------------------------

export type ParsedSourceName = { ok: true; name: string } | { ok: false; error: string };

/** Validasi nama sumber: wajib, trim, maksimal 60 karakter. Duplikat dicek di DB (case-insensitive). */
export function parseSourceName(raw: unknown): ParsedSourceName {
  const name = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  if (!name) return { ok: false, error: 'Nama sumber wajib diisi.' };
  if (name.length > SOURCE_NAME_MAX) return { ok: false, error: `Nama sumber maksimal ${SOURCE_NAME_MAX} karakter.` };
  return { ok: true, name };
}

export interface SourceEntryRow {
  type: string;
  amount: number;
  sourceId: string | null;
  isAdjustment: boolean;
  /** Jumlah catatan yang diwakili baris ini (default 1; dipakai bila baris sudah agregat dari SQL). */
  count?: number;
}

export interface SourceTotals { modal: number; prive: number; remaining: number; entryCount: number }

/** Hitung modal/prive/sisa per sourceId (kunci null = "Tanpa sumber"). Penyesuaian tanpa sumber diabaikan. */
export function computeSourceRemaining(rows: SourceEntryRow[]): Map<string | null, SourceTotals> {
  const out = new Map<string | null, SourceTotals>();
  for (const r of rows) {
    if (r.isAdjustment && !r.sourceId) continue; // penyesuaian murni (Nolkan) tanpa sumber diabaikan; penyeimbang bersumber tetap dihitung
    const amount = Number(r.amount) || 0;
    const t = out.get(r.sourceId) ?? { modal: 0, prive: 0, remaining: 0, entryCount: 0 };
    if (r.type === 'prive') t.prive += amount; else t.modal += amount;
    t.remaining = t.modal - t.prive;
    t.entryCount += r.count ?? 1;
    out.set(r.sourceId, t);
  }
  return out;
}

export const sourceRequiredMessage = (type: 'modal' | 'prive') =>
  `Pilih sumber modal untuk ${type === 'prive' ? 'Prive' : 'Modal Masuk'} ini.`;

export const sourceNegativeMessage = (name: string, remaining: number) =>
  `Sisa sumber ${name} akan menjadi minus (${fmtRp(remaining)}); lunasi/ubah prive terkait dulu.`;

export const priveExceedsMessage = (name: string, remaining: number) =>
  `Prive melebihi sisa sumber ${name} (sisa ${fmtRp(Math.max(remaining, 0))}).`;

/** Id unik tak kosong, urut (urutan kunci advisory yang konsisten). */
export function sortedUniqueIds(ids: (string | null | undefined)[]): string[] {
  return [...new Set(ids.filter((i): i is string => typeof i === 'string' && i !== ''))].sort();
}

// ---------------------------------------------------------------------------------------------
// Query (semua menerima pgTx supaya berjalan di transaksi pemanggil)
// ---------------------------------------------------------------------------------------------

/** Kunci advisory per sumber, urut id. Panggil SEBELUM mengubah/mengecek apa pun. */
export async function lockSources(pgTx: PgTx, ids: (string | null | undefined)[]): Promise<string[]> {
  const sorted = sortedUniqueIds(ids);
  for (const id of sorted) await pgTx`select pg_advisory_xact_lock(hashtext(${'capital-source:' + id}))`;
  return sorted;
}

/** Nama sumber, atau null bila tidak ada. */
export async function getSourceName(pgTx: PgTx, id: string): Promise<string | null> {
  const [row] = await pgTx<{ name: string }[]>`select name from capital_sources where id = ${id}`;
  return row?.name ?? null;
}

/** Sisa satu sumber; `excludeEntryId` mengeluarkan kontribusi sebuah entri (untuk edit). */
export async function getSourceRemaining(pgTx: PgTx, id: string, excludeEntryId?: string): Promise<number> {
  const [row] = await pgTx<{ remaining: string }[]>`
    select coalesce(sum(case when type = 'prive' then -amount else amount end), 0) as remaining
    from capital_entries
    where source_id = ${id} and id != ${excludeEntryId ?? ''}
  `;
  return Number(row?.remaining) || 0;
}

/** Prive BARU (non-penyesuaian) tidak boleh melebihi sisa sumber (sisa minus = ditolak). Sumber harus sudah dikunci. */
export async function assertPriveWithinRemaining(pgTx: PgTx, sourceId: string, amount: number, excludeEntryId?: string): Promise<void> {
  const remaining = await getSourceRemaining(pgTx, sourceId, excludeEntryId);
  if (amount > remaining) {
    const name = (await getSourceName(pgTx, sourceId)) ?? sourceId;
    throw new CapitalSourceError(priveExceedsMessage(name, remaining));
  }
}

/** Foto sisa tiap sumber (sumber harus sudah dikunci). Ambil SEBELUM mutasi untuk dipakai assertSourcesNotWorse. */
export async function snapshotRemainings(pgTx: PgTx, ids: (string | null | undefined)[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const id of sortedUniqueIds(ids)) out.set(id, await getSourceRemaining(pgTx, id));
  return out;
}

/** Keputusan murni: operasi ditolak hanya bila sisa akhir < 0 DAN lebih buruk dari sisa sebelumnya. */
export function isWorseAndNegative(before: number, after: number): boolean {
  return after < 0 && after < before;
}

/**
 * Setelah mutasi (di transaksi yang sama): tolak bila sisa sumber terdampak menjadi minus DAN lebih buruk
 * dari sebelumnya. Data lama yang sudah minus tetap boleh dijaga/dinaikkan (tambah modal, edit catatan, hapus prive).
 */
export async function assertSourcesNotWorse(pgTx: PgTx, before: Map<string, number>): Promise<void> {
  for (const [id, prev] of before) {
    const after = await getSourceRemaining(pgTx, id);
    if (isWorseAndNegative(prev, after)) {
      const name = (await getSourceName(pgTx, id)) ?? id;
      throw new CapitalSourceError(sourceNegativeMessage(name, after));
    }
  }
}

/**
 * Validasi sourceId dari body untuk entri non-penyesuaian: wajib & harus ada. Sumber sudah harus dikunci
 * (supaya tidak terhapus bersamaan). Mengembalikan nama sumber.
 */
export async function requireExistingSource(pgTx: PgTx, type: 'modal' | 'prive', sourceId: unknown): Promise<string> {
  if (typeof sourceId !== 'string' || !sourceId) throw new CapitalSourceError(sourceRequiredMessage(type));
  const name = await getSourceName(pgTx, sourceId);
  if (name === null) throw new CapitalSourceError('Sumber modal tidak ditemukan.');
  return name;
}

/** Peta id -> nama seluruh sumber (untuk sourceName di daftar entri; tidak lewat cache entri). */
export async function getSourceNameMap(sql: PgTx): Promise<Map<string, string>> {
  const rows = await sql<{ id: string; name: string }[]>`select id, name from capital_sources`;
  return new Map(rows.map(r => [r.id, r.name]));
}
