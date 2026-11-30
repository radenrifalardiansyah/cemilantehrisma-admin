'use client';

import type { ReactNode } from 'react';
import { AlertTriangle, Lock } from 'lucide-react';
import type { SummaryState } from './use-widget-summary';

// Kerangka keadaan untuk widget berdata: skeleton ringan, tanpa akses, gagal sebelum ada data, dan penanda kecil "gagal memuat" bila refresh gagal
// tetapi data lama masih ada. Semua teks dalam Bahasa Indonesia; elemen klik di dalam widget adalah <button> (tidak memulai seret kartu).
export function WidgetStates<T>({ s, label, children }: { s: SummaryState<T>; label: string; children: (data: T) => ReactNode }) {
  if (s.status === 'forbidden') return <p className="dsk-wg-note-msg"><Lock size={14} aria-hidden="true" /> Tidak ada akses</p>;
  if (s.status === 'loading' || !s.data) {
    if (s.failed) {
      return (
        <div className="dsk-wg-note-msg" role="status">
          <AlertTriangle size={14} aria-hidden="true" /> Gagal memuat {label}
          <button type="button" className="dsk-wg-retry" onClick={s.reload}>Coba lagi</button>
        </div>
      );
    }
    return <div className="dsk-wg-skel" role="status" aria-label={`Memuat ${label}`}><i /><i /><i /></div>;
  }
  return (
    <>
      {children(s.data)}
      {s.failed && <span className="dsk-wg-stale" role="status" title="Pembaruan terakhir gagal; data lama masih ditampilkan"><AlertTriangle size={11} aria-hidden="true" /> gagal memuat</span>}
    </>
  );
}
