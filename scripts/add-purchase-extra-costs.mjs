#!/usr/bin/env node
// One-time: biaya tambahan (Biaya Admin / Biaya Lain-lain) di Bahan Baku > Pembelian & Daftar Belanja.
//  1. material_purchases.extra_costs (jsonb array) = rincian biaya pembelian; tiap baris dicatat sebagai Pengeluaran
//     (expenses.source_type = 'material-purchase-cost'). TIDAK mengubah total pembelian, hutang, maupun harga rata-rata bahan.
//  2. material_shopping_costs = RENCANA biaya per daftar belanja (kunci = tanggal + supplier). Belum memotong dompet;
//     dipindah ke pembelian saat daftar diproses.
//  3. material_shopping_items.po_id = asal Purchase Order untuk item yang diambil lewat "Ambil dari PO".
// Idempoten dan hanya menambah (data lama tetap valid). Jalankan SEBELUM deploy kodenya.
// Usage: node scripts/add-purchase-extra-costs.mjs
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
    await tx`alter table material_purchases add column if not exists extra_costs jsonb not null default '[]'::jsonb`;
    await tx`
      create table if not exists material_shopping_costs (
        key text primary key,
        shopping_date text not null,
        extra_costs jsonb not null default '[]'::jsonb,
        updated_at timestamptz not null default now()
      )
    `;
    await tx`create index if not exists material_shopping_costs_date_idx on material_shopping_costs (shopping_date)`;
    await tx`alter table material_shopping_items add column if not exists po_id text`;
    await tx`create index if not exists material_shopping_po_idx on material_shopping_items (po_id) where po_id is not null`;
    await tx`create index if not exists expenses_source_idx on expenses (source_type, source_id)`;
  });
  console.log('OK  material_purchases.extra_costs, tabel material_shopping_costs, material_shopping_items.po_id');
  await sql.end();
}

main().catch(err => { console.error('GAGAL:', err.message); process.exit(1); });
