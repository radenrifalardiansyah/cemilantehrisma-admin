#!/usr/bin/env node
// One-time (PO berperiode): menu "PO Berperiode" sebagai saudara menu Pesanan (modul & induk yang sama) + hak akses
// 'po-periods'. Role yang punya akses Pesanan (orders) mendapat aksi yang sama persis (view/create/edit/delete).
// Role yang sudah punya key 'po-periods' dilewati (tidak ditimpa). Tidak menyentuh menu lain. Aman diulang. Jalankan SETELAH scripts/create-po-periods.mjs.
// Usage: node scripts/add-po-periods-menu.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import postgres from 'postgres';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
for (const line of readFileSync(path.join(__dirname, '..', '.env.local'), 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] ??= m[2].replace(/^"(.*)"$/, '$1');
}
const sql = postgres(process.env.DIRECT_URL, { prepare: false, max: 1 });

await sql.begin(async tx => {
  const [orders] = await tx`select id, module_id, parent_id, "order" from menus where feature_key = 'orders' order by "order" limit 1 for update`;
  if (!orders) throw new Error("menu Pesanan (feature_key 'orders') tidak ada");
  await tx`
    insert into menus (id, module_id, parent_id, feature_key, label, icon, "order", is_active, created_at, updated_at)
    values ('po-periods', ${orders.module_id}, ${orders.parent_id}, 'po-periods', 'PO Berperiode', 'CalendarClock', ${(orders.order ?? 0) + 1}, true, now(), now())
    on conflict (id) do update set parent_id = excluded.parent_id, module_id = excluded.module_id, label = excluded.label, icon = excluded.icon, updated_at = now()
  `;
  console.log('OK  menu: PO Berperiode (sebelah Pesanan)');

  const roles = await tx`select role, permissions from role_permissions for update`;
  for (const r of roles) {
    const perms = typeof r.permissions === 'string' ? JSON.parse(r.permissions) : r.permissions;
    const o = perms?.orders;
    if (!o?.view) continue;
    // Jangan menimpa penyesuaian manual: role yang sudah punya key 'po-periods' dilewati.
    if (perms['po-periods'] !== undefined) { console.log(`--  hak akses ${r.role}: sudah ada, dilewati`); continue; }
    perms['po-periods'] = {
      view: true,
      ...(o.create ? { create: true } : {}),
      ...(o.edit ? { edit: true } : {}),
      ...(o.delete ? { delete: true } : {}),
    };
    await tx`update role_permissions set permissions = ${JSON.stringify(perms)}::jsonb, updated_at = now() where role = ${r.role}`;
    console.log(`OK  hak akses ${r.role}: ${JSON.stringify(perms['po-periods'])}`);
  }
});
await sql.end();
