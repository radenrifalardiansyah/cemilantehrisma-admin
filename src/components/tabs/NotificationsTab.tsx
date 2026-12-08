'use client';

import { useState, useContext } from 'react';
import EmptyAddCard from '../EmptyAddCard';
import { Bell, ChevronLeft, ChevronRight, Search, LayoutGrid, BellRing, BellOff } from 'lucide-react';
import { useNotifications } from '@/components/NotificationsProvider';
import { useViewMode } from '@/lib/useViewMode';
import TopbarPortal from '@/components/TopbarPortal';
import Tooltip from '@/components/Tooltip';
import ViewToggle from '@/components/ViewToggle';
import PageSizeSelect from '@/components/PageSizeSelect';
import { TYPE_LABEL, fullTime } from '@/components/NotificationDetailModal';
import { useToast } from '@/components/Toast';
import { TYPE_ICON, READ_FILTERS, markAllNotificationsRead, timeAgo, type NotificationDoc, type ReadFilter } from '@/components/NotificationBell';
import PageLoader from '@/components/PageLoader';
import { useFinderList, ListChromeContext } from '@/lib/ListChromeContext';
import FinderList, { type FinderColumn } from '@/components/FinderList';
import { useWindowSections, type SectionGroup } from '@/lib/WindowSectionsContext';
import SectionFilterControls from '@/components/tabs/SectionFilterControls';

import { HEADER_BTN_H } from '@/lib/ui-constants';

// Riwayat lengkap notifikasi — beda dengan dropdown lonceng (NotificationBell) yang cuma
// menampilkan 50 terakhir tanpa pagination. Tab ini dipaginasi di client, pola yang sama
// dengan tab-tab lain (Materials, Consignment, dst). Data dari listener yang sama dengan
// NotificationBell (lihat NotificationsProvider) — bukan onSnapshot terpisah.
interface NotificationsTabProps {
  creds: string;
  username: string;
  onOpenNotification: (n: NotificationDoc) => void;
}

export default function NotificationsTab({ creds, username, onOpenNotification }: NotificationsTabProps) {
  const { notifications, loading, hasMore, loadMore } = useNotifications();
  const toast = useToast();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [view, setView] = useViewMode('notifications');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const unread = notifications.filter(n => !n.readBy?.includes(username));

  const markRead = (id: string) => {
    fetch(`/api/notifications/${id}/read`, { method: 'PATCH', headers: { 'x-admin-auth': creds } }).catch(() => {});
  };

  const markAllRead = () => {
    markAllNotificationsRead(creds, toast);
  };

  const [readFilter, setReadFilter] = useState<ReadFilter>('all');
  const filtered = notifications.filter(n =>
    (readFilter === 'all' || (readFilter === 'unread' ? !n.readBy?.includes(username) : !!n.readBy?.includes(username))) &&
    (!search || n.title.toLowerCase().includes(search.toLowerCase()) || n.message.toLowerCase().includes(search.toLowerCase()))
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const goPage = (p: number) => setPage(Math.max(1, Math.min(p, totalPages)));
  const resetPage = () => setPage(1);

  // Isi menu di sidebar jendela: Semua / Belum dibaca / Sudah dibaca. Filter murni di klien atas data yang sudah dimuat
  // provider (tanpa baca Firestore tambahan); jumlah = jumlah yang sudah dimuat (bisa ada notifikasi lama yang belum dimuat).
  const inChrome = useContext(ListChromeContext) !== null;
  const finder = useFinderList(view);
  const initialLoading = loading && notifications.length === 0;
  const READ_LABEL: Record<ReadFilter, string> = { all: 'Semua notifikasi', unread: 'Belum dibaca', read: 'Sudah dibaca' };
  const sectionGroups: SectionGroup[] = [{ id: 'read', items: READ_FILTERS.map(f => ({
    id: f.id, label: READ_LABEL[f.id], Icon: f.id === 'all' ? LayoutGrid : f.id === 'unread' ? BellRing : BellOff,
    count: initialLoading ? undefined : f.id === 'all' ? notifications.length : f.id === 'unread' ? unread.length : notifications.length - unread.length,
  })) }];
  const pickSection = (id: string) => { setReadFilter(id as ReadFilter); resetPage(); };
  const sections = useWindowSections({
    label: 'Filter Notifikasi', groups: sectionGroups, activeId: inChrome ? readFilter : null, onSelect: pickSection,
    title: readFilter === 'all' ? undefined : READ_LABEL[readFilter],
    statusText: initialLoading ? undefined : `${filtered.length} dari ${notifications.length} notifikasi`,
  });

  const handleClick = (n: NotificationDoc) => {
    if (!n.readBy?.includes(username)) markRead(n.id);
    setExpandedId(cur => (cur === n.id ? null : n.id));
  };

  // Kolom daftar Finder/Explorer. Status baca (titik + teks sr-only), jenis (badge), judul dan pesan ada di sel utama, waktu punya
  // kolom sendiri yang tidak disembunyikan; tujuan (tautan) dan pembuat ada di detail yang dibuka lewat tombol aksi. Muat di 560px.
  const notifColumns: FinderColumn<NotificationDoc>[] = [
    { key: 'state', srLabel: 'Status baca', width: '16px', cell: n => !n.readBy?.includes(username)
      ? <><span className="block w-2 h-2 rounded-full" aria-hidden="true" style={{ background: 'var(--accent)' }} /><span className="dsk-sr">Belum dibaca</span></>
      : <span className="dsk-sr">Sudah dibaca</span> },
    { key: 'no', header: 'No', width: '28px', hideBelow: 'lg', cell: (_n, i) => <span className="tabular-nums font-bold" style={{ color: 'var(--text-muted)' }}>{(safePage - 1) * (Number.isFinite(pageSize) ? pageSize : 0) + i + 1}</span> },
    { key: 'notif', header: 'Notifikasi', width: 'minmax(170px, 1fr)', cell: n => {
      const Icon = TYPE_ICON[n.type] ?? Bell;
      const isRead = n.readBy?.includes(username);
      return (
        <span className="flex items-center gap-2 min-w-0">
          <span className="w-6 h-6 rounded-md flex-shrink-0 flex items-center justify-center" aria-hidden="true" style={{ background: 'var(--surface-2)', color: 'var(--accent)' }}>
            <Icon size={13} />
          </span>
          <span className="block min-w-0 flex-1">
            <span className="flex items-center gap-1.5 min-w-0">
              <span className={`${isRead ? 'font-medium' : 'font-bold'} truncate`} title={n.title}>{n.title}</span>
              <span className="badge badge-gray flex-shrink-0 whitespace-nowrap">{TYPE_LABEL[n.type] ?? n.type}</span>
            </span>
            <span className="block text-[11px] truncate" title={n.message} style={{ color: 'var(--text-secondary)' }}>{n.message}</span>
          </span>
        </span>
      );
    } },
    { key: 'time', header: 'Waktu', width: '84px', cell: n => <span className="text-[11px] whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>{timeAgo(n.createdAt)}</span> },
    { key: 'actions', srLabel: 'Aksi', width: '32px', cell: n => {
      const expanded = expandedId === n.id;
      return (
        <div className="flex justify-end">
          <Tooltip label={expanded ? 'Tutup detail' : 'Lihat detail'}>
            <button aria-label={expanded ? `Tutup detail ${n.title}` : `Lihat detail ${n.title}`} aria-expanded={expanded} onClick={() => handleClick(n)} className="btn-ghost p-1.5">
              <ChevronRight size={13} style={{ transform: expanded ? 'rotate(90deg)' : undefined, transition: 'transform 0.15s' }} />
            </button>
          </Tooltip>
        </div>
      );
    } },
  ];

  // Muatan awal: loader saja — pencarian/filter/tombol baru tampil setelah datanya ada.
  if (loading && notifications.length === 0) return <PageLoader />;

  return (
    <div className="flex flex-col h-full">
      <TopbarPortal>
        {unread.length > 0 && (
          <button onClick={markAllRead} className="btn-ghost h-9 px-3 text-xs font-semibold" style={{ color: 'var(--accent)' }}>
            Tandai semua dibaca
          </button>
        )}
      </TopbarPortal>

      <div className="flex-1 overflow-y-auto thin-scrollbar">
        <div className="p-4 lg:p-6 animate-fade-up space-y-4">
          <div>
            <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>Notifikasi</h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {unread.length > 0 ? `${unread.length} belum dibaca` : 'Semua sudah dibaca'}
            </p>
          </div>

          {/* Header: search + view toggle */}
          <div className="flex flex-row items-center gap-2 sm:gap-3">
            {notifications.length > 0 && (
              <div className="relative flex-1 min-w-0">
                <Search size={14} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
                <input
                  value={search}
                  onChange={e => { setSearch(e.target.value); resetPage(); }}
                  className="input text-sm w-full"
                  style={{ paddingLeft: 38, height: HEADER_BTN_H }}
                  placeholder="Cari judul atau pesan notifikasi…"
                />
              </div>
            )}
            {notifications.length > 0 && (
              <div className="flex items-center gap-2 sm:justify-end flex-shrink-0">
                <ViewToggle mode={view} onChange={setView} height={HEADER_BTN_H} />
              </div>
            )}
          </div>

          {/* Sidebar tersembunyi: pill tampil lagi, jadi cukup chip; select pengganti tak diperlukan. */}
          <SectionFilterControls inChrome={inChrome} inSidebar groups={sectionGroups} activeId={readFilter} onSelect={pickSection}
            selectLabel="Filter notifikasi" activeLabel={READ_LABEL[readFilter]} />

          {notifications.length > 0 && !(inChrome && sections.inSidebar) && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {READ_FILTERS.map(f => (
                <button key={f.id} onClick={() => pickSection(f.id)}
                  className="text-xs font-semibold px-3 py-1.5 rounded-full cursor-pointer transition-colors"
                  style={readFilter === f.id ? { background: 'var(--accent)', color: '#fff' } : { background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
                  {f.label}
                </button>
              ))}
            </div>
          )}

          {loading ? (
            <PageLoader label="Memuat notifikasi" />
          ) : paginated.length === 0 ? (
            notifications.length === 0 ? (
              <EmptyAddCard label="Belum ada notifikasi" />
            ) : (
              <div className="card py-12 text-center">
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Tidak ada notifikasi yang cocok.</p>
              </div>
            )
          ) : finder ? (
            <FinderList label="Daftar notifikasi" style={finder} rows={paginated} rowKey={n => n.id} columns={notifColumns}
              detail={n => expandedId === n.id ? <NotificationRowDetail n={n} onOpen={onOpenNotification} /> : null} />
          ) : view === 'table' ? (
            <div className="card overflow-hidden divide-y divide-[var(--border-2)]" style={{ borderColor: 'var(--border-2)' }}>
              {paginated.map((n, idx) => {
                const Icon = TYPE_ICON[n.type] ?? Bell;
                const isRead = n.readBy?.includes(username);
                const rowNum = (safePage - 1) * (Number.isFinite(pageSize) ? pageSize : 0) + idx + 1;
                const expanded = expandedId === n.id;
                return (
                  <div key={n.id}>
                    <div
                      className="flex items-start gap-3 px-4 py-3"
                      style={{ background: isRead ? 'transparent' : 'var(--accent-bg)' }}
                    >
                      <span className="text-[11px] font-bold tabular-nums flex-shrink-0 w-5 text-center pt-2" style={{ color: 'var(--text-muted)' }}>
                        {rowNum}
                      </span>
                      <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: 'var(--surface-2)', color: 'var(--accent)' }}>
                        <Icon size={16} />
                      </div>
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-bold leading-snug" style={{ color: 'var(--text-primary)' }}>{n.title}</span>
                        <span className="block text-xs leading-snug mt-0.5" style={{ color: 'var(--text-secondary)' }}>{n.message}</span>
                        <span className="block text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>{timeAgo(n.createdAt)}</span>
                      </span>
                      <div className="flex items-center gap-1 flex-shrink-0 pt-1">
                        {!isRead && <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: 'var(--accent)' }} />}
                        <Tooltip label={expanded ? 'Tutup detail' : 'Lihat detail'}>
                          <button aria-label={expanded ? 'Tutup detail' : 'Lihat detail'} onClick={() => handleClick(n)} className="btn-ghost p-2">
                            <ChevronRight size={13} style={{ transform: expanded ? 'rotate(90deg)' : undefined, transition: 'transform 0.15s' }} />
                          </button>
                        </Tooltip>
                      </div>
                    </div>
                    {expanded && <NotificationRowDetail n={n} onOpen={onOpenNotification} />}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {paginated.map(n => {
                const Icon = TYPE_ICON[n.type] ?? Bell;
                const isRead = n.readBy?.includes(username);
                const expanded = expandedId === n.id;
                return (
                  <div key={n.id} className="card overflow-hidden" style={{ background: isRead ? undefined : 'var(--accent-bg)' }}>
                    <div className="p-4 flex flex-col gap-2">
                      <div className="flex items-center gap-2">
                        <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: 'var(--surface-2)', color: 'var(--accent)' }}>
                          <Icon size={16} />
                        </div>
                        <span className="text-sm font-bold truncate flex-1 min-w-0" style={{ color: 'var(--text-primary)' }}>{n.title}</span>
                        {!isRead && <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: 'var(--accent)' }} />}
                      </div>
                      <p className="text-xs leading-snug" style={{ color: 'var(--text-secondary)' }}>{n.message}</p>
                      <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{timeAgo(n.createdAt)}</p>
                    </div>
                    <div className="flex items-center justify-end px-4 py-2" style={{ borderTop: '1px solid var(--border-2)' }}>
                      <button onClick={() => handleClick(n)}
                        className="btn-ghost px-1.5 py-1.5 text-xs font-semibold flex items-center gap-1 flex-shrink-0">
                        Detail <ChevronRight size={12} style={{ transform: expanded ? 'rotate(90deg)' : undefined, transition: 'transform 0.15s' }} />
                      </button>
                    </div>
                    {expanded && <NotificationRowDetail n={n} onOpen={onOpenNotification} />}
                  </div>
                );
              })}
            </div>
          )}

          {filtered.length > 0 && (
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-3 flex-wrap">
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {filtered.length} notifikasi · halaman {safePage} dari {totalPages}
                </p>
                <PageSizeSelect value={pageSize} onChange={n => { setPageSize(n); resetPage(); }} />
              </div>
              {totalPages > 1 && (
                <div className="flex items-center gap-1">
                  <Tooltip label="Halaman sebelumnya">
                    <button aria-label="Halaman sebelumnya" onClick={() => goPage(safePage - 1)} disabled={safePage === 1} className="btn-ghost p-2 disabled:opacity-30">
                      <ChevronLeft size={14} />
                    </button>
                  </Tooltip>
                  {Array.from({ length: totalPages }, (_, i) => i + 1)
                    .filter(n => n === 1 || n === totalPages || Math.abs(n - safePage) <= 1)
                    .reduce<(number | '…')[]>((acc, n, i, arr) => {
                      if (i > 0 && n - (arr[i - 1] as number) > 1) acc.push('…');
                      acc.push(n); return acc;
                    }, [])
                    .map((n, i) =>
                      n === '…'
                        ? <span key={`e${i}`} className="px-1 text-xs" style={{ color: 'var(--text-muted)' }}>…</span>
                        : <button key={n} onClick={() => goPage(n as number)}
                            className="w-8 h-8 rounded-lg text-xs font-semibold transition-colors"
                            style={safePage === n ? { background: 'var(--accent)', color: '#fff' } : { color: 'var(--text-secondary)', background: 'var(--surface)' }}>
                            {n}
                          </button>
                    )
                  }
                  <Tooltip label="Halaman berikutnya">
                    <button aria-label="Halaman berikutnya" onClick={() => goPage(safePage + 1)} disabled={safePage === totalPages} className="btn-ghost p-2 disabled:opacity-30">
                      <ChevronRight size={14} />
                    </button>
                  </Tooltip>
                </div>
              )}
            </div>
          )}

          {hasMore && (
            <div className="flex justify-center">
              <button onClick={loadMore} className="btn-ghost h-9 px-4 text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                Muat notifikasi lebih lama
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function NotificationRowDetail({ n, onOpen }: { n: NotificationDoc; onOpen: (n: NotificationDoc) => void }) {
  return (
    <div className="px-4 pb-4 pt-3 space-y-3" style={{ background: 'var(--surface-2)', borderTop: '1px solid var(--border-2)' }}>
      <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{n.message}</p>
      <div className="grid grid-cols-2 gap-y-1 gap-x-3">
        <p className="text-[11px] min-w-0" style={{ color: 'var(--text-muted)' }}>Dibuat oleh</p>
        <p className="text-[11px] font-semibold text-right min-w-0 break-words" style={{ color: 'var(--text-primary)' }}>{n.actorUsername} ({n.actorRole})</p>
        <p className="text-[11px] min-w-0" style={{ color: 'var(--text-muted)' }}>Waktu</p>
        <p className="text-[11px] font-semibold text-right min-w-0 break-words" style={{ color: 'var(--text-primary)' }}>{fullTime(n)}</p>
      </div>
      {n.link && (
        <button onClick={() => onOpen(n)} className="btn-primary text-xs h-8 px-3">
          Lihat {TYPE_LABEL[n.type] ?? ''}
        </button>
      )}
    </div>
  );
}
