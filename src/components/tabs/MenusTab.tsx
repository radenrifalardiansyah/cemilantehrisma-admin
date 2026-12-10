'use client';

import { useEffect, useRef, useState } from 'react';
import { useBumpData, useOnDataRevision } from '@/lib/data-sync';
import EmptyAddCard from '../EmptyAddCard';
import { Boxes, ListTree, Plus, Pencil, Trash2, X, Check, Loader2, ChevronUp, ChevronDown, EyeOff, CornerDownRight } from 'lucide-react';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/Confirm';
import Tooltip from '@/components/Tooltip';
import IconPicker from '@/components/IconPicker';
import SearchableSelect from '@/components/SearchableSelect';
import { resolveIcon } from '@/lib/icon-registry';
import { FEATURE_KEYS } from '@/lib/permissions';
import type { ModuleDoc, MenuDoc, Action } from '@/types/rbac';
import { useWindowSections, type SectionGroup } from '@/lib/WindowSectionsContext';
import PageLoader from '@/components/PageLoader';
import Field from '@/components/Field';
import Modal from '@/components/Modal';

interface EditState {
  id: string; moduleId: string; parentId: string; featureKey: string; label: string; icon: string; isActive: boolean;
  // Folder = menu murni pengelompokan, tidak terhubung ke screen apapun (featureKey ''/null
  // di server). Dipisah dari `!featureKey` supaya form tidak salah menyimpulkan "belum
  // sempat dipilih" sebagai "sengaja folder" saat auto-pick screen sedang berlangsung.
  isFolder: boolean;
}
const EMPTY: EditState = { id: '', moduleId: '', parentId: '', featureKey: '', label: '', icon: 'Package', isActive: true, isFolder: false };

interface MenusTabProps { creds: string; can: (action: Action) => boolean; onChanged?: () => void }

export default function MenusTab({ creds, can, onChanged }: MenusTabProps) {
  const toast   = useToast();
  const confirm = useConfirm();
  const headers = { 'x-admin-auth': creds };

  const [modules, setModules] = useState<ModuleDoc[]>([]);
  const [menus,   setMenus]   = useState<MenuDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [reordering, setReordering] = useState(false);

  const [editing,    setEditing]    = useState<EditState | null>(null);
  const [isNew,      setIsNew]      = useState(false);
  const [saving,     setSaving]     = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error,      setError]      = useState('');

  // Penjaga urutan bersama muat biasa, load(true), dan muat senyap: respons hanya diterapkan bila belum ada respons bernomor lebih baru yang diterapkan.
  const issueSeq = useRef(0);
  const appliedSeq = useRef(0);
  const reorderPending = useRef(false);   // urutan optimistik sedang menunggu server: hasil senyap dibuang agar tidak menimpanya
  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    const mySeq = ++issueSeq.current;
    const r = await fetch('/api/menus?scope=manage', { headers });
    if (r.ok) {
      const { modules, menus } = await r.json() as { modules: ModuleDoc[]; menus: MenuDoc[] };
      if (mySeq > appliedSeq.current) {
        appliedSeq.current = mySeq;
        setModules(modules.sort((a, b) => a.order - b.order));
        setMenus(menus);
      }
    }
    if (!silent) setLoading(false);
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Mode jendela: Modul (jendela lain) mengubah struktur -> muat ulang senyap (tanpa spinner; form/pilihan terbuka tetap; data lama bertahan bila gagal;
  // hanya respons terbaru yang dipakai). Bump dari tab ini sendiri dilewati. Klasik: revisi tetap 0, tidak ada fetch.
  const bumpData = useBumpData();
  useOnDataRevision('menus', () => {
    const mySeq = ++issueSeq.current;
    fetch('/api/menus?scope=manage', { headers })
      .then(async r => {
        if (!r.ok) return;
        const d = await r.json() as { modules: ModuleDoc[]; menus: MenuDoc[] };
        if (mySeq > appliedSeq.current && !reorderPending.current) { appliedSeq.current = mySeq; setModules(d.modules.slice().sort((a, b) => a.order - b.order)); setMenus(d.menus); }
      })
      .catch(() => {});
  }, 'menus-tab');

  const topOf    = (moduleId: string) => menus.filter(m => m.moduleId === moduleId && !m.parentId).sort((a, b) => a.order - b.order);
  const childOf  = (parentId: string) => menus.filter(m => m.parentId === parentId).sort((a, b) => a.order - b.order);
  const featureLabel = (key: string | null) => key ? (FEATURE_KEYS.find(f => f.key === key)?.label ?? key) : null;

  // All ids nested under `id`, at any depth — used to keep a menu from being made its own descendant's child.
  // `result` doubles as the visited-set: a genuine cycle in stale/manually-edited data (parentId
  // API now rejects creating new ones, but doesn't retroactively fix existing bad data) would
  // otherwise recurse forever between the cycle's members.
  const descendantIds = (id: string): Set<string> => {
    const result = new Set<string>();
    const walk = (parentId: string) => {
      menus.filter(m => m.parentId === parentId).forEach(m => {
        if (result.has(m.id)) return;
        result.add(m.id); walk(m.id);
      });
    };
    walk(id);
    return result;
  };

  // Full menu tree of a module, flattened depth-first, for the parent-picker dropdown.
  const treeOf = (moduleId: string, excludeId?: string): { m: MenuDoc; depth: number }[] => {
    const excluded = excludeId ? new Set([excludeId, ...descendantIds(excludeId)]) : new Set<string>();
    const result: { m: MenuDoc; depth: number }[] = [];
    const walk = (parentId: string | null, depth: number) => {
      menus
        .filter(m => m.moduleId === moduleId && (m.parentId ?? null) === parentId && !excluded.has(m.id))
        .sort((a, b) => a.order - b.order)
        .forEach(m => { result.push({ m, depth }); walk(m.id, depth + 1); });
    };
    walk(null, 0);
    return result;
  };

  const openNew = (moduleId: string, parentId: string | null) => {
    const usedActive = new Set(menus.filter(m => m.isActive).map(m => m.featureKey));
    const firstFree = FEATURE_KEYS.find(f => !usedActive.has(f.key));
    // Screen dipilih otomatis (bukan lewat dropdown) supaya alur tambah menu tidak
    // mengharuskan admin paham konsep "screen" — tiap screen cuma boleh dipakai satu
    // menu aktif. Kalau semuanya sudah kepakai, menu baru otomatis dijadikan folder
    // (murni pengelompokan sub-menu) alih-alih menolak membuka form sama sekali —
    // folder tidak butuh screen jadi kehabisan screen bukan penghalang untuknya.
    setEditing({
      ...EMPTY, moduleId, parentId: parentId ?? '',
      featureKey: firstFree?.key ?? '', label: firstFree?.label ?? '', isFolder: !firstFree,
    });
    setIsNew(true); setError('');
  };
  const openEdit = (m: MenuDoc) => {
    setEditing({ id: m.id, moduleId: m.moduleId, parentId: m.parentId ?? '', featureKey: m.featureKey ?? '', label: m.label, icon: m.icon, isActive: m.isActive, isFolder: !m.featureKey });
    setIsNew(false); setError('');
  };
  const closeEdit = () => { setEditing(null); setIsNew(false); setError(''); };

  const save = async () => {
    if (!editing) return;
    if (!editing.moduleId || !editing.label.trim()) { setError('Modul dan label wajib diisi.'); return; }
    if (!editing.isFolder && !editing.featureKey) { setError('Screen wajib dipilih (atau centang "Menu folder" kalau menu ini cuma untuk mengelompokkan).'); return; }
    setSaving(true); setError('');

    const body = {
      moduleId: editing.moduleId, parentId: editing.parentId || null,
      featureKey: editing.isFolder ? null : editing.featureKey, label: editing.label, icon: editing.icon, isActive: editing.isActive,
    };
    const r = isNew
      ? await fetch('/api/menus', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      : await fetch(`/api/menus/${editing.id}`, { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

    if (r.ok) {
      bumpData('menus', 'menus-tab');
      await load(true);
      onChanged?.();
      closeEdit();
      toast.success(isNew ? 'Menu berhasil ditambahkan.' : 'Menu berhasil diperbarui.');
    } else {
      const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
      setError(d.error ?? 'Gagal menyimpan menu.');
      // Screen menu baru dipilih otomatis dari state lokal (lihat openNew) — kalau gagal karena
      // sesi lain barusan memakai screen yang sama (409), refresh diam-diam supaya percobaan
      // berikutnya (tutup lalu buka lagi "Tambah Menu") memilih screen yang benar-benar masih
      // kosong, bukan mengulang screen yang sama dan gagal terus.
      if (isNew) await load(true);
    }
    setSaving(false);
  };

  const del = async (m: MenuDoc) => {
    if (!await confirm({ message: `Hapus menu "${m.label}"? Tindakan ini tidak bisa dibatalkan.`, danger: true })) return;
    setDeletingId(m.id);
    const r = await fetch(`/api/menus/${m.id}`, { method: 'DELETE', headers });
    if (r.ok) {
      bumpData('menus', 'menus-tab');
      await load(true);
      onChanged?.();
      toast.success(`Menu "${m.label}" berhasil dihapus.`);
    } else {
      const d = await r.json().catch(() => ({ error: undefined })) as { error?: string };
      toast.error(d.error ?? 'Gagal menghapus menu.');
    }
    setDeletingId(null);
  };

  const move = async (siblings: MenuDoc[], idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= siblings.length) return;
    const next = siblings.slice();
    [next[idx], next[target]] = [next[target], next[idx]];
    const reordered = next.map((m, i) => ({ ...m, order: i }));
    setMenus(prev => prev.map(m => reordered.find(n => n.id === m.id) ?? m));
    setReordering(true);
    reorderPending.current = true;
    try {
      const rr = await fetch('/api/menus/reorder', {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ orders: next.map((m, i) => ({ id: m.id, order: i })) }),
      });
      if (rr.ok) bumpData('menus', 'menus-tab');
      await load(true);
    } finally { reorderPending.current = false; }
    onChanged?.();
    setReordering(false);
  };

  const availableFeatureKeys = editing
    ? FEATURE_KEYS.filter(f => f.key === editing.featureKey || !menus.some(m => m.isActive && m.id !== editing.id && m.featureKey === f.key))
    : FEATURE_KEYS;

  const renderRow = (m: MenuDoc, siblings: MenuDoc[], idx: number, depth: number, numberLabel: string) => {
    const Icon = resolveIcon(m.icon);
    const isDeleting = deletingId === m.id;
    return (
      <div key={m.id} style={{ borderTop: '1px solid var(--border-2)', opacity: m.isActive ? 1 : 0.55 }}>
        <div className="flex items-center gap-3 px-4 py-3" style={{ paddingLeft: depth > 0 ? 16 + depth * 28 : 16 }}>
          {depth > 0 && <CornerDownRight size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />}
          <span
            className="flex-shrink-0 text-center text-[10px] font-bold tabular-nums"
            style={{ minWidth: depth > 0 ? 30 : 18, color: 'var(--text-muted)' }}
          >
            {numberLabel}
          </span>
          <div className="flex flex-col flex-shrink-0">
            <button aria-label="Naikkan urutan" onClick={() => move(siblings, idx, -1)} disabled={idx === 0 || reordering} className="btn-ghost p-0.5 disabled:opacity-20"><ChevronUp size={12} /></button>
            <button aria-label="Turunkan urutan" onClick={() => move(siblings, idx, 1)} disabled={idx === siblings.length - 1 || reordering} className="btn-ghost p-0.5 disabled:opacity-20"><ChevronDown size={12} /></button>
          </div>
          <div className="w-9 h-9 rounded-lg flex-shrink-0 flex items-center justify-center" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
            <Icon size={15} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold truncate flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
              {m.label}
              {!m.isActive && <span className="badge badge-gray flex items-center gap-1"><EyeOff size={10} /> Nonaktif</span>}
            </p>
            <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
              {m.featureKey ? `Screen: ${featureLabel(m.featureKey)}` : 'Folder — hanya mengelompokkan sub-menu'}
            </p>
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            {can('edit') && (
              <Tooltip label="Edit">
                <button aria-label="Edit" onClick={() => openEdit(m)} className="btn-ghost p-2" style={{ color: 'var(--accent)' }}><Pencil size={13} /></button>
              </Tooltip>
            )}
            {can('delete') && (
              <Tooltip label="Hapus">
                <button onClick={() => del(m)} disabled={isDeleting} className="btn-ghost p-2 disabled:opacity-30" style={{ color: 'var(--danger)' }}>
                  {isDeleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                </button>
              </Tooltip>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderNode = (m: MenuDoc, siblings: MenuDoc[], idx: number, depth: number, numberLabel: string) => {
    const kids = childOf(m.id);
    return (
      <div key={m.id}>
        {renderRow(m, siblings, idx, depth, numberLabel)}
        {kids.map((c, ci) => renderNode(c, kids, ci, depth + 1, `${numberLabel}.${ci + 1}`))}
      </div>
    );
  };

  // Isi menu di sidebar jendela: satu item per Modul (jumlah menu), klik = lompat ke kartu modulnya. Murni navigasi; dipanggil tanpa syarat sebelum return awal.
  const rootRef = useRef<HTMLDivElement>(null);
  const [activeMod, setActiveMod] = useState('');
  const sectionGroups: SectionGroup[] = [{ id: 'modul', label: 'Modul', items: modules.map(mod => ({ id: mod.id, label: mod.name, Icon: Boxes, count: menus.filter(m => m.moduleId === mod.id).length })) }];
  const jumpTo = (id: string) => {
    setActiveMod(id);
    const el = rootRef.current?.querySelector<HTMLElement>(`[data-menu-mod="${id}"]`);
    if (!el) return;
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };
  useWindowSections({ label: 'Modul Struktur Menu', groups: sectionGroups, activeId: activeMod || modules[0]?.id || '', onSelect: jumpTo });

  if (loading) return <PageLoader />;

  return (
    <div ref={rootRef} className="p-4 lg:p-6 space-y-5">
      <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
        Struktur menu sidebar — label, ikon, urutan, dan pengelompokan sepenuhnya dapat diatur. Setiap menu mengarah ke satu screen aplikasi yang sudah ada.
      </p>

      {modules.map(mod => {
        const tops = topOf(mod.id);
        return (
          <div key={mod.id} data-menu-mod={mod.id} className="card overflow-hidden" style={{ borderColor: 'var(--border-2)', opacity: mod.isActive ? 1 : 0.6, scrollMarginTop: 8 }}>
            <div className="px-4 py-3 flex items-center justify-between gap-2" style={{ borderBottom: '1px solid var(--border-2)', background: 'var(--surface-2)' }}>
              <p className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>{mod.name}</p>
              {can('create') && (
                <button onClick={() => openNew(mod.id, null)} className="btn-ghost text-xs" style={{ height: 28 }}>
                  <Plus size={12} /> Tambah Menu
                </button>
              )}
            </div>
            {tops.length === 0 ? (
              <div className="p-4">
                <EmptyAddCard label={can('create') ? 'Tambah Menu' : 'Belum ada menu di modul ini'} onClick={can('create') ? () => openNew(mod.id, null) : undefined} minHeight={120} />
              </div>
            ) : tops.map((m, idx) => renderNode(m, tops, idx, 0, `${idx + 1}`))}
          </div>
        );
      })}

      {editing && (
        <Modal onClose={closeEdit} className="modal-sm">
          <div className="modal-accent" />
          <span className="modal-handle" />
          <div className="modal-header">
            <div className="modal-header-left">
              <div className="modal-icon"><ListTree size={17} /></div>
              <div>
                <p className="modal-title">{isNew ? 'Tambah Menu' : 'Edit Menu'}</p>
                <p className="modal-subtitle">{isNew ? 'Tambahkan item menu baru' : `Edit: ${editing.label}`}</p>
              </div>
            </div>
            <Tooltip label="Tutup"><button onClick={closeEdit} className="modal-close" aria-label="Tutup"><X size={14} /></button></Tooltip>
          </div>
          <div className="modal-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <Field label="Modul" required>
                <SearchableSelect
                  value={editing.moduleId}
                  onChange={moduleId => setEditing({ ...editing, moduleId, parentId: '' })}
                  options={modules.map(mod => ({ value: mod.id, label: mod.name }))}
                  searchPlaceholder="Cari modul…"
                />
              </Field>
              <Field label="Sub-menu dari (opsional)">
                <SearchableSelect
                  value={editing.parentId}
                  onChange={parentId => setEditing({ ...editing, parentId })}
                  options={[
                    { value: '', label: '— Menu utama —' },
                    ...treeOf(editing.moduleId, editing.id || undefined).map(({ m, depth }) => ({ value: m.id, label: m.label, depth })),
                  ]}
                  placeholder="— Menu utama —"
                  searchPlaceholder="Cari menu…"
                />
              </Field>
              <div className="flex items-center gap-3">
                <IconPicker value={editing.icon} onChange={icon => setEditing({ ...editing, icon })} />
                <Field label="Label" required className="flex-1">
                  <input value={editing.label} onChange={e => setEditing({ ...editing, label: e.target.value })}
                    className="input" placeholder="cth: Pengguna" autoFocus />
                </Field>
              </div>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editing.isFolder}
                  onChange={e => {
                    const checked = e.target.checked;
                    if (checked) {
                      setEditing({ ...editing, isFolder: true, featureKey: '' });
                      return;
                    }
                    const usedActive = new Set(menus.filter(m => m.isActive && m.id !== editing.id).map(m => m.featureKey));
                    const firstFree = FEATURE_KEYS.find(f => !usedActive.has(f.key));
                    setEditing({ ...editing, isFolder: false, featureKey: firstFree?.key ?? '', label: editing.label || (firstFree?.label ?? '') });
                  }}
                  className="w-4 h-4"
                />
                <span className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>Menu folder (cuma mengelompokkan sub-menu, tanpa halaman sendiri)</span>
              </label>
              {editing.isFolder ? (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Menu ini tidak akan bisa diklik — cuma menampilkan/menyembunyikan sub-menu di bawahnya.
                </p>
              ) : isNew ? (
                // Menu baru non-folder: screen dipilih otomatis (lihat openNew) — tidak ditampilkan
                // sebagai dropdown supaya admin tidak perlu paham konsep screen untuk sekadar
                // menambah menu. Tetap ditampilkan read-only supaya jelas menu ini terhubung ke fitur mana.
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Terhubung ke fitur: <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>{featureLabel(editing.featureKey)}</span> (dipilih otomatis).
                </p>
              ) : (
                <Field label="Screen" required>
                  <SearchableSelect
                    value={editing.featureKey}
                    onChange={key => {
                      const def = FEATURE_KEYS.find(f => f.key === key);
                      setEditing({ ...editing, featureKey: key, label: editing.label || (def?.label ?? '') });
                    }}
                    options={availableFeatureKeys.map(f => ({ value: f.key, label: f.label }))}
                    placeholder="— Pilih screen —"
                    searchPlaceholder="Cari screen…"
                  />
                  <p className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }}>Menentukan fitur & hak akses yang berlaku untuk menu ini.</p>
                </Field>
              )}
              {!isNew && (
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input type="checkbox" checked={editing.isActive} onChange={e => setEditing({ ...editing, isActive: e.target.checked })} className="w-4 h-4" />
                  <span className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>Tampilkan menu ini di sidebar</span>
                </label>
              )}
              {error && (
                <p style={{ fontSize: 12, fontWeight: 500, padding: '8px 12px', borderRadius: 10, background: 'var(--danger-bg)', color: 'var(--danger)' }}>
                  {error}
                </p>
              )}
            </div>
          </div>
          <div className="modal-footer">
            <button onClick={closeEdit} className="btn-ghost" style={{ flex: 1, justifyContent: 'center', padding: '10px 0' }}>Batal</button>
            <button onClick={save} disabled={saving}
              className="btn-primary" style={{ flex: 2, justifyContent: 'center', padding: '10px 0' }}>
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              {saving ? 'Menyimpan…' : 'Simpan Menu'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
