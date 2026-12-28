'use client';

import { Plus, X } from 'lucide-react';
import SearchSelect from '@/components/SearchSelect';
import NumberInput from '@/components/NumberInput';
import Tooltip from '@/components/Tooltip';
import { formatRp } from '@/lib/format';
import { SHIPMENT_EXTRA_COST_MAX_ROWS, SHIPMENT_EXTRA_COST_TYPES } from '@/lib/shipment-extra-costs';
import { EMPTY_COST_ROW, PURCHASE_EXTRA_COST_TYPES, costRowProblem, rowsToCosts, totalExtraCosts, type CostRow } from '@/lib/purchase-extra-costs';

const fieldLabel: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 5, display: 'block' };

interface Props {
  rows: CostRow[];
  onChange: (rows: CostRow[]) => void;
  walletOptions: { value: string; label: string; sublabel?: string }[];
  /** id dompet → nama, untuk dompet tersimpan yang kini nonaktif. */
  walletNames: Record<string, string>;
  /** Dompet yang dipakai bila baris tidak memilih sendiri; null = tahap rencana, dompet belum wajib. */
  fallbackWallet: string | null;
  hint: string;
}

// Biaya Admin / Biaya Lain-lain untuk Pembelian bahan baku & Daftar Belanja.
export default function ExtraCostsEditor({ rows, onChange, walletOptions, walletNames, fallbackWallet, hint }: Props) {
  const update = (i: number, p: Partial<CostRow>) => onChange(rows.map((r, idx) => idx === i ? { ...r, ...p } : r));
  const total = totalExtraCosts(rowsToCosts(rows));
  const emptyWallet = { value: '', label: fallbackWallet ? `Ikut dompet utama (${walletNames[fallbackWallet] ?? 'Dompet'})` : fallbackWallet === null ? 'Pilih nanti saat diproses' : '– Pilih dompet –' };
  const optionsFor = (id: string) => [
    emptyWallet, ...walletOptions,
    ...(id && !walletOptions.some(o => o.value === id) ? [{ value: id, label: `${walletNames[id] ?? 'Dompet'} (nonaktif)` }] : []),
  ];
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <span style={{ ...fieldLabel, marginBottom: 0 }}>Biaya Tambahan (Admin / Lain-lain)</span>
        {total > 0 && <span className="text-xs font-bold tabular" style={{ color: 'var(--danger)' }}>{formatRp(total)}</span>}
      </div>
      <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>{hint}</p>
      {rows.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
          {rows.map((row, i) => {
            const problem = costRowProblem(row, fallbackWallet);
            return (
              <div key={i} className="p-3 rounded-xl" style={{ border: `1px solid ${problem ? 'var(--danger)' : 'var(--border-2)'}` }}>
                <div className="flex items-center gap-2 mb-2">
                  <div className="flex gap-1 flex-wrap" role="radiogroup" aria-label={`Jenis biaya baris ${i + 1}`} style={{ flex: 1, minWidth: 0 }}>
                    {PURCHASE_EXTRA_COST_TYPES.map(t => (
                      <button key={t} type="button" role="radio" aria-checked={row.type === t} onClick={() => update(i, { type: t })}
                        className="px-2.5 py-1 rounded-lg text-xs font-bold"
                        style={row.type === t ? { background: 'var(--accent)', color: '#fff' } : { background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
                        {SHIPMENT_EXTRA_COST_TYPES[t].label}
                      </button>
                    ))}
                  </div>
                  <Tooltip label="Hapus biaya">
                    <button type="button" onClick={() => onChange(rows.filter((_, idx) => idx !== i))} className="btn-ghost p-2 flex-shrink-0" style={{ color: 'var(--danger)' }} aria-label={`Hapus biaya baris ${i + 1}`}>
                      <X size={14} />
                    </button>
                  </Tooltip>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label style={fieldLabel} htmlFor={`extra-cost-amount-${i}`}>Nominal</label>
                    <NumberInput id={`extra-cost-amount-${i}`} value={row.amount} onChange={raw => update(i, { amount: raw })} placeholder="0" />
                  </div>
                  <div>
                    <span style={fieldLabel}>Dompet</span>
                    <SearchSelect value={row.walletId} onChange={id => update(i, { walletId: id })}
                      options={optionsFor(row.walletId)} placeholder={emptyWallet.label} searchPlaceholder="Cari dompet…" />
                  </div>
                </div>
                <div className="mt-2">
                  <label style={fieldLabel} htmlFor={`extra-cost-label-${i}`}>Keterangan{row.type === 'lain' ? <span style={{ color: 'var(--danger)' }}> *</span> : ' (opsional)'}</label>
                  <input id={`extra-cost-label-${i}`} value={row.label} maxLength={100} onChange={e => update(i, { label: e.target.value })} className="input"
                    placeholder={row.type === 'admin' ? 'Mis. admin transfer, admin aplikasi' : 'Mis. ongkir, parkir, bensin'} />
                </div>
                {problem && <p className="text-[11px] mt-1.5" style={{ color: 'var(--danger)' }}>{problem}</p>}
              </div>
            );
          })}
        </div>
      )}
      {rows.length < SHIPMENT_EXTRA_COST_MAX_ROWS && (
        <button type="button" onClick={() => onChange([...rows, { ...EMPTY_COST_ROW }])} className="flex items-center gap-1 text-xs font-bold mt-2.5" style={{ color: 'var(--accent)' }}>
          <Plus size={12} /> Tambah Biaya
        </button>
      )}
    </div>
  );
}
