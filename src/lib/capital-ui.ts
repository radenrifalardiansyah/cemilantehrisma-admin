// Logika murni UI Modal & Prive per sumber (peringatan dini; server tetap penentu).

export const NO_SOURCE_FILTER = 'none';
export const ALL_FILTER = 'semua';

export interface CapitalSourceSummary {
  id: string | null; name: string; sortOrder: number;
  modal: number; prive: number; remaining: number; entryCount: number;
}

export interface EntryLike {
  type: 'modal' | 'prive'; amount: number; sourceId?: string | null; isAdjustment?: boolean;
}

/** Sisa sumber yang tersedia untuk entri yang sedang dibuat/diedit.
 *  Saat edit, kontribusi lama entri itu (modal +, prive -) dikeluarkan bila sumbernya sama —
 *  sama dengan `excludeEntryId` di server. */
export function availableForSource(
  sourceRemaining: number, selectedSourceId: string | null, original: EntryLike | null,
): number {
  if (!original || original.isAdjustment || !selectedSourceId || original.sourceId !== selectedSourceId) return sourceRemaining;
  return sourceRemaining - (original.type === 'modal' ? original.amount : -original.amount);
}

/** Pesan galat untuk Prive yang melebihi sisa; null bila boleh. */
export function validatePriveAmount(amount: number, available: number, sourceName: string): string | null {
  if (!(amount > 0)) return null;
  const sisa = Math.max(available, 0);
  if (available <= 0) return `Sumber ${sourceName} tidak punya sisa untuk dikembalikan.`;
  if (amount > sisa) return `Prive melebihi sisa sumber ${sourceName} (sisa ${fmt(sisa)}).`;
  return null;
}

const fmt = (n: number) => `Rp${Math.round(n).toLocaleString('id-ID')}`;

/** Cocokkan entri dengan filter sumber ('semua' | 'none' | id). Penyesuaian tidak punya sumber. */
export function matchSourceFilter(e: EntryLike, filter: string): boolean {
  if (filter === ALL_FILTER) return true;
  if (filter === NO_SOURCE_FILTER) return !e.isAdjustment && !e.sourceId;
  return e.sourceId === filter;
}

/** Kunci filter untuk ringkasan sumber (id null = Tanpa sumber). */
export const filterKeyOf = (id: string | null) => id ?? NO_SOURCE_FILTER;

/** Ambil hanya id non-penyesuaian dari pilihan; `skipped` = jumlah penyesuaian yang dilewati. */
export function splitAssignable(entries: { id: string; isAdjustment?: boolean }[], selected: Set<string>) {
  const ids: string[] = []; let skipped = 0;
  for (const e of entries) {
    if (!selected.has(e.id)) continue;
    if (e.isAdjustment) skipped++; else ids.push(e.id);
  }
  return { ids, skipped };
}

/** Label sumber untuk ekspor. */
export const sourceLabel = (e: { sourceName?: string | null; isAdjustment?: boolean }) =>
  e.isAdjustment && !e.sourceName ? '–' : (e.sourceName || 'Tanpa sumber');

/** Total Sumber Modal. `adjustment` = penyesuaian tanpa sumber ("Nolkan Saldo"; modal +, prive -), yang tidak
 *  masuk sumber mana pun; `net` = sisa semua sumber + penyesuaian = Saldo Modal Bersih. */
export function summarizeSources(sources: Pick<CapitalSourceSummary, 'modal' | 'prive'>[], entries: EntryLike[]) {
  const borrowed = sources.reduce((s, x) => s + x.modal, 0);
  const returned = sources.reduce((s, x) => s + x.prive, 0);
  const adj = entries.filter(e => e.isAdjustment && !e.sourceId);
  const adjustment = adj.reduce((s, e) => s + (e.type === 'modal' ? e.amount : -e.amount), 0);
  const remaining = borrowed - returned;
  return { borrowed, returned, remaining, adjustment, adjustmentCount: adj.length, net: remaining + adjustment };
}
