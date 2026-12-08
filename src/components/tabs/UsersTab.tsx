'use client';

import BulkBar from '@/components/BulkBar';
import { useContext, useEffect, useState } from 'react';
import EmptyAddCard from '@/components/EmptyAddCard';
import {
  ShieldCheck, Plus, Pencil, Trash2, X, Check, Loader2, Eye, EyeOff, Search,
  ChevronLeft, ChevronRight, Users as UsersIcon,
} from 'lucide-react';
import { ExcelIcon, PdfIcon } from '@/components/FileTypeIcons';
import ExcelJS from 'exceljs';
import { pdf } from '@react-pdf/renderer';
import GenericTablePDF from '@/lib/pdf/GenericTablePDF';
import { useStoreHeader } from '@/lib/pdf/useStoreHeader';
import { useViewMode } from '@/lib/useViewMode';
import ViewToggle from '@/components/ViewToggle';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/Confirm';
import Tooltip from '@/components/Tooltip';
import PageSizeSelect from '@/components/PageSizeSelect';
import SearchableSelect from '@/components/SearchableSelect';
import type { Role, Action } from '@/types/rbac';
import PageLoader from '@/components/PageLoader';
import ImageUploadBox from '@/components/ImageUploadBox';

import { HEADER_BTN_H } from '@/lib/ui-constants';
import Field from '@/components/Field';
import Modal from '@/components/Modal';
import { useOnDataRevision } from '@/lib/data-sync';
import { useFinderList, ListChromeContext } from '@/lib/ListChromeContext';
import FinderList, { type FinderColumn } from '@/components/FinderList';
import { useWindowSections, type SectionGroup } from '@/lib/WindowSectionsContext';
import SectionFilterControls from '@/components/tabs/SectionFilterControls';

interface AppUser {
  username: string; email: string | null; role: string; createdAt?: { seconds: number }; twoFactor?: boolean;
  fullName?: string; signature?: string;
}

interface EditState {
  username: string; email: string; role: string; password: string; fullName: string; signature: string;
}

const EMPTY: EditState = { username: '', email: '', role: '', password: '', fullName: '', signature: '' };

// PNG (transparansi dipertahankan supaya latar tanda tangan tidak putih saat ditumpuk di PDF), sisi terpanjang 800px.
async function compressSignature(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 800 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise(resolve => canvas.toBlob(blob => resolve(new File([blob!], file.name.replace(/\.\w+$/, '.png'), { type: 'image/png' })), 'image/png'));
}

function formatDate(u: AppUser) {
  if (u.createdAt?.seconds) return new Date(u.createdAt.seconds * 1000).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  return '–';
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

interface UsersTabProps { creds: string; currentUsername: string; can: (action: Action) => boolean }

export default function UsersTab({ creds, currentUsername, can }: UsersTabProps) {
  const toast   = useToast();
  const confirm = useConfirm();
  const headers = { 'x-admin-auth': creds };
  const storeHeader = useStoreHeader(creds);

  const inChrome = useContext(ListChromeContext) !== null;
  const [roleFilter, setRoleFilter] = useState('semua');
  const [users,   setUsers]   = useState<AppUser[]>([]);
  const [roles,   setRoles]   = useState<Role[]>([]);
  const [loading, setLoading] = useState(true);
  const [search,      setSearch]      = useState('');
  const [page,        setPage]        = useState(1);
  const [pageSize,    setPageSize]    = useState(10);
  const [view, setView] = useViewMode('users');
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
  const [showPassword, setShowPassword] = useState(false);
  const [signatureUploading, setSignatureUploading] = useState(false);

  const load = async () => {
    setLoading(true);
    const [uRes, rRes] = await Promise.all([
      fetch('/api/users', { headers }),
      fetch('/api/roles', { headers }),
    ]);
    if (uRes.ok) setUsers((await uRes.json() as { users: AppUser[] }).users);
    if (rRes.ok) setRoles((await rRes.json() as { roles: Role[] }).roles);
    setLoading(false);
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Mode jendela: role ditambah/diubah/dihapus di jendela Role -> daftar role untuk dropdown pengguna dimuat ulang (tanpa spinner penuh).
  useOnDataRevision('roles', () => {
    fetch('/api/roles', { headers }).then(async r => { if (r.ok) setRoles((await r.json() as { roles: Role[] }).roles); }).catch(() => {});
  });

  const roleName = (id: string) => roles.find(r => r.id === id)?.name ?? id;
  const isSelf = (username: string) => username.toLowerCase() === currentUsername.toLowerCase();

  const openNew   = () => { setEditing({ ...EMPTY, role: roles.find(r => r.id !== 'super-admin')?.id ?? '' }); setIsNew(true); setError(''); setShowPassword(false); };
  const openEdit  = (u: AppUser) => { setEditing({ username: u.username, email: u.email ?? '', role: u.role, password: '', fullName: u.fullName ?? '', signature: u.signature ?? '' }); setIsNew(false); setError(''); setShowPassword(false); };
  const closeEdit = () => { setEditing(null); setIsNew(false); setError(''); };

  const uploadSignature = async (file?: File) => {
    if (!file || !editing) return;
    setSignatureUploading(true);
    try {
      const form = new FormData();
      form.append('file', await compressSignature(file));
      const r = await fetch('/api/upload', { method: 'POST', headers, body: form });
      if (!r.ok) throw new Error('upload failed');
      const { url } = await r.json() as { url: string };
      setEditing(e => e ? { ...e, signature: url } : e);
    } catch {
      toast.error('Gagal mengunggah tanda tangan.');
    } finally {
      setSignatureUploading(false);
    }
  };

  const save = async () => {
    if (!editing) return;
    if (!editing.username.trim()) { setError('Username wajib diisi.'); return; }
    if (isNew && !editing.password) { setError('Password wajib diisi.'); return; }
    if (!editing.role) { setError('Role wajib dipilih.'); return; }
    setSaving(true); setError('');

    const body: Record<string, unknown> = {
      email: editing.email || undefined,
      role: isSelf(editing.username) ? undefined : editing.role,
      fullName: editing.fullName,
      signature: editing.signature,
    };
    if (editing.password) body.password = editing.password;

    const r = isNew
      ? await fetch('/api/users', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, username: editing.username }) })
      : await fetch(`/api/users/${editing.username}`, { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

    if (r.ok) {
      await load();
      closeEdit();
      toast.success(isNew ? 'Pengguna berhasil ditambahkan.' : 'Pengguna berhasil diperbarui.');
    } else {
      const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
      setError(d.error ?? 'Gagal menyimpan pengguna.');
    }
    setSaving(false);
  };

  const del = async (u: AppUser) => {
    if (!await confirm({ message: `Hapus pengguna "${u.username}"? Tindakan ini tidak bisa dibatalkan.`, danger: true })) return;
    setDeletingId(u.username);
    const r = await fetch(`/api/users/${u.username}`, { method: 'DELETE', headers });
    if (r.ok) {
      await load();
      setSelected(s => { const n = new Set(s); n.delete(u.username); return n; });
      toast.success(`Pengguna "${u.username}" berhasil dihapus.`);
    } else {
      const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
      toast.error(d.error ?? 'Gagal menghapus pengguna.');
    }
    setDeletingId(null);
  };

  // Hanya super admin (dicek server) — untuk akun yang kehilangan HP & kode pemulihan.
  const resetTwoFactor = async (u: AppUser) => {
    if (!await confirm({ message: `Reset autentikasi 2 langkah "${u.username}"? Akun itu bisa masuk hanya dengan password sampai mengaktifkannya lagi.`, danger: true })) return;
    const r = await fetch(`/api/users/${u.username}/2fa`, { method: 'DELETE', headers });
    if (r.ok) { await load(); toast.success(`2FA "${u.username}" direset.`); }
    else {
      const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
      toast.error(d.error ?? 'Gagal mereset 2FA.');
    }
  };

  const bulkDelete = async () => {
    if (selectedRows.length === 0) return;
    if (!await confirm({ message: `Hapus ${selectedRows.length} pengguna yang dipilih? Tindakan ini tidak bisa dibatalkan.`, danger: true })) return;
    setBulkDeleting(true);
    const r = await fetch('/api/users/bulk-delete', {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: selectedRows.map(u => u.username) }),
    });
    if (r.ok) {
      const d = await r.json() as { deleted: number; skippedSelf: number; failed?: number };
      await load();
      setSelected(new Set());
      const extra = [
        d.skippedSelf > 0 ? `${d.skippedSelf} dilewati (akun sendiri/Super Admin)` : '',
        d.failed ? `${d.failed} gagal dihapus` : '',
      ].filter(Boolean).join(', ');
      toast.success(`${d.deleted} pengguna berhasil dihapus.${extra ? ` (${extra})` : ''}`);
    } else {
      toast.error('Gagal menghapus pengguna yang dipilih.');
    }
    setBulkDeleting(false);
  };

  const toggleSelect = (username: string) =>
    setSelected(s => { const n = new Set(s); n.has(username) ? n.delete(username) : n.add(username); return n; });

  const exportExcel = async (rows: AppUser[], label: string) => {
    if (rows.length === 0) { toast.error('Tidak ada pengguna untuk diexport.'); return; }
    setExporting(true);
    try {
      const wb = new ExcelJS.Workbook();
      wb.creator = 'Cemilan Teh Risma Admin';
      wb.created = new Date();
      const ws = wb.addWorksheet('Pengguna');

      const COLS = [
        { header: 'No',        key: 'no',       width: 6  },
        { header: 'Username',  key: 'username', width: 22 },
        { header: 'Email',     key: 'email',    width: 28 },
        { header: 'Role',      key: 'role',     width: 20 },
        { header: 'Terdaftar', key: 'joined',   width: 16 },
      ];
      const colCount = COLS.length;
      ws.columns = COLS.map(c => ({ key: c.key, width: c.width }));

      ws.mergeCells(1, 1, 1, colCount);
      const titleCell = ws.getCell(1, 1);
      titleCell.value = 'LAPORAN PENGGUNA — CEMILAN TEH RISMA';
      titleCell.font = { bold: true, size: 15, color: { argb: 'FFFFFFFF' } };
      titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
      titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC96018' } };
      ws.getRow(1).height = 28;

      ws.mergeCells(2, 1, 2, colCount);
      const subCell = ws.getCell(2, 1);
      const todayLabel = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
      subCell.value = `${rows.length} pengguna (${label}) · Diexport ${todayLabel}`;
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

      rows.forEach((u, i) => {
        const row = ws.addRow({
          no: i + 1, username: u.username, email: u.email || '-', role: roleName(u.role), joined: formatDate(u),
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
        row.getCell('no').alignment = { horizontal: 'center', vertical: 'middle' };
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
      a.download = `pengguna-cemilantehrisma-${today}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast.success(`Berhasil export ${rows.length} pengguna (${label}) ke Excel.`);
    } catch {
      toast.error('Gagal membuat file Excel.');
    } finally {
      setExporting(false);
    }
  };

  const exportPdf = async (rows: AppUser[], label: string) => {
    if (rows.length === 0) { toast.error('Tidak ada pengguna untuk diexport.'); return; }
    setExportingPdf(true);
    try {
      const blob = await pdf(
        <GenericTablePDF
          store={storeHeader}
          data={{
            title: 'DAFTAR PENGGUNA',
            label,
            generatedAt: new Date().toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
            columns: [
              { header: 'No', width: '6%', align: 'center' },
              { header: 'Username', width: '22%', bold: true },
              { header: 'Email', width: '30%' },
              { header: 'Role', width: '22%' },
              { header: 'Terdaftar', width: '20%' },
            ],
            rows: rows.map((u, i) => [i + 1, u.username, u.email || '-', roleName(u.role), formatDate(u)]),
          }}
        />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const today = new Date().toLocaleDateString('en-CA');
      const a = document.createElement('a');
      a.href = url;
      a.download = `pengguna-cemilantehrisma-${today}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast.success(`Berhasil export ${rows.length} pengguna (${label}) ke PDF.`);
    } catch {
      toast.error('Gagal membuat file PDF.');
    } finally {
      setExportingPdf(false);
    }
  };

  const filtered = users.filter(u => (roleFilter === 'semua' || u.role === roleFilter) && (!search
    || u.username.toLowerCase().includes(search.toLowerCase())
    || (u.fullName ?? '').toLowerCase().includes(search.toLowerCase())
    || (u.email ?? '').toLowerCase().includes(search.toLowerCase())
    || roleName(u.role).toLowerCase().includes(search.toLowerCase())));
  // Aksi massal hanya untuk baris yang terlihat (seleksi ∩ terfilter).
  const selectedRows = filtered.filter(u => selected.has(u.username));
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage   = Math.min(page, totalPages);
  const paginated  = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const goPage     = (p: number) => setPage(Math.max(1, Math.min(p, totalPages)));
  const resetPage  = () => setPage(1);

  const selectablePage = paginated.filter(u => !isSelf(u.username));
  const togglePageAll = () => {
    const ids = selectablePage.map(u => u.username);
    const allSelected = ids.length > 0 && ids.every(id => selected.has(id));
    setSelected(s => {
      const n = new Set(s);
      if (allSelected) ids.forEach(id => n.delete(id));
      else             ids.forEach(id => n.add(id));
      return n;
    });
  };

  // Isi menu di sidebar jendela: Peran (role nyata pengguna; nama dari daftar role, id bila role tak ditemukan). Hanya di jendela chrome.
  const roleCount = (id: string) => users.filter(u => u.role === id).length;
  const roleIds = [...new Set([...roles.map(r => r.id), ...users.map(u => u.role)])];
  const activeId = roleFilter === 'semua' ? 'all' : `role:${roleFilter}`;
  const sectionGroups: SectionGroup[] = [
    { id: 'all', items: [{ id: 'all', label: 'Semua pengguna', Icon: UsersIcon, count: loading ? undefined : users.length }] },
    ...(roleIds.length === 0 ? [] : [{ id: 'role', label: 'Peran', items: roleIds.map(id => ({ id: `role:${id}`, label: roleName(id), Icon: ShieldCheck, count: loading ? undefined : roleCount(id) })) }]),
  ];
  const activeLabel = roleFilter === 'semua' ? 'Semua pengguna' : roleName(roleFilter);
  const pickSection = (id: string) => { setSelected(new Set()); resetPage(); setRoleFilter(id.startsWith('role:') ? id.slice(5) : 'semua'); };
  const sections = useWindowSections({
    label: 'Filter Pengguna', groups: sectionGroups, activeId: inChrome ? activeId : null, onSelect: pickSection,
    title: roleFilter === 'semua' ? undefined : activeLabel,
    statusText: loading ? undefined : `${filtered.length} dari ${users.length} pengguna${selectedRows.length > 0 ? ` · ${selectedRows.length} dipilih` : ''}`,
  });

  // Kolom daftar Finder/Explorer. Identitas (nama, @username, email, badge 2FA/TTD/Anda) ada di sel utama sehingga tetap terlihat di lebar sempit;
  // peran tidak disembunyikan. Hanya 'No' dan 'Terdaftar' yang hilang di bawah 760px (tidak kritis).
  const userColumns: FinderColumn<AppUser>[] = [
    { key: 'sel', srLabel: 'Pilih', width: '24px', cell: u => can('delete') ? (
      <Checkbox label={`Pilih ${u.username}`} checked={selected.has(u.username)} disabled={isSelf(u.username)} onChange={() => toggleSelect(u.username)} />
    ) : null },
    { key: 'no', header: 'No', width: '28px', hideBelow: 'lg', cell: (_u, i) => <span className="tabular-nums font-bold" style={{ color: 'var(--text-muted)' }}>{(safePage - 1) * (Number.isFinite(pageSize) ? pageSize : 0) + i + 1}</span> },
    { key: 'user', header: 'Pengguna', width: 'minmax(150px, 1.6fr)', cell: u => (
      <span className="flex items-center gap-2 min-w-0">
        <span className="w-7 h-7 rounded-lg flex-shrink-0 flex items-center justify-center font-bold text-[10px]" style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }}>
          {u.username.slice(0, 2).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 min-w-0">
            <span className="font-semibold truncate" title={u.fullName || u.username}>{u.fullName || u.username}</span>
            {isSelf(u.username) && <span className="badge badge-gray flex-shrink-0">Anda</span>}
            {u.twoFactor && <span className="badge badge-green flex-shrink-0">2FA</span>}
            {u.signature && <span className="badge badge-blue flex-shrink-0">TTD</span>}
          </span>
          <span className="block text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
            {[u.fullName ? `@${u.username}` : null, u.email].filter(Boolean).join(' · ') || '–'}
          </span>
        </span>
      </span>
    ) },
    { key: 'role', header: 'Peran', width: '112px', cell: u => <span className="badge badge-amber text-[10px] max-w-full truncate" title={roleName(u.role)}>{roleName(u.role)}</span> },
    { key: 'joined', header: 'Terdaftar', width: '104px', hideBelow: 'lg', cell: u => <span style={{ color: 'var(--text-muted)' }}>{formatDate(u)}</span> },
    { key: 'actions', srLabel: 'Aksi', width: '104px', cell: u => {
      const self = isSelf(u.username);
      const isDeleting = deletingId === u.username;
      return (
        <div className="flex items-center gap-0.5 justify-end">
          {can('edit') && u.twoFactor && !self && (
            <Tooltip label="Reset 2FA">
              <button aria-label="Reset 2FA" onClick={() => resetTwoFactor(u)} className="btn-ghost p-1.5" style={{ color: 'var(--text-muted)' }}>
                <ShieldCheck size={13} />
              </button>
            </Tooltip>
          )}
          {can('edit') && (
            <Tooltip label="Edit">
              <button aria-label="Edit" onClick={() => openEdit(u)} className="btn-ghost p-1.5" style={{ color: 'var(--accent)' }}>
                <Pencil size={13} />
              </button>
            </Tooltip>
          )}
          {can('delete') && (
            <Tooltip label={self ? 'Tidak dapat menghapus akun sendiri' : 'Hapus'}>
              <button aria-label={`Hapus ${u.username}`} onClick={() => del(u)} disabled={isDeleting || self} className="btn-ghost p-1.5 disabled:opacity-30" style={{ color: 'var(--danger)' }}>
                {isDeleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
              </button>
            </Tooltip>
          )}
        </div>
      );
    } },
  ];

  if (loading) return <PageLoader />;

  return (
    <div className="p-4 lg:p-6 space-y-5">

      {/* Header: search + actions in one row */}
      <div className="flex flex-row items-center gap-2 sm:gap-3">
        {users.length > 0 && (
          <div className="relative flex-1 min-w-0">
            <Search size={14} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
            <input
              value={search}
              onChange={e => { setSearch(e.target.value); setSelected(new Set()); resetPage(); }}
              className="input text-sm w-full"
              style={{ paddingLeft: 38, height: HEADER_BTN_H }}
              placeholder="Cari nama, username, email, atau role…"
            />
          </div>
        )}
        <div className="flex items-center gap-2 sm:justify-end flex-shrink-0">
          {users.length > 0 && (
            <Tooltip label="Export Excel">
              <button onClick={() => exportExcel(filtered, 'sesuai filter')} disabled={exporting} aria-label="Export Excel"
                className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                {exporting ? <Loader2 size={14} className="animate-spin" /> : <ExcelIcon size={14} />}
              </button>
            </Tooltip>
          )}
          {users.length > 0 && (
            <Tooltip label="Export PDF">
              <button onClick={() => exportPdf(filtered, 'sesuai filter')} disabled={exportingPdf} aria-label="Export PDF"
                className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                {exportingPdf ? <Loader2 size={14} className="animate-spin" /> : <PdfIcon size={14} />}
              </button>
            </Tooltip>
          )}
          {users.length > 0 && <ViewToggle mode={view} onChange={setView} height={HEADER_BTN_H} />}
          {can('create') && (
            <button aria-label="Tambah Pengguna" onClick={openNew} className="btn-primary text-xs flex-shrink-0" style={{ height: HEADER_BTN_H }}>
              <Plus size={13} /> <span className="hidden sm:inline">Tambah Pengguna</span>
            </button>
          )}
        </div>
      </div>

      {users.length === 0 ? (
        <EmptyAddCard label="Tambah Pengguna" onClick={can('create') ? openNew : undefined} />
      ) : (
        <>
          <SectionFilterControls inChrome={inChrome} inSidebar={sections.inSidebar} groups={sectionGroups} activeId={activeId} onSelect={pickSection}
            selectLabel="Filter peran" activeLabel={activeLabel} />
          {/* Select-all bar */}
          {can('delete') && paginated.length > 0 && (
            <div className="flex items-center gap-3 px-4 py-2.5 card" style={{ borderColor: 'var(--border-2)', background: 'var(--surface-2)' }}>
              <Checkbox
                label={finder ? 'Pilih semua di halaman ini' : undefined}
                checked={selectablePage.length > 0 && selectablePage.every(u => selected.has(u.username))}
                indeterminate={selectablePage.some(u => selected.has(u.username)) && !selectablePage.every(u => selected.has(u.username))}
                disabled={selectablePage.length === 0}
                onChange={togglePageAll}
              />
              <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                {selectedRows.length > 0 ? `${selectedRows.length} dipilih` : `${paginated.length} pengguna di halaman ini`}
              </span>
            </div>
          )}

          {paginated.length === 0 ? (
            <div className="card py-12 text-center">
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Tidak ada pengguna yang cocok.</p>
            </div>
          ) : finder ? (
            <FinderList label="Daftar pengguna" style={finder} rows={paginated} rowKey={u => u.username} columns={userColumns}
              rowState={u => ({ selected: selected.has(u.username) })} />
          ) : view === 'table' ? (
            <div className="card overflow-hidden" style={{ borderColor: 'var(--border-2)' }}>
              {paginated.map((u, idx) => {
                const isDeleting = deletingId === u.username;
                const self       = isSelf(u.username);
                const isSelected = selected.has(u.username);
                const rowNum     = (safePage - 1) * (Number.isFinite(pageSize) ? pageSize : 0) + idx + 1;
                return (
                  <div key={u.username} style={{ borderTop: idx > 0 ? '1px solid var(--border-2)' : undefined, background: isSelected ? 'rgba(212,105,30,0.05)' : undefined, transition: 'background 0.1s' }}>
                    <div className="flex items-center gap-3 px-4 py-3.5">
                      {can('delete') && (
                        <Tooltip label={self ? 'Tidak dapat memilih akun sendiri' : (isSelected ? 'Batalkan pilihan' : 'Pilih')}>
                          <span><Checkbox checked={isSelected} disabled={self} onChange={() => toggleSelect(u.username)} /></span>
                        </Tooltip>
                      )}
                      <span className="text-[11px] font-bold tabular-nums flex-shrink-0 w-5 text-center" style={{ color: 'var(--text-muted)' }}>
                        {rowNum}
                      </span>
                      <div className="w-10 h-10 rounded-xl flex-shrink-0 flex items-center justify-center font-bold text-xs" style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }}>
                        {u.username.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold truncate flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                          {u.fullName || u.username}
                          {self && <span className="badge badge-gray">Anda</span>}
                          {u.twoFactor && <span className="badge badge-green">2FA</span>}
                          {u.signature && <span className="badge badge-blue">TTD</span>}
                        </p>
                        <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                          {[u.fullName ? `@${u.username}` : null, u.email, `Terdaftar ${formatDate(u)}`].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <span className="badge badge-amber flex-shrink-0">{roleName(u.role)}</span>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        {can('edit') && u.twoFactor && !self && (
                          <Tooltip label="Reset 2FA">
                            <button aria-label="Reset 2FA" onClick={() => resetTwoFactor(u)} className="btn-ghost p-2" style={{ color: 'var(--text-muted)' }}>
                              <ShieldCheck size={13} />
                            </button>
                          </Tooltip>
                        )}
                        {can('edit') && (
                          <Tooltip label="Edit">
                            <button aria-label="Edit" onClick={() => openEdit(u)} className="btn-ghost p-2" style={{ color: 'var(--accent)' }}>
                              <Pencil size={13} />
                            </button>
                          </Tooltip>
                        )}
                        {can('delete') && (
                          <Tooltip label={self ? 'Tidak dapat menghapus akun sendiri' : 'Hapus'}>
                            <button onClick={() => del(u)} disabled={isDeleting || self} className="btn-ghost p-2 disabled:opacity-30" style={{ color: 'var(--danger)' }}>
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
              {paginated.map(u => {
                const isDeleting = deletingId === u.username;
                const self       = isSelf(u.username);
                const isSelected = selected.has(u.username);
                return (
                  <div key={u.username} className="card overflow-hidden relative" style={{ outline: isSelected ? '2px solid var(--accent)' : undefined, outlineOffset: -2 }}>
                    {can('delete') && (
                      <div className="absolute top-3 left-3 z-10 rounded-md p-0.5" style={{ background: 'var(--surface)' }}>
                        <Checkbox checked={isSelected} disabled={self} onChange={() => toggleSelect(u.username)} />
                      </div>
                    )}
                    <div className="pt-8 pb-3 px-4 flex flex-col items-center text-center gap-1">
                      <div className="w-14 h-14 rounded-2xl flex-shrink-0 flex items-center justify-center font-bold text-base mb-1" style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }}>
                        {u.username.slice(0, 2).toUpperCase()}
                      </div>
                      <p className="text-sm font-bold truncate max-w-full flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                        {u.fullName || u.username}
                        {self && <span className="badge badge-gray">Anda</span>}
                        {u.twoFactor && <span className="badge badge-green">2FA</span>}
                      </p>
                      {u.fullName && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>@{u.username}</p>}
                      <span className="badge badge-amber">{roleName(u.role)}</span>
                      <p className="text-xs truncate max-w-full" style={{ color: 'var(--text-muted)' }}>
                        {u.email || `Terdaftar ${formatDate(u)}`}
                      </p>
                    </div>
                    <div className="flex items-center justify-center gap-1 px-4 py-2" style={{ borderTop: '1px solid var(--border-2)' }}>
                      {can('edit') && u.twoFactor && !self && (
                        <Tooltip label="Reset 2FA">
                          <button aria-label="Reset 2FA" onClick={() => resetTwoFactor(u)} className="btn-ghost p-1.5" style={{ color: 'var(--text-muted)' }}>
                            <ShieldCheck size={12} />
                          </button>
                        </Tooltip>
                      )}
                      {can('edit') && (
                        <Tooltip label="Edit">
                          <button aria-label="Edit" onClick={() => openEdit(u)} className="btn-ghost p-1.5" style={{ color: 'var(--accent)' }}>
                            <Pencil size={12} />
                          </button>
                        </Tooltip>
                      )}
                      {can('delete') && (
                        <Tooltip label={self ? 'Tidak dapat menghapus akun sendiri' : 'Hapus'}>
                          <button onClick={() => del(u)} disabled={isDeleting || self} className="btn-ghost p-1.5 disabled:opacity-30" style={{ color: 'var(--danger)' }}>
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
                  {filtered.length} pengguna · halaman {safePage} dari {totalPages}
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
              <div className="modal-icon"><ShieldCheck size={17} /></div>
              <div>
                <p className="modal-title">{isNew ? 'Tambah Pengguna' : 'Edit Pengguna'}</p>
                <p className="modal-subtitle">{isNew ? 'Buat akun admin baru' : `Edit: ${editing.username}`}</p>
              </div>
            </div>
            <Tooltip label="Tutup"><button onClick={closeEdit} className="modal-close" aria-label="Tutup"><X size={14} /></button></Tooltip>
          </div>
          <div className="modal-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <Field label="Username" required>
                <input value={editing.username} disabled={!isNew}
                  onChange={e => setEditing({ ...editing, username: e.target.value })}
                  className="input" placeholder="cth: budi" autoFocus={isNew} />
              </Field>
              <Field label="Nama Lengkap">
                <input value={editing.fullName} onChange={e => setEditing({ ...editing, fullName: e.target.value })}
                  className="input" placeholder="cth: Budi Santoso" maxLength={100} />
                <p className="text-[11px] mt-1.5" style={{ color: 'var(--text-muted)' }}>Nama ini yang tampil di dokumen PDF (PO, GR, DO) sebagai pembuat/penyetuju. Kosong = pakai username.</p>
              </Field>
              <div>
                <label className="field-label">Tanda Tangan</label>
                <div className="flex items-start gap-3">
                  <ImageUploadBox
                    src={editing.signature || undefined}
                    alt="Tanda tangan"
                    uploading={signatureUploading}
                    onSelect={f => uploadSignature(f)}
                    onRemove={() => setEditing({ ...editing, signature: '' })}
                    fit="contain"
                    size={80}
                    emptyText="Upload"
                    crop
                    cropTitle="Edit Tanda Tangan"
                  />
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Tampil di atas nama pada kolom tanda tangan dokumen. Pakai foto/scan tanda tangan berlatar putih polos atau PNG transparan.</p>
                </div>
              </div>
              <Field label="Email (opsional)">
                <input value={editing.email} onChange={e => setEditing({ ...editing, email: e.target.value })}
                  className="input" placeholder="cth: budi@email.com" />
              </Field>
              <Field label="Role" required>
                <SearchableSelect
                  value={editing.role}
                  disabled={isSelf(editing.username)}
                  onChange={role => setEditing({ ...editing, role })}
                  options={roles.map(r => ({ value: r.id, label: r.name }))}
                  placeholder="— Pilih role —"
                  searchPlaceholder="Cari role…"
                />
                {isSelf(editing.username) && (
                  <p className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }}>Anda tidak dapat mengubah role Anda sendiri.</p>
                )}
              </Field>
              <div>
                <label className="field-label">{isNew ? 'Password' : 'Password baru (opsional)'} {isNew && <span style={{ color: 'var(--danger)' }}>*</span>}</label>
                <div className="relative">
                  <input type={showPassword ? 'text' : 'password'} value={editing.password}
                    onChange={e => setEditing({ ...editing, password: e.target.value })}
                    className="input" style={{ paddingRight: 40 }}
                    placeholder={isNew ? 'Password akun' : 'Kosongkan jika tidak diubah'} />
                  <button type="button" onClick={() => setShowPassword(s => !s)} tabIndex={-1}
                    style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', display: 'flex' }}>
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
              {error && (
                <p style={{ fontSize: 12, fontWeight: 500, padding: '8px 12px', borderRadius: 10, background: 'var(--danger-bg)', color: 'var(--danger)' }}>
                  {error}
                </p>
              )}
            </div>
          </div>
          <div className="modal-footer">
            <button onClick={closeEdit} className="btn-ghost" style={{ flex: 1, justifyContent: 'center', padding: '10px 0' }}>Batal</button>
            <button onClick={save} disabled={saving}
              className="btn-primary" style={{ flex: 2, justifyContent: 'center', padding: '10px 0' }}>
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              {saving ? 'Menyimpan…' : 'Simpan Pengguna'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
