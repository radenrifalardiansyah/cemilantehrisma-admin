import type { Action } from '@/types/rbac';

export interface FeatureKeyDef {
  key: string;
  label: string;
  actions: Action[];
}

const CRUD: Action[] = ['view', 'create', 'edit', 'delete'];

// Single source of truth for every permission scope in the app. Used by:
// route guards (src/lib/rbac.ts), the Struktur Menu featureKey picker,
// and the Hak Akses Role matrix.
export const FEATURE_KEYS: FeatureKeyDef[] = [
  { key: 'dashboard',       label: 'Analitik',           actions: ['view'] },
  { key: 'pos',              label: 'Kasir',              actions: ['view', 'create'] },
  { key: 'orders',           label: 'Pesanan',            actions: CRUD },
  // PO berperiode: view = lihat periode/peserta/rekap/export (dan periode aktif di Kasir); create/edit = buat, ubah, buka/tutup periode; delete = hapus periode tanpa pesanan.
  { key: 'po-periods',       label: 'PO Berperiode',      actions: CRUD },
  { key: 'products',         label: 'Produk',             actions: CRUD },
  { key: 'categories',       label: 'Kategori',           actions: CRUD },
  { key: 'resellers',        label: 'Reseller',           actions: CRUD },
  { key: 'customers',        label: 'Pelanggan',          actions: CRUD },
  { key: 'storefront-customers', label: 'Akun Storefront', actions: ['view', 'delete'] },
  { key: 'reviews',          label: 'Ulasan',             actions: ['view', 'edit', 'delete'] },
  // `approve` = meng-approve/menolak Kirim Stok (draft → approved/ditolak); efek stok baru terjadi saat approve.
  { key: 'consignment',      label: 'Mitra',              actions: [...CRUD, 'approve'] },
  // Teruskan Stok WA (menu sendiri di modul Mitra): view = lihat status & riwayat; edit = pemetaan grup, pengaturan, sinkron grup.
  { key: 'wa-forward',       label: 'Teruskan Stok WA',   actions: ['view', 'edit'] },
  // Laporan Harian Mitra (menu Laporan di modul Manajemen): kirim, jual, retur, reject & stok akhir per hari.
  { key: 'mitra-report',     label: 'Laporan Harian Mitra', actions: ['view'] },
  { key: 'consign',          label: 'Titip Jual',         actions: CRUD },
  // Opname & Jurnal Kas Lapak = menu sendiri di bawah folder Titip Jual (data & API-nya tetap dijaga 'consign').
  { key: 'consign-opname',   label: 'Opname Titipan',     actions: ['view', 'create', 'delete'] },
  { key: 'consign-journal',  label: 'Dompet Lapak',   actions: ['view', 'edit'] },
  // Produk toko di lapak: view; create = kirim/retur/rekap setoran; edit = harga & bayar setoran; delete = batalkan dokumen.
  { key: 'stall-own',       label: 'Produk Toko di Lapak', actions: CRUD },
  // `delete` = membatalkan (void) penjualan lapak.
  { key: 'stall-pos',        label: 'Kasir Lapak',        actions: ['view', 'create', 'delete'] },
  { key: 'stall-sales-report', label: 'Laporan Penjualan per Kasir', actions: ['view'] },
  { key: 'stall-report',     label: 'Laporan Penjualan Lapak', actions: ['view'] },
  { key: 'income',           label: 'Pemasukan',          actions: CRUD },
  { key: 'expenses',         label: 'Pengeluaran',        actions: CRUD },
  { key: 'capital',          label: 'Modal & Prive',      actions: CRUD },
  { key: 'wallets',          label: 'Dompet',             actions: CRUD },
  { key: 'finance-report',   label: 'Laporan Keuangan',   actions: ['view'] },
  // `close` = melakukan Closing HPP; `reopen` = membuka ulang closing terakhir (alasan wajib).
  { key: 'product-report',   label: 'Laporan Produk',     actions: ['view', 'close', 'reopen'] },
  { key: 'stock',            label: 'Gudang',             actions: ['view', 'edit'] },
  { key: 'materials',        label: 'Bahan Baku',         actions: CRUD },
  // `approve` = menyetujui PO (syarat sebelum dikirim ke supplier & dibuatkan GR) dan rollback PO.
  { key: 'purchase-orders',  label: 'Purchase Order (PO)', actions: [...CRUD, 'approve'] },
  // `approve` = menyetujui/membatalkan Goods Receipt (GR) yang memasukkan pembelian ke stok.
  { key: 'goods-receipts',   label: 'Goods Receipt (GR)', actions: [...CRUD, 'approve'] },
  { key: 'suppliers',        label: 'Supplier',           actions: CRUD },
  { key: 'production',       label: 'Produksi',           actions: CRUD },
  { key: 'stock-report',     label: 'Laporan Stok',       actions: ['view'] },
  { key: 'po-report',        label: 'Laporan PO',         actions: ['view'] },
  { key: 'gr-report',        label: 'Laporan GR',         actions: ['view'] },
  { key: 'opname-report',    label: 'Laporan Stok Opname', actions: ['view'] },
  { key: 'settings',         label: 'Pengaturan',         actions: CRUD },
  { key: 'users',            label: 'Pengguna',           actions: CRUD },
  { key: 'roles',            label: 'Role',               actions: CRUD },
  { key: 'modules',          label: 'Modul',              actions: CRUD },
  { key: 'menus',            label: 'Struktur Menu',      actions: CRUD },
  { key: 'role-permissions', label: 'Hak Akses Role',     actions: ['view', 'edit'] },
  { key: 'history',          label: 'Riwayat',            actions: ['view'] },
  { key: 'notifications',    label: 'Notifikasi',         actions: ['view'] },
];

export const FEATURE_KEY_SET = new Set(FEATURE_KEYS.map(f => f.key));

export function getFeatureKeyDef(key: string): FeatureKeyDef | undefined {
  return FEATURE_KEYS.find(f => f.key === key);
}

export function permissionCell(actions: Action[]): Partial<Record<Action, boolean>> {
  const cell: Partial<Record<Action, boolean>> = {};
  for (const a of actions) cell[a] = true;
  return cell;
}

// Full access to every action every featureKey supports — what `super-admin`
// resolves to (computed, not stored) and what `admin` is seeded with.
export function fullAccessPermissions(): Record<string, Partial<Record<Action, boolean>>> {
  const perms: Record<string, Partial<Record<Action, boolean>>> = {};
  for (const f of FEATURE_KEYS) perms[f.key] = permissionCell(f.actions);
  return perms;
}

// RBAC-management scopes — kept together for bootstrap/seed role-permission decisions:
// 'admin' role is granted full access to these too (matching the full access every
// existing user already has today), 'super-admin' is additionally a hardcoded bypass
// regardless of what these rows say.
export const RBAC_MANAGEMENT_KEYS = ['users', 'roles', 'modules', 'menus', 'role-permissions'];

// Confirmed cross-feature reads: these API routes are consumed by more than
// one tab, so requirePermission is called with an array (OR semantics) —
// the caller needs `view` on ANY one of the listed keys, not all of them.
export const CONSIGNMENT_RECAP_VIEW_KEYS = ['consignment', 'income', 'finance-report'];
export const WAREHOUSES_LIST_VIEW_KEYS = ['settings', 'stock', 'production', 'stock-report', 'consignment', 'consign'];

// Seed-time convention (not enforced in code): a role granted dashboard:view
// should also get view on these, or dashboard sections silently render as
// zero because their underlying fetches 403 and get swallowed as "no data".
export const DASHBOARD_IMPLIED_VIEW_KEYS = ['products', 'orders', 'resellers', 'customers', 'materials'];
