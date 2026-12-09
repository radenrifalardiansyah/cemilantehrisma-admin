'use client';

import BulkBar from '@/components/BulkBar';
import { useContext, useEffect, useState } from 'react';
import { useBumpData } from '@/lib/data-sync';
import EmptyAddCard from '@/components/EmptyAddCard';
import {
  Blocks, Plus, Pencil, Trash2, X, Check, Loader2, ChevronUp, ChevronDown, EyeOff,
  Search, ChevronLeft, ChevronRight, LayoutGrid, Eye,
} from 'lucide-react';
import { ExcelIcon, PdfIcon } from '@/components/FileTypeIcons';
import ExcelJS from 'exceljs';
import { pdf } from '@react-pdf/renderer';
import GenericTablePDF from '@/lib/pdf/GenericTablePDF';
import { useStoreHeader } from '@/lib/pdf/useStoreHeader';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/Confirm';
import Tooltip from '@/components/Tooltip';
import IconPicker from '@/components/IconPicker';
import { resolveIcon } from '@/lib/icon-registry';
import { useViewMode } from '@/lib/useViewMode';
import ViewToggle from '@/components/ViewToggle';
import PageSizeSelect from '@/components/PageSizeSelect';
import type { ModuleDoc, Action } from '@/types/rbac';
import PageLoader from '@/components/PageLoader';
import { useFinderList, ListChromeContext } from '@/lib/ListChromeContext';
import FinderList, { type FinderColumn } from '@/components/FinderList';
import { useWindowSections, type SectionGroup } from '@/lib/WindowSectionsContext';
import SectionFilterControls from '@/components/tabs/SectionFilterControls';

import { HEADER_BTN_H } from '@/lib/ui-constants';
import Field from '@/components/Field';
import Modal from '@/components/Modal';

type StatusFilter = 'all' | 'active' | 'inactive';
const STATUS_LABEL: Record<StatusFilter, string> = { all: 'Semua', active: 'Aktif', inactive: 'Nonaktif' };

interface EditState { id: string; name: string; icon: string; isActive: boolean }
const EMPTY: EditState = { id: '', name: '', icon: 'Blocks', isActive: true };

function slugify(s: string) {
  return s.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
}

function Checkbox({ checked, indeterminate, disabled, onChange, label }: {
  checked: boolean; indeterminate?: boolean; disabled?: boolean; onChange: () => void; label?: string;
}) {
  return (
    <button
      aria-label={label}
      onClick={e => { e.stopPropagation(); if (!disabled) onChange(); }}
      disabled={disabled}
      className="flex-shrink-0 w-[18px] h-[18px] rounded-[5px] border-2 flex items-center justify-center transition-colors disabled:opacity-30"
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

interface ModulesTabProps { creds: string; can: (action: Action) => boolean; onChanged?: () => void }

export default function ModulesTab({ creds, can, onChanged }: ModulesTabProps) {
  const toast   = useToast();
  const confirm = useConfirm();
  const headers = { 'x-admin-auth': creds };
  // Mode jendela: struktur Modul/Menu berubah -> jendela lain yang memuat daftar modul/menu (Menu, Izin Role) menyegar. Klasik: no-op.
  const bumpData = useBumpData();
  const storeHeader = useStoreHeader(creds);

  const [modules, setModules] = useState<ModuleDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [reordering, setReordering] = useState(false);
  const [search,      setSearch]      = useState('');
  const [page,        setPage]        = useState(1);
  const [pageSize,    setPageSize]    = useState(10);
  const [view, setView] = useViewMode('modules');
  const [status, setStatus] = useState<StatusFilter>('all');
  const inChrome = useContext(ListChromeContext) !== null;
  const finder = useFinderList(view);
  const [selected,    setSelected]    = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [exporting,   setExporting]   = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const [editing,    setEditing]    = useState<EditState | null>(null);
  const [isNew,      setIsNew]      = useState(false);
  const [saving,     setSaving]     = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error,      setError]      = useState('');

  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    const r = await fetch('/api/modules', { headers });
    if (r.ok) setModules((await r.json() as { modules: ModuleDoc[] }).modules.sort((a, b) => a.order - b.order));
    if (!silent) setLoading(false);
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const openNew   = () => { setEditing({ ...EMPTY }); setIsNew(true); setError(''); };
  const openEdit  = (m: ModuleDoc) => { setEditing({ id: m.id, name: m.name, icon: m.icon, isActive: m.isActive }); setIsNew(false); setError(''); };
  const closeEdit = () => { setEditing(null); setIsNew(false); setError(''); };

  const save = async () => {
    if (!editing) return;
    if (!editing.name.trim()) { setError('Nama modul wajib diisi.'); return; }
    setSaving(true); setError('');

    const r = isNew
      ? await fetch('/api/modules', {
          method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: editing.id ? slugify(editing.id) : slugify(editing.name), name: editing.name, icon: editing.icon }),
        })
      : await fetch(`/api/modules/${editing.id}`, {
          method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: editing.name, icon: editing.icon, isActive: editing.isActive }),
        });

    if (r.ok) {
      bumpData('menus', 'modules-tab');
      await load(true);
      onChanged?.();
      closeEdit();
      toast.success(isNew ? 'Modul berhasil ditambahkan.' : 'Modul berhasil diperbarui.');
    } else {
      const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
      setError(d.error ?? 'Gagal menyimpan modul.');
    }
    setSaving(false);
  };

  const del = async (m: ModuleDoc) => {
    if (!await confirm({ message: `Hapus modul "${m.name}"? Tindakan ini tidak bisa dibatalkan.`, danger: true })) return;
    setDeletingId(m.id);
    const r = await fetch(`/api/modules/${m.id}`, { method: 'DELETE', headers });
    if (r.ok) {
      bumpData('menus', 'modules-tab');
      await load(true);
      onChanged?.();
      setSelected(s => { const n = new Set(s); n.delete(m.id); return n; });
      toast.success(`Modul "${m.name}" berhasil dihapus.`);
    } else {
      const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
      toast.error(d.error ?? 'Gagal menghapus modul.');
    }
    setDeletingId(null);
  };

  const bulkDelete = async () => {
    if (selectedRows.length === 0) return;
    if (!await confirm({ message: `Hapus ${selectedRows.length} modul yang dipilih? Tindakan ini tidak bisa dibatalkan.`, danger: true })) return;
    setBulkDeleting(true);
    const r = await fetch('/api/modules/bulk-delete', {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: selectedRows.map(m => m.id) }),
    });
    if (r.ok) {
      const d = await r.json() as { deleted: number; skippedInUse: number };
      if (d.deleted > 0) bumpData('menus', 'modules-tab');
      await load(true);
      onChanged?.();
      setSelected(new Set());
      const extra = d.skippedInUse > 0 ? ` (${d.skippedInUse} modul masih memiliki menu, dilewati)` : '';
      toast.success(`${d.deleted} modul berhasil dihapus.${extra}`);
    } else {
      toast.error('Gagal menghapus modul yang dipilih.');
    }
    setBulkDeleting(false);
  };

  const toggleSelect = (id: string) =>
    setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const exportExcel = async (rows: ModuleDoc[], label: string) => {
    if (rows.length === 0) { toast.error('Tidak ada modul untuk diexport.'); return; }
    setExporting(true);
    try {
      const wb = new ExcelJS.Workbook();
      wb.creator = 'Cemilan Teh Risma Admin';
      wb.created = new Date();
      const ws = wb.addWorksheet('Modul');

      const COLS = [
        { header: 'No',      key: 'no',     width: 6  },
        { header: 'Urutan',  key: 'order',  width: 10 },
        { header: 'Nama',    key: 'name',   width: 24 },
        { header: 'ID',      key: 'id',     width: 20 },
        { header: 'Ikon',    key: 'icon',   width: 16 },
        { header: 'Status',  key: 'status', width: 14 },
      ];
      const colCount = COLS.length;
      ws.columns = COLS.map(c => ({ key: c.key, width: c.width }));

      ws.mergeCells(1, 1, 1, colCount);
      const titleCell = ws.getCell(1, 1);
      titleCell.value = 'LAPORAN MODUL — CEMILAN TEH RISMA';
      titleCell.font = { bold: true, size: 15, color: { argb: 'FFFFFFFF' } };
      titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
      titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC96018' } };
      ws.getRow(1).height = 28;

      ws.mergeCells(2, 1, 2, colCount);
      const subCell = ws.getCell(2, 1);
      const todayLabel = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
      subCell.value = `${rows.length} modul (${label}) · Diexport ${todayLabel}`;
      subCell.font = { italic: true, size: 10, color: { argb: 'FF6B7280' } };
      subCell.alignment = { horizontal: 'center', vertical: 'middle' };
      subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF2E9' } };
      ws.getRow(2).height = 20;

      const HEADER_ROW_NUM = 3;
      const headerRow = ws.getRow(HEADER_ROW_NUM);
      COLS.forEach((c, i) => { headerRow.getCell(i + 1).value = c.header; });
      headerRow.height = 24;
      headerRow.eachCell(cell => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8821A' } };
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFC96018' } },
          bottom: { style: 'thin', color: { argb: 'FFC96018' } },
          left: { style: 'thin', color: { argb: 'FFC96018' } },
          right: { style: 'thin', color: { argb: 'FFC96018' } },
        };
      });
      ws.views = [{ state: 'frozen', ySplit: HEADER_ROW_NUM }];

      rows.forEach((m, i) => {
        const row = ws.addRow({
          no: i + 1, order: m.order + 1, name: m.name, id: m.id, icon: m.icon,
          status: m.isActive ? 'Aktif' : 'Nonaktif',
        });
        const zebraFill = i % 2 === 0 ? 'FFFFF7ED' : 'FFFFFFFF';
        row.eachCell(cell => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraFill } };
          cell.border = {
            top:    { style: 'thin', color: { argb: 'FFE5E7EB' } },
            bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
            left:   { style: 'thin', color: { argb: 'FFE5E7EB' } },
            right:  { style: 'thin', color: { argb: 'FFE5E7EB' } },
          };
          cell.alignment = { vertical: 'middle', wrapText: false };
        });
        row.getCell('no').alignment     = { horizontal: 'center', vertical: 'middle' };
        row.getCell('order').alignment  = { horizontal: 'center', vertical: 'middle' };
        row.getCell('status').alignment = { horizontal: 'center', vertical: 'middle' };
      });

      const lastColLetter = ws.getColumn(colCount).letter;
      ws.autoFilter = { from: `A${HEADER_ROW_NUM}`, to: `${lastColLetter}${HEADER_ROW_NUM}` };

      ws.columns.forEach(column => {
        let maxLen = 8;
        for (let r = HEADER_ROW_NUM; r <= ws.rowCount; r++) {
          const v = ws.getRow(r).getCell(column.number!).value;
          const len = v == null ? 0 : v.toString().length;
          if (len > maxLen) maxLen = len;
        }
        column.width = Math.min(maxLen + 2, 50);
      });

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const today = new Date().toLocaleDateString('en-CA');
      const a = document.createElement('a');
      a.href = url;
      a.download = `modul-cemilantehrisma-${today}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast.success(`Berhasil export ${rows.length} modul (${label}) ke Excel.`);
    } catch {
      toast.error('Gagal membuat file Excel.');
    } finally {
      setExporting(false);
    }
  };

  const exportPdf = async (rows: ModuleDoc[], label: string) => {
    if (rows.length === 0) { toast.error('Tidak ada modul untuk diexport.'); return; }
    setExportingPdf(true);
    try {
      const blob = await pdf(
        <GenericTablePDF
          store={storeHeader}
          data={{
            title: 'DAFTAR MODUL',
            label,
            generatedAt: new Date().toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
            columns: [
              { header: 'No', width: '6%', align: 'center' },
              { header: 'Urutan', width: '10%', align: 'center' },
              { header: 'Nama', width: '26%', bold: true },
              { header: 'ID', width: '24%' },
              { header: 'Ikon', width: '18%' },
              { header: 'Status', width: '16%', align: 'center' },
            ],
            rows: rows.map((m, i) => [i + 1, m.order + 1, m.name, m.id, m.icon, m.isActive ? 'Aktif' : 'Nonaktif']),
          }}
        />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const today = new Date().toLocaleDateString('en-CA');
      const a = document.createElement('a');
      a.href = url;
      a.download = `modul-cemilantehrisma-${today}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast.success(`Berhasil export ${rows.length} modul (${label}) ke PDF.`);
    } catch {
      toast.error('Gagal membuat file PDF.');
    } finally {
      setExportingPdf(false);
    }
  };

  const filtered = modules
    .filter(m => status === 'all' || (status === 'active' ? m.isActive : !m.isActive))
    .filter(m => !search
      || m.name.toLowerCase().includes(search.toLowerCase())
      || m.id.toLowerCase().includes(search.toLowerCase()));
  // Aksi massal/export "terpilih" hanya untuk baris yang terlihat (seleksi ∩ terfilter).
  const selectedRows = filtered.filter(m => selected.has(m.id));
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage   = Math.min(page, totalPages);
  const paginated  = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const goPage     = (p: number) => setPage(Math.max(1, Math.min(p, totalPages)));
  const resetPage  = () => setPage(1);

  // Reordering swaps entries by position in the *full* order — locking it
  // whenever search or pagination hides part of that order keeps the
  // up/down arrows from silently producing a wrong sequence.
  const reorderLocked = search.trim() !== '' || status !== 'all' || totalPages > 1;

  const move = async (m: ModuleDoc, dir: -1 | 1) => {
    const idx    = modules.findIndex(x => x.id === m.id);
    const target = idx + dir;
    if (idx === -1 || target < 0 || target >= modules.length) return;
    const prev = modules;
    const next = modules.slice();
    [next[idx], next[target]] = [next[target], next[idx]];
    setModules(next.map((mm, i) => ({ ...mm, order: i })));   // kolom Urut ikut urutan baru
    setReordering(true);
    try {
      const rr = await fetch('/api/modules/reorder', {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ orders: next.map((mm, i) => ({ id: mm.id, order: i })) }),
      });
      if (rr.ok) bumpData('menus', 'modules-tab');
      else setModules(prev);   // server menolak: kembali ke urutan semula
      onChanged?.();
    } catch {
      setModules(prev);        // jaringan gagal
    } finally {
      setReordering(false);
    }
  };

  const togglePageAll = () => {
    const ids = paginated.map(m => m.id);
    const allSelected = ids.length > 0 && ids.every(id => selected.has(id));
    setSelected(s => {
      const n = new Set(s);
      if (allSelected) ids.forEach(id => n.delete(id));
      else             ids.forEach(id => n.add(id));
      return n;
    });
  };

  // Isi menu di sidebar jendela: Status (Semua / Aktif / Nonaktif). Hook sebelum return loader.
  const activeCount = modules.filter(m => m.isActive).length;
  const sectionGroups: SectionGroup[] = [{ id: 'status', label: 'Status', items: (['all', 'active', 'inactive'] as const).map(k => ({
    id: k, label: k === 'all' ? 'Semua modul' : STATUS_LABEL[k], Icon: k === 'all' ? LayoutGrid : k === 'active' ? Eye : EyeOff,
    count: loading ? undefined : k === 'all' ? modules.length : k === 'active' ? activeCount : modules.length - activeCount,
  })) }];
  const pickSection = (id: string) => { setStatus(id as StatusFilter); setSelected(new Set()); resetPage(); };
  const sections = useWindowSections({
    label: 'Filter Modul', groups: sectionGroups, activeId: inChrome ? status : null, onSelect: pickSection,
    title: status === 'all' ? undefined : STATUS_LABEL[status],
    statusText: loading ? undefined : `${filtered.length} dari ${modules.length} modul${selectedRows.length > 0 ? ` · ${selectedRows.length} dipilih` : ''}`,
  });

  // Kolom daftar Finder/Explorer. Modul (ikon + nama, id) dan aksi tidak pernah disembunyikan; urutan dan status hilang bertahap di jendela sempit.
  // Kolom pilih hanya ada bila boleh hapus; naik/turun memakai move() milik tab dan terkunci seperti Klasik.
  const reorderTip = 'Kosongkan pencarian & filter halaman untuk mengubah urutan';
  const allModuleColumns: FinderColumn<ModuleDoc>[] = [
    { key: 'sel', srLabel: 'Pilih', width: '24px', cell: m => (
      <Tooltip label={selected.has(m.id) ? 'Batalkan pilihan' : 'Pilih'}>
        <span><Checkbox label={`Pilih modul ${m.name}`} checked={selected.has(m.id)} onChange={() => toggleSelect(m.id)} /></span>
      </Tooltip>
    ) },
    { key: 'no', header: 'Urut', width: '32px', hideBelow: 'lg', cell: m => (
      <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>{m.order + 1}</span>
    ) },
    { key: 'modul', header: 'Modul', width: 'minmax(150px, 1fr)', cell: m => {
      const Icon = resolveIcon(m.icon);
      return (
        <span className="flex items-center gap-2 min-w-0" style={{ opacity: m.isActive ? 1 : 0.55 }}>
          <span className="w-6 h-6 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }}>
            <Icon size={13} />
          </span>
          <span className="block min-w-0">
            <span className="block font-semibold truncate" title={m.name}>{m.name}</span>
            <span className="block text-[11px] truncate" title={m.id} style={{ color: 'var(--text-muted)' }}>{m.id}</span>
          </span>
        </span>
      );
    } },
    { key: 'status', header: 'Status', width: '76px', hideBelow: 'lg', cell: m => m.isActive ? <span className="badge badge-green">Aktif</span> : <span className="badge badge-gray">Nonaktif</span> },
    { key: 'actions', srLabel: 'Aksi', width: '112px', cell: m => (
      <div className="flex items-center gap-0.5 justify-end">
        <Tooltip label={reorderLocked ? reorderTip : 'Naikkan'}>
          <button aria-label={reorderLocked ? reorderTip : `Naikkan modul ${m.name}`} onClick={() => move(m, -1)} disabled={reorderLocked || reordering || modules.findIndex(x => x.id === m.id) === 0} className="btn-ghost p-1.5 disabled:opacity-20">
            <ChevronUp size={13} />
          </button>
        </Tooltip>
        <Tooltip label={reorderLocked ? reorderTip : 'Turunkan'}>
          <button aria-label={reorderLocked ? reorderTip : `Turunkan modul ${m.name}`} onClick={() => move(m, 1)} disabled={reorderLocked || reordering || modules.findIndex(x => x.id === m.id) === modules.length - 1} className="btn-ghost p-1.5 disabled:opacity-20">
            <ChevronDown size={13} />
          </button>
        </Tooltip>
        {can('edit') && (
          <Tooltip label="Edit">
            <button aria-label={`Edit modul ${m.name}`} onClick={() => openEdit(m)} className="btn-ghost p-1.5" style={{ color: 'var(--accent)' }}>
              <Pencil size={13} />
            </button>
          </Tooltip>
        )}
        {can('delete') && (
          <Tooltip label="Hapus">
            <button aria-label={`Hapus modul ${m.name}`} onClick={() => del(m)} disabled={deletingId === m.id} className="btn-ghost p-1.5 disabled:opacity-30" style={{ color: 'var(--danger)' }}>
              {deletingId === m.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
            </button>
          </Tooltip>
        )}
      </div>
    ) },
  ];
  const moduleColumns = allModuleColumns.filter(c => c.key !== 'sel' || can('delete'));

  if (loading) return <PageLoader />;

  return (
    <div className="p-4 lg:p-6 space-y-5">

      {/* Header: search + actions in one row */}
      <div className="flex flex-row items-center gap-2 sm:gap-3">
        {modules.length > 0 && (
          <div className="relative flex-1 min-w-0">
            <Search size={14} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
            <input
              value={search}
              onChange={e => { setSearch(e.target.value); setSelected(new Set()); resetPage(); }}
              className="input text-sm w-full"
              style={{ paddingLeft: 38, height: HEADER_BTN_H }}
              placeholder="Cari nama atau ID modul…"
            />
          </div>
        )}
        <div className="flex items-center gap-2 sm:justify-end flex-shrink-0">
          {modules.length > 0 && (
            <Tooltip label="Export Excel">
              <button onClick={() => exportExcel(filtered, 'sesuai filter')} disabled={exporting} aria-label="Export Excel"
                className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                {exporting ? <Loader2 size={14} className="animate-spin" /> : <ExcelIcon size={14} />}
              </button>
            </Tooltip>
          )}
          {modules.length > 0 && (
            <Tooltip label="Export PDF">
              <button onClick={() => exportPdf(filtered, 'sesuai filter')} disabled={exportingPdf} aria-label="Export PDF"
                className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                {exportingPdf ? <Loader2 size={14} className="animate-spin" /> : <PdfIcon size={14} />}
              </button>
            </Tooltip>
          )}
          {modules.length > 0 && <ViewToggle mode={view} onChange={setView} height={HEADER_BTN_H} />}
          {can('create') && (
            <button aria-label="Tambah Modul" onClick={openNew} className="btn-primary text-xs flex-shrink-0" style={{ height: HEADER_BTN_H }}>
              <Plus size={13} /> <span className="hidden sm:inline">Tambah Modul</span>
            </button>
          )}
        </div>
      </div>

      {modules.length > 0 && (
        <SectionFilterControls inChrome={inChrome} inSidebar={sections.inSidebar} groups={sectionGroups} activeId={status} onSelect={pickSection}
          selectLabel="Filter status modul" activeLabel={STATUS_LABEL[status]} />
      )}

      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
        Urutan menentukan posisi grup di sidebar.
        {reorderLocked && ' Kosongkan pencarian & filter status, lalu tampilkan "Semua" pada ukuran halaman untuk mengubah urutan.'}
      </p>

      {modules.length === 0 ? (
        <EmptyAddCard label="Tambah Modul" onClick={can('create') ? openNew : undefined} />
      ) : (
        <>
          {/* Select-all bar */}
          {can('delete') && paginated.length > 0 && (
            <div className="flex items-center gap-3 px-4 py-2.5 card" style={{ borderColor: 'var(--border-2)', background: 'var(--surface-2)' }}>
              <Checkbox
                label={finder ? 'Pilih semua di halaman ini' : undefined}
                checked={paginated.every(m => selected.has(m.id))}
                indeterminate={paginated.some(m => selected.has(m.id)) && !paginated.every(m => selected.has(m.id))}
                onChange={togglePageAll}
              />
              <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                {selectedRows.length > 0 ? `${selectedRows.length} dipilih` : `${paginated.length} modul di halaman ini`}
              </span>
            </div>
          )}

          {paginated.length === 0 ? (
            <div className="card py-12 text-center">
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Tidak ada modul yang cocok.</p>
            </div>
          ) : finder ? (
            <FinderList label="Daftar modul" style={finder} rows={paginated} rowKey={m => m.id} columns={moduleColumns}
              rowState={m => ({ selected: selected.has(m.id) })} />
          ) : view === 'table' ? (
            <div className="card overflow-hidden" style={{ borderColor: 'var(--border-2)' }}>
              {paginated.map((m, idx) => {
                const Icon = resolveIcon(m.icon);
                const isDeleting = deletingId === m.id;
                const isSelected = selected.has(m.id);
                return (
                  <div key={m.id} style={{ borderTop: idx > 0 ? '1px solid var(--border-2)' : undefined, background: isSelected ? 'rgba(212,105,30,0.05)' : undefined, opacity: m.isActive ? 1 : 0.55, transition: 'background 0.1s' }}>
                    <div className="flex items-center gap-3 px-4 py-3.5">
                      {can('delete') && <Checkbox checked={isSelected} onChange={() => toggleSelect(m.id)} />}
                      <span className="flex-shrink-0 text-center text-[10px] font-bold tabular-nums" style={{ minWidth: 18, color: 'var(--text-muted)' }}>
                        {m.order + 1}
                      </span>
                      <div className="flex flex-col flex-shrink-0">
                        <Tooltip label={reorderLocked ? 'Kosongkan pencarian & filter halaman untuk mengubah urutan' : 'Naikkan'}>
                          <button aria-label={reorderLocked ? 'Kosongkan pencarian & filter halaman untuk mengubah urutan' : 'Naikkan'} onClick={() => move(m, -1)} disabled={reorderLocked || reordering || modules.findIndex(x => x.id === m.id) === 0} className="btn-ghost p-0.5 disabled:opacity-20">
                            <ChevronUp size={13} />
                          </button>
                        </Tooltip>
                        <Tooltip label={reorderLocked ? 'Kosongkan pencarian & filter halaman untuk mengubah urutan' : 'Turunkan'}>
                          <button aria-label={reorderLocked ? 'Kosongkan pencarian & filter halaman untuk mengubah urutan' : 'Turunkan'} onClick={() => move(m, 1)} disabled={reorderLocked || reordering || modules.findIndex(x => x.id === m.id) === modules.length - 1} className="btn-ghost p-0.5 disabled:opacity-20">
                            <ChevronDown size={13} />
                          </button>
                        </Tooltip>
                      </div>
                      <div className="w-10 h-10 rounded-xl flex-shrink-0 flex items-center justify-center" style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }}>
                        <Icon size={16} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold truncate flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                          {m.name}
                          {!m.isActive && <span className="badge badge-gray flex items-center gap-1"><EyeOff size={10} /> Nonaktif</span>}
                        </p>
                        <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>{m.id}</p>
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        {can('edit') && (
                          <Tooltip label="Edit">
                            <button aria-label="Edit" onClick={() => openEdit(m)} className="btn-ghost p-2" style={{ color: 'var(--accent)' }}>
                              <Pencil size={13} />
                            </button>
                          </Tooltip>
                        )}
                        {can('delete') && (
                          <Tooltip label="Hapus">
                            <button onClick={() => del(m)} disabled={isDeleting} className="btn-ghost p-2 disabled:opacity-30" style={{ color: 'var(--danger)' }}>
                              {isDeleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                            </button>
                          </Tooltip>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {paginated.map(m => {
                const Icon = resolveIcon(m.icon);
                const isDeleting = deletingId === m.id;
                const isSelected = selected.has(m.id);
                return (
                  <div key={m.id} className="card overflow-hidden relative" style={{ outline: isSelected ? '2px solid var(--accent)' : undefined, outlineOffset: -2, opacity: m.isActive ? 1 : 0.55 }}>
                    {can('delete') && (
                      <div className="absolute top-3 left-3 z-10 rounded-md p-0.5" style={{ background: 'var(--surface)' }}>
                        <Checkbox checked={isSelected} onChange={() => toggleSelect(m.id)} />
                      </div>
                    )}
                    <span className="absolute top-3 right-3 text-[10px] font-bold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      #{m.order + 1}
                    </span>
                    <div className="pt-8 pb-3 px-4 flex flex-col items-center text-center gap-1">
                      <div className="w-14 h-14 rounded-2xl flex-shrink-0 flex items-center justify-center mb-1" style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }}>
                        <Icon size={20} />
                      </div>
                      <p className="text-sm font-bold truncate max-w-full flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                        {m.name}
                        {!m.isActive && <span className="badge badge-gray flex items-center gap-1"><EyeOff size={10} /> Nonaktif</span>}
                      </p>
                      <p className="text-xs truncate max-w-full" style={{ color: 'var(--text-muted)' }}>{m.id}</p>
                    </div>
                    <div className="flex items-center justify-center gap-1 px-4 py-2" style={{ borderTop: '1px solid var(--border-2)' }}>
                      <Tooltip label={reorderLocked ? 'Kosongkan pencarian & filter halaman untuk mengubah urutan' : 'Naikkan'}>
                        <button aria-label={reorderLocked ? 'Kosongkan pencarian & filter halaman untuk mengubah urutan' : 'Naikkan'} onClick={() => move(m, -1)} disabled={reorderLocked || reordering || modules.findIndex(x => x.id === m.id) === 0} className="btn-ghost p-1.5 disabled:opacity-20">
                          <ChevronUp size={12} />
                        </button>
                      </Tooltip>
                      <Tooltip label={reorderLocked ? 'Kosongkan pencarian & filter halaman untuk mengubah urutan' : 'Turunkan'}>
                        <button aria-label={reorderLocked ? 'Kosongkan pencarian & filter halaman untuk mengubah urutan' : 'Turunkan'} onClick={() => move(m, 1)} disabled={reorderLocked || reordering || modules.findIndex(x => x.id === m.id) === modules.length - 1} className="btn-ghost p-1.5 disabled:opacity-20">
                          <ChevronDown size={12} />
                        </button>
                      </Tooltip>
                      {can('edit') && (
                        <Tooltip label="Edit">
                          <button aria-label="Edit" onClick={() => openEdit(m)} className="btn-ghost p-1.5" style={{ color: 'var(--accent)' }}>
                            <Pencil size={12} />
                          </button>
                        </Tooltip>
                      )}
                      {can('delete') && (
                        <Tooltip label="Hapus">
                          <button onClick={() => del(m)} disabled={isDeleting} className="btn-ghost p-1.5 disabled:opacity-30" style={{ color: 'var(--danger)' }}>
                            {isDeleting ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                          </button>
                        </Tooltip>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Pagination */}
          {filtered.length > 0 && (
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-3 flex-wrap">
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {filtered.length} modul · halaman {safePage} dari {totalPages}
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
      {can('delete') && selectedRows.length > 0 && (
        <BulkBar count={selectedRows.length} onExportExcel={() => exportExcel(selectedRows, 'terpilih')} exporting={exporting}
          onExportPdf={() => exportPdf(selectedRows, 'terpilih')} exportingPdf={exportingPdf}
          onDelete={bulkDelete} deleting={bulkDeleting} canDelete={can('delete')} onClear={() => setSelected(new Set())} />
      )}

      {editing && (
        <Modal onClose={closeEdit} className="modal-sm">
          <div className="modal-accent" />
          <span className="modal-handle" />
          <div className="modal-header">
            <div className="modal-header-left">
              <div className="modal-icon"><Blocks size={17} /></div>
              <div>
                <p className="modal-title">{isNew ? 'Tambah Modul' : 'Edit Modul'}</p>
                <p className="modal-subtitle">{isNew ? 'Buat grup menu baru' : `Edit: ${editing.name}`}</p>
              </div>
            </div>
            <Tooltip label="Tutup"><button onClick={closeEdit} className="modal-close" aria-label="Tutup"><X size={14} /></button></Tooltip>
          </div>
          <div className="modal-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="flex items-center gap-3">
                <IconPicker value={editing.icon} onChange={icon => setEditing({ ...editing, icon })} />
                <Field label="Nama Modul" required className="flex-1">
                  <input value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })}
                    className="input" placeholder="cth: Users" autoFocus />
                </Field>
              </div>
              {isNew && (
                <Field label="ID (opsional, huruf kecil & tanda hubung)">
                  <input value={editing.id} onChange={e => setEditing({ ...editing, id: e.target.value })}
                    className="input" placeholder={slugify(editing.name) || 'otomatis dari nama'} />
                </Field>
              )}
              {!isNew && (
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input type="checkbox" checked={editing.isActive} onChange={e => setEditing({ ...editing, isActive: e.target.checked })} className="w-4 h-4" />
                  <span className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>Tampilkan modul ini di sidebar</span>
                </label>
              )}
              {error && (
                <p style={{ fontSize: 12, fontWeight: 500, padding: '8px 12px', borderRadius: 10, background: 'var(--danger-bg)', color: 'var(--danger)' }}>
                  {error}
                </p>
              )}
            </div>
          </div>
          <div className="modal-footer">
            <button onClick={closeEdit} className="btn-ghost" style={{ flex: 1, justifyContent: 'center', padding: '10px 0' }}>Batal</button>
            <button onClick={save} disabled={saving || !editing.name.trim()}
              className="btn-primary" style={{ flex: 2, justifyContent: 'center', padding: '10px 0' }}>
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              {saving ? 'Menyimpan…' : 'Simpan Modul'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
