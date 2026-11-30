'use client';

import type { WidgetProps } from './registry';
import { useWidgetSummary } from './use-widget-summary';
import { WidgetStates } from './widget-ui';

export interface OrdersData { waiting: number; processing: number; shipping: number; ready: number; unpaid: number }

const num = (n: number) => n.toLocaleString('id-ID');

// Pesanan online yang belum selesai menurut status layanan (Menunggu konfirmasi, Diproses, Dikirim, Siap diambil) + yang belum lunas. Klik membuka jendela Pesanan.
export default function OrdersPendingWidget({ size, active, creds, openTab }: WidgetProps) {
  const s = useWidgetSummary<OrdersData>('orders', creds, active, ['products', 'wallets']);
  return (
    <div className="dsk-wg-data" data-size={size}>
      <WidgetStates s={s} label="pesanan">
        {d => {
          const total = d.waiting + d.processing + d.shipping + d.ready;
          const rows: [string, number][] = [['Menunggu konfirmasi', d.waiting], ['Diproses', d.processing], ['Dikirim', d.shipping], ['Siap diambil', d.ready]];
          return (
            <button type="button" className="dsk-wg-link dsk-wg-stat" aria-label={`${total} pesanan online perlu diproses, ${d.waiting} menunggu konfirmasi, ${d.unpaid} belum lunas. Buka Pesanan`} onClick={() => openTab('orders')}>
              <span className="dsk-wg-big">{num(total)}</span>
              <span className="dsk-wg-sub">Pesanan website belum selesai</span>
              {size === 'm' ? (
                <span className="dsk-wg-chips">
                  {rows.map(([l, n]) => <span key={l} className="dsk-wg-chip" data-hot={l === 'Menunggu konfirmasi' && n > 0 ? 'true' : undefined}>{l} <b>{num(n)}</b></span>)}
                  <span className="dsk-wg-chip" data-hot={d.unpaid > 0 ? 'true' : undefined}>Belum lunas <b>{num(d.unpaid)}</b></span>
                </span>
              ) : (
                <span className="dsk-wg-sub">{num(d.waiting)} menunggu konfirmasi{d.unpaid > 0 ? ` · ${num(d.unpaid)} belum lunas` : ''}</span>
              )}
            </button>
          );
        }}
      </WidgetStates>
    </div>
  );
}
