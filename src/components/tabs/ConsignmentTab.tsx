'use client';

import { buildRecapsWaSummary, waComposeUrl } from '@/lib/mitra-wa-summary';
import { fetchSignedPdfUrl, openWhatsAppAfter } from '@/lib/pdf-link-client';
import Pagination from '@/components/Pagination';
import { useState, useEffect, useRef } from 'react';
import { useWindowSections, type SectionIcon } from '@/lib/WindowSectionsContext';
import {
  Store, Send, ClipboardList, Plus, Pencil, Trash2, X, Check, Loader2, RefreshCw,
  Clock, AlertTriangle, Phone, MapPin, StickyNote,
  Search, ChevronRight, Upload,
  History, Warehouse, Ban, MessageCircle, PackageCheck, PieChart, ScanLine, FileText, CircleCheck, CircleX, HandCoins, ArrowRightLeft, Receipt,
} from 'lucide-react';
import { ExcelIcon, PdfIcon, DeliveryFormIcon } from '@/components/FileTypeIcons';
import ImageUploadBox from '@/components/ImageUploadBox';
import { type PeriodKey, periodRange, PERIOD_OPTIONS } from '@/lib/period';
import ConsignmentAnalyticsSection, { type ConsignmentAnalyticsData } from '@/components/dashboard/ConsignmentAnalyticsSection';
import ExcelJS from 'exceljs';
import { cellText } from '@/lib/excel-cell';
import { pdf, Document } from '@react-pdf/renderer';
import TopbarPortal from '@/components/TopbarPortal';
import SearchSelect from '@/components/SearchSelect';
import NumberInput from '@/components/NumberInput';
import BarcodeScannerModal from '@/components/BarcodeScannerModal';
import { resolveScannedProductId } from '@/lib/scan';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/Confirm';
import { useViewMode } from '@/lib/useViewMode';
import ViewToggle from '@/components/ViewToggle';
import FinderList, { type FinderColumn } from '@/components/FinderList';
import { useFinderList } from '@/lib/ListChromeContext';
import Tooltip from '@/components/Tooltip';
import { RecordHistoryButton, RecordHistoryPanel } from '@/components/RecordHistory';
import type { PosProduct } from '@/lib/pos-types';
import { useWallets, useWalletBalances, activeWalletOptions } from '@/lib/useWallets';
import { balanceText, useBalanceRefresh } from '@/lib/useBalanceRefresh';
import RecapBillingDialog, { type BillingAction, type SavedInvoice } from '@/components/tabs/RecapBillingDialog';
import { canBillRecap, formatInvoiceDate, isRecapBilled, type RecapInvoiceInfo } from '@/lib/recap-invoices';
import {
  SHIPMENT_EXTRA_COST_TYPES, SHIPMENT_EXTRA_COST_TYPE_ORDER, SHIPMENT_EXTRA_COST_MAX_ROWS, totalExtraCosts,
  type ShipmentExtraCost, type ShipmentExtraCostType,
} from '@/lib/shipment-extra-costs';
import { useBumpData } from '@/lib/data-sync';
import ShipmentNotePDF, { ShipmentNotePDFPage } from '@/lib/pdf/ShipmentNotePDF';
import { buildMitraInvoiceData } from '@/lib/mitra-invoice';
import MitraInvoicePDF, { type MitraInvoiceData } from '@/lib/pdf/MitraInvoicePDF';
import ShipmentHistoryPDF from '@/lib/pdf/ShipmentHistoryPDF';
import { buildShipmentPlanWaMessage } from '@/lib/shipment-plan-wa';
import { buildLocationStockWaMessage } from '@/lib/location-stock-wa';
import { shoppingWaFits, shoppingWaUrl } from '@/lib/shopping-wa';
import RecapNotePDF, { RecapNotePDFPage } from '@/lib/pdf/RecapNotePDF';
import { groupAndMergeRecaps } from '@/lib/consignment-recap-merge';
import { groupAndMergeShipments } from '@/lib/consignment-shipment-merge';
import LocationHistoryPDF from '@/lib/pdf/LocationHistoryPDF';
import LocationsListPDF from '@/lib/pdf/LocationsListPDF';
import DeliveryFormPDF from '@/lib/pdf/DeliveryFormPDF';
import GenericTablePDF from '@/lib/pdf/GenericTablePDF';
import {
  SHIPMENT_IMPORT_COLS, RECAP_IMPORT_COLS, downloadImportTemplate, readImportRows,
  importDateToISO, importNumber, normName,
} from '@/lib/consignment-import';
import { toDataUri } from '@/lib/pdf/logo';
import { useVisiblePolling } from '@/lib/useVisiblePolling';
import PageLoader from '@/components/PageLoader';
import EmptyAddCard from '@/components/EmptyAddCard';
import DateTimeInput, { DateInput } from '@/components/DateTimeInput';
import FilterSelect from '@/components/FilterSelect';
import RecapPaymentDialog from '@/components/tabs/RecapPaymentDialog';
import MitraReceivablesPanel from '@/components/tabs/MitraReceivablesPanel';
import TransferMitraPanel from '@/components/tabs/consignment/TransferMitraPanel';

const API = '';
import { HEADER_BTN_H } from '@/lib/ui-constants';
import { formatRp } from '@/lib/format';
import Field from '@/components/Field';
import Modal from '@/components/Modal';
import type { Action } from '@/types/rbac';
import {
  type ShipmentStatus, SHIPMENT_STATUS_LABEL, normalizeShipmentStatus, approvedShipments, isStaleShipmentDate, STALE_APPROVE_DAYS, BULK_APPROVE_MAX,
} from '@/lib/shipment-status';
import { sendAvailability, type DraftReserve, type SendAvailability } from '@/lib/shipment-availability';
// Locations' load also re-fetches per-location stock (N+1, uncached) — longer than Kasir/
// Pesanan's interval since this one is pricier per tick.
const CONSIGNMENT_POLL_MS = 90_000;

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


function formatDate(seconds?: number) {
  if (!seconds) return '–';
  return new Date(seconds * 1000).toLocaleDateString('id-ID', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function toISODate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

// Format untuk input datetime-local (tanggal + jam bisa diedit, dipakai di form Kirim Stok & Rekap Harian)
function toLocalDateTimeInput(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${toISODate(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function normalizePhone(raw: string) {
  const d = raw.replace(/\D/g, '');
  return d.startsWith('62') ? d : d.startsWith('0') ? '62' + d.slice(1) : '62' + d;
}

type SubTab = 'lokasi' | 'kirim' | 'transfer' | 'rekap' | 'piutang' | 'analitik';
const SUB_TABS: { id: SubTab; label: string; Icon: SectionIcon }[] = [
  { id: 'lokasi', label: 'Lokasi',      Icon: Store },
  { id: 'kirim',  label: 'Kirim Stok',  Icon: Send },
  { id: 'transfer', label: 'Transfer Mitra', Icon: ArrowRightLeft },
  { id: 'rekap',  label: 'Rekap Harian', Icon: ClipboardList },
  { id: 'piutang', label: 'Piutang Mitra', Icon: HandCoins },
  { id: 'analitik', label: 'Analitik',  Icon: PieChart },
];

interface LocationMember { name: string; phone: string }

interface ConsignmentLocation {
  id: string; name: string; contactName: string; contactPhone: string; address: string; note: string; code?: string; logoUrl?: string;
  members?: LocationMember[]; // crew/anggota selain kontak utama
  waGroup?: string | null; // grup WA yang dipasangkan di Teruskan Stok WA
  isActive?: boolean; // undefined/true = aktif; nonaktif tidak muncul di pilihan form Kirim Stok & Rekap
}

// Di luar LocationDetail: komponen yang dibuat di dalam render dibuat ulang (remount) tiap render.
const Label = ({ children }: { children: React.ReactNode }) => (
  <p className="text-[10px] font-semibold uppercase tracking-wide mb-0.5" style={{ color: 'var(--text-muted)' }}>{children}</p>
);

function LocationDetail({ l }: { l: ConsignmentLocation }) {
  const members = l.members ?? [];
  const val = { color: 'var(--text-secondary)' };
  return (
    <div className="px-4 pb-4 pt-3 space-y-3" style={{ background: 'var(--surface-2)', borderTop: '1px solid var(--border-2)' }}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        <div className="min-w-0"><Label>Kode</Label><p className="text-xs font-medium break-words" style={val}>{l.code || '–'}</p></div>
        <div className="min-w-0"><Label>Status</Label><p className="text-xs font-medium" style={val}>{l.isActive === false ? 'Nonaktif' : 'Aktif'}</p></div>
        <div className="min-w-0"><Label>Nama Kontak</Label><p className="text-xs font-medium break-words" style={val}>{l.contactName || '–'}</p></div>
        <div className="min-w-0"><Label>Telepon</Label><p className="text-xs font-medium break-words" style={val}>{l.contactPhone || '–'}</p></div>
        <div className="col-span-2 min-w-0"><Label>Alamat</Label><p className="text-xs font-medium break-words" style={val}>{l.address || '–'}</p></div>
        {l.waGroup && <div className="col-span-2 min-w-0"><Label>Grup WA</Label><p className="text-xs font-medium break-words" style={val}>{l.waGroup}</p></div>}
        {l.note && <div className="col-span-2 min-w-0"><Label>Catatan</Label><p className="text-xs font-medium break-words whitespace-pre-line" style={val}>{l.note}</p></div>}
        <div className="col-span-2 min-w-0">
          <Label>Crew / Anggota{members.length > 0 ? ` (${members.length})` : ''}</Label>
          {members.length === 0 ? (
            <p className="text-xs font-medium" style={val}>–</p>
          ) : (
            <div className="space-y-1">
              {members.map((m, i) => (
                <div key={i} className="flex items-center justify-between gap-3 text-xs font-medium" style={val}>
                  <span className="min-w-0 break-words">{m.name || '–'}</span>
                  <span className="flex items-center gap-1 flex-shrink-0" style={{ color: 'var(--text-muted)' }}>
                    {m.phone && <><Phone size={10} /> {m.phone}</>}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function LocationLogo({ location, size }: { location: { name: string; logoUrl?: string }; size: number }) {
  if (location.logoUrl) {
    return (
      <div className="rounded-xl overflow-hidden flex-shrink-0" style={{ width: size, height: size, background: 'var(--surface)' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={location.logoUrl} alt={location.name} className="w-full h-full" style={{ objectFit: 'contain' }} />
      </div>
    );
  }
  return (
    <div className="rounded-xl flex-shrink-0 flex items-center justify-center"
      style={{ width: size, height: size, background: 'var(--accent-bg)', color: 'var(--accent)' }}>
      <Store size={Math.round(size * 0.45)} />
    </div>
  );
}
type LocationForm = { name: string; contactName: string; contactPhone: string; address: string; note: string; code: string; logoUrl: string; members: LocationMember[]; isActive: boolean };
const EMPTY_LOCATION: LocationForm = { name: '', contactName: '', contactPhone: '', address: '', note: '', code: '', logoUrl: '', members: [], isActive: true };

const LOCATION_CODE_PREFIX = 'MTR';

function nextLocationCode(locations: ConsignmentLocation[]) {
  let max = 0;
  for (const l of locations) {
    const m = new RegExp(`^${LOCATION_CODE_PREFIX}(\\d+)$`, 'i').exec((l.code ?? '').trim());
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `${LOCATION_CODE_PREFIX}${String(max + 1).padStart(3, '0')}`;
}

interface ConsignmentStockItem { productId: string; productName: string; stockQty: number; hargaTitip: number }

interface ShipmentItem { productId: string; productName: string; qty: number; hargaTitip: number; subtotal: number }
interface Shipment {
  id: string; locationId?: string; locationName: string; warehouseId?: string; warehouseName?: string;
  items: ShipmentItem[]; note?: string; createdAt?: { seconds: number };
  // Draft = hanya dokumen (tanpa efek stok/laporan); approved = berlaku; ditolak = final. Baris lama = approved.
  status?: ShipmentStatus; approvedBy?: string | null; approvedAt?: { seconds: number } | null; deliverySeq?: number | null;
  rejectedBy?: string | null; rejectedAt?: { seconds: number } | null; rejectReason?: string | null;
  extraCosts?: ShipmentExtraCost[];
}
const shipmentStatusOf = (s: Shipment): ShipmentStatus => normalizeShipmentStatus(s.status);
// "Jastip Rp10.000 · Biaya Admin Rp2.500" — rincian biaya tambahan per jenis (untuk tooltip/daftar).
const extraCostBreakdownText = (costs: ShipmentExtraCost[]) => SHIPMENT_EXTRA_COST_TYPE_ORDER
  .map(t => ({ t, sum: costs.filter(c => c.type === t).reduce((x, c) => x + c.amount, 0) }))
  .filter(x => x.sum > 0)
  .map(x => `${SHIPMENT_EXTRA_COST_TYPES[x.t].label} ${formatRp(x.sum)}`)
  .join(' · ');
// Baris kecil "Biaya tambahan" di daftar Kirim Stok. Draft = belum jadi pengeluaran.
function ShipmentExtraCostNote({ s, align = 'left' }: { s: Shipment; align?: 'left' | 'right' }) {
  const costs = s.extraCosts ?? [];
  if (costs.length === 0) return null;
  const recorded = shipmentStatusOf(s) === 'approved';
  return (
    <div className="text-[11px] tabular" style={{ color: 'var(--danger)', textAlign: align }}
      title={`${extraCostBreakdownText(costs)} — ${recorded ? 'tercatat di Pengeluaran' : 'dicatat ke Pengeluaran saat di-approve'}. Tidak mengubah nilai titip.`}>
      + biaya {formatRp(totalExtraCosts(costs))}{recorded ? '' : ' (belum dicatat)'}
    </div>
  );
}
const SHIPMENT_STATUS_BADGE: Record<ShipmentStatus, string> = { draft: 'badge-amber', approved: 'badge-green', ditolak: 'badge-red' };

interface RecapItem { productId: string; productName: string; qtySold: number; qtyRetur: number; qtyReject: number; hargaTitip: number; revenue: number }
interface Recap {
  id: string; locationId?: string; locationName: string; items: RecapItem[];
  totalSold: number; totalRetur: number; totalReject: number; totalRevenue: number; note?: string;
  otherCosts?: { label: string; amount: number }[]; totalOtherCosts?: number; grossRevenue?: number;
  paymentStatus?: 'lunas' | 'belum_lunas';
  // Pembayaran sebagian (cicilan): dibayar, sisa piutang, status turunan. Kosong pada rekap lunas lama tanpa cicilan.
  paidAmount?: number; hasPayments?: boolean; remaining?: number; paymentState?: 'belum_lunas' | 'sebagian' | 'lunas';
  invoice?: RecapInvoiceInfo | null; // status Ditagihkan (invoice tempat rekap ini ditagihkan)
  warehouseId?: string; warehouseName?: string;
  createdAt?: { seconds: number };
  walletId?: string | null;
}

interface ConsignmentWarehouse { id: string; name: string }

interface SendRow { productId: string; qty: string; hargaTitip: string }
const EMPTY_SEND_ROW: SendRow = { productId: '', qty: '', hargaTitip: '' };
// Biaya tambahan kirim (Jastip/Admin/Lain-lain): pengeluaran dari dompet, TIDAK mengubah harga titip/total.
interface ExtraCostRow { type: ShipmentExtraCostType; label: string; amount: string; walletId: string }
const EMPTY_EXTRA_COST_ROW: ExtraCostRow = { type: 'jastip', label: '', amount: '', walletId: '' };
const extraCostRowFilled = (r: ExtraCostRow) => (parseFloat(r.amount) || 0) > 0;
const extraCostRowValid = (r: ExtraCostRow) => extraCostRowFilled(r) && !!r.walletId && (r.type !== 'lain' || !!r.label.trim());

// ─── Excel import (Lokasi) ─────────────────────────────────────────────────────
const LOCATION_TEMPLATE_COLS = [
  { header: 'Nama Lokasi*', key: 'name',        width: 24 },
  { header: 'Nama Kontak',  key: 'contactName', width: 20 },
  { header: 'Telepon',      key: 'contactPhone', width: 18 },
  { header: 'Alamat',       key: 'address',     width: 32 },
  { header: 'Catatan',      key: 'note',        width: 28 },
] as const;

type LocationTemplateKey = typeof LOCATION_TEMPLATE_COLS[number]['key'];

function detectLocationColumn(header: string): LocationTemplateKey | null {
  const h = header.toLowerCase();
  if (h.includes('lokasi')) return 'name';
  if (h.includes('kontak')) return 'contactName';
  if (h.includes('telepon') || h.includes('hp') || h.includes('whatsapp') || h.includes('phone')) return 'contactPhone';
  if (h.includes('alamat') || h.includes('address')) return 'address';
  if (h.includes('catatan') || h.includes('note')) return 'note';
  if (h.includes('nama')) return 'name';
  return null;
}

interface LocationStats {
  totalKirim: number; totalSold: number; totalRetur: number; totalReject: number; totalRevenue: number;
  // Kirim Stok berstatus DRAFT (belum di-approve, belum mengubah stok) — SEMUA draft yang masih menunggu,
  // tidak mengikuti filter periode, supaya draft lama tidak terlewat. Tidak ikut Dikirim/Selisih/%.
  draftCount: number; draftQty: number; draftValue: number;
}
const EMPTY_LOCATION_STATS: LocationStats = { totalKirim: 0, totalSold: 0, totalRetur: 0, totalReject: 0, totalRevenue: 0, draftCount: 0, draftQty: 0, draftValue: 0 };
// Batas baca draft untuk ringkasan per lokasi (draft biasanya sedikit; di atas ini angka bisa kurang).
const LOCATION_DRAFT_LIMIT = 1000;

// Filter periode untuk statistik lokasi (sama seperti di tab Laporan).
type LocationPeriodKey = 'today' | '7d' | '30d' | 'month' | 'year' | 'custom';
const LOCATION_PERIOD_OPTIONS: { id: LocationPeriodKey; label: string }[] = [
  { id: 'today', label: 'Hari Ini' },
  { id: '7d',    label: '7 Hari' },
  { id: '30d',   label: '30 Hari' },
  { id: 'month', label: 'Bulan Ini' },
  { id: 'year',  label: 'Tahun Ini' },
  { id: 'custom', label: 'Custom' },
];
function locationToISO(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function locationPeriodRange(period: LocationPeriodKey, customFrom: string, customTo: string): { from: string; to: string } {
  const now = new Date();
  const today = locationToISO(now);
  switch (period) {
    case 'today': return { from: today, to: today };
    case '7d': { const d = new Date(now); d.setDate(d.getDate() - 6); return { from: locationToISO(d), to: today }; }
    case '30d': { const d = new Date(now); d.setDate(d.getDate() - 29); return { from: locationToISO(d), to: today }; }
    case 'month': { const d = new Date(now.getFullYear(), now.getMonth(), 1); const end = new Date(now.getFullYear(), now.getMonth() + 1, 0); return { from: locationToISO(d), to: locationToISO(end) }; }
    case 'year': { const d = new Date(now.getFullYear(), 0, 1); const end = new Date(now.getFullYear(), 11, 31); return { from: locationToISO(d), to: locationToISO(end) }; }
    case 'custom': return { from: customFrom || today, to: customTo || today };
  }
}

// Ringkasan stok saat ini / dikirim / pendapatan / selisih / persentase / jual-retur-reject per
// lokasi (dipakai di table & card, sama seperti di modal Riwayat). Selisih & persentase dihitung
// dari Dikirim vs Pendapatan — menunjukkan seberapa besar nilai titip yang belum "kembali" jadi
// pendapatan (masih di stok lokasi, belum direkap, atau hilang lewat retur/reject).
// `dense`: card grid (Kartu view) keeps each tile in a narrow ~1/3-width column no matter how
// wide the viewport gets, so tiles must cap at 3 columns instead of following viewport breakpoints
// (xl:grid-cols-6 would cram 6 tiles into that narrow card and truncate every label).
// `fluid`: daftar Finder; jumlah kolom mengikuti lebar kontainer daftar (container query `fl`), bukan viewport.
function LocationStatTiles({ stockQty, stockValue, stats, dense = false, fluid = false }: { stockQty: number; stockValue: number; stats: LocationStats; dense?: boolean; fluid?: boolean }) {
  const selisih = stats.totalKirim - stats.totalRevenue;
  const pctLabel = stats.totalKirim > 0 ? `${((stats.totalRevenue / stats.totalKirim) * 100).toFixed(1)}%` : '–';
  const tileLabelCls = "text-[9px] font-semibold uppercase leading-tight whitespace-nowrap overflow-hidden text-ellipsis";
  const tileValueCls = "text-xs font-bold tabular leading-tight mt-0.5 whitespace-nowrap overflow-hidden text-ellipsis";
  return (
    <div className={fluid ? "grid grid-cols-2 @min-[560px]/fl:grid-cols-3 @min-[900px]/fl:grid-cols-6 gap-1.5" : dense ? "grid grid-cols-2 sm:grid-cols-3 gap-1.5" : "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5"}>
      <div className="flex flex-col justify-between px-3 py-2 rounded-lg min-h-[52px] min-w-0" style={{ background: stockQty > 0 ? 'var(--success-bg)' : 'var(--surface-2)' }}>
        <p className={tileLabelCls} style={{ color: 'var(--text-muted)' }}>Stok Saat Ini</p>
        <div className="min-w-0">
          <p className={tileValueCls} style={{ color: stockQty > 0 ? 'var(--success)' : 'var(--text-muted)' }}>{stockQty} pcs</p>
          <p className="text-[10px] tabular leading-tight whitespace-nowrap overflow-hidden text-ellipsis" style={{ color: 'var(--text-muted)' }}>{formatRp(stockValue)}</p>
        </div>
      </div>
      <div className="flex flex-col justify-between px-3 py-2 rounded-lg min-h-[52px] min-w-0" style={{ background: 'var(--surface-2)' }}>
        <p className={tileLabelCls} style={{ color: 'var(--text-muted)' }}>Dikirim</p>
        <p className={tileValueCls} style={{ color: 'var(--text-primary)' }}>{formatRp(stats.totalKirim)}</p>
      </div>
      <div className="flex flex-col justify-between px-3 py-2 rounded-lg min-h-[52px] min-w-0" style={{ background: stats.totalRevenue > 0 ? 'var(--success-bg)' : 'var(--surface-2)' }}>
        <p className={tileLabelCls} style={{ color: 'var(--text-muted)' }}>Pendapatan</p>
        <p className={tileValueCls} style={{ color: stats.totalRevenue > 0 ? 'var(--success)' : 'var(--text-muted)' }}>{formatRp(stats.totalRevenue)}</p>
      </div>
      <div className="flex flex-col justify-between px-3 py-2 rounded-lg min-h-[52px] min-w-0" style={{ background: 'var(--surface-2)' }}>
        <p className={tileLabelCls} style={{ color: 'var(--text-muted)' }}>Selisih</p>
        <p className={tileValueCls} style={{ color: selisih > 0 ? 'var(--warning)' : 'var(--text-primary)' }}>{formatRp(selisih)}</p>
      </div>
      <div className="flex flex-col justify-between px-3 py-2 rounded-lg min-h-[52px] min-w-0" style={{ background: 'var(--surface-2)' }}>
        <p className={tileLabelCls} style={{ color: 'var(--text-muted)' }}>% Terealisasi</p>
        <p className={tileValueCls} style={{ color: 'var(--text-primary)' }}>{pctLabel}</p>
      </div>
      <div className="flex flex-col justify-between px-3 py-2 rounded-lg min-h-[52px] min-w-0" style={{ background: 'var(--surface-2)' }}>
        <p className={tileLabelCls} style={{ color: 'var(--text-muted)' }}>Jual/Retur/Reject</p>
        <p className={tileValueCls} style={{ color: 'var(--text-primary)' }}>{stats.totalSold} / {stats.totalRetur} / {stats.totalReject}</p>
      </div>
      {stats.draftCount > 0 && (
        <div className="col-span-full flex items-center justify-between gap-2 flex-wrap px-3 py-1.5 rounded-lg min-w-0"
          style={{ background: 'var(--accent-bg)', border: '1px dashed var(--accent-border)' }}
          title="Kirim Stok berstatus Draft (semua tanggal) — belum mengubah stok dan belum dihitung di Dikirim/Selisih sampai di-approve.">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold min-w-0" style={{ color: 'var(--accent-dark)' }}>
            <Clock size={11} className="flex-shrink-0" /> Draft kirim belum di-approve · {stats.draftCount} dokumen
          </span>
          <span className="text-xs font-bold tabular whitespace-nowrap" style={{ color: 'var(--accent-dark)' }}>
            {stats.draftQty} pcs · {formatRp(stats.draftValue)}
          </span>
        </div>
      )}
    </div>
  );
}

export default function ConsignmentTab({ creds, products, can, highlightShipmentId, highlightRecapId, highlightTransferId, onHighlightHandled }: {
  creds: string; products: PosProduct[]; can: (a: Action) => boolean;
  highlightShipmentId?: string | null; highlightRecapId?: string | null; highlightTransferId?: string | null; onHighlightHandled?: () => void;
}) {
  const toast   = useToast();
  const confirm = useConfirm();
  const headers = { 'x-admin-auth': creds };
  const wallets = useWallets(creds);
  // Mode jendela: tulisan Mitra memberi tahu jendela lain (Laporan Harian Mitra, Dashboard > Analitik Mitra: 'consignment'; stok produk/gudang: 'products';
  // uang masuk/keluar dompet toko: 'wallets'). Hanya dipanggil setelah penulisan BERHASIL. Klasik: bump no-op.
  const bumpData = useBumpData();
  const bumpMitra = (o: { products?: boolean; wallets?: boolean } = {}) => {
    bumpData('consignment', 'consignment-tab');
    if (o.products) bumpData('products', 'consignment-tab');
    if (o.wallets) bumpData('wallets', 'consignment-tab');
  };
  const [walletBalances, refetchBalances] = useWalletBalances(creds, wallets);
  const walletOptions = activeWalletOptions(wallets, walletBalances);

  const [subTab, setSubTab] = useState<SubTab>('lokasi');
  // Tombol cepat "Transfer stok dari mitra ini" di tab Lokasi -> buka form Transfer Mitra dengan Mitra Asal terisi.
  const [transferPreset, setTransferPreset] = useState<{ locationId: string; n: number } | null>(null);

  // ── Analitik Mitra (kirim/pendapatan/pelunasan lintas lokasi) — agregasi server-side ──
  const [analyticsPeriod, setAnalyticsPeriod] = useState<PeriodKey>('month');
  const [analyticsCustomFrom, setAnalyticsCustomFrom] = useState('');
  const [analyticsCustomTo, setAnalyticsCustomTo] = useState('');
  const [analyticsData, setAnalyticsData] = useState<ConsignmentAnalyticsData | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);

  const fetchAnalytics = async () => {
    setAnalyticsLoading(true);
    try {
      const { from, to } = periodRange(analyticsPeriod, analyticsCustomFrom, analyticsCustomTo);
      const r = await fetch(`${API}/api/analytics/consignment?from=${from}&to=${to}`, { headers });
      if (r.ok) setAnalyticsData(await r.json() as ConsignmentAnalyticsData);
    } catch {}
    setAnalyticsLoading(false);
  };
  useEffect(() => {
    if (subTab !== 'analitik') return;
    fetchAnalytics();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab, analyticsPeriod, analyticsCustomFrom, analyticsCustomTo]);

  // ── Riwayat audit per record (generic, dipakai di 3 list: lokasi/kirim/rekap) ──
  // Beda dengan `historyLocation` di bawah (riwayat bisnis kirim/rekap per lokasi, modal) —
  // ini adalah audit trail siapa membuat/mengubah/menghapus record itu sendiri (collapse inline).
  const [auditHistoryId, setAuditHistoryId] = useState<string | null>(null);
  const [expandedLocId, setExpandedLocId] = useState<string | null>(null);
  const toggleAuditHistory = (id: string) => setAuditHistoryId(cur => cur === id ? null : id);

  // Datang dari klik "Lihat" di modal detail notifikasi (consignment_send / consignment_overdue/recap).
  const [highlightedShipmentId, setHighlightedShipmentId] = useState<string | null>(null);
  const [highlightedRecapId, setHighlightedRecapId] = useState<string | null>(null);
  const shipmentRowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const recapRowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // ── Gudang (untuk tujuan retur/reject di Rekap Harian) ────────
  const [warehouses, setWarehouses] = useState<ConsignmentWarehouse[]>([]);
  const loadWarehouses = async () => {
    const r = await fetch(`${API}/api/warehouses`, { headers });
    if (r.ok) setWarehouses((await r.json() as { warehouses: ConsignmentWarehouse[] }).warehouses);
  };
  useEffect(() => { loadWarehouses(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Info toko (nota/rekap PDF) ──────────────────────────────────
  const [storeInfo, setStoreInfo] = useState<{ storeName?: string; storeTagline?: string; ownerName?: string; ownerSignature?: string; ownerStamp?: string; address?: string; city?: string; whatsapp?: string; logo?: string; storeBankName?: string; storeBankAccountNumber?: string; storeBankAccountHolder?: string }>({});
  const [logoDataUri, setLogoDataUri] = useState<string | undefined>(undefined);
  const [signatureDataUri, setSignatureDataUri] = useState<string | undefined>(undefined);
  const [stampDataUri, setStampDataUri] = useState<string | undefined>(undefined);
  useEffect(() => {
    fetch(`${API}/api/settings`, { headers }).then(async r => {
      if (r.ok) setStoreInfo((await r.json() as { settings: typeof storeInfo }).settings ?? {});
    }).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { toDataUri(storeInfo.logo).then(setLogoDataUri); }, [storeInfo.logo]);
  useEffect(() => { toDataUri(storeInfo.ownerSignature).then(setSignatureDataUri); }, [storeInfo.ownerSignature]);
  useEffect(() => { toDataUri(storeInfo.ownerStamp).then(setStampDataUri); }, [storeInfo.ownerStamp]);
  const storeHeader = {
    name:           storeInfo.storeName?.trim() || 'Cemilan Teh Risma',
    tagline:        storeInfo.storeTagline?.trim() || undefined,
    ownerName:      storeInfo.ownerName?.trim() || undefined,
    ownerSignature: signatureDataUri,
    ownerStamp:     stampDataUri,
    address:        [storeInfo.address, storeInfo.city].filter(Boolean).join(', ') || undefined,
    phone:          storeInfo.whatsapp?.trim() || undefined,
    logo:           logoDataUri,
  };

  // ── Riwayat per lokasi (modal) ─────────────────────────────────
  const [historyLocation,  setHistoryLocation]  = useState<ConsignmentLocation | null>(null);
  const [historyLoading,   setHistoryLoading]   = useState(false);
  const [historyShipments, setHistoryShipments] = useState<Shipment[]>([]);
  const [historyRecaps,    setHistoryRecaps]    = useState<Recap[]>([]);
  const [exportingHistoryExcel, setExportingHistoryExcel] = useState(false);
  const [exportingInvoice,      setExportingInvoice]      = useState(false);
  const [invoiceFrom, setInvoiceFrom] = useState('');
  const [invoiceTo,   setInvoiceTo]   = useState('');
  const [exportingHistoryPdf,   setExportingHistoryPdf]   = useState(false);

  const openLocationHistory = async (l: ConsignmentLocation) => {
    setHistoryLocation(l);
    setHistoryLoading(true);
    try {
      const [sr, rr] = await Promise.all([
        // from=2000-01-01 = seluruh riwayat (konvensi yang sama dengan route recap) — tanpa `from`, API
        // hanya mengembalikan N data terbaru dari SEMUA lokasi, jadi riwayat lama lokasi ini bisa hilang.
        fetch(`${API}/api/consignment/send?from=2000-01-01`, { headers }),
        fetch(`${API}/api/consignment/recap?from=2000-01-01`, { headers }),
      ]);
      const sData = sr.ok ? (await sr.json() as { shipments: Shipment[] }).shipments : [];
      const rData = rr.ok ? (await rr.json() as { recaps: Recap[] }).recaps : [];
      // Hanya shipment approved yang masuk riwayat/invoice/laporan lokasi — draft & ditolak tidak berefek.
      setHistoryShipments(approvedShipments(sData).filter(s => s.locationId === l.id));
      setHistoryRecaps(rData.filter(r => r.locationId === l.id));
    } finally {
      setHistoryLoading(false);
    }
  };
  const closeLocationHistory = () => { setHistoryLocation(null); setHistoryShipments([]); setHistoryRecaps([]); setInvoiceFrom(''); setInvoiceTo(''); };

  // ── Lokasi ───────────────────────────────────────────────────
  const [locations,        setLocations]        = useState<ConsignmentLocation[]>([]);
  const [locationsLoading, setLocationsLoading] = useState(true);
  const [locationStock,    setLocationStock]    = useState<Record<string, ConsignmentStockItem[]>>({});
  const [locationStats,    setLocationStats]    = useState<Record<string, LocationStats>>({});
  const [showLForm,   setShowLForm]   = useState(false);
  const [editingL,    setEditingL]    = useState<ConsignmentLocation | null>(null);
  const [lForm,       setLForm]       = useState<LocationForm>(EMPTY_LOCATION);
  const [savingL,     setSavingL]     = useState(false);
  const [logoUploading, setLogoUploading] = useState(false);
  const [deletingLId, setDeletingLId] = useState<string | null>(null);
  const [locationView, setLocationView] = useViewMode('consignment-locations', 'card');

  const [locationSearch,   setLocationSearch]   = useState('');
  const [locationOnlyInStock, setLocationOnlyInStock] = useState(false);
  const [locationStatus, setLocationStatus] = useState<'semua' | 'aktif' | 'nonaktif'>('semua');
  const [locationPeriod,     setLocationPeriod]     = useState<LocationPeriodKey>('month');
  const [locationCustomFrom, setLocationCustomFrom] = useState('');
  const [locationCustomTo,   setLocationCustomTo]   = useState('');
  const [locationPage,     setLocationPage]     = useState(1);
  const [locationPageSize, setLocationPageSize] = useState(10);
  const [selectedLocationsRaw, setSelectedLocations] = useState<Set<string>>(new Set());
  const [bulkDeletingLocations, setBulkDeletingLocations] = useState(false);
  const [exportingLocations, setExportingLocations] = useState(false);
  const [exportingLocationsPdf, setExportingLocationsPdf] = useState(false);
  const [downloadingDeliveryForm, setDownloadingDeliveryForm] = useState(false);
  const [importingLocations, setImportingLocations] = useState(false);
  const importLocationFileRef = useRef<HTMLInputElement>(null);

  const loadLocationStats = async (ls: ConsignmentLocation[]) => {
    const { from, to } = locationPeriodRange(locationPeriod, locationCustomFrom, locationCustomTo);
    const qs = `from=${from}&to=${to}`;
    const [sr, rr, dr] = await Promise.all([
      fetch(`${API}/api/consignment/send?${qs}`, { headers }),
      fetch(`${API}/api/consignment/recap?${qs}`, { headers }),
      // Draft tanpa batas tanggal: yang masih menunggu approve tetap tampil walau dibuat di luar periode.
      fetch(`${API}/api/consignment/send?status=draft&limit=${LOCATION_DRAFT_LIMIT}`, { headers }),
    ]);
    const sendData  = sr.ok ? (await sr.json() as { shipments: Shipment[] }).shipments : [];
    const recapData = rr.ok ? (await rr.json() as { recaps: Recap[] }).recaps : [];
    const draftData = dr.ok ? (await dr.json() as { shipments: Shipment[] }).shipments : [];
    const stats: Record<string, LocationStats> = {};
    for (const l of ls) stats[l.id] = { ...EMPTY_LOCATION_STATS };
    for (const s of draftData) {
      if (shipmentStatusOf(s) !== 'draft' || !s.locationId || !stats[s.locationId]) continue;
      const st = stats[s.locationId];
      st.draftCount += 1;
      st.draftQty   += s.items.reduce((q, it) => q + it.qty, 0);
      st.draftValue += s.items.reduce((v, it) => v + it.subtotal, 0);
    }
    for (const s of approvedShipments(sendData)) {
      if (!s.locationId || !stats[s.locationId]) continue;
      stats[s.locationId].totalKirim += s.items.reduce((ss, it) => ss + it.subtotal, 0);
    }
    for (const rec of recapData) {
      if (!rec.locationId || !stats[rec.locationId]) continue;
      stats[rec.locationId].totalSold    += rec.totalSold;
      stats[rec.locationId].totalRetur   += rec.totalRetur;
      stats[rec.locationId].totalReject  += rec.totalReject || 0;
      stats[rec.locationId].totalRevenue += rec.totalRevenue;
    }
    setLocationStats(stats);
  };

  const loadLocations = async () => {
    setLocationsLoading(true);
    try {
      const r = await fetch(`${API}/api/consignment/locations`, { headers });
      if (r.ok) {
        const { locations: ls } = await r.json() as { locations: ConsignmentLocation[] };
        setLocations(ls);
        const stockEntries = await Promise.all(ls.map(async l => {
          const stockRes = await fetch(`${API}/api/consignment/locations/${l.id}/stock`, { headers });
          const stock = stockRes.ok ? (await stockRes.json() as { stock: ConsignmentStockItem[] }).stock : [];
          return [l.id, stock] as const;
        }));
        setLocationStock(Object.fromEntries(stockEntries));
        await loadLocationStats(ls);
      }
    } catch {
      // Koneksi gagal — biarkan data lama tampil; polling berikutnya akan mencoba lagi. Tidak dilempar
      // ulang supaya pemanggil (mis. bulk delete) tidak ikut gagal dan tombolnya macet.
    } finally {
      setLocationsLoading(false);
    }
  };
  useEffect(() => { loadLocations(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (locations.length > 0) loadLocationStats(locations); }, [locationPeriod, locationCustomFrom, locationCustomTo]); // eslint-disable-line react-hooks/exhaustive-deps

  const openCreateL = () => { setEditingL(null); setLForm({ ...EMPTY_LOCATION, code: nextLocationCode(locations) }); setShowLForm(true); };
  const openEditL = (l: ConsignmentLocation) => {
    setEditingL(l); setLForm({ name: l.name, contactName: l.contactName, contactPhone: l.contactPhone, address: l.address, note: l.note, code: l.code ?? '', logoUrl: l.logoUrl ?? '', members: l.members ?? [], isActive: l.isActive !== false }); setShowLForm(true);
  };
  const uploadLocationLogo = async (file?: File) => {
    if (!file) return;
    setLogoUploading(true);
    try {
      const bitmap = await createImageBitmap(file);
      const scale  = Math.min(1, 400 / Math.max(bitmap.width, bitmap.height));
      const w = Math.round(bitmap.width * scale);
      const h = Math.round(bitmap.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h);
      const blob: Blob = await new Promise(resolve => canvas.toBlob(b => resolve(b!), 'image/jpeg', 0.85));
      const compressed = new File([blob], file.name.replace(/\.\w+$/, '.jpg'), { type: 'image/jpeg' });
      const form = new FormData();
      form.append('file', compressed);
      const r = await fetch(`${API}/api/upload`, { method: 'POST', headers: { 'x-admin-auth': creds }, body: form });
      if (!r.ok) throw new Error('upload failed');
      const { url } = await r.json() as { url: string };
      setLForm(f => ({ ...f, logoUrl: url }));
    } catch {
      toast.error('Gagal mengunggah logo mitra.');
    } finally {
      setLogoUploading(false);
    }
  };
  const saveLocation = async () => {
    if (!lForm.name.trim()) return;
    setSavingL(true);
    try {
      const r = editingL
        ? await fetch(`${API}/api/consignment/locations/${editingL.id}`, { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(lForm) })
        : await fetch(`${API}/api/consignment/locations`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(lForm) });
      if (r.ok) { bumpMitra(); await loadLocations(); setShowLForm(false); toast.success(editingL ? 'Lokasi berhasil diperbarui.' : 'Lokasi berhasil ditambahkan.'); }
      else {
        const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
        toast.error(d.error ?? 'Gagal menyimpan lokasi.');
      }
    } catch {
      toast.error('Gagal menyimpan lokasi — periksa koneksi internet.');
    } finally {
      setSavingL(false);
    }
  };
  const deleteLocation = async (l: ConsignmentLocation) => {
    if (!await confirm({ message: `Hapus lokasi "${l.name}"? Tindakan ini tidak bisa dibatalkan.`, danger: true })) return;
    setDeletingLId(l.id);
    try {
      const r = await fetch(`${API}/api/consignment/locations/${l.id}`, { method: 'DELETE', headers });
      if (r.ok) {
        bumpMitra();
        setLocations(prev => prev.filter(x => x.id !== l.id));
        setSelectedLocations(s => { const n = new Set(s); n.delete(l.id); return n; });
        toast.success(`"${l.name}" berhasil dihapus.`);
      } else {
        const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
        toast.error(d.error ?? 'Gagal menghapus lokasi.');
      }
    } catch {
      toast.error('Gagal menghapus lokasi — periksa koneksi internet.');
    } finally {
      setDeletingLId(null);
    }
  };

  const locationStockTotals = (id: string) => {
    const stock = locationStock[id] ?? [];
    return {
      qty:   stock.reduce((s, it) => s + it.stockQty, 0),
      value: stock.reduce((s, it) => s + it.stockQty * it.hargaTitip, 0),
    };
  };

  const locationStatsFor = (id: string): LocationStats => locationStats[id] ?? EMPTY_LOCATION_STATS;

  // Sisa stok di mitra terpilih -> satu pesan WA ke nomor WA toko (stok diambil dari data yang sudah dimuat di layar).
  const sendLocationStockWhatsApp = () => {
    const selected = locations.filter(l => selectedLocations.has(l.id));
    if (selected.length === 0) { toast.error('Pilih minimal satu mitra.'); return; }
    const message = buildLocationStockWaMessage(selected.map(l => ({
      locationName: l.name,
      stock: (locationStock[l.id] ?? []).map(s => ({ productId: s.productId, productName: s.productName, stockQty: s.stockQty })),
    })), { storeName: storeHeader.name });
    if (!shoppingWaFits(message)) { toast.error('Pesan terlalu panjang untuk WhatsApp. Pilih lebih sedikit mitra.'); return; }
    const phone = storeInfo.whatsapp?.trim();
    if (!phone) toast.success('Nomor WhatsApp toko belum diisi di Pengaturan — pilih kontak di WhatsApp.');
    window.open(shoppingWaUrl(phone, message), '_blank');
    setSelectedLocations(new Set()); // centang dibersihkan setelah WhatsApp dibuka
  };

  const bulkDeleteLocations = async () => {
    if (selectedLocations.size === 0) return;
    if (!await confirm({ message: `Hapus ${selectedLocations.size} lokasi yang dipilih? Tindakan ini tidak bisa dibatalkan.`, danger: true })) return;
    setBulkDeletingLocations(true);
    const count = selectedLocations.size;
    const ids = [...selectedLocations];
    const results = await Promise.all(ids.map(id => fetch(`${API}/api/consignment/locations/${id}`, { method: 'DELETE', headers }).then(r => r.ok).catch(() => false)));
    const okIds = ids.filter((_, i) => results[i]);
    if (okIds.length > 0) bumpMitra();
    setLocations(prev => prev.filter(l => !okIds.includes(l.id)));
    setSelectedLocations(new Set());
    if (okIds.length === count) toast.success(`${count} lokasi berhasil dihapus.`);
    else toast.error(`Hanya ${okIds.length} dari ${count} lokasi berhasil dihapus.`);
    setBulkDeletingLocations(false);
  };

  const toggleSelectLocation = (id: string) =>
    setSelectedLocations(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const exportLocationsExcel = async (rows: ConsignmentLocation[], label: string) => {
    if (rows.length === 0) { toast.error('Tidak ada lokasi untuk diexport.'); return; }
    setExportingLocations(true);
    try {
      const wb = new ExcelJS.Workbook();
      wb.creator = 'Cemilan Teh Risma Admin';
      wb.created = new Date();
      const ws = wb.addWorksheet('Lokasi Konsinyasi');

      const COLS = [
        { header: 'No',               key: 'no',          width: 6  },
        { header: 'Nama Lokasi',      key: 'name',        width: 24 },
        { header: 'Nama Kontak',      key: 'contactName', width: 20 },
        { header: 'Telepon',         key: 'contactPhone', width: 18 },
        { header: 'Alamat',           key: 'address',     width: 32 },
        { header: 'Stok Titip (pcs)', key: 'stockQty',    width: 16 },
        { header: 'Nilai Stok Titip', key: 'stockValue',  width: 18 },
        { header: 'Catatan',          key: 'note',        width: 28 },
      ];
      const colCount = COLS.length;
      ws.columns = COLS.map(c => ({ key: c.key, width: c.width }));

      ws.mergeCells(1, 1, 1, colCount);
      const titleCell = ws.getCell(1, 1);
      titleCell.value = 'LOKASI KONSINYASI — CEMILAN TEH RISMA';
      titleCell.font = { bold: true, size: 15, color: { argb: 'FFFFFFFF' } };
      titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
      titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC96018' } };
      ws.getRow(1).height = 28;

      ws.mergeCells(2, 1, 2, colCount);
      const subCell = ws.getCell(2, 1);
      const todayLabel = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
      subCell.value = `${rows.length} lokasi (${label}) · Diexport ${todayLabel}`;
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

      rows.forEach((l, i) => {
        const totals = locationStockTotals(l.id);
        const row = ws.addRow({
          no: i + 1,
          name: l.name,
          contactName: l.contactName || '-',
          contactPhone: l.contactPhone || '-',
          address: l.address || '-',
          stockQty: totals.qty,
          stockValue: totals.value,
          note: l.note || '-',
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

        row.getCell('no').alignment       = { horizontal: 'center', vertical: 'middle' };
        row.getCell('stockQty').alignment = { horizontal: 'center', vertical: 'middle' };
        row.getCell('address').alignment  = { horizontal: 'left', vertical: 'top', wrapText: true };
        row.getCell('stockValue').numFmt  = '#,##0';
      });

      const lastColLetter = ws.getColumn(colCount).letter;
      ws.autoFilter = { from: `A${HEADER_ROW_NUM}`, to: `${lastColLetter}${HEADER_ROW_NUM}` };

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const today = new Date().toLocaleDateString('en-CA');
      const a = document.createElement('a');
      a.href = url;
      a.download = `lokasi-konsinyasi-cemilantehrisma-${today}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast.success(`Berhasil export ${rows.length} lokasi (${label}) ke Excel.`);
    } catch {
      toast.error('Gagal membuat file Excel.');
    } finally {
      setExportingLocations(false);
    }
  };

  const downloadDeliveryForm = async () => {
    setDownloadingDeliveryForm(true);
    try {
      const blob = await pdf(<DeliveryFormPDF store={storeHeader} />).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'form-daftar-pengiriman-produk-cemilantehrisma.pdf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Form Daftar Pengiriman Produk berhasil diunduh.');
    } catch {
      toast.error('Gagal membuat file PDF.');
    } finally {
      setDownloadingDeliveryForm(false);
    }
  };

  const exportLocationsPDF = async (rows: ConsignmentLocation[], label: string) => {
    if (rows.length === 0) { toast.error('Tidak ada lokasi untuk diexport.'); return; }
    setExportingLocationsPdf(true);
    try {
      const pdfRows = rows.map((l, i) => {
        const totals = locationStockTotals(l.id);
        return {
          no:          i + 1,
          name:        l.name,
          contactName: l.contactName || undefined,
          contactPhone:l.contactPhone || undefined,
          address:     l.address || undefined,
          stockQty:    totals.qty,
          stockValue:  totals.value,
          note:        l.note || undefined,
        };
      });

      const blob = await pdf(
        <LocationsListPDF
          store={storeHeader}
          data={{
            label,
            generatedAt: new Date().toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
            totalStock:  pdfRows.reduce((s, r) => s + r.stockQty, 0),
            totalValue:  pdfRows.reduce((s, r) => s + r.stockValue, 0),
            rows: pdfRows,
          }}
        />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const today = new Date().toLocaleDateString('en-CA');
      const a = document.createElement('a');
      a.href = url;
      a.download = `lokasi-konsinyasi-cemilantehrisma-${today}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast.success(`Berhasil export ${rows.length} lokasi (${label}) ke PDF.`);
    } catch {
      toast.error('Gagal membuat file PDF.');
    } finally {
      setExportingLocationsPdf(false);
    }
  };

  const downloadLocationTemplate = async () => {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Cemilan Teh Risma Admin';
    wb.created = new Date();
    const ws = wb.addWorksheet('Template Lokasi');
    const colCount = LOCATION_TEMPLATE_COLS.length;
    ws.columns = LOCATION_TEMPLATE_COLS.map(c => ({ key: c.key, width: c.width }));

    ws.mergeCells(1, 1, 1, colCount);
    const titleCell = ws.getCell(1, 1);
    titleCell.value = 'TEMPLATE IMPORT LOKASI KONSINYASI — CEMILAN TEH RISMA';
    titleCell.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC96018' } };
    ws.getRow(1).height = 26;

    ws.mergeCells(2, 1, 2, colCount);
    const noteCell = ws.getCell(2, 1);
    noteCell.value =
      'PETUNJUK: Kolom bertanda (*) wajib diisi. Jangan mengubah judul kolom di baris 3.';
    noteCell.font = { italic: true, size: 10, color: { argb: 'FF6B7280' } };
    noteCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    noteCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF2E9' } };
    ws.getRow(2).height = 30;

    const HEADER_ROW_NUM = 3;
    const headerRow = ws.getRow(HEADER_ROW_NUM);
    LOCATION_TEMPLATE_COLS.forEach((c, i) => { headerRow.getCell(i + 1).value = c.header; });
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
    ws.getColumn('contactPhone').numFmt = '@';

    const exampleRow = ws.addRow({
      name: 'Warung Bu Yanti', contactName: 'Bu Yanti', contactPhone: '081234567890',
      address: 'Jl. Melati No. 3', note: '',
    });
    exampleRow.eachCell(cell => { cell.font = { italic: true, color: { argb: 'FF9CA3AF' } }; });

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'template-lokasi-konsinyasi.xlsx';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const importLocationsFromExcel = async (file: File) => {
    setImportingLocations(true);
    try {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await file.arrayBuffer());
      const ws = wb.worksheets[0];
      if (!ws) { toast.error('File Excel tidak valid.'); return; }

      let headerRowNum = -1;
      let colField = new Map<number, LocationTemplateKey>();
      for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
        const map = new Map<number, LocationTemplateKey>();
        ws.getRow(r).eachCell((cell, colNumber) => {
          const field = detectLocationColumn(cell.value?.toString() ?? '');
          if (field) map.set(colNumber, field);
        });
        if (map.has(1) || [...map.values()].includes('name')) { headerRowNum = r; colField = map; break; }
      }
      if (headerRowNum === -1) {
        toast.error('Kolom "Nama Lokasi" tidak ditemukan. Gunakan template yang disediakan.');
        return;
      }

      const rows: LocationForm[] = [];
      ws.eachRow((row, rowNumber) => {
        if (rowNumber <= headerRowNum) return;
        const raw: Record<string, string> = Object.fromEntries(LOCATION_TEMPLATE_COLS.map(c => [c.key, '']));
        row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
          const field = colField.get(colNumber);
          if (!field) return;
          raw[field] = cellText(cell.value);
        });
        if (!raw.name.trim()) return;
        rows.push({ name: raw.name, contactName: raw.contactName, contactPhone: raw.contactPhone, address: raw.address, note: raw.note, code: '', logoUrl: '', members: [], isActive: true });
      });

      if (rows.length === 0) {
        toast.error('Tidak ada data lokasi valid pada file tersebut.');
        return;
      }

      let created = 0;
      for (const row of rows) {
        const r = await fetch(`${API}/api/consignment/locations`, {
          method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(row),
        });
        if (r.ok) created++;
      }
      if (created > 0) bumpMitra();
      await loadLocations();
      const failed = rows.length - created;
      toast.success(`${created} lokasi berhasil diimpor.${failed > 0 ? ` ${failed} baris gagal.` : ''}`);
    } catch {
      toast.error('Gagal membaca file Excel. Pastikan format sesuai template.');
    } finally {
      setImportingLocations(false);
    }
  };

  const filteredLocations = locations.filter(l => {
    if (locationOnlyInStock && locationStockTotals(l.id).qty <= 0) return false;
    if (locationStatus === 'aktif' && l.isActive === false) return false;
    if (locationStatus === 'nonaktif' && l.isActive !== false) return false;
    if (!locationSearch) return true;
    const q = locationSearch.toLowerCase();
    return l.name.toLowerCase().includes(q)
      || l.contactName.toLowerCase().includes(q)
      || l.contactPhone.toLowerCase().includes(q)
      || l.address.toLowerCase().includes(q)
      || (l.code ?? '').toLowerCase().includes(q);
  }).sort((a, b) => Number(a.isActive === false) - Number(b.isActive === false)); // aktif di atas, nonaktif di bawah
  // Seleksi ∩ terfilter: lokasi yang tersembunyi filter/pencarian tidak ikut aksi massal (hapus/WA/export terpilih).
  const filteredLocationsIds = new Set(filteredLocations.map(x => x.id));
  const selectedLocations = new Set([...selectedLocationsRaw].filter(id => filteredLocationsIds.has(id)));
  const totalLocationPages   = Math.max(1, Math.ceil(filteredLocations.length / locationPageSize));
  const safeLocationPage     = Math.min(locationPage, totalLocationPages);
  const paginatedLocations   = filteredLocations.slice((safeLocationPage - 1) * locationPageSize, safeLocationPage * locationPageSize);
  const goLocationPage       = (p: number) => setLocationPage(Math.max(1, Math.min(p, totalLocationPages)));
  const resetLocationPage    = () => setLocationPage(1);

  const togglePageAllLocations = () => {
    const pageIds     = paginatedLocations.map(l => l.id);
    const allSelected = pageIds.every(id => selectedLocations.has(id));
    setSelectedLocations(s => {
      const n = new Set(s);
      if (allSelected) pageIds.forEach(id => n.delete(id));
      else             pageIds.forEach(id => n.add(id));
      return n;
    });
  };

  // ── Kirim Stok ───────────────────────────────────────────────
  const [showSendForm,   setShowSendForm]   = useState(false);
  const [editingShipment, setEditingShipment] = useState<Shipment | null>(null);
  const [sendLocationId,  setSendLocationId]  = useState('');
  const [sendWarehouseId, setSendWarehouseId] = useState('');
  const [sendRows,       setSendRows]       = useState<SendRow[]>([{ ...EMPTY_SEND_ROW }]);
  const [sendNote,       setSendNote]       = useState('');
  const [sendSeq,        setSendSeq]        = useState(''); // urutan pengiriman (opsional) untuk WA Rencana Kirim
  const [sendExtraCosts, setSendExtraCosts] = useState<ExtraCostRow[]>([]);
  // Stok per produk di gudang asal terpilih (panduan di form; validasi sebenarnya saat approve). null = belum dimuat.
  // Disimpan bersama warehouseId-nya: ganti gudang / buka ulang form langsung jatuh ke "memuat" tanpa setState di effect.
  const [sendWsLoaded, setSendWsLoaded] = useState<{ warehouseId: string; n: number; stocks: Record<string, number>; drafts: Record<string, DraftReserve> } | null>(null);
  const [sendWsReq, setSendWsReq] = useState(0); // naik tiap form dibuka → stok dimuat ulang (angka terkini)
  const sendWsStock = showSendForm && sendWarehouseId && sendWsLoaded?.warehouseId === sendWarehouseId && sendWsLoaded.n === sendWsReq
    ? sendWsLoaded : null;
  useEffect(() => {
    if (!showSendForm || !sendWarehouseId) return;
    let cancelled = false;
    const n = sendWsReq;
    // Draft yang sedang diedit dikecualikan supaya qty-nya tidak terhitung dua kali.
    const exclude = editingShipment ? `&excludeShipmentId=${encodeURIComponent(editingShipment.id)}` : '';
    fetch(`${API}/api/consignment/warehouse-stock?warehouseId=${encodeURIComponent(sendWarehouseId)}${exclude}`, { headers })
      .then(r => r.ok ? r.json() as Promise<{ stocks: { productId: string; stockQty: number }[]; drafts?: Record<string, DraftReserve> }> : null)
      .then(d => { if (!cancelled && d) setSendWsLoaded({ warehouseId: sendWarehouseId, n, stocks: Object.fromEntries(d.stocks.map(x => [x.productId, x.stockQty])), drafts: d.drafts ?? {} }); })
      .catch(() => { /* info saja — gagal muat tidak menghalangi input */ });
    return () => { cancelled = true; };
  }, [showSendForm, sendWarehouseId, sendWsReq]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sendDate,       setSendDate]       = useState(() => toLocalDateTimeInput(new Date()));
  const [sending,        setSending]        = useState(false);
  const [shipments,        setShipments]        = useState<Shipment[]>([]);
  const [shipmentsLoading, setShipmentsLoading] = useState(true);
  const [shipmentView, setShipmentView] = useViewMode('consignment-shipments', 'table');

  const [shipmentSearch,   setShipmentSearch]   = useState('');
  const [shipmentPeriod,     setShipmentPeriod]     = useState<PeriodKey>('month');
  const [shipmentCustomFrom, setShipmentCustomFrom] = useState('');
  const [shipmentCustomTo,   setShipmentCustomTo]   = useState('');
  const [shipmentPage,     setShipmentPage]     = useState(1);
  const [shipmentPageSize, setShipmentPageSize] = useState(10);
  const [selectedShipmentsRaw, setSelectedShipments] = useState<Set<string>>(new Set());
  const [exportingShipments, setExportingShipments] = useState(false);
  const [exportingShipmentsPdf, setExportingShipmentsPdf] = useState(false);
  const [importingShipments, setImportingShipments] = useState(false);
  const importShipmentFileRef = useRef<HTMLInputElement>(null);
  const [deletingShipmentId, setDeletingShipmentId] = useState<string | null>(null);
  const [bulkDeletingShipments, setBulkDeletingShipments] = useState(false);
  const [printingShipmentId, setPrintingShipmentId] = useState<string | null>(null);
  const [printingShipmentsBulk, setPrintingShipmentsBulk] = useState(false);
  const [shipmentStatusFilter, setShipmentStatusFilter] = useState<'semua' | ShipmentStatus>('semua');
  const [approvingShipmentId, setApprovingShipmentId] = useState<string | null>(null);
  const [bulkApprovingShipments, setBulkApprovingShipments] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<Shipment | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejecting, setRejecting] = useState(false);

  const loadShipments = async () => {
    setShipmentsLoading(true);
    const { from, to } = periodRange(shipmentPeriod, shipmentCustomFrom, shipmentCustomTo);
    try {
      const r = await fetch(`${API}/api/consignment/send?from=${from}&to=${to}`, { headers });
      if (r.ok) setShipments((await r.json() as { shipments: Shipment[] }).shipments);
    } catch {
      // Koneksi gagal — biarkan data lama tampil; polling berikutnya akan mencoba lagi. Tidak dilempar
      // ulang supaya pemanggil (mis. bulk delete) tidak ikut gagal dan tombolnya macet.
    } finally {
      setShipmentsLoading(false);
    }
  };
  // Kosongkan pilihan saat periode diganti — baris periode lama tidak terlihat lagi, jadi jangan sampai
  // ikut terhapus lewat bulk delete (atau bikin jumlah "dipilih" beda dengan yang diexport).
  useEffect(() => { setSelectedShipments(new Set()); loadShipments(); }, [shipmentPeriod, shipmentCustomFrom, shipmentCustomTo]); // eslint-disable-line react-hooks/exhaustive-deps

  const addSendRow    = () => setSendRows(prev => [...prev, { ...EMPTY_SEND_ROW }]);
  const removeSendRow = (i: number) => setSendRows(prev => prev.filter((_, idx) => idx !== i));
  const updateSendRow = (i: number, patch: Partial<SendRow>) => setSendRows(prev => prev.map((r, idx) => idx === i ? { ...r, ...patch } : r));
  const [showSendScanner, setShowSendScanner] = useState(false);
  const handleSendScan = (text: string) => {
    const productId = resolveScannedProductId(text, products);
    if (!productId) { toast.error('Produk tidak dikenali dari QR ini.'); return { ok: false, label: 'Produk tidak dikenali' }; }
    const product = products.find(p => p.id === productId)!;
    setSendRows(prev => {
      const existingIdx = prev.findIndex(r => r.productId === productId);
      if (existingIdx >= 0) {
        const nextQty = (parseFloat(prev[existingIdx].qty) || 0) + 1;
        return prev.map((r, i) => i === existingIdx ? { ...r, qty: String(nextQty) } : r);
      }
      const emptyIdx = prev.findIndex(r => !r.productId);
      if (emptyIdx >= 0) return prev.map((r, i) => i === emptyIdx ? { ...r, productId, qty: '1' } : r);
      return [...prev, { productId, qty: '1', hargaTitip: '' }];
    });
    toast.success(`+1 ${product.name}`);
    return { ok: true, label: `+1 ${product.name}` };
  };

  const addExtraCostRow    = () => setSendExtraCosts(prev => prev.length >= SHIPMENT_EXTRA_COST_MAX_ROWS ? prev : [...prev, { ...EMPTY_EXTRA_COST_ROW }]);
  const removeExtraCostRow = (i: number) => setSendExtraCosts(prev => prev.filter((_, idx) => idx !== i));
  const updateExtraCostRow = (i: number, patch: Partial<ExtraCostRow>) => setSendExtraCosts(prev => prev.map((r, idx) => idx === i ? { ...r, ...patch } : r));
  // Baris yang nominalnya kosong diabaikan; yang terisi wajib lengkap (dompet, dan keterangan untuk Lain-lain).
  const filledExtraCosts = sendExtraCosts.filter(extraCostRowFilled);
  const extraCostsValid = filledExtraCosts.every(extraCostRowValid);
  const sendExtraTotal = filledExtraCosts.reduce((t, r) => t + (parseFloat(r.amount) || 0), 0);
  // Dompet yang tersimpan di pengiriman lama tapi kini nonaktif tetap ditampilkan supaya pilihannya tidak hilang diam-diam.
  const extraCostWalletOptions = (current: string) => current && !walletOptions.some(o => o.value === current)
    ? [...walletOptions, { value: current, label: `${wallets.find(w => w.id === current)?.name ?? 'Dompet'} (nonaktif)`, sublabel: undefined }]
    : walletOptions;

  // Stok tersedia untuk dikirim per produk = min(stok gudang asal, stok toko), masing-masing dikurangi draft lain
  // yang belum di-approve (lihat shipment-availability.ts).
  // Edit pengiriman APPROVED: stoknya sudah terpotong oleh pengiriman ini, jadi qty lamanya dikembalikan dulu.
  const sendAvailableOf = (productId: string): SendAvailability | null => {
    if (!sendWsStock) return null;
    const editedApproved = editingShipment && shipmentStatusOf(editingShipment) === 'approved';
    const oldQty = editedApproved ? editingShipment.items.filter(it => it.productId === productId).reduce((q, it) => q + it.qty, 0) : 0;
    const wsQty = (sendWsStock.stocks[productId] ?? 0) + (editedApproved && editingShipment.warehouseId === sendWarehouseId ? oldQty : 0);
    const storeQty = products.find(p => p.id === productId)?.stockQty;
    return sendAvailability(wsQty, storeQty == null ? null : storeQty + oldQty, sendWsStock.drafts[productId]);
  };
  // Qty yang sudah diinput per produk (baris ganda produk yang sama dijumlah, seperti validasi server).
  const sendQtyByProduct = sendRows.reduce<Record<string, number>>((m, r) => {
    if (r.productId) m[r.productId] = (m[r.productId] ?? 0) + (parseFloat(r.qty) || 0);
    return m;
  }, {});
  const sendShortProducts = Object.keys(sendQtyByProduct).filter(pid => {
    const a = sendAvailableOf(pid);
    return a !== null && sendQtyByProduct[pid] > a.available;
  });

  const sendTotal = sendRows.reduce((s, r) => s + (parseFloat(r.qty) || 0) * (parseFloat(r.hargaTitip) || 0), 0);
  const sendTotalQty = sendRows.reduce((s, r) => s + (parseFloat(r.qty) || 0), 0);
  // Tanggal wajib valid — `new Date('').toISOString()` melempar RangeError saat submit, jadi tombol
  // dinonaktifkan dulu kalau kolom Tanggal dikosongkan.
  const canSubmitSend = !!sendLocationId && !!sendWarehouseId && !isNaN(new Date(sendDate).getTime()) && extraCostsValid
    && sendRows.some(r => r.productId && (parseFloat(r.qty) || 0) > 0 && (parseFloat(r.hargaTitip) || 0) > 0);

  const openCreateSend = () => {
    setEditingShipment(null); setSendLocationId(''); setSendWarehouseId(''); setSendRows([{ ...EMPTY_SEND_ROW }]); setSendNote(''); setSendSeq('');
    setSendExtraCosts([]);
    setSendDate(toLocalDateTimeInput(new Date()));
    setSendWsReq(n => n + 1);
    setShowSendForm(true);
  };
  const openSendForLocation = (l: ConsignmentLocation) => {
    if (l.isActive === false) { toast.error('Mitra nonaktif tidak bisa dikirimi stok.'); return; }
    openCreateSend();
    setSendLocationId(l.id);
  };
  const openTransferForLocation = (l: ConsignmentLocation) => {
    if (l.isActive === false) { toast.error('Mitra nonaktif tidak bisa jadi asal transfer.'); return; }
    // Form transfer dibuka di tempat (modal), seperti Kirim/Rekap cepat: tidak pindah sub-tab.
    setTransferPreset({ locationId: l.id, n: Date.now() });
  };
  const openEditSend = (s: Shipment) => {
    setEditingShipment(s);
    setSendLocationId(s.locationId ?? '');
    setSendWarehouseId(s.warehouseId ?? '');
    // hargaTitip bisa desimal (rata-rata tertimbang saat server gabungkan baris produk duplikat
    // dalam satu Kirim) — NumberInput cuma untuk Rupiah bulat & buang titik desimal kalau tidak
    // dibulatkan dulu (sama seperti bug avgCost Bahan Baku).
    setSendRows(s.items.map(it => ({ productId: it.productId, qty: String(it.qty), hargaTitip: String(Math.round(it.hargaTitip)) })));
    setSendNote(s.note ?? '');
    setSendSeq(s.deliverySeq ? String(s.deliverySeq) : '');
    setSendExtraCosts((s.extraCosts ?? []).map(c => ({ type: c.type, label: c.label, amount: String(c.amount), walletId: c.walletId })));
    setSendWsReq(n => n + 1);
    setSendDate(s.createdAt?.seconds ? toLocalDateTimeInput(new Date(s.createdAt.seconds * 1000)) : toLocalDateTimeInput(new Date()));
    setShowSendForm(true);
  };

  // approveNow: simpan lalu langsung approve (hanya yang berizin approve; form baru atau edit draft).
  const submitSend = async (approveNow = false) => {
    if (!canSubmitSend) return;
    if (approveNow) {
      if (!can('approve')) return;
      const stale = isStaleShipmentDate(Math.floor(new Date(sendDate).getTime() / 1000));
      if (stale && !await confirm({ title: 'Simpan & Approve', message: `Tanggal kirim lebih dari ${STALE_APPROVE_DAYS} hari lalu — dampaknya ke laporan tercatat di tanggal kirim tersebut, bukan hari ini. Lanjutkan?` })) return;
    }
    setSending(true);
    try {
      const location = locations.find(l => l.id === sendLocationId)!;
      const warehouse = warehouses.find(w => w.id === sendWarehouseId)!;
      const items = sendRows
        .filter(r => r.productId && (parseFloat(r.qty) || 0) > 0 && (parseFloat(r.hargaTitip) || 0) > 0)
        .map(r => {
          const p = products.find(pp => pp.id === r.productId)!;
          return { productId: p.id, productName: p.name, qty: parseFloat(r.qty) || 0, hargaTitip: parseFloat(r.hargaTitip) || 0 };
        });
      const body = JSON.stringify({
        locationId: location.id, locationName: location.name,
        warehouseId: warehouse.id, warehouseName: warehouse.name,
        items, note: sendNote, date: new Date(sendDate).toISOString(),
        deliverySeq: sendSeq.trim() === '' ? null : Number(sendSeq),
        extraCosts: filledExtraCosts.map(r => ({ type: r.type, label: r.label.trim(), amount: Math.round(parseFloat(r.amount) || 0), walletId: r.walletId })),
      });
      const res = editingShipment
        ? await fetch(`${API}/api/consignment/send/${editingShipment.id}`, {
            method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body,
          })
        : await fetch(`${API}/api/consignment/send`, {
            method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body,
          });
      const data = await res.json() as { id?: string; error?: string };
      if (!res.ok) { toast.error(data.error ?? 'Gagal menyimpan pengiriman.'); return; }
      const shipmentId = editingShipment?.id ?? data.id;
      let approveError: string | null = null;
      if (approveNow && shipmentId) {
        try {
          const ar = await fetch(`${API}/api/consignment/send/${shipmentId}/approve`, { method: 'POST', headers });
          if (!ar.ok) approveError = ((await ar.json().catch(() => ({}))) as { error?: string }).error ?? 'Gagal meng-approve pengiriman.';
        } catch { approveError = 'Gagal meng-approve pengiriman — periksa koneksi internet.'; }
      }
      // Stok produk/gudang berubah bila pengiriman di-approve atau riwayat yang sudah berefek diedit.
      const effected = !!editingShipment || (approveNow && !approveError);
      // Biaya tambahan jadi Pengeluaran (memotong saldo dompet) saat approve / edit pengiriman approved.
      const touchesWallets = effected && (filledExtraCosts.length > 0 || (editingShipment?.extraCosts?.length ?? 0) > 0);
      bumpMitra({ products: effected, wallets: touchesWallets });
      if (touchesWallets) refetchBalances();
      if (approveNow && approveError) toast.error(`Draft ke "${location.name}" tersimpan, tetapi approve gagal: ${approveError}`);
      else if (approveNow) toast.success(`Pengiriman ke "${location.name}" disimpan dan di-approve.`);
      else toast.success(editingShipment ? 'Riwayat kirim berhasil diperbarui.' : `Draft pengiriman ke "${location.name}" disimpan — perlu di-approve agar stok berpindah.`);
      setShowSendForm(false); setEditingShipment(null);
      setSendLocationId(''); setSendWarehouseId(''); setSendRows([{ ...EMPTY_SEND_ROW }]); setSendNote(''); setSendSeq(''); setSendExtraCosts([]);
      await Promise.all([loadShipments(), loadLocations()]);
    } finally { setSending(false); }
  };

  const exportShipmentsExcel = async (allRows: Shipment[], label: string) => {
    // Draft/ditolak bukan data laporan — tidak ikut diexport.
    const rows = approvedShipments(allRows);
    if (rows.length === 0) { toast.error('Tidak ada riwayat kirim berstatus approved untuk diexport.'); return; }
    setExportingShipments(true);
    try {
      const wb = new ExcelJS.Workbook();
      wb.creator = 'Cemilan Teh Risma Admin';
      wb.created = new Date();
      const ws = wb.addWorksheet('Riwayat Kirim');

      const COLS = [
        { header: 'No',        key: 'no',       width: 6  },
        { header: 'Lokasi',    key: 'location', width: 24 },
        { header: 'Tanggal',   key: 'date',     width: 20 },
        { header: 'Produk',    key: 'items',    width: 44 },
        { header: 'Total Nilai Titip', key: 'total', width: 18 },
        { header: 'Catatan',   key: 'note',     width: 26 },
      ];
      const colCount = COLS.length;
      ws.columns = COLS.map(c => ({ key: c.key, width: c.width }));

      ws.mergeCells(1, 1, 1, colCount);
      const titleCell = ws.getCell(1, 1);
      titleCell.value = 'RIWAYAT KIRIM STOK KONSINYASI — CEMILAN TEH RISMA';
      titleCell.font = { bold: true, size: 15, color: { argb: 'FFFFFFFF' } };
      titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
      titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC96018' } };
      ws.getRow(1).height = 28;

      ws.mergeCells(2, 1, 2, colCount);
      const subCell = ws.getCell(2, 1);
      const todayLabel = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
      subCell.value = `${rows.length} pengiriman (${label}) · Diexport ${todayLabel}`;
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
          no: i + 1,
          location: s.locationName,
          date: formatDate(s.createdAt?.seconds),
          items: s.items.map(it => `${it.productName} (${it.qty} pcs)`).join(', '),
          total: s.items.reduce((sum, it) => sum + it.subtotal, 0),
          note: s.note || '-',
        });
        const zebraFill = i % 2 === 0 ? 'FFFFF7ED' : 'FFFFFFFF';
        row.eachCell(cell => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraFill } };
          cell.border = {
            top: { style: 'thin', color: { argb: 'FFE5E7EB' } }, bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
            left: { style: 'thin', color: { argb: 'FFE5E7EB' } }, right: { style: 'thin', color: { argb: 'FFE5E7EB' } },
          };
          cell.alignment = { vertical: 'middle', wrapText: false };
        });
        row.getCell('no').alignment    = { horizontal: 'center', vertical: 'middle' };
        row.getCell('items').alignment = { horizontal: 'left', vertical: 'top', wrapText: true };
        row.getCell('total').numFmt    = '#,##0';
      });

      const lastColLetter = ws.getColumn(colCount).letter;
      ws.autoFilter = { from: `A${HEADER_ROW_NUM}`, to: `${lastColLetter}${HEADER_ROW_NUM}` };

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const today = new Date().toLocaleDateString('en-CA');
      const a = document.createElement('a');
      a.href = url;
      a.download = `riwayat-kirim-konsinyasi-${today}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast.success(`Berhasil export ${rows.length} riwayat kirim (${label}) ke Excel.`);
    } catch {
      toast.error('Gagal membuat file Excel.');
    } finally {
      setExportingShipments(false);
    }
  };

  const exportShipmentsPDF = async (allRows: Shipment[], label: string) => {
    const rows = approvedShipments(allRows);
    if (rows.length === 0) { toast.error('Tidak ada riwayat kirim berstatus approved untuk diexport.'); return; }
    setExportingShipmentsPdf(true);
    try {
      const blob = await pdf(
        <ShipmentHistoryPDF
          store={storeHeader}
          data={{
            label,
            generatedAt: new Date().toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
            groups: rows.map(s => ({
              date: formatDate(s.createdAt?.seconds),
              locationName: s.locationName,
              warehouseName: s.warehouseName || undefined,
              note: s.note || undefined,
              items: s.items,
              total: s.items.reduce((sum, it) => sum + it.subtotal, 0),
            })),
          }}
        />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `riwayat-kirim-konsinyasi-${new Date().toLocaleDateString('en-CA')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Berhasil export ${rows.length} riwayat kirim (${label}) ke PDF.`);
    } catch {
      toast.error('Gagal membuat file PDF.');
    } finally {
      setExportingShipmentsPdf(false);
    }
  };

  const downloadShipmentTemplate = () => downloadImportTemplate({
    title: 'TEMPLATE IMPORT KIRIM STOK KONSINYASI — CEMILAN TEH RISMA',
    sheetName: 'Template Kirim',
    note: 'PETUNJUK: Kolom bertanda (*) wajib diisi. Satu baris = satu produk; baris dengan Lokasi, Gudang, Tanggal, dan Catatan yang sama digabung jadi satu pengiriman. '
      + 'Nama Lokasi, Gudang, dan Produk harus sama persis dengan yang ada di sistem. Tanggal format YYYY-MM-DD (kosong = hari ini). Stok gudang akan berkurang. Jangan mengubah judul kolom di baris 3.',
    cols: SHIPMENT_IMPORT_COLS,
    filename: 'template-kirim-konsinyasi.xlsx',
  });

  const importShipmentsFromExcel = async (file: File) => {
    setImportingShipments(true);
    try {
      const rows = await readImportRows(file, SHIPMENT_IMPORT_COLS);
      if (rows.length === 0) { toast.error('Tidak ada data pada file tersebut.'); return; }

      const errors: string[] = [];
      type Group = { location: ConsignmentLocation; warehouse: ConsignmentWarehouse; date: string; note: string; items: { productId: string; productName: string; qty: number; hargaTitip: number }[] };
      const groups = new Map<string, Group>();
      for (const { rowNumber, values: v } of rows) {
        const location  = locations.find(l => normName(l.name) === normName(v.location));
        const warehouse = warehouses.find(w => normName(w.name) === normName(v.warehouse));
        const product   = products.find(p => normName(p.name) === normName(v.product));
        const date      = importDateToISO(v.date);
        const qty       = importNumber(v.qty);
        const harga     = importNumber(v.hargaTitip);
        if (!location)  { errors.push(`Baris ${rowNumber}: lokasi "${v.location}" tidak ditemukan`); continue; }
        if (!warehouse) { errors.push(`Baris ${rowNumber}: gudang "${v.warehouse}" tidak ditemukan`); continue; }
        if (!product)   { errors.push(`Baris ${rowNumber}: produk "${v.product}" tidak ditemukan`); continue; }
        if (!date)      { errors.push(`Baris ${rowNumber}: tanggal "${v.date}" tidak valid`); continue; }
        if (!(qty > 0) || !(harga > 0)) { errors.push(`Baris ${rowNumber}: Qty dan Harga Titip harus lebih dari 0`); continue; }
        const key = [location.id, warehouse.id, v.date.trim(), v.note.trim()].join('|');
        const g = groups.get(key) ?? { location, warehouse, date, note: v.note.trim(), items: [] };
        g.items.push({ productId: product.id, productName: product.name, qty, hargaTitip: harga });
        groups.set(key, g);
      }

      let created = 0;
      for (const g of groups.values()) {
        const res = await fetch(`${API}/api/consignment/send`, {
          method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            locationId: g.location.id, locationName: g.location.name,
            warehouseId: g.warehouse.id, warehouseName: g.warehouse.name,
            items: g.items, note: g.note, date: g.date,
          }),
        });
        if (res.ok) created++;
        else errors.push(`${g.location.name}: ${((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'gagal disimpan'}`);
      }
      if (created > 0) bumpMitra();
      await Promise.all([loadShipments(), loadLocations()]);
      if (created > 0) toast.success(`${created} draft dibuat, perlu di-approve.${errors.length ? ` ${errors.length} baris/pengiriman dilewati.` : ''}`);
      if (errors.length) toast.error(errors.slice(0, 3).join(' • ') + (errors.length > 3 ? ` (+${errors.length - 3} lainnya)` : ''));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal membaca file Excel. Pastikan format sesuai template.');
    } finally {
      setImportingShipments(false);
    }
  };

  // Peringatan (tidak memblokir) bila tanggal kirim sudah lampau: dampak ke laporan jatuh di tanggal kirim, bukan hari approve.
  const staleNote = (list: Shipment[]) => list.some(s => isStaleShipmentDate(s.createdAt?.seconds))
    ? ` PERINGATAN: ada pengiriman dengan tanggal kirim lebih dari ${STALE_APPROVE_DAYS} hari lalu — dampaknya ke laporan tercatat di tanggal kirim tersebut, bukan hari ini.`
    : '';

  // Biaya tambahan kirim memotong dompet saat approve dan dikembalikan saat pengiriman approved dihapus.
  const shipmentsEffected = (list: Shipment[]) => {
    const wallets = list.some(s => (s.extraCosts?.length ?? 0) > 0);
    bumpMitra({ products: true, wallets });
    if (wallets) refetchBalances();
  };

  const approveShipmentRow = async (s: Shipment) => {
    if (approvingShipmentId) return;
    if (!await confirm({ title: 'Approve pengiriman', message: `Approve pengiriman ke "${s.locationName}"? Stok toko & gudang akan berkurang dan stok titip di lokasi bertambah.${staleNote([s])}` })) return;
    setApprovingShipmentId(s.id);
    try {
      const r = await fetch(`${API}/api/consignment/send/${s.id}/approve`, { method: 'POST', headers });
      const data = await r.json().catch(() => ({} as { error?: string }));
      if (!r.ok) { toast.error((data as { error?: string }).error ?? 'Gagal meng-approve pengiriman.'); await loadShipments(); return; }
      shipmentsEffected([s]);
      toast.success(`Pengiriman ke "${s.locationName}" di-approve.`);
      await Promise.all([loadShipments(), loadLocations()]);
    } catch {
      toast.error('Gagal meng-approve pengiriman — periksa koneksi internet.');
    } finally {
      setApprovingShipmentId(null);
    }
  };

  const submitReject = async () => {
    if (!rejectTarget || rejecting) return;
    const reason = rejectReason.trim();
    if (!reason) { toast.error('Alasan penolakan wajib diisi.'); return; }
    setRejecting(true);
    try {
      const r = await fetch(`${API}/api/consignment/send/${rejectTarget.id}/reject`, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }),
      });
      const data = await r.json().catch(() => ({} as { error?: string }));
      if (!r.ok) { toast.error((data as { error?: string }).error ?? 'Gagal menolak pengiriman.'); await loadShipments(); return; }
      bumpMitra();
      toast.success('Pengiriman ditolak.');
      setRejectTarget(null); setRejectReason('');
      // Draft berkurang → ringkasan draft di tab Lokasi ikut diperbarui.
      await Promise.all([loadShipments(), loadLocationStats(locations)]);
    } catch {
      toast.error('Gagal menolak pengiriman — periksa koneksi internet.');
    } finally {
      setRejecting(false);
    }
  };

  // Approve massal — server memproses berurutan (tiap approve memvalidasi stok terkini) dan melaporkan
  // yang berhasil/gagal per item beserta alasannya. Pilihan besar dipecah jadi batch BULK_APPROVE_MAX yang
  // dikirim berurutan (batas server per request); hasil digabung, refresh sekali di akhir.
  const bulkApproveShipments = async () => {
    const drafts = shipments.filter(s => selectedShipments.has(s.id) && shipmentStatusOf(s) === 'draft');
    if (drafts.length === 0) { toast.error('Tidak ada draft pada pilihan.'); return; }
    if (!await confirm({ title: 'Approve massal', message: `Approve ${drafts.length} draft pengiriman? Stok akan diproses berurutan; yang stoknya kurang dilewati.${staleNote(drafts)}` })) return;
    setBulkApprovingShipments(true);
    let approvedCount = 0;
    const failed: { id: string; label: string; reason: string }[] = [];
    let aborted: string | null = null;
    try {
      for (let i = 0; i < drafts.length; i += BULK_APPROVE_MAX) {
        const batch = drafts.slice(i, i + BULK_APPROVE_MAX);
        try {
          const r = await fetch(`${API}/api/consignment/send/bulk-approve`, {
            method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: batch.map(d => d.id) }),
          });
          const data = await r.json().catch(() => ({})) as { approved?: number; failed?: { id: string; label: string; reason: string }[]; error?: string };
          if (!r.ok) { aborted = data.error ?? 'Gagal meng-approve massal.'; break; }
          approvedCount += data.approved ?? 0;
          failed.push(...(data.failed ?? []));
        } catch {
          aborted = 'Koneksi terputus saat approve massal — periksa koneksi internet.';
          break;
        }
      }
      if (approvedCount > 0) { shipmentsEffected(drafts); toast.success(`${approvedCount} pengiriman di-approve.`); }
      if (failed.length > 0) toast.error(`${failed.length} gagal: ` + failed.slice(0, 3).map(f => `${f.label} (${f.reason})`).join(' • ') + (failed.length > 3 ? ` (+${failed.length - 3} lainnya)` : ''));
      if (aborted) toast.error(`${aborted} Batch berikutnya tidak diproses.`);
      setSelectedShipments(new Set());
      await Promise.all([loadShipments(), loadLocations()]);
    } finally {
      setBulkApprovingShipments(false);
    }
  };

  const toggleSelectShipment = (id: string) =>
    setSelectedShipments(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const deleteShipment = async (s: Shipment) => {
    if (!await confirm({ message: shipmentStatusOf(s) === 'approved'
      ? `Hapus riwayat kirim ke "${s.locationName}"? Stok toko & gudang akan dikembalikan dan stok titip di lokasi dikurangi.`
      : `Hapus ${shipmentStatusOf(s) === 'draft' ? 'draft' : 'pengiriman ditolak'} ke "${s.locationName}"? Tidak ada stok yang dikembalikan karena belum pernah berefek ke stok.`, danger: true })) return;
    setDeletingShipmentId(s.id);
    try {
      const r = await fetch(`${API}/api/consignment/send/${s.id}`, { method: 'DELETE', headers });
      if (r.ok) {
        shipmentsEffected([s]);
        setShipments(prev => prev.filter(x => x.id !== s.id));
        setSelectedShipments(sel => { const n = new Set(sel); n.delete(s.id); return n; });
        toast.success('Riwayat kirim berhasil dihapus.');
        await loadLocations();
      } else {
        const data = await r.json().catch(() => ({} as { error?: string }));
        toast.error(data.error ?? 'Gagal menghapus riwayat kirim.');
      }
    } catch {
      toast.error('Gagal menghapus riwayat kirim — periksa koneksi internet.');
    } finally {
      setDeletingShipmentId(null);
    }
  };

  const printShipmentNota = async (s: Shipment) => {
    setPrintingShipmentId(s.id);
    try {
      const location = locations.find(l => l.id === s.locationId);
      const total = s.items.reduce((sum, it) => sum + it.subtotal, 0);
      const blob = await pdf(
        <ShipmentNotePDF
          store={storeHeader}
          data={{
            locationName:   s.locationName,
            locationCode:   location?.code,
            contactName:    location?.contactName,
            contactPhone:   location?.contactPhone,
            address:        location?.address,
            warehouseName:  s.warehouseName,
            date:           formatDate(s.createdAt?.seconds),
            printedAt:      new Date().toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
            docNo:          `KRM-${s.id.slice(-6).toUpperCase()}`,
            note:           s.note,
            items:          s.items,
            total,
          }}
        />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nota-kirim-${s.locationName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${toISODate(new Date((s.createdAt?.seconds ?? Date.now() / 1000) * 1000))}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Gagal membuat nota PDF.');
    }
    setPrintingShipmentId(null);
  };

  // Cetak nota kirim PDF untuk beberapa pengiriman sekaligus sesuai ceklis — satu file, satu
  // halaman per mitra. Pengiriman yang diceklis dikelompokkan per lokasi/mitra dulu: kalau
  // beberapa pengiriman ternyata ke mitra yang sama, qty & subtotalnya dijumlahkan jadi satu
  // halaman ringkasan (per produk); mitra yang berbeda tetap dapat halamannya masing-masing.
  // Sama persis dengan `printRecapsBulk` di tab Rekap.
  const printShipmentsBulk = async (allRows: Shipment[]) => {
    // Nota hanya untuk pengiriman approved.
    const rows = approvedShipments(allRows);
    if (rows.length === 0) { toast.error('Tidak ada pengiriman berstatus approved untuk dicetak.'); return; }
    setPrintingShipmentsBulk(true);
    try {
      const groups = groupAndMergeShipments(rows, locationId => {
        const location = locations.find(l => l.id === locationId);
        return location
          ? { code: location.code, contactName: location.contactName, contactPhone: location.contactPhone, address: location.address }
          : undefined;
      });

      const blob = await pdf(
        <Document>
          {groups.map((g, i) => <ShipmentNotePDFPage key={i} data={g.data} store={storeHeader} />)}
        </Document>
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nota-kirim-gabungan-${rows.length}-${toISODate(new Date())}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Berhasil cetak ${rows.length} pengiriman (${groups.length} mitra) ke satu PDF.`);
    } catch {
      toast.error('Gagal membuat nota PDF.');
    } finally {
      setPrintingShipmentsBulk(false);
    }
  };

  // Nota kirim dikirim via WA sebagai teks rincian + link PDF (server render on-demand di
  // /api/consignment/send/[id]/pdf) — link ini publik supaya mitra bisa buka tanpa login admin.
  const sendShipmentWhatsApp = (s: Shipment) => {
    const location = locations.find(l => l.id === s.locationId);
    const phone = location?.contactPhone?.trim();
    if (!phone) { toast.error(`Nomor WhatsApp untuk "${s.locationName}" belum diisi di data lokasi.`); return; }

    const total = s.items.reduce((sum, it) => sum + it.subtotal, 0);
    const pdfUrl = '@@PDF@@';
    const SEP = '─────────────────────';
    const itemLines = s.items
      .map((it, i) => `${i + 1}. ${it.productName}\n   ${it.qty} pcs x ${formatRp(it.hargaTitip)} = *${formatRp(it.subtotal)}*`)
      .join('\n');
    const message = `*${storeHeader.name.toUpperCase()}*
${storeHeader.address ? `${storeHeader.address}\n` : ''}${storeHeader.phone ? `${storeHeader.phone}\n` : ''}${SEP}

Halo *${location?.contactName || s.locationName}*!
Berikut nota kirim stok titip untuk *${s.locationName}*:

Tanggal : ${formatDate(s.createdAt?.seconds)}
${SEP}
${itemLines}
${SEP}
*Total Nilai Titip : ${formatRp(total)}*
${SEP}
${s.note ? `Catatan : ${s.note}\n${SEP}\n` : ''}Nota PDF:
${pdfUrl}

Terima kasih!
_${storeHeader.name}_`.trim();

    void openWhatsAppAfter(async () => {
      const u = await fetchSignedPdfUrl(headers, { kind: 's', id: s.id });
      return u ? `https://wa.me/${normalizePhone(phone)}?text=${encodeURIComponent(message.split('@@PDF@@').join(u))}` : null;
    }, () => toast.error('Gagal membuat tautan PDF. Coba lagi.'));
  };

  // Rencana kirim stok (draf terpilih) → satu pesan WA ke nomor WA toko: item + pcs per mitra (tanpa harga),
  // total per produk dan total semua — untuk tahu berapa pcs yang harus dibuat dan dikirim ke mitra mana.
  const sendShipmentPlanWhatsApp = () => {
    const drafts = shipments.filter(s => selectedShipments.has(s.id) && shipmentStatusOf(s) === 'draft');
    if (drafts.length === 0) { toast.error('Pilih minimal satu pengiriman berstatus draft.'); return; }
    const message = buildShipmentPlanWaMessage(drafts.map(s => ({
      locationId: s.locationId, locationName: s.locationName, note: s.note, deliverySeq: s.deliverySeq ?? null,
      date: s.createdAt?.seconds ? s.createdAt.seconds * 1000 : null,
      items: s.items.map(it => ({ productId: it.productId, productName: it.productName, qty: it.qty })),
    })), { storeName: storeHeader.name });
    if (!shoppingWaFits(message)) { toast.error('Pesan terlalu panjang untuk WhatsApp. Pilih lebih sedikit draft.'); return; }
    const phone = storeInfo.whatsapp?.trim();
    if (!phone) toast.success('Nomor WhatsApp toko belum diisi di Pengaturan — pilih kontak di WhatsApp.');
    window.open(shoppingWaUrl(phone, message), '_blank');
    setSelectedShipments(new Set()); // centang dibersihkan setelah WhatsApp dibuka
  };

  const bulkDeleteShipments = async () => {
    if (selectedShipments.size === 0) return;
    const selected = shipments.filter(s => selectedShipments.has(s.id));
    const nApproved = selected.filter(s => shipmentStatusOf(s) === 'approved').length;
    if (!await confirm({ message: nApproved > 0
      ? `Hapus ${selectedShipments.size} riwayat kirim yang dipilih? ${nApproved} yang berstatus approved akan mengembalikan stok toko & gudang dan mengurangi stok titip; draft/ditolak tidak mengubah stok.`
      : `Hapus ${selectedShipments.size} pengiriman (draft/ditolak) yang dipilih? Tidak ada stok yang dikembalikan karena belum pernah berefek ke stok.`, danger: true })) return;
    setBulkDeletingShipments(true);
    const count = selectedShipments.size;
    const ids = [...selectedShipments];
    const results = await Promise.all(ids.map(id => fetch(`${API}/api/consignment/send/${id}`, { method: 'DELETE', headers }).then(r => r.ok).catch(() => false)));
    const okIds = ids.filter((_, i) => results[i]);
    if (okIds.length > 0) shipmentsEffected(selected.filter(s => okIds.includes(s.id)));
    setShipments(prev => prev.filter(s => !okIds.includes(s.id)));
    setSelectedShipments(new Set());
    await loadLocations();
    if (okIds.length === count) toast.success(`${count} riwayat kirim berhasil dihapus.`);
    else toast.error(`Hanya ${okIds.length} dari ${count} riwayat kirim berhasil dihapus.`);
    setBulkDeletingShipments(false);
  };

  const renderShipmentStatusBadge = (s: Shipment) => {
    const st = shipmentStatusOf(s);
    return (
      <>
        <span className={`badge ${SHIPMENT_STATUS_BADGE[st]}`} style={{ fontSize: 10, padding: '1px 6px' }}>{SHIPMENT_STATUS_LABEL[st]}</span>
        {/* Nomor urutan kirim: informasi saja (diubah lewat tombol Edit), tampil untuk draf yang sudah diberi urutan. */}
        {st === 'draft' && s.deliverySeq ? (
          <span className="badge badge-gray" style={{ fontSize: 10, padding: '1px 6px' }} title="Urutan pengiriman (ubah lewat Edit)">Urutan {s.deliverySeq}</span>
        ) : null}
      </>
    );
  };

  // Info tambahan per status: alasan penolakan (ditolak) / "belum berefek ke stok" (draft).
  const renderShipmentExtra = (s: Shipment) => {
    const st = shipmentStatusOf(s);
    if (st === 'ditolak') return (
      <p className="text-xs mt-1" style={{ color: 'var(--danger)' }}>
        Ditolak{s.rejectedBy ? ` oleh ${s.rejectedBy}` : ''}{s.rejectedAt?.seconds ? ` · ${formatDate(s.rejectedAt.seconds)}` : ''}{s.rejectReason ? ` — ${s.rejectReason}` : ''}
      </p>
    );
    if (st === 'draft') return <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Draft — belum mengubah stok; menunggu approval.</p>;
    return null;
  };

  // labelled: aria-label pada tombol ikon, hanya diisi di daftar Finder (markup Klasik/Kartu tidak berubah).
  const renderShipmentActions = (s: Shipment, labelled = false) => {
    const st = shipmentStatusOf(s);
    const aria = (l: string) => (labelled ? { 'aria-label': l } : {});
    const iconBtn = { background: 'var(--surface-2)', color: 'var(--text-secondary)' } as const;
    return (
      <>
        {st === 'draft' && can('approve') && (
          <>
            <Tooltip label="Approve">
              <button onClick={() => approveShipmentRow(s)} disabled={approvingShipmentId === s.id || bulkApprovingShipments} aria-label="Approve"
                className="w-7 h-7 rounded-lg flex items-center justify-center disabled:opacity-50" style={{ background: 'var(--success-bg)', color: 'var(--success)' }}>
                {approvingShipmentId === s.id ? <Loader2 size={12} className="animate-spin" /> : <CircleCheck size={12} />}
              </button>
            </Tooltip>
            <Tooltip label="Tolak">
              <button onClick={() => { setRejectTarget(s); setRejectReason(''); }} disabled={approvingShipmentId === s.id || bulkApprovingShipments} aria-label="Tolak"
                className="w-7 h-7 rounded-lg flex items-center justify-center disabled:opacity-50" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>
                <CircleX size={12} />
              </button>
            </Tooltip>
          </>
        )}
        {st === 'approved' && (
          <>
            <Tooltip label="Kirim Nota via WhatsApp">
              <button onClick={() => sendShipmentWhatsApp(s)} {...aria('Kirim Nota via WhatsApp')} className="w-7 h-7 rounded-lg flex items-center justify-center" style={iconBtn} title="Kirim Nota via WhatsApp">
                <MessageCircle size={12} />
              </button>
            </Tooltip>
            <Tooltip label="Cetak Nota PDF">
              <button onClick={() => printShipmentNota(s)} disabled={printingShipmentId === s.id} {...aria('Cetak Nota PDF')} className="w-7 h-7 rounded-lg flex items-center justify-center" style={iconBtn} title="Cetak Nota PDF">
                {printingShipmentId === s.id ? <Loader2 size={12} className="animate-spin" /> : <PdfIcon size={12} />}
              </button>
            </Tooltip>
          </>
        )}
        <RecordHistoryButton open={auditHistoryId === s.id} onToggle={() => toggleAuditHistory(s.id)} />
        {st !== 'ditolak' && (
          <Tooltip label="Edit">
            <button onClick={() => openEditSend(s)} {...aria('Edit')} className="w-7 h-7 rounded-lg flex items-center justify-center" style={iconBtn} title="Edit">
              <Pencil size={12} />
            </button>
          </Tooltip>
        )}
        <Tooltip label="Hapus">
          <button onClick={() => deleteShipment(s)} disabled={deletingShipmentId === s.id} {...aria('Hapus')} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }} title="Hapus">
            {deletingShipmentId === s.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
          </button>
        </Tooltip>
      </>
    );
  };

  const filteredShipments = shipments.filter(s => {
    if (shipmentStatusFilter !== 'semua' && shipmentStatusOf(s) !== shipmentStatusFilter) return false;
    if (!shipmentSearch) return true;
    const q = shipmentSearch.toLowerCase();
    return s.locationName.toLowerCase().includes(q)
      || s.items.some(it => it.productName.toLowerCase().includes(q))
      || (s.note ?? '').toLowerCase().includes(q);
  });
  // Seleksi ∩ terfilter: pengiriman yang tersembunyi filter/pencarian tidak ikut hapus/approve/WA massal.
  const filteredShipmentsIds = new Set(filteredShipments.map(x => x.id));
  const selectedShipments = new Set([...selectedShipmentsRaw].filter(id => filteredShipmentsIds.has(id)));
  const totalShipmentPages = Math.max(1, Math.ceil(filteredShipments.length / shipmentPageSize));
  const safeShipmentPage   = Math.min(shipmentPage, totalShipmentPages);
  const paginatedShipments = filteredShipments.slice((safeShipmentPage - 1) * shipmentPageSize, safeShipmentPage * shipmentPageSize);
  const goShipmentPage     = (p: number) => setShipmentPage(Math.max(1, Math.min(p, totalShipmentPages)));
  const resetShipmentPage  = () => setShipmentPage(1);

  useEffect(() => {
    if (!highlightShipmentId || shipments.length === 0) return;
    const idx = shipments.findIndex(s => s.id === highlightShipmentId);
    if (idx === -1) { onHighlightHandled?.(); return; }
    setSubTab('kirim');
    setShipmentSearch('');
    setShipmentStatusFilter('semua');
    setShipmentPage(Math.floor(idx / shipmentPageSize) + 1);
    setHighlightedShipmentId(highlightShipmentId);
    requestAnimationFrame(() => shipmentRowRefs.current[highlightShipmentId]?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    onHighlightHandled?.();
    const t = setTimeout(() => setHighlightedShipmentId(null), 2500);
    return () => clearTimeout(t);
  }, [highlightShipmentId, shipments]); // eslint-disable-line react-hooks/exhaustive-deps

  // Klik "Lihat" notifikasi transfer: buka sub-tab Transfer Mitra (panel yang menyorot barisnya).
  useEffect(() => { if (highlightTransferId) setSubTab('transfer'); }, [highlightTransferId]); // eslint-disable-line react-hooks/exhaustive-deps

  const togglePageAllShipments = () => {
    const pageIds     = paginatedShipments.map(s => s.id);
    const allSelected = pageIds.every(id => selectedShipments.has(id));
    setSelectedShipments(s => {
      const n = new Set(s);
      if (allSelected) pageIds.forEach(id => n.delete(id));
      else             pageIds.forEach(id => n.add(id));
      return n;
    });
  };

  // ── Rekap Harian ─────────────────────────────────────────────
  const [showRecapForm,  setShowRecapForm]  = useState(false);
  const [editingRecap,   setEditingRecap]   = useState<Recap | null>(null);
  const [recapLocationId,   setRecapLocationId]   = useState('');
  const [recapStock,        setRecapStock]        = useState<ConsignmentStockItem[]>([]);
  const [recapStockLoading, setRecapStockLoading] = useState(false);
  const [recapInputs,       setRecapInputs]       = useState<Record<string, { sold: string; retur: string; reject: string }>>({});
  const [showRecapScanner,  setShowRecapScanner]  = useState(false);
  const [recapScanMode,     setRecapScanMode]     = useState<'sold' | 'retur' | 'reject'>('sold');
  const recapScanModeLabel: Record<'sold' | 'retur' | 'reject', string> = { sold: 'Terjual', retur: 'Retur', reject: 'Reject' };
  const handleRecapScan = (text: string) => {
    const productId = resolveScannedProductId(text, products);
    const stockItem = productId ? recapStock.find(s => s.productId === productId) : undefined;
    if (!productId || !stockItem) {
      toast.error('Produk ini tidak ada di stok konsinyasi lokasi ini.');
      return { ok: false, label: 'Tidak ada di stok lokasi ini' };
    }
    setRecapInputs(prev => {
      const cur = prev[productId] ?? { sold: '', retur: '', reject: '' };
      const next = (parseFloat(cur[recapScanMode]) || 0) + 1;
      return { ...prev, [productId]: { ...cur, [recapScanMode]: String(next) } };
    });
    const label = `${recapScanModeLabel[recapScanMode]} +1 ${stockItem.productName}`;
    toast.success(label);
    return { ok: true, label };
  };
  const [recapNote,         setRecapNote]         = useState('');
  // Biaya lain-lain (biaya admin, ongkir, dll.) — memotong jumlah rekap. amount disimpan string agar input bebas diketik.
  const [recapOtherCosts,   setRecapOtherCosts]   = useState<{ label: string; amount: string }[]>([]);
  const [recapPaymentStatus, setRecapPaymentStatus] = useState<'lunas' | 'belum_lunas'>('lunas');
  const [recapWalletId,     setRecapWalletId]     = useState('');
  const [recapWarehouseId,  setRecapWarehouseId]  = useState('');
  const [recapDate,         setRecapDate]         = useState(() => toLocalDateTimeInput(new Date()));
  const [submittingRecap,   setSubmittingRecap]   = useState(false);
  const [recaps,        setRecaps]        = useState<Recap[]>([]);
  const [recapsLoading, setRecapsLoading] = useState(true);
  // Dialog pembayaran sebagian / riwayat pembayaran sebuah rekap (dirender di luar pembungkus animate-fade-up).
  const [payRecap, setPayRecap] = useState<Recap | null>(null);
  const [showBulkMarkLunasRecaps, setShowBulkMarkLunasRecaps] = useState(false);
  const [bulkMarkLunasWalletId, setBulkMarkLunasWalletId] = useState('');
  const [bulkMarkingLunasRecaps, setBulkMarkingLunasRecaps] = useState(false);
  useBalanceRefresh(showSendForm || showRecapForm || showBulkMarkLunasRecaps, refetchBalances);
  const [recapView, setRecapView] = useViewMode('consignment-recaps', 'table');

  const [recapSearch,   setRecapSearch]   = useState('');
  const [recapOnlyBelumLunas, setRecapOnlyBelumLunas] = useState(false);
  // Filter status tagih: semua / ditagihkan (punya invoice, belum lunas) / belum ditagih (belum lunas, tanpa invoice).
  const [recapBillingFilter, setRecapBillingFilter] = useState<'semua' | 'ditagihkan' | 'belum_ditagih'>('semua');
  // Dialog Tandai Ditagihkan / Buat Invoice (aksi massal, per baris, atau dari riwayat lokasi).
  const [billingDialog, setBillingDialog] = useState<{
    title: string; subtitle?: string; recaps: Recap[]; actions: BillingAction[];
    period?: { from?: string; to?: string }; source: 'rekap' | 'history';
  } | null>(null);
  const [unbillingRecaps, setUnbillingRecaps] = useState(false);
  const [recapPeriod,     setRecapPeriod]     = useState<PeriodKey>('month');
  const [recapCustomFrom, setRecapCustomFrom] = useState('');
  const [recapCustomTo,   setRecapCustomTo]   = useState('');
  const [recapPage,     setRecapPage]     = useState(1);
  const [recapPageSize, setRecapPageSize] = useState(10);
  const [selectedRecaps, setSelectedRecaps] = useState<Set<string>>(new Set());
  const [exportingRecaps, setExportingRecaps] = useState(false);
  const [exportingRecapsPdf, setExportingRecapsPdf] = useState(false);
  const [importingRecaps, setImportingRecaps] = useState(false);
  const importRecapFileRef = useRef<HTMLInputElement>(null);
  const [deletingRecapId, setDeletingRecapId] = useState<string | null>(null);
  const [bulkDeletingRecaps, setBulkDeletingRecaps] = useState(false);
  const [printingRecapId, setPrintingRecapId] = useState<string | null>(null);
  const [printingRecapsBulk, setPrintingRecapsBulk] = useState(false);

  const loadRecaps = async () => {
    setRecapsLoading(true);
    const { from, to } = periodRange(recapPeriod, recapCustomFrom, recapCustomTo);
    try {
      const r = await fetch(`${API}/api/consignment/recap?from=${from}&to=${to}`, { headers });
      if (r.ok) setRecaps((await r.json() as { recaps: Recap[] }).recaps);
    } catch {
      // Koneksi gagal — biarkan data lama tampil; polling berikutnya akan mencoba lagi. Tidak dilempar
      // ulang supaya pemanggil (mis. bulk delete) tidak ikut gagal dan tombolnya macet.
    } finally {
      setRecapsLoading(false);
    }
  };
  // Kosongkan pilihan saat periode diganti — baris periode lama tidak terlihat lagi, jadi jangan sampai
  // ikut terhapus lewat bulk delete (atau bikin jumlah "dipilih" beda dengan yang diexport).
  useEffect(() => { setSelectedRecaps(new Set()); loadRecaps(); }, [recapPeriod, recapCustomFrom, recapCustomTo]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-refresh — only the sub-tab currently in view (skips the pricier N+1 location/stock
  // fetch entirely while looking at Kirim/Rekap/Analitik). Each `loadX` already guards its
  // "loading" spinner with `&& list.length === 0`, so a background reload here doesn't
  // re-trigger the full-page placeholder once data has loaded once.
  const pollActiveSubTab = () => {
    if (subTab === 'lokasi') loadLocations();
    else if (subTab === 'kirim') loadShipments();
    else if (subTab === 'rekap') loadRecaps();
    else if (subTab === 'analitik') fetchAnalytics();
  };
  useVisiblePolling(pollActiveSubTab, CONSIGNMENT_POLL_MS, [subTab]);

  const loadRecapStock = async (locationId: string) => {
    setRecapStockLoading(true);
    setRecapInputs({});
    if (!locationId) { setRecapStock([]); setRecapStockLoading(false); return; }
    const r = await fetch(`${API}/api/consignment/locations/${locationId}/stock`, { headers });
    setRecapStock(r.ok ? (await r.json() as { stock: ConsignmentStockItem[] }).stock : []);
    setRecapStockLoading(false);
  };

  const recapRows = recapStock.map(item => {
    const input = recapInputs[item.productId] ?? { sold: '', retur: '', reject: '' };
    const sold   = parseFloat(input.sold)   || 0;
    const retur  = parseFloat(input.retur)  || 0;
    const reject = parseFloat(input.reject) || 0;
    const sisa   = item.stockQty - sold - retur - reject;
    return { item, sold, retur, reject, sisa, exceeds: sold + retur + reject > item.stockQty };
  });
  const recapTotalRevenue = recapRows.reduce((s, r) => s + r.sold * r.item.hargaTitip, 0);
  const recapTotalRetur   = recapRows.reduce((s, r) => s + r.retur, 0);
  const recapTotalReject  = recapRows.reduce((s, r) => s + r.reject, 0);
  const recapOtherCostsClean = recapOtherCosts.map(c => ({ label: c.label.trim(), amount: Math.round(parseFloat(c.amount) || 0) })).filter(c => c.amount > 0);
  const recapTotalOtherCosts = recapOtherCostsClean.reduce((s, c) => s + c.amount, 0);
  const recapNetRevenue      = recapTotalRevenue - recapTotalOtherCosts;
  const recapCostsExceed     = recapTotalOtherCosts > recapTotalRevenue;
  const recapHasExceeds   = recapRows.some(r => r.exceeds);
  const recapNeedsWarehouse = recapTotalRetur + recapTotalReject > 0;
  const canSubmitRecap    = !!recapLocationId && !isNaN(new Date(recapDate).getTime()) && recapRows.some(r => r.sold > 0 || r.retur > 0 || r.reject > 0)
    && !recapHasExceeds && !recapCostsExceed && (!recapNeedsWarehouse || !!recapWarehouseId)
    && (recapPaymentStatus === 'belum_lunas' || !!recapWalletId);

  const openCreateRecap = () => {
    setEditingRecap(null);
    setRecapLocationId(''); setRecapStock([]); setRecapInputs({});
    setRecapNote(''); setRecapOtherCosts([]); setRecapPaymentStatus('lunas'); setRecapWalletId(''); setRecapWarehouseId('');
    setRecapDate(toLocalDateTimeInput(new Date()));
    setShowRecapForm(true);
  };
  const openRecapForLocation = (l: ConsignmentLocation) => {
    if (l.isActive === false) { toast.error('Mitra nonaktif tidak bisa direkap.'); return; }
    openCreateRecap();
    setRecapLocationId(l.id);
    loadRecapStock(l.id);
  };
  const openEditRecap = async (r: Recap) => {
    setEditingRecap(r);
    setRecapNote(r.note ?? '');
    setRecapOtherCosts((r.otherCosts ?? []).map(c => ({ label: c.label, amount: String(c.amount) })));
    setRecapPaymentStatus(r.paymentStatus ?? 'lunas');
    setRecapWalletId(r.walletId ?? '');
    setRecapWarehouseId(r.warehouseId ?? '');
    setRecapLocationId(r.locationId ?? '');
    setRecapDate(r.createdAt?.seconds ? toLocalDateTimeInput(new Date(r.createdAt.seconds * 1000)) : toLocalDateTimeInput(new Date()));
    await loadRecapStock(r.locationId ?? '');
    // Kembalikan qty rekap ini ke stok lokasi secara sementara di UI, supaya validasi
    // "sisa stok di lokasi" konsisten dengan reversal yang dilakukan backend saat disimpan.
    // Hanya item milik transaksi ini yang ditampilkan, bukan seluruh stok titip di lokasi.
    setRecapStock(prev => {
      const map = new Map(prev.map(it => [it.productId, { ...it }]));
      return r.items.map(it => {
        const restore = it.qtySold + it.qtyRetur + it.qtyReject;
        const existing = map.get(it.productId);
        return existing
          ? { ...existing, stockQty: existing.stockQty + restore }
          : { productId: it.productId, productName: it.productName, stockQty: restore, hargaTitip: it.hargaTitip };
      });
    });
    setRecapInputs(Object.fromEntries(r.items.map(it => [it.productId, {
      sold: it.qtySold ? String(it.qtySold) : '', retur: it.qtyRetur ? String(it.qtyRetur) : '', reject: it.qtyReject ? String(it.qtyReject) : '',
    }])));
    setShowRecapForm(true);
  };

  const submitRecap = async () => {
    if (!canSubmitRecap) return;
    setSubmittingRecap(true);
    try {
      const location = locations.find(l => l.id === recapLocationId)!;
      const warehouse = warehouses.find(w => w.id === recapWarehouseId);
      const items = recapRows
        .filter(r => r.sold > 0 || r.retur > 0 || r.reject > 0)
        .map(r => ({ productId: r.item.productId, productName: r.item.productName, qtySold: r.sold, qtyRetur: r.retur, qtyReject: r.reject }));
      const body = JSON.stringify({
        locationId: location.id, locationName: location.name, items, note: recapNote,
        otherCosts: recapOtherCostsClean,
        paymentStatus: recapPaymentStatus,
        walletId: recapPaymentStatus === 'lunas' ? recapWalletId : null,
        warehouseId: recapNeedsWarehouse ? recapWarehouseId : undefined,
        warehouseName: recapNeedsWarehouse ? warehouse?.name : undefined,
        date: new Date(recapDate).toISOString(),
      });
      const res = editingRecap
        ? await fetch(`${API}/api/consignment/recap/${editingRecap.id}`, { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body })
        : await fetch(`${API}/api/consignment/recap`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body });
      const data = await res.json() as { id?: string; error?: string };
      if (!res.ok) { toast.error(data.error ?? 'Gagal menyimpan rekap.'); return; }
      // Retur/reject mengembalikan stok ke gudang; rekap lunas (atau diedit) menggerakkan dompet toko.
      bumpMitra({ products: true, wallets: recapPaymentStatus === 'lunas' || !!editingRecap });
      toast.success(editingRecap ? 'Riwayat rekap berhasil diperbarui.' : `Rekap tersimpan — pendapatan ${formatRp(recapNetRevenue)}${recapTotalOtherCosts > 0 ? ' (setelah biaya lain-lain)' : ''} dari "${location.name}".`);
      setShowRecapForm(false); setEditingRecap(null);
      setRecapNote(''); setRecapOtherCosts([]); setRecapPaymentStatus('lunas'); setRecapWalletId(''); setRecapWarehouseId('');
      setRecapDate(toLocalDateTimeInput(new Date()));
      await Promise.all([loadRecaps(), loadLocations()]);
      refetchBalances();
    } finally { setSubmittingRecap(false); }
  };

  const exportRecapsExcel = async (rows: Recap[], label: string) => {
    if (rows.length === 0) { toast.error('Tidak ada riwayat rekap untuk diexport.'); return; }
    setExportingRecaps(true);
    try {
      const wb = new ExcelJS.Workbook();
      wb.creator = 'Cemilan Teh Risma Admin';
      wb.created = new Date();
      const ws = wb.addWorksheet('Riwayat Rekap');

      const COLS = [
        { header: 'No',              key: 'no',       width: 6  },
        { header: 'Lokasi',          key: 'location', width: 24 },
        { header: 'Tanggal',         key: 'date',     width: 20 },
        { header: 'Produk',          key: 'items',    width: 44 },
        { header: 'Total Terjual',   key: 'sold',     width: 14 },
        { header: 'Total Retur',     key: 'retur',    width: 14 },
        { header: 'Total Reject',    key: 'reject',   width: 14 },
        { header: 'Gudang Tujuan',   key: 'warehouse', width: 20 },
        { header: 'Total Pendapatan', key: 'revenue', width: 18 },
        { header: 'Status Bayar',    key: 'status',   width: 14 },
        { header: 'Catatan',         key: 'note',     width: 26 },
      ];
      const colCount = COLS.length;
      ws.columns = COLS.map(c => ({ key: c.key, width: c.width }));

      ws.mergeCells(1, 1, 1, colCount);
      const titleCell = ws.getCell(1, 1);
      titleCell.value = 'RIWAYAT REKAP HARIAN KONSINYASI — CEMILAN TEH RISMA';
      titleCell.font = { bold: true, size: 15, color: { argb: 'FFFFFFFF' } };
      titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
      titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC96018' } };
      ws.getRow(1).height = 28;

      ws.mergeCells(2, 1, 2, colCount);
      const subCell = ws.getCell(2, 1);
      const todayLabel = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
      subCell.value = `${rows.length} rekap (${label}) · Diexport ${todayLabel}`;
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

      rows.forEach((r, i) => {
        const row = ws.addRow({
          no: i + 1,
          location: r.locationName,
          date: formatDate(r.createdAt?.seconds),
          items: r.items.map(it => `${it.productName} (jual ${it.qtySold}${it.qtyRetur > 0 ? `, retur ${it.qtyRetur}` : ''}${it.qtyReject > 0 ? `, reject ${it.qtyReject}` : ''})`).join(', '),
          sold: r.totalSold,
          retur: r.totalRetur,
          reject: r.totalReject || 0,
          warehouse: r.warehouseName || '-',
          revenue: r.totalRevenue,
          status: r.paymentStatus === 'belum_lunas' ? 'Belum Lunas' : 'Lunas',
          note: r.note || '-',
        });
        const zebraFill = i % 2 === 0 ? 'FFFFF7ED' : 'FFFFFFFF';
        row.eachCell(cell => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraFill } };
          cell.border = {
            top: { style: 'thin', color: { argb: 'FFE5E7EB' } }, bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
            left: { style: 'thin', color: { argb: 'FFE5E7EB' } }, right: { style: 'thin', color: { argb: 'FFE5E7EB' } },
          };
          cell.alignment = { vertical: 'middle', wrapText: false };
        });
        row.getCell('no').alignment      = { horizontal: 'center', vertical: 'middle' };
        row.getCell('sold').alignment    = { horizontal: 'center', vertical: 'middle' };
        row.getCell('retur').alignment   = { horizontal: 'center', vertical: 'middle' };
        row.getCell('reject').alignment  = { horizontal: 'center', vertical: 'middle' };
        row.getCell('items').alignment   = { horizontal: 'left', vertical: 'top', wrapText: true };
        row.getCell('revenue').numFmt    = '#,##0';
        const statusCell = row.getCell('status');
        statusCell.font = { bold: true, color: { argb: r.paymentStatus === 'belum_lunas' ? 'FFDC2626' : 'FF16A34A' } };
        statusCell.alignment = { horizontal: 'center', vertical: 'middle' };
      });

      const lastColLetter = ws.getColumn(colCount).letter;
      ws.autoFilter = { from: `A${HEADER_ROW_NUM}`, to: `${lastColLetter}${HEADER_ROW_NUM}` };

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const today = new Date().toLocaleDateString('en-CA');
      const a = document.createElement('a');
      a.href = url;
      a.download = `riwayat-rekap-konsinyasi-${today}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast.success(`Berhasil export ${rows.length} riwayat rekap (${label}) ke Excel.`);
    } catch {
      toast.error('Gagal membuat file Excel.');
    } finally {
      setExportingRecaps(false);
    }
  };

  const exportRecapsPDF = async (rows: Recap[], label: string) => {
    if (rows.length === 0) { toast.error('Tidak ada riwayat rekap untuk diexport.'); return; }
    setExportingRecapsPdf(true);
    try {
      const blob = await pdf(
        <GenericTablePDF
          store={storeHeader}
          orientation="portrait"
          data={{
            title: 'RIWAYAT REKAP KONSINYASI',
            label,
            generatedAt: new Date().toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
            columns: [
              { header: 'Tanggal', width: '12%' },
              { header: 'Lokasi', width: '16%' },
              { header: 'Produk', width: '24%' },
              { header: 'Terjual', width: '8%', align: 'right' },
              { header: 'Retur', width: '7%', align: 'right' },
              { header: 'Reject', width: '7%', align: 'right' },
              { header: 'Pendapatan', width: '14%', align: 'right', bold: true },
              { header: 'Status', width: '12%' },
            ],
            rows: rows.map(r => [
              formatDate(r.createdAt?.seconds), r.locationName,
              r.items.map(it => it.productName).join(', '),
              r.totalSold, r.totalRetur, r.totalReject, formatRp(r.totalRevenue),
              r.paymentStatus === 'belum_lunas' ? 'Belum Lunas' : 'Lunas',
            ]),
          }}
        />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `riwayat-rekap-konsinyasi-${new Date().toLocaleDateString('en-CA')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Berhasil export ${rows.length} riwayat rekap (${label}) ke PDF.`);
    } catch {
      toast.error('Gagal membuat file PDF.');
    } finally {
      setExportingRecapsPdf(false);
    }
  };

  const downloadRecapTemplate = () => downloadImportTemplate({
    title: 'TEMPLATE IMPORT REKAP KONSINYASI — CEMILAN TEH RISMA',
    sheetName: 'Template Rekap',
    note: 'PETUNJUK: Kolom bertanda (*) wajib diisi. Satu baris = satu produk; baris dengan Lokasi, Tanggal, Status Bayar, Dompet, Gudang, dan Catatan yang sama digabung jadi satu rekap. '
      + 'Status Bayar: Lunas / Belum Lunas (kosong = Lunas). Dompet wajib jika Lunas. Gudang wajib jika ada Retur/Reject. '
      + 'Qty tidak boleh melebihi stok titip di lokasi. Tanggal format YYYY-MM-DD (kosong = hari ini). Jangan mengubah judul kolom di baris 3.',
    cols: RECAP_IMPORT_COLS,
    filename: 'template-rekap-konsinyasi.xlsx',
  });

  const importRecapsFromExcel = async (file: File) => {
    setImportingRecaps(true);
    try {
      const rows = await readImportRows(file, RECAP_IMPORT_COLS);
      if (rows.length === 0) { toast.error('Tidak ada data pada file tersebut.'); return; }

      const errors: string[] = [];
      type Group = {
        location: ConsignmentLocation; date: string; note: string; paymentStatus: 'lunas' | 'belum_lunas';
        walletId: string | null; warehouse?: ConsignmentWarehouse;
        items: { productId: string; productName: string; qtySold: number; qtyRetur: number; qtyReject: number }[];
      };
      const groups = new Map<string, Group>();
      for (const { rowNumber, values: v } of rows) {
        const location = locations.find(l => normName(l.name) === normName(v.location));
        const product  = products.find(p => normName(p.name) === normName(v.product));
        const date     = importDateToISO(v.date);
        const sold = importNumber(v.sold), retur = importNumber(v.retur), reject = importNumber(v.reject);
        const payText = normName(v.payment);
        const paymentStatus: 'lunas' | 'belum_lunas' | null =
          !payText || payText === 'lunas' ? 'lunas' : payText === 'belum lunas' || payText === 'belum_lunas' ? 'belum_lunas' : null;
        if (!location) { errors.push(`Baris ${rowNumber}: lokasi "${v.location}" tidak ditemukan`); continue; }
        if (!product)  { errors.push(`Baris ${rowNumber}: produk "${v.product}" tidak ditemukan`); continue; }
        if (!date)     { errors.push(`Baris ${rowNumber}: tanggal "${v.date}" tidak valid`); continue; }
        if (!paymentStatus) { errors.push(`Baris ${rowNumber}: Status Bayar harus Lunas atau Belum Lunas`); continue; }
        if ([sold, retur, reject].some(n => isNaN(n) || n < 0) || sold + retur + reject <= 0) {
          errors.push(`Baris ${rowNumber}: isi minimal salah satu Terjual / Retur / Reject (angka positif)`); continue;
        }
        let walletId: string | null = null;
        if (paymentStatus === 'lunas') {
          const w = wallets.find(w => w.isActive && normName(w.name) === normName(v.wallet));
          if (!w) { errors.push(`Baris ${rowNumber}: dompet "${v.wallet}" tidak ditemukan (wajib untuk status Lunas)`); continue; }
          walletId = w.id;
        }
        let warehouse: ConsignmentWarehouse | undefined;
        if (retur + reject > 0) {
          warehouse = warehouses.find(w => normName(w.name) === normName(v.warehouse));
          if (!warehouse) { errors.push(`Baris ${rowNumber}: gudang "${v.warehouse}" tidak ditemukan (wajib jika ada Retur/Reject)`); continue; }
        }
        const key = [location.id, v.date.trim(), paymentStatus, walletId ?? '', v.warehouse.trim().toLowerCase(), v.note.trim()].join('|');
        const g = groups.get(key) ?? { location, date, note: v.note.trim(), paymentStatus, walletId, warehouse, items: [] };
        if (!g.warehouse && warehouse) g.warehouse = warehouse;
        g.items.push({ productId: product.id, productName: product.name, qtySold: sold, qtyRetur: retur, qtyReject: reject });
        groups.set(key, g);
      }

      let created = 0;
      for (const g of groups.values()) {
        const res = await fetch(`${API}/api/consignment/recap`, {
          method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            locationId: g.location.id, locationName: g.location.name, items: g.items, note: g.note,
            paymentStatus: g.paymentStatus, walletId: g.walletId,
            warehouseId: g.warehouse?.id, warehouseName: g.warehouse?.name, date: g.date,
          }),
        });
        if (res.ok) created++;
        else errors.push(`${g.location.name}: ${((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'gagal disimpan'}`);
      }
      if (created > 0) bumpMitra({ products: true, wallets: true });
      await Promise.all([loadRecaps(), loadLocations()]);
      refetchBalances();
      if (created > 0) toast.success(`${created} rekap berhasil diimpor.${errors.length ? ` ${errors.length} baris/rekap dilewati.` : ''}`);
      if (errors.length) toast.error(errors.slice(0, 3).join(' • ') + (errors.length > 3 ? ` (+${errors.length - 3} lainnya)` : ''));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal membaca file Excel. Pastikan format sesuai template.');
    } finally {
      setImportingRecaps(false);
    }
  };

  const toggleSelectRecap = (id: string) =>
    setSelectedRecaps(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const deleteRecap = async (r: Recap) => {
    if (!await confirm({ message: `Hapus riwayat rekap "${r.locationName}"? Stok titip di lokasi akan dikembalikan.`, danger: true })) return;
    setDeletingRecapId(r.id);
    try {
      const res = await fetch(`${API}/api/consignment/recap/${r.id}`, { method: 'DELETE', headers });
      if (res.ok) {
        bumpMitra({ products: true, wallets: true });
        setRecaps(prev => prev.filter(x => x.id !== r.id));
        setSelectedRecaps(sel => { const n = new Set(sel); n.delete(r.id); return n; });
        toast.success('Riwayat rekap berhasil dihapus.');
        await loadLocations();
        refetchBalances();
      } else {
        const data = await res.json().catch(() => ({} as { error?: string }));
        toast.error(data.error ?? 'Gagal menghapus riwayat rekap.');
      }
    } catch {
      toast.error('Gagal menghapus riwayat rekap — periksa koneksi internet.');
    } finally {
      setDeletingRecapId(null);
    }
  };

  const printRecapNota = async (r: Recap) => {
    setPrintingRecapId(r.id);
    try {
      const location = locations.find(l => l.id === r.locationId);
      const blob = await pdf(
        <RecapNotePDF
          store={storeHeader}
          data={{
            locationName:   r.locationName,
            locationCode:   location?.code,
            warehouseName:  r.warehouseName,
            date:           formatDate(r.createdAt?.seconds),
            printedAt:      new Date().toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
            docNo:          `RKP-${r.id.slice(-6).toUpperCase()}`,
            paymentStatus:  r.paymentStatus,
            note:           r.note,
            items:          r.items,
            totalSold:      r.totalSold,
            totalRetur:     r.totalRetur,
            totalReject:    r.totalReject,
            totalRevenue:   r.totalRevenue,
          }}
        />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rekap-harian-${r.locationName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${toISODate(new Date((r.createdAt?.seconds ?? Date.now() / 1000) * 1000))}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Gagal membuat rekap PDF.');
    }
    setPrintingRecapId(null);
  };

  // Cetak rekap PDF untuk beberapa rekap sekaligus — satu file, satu halaman per mitra.
  // Rekap-rekap yang diceklis dikelompokkan per lokasi/mitra dulu: kalau beberapa rekap
  // ternyata dari mitra yang sama, qty & pendapatannya dijumlahkan jadi satu halaman
  // ringkasan (per produk); mitra yang berbeda tetap dapat halamannya masing-masing.
  const printRecapsBulk = async (rows: Recap[]) => {
    if (rows.length === 0) { toast.error('Tidak ada rekap untuk dicetak.'); return; }
    setPrintingRecapsBulk(true);
    try {
      const groups = groupAndMergeRecaps(rows, locationId => locations.find(l => l.id === locationId)?.code);

      const blob = await pdf(
        <Document>
          {groups.map((g, i) => <RecapNotePDFPage key={i} data={g.data} store={storeHeader} />)}
        </Document>
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rekap-harian-gabungan-${rows.length}-${toISODate(new Date())}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Berhasil cetak ${rows.length} rekap (${groups.length} mitra) ke satu PDF.`);
    } catch {
      toast.error('Gagal membuat rekap PDF.');
    } finally {
      setPrintingRecapsBulk(false);
    }
  };

  // Kirim reminder WA untuk rekap yang belum lunas — link nota-nya mengarah ke route publik
  // yang merender PDF gabungan on-the-fly dari `ids` (grup mitra yang sama otomatis jadi 1
  // ringkasan, sama seperti export PDF gabungan di atas), jadi mitra buka satu link untuk
  // seluruh rekap yang belum ia lunasi.
  const openRecapWhatsApp = (group: ReturnType<typeof groupAndMergeRecaps>[number], phone: string, contactName?: string) => {
    const { data } = group;
    const pdfUrl = '@@PDF@@';
    const SEP = '─────────────────────';
    const itemLines = data.items
      .map((it, i) => `${i + 1}. ${it.productName}\n   jual ${it.qtySold}${it.qtyRetur ? `, retur ${it.qtyRetur}` : ''}${it.qtyReject ? `, reject ${it.qtyReject}` : ''} · ${formatRp(it.revenue)}`)
      .join('\n');
    // Rekap yang sudah dicicil: yang ditagih adalah SISA piutang (bukan total), dan pembayaran yang sudah masuk disebutkan.
    const unpaidInGroup = recaps.filter(r => group.recapIds.includes(r.id) && r.paymentStatus === 'belum_lunas');
    const paidSoFar = unpaidInGroup.reduce((a, r) => a + (r.paidAmount ?? 0), 0);
    const dueAmount = paidSoFar > 0 ? unpaidInGroup.reduce((a, r) => a + (r.remaining ?? r.totalRevenue), 0) : data.totalRevenue;
    const dueLines = paidSoFar > 0
      ? `Sudah dibayar : ${formatRp(paidSoFar)}\n*Sisa Tagihan : ${formatRp(dueAmount)}*`
      : `*Total Tagihan : ${formatRp(dueAmount)}*`;
    const message = `*${storeHeader.name.toUpperCase()}*
${storeHeader.address ? `${storeHeader.address}\n` : ''}${storeHeader.phone ? `${storeHeader.phone}\n` : ''}${SEP}

Halo *${contactName || data.locationName}*!
Reminder tagihan konsinyasi *${data.locationName}* yang belum lunas:

Periode : ${data.date}
${SEP}
${itemLines}
${SEP}
${dueLines}
${SEP}
Nota Rekap PDF:
${pdfUrl}

Mohon konfirmasi pembayarannya ya. Terima kasih!
_${storeHeader.name}_`.trim();

    void openWhatsAppAfter(async () => {
      const u = await fetchSignedPdfUrl(headers, { kind: 'r', ids: group.recapIds });
      return u ? `https://wa.me/${normalizePhone(phone)}?text=${encodeURIComponent(message.split('@@PDF@@').join(u))}` : null;
    }, () => toast.error('Gagal membuat tautan PDF. Coba lagi.'));
  };

  const sendRecapWhatsApp = (r: Recap) => {
    const location = locations.find(l => l.id === r.locationId);
    const phone = location?.contactPhone?.trim();
    if (!phone) { toast.error(`Nomor WhatsApp untuk "${r.locationName}" belum diisi di data lokasi.`); return; }
    const [group] = groupAndMergeRecaps([r], () => location?.code);
    openRecapWhatsApp(group, phone, location?.contactName);
  };

  // Satu pesan gabungan banyak mitra (lunas & belum lunas, dengan keterangan status), tanpa nomor tujuan:
  // WhatsApp terbuka dan pengirim memilih kontaknya sendiri.
  const sendRecapsWhatsAppBulk = (rows: Recap[]) => {
    if (rows.length === 0) { toast.error('Tidak ada rekap yang dipilih.'); return; }
    const text = buildRecapsWaSummary({ storeName: storeHeader.name, recaps: rows, generatedAt: new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) });
    window.open(waComposeUrl(text), '_blank', 'noopener');
  };

  const bulkDeleteRecaps = async () => {
    if (selectedRecapRows.length === 0) return;
    if (!await confirm({ message: `Hapus ${selectedRecapRows.length} riwayat rekap yang dipilih? Stok titip di lokasi akan dikembalikan.`, danger: true })) return;
    setBulkDeletingRecaps(true);
    const count = selectedRecapRows.length;
    const ids = selectedRecapRows.map(r => r.id);
    const results = await Promise.all(ids.map(id => fetch(`${API}/api/consignment/recap/${id}`, { method: 'DELETE', headers }).then(r => r.ok).catch(() => false)));
    const okIds = ids.filter((_, i) => results[i]);
    if (okIds.length > 0) bumpMitra({ products: true, wallets: true });
    setRecaps(prev => prev.filter(r => !okIds.includes(r.id)));
    setSelectedRecaps(new Set());
    await loadLocations();
    // Rekap lunas yang dihapus membalik pendapatan di dompetnya — sama seperti deleteRecap satuan.
    refetchBalances();
    if (okIds.length === count) toast.success(`${count} riwayat rekap berhasil dihapus.`);
    else toast.error(`Hanya ${okIds.length} dari ${count} riwayat rekap berhasil dihapus.`);
    setBulkDeletingRecaps(false);
  };

  const filteredRecaps = recaps.filter(r => {
    if (recapOnlyBelumLunas && r.paymentStatus !== 'belum_lunas') return false;
    if (recapBillingFilter === 'ditagihkan' && !isRecapBilled(r)) return false;
    if (recapBillingFilter === 'belum_ditagih' && !canBillRecap(r)) return false;
    if (!recapSearch) return true;
    const q = recapSearch.toLowerCase();
    return r.locationName.toLowerCase().includes(q)
      || r.items.some(it => it.productName.toLowerCase().includes(q))
      || (r.note ?? '').toLowerCase().includes(q)
      || (!!r.invoice && r.invoice.no.toLowerCase().includes(q));
  });
  // Hanya rekap tercentang yang masih tampil di filter aktif (centang tersembunyi dari filter lama tidak ikut dicetak/dikirim/dihapus).
  const selectedRecapRows = filteredRecaps.filter(r => selectedRecaps.has(r.id));
  const belumLunasSelectedRecaps = selectedRecapRows.filter(r => r.paymentStatus === 'belum_lunas');

  const confirmBulkMarkRecapsLunas = async () => {
    if (!bulkMarkLunasWalletId || belumLunasSelectedRecaps.length === 0) return;
    setBulkMarkingLunasRecaps(true);
    const ids = belumLunasSelectedRecaps.map(r => r.id);
    const results = await Promise.all(ids.map(id => fetch(`${API}/api/consignment/recap/${id}`, {
      method: 'PATCH', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ walletId: bulkMarkLunasWalletId }),
    }).then(r => r.ok).catch(() => false)));
    const okCount = results.filter(Boolean).length;
    if (okCount > 0) bumpMitra({ wallets: true });
    await loadRecaps();
    refetchBalances();
    setSelectedRecaps(new Set());
    setShowBulkMarkLunasRecaps(false);
    setBulkMarkLunasWalletId('');
    if (okCount === ids.length) toast.success(`${okCount} rekap ditandai lunas.`);
    else toast.error(`Hanya ${okCount} dari ${ids.length} rekap berhasil ditandai lunas.`);
    setBulkMarkingLunasRecaps(false);
  };

  // Badge status bayar sebuah rekap: Belum Lunas / Sebagian (sudah ada cicilan). Rekap lunas tidak diberi badge (seperti dulu).
  // + badge "Ditagihkan" bila rekap belum lunas sudah masuk invoice (judul: nomor, tanggal tagih, catatan).
  const recapStatusBadge = (r: Recap, extra = '') => {
    if (r.paymentStatus !== 'belum_lunas') return null;
    const pay = r.paymentState === 'sebagian'
      ? <span className={`badge badge-blue ${extra}`}>Sebagian</span>
      : <span className={`badge badge-amber ${extra}`}>Belum Lunas</span>;
    if (!r.invoice) return pay;
    return <>{pay}<span className={`badge badge-purple ${extra}`} title={`Invoice ${r.invoice.no} · ditagih ${formatInvoiceDate(r.invoice.date)}${r.invoice.note ? ` · ${r.invoice.note}` : ''}`}>
      <Receipt size={9} /> Ditagihkan · {r.invoice.no}
    </span></>;
  };

  // ── Status Ditagihkan ────────────────────────────────────────
  const billableSelectedRecaps = selectedRecapRows.filter(canBillRecap);
  const billedSelectedRecaps = selectedRecapRows.filter(isRecapBilled);
  const openBillRecaps = (rows: Recap[]) => setBillingDialog({
    title: 'Tandai Ditagihkan', recaps: rows, actions: ['save'], source: 'rekap',
    subtitle: 'Rekap belum lunas ditandai sudah ditagihkan (satu invoice per mitra). Status bayar & saldo tidak berubah.',
  });
  const unbillRecaps = async (rows: Recap[]) => {
    const ids = rows.filter(isRecapBilled).map(r => r.id);
    if (ids.length === 0) return;
    const nos = [...new Set(rows.filter(isRecapBilled).map(r => r.invoice!.no))].join(', ');
    if (!await confirm({ title: 'Batal Ditagihkan', message: `Lepaskan ${ids.length} rekap dari invoice ${nos}? Rekap kembali berstatus belum ditagih. Invoice yang tidak berisi rekap lagi ikut dihapus.` })) return;
    setUnbillingRecaps(true);
    try {
      const res = await fetch(`${API}/api/consignment/invoices/unbill`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ recapIds: ids }) });
      const d = await res.json().catch(() => ({})) as { unbilled?: number; error?: string };
      if (!res.ok) { toast.error(d.error ?? 'Gagal membatalkan tagihan.'); return; }
      toast.success(`${d.unbilled ?? 0} rekap dibatalkan dari tagihan.`);
      setSelectedRecaps(new Set());
      await loadRecaps();
    } catch {
      toast.error('Gagal membatalkan tagihan — periksa koneksi internet.');
    } finally {
      setUnbillingRecaps(false);
    }
  };
  // Link kecil per baris (di bawah/samping "Bayar"): Tagihkan / Batal tagih. Hanya rekap belum lunas & izin edit.
  const recapBillingLink = (r: Recap, cls: string) => {
    if (r.paymentStatus !== 'belum_lunas' || !can('edit')) return null;
    return isRecapBilled(r)
      ? <button onClick={() => void unbillRecaps([r])} disabled={unbillingRecaps} aria-label={`Batal ditagihkan rekap ${r.locationName}`} className={cls} style={{ color: 'var(--text-muted)' }}>Batal tagih</button>
      : <button onClick={() => openBillRecaps([r])} aria-label={`Tandai ditagihkan rekap ${r.locationName}`} className={cls} style={{ color: '#7C3AED' }}>Tagihkan</button>;
  };
  // Tombol ikon "Lihat Detail" (sama dengan Pesanan / Hutang Supplier): dialog pembayaran + riwayat. Hanya untuk rekap yang
  // belum lunas atau punya cicilan — rekap lunas lama tanpa cicilan tidak punya apa-apa untuk ditampilkan.
  const recapDetailButton = (r: Recap) => (r.paymentStatus === 'belum_lunas' || r.hasPayments) ? (
    <Tooltip label="Lihat Detail">
      <button aria-label="Lihat Detail" onClick={() => setPayRecap(r)} className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
        <ChevronRight size={12} />
      </button>
    </Tooltip>
  ) : null;

  const totalRecapPages = Math.max(1, Math.ceil(filteredRecaps.length / recapPageSize));
  const safeRecapPage   = Math.min(recapPage, totalRecapPages);
  const paginatedRecaps = filteredRecaps.slice((safeRecapPage - 1) * recapPageSize, safeRecapPage * recapPageSize);
  const goRecapPage     = (p: number) => setRecapPage(Math.max(1, Math.min(p, totalRecapPages)));
  const resetRecapPage  = () => setRecapPage(1);

  useEffect(() => {
    if (!highlightRecapId || recaps.length === 0) return;
    const idx = recaps.findIndex(r => r.id === highlightRecapId);
    if (idx === -1) { onHighlightHandled?.(); return; }
    setSubTab('rekap');
    setRecapSearch('');
    // Matikan juga filter "Belum Lunas" — halaman dihitung dari daftar tanpa filter.
    setRecapOnlyBelumLunas(false);
    setRecapPage(Math.floor(idx / recapPageSize) + 1);
    setHighlightedRecapId(highlightRecapId);
    requestAnimationFrame(() => recapRowRefs.current[highlightRecapId]?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    onHighlightHandled?.();
    const t = setTimeout(() => setHighlightedRecapId(null), 2500);
    return () => clearTimeout(t);
  }, [highlightRecapId, recaps]); // eslint-disable-line react-hooks/exhaustive-deps

  const togglePageAllRecaps = () => {
    const pageIds     = paginatedRecaps.map(r => r.id);
    const allSelected = pageIds.every(id => selectedRecaps.has(id));
    setSelectedRecaps(s => {
      const n = new Set(s);
      if (allSelected) pageIds.forEach(id => n.delete(id));
      else             pageIds.forEach(id => n.add(id));
      return n;
    });
  };

  // Pilihan lokasi di form: mitra nonaktif disembunyikan, kecuali yang sedang terpilih (mis. saat mengedit
  // kirim/rekap lama milik mitra yang kini nonaktif).
  const locationOptionsFor = (currentId: string) =>
    locations.filter(l => l.isActive !== false || l.id === currentId).map(l => ({ value: l.id, label: l.isActive === false ? `${l.name} (nonaktif)` : l.name }));
  const locationOptions = locations.map(l => ({ value: l.id, label: l.name }));
  const productOptions  = products.map(p => ({ value: p.id, label: p.name, imageUrl: p.imageUrls?.[0], emoji: p.emoji }));
  // Form Kirim Stok: pilihan produk menampilkan stok tersedia di gudang asal (setelah gudang dipilih & stok dimuat).
  const sendProductOptions = sendWsStock
    ? productOptions.map(o => {
        const a = sendAvailableOf(o.value);
        return { ...o, sublabel: a ? (a.draftQty > 0 ? `Tersedia ${a.available} pcs (stok ${a.stock}, draft lain ${a.draftQty})` : `Stok ${a.available} pcs`) : undefined };
      })
    : productOptions;
  const fieldLabel: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 5, display: 'block' };

  // ── Riwayat per lokasi (data turunan untuk modal) ─────────────
  type HistoryEntry =
    | { kind: 'kirim'; seconds: number; shipment: Shipment }
    | { kind: 'rekap'; seconds: number; recap: Recap };
  // Filter "Periode" di modal berlaku untuk layar, PDF, dan Excel (kosong = seluruh riwayat).
  // Invoice/WA memakai data mentah + from/to sendiri.
  const periodFromSec = invoiceFrom ? new Date(`${invoiceFrom}T00:00:00+07:00`).getTime() / 1000 : -Infinity;
  const periodToSec   = invoiceTo   ? new Date(`${invoiceTo}T23:59:59+07:00`).getTime() / 1000   : Infinity;
  const inPeriod = (x: { createdAt?: { seconds: number } }) => { const sec = x.createdAt?.seconds ?? 0; return sec >= periodFromSec && sec <= periodToSec; };
  const periodShipments = historyShipments.filter(inPeriod);
  const periodRecaps    = historyRecaps.filter(inPeriod);
  const historyTimeline: HistoryEntry[] = [
    ...periodShipments.map(s => ({ kind: 'kirim' as const, seconds: s.createdAt?.seconds ?? 0, shipment: s })),
    ...periodRecaps.map(r => ({ kind: 'rekap' as const, seconds: r.createdAt?.seconds ?? 0, recap: r })),
  ].sort((a, b) => b.seconds - a.seconds);
  const historyTotalKirim   = periodShipments.reduce((s, sh) => s + sh.items.reduce((ss, it) => ss + it.subtotal, 0), 0);
  const historyTotalSold    = periodRecaps.reduce((s, r) => s + r.totalSold, 0);
  const historyTotalRetur   = periodRecaps.reduce((s, r) => s + r.totalRetur, 0);
  const historyTotalReject  = periodRecaps.reduce((s, r) => s + (r.totalReject || 0), 0);
  const historyTotalRevenue = periodRecaps.reduce((s, r) => s + r.totalRevenue, 0);
  const historyBelumLunas   = periodRecaps.filter(r => r.paymentStatus === 'belum_lunas').length;

  // Excel riwayat lokasi — 2 sheet (Kirim & Rekap) dalam satu file, sama gaya dengan
  // exportShipmentsExcel/exportRecapsExcel tapi diringkas ke satu lokasi saja.
  const exportHistoryExcel = async () => {
    if (!historyLocation) return;
    if (periodShipments.length === 0 && periodRecaps.length === 0) { toast.error(invoiceFrom || invoiceTo ? 'Tidak ada riwayat pada periode ini.' : 'Tidak ada riwayat untuk diexport.'); return; }
    setExportingHistoryExcel(true);
    try {
      const wb = new ExcelJS.Workbook();
      wb.creator = 'Cemilan Teh Risma Admin';
      wb.created = new Date();
      const todayLabel = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });

      const buildSheet = (
        name: string, title: string, subtitle: string,
        cols: { header: string; key: string; width: number }[],
        addRows: (ws: ExcelJS.Worksheet) => void,
      ) => {
        const ws = wb.addWorksheet(name);
        const colCount = cols.length;
        ws.columns = cols.map(c => ({ key: c.key, width: c.width }));

        ws.mergeCells(1, 1, 1, colCount);
        const titleCell = ws.getCell(1, 1);
        titleCell.value = title;
        titleCell.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
        titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
        titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC96018' } };
        ws.getRow(1).height = 26;

        ws.mergeCells(2, 1, 2, colCount);
        const subCell = ws.getCell(2, 1);
        subCell.value = subtitle;
        subCell.font = { italic: true, size: 10, color: { argb: 'FF6B7280' } };
        subCell.alignment = { horizontal: 'center', vertical: 'middle' };
        subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF2E9' } };
        ws.getRow(2).height = 20;

        const HEADER_ROW_NUM = 3;
        const headerRow = ws.getRow(HEADER_ROW_NUM);
        cols.forEach((c, i) => { headerRow.getCell(i + 1).value = c.header; });
        headerRow.height = 22;
        headerRow.eachCell(cell => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8821A' } };
          cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10.5 };
          cell.alignment = { vertical: 'middle', horizontal: 'center' };
          cell.border = {
            top: { style: 'thin', color: { argb: 'FFC96018' } }, bottom: { style: 'thin', color: { argb: 'FFC96018' } },
            left: { style: 'thin', color: { argb: 'FFC96018' } }, right: { style: 'thin', color: { argb: 'FFC96018' } },
          };
        });
        ws.views = [{ state: 'frozen', ySplit: HEADER_ROW_NUM }];

        addRows(ws);

        const lastColLetter = ws.getColumn(colCount).letter;
        ws.autoFilter = { from: `A${HEADER_ROW_NUM}`, to: `${lastColLetter}${HEADER_ROW_NUM}` };
      };

      buildSheet(
        'Kirim', `RIWAYAT KIRIM — ${historyLocation.name.toUpperCase()}`,
        `${periodShipments.length} pengiriman · Diexport ${todayLabel}`,
        [
          { header: 'No', key: 'no', width: 6 },
          { header: 'Tanggal', key: 'date', width: 20 },
          { header: 'Produk', key: 'items', width: 46 },
          { header: 'Total Nilai Titip', key: 'total', width: 18 },
          { header: 'Catatan', key: 'note', width: 28 },
        ],
        ws => {
          periodShipments.forEach((sh, i) => {
            const row = ws.addRow({
              no: i + 1,
              date: formatDate(sh.createdAt?.seconds),
              items: sh.items.map(it => `${it.productName} (${it.qty} pcs)`).join(', '),
              total: sh.items.reduce((sum, it) => sum + it.subtotal, 0),
              note: sh.note || '-',
            });
            const zebraFill = i % 2 === 0 ? 'FFFFF7ED' : 'FFFFFFFF';
            row.eachCell(cell => {
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraFill } };
              cell.border = {
                top: { style: 'thin', color: { argb: 'FFE5E7EB' } }, bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                left: { style: 'thin', color: { argb: 'FFE5E7EB' } }, right: { style: 'thin', color: { argb: 'FFE5E7EB' } },
              };
              cell.alignment = { vertical: 'middle', wrapText: false };
            });
            row.getCell('no').alignment    = { horizontal: 'center', vertical: 'middle' };
            row.getCell('items').alignment = { horizontal: 'left', vertical: 'top', wrapText: true };
            row.getCell('total').numFmt    = '#,##0';
          });
        },
      );

      buildSheet(
        'Rekap', `RIWAYAT REKAP — ${historyLocation.name.toUpperCase()}`,
        `${periodRecaps.length} rekap · Diexport ${todayLabel}`,
        [
          { header: 'No', key: 'no', width: 6 },
          { header: 'Tanggal', key: 'date', width: 20 },
          { header: 'Produk', key: 'items', width: 46 },
          { header: 'Terjual', key: 'sold', width: 12 },
          { header: 'Retur', key: 'retur', width: 12 },
          { header: 'Reject', key: 'reject', width: 12 },
          { header: 'Gudang Tujuan', key: 'warehouse', width: 20 },
          { header: 'Pendapatan', key: 'revenue', width: 16 },
          { header: 'Status Bayar', key: 'status', width: 14 },
          { header: 'Catatan', key: 'note', width: 26 },
        ],
        ws => {
          periodRecaps.forEach((r, i) => {
            const row = ws.addRow({
              no: i + 1,
              date: formatDate(r.createdAt?.seconds),
              items: r.items.map(it => `${it.productName} (jual ${it.qtySold}${it.qtyRetur > 0 ? `, retur ${it.qtyRetur}` : ''}${it.qtyReject > 0 ? `, reject ${it.qtyReject}` : ''})`).join(', '),
              sold: r.totalSold,
              retur: r.totalRetur,
              reject: r.totalReject || 0,
              warehouse: r.warehouseName || '-',
              revenue: r.totalRevenue,
              status: r.paymentStatus === 'belum_lunas' ? 'Belum Lunas' : 'Lunas',
              note: r.note || '-',
            });
            const zebraFill = i % 2 === 0 ? 'FFFFF7ED' : 'FFFFFFFF';
            row.eachCell(cell => {
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraFill } };
              cell.border = {
                top: { style: 'thin', color: { argb: 'FFE5E7EB' } }, bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                left: { style: 'thin', color: { argb: 'FFE5E7EB' } }, right: { style: 'thin', color: { argb: 'FFE5E7EB' } },
              };
              cell.alignment = { vertical: 'middle', wrapText: false };
            });
            row.getCell('no').alignment      = { horizontal: 'center', vertical: 'middle' };
            row.getCell('sold').alignment    = { horizontal: 'center', vertical: 'middle' };
            row.getCell('retur').alignment   = { horizontal: 'center', vertical: 'middle' };
            row.getCell('reject').alignment  = { horizontal: 'center', vertical: 'middle' };
            row.getCell('items').alignment   = { horizontal: 'left', vertical: 'top', wrapText: true };
            row.getCell('revenue').numFmt    = '#,##0';
            const statusCell = row.getCell('status');
            statusCell.font = { bold: true, color: { argb: r.paymentStatus === 'belum_lunas' ? 'FFDC2626' : 'FF16A34A' } };
            statusCell.alignment = { horizontal: 'center', vertical: 'middle' };
          });
        },
      );

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const today = new Date().toLocaleDateString('en-CA');
      const safeName = historyLocation.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
      const a = document.createElement('a');
      a.href = url;
      a.download = `riwayat-konsinyasi-${safeName}-${today}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast.success(`Riwayat "${historyLocation.name}" berhasil diexport ke Excel.`);
    } catch {
      toast.error('Gagal membuat file Excel.');
    } finally {
      setExportingHistoryExcel(false);
    }
  };

  // Invoice tagihan ke mitra: tombol Invoice/WA membuka dialog pilih rekap belum lunas (periode aktif) yang ditagihkan,
  // dengan nomor invoice, tanggal tagih, dan catatan. Setelah disimpan rekap berstatus Ditagihkan, lalu PDF/WA dibuat
  // dari invoice tersimpan itu (hanya rekap terpilih yang ditagih).
  const openInvoiceDialog = (primary: 'pdf' | 'wa') => {
    if (!historyLocation) return;
    if (invoiceFrom && invoiceTo && invoiceFrom > invoiceTo) { toast.error('Tanggal "dari" tidak boleh setelah "sampai".'); return; }
    const unpaid = periodRecaps.filter(r => r.paymentStatus === 'belum_lunas');
    if (unpaid.length === 0) { toast.error(invoiceFrom || invoiceTo ? 'Tidak ada rekap belum lunas pada periode ini.' : 'Tidak ada tagihan — semua rekap mitra ini sudah lunas.'); return; }
    if (primary === 'wa' && !historyLocation.contactPhone?.trim()) { toast.error(`Nomor WhatsApp untuk "${historyLocation.name}" belum diisi di data lokasi.`); return; }
    setBillingDialog({
      title: `Buat Invoice — ${historyLocation.name}`,
      subtitle: 'Centang rekap yang ditagihkan. Rekap terpilih berstatus Ditagihkan; status bayar tidak berubah.',
      recaps: unpaid, actions: primary === 'pdf' ? ['wa', 'pdf'] : ['pdf', 'wa'], source: 'history',
      period: { from: invoiceFrom || undefined, to: invoiceTo || undefined },
    });
  };

  const exportInvoicePdf = async (inv: SavedInvoice, ctx: { billedDate: string; note: string }) => {
    if (!historyLocation) return;
    setExportingInvoice(true);
    try {
      const bankNo = storeInfo.storeBankAccountNumber?.trim();
      const now = new Date();
      // Transfer approved dari/ke mitra ini, supaya angka invoice sama dengan PDF dari link server/WA.
      let transfers: { docDate?: { seconds: number } | null; fromLocationId?: string | null; toLocationId?: string | null; items: { qty: number; hargaTitip?: number }[] }[] = [];
      try {
        const tr = await fetch(`${API}/api/consignment/transfers?status=approved`, { headers });
        if (tr.ok) {
          transfers = ((await tr.json()) as { transfers: typeof transfers }).transfers
            .filter(t => t.fromLocationId === historyLocation.id || t.toLocationId === historyLocation.id);
        } else toast.error('Data transfer gagal dimuat, invoice dibuat tanpa informasi transfer.');
      } catch { toast.error('Data transfer gagal dimuat, invoice dibuat tanpa informasi transfer.'); }
      const data: MitraInvoiceData = buildMitraInvoiceData({
        location: historyLocation, shipments: historyShipments, recaps: historyRecaps, transfers, now, from: invoiceFrom || undefined, to: invoiceTo || undefined,
        invoice: { no: inv.invoiceNo, date: ctx.billedDate, note: ctx.note || undefined, recapIds: inv.recapIds },
        bank: bankNo ? { name: storeInfo.storeBankName?.trim() || 'Bank', accountNumber: bankNo, accountHolder: storeInfo.storeBankAccountHolder?.trim() || undefined } : undefined,
      });
      const blob = await pdf(<MitraInvoicePDF store={storeHeader} data={data} />).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${inv.invoiceNo.replace(/[^a-z0-9-]+/gi, '-')}-${historyLocation.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Invoice tersimpan, tetapi gagal membuat PDF. Buka lagi dari Piutang Mitra.');
    } finally {
      setExportingInvoice(false);
    }
  };

  // Kirim invoice tersimpan ke mitra via WA: ringkasan rekap yang ditagih + link PDF publik bertanda tangan (/m/v/...),
  // dihitung ulang server tiap dibuka (pembayaran yang masuk mengurangi sisa tagihan).
  const sendInvoiceWhatsApp = async (inv: SavedInvoice, ctx: { billedDate: string; note: string; popup: Window | null }) => {
    const phone = historyLocation?.contactPhone?.trim();
    if (!historyLocation || !phone) { ctx.popup?.close(); toast.error('Nomor WhatsApp mitra belum diisi — invoice tetap tersimpan.'); return; }
    const billed = historyRecaps.filter(r => inv.recapIds.includes(r.id));
    const total = billed.reduce((q, r) => q + (r.remaining ?? r.totalRevenue), 0);
    const SEP = '─────────────────────';
    const bankNo = storeInfo.storeBankAccountNumber?.trim();
    const buildMessage = (pdfUrl: string) => `*${storeHeader.name.toUpperCase()}*
${SEP}

Halo *${historyLocation.contactName || historyLocation.name}*!
Berikut tagihan konsinyasi untuk *${historyLocation.name}*:

No. Invoice : ${inv.invoiceNo}
Tanggal : ${formatInvoiceDate(ctx.billedDate)}
Rekap ditagihkan : ${billed.length} rekap
Barang terjual : ${billed.reduce((q, r) => q + r.totalSold, 0)} pcs
${ctx.note ? `Catatan : ${ctx.note}\n` : ''}${SEP}
*Total Tagihan : ${formatRp(total)}*
${SEP}
${bankNo ? `Transfer ke:\n${storeInfo.storeBankName?.trim() || 'Bank'} ${bankNo}${storeInfo.storeBankAccountHolder?.trim() ? ` a.n. ${storeInfo.storeBankAccountHolder.trim()}` : ''}\n${SEP}\n` : ''}Rincian invoice (PDF):
${pdfUrl}

Terima kasih!
_${storeHeader.name}_`.trim();
    const u = await fetchSignedPdfUrl(headers, { kind: 'v', id: inv.id });
    if (!u) { ctx.popup?.close(); toast.error('Invoice tersimpan, tetapi gagal membuat tautan PDF. Kirim ulang dari Piutang Mitra.'); return; }
    const waUrl = `https://wa.me/${normalizePhone(phone)}?text=${encodeURIComponent(buildMessage(u))}`;
    if (ctx.popup) ctx.popup.location.href = waUrl; else window.open(waUrl, '_blank');
  };

  // Hasil dialog Ditagihkan/Invoice: muat ulang rekap (dan riwayat lokasi), lalu PDF/WA bila diminta.
  const onBillingSaved = async (invoices: SavedInvoice[], action: BillingAction, ctx: { billedDate: string; note: string; popup: Window | null }) => {
    const source = billingDialog?.source;
    setBillingDialog(null);
    setSelectedRecaps(new Set());
    const count = invoices.reduce((t, i) => t + i.recapIds.length, 0);
    toast.success(`${count} rekap ditandai Ditagihkan (${invoices.map(i => i.invoiceNo).join(', ')}).`);
    if (source === 'history' && historyLocation) {
      // Data riwayat lokasi dimuat ulang supaya status Ditagihkan langsung terlihat & PDF memakai data terbaru.
      setHistoryRecaps(prev => prev.map(r => {
        const inv = invoices.find(i => i.recapIds.includes(r.id));
        return inv ? { ...r, invoice: { id: inv.id, no: inv.invoiceNo, date: ctx.billedDate, note: ctx.note } } : r;
      }));
      const inv = invoices[0];
      if (inv && action === 'pdf') await exportInvoicePdf(inv, ctx);
      if (inv && action === 'wa') await sendInvoiceWhatsApp(inv, ctx);
      else ctx.popup?.close();
    } else ctx.popup?.close();
    await loadRecaps();
  };

  // PDF riwayat lokasi — satu dokumen berisi ringkasan + linimasa lengkap (kirim & rekap).
  const exportHistoryPdf = async () => {
    if (!historyLocation) return;
    if (invoiceFrom && invoiceTo && invoiceFrom > invoiceTo) { toast.error('Tanggal "dari" tidak boleh setelah "sampai".'); return; }
    const pShipments = periodShipments;
    const pRecaps    = periodRecaps;
    const timeline   = historyTimeline;
    if (timeline.length === 0) { toast.error(invoiceFrom || invoiceTo ? 'Tidak ada riwayat pada periode ini.' : 'Tidak ada riwayat untuk diexport.'); return; }
    setExportingHistoryPdf(true);
    try {
      const entries = timeline.map(entry => entry.kind === 'kirim'
        ? {
            kind: 'kirim' as const,
            date: formatDate(entry.shipment.createdAt?.seconds),
            description: entry.shipment.items.map(it => `${it.productName} (${it.qty} pcs)`).join(', '),
            amount: entry.shipment.items.reduce((s, it) => s + it.subtotal, 0),
          }
        : {
            kind: 'rekap' as const,
            date: formatDate(entry.recap.createdAt?.seconds),
            description: entry.recap.items.map(it => `${it.productName} (jual ${it.qtySold}${it.qtyRetur > 0 ? `, retur ${it.qtyRetur}` : ''}${it.qtyReject > 0 ? `, reject ${it.qtyReject}` : ''})`).join(', '),
            amount: entry.recap.totalRevenue,
            status: entry.recap.paymentStatus === 'belum_lunas' ? 'BELUM LUNAS' : undefined,
          });

      const blob = await pdf(
        <LocationHistoryPDF
          store={storeHeader}
          data={{
            locationName:    historyLocation.name,
            contactName:     historyLocation.contactName || undefined,
            contactPhone:    historyLocation.contactPhone || undefined,
            address:         historyLocation.address || undefined,
            generatedAt:     new Date().toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
            currentStockQty: locationStockTotals(historyLocation.id).qty,
            totalKirim:      pShipments.reduce((sum, sh) => sum + sh.items.reduce((ss, it) => ss + it.subtotal, 0), 0),
            totalRevenue:    pRecaps.reduce((sum, r) => sum + r.totalRevenue, 0),
            totalSold:       pRecaps.reduce((sum, r) => sum + r.totalSold, 0),
            totalRetur:      pRecaps.reduce((sum, r) => sum + r.totalRetur, 0),
            totalReject:     pRecaps.reduce((sum, r) => sum + (r.totalReject || 0), 0),
            periodText:      invoiceFrom || invoiceTo ? `${invoiceFrom || 'awal'} s/d ${invoiceTo || 'sekarang'}` : undefined,
            entries,
          }}
        />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const safeName = historyLocation.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
      const a = document.createElement('a');
      a.href = url;
      a.download = `riwayat-konsinyasi-${safeName}-${toISODate(new Date())}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Gagal membuat PDF riwayat.');
    } finally {
      setExportingHistoryPdf(false);
    }
  };

  // Muatan awal: tampilkan loader saja (tanpa tab Lokasi/Kirim/Rekap/Analitik & tombol aksi) sampai
  // ketiga daftar selesai dimuat pertama kali. `booted` mencegah loader penuh muncul lagi saat refresh.
  const [booted, setBooted] = useState(false);
  useEffect(() => {
    if (!locationsLoading && !shipmentsLoading && !recapsLoading) setBooted(true);
  }, [locationsLoading, shipmentsLoading, recapsLoading]);
  // Sub-tab di sidebar jendela Finder/Explorer (isi menu). Pill di bawah disembunyikan hanya bila sidebar benar-benar menampilkannya.
  const sections = useWindowSections({
    label: 'Sub-menu Mitra',
    groups: [{ id: 'konsinyasi', label: 'Konsinyasi', items: SUB_TABS.map(t => ({ id: t.id, label: t.label, Icon: t.Icon })) }],
    activeId: subTab, onSelect: id => setSubTab(id as SubTab), title: SUB_TABS.find(t => t.id === subTab)?.label,
  });
  // Daftar Finder/Explorer (jendela desktop berchrome + tampilan Tabel); null = markup lama (Klasik/mobile/Kartu). Tiap sub-tab punya toggle sendiri.
  const finderLoc = useFinderList(locationView);
  const finderShip = useFinderList(shipmentView);
  const finderRecap = useFinderList(recapView);
  if (!booted) return <PageLoader />;

  // ── Kolom daftar Finder/Explorer (hanya dipakai bila finderLoc/finderShip/finderRecap aktif). Handler/aksi sama dengan markup lama. ──
  // Lokasi: info penting (nama, kode, status, WA, stok, dikirim, pendapatan) di sel Lokasi; Kontak (juga ada di detail) hilang di <760px; selisih/%/jual-retur-reject ada di detail (chevron).
  // Lebar minimum: md = 24+200+252 + 2*8 gap + 20 padding = 512px (<560); lg = md; penuh = 24+200+130+252 + 3*8 + 20 = 650px (<761).
  const locColumns: FinderColumn<ConsignmentLocation>[] = [
    { key: 'sel', srLabel: 'Pilih', width: '24px', cell: l => <Checkbox checked={selectedLocations.has(l.id)} onChange={() => toggleSelectLocation(l.id)} label={`Pilih lokasi ${l.name}`} /> },
    { key: 'no', header: 'No', width: '28px', hideBelow: 'lg', cell: (_l, i) => <span className="tabular-nums font-bold" style={{ color: 'var(--text-muted)' }}>{(safeLocationPage - 1) * (Number.isFinite(locationPageSize) ? locationPageSize : 0) + i + 1}</span> },
    { key: 'name', header: 'Lokasi', width: 'minmax(232px, 1fr)', cell: l => {
      return (
        <div className="flex items-center gap-2 min-w-0">
        {/* Logo lokasi seperti tampilan Klasik; disembunyikan di daftar sempit (<=560px) agar teks tetap lega. */}
        <div className="flex-shrink-0 @max-[560px]/fl:hidden"><LocationLogo location={l} size={28} /></div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1 min-w-0">
            <span className="font-semibold truncate min-w-0" title={l.name}>{l.name}</span>
            {l.code && <span className="text-[10px] font-mono font-semibold px-1 rounded flex-shrink-0" style={{ background: 'var(--surface-2)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>{l.code}</span>}
            {l.isActive === false
              ? <span className="badge badge-gray text-[10px] flex-shrink-0">Nonaktif</span>
              : <span className="badge badge-green text-[10px] flex-shrink-0">Aktif</span>}
            {l.waGroup && <span className="badge badge-green text-[10px] flex-shrink-0" title={`Grup WA: ${l.waGroup}`} style={{ gap: 3 }}><MessageCircle size={10} /> Grup WA</span>}
          </div>
        </div>
        </div>
      );
    } },
    { key: 'contact', header: 'Kontak', width: 'minmax(130px, 1fr)', hideBelow: 'lg', cell: l => (
      <div className="min-w-0">
        <div className="truncate" title={l.contactName || undefined}>{l.contactName || '–'}</div>
        <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }} title={[l.contactPhone, l.address].filter(Boolean).join(' · ') || undefined}>{[l.contactPhone, l.address].filter(Boolean).join(' · ') || '–'}</div>
      </div>
    ) },
    { key: 'act', srLabel: 'Aksi', width: '252px', cell: l => {
      const off = l.isActive === false;
      const iconBtn = { background: 'var(--surface-2)', color: 'var(--text-secondary)' } as const;
      const expanded = expandedLocId === l.id;
      return (
        <div className="flex items-center gap-1">
          <Tooltip label={off ? 'Kirim Stok — mitra nonaktif' : 'Kirim Stok'}>
            <button onClick={() => openSendForLocation(l)} disabled={off} aria-label="Kirim Stok" className="w-7 h-7 rounded-lg flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed" style={iconBtn}><Send size={12} /></button>
          </Tooltip>
          {can('create') && (
            <Tooltip label={off ? 'Transfer stok — mitra nonaktif' : 'Transfer stok dari mitra ini'}>
              <button onClick={() => openTransferForLocation(l)} disabled={off} aria-label="Transfer stok dari mitra ini" className="w-7 h-7 rounded-lg flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed" style={iconBtn}><ArrowRightLeft size={12} /></button>
            </Tooltip>
          )}
          <Tooltip label={off ? 'Rekap Harian — mitra nonaktif' : 'Rekap Harian'}>
            <button onClick={() => openRecapForLocation(l)} disabled={off} aria-label="Rekap Harian" className="w-7 h-7 rounded-lg flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed" style={iconBtn}><ClipboardList size={12} /></button>
          </Tooltip>
          <Tooltip label="Riwayat">
            <button onClick={() => openLocationHistory(l)} aria-label="Riwayat" className="w-7 h-7 rounded-lg flex items-center justify-center" style={iconBtn}><History size={12} /></button>
          </Tooltip>
          <RecordHistoryButton open={auditHistoryId === l.id} onToggle={() => toggleAuditHistory(l.id)} />
          <Tooltip label="Edit">
            <button onClick={() => openEditL(l)} aria-label="Edit" className="w-7 h-7 rounded-lg flex items-center justify-center" style={iconBtn}><Pencil size={12} /></button>
          </Tooltip>
          <Tooltip label="Hapus">
            <button onClick={() => deleteLocation(l)} disabled={deletingLId === l.id} aria-label="Hapus" className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>
              {deletingLId === l.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
            </button>
          </Tooltip>
          <Tooltip label={expanded ? 'Sembunyikan detail' : 'Lihat detail'}>
            <button onClick={() => setExpandedLocId(expanded ? null : l.id)} aria-label={expanded ? 'Sembunyikan detail' : 'Lihat detail'} aria-expanded={expanded} className="w-7 h-7 rounded-lg flex items-center justify-center" style={iconBtn}>
              <ChevronRight size={13} style={{ transform: expanded ? 'rotate(90deg)' : undefined, transition: 'transform 0.15s' }} />
            </button>
          </Tooltip>
        </div>
      );
    } },
  ];

  // Kirim: nama, status, urutan, kode, tanggal, jumlah pcs, produk, catatan/alasan tolak/draft semua di sel Pengiriman; Nilai (total) selalu tampil.
  // Lebar minimum: 24+200+110+156 + 3*8 gap + 20 padding = 534px (<560), semua kolom tanpa hideBelow.
  const shipColumns: FinderColumn<Shipment>[] = [
    { key: 'sel', srLabel: 'Pilih', width: '24px', cell: s => <Checkbox checked={selectedShipments.has(s.id)} onChange={() => toggleSelectShipment(s.id)} label={`Pilih pengiriman ${s.locationName}`} /> },
    { key: 'no', header: 'No', width: '28px', hideBelow: 'lg', cell: (_s, i) => <span className="tabular-nums font-bold" style={{ color: 'var(--text-muted)' }}>{(safeShipmentPage - 1) * (Number.isFinite(shipmentPageSize) ? shipmentPageSize : 0) + i + 1}</span> },
    { key: 'main', header: 'Pengiriman', width: 'minmax(200px, 1fr)', cell: s => {
      const code = locations.find(l => l.id === s.locationId)?.code;
      const extra = shipmentStatusOf(s);
      const extraText = extra === 'ditolak'
        ? `Ditolak${s.rejectedBy ? ` oleh ${s.rejectedBy}` : ''}${s.rejectedAt?.seconds ? ` · ${formatDate(s.rejectedAt.seconds)}` : ''}${s.rejectReason ? ` — ${s.rejectReason}` : ''}`
        : extra === 'draft' ? 'Draft — belum mengubah stok; menunggu approval.' : '';
      const itemsText = s.items.map(it => `${it.productName} (${it.qty} pcs)`).join(', ');
      return (
        <div className="flex items-center gap-2 min-w-0" ref={el => { shipmentRowRefs.current[s.id] = el; }}>
        {/* Logo lokasi seperti tampilan Klasik; disembunyikan di bawah 760px karena anggaran lebar kolom Pengiriman sangat ketat. */}
        <div className="flex-shrink-0 @max-[760px]/fl:hidden"><LocationLogo location={locations.find(l => l.id === s.locationId) ?? { name: s.locationName }} size={28} /></div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1 min-w-0">
            <span className="font-semibold truncate min-w-0" title={s.locationName}>{s.locationName}</span>
            {code && <span className="text-[10px] font-mono font-semibold px-1 rounded flex-shrink-0" style={{ background: 'var(--surface-2)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>{code}</span>}
            <span className="flex items-center gap-1 flex-shrink-0">{renderShipmentStatusBadge(s)}</span>
          </div>
          <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }} title={`${formatDate(s.createdAt?.seconds)} · ${s.items.reduce((sum, it) => sum + it.qty, 0)} pcs · ${itemsText}`}>
            {formatDate(s.createdAt?.seconds)} · {s.items.reduce((sum, it) => sum + it.qty, 0)} pcs · {itemsText}
          </div>
          {extraText && <div className="truncate text-[11px]" style={{ color: extra === 'ditolak' ? 'var(--danger)' : 'var(--text-muted)' }} title={extraText}>{extraText}</div>}
          {s.note && <div className="truncate text-[11px] italic" style={{ color: 'var(--text-muted)' }} title={s.note}>&ldquo;{s.note}&rdquo;</div>}
        </div>
        </div>
      );
    } },
    { key: 'total', header: 'Nilai', width: '110px', align: 'right', cell: s => (
      <div>
        <span className="font-bold tabular" style={{ color: 'var(--accent)' }}>{formatRp(s.items.reduce((sum, it) => sum + it.subtotal, 0))}</span>
        <ShipmentExtraCostNote s={s} align="right" />
      </div>
    ) },
    { key: 'act', srLabel: 'Aksi', width: '156px', cell: s => <div className="flex items-center gap-1">{renderShipmentActions(s, true)}</div> },
  ];

  // Rekap: nama, kode, badge bayar/reject, tanggal, pcs terjual/retur/reject, gudang, produk, catatan, cicilan di sel Rekap; kolom Jumlah memuat nominal + tombol Bayar.
  // Lebar minimum: 24+190+110+188 + 3*8 gap + 20 padding = 556px (<560), semua kolom tanpa hideBelow.
  const recapColumns: FinderColumn<Recap>[] = [
    { key: 'sel', srLabel: 'Pilih', width: '24px', cell: r => <Checkbox checked={selectedRecaps.has(r.id)} onChange={() => toggleSelectRecap(r.id)} label={`Pilih rekap ${r.locationName}`} /> },
    { key: 'no', header: 'No', width: '28px', hideBelow: 'lg', cell: (_r, i) => <span className="tabular-nums font-bold" style={{ color: 'var(--text-muted)' }}>{(safeRecapPage - 1) * (Number.isFinite(recapPageSize) ? recapPageSize : 0) + i + 1}</span> },
    { key: 'main', header: 'Rekap Harian', width: 'minmax(190px, 1fr)', cell: r => {
      const code = locations.find(l => l.id === r.locationId)?.code;
      const metaText = `${formatDate(r.createdAt?.seconds)} · ${r.totalSold} pcs terjual${r.totalRetur > 0 ? ` · ${r.totalRetur} pcs retur` : ''}${r.totalReject > 0 ? ` · ${r.totalReject} pcs reject` : ''}${r.warehouseName ? ` · ke ${r.warehouseName}` : ''}`;
      const itemsText = r.items.map(it => `${it.productName} (jual ${it.qtySold}${it.qtyRetur > 0 ? `, retur ${it.qtyRetur}` : ''}${it.qtyReject > 0 ? `, reject ${it.qtyReject}` : ''})`).join(', ');
      return (
        <div className="flex items-center gap-2 min-w-0" ref={el => { recapRowRefs.current[r.id] = el; }}>
        {/* Logo lokasi seperti tampilan Klasik; disembunyikan di bawah 760px karena anggaran lebar kolom Rekap sangat ketat. */}
        <div className="flex-shrink-0 @max-[760px]/fl:hidden"><LocationLogo location={locations.find(l => l.id === r.locationId) ?? { name: r.locationName }} size={28} /></div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1 min-w-0">
            <span className="font-semibold truncate min-w-0" title={r.locationName}>{r.locationName}</span>
            {code && <span className="text-[10px] font-mono font-semibold px-1 rounded flex-shrink-0" style={{ background: 'var(--surface-2)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>{code}</span>}
            {recapStatusBadge(r, 'flex-shrink-0 text-[10px]')}
            {r.totalReject > 0 && <span className="badge badge-red text-[10px] flex-shrink-0" style={{ gap: 4 }}><Ban size={9} /> {r.totalReject} pcs reject</span>}
          </div>
          <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }} title={metaText}>{metaText}</div>
          <div className="truncate text-[11px]" style={{ color: 'var(--text-secondary)' }} title={itemsText}>{itemsText}{r.note ? ` · “${r.note}”` : ''}</div>
          {r.paymentState === 'sebagian' && (
            <div className="truncate text-[11px] tabular" style={{ color: 'var(--text-muted)' }}>dibayar {formatRp(r.paidAmount ?? 0)} dari {formatRp(r.totalRevenue)} · sisa piutang</div>
          )}
        </div>
        </div>
      );
    } },
    { key: 'amount', header: 'Jumlah', width: '110px', align: 'right', cell: r => (
      <div className="flex flex-col items-end min-w-0">
        <span className="font-bold tabular" style={{ color: r.paymentState === 'sebagian' ? 'var(--warning, #D97706)' : 'var(--success)' }}>{formatRp(r.paymentStatus === 'belum_lunas' && r.remaining !== undefined ? r.remaining : r.totalRevenue)}</span>
        {r.paymentStatus === 'belum_lunas' && can('edit') && (
          <div className="flex items-center">
            <button onClick={() => setPayRecap(r)} aria-label={`Bayar rekap ${r.locationName}`} className="text-[11px] font-semibold rounded px-1.5 leading-5 hover:underline" style={{ color: 'var(--success)' }}>Bayar</button>
            {recapBillingLink(r, 'text-[11px] font-semibold rounded px-1 leading-5 hover:underline whitespace-nowrap')}
          </div>
        )}
      </div>
    ) },
    { key: 'act', srLabel: 'Aksi', width: '188px', cell: r => (
      <div className="flex items-center gap-1">
        <Tooltip label="Cetak Rekap PDF">
          <button onClick={() => printRecapNota(r)} disabled={printingRecapId === r.id} aria-label="Cetak Rekap PDF" className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
            {printingRecapId === r.id ? <Loader2 size={12} className="animate-spin" /> : <PdfIcon size={12} />}
          </button>
        </Tooltip>
        {r.paymentStatus === 'belum_lunas' && (
          <Tooltip label="Kirim Reminder via WhatsApp">
            <button onClick={() => sendRecapWhatsApp(r)} aria-label="Kirim Reminder via WhatsApp" className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }}><MessageCircle size={12} /></button>
          </Tooltip>
        )}
        <RecordHistoryButton open={auditHistoryId === r.id} onToggle={() => toggleAuditHistory(r.id)} />
        <Tooltip label="Edit">
          <button onClick={() => openEditRecap(r)} aria-label="Edit" className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }}><Pencil size={12} /></button>
        </Tooltip>
        <Tooltip label="Hapus">
          <button onClick={() => deleteRecap(r)} disabled={deletingRecapId === r.id} aria-label="Hapus" className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>
            {deletingRecapId === r.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
          </button>
        </Tooltip>
        {recapDetailButton(r)}
      </div>
    ) },
  ];

  return (
    <div className="flex flex-col h-full">
      <TopbarPortal>
        <Tooltip label="Refresh">
          <button onClick={() => { loadLocations(); loadShipments(); loadRecaps(); if (subTab === 'analitik') fetchAnalytics(); }} className="btn-ghost h-9 w-9 p-0 flex items-center justify-center" title="Refresh">
            <RefreshCw size={14} className={locationsLoading || shipmentsLoading || recapsLoading ? 'animate-spin' : ''} />
          </button>
        </Tooltip>
      </TopbarPortal>

      {!sections.inSidebar && (
      <div className="flex-shrink-0 px-4 lg:px-6 pt-4">
        <div className="inline-flex max-w-full rounded-xl overflow-x-auto no-scrollbar border" style={{ borderColor: 'var(--border)' }}>
          {SUB_TABS.map(t => (
            <button key={t.id} onClick={() => setSubTab(t.id)}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold transition-all whitespace-nowrap flex-shrink-0"
              style={subTab === t.id ? { background: 'linear-gradient(135deg,#E8821A,#C96018)', color: 'white' } : { color: 'var(--text-muted)' }}>
              <t.Icon size={13} /> {t.label}
            </button>
          ))}
        </div>
      </div>
      )}

      <div className="flex-1 overflow-y-auto thin-scrollbar">
        {/* ════ TRANSFER MITRA — selalu ter-mount supaya form bisa dibuka dari tab Lokasi tanpa pindah tab; daftar tampil hanya di sub-tab ini ═══ */}
        <TransferMitraPanel creds={creds} can={can} locations={locations} locationStock={locationStock}
          active={subTab === 'transfer'}
          onStockChanged={loadLocations} onWritten={() => bumpMitra()} preset={transferPreset} onPresetHandled={() => setTransferPreset(null)}
          highlightId={highlightTransferId} onHighlightHandled={onHighlightHandled} />

        {/* ════ LOKASI ═════════════════════════════════════════ */}
        {subTab === 'lokasi' && (locationsLoading && locations.length === 0) && <PageLoader />}
        {subTab === 'lokasi' && !(locationsLoading && locations.length === 0) && (
          <div className="p-4 lg:p-6 animate-fade-up space-y-4">
            {locations.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {LOCATION_PERIOD_OPTIONS.map(p => (
                  <button key={p.id} onClick={() => setLocationPeriod(p.id)}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold transition-all"
                    style={locationPeriod === p.id ? { background: 'linear-gradient(135deg,#E8821A,#C96018)', color: 'white' } : { background: 'var(--surface-2)', color: 'var(--text-muted)' }}>
                    {p.label}
                  </button>
                ))}
                {locationPeriod === 'custom' && (
                  <div className="flex items-center gap-2">
                    <DateInput value={locationCustomFrom} onChange={setLocationCustomFrom} height={36} />
                    <span className="text-xs" style={{ color: 'var(--text-muted)' }}>s/d</span>
                    <DateInput value={locationCustomTo} onChange={setLocationCustomTo} height={36} />
                  </div>
                )}
              </div>
            )}

            {/* Total stok titip di SEMUA mitra (bukan hanya halaman/filter ini); bila filter aktif, tampil juga total sesuai filter. */}
            {locations.length > 0 && (() => {
              const sum = (list: ConsignmentLocation[]) => list.reduce((a, l) => { const t = locationStockTotals(l.id); return { qty: a.qty + t.qty, value: a.value + t.value, withStock: a.withStock + (t.qty > 0 ? 1 : 0) }; }, { qty: 0, value: 0, withStock: 0 });
              const formatQty = (n: number) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(n);
              const all = sum(locations);
              const flt = sum(filteredLocations);
              const filtered = filteredLocations.length !== locations.length;
              return (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="card px-4 py-3 min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Total stok di mitra</p>
                    <p className="text-lg font-extrabold tabular" style={{ color: 'var(--success)' }}>{formatQty(all.qty)} pcs</p>
                    {filtered && <p className="text-[11px] tabular" style={{ color: 'var(--text-muted)' }}>Sesuai filter: {formatQty(flt.qty)} pcs</p>}
                  </div>
                  <div className="card px-4 py-3 min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Nilai stok titip</p>
                    <p className="text-lg font-extrabold tabular" style={{ color: 'var(--text-primary)' }}>{formatRp(all.value)}</p>
                    {filtered && <p className="text-[11px] tabular" style={{ color: 'var(--text-muted)' }}>Sesuai filter: {formatRp(flt.value)}</p>}
                  </div>
                  <div className="card px-4 py-3 min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Mitra yang punya stok</p>
                    <p className="text-lg font-extrabold tabular" style={{ color: 'var(--text-primary)' }}>{all.withStock} <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>dari {locations.length} mitra</span></p>
                    {filtered && <p className="text-[11px] tabular" style={{ color: 'var(--text-muted)' }}>Sesuai filter: {flt.withStock} dari {filteredLocations.length}</p>}
                  </div>
                </div>
              );
            })()}

            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
              {locations.length > 0 && (
                <div className="relative flex-1 min-w-0">
                  <Search size={14} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
                  <input
                    value={locationSearch}
                    onChange={e => { setLocationSearch(e.target.value); resetLocationPage(); }}
                    className="input text-sm w-full"
                    style={{ paddingLeft: 38, height: HEADER_BTN_H }}
                    placeholder="Cari nama lokasi, kontak, telepon, atau alamat…"
                  />
                </div>
              )}
              <div className="flex items-center justify-between gap-2 flex-wrap w-full sm:w-auto">
              {locations.length > 0 && (
                <button aria-pressed={locationOnlyInStock} aria-label="Hanya yang ada stok"
                  onClick={() => { setLocationOnlyInStock(v => !v); resetLocationPage(); }}
                  className="px-3 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 flex-shrink-0"
                  style={{
                    height: HEADER_BTN_H,
                    background: locationOnlyInStock ? 'linear-gradient(135deg,#E8821A,#C96018)' : 'var(--surface-2)',
                    color: locationOnlyInStock ? 'white' : 'var(--text-muted)',
                  }}
                >
                  <PackageCheck size={14} /> <span className="hidden sm:inline">Ada Stok</span>
                </button>
              )}
              {locations.length > 0 && (
                <div className="flex-shrink-0" style={{ width: 180 }} aria-label="Filter status mitra">
                  <FilterSelect searchable={false} height={HEADER_BTN_H} value={locationStatus} onChange={v => { setLocationStatus(v as typeof locationStatus); resetLocationPage(); }}
                    options={[
                      { value: 'semua', label: 'Semua status', count: locations.length },
                      { value: 'aktif', label: 'Aktif', count: locations.filter(l => l.isActive !== false).length },
                      { value: 'nonaktif', label: 'Nonaktif', count: locations.filter(l => l.isActive === false).length },
                    ]} />
                </div>
              )}
              <div className="flex items-center gap-2 justify-end flex-shrink-0">
                <Tooltip label="Unduh Template">
                  <button onClick={downloadLocationTemplate} aria-label="Unduh Template" className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                    <ExcelIcon size={14} />
                  </button>
                </Tooltip>
                <Tooltip label={importingLocations ? 'Mengimpor…' : 'Upload Excel'}>
                  <button onClick={() => importLocationFileRef.current?.click()} disabled={importingLocations} aria-label="Upload Excel" className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                    {importingLocations ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                  </button>
                </Tooltip>
                <input ref={importLocationFileRef} type="file" accept=".xlsx,.xls" className="hidden"
                  onChange={e => { const f = e.target.files?.[0]; if (f) importLocationsFromExcel(f); e.target.value = ''; }} />
                {locations.length > 0 && (
                  <Tooltip label="Export Excel">
                    <button onClick={() => exportLocationsExcel(filteredLocations, 'sesuai filter')} disabled={exportingLocations} aria-label="Export Excel"
                      className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                      {exportingLocations ? <Loader2 size={14} className="animate-spin" /> : <ExcelIcon size={14} />}
                    </button>
                  </Tooltip>
                )}
                {locations.length > 0 && (
                  <Tooltip label="Export PDF">
                    <button onClick={() => exportLocationsPDF(filteredLocations, 'sesuai filter')} disabled={exportingLocationsPdf} aria-label="Export PDF"
                      className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                      {exportingLocationsPdf ? <Loader2 size={14} className="animate-spin" /> : <PdfIcon size={14} />}
                    </button>
                  </Tooltip>
                )}
                <Tooltip label="Download Form Daftar Pengiriman (kosong, untuk dicetak)">
                  <button onClick={downloadDeliveryForm} disabled={downloadingDeliveryForm} aria-label="Download Form Daftar Pengiriman"
                    className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                    {downloadingDeliveryForm ? <Loader2 size={14} className="animate-spin" /> : <DeliveryFormIcon size={16} />}
                  </button>
                </Tooltip>
                {locations.length > 0 && <ViewToggle mode={locationView} onChange={setLocationView} height={HEADER_BTN_H} />}
                <button aria-label="Tambah Lokasi" onClick={openCreateL} className="btn-primary text-xs flex-shrink-0" style={{ height: HEADER_BTN_H }}>
                  <Plus size={13} /> <span className="hidden sm:inline">Tambah Lokasi</span>
                </button>
              </div>
              </div>
            </div>

            {locationsLoading && locations.length === 0 ? (
              <PageLoader compact />
            ) : locations.length === 0 ? (
              <EmptyAddCard label="Tambah Lokasi" onClick={openCreateL} />
            ) : (
              <>
                {paginatedLocations.length > 0 && (
                  <div className="flex items-center gap-3 px-4 py-2.5 card" style={{ borderColor: 'var(--border-2)', background: 'var(--surface-2)' }}>
                    <Checkbox
                      checked={paginatedLocations.every(l => selectedLocations.has(l.id))}
                      indeterminate={paginatedLocations.some(l => selectedLocations.has(l.id)) && !paginatedLocations.every(l => selectedLocations.has(l.id))}
                      onChange={togglePageAllLocations}
                      label={finderLoc ? 'Pilih semua di halaman ini' : undefined}
                    />
                    <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                      {selectedLocations.size > 0 ? `${selectedLocations.size} dipilih` : `${paginatedLocations.length} lokasi di halaman ini`}
                    </span>
                  </div>
                )}

                {paginatedLocations.length === 0 ? (
                  <div className="card py-12 text-center">
                    <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Tidak ada lokasi yang cocok.</p>
                  </div>
                ) : finderLoc ? (
                  <FinderList label="Daftar lokasi mitra" style={finderLoc} rows={paginatedLocations} rowKey={l => l.id} columns={locColumns}
                    rowState={l => ({ selected: selectedLocations.has(l.id), dim: l.isActive === false, edge: l.isActive === false ? 'var(--border)' : 'var(--success)' })}
                    detail={l => (
                      <div data-fl-edge style={{ '--fl-edge': l.isActive === false ? 'var(--border)' : 'var(--success)' } as React.CSSProperties}>
                        <div data-fl-merge>
                          <LocationStatTiles fluid stockQty={locationStockTotals(l.id).qty} stockValue={locationStockTotals(l.id).value} stats={locationStatsFor(l.id)} />
                        </div>
                        {expandedLocId === l.id && <LocationDetail l={l} />}
                        {auditHistoryId === l.id && <RecordHistoryPanel creds={creds} entity="consignment" entityId={l.id} />}
                      </div>
                    )} />
                ) : locationView === 'table' ? (
                  <div className="card overflow-hidden divide-y divide-[var(--border-2)]" style={{ borderColor: 'var(--border-2)' }}>
                    {paginatedLocations.map((l, i) => {
                      const { qty: totalQty, value: totalValue } = locationStockTotals(l.id);
                      const isSelected = selectedLocations.has(l.id);
                      const num = (safeLocationPage - 1) * (Number.isFinite(locationPageSize) ? locationPageSize : 0) + i + 1;
                      return (
                        <div key={l.id}>
                          <div className="flex flex-col gap-3 px-4 py-3" style={{
                            background: isSelected ? 'rgba(212,105,30,0.05)' : l.isActive === false ? 'var(--surface-2)' : undefined,
                            borderLeft: `3px solid ${l.isActive === false ? 'var(--border)' : 'var(--success)'}`,
                            opacity: l.isActive === false ? 0.7 : 1,
                          }}>
                          <div className="flex flex-wrap items-start gap-3">
                          <span className="pt-[5px] w-6 text-xs font-bold text-right flex-shrink-0 tabular" style={{ color: 'var(--text-muted)' }}>{num}</span>
                          <div className="pt-[5px]"><Checkbox checked={isSelected} onChange={() => toggleSelectLocation(l.id)} /></div>
                          <LocationLogo location={l} size={36} />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{l.name}</p>
                              {l.code && (
                                <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded"
                                  style={{ background: 'var(--surface-2)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                                  {l.code}
                                </span>
                              )}
                              {l.isActive === false
                                ? <span className="badge badge-gray" style={{ fontSize: 10, padding: '1px 6px' }}>Nonaktif</span>
                                : <span className="badge badge-green" style={{ fontSize: 10, padding: '1px 6px' }}>Aktif</span>}
                              {l.waGroup && (
                                <span className="badge badge-green" title={`Grup WA: ${l.waGroup}`} style={{ fontSize: 10, padding: '1px 6px', gap: 3 }}>
                                  <MessageCircle size={10} /> Grup WA
                                </span>
                              )}
                              {l.contactName && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>· {l.contactName}</span>}
                            </div>
                            <div className="flex items-center gap-3 mt-0.5 flex-wrap">
                              {l.contactPhone && (
                                <span className="text-xs flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                                  <Phone size={10} /> {l.contactPhone}
                                </span>
                              )}
                              {l.address && (
                                <span className="text-xs flex items-center gap-1 truncate" style={{ color: 'var(--text-muted)' }}>
                                  <MapPin size={10} className="flex-shrink-0" /> {l.address}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 flex-shrink-0 justify-end w-full sm:w-auto sm:ml-auto">
                            <Tooltip label={l.isActive === false ? 'Kirim Stok — mitra nonaktif' : 'Kirim Stok'}>
                              <button onClick={() => openSendForLocation(l)} disabled={l.isActive === false} className="w-7 h-7 rounded-lg flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }} title="Kirim Stok">
                                <Send size={12} />
                              </button>
                            </Tooltip>
                            {can('create') && (
                              <Tooltip label={l.isActive === false ? 'Transfer stok — mitra nonaktif' : 'Transfer stok dari mitra ini'}>
                                <button onClick={() => openTransferForLocation(l)} disabled={l.isActive === false} aria-label="Transfer stok dari mitra ini" className="w-7 h-7 rounded-lg flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
                                  <ArrowRightLeft size={12} />
                                </button>
                              </Tooltip>
                            )}
                            <Tooltip label={l.isActive === false ? 'Rekap Harian — mitra nonaktif' : 'Rekap Harian'}>
                              <button onClick={() => openRecapForLocation(l)} disabled={l.isActive === false} className="w-7 h-7 rounded-lg flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }} title="Rekap Harian">
                                <ClipboardList size={12} />
                              </button>
                            </Tooltip>
                            <Tooltip label="Riwayat">
                              <button onClick={() => openLocationHistory(l)} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }} title="Riwayat">
                                <History size={12} />
                              </button>
                            </Tooltip>
                            <RecordHistoryButton open={auditHistoryId === l.id} onToggle={() => toggleAuditHistory(l.id)} />
                            <Tooltip label="Edit">
                              <button onClick={() => openEditL(l)} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }} title="Edit">
                                <Pencil size={12} />
                              </button>
                            </Tooltip>
                            <Tooltip label="Hapus">
                              <button onClick={() => deleteLocation(l)} disabled={deletingLId === l.id} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }} title="Hapus">
                                {deletingLId === l.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                              </button>
                            </Tooltip>
                            <Tooltip label="Lihat detail">
                              <button onClick={() => setExpandedLocId(expandedLocId === l.id ? null : l.id)} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }} title="Lihat detail">
                                <ChevronRight size={13} style={{ transform: expandedLocId === l.id ? 'rotate(90deg)' : undefined, transition: 'transform 0.15s' }} />
                              </button>
                            </Tooltip>
                          </div>
                          </div>
                          <LocationStatTiles stockQty={totalQty} stockValue={totalValue} stats={locationStatsFor(l.id)} />
                          </div>
                          {expandedLocId === l.id && <LocationDetail l={l} />}
                          {auditHistoryId === l.id && <RecordHistoryPanel creds={creds} entity="consignment" entityId={l.id} />}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {paginatedLocations.map((l) => {
                      const { qty: totalQty, value: totalValue } = locationStockTotals(l.id);
                      const isSelected = selectedLocations.has(l.id);
                      return (
                        <div key={l.id}>
                          <div className="card overflow-hidden p-5"
                          style={{
                            outline: isSelected ? '2px solid var(--accent)' : undefined, outlineOffset: -2,
                            borderLeft: `3px solid ${l.isActive === false ? 'var(--border)' : 'var(--success)'}`,
                            opacity: l.isActive === false ? 0.7 : 1,
                          }}>
                          <div className="flex items-center justify-between mb-3">
                            <div className="flex items-center gap-2">
                              <Checkbox checked={isSelected} onChange={() => toggleSelectLocation(l.id)} />
                              <LocationLogo location={l} size={44} />
                            </div>
                            <div className="flex items-center gap-1 flex-shrink-0">
                              <Tooltip label={l.isActive === false ? 'Kirim Stok — mitra nonaktif' : 'Kirim Stok'}>
                                <button onClick={() => openSendForLocation(l)} disabled={l.isActive === false} className="w-7 h-7 rounded-lg flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }} title="Kirim Stok">
                                  <Send size={12} />
                                </button>
                              </Tooltip>
                              {can('create') && (
                                <Tooltip label={l.isActive === false ? 'Transfer stok — mitra nonaktif' : 'Transfer stok dari mitra ini'}>
                                  <button onClick={() => openTransferForLocation(l)} disabled={l.isActive === false} aria-label="Transfer stok dari mitra ini" className="w-7 h-7 rounded-lg flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
                                    <ArrowRightLeft size={12} />
                                  </button>
                                </Tooltip>
                              )}
                              <Tooltip label={l.isActive === false ? 'Rekap Harian — mitra nonaktif' : 'Rekap Harian'}>
                                <button onClick={() => openRecapForLocation(l)} disabled={l.isActive === false} className="w-7 h-7 rounded-lg flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }} title="Rekap Harian">
                                  <ClipboardList size={12} />
                                </button>
                              </Tooltip>
                              <Tooltip label="Riwayat">
                                <button onClick={() => openLocationHistory(l)} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }} title="Riwayat">
                                  <History size={12} />
                                </button>
                              </Tooltip>
                              <RecordHistoryButton open={auditHistoryId === l.id} onToggle={() => toggleAuditHistory(l.id)} />
                              <Tooltip label="Edit">
                                <button onClick={() => openEditL(l)} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }} title="Edit">
                                  <Pencil size={12} />
                                </button>
                              </Tooltip>
                              <Tooltip label="Hapus">
                                <button onClick={() => deleteLocation(l)} disabled={deletingLId === l.id} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }} title="Hapus">
                                  {deletingLId === l.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                                </button>
                              </Tooltip>
                              <Tooltip label="Lihat detail">
                                <button onClick={() => setExpandedLocId(expandedLocId === l.id ? null : l.id)} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }} title="Lihat detail">
                                  <ChevronRight size={13} style={{ transform: expandedLocId === l.id ? 'rotate(90deg)' : undefined, transition: 'transform 0.15s' }} />
                                </button>
                              </Tooltip>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="font-bold text-sm leading-snug" style={{ color: 'var(--text-primary)' }}>{l.name}</p>
                            {l.code && (
                              <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded"
                                style={{ background: 'var(--surface-2)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                                {l.code}
                              </span>
                            )}
                            {l.isActive === false
                                ? <span className="badge badge-gray" style={{ fontSize: 10, padding: '1px 6px' }}>Nonaktif</span>
                                : <span className="badge badge-green" style={{ fontSize: 10, padding: '1px 6px' }}>Aktif</span>}
                            {l.waGroup && (
                              <span className="badge badge-green" title={`Grup WA: ${l.waGroup}`} style={{ fontSize: 10, padding: '1px 6px', gap: 3 }}>
                                <MessageCircle size={10} /> Grup WA
                              </span>
                            )}
                          </div>
                          {l.contactName && (
                            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{l.contactName}</p>
                          )}
                          {l.contactPhone && (
                            <div className="flex items-center gap-1 mt-1">
                              <Phone size={10} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                              <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>{l.contactPhone}</p>
                            </div>
                          )}
                          {l.address && (
                            <div className="flex items-center gap-1 mt-1">
                              <MapPin size={10} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                              <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>{l.address}</p>
                            </div>
                          )}
                          {l.note && (
                            <div className="flex items-start gap-1 mt-1">
                              <StickyNote size={10} style={{ color: 'var(--text-muted)', flexShrink: 0, marginTop: 2 }} />
                              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{l.note}</p>
                            </div>
                          )}
                          <div className="mt-3 pt-3.5" style={{ borderTop: '1px solid var(--border-2)' }}>
                            <LocationStatTiles dense stockQty={totalQty} stockValue={totalValue} stats={locationStatsFor(l.id)} />
                          </div>
                          </div>
                          {expandedLocId === l.id && <LocationDetail l={l} />}
                          {auditHistoryId === l.id && <RecordHistoryPanel creds={creds} entity="consignment" entityId={l.id} />}
                        </div>
                      );
                    })}
                  </div>
                )}

                <Pagination total={filteredLocations.length} safePage={safeLocationPage} totalPages={totalLocationPages}
                  pageSize={locationPageSize} onPageSize={n => { setLocationPageSize(n); resetLocationPage(); }}
                  onGoPage={goLocationPage} unit="lokasi" />
              </>
            )}
          </div>
        )}

        {/* ════ KIRIM STOK ═════════════════════════════════════ */}
        {subTab === 'kirim' && (shipmentsLoading && shipments.length === 0) && <PageLoader />}
        {subTab === 'kirim' && !(shipmentsLoading && shipments.length === 0) && (
          <div className="p-4 lg:p-6 animate-fade-up space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {PERIOD_OPTIONS.map(p => (
                <button key={p.id} onClick={() => { setShipmentPeriod(p.id); resetShipmentPage(); }}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold transition-all"
                  style={shipmentPeriod === p.id ? { background: 'linear-gradient(135deg,#E8821A,#C96018)', color: 'white' } : { background: 'var(--surface-2)', color: 'var(--text-muted)' }}>
                  {p.label}
                </button>
              ))}
              {shipmentPeriod === 'custom' && (
                <div className="flex items-center gap-2">
                  <DateInput value={shipmentCustomFrom} onChange={v => { setShipmentCustomFrom(v); resetShipmentPage(); }} height={36} />
                  <span className="text-xs" style={{ color: 'var(--text-muted)' }}>s/d</span>
                  <DateInput value={shipmentCustomTo} onChange={v => { setShipmentCustomTo(v); resetShipmentPage(); }} height={36} />
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
              {shipments.length > 0 && (
                <div className="flex-shrink-0 w-full sm:w-[170px]" aria-label="Filter status kirim stok">
                <FilterSelect searchable={false} height={HEADER_BTN_H} value={shipmentStatusFilter}
                  onChange={v => { setShipmentStatusFilter(v as typeof shipmentStatusFilter); resetShipmentPage(); }}
                  options={[
                    { value: 'semua', label: 'Semua status', count: shipments.length },
                    { value: 'draft', label: 'Draft', count: shipments.filter(x => shipmentStatusOf(x) === 'draft').length },
                    { value: 'approved', label: 'Approved', count: shipments.filter(x => shipmentStatusOf(x) === 'approved').length },
                    { value: 'ditolak', label: 'Ditolak', count: shipments.filter(x => shipmentStatusOf(x) === 'ditolak').length },
                  ]} />
                </div>
              )}
              {shipments.length > 0 && (
                <div className="relative flex-1 min-w-0 w-full sm:min-w-[220px]">
                  <Search size={14} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
                  <input
                    value={shipmentSearch}
                    onChange={e => { setShipmentSearch(e.target.value); resetShipmentPage(); }}
                    className="input text-sm w-full"
                    style={{ paddingLeft: 38, height: HEADER_BTN_H }}
                    placeholder="Cari lokasi, produk, atau catatan…"
                  />
                </div>
              )}
              <div className="flex items-center gap-2 justify-end flex-shrink-0 w-full sm:w-auto">
                <Tooltip label="Unduh Template">
                  <button onClick={downloadShipmentTemplate} aria-label="Unduh Template" className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                    <ExcelIcon size={14} />
                  </button>
                </Tooltip>
                <Tooltip label={importingShipments ? 'Mengimpor…' : 'Upload Excel'}>
                  <button onClick={() => importShipmentFileRef.current?.click()} disabled={importingShipments} aria-label="Upload Excel" className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                    {importingShipments ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                  </button>
                </Tooltip>
                <input ref={importShipmentFileRef} type="file" accept=".xlsx,.xls" className="hidden"
                  onChange={e => { const f = e.target.files?.[0]; if (f) importShipmentsFromExcel(f); e.target.value = ''; }} />
                {shipments.length > 0 && (
                  <Tooltip label="Export Excel">
                    <button onClick={() => exportShipmentsExcel(filteredShipments, 'sesuai filter')} disabled={exportingShipments} aria-label="Export Excel"
                      className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                      {exportingShipments ? <Loader2 size={14} className="animate-spin" /> : <ExcelIcon size={14} />}
                    </button>
                  </Tooltip>
                )}
                {shipments.length > 0 && (
                  <Tooltip label="Export PDF">
                    <button onClick={() => exportShipmentsPDF(filteredShipments, 'sesuai filter')} disabled={exportingShipmentsPdf} aria-label="Export PDF"
                      className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                      {exportingShipmentsPdf ? <Loader2 size={14} className="animate-spin" /> : <PdfIcon size={14} />}
                    </button>
                  </Tooltip>
                )}
                {shipments.length > 0 && <ViewToggle mode={shipmentView} onChange={setShipmentView} height={HEADER_BTN_H} />}
                <button aria-label="Tambah Kirim" onClick={openCreateSend} className="btn-primary text-xs flex-shrink-0" style={{ height: HEADER_BTN_H }}>
                  <Plus size={13} /> <span className="hidden sm:inline">Tambah Kirim</span>
                </button>
              </div>
            </div>

            {shipmentsLoading && shipments.length === 0 ? (
              <PageLoader compact />
            ) : shipments.length === 0 ? (
              <EmptyAddCard label="Kirim Stok Titip" onClick={openCreateSend} />
            ) : (
              <>
                {paginatedShipments.length > 0 && (
                    <div className="flex items-center gap-3 px-4 py-2.5 card" style={{ borderColor: 'var(--border-2)', background: 'var(--surface-2)' }}>
                      <Checkbox
                        checked={paginatedShipments.every(s => selectedShipments.has(s.id))}
                        indeterminate={paginatedShipments.some(s => selectedShipments.has(s.id)) && !paginatedShipments.every(s => selectedShipments.has(s.id))}
                        onChange={togglePageAllShipments}
                        label={finderShip ? 'Pilih semua di halaman ini' : undefined}
                      />
                      <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                        {selectedShipments.size > 0 ? `${selectedShipments.size} dipilih` : `${paginatedShipments.length} pengiriman di halaman ini`}
                      </span>
                    </div>
                  )}

                  {paginatedShipments.length === 0 ? (
                    <div className="card py-12 text-center">
                      <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Tidak ada riwayat yang cocok.</p>
                    </div>
                  ) : finderShip ? (
                    <FinderList label="Daftar pengiriman stok titip" style={finderShip} rows={paginatedShipments} rowKey={s => s.id} columns={shipColumns}
                      rowState={s => ({ selected: selectedShipments.has(s.id) || highlightedShipmentId === s.id })}
                      detail={s => auditHistoryId === s.id ? <RecordHistoryPanel creds={creds} entity="consignment" entityId={s.id} /> : null} />
                  ) : shipmentView === 'table' ? (
                    <div className="card overflow-hidden divide-y divide-[var(--border-2)]" style={{ borderColor: 'var(--border-2)' }}>
                      {paginatedShipments.map((s, i) => {
                        const isSelected = selectedShipments.has(s.id);
                        const num = (safeShipmentPage - 1) * (Number.isFinite(shipmentPageSize) ? shipmentPageSize : 0) + i + 1;
                        return (
                          <div key={s.id} ref={el => { shipmentRowRefs.current[s.id] = el; }}>
                          <div className="flex items-start gap-3 px-4 py-3"
                            style={{ transition: 'background-color 0.6s ease', background: highlightedShipmentId === s.id ? 'var(--accent-bg)' : isSelected ? 'rgba(212,105,30,0.05)' : undefined }}>
                            <span className="pt-0.5 w-6 text-xs font-bold text-right flex-shrink-0 tabular" style={{ color: 'var(--text-muted)' }}>{num}</span>
                            <div className="pt-0.5"><Checkbox checked={isSelected} onChange={() => toggleSelectShipment(s.id)} /></div>
                            <LocationLogo location={locations.find(l => l.id === s.locationId) ?? { name: s.locationName }} size={32} />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{s.locationName}</p>
                                  {renderShipmentStatusBadge(s)}
                                  {locations.find(l => l.id === s.locationId)?.code && (
                                    <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded"
                                      style={{ background: 'var(--surface-2)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                                      {locations.find(l => l.id === s.locationId)?.code}
                                    </span>
                                  )}
                                </div>
                                <span className="text-sm font-bold tabular" style={{ color: 'var(--accent)' }}>
                                  {formatRp(s.items.reduce((sum, it) => sum + it.subtotal, 0))}
                                </span>
                              </div>
                              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{formatDate(s.createdAt?.seconds)} · {s.items.reduce((sum, it) => sum + it.qty, 0)} pcs</p>
                              <p className="text-xs mt-1.5" style={{ color: 'var(--text-secondary)' }}>
                                {s.items.map(it => `${it.productName} (${it.qty} pcs)`).join(', ')}
                              </p>
                              <ShipmentExtraCostNote s={s} />
                              {s.note && (
                                <p className="text-xs mt-1 italic" style={{ color: 'var(--text-muted)' }}>&ldquo;{s.note}&rdquo;</p>
                              )}
                              {renderShipmentExtra(s)}
                            </div>
                            <div className="flex items-center gap-1 flex-shrink-0">
                              {renderShipmentActions(s)}
                            </div>
                          </div>
                          {auditHistoryId === s.id && <RecordHistoryPanel creds={creds} entity="consignment" entityId={s.id} />}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {paginatedShipments.map((s) => {
                        const isSelected = selectedShipments.has(s.id);
                        return (
                          <div key={s.id} ref={el => { shipmentRowRefs.current[s.id] = el; }}>
                          <div className="card overflow-hidden p-4"
                            style={{ transition: 'background-color 0.6s ease', background: highlightedShipmentId === s.id ? 'var(--accent-bg)' : undefined, outline: isSelected ? '2px solid var(--accent)' : undefined, outlineOffset: -2 }}>
                            <div className="flex items-center gap-2 mb-1">
                              <Checkbox checked={isSelected} onChange={() => toggleSelectShipment(s.id)} />
                              <LocationLogo location={locations.find(l => l.id === s.locationId) ?? { name: s.locationName }} size={32} />
                              <p className="text-sm font-bold truncate flex-1 min-w-0" style={{ color: 'var(--text-primary)' }}>{s.locationName}</p>
                              {renderShipmentStatusBadge(s)}
                              {locations.find(l => l.id === s.locationId)?.code && (
                                <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded flex-shrink-0"
                                  style={{ background: 'var(--surface-2)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                                  {locations.find(l => l.id === s.locationId)?.code}
                                </span>
                              )}
                              <div className="flex items-center gap-1 flex-shrink-0">
                                {renderShipmentActions(s)}
                              </div>
                            </div>
                            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{formatDate(s.createdAt?.seconds)}</p>
                            <p className="text-xs mt-2" style={{ color: 'var(--text-secondary)' }}>
                              {s.items.map(it => `${it.productName} (${it.qty} pcs)`).join(', ')}
                            </p>
                            {s.note && (
                              <p className="text-xs mt-1 italic" style={{ color: 'var(--text-muted)' }}>&ldquo;{s.note}&rdquo;</p>
                            )}
                            {renderShipmentExtra(s)}
                            <div className="flex items-center justify-between mt-3 pt-2.5" style={{ borderTop: '1px solid var(--border-2)' }}>
                              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Total item</span>
                              <span className="text-sm font-bold tabular" style={{ color: 'var(--text-primary)' }}>
                                {s.items.reduce((sum, it) => sum + it.qty, 0)} pcs
                              </span>
                            </div>
                            <div className="flex items-center justify-between mt-1.5">
                              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Total nilai titip</span>
                              <span className="text-sm font-bold tabular" style={{ color: 'var(--accent)' }}>
                                {formatRp(s.items.reduce((sum, it) => sum + it.subtotal, 0))}
                              </span>
                            </div>
                            {(s.extraCosts?.length ?? 0) > 0 && (
                              <div className="flex items-center justify-between mt-1.5" title={extraCostBreakdownText(s.extraCosts ?? [])}>
                                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                                  Biaya tambahan {shipmentStatusOf(s) === 'approved' ? '(pengeluaran)' : '(dicatat saat approve)'}
                                </span>
                                <span className="text-sm font-bold tabular" style={{ color: 'var(--danger)' }}>{formatRp(totalExtraCosts(s.extraCosts ?? []))}</span>
                              </div>
                            )}
                          </div>
                          {auditHistoryId === s.id && <RecordHistoryPanel creds={creds} entity="consignment" entityId={s.id} />}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <Pagination total={filteredShipments.length} safePage={safeShipmentPage} totalPages={totalShipmentPages}
                    pageSize={shipmentPageSize} onPageSize={n => { setShipmentPageSize(n); resetShipmentPage(); }}
                    onGoPage={goShipmentPage} unit="pengiriman" />
              </>
            )}
          </div>
        )}

        {/* ════ REKAP HARIAN ═══════════════════════════════════ */}
        {subTab === 'rekap' && (recapsLoading && recaps.length === 0) && <PageLoader />}
        {subTab === 'rekap' && !(recapsLoading && recaps.length === 0) && (
          <div className="p-4 lg:p-6 animate-fade-up space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {PERIOD_OPTIONS.map(p => (
                <button key={p.id} onClick={() => { setRecapPeriod(p.id); resetRecapPage(); }}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold transition-all"
                  style={recapPeriod === p.id ? { background: 'linear-gradient(135deg,#E8821A,#C96018)', color: 'white' } : { background: 'var(--surface-2)', color: 'var(--text-muted)' }}>
                  {p.label}
                </button>
              ))}
              {recapPeriod === 'custom' && (
                <div className="flex items-center gap-2">
                  <DateInput value={recapCustomFrom} onChange={v => { setRecapCustomFrom(v); resetRecapPage(); }} height={36} />
                  <span className="text-xs" style={{ color: 'var(--text-muted)' }}>s/d</span>
                  <DateInput value={recapCustomTo} onChange={v => { setRecapCustomTo(v); resetRecapPage(); }} height={36} />
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
              {recaps.length > 0 && (
                <div className="relative flex-1 min-w-0">
                  <Search size={14} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
                  <input
                    value={recapSearch}
                    onChange={e => { setRecapSearch(e.target.value); setSelectedRecaps(new Set()); resetRecapPage(); }}
                    className="input text-sm w-full"
                    style={{ paddingLeft: 38, height: HEADER_BTN_H }}
                    placeholder="Cari lokasi, produk, atau catatan…"
                  />
                </div>
              )}
              <div className="flex items-center justify-between gap-2 flex-wrap w-full sm:w-auto">
              {recaps.length > 0 && (
                <button aria-pressed={recapOnlyBelumLunas} aria-label="Belum lunas"
                  onClick={() => { setRecapOnlyBelumLunas(v => !v); setSelectedRecaps(new Set()); resetRecapPage(); }}
                  className="px-3 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 flex-shrink-0"
                  style={{
                    height: HEADER_BTN_H,
                    background: recapOnlyBelumLunas ? 'linear-gradient(135deg,#E8821A,#C96018)' : 'var(--surface-2)',
                    color: recapOnlyBelumLunas ? 'white' : 'var(--text-muted)',
                  }}
                >
                  <AlertTriangle size={14} /> <span className="hidden sm:inline">Belum Lunas</span>
                </button>
              )}
              {recaps.length > 0 && (
                <select value={recapBillingFilter} aria-label="Filter status tagih"
                  onChange={e => { setRecapBillingFilter(e.target.value as typeof recapBillingFilter); setSelectedRecaps(new Set()); resetRecapPage(); }}
                  className="input text-xs font-bold flex-shrink-0" style={{ height: HEADER_BTN_H, width: 'auto', paddingTop: 0, paddingBottom: 0 }}>
                  <option value="semua">Semua status tagih</option>
                  <option value="ditagihkan">Ditagihkan</option>
                  <option value="belum_ditagih">Belum ditagih</option>
                </select>
              )}
              <div className="flex items-center gap-2 justify-end flex-shrink-0">
                <Tooltip label="Unduh Template">
                  <button onClick={downloadRecapTemplate} aria-label="Unduh Template" className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                    <ExcelIcon size={14} />
                  </button>
                </Tooltip>
                <Tooltip label={importingRecaps ? 'Mengimpor…' : 'Upload Excel'}>
                  <button onClick={() => importRecapFileRef.current?.click()} disabled={importingRecaps} aria-label="Upload Excel" className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                    {importingRecaps ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                  </button>
                </Tooltip>
                <input ref={importRecapFileRef} type="file" accept=".xlsx,.xls" className="hidden"
                  onChange={e => { const f = e.target.files?.[0]; if (f) importRecapsFromExcel(f); e.target.value = ''; }} />
                {recaps.length > 0 && (
                  <Tooltip label="Export Excel">
                    <button onClick={() => exportRecapsExcel(filteredRecaps, 'sesuai filter')} disabled={exportingRecaps} aria-label="Export Excel"
                      className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                      {exportingRecaps ? <Loader2 size={14} className="animate-spin" /> : <ExcelIcon size={14} />}
                    </button>
                  </Tooltip>
                )}
                {recaps.length > 0 && (
                  <Tooltip label="Export PDF">
                    <button onClick={() => exportRecapsPDF(filteredRecaps, 'sesuai filter')} disabled={exportingRecapsPdf} aria-label="Export PDF"
                      className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
                      {exportingRecapsPdf ? <Loader2 size={14} className="animate-spin" /> : <PdfIcon size={14} />}
                    </button>
                  </Tooltip>
                )}
                {recaps.length > 0 && <ViewToggle mode={recapView} onChange={setRecapView} height={HEADER_BTN_H} />}
                <button aria-label="Tambah Rekap" onClick={openCreateRecap} className="btn-primary text-xs flex-shrink-0" style={{ height: HEADER_BTN_H }}>
                  <Plus size={13} /> <span className="hidden sm:inline">Tambah Rekap</span>
                </button>
              </div>
              </div>
            </div>

            {recapsLoading && recaps.length === 0 ? (
              <PageLoader compact />
            ) : recaps.length === 0 ? (
              <EmptyAddCard label="Catat Rekap Harian" onClick={openCreateRecap} />
            ) : (
              <>
                {paginatedRecaps.length > 0 && (
                    <div className="flex items-center gap-3 px-4 py-2.5 card" style={{ borderColor: 'var(--border-2)', background: 'var(--surface-2)' }}>
                      <Checkbox
                        checked={paginatedRecaps.every(r => selectedRecaps.has(r.id))}
                        indeterminate={paginatedRecaps.some(r => selectedRecaps.has(r.id)) && !paginatedRecaps.every(r => selectedRecaps.has(r.id))}
                        onChange={togglePageAllRecaps}
                        label={finderRecap ? 'Pilih semua di halaman ini' : undefined}
                      />
                      <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                        {selectedRecapRows.length > 0 ? `${selectedRecapRows.length} dipilih` : `${paginatedRecaps.length} rekap di halaman ini`}
                      </span>
                    </div>
                  )}

                  {paginatedRecaps.length === 0 ? (
                    <div className="card py-12 text-center">
                      <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Tidak ada riwayat yang cocok.</p>
                    </div>
                  ) : finderRecap ? (
                    <FinderList label="Daftar rekap harian" style={finderRecap} rows={paginatedRecaps} rowKey={r => r.id} columns={recapColumns}
                      rowState={r => ({ selected: selectedRecaps.has(r.id) || highlightedRecapId === r.id })}
                      detail={r => auditHistoryId === r.id ? <RecordHistoryPanel creds={creds} entity="consignment" entityId={r.id} /> : null} />
                  ) : recapView === 'table' ? (
                    <div className="card overflow-hidden divide-y divide-[var(--border-2)]" style={{ borderColor: 'var(--border-2)' }}>
                      {paginatedRecaps.map((r, i) => {
                        const isSelected = selectedRecaps.has(r.id);
                        const num = (safeRecapPage - 1) * (Number.isFinite(recapPageSize) ? recapPageSize : 0) + i + 1;
                        return (
                          <div key={r.id} ref={el => { recapRowRefs.current[r.id] = el; }}>
                          <div className="flex items-start gap-3 px-4 py-3"
                            style={{ transition: 'background-color 0.6s ease', background: highlightedRecapId === r.id ? 'var(--accent-bg)' : isSelected ? 'rgba(212,105,30,0.05)' : undefined }}>
                            <span className="pt-0.5 w-6 text-xs font-bold text-right flex-shrink-0 tabular" style={{ color: 'var(--text-muted)' }}>{num}</span>
                            <div className="pt-0.5"><Checkbox checked={isSelected} onChange={() => toggleSelectRecap(r.id)} /></div>
                            <LocationLogo location={locations.find(l => l.id === r.locationId) ?? { name: r.locationName }} size={32} />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{r.locationName}</p>
                                  {locations.find(l => l.id === r.locationId)?.code && (
                                    <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded"
                                      style={{ background: 'var(--surface-2)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                                      {locations.find(l => l.id === r.locationId)?.code}
                                    </span>
                                  )}
                                  {recapStatusBadge(r)}
                                  {r.totalReject > 0 && <span className="badge badge-red" style={{ gap: 4 }}><Ban size={9} /> {r.totalReject} pcs reject</span>}
                                </div>
                                <div className="flex items-center gap-2 flex-shrink-0">
                                  <span className="text-sm font-bold tabular" style={{ color: r.paymentState === 'sebagian' ? 'var(--warning, #D97706)' : 'var(--success)' }}>{formatRp(r.paymentStatus === 'belum_lunas' && r.remaining !== undefined ? r.remaining : r.totalRevenue)}</span>
                                  {r.paymentStatus === 'belum_lunas' && can('edit') && (
                                    <button onClick={() => setPayRecap(r)}
                                      className="btn-ghost px-2.5 py-1 text-xs font-semibold" style={{ color: 'var(--success)' }}>
                                      Bayar
                                    </button>
                                  )}
                                  {recapBillingLink(r, 'btn-ghost px-2.5 py-1 text-xs font-semibold')}
                                </div>
                              </div>
                              {r.paymentState === 'sebagian' && (
                                <p className="text-[11px] mt-0.5 text-right tabular" style={{ color: 'var(--text-muted)' }}>
                                  dibayar {formatRp(r.paidAmount ?? 0)} dari {formatRp(r.totalRevenue)} · sisa piutang
                                </p>
                              )}
                              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                                {formatDate(r.createdAt?.seconds)} · {r.totalSold} pcs terjual{r.totalRetur > 0 ? ` · ${r.totalRetur} pcs retur` : ''}{r.totalReject > 0 ? ` · ${r.totalReject} pcs reject` : ''}
                                {r.warehouseName ? ` · ke ${r.warehouseName}` : ''}
                              </p>
                              <p className="text-xs mt-1.5" style={{ color: 'var(--text-secondary)' }}>
                                {r.items.map(it => `${it.productName} (jual ${it.qtySold}${it.qtyRetur > 0 ? `, retur ${it.qtyRetur}` : ''}${it.qtyReject > 0 ? `, reject ${it.qtyReject}` : ''})`).join(', ')}
                              </p>
                              {r.note && (
                                <p className="text-xs mt-1 italic" style={{ color: 'var(--text-muted)' }}>&ldquo;{r.note}&rdquo;</p>
                              )}
                            </div>
                            <div className="flex items-center gap-1 flex-shrink-0">
                              <Tooltip label="Cetak Rekap PDF">
                                <button onClick={() => printRecapNota(r)} disabled={printingRecapId === r.id} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }} title="Cetak Rekap PDF">
                                  {printingRecapId === r.id ? <Loader2 size={12} className="animate-spin" /> : <PdfIcon size={12} />}
                                </button>
                              </Tooltip>
                              {r.paymentStatus === 'belum_lunas' && (
                                <Tooltip label="Kirim Reminder via WhatsApp">
                                  <button onClick={() => sendRecapWhatsApp(r)} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }} title="Kirim Reminder via WhatsApp">
                                    <MessageCircle size={12} />
                                  </button>
                                </Tooltip>
                              )}
                              <RecordHistoryButton open={auditHistoryId === r.id} onToggle={() => toggleAuditHistory(r.id)} />
                              <Tooltip label="Edit">
                                <button onClick={() => openEditRecap(r)} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }} title="Edit">
                                  <Pencil size={12} />
                                </button>
                              </Tooltip>
                              <Tooltip label="Hapus">
                                <button onClick={() => deleteRecap(r)} disabled={deletingRecapId === r.id} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }} title="Hapus">
                                  {deletingRecapId === r.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                                </button>
                              </Tooltip>
                              {recapDetailButton(r)}
                            </div>
                          </div>
                          {auditHistoryId === r.id && <RecordHistoryPanel creds={creds} entity="consignment" entityId={r.id} />}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {paginatedRecaps.map((r) => {
                        const isSelected = selectedRecaps.has(r.id);
                        return (
                          <div key={r.id} ref={el => { recapRowRefs.current[r.id] = el; }}>
                          <div className="card overflow-hidden p-4"
                            style={{ transition: 'background-color 0.6s ease', background: highlightedRecapId === r.id ? 'var(--accent-bg)' : undefined, outline: isSelected ? '2px solid var(--accent)' : undefined, outlineOffset: -2 }}>
                            <div className="flex items-center gap-2 mb-1">
                              <Checkbox checked={isSelected} onChange={() => toggleSelectRecap(r.id)} />
                              <LocationLogo location={locations.find(l => l.id === r.locationId) ?? { name: r.locationName }} size={32} />
                              <p className="text-sm font-bold truncate flex-1 min-w-0" style={{ color: 'var(--text-primary)' }}>{r.locationName}</p>
                              {locations.find(l => l.id === r.locationId)?.code && (
                                <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded flex-shrink-0"
                                  style={{ background: 'var(--surface-2)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                                  {locations.find(l => l.id === r.locationId)?.code}
                                </span>
                              )}
                              {recapStatusBadge(r, 'flex-shrink-0')}
                              {r.totalReject > 0 && <span className="badge badge-red flex-shrink-0" style={{ gap: 4 }}><Ban size={9} /> {r.totalReject} pcs reject</span>}
                              <div className="flex items-center gap-1 flex-shrink-0">
                                <Tooltip label="Cetak Rekap PDF">
                                  <button onClick={() => printRecapNota(r)} disabled={printingRecapId === r.id} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }} title="Cetak Rekap PDF">
                                    {printingRecapId === r.id ? <Loader2 size={12} className="animate-spin" /> : <PdfIcon size={12} />}
                                  </button>
                                </Tooltip>
                                {r.paymentStatus === 'belum_lunas' && (
                                  <Tooltip label="Kirim Reminder via WhatsApp">
                                    <button onClick={() => sendRecapWhatsApp(r)} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }} title="Kirim Reminder via WhatsApp">
                                      <MessageCircle size={12} />
                                    </button>
                                  </Tooltip>
                                )}
                                <RecordHistoryButton open={auditHistoryId === r.id} onToggle={() => toggleAuditHistory(r.id)} />
                                <Tooltip label="Edit">
                                  <button onClick={() => openEditRecap(r)} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }} title="Edit">
                                    <Pencil size={12} />
                                  </button>
                                </Tooltip>
                                <Tooltip label="Hapus">
                                  <button onClick={() => deleteRecap(r)} disabled={deletingRecapId === r.id} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }} title="Hapus">
                                    {deletingRecapId === r.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                                  </button>
                                </Tooltip>
                              </div>
                            </div>
                            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                              {formatDate(r.createdAt?.seconds)} · {r.totalSold} pcs terjual{r.totalRetur > 0 ? ` · ${r.totalRetur} pcs retur` : ''}{r.totalReject > 0 ? ` · ${r.totalReject} pcs reject` : ''}
                              {r.warehouseName ? ` · ke ${r.warehouseName}` : ''}
                            </p>
                            <p className="text-xs mt-2" style={{ color: 'var(--text-secondary)' }}>
                              {r.items.map(it => `${it.productName} (jual ${it.qtySold}${it.qtyRetur > 0 ? `, retur ${it.qtyRetur}` : ''}${it.qtyReject > 0 ? `, reject ${it.qtyReject}` : ''})`).join(', ')}
                            </p>
                            <div className="flex items-center justify-between mt-3 pt-2.5" style={{ borderTop: '1px solid var(--border-2)' }}>
                              <div className="min-w-0">
                                <span className="text-sm font-bold tabular" style={{ color: r.paymentState === 'sebagian' ? 'var(--warning, #D97706)' : 'var(--success)' }}>{formatRp(r.paymentStatus === 'belum_lunas' && r.remaining !== undefined ? r.remaining : r.totalRevenue)}</span>
                                {r.paymentState === 'sebagian' && (
                                  <p className="text-[11px] tabular" style={{ color: 'var(--text-muted)' }}>sisa · dibayar {formatRp(r.paidAmount ?? 0)} dari {formatRp(r.totalRevenue)}</p>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 flex-shrink-0">
                                {r.paymentStatus === 'belum_lunas' && can('edit') && (
                                  <button onClick={() => setPayRecap(r)} className="btn-ghost px-2.5 py-1 text-xs font-semibold" style={{ color: 'var(--success)' }}>
                                    Bayar
                                  </button>
                                )}
                                {recapBillingLink(r, 'btn-ghost px-2.5 py-1 text-xs font-semibold')}
                                {recapDetailButton(r)}
                              </div>
                            </div>
                          </div>
                          {auditHistoryId === r.id && <RecordHistoryPanel creds={creds} entity="consignment" entityId={r.id} />}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <Pagination total={filteredRecaps.length} safePage={safeRecapPage} totalPages={totalRecapPages}
                    pageSize={recapPageSize} onPageSize={n => { setRecapPageSize(n); resetRecapPage(); }}
                    onGoPage={goRecapPage} unit="rekap" />
              </>
            )}
          </div>
        )}

        {/* ════ PIUTANG MITRA ══════════════════════════════════ */}
        {subTab === 'piutang' && (
          <MitraReceivablesPanel creds={creds} canEdit={can('edit')} onChanged={async () => { bumpMitra({ wallets: true }); await loadRecaps(); refetchBalances(); }} />
        )}
      </div>

      {showLForm && (
        <Modal onClose={() => !savingL && setShowLForm(false)} className="modal-sm">
          <div className="modal-accent" />
          <span className="modal-handle" />
          <div className="modal-header">
            <div className="modal-header-left">
              <div className="modal-icon"><Store size={17} /></div>
              <div>
                <p className="modal-title">{editingL ? 'Edit Lokasi' : 'Tambah Lokasi Baru'}</p>
                <p className="modal-subtitle">{editingL ? 'Perbarui informasi lokasi' : 'Isi detail lapak/UMKM mitra'}</p>
              </div>
            </div>
            <Tooltip label="Tutup">
              <button onClick={() => setShowLForm(false)} className="modal-close" aria-label="Tutup"><X size={14} /></button>
            </Tooltip>
          </div>
          <div className="modal-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="flex items-center gap-3">
                <ImageUploadBox
                  src={lForm.logoUrl}
                  alt={lForm.name || 'Logo mitra'}
                  uploading={logoUploading}
                  onSelect={f => uploadLocationLogo(f)}
                  onRemove={() => setLForm({ ...lForm, logoUrl: '' })}
                  icon={<Store size={18} />}
                  fit="contain"
                  size={56}
                  emptyText="Logo"
                />
                <Field label="Nama Lokasi" required style={{ flex: 1 }}>
                  <input type="text" value={lForm.name} onChange={e => setLForm({ ...lForm, name: e.target.value })}
                    placeholder="cth: Warung Bu Yanti" autoFocus className="input" />
                </Field>
              </div>
              <Field label={<>Kode {editingL ? '(opsional)' : '(otomatis)'}</>} style={{ width: 110, flexShrink: 0 }}>
                <input type="text" value={lForm.code} onChange={e => setLForm({ ...lForm, code: e.target.value })}
                  placeholder="MTR001" className="input" readOnly={!editingL}
                  style={!editingL ? { background: 'var(--surface-2)', color: 'var(--text-muted)', cursor: 'not-allowed' } : undefined} />
              </Field>
              <Field label="Nama Kontak">
                <input type="text" value={lForm.contactName} onChange={e => setLForm({ ...lForm, contactName: e.target.value })}
                  placeholder="cth: Bu Yanti" className="input" />
              </Field>
              <Field label="Telepon">
                <input type="tel" value={lForm.contactPhone} onChange={e => setLForm({ ...lForm, contactPhone: e.target.value })}
                  placeholder="cth: 08123456789" className="input" />
              </Field>
              <Field label="Alamat">
                <input type="text" value={lForm.address} onChange={e => setLForm({ ...lForm, address: e.target.value })}
                  placeholder="cth: Jl. Melati No. 3" className="input" />
              </Field>
              <Field label="Catatan">
                <textarea rows={3} value={lForm.note} onChange={e => setLForm({ ...lForm, note: e.target.value })}
                  placeholder="Catatan tambahan (opsional)" className="input resize-none" />
              </Field>
              <div>
                <label className="field-label">Crew / Anggota</label>
                <div className="space-y-2">
                  {lForm.members.map((m, i) => (
                    <div key={i} className="flex gap-2 items-center">
                      <input type="text" value={m.name} placeholder="Nama" className="input" style={{ flex: 1, minWidth: 0 }}
                        onChange={e => setLForm({ ...lForm, members: lForm.members.map((x, j) => j === i ? { ...x, name: e.target.value } : x) })} />
                      <input type="tel" value={m.phone} placeholder="No. HP" className="input" style={{ flex: 1, minWidth: 0 }}
                        onChange={e => setLForm({ ...lForm, members: lForm.members.map((x, j) => j === i ? { ...x, phone: e.target.value } : x) })} />
                      <Tooltip label="Hapus anggota">
                        <button type="button" aria-label="Hapus anggota" onClick={() => setLForm({ ...lForm, members: lForm.members.filter((_, j) => j !== i) })}
                          className="flex items-center justify-center flex-shrink-0"
                          style={{ width: 42, height: 42, borderRadius: 10, border: '1.5px solid var(--border)', background: 'var(--surface-2)', color: 'var(--danger)', cursor: 'pointer' }}>
                          <Trash2 size={15} />
                        </button>
                      </Tooltip>
                    </div>
                  ))}
                  <button type="button" onClick={() => setLForm({ ...lForm, members: [...lForm.members, { name: '', phone: '' }] })}
                    className="w-full text-[13px] font-bold flex items-center justify-center gap-1.5" style={{ height: 42, borderRadius: 10, color: 'var(--accent)', background: 'transparent', border: '1.5px dashed var(--accent-light)', cursor: 'pointer' }}>
                    <Plus size={14} /> Tambah anggota
                  </button>
                </div>
              </div>
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input type="checkbox" checked={lForm.isActive} onChange={e => setLForm({ ...lForm, isActive: e.target.checked })} style={{ marginTop: 3 }} />
                <span>
                  <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Mitra aktif</span>
                  <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Nonaktif = tidak muncul di pilihan Kirim Stok & Rekap. Riwayat dan laporannya tetap ada.
                  </span>
                </span>
              </label>
            </div>
          </div>
          <div className="modal-footer">
            <button onClick={() => setShowLForm(false)} className="btn-ghost" style={{ flex: 1, justifyContent: 'center', padding: '10px 0' }}>
              Batal
            </button>
            <button onClick={saveLocation} disabled={savingL || !lForm.name.trim()} className="btn-primary" style={{ flex: 2, justifyContent: 'center', padding: '10px 0' }}>
              {savingL ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
              {savingL ? 'Menyimpan…' : editingL ? 'Simpan Perubahan' : 'Tambah Lokasi'}
            </button>
          </div>
        </Modal>
      )}

      {showSendForm && (
        <Modal onClose={() => !sending && setShowSendForm(false)} className="modal-lg">
          <div className="modal-accent" />
          <span className="modal-handle" />
          <div className="modal-header">
            <div className="modal-header-left">
              <div className="modal-icon"><Send size={17} /></div>
              <div>
                <p className="modal-title">{editingShipment ? (shipmentStatusOf(editingShipment) === 'draft' ? 'Edit Draft Kirim Stok' : 'Edit Kirim Stok') : 'Draft Kirim Stok'}</p>
                <p className="modal-subtitle">
                  {editingShipment && shipmentStatusOf(editingShipment) === 'approved'
                    ? 'Stok gudang & stok toko berkurang, stok titip di lokasi bertambah'
                    : can('approve') ? 'Simpan sebagai draft, atau Simpan & Approve agar stok langsung berpindah' : 'Disimpan sebagai draft — stok baru berubah setelah di-approve'}
                </p>
              </div>
            </div>
            <Tooltip label="Tutup">
              <button onClick={() => setShowSendForm(false)} className="modal-close" aria-label="Tutup"><X size={14} /></button>
            </Tooltip>
          </div>
          <div className="modal-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Lokasi Tujuan" required>
                  <SearchSelect value={sendLocationId} onChange={setSendLocationId} options={locationOptionsFor(sendLocationId)}
                    placeholder="– Pilih Lokasi –" searchPlaceholder="Cari lokasi…" />
                </Field>
                <div>
                  <label className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Warehouse size={11} /> Gudang Asal <span style={{ color: 'var(--danger)' }}>*</span>
                  </label>
                  <SearchSelect value={sendWarehouseId} onChange={setSendWarehouseId}
                    options={warehouses.map(w => ({ value: w.id, label: w.name }))}
                    placeholder="– Pilih Gudang –" searchPlaceholder="Cari gudang…" />
                </div>
                <Field label="Tanggal &amp; Jam Kirim">
                  <DateTimeInput value={sendDate} onChange={setSendDate} />
                </Field>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="field-label" style={{ marginBottom: 0 }}>Produk Dikirim</label>
                  <button onClick={() => setShowSendScanner(true)} type="button"
                    className="flex items-center gap-1 text-xs font-bold" style={{ color: 'var(--accent)' }}>
                    <ScanLine size={13} /> Scan Produk
                  </button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
                  {sendRows.map((row, i) => {
                    const qty = parseFloat(row.qty) || 0;
                    const harga = parseFloat(row.hargaTitip) || 0;
                    return (
                      <div key={i} className="p-3 rounded-xl" style={{ border: '1px solid var(--border-2)' }}>
                        <div className="flex items-center gap-2 mb-2">
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <SearchSelect value={row.productId} onChange={id => updateSendRow(i, { productId: id })}
                              options={sendProductOptions} placeholder="– Produk –" searchPlaceholder="Cari produk…" />
                          </div>
                          <Tooltip label="Hapus baris">
                            <button onClick={() => removeSendRow(i)} disabled={sendRows.length === 1}
                              className="btn-ghost p-2 disabled:opacity-30 flex-shrink-0" style={{ color: 'var(--danger)' }} title="Hapus baris">
                              <X size={14} />
                            </button>
                          </Tooltip>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label style={fieldLabel}>Qty (pcs)</label>
                            <input type="number" inputMode="numeric" min="0" value={row.qty} onChange={e => updateSendRow(i, { qty: e.target.value })}
                              placeholder="0" className="input" />
                          </div>
                          <div>
                            <label style={fieldLabel}>Harga Titip</label>
                            <NumberInput value={row.hargaTitip} onChange={raw => updateSendRow(i, { hargaTitip: raw })}
                              placeholder="0" style={{ textAlign: 'right' }} />
                          </div>
                        </div>
                        {row.productId && (() => {
                          if (!sendWarehouseId) return <p className="text-[11px] mt-2" style={{ color: 'var(--text-muted)' }}>Pilih gudang asal untuk melihat stok.</p>;
                          const a = sendAvailableOf(row.productId);
                          if (!a) return <p className="text-[11px] mt-2" style={{ color: 'var(--text-muted)' }}>Memuat stok gudang…</p>;
                          const used = sendQtyByProduct[row.productId] ?? 0;
                          const sisa = a.available - used;
                          const dup = sendRows.filter(r => r.productId === row.productId).length > 1;
                          return (
                            <div className="flex items-center justify-between gap-2 flex-wrap mt-2 px-2.5 py-1.5 rounded-lg text-[11px] tabular"
                              style={{ background: sisa < 0 ? 'var(--danger-bg)' : 'var(--surface-2)' }}>
                              <span style={{ color: 'var(--text-muted)' }}>
                                Stok tersedia <b style={{ color: 'var(--text-primary)' }}>{a.available} pcs</b>
                                {a.draftQty > 0 && <> = stok {a.limitedByStore ? 'toko' : 'gudang'} {a.stock} − draft lain {a.draftQty}</>}
                                {a.limitedByStore && <> (gudang {a.wsQty}, dibatasi stok toko)</>}
                              </span>
                              <span style={{ color: sisa < 0 ? 'var(--danger)' : sisa === 0 ? 'var(--accent-dark)' : 'var(--success)' }}>
                                {sisa < 0 ? <>Kurang <b>{-sisa} pcs</b></> : <>Sisa setelah kirim <b>{sisa} pcs</b></>}
                                {dup && <span style={{ color: 'var(--text-muted)' }}> · gabungan {used} pcs dari beberapa baris</span>}
                              </span>
                            </div>
                          );
                        })()}
                        {qty > 0 && harga > 0 && (
                          <p className="text-xs tabular mt-2" style={{ color: 'var(--text-muted)' }}>Subtotal: {formatRp(qty * harga)}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
                <button onClick={addSendRow} className="flex items-center gap-1 text-xs font-bold mt-2.5" style={{ color: 'var(--accent)' }}>
                  <Plus size={12} /> Tambah Baris Produk
                </button>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="field-label" style={{ marginBottom: 0 }}>Biaya Tambahan (Jastip / Admin / Lain-lain)</label>
                  {sendExtraTotal > 0 && <span className="text-xs font-bold tabular" style={{ color: 'var(--danger)' }}>{formatRp(sendExtraTotal)}</span>}
                </div>
                <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
                  Dicatat sebagai <b>Pengeluaran</b> dari dompet yang dipilih saat pengiriman di-approve. Tidak mengubah harga titip per pcs maupun Total Nilai Titip.
                </p>
                {sendExtraCosts.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
                    {sendExtraCosts.map((row, i) => {
                      const incomplete = extraCostRowFilled(row) && !extraCostRowValid(row);
                      return (
                        <div key={i} className="p-3 rounded-xl" style={{ border: `1px solid ${incomplete ? 'var(--danger)' : 'var(--border-2)'}` }}>
                          <div className="flex items-center gap-2 mb-2">
                            <div className="flex gap-1 flex-wrap" role="radiogroup" aria-label={`Jenis biaya baris ${i + 1}`} style={{ flex: 1, minWidth: 0 }}>
                              {SHIPMENT_EXTRA_COST_TYPE_ORDER.map(t => (
                                <button key={t} type="button" role="radio" aria-checked={row.type === t} onClick={() => updateExtraCostRow(i, { type: t })}
                                  className="px-2.5 py-1 rounded-lg text-xs font-bold"
                                  style={row.type === t ? { background: 'var(--accent)', color: '#fff' } : { background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
                                  {SHIPMENT_EXTRA_COST_TYPES[t].label}
                                </button>
                              ))}
                            </div>
                            <Tooltip label="Hapus biaya">
                              <button type="button" onClick={() => removeExtraCostRow(i)} className="btn-ghost p-2 flex-shrink-0" style={{ color: 'var(--danger)' }} aria-label={`Hapus biaya baris ${i + 1}`}>
                                <X size={14} />
                              </button>
                            </Tooltip>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label style={fieldLabel}>Dompet <span style={{ color: 'var(--danger)' }}>*</span></label>
                              <SearchSelect value={row.walletId} onChange={id => updateExtraCostRow(i, { walletId: id })}
                                options={extraCostWalletOptions(row.walletId)} placeholder="– Pilih Dompet –" searchPlaceholder="Cari dompet…" />
                            </div>
                            <div>
                              <label style={fieldLabel}>Nominal</label>
                              <NumberInput value={row.amount} onChange={raw => updateExtraCostRow(i, { amount: raw })} placeholder="0" style={{ textAlign: 'right' }} />
                            </div>
                          </div>
                          <div className="mt-2">
                            <label style={fieldLabel}>Keterangan{row.type === 'lain' ? <span style={{ color: 'var(--danger)' }}> *</span> : ' (opsional)'}</label>
                            <input value={row.label} maxLength={100} onChange={e => updateExtraCostRow(i, { label: e.target.value })}
                              placeholder={row.type === 'jastip' ? 'Mis. nama kurir / jasa titip' : row.type === 'admin' ? 'Mis. admin transfer, admin aplikasi' : 'Mis. parkir, bensin, bongkar muat'} className="input" />
                          </div>
                          {incomplete && (
                            <p className="text-[11px] mt-1.5" style={{ color: 'var(--danger)' }}>
                              {!row.walletId ? 'Pilih dompet pembayarannya dulu.' : 'Isi keterangan untuk Biaya Lain-lain.'}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                {sendExtraCosts.length < SHIPMENT_EXTRA_COST_MAX_ROWS && (
                  <button type="button" onClick={addExtraCostRow} className="flex items-center gap-1 text-xs font-bold mt-2.5" style={{ color: 'var(--accent)' }}>
                    <Plus size={12} /> Tambah Biaya
                  </button>
                )}
              </div>

              <Field label="Urutan Pengiriman (opsional)">
                <input type="number" inputMode="numeric" min={1} max={999} step={1} value={sendSeq} onChange={e => setSendSeq(e.target.value)} placeholder="Mis. 1 = dikirim pertama" className="input" />
              </Field>

              <Field label="Catatan">
                <textarea rows={4} value={sendNote} onChange={e => setSendNote(e.target.value)} placeholder="Catatan tambahan (opsional)" className="input" style={{ resize: 'vertical' }} />
              </Field>

              {sendShortProducts.length > 0 && (
                <div className="flex items-start gap-2 px-4 py-2.5 rounded-xl text-xs" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>
                  <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
                  <span>
                    Qty melebihi stok yang tersedia (setelah dikurangi draft lain): <b>{sendShortProducts.map(pid => products.find(p => p.id === pid)?.name ?? pid).join(', ')}</b>.
                    {' '}Draft tetap bisa disimpan, tetapi stok perlu ditambah dulu agar semua draft bisa di-approve.
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between px-4 py-3 rounded-xl" style={{ background: 'var(--accent-bg)' }}>
                <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Total Item</span>
                <span className="text-lg font-extrabold tabular" style={{ color: 'var(--text-primary)' }}>{sendTotalQty} pcs</span>
              </div>
              <div className="flex items-center justify-between px-4 py-3 rounded-xl" style={{ background: 'var(--accent-bg)' }}>
                <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Total Nilai Titip</span>
                <span className="text-lg font-extrabold tabular" style={{ color: 'var(--accent)' }}>{formatRp(sendTotal)}</span>
              </div>
              {sendExtraTotal > 0 && (
                <div className="px-4 py-3 rounded-xl" style={{ background: 'var(--danger-bg)' }}>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Biaya Tambahan (Pengeluaran)</span>
                    <span className="text-lg font-extrabold tabular" style={{ color: 'var(--danger)' }}>{formatRp(sendExtraTotal)}</span>
                  </div>
                  <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>Terpisah dari Total Nilai Titip — tidak ditagihkan ke mitra.</p>
                </div>
              )}
            </div>
          </div>
          <div className="modal-footer">
            <button onClick={() => setShowSendForm(false)} className="btn-ghost" style={{ flex: 1, justifyContent: 'center', padding: '10px 0' }}>
              Batal
            </button>
            <button onClick={() => submitSend()} disabled={sending || !canSubmitSend} className={can('approve') && (!editingShipment || shipmentStatusOf(editingShipment) === 'draft') ? 'btn-ghost' : 'btn-primary'} style={{ flex: 2, justifyContent: 'center', padding: '10px 0' }}>
              {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              {sending ? 'Menyimpan…' : editingShipment ? 'Simpan Perubahan' : 'Simpan Draft'}
            </button>
            {can('approve') && (!editingShipment || shipmentStatusOf(editingShipment) === 'draft') && (
              <button onClick={() => submitSend(true)} disabled={sending || !canSubmitSend} className="btn-primary" style={{ flex: 2, justifyContent: 'center', padding: '10px 0' }}>
                {sending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                {sending ? 'Memproses…' : 'Simpan & Approve'}
              </button>
            )}
          </div>
        </Modal>
      )}

      {rejectTarget && (
        <Modal onClose={() => !rejecting && setRejectTarget(null)} className="modal-sm">
          <div className="modal-accent" />
          <span className="modal-handle" />
          <div className="modal-header">
            <div className="modal-header-left">
              <div className="modal-icon"><CircleX size={17} /></div>
              <div>
                <p className="modal-title">Tolak Pengiriman</p>
                <p className="modal-subtitle">{rejectTarget.locationName} · penolakan bersifat final</p>
              </div>
            </div>
            <Tooltip label="Tutup">
              <button onClick={() => setRejectTarget(null)} disabled={rejecting} className="modal-close" aria-label="Tutup"><X size={14} /></button>
            </Tooltip>
          </div>
          <div className="modal-body">
            <Field label="Alasan penolakan" required>
              <textarea rows={4} value={rejectReason} onChange={e => setRejectReason(e.target.value)} maxLength={500}
                placeholder="Mis. qty salah, lokasi tidak sesuai…" className="input" style={{ resize: 'vertical' }} autoFocus />
            </Field>
          </div>
          <div className="modal-footer">
            <button onClick={() => setRejectTarget(null)} disabled={rejecting} className="btn-ghost" style={{ flex: 1, justifyContent: 'center', padding: '10px 0' }}>Batal</button>
            <button onClick={submitReject} disabled={rejecting || !rejectReason.trim()} className="btn-primary" style={{ flex: 2, justifyContent: 'center', padding: '10px 0', background: 'var(--danger)' }}>
              {rejecting ? <Loader2 size={14} className="animate-spin" /> : <CircleX size={14} />}
              {rejecting ? 'Menolak…' : 'Tolak Pengiriman'}
            </button>
          </div>
        </Modal>
      )}

      {showSendScanner && (
        <BarcodeScannerModal
          title="Scan Produk Kirim"
          subtitle="Setiap QR yang terbaca menambah qty 1 pcs"
          onDetect={handleSendScan}
          onClose={() => setShowSendScanner(false)}
        />
      )}

      {payRecap && (
        <RecapPaymentDialog
          creds={creds}
          recap={{ id: payRecap.id, locationName: payRecap.locationName, total: payRecap.totalRevenue, remaining: payRecap.remaining ?? (payRecap.paymentStatus === 'belum_lunas' ? payRecap.totalRevenue : 0), walletId: payRecap.walletId ?? null }}
          canEdit={can('edit')}
          onClose={() => setPayRecap(null)}
          onDone={async () => { bumpMitra({ wallets: true }); await loadRecaps(); refetchBalances(); }}
        />
      )}

      {showBulkMarkLunasRecaps && (
        <Modal onClose={() => !bulkMarkingLunasRecaps && setShowBulkMarkLunasRecaps(false)} className="modal-sm">
          <div className="modal-accent" />
          <span className="modal-handle" />
          <div className="modal-header">
            <div className="modal-header-left">
              <div className="modal-icon"><PackageCheck size={17} /></div>
              <div>
                <p className="modal-title">Tandai Lunas</p>
                <p className="modal-subtitle">{belumLunasSelectedRecaps.length} rekap terpilih</p>
              </div>
            </div>
            <Tooltip label="Tutup"><button onClick={() => setShowBulkMarkLunasRecaps(false)} className="modal-close" aria-label="Tutup"><X size={14} /></button></Tooltip>
          </div>
          <Field label="Uang masuk ke dompet mana?" required className="modal-body">
            <SearchSelect value={bulkMarkLunasWalletId} onChange={setBulkMarkLunasWalletId}
              options={walletOptions} placeholder="– Pilih Dompet –" searchPlaceholder="Cari dompet…" />
            {bulkMarkLunasWalletId && (
              <p className="text-[11px] mt-1.5" style={{ color: 'var(--text-muted)' }}>
                Saldo saat ini: {balanceText(walletBalances, bulkMarkLunasWalletId)}
              </p>
            )}
          </Field>
          <div className="modal-footer">
            <button onClick={() => setShowBulkMarkLunasRecaps(false)} className="btn-ghost" style={{ flex: 1, justifyContent: 'center', padding: '10px 0' }}>
              Batal
            </button>
            <button onClick={confirmBulkMarkRecapsLunas} disabled={!bulkMarkLunasWalletId || bulkMarkingLunasRecaps}
              className="btn-primary" style={{ flex: 2, justifyContent: 'center', padding: '10px 0' }}>
              {bulkMarkingLunasRecaps ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              Tandai Lunas ({belumLunasSelectedRecaps.length})
            </button>
          </div>
        </Modal>
      )}

      {showRecapForm && (
        <Modal onClose={() => !submittingRecap && setShowRecapForm(false)} className="modal-lg">
          <div className="modal-accent" />
          <span className="modal-handle" />
          <div className="modal-header">
            <div className="modal-header-left">
              <div className="modal-icon"><ClipboardList size={17} /></div>
              <div>
                <p className="modal-title">{editingRecap ? 'Edit Rekap Harian' : 'Rekap Harian'}</p>
                <p className="modal-subtitle">Catat qty terjual & retur — sisanya tetap tertahan di lokasi</p>
              </div>
            </div>
            <Tooltip label="Tutup">
              <button onClick={() => setShowRecapForm(false)} className="modal-close" aria-label="Tutup"><X size={14} /></button>
            </Tooltip>
          </div>
          <div className="modal-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Lokasi" required>
                  <SearchSelect value={recapLocationId} disabled={!!editingRecap}
                    onChange={id => { setRecapLocationId(id); loadRecapStock(id); }}
                    options={locationOptionsFor(recapLocationId)} placeholder="– Pilih Lokasi –" searchPlaceholder="Cari lokasi…" />
                </Field>
                <Field label="Tanggal &amp; Jam">
                  <DateTimeInput value={recapDate} onChange={setRecapDate} />
                </Field>
              </div>

              {recapLocationId && (
                recapStockLoading ? (
                  <PageLoader compact />
                ) : recapStock.length === 0 ? (
                  <p className="text-xs text-center py-6" style={{ color: 'var(--text-muted)' }}>Tidak ada stok titip di lokasi ini.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1 p-0.5 rounded-lg" style={{ background: 'var(--surface-2)' }}>
                        {(['sold', 'retur', 'reject'] as const).map(mode => (
                          <button key={mode} type="button" onClick={() => setRecapScanMode(mode)}
                            className="text-[11px] font-bold px-2 py-1 rounded-md" style={{
                              background: recapScanMode === mode ? 'var(--accent)' : 'transparent',
                              color: recapScanMode === mode ? '#fff' : 'var(--text-muted)',
                            }}>
                            {recapScanModeLabel[mode]}
                          </button>
                        ))}
                      </div>
                      <button onClick={() => setShowRecapScanner(true)} type="button"
                        className="flex items-center gap-1 text-xs font-bold" style={{ color: 'var(--accent)' }}>
                        <ScanLine size={13} /> Scan Produk
                      </button>
                    </div>
                    {recapRows.map(({ item, sold, sisa, exceeds }) => (
                      <div key={item.productId} className="p-3 rounded-xl" style={{ border: '1px solid var(--border-2)' }}>
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <p className="text-sm font-bold flex-1 min-w-0 truncate" style={{ color: 'var(--text-primary)' }}>{item.productName}</p>
                          <span className="text-xs tabular flex-shrink-0" style={{ color: 'var(--text-muted)' }}>
                            Stok di lokasi: {item.stockQty} pcs · {formatRp(item.hargaTitip)}/pcs
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label style={fieldLabel}>Qty Terjual</label>
                            <input type="number" inputMode="numeric" min="0" value={recapInputs[item.productId]?.sold ?? ''}
                              onChange={e => setRecapInputs(prev => ({ ...prev, [item.productId]: { sold: e.target.value, retur: prev[item.productId]?.retur ?? '', reject: prev[item.productId]?.reject ?? '' } }))}
                              placeholder="0" className="input" />
                          </div>
                          <div>
                            <label style={fieldLabel}>Qty Retur</label>
                            <input type="number" inputMode="numeric" min="0" value={recapInputs[item.productId]?.retur ?? ''}
                              onChange={e => setRecapInputs(prev => ({ ...prev, [item.productId]: { sold: prev[item.productId]?.sold ?? '', retur: e.target.value, reject: prev[item.productId]?.reject ?? '' } }))}
                              placeholder="0" className="input" />
                          </div>
                          <div>
                            <label style={fieldLabel}>Qty Reject</label>
                            <input type="number" inputMode="numeric" min="0" value={recapInputs[item.productId]?.reject ?? ''}
                              onChange={e => setRecapInputs(prev => ({ ...prev, [item.productId]: { sold: prev[item.productId]?.sold ?? '', retur: prev[item.productId]?.retur ?? '', reject: e.target.value } }))}
                              placeholder="0" className="input" />
                          </div>
                        </div>
                        <p className="text-xs mt-2 tabular" style={{ color: exceeds ? 'var(--danger)' : 'var(--text-muted)' }}>
                          {exceeds
                            ? `Melebihi stok di lokasi (tersedia ${item.stockQty} pcs)`
                            : `Sisa tetap di lokasi: ${sisa} pcs${sold > 0 ? ` · Pendapatan: ${formatRp(sold * item.hargaTitip)}` : ''}`}
                        </p>
                      </div>
                    ))}
                  </div>
                )
              )}

              {recapNeedsWarehouse && (
                <div>
                  <label style={{ ...fieldLabel, display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Warehouse size={11} /> Gudang Tujuan Retur/Reject <span style={{ color: 'var(--danger)' }}>*</span>
                  </label>
                  <SearchSelect value={recapWarehouseId} onChange={setRecapWarehouseId}
                    options={warehouses.map(w => ({ value: w.id, label: w.name }))}
                    placeholder="– Pilih Gudang –" searchPlaceholder="Cari gudang…" />
                  <p className="text-[11px] mt-1.5" style={{ color: 'var(--text-muted)' }}>
                    Retur (kondisi baik) menambah stok jual di gudang ini. Reject (rusak/tidak layak jual) hanya tercatat sebagai kerugian, tidak menambah stok jual.
                  </p>
                </div>
              )}

              <Field label="Catatan">
                <textarea rows={3} value={recapNote} onChange={e => setRecapNote(e.target.value)} placeholder="cth: kemasan penyok, expired, komplain pelanggan…" className="input" style={{ resize: 'vertical' }} />
                <p className="text-[11px] mt-1.5" style={{ color: 'var(--text-muted)' }}>
                  Dipakai juga sebagai keterangan retur/reject di riwayat &amp; catatan gudang.
                </p>
              </Field>

              {recapLocationId && recapStock.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="field-label" style={{ marginBottom: 0 }}>Biaya Lain-lain <span className="font-normal" style={{ color: 'var(--text-muted)' }}>(opsional)</span></label>
                    <button type="button" onClick={() => setRecapOtherCosts(prev => [...prev, { label: '', amount: '' }])}
                      className="flex items-center gap-1 text-xs font-bold" style={{ color: 'var(--accent)' }}>
                      <Plus size={13} /> Tambah Biaya
                    </button>
                  </div>
                  {recapOtherCosts.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {recapOtherCosts.map((c, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <input type="text" value={c.label} placeholder="cth: Biaya admin, ongkir…" className="input" style={{ flex: 2 }}
                            onChange={e => setRecapOtherCosts(prev => prev.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} />
                          <NumberInput value={c.amount} placeholder="Rp 0" className="input" style={{ flex: 1, textAlign: 'right' }}
                            onChange={raw => setRecapOtherCosts(prev => prev.map((x, j) => j === i ? { ...x, amount: raw } : x))} />
                          <button type="button" onClick={() => setRecapOtherCosts(prev => prev.filter((_, j) => j !== i))}
                            className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: 'var(--surface-2)', color: 'var(--danger)' }} title="Hapus biaya">
                            <X size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="text-[11px] mt-1.5" style={{ color: recapCostsExceed ? 'var(--danger)' : 'var(--text-muted)' }}>
                    {recapCostsExceed ? 'Biaya lain-lain melebihi pendapatan rekap.' : 'Biaya ini memotong jumlah rekap (yang masuk ke dompet & laporan keuangan).'}
                  </p>
                </div>
              )}

              <div>
                <label className="field-label">Status Pembayaran</label>
                <div className="flex rounded-xl overflow-hidden border" style={{ borderColor: 'var(--border)' }}>
                  {(['lunas', 'belum_lunas'] as const).map(s => (
                    <button key={s} type="button" onClick={() => setRecapPaymentStatus(s)} disabled={!!editingRecap?.hasPayments}
                      className="flex-1 px-3.5 py-2.5 text-xs font-bold transition-all"
                      style={recapPaymentStatus === s ? { background: 'linear-gradient(135deg,#E8821A,#C96018)', color: 'white' } : { color: 'var(--text-muted)' }}>
                      {s === 'lunas' ? 'Lunas' : 'Belum Lunas'}
                    </button>
                  ))}
                </div>
                {recapPaymentStatus === 'belum_lunas' && (
                  <p className="text-[11px] mt-1.5" style={{ color: 'var(--text-muted)' }}>
                    Uang baru ikut dihitung sebagai pendapatan di Laporan Keuangan saat mitra membayar — bisa dicicil lewat tombol Bayar di daftar rekap.
                  </p>
                )}
                {editingRecap?.hasPayments && (
                  <p className="text-[11px] mt-1.5 font-semibold" style={{ color: 'var(--danger)' }}>
                    Rekap ini sudah punya pembayaran/cicilan: barang, qty, dan biaya lain-lain terkunci (hanya catatan, tanggal, dan jatuh tempo yang bisa diubah). Batalkan pembayarannya dulu bila perlu mengubahnya.
                  </p>
                )}
              </div>

              {recapPaymentStatus === 'lunas' && (
                <Field label="Dompet" required>
                  <SearchSelect value={recapWalletId} onChange={setRecapWalletId}
                    options={walletOptions} placeholder="– Pilih Dompet –" searchPlaceholder="Cari dompet…" />
                  {recapWalletId && (
                    <p className="text-[11px] mt-1.5" style={{ color: 'var(--text-muted)' }}>
                      Saldo saat ini: {balanceText(walletBalances, recapWalletId)}
                    </p>
                  )}
                </Field>
              )}

              {recapTotalRevenue > 0 && (
                <div className="px-4 py-3 rounded-xl" style={{ background: 'var(--success-bg)' }}>
                  {recapTotalOtherCosts > 0 && (
                    <div className="text-xs tabular mb-2" style={{ color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <div className="flex justify-between"><span>Pendapatan kotor</span><span>{formatRp(recapTotalRevenue)}</span></div>
                      {recapOtherCostsClean.map((c, i) => (
                        <div key={i} className="flex justify-between"><span>− {c.label || 'Biaya lain'}</span><span>{formatRp(c.amount)}</span></div>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{recapTotalOtherCosts > 0 ? 'Total Setelah Biaya' : 'Total Pendapatan'}</span>
                    <span className="text-lg font-extrabold tabular" style={{ color: recapCostsExceed ? 'var(--danger)' : 'var(--success)' }}>{formatRp(recapNetRevenue)}</span>
                  </div>
                </div>
              )}

              {recapHasExceeds && (
                <p className="text-xs flex items-center gap-1.5 px-3 py-2 rounded-xl" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>
                  <AlertTriangle size={12} /> Ada qty yang melebihi stok di lokasi — periksa kembali sebelum simpan.
                </p>
              )}
            </div>
          </div>
          <div className="modal-footer">
            <button onClick={() => setShowRecapForm(false)} className="btn-ghost" style={{ flex: 1, justifyContent: 'center', padding: '10px 0' }}>
              Batal
            </button>
            <button onClick={submitRecap} disabled={submittingRecap || !canSubmitRecap} className="btn-primary" style={{ flex: 2, justifyContent: 'center', padding: '10px 0' }}>
              {submittingRecap ? <Loader2 size={14} className="animate-spin" /> : <ClipboardList size={14} />}
              {submittingRecap ? 'Menyimpan…' : editingRecap ? 'Simpan Perubahan' : 'Simpan Rekap'}
            </button>
          </div>
        </Modal>
      )}

      {showRecapScanner && (
        <BarcodeScannerModal
          title="Scan Produk Rekap"
          subtitle={`Setiap QR yang terbaca menambah qty ${recapScanModeLabel[recapScanMode]} +1`}
          onDetect={handleRecapScan}
          onClose={() => setShowRecapScanner(false)}
          headerExtra={
            <div className="flex items-center justify-center gap-1 p-0.5 rounded-lg" style={{ background: 'var(--surface-2)' }}>
              {(['sold', 'retur', 'reject'] as const).map(mode => (
                <button key={mode} type="button" onClick={() => setRecapScanMode(mode)}
                  className="text-[11px] font-bold px-2.5 py-1.5 rounded-md" style={{
                    background: recapScanMode === mode ? 'var(--accent)' : 'transparent',
                    color: recapScanMode === mode ? '#fff' : 'var(--text-muted)',
                  }}>
                  {recapScanModeLabel[mode]}
                </button>
              ))}
            </div>
          }
        />
      )}

      {/* ════ ANALITIK ═══════════════════════════════════════ */}
      {subTab === 'analitik' && (
        <div className="p-4 lg:p-6 animate-fade-up">
          <ConsignmentAnalyticsSection
            data={analyticsData}
            loading={analyticsLoading}
            period={analyticsPeriod}
            customFrom={analyticsCustomFrom}
            customTo={analyticsCustomTo}
            onPeriodChange={setAnalyticsPeriod}
            onCustomFromChange={setAnalyticsCustomFrom}
            onCustomToChange={setAnalyticsCustomTo}
            onNavigateLocation={() => setSubTab('lokasi')}
            creds={creds}
          />
        </div>
      )}

      {historyLocation && (
        <Modal onClose={closeLocationHistory} className="modal-lg">
          <div className="modal-accent" />
          <span className="modal-handle" />
          <div className="modal-header">
            <div className="modal-header-left">
              <div className="modal-icon"><History size={17} /></div>
              <div>
                <p className="modal-title">Riwayat {historyLocation.name}</p>
                <p className="modal-subtitle">
                  {[historyLocation.contactName, historyLocation.contactPhone].filter(Boolean).join(' · ') || 'Riwayat kirim & rekap lokasi ini'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <Tooltip label="Export Excel">
                <button onClick={exportHistoryExcel} disabled={exportingHistoryExcel || historyLoading} className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
                  {exportingHistoryExcel ? <Loader2 size={14} className="animate-spin" /> : <ExcelIcon size={14} />}
                </button>
              </Tooltip>
              <Tooltip label="Kirim Invoice via WhatsApp">
                <button aria-label="Kirim Invoice via WhatsApp" onClick={() => openInvoiceDialog('wa')} disabled={historyLoading} className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
                  <MessageCircle size={14} />
                </button>
              </Tooltip>
              <Tooltip label="Invoice Tagihan">
                <button aria-label="Invoice Tagihan" onClick={() => openInvoiceDialog('pdf')} disabled={exportingInvoice || historyLoading} className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
                  {exportingInvoice ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />}
                </button>
              </Tooltip>
              <Tooltip label="Export PDF">
                <button onClick={exportHistoryPdf} disabled={exportingHistoryPdf || historyLoading} className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
                  {exportingHistoryPdf ? <Loader2 size={14} className="animate-spin" /> : <PdfIcon size={14} />}
                </button>
              </Tooltip>
              <Tooltip label="Tutup">
                <button onClick={closeLocationHistory} className="modal-close" aria-label="Tutup"><X size={14} /></button>
              </Tooltip>
            </div>
          </div>
          <div className="modal-body">
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>Periode:</span>
              <DateInput value={invoiceFrom} onChange={setInvoiceFrom} height={32} style={{ width: 150, flexShrink: 0 }} />
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>s/d</span>
              <DateInput value={invoiceTo} onChange={setInvoiceTo} height={32} style={{ width: 150, flexShrink: 0 }} />
              {(invoiceFrom || invoiceTo) && (
                <button onClick={() => { setInvoiceFrom(''); setInvoiceTo(''); }} style={{ fontSize: 11, color: 'var(--text-secondary)', textDecoration: 'underline' }}>Semua</button>
              )}
              <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>(kosong = seluruh riwayat · berlaku untuk layar, PDF, Excel & invoice)</span>
            </div>
            {historyLoading ? (
              <PageLoader compact />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="p-3 rounded-xl" style={{ background: 'var(--surface-2)' }}>
                    <p className="text-[10px] font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>Stok Saat Ini</p>
                    <p className="text-sm font-bold tabular mt-0.5" style={{ color: 'var(--accent)' }}>
                      {locationStockTotals(historyLocation.id).qty} pcs
                    </p>
                  </div>
                  <div className="p-3 rounded-xl" style={{ background: 'var(--surface-2)' }}>
                    <p className="text-[10px] font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>Total Dikirim</p>
                    <p className="text-sm font-bold tabular mt-0.5" style={{ color: 'var(--text-primary)' }}>{formatRp(historyTotalKirim)}</p>
                  </div>
                  <div className="p-3 rounded-xl" style={{ background: 'var(--success-bg)' }}>
                    <p className="text-[10px] font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>Total Pendapatan</p>
                    <p className="text-sm font-bold tabular mt-0.5" style={{ color: 'var(--success)' }}>{formatRp(historyTotalRevenue)}</p>
                  </div>
                  <div className="p-3 rounded-xl" style={{ background: 'var(--surface-2)' }}>
                    <p className="text-[10px] font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>Jual / Retur / Reject</p>
                    <p className="text-sm font-bold tabular mt-0.5" style={{ color: 'var(--text-primary)' }}>
                      {historyTotalSold} / {historyTotalRetur} / {historyTotalReject}
                    </p>
                  </div>
                </div>

                {historyBelumLunas > 0 && (
                  <p className="text-xs flex items-center gap-1.5 px-3 py-2 rounded-xl" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>
                    <AlertTriangle size={12} /> {historyBelumLunas} rekap belum lunas di lokasi ini.
                  </p>
                )}

                <div>
                  <p className="text-xs font-bold uppercase tracking-wider mb-2 flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
                    <Clock size={11} /> Linimasa ({historyTimeline.length})
                  </p>
                  {historyTimeline.length === 0 ? (
                    <p className="text-xs text-center py-8" style={{ color: 'var(--text-muted)' }}>Belum ada riwayat untuk lokasi ini.</p>
                  ) : (
                    <div className="card overflow-hidden divide-y divide-[var(--border-2)]" style={{ borderColor: 'var(--border-2)' }}>
                      {historyTimeline.map(entry => entry.kind === 'kirim' ? (
                        <div key={`s-${entry.shipment.id}`} className="px-4 py-3">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="badge badge-blue" style={{ gap: 4 }}><Send size={10} /> Kirim</span>
                            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{formatDate(entry.shipment.createdAt?.seconds)}</p>
                            <span className="text-sm font-bold tabular ml-auto" style={{ color: 'var(--accent)' }}>
                              {formatRp(entry.shipment.items.reduce((s, it) => s + it.subtotal, 0))}
                            </span>
                          </div>
                          <p className="text-xs mt-1.5" style={{ color: 'var(--text-secondary)' }}>
                            {entry.shipment.items.map(it => `${it.productName} (${it.qty} pcs)`).join(', ')}
                          </p>
                        </div>
                      ) : (
                        <div key={`r-${entry.recap.id}`} className="px-4 py-3">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="badge badge-green" style={{ gap: 4 }}><ClipboardList size={10} /> Rekap</span>
                            {entry.recap.paymentStatus === 'belum_lunas' && <span className="badge badge-amber">Belum Lunas</span>}
                            {isRecapBilled(entry.recap) && <span className="badge badge-purple" title={entry.recap.invoice!.note || undefined}><Receipt size={9} /> {entry.recap.invoice!.no} · {formatInvoiceDate(entry.recap.invoice!.date)}</span>}
                            {entry.recap.totalReject > 0 && <span className="badge badge-red" style={{ gap: 4 }}><Ban size={9} /> {entry.recap.totalReject} pcs reject</span>}
                            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{formatDate(entry.recap.createdAt?.seconds)}</p>
                            <span className="text-sm font-bold tabular ml-auto" style={{ color: 'var(--success)' }}>
                              {formatRp(entry.recap.totalRevenue)}
                            </span>
                          </div>
                          <p className="text-xs mt-1.5" style={{ color: 'var(--text-secondary)' }}>
                            {entry.recap.items.map(it => `${it.productName} (jual ${it.qtySold}${it.qtyRetur > 0 ? `, retur ${it.qtyRetur}` : ''}${it.qtyReject > 0 ? `, reject ${it.qtyReject}` : ''})`).join(', ')}
                          </p>
                          {entry.recap.warehouseName && (
                            <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>Retur/reject ke gudang: {entry.recap.warehouseName}</p>
                          )}
                          {entry.recap.note && (
                            <p className="text-xs mt-1 italic" style={{ color: 'var(--text-muted)' }}>&ldquo;{entry.recap.note}&rdquo;</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
          <div className="modal-footer">
            <button onClick={closeLocationHistory} className="btn-ghost" style={{ flex: 1, justifyContent: 'center', padding: '10px 0' }}>
              Tutup
            </button>
          </div>
        </Modal>
      )}

      {/* Dialog Ditagihkan/Invoice dirender SETELAH modal riwayat lokasi (Modal tanpa portal: urutan DOM = lapisan). */}
      {billingDialog && (
        <RecapBillingDialog
          creds={creds} title={billingDialog.title} subtitle={billingDialog.subtitle}
          recaps={billingDialog.recaps} actions={billingDialog.actions} period={billingDialog.period}
          locations={locations.map(l => ({ id: l.id, name: l.name, code: l.code }))}
          onClose={() => setBillingDialog(null)} onSaved={onBillingSaved}
        />
      )}

      {/* Bulk action bar — Lokasi */}
      {subTab === 'lokasi' && selectedLocations.size > 0 && (
        <div className="fixed bottom-20 lg:bottom-6 z-40 bulk-action-bar">
          <div className="flex items-center gap-2 sm:gap-3 px-4 sm:px-5 py-3 rounded-2xl shadow-xl overflow-x-auto no-scrollbar animate-fade-up"
            style={{ background: 'var(--text-primary)', color: '#fff', boxShadow: '0 8px 32px rgba(0,0,0,0.22)' }}>
            <span className="text-sm font-bold flex-shrink-0 whitespace-nowrap">{selectedLocations.size} dipilih</span>
            <div className="w-px h-4 rounded-full flex-shrink-0" style={{ background: 'rgba(255,255,255,0.2)' }} />
            <button onClick={sendLocationStockWhatsApp}
              className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-xl transition-colors flex-shrink-0 whitespace-nowrap"
              style={{ background: 'rgba(255,255,255,0.12)', color: '#fff' }} title="Kirim sisa stok di mitra terpilih ke WhatsApp toko">
              <MessageCircle size={13} />
              WA Stok
            </button>
            <button onClick={() => exportLocationsExcel(locations.filter(l => selectedLocations.has(l.id)), 'terpilih')} disabled={exportingLocations}
              className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-xl transition-colors flex-shrink-0 whitespace-nowrap"
              style={{ background: 'rgba(255,255,255,0.12)', color: '#fff' }}>
              {exportingLocations ? <Loader2 size={13} className="animate-spin" /> : <ExcelIcon size={13} />}
              Excel
            </button>
            <button onClick={() => exportLocationsPDF(locations.filter(l => selectedLocations.has(l.id)), 'terpilih')} disabled={exportingLocationsPdf}
              className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-xl transition-colors flex-shrink-0 whitespace-nowrap"
              style={{ background: 'rgba(255,255,255,0.12)', color: '#fff' }}>
              {exportingLocationsPdf ? <Loader2 size={13} className="animate-spin" /> : <PdfIcon size={13} />}
              PDF
            </button>
            <button onClick={bulkDeleteLocations} disabled={bulkDeletingLocations}
              className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-xl transition-colors disabled:opacity-40 flex-shrink-0 whitespace-nowrap"
              style={{ background: 'var(--danger)', color: '#fff' }}>
              {bulkDeletingLocations ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
              Hapus
            </button>
            <button onClick={() => setSelectedLocations(new Set())} className="text-xs font-medium opacity-60 hover:opacity-100 transition-opacity flex-shrink-0 whitespace-nowrap px-1">
              Batal
            </button>
          </div>
        </div>
      )}

      {/* Bulk action bar — Riwayat Kirim */}
      {subTab === 'kirim' && selectedShipments.size > 0 && (
        <div className="fixed bottom-20 lg:bottom-6 z-40 bulk-action-bar">
          <div className="flex items-center gap-2 sm:gap-3 px-4 sm:px-5 py-3 rounded-2xl shadow-xl overflow-x-auto no-scrollbar animate-fade-up"
            style={{ background: 'var(--text-primary)', color: '#fff', boxShadow: '0 8px 32px rgba(0,0,0,0.22)' }}>
            <span className="text-sm font-bold flex-shrink-0 whitespace-nowrap">{selectedShipments.size} dipilih</span>
            <div className="w-px h-4 rounded-full flex-shrink-0" style={{ background: 'rgba(255,255,255,0.2)' }} />
            {can('approve') && shipments.some(s => selectedShipments.has(s.id) && shipmentStatusOf(s) === 'draft') && (
              <button onClick={bulkApproveShipments} disabled={bulkApprovingShipments}
                className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-xl transition-colors disabled:opacity-40 flex-shrink-0 whitespace-nowrap"
                style={{ background: 'var(--success)', color: '#fff' }}>
                {bulkApprovingShipments ? <Loader2 size={13} className="animate-spin" /> : <CircleCheck size={13} />}
                Approve
              </button>
            )}
            {shipments.some(s => selectedShipments.has(s.id) && shipmentStatusOf(s) === 'draft') && (
              <button onClick={sendShipmentPlanWhatsApp}
                className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-xl transition-colors flex-shrink-0 whitespace-nowrap"
                style={{ background: 'rgba(255,255,255,0.12)', color: '#fff' }} title="Kirim rencana kirim stok (tanpa harga) ke WhatsApp toko">
                <MessageCircle size={13} />
                WA Rencana Kirim
              </button>
            )}
            <button onClick={() => exportShipmentsExcel(shipments.filter(s => selectedShipments.has(s.id)), 'terpilih')} disabled={exportingShipments || !shipments.some(s => selectedShipments.has(s.id) && shipmentStatusOf(s) === 'approved')}
              className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-xl transition-colors flex-shrink-0 whitespace-nowrap"
              style={{ background: 'rgba(255,255,255,0.12)', color: '#fff' }}>
              {exportingShipments ? <Loader2 size={13} className="animate-spin" /> : <ExcelIcon size={13} />}
              Export
            </button>
            <button onClick={() => printShipmentsBulk(shipments.filter(s => selectedShipments.has(s.id)))} disabled={printingShipmentsBulk || !shipments.some(s => selectedShipments.has(s.id) && shipmentStatusOf(s) === 'approved')}
              className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-xl transition-colors flex-shrink-0 whitespace-nowrap"
              style={{ background: 'rgba(255,255,255,0.12)', color: '#fff' }}>
              {printingShipmentsBulk ? <Loader2 size={13} className="animate-spin" /> : <PdfIcon size={13} />}
              Cetak PDF
            </button>
            <button onClick={bulkDeleteShipments} disabled={bulkDeletingShipments}
              className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-xl transition-colors disabled:opacity-40 flex-shrink-0 whitespace-nowrap"
              style={{ background: 'var(--danger)', color: '#fff' }}>
              {bulkDeletingShipments ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
              Hapus
            </button>
            <button onClick={() => setSelectedShipments(new Set())} className="text-xs font-medium opacity-60 hover:opacity-100 transition-opacity flex-shrink-0 whitespace-nowrap px-1">
              Batal
            </button>
          </div>
        </div>
      )}

      {/* Bulk action bar — Riwayat Rekap */}
      {subTab === 'rekap' && selectedRecapRows.length > 0 && (
        <div className="fixed bottom-20 lg:bottom-6 z-40 bulk-action-bar">
          <div className="flex items-center gap-2 sm:gap-3 px-4 sm:px-5 py-3 rounded-2xl shadow-xl overflow-x-auto no-scrollbar animate-fade-up"
            style={{ background: 'var(--text-primary)', color: '#fff', boxShadow: '0 8px 32px rgba(0,0,0,0.22)' }}>
            <span className="text-sm font-bold flex-shrink-0 whitespace-nowrap">{selectedRecapRows.length} dipilih</span>
            <div className="w-px h-4 rounded-full flex-shrink-0" style={{ background: 'rgba(255,255,255,0.2)' }} />
            <button onClick={() => exportRecapsExcel(selectedRecapRows, 'terpilih')} disabled={exportingRecaps}
              className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-xl transition-colors flex-shrink-0 whitespace-nowrap"
              style={{ background: 'rgba(255,255,255,0.12)', color: '#fff' }}>
              {exportingRecaps ? <Loader2 size={13} className="animate-spin" /> : <ExcelIcon size={13} />}
              Excel
            </button>
            <button onClick={() => printRecapsBulk(selectedRecapRows)} disabled={printingRecapsBulk}
              className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-xl transition-colors flex-shrink-0 whitespace-nowrap"
              style={{ background: 'rgba(255,255,255,0.12)', color: '#fff' }}>
              {printingRecapsBulk ? <Loader2 size={13} className="animate-spin" /> : <PdfIcon size={13} />}
              Cetak PDF
            </button>
            <button onClick={() => sendRecapsWhatsAppBulk(selectedRecapRows)}
              className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-xl transition-colors flex-shrink-0 whitespace-nowrap"
              style={{ background: 'rgba(255,255,255,0.12)', color: '#fff' }}>
              <MessageCircle size={13} />
              Kirim WA
            </button>
            {belumLunasSelectedRecaps.length > 0 && (
              <button onClick={() => { setBulkMarkLunasWalletId(''); setShowBulkMarkLunasRecaps(true); }}
                className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-xl transition-colors flex-shrink-0 whitespace-nowrap"
                style={{ background: 'var(--success)', color: '#fff' }}>
                <Check size={13} />
                Tandai Lunas {belumLunasSelectedRecaps.length < selectedRecapRows.length ? `(${belumLunasSelectedRecaps.length})` : ''}
              </button>
            )}
            {can('edit') && billableSelectedRecaps.length > 0 && (
              <button onClick={() => openBillRecaps(selectedRecapRows)}
                className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-xl transition-colors flex-shrink-0 whitespace-nowrap"
                style={{ background: '#7C3AED', color: '#fff' }}>
                <Receipt size={13} />
                Tandai Ditagihkan {billableSelectedRecaps.length < selectedRecapRows.length ? `(${billableSelectedRecaps.length})` : ''}
              </button>
            )}
            {can('edit') && billedSelectedRecaps.length > 0 && (
              <button onClick={() => void unbillRecaps(selectedRecapRows)} disabled={unbillingRecaps}
                className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-xl transition-colors disabled:opacity-40 flex-shrink-0 whitespace-nowrap"
                style={{ background: 'rgba(255,255,255,0.12)', color: '#fff' }}>
                {unbillingRecaps ? <Loader2 size={13} className="animate-spin" /> : <X size={13} />}
                Batal Ditagihkan {billedSelectedRecaps.length < selectedRecapRows.length ? `(${billedSelectedRecaps.length})` : ''}
              </button>
            )}
            <button onClick={bulkDeleteRecaps} disabled={bulkDeletingRecaps}
              className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-xl transition-colors disabled:opacity-40 flex-shrink-0 whitespace-nowrap"
              style={{ background: 'var(--danger)', color: '#fff' }}>
              {bulkDeletingRecaps ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
              Hapus
            </button>
            <button onClick={() => setSelectedRecaps(new Set())} className="text-xs font-medium opacity-60 hover:opacity-100 transition-opacity flex-shrink-0 whitespace-nowrap px-1">
              Batal
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
