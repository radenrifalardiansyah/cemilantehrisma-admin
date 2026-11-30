// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compressToJpeg, fitSize, validateImageFile, WALLPAPER_COMPRESS } from './image-compress';

describe('validateImageFile', () => {
  it('menerima jpeg/png/webp; menolak svg, gif, dan tipe lain', () => {
    for (const t of ['image/jpeg', 'image/png', 'image/webp']) expect(validateImageFile({ type: t, size: 100 })).toBeNull();
    for (const t of ['image/svg+xml', 'image/gif', 'application/pdf', '']) expect(validateImageFile({ type: t, size: 100 })).toBe('format');
  });
  it('menolak > 15 MB, batas pas diterima', () => {
    expect(validateImageFile({ type: 'image/png', size: 15 * 1024 * 1024 })).toBeNull();
    expect(validateImageFile({ type: 'image/png', size: 15 * 1024 * 1024 + 1 })).toBe('size');
  });
});

describe('fitSize', () => {
  it('memperkecil proporsional dan tidak pernah memperbesar', () => {
    expect(fitSize(4000, 3000, 1920, 1080)).toEqual({ w: 1440, h: 1080 });
    expect(fitSize(3840, 2160, 1920, 1080)).toEqual({ w: 1920, h: 1080 });
    expect(fitSize(800, 600, 1920, 1080)).toEqual({ w: 800, h: 600 });
  });
});

describe('compressToJpeg (canvas dan bitmap dimock)', () => {
  const sizes: number[] = [];
  const qualities: number[] = [];
  const dims: Array<[number, number]> = [];
  const close = vi.fn();
  let blobSize: (q: number, w: number) => number;
  beforeEach(() => {
    sizes.length = 0; qualities.length = 0; dims.length = 0; close.mockClear();
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 4000, height: 2250, close })));
    HTMLCanvasElement.prototype.getContext = (() => ({ fillRect() {}, drawImage() {}, fillStyle: '' })) as never;
    HTMLCanvasElement.prototype.toBlob = function (this: HTMLCanvasElement, cb: BlobCallback, _t?: string, q?: number) {
      qualities.push(q!); dims.push([this.width, this.height]);
      cb(new Blob([new Uint8Array(blobSize(q!, this.width))], { type: 'image/jpeg' }));
    } as never;
  });
  afterEach(() => vi.unstubAllGlobals());

  it('mengubah ukuran ke maks 1920x1080 dan berhenti di kualitas pertama yang muat', async () => {
    blobSize = () => 1000;
    const b = await compressToJpeg(new Blob(['x']));
    expect(dims[0]).toEqual([1920, 1080]);
    expect(qualities).toEqual([0.9]);
    expect(b.type).toBe('image/jpeg');
    expect(close).toHaveBeenCalled();
  });

  it('menurunkan kualitas bertahap sampai ukuran <= batas', async () => {
    blobSize = q => Math.round(q * 1_200_000);   // 0.9 -> 1.08MB, ... <= 850KB saat q <= ~0.72
    const b = await compressToJpeg(new Blob(['x']), WALLPAPER_COMPRESS);
    expect(b.size).toBeLessThanOrEqual(WALLPAPER_COMPRESS.maxBytes);
    expect(qualities.length).toBeGreaterThan(1);
    expect(qualities).toEqual([...qualities].sort((a, c) => c - a));
  });

  it('bila kualitas minimum masih terlalu besar, dimensi dikecilkan; bila tetap gagal melempar too-large', async () => {
    blobSize = (_q, w) => w * 600;              // hanya mengecil bila lebar turun
    const b = await compressToJpeg(new Blob(['x']));
    expect(b.size).toBeLessThanOrEqual(WALLPAPER_COMPRESS.maxBytes);
    expect(dims.at(-1)![0]).toBeLessThan(1920);
    blobSize = () => 10_000_000;
    await expect(compressToJpeg(new Blob(['x']))).rejects.toThrow('too-large');
  });

  it('toBlob null -> compress-failed', async () => {
    HTMLCanvasElement.prototype.toBlob = ((cb: BlobCallback) => cb(null)) as never;
    await expect(compressToJpeg(new Blob(['x']))).rejects.toThrow('compress-failed');
  });
});
