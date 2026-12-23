'use client';

import { useMemo, useState } from 'react';
import { Check, FileText, Loader2, MessageCircle, Receipt, X } from 'lucide-react';
import Modal from '@/components/Modal';
import Field from '@/components/Field';
import Tooltip from '@/components/Tooltip';
import { DateInput } from '@/components/DateTimeInput';
import { useToast } from '@/components/Toast';
import { formatRp } from '@/lib/format';
import {
  INVOICE_NO_MAX, INVOICE_NOTE_MAX, defaultInvoiceNo, formatInvoiceDate, type RecapInvoiceInfo,
} from '@/lib/recap-invoices';

// Dialog "Tandai Ditagihkan" / "Buat Invoice": pilih rekap belum lunas yang ditagihkan (centang), isi nomor invoice
// (kosong = otomatis), tanggal tagih, dan catatan. Satu invoice per mitra. Rekap yang sudah ditagihkan di invoice
// lain tampil tapi tidak bisa dipilih (batalkan dulu). Menyimpan lewat POST /api/consignment/invoices.

export interface BillingRecap {
  id: string; locationId?: string; locationName: string;
  createdAt?: { seconds: number };
  totalRevenue: number; remaining?: number;
  paymentStatus?: string; paymentState?: string;
  invoice?: RecapInvoiceInfo | null;
}
export interface BillingLocation { id: string; name: string; code?: string | null }
export interface SavedInvoice { id: string; invoiceNo: string; locationId: string; locationName: string; recapIds: string[] }
export type BillingAction = 'save' | 'pdf' | 'wa';

const todayWib = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
const fmtRecapDate = (sec?: number) => sec
  ? new Date(sec * 1000).toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric' })
  : '–';
const dueOf = (r: BillingRecap) => r.remaining ?? r.totalRevenue;

export default function RecapBillingDialog({
  creds, title, subtitle, recaps, locations, actions, period, onClose, onSaved,
}: {
  creds: string;
  title: string; subtitle?: string;
  recaps: BillingRecap[];            // kandidat (semua status; yang lunas diabaikan dengan keterangan)
  locations: BillingLocation[];      // untuk nomor invoice otomatis (kode mitra)
  actions: BillingAction[];          // tombol simpan yang tersedia (urutan = urutan tampil, terakhir = utama)
  period?: { from?: string; to?: string }; // periode invoice (info PDF)
  onClose: () => void;
  // ctx.popup: untuk aksi 'wa', jendela kosong yang dibuka SAAT klik (sebelum await) supaya tidak diblokir pemblokir
  // popup (Safari); pemanggil mengarahkannya ke wa.me, atau menutupnya bila gagal.
  onSaved: (invoices: SavedInvoice[], action: BillingAction, ctx: { billedDate: string; note: string; popup: Window | null }) => void | Promise<void>;
}) {
  const toast = useToast();
  const [billedDate, setBilledDate] = useState(todayWib);
  const [note, setNote] = useState('');
  const [invoiceNos, setInvoiceNos] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<BillingAction | null>(null);

  const unpaid = useMemo(() => recaps.filter(r => r.paymentStatus === 'belum_lunas'), [recaps]);
  const skippedPaid = recaps.length - unpaid.length;
  // Default tercentang: semua rekap belum lunas yang belum punya invoice.
  const [checked, setChecked] = useState<Set<string>>(() => new Set(unpaid.filter(r => !r.invoice).map(r => r.id)));

  const groups = useMemo(() => {
    const m = new Map<string, { locationId: string; locationName: string; recaps: BillingRecap[] }>();
    for (const r of [...unpaid].sort((a, b) => (a.createdAt?.seconds ?? 0) - (b.createdAt?.seconds ?? 0))) {
      const key = r.locationId ?? '';
      const g = m.get(key) ?? { locationId: key, locationName: r.locationName, recaps: [] };
      g.recaps.push(r);
      m.set(key, g);
    }
    return [...m.values()].sort((a, b) => a.locationName.localeCompare(b.locationName, 'id'));
  }, [unpaid]);

  const selected = unpaid.filter(r => checked.has(r.id));
  const selectedTotal = selected.reduce((t, r) => t + dueOf(r), 0);
  const toggle = (id: string) => setChecked(s => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const placeholderNo = (locationId: string) => {
    const loc = locations.find(l => l.id === locationId);
    return loc && /^\d{4}-\d{2}-\d{2}$/.test(billedDate) ? defaultInvoiceNo(loc, billedDate) : 'Otomatis';
  };

  const save = async (action: BillingAction) => {
    if (selected.length === 0) { toast.error('Centang minimal satu rekap untuk ditagihkan.'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(billedDate)) { toast.error('Isi tanggal tagih.'); return; }
    const payload = {
      billedDate, note: note.trim(),
      groups: groups
        .map(g => ({ locationId: g.locationId, invoiceNo: (invoiceNos[g.locationId] ?? '').trim(), recapIds: g.recaps.filter(r => checked.has(r.id)).map(r => r.id), from: period?.from, to: period?.to }))
        .filter(g => g.recapIds.length > 0),
    };
    setSaving(action);
    const popup = action === 'wa' ? window.open('', '_blank') : null;
    let handedOff = false;
    try {
      const res = await fetch('/api/consignment/invoices', {
        method: 'POST', headers: { 'x-admin-auth': creds, 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      const d = await res.json().catch(() => ({})) as { invoices?: SavedInvoice[]; error?: string };
      if (!res.ok || !d.invoices) { toast.error(d.error ?? 'Gagal menyimpan invoice.'); return; }
      handedOff = true;
      await onSaved(d.invoices, action, { billedDate, note: payload.note, popup });
    } catch {
      toast.error('Gagal menyimpan invoice — periksa koneksi internet.');
    } finally {
      if (!handedOff) popup?.close();
      setSaving(null);
    }
  };

  const ACTION_META: Record<BillingAction, { label: string; icon: React.ReactNode }> = {
    save: { label: 'Tandai Ditagihkan', icon: <Check size={14} /> },
    pdf: { label: 'Simpan & Unduh PDF', icon: <FileText size={14} /> },
    wa: { label: 'Simpan & Kirim WA', icon: <MessageCircle size={14} /> },
  };

  return (
    <Modal onClose={() => !saving && onClose()} className="modal-lg">
      <div className="modal-accent" />
      <span className="modal-handle" />
      <div className="modal-header">
        <div className="modal-header-left">
          <div className="modal-icon"><Receipt size={17} /></div>
          <div>
            <p className="modal-title">{title}</p>
            <p className="modal-subtitle">{subtitle ?? 'Status bayar tidak berubah — rekap ditandai sudah ditagihkan ke mitra.'}</p>
          </div>
        </div>
        <Tooltip label="Tutup">
          <button onClick={onClose} disabled={!!saving} className="modal-close" aria-label="Tutup"><X size={14} /></button>
        </Tooltip>
      </div>
      <div className="modal-body">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Field label="Tanggal Tagih" required>
              <DateInput value={billedDate} onChange={setBilledDate} clearable={false} />
            </Field>
            <Field label="Catatan (opsional)">
              <input value={note} maxLength={INVOICE_NOTE_MAX} onChange={e => setNote(e.target.value)} className="input" placeholder="Mis. ditagih via WA ke Bu Ani, jatuh tempo akhir bulan" />
            </Field>
          </div>

          {skippedPaid > 0 && (
            <p className="text-[11px] px-3 py-2 rounded-lg" style={{ background: 'var(--surface-2)', color: 'var(--text-muted)' }}>
              {skippedPaid} rekap sudah lunas dilewati — hanya rekap belum lunas yang bisa ditagihkan.
            </p>
          )}

          {groups.length === 0 ? (
            <p className="text-sm text-center py-6" style={{ color: 'var(--text-muted)' }}>Tidak ada rekap belum lunas untuk ditagihkan.</p>
          ) : groups.map(g => {
            const gSel = g.recaps.filter(r => checked.has(r.id));
            return (
              <div key={g.locationId} className="rounded-xl" style={{ border: '1px solid var(--border-2)' }}>
                <div className="px-3 py-2.5 flex items-center justify-between gap-2 flex-wrap" style={{ borderBottom: '1px solid var(--border-2)' }}>
                  <p className="text-sm font-bold min-w-0 truncate">{g.locationName}</p>
                  <span className="text-xs tabular" style={{ color: 'var(--text-muted)' }}>{gSel.length} rekap · <b style={{ color: 'var(--danger)' }}>{formatRp(gSel.reduce((t, r) => t + dueOf(r), 0))}</b></span>
                </div>
                <div className="px-3 pt-2.5">
                  <label className="field-label">No. Invoice</label>
                  <input value={invoiceNos[g.locationId] ?? ''} maxLength={INVOICE_NO_MAX} disabled={gSel.length === 0}
                    onChange={e => setInvoiceNos(m => ({ ...m, [g.locationId]: e.target.value }))}
                    className="input" placeholder={`${placeholderNo(g.locationId)} (kosongkan = otomatis)`} />
                </div>
                <div className="p-2 flex flex-col gap-1">
                  {g.recaps.map(r => {
                    const lockedBy = r.invoice;
                    const on = checked.has(r.id);
                    return (
                      <label key={r.id} className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-xs"
                        style={{ background: on ? 'var(--accent-bg)' : undefined, opacity: lockedBy ? 0.6 : 1, cursor: lockedBy ? 'not-allowed' : 'pointer' }}>
                        <input type="checkbox" checked={on} disabled={!!lockedBy} onChange={() => toggle(r.id)} aria-label={`Tagihkan rekap ${g.locationName} ${fmtRecapDate(r.createdAt?.seconds)}`} />
                        <span className="flex-1 min-w-0">
                          Rekap {fmtRecapDate(r.createdAt?.seconds)}
                          {r.paymentState === 'sebagian' && <span className="badge badge-blue ml-1.5 text-[10px]">Sebagian</span>}
                          {lockedBy && <span className="ml-1.5" style={{ color: 'var(--text-muted)' }}>· sudah ditagihkan di {lockedBy.no} ({formatInvoiceDate(lockedBy.date)})</span>}
                        </span>
                        <span className="font-bold tabular flex-shrink-0" style={{ color: 'var(--danger)' }}>{formatRp(dueOf(r))}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {selected.length > 0 && (
            <div className="flex items-center justify-between px-4 py-3 rounded-xl" style={{ background: 'var(--accent-bg)' }}>
              <span className="text-sm font-bold">Total Ditagihkan ({selected.length} rekap)</span>
              <span className="text-lg font-extrabold tabular" style={{ color: 'var(--accent)' }}>{formatRp(selectedTotal)}</span>
            </div>
          )}
        </div>
      </div>
      <div className="modal-footer">
        <button onClick={onClose} disabled={!!saving} className="btn-ghost" style={{ flex: 1, justifyContent: 'center', padding: '10px 0' }}>Batal</button>
        {actions.map((a, i) => (
          <button key={a} onClick={() => void save(a)} disabled={!!saving || selected.length === 0}
            className={i === actions.length - 1 ? 'btn-primary' : 'btn-ghost'} style={{ flex: 2, justifyContent: 'center', padding: '10px 0' }}>
            {saving === a ? <Loader2 size={14} className="animate-spin" /> : ACTION_META[a].icon}
            {ACTION_META[a].label}
          </button>
        ))}
      </div>
    </Modal>
  );
}
