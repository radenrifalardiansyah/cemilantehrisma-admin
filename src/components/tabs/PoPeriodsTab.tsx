'use client';

import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, CalendarClock, ChevronRight, Download, Loader2, MessageCircle, Package, Pencil, Play, Plus, Receipt, RefreshCw, RotateCcw, Search, Square, Trash2, X, AlertTriangle, ExternalLink, LayoutGrid, Users, ChefHat, FilePen, CircleCheck, CircleX, Clock,
} from 'lucide-react';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/Confirm';
import Tooltip from '@/components/Tooltip';
import ActionMenu, { type MenuItem } from '@/components/ActionMenu';
import TopbarPortal from '@/components/TopbarPortal';
import PageLoader from '@/components/PageLoader';
import Pagination from '@/components/Pagination';
import ViewToggle from '@/components/ViewToggle';
import { useViewMode, type ViewMode } from '@/lib/useViewMode';
import { HEADER_BTN_H } from '@/lib/ui-constants';
import Modal from '@/components/Modal';
import Field from '@/components/Field';
import NumberInput from '@/components/NumberInput';
import SearchSelect, { type SearchSelectOption } from '@/components/SearchSelect';
import DateTimeInput, { DateInput } from '@/components/DateTimeInput';
import { formatRp, formatDate } from '@/lib/format';
import { useOnDataRevision } from '@/lib/data-sync';
import { ListChromeContext, useFinderList } from '@/lib/ListChromeContext';
import FinderList, { type FinderColumn } from '@/components/FinderList';
import { useWindowSections, type SectionGroup } from '@/lib/WindowSectionsContext';
import SectionFilterControls from '@/components/tabs/SectionFilterControls';
import type { Action } from '@/types/rbac';
import {
  buildPayload, closesAtPassed, emptyForm, fromLocalInput, periodBadge, periodPrimaryAction, poDiscountPct, quotaChanges, toDateOnly, toLocalInput, usedPercent, validateForm, validateReopenTime,
  type FormItem, type PeriodForm, type PoStatus,
} from '@/lib/po-periods-ui';
import { buildPoAdminSummary, buildPoAnnouncement, buildPoMessage, formatPickupDate, poShareLink, poWaLink, type PoWaKind } from '@/lib/po-wa-templates';
import { SITE_URL, WHATSAPP_NUMBER } from '@/lib/branding';

interface PeriodRow {
  id: string; name: string; opensAt: string; closesAt: string; status: PoStatus; effectiveOpen: boolean;
  pickupDate: string | null; pickupNote: string | null; paymentNote: string | null;
  itemCount?: number; totalQuota?: number; totalOrdered?: number; totalRemaining?: number; orderCount?: number;
}
interface DetailItem {
  productId: string; productName: string; weight: string; quota: number; used: number; remaining: number;
  priceOverride: number | null; catalogPrice: number; warehouseStock: number;
}
interface PeriodDetail extends PeriodRow { items: DetailItem[] }
interface Participant {
  orderId: string; invoiceNo: string; customerName: string; customerPhone: string; source: string;
  items: { name: string; weight?: string; qty: number; price?: number; subtotal?: number }[];
  total: number; status: string; paymentStatus: string; fulfillmentStatus: string | null; createdAt: string;
}
interface RecapRow { productId: string; productName: string; quota: number; ordered: number; pending: number; remaining: number; warehouseStock: number; shortage: number }
interface RecapTotals { quota: number; ordered: number; pending: number; remaining: number; shortage: number; orders: number }
type ActionTarget = { id: string; name: string; opensAt: string; closesAt: string };
interface ProductOpt { id: string; name: string; weight: string; price: number; stockQty: number; published?: boolean }

type SubTab = 'ringkasan' | 'peserta' | 'rekap';
const SUB_TABS: { id: SubTab; label: string }[] = [{ id: 'ringkasan', label: 'Produk & Kuota' }, { id: 'peserta', label: 'Peserta' }, { id: 'rekap', label: 'Rekap Produksi' }];
const SUB_ICONS = { ringkasan: Package, peserta: Users, rekap: ChefHat } as const;

// Filter status daftar periode (sidebar jendela). 'lewat' = status Buka tetapi di luar jam buka/tutup.
type StatusFilter = 'all' | 'draft' | 'open' | 'lewat' | 'closed';
const STATUS_ITEMS: { id: Exclude<StatusFilter, 'all'>; label: string; Icon: typeof FilePen }[] = [
  { id: 'draft', label: 'Draft', Icon: FilePen },
  { id: 'open', label: 'Buka', Icon: CircleCheck },
  { id: 'lewat', label: 'Buka (sudah lewat tanggal)', Icon: Clock },
  { id: 'closed', label: 'Tutup', Icon: CircleX },
];
const statusOf = (p: { status: PoStatus; effectiveOpen: boolean }): Exclude<StatusFilter, 'all'> =>
  p.status === 'draft' ? 'draft' : p.status === 'closed' ? 'closed' : p.effectiveOpen ? 'open' : 'lewat';

const WA_KINDS: { id: PoWaKind; label: string }[] = [
  { id: 'confirm', label: 'Konfirmasi pesanan' },
  { id: 'ready', label: 'Siap diambil' },
  { id: 'closed', label: 'PO ditutup / produksi mulai' },
  { id: 'done', label: 'Selesai + minta ulasan' },
];
// Pesanan yang masih perlu dikabari lewat WA massal: bukan yang sudah selesai atau dibatalkan.
const isOpenOrderStatus = (status: string) => status !== 'dibatalkan' && status !== 'selesai' && status !== 'done';
const isDoneOrderStatus = (status: string) => status === 'selesai' || status === 'done';
// Penerima WA massal: jenis 'Selesai + minta ulasan' hanya untuk pesanan yang sudah selesai; jenis lain untuk yang belum selesai/dibatalkan.
const bulkEligible = (kind: PoWaKind, status: string) => (kind === 'done' ? isDoneOrderStatus(status) : isOpenOrderStatus(status));
const ORDER_STATUS: Record<string, string> = { baru: 'Baru', selesai: 'Selesai', done: 'Selesai', dibatalkan: 'Dibatalkan' };

// PO Berperiode: daftar periode + form, dan detail periode (ringkasan item, Peserta dengan WA semi-manual, Rekap Produksi).
// WhatsApp HANYA membuka tautan (tidak ada pengiriman otomatis). Aturan kuota/status dijaga server; UI menampilkan pesan server apa adanya.
// ───────────────────────── Komponen daftar bersama (pola Pesanan: baris bernomor + kartu) ─────────────────────────
const ICON_TONE = {
  neutral: { background: 'var(--surface-2)', color: 'var(--text-secondary)' },
  success: { background: 'var(--surface-2)', color: 'var(--success)' },
  danger: { background: 'var(--danger-bg)', color: 'var(--danger)' },
  accent: { background: 'var(--accent-bg)', color: 'var(--accent)' },
} as const;

function IconBtn({ label, onClick, href, disabled, tone = 'neutral', children }: {
  label: string; onClick?: () => void; href?: string; disabled?: boolean; tone?: keyof typeof ICON_TONE; children: React.ReactNode;
}) {
  const cls = 'w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 disabled:opacity-40';
  return (
    <Tooltip label={label}>
      {href
        ? <a href={href} target="_blank" rel="noopener noreferrer" aria-label={label} className={cls} style={ICON_TONE[tone]}>{children}</a>
        : <button type="button" aria-label={label} onClick={onClick} disabled={disabled} className={cls} style={ICON_TONE[tone]}>{children}</button>}
    </Tooltip>
  );
}

/** Aksi satu periode: 1 tombol utama berlabel (lebar tetap) + menu "⋯" (Ubah, Hapus) + chevron Detail. */
function PeriodActions({ p, canEdit, canDelete, busy, onAction, onEdit, onDelete, onDetail }: {
  p: PeriodRow; canEdit: boolean; canDelete: boolean; busy: string | null;
  onAction: (a: 'open' | 'close' | 'reopen') => void; onEdit: () => void; onDelete: () => void; onDetail: () => void;
}) {
  const primary = periodPrimaryAction(p.status, canEdit);
  const hasOrders = (p.orderCount ?? 0) > 0;
  const loading = !!primary && busy === p.id + primary.action;
  const items: MenuItem[] = [];
  if (canEdit && p.status !== 'closed') items.push({ id: 'edit', label: 'Ubah', Icon: Pencil, disabled: busy === p.id + 'edit', onSelect: onEdit });
  if (canDelete) {
    if (items.length > 0) items.push({ id: 'sep', separator: true });
    items.push({ id: 'delete', label: hasOrders ? 'Hapus periode (sudah ada pesanan)' : 'Hapus periode', Icon: Trash2, danger: true, disabled: !!busy || hasOrders, onSelect: onDelete });
  }
  return (
    <>
      {primary
        ? (
          <IconBtn label={primary.action === 'reopen' ? 'Buka kembali periode' : `${primary.label} periode`} tone={primary.action === 'close' ? 'neutral' : 'success'}
            disabled={!!busy} onClick={() => onAction(primary.action)}>
            {loading ? <Loader2 size={12} className="animate-spin" /> : primary.action === 'open' ? <Play size={12} /> : primary.action === 'close' ? <Square size={12} /> : <RotateCcw size={12} />}
          </IconBtn>
        )
        : <span aria-hidden className="hidden sm:block w-7 h-7 flex-shrink-0" />}
      {items.length > 0 && <ActionMenu items={items} label="Aksi lainnya" menuLabel={`Aksi periode ${p.name}`} />}
      <IconBtn label="Lihat Detail" onClick={onDetail}><ChevronRight size={12} /></IconBtn>
    </>
  );
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative flex-1 min-w-0">
      <Search size={14} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
      <input value={value} onChange={e => onChange(e.target.value)} className="input text-sm w-full" style={{ paddingLeft: 38, height: HEADER_BTN_H }} placeholder={placeholder} aria-label={placeholder} />
    </div>
  );
}

function ListShell({ view, children }: { view: 'table' | 'card'; children: React.ReactNode }) {
  return view === 'table'
    ? <div className="card overflow-hidden divide-y divide-[var(--border-2)]" style={{ borderColor: 'var(--border-2)' }}>{children}</div>
    : <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">{children}</div>;
}

/** Ikon tile 28px untuk sel utama daftar Finder (padanan avatar 40px tampilan Klasik); hiasan, disembunyikan di daftar sempit (<=560px). */
function FinderTile({ children, danger }: { children: React.ReactNode; danger?: boolean }) {
  return (
    <span className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 @max-[560px]/fl:hidden" aria-hidden="true" style={{ background: danger ? 'var(--danger-bg)' : 'var(--accent-bg)', color: danger ? 'var(--danger)' : 'var(--accent)' }}>{children}</span>
  );
}

/** Satu entri daftar: baris (view 'table') atau kartu (view 'card'), meniru Pesanan. */
function Entry({ view, num, icon, title, badges, subtitle, extra, value, valueSub, actions, danger, muted }: {
  view: 'table' | 'card'; num: number; icon: React.ReactNode; title: React.ReactNode; badges?: React.ReactNode; subtitle?: React.ReactNode; extra?: React.ReactNode;
  value?: React.ReactNode; valueSub?: React.ReactNode; actions?: React.ReactNode; danger?: boolean; muted?: boolean;
}) {
  const avatar = (
    <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: danger ? 'var(--danger-bg)' : 'var(--accent-bg)', color: danger ? 'var(--danger)' : 'var(--accent)' }}>{icon}</div>
  );
  const numEl = <span className="text-[11px] font-bold tabular-nums flex-shrink-0 w-5 text-center" style={{ color: 'var(--text-muted)' }} aria-label={`Nomor ${num}`}>{num}</span>;
  const main = (
    <div className="flex-1 min-w-0">
      <div className="flex items-center gap-1.5 flex-wrap">
        <div className="text-sm font-bold break-words" style={{ color: 'var(--text-primary)' }}>{title}</div>
        {badges}
      </div>
      {subtitle && <p className="text-xs tabular" style={{ color: 'var(--text-muted)' }}>{subtitle}</p>}
      {extra}
    </div>
  );
  const valueEl = value !== undefined && (
    <div className="text-right flex-shrink-0">
      <div className="text-sm font-extrabold tabular" style={{ color: 'var(--accent)' }}>{value}</div>
      {valueSub && <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{valueSub}</div>}
    </div>
  );
  if (view === 'card') {
    return (
      <div className="card overflow-hidden relative" style={{ ...(danger ? { background: 'var(--danger-bg)' } : null), ...(muted ? { opacity: 0.6 } : null) }}>
        <div className="p-4 space-y-3">
          <div className="flex items-start gap-3">{numEl}{avatar}{main}</div>
          {(valueEl || actions) && (
            <div className="flex items-center justify-between gap-2 pt-1 flex-wrap" style={{ borderTop: '1px solid var(--border-2)' }}>
              <div>{valueEl}</div>
              <div className="flex items-center gap-1 flex-wrap justify-end">{actions}</div>
            </div>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 px-4 py-3.5" style={{ ...(danger ? { background: 'var(--danger-bg)' } : null), ...(muted ? { opacity: 0.6 } : null) }}>
      <div className="flex items-center gap-3">
        {numEl}{avatar}{main}
        <div className="hidden sm:block">{valueEl}</div>
        <div className="hidden sm:flex items-center gap-1 flex-shrink-0">{actions}</div>
      </div>
      {(valueEl || actions) && (
        <div className="flex items-center justify-between gap-2 sm:hidden">
          <div className="text-left [&>div]:text-left">{valueEl}</div>
          <div className="flex items-center gap-1 flex-shrink-0 flex-wrap justify-end">{actions}</div>
        </div>
      )}
    </div>
  );
}

function QuotaBar({ ordered, quota, className = '' }: { ordered: number; quota: number; className?: string }) {
  const pct = usedPercent(ordered, quota);
  return (
    <span className={`block h-1.5 rounded-full overflow-hidden ${className}`} style={{ background: 'var(--border-2)' }} role="progressbar" aria-label="Kuota terpakai" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: pct >= 100 ? 'var(--danger)' : 'var(--accent)' }} />
    </span>
  );
}

// Paging sederhana (default 10/halaman) untuk daftar di tab ini; `offset` dipakai untuk penomoran lintas halaman.
function usePager<T>(items: T[], unit: string) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const size = Number.isFinite(pageSize) ? pageSize : Math.max(1, items.length);
  const totalPages = Math.max(1, Math.ceil(items.length / size));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * size;
  const node = items.length === 0 ? null : (
    <Pagination total={items.length} safePage={safePage} totalPages={totalPages} pageSize={pageSize} unit={unit}
      onPageSize={n => { setPageSize(n); setPage(1); }} onGoPage={n => setPage(Math.max(1, Math.min(n, totalPages)))} />
  );
  return { rows: items.slice(offset, offset + size), offset, node };
}

export default function PoPeriodsTab({ creds, can, onOpenOrder, onAddOrder }: { creds: string; can: (a: Action) => boolean; onOpenOrder?: (invoiceNo: string) => void; onAddOrder?: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const canCreate = can('create'), canEdit = can('edit'), canDelete = can('delete');
  const headers = useMemo(() => ({ 'Content-Type': 'application/json', 'x-admin-auth': creds }), [creds]);
  const toastRef = useRef(toast);
  useEffect(() => { toastRef.current = toast; });

  const [periods, setPeriods] = useState<PeriodRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [form, setForm] = useState<{ mode: 'create' | 'edit'; id?: string; status?: PoStatus; before: DetailItem[]; value: PeriodForm } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [detailRev, setDetailRev] = useState(0);
  const [reopenFor, setReopenFor] = useState<ActionTarget | null>(null);
  const [listView, setListView] = useViewMode('po-periods');
  const finder = useFinderList(listView); // daftar Finder/Explorer di jendela desktop berchrome (tampilan Tabel); selain itu null = markup lama
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sub, setSub] = useState<SubTab>('ringkasan');   // sub-tab detail (dikendalikan sidebar jendela atau pill)
  const openDetail = (id: string) => { setSub('ringkasan'); setDetailId(id); };
  const filteredPeriods = useMemo(() => {
    const k = q.trim().toLowerCase();
    return periods.filter(p => (statusFilter === 'all' || statusOf(p) === statusFilter) && (!k || p.name.toLowerCase().includes(k)));
  }, [periods, q, statusFilter]);
  const pager = usePager(filteredPeriods, 'periode');

  const loadList = useCallback(async () => {
    setLoading(true); setLoadError('');
    try {
      const res = await fetch('/api/po-periods', { headers: { 'x-admin-auth': creds }, cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setLoadError(d.error ?? 'Gagal memuat periode.'); return; }
      setPeriods(d.periods ?? []);
    } catch { setLoadError('Gagal memuat periode. Periksa koneksi lalu coba lagi.'); } finally { setLoading(false); }
  }, [creds]);
  useEffect(() => { loadList(); }, [loadList]);

  const refreshAll = () => { loadList(); setDetailRev(n => n + 1); };
  // Pesanan masuk/selesai (Kasir, Pesanan) mengubah stok/produk: segarkan senyap daftar, Peserta, dan Rekap.
  useOnDataRevision('products', refreshAll);

  // ── Aksi status ──
  const runAction = async (p: ActionTarget, action: 'open' | 'close' | 'reopen', closesAt?: string): Promise<string | null> => {
    // Buka kembali dengan waktu tutup yang sudah lewat: minta waktu tutup baru dulu (dialog), baru kirim.
    if (action === 'reopen' && closesAt === undefined && closesAtPassed(p.closesAt)) { setReopenFor(p); return null; }
    if (closesAt === undefined) {
      const text = {
        open: { title: 'Buka periode?', message: `Periode "${p.name}" akan dibuka: pelanggan bisa memesan di toko online dan Kasir sampai waktu tutup. Hanya satu periode yang boleh terbuka.`, label: 'Buka periode' },
        reopen: { title: 'Buka kembali periode?', message: `Periode "${p.name}" akan dibuka kembali untuk pemesanan sampai waktu tutup semula.`, label: 'Buka kembali' },
        close: { title: 'Tutup periode?', message: `Periode "${p.name}" ditutup: pelanggan tidak bisa memesan lagi. Pesanan yang sudah masuk tetap ada.`, label: 'Tutup periode' },
      }[action];
      if (!await confirm({ title: text.title, message: text.message, confirmLabel: text.label, danger: action === 'close' })) return null;
    }
    setBusy(p.id + action);
    try {
      const res = await fetch(`/api/po-periods/${p.id}/${action}`, {
        method: 'POST', headers, ...(closesAt !== undefined ? { body: JSON.stringify({ closesAt }) } : {}),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { const msg = d.error ?? 'Gagal mengubah status periode.'; if (closesAt === undefined) toast.error(msg); return msg; }
      toast.success(action === 'close' ? 'Periode ditutup.' : 'Periode dibuka.');
      setReopenFor(null);
      refreshAll();
      return null;
    } catch { const msg = 'Gagal mengubah status periode.'; if (closesAt === undefined) toast.error(msg); return msg; } finally { setBusy(null); }
  };

  const deletePeriod = async (p: { id: string; name: string }) => {
    if (!await confirm({ title: 'Hapus periode?', message: `Periode "${p.name}" beserta daftar produk dan kuotanya akan dihapus permanen. Periode yang sudah punya pesanan tidak bisa dihapus.`, danger: true })) return;
    setBusy(p.id + 'delete');
    try {
      const res = await fetch(`/api/po-periods/${p.id}`, { method: 'DELETE', headers });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(d.error ?? 'Gagal menghapus periode.'); return; }
      toast.success('Periode dihapus.');
      setDetailId(null);
      loadList();
    } catch { toast.error('Gagal menghapus periode.'); } finally { setBusy(null); }
  };

  // ── Form buat/ubah ──
  const openCreate = () => setForm({ mode: 'create', before: [], value: emptyForm() });
  const openEdit = async (id: string) => {
    setBusy(id + 'edit');
    try {
      const res = await fetch(`/api/po-periods/${id}`, { headers: { 'x-admin-auth': creds }, cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(d.error ?? 'Gagal memuat periode.'); return; }
      const p = d.period as PeriodDetail;
      setForm({
        mode: 'edit', id: p.id, status: p.status, before: p.items,
        value: {
          name: p.name, opensAt: toLocalInput(p.opensAt), closesAt: toLocalInput(p.closesAt),
          pickupDate: toDateOnly(p.pickupDate), pickupNote: p.pickupNote ?? '', paymentNote: p.paymentNote ?? '',
          items: p.items.map(i => ({
            productId: i.productId, name: i.productName, weight: i.weight, catalogPrice: i.catalogPrice, warehouseStock: i.warehouseStock,
            quota: String(i.quota), price: i.priceOverride != null ? String(i.priceOverride) : '', used: i.used,
          })),
        },
      });
    } catch { toast.error('Gagal memuat periode.'); } finally { setBusy(null); }
  };

  // Mengembalikan pesan galat (ditampilkan di dalam form) atau null bila berhasil.
  const saveForm = async (): Promise<string | null> => {
    if (!form) return null;
    const invalid = validateForm(form.value);
    if (invalid) return invalid;
    if (form.mode === 'edit' && form.status === 'open') {
      const changes = quotaChanges(form.before, form.value);
      if (changes.length > 0 && !await confirm({
        title: 'Ubah kuota periode yang sedang buka?',
        message: `Periode ini sedang berjalan dan pelanggan bisa memesan. Perubahan: ${changes.join('; ')}. Kuota tidak boleh di bawah jumlah yang sudah dipesan.`,
        confirmLabel: 'Ya, simpan perubahan',
      })) return 'Perubahan dibatalkan.';
    }
    try {
      const res = await fetch(form.mode === 'create' ? '/api/po-periods' : `/api/po-periods/${form.id}`, {
        method: form.mode === 'create' ? 'POST' : 'PUT', headers, body: JSON.stringify(buildPayload(form.value)),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return d.error ?? 'Gagal menyimpan periode.';
      toast.success(form.mode === 'create' ? 'Periode dibuat sebagai Draft. Buka periode bila sudah siap menerima pesanan.' : 'Periode disimpan.');
      setForm(null);
      refreshAll();
      return null;
    } catch { return 'Gagal menyimpan periode. Periksa koneksi lalu coba lagi.'; }
  };

  // Sidebar jendela: daftar = filter status; detail = sub-tab periode. Dipanggil sebelum early return. Hitungan hanya setelah daftar termuat.
  const inChrome = useContext(ListChromeContext) !== null;
  const listLoaded = !loading && !loadError;
  const statusCount = (id: StatusFilter) => (listLoaded ? periods.filter(p => id === 'all' || statusOf(p) === id).length : undefined);
  const statusGroups: SectionGroup[] = [
    { id: 'all', items: [{ id: 'all', label: 'Semua periode', Icon: LayoutGrid, count: statusCount('all') }] },
    { id: 'status', label: 'Status', items: STATUS_ITEMS
      .filter(it => it.id !== 'lewat' || statusFilter === 'lewat' || !listLoaded || periods.some(p => statusOf(p) === 'lewat'))
      .map(it => ({ id: it.id, label: it.label, Icon: it.Icon, count: statusCount(it.id) })) },
  ];
  const detailGroups: SectionGroup[] = [{ id: 'po-sub', items: SUB_TABS.map(t => ({ id: t.id, label: t.label, Icon: SUB_ICONS[t.id] })) }];
  const statusLabel = statusFilter === 'all' ? 'Semua periode' : STATUS_ITEMS.find(i => i.id === statusFilter)!.label;
  const pickStatus = (id: string) => setStatusFilter(id as StatusFilter);
  const sections = useWindowSections(detailId
    ? { label: 'Sub-menu PO Berperiode', groups: detailGroups, activeId: sub, onSelect: id => setSub(id as SubTab), title: SUB_TABS.find(t => t.id === sub)?.label }
    : { label: 'Filter PO Berperiode', groups: statusGroups, activeId: statusFilter, onSelect: pickStatus,
        title: statusFilter === 'all' ? undefined : statusLabel,
        statusText: listLoaded ? `${filteredPeriods.length} dari ${periods.length} periode` : undefined });

  // Kolom daftar Finder/Explorer (hanya dipakai bila finder aktif). Semua info (nama, badge status, jadwal, jumlah produk/pesanan, kuota) tampil di semua lebar.
  // Lebar minimum (semua set sama): 28+170+100+96 + 3*8 gap + 20 padding = 438px (<560). Aksi terbanyak 3 tombol (3*28+2*4=92 <= 96).
  const periodColumns: FinderColumn<PeriodRow>[] = [
    { key: 'no', header: 'No', width: '28px', cell: (_p, i) => <span className="tabular-nums font-bold" style={{ color: 'var(--text-muted)' }}>{pager.offset + i + 1}</span> },
    { key: 'name', header: 'Periode', width: 'minmax(170px, 1fr)', cell: p => {
      const b = periodBadge(p);
      return (
        <div className="flex items-center gap-2 min-w-0">
        <FinderTile><CalendarClock size={14} /></FinderTile>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <button onClick={() => openDetail(p.id)} className="font-bold truncate min-w-0 text-left hover:underline underline-offset-2" title={p.name}>{p.name}</button>
            <span className={`badge ${b.cls} text-[10px] flex-shrink-0`} title={b.hint}>{b.label}</span>
          </div>
          <div className="truncate text-[11px] tabular" style={{ color: 'var(--text-muted)' }} title={`${formatDate(p.opensAt, 'datetime')} sampai ${formatDate(p.closesAt, 'datetime')}`}>
            {formatDate(p.opensAt, 'datetime')} sampai {formatDate(p.closesAt, 'datetime')}
          </div>
          <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>{p.itemCount ?? 0} produk · {p.orderCount ?? 0} pesanan</div>
        </div>
        </div>
      );
    } },
    { key: 'quota', header: 'Kuota', width: '100px', align: 'right', cell: p => (
      <div>
        <span className="font-bold tabular" style={{ color: 'var(--accent)' }}>{p.totalOrdered ?? 0}/{p.totalQuota ?? 0}</span>
        <span className="block mt-1"><QuotaBar ordered={p.totalOrdered ?? 0} quota={p.totalQuota ?? 0} /></span>
      </div>
    ) },
    { key: 'act', srLabel: 'Aksi', width: '96px', cell: p => (
      <div className="flex items-center gap-1">
        <PeriodActions p={p} canEdit={canEdit} canDelete={canDelete} busy={busy}
          onAction={action => runAction(p, action)} onEdit={() => openEdit(p.id)} onDelete={() => deletePeriod(p)} onDetail={() => openDetail(p.id)} />
      </div>
    ) },
  ];

  const topbar = (
    <TopbarPortal>
      <Tooltip label="Muat ulang"><button aria-label="Muat ulang" onClick={refreshAll} className="btn-ghost p-2"><RefreshCw size={15} /></button></Tooltip>
    </TopbarPortal>
  );

  const reopenModal = reopenFor && (
    <ReopenModal key={reopenFor.id} target={reopenFor} onClose={() => setReopenFor(null)}
      onConfirm={iso => runAction(reopenFor, 'reopen', iso)} />
  );

  const formModal = form && (
    <PeriodFormModal key={form.id ?? 'new'} creds={creds} mode={form.mode} status={form.status} value={form.value}
      onChange={v => setForm(f => (f ? { ...f, value: v } : f))} onClose={() => setForm(null)} onSave={saveForm} />
  );

  if (detailId) {
    const row = periods.find(p => p.id === detailId);
    return (
      <>
        {topbar}
        <PeriodDetailView key={detailId} sub={sub} onSub={setSub} pills={!sections.inSidebar} creds={creds} id={detailId} rev={detailRev} summary={row} canEdit={canEdit} canDelete={canDelete} busy={busy}
          onBack={() => setDetailId(null)} onAction={runAction} onEdit={openEdit} onDelete={deletePeriod} onOpenOrder={onOpenOrder} onAddOrder={onAddOrder} />
        {formModal}
        {reopenModal}
      </>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {topbar}
      <div className="flex-1 overflow-y-auto thin-scrollbar">
        <div className="p-4 lg:p-6 animate-fade-up space-y-3">
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Pre-order dengan jadwal buka-tutup, kuota per produk, dan harga PO. Hanya satu periode yang boleh terbuka pada satu waktu.
          </p>
          {periods.length > 0 && (
            <div className="flex flex-row items-center gap-2 sm:gap-3">
              {/* Pilihan status: hanya di jendela chrome saat sidebar tersembunyi (sempit); chip aktif ada di bawah */}
              {inChrome && !sections.inSidebar && (
                <select className="input text-xs w-36 flex-shrink-0" style={{ height: HEADER_BTN_H }} aria-label="Filter status" value={statusFilter} onChange={e => pickStatus(e.target.value)}>
                  {statusGroups.flatMap(g => g.items).map(it => <option key={it.id} value={it.id}>{it.count === undefined ? it.label : `${it.label} (${it.count})`}</option>)}
                </select>
              )}
              <SearchBox value={q} onChange={setQ} placeholder="Cari nama periode…" />
              <ViewToggle mode={listView} onChange={setListView} height={HEADER_BTN_H} />
              {canCreate && <button aria-label="Periode Baru" onClick={openCreate} className="btn-primary text-sm flex-shrink-0" style={{ height: HEADER_BTN_H }}><Plus size={14} /> <span className="hidden sm:inline">Periode Baru</span></button>}
            </div>
          )}
          <SectionFilterControls inChrome={inChrome} inSidebar groups={statusGroups} activeId={statusFilter} onSelect={pickStatus} selectLabel="Filter status" activeLabel={statusLabel} />
          {loading && periods.length === 0 ? <PageLoader compact /> : loadError ? (
            <div className="card p-8 text-center space-y-3" role="alert">
              <p className="text-sm" style={{ color: 'var(--danger)' }}>{loadError}</p>
              <button onClick={loadList} className="btn-ghost text-sm"><RefreshCw size={14} /> Coba lagi</button>
            </div>
          ) : periods.length === 0 ? (
            <div className="card p-10 text-center space-y-3">
              <CalendarClock size={28} className="mx-auto" style={{ color: 'var(--text-muted)' }} />
              <p className="text-sm font-semibold">Belum ada periode PO</p>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Buat periode, pilih produk dan kuotanya, lalu buka agar pelanggan bisa memesan.</p>
              {canCreate && <button onClick={openCreate} className="btn-primary text-sm"><Plus size={14} /> Buat periode pertama</button>}
            </div>
          ) : (
            <>
              {filteredPeriods.length === 0 ? (
                <div className="card py-12 text-center"><p className="text-sm" style={{ color: 'var(--text-muted)' }}>Tidak ada periode yang cocok.</p></div>
              ) : finder ? (
                <FinderList label="Daftar periode PO" style={finder} rows={pager.rows} rowKey={p => p.id} columns={periodColumns} />
              ) : (
                <ListShell view={listView}>
                  {pager.rows.map((p, idx) => {
                    const b = periodBadge(p);
                    const ordered = p.totalOrdered ?? 0, quota = p.totalQuota ?? 0;
                    return (
                      <Entry key={p.id} view={listView} num={pager.offset + idx + 1}
                        icon={<CalendarClock size={17} />}
                        title={<button onClick={() => openDetail(p.id)} className="text-left hover:underline underline-offset-2">{p.name}</button>}
                        badges={<span className={`badge ${b.cls}`} title={b.hint}>{b.label}</span>}
                        subtitle={`${formatDate(p.opensAt, 'datetime')} sampai ${formatDate(p.closesAt, 'datetime')}`}
                        extra={<p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>{p.itemCount ?? 0} produk · {p.orderCount ?? 0} pesanan</p>}
                        value={<span className="tabular">{ordered}/{quota}</span>}
                        valueSub={<><span className="block w-24 ml-auto mb-1"><QuotaBar ordered={ordered} quota={quota} /></span>kuota terpakai</>}
                        actions={<PeriodActions p={p} canEdit={canEdit} canDelete={canDelete} busy={busy}
                          onAction={action => runAction(p, action)} onEdit={() => openEdit(p.id)} onDelete={() => deletePeriod(p)} onDetail={() => openDetail(p.id)} />}
                      />
                    );
                  })}
                </ListShell>
              )}
              {pager.node}
            </>
          )}
        </div>
      </div>
      {formModal}
      {reopenModal}
    </div>
  );
}

// ───────────────────────── Detail periode ─────────────────────────
function PeriodDetailView({ sub, onSub, pills, creds, id, rev, summary, canEdit, canDelete, busy, onBack, onAction, onEdit, onDelete, onOpenOrder, onAddOrder }: {
  sub: SubTab; onSub: (s: SubTab) => void; pills: boolean;
  creds: string; id: string; rev: number; summary?: PeriodRow; canEdit: boolean; canDelete: boolean; busy: string | null;
  onBack: () => void; onAction: (p: ActionTarget, a: 'open' | 'close' | 'reopen') => void;
  onEdit: (id: string) => void; onDelete: (p: { id: string; name: string }) => void; onOpenOrder?: (invoiceNo: string) => void; onAddOrder?: () => void;
}) {
  const [detail, setDetail] = useState<PeriodDetail | null>(null);
  const [error, setError] = useState('');
  const [itemsView, setItemsView] = useViewMode('po-items');
  const [partView, setPartView] = useViewMode('po-participants');
  const [recapView, setRecapView] = useViewMode('po-recap');
  const view = sub === 'ringkasan' ? itemsView : sub === 'peserta' ? partView : recapView;
  const setView = sub === 'ringkasan' ? setItemsView : sub === 'peserta' ? setPartView : setRecapView;
  const [sendingAdmin, setSendingAdmin] = useState(false);
  const toast = useToast();

  useEffect(() => {
    let alive = true;
    setError('');
    fetch(`/api/po-periods/${id}`, { headers: { 'x-admin-auth': creds }, cache: 'no-store' })
      .then(async r => { const d = await r.json().catch(() => ({})); if (!alive) return; if (!r.ok) setError(d.error ?? 'Gagal memuat periode.'); else setDetail(d.period); })
      .catch(() => { if (alive) setError('Gagal memuat periode. Periksa koneksi lalu coba lagi.'); });
    return () => { alive = false; };
  }, [creds, id, rev]);

  const p = detail ?? summary;
  const badge = p ? periodBadge(p) : null;
  const orderCount = summary?.orderCount ?? 0;
  // Pengumuman PO untuk dibagikan (tanpa nomor tujuan): pemilik memilih grup/kontak di WhatsApp lalu menekan Kirim sendiri.
  // Rekap untuk admin: siapa saja yang pesan dan produk apa yang harus disiapkan. Data diambil segar saat diklik; WhatsApp dibuka
  // ke nomor WA toko (Pengaturan) dengan pesan terisi, admin yang menekan Kirim (tidak ada pengiriman otomatis).
  const sendToAdmin = async () => {
    if (!detail) return;
    setSendingAdmin(true);
    try {
      const [ro, rs] = await Promise.all([
        fetch(`/api/po-periods/${detail.id}/orders`, { headers: { 'x-admin-auth': creds }, cache: 'no-store' }),
        fetch('/api/settings', { headers: { 'x-admin-auth': creds }, cache: 'no-store' }).catch(() => null),
      ]);
      const od = await ro.json().catch(() => ({}));
      if (!ro.ok) { toast.error(od.error ?? 'Gagal memuat pesanan PO.'); return; }
      const settings = rs && rs.ok ? ((await rs.json().catch(() => ({}))) as { settings?: { whatsapp?: string } }).settings : undefined;
      const text = buildPoAdminSummary(
        { name: detail.name, pickupDate: toDateOnly(detail.pickupDate), pickupNote: detail.pickupNote, paymentNote: detail.paymentNote },
        (od.orders ?? []) as Participant[],
      );
      const link = poWaLink(settings?.whatsapp?.trim() || WHATSAPP_NUMBER, text) ?? poShareLink(text);
      window.open(link, '_blank', 'noopener,noreferrer');
    } catch { toast.error('Gagal menyiapkan rekap. Periksa koneksi lalu coba lagi.'); } finally { setSendingAdmin(false); }
  };
  const shareAnnouncement = () => {
    if (!detail) return;
    const text = buildPoAnnouncement(
      { name: detail.name, closesAt: detail.closesAt, pickupDate: toDateOnly(detail.pickupDate), pickupNote: detail.pickupNote, paymentNote: detail.paymentNote },
      detail.items.map(i => ({ name: i.productName, weight: i.weight, quota: i.quota, price: i.priceOverride ?? i.catalogPrice, catalogPrice: i.catalogPrice })),
      SITE_URL,
    );
    window.open(poShareLink(text), '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto thin-scrollbar">
        <div className="p-4 lg:p-6 animate-fade-up space-y-4">
          <button onClick={onBack} className="btn-ghost text-xs"><ArrowLeft size={13} /> Semua periode</button>

          {!p ? (error ? (
            <div className="card p-8 text-center text-sm" role="alert" style={{ color: 'var(--danger)' }}>{error}</div>
          ) : <PageLoader compact />) : (
            <>
              <div className="card p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex-1 min-w-[220px]">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-base font-bold">{p.name}</h2>
                      {badge && <span className={`badge ${badge.cls}`}>{badge.label}</span>}
                    </div>
                    <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                      {formatDate(p.opensAt, 'datetime')} sampai {formatDate(p.closesAt, 'datetime')}
                    </p>
                    {badge && p.status === 'open' && !p.effectiveOpen && <p className="text-xs mt-1" style={{ color: 'var(--warning)' }}>{badge.hint}</p>}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {canEdit && p.status !== 'closed' && <button onClick={() => onEdit(p.id)} disabled={busy === p.id + 'edit'} className="btn-ghost text-xs">{busy === p.id + 'edit' ? <Loader2 size={13} className="animate-spin" /> : <Pencil size={13} />} Ubah</button>}
                    {canEdit && p.status === 'draft' && <button onClick={() => onAction(p, 'open')} disabled={!!busy} className="btn-primary text-xs"><Play size={13} /> Buka</button>}
                    {p.status === 'open' && (
                      <Tooltip label={detail ? 'Bagikan pengumuman PO ke WhatsApp (pilih grup atau kontak)' : 'Memuat produk…'}>
                        <button onClick={shareAnnouncement} disabled={!detail || !p.effectiveOpen} className="btn-primary text-xs"><MessageCircle size={13} /> Bagikan WA</button>
                      </Tooltip>
                    )}
                    {onAddOrder && p.status === 'open' && (
                      <Tooltip label={p.effectiveOpen ? 'Input pesanan PO manual lewat Kasir (mode Pesanan PO)' : 'Periode belum/sudah di luar jam buka: tidak bisa menerima pesanan'}>
                        <button onClick={onAddOrder} disabled={!p.effectiveOpen} className="btn-primary text-xs"><Plus size={13} /> Tambah Pesanan PO</button>
                      </Tooltip>
                    )}
                    {p.status !== 'draft' && (
                      <Tooltip label="Kirim rekap pemesan dan produk yang harus disiapkan ke WhatsApp admin">
                        <button onClick={sendToAdmin} disabled={!detail || sendingAdmin} className="btn-ghost text-xs">{sendingAdmin ? <Loader2 size={13} className="animate-spin" /> : <MessageCircle size={13} />} Kirim WA ke Admin</button>
                      </Tooltip>
                    )}
                    {canEdit && p.status === 'open' && <button onClick={() => onAction(p, 'close')} disabled={!!busy} className="btn-ghost text-xs"><Square size={13} /> Tutup</button>}
                    {canEdit && p.status === 'closed' && <button onClick={() => onAction(p, 'reopen')} disabled={!!busy} className="btn-primary text-xs"><RotateCcw size={13} /> Buka kembali</button>}
                    {canDelete && (
                      <Tooltip label={orderCount > 0 ? 'Sudah ada pesanan: tidak bisa dihapus' : 'Hapus periode'}>
                        <button aria-label="Hapus periode" onClick={() => onDelete(p)} disabled={!!busy || orderCount > 0} className="btn-ghost p-2" style={{ color: 'var(--danger)' }}><Trash2 size={14} /></button>
                      </Tooltip>
                    )}
                  </div>
                </div>
                {(p.pickupDate || p.pickupNote || p.paymentNote) && (
                  <dl className="grid gap-x-6 gap-y-2 text-xs sm:grid-cols-3 pt-3 border-t border-[var(--border-2)]">
                    {(p.pickupDate || p.pickupNote) && <div><dt style={{ color: 'var(--text-muted)' }}>Pengambilan</dt><dd className="font-medium break-words">{[formatPickupDate(toDateOnly(p.pickupDate)), p.pickupNote].filter(Boolean).join(', ')}</dd></div>}
                    {p.paymentNote && <div className="sm:col-span-2"><dt style={{ color: 'var(--text-muted)' }}>Catatan pembayaran</dt><dd className="font-medium break-words">{p.paymentNote}</dd></div>}
                  </dl>
                )}
              </div>

              <div className="flex items-center justify-between gap-3 flex-wrap">
                {pills ? (
                  <div className="flex gap-2 overflow-x-auto thin-scrollbar" role="tablist" aria-label="Bagian periode">
                    {SUB_TABS.map(({ id: k, label }) => (
                      <button key={k} role="tab" aria-selected={sub === k} className={`tab-chip ${sub === k ? 'active' : ''}`} onClick={() => onSub(k)}>{label}</button>
                    ))}
                  </div>
                ) : <span />}
                <ViewToggle mode={view} onChange={setView} height={HEADER_BTN_H} />
              </div>

              {sub === 'ringkasan' && <ItemsPanel detail={detail} error={error} view={itemsView} />}
              {sub === 'peserta' && detail && <ParticipantsPanel creds={creds} detail={detail} rev={rev} view={partView} onOpenOrder={onOpenOrder} />}
              {sub === 'rekap' && detail && <RecapPanel creds={creds} detail={detail} rev={rev} view={recapView} onSendAdmin={sendToAdmin} sendingAdmin={sendingAdmin} />}
              {sub !== 'ringkasan' && !detail && (error ? <div className="card p-6 text-center text-sm" style={{ color: 'var(--danger)' }}>{error}</div> : <PageLoader compact />)}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ReopenModal({ target, onClose, onConfirm }: { target: ActionTarget; onClose: () => void; onConfirm: (closesAtIso: string) => Promise<string | null> }) {
  const [value, setValue] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    const iso = fromLocalInput(value);
    const invalid = validateReopenTime(iso, target.opensAt);
    if (invalid) { setErr(invalid); return; }
    setSaving(true); setErr('');
    const e = await onConfirm(iso);
    if (e) setErr(e);
    setSaving(false);
  };
  return (
    <Modal onClose={() => !saving && onClose()} className="modal-md">
      <div className="modal-accent" />
      <span className="modal-handle" />
      <div className="modal-header">
        <div className="modal-header-left">
          <div className="modal-icon"><RotateCcw size={17} /></div>
          <div>
            <p className="modal-title">Buka kembali periode</p>
            <p className="modal-subtitle">{target.name}</p>
          </div>
        </div>
        <Tooltip label="Tutup"><button onClick={() => !saving && onClose()} className="modal-close" aria-label="Tutup"><X size={14} /></button></Tooltip>
      </div>
      <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Waktu tutup periode ini ({formatDate(target.closesAt, 'datetime')}) sudah lewat. Atur waktu tutup baru agar pelanggan bisa memesan lagi.
        </p>
        <Field label="Tutup pada" required><DateTimeInput value={value} onChange={x => { setErr(''); setValue(x); }} /></Field>
        {err && <p className="text-sm rounded-xl px-3 py-2" role="alert" style={{ background: 'var(--danger-bg)', color: 'var(--danger)', border: '1px solid var(--danger-border)' }}>{err}</p>}
      </div>
      <div className="modal-footer">
        <button onClick={onClose} disabled={saving} className="btn-ghost flex-1 justify-center">Batal</button>
        <button onClick={submit} disabled={saving} className="btn-primary flex-1 justify-center">{saving ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />} Buka kembali</button>
      </div>
    </Modal>
  );
}

function ItemsPanel({ detail, error, view }: { detail: PeriodDetail | null; error: string; view: ViewMode }) {
  const pager = usePager(detail?.items ?? [], 'produk');
  const finder = useFinderList(view);
  // Kolom Finder/Explorer. Lebar minimum (semua set sama): 28+170+110 + 2*8 gap + 20 padding = 344px (<560).
  const itemColumns: FinderColumn<DetailItem>[] = [
    { key: 'no', header: 'No', width: '28px', cell: (_i, idx) => <span className="tabular-nums font-bold" style={{ color: 'var(--text-muted)' }}>{pager.offset + idx + 1}</span> },
    { key: 'product', header: 'Produk', width: 'minmax(170px, 1fr)', cell: i => {
      const pct = poDiscountPct(i.catalogPrice, i.priceOverride);
      return (
        <div className="flex items-center gap-2 min-w-0">
        <FinderTile><Package size={14} /></FinderTile>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-bold truncate min-w-0" title={i.productName}>{i.productName}{i.weight ? <span className="font-normal" style={{ color: 'var(--text-muted)' }}> ({i.weight})</span> : null}</span>
            {pct !== null && <span className="badge badge-green text-[10px] flex-shrink-0" title={`Harga katalog ${formatRp(i.catalogPrice)}`}>Diskon {pct}%</span>}
            {i.remaining === 0 && <span className="badge badge-red text-[10px] flex-shrink-0">Kuota habis</span>}
          </div>
          <div className="truncate text-[11px] tabular" style={{ color: 'var(--text-muted)' }}>Kuota {i.quota} · terpakai {i.used} · sisa <b style={{ color: i.remaining === 0 ? 'var(--danger)' : undefined }}>{i.remaining}</b></div>
          <span className="block w-32 max-w-full mt-1"><QuotaBar ordered={i.used} quota={i.quota} /></span>
        </div>
        </div>
      );
    } },
    { key: 'price', header: 'Harga', width: '110px', align: 'right', cell: i => {
      const pct = poDiscountPct(i.catalogPrice, i.priceOverride);
      return (
        <div>
          <div className="font-bold tabular" style={{ color: 'var(--accent)' }}>{formatRp(i.priceOverride != null ? i.priceOverride : i.catalogPrice)}</div>
          <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {i.priceOverride != null ? (pct !== null ? <><s>{formatRp(i.catalogPrice)}</s> katalog</> : 'harga PO') : 'harga katalog'}
          </div>
        </div>
      );
    } },
  ];
  if (!detail) return error ? <div className="card p-6 text-center text-sm" style={{ color: 'var(--danger)' }}>{error}</div> : <PageLoader compact />;
  if (detail.items.length === 0) return <div className="card p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Belum ada produk di periode ini. Pakai Ubah untuk menambahkan produk dan kuota.</div>;
  return (
    <div className="space-y-3">
      {finder ? <FinderList label="Daftar produk periode" style={finder} rows={pager.rows} rowKey={i => i.productId} columns={itemColumns} /> : (
      <ListShell view={view}>
        {pager.rows.map((i, idx) => {
          const pct = poDiscountPct(i.catalogPrice, i.priceOverride);
          return (
            <Entry key={i.productId} view={view} num={pager.offset + idx + 1}
              icon={<Package size={17} />}
              title={<>{i.productName}{i.weight ? <span className="font-normal" style={{ color: 'var(--text-muted)' }}> ({i.weight})</span> : null}</>}
              badges={<>
                {pct !== null && <span className="badge badge-green" title={`Harga katalog ${formatRp(i.catalogPrice)}`}>Diskon {pct}%</span>}
                {i.remaining === 0 && <span className="badge badge-red">Kuota habis</span>}
              </>}
              subtitle={<>Kuota {i.quota} · terpakai {i.used} · sisa <b style={{ color: i.remaining === 0 ? 'var(--danger)' : undefined }}>{i.remaining}</b></>}
              extra={<span className="block w-40 max-w-full mt-1.5"><QuotaBar ordered={i.used} quota={i.quota} /></span>}
              value={i.priceOverride != null ? formatRp(i.priceOverride) : formatRp(i.catalogPrice)}
              valueSub={i.priceOverride != null
                ? (pct !== null ? <><s>{formatRp(i.catalogPrice)}</s> katalog</> : 'harga PO')
                : 'harga katalog'}
            />
          );
        })}
      </ListShell>
      )}
      {pager.node}
    </div>
  );
}

// ───────────────────────── Peserta ─────────────────────────
function ParticipantsPanel({ creds, detail, rev, view, onOpenOrder }: { creds: string; detail: PeriodDetail; rev: number; view: ViewMode; onOpenOrder?: (invoiceNo: string) => void }) {
  const [rows, setRows] = useState<Participant[] | null>(null);
  const [error, setError] = useState('');
  const [withCancelled, setWithCancelled] = useState(false);
  const [kind, setKind] = useState<PoWaKind>('confirm');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const finder = useFinderList(view);

  const seq = useRef(0);
  const load = useCallback(() => {
    const mine = ++seq.current; // abaikan respons lama bila toggle/periode/muat ulang berganti cepat
    setError('');
    fetch(`/api/po-periods/${detail.id}/orders${withCancelled ? '?withCancelled=1' : ''}`, { headers: { 'x-admin-auth': creds }, cache: 'no-store' })
      .then(async r => { const d = await r.json().catch(() => ({})); if (mine !== seq.current) return; if (!r.ok) setError(d.error ?? 'Gagal memuat peserta.'); else setRows(d.orders ?? []); })
      .catch(() => { if (mine === seq.current) setError('Gagal memuat peserta. Periksa koneksi lalu coba lagi.'); });
  }, [creds, detail.id, withCancelled]);
  useEffect(() => () => { seq.current++; }, []);
  useEffect(() => { load(); }, [load, rev]);

  const waPeriod = useMemo(() => ({ name: detail.name, pickupDate: toDateOnly(detail.pickupDate), pickupNote: detail.pickupNote, paymentNote: detail.paymentNote }), [detail]);
  const linkFor = useCallback((o: Participant, k: PoWaKind) =>
    poWaLink(o.customerPhone, buildPoMessage(k, waPeriod, { customerName: o.customerName, invoiceNo: o.invoiceNo, items: o.items, total: o.total }, `${SITE_URL}/pesanan`)), [waPeriod]);

  if (error) return <div className="card p-6 text-center space-y-3" role="alert"><p className="text-sm" style={{ color: 'var(--danger)' }}>{error}</p><button onClick={load} className="btn-ghost text-sm"><RefreshCw size={14} /> Coba lagi</button></div>;
  if (!rows) return <PageLoader compact />;

  const reachable = rows.filter(r => bulkEligible(kind, r.status) && linkFor(r, kind));
  const k = q.trim().toLowerCase();
  const visible = k ? rows.filter(o => `${o.customerName} ${o.invoiceNo} ${o.customerPhone ?? ''}`.toLowerCase().includes(k)) : rows;
  const size = Number.isFinite(pageSize) ? pageSize : Math.max(1, visible.length);
  const totalPages = Math.max(1, Math.ceil(visible.length / size));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * size;
  const pageRows = visible.slice(offset, offset + size);
  // Kolom Finder/Explorer. Nama, badge sumber/status/bayar, invoice, HP, barang dan keterangan "Tanpa nomor valid" ada di sel Peserta (membungkus, tak ada yang disembunyikan).
  // Lebar minimum (semua set sama): 28+190+100+28 + 3*8 gap + 20 padding = 390px (<560).
  const participantColumns: FinderColumn<Participant>[] = [
    { key: 'no', header: 'No', width: '28px', cell: (_o, i) => <span className="tabular-nums font-bold" style={{ color: 'var(--text-muted)' }}>{offset + i + 1}</span> },
    { key: 'who', header: 'Peserta', width: 'minmax(190px, 1fr)', cell: o => {
      const cancelled = o.status === 'dibatalkan';
      const link = linkFor(o, kind);
      return (
        <div className="flex items-center gap-2 min-w-0">
        <FinderTile danger={cancelled}><Receipt size={14} /></FinderTile>
        <div className="min-w-0 flex-1" style={{ whiteSpace: 'normal' }}>
          <div className="flex items-center gap-1 flex-wrap min-w-0">
            <span className="font-bold break-words min-w-0">{o.customerName}</span>
            <span className={`badge ${o.source === 'portal' ? 'badge-blue' : 'badge-gray'} text-[10px]`}>{o.source === 'portal' ? 'Website' : 'Kasir'}</span>
            <span className={`badge ${cancelled ? 'badge-red' : o.status === 'selesai' || o.status === 'done' ? 'badge-green' : 'badge-amber'} text-[10px]`}>{ORDER_STATUS[o.status] ?? o.status}</span>
            <span className={`badge ${o.paymentStatus === 'lunas' ? 'badge-green' : 'badge-red'} text-[10px]`}>{o.paymentStatus === 'lunas' ? 'Lunas' : 'Belum Lunas'}</span>
          </div>
          <div className="text-[11px] tabular break-words" style={{ color: 'var(--text-muted)' }}>
            {onOpenOrder
              ? <button onClick={() => onOpenOrder(o.invoiceNo)} className="font-semibold inline-flex items-center gap-1 underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{o.invoiceNo} <ExternalLink size={10} /></button>
              : o.invoiceNo}
            {' · '}{o.customerPhone || 'Tanpa nomor HP'}
            {!link && o.customerPhone ? <span title="Nomor HP kosong atau tidak valid"> · Tanpa nomor valid</span> : null}
          </div>
          <div className="text-[11px] break-words" style={{ color: 'var(--text-secondary)' }}>{o.items.map(i => `${i.name} x${i.qty}`).join(', ')}</div>
        </div>
        </div>
      );
    } },
    { key: 'total', header: 'Total', width: '100px', align: 'right', cell: o => (
      <div>
        <div className="font-bold tabular" style={{ color: 'var(--accent)' }}>{formatRp(o.total)}</div>
        <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>{o.items.length} produk</div>
      </div>
    ) },
    { key: 'act', srLabel: 'Aksi', width: '28px', cell: o => {
      const link = linkFor(o, kind);
      return link ? <IconBtn label={`Kirim WhatsApp ke ${o.customerName}`} tone="accent" href={link}><MessageCircle size={12} /></IconBtn> : null;
    } },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[200px]">
          <label htmlFor="po-wa-kind" className="field-label">Jenis pesan WhatsApp</label>
          <select id="po-wa-kind" className="input text-sm" value={kind} onChange={e => setKind(e.target.value as PoWaKind)}>
            {WA_KINDS.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
          </select>
        </div>
        <label className="flex items-center gap-2 text-xs pb-2.5 cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
          <input type="checkbox" checked={withCancelled} onChange={e => setWithCancelled(e.target.checked)} /> Tampilkan yang dibatalkan
        </label>
        <div className="ml-auto flex items-center gap-2 flex-wrap">
          <button onClick={() => setBulkOpen(true)} disabled={reachable.length === 0} className="btn-primary text-sm"><MessageCircle size={14} /> Kirim ke semua peserta ({reachable.length})</button>
        </div>
      </div>
      {rows.length > 0 && <SearchBox value={q} onChange={v => { setQ(v); setPage(1); }} placeholder="Cari nama pembeli, no. invoice, atau no. HP…" />}
      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>WhatsApp dibuka satu per satu dengan pesan terisi; Anda yang menekan Kirim di WhatsApp. Tidak ada pengiriman otomatis. &quot;Kirim ke semua peserta&quot; hanya mencakup pesanan yang {kind === 'done' ? 'sudah selesai' : 'belum selesai/dibatalkan'} dan bernomor HP valid ({reachable.length} dari {rows.length} pesanan).</p>

      {rows.length === 0 ? (
        <div className="card p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Belum ada pesanan di periode ini.</div>
      ) : visible.length === 0 ? (
        <div className="card py-12 text-center"><p className="text-sm" style={{ color: 'var(--text-muted)' }}>Tidak ada peserta yang cocok.</p></div>
      ) : (
        <>
          {finder ? (
            <FinderList label="Daftar peserta PO" style={finder} rows={pageRows} rowKey={o => o.orderId} columns={participantColumns}
              rowState={o => ({ dim: o.status === 'dibatalkan' })} />
          ) : (
          <ListShell view={view}>
            {pageRows.map((o, idx) => {
              const cancelled = o.status === 'dibatalkan';
              const link = linkFor(o, kind);
              return (
                  <Entry key={o.orderId} view={view} num={offset + idx + 1} muted={cancelled}
                    icon={<Receipt size={17} />}
                    title={o.customerName}
                    badges={<>
                      <span className={`badge ${o.source === 'portal' ? 'badge-blue' : 'badge-gray'}`}>{o.source === 'portal' ? 'Website' : 'Kasir'}</span>
                      <span className={`badge ${cancelled ? 'badge-red' : o.status === 'selesai' || o.status === 'done' ? 'badge-green' : 'badge-amber'}`}>{ORDER_STATUS[o.status] ?? o.status}</span>
                      <span className={`badge ${o.paymentStatus === 'lunas' ? 'badge-green' : 'badge-red'}`}>{o.paymentStatus === 'lunas' ? 'Lunas' : 'Belum Lunas'}</span>
                    </>}
                    subtitle={<>
                      {onOpenOrder
                        ? <button onClick={() => onOpenOrder(o.invoiceNo)} className="font-semibold inline-flex items-center gap-1 underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{o.invoiceNo} <ExternalLink size={10} /></button>
                        : o.invoiceNo}
                      {' · '}{o.customerPhone || 'Tanpa nomor HP'}
                    </>}
                    extra={<p className="text-xs mt-0.5 break-words" style={{ color: 'var(--text-secondary)' }}>{o.items.map(i => `${i.name} x${i.qty}`).join(', ')}</p>}
                    value={formatRp(o.total)}
                    valueSub={`${o.items.length} produk`}
                    actions={link
                      ? <IconBtn label={`Kirim WhatsApp ke ${o.customerName}`} tone="accent" href={link}><MessageCircle size={12} /></IconBtn>
                      : <span className="text-[11px]" style={{ color: 'var(--text-muted)' }} title="Nomor HP kosong atau tidak valid">Tanpa nomor valid</span>}
                  />
              );
            })}
          </ListShell>
          )}
          <Pagination total={visible.length} safePage={safePage} totalPages={totalPages} pageSize={pageSize} unit="peserta"
            onPageSize={n => { setPageSize(n); setPage(1); }} onGoPage={n => setPage(Math.max(1, Math.min(n, totalPages)))} />
        </>
      )}

      {bulkOpen && <BulkWaModal kind={kind} targets={reachable.map(o => ({ id: o.orderId, name: o.customerName, invoiceNo: o.invoiceNo, link: linkFor(o, kind)! }))} onClose={() => setBulkOpen(false)} />}
    </div>
  );
}

// Daftar tautan WA yang dibuka satu per satu (tiap klik = satu gestur pengguna, jadi tidak diblokir popup blocker).
function BulkWaModal({ kind, targets, onClose }: { kind: PoWaKind; targets: { id: string; name: string; invoiceNo: string; link: string }[]; onClose: () => void }) {
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const next = targets.find(t => !opened.has(t.id));
  const openOne = (t: { id: string; link: string }) => { window.open(t.link, '_blank', 'noopener,noreferrer'); setOpened(s => new Set(s).add(t.id)); };
  return (
    <Modal onClose={onClose} className="modal-md">
      <div className="modal-accent" />
      <span className="modal-handle" />
      <div className="modal-header">
        <div className="modal-header-left">
          <div className="modal-icon"><MessageCircle size={17} /></div>
          <div>
            <p className="modal-title">Kirim ke semua peserta</p>
            <p className="modal-subtitle">{WA_KINDS.find(k => k.id === kind)?.label} · {opened.size}/{targets.length} dibuka</p>
          </div>
        </div>
        <Tooltip label="Tutup"><button onClick={onClose} className="modal-close" aria-label="Tutup"><X size={14} /></button></Tooltip>
      </div>
      <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Tekan &quot;Buka berikutnya&quot; berulang, atau buka per baris. Di WhatsApp, periksa pesan lalu tekan Kirim sendiri.</p>
        <ul className="divide-y divide-[var(--border-2)] rounded-xl border border-[var(--border)]">
          {targets.map(t => (
            <li key={t.id} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold truncate">{t.name}</p>
                <p className="text-xs tabular" style={{ color: 'var(--text-muted)' }}>{t.invoiceNo}</p>
              </div>
              {opened.has(t.id) && <span className="badge badge-green">Dibuka</span>}
              <button onClick={() => openOne(t)} className="btn-ghost text-xs" aria-label={`Buka WhatsApp ${t.name}`}><MessageCircle size={13} /> {opened.has(t.id) ? 'Buka lagi' : 'Buka'}</button>
            </li>
          ))}
        </ul>
      </div>
      <div className="modal-footer">
        <button onClick={onClose} className="btn-ghost flex-1 justify-center">Selesai</button>
        <button onClick={() => next && openOne(next)} disabled={!next} className="btn-primary flex-1 justify-center">
          {next ? `Buka berikutnya (${targets.length - opened.size} tersisa)` : 'Semua sudah dibuka'}
        </button>
      </div>
    </Modal>
  );
}

// ───────────────────────── Rekap produksi ─────────────────────────
function RecapPanel({ creds, detail, rev, view, onSendAdmin, sendingAdmin }: { creds: string; detail: PeriodDetail; rev: number; view: ViewMode; onSendAdmin: () => void; sendingAdmin: boolean }) {
  const toast = useToast();
  const [data, setData] = useState<{ recap: RecapRow[]; totals: RecapTotals } | null>(null);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const pager = usePager(data?.recap ?? [], 'produk');
  const finder = useFinderList(view);

  const seq = useRef(0);
  const load = useCallback(() => {
    const mine = ++seq.current;
    setError('');
    fetch(`/api/po-periods/${detail.id}/recap`, { headers: { 'x-admin-auth': creds }, cache: 'no-store' })
      .then(async r => { const d = await r.json().catch(() => ({})); if (mine !== seq.current) return; if (!r.ok) setError(d.error ?? 'Gagal memuat rekap.'); else setData(d); })
      .catch(() => { if (mine === seq.current) setError('Gagal memuat rekap. Periksa koneksi lalu coba lagi.'); });
  }, [creds, detail.id]);
  useEffect(() => () => { seq.current++; }, []);
  useEffect(() => { load(); }, [load, rev]);

  const exportExcel = async () => {
    setExporting(true);
    try {
      const res = await fetch(`/api/po-periods/${detail.id}/export`, { headers: { 'x-admin-auth': creds } });
      if (!res.ok) { const d = await res.json().catch(() => ({})); toast.error(d.error ?? 'Gagal mengekspor.'); return; }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = `PO-${detail.name.replace(/[^\w-]+/g, '_')}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { toast.error('Gagal mengekspor.'); } finally { setExporting(false); }
  };

  if (error) return <div className="card p-6 text-center space-y-3" role="alert"><p className="text-sm" style={{ color: 'var(--danger)' }}>{error}</p><button onClick={load} className="btn-ghost text-sm"><RefreshCw size={14} /> Coba lagi</button></div>;
  if (!data) return <PageLoader compact />;
  const { recap, totals } = data;
  // Kolom Finder/Explorer. Lebar minimum (semua set sama): 28+170+100 + 2*8 gap + 20 padding = 334px (<560).
  const recapColumns: FinderColumn<RecapRow>[] = [
    { key: 'no', header: 'No', width: '28px', cell: (_r, i) => <span className="tabular-nums font-bold" style={{ color: 'var(--text-muted)' }}>{pager.offset + i + 1}</span> },
    { key: 'product', header: 'Produk', width: 'minmax(170px, 1fr)', cell: r => (
      <div className="flex items-center gap-2 min-w-0">
      <FinderTile danger={r.shortage > 0}><Package size={14} /></FinderTile>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-bold truncate min-w-0" title={r.productName}>{r.productName}</span>
          {r.shortage > 0
            ? <span className="badge badge-red text-[10px] flex-shrink-0" title="Produksi dulu agar pesanan bisa diselesaikan">Kurang {r.shortage}</span>
            : <span className="badge badge-green text-[10px] flex-shrink-0">Cukup</span>}
        </div>
        <div className="truncate text-[11px] tabular" style={{ color: 'var(--text-muted)' }} title={`Dipesan ${r.ordered} · belum selesai ${r.pending} · stok gudang ${r.warehouseStock}`}>
          Dipesan {r.ordered} · belum selesai {r.pending} · stok gudang {r.warehouseStock}
        </div>
      </div>
      </div>
    ) },
    { key: 'quota', header: 'Kuota', width: '100px', align: 'right', cell: r => (
      <div>
        <div className="font-bold tabular" style={{ color: r.shortage > 0 ? 'var(--danger)' : 'var(--accent)' }}>{r.ordered}/{r.quota}</div>
        <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>sisa kuota {r.remaining}</div>
      </div>
    ) },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex gap-4 text-xs flex-wrap" style={{ color: 'var(--text-secondary)' }}>
          <span><b className="tabular text-sm">{totals.orders}</b> pesanan</span>
          <span>Dipesan <b className="tabular text-sm">{totals.ordered}</b> dari kuota <b className="tabular text-sm">{totals.quota}</b></span>
          <span>Belum selesai <b className="tabular text-sm">{totals.pending}</b></span>
          {totals.shortage > 0 && <span style={{ color: 'var(--danger)' }}>Kurang stok <b className="tabular text-sm">{totals.shortage}</b></span>}
        </div>
        <div className="ml-auto flex items-center gap-2 flex-wrap">
          <button onClick={onSendAdmin} disabled={sendingAdmin} className="btn-primary text-sm">{sendingAdmin ? <Loader2 size={14} className="animate-spin" /> : <MessageCircle size={14} />} Kirim WA ke Admin</button>
          <button onClick={exportExcel} disabled={exporting} className="btn-ghost text-sm">{exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Ekspor Excel</button>
        </div>
      </div>
      {totals.shortage > 0 && (
        <div className="flex items-start gap-2 rounded-xl px-3 py-2 text-xs" role="status" style={{ background: 'var(--danger-bg)', color: 'var(--danger)', border: '1px solid var(--danger-border)' }}>
          <AlertTriangle size={14} className="mt-0.5 flex-shrink-0" aria-hidden="true" />
          <span>Ada produk yang pesanan belum selesainya melebihi stok gudang: produksi dulu agar pesanan bisa diselesaikan.</span>
        </div>
      )}
      {recap.length === 0 ? (
        <div className="card p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Belum ada produk di periode ini.</div>
      ) : (
        <>
          {finder ? <FinderList label="Rekap produksi" style={finder} rows={pager.rows} rowKey={r => r.productId} columns={recapColumns} /> : (
          <ListShell view={view}>
            {pager.rows.map((r, idx) => (
              <Entry key={r.productId} view={view} num={pager.offset + idx + 1} danger={r.shortage > 0}
                icon={<Package size={17} />}
                title={r.productName}
                badges={r.shortage > 0
                  ? <span className="badge badge-red" title="Produksi dulu agar pesanan bisa diselesaikan">Kurang {r.shortage}</span>
                  : <span className="badge badge-green">Cukup</span>}
                subtitle={`Dipesan ${r.ordered} · belum selesai ${r.pending} · stok gudang ${r.warehouseStock}`}
                value={<span className="tabular">{r.ordered}/{r.quota}</span>}
                valueSub={`sisa kuota ${r.remaining}`}
              />
            ))}
          </ListShell>
          )}
          {pager.node}
        </>
      )}
    </div>
  );
}

// ───────────────────────── Form buat/ubah ─────────────────────────
function PeriodFormModal({ creds, mode, status, value, onChange, onClose, onSave }: {
  creds: string; mode: 'create' | 'edit'; status?: PoStatus; value: PeriodForm;
  onChange: (v: PeriodForm) => void; onClose: () => void; onSave: () => Promise<string | null>;
}) {
  const [products, setProducts] = useState<ProductOpt[] | null>(null);
  const [prodError, setProdError] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const v = value;
  const set = (patch: Partial<PeriodForm>) => { setErr(''); onChange({ ...v, ...patch }); };

  useEffect(() => {
    let alive = true;
    fetch('/api/products', { headers: { 'x-admin-auth': creds } })
      .then(async r => {
        const d = await r.json().catch(() => ({}));
        if (!alive) return;
        if (!r.ok) { setProdError(d.error ?? 'Gagal memuat produk.'); return; }
        setProducts((d.products as ProductOpt[]).map(p => ({ id: p.id, name: p.name, weight: p.weight, price: p.price, stockQty: p.stockQty ?? 0, published: p.published })));
      })
      .catch(() => { if (alive) setProdError('Gagal memuat produk.'); });
    return () => { alive = false; };
  }, [creds]);

  const chosen = new Set(v.items.map(i => i.productId).filter(Boolean));
  // Opsi per baris: semua produk yang belum dipakai baris lain + produk baris itu sendiri (tetap tampil walau tak ada di katalog lagi).
  const optionsFor = (row: FormItem): SearchSelectOption[] => {
    const opts: SearchSelectOption[] = (products ?? []).filter(p => p.id === row.productId || !chosen.has(p.id))
      .map(p => ({ value: p.id, label: p.name, sublabel: `${p.weight ? `${p.weight} · ` : ''}${formatRp(p.price)} · stok ${p.stockQty}` }));
    if (row.productId && !opts.some(o => o.value === row.productId)) opts.unshift({ value: row.productId, label: row.name });
    return opts;
  };
  const addRow = () => set({ items: [...v.items, { productId: '', name: '', weight: '', catalogPrice: 0, warehouseStock: 0, quota: '', price: '', used: 0 }] });
  const pickProduct = (idx: number, id: string) => {
    const p = products?.find(x => x.id === id);
    if (!p) return;
    set({ items: v.items.map((it, i) => (i === idx ? { ...it, productId: p.id, name: p.name, weight: p.weight, catalogPrice: p.price, warehouseStock: p.stockQty, used: 0 } : it)) });
  };
  const patchRow = (idx: number, patch: Partial<FormItem>) => set({ items: v.items.map((it, i) => (i === idx ? { ...it, ...patch } : it)) });
  // Pintasan: tambahkan semua produk tayang yang stoknya habis (belum ada di daftar) dengan kuota awal yang sama.
  const [bulkQuota, setBulkQuota] = useState('10');
  const soldOut = (products ?? []).filter(p => (p.stockQty ?? 0) <= 0 && p.published !== false && !chosen.has(p.id));
  const addSoldOut = () => {
    if (!/^\d+$/.test(bulkQuota.trim())) { setErr('Isi kuota awal berupa bilangan bulat (mis. 10).'); return; }
    set({ items: [...v.items, ...soldOut.map(p => ({ productId: p.id, name: p.name, weight: p.weight, catalogPrice: p.price, warehouseStock: p.stockQty ?? 0, quota: bulkQuota.trim(), price: '', used: 0 }))] });
  };
  const removeRow = (idx: number) => set({ items: v.items.filter((_, i) => i !== idx) });

  const submit = async () => {
    setSaving(true); setErr('');
    const e = await onSave();
    if (e) setErr(e);
    setSaving(false);
  };

  return (
    <Modal onClose={() => !saving && onClose()} className="modal-lg">
      <div className="modal-accent" />
      <span className="modal-handle" />
      <div className="modal-header">
        <div className="modal-header-left">
          <div className="modal-icon"><CalendarClock size={17} /></div>
          <div>
            <p className="modal-title">{mode === 'create' ? 'Periode PO Baru' : 'Ubah Periode PO'}</p>
            <p className="modal-subtitle">{mode === 'create' ? 'Disimpan sebagai Draft; buka setelah siap.' : status === 'open' ? 'Periode sedang buka: ubah kuota dengan hati-hati.' : 'Draft'}</p>
          </div>
        </div>
        <Tooltip label="Tutup"><button onClick={() => !saving && onClose()} className="modal-close" aria-label="Tutup"><X size={14} /></button></Tooltip>
      </div>
      <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <Field label="Nama periode" required>
          <input className="input text-sm w-full" value={v.name} maxLength={120} onChange={e => set({ name: e.target.value })} placeholder="mis. PO Lebaran 2027" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Buka pada" required><DateTimeInput value={v.opensAt} onChange={x => set({ opensAt: x })} /></Field>
          <Field label="Tutup pada" required><DateTimeInput value={v.closesAt} onChange={x => set({ closesAt: x })} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tanggal ambil"><DateInput value={v.pickupDate} onChange={x => set({ pickupDate: x })} /></Field>
          <Field label="Catatan pengambilan">
            <input className="input text-sm w-full" value={v.pickupNote} onChange={e => set({ pickupNote: e.target.value })} placeholder="mis. di toko, pukul 09.00-15.00" />
          </Field>
        </div>
        <Field label="Catatan pembayaran">
          <input className="input text-sm w-full" value={v.paymentNote} onChange={e => set({ paymentNote: e.target.value })} placeholder="mis. Bayar saat ambil atau transfer ke BCA 123" />
          <p className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }}>Tampil di toko online dan dipakai di pesan WhatsApp.</p>
        </Field>

        <div>
          <label className="field-label" style={{ marginBottom: 0 }}>Produk dan kuota</label>
          {prodError ? <p className="text-xs mt-1.5" role="alert" style={{ color: 'var(--danger)' }}>{prodError}</p> : !products ? (
            <p className="text-xs flex items-center gap-2 mt-1.5" style={{ color: 'var(--text-muted)' }}><Loader2 size={13} className="animate-spin" /> Memuat produk…</p>
          ) : null}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
            {v.items.map((i, idx) => (
              <div key={idx} className="p-3 rounded-xl" style={{ border: '1px solid var(--border-2)' }}>
                <div className="flex items-center gap-2 mb-2">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <SearchSelect value={i.productId} onChange={id => pickProduct(idx, id)} options={optionsFor(i)}
                      placeholder="– Produk –" searchPlaceholder="Cari produk…" emptyLabel="Semua produk sudah ditambahkan" disabled={!products && !i.productId} />
                  </div>
                  <Tooltip label={i.used > 0 ? 'Sudah ada pesanan: kuota tidak boleh di bawah terpakai' : 'Hapus baris'}>
                    <button type="button" aria-label={`Hapus baris ${i.name || 'produk'}`} onClick={() => removeRow(idx)} className="btn-ghost p-2 flex-shrink-0" style={{ color: 'var(--danger)' }}><X size={14} /></button>
                  </Tooltip>
                </div>
                {i.productId && (
                  <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>Katalog {formatRp(i.catalogPrice)} · stok gudang {i.warehouseStock}{i.used > 0 ? ` · terpakai ${i.used}` : ''}</p>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="field-label" htmlFor={`q-${idx}`}>Kuota (pcs)</label>
                    <NumberInput id={`q-${idx}`} className="input text-sm w-full" value={i.quota} onChange={x => patchRow(idx, { quota: x })} placeholder="0" style={{ textAlign: 'right' }} />
                  </div>
                  <div>
                    <label className="field-label" htmlFor={`h-${idx}`}>Harga PO (opsional)</label>
                    <NumberInput id={`h-${idx}`} className="input text-sm w-full" value={i.price} onChange={x => patchRow(idx, { price: x })} placeholder="Harga katalog" style={{ textAlign: 'right' }} />
                    {poDiscountPct(i.catalogPrice, Number(i.price)) !== null && (
                      <p className="text-xs mt-1 font-semibold" style={{ color: 'var(--success, #16a34a)' }}>Dianggap diskon {poDiscountPct(i.catalogPrice, Number(i.price))}% dari katalog</p>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
          {v.items.length === 0 && (
            <p className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }}>Belum ada produk. Periode tanpa produk tidak bisa dibuka.</p>
          )}
          <button type="button" onClick={addRow} disabled={!products} className="flex items-center gap-1 text-xs font-bold mt-2.5 disabled:opacity-40" style={{ color: 'var(--accent)' }}>
            <Plus size={12} /> Tambah Baris Produk
          </button>
          {soldOut.length > 0 && (
            <div className="mt-3 p-3 rounded-xl flex flex-wrap items-end gap-3" style={{ background: 'var(--surface-2)' }}>
              <div className="flex-1 min-w-[200px]">
                <p className="text-xs font-semibold">Produk stok habis ({soldOut.length})</p>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Tambahkan semuanya sekaligus agar bisa dipesan lewat PO. Kuota dan harga tetap bisa diubah per baris.</p>
              </div>
              <div className="w-28">
                <label className="field-label" htmlFor="bulk-quota">Kuota awal</label>
                <NumberInput id="bulk-quota" className="input text-sm w-full" value={bulkQuota} onChange={setBulkQuota} placeholder="10" style={{ textAlign: 'right' }} />
              </div>
              <button type="button" onClick={addSoldOut} className="btn-ghost text-xs font-bold flex-shrink-0"><Plus size={12} /> Tambah semua stok habis</button>
            </div>
          )}
        </div>
        {err && <p className="text-sm rounded-xl px-3 py-2" role="alert" style={{ background: 'var(--danger-bg)', color: 'var(--danger)', border: '1px solid var(--danger-border)' }}>{err}</p>}
      </div>
      <div className="modal-footer">
        <button onClick={onClose} disabled={saving} className="btn-ghost flex-1 justify-center">Batal</button>
        <button onClick={submit} disabled={saving} className="btn-primary flex-1 justify-center">{saving ? <Loader2 size={14} className="animate-spin" /> : null} {mode === 'create' ? 'Buat periode' : 'Simpan'}</button>
      </div>
    </Modal>
  );
}
