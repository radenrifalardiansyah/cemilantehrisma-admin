'use client';

import BulkBar from '@/components/BulkBar';
import { useState, useEffect, useRef, useContext } from 'react';
import {
  Truck, Plus, Pencil, Trash2, X, Check, Loader2, Search,
  ChevronLeft, ChevronRight,
  Upload, LayoutGrid, HandCoins, CircleCheck,
} from 'lucide-react';
import { ExcelIcon, PdfIcon } from '@/components/FileTypeIcons';
import ExcelJS from 'exceljs';
import { cellText } from '@/lib/excel-cell';
import { pdf } from '@react-pdf/renderer';
import GenericTablePDF from '@/lib/pdf/GenericTablePDF';
import { useStoreHeader } from '@/lib/pdf/useStoreHeader';
import { useViewMode } from '@/lib/useViewMode';
import ViewToggle from '@/components/ViewToggle';
import FinderList, { type FinderColumn } from '@/components/FinderList';
import { useFinderList, ListChromeContext } from '@/lib/ListChromeContext';
import { useWindowSections, type SectionGroup } from '@/lib/WindowSectionsContext';
import SectionFilterControls from '@/components/tabs/SectionFilterControls';
import type { SupplierPayable } from '@/lib/payables-core';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/Confirm';
import Tooltip from '@/components/Tooltip';
import PageSizeSelect from '@/components/PageSizeSelect';
import PageLoader from '@/components/PageLoader';
import EmptyAddCard from '@/components/EmptyAddCard';

const API = '';
import { HEADER_BTN_H } from '@/lib/ui-constants';
import Field from '@/components/Field';
import Modal from '@/components/Modal';
import { useBumpData, useOnDataRevision } from '@/lib/data-sync';

const TEMPLATE_COLS = [
  { header: 'Nama*',     key: 'name',    width: 24 },
  { header: 'PIC',       key: 'pic',     width: 22 },
  { header: 'Telepon',   key: 'phone',   width: 20 },
  { header: 'Alamat',    key: 'address', width: 32 },
  { header: 'Catatan',   key: 'note',    width: 28 },
] as const;

type TemplateKey = typeof TEMPLATE_COLS[number]['key'];

function detectColumn(header: string): TemplateKey | null {
  const h = header.toLowerCase();
  if (h.includes('nama')) return 'name';
  if (h === 'pic' || h.includes('narahubung') || h.includes('penanggung')) return 'pic';
  if (h.includes('telp') || h.includes('hp') || h.includes('whatsapp') || h.includes('phone')) return 'phone';
  if (h.includes('alamat') || h.includes('address')) return 'address';
  if (h.includes('catatan') || h.includes('note')) return 'note';
  return null;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (name.trim().slice(0, 2) || '?').toUpperCase();
}

function Checkbox({ checked, indeterminate, onChange }: {
  checked: boolean; indeterminate?: boolean; onChange: () => void;
}) {
  return (
    <button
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

interface Supplier {
  id: string; code?: string; name: string; pic: string; phone: string; address: string; note: string;
  createdAt?: { seconds: number };
}

const EMPTY_SUPPLIER: Omit<Supplier, 'id'> = { name: '', pic: '', phone: '', address: '', note: '' };

function formatDate(s: Supplier) {
  if (s.createdAt?.seconds)
    return new Date(s.createdAt.seconds * 1000).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  return '–';
}

// Filter sidebar jendela (hanya di jendela Finder/Explorer): 'all' | 'debt:ada' | 'debt:lunas'.
// "Punya hutang" = ada pembelian bahan baku belum lunas dengan sisa > toleransi (GET /api/material-purchases/payables,
// sumber yang sama dengan panel Hutang Supplier). Pembelian tanpa supplierId dicocokkan lewat nama supplier (tanpa beda huruf).
const SECTION_LABEL: Record<string, string> = { all: 'Semua supplier', 'debt:ada': 'Punya hutang', 'debt:lunas': 'Lunas / tanpa hutang' };

export default function SuppliersTab({ creds }: { creds: string }) {
  const toast   = useToast();
  const confirm = useConfirm();
  const headers = { 'x-admin-auth': creds };
  const bumpData = useBumpData();
  const storeHeader = useStoreHeader(creds);

  const [suppliers,   setSuppliers]   = useState<Supplier[]>([]);
  const [loading,     setLoading]     = useState(true);
  const [expandedId,  setExpandedId]  = useState<string | null>(null);
  const [search,      setSearch]      = useState('');
  const [page,        setPage]        = useState(1);
  const [pageSize,    setPageSize]    = useState(10);
  const [view, setView] = useViewMode('suppliers');
  const finder = useFinderList(view);
  const inChrome = useContext(ListChromeContext) !== null;
  const [sectionId, setSectionId] = useState('all');
  // Rekap hutang per supplier; null = belum termuat atau gagal dimuat (grup hutang disembunyikan, tanpa angka).
  const [debt, setDebt] = useState<SupplierPayable[] | null>(null);
  const [selected,    setSelected]    = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const [editing,    setEditing]    = useState<(Omit<Supplier, 'id'> & { id: string }) | null>(null);
  const [isNew,      setIsNew]      = useState(false);
  const [saving,     setSaving]     = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error,      setError]      = useState('');
  const [importing,  setImporting]  = useState(false);
  const importFileRef = useRef<HTMLInputElement>(null);
  const [exporting,  setExporting]  = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const load = async () => {
    setLoading(true);
    const r = await fetch(`${API}/api/suppliers`, { headers });
    if (r.ok) { const { suppliers: s } = await r.json() as { suppliers: Supplier[] }; setSuppliers(s); }
    setLoading(false);
  };
  // Hutang dimuat senyap (tanpa spinner penuh); gagal (mis. tanpa izin Bahan Baku) = grup hutang disembunyikan.
  // Hanya di jendela chrome (satu-satunya tempat filter hutang dipakai): Klasik/mobile tidak memuat endpoint ini sama sekali (hemat kuota).
  const loadDebt = async () => {
    if (!inChrome) return;
    try {
      const r = await fetch(`${API}/api/material-purchases/payables`, { headers });
      if (!r.ok) { setDebt(null); setSectionId(s => (s.startsWith('debt:') ? 'all' : s)); return; }
      const d = await r.json() as { suppliers?: SupplierPayable[] };
      setDebt(Array.isArray(d.suppliers) ? d.suppliers : null);
    } catch { setDebt(null); setSectionId(s => (s.startsWith('debt:') ? 'all' : s)); }
  };
  useEffect(() => { load(); void loadDebt(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useOnDataRevision('procurement', () => { void load(); void loadDebt(); }, 'suppliers-tab');

  // ── Excel template + import ────────────────────────────────────────
  const downloadTemplate = async () => {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Cemilan Teh Risma Admin';
    wb.created = new Date();
    const ws = wb.addWorksheet('Template Supplier');
    const colCount = TEMPLATE_COLS.length;
    ws.columns = TEMPLATE_COLS.map(c => ({ key: c.key, width: c.width }));

    ws.mergeCells(1, 1, 1, colCount);
    const titleCell = ws.getCell(1, 1);
    titleCell.value = 'TEMPLATE IMPORT DATA SUPPLIER — CEMILAN TEH RISMA';
    titleCell.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC96018' } };
    ws.getRow(1).height = 26;

    ws.mergeCells(2, 1, 2, colCount);
    const noteCell = ws.getCell(2, 1);
    noteCell.value =
      'PETUNJUK: Kolom bertanda (*) wajib diisi. Jangan mengubah judul kolom di baris 3. '
      + 'Mulai isi data supplier dari baris 4 ke bawah, satu supplier per baris. Kolom Telepon diformat teks — simpan sebagai angka biasa, contoh: 081234567890.';
    noteCell.font = { italic: true, size: 10, color: { argb: 'FF6B7280' } };
    noteCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    noteCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF2E9' } };
    ws.getRow(2).height = 34;

    const HEADER_ROW_NUM = 3;
    const headerRow = ws.getRow(HEADER_ROW_NUM);
    TEMPLATE_COLS.forEach((c, i) => { headerRow.getCell(i + 1).value = c.header; });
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
    ws.getColumn('phone').numFmt = '@';

    const exampleRow = ws.addRow({
      name: 'UD Sumber Tani', pic: 'Pak Budi', phone: '081234567890',
      address: 'Jl. Pasar Induk No. 12', note: 'Contoh — timpa dengan data supplier Anda',
    });
    exampleRow.eachCell(cell => { cell.font = { italic: true, color: { argb: 'FF9CA3AF' } }; });

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'template-supplier.xlsx';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const importFromExcel = async (file: File) => {
    setImporting(true);
    try {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await file.arrayBuffer());
      const ws = wb.worksheets[0];
      if (!ws) { toast.error('File Excel tidak valid.'); return; }

      let headerRowNum = -1;
      let colField = new Map<number, TemplateKey>();
      for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
        const map = new Map<number, TemplateKey>();
        ws.getRow(r).eachCell((cell, colNumber) => {
          const field = detectColumn(cell.value?.toString() ?? '');
          if (field) map.set(colNumber, field);
        });
        const fields = new Set(map.values());
        if (fields.has('name')) { headerRowNum = r; colField = map; break; }
      }
      if (headerRowNum === -1) {
        toast.error('Kolom "Nama" tidak ditemukan. Gunakan template yang disediakan.');
        return;
      }

      const rows: Omit<Supplier, 'id'>[] = [];
      ws.eachRow((row, rowNumber) => {
        if (rowNumber <= headerRowNum) return;
        const raw = Object.fromEntries(TEMPLATE_COLS.map(c => [c.key, ''])) as Record<TemplateKey, string>;
        row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
          const field = colField.get(colNumber);
          if (!field) return;
          raw[field] = cellText(cell.value);
        });
        if (raw.name.trim()) rows.push({ ...EMPTY_SUPPLIER, ...raw });
      });

      if (rows.length === 0) {
        toast.error('Tidak ada data supplier valid pada file tersebut.');
        return;
      }

      const r = await fetch(`${API}/api/suppliers/bulk-import`, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ suppliers: rows }),
      });
      if (r.ok) {
        const d = await r.json() as { created: number; skippedInvalid: number; skippedDuplicate: number };
        await load(); bumpData('procurement', 'suppliers-tab');
        const extra = [
          d.skippedDuplicate > 0 ? `${d.skippedDuplicate} telepon duplikat dilewati` : '',
          d.skippedInvalid   > 0 ? `${d.skippedInvalid} baris tidak lengkap dilewati` : '',
        ].filter(Boolean).join(', ');
        toast.success(`${d.created} supplier berhasil diimpor.${extra ? ` (${extra})` : ''}`);
      } else {
        const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
        toast.error(d.error ?? 'Gagal mengimpor data supplier.');
      }
    } catch {
      toast.error('Gagal membaca file Excel. Pastikan format sesuai template.');
    } finally {
      setImporting(false);
    }
  };

  const exportExcel = async (rows: Supplier[], label: string) => {
    if (rows.length === 0) { toast.error('Tidak ada supplier untuk diexport.'); return; }
    setExporting(true);
    try {
      const wb = new ExcelJS.Workbook();
      wb.creator = 'Cemilan Teh Risma Admin';
      wb.created = new Date();
      const ws = wb.addWorksheet('Supplier');

      const COLS = [
        { header: 'No',        key: 'no',      width: 6  },
        { header: 'Kode',      key: 'code',    width: 12 },
        { header: 'Nama',      key: 'name',    width: 24 },
        { header: 'PIC',       key: 'pic',     width: 18 },
        { header: 'Telepon',   key: 'phone',   width: 18 },
        { header: 'Alamat',    key: 'address', width: 32 },
        { header: 'Catatan',   key: 'note',    width: 28 },
        { header: 'Terdaftar', key: 'joined',  width: 16 },
      ];
      const colCount = COLS.length;
      ws.columns = COLS.map(c => ({ key: c.key, width: c.width }));

      ws.mergeCells(1, 1, 1, colCount);
      const titleCell = ws.getCell(1, 1);
      titleCell.value = 'LAPORAN SUPPLIER — CEMILAN TEH RISMA';
      titleCell.font = { bold: true, size: 15, color: { argb: 'FFFFFFFF' } };
      titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
      titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC96018' } };
      ws.getRow(1).height = 28;

      ws.mergeCells(2, 1, 2, colCount);
      const subCell = ws.getCell(2, 1);
      const todayLabel = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
      subCell.value = `${rows.length} supplier (${label}) · Diexport ${todayLabel}`;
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

      rows.forEach((s, i) => {
        const row = ws.addRow({
          no: i + 1, code: s.code || '-', name: s.name, pic: s.pic || '-', phone: s.phone || '-', address: s.address || '-',
          note: s.note || '-', joined: formatDate(s),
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
        row.getCell('no').alignment      = { horizontal: 'center', vertical: 'middle' };
        row.getCell('address').alignment = { horizontal: 'left', vertical: 'top', wrapText: true };
        row.getCell('note').alignment    = { horizontal: 'left', vertical: 'top', wrapText: true };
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
      a.download = `supplier-cemilantehrisma-${today}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast.success(`Berhasil export ${rows.length} supplier (${label}) ke Excel.`);
    } catch {
      toast.error('Gagal membuat file Excel.');
    } finally {
      setExporting(false);
    }
  };

  const exportPdf = async (rows: Supplier[], label: string) => {
    if (rows.length === 0) { toast.error('Tidak ada supplier untuk diexport.'); return; }
    setExportingPdf(true);
    try {
      const blob = await pdf(
        <GenericTablePDF
          store={storeHeader}
          data={{
            title: 'DAFTAR SUPPLIER',
            label,
            generatedAt: new Date().toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
            columns: [
              { header: 'No', width: '5%', align: 'center' },
              { header: 'Kode', width: '9%' },
              { header: 'Nama', width: '16%', bold: true },
              { header: 'PIC', width: '12%' },
              { header: 'Telepon', width: '13%' },
              { header: 'Alamat', width: '22%' },
              { header: 'Catatan', width: '14%' },
              { header: 'Terdaftar', width: '10%' },
            ],
            rows: rows.map((s, i) => [i + 1, s.code || '-', s.name, s.pic || '-', s.phone || '-', s.address || '-', s.note || '-', formatDate(s)]),
          }}
        />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const today = new Date().toLocaleDateString('en-CA');
      const a = document.createElement('a');
      a.href = url;
      a.download = `supplier-cemilantehrisma-${today}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Berhasil export ${rows.length} supplier (${label}) ke PDF.`);
    } catch {
      toast.error('Gagal membuat file PDF.');
    } finally {
      setExportingPdf(false);
    }
  };

  const openNew   = () => { setEditing({ id: '', ...EMPTY_SUPPLIER }); setIsNew(true); setError(''); };
  const openEdit  = (s: Supplier) => { setEditing({ ...s }); setIsNew(false); setError(''); };
  const closeEdit = () => { setEditing(null); setIsNew(false); setError(''); };

  const save = async () => {
    if (!editing) return;
    if (!editing.name.trim()) { setError('Nama wajib diisi.'); return; }
    setSaving(true); setError('');
    const { id, ...rest } = editing;
    const r = isNew
      ? await fetch(`${API}/api/suppliers`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(rest) })
      : await fetch(`${API}/api/suppliers/${id}`, { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(rest) });
    if (r.ok) {
      await load(); bumpData('procurement', 'suppliers-tab');
      closeEdit();
      toast.success(isNew ? 'Supplier berhasil ditambahkan.' : 'Supplier berhasil diperbarui.');
    } else {
      const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
      setError(d.error ?? 'Gagal menyimpan supplier.');
      toast.error(d.error ?? 'Gagal menyimpan supplier.');
    }
    setSaving(false);
  };

  const del = async (id: string, name: string) => {
    if (!await confirm({ message: `Hapus supplier "${name}"? Tindakan ini tidak bisa dibatalkan.`, danger: true })) return;
    setDeletingId(id);
    const r = await fetch(`${API}/api/suppliers/${id}`, { method: 'DELETE', headers });
    if (r.ok) {
      await load(); bumpData('procurement', 'suppliers-tab');
      setSelected(s => { const n = new Set(s); n.delete(id); return n; });
      toast.success(`Supplier "${name}" berhasil dihapus.`);
    } else {
      const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
      toast.error(d.error ?? 'Gagal menghapus supplier.');
    }
    setDeletingId(null);
  };

  const bulkDelete = async () => {
    if (selectedRows.length === 0) return;
    if (!await confirm({ message: `Hapus ${selectedRows.length} supplier yang dipilih? Tindakan ini tidak bisa dibatalkan.`, danger: true })) return;
    setBulkDeleting(true);
    const r = await fetch(`${API}/api/suppliers/bulk-delete`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: selectedRows.map(s => s.id) }),
    });
    if (r.ok) {
      const d = await r.json() as { deleted: number; skippedInUse: number };
      // Refetch, bukan filter optimis lokal — sebagian id terpilih bisa dilewati server
      // (skippedInUse, mis. masih punya riwayat pembelian bahan baku).
      await load(); bumpData('procurement', 'suppliers-tab');
      setSelected(new Set());
      const extra = d.skippedInUse > 0 ? ` (${d.skippedInUse} masih punya riwayat pembelian, dilewati)` : '';
      toast.success(`${d.deleted} supplier berhasil dihapus.${extra}`);
    } else {
      toast.error('Gagal menghapus supplier yang dipilih.');
    }
    setBulkDeleting(false);
  };

  const toggleSelect = (id: string) =>
    setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const sectionActive = inChrome && debt ? sectionId : 'all';
  const debtIds = new Set((debt ?? []).filter(g => g.supplierId).map(g => g.supplierId as string));
  const debtNames = new Set((debt ?? []).filter(g => !g.supplierId).map(g => g.supplierName.trim().toLowerCase()));
  const hasDebt = (s: Supplier) => debtIds.has(s.id) || debtNames.has(s.name.trim().toLowerCase());
  const filtered = suppliers
    .filter(s => sectionActive === 'all' || (sectionActive === 'debt:ada' ? hasDebt(s) : !hasDebt(s)))
    .filter(s => !search
      || s.name.toLowerCase().includes(search.toLowerCase())
      || (s.code ?? '').toLowerCase().includes(search.toLowerCase())
      || (s.pic ?? '').toLowerCase().includes(search.toLowerCase())
      || s.phone.toLowerCase().includes(search.toLowerCase())
      || s.address.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name, 'id', { sensitivity: 'base' }));
  // Aksi massal hanya untuk baris yang terlihat (seleksi ∩ terfilter).
  const selectedRows = filtered.filter(s => selected.has(s.id));
  // Detail yang terbuka ditutup (tak dirender) bila barisnya tersaring keluar.
  const openId = expandedId && filtered.some(r => r.id === expandedId) ? expandedId : null;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage   = Math.min(page, totalPages);
  const paginated  = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const goPage     = (p: number) => setPage(Math.max(1, Math.min(p, totalPages)));
  const resetPage  = () => setPage(1);

  const togglePageAll = () => {
    const pageIds     = paginated.map(s => s.id);
    const allSelected = pageIds.every(id => selected.has(id));
    setSelected(s => {
      const n = new Set(s);
      if (allSelected) pageIds.forEach(id => n.delete(id));
      else             pageIds.forEach(id => n.add(id));
      return n;
    });
  };

  // Isi menu di sidebar jendela. Jumlah dari data yang sudah dimuat; grup hutang hanya ada bila data hutang berhasil dimuat.
  const sectionGroups: SectionGroup[] = (() => {
    const n = (f: (s: Supplier) => boolean) => (loading ? undefined : suppliers.filter(f).length);
    const groups: SectionGroup[] = [{ id: 'all', items: [{ id: 'all', label: SECTION_LABEL.all, Icon: LayoutGrid, count: n(() => true) }] }];
    if (debt) groups.push({ id: 'debt', label: 'Hutang', items: [
      { id: 'debt:ada', label: SECTION_LABEL['debt:ada'], Icon: HandCoins, count: n(hasDebt) },
      { id: 'debt:lunas', label: SECTION_LABEL['debt:lunas'], Icon: CircleCheck, count: n(s => !hasDebt(s)) },
    ] });
    return groups;
  })();
  const pickSection = (id: string) => { setSectionId(id); setSelected(new Set()); setExpandedId(null); resetPage(); };
  const sections = useWindowSections({
    label: 'Filter Supplier', groups: sectionGroups, activeId: sectionActive, onSelect: pickSection,
    title: sectionActive === 'all' ? undefined : SECTION_LABEL[sectionActive],
    statusText: loading ? undefined : `${filtered.length} dari ${suppliers.length} supplier${selectedRows.length > 0 ? ` · ${selectedRows.length} dipilih` : ''}`,
  });

  if (loading) return <PageLoader />;

  // Tombol aksi satu supplier: dipakai bersama oleh baris tabel biasa dan daftar Finder/Explorer (handler sama).
  const renderSupplierActions = (s: Supplier) => {
    const isDeleting = deletingId === s.id;
    return (
      <div className="flex items-center gap-1 flex-shrink-0">
        <Tooltip label="Edit">
          <button aria-label="Edit" onClick={() => openEdit(s)} className="btn-ghost p-2" style={{ color: 'var(--accent)' }}>
            <Pencil size={13} />
          </button>
        </Tooltip>
        <Tooltip label="Hapus">
          <button aria-label="Hapus" onClick={() => del(s.id, s.name)} disabled={isDeleting} className="btn-ghost p-2 disabled:opacity-30" style={{ color: 'var(--danger)' }}>
            {isDeleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
          </button>
        </Tooltip>
        <Tooltip label="Lihat detail">
          <button aria-label="Lihat detail" onClick={() => setExpandedId(openId === s.id ? null : s.id)} className="btn-ghost p-2">
            <ChevronRight size={13} style={{ transform: openId === s.id ? 'rotate(90deg)' : undefined, transition: 'transform 0.15s' }} />
          </button>
        </Tooltip>
      </div>
    );
  };

  const supplierColumns: FinderColumn<Supplier>[] = [
    { key: 'sel', srLabel: 'Pilih', width: '24px', cell: s => <Checkbox checked={selected.has(s.id)} onChange={() => toggleSelect(s.id)} /> },
    { key: 'name', header: 'Nama', width: 'minmax(118px, 1.2fr)', cell: (s, i) => (
      <span className="inline-flex items-center gap-2 max-w-full align-middle">
        <span className="w-5 flex-shrink-0 text-right text-[11px] font-bold tabular-nums @max-[760px]/fl:hidden" style={{ color: 'var(--text-muted)' }}>{(safePage - 1) * (Number.isFinite(pageSize) ? pageSize : 0) + i + 1}</span>
        <span className="w-7 h-7 rounded-lg flex-shrink-0 flex items-center justify-center font-bold text-[10px]" style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }}>
          {initials(s.name)}
        </span>
        <span className="font-semibold truncate" title={s.name}>{s.name}</span>
      </span>
    ) },
    { key: 'code', header: 'Kode', width: 'minmax(60px, 0.5fr)', hideBelow: 'md', cell: s => (
      <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>{s.code || '–'}</span>
    ) },
    { key: 'pic', header: 'PIC', width: 'minmax(80px, 0.7fr)', cell: s => <span style={{ color: 'var(--text-secondary)' }} title={s.pic || undefined}>{s.pic || '–'}</span> },
    { key: 'phone', header: 'No. HP', width: 'minmax(96px, 0.8fr)', cell: s => <span style={{ color: 'var(--text-secondary)' }}>{s.phone || '–'}</span> },
    { key: 'address', header: 'Alamat', width: 'minmax(100px, 1.2fr)', hideBelow: 'lg', cell: s => <span style={{ color: 'var(--text-muted)' }} title={s.address || undefined}>{s.address || '–'}</span> },
    { key: 'joined', header: 'Bergabung', width: '96px', hideBelow: 'lg', cell: s => <span style={{ color: 'var(--text-muted)' }}>{formatDate(s)}</span> },
    { key: 'actions', srLabel: 'Aksi', width: '104px', cell: renderSupplierActions },
  ];

  return (
    <div className="p-4 lg:p-6 space-y-5">

      {/* Header: search + actions in one row */}
      <div className="flex flex-row items-center gap-2 sm:gap-3">
        {suppliers.length > 0 && (
          <div className="relative flex-1 min-w-0">
            <Search size={14} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
            <input
              value={search}
              onChange={e => { setSearch(e.target.value); setSelected(new Set()); resetPage(); }}
              className="input text-sm w-full"
              style={{ paddingLeft: 38, height: HEADER_BTN_H }}
              placeholder="Cari nama, kode, PIC, telepon, atau alamat…"
            />
          </div>
        )}
        <div className="flex items-center gap-2 sm:justify-end flex-shrink-0">
          <Tooltip label="Unduh Template">
            <button onClick={downloadTemplate} aria-label="Unduh Template" className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
              <ExcelIcon size={14} />
            </button>
          </Tooltip>
          <Tooltip label={importing ? 'Mengimpor…' : 'Upload Excel'}>
            <button onClick={() => importFileRef.current?.click()} disabled={importing} aria-label="Upload Excel" className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
              {importing ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
            </button>
          </Tooltip>
          <input ref={importFileRef} type="file" accept=".xlsx,.xls" className="hidden"
            onChange={e => { const f = e.target.files?.[0]; if (f) importFromExcel(f); e.target.value = ''; }} />
          {suppliers.length > 0 && (
            <Tooltip label="Export Excel">
              <button onClick={() => exportExcel(filtered, 'sesuai filter')} disabled={exporting} aria-label="Export Excel"
                className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                {exporting ? <Loader2 size={14} className="animate-spin" /> : <ExcelIcon size={14} />}
              </button>
            </Tooltip>
          )}
          {suppliers.length > 0 && (
            <Tooltip label="Export PDF">
              <button onClick={() => exportPdf(filtered, 'sesuai filter')} disabled={exportingPdf} aria-label="Export PDF"
                className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                {exportingPdf ? <Loader2 size={14} className="animate-spin" /> : <PdfIcon size={14} />}
              </button>
            </Tooltip>
          )}
          {suppliers.length > 0 && <ViewToggle mode={view} onChange={setView} height={HEADER_BTN_H} />}
          <button aria-label="Tambah Supplier" onClick={openNew} className="btn-primary text-xs flex-shrink-0" style={{ height: HEADER_BTN_H }}>
            <Plus size={13} /> <span className="hidden sm:inline">Tambah Supplier</span>
          </button>
        </div>
      </div>

      {suppliers.length === 0 ? (
        <EmptyAddCard label="Tambah Supplier" onClick={openNew} />
      ) : (
        <>
          {debt && (
            <SectionFilterControls inChrome={inChrome} inSidebar={sections.inSidebar} groups={sectionGroups} activeId={sectionActive} onSelect={pickSection}
              selectLabel="Filter supplier" activeLabel={SECTION_LABEL[sectionActive]} />
          )}
          {/* Select-all bar */}
          {paginated.length > 0 && (
            <div className="flex items-center gap-3 px-4 py-2.5 card" style={{ borderColor: 'var(--border-2)', background: 'var(--surface-2)' }}>
              <Checkbox
                checked={paginated.every(s => selected.has(s.id))}
                indeterminate={paginated.some(s => selected.has(s.id)) && !paginated.every(s => selected.has(s.id))}
                onChange={togglePageAll}
              />
              <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                {selectedRows.length > 0 ? `${selectedRows.length} dipilih` : `${paginated.length} supplier di halaman ini`}
              </span>
            </div>
          )}

          {paginated.length === 0 ? (
            <div className="card py-12 text-center">
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Tidak ada supplier yang cocok.</p>
            </div>
          ) : finder ? (
            <FinderList label="Daftar supplier" style={finder} rows={paginated} rowKey={s => s.id} columns={supplierColumns}
              rowState={s => ({ selected: selected.has(s.id) })}
              detail={s => openId === s.id ? <SupplierDetail s={s} /> : null} />
          ) : view === 'table' ? (
            <div className="card overflow-hidden" style={{ borderColor: 'var(--border-2)' }}>
              {paginated.map((s, idx) => {
                const isSelected = selected.has(s.id);
                const rowNum     = (safePage - 1) * (Number.isFinite(pageSize) ? pageSize : 0) + idx + 1;
                return (
                  <div key={s.id} style={{ borderTop: idx > 0 ? '1px solid var(--border-2)' : undefined, background: isSelected ? 'rgba(212,105,30,0.05)' : undefined, transition: 'background 0.1s' }}>
                    <div className="flex items-center gap-2 px-4 py-3.5">
                      <Checkbox checked={isSelected} onChange={() => toggleSelect(s.id)} />
                      <span className="text-[11px] font-bold tabular-nums flex-shrink-0 w-5 text-center" style={{ color: 'var(--text-muted)' }}>
                        {rowNum}
                      </span>
                      <div className="w-10 h-10 rounded-xl flex-shrink-0 flex items-center justify-center font-bold text-xs" style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }}>
                        {initials(s.name)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-sm font-bold truncate" style={{ color: 'var(--text-primary)' }}>{s.name}</p>
                          {s.code && (
                            <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded"
                              style={{ background: 'var(--surface-2)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                              {s.code}
                            </span>
                          )}
                        </div>
                        <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                          {[s.pic && `PIC: ${s.pic}`, s.phone, s.address].filter(Boolean).join(' · ') || '–'}
                        </p>
                      </div>
                      {renderSupplierActions(s)}
                    </div>
                    {openId === s.id && <SupplierDetail s={s} />}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {paginated.map(s => {
                const isDeleting = deletingId === s.id;
                const isSelected = selected.has(s.id);
                return (
                  <div key={s.id} className="card overflow-hidden relative" style={{ outline: isSelected ? '2px solid var(--accent)' : undefined, outlineOffset: -2 }}>
                    <div className="absolute top-3 left-3 z-10 rounded-md p-0.5" style={{ background: 'var(--surface)' }}>
                      <Checkbox checked={isSelected} onChange={() => toggleSelect(s.id)} />
                    </div>
                    <div className="pt-8 pb-3 px-4 flex flex-col items-center text-center gap-1">
                      <div className="w-14 h-14 rounded-2xl flex-shrink-0 flex items-center justify-center font-bold text-base mb-1" style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }}>
                        {initials(s.name)}
                      </div>
                      <p className="text-sm font-bold truncate max-w-full" style={{ color: 'var(--text-primary)' }}>{s.name}</p>
                      {s.code && (
                        <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded"
                          style={{ background: 'var(--surface-2)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                          {s.code}
                        </span>
                      )}
                      <p className="text-xs truncate max-w-full" style={{ color: 'var(--text-muted)' }}>
                        {[s.pic && `PIC: ${s.pic}`, s.phone, s.address].filter(Boolean).join(' · ') || 'Tidak ada kontak'}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 px-4 py-2" style={{ borderTop: '1px solid var(--border-2)' }}>
                      <button onClick={() => setExpandedId(openId === s.id ? null : s.id)} className="btn-ghost px-1.5 py-1.5 text-xs font-semibold flex items-center gap-1 flex-shrink-0">
                        Detail <ChevronRight size={12} style={{ transform: openId === s.id ? 'rotate(90deg)' : undefined, transition: 'transform 0.15s' }} />
                      </button>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <Tooltip label="Edit">
                          <button aria-label="Edit" onClick={() => openEdit(s)} className="btn-ghost p-1.5" style={{ color: 'var(--accent)' }}>
                            <Pencil size={12} />
                          </button>
                        </Tooltip>
                        <Tooltip label="Hapus">
                          <button onClick={() => del(s.id, s.name)} disabled={isDeleting} className="btn-ghost p-1.5 disabled:opacity-30" style={{ color: 'var(--danger)' }}>
                            {isDeleting ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                          </button>
                        </Tooltip>
                      </div>
                    </div>
                    {openId === s.id && <SupplierDetail s={s} />}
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
                  {filtered.length} supplier · halaman {safePage} dari {totalPages}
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
          onDelete={bulkDelete} deleting={bulkDeleting} onClear={() => setSelected(new Set())} />
      )}

      {/* Add/Edit modal */}
      {editing && (
        <Modal onClose={closeEdit} className="modal-sm">
          <div className="modal-accent" />
          <span className="modal-handle" />
          <div className="modal-header">
            <div className="modal-header-left">
              <div className="modal-icon"><Truck size={17} /></div>
              <div>
                <p className="modal-title">{isNew ? 'Tambah Supplier' : 'Edit Supplier'}</p>
                <p className="modal-subtitle">{isNew ? 'Simpan data supplier baru' : `Edit: ${editing.name}`}</p>
              </div>
            </div>
            <Tooltip label="Tutup"><button onClick={closeEdit} className="modal-close" aria-label="Tutup"><X size={14} /></button></Tooltip>
          </div>
          <div className="modal-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <Field label="Nama Supplier" required>
                <input value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })}
                  className="input" placeholder="cth: UD Sumber Tani" autoFocus />
              </Field>
              <Field label="PIC (opsional)">
                <input value={editing.pic} onChange={e => setEditing({ ...editing, pic: e.target.value })}
                  className="input" placeholder="Nama narahubung / penanggung jawab" />
              </Field>
              <Field label="Telepon (opsional)">
                <input value={editing.phone} onChange={e => setEditing({ ...editing, phone: e.target.value })}
                  className="input" placeholder="Contoh: 081234567890" />
              </Field>
              <Field label="Alamat (opsional)">
                <input value={editing.address} onChange={e => setEditing({ ...editing, address: e.target.value })}
                  className="input" placeholder="Alamat lengkap" />
              </Field>
              <Field label="Catatan (opsional)">
                <textarea value={editing.note} onChange={e => setEditing({ ...editing, note: e.target.value })}
                  className="input" style={{ resize: 'vertical', minHeight: 70 }} placeholder="Catatan tambahan tentang supplier" />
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
            <button onClick={save} disabled={saving || !editing.name.trim()}
              className="btn-primary" style={{ flex: 2, justifyContent: 'center', padding: '10px 0' }}>
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              {saving ? 'Menyimpan…' : 'Simpan Supplier'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function SupplierDetail({ s }: { s: Supplier }) {
  return (
    <div className="px-4 pb-4 pt-3 space-y-3" style={{ background: 'var(--surface-2)', borderTop: '1px solid var(--border-2)' }}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        {[
          { label: 'Kode Supplier', val: s.code },
          { label: 'PIC', val: s.pic },
          { label: 'Telepon', val: s.phone },
          { label: 'Terdaftar', val: formatDate(s) },
        ].map((f, i) => (
          <div key={i} className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wide mb-0.5" style={{ color: 'var(--text-muted)' }}>{f.label}</p>
            <p className="text-xs font-medium break-words" style={{ color: 'var(--text-secondary)' }}>{f.val || '–'}</p>
          </div>
        ))}
        <div className="col-span-2 min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-wide mb-0.5" style={{ color: 'var(--text-muted)' }}>Alamat</p>
          <p className="text-xs font-medium break-words" style={{ color: 'var(--text-secondary)' }}>{s.address || '–'}</p>
        </div>
        {s.note && (
          <div className="col-span-2 min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wide mb-0.5" style={{ color: 'var(--text-muted)' }}>Catatan</p>
            <p className="text-xs font-medium break-words" style={{ color: 'var(--text-secondary)' }}>{s.note}</p>
          </div>
        )}
      </div>
    </div>
  );
}
