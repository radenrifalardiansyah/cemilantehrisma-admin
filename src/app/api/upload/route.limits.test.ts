import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

// Batas dan pengerasan /api/upload di luar route.test.ts: Content-Length, batas tepat, field folder bukan string, dan magic bytes untuk polyglot.
const h = vi.hoisted(() => ({ uploads: [] as unknown[][], formDataCalls: 0 }));
vi.mock('@/lib/rbac', () => ({ requireSession: vi.fn(async () => ({ username: 'rifal', role: 'admin' })) }));
vi.mock('@/lib/cloudinary', () => ({
  cloudinaryConfigured: () => true,
  wallpaperFolderFor: () => 'wallpaper/u-aaaaaaaaaaaaaaaa',
  uploadToCloudinary: vi.fn(async (...args: unknown[]) => { h.uploads.push(args); return 'https://res.cloudinary.com/democloud/image/upload/v1/x.jpg'; }),
}));
import { POST } from './route';

const JPEG_HEAD = [0xff, 0xd8, 0xff, 0xe0];
const jpegOfSize = (n: number) => { const u = new Uint8Array(n).fill(7); u.set(JPEG_HEAD); return new Blob([u as BlobPart], { type: 'image/jpeg' }); };
const req = (build: (f: FormData) => void, headers: Record<string, string> = {}) => {
  const form = new FormData(); build(form);
  return { headers: new Headers(headers), formData: async () => { h.formDataCalls++; return form; } } as unknown as NextRequest;
};

describe('POST /api/upload: batas dan pengerasan', () => {
  beforeEach(() => { h.uploads = []; h.formDataCalls = 0; });

  it('Content-Length di atas 950.000: 413 SEBELUM body dibaca (formData tidak dipanggil)', async () => {
    const res = await POST(req(f => f.append('file', jpegOfSize(10), 'a.jpg'), { 'content-length': '950001' }));
    expect(res.status).toBe(413);
    expect(h.formDataCalls).toBe(0);
    expect(h.uploads).toHaveLength(0);
  });

  it('berkas tepat 900.000 byte diterima, 900.001 ditolak (juga untuk folder wallpaper)', async () => {
    expect((await POST(req(f => { f.append('file', jpegOfSize(900_000), 'a.jpg'); f.append('folder', 'wallpaper'); }))).status).toBe(200);
    expect((await POST(req(f => { f.append('file', jpegOfSize(900_001), 'a.jpg'); f.append('folder', 'wallpaper'); }))).status).toBe(413);
    expect(h.uploads).toHaveLength(1);
  });

  it('field folder berupa berkas (bukan string) ditolak 400, tanpa unggah', async () => {
    const res = await POST(req(f => { f.append('file', jpegOfSize(10), 'a.jpg'); f.append('folder', new Blob(['wallpaper']), 'wallpaper'); }));
    expect(res.status).toBe(400);
    expect(h.uploads).toHaveLength(0);
  });

  it('dua field folder: hanya nilai pertama yang dipakai dan tetap lewat allowlist', async () => {
    const res = await POST(req(f => { f.append('file', jpegOfSize(10), 'a.jpg'); f.append('folder', 'wallpaper'); f.append('folder', '../uploads'); }));
    expect(res.status).toBe(200);
    expect(h.uploads[0][2]).toBe('wallpaper/u-aaaaaaaaaaaaaaaa');
  });

  it('nama berkas jahat tidak memengaruhi folder tujuan', async () => {
    const res = await POST(req(f => { f.append('file', jpegOfSize(10), '../../wallpaper/u-ffffffffffffffff/x.jpg'); f.append('folder', 'wallpaper'); }));
    expect(res.status).toBe(200);
    expect(h.uploads[0][2]).toBe('wallpaper/u-aaaaaaaaaaaaaaaa');
  });

  it('header file.type bohong: isi SVG/HTML berlabel image/jpeg ditolak lewat magic bytes', async () => {
    const svg = new Blob(['<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'], { type: 'image/jpeg' });
    expect((await POST(req(f => { f.append('file', svg, 'a.jpg'); f.append('folder', 'wallpaper'); }))).status).toBe(400);
    expect(h.uploads).toHaveLength(0);
  });
});
