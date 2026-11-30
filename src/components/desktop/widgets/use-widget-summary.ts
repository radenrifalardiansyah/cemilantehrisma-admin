'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useDataRevision, type DataDomain } from '@/lib/data-sync';
import { useWidgetPolling } from './use-widget-polling';

export const SUMMARY_POLL_MS = 60_000;

export type SummaryStatus = 'loading' | 'ready' | 'forbidden';
export interface SummaryState<T> { status: SummaryStatus; data: T | null; /** refresh terakhir gagal (data lama tetap tampil) */ failed: boolean; reload: () => void }

/**
 * Data satu section /api/widgets/summary untuk widget berdata. Polling 60 dtk lewat useWidgetPolling (hanya bila `active`), muat pertama segera saat aktif,
 * penjaga urutan respons (hanya respons terbaru yang dipakai), data lama dipertahankan bila refresh gagal (failed = true), section tanpa izin -> 'forbidden'.
 * `domains` (maks 2): revisi data-sync domain itu berubah SETELAH mount -> muat ulang senyap sekali (tanpa spinner); di Klasik revisi tetap 0 (no-op).
 */
export function useWidgetSummary<T>(section: string, creds: string, active: boolean, domains: readonly [DataDomain, DataDomain?]): SummaryState<T> {
  const [state, setState] = useState<{ status: SummaryStatus; data: T | null; failed: boolean }>({ status: 'loading', data: null, failed: false });
  const seq = useRef(0);

  const run = useCallback(async (signal: AbortSignal | undefined, isLatest: (() => boolean) | undefined) => {
    const mine = ++seq.current;
    const ok = () => mine === seq.current && (isLatest ? isLatest() : true);
    const fail = () => { if (ok()) setState(s => (s.failed ? s : { ...s, failed: true })); };
    try {
      const r = await fetch(`/api/widgets/summary?sections=${encodeURIComponent(section)}`, { headers: { 'x-admin-auth': creds }, signal });
      if (!r.ok) { fail(); return; }
      const body = await r.json() as { sections?: Record<string, unknown> };
      const part = body.sections?.[section] as (Record<string, unknown> & { forbidden?: boolean; error?: boolean }) | undefined;
      if (!ok()) return;
      if (!part || part.error) { fail(); return; }
      if (part.forbidden) { setState({ status: 'forbidden', data: null, failed: false }); return; }
      setState({ status: 'ready', data: part as unknown as T, failed: false });
    } catch { fail(); }
  }, [section, creds]);

  useWidgetPolling(ctx => run(ctx.signal, ctx.isLatest), SUMMARY_POLL_MS, active);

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

  const reload = useCallback(() => { void run(undefined, undefined); }, [run]);
  return { ...state, reload };
}
