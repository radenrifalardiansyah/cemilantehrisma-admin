import { NextResponse } from 'next/server';
import React from 'react';
import { renderToBuffer } from '@react-pdf/renderer';
import { resolveImageDataUri } from '@/lib/pdf/server-store-header';
import { getSql } from '@/lib/db';
import { getSettings } from '@/lib/settings-pg';
import { rowToRecap, type RecapRow } from '@/lib/recaps-pg';
import { SHIPMENT_APPROVED } from '@/lib/shipment-status';
import { rowToShipment, type ShipmentRow } from '@/lib/shipments-pg';
import { TRANSFER_APPROVED } from '@/lib/consignment-transfer-status';
import { rowToTransfer, type ConsignmentTransferRow } from '@/lib/consignment-transfers-pg';
import MitraInvoicePDF from '@/lib/pdf/MitraInvoicePDF';
import type { MitraInvoiceData } from '@/lib/pdf/MitraInvoicePDF';
import type { StoreHeader } from '@/lib/pdf/ShipmentNotePDF';
import type { RecapNoteItem } from '@/lib/pdf/RecapNotePDF';
import { buildMitraInvoiceData, buildOutstandingInvoiceData, inScope, type ReceivableScope, type InvoiceLocation, type InvoiceRecap, type InvoiceShipment, type InvoiceTransfer } from '@/lib/mitra-invoice';
import { mitraPdfPath } from '@/lib/mitra-pdf-link';
import { signPdfTarget } from '@/lib/signed-pdf-link';
import { buildMitraReceivableWa, buildReceivablesWaSummary, type WaReceivableMitra, type WaStore } from '@/lib/receivables-wa';

// Data invoice tagihan mitra di server — dipakai rute invoice per periode, invoice tersimpan (Ditagihkan), PDF
// "semua sisa piutang" Piutang Mitra (tunggal, gabungan, dan link WA /m/u), serta pesan WA Piutang Mitra.

type Settings = {
  storeName?: string; storeTagline?: string; ownerName?: string; ownerSignature?: string; ownerStamp?: string;
  address?: string; city?: string; whatsapp?: string; logo?: string;
  storeBankName?: string; storeBankAccountNumber?: string; storeBankAccountHolder?: string;
};

interface LocationRow { id: string; name: string; code: string | null; contact_name: string | null; contact_phone: string | null; address: string | null }
export interface MitraInvoiceInput {
  location: InvoiceLocation; contactPhone: string | null;
  shipments: InvoiceShipment[]; recaps: (InvoiceRecap & { paidAmount?: number })[]; transfers: InvoiceTransfer[];
}

const bankOf = (s: Settings) => {
  const no = s.storeBankAccountNumber?.trim();
  return no ? { name: s.storeBankName?.trim() || 'Bank', accountNumber: no, accountHolder: s.storeBankAccountHolder?.trim() || undefined } : undefined;
};

async function storeHeaderOf(s: Settings): Promise<StoreHeader> {
  return {
    name: s.storeName?.trim() || 'Cemilan Teh Risma',
    tagline: s.storeTagline?.trim() || undefined,
    ownerName: s.ownerName?.trim() || undefined,
    ownerSignature: await resolveImageDataUri(s.ownerSignature),
    ownerStamp: await resolveImageDataUri(s.ownerStamp),
    address: [s.address, s.city].filter(Boolean).join(', ') || undefined,
    phone: s.whatsapp?.trim() || undefined,
    logo: await resolveImageDataUri(s.logo),
  };
}

// Muat lokasi + kirim (approved) + rekap (dengan pembayaran & invoice) + transfer (approved) untuk beberapa mitra
// sekaligus (satu query per tabel, bukan per mitra). Urutan hasil mengikuti `locationIds`; id tak dikenal dilewati.
export async function loadMitraInvoiceInputs(locationIds: string[]): Promise<{ settings: Settings; inputs: MitraInvoiceInput[] }> {
  const ids = [...new Set(locationIds)];
  const sql = getSql();
  if (ids.length === 0) return { settings: (await getSettings()) as Settings, inputs: [] };
  const [locRows, shipmentRows, recapRows, transferRows, settingsRaw] = await Promise.all([
    sql<LocationRow[]>`select id, name, code, contact_name, contact_phone, address from consignment_locations where id in ${sql(ids)}`,
    sql<ShipmentRow[]>`select * from consignment_shipments where location_id in ${sql(ids)} and status = ${SHIPMENT_APPROVED}`,
    sql<RecapRow[]>`
      select r.*, coalesce((select sum(p.amount) from consignment_recap_payments p where p.recap_id = r.id and not p.voided), 0) as paid_amount,
        inv.invoice_no as invoice_no, inv.billed_date as invoice_billed_date, inv.note as invoice_note
      from consignment_recaps r
      left join consignment_invoices inv on inv.id = r.invoice_id
      where r.location_id in ${sql(ids)}
    `,
    sql<ConsignmentTransferRow[]>`
      select * from consignment_transfers where (from_location_id in ${sql(ids)} or to_location_id in ${sql(ids)}) and status = ${TRANSFER_APPROVED}
    `,
    getSettings(),
  ]);
  const shipments = shipmentRows.map(rowToShipment);
  const recaps = recapRows.map(row => { const r = rowToRecap(row); return { ...r, items: r.items as RecapNoteItem[] }; });
  const transfers = transferRows.map(rowToTransfer);
  const locById = new Map(locRows.map(l => [l.id, l]));
  const inputs = ids.flatMap(id => {
    const loc = locById.get(id);
    if (!loc) return [];
    return [{
      location: { id: loc.id, name: loc.name, code: loc.code, contactName: loc.contact_name, contactPhone: loc.contact_phone, address: loc.address },
      contactPhone: loc.contact_phone,
      shipments: shipments.filter(s => s.locationId === id),
      recaps: recaps.filter(r => r.locationId === id),
      transfers: transfers.filter(t => t.fromLocationId === id || t.toLocationId === id),
    }];
  });
  return { settings: settingsRaw as Settings, inputs };
}

async function pdfResponse(store: StoreHeader, pages: MitraInvoiceData[], filename: string, cache: 'public' | 'private') {
  const buffer = await renderToBuffer(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    React.createElement(MitraInvoicePDF, { pages, store }) as any,
  );
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${filename}"`,
      // Publik (link WA): CDN Vercel menahan 60 dtk supaya pratinjau berulang tidak merender ulang; data tetap segar dalam semenit.
      'Cache-Control': cache === 'public' ? 'public, max-age=0, s-maxage=60' : 'private, no-store',
    },
  });
}

// Render invoice tagihan satu mitra (per periode, atau invoice tersimpan bila `invoice` diisi).
export async function renderMitraInvoicePdf(opts: {
  locationId: string; from?: string; to?: string;
  invoice?: { no: string; date: string; note?: string; recapIds: string[] };
}): Promise<NextResponse> {
  const { settings, inputs: [input] } = await loadMitraInvoiceInputs([opts.locationId]);
  if (!input) return new NextResponse('Invoice tidak ditemukan.', { status: 404 });
  const data = buildMitraInvoiceData({ ...input, from: opts.from, to: opts.to, invoice: opts.invoice, bank: bankOf(settings) });
  return pdfResponse(await storeHeaderOf(settings), [data], `invoice-${data.docNo}.pdf`, 'public');
}

// PDF "semua sisa piutang" untuk satu atau beberapa mitra dalam SATU file (tiap mitra halaman baru). Mitra tanpa
// piutang dilewati. `cache` publik hanya untuk link WA bertanda tangan (/m/u).
// `scope`: 'billed' = hanya rekap Ditagihkan (link /m/b), 'unbilled' = hanya belum ditagih (link /m/n), kosong = semua.
export async function renderOutstandingInvoicesPdf(locationIds: string[], cache: 'public' | 'private', opts: { scope?: ReceivableScope } = {}): Promise<NextResponse> {
  const { settings, inputs } = await loadMitraInvoiceInputs(locationIds);
  const bank = bankOf(settings);
  const pages = inputs.flatMap(i => { const d = buildOutstandingInvoiceData({ ...i, bank }, opts); return d ? [d] : []; });
  if (pages.length === 0) {
    const what = opts.scope === 'billed' ? 'rekap Ditagihkan' : opts.scope === 'unbilled' ? 'rekap belum ditagih' : 'sisa piutang';
    return new NextResponse(`Tidak ada ${what} untuk mitra ini.`, { status: 404 });
  }
  const name = pages.length === 1 ? `tagihan-${pages[0].docNo}.pdf` : `tagihan-piutang-${pages.length}-mitra.pdf`;
  return pdfResponse(await storeHeaderOf(settings), pages, name, cache);
}

// Pesan WA Piutang Mitra: per mitra (ke nomor mitra) + satu ringkasan gabungan, untuk SATU cakupan: 'billed' = rekap
// Ditagihkan (WA tagihan, link /m/b) atau 'unbilled' = rekap belum ditagih (WA terpisah, link /m/n). Link PDF bertanda
// tangan dihitung ulang saat dibuka. Mitra tanpa rekap pada cakupan itu dilewati (dilaporkan di `skipped`).
export async function buildReceivablesWaPayload(locationIds: string[], origin: string, scope: ReceivableScope = 'billed', now = new Date()) {
  const { settings, inputs } = await loadMitraInvoiceInputs(locationIds);
  const store: WaStore = { name: settings.storeName?.trim() || 'Cemilan Teh Risma', bank: bankOf(settings) };
  const toWa = (r: MitraInvoiceInput['recaps'][number]) => ({
    createdAt: r.createdAt, totalRevenue: r.totalRevenue, remaining: r.remaining ?? r.totalRevenue,
    invoice: r.invoice?.no ? { no: r.invoice.no, date: r.invoice.date ?? '' } : null,
    items: r.items.map(it => ({ productName: it.productName, qtySold: it.qtySold, qtyRetur: it.qtyRetur, revenue: it.revenue })),
  });
  const skipped: string[] = [];
  const mitras = inputs.flatMap(i => {
    const unpaid = i.recaps.filter(r => r.paymentStatus === 'belum_lunas');
    const picked = unpaid.filter(r => inScope(r, scope));
    if (picked.length === 0) { if (unpaid.length > 0) skipped.push(i.location.name); return []; }
    const kind = scope === 'billed' ? 'b' : 'n';
    const sig = signPdfTarget({ kind, id: i.location.id });
    const pdfUrl = sig ? `${origin}${mitraPdfPath({ kind, id: i.location.id })}/${sig}` : null;
    const m: WaReceivableMitra = {
      locationName: i.location.name, contactName: i.location.contactName, pdfUrl,
      recaps: picked.map(toWa),
    };
    return [{ locationId: i.location.id, locationName: i.location.name, phone: i.contactPhone?.trim() || null, mitra: m }];
  });
  const generatedAt = now.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return {
    messages: mitras.map(x => ({ locationId: x.locationId, locationName: x.locationName, phone: x.phone, text: buildMitraReceivableWa(store, x.mitra, scope) })),
    summary: mitras.length > 0 ? buildReceivablesWaSummary(store, mitras.map(x => x.mitra), generatedAt, scope) : '',
    signed: mitras.every(x => !!x.mitra.pdfUrl),
    skipped, // mitra yang punya piutang tapi tidak ada rekap pada cakupan ini
  };
}
