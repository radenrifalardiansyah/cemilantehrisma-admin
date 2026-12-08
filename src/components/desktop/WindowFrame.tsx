'use client';

import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, Minus, PanelLeft, Square, X } from 'lucide-react';
import { TopbarSlotContext } from '@/components/TopbarPortal';
import { ListChromeContext } from '@/lib/ListChromeContext';
import { SECTION_TAB_IDS, SECTION_TABS_NEED_MENU, SECTIONS_GRACE_MS } from './section-tabs';
import { WindowSectionsContext, useSectionsHostValue, type RegisteredSections } from '@/lib/WindowSectionsContext';
import AppTile from './AppTile';
import type { DesktopGroup, DesktopItem } from './types';
import WindowSidebar, { sidebarModeFor } from './WindowSidebar';
import SnapPreview from './SnapPreview';
import { minSizeFor, renderRect, resizeRect, snapRect, snapSideAt, type ResizeEdge, type SnapSide, type WinArea, type WinState, type WmAction } from './window-reducer';
import { WindowVisibleContext } from './window-visible';

/** Bingkai gaya Finder/Explorer: sidebar menu, tombol mundur/maju, bilah status. Tanpa ini (gaya Klasik) bingkai lama tanpa sidebar. Dibuat stabil (useMemo) oleh DesktopShell. */
export interface WindowChrome {
  groups: DesktopGroup[];
  openTabs: ReadonlySet<string>;
  pins?: ReadonlySet<string>;
  /** Jumlah jendela terbuka (untuk bilah status). */
  openCount: number;
  /** Sidebar dilipat pengguna (jadi ikon saja); dipakai bersama semua jendela. */
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /** Buka/fokus jendela menu (jalur sama dengan menu Mulai/Launchpad). Harus stabil. */
  onPick: (item: DesktopItem) => void;
  /** Gaya daftar di dalam isi jendela (ListChromeContext). Kosong = 'finder'. */
  style?: 'finder' | 'explorer';
  nav: { canBack: boolean; canForward: boolean; onBack: () => void; onForward: () => void };
}

interface Props {
  win: WinState;
  area: WinArea;
  item: DesktopItem;
  focused: boolean;
  zIndex: number;
  onFocus: () => void;
  onMinimize: () => void;
  onMaximize: () => void;
  onClose: () => void;
  onMove: (x: number, y: number) => void;
  onResize: (rect: { x: number; y: number; w: number; h: number }) => void;
  /** Dispatch window manager: dipakai tempel ke tepi, lepas dari maksimal/tempel saat titlebar ditarik, dan penanda geser/ubah ukuran selesai. Tanpa ini fitur itu nonaktif. */
  dispatch?: (a: WmAction) => void;
  /** Dilapor saat slot topbar terpasang/dilepas (dipakai Kasir, yang isinya dirender di luar pohon jendela). */
  onSlot?: (el: HTMLElement | null) => void;
  chrome?: WindowChrome;
  children: ReactNode;
}

// Lebar jendela di bawah ini: tombol berikon di slot titlebar hanya menampilkan ikon (lihat desktop.css).
export const NARROW_PX = 900;

type Drag = {
  kind: 'move' | ResizeEdge; sx: number; sy: number; ox: number; oy: number; ow: number; oh: number;
  lx: number; ly: number;        // posisi pointer terakhir (untuk menerapkan posisi akhir sinkron saat dilepas)
  pending?: boolean;             // titlebar jendela maksimal/tertempel: belum bergeser cukup jauh untuk dilepas
  restored?: boolean;            // sudah dilepas dari maksimal/tempel (rect berubah walau pointer kembali ke titik awal)
};
const EDGES: readonly ResizeEdge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
const RESTORE_THRESHOLD = 4;

// Bingkai jendela: titlebar (geser lewat pointer events, dobel-klik = maksimalkan), tombol per skin
// (Windows: – ▢ ✕ di kanan; Mac: tiga bulatan di kiri), pegangan ubah ukuran, dan slot topbar untuk TopbarPortal tab.
export default function WindowFrame({ win, area, item, focused, zIndex, onFocus, onMinimize, onMaximize, onClose, onMove, onResize, dispatch, onSlot, chrome, children }: Props) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [snapSide, setSnapSide] = useState<SnapSide | null>(null);
  // Isi menu yang didaftarkan tab (sub-tab/filter) lewat useWindowSections; null = sidebar memakai daftar menu.
  const [sections, setSections] = useState<RegisteredSections | null>(null);
  // Tab yang akan mendaftar tapi belum (chunk lazy masih dimuat): sidebar tampil kerangka, bukan daftar menu yang lalu berganti. Lewat batas tunggu -> daftar menu.
  const [graceDone, setGraceDone] = useState<string | null>(null);
  // Tab yang hanya mendaftar untuk pemilik menunya (Admin Fee: Super Admin) tidak ditunggu bila menunya tidak ada di chrome.
  const tabRenders = !SECTION_TABS_NEED_MENU.has(win.tabId) || !!chrome?.groups.some(g => g.items.some(i => i.tab === win.tabId));
  const expectsSections = !!chrome && tabRenders && SECTION_TAB_IDS.has(win.tabId) && !sections && graceDone !== win.tabId;
  useEffect(() => {
    if (!expectsSections) return;
    const t = setTimeout(() => setGraceDone(win.tabId), SECTIONS_GRACE_MS);
    return () => clearTimeout(t);
  }, [expectsSections, win.tabId]);
  // Tab terdaftar berhasil mendaftar -> batas tunggu direset, jadi membuka tab itu lagi kemudian tetap menampilkan kerangka (bukan kilat daftar menu).
  const registerSections = useCallback((s: RegisteredSections | null) => { setSections(s); if (s) setGraceDone(null); }, []);
  const rootRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const raf = useRef(0);
  const bodyId = `dsk-body-${useId().replace(/:/g, '')}`;

  // Jendela yang baru dibuka dan memang jendela terdepan langsung menerima fokus keyboard. (Bila semua jendela
  // dipasang ulang sekaligus, mis. kembali dari kerangka Klasik, hanya yang terdepan yang memfokus diri.)
  const onSlotRef = useRef(onSlot);
  useEffect(() => { onSlotRef.current = onSlot; });
  const slotRef = useCallback((el: HTMLElement | null) => { setSlot(el); onSlotRef.current?.(el); }, []);
  const startFocused = useRef(focused);
  useEffect(() => { if (startFocused.current) rootRef.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const r = renderRect(win, area);

  // Jenis geser dibaca dari data-drag elemen (bukan closure per jenis) supaya handler tidak dibuat dengan memanggil
  // fungsi yang menyentuh ref saat render.
  const onDown = (e: ReactPointerEvent<HTMLElement>) => {
    const kind = e.currentTarget.dataset.drag as Drag['kind'];
    if (e.button !== 0) return;
    if (kind === 'move') {
      if ((e.target as HTMLElement).closest('[data-nodrag]')) return;
      // Jendela maksimal/tertempel hanya bisa ditarik lepas bila ada dispatch (dipulihkan ke ukuran semula begitu mulai bergeser).
      if ((win.maximized || win.snapped) && !dispatch) return;
    } else if (win.maximized) return;
    drag.current = { kind, sx: e.clientX, sy: e.clientY, ox: win.x, oy: win.y, ow: win.w, oh: win.h, lx: e.clientX, ly: e.clientY, pending: kind === 'move' && (win.maximized || !!win.snapped) };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (kind === 'move' && !drag.current.pending) setDragging(true);
  };
  // Rect hasil geser untuk posisi pointer tertentu; dipakai rAF dan penerapan akhir saat dilepas.
  const apply = useCallback((d: Drag, cx: number, cy: number) => {
    const dx = cx - d.sx, dy = cy - d.sy;
    if (d.kind === 'move') onMove(d.ox + dx, d.oy + dy);
    else onResize(resizeRect(d.kind, { x: d.ox, y: d.oy, w: d.ow, h: d.oh }, dx, dy, area, minSizeFor(win.tabId)));
  }, [onMove, onResize, area, win.tabId]);
  const track = useCallback((e: { clientX: number; clientY: number }) => {
    const d = drag.current;
    if (!d) return;
    d.lx = e.clientX; d.ly = e.clientY;
    if (d.pending) {
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < RESTORE_THRESHOLD) return;
      // Lepas dari maksimal/tempel: ukuran semula, titlebar mengikuti pointer (posisi relatif horizontal dijaga seperti Windows).
      const rr = renderRect(win, area);
      const base = win.restore ?? { w: win.w, h: win.h };
      const ratio = rr.w > 0 ? Math.min(1, Math.max(0, (e.clientX - rr.x) / rr.w)) : 0.5;
      const nx = Math.round(e.clientX - ratio * base.w);
      const ny = Math.max(area.top, Math.round(e.clientY - Math.min(19, Math.max(0, e.clientY - rr.y))));
      dispatch?.({ type: 'restoreAt', tabId: win.tabId, x: nx, y: ny });
      Object.assign(d, { pending: false, restored: true, sx: e.clientX, sy: e.clientY, ox: nx, oy: ny, ow: base.w, oh: base.h });
      setDragging(true);
    }
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => apply(d, d.lx, d.ly));
    if (d.kind === 'move' && dispatch) setSnapSide(snapSideAt(e.clientX, e.clientY, area));
  }, [apply, dispatch, win, area]);
  const finish = (commit: boolean) => {
    const d = drag.current;
    drag.current = null;
    cancelAnimationFrame(raf.current);
    const side = snapSide;
    setDragging(false); setSnapSide(null);
    if (!d || d.pending) return;
    // Klik tanpa bergerak tidak mengubah rect: tidak ada settle (hindari render ulang + tulis penyimpanan).
    const changed = d.restored || d.lx !== d.sx || d.ly !== d.sy;
    if (!changed) return;
    if (!commit) { dispatch?.({ type: 'settle', tabId: win.tabId }); return; }
    // Tempel: rect pemulihan = rect SEBELUM drag dimulai (bukan posisi jendela yang sudah ikut bergeser ke tepi).
    if (d.kind === 'move' && side && dispatch) { dispatch({ type: 'snap', tabId: win.tabId, side, from: { x: d.ox, y: d.oy, w: d.ow, h: d.oh } }); return; }
    apply(d, d.lx, d.ly);      // posisi akhir diterapkan sinkron: rAF yang tertunda dibatalkan di atas
    dispatch?.({ type: 'settle', tabId: win.tabId });
  };
  const end = () => finish(true);
  const cancel = () => finish(false);

  const dragProps = { onPointerDown: onDown, onPointerMove: track, onPointerUp: end, onPointerCancel: cancel, onLostPointerCapture: cancel };

  const minW = minSizeFor(win.tabId).w;
  const sbMode = chrome ? sidebarModeFor(r.w, minW, chrome.collapsed) : 'hidden';
  // Tombol lipat hanya bila jendela cukup lebar untuk sidebar penuh (jendela sempit otomatis ringkas/tersembunyi, tak ada yang bisa dilipat).
  const canToggle = !!chrome && sidebarModeFor(r.w, minW, false) === 'full';
  const sectionsHost = useSectionsHostValue(registerSections, sbMode !== 'hidden');
  const content = (
    <WindowVisibleContext.Provider value={!win.minimized}>
      <TopbarSlotContext.Provider value={slot}>
        <ListChromeContext.Provider value={chrome ? chrome.style ?? 'finder' : null}>
          <WindowSectionsContext.Provider value={chrome ? sectionsHost : null}>{children}</WindowSectionsContext.Provider>
        </ListChromeContext.Provider>
      </TopbarSlotContext.Provider>
    </WindowVisibleContext.Provider>
  );
  const style: CSSProperties = { left: r.x, top: r.y, width: r.w, height: r.h, zIndex };

  return (
    <>
    <div ref={rootRef} className="dsk-win" role="group" aria-label={item.label} tabIndex={0} hidden={win.minimized}
      data-focus={focused} data-max={win.maximized} data-narrow={r.w < NARROW_PX} data-chrome={chrome ? 'sidebar' : 'classic'} data-sb={sbMode} style={style}
      onPointerDownCapture={onFocus} onFocusCapture={onFocus}>
      <div className="dsk-tb" data-drag="move" data-dragging={dragging} {...dragProps}
        onDoubleClick={e => { if (!(e.target as HTMLElement).closest('[data-nodrag]')) onMaximize(); }}>
        <span className="dsk-tl" data-nodrag>
          <button type="button" className="r" aria-label="Tutup" onClick={onClose}><X size={8} strokeWidth={3.2} aria-hidden="true" /></button>
          <button type="button" className="y" aria-label="Kecilkan" onClick={onMinimize}><Minus size={8} strokeWidth={3.2} aria-hidden="true" /></button>
          <button type="button" className="g" aria-label={win.maximized ? 'Pulihkan' : 'Besarkan'} onClick={onMaximize}>{win.maximized ? <Minimize2 size={7} strokeWidth={3} aria-hidden="true" /> : <Maximize2 size={7} strokeWidth={3} aria-hidden="true" />}</button>
        </span>
        <AppTile Icon={item.Icon} color={item.color} />
        {chrome && (
          <span className="dsk-nav" data-nodrag>
            {canToggle && (
              <button type="button" aria-label={chrome.collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'} title={chrome.collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
                aria-expanded={!chrome.collapsed} onClick={chrome.onToggleCollapsed}><PanelLeft size={15} aria-hidden="true" /></button>
            )}
            <button type="button" aria-label="Mundur" title="Menu sebelumnya" disabled={!chrome.nav.canBack} onClick={chrome.nav.onBack}><ChevronLeft size={16} aria-hidden="true" /></button>
            <button type="button" aria-label="Maju" title="Menu berikutnya" disabled={!chrome.nav.canForward} onClick={chrome.nav.onForward}><ChevronRight size={16} aria-hidden="true" /></button>
          </span>
        )}
        <b className="dsk-title">{item.label}{chrome && sections?.title && <span className="dsk-title-sub"> / {sections.title}</span>}</b>
        <span className="dsk-tbslot" data-nodrag ref={slotRef} />
        <span className="dsk-wbs" data-nodrag>
          <button type="button" className="dsk-wb" aria-label="Kecilkan" onClick={onMinimize}><Minus size={14} /></button>
          <button type="button" className="dsk-wb" aria-label={win.maximized ? 'Pulihkan' : 'Besarkan'} onClick={onMaximize}><Square size={11} /></button>
          <button type="button" className="dsk-wb x" aria-label="Tutup" onClick={onClose}><X size={14} /></button>
        </span>
      </div>
      {chrome ? (
        <div className="dsk-main">
          {sbMode !== 'hidden' && (
            <WindowSidebar mode={sbMode} groups={chrome.groups} openTabs={chrome.openTabs} activeTab={win.tabId} pins={chrome.pins} onPick={chrome.onPick} bodyId={bodyId} sections={sections} pending={expectsSections} ctxItem={item} />
          )}
          <div className="dsk-body" id={bodyId} tabIndex={-1}>{content}</div>
        </div>
      ) : (
        <div className="dsk-body">{content}</div>
      )}
      {chrome && (
        <div className="dsk-status">{sections?.statusText ?? `${item.label} · ${chrome.openCount} jendela terbuka`}</div>
      )}
      {!win.maximized && EDGES.map(edge => <span key={edge} className={`dsk-rs ${edge}`} data-drag={edge} aria-hidden="true" {...dragProps} />)}
    </div>
    {snapSide && <SnapPreview rect={snapRect(snapSide, area, minSizeFor(win.tabId))} />}
    </>
  );
}
