'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppWindow } from 'lucide-react';
import { type UiLayout } from '@/lib/ui-layout';
import { DEFAULT_PINS } from '@/lib/pins';
import { DEFAULT_APPEARANCE, type Appearance } from '@/lib/appearance';
import { appearanceStyle } from '@/lib/appearance-style';
import AccountMenu from './AccountMenu';
import ContextMenu, { menuPointFromEvent, type MenuItem } from './ContextMenu';
import ShortcutsDialog from './ShortcutsDialog';
import { desktopMenu, itemMenu, widgetMenu } from './context-menu-items';
import WidgetLayer, { type WidgetContextTarget } from './widgets/WidgetLayer';
import { getWidgetDefinition, listWidgetDefinitions, widgetAllowed, type DesktopWidgetsApi, type WidgetEnv } from './widgets/registry';
import { recordRecentTab } from '@/lib/recent-tabs';
import { addWidget, canAddWidget, gridDims, iconsInset, resizeWidget } from '@/lib/widget-layout';
import { useDesktopShortcuts } from './use-desktop-shortcuts';
import FullscreenButton from './FullscreenButton';
import { useFullscreen } from '@/lib/use-fullscreen';
import AppMenuPanel from './AppMenuPanel';
import DesktopIcons from './DesktopIcons';
import Dock from './Dock';
import MenuBar, { STORE_NAME } from './MenuBar';
import Taskbar from './Taskbar';
import WindowFrame, { type WindowChrome } from './WindowFrame';
import { useNavHistory } from './use-nav-history';
import { useStableGroups } from './use-stable';
import { readSidebarCollapsed, writeSidebarCollapsed } from '@/lib/sidebar-prefs';
import { MODULE_PALETTE, type DesktopGroup, type DesktopItem } from './types';
import { focusedTabId, type DesktopSkin, type WmAction, type WmState } from './window-reducer';
import './desktop.css';

// Tipe widget yang tidak lagi ditawarkan di menu "Tambah widget" (Jam sudah menyatu di kartu Sambutan). Widget yang sudah tersimpan tetap valid dan tampil.
const HIDDEN_FROM_ADD: ReadonlySet<string> = new Set(['clock']);

export interface DesktopActions {
  open: (tab: string) => void;
  focus: (tab: string) => void;
  minimize: (tab: string) => void;
  maximize: (tab: string) => void;
  close: (tab: string) => void;
  move: (tab: string, x: number, y: number) => void;
  resize: (tab: string, rect: { x: number; y: number; w: number; h: number }) => void;
  /** Dispatch window manager mentah (tempel ke tepi, lepas dari maksimal, penanda geser selesai untuk geometri tersimpan). Opsional. */
  dispatch?: (a: WmAction) => void;
  arrange: () => void;
  closeAll: () => void;
}

interface Props {
  skin: DesktopSkin;
  layout: UiLayout;
  layoutBusy?: boolean;
  /** Pengaturan tampilan yang sedang dipratinjau/dipakai (warna dasar, latar, kerapatan, ukuran teks). */
  appearance?: Appearance;
  /** Menu yang disematkan (efektif, berurutan): jadi ikon meja / dock. Default = pintasan bawaan. `onTogglePin` kosong = tanpa bintang. */
  pins?: readonly string[];
  onTogglePin?: (tab: string) => void;
  /** Geser urutan menu yang disematkan (seret ikon dock / meja). Kosong = tidak bisa digeser. */
  onMovePin?: (tab: string, target: string, after: boolean) => void;
  onOpenAppearance?: () => void;
  /** Widget tampilan depan (daftar + pengubah + konteks izin/auth). Tanpa ini (atau tanpa widget) tidak ada lapisan widget. */
  widgets?: DesktopWidgetsApi;
  wm: WmState;
  groups: DesktopGroup[];
  /** Isi tiap jendela (sudah di-memo oleh pemanggil supaya geser/fokus jendela tidak merender ulang isi tab). */
  content: Record<string, ReactNode>;
  username: string;
  /** Nama lengkap profil; sapaan widget Sambutan memakai nama depannya (fallback username). */
  fullName?: string;
  avatar: string | null;
  roleLabel: string;
  storeUrl: string;
  /** Bel notifikasi milik AppShell (satu-satunya instance); `side`/`tone` menyesuaikan letaknya. */
  renderBell: (side: 'up' | 'down') => ReactNode;
  actions: DesktopActions;
  /** Slot topbar jendela Kasir (untuk TopbarPortal milik PosTab). Harus stabil (setter state). */
  onPosSlot?: (el: HTMLElement | null) => void;
  /** Slot tray untuk tombol chat (skin Windows). Harus stabil (setter state). */
  onChatSlot?: (el: HTMLElement | null) => void;
  onPickMenu: (item: DesktopItem) => void;
  onChangeLayout: (next: UiLayout) => void;
  onEditProfile: () => void;
  onAbout: () => void;
  onLogout: () => void;
}

// Kerangka mode Desktop: meja + jendela + taskbar/menu Mulai (Windows) atau menu bar + dock + Launchpad (Mac).
// Statusnya (jendela) dipegang AppShell lewat useWindowManager; di sini hanya tampilan dan penerjemah klik.
export default function DesktopShell(p: Props) {
  const { skin, wm, actions } = p;
  // Pemanggil boleh membangun array grup baru tiap render; isi yang sama = identitas sama (sidebar tiap jendela tidak ikut render ulang saat jendela digeser).
  const groups = useStableGroups(p.groups);
  const [menuOpen, setMenuOpen] = useState(false);
  // Menu klik kanan (satu per waktu) dan dialog daftar pintasan.
  const [ctx, setCtx] = useState<{ x: number; y: number; items: MenuItem[]; trigger: HTMLElement | null; label: string } | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const closeCtx = useCallback(() => setCtx(null), []);
  const ap = p.appearance ?? DEFAULT_APPEARANCE;
  // Layar penuh browser (satu state untuk tombol tray/menu bar dan item menu akun).
  const fs = useFullscreen();
  const fsButton = <FullscreenButton supported={fs.supported} isFullscreen={fs.isFullscreen} onToggle={() => { void fs.toggle(); }} />;
  const { onChatSlot } = p;
  const chatSlotRef = useCallback((el: HTMLElement | null) => onChatSlot?.(el), [onChatSlot]);

  const items = useMemo(() => groups.flatMap(g => g.items), [groups]);
  const itemByTab = useMemo(() => new Map(items.map(i => [i.tab, i])), [items]);
  const windowedItems = useMemo(() => items.filter(i => i.windowed), [items]);
  // Ikon meja / dock = menu yang disematkan, urutan = urutan pin. Id yang tidak ada di nav (dihapus / tak diizinkan) diabaikan tanpa error.
  const pinList = p.pins ?? DEFAULT_PINS;
  const pinSet = useMemo(() => new Set(pinList), [pinList]);
  const shortcutItems = useMemo(
    () => pinList.flatMap(t => { const it = itemByTab.get(t); return it && it.windowed ? [it] : []; }),
    [pinList, itemByTab],
  );
  const itemFor = (tab: string): DesktopItem =>
    itemByTab.get(tab) ?? { tab, label: tab, Icon: AppWindow, color: MODULE_PALETTE[0], windowed: true, badge: 0 };

  // Catat "terakhir dibuka" (kartu Sambutan) setiap kali sebuah jendela BARU muncul (dibuka pengguna lewat ikon/dock/menu/navigasi); memulihkan jendela yang
  // dikecilkan tidak dihitung. Hanya menulis localStorage + event (tanpa state/render tambahan). Jendela yang sudah ada saat mount tidak dicatat.
  const seenTabs = useRef<Set<string>>(new Set(wm.windows.map(w => w.tabId)));
  useEffect(() => {
    const now = new Set(wm.windows.map(w => w.tabId));
    for (const t of now) if (!seenTabs.current.has(t)) recordRecentTab(p.username, t);
    seenTabs.current = now;
  }, [wm.windows, p.username]);

  const focused = focusedTabId(wm);
  // Kunci string supaya Set (dan sidebar tiap jendela) tidak berganti identitas saat jendela hanya digeser/diubah ukurannya.
  const openTabsKey = wm.windows.map(w => w.tabId).join('\n');
  const openTabs = useMemo(() => new Set(openTabsKey ? openTabsKey.split('\n') : []), [openTabsKey]);
  // zIndex dirender sebagai peringkat (1..n) supaya counter z tidak pernah menembus taskbar/dock (5000).
  const rank = useMemo(() => new Map([...wm.windows].sort((a, b) => a.z - b.z).map((w, i) => [w.tabId, i + 1])), [wm.windows]);

  // Bingkai gaya Finder/Explorer (sidebar + mundur/maju + bilah status); gaya 'klasik' = tanpa chrome (bingkai lama).
  // Status lipat sidebar disimpan per pengguna (localStorage); dibaca sinkron saat mount supaya tidak berkedip, dan dibaca ulang bila pengguna berganti.
  const [sb, setSb] = useState(() => ({ user: p.username, collapsed: readSidebarCollapsed(p.username) }));
  let sbCollapsed = sb.collapsed;
  if (sb.user !== p.username) { sbCollapsed = readSidebarCollapsed(p.username); setSb({ user: p.username, collapsed: sbCollapsed }); }
  const persistedSb = useRef(sbCollapsed);
  useEffect(() => {
    if (persistedSb.current === sbCollapsed) return;
    persistedSb.current = sbCollapsed;
    writeSidebarCollapsed(p.username, sbCollapsed);
  }, [sbCollapsed, p.username]);
  const toggleSb = useCallback(() => setSb(s => ({ ...s, collapsed: !s.collapsed })), []);
  // Handler terbaru lewat ref: identitas `chrome`/riwayat tidak berubah hanya karena AppShell membuat objek aksi baru tiap render.
  const pickMenuRef = useRef(p.onPickMenu);
  const openRef = useRef(actions.open);
  useEffect(() => { pickMenuRef.current = p.onPickMenu; openRef.current = actions.open; });
  const sidebarPick = useCallback((i: DesktopItem) => pickMenuRef.current(i), []);
  const goTab = useCallback((t: string) => openRef.current(t), []);
  const isOpenTab = useCallback((t: string) => openTabs.has(t), [openTabs]);
  const navHist = useNavHistory(focused, isOpenTab, goTab);
  const windowCount = wm.windows.length;
  const chrome = useMemo<WindowChrome | undefined>(() => (ap.toolbarStyle === 'klasik' ? undefined : {
    style: ap.toolbarStyle === 'finder' || (ap.toolbarStyle === 'skin' && skin === 'mac') ? 'finder' : 'explorer',
    groups, openTabs, pins: pinSet, openCount: windowCount, collapsed: sbCollapsed, onToggleCollapsed: toggleSb, onPick: sidebarPick,
    nav: { canBack: navHist.canBack, canForward: navHist.canForward, onBack: navHist.back, onForward: navHist.forward },
  }), [ap.toolbarStyle, skin, groups, openTabs, pinSet, windowCount, sbCollapsed, toggleSb, sidebarPick, navHist]);

  const toggleFromBar = (tab: string) => {
    const w = wm.windows.find(x => x.tabId === tab);
    if (!w) return actions.open(tab);
    if (w.minimized) actions.open(tab);
    else if (focused === tab) actions.minimize(tab);
    else actions.focus(tab);
  };
  const pick = (item: DesktopItem) => { setMenuOpen(false); p.onPickMenu(item); };

  // ── Menu klik kanan: wallpaper/area kosong, ikon meja, item dock, dan tombol jendela di taskbar. Klik kanan di dalam jendela (termasuk titlebar, isi,
  // kolom isian) TIDAK dicegat: menu bawaan peramban tetap muncul di sana.
  const winState = (tab: string) => { const w = wm.windows.find(x => x.tabId === tab); return w ? { minimized: w.minimized, maximized: w.maximized, focused: focused === tab } : undefined; };
  const openItemMenu = (tab: string, e: React.MouseEvent<HTMLElement>) => {
    const pt = menuPointFromEvent(e);
    setCtx({
      ...pt, trigger: e.currentTarget, label: `Menu ${itemFor(tab).label}`,
      items: itemMenu({ tab, win: winState(tab), pinned: pinSet.has(tab), onTogglePin: p.onTogglePin, open: actions.open, focus: actions.focus, minimize: actions.minimize, maximize: actions.maximize, close: actions.close }),
    });
  };
  // ── Widget: grid dari area kerja; menu tambah (klik kanan wallpaper) dan menu per kartu.
  const wg = p.widgets;
  // Ikon meja Windows mengalir dari kiri: area widget dimulai setelah kolom ikon (Mac: tanpa ikon meja, 0). Dipakai bersama oleh WidgetLayer dan menu tambah/ukuran.
  const widgetInset = skin === 'windows' ? iconsInset(shortcutItems.length, wm.area.h) : 0;
  const grid = useMemo(() => gridDims({ ...wm.area, left: widgetInset }), [wm.area, widgetInset]);
  const addWidgetOfType = (type: string) => {
    if (!wg) return;
    const ok = wg.apply(list => { const r = addWidget(list, type, grid.cols, grid.rows); return r.ok ? r.widgets : null; });
    if (!ok) wg.notify?.('Ruang tidak cukup untuk widget baru.');
  };
  const widgetAddEntries = () => (wg
    ? listWidgetDefinitions().filter(d => !HIDDEN_FROM_ADD.has(d.type) && widgetAllowed(d, wg.can)).map(d => ({ type: d.type, label: d.label, Icon: d.icon, disabled: !canAddWidget(wg.widgets, d.type, grid.cols, grid.rows) }))
    : undefined);
  const openWidgetMenu = (t: WidgetContextTarget) => {
    const w = wg?.widgets.find(x => x.id === t.id);
    const def = w ? getWidgetDefinition(w.type) : undefined;
    if (!wg || !w || !def) return;
    setCtx({
      x: t.x, y: t.y, trigger: t.trigger, label: `Menu widget ${def.label}`,
      items: widgetMenu({
        size: w.size, allowedSizes: def.allowedSizes,
        onSize: size => { const ok = wg.apply(list => { const r = resizeWidget(list, t.id, size, grid.cols, grid.rows); return r.ok ? r.widgets : null; }); if (!ok) wg.notify?.('Ruang tidak cukup'); },
        onRemove: () => { wg.apply(list => list.filter(x => x.id !== t.id)); },
      }),
    });
  };
  const onRootContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement;
    if (t.classList.contains('dsk-scrim')) { e.preventDefault(); return; }   // scrim panel: tanpa menu bawaan peramban, panel tetap terbuka, tanpa menu kita
    if (t !== e.currentTarget && !t.classList.contains('dsk-icons')) return;   // hanya area kosong desktop
    e.preventDefault();
    setMenuOpen(false);
    setCtx({
      ...menuPointFromEvent(e), trigger: null, label: 'Menu desktop',
      items: desktopMenu({
        hasWindows: wm.windows.length > 0, layout: p.layout, onAppearance: p.onOpenAppearance, arrange: actions.arrange, closeAll: actions.closeAll,
        changeLayout: p.onChangeLayout, fullscreen: fs.supported ? { isFullscreen: fs.isFullscreen, onToggle: () => { void fs.toggle(); } } : undefined,
        showShortcuts: () => setShowShortcuts(true),
        widgets: wg ? { add: widgetAddEntries() ?? [], onAdd: addWidgetOfType } : undefined,
      }),
    });
  };

  // ── Pintasan keyboard (Alt + tombol): aktif selama DesktopShell tampil (= mode Desktop).
  const snap = actions.dispatch ? (tab: string, side: 'left' | 'right' | 'top') => { actions.dispatch?.({ type: 'snap', tabId: tab, side }); actions.focus(tab); } : undefined;
  useDesktopShortcuts(true, {
    windows: wm.windows.map(w => ({ tabId: w.tabId, minimized: w.minimized, maximized: w.maximized, snapped: !!w.snapped })),
    focusedTab: focused, focus: actions.focus, minimize: actions.minimize, maximize: actions.maximize, close: actions.close, snap,
    openSearch: () => {
      setCtx(null);
      const input = document.querySelector<HTMLInputElement>('.dsk-menu input[type="search"]');
      if (input) input.focus(); else setMenuOpen(true);   // panel baru mem-fokus kolom cari sendiri (autoFocus)
    },
  });

  // Konteks untuk widget Sambutan: nama (nama lengkap profil bila ada, selain itu username), menu yang boleh dibuka, dan aksi cari/personalisasi.
  const widgetEnv = useMemo<WidgetEnv>(() => ({
    username: p.username, displayName: p.fullName, storeName: STORE_NAME,
    lookup: tab => { const it = itemByTab.get(tab); return it && it.windowed ? { label: it.label, Icon: it.Icon, color: it.color } : undefined; },
    openSearch: () => {
      const input = document.querySelector<HTMLInputElement>('.dsk-menu input[type="search"]');
      if (input) input.focus(); else setMenuOpen(true);
    },
    openAppearance: p.onOpenAppearance,
  }), [p.username, p.fullName, p.onOpenAppearance, itemByTab]);

  const account = (side: 'up' | 'down') => (
    <AccountMenu username={p.username} avatar={p.avatar} roleLabel={p.roleLabel} storeUrl={p.storeUrl} side={side}
      onEditProfile={p.onEditProfile} onAbout={p.onAbout} onLogout={p.onLogout} onAppearance={p.onOpenAppearance}
      fullscreen={fs.supported ? { isFullscreen: fs.isFullscreen, onToggle: () => { void fs.toggle(); } } : undefined} />
  );

  return (
    <div className="dsk-root" data-skin={skin} data-density={ap.density} data-text={ap.textSize} data-toolbar={ap.toolbarStyle} style={appearanceStyle(ap) as React.CSSProperties}
      onContextMenu={onRootContextMenu}>
      {wg && wg.widgets.length > 0 && <WidgetLayer api={wg} area={wm.area} leftInset={widgetInset} covered={wm.windows.some(w => w.maximized && !w.minimized)} onContext={openWidgetMenu} openTab={actions.open} env={widgetEnv} />}

      {skin === 'windows' && <DesktopIcons items={shortcutItems} onOpen={i => actions.open(i.tab)} onItemContext={(i, e) => openItemMenu(i.tab, e)} onMovePin={p.onMovePin} />}

      {wm.windows.map(w => (
        <WindowFrame key={w.tabId} win={w} area={wm.area} item={itemFor(w.tabId)} focused={focused === w.tabId} zIndex={rank.get(w.tabId) ?? 1}
          onFocus={() => actions.focus(w.tabId)} onMinimize={() => actions.minimize(w.tabId)}
          onMaximize={() => actions.maximize(w.tabId)} onClose={() => actions.close(w.tabId)}
          onMove={(x, y) => actions.move(w.tabId, x, y)} onResize={r => actions.resize(w.tabId, r)} dispatch={actions.dispatch} onSlot={w.tabId === 'pos' ? p.onPosSlot : undefined} chrome={chrome}>
          {p.content[w.tabId]}
        </WindowFrame>
      ))}

      {menuOpen && (
        <AppMenuPanel variant={skin === 'windows' ? 'start' : 'launchpad'} groups={groups} layout={p.layout} layoutBusy={p.layoutBusy}
          hasWindows={wm.windows.length > 0} onPick={pick} onClose={() => setMenuOpen(false)}
          onArrange={actions.arrange} onCloseAll={actions.closeAll} onChangeLayout={p.onChangeLayout} onAppearance={p.onOpenAppearance}
          pins={pinSet} onTogglePin={p.onTogglePin}
          account={skin === 'windows' ? { username: p.username, avatar: p.avatar, roleLabel: p.roleLabel, storeUrl: p.storeUrl, onEditProfile: p.onEditProfile, onAbout: p.onAbout, onLogout: p.onLogout,
            fullscreen: fs.supported ? { isFullscreen: fs.isFullscreen, onToggle: () => { void fs.toggle(); } } : undefined } : undefined} />
      )}

      {skin === 'windows' ? (
        <Taskbar startOpen={menuOpen} onToggleStart={() => setMenuOpen(o => !o)} onWindowClick={toggleFromBar} onWindowContext={openItemMenu}
          windows={wm.windows.map(w => ({ item: itemFor(w.tabId), minimized: w.minimized, focused: focused === w.tabId }))}
          tray={<>{fsButton}<span ref={chatSlotRef} className="dsk-chat-slot" />{p.renderBell('up')}{account('up')}</>} />
      ) : (
        <>
          <MenuBar windows={wm.windows.map(w => ({ tab: w.tabId, label: itemFor(w.tabId).label, minimized: w.minimized, maximized: w.maximized, focused: focused === w.tabId }))}
            actions={actions} layout={p.layout} layoutBusy={p.layoutBusy} onChangeLayout={p.onChangeLayout} onAppearance={p.onOpenAppearance}
            onAbout={p.onAbout} onEditProfile={p.onEditProfile} onLogout={p.onLogout} onShortcuts={() => setShowShortcuts(true)}
            fullscreen={fs.supported ? { isFullscreen: fs.isFullscreen, onToggle: () => { void fs.toggle(); } } : undefined} tray={<>{fsButton}<span ref={chatSlotRef} className="dsk-chat-slot" />{p.renderBell('down')}{account('down')}</>} />
          <Dock items={[...shortcutItems, ...windowedItems.filter(i => !pinSet.has(i.tab) && openTabs.has(i.tab))]} openTabs={openTabs} launchpadOpen={menuOpen} onLaunchpad={() => setMenuOpen(o => !o)}
            onItem={i => (focused === i.tab ? actions.minimize(i.tab) : actions.open(i.tab))} onItemContext={(i, e) => openItemMenu(i.tab, e)} pinned={pinSet} onMovePin={p.onMovePin} />
        </>
      )}

      {ctx && <ContextMenu x={ctx.x} y={ctx.y} items={ctx.items} label={ctx.label} returnFocus={ctx.trigger} bounds={wm.area} onClose={closeCtx} />}
      {showShortcuts && <ShortcutsDialog onClose={() => setShowShortcuts(false)} />}
    </div>
  );
}
