'use client';

import { useState, useEffect, useRef } from 'react';
import {
  Loader2, RefreshCw, TrendingUp, TrendingDown, Wallet, ShoppingCart, Globe, Store, Coins,
  ScrollText, PieChart, ArrowDownCircle, ArrowUpCircle, Landmark,
  Info, Package, Receipt, ChevronDown, ChevronUp, ChevronRight, AlertTriangle, Calculator, X,
  Award,
} from 'lucide-react';
import { ExcelIcon, PdfIcon } from '@/components/FileTypeIcons';
import { useWindowSections } from '@/lib/WindowSectionsContext';
import { periodSectionGroups, periodTitle } from '@/components/tabs/periodSections';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer } from 'recharts';
import ExcelJS from 'exceljs';
import { pdf } from '@react-pdf/renderer';
import FinanceReportPDF from '@/lib/pdf/FinanceReportPDF';
import { toDataUri } from '@/lib/pdf/logo';
import TopbarPortal from '@/components/TopbarPortal';
import NumberInput from '@/components/NumberInput';
import Tooltip from '@/components/Tooltip';
import { type PeriodKey, PERIOD_OPTIONS, periodRange } from '@/lib/period';
import MonthlyFinanceSection from '@/components/dashboard/MonthlyFinanceSection';
import { useSaldoAwal } from '@/lib/useSaldoAwal';
import { useOwnerSalary } from '@/lib/useOwnerSalary';
import { ownerSalaryForPeriod, breakEvenOmzet, marginHistory, previousMonths, type MonthlyPoint } from '@/lib/business-health';
import type { InstallmentPayment } from '@/lib/installment-payments-report';
import type { RecapPaymentRecord } from '@/lib/recap-payments-core';
import type { WalletDoc } from '@/lib/useWallets';
import { resolveIcon } from '@/lib/icon-registry';
import PageLoader from '@/components/PageLoader';
import { DateInput } from '@/components/DateTimeInput';
import { formatRp } from '@/lib/format';
import Modal from '@/components/Modal';

const API = '';


const pct = (value: number, base: number) => (base > 0 ? (value / base) * 100 : 0);
const formatPct = (n: number) => `${n.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

// Penilaian kesehatan usaha dari Margin Bersih (Laba Bersih / Omzet) — patokan umum untuk
// usaha kuliner/UMKM skala rumahan, bukan standar akuntansi baku.
type MarginTier = 'good' | 'warning' | 'bad';
const gradeMarginBersih = (marginPct: number): { grade: string; label: string; desc: string; tier: MarginTier } => {
  if (marginPct >= 20) return { grade: 'A', label: 'Sangat Sehat', desc: 'Margin laba tinggi — usaha sangat menguntungkan dengan bantalan aman kalau biaya naik.', tier: 'good' };
  if (marginPct >= 12) return { grade: 'B', label: 'Sehat', desc: 'Margin laba bagus — usaha berjalan baik dan berkelanjutan.', tier: 'good' };
  if (marginPct >= 6) return { grade: 'C', label: 'Cukup Sehat', desc: 'Margin laba standar — usaha jalan, tapi tipis dan perlu efisiensi biaya.', tier: 'warning' };
  if (marginPct >= 0) return { grade: 'D', label: 'Kurang Sehat', desc: 'Margin laba sangat tipis — rawan rugi kalau ada kenaikan harga bahan/operasional.', tier: 'warning' };
  return { grade: 'E', label: 'Tidak Sehat', desc: 'Usaha merugi di periode ini — perlu evaluasi harga jual, HPP, dan beban operasional.', tier: 'bad' };
};
const MARGIN_TIER_COLOR: Record<MarginTier, { fg: string; bg: string; ring: string }> = {
  good: { fg: 'var(--success)', bg: 'var(--success-bg)', ring: 'rgba(21,128,61,0.15)' },
  warning: { fg: 'var(--warning)', bg: 'rgba(180,83,9,0.08)', ring: 'rgba(180,83,9,0.15)' },
  bad: { fg: 'var(--danger)', bg: 'var(--danger-bg)', ring: 'rgba(220,38,38,0.15)' },
};
const MARGIN_GRADE_SCALE: { grade: string; range: string; label: string; desc: string; tier: MarginTier }[] = [
  { grade: 'A', range: '≥ 20%', label: 'Sangat Sehat', desc: 'Margin laba tinggi — usaha sangat menguntungkan dengan bantalan aman kalau biaya naik.', tier: 'good' },
  { grade: 'B', range: '12% – 20%', label: 'Sehat', desc: 'Margin laba bagus — usaha berjalan baik dan berkelanjutan.', tier: 'good' },
  { grade: 'C', range: '6% – 12%', label: 'Cukup Sehat', desc: 'Margin standar — usaha jalan, tapi tipis dan perlu efisiensi biaya.', tier: 'warning' },
  { grade: 'D', range: '0% – 6%', label: 'Kurang Sehat', desc: 'Margin sangat tipis — rawan rugi kalau ada kenaikan harga bahan/operasional.', tier: 'warning' },
  { grade: 'E', range: '< 0% (rugi)', label: 'Tidak Sehat', desc: 'Usaha merugi di periode ini — perlu evaluasi harga jual, HPP, dan beban operasional.', tier: 'bad' },
];

// ─── Tipe data ────────────────────────────────────────────────────────────────
interface OrderRecord {
  invoiceNo: string; customerName: string; total: number;
  source?: 'kasir' | 'portal'; status: string; paymentStatus?: 'lunas' | 'belum_lunas';
  createdAt?: { seconds: number };
  items?: { productId?: string; qty: number; costPrice?: number; name?: string }[];
  walletId?: string | null;
  paidAmount?: number; // total cicilan yang sudah diterima (>0 = dihitung lewat cicilan, bukan total pesanan)
}

interface RecapRecord {
  locationName: string; totalRevenue: number; paymentStatus?: 'lunas' | 'belum_lunas';
  // totalRevenue = netto (sudah dipotong biaya lain-lain). Laporan menampilkan kotor + biaya sebagai beban.
  otherCosts?: { label: string; amount: number }[]; totalOtherCosts?: number;
  createdAt?: { seconds: number };
  items?: { productId?: string; qtySold: number; costPrice?: number; productName?: string }[];
  walletId?: string | null;
  hasPayments?: boolean; // punya pembayaran sebagian → diakui per pembayaran (recapPayments), bukan lewat total rekap
}
interface IncomeRecord { category: string; description: string; amount: number; date: string; createdAt?: { seconds: number }; walletId?: string | null }
interface ExpenseRecord { category: string; description: string; amount: number; date: string; sourceType?: string; excludeFromPnl?: boolean; createdAt?: { seconds: number }; walletId?: string | null }

// Beban yang otomatis tercatat dari Pembelian Bahan Baku / Produksi (punya `sourceType`) tidak
// dihitung lagi sebagai Beban Operasional di Laba Rugi — biayanya sudah masuk HPP saat barangnya
// terjual. Kalau dihitung dua-duanya, laba jadi kelihatan lebih kecil dari yang sebenarnya.
const isCogsSourcedExpense = (e: ExpenseRecord) => e.sourceType === 'material-purchase' || e.sourceType === 'production';
// Pengeluaran bertanda "bukan beban operasional" (mis. penyesuaian): tetap kas keluar (saldo dompet &
// Jurnal Kas), tapi tidak ikut Beban Operasional / Laba Rugi.
const isNonPnlExpense = (e: ExpenseRecord) => e.excludeFromPnl === true;

// Kategori pengeluaran bebas diketik (mis. "Lain - lain", "Lain-lain", "Lainnya"), jadi di laporan
// digabung per kategori yang artinya sama. Kunci banding: huruf kecil tanpa spasi/tanda hubung.
const CATEGORY_ALIASES: Record<string, string> = {
  lainlain: 'Lainnya', lainnya: 'Lainnya',
  penyesuaian: 'Penyesuaian', penyesuain: 'Penyesuaian', penyesuaan: 'Penyesuaian',
};
const canonCategory = (c: string) => {
  const key = c.toLowerCase().replace(/[\s\-_.]+/g, '');
  return CATEGORY_ALIASES[key] ?? c.trim();
};

// Pemasukan/Pengeluaran/Modal hanya punya field `date` (tanggal transaksi, bisa diisi mundur),
// tapi `createdAt` (waktu dokumen dibuat) sudah tersimpan sejak awal — pakai jam dari situ supaya
// Jurnal Kas menunjukkan jam sebenarnya, tanpa mengubah tanggal transaksi yang dipilih user.
const dateWithRealTime = (dateStr: string, createdAt?: { seconds: number }) => {
  if (createdAt?.seconds) {
    const c = new Date(createdAt.seconds * 1000);
    const hh = String(c.getHours()).padStart(2, '0');
    const mm = String(c.getMinutes()).padStart(2, '0');
    const ss = String(c.getSeconds()).padStart(2, '0');
    return new Date(`${dateStr}T${hh}:${mm}:${ss}`).getTime() / 1000;
  }
  return new Date(`${dateStr}T12:00:00`).getTime() / 1000;
};
interface CapitalRecord { type: 'modal' | 'prive'; amount: number; date: string; note?: string; createdAt?: { seconds: number }; walletId?: string | null; isAdjustment?: boolean }

interface JournalEntry { seconds: number; description: string; debit: number; kredit: number; invoiceNo?: string }

const EXPENSE_CATEGORY_COLORS: Record<string, string> = {
  'Bahan Baku': '#B45309', 'Produksi': '#A84F10', 'Sewa': '#7C3AED', 'Gaji': '#0284C7',
  'Listrik & Air': '#0891B2', 'Transportasi': '#DB2777', 'Perlengkapan': '#65A30D',
  // Biaya tambahan Mitra > Kirim Stok (otomatis saat approve).
  'Jastip': '#9333EA', 'Biaya Admin': '#0D9488', 'Biaya Lain-lain': '#64748B',
};

// ─── Panduan istilah ───────────────────────────────────────────────────────────
const GLOSSARY_LABA_RUGI: { term: string; desc: string }[] = [
  { term: 'Omzet (Total Pendapatan)', desc: 'Total nilai penjualan kasir, online, konsinyasi, dan pendapatan lain, sebelum dikurangi biaya apa pun.' },
  { term: 'HPP (Harga Pokok Penjualan / COGS)', desc: 'Total modal (biaya bahan baku + produksi) dari barang yang benar-benar terjual di periode ini — dihitung per item saat transaksi terjadi, bukan saat bahan baku dibeli.' },
  { term: 'Laba Kotor', desc: 'Omzet dikurangi HPP. Menunjukkan untung dari selisih harga jual vs modal barang, sebelum biaya operasional usaha.' },
  { term: 'Beban Operasional', desc: 'Biaya menjalankan usaha di luar HPP: sewa, gaji, listrik & air, transportasi, perlengkapan, dan lainnya. Beban Bahan Baku/Produksi tidak dihitung di sini lagi karena sudah masuk HPP saat barangnya laku (supaya tidak dihitung dua kali).' },
  { term: 'Jastip / Biaya Admin / Biaya Lain-lain', desc: 'Biaya tambahan yang dibayar toko saat Kirim Stok ke mitra (dicatat otomatis saat di-approve) atau saat Pembelian Bahan Baku, memotong saldo dompet yang dipilih. Masuk Beban Operasional, per kategori sendiri. Tidak mengubah harga titip/tagihan ke mitra, dan tidak masuk total pembelian maupun harga rata-rata bahan baku.' },
  { term: 'Laba / Rugi Bersih', desc: 'Laba Kotor dikurangi Beban Operasional. Ini angka untung/rugi usaha yang sebenarnya di periode ini.' },
  { term: 'Modal & Prive', desc: 'Uang masuk (Modal) atau keluar (Prive) dari pemilik usaha secara pribadi — tidak dihitung sebagai hasil operasional usaha, jadi tidak masuk Laba Rugi.' },
  { term: 'Pendapatan − Pengeluaran (Kas)', desc: 'Total Pendapatan dikurangi Total Beban kas (termasuk beli bahan baku & produksi langsung dihitung sebagai beban saat itu juga, bukan menunggu barangnya laku). Cara hitung paling sederhana — jawaban langsung ke "pendapatan dikurangi pengeluaran jadi berapa" — tapi angkanya bisa beda dari Laba Bersih akrual di atas.' },
  { term: 'Basis Akrual', desc: '"Akrual" (bukan "aktual") artinya biaya & pendapatan dicatat sesuai waktu transaksinya terjadi secara ekonomis — misalnya HPP dihitung saat barang laku, bukan saat bahan baku dibeli. Ini beda dengan "Pendapatan − Pengeluaran (Kas)" di bawah yang mencatat semua biaya begitu uang keluar. Basis akrual dianggap lebih akurat menggambarkan untung/rugi usaha di periode ini.' },
];
const GLOSSARY_JURNAL: { term: string; desc: string }[] = [
  { term: 'Jurnal Kas', desc: 'Catatan pergerakan uang kas secara berurutan — ini pergerakan KAS RIIL, beda dari Laba Rugi. Uang keluar beli stok tetap tercatat di sini sebagai Kredit meski barangnya belum tentu laku (belum jadi HPP).' },
  { term: 'Debit', desc: 'Uang yang masuk ke kas (penjualan, pendapatan lain, modal masuk).' },
  { term: 'Kredit', desc: 'Uang yang keluar dari kas (semua pengeluaran, termasuk beli bahan baku, dan prive pemilik).' },
  { term: 'Saldo', desc: 'Sisa uang kas berjalan setelah tiap transaksi (Saldo Awal + Debit − Kredit secara kumulatif).' },
  { term: 'Saldo Awal', desc: 'Uang kas nyata yang sudah ada sebelum periode laporan ini dimulai — diisi manual, tidak otomatis dari sistem.' },
];

function GlossaryPanel({ open, onToggle, items }: { open: boolean; onToggle: () => void; items: { term: string; desc: string }[] }) {
  return (
    <div className="card overflow-hidden">
      <button type="button" onClick={onToggle}
        className="w-full flex items-center gap-2 px-4 py-3 text-xs font-bold"
        style={{ color: 'var(--accent)' }}>
        <Info size={14} />
        <span className="flex-1 text-left">Panduan Istilah — Apa Artinya?</span>
        {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-2.5" style={{ borderTop: '1px solid var(--border-2)' }}>
          {items.map(g => (
            <p key={g.term} className="text-xs leading-relaxed pt-2.5" style={{ color: 'var(--text-secondary)' }}>
              <span className="font-bold" style={{ color: 'var(--text-primary)' }}>{g.term}: </span>
              {g.desc}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

interface DetailRow { key: string; label: string; sub?: string; value: number }

function SummaryDetailModal({ title, icon: Icon, color, rows, total, totalLabel = 'Total', periodLabel, from, to, emptyMessage, onClose }: {
  title: string; icon: React.ComponentType<{ size?: number }>; color: string; rows: DetailRow[]; total: number;
  totalLabel?: string; periodLabel: string; from: string; to: string; emptyMessage: string; onClose: () => void;
}) {
  return (
    <Modal onClose={onClose} className="modal-md">
      <div className="modal-accent" />
      <span className="modal-handle" />

      <div className="modal-header">
        <div className="modal-header-left">
          <div className="modal-icon"><Icon size={17} /></div>
          <div>
            <p className="modal-title">{title}</p>
            <p className="modal-subtitle">{periodLabel} ({from} s/d {to})</p>
          </div>
        </div>
        <button onClick={onClose} className="modal-close" aria-label="Tutup"><X size={14} /></button>
      </div>

      <div className="modal-body">
        {rows.length === 0 ? (
          <p className="text-xs text-center py-6" style={{ color: 'var(--text-muted)' }}>{emptyMessage}</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {rows.map(r => (
              <div key={r.key} className="flex items-center justify-between gap-3 pb-2" style={{ borderBottom: '1px solid var(--border-2)' }}>
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate" style={{ color: 'var(--text-primary)' }}>{r.label}</p>
                  {r.sub && <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{r.sub}</p>}
                </div>
                <p className="text-xs font-extrabold tabular flex-shrink-0" style={{ color }}>{formatRp(r.value)}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
        <span className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>{totalLabel}</span>
        <span className="text-sm font-extrabold tabular" style={{ color }}>{formatRp(total)}</span>
      </div>
    </Modal>
  );
}

function InfoTip({ label }: { label: string }) {
  return (
    <Tooltip label={label}>
      <Info size={12} style={{ color: 'var(--text-muted)', cursor: 'help' }} />
    </Tooltip>
  );
}

// ─── Chart tren (mandiri, tidak menyentuh RevenueChart di page.tsx) ───────────
const TREND_INCOME = '#15803D';
const TREND_EXPENSE = '#DC2626';

const compactRupiah = (n: number) => {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)} jt`;
  if (abs >= 1_000) return `${Math.round(n / 1_000)} rb`;
  return String(n);
};
const trendDateLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });

function TrendTooltip({ active, payload, label }: { active?: boolean; payload?: { dataKey?: string; value?: number }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  const income = payload.find(p => p.dataKey === 'income')?.value ?? 0;
  const expense = payload.find(p => p.dataKey === 'expense')?.value ?? 0;
  const net = income - expense;
  const row = (color: string, name: string, value: number) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between', minWidth: 190 }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 6, opacity: 0.85 }}>
        <span style={{ width: 8, height: 8, borderRadius: 4, background: color, display: 'inline-block' }} />{name}
      </span>
      <span style={{ fontWeight: 700 }}>{formatRp(value)}</span>
    </div>
  );
  return (
    <div style={{ background: 'var(--text-primary)', color: 'white', padding: '10px 12px', borderRadius: 12, fontSize: 11, boxShadow: '0 8px 24px rgba(0,0,0,0.28)', display: 'grid', gap: 5 }}>
      <div style={{ opacity: 0.65, fontWeight: 700 }}>{label ? trendDateLabel(label) : ''}</div>
      {row('#4ADE80', 'Pendapatan', income)}
      {row('#F87171', 'Pengeluaran', expense)}
      <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 5, marginTop: 1, borderTop: '1px solid rgba(255,255,255,0.18)', fontWeight: 700 }}>
        <span style={{ opacity: 0.85 }}>Selisih</span>
        <span style={{ color: net >= 0 ? '#4ADE80' : '#F87171' }}>{net >= 0 ? '+' : '−'}{formatRp(Math.abs(net))}</span>
      </div>
    </div>
  );
}

function TrendChart({ data }: { data: { date: string; income: number; expense: number }[] }) {
  if (data.length === 0) return null;
  return (
    <div style={{ width: '100%', height: 260 }}>
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="trendIncomeFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={TREND_INCOME} stopOpacity={0.28} />
              <stop offset="100%" stopColor={TREND_INCOME} stopOpacity={0} />
            </linearGradient>
            <linearGradient id="trendExpenseFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={TREND_EXPENSE} stopOpacity={0.22} />
              <stop offset="100%" stopColor={TREND_EXPENSE} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border-2)" strokeDasharray="3 4" />
          <XAxis dataKey="date" tickFormatter={trendDateLabel} tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
            axisLine={false} tickLine={false} minTickGap={24} tickMargin={8} />
          <YAxis tickFormatter={compactRupiah} tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
            axisLine={false} tickLine={false} width={48} tickCount={5} />
          <RechartsTooltip content={<TrendTooltip />} cursor={{ stroke: 'var(--border)', strokeWidth: 1.5, strokeDasharray: '4 4' }} />
          <Area type="monotone" dataKey="income" name="Pendapatan" stroke={TREND_INCOME} strokeWidth={2.5}
            fill="url(#trendIncomeFill)" dot={data.length === 1 ? { r: 4 } : false}
            activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff', fill: TREND_INCOME }} />
          <Area type="monotone" dataKey="expense" name="Pengeluaran" stroke={TREND_EXPENSE} strokeWidth={2.5}
            fill="url(#trendExpenseFill)" dot={data.length === 1 ? { r: 4 } : false}
            activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff', fill: TREND_EXPENSE }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

const FIN_SUB_VIEWS = [
  { id: 'laba-rugi' as const, label: 'Laba Rugi', Icon: PieChart },
  { id: 'jurnal'    as const, label: 'Jurnal Kas', Icon: ScrollText },
];

export default function FinanceReportTab({ creds, onOpenOrder }: { creds: string; onOpenOrder?: (invoiceNo: string) => void }) {
  const headers = { 'x-admin-auth': creds };

  const [period,     setPeriod]     = useState<PeriodKey>('month');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo,   setCustomTo]   = useState('');
  const [subView,    setSubView]    = useState<'laba-rugi' | 'jurnal'>('laba-rugi');
  const [showGlossary, setShowGlossary] = useState(false);
  const [showRekonsiliasi, setShowRekonsiliasi] = useState(false);
  const [showGradeScale, setShowGradeScale] = useState(false);
  const [openDetail, setOpenDetail] = useState<'omzet' | 'hpp' | 'beban' | null>(null);

  const [loading,  setLoading]  = useState(true);
  const [orders,   setOrders]   = useState<OrderRecord[]>([]);
  const [recaps,   setRecaps]   = useState<RecapRecord[]>([]);
  const [income,   setIncome]   = useState<IncomeRecord[]>([]);
  const [expensesRaw, setExpensesRaw] = useState<ExpenseRecord[]>([]);
  const [capital,  setCapital]  = useState<CapitalRecord[]>([]);
  // Cicilan pesanan kredit yang diterima di periode ini (dihitung per tanggal uang diterima).
  const [installments, setInstallments] = useState<InstallmentPayment[]>([]);
  const [recapPayments, setRecapPayments] = useState<RecapPaymentRecord[]>([]);
  const [exporting, setExporting] = useState(false);
  const [printingPdf, setPrintingPdf] = useState(false);

  // ── Data toko untuk kop PDF ──────────────────────────────────
  const [storeInfo, setStoreInfo] = useState<{ storeName?: string; storeTagline?: string; address?: string; city?: string; whatsapp?: string; logo?: string }>({});
  const [logoDataUri, setLogoDataUri] = useState<string | undefined>(undefined);
  useEffect(() => {
    fetch(`${API}/api/settings`, { headers }).then(async r => {
      if (r.ok) setStoreInfo((await r.json() as { settings: typeof storeInfo }).settings ?? {});
    }).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { toDataUri(storeInfo.logo).then(setLogoDataUri); }, [storeInfo.logo]);
  const storeHeader = {
    name:    storeInfo.storeName?.trim() || 'Cemilan Teh Risma',
    tagline: storeInfo.storeTagline?.trim() || undefined,
    address: [storeInfo.address, storeInfo.city].filter(Boolean).join(', ') || undefined,
    phone:   storeInfo.whatsapp?.trim() || undefined,
    logo:    logoDataUri,
  };

  // Saldo Awal disimpan di server (bukan localStorage) supaya sama di semua perangkat/akun.
  const { raw: saldoAwalRaw, saldoAwal, update: setSaldoAwalRaw } = useSaldoAwal(creds);
  // Gaji pemilik per bulan (opsional): tenaga pemilik yang belum dibukukan sebagai beban, dikurangkan dari laba untuk "untung sebenarnya".
  const { raw: ownerSalaryRaw, monthly: ownerSalaryMonthly, update: setOwnerSalaryRaw } = useOwnerSalary(creds);
  // 6 bulan kalender sebelum periode terpilih (dari analitik bulanan) untuk membandingkan margin dengan riwayat toko sendiri.
  const [historyPoints, setHistoryPoints] = useState<MonthlyPoint[] | null>(null);

  // ── Saldo Kas Saat Ini ───────────────────────────────────────
  // Independen dari filter periode di atas: tarik SEMUA transaksi sejak awal pencatatan (bukan cuma
  // periode yang dipilih) supaya saldo real-time ini akurat walau periode laporan diganti-ganti.
  // Kirim `from` eksplisit (bukan dikosongkan) karena /api/orders & /api/consignment/recap membatasi
  // hasil ke 50 dokumen terbaru kalau from/to tidak dikirim sama sekali.
  const [allTimeLoading, setAllTimeLoading] = useState(true);
  const [allTimeTxSaldo, setAllTimeTxSaldo] = useState<number | null>(null);
  const [wallets, setWallets] = useState<WalletDoc[]>([]);
  const [walletBalances, setWalletBalances] = useState<Record<string, number>>({});
  const [unassignedBalance, setUnassignedBalance] = useState(0);
  // Tahap 6 migrasi (lihat plan gleaming-wondering-quokka.md) — /api/wallets/balances menghitung
  // totalTx (saldo transaksi gabungan, sama seperti `saldo` di bawah) dan saldo per dompet +
  // "Belum Ditentukan" langsung di server, ganti pola lama fetch 5 endpoint histori penuh lalu
  // hitung manual di client.
  const loadAllTimeSaldo = async () => {
    setAllTimeLoading(true);
    try {
      const [wRes, bRes] = await Promise.all([
        fetch(`${API}/api/wallets`, { headers }),
        fetch(`${API}/api/wallets/balances`, { headers }),
      ]);
      const walletList = wRes.ok ? (await wRes.json() as { wallets: WalletDoc[] }).wallets : [];
      const { balances: nextBalances, unassigned, totalTx } = bRes.ok
        ? await bRes.json() as { balances: Record<string, number>; unassigned: number; totalTx: number }
        : { balances: {}, unassigned: 0, totalTx: 0 };

      setAllTimeTxSaldo(totalTx);
      setWallets(walletList);
      setWalletBalances(nextBalances);
      setUnassignedBalance(unassigned);
    } finally { setAllTimeLoading(false); }
  };
  useEffect(() => { loadAllTimeSaldo(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const saldoSaatIni = saldoAwal + (allTimeTxSaldo ?? 0);
  const walletSum = Object.values(walletBalances).reduce((a, b) => a + b, 0) + unassignedBalance;

  const { from, to } = periodRange(period, customFrom, customTo);

  // Saldo pembuka Jurnal Kas untuk periode terpilih = Saldo Awal (sebelum pakai aplikasi) + seluruh
  // transaksi SEBELUM tanggal `from`. Tanpa ini, periode selain "sejak awal" selalu mulai dari Saldo
  // Awal sehingga semua baris saldo meleset sebesar transaksi periode-periode sebelumnya.
  const [txBeforePeriod, setTxBeforePeriod] = useState(0);
  // Selisih stok hasil opname periode ini, dinilai pada Harga Modal (net = lebih − kurang).
  const [stockAdj, setStockAdj] = useState({ loss: 0, gain: 0, net: 0 });
  const saldoAwalPeriode = saldoAwal + txBeforePeriod;

  // Generasi request — cegah respons periode LAMA yang datang belakangan menimpa (atau, lebih
  // buruk, tercampur sebagian dengan) data periode BARU yang sudah lebih dulu tampil.
  const loadIdRef = useRef(0);
  const load = async () => {
    const myLoadId = ++loadIdRef.current;
    setLoading(true);
    try {
      const qs = `from=${from}&to=${to}`;
      const [oRes, rRes, iRes, eRes, cRes, bRes, sRes, pRes] = await Promise.all([
        fetch(`${API}/api/orders?${qs}`, { headers }),
        fetch(`${API}/api/consignment/recap?${qs}`, { headers }),
        fetch(`${API}/api/income?${qs}`, { headers }),
        fetch(`${API}/api/expenses?${qs}`, { headers }),
        fetch(`${API}/api/capital?${qs}`, { headers }),
        fetch(`${API}/api/wallets/balances?before=${from}`, { headers }),
        fetch(`${API}/api/stock/opname/summary?${qs}`, { headers }),
        fetch(`${API}/api/finance/installment-payments?${qs}`, { headers }),
      ]);
      const orders   = oRes.ok ? (await oRes.json() as { orders: OrderRecord[] }).orders : [];
      const recaps   = rRes.ok ? (await rRes.json() as { recaps: RecapRecord[] }).recaps : [];
      const income   = iRes.ok ? (await iRes.json() as { income: IncomeRecord[] }).income : [];
      const expenses = eRes.ok ? (await eRes.json() as { expenses: ExpenseRecord[] }).expenses : [];
      const capital  = cRes.ok ? (await cRes.json() as { entries: CapitalRecord[] }).entries : [];
      const txBefore = bRes.ok ? (await bRes.json() as { totalTx: number }).totalTx : 0;
      const adj = sRes.ok ? (await sRes.json() as { loss: number; gain: number; net: number }) : { loss: 0, gain: 0, net: 0 };
      const payData = pRes.ok ? (await pRes.json() as { payments: InstallmentPayment[]; recapPayments?: RecapPaymentRecord[] }) : { payments: [], recapPayments: [] };
      const payments = payData.payments;
      if (myLoadId !== loadIdRef.current) return;
      setInstallments(payments);
      setRecapPayments(payData.recapPayments ?? []);
      setOrders(orders);
      setRecaps(recaps);
      setIncome(income);
      setExpensesRaw(expenses);
      setCapital(capital);
      setTxBeforePeriod(txBefore);
      setStockAdj(adj);
    } finally { if (myLoadId === loadIdRef.current) setLoading(false); }
  };
  useEffect(() => { load(); }, [period, customFrom, customTo]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let cancelled = false;
    setHistoryPoints(null);
    const months = previousMonths(from, 6);
    const [ly, lm] = [Number(months[5].slice(0, 4)), Number(months[5].slice(5, 7))];
    const lastDay = String(new Date(Date.UTC(ly, lm, 0)).getUTCDate()).padStart(2, '0');
    fetch(`${API}/api/analytics/monthly?from=${months[0]}-01&to=${months[5]}-${lastDay}`, { headers })
      .then(async r => { if (r.ok && !cancelled) setHistoryPoints(((await r.json()) as { months: MonthlyPoint[] }).months); })
      .catch(() => { if (!cancelled) setHistoryPoints([]); });
    return () => { cancelled = true; };
  }, [from]); // eslint-disable-line react-hooks/exhaustive-deps

  // Harga Modal (costPrice) TERKINI per produk — dipakai sebagai fallback HPP kalau snapshot di item
  // transaksi 0/kosong (mis. transaksinya terjadi sebelum Harga Modal produknya diisi). Tombol "Hitung
  // Ulang HPP" cuma ambil ulang ini, tidak menimpa data transaksi — aman diulang kapan saja.
  const [productCostMap, setProductCostMap] = useState<Map<string, number>>(new Map());
  const [recalculating, setRecalculating] = useState(false);
  const loadProductCosts = async () => {
    setRecalculating(true);
    try {
      const res = await fetch(`${API}/api/products`, { headers });
      if (res.ok) {
        const { products: prods } = await res.json() as { products: { id: string; costPrice?: number }[] };
        setProductCostMap(new Map(prods.map(p => [p.id, Number(p.costPrice) || 0])));
      }
    } finally { setRecalculating(false); }
  };
  useEffect(() => { loadProductCosts(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const effectiveCostPrice = (stored: number | undefined, productId: string | undefined) => {
    if (stored) return stored;
    return productId ? (productCostMap.get(productId) ?? 0) : 0;
  };

  // ── Hitung Pendapatan / Beban ────────────────────────────────
  // Order/rekap "Belum Lunas" tidak ikut dihitung sebagai uang masuk sampai ditandai Lunas
  // (lihat menu Pesanan / riwayat Pembelian Bahan Baku & Rekap Konsinyasi). Field yang hilang
  // (data lama sebelum fitur ini ada) dianggap lunas.
  // Pesanan yang punya cicilan (paidAmount > 0) TIDAK dihitung lewat total pesanannya — uangnya
  // diakui per cicilan di `installments` (tanggal uang diterima), sama seperti saldo dompet.
  const countedOrders = orders.filter(o => (o.status !== 'baru') && o.paymentStatus !== 'belum_lunas' && o.status !== 'dibatalkan' && !(o.paidAmount && o.paidAmount > 0));
  // Rekap Mitra yang punya pembayaran sebagian diakui PER PEMBAYARAN (tanggal uang diterima, nominal & HPP proporsional) —
  // diubah jadi "rekap semu" lunas supaya semua perhitungan di bawah (omzet, HPP, beban, jurnal kas, tren) otomatis ikut.
  const recapPaymentRecaps: RecapRecord[] = recapPayments.map(p => ({
    locationName: p.locationName, totalRevenue: p.totalRevenue, paymentStatus: 'lunas',
    otherCosts: p.otherCosts, totalOtherCosts: p.totalOtherCosts,
    createdAt: { seconds: p.paidAtSeconds },
    items: p.items.map(it => ({ productId: it.productId, productName: it.productName, qtySold: it.qtySold, costPrice: it.costPrice })),
    walletId: p.walletId,
  }));
  const countedRecaps = [...recaps.filter(r => r.paymentStatus !== 'belum_lunas' && !r.hasPayments), ...recapPaymentRecaps];
  const kasirRevenue = countedOrders.filter(o => o.source !== 'portal').reduce((s, o) => s + (o.total ?? 0), 0)
    + installments.filter(p => p.source !== 'portal').reduce((s, p) => s + p.amount, 0);
  const onlineRevenue = countedOrders.filter(o => o.source === 'portal').reduce((s, o) => s + (o.total ?? 0), 0)
    + installments.filter(p => p.source === 'portal').reduce((s, p) => s + p.amount, 0);
  // Biaya lain-lain rekap konsinyasi (biaya admin, ongkir, dll.) tampil sebagai Beban Operasional,
  // dan pendapatan konsinyasi tampil KOTOR. Uang masuk bersihnya tetap sama (kotor − biaya = totalRevenue),
  // jadi laba bersih, Jurnal Kas, dan saldo dompet tidak berubah.
  const recapCostExpenses: ExpenseRecord[] = countedRecaps.flatMap(r => (r.otherCosts ?? []).map(c => ({
    category: 'Biaya Konsinyasi', description: `${c.label} - ${r.locationName}`, amount: c.amount,
    date: r.createdAt?.seconds ? new Date(r.createdAt.seconds * 1000).toLocaleDateString('en-CA') : '',
    createdAt: r.createdAt, walletId: r.walletId,
  })));
  const expenses = [...expensesRaw, ...recapCostExpenses];
  const recapGross = (r: RecapRecord) => (r.totalRevenue ?? 0) + (r.totalOtherCosts ?? 0);
  const consignmentRevenue = countedRecaps.reduce((s, r) => s + recapGross(r), 0);
  const totalPendapatanLain = income.reduce((s, i) => s + i.amount, 0);
  const totalPendapatan = kasirRevenue + onlineRevenue + consignmentRevenue + totalPendapatanLain;

  const expenseByCategory = new Map<string, number>();
  expenses.forEach(e => { const c = canonCategory(e.category); expenseByCategory.set(c, (expenseByCategory.get(c) ?? 0) + e.amount); });
  const totalBeban = expenses.reduce((s, e) => s + e.amount, 0);

  // HPP (Harga Pokok Penjualan) — dihitung dari qty × costPrice tiap item yang benar-benar terjual di
  // periode ini (kasir/online/konsinyasi). Pakai costPrice snapshot kalau ada isinya; kalau 0/kosong
  // (mis. transaksi terjadi sebelum Harga Modal produknya diisi), fallback ke Harga Modal produk
  // TERKINI (effectiveCostPrice) — ini yang bikin tombol "Hitung Ulang HPP" berguna tanpa transaksi ulang.
  const hppPenjualan = countedOrders.reduce((s, o) =>
    s + (o.items ?? []).reduce((s2, it) => s2 + it.qty * effectiveCostPrice(it.costPrice, it.productId), 0), 0);
  // HPP cicilan diakui sebanding dengan uang yang masuk (cicilan 50% dari total → 50% HPP pesanan).
  const installmentRatio = (p: InstallmentPayment) => (p.orderTotal > 0 ? Math.min(1, p.amount / p.orderTotal) : 0);
  const hppCicilan = installments.reduce((s, p) =>
    s + installmentRatio(p) * p.items.reduce((s2, it) => s2 + it.qty * effectiveCostPrice(it.costPrice, it.productId), 0), 0);
  const hppKonsinyasi = countedRecaps.reduce((s, r) =>
    s + (r.items ?? []).reduce((s2, it) => s2 + it.qtySold * effectiveCostPrice(it.costPrice, it.productId), 0), 0);
  const hpp = hppPenjualan + hppKonsinyasi + hppCicilan;
  const labaKotor = totalPendapatan - hpp;

  const expensesOperasional = expenses.filter(e => !isCogsSourcedExpense(e) && !isNonPnlExpense(e));
  const totalBebanNonPnl = expenses.filter(isNonPnlExpense).reduce((s, e) => s + e.amount, 0);
  const totalBebanOperasional = expensesOperasional.reduce((s, e) => s + e.amount, 0);
  // Selisih stok opname (rugi kalau fisik < sistem) ikut mengurangi/menambah Laba Bersih — bukan kas.
  const selisihStok = stockAdj.net;
  const labaBersih = labaKotor - totalBebanOperasional + selisihStok;
  const marginBersihPct = pct(labaBersih, totalPendapatan);
  // "Untung sebenarnya": setelah gaji pemilik (dibagi rata per hari sepanjang periode). Grade memakai angka ini
  // bila gaji pemilik diisi; kalau 0, sama dengan Laba Bersih biasa.
  const ownerSalaryPeriod = ownerSalaryForPeriod(ownerSalaryMonthly, from, to);
  const labaSetelahGaji = labaBersih - ownerSalaryPeriod;
  const marginSetelahGajiPct = pct(labaSetelahGaji, totalPendapatan);
  const gradeUsaha = gradeMarginBersih(marginSetelahGajiPct);
  const omzetImpas = breakEvenOmzet(totalBebanOperasional + ownerSalaryPeriod, totalPendapatan, labaKotor);
  const history = historyPoints ? marginHistory(historyPoints, ownerSalaryMonthly) : null;

  // Versi lama (sebelum HPP akrual ada): Total Pendapatan − Total Beban kas (termasuk Bahan Baku/
  // Produksi langsung sebagai beban). Tetap ditampilkan terpisah di bawah supaya tidak hilang, tapi
  // beda dari Laba Bersih akrual di atas — lihat panel "Panduan Istilah" untuk penjelasan bedanya.
  const labaBersihKasLama = totalPendapatan - totalBeban;

  // Transaksi lama (sebelum snapshot HPP ada) tidak punya field costPrice sama sekali di itemnya —
  // beda dari costPrice eksplisit 0 — kalau ketemu, Laba Kotor pada periode ini bisa understate HPP.
  const hasMissingCostData =
    countedOrders.some(o => o.items?.some(it => it.qty > 0 && it.costPrice === undefined)) ||
    installments.some(p => p.items.some(it => it.qty > 0 && it.costPrice === undefined)) ||
    countedRecaps.some(r => r.items?.some(it => it.qtySold > 0 && it.costPrice === undefined));

  // Produk yang costPrice-nya masih 0 walau sudah dicoba fallback ke Harga Modal produk terkini —
  // berarti "Harga Modal / HPP" produk itu memang belum pernah diisi sama sekali di menu Produk.
  // Daftar ini dikasih ke user supaya tahu produk mana yang perlu diisi HPP-nya, lalu klik
  // "Hitung Ulang HPP" untuk langsung kepakai tanpa perlu transaksi ulang.
  // Baris ongkos kirim (tanpa productId, nama diawali "Ongkir") memang tidak punya Harga Modal —
  // bukan produk, jadi tidak perlu diingatkan.
  const isShippingLine = (it: { productId?: string; name?: string }) => !it.productId && /^ongkir/i.test((it.name ?? '').trim());
  const zeroCostProducts = new Set<string>();
  countedOrders.forEach(o => (o.items ?? []).forEach(it => {
    if (it.qty > 0 && !isShippingLine(it) && effectiveCostPrice(it.costPrice, it.productId) === 0) zeroCostProducts.add(it.name || '(tanpa nama)');
  }));
  installments.forEach(p => p.items.forEach(it => {
    if (it.qty > 0 && !isShippingLine(it) && effectiveCostPrice(it.costPrice, it.productId) === 0) zeroCostProducts.add(it.name || '(tanpa nama)');
  }));
  countedRecaps.forEach(r => (r.items ?? []).forEach(it => {
    if (it.qtySold > 0 && effectiveCostPrice(it.costPrice, it.productId) === 0) zeroCostProducts.add(it.productName || '(tanpa nama)');
  }));

  // Rincian HPP per produk — dipakai modal detail saat kartu HPP di-klik. Dikelompokkan per
  // productId (gabung penjualan kasir/online/konsinyasi produk yang sama), fallback ke nama
  // kalau item lama/manual tidak punya productId.
  const hppByProduct = new Map<string, { key: string; name: string; qty: number; total: number }>();
  const addHppRow = (productId: string | undefined, name: string, qty: number, cost: number) => {
    const key = productId || `nama:${name}`;
    const cur = hppByProduct.get(key) ?? { key, name, qty: 0, total: 0 };
    cur.qty += qty;
    cur.total += qty * cost;
    hppByProduct.set(key, cur);
  };
  countedOrders.forEach(o => (o.items ?? []).forEach(it => {
    if (it.qty > 0) addHppRow(it.productId, it.name || '(tanpa nama)', it.qty, effectiveCostPrice(it.costPrice, it.productId));
  }));
  installments.forEach(p => {
    const ratio = installmentRatio(p);
    p.items.forEach(it => { if (it.qty > 0) addHppRow(it.productId, it.name || '(tanpa nama)', it.qty * ratio, effectiveCostPrice(it.costPrice, it.productId)); });
  });
  countedRecaps.forEach(r => (r.items ?? []).forEach(it => {
    if (it.qtySold > 0) addHppRow(it.productId, it.productName || '(tanpa nama)', it.qtySold, effectiveCostPrice(it.costPrice, it.productId));
  }));
  const hppDetailRows: DetailRow[] = [...hppByProduct.values()].sort((a, b) => b.total - a.total)
    .map(r => ({ key: r.key, label: r.name, sub: `${+r.qty.toFixed(2)} pcs × ${formatRp(r.qty ? r.total / r.qty : 0)}`, value: r.total }));

  // Rincian Omzet per sumber — kasir/online/konsinyasi/lain-lain, sama seperti yang dipakai di
  // Export Excel & PDF (lihat incomeRows di printPdf), cuma dibungkus format DetailRow di sini.
  const omzetDetailRows: DetailRow[] = [
    { key: 'kasir', label: 'Penjualan Kasir', value: kasirRevenue },
    { key: 'online', label: 'Penjualan Online', value: onlineRevenue },
    { key: 'konsinyasi', label: 'Pendapatan Konsinyasi', value: consignmentRevenue },
    { key: 'lain', label: 'Pendapatan Lain-lain', value: totalPendapatanLain },
  ].filter(r => r.value !== 0);

  // Rincian Beban Operasional per kategori — hanya beban di luar HPP (Bahan Baku/Produksi sudah
  // dikeluarkan lewat isCogsSourcedExpense supaya tidak dobel hitung dengan HPP di atas).
  const bebanOperasionalByCategory = new Map<string, number>();
  expensesOperasional.forEach(e => { const c = canonCategory(e.category); bebanOperasionalByCategory.set(c, (bebanOperasionalByCategory.get(c) ?? 0) + e.amount); });
  const bebanOperasionalDetailRows: DetailRow[] = [...bebanOperasionalByCategory.entries()]
    .sort((a, b) => b[1] - a[1]).map(([category, amount]) => ({ key: category, label: category, value: amount }));

  // Modal & Prive TIDAK ikut Laba Rugi operasional — cuma info terpisah + masuk Jurnal Kas.
  // Entri ber-`isAdjustment` (tombol "Nolkan Saldo" di Modal & Prive) dikecualikan di sini — itu
  // penyeimbang pembukuan tanpa dompet, bukan kas riil, jadi tidak boleh ikut Jurnal Kas/Saldo Kas.
  const realCapital = capital.filter(c => !c.isAdjustment);
  const totalModalMasuk = realCapital.filter(c => c.type === 'modal').reduce((s, c) => s + c.amount, 0);
  const totalPrive       = realCapital.filter(c => c.type === 'prive').reduce((s, c) => s + c.amount, 0);

  // ── Rekonsiliasi Kas vs Laba ─────────────────────────────────
  // Menjembatani kenapa Laba Bersih (akrual) beda dari perubahan Saldo Kas riil periode ini:
  // (1) Modal Masuk/Prive mempengaruhi kas tapi bukan hasil operasional, jadi tidak masuk Laba Rugi.
  // (2) Kas keluar untuk Bahan Baku/Produksi dicatat saat DIBAYAR, sedangkan HPP diakui saat
  // barangnya TERJUAL — kalau lagi numpuk stok, kas keluar lebih besar dari HPP yang diakui
  // (dan sebaliknya kalau jual dari stok lama). Rumus ini murni menyusun ulang variabel yang
  // sudah dihitung di atas (totalBeban = totalBebanOperasional + bagian Bahan Baku/Produksi),
  // jadi selalu identik dengan hasil penjumlahan Jurnal Kas periode yang sama — bukan angka baru.
  const totalBebanCogsSourced = totalBeban - totalBebanOperasional - totalBebanNonPnl;
  const selisihWaktuPersediaan = hpp - totalBebanCogsSourced;
  // Selisih stok opname tidak menggerakkan kas (barangnya hilang/lebih, bukan uang) — dikembalikan di sini.
  const perubahanSaldoKasPeriode = labaBersih - selisihStok + totalModalMasuk - totalPrive + selisihWaktuPersediaan - totalBebanNonPnl;

  // ── Jurnal Kas ───────────────────────────────────────────────
  const journal: JournalEntry[] = [
    ...countedOrders.map(o => ({
      seconds: o.createdAt?.seconds ?? 0,
      description: `Penjualan ${o.source === 'portal' ? 'Online' : 'Kasir'} - ${o.invoiceNo || o.customerName}`,
      debit: o.total ?? 0, kredit: 0,
      invoiceNo: o.invoiceNo || undefined,
    })),
    ...installments.map(p => ({
      seconds: p.paidAtSeconds,
      description: `Cicilan ${p.source === 'portal' ? 'Online' : 'Kasir'} - ${p.invoiceNo || p.customerName}`,
      debit: p.amount, kredit: 0,
      invoiceNo: p.invoiceNo || undefined,
    })),
    ...countedRecaps.map(r => ({
      seconds: r.createdAt?.seconds ?? 0,
      description: `Pendapatan Konsinyasi - ${r.locationName}`,
      debit: recapGross(r), kredit: 0,
    })),
    ...income.map(i => ({
      seconds: dateWithRealTime(i.date, i.createdAt),
      description: `${i.category} - ${i.description}`,
      debit: i.amount, kredit: 0,
    })),
    ...expenses.map(e => ({
      seconds: dateWithRealTime(e.date, e.createdAt),
      description: `${e.category} - ${e.description}`,
      debit: 0, kredit: e.amount,
    })),
    ...realCapital.map(c => ({
      seconds: dateWithRealTime(c.date, c.createdAt),
      description: c.type === 'modal' ? `Modal Masuk${c.note ? ` - ${c.note}` : ''}` : `Prive Pemilik${c.note ? ` - ${c.note}` : ''}`,
      debit: c.type === 'modal' ? c.amount : 0, kredit: c.type === 'prive' ? c.amount : 0,
    })),
  ].sort((a, b) => a.seconds - b.seconds);

  const journalWithSaldo = journal.reduce<(JournalEntry & { saldo: number })[]>((acc, j) => {
    const prevSaldo = acc.length > 0 ? acc[acc.length - 1].saldo : saldoAwalPeriode;
    acc.push({ ...j, saldo: prevSaldo + j.debit - j.kredit });
    return acc;
  }, []);
  const journalDisplay = [...journalWithSaldo].reverse();

  // ── Chart tren harian ────────────────────────────────────────
  const dailyMap = new Map<string, { income: number; expense: number }>();
  countedOrders.forEach(o => {
    if (!o.createdAt?.seconds) return;
    const key = new Date(o.createdAt.seconds * 1000).toLocaleDateString('en-CA');
    const cur = dailyMap.get(key) ?? { income: 0, expense: 0 };
    cur.income += o.total ?? 0; dailyMap.set(key, cur);
  });
  installments.forEach(p => {
    const key = new Date(p.paidAtSeconds * 1000).toLocaleDateString('en-CA');
    const cur = dailyMap.get(key) ?? { income: 0, expense: 0 };
    cur.income += p.amount; dailyMap.set(key, cur);
  });
  countedRecaps.forEach(r => {
    if (!r.createdAt?.seconds) return;
    const key = new Date(r.createdAt.seconds * 1000).toLocaleDateString('en-CA');
    const cur = dailyMap.get(key) ?? { income: 0, expense: 0 };
    cur.income += recapGross(r); dailyMap.set(key, cur);
  });
  income.forEach(i => {
    const cur = dailyMap.get(i.date) ?? { income: 0, expense: 0 };
    cur.income += i.amount; dailyMap.set(i.date, cur);
  });
  expenses.forEach(e => {
    const cur = dailyMap.get(e.date) ?? { income: 0, expense: 0 };
    cur.expense += e.amount; dailyMap.set(e.date, cur);
  });
  const trendData = [...dailyMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, v]) => ({ date, ...v }));

  const periodLabel = PERIOD_OPTIONS.find(p => p.id === period)?.label ?? '';

  const exportExcel = async () => {
    setExporting(true);
    try {
      const wb = new ExcelJS.Workbook();
      wb.creator = 'Cemilan Teh Risma Admin';
      wb.created = new Date();

      const styleTitle = (ws: ExcelJS.Worksheet, title: string, subtitle: string, colCount: number) => {
        ws.mergeCells(1, 1, 1, colCount);
        const t = ws.getCell(1, 1);
        t.value = title; t.font = { bold: true, size: 15, color: { argb: 'FFFFFFFF' } };
        t.alignment = { horizontal: 'center', vertical: 'middle' };
        t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC96018' } };
        ws.getRow(1).height = 28;
        ws.mergeCells(2, 1, 2, colCount);
        const s = ws.getCell(2, 1);
        s.value = subtitle; s.font = { italic: true, size: 10, color: { argb: 'FF6B7280' } };
        s.alignment = { horizontal: 'center', vertical: 'middle' };
        s.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF2E9' } };
        ws.getRow(2).height = 20;
      };
      const styleHeader = (ws: ExcelJS.Worksheet, rowNum: number, headers: string[]) => {
        const row = ws.getRow(rowNum);
        headers.forEach((h, i) => { row.getCell(i + 1).value = h; });
        row.height = 24;
        row.eachCell(cell => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8821A' } };
          cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
          cell.alignment = { vertical: 'middle', horizontal: 'center' };
        });
        ws.views = [{ state: 'frozen', ySplit: rowNum }];
      };
      const zebra = (ws: ExcelJS.Worksheet, rowNum: number, idx: number) => {
        ws.getRow(rowNum).eachCell(cell => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: idx % 2 === 0 ? 'FFFFF7ED' : 'FFFFFFFF' } };
          cell.border = { top: { style: 'thin', color: { argb: 'FFE5E7EB' } }, bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } }, left: { style: 'thin', color: { argb: 'FFE5E7EB' } }, right: { style: 'thin', color: { argb: 'FFE5E7EB' } } };
        });
      };

      // ── Sheet 1: Laba Rugi ──
      const wsLR = wb.addWorksheet('Laba Rugi');
      wsLR.columns = [{ key: 'a', width: 32 }, { key: 'b', width: 20 }];
      styleTitle(wsLR, 'RINGKASAN LABA RUGI — CEMILAN TEH RISMA', `Periode: ${periodLabel} (${from} s/d ${to})`, 2);
      styleHeader(wsLR, 3, ['Keterangan', 'Jumlah']);
      const lrRows: [string, number][] = [
        ['Penjualan Kasir', kasirRevenue], ['Penjualan Online', onlineRevenue], ['Pendapatan Konsinyasi', consignmentRevenue],
        ['Pendapatan Lain-lain', totalPendapatanLain],
        ['Total Pendapatan (Omzet)', totalPendapatan],
        ['HPP (Harga Pokok Penjualan)', hpp],
        ['Laba Kotor', labaKotor],
        ...[...expenseByCategory.entries()].sort((a, b) => b[1] - a[1]).map(([c, v]) => [`Beban - ${c}${expenses.some(e => canonCategory(e.category) === c && isCogsSourcedExpense(e)) ? ' (masuk HPP)' : ''}${expenses.some(e => canonCategory(e.category) === c && isNonPnlExpense(e)) ? ' (sebagian/seluruhnya bukan beban operasional)' : ''}`, v] as [string, number]),
        ['Total Beban (Kas)', totalBeban],
        ['Beban Operasional (di luar HPP)', totalBebanOperasional],
        ...(selisihStok !== 0 ? [[selisihStok < 0 ? 'Kerugian Stok (Opname)' : 'Keuntungan Stok (Opname)', selisihStok] as [string, number]] : []),
        [labaBersih >= 0 ? 'Laba Bersih' : 'Rugi Bersih', labaBersih],
        ['Modal Masuk (di luar Laba Rugi)', totalModalMasuk], ['Prive (di luar Laba Rugi)', totalPrive],
      ];
      lrRows.forEach(([label, val], i) => {
        const rowNum = 4 + i;
        wsLR.getRow(rowNum).getCell(1).value = label;
        wsLR.getRow(rowNum).getCell(2).value = val;
        wsLR.getRow(rowNum).getCell(2).numFmt = '"Rp"#,##0';
        zebra(wsLR, rowNum, i);
      });

      // ── Sheet 2: Jurnal Kas ──
      const wsJK = wb.addWorksheet('Jurnal Kas');
      wsJK.columns = [{ key: 'tgl', width: 14 }, { key: 'jam', width: 10 }, { key: 'ket', width: 42 }, { key: 'debit', width: 18 }, { key: 'kredit', width: 18 }, { key: 'saldo', width: 18 }];
      styleTitle(wsJK, 'JURNAL KAS — CEMILAN TEH RISMA', `Periode: ${periodLabel} (${from} s/d ${to}) · Saldo Awal: ${formatRp(saldoAwalPeriode)}`, 6);
      styleHeader(wsJK, 3, ['Tanggal', 'Jam', 'Keterangan', 'Debit', 'Kredit', 'Saldo']);
      journalWithSaldo.forEach((j, i) => {
        const rowNum = 4 + i;
        const row = wsJK.getRow(rowNum);
        row.getCell(1).value = j.seconds ? new Date(j.seconds * 1000).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '-';
        row.getCell(2).value = j.seconds ? new Date(j.seconds * 1000).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '-';
        row.getCell(3).value = j.description;
        row.getCell(4).value = j.debit || null;
        row.getCell(5).value = j.kredit || null;
        row.getCell(6).value = j.saldo;
        [4, 5, 6].forEach(c => { row.getCell(c).numFmt = '"Rp"#,##0'; });
        zebra(wsJK, rowNum, i);
      });

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `laporan-keuangan-${from}-sd-${to}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally { setExporting(false); }
  };

  const printPdf = async () => {
    setPrintingPdf(true);
    try {
      const incomeRows = [
        { label: 'Penjualan Kasir', amount: kasirRevenue },
        { label: 'Penjualan Online', amount: onlineRevenue },
        { label: 'Pendapatan Konsinyasi', amount: consignmentRevenue },
        { label: 'Pendapatan Lain-lain', amount: totalPendapatanLain },
      ];
      const expenseRows = [...expenseByCategory.entries()].sort((a, b) => b[1] - a[1]).map(([category, amount]) => ({
        category, amount, foldedIntoHpp: expenses.some(e => canonCategory(e.category) === category && isCogsSourcedExpense(e)),
      }));
      const journalRows = journalWithSaldo.map(j => ({
        tanggal: j.seconds ? new Date(j.seconds * 1000).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '-',
        jam: j.seconds ? new Date(j.seconds * 1000).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '-',
        keterangan: j.description,
        debit: j.debit, kredit: j.kredit, saldo: j.saldo,
      }));

      const blob = await pdf(
        <FinanceReportPDF
          store={storeHeader}
          data={{
            periodLabel, from, to,
            incomeRows, totalPendapatan, hpp, labaKotor,
            expenseRows, totalBeban, totalBebanOperasional, selisihStok, labaBersih,
            totalModalMasuk, totalPrive,
            saldoAwal: saldoAwalPeriode, journal: journalRows,
            marginBersihPct, gradeLabel: `${gradeUsaha.grade} - ${gradeUsaha.label}`,
            ownerSalary: ownerSalaryPeriod, labaSetelahGaji, marginSetelahGajiPct,
            labaBersihKas: labaBersihKasLama,
            rekonsiliasi: { selisihStok, modalMasuk: totalModalMasuk, prive: totalPrive, selisihWaktu: selisihWaktuPersediaan, nonPnl: totalBebanNonPnl, perubahanKas: perubahanSaldoKasPeriode },
            saldoSaatIni,
            wallets: [
              ...wallets.filter(w => w.isActive).map(w => ({ name: w.name, balance: walletBalances[w.id] ?? 0, color: w.color })),
              ...(unassignedBalance !== 0 ? [{ name: 'Belum Ditentukan', balance: unassignedBalance, color: '#9CA3AF' }] : []),
            ],
            trend: trendData.map(t => ({ label: trendDateLabel(t.date), income: t.income, expense: t.expense })),
          }}
        />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `laporan-keuangan-${from}-sd-${to}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally { setPrintingPdf(false); }
  };

  // Muatan awal: loader saja (tanpa filter periode & tombol export) sampai data pertama selesai dimuat.
  // `booted` mencegah loader penuh menutup filter saat periode diganti (itu cukup loader di area konten).
  const [booted, setBooted] = useState(false);
  useEffect(() => { if (!loading) setBooted(true); }, [loading]);
  // Sidebar jendela: Laba Rugi / Jurnal Kas (tanpa angka) + grup Periode (sama seperti Laporan Produk). onSelect = setSubView / setPeriod seperti tombolnya.
  // Id sub-view dan id periode tidak bentrok. Tanggal kustom tetap di konten. Dipanggil sebelum early return.
  const periodIds: ReadonlySet<string> = new Set(PERIOD_OPTIONS.map(p => p.id));
  const subViewLabel = FIN_SUB_VIEWS.find(t => t.id === subView)?.label;
  const sections = useWindowSections({
    label: 'Sub-menu Laporan Keuangan',
    groups: [{ id: 'laporan', items: FIN_SUB_VIEWS.map(t => ({ id: t.id, label: t.label, Icon: t.Icon })) }, ...periodSectionGroups()],
    activeId: subView, activeIds: [subView, period],
    onSelect: id => { if (periodIds.has(id)) setPeriod(id as PeriodKey); else setSubView(id as 'laba-rugi' | 'jurnal'); },
    title: `${subViewLabel ?? ''} · ${periodTitle(period) ?? ''}`,
  });

  if (!booted) return <PageLoader />;

  return (
    <div className="p-4 lg:p-6 space-y-5">
      <TopbarPortal>
        <Tooltip label="Hitung ulang HPP pakai Harga Modal produk terkini (tanpa transaksi ulang)">
          <button onClick={loadProductCosts} disabled={recalculating} className="btn-ghost h-9 w-9 p-0 flex items-center justify-center" title="Hitung Ulang HPP">
            <Calculator size={14} className={recalculating ? 'animate-pulse' : ''} />
          </button>
        </Tooltip>
        <Tooltip label="Export Excel">
          <button onClick={exportExcel} disabled={exporting || loading} className="btn-ghost h-9 w-9 p-0 flex items-center justify-center" title="Export Excel">
            {exporting ? <Loader2 size={14} className="animate-spin" /> : <ExcelIcon size={14} />}
          </button>
        </Tooltip>
        <Tooltip label="Cetak PDF">
          <button onClick={printPdf} disabled={printingPdf || loading} className="btn-ghost h-9 w-9 p-0 flex items-center justify-center" title="Cetak PDF">
            {printingPdf ? <Loader2 size={14} className="animate-spin" /> : <PdfIcon size={14} />}
          </button>
        </Tooltip>
        <Tooltip label="Refresh">
          <button onClick={() => { load(); loadAllTimeSaldo(); }} disabled={loading} className="btn-ghost h-9 w-9 p-0 flex items-center justify-center" title="Refresh">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </Tooltip>
      </TopbarPortal>

      {/* Saldo Kas Saat Ini — dihitung dari SELURUH transaksi sejak awal pencatatan, tidak
          terpengaruh filter periode di bawah, supaya selalu menjawab "saldo sekarang berapa". */}
      <div className="card p-5 flex items-center justify-between gap-4 flex-wrap" style={{ background: 'linear-gradient(135deg, var(--accent-bg), var(--surface-2))' }}>
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl flex items-center justify-center flex-shrink-0" style={{ background: 'rgba(212,105,30,0.15)', color: 'var(--accent)' }}>
            <Wallet size={20} />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Saldo Kas Saat Ini</p>
            {allTimeLoading ? (
              <Loader2 size={18} className="animate-spin mt-1" style={{ color: 'var(--accent)' }} />
            ) : (
              <p className="text-2xl font-extrabold tabular leading-tight" style={{ color: saldoSaatIni >= 0 ? 'var(--text-primary)' : 'var(--danger)' }}>{formatRp(saldoSaatIni)}</p>
            )}
          </div>
        </div>
        <p className="text-[11px] max-w-xs" style={{ color: 'var(--text-muted)' }}>
          Dihitung otomatis dari seluruh transaksi tersimpan sejak awal pencatatan + Saldo Awal (di tab Jurnal Kas) — tidak tergantung filter periode di bawah.
        </p>
      </div>

      {/* Rincian saldo per dompet — breakdown dari total di atas, dikelompokkan per sumber dana. */}
      {!allTimeLoading && wallets.length > 0 && (
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wide mb-2" style={{ color: 'var(--text-muted)' }}>Rincian Saldo per Dompet</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {wallets.filter(w => w.isActive).map(w => {
              const Icon = resolveIcon(w.icon);
              const balance = walletBalances[w.id] ?? 0;
              return (
                <div key={w.id} className="card p-3.5 flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: `${w.color}22`, color: w.color }}>
                    <Icon size={16} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold tabular truncate" style={{ color: balance >= 0 ? 'var(--text-primary)' : 'var(--danger)' }}>{formatRp(balance)}</p>
                    <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>{w.name}</p>
                  </div>
                </div>
              );
            })}
            {unassignedBalance !== 0 && (
              <div className="card p-3.5 flex items-center gap-2.5" style={{ borderStyle: 'dashed' }}>
                <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: 'var(--surface-2)', color: 'var(--text-muted)' }}>
                  <Wallet size={16} />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold tabular truncate" style={{ color: 'var(--text-secondary)' }}>{formatRp(unassignedBalance)}</p>
                  <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>Belum Ditentukan</p>
                </div>
              </div>
            )}
          </div>
          {Math.abs(saldoSaatIni - walletSum) >= 1 && (
            <p className="text-[11px] mt-2" style={{ color: 'var(--text-muted)' }}>
              Total kartu dompet ({formatRp(walletSum)}) beda {formatRp(Math.abs(saldoSaatIni - walletSum))} dari Saldo Kas Saat Ini: total di atas memakai Saldo Awal manual (tab Jurnal Kas), sedangkan kartu dompet memakai saldo awal tiap dompet{wallets.some(w => !w.isActive) ? ' dan ikut menghitung dompet nonaktif' : ''}.
            </p>
          )}
        </div>
      )}

      {/* Pemilih periode */}
      {(!sections.inSidebar || period === 'custom') && <div className="flex flex-wrap items-center gap-2">
        {!sections.inSidebar && PERIOD_OPTIONS.map(p => (
          <button key={p.id} onClick={() => setPeriod(p.id)}
            className="px-3.5 py-2 rounded-xl text-xs font-bold transition-all"
            style={period === p.id ? { background: 'linear-gradient(135deg,#E8821A,#C96018)', color: 'white' } : { background: 'var(--surface-2)', color: 'var(--text-muted)' }}>
            {p.label}
          </button>
        ))}
        {period === 'custom' && (
          <div className="flex items-center gap-2">
            <DateInput value={customFrom} onChange={setCustomFrom} height={36} />
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>s/d</span>
            <DateInput value={customTo} onChange={setCustomTo} height={36} />
          </div>
        )}
      </div>}

      {/* Sub-view switcher (di sidebar jendela bila tampil) */}
      {!sections.inSidebar && (
      <div className="inline-flex rounded-xl overflow-hidden border" style={{ borderColor: 'var(--border)' }}>
        {FIN_SUB_VIEWS.map(t => (
          <button key={t.id} onClick={() => setSubView(t.id)}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold transition-all"
            style={subView === t.id ? { background: 'var(--accent)', color: 'white' } : { color: 'var(--text-muted)' }}>
            <t.Icon size={13} /> {t.label}
          </button>
        ))}
      </div>
      )}

      {loading ? (
        <PageLoader compact />
      ) : subView === 'laba-rugi' ? (
        <div className="space-y-5">
          <GlossaryPanel open={showGlossary} onToggle={() => setShowGlossary(v => !v)} items={GLOSSARY_LABA_RUGI} />

          {hasMissingCostData && (
            <div className="card p-3 flex items-center gap-2.5" style={{ background: 'var(--warning-bg, #FEF3C7)' }}>
              <AlertTriangle size={15} style={{ color: '#B45309', flexShrink: 0 }} />
              <p className="text-xs font-medium" style={{ color: '#92400E' }}>
                Sebagian transaksi lama di periode ini belum punya data HPP tersimpan (dari sebelum fitur ini aktif), sehingga HPP-nya dihitung dari Harga Modal produk saat ini — bisa berbeda dari modal sebenarnya saat transaksi terjadi. Kalau Harga Modal produknya juga kosong, HPP dihitung 0 (produknya tercantum di peringatan di bawah).
              </p>
            </div>
          )}

          {zeroCostProducts.size > 0 && (
            <div className="card p-4 flex items-start gap-3" style={{ background: 'var(--warning-bg, #FEF3C7)' }}>
              <AlertTriangle size={16} style={{ color: '#B45309', flexShrink: 0, marginTop: 1 }} />
              <div className="flex-1 min-w-0 space-y-2">
                <p className="text-xs font-bold leading-relaxed" style={{ color: '#92400E' }}>
                  Harga Modal (HPP) belum diisi untuk {zeroCostProducts.size} produk yang terjual di periode ini
                </p>
                <p className="text-xs leading-relaxed" style={{ color: '#92400E' }}>
                  HPP produk ini dihitung Rp0, jadi Laba Kotor &amp; Laba Bersih pasti lebih tinggi dari sebenarnya.
                </p>
                <p className="text-xs leading-relaxed" style={{ color: '#92400E' }}>
                  Isi di menu <span className="font-semibold">Produk → edit produk → &quot;Harga Modal / HPP&quot;</span>, lalu klik tombol <span className="font-semibold">&quot;Hitung Ulang HPP&quot;</span> di pojok kanan atas supaya langsung kepakai tanpa transaksi ulang.
                </p>
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {[...zeroCostProducts].map(p => (
                    <span key={p} className="text-[11px] font-medium px-2 py-0.5 rounded-full"
                      style={{ background: 'rgba(180,83,9,0.14)', color: '#92400E' }}>
                      {p}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Ringkasan akrual */}
          <p className="text-xs font-bold uppercase tracking-wide flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
            Ringkasan Akrual — Laba Rugi Sebenarnya <InfoTip label={GLOSSARY_LABA_RUGI[7].desc} />
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <button type="button" onClick={() => setOpenDetail('omzet')}
              className="card p-4 flex flex-col gap-3 text-left transition-transform active:scale-[0.98]" style={{ background: 'var(--success-bg)' }}>
              <div className="flex items-center justify-between">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: 'rgba(21,128,61,0.15)', color: 'var(--success)' }}>
                  <TrendingUp size={16} />
                </div>
                <ChevronRight size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
              </div>
              <div className="min-w-0">
                <p className="text-lg lg:text-base xl:text-lg font-extrabold tabular leading-tight break-words" style={{ color: 'var(--success)' }}>{formatRp(totalPendapatan)}</p>
                <p className="text-[11px] font-medium mt-1 flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                  Omzet <InfoTip label={GLOSSARY_LABA_RUGI[0].desc} />
                </p>
              </div>
            </button>
            <button type="button" onClick={() => setOpenDetail('hpp')}
              className="card p-4 flex flex-col gap-3 text-left transition-transform active:scale-[0.98]" style={{ background: 'var(--surface-2)' }}>
              <div className="flex items-center justify-between">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: 'rgba(180,83,9,0.15)', color: '#B45309' }}>
                  <Package size={16} />
                </div>
                <ChevronRight size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
              </div>
              <div className="min-w-0">
                <p className="text-lg lg:text-base xl:text-lg font-extrabold tabular leading-tight break-words" style={{ color: '#B45309' }}>{formatRp(hpp)}</p>
                <p className="text-[11px] font-medium mt-1 flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                  HPP <InfoTip label={GLOSSARY_LABA_RUGI[1].desc} />
                </p>
              </div>
            </button>
            <div className="card p-4 flex flex-col gap-3" style={{ background: 'var(--accent-bg)' }}>
              <div className="flex items-center justify-between">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: 'rgba(212,105,30,0.15)', color: 'var(--accent)' }}>
                  <PieChart size={16} />
                </div>
              </div>
              <div className="min-w-0">
                <p className="text-lg lg:text-base xl:text-lg font-extrabold tabular leading-tight break-words" style={{ color: 'var(--accent)' }}>{formatRp(labaKotor)}</p>
                <p className="text-[11px] font-medium mt-1 flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                  Laba Kotor <InfoTip label={GLOSSARY_LABA_RUGI[2].desc} />
                </p>
              </div>
            </div>
            <button type="button" onClick={() => setOpenDetail('beban')}
              className="card p-4 flex flex-col gap-3 text-left transition-transform active:scale-[0.98]" style={{ background: 'var(--danger-bg)' }}>
              <div className="flex items-center justify-between">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: 'rgba(220,38,38,0.15)', color: 'var(--danger)' }}>
                  <Receipt size={16} />
                </div>
                <ChevronRight size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
              </div>
              <div className="min-w-0">
                <p className="text-lg lg:text-base xl:text-lg font-extrabold tabular leading-tight break-words" style={{ color: 'var(--danger)' }}>{formatRp(totalBebanOperasional)}</p>
                <p className="text-[11px] font-medium mt-1 flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                  Beban Operasional <InfoTip label={GLOSSARY_LABA_RUGI[3].desc} />
                </p>
              </div>
            </button>
            <div className="card p-4 flex flex-col gap-3" style={{ background: labaBersih >= 0 ? 'var(--accent-bg)' : 'var(--danger-bg)' }}>
              <div className="flex items-center justify-between">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: labaBersih >= 0 ? 'rgba(212,105,30,0.15)' : 'rgba(220,38,38,0.15)', color: labaBersih >= 0 ? 'var(--accent)' : 'var(--danger)' }}>
                  <Wallet size={16} />
                </div>
              </div>
              <div className="min-w-0">
                <p className="text-lg lg:text-base xl:text-lg font-extrabold tabular leading-tight break-words" style={{ color: labaBersih >= 0 ? 'var(--accent)' : 'var(--danger)' }}>{formatRp(labaBersih)}</p>
                <p className="text-[11px] font-medium mt-1 flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                  {labaBersih >= 0 ? 'Laba Bersih' : 'Rugi Bersih'} <InfoTip label={GLOSSARY_LABA_RUGI[4].desc} />
                </p>
              </div>
            </div>
          </div>

          {selisihStok !== 0 && (
            <div className="card px-4 py-3 flex items-center justify-between gap-3 flex-wrap text-xs" style={{ background: selisihStok < 0 ? 'var(--danger-bg)' : 'var(--accent-bg)' }}>
              <span style={{ color: 'var(--text-secondary)' }}>
                {selisihStok < 0 ? 'Kerugian stok (opname)' : 'Keuntungan stok (opname)'} — selisih hitung fisik vs stok sistem, dinilai pada Harga Modal. Sudah termasuk di Laba Bersih, bukan uang kas.
              </span>
              <span className="font-extrabold tabular text-sm" style={{ color: selisihStok < 0 ? 'var(--danger)' : 'var(--success)' }}>{formatRp(selisihStok)}</span>
            </div>
          )}

          {/* Rasio & Margin — persentase tiap komponen terhadap Omzet, biar kesehatan margin kelihatan
              langsung tanpa hitung manual dari nominal Rupiah di atas. */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="card p-3 flex flex-col items-center text-center gap-0.5" style={{ background: 'var(--surface-2)' }}>
              <p className="text-base font-extrabold tabular leading-none" style={{ color: '#B45309' }}>{formatPct(pct(hpp, totalPendapatan))}</p>
              <p className="text-[10.5px] font-medium" style={{ color: 'var(--text-muted)' }}>HPP dari Omzet</p>
            </div>
            <div className="card p-3 flex flex-col items-center text-center gap-0.5" style={{ background: 'var(--accent-bg)' }}>
              <p className="text-base font-extrabold tabular leading-none" style={{ color: 'var(--accent)' }}>{formatPct(pct(labaKotor, totalPendapatan))}</p>
              <p className="text-[10.5px] font-medium" style={{ color: 'var(--text-muted)' }}>Margin Kotor dari Omzet</p>
            </div>
            <div className="card p-3 flex flex-col items-center text-center gap-0.5" style={{ background: 'var(--danger-bg)' }}>
              <p className="text-base font-extrabold tabular leading-none" style={{ color: 'var(--danger)' }}>{formatPct(pct(totalBebanOperasional, totalPendapatan))}</p>
              <p className="text-[10.5px] font-medium" style={{ color: 'var(--text-muted)' }}>Beban dari Omzet</p>
            </div>
            <div className="card p-3 flex flex-col items-center text-center gap-0.5" style={{ background: labaBersih >= 0 ? 'var(--accent-bg)' : 'var(--danger-bg)' }}>
              <p className="text-base font-extrabold tabular leading-none" style={{ color: labaBersih >= 0 ? 'var(--accent)' : 'var(--danger)' }}>{formatPct(pct(labaBersih, totalPendapatan))}</p>
              <p className="text-[10.5px] font-medium" style={{ color: 'var(--text-muted)' }}>Margin Bersih dari Omzet</p>
            </div>
          </div>

          {/* Penilaian kesehatan usaha — grade A-E dari Margin Bersih (Laba Bersih / Omzet). Patokan umum
              untuk usaha kuliner/UMKM, bukan standar akuntansi formal — sekadar bantu baca cepat. */}
          <div className="card p-4 flex items-center gap-4" style={{ background: MARGIN_TIER_COLOR[gradeUsaha.tier].bg }}>
            <div className="w-14 h-14 rounded-2xl flex items-center justify-center flex-shrink-0 text-2xl font-extrabold" style={{ background: MARGIN_TIER_COLOR[gradeUsaha.tier].ring, color: MARGIN_TIER_COLOR[gradeUsaha.tier].fg }}>
              {gradeUsaha.grade}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold flex items-center gap-1.5" style={{ color: MARGIN_TIER_COLOR[gradeUsaha.tier].fg }}>
                <Award size={15} /> Penilaian Usaha: {gradeUsaha.label}
              </p>
              <p className="text-[12px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                {gradeUsaha.desc} Margin Bersih{ownerSalaryPeriod > 0 ? ' (setelah gaji pemilik)' : ''} periode ini <span className="font-bold tabular">{formatPct(marginSetelahGajiPct)}</span> dari Omzet.
              </p>
            </div>
          </div>


          {/* Untung sebenarnya, titik impas, dan perbandingan dengan riwayat toko sendiri — dihitung dari data toko, bukan patokan umum. */}
          <div className="card p-4 space-y-3">
            <div className="flex items-center gap-3 flex-wrap">
              <label className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>Gaji pemilik per bulan (opsional)</label>
              <NumberInput value={ownerSalaryRaw} onChange={raw => setOwnerSalaryRaw(raw)}
                className="input w-full sm:w-[180px]" style={{ height: 36 }} placeholder="0" />
              <p className="text-[11px] flex-1 min-w-[220px]" style={{ color: 'var(--text-muted)' }}>
                Nilai wajar tenaga pemilik yang belum dibukukan sebagai beban (mis. setara upah orang yang menggantikan). Dikurangkan dari laba, dibagi rata per hari. Tidak mengubah data transaksi.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl p-3" style={{ background: 'var(--surface-2)' }}>
                <p className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>Laba Bersih (belum gaji pemilik)</p>
                <p className="text-base font-extrabold tabular mt-0.5" style={{ color: labaBersih >= 0 ? 'var(--text-primary)' : 'var(--danger)' }}>{formatRp(labaBersih)}</p>
              </div>
              <div className="rounded-xl p-3" style={{ background: 'var(--surface-2)' }}>
                <p className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>Gaji pemilik periode ini</p>
                <p className="text-base font-extrabold tabular mt-0.5" style={{ color: 'var(--text-primary)' }}>{formatRp(ownerSalaryPeriod)}</p>
              </div>
              <div className="rounded-xl p-3" style={{ background: labaSetelahGaji >= 0 ? 'var(--success-bg)' : 'var(--danger-bg)' }}>
                <p className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>Untung sebenarnya</p>
                <p className="text-base font-extrabold tabular mt-0.5" style={{ color: labaSetelahGaji >= 0 ? 'var(--success)' : 'var(--danger)' }}>{formatRp(labaSetelahGaji)}</p>
              </div>
            </div>
            <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
              {ownerSalaryMonthly <= 0
                ? 'Gaji pemilik belum diisi, jadi angka di atas belum memperhitungkan tenaga pemilik. Isi supaya terlihat apakah usaha benar-benar untung.'
                : labaSetelahGaji >= 0
                  ? 'Usaha masih untung setelah menghitung gaji pemilik.'
                  : `Usaha belum menutup gaji pemilik: kurang ${formatRp(-labaSetelahGaji)} di periode ini.`}
            </p>

            <div className="pt-3" style={{ borderTop: '1px solid var(--border-2)' }}>
              <p className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>Titik impas periode ini</p>
              {omzetImpas === null ? (
                <p className="text-[12px] mt-1" style={{ color: 'var(--text-muted)' }}>Belum bisa dihitung: belum ada omzet, atau margin kotor (omzet dikurangi HPP) nol/negatif.</p>
              ) : (
                <>
                  <p className="text-[12px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                    Omzet minimal agar tidak rugi: <span className="font-bold tabular">{formatRp(omzetImpas)}</span>. Omzet sekarang <span className="font-bold tabular">{formatRp(totalPendapatan)}</span>
                    {totalPendapatan >= omzetImpas ? ', sudah melewati titik impas.' : `, kurang ${formatRp(omzetImpas - totalPendapatan)} lagi.`}
                  </p>
                  <div className="h-2 rounded-full mt-2 overflow-hidden" style={{ background: 'var(--surface-2)' }} role="progressbar" aria-label="Omzet terhadap titik impas" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(omzetImpas > 0 ? (totalPendapatan / omzetImpas) * 100 : 100))}>
                    <div className="h-full rounded-full" style={{ width: `${Math.min(100, omzetImpas > 0 ? (totalPendapatan / omzetImpas) * 100 : 100)}%`, background: totalPendapatan >= omzetImpas ? 'var(--success)' : 'var(--warning)' }} />
                  </div>
                  <p className="text-[11px] mt-1.5" style={{ color: 'var(--text-muted)' }}>
                    Perkiraan: biaya tetap = seluruh Beban Operasional + gaji pemilik, dibagi margin kotor ({formatPct(pct(labaKotor, totalPendapatan))}). Sebagian beban sebenarnya ikut omzet, jadi angka ini sedikit lebih tinggi dari titik impas riil.
                  </p>
                </>
              )}
            </div>

            <div className="pt-3" style={{ borderTop: '1px solid var(--border-2)' }}>
              <p className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>Dibanding 6 bulan sebelumnya</p>
              {history === null ? (
                <p className="text-[12px] mt-1" style={{ color: 'var(--text-muted)' }}>Memuat riwayat...</p>
              ) : history.avgMarginPct === null ? (
                <p className="text-[12px] mt-1" style={{ color: 'var(--text-muted)' }}>Belum ada omzet di 6 bulan sebelum periode ini, jadi belum ada pembanding.</p>
              ) : (
                <>
                  <p className="text-[12px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                    Margin periode ini <span className="font-bold tabular">{formatPct(marginSetelahGajiPct)}</span> vs rata-rata <span className="font-bold tabular">{formatPct(history.avgMarginPct)}</span> (ditimbang omzet, setelah gaji pemilik)
                    {Math.abs(marginSetelahGajiPct - history.avgMarginPct) < 0.5 ? ': hampir sama.' : marginSetelahGajiPct > history.avgMarginPct ? `: lebih baik ${formatPct(marginSetelahGajiPct - history.avgMarginPct)} poin.` : `: lebih rendah ${formatPct(history.avgMarginPct - marginSetelahGajiPct)} poin.`}
                  </p>
                  <div className="flex gap-2 flex-wrap mt-2">
                    {history.months.map(m => (
                      <span key={m.month} className="text-[11px] tabular rounded-lg px-2 py-1" style={{ background: 'var(--surface-2)', color: m.marginPct < 0 ? 'var(--danger)' : 'var(--text-secondary)' }}>
                        {m.month}: {formatPct(m.marginPct)}
                      </span>
                    ))}
                  </div>
                  {period === 'month' && <p className="text-[11px] mt-1.5" style={{ color: 'var(--text-muted)' }}>Bulan berjalan belum penuh, jadi marginnya bisa masih bergerak.</p>}
                </>
              )}
            </div>
          </div>

          {/* Tabel skala penilaian — disembunyikan default, cuma buat yang mau lihat semua ambang batas
              grade A-E sekaligus, bukan cuma grade yang lagi didapat. */}
          <div className="card overflow-hidden">
            <button type="button" onClick={() => setShowGradeScale(v => !v)}
              className="w-full flex items-center gap-2 px-4 py-3 text-xs font-bold"
              style={{ color: 'var(--accent)' }}>
              <Award size={14} />
              <span className="flex-1 text-left">Skala Penilaian Margin Bersih (Grade A-E)</span>
              {showGradeScale ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            {showGradeScale && (
              <div className="px-5 pb-5" style={{ borderTop: '1px solid var(--border-2)' }}>
                <p className="text-[11px] my-3" style={{ color: 'var(--text-muted)' }}>
                  Indikator internal berdasarkan patokan kasar usaha kuliner/UMKM skala rumahan, bukan standar resmi atau akuntansi baku. Untuk keputusan, andalkan Untung sebenarnya, titik impas, dan perbandingan dengan riwayat toko sendiri di atas.
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[360px] text-left" style={{ borderCollapse: 'collapse' }}>
                    <thead>
                      <tr>
                        <th className="pb-2 pr-3 text-[10.5px] font-bold uppercase tracking-wide" style={{ color: 'var(--text-muted)', borderBottom: '1px solid var(--border-2)' }}>Grade</th>
                        <th className="pb-2 pr-3 text-[10.5px] font-bold uppercase tracking-wide" style={{ color: 'var(--text-muted)', borderBottom: '1px solid var(--border-2)' }}>Margin Bersih</th>
                        <th className="pb-2 pr-3 text-[10.5px] font-bold uppercase tracking-wide" style={{ color: 'var(--text-muted)', borderBottom: '1px solid var(--border-2)' }}>Status</th>
                        <th className="pb-2 text-[10.5px] font-bold uppercase tracking-wide" style={{ color: 'var(--text-muted)', borderBottom: '1px solid var(--border-2)' }}>Arti</th>
                      </tr>
                    </thead>
                    <tbody>
                      {MARGIN_GRADE_SCALE.map(row => {
                        const rc = MARGIN_TIER_COLOR[row.tier];
                        const isCurrent = row.grade === gradeUsaha.grade;
                        return (
                          <tr key={row.grade} style={{ background: isCurrent ? rc.bg : 'transparent' }}>
                            <td className="py-2 pr-3 align-top">
                              <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg text-xs font-extrabold"
                                style={{ background: rc.ring, color: rc.fg }}>{row.grade}</span>
                            </td>
                            <td className="py-2 pr-3 align-top text-xs font-bold tabular whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>{row.range}</td>
                            <td className="py-2 pr-3 align-top text-xs font-bold whitespace-nowrap" style={{ color: rc.fg }}>{row.label}{isCurrent && <span className="ml-1 font-medium" style={{ color: 'var(--text-muted)' }}>(sekarang)</span>}</td>
                            <td className="py-2 align-top text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>{row.desc}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Rekonsiliasi Kas vs Laba — disembunyikan default, cuma buat yang penasaran kenapa Laba
              Bersih beda dari Saldo Kas. Jawaban "uang saya berapa" sudah ada di kartu Saldo Kas Saat
              Ini di atas; jawaban "pendapatan dikurangi pengeluaran" ada di panel di bawah ini yang
              tetap selalu terlihat, jadi panel ini murni penjelasan tambahan yang boleh diabaikan. */}
          <div className="card overflow-hidden">
            <button type="button" onClick={() => setShowRekonsiliasi(v => !v)}
              className="w-full flex items-center gap-2 px-4 py-3 text-xs font-bold"
              style={{ color: 'var(--accent)' }}>
              <Info size={14} />
              <span className="flex-1 text-left">Kenapa Laba Bersih Beda dari Saldo Kas? — Lihat Rekonsiliasi</span>
              {showRekonsiliasi ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            {showRekonsiliasi && (
              <div className="px-5 pb-5" style={{ borderTop: '1px solid var(--border-2)' }}>
                <p className="text-[11px] my-3" style={{ color: 'var(--text-muted)' }}>
                  Laba Bersih bukan saldo kas — ini menunjukkan kenapa keduanya beda di periode ini. Saldo kas RIIL sekarang ada di kartu &quot;Saldo Kas Saat Ini&quot; di bagian atas halaman.
                </p>
                <div className="space-y-2 text-sm">
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Laba Bersih (Akrual)</span>
                    <span className="font-bold tabular">{formatRp(labaBersih)}</span>
                  </div>
                  {selisihStok !== 0 && (
                    <div className="flex items-center justify-between">
                      <span style={{ color: 'var(--text-secondary)' }}>{selisihStok < 0 ? '(+) Kerugian Stok Opname (non-kas)' : '(−) Keuntungan Stok Opname (non-kas)'}</span>
                      <span className="font-bold tabular">{formatRp(-selisihStok)}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>(+) Modal Masuk</span>
                    <span className="font-bold tabular" style={{ color: 'var(--success)' }}>{formatRp(totalModalMasuk)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>(−) Prive</span>
                    <span className="font-bold tabular" style={{ color: 'var(--danger)' }}>{formatRp(totalPrive)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {selisihWaktuPersediaan >= 0 ? '(+) ' : '(−) '}Selisih Waktu Bahan Baku/Produksi
                    </span>
                    <span className="font-bold tabular" style={{ color: selisihWaktuPersediaan >= 0 ? 'var(--success)' : 'var(--danger)' }}>
                      {formatRp(selisihWaktuPersediaan)}
                    </span>
                  </div>
                  {totalBebanNonPnl > 0 && (
                    <div className="flex items-center justify-between">
                      <span style={{ color: 'var(--text-secondary)' }}>(−) Pengeluaran Non-Operasional (tidak masuk Laba Rugi)</span>
                      <span className="font-bold tabular" style={{ color: 'var(--danger)' }}>{formatRp(totalBebanNonPnl)}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between pt-2" style={{ borderTop: '1px solid var(--border-2)' }}>
                    <span className="font-bold" style={{ color: 'var(--text-primary)' }}>= Perubahan Saldo Kas (Periode Ini)</span>
                    <span className="font-extrabold tabular" style={{ color: perubahanSaldoKasPeriode >= 0 ? 'var(--success)' : 'var(--danger)' }}>
                      {formatRp(perubahanSaldoKasPeriode)}
                    </span>
                  </div>
                </div>
                <p className="text-[11px] mt-3" style={{ color: 'var(--text-muted)' }}>
                  {selisihWaktuPersediaan < 0
                    ? `Sedang menumpuk stok/produksi: belanja Bahan Baku & Produksi (${formatRp(totalBebanCogsSourced)}) periode ini lebih besar dari HPP barang yang terjual (${formatRp(hpp)}) — kas keluar lebih dulu dari yang diakui sebagai biaya.`
                    : selisihWaktuPersediaan > 0
                    ? `Menjual dari stok lama: HPP barang yang terjual (${formatRp(hpp)}) periode ini lebih besar dari belanja Bahan Baku & Produksi (${formatRp(totalBebanCogsSourced)}) — biaya yang diakui lebih besar dari kas yang keluar.`
                    : 'Belanja Bahan Baku/Produksi periode ini sama persis dengan HPP barang yang terjual.'}
                </p>
              </div>
            )}
          </div>

          {/* Pendapatan − Pengeluaran (kas) — jawaban langsung ke pertanyaan paling umum, selalu
              terlihat (tidak di-collapse) supaya tidak perlu buka panel apa pun buat lihat ini. */}
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wide flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
              Pendapatan − Pengeluaran (Kas) <InfoTip label={GLOSSARY_LABA_RUGI[6].desc} />
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="card p-4 flex items-center gap-3" style={{ background: 'var(--surface-2)' }}>
                <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: 'rgba(21,128,61,0.15)', color: 'var(--success)' }}>
                  <TrendingUp size={16} />
                </div>
                <div className="min-w-0">
                  <p className="text-lg font-extrabold tabular leading-none truncate" style={{ color: 'var(--success)' }}>{formatRp(totalPendapatan)}</p>
                  <p className="text-[11px] font-medium mt-1" style={{ color: 'var(--text-muted)' }}>Total Pendapatan</p>
                </div>
              </div>
              <div className="card p-4 flex items-center gap-3" style={{ background: 'var(--surface-2)' }}>
                <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: 'rgba(220,38,38,0.15)', color: 'var(--danger)' }}>
                  <TrendingDown size={16} />
                </div>
                <div className="min-w-0">
                  <p className="text-lg font-extrabold tabular leading-none truncate" style={{ color: 'var(--danger)' }}>{formatRp(totalBeban)}</p>
                  <p className="text-[11px] font-medium mt-1" style={{ color: 'var(--text-muted)' }}>Total Beban (Kas)</p>
                </div>
              </div>
              <div className="card p-4 flex items-center gap-3" style={{ background: 'var(--surface-2)' }}>
                <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: labaBersihKasLama >= 0 ? 'rgba(212,105,30,0.15)' : 'rgba(220,38,38,0.15)', color: labaBersihKasLama >= 0 ? 'var(--accent)' : 'var(--danger)' }}>
                  <Wallet size={16} />
                </div>
                <div className="min-w-0">
                  <p className="text-lg font-extrabold tabular leading-none truncate" style={{ color: labaBersihKasLama >= 0 ? 'var(--accent)' : 'var(--danger)' }}>{formatRp(labaBersihKasLama)}</p>
                  <p className="text-[11px] font-medium mt-1" style={{ color: 'var(--text-muted)' }}>{labaBersihKasLama >= 0 ? 'Laba Bersih (Kas)' : 'Rugi Bersih (Kas)'}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Modal & Prive — di luar Laba Rugi operasional */}
          {(totalModalMasuk > 0 || totalPrive > 0) && (
            <div className="card p-4 flex items-center gap-4 flex-wrap" style={{ background: 'var(--surface-2)' }}>
              <div className="flex items-center gap-2">
                <Landmark size={15} style={{ color: 'var(--text-muted)' }} />
                <span className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>Di luar Laba Rugi operasional:</span>
              </div>
              <span className="text-xs font-semibold" style={{ color: 'var(--success)' }}>Modal Masuk {formatRp(totalModalMasuk)}</span>
              <span className="text-xs font-semibold" style={{ color: 'var(--danger)' }}>Prive {formatRp(totalPrive)}</span>
            </div>
          )}

          {/* Chart tren */}
          {trendData.length > 0 && (
            <div className="card p-5">
              <div className="flex items-center gap-4 mb-3">
                <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Tren Pendapatan vs Pengeluaran</p>
                <div className="flex items-center gap-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  <span className="flex items-center gap-1"><span style={{ width: 8, height: 8, borderRadius: 4, background: '#15803D', display: 'inline-block' }} /> Pendapatan</span>
                  <span className="flex items-center gap-1"><span style={{ width: 8, height: 8, borderRadius: 4, background: '#DC2626', display: 'inline-block' }} /> Pengeluaran</span>
                </div>
              </div>
              <TrendChart data={trendData} />
            </div>
          )}

          {/* Penjualan & laba per bulan (satu tahun / rentang bulan) — berdiri sendiri, tidak ikut filter periode */}
          <MonthlyFinanceSection creds={creds} />

          {/* Rincian Pendapatan & Beban */}
          <div className="grid lg:grid-cols-2 gap-4">
            <div className="card overflow-hidden">
              <div className="px-5 py-4 flex items-center gap-2" style={{ borderBottom: '1px solid var(--border-2)' }}>
                <ArrowUpCircle size={15} style={{ color: 'var(--success)' }} />
                <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Rincian Pendapatan</p>
              </div>
              <div className="divide-y divide-[var(--border-2)]" style={{ borderColor: 'var(--border-2)' }}>
                {[
                  { icon: <ShoppingCart size={14} />, label: 'Penjualan Kasir', val: kasirRevenue },
                  { icon: <Globe size={14} />, label: 'Penjualan Online', val: onlineRevenue },
                  { icon: <Store size={14} />, label: 'Pendapatan Konsinyasi', val: consignmentRevenue },
                  { icon: <Coins size={14} />, label: 'Pendapatan Lain-lain', val: totalPendapatanLain },
                ].map((r, i) => (
                  <div key={i} className="px-5 py-3 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>{r.icon}</div>
                    <span className="flex-1 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{r.label}</span>
                    <span className="text-sm font-bold tabular" style={{ color: 'var(--success)' }}>{formatRp(r.val)}</span>
                    <span className="text-xs tabular w-10 text-right" style={{ color: 'var(--text-muted)' }}>
                      {totalPendapatan > 0 ? Math.round((r.val / totalPendapatan) * 100) : 0}%
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="card overflow-hidden">
              <div className="px-5 py-4 flex items-center gap-2" style={{ borderBottom: '1px solid var(--border-2)' }}>
                <ArrowDownCircle size={15} style={{ color: 'var(--danger)' }} />
                <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Rincian Beban (Kas)</p>
              </div>
              {expenseByCategory.size === 0 ? (
                <p className="text-xs text-center py-8" style={{ color: 'var(--text-muted)' }}>Tidak ada pengeluaran di periode ini.</p>
              ) : (
                <>
                  <div className="divide-y divide-[var(--border-2)]" style={{ borderColor: 'var(--border-2)' }}>
                    {[...expenseByCategory.entries()].sort((a, b) => b[1] - a[1]).map(([cat, val]) => {
                      const foldedIntoHpp = expenses.some(e => canonCategory(e.category) === cat && isCogsSourcedExpense(e));
                      return (
                        <div key={cat} className="px-5 py-3 flex items-center gap-3">
                          <span style={{ width: 8, height: 8, borderRadius: 4, background: EXPENSE_CATEGORY_COLORS[cat] ?? '#9CA3AF', flexShrink: 0 }} />
                          <span className="flex-1 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {cat}
                            {foldedIntoHpp && <span className="text-[10px] font-medium ml-1.5" style={{ color: 'var(--text-muted)' }}>(→ masuk HPP saat terjual)</span>}
                            {expenses.some(e => canonCategory(e.category) === cat && isNonPnlExpense(e)) && <span className="text-[10px] font-medium ml-1.5" style={{ color: 'var(--text-muted)' }}>(sebagian/seluruhnya bukan beban operasional)</span>}
                          </span>
                          <span className="text-sm font-bold tabular" style={{ color: 'var(--danger)' }}>{formatRp(val)}</span>
                          <span className="text-xs tabular w-10 text-right" style={{ color: 'var(--text-muted)' }}>
                            {totalBeban > 0 ? Math.round((val / totalBeban) * 100) : 0}%
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <p className="text-[11px] px-5 py-3" style={{ color: 'var(--text-muted)', borderTop: '1px solid var(--border-2)' }}>
                    Total kas keluar periode ini: <span className="font-bold">{formatRp(totalBeban)}</span>. Baris bertanda &quot;→ masuk HPP&quot; sudah dihitung sebagai HPP saat barangnya laku, jadi tidak dijumlah lagi di Beban Operasional supaya tidak dobel.{totalBebanNonPnl > 0 && <> Pengeluaran Non-Operasional ({formatRp(totalBebanNonPnl)}) tetap mengurangi kas tapi tidak dihitung di Beban Operasional.</>}
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <GlossaryPanel open={showGlossary} onToggle={() => setShowGlossary(v => !v)} items={GLOSSARY_JURNAL} />

          <div className="card p-4 flex items-center gap-3 flex-wrap">
            <label className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>Saldo Awal (opsional)</label>
            <NumberInput value={saldoAwalRaw}
              onChange={raw => setSaldoAwalRaw(raw)}
              className="input w-full sm:w-[180px]" style={{ height: 36 }} placeholder="0" />
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Saldo kas nyata sebelum mulai pencatatan di aplikasi ini (disimpan di server, sama di semua perangkat). Dipakai juga sebagai dasar &quot;Saldo Kas Saat Ini&quot; di bagian atas halaman.
            </p>
          </div>

          <p className="text-xs px-1" style={{ color: 'var(--text-muted)' }}>
            Saldo awal periode ini ({from}): <span className="font-bold tabular" style={{ color: 'var(--text-primary)' }}>{formatRp(saldoAwalPeriode)}</span>
          </p>

          {journalWithSaldo.length === 0 ? (
            <div className="card p-12 text-center">
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Tidak ada transaksi di periode ini.</p>
            </div>
          ) : (
            <div className="card overflow-hidden" style={{ borderColor: 'var(--border-2)' }}>
              <div className="hidden lg:flex px-4 py-2.5 items-center gap-3" style={{ borderBottom: '1px solid var(--border-2)', background: 'var(--surface-2)' }}>
                <span className="text-[10px] font-bold uppercase tracking-wide flex-shrink-0 w-24" style={{ color: 'var(--text-muted)' }}>Tanggal</span>
                <span className="flex-1 text-[10px] font-bold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Keterangan</span>
                <span className="text-[10px] font-bold uppercase tracking-wide w-28 text-right flex-shrink-0" style={{ color: 'var(--text-muted)' }}>Debit</span>
                <span className="text-[10px] font-bold uppercase tracking-wide w-28 text-right flex-shrink-0" style={{ color: 'var(--text-muted)' }}>Kredit</span>
                <span className="text-[10px] font-bold uppercase tracking-wide w-28 text-right flex-shrink-0" style={{ color: 'var(--text-muted)' }}>Saldo</span>
              </div>
              <div className="divide-y divide-[var(--border-2)]" style={{ borderColor: 'var(--border-2)' }}>
              {journalDisplay.map((j, i) => (
                <div key={i} className="px-4 py-3 flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-3">
                  <div className="flex items-center gap-3 lg:contents">
                    <span className="text-xs tabular flex-shrink-0 w-24 flex flex-col leading-tight" style={{ color: 'var(--text-muted)' }}>
                      <span>{j.seconds ? new Date(j.seconds * 1000).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: '2-digit' }) : '–'}</span>
                      {j.seconds ? <span className="text-[10px] opacity-70">{new Date(j.seconds * 1000).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</span> : null}
                    </span>
                    {j.invoiceNo ? (
                      <button type="button" onClick={() => onOpenOrder?.(j.invoiceNo!)}
                        className="flex-1 min-w-0 text-sm text-left truncate hover:underline"
                        style={{ color: 'var(--accent)' }} title="Lihat transaksi di menu Pesanan">
                        {j.description}
                      </button>
                    ) : (
                      <span className="flex-1 min-w-0 text-sm truncate" style={{ color: 'var(--text-primary)' }}>{j.description}</span>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2 pl-0 lg:contents">
                    <div className="lg:w-28 lg:flex-shrink-0 min-w-0">
                      <p className="text-[9px] font-bold uppercase tracking-wide lg:hidden" style={{ color: 'var(--text-muted)' }}>Debit</p>
                      <p className="text-sm font-bold tabular truncate lg:text-right" style={{ color: j.debit > 0 ? 'var(--success)' : 'var(--text-muted)' }}>
                        {j.debit > 0 ? formatRp(j.debit) : '–'}
                      </p>
                    </div>
                    <div className="lg:w-28 lg:flex-shrink-0 min-w-0">
                      <p className="text-[9px] font-bold uppercase tracking-wide lg:hidden" style={{ color: 'var(--text-muted)' }}>Kredit</p>
                      <p className="text-sm font-bold tabular truncate lg:text-right" style={{ color: j.kredit > 0 ? 'var(--danger)' : 'var(--text-muted)' }}>
                        {j.kredit > 0 ? formatRp(j.kredit) : '–'}
                      </p>
                    </div>
                    <div className="lg:w-28 lg:flex-shrink-0 min-w-0">
                      <p className="text-[9px] font-bold uppercase tracking-wide lg:hidden" style={{ color: 'var(--text-muted)' }}>Saldo</p>
                      <p className="text-sm font-bold tabular truncate lg:text-right" style={{ color: 'var(--text-primary)' }}>
                        {formatRp(j.saldo)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
              </div>
            </div>
          )}
        </div>
      )}

      {openDetail === 'omzet' && (
        <SummaryDetailModal title="Rincian Omzet" icon={TrendingUp} color="var(--success)"
          rows={omzetDetailRows} total={totalPendapatan} totalLabel="Total Omzet"
          periodLabel={periodLabel} from={from} to={to}
          emptyMessage="Belum ada pendapatan di periode ini." onClose={() => setOpenDetail(null)} />
      )}
      {openDetail === 'hpp' && (
        <SummaryDetailModal title="Rincian HPP" icon={Package} color="#B45309"
          rows={hppDetailRows} total={hpp} totalLabel="Total HPP"
          periodLabel={periodLabel} from={from} to={to}
          emptyMessage="Belum ada produk terjual di periode ini." onClose={() => setOpenDetail(null)} />
      )}
      {openDetail === 'beban' && (
        <SummaryDetailModal title="Rincian Beban Operasional" icon={Receipt} color="var(--danger)"
          rows={bebanOperasionalDetailRows} total={totalBebanOperasional} totalLabel="Total Beban Operasional"
          periodLabel={periodLabel} from={from} to={to}
          emptyMessage="Belum ada beban operasional di periode ini." onClose={() => setOpenDetail(null)} />
      )}
    </div>
  );
}
