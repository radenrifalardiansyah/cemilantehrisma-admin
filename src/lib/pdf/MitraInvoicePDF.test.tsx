import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToBuffer } from '@react-pdf/renderer';
import MitraInvoicePDF from './MitraInvoicePDF';
import { buildMitraInvoiceData, buildOutstandingInvoiceData } from '../mitra-invoice';

// Render PDF invoice: dokumen tunggal (invoice tersimpan + catatan) dan gabungan beberapa mitra (Piutang Mitra).
const at = (iso: string) => ({ seconds: Math.floor(new Date(`${iso}+07:00`).getTime() / 1000) });
const ritem = (name: string, sold: number, harga: number) => ({ productName: name, qtySold: sold, qtyRetur: 0, qtyReject: 0, hargaTitip: harga, revenue: sold * harga });
const recap = (id: string, date: string, paymentStatus: string, invoice: { no: string } | null = null) => ({
  id, createdAt: at(`${date}T10:00:00`), items: [ritem('Keripik Pedas', 10, 8500), ritem('Basreng', 5, 12000)],
  totalSold: 15, totalRetur: 0, totalReject: 0, totalRevenue: 145_000, paymentStatus, invoice,
});
const store = { name: 'Cemilan Teh Risma' };
const now = new Date('2026-12-23T10:00:00+07:00');
const pageCount = (buf: Buffer) => (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;

describe('MitraInvoicePDF', () => {
  it('invoice tersimpan dengan catatan → PDF valid satu halaman', async () => {
    const data = buildMitraInvoiceData({
      location: { id: 'L1', name: 'BGM 1', code: 'BGM1' }, shipments: [], now,
      recaps: [recap('r1', '2026-12-01', 'belum_lunas')],
      invoice: { no: 'INV-BGM1-20261223', date: '2026-12-23', note: 'Termin pertama', recapIds: ['r1'] },
    });
    const buf = await renderToBuffer(<MitraInvoicePDF data={data} store={store} />);
    expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pageCount(buf)).toBe(1);
  });

  it('gabungan beberapa mitra → satu file, tiap mitra mulai halaman baru', async () => {
    const pages = ['L1', 'L2', 'L3'].map((id, i) => buildOutstandingInvoiceData({
      location: { id, name: `BGM ${i + 1}`, code: null }, shipments: [], now,
      recaps: [recap(`${id}-a`, '2026-12-01', 'belum_lunas', i === 0 ? { no: 'INV-X' } : null), recap(`${id}-b`, '2026-12-05', 'belum_lunas')],
    })!);
    const buf = await renderToBuffer(<MitraInvoicePDF pages={pages} store={store} />);
    expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
    // Tiap mitra mulai di halaman baru: jumlah halaman = jumlah halaman jika tiap mitra dirender sendiri.
    let single = 0;
    for (const d of pages) single += pageCount(await renderToBuffer(<MitraInvoicePDF data={d} store={store} />));
    expect(pageCount(buf)).toBe(single);
    expect(single).toBeGreaterThanOrEqual(3);
  });
});
