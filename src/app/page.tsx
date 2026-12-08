'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import { AreaChart, Area, ComposedChart, Bar, Line, ReferenceLine, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer } from 'recharts';
import {
  RefreshCw, TrendingUp, Receipt, Package, Users,
  Loader2,
  Eye, EyeOff, Smartphone, Monitor, BarChart2, Globe, Award,
  MousePointerClick, Tag, ShoppingCart, Download, Share, AlertTriangle,
  LayoutDashboard, PieChart, Store, KeyRound, Wallet } from 'lucide-react';
import AppShell, { TabId } from '@/components/AppShell';
import LoginApprovalScreen from '@/components/LoginApprovalScreen';
import ForceLogoutOverlay from '@/components/ForceLogoutOverlay';
import type { NotificationDoc } from '@/components/NotificationBell';
import { usePwaInstall } from '@/lib/usePwaInstall';
import { useVisiblePolling } from '@/lib/useVisiblePolling';
import { useUiLayout } from '@/lib/use-ui-layout';
import { useMediaQuery } from '@/lib/use-media-query';
import { useBootSkin, useBootAppearance } from '@/lib/use-boot-skin';
import { useAppearance } from '@/lib/use-appearance';
import { usePins } from '@/lib/use-pins';
import { useWidgets } from '@/lib/use-widgets';
import DesktopBoot from '@/components/desktop/DesktopBoot';
import { DESKTOP_MEDIA_QUERY, isDesktopShown } from '@/lib/ui-layout';
import TopbarPortal from '@/components/TopbarPortal';
import Tooltip from '@/components/Tooltip';
const ProductsTab = dynamic(() => import('@/components/tabs/ProductsTab'), { loading: () => <PageLoader /> });
import { isProductLowStock } from '@/lib/stock-threshold';
const CategoriesTab = dynamic(() => import('@/components/tabs/CategoriesTab'), { loading: () => <PageLoader /> });
const OrdersTab = dynamic(() => import('@/components/tabs/OrdersTab'), { loading: () => <PageLoader /> });
const ResellersTab = dynamic(() => import('@/components/tabs/ResellersTab'), { loading: () => <PageLoader /> });
const CustomersTab = dynamic(() => import('@/components/tabs/CustomersTab'), { loading: () => <PageLoader /> });
const StorefrontCustomersTab = dynamic(() => import('@/components/tabs/StorefrontCustomersTab'), { loading: () => <PageLoader /> });
const ReviewsTab = dynamic(() => import('@/components/tabs/ReviewsTab'), { loading: () => <PageLoader /> });
const PoPeriodsTab = dynamic(() => import('@/components/tabs/PoPeriodsTab'), { loading: () => <PageLoader /> });
const WaForwardTab = dynamic(() => import('@/components/tabs/WaForwardTab'), { loading: () => <PageLoader /> });
const StockTab = dynamic(() => import('@/components/tabs/StockTab'), { loading: () => <PageLoader /> });
const StockReportTab = dynamic(() => import('@/components/tabs/StockReportTab'), { loading: () => <PageLoader /> });
const SuppliersTab = dynamic(() => import('@/components/tabs/SuppliersTab'), { loading: () => <PageLoader /> });
const TitipJualTab = dynamic(() => import('@/components/tabs/TitipJualTab'), { loading: () => <PageLoader /> });
const StallOwnTab = dynamic(() => import('@/components/tabs/StallOwnTab'), { loading: () => <PageLoader /> });
const KasirLapakTab = dynamic(() => import('@/components/tabs/KasirLapakTab'), { loading: () => <PageLoader /> });
const CashierSalesReportTab = dynamic(() => import('@/components/tabs/CashierSalesReportTab'), { loading: () => <PageLoader /> });
const StallSalesReportTab = dynamic(() => import('@/components/tabs/StallSalesReportTab'), { loading: () => <PageLoader /> });
const MitraDailyReportTab = dynamic(() => import('@/components/tabs/MitraDailyReportTab'), { loading: () => <PageLoader /> });
const ProcurementReportTab = dynamic(() => import('@/components/tabs/ProcurementReportTab'), { loading: () => <PageLoader /> });
const PurchaseFlowTab = dynamic(() => import('@/components/tabs/PurchaseFlowTab'), { loading: () => <PageLoader /> });
import PayablesAlertBanner from '@/components/PayablesAlertBanner';
const MaterialsTab = dynamic(() => import('@/components/tabs/MaterialsTab'), { loading: () => <PageLoader /> });
import { isMaterialLowStock } from '@/lib/stock-threshold';
const ProductionTab = dynamic(() => import('@/components/tabs/ProductionTab'), { loading: () => <PageLoader /> });
const ConsignmentTab = dynamic(() => import('@/components/tabs/ConsignmentTab'), { loading: () => <PageLoader /> });
const IncomeTab = dynamic(() => import('@/components/tabs/IncomeTab'), { loading: () => <PageLoader /> });
const ExpensesTab = dynamic(() => import('@/components/tabs/ExpensesTab'), { loading: () => <PageLoader /> });
const FinanceReportTab = dynamic(() => import('@/components/tabs/FinanceReportTab'), { loading: () => <PageLoader /> });
const ProductReportTab = dynamic(() => import('@/components/tabs/ProductReportTab'), { loading: () => <PageLoader /> });
const CapitalTab = dynamic(() => import('@/components/tabs/CapitalTab'), { loading: () => <PageLoader /> });
const WalletsTab = dynamic(() => import('@/components/tabs/WalletsTab'), { loading: () => <PageLoader /> });
const SettingsTab = dynamic(() => import('@/components/tabs/SettingsTab'), { loading: () => <PageLoader /> });
import PosTab from '@/components/tabs/PosTab';
const UsersTab = dynamic(() => import('@/components/tabs/UsersTab'), { loading: () => <PageLoader /> });
const RolesTab = dynamic(() => import('@/components/tabs/RolesTab'), { loading: () => <PageLoader /> });
const ModulesTab = dynamic(() => import('@/components/tabs/ModulesTab'), { loading: () => <PageLoader /> });
const MenusTab = dynamic(() => import('@/components/tabs/MenusTab'), { loading: () => <PageLoader /> });
const RolePermissionsTab = dynamic(() => import('@/components/tabs/RolePermissionsTab'), { loading: () => <PageLoader /> });
const HistoryTab = dynamic(() => import('@/components/tabs/HistoryTab'), { loading: () => <PageLoader /> });
const AdminFeeTab = dynamic(() => import('@/components/tabs/AdminFeeTab'), { loading: () => <PageLoader /> });
const AdminFeeBillingTab = dynamic(() => import('@/components/tabs/AdminFeeBillingTab'), { loading: () => <PageLoader /> });
const NotificationsTab = dynamic(() => import('@/components/tabs/NotificationsTab'), { loading: () => <PageLoader /> });
import type { PosProduct, PosCategory_Entry, PosReseller, PosBank, PosCustomer } from '@/lib/pos-types';
import type { ModuleDoc, MenuDoc, Action } from '@/types/rbac';
import TopListChart from '@/components/dashboard/TopListChart';
import type { BusinessAnalyticsData } from '@/components/dashboard/BusinessAnalyticsSection';
// Sub-view Analitik dimuat saat dibuka saja (membawa recharts/PDF builder yang berat).
const BusinessAnalyticsSection = dynamic(() => import('@/components/dashboard/BusinessAnalyticsSection'), { loading: () => <PageLoader compact /> });
import DashboardSections, { resolveSubView } from '@/components/dashboard/DashboardSections';
import AnalyticsPdfButton from '@/components/dashboard/AnalyticsPdfButton';
import { pdfDate, pdfNow } from '@/lib/pdf/analytics-format';
import type { AnalyticsReportData } from '@/lib/pdf/AnalyticsReportPDF';
import type { ConsignmentAnalyticsData } from '@/components/dashboard/ConsignmentAnalyticsSection';
const ConsignmentAnalyticsSection = dynamic(() => import('@/components/dashboard/ConsignmentAnalyticsSection'), { loading: () => <PageLoader compact /> });
const LapakAnalyticsSection = dynamic(() => import('@/components/dashboard/LapakAnalyticsSection'), { loading: () => <PageLoader compact /> });
import { type PeriodKey, PERIOD_OPTIONS, periodRange } from '@/lib/period';
import PageLoader from '@/components/PageLoader';
import { useToast } from '@/components/Toast';
import { DateInput } from '@/components/DateTimeInput';
import { formatRp } from '@/lib/format';
import DataSyncBridge from '@/components/DataSyncBridge';
import { DataSyncProvider } from '@/lib/data-sync';

// ─── Types & helpers ──────────────────────────────────────────────────────────
interface DashOrder { customerName: string; total: number; date: string; }
interface TopProduct { name: string; emoji: string; bgColor: string; stock: string; count: number; }
interface WebStats {
  visitors: number; pageViews: number;
  mobile: number; desktop: number;
  daily: { date: string; views: number; visitors: number }[];
  topPages: { path: string; visitors: number }[];
  topMenu: { path: string; count: number }[];
  topCategories: { id: string; name: string; emoji: string; count: number }[];
  topProducts: { id: string; name: string; emoji: string; bgColor: string; clicks: number; addToCart: number }[];
}
interface DashMaterial { id: string; name: string; unit: string; stockQty: number; minStock?: number }
interface LowStockItem { id: string; kind: 'product' | 'material'; name: string; unit: string; stockQty: number; minStock: number }
interface SumOrder {
  customerName: string; total: number; createdAt?: { seconds: number }; date?: string;
  items?: { name: string; qty: number; subtotal: number }[];
}

interface DashData {
  productCount: number; resellerCount: number;
  lowStockItems: LowStockItem[];
  webStats: WebStats | null;
  webStatsErr: string;
}

const PAGE_LABELS: Record<string, string> = {
  '/': 'Beranda', '/products': 'Produk', '/reseller': 'Reseller',
  '/panduan': 'Panduan', '/kontak': 'Kontak', '/checkout': 'Checkout',
};
const pageLabel = (p: string) => PAGE_LABELS[p] ?? p;


const formatQty = (n: number) =>
  new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(n);

// Tanggal kalender WIB (Asia/Jakarta) dalam format yyyy-mm-dd — dipakai untuk menyamakan
// pengelompokan "hari ini" di dashboard dengan konvensi wibDayStart/wibDayEnd di API orders,
// supaya tidak selisih beberapa jam di sekitar tengah malam akibat timezone browser.
const wibDateKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });

function parseWebStats(ws: Record<string, unknown>): WebStats {
  const devArr = (ws.devices as { type: string; count: number }[]) ?? [];
  return {
    visitors:  ((ws.stats as Record<string, number>)?.visitors  ?? 0),
    pageViews: ((ws.stats as Record<string, number>)?.pageViews ?? 0),
    mobile:    devArr.find(d => d.type === 'mobile')?.count  ?? 0,
    desktop:   devArr.find(d => d.type === 'desktop')?.count ?? 0,
    daily:     (ws.daily    as WebStats['daily'])    ?? [],
    topPages:  (ws.paths    as WebStats['topPages']) ?? [],
    topMenu:       (ws.topMenu       as WebStats['topMenu'])       ?? [],
    topCategories: (ws.topCategories as WebStats['topCategories']) ?? [],
    topProducts:   (ws.topProducts   as WebStats['topProducts'])   ?? [],
  };
}

function webStatsErrMsg(res: Response | null): string {
  if (!res) return 'Tidak dapat terhubung ke server.';
  if (res.status === 401) return 'Sesi admin tidak valid, silakan login ulang.';
  return `Gagal memuat data pengunjung (status ${res.status}).`;
}

// ─── Chart dashboard (Recharts, gaya sama dengan Laporan Keuangan) ────────────
function shortDate(raw: string) {
  try {
    const dt = new Date(raw);
    if (!isNaN(dt.getTime()))
      return dt.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  } catch {}
  const p = raw.split(/[\s-]/);
  return p.length >= 2 ? `${p[p.length - 1]} ${p[1]?.slice(0, 3) ?? ''}`.trim() : raw.slice(0, 5);
}

const compactNumber = (n: number) => {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)} jt`;
  if (abs >= 1_000) return `${+(n / 1_000).toFixed(abs >= 10_000 ? 0 : 1)} rb`;
  return String(n);
};

const chartTooltipBox: React.CSSProperties = {
  background: 'var(--text-primary)', color: 'white', padding: '10px 12px', borderRadius: 12,
  fontSize: 11, boxShadow: '0 8px 24px rgba(0,0,0,0.28)', display: 'grid', gap: 5, minWidth: 170,
};
const chartTooltipRow = (color: string, name: string, value: string) => (
  <div key={name} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
    <span style={{ display: 'flex', alignItems: 'center', gap: 6, opacity: 0.85 }}>
      <span style={{ width: 8, height: 8, borderRadius: 4, background: color, display: 'inline-block' }} />{name}
    </span>
    <span style={{ fontWeight: 700 }}>{value}</span>
  </div>
);

type TrendPoint = { date: string; kasir: number; online: number; konsinyasi: number; lain: number; count: number };

const OMZET_SERIES = [
  { key: 'kasir', name: 'Kasir', color: '#D4691E' },
  { key: 'online', name: 'Online', color: '#7C3AED' },
  { key: 'konsinyasi', name: 'Konsinyasi', color: '#0284C7' },
  { key: 'lain', name: 'Pendapatan Lain', color: '#059669' },
] as const;

function RevenueTooltip({ active, payload, label }: { active?: boolean; payload?: { payload?: TrendPoint }[]; label?: string }) {
  const d = payload?.[0]?.payload;
  if (!active || !d) return null;
  return (
    <div style={chartTooltipBox}>
      <div style={{ opacity: 0.65, fontWeight: 700 }}>{label ? shortDate(label) : ''}</div>
      {OMZET_SERIES.map(sr => chartTooltipRow(sr.color, sr.name, formatRp(d[sr.key])))}
      {chartTooltipRow('#FFFFFF', 'Total', formatRp(d.kasir + d.online + d.konsinyasi + d.lain))}
      {d.count > 0 && chartTooltipRow('#FDBA74', 'Transaksi kasir', `${d.count}x`)}
    </div>
  );
}

function RevenueChart({ data }: { data: TrendPoint[] }) {
  if (data.length === 0) return null;
  const showDots = data.length <= 31;
  // Area TIDAK ditumpuk: tiap garis menunjukkan nilainya sendiri. (Kalau ditumpuk, sumber bernilai 0 tertimpa
  // garis sumber di atasnya sehingga omzet kasir tampak seperti omzet online.)
  return (
    <div>
      <div style={{ width: '100%', height: 240 }}>
        <ResponsiveContainer>
          <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <defs>
              {OMZET_SERIES.map(sr => (
                <linearGradient key={sr.key} id={`dashFill-${sr.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={sr.color} stopOpacity={0.25} />
                  <stop offset="100%" stopColor={sr.color} stopOpacity={0} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
            <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
              axisLine={false} tickLine={false} minTickGap={24} tickMargin={8} />
            <YAxis tickFormatter={compactNumber} tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
              axisLine={false} tickLine={false} width={48} tickCount={5} />
            <RechartsTooltip content={<RevenueTooltip />} cursor={{ stroke: 'var(--border)', strokeWidth: 1.5, strokeDasharray: '4 4' }} />
            {OMZET_SERIES.map(sr => (
              <Area key={sr.key} type="monotone" dataKey={sr.key} name={sr.name} stroke={sr.color} strokeWidth={3}
                fill={`url(#dashFill-${sr.key})`} dot={showDots ? { r: 3, strokeWidth: 2, stroke: '#fff', fill: sr.color } : false}
                activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff', fill: sr.color }} />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap items-center gap-4 mt-2">
        {OMZET_SERIES.map(sr => (
          <span key={sr.key} className="flex items-center gap-1.5 text-[10px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ background: sr.color }} /> {sr.name}
          </span>
        ))}
      </div>
    </div>
  );
}

// ─── Pageview Chart — batang pageview + garis pengunjung unik, SATU sumbu ────
// (pengunjung unik selalu ≤ pageview, jadi aman berbagi skala; versi lama menormalkan
// dua skala berbeda sehingga garisnya bisa menyesatkan.)
function PageviewTooltip({ active, payload, label }: { active?: boolean; payload?: { dataKey?: string; value?: number }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  const views = payload.find(p => p.dataKey === 'views')?.value ?? 0;
  const visitors = payload.find(p => p.dataKey === 'visitors')?.value ?? 0;
  const dt = label ? new Date(label) : null;
  const title = dt && !isNaN(dt.getTime())
    ? dt.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' })
    : (label ?? '');
  return (
    <div style={chartTooltipBox}>
      <div style={{ opacity: 0.65, fontWeight: 700 }}>{title}</div>
      {chartTooltipRow('#38BDF8', 'Pageview', String(views))}
      {chartTooltipRow('#A78BFA', 'Pengunjung unik', String(visitors))}
    </div>
  );
}

function PageviewChart({ data }: { data: { date: string; views: number; visitors: number }[] }) {
  const n = data.length;
  if (n === 0) return null;
  const avgViews = data.reduce((s, d) => s + d.views, 0) / n;
  return (
    <div>
      <div style={{ width: '100%', height: 240 }}>
        <ResponsiveContainer>
          <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
            <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
              axisLine={false} tickLine={false} minTickGap={24} tickMargin={8} />
            <YAxis tickFormatter={compactNumber} tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
              axisLine={false} tickLine={false} width={40} allowDecimals={false} tickCount={5} />
            <RechartsTooltip content={<PageviewTooltip />} cursor={{ fill: 'var(--border-2)', fillOpacity: 0.5 }} />
            {avgViews > 0 && <ReferenceLine y={avgViews} stroke="#0284C7" strokeOpacity={0.5} strokeDasharray="5 4" />}
            <Bar dataKey="views" name="Pageview" fill="#0284C7" fillOpacity={0.85} radius={[4, 4, 0, 0]} maxBarSize={28} />
            <Line type="monotone" dataKey="visitors" name="Pengunjung unik" stroke="#7C3AED" strokeWidth={3}
              dot={{ r: 3.5, strokeWidth: 2, stroke: '#fff', fill: '#7C3AED' }} activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff', fill: '#7C3AED' }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <div className="flex items-center gap-4 mt-2">
        <span className="flex items-center gap-1.5 text-[10px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          <span className="w-2.5 h-2.5 rounded-[3px] inline-block" style={{ background: '#0284C7' }} /> Pageview
        </span>
        <span className="flex items-center gap-1.5 text-[10px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ background: '#7C3AED' }} /> Pengunjung unik
        </span>
        <span className="flex items-center gap-1.5 text-[10px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          <span className="w-2.5 h-[2px] inline-block" style={{ background: '#0284C7', opacity: 0.45 }} /> Rata-rata
        </span>
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
// Waktu terbit token (JWT `iat`, detik) — dibaca di client hanya untuk menentukan kapan sesi perlu
// diperpanjang, bukan untuk verifikasi (itu tetap di server).
const SESSION_REFRESH_AFTER_S = 24 * 60 * 60;
function tokenIssuedAt(token: string): number | null {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { iat?: number };
    return typeof payload.iat === 'number' ? payload.iat : null;
  } catch {
    return null;
  }
}

interface LoginResult {
  token?: string; mustChangePassword?: boolean; pending?: boolean; requestId?: string; deviceLabel?: string;
  twoFactor?: boolean; challenge?: string; recoveryLeft?: number;
}

export default function AdminPage() {
  const toast = useToast();

  // ── Auth ─────────────────────────────────────────────────
  const [authed,   setAuthed]   = useState(false);
  const [checking, setChecking] = useState(true);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [creds,    setCreds]    = useState('');
  const [loginErr, setLoginErr] = useState('');
  // Autentikasi 2 langkah: setelah password benar server mengirim `challenge`; sesi baru terbit setelah kode benar.
  const [twoFactor, setTwoFactor] = useState<{ challenge: string } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [twoFactorBusy, setTwoFactorBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string }>({});
  const [showPassword, setShowPassword] = useState(false);
  // Set right after login when the server reports mustChangePassword=true (Firebase Auth
  // account still on its temporary password) — gates the dashboard behind a forced password
  // change instead of calling applySession immediately.
  const [pendingChange, setPendingChange] = useState<{ token: string; tempPassword: string } | null>(null);
  const [newPass, setNewPass] = useState('');
  const [newPassConfirm, setNewPassConfirm] = useState('');
  const [changeErr, setChangeErr] = useState('');
  const [changing, setChanging] = useState(false);
  // Set right after login when /api/login reports pending=true (akun sudah online di sesi lain
  // — lihat LoginApprovalScreen.tsx) — menggantikan form login sampai sesi tersebut merespons.
  const [pendingApproval, setPendingApproval] = useState<{ requestId: string; deviceLabel: string; tempPassword: string } | null>(null);
  // Diisi lewat onForceLogout — kick manual oleh admin, atau role/password berubah/akun dihapus
  // (bukan lagi dipicu oleh approve login konkuren; itu sekarang tidak me-revoke sesi ini, lihat
  // LoginRequestWatcher.tsx). Lihat ForceLogoutOverlay.tsx. Beda dari loginErr: ini muncul SETELAH
  // sempat authed, bukan saat mengisi form login.
  const [forceLogoutReason, setForceLogoutReason] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<{ username: string; role: string; email: string | null; avatar: string | null; fullName?: string } | null>(null);
  const [permissions, setPermissions] = useState<Record<string, Partial<Record<Action, boolean>>>>({});
  const [superAdmin, setSuperAdmin] = useState(false);
  const [modules, setModules] = useState<ModuleDoc[]>([]);
  const [menus, setMenus] = useState<MenuDoc[]>([]);
  const { canInstall, installed, isIOS, promptInstall } = usePwaInstall();
  // Tata letak dashboard (Klasik/Windows/Mac) per pengguna; di bawah lg selalu Klasik.
  const { layout, busy: layoutBusy, change: changeLayout, hydrate: hydrateLayout } = useUiLayout(creds);
  const isWide = useMediaQuery(DESKTOP_MEDIA_QUERY);
  // Pengguna Desktop: layar memuat bertema Desktop (tebakan dari cache perangkat; server tetap sumber kebenaran setelah /api/me).
  const bootSkin = useBootSkin();
  const bootAppearance = useBootAppearance();
  // Pengaturan tampilan Desktop (warna dasar, latar, kerapatan, ukuran teks); hanya dipakai saat mode jendela tampil.
  const appearance = useAppearance(creds);
  const { hydrate: hydrateAppearance } = appearance;
  // Menu yang disematkan ke tampilan depan Desktop (ikon meja / dock); null = bawaan.
  const pinsApi = usePins(creds);
  const { hydrate: hydratePins } = pinsApi;
  // Widget di tampilan depan Desktop (jam, catatan, ...); kosong = tanpa widget.
  const widgetsApi = useWidgets(creds);
  const { hydrate: hydrateWidgets } = widgetsApi;
  useEffect(() => { if (bootSkin) import('@/components/desktop/DesktopShell').catch(() => {}); }, [bootSkin]);

  // ── Tab ──────────────────────────────────────────────────
  const [activeTab, setActiveTabRaw] = useState<TabId>('dashboard');
  // Setiap permintaan pindah tab (termasuk ke tab yang sama) menaikkan navNonce HANYA saat layout Desktop dipakai, supaya
  // AppShell membuka ulang jendela yang sudah ditutup/dikecilkan walau activeTab-nya tidak berubah. Klasik: persis setter biasa.
  const [navNonce, setNavNonce] = useState(0);
  const setActiveTab = useCallback((tab: TabId) => {
    setActiveTabRaw(tab);
    if (layout !== 'classic') setNavNonce(n => n + 1);
  }, [layout]);
  const [journalStallId, setJournalStallId] = useState('');
  // Naik tiap "Buka jurnal" supaya jendela Dompet Lapak yang sudah terbuka (termasuk yang sedang di ringkasan) memuat ulang pilihan lapaknya.
  const [journalSeq, setJournalSeq] = useState(0);
  const [highlightInvoice, setHighlightInvoice] = useState<string | null>(null);
  // Naik tiap "Tambah Pesanan PO" di PO Berperiode: Kasir menyalakan mode Pesanan PO saat tab dibuka.
  const [poKasirNonce, setPoKasirNonce] = useState(0);
  const [highlightOrderId, setHighlightOrderId] = useState<string | null>(null);
  const [highlightMaterialId, setHighlightMaterialId] = useState<string | null>(null);
  // Permintaan membuka sub-tab Bahan Baku (banner/notifikasi Hutang Supplier).
  const [materialsOpenSubTab, setMaterialsOpenSubTab] = useState<'hutang' | null>(null);
  const [openGrId, setOpenGrId] = useState<string | null>(null);
  const [highlightShipmentId, setHighlightShipmentId] = useState<string | null>(null);
  const [highlightTransferId, setHighlightTransferId] = useState<string | null>(null);
  const [highlightRecapId, setHighlightRecapId] = useState<string | null>(null);

  // Klik "Lihat" di modal detail notifikasi (NotificationBell) — pindah tab & sorot item terkait.
  // pos_shift_open sengaja tidak punya highlight: tab POS belum punya list riwayat shift untuk disorot.
  const handleOpenNotification = (n: NotificationDoc) => {
    switch (n.type) {
      case 'order_new':
      case 'payment_proof': setHighlightOrderId(n.entityId); break;
      case 'stock_low': if (n.entityCollection !== 'products') setHighlightMaterialId(n.entityId); break;
      case 'consignment_overdue':
      case 'consignment_recap': setHighlightRecapId(n.entityId); break;
      case 'consignment_send': setHighlightShipmentId(n.entityId); break;
      case 'consignment_transfer': setHighlightTransferId(n.entityId); break;
      case 'payable_due': setMaterialsOpenSubTab('hutang'); break;
    }
    if (n.link) setActiveTab(n.link as TabId);
  };

  // ── Analytics ────────────────────────────────────────────
  // Sub-view di dalam tab Analitik — dipisah supaya tidak jadi satu halaman yang kepanjangan ke
  // bawah (pola sama seperti subView di FinanceReportTab / stokView di StockTab).
  const [dashSubView, setDashSubView] = useState<'ringkasan' | 'analitik-bisnis' | 'analitik-mitra' | 'analitik-lapak' | 'analitik-web'>('ringkasan');
  const [dashData, setDashData] = useState<DashData | null>(null);
  const [loading,  setLoading]  = useState(true);
  const [newOrdersCount, setNewOrdersCount] = useState(0);
  const [webRange, setWebRange] = useState<7 | 30>(30);
  const [webLoading, setWebLoading] = useState(false);

  // ── Ringkasan — penjualan kasir + omzet konsinyasi (rekap mitra) per periode ──
  const [sumPeriod, setSumPeriod] = useState<PeriodKey>('month');
  const [sumCustomFrom, setSumCustomFrom] = useState('');
  const [sumCustomTo, setSumCustomTo] = useState('');
  const [sumOrders, setSumOrders] = useState<SumOrder[]>([]);
  const [sumOmzet, setSumOmzet] = useState<Pick<BusinessAnalyticsData, 'channels' | 'dailyTrend'> | null>(null);
  const [sumRange, setSumRange] = useState<{ from: string; to: string } | null>(null);
  const [sumLoading, setSumLoading] = useState(false);
  const [sumError, setSumError] = useState('');

  // ── Analitik Bisnis (channel, laba rugi, bahan baku) — agregasi server-side ──
  const [bizPeriod, setBizPeriod] = useState<PeriodKey>('month');
  const [bizCustomFrom, setBizCustomFrom] = useState('');
  const [bizCustomTo, setBizCustomTo] = useState('');
  const [bizData, setBizData] = useState<BusinessAnalyticsData | null>(null);
  const [bizLoading, setBizLoading] = useState(false);
  const [bizError, setBizError] = useState('');
  const bizFresh = useRef<{ key: string; at: number } | null>(null);

  // ── Analitik Mitra (kirim/pendapatan/pelunasan per lokasi konsinyasi) — agregasi server-side ──
  const [mitraPeriod, setMitraPeriod] = useState<PeriodKey>('month');
  const [mitraCustomFrom, setMitraCustomFrom] = useState('');
  const [mitraCustomTo, setMitraCustomTo] = useState('');
  const [mitraData, setMitraData] = useState<ConsignmentAnalyticsData | null>(null);
  const [mitraLoading, setMitraLoading] = useState(false);
  const [mitraError, setMitraError] = useState('');
  const mitraFresh = useRef<{ key: string; at: number } | null>(null);

  // ── POS (shared data — PosTab owns cart/checkout state itself) ─────
  const [posProducts,    setPosProducts]    = useState<PosProduct[]>([]);
  const [posCategories,  setPosCategories]  = useState<PosCategory_Entry[]>([]);
  const [bankOptions,    setBankOptions]    = useState<PosBank[]>([]);
  const [resellerList,   setResellerList]   = useState<PosReseller[]>([]);
  const [customerList,   setCustomerList]   = useState<PosCustomer[]>([]);
  const [posCartCount,   setPosCartCount]   = useState(0);

  // ── Analytics fetch — Firestore + main app web stats ────────
  const fetchDash = useCallback(async (authHeader?: string) => {
    setLoading(true);
    const token = authHeader ?? creds;
    const h = { 'x-admin-auth': token };
    try {
      // Pesanan/omzet per periode diambil terpisah (fetchSummary) supaya ganti filter tanggal
      // tidak ikut memuat ulang produk, reseller, dsb.
      const [pRes, rRes, cRes, bRes, custRes, matRes] = await Promise.all([
        fetch('/api/products',     { headers: h }),
        fetch('/api/resellers',    { headers: h }),
        fetch('/api/categories',   { headers: h }),
        fetch('/api/master-banks', { headers: h }),
        fetch('/api/customers',    { headers: h }),
        fetch('/api/materials',    { headers: h }),
      ]);

      // ── Firestore data ────────────────────────────────────
      const fetchedProducts: PosProduct[] = pRes.ok ? (await pRes.json() as { products: PosProduct[] }).products : [];
      const resellers: (PosReseller & Record<string, unknown>)[] = rRes.ok ? (await rRes.json()).resellers : [];
      const fetchedCats: { id: string; name: string; emoji: string }[] =
        cRes.ok ? (await cRes.json() as { categories: { id: string; name: string; emoji: string }[] }).categories : [];
      const fetchedBanks: PosBank[] = bRes.ok ? (await bRes.json() as { banks: PosBank[] }).banks : [];
      const fetchedCustomers: PosCustomer[] = custRes.ok ? (await custRes.json() as { customers: PosCustomer[] }).customers : [];
      const fetchedMaterials: DashMaterial[] =
        matRes.ok ? (await matRes.json() as { materials: DashMaterial[] }).materials : [];
      setPosProducts(fetchedProducts);
      setPosCategories(fetchedCats.map(c => ({ id: c.id, label: c.name, emoji: c.emoji })));
      setResellerList(resellers.filter(r => r.status === 'approved'));
      setBankOptions(fetchedBanks);
      setCustomerList(fetchedCustomers);

      const lowStockItems: LowStockItem[] = [
        ...fetchedProducts.filter(isProductLowStock).map(p => ({
          id: p.id, kind: 'product' as const, name: p.name, unit: 'pcs', stockQty: p.stockQty ?? 0, minStock: p.minStock ?? 0,
        })),
        ...fetchedMaterials.filter(isMaterialLowStock).map(m => ({
          id: m.id, kind: 'material' as const, name: m.name, unit: m.unit, stockQty: m.stockQty, minStock: m.minStock ?? 0,
        })),
      ].sort((a, b) => (a.stockQty / Math.max(a.minStock, 1)) - (b.stockQty / Math.max(b.minStock, 1)));

      setDashData({ productCount: fetchedProducts.length, resellerCount: resellers.length, lowStockItems, webStats: null, webStatsErr: '' });
    } catch {}
    setLoading(false);
  }, [creds]);

  // ── Ringkasan: pesanan kasir + rekap konsinyasi untuk periode terpilih ──
  const fetchSummary = useCallback(async (authHeader?: string) => {
    const token = authHeader ?? creds;
    if (!token) return;
    setSumLoading(true);
    setSumError('');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    try {
      const { from, to } = periodRange(sumPeriod, sumCustomFrom, sumCustomTo);
      const h = { 'x-admin-auth': token };
      const [oRes, cRes] = await Promise.all([
        fetch(`/api/orders?from=${from}&to=${to}`, { headers: h, signal: ctrl.signal }),
        // Omzet semua channel (kasir, online, konsinyasi, pendapatan lain) — aturan hitung sama
        // dengan Laporan Keuangan (belum lunas / dibatalkan tidak dihitung).
        fetch(`/api/analytics/overview?from=${from}&to=${to}`, { headers: h, signal: ctrl.signal }),
      ]);
      if (!oRes.ok || !cRes.ok) throw new Error('summary');
      setSumOrders((await oRes.json() as { orders: SumOrder[] }).orders);
      setSumOmzet(await cRes.json() as BusinessAnalyticsData);
      setSumRange({ from, to });
    } catch (e) {
      setSumError(e instanceof DOMException && e.name === 'AbortError' ? 'Server tidak merespons dalam 25 detik.' : 'Gagal memuat ringkasan.');
    } finally {
      clearTimeout(timer);
    }
    setSumLoading(false);
  }, [creds, sumPeriod, sumCustomFrom, sumCustomTo]);

  useEffect(() => {
    if (!authed) return;
    fetchSummary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sumPeriod, sumCustomFrom, sumCustomTo]);

  // Turunan Ringkasan (tren harian gabungan kasir + konsinyasi, pesanan terbaru, produk terlaris)
  const summary = useMemo(() => {
    if (!sumRange) return null;
    const keys: string[] = [];
    for (let t = Date.parse(`${sumRange.from}T00:00:00Z`), end = Date.parse(`${sumRange.to}T00:00:00Z`); t <= end && keys.length < 800; t += 86_400_000) {
      keys.push(new Date(t).toISOString().slice(0, 10));
    }
    const trend = new Map(keys.map(k => [k, { date: k, kasir: 0, online: 0, konsinyasi: 0, lain: 0, count: 0 }]));
    sumOrders.forEach(o => {
      if (!o.createdAt?.seconds) return;
      const d = trend.get(wibDateKey(new Date(o.createdAt.seconds * 1000)));
      if (d) d.count += 1;
    });
    (sumOmzet?.dailyTrend ?? []).forEach(c => {
      const d = trend.get(c.date);
      if (d) { d.kasir += c.pos; d.online += c.online; d.konsinyasi += c.consignment; d.lain += c.incomeLain; }
    });
    const revenueTrend = keys.map(k => trend.get(k)!);
    const ch = sumOmzet?.channels ?? { pos: 0, online: 0, consignment: 0, incomeLain: 0, total: 0 };
    const kasir = ch.pos, online = ch.online, konsinyasi = ch.consignment, lain = ch.incomeLain, total = ch.total;
    const recentOrders: DashOrder[] = sumOrders.slice(0, 5).map(o => ({
      customerName: o.customerName, total: o.total,
      date: o.createdAt?.seconds
        ? new Date(o.createdAt.seconds * 1000).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
        : (o.date ?? '–'),
    }));
    const salesMap: Record<string, number> = {};
    sumOrders.forEach(o => o.items?.forEach(it => { salesMap[it.name] = (salesMap[it.name] ?? 0) + it.qty; }));
    const topProducts: TopProduct[] = Object.entries(salesMap)
      .sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([name, count]) => {
        const p = posProducts.find(fp => fp.name === name);
        return { name, emoji: p?.emoji ?? '📦', bgColor: p?.bgColor ?? '#F5F0E9', stock: p?.stock ?? 'Ada', count };
      });
    return { revenueTrend, kasir, online, konsinyasi, lain, total, orderCount: sumOrders.length, recentOrders, topProducts };
  }, [sumRange, sumOrders, sumOmzet, posProducts]);

  // ── POS stock refresh — lightweight, products-only (no analytics/resellers/
  // customers) so opening the Kasir tab or starting a new sale doesn't drag in
  // the full dashboard fetch (which duplicates products/categories reads inside
  // web-stats and was a meaningful chunk of daily Firestore reads on busy days) ──
  const refreshPosStock = useCallback(async () => {
    try {
      const res = await fetch('/api/products', { headers: { 'x-admin-auth': creds } });
      if (res.ok) setPosProducts((await res.json() as { products: PosProduct[] }).products);
    } catch {}
  }, [creds]);

  // Muat ulang kategori Kasir/Gudang/Laporan saja (dipicu revisi data 'categories' di mode jendela).
  const refreshPosCategories = useCallback(async () => {
    try {
      const res = await fetch('/api/categories', { headers: { 'x-admin-auth': creds } });
      if (res.ok) {
        const { categories } = await res.json() as { categories: { id: string; name: string; emoji: string }[] };
        setPosCategories(categories.map(c => ({ id: c.id, label: c.name, emoji: c.emoji })));
      }
    } catch {}
  }, [creds]);

  // ── Web stats range toggle — refetch only the analytics section ──
  const changeWebRange = useCallback(async (range: 7 | 30) => {
    setWebRange(range);
    setWebLoading(true);
    try {
      const res = await fetch(`/api/web-stats?days=${range}`, { headers: { 'x-admin-auth': creds } });
      if (res.ok) {
        const webStats = parseWebStats(await res.json() as Record<string, unknown>);
        setDashData(d => d ? { ...d, webStats, webStatsErr: '' } : d);
      } else {
        setDashData(d => d ? { ...d, webStats: null, webStatsErr: webStatsErrMsg(res) } : d);
      }
    } catch {
      setDashData(d => d ? { ...d, webStats: null, webStatsErr: webStatsErrMsg(null) } : d);
    }
    setWebLoading(false);
  }, [creds]);

  // ── Analitik Bisnis — agregasi channel/laba-rugi/bahan-baku dari endpoint server-side,
  // supaya angkanya identik dengan tab Laporan Keuangan untuk periode yang sama ──
  const fetchBusinessAnalytics = useCallback(async (authHeader?: string): Promise<boolean> => {
    const token = authHeader ?? creds;
    if (!token) return false;
    let ok = false;
    setBizLoading(true);
    setBizError('');
    // Batas waktu: tanpa ini, permintaan yang menggantung membuat spinner berputar tanpa akhir.
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    try {
      const { from, to } = periodRange(bizPeriod, bizCustomFrom, bizCustomTo);
      const res = await fetch(`/api/analytics/overview?from=${from}&to=${to}`, { headers: { 'x-admin-auth': token }, signal: ctrl.signal });
      if (res.ok) { setBizData(await res.json() as BusinessAnalyticsData); ok = true; }
      else setBizError('Gagal memuat analitik.');
    } catch (e) {
      setBizError(e instanceof DOMException && e.name === 'AbortError' ? 'Server tidak merespons dalam 25 detik.' : 'Gagal memuat analitik.');
    } finally {
      clearTimeout(timer);
    }
    setBizLoading(false);
    return ok;
  }, [creds, bizPeriod, bizCustomFrom, bizCustomTo]);

  // Dimuat hanya saat sub-view Analitik Bisnis dibuka (bukan di tiap login), dan diulang bila periode
  // berubah. Pindah-pindah sub-view tidak mengambil ulang data yang masih segar (< 3 menit, sama
  // dengan cache server) untuk periode yang sama.
  useEffect(() => {
    if (!authed || activeTab !== 'dashboard' || dashSubView !== 'analitik-bisnis') return;
    const key = `${bizPeriod}|${bizCustomFrom}|${bizCustomTo}`;
    if (bizData && bizFresh.current?.key === key && Date.now() - bizFresh.current.at < 180_000) return;
    fetchBusinessAnalytics().then(ok => { if (ok) bizFresh.current = { key, at: Date.now() }; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed, activeTab, dashSubView, bizPeriod, bizCustomFrom, bizCustomTo]);

  // ── Analitik Mitra — agregasi kirim/rekap per lokasi konsinyasi dari endpoint server-side ──
  // Penjaga urutan: hanya respons terbaru yang diterapkan (periode lama yang terlambat tidak menimpa periode baru). `silent` = muat ulang
  // karena sinkron antar jendela: tanpa menyalakan mitraLoading / mengosongkan error, data lama bertahan bila gagal.
  const mitraSeq = useRef(0);
  const fetchConsignmentAnalytics = useCallback(async (authHeader?: string, silent = false): Promise<boolean> => {
    const token = authHeader ?? creds;
    if (!token) return false;
    let ok = false;
    const mySeq = ++mitraSeq.current;
    if (!silent) { setMitraLoading(true); setMitraError(''); }
    // Batas waktu: tanpa ini, permintaan yang menggantung membuat spinner berputar tanpa akhir.
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    try {
      const { from, to } = periodRange(mitraPeriod, mitraCustomFrom, mitraCustomTo);
      const res = await fetch(`/api/analytics/consignment?from=${from}&to=${to}`, { headers: { 'x-admin-auth': token }, signal: ctrl.signal });
      if (res.ok) {
        const d = await res.json() as ConsignmentAnalyticsData;
        if (mySeq === mitraSeq.current) { setMitraData(d); ok = true; }
      } else if (!silent && mySeq === mitraSeq.current) setMitraError('Gagal memuat analitik.');
    } catch (e) {
      if (!silent && mySeq === mitraSeq.current) setMitraError(e instanceof DOMException && e.name === 'AbortError' ? 'Server tidak merespons dalam 25 detik.' : 'Gagal memuat analitik.');
    } finally {
      clearTimeout(timer);
    }
    if (mySeq === mitraSeq.current) setMitraLoading(false);
    return ok;
  }, [creds, mitraPeriod, mitraCustomFrom, mitraCustomTo]);

  useEffect(() => {
    if (!authed || activeTab !== 'dashboard' || dashSubView !== 'analitik-mitra') return;
    const key = `${mitraPeriod}|${mitraCustomFrom}|${mitraCustomTo}`;
    if (mitraData && mitraFresh.current?.key === key && Date.now() - mitraFresh.current.at < 180_000) return;
    fetchConsignmentAnalytics().then(ok => { if (ok) mitraFresh.current = { key, at: Date.now() }; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed, activeTab, dashSubView, mitraPeriod, mitraCustomFrom, mitraCustomTo]);

  // Mode jendela: Mitra menulis data -> cache analitik tidak berlaku lagi; bila Analitik Mitra sedang tampil, muat ulang senyap
  // (data lama tetap tampil, hanya redup; gagal = data lama bertahan). Klasik: tidak pernah terpanggil (bump no-op).
  const mitraSyncRef = useRef<() => void>(() => {});
  useEffect(() => {
    mitraSyncRef.current = () => {
      mitraFresh.current = null;
      // Hanya muat ulang bila Analitik Mitra benar-benar tampil (Dashboard aktif); selain itu cukup cache dibatalkan: muat berikutnya segar.
      if (!mitraData || activeTab !== 'dashboard' || dashSubView !== 'analitik-mitra') return;
      const key = `${mitraPeriod}|${mitraCustomFrom}|${mitraCustomTo}`;
      void fetchConsignmentAnalytics(undefined, true).then(ok => { if (ok) mitraFresh.current = { key, at: Date.now() }; });
    };
  });

  // Statistik pengunjung web hanya dimuat saat sub-view Analitik Web dibuka (dulu ikut di tiap login).
  useEffect(() => {
    if (!authed || activeTab !== 'dashboard' || dashSubView !== 'analitik-web') return;
    if (!dashData || dashData.webStats || dashData.webStatsErr || webLoading) return;
    void changeWebRange(webRange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed, activeTab, dashSubView, dashData]);

  // ── Dynamic sidebar data — Struktur Menu / Modul drive the real nav ──
  // Gagal sesaat (jaringan HP putus-nyambung, server cold start, 5xx) dulu diabaikan diam-diam sehingga
  // modules/menus tetap kosong dan seluruh menu (bottom nav HP + sidebar) hilang sampai halaman dimuat ulang.
  // Sekarang dicoba ulang beberapa kali; 401/403 tidak diulang (bukan gangguan sesaat).
  const fetchNav = useCallback(async (token: string) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch('/api/menus', { headers: { 'x-admin-auth': token } });
        if (res.ok) {
          const { modules, menus } = await res.json() as { modules: ModuleDoc[]; menus: MenuDoc[] };
          setModules(modules); setMenus(menus);
          return;
        }
        if (res.status === 401 || res.status === 403) return;
      } catch {}
      await new Promise(r => setTimeout(r, 800 * (attempt + 1)));
    }
  }, []);

  // Menu masih kosong setelah login (semua percobaan di atas gagal): coba lagi saat aplikasi kembali terlihat
  // atau jaringan pulih, supaya menu muncul sendiri tanpa harus memuat ulang halaman.
  useEffect(() => {
    if (!authed || menus.length > 0) return;
    const retry = () => { if (document.visibilityState === 'visible') void fetchNav(creds); };
    document.addEventListener('visibilitychange', retry);
    window.addEventListener('online', retry);
    return () => { document.removeEventListener('visibilitychange', retry); window.removeEventListener('online', retry); };
  }, [authed, menus.length, creds, fetchNav]);

  // ── Badge notifikasi "Pesanan" — pesanan yang belum ditandai selesai (Website, atau
  // Kasir yang berisi item "Buka PO"). Dipakai supaya badge di sidebar sudah muncul sebelum
  // tab Pesanan pernah dibuka; begitu tab Pesanan dibuka, OrdersTab yang mengambil alih
  // hitungan lewat state-nya sendiri.
  const fetchNewOrdersCount = useCallback(async (authHeader?: string) => {
    const token = authHeader ?? creds;
    try {
      const res = await fetch('/api/orders', { headers: { 'x-admin-auth': token } });
      if (res.ok) {
        const { orders } = await res.json() as { orders: { source?: string; status?: string }[] };
        setNewOrdersCount(orders.filter(o => o.status === 'baru').length);
      }
    } catch {}
  }, [creds]);

  // Resolves the caller's permission map from /api/me and hydrates auth
  // state + kicks off the dashboard/nav fetches. Shared by session-restore
  // and login so both end up with the exact same state shape.
  const applySession = useCallback(async (token: string): Promise<boolean> => {
    // Data fetches ditembak paralel dengan /api/me (bukan menunggu /api/me selesai dulu) — tiap
    // endpoint sudah verifikasi token sendiri lewat requirePermission, jadi tidak perlu menunggu
    // hasil /api/me. Ini menghilangkan satu round-trip berurutan dari waktu sampai data pertama
    // tampil (mis. tab Analitik Mitra) saat login/refresh halaman.
    fetchDash(token); fetchSummary(token); fetchNav(token); fetchNewOrdersCount(token);
    const res = await fetch('/api/me', { headers: { 'x-admin-auth': token } });
    // Hanya 401 yang berarti token memang tidak berlaku (kedaluwarsa/dicabut). Error lain (5xx saat
    // server cold start / database sesaat bermasalah) dilempar supaya pemanggil bisa mencoba lagi —
    // dulu semua respons gagal dianggap "tidak valid" dan tokennya dihapus, jadi gangguan server
    // sesaat saat aplikasi dibuka membuat pengguna ter-logout.
    if (res.status === 401) return false;
    if (!res.ok) throw new Error(`/api/me ${res.status}`);
    const { user, permissions, superAdmin } = await res.json() as {
      user: { username: string; role: string; email: string | null; avatar: string | null; fullName?: string; uiLayout?: string | null; uiAppearance?: unknown; uiPins?: unknown; uiWidgets?: unknown };
      permissions: Record<string, Partial<Record<Action, boolean>>>;
      superAdmin: boolean;
    };
    hydrateLayout(user.username, user.uiLayout);
    hydrateAppearance(user.username, user.uiAppearance);
    hydratePins(user.username, user.uiPins);
    hydrateWidgets(user.username, user.uiWidgets);
    setCreds(token); setAuthUser(user); setPermissions(permissions); setSuperAdmin(superAdmin); setAuthed(true);
    return true;
  }, [fetchDash, fetchSummary, fetchNav, fetchNewOrdersCount, hydrateLayout, hydrateAppearance, hydratePins, hydrateWidgets]);

  // ── Session restore ──────────────────────────────────────
  useEffect(() => {
    const saved = localStorage.getItem('admin_creds');
    if (!saved) { setChecking(false); return; }
    (async () => {
      // Coba ulang saat gangguan jaringan/server — token hanya dihapus kalau server menyatakan
      // tidak berlaku (applySession → false). Kalau tetap gagal, layar login tampil tapi token
      // tetap disimpan, jadi muat ulang halaman berikutnya bisa langsung masuk lagi.
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const ok = await applySession(saved);
          if (!ok) localStorage.removeItem('admin_creds');
          break;
        } catch {
          if (attempt < 2) await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
        }
      }
      setChecking(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Jika tab aktif tidak (lagi) ada di daftar menu yang terlihat untuk role
  // ini — baik saat load awal (mis. Kasir tidak punya akses Analitik) atau
  // karena hak akses/struktur menu diubah di tengah sesi — pindah ke tab
  // pertama yang memang terlihat, daripada membiarkan halaman kosong.
  useEffect(() => {
    if (!authed || menus.length === 0) return;
    // 'admin-fee'/'tagihan-admin-fee' are deliberately not MenuDocs (see AppShell's TabId
    // comment) — exempt them here so opening either doesn't immediately bounce back to the
    // first visible menu item.
    if (activeTab === 'admin-fee' || activeTab === 'tagihan-admin-fee') return;
    const visible = new Set(menus.map(m => m.featureKey));
    if (!visible.has(activeTab)) {
      // Folder menus (featureKey null — pure grouping) aren't a real screen to land on,
      // so they're excluded here; otherwise a folder sorted first would make this silently
      // fail to redirect at all (setActiveTab(null) is a no-op, guarded below anyway).
      const firstVisible = menus
        .filter(m => m.featureKey)
        .slice()
        .sort((a, b) => a.order - b.order)[0]?.featureKey as TabId | undefined;
      if (firstVisible) setActiveTab(firstVisible);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menus, authed]);

  // ── Sliding session ─────────────────────────────────────
  // Perpanjang token selama aplikasi dipakai (saat dibuka/kembali ke tab, lalu tiap jam) supaya
  // pengguna tidak pernah ter-logout karena token kedaluwarsa — hanya logout manual, atau sesi
  // dicabut (kick admin, ganti password/role). Refresh cuma dikirim kalau token sudah berumur
  // lebih dari sehari, supaya creds tidak berganti terus-menerus.
  const refreshSession = useCallback(async () => {
    if (!authed || !creds) return;
    const iat = tokenIssuedAt(creds);
    if (iat && Date.now() / 1000 - iat < SESSION_REFRESH_AFTER_S) return;
    try {
      const res = await fetch('/api/auth/refresh', { method: 'POST', headers: { 'x-admin-auth': creds } });
      if (!res.ok) return; // 401 (sesi dicabut) ditangani heartbeat chat → ForceLogoutOverlay
      const { token } = await res.json() as { token: string | null };
      if (token) { localStorage.setItem('admin_creds', token); setCreds(token); }
    } catch {
      // Gagal jaringan — coba lagi di putaran berikutnya.
    }
  }, [authed, creds]);
  useVisiblePolling(refreshSession, 60 * 60 * 1000, [refreshSession]);

  const login = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault(); setLoginErr('');

    const errs: { username?: string; password?: string } = {};
    if (!username.trim()) errs.username = 'Username atau email wajib diisi.';
    if (!password)        errs.password = 'Password wajib diisi.';
    if (Object.keys(errs).length) { setFieldErrors(errs); return; }
    setFieldErrors({});

    const res = await fetch('/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    if (res.ok) {
      const data = await res.json() as LoginResult;
      if (data.twoFactor && data.challenge) {
        setTwoFactor({ challenge: data.challenge }); setTwoFactorCode('');
        return;
      }
      await handleLoginResult(data);
    } else {
      setFieldErrors({ username: ' ', password: ' ' });
      setLoginErr(res.status === 429 ? 'Terlalu banyak percobaan login. Coba lagi dalam beberapa menit.' : 'Username/email atau password salah.');
    }
  };

  // Hasil login yang sudah lolos semua verifikasi (password, dan kode 2FA bila aktif).
  const handleLoginResult = async (data: LoginResult) => {
    if (data.pending && data.requestId) {
      // Akun ini sedang online di sesi lain — tunggu sesi itu menerima/menolak (lihat
      // LoginApprovalScreen.tsx) sebelum token benar-benar diterbitkan.
      setPendingApproval({ requestId: data.requestId, deviceLabel: data.deviceLabel ?? 'perangkat lain', tempPassword: password });
      return;
    }
    if (data.mustChangePassword) {
      // Password sementara — jangan buka dashboard dulu, minta ganti password dulu.
      setPendingChange({ token: data.token!, tempPassword: password });
      return;
    }
    localStorage.setItem('admin_creds', data.token!);
    await applySession(data.token!);
  };

  const submitTwoFactor = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!twoFactor || !twoFactorCode.trim()) return;
    setTwoFactorBusy(true); setLoginErr('');
    try {
      const res = await fetch('/api/login/2fa', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challenge: twoFactor.challenge, code: twoFactorCode }),
      });
      const data = await res.json().catch(() => ({})) as LoginResult & { error?: string; expired?: boolean };
      if (!res.ok) {
        setLoginErr(data.error ?? 'Kode salah.');
        if (data.expired) { setTwoFactor(null); setPassword(''); }
        return;
      }
      setTwoFactor(null); setTwoFactorCode('');
      if (data.recoveryLeft !== undefined) {
        // Kode pemulihan terpakai — ingatkan sisanya supaya bisa dibuat ulang dari Profil.
        toast.success(`Anda masuk memakai kode pemulihan. Sisa kode pemulihan: ${data.recoveryLeft}. Buat kode baru dari menu Profil › Keamanan.`);
      }
      await handleLoginResult(data);
    } finally {
      setTwoFactorBusy(false);
    }
  };

  // Sesi lain menyetujui permintaan login ini (lihat LoginApprovalScreen.tsx) — lanjutkan
  // persis seperti login normal yang berhasil, termasuk kemungkinan masih harus ganti password
  // sementara.
  const handleApprovalApproved = async (result: { token: string; mustChangePassword?: boolean }) => {
    const tempPassword = pendingApproval?.tempPassword ?? password;
    setPendingApproval(null);
    if (result.mustChangePassword) {
      setPendingChange({ token: result.token, tempPassword });
      return;
    }
    localStorage.setItem('admin_creds', result.token);
    await applySession(result.token);
  };

  const handleApprovalRejected = (reason: string) => {
    setPendingApproval(null);
    setFieldErrors({ username: ' ', password: ' ' });
    setLoginErr(reason);
  };

  const handleApprovalExpired = () => {
    setPendingApproval(null);
    setLoginErr('Permintaan login kedaluwarsa — silakan coba lagi.');
  };

  const submitPasswordChange = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!pendingChange) return;
    setChangeErr('');
    if (newPass.length < 6) { setChangeErr('Password baru minimal 6 karakter.'); return; }
    if (newPass !== newPassConfirm) { setChangeErr('Konfirmasi password tidak cocok.'); return; }

    setChanging(true);
    try {
      const res = await fetch('/api/me', {
        method: 'PATCH',
        headers: { 'x-admin-auth': pendingChange.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: pendingChange.tempPassword, newPassword: newPass }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({ error: undefined })) as { error?: string };
        setChangeErr(d.error ?? 'Gagal mengubah password.');
        return;
      }
      // Server mengeluarkan token baru dengan mustChangePassword=false — token lama tetap
      // ditolak oleh route yang terproteksi walau passwordnya sudah diganti.
      const { token: newToken } = await res.json().catch(() => ({ token: undefined })) as { token?: string };
      const token = newToken ?? pendingChange.token;
      setPendingChange(null); setNewPass(''); setNewPassConfirm('');
      localStorage.setItem('admin_creds', token);
      await applySession(token);
    } finally {
      setChanging(false);
    }
  };

  const logout = () => {
    localStorage.removeItem('admin_creds');
    setAuthed(false); setDashData(null); setCreds('');
    setPermissions({}); setSuperAdmin(false); setModules([]); setMenus([]); setNewOrdersCount(0);
  };

  // ─── Screens: Loading & Login ────────────────────────────
  if (checking && bootSkin) return <DesktopBoot skin={bootSkin} appearance={bootAppearance} />;
  if (checking) return (
    <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--ground)' }}>
      <PageLoader label="Memuat dashboard" compact />
    </div>
  );

  if (pendingChange) return (
    <div className="min-h-screen flex items-center justify-center p-4 lg:p-8 relative overflow-hidden" style={{ background: 'var(--ground)' }}>
      <div className="relative w-full rounded-[28px] overflow-hidden p-8 lg:p-10"
        style={{ maxWidth: 420, background: 'var(--surface)', boxShadow: '0 24px 70px -20px rgba(30,16,8,0.35), 0 4px 18px rgba(30,16,8,0.08)' }}>
        <div className="flex flex-col items-center text-center mb-6">
          <div className="flex items-center justify-center rounded-2xl mb-4" style={{ width: 52, height: 52, background: 'var(--accent-bg)', color: 'var(--accent)' }}>
            <KeyRound size={22} />
          </div>
          <h1 className="text-xl font-extrabold mb-1" style={{ color: 'var(--text-primary)' }}>Set Password Baru</h1>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Ini login pertama Anda dengan password sementara — buat password baru sebelum melanjutkan.
          </p>
        </div>

        <form onSubmit={submitPasswordChange} className="space-y-4" noValidate>
          <div>
            <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Password Baru</label>
            <div className="relative">
              <input type={showPassword ? 'text' : 'password'} value={newPass}
                onChange={e => { setNewPass(e.target.value); setChangeErr(''); }}
                className="input" style={{ paddingRight: 40 }}
                placeholder="Minimal 6 karakter" autoComplete="new-password" autoFocus />
              <button type="button" onClick={() => setShowPassword(s => !s)} tabIndex={-1}
                style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', display: 'flex' }}>
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Konfirmasi Password Baru</label>
            <input type={showPassword ? 'text' : 'password'} value={newPassConfirm}
              onChange={e => { setNewPassConfirm(e.target.value); setChangeErr(''); }}
              className="input" placeholder="Ulangi password baru" autoComplete="new-password" />
          </div>
          {changeErr && (
            <div className="flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium animate-scale-in"
              style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>
              {changeErr}
            </div>
          )}
          <button type="submit" disabled={changing} className="btn-primary w-full justify-center py-3 text-sm">
            {changing ? <Loader2 size={16} className="animate-spin" /> : 'Simpan & Lanjutkan'}
          </button>
        </form>
      </div>
    </div>
  );

  if (pendingApproval) return (
    <LoginApprovalScreen
      requestId={pendingApproval.requestId}
      deviceLabel={pendingApproval.deviceLabel}
      onApproved={handleApprovalApproved}
      onRejected={handleApprovalRejected}
      onExpired={handleApprovalExpired}
    />
  );

  if (!authed) return (
    <div className="min-h-screen flex items-center justify-center p-4 lg:p-8 relative overflow-hidden" style={{ background: 'var(--ground)' }}>

      {/* Ambient background blobs */}
      <div className="login-blob absolute rounded-full pointer-events-none"
        style={{ width: 480, height: 480, top: -160, left: -160, background: 'radial-gradient(circle, var(--accent-light), transparent 70%)', filter: 'blur(10px)', opacity: 0.7 }} />
      <div className="login-blob absolute rounded-full pointer-events-none"
        style={{ width: 420, height: 420, bottom: -140, right: -140, background: 'radial-gradient(circle, var(--accent-bg), transparent 70%)', filter: 'blur(10px)', opacity: 0.8, animationDelay: '-6s' }} />

      {/* Card */}
      <div className="login-card relative w-full grid lg:grid-cols-2 rounded-[28px] overflow-hidden"
        style={{ maxWidth: 920, background: 'var(--surface)', boxShadow: '0 24px 70px -20px rgba(30,16,8,0.35), 0 4px 18px rgba(30,16,8,0.08)' }}>

        {/* Left panel — brand & motion */}
        <div className="hidden lg:flex flex-col justify-between p-12 relative overflow-hidden"
          style={{ background: 'linear-gradient(150deg, var(--sidebar) 0%, #2A1509 55%, var(--accent-dark) 130%)' }}>

          {/* decorative glow orbs */}
          <div className="login-blob login-glow absolute rounded-full pointer-events-none"
            style={{ width: 260, height: 260, top: -70, right: -70, background: 'radial-gradient(circle, rgba(212,105,30,0.55), transparent 70%)', filter: 'blur(4px)' }} />
          <div className="login-blob absolute rounded-full pointer-events-none"
            style={{ width: 220, height: 220, bottom: -60, left: -60, background: 'radial-gradient(circle, rgba(212,105,30,0.35), transparent 70%)', filter: 'blur(4px)', animationDelay: '-4s' }} />

          {/* floating snack icons */}
          <span className="login-snack absolute text-3xl" style={{ top: '18%', right: '18%', ['--r' as string]: '-8deg', animationDelay: '0s', opacity: 0.9 }}>🍪</span>
          <span className="login-snack absolute text-2xl" style={{ top: '52%', right: '8%', ['--r' as string]: '10deg', animationDelay: '-1.5s', opacity: 0.85 }}>🍿</span>
          <span className="login-snack absolute text-2xl" style={{ top: '68%', right: '32%', ['--r' as string]: '6deg', animationDelay: '-3s', opacity: 0.8 }}>🧁</span>
          <span className="login-snack absolute text-xl" style={{ top: '30%', right: '38%', ['--r' as string]: '-4deg', animationDelay: '-4.5s', opacity: 0.7 }}>🍩</span>

          <div className="flex items-center gap-3 relative z-10">
            <Image src="/icon-192.png" alt="logo" width={40} height={40} className="rounded-xl" />
            <span className="text-white font-bold text-[15px]">Cemilan Teh Risma</span>
          </div>

          <div className="relative z-10">
            <p className="text-4xl font-extrabold text-white leading-tight mb-3">
              Kendalikan<br />bisnis snack<br />Anda.
            </p>
            <p className="text-sm" style={{ color: 'var(--sidebar-text)' }}>
              Dashboard admin untuk mengelola produk,<br />pesanan, stok, dan analitik toko.
            </p>
          </div>

          <p className="text-xs relative z-10" style={{ color: 'var(--sidebar-muted)' }}>
            © 2025 Cemilan Teh Risma
          </p>
        </div>

        {/* Right panel — form */}
        <div className="flex flex-col items-center justify-center px-6 py-10 lg:p-12">
          <div className="w-full max-w-sm">
            <div className="flex flex-col items-center mb-8 lg:hidden login-field" style={{ animationDelay: '0.02s' }}>
              <Image src="/icon-192.png" alt="logo" width={56} height={56} className="rounded-2xl shadow mb-3" />
            </div>
            <h1 className="text-2xl font-extrabold mb-1 login-field" style={{ color: 'var(--text-primary)', animationDelay: '0.04s' }}>Masuk</h1>
            <p className="text-sm mb-8 login-field" style={{ color: 'var(--text-muted)', animationDelay: '0.08s' }}>Dashboard Admin Cemilan Teh Risma</p>

            {twoFactor ? (
            <form onSubmit={submitTwoFactor} className="space-y-4" noValidate>
              <div className="login-field">
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Kode Autentikasi 2 Langkah</label>
                <input type="text" inputMode="text" value={twoFactorCode} autoFocus
                  onChange={e => { setTwoFactorCode(e.target.value); setLoginErr(''); }}
                  className="input tabular" placeholder="6 digit dari aplikasi autentikator" autoComplete="one-time-code" />
                <p className="text-[11px] mt-1.5" style={{ color: 'var(--text-muted)' }}>
                  Buka aplikasi autentikator di HP Anda. HP hilang? Masukkan salah satu kode pemulihan.
                </p>
              </div>
              {loginErr && (
                <div className="flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium animate-scale-in"
                  style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>
                  {loginErr}
                </div>
              )}
              <button type="submit" disabled={twoFactorBusy || !twoFactorCode.trim()} className="btn-primary w-full justify-center py-3 text-sm">
                {twoFactorBusy ? 'Memeriksa…' : 'Verifikasi'}
              </button>
              <button type="button" onClick={() => { setTwoFactor(null); setTwoFactorCode(''); setLoginErr(''); }} className="btn-ghost w-full justify-center py-2.5 text-xs">
                Kembali
              </button>
            </form>
            ) : (
            <form onSubmit={login} className="space-y-4" noValidate>
              <div className="login-field" style={{ animationDelay: '0.12s' }}>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Username atau Email</label>
                <input type="text" value={username}
                  onChange={e => { setUsername(e.target.value); setFieldErrors(f => ({ ...f, username: undefined })); setLoginErr(''); }}
                  className={`input ${fieldErrors.username ? 'input-error' : ''}`}
                  placeholder="Masukkan username atau email" autoComplete="username" />
                {fieldErrors.username?.trim() && (
                  <p className="text-xs font-medium mt-1.5" style={{ color: 'var(--danger)' }}>{fieldErrors.username}</p>
                )}
              </div>
              <div className="login-field" style={{ animationDelay: '0.16s' }}>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Password</label>
                <div className="relative">
                  <input type={showPassword ? 'text' : 'password'} value={password}
                    onChange={e => { setPassword(e.target.value); setFieldErrors(f => ({ ...f, password: undefined })); setLoginErr(''); }}
                    className={`input ${fieldErrors.password ? 'input-error' : ''}`}
                    style={{ paddingRight: 40 }}
                    placeholder="Masukkan password" autoComplete="current-password" />
                  <button type="button" onClick={() => setShowPassword(s => !s)} tabIndex={-1}
                    style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', display: 'flex' }}>
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {fieldErrors.password?.trim() && (
                  <p className="text-xs font-medium mt-1.5" style={{ color: 'var(--danger)' }}>{fieldErrors.password}</p>
                )}
              </div>
              {loginErr && (
                <div className="flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium animate-scale-in"
                  style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>
                  {loginErr}
                </div>
              )}
              <button type="submit" className="login-field login-btn-shimmer btn-primary w-full justify-center py-3 text-sm relative overflow-hidden"
                style={{ animationDelay: '0.2s' }}>
                Masuk ke Dashboard
              </button>
            </form>
            )}

            {canInstall && !installed && (
              <button
                type="button"
                onClick={promptInstall}
                className="login-field btn-ghost w-full justify-center py-3 text-sm mt-3 flex items-center gap-2"
                style={{ border: '1px solid var(--border-2)', animationDelay: '0.24s' }}
              >
                <Download size={15} />
                Install Aplikasi Admin
              </button>
            )}

            {isIOS && !installed && (
              <div
                className="login-field w-full mt-3 flex items-center gap-2 px-4 py-3 rounded-xl text-xs"
                style={{ border: '1px solid var(--border-2)', color: 'var(--text-secondary)', animationDelay: '0.24s' }}
              >
                <Share size={14} style={{ flexShrink: 0 }} />
                <span>
                  Untuk install, ketuk ikon <strong>Share</strong> di Safari lalu pilih{' '}
                  <strong>&quot;Add to Home Screen&quot;</strong>
                </span>
              </div>
            )}

            <p className="text-center text-xs mt-8 login-field" style={{ color: 'var(--text-muted)', animationDelay: '0.28s' }}>
              Dikembangkan oleh PT. Eleven Digital Indonesia
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  // ─── Dashboard (Analytics) content ───────────────────────
  // Sub-view Analitik: dipakai bar pill di konten dan grup sidebar jendela (DashboardSections).
  const dashSubTabs = [
    { id: 'ringkasan' as const, label: 'Ringkasan', Icon: LayoutDashboard },
    { id: 'analitik-bisnis' as const, label: 'Analitik Bisnis', Icon: PieChart },
    { id: 'analitik-mitra' as const, label: 'Analitik Mitra', Icon: Store },
    ...(superAdmin || permissions['consign']?.view === true || permissions['stall-report']?.view === true ? [{ id: 'analitik-lapak' as const, label: 'Analitik Lapak', Icon: Store }] : []),
    { id: 'analitik-web' as const, label: 'Analitik Web', Icon: Globe },
  ];
  // Izin Lapak bisa hilang selagi Analitik Lapak aktif: tampilkan Ringkasan, bukan konten tanpa item aktif.
  const activeDashSubView = resolveSubView(dashSubView, dashSubTabs, 'ringkasan');
  // inSidebar: sub-view tampil di sidebar jendela, jadi bar pill di konten disembunyikan.
  const renderDashboardBody = (inSidebar: boolean) => (
    <div className="p-4 lg:p-6 space-y-5">

      <TopbarPortal>
        <Tooltip label="Refresh">
          <button aria-label="Refresh" onClick={() => {
            fetchDash(); fetchNewOrdersCount();
            // Refresh hanya sub-view yang sedang dibuka; sub-view lain dimuat saat dibuka.
            if (activeDashSubView === 'ringkasan') fetchSummary();
            else if (activeDashSubView === 'analitik-bisnis') fetchBusinessAnalytics();
            else if (activeDashSubView === 'analitik-mitra') fetchConsignmentAnalytics();
            else if (activeDashSubView === 'analitik-web') changeWebRange(webRange);
          }} disabled={loading} className="btn-ghost h-9 w-9 p-0 flex items-center justify-center">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </Tooltip>
      </TopbarPortal>

      {/* Sub-view — Ringkasan (harian) vs Analitik Bisnis (channel/keuangan/bahan baku) vs Analitik Web (pengunjung situs) */}
      {!inSidebar && (
      <div className="inline-flex rounded-xl overflow-hidden border flex-wrap" style={{ borderColor: 'var(--border)' }}>
        {dashSubTabs.map(t => (
          <button key={t.id} onClick={() => setDashSubView(t.id)}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold transition-all"
            style={activeDashSubView === t.id ? { background: 'var(--accent)', color: 'white' } : { color: 'var(--text-muted)' }}>
            <t.Icon size={13} /> {t.label}
          </button>
        ))}
      </div>
      )}

      {activeDashSubView === 'ringkasan' && (
      <div className="space-y-5">
      {/* Peringatan hutang supplier jatuh tempo (hanya pemegang izin Bahan Baku › lihat) */}
      <PayablesAlertBanner creds={creds} canView={superAdmin || permissions['materials']?.view === true}
        onOpen={() => { setMaterialsOpenSubTab('hutang'); setActiveTab('materials'); }} />
      {/* Loading */}
      {loading && !dashData && (
        <PageLoader compact />
      )}

      {dashData && summary && (
        <>
          {/* Filter periode */}
          <div className="flex flex-wrap items-center gap-1.5">
            {PERIOD_OPTIONS.map(p => (
              <button key={p.id} onClick={() => setSumPeriod(p.id)} disabled={sumLoading}
                className="px-3 py-1.5 rounded-xl text-xs font-bold transition-all"
                style={sumPeriod === p.id
                  ? { background: 'linear-gradient(135deg,#E8821A,#C96018)', color: 'white' }
                  : { background: 'var(--surface-2)', color: 'var(--text-muted)' }}>
                {p.label}
              </button>
            ))}
            {sumLoading && <RefreshCw size={13} className="animate-spin" style={{ color: 'var(--text-muted)' }} />}
          </div>
          {sumPeriod === 'custom' && (
            <div className="flex items-center gap-2">
              <DateInput value={sumCustomFrom} onChange={setSumCustomFrom} height={36} />
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>s/d</span>
              <DateInput value={sumCustomTo} onChange={setSumCustomTo} height={36} />
            </div>
          )}
          {sumError && (
            <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--danger)' }}>
              {sumError}
              <button onClick={() => { void fetchSummary(); }} className="underline">Coba lagi</button>
            </div>
          )}

          {/* Stat cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { icon: <Receipt    size={16}/>, label: 'Jumlah Pesanan', val: summary.orderCount.toString(), color: 'var(--accent)',  iconBg: 'var(--accent-bg)',  bar: 'var(--accent),#A84F10' },
              { icon: <TrendingUp size={16}/>, label: 'Omzet Kasir',  val: formatRp(summary.kasir), color: 'var(--success)', iconBg: 'var(--success-bg)', bar: '#15803D,#166534' },
              { icon: <Globe      size={16}/>, label: 'Omzet Online', val: formatRp(summary.online), color: '#7C3AED', iconBg: '#F5F3FF', bar: '#7C3AED,#6D28D9' },
              { icon: <Store      size={16}/>, label: 'Omzet Konsinyasi', val: formatRp(summary.konsinyasi), color: '#0284C7', iconBg: '#EFF6FF', bar: '#0284C7,#0369A1' },
              { icon: <Wallet     size={16}/>, label: 'Pendapatan Lain', val: formatRp(summary.lain), color: '#059669', iconBg: '#ECFDF5', bar: '#059669,#047857' },
              { icon: <Wallet     size={16}/>, label: 'Total Omzet', val: formatRp(summary.total), color: '#B45309', iconBg: '#FFFBEA', bar: '#B45309,#92400E' },
              { icon: <Package    size={16}/>, label: 'Produk Aktif',    val: dashData.productCount.toString(), color: '#0284C7',        iconBg: '#EFF6FF',           bar: '#0284C7,#0369A1' },
              { icon: <Users      size={16}/>, label: 'Total Reseller',  val: dashData.resellerCount.toString(),color: '#7C3AED',        iconBg: '#F5F3FF',           bar: '#7C3AED,#6D28D9' },
            ].map((c, i) => (
              <div key={i} className="card relative p-4 overflow-hidden"
                style={{ transition: 'transform 0.18s, box-shadow 0.18s', cursor: 'default' }}
                onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.transform = 'translateY(-2px)'; (e.currentTarget as HTMLDivElement).style.boxShadow = '0 8px 24px rgba(30,16,8,0.10)'; }}
                onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.transform = ''; (e.currentTarget as HTMLDivElement).style.boxShadow = ''; }}
              >
                <div style={{ width: 34, height: 34, borderRadius: 10, background: c.iconBg, color: c.color, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
                  {c.icon}
                </div>
                <p className="tabular" style={{ fontSize: 21, fontWeight: 800, letterSpacing: '-0.03em', color: 'var(--text-primary)', lineHeight: 1.15, marginBottom: 4 }}>{c.val}</p>
                <p style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--text-muted)' }}>{c.label}</p>
                <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 3, borderRadius: '0 0 12px 12px', background: `linear-gradient(90deg, ${c.bar})` }} />
              </div>
            ))}
          </div>

          {/* Revenue chart */}
          <div className="card p-5">
            <div className="flex items-center justify-between mb-5">
              <div>
                <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Tren Omzet</p>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Kasir, online, konsinyasi & pendapatan lain · {sumRange ? `${pdfDate(sumRange.from)} - ${pdfDate(sumRange.to)}` : ''}</p>
              </div>
              {summary.total > 0 && (
                <span className="badge badge-amber">
                  Total: {formatRp(summary.total)}
                </span>
              )}
            </div>
            {summary.revenueTrend.every(d => d.kasir + d.online + d.konsinyasi + d.lain === 0) ? (
              <div className="py-8 text-center">
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Belum ada transaksi pada periode ini</p>
              </div>
            ) : (
              <RevenueChart data={summary.revenueTrend} />
            )}
          </div>

          {/* Recent orders + Top products — 2-col */}
          <div className="grid lg:grid-cols-2 gap-4">

            {/* Recent orders */}
            {summary.recentOrders.length > 0 ? (
              <div className="card overflow-hidden">
                <div className="px-5 py-4 flex items-center gap-2" style={{ borderBottom: '1px solid var(--border-2)' }}>
                  <Receipt size={15} style={{ color: 'var(--accent)' }} />
                  <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Pesanan Terbaru</p>
                </div>
                <div className="divide-y divide-[var(--border-2)]" style={{ borderColor: 'var(--border-2)' }}>
                  {summary.recentOrders.map((o, i) => (
                    <div key={i} className="px-5 py-3.5 flex items-center gap-3"
                      style={{ transition: 'background 0.12s', cursor: 'default' }}
                      onMouseEnter={e => (e.currentTarget.style.background = 'var(--surface-2)')}
                      onMouseLeave={e => (e.currentTarget.style.background = '')}
                    >
                      <div style={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, background: 'var(--success)', boxShadow: '0 0 0 3px rgba(21,128,61,0.12)' }} />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold truncate" style={{ color: 'var(--text-primary)' }}>{o.customerName}</p>
                        <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{o.date}</p>
                      </div>
                      <span className="text-sm font-extrabold tabular flex-shrink-0" style={{ color: 'var(--success)' }}>
                        {formatRp(o.total)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="card p-10 text-center flex flex-col items-center justify-center">
                <div className="text-4xl mb-3">📊</div>
                <p className="text-sm font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>Belum ada transaksi</p>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Buat pesanan di tab <strong>Kasir</strong> untuk mulai melihat data.
                </p>
              </div>
            )}

            {/* Top products */}
            <div className="card overflow-hidden">
              <div className="px-5 py-4 flex items-center gap-2" style={{ borderBottom: '1px solid var(--border-2)' }}>
                <Award size={15} style={{ color: 'var(--accent)' }} />
                <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Produk Terlaris</p>
              </div>
              {summary.topProducts.length > 0 ? (
                <div className="divide-y divide-[var(--border-2)]" style={{ borderColor: 'var(--border-2)' }}>
                  {summary.topProducts.map((prod, i) => {
                    const rankColors = [
                      { fg: '#B8860B', bg: '#FFFBEA' },
                      { fg: '#6B7280', bg: '#F3F4F6' },
                      { fg: '#B07832', bg: '#FFF3E0' },
                    ];
                    const r = rankColors[i] ?? { fg: 'var(--text-muted)', bg: 'var(--surface-2)' };
                    const stockCls = prod.stock === 'Ada' ? 'badge-green' : prod.stock === 'Terbatas' ? 'badge-amber' : prod.stock === 'Habis' ? 'badge-red' : 'badge-gray';
                    return (
                      <div key={i} className="px-5 py-3.5 flex items-center gap-3"
                        style={{ transition: 'background 0.12s', cursor: 'default' }}
                        onMouseEnter={e => (e.currentTarget.style.background = 'var(--surface-2)')}
                        onMouseLeave={e => (e.currentTarget.style.background = '')}
                      >
                        <div style={{ width: 22, height: 22, borderRadius: 6, background: r.bg, color: r.fg, fontSize: 10, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          {i + 1}
                        </div>
                        <div style={{ width: 34, height: 34, borderRadius: 9, background: `${prod.bgColor}33`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 17, flexShrink: 0 }}>
                          {prod.emoji}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-bold truncate" style={{ color: 'var(--text-primary)' }}>{prod.name}</p>
                          <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{prod.count} terjual</p>
                        </div>
                        <span className={`badge ${stockCls} flex-shrink-0`}>{prod.stock}</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="px-5 py-10 text-center">
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Belum ada data penjualan produk</p>
                </div>
              )}
            </div>
          </div>

          {/* Stok menipis */}
          {dashData.lowStockItems.length > 0 && (
            <div className="card overflow-hidden">
              <div className="px-5 py-4 flex items-center gap-2" style={{ borderBottom: '1px solid var(--border-2)' }}>
                <AlertTriangle size={15} style={{ color: 'var(--warning)' }} />
                <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Stok Menipis</p>
                <span className="badge badge-amber">{dashData.lowStockItems.length}</span>
              </div>
              <div className="divide-y divide-[var(--border-2)]" style={{ borderColor: 'var(--border-2)' }}>
                {dashData.lowStockItems.slice(0, 8).map(item => (
                  <button key={`${item.kind}-${item.id}`}
                    onClick={() => setActiveTab(item.kind === 'product' ? 'products' : 'materials')}
                    className="w-full px-5 py-3.5 flex items-center gap-3 text-left"
                    style={{ transition: 'background 0.12s' }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'var(--surface-2)')}
                    onMouseLeave={e => (e.currentTarget.style.background = '')}
                  >
                    <span className={`badge ${item.kind === 'product' ? 'badge-blue' : 'badge-gray'} flex-shrink-0`}>
                      {item.kind === 'product' ? 'Produk' : 'Bahan Baku'}
                    </span>
                    <p className="text-sm font-bold truncate flex-1 min-w-0" style={{ color: 'var(--text-primary)' }}>{item.name}</p>
                    <span className="text-xs font-semibold tabular flex-shrink-0" style={{ color: 'var(--warning)' }}>
                      Sisa {formatQty(item.stockQty)} {item.unit} <span style={{ color: 'var(--text-muted)' }}>· min. {item.minStock}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      </div>
      )}

      {activeDashSubView === 'analitik-web' && (
      <div className="space-y-5">
      {/* ── Analitik Pengunjung Web ── */}
      <div className="flex items-center justify-between gap-2.5 pt-2 flex-wrap">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0"
            style={{ background: '#EFF6FF', color: '#0284C7' }}>
            <Globe size={16} />
          </div>
          <div>
            <p className="text-sm font-extrabold" style={{ color: 'var(--text-primary)' }}>Analitik Pengunjung Web</p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Data kunjungan situs toko</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
        <div className="flex items-center gap-1 p-1 rounded-xl" style={{ background: 'var(--surface-2)' }}>
          {([7, 30] as const).map(r => (
            <button key={r} onClick={() => changeWebRange(r)} disabled={webLoading}
              className="px-3 py-1.5 rounded-lg text-xs font-bold transition-colors"
              style={{
                background: webRange === r ? 'var(--surface)' : 'transparent',
                color: webRange === r ? 'var(--accent)' : 'var(--text-muted)',
                boxShadow: webRange === r ? '0 1px 4px rgba(30,16,8,0.10)' : 'none',
              }}>
              {r} hari
            </button>
          ))}
        </div>
        <AnalyticsPdfButton creds={creds} disabled={webLoading || !dashData?.webStats}
          filename={`analitik-web-${webRange}-hari-${new Date().toLocaleDateString('en-CA')}.pdf`}
          build={(): AnalyticsReportData | null => {
            const ws = dashData?.webStats;
            if (!ws) return null;
            const devTotal = ws.mobile + ws.desktop;
            const pct = (n: number) => devTotal > 0 ? `${Math.round((n / devTotal) * 100)}%` : '-';
            const last = ws.daily[ws.daily.length - 1]?.date;
            const first = ws.daily[0]?.date;
            return {
              title: 'ANALITIK PENGUNJUNG WEB',
              periodLabel: first && last ? `${pdfDate(first)} - ${pdfDate(last)} (${webRange} hari)` : `${webRange} hari terakhir`,
              generatedAt: pdfNow(),
              cards: [
                { label: 'Pengunjung Unik', value: ws.visitors.toLocaleString('id-ID') },
                { label: 'Total Pageview', value: ws.pageViews.toLocaleString('id-ID') },
                { label: 'Halaman / Pengunjung', value: ws.visitors > 0 ? (ws.pageViews / ws.visitors).toFixed(1) : '-' },
                { label: 'Perangkat', value: `Mobile ${pct(ws.mobile)} / Desktop ${pct(ws.desktop)}` },
              ],
              charts: [
                {
                  title: 'Tren Pageview & Pengunjung Unik', type: 'line', unit: 'num', labels: ws.daily.map(d => shortDate(d.date)),
                  series: [
                    { name: 'Pageview', color: '#0284C7', values: ws.daily.map(d => d.views) },
                    { name: 'Pengunjung unik', color: '#7C3AED', values: ws.daily.map(d => d.visitors) },
                  ],
                },
                {
                  title: 'Halaman Terpopuler', type: 'bar', unit: 'num', labels: ws.topPages.slice(0, 6).map(p => pageLabel(p.path)),
                  series: [{ name: 'Pengunjung', color: '#0284C7', values: ws.topPages.slice(0, 6).map(p => p.visitors) }],
                },
                {
                  title: 'Produk Terpopuler (Klik)', type: 'bar', unit: 'num', labels: ws.topProducts.slice(0, 6).map(p => p.name),
                  series: [{ name: 'Klik', color: '#D4691E', values: ws.topProducts.slice(0, 6).map(p => p.clicks) }],
                },
              ],
              sections: [
                {
                  title: 'Tren Pageview Harian', emptyText: 'Belum ada data kunjungan.',
                  columns: [{ header: 'Tanggal', width: '40%' }, { header: 'Pageview', width: '30%', align: 'right', bold: true }, { header: 'Pengunjung', width: '30%', align: 'right' }],
                  rows: ws.daily.map(d => [pdfDate(d.date), d.views, d.visitors]),
                  total: ['Total', ws.daily.reduce((a, d) => a + d.views, 0), ws.daily.reduce((a, d) => a + d.visitors, 0)],
                },
                {
                  title: 'Halaman Terpopuler', emptyText: 'Belum ada data.',
                  columns: [{ header: 'No', width: '8%', align: 'center' }, { header: 'Halaman', width: '62%', bold: true }, { header: 'Pengunjung', width: '30%', align: 'right' }],
                  rows: ws.topPages.map((p, i) => [i + 1, pageLabel(p.path), p.visitors]),
                },
                {
                  title: 'Menu Terklik', emptyText: 'Belum ada data.',
                  columns: [{ header: 'No', width: '8%', align: 'center' }, { header: 'Menu', width: '62%', bold: true }, { header: 'Klik', width: '30%', align: 'right' }],
                  rows: ws.topMenu.map((m, i) => [i + 1, pageLabel(m.path), m.count]),
                  total: ['', 'Total', ws.topMenu.reduce((a, m) => a + m.count, 0)],
                },
                {
                  title: 'Kategori Terpopuler', emptyText: 'Belum ada data.',
                  columns: [{ header: 'No', width: '8%', align: 'center' }, { header: 'Kategori', width: '62%', bold: true }, { header: 'Dilihat', width: '30%', align: 'right' }],
                  rows: ws.topCategories.map((c, i) => [i + 1, c.name, c.count]),
                  total: ['', 'Total', ws.topCategories.reduce((a, c) => a + c.count, 0)],
                },
                {
                  title: 'Produk Terpopuler', emptyText: 'Belum ada data.',
                  columns: [{ header: 'No', width: '8%', align: 'center' }, { header: 'Produk', width: '52%', bold: true }, { header: 'Klik', width: '20%', align: 'right' }, { header: 'Tambah ke Keranjang', width: '20%', align: 'right' }],
                  rows: ws.topProducts.map((p, i) => [i + 1, p.name, p.clicks, p.addToCart]),
                  total: ['', 'Total', ws.topProducts.reduce((a, p) => a + p.clicks, 0), ws.topProducts.reduce((a, p) => a + p.addToCart, 0)],
                },
              ],
            };
          }} />
        </div>
      </div>

      {/* Web stats error banner */}
      {dashData?.webStatsErr && (
        <div className="rounded-2xl px-4 py-3.5 flex items-start gap-3"
          style={{ background: 'var(--accent-bg)', border: '1px solid var(--accent-light)' }}>
          <span className="text-base flex-shrink-0">⚠️</span>
          <div>
            <p className="text-xs font-semibold" style={{ color: 'var(--accent-dark)' }}>Data pengunjung tidak tersedia</p>
            <p className="text-xs mt-0.5" style={{ color: 'var(--warning)' }}>{dashData.webStatsErr}</p>
          </div>
        </div>
      )}

      {/* Web stats cards */}
      {!dashData?.webStats && !dashData?.webStatsErr && <PageLoader compact />}

      {dashData?.webStats && (() => {
        const ws = dashData.webStats!;
        const devTotal = ws.mobile + ws.desktop;
        const mPct = devTotal > 0 ? Math.round((ws.mobile  / devTotal) * 100) : 0;
        const dPct = devTotal > 0 ? Math.round((ws.desktop / devTotal) * 100) : 0;
        const avgPages = ws.visitors > 0 ? (ws.pageViews / ws.visitors).toFixed(1) : '–';
        const todayViews = ws.daily.length > 0 ? ws.daily[ws.daily.length - 1].views : 0;
        const avgViews = ws.daily.length > 0
          ? Math.round(ws.daily.reduce((s, d) => s + d.views, 0) / ws.daily.length)
          : 0;
        return (
          <>
            {/* Stat cards — Perangkat gabung jadi 1 kartu (mobile/desktop split) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { icon: <Users      size={15}/>, label: 'Pengunjung Unik', val: ws.visitors.toLocaleString('id-ID'),  color: '#0284C7', bg: '#EFF6FF' },
                { icon: <Eye        size={15}/>, label: 'Total Pageview',  val: ws.pageViews.toLocaleString('id-ID'), color: '#7C3AED', bg: '#F5F3FF' },
                { icon: <BarChart2  size={15}/>, label: 'Hlm / Pengunjung',val: avgPages,                          color: '#059669', bg: '#ECFDF5' },
              ].map((c, i) => (
                <div key={i} className="card relative p-4 overflow-hidden">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center mb-3"
                    style={{ background: c.bg, color: c.color }}>
                    {c.icon}
                  </div>
                  <p className="text-xl font-extrabold tabular leading-tight mb-0.5" style={{ color: 'var(--text-primary)' }}>{c.val}</p>
                  <p className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>{c.label}</p>
                  <div className="absolute bottom-0 left-0 right-0 h-[3px] rounded-b-2xl"
                    style={{ background: `linear-gradient(90deg, ${c.color}, ${c.color}88)` }} />
                </div>
              ))}

              {/* Perangkat — mobile/desktop split dalam 1 kartu */}
              <div className="card relative p-4 overflow-hidden">
                <div className="flex items-center justify-between mb-2.5">
                  <div className="flex items-center gap-1.5">
                    <Smartphone size={13} style={{ color: '#0284C7' }} />
                    <Monitor size={13} style={{ color: '#7C3AED' }} />
                  </div>
                  <span className="text-[10px] font-semibold tabular" style={{ color: 'var(--text-muted)' }}>
                    {devTotal.toLocaleString('id-ID')} sesi
                  </span>
                </div>
                <p className="text-xl font-extrabold tabular leading-tight mb-2" style={{ color: 'var(--text-primary)' }}>
                  {mPct}% <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>mobile</span>
                </p>
                <div className="h-2 rounded-full overflow-hidden flex" style={{ background: 'var(--border-2)' }}>
                  <div style={{ width: `${mPct}%`, background: '#0284C7' }} />
                  <div style={{ width: `${dPct}%`, background: '#7C3AED' }} />
                </div>
                <p className="text-[11px] font-semibold mt-1.5" style={{ color: 'var(--text-muted)' }}>Perangkat</p>
              </div>
            </div>

            {/* Pageview trend */}
            {ws.daily.length > 0 && (
              <div className="card p-5">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Tren Pageview {webRange} Hari</p>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Kunjungan halaman per hari</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="badge" style={{ background: '#EFF6FF', color: '#0284C7' }}>
                      Hari ini: {todayViews}
                    </span>
                    <span className="badge" style={{ background: 'var(--surface-2)', color: 'var(--text-muted)' }}>
                      Rata-rata: {avgViews}/hari
                    </span>
                  </div>
                </div>
                <PageviewChart data={ws.daily} />
              </div>
            )}

            {/* Top pages */}
            {ws.topPages.length > 0 && (
              <div className="card overflow-hidden">
                <div className="px-5 py-4 flex items-center gap-2" style={{ borderBottom: '1px solid var(--border-2)' }}>
                  <span>🔥</span>
                  <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Halaman Terpopuler</p>
                </div>
                <div className="divide-y divide-[var(--border-2)]" style={{ borderColor: 'var(--border-2)' }}>
                  {ws.topPages.slice(0, 5).map((p, i) => {
                    const top = ws.topPages[0].visitors;
                    const pct = Math.round((p.visitors / top) * 100);
                    return (
                      <div key={i} className="px-5 py-3.5 flex items-center gap-3">
                        <span className="w-6 h-6 rounded-lg flex items-center justify-center text-xs font-black flex-shrink-0"
                          style={{ background: i === 0 ? 'var(--accent-bg)' : 'var(--surface-2)', color: i === 0 ? 'var(--accent)' : 'var(--text-muted)' }}>
                          {i + 1}
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                            {pageLabel(p.path)}
                          </p>
                          <div className="h-1.5 rounded-full mt-1.5 overflow-hidden" style={{ background: 'var(--border-2)' }}>
                            <div className="h-full rounded-full" style={{ width: `${pct}%`, background: '#0284C7' }} />
                          </div>
                        </div>
                        <span className="text-sm font-bold tabular flex-shrink-0" style={{ color: 'var(--text-secondary)' }}>
                          {p.visitors.toLocaleString('id-ID')}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Menu & Kategori terbanyak diklik */}
            {(ws.topMenu.length > 0 || ws.topCategories.length > 0) && (
              <div className="grid lg:grid-cols-2 gap-4">
                {ws.topMenu.length > 0 && (
                  <div className="card p-5">
                    <div className="flex items-center gap-2 mb-4">
                      <div className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0"
                        style={{ background: '#EFF6FF', color: '#0EA5E9' }}>
                        <MousePointerClick size={15} />
                      </div>
                      <div>
                        <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Menu Paling Banyak Diklik</p>
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Klik navigasi {webRange} hari terakhir</p>
                      </div>
                    </div>
                    <TopListChart
                      color="#0EA5E9"
                      items={ws.topMenu.slice(0, 6).map(m => ({ label: pageLabel(m.path), value: m.count }))}
                    />
                  </div>
                )}

                {ws.topCategories.length > 0 && (
                  <div className="card p-5">
                    <div className="flex items-center gap-2 mb-4">
                      <div className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0"
                        style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }}>
                        <Tag size={15} />
                      </div>
                      <div>
                        <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Kategori Terpopuler</p>
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Klik filter kategori produk</p>
                      </div>
                    </div>
                    <TopListChart
                      color="var(--accent)"
                      items={ws.topCategories.map(c => ({ label: c.name, value: c.count, emoji: c.emoji }))}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Produk terbanyak diklik */}
            {ws.topProducts.length > 0 && (
              <div className="card p-5">
                <div className="flex items-center gap-2 mb-4">
                  <div className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0"
                    style={{ background: '#FEF2F2', color: 'var(--accent)' }}>
                    <ShoppingCart size={15} />
                  </div>
                  <div>
                    <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Produk Paling Banyak Diklik</p>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Klik kartu produk · label menunjukkan yang ditambah ke keranjang</p>
                  </div>
                </div>
                <TopListChart
                  color="var(--accent)"
                  items={ws.topProducts.slice(0, 6).map(p => ({
                    label: p.name,
                    value: p.clicks,
                    emoji: p.emoji,
                    sub: p.addToCart > 0 ? `🛒${p.addToCart}` : undefined,
                  }))}
                />
              </div>
            )}
          </>
        );
      })()}
      </div>
      )}

      {activeDashSubView === 'analitik-bisnis' && (
        <BusinessAnalyticsSection
          data={bizData}
          loading={bizLoading}
          error={bizError}
          onRetry={() => { void fetchBusinessAnalytics(); }}
          period={bizPeriod}
          customFrom={bizCustomFrom}
          customTo={bizCustomTo}
          onPeriodChange={setBizPeriod}
          onCustomFromChange={setBizCustomFrom}
          onCustomToChange={setBizCustomTo}
          onNavigateFinance={() => setActiveTab('finance-report')}
          creds={creds}
        />
      )}

      {activeDashSubView === 'analitik-lapak' && <LapakAnalyticsSection creds={creds} />}

      {activeDashSubView === 'analitik-mitra' && (
        <ConsignmentAnalyticsSection
          data={mitraData}
          loading={mitraLoading}
          error={mitraError}
          onRetry={() => { void fetchConsignmentAnalytics(); }}
          period={mitraPeriod}
          customFrom={mitraCustomFrom}
          customTo={mitraCustomTo}
          onPeriodChange={setMitraPeriod}
          onCustomFromChange={setMitraCustomFrom}
          onCustomToChange={setMitraCustomTo}
          onNavigateLocation={() => setActiveTab('consignment')}
          creds={creds}
        />
      )}

    </div>
  );


  // ─── Main render ──────────────────────────────────────────
  const adminUsername = authUser?.username ?? 'Admin';
  // Lets the 5 RBAC-management tabs hide/disable actions the caller's own
  // role can't perform (e.g. a role with `roles:view` but not `roles:create`
  // shouldn't see a live "Tambah Role" button that only 403s on click) —
  // the API is still the real enforcement point, this is just UI polish.
  const can = (featureKey: string, action: Action) => superAdmin || permissions[featureKey]?.[action] === true;
  // Mode jendela aktif (layout Windows/Mac, layar >= lg, menu aktif berjendela): isi tab dirender di jendela oleh AppShell,
  // jadi tidak ikut dirender lagi sebagai children Klasik.
  const desktopShown = isDesktopShown(layout, isWide, activeTab);
  // Isi satu tab (JSX yang dulu langsung di dalam <AppShell>). Dipakai jalur Klasik (activeTab) dan jendela mode Desktop
  // (tabId jendela). PosTab sengaja TIDAK di sini: ia selalu ter-mount di luar rantai ini (dirender AppShell lewat renderPos).
  const renderTab = (tab: TabId) => (
    <>
      {tab === 'dashboard'  && (
        <DashboardSections items={dashSubTabs} active={activeDashSubView} onSelect={id => setDashSubView(id as typeof activeDashSubView)}>
          {inSidebar => (loading && !dashData ? <PageLoader /> : renderDashboardBody(inSidebar))}
        </DashboardSections>
      )}
      {tab === 'products'   && <ProductsTab   creds={creds} can={(a: Action) => can('products', a)} />}
      {tab === 'categories' && <CategoriesTab creds={creds} />}
      {tab === 'orders'     && (
        <OrdersTab creds={creds} highlightInvoice={highlightInvoice} highlightOrderId={highlightOrderId}
          onHighlightHandled={() => { setHighlightInvoice(null); setHighlightOrderId(null); }}
          onNewOrdersCountChange={setNewOrdersCount} />
      )}
      {tab === 'resellers'  && <ResellersTab creds={creds} />}
      {tab === 'customers'  && <CustomersTab creds={creds} />}
      {tab === 'storefront-customers' && <StorefrontCustomersTab creds={creds} />}
      {tab === 'reviews'    && <ReviewsTab creds={creds} />}
      {tab === 'stock'      && <StockTab     creds={creds} products={posProducts} categories={posCategories} />}
      {tab === 'stock-report' && <StockReportTab creds={creds} products={posProducts} categories={posCategories} />}
      {tab === 'po-report' && <ProcurementReportTab creds={creds} kind="po" />}
      {tab === 'gr-report' && <ProcurementReportTab creds={creds} kind="gr" />}
      {tab === 'opname-report' && <ProcurementReportTab creds={creds} kind="opname" />}
      {tab === 'suppliers'  && <SuppliersTab  creds={creds} />}
      {tab === 'materials'  && (
        <MaterialsTab creds={creds} highlightMaterialId={highlightMaterialId}
          onHighlightHandled={() => setHighlightMaterialId(null)}
          canEdit={can('materials', 'edit')} openSubTab={materialsOpenSubTab} onSubTabOpened={() => setMaterialsOpenSubTab(null)} />
      )}
      {(tab === 'purchase-orders' || tab === 'goods-receipts') && (
        <PurchaseFlowTab creds={creds} view={tab === 'purchase-orders' ? 'po' : 'gr'} canApprove={can('goods-receipts', 'approve')} canApprovePo={can('purchase-orders', 'approve')}
          onGoto={(v, grId) => { setOpenGrId(grId ?? null); setActiveTab(v === 'po' ? 'purchase-orders' : 'goods-receipts'); }}
          openGrId={tab === 'goods-receipts' ? openGrId : null} onOpenGrHandled={() => setOpenGrId(null)} />
      )}
      {tab === 'production' && <ProductionTab creds={creds} products={posProducts} />}
      {tab === 'consignment' && (
        <ConsignmentTab creds={creds} products={posProducts} can={(a: Action) => can('consignment', a)}
          highlightShipmentId={highlightShipmentId} highlightRecapId={highlightRecapId} highlightTransferId={highlightTransferId}
          onHighlightHandled={() => { setHighlightShipmentId(null); setHighlightRecapId(null); setHighlightTransferId(null); }} />
      )}
      {tab === 'mitra-report' && <MitraDailyReportTab creds={creds} />}
      {tab === 'wa-forward' && <WaForwardTab creds={creds} can={(a: Action) => can('wa-forward', a)} />}
      {tab === 'po-periods' && <PoPeriodsTab creds={creds} can={(a: Action) => can('po-periods', a)} onOpenOrder={invoiceNo => { setHighlightInvoice(invoiceNo); setActiveTab('orders'); }} onAddOrder={can('pos', 'create') ? () => { setPoKasirNonce(n => n + 1); setActiveTab('pos'); } : undefined} />}
      {tab === 'consign'    && <TitipJualTab  creds={creds} mode="main" can={(a: Action) => can('consign', a)} onOpenJournal={id => { setJournalStallId(id); setJournalSeq(n => n + 1); setActiveTab('consign-journal'); }} />}
      {tab === 'consign-opname' && <TitipJualTab creds={creds} mode="opname" can={(a: Action) => can('consign-opname', a)} />}
      {tab === 'consign-journal' && <TitipJualTab creds={creds} mode="journal" can={(a: Action) => can('consign-journal', a)} journalStallId={journalStallId} journalSeq={journalSeq} />}
      {tab === 'stall-own'  && <StallOwnTab   creds={creds} can={(a: Action) => can('stall-own', a)} />}
      {tab === 'stall-pos'  && <KasirLapakTab creds={creds} can={(a: Action) => can('stall-pos', a)} />}
      {tab === 'stall-sales-report' && <CashierSalesReportTab creds={creds} />}
      {tab === 'stall-report' && <StallSalesReportTab creds={creds} />}
      {tab === 'income'     && <IncomeTab     creds={creds} />}
      {tab === 'expenses'   && <ExpensesTab   creds={creds} />}
      {tab === 'capital'    && <CapitalTab    creds={creds} can={(a: Action) => can('capital', a)} />}
      {tab === 'wallets'    && <WalletsTab    creds={creds} />}
      {tab === 'finance-report' && (
        <FinanceReportTab creds={creds}
          onOpenOrder={invoiceNo => { setHighlightInvoice(invoiceNo); setActiveTab('orders'); }} />
      )}
      {tab === 'product-report' && <ProductReportTab creds={creds} can={(a: Action) => can('product-report', a)} canWallet={(a: Action) => can('wallets', a)} isSuperAdmin={superAdmin} />}
      {tab === 'settings'   && <SettingsTab  creds={creds} />}
      {tab === 'users'      && <UsersTab     creds={creds} currentUsername={adminUsername} can={(a: Action) => can('users', a)} />}
      {tab === 'roles'      && <RolesTab     creds={creds} can={(a: Action) => can('roles', a)} />}
      {tab === 'modules'    && <ModulesTab   creds={creds} can={(a: Action) => can('modules', a)} onChanged={() => fetchNav(creds)} />}
      {tab === 'menus'      && <MenusTab     creds={creds} can={(a: Action) => can('menus', a)} onChanged={() => fetchNav(creds)} />}
      {tab === 'role-permissions' && <RolePermissionsTab creds={creds} can={(a: Action) => can('role-permissions', a)} />}
      {tab === 'history'    && <HistoryTab   creds={creds} />}
      {tab === 'admin-fee' && superAdmin && <AdminFeeTab creds={creds} />}
      {tab === 'tagihan-admin-fee' && authUser?.role === 'admin' && <AdminFeeBillingTab creds={creds} />}
      {tab === 'notifications' && (
        <NotificationsTab creds={creds} username={adminUsername} onOpenNotification={handleOpenNotification} />
      )}
    </>
  );

  return (
    <>
    <DataSyncProvider enabled={desktopShown}>
    <DataSyncBridge onCategories={refreshPosCategories} onProducts={refreshPosStock} onConsignment={() => mitraSyncRef.current()} />
    <AppShell
      activeTab={activeTab}
      setActiveTab={setActiveTab}
      onLogout={logout}
      onForceLogout={reason => setForceLogoutReason(reason)}
      hasCart={posCartCount > 0}
      cartCount={posCartCount}
      username={adminUsername}
      superAdmin={superAdmin}
      creds={creds}
      role={authUser?.role}
      email={authUser?.email ?? null}
      avatar={authUser?.avatar ?? null}
      fullName={authUser?.fullName}
      onProfileUpdated={patch => setAuthUser(u => u ? { ...u, ...patch } : u)}
      modules={modules}
      menus={menus}
      badges={{ orders: newOrdersCount }}
      onOpenNotification={handleOpenNotification}
      layout={layout}
      wide={isWide}
      layoutBusy={layoutBusy}
      onLayoutChange={changeLayout}
      renderWindowTab={renderTab}
      navNonce={navNonce}
      appearance={appearance}
      pins={{ effective: pinsApi.effective, toggle: pinsApi.toggle, move: pinsApi.move }}
      widgets={{ widgets: widgetsApi.widgets, apply: widgetsApi.apply, setConfig: widgetsApi.setConfig, notify: widgetsApi.notifyError, creds, can }}
      renderPos={active => (
        <PosTab
          creds={creds}
          posProducts={posProducts}
          posCategories={posCategories}
          resellerList={resellerList}
          customerList={customerList}
          bankOptions={bankOptions}
          isActive={active}
          productsLoading={loading && posProducts.length === 0}
          username={adminUsername}
          onCartChange={setPosCartCount}
          onGoToOrders={() => setActiveTab('orders')}
          onRefresh={() => fetchDash()}
          onRefreshStock={refreshPosStock}
          poRequestNonce={poKasirNonce}
        />
      )}
    >
      {!desktopShown && renderTab(activeTab)}
    </AppShell>
    </DataSyncProvider>
    {forceLogoutReason && (
      <ForceLogoutOverlay
        reason={forceLogoutReason}
        onDismiss={() => { setForceLogoutReason(null); logout(); }}
      />
    )}
    </>
  );
}
