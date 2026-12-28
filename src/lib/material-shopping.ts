import { parseStoredExtraCosts } from '@/lib/shipment-extra-costs';

// Daftar Belanja bahan baku (tabel material_shopping_items) — bentuk JSON ke frontend.

export interface ShoppingItemRow {
  id: string;
  material_id: string;
  material_name: string;
  material_unit: string;
  qty: string;
  price: string | null;
  note: string | null;
  shopping_date: string;
  supplier_id: string | null;
  supplier_name: string;
  checked: boolean;
  status: string;
  purchase_id: string | null;
  created_by: string | null;
  created_at: Date;
  done_at: Date | null;
  purchase_wallet_id?: string | null;
  purchase_payment_status?: string | null;
  purchase_extra_costs?: unknown;
  po_id?: string | null;
  po_number?: string | null;
  gr_number?: string | null;
}

export function rowToShoppingItem(r: ShoppingItemRow) {
  return {
    id: r.id,
    materialId: r.material_id,
    materialName: r.material_name,
    unit: r.material_unit,
    qty: Number(r.qty),
    price: r.price != null ? Number(r.price) : null,
    note: r.note ?? '',
    shoppingDate: r.shopping_date,
    supplierId: r.supplier_id ?? undefined,
    supplierName: r.supplier_name ?? '',
    checked: r.checked,
    status: r.status as 'pending' | 'done',
    purchaseId: r.purchase_id ?? undefined,
    createdBy: r.created_by ?? undefined,
    createdAt: r.created_at.toISOString(),
    doneAt: r.done_at ? r.done_at.toISOString() : undefined,
    walletId: r.purchase_wallet_id ?? undefined,
    paymentStatus: (r.purchase_payment_status as 'lunas' | 'belum_lunas' | null) ?? undefined,
    poId: r.po_id ?? undefined,
    poNumber: r.po_number ?? undefined,
    grNumber: r.gr_number ?? undefined,
    purchaseExtraCosts: parseStoredExtraCosts(r.purchase_extra_costs),
  };
}
