'use client';

import BulkBar from '@/components/BulkBar';
import { useState, useEffect, useRef, useContext } from 'react';
import EmptyAddCard from '@/components/EmptyAddCard';
import {
  Landmark, Plus, Pencil, Trash2, X, Check, Loader2, Search,
  ChevronLeft, ChevronRight, ArrowDownCircle, ArrowUpCircle, Scale, Tags, Settings2, AlertTriangle, ChevronDown, LayoutGrid,
} from 'lucide-react';
import { ExcelIcon, PdfIcon } from '@/components/FileTypeIcons';
import ExcelJS from 'exceljs';
import { pdf } from '@react-pdf/renderer';
import GenericTablePDF from '@/lib/pdf/GenericTablePDF';
import { useStoreHeader } from '@/lib/pdf/useStoreHeader';
import { useViewMode } from '@/lib/useViewMode';
import ViewToggle from '@/components/ViewToggle';
import FilterSelect from '@/components/FilterSelect';
import PageSizeSelect from '@/components/PageSizeSelect';
import Pagination from '@/components/Pagination';
import NumberInput from '@/components/NumberInput';
import SearchSelect from '@/components/SearchSelect';
import Tooltip from '@/components/Tooltip';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/Confirm';
import { RecordHistoryButton, RecordHistoryPanel } from '@/components/RecordHistory';
import { useWallets, useWalletBalances, activeWalletOptions } from '@/lib/useWallets';
import { balanceText, useBalanceRefresh } from '@/lib/useBalanceRefresh';
import PageLoader from '@/components/PageLoader';
import { DateInput } from '@/components/DateTimeInput';

const API = '';
import { HEADER_BTN_H } from '@/lib/ui-constants';
import { formatRp } from '@/lib/format';
import Field from '@/components/Field';
import Modal from '@/components/Modal';
import { useBumpData } from '@/lib/data-sync';
import { ListChromeContext, useFinderList } from '@/lib/ListChromeContext';
import FinderList, { type FinderColumn } from '@/components/FinderList';
import { useWindowSections, type SectionGroup } from '@/lib/WindowSectionsContext';
import SectionFilterControls from '@/components/tabs/SectionFilterControls';
import type { Action } from '@/types/rbac';
import {
  ALL_FILTER, availableForSource, filterKeyOf, matchSourceFilter,
  splitAssignable, sourceLabel, validatePriveAmount, type CapitalSourceSummary, summarizeSources
} from '@/lib/capital-ui';


function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatDateDisplay(iso: string, createdAt?: { seconds: number } | null) {
  if (!iso) return '–';
  const dateStr = new Date(`${iso}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  if (!createdAt?.seconds) return dateStr;
  const timeStr = new Date(createdAt.seconds * 1000).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  return `${dateStr}, ${timeStr}`;
}

function Checkbox({ checked, indeterminate, onChange, label }: {
  checked: boolean; indeterminate?: boolean; onChange: () => void; label?: string;
}) {
  return (
    <button
      aria-label={label}
      onClick={e => { e.stopPropagation(); onChange(); }}
      className="flex-shrink-0 w-[18px] h-[18px] rounded-[5px] border-2 flex items-center justify-center transition-colors"
      style={{
        background:  checked || indeterminate ? 'var(--accent)' : 'transparent',
        borderColor: checked || indeterminate ? 'var(--accent)' : 'var(--border)',
      }}
    >
      {indeterminate && !checked
        ? <span style={{ width: 8, height: 2, background: '#fff', borderRadius: 1, display: 'block' }} />
        : checked
          ? <Check size={11} color="#fff" strokeWidth={3} />
          : null}
    </button>
  );
}

interface CapitalEntry {
  id: string; type: 'modal' | 'prive'; amount: number; date: string; note: string;
  createdAt?: { seconds: number };
  walletId?: string | null;
  isAdjustment?: boolean;
  sourceId?: string | null;
  sourceName?: string | null;
}

type EntryForm = { type: 'modal' | 'prive'; amount: string; date: string; note: string; walletId: string; sourceId: string };
const emptyForm = (): EntryForm => ({ type: 'modal', amount: '', date: todayISO(), note: '', walletId: '', sourceId: '' });

const errMsg = async (r: Response, fallback: string) =>
  ((await r.json().catch(() => ({}))) as { error?: string }).error ?? fallback;

/** Lencana sumber per entri; penyesuaian tidak punya sumber. */
function SourceBadge({ entry }: { entry: CapitalEntry }) {
  if (entry.isAdjustment) return <span className="badge badge-amber">Penyesuaian</span>;
  if (!entry.sourceName) return <span className="badge badge-red" title="Entri lama belum punya sumber">Tanpa sumber</span>;
  return <span className="badge" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)', border: '1px solid var(--border)', maxWidth: '100%' }}><Tags size={10} className="flex-shrink-0" /><span className="truncate">{entry.sourceName}</span></span>;
}

function ManageSourcesModal({ sources, headers, can, onChanged, onClose }: {
  sources: CapitalSourceSummary[]; headers: Record<string, string>;
  can: (a: Action) => boolean; onChanged: () => void; onClose: () => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const real = sources.filter(s => s.id !== null);
  const json = { ...headers, 'Content-Type': 'application/json' };

  const add = async () => {
    if (!name.trim() || adding) return;
    setAdding(true); setError('');
    const r = await fetch(`${API}/api/capital-sources`, { method: 'POST', headers: json, body: JSON.stringify({ name }) });
    if (r.ok) { setName(''); onChanged(); toast.success('Sumber ditambahkan.'); }
    else setError(await errMsg(r, 'Gagal menambah sumber.'));
    setAdding(false);
  };
  const rename = async (id: string) => {
    if (!editName.trim() || busyId) return;
    setBusyId(id); setError('');
    const r = await fetch(`${API}/api/capital-sources/${id}`, { method: 'PUT', headers: json, body: JSON.stringify({ name: editName }) });
    if (r.ok) { setEditId(null); onChanged(); toast.success('Nama sumber diperbarui.'); }
    else setError(await errMsg(r, 'Gagal mengubah nama sumber.'));
    setBusyId(null);
  };
  const remove = async (s: CapitalSourceSummary) => {
    if (!s.id || busyId) return;
    if (!await confirm({ message: `Hapus sumber "${s.name}"? Hanya bisa bila belum dipakai catatan mana pun.`, danger: true })) return;
    setBusyId(s.id); setError('');
    const r = await fetch(`${API}/api/capital-sources/${s.id}`, { method: 'DELETE', headers });
    if (r.ok) { onChanged(); toast.success('Sumber dihapus.'); }
    else setError(await errMsg(r, 'Gagal menghapus sumber.'));
    setBusyId(null);
  };

  return (
    <Modal onClose={onClose} className="modal-sm" ariaLabel="Kelola Sumber Modal">
      <div className="modal-accent" />
      <span className="modal-handle" />
      <div className="modal-header">
        <div className="modal-header-left">
          <div className="modal-icon"><Tags size={17} /></div>
          <div>
            <p className="modal-title">Kelola Sumber Modal</p>
            <p className="modal-subtitle">Asal uang modal, mis. Dana Darurat</p>
          </div>
        </div>
        <Tooltip label="Tutup"><button onClick={onClose} className="modal-close" aria-label="Tutup"><X size={14} /></button></Tooltip>
      </div>
      <div className="modal-body">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {can('create') && (
            <form onSubmit={e => { e.preventDefault(); add(); }} className="flex gap-2">
              <input value={name} onChange={e => setName(e.target.value)} maxLength={60} className="input text-sm flex-1 min-w-0"
                placeholder="Nama sumber baru…" aria-label="Nama sumber baru" />
              <button type="submit" disabled={adding || !name.trim()} className="btn-primary text-xs flex-shrink-0 disabled:opacity-50">
                {adding ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Tambah
              </button>
            </form>
          )}
          {error && (
            <p role="alert" style={{ fontSize: 12, fontWeight: 500, padding: '8px 12px', borderRadius: 10, background: 'var(--danger-bg)', color: 'var(--danger)' }}>{error}</p>
          )}
          {real.length === 0 ? (
            <p className="text-sm text-center py-6" style={{ color: 'var(--text-muted)' }}>Belum ada sumber. Tambahkan satu untuk mulai mencatat modal.</p>
          ) : (
            <ul className="card overflow-hidden" style={{ borderColor: 'var(--border-2)' }}>
              {real.map((s, idx) => {
                const busy = busyId === s.id;
                const editingRow = editId === s.id;
                return (
                  <li key={s.id} className="flex items-center gap-2 px-3 py-2.5" style={{ borderTop: idx > 0 ? '1px solid var(--border-2)' : undefined }}>
                    {editingRow ? (
                      <form onSubmit={e => { e.preventDefault(); rename(s.id!); }} className="flex items-center gap-1.5 flex-1 min-w-0">
                        <input value={editName} onChange={e => setEditName(e.target.value)} maxLength={60} autoFocus
                          className="input text-sm flex-1 min-w-0" aria-label={`Nama baru untuk ${s.name}`} />
                        <Tooltip label="Simpan"><button type="submit" aria-label="Simpan nama" disabled={busy || !editName.trim()} className="btn-ghost p-2 disabled:opacity-40" style={{ color: 'var(--success)' }}>
                          {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={14} />}
                        </button></Tooltip>
                        <Tooltip label="Batal"><button type="button" aria-label="Batal ubah nama" onClick={() => setEditId(null)} className="btn-ghost p-2"><X size={14} /></button></Tooltip>
                      </form>
                    ) : (
                      <>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-bold truncate" style={{ color: 'var(--text-primary)' }}>{s.name}</p>
                          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{s.entryCount} catatan · Sisa {formatRp(s.remaining)}</p>
                        </div>
                        {can('edit') && (
                          <Tooltip label="Ubah nama"><button aria-label={`Ubah nama ${s.name}`} disabled={!!busyId} onClick={() => { setEditId(s.id); setEditName(s.name); setError(''); }}
                            className="btn-ghost p-2 disabled:opacity-40" style={{ color: 'var(--accent)' }}><Pencil size={13} /></button></Tooltip>
                        )}
                        {can('delete') && (
                          <Tooltip label="Hapus sumber"><button aria-label={`Hapus ${s.name}`} disabled={!!busyId} onClick={() => remove(s)}
                            className="btn-ghost p-2 disabled:opacity-40" style={{ color: 'var(--danger)' }}>
                            {busy ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                          </button></Tooltip>
                        )}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
      <div className="modal-footer">
        <button onClick={onClose} className="btn-ghost" style={{ flex: 1, justifyContent: 'center', padding: '10px 0' }}>Selesai</button>
      </div>
    </Modal>
  );
}

export default function CapitalTab({ creds, can = () => true }: { creds: string; can?: (a: Action) => boolean }) {
  const toast   = useToast();
  const confirm = useConfirm();
  const headers = { 'x-admin-auth': creds };
  const bumpData = useBumpData();   // mode jendela: modal/prive mengubah saldo dompet -> tab Dompet/Pemasukan/Pengeluaran menyegar
  const storeHeader = useStoreHeader(creds);
  const wallets = useWallets(creds);
  const [walletBalances, refetchBalances] = useWalletBalances(creds, wallets);
  const walletOptions = activeWalletOptions(wallets, walletBalances);

  const [entries,     setEntries]     = useState<CapitalEntry[]>([]);
  const [loading,     setLoading]     = useState(true);
  const [expandedId,  setExpandedId]  = useState<string | null>(null);
  const [historyId,  setHistoryId]  = useState<string | null>(null);
  const toggleHistory = (id: string) => setHistoryId(cur => cur === id ? null : id);
  const [search,      setSearch]      = useState('');
  const [typeFilter,  setTypeFilter]  = useState<'semua' | 'modal' | 'prive'>('semua');
  const [page,        setPage]        = useState(1);
  const [pageSize,    setPageSize]    = useState(10);
  const [view, setView] = useViewMode('capital');
  const finder = useFinderList(view); // daftar Finder/Explorer di jendela desktop berchrome (tampilan Tabel); selain itu null = markup lama
  const [selected,    setSelected]    = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const [editing,    setEditing]    = useState<{ id: string } & EntryForm | null>(null);
  useBalanceRefresh(!!editing, refetchBalances);
  const [isNew,      setIsNew]      = useState(false);
  const [saving,     setSaving]     = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error,      setError]      = useState('');
  const [exporting,  setExporting]  = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [settling,   setSettling]   = useState(false);

  const [sources,      setSources]      = useState<CapitalSourceSummary[]>([]);
  const [sourceFilter, setSourceFilter] = useState<string>(ALL_FILTER);
  // Ringkasan sumber bisa dilipat; pilihan diingat per perangkat (localStorage opsional, aman bila diblokir).
  const [sourcesOpen, setSourcesOpen] = useState<boolean>(() => {
    try { return window.localStorage.getItem('capital:sourcesOpen') !== '0'; } catch { return true; }
  });
  const [srcPage, setSrcPage] = useState(1);
  const [srcPageSize, setSrcPageSize] = useState(10);
  const toggleSources = () => setSourcesOpen(v => {
    const next = !v;
    try { window.localStorage.setItem('capital:sourcesOpen', next ? '1' : '0'); } catch { /* abaikan */ }
    return next;
  });
  const [manageOpen,   setManageOpen]   = useState(false);
  const [assignOpen,   setAssignOpen]   = useState(false);
  const [assignSource, setAssignSource] = useState('');
  const [assigning,    setAssigning]    = useState(false);
  const [assignError,  setAssignError]  = useState('');
  const entriesSeq = useRef(0);
  const sourcesSeq = useRef(0);

  // `silent`: muat ulang tanpa menutup tampilan dengan PageLoader. Respons lama dibuang (seq).
  const load = async (silent = false) => {
    const mine = ++entriesSeq.current;
    if (!silent) setLoading(true);
    try {
      const r = await fetch(`${API}/api/capital`, { headers });
      if (r.ok && mine === entriesSeq.current) { const { entries: e } = await r.json() as { entries: CapitalEntry[] }; setEntries(e); }
    } finally { if (mine === entriesSeq.current) setLoading(false); }
  };
  const loadSources = async () => {
    const mine = ++sourcesSeq.current;
    try {
      const r = await fetch(`${API}/api/capital-sources`, { headers });
      if (!r.ok || mine !== sourcesSeq.current) return;
      const { sources: list } = await r.json() as { sources?: CapitalSourceSummary[] };
      if (!Array.isArray(list)) return;
      setSources(list);
      const keys = list.map(s => filterKeyOf(s.id));
      setSourceFilter(f => f === ALL_FILTER || keys.includes(f) ? f : ALL_FILTER);
    } catch { /* ringkasan sumber opsional; daftar tetap tampil */ }
  };
  const reloadAll = () => { load(true); loadSources(); };
  useEffect(() => { load(); loadSources(); return () => { entriesSeq.current++; sourcesSeq.current++; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [original, setOriginal] = useState<CapitalEntry | null>(null);
  const openNew = () => { setEditing({ id: '', ...emptyForm() }); setOriginal(null); setIsNew(true); setError(''); };
  const openEdit = (e: CapitalEntry) => {
    setEditing({ id: e.id, type: e.type, amount: String(e.amount), date: e.date, note: e.note, walletId: e.walletId ?? '', sourceId: e.sourceId ?? '' });
    setOriginal(e); setIsNew(false); setError('');
  };
  const closeEdit = () => { setEditing(null); setOriginal(null); setIsNew(false); setError(''); };

  // Sumber pada form: sisa yang tersedia (saat edit, kontribusi lama entri ini dikeluarkan).
  const formIsAdj = !!original?.isAdjustment;
  const formSource = editing ? sources.find(s => s.id === editing.sourceId) : undefined;
  const formAvailable = editing ? availableForSource(formSource?.remaining ?? 0, editing.sourceId || null, original) : 0;
  const formAmount = editing ? parseFloat(editing.amount) || 0 : 0;
  const priveError = editing && editing.type === 'prive' && editing.sourceId && formSource
    ? validatePriveAmount(formAmount, formAvailable, formSource.name) : null;

  const save = async () => {
    if (!editing) return;
    const amountNum = parseFloat(editing.amount) || 0;
    if (amountNum <= 0) { setError('Jumlah harus lebih dari 0.'); return; }
    if (!editing.date) { setError('Tanggal wajib diisi.'); return; }
    if (!editing.walletId) { setError('Dompet wajib dipilih.'); return; }
    if (!formIsAdj && !editing.sourceId) { setError(`Pilih sumber modal untuk ${editing.type === 'prive' ? 'Prive' : 'Modal Masuk'} ini.`); return; }
    if (priveError) { setError(priveError); return; }
    setSaving(true); setError('');
    const payload = {
      type: editing.type, amount: amountNum, date: editing.date, note: editing.note, walletId: editing.walletId,
      ...(formIsAdj ? {} : { sourceId: editing.sourceId }),
    };
    const r = isNew
      ? await fetch(`${API}/api/capital`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      : await fetch(`${API}/api/capital/${editing.id}`, { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (r.ok) {
      loadSources();
      await load();
      refetchBalances();
      bumpData('wallets', 'capital-tab');
      closeEdit();
      toast.success(isNew ? 'Tercatat.' : 'Berhasil diperbarui.');
    } else {
      const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
      const msg = d.error ?? 'Gagal menyimpan.';
      toast.error(msg);
      setError(msg);
    }
    setSaving(false);
  };

  const del = async (id: string) => {
    if (!await confirm({ message: 'Hapus catatan ini? Tindakan ini tidak bisa dibatalkan.', danger: true })) return;
    setDeletingId(id);
    const r = await fetch(`${API}/api/capital/${id}`, { method: 'DELETE', headers });
    if (r.ok) {
      loadSources();
      await load();
      refetchBalances();
      bumpData('wallets', 'capital-tab');
      setSelected(s => { const n = new Set(s); n.delete(id); return n; });
      toast.success('Berhasil dihapus.');
    } else {
      const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
      toast.error(d.error ?? 'Gagal menghapus.');
    }
    setDeletingId(null);
  };

  const bulkDelete = async () => {
    const ids = selectedRows.map(e => e.id);   // seleksi ∩ terfilter
    if (ids.length === 0) return;
    if (!await confirm({ message: `Hapus ${ids.length} catatan yang dipilih? Tindakan ini tidak bisa dibatalkan.`, danger: true })) return;
    setBulkDeleting(true);
    const count = ids.length;
    const r = await fetch(`${API}/api/capital/bulk-delete`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    });
    if (r.ok) {
      setEntries(es => es.filter(e => !ids.includes(e.id)));
      loadSources();
      refetchBalances();
      bumpData('wallets', 'capital-tab');
      setSelected(new Set());
      toast.success(`${count} catatan berhasil dihapus.`);
    } else {
      const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
      toast.error(d.error ?? 'Gagal menghapus yang dipilih.');
    }
    setBulkDeleting(false);
  };

  const doAssign = async () => {
    const { ids } = splitAssignable(selectedRows, selectedIds);
    if (ids.length === 0 || !assignSource || assigning) return;
    setAssigning(true); setAssignError('');
    try {
      const r = await fetch(`${API}/api/capital/assign-source`, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, sourceId: assignSource }),
      });
      if (r.ok) {
        const d = await r.json().catch(() => ({})) as { updated?: number };
        toast.success(`${d.updated ?? ids.length} catatan ditetapkan ke sumber.`);
        setAssignOpen(false); setAssignSource(''); setSelected(new Set());
        reloadAll();
      } else {
        const msg = await errMsg(r, 'Gagal menetapkan sumber.');
        setAssignError(msg); toast.error(msg);
      }
    } catch { setAssignError('Gagal menetapkan sumber. Periksa koneksi lalu coba lagi.'); }
    setAssigning(false);
  };

  const toggleSelect = (id: string) =>
    setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  // ── Ringkasan ─────────────────────────────────────
  const totalModal = entries.filter(e => e.type === 'modal').reduce((s, e) => s + e.amount, 0);
  const totalPrive = entries.filter(e => e.type === 'prive').reduce((s, e) => s + e.amount, 0);
  const saldoModal = totalModal - totalPrive;
  const sourceTotals = summarizeSources(sources, entries);

  // Catatan penyeimbang tanpa dompet (walletId: null) — computeWalletBalance hanya menjumlahkan
  // entri yang wallet_id-nya cocok dengan dompet tertentu, jadi entri tanpa dompet tidak pernah
  // menambah/mengurangi saldo dompet manapun, murni penyesuaian pembukuan Modal & Prive saja.
  const settleSaldo = async () => {
    if (saldoModal === 0 || settling) return;
    const type: 'modal' | 'prive' = saldoModal > 0 ? 'prive' : 'modal';
    const amount = Math.abs(saldoModal);
    const ok = await confirm({
      title: 'Nolkan Saldo Modal Bersih',
      message: `Saldo modal bersih saat ini ${formatRp(saldoModal)}. Sistem akan mencatat "${type === 'prive' ? 'Prive Pemilik' : 'Modal Masuk'}" sebesar ${formatRp(amount)} agar saldo jadi Rp 0. Catatan ini murni penyesuaian pembukuan — tidak akan tercatat ke dompet manapun dan tidak mengubah saldo dompet.`,
      confirmLabel: 'Ya, Nolkan',
    });
    if (!ok) return;
    setSettling(true);
    const r = await fetch(`${API}/api/capital`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type, amount, date: todayISO(),
        note: 'Penyesuaian saldo modal bersih ke Rp 0 (otomatis, tidak memengaruhi saldo dompet)',
        walletId: null,
        isAdjustment: true,
      }),
    });
    if (r.ok) {
      loadSources();
      await load();
      bumpData('wallets', 'capital-tab');
      toast.success('Saldo modal bersih berhasil dinolkan.');
    } else {
      const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
      toast.error(d.error ?? 'Gagal menolkan saldo.');
    }
    setSettling(false);
  };

  const filtered = entries
    .filter(e => {
      const matchType = typeFilter === 'semua' || e.type === typeFilter;
      const matchQ = !search || (e.note ?? '').toLowerCase().includes(search.toLowerCase());
      return matchType && matchQ && matchSourceFilter(e, sourceFilter);
    })
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
  const srcSize = Number.isFinite(srcPageSize) ? srcPageSize : Math.max(1, sources.length);
  const srcTotalPages = Math.max(1, Math.ceil(sources.length / srcSize));
  const srcSafePage = Math.min(srcPage, srcTotalPages);
  const pagedSources = sources.slice((srcSafePage - 1) * srcSize, srcSafePage * srcSize);
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage   = Math.min(page, totalPages);
  const paginated  = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const goPage     = (p: number) => setPage(Math.max(1, Math.min(p, totalPages)));
  const resetPage  = () => setPage(1);
  // Aksi massal hanya untuk baris yang masih lolos filter/pencarian (seleksi ∩ terfilter).
  const selectedRows = filtered.filter(e => selected.has(e.id));
  const selectedIds  = new Set(selectedRows.map(e => e.id));
  // Setiap perubahan filter/pencarian membersihkan seleksi.
  const filterChanged = () => { setSelected(new Set()); resetPage(); };

  // Sidebar jendela: grup Tipe + Sumber (satu filter aktif; memilih dari grup lain mereset yang lama). Dipanggil sebelum early return.
  const inChrome = useContext(ListChromeContext) !== null;
  const typeCount = (t: 'modal' | 'prive') => (loading ? undefined : entries.filter(e => e.type === t).length);
  const sectionActive = typeFilter !== 'semua' && sourceFilter !== ALL_FILTER ? 'both'
    : typeFilter !== 'semua' ? `type:${typeFilter}` : sourceFilter !== ALL_FILTER ? `src:${sourceFilter}` : 'all';
  const sectionGroups: SectionGroup[] = [
    { id: 'all', items: [{ id: 'all', label: 'Semua catatan', Icon: LayoutGrid, count: loading ? undefined : entries.length }] },
    { id: 'type', label: 'Tipe', items: [
      { id: 'type:modal', label: 'Modal Masuk', Icon: ArrowUpCircle, count: typeCount('modal') },
      { id: 'type:prive', label: 'Prive', Icon: ArrowDownCircle, count: typeCount('prive') },
    ] },
    ...(sources.length > 0 ? [{ id: 'src', label: 'Sumber', items: sources.map(s => {
      const key = filterKeyOf(s.id);
      return { id: `src:${key}`, label: s.name, Icon: s.id === null ? AlertTriangle : Landmark, count: loading ? undefined : entries.filter(e => matchSourceFilter(e, key)).length };
    }) }] : []),
  ];
  const sectionLabel = (() => {
    const parts: string[] = [];
    if (typeFilter !== 'semua') parts.push(`Tipe ${typeFilter === 'modal' ? 'Modal Masuk' : 'Prive'}`);
    if (sourceFilter !== ALL_FILTER) parts.push(`Sumber ${sources.find(s => filterKeyOf(s.id) === sourceFilter)?.name ?? sourceFilter}`);
    return parts.join(' · ') || 'Semua catatan';
  })();
  const pickSection = (id: string) => {
    if (id === 'all') { setTypeFilter('semua'); setSourceFilter(ALL_FILTER); }
    else if (id.startsWith('type:')) { setTypeFilter(id.slice(5) as 'modal' | 'prive'); setSourceFilter(ALL_FILTER); }
    else if (id.startsWith('src:')) { setSourceFilter(id.slice(4)); setTypeFilter('semua'); }
    else return;
    filterChanged();
  };
  const sections = useWindowSections({
    label: 'Filter Modal & Prive', groups: sectionGroups, activeId: sectionActive === 'both' ? null : sectionActive, onSelect: pickSection,
    title: sectionActive === 'all' ? undefined : sectionLabel,
    statusText: loading ? undefined : `${filtered.length} dari ${entries.length} catatan${selectedRows.length > 0 ? ` · ${selectedRows.length} dipilih` : ''}`,
  });

  // Kolom daftar Finder/Explorer (hanya dipakai bila finder aktif). Tipe, tanggal, lencana sumber dan jumlah selalu tampil; catatan lewat tombol detail.
  // Lebar minimum (semua set sama): 24+160+110+124 + 3*8 gap + 20 padding = 462px (<560). Aksi terbanyak 4 tombol (4*28+3*4=124).
  const capitalColumns: FinderColumn<CapitalEntry>[] = [
    { key: 'sel', srLabel: 'Pilih', width: '24px', cell: e => <Checkbox checked={selected.has(e.id)} onChange={() => toggleSelect(e.id)} label={`Pilih catatan ${e.type === 'modal' ? 'Modal Masuk' : 'Prive Pemilik'} ${formatDateDisplay(e.date)}`} /> },
    { key: 'entry', header: 'Catatan', width: 'minmax(160px, 1fr)', cell: e => {
      const isModal = e.type === 'modal';
      return (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 min-w-0" style={{ color: isModal ? 'var(--success)' : 'var(--danger)' }}>
            {isModal ? <ArrowUpCircle size={13} className="flex-shrink-0" /> : <ArrowDownCircle size={13} className="flex-shrink-0" />}
            <span className="font-bold truncate min-w-0" style={{ color: 'var(--text-primary)' }}>{isModal ? 'Modal Masuk' : 'Prive Pemilik'}</span>
          </div>
          <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }} title={formatDateDisplay(e.date, e.createdAt)}>{formatDateDisplay(e.date, e.createdAt)}</div>
          <div className="flex min-w-0 mt-0.5"><SourceBadge entry={e} /></div>
        </div>
      );
    } },
    { key: 'amount', header: 'Jumlah', width: '110px', align: 'right', cell: e => (
      <span className="font-bold tabular" style={{ color: e.type === 'modal' ? 'var(--success)' : 'var(--danger)' }}>{e.type === 'modal' ? '+' : '−'}{formatRp(e.amount)}</span>
    ) },
    { key: 'act', srLabel: 'Aksi', width: '124px', cell: e => (
      <div className="flex items-center gap-1">
        {can('edit') && (
          <Tooltip label="Edit">
            <button aria-label="Edit" onClick={() => openEdit(e)} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface-2)', color: 'var(--accent)' }}>
              <Pencil size={12} />
            </button>
          </Tooltip>
        )}
        {can('delete') && (
          <Tooltip label="Hapus">
            <button aria-label="Hapus" onClick={() => del(e.id)} disabled={deletingId === e.id} className="w-7 h-7 rounded-lg flex items-center justify-center disabled:opacity-30" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>
              {deletingId === e.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
            </button>
          </Tooltip>
        )}
        {e.note && (
          <Tooltip label="Lihat catatan">
            <button aria-label="Lihat catatan" aria-expanded={expandedId === e.id} onClick={() => setExpandedId(expandedId === e.id ? null : e.id)} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
              <ChevronRight size={12} style={{ transform: expandedId === e.id ? 'rotate(90deg)' : undefined, transition: 'transform 0.15s' }} />
            </button>
          </Tooltip>
        )}
        <RecordHistoryButton open={historyId === e.id} onToggle={() => toggleHistory(e.id)} />
      </div>
    ) },
  ];

  const togglePageAll = () => {
    const pageIds     = paginated.map(e => e.id);
    const allSelected = pageIds.every(id => selected.has(id));
    setSelected(s => {
      const n = new Set(s);
      if (allSelected) pageIds.forEach(id => n.delete(id));
      else             pageIds.forEach(id => n.add(id));
      return n;
    });
  };

  const exportExcel = async (rows: CapitalEntry[], label: string) => {
    if (rows.length === 0) { toast.error('Tidak ada catatan untuk diexport.'); return; }
    setExporting(true);
    try {
      const wb = new ExcelJS.Workbook();
      wb.creator = 'Cemilan Teh Risma Admin';
      wb.created = new Date();
      const ws = wb.addWorksheet('Modal & Prive');
      ws.columns = [
        { key: 'tgl', width: 16 }, { key: 'tipe', width: 16 }, { key: 'sumber', width: 22 }, { key: 'jml', width: 18 }, { key: 'catatan', width: 36 },
      ];

      ws.mergeCells(1, 1, 1, 5);
      const t = ws.getCell(1, 1);
      t.value = 'DAFTAR MODAL & PRIVE — CEMILAN TEH RISMA';
      t.font = { bold: true, size: 15, color: { argb: 'FFFFFFFF' } };
      t.alignment = { horizontal: 'center', vertical: 'middle' };
      t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC96018' } };
      ws.getRow(1).height = 28;

      ws.mergeCells(2, 1, 2, 5);
      const s = ws.getCell(2, 1);
      s.value = `${rows.length} catatan (${label})`;
      s.font = { italic: true, size: 10, color: { argb: 'FF6B7280' } };
      s.alignment = { horizontal: 'center', vertical: 'middle' };
      s.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF2E9' } };
      ws.getRow(2).height = 20;

      const headerRow = ws.getRow(3);
      ['Tanggal', 'Tipe', 'Sumber', 'Jumlah', 'Catatan'].forEach((h, i) => { headerRow.getCell(i + 1).value = h; });
      headerRow.height = 24;
      headerRow.eachCell(cell => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8821A' } };
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      });
      ws.views = [{ state: 'frozen', ySplit: 3 }];

      rows.forEach((e, i) => {
        const rowNum = 4 + i;
        const row = ws.getRow(rowNum);
        row.getCell(1).value = formatDateDisplay(e.date);
        row.getCell(2).value = e.type === 'modal' ? 'Modal Masuk' : 'Prive Pemilik';
        row.getCell(3).value = sourceLabel(e);
        row.getCell(4).value = e.amount;
        row.getCell(4).numFmt = '"Rp"#,##0';
        row.getCell(5).value = e.note ?? '';
        row.eachCell(cell => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: i % 2 === 0 ? 'FFFFF7ED' : 'FFFFFFFF' } };
          cell.border = { top: { style: 'thin', color: { argb: 'FFE5E7EB' } }, bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } }, left: { style: 'thin', color: { argb: 'FFE5E7EB' } }, right: { style: 'thin', color: { argb: 'FFE5E7EB' } } };
        });
      });

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `modal-prive-${todayISO()}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Berhasil export ${rows.length} catatan ke Excel.`);
    } finally { setExporting(false); }
  };

  const exportPdf = async (rows: CapitalEntry[], label: string) => {
    if (rows.length === 0) { toast.error('Tidak ada catatan untuk diexport.'); return; }
    setExportingPdf(true);
    try {
      const blob = await pdf(
        <GenericTablePDF
          store={storeHeader}
          data={{
            title: 'MODAL & PRIVE',
            label,
            generatedAt: new Date().toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
            columns: [
              { header: 'Tanggal', width: '14%' },
              { header: 'Tipe', width: '15%' },
              { header: 'Sumber', width: '17%' },
              { header: 'Jumlah', width: '17%', align: 'right', bold: true },
              { header: 'Catatan', width: '37%' },
            ],
            rows: rows.map(e => [
              formatDateDisplay(e.date), e.type === 'modal' ? 'Modal Masuk' : 'Prive Pemilik', sourceLabel(e), formatRp(e.amount), e.note || '',
            ]),
          }}
        />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `modal-prive-${todayISO()}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Berhasil export ${rows.length} catatan ke PDF.`);
    } catch {
      toast.error('Gagal membuat file PDF.');
    } finally { setExportingPdf(false); }
  };

  if (loading) return <PageLoader />;

  return (
    <div className="p-4 lg:p-6 space-y-5">

      {/* Ringkasan */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          { icon: <ArrowUpCircle   size={16} />, label: 'Total Modal Masuk', val: totalModal, color: 'var(--success)', bg: 'var(--success-bg)' },
          { icon: <ArrowDownCircle size={16} />, label: 'Total Prive',       val: totalPrive, color: 'var(--danger)',  bg: 'var(--danger-bg)' },
          { icon: <Landmark       size={16} />, label: 'Saldo Modal Bersih', val: saldoModal, color: 'var(--accent)',  bg: 'var(--accent-bg)' },
        ].map((c, i) => (
          <div key={i} className="card p-4 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: c.bg, color: c.color }}>
              {c.icon}
            </div>
            <div>
              <p className="text-lg font-extrabold tabular leading-none" style={{ color: c.color }}>{formatRp(c.val)}</p>
              <p className="text-[11px] font-medium mt-1" style={{ color: 'var(--text-muted)' }}>{c.label}</p>
            </div>
          </div>
        ))}
      </div>
      <p className="text-xs -mt-2" style={{ color: 'var(--text-muted)' }}>
        Modal & Prive tidak masuk hitungan Laba Rugi operasional di Laporan Keuangan — ini murni keluar-masuk uang pribadi ke usaha.
      </p>

      {/* Ringkasan per sumber */}
      {(sources.length > 0 || can('create')) && (
        <section aria-label="Ringkasan per sumber modal" className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={toggleSources} aria-expanded={sourcesOpen} aria-controls="capital-sources-panel"
              className="flex items-center gap-1.5 min-w-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2" style={{ outlineColor: 'var(--accent)' }}>
              <ChevronDown size={14} className="flex-shrink-0" style={{ color: 'var(--text-muted)', transform: sourcesOpen ? undefined : 'rotate(-90deg)', transition: 'transform 0.15s' }} />
              <h2 className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Sumber Modal</h2>
              {!sourcesOpen && sources.length > 0 && (
                <span className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                  · {sources.filter(x => x.id !== null).length} sumber
                  {sources.some(x => x.remaining < 0) && <b style={{ color: 'var(--danger)' }}> · {sources.filter(x => x.remaining < 0).length} minus</b>}
                  {sources.some(x => x.id === null) && <b style={{ color: 'var(--warning)' }}> · ada tanpa sumber</b>}
                </span>
              )}
            </button>
            <div className="flex items-center gap-1 flex-shrink-0">
              {sourceFilter !== ALL_FILTER && (
                <button onClick={() => { setSourceFilter(ALL_FILTER); filterChanged(); }} className="btn-ghost text-xs" style={{ height: 30 }}>
                  <X size={12} /> Hapus filter
                </button>
              )}
              <button onClick={() => setManageOpen(true)} className="btn-ghost text-xs" style={{ height: 30 }}>
                <Settings2 size={13} /> Kelola
              </button>
            </div>
          </div>
          {!sourcesOpen ? null : sources.length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Belum ada sumber modal. Buka Kelola untuk menambahkan.</p>
          ) : (
            <div id="capital-sources-panel" className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {pagedSources.map(src => {
                const key = filterKeyOf(src.id);
                const active = sourceFilter === key;
                const none = src.id === null;
                const minus = src.remaining < 0;
                return (
                  <button key={key} type="button" aria-pressed={active}
                    onClick={() => { setSourceFilter(active ? ALL_FILTER : key); filterChanged(); }}
                    className="card p-4 text-left transition-colors min-w-0"
                    style={{
                      outline: active ? '2px solid var(--accent)' : undefined, outlineOffset: -2,
                      borderColor: none ? 'var(--warning)' : undefined,
                    }}>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold truncate" style={{ color: none ? 'var(--warning)' : 'var(--text-primary)' }}>
                        {none && <AlertTriangle size={13} className="inline mr-1 -mt-0.5" />}{src.name}
                      </p>
                      <span className="text-[11px] flex-shrink-0" style={{ color: 'var(--text-muted)' }}>{src.entryCount} catatan</span>
                    </div>
                    <p className="text-lg font-extrabold tabular leading-none mt-2" style={{ color: minus ? 'var(--danger)' : 'var(--text-primary)' }}>
                      {formatRp(src.remaining)}
                      <span className="text-[11px] font-medium ml-1.5" style={{ color: 'var(--text-muted)' }}>{minus ? 'sisa (minus)' : 'sisa'} dari {formatRp(src.modal)}</span>
                    </p>
                    <div className="flex items-center gap-3 mt-2 text-[11px] tabular flex-wrap" style={{ color: 'var(--text-muted)' }}>
                      <span>Total dipinjam <b style={{ color: 'var(--success)' }}>{formatRp(src.modal)}</b></span>
                      <span>Dikembalikan <b style={{ color: 'var(--danger)' }}>{formatRp(src.prive)}</b></span>
                    </div>
                    {none && (
                      <p className="text-[11px] font-semibold mt-2" style={{ color: 'var(--warning)' }}>
                        Entri lama belum punya sumber. {can('edit') ? 'Pilih catatannya lalu "Tetapkan sumber".' : ''}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
            <dl aria-label="Total sumber modal" className="card p-4 space-y-2 text-xs tabular" style={{ color: 'var(--text-muted)' }}>
              {[
                { label: 'Total dipinjam (semua sumber)', val: formatRp(sourceTotals.borrowed), color: 'var(--success)' },
                { label: 'Sudah dikembalikan', val: formatRp(sourceTotals.returned), color: 'var(--danger)' },
                { label: 'Sisa belum dikembalikan', val: formatRp(sourceTotals.remaining), color: 'var(--text-primary)' },
                { label: `Penyesuaian tanpa sumber (${sourceTotals.adjustmentCount} catatan)`, val: formatRp(sourceTotals.adjustment), color: sourceTotals.adjustment ? 'var(--warning)' : 'var(--text-muted)' },
              ].map(t => (
                <div key={t.label} className="flex items-center justify-between gap-3">
                  <dt>{t.label}</dt><dd className="font-bold flex-shrink-0" style={{ color: t.color }}>{t.val}</dd>
                </div>
              ))}
              <div className="flex items-center justify-between gap-3 pt-2" style={{ borderTop: '1px solid var(--border-2)' }}>
                <dt className="font-bold" style={{ color: 'var(--text-primary)' }}>Saldo Modal Bersih (sisa + penyesuaian)</dt>
                <dd className="font-extrabold flex-shrink-0" style={{ color: 'var(--accent)' }}>{formatRp(sourceTotals.net)}</dd>
              </div>
            </dl>
            <Pagination total={sources.length} safePage={srcSafePage} totalPages={srcTotalPages} pageSize={srcPageSize} unit="sumber"
              onPageSize={n => { setSrcPageSize(n); setSrcPage(1); }} onGoPage={n => setSrcPage(Math.max(1, Math.min(n, srcTotalPages)))} />
            </div>
          )}
        </section>
      )}

      {/* Header: search + actions in one row */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        {entries.length > 0 && !sections.inSidebar && (
          <div className="w-full sm:w-[180px] flex-shrink-0">
            <FilterSelect
              searchable={false}
              value={typeFilter}
              onChange={v => { setTypeFilter(v as 'semua' | 'modal' | 'prive'); filterChanged(); }}
              height={HEADER_BTN_H}
              searchPlaceholder="Cari tipe…"
              options={[{ value: 'semua', label: 'Semua Tipe' }, { value: 'modal', label: 'Modal Masuk' }, { value: 'prive', label: 'Prive' }]}
            />
          </div>
        )}
        {entries.length > 0 && sources.length > 0 && !sections.inSidebar && (
          <div className="w-full sm:w-[200px] flex-shrink-0">
            <FilterSelect
              value={sourceFilter}
              onChange={v => { setSourceFilter(v); filterChanged(); }}
              height={HEADER_BTN_H}
              searchPlaceholder="Cari sumber…"
              options={[
                { value: ALL_FILTER, label: 'Semua Sumber' },
                ...sources.map(s => ({ value: filterKeyOf(s.id), label: s.name, count: s.entryCount })),
              ]}
            />
          </div>
        )}
        <div className="flex flex-row items-center gap-2 sm:gap-3 sm:flex-1">
          {entries.length > 0 && (
            <div className="relative flex-1 min-w-0">
              <Search size={14} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
              <input
                value={search}
                onChange={e => { setSearch(e.target.value); filterChanged(); }}
                className="input text-sm w-full"
                style={{ paddingLeft: 38, height: HEADER_BTN_H }}
                placeholder="Cari catatan…"
              />
            </div>
          )}
          <div className="flex items-center gap-2 sm:justify-end flex-shrink-0">
            {entries.length > 0 && (
              <Tooltip label="Export Excel">
                <button onClick={() => exportExcel(filtered, 'sesuai filter')} disabled={exporting} aria-label="Export Excel"
                  className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                  {exporting ? <Loader2 size={14} className="animate-spin" /> : <ExcelIcon size={14} />}
                </button>
              </Tooltip>
            )}
            {entries.length > 0 && (
              <Tooltip label="Export PDF">
                <button onClick={() => exportPdf(filtered, 'sesuai filter')} disabled={exportingPdf} aria-label="Export PDF"
                  className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                  {exportingPdf ? <Loader2 size={14} className="animate-spin" /> : <PdfIcon size={14} />}
                </button>
              </Tooltip>
            )}
            {entries.length > 0 && <ViewToggle mode={view} onChange={setView} height={HEADER_BTN_H} />}
            {saldoModal !== 0 && can('create') && (
              <Tooltip label="Catat penyesuaian otomatis agar saldo modal bersih jadi Rp 0 (tidak memengaruhi dompet)">
                <button onClick={settleSaldo} disabled={settling} className="btn-ghost text-xs flex-shrink-0 disabled:opacity-50" style={{ height: HEADER_BTN_H }}>
                  {settling ? <Loader2 size={13} className="animate-spin" /> : <Scale size={13} />}
                  <span className="hidden sm:inline">Nolkan Saldo</span>
                </button>
              </Tooltip>
            )}
            {can('create') && (
              <button aria-label="Catat Modal/Prive" onClick={openNew} className="btn-primary text-xs flex-shrink-0" style={{ height: HEADER_BTN_H }}>
                <Plus size={13} /> <span className="hidden sm:inline">Catat Modal/Prive</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Chip filter (jendela chrome saja); kontrol header asli muncul sendiri saat sidebar tersembunyi */}
      <SectionFilterControls inChrome={inChrome} inSidebar groups={sectionGroups} activeId={sectionActive} onSelect={pickSection}
        selectLabel="Filter" activeLabel={sectionLabel} />

      {entries.length === 0 ? (
        can('create') ? <EmptyAddCard label="Tambah Modal/Prive" onClick={openNew} /> : (
          <div className="card py-12 text-center"><p className="text-sm" style={{ color: 'var(--text-muted)' }}>Belum ada catatan.</p></div>
        )
      ) : (
        <>
          {paginated.length > 0 && (
            <div className="flex items-center gap-3 px-4 py-2.5 card" style={{ borderColor: 'var(--border-2)', background: 'var(--surface-2)' }}>
              <Checkbox
                checked={paginated.every(e => selected.has(e.id))}
                indeterminate={paginated.some(e => selected.has(e.id)) && !paginated.every(e => selected.has(e.id))}
                onChange={togglePageAll}
                label={finder ? 'Pilih semua di halaman ini' : undefined}
              />
              <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                {selectedRows.length > 0 ? `${selectedRows.length} dipilih` : `${paginated.length} catatan di halaman ini`}
              </span>
              {selectedRows.length > 0 && can('edit') && sources.some(s => s.id) && (
                <button onClick={() => { setAssignOpen(true); setAssignSource(''); setAssignError(''); }}
                  className="btn-ghost text-xs ml-auto" style={{ height: 32 }}>
                  <Tags size={13} /> Tetapkan sumber
                </button>
              )}
            </div>
          )}

          {paginated.length === 0 ? (
            <div className="card py-12 text-center">
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Tidak ada catatan yang cocok.</p>
            </div>
          ) : finder ? (
            <FinderList label="Daftar modal dan prive" style={finder} rows={paginated} rowKey={e => e.id} columns={capitalColumns}
              rowState={e => ({ selected: selected.has(e.id) })}
              detail={e => {
                const note = expandedId === e.id && e.note;
                const hist = historyId === e.id;
                return note || hist ? (
                  <>
                    {note && <div className="px-4 pb-4 pt-2" style={{ background: 'var(--surface-2)' }}><p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{e.note}</p></div>}
                    {hist && <RecordHistoryPanel creds={creds} entity="capital" entityId={e.id} />}
                  </>
                ) : null;
              }} />
          ) : view === 'table' ? (
            <div className="card overflow-hidden" style={{ borderColor: 'var(--border-2)' }}>
              {paginated.map((e, idx) => {
                const isDeleting = deletingId === e.id;
                const isSelected = selected.has(e.id);
                const isModal = e.type === 'modal';
                return (
                  <div key={e.id} style={{ borderTop: idx > 0 ? '1px solid var(--border-2)' : undefined, background: isSelected ? 'rgba(212,105,30,0.05)' : undefined, transition: 'background 0.1s' }}>
                    <div className="flex items-center gap-2 px-4 py-3.5">
                      <Checkbox checked={isSelected} onChange={() => toggleSelect(e.id)} />
                      <div className="w-10 h-10 rounded-xl flex-shrink-0 flex items-center justify-center" style={{ background: isModal ? 'var(--success-bg)' : 'var(--danger-bg)', color: isModal ? 'var(--success)' : 'var(--danger)' }}>
                        {isModal ? <ArrowUpCircle size={16} /> : <ArrowDownCircle size={16} />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold truncate" style={{ color: 'var(--text-primary)' }}>{isModal ? 'Modal Masuk' : 'Prive Pemilik'}</p>
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{formatDateDisplay(e.date, e.createdAt)}</p>
                        <div className="mt-1 flex min-w-0"><SourceBadge entry={e} /></div>
                      </div>
                      <span className="text-sm font-bold tabular flex-shrink-0" style={{ color: isModal ? 'var(--success)' : 'var(--danger)' }}>
                        {isModal ? '+' : '−'}{formatRp(e.amount)}
                      </span>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        {can('edit') && (
                          <Tooltip label="Edit">
                            <button aria-label="Edit" onClick={() => openEdit(e)} className="btn-ghost p-2" style={{ color: 'var(--accent)' }}>
                              <Pencil size={13} />
                            </button>
                          </Tooltip>
                        )}
                        {can('delete') && (
                          <Tooltip label="Hapus">
                            <button onClick={() => del(e.id)} disabled={isDeleting} className="btn-ghost p-2 disabled:opacity-30" style={{ color: 'var(--danger)' }}>
                              {isDeleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                            </button>
                          </Tooltip>
                        )}
                        {e.note && (
                          <Tooltip label="Lihat catatan">
                            <button aria-label="Lihat catatan" onClick={() => setExpandedId(expandedId === e.id ? null : e.id)} className="btn-ghost p-2">
                              <ChevronRight size={13} style={{ transform: expandedId === e.id ? 'rotate(90deg)' : undefined, transition: 'transform 0.15s' }} />
                            </button>
                          </Tooltip>
                        )}
                        <RecordHistoryButton open={historyId === e.id} onToggle={() => toggleHistory(e.id)} />
                      </div>
                    </div>
                    {expandedId === e.id && e.note && (
                      <div className="px-4 pb-4 pt-1" style={{ background: 'var(--surface-2)', borderTop: '1px solid var(--border-2)' }}>
                        <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{e.note}</p>
                      </div>
                    )}
                    {historyId === e.id && <RecordHistoryPanel creds={creds} entity="capital" entityId={e.id} />}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {paginated.map(e => {
                const isDeleting = deletingId === e.id;
                const isSelected = selected.has(e.id);
                const isModal = e.type === 'modal';
                return (
                  <div key={e.id} className="card overflow-hidden relative" style={{ outline: isSelected ? '2px solid var(--accent)' : undefined, outlineOffset: -2 }}>
                    <div className="absolute top-3 left-3 z-10 rounded-md p-0.5" style={{ background: 'var(--surface)' }}>
                      <Checkbox checked={isSelected} onChange={() => toggleSelect(e.id)} />
                    </div>
                    <div className="pt-8 pb-3 px-4 flex flex-col items-center text-center gap-1">
                      <div className="w-12 h-12 rounded-2xl flex-shrink-0 flex items-center justify-center mb-1" style={{ background: isModal ? 'var(--success-bg)' : 'var(--danger-bg)', color: isModal ? 'var(--success)' : 'var(--danger)' }}>
                        {isModal ? <ArrowUpCircle size={20} /> : <ArrowDownCircle size={20} />}
                      </div>
                      <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{isModal ? 'Modal Masuk' : 'Prive Pemilik'}</p>
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{formatDateDisplay(e.date, e.createdAt)}</p>
                      <div className="flex justify-center max-w-full min-w-0 mt-0.5"><SourceBadge entry={e} /></div>
                      <p className="text-base font-extrabold tabular mt-1" style={{ color: isModal ? 'var(--success)' : 'var(--danger)' }}>
                        {isModal ? '+' : '−'}{formatRp(e.amount)}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 px-4 py-2" style={{ borderTop: '1px solid var(--border-2)' }}>
                      {e.note ? (
                        <button onClick={() => setExpandedId(expandedId === e.id ? null : e.id)} className="btn-ghost px-1.5 py-1.5 text-xs font-semibold flex items-center gap-1 flex-shrink-0">
                          Catatan <ChevronRight size={12} style={{ transform: expandedId === e.id ? 'rotate(90deg)' : undefined, transition: 'transform 0.15s' }} />
                        </button>
                      ) : <span />}
                      <div className="flex items-center gap-1 flex-shrink-0">
                        {can('edit') && (
                          <Tooltip label="Edit">
                            <button aria-label="Edit" onClick={() => openEdit(e)} className="btn-ghost p-1.5" style={{ color: 'var(--accent)' }}>
                              <Pencil size={12} />
                            </button>
                          </Tooltip>
                        )}
                        {can('delete') && (
                          <Tooltip label="Hapus">
                            <button onClick={() => del(e.id)} disabled={isDeleting} className="btn-ghost p-1.5 disabled:opacity-30" style={{ color: 'var(--danger)' }}>
                              {isDeleting ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                            </button>
                          </Tooltip>
                        )}
                        <RecordHistoryButton open={historyId === e.id} onToggle={() => toggleHistory(e.id)} />
                      </div>
                    </div>
                    {expandedId === e.id && e.note && (
                      <div className="px-4 pb-4 pt-1" style={{ background: 'var(--surface-2)', borderTop: '1px solid var(--border-2)' }}>
                        <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{e.note}</p>
                      </div>
                    )}
                    {historyId === e.id && <RecordHistoryPanel creds={creds} entity="capital" entityId={e.id} />}
                  </div>
                );
              })}
            </div>
          )}

          {filtered.length > 0 && (
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-3 flex-wrap">
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {filtered.length} catatan · halaman {safePage} dari {totalPages}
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
        </>
      )}

      {/* Bulk action bar */}
      {selectedRows.length > 0 && (
        <BulkBar count={selectedRows.length} onExportExcel={() => exportExcel(selectedRows, 'terpilih')} exporting={exporting}
          onExportPdf={() => exportPdf(selectedRows, 'terpilih')} exportingPdf={exportingPdf}
          onDelete={bulkDelete} deleting={bulkDeleting} canDelete={can('delete')} onClear={() => setSelected(new Set())} />
      )}

      {/* Add/Edit modal */}
      {editing && (
        <Modal onClose={closeEdit} className="modal-sm">
          <div className="modal-accent" />
          <span className="modal-handle" />
          <div className="modal-header">
            <div className="modal-header-left">
              <div className="modal-icon"><Landmark size={17} /></div>
              <div>
                <p className="modal-title">{isNew ? 'Catat Modal/Prive' : 'Edit Catatan'}</p>
                <p className="modal-subtitle">{isNew ? 'Simpan uang masuk/keluar pribadi ke usaha' : 'Perbarui catatan'}</p>
              </div>
            </div>
            <Tooltip label="Tutup">
              <button onClick={closeEdit} className="modal-close" aria-label="Tutup"><X size={14} /></button>
            </Tooltip>
          </div>
          <div className="modal-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <label className="field-label">Tipe</label>
                <div className="flex rounded-xl overflow-hidden border" style={{ borderColor: 'var(--border)' }}>
                  {(['modal', 'prive'] as const).map(t => (
                    <button key={t} type="button" onClick={() => setEditing({ ...editing, type: t })}
                      className="flex-1 px-3.5 py-2.5 text-xs font-bold transition-all"
                      style={editing.type === t ? { background: 'linear-gradient(135deg,#E8821A,#C96018)', color: 'white' } : { color: 'var(--text-muted)' }}>
                      {t === 'modal' ? 'Modal Masuk' : 'Prive Pemilik'}
                    </button>
                  ))}
                </div>
              </div>

              <Field label="Tanggal" required>
                <DateInput value={editing.date} onChange={v => setEditing({ ...editing, date: v })} />
              </Field>

              {!formIsAdj && (
                <Field label="Sumber" required>
                  <SearchSelect value={editing.sourceId} onChange={v => setEditing({ ...editing, sourceId: v })}
                    options={sources.filter(s => s.id).map(s => ({ value: s.id as string, label: s.name, sublabel: `Sisa ${formatRp(s.remaining)}` }))}
                    placeholder="– Pilih Sumber –" searchPlaceholder="Cari sumber…" emptyLabel="Belum ada sumber. Tambahkan lewat Kelola." />
                  {!editing.sourceId && original && !original.sourceId && (
                    <p className="text-[11px] mt-1.5" style={{ color: 'var(--warning)' }}>Catatan lama ini belum punya sumber. Pilih sumbernya untuk menyimpan.</p>
                  )}
                  {editing.type === 'prive' && editing.sourceId && formSource && (
                    <div className="mt-1.5 flex items-center justify-between gap-2 flex-wrap">
                      <p className="text-[11px]" style={{ color: formAvailable <= 0 ? 'var(--danger)' : 'var(--text-muted)' }}>
                        Sisa sumber {formatRp(formAvailable)}
                        {formAvailable <= 0 && ' — tidak ada yang bisa dikembalikan dari sumber ini.'}
                      </p>
                      <button type="button" disabled={formAvailable <= 0}
                        onClick={() => setEditing({ ...editing, amount: String(formAvailable) })}
                        className="btn-ghost text-[11px] font-semibold disabled:opacity-40" style={{ padding: '4px 10px' }}>
                        Lunasi semua sisa
                      </button>
                    </div>
                  )}
                </Field>
              )}

              <Field label="Dompet" required>
                <SearchSelect value={editing.walletId} onChange={v => setEditing({ ...editing, walletId: v })}
                  options={walletOptions} placeholder="– Pilih Dompet –" searchPlaceholder="Cari dompet…" />
                {editing.type === 'prive' && editing.walletId && (
                  <p className="text-[11px] mt-1.5" style={{ color: 'var(--text-muted)' }}>
                    Saldo saat ini: {balanceText(walletBalances, editing.walletId)}
                  </p>
                )}
              </Field>

              <Field label="Jumlah (Rp)" required>
                <NumberInput value={editing.amount} onChange={raw => setEditing({ ...editing, amount: raw })}
                  placeholder="0" autoFocus />
                {priveError && <p role="alert" className="text-[11px] mt-1.5" style={{ color: 'var(--danger)' }}>{priveError}</p>}
              </Field>

              <Field label="Catatan (opsional)">
                <textarea value={editing.note} onChange={e => setEditing({ ...editing, note: e.target.value })}
                  className="input" style={{ resize: 'vertical', minHeight: 70 }} placeholder="cth: Setor modal awal usaha" />
              </Field>

              {error && (
                <p style={{ fontSize: 12, fontWeight: 500, padding: '8px 12px', borderRadius: 10, background: 'var(--danger-bg)', color: 'var(--danger)' }}>
                  {error}
                </p>
              )}
            </div>
          </div>
          <div className="modal-footer">
            <button onClick={closeEdit} className="btn-ghost" style={{ flex: 1, justifyContent: 'center', padding: '10px 0' }}>
              Batal
            </button>
            <button onClick={save} disabled={saving || !!priveError} className="btn-primary" style={{ flex: 2, justifyContent: 'center', padding: '10px 0' }}>
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              {saving ? 'Menyimpan…' : 'Simpan'}
            </button>
          </div>
        </Modal>
      )}

      {manageOpen && (
        <ManageSourcesModal sources={sources} headers={headers} can={can} onChanged={reloadAll} onClose={() => setManageOpen(false)} />
      )}

      {assignOpen && (() => {
        const { ids, skipped } = splitAssignable(selectedRows, selectedIds);
        return (
          <Modal onClose={() => !assigning && setAssignOpen(false)} className="modal-sm" ariaLabel="Tetapkan sumber">
            <div className="modal-accent" />
            <span className="modal-handle" />
            <div className="modal-header">
              <div className="modal-header-left">
                <div className="modal-icon"><Tags size={17} /></div>
                <div>
                  <p className="modal-title">Tetapkan Sumber</p>
                  <p className="modal-subtitle">{ids.length} catatan akan dipindah ke sumber pilihan</p>
                </div>
              </div>
              <Tooltip label="Tutup"><button onClick={() => setAssignOpen(false)} disabled={assigning} className="modal-close" aria-label="Tutup"><X size={14} /></button></Tooltip>
            </div>
            <div className="modal-body">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <Field label="Sumber" required>
                  <SearchSelect value={assignSource} onChange={setAssignSource}
                    options={sources.filter(s => s.id).map(s => ({ value: s.id as string, label: s.name, sublabel: `Sisa ${formatRp(s.remaining)}` }))}
                    placeholder="– Pilih Sumber –" searchPlaceholder="Cari sumber…" />
                </Field>
                {skipped > 0 && (
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {skipped} catatan penyesuaian (&quot;Nolkan Saldo&quot;) tidak punya sumber dan dilewati.
                  </p>
                )}
                {ids.length === 0 && (
                  <p className="text-[11px]" style={{ color: 'var(--danger)' }}>Tidak ada catatan yang bisa ditetapkan sumbernya.</p>
                )}
                {assignError && (
                  <p role="alert" style={{ fontSize: 12, fontWeight: 500, padding: '8px 12px', borderRadius: 10, background: 'var(--danger-bg)', color: 'var(--danger)' }}>{assignError}</p>
                )}
              </div>
            </div>
            <div className="modal-footer">
              <button onClick={() => setAssignOpen(false)} disabled={assigning} className="btn-ghost" style={{ flex: 1, justifyContent: 'center', padding: '10px 0' }}>Batal</button>
              <button onClick={doAssign} disabled={assigning || !assignSource || ids.length === 0} className="btn-primary" style={{ flex: 2, justifyContent: 'center', padding: '10px 0' }}>
                {assigning ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                {assigning ? 'Menetapkan…' : 'Tetapkan'}
              </button>
            </div>
          </Modal>
        );
      })()}
    </div>
  );
}
