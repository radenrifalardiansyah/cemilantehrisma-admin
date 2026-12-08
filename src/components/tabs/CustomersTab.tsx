'use client';

import BulkBar from '@/components/BulkBar';
import { isValidIdMobile, PHONE_FORMAT_HINT } from '@/lib/phone';
import { useState, useEffect, useRef, useContext } from 'react';
import {
  Plus, Pencil, Trash2, X, Check, Loader2, Search,
  ChevronLeft, ChevronRight, Contact,
  Upload, User, Building2, Users, MapPin, MapPinOff, CalendarPlus,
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
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/Confirm';
import Tooltip from '@/components/Tooltip';
import PageSizeSelect from '@/components/PageSizeSelect';
import FilterSelect from '@/components/FilterSelect';
import PageLoader from '@/components/PageLoader';
import EmptyAddCard from '@/components/EmptyAddCard';

import { HEADER_BTN_H } from '@/lib/ui-constants';
import Field from '@/components/Field';
import Modal from '@/components/Modal';
import { useBumpData } from '@/lib/data-sync';

const TEMPLATE_COLS = [
  { header: 'Kode',                       key: 'code',    width: 12 },
  { header: 'Nama*',                     key: 'name',    width: 24 },
  { header: 'No. HP / WhatsApp',         key: 'phone',   width: 20 },
  { header: 'Jenis (Personal/Perusahaan)', key: 'type',    width: 20 },
  { header: 'Email',                      key: 'email',   width: 26 },
  { header: 'Kota',                       key: 'city',    width: 16 },
  { header: 'Alamat',                     key: 'address', width: 32 },
  { header: 'Catatan',                    key: 'notes',   width: 28 },
] as const;

type TemplateKey = typeof TEMPLATE_COLS[number]['key'];

function detectColumn(header: string): TemplateKey | null {
  const h = header.toLowerCase();
  if (h.includes('kode') || h.includes('code')) return 'code';
  if (h.includes('nama')) return 'name';
  if (h.includes('hp') || h.includes('whatsapp') || h.includes('telp') || h.includes('phone')) return 'phone';
  if (h.includes('jenis') || h.includes('tipe') || h.includes('type')) return 'type';
  if (h.includes('email')) return 'email';
  if (h.includes('kota') || h.includes('city')) return 'city';
  if (h.includes('alamat') || h.includes('address')) return 'address';
  if (h.includes('catatan') || h.includes('note')) return 'notes';
  return null;
}

function normalizeCustomerType(v: string): 'personal' | 'company' {
  const s = v.toLowerCase();
  return (s.includes('perusahaan') || s.includes('company') || s.includes('pt') || s.includes('cv') || s.includes('corp'))
    ? 'company' : 'personal';
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (name.trim().slice(0, 2) || '?').toUpperCase();
}

const API       = '';

// ─── Checkbox ─────────────────────────────────────────────────────────────────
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

interface Customer {
  id: string; name: string; phone: string; code?: string;
  type?: 'personal' | 'company';
  email?: string; address?: string; city?: string; notes?: string;
  createdAt?: { seconds: number };
}

const EMPTY_CUSTOMER: Omit<Customer, 'id'> = {
  name: '', phone: '', code: '', type: 'personal', email: '', address: '', city: '', notes: '',
};

const CUSTOMER_TYPE_MAP = {
  personal: { label: 'Personal',   cls: 'badge-blue',  icon: User },
  company:  { label: 'Perusahaan', cls: 'badge-amber', icon: Building2 },
} as const;

function formatDate(c: Customer) {
  if (c.createdAt?.seconds)
    return new Date(c.createdAt.seconds * 1000).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  return '–';
}

const CUSTOMER_CODE_PREFIX = 'PLG';

function nextCustomerCode(customers: Customer[]) {
  let max = 0;
  for (const c of customers) {
    const m = new RegExp(`^${CUSTOMER_CODE_PREFIX}(\\d+)$`, 'i').exec((c.code ?? '').trim());
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `${CUSTOMER_CODE_PREFIX}${String(max + 1).padStart(3, '0')}`;
}

// Filter sidebar jendela (hanya di jendela Finder/Explorer). id: 'all' | 'type:personal|company' | 'city:<kota huruf kecil>' | 'city:' (tanpa kota) | 'new:month'.
// Jenis memakai state typeFilter yang sama dengan filter Jenis di header, jadi keduanya selalu sinkron.
const MAX_CITY_ITEMS = 8;
const cleanCity = (c: Customer) => (c.city ?? '').trim().replace(/\s+/g, ' ');
const cityKey = (c: Customer) => cleanCity(c).toLowerCase();
const isThisMonth = (c: Customer, now: Date) => {
  if (!c.createdAt?.seconds) return false;
  const d = new Date(c.createdAt.seconds * 1000);
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
};

export default function CustomersTab({ creds }: { creds: string }) {
  const toast   = useToast();
  const confirm = useConfirm();
  const storeHeader = useStoreHeader(creds);

  const [customers,   setCustomers]   = useState<Customer[]>([]);
  const [loading,     setLoading]     = useState(true);
  const [expandedId,  setExpandedId]  = useState<string | null>(null);
  const [search,      setSearch]      = useState('');
  const [typeFilter,  setTypeFilter]  = useState<'semua' | 'personal' | 'company'>('semua');
  const [page,        setPage]        = useState(1);
  const [pageSize,    setPageSize]    = useState(10);
  const [view, setView] = useViewMode('customers');
  const finder = useFinderList(view);
  const inChrome = useContext(ListChromeContext) !== null;
  const [sectionId, setSectionId] = useState('all');
  const [selected,    setSelected]    = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const [editing,     setEditing]     = useState<(Omit<Customer, 'id'> & { id: string }) | null>(null);
  const [isNew,       setIsNew]       = useState(false);
  const [saving,      setSaving]      = useState(false);
  const [deletingId,  setDeletingId]  = useState<string | null>(null);
  const [error,       setError]       = useState('');
  const [importing,   setImporting]   = useState(false);
  const importFileRef = useRef<HTMLInputElement>(null);
  const [exporting,   setExporting]   = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const headers = { 'x-admin-auth': creds };
  const bumpData = useBumpData();

  const load = async () => {
    setLoading(true);
    const r = await fetch(`${API}/api/customers`, { headers });
    if (r.ok) { const { customers: c } = await r.json() as { customers: Customer[] }; setCustomers(c); }
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  // ── Excel template + import ────────────────────────────────────────
  const downloadTemplate = async () => {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Cemilan Teh Risma Admin';
    wb.created = new Date();
    const ws = wb.addWorksheet('Template Pelanggan');
    const colCount = TEMPLATE_COLS.length;
    ws.columns = TEMPLATE_COLS.map(c => ({ key: c.key, width: c.width }));

    // ── Baris 1: judul ──
    ws.mergeCells(1, 1, 1, colCount);
    const titleCell = ws.getCell(1, 1);
    titleCell.value = 'TEMPLATE IMPORT DATA PELANGGAN — CEMILAN TEH RISMA';
    titleCell.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC96018' } };
    ws.getRow(1).height = 26;

    // ── Baris 2: cara pengisian ──
    ws.mergeCells(2, 1, 2, colCount);
    const noteCell = ws.getCell(2, 1);
    noteCell.value =
      'PETUNJUK: Kolom bertanda (*) wajib diisi. Jangan mengubah judul kolom di baris 3. '
      + 'Mulai isi data pelanggan dari baris 4 ke bawah, satu pelanggan per baris. Kolom No. HP diformat teks — simpan sebagai angka biasa, contoh: 081234567890. '
      + 'Kolom Jenis diisi "Personal" atau "Perusahaan" (kosong dianggap Personal).';
    noteCell.font = { italic: true, size: 10, color: { argb: 'FF6B7280' } };
    noteCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    noteCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF2E9' } };
    ws.getRow(2).height = 34;

    // ── Baris 3: header kolom ──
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
    ws.getColumn('phone').numFmt = '@'; // cegah Excel membuang angka 0 di depan nomor HP

    // ── Baris 4: contoh isian (boleh ditimpa/dihapus) ──
    const exampleRow = ws.addRow({
      code: 'PLG001', name: 'Budi Santoso', phone: '081234567890', type: 'Personal', email: 'budi@email.com',
      city: 'Bandung', address: 'Jl. Merdeka No. 1', notes: 'Contoh — timpa dengan data pelanggan Anda',
    });
    exampleRow.eachCell(cell => { cell.font = { italic: true, color: { argb: 'FF9CA3AF' } }; });

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'template-pelanggan.xlsx';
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

      // Cari baris header (mengandung kolom Nama) di antara 10 baris pertama —
      // tidak diasumsikan selalu baris 1, karena template punya judul/petunjuk di atasnya.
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

      const rows: Omit<Customer, 'id'>[] = [];
      ws.eachRow((row, rowNumber) => {
        if (rowNumber <= headerRowNum) return;
        const raw = Object.fromEntries(TEMPLATE_COLS.map(c => [c.key, ''])) as Record<TemplateKey, string>;
        row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
          const field = colField.get(colNumber);
          if (!field) return;
          raw[field] = cellText(cell.value);
        });
        if (raw.name.trim()) {
          rows.push({ ...EMPTY_CUSTOMER, ...raw, type: normalizeCustomerType(raw.type) });
        }
      });

      if (rows.length === 0) {
        toast.error('Tidak ada data pelanggan valid pada file tersebut.');
        return;
      }

      const r = await fetch(`${API}/api/customers/bulk-import`, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ customers: rows }),
      });
      if (r.ok) {
        const d = await r.json() as { created: number; skippedInvalid: number; skippedDuplicate: number };
        await load();
        if (d.created > 0) bumpData('customers', 'customers-tab');
        const extra = [
          d.skippedDuplicate > 0 ? `${d.skippedDuplicate} No. HP duplikat dilewati` : '',
          d.skippedInvalid   > 0 ? `${d.skippedInvalid} baris tidak lengkap dilewati` : '',
        ].filter(Boolean).join(', ');
        toast.success(`${d.created} pelanggan berhasil diimpor.${extra ? ` (${extra})` : ''}`);
      } else {
        const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
        toast.error(d.error ?? 'Gagal mengimpor data pelanggan.');
      }
    } catch {
      toast.error('Gagal membaca file Excel. Pastikan format sesuai template.');
    } finally {
      setImporting(false);
    }
  };

  const exportExcel = async (rows: Customer[], label: string) => {
    if (rows.length === 0) { toast.error('Tidak ada pelanggan untuk diexport.'); return; }
    setExporting(true);
    try {
      const wb = new ExcelJS.Workbook();
      wb.creator = 'Cemilan Teh Risma Admin';
      wb.created = new Date();
      const ws = wb.addWorksheet('Pelanggan');

      const COLS = [
        { header: 'No',        key: 'no',      width: 6  },
        { header: 'Kode',      key: 'code',    width: 10 },
        { header: 'Nama',      key: 'name',    width: 24 },
        { header: 'No. HP',    key: 'phone',   width: 18 },
        { header: 'Jenis',     key: 'type',    width: 14 },
        { header: 'Email',     key: 'email',   width: 24 },
        { header: 'Kota',      key: 'city',    width: 16 },
        { header: 'Alamat',    key: 'address', width: 32 },
        { header: 'Catatan',   key: 'notes',   width: 28 },
        { header: 'Bergabung', key: 'joined',  width: 16 },
      ];
      const colCount = COLS.length;
      ws.columns = COLS.map(c => ({ key: c.key, width: c.width }));

      ws.mergeCells(1, 1, 1, colCount);
      const titleCell = ws.getCell(1, 1);
      titleCell.value = 'LAPORAN PELANGGAN — CEMILAN TEH RISMA';
      titleCell.font = { bold: true, size: 15, color: { argb: 'FFFFFFFF' } };
      titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
      titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC96018' } };
      ws.getRow(1).height = 28;

      ws.mergeCells(2, 1, 2, colCount);
      const subCell = ws.getCell(2, 1);
      const todayLabel = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
      subCell.value = `${rows.length} pelanggan (${label}) · Diexport ${todayLabel}`;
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

      rows.forEach((c, i) => {
        const row = ws.addRow({
          no: i + 1,
          code: c.code || '-',
          name: c.name,
          phone: c.phone || '-',
          type: CUSTOMER_TYPE_MAP[c.type ?? 'personal'].label,
          email: c.email || '-',
          city: c.city || '-',
          address: c.address || '-',
          notes: c.notes || '-',
          joined: formatDate(c),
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
        row.getCell('type').alignment    = { horizontal: 'center', vertical: 'middle' };
        row.getCell('address').alignment = { horizontal: 'left', vertical: 'top', wrapText: true };
        row.getCell('notes').alignment   = { horizontal: 'left', vertical: 'top', wrapText: true };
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
      a.download = `pelanggan-cemilantehrisma-${today}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast.success(`Berhasil export ${rows.length} pelanggan (${label}) ke Excel.`);
    } catch {
      toast.error('Gagal membuat file Excel.');
    } finally {
      setExporting(false);
    }
  };

  const exportPdf = async (rows: Customer[], label: string) => {
    if (rows.length === 0) { toast.error('Tidak ada pelanggan untuk diexport.'); return; }
    setExportingPdf(true);
    try {
      const blob = await pdf(
        <GenericTablePDF
          store={storeHeader}
          data={{
            title: 'DAFTAR PELANGGAN',
            label,
            generatedAt: new Date().toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
            columns: [
              { header: 'No', width: '4%', align: 'center' },
              { header: 'Kode', width: '7%' },
              { header: 'Nama', width: '13%', bold: true },
              { header: 'No. HP', width: '11%' },
              { header: 'Jenis', width: '8%' },
              { header: 'Email', width: '13%' },
              { header: 'Kota', width: '9%' },
              { header: 'Alamat', width: '16%' },
              { header: 'Catatan', width: '11%' },
              { header: 'Bergabung', width: '8%' },
            ],
            rows: rows.map((c, i) => [
              i + 1, c.code || '-', c.name, c.phone || '-', CUSTOMER_TYPE_MAP[c.type ?? 'personal'].label,
              c.email || '-', c.city || '-', c.address || '-', c.notes || '-', formatDate(c),
            ]),
          }}
        />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const today = new Date().toLocaleDateString('en-CA');
      const a = document.createElement('a');
      a.href = url;
      a.download = `pelanggan-cemilantehrisma-${today}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Berhasil export ${rows.length} pelanggan (${label}) ke PDF.`);
    } catch {
      toast.error('Gagal membuat file PDF.');
    } finally {
      setExportingPdf(false);
    }
  };

  const openNew   = () => { setEditing({ id: '', ...EMPTY_CUSTOMER, code: nextCustomerCode(customers) }); setIsNew(true); setError(''); };
  const openEdit  = (c: Customer) => { setEditing({ ...c }); setIsNew(false); setError(''); };
  const closeEdit = () => { setEditing(null); setIsNew(false); setError(''); };

  const save = async () => {
    if (!editing) return;
    if (!editing.name.trim()) {
      setError('Nama wajib diisi.'); return;
    }
    if (!isValidIdMobile(editing.phone)) { setError(PHONE_FORMAT_HINT); return; }
    setSaving(true); setError('');
    const { id, ...rest } = editing;
    const r = isNew
      ? await fetch(`${API}/api/customers`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(rest) })
      : await fetch(`${API}/api/customers/${id}`, { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(rest) });
    if (r.ok) {
      await load(); bumpData('customers', 'customers-tab');
      closeEdit();
      toast.success(isNew ? 'Pelanggan berhasil ditambahkan.' : 'Pelanggan berhasil diperbarui.');
    } else {
      const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
      setError(d.error ?? 'Gagal menyimpan pelanggan.');
      toast.error(d.error ?? 'Gagal menyimpan pelanggan.');
    }
    setSaving(false);
  };

  const del = async (id: string, name: string) => {
    if (!await confirm({ message: `Hapus pelanggan "${name}"?`, danger: true })) return;
    setDeletingId(id);
    const r = await fetch(`${API}/api/customers/${id}`, { method: 'DELETE', headers });
    if (r.ok) {
      await load(); bumpData('customers', 'customers-tab');
      setSelected(s => { const n = new Set(s); n.delete(id); return n; });
      toast.success(`Pelanggan "${name}" berhasil dihapus.`);
    } else {
      const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
      toast.error(d.error ?? 'Gagal menghapus pelanggan.');
    }
    setDeletingId(null);
  };

  const bulkDelete = async () => {
    if (selectedRows.length === 0) return;
    if (!await confirm({ message: `Hapus ${selectedRows.length} pelanggan yang dipilih? Tindakan ini tidak bisa dibatalkan.`, danger: true })) return;
    setBulkDeleting(true);
    const r = await fetch(`${API}/api/customers/bulk-delete`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: selectedRows.map(c => c.id) }),
    });
    if (r.ok) {
      const d = await r.json() as { deleted: number; skippedInUse: number };
      // Refetch, bukan filter optimis lokal — sebagian id terpilih bisa dilewati server
      // (skippedInUse, mis. masih terhubung ke akun reseller).
      await load();
      if (d.deleted > 0) bumpData('customers', 'customers-tab');
      setSelected(new Set());
      const extra = d.skippedInUse > 0 ? ` (${d.skippedInUse} masih terhubung ke akun reseller, dilewati)` : '';
      toast.success(`${d.deleted} pelanggan berhasil dihapus.${extra}`);
    } else {
      toast.error('Gagal menghapus pelanggan yang dipilih.');
    }
    setBulkDeleting(false);
  };

  const toggleSelect = (id: string) =>
    setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  // Satu filter aktif: Jenis (typeFilter) ATAU item sidebar lain (kota/baru). Di luar jendela chrome hanya typeFilter header yang berlaku.
  const sectionOther = inChrome ? sectionId : 'all';
  const activeId = typeFilter !== 'semua' ? `type:${typeFilter}` : sectionOther;
  const now = new Date();
  const filtered = customers
    .filter(c => {
      const matchType = typeFilter === 'semua' || (c.type ?? 'personal') === typeFilter;
      const matchSection = sectionOther.startsWith('city:') ? cityKey(c) === sectionOther.slice(5)
        : sectionOther === 'new:month' ? isThisMonth(c, now) : true;
      const matchQ = !search
        || c.name.toLowerCase().includes(search.toLowerCase())
        || c.phone.toLowerCase().includes(search.toLowerCase())
        || (c.city ?? '').toLowerCase().includes(search.toLowerCase())
        || (c.code ?? '').toLowerCase().includes(search.toLowerCase());
      return matchType && matchSection && matchQ;
    })
    .sort((a, b) => {
      const ac = a.code ?? '', bc = b.code ?? '';
      if (!ac && !bc) return 0;
      if (!ac) return 1;
      if (!bc) return -1;
      return ac.localeCompare(bc, 'id', { numeric: true, sensitivity: 'base' });
    });
  // Aksi massal hanya untuk baris yang terlihat (seleksi ∩ terfilter).
  const selectedRows = filtered.filter(c => selected.has(c.id));
  // Detail yang terbuka ditutup (tak dirender) bila barisnya tersaring keluar.
  const openId = expandedId && filtered.some(r => r.id === expandedId) ? expandedId : null;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage   = Math.min(page, totalPages);
  const paginated  = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const goPage     = (p: number) => setPage(Math.max(1, Math.min(p, totalPages)));
  const resetPage  = () => setPage(1);

  const togglePageAll = () => {
    const pageIds     = paginated.map(c => c.id);
    const allSelected = pageIds.every(id => selected.has(id));
    setSelected(s => {
      const n = new Set(s);
      if (allSelected) pageIds.forEach(id => n.delete(id));
      else             pageIds.forEach(id => n.add(id));
      return n;
    });
  };

  // Isi menu di sidebar jendela. Jumlah dari data yang sudah dimuat (belum memuat = tanpa angka).
  const cityLabels = new Map<string, string>();
  const cityCounts = new Map<string, number>();
  const cityVariants = new Map<string, Map<string, number>>();   // penulisan paling sering menjadi label (bukan yang pertama ditemui)
  let noCity = 0;
  for (const c of customers) {
    const k = cityKey(c);
    if (!k) { noCity++; continue; }
    const raw = cleanCity(c);
    const v = cityVariants.get(k) ?? new Map<string, number>();
    v.set(raw, (v.get(raw) ?? 0) + 1); cityVariants.set(k, v);
    cityCounts.set(k, (cityCounts.get(k) ?? 0) + 1);
  }
  for (const [k, v] of cityVariants) cityLabels.set(k, [...v.entries()].sort((a, b) => b[1] - a[1] || Number(/^\p{Lu}/u.test(b[0])) - Number(/^\p{Lu}/u.test(a[0])) || a[0].localeCompare(b[0], 'id'))[0][0]);
  const topCities = [...cityCounts.entries()]
    .sort((a, b) => b[1] - a[1] || cityLabels.get(a[0])!.localeCompare(cityLabels.get(b[0])!, 'id'))
    .slice(0, MAX_CITY_ITEMS).map(([k]) => k);
  if (sectionOther.startsWith('city:') && sectionOther.length > 5 && cityLabels.has(sectionOther.slice(5)) && !topCities.includes(sectionOther.slice(5))) topCities.push(sectionOther.slice(5));
  const sectionLabelOf = (id: string) =>
    id === 'type:personal' ? CUSTOMER_TYPE_MAP.personal.label : id === 'type:company' ? CUSTOMER_TYPE_MAP.company.label
    : id === 'city:' ? 'Tanpa kota' : id.startsWith('city:') ? (cityLabels.get(id.slice(5)) ?? id.slice(5))
    : id === 'new:month' ? 'Baru bulan ini' : 'Semua pelanggan';
  const sectionGroups: SectionGroup[] = (() => {
    const n = (f: (c: Customer) => boolean) => (loading ? undefined : customers.filter(f).length);
    const cityItems = topCities.map(k => ({ id: `city:${k}`, label: cityLabels.get(k)!, Icon: MapPin, count: cityCounts.get(k) }));
    if (noCity > 0 || activeId === 'city:') cityItems.push({ id: 'city:', label: 'Tanpa kota', Icon: MapPinOff, count: noCity });
    const groups: SectionGroup[] = [
      { id: 'all', items: [{ id: 'all', label: 'Semua pelanggan', Icon: Users, count: n(() => true) }] },
      { id: 'type', label: 'Jenis', items: (['personal', 'company'] as const).map(t => ({ id: `type:${t}`, label: CUSTOMER_TYPE_MAP[t].label, Icon: CUSTOMER_TYPE_MAP[t].icon, count: n(c => (c.type ?? 'personal') === t) })) },
    ];
    if (cityItems.length > 0) groups.push({ id: 'city', label: 'Kota', items: cityItems.map(it => loading ? { ...it, count: undefined } : it) });
    groups.push({ id: 'new', label: 'Baru', items: [{ id: 'new:month', label: 'Baru bulan ini', Icon: CalendarPlus, count: n(c => isThisMonth(c, now)) }] });
    return groups;
  })();
  const pickSection = (id: string) => {
    setSelected(new Set()); setExpandedId(null); resetPage();
    if (id.startsWith('type:')) { setTypeFilter(id.slice(5) as 'personal' | 'company'); setSectionId('all'); }
    else { setTypeFilter('semua'); setSectionId(id); }
  };
  const sections = useWindowSections({
    label: 'Filter Pelanggan', groups: sectionGroups, activeId: inChrome ? activeId : null, onSelect: pickSection,
    title: activeId === 'all' ? undefined : sectionLabelOf(activeId),
    statusText: loading ? undefined : `${filtered.length} dari ${customers.length} pelanggan${selectedRows.length > 0 ? ` · ${selectedRows.length} dipilih` : ''}`,
  });

  if (loading) return <PageLoader />;

  // Tombol aksi satu pelanggan: dipakai bersama oleh baris tabel biasa dan daftar Finder/Explorer (handler sama).
  const renderCustomerActions = (c: Customer) => {
    const isDeleting = deletingId === c.id;
    return (
      <div className="flex items-center gap-1 flex-shrink-0">
        <Tooltip label="Edit">
          <button aria-label="Edit" onClick={() => openEdit(c)} className="btn-ghost p-2" style={{ color: 'var(--accent)' }}>
            <Pencil size={13} />
          </button>
        </Tooltip>
        <Tooltip label="Hapus">
          <button onClick={() => del(c.id, c.name)} disabled={isDeleting}
            className="btn-ghost p-2 disabled:opacity-30" style={{ color: 'var(--danger)' }}>
            {isDeleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
          </button>
        </Tooltip>
        <Tooltip label="Lihat detail">
          <button aria-label="Lihat detail" onClick={() => setExpandedId(openId === c.id ? null : c.id)} className="btn-ghost p-2">
            <ChevronRight size={13} style={{ transform: openId === c.id ? 'rotate(90deg)' : undefined, transition: 'transform 0.15s' }} />
          </button>
        </Tooltip>
      </div>
    );
  };

  const customerColumns: FinderColumn<Customer>[] = [
    { key: 'sel', srLabel: 'Pilih', width: '24px', cell: c => <Checkbox checked={selected.has(c.id)} onChange={() => toggleSelect(c.id)} /> },
    { key: 'name', header: 'Nama', width: 'minmax(118px, 1.2fr)', cell: (c, i) => (
      <span className="inline-flex items-center gap-2 max-w-full align-middle">
        <span className="w-5 flex-shrink-0 text-right text-[11px] font-bold tabular-nums @max-[760px]/fl:hidden" style={{ color: 'var(--text-muted)' }}>{(safePage - 1) * (Number.isFinite(pageSize) ? pageSize : 0) + i + 1}</span>
        <span className="w-7 h-7 rounded-lg flex-shrink-0 flex items-center justify-center font-bold text-[10px]" style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }}>
          {initials(c.name)}
        </span>
        <span className="font-semibold truncate" title={c.name}>{c.name}</span>
      </span>
    ) },
    { key: 'code', header: 'Kode', width: 'minmax(70px, 0.5fr)', hideBelow: 'lg', cell: c => (
      <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>{c.code || '–'}</span>
    ) },
    { key: 'type', header: 'Jenis', width: '84px', hideBelow: 'md', cell: c => (
      <span className={`badge ${CUSTOMER_TYPE_MAP[c.type ?? 'personal'].cls} text-[10px]`}>{CUSTOMER_TYPE_MAP[c.type ?? 'personal'].label}</span>
    ) },
    { key: 'phone', header: 'No. HP', width: 'minmax(96px, 0.8fr)', cell: c => <span style={{ color: 'var(--text-secondary)' }}>{c.phone || '–'}</span> },
    { key: 'city', header: 'Kota', width: 'minmax(70px, 0.7fr)', hideBelow: 'md', cell: c => <span style={{ color: 'var(--text-secondary)' }}>{c.city || '–'}</span> },
    { key: 'joined', header: 'Bergabung', width: '104px', hideBelow: 'lg', cell: c => <span style={{ color: 'var(--text-muted)' }}>{formatDate(c)}</span> },
    { key: 'actions', srLabel: 'Aksi', width: '104px', cell: renderCustomerActions },
  ];

  return (
    <div className="p-4 lg:p-6 space-y-5">

      {/* Header: search + actions in one row */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        {customers.length > 0 && !(inChrome && sections.inSidebar) && (
          <div className="w-full sm:w-[200px] flex-shrink-0">
            <FilterSelect
              value={typeFilter}
              onChange={v => { setTypeFilter(v as 'semua' | 'personal' | 'company'); setSectionId('all'); setSelected(new Set()); setExpandedId(null); resetPage(); }}
              height={HEADER_BTN_H}
              searchPlaceholder="Cari jenis…"
              options={[
                { value: 'semua', label: 'Semua Jenis' },
                ...(['personal', 'company'] as const).map(t => ({ value: t, label: CUSTOMER_TYPE_MAP[t].label })),
              ]}
            />
          </div>
        )}
        <div className="flex flex-row items-center gap-2 sm:gap-3 sm:flex-1">
          {customers.length > 0 && (
            <div className="relative flex-1 min-w-0">
              <Search size={14} style={{
                position: 'absolute', left: 14, top: '50%',
                transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none',
              }} />
              <input
                value={search}
                onChange={e => { setSearch(e.target.value); setSelected(new Set()); resetPage(); }}
                className="input text-sm w-full"
                style={{ paddingLeft: 38, height: HEADER_BTN_H }}
                placeholder="Cari kode, nama, No. HP, atau kota…"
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
            {customers.length > 0 && (
              <Tooltip label="Export Excel">
                <button onClick={() => exportExcel(filtered, 'sesuai filter')} disabled={exporting} aria-label="Export Excel"
                  className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                  {exporting ? <Loader2 size={14} className="animate-spin" /> : <ExcelIcon size={14} />}
                </button>
              </Tooltip>
            )}
            {customers.length > 0 && (
              <Tooltip label="Export PDF">
                <button onClick={() => exportPdf(filtered, 'sesuai filter')} disabled={exportingPdf} aria-label="Export PDF"
                  className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                  {exportingPdf ? <Loader2 size={14} className="animate-spin" /> : <PdfIcon size={14} />}
                </button>
              </Tooltip>
            )}
            {customers.length > 0 && <ViewToggle mode={view} onChange={setView} height={HEADER_BTN_H} />}
            <button aria-label="Tambah Pelanggan" onClick={openNew} className="btn-primary text-xs flex-shrink-0" style={{ height: HEADER_BTN_H }}>
              <Plus size={13} /> <span className="hidden sm:inline">Tambah Pelanggan</span>
            </button>
          </div>
        </div>
      </div>

      {customers.length === 0 ? (
        <EmptyAddCard label="Tambah Pelanggan" onClick={openNew} />
      ) : (
        <>
          <SectionFilterControls inChrome={inChrome} inSidebar={sections.inSidebar} groups={sectionGroups} activeId={activeId} onSelect={pickSection}
            selectLabel="Filter pelanggan" activeLabel={sectionLabelOf(activeId)} />
          {/* Select-all bar */}
          {paginated.length > 0 && (
            <div className="flex items-center gap-3 px-4 py-2.5 card"
              style={{ borderColor: 'var(--border-2)', background: 'var(--surface-2)' }}>
              <Checkbox
                checked={paginated.every(c => selected.has(c.id))}
                indeterminate={paginated.some(c => selected.has(c.id)) && !paginated.every(c => selected.has(c.id))}
                onChange={togglePageAll}
              />
              <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                {selectedRows.length > 0 ? `${selectedRows.length} dipilih` : `${paginated.length} pelanggan di halaman ini`}
              </span>
            </div>
          )}

          {paginated.length === 0 ? (
            <div className="card py-12 text-center">
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Tidak ada pelanggan yang cocok.</p>
            </div>
          ) : finder ? (
            <FinderList label="Daftar pelanggan" style={finder} rows={paginated} rowKey={c => c.id} columns={customerColumns}
              rowState={c => ({ selected: selected.has(c.id) })}
              detail={c => openId === c.id ? <CustomerDetail c={c} /> : null} />
          ) : view === 'table' ? (
            <div className="card overflow-hidden" style={{ borderColor: 'var(--border-2)' }}>
              {paginated.map((c, idx) => {
                const isSelected = selected.has(c.id);
                const rowNum     = (safePage - 1) * (Number.isFinite(pageSize) ? pageSize : 0) + idx + 1;
                return (
                  <div key={c.id}
                    style={{
                      borderTop: idx > 0 ? '1px solid var(--border-2)' : undefined,
                      background: isSelected ? 'rgba(212,105,30,0.05)' : undefined,
                      transition: 'background 0.1s',
                    }}>
                    <div className="flex items-center gap-2 px-4 py-3.5">
                      <Checkbox checked={isSelected} onChange={() => toggleSelect(c.id)} />

                      <span className="text-[11px] font-bold tabular-nums flex-shrink-0 w-5 text-center"
                        style={{ color: 'var(--text-muted)' }}>
                        {rowNum}
                      </span>

                      <div className="w-10 h-10 rounded-xl flex-shrink-0 flex items-center justify-center font-bold text-xs"
                        style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }}>
                        {initials(c.name)}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-sm font-bold truncate" style={{ color: 'var(--text-primary)' }}>{c.name}</p>
                          {c.code && (
                            <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded"
                              style={{ background: 'var(--surface-2)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                              {c.code}
                            </span>
                          )}
                          <span className={`badge ${CUSTOMER_TYPE_MAP[c.type ?? 'personal'].cls} text-[10px]`}>
                            {CUSTOMER_TYPE_MAP[c.type ?? 'personal'].label}
                          </span>
                        </div>
                        <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                          {[c.phone, c.city].filter(Boolean).join(' · ') || '–'}
                        </p>
                      </div>

                      {renderCustomerActions(c)}
                    </div>

                    {openId === c.id && <CustomerDetail c={c} />}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {paginated.map(c => {
                const isDeleting = deletingId === c.id;
                const isSelected = selected.has(c.id);
                return (
                  <div key={c.id} className="card overflow-hidden relative"
                    style={{ outline: isSelected ? '2px solid var(--accent)' : undefined, outlineOffset: -2 }}>
                    <div className="absolute top-3 left-3 z-10 rounded-md p-0.5" style={{ background: 'var(--surface)' }}>
                      <Checkbox checked={isSelected} onChange={() => toggleSelect(c.id)} />
                    </div>

                    <div className="pt-8 pb-3 px-4 flex flex-col items-center text-center gap-1">
                      <div className="w-14 h-14 rounded-2xl flex-shrink-0 flex items-center justify-center font-bold text-base mb-1"
                        style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }}>
                        {initials(c.name)}
                      </div>
                      <p className="text-sm font-bold truncate max-w-full" style={{ color: 'var(--text-primary)' }}>{c.name}</p>
                      <div className="flex items-center gap-1 flex-wrap justify-center">
                        {c.code && (
                          <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded"
                            style={{ background: 'var(--surface-2)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                            {c.code}
                          </span>
                        )}
                        <span className={`badge ${CUSTOMER_TYPE_MAP[c.type ?? 'personal'].cls} text-[10px]`}>
                          {CUSTOMER_TYPE_MAP[c.type ?? 'personal'].label}
                        </span>
                      </div>
                      <p className="text-xs truncate max-w-full" style={{ color: 'var(--text-muted)' }}>
                        {c.phone}{c.city ? ` · ${c.city}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 px-4 py-2" style={{ borderTop: '1px solid var(--border-2)' }}>
                      <button onClick={() => setExpandedId(openId === c.id ? null : c.id)}
                        className="btn-ghost px-1.5 py-1.5 text-xs font-semibold flex items-center gap-1 flex-shrink-0">
                        Detail <ChevronRight size={12} style={{ transform: openId === c.id ? 'rotate(90deg)' : undefined, transition: 'transform 0.15s' }} />
                      </button>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <Tooltip label="Edit">
                          <button aria-label="Edit" onClick={() => openEdit(c)} className="btn-ghost p-1.5" style={{ color: 'var(--accent)' }}>
                            <Pencil size={12} />
                          </button>
                        </Tooltip>
                        <Tooltip label="Hapus">
                          <button onClick={() => del(c.id, c.name)} disabled={isDeleting}
                            className="btn-ghost p-1.5 disabled:opacity-30" style={{ color: 'var(--danger)' }}>
                            {isDeleting ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                          </button>
                        </Tooltip>
                      </div>
                    </div>

                    {openId === c.id && <CustomerDetail c={c} />}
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
                  {filtered.length} pelanggan · halaman {safePage} dari {totalPages}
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
                            style={safePage === n
                              ? { background: 'var(--accent)', color: '#fff' }
                              : { color: 'var(--text-secondary)', background: 'var(--surface)' }}>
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
              <div className="modal-icon">
                <Contact size={17} />
              </div>
              <div>
                <p className="modal-title">{isNew ? 'Tambah Pelanggan' : 'Edit Pelanggan'}</p>
                <p className="modal-subtitle">{isNew ? 'Simpan data pelanggan baru' : `Edit: ${editing.name}`}</p>
              </div>
            </div>
            <Tooltip label="Tutup" side="bottom">
              <button onClick={closeEdit} className="modal-close" aria-label="Tutup"><X size={14} /></button>
            </Tooltip>
          </div>

          <div className="modal-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <label className="field-label">Jenis Pelanggan</label>
                <div className="flex rounded-xl overflow-hidden border" style={{ borderColor: 'var(--border)' }}>
                  {(['personal', 'company'] as const).map(t => {
                    const T = CUSTOMER_TYPE_MAP[t].icon;
                    const active = (editing.type ?? 'personal') === t;
                    return (
                      <button key={t} type="button" onClick={() => setEditing({ ...editing, type: t })}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 transition-all"
                        style={{
                          height: 38, fontSize: 13, fontWeight: 600,
                          ...(active ? { background: 'var(--accent)', color: '#fff' } : { color: 'var(--text-muted)' }),
                        }}>
                        <T size={14} /> {CUSTOMER_TYPE_MAP[t].label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: 'flex', gap: 12 }}>
                <Field label={<>Kode {isNew ? '(otomatis)' : '(opsional)'}</>} style={{ width: 110, flexShrink: 0 }}>
                  <input
                    value={editing.code ?? ''}
                    onChange={e => setEditing({ ...editing, code: e.target.value })}
                    className="input"
                    placeholder="PLG001"
                    readOnly={isNew}
                    style={isNew ? { background: 'var(--surface-2)', color: 'var(--text-muted)', cursor: 'not-allowed' } : undefined}
                  />
                </Field>
                <Field label="Nama" required style={{ flex: 1 }}>
                  <input
                    value={editing.name}
                    onChange={e => setEditing({ ...editing, name: e.target.value })}
                    className="input"
                    placeholder="Nama pelanggan"
                    autoFocus
                  />
                </Field>
              </div>

              <Field label="No. HP / WhatsApp (opsional)">
                <input
                  value={editing.phone}
                  onChange={e => setEditing({ ...editing, phone: e.target.value })}
                  className="input"
                  placeholder="Contoh: 081234567890"
                />
              </Field>

              <Field label="Email (opsional)">
                <input
                  value={editing.email ?? ''}
                  onChange={e => setEditing({ ...editing, email: e.target.value })}
                  className="input"
                  placeholder="nama@email.com"
                />
              </Field>

              <div style={{ display: 'flex', gap: 12 }}>
                <Field label="Kota (opsional)" style={{ flex: 1 }}>
                  <input
                    value={editing.city ?? ''}
                    onChange={e => setEditing({ ...editing, city: e.target.value })}
                    className="input"
                    placeholder="Contoh: Bandung"
                  />
                </Field>
              </div>

              <Field label="Alamat (opsional)">
                <input
                  value={editing.address ?? ''}
                  onChange={e => setEditing({ ...editing, address: e.target.value })}
                  className="input"
                  placeholder="Alamat lengkap"
                />
              </Field>

              <Field label="Catatan (opsional)">
                <textarea
                  value={editing.notes ?? ''}
                  onChange={e => setEditing({ ...editing, notes: e.target.value })}
                  className="input"
                  style={{ resize: 'vertical', minHeight: 70 }}
                  placeholder="Catatan tambahan tentang pelanggan"
                />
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
              {saving ? 'Menyimpan…' : 'Simpan Pelanggan'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function CustomerDetail({ c }: { c: Customer }) {
  return (
    <div className="px-4 pb-4 pt-3 space-y-3" style={{ background: 'var(--surface-2)', borderTop: '1px solid var(--border-2)' }}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        {[
          { label: 'Kode', val: c.code },
          { label: 'Jenis', val: CUSTOMER_TYPE_MAP[c.type ?? 'personal'].label },
          { label: 'No. HP', val: c.phone },
          { label: 'Email', val: c.email },
          { label: 'Kota', val: c.city },
          { label: 'Bergabung', val: formatDate(c) },
        ].map((f, i) => (
          <div key={i} className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wide mb-0.5" style={{ color: 'var(--text-muted)' }}>{f.label}</p>
            <p className="text-xs font-medium break-words" style={{ color: 'var(--text-secondary)' }}>{f.val || '–'}</p>
          </div>
        ))}
        <div className="col-span-2 min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-wide mb-0.5" style={{ color: 'var(--text-muted)' }}>Alamat</p>
          <p className="text-xs font-medium break-words" style={{ color: 'var(--text-secondary)' }}>{c.address || '–'}</p>
        </div>
        {c.notes && (
          <div className="col-span-2 min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wide mb-0.5" style={{ color: 'var(--text-muted)' }}>Catatan</p>
            <p className="text-xs font-medium break-words" style={{ color: 'var(--text-secondary)' }}>{c.notes}</p>
          </div>
        )}
      </div>
    </div>
  );
}
