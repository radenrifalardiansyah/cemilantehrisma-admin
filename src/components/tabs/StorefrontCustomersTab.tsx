'use client';

import { useEffect, useState, useCallback, useContext } from 'react';
import EmptyAddCard from '../EmptyAddCard';
import { Search, Trash2, Smartphone, Globe, RefreshCw, Check, Loader2, LayoutGrid } from 'lucide-react';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/Confirm';
import Tooltip from '@/components/Tooltip';
import TopbarPortal from '@/components/TopbarPortal';
import ViewToggle from '@/components/ViewToggle';
import PageSizeSelect from '@/components/PageSizeSelect';
import { useViewMode } from '@/lib/useViewMode';
import PageLoader from '@/components/PageLoader';
import { useFinderList, ListChromeContext } from '@/lib/ListChromeContext';
import FinderList, { type FinderColumn } from '@/components/FinderList';
import { useWindowSections, type SectionGroup } from '@/lib/WindowSectionsContext';
import SectionFilterControls from '@/components/tabs/SectionFilterControls';

interface StorefrontCustomer {
  id: string;
  name?: string;
  phone?: string;
  email?: string;
  authProvider?: 'google';
  createdAt?: { seconds: number };
}

type MethodFilter = 'all' | 'google' | 'phone';
const METHOD_LABEL: Record<MethodFilter, string> = { all: 'Semua', google: 'Google', phone: 'HP + Password' };

function formatDate(c: StorefrontCustomer) {
  if (c.createdAt?.seconds)
    return new Date(c.createdAt.seconds * 1000).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  return '-';
}

function Checkbox({ checked, indeterminate, onChange, label }: {
  checked: boolean; indeterminate?: boolean; onChange: () => void; label?: string;
}) {
  return (
    <button
      aria-label={label}
      onClick={e => { e.stopPropagation(); onChange(); }}
      className="flex-shrink-0 w-[18px] h-[18px] rounded-[5px] border-2 flex items-center justify-center transition-colors"
      style={{
        background:  checked || indeterminate ? 'var(--accent)' : 'transparent',
        borderColor: checked || indeterminate ? 'var(--accent)' : 'var(--border)',
      }}
    >
      {indeterminate && !checked
        ? <span style={{ width: 8, height: 2, background: '#fff', borderRadius: 1, display: 'block' }} />
        : checked
          ? <Check size={11} color="#fff" strokeWidth={3} />
          : null}
    </button>
  );
}

// Akun yang customer buat sendiri di storefront untuk checkout — beda dengan tab
// "Pelanggan" (kontak CRM yang diinput admin secara manual). Read-only kecuali
// hapus akun (mis. spam/duplikat); admin tidak pernah membuat/mengedit akun ini.
export default function StorefrontCustomersTab({ creds }: { creds: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [customers, setCustomers] = useState<StorefrontCustomer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [view, setView] = useViewMode('storefront-customers');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [method, setMethod] = useState<MethodFilter>('all');
  const inChrome = useContext(ListChromeContext) !== null;
  const finder = useFinderList(view);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    fetch('/api/storefront-customers', { headers: { 'x-admin-auth': creds } })
      .then(r => r.json())
      .then(d => setCustomers(d.customers ?? []))
      .catch(() => toast.error('Gagal memuat akun storefront.'))
      .finally(() => setLoading(false));
  }, [creds, toast]);

  useEffect(() => { load(); }, [load]);

  const handleDelete = async (c: StorefrontCustomer) => {
    if (!await confirm({ message: `Hapus akun "${c.name || c.phone}"? Pemilik akun tidak akan bisa login lagi.`, danger: true })) return;
    try {
      const res = await fetch(`/api/storefront-customers/${c.id}`, { method: 'DELETE', headers: { 'x-admin-auth': creds } });
      const d = await res.json();
      if (!res.ok) { toast.error(d.error ?? 'Gagal menghapus akun.'); return; }
      toast.success('Akun berhasil dihapus.');
      load();
    } catch {
      toast.error('Gagal menghapus akun.');
    }
  };

  const isGoogle = (c: StorefrontCustomer) => c.authProvider === 'google';
  const filtered = customers
    .filter(c => method === 'all' || (method === 'google' ? isGoogle(c) : !isGoogle(c)))
    .filter(c =>
      !search
      || c.name?.toLowerCase().includes(search.toLowerCase())
      || c.phone?.includes(search)
      || c.email?.toLowerCase().includes(search.toLowerCase())
    );
  // Aksi massal hanya untuk akun yang terlihat (seleksi ∩ terfilter): akun tersembunyi tidak boleh ikut terhapus.
  const selectedRows = filtered.filter(c => selected.has(c.id));
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const resetPage = () => setPage(1);

  const toggleSelect = (id: string) =>
    setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const togglePageAll = () => {
    const pageIds     = paginated.map(c => c.id);
    const allSelected = pageIds.every(id => selected.has(id));
    setSelected(s => {
      const n = new Set(s);
      if (allSelected) pageIds.forEach(id => n.delete(id));
      else             pageIds.forEach(id => n.add(id));
      return n;
    });
  };

  const bulkDelete = async () => {
    if (selectedRows.length === 0) return;
    if (!await confirm({ message: `Hapus ${selectedRows.length} akun yang dipilih? Pemilik akun tidak akan bisa login lagi.`, danger: true })) return;
    setBulkDeleting(true);
    const count = selectedRows.length;
    const results = await Promise.all(selectedRows.map(c => c.id).map(id =>
      fetch(`/api/storefront-customers/${id}`, { method: 'DELETE', headers: { 'x-admin-auth': creds } })
    ));
    const failed = results.filter(r => !r.ok).length;
    setSelected(new Set());
    setBulkDeleting(false);
    load();
    if (failed === 0) toast.success(`${count} akun berhasil dihapus.`);
    else toast.error(`${count - failed} akun terhapus, ${failed} gagal.`);
  };

  // Isi menu di sidebar jendela: Metode daftar (Semua / Google / HP + Password). Jumlah dari data yang sudah dimuat.
  const initialLoading = loading && customers.length === 0;
  const googleCount = customers.filter(isGoogle).length;
  const sectionGroups: SectionGroup[] = [{ id: 'method', label: 'Metode daftar', items: (['all', 'google', 'phone'] as const).map(m => ({
    id: m, label: m === 'all' ? 'Semua akun' : METHOD_LABEL[m], Icon: m === 'all' ? LayoutGrid : m === 'google' ? Globe : Smartphone,
    count: initialLoading ? undefined : m === 'all' ? customers.length : m === 'google' ? googleCount : customers.length - googleCount,
  })) }];
  const pickSection = (id: string) => { setMethod(id as MethodFilter); setSelected(new Set()); resetPage(); };
  const sections = useWindowSections({
    label: 'Filter Akun Storefront', groups: sectionGroups, activeId: inChrome ? method : null, onSelect: pickSection,
    title: method === 'all' ? undefined : METHOD_LABEL[method],
    statusText: initialLoading ? undefined : `${filtered.length} dari ${customers.length} akun${selectedRows.length > 0 ? ` · ${selectedRows.length} dipilih` : ''}`,
  });

  const selectAllBar = (
    <div className="flex items-center gap-3 px-4 py-2.5 card" style={{ borderColor: 'var(--border-2)', background: 'var(--surface-2)' }}>
      <Checkbox
        label={finder ? 'Pilih semua di halaman ini' : undefined}
        checked={paginated.every(c => selected.has(c.id))}
        indeterminate={paginated.some(c => selected.has(c.id)) && !paginated.every(c => selected.has(c.id))}
        onChange={togglePageAll}
      />
      <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
        {selectedRows.length > 0 ? `${selectedRows.length} dipilih` : `${paginated.length} akun di halaman ini`}
      </span>
    </div>
  );

  // Kolom daftar Finder/Explorer. Akun (avatar + nama + HP/email) dan aksi hapus tidak pernah disembunyikan; no, metode, dan tanggal
  // daftar hilang bertahap di jendela sempit (min total di 560px: 24 + 170 + 40 + 2 celah + padding).
  const customerColumns: FinderColumn<StorefrontCustomer>[] = [
    { key: 'sel', srLabel: 'Pilih', width: '24px', cell: c => (
      <Checkbox label={`Pilih akun ${c.name || c.phone || '(tanpa nama)'}`} checked={selected.has(c.id)} onChange={() => toggleSelect(c.id)} />
    ) },
    { key: 'no', header: 'No', width: '32px', hideBelow: 'lg', cell: (_c, i) => (
      <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>{(safePage - 1) * (Number.isFinite(pageSize) ? pageSize : 0) + i + 1}</span>
    ) },
    { key: 'account', header: 'Akun', width: 'minmax(170px, 1fr)', cell: c => (
      <span className="flex items-center gap-2 min-w-0">
        <span className="w-6 h-6 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: 'var(--surface-2)', color: 'var(--accent)' }}>
          {isGoogle(c) ? <Globe size={13} /> : <Smartphone size={13} />}
        </span>
        <span className="block min-w-0">
          <span className="block font-semibold truncate" title={c.name || undefined}>{c.name || '(tanpa nama)'}</span>
          <span className="block text-[11px] truncate" title={[c.phone, c.email].filter(Boolean).join(' · ') || undefined} style={{ color: 'var(--text-secondary)' }}>{c.phone}{c.email ? ` · ${c.email}` : ''}</span>
        </span>
      </span>
    ) },
    { key: 'method', header: 'Metode', width: '110px', hideBelow: 'lg', cell: c => <span className="truncate">{isGoogle(c) ? 'Google' : 'HP + Password'}</span> },
    { key: 'joined', header: 'Daftar', width: '92px', hideBelow: 'lg', cell: c => <span className="whitespace-nowrap">{formatDate(c)}</span> },
    { key: 'actions', srLabel: 'Aksi', width: '40px', cell: c => (
      <div className="flex items-center justify-end">
        <Tooltip label="Hapus akun">
          <button aria-label={`Hapus akun ${c.name || c.phone || '(tanpa nama)'}`} onClick={() => handleDelete(c)} className="btn-ghost p-1.5" style={{ color: 'var(--danger)' }}>
            <Trash2 size={13} />
          </button>
        </Tooltip>
      </div>
    ) },
  ];

  // Muatan awal: loader saja — pencarian/filter/tombol baru tampil setelah datanya ada.
  if (loading && customers.length === 0) return <PageLoader />;

  return (
    <div className="flex flex-col h-full">
      <TopbarPortal>
        <Tooltip label="Muat ulang">
          <button onClick={load} className="btn-ghost p-2" aria-label="Muat ulang"><RefreshCw size={15} /></button>
        </Tooltip>
      </TopbarPortal>

      <div className="flex-1 overflow-y-auto thin-scrollbar">
        <div className="p-4 lg:p-6 animate-fade-up space-y-4">
          <div>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Akun yang customer buat sendiri di website untuk checkout — {customers.length} akun terdaftar.
            </p>
          </div>

          <div className="flex flex-row items-center gap-2 sm:gap-3">
            <div className="relative flex-1 min-w-0">
              <Search size={14} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
              <input
                value={search}
                onChange={e => { setSearch(e.target.value); setSelected(new Set()); resetPage(); }}
                className="input text-sm w-full"
                style={{ paddingLeft: 38, height: 34 }}
                placeholder="Cari nama, nomor HP, atau email…"
              />
            </div>
            <ViewToggle mode={view} onChange={setView} height={34} />
          </div>

          <SectionFilterControls inChrome={inChrome} inSidebar={sections.inSidebar} groups={sectionGroups} activeId={method} onSelect={pickSection}
            selectLabel="Filter metode daftar" activeLabel={METHOD_LABEL[method]} />

          {loading ? (
            <PageLoader label="Memuat akun" />
          ) : paginated.length === 0 ? (
            customers.length === 0 ? (
              <EmptyAddCard label="Belum ada akun terdaftar" hint="Akun pelanggan website akan muncul setelah mereka mendaftar." />
            ) : (
              <div className="card py-12 text-center">
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Tidak ada akun yang cocok.</p>
              </div>
            )
          ) : finder ? (
            <div className="space-y-2">
              {selectAllBar}
              <FinderList label="Daftar akun storefront" style={finder} rows={paginated} rowKey={c => c.id} columns={customerColumns}
                rowState={c => ({ selected: selected.has(c.id) })} />
            </div>
          ) : view === 'table' ? (
            <div className="space-y-2">
              {selectAllBar}
              <div className="card overflow-hidden divide-y divide-[var(--border-2)]" style={{ borderColor: 'var(--border-2)' }}>
                {paginated.map((c, idx) => {
                  const isSelected = selected.has(c.id);
                  const rowNum = (safePage - 1) * (Number.isFinite(pageSize) ? pageSize : 0) + idx + 1;
                  return (
                    <div key={c.id} className="flex items-center gap-3 px-4 py-3" style={{ background: isSelected ? 'rgba(212,105,30,0.05)' : undefined }}>
                      <Checkbox checked={isSelected} onChange={() => toggleSelect(c.id)} />
                      <span className="text-[11px] font-bold tabular-nums flex-shrink-0 w-5 text-center" style={{ color: 'var(--text-muted)' }}>
                        {rowNum}
                      </span>
                      <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: 'var(--surface-2)', color: 'var(--accent)' }}>
                        {c.authProvider === 'google' ? <Globe size={16} /> : <Smartphone size={16} />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold truncate" style={{ color: 'var(--text-primary)' }}>{c.name || '(tanpa nama)'}</p>
                        <p className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>{c.phone}{c.email ? ` · ${c.email}` : ''}</p>
                      </div>
                      <span className="text-[11px] hidden sm:block flex-shrink-0" style={{ color: 'var(--text-muted)' }}>
                        {c.authProvider === 'google' ? 'Google' : 'HP + Password'} · {formatDate(c)}
                      </span>
                      <Tooltip label="Hapus akun">
                        <button aria-label="Hapus akun" onClick={() => handleDelete(c)} className="btn-ghost p-2" style={{ color: 'var(--danger)' }}>
                          <Trash2 size={14} />
                        </button>
                      </Tooltip>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {paginated.map(c => (
                <div key={c.id} className="card p-4 flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: 'var(--surface-2)', color: 'var(--accent)' }}>
                      {c.authProvider === 'google' ? <Globe size={16} /> : <Smartphone size={16} />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold truncate" style={{ color: 'var(--text-primary)' }}>{c.name || '(tanpa nama)'}</p>
                      <p className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>{c.phone}{c.email ? ` · ${c.email}` : ''}</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2" style={{ borderTop: '1px solid var(--border-2)' }}>
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {c.authProvider === 'google' ? 'Google' : 'HP + Password'} · {formatDate(c)}
                    </span>
                    <button aria-label="Hapus pelanggan" onClick={() => handleDelete(c)} className="btn-ghost p-1.5" style={{ color: 'var(--danger)' }}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {filtered.length > 0 && (
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-3 flex-wrap">
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {filtered.length} akun · halaman {safePage} dari {totalPages}
                </p>
                <PageSizeSelect value={pageSize} onChange={n => { setPageSize(n); resetPage(); }} />
              </div>
            </div>
          )}
        </div>
      </div>

      {selectedRows.length > 0 && (
        <div className="fixed bottom-20 lg:bottom-6 z-40 bulk-action-bar">
          <div className="flex items-center gap-2 sm:gap-3 px-4 sm:px-5 py-3 rounded-2xl shadow-xl overflow-x-auto no-scrollbar animate-fade-up"
            style={{ background: 'var(--text-primary)', color: '#fff', boxShadow: '0 8px 32px rgba(0,0,0,0.22)' }}>
            <span className="text-sm font-bold flex-shrink-0 whitespace-nowrap">{selectedRows.length} dipilih</span>
            <div className="w-px h-4 rounded-full flex-shrink-0" style={{ background: 'rgba(255,255,255,0.2)' }} />
            <button onClick={bulkDelete} disabled={bulkDeleting}
              className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-xl transition-colors flex-shrink-0 whitespace-nowrap"
              style={{ background: 'var(--danger)', color: '#fff' }}>
              {bulkDeleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
              Hapus
            </button>
            <button onClick={() => setSelected(new Set())}
              className="text-xs font-medium opacity-60 hover:opacity-100 transition-opacity flex-shrink-0 whitespace-nowrap px-1">
              Batal
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
