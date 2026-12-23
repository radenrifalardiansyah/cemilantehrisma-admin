'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, ChevronRight, FileText, HandCoins, Loader2, MessageCircle, RefreshCw, Search } from 'lucide-react';
import Pagination from '@/components/Pagination';
import PageLoader from '@/components/PageLoader';
import Tooltip from '@/components/Tooltip';
import ViewToggle from '@/components/ViewToggle';
import { ExcelIcon, PdfIcon } from '@/components/FileTypeIcons';
import { normalizePhone } from '@/lib/phone';
import { waComposeUrl } from '@/lib/mitra-wa-summary';
import { useToast } from '@/components/Toast';
import { useViewMode } from '@/lib/useViewMode';
import { HEADER_BTN_H } from '@/lib/ui-constants';
import MitraPaymentsHistory from '@/components/tabs/MitraPaymentsHistory';
import RecapPaymentDialog, { type RecapPayTarget } from '@/components/tabs/RecapPaymentDialog';
import { downloadMitraExcel } from '@/components/tabs/mitra-excel';
import { formatRp } from '@/lib/format';
import { formatDueDate } from '@/lib/receivable';
import {
  buildReceivableExcelRows, filterReceivables, groupReceivablesByMitra, receivablesAlertMessage, RECEIVABLE_EXCEL_HEADERS,
  splitReceivablesByInvoice, summarizeReceivables, type MitraReceivable, type ReceivableBillingFilter, type ReceivableDueFilter, type ReceivableItem,
} from '@/lib/mitra-receivables-core';
import { formatInvoiceDate } from '@/lib/recap-invoices';
import { fetchSignedPdfUrl, openWhatsAppAfter } from '@/lib/pdf-link-client';

type Section = 'active' | 'history';
const SECTIONS: { id: Section; label: string }[] = [{ id: 'active', label: 'Piutang Aktif' }, { id: 'history', label: 'Riwayat Pembayaran' }];
const FETCH_TIMEOUT_MS = 30_000;
const muted = { color: 'var(--text-muted)' } as const;

function Checkbox({ checked, indeterminate, onChange, label }: { checked: boolean; indeterminate?: boolean; onChange: () => void; label: string }) {
  return (
    <button aria-label={label} aria-pressed={checked} onClick={e => { e.stopPropagation(); onChange(); }}
      className="flex-shrink-0 w-[18px] h-[18px] rounded-[5px] border-2 flex items-center justify-center transition-colors"
      style={{ background: checked || indeterminate ? 'var(--accent)' : 'transparent', borderColor: checked || indeterminate ? 'var(--accent)' : 'var(--border)' }}>
      {/* Ikon tidak boleh jadi target klik: di WebKit (Safari) klik pada SVG di dalam tombol bisa diteruskan sebagai klik kedua. */}
      {indeterminate && !checked ? <span style={{ width: 8, height: 2, background: '#fff', borderRadius: 1, display: 'block', pointerEvents: 'none' }} /> : checked ? <Check size={11} color="#fff" strokeWidth={3} style={{ pointerEvents: 'none' }} /> : null}
    </button>
  );
}

function DueBadge({ row }: { row: Pick<ReceivableItem, 'dueDate' | 'dueStatus' | 'dueDays'> }) {
  if (!row.dueDate) return <span className="text-xs" style={muted}>–</span>;
  const label = formatDueDate(row.dueDate);
  if (row.dueStatus === 'overdue') return <span className="badge badge-red" title={label}>Lewat {row.dueDays} hari</span>;
  if (row.dueStatus === 'today') return <span className="badge badge-amber" title={label}>Hari ini</span>;
  if (row.dueStatus === 'soon') return <span className="badge badge-amber" title={label}>H-{row.dueDays}</span>;
  return <span className="text-xs tabular" style={{ color: 'var(--text-secondary)' }}>{label}</span>;
}

// Piutang Mitra: sisa rekap belum lunas (termasuk yang sudah dicicil) per mitra, dengan umur piutang, jatuh tempo, dan
// tombol Bayar (hanya `canEdit`) yang membuka dialog pembayaran rekap yang sama dengan tab Rekap Harian.
// `onChanged` dipanggil setelah pembayaran (muat ulang daftar rekap induk + saldo dompet).
export default function MitraReceivablesPanel({ creds, canEdit, onChanged }: {
  creds: string; canEdit: boolean; onChanged: () => void | Promise<void>;
}) {
  const toast = useToast();
  const [section, setSection] = useState<Section>('active');
  const [rows, setRows] = useState<ReceivableItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [dueFilter, setDueFilter] = useState<ReceivableDueFilter>('all');
  const [billingFilter, setBillingFilter] = useState<ReceivableBillingFilter>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [view, setView] = useViewMode('mitra-receivables');
  const [payTarget, setPayTarget] = useState<RecapPayTarget | null>(null);
  const [exporting, setExporting] = useState(false);
  // Centang mitra → Cetak PDF gabungan (semua sisa piutang) / Kirim WA ringkasan. Busy: id mitra, 'bulk', atau null.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pdfBusy, setPdfBusy] = useState<string | null>(null);
  const [waBusy, setWaBusy] = useState<string | null>(null);
  const reqId = useRef(0);

  // Muat piutang dengan timeout; respons usang (muat ulang beruntun) diabaikan lewat reqId. Mengembalikan true bila sukses.
  const fetchReceivables = useCallback(async (signal?: AbortSignal) => {
    const id = ++reqId.current;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    signal?.addEventListener('abort', () => ctrl.abort());
    try {
      const res = await fetch('/api/consignment/receivables', { headers: { 'x-admin-auth': creds }, signal: ctrl.signal });
      const d = await res.json().catch(() => null) as { mitras?: MitraReceivable[]; error?: string } | null;
      if (id !== reqId.current) return;
      if (!res.ok || !d?.mitras) { setError(d?.error || 'Gagal memuat piutang mitra.'); return; }
      setRows(d.mitras.flatMap(m => m.items)); setError('');
    } catch (err) {
      if (id !== reqId.current || signal?.aborted) return;
      console.error('Gagal memuat piutang mitra', err);
      setError('Gagal memuat piutang mitra.');
    } finally {
      clearTimeout(timer);
      if (id === reqId.current) setLoading(false);
    }
  }, [creds]);

  useEffect(() => {
    const ctrl = new AbortController();
    (async () => { await fetchReceivables(ctrl.signal); })();
    return () => ctrl.abort();
  }, [fetchReceivables]);

  const summary = useMemo(() => summarizeReceivables(rows), [rows]);
  const alertText = useMemo(() => receivablesAlertMessage(summary), [summary]);

  // Filter di klien: cari mitra + status jatuh tempo, lalu dikelompokkan ulang per mitra.
  const mitras = useMemo(() => groupReceivablesByMitra(filterReceivables(rows, { due: dueFilter, search, billing: billingFilter })), [rows, dueFilter, search, billingFilter]);
  const filteredItems = useMemo(() => mitras.flatMap(m => m.items), [mitras]);

  const totalPages = Number.isFinite(pageSize) ? Math.max(1, Math.ceil(mitras.length / pageSize)) : 1;
  const safePage = Math.min(page, totalPages);
  const paged = Number.isFinite(pageSize) ? mitras.slice((safePage - 1) * pageSize, safePage * pageSize) : mitras;
  const rowNum = (idx: number) => (Number.isFinite(pageSize) ? (safePage - 1) * pageSize : 0) + idx + 1;

  // Seleksi hanya yang masih terlihat di filter aktif (centang tersembunyi tidak ikut dicetak/dikirim).
  const selectedMitras = mitras.filter(m => selected.has(m.locationId));
  const toggleSelect = (id: string) => setSelected(s => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const pageAllSelected = paged.length > 0 && paged.every(m => selected.has(m.locationId));
  const pageSomeSelected = paged.some(m => selected.has(m.locationId));
  const togglePage = () => setSelected(s => {
    const n = new Set(s);
    if (pageAllSelected) paged.forEach(m => n.delete(m.locationId)); else paged.forEach(m => n.add(m.locationId));
    return n;
  });

  // PDF "semua sisa piutang" — satu file untuk satu/banyak mitra (tiap mitra halaman baru), diunduh.
  const downloadPdf = async (ids: string[], busyKey: string) => {
    if (ids.length === 0) return;
    setPdfBusy(busyKey);
    try {
      const res = await fetch(`/api/consignment/receivables/pdf?locationIds=${ids.map(encodeURIComponent).join(',')}`, { headers: { 'x-admin-auth': creds } });
      if (!res.ok) { toast.error((await res.text().catch(() => '')) || 'Gagal membuat PDF tagihan.'); return; }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'tagihan-piutang.pdf';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Gagal membuat PDF tagihan — periksa koneksi internet.');
    } finally { setPdfBusy(null); }
  };

  // WA: per mitra → ke nomor mitra; massal → satu pesan ringkasan, kontak/grup dipilih sendiri. Jendela dibuka SAAT
  // klik (sebelum await) supaya tidak diblokir pemblokir popup, lalu diarahkan setelah pesan siap.
  // scope: 'billed' = WA tagihan (rekap Ditagihkan), 'unbilled' = WA terpisah rekap belum ditagih.
  const sendWa = async (ids: string[], busyKey: string, mode: 'mitra' | 'summary', scope: 'billed' | 'unbilled' = 'billed') => {
    if (ids.length === 0) return;
    const popup = window.open('', '_blank');
    setWaBusy(busyKey);
    let url: string | null = null;
    try {
      const res = await fetch('/api/consignment/receivables/wa', {
        method: 'POST', headers: { 'x-admin-auth': creds, 'Content-Type': 'application/json' }, body: JSON.stringify({ locationIds: ids, scope }),
      });
      const d = await res.json().catch(() => null) as { messages?: { phone: string | null; text: string; locationName: string }[]; summary?: string; skipped?: string[]; error?: string } | null;
      if (!res.ok || !d?.messages) { toast.error(d?.error ?? 'Gagal menyusun pesan WA.'); return; }
      if (d.skipped && d.skipped.length > 0) toast.error(`${d.skipped.length} mitra dilewati karena tidak ada rekap ${scope === 'billed' ? 'Ditagihkan' : 'belum ditagih'}: ${d.skipped.join(', ')}.`);
      if (mode === 'summary') url = waComposeUrl(d.summary ?? '');
      else {
        const m = d.messages[0];
        if (!m?.phone) { toast.error(`Nomor WhatsApp untuk "${m?.locationName ?? 'mitra'}" belum diisi di data lokasi.`); return; }
        url = `https://wa.me/${normalizePhone(m.phone)}?text=${encodeURIComponent(m.text)}`;
      }
    } catch {
      toast.error('Gagal menyusun pesan WA — periksa koneksi internet.');
    } finally {
      setWaBusy(null);
      if (!url) popup?.close();
      else if (popup) popup.location.href = url; else window.open(url, '_blank');
    }
  };

  // Tombol PDF & WA per baris mitra (tanpa membuka detail).
  const rowActions = (g: MitraReceivable) => (
    <>
      <Tooltip label="PDF tagihan (semua sisa piutang)">
        <button aria-label={`PDF tagihan ${g.locationName}`} onClick={() => void downloadPdf([g.locationId], g.locationId)} disabled={pdfBusy !== null}
          className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
          {pdfBusy === g.locationId ? <Loader2 size={12} className="animate-spin" /> : <PdfIcon size={12} />}
        </button>
      </Tooltip>
      {/* WA hanya menagih rekap Ditagihkan; mitra tanpa rekap Ditagihkan tidak bisa dikirimi tagihan. */}
      <Tooltip label={g.billedCount > 0 ? 'Kirim tagihan (rekap Ditagihkan) via WhatsApp' : 'Belum ada rekap Ditagihkan — tandai dulu di Rekap Harian'}>
        <button aria-label={`Kirim tagihan WA ${g.locationName}`} onClick={() => void sendWa([g.locationId], g.locationId, 'mitra')} disabled={waBusy !== null || g.billedCount === 0}
          className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 disabled:opacity-40" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
          {waBusy === g.locationId ? <Loader2 size={12} className="animate-spin" /> : <MessageCircle size={12} />}
        </button>
      </Tooltip>
      {/* WA terpisah untuk rekap belum ditagih (amber) — hanya muncul bila mitra punya rekap belum ditagih. */}
      {g.unbilledCount > 0 && (
        <Tooltip label={`Kirim rekap belum ditagih (${g.unbilledCount}) via WhatsApp`}>
          <button aria-label={`Kirim rekap belum ditagih WA ${g.locationName}`} onClick={() => void sendWa([g.locationId], `n:${g.locationId}`, 'mitra', 'unbilled')} disabled={waBusy !== null}
            className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 disabled:opacity-40" style={{ background: 'var(--accent-bg)', color: 'var(--accent-dark)' }}>
            {waBusy === `n:${g.locationId}` ? <Loader2 size={12} className="animate-spin" /> : <MessageCircle size={12} />}
          </button>
        </Tooltip>
      )}
    </>
  );

  const toggle = (key: string) => setExpanded(s => { const n = new Set(s); if (!n.delete(key)) n.add(key); return n; });
  const reload = async () => { setLoading(true); await fetchReceivables(); };
  const openPay = (r: ReceivableItem) => setPayTarget({ id: r.recapId, locationName: r.locationName, total: r.total, remaining: r.remaining, walletId: r.walletId });
  const afterPay = async () => { await onChanged(); await fetchReceivables(); };

  const exportExcel = async () => {
    if (filteredItems.length === 0) { toast.error('Tidak ada piutang untuk diexport.'); return; }
    setExporting(true);
    try {
      const { body, total } = buildReceivableExcelRows(filteredItems, formatDueDate);
      await downloadMitraExcel({
        sheet: 'Piutang Mitra', title: 'PIUTANG MITRA — CEMILAN TEH RISMA',
        subtitle: `${filteredItems.length} rekap dari ${mitras.length} mitra (sesuai filter) · Diexport ${new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}`,
        headers: RECEIVABLE_EXCEL_HEADERS, body, total, moneyCols: [4, 5, 9], filePrefix: 'piutang-mitra',
      });
      toast.success(`Berhasil export ${filteredItems.length} rekap ke Excel.`);
    } catch (err) {
      console.error('Gagal export piutang mitra', err);
      toast.error('Gagal membuat file Excel.');
    } finally { setExporting(false); }
  };

  const payButton = (r: ReceivableItem) => canEdit && (
    <button onClick={() => openPay(r)} className="btn-ghost px-2.5 py-1 text-xs font-semibold flex-shrink-0" style={{ color: 'var(--accent)' }}>
      <HandCoins size={12} /> Bayar
    </button>
  );

  const detailButton = (key: string, open: boolean) => (
    <Tooltip label="Lihat Detail">
      <button aria-label="Lihat Detail" aria-expanded={open} onClick={() => toggle(key)} className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
        <ChevronRight size={12} style={{ transform: open ? 'rotate(90deg)' : undefined, transition: 'transform 0.15s' }} />
      </button>
    </Tooltip>
  );

  // PDF invoice tersimpan (hanya rekap di invoice itu) lewat tautan bertanda tangan — sama dengan yang dikirim ke mitra.
  const openInvoicePdf = (invoiceId: string) => void openWhatsAppAfter(
    () => fetchSignedPdfUrl({ 'x-admin-auth': creds }, { kind: 'v', id: invoiceId }),
    () => toast.error('Gagal membuka PDF invoice. Coba lagi.'),
  );

  // Detail satu mitra: dikelompokkan per invoice (Sudah Ditagih) lalu Belum Ditagih (tabel desktop & kartu mobile).
  const itemsOf = (g: MitraReceivable) => {
    const { invoices, unbilled } = splitReceivablesByInvoice(g.items);
    return (
      <div style={{ background: 'var(--surface-2)' }}>
        {invoices.map(grp => (
          <div key={grp.invoice.id} style={{ borderBottom: '1px solid var(--border-2)' }}>
            <div className="px-4 pt-3 pb-2 flex items-start justify-between gap-2 flex-wrap" style={{ background: 'var(--info-bg)' }}>
              <div className="min-w-0">
                <p className="text-xs font-bold flex items-center gap-1.5 flex-wrap" style={{ color: 'var(--text-primary)' }}>
                  <span className="badge badge-blue">Ditagihkan</span> {grp.invoice.no}
                </p>
                <p className="text-[11px] mt-0.5" style={muted}>
                  Ditagih {formatInvoiceDate(grp.invoice.date)} · {grp.items.length} rekap
                  {grp.invoice.note && <> · <span className="italic">&ldquo;{grp.invoice.note}&rdquo;</span></>}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <span className="text-xs font-bold tabular" style={{ color: 'var(--danger)' }}>{formatRp(grp.amount)}</span>
                <Tooltip label="Buka PDF invoice">
                  <button onClick={() => openInvoicePdf(grp.invoice.id)} aria-label={`Buka PDF ${grp.invoice.no}`} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface)', color: 'var(--text-secondary)' }}>
                    <FileText size={12} />
                  </button>
                </Tooltip>
              </div>
            </div>
            {recapRows(grp.items)}
          </div>
        ))}
        {unbilled.length > 0 && (
          <div>
            {invoices.length > 0 && (
              <div className="px-4 pt-3 pb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-bold flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}><span className="badge badge-amber">Belum Ditagih</span> {unbilled.length} rekap</p>
                <span className="text-xs font-bold tabular" style={{ color: 'var(--danger)' }}>{formatRp(unbilled.reduce((t, r) => t + r.remaining, 0))}</span>
              </div>
            )}
            {recapRows(unbilled)}
          </div>
        )}
      </div>
    );
  };

  const recapRows = (list: ReceivableItem[]) => (
    <div className="divide-y divide-[var(--border-2)]">
      {list.map(r => (
        <div key={r.recapId} className="px-4 py-3 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="min-w-0">
              <p className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>Rekap {formatDueDate(r.date)}</p>
              <p className="text-[11px] mt-0.5" style={muted}>Umur {r.ageDays} hari</p>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0 flex-wrap">
              <DueBadge row={r} />
              {r.state === 'sebagian' && <span className="badge badge-blue">Sebagian</span>}
              {payButton(r)}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div><p className="text-[10px] uppercase font-bold" style={muted}>Total</p><span className="text-xs tabular">{formatRp(r.total)}</span></div>
            <div><p className="text-[10px] uppercase font-bold" style={muted}>Dibayar</p><span className="text-xs tabular">{r.paid > 0 ? formatRp(r.paid) : '–'}</span></div>
            <div><p className="text-[10px] uppercase font-bold" style={muted}>Sisa</p><span className="text-xs font-bold tabular" style={{ color: 'var(--danger)' }}>{formatRp(r.remaining)}</span></div>
          </div>
        </div>
      ))}
    </div>
  );

  // Nomor invoice yang masih berisi piutang mitra ini (urut tanggal tagih) — tampil langsung di baris, tanpa buka detail.
  const invoiceNosLine = (g: MitraReceivable) => {
    const { invoices } = splitReceivablesByInvoice(g.items);
    if (invoices.length === 0) return null;
    return (
      <p className="text-[11px] mt-0.5 flex items-center gap-1 flex-wrap" style={{ color: '#7C3AED' }}>
        <FileText size={10} className="flex-shrink-0" />
        <span className="font-semibold">Invoice:</span>
        {invoices.map((grp, i) => (
          <span key={grp.invoice.id} className="tabular" title={grp.invoice.note || undefined}>
            {grp.invoice.no} <span style={muted}>({formatInvoiceDate(grp.invoice.date)} · {formatRp(grp.amount)})</span>{i < invoices.length - 1 ? ',' : ''}
          </span>
        ))}
      </p>
    );
  };

  // "Ditagih Rp X (n) · Belum ditagih Rp Y (m)" per mitra / total.
  const billingLine = (b: { billedAmount: number; billedCount: number; unbilledAmount: number; unbilledCount: number }) => (
    <>Ditagih <b style={{ color: 'var(--info, #1D4ED8)' }}>{formatRp(b.billedAmount)}</b> ({b.billedCount}) · Belum ditagih <b style={{ color: 'var(--text-secondary)' }}>{formatRp(b.unbilledAmount)}</b> ({b.unbilledCount})</>
  );

  const soonAmount = Math.max(0, summary.alertAmount - summary.overdueAmount);
  const soonCount = summary.alertCount - summary.overdueCount;
  const aging: { label: string; b: { count: number; amount: number } }[] = [
    { label: '0–7 hari', b: summary.aging.b0_7 }, { label: '8–30 hari', b: summary.aging.b8_30 },
    { label: '> 30 hari', b: summary.aging.b31_plus },
  ];

  // Dialog dirender di LUAR pembungkus animate-fade-up: elemen ber-`transform` menjadi acuan posisi `fixed`,
  // sehingga overlay modal di dalamnya terkurung di kotak panel (bukan menutupi layar).
  return (
    <>
    <div className="p-4 lg:p-6 animate-fade-up space-y-4">
      <div className="inline-flex max-w-full rounded-xl overflow-x-auto no-scrollbar border" style={{ borderColor: 'var(--border)' }}>
        {SECTIONS.map(t => (
          <button key={t.id} onClick={() => setSection(t.id)} aria-pressed={section === t.id}
            className="px-4 py-2 text-xs font-bold transition-all whitespace-nowrap flex-shrink-0"
            style={section === t.id ? { background: 'linear-gradient(135deg,#E8821A,#C96018)', color: 'white' } : { color: 'var(--text-muted)' }}>
            {t.label}
          </button>
        ))}
      </div>

      {section === 'history' ? (
        <MitraPaymentsHistory creds={creds} reloadKey={0} />
      ) : (
      <>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="card px-4 py-3">
          <p className="text-[11px] font-bold uppercase tracking-wider" style={muted}>Total Piutang</p>
          <p className="text-lg font-extrabold tabular mt-0.5" style={{ color: 'var(--danger)' }}>{formatRp(summary.totalReceivable)}</p>
          <p className="text-[11px]" style={muted}>{summary.recapCount} rekap · {summary.mitraCount} mitra</p>
          <p className="text-[11px] tabular mt-0.5" style={muted}>
            {billingLine({ billedAmount: summary.billed.amount, billedCount: summary.billed.count, unbilledAmount: summary.unbilled.amount, unbilledCount: summary.unbilled.count })}
          </p>
        </div>
        <div className="card px-4 py-3">
          <p className="text-[11px] font-bold uppercase tracking-wider" style={muted}>Lewat Jatuh Tempo</p>
          <p className="text-lg font-extrabold tabular mt-0.5" style={{ color: summary.overdueCount > 0 ? 'var(--danger)' : 'var(--text-primary)' }}>{formatRp(summary.overdueAmount)}</p>
          <p className="text-[11px]" style={muted}>{summary.overdueCount} rekap</p>
        </div>
        <div className="card px-4 py-3">
          <p className="text-[11px] font-bold uppercase tracking-wider" style={muted}>Jatuh Tempo ≤ 3 Hari</p>
          <p className="text-lg font-extrabold tabular mt-0.5" style={{ color: 'var(--text-primary)' }}>{formatRp(soonAmount)}</p>
          <p className="text-[11px]" style={muted}>{soonCount} rekap</p>
        </div>
      </div>

      <div className="card px-4 py-3">
        <p className="text-[11px] font-bold uppercase tracking-wider mb-2" style={muted}>Umur Piutang (dari tanggal rekap)</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {aging.map(a => (
            <div key={a.label} className="min-w-0">
              <p className="text-[11px]" style={muted}>{a.label}</p>
              <p className="text-sm font-bold tabular truncate" style={{ color: 'var(--text-primary)' }}>{formatRp(a.b.amount)}</p>
              <p className="text-[11px]" style={muted}>{a.b.count} rekap</p>
            </div>
          ))}
        </div>
      </div>

      {alertText && !error && (
        <div className="card px-4 py-3 flex items-start gap-2" style={{ borderColor: 'var(--danger)' }} role="alert">
          <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" style={{ color: 'var(--danger)' }} />
          <p className="text-xs font-semibold" style={{ color: 'var(--danger)' }}>{alertText}</p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        {paged.length > 0 && (
          // Bukan <label>: label yang membungkus tombol membuat Safari mengirim klik ganda (centang tidak bisa dilepas).
          <div className="flex items-center gap-2 text-xs font-semibold flex-shrink-0" style={muted}>
            <Checkbox checked={pageAllSelected} indeterminate={pageSomeSelected} onChange={togglePage} label="Pilih semua mitra di halaman ini" />
            <span className="hidden sm:inline cursor-pointer select-none" onClick={togglePage}>Pilih semua</span>
          </div>
        )}
        <div className="relative flex-1 min-w-[160px]">
          <Search size={14} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
          <input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} className="input text-sm w-full" style={{ paddingLeft: 38, height: HEADER_BTN_H }}
            placeholder="Cari mitra / no. invoice…" aria-label="Cari piutang mitra" />
        </div>
        <select value={dueFilter} onChange={e => { setDueFilter(e.target.value as ReceivableDueFilter); setPage(1); }} aria-label="Filter jatuh tempo" className="input text-sm" style={{ width: 190, height: HEADER_BTN_H, paddingTop: 0, paddingBottom: 0 }}>
          <option value="all">Semua piutang</option>
          <option value="overdue">Lewat jatuh tempo</option>
          <option value="soon">Segera (≤ 3 hari)</option>
        </select>
        <select value={billingFilter} onChange={e => { setBillingFilter(e.target.value as ReceivableBillingFilter); setPage(1); }} aria-label="Filter status tagih" className="input text-sm" style={{ width: 170, height: HEADER_BTN_H, paddingTop: 0, paddingBottom: 0 }}>
          <option value="all">Semua status tagih</option>
          <option value="billed">Sudah ditagihkan</option>
          <option value="unbilled">Belum ditagih</option>
        </select>
        <Tooltip label="Muat ulang">
          <button onClick={() => void reload()} disabled={loading} aria-label="Muat ulang" className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
            {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          </button>
        </Tooltip>
        {filteredItems.length > 0 && (
          <Tooltip label="Export Excel">
            <button onClick={() => void exportExcel()} disabled={exporting} aria-label="Export Excel" className="btn-ghost p-0 flex items-center justify-center" style={{ height: HEADER_BTN_H, width: HEADER_BTN_H }}>
              {exporting ? <Loader2 size={14} className="animate-spin" /> : <ExcelIcon size={14} />}
            </button>
          </Tooltip>
        )}
        {rows.length > 0 && <ViewToggle mode={view} onChange={setView} height={HEADER_BTN_H} />}
      </div>

      {loading && rows.length === 0 && !error ? (
        <PageLoader compact />
      ) : error ? (
        <div className="card py-10 text-center"><p className="text-sm font-semibold" style={{ color: 'var(--danger)' }}>{error}</p></div>
      ) : mitras.length === 0 ? (
        <div className="card py-10 text-center">
          <p className="text-sm" style={muted}>{rows.length === 0 ? 'Tidak ada piutang mitra. Semua rekap sudah lunas.' : 'Tidak ada piutang yang cocok dengan filter.'}</p>
        </div>
      ) : (
        <>
          {view === 'table' ? (
            <div className="card overflow-hidden divide-y divide-[var(--border-2)]" style={{ borderColor: 'var(--border-2)' }}>
              {paged.map((g, idx) => {
                const open = expanded.has(g.locationId);
                return (
                  <div key={g.locationId}>
                    <div className="w-full px-4 py-3 text-left flex items-center gap-3" style={{ background: selected.has(g.locationId) ? 'var(--accent-bg)' : undefined }}>
                      <Checkbox checked={selected.has(g.locationId)} onChange={() => toggleSelect(g.locationId)} label={`Pilih mitra ${g.locationName}`} />
                      <span className="text-[11px] font-bold tabular-nums flex-shrink-0 w-5 text-center" style={muted}>{rowNum(idx)}</span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                          <p className="text-sm font-bold truncate" style={{ color: 'var(--text-primary)' }}>{g.locationName}</p>
                          {g.overdueCount > 0 && <span className="badge badge-red flex-shrink-0"><AlertTriangle size={10} /> Lewat {formatRp(g.overdueAmount)} ({g.overdueCount})</span>}
                        </div>
                        <p className="text-xs mt-0.5" style={muted}>
                          {g.recapCount} rekap · Terlama {g.oldestDays} hari · Jatuh tempo terdekat: {g.nearestDue ? formatDueDate(g.nearestDue) : '–'}
                        </p>
                        <p className="text-[11px] tabular mt-0.5" style={muted}>{billingLine(g)}</p>
                        {invoiceNosLine(g)}
                      </div>
                      <span className="text-sm font-bold tabular flex-shrink-0" style={{ color: 'var(--danger)' }}>{formatRp(g.totalReceivable)}</span>
                      {rowActions(g)}
                      {detailButton(g.locationId, open)}
                    </div>
                    {open && <div style={{ borderTop: '1px solid var(--border-2)' }}>{itemsOf(g)}</div>}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-start">
              {paged.map((g, idx) => {
                const open = expanded.has(g.locationId);
                return (
                  <div key={g.locationId} className="card overflow-hidden relative" style={selected.has(g.locationId) ? { borderColor: 'var(--accent)' } : undefined}>
                    <div className="absolute top-3 left-3 z-10"><Checkbox checked={selected.has(g.locationId)} onChange={() => toggleSelect(g.locationId)} label={`Pilih mitra ${g.locationName}`} /></div>
                    <div className="absolute top-2.5 right-2.5 z-10">{detailButton(g.locationId, open)}</div>
                    <div className="w-full pt-3 pb-3 px-4 text-center">
                      <span className="text-[11px] font-bold tabular-nums" style={muted}>#{rowNum(idx)}</span>
                      <p className="text-sm font-bold break-words px-6" style={{ color: 'var(--text-primary)' }}>{g.locationName}</p>
                      {g.overdueCount > 0 && <div className="mt-1"><span className="badge badge-red"><AlertTriangle size={10} /> Lewat {formatRp(g.overdueAmount)} ({g.overdueCount})</span></div>}
                      <p className="text-xs mt-1" style={muted}>
                        {g.recapCount} rekap · Terlama {g.oldestDays} hari · Terdekat: {g.nearestDue ? formatDueDate(g.nearestDue) : '–'}
                      </p>
                      <p className="text-[11px] tabular mt-0.5" style={muted}>{billingLine(g)}</p>
                      <div className="flex justify-center">{invoiceNosLine(g)}</div>
                      <p className="text-base font-extrabold tabular mt-2" style={{ color: 'var(--danger)' }}>{formatRp(g.totalReceivable)}</p>
                      <div className="flex items-center justify-center gap-1.5 mt-2">{rowActions(g)}</div>
                    </div>
                    {open && <div style={{ borderTop: '1px solid var(--border-2)' }}>{itemsOf(g)}</div>}
                  </div>
                );
              })}
            </div>
          )}

          <Pagination total={mitras.length} safePage={safePage} totalPages={totalPages} pageSize={pageSize}
            onPageSize={n => { setPageSize(n); setPage(1); }} onGoPage={setPage} unit="mitra" />
        </>
      )}
      </>
      )}
    </div>
    {section === 'active' && selectedMitras.length > 0 && (
      <div className="fixed bottom-20 lg:bottom-6 z-40 bulk-action-bar">
        <div className="flex items-center gap-2 sm:gap-3 px-4 sm:px-5 py-3 rounded-2xl shadow-xl overflow-x-auto no-scrollbar animate-fade-up"
          style={{ background: 'var(--text-primary)', color: '#fff', boxShadow: '0 8px 32px rgba(0,0,0,0.22)' }}>
          <span className="text-sm font-bold flex-shrink-0 whitespace-nowrap">{selectedMitras.length} mitra · {formatRp(selectedMitras.reduce((t, m) => t + m.totalReceivable, 0))}</span>
          <div className="w-px h-4 rounded-full flex-shrink-0" style={{ background: 'rgba(255,255,255,0.2)' }} />
          <button onClick={() => void downloadPdf(selectedMitras.map(m => m.locationId), 'bulk')} disabled={pdfBusy !== null}
            className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-xl flex-shrink-0 whitespace-nowrap"
            style={{ background: 'rgba(255,255,255,0.12)', color: '#fff' }}>
            {pdfBusy === 'bulk' ? <Loader2 size={13} className="animate-spin" /> : <PdfIcon size={13} />}
            Cetak PDF
          </button>
          <button onClick={() => void sendWa(selectedMitras.filter(m => m.billedCount > 0).map(m => m.locationId), 'bulk', 'summary')}
            disabled={waBusy !== null || !selectedMitras.some(m => m.billedCount > 0)}
            title={selectedMitras.some(m => m.billedCount > 0) ? 'Hanya rekap Ditagihkan yang ditagih' : 'Belum ada rekap Ditagihkan pada mitra terpilih'}
            className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-xl flex-shrink-0 whitespace-nowrap disabled:opacity-40"
            style={{ background: 'rgba(255,255,255,0.12)', color: '#fff' }}>
            {waBusy === 'bulk' ? <Loader2 size={13} className="animate-spin" /> : <MessageCircle size={13} />}
            WA Tagihan{selectedMitras.filter(m => m.billedCount > 0).length < selectedMitras.length ? ` (${selectedMitras.filter(m => m.billedCount > 0).length})` : ''}
          </button>
          {selectedMitras.some(m => m.unbilledCount > 0) && (
            <button onClick={() => void sendWa(selectedMitras.filter(m => m.unbilledCount > 0).map(m => m.locationId), 'bulk-n', 'summary', 'unbilled')} disabled={waBusy !== null}
              title="Ringkasan rekap belum ditagih mitra terpilih"
              className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-xl flex-shrink-0 whitespace-nowrap disabled:opacity-40"
              style={{ background: 'rgba(232,130,26,0.35)', color: '#fff' }}>
              {waBusy === 'bulk-n' ? <Loader2 size={13} className="animate-spin" /> : <MessageCircle size={13} />}
              WA Belum Ditagih{selectedMitras.filter(m => m.unbilledCount > 0).length < selectedMitras.length ? ` (${selectedMitras.filter(m => m.unbilledCount > 0).length})` : ''}
            </button>
          )}
          <button onClick={() => setSelected(new Set())} className="text-xs font-medium opacity-60 hover:opacity-100 transition-opacity flex-shrink-0 whitespace-nowrap px-1">
            Batal
          </button>
        </div>
      </div>
    )}
    {payTarget && <RecapPaymentDialog creds={creds} recap={payTarget} canEdit={canEdit} onClose={() => setPayTarget(null)} onDone={afterPay} />}
    </>
  );
}
