'use client';

import { useState, useEffect, useCallback, useContext } from 'react';
import { Package, Users, Store, Boxes, ArrowLeftRight, RefreshCw, Banknote } from 'lucide-react';
import PageLoader from '@/components/PageLoader';
import TopbarPortal from '@/components/TopbarPortal';
import Tooltip from '@/components/Tooltip';
import type { Action } from '@/types/rbac';
import {
  API, type TitipJualData, type Stall, type Consignor, type CProduct, type StallItem, type Warehouse, type MasterBank, type StaffUser, type Category,
} from './titip-jual/shared';
import ProductsSection from './titip-jual/ProductsSection';
import ConsignorsSection from './titip-jual/ConsignorsSection';
import StallsSection from './titip-jual/StallsSection';
import StockSection from './titip-jual/StockSection';
import ReceiptsSection from './titip-jual/ReceiptsSection';
import SettlementsSection from './titip-jual/SettlementsSection';
import AdjustmentsSection, { AdjustmentsSidebarRegistrar, useAdjustmentFilters } from './titip-jual/AdjustmentsSection';
import WalletOverview, { JournalSidebarRegistrar, useJournalState } from './titip-jual/WalletOverview';
import { useWindowSections, WindowSectionsContext, type SectionIcon } from '@/lib/WindowSectionsContext';
import { useBumpData, useOnDataRevision } from '@/lib/data-sync';

type SubTab = 'products' | 'consignors' | 'stalls' | 'stock' | 'receipts' | 'settlements';
// 'main' = halaman Titip Jual bertab; 'opname' & 'journal' = menu sendiri di sidebar (satu layar penuh).
export type TitipJualMode = 'main' | 'opname' | 'journal';

const SUB_TABS: { id: SubTab; label: string; Icon: React.ElementType }[] = [
  { id: 'products', label: 'Produk', Icon: Package },
  { id: 'consignors', label: 'Penitip', Icon: Users },
  { id: 'stalls', label: 'Lapak', Icon: Store },
  { id: 'stock', label: 'Stok per Lapak', Icon: Boxes },
  { id: 'receipts', label: 'Terima & Retur', Icon: ArrowLeftRight },
  { id: 'settlements', label: 'Rekap & Bayar', Icon: Banknote },
];

// Titip Jual: pihak luar menitipkan barang untuk dijual di lapak kita. Tahap 1 = data induk
// (lapak, penitip, produk + harga/skema per lapak) dan stok titipan (terima/retur). Penjualan via
// Kasir/Order + rekap pembayaran ke penitip menyusul di tahap berikutnya.
async function fetchAll(creds: string): Promise<TitipJualData> {
  const h = { 'x-admin-auth': creds };
  const json = async <T,>(url: string, fallback: T): Promise<T> => {
    const r = await fetch(`${API}${url}`, { headers: h });
    return r.ok ? await r.json() as T : fallback;
  };
  const [s, c, p, w, b, u, cat] = await Promise.all([
    json<{ stalls: Stall[] }>('/api/stalls', { stalls: [] }),
    json<{ consignors: Consignor[] }>('/api/consignors', { consignors: [] }),
    json<{ products: CProduct[]; stallItems: StallItem[] }>('/api/consign/products', { products: [], stallItems: [] }),
    json<{ warehouses: Warehouse[] }>('/api/warehouses', { warehouses: [] }),
    json<{ banks: MasterBank[] }>('/api/master-banks', { banks: [] }),
    json<{ users: StaffUser[] }>('/api/stalls/assignable-users', { users: [] }),
    json<{ categories: Category[] }>('/api/categories', { categories: [] }),
  ]);
  return { stalls: s.stalls, consignors: c.consignors, products: p.products, stallItems: p.stallItems, warehouses: w.warehouses, banks: b.banks, staff: u.users, categories: cat.categories };
}

// Dipasang hanya saat mode 'main' (hook tak bisa bersyarat); mode opname/journal punya pendaftar sendiri (AdjustmentsSidebarRegistrar, JournalSidebarRegistrar).
// Tidak merender apa pun; berdiri sendiri (di luar tata letak isi) dan dipasang SEJAK data masih dimuat, di posisi pohon yang sama sebelum dan
// sesudah data siap, supaya sidebar langsung berisi sub-tab (tanpa angka) alih-alih menunggu data lalu berkedip.
function SubTabRegistrar({ sub, setSub }: { sub: SubTab; setSub: (s: SubTab) => void }) {
  useWindowSections({
    label: 'Sub-menu Titip Jual',
    groups: [{ id: 'titip-jual', items: SUB_TABS.map(t => ({ id: t.id, label: t.label, Icon: t.Icon as SectionIcon })) }],
    activeId: sub, onSelect: id => setSub(id as SubTab), title: SUB_TABS.find(t => t.id === sub)?.label,
  });
  return null;
}

// Pill sub-tab bawaan: hanya bila sidebar jendela tidak tampil (Klasik, mobile, jendela sempit).
function SubTabPills({ sub, setSub }: { sub: SubTab; setSub: (s: SubTab) => void }) {
  const host = useContext(WindowSectionsContext);
  if (host?.sidebarVisible) return null;
  return (
    <div className="flex-shrink-0 px-4 lg:px-6 pt-4">
      <div className="inline-flex max-w-full rounded-xl overflow-x-auto no-scrollbar border" style={{ borderColor: 'var(--border)' }}>
        {SUB_TABS.map(t => (
          <button key={t.id} onClick={() => setSub(t.id)}
            aria-label={t.label}
            className="flex items-center gap-1.5 px-3.5 sm:px-4 py-2 text-xs font-bold transition-all whitespace-nowrap flex-shrink-0"
            style={sub === t.id ? { background: 'linear-gradient(135deg,#E8821A,#C96018)', color: 'white' } : { color: 'var(--text-muted)' }}>
            <t.Icon size={13} /> <span className={sub === t.id ? '' : 'hidden sm:inline'}>{t.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export default function TitipJualTab({ creds, can, mode, journalStallId = '', journalSeq = 0, onOpenJournal }: {
  creds: string; can: (a: Action) => boolean; mode: TitipJualMode; journalStallId?: string; journalSeq?: number; onOpenJournal?: (stallId: string) => void;
}) {
  const [sub, setSub] = useState<SubTab>('products');
  const [data, setData] = useState<TitipJualData | null>(null);
  // State filter Opname dan Dompet Lapak diangkat ke sini agar sidebar terdaftar sejak tab dimount (sebelum data siap). Tidak dipakai di mode lain.
  const adjFilters = useAdjustmentFilters();
  const journal = useJournalState(journalStallId);
  // Jurnal dibuka ulang (lapak/urutan berubah): kembali ke bawaan, setara remount WalletOverview sebelumnya.
  const journalKey = `${journalStallId}:${journalSeq}`;
  const [seenJournalKey, setSeenJournalKey] = useState(journalKey);
  if (seenJournalKey !== journalKey) { setSeenJournalKey(journalKey); journal.jf.reset(journalStallId); journal.setSelected(journalStallId); }

  const load = useCallback(async () => { setData(await fetchAll(creds)); }, [creds]);
  // Mode jendela: semua mutasi Titip Jual (terima/retur/penyesuaian/transfer stok, produk/penitip/lapak, rekap, dompet lapak) memanggil
  // `reload` SESUDAH berhasil; di titik pusat itu data tab dimuat ulang lalu domain 'consign' di-bump (pembaca: instance Titip Jual lain, Laporan Lapak, Analitik Lapak).
  const bumpData = useBumpData();
  // Id sumber per mode (jendela Titip Jual 'main' dan Opname 'opname' bisa ter-mount bersamaan): bump satu instance tidak dilewati
  // instance lain, dan tidak memuat ulang dirinya sendiri.
  const syncId = `titip-jual-tab:${mode}`;
  const reloadAfterWrite = useCallback(async () => { await load(); bumpData('consign', syncId); }, [load, bumpData, syncId]);
  useOnDataRevision('consign', () => { void load(); }, syncId);
  // Kategori diubah di jendela Kategori -> hanya kategori yang dimuat ulang (tanpa spinner penuh, sub-tab/filter tidak tersentuh).
  useOnDataRevision('categories', () => {
    fetch(`${API}/api/categories`, { headers: { 'x-admin-auth': creds } })
      .then(async r => { if (r.ok) { const { categories } = await r.json() as { categories: Category[] }; setData(d => (d ? { ...d, categories } : d)); } })
      .catch(() => {});
  });
  useEffect(() => {
    let alive = true;
    fetchAll(creds).then(d => { if (alive) setData(d); });
    return () => { alive = false; };
  }, [creds]);

  // Satu pemilik pendaftaran sidebar per mode, di posisi pohon yang sama sebelum dan sesudah data siap.
  const registrar = mode === 'main' ? <SubTabRegistrar sub={sub} setSub={setSub} />
    : mode === 'opname' ? <AdjustmentsSidebarRegistrar filters={adjFilters} stalls={data?.stalls ?? []} />
    : <JournalSidebarRegistrar state={journal} stalls={data?.stalls} />;
  if (!data) return <>{registrar}<PageLoader /></>;

  const props = { creds, data, reload: reloadAfterWrite, can: (a: 'view' | 'create' | 'edit' | 'delete') => can(a), goTo: setSub, journalStallId, openJournal: onOpenJournal };

  return (
    <>
    {registrar}
    <div className="flex flex-col h-full">
      <TopbarPortal>
        <Tooltip label="Refresh">
          <button onClick={() => { load(); }} className="btn-ghost h-9 w-9 p-0 flex items-center justify-center" title="Refresh">
            <RefreshCw size={14} />
          </button>
        </Tooltip>
      </TopbarPortal>

      {mode === 'main' && <SubTabPills sub={sub} setSub={setSub} />}

      <div className="flex-1 overflow-y-auto thin-scrollbar">
        <div className="p-4 lg:p-6 animate-fade-up">
          {mode === 'opname' && <AdjustmentsSection {...props} filters={adjFilters} />}
          {mode === 'journal' && <WalletOverview key={journalKey} {...props} state={journal} />}
          {mode === 'main' && sub === 'products' && <ProductsSection {...props} />}
          {mode === 'main' && sub === 'consignors' && <ConsignorsSection {...props} />}
          {mode === 'main' && sub === 'stalls' && <StallsSection {...props} />}
          {mode === 'main' && sub === 'stock' && <StockSection {...props} />}
          {mode === 'main' && sub === 'receipts' && <ReceiptsSection {...props} />}
          {mode === 'main' && sub === 'settlements' && <SettlementsSection {...props} />}
        </div>
      </div>
    </div>
    </>
  );
}
