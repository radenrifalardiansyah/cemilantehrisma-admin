'use client';

import type { WidgetProps } from './registry';
import { useWidgetSummary } from './use-widget-summary';
import { WidgetStates } from './widget-ui';

interface Item { id: string; name: string; qty: number; min: number; unit?: string }
interface List { count: number; items: Item[] }
export interface LowStockData { products: List; materials?: List }

const num = (n: number) => n.toLocaleString('id-ID');
const MAX_ROWS: Record<string, number> = { m: 5, l: 8 };

/** Gabungkan produk dan bahan baku (bila ada), urut dari yang paling tipis (stok/batas), batasi baris sesuai ukuran. */
export function mergeLowRows(d: LowStockData, limit: number): { kind: 'products' | 'materials'; item: Item }[] {
  const all = [
    ...d.products.items.map(item => ({ kind: 'products' as const, item })),
    ...(d.materials?.items ?? []).map(item => ({ kind: 'materials' as const, item })),
  ];
  all.sort((a, b) => a.item.qty / a.item.min - b.item.qty / b.item.min || a.item.name.localeCompare(b.item.name, 'id'));
  return all.slice(0, limit);
}

// Stok menipis (produk dan, bila pengguna berizin, bahan baku) dengan aturan ambang yang sama dengan Dashboard. Klik baris membuka jendela Produk / Bahan Baku.
export default function LowStockWidget({ size, active, creds, openTab }: WidgetProps) {
  const s = useWidgetSummary<LowStockData>('lowstock', creds, active, ['products', 'procurement']);
  const limit = MAX_ROWS[size] ?? 5;
  return (
    <div className="dsk-wg-data" data-size={size}>
      <WidgetStates s={s} label="stok">
        {d => {
          const rows = mergeLowRows(d, limit);
          const total = d.products.count + (d.materials?.count ?? 0);
          if (total === 0) return <p className="dsk-wg-note-msg">Semua stok aman</p>;
          return (
            <>
              <ul className="dsk-wg-list">
                {rows.map(({ kind, item }) => (
                  <li key={`${kind}:${item.id}`}>
                    <button type="button" className="dsk-wg-link dsk-wg-row" aria-label={`${item.name}: sisa ${num(item.qty)}${item.unit ? ` ${item.unit}` : ''} dari batas ${num(item.min)}. Buka ${kind === 'products' ? 'Produk' : 'Bahan Baku'}`}
                      onClick={() => openTab(kind === 'products' ? 'products' : 'materials')}>
                      <span className="dsk-wg-rname">{item.name}</span>
                      <span className="dsk-wg-rval">{num(item.qty)}<small>/{num(item.min)}{item.unit ? ` ${item.unit}` : ''}</small></span>
                    </button>
                  </li>
                ))}
              </ul>
              {total > rows.length && <span className="dsk-wg-sub">+{num(total - rows.length)} lainnya</span>}
            </>
          );
        }}
      </WidgetStates>
    </div>
  );
}
