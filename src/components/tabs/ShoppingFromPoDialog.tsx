'use client';

import { useEffect, useState } from 'react';
import { Check, ClipboardList, Loader2, X } from 'lucide-react';
import Modal from '@/components/Modal';
import SearchSelect from '@/components/SearchSelect';
import Tooltip from '@/components/Tooltip';
import { DateInput } from '@/components/DateTimeInput';
import { useToast } from '@/components/Toast';
import { formatRp } from '@/lib/format';
import { formatDateLong, formatQty } from '@/lib/shopping-pdf-data';
import type { PoAvailableItem } from '@/lib/shopping-from-po';

interface PoOption { id: string; poNumber: string; supplierName: string; date: string; expectedDate: string | null; items: PoAvailableItem[] }
interface Props { creds: string; today: string; onClose: () => void; onDone: () => void }
const fieldLabel: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 5, display: 'block' };

// "Ambil dari PO": pilih Purchase Order bahan baku, tinjau sisa yang belum diterima, lalu salin ke Daftar Belanja.
export default function ShoppingFromPoDialog({ creds, today, onClose, onDone }: Props) {
  const toast = useToast();
  const [pos, setPos] = useState<PoOption[] | null>(null);
  const [error, setError] = useState('');
  const [poId, setPoId] = useState('');
  const [date, setDate] = useState(today);
  // Qty per bahan (teks); kosong = tidak diambil.
  const [qty, setQty] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let off = false;
    fetch('/api/material-shopping/from-po', { headers: { 'x-admin-auth': creds } })
      .then(async r => {
        const d = await r.json().catch(() => ({})) as { purchaseOrders?: PoOption[]; error?: string };
        if (off) return;
        if (r.ok) setPos(d.purchaseOrders ?? []); else setError(d.error ?? 'Gagal memuat PO.');
      })
      .catch(() => { if (!off) setError('Gagal memuat PO — periksa koneksi internet.'); });
    return () => { off = true; };
  }, [creds]);

  const po = pos?.find(p => p.id === poId);
  const pick = (id: string) => {
    setPoId(id);
    setQty(Object.fromEntries((pos?.find(p => p.id === id)?.items ?? []).map(i => [i.materialId, String(i.qty)])));
  };
  const num = (i: PoAvailableItem) => parseFloat(qty[i.materialId] ?? '') || 0;
  const chosen = po?.items.filter(i => num(i) > 0) ?? [];
  const over = chosen.filter(i => num(i) > i.qty + 1e-9);
  const total = chosen.reduce((t, i) => t + num(i) * i.price, 0);

  const save = async () => {
    if (!po || chosen.length === 0 || over.length > 0 || !date) return;
    setSaving(true);
    try {
      const r = await fetch('/api/material-shopping/from-po', {
        method: 'POST', headers: { 'x-admin-auth': creds, 'Content-Type': 'application/json' },
        body: JSON.stringify({ poId: po.id, date, items: chosen.map(i => ({ materialId: i.materialId, qty: num(i) })) }),
      });
      const d = await r.json().catch(() => ({})) as { error?: string };
      if (!r.ok) { toast.error(d.error ?? 'Gagal mengambil item PO.'); return; }
      toast.success(`${chosen.length} item ${po.poNumber} masuk ke Daftar Belanja.`);
      onDone();
    } catch { toast.error('Gagal mengambil item PO — periksa koneksi internet.'); }
    finally { setSaving(false); }
  };

  return (
    <Modal onClose={() => !saving && onClose()} className="modal-lg">
      <div className="modal-accent" />
      <span className="modal-handle" />
      <div className="modal-header">
        <div className="modal-header-left">
          <div className="modal-icon"><ClipboardList size={17} /></div>
          <div>
            <p className="modal-title">Ambil dari PO</p>
            <p className="modal-subtitle">Sisa Purchase Order bahan baku yang belum diterima</p>
          </div>
        </div>
        <Tooltip label="Tutup"><button onClick={onClose} className="modal-close" aria-label="Tutup"><X size={14} /></button></Tooltip>
      </div>
      <div className="modal-body" style={{ overflowX: 'hidden' }}>
        {error ? <p className="text-sm" style={{ color: 'var(--danger)' }}>{error}</p>
          : !pos ? <div className="flex justify-center py-8"><Loader2 size={18} className="animate-spin" /></div>
          : pos.length === 0 ? <p className="text-sm text-center py-8" style={{ color: 'var(--text-muted)' }}>Tidak ada PO yang bisa diambil. PO harus sudah di-approve, belum diterima penuh, dan belum ada di Daftar Belanja.</p>
          : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <span style={fieldLabel}>Purchase Order</span>
                <SearchSelect value={poId} onChange={pick} placeholder="– Pilih PO –" searchPlaceholder="Cari nomor PO / supplier…"
                  options={pos.map(p => ({ value: p.id, label: `${p.poNumber} · ${p.supplierName}`, sublabel: `${formatDateLong(p.date)} · ${p.items.length} bahan` }))} />
              </div>
              <div>
                <span style={fieldLabel}>Tanggal Belanja</span>
                <DateInput value={date} onChange={setDate} />
              </div>
            </div>
            {po && (
              <>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <span style={{ ...fieldLabel, marginBottom: 0 }}>Bahan baku — kosongkan qty yang tidak ikut dibelanjakan</span>
                  {po.items.map(i => (
                    <div key={i.materialId} className="p-3 rounded-xl flex flex-wrap items-center gap-3" style={{ border: `1px solid ${over.includes(i) ? 'var(--danger)' : 'var(--border-2)'}` }}>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold break-words" style={{ color: 'var(--text-primary)' }}>{i.materialName}</p>
                        <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          Sisa {formatQty(i.qty)} dari {formatQty(i.orderedQty)} {i.unit}{i.inListQty > 0 ? ` · ${formatQty(i.inListQty)} sudah di daftar belanja` : ''} · {formatRp(i.price)}/{i.unit}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input type="number" inputMode="decimal" min="0" max={i.qty} aria-label={`Qty ${i.materialName}`} value={qty[i.materialId] ?? ''}
                          onChange={e => setQty(q => ({ ...q, [i.materialId]: e.target.value }))} className="input text-right" style={{ width: 90 }} />
                        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{i.unit}</span>
                      </div>
                    </div>
                  ))}
                </div>
                {over.length > 0 && <p className="text-xs" style={{ color: 'var(--danger)' }}>Qty melebihi sisa PO: {over.map(i => i.materialName).join(', ')}.</p>}
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Saat daftar ini diproses jadi pembelian, barangnya dihitung sebagai penerimaan PO. Jangan dibuatkan GR lagi untuk barang yang sama.
                </p>
                <div className="flex items-center justify-between px-4 py-3 rounded-xl" style={{ background: 'var(--accent-bg)' }}>
                  <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Perkiraan Total ({chosen.length} item)</span>
                  <span className="text-lg font-extrabold tabular" style={{ color: 'var(--accent)' }}>{formatRp(total)}</span>
                </div>
              </>
            )}
          </div>
        )}
      </div>
      <div className="modal-footer">
        <button onClick={onClose} disabled={saving} className="btn-ghost" style={{ flex: 1, justifyContent: 'center', padding: '10px 0' }}>Batal</button>
        <button onClick={save} disabled={saving || !po || !date || chosen.length === 0 || over.length > 0} className="btn-primary" style={{ flex: 2, justifyContent: 'center', padding: '10px 0' }}>
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} {saving ? 'Menyimpan…' : 'Masukkan ke Daftar Belanja'}
        </button>
      </div>
    </Modal>
  );
}
