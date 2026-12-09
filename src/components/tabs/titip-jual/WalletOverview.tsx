'use client';

import { useState, useEffect, useContext } from 'react';
import { Wallet, BookOpen, Plus, ArrowLeft, HandCoins, Store, Tag, ListFilter } from 'lucide-react';
import { useWindowSections, WindowSectionsContext, type SectionGroup } from '@/lib/WindowSectionsContext';
import { periodSectionGroups } from '@/components/tabs/periodSections';
import SectionFilterControls from '@/components/tabs/SectionFilterControls';
import { WALLET_CATEGORIES, WALLET_CATEGORY_LABEL, WALLET_KIND_LABEL } from '@/lib/stall-wallet';
import Tooltip from '@/components/Tooltip';
import type { PeriodKey } from '@/lib/period';
import DataList, { FinderMain, type ExportCol } from './DataList';
import JournalSection, { EntryModal, useJournalFilters } from './JournalSection';
import { API, Badge, HEADER_BTN_H, rupiah, type SectionProps, type Stall } from './shared';

const JOURNAL_ALL = '*';
/** State tampilan Dompet Lapak. Dimiliki TitipJualTab (bukan WalletOverview) supaya sidebar jendela terdaftar sejak tab dimount, sebelum data siap. */
export function useJournalState(initialStallId: string) {
  // '' = ringkasan dompet; id lapak = jurnal lapak itu; JOURNAL_ALL = jurnal semua lapak (hanya dari sidebar jendela; Klasik memakai filter Lapak di jurnal).
  const [selected, setSelected] = useState(initialStallId);
  const jf = useJournalFilters(initialStallId);
  return { selected, setSelected, jf };
}
export type JournalState = ReturnType<typeof useJournalState>;

// Model sidebar jendela. Grup Dompet (navigasi: ringkasan, jurnal semua lapak, jurnal per lapak) selalu ada; di jurnal ditambah filter Jenis, Kategori,
// Periode yang memakai state jurnal (jf) yang sama dengan toolbar. Lapak aktif = jf.stallFilter, jadi tetap sinkron dengan filter Lapak di toolbar
// bila sidebar muncul/hilang saat jendela diubah ukuran. Jenis dan Kategori bisa digabung; klik item aktif melepasnya.
// Murni perhitungan (tanpa pendaftaran). `stalls` undefined = data belum siap: daftar lapak kosong, tanpa hitungan, dan lapak terpilih dianggap valid.
function useJournalSidebarModel({ selected, setSelected, jf }: JournalState, stalls: Stall[] | undefined) {
  const inJournal = !!selected && (selected === JOURNAL_ALL || !stalls || stalls.some(s => s.id === selected));
  const list = stalls ?? [];
  const groups: SectionGroup[] = [
    { id: 'dompet', label: 'Dompet', items: [
      { id: 'overview', label: 'Semua dompet', Icon: Wallet, count: stalls?.length },
      ...(list.length === 0 ? [] : [{ id: 'stall:*', label: 'Jurnal semua lapak', Icon: BookOpen }]),
      ...list.map(s => ({ id: `stall:${s.id}`, label: s.name, Icon: Store })),
    ] },
    ...(!inJournal ? [] : [
      { id: 'jenis', label: 'Jenis', items: Object.entries(WALLET_KIND_LABEL).map(([value, label]) => ({ id: `kind:${value}`, label, Icon: ListFilter })) },
      { id: 'kategori', label: 'Kategori', items: WALLET_CATEGORIES.map(c => ({ id: `cat:${c.value}`, label: c.label, Icon: Tag })) },
      ...periodSectionGroups().map(g => ({ ...g, items: g.items.map(i => ({ ...i, id: `period:${i.id}` })) })),
    ]),
  ];
  const activeIds = !inJournal ? ['overview'] : [`stall:${jf.stallFilter || '*'}`, `period:${jf.period}`, ...(jf.kindFilter ? [`kind:${jf.kindFilter}`] : []), ...(jf.categoryFilter ? [`cat:${jf.categoryFilter}`] : [])];
  const filterLabel = [jf.kindFilter && (WALLET_KIND_LABEL[jf.kindFilter] ?? jf.kindFilter), jf.categoryFilter && (WALLET_CATEGORY_LABEL[jf.categoryFilter] ?? jf.categoryFilter)].filter(Boolean).join(' · ');
  const openJournal = (stallId: string) => {   // stallId '' = semua lapak
    if (!inJournal) jf.reset(stallId); else jf.setStallFilter(stallId);
    setSelected(stallId || JOURNAL_ALL);
  };
  const pickSection = (id: string) => {
    if (id === 'overview') setSelected('');
    else if (id.startsWith('stall:')) openJournal(id.slice(6) === '*' ? '' : id.slice(6));
    else if (id.startsWith('kind:')) jf.setKindFilter(k => k === id.slice(5) ? '' : id.slice(5));
    else if (id.startsWith('cat:')) jf.setCategoryFilter(c => c === id.slice(4) ? '' : id.slice(4));
    else if (id.startsWith('period:')) jf.setPeriod(id.slice(7) as PeriodKey);
    else { jf.setKindFilter(''); jf.setCategoryFilter(''); }   // 'all' (chip Hapus filter): lapak dan periode tetap
  };
  return { groups, activeIds, filterLabel, pickSection, inJournal, title: inJournal ? (list.find(s => s.id === jf.stallFilter)?.name ?? 'Semua lapak') : undefined };
}

/** Satu-satunya pemilik pendaftaran sidebar Dompet Lapak. Dipasang TitipJualTab (mode 'journal') sejak data masih dimuat; tidak merender apa pun. */
export function JournalSidebarRegistrar({ state, stalls }: { state: JournalState; stalls: Stall[] | undefined }) {
  const m = useJournalSidebarModel(state, stalls);
  useWindowSections({ label: 'Filter Dompet Lapak', groups: m.groups, activeId: m.activeIds[0], activeIds: m.activeIds, onSelect: m.pickSection, title: m.title });
  return null;
}

// Dompet Lapak: satu dompet per lapak, TERPISAH dari dompet toko. Tampilan ringkasan seperti halaman Dompet
// (total saldo + kartu per lapak); membuka sebuah lapak menampilkan jurnal kas (riwayat + saldo berjalan).
export default function WalletOverview(props: SectionProps & { state: JournalState }) {
  const { creds, data, reload, can, state } = props;
  const { selected, setSelected, jf } = state;
  const [adding, setAdding] = useState<string | null>(null);
  const [owed, setOwed] = useState<number | null>(null);

  // Hutang ke penitip: penjualan yang belum direkap + rekap yang belum dibayar.
  useEffect(() => {
    let alive = true;
    fetch(`${API}/api/consign/settlements`, { headers: { 'x-admin-auth': creds } })
      .then(r => r.ok ? r.json() as Promise<{ settlements: { status: string; totalAmount: number }[]; payables: { amount: number }[] }> : null)
      .then(d => {
        if (!alive || !d) return;
        setOwed(d.payables.reduce((a, p) => a + p.amount, 0) + d.settlements.filter(s => s.status === 'unpaid').reduce((a, s) => a + s.totalAmount, 0));
      });
    return () => { alive = false; };
  }, [creds, data.stalls]);

  const total = data.stalls.filter(s => s.isActive).reduce((a, s) => a + s.balance, 0);
  const current = data.stalls.find(s => s.id === selected);

  const { groups: sectionGroups, filterLabel, pickSection, inJournal } = useJournalSidebarModel(state, data.stalls);
  const inSidebar = !!useContext(WindowSectionsContext)?.sidebarVisible;

  if (inJournal) {
    // Dengan sidebar, lapak yang ditampilkan mengikuti filter jurnal (diganti dari sidebar); tanpa sidebar tetap lapak yang dibuka dari ringkasan.
    const shown = inSidebar ? data.stalls.find(s => s.id === jf.stallFilter) : current;
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <button onClick={() => setSelected('')} className="btn-ghost text-xs" style={{ height: HEADER_BTN_H }}>
            <ArrowLeft size={13} /> Semua Dompet
          </button>
          <div className="min-w-0">
            <p className="text-sm font-bold truncate" style={{ color: 'var(--text-primary)' }}>{shown?.name ?? 'Semua lapak'}</p>
            <p className="text-xs tabular" style={{ color: 'var(--text-muted)' }}>{shown ? `Saldo dompet ${rupiah(shown.balance)}` : `Saldo semua lapak aktif ${rupiah(total)}`}</p>
          </div>
        </div>
        <SectionFilterControls inChrome={inSidebar} inSidebar groups={sectionGroups} activeId={filterLabel ? 'f' : 'all'} onSelect={pickSection}
          selectLabel="Filter jurnal" activeLabel={filterLabel} />
        <JournalSection {...props} filters={jf} inSidebar={inSidebar} />
      </div>
    );
  }

  const cols: ExportCol<Stall>[] = [
    { header: 'Lapak', width: '40%', bold: true, value: s => s.name },
    { header: 'Kode', width: '20%', value: s => s.code },
    { header: 'Status', width: '15%', value: s => s.isActive ? 'Aktif' : 'Nonaktif' },
    { header: 'Saldo Dompet', width: '25%', align: 'right', value: s => rupiah(s.balance) },
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="card p-4 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: 'var(--success-bg)', color: 'var(--success)' }}><Wallet size={16} /></div>
          <div>
            <p className="text-lg font-extrabold tabular leading-none" style={{ color: 'var(--success)' }}>{rupiah(total)}</p>
            <p className="text-[11px] font-medium mt-1" style={{ color: 'var(--text-muted)' }}>Total Saldo Dompet Lapak Aktif</p>
          </div>
        </div>
        <div className="card p-4 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: 'var(--accent-bg)', color: 'var(--accent)' }}><HandCoins size={16} /></div>
          <div>
            <p className="text-lg font-extrabold tabular leading-none" style={{ color: 'var(--accent)' }}>{owed === null ? '…' : rupiah(owed)}</p>
            <p className="text-[11px] font-medium mt-1" style={{ color: 'var(--text-muted)' }}>Hak Penitip yang Belum Dibayar</p>
          </div>
        </div>
      </div>

      <DataList<Stall>
        creds={creds} items={data.stalls} totalCount={data.stalls.length} getId={s => s.id} noun="dompet"
        searchText={s => `${s.name} ${s.code}`} searchPlaceholder="Cari nama lapak…" viewKey="stall-wallets"
        avatar={s => s.name.slice(0, 2).toUpperCase()} avatarImage={s => s.logoUrl || undefined}
        emptyHint="Dompet dibuat otomatis untuk setiap lapak. Tambahkan lapak di Titip Jual → Lapak."
        renderBody={(s, view) => (
          <div className={view === 'card' ? 'flex flex-col items-center text-center gap-1' : undefined}>
            <div className="flex items-center gap-1.5 flex-wrap" style={view === 'card' ? { justifyContent: 'center' } : undefined}>
              <p className="text-sm font-bold truncate" style={{ color: 'var(--text-primary)' }}>{s.name}</p>
              <Badge>Dompet Lapak</Badge>
              {s.isStore && <Badge tone="accent">Toko</Badge>}
              {!s.isActive && <Badge tone="danger">Nonaktif</Badge>}
            </div>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{s.code}</p>
            <p className="text-base font-extrabold tabular mt-0.5" style={{ color: s.balance >= 0 ? 'var(--text-primary)' : 'var(--danger)' }}>{rupiah(s.balance)}</p>
          </div>
        )}
        actions={s => (
          <>
            <Tooltip label="Lihat jurnal kas">
              <button aria-label="Lihat jurnal kas" onClick={() => { jf.reset(s.id); setSelected(s.id); }} className="btn-ghost p-2" style={{ color: 'var(--accent)' }}><BookOpen size={13} /></button>
            </Tooltip>
            {can('edit') && (
              <Tooltip label="Catat kas (tambah/ambil)">
                <button aria-label="Catat kas (tambah/ambil)" onClick={() => setAdding(s.id)} className="btn-ghost p-2"><Plus size={13} /></button>
              </Tooltip>
            )}
          </>
        )}
        finder={{
          rowLabel: s => `dompet ${s.name}`, actionsWidth: '64px',
          columns: [
            { key: 'name', header: 'Dompet lapak', width: 'minmax(190px, 1fr)', cell: s => (
              <FinderMain title={s.name} badges={<><Badge>Dompet Lapak</Badge>{s.isStore && <Badge tone="accent">Toko</Badge>}{!s.isActive && <Badge tone="danger">Nonaktif</Badge>}</>} lines={[s.code]} />
            ) },
            { key: 'balance', header: 'Saldo', width: '130px', align: 'right', cell: s => (
              <span className="font-bold tabular" style={{ color: s.balance >= 0 ? 'var(--text-primary)' : 'var(--danger)' }}>{rupiah(s.balance)}</span>
            ) },
          ],
        }}
        exportCols={cols} exportTitle="SALDO DOMPET LAPAK" exportFile="dompet-lapak"
      />

      {adding && (
        <EntryModal creds={creds} data={data} initialStallId={adding} onClose={() => setAdding(null)}
          onDone={async () => { setAdding(null); await reload(); }} />
      )}
    </div>
  );
}
