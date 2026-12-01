import { beforeEach, describe, expect, it, vi } from 'vitest';
import ExcelJS from 'exceljs';

// Kasus tepi route /api/po-periods (review QA) dengan DB palsu (cocokkan teks SQL). Tes yang GAGAL menandai
// celah nyata (lihat laporan review); jangan di-skip. Tidak membuktikan penguncian/indeks Postgres sungguhan.

const st = vi.hoisted(() => ({
  period: null as Record<string, unknown> | null,
  other: null as { name: string } | null,
  items: [] as Record<string, unknown>[],
  used: [] as { product_id: string; used: string }[],
  orders: [] as Record<string, unknown>[],
  orderCount: 0,
  itemCount: 1,
  queries: [] as string[],
}));

vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));
vi.mock('next/server', () => ({ NextRequest: class {}, after: (fn: () => void) => fn() }));
vi.mock('@/lib/rbac', () => ({ requirePermission: async () => ({ username: 'admin', role: 'admin' }) }));
vi.mock('@/lib/revalidate', () => ({ revalidateStorefront: vi.fn() }));
vi.mock('@/lib/db', () => {
  const tx = (strings: TemplateStringsArray | unknown[]) => {
    if (!(strings as { raw?: unknown }).raw) return { helper: strings };
    const text = (strings as unknown as string[]).join('?').replace(/\s+/g, ' ').trim();
    st.queries.push(text);
    if (text.includes('from po_periods p where p.id = ?')) return Promise.resolve(st.period ? [st.period] : []);
    if (text.includes("from po_periods where status = 'open'")) return Promise.resolve(st.other ? [st.other] : []);
    if (text.includes('select count(*)::int as n from po_period_items')) return Promise.resolve([{ n: st.itemCount }]);
    if (text.includes('from po_period_items')) return Promise.resolve(st.items);
    if (text.includes('jsonb_array_elements')) return Promise.resolve(st.used);
    if (text.includes('select count(*)::int as n from orders')) return Promise.resolve([{ n: st.orderCount }]);
    if (text.startsWith('select * from orders where po_period_id')) return Promise.resolve(st.orders);
    if (text.includes('from products where id in')) return Promise.resolve([{ id: 'a', name: '=HYPERLINK("http://x")', stock_qty: '3', price: '15000', weight: '' }]);
    return Promise.resolve([]);
  };
  const sql = Object.assign(tx, { begin: async (cb: (t: unknown) => unknown) => cb(tx) });
  return { getSql: () => sql, parseJsonb: (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v) };
});

import { DELETE, PUT } from './[id]/route';
import { POST as reopenPost } from './[id]/reopen/route';
import { GET as exportGet } from './[id]/export/route';

const ctx = { params: Promise.resolve({ id: 'p1' }) };
const R = (b?: unknown) => ({ json: async () => b, url: 'http://x/api' }) as never;
const P = (over: Record<string, unknown> = {}) => ({
  id: 'p1', name: 'PO Desember', status: 'open', effective_open: true, opens_at: new Date('2026-11-30'), closes_at: new Date('2027-01-01'),
  pickup_date: null, pickup_note: null, payment_note: null, created_by: 'a', closed_at: null, created_at: new Date(), updated_at: new Date(), ...over,
});

beforeEach(() => {
  st.period = P(); st.other = null; st.orderCount = 0; st.itemCount = 1; st.used = []; st.queries = []; st.orders = [];
  st.items = [{ id: 'i1', period_id: 'p1', product_id: 'a', quota: 10, price_override: null }];
});

describe('periode tertutup yang closes_at-nya sudah lewat (keputusan pemilik: reopen WAJIB body closesAt)', () => {
  const stale = () => P({ status: 'closed', effective_open: false, closes_at: new Date('2020-01-01T00:00:00Z'), opens_at: new Date('2019-12-01T00:00:00Z') });
  it('jalan keluar: reopen dengan closesAt baru berhasil, closes_at diperbarui dan status open dalam satu UPDATE', async () => {
    st.period = stale();
    const res = await reopenPost(R({ closesAt: '2099-01-01T00:00:00Z' }), ctx);
    expect(res.status).toBe(200);
    expect(st.queries.some(q => q.startsWith("update po_periods set status = 'open', closes_at = ?"))).toBe(true);
  });
  it('reopen TANPA body pada closes_at yang sudah lewat = 400 dan tidak ada UPDATE', async () => {
    st.period = stale();
    const res = await reopenPost(R(), ctx);
    expect(res.status).toBe(400);
    expect(st.queries.some(q => q.startsWith('update po_periods'))).toBe(false);
  });
  it('closesAt di masa lalu atau sebelum opens_at = 400; closesAt sampah = 400', async () => {
    st.period = stale();
    expect((await reopenPost(R({ closesAt: '2021-01-01T00:00:00Z' }), ctx)).status).toBe(400);
    expect((await reopenPost(R({ closesAt: 'bukan-tanggal' }), ctx)).status).toBe(400);
  });
  it('PUT pada periode closed tetap 409 (jalan keluar hanya lewat reopen)', async () => {
    st.period = stale();
    expect((await PUT(R({ closesAt: '2099-01-01T00:00:00Z' }), ctx)).status).toBe(409);
  });
  it('reopen periode closed yang closes_at-nya masih di depan berhasil tanpa body', async () => {
    st.period = P({ status: 'closed', effective_open: false });
    expect((await reopenPost(R(), ctx)).status).toBe(200);
  });
  it('reopen ditolak 409 bila periode lain open, walau closesAt valid', async () => {
    st.period = stale(); st.other = { name: 'PO Lain' };
    const res = await reopenPost(R({ closesAt: '2099-01-01T00:00:00Z' }), ctx);
    expect(res.status).toBe(409);
  });
});

describe('DELETE periode yang tidak ada', () => {
  it('mengembalikan 404 (bukan 200 ok)', async () => {
    st.period = null;
    const res = await DELETE(R(), ctx);
    expect(res.status).toBe(404);
  });
});

describe('PUT periode', () => {
  it('menghapus SEMUA produk dari periode open tanpa pesanan: produk terhapus dan periode tetap open tanpa item (dicatat)', async () => {
    const res = await PUT(R({ items: [] }), ctx);
    expect(res.status).toBe(200);
    expect(st.queries.some(q => q.startsWith('delete from po_period_items'))).toBe(true);
  });
  it('kuota tepat sama dengan terpakai diterima, terpakai + 1 sebagai kuota baru juga; kuota = terpakai - 1 ditolak', async () => {
    st.used = [{ product_id: 'a', used: '7' }];
    expect((await PUT(R({ items: [{ productId: 'a', quota: 7 }] }), ctx)).status).toBe(200);
    expect((await PUT(R({ items: [{ productId: 'a', quota: 6 }] }), ctx)).status).toBe(409);
  });
  it('terpakai berasal dari pesanan non-batal: kuota 0 diterima bila semua pesanan dibatalkan (used kosong)', async () => {
    st.used = [];
    expect((await PUT(R({ items: [{ productId: 'a', quota: 0 }] }), ctx)).status).toBe(200);
  });
});

describe('GET export: isi Excel', () => {
  const orderRow = (over: Record<string, unknown>) => ({
    id: 'o1', invoice_no: 'INV-1', date: null, customer_name: 'Budi', customer_phone: '081234567890', customer_id: null,
    items: JSON.stringify([{ productId: 'a', name: 'Keripik', weight: '250g', qty: 2, price: 15000, subtotal: 30000 }]),
    subtotal: '30000', discount: null, total: '30000', pdf_url: null, status: 'baru', source: 'portal', delivery_method: null,
    address: null, note: null, payment_method: null, payment_status: 'belum_lunas', amount_paid: null, change_amount: null,
    transfer_bank: null, transfer_amount: null, transfer_proof_url: null, stock_cut: false, stock_restored: false,
    warehouse_id: null, warehouse_name: null, wallet_id: null, shift_id: null, po_period_id: 'p1',
    created_at: new Date('2026-12-01T05:00:00Z'), updated_at: null, ...over,
  });
  const readBook = async (res: Response) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await res.arrayBuffer()) as never);
    return wb;
  };

  it('lembar Peserta dan Rekap ada; teks berawalan = tidak menjadi rumus; baris TOTAL ada', async () => {
    st.orders = [orderRow({ customer_name: '=HYPERLINK("http://evil","x")' })];
    const res = await exportGet(R(), ctx);
    expect(res.status).toBe(200);
    const wb = await readBook(res);
    expect(wb.worksheets.map(w => w.name)).toEqual(['Peserta', 'Rekap']);
    const nameCell = wb.getWorksheet('Peserta')!.getRow(2).getCell(3);
    expect(nameCell.type).not.toBe(ExcelJS.ValueType.Formula);
    const recap = wb.getWorksheet('Rekap')!;
    expect(recap.getRow(2).getCell(1).type).not.toBe(ExcelJS.ValueType.Formula);
    expect(String(recap.getRow(recap.rowCount).getCell(1).value)).toBe('TOTAL');
  });
  it('nomor telepon berawalan + tersimpan apa adanya (tanpa apostrof sisipan yang ikut tampil di Excel)', async () => {
    // exceljs menulis string sebagai shared string (tidak pernah dievaluasi sebagai rumus), jadi awalan apostrof dari
    // safe() tidak menambah keamanan tetapi MENGUBAH data: "'+62812..." tampil di sel.
    st.orders = [orderRow({ customer_phone: '+6281234567890' })];
    const wb = await readBook(await exportGet(R(), ctx));
    expect(wb.getWorksheet('Peserta')!.getRow(2).getCell(4).value).toBe('+6281234567890');
  });
  it('pesanan dengan items tersimpan sebagai string JSON (jsonb string) tetap terbaca di kolom Pesanan', async () => {
    st.orders = [orderRow({})];
    const wb = await readBook(await exportGet(R(), ctx));
    expect(String(wb.getWorksheet('Peserta')!.getRow(2).getCell(6).value)).toContain('Keripik 250g x2');
  });
  it('periode tanpa pesanan menghasilkan berkas valid hanya dengan header', async () => {
    const wb = await readBook(await exportGet(R(), ctx));
    expect(wb.getWorksheet('Peserta')!.rowCount).toBe(1);
  });
});
