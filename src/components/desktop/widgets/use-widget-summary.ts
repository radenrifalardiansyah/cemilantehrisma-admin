'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useDataRevision, type DataDomain } from '@/lib/data-sync';
import type { AgendaDue } from '@/lib/agenda';
import { useWidgetPolling } from './use-widget-polling';

export const SUMMARY_POLL_MS = 60_000;

export type SummaryStatus = 'loading' | 'ready' | 'forbidden';
export interface SummaryState<T> { status: SummaryStatus; data: T | null; /** refresh terakhir gagal (data lama tetap tampil) */ failed: boolean; reload: () => void }

/**
 * Data satu section /api/widgets/summary untuk widget berdata. Polling 60 dtk lewat useWidgetPolling (hanya bila `active`), muat pertama segera saat aktif,
 * penjaga urutan respons (hanya respons terbaru yang dipakai), data lama dipertahankan bila refresh gagal (failed = true), section tanpa izin -> 'forbidden'.
 * `domains` (maks 2): revisi data-sync domain itu berubah SETELAH mount -> muat ulang senyap sekali (tanpa spinner); di Klasik revisi tetap 0 (no-op).
 */
export function useWidgetSummary<T>(
  section: string, creds: string, active: boolean, domains: readonly [DataDomain, DataDomain?],
  opts: { query?: string; pollMs?: number } = {},
): SummaryState<T> {
  const query = opts.query ?? '';
  const pollMs = opts.pollMs ?? SUMMARY_POLL_MS;
  // `key` = parameter data yang sedang ditampilkan (mis. rentang tanggal agenda): data milik query lain TIDAK ditampilkan untuk query baru (jadi 'loading' sampai tiba).
  const [state, setState] = useState<{ key: string; status: SummaryStatus; data: T | null; failed: boolean }>({ key: query, status: 'loading', data: null, failed: false });
  const seq = useRef(0);

  const run = useCallback(async (signal: AbortSignal | undefined, isLatest: (() => boolean) | undefined) => {
    const mine = ++seq.current;
    const key = query;
    const ok = () => mine === seq.current && (isLatest ? isLatest() : true);
    const fail = () => { if (ok()) setState(s => (s.key === key ? (s.failed ? s : { ...s, failed: true }) : { key, status: 'loading', data: null, failed: true })); };
    try {
      const r = await fetch(`/api/widgets/summary?sections=${encodeURIComponent(section)}${query}`, { headers: { 'x-admin-auth': creds }, signal });
      if (!r.ok) { fail(); return; }
      const body = await r.json() as { sections?: Record<string, unknown> };
      const part = body.sections?.[section] as (Record<string, unknown> & { forbidden?: boolean; error?: boolean }) | undefined;
      if (!ok()) return;
      if (!part || part.error) { fail(); return; }
      if (part.forbidden) { setState({ key, status: 'forbidden', data: null, failed: false }); return; }
      setState({ key, status: 'ready', data: part as unknown as T, failed: false });
    } catch { fail(); }
  }, [section, creds, query]);

  useWidgetPolling(ctx => run(ctx.signal, ctx.isLatest), pollMs, active);

  // Data berubah di jendela lain: muat ulang segera (hanya bila terlihat; saat aktif kembali polling memuat segera).
  const r1 = useDataRevision(domains[0]);
  const r2 = useDataRevision(domains[1] ?? domains[0]);
  const rev = r1 + (domains[1] ? r2 : 0);
  const seen = useRef(rev);
  const runRef = useRef(run);
  useEffect(() => { runRef.current = run; });
  useEffect(() => {
    if (rev === seen.current) return;
    seen.current = rev;
    if (active) void runRef.current(undefined, undefined);
  }, [rev, active]);

  // Parameter data berubah (mis. bulan kalender diganti): muat segera (polling baru berikutnya menunggu interval).
  const seenQuery = useRef(query);
  useEffect(() => {
    if (query === seenQuery.current) return;
    seenQuery.current = query;
    if (active) void runRef.current(undefined, undefined);
  }, [query, active]);

  const reload = useCallback(() => { void run(undefined, undefined); }, [run]);
  const stale = state.key !== query;   // state milik query sebelumnya
  return stale ? { status: 'loading', data: null, failed: false, reload } : { status: state.status, data: state.data, failed: state.failed, reload };
}

export type { AgendaDue } from '@/lib/agenda';
export const AGENDA_POLL_MS = 5 * 60_000;

export type AgendaStatus = 'loading' | 'ok' | 'forbidden' | 'error';

/**
 * Agenda jatuh tempo (piutang Mitra + hutang pemasok) untuk rentang tanggal [from, to] (YYYY-MM-DD, WIB, maks 62 hari; lihat src/lib/agenda.ts).
 * Polling 5 menit hanya saat `active`; muat segera saat from/to berubah (data rentang lama tidak ditampilkan untuk rentang baru); respons usang diabaikan;
 * data lama dipertahankan bila refresh gagal (status tetap 'ok'); gagal sebelum ada data -> 'error' (items []); tanpa izin ke keduanya -> 'forbidden'.
 * Menyegar segera saat Mitra ('consignment') atau pembelian/hutang bahan baku ('procurement') berubah di jendela lain; di Klasik no-op.
 * `creds` = header auth ('x-admin-auth'), sama seperti WidgetProps.creds.
 */
export function useAgenda(from: string, to: string, active: boolean, creds: string): { items: AgendaDue[]; status: AgendaStatus; failed: boolean } {
  const s = useWidgetSummary<{ items: AgendaDue[] }>('agenda', creds, active, ['consignment', 'procurement'], {
    query: `&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, pollMs: AGENDA_POLL_MS,
  });
  if (s.status === 'forbidden') return { items: [], status: 'forbidden', failed: false };
  if (s.data) return { items: s.data.items, status: 'ok', failed: s.failed };
  return { items: [], status: s.failed ? 'error' : 'loading', failed: s.failed };
}
