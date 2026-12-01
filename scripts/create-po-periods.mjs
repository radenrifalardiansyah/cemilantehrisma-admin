#!/usr/bin/env node
// One-time (PO berperiode): tabel `po_periods` + `po_period_items` dan kolom `orders.po_period_id`.
// Hanya SATU periode berstatus 'open' pada satu waktu (indeks unik parsial). Kuota terpakai dihitung
// turunan dari orders.items, bukan disimpan. Idempoten: aman diulang.
// Usage: node scripts/create-po-periods.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import postgres from 'postgres';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadEnvLocal() {
  const envPath = path.join(__dirname, '..', '.env.local');
  const content = readFileSync(envPath, 'utf8');
  for (const line of content.split('\n')) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) process.env[match[1]] ??= match[2].replace(/^"(.*)"$/, '$1');
  }
}

async function main() {
  loadEnvLocal();
  const sql = postgres(process.env.DIRECT_URL, { prepare: false, max: 3 });

  await sql`
    create table if not exists po_periods (
      id text primary key,
      name text not null,
      opens_at timestamptz not null,
      closes_at timestamptz not null,
      status text not null default 'draft' check (status in ('draft','open','closed')),
      pickup_date date null,
      pickup_note text null,
      payment_note text null,
      created_by text null,
      closed_at timestamptz null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )
  `;
  console.log('OK  table po_periods');
  await sql`create unique index if not exists po_periods_one_open on po_periods ((true)) where status = 'open'`;
  console.log('OK  index po_periods_one_open');

  await sql`
    create table if not exists po_period_items (
      id text primary key,
      period_id text not null references po_periods(id) on delete cascade,
      product_id text not null,
      quota integer not null check (quota >= 0),
      price_override numeric null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      unique (period_id, product_id)
    )
  `;
  console.log('OK  table po_period_items');

  await sql`alter table orders add column if not exists po_period_id text null`;
  console.log('OK  column orders.po_period_id');
  await sql`create index if not exists orders_po_period_id_idx on orders (po_period_id)`;
  console.log('OK  index orders_po_period_id_idx');

  await sql.end();
  process.exit(0);
}

main().catch(async (err) => {
  console.error('GAGAL:', err.message);
  process.exit(1);
});
