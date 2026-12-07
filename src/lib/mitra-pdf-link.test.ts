import { describe, it, expect, beforeAll } from 'vitest';
import { packId, unpackId, mitraPdfPath, parseMitraPdfPath, canonicalTarget, type MitraPdfTarget } from './mitra-pdf-link';
import { signPdfTarget, verifyPdfTarget, legacyPdfBlocked, markInternalPdfRequest } from './signed-pdf-link';

const A = '3f2b8c1e-9a4d-4e6f-8b7c-1d2e3f4a5b6c';
const B = 'ffffffff-0000-4000-8000-123456789abc';
const seg = (path: string) => path.split('/').slice(2);
const link = (t: MitraPdfTarget) => `${mitraPdfPath(t)}/${signPdfTarget(t)}`;

beforeAll(() => { process.env.JWT_SECRET = 'rahasia-uji'; });

describe('mitra-pdf-link', () => {
  it('UUID dipadatkan 22 karakter dan bisa dikembalikan', () => {
    expect(packId(A)).toHaveLength(22);
    expect(unpackId(packId(A))).toBe(A);
    expect(unpackId(packId(B))).toBe(B);
  });
  it('semua jenis tautan bolak-balik dan lolos verifikasi', () => {
    const targets: MitraPdfTarget[] = [
      { kind: 's', id: A }, { kind: 'o', id: A }, { kind: 'p', id: B },
      { kind: 'r', ids: [A, B] },
      { kind: 'i', id: A, from: '', to: '' }, { kind: 'i', id: A, from: '2026-01-01', to: '2026-01-31' }, { kind: 'i', id: A, from: '', to: '2026-01-31' },
    ];
    for (const t of targets) {
      const parsed = parseMitraPdfPath(seg(link(t)));
      expect(parsed?.target).toEqual(t);
      expect(verifyPdfTarget(parsed!.target, parsed!.sig)).toBe(true);
    }
  });
  it('tanda tangan salah / target diubah / kode rusak ditolak', () => {
    const p = parseMitraPdfPath(seg(link({ kind: 'o', id: A })))!;
    expect(verifyPdfTarget(p.target, 'AAAAAAAAAAAAAAAA')).toBe(false);
    expect(verifyPdfTarget({ kind: 'o', id: B }, p.sig)).toBe(false);          // id lain, tanda tangan lama
    expect(verifyPdfTarget({ kind: 's', id: A }, p.sig)).toBe(false);          // jenis lain
    expect(verifyPdfTarget(p.target, 'pendek')).toBe(false);
    expect(parseMitraPdfPath(['x', 'abc', 'AAAAAAAAAAAAAAAA'])).toBeNull();
    expect(parseMitraPdfPath(['s', packId(A)])).toBeNull();                      // tanpa tanda tangan
  });
  it('urutan id rekap tidak mengubah tanda tangan; tanpa JWT_SECRET gagal tertutup', () => {
    expect(canonicalTarget({ kind: 'r', ids: [A, B] })).toBe(canonicalTarget({ kind: 'r', ids: [B, A] }));
    const t: MitraPdfTarget = { kind: 's', id: A };
    const sig = signPdfTarget(t)!;
    const saved = process.env.JWT_SECRET; delete process.env.JWT_SECRET;
    expect(signPdfTarget(t)).toBeNull();
    expect(verifyPdfTarget(t, sig)).toBe(false);
    process.env.JWT_SECRET = saved;
  });
  it('PDF_LEGACY_LINKS=off menolak akses langsung tapi tidak yang ditandai internal', () => {
    const direct = new Request('https://x.test/api/orders/1/pdf'), viaM = markInternalPdfRequest(new Request('https://x.test/m/o/x/y'));
    expect(legacyPdfBlocked(direct)).toBe(false);                               // bawaan: tetap terbuka
    process.env.PDF_LEGACY_LINKS = 'off';
    expect(legacyPdfBlocked(direct)).toBe(true);
    expect(legacyPdfBlocked(viaM)).toBe(false);
    delete process.env.PDF_LEGACY_LINKS;
  });
});
