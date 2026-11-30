'use client';

import { useEffect, useMemo, useState } from 'react';
import { Bell, ChevronDown, ChevronUp, Moon, Palette, Search, Sun, Sunrise, Sunset } from 'lucide-react';
import { formatAgo, useRecentTabs } from '@/lib/recent-tabs';
import AppTile from '../AppTile';
import { clockParts } from './ClockWidget';
import type { WidgetProps } from './registry';

export type DayPart = 'pagi' | 'siang' | 'sore' | 'malam';

/** Jam WIB (0-23) dari Date. */
export function wibHour(now: Date): number {
  return Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Jakarta' }).format(now)) % 24;
}
/** Pagi 04-10, siang 11-14, sore 15-17, malam 18-03 (WIB). */
export function dayPart(hour: number): DayPart {
  if (hour >= 4 && hour <= 10) return 'pagi';
  if (hour >= 11 && hour <= 14) return 'siang';
  if (hour >= 15 && hour <= 17) return 'sore';
  return 'malam';
}
/** Nama depan berhuruf kapital di awal ("rifal.admin" -> "Rifal"); kosong bila tak ada. */
// Gelar/sebutan di depan nama yang dilewati saat mengambil nama depan ("Rd Rifal Ardiansyah" -> "Rifal").
const HONORIFICS = new Set(['rd', 'raden', 'r', 'dr', 'drs', 'dra', 'ir', 'h', 'hj', 'haji', 'hajjah', 'prof', 'ust', 'ustadz', 'ustadzah', 'kh', 'pak', 'bapak', 'bu', 'ibu', 'mas', 'mbak', 'kang', 'teh', 'bang', 'kak']);
export function firstName(name?: string): string {
  const parts = (name ?? '').trim().split(/[\s._-]+/).filter(Boolean);
  const w = parts.find(p => !HONORIFICS.has(p.toLowerCase().replace(/\.$/, ''))) ?? parts[0] ?? '';
  return w ? w[0].toUpperCase() + w.slice(1) : '';
}
const ICONS = { pagi: Sunrise, siang: Sun, sore: Sunset, malam: Moon } as const;

// Kartu sambutan: jam besar HH:mm (diperbarui tiap menit, hanya saat active), tanggal WIB, sapaan sesuai waktu, nama toko, tiga tombol ikon,
// dan "Lanjutkan pekerjaan" (terakhir dibuka dari useRecentTabs; lipat disimpan di state sesi saja). Nama/menu/aksi datang dari `env`.
export default function WelcomeWidget({ size, active, openTab, env }: WidgetProps) {
  const [now, setNow] = useState(() => new Date());
  const [folded, setFolded] = useState(false);
  useEffect(() => {
    if (!active) return;
    let t: ReturnType<typeof setTimeout>;
    const tick = () => { const d = new Date(); setNow(d); t = setTimeout(tick, 60_000 - (d.getTime() % 60_000)); };
    const first = setTimeout(() => setNow(new Date()), 0);   // segarkan segera saat kembali aktif
    t = setTimeout(tick, 60_000 - (Date.now() % 60_000));
    return () => { clearTimeout(first); clearTimeout(t); };
  }, [active]);

  const username = env?.username;
  const { recent } = useRecentTabs(username);
  const max = size === 't' ? 4 : 3;
  const rows = useMemo(() => recent.flatMap(r => { const m = env?.lookup(r.tab); return m ? [{ ...r, ...m }] : []; }).slice(0, max), [recent, env, max]);

  const p = clockParts(now);
  const part = dayPart(wibHour(now));
  const Icon = ICONS[part];
  const name = firstName(env?.displayName || username);
  const greeting = name ? `Selamat ${part}, ${name}` : 'Selamat datang';

  return (
    <div className="dsk-wg-welcome" data-size={size}>
      <div className="dsk-wg-wtop">
        <div>
          <div className="dsk-wg-time" aria-label="Jam">{p.time}</div>
          <div className="dsk-wg-date">{p.date}</div>
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="dsk-wg-greet"><Icon size={16} aria-hidden="true" /><span>{greeting}</span></div>
          {env?.storeName && <div className="dsk-wg-store">{env.storeName}</div>}
        </div>
        <div className="dsk-wg-actions">
          <button type="button" className="dsk-wg-ibtn" aria-label="Notifikasi" title="Notifikasi" onClick={() => openTab('notifications')}><Bell size={16} aria-hidden="true" /></button>
          {env?.openSearch && <button type="button" className="dsk-wg-ibtn" aria-label="Cari menu" title="Cari menu" onClick={env.openSearch}><Search size={16} aria-hidden="true" /></button>}
          {env?.openAppearance && <button type="button" className="dsk-wg-ibtn" aria-label="Personalisasi" title="Personalisasi" onClick={env.openAppearance}><Palette size={16} aria-hidden="true" /></button>}
        </div>
      </div>
      <section className="dsk-wg-recent" aria-label="Lanjutkan pekerjaan">
        <div className="dsk-wg-rhead">
          Lanjutkan pekerjaan
          <button type="button" className="dsk-wg-tbtn" aria-expanded={!folded} onClick={() => setFolded(f => !f)}>
            {folded ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronUp size={12} aria-hidden="true" />} {folded ? 'Tampilkan' : 'Sembunyikan'}
          </button>
        </div>
        {!folded && (rows.length === 0
          ? <p className="dsk-wg-hint">Belum ada menu yang dibuka</p>
          : (
            <ul className="dsk-wg-ritems">
              {rows.map(r => (
                <li key={r.tab}>
                  <button type="button" className="dsk-wg-ritem" onClick={() => openTab(r.tab)} aria-label={`${r.label}, ${formatAgo(r.ts, now.getTime())}`}>
                    <AppTile Icon={r.Icon} color={r.color} />
                    <span className="nm">{r.label}</span>
                    <span className="ago">{formatAgo(r.ts, now.getTime())}</span>
                  </button>
                </li>
              ))}
            </ul>
          ))}
      </section>
    </div>
  );
}
