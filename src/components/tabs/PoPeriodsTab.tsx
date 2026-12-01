'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, CalendarClock, Download, Loader2, MessageCircle, Pencil, Play, Plus, RefreshCw, RotateCcw, Square, Trash2, X, AlertTriangle, ExternalLink,
} from 'lucide-react';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/Confirm';
import Tooltip from '@/components/Tooltip';
import TopbarPortal from '@/components/TopbarPortal';
import PageLoader from '@/components/PageLoader';
import Pagination from '@/components/Pagination';
import ViewToggle from '@/components/ViewToggle';
import { useViewMode } from '@/lib/useViewMode';
import { HEADER_BTN_H } from '@/lib/ui-constants';
import Modal from '@/components/Modal';
import Field from '@/components/Field';
import NumberInput from '@/components/NumberInput';
import SearchSelect, { type SearchSelectOption } from '@/components/SearchSelect';
import DateTimeInput, { DateInput } from '@/components/DateTimeInput';
import { formatRp, formatDate } from '@/lib/format';
import { useOnDataRevision } from '@/lib/data-sync';
import type { Action } from '@/types/rbac';
import {
  buildPayload, closesAtPassed, emptyForm, fromLocalInput, periodBadge, poDiscountPct, quotaChanges, toDateOnly, toLocalInput, usedPercent, validateForm, validateReopenTime,
  type FormItem, type PeriodForm, type PoStatus,
} from '@/lib/po-periods-ui';
import { buildPoAnnouncement, buildPoMessage, formatPickupDate, poShareLink, poWaLink, type PoWaKind } from '@/lib/po-wa-templates';
import { SITE_URL } from '@/lib/branding';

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

const WA_KINDS: { id: PoWaKind; label: string }[] = [
  { id: 'confirm', label: 'Konfirmasi pesanan' },
  { id: 'ready', label: 'Siap diambil' },
  { id: 'closed', label: 'PO ditutup / produksi mulai' },
];
// Pesanan yang masih perlu dikabari lewat WA massal: bukan yang sudah selesai atau dibatalkan.
const isOpenOrderStatus = (status: string) => status !== 'dibatalkan' && status !== 'selesai' && status !== 'done';
const ORDER_STATUS: Record<string, string> = { baru: 'Baru', selesai: 'Selesai', done: 'Selesai', dibatalkan: 'Dibatalkan' };

// PO Berperiode: daftar periode + form, dan detail periode (ringkasan item, Peserta dengan WA semi-manual, Rekap Produksi).
// WhatsApp HANYA membuka tautan (tidak ada pengiriman otomatis). Aturan kuota/status dijaga server; UI menampilkan pesan server apa adanya.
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

export default function PoPeriodsTab({ creds, can, onOpenOrder }: { creds: string; can: (a: Action) => boolean; onOpenOrder?: (invoiceNo: string) => void }) {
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
  const pager = usePager(periods, 'periode');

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
        <PeriodDetailView key={detailId} creds={creds} id={detailId} rev={detailRev} summary={row} canEdit={canEdit} canDelete={canDelete} busy={busy}
          onBack={() => setDetailId(null)} onAction={runAction} onEdit={openEdit} onDelete={deletePeriod} onOpenOrder={onOpenOrder} />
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
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Pre-order dengan jadwal buka-tutup, kuota per produk, dan harga PO. Hanya satu periode yang boleh terbuka pada satu waktu.
            </p>
            <div className="flex items-center gap-2 flex-shrink-0">
              {periods.length > 0 && <ViewToggle mode={listView} onChange={setListView} height={HEADER_BTN_H} />}
              {canCreate && periods.length > 0 && <button onClick={openCreate} className="btn-primary text-sm flex-shrink-0"><Plus size={14} /> Periode Baru</button>}
            </div>
          </div>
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
              {listView === 'table' ? (
                <div className="card overflow-x-auto thin-scrollbar">
                  <table className="w-full text-sm min-w-[760px]">
                    <thead>
                      <tr className="text-xs text-left" style={{ color: 'var(--text-muted)' }}>
                        <th className="pl-4 pr-1 py-2.5 font-semibold w-10">No</th><th className="px-3 py-2.5 font-semibold">Periode</th>
                        <th className="px-3 py-2.5 font-semibold text-right">Produk</th><th className="px-3 py-2.5 font-semibold text-right">Pesanan</th>
                        <th className="px-3 py-2.5 font-semibold min-w-[140px]">Kuota</th><th className="px-4 py-2.5 font-semibold text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-2)]">
                      {pager.rows.map((p, idx) => {
                        const b = periodBadge(p);
                        const pct = usedPercent(p.totalOrdered ?? 0, p.totalQuota ?? 0);
                        return (
                          <tr key={p.id}>
                            <td className="pl-4 pr-1 py-2.5 text-xs tabular" style={{ color: 'var(--text-muted)' }}>{pager.offset + idx + 1}</td>
                            <td className="px-3 py-2.5">
                              <button onClick={() => setDetailId(p.id)} className="text-left rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2" style={{ outlineColor: 'var(--accent)' }}>
                                <span className="flex items-center gap-2 flex-wrap"><span className="font-bold">{p.name}</span><span className={`badge ${b.cls}`} title={b.hint}>{b.label}</span></span>
                                <span className="block text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{formatDate(p.opensAt, 'datetime')} sampai {formatDate(p.closesAt, 'datetime')}</span>
                              </button>
                            </td>
                            <td className="px-3 py-2.5 text-right tabular">{p.itemCount ?? 0}</td>
                            <td className="px-3 py-2.5 text-right tabular">{p.orderCount ?? 0}</td>
                            <td className="px-3 py-2.5 text-xs">
                              <span className="flex justify-between"><span>{p.totalOrdered ?? 0}/{p.totalQuota ?? 0}</span><b className="tabular">{pct}%</b></span>
                              <span className="block h-1.5 rounded-full mt-1 overflow-hidden" style={{ background: 'var(--border-2)' }} role="progressbar" aria-label="Kuota terpakai" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                                <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: pct >= 100 ? 'var(--danger)' : 'var(--accent)' }} />
                              </span>
                            </td>
                            <td className="px-4 py-2.5">
                              <span className="flex items-center justify-end gap-2">
                                <button onClick={() => setDetailId(p.id)} className="btn-ghost text-xs">Detail</button>
                                {canEdit && p.status === 'draft' && <button onClick={() => runAction(p, 'open')} disabled={busy === p.id + 'open'} className="btn-primary text-xs">{busy === p.id + 'open' ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />} Buka</button>}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : pager.rows.map((p, idx) => {
                const b = periodBadge(p);
                const pct = usedPercent(p.totalOrdered ?? 0, p.totalQuota ?? 0);
                return (
                  <div key={p.id} className="card p-4 flex flex-wrap items-center gap-x-6 gap-y-3">
                    <span className="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold tabular flex-shrink-0" style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }} aria-label={`Nomor ${pager.offset + idx + 1}`}>{pager.offset + idx + 1}</span>
                    <button onClick={() => setDetailId(p.id)} className="flex-1 min-w-[220px] text-left rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2" style={{ outlineColor: 'var(--accent)' }}>
                      <span className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold">{p.name}</span>
                        <span className={`badge ${b.cls}`} title={b.hint}>{b.label}</span>
                      </span>
                      <span className="block text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                        {formatDate(p.opensAt, 'datetime')} sampai {formatDate(p.closesAt, 'datetime')}
                      </span>
                    </button>
                    <div className="flex items-center gap-5 text-xs flex-wrap" style={{ color: 'var(--text-secondary)' }}>
                      <span><b className="tabular text-sm">{p.itemCount ?? 0}</b> produk</span>
                      <span><b className="tabular text-sm">{p.orderCount ?? 0}</b> pesanan</span>
                      <span className="min-w-[120px]">
                        <span className="flex justify-between"><span>Kuota</span><b className="tabular">{p.totalOrdered ?? 0}/{p.totalQuota ?? 0}</b></span>
                        <span className="block h-1.5 rounded-full mt-1 overflow-hidden" style={{ background: 'var(--border-2)' }} role="progressbar" aria-label="Kuota terpakai" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                          <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: pct >= 100 ? 'var(--danger)' : 'var(--accent)' }} />
                        </span>
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button onClick={() => setDetailId(p.id)} className="btn-ghost text-xs">Detail</button>
                      {canEdit && p.status === 'draft' && <button onClick={() => runAction(p, 'open')} disabled={busy === p.id + 'open'} className="btn-primary text-xs">{busy === p.id + 'open' ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />} Buka</button>}
                    </div>
                  </div>
                );
              })}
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
function PeriodDetailView({ creds, id, rev, summary, canEdit, canDelete, busy, onBack, onAction, onEdit, onDelete, onOpenOrder }: {
  creds: string; id: string; rev: number; summary?: PeriodRow; canEdit: boolean; canDelete: boolean; busy: string | null;
  onBack: () => void; onAction: (p: ActionTarget, a: 'open' | 'close' | 'reopen') => void;
  onEdit: (id: string) => void; onDelete: (p: { id: string; name: string }) => void; onOpenOrder?: (invoiceNo: string) => void;
}) {
  const [detail, setDetail] = useState<PeriodDetail | null>(null);
  const [error, setError] = useState('');
  const [sub, setSub] = useState<SubTab>('ringkasan');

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

              <div className="flex gap-2 overflow-x-auto thin-scrollbar" role="tablist" aria-label="Bagian periode">
                {([['ringkasan', 'Produk & Kuota'], ['peserta', 'Peserta'], ['rekap', 'Rekap Produksi']] as const).map(([k, label]) => (
                  <button key={k} role="tab" aria-selected={sub === k} className={`tab-chip ${sub === k ? 'active' : ''}`} onClick={() => setSub(k)}>{label}</button>
                ))}
              </div>

              {sub === 'ringkasan' && <ItemsPanel detail={detail} error={error} />}
              {sub === 'peserta' && detail && <ParticipantsPanel creds={creds} detail={detail} rev={rev} onOpenOrder={onOpenOrder} />}
              {sub === 'rekap' && detail && <RecapPanel creds={creds} detail={detail} rev={rev} />}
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

function ItemsPanel({ detail, error }: { detail: PeriodDetail | null; error: string }) {
  const [view, setView] = useViewMode('po-items');
  const pager = usePager(detail?.items ?? [], 'produk');
  if (!detail) return error ? <div className="card p-6 text-center text-sm" style={{ color: 'var(--danger)' }}>{error}</div> : <PageLoader compact />;
  if (detail.items.length === 0) return <div className="card p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Belum ada produk di periode ini. Pakai Ubah untuk menambahkan produk dan kuota.</div>;
  const priceCell = (i: DetailItem) => i.priceOverride != null
    ? <>{formatRp(i.priceOverride)}{poDiscountPct(i.catalogPrice, i.priceOverride) !== null && <span className="ml-1.5 text-xs font-bold" style={{ color: 'var(--success, #16a34a)' }}>Diskon {poDiscountPct(i.catalogPrice, i.priceOverride)}%</span>}</>
    : <span style={{ color: 'var(--text-muted)' }}>harga katalog</span>;
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><ViewToggle mode={view} onChange={setView} height={HEADER_BTN_H} /></div>
      {view === 'table' ? (
        <div className="card overflow-x-auto thin-scrollbar">
          <table className="w-full text-sm min-w-[680px]">
            <thead>
              <tr className="text-xs text-left" style={{ color: 'var(--text-muted)' }}>
                <th className="pl-4 pr-1 py-2.5 font-semibold w-10">No</th>
                <th className="px-3 py-2.5 font-semibold">Produk</th><th className="px-3 py-2.5 font-semibold text-right">Kuota</th><th className="px-3 py-2.5 font-semibold text-right">Terpakai</th>
                <th className="px-3 py-2.5 font-semibold text-right">Sisa</th><th className="px-3 py-2.5 font-semibold text-right">Harga PO</th><th className="px-4 py-2.5 font-semibold text-right">Harga katalog</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-2)]">
              {pager.rows.map((i, idx) => (
                <tr key={i.productId}>
                  <td className="pl-4 pr-1 py-2.5 text-xs tabular" style={{ color: 'var(--text-muted)' }}>{pager.offset + idx + 1}</td>
                  <td className="px-3 py-2.5 font-semibold">{i.productName}{i.weight ? <span className="font-normal" style={{ color: 'var(--text-muted)' }}> ({i.weight})</span> : null}</td>
                  <td className="px-3 py-2.5 text-right tabular">{i.quota}</td>
                  <td className="px-3 py-2.5 text-right tabular">{i.used}</td>
                  <td className="px-3 py-2.5 text-right tabular font-semibold" style={{ color: i.remaining === 0 ? 'var(--danger)' : undefined }}>{i.remaining}</td>
                  <td className="px-3 py-2.5 text-right tabular">{priceCell(i)}</td>
                  <td className="px-4 py-2.5 text-right tabular" style={{ color: 'var(--text-secondary)' }}>{formatRp(i.catalogPrice)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {pager.rows.map((i, idx) => (
            <div key={i.productId} className="card p-4 space-y-2.5">
              <div className="flex items-start gap-3">
                <span className="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold tabular flex-shrink-0" style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }} aria-label={`Nomor ${pager.offset + idx + 1}`}>{pager.offset + idx + 1}</span>
                <p className="text-sm font-bold break-words min-w-0 flex-1">{i.productName}{i.weight ? <span className="font-normal" style={{ color: 'var(--text-muted)' }}> ({i.weight})</span> : null}</p>
              </div>
              <dl className="grid grid-cols-3 gap-2 text-xs">
                <div><dt style={{ color: 'var(--text-muted)' }}>Kuota</dt><dd className="font-bold tabular">{i.quota}</dd></div>
                <div><dt style={{ color: 'var(--text-muted)' }}>Terpakai</dt><dd className="font-bold tabular">{i.used}</dd></div>
                <div><dt style={{ color: 'var(--text-muted)' }}>Sisa</dt><dd className="font-bold tabular" style={{ color: i.remaining === 0 ? 'var(--danger)' : undefined }}>{i.remaining}</dd></div>
              </dl>
              <div className="text-xs flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-[var(--border-2)]">
                <span><span style={{ color: 'var(--text-muted)' }}>Harga PO </span><b className="tabular">{priceCell(i)}</b></span>
                <span style={{ color: 'var(--text-secondary)' }}>Katalog {formatRp(i.catalogPrice)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
      {pager.node}
    </div>
  );
}

// ───────────────────────── Peserta ─────────────────────────
function ParticipantsPanel({ creds, detail, rev, onOpenOrder }: { creds: string; detail: PeriodDetail; rev: number; onOpenOrder?: (invoiceNo: string) => void }) {
  const [rows, setRows] = useState<Participant[] | null>(null);
  const [error, setError] = useState('');
  const [withCancelled, setWithCancelled] = useState(false);
  const [kind, setKind] = useState<PoWaKind>('confirm');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [view, setView] = useViewMode('po-participants');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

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
    poWaLink(o.customerPhone, buildPoMessage(k, waPeriod, { customerName: o.customerName, invoiceNo: o.invoiceNo, items: o.items, total: o.total })), [waPeriod]);

  if (error) return <div className="card p-6 text-center space-y-3" role="alert"><p className="text-sm" style={{ color: 'var(--danger)' }}>{error}</p><button onClick={load} className="btn-ghost text-sm"><RefreshCw size={14} /> Coba lagi</button></div>;
  if (!rows) return <PageLoader compact />;

  const reachable = rows.filter(r => isOpenOrderStatus(r.status) && linkFor(r, kind));
  const size = Number.isFinite(pageSize) ? pageSize : Math.max(1, rows.length);
  const totalPages = Math.max(1, Math.ceil(rows.length / size));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * size;
  const pageRows = rows.slice(offset, offset + size);
  const statusBadges = (o: Participant) => {
    const cancelled = o.status === 'dibatalkan';
    return (
      <span className="flex flex-wrap gap-1">
        <span className={`badge ${cancelled ? 'badge-red' : o.status === 'selesai' || o.status === 'done' ? 'badge-green' : 'badge-amber'}`}>{ORDER_STATUS[o.status] ?? o.status}</span>
        <span className={`badge ${o.paymentStatus === 'lunas' ? 'badge-green' : 'badge-gray'}`}>{o.paymentStatus === 'lunas' ? 'Lunas' : 'Belum lunas'}</span>
      </span>
    );
  };
  const waButton = (o: Participant, link: string | null) => link
    ? <a href={link} target="_blank" rel="noopener noreferrer" className="btn-primary text-xs inline-flex" aria-label={`Kirim WhatsApp ke ${o.customerName}`}><MessageCircle size={13} /> Kirim WA</a>
    : <span className="text-xs" style={{ color: 'var(--text-muted)' }} title="Nomor HP kosong atau tidak valid">Tanpa nomor valid</span>;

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
          <ViewToggle mode={view} onChange={setView} height={HEADER_BTN_H} />
          <button onClick={() => setBulkOpen(true)} disabled={reachable.length === 0} className="btn-primary text-sm"><MessageCircle size={14} /> Kirim ke semua peserta ({reachable.length})</button>
        </div>
      </div>
      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>WhatsApp dibuka satu per satu dengan pesan terisi; Anda yang menekan Kirim di WhatsApp. Tidak ada pengiriman otomatis. &quot;Kirim ke semua peserta&quot; hanya mencakup pesanan yang belum selesai/dibatalkan dan bernomor HP valid ({reachable.length} dari {rows.length} pesanan).</p>

      {rows.length === 0 ? (
        <div className="card p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Belum ada pesanan di periode ini.</div>
      ) : (
        <>
          {view === 'table' ? (
            <div className="card overflow-x-auto thin-scrollbar">
              <table className="w-full text-sm min-w-[820px]">
                <thead>
                  <tr className="text-xs text-left" style={{ color: 'var(--text-muted)' }}>
                    <th className="pl-4 pr-1 py-2.5 font-semibold w-10">No</th>
                    <th className="px-3 py-2.5 font-semibold">Pembeli</th><th className="px-3 py-2.5 font-semibold">Pesanan</th><th className="px-3 py-2.5 font-semibold text-right">Total</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th><th className="px-4 py-2.5 font-semibold text-right">WhatsApp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-2)]">
                  {pageRows.map((o, idx) => {
                    const cancelled = o.status === 'dibatalkan';
                    return (
                      <tr key={o.orderId} style={cancelled ? { opacity: 0.6 } : undefined}>
                        <td className="pl-4 pr-1 py-2.5 text-xs tabular" style={{ color: 'var(--text-muted)' }}>{offset + idx + 1}</td>
                        <td className="px-3 py-2.5">
                          <p className="font-semibold">{o.customerName}</p>
                          <p className="text-xs tabular" style={{ color: 'var(--text-muted)' }}>{o.customerPhone || 'Tanpa nomor HP'} · {o.source === 'portal' ? 'Website' : 'Kasir'}</p>
                        </td>
                        <td className="px-3 py-2.5 text-xs">
                          {onOpenOrder
                            ? <button onClick={() => onOpenOrder(o.invoiceNo)} className="font-semibold tabular inline-flex items-center gap-1 underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{o.invoiceNo} <ExternalLink size={11} /></button>
                            : <span className="font-semibold tabular">{o.invoiceNo}</span>}
                          <p className="mt-0.5 max-w-[260px] break-words" style={{ color: 'var(--text-secondary)' }}>{o.items.map(i => `${i.name} x${i.qty}`).join(', ')}</p>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular font-semibold">{formatRp(o.total)}</td>
                        <td className="px-3 py-2.5">{statusBadges(o)}</td>
                        <td className="px-4 py-2.5 text-right">{waButton(o, linkFor(o, kind))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {pageRows.map((o, idx) => {
                const cancelled = o.status === 'dibatalkan';
                return (
                  <div key={o.orderId} className="card p-4 space-y-2.5" style={cancelled ? { opacity: 0.6 } : undefined}>
                    <div className="flex items-start gap-3">
                      <span className="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold tabular flex-shrink-0" style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }} aria-label={`Nomor ${offset + idx + 1}`}>{offset + idx + 1}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold break-words">{o.customerName}</p>
                        <p className="text-xs tabular" style={{ color: 'var(--text-muted)' }}>{o.customerPhone || 'Tanpa nomor HP'} · {o.source === 'portal' ? 'Website' : 'Kasir'}</p>
                      </div>
                      <p className="text-sm font-bold tabular flex-shrink-0">{formatRp(o.total)}</p>
                    </div>
                    <div className="text-xs">
                      {onOpenOrder
                        ? <button onClick={() => onOpenOrder(o.invoiceNo)} className="font-semibold tabular inline-flex items-center gap-1 underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{o.invoiceNo} <ExternalLink size={11} /></button>
                        : <span className="font-semibold tabular">{o.invoiceNo}</span>}
                      <p className="mt-0.5 break-words" style={{ color: 'var(--text-secondary)' }}>{o.items.map(i => `${i.name} x${i.qty}`).join(', ')}</p>
                    </div>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      {statusBadges(o)}
                      {waButton(o, linkFor(o, kind))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <Pagination total={rows.length} safePage={safePage} totalPages={totalPages} pageSize={pageSize} unit="peserta"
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
function RecapPanel({ creds, detail, rev }: { creds: string; detail: PeriodDetail; rev: number }) {
  const toast = useToast();
  const [data, setData] = useState<{ recap: RecapRow[]; totals: RecapTotals } | null>(null);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [view, setView] = useViewMode('po-recap');
  const pager = usePager(data?.recap ?? [], 'produk');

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
          <ViewToggle mode={view} onChange={setView} height={HEADER_BTN_H} />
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
      ) : view === 'card' ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {pager.rows.map((r, idx) => (
              <div key={r.productId} className="card p-4 space-y-2.5" style={r.shortage > 0 ? { background: 'var(--danger-bg)' } : undefined}>
                <div className="flex items-start gap-3">
                  <span className="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold tabular flex-shrink-0" style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }} aria-label={`Nomor ${pager.offset + idx + 1}`}>{pager.offset + idx + 1}</span>
                  <p className="text-sm font-bold break-words min-w-0 flex-1">{r.productName}</p>
                  {r.shortage > 0 ? <span className="badge badge-red flex-shrink-0">Kurang {r.shortage}</span> : <span className="text-xs flex-shrink-0" style={{ color: 'var(--text-muted)' }}>Cukup</span>}
                </div>
                <dl className="grid grid-cols-3 gap-2 text-xs">
                  <div><dt style={{ color: 'var(--text-muted)' }}>Dipesan</dt><dd className="font-bold tabular">{r.ordered}</dd></div>
                  <div><dt style={{ color: 'var(--text-muted)' }}>Belum selesai</dt><dd className="font-bold tabular">{r.pending}</dd></div>
                  <div><dt style={{ color: 'var(--text-muted)' }}>Stok gudang</dt><dd className="font-bold tabular">{r.warehouseStock}</dd></div>
                  <div><dt style={{ color: 'var(--text-muted)' }}>Kuota</dt><dd className="font-bold tabular">{r.quota}</dd></div>
                  <div><dt style={{ color: 'var(--text-muted)' }}>Sisa kuota</dt><dd className="font-bold tabular">{r.remaining}</dd></div>
                </dl>
              </div>
            ))}
          </div>
          {pager.node}
        </>
      ) : (
        <>
        <div className="card overflow-x-auto thin-scrollbar">
          <table className="w-full text-sm min-w-[760px]">
            <thead>
              <tr className="text-xs text-left" style={{ color: 'var(--text-muted)' }}>
                <th className="pl-4 pr-1 py-2.5 font-semibold w-10">No</th>
                <th className="px-3 py-2.5 font-semibold">Produk</th><th className="px-3 py-2.5 font-semibold text-right">Dipesan</th><th className="px-3 py-2.5 font-semibold text-right">Belum selesai</th><th className="px-3 py-2.5 font-semibold text-right">Kuota</th>
                <th className="px-3 py-2.5 font-semibold text-right">Sisa kuota</th><th className="px-3 py-2.5 font-semibold text-right">Stok gudang</th><th className="px-4 py-2.5 font-semibold text-right">Kurang</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-2)]">
              {pager.rows.map((r, idx) => (
                <tr key={r.productId} style={r.shortage > 0 ? { background: 'var(--danger-bg)' } : undefined}>
                  <td className="pl-4 pr-1 py-2.5 text-xs tabular" style={{ color: 'var(--text-muted)' }}>{pager.offset + idx + 1}</td>
                  <td className="px-3 py-2.5 font-semibold">{r.productName}</td>
                  <td className="px-3 py-2.5 text-right tabular font-semibold">{r.ordered}</td>
                  <td className="px-3 py-2.5 text-right tabular">{r.pending}</td>
                  <td className="px-3 py-2.5 text-right tabular">{r.quota}</td>
                  <td className="px-3 py-2.5 text-right tabular">{r.remaining}</td>
                  <td className="px-3 py-2.5 text-right tabular">{r.warehouseStock}</td>
                  <td className="px-4 py-2.5 text-right">
                    {r.shortage > 0
                      ? <span className="badge badge-red" title="Produksi dulu agar pesanan bisa diselesaikan">Kurang {r.shortage}</span>
                      : <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Cukup</span>}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-bold text-xs" style={{ background: 'var(--surface-2)' }}>
                <td className="px-4 py-2.5" colSpan={2}>Total</td><td className="px-3 py-2.5 text-right tabular">{totals.ordered}</td><td className="px-3 py-2.5 text-right tabular">{totals.pending}</td><td className="px-3 py-2.5 text-right tabular">{totals.quota}</td>
                <td className="px-3 py-2.5 text-right tabular">{totals.remaining}</td><td className="px-3 py-2.5" /><td className="px-4 py-2.5 text-right tabular">{totals.shortage}</td>
              </tr>
            </tfoot>
          </table>
        </div>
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
