// Tab yang mendaftarkan "isi menu" ke sidebar jendela lewat useWindowSections (tab lazy: mendaftar setelah chunk termuat).
// Selama belum mendaftar, sidebar menampilkan kerangka (bukan daftar menu) agar tidak berkedip. Tambahkan id di sini saat tab baru didaftarkan.
// Tab yang mendaftar bersyarat (mis. mode opname Procurement) JANGAN dimasukkan.
export const SECTION_TAB_IDS: ReadonlySet<string> = new Set([
  'products', 'categories', 'orders', 'resellers', 'customers', 'reviews', 'stock', 'stock-report', 'po-report', 'gr-report', 'opname-report',
  'suppliers', 'consign', 'stall-own', 'consignment', 'mitra-report', 'income', 'expenses', 'finance-report',
  'wallets', 'settings', 'users', 'admin-fee', 'notifications', 'materials',
  'po-periods', 'capital', 'purchase-orders', 'goods-receipts', 'history',
  'production', 'storefront-customers', 'roles', 'role-permissions', 'dashboard',
  'product-report', 'stall-sales-report', 'stall-report', 'tagihan-admin-fee', 'stall-pos', 'pos', 'consign-journal', 'consign-opname',
  'modules', 'wa-forward', 'menus',
]);
/**
 * Tab yang hanya mendaftar bila penggunanya memang punya menu itu (page.tsx tidak merender isinya untuk peran lain, mis. Admin Fee hanya Super Admin).
 * Untuk tab ini kerangka hanya ditampilkan bila menunya ada di chrome.groups; kalau tidak, sidebar langsung memakai daftar menu (tanpa menunggu SECTIONS_GRACE_MS).
 */
export const SECTION_TABS_NEED_MENU: ReadonlySet<string> = new Set(['admin-fee', 'tagihan-admin-fee']);
/** Batas tunggu pendaftaran sebelum sidebar kembali ke daftar menu (tab yang ternyata tidak mendaftar). */
export const SECTIONS_GRACE_MS = 2500;
