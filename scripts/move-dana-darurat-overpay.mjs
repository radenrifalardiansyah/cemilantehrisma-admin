#!/usr/bin/env node
// One-time (Sumber Modal): kelebihan pengembalian sebuah sumber (prive > modal) dipindahkan sebagai pembayaran ke sumber lain
// atas keputusan pemilik. Caranya MEMECAH satu catatan prive sumber asal (terkecil yang cukup): dompet, tanggal, dan total prive
// tetap sama; hanya bagian kelebihannya pindah sumber. Idempoten (penanda catatan). Tidak mengubah saldo dompet.
// Dipakai: Dana Darurat -> Uang Dapur (bawaan), lalu Uang Dapur -> Aisha.
// Usage:
//   node scripts/move-dana-darurat-overpay.mjs [--from "Dana Darurat"] [--to "Uang Dapur"]            # dry-run
//   node scripts/move-dana-darurat-overpay.mjs [--from "Uang Dapur"] [--to "Aisha"] --apply            # menulis
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import postgres from 'postgres';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback; };
const FROM = arg('--from', 'Dana Darurat');
const TO = arg('--to', 'Uang Dapur');
const SUFFIX = ` (dipecah: pembayaran ${TO})`;

function loadEnvLocal() {
  const content = readFileSync(path.join(__dirname, '..', '.env.local'), 'utf8');
  for (const line of content.split('\n')) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) process.env[match[1]] ??= match[2].replace(/^"(.*)"$/, '$1');
  }
}

async function main() {
  const apply = process.argv.includes('--apply');
  loadEnvLocal();
  const sql = postgres(process.env.DIRECT_URL, { prepare: false, max: 3 });
  try {
    const [from] = await sql`select id from capital_sources where lower(name) = lower(${FROM})`;
    const [to] = await sql`select id from capital_sources where lower(name) = lower(${TO})`;
    if (!from || !to) throw new Error(`Sumber ${FROM}/${TO} belum ada.`);

    const [t] = await sql`
      select coalesce(sum(amount) filter (where type = 'modal'), 0)::bigint as modal,
             coalesce(sum(amount) filter (where type = 'prive'), 0)::bigint as prive
      from capital_entries where source_id = ${from.id} and not is_adjustment`;
    const overage = Number(t.prive) - Number(t.modal);
    console.log(`${FROM}: modal ${Number(t.modal)}, dikembalikan ${Number(t.prive)}, kelebihan ${overage}`);
    if (overage <= 0) { console.log('Tidak ada kelebihan: tidak ada yang dipindahkan.'); return; }

    const cands = await sql`
      select id, amount, date, note, wallet_id from capital_entries
      where source_id = ${from.id} and type = 'prive' and not is_adjustment and amount >= ${overage}
      order by amount asc, date asc limit 1`;
    const row = cands[0];
    if (!row) throw new Error(`Tidak ada satu catatan prive ${FROM} >= ${overage} untuk dipecah.`);
    const rest = Number(row.amount) - overage;
    console.log(`Pecah: ${row.date} prive ${Number(row.amount)} ${JSON.stringify(row.note)} -> tetap ${rest} di ${FROM} + ${overage} ke ${TO}.`);

    const [u] = await sql`
      select coalesce(sum(amount) filter (where type = 'modal'), 0)::bigint as modal,
             coalesce(sum(amount) filter (where type = 'prive'), 0)::bigint as prive
      from capital_entries where source_id = ${to.id} and not is_adjustment`;
    console.log(`Setelah: ${FROM} sisa ${Number(t.modal) - (Number(t.prive) - overage)}; ${TO} sisa ${Number(u.modal) - (Number(u.prive) + overage)}.`);

    if (!apply) { console.log('\nDRY-RUN: tidak ada yang ditulis. Tambahkan --apply untuk menerapkan.'); return; }
    await sql.begin(async tx => {
      const marker = (row.note ?? '') + SUFFIX;
      const [dup] = await tx`select 1 as ok from capital_entries where note = ${marker}`;
      if (dup) { console.log('Pemecahan sudah ada, dilewati.'); return; }
      await tx`update capital_entries set amount = ${rest}, updated_at = now() where id = ${row.id}`;
      await tx`
        insert into capital_entries (id, type, amount, date, note, wallet_id, is_adjustment, source_id, created_at, updated_at)
        values (${randomUUID()}, 'prive', ${overage}, ${row.date}, ${marker}, ${row.wallet_id}, false, ${to.id}, now(), now())`;
      console.log(`Selesai: ${rest} tetap di ${FROM}, ${overage} dipindah ke ${TO}.`);
    });
  } finally {
    await sql.end();
  }
}

main().catch(err => { console.error(err.message ?? err); process.exit(1); });
