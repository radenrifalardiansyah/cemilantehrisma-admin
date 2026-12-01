// Logika murni mode "Pesanan PO" di Kasir (PosTab): katalog terbatas ke produk periode, harga PO, sisa kuota,
// dan teks kegagalan 409 po_issue. Tanpa React/DOM supaya mudah dites.
import type { PosProduct } from '@/lib/pos-types';

export interface PoActiveItem { productId: string; productName: string; quota: number; used: number; remaining: number; priceOverride: number | null }
export interface PoActivePeriod {
  id: string; name: string; opensAt: string; closesAt: string;
  pickupDate: string | null; pickupNote: string | null; paymentNote: string | null;
  items: PoActiveItem[];
}

/** Produk katalog Kasir yang ikut periode: harga = harga PO bila ada (server tetap memakai harga server). `remaining` dibawa untuk kartu. */
export type PoCatalogProduct = PosProduct & { poRemaining: number };

export function buildPoCatalog(products: PosProduct[], period: PoActivePeriod | null): PoCatalogProduct[] {
  if (!period) return [];
  const byId = new Map(period.items.map(i => [i.productId, i]));
  return products.flatMap(p => {
    const it = byId.get(p.id);
    if (!it) return [];
    return [{ ...p, price: it.priceOverride ?? p.price, openPO: true, poRemaining: Math.max(0, it.remaining) }];
  });
}

/** Batas qty di keranjang untuk satu produk PO (sisa kuota). */
export function poMaxQty(period: PoActivePeriod | null, productId: string): number {
  return Math.max(0, period?.items.find(i => i.productId === productId)?.remaining ?? 0);
}

export interface PoIssueBody {
  error?: string; code?: string;
  items?: { name: string; reason: 'quota' | 'closed' | 'mixed' | 'not_open'; available?: number }[];
}

const REASON_TEXT: Record<string, string> = {
  quota: 'kuota tidak cukup', closed: 'periode sudah tutup', mixed: 'tidak boleh dicampur dengan produk non-PO', not_open: 'tidak ada di periode PO yang buka',
};

/** Pesan untuk kasir: pesan server apa adanya + rincian per produk bila ada. */
export function poIssueMessage(body: PoIssueBody): string {
  const head = body.error ?? 'Pesanan PO ditolak.';
  if (body.code !== 'po_issue' || !body.items?.length) return head;
  const lines = body.items.map(i => {
    const extra = i.reason === 'quota' && typeof i.available === 'number' ? ` (sisa ${i.available})` : '';
    return `${i.name}: ${REASON_TEXT[i.reason] ?? i.reason}${extra}`;
  });
  return `${head} ${lines.join('; ')}.`;
}
