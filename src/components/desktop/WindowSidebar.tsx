'use client';

import { memo, useMemo, useState, type KeyboardEvent } from 'react';
import { Search, Star, X } from 'lucide-react';
import AppTile from './AppTile';
import type { DesktopGroup, DesktopItem } from './types';

// Sidebar menu di dalam jendela (gaya Finder / Explorer): semua menu per grup, "Favorit" dari menu yang disematkan,
// penanda jendela terbuka, badge, dan sorotan untuk menu milik jendela ini. Klik = buka/fokus jendela menu itu (jalur sama dengan Mulai/Launchpad).

export type SidebarMode = 'hidden' | 'compact' | 'full';
/** Lebar sidebar (px) per mode; harus sama dengan --dsk-sbw di desktop.css. */
export const SIDEBAR_FULL_PX = 188;
/** Mode ringkas satu lebar untuk semua skin: 76px = cukup untuk tiga lampu jendela Mac yang berada di atas sidebar. */
export const SIDEBAR_COMPACT_PX = 76;
/** Jendela di bawah ini tanpa sidebar; di bawah SIDEBAR_FULL_MIN_PX hanya ikon. */
export const SIDEBAR_SHOW_MIN_PX = 760;
export const SIDEBAR_FULL_MIN_PX = 900;

/** Mode sidebar menurut lebar jendela: mode terlebar yang masih menyisakan isi selebar minimum tab (`minContentW`). `collapsed` = pengguna melipat (paling lebar jadi ikon saja). */
export function sidebarModeFor(width: number, minContentW: number, collapsed: boolean): SidebarMode {
  if (width >= SIDEBAR_FULL_MIN_PX && !collapsed && width - SIDEBAR_FULL_PX >= minContentW) return 'full';
  if (width >= SIDEBAR_SHOW_MIN_PX && width - SIDEBAR_COMPACT_PX >= minContentW) return 'compact';
  return 'hidden';
}

interface Props {
  mode: 'compact' | 'full';
  groups: DesktopGroup[];
  /** Tab yang sedang punya jendela (terbuka/dikecilkan). */
  openTabs: ReadonlySet<string>;
  /** Menu milik jendela ini. */
  activeTab: string;
  pins?: ReadonlySet<string>;
  onPick: (item: DesktopItem) => void;
  /** id elemen isi jendela (target tautan "Lewati ke isi jendela"). */
  bodyId: string;
}

const matches = (i: DesktopItem, q: string) => !q || i.label.toLowerCase().includes(q);

/** Keterangan baris untuk pembaca layar. Mode ringkas tidak punya teks terlihat, jadi status terbuka, badge, dan Klasik digabung ke satu aria-label. */
function rowLabel(item: DesktopItem, open: boolean): string {
  return [item.label, open && 'terbuka', item.badge > 0 && `${item.badge} baru`, !item.windowed && 'dibuka dengan tampilan Klasik'].filter(Boolean).join(', ');
}

function Row({ item, active, open, compact, onPick, prefix }: { item: DesktopItem; active: boolean; open: boolean; compact: boolean; onPick: (i: DesktopItem) => void; prefix: string }) {
  const hint = item.windowed ? item.label : `${item.label} (dibuka dengan tampilan Klasik)`;
  const fav = prefix === 'fav';
  // Menu yang sama bisa tampil di Favorit dan di grupnya: hanya baris grup yang menjadi aria-current dan membawa data-menu-tab (Favorit hanya disorot visual).
  return (
    <button type="button" className="dsk-sb-i" {...(fav ? { 'data-fav-tab': item.tab } : { 'data-menu-tab': item.tab })} data-open={open} data-active={active} data-row={prefix}
      aria-current={active && !fav ? 'page' : undefined} aria-label={compact ? rowLabel(item, open) : undefined} title={hint} onClick={() => onPick(item)}>
      <AppTile Icon={item.Icon} color={item.color} />
      {!compact && <span className="lbl">{item.label}</span>}
      {!compact && !item.windowed && <span className="tag">Klasik</span>}
      {item.badge > 0 && <span className="dsk-sb-badge" aria-label={compact ? undefined : `${item.badge} baru`} aria-hidden={compact || undefined}>{item.badge > 99 ? '99+' : item.badge}</span>}
      {open && <span className="dsk-sb-dot" aria-hidden="true" />}
      {open && !compact && <span className="dsk-sr">, terbuka</span>}
    </button>
  );
}

function WindowSidebar({ mode, groups, openTabs, activeTab, pins, onPick, bodyId }: Props) {
  const compact = mode === 'compact';
  const [query, setQuery] = useState('');
  // Pencarian hanya berlaku di mode penuh; mode ringkas selalu menampilkan semua menu.
  const q = compact ? '' : query.trim().toLowerCase();
  const favorites = useMemo(() => {
    if (!pins || pins.size === 0) return [];
    const byTab = new Map(groups.flatMap(g => g.items).map(i => [i.tab, i]));
    return Array.from(pins).flatMap(t => { const it = byTab.get(t); return it && it.windowed ? [it] : []; });
  }, [pins, groups]);
  const shownFav = useMemo(() => favorites.filter(i => matches(i, q)), [favorites, q]);
  const shownGroups = useMemo(() => groups.map(g => ({ ...g, items: g.items.filter(i => matches(i, q)) })).filter(g => g.items.length > 0), [groups, q]);
  const rows = (items: DesktopItem[], prefix: string) => items.map(i => (
    <Row key={`${prefix}:${i.tab}`} item={i} active={i.tab === activeTab} open={openTabs.has(i.tab)} compact={compact} onPick={onPick} prefix={prefix} />
  ));
  const skip = (e: { preventDefault: () => void }) => { e.preventDefault(); document.getElementById(bodyId)?.focus({ preventScroll: true }); };
  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && query) { e.preventDefault(); e.stopPropagation(); setQuery(''); }
  };
  return (
    <nav className="dsk-sb" aria-label="Menu" data-mode={mode} data-nodrag>
      <a className="dsk-sb-skip" href={`#${bodyId}`} onClick={skip}>Lewati ke isi jendela</a>
      {!compact && (
        <div className="dsk-sb-s" role="search">
          <Search size={13} className="dsk-sb-si" aria-hidden="true" />
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={onSearchKey}
            placeholder="Cari menu" aria-label="Cari menu" autoComplete="off" spellCheck={false} />
          {query && (
            <button type="button" className="dsk-sb-sx" aria-label="Hapus pencarian" onClick={e => { setQuery(''); e.currentTarget.parentElement?.querySelector('input')?.focus(); }}><X size={12} aria-hidden="true" /></button>
          )}
        </div>
      )}
      {shownFav.length > 0 && (
        <div className="dsk-sb-g" role="group" aria-label="Favorit">
          <div className="dsk-sb-h" aria-hidden="true">{compact ? <Star size={11} /> : 'Favorit'}</div>
          {rows(shownFav, 'fav')}
        </div>
      )}
      {shownGroups.map(g => (
        <div key={g.id} className="dsk-sb-g" role="group" aria-label={g.label}>
          <div className="dsk-sb-h" aria-hidden="true">{compact ? <span className="dsk-sb-rule" /> : g.label}</div>
          {rows(g.items, g.id)}
        </div>
      ))}
      {q && shownFav.length === 0 && shownGroups.length === 0 && <p className="dsk-sb-empty" role="status">Tidak ada menu</p>}
    </nav>
  );
}

export default memo(WindowSidebar);
