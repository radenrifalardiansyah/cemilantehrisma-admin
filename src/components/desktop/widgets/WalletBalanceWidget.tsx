'use client';

import { formatRp } from '@/lib/format';
import type { WidgetProps } from './registry';
import { useWidgetSummary } from './use-widget-summary';
import { WidgetStates } from './widget-ui';

interface Line { id: string; name: string; color: string; balance: number }
export interface WalletData { wallets: Line[]; total: number }

const MAX_ROWS: Record<string, number> = { m: 3, l: 6 };

// Saldo tiap dompet AKTIF + total (saldo bisa negatif; dompet nonaktif tidak ikut). Klik membuka jendela Dompet.
export default function WalletBalanceWidget({ size, active, creds, openTab }: WidgetProps) {
  const s = useWidgetSummary<WalletData>('wallets', creds, active, ['wallets']);
  const limit = MAX_ROWS[size] ?? 3;
  return (
    <div className="dsk-wg-data" data-size={size}>
      <WidgetStates s={s} label="saldo dompet">
        {d => {
          const rows = d.wallets.slice(0, limit);
          return (
            <>
              <button type="button" className="dsk-wg-link dsk-wg-stat" aria-label={`Total saldo ${formatRp(d.total)}. Buka Dompet`} onClick={() => openTab('wallets')}>
                <span className="dsk-wg-sub">Total saldo</span>
                <span className="dsk-wg-big" data-neg={d.total < 0 ? 'true' : undefined}>{formatRp(d.total)}</span>
              </button>
              {rows.length === 0 ? <p className="dsk-wg-note-msg">Belum ada dompet aktif</p> : (
                <ul className="dsk-wg-list">
                  {rows.map(w => (
                    <li key={w.id}>
                      <button type="button" className="dsk-wg-link dsk-wg-row" aria-label={`${w.name}: ${formatRp(w.balance)}. Buka Dompet`} onClick={() => openTab('wallets')}>
                        <span className="dsk-wg-dot" style={{ background: w.color }} aria-hidden="true" />
                        <span className="dsk-wg-rname">{w.name}</span>
                        <span className="dsk-wg-rval" data-neg={w.balance < 0 ? 'true' : undefined}>{formatRp(w.balance)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {d.wallets.length > rows.length && <span className="dsk-wg-sub">+{d.wallets.length - rows.length} dompet lain</span>}
            </>
          );
        }}
      </WidgetStates>
    </div>
  );
}
