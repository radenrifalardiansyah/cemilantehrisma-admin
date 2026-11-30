'use client';

import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { formatRp } from '@/lib/format';
import type { WidgetProps } from './registry';
import { useWidgetSummary } from './use-widget-summary';
import { WidgetStates } from './widget-ui';

export interface SalesData {
  date: string; today: { revenue: number; count: number }; yesterday: { revenue: number; count: number };
  /** Bagian konsinyasi (rekap Mitra) dari total di atas; opsional untuk data lama. */
  consignment?: { today: { revenue: number; count: number }; yesterday: { revenue: number; count: number } };
}

/** Selisih vs kemarin: arah, nominal, dan persen (null bila kemarin 0 sehingga persen tak terdefinisi). */
export function salesDelta(today: number, yesterday: number): { dir: 'up' | 'down' | 'flat'; diff: number; pct: number | null } {
  const diff = today - yesterday;
  return { dir: diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat', diff, pct: yesterday > 0 ? Math.round((diff / yesterday) * 100) : null };
}

// Penjualan hari ini (WIB) = POS + Online + Konsinyasi dengan definisi omzet Dashboard; dibanding kemarin. Klik membuka jendela Pesanan.
export default function SalesTodayWidget({ size, active, creds, openTab }: WidgetProps) {
  const s = useWidgetSummary<SalesData>('sales', creds, active, ['products', 'wallets']);
  return (
    <div className="dsk-wg-data" data-size={size}>
      <WidgetStates s={s} label="penjualan">
        {d => {
          const delta = salesDelta(d.today.revenue, d.yesterday.revenue);
          const Icon = delta.dir === 'up' ? ArrowUpRight : delta.dir === 'down' ? ArrowDownRight : Minus;
          const pct = delta.pct === null ? '' : ` (${delta.diff > 0 ? '+' : ''}${delta.pct}%)`;
          const text = delta.dir === 'flat' ? 'Sama dengan kemarin' : `${delta.dir === 'up' ? 'Naik' : 'Turun'} ${formatRp(Math.abs(delta.diff))}${pct} dari kemarin`;
          return (
            <button type="button" className="dsk-wg-link dsk-wg-stat" aria-label={`Penjualan hari ini ${formatRp(d.today.revenue)}, ${d.today.count} transaksi${d.consignment ? `, termasuk konsinyasi ${formatRp(d.consignment.today.revenue)}` : ''}. ${text}. Buka Pesanan`} onClick={() => openTab('orders')}>
              <span className="dsk-wg-big">{formatRp(d.today.revenue)}</span>
              <span className="dsk-wg-sub">{d.today.count} transaksi hari ini · POS + Online + Konsinyasi</span>
              <span className="dsk-wg-delta" data-dir={delta.dir}><Icon size={13} aria-hidden="true" /> {text}</span>
              {size === 'm' && d.consignment && <span className="dsk-wg-sub">Konsinyasi: {formatRp(d.consignment.today.revenue)} · {d.consignment.today.count} rekap/pembayaran</span>}
              {size === 'm' && <span className="dsk-wg-sub">Kemarin: {formatRp(d.yesterday.revenue)} · {d.yesterday.count} transaksi</span>}
            </button>
          );
        }}
      </WidgetStates>
    </div>
  );
}
