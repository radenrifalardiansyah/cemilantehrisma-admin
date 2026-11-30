'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { holidaysInRange } from '@/lib/holidays-id';
import type { WidgetProps } from './registry';
import { useAgenda } from './use-widget-summary';

export const MAX_NOTES = 40;
export const MAX_NOTE_LEN = 80;
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const MON_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const WEEKDAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

export interface AgendaNote { id: string; date: string; text: string }
export interface CalDay { iso: string; day: number; inMonth: boolean; sunday: boolean }

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m0: number, d: number) => { const t = new Date(Date.UTC(y, m0, d)); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`; };
export const addDaysISO = (s: string, n: number) => { const [y, m, d] = s.split('-').map(Number); return iso(y, m - 1, d + n); };
/** Tanggal hari ini di WIB (YYYY-MM-DD). */
export const todayWib = (now: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/** 42 sel (6 minggu), Senin pertama. m0 = bulan 0-11. */
export function monthGrid(year: number, m0: number): CalDay[] {
  const first = new Date(Date.UTC(year, m0, 1));
  const lead = (first.getUTCDay() + 6) % 7;   // Senin = 0
  return Array.from({ length: 42 }, (_, i) => {
    const t = new Date(Date.UTC(year, m0, 1 - lead + i));
    return { iso: iso(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()), day: t.getUTCDate(), inMonth: t.getUTCMonth() === m0, sunday: t.getUTCDay() === 0 };
  });
}

const longDate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  const wd = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${wd}, ${d} ${MONTHS[m - 1]} ${y}`;
};
const shortDate = (s: string) => { const [, m, d] = s.split('-').map(Number); return `${d} ${MON_SHORT[m - 1]}`; };
const notesOf = (config: WidgetProps['config']): AgendaNote[] => (Array.isArray(config.notes) ? (config.notes as AgendaNote[]) : []);

interface Entry { key: string; date: string; kind: 'holiday' | 'due' | 'note'; text: string; tab?: string; overdue?: boolean; noteId?: string; late?: boolean }

// Kalender bulanan + agenda: libur nasional/cuti bersama (statis), jatuh tempo piutang/hutang (useAgenda), dan catatan sendiri (config.notes).
export default function CalendarWidget({ size, config, onConfigChange, active, creds, openTab }: WidgetProps) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(new Date()), 60_000);
    const first = setTimeout(() => setNow(new Date()), 0);
    return () => { clearInterval(id); clearTimeout(first); };
  }, [active]);
  const today = todayWib(now);
  const [ty, tm] = today.split('-').map(Number);
  const [view, setView] = useState({ y: ty, m: tm - 1 });
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const gridRef = useRef<HTMLDivElement>(null);
  const focusIso = useRef<string | null>(null);

  const cells = useMemo(() => monthGrid(view.y, view.m), [view]);
  const agendaFrom = selected ?? today;
  const agendaTo = selected ?? addDaysISO(today, 30);
  // Satu permintaan agenda untuk grid + daftar; API membatasi rentang 62 hari, jadi bila bulan yang dilihat jauh dari agenda, hanya rentang grid yang dimuat.
  const uFrom = cells[0].iso < agendaFrom ? cells[0].iso : agendaFrom;
  const uTo = cells[41].iso > agendaTo ? cells[41].iso : agendaTo;
  const fits = Date.parse(uTo) - Date.parse(uFrom) <= 61 * 86_400_000;
  const from = fits ? uFrom : cells[0].iso;
  const to = fits ? uTo : cells[41].iso;
  const agenda = useAgenda(from, to, active, creds);
  const unavailable = agenda.status === 'forbidden' || agenda.status === 'error';
  const notes = notesOf(config);

  const entries = useMemo<Entry[]>(() => {
    const out: Entry[] = holidaysInRange(from, to).map(h => ({ key: `h${h.date}${h.name}`, date: h.date, kind: 'holiday', text: h.kind === 'cuti-bersama' ? `Cuti bersama: ${h.name}` : h.name }));
    if (!unavailable) for (const [i, a] of agenda.items.entries()) {
      // Butir gabungan "... lewat jatuh tempo (N ...)" (bertanggal awal rentang): peringatan di atas agenda, bukan titik pada tanggal itu.
      const late = a.overdue && /lewat jatuh tempo/i.test(a.title);
      out.push({ key: `d${i}${a.date}${a.title}`, date: a.date, kind: 'due', text: late ? a.title : `${a.kind === 'receivable' ? 'Piutang' : 'Hutang'}: ${a.title}`, tab: a.tab, overdue: a.overdue, late });
    }
    for (const n of notes) out.push({ key: `n${n.id}`, date: n.date, kind: 'note', text: n.text, noteId: n.id });
    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }, [from, to, agenda.items, unavailable, notes]);

  const dots = useMemo(() => {
    const m = new Map<string, Set<Entry['kind']>>();
    for (const e of entries) { if (e.late) continue; if (!m.has(e.date)) m.set(e.date, new Set()); m.get(e.date)!.add(e.kind); }
    return m;
  }, [entries]);
  // Titik hanya untuk tanggal di grid; daftar agenda = rentang agenda (tanggal terpilih, atau 30 hari ke depan; yang sudah lewat tidak dimuat).
  const list = [...entries.filter(e => e.late && !selected), ...entries.filter(e => !e.late && e.date >= agendaFrom && e.date <= agendaTo)];
  const limit = size === 't' ? 4 : 3;

  const go = (delta: number) => { setView(v => { const t = new Date(Date.UTC(v.y, v.m + delta, 1)); return { y: t.getUTCFullYear(), m: t.getUTCMonth() }; }); };
  const goToday = () => { setView({ y: ty, m: tm - 1 }); setSelected(null); };
  const isThisMonth = view.y === ty && view.m === tm - 1;

  useEffect(() => {
    if (!focusIso.current) return;
    gridRef.current?.querySelector<HTMLElement>(`[data-date="${focusIso.current}"]`)?.focus();
    focusIso.current = null;
  });
  const onKey = (e: KeyboardEvent<HTMLElement>, cur: string) => {
    const delta = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' ? -7 : e.key === 'ArrowDown' ? 7 : 0;
    if (!delta || e.altKey) return;
    e.preventDefault(); e.stopPropagation();
    const next = addDaysISO(cur, delta);
    const [y, m] = next.split('-').map(Number);
    setView({ y, m: m - 1 });
    focusIso.current = next;
    setSelected(next);
  };

  const addNote = () => {
    const text = draft.trim().slice(0, MAX_NOTE_LEN);
    if (!text || notes.length >= MAX_NOTES) return;
    const id = Math.random().toString(36).slice(2, 10);
    onConfigChange({ notes: [...notes, { id, date: selected ?? today, text }] });
    setDraft(''); setAdding(false);
  };
  const removeNote = (id: string) => onConfigChange({ notes: notes.filter(n => n.id !== id) });
  const full = notes.length >= MAX_NOTES;
  const tabbable = selected && cells.some(c => c.iso === selected) ? selected : cells.some(c => c.iso === today) ? today : cells.find(c => c.inMonth)!.iso;

  return (
    <div className="dsk-wg-cal" data-size={size}>
      <div className="dsk-wg-cmain">
        <div className="dsk-wg-cbar">
          <b>{MONTHS[view.m]} {view.y}</b>
          <button type="button" disabled={isThisMonth && !selected} onClick={goToday}>Hari ini</button>
          <button type="button" aria-label="Bulan sebelumnya" onClick={() => go(-1)}><ChevronLeft size={14} aria-hidden="true" /></button>
          <button type="button" aria-label="Bulan berikutnya" onClick={() => go(1)}><ChevronRight size={14} aria-hidden="true" /></button>
        </div>
        <div className="dsk-wg-cgrid wd" aria-hidden="true">
          {WEEKDAYS.map((d, i) => <span key={d} className="dsk-wg-wd" data-sun={i === 6 ? 'true' : undefined}>{d}</span>)}
        </div>
        <div className="dsk-wg-cgrid" ref={gridRef} role="grid" aria-label={`${MONTHS[view.m]} ${view.y}`}>
          {cells.map(c => {
            const k = dots.get(c.iso);
            const isToday = c.iso === today;
            return (
              <button key={c.iso} type="button" role="gridcell" className="dsk-wg-day" data-date={c.iso} data-out={c.inMonth ? undefined : 'true'} data-sun={c.sunday ? 'true' : undefined}
                data-today={isToday ? 'true' : undefined} data-selected={selected === c.iso ? 'true' : undefined} aria-current={isToday ? 'date' : undefined} aria-selected={selected === c.iso}
                aria-label={`${longDate(c.iso)}${k ? `, ada agenda` : ''}`} tabIndex={c.iso === tabbable ? 0 : -1}
                onClick={() => { setSelected(s => (s === c.iso ? null : c.iso)); if (!c.inMonth) { const [y, m] = c.iso.split('-').map(Number); setView({ y, m: m - 1 }); } }}
                onKeyDown={e => onKey(e, c.iso)}>
                {c.day}
                {k && <span className="dsk-wg-dots" aria-hidden="true">{(['holiday', 'due', 'note'] as const).filter(x => k.has(x)).map(x => <i key={x} data-k={x} />)}</span>}
              </button>
            );
          })}
        </div>
      </div>
      <section className="dsk-wg-agenda" aria-label="Agenda mendatang">
        <div className="dsk-wg-ahead">{selected ? `Agenda ${shortDate(selected)}` : 'Agenda mendatang'}</div>
        {list.length === 0
          ? <p className="dsk-wg-amsg">Tidak ada agenda</p>
          : (
            <ul className="dsk-wg-alist">
              {list.slice(0, limit).map(e => {
                const inner = (<>
                  <span className="dt">{e.late ? '!' : shortDate(e.date)}</span>
                  <span className="dsk-wg-dot" style={{ width: 6, height: 6, background: e.kind === 'holiday' ? '#FF6B6B' : e.kind === 'due' ? '#F5B942' : '#7CC4FF' }} aria-hidden="true" />
                  <span className="tx" title={e.text}>{e.text}</span>
                  {e.overdue && !e.late && <span className="od">Lewat</span>}
                </>);
                return (
                  <li key={e.key}>
                    {e.tab
                      ? <button type="button" className="dsk-wg-aitem" onClick={() => openTab(e.tab!)}>{inner}</button>
                      : (
                        <div className="dsk-wg-aitem">
                          {inner}
                          {e.noteId && <button type="button" className="del" aria-label={`Hapus catatan ${e.text}`} onClick={() => removeNote(e.noteId!)}><X size={12} aria-hidden="true" /></button>}
                        </div>
                      )}
                  </li>
                );
              })}
              {list.length > limit && <li className="dsk-wg-amsg">+{list.length - limit} agenda lainnya</li>}
            </ul>
          )}
        {unavailable && <p className="dsk-wg-amsg">Jatuh tempo tidak tersedia</p>}
        {!unavailable && agenda.failed && <p className="dsk-wg-amsg" role="status">Gagal memuat jatuh tempo (data lama)</p>}
        {adding ? (
          <div className="dsk-wg-add">
            <input autoFocus value={draft} maxLength={MAX_NOTE_LEN} placeholder={`Catatan ${shortDate(selected ?? today)}`} aria-label="Teks catatan" onChange={e => setDraft(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') addNote(); else if (e.key === 'Escape') { e.stopPropagation(); setAdding(false); setDraft(''); } }} />
          </div>
        ) : (
          <button type="button" className="dsk-wg-addbtn" disabled={full} onClick={() => setAdding(true)}>+ Tambah catatan</button>
        )}
        {full && <p className="dsk-wg-amsg">Maksimal {MAX_NOTES} catatan</p>}
        <div className="dsk-wg-leg" aria-label="Legenda">
          <span><i data-k="holiday" /> Libur</span><span><i data-k="due" /> Jatuh tempo</span><span><i data-k="note" /> Catatan</span>
        </div>
      </section>
    </div>
  );
}
