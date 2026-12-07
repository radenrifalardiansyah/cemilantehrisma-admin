'use client';

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { AppWindow, Apple, Check, LayoutPanelTop, LayoutGrid, Wand2, ImagePlus, Loader2, Maximize2, Minimize2, Palette, Rows2, Rows3, Rows4, X } from 'lucide-react';
import Modal from '@/components/Modal';
import ImageCropperModal from '@/components/ImageCropperModal';
import { compressToJpeg, IMAGE_ACCEPT, validateImageFile } from '@/lib/image-compress';
import {
  ACCENTS, ACCENT_META, DENSITIES, DENSITY_LABELS, TEXT_SIZES, TEXT_SIZE_LABELS, LIST_VIEWS, LIST_VIEW_LABELS, TOOLBAR_STYLES, TOOLBAR_STYLE_LABELS, WINDOW_SIZES, WINDOW_SIZE_LABELS, WALLPAPER_DIM_LABELS, WALLPAPER_IDS, WALLPAPER_LABELS,
  type Appearance, type WallpaperDim,
} from '@/lib/appearance';
import { wallpaperBackground } from '@/lib/wallpapers';
import { clearAllViewModes } from '@/lib/useViewMode';

export interface AppearanceDialogProps {
  /** Nilai yang sedang dipratinjau. */
  value: Appearance;
  /** Nilai yang tersimpan; Simpan nonaktif bila sama dengan `value`. */
  saved: Appearance;
  busy?: boolean;
  /** Pratinjau langsung; ditangani induk. */
  onChange: (patch: Partial<Appearance>) => void;
  onSave: () => void;
  onCancel: () => void;
  onReset: () => void;
  /** Unggah hasil crop+kompres (JPEG) lewat jalur aplikasi (folder 'wallpaper'); mengembalikan URL. Tanpa prop ini kotak "Foto sendiri" tidak tampil (kecuali sudah ada foto). `signal` dibatalkan saat dialog ditutup. */
  onUploadWallpaper?: (blob: Blob, signal?: AbortSignal) => Promise<string>;
}

const DIM_IDS = ['low', 'medium', 'high'] as const satisfies readonly WallpaperDim[];
const ERR_FORMAT = 'Format tidak didukung. Gunakan JPG, PNG, atau WebP.';
const ERR_SIZE = 'Foto terlalu besar (maksimal 15 MB).';

const WINDOW_SIZE_ICONS = { small: Minimize2, medium: AppWindow, full: Maximize2 } as const;
const TOOLBAR_STYLE_ICONS = { skin: Wand2, finder: Apple, explorer: LayoutPanelTop, klasik: AppWindow } as const;
const LIST_VIEW_ICONS = { auto: Wand2, table: Rows3, card: LayoutGrid } as const;
const DENSITY_ICONS = { compact: Rows4, standard: Rows3, relaxed: Rows2 } as const;
const TEXT_SIZE_PX = { small: 12, standard: 15, large: 19 } as const;

const sectionLabel: CSSProperties = {
  fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', color: 'var(--text-muted)', marginBottom: 10,
};

// Radiogroup dengan roving tabindex: hanya pilihan terpilih yang dapat di-Tab, panah memindah + memilih.
function RadioGroup<T extends string>({ label, ids, value, onPick, className, focusOnly, disabled, children }: {
  label: string; ids: readonly T[]; value: T; onPick: (id: T) => void; className: string;
  /** Panah yang mendarat di id ini hanya memfokus (tidak memilih); Enter/Spasi tetap lewat onClick. */
  focusOnly?: (id: T) => boolean;
  disabled?: boolean;
  children: (id: T, selected: boolean, props: {
    role: 'radio'; 'aria-checked': boolean; tabIndex: number; onClick: () => void; type: 'button';
  }) => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!dir || disabled) return;
    e.preventDefault();
    const from = (e.target as HTMLElement).closest('[role="radio"]');
    const at = from ? Array.from(ref.current?.querySelectorAll('[role="radio"]') ?? []).indexOf(from) : -1;
    const next = ids[((at >= 0 ? at : ids.indexOf(value)) + dir + ids.length) % ids.length];
    if (!focusOnly?.(next)) onPick(next);
    requestAnimationFrame(() => ref.current?.querySelectorAll<HTMLElement>('[role="radio"]')[ids.indexOf(next)]?.focus());
  };
  return (
    <div ref={ref} role="radiogroup" aria-label={label} className={className} onKeyDown={onKeyDown}>
      {ids.map(id => children(id, id === value, {
        type: 'button', role: 'radio', 'aria-checked': id === value, tabIndex: id === value ? 0 : -1, onClick: () => onPick(id),
      }))}
    </div>
  );
}

const optionBase: CSSProperties = {
  minHeight: 44, borderRadius: 12, cursor: 'pointer', transition: 'border-color .15s, background .15s, box-shadow .15s',
  color: 'var(--text-primary)', fontFamily: 'inherit',
};
const borderOf = (on: boolean) => `1.5px solid ${on ? 'var(--accent)' : 'var(--border)'}`;

export default function AppearanceDialog({ value, saved, busy, onChange, onSave, onCancel, onReset, onUploadWallpaper }: AppearanceDialogProps) {
  const norm = (a: Appearance) => ({ ...a, wallpaperUrl: a.wallpaperUrl ?? null, wallpaperDim: a.wallpaperDim ?? 'medium' });
  const nv = norm(value), ns = norm(saved);
  const unchanged = (Object.keys(nv) as (keyof typeof nv)[]).every(k => nv[k] === ns[k]);
  const accentSwatch = ACCENT_META[value.accent].swatch;

  // ── Foto sendiri ──
  const [lastUrl, setLastUrl] = useState(value.wallpaperUrl);          // foto terakhir (juga bila latar sempat diganti)
  const photoUrl = value.wallpaperUrl ?? lastUrl;
  const [pending, setPending] = useState<File | null>(null);            // berkas menunggu crop
  const [uploading, setUploading] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; abortRef.current?.abort(); };   // dialog ditutup: batalkan unggahan, abaikan hasilnya
  }, []);
  const wallpaperIds = WALLPAPER_IDS.filter(id => id !== 'custom' || onUploadWallpaper || photoUrl);

  const onFile = (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    const bad = validateImageFile(file);
    if (bad) { setPhotoError(bad === 'format' ? ERR_FORMAT : ERR_SIZE); return; }
    setPhotoError('');
    setPending(file);
  };
  const upload = async (cropped: File) => {
    if (!onUploadWallpaper) return;
    const ac = new AbortController();
    abortRef.current = ac;
    setUploading(true);
    setPhotoError('');
    try {
      const blob = await compressToJpeg(cropped);
      const url = await onUploadWallpaper(blob, ac.signal);
      if (!aliveRef.current || ac.signal.aborted) return;
      setLastUrl(url);
      onChange({ wallpaper: 'custom', wallpaperUrl: url });
    } catch (e) {
      if (!aliveRef.current || ac.signal.aborted) return;
      setPhotoError(e instanceof Error && e.message === 'too-large' ? 'Foto terlalu besar setelah dikompres. Coba foto lain.' : 'Gagal mengunggah foto. Coba lagi.');
    } finally {
      if (aliveRef.current) setUploading(false);
      if (abortRef.current === ac) abortRef.current = null;
    }
  };
  const pickWallpaper = (id: Appearance['wallpaper']) => {
    if (id !== 'custom') return onChange({ wallpaper: id });
    if (uploading) return;
    if (photoUrl) onChange({ wallpaper: 'custom', wallpaperUrl: photoUrl });
    else fileRef.current?.click();
  };
  const removePhoto = () => { setLastUrl(undefined); setPhotoError(''); onChange({ wallpaper: 'gradient', wallpaperUrl: undefined }); };
  const customOn = value.wallpaper === 'custom';

  // ── Tampilan daftar: "Terapkan ke semua menu" menghapus pilihan per menu (viewMode:*) ──
  const [resetNote, setResetNote] = useState('');
  const applyToAll = () => {
    const n = clearAllViewModes();
    setResetNote(n > 0 ? `Pilihan per menu dihapus (${n} menu). Semua menu kini mengikuti setelan ini.` : 'Tidak ada pilihan per menu; semua menu sudah mengikuti setelan ini.');
  };

  return (
    <>
    <Modal onClose={busy || uploading ? undefined : onCancel} className="modal-md dsk-ap-dialog">
      <div className="modal-accent" />
      <span className="modal-handle" />
      <div className="modal-header">
        <div className="modal-header-left">
          <div className="modal-icon"><Palette size={17} aria-hidden /></div>
          <div style={{ minWidth: 0 }}>
            <div className="modal-title">Tampilan</div>
            <div className="modal-subtitle">Berlaku untuk akun Anda di mode Desktop</div>
          </div>
        </div>
        <button type="button" onClick={onCancel} disabled={busy} className="modal-close" aria-label="Tutup"><X size={14} /></button>
      </div>

      <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
        <section>
          <div style={sectionLabel} id="dsk-ap-accent">WARNA DASAR</div>
          <RadioGroup label="Warna dasar" ids={ACCENTS} value={value.accent} onPick={accent => onChange({ accent })} className="grid grid-cols-2 min-[420px]:grid-cols-3 gap-2">
            {(id, on, p) => (
              <button key={id} {...p} style={{ ...optionBase, display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', border: borderOf(on), background: on ? 'var(--accent-bg)' : 'var(--surface)', fontSize: 13, fontWeight: on ? 700 : 500 }}>
                <span aria-hidden style={{ width: 22, height: 22, borderRadius: '50%', background: ACCENT_META[id].swatch, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', boxShadow: 'inset 0 0 0 1px rgba(0,0,0,.12)' }}>
                  {on && <Check size={13} strokeWidth={3} />}
                </span>
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ACCENT_META[id].label}</span>
              </button>
            )}
          </RadioGroup>
        </section>

        <section>
          <div style={sectionLabel}>LATAR DESKTOP</div>
          <RadioGroup label="Latar desktop" ids={wallpaperIds} value={value.wallpaper} onPick={pickWallpaper} focusOnly={id => id === 'custom' && !photoUrl}
            className="grid grid-cols-3 gap-x-2.5 gap-y-3">
            {(id, on, p) => {
              const tileShadow = on ? '0 0 0 2px var(--surface), 0 0 0 4px var(--accent)' : 'inset 0 0 0 1px var(--border)';
              const check = on && (
                <span aria-hidden style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,.28)' }}>
                  <span style={{ width: 24, height: 24, borderRadius: '50%', background: 'var(--accent)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Check size={14} strokeWidth={3} /></span>
                </span>
              );
              if (id === 'custom') {
                const smallBtn: CSSProperties = { background: 'none', border: 0, padding: '6px 4px', minHeight: 32, cursor: 'pointer', fontFamily: 'inherit', fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textDecoration: 'underline', textUnderlineOffset: 2 };
                return (
                  <div key={id}>
                    <button {...p} disabled={uploading} aria-label={photoUrl ? 'Foto sendiri' : 'Foto sendiri: unggah foto'}
                      style={{ background: 'none', border: 0, padding: 0, cursor: uploading ? 'progress' : 'pointer', textAlign: 'center', fontFamily: 'inherit', minHeight: 44, width: '100%' }}>
                      <span style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', aspectRatio: '16 / 9', borderRadius: 10, overflow: 'hidden', background: 'var(--surface-2)', color: 'var(--text-muted)', boxShadow: photoUrl ? tileShadow : on ? tileShadow : 'inset 0 0 0 1.5px var(--border)', border: photoUrl ? 0 : '1.5px dashed var(--border)', transition: 'box-shadow .15s' }}>
                        {photoUrl
                          // eslint-disable-next-line @next/next/no-img-element
                          ? <img src={photoUrl} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
                          : <ImagePlus size={20} aria-hidden />}
                        {check}
                        {uploading && (
                          <span aria-hidden style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,.45)', color: '#fff' }}>
                            <Loader2 size={20} className="animate-spin" />
                          </span>
                        )}
                      </span>
                      <span style={{ display: 'block', marginTop: 6, fontSize: 12, fontWeight: on ? 700 : 500, color: on ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                        {uploading ? 'Mengunggah...' : photoUrl ? 'Foto sendiri' : 'Unggah foto'}
                      </span>
                    </button>
                    {photoUrl && !uploading && (
                      <div style={{ display: 'flex', justifyContent: 'center', gap: 6 }}>
                        <button type="button" style={smallBtn} aria-label="Ganti foto wallpaper" onClick={() => fileRef.current?.click()}>Ganti</button>
                        <button type="button" style={smallBtn} aria-label="Hapus foto wallpaper" onClick={removePhoto}>Hapus</button>
                      </div>
                    )}
                  </div>
                );
              }
              return (
                <button key={id} {...p} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'center', fontFamily: 'inherit', minHeight: 44 }}>
                  <span style={{ position: 'relative', display: 'block', aspectRatio: '16 / 9', borderRadius: 10, overflow: 'hidden', background: wallpaperBackground(id, id === 'gradient' ? undefined : accentSwatch), boxShadow: tileShadow, transition: 'box-shadow .15s' }}>
                    {check}
                  </span>
                  <span style={{ display: 'block', marginTop: 6, fontSize: 12, fontWeight: on ? 700 : 500, color: on ? 'var(--text-primary)' : 'var(--text-muted)' }}>{WALLPAPER_LABELS[id]}</span>
                </button>
              );
            }}
          </RadioGroup>
          <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} hidden aria-hidden tabIndex={-1} onChange={e => onFile(e.target.files?.[0])} />
          {photoError && <p role="alert" style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--danger)' }}>{photoError}</p>}
          {(onUploadWallpaper || photoUrl) && (
            <div style={{ marginTop: 14 }}>
              <div style={sectionLabel}>KEGELAPAN FOTO</div>
              <RadioGroup label="Kegelapan foto" ids={DIM_IDS} value={value.wallpaperDim ?? 'medium'} onPick={wallpaperDim => onChange({ wallpaperDim })} disabled={!customOn} className="grid grid-cols-3 gap-2">
                {(id, on, p) => (
                  <button key={id} {...p} disabled={!customOn} style={{ ...optionBase, padding: '8px 6px', border: borderOf(on && customOn), background: on && customOn ? 'var(--accent-bg)' : 'var(--surface)', color: on && customOn ? 'var(--accent)' : 'var(--text-primary)', fontSize: 13, fontWeight: on ? 700 : 500, opacity: customOn ? 1 : 0.5, cursor: customOn ? 'pointer' : 'not-allowed' }}>
                    {WALLPAPER_DIM_LABELS[id]}
                  </button>
                )}
              </RadioGroup>
              {!customOn && <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--text-muted)' }}>Pilih Foto sendiri dulu.</p>}
            </div>
          )}
        </section>

        <section>
          <div style={sectionLabel}>KERAPATAN</div>
          <RadioGroup label="Kerapatan" ids={DENSITIES} value={value.density} onPick={density => onChange({ density })} className="grid grid-cols-3 gap-2">
            {(id, on, p) => {
              const Icon = DENSITY_ICONS[id];
              return (
                <button key={id} {...p} style={{ ...optionBase, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '8px 6px', border: borderOf(on), background: on ? 'var(--accent-bg)' : 'var(--surface)', color: on ? 'var(--accent)' : 'var(--text-primary)', fontSize: 13, fontWeight: on ? 700 : 500 }}>
                  <Icon size={15} aria-hidden /> {DENSITY_LABELS[id]}
                </button>
              );
            }}
          </RadioGroup>
        </section>

        <section>
          <div style={sectionLabel}>UKURAN TEKS</div>
          <RadioGroup label="Ukuran teks" ids={TEXT_SIZES} value={value.textSize} onPick={textSize => onChange({ textSize })} className="grid grid-cols-3 gap-2">
            {(id, on, p) => (
              <button key={id} {...p} style={{ ...optionBase, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 0, padding: '6px', minHeight: 56, border: borderOf(on), background: on ? 'var(--accent-bg)' : 'var(--surface)', color: on ? 'var(--accent)' : 'var(--text-primary)' }}>
                <span aria-hidden style={{ fontSize: TEXT_SIZE_PX[id], fontWeight: 700, lineHeight: 1.2 }}>Aa</span>
                <span style={{ fontSize: 11, fontWeight: on ? 700 : 500, color: on ? 'var(--accent)' : 'var(--text-muted)' }}>{TEXT_SIZE_LABELS[id]}</span>
              </button>
            )}
          </RadioGroup>
        </section>

        <section>
          <div style={sectionLabel}>TAMPILAN DAFTAR</div>
          <RadioGroup label="Tampilan daftar" ids={LIST_VIEWS} value={value.listView} onPick={listView => { setResetNote(''); onChange({ listView }); }} className="grid grid-cols-3 gap-2">
            {(id, on, p) => {
              const Icon = LIST_VIEW_ICONS[id];
              return (
                <button key={id} {...p} style={{ ...optionBase, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '8px 6px', border: borderOf(on), background: on ? 'var(--accent-bg)' : 'var(--surface)', color: on ? 'var(--accent)' : 'var(--text-primary)', fontSize: 13, fontWeight: on ? 700 : 500 }}>
                  <Icon size={15} aria-hidden /> {LIST_VIEW_LABELS[id]}
                </button>
              );
            }}
          </RadioGroup>
          <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--text-muted)' }}>Otomatis = bawaan tiap menu. Pilihan Tabel/Kartu yang sudah dibuat di sebuah menu tetap diutamakan; layar sempit tetap kartu.</p>
          <button type="button" onClick={applyToAll} className="btn-ghost" style={{ minHeight: 40, marginTop: 8 }}>Terapkan ke semua menu</button>
          <p role="status" aria-live="polite" style={{ margin: resetNote ? '6px 0 0' : 0, fontSize: 12, color: 'var(--text-secondary)' }}>{resetNote}</p>
        </section>

        <section>
          <div style={sectionLabel}>GAYA JENDELA</div>
          <RadioGroup label="Gaya jendela" ids={TOOLBAR_STYLES} value={value.toolbarStyle} onPick={toolbarStyle => onChange({ toolbarStyle })} className="grid grid-cols-2 gap-2">
            {(id, on, p) => {
              const Icon = TOOLBAR_STYLE_ICONS[id];
              return (
                <button key={id} {...p} style={{ ...optionBase, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '8px 6px', border: borderOf(on), background: on ? 'var(--accent-bg)' : 'var(--surface)', color: on ? 'var(--accent)' : 'var(--text-primary)', fontSize: 13, fontWeight: on ? 700 : 500 }}>
                  <Icon size={15} aria-hidden /> {TOOLBAR_STYLE_LABELS[id]}
                </button>
              );
            }}
          </RadioGroup>
          <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--text-muted)' }}>Finder/Explorer: jendela berisi sidebar menu, tombol mundur/maju, dan bilah status. Ikuti skin = Finder di Mac, Explorer di Windows. Klasik = bingkai lama tanpa sidebar.</p>
        </section>

        <section>
          <div style={sectionLabel}>UKURAN JENDELA</div>
          <RadioGroup label="Ukuran jendela" ids={WINDOW_SIZES} value={value.windowSize} onPick={windowSize => onChange({ windowSize })} className="grid grid-cols-3 gap-2">
            {(id, on, p) => {
              const Icon = WINDOW_SIZE_ICONS[id];
              return (
                <button key={id} {...p} style={{ ...optionBase, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '8px 6px', border: borderOf(on), background: on ? 'var(--accent-bg)' : 'var(--surface)', color: on ? 'var(--accent)' : 'var(--text-primary)', fontSize: 13, fontWeight: on ? 700 : 500 }}>
                  <Icon size={15} aria-hidden /> {WINDOW_SIZE_LABELS[id]}
                </button>
              );
            }}
          </RadioGroup>
          <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--text-muted)' }}>Berlaku untuk tab yang baru dibuka; sama untuk semua tab.</p>
        </section>

        <p role="note" style={{ margin: 0, padding: '10px 12px', borderRadius: 10, background: 'var(--surface-2)', border: '1px solid var(--border-2)', fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>
          Warna &amp; latar langsung terlihat. Pengaturan tersimpan di akun Anda.
        </p>
      </div>

      <div className="modal-footer" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" onClick={onReset} disabled={busy || uploading} className="dsk-ap-reset" style={{ background: 'none', border: 0, padding: '10px 4px', minHeight: 40, cursor: busy ? 'not-allowed' : 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 600, color: 'var(--text-muted)', textDecoration: 'underline', textUnderlineOffset: 3, opacity: busy ? 0.4 : 1 }}>
          Kembalikan default
        </button>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 10 }}>
          <button type="button" onClick={onCancel} disabled={busy} className="btn-ghost" style={{ minHeight: 40 }}>Batal</button>
          <button type="button" onClick={onSave} disabled={busy || uploading || unchanged} className="btn-primary" style={{ minHeight: 40 }}>{busy ? 'Menyimpan...' : 'Simpan'}</button>
        </div>
      </div>
    </Modal>
      {pending && (
        <ImageCropperModal file={pending} aspect={16 / 9} outputSize={1920} keepAlpha={false} title="Atur foto wallpaper" subtitle="Geser dan zoom agar sesuai bingkai layar."
          onCancel={() => setPending(null)} onConfirm={f => { setPending(null); void upload(f); }} />
      )}
    </>
  );
}
