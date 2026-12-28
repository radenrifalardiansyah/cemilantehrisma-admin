import type { ShoppingListPDFData } from '@/lib/pdf/ShoppingListPDF';
import { costName, totalExtraCosts, type PurchaseExtraCost } from '@/lib/purchase-extra-costs';

// Model + pembentuk data PDF Daftar Belanja. MURNI (tanpa DB/HTTP/node:crypto/react-pdf) — dipakai bersama oleh panel
// (klien, PDF unduhan) dan rute publik /b/[code] (server), supaya kedua PDF berasal dari satu sumber.

export interface ShoppingItem {
  id: string; materialId: string; materialName: string; unit: string;
  qty: number; price: number | null; note: string;
  shoppingDate: string; supplierId?: string; supplierName: string;
  checked: boolean; status: 'pending' | 'done'; purchaseId?: string; doneAt?: string;
  walletId?: string; paymentStatus?: 'lunas' | 'belum_lunas'; createdBy?: string;
  /** Biaya tambahan pembelian hasil proses item ini (sama untuk semua item dari pembelian itu). */
  purchaseExtraCosts?: PurchaseExtraCost[];
  /** Purchase Order asal ("Ambil dari PO"). */
  poId?: string; poNumber?: string;
  /** Diterima lewat GR ini (bukan diproses dari daftar): hanya bisa dibatalkan lewat GR-nya. */
  grNumber?: string;
}

// Satu daftar belanja = kumpulan item dengan tanggal + supplier yang sama (otomatis tergabung).
export interface ShoppingGroup {
  key: string; date: string; supplierId?: string; supplierName: string;
  items: ShoppingItem[]; pending: ShoppingItem[]; checked: ShoppingItem[];
  /** Total barang saja; `grandTotal` = barang + biaya tambahan. */
  total: number; grandTotal: number;
  /** Rencana biaya (belum tercatat) dan biaya yang sudah tercatat lewat pembelian. */
  plannedCosts: PurchaseExtraCost[]; paidCosts: PurchaseExtraCost[]; extraTotal: number;
  notes: string[]; poNumbers: string[]; walletIds: string[]; unpaid: boolean; imported: boolean; status: 'menunggu' | 'belanja' | 'sebagian' | 'selesai';
}

export const SHOPPING_STATUS_LABEL: Record<ShoppingGroup['status'], string> = {
  menunggu: 'Menunggu', belanja: 'Sedang belanja', sebagian: 'Sebagian', selesai: 'Selesai',
};

export const NO_SUPPLIER = 'Tanpa supplier';

// Kunci pengelompokan supplier: id terdaftar, atau nama (huruf kecil, tanpa spasi pinggir) untuk toko/warung lain.
export const supplierKeyOf = (i: { supplierId?: string; supplierName: string }) =>
  i.supplierId ? `id:${i.supplierId}` : `n:${i.supplierName.trim().toLowerCase()}`;

export function buildGroups(items: ShoppingItem[], planned: Record<string, PurchaseExtraCost[]> = {}): ShoppingGroup[] {
  const map = new Map<string, ShoppingItem[]>();
  items.forEach(i => {
    const key = `${i.shoppingDate}|${supplierKeyOf(i)}`;
    map.set(key, [...(map.get(key) ?? []), i]);
  });
  return [...map.entries()].map(([key, list]) => {
    const pending = list.filter(i => i.status === 'pending');
    const done = list.filter(i => i.status === 'done');
    const checked = pending.filter(i => i.checked);
    const status: ShoppingGroup['status'] = pending.length === 0 ? 'selesai' : done.length > 0 ? 'sebagian' : checked.length > 0 ? 'belanja' : 'menunggu';
    const total = list.reduce((s, i) => s + i.qty * (i.price ?? 0), 0);
    const plannedCosts = pending.length > 0 ? planned[key] ?? [] : [];
    const paidCosts = [...new Map(done.filter(i => i.purchaseId).map(i => [i.purchaseId, i.purchaseExtraCosts ?? []])).values()].flat();
    const extraTotal = totalExtraCosts([...paidCosts, ...plannedCosts]);
    return {
      key, date: list[0].shoppingDate, supplierId: list[0].supplierId, supplierName: list[0].supplierName,
      items: list, pending, checked,
      total, grandTotal: total + extraTotal, plannedCosts, paidCosts, extraTotal,
      notes: [...new Set(list.map(i => i.note.trim()).filter(Boolean))],
      poNumbers: [...new Set(list.map(i => i.poNumber).filter((p): p is string => !!p))],
      walletIds: [...new Set(done.map(i => i.walletId).filter((w): w is string => !!w))],
      unpaid: done.some(i => i.paymentStatus === 'belum_lunas'),
      imported: list.some(i => i.createdBy === 'import-pembelian'),
      status,
    };
  });
}

export const formatQty = (n: number) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(n);

export const formatDateLong = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/** Label waktu pembuatan PDF. `timeZone` diisi di server (zona proses server = UTC), klien memakai zona perangkat. */
export const shoppingPdfGeneratedAt = (d = new Date(), timeZone?: string) =>
  d.toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone });

/** Data PDF satu tanggal: per supplier ada tabel item + subtotal, ditutup total tanggal. */
export function buildShoppingPdfData(
  date: string, gs: ShoppingGroup[],
  ctx: { no: number; walletNames: Record<string, string>; generatedAt: string },
): ShoppingListPDFData {
  const supplierLabel = (g: { supplierName: string }) => g.supplierName.trim() || NO_SUPPLIER;
  const walletLabel = (g: ShoppingGroup) => g.walletIds.map(id => ctx.walletNames[id] ?? 'Dompet dihapus').join(', ') || '-';
  return {
    no: ctx.no,
    dateLabel: formatDateLong(date),
    generatedAt: ctx.generatedAt,
    itemCount: gs.reduce((t, g) => t + g.items.length, 0), grandTotal: gs.reduce((t, g) => t + g.grandTotal, 0),
    suppliers: gs.slice().sort((a, b) => (a.supplierName || '￿').localeCompare(b.supplierName || '￿')).map(g => ({
      name: supplierLabel(g), notes: [...g.notes, ...(g.poNumbers.length > 0 ? [`Dari ${g.poNumbers.join(', ')}`] : [])].join(' · '), wallet: walletLabel(g),
      status: SHOPPING_STATUS_LABEL[g.status] + (g.unpaid ? ' (belum lunas)' : ''),
      total: g.grandTotal,
      costs: [...g.paidCosts, ...g.plannedCosts].map(c => ({ name: costName(c), amount: c.amount })),
      items: g.items.map((i, idx) => ({
        no: idx + 1, name: i.materialName, qty: formatQty(i.qty), unit: i.unit,
        price: i.price, subtotal: i.qty * (i.price ?? 0), bought: i.status === 'done',
      })),
    })),
  };
}
