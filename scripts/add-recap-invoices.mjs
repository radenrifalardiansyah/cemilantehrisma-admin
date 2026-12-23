#!/usr/bin/env node
// One-time: status "Ditagihkan" untuk Rekap Harian mitra yang belum lunas.
// - consignment_invoices: satu invoice tagihan per mitra (nomor invoice unik, tanggal tagih, catatan, periode opsional).
// - consignment_recaps.invoice_id: rekap yang masuk invoice tsb. Null = belum ditagih.
// Status bayar (belum_lunas/sebagian/lunas) TIDAK berubah; ini penanda terpisah. Saldo/laporan tidak tersentuh.
// Idempoten. Usage: node scripts/add-recap-invoices.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import postgres from 'postgres';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadEnvLocal() {
  const content = readFileSync(path.join(__dirname, '..', '.env.local'), 'utf8');
  for (const line of content.split('\n')) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) process.env[match[1]] ??= match[2].replace(/^"(.*)"$/, '$1');
  }
}

async function main() {
  loadEnvLocal();
  const sql = postgres(process.env.DIRECT_URL, { prepare: false, max: 1 });
  await sql.begin(async tx => {
    await tx`
      create table if not exists consignment_invoices (
        id text primary key,
        invoice_no text not null,
        location_id text not null references consignment_locations(id),
        location_name text not null default '',
        billed_date date not null,
        note text not null default '',
        period_from date,
        period_to date,
        created_by text,
        created_at timestamptz not null default now(),
        updated_at timestamptz
      )
    `;
    await tx`create unique index if not exists consignment_invoices_no_uq on consignment_invoices (lower(invoice_no))`;
    await tx`create index if not exists consignment_invoices_location_idx on consignment_invoices (location_id)`;
    await tx`alter table consignment_recaps add column if not exists invoice_id text references consignment_invoices(id) on delete set null`;
    await tx`create index if not exists consignment_recaps_invoice_idx on consignment_recaps (invoice_id)`;
  });
  console.log('OK  consignment_invoices + consignment_recaps.invoice_id');
  await sql.end();
}

main().catch(err => { console.error(err); process.exit(1); });
