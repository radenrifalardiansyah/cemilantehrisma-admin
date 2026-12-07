import { legacyPdfBlocked } from '@/lib/signed-pdf-link';
import { NextRequest, NextResponse } from 'next/server';
import { unstable_cache } from 'next/cache';
import React from 'react';
import { renderToBuffer } from '@react-pdf/renderer';
import { getDb } from '@/lib/firebase-admin';
import { getSql } from '@/lib/db';
import { getSettings } from '@/lib/settings-pg';
import { isApprovedShipment } from '@/lib/shipment-status';
import { rowToShipment, type ShipmentRow } from '@/lib/shipments-pg';
import ShipmentNotePDF, { type ShipmentNoteData, type StoreHeader } from '@/lib/pdf/ShipmentNotePDF';
import { shipmentPdfTag } from '@/lib/pdf/shipmentPdfTag';

// Rute publik (tanpa x-admin-auth) — link nota ini dibuka langsung oleh mitra dari WhatsApp.
export const runtime = 'nodejs';

function formatDate(seconds?: number) {
  if (!seconds) return '–';
  return new Date(seconds * 1000).toLocaleDateString('id-ID', {
    timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

// Logo tersimpan sebagai URL ke /api/img/{id} (bytes di Firestore). Server-side render
// tidak boleh fetch balik ke domainnya sendiri lewat HTTP — bisa gagal (cold start/DNS)
// dan @react-pdf menelan error itu diam-diam, jadi kotak logo tampil kosong. Ambil langsung
// dari Firestore dan ubah jadi data URI supaya tidak butuh network round-trip.
async function resolveLogoDataUri(db: ReturnType<typeof getDb>, logoUrl?: string) {
  if (!logoUrl) return undefined;
  const match = logoUrl.match(/\/api\/img\/([^/?#]+)/);
  if (!match) return logoUrl;
  const doc = await db.collection('images').doc(match[1]).get();
  if (!doc.exists) return undefined;
  const { data, contentType } = doc.data() as { data: Buffer; contentType?: string };
  return `data:${contentType || 'image/jpeg'};base64,${Buffer.from(data).toString('base64')}`;
}

// Public link opened repeatedly from WhatsApp — a shipment's items/date never change once
// created, so re-reading Firestore + re-rendering the PDF on every open is wasted work.
// Cached per shipment id for an hour; dibuat ulang tiap request (bukan module-scope) supaya
// tag-nya bisa disisipi id — revalidateTag(shipmentPdfTag(id)) dipanggil saat shipment
// diedit/dihapus, dan revalidateTag('settings') saat pengaturan toko (logo/ttd/alamat) berubah.
// printedAt jadi ikut ke-cache — nunjukkin kapan PDF ini terakhir di-render, bukan kapan
// linknya dibuka — sama seperti nota yang didownload manual dari tab konsinyasi.
// Hasil "tidak ada / belum approved" TIDAK boleh ikut ter-cache (404 basi sampai TTL 1 jam): ia dilempar
// sebagai error — unstable_cache tidak menyimpan hasil yang melempar — lalu GET mengubahnya jadi 404.
const PDF_NOT_FOUND = 'SHIPMENT_PDF_NOT_FOUND';
class ShipmentPdfNotFound extends Error { constructor() { super(PDF_NOT_FOUND); } }

function renderShipmentPdf(id: string) {
  return unstable_cache(
    async (): Promise<string> => {
      const db = getDb();
      const sql = getSql();
      const [shipmentRow] = await sql<ShipmentRow[]>`select * from consignment_shipments where id = ${id}`;
      if (!shipmentRow) throw new ShipmentPdfNotFound();
      const shipment = rowToShipment(shipmentRow);
      // Rute publik: nota hanya untuk pengiriman yang sudah di-approve (draft/ditolak = 404).
      if (!isApprovedShipment(shipment)) throw new ShipmentPdfNotFound();

      const [locationRows, settingsRaw] = await Promise.all([
        shipment.locationId
          ? sql<{ code: string | null; contact_name: string | null; contact_phone: string | null; address: string | null }[]>`
              select code, contact_name, contact_phone, address from consignment_locations where id = ${shipment.locationId}
            `
          : Promise.resolve([]),
        getSettings(),
      ]);
      const locationRow = locationRows[0];
      const location = locationRow
        ? { code: locationRow.code, contactName: locationRow.contact_name, contactPhone: locationRow.contact_phone, address: locationRow.address }
        : null;
      const settings = settingsRaw as {
        storeName?: string; storeTagline?: string; ownerName?: string;
        ownerSignature?: string; ownerStamp?: string; address?: string; city?: string;
        whatsapp?: string; logo?: string;
      };

      const items = shipment.items as ShipmentNoteData['items'];
      const total = items.reduce((sum, it) => sum + it.subtotal, 0);

      const store: StoreHeader = {
        name: settings.storeName?.trim() || 'Cemilan Teh Risma',
        tagline: settings.storeTagline?.trim() || undefined,
        ownerName: settings.ownerName?.trim() || undefined,
        ownerSignature: await resolveLogoDataUri(db, settings.ownerSignature),
        ownerStamp: await resolveLogoDataUri(db, settings.ownerStamp),
        address: [settings.address, settings.city].filter(Boolean).join(', ') || undefined,
        phone: settings.whatsapp?.trim() || undefined,
        logo: await resolveLogoDataUri(db, settings.logo),
      };

      const data: ShipmentNoteData = {
        locationName: shipment.locationName ?? '',
        locationCode: location?.code || undefined,
        contactName: location?.contactName || undefined,
        contactPhone: location?.contactPhone || undefined,
        address: location?.address || undefined,
        warehouseName: shipment.warehouseName || undefined,
        date: formatDate(shipment.createdAt?.seconds),
        printedAt: new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
        docNo: `KRM-${id.slice(-6).toUpperCase()}`,
        note: shipment.note || undefined,
        items,
        total,
      };

      const buffer = await renderToBuffer(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        React.createElement(ShipmentNotePDF, { data, store }) as any,
      );
      // unstable_cache serializes the return value through JSON — a raw Buffer doesn't
      // round-trip cleanly, so it's stored as base64 and decoded back below.
      return buffer.toString('base64');
    },
    ['consignment-shipment-pdf', id],
    { revalidate: 3600, tags: ['settings', shipmentPdfTag(id)] },
  )();
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    if (legacyPdfBlocked(req)) return new NextResponse('Tautan tidak valid.', { status: 404 }); // PDF_LEGACY_LINKS=off: hanya lewat /m bertanda tangan
    const { id } = await params;
    let base64: string;
    try {
      base64 = await renderShipmentPdf(id);
    } catch (err) {
      if (err instanceof ShipmentPdfNotFound || (err instanceof Error && err.message === PDF_NOT_FOUND)) return new NextResponse('Nota tidak ditemukan.', { status: 404 });
      throw err;
    }

    return new NextResponse(new Uint8Array(Buffer.from(base64, 'base64')), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="nota-kirim-${id}.pdf"`,
        // 'public, max-age=3600' bikin Vercel Edge CDN cache seluruh response HTTP ini dan
        // melayani permintaan berikutnya tanpa pernah memanggil fungsi lagi — jadi
        // revalidateTag() di unstable_cache (server-side) tidak pernah kepakai karena
        // fungsinya tidak ke-invoke sama sekali. 'no-store' memaksa tiap request balik ke
        // fungsi; caching kerja beratnya (render + fetch Firestore) tetap ditangani
        // unstable_cache di atas.
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('[consignment/send/pdf]', err);
    return new NextResponse('Gagal membuka nota.', { status: 500 });
  }
}
