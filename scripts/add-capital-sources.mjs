#!/usr/bin/env node
// One-time (Sumber Modal): tabel `capital_sources` (daftar sumber modal yang dikelola) dan kolom
// `capital_entries.source_id`. Tanpa FK keras (pola proyek ini: cek di aplikasi). Sisa per sumber
// dihitung turunan dari capital_entries, tidak disimpan. Seed "Dana Darurat" & "Uang Pribadi".
// Idempoten: aman diulang.
// Usage: node scripts/add-capital-sources.mjs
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
    create table if not exists capital_sources (
      id text primary key,
      name text not null,
      sort_order integer not null default 0,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )
  `;
  console.log('OK  table capital_sources');
  await sql`create unique index if not exists capital_sources_name_lower on capital_sources (lower(name))`;
  console.log('OK  index capital_sources_name_lower');

  await sql`alter table capital_entries add column if not exists source_id text null`;
  console.log('OK  column capital_entries.source_id');
  await sql`create index if not exists capital_entries_source_id_idx on capital_entries (source_id)`;
  console.log('OK  index capital_entries_source_id_idx');

  // Seed: id tetap supaya idempoten; nama unik (lower) juga menahan duplikat bila sudah dibuat manual.
  await sql`
    insert into capital_sources (id, name, sort_order) values
      ('capital-source-dana-darurat', 'Dana Darurat', 1),
      ('capital-source-uang-pribadi', 'Uang Pribadi', 2)
    on conflict do nothing
  `;
  console.log('OK  seed Dana Darurat & Uang Pribadi');

  await sql.end();
  process.exit(0);
}

main().catch(async (err) => {
  console.error('GAGAL:', err.message);
  process.exit(1);
});
