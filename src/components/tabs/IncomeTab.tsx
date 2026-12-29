'use client';

import BulkBar from '@/components/BulkBar';
import { useState, useEffect, useRef, useContext } from 'react';
import EmptyAddCard from '@/components/EmptyAddCard';
import {
  Coins, Plus, Pencil, Trash2, X, Check, Loader2, Search,
  ChevronLeft, ChevronRight, TrendingUp, CalendarDays, Wallet,
  ShoppingCart, Globe, Store, Lock,
} from 'lucide-react';
import { ExcelIcon, PdfIcon } from '@/components/FileTypeIcons';
import ExcelJS from 'exceljs';
import { pdf } from '@react-pdf/renderer';
import GenericTablePDF from '@/lib/pdf/GenericTablePDF';
import { useStoreHeader } from '@/lib/pdf/useStoreHeader';
import { useViewMode } from '@/lib/useViewMode';
import { ListChromeContext, useFinderList } from '@/lib/ListChromeContext';
import FinderList, { type FinderColumn } from '@/components/FinderList';
import { useWindowSections } from '@/lib/WindowSectionsContext';
import SectionFilterControls from '@/components/tabs/SectionFilterControls';
import { buildLedgerGroups, ledgerActiveId, ledgerActiveLabel, ledgerCategoryOf, ledgerPick, LEDGER_NONE_CATEGORY } from '@/components/tabs/ledgerSections';
import ViewToggle from '@/components/ViewToggle';
import FilterSelect from '@/components/FilterSelect';
import PageSizeSelect from '@/components/PageSizeSelect';
import SearchSelect from '@/components/SearchSelect';
import NumberInput from '@/components/NumberInput';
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
import { useBumpData, useOnDataRevision } from '@/lib/data-sync';

const INCOME_CATEGORIES = ['Penjualan Lain', 'Komisi', 'Refund/Retur Diterima', 'Bunga Bank', 'Klaim Asuransi', 'Lainnya'];


function todayISO() {
  return toISO(new Date());
}

function toISO(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ─── Periode — sama seperti pemilih periode di Laporan Keuangan ───────────────
type PeriodKey = 'today' | '7d' | '30d' | 'month' | 'year' | 'custom';
const PERIOD_OPTIONS: { id: PeriodKey; label: string }[] = [
  { id: 'today', label: 'Hari Ini' },
  { id: '7d',    label: '7 Hari' },
  { id: '30d',   label: '30 Hari' },
  { id: 'month', label: 'Bulan Ini' },
  { id: 'year',  label: 'Tahun Ini' },
  { id: 'custom', label: 'Custom' },
];

function periodRange(period: PeriodKey, customFrom: string, customTo: string): { from: string; to: string } {
  const now = new Date();
  const today = toISO(now);
  switch (period) {
    case 'today': return { from: today, to: today };
    case '7d': { const d = new Date(now); d.setDate(d.getDate() - 6); return { from: toISO(d), to: today }; }
    case '30d': { const d = new Date(now); d.setDate(d.getDate() - 29); return { from: toISO(d), to: today }; }
    // Bulan/tahun kalender penuh (bukan dipotong sampai hari ini) — sama seperti src/lib/period.ts,
    // supaya entri bertanggal setelah hari ini (mis. sewa yang dicatat di muka) tetap muncul.
    case 'month': { const d = new Date(now.getFullYear(), now.getMonth(), 1); const end = new Date(now.getFullYear(), now.getMonth() + 1, 0); return { from: toISO(d), to: toISO(end) }; }
    case 'year': { const d = new Date(now.getFullYear(), 0, 1); const end = new Date(now.getFullYear(), 11, 31); return { from: toISO(d), to: toISO(end) }; }
    case 'custom': return { from: customFrom || today, to: customTo || today };
  }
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

// `auto` menandai baris yang bukan entri manual — hasil sinkronisasi dari data yang sudah ada
// di menu Pesanan (kasir/online) & Mitra (rekap konsinyasi), supaya menu ini menampilkan SEMUA
// uang masuk, bukan cuma pemasukan lain-lain. Baris `auto` read-only (edit/hapus lewat sumbernya).
type AutoSource = 'kasir' | 'online' | 'konsinyasi';

interface IncomeItem { description: string; amount: number }

interface Income {
  id: string; category: string; description: string; amount: number; date: string; note: string;
  items?: IncomeItem[];
  createdAt?: { seconds: number };
  auto?: AutoSource;
  walletId?: string | null;
}

interface OrderForIncome {
  id: string; invoiceNo?: string; customerName?: string; total?: number;
  source?: 'kasir' | 'portal'; status?: string; paymentStatus?: 'lunas' | 'belum_lunas';
  createdAt?: { seconds: number } | null;
  walletId?: string | null;
}
interface RecapForIncome {
  id: string; locationName?: string; totalRevenue?: number;
  paymentStatus?: 'lunas' | 'belum_lunas'; createdAt?: { seconds: number } | null;
  walletId?: string | null;
}

const AUTO_ICON: Record<AutoSource, typeof ShoppingCart> = { kasir: ShoppingCart, online: Globe, konsinyasi: Store };
function AutoAvatar({ source, size = 16 }: { source: AutoSource; size?: number }) {
  const Icon = AUTO_ICON[source];
  return <Icon size={size} />;
}
const AUTO_LOCK_MESSAGE: Record<AutoSource, string> = {
  kasir: 'Ini penjualan kasir — edit/hapus dari menu Pesanan.',
  online: 'Ini pesanan online — edit/hapus dari menu Pesanan.',
  konsinyasi: 'Ini rekap konsinyasi — edit/hapus dari menu Mitra.',
};

type IncomeItemForm = { description: string; amount: string };
const emptyItem = (): IncomeItemForm => ({ description: '', amount: '' });

type IncomeForm = { category: string; categoryCustom: string; items: IncomeItemForm[]; date: string; note: string; walletId: string };
const emptyForm = (): IncomeForm => ({ category: 'Penjualan Lain', categoryCustom: '', items: [emptyItem()], date: todayISO(), note: '', walletId: '' });

export default function IncomeTab({ creds }: { creds: string }) {
  const toast   = useToast();
  const confirm = useConfirm();
  const headers = { 'x-admin-auth': creds };
  const bumpData = useBumpData();
  const inChrome = useContext(ListChromeContext) !== null;
  const storeHeader = useStoreHeader(creds);
  const wallets = useWallets(creds);
  const [walletBalances, refetchBalances] = useWalletBalances(creds, wallets);
  const walletOptions = activeWalletOptions(wallets, walletBalances);

  // Badge nama dompet di daftar (kosong bila transaksi tanpa dompet / dompet tidak ditemukan).
  const walletBadge = (walletId?: string | null) => {
    const w = walletId ? wallets.find(x => x.id === walletId) : undefined;
    return w ? <span className="badge badge-gray text-[10px] inline-flex items-center gap-1" title="Dompet"><Wallet size={10} aria-hidden="true" />{w.name}</span> : null;
  };
  const walletNameOf = (walletId?: string | null) => (walletId ? wallets.find(x => x.id === walletId)?.name ?? '' : '');

  const [income,      setIncome]      = useState<Income[]>([]);
  const [loading,     setLoading]     = useState(true);
  const [expandedId,  setExpandedId]  = useState<string | null>(null);
  const [historyId,  setHistoryId]  = useState<string | null>(null);
  const toggleHistory = (id: string) => setHistoryId(cur => cur === id ? null : id);
  const [search,      setSearch]      = useState('');
  const [categoryFilter, setCategoryFilter] = useState('semua');
  const [walletFilter, setWalletFilter] = useState('semua'); // 'semua' | 'tanpa' (tanpa dompet) | id dompet
  const [page,        setPage]        = useState(1);
  const [pageSize,    setPageSize]    = useState(10);
  const [view, setView] = useViewMode('income');
  const finder = useFinderList(view);
  const [selected,    setSelected]    = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const [period,     setPeriod]     = useState<PeriodKey>('month');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo,   setCustomTo]   = useState('');
  const { from, to } = periodRange(period, customFrom, customTo);

  const [editing,    setEditing]    = useState<{ id: string } & IncomeForm | null>(null);
  useBalanceRefresh(!!editing, refetchBalances);
  const [isNew,      setIsNew]      = useState(false);
  const [saving,     setSaving]     = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error,      setError]      = useState('');
  const [exporting,  setExporting]  = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Generasi request — dua fetch untuk periode berbeda bisa tumpang tindih (klik cepat ganti
  // filter sebelum respons pertama selesai), dan tidak ada jaminan urutan respons sama dengan
  // urutan request dikirim. Tanpa penjaga ini, respons periode LAMA yang kebetulan datang
  // belakangan bisa menimpa data periode BARU yang sudah lebih dulu tampil.
  const loadIdRef = useRef(0);
  // Muat ulang senyap punya nomor SENDIRI (lihat ExpensesTab): tidak membuat muat awal yang berjalan jadi usang sehingga spinner tersangkut.
  const silentIdRef = useRef(0);
  const load = async (silent = false) => {
    const myLoadId = silent ? loadIdRef.current : ++loadIdRef.current;
    const mySilentId = silent ? ++silentIdRef.current : 0;
    if (!silent) setLoading(true);
    // from/to non-kosong juga otomatis bypass limit 50 default di /api/orders & /api/consignment/recap.
    const qs = `from=${from}&to=${to}`;
    const [iRes, oRes, rRes] = await Promise.all([
      fetch(`${API}/api/income?${qs}`, { headers }),
      fetch(`${API}/api/orders?${qs}`, { headers }),
      fetch(`${API}/api/consignment/recap?${qs}`, { headers }),
    ]);
    if (myLoadId !== loadIdRef.current) return; // request lain (lebih baru) sudah menggantikan ini
    // Muat ulang senyap (dipicu tab lain): bila ada endpoint gagal, pertahankan daftar yang sudah tampil.
    if (silent && (mySilentId !== silentIdRef.current || !(iRes.ok && oRes.ok && rRes.ok))) return;
    const manual: Income[] = iRes.ok ? (await iRes.json() as { income: Income[] }).income : [];
    const orders: OrderForIncome[] = oRes.ok ? (await oRes.json() as { orders: OrderForIncome[] }).orders : [];
    const recaps: RecapForIncome[] = rRes.ok ? (await rRes.json() as { recaps: RecapForIncome[] }).recaps : [];

    // Sama persis dengan definisi "uang masuk terhitung" di Laporan Keuangan — pesanan yang
    // belum dikonfirmasi ('baru' — online atau kasir berisi item "Buka PO"), belum lunas,
    // atau dibatalkan tidak ikut dihitung.
    const countedOrders = orders.filter(o =>
      (o.status !== 'baru') && o.paymentStatus !== 'belum_lunas' && o.status !== 'dibatalkan');
    const countedRecaps = recaps.filter(r => r.paymentStatus !== 'belum_lunas');
    const dateOf = (c?: { seconds: number } | null) => c?.seconds ? new Date(c.seconds * 1000).toLocaleDateString('en-CA') : todayISO();

    const fromOrders: Income[] = countedOrders.map(o => ({
      id: `order-${o.id}`,
      category: o.source === 'portal' ? 'Penjualan Online' : 'Penjualan Kasir',
      description: `${o.source === 'portal' ? 'Online' : 'Kasir'} - ${o.invoiceNo || o.customerName || ''}`,
      amount: o.total ?? 0, date: dateOf(o.createdAt),
      note: `Otomatis dari pesanan ${o.source === 'portal' ? 'online' : 'kasir'}${o.invoiceNo ? ` (Invoice ${o.invoiceNo})` : ''}${o.customerName ? ` — ${o.customerName}` : ''}.`,
      auto: o.source === 'portal' ? 'online' : 'kasir',
      walletId: o.walletId ?? null,
      createdAt: o.createdAt ?? undefined,
    }));
    const fromRecaps: Income[] = countedRecaps.map(r => ({
      id: `recap-${r.id}`,
      category: 'Pendapatan Konsinyasi',
      description: `Konsinyasi - ${r.locationName ?? ''}`,
      amount: r.totalRevenue ?? 0, date: dateOf(r.createdAt),
      note: `Otomatis dari rekap konsinyasi${r.locationName ? ` di ${r.locationName}` : ''}.`,
      auto: 'konsinyasi',
      walletId: r.walletId ?? null,
      createdAt: r.createdAt ?? undefined,
    }));

    setIncome([...manual, ...fromOrders, ...fromRecaps]);
    setLoading(false);
  };
  // Kosongkan pilihan saat periode diganti — baris periode lama tidak terlihat lagi, jadi jangan sampai
  // ikut terhapus lewat bulk delete (atau bikin jumlah "dipilih" beda dengan yang diexport).
  useEffect(() => { setSelected(new Set()); load(); }, [period, customFrom, customTo]); // eslint-disable-line react-hooks/exhaustive-deps
  // Mode jendela: pembayaran/penerimaan di tab lain (mis. setoran lapak menulis pemasukan) mem-bump 'wallets' -> daftar pemasukan periode aktif
  // dimuat ulang senyap (tanpa spinner penuh, filter/form tidak tersentuh). Bump milik IncomeTab sendiri dilewati.
  useOnDataRevision('wallets', () => { load(true).catch(() => {}); }, 'income-tab');

  const openNew = () => { setEditing({ id: '', ...emptyForm() }); setIsNew(true); setError(''); };
  const openEdit = (i: Income) => {
    if (i.auto) { toast.error(AUTO_LOCK_MESSAGE[i.auto]); return; }
    const known = INCOME_CATEGORIES.includes(i.category);
    const items = i.items && i.items.length > 0
      ? i.items.map(it => ({ description: it.description, amount: String(it.amount) }))
      : [{ description: i.description, amount: String(i.amount) }];
    setEditing({
      id: i.id, category: known ? i.category : 'Lainnya', categoryCustom: known ? '' : i.category,
      items, date: i.date, note: i.note, walletId: i.walletId ?? '',
    });
    setIsNew(false); setError('');
  };
  const closeEdit = () => { setEditing(null); setIsNew(false); setError(''); };

  const addItem    = () => setEditing(e => e ? { ...e, items: [...e.items, emptyItem()] } : e);
  const removeItem = (idx: number) => setEditing(e => e ? { ...e, items: e.items.filter((_, i) => i !== idx) } : e);
  const updateItem = (idx: number, patch: Partial<IncomeItemForm>) =>
    setEditing(e => e ? { ...e, items: e.items.map((it, i) => i === idx ? { ...it, ...patch } : it) } : e);

  const save = async () => {
    if (!editing) return;
    const finalCategory = editing.category === 'Lainnya' && editing.categoryCustom.trim() ? editing.categoryCustom.trim() : editing.category;
    const items = editing.items.map(it => ({ description: it.description.trim(), amount: parseFloat(it.amount) || 0 }));
    if (items.some(it => !it.description)) { setError('Keterangan tiap item wajib diisi.'); return; }
    if (items.some(it => it.amount <= 0)) { setError('Jumlah tiap item harus lebih dari 0.'); return; }
    if (!editing.date) { setError('Tanggal wajib diisi.'); return; }
    if (!editing.walletId) { setError('Dompet tujuan wajib dipilih.'); return; }
    setSaving(true); setError('');
    const amountNum   = items.reduce((s, it) => s + it.amount, 0);
    const description = items.map(it => it.description).join(', ');
    const payload = { category: finalCategory, description, amount: amountNum, items, date: editing.date, note: editing.note, walletId: editing.walletId };
    const r = isNew
      ? await fetch(`${API}/api/income`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      : await fetch(`${API}/api/income/${editing.id}`, { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (r.ok) {
      await load(); bumpData('wallets', 'income-tab');
      refetchBalances();
      closeEdit();
      toast.success(isNew ? 'Pemasukan berhasil dicatat.' : 'Pemasukan berhasil diperbarui.');
    } else {
      toast.error('Gagal menyimpan pemasukan.');
      setError('Gagal menyimpan pemasukan.');
    }
    setSaving(false);
  };

  const del = async (i: Income) => {
    if (i.auto) { toast.error(AUTO_LOCK_MESSAGE[i.auto]); return; }
    if (!await confirm({ message: `Hapus pemasukan "${i.description}"? Tindakan ini tidak bisa dibatalkan.`, danger: true })) return;
    setDeletingId(i.id);
    const r = await fetch(`${API}/api/income/${i.id}`, { method: 'DELETE', headers });
    if (r.ok) {
      await load(); bumpData('wallets', 'income-tab');
      refetchBalances();
      setSelected(s => { const n = new Set(s); n.delete(i.id); return n; });
      toast.success('Pemasukan berhasil dihapus.');
    } else {
      const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
      toast.error(d.error ?? 'Gagal menghapus pemasukan.');
    }
    setDeletingId(null);
  };

  const bulkDelete = async () => {
    if (selectedRows.length === 0) return;
    if (!await confirm({ message: `Hapus ${selectedRows.length} pemasukan yang dipilih? Tindakan ini tidak bisa dibatalkan.`, danger: true })) return;
    setBulkDeleting(true);
    const r = await fetch(`${API}/api/income/bulk-delete`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: selectedRows.map(r => r.id) }),
    });
    if (r.ok) {
      const d = await r.json() as { deleted: number };
      await load(); bumpData('wallets', 'income-tab');
      refetchBalances();
      setSelected(new Set());
      toast.success(`${d.deleted} pemasukan berhasil dihapus.`);
    } else {
      const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
      toast.error(d.error ?? 'Gagal menghapus pemasukan yang dipilih.');
    }
    setBulkDeleting(false);
  };

  const toggleSelect = (id: string) => {
    if (income.find(i => i.id === id)?.auto) return;
    setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  };

  // ── Ringkasan (sesuai periode terpilih) ───────────────────────
  const periodLabel = PERIOD_OPTIONS.find(p => p.id === period)?.label ?? '';
  const totalPeriode = income.reduce((s, i) => s + i.amount, 0);
  // Rata-rata dihitung sampai hari ini (bukan sampai akhir bulan/tahun) supaya angkanya tidak
  // mengecil karena hari-hari yang belum lewat.
  const avgTo        = to < toISO(new Date()) ? to : toISO(new Date());
  const daysInRange  = Math.max(1, Math.round((new Date(`${avgTo}T00:00:00`).getTime() - new Date(`${from}T00:00:00`).getTime()) / 86400000) + 1);
  const avgPerDay    = totalPeriode / daysInRange;

  const categoryOptions = [
    { value: 'semua', label: 'Semua Kategori' },
    ...[...new Set([...INCOME_CATEGORIES, ...income.map(i => i.category)])].map(c => ({ value: c, label: c })),
    ...(inChrome && income.some(r => !r.category) ? [{ value: LEDGER_NONE_CATEGORY, label: 'Tanpa kategori' }] : []),
  ];

  const walletFilterOptions = [
    { value: 'semua', label: 'Semua Dompet' },
    ...wallets.map(w => ({ value: w.id, label: w.isActive ? w.name : `${w.name} (nonaktif)` })),
    { value: 'tanpa', label: 'Tanpa Dompet' },
  ];

  const filtered = income
    .filter(i => {
      const matchCat = ledgerCategoryOf(i, categoryFilter);
      const matchWallet = walletFilter === 'semua' || (walletFilter === 'tanpa' ? !i.walletId : i.walletId === walletFilter);
      const matchQ = !search
        || i.description.toLowerCase().includes(search.toLowerCase())
        || i.category.toLowerCase().includes(search.toLowerCase())
        || (i.note ?? '').toLowerCase().includes(search.toLowerCase());
      return matchCat && matchWallet && matchQ;
    })
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage   = Math.min(page, totalPages);
  const paginated  = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const goPage     = (p: number) => setPage(Math.max(1, Math.min(p, totalPages)));
  const resetPage  = () => setPage(1);

  // Isi menu di sidebar jendela: Kategori/Dompet dari data periode termuat (pemasukan dimuat per periode tanpa batas jumlah, jadi hitungannya utuh).
  // Berbagi state dengan filter header; sidebar mengendalikan satu filter. Memilih/bersih filter mengosongkan seleksi.
  const sectionActive = ledgerActiveId(categoryFilter, walletFilter);
  const sectionGroups = buildLedgerGroups({ rows: income, loaded: !loading, categories: categoryOptions.filter(o => o.value !== 'semua' && o.value !== LEDGER_NONE_CATEGORY).map(o => o.value), wallets, catFilter: categoryFilter, walletFilter, allLabel: 'Semua pemasukan' });
  const sectionLabel = ledgerActiveLabel(categoryFilter, walletFilter, wallets, 'pemasukan');
  const pickSection = (id: string) => {
    const next = ledgerPick(id);
    if (!next) return;
    setCategoryFilter(next[0]); setWalletFilter(next[1]); setSelected(new Set()); resetPage();
  };
  const selectedRows = filtered.filter(r => selected.has(r.id));
  const sections = useWindowSections({
    label: 'Filter Pemasukan', groups: sectionGroups, activeId: sectionActive === 'both' ? null : sectionActive, onSelect: pickSection,
    title: sectionActive === 'all' ? undefined : sectionLabel,
    statusText: loading ? undefined : `${filtered.length} dari ${income.length} pemasukan${selectedRows.length > 0 ? ` · ${selectedRows.length} dipilih` : ''}`,
  });

  const togglePageAll = () => {
    const pageIds     = paginated.filter(i => !i.auto).map(i => i.id);
    const allSelected = pageIds.length > 0 && pageIds.every(id => selected.has(id));
    setSelected(s => {
      const n = new Set(s);
      if (allSelected) pageIds.forEach(id => n.delete(id));
      else             pageIds.forEach(id => n.add(id));
      return n;
    });
  };

  const exportExcel = async (rows: Income[], label: string) => {
    if (rows.length === 0) { toast.error('Tidak ada pemasukan untuk diexport.'); return; }
    setExporting(true);
    try {
      const wb = new ExcelJS.Workbook();
      wb.creator = 'Cemilan Teh Risma Admin';
      wb.created = new Date();
      const ws = wb.addWorksheet('Pemasukan');
      ws.columns = [
        { key: 'tgl', width: 16 }, { key: 'kat', width: 18 }, { key: 'ket', width: 32 },
        { key: 'dompet', width: 22 }, { key: 'jml', width: 18 }, { key: 'catatan', width: 32 },
      ];

      ws.mergeCells(1, 1, 1, 6);
      const t = ws.getCell(1, 1);
      t.value = 'DAFTAR PEMASUKAN LAIN-LAIN — CEMILAN TEH RISMA';
      t.font = { bold: true, size: 15, color: { argb: 'FFFFFFFF' } };
      t.alignment = { horizontal: 'center', vertical: 'middle' };
      t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC96018' } };
      ws.getRow(1).height = 28;

      ws.mergeCells(2, 1, 2, 6);
      const s = ws.getCell(2, 1);
      s.value = `${rows.length} pemasukan (${label})`;
      s.font = { italic: true, size: 10, color: { argb: 'FF6B7280' } };
      s.alignment = { horizontal: 'center', vertical: 'middle' };
      s.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF2E9' } };
      ws.getRow(2).height = 20;

      const headerRow = ws.getRow(3);
      ['Tanggal', 'Kategori', 'Keterangan', 'Dompet', 'Jumlah', 'Catatan'].forEach((h, i) => { headerRow.getCell(i + 1).value = h; });
      headerRow.height = 24;
      headerRow.eachCell(cell => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8821A' } };
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      });
      ws.views = [{ state: 'frozen', ySplit: 3 }];

      rows.forEach((i, idx) => {
        const rowNum = 4 + idx;
        const row = ws.getRow(rowNum);
        row.getCell(1).value = formatDateDisplay(i.date);
        row.getCell(2).value = i.category;
        row.getCell(3).value = i.description;
        row.getCell(4).value = walletNameOf(i.walletId);
        row.getCell(5).value = i.amount;
        row.getCell(5).numFmt = '"Rp"#,##0';
        row.getCell(6).value = i.note ?? '';
        row.eachCell(cell => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: idx % 2 === 0 ? 'FFFFF7ED' : 'FFFFFFFF' } };
          cell.border = { top: { style: 'thin', color: { argb: 'FFE5E7EB' } }, bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } }, left: { style: 'thin', color: { argb: 'FFE5E7EB' } }, right: { style: 'thin', color: { argb: 'FFE5E7EB' } } };
        });
      });

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pemasukan-${todayISO()}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Berhasil export ${rows.length} pemasukan ke Excel.`);
    } finally { setExporting(false); }
  };

  const exportPdf = async (rows: Income[], label: string) => {
    if (rows.length === 0) { toast.error('Tidak ada pemasukan untuk diexport.'); return; }
    setExportingPdf(true);
    try {
      const blob = await pdf(
        <GenericTablePDF
          store={storeHeader}
          data={{
            title: 'PEMASUKAN LAIN-LAIN',
            label,
            generatedAt: new Date().toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
            columns: [
              { header: 'Tanggal', width: '12%' },
              { header: 'Kategori', width: '14%' },
              { header: 'Keterangan', width: '24%' },
              { header: 'Dompet', width: '16%' },
              { header: 'Jumlah', width: '16%', align: 'right', bold: true },
              { header: 'Catatan', width: '18%' },
            ],
            rows: rows.map(i => [formatDateDisplay(i.date), i.category, i.description, walletNameOf(i.walletId) || '-', formatRp(i.amount), i.note || '']),
          }}
        />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pemasukan-${todayISO()}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Berhasil export ${rows.length} pemasukan ke PDF.`);
    } catch {
      toast.error('Gagal membuat file PDF.');
    } finally { setExportingPdf(false); }
  };

  if (loading) return <PageLoader />;

  // Kolom daftar Finder/Explorer (jendela desktop berchrome, tampilan Tabel). Handler/aksi sama dengan baris lama.
  // Info penting (tanggal, kategori, dompet, jumlah) tidak ada yang bergantung pada kolom hideBelow: tidak ada kolom yang disembunyikan,
  // total lebar minimum ~544px (<560px); kategori + dompet ada di baris kedua sel Keterangan.
  const rowColumns: FinderColumn<Income>[] = [
    { key: 'sel', srLabel: 'Pilih', width: '24px', cell: r => r.auto
      ? <Lock size={13} role="img" aria-label="Otomatis dari pesanan/rekap; tidak dapat dipilih" style={{ color: 'var(--text-muted)' }} />
      : <Checkbox checked={selected.has(r.id)} onChange={() => toggleSelect(r.id)} label={`Pilih pemasukan ${r.description} (${r.date})`} /> },
    { key: 'desc', header: 'Keterangan', width: 'minmax(160px, 1fr)', cell: r => (
      <div className="flex items-center gap-2 min-w-0">
        {/* Ikon tile seperti tampilan Klasik; hanya hiasan, disembunyikan di daftar sempit (<=560px) agar teks tetap lega. */}
        <span className="w-7 h-7 rounded-lg flex-shrink-0 flex items-center justify-center @max-[560px]/fl:hidden" aria-hidden="true" style={{ background: 'var(--success-bg)', color: 'var(--success)' }}>
          {r.auto ? <AutoAvatar source={r.auto} size={14} /> : <Coins size={14} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1 min-w-0">
            <span className="font-semibold truncate min-w-0" title={r.description}>{r.description}</span>
            {r.auto && <span className="badge badge-blue text-[10px] flex-shrink-0">Otomatis</span>}
          </div>
          <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {r.category || '–'}{walletNameOf(r.walletId) ? ` · ${walletNameOf(r.walletId)}` : ''}
          </div>
        </div>
      </div>
    ) },
    { key: 'date', header: 'Tanggal', width: '96px', cell: r => <span title={formatDateDisplay(r.date, r.createdAt)} style={{ color: 'var(--text-muted)' }}>{formatDateDisplay(r.date)}</span> },
    { key: 'amount', header: 'Jumlah', width: '100px', align: 'right', cell: r => <span className="font-bold tabular" style={{ color: 'var(--success)' }}>+{formatRp(r.amount)}</span> },
    { key: 'act', srLabel: 'Aksi', width: '112px', cell: r => (
      <div className="flex items-center gap-0.5">
        {!r.auto && (
          <>
            <Tooltip label="Edit">
              <button aria-label="Edit" onClick={() => openEdit(r)} className="btn-ghost" style={{ color: 'var(--accent)' }}><Pencil size={13} /></button>
            </Tooltip>
            <Tooltip label="Hapus">
              <button aria-label="Hapus" onClick={() => del(r)} disabled={deletingId === r.id} className="btn-ghost disabled:opacity-30" style={{ color: 'var(--danger)' }}>
                {deletingId === r.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
              </button>
            </Tooltip>
          </>
        )}
        {r.note && (
          <Tooltip label="Catatan">
            <button aria-label="Catatan" aria-expanded={expandedId === r.id} onClick={() => setExpandedId(expandedId === r.id ? null : r.id)} className="btn-ghost">
              <ChevronRight size={13} style={{ transform: expandedId === r.id ? 'rotate(90deg)' : undefined, transition: 'transform 0.15s' }} />
            </button>
          </Tooltip>
        )}
        <RecordHistoryButton open={historyId === r.id} onToggle={() => toggleHistory(r.id)} />
      </div>
    ) },
  ];

  return (
    <div className="p-4 lg:p-6 space-y-5">

      {/* Ringkasan */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          { icon: <TrendingUp   size={16} />, label: `Pemasukan ${periodLabel}`, val: formatRp(totalPeriode), color: 'var(--success)', bg: 'var(--success-bg)' },
          { icon: <CalendarDays size={16} />, label: 'Rata-rata / Hari', val: formatRp(avgPerDay), color: 'var(--accent)', bg: 'var(--accent-bg)' },
          { icon: <Wallet       size={16} />, label: 'Jumlah Transaksi', val: String(income.length), color: 'var(--text-secondary)', bg: 'var(--surface-2)' },
        ].map((c, i) => (
          <div key={i} className="card p-4 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: c.bg, color: c.color }}>
              {c.icon}
            </div>
            <div>
              <p className="text-lg font-extrabold tabular leading-none" style={{ color: c.color }}>{c.val}</p>
              <p className="text-[11px] font-medium mt-1" style={{ color: 'var(--text-muted)' }}>{c.label}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Pemilih periode */}
      <div className="flex flex-wrap items-center gap-2">
        {PERIOD_OPTIONS.map(p => (
          <button key={p.id} onClick={() => { setPeriod(p.id); resetPage(); }}
            className="px-3.5 py-2 rounded-xl text-xs font-bold transition-all"
            style={period === p.id ? { background: 'linear-gradient(135deg,#E8821A,#C96018)', color: 'white' } : { background: 'var(--surface-2)', color: 'var(--text-muted)' }}>
            {p.label}
          </button>
        ))}
        {period === 'custom' && (
          <div className="flex items-center gap-2">
            <DateInput value={customFrom} onChange={v => { setCustomFrom(v); resetPage(); }} height={36} />
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>s/d</span>
            <DateInput value={customTo} onChange={v => { setCustomTo(v); resetPage(); }} height={36} />
          </div>
        )}
      </div>

      {/* Header: search + actions in one row */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        {income.length > 0 && !sections.inSidebar && (
          <div className="w-full sm:w-[200px] flex-shrink-0">
            <FilterSelect
              value={categoryFilter}
              onChange={v => { setCategoryFilter(v); setSelected(new Set()); resetPage(); }}
              height={HEADER_BTN_H}
              searchPlaceholder="Cari kategori…"
              options={categoryOptions}
            />
          </div>
        )}
        {income.length > 0 && wallets.length > 0 && !sections.inSidebar && (
          <div className="w-full sm:w-[200px] flex-shrink-0">
            <FilterSelect
              value={walletFilter}
              onChange={v => { setWalletFilter(v); setSelected(new Set()); resetPage(); }}
              height={HEADER_BTN_H}
              searchPlaceholder="Cari dompet…"
              options={walletFilterOptions}
            />
          </div>
        )}
        <div className="flex flex-row items-center gap-2 sm:gap-3 sm:flex-1">
          {income.length > 0 && (
            <div className="relative flex-1 min-w-0">
              <Search size={14} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
              <input
                value={search}
                onChange={e => { setSearch(e.target.value); setSelected(new Set()); resetPage(); }}
                className="input text-sm w-full"
                style={{ paddingLeft: 38, height: HEADER_BTN_H }}
                placeholder="Cari keterangan, kategori, atau catatan…"
              />
            </div>
          )}
          <div className="flex items-center gap-2 sm:justify-end flex-shrink-0">
            {income.length > 0 && (
              <Tooltip label="Export Excel">
                <button onClick={() => exportExcel(filtered, 'sesuai filter')} disabled={exporting} aria-label="Export Excel"
                  className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                  {exporting ? <Loader2 size={14} className="animate-spin" /> : <ExcelIcon size={14} />}
                </button>
              </Tooltip>
            )}
            {income.length > 0 && (
              <Tooltip label="Export PDF">
                <button onClick={() => exportPdf(filtered, 'sesuai filter')} disabled={exportingPdf} aria-label="Export PDF"
                  className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                  {exportingPdf ? <Loader2 size={14} className="animate-spin" /> : <PdfIcon size={14} />}
                </button>
              </Tooltip>
            )}
            {income.length > 0 && <ViewToggle mode={view} onChange={setView} height={HEADER_BTN_H} />}
            <button aria-label="Catat Pemasukan" onClick={openNew} className="btn-primary text-xs flex-shrink-0" style={{ height: HEADER_BTN_H }}>
              <Plus size={13} /> <span className="hidden sm:inline">Catat Pemasukan</span>
            </button>
          </div>
        </div>
      </div>

      {/* Chip filter (jendela chrome saja); inSidebar=true agar hanya chip: kontrol header asli muncul sendiri saat sidebar tersembunyi */}
      <SectionFilterControls inChrome={inChrome} inSidebar groups={sectionGroups} activeId={sectionActive} onSelect={pickSection}
        selectLabel="Filter" activeLabel={sectionLabel} />

      {income.length === 0 ? (
        <EmptyAddCard label="Tambah Pemasukan" onClick={openNew} />
      ) : (
        <>
          {paginated.length > 0 && (() => {
            const selectableIds = paginated.filter(i => !i.auto).map(i => i.id);
            return (
              <div className="flex items-center gap-3 px-4 py-2.5 card" style={{ borderColor: 'var(--border-2)', background: 'var(--surface-2)' }}>
                <Checkbox
                  checked={selectableIds.length > 0 && selectableIds.every(id => selected.has(id))}
                  indeterminate={selectableIds.some(id => selected.has(id)) && !selectableIds.every(id => selected.has(id))}
                  onChange={togglePageAll}
                  label={finder ? 'Pilih semua di halaman ini' : undefined}
                />
                <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                  {selectedRows.length > 0 ? `${selectedRows.length} dipilih` : `${paginated.length} pemasukan di halaman ini`}
                </span>
              </div>
            );
          })()}

          {paginated.length === 0 ? (
            <div className="card py-12 text-center">
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Tidak ada pemasukan yang cocok.</p>
            </div>
          ) : finder ? (
            <FinderList label="Daftar pemasukan" style={finder} rows={paginated} rowKey={r => r.id} columns={rowColumns}
              rowState={r => ({ selected: selected.has(r.id) })}
              detail={r => (expandedId === r.id && r.note) || historyId === r.id ? (
                <>
                  {expandedId === r.id && r.note && (
                    <div className="px-4 pb-4 pt-2" style={{ background: 'var(--surface-2)' }}>
                      <p className="text-[10px] font-semibold uppercase tracking-wide mb-0.5" style={{ color: 'var(--text-muted)' }}>Catatan</p>
                      <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{r.note}</p>
                    </div>
                  )}
                  {historyId === r.id && <RecordHistoryPanel creds={creds} entity="income" entityId={r.id} />}
                </>
              ) : null} />
          ) : view === 'table' ? (
            <div className="card overflow-hidden" style={{ borderColor: 'var(--border-2)' }}>
              {paginated.map((i, idx) => {
                const isDeleting = deletingId === i.id;
                const isSelected = selected.has(i.id);
                return (
                  <div key={i.id} style={{ borderTop: idx > 0 ? '1px solid var(--border-2)' : undefined, background: isSelected ? 'rgba(212,105,30,0.05)' : undefined, transition: 'background 0.1s' }}>
                    <div className="flex items-center gap-2 px-4 py-3.5">
                      {i.auto
                        ? <Lock size={13} style={{ color: 'var(--text-muted)', flexShrink: 0, width: 18 }} />
                        : <Checkbox checked={isSelected} onChange={() => toggleSelect(i.id)} />}
                      <div className="w-10 h-10 rounded-xl flex-shrink-0 flex items-center justify-center" style={{ background: 'var(--success-bg)', color: 'var(--success)' }}>
                        {i.auto ? <AutoAvatar source={i.auto} /> : <Coins size={16} />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-sm font-bold truncate" style={{ color: 'var(--text-primary)' }}>{i.description}</p>
                          <span className="badge badge-gray text-[10px]">{i.category}</span>
{walletBadge(i.walletId)}
                          {i.auto && <span className="badge badge-blue text-[10px]">Otomatis</span>}
                        </div>
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{formatDateDisplay(i.date, i.createdAt)}</p>
                      </div>
                      <span className="text-sm font-bold tabular flex-shrink-0" style={{ color: 'var(--success)' }}>+{formatRp(i.amount)}</span>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        {!i.auto && (
                          <>
                            <Tooltip label="Edit">
                              <button aria-label="Edit" onClick={() => openEdit(i)} className="btn-ghost p-2" style={{ color: 'var(--accent)' }}>
                                <Pencil size={13} />
                              </button>
                            </Tooltip>
                            <Tooltip label="Hapus">
                              <button onClick={() => del(i)} disabled={isDeleting} className="btn-ghost p-2 disabled:opacity-30" style={{ color: 'var(--danger)' }}>
                                {isDeleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                              </button>
                            </Tooltip>
                          </>
                        )}
                        {i.note && (
                          <Tooltip label="Catatan">
                            <button aria-label="Catatan" onClick={() => setExpandedId(expandedId === i.id ? null : i.id)} className="btn-ghost p-2">
                              <ChevronRight size={13} style={{ transform: expandedId === i.id ? 'rotate(90deg)' : undefined, transition: 'transform 0.15s' }} />
                            </button>
                          </Tooltip>
                        )}
                        <RecordHistoryButton open={historyId === i.id} onToggle={() => toggleHistory(i.id)} />
                      </div>
                    </div>
                    {expandedId === i.id && i.note && (
                      <div className="px-4 pb-4 pt-1" style={{ background: 'var(--surface-2)', borderTop: '1px solid var(--border-2)' }}>
                        <p className="text-[10px] font-semibold uppercase tracking-wide mb-0.5" style={{ color: 'var(--text-muted)' }}>Catatan</p>
                        <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{i.note}</p>
                      </div>
                    )}
                    {historyId === i.id && <RecordHistoryPanel creds={creds} entity="income" entityId={i.id} />}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {paginated.map(i => {
                const isDeleting = deletingId === i.id;
                const isSelected = selected.has(i.id);
                return (
                  <div key={i.id} className="card overflow-hidden relative" style={{ outline: isSelected ? '2px solid var(--accent)' : undefined, outlineOffset: -2 }}>
                    <div className="absolute top-3 left-3 z-10 rounded-md p-0.5" style={{ background: 'var(--surface)' }}>
                      {i.auto
                        ? <Lock size={13} style={{ color: 'var(--text-muted)', display: 'block', margin: 2.5 }} />
                        : <Checkbox checked={isSelected} onChange={() => toggleSelect(i.id)} />}
                    </div>
                    <div className="pt-8 pb-3 px-4 flex flex-col items-center text-center gap-1">
                      <div className="w-12 h-12 rounded-2xl flex-shrink-0 flex items-center justify-center mb-1" style={{ background: 'var(--success-bg)', color: 'var(--success)' }}>
                        {i.auto ? <AutoAvatar source={i.auto} size={20} /> : <Coins size={20} />}
                      </div>
                      <p className="text-sm font-bold truncate max-w-full" style={{ color: 'var(--text-primary)' }}>{i.description}</p>
                      <div className="flex items-center gap-1">
                        <span className="badge badge-gray text-[10px]">{i.category}</span>
{walletBadge(i.walletId)}
                        {i.auto && <span className="badge badge-blue text-[10px]">Otomatis</span>}
                      </div>
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{formatDateDisplay(i.date, i.createdAt)}</p>
                      <p className="text-base font-extrabold tabular mt-1" style={{ color: 'var(--success)' }}>+{formatRp(i.amount)}</p>
                    </div>
                    <div className="flex items-center justify-between gap-2 px-4 py-2" style={{ borderTop: '1px solid var(--border-2)' }}>
                      {i.note ? (
                        <button onClick={() => setExpandedId(expandedId === i.id ? null : i.id)} className="btn-ghost px-1.5 py-1.5 text-xs font-semibold flex items-center gap-1 flex-shrink-0">
                          Catatan <ChevronRight size={12} style={{ transform: expandedId === i.id ? 'rotate(90deg)' : undefined, transition: 'transform 0.15s' }} />
                        </button>
                      ) : <span />}
                      <div className="flex items-center gap-1 flex-shrink-0">
                        {!i.auto && (
                          <>
                            <Tooltip label="Edit">
                              <button aria-label="Edit" onClick={() => openEdit(i)} className="btn-ghost p-1.5" style={{ color: 'var(--accent)' }}>
                                <Pencil size={12} />
                              </button>
                            </Tooltip>
                            <Tooltip label="Hapus">
                              <button onClick={() => del(i)} disabled={isDeleting} className="btn-ghost p-1.5 disabled:opacity-30" style={{ color: 'var(--danger)' }}>
                                {isDeleting ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                              </button>
                            </Tooltip>
                          </>
                        )}
                        <RecordHistoryButton open={historyId === i.id} onToggle={() => toggleHistory(i.id)} />
                      </div>
                    </div>
                    {expandedId === i.id && i.note && (
                      <div className="px-4 pb-4 pt-1" style={{ background: 'var(--surface-2)', borderTop: '1px solid var(--border-2)' }}>
                        <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{i.note}</p>
                      </div>
                    )}
                    {historyId === i.id && <RecordHistoryPanel creds={creds} entity="income" entityId={i.id} />}
                  </div>
                );
              })}
            </div>
          )}

          {filtered.length > 0 && (
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-3 flex-wrap">
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {filtered.length} pemasukan · halaman {safePage} dari {totalPages}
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
              <div className="modal-icon"><Coins size={17} /></div>
              <div>
                <p className="modal-title">{isNew ? 'Catat Pemasukan' : 'Edit Pemasukan'}</p>
                <p className="modal-subtitle">{isNew ? 'Simpan pemasukan lain-lain baru' : `Edit: ${editing.items.map(it => it.description).filter(Boolean).join(', ') || '(tanpa keterangan)'}`}</p>
              </div>
            </div>
            <Tooltip label="Tutup">
              <button onClick={closeEdit} className="modal-close" aria-label="Tutup"><X size={14} /></button>
            </Tooltip>
          </div>
          <div className="modal-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Kategori">
                  <SearchSelect value={editing.category} onChange={v => setEditing({ ...editing, category: v })}
                    options={INCOME_CATEGORIES.map(c => ({ value: c, label: c }))}
                    searchPlaceholder="Cari kategori…" />
                </Field>
                <Field label="Tanggal" required>
                  <DateInput value={editing.date} onChange={v => setEditing({ ...editing, date: v })} />
                </Field>
              </div>

              {editing.category === 'Lainnya' && (
                <Field label="Sebutkan Kategori">
                  <input value={editing.categoryCustom} onChange={e => setEditing({ ...editing, categoryCustom: e.target.value })}
                    className="input" placeholder="cth: Jual Barang Bekas, Hadiah, dll" />
                </Field>
              )}

              <Field label="Dompet Tujuan" required>
                <SearchSelect value={editing.walletId} onChange={v => setEditing({ ...editing, walletId: v })}
                  options={walletOptions} placeholder="– Pilih Dompet –" searchPlaceholder="Cari dompet…" />
                {editing.walletId && (
                  <p className="text-[11px] mt-1.5" style={{ color: 'var(--text-muted)' }}>
                    Saldo saat ini: {balanceText(walletBalances, editing.walletId)}
                  </p>
                )}
              </Field>

              <div>
                <label className="field-label">Item / Keterangan <span style={{ color: 'var(--danger)' }}>*</span></label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {editing.items.map((item, idx) => (
                    <div key={idx} className="grid gap-2" style={{ gridTemplateColumns: '3fr 1fr auto', alignItems: 'center' }}>
                      <input value={item.description} onChange={e => updateItem(idx, { description: e.target.value })}
                        className="input" placeholder="cth: Komisi jadi reseller produk lain" autoFocus={idx === 0} />
                      <NumberInput value={item.amount} onChange={raw => updateItem(idx, { amount: raw })} placeholder="Jumlah (Rp)" />
                      <Tooltip label="Hapus item">
                        <button aria-label="Hapus item" onClick={() => removeItem(idx)} disabled={editing.items.length === 1}
                          className="btn-ghost p-2 disabled:opacity-30" style={{ color: 'var(--danger)' }}>
                          <X size={14} />
                        </button>
                      </Tooltip>
                    </div>
                  ))}
                </div>
                <button onClick={addItem} className="flex items-center gap-1 text-xs font-bold mt-2.5" style={{ color: 'var(--accent)' }}>
                  <Plus size={12} /> Tambah Item
                </button>
              </div>

              <div className="flex items-center justify-between px-4 py-3 rounded-xl" style={{ background: 'var(--success-bg)' }}>
                <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Total Pemasukan</span>
                <span className="text-lg font-extrabold tabular" style={{ color: 'var(--success)' }}>
                  {formatRp(editing.items.reduce((s, it) => s + (parseFloat(it.amount) || 0), 0))}
                </span>
              </div>

              <Field label="Catatan (opsional)">
                <textarea value={editing.note} onChange={e => setEditing({ ...editing, note: e.target.value })}
                  className="input" style={{ resize: 'vertical', minHeight: 70 }} placeholder="Catatan tambahan" />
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
            <button onClick={save} disabled={saving} className="btn-primary" style={{ flex: 2, justifyContent: 'center', padding: '10px 0' }}>
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              {saving ? 'Menyimpan…' : 'Simpan Pemasukan'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
