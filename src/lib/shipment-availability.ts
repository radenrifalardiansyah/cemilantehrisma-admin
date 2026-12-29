// Stok yang masih bisa dikirim di form Mitra > Kirim Stok. Modul MURNI (dipakai API & ConsignmentTab).
// Draft belum memotong stok fisik, tetapi pcs-nya sudah "dipesan": dikurangkan di sini supaya terlihat
// berapa pcs yang masih harus ditambah. Hanya panduan — approve tetap memvalidasi stok fisik.

/** Pcs satu produk di draft lain: `warehouse` = draft dari gudang ini, `all` = draft dari semua gudang. */
export interface DraftReserve { warehouse: number; all: number }

export function draftReserves(
  drafts: { warehouseId: string | null; items: { productId: string; qty: number }[] }[], warehouseId: string,
): Record<string, DraftReserve> {
  const out: Record<string, DraftReserve> = {};
  for (const d of drafts) {
    for (const it of d.items) {
      const qty = Number(it.qty) || 0;
      const r = (out[it.productId] ??= { warehouse: 0, all: 0 });
      r.all += qty;
      if (d.warehouseId === warehouseId) r.warehouse += qty;
    }
  }
  return out;
}

export interface SendAvailability {
  /** Sisa yang bisa dikirim setelah draft lain; negatif = draft yang ada saja sudah melebihi stok. */
  available: number;
  /** Stok fisik & pcs draft dari sisi yang membatasi (gudang asal atau toko). */
  stock: number;
  draftQty: number;
  wsQty: number;
  limitedByStore: boolean;
}

// Stok toko berlaku lintas gudang, jadi dikurangi draft dari SEMUA gudang; stok gudang hanya draft gudang itu.
export function sendAvailability(wsQty: number, storeQty: number | null, draft: DraftReserve = { warehouse: 0, all: 0 }): SendAvailability {
  const ws = wsQty - draft.warehouse;
  const store = storeQty == null ? Infinity : storeQty - draft.all;
  return storeQty != null && store < ws
    ? { available: store, stock: storeQty, draftQty: draft.all, wsQty, limitedByStore: true }
    : { available: ws, stock: wsQty, draftQty: draft.warehouse, wsQty, limitedByStore: false };
}
