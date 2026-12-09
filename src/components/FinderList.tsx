'use client';

import { Fragment, type CSSProperties, type ReactNode } from 'react';
import type { ListChrome } from '@/lib/ListChromeContext';

// Daftar bergaya Finder (tampilan Daftar) / Explorer (Detail) untuk jendela Desktop. Hanya dirender tab pilot saat
// useFinderList() tidak null; di luar itu tab memakai markup lamanya. Definisi kolom + renderer sel disuplai tab
// (handler, tooltip, dan state tetap milik tab, tidak disalin). Gaya di desktop.css (.fl-*).
// Kolom disembunyikan bertahap lewat container query pada lebar daftar: 'lg' hilang di bawah 760px, 'md' di bawah 560px.

export interface FinderColumn<T> {
  key: string;
  /** Teks header. Kosong (kolom pilih/aksi) tetap diberi label sr-only lewat srLabel. */
  header?: string;
  /** Label untuk pembaca layar bila header visual kosong. */
  srLabel?: string;
  /** Lebar trek grid CSS, mis. '32px', '90px', 'minmax(160px, 1fr)'. */
  width: string;
  align?: 'right';
  hideBelow?: 'lg' | 'md';
  cell: (row: T, index: number) => ReactNode;
  /** Sel total di footer, sejajar di bawah kolom ini (grid yang sama dengan baris). Kolom tanpa footer = sel kosong. */
  footer?: ReactNode;
}

interface Props<T> {
  label: string;
  style: Exclude<ListChrome, null>;
  rows: readonly T[];
  rowKey: (row: T) => string;
  columns: readonly FinderColumn<T>[];
  /** `edge`: warna garis vertikal 3px di tepi kiri baris (mis. hijau untuk aktif, seperti kartu Klasik). */
  rowState?: (row: T) => { selected?: boolean; dim?: boolean; edge?: string };
  /** Isi tambahan selebar baris di bawah sebuah baris (mis. detail yang dibuka). */
  detail?: (row: T) => ReactNode;
  /** Baris total/ringkasan selebar tabel di dasar kartu daftar. Bila ada kolom dengan `footer`, footer per kolom dipakai (sejajar kolom) dan prop ini diabaikan. */
  footer?: ReactNode;
}

const tracks = (cols: readonly { width: string }[]) => cols.map(c => c.width).join(' ');

export default function FinderList<T>({ label, style, rows, rowKey, columns, rowState, detail, footer }: Props<T>) {
  const vars = {
    '--fl-cols': tracks(columns),
    '--fl-cols-lg': tracks(columns.filter(c => c.hideBelow !== 'lg')),
    '--fl-cols-md': tracks(columns.filter(c => !c.hideBelow)),
  } as CSSProperties;
  const hasColFooter = columns.some(c => c.footer != null);
  const cls = (c: FinderColumn<T>) => `fl-cell${c.align === 'right' ? ' fl-r' : ''}${c.hideBelow ? ` fl-hide-${c.hideBelow}` : ''}`;
  return (
    <div className="fl-list" data-style={style} role="table" aria-label={label} aria-rowcount={rows.length + 1 + (hasColFooter || footer ? 1 : 0)} style={vars}>
      <div className="fl-head" role="row">
        {columns.map(c => (
          <div key={c.key} role="columnheader" className={cls(c)}>
            {c.header ?? <span className="dsk-sr">{c.srLabel}</span>}
          </div>
        ))}
      </div>
      {rows.map((row, i) => {
        const st = rowState?.(row);
        const extra = detail?.(row);
        return (
          <Fragment key={rowKey(row)}>
            <div className="fl-row" role="row" data-selected={st?.selected ? 'true' : undefined} data-dim={st?.dim ? 'true' : undefined} data-edge={st?.edge ? 'true' : undefined} style={st?.edge ? ({ '--fl-edge': st.edge } as CSSProperties) : undefined} data-alt={i % 2 === 1 ? 'true' : undefined}>
              {columns.map(c => <div key={c.key} role="cell" className={cls(c)}>{c.cell(row, i)}</div>)}
            </div>
            {extra && <div className="fl-detail" role="row"><div role="cell">{extra}</div></div>}
          </Fragment>
        );
      })}
      {hasColFooter
        ? <div className="fl-foot fl-foot-cols" role="row">{columns.map(c => <div key={c.key} role="cell" className={cls(c)}>{c.footer}</div>)}</div>
        : footer && <div className="fl-foot" role="row"><div role="cell">{footer}</div></div>}
    </div>
  );
}
