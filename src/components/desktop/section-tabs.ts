// Tab yang mendaftarkan "isi menu" ke sidebar jendela lewat useWindowSections (tab lazy: mendaftar setelah chunk termuat).
// Selama belum mendaftar, sidebar menampilkan kerangka (bukan daftar menu) agar tidak berkedip. Tambahkan id di sini saat tab baru didaftarkan.
// Tab yang mendaftar bersyarat (mis. mode opname Procurement) JANGAN dimasukkan.
export const SECTION_TAB_IDS: ReadonlySet<string> = new Set([
  'products', 'categories', 'orders', 'resellers', 'customers', 'reviews', 'stock', 'stock-report', 'po-report', 'gr-report',
  'suppliers', 'consign', 'stall-own', 'consignment', 'mitra-report', 'income', 'expenses', 'finance-report',
  'wallets', 'settings', 'users', 'admin-fee', 'notifications', 'materials',
  'po-periods', 'capital', 'purchase-orders', 'goods-receipts', 'history',
]);
/** Batas tunggu pendaftaran sebelum sidebar kembali ke daftar menu (tab yang ternyata tidak mendaftar). */
export const SECTIONS_GRACE_MS = 2500;
