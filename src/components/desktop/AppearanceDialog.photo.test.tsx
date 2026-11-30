// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import AppearanceDialog, { type AppearanceDialogProps } from './AppearanceDialog';
import { DEFAULT_APPEARANCE, type Appearance } from '@/lib/appearance';

vi.mock('@/components/ImageCropperModal', () => ({
  default: ({ file, onCancel, onConfirm, title, aspect }: { file: File; onCancel: () => void; onConfirm: (f: File) => void; title: string; aspect: number }) => (
    <div data-testid="cropper" data-title={title} data-aspect={aspect}>
      <button type="button" id="crop-ok" onClick={() => onConfirm(file)}>ok</button>
      <button type="button" id="crop-cancel" onClick={onCancel}>batal</button>
    </div>
  ),
}));
const compress = vi.hoisted(() => vi.fn());
vi.mock('@/lib/image-compress', async orig => ({ ...(await orig<typeof import('@/lib/image-compress')>()), compressToJpeg: compress }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  compress.mockReset(); compress.mockResolvedValue(new Blob(['jpg'], { type: 'image/jpeg' }));
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const withPhoto: Appearance = { ...DEFAULT_APPEARANCE, wallpaper: 'custom', wallpaperUrl: 'https://res.cloudinary.com/x/foto.jpg' };
function setup(over: Partial<AppearanceDialogProps> = {}) {
  const props: AppearanceDialogProps = {
    value: DEFAULT_APPEARANCE, saved: DEFAULT_APPEARANCE, onChange: vi.fn(), onSave: vi.fn(), onCancel: vi.fn(), onReset: vi.fn(),
    onUploadWallpaper: vi.fn(async () => 'https://res.cloudinary.com/x/baru.jpg'), ...over,
  };
  const ui = (p: AppearanceDialogProps) => <AppearanceDialog {...p} />;
  act(() => root.render(ui(props)));
  return { props, rerender: (o: Partial<AppearanceDialogProps>) => act(() => root.render(ui({ ...props, ...o }))) };
}
const remount = () => { act(() => root.unmount()); root = createRoot(host); };
const q = (s: string) => document.querySelector<HTMLElement>(s)!;
const radios = (name: string) => Array.from(q(`[role="radiogroup"][aria-label="${name}"]`).querySelectorAll<HTMLElement>('[role="radio"]'));
const click = (el: HTMLElement) => act(() => { el.click(); });
const btn = (text: string) => Array.from(document.querySelectorAll('button')).find(b => b.textContent!.trim() === text) as HTMLButtonElement;
const choose = (file: File) => {
  const input = q('input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  act(() => { input.dispatchEvent(new Event('change', { bubbles: true })); });
};
const png = () => new File(['x'], 'a.png', { type: 'image/png' });
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

describe('AppearanceDialog: Foto sendiri', () => {
  it('kotak ke-10 muncul: belum ada foto = "Unggah foto" (ikon); tanpa onUploadWallpaper kotak tidak tampil', () => {
    setup();
    const r = radios('Latar desktop');
    expect(r).toHaveLength(10);
    expect(r[9].textContent).toBe('Unggah foto');
    expect(r[9].getAttribute('aria-label')).toBe('Foto sendiri: unggah foto');
    expect(r[9].querySelector('svg')).not.toBeNull();
    remount();
    act(() => root.render(<AppearanceDialog value={DEFAULT_APPEARANCE} saved={DEFAULT_APPEARANCE} onChange={() => {}} onSave={() => {}} onCancel={() => {}} onReset={() => {}} />));
    expect(radios('Latar desktop')).toHaveLength(9);
  });

  it('sudah ada foto: thumbnail nyata, label "Foto sendiri", terpilih, tombol Ganti dan Hapus', () => {
    setup({ value: withPhoto, saved: withPhoto });
    const r = radios('Latar desktop')[9];
    expect(r.textContent).toBe('Foto sendiri');
    expect(r.getAttribute('aria-checked')).toBe('true');
    expect(r.querySelector('img')!.getAttribute('src')).toBe(withPhoto.wallpaperUrl);
    expect(btn('Ganti')).toBeTruthy();
    expect(btn('Hapus')).toBeTruthy();
  });

  it('file tidak valid ditolak dengan pesan (SVG/GIF dan > 15 MB), tanpa membuka crop', () => {
    setup();
    choose(new File(['<svg/>'], 'a.svg', { type: 'image/svg+xml' }));
    expect(q('[role="alert"]').textContent).toContain('Format tidak didukung');
    expect(document.querySelector('[data-testid="cropper"]')).toBeNull();
    choose(new File(['x'], 'a.gif', { type: 'image/gif' }));
    expect(q('[role="alert"]').textContent).toContain('Format tidak didukung');
    const big = new File(['x'], 'b.png', { type: 'image/png' });
    Object.defineProperty(big, 'size', { value: 16 * 1024 * 1024 });
    choose(big);
    expect(q('[role="alert"]').textContent).toContain('terlalu besar');
    expect(document.querySelector('[data-testid="cropper"]')).toBeNull();
  });

  it('klik kotak kosong membuka pemilih file; file valid membuka crop 16:9 berjudul "Atur foto wallpaper"', () => {
    setup();
    const input = q('input[type="file"]') as HTMLInputElement;
    expect(input.accept).toBe('image/jpeg,image/png,image/webp');
    const spy = vi.spyOn(input, 'click');
    click(radios('Latar desktop')[9]);
    expect(spy).toHaveBeenCalled();
    choose(png());
    const c = q('[data-testid="cropper"]');
    expect(c.dataset.title).toBe('Atur foto wallpaper');
    expect(Number(c.dataset.aspect)).toBeCloseTo(16 / 9);
  });

  it('unggah sukses: kompres, panggil prop dengan blob, lalu onChange custom + url', async () => {
    const { props } = setup();
    choose(png());
    click(q('#crop-ok'));
    await flush();
    expect(compress).toHaveBeenCalled();
    expect(props.onUploadWallpaper).toHaveBeenCalledWith(expect.any(Blob), expect.any(AbortSignal));
    expect(props.onChange).toHaveBeenCalledWith({ wallpaper: 'custom', wallpaperUrl: 'https://res.cloudinary.com/x/baru.jpg' });
    expect(document.querySelector('[data-testid="cropper"]')).toBeNull();
  });

  it('batal di crop tidak mengunggah', async () => {
    const { props } = setup();
    choose(png());
    click(q('#crop-cancel'));
    await flush();
    expect(props.onUploadWallpaper).not.toHaveBeenCalled();
  });

  it('gagal unggah: galat jelas, pilihan tidak berubah, kotak aktif lagi', async () => {
    const { props } = setup({ onUploadWallpaper: vi.fn(async () => { throw new Error('x'); }) });
    choose(png()); click(q('#crop-ok')); await flush();
    expect(q('[role="alert"]').textContent).toContain('Gagal mengunggah foto');
    expect(props.onChange).not.toHaveBeenCalled();
    expect((radios('Latar desktop')[9] as HTMLButtonElement).disabled).toBe(false);
  });

  it('gagal kompres (too-large): galat dan tidak mengunggah', async () => {
    compress.mockRejectedValue(new Error('too-large'));
    const { props } = setup();
    choose(png()); click(q('#crop-ok')); await flush();
    expect(q('[role="alert"]').textContent).toContain('terlalu besar');
    expect(props.onUploadWallpaper).not.toHaveBeenCalled();
  });

  it('selama mengunggah: kotak dan Simpan nonaktif, Esc dan klik luar tidak menutup; selesai -> aktif lagi', async () => {
    let done!: (u: string) => void;
    const { props } = setup({ value: { ...DEFAULT_APPEARANCE, accent: 'blue' }, onUploadWallpaper: () => new Promise<string>(r => { done = r; }) });
    expect(btn('Simpan').disabled).toBe(false);
    choose(png()); click(q('#crop-ok')); await flush();
    expect((radios('Latar desktop')[9] as HTMLButtonElement).disabled).toBe(true);
    expect(btn('Simpan').disabled).toBe(true);
    expect(document.body.textContent).toContain('Mengunggah...');
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    click(q('.modal-overlay'));
    expect(props.onCancel).not.toHaveBeenCalled();
    await act(async () => { done('https://res.cloudinary.com/x/z.jpg'); });
    expect(btn('Simpan').disabled).toBe(false);
  });

  it('dialog ditutup saat mengunggah: sinyal dibatalkan dan hasil diabaikan', async () => {
    let done!: (u: string) => void;
    let signal: AbortSignal | undefined;
    const { props } = setup({ onUploadWallpaper: (_b, s) => { signal = s; return new Promise<string>(r => { done = r; }); } });
    choose(png()); click(q('#crop-ok')); await flush();
    remount();
    expect(signal!.aborted).toBe(true);
    await act(async () => { done('https://res.cloudinary.com/x/z.jpg'); });
    expect(props.onChange).not.toHaveBeenCalled();
  });

  it('Hapus: kembali ke gradient dan mengosongkan wallpaperUrl', () => {
    const { props } = setup({ value: withPhoto, saved: withPhoto });
    click(btn('Hapus'));
    expect(props.onChange).toHaveBeenCalledWith({ wallpaper: 'gradient', wallpaperUrl: undefined });
  });

  it('Ganti membuka pemilih file', () => {
    setup({ value: withPhoto, saved: withPhoto });
    const spy = vi.spyOn(q('input[type="file"]') as HTMLInputElement, 'click');
    click(btn('Ganti'));
    expect(spy).toHaveBeenCalled();
  });
});

describe('AppearanceDialog: radiogroup latar 10 item dan Kegelapan foto', () => {
  const key = (el: HTMLElement, k: string) => act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); });

  it('panah ke kotak foto kosong hanya memfokus (tidak memilih/membuka pemilih); panah dari situ lanjut memilih', async () => {
    const { props } = setup({ value: { ...DEFAULT_APPEARANCE, wallpaper: 'team' } });
    const r = radios('Latar desktop');
    expect(r).toHaveLength(10);
    const spy = vi.spyOn(q('input[type="file"]') as HTMLInputElement, 'click');
    key(r[8], 'ArrowRight');
    expect(props.onChange).not.toHaveBeenCalled();
    expect(spy).not.toHaveBeenCalled();
    await act(async () => { await new Promise(res => requestAnimationFrame(() => res(null))); });
    expect(document.activeElement).toBe(r[9]);
    key(r[9], 'ArrowRight');
    expect(props.onChange).toHaveBeenCalledWith({ wallpaper: 'gradient' });
  });

  it('roving tabindex: hanya satu item latar yang dapat di-Tab', () => {
    setup({ value: { ...DEFAULT_APPEARANCE, wallpaper: 'city' } });
    expect(radios('Latar desktop').filter(r => r.tabIndex === 0)).toHaveLength(1);
  });

  it('Kegelapan foto: nonaktif + penjelasan bila bukan Foto sendiri; aktif dan memanggil onChange bila terpilih', () => {
    const { props, rerender } = setup();
    expect(radios('Kegelapan foto').map(r => r.textContent)).toEqual(['Rendah', 'Sedang', 'Tinggi']);
    expect(radios('Kegelapan foto').every(r => (r as HTMLButtonElement).disabled)).toBe(true);
    expect(document.body.textContent).toContain('Pilih Foto sendiri dulu');
    rerender({ value: withPhoto, saved: withPhoto });
    expect(radios('Kegelapan foto').some(r => (r as HTMLButtonElement).disabled)).toBe(false);
    expect(radios('Kegelapan foto')[1].getAttribute('aria-checked')).toBe('true');
    click(radios('Kegelapan foto')[2]);
    expect(props.onChange).toHaveBeenCalledWith({ wallpaperDim: 'high' });
    expect(document.body.textContent).not.toContain('Pilih Foto sendiri dulu');
  });

  it('Simpan memperhitungkan field baru (dim dan url)', () => {
    setup({ value: { ...withPhoto, wallpaperDim: 'high' }, saved: withPhoto });
    expect(btn('Simpan').disabled).toBe(false);
    remount();
    setup({ value: withPhoto, saved: withPhoto });
    expect(btn('Simpan').disabled).toBe(true);
  });
});
