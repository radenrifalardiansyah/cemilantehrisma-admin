'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useDataRevision, type DataDomain } from '@/lib/data-sync';
import type { AgendaDue } from '@/lib/agenda';
import { useWidgetPolling } from './use-widget-polling';
import { isUserActive, subscribeUserActive } from '@/lib/user-activity';

// Widget tanpa parameter (sales, orders, lowstock, wallets) memakai SATU poller bersama per sesi: satu request /api/widgets/summary?sections=a,b,c
// tiap SUMMARY_POLL_MS untuk semua section yang widget-nya sedang tampil, bukan satu request per widget per menit. Ini menghemat Fluid Active CPU
// Vercel (setiap pemanggilan fungsi punya biaya dasar). Data berubah di jendela lain tetap muncul segera lewat data-sync (muat ulang senyap section itu).
export const SUMMARY_POLL_MS = 2 * 60_000;
const SUMMARY_TIMEOUT_MS = 15_000;

export type SummaryStatus = 'loading' | 'ready' | 'forbidden';
export interface SummaryState<T> { status: SummaryStatus; data: T | null; /** refresh terakhir gagal (data lama tetap tampil) */ failed: boolean; reload: () => void }

type SectionResult = { kind: 'data'; part: unknown } | { kind: 'forbidden' } | { kind: 'fail' };
type Listener = (r: SectionResult) => void;

/**
 * Poller bersama untuk satu `creds`. Polling hanya saat ada pelanggan DAN pengguna sedang memakai admin (user-activity.ts). Setiap section mencatat
 * kapan terakhir diminta (`askedAt`); putaran berikutnya dijadwalkan dari section paling basi, dan satu putaran selalu meminta SEMUA section
 * pelanggan sekaligus. Hasil terakhir per section disimpan (`cache`) dan diberikan segera ke widget yang (kembali) berlangganan, jadi membuka lagi
 * widget tidak memicu request bila datanya belum basi. Penjaga urutan per section: hanya respons dari request terbaru untuk section itu yang dipakai.
 */
class SummaryHub {
  private subs = new Map<number, { section: string; listener: Listener }>();
  private cache = new Map<string, SectionResult>();
  private askedAt = new Map<string, number>();
  private latest = new Map<string, number>();
  private inflight = new Map<AbortController, { id: number; sections: string[]; stopped: boolean }>();
  private pending = new Set<string>();
  private flushQueued = false;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private unsubActive: (() => void) | null = null;
  private seq = 0;
  private nextId = 0;

  constructor(private readonly creds: string) {}

  subscribe(section: string, listener: Listener): () => void {
    const id = ++this.nextId;
    this.subs.set(id, { section, listener });
    const cached = this.cache.get(section);
    if (cached) listener(cached);
    if (!this.unsubActive) this.unsubActive = subscribeUserActive(() => this.sync());
    this.reschedule();
    return () => {
      this.subs.delete(id);
      if (this.subs.size === 0) this.shutdown();
    };
  }

  /** Muat ulang section ini segera. Permintaan dalam commit React yang sama (mis. satu bump data-sync ke beberapa widget) digabung jadi satu request. */
  refresh(section: string) {
    this.pending.add(section);
    if (this.flushQueued) return;
    this.flushQueued = true;
    queueMicrotask(() => this.flush());
  }

  private sections(): string[] { return [...new Set([...this.subs.values()].map(s => s.section))]; }

  private running(): boolean { return this.subs.size > 0 && isUserActive(); }

  private sync() {
    if (this.running()) { if (!this.pollTimer) this.reschedule(); }
    else this.stop();
  }

  private reschedule() {
    if (this.pollTimer) { clearTimeout(this.pollTimer); this.pollTimer = null; }
    if (!this.running()) return;
    const oldest = Math.min(...this.sections().map(s => this.askedAt.get(s) ?? 0));
    const wait = Math.max(0, SUMMARY_POLL_MS - (Date.now() - oldest));
    this.pollTimer = setTimeout(() => this.poll(), wait);
  }

  private poll() {
    this.pollTimer = null;
    const secs = this.sections();
    if (secs.length > 0) void this.load(secs);
    this.reschedule();
  }

  private flush() {
    this.flushQueued = false;
    const secs = [...this.pending].filter(s => this.sections().includes(s));
    this.pending.clear();
    if (secs.length > 0) void this.load(secs);
  }

  private stop() {
    if (this.pollTimer) { clearTimeout(this.pollTimer); this.pollTimer = null; }
    for (const [c, info] of this.inflight) {
      // Dibatalkan sebelum datanya tiba: tandai basi supaya dimuat segera saat aktif lagi.
      info.stopped = true;
      for (const s of info.sections) if (this.latest.get(s) === info.id) this.askedAt.set(s, 0);
      c.abort();
    }
  }

  private shutdown() {
    this.stop();
    this.pending.clear();
    this.unsubActive?.();
    this.unsubActive = null;
  }

  private deliver(section: string, id: number, r: SectionResult) {
    if (this.latest.get(section) !== id) return;
    if (r.kind !== 'fail') this.cache.set(section, r);
    for (const sub of [...this.subs.values()]) if (sub.section === section) sub.listener(r);
  }

  private async load(sections: string[]) {
    const id = ++this.seq;
    const now = Date.now();
    for (const s of sections) { this.latest.set(s, id); this.askedAt.set(s, now); }
    const c = new AbortController();
    const info = { id, sections, stopped: false };
    this.inflight.set(c, info);
    const timeout = setTimeout(() => c.abort(), SUMMARY_TIMEOUT_MS);
    const failAll = () => { if (!info.stopped) for (const s of sections) this.deliver(s, id, { kind: 'fail' }); };
    try {
      const r = await fetch(`/api/widgets/summary?sections=${encodeURIComponent(sections.join(','))}`, { headers: { 'x-admin-auth': this.creds }, signal: c.signal });
      if (!r.ok) { failAll(); return; }
      const body = await r.json() as { sections?: Record<string, unknown> };
      if (info.stopped) return;
      for (const s of sections) {
        const part = body.sections?.[s] as (Record<string, unknown> & { forbidden?: boolean; error?: boolean }) | undefined;
        if (!part || part.error) this.deliver(s, id, { kind: 'fail' });
        else if (part.forbidden) this.deliver(s, id, { kind: 'forbidden' });
        else this.deliver(s, id, { kind: 'data', part });
      }
    } catch {
      failAll();
    } finally {
      clearTimeout(timeout);
      this.inflight.delete(c);
    }
  }
}

const hubs = new Map<string, SummaryHub>();
function getHub(creds: string): SummaryHub {
  let h = hubs.get(creds);
  if (!h) { h = new SummaryHub(creds); hubs.set(creds, h); }
  return h;
}

/** Hanya untuk tes: buang semua hub (cache dan timer). */
export function resetSummaryHubsForTests() { hubs.clear(); }

/**
 * Data satu section /api/widgets/summary untuk widget berdata, lewat poller bersama (lihat SummaryHub). Hanya berlangganan saat `active`.
 * Data lama dipertahankan bila refresh gagal (failed = true); section tanpa izin -> 'forbidden'.
 * `domains` (maks 2): revisi data-sync domain itu berubah SETELAH mount -> muat ulang senyap section ini (tanpa spinner); di Klasik revisi tetap 0 (no-op).
 */
export function useWidgetSummary<T>(section: string, creds: string, active: boolean, domains: readonly [DataDomain, DataDomain?]): SummaryState<T> {
  const [state, setState] = useState<{ status: SummaryStatus; data: T | null; failed: boolean }>({ status: 'loading', data: null, failed: false });

  useEffect(() => {
    if (!active) return;
    return getHub(creds).subscribe(section, r => setState(s => {
      if (r.kind === 'data') return { status: 'ready', data: r.part as T, failed: false };
      if (r.kind === 'forbidden') return { status: 'forbidden', data: null, failed: false };
      return s.failed ? s : { ...s, failed: true };
    }));
  }, [section, creds, active]);

  const r1 = useDataRevision(domains[0]);
  const r2 = useDataRevision(domains[1] ?? domains[0]);
  const rev = r1 + (domains[1] ? r2 : 0);
  const seen = useRef(rev);
  useEffect(() => {
    if (rev === seen.current) return;
    seen.current = rev;
    if (active) getHub(creds).refresh(section);
  }, [rev, active, creds, section]);

  const reload = useCallback(() => { getHub(creds).refresh(section); }, [creds, section]);
  return { ...state, reload };
}

/**
 * Data satu section /api/widgets/summary BERPARAMETER (saat ini hanya agenda, dengan from/to) untuk satu widget. Polling `pollMs` lewat useWidgetPolling
 * (hanya bila `active`), muat pertama segera saat aktif,
 * penjaga urutan respons (hanya respons terbaru yang dipakai), data lama dipertahankan bila refresh gagal (failed = true), section tanpa izin -> 'forbidden'.
 * `domains` (maks 2): revisi data-sync domain itu berubah SETELAH mount -> muat ulang senyap sekali (tanpa spinner); di Klasik revisi tetap 0 (no-op).
 */
function useQueryWidgetSummary<T>(
  section: string, creds: string, active: boolean, domains: readonly [DataDomain, DataDomain?],
  opts: { query: string; pollMs: number },
): SummaryState<T> {
  const { query, pollMs } = opts;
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
  const s = useQueryWidgetSummary<{ items: AgendaDue[] }>('agenda', creds, active, ['consignment', 'procurement'], {
    query: `&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, pollMs: AGENDA_POLL_MS,
  });
  if (s.status === 'forbidden') return { items: [], status: 'forbidden', failed: false };
  if (s.data) return { items: s.data.items, status: 'ok', failed: s.failed };
  return { items: [], status: s.failed ? 'error' : 'loading', failed: s.failed };
}
