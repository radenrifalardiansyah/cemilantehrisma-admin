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
import type { StoreHeader } from '@/lib/pdf/ShipmentNotePDF';
import type { RecapNoteItem } from '@/lib/pdf/RecapNotePDF';
import { buildMitraInvoiceData } from '@/lib/mitra-invoice';

// Render invoice tagihan mitra (PDF) dari data terbaru — dipakai rute invoice per periode
// (/api/consignment/invoice/[locationId]/pdf) dan invoice tersimpan berstatus Ditagihkan
// (/api/consignment/invoices/[id]/pdf). `invoice` = hanya rekap terpilih yang ditagih + nomor/tanggal/catatan.
export async function renderMitraInvoicePdf(opts: {
  locationId: string; from?: string; to?: string;
  invoice?: { no: string; date: string; note?: string; recapIds: string[] };
}): Promise<NextResponse> {
  const { locationId, from, to } = opts;
  const sql = getSql();
  const [loc] = await sql<{ id: string; name: string; code: string | null; contact_name: string | null; contact_phone: string | null; address: string | null }[]>`
    select id, name, code, contact_name, contact_phone, address from consignment_locations where id = ${locationId}
  `;
  if (!loc) return new NextResponse('Invoice tidak ditemukan.', { status: 404 });

  const [shipmentRows, recapRows, transferRows, settingsRaw] = await Promise.all([
    sql<ShipmentRow[]>`select * from consignment_shipments where location_id = ${locationId} and status = ${SHIPMENT_APPROVED}`,
    sql<RecapRow[]>`
      select r.*, coalesce((select sum(p.amount) from consignment_recap_payments p where p.recap_id = r.id and not p.voided), 0) as paid_amount
      from consignment_recaps r where r.location_id = ${locationId}
    `,
    sql<ConsignmentTransferRow[]>`
      select * from consignment_transfers where (from_location_id = ${locationId} or to_location_id = ${locationId}) and status = ${TRANSFER_APPROVED}
    `,
    getSettings(),
  ]);
  const settings = settingsRaw as {
    storeName?: string; storeTagline?: string; ownerName?: string; ownerSignature?: string; ownerStamp?: string;
    address?: string; city?: string; whatsapp?: string; logo?: string;
    storeBankName?: string; storeBankAccountNumber?: string; storeBankAccountHolder?: string;
  };
  const store: StoreHeader = {
    name: settings.storeName?.trim() || 'Cemilan Teh Risma',
    tagline: settings.storeTagline?.trim() || undefined,
    ownerName: settings.ownerName?.trim() || undefined,
    ownerSignature: await resolveImageDataUri(settings.ownerSignature),
    ownerStamp: await resolveImageDataUri(settings.ownerStamp),
    address: [settings.address, settings.city].filter(Boolean).join(', ') || undefined,
    phone: settings.whatsapp?.trim() || undefined,
    logo: await resolveImageDataUri(settings.logo),
  };
  const bankNo = settings.storeBankAccountNumber?.trim();

  const data = buildMitraInvoiceData({
    from, to,
    location: { id: loc.id, name: loc.name, code: loc.code, contactName: loc.contact_name, contactPhone: loc.contact_phone, address: loc.address },
    shipments: shipmentRows.map(rowToShipment),
    transfers: transferRows.map(rowToTransfer),
    recaps: recapRows.map(row => {
      const r = rowToRecap(row);
      return { ...r, items: r.items as RecapNoteItem[] };
    }),
    bank: bankNo ? { name: settings.storeBankName?.trim() || 'Bank', accountNumber: bankNo, accountHolder: settings.storeBankAccountHolder?.trim() || undefined } : undefined,
  });

  const buffer = await renderToBuffer(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    React.createElement(MitraInvoicePDF, { data, store }) as any,
  );
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="invoice-${data.docNo}.pdf"`,
      'Cache-Control': 'public, max-age=0, s-maxage=60', // CDN Vercel menahan 60 dtk: tautan WA dibuka/dipratinjau berulang tidak merender ulang; data tetap segar dalam semenit
    },
  });
}
