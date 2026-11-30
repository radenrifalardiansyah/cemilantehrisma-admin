// Modul murni (tanpa React) untuk menyiapkan foto sebelum diunggah: validasi berkas dan kompres klien ke JPEG
// dengan sisi dibatasi dan ukuran berkas dikejar di bawah batas dengan menurunkan kualitas bertahap.

export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp';
export const MAX_SOURCE_BYTES = 15 * 1024 * 1024;

export type ImageFileError = 'format' | 'size';

/** null bila boleh diproses. SVG/GIF dan tipe lain ditolak ('format'); lebih dari ~15 MB ditolak ('size'). */
export function validateImageFile(file: { type: string; size: number }, maxBytes = MAX_SOURCE_BYTES): ImageFileError | null {
  if (!IMAGE_ACCEPT.split(',').includes(file.type)) return 'format';
  if (file.size > maxBytes) return 'size';
  return null;
}

export interface CompressOptions {
  maxWidth: number;
  maxHeight: number;
  maxBytes: number;
  startQuality?: number;
  minQuality?: number;
  qualityStep?: number;
}

export const WALLPAPER_COMPRESS: CompressOptions = { maxWidth: 1920, maxHeight: 1080, maxBytes: 850 * 1024 };

/** Ukuran akhir: diperkecil proporsional agar muat dalam kotak maxWidth x maxHeight; tidak pernah diperbesar. */
export function fitSize(w: number, h: number, maxW: number, maxH: number) {
  const s = Math.min(1, maxW / w, maxH / h);
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

const toBlob = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));

/**
 * Ubah ukuran + kompres ke JPEG. Kualitas turun bertahap sampai <= maxBytes; bila pada kualitas minimum masih
 * terlalu besar, dimensi dikecilkan 15% lalu diulang (beberapa kali). Melempar Error('compress-failed' | 'too-large').
 */
export async function compressToJpeg(source: Blob, opts: CompressOptions = WALLPAPER_COMPRESS): Promise<Blob> {
  const { maxWidth, maxHeight, maxBytes, startQuality = 0.9, minQuality = 0.45, qualityStep = 0.07 } = opts;
  const bitmap = await createImageBitmap(source);
  try {
    let { w, h } = fitSize(bitmap.width, bitmap.height, maxWidth, maxHeight);
    for (let shrink = 0; shrink < 5; shrink++) {
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('compress-failed');
      ctx.fillStyle = '#fff';            // JPEG tak punya alpha: PNG transparan jatuh ke putih, bukan hitam
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(bitmap, 0, 0, w, h);
      for (let q = startQuality; q >= minQuality - 1e-9; q -= qualityStep) {
        const blob = await toBlob(canvas, Math.max(q, minQuality));
        if (!blob) throw new Error('compress-failed');
        if (blob.size <= maxBytes) return blob;
      }
      w = Math.max(1, Math.round(w * 0.85)); h = Math.max(1, Math.round(h * 0.85));
    }
    throw new Error('too-large');
  } finally {
    bitmap.close?.();
  }
}
