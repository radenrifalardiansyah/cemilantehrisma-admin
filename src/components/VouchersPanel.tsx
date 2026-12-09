'use client';

import { useContext, useEffect, useState } from 'react';
import { Loader2, Plus, Pencil, Trash2, X } from 'lucide-react';
import NumberInput from '@/components/NumberInput';
import Tooltip from '@/components/Tooltip';
import PageLoader from '@/components/PageLoader';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/Confirm';
import EmptyAddCard from '@/components/EmptyAddCard';
import { DateInput } from '@/components/DateTimeInput';
import { formatRp } from '@/lib/format';
import Field from '@/components/Field';
import Modal from '@/components/Modal';
import ViewToggle from '@/components/ViewToggle';
import { useViewMode } from '@/lib/useViewMode';
import { ListChromeContext, useFinderList } from '@/lib/ListChromeContext';
import FinderList, { type FinderColumn } from '@/components/FinderList';

interface Voucher {
  code: string; description: string; type: 'percent' | 'nominal'; value: number;
  minPurchase: number; maxDiscount: number; validFrom: string; validUntil: string;
  usageLimit: number; perCustomerLimit: number; usedCount: number; isActive: boolean;
}
interface Form {
  code: string; isNew: boolean; description: string; type: 'percent' | 'nominal'; value: string;
  minPurchase: string; maxDiscount: string; validFrom: string; validUntil: string; usageLimit: string; perCustomerLimit: string; isActive: boolean;
}

const rp = formatRp;
type StatusFilter = 'all' | 'active' | 'upcoming' | 'inactive' | 'exhausted';
const FILTERS: { id: StatusFilter; label: string }[] = [
  { id: 'all', label: 'Semua' }, { id: 'active', label: 'Aktif' }, { id: 'upcoming', label: 'Belum mulai' }, { id: 'inactive', label: 'Nonaktif' }, { id: 'exhausted', label: 'Habis/Kedaluwarsa' },
];
const STATUS_FILTER: Record<string, StatusFilter> = { Aktif: 'active', 'Belum mulai': 'upcoming', Nonaktif: 'inactive', 'Kuota habis': 'exhausted', Kedaluwarsa: 'exhausted' };
const emptyForm = (): Form => ({
  code: '', isNew: true, description: '', type: 'percent', value: '', minPurchase: '', maxDiscount: '',
  validFrom: '', validUntil: '', usageLimit: '', perCustomerLimit: '', isActive: true,
});

// Kelola voucher diskon yang dipakai di Kasir. Voucher yang sudah pernah dipakai tidak bisa
// dihapus (jejak pesanan merujuk kodenya) — cukup dinonaktifkan.
export default function VouchersPanel({ creds }: { creds: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const headers = { 'x-admin-auth': creds, 'Content-Type': 'application/json' };
  const [vouchers, setVouchers] = useState<Voucher[] | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [view, setView] = useViewMode('vouchers');
  // Hook harus dipanggil sebelum return awal (loader). Daftar Finder hanya di jendela Desktop bermode Tabel; Klasik/Kartu/mobile tetap daftar lama.
  const finder = useFinderList(view);
  const inChrome = useContext(ListChromeContext) !== null; // di luar jendela Finder/Explorer toggle tidak berefek: sembunyikan agar Klasik identik
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [today] = useState(() => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10));

  const load = async () => {
    const r = await fetch('/api/vouchers', { headers });
    if (r.ok) setVouchers((await r.json() as { vouchers: Voucher[] }).vouchers);
    else setVouchers([]);
  };
  useEffect(() => {
    fetch('/api/vouchers', { headers: { 'x-admin-auth': creds } })
      .then(async r => setVouchers(r.ok ? (await r.json() as { vouchers: Voucher[] }).vouchers : []))
      .catch(() => setVouchers([]));
  }, [creds]);

  const edit = (v: Voucher) => setForm({
    code: v.code, isNew: false, description: v.description, type: v.type, value: String(v.value),
    minPurchase: v.minPurchase ? String(v.minPurchase) : '', maxDiscount: v.maxDiscount ? String(v.maxDiscount) : '',
    validFrom: v.validFrom, validUntil: v.validUntil, usageLimit: v.usageLimit ? String(v.usageLimit) : '', perCustomerLimit: v.perCustomerLimit ? String(v.perCustomerLimit) : '', isActive: v.isActive,
  });

  const save = async () => {
    if (!form) return;
    setSaving(true);
    const body = {
      code: form.code, description: form.description, type: form.type, value: Number(form.value),
      minPurchase: Number(form.minPurchase) || 0, maxDiscount: Number(form.maxDiscount) || 0,
      validFrom: form.validFrom, validUntil: form.validUntil, usageLimit: Number(form.usageLimit) || 0, perCustomerLimit: Number(form.perCustomerLimit) || 0, isActive: form.isActive,
    };
    const r = await fetch(form.isNew ? '/api/vouchers' : `/api/vouchers/${encodeURIComponent(form.code)}`, {
      method: form.isNew ? 'POST' : 'PUT', headers, body: JSON.stringify(body),
    });
    const d = await r.json().catch(() => ({})) as { error?: string };
    if (r.ok) { toast.success('Voucher tersimpan.'); setForm(null); await load(); }
    else toast.error(d.error ?? 'Gagal menyimpan voucher.');
    setSaving(false);
  };

  const remove = async (v: Voucher) => {
    if (!await confirm({ message: `Hapus voucher "${v.code}"?`, danger: true })) return;
    const r = await fetch(`/api/vouchers/${encodeURIComponent(v.code)}`, { method: 'DELETE', headers });
    const d = await r.json().catch(() => ({})) as { error?: string };
    if (r.ok) { toast.success('Voucher dihapus.'); await load(); }
    else toast.error(d.error ?? 'Gagal menghapus voucher.');
  };

  const status = (v: Voucher) => {
    if (!v.isActive) return { text: 'Nonaktif', cls: 'badge' };
    if (v.validUntil && today > v.validUntil) return { text: 'Kedaluwarsa', cls: 'badge badge-red' };
    if (v.validFrom && today < v.validFrom) return { text: 'Belum mulai', cls: 'badge badge-amber' };
    if (v.usageLimit > 0 && v.usedCount >= v.usageLimit) return { text: 'Kuota habis', cls: 'badge badge-red' };
    return { text: 'Aktif', cls: 'badge badge-green' };
  };

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm(f => f ? { ...f, [k]: v } : f);

  // Kolom daftar Finder/Explorer; total lebar minimum muat di 560px (periode berlaku hilang di bawah 761px).
  const voucherColumns: FinderColumn<Voucher>[] = [
    { key: 'code', header: 'Kode', width: 'minmax(150px, 1fr)', cell: v => (
      <span className="block min-w-0">
        <span className="block font-extrabold tabular truncate" title={v.code}>{v.code}</span>
        {v.description && <span className="block text-[11px] truncate" title={v.description} style={{ color: 'var(--text-muted)' }}>{v.description}</span>}
      </span>
    ) },
    { key: 'disc', header: 'Diskon', width: '120px', cell: v => {
      const sub = [v.type === 'percent' && v.maxDiscount > 0 ? `maks ${rp(v.maxDiscount)}` : '', v.minPurchase > 0 ? `min ${rp(v.minPurchase)}` : ''].filter(Boolean).join(' · ');
      return (
        <span className="block min-w-0">
          <span className="block font-semibold tabular truncate">{v.type === 'percent' ? `${v.value}%` : rp(v.value)}</span>
          {sub && <span className="block text-[11px] truncate" title={sub} style={{ color: 'var(--text-muted)' }}>{sub}</span>}
        </span>
      );
    } },
    { key: 'status', header: 'Status', width: '92px', cell: v => { const s = status(v); return <span className={`${s.cls} whitespace-nowrap`}>{s.text}</span>; } },
    { key: 'used', header: 'Dipakai', width: '76px', cell: v => <span className="tabular">{v.usedCount}{v.usageLimit > 0 ? `/${v.usageLimit}` : 'x'}</span> },
    { key: 'valid', header: 'Berlaku', width: '130px', hideBelow: 'lg', cell: v => (
      v.validFrom || v.validUntil ? (
        <span className="block min-w-0 text-[11px] tabular" style={{ color: 'var(--text-secondary)' }}>
          <span className="block truncate">{v.validFrom ? `dari ${v.validFrom}` : 'sejak awal'}</span>
          <span className="block truncate">{v.validUntil ? `sampai ${v.validUntil}` : 'tanpa batas'}</span>
        </span>
      ) : <span style={{ color: 'var(--text-muted)' }}>Tanpa batas</span>
    ) },
    { key: 'actions', srLabel: 'Aksi', width: '64px', cell: v => (
      <div className="flex items-center gap-0.5 justify-end">
        <Tooltip label="Edit"><button aria-label={`Edit voucher ${v.code}`} onClick={() => edit(v)} className="btn-ghost p-1.5" style={{ color: 'var(--accent)' }}><Pencil size={13} /></button></Tooltip>
        {/* Server menolak hapus voucher yang sudah dipakai (jejak pesanan merujuk kodenya). */}
        <Tooltip label={v.usedCount > 0 ? 'Sudah dipakai — nonaktifkan saja' : 'Hapus'}>
          <button aria-label={v.usedCount > 0 ? `Hapus voucher ${v.code} (sudah dipakai, nonaktifkan saja)` : `Hapus voucher ${v.code}`} disabled={v.usedCount > 0} onClick={() => remove(v)} className="btn-ghost p-1.5" style={{ color: 'var(--danger)', opacity: v.usedCount > 0 ? 0.4 : 1 }}><Trash2 size={13} /></button>
        </Tooltip>
      </div>
    ) },
  ];

  if (vouchers === null) return <PageLoader compact />;

  const shown = finder && statusFilter !== 'all' ? vouchers.filter(v => STATUS_FILTER[status(v).text] === statusFilter) : vouchers;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Voucher dipakai kasir dengan memasukkan kodenya di keranjang (menggantikan diskon manual).
        </p>
        <div className="flex items-center gap-2">
          {inChrome && <ViewToggle mode={view} onChange={setView} height={34} />}
          <button onClick={() => setForm(emptyForm())} className="btn-primary text-xs flex items-center gap-1.5"><Plus size={13} /> Voucher Baru</button>
        </div>
      </div>

      {finder && vouchers.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Filter status voucher">
          {FILTERS.map(f => (
            <button key={f.id} type="button" aria-pressed={statusFilter === f.id} onClick={() => setStatusFilter(f.id)}
              className={`tab-chip min-h-[32px]${statusFilter === f.id ? ' active' : ''}`}>{f.label}</button>
          ))}
        </div>
      )}

      {vouchers.length === 0 ? (
        <EmptyAddCard label="Tambah Voucher" onClick={() => setForm(emptyForm())} />
      ) : finder ? (
        shown.length === 0
          ? <p className="text-xs text-center py-8" style={{ color: 'var(--text-muted)' }}>Tidak ada voucher dengan status ini.</p>
          : <FinderList label="Daftar voucher" style={finder} rows={shown} rowKey={v => v.code} columns={voucherColumns} />
      ) : (
        <div className="divide-y divide-[var(--border-2)] rounded-xl overflow-hidden" style={{ border: '1px solid var(--border-2)' }}>
          {vouchers.map(v => {
            const s = status(v);
            return (
              <div key={v.code} className="flex items-center gap-3 px-4 py-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-extrabold tabular" style={{ color: 'var(--text-primary)' }}>{v.code}</p>
                    <span className={s.cls}>{s.text}</span>
                  </div>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    {v.type === 'percent' ? `${v.value}%` : rp(v.value)}
                    {v.type === 'percent' && v.maxDiscount > 0 ? ` (maks ${rp(v.maxDiscount)})` : ''}
                    {v.minPurchase > 0 ? ` · min. belanja ${rp(v.minPurchase)}` : ''}
                    {v.validFrom || v.validUntil ? ` · ${v.validFrom || '…'} s/d ${v.validUntil || '…'}` : ''}
                    {` · dipakai ${v.usedCount}${v.usageLimit > 0 ? `/${v.usageLimit}` : 'x'}`}
                    {v.perCustomerLimit > 0 ? ` · maks ${v.perCustomerLimit}× per pelanggan` : ''}
                  </p>
                  {v.description && <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{v.description}</p>}
                </div>
                <Tooltip label="Edit"><button aria-label="Edit" onClick={() => edit(v)} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--surface-2)' }}><Pencil size={12} /></button></Tooltip>
                <Tooltip label="Hapus"><button aria-label="Hapus" onClick={() => remove(v)} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}><Trash2 size={12} /></button></Tooltip>
              </div>
            );
          })}
        </div>
      )}

      {form && (
        <Modal onClose={() => !saving && setForm(null)} className="modal-md">
          <div className="modal-accent" />
          <span className="modal-handle" />
          <div className="modal-header">
            <div className="modal-header-left">
              <div>
                <p className="modal-title">{form.isNew ? 'Voucher Baru' : `Edit ${form.code}`}</p>
              </div>
            </div>
            <button onClick={() => setForm(null)} className="modal-close" aria-label="Tutup"><X size={14} /></button>
          </div>
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Field label="Kode" required>
              <input type="text" value={form.code} disabled={!form.isNew} onChange={e => set('code', e.target.value.toUpperCase())} className="input" placeholder="HEMAT10" />
            </Field>
            <Field label="Keterangan">
              <input type="text" value={form.description} onChange={e => set('description', e.target.value)} className="input" placeholder="Mis. Promo Lebaran" />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="field-label">Jenis</label>
                <div className="flex rounded-xl overflow-hidden border text-xs font-bold" style={{ borderColor: 'var(--border)' }}>
                  {(['percent', 'nominal'] as const).map(t => (
                    <button key={t} type="button" onClick={() => set('type', t)} className="flex-1 px-3 py-2.5"
                      style={form.type === t ? { background: 'linear-gradient(135deg,#E8821A,#C96018)', color: 'white' } : { color: 'var(--text-muted)' }}>
                      {t === 'percent' ? 'Persen %' : 'Nominal Rp'}
                    </button>
                  ))}
                </div>
              </div>
              <Field label="Nilai" required>
                <NumberInput value={form.value} onChange={v => set('value', v)} className="input" placeholder={form.type === 'percent' ? '10' : '5.000'} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Min. Belanja (Rp)">
                <NumberInput value={form.minPurchase} onChange={v => set('minPurchase', v)} className="input" placeholder="0 = bebas" />
              </Field>
              {form.type === 'percent' && (
                <Field label="Maks. Potongan (Rp)">
                  <NumberInput value={form.maxDiscount} onChange={v => set('maxDiscount', v)} className="input" placeholder="0 = tanpa batas" />
                </Field>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Berlaku Mulai">
                <DateInput value={form.validFrom} onChange={v => set('validFrom', v)} />
              </Field>
              <Field label="Berlaku Sampai">
                <DateInput value={form.validUntil} onChange={v => set('validUntil', v)} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Kuota Total">
                <NumberInput value={form.usageLimit} onChange={v => set('usageLimit', v)} className="input" placeholder="0 = tanpa batas" />
              </Field>
              <Field label="Maks. per Pelanggan">
                <NumberInput value={form.perCustomerLimit} onChange={v => set('perCustomerLimit', v)} className="input" placeholder="0 = tanpa batas" />
              </Field>
            </div>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)', marginTop: -6 }}>
              Batas per pelanggan dikenali dari akun (online) atau nomor HP / pelanggan terpilih (Kasir). Kalau diisi, voucher TIDAK bisa dipakai pada transaksi tanpa nomor HP (mis. &quot;Pelanggan Umum&quot;).
            </p>
            <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
              <input type="checkbox" checked={form.isActive} onChange={e => set('isActive', e.target.checked)} /> Aktif
            </label>
          </div>
          <div className="modal-footer">
            <button onClick={() => setForm(null)} className="btn-ghost" style={{ flex: 1, justifyContent: 'center', padding: '10px 0' }}>Batal</button>
            <button onClick={save} disabled={saving || !form.code.trim() || !form.value} className="btn-primary" style={{ flex: 2, justifyContent: 'center', padding: '10px 0' }}>
              {saving ? <Loader2 size={14} className="animate-spin" /> : null} Simpan
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
