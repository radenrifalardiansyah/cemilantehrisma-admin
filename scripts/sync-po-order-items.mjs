#!/usr/bin/env node
// One-time: menyamakan nama/berat item pada pesanan PO yang MASIH BERJALAN (po_period_id terisi, status bukan selesai/dibatalkan)
// dengan data produk saat ini. Pesanan menyimpan salinan nama/berat saat dipesan, jadi bila produk diubah kemudian (mis. berat
// 180 gram -> 150 gram) pesanan yang belum diserahkan perlu disamakan agar daftar siap-produksi akurat.
// Hanya name & weight yang diubah (harga/qty/subtotal TIDAK disentuh). Pesanan selesai/dibatalkan dan pesanan non-PO tidak disentuh
// (itu riwayat yang benar pada waktunya). Format penyimpanan `items` dipertahankan (kolom ini berisi string JSON di jsonb).
// Usage:
//   node scripts/sync-po-order-items.mjs           # dry-run
//   node scripts/sync-po-order-items.mjs --apply   # menulis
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

const parseItems = v => {
  let x = v;
  if (typeof x === 'string') { try { x = JSON.parse(x); } catch { return null; } }
  return Array.isArray(x) ? x : null;
};

async function main() {
  const apply = process.argv.includes('--apply');
  loadEnvLocal();
  const sql = postgres(process.env.DIRECT_URL, { prepare: false, max: 3 });
  try {
    const products = new Map((await sql`select id, name, weight from products`).map(p => [p.id, p]));
    const orders = await sql`
      select id, invoice_no, jsonb_typeof(items) as t, items from orders
      where po_period_id is not null and status not in ('selesai', 'done', 'dibatalkan')
      order by created_at`;
    const changes = [];
    for (const o of orders) {
      const items = parseItems(o.items);
      if (!items) { console.log(`LEWATI ${o.invoice_no}: items tidak terbaca`); continue; }
      let dirty = false;
      const next = items.map(it => {
        const p = products.get(it.productId);
        if (!p) return it;
        const name = p.name, weight = p.weight ?? '';
        if (it.name === name && (it.weight ?? '') === weight) return it;
        console.log(`${o.invoice_no}: "${it.name}" / ${it.weight} -> "${name}" / ${weight}`);
        dirty = true;
        return { ...it, name, weight };
      });
      if (dirty) changes.push({ id: o.id, invoice: o.invoice_no, type: o.t, items: next });
    }
    console.log(`\n${orders.length} pesanan PO berjalan diperiksa, ${changes.length} perlu disamakan.`);
    if (!apply) { console.log('DRY-RUN: tidak ada yang ditulis. Tambahkan --apply untuk menerapkan.'); return; }
    await sql.begin(async tx => {
      for (const c of changes) {
        // pertahankan bentuk penyimpanan asal: string JSON di jsonb, atau array jsonb
        if (c.type === 'string') await tx`update orders set items = to_jsonb(${JSON.stringify(c.items)}::text), updated_at = now() where id = ${c.id}`;
        else await tx`update orders set items = ${tx.json(c.items)}, updated_at = now() where id = ${c.id}`;
      }
    });
    console.log(`Selesai: ${changes.length} pesanan disamakan.`);
  } finally {
    await sql.end();
  }
}

main().catch(err => { console.error(err.message ?? err); process.exit(1); });
