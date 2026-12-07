'use client';

import { useContext, useId, useLayoutEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Rows3, LayoutGrid } from 'lucide-react';
import type { ViewMode } from '@/lib/useViewMode';
import Tooltip from '@/components/Tooltip';
import { TopbarSlotContext } from '@/components/TopbarPortal';

interface ViewToggleProps {
  mode: ViewMode;
  onChange: (mode: ViewMode) => void;
  height?: number;
}

// Di dalam jendela Desktop (TopbarSlotContext berisi slot titlebar), kontrol dirender lewat portal ke titlebar ala
// Finder/Explorer. Satu slot hanya dipakai satu ViewToggle (yang pertama mendaftar); sisanya tetap inline agar tidak hilang.
// Di luar jendela Desktop (Klasik/mobile) selalu inline seperti semula.
const claims = new Map<HTMLElement, string[]>();
const subs = new Set<() => void>();
const notify = () => subs.forEach(s => s());
const subscribe = (cb: () => void) => { subs.add(cb); return () => { subs.delete(cb); }; };
const ownerOf = (slot: HTMLElement) => claims.get(slot)?.[0] ?? null;

function claim(slot: HTMLElement, id: string) {
  claims.set(slot, [...(claims.get(slot) ?? []), id]);
  notify();
  return () => {
    const rest = (claims.get(slot) ?? []).filter(x => x !== id);
    if (rest.length) claims.set(slot, rest); else claims.delete(slot);
    notify();
  };
}

const OPTIONS = [
  { id: 'table', label: 'Tabel', tip: 'Tampilan tabel', Icon: Rows3 },
  { id: 'card', label: 'Kartu', tip: 'Tampilan kartu', Icon: LayoutGrid },
] as const;

function TitlebarToggle({ mode, onChange }: Pick<ViewToggleProps, 'mode' | 'onChange'>) {
  return (
    <span className="dsk-vt" role="group" aria-label="Tampilan daftar">
      {OPTIONS.map(({ id, label, tip, Icon }) => (
        <Tooltip key={id} label={tip}>
          <button type="button" aria-pressed={mode === id} aria-label={tip} onClick={() => onChange(id)}>
            <Icon size={14} aria-hidden /> <span>{label}</span>
          </button>
        </Tooltip>
      ))}
    </span>
  );
}

/** true bila komponen ini berada di jendela Desktop yang punya slot titlebar (terpasang atau menunggu terpasang). */
export function useHasTitlebarToggle(): boolean {
  return useContext(TopbarSlotContext) !== undefined;
}

export default function ViewToggle({ mode, onChange, height = 42 }: ViewToggleProps) {
  const id = useId();
  const ctx = useContext(TopbarSlotContext);
  const slot = typeof HTMLElement !== 'undefined' && ctx instanceof HTMLElement ? ctx : null;
  const owner = useSyncExternalStore(subscribe, () => (slot ? ownerOf(slot) : null), () => null);
  useLayoutEffect(() => (slot ? claim(slot, id) : undefined), [slot, id]);

  // Jendela ada tapi slotnya belum terpasang: tunggu (jangan kedip inline lalu pindah), seperti TopbarPortal.
  if (ctx === null) return null;
  if (slot) {
    if (owner === id) return createPortal(<TitlebarToggle mode={mode} onChange={onChange} />, slot);
    if (owner === null) return null;   // menunggu klaim (satu render sinkron sebelum paint)
  }

  const btn = (active: boolean) => ({
    background: active ? 'var(--surface)' : 'transparent',
    color: active ? 'var(--accent)' : 'var(--text-muted)',
    boxShadow: active ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
  });
  const innerHeight = height - 10;

  return (
    <div className="inline-flex items-center rounded-xl gap-0.5 flex-shrink-0" role="group" aria-label="Tampilan daftar"
      style={{ background: 'var(--surface-2)', border: '1.5px solid var(--border)', height, padding: '0 4px', boxSizing: 'border-box' }}>
      {OPTIONS.map(({ id: opt, label, tip, Icon }) => (
        <Tooltip key={opt} label={tip}>
          <button
            type="button"
            aria-pressed={mode === opt}
            aria-label={tip}
            onClick={() => onChange(opt)}
            className="flex items-center gap-1.5 px-2.5 rounded-lg text-xs font-semibold transition-colors"
            style={{ ...btn(mode === opt), height: innerHeight }}
          >
            <Icon size={14} /> <span className="hidden sm:inline">{label}</span>
          </button>
        </Tooltip>
      ))}
    </div>
  );
}
