'use client';

import { X } from 'lucide-react';
import type { SectionGroup } from '@/lib/WindowSectionsContext';
import { HEADER_BTN_H } from '@/lib/ui-constants';

// Kontrol pendamping filter sidebar jendela (dipakai tab yang mendaftarkan useWindowSections):
//  - <select> pengganti saat sidebar tersembunyi (jendela sempit) supaya filter tetap bisa dipakai;
//  - chip "Filter: …" dengan tombol x bila ada filter aktif.
// Keduanya hanya muncul di jendela chrome (inChrome); di Klasik/mobile tidak merender apa pun.
interface Props {
  inChrome: boolean;
  inSidebar: boolean;
  groups: SectionGroup[];
  activeId: string;
  onSelect: (id: string) => void;
  selectLabel: string;
  activeLabel: string;
  allId?: string;
}

export default function SectionFilterControls({ inChrome, inSidebar, groups, activeId, onSelect, selectLabel, activeLabel, allId = 'all' }: Props) {
  if (!inChrome) return null;
  const opt = (it: SectionGroup['items'][number]) =>
    <option key={it.id} value={it.id} disabled={it.disabled}>{it.count === undefined ? it.label : `${it.label} (${it.count})`}</option>;
  return (
    <>
      {!inSidebar && (
        <select className="input text-xs w-full sm:w-auto" style={{ height: HEADER_BTN_H }} aria-label={selectLabel} value={activeId} onChange={e => onSelect(e.target.value)}>
          {groups.map(g => g.label
            ? <optgroup key={g.id} label={g.label}>{g.items.map(opt)}</optgroup>
            : g.items.map(opt))}
        </select>
      )}
      {activeId !== allId && (
        <div><span className="dsk-chip">Filter: {activeLabel}
          <button type="button" aria-label="Hapus filter" onClick={() => onSelect(allId)}><X size={11} aria-hidden="true" /></button></span></div>
      )}
    </>
  );
}
