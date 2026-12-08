'use client';

import { useState, useEffect, useCallback } from 'react';
import { PackagePlus, PackageMinus, ArrowRightLeft, X, Loader2, Trash2, Plus, Pencil } from 'lucide-react';
import Tooltip from '@/components/Tooltip';
import PageLoader from '@/components/PageLoader';
import FilterSelect from '@/components/FilterSelect';
import SearchSelect from '@/components/SearchSelect';
import { periodRange, type PeriodKey } from '@/lib/period';
import PeriodBar from './PeriodBar';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/Confirm';
import DataList, { DetailPanel, FinderMain, type ExportCol } from './DataList';
import {
  API, HEADER_BTN_H, Badge, Field, ModalShell, ModalFooter, ErrorBox, qtyText, rupiah, effectiveFor,
  type SectionProps, type Receipt,
} from './shared';
import { DateInput } from '@/components/DateTimeInput';

interface Line { productId: string; qty: string }
type Kind = 'in' | 'return' | 'transfer';
interface Form { id?: string; orig?: Receipt; kind: Kind; consignorId: string; stallId: string; toStallId: string; docDate: string; note: string; lines: Line[] }
const KIND_LABEL: Record<Kind, string> = { in: 'Terima', return: 'Retur', transfer: 'Pindah' };
const stallText = (r: Receipt) => r.kind === 'transfer' ? `${r.stallName} → ${r.toStallName}` : r.stallName;

const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

interface ReceiptsResult { receipts: Receipt[]; hasAny: boolean }

async function fetchReceipts(creds: string, from: string, to: string): Promise<ReceiptsResult> {
  const r = await fetch(`${API}/api/consign/receipts?from=${from}&to=${to}`, { headers: { 'x-admin-auth': creds } });
  return r.ok ? await r.json() as ReceiptsResult : { receipts: [], hasAny: false };
}

export default function ReceiptsSection({ creds, data, reload, can }: SectionProps) {
  const toast = useToast();
  const confirm = useConfirm();
  const headers = { 'x-admin-auth': creds, 'Content-Type': 'application/json' };
  const [result, setResult] = useState<ReceiptsResult | null>(null);
  const [period, setPeriod] = useState<PeriodKey>('month');
  const [customFrom, setCustomFrom] = useState(todayKey());
  const [customTo, setCustomTo] = useState(todayKey());
  const { from, to } = periodRange(period, customFrom, customTo);
  const [consignorFilter, setConsignorFilter] = useState('');
  const [stallFilter, setStallFilter] = useState('');
  const [kindFilter, setKindFilter] = useState('');
  const [editing, setEditing] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [voidingId, setVoidingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const loadReceipts = useCallback(async () => { setResult(await fetchReceipts(creds, from, to)); }, [creds, from, to]);
  useEffect(() => {
    let alive = true;
    fetchReceipts(creds, from, to).then(d => { if (alive) setResult(d); });
    return () => { alive = false; };
  }, [creds, from, to]);

  const open = (kind: Kind) => {
    setError('');
    setEditing({ kind, consignorId: consignorFilter, stallId: stallFilter, toStallId: '', docDate: todayKey(), note: '', lines: [{ productId: '', qty: '' }] });
  };

  const consignorProducts = editing ? data.products.filter(p => p.consignorId === editing.consignorId && (p.isActive || editing.kind !== 'in' || !!editing.orig?.items.some(i => i.productId === p.id))) : [];
  // Saat mengubah dokumen Retur/Pindah, jumlah lama di lapak yang sama dihitung sebagai stok yang masih tersedia.
  const stockOf = (productId: string, stallId: string) => {
    const current = data.stallItems.find(i => i.productId === productId && i.stallId === stallId)?.stockQty ?? 0;
    const o = editing?.orig;
    const back = o && o.kind !== 'in' && o.stallId === stallId ? (o.items.find(i => i.productId === productId)?.qty ?? 0) : 0;
    return current + back;
  };

  // Info tiap baris (produk, stok di lapak terpilih, bagian penitip per unit) untuk tampilan & validasi.
  const consignorOf = editing ? data.consignors.find(c => c.id === editing.consignorId) : undefined;
  const lineInfo = (l: Line) => {
    const p = consignorProducts.find(x => x.id === l.productId);
    if (!p || !editing) return null;
    const item = data.stallItems.find(i => i.productId === p.id && i.stallId === editing.stallId);
    const share = effectiveFor(p, consignorOf, item).share;
    const stockNow = stockOf(p.id, editing.stallId);
    const toStock = editing.toStallId ? (data.stallItems.find(i => i.productId === p.id && i.stallId === editing.toStallId)?.stockQty ?? 0) : null;
    return { unit: p.unit, stock: stockNow, toStock, qty: Number(l.qty) || 0, consignorShare: share ? share.consignor : null };
  };
  const infos = editing ? editing.lines.map(lineInfo) : [];
  const totalQty = infos.reduce((a, i) => a + (i?.qty ?? 0), 0);
  const totalValue = infos.reduce((a, i) => a + (i && i.consignorShare !== null ? i.qty * i.consignorShare : 0), 0);

  const setLine = (idx: number, patch: Partial<Line>) =>
    setEditing(e => e && ({ ...e, lines: e.lines.map((l, i) => i === idx ? { ...l, ...patch } : l) }));

  const save = async () => {
    if (!editing) return;
    setSaving(true); setError('');
    const body = {
      kind: editing.kind, consignorId: editing.consignorId, stallId: editing.stallId, toStallId: editing.kind === 'transfer' ? editing.toStallId : undefined, docDate: editing.docDate, note: editing.note,
      items: editing.lines.filter(l => l.productId).map(l => ({ productId: l.productId, qty: Number(l.qty) })),
    };
    const r = editing.id
      ? await fetch(`${API}/api/consign/receipts/${editing.id}`, { method: 'PUT', headers, body: JSON.stringify(body) })
      : await fetch(`${API}/api/consign/receipts`, { method: 'POST', headers, body: JSON.stringify(body) });
    if (r.ok) {
      const { docNumber } = await r.json() as { docNumber: string };
      await Promise.all([reload(), loadReceipts()]);
      setEditing(null);
      toast.success(editing.id ? `${docNumber} berhasil diubah.` : `${editing.kind === 'in' ? 'Barang berhasil diterima' : editing.kind === 'transfer' ? 'Stok berhasil dipindah' : 'Retur berhasil dicatat'}: ${docNumber}`);
    } else {
      const msg = ((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'Gagal menyimpan dokumen.';
      setError(msg); toast.error(msg);
    }
    setSaving(false);
  };

  const openEdit = (rc: Receipt) => {
    setError('');
    setEditing({
      id: rc.id, orig: rc, kind: rc.kind, consignorId: rc.consignorId, stallId: rc.stallId, toStallId: rc.toStallId, docDate: rc.docDate, note: rc.note,
      lines: rc.items.map(i => ({ productId: i.productId, qty: String(i.qty) })),
    });
  };

  const voidDoc = async (rc: Receipt) => {
    if (!await confirm({ message: `Hapus ${rc.docNumber}? Stok akan dikembalikan seperti sebelum dokumen ini.`, danger: true })) return;
    setVoidingId(rc.id);
    const r = await fetch(`${API}/api/consign/receipts/${rc.id}`, { method: 'DELETE', headers });
    if (r.ok) { await Promise.all([reload(), loadReceipts()]); toast.success(`${rc.docNumber} berhasil dihapus.`); }
    else toast.error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'Gagal menghapus dokumen.');
    setVoidingId(null);
  };

  const valid = !!editing && !!editing.consignorId && !!editing.stallId
    && editing.lines.some(l => l.productId && Number(l.qty) > 0)
    && editing.lines.every(l => !l.productId || Number(l.qty) > 0)
    && (editing.kind === 'in' || editing.lines.every(l => { const i = lineInfo(l); return !i || i.qty <= i.stock; }))
    && (editing.kind !== 'transfer' || (!!editing.toStallId && editing.toStallId !== editing.stallId));

  if (result === null) return <PageLoader />;
  const receipts = result.receipts;

  const items = receipts
    .filter(r => !consignorFilter || r.consignorId === consignorFilter)
    .filter(r => !stallFilter || r.stallId === stallFilter || r.toStallId === stallFilter)
    .filter(r => !kindFilter || r.kind === kindFilter);

  const cols: ExportCol<Receipt>[] = [
    { header: 'No. Dokumen', width: '14%', bold: true, value: r => r.docNumber },
    { header: 'Jenis', width: '8%', value: r => KIND_LABEL[r.kind] },
    { header: 'Tanggal', width: '10%', value: r => r.docDate },
    { header: 'Penitip', width: '14%', value: r => r.consignorName },
    { header: 'Lapak', width: '10%', value: r => stallText(r) },
    { header: 'Barang', width: '28%', value: r => r.items.map(i => `${i.productName} x${qtyText(i.qty)}`).join(', ') },
    { header: 'Total Qty', width: '8%', align: 'right', value: r => r.totalQty },
    { header: 'Dibuat Oleh', width: '8%', value: r => r.createdBy || '-' },
  ];

  return (
    <div className="space-y-4">
      {result.hasAny && <PeriodBar period={period} onPeriod={setPeriod} from={customFrom} to={customTo} onFrom={setCustomFrom} onTo={setCustomTo} />}
      <DataList<Receipt>
        creds={creds} items={items} totalCount={result.hasAny ? Math.max(receipts.length, 1) : 0} getId={r => r.id} noun="dokumen"
        searchText={r => `${r.docNumber} ${r.consignorName} ${r.stallName} ${r.items.map(i => i.productName).join(' ')}`}
        searchPlaceholder="Cari no. dokumen, penitip, lapak, atau produk…" viewKey="consign-receipts"
        resetKey={`${consignorFilter}|${stallFilter}|${kindFilter}`}
        addLabel={can('create') ? 'Terima Barang' : undefined} onAdd={can('create') ? () => open('in') : undefined}
        emptyHint="Catat barang titipan yang masuk ke lapak, atau retur ke penitip."
        filters={(
          <>
            <FilterSelect searchable={false} value={kindFilter} onChange={setKindFilter}
              options={[{ value: '', label: 'Semua jenis' }, { value: 'in', label: 'Terima' }, { value: 'return', label: 'Retur' }, { value: 'transfer', label: 'Pindah' }]} />
            <FilterSelect value={consignorFilter} onChange={setConsignorFilter} searchPlaceholder="Cari penitip…"
              options={[{ value: '', label: 'Semua penitip' }, ...data.consignors.map(c => ({ value: c.id, label: c.name }))]} />
            <FilterSelect value={stallFilter} onChange={setStallFilter} searchPlaceholder="Cari lapak…"
              options={[{ value: '', label: 'Semua lapak' }, ...data.stalls.map(s => ({ value: s.id, label: s.name }))]} />
          </>
        )}
        headerExtra={can('create') ? (
          <>
            <button onClick={() => open('transfer')} className="btn-ghost text-xs flex-shrink-0" style={{ height: HEADER_BTN_H }}>
              <ArrowRightLeft size={13} /> <span className="hidden sm:inline">Pindah Lapak</span>
            </button>
            <button onClick={() => open('return')} className="btn-ghost text-xs flex-shrink-0" style={{ height: HEADER_BTN_H }}>
              <PackageMinus size={13} /> <span className="hidden sm:inline">Retur ke Penitip</span>
            </button>
          </>
        ) : undefined}
        renderBody={r => (
          <>
            <div className="flex items-center gap-1.5 flex-wrap">
              <p className="text-sm font-bold font-mono" style={{ color: 'var(--text-primary)' }}>{r.docNumber}</p>
              <Badge tone={r.kind === 'in' ? 'ok' : 'accent'}>{KIND_LABEL[r.kind]}</Badge>
              <Badge>{stallText(r)}</Badge>
            </div>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{r.docDate} · {r.consignorName} · total {qtyText(r.totalQty)}</p>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>{r.items.map(i => `${i.productName} ×${qtyText(i.qty)}`).join(', ')}</p>
            {r.note && <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>{r.note}</p>}
          </>
        )}
        renderDetail={r => (
          <DetailPanel fields={[
            { label: 'No. Dokumen', value: r.docNumber },
            { label: 'Jenis', value: r.kind === 'in' ? 'Terima barang' : r.kind === 'transfer' ? 'Pindah antar lapak' : 'Retur ke penitip' },
            { label: 'Tanggal', value: r.docDate },
            { label: 'Dibuat Oleh', value: r.createdBy },
            { label: 'Penitip', value: r.consignorName },
            { label: r.kind === 'transfer' ? 'Lapak Asal' : 'Lapak', value: r.stallName },
            ...(r.kind === 'transfer' ? [{ label: 'Lapak Tujuan', value: r.toStallName }] : []),
            ...(r.note ? [{ label: 'Catatan', value: r.note, wide: true }] : []),
          ]}>
            <div className="space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Barang ({qtyText(r.totalQty)} total)</p>
              {r.items.map(i => (
                <div key={i.productId} className="flex items-center justify-between gap-2 text-xs rounded-lg px-3 py-2" style={{ background: 'var(--surface)', border: '1px solid var(--border-2)' }}>
                  <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{i.productName}</span>
                  <span style={{ color: 'var(--text-secondary)' }}>{qtyText(i.qty)} {i.unit}</span>
                </div>
              ))}
            </div>
          </DetailPanel>
        )}
        actions={r => (
          <>
            {can('edit') && (
              <Tooltip label="Ubah dokumen">
                <button aria-label="Ubah dokumen" onClick={() => openEdit(r)} className="btn-ghost p-2"><Pencil size={13} /></button>
              </Tooltip>
            )}
            {can('delete') && (
              <Tooltip label="Hapus dokumen (stok dikembalikan)">
                <button aria-label="Hapus dokumen (stok dikembalikan)" onClick={() => voidDoc(r)} disabled={voidingId === r.id} className="btn-ghost p-2 disabled:opacity-30" style={{ color: 'var(--danger)' }}>
                  {voidingId === r.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                </button>
              </Tooltip>
            )}
          </>
        )}
        finder={{
          rowLabel: r => r.docNumber, actionsWidth: '96px',
          columns: [
            { key: 'doc', header: 'Dokumen', width: 'minmax(200px, 1fr)', cell: r => (
              <FinderMain title={r.docNumber} mono badges={<Badge tone={r.kind === 'in' ? 'ok' : 'accent'}>{KIND_LABEL[r.kind]}</Badge>}
                lines={[`${stallText(r)} · ${r.consignorName}`, { text: r.items.map(i => `${i.productName} ×${qtyText(i.qty)}`).join(', '), tone: 'strong' }, r.note]} />
            ) },
            { key: 'date', header: 'Tanggal', width: '90px', cell: r => r.docDate },
            { key: 'qty', header: 'Total', width: '70px', align: 'right', cell: r => qtyText(r.totalQty) },
            { key: 'by', header: 'Dibuat Oleh', width: '90px', hideBelow: 'lg', cell: r => r.createdBy || '–' },
          ],
        }}
        exportCols={cols} exportTitle="DOKUMEN TITIP JUAL (TERIMA & RETUR)" exportFile="dokumen-titip-jual"
      />

      {editing && (
        <ModalShell title={editing.id ? `Ubah ${editing.orig?.docNumber ?? 'Dokumen'}` : editing.kind === 'in' ? 'Terima Barang Titipan' : editing.kind === 'transfer' ? 'Pindah Stok Antar Lapak' : 'Retur ke Penitip'}
          subtitle={editing.kind === 'in' ? 'Menambah stok titipan di lapak' : editing.kind === 'transfer' ? 'Memindahkan stok titipan dari satu lapak ke lapak lain' : 'Mengurangi stok titipan di lapak'}
          icon={editing.kind === 'in' ? <PackagePlus size={17} /> : editing.kind === 'transfer' ? <ArrowRightLeft size={17} /> : <PackageMinus size={17} />} onClose={() => setEditing(null)} size="modal-md"
          footer={<ModalFooter onClose={() => setEditing(null)} onSave={save} saving={saving} disabled={!valid}
            label={editing.id ? 'Simpan Perubahan' : editing.kind === 'in' ? 'Simpan Penerimaan' : editing.kind === 'transfer' ? 'Simpan Pindah Stok' : 'Simpan Retur'} />}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Jenis dokumen: Terima (stok bertambah) atau Retur (stok berkurang) */}
            <div>
              {!editing.id && (
              <div className="grid grid-cols-3 gap-2">
                {([['in', 'Terima', PackagePlus], ['transfer', 'Pindah Lapak', ArrowRightLeft], ['return', 'Retur', PackageMinus]] as const).map(([k, label, Icon]) => (
                  <button key={k} type="button" onClick={() => setEditing({ ...editing, kind: k })}
                    className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold transition-all"
                    style={editing.kind === k
                      ? { background: k === 'in' ? 'var(--success)' : 'linear-gradient(135deg,#E8821A,#C96018)', color: '#fff' }
                      : { background: 'var(--surface-2)', color: 'var(--text-muted)' }}>
                    <Icon size={14} /> <span className="truncate">{label}</span>
                  </button>
                ))}
              </div>
              )}
              <p className="text-[11px] mt-2 px-3 py-2 rounded-lg" style={{ background: editing.kind === 'in' ? 'var(--success-bg)' : 'var(--accent-bg)', color: editing.kind === 'in' ? 'var(--success)' : 'var(--accent)' }}>
                {editing.kind === 'in'
                  ? 'Stok titipan di lapak BERTAMBAH. Catat saat barang diterima dari penitip.'
                  : editing.kind === 'transfer'
                  ? 'Stok BERKURANG di lapak asal dan BERTAMBAH di lapak tujuan (penitip sama). Produk yang belum terdaftar di lapak tujuan otomatis didaftarkan dengan harga default.'
                  : 'Stok titipan di lapak BERKURANG — barang dikembalikan ke penitip (tidak laku/rusak). Ini bukan penjualan, jadi tidak masuk hutang.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Penitip" required>
                <SearchSelect value={editing.consignorId} onChange={v => setEditing({ ...editing, consignorId: v, lines: [{ productId: '', qty: '' }] })}
                  options={data.consignors.filter(c => c.isActive).map(c => ({ value: c.id, label: c.name, sublabel: c.code, imageUrl: c.logoUrl || undefined }))}
                  placeholder="– Pilih penitip –" searchPlaceholder="Cari penitip…" />
              </Field>
              <Field label={editing.kind === 'transfer' ? 'Lapak Asal' : 'Lapak'} required>
                <SearchSelect value={editing.stallId} onChange={v => setEditing({ ...editing, stallId: v, toStallId: editing.toStallId === v ? '' : editing.toStallId })}
                  options={data.stalls.filter(s => s.isActive).map(s => ({ value: s.id, label: s.name, sublabel: s.isStore ? 'Toko · dijual di Kasir toko' : s.code }))}
                  placeholder="– Pilih lapak –" searchPlaceholder="Cari lapak…" />
              </Field>
            </div>
            {editing.kind === 'transfer' && (
              <Field label="Lapak Tujuan" required>
                <SearchSelect value={editing.toStallId} onChange={v => setEditing({ ...editing, toStallId: v })}
                  options={data.stalls.filter(s => s.isActive && s.id !== editing.stallId).map(s => ({ value: s.id, label: s.name, sublabel: s.isStore ? 'Toko · dijual di Kasir toko' : s.code }))}
                  placeholder="– Pilih lapak tujuan –" searchPlaceholder="Cari lapak…" />
              </Field>
            )}
            <Field label="Tanggal">
              <DateInput value={editing.docDate} onChange={v => setEditing({ ...editing, docDate: v })} />
            </Field>

            <div>
              <label className="field-label" style={{ marginBottom: 0 }}>{editing.kind === 'in' ? 'Produk Diterima' : editing.kind === 'transfer' ? 'Produk Dipindah' : 'Produk Diretur'}</label>
              {!editing.consignorId ? (
                <p className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }}>Pilih penitip dulu untuk memilih produknya.</p>
              ) : consignorProducts.length === 0 ? (
                <p className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }}>Penitip ini belum punya produk. Tambahkan di tab Produk.</p>
              ) : (
                <>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
                    {editing.lines.map((l, idx) => {
                      const info = lineInfo(l);
                      const over = editing.kind !== 'in' && !!info && info.qty > info.stock;
                      return (
                        <div key={idx} className="p-3 rounded-xl" style={{ border: '1px solid var(--border-2)' }}>
                          <div className="flex items-center gap-2 mb-2">
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <SearchSelect value={l.productId} onChange={v => setLine(idx, { productId: v })}
                                // Produk yang sudah dipilih di baris lain tidak ditawarkan lagi.
                                options={consignorProducts
                                  .filter(p => p.id === l.productId || !editing.lines.some((o, oi) => oi !== idx && o.productId === p.id))
                                  .map(p => ({ value: p.id, label: p.name, sublabel: editing.stallId ? `Stok di lapak: ${qtyText(stockOf(p.id, editing.stallId))} ${p.unit}` : p.code, imageUrl: p.imageUrl || undefined }))}
                                placeholder="– Produk –" searchPlaceholder="Cari produk…" />
                            </div>
                            <Tooltip label="Hapus baris">
                              <button aria-label="Hapus baris" onClick={() => setEditing({ ...editing, lines: editing.lines.filter((_, i) => i !== idx) })} disabled={editing.lines.length === 1}
                                className="btn-ghost p-2 disabled:opacity-30 flex-shrink-0" style={{ color: 'var(--danger)' }}><X size={14} /></button>
                            </Tooltip>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="field-label" style={{ fontSize: 11 }}>{editing.kind === 'in' ? 'Qty diterima' : editing.kind === 'transfer' ? 'Qty dipindah' : 'Qty diretur'}{info ? ` (${info.unit})` : ''}</label>
                              <input className={`input${over ? ' input-error' : ''}`} type="number" min={0} step="any" inputMode="decimal" placeholder="0"
                                value={l.qty} onChange={e => setLine(idx, { qty: e.target.value })} />
                            </div>
                            <div>
                              <label className="field-label" style={{ fontSize: 11 }}>{editing.kind === 'transfer' ? 'Stok lapak asal' : 'Stok di lapak'}</label>
                              <div className="input flex items-center justify-between" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
                                <span className="tabular">{info && editing.stallId ? qtyText(info.stock) : '–'}</span>
                                {info && editing.stallId && info.qty > 0 && (
                                  <span className="text-[11px] tabular" style={{ color: over ? 'var(--danger)' : 'var(--text-muted)' }}>
                                    → {qtyText(editing.kind === 'in' ? info.stock + info.qty : info.stock - info.qty)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          {over && <p className="text-xs mt-2" style={{ color: 'var(--danger)' }}>Qty melebihi stok di lapak ({qtyText(info!.stock)} {info!.unit}).</p>}
                          {editing.kind === 'transfer' && info && info.toStock !== null && (
                            <p className="text-xs tabular mt-2" style={{ color: 'var(--text-muted)' }}>Stok lapak tujuan: {qtyText(info.toStock)}{info.qty > 0 ? ` → ${qtyText(info.toStock + info.qty)}` : ''}</p>
                          )}
                          {info && info.qty > 0 && info.consignorShare !== null && (
                            <p className="text-xs tabular mt-2" style={{ color: 'var(--text-muted)' }}>Nilai bagian penitip: {rupiah(info.qty * info.consignorShare)}</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <button onClick={() => setEditing({ ...editing, lines: [...editing.lines, { productId: '', qty: '' }] })} className="flex items-center gap-1 text-xs font-bold mt-2.5" style={{ color: 'var(--accent)' }}>
                    <Plus size={12} /> Tambah Baris Produk
                  </button>
                </>
              )}
            </div>

            <Field label="Catatan">
              <textarea rows={3} className="input" value={editing.note} placeholder="Catatan tambahan (opsional)" onChange={e => setEditing({ ...editing, note: e.target.value })} style={{ resize: 'vertical' }} />
            </Field>

            <div className="flex items-center justify-between px-4 py-3 rounded-xl" style={{ background: 'var(--accent-bg)' }}>
              <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Total Item</span>
              <span className="text-lg font-extrabold tabular" style={{ color: 'var(--text-primary)' }}>{qtyText(totalQty)} pcs</span>
            </div>
            <div className="flex items-center justify-between px-4 py-3 rounded-xl" style={{ background: 'var(--accent-bg)' }}>
              <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Total Nilai Bagian Penitip</span>
              <span className="text-lg font-extrabold tabular" style={{ color: 'var(--accent)' }}>{rupiah(totalValue)}</span>
            </div>
            <ErrorBox message={error} />
          </div>
        </ModalShell>
      )}
    </div>
  );
}
