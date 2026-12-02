#!/usr/bin/env node
// One-time (Sumber Modal): dua catatan modal penyeimbang tanpa dompet (Sindy, Uang Pribadi) dari skrip penetapan data lama tadinya
// bertanda is_adjustment = false, sehingga terhitung sebagai "Belum Ditentukan (transaksi lama)" di Dompet, ikut saldo gabungan
// Laporan Keuangan, dan menaikkan Total Modal analitik. Catatan ini murni penyeimbang pembukuan (seperti "Nolkan Saldo"), jadi
// ditandai is_adjustment = true: keluar dari dompet/laporan kas/analitik, tetapi tetap dihitung di sumbernya (source_id terisi).
// JALANKAN SETELAH kode yang menghitung penyesuaian bersumber ter-deploy (kalau tidak, sisa sumber tampil minus sementara).
// Usage:
//   node scripts/fix-capital-balancing-entries.mjs           # dry-run
//   node scripts/fix-capital-balancing-entries.mjs --apply   # menulis
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import postgres from 'postgres';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const NOTES = [
  'Penyesuaian modal Sindy: disamakan dengan pengembalian (tanpa dompet, tidak memengaruhi saldo dompet)',
  'Penyesuaian modal Uang Pribadi: disamakan dengan pelunasan (tanpa dompet, tidak memengaruhi saldo dompet)',
];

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
    const rows = await sql`select id, amount, note, is_adjustment, wallet_id, source_id from capital_entries where note in ${sql(NOTES)} and wallet_id is null`;
    for (const r of rows) console.log(`${Number(r.amount)} | adjustment=${r.is_adjustment} | source=${r.source_id} | ${r.note}`);
    const todo = rows.filter(r => !r.is_adjustment);
    console.log(`\n${rows.length} catatan ditemukan, ${todo.length} perlu ditandai penyeimbang.`);
    if (!apply) { console.log('DRY-RUN: tidak ada yang ditulis. Tambahkan --apply untuk menerapkan.'); return; }
    for (const r of todo) await sql`update capital_entries set is_adjustment = true, updated_at = now() where id = ${r.id}`;
    console.log(`Selesai: ${todo.length} catatan ditandai penyeimbang.`);
  } finally {
    await sql.end();
  }
}

main().catch(err => { console.error(err.message ?? err); process.exit(1); });
