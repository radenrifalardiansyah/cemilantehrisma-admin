import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({ sqlCalls: 0 }));

// Hanya gerbang di awal handler yang diuji: DB/Firestore dipalsukan dan dihitung pemanggilannya.
vi.mock('@/lib/db', () => ({ getSql: () => { h.sqlCalls++; throw new Error('db tidak tersedia di tes'); } }));
vi.mock('@/lib/firebase-admin', () => ({ getDb: () => { throw new Error('firestore tidak tersedia di tes'); } }));
vi.mock('@/lib/settings-pg', () => ({ getSettings: async () => ({}) }));

import { GET as orderPdf } from '@/app/api/orders/[id]/pdf/route';
import { GET as recapPdf } from '@/app/api/consignment/recap/pdf/route';
import { GET as invoicePdf } from '@/app/api/consignment/invoice/[locationId]/pdf/route';
import { GET as materialPdf } from '@/app/api/material-purchases/[id]/pdf/route';
import { GET as sendPdf } from '@/app/api/consignment/send/[id]/pdf/route';
import { markInternalPdfRequest } from '@/lib/signed-pdf-link';

const r = (path: string) => new Request(`https://admin.test${path}`) as unknown as NextRequest;
const idCtx = { params: Promise.resolve({ id: 'abc' }) };
const locCtx = { params: Promise.resolve({ locationId: 'abc' }) };

type Case = [string, (req: NextRequest) => Promise<Response>];
const cases: Case[] = [
  ['orders', req => orderPdf(req, idCtx)],
  ['material-purchases', req => materialPdf(req, idCtx)],
  ['consignment/send', req => sendPdf(req, idCtx)],
  ['consignment/invoice', req => invoicePdf(req, locCtx)],
  ['consignment/recap', req => recapPdf(req)],
];

const GUARD_TEXT = 'Tautan tidak valid.';
// True bila respons berasal dari gerbang PDF_LEGACY_LINKS (404 dengan teks khasnya), bukan 404 lain dari handler.
const rejectedByGuard = async (call: Case[1], req: NextRequest) => {
  try { const res = await call(req); return res.status === 404 && (await res.text()) === GUARD_TEXT; } catch { return false; }
};

describe('rute PDF lama: PDF_LEGACY_LINKS', () => {
  beforeEach(() => { h.sqlCalls = 0; delete process.env.PDF_LEGACY_LINKS; vi.spyOn(console, 'error').mockImplementation(() => {}); });

  for (const [name, call] of cases) {
    it(`${name}: =off menolak akses langsung di gerbang, sebelum database`, async () => {
      process.env.PDF_LEGACY_LINKS = 'off';
      expect(await rejectedByGuard(call, r('/api/x/pdf?ids=abc'))).toBe(true);
      expect(h.sqlCalls).toBe(0);
    });
    it(`${name}: =off tidak menolak request internal dari /m (lolos gerbang)`, async () => {
      process.env.PDF_LEGACY_LINKS = 'off';
      expect(await rejectedByGuard(call, markInternalPdfRequest(r('/api/x/pdf?ids=abc')) as NextRequest)).toBe(false);
    });
    it(`${name}: bawaan (env kosong atau selain 'off') tidak menolak di gerbang`, async () => {
      expect(await rejectedByGuard(call, r('/api/x/pdf?ids=abc'))).toBe(false);
      process.env.PDF_LEGACY_LINKS = 'on';
      expect(await rejectedByGuard(call, r('/api/x/pdf?ids=abc'))).toBe(false);
    });
  }
});
