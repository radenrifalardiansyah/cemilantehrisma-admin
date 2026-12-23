#!/usr/bin/env node
// One-time: biaya tambahan per Kirim Stok mitra (Jastip / Biaya Admin / Biaya Lain-lain).
// Disimpan sebagai rincian di consignment_shipments.extra_costs (jsonb array) dan dicatat sebagai Pengeluaran
// (expenses.source_type = 'consignment-shipment') saat pengiriman di-approve. TIDAK mengubah harga titip
// per pcs, subtotal, maupun total nilai titip pengiriman.
// Idempoten (add column if not exists), data lama tetap valid ('[]').
// Usage: node scripts/add-shipment-extra-costs.mjs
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
  await sql`alter table consignment_shipments add column if not exists extra_costs jsonb not null default '[]'::jsonb`;
  console.log('OK  consignment_shipments.extra_costs');
  // Cari cepat pengeluaran otomatis per sumber (sinkron saat edit/hapus Kirim Stok).
  await sql`create index if not exists expenses_source_idx on expenses (source_type, source_id)`;
  console.log('OK  index expenses(source_type, source_id)');
  await sql.end();
}

main().catch(err => { console.error(err); process.exit(1); });
