#!/usr/bin/env node
// One-time (Sumber Modal): menetapkan sumber ke catatan Modal & Prive LAMA berdasarkan isi catatannya.
// Hanya menyentuh entri non-penyesuaian yang source_id-nya masih kosong. Entri yang catatannya tidak
// menyebut sumber tertentu masuk ke sumber "Modal Usaha" (modal umum + pemakaian pribadi).
// Melewati aturan "sisa tidak boleh minus" (data lama memang ada yang minus); aturan itu berlaku untuk entri baru.
// Usage:
//   node scripts/assign-capital-sources-legacy.mjs            # dry-run: hanya mencetak hasil (tidak menulis)
//   node scripts/assign-capital-sources-legacy.mjs --apply    # menulis (butuh tabel capital_sources dari scripts/add-capital-sources.mjs)
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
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

const GENERAL = 'Modal Usaha';
// Sindy dikembalikan Rp302.500 padahal tidak ada modalnya yang tercatat. Atas keputusan pemilik, modal Sindy "disamakan" dengan
// pengembalian (sisa 0) lewat SATU catatan modal tanpa dompet (wallet_id null): tidak mengubah saldo dompet mana pun.
const SINDY_NOTE = 'Penyesuaian modal Sindy: disamakan dengan pengembalian (tanpa dompet, tidak memengaruhi saldo dompet)';
const SINDY_DATE = '2026-10-10';
// Modal Usaha dikembalikan lebih banyak dari modalnya: kelebihannya dibayarkan ke "Uang Pribadi" (keputusan pemilik) dengan MEMECAH
// satu catatan prive pemakaian pribadi (dompet, tanggal, dan total prive tetap sama; hanya sebagian pindah sumber). Modal Uang Pribadi
// yang lalu minus disamakan dengan satu catatan modal tanpa dompet.
const SPLIT_NOTE_SUFFIX = ' (dipecah: pelunasan Uang Pribadi)';
const PRIBADI = 'Uang Pribadi';
const PRIBADI_NOTE = 'Penyesuaian modal Uang Pribadi: disamakan dengan pelunasan (tanpa dompet, tidak memengaruhi saldo dompet)';
const PRIBADI_DATE = '2026-09-23';

/** Aturan berurutan (yang pertama cocok menang). Murni: dipakai juga untuk dry-run. */
export function classify(note) {
  const n = (note ?? '').toLowerCase();
  if (/mamah santi/.test(n)) return 'Mamah Santi';
  if (/dana darurat|uang darurat/.test(n)) return 'Dana Darurat';
  if (/uang dapur/.test(n)) return 'Uang Dapur';
  if (/dari uang pribadi/.test(n)) return 'Uang Pribadi';
  if (/aisha|200\.000 berarti/.test(n)) return 'Aisha';
  if (/sindy/.test(n)) return 'Sindy';
  return GENERAL;
}

async function main() {
  const apply = process.argv.includes('--apply');
  loadEnvLocal();
  const sql = postgres(process.env.DIRECT_URL, { prepare: false, max: 3 });
  try {
    // Dry-run boleh dijalankan sebelum migrasi (kolom source_id belum ada): semua entri dianggap belum bersumber.
    const [col] = await sql`select 1 as ok from information_schema.columns where table_name = 'capital_entries' and column_name = 'source_id'`;
    if (apply && !col) throw new Error('Kolom capital_entries.source_id belum ada. Jalankan scripts/add-capital-sources.mjs dulu.');
    const rows = col
      ? await sql`select id, type, amount, date, note, wallet_id from capital_entries where is_adjustment = false and source_id is null order by date, created_at`
      : await sql`select id, type, amount, date, note, wallet_id from capital_entries where is_adjustment = false order by date, created_at`;
    const totals = new Map();
    for (const r of rows) {
      const src = classify(r.note);
      const t = totals.get(src) ?? { modal: 0, prive: 0, count: 0 };
      t[r.type === 'prive' ? 'prive' : 'modal'] += Number(r.amount); t.count++;
      totals.set(src, t);
      console.log(`${r.date} | ${r.type.padEnd(5)} | ${String(Number(r.amount)).padStart(9)} | ${src.padEnd(12)} | ${JSON.stringify(r.note)}`);
    }
    console.log('\nRingkasan per sumber (modal / prive / sisa / jumlah catatan):');
    for (const [src, t] of totals) console.log(`- ${src}: ${t.modal} / ${t.prive} / ${t.modal - t.prive} / ${t.count}`);
    const sindy = totals.get('Sindy');
    const sindyGap = sindy ? sindy.prive - sindy.modal : 0;
    if (sindyGap > 0) console.log(`\nTambahan: 1 catatan modal Sindy Rp${sindyGap} (${SINDY_DATE}, tanpa dompet) agar sisa Sindy = 0.`);

    // Kelebihan pengembalian Modal Usaha -> pecah satu prive pemakaian pribadi (terbesar yang cukup) ke Uang Pribadi.
    const general = totals.get(GENERAL);
    const overage = general ? Math.max(0, general.prive - general.modal) : 0;
    const splitRow = overage > 0
      ? rows.filter(r => r.type === 'prive' && classify(r.note) === GENERAL && /pribadi/i.test(r.note ?? '') && Number(r.amount) >= overage)
          .sort((a, b) => Number(b.amount) - Number(a.amount))[0] ?? null
      : null;
    let pribadiGap = 0;
    if (overage > 0 && !splitRow) console.log(`\nPERINGATAN: tidak ada catatan prive pemakaian pribadi >= Rp${overage} untuk dipecah; kelebihan Modal Usaha dibiarkan.`);
    if (splitRow) {
      const pr = totals.get(PRIBADI) ?? { modal: 0, prive: 0, count: 0 };
      pribadiGap = Math.max(0, pr.prive + overage - pr.modal);
      console.log(`\nPecah: catatan ${splitRow.date} prive ${Number(splitRow.amount)} ${JSON.stringify(splitRow.note)} -> tetap ${Number(splitRow.amount) - overage} di ${GENERAL} + ${overage} ke ${PRIBADI}.`);
      if (pribadiGap > 0) console.log(`Tambahan: 1 catatan modal ${PRIBADI} Rp${pribadiGap} (${PRIBADI_DATE}, tanpa dompet) agar sisa ${PRIBADI} = 0.`);
      general.prive -= overage; pr.prive += overage; totals.set(PRIBADI, pr);
      const after = { ...pr, modal: pr.modal + pribadiGap };
      console.log(`\nSetelah penyesuaian: ${GENERAL} sisa ${general.modal - general.prive}; ${PRIBADI} sisa ${after.modal - after.prive}; Sindy sisa ${sindy ? sindy.modal + sindyGap - sindy.prive : 0}.`);
    }
    if (!apply) { console.log('\nDRY-RUN: tidak ada yang ditulis. Tambahkan --apply untuk menerapkan.'); return; }

    const ids = new Map();
    await sql.begin(async tx => {
      for (const name of totals.keys()) {
        const [ex] = await tx`select id from capital_sources where lower(name) = lower(${name})`;
        if (ex) { ids.set(name, ex.id); continue; }
        const id = randomUUID();
        await tx`insert into capital_sources (id, name, sort_order) values (${id}, ${name}, (select coalesce(max(sort_order), 0) + 1 from capital_sources))`;
        ids.set(name, id);
      }
      for (const r of rows) {
        await tx`update capital_entries set source_id = ${ids.get(classify(r.note))}, updated_at = now() where id = ${r.id} and source_id is null and is_adjustment = false`;
      }
    });
    if (splitRow) {
      await sql.begin(async tx => {
        const [dup] = await tx`select 1 as ok from capital_entries where note = ${(splitRow.note ?? '') + SPLIT_NOTE_SUFFIX}`;
        if (dup) { console.log('Pemecahan prive sudah ada, dilewati.'); return; }
        const rest = Number(splitRow.amount) - overage;
        await tx`update capital_entries set amount = ${rest}, updated_at = now() where id = ${splitRow.id}`;
        await tx`
          insert into capital_entries (id, type, amount, date, note, wallet_id, is_adjustment, source_id, created_at, updated_at)
          values (${randomUUID()}, 'prive', ${overage}, ${splitRow.date}, ${(splitRow.note ?? '') + SPLIT_NOTE_SUFFIX}, ${splitRow.wallet_id}, false, ${ids.get(PRIBADI)}, now(), now())`;
        console.log(`Prive dipecah: ${rest} tetap di ${GENERAL}, ${overage} ke ${PRIBADI}.`);
        if (pribadiGap > 0) {
          await tx`
            insert into capital_entries (id, type, amount, date, note, wallet_id, is_adjustment, source_id, created_at, updated_at)
            values (${randomUUID()}, 'modal', ${pribadiGap}, ${PRIBADI_DATE}, ${PRIBADI_NOTE}, null, false, ${ids.get(PRIBADI)}, now(), now())`;
          console.log(`Catatan modal ${PRIBADI} Rp${pribadiGap} ditambahkan (tanpa dompet).`);
        }
      });
    }
    if (sindyGap > 0) {
      await sql.begin(async tx => {
        const [dup] = await tx`select 1 as ok from capital_entries where note = ${SINDY_NOTE}`;
        if (dup) { console.log('Catatan penyesuaian Sindy sudah ada, dilewati.'); return; }
        await tx`
          insert into capital_entries (id, type, amount, date, note, wallet_id, is_adjustment, source_id, created_at, updated_at)
          values (${randomUUID()}, 'modal', ${sindyGap}, ${SINDY_DATE}, ${SINDY_NOTE}, null, false, ${ids.get('Sindy')}, now(), now())`;
        console.log(`Catatan modal Sindy Rp${sindyGap} ditambahkan (tanpa dompet).`);
      });
    }
    console.log(`\nSelesai: ${rows.length} catatan ditetapkan sumbernya.`);
  } finally {
    await sql.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(err => { console.error(err); process.exit(1); });
