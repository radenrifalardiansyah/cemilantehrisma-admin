import { beforeEach, describe, expect, it } from 'vitest';
import { createRecapInvoicesTx, unbillRecapsTx, RecapInvoiceError } from './recap-invoices-pg';

// Buat invoice / batal ditagihkan dengan Postgres palsu di memori (kunci baris tidak diuji di sini).
// Query tak dikenal melempar supaya tidak ada SQL yang lolos diam-diam.

interface Recap { id: string; location_id: string; location_name: string; payment_status: string; invoice_id: string | null }
interface Invoice { id: string; invoice_no: string; location_id: string; billed_date: string; note: string }
let st: { recaps: Recap[]; invoices: Invoice[]; locations: { id: string; name: string; code: string | null }[] };

const isTemplate = (a: unknown): a is TemplateStringsArray => Array.isArray(a) && 'raw' in (a as object);
function exec(text: string, v: unknown[]): unknown[] {
  if (text.startsWith('select id, location_id, location_name, payment_status, invoice_id from consignment_recaps where id in ?')) {
    const ids = v[0] as string[]; return st.recaps.filter(r => ids.includes(r.id));
  }
  if (text.startsWith('select id, invoice_no from consignment_invoices where id in ?')) {
    const ids = v[0] as string[]; return st.invoices.filter(i => ids.includes(i.id));
  }
  if (text.startsWith('select id, name, code from consignment_locations where id in ?')) {
    const ids = v[0] as string[]; return st.locations.filter(l => ids.includes(l.id));
  }
  if (text.startsWith('select id from consignment_invoices where lower(invoice_no) = lower(?)')) {
    return st.invoices.filter(i => i.invoice_no.toLowerCase() === String(v[0]).toLowerCase()).map(i => ({ id: i.id }));
  }
  if (text.startsWith('select lower(invoice_no) as n from consignment_invoices where lower(invoice_no) like ?')) {
    const prefix = String(v[0]).replace(/%$/, '');
    return st.invoices.filter(i => i.invoice_no.toLowerCase().startsWith(prefix)).map(i => ({ n: i.invoice_no.toLowerCase() }));
  }
  if (text.startsWith('insert into consignment_invoices')) {
    st.invoices.push({ id: v[0] as string, invoice_no: v[1] as string, location_id: v[2] as string, billed_date: v[4] as string, note: v[5] as string }); return [];
  }
  if (text.startsWith('update consignment_recaps set invoice_id = ?')) {
    const ids = v[1] as string[]; st.recaps.filter(r => ids.includes(r.id)).forEach(r => { r.invoice_id = v[0] as string; }); return [];
  }
  if (text.startsWith('select id, payment_status, invoice_id from consignment_recaps where id in ?')) {
    const ids = v[0] as string[]; return st.recaps.filter(r => ids.includes(r.id));
  }
  if (text.startsWith('select id from consignment_invoices where id in ?')) return [];
  if (text.startsWith('update consignment_recaps set invoice_id = null')) {
    const ids = v[0] as string[]; st.recaps.filter(r => ids.includes(r.id)).forEach(r => { r.invoice_id = null; }); return [];
  }
  if (text.startsWith('delete from consignment_invoices i where i.id in ?')) {
    const ids = v[0] as string[];
    const gone = st.invoices.filter(i => ids.includes(i.id) && !st.recaps.some(r => r.invoice_id === i.id));
    st.invoices = st.invoices.filter(i => !gone.includes(i));
    return gone.map(i => ({ id: i.id }));
  }
  throw new Error(`SQL tak dikenal di fake: ${text}`);
}
const tx = ((a: unknown, ...v: unknown[]) => {
  if (!isTemplate(a)) return a;
  const text = (a as unknown as string[]).join('?').replace(/\s+/g, ' ').trim();
  try { return Promise.resolve(exec(text, v)); } catch (e) { return Promise.reject(e); }
}) as never;

const recap = (id: string, location_id = 'L1', payment_status = 'belum_lunas', invoice_id: string | null = null): Recap =>
  ({ id, location_id, location_name: location_id === 'L1' ? 'BGM 1' : 'BGM 2', payment_status, invoice_id });

beforeEach(() => {
  st = {
    recaps: [recap('r1'), recap('r2'), recap('r3', 'L1', 'lunas'), recap('r4', 'L2')],
    invoices: [],
    locations: [{ id: 'L1', name: 'BGM 1', code: 'BGM1' }, { id: 'L2', name: 'BGM 2', code: null }],
  };
});

const input = (groups: { locationId: string; invoiceNo?: string; recapIds: string[] }[]) =>
  ({ billedDate: '2026-12-23', note: 'via WA', groups: groups.map(g => ({ invoiceNo: '', ...g })) });

describe('createRecapInvoicesTx', () => {
  it('satu invoice per mitra, nomor otomatis, rekap tertaut', async () => {
    const out = await createRecapInvoicesTx(tx, input([{ locationId: 'L1', recapIds: ['r1', 'r2'] }, { locationId: 'L2', recapIds: ['r4'] }]), 'admin');
    expect(out.map(o => [o.invoiceNo, o.recapIds])).toEqual([['INV-BGM1-20261223', ['r1', 'r2']], ['INV-L2-20261223', ['r4']]]);
    expect(st.recaps.filter(r => r.invoice_id).map(r => r.id)).toEqual(['r1', 'r2', 'r4']);
    expect(st.invoices[0]).toMatchObject({ billed_date: '2026-12-23', note: 'via WA' });
  });

  it('nomor otomatis bentrok → -2', async () => {
    st.invoices.push({ id: 'X', invoice_no: 'INV-BGM1-20261223', location_id: 'L1', billed_date: '2026-12-23', note: '' });
    const [o] = await createRecapInvoicesTx(tx, input([{ locationId: 'L1', recapIds: ['r1'] }]), 'admin');
    expect(o.invoiceNo).toBe('INV-BGM1-20261223-2');
  });

  it('nomor manual yang sudah dipakai ditolak (tanpa beda huruf)', async () => {
    st.invoices.push({ id: 'X', invoice_no: 'INV-001', location_id: 'L1', billed_date: '2026-12-23', note: '' });
    await expect(createRecapInvoicesTx(tx, input([{ locationId: 'L1', invoiceNo: 'inv-001', recapIds: ['r1'] }]), 'admin'))
      .rejects.toThrow(/sudah dipakai/);
  });

  it('rekap lunas, sudah ditagihkan, atau milik mitra lain ditolak', async () => {
    await expect(createRecapInvoicesTx(tx, input([{ locationId: 'L1', recapIds: ['r3'] }]), 'a')).rejects.toThrow(/sudah lunas/);
    st.recaps[0].invoice_id = 'X';
    st.invoices.push({ id: 'X', invoice_no: 'INV-LAMA', location_id: 'L1', billed_date: '2026-12-01', note: '' });
    await expect(createRecapInvoicesTx(tx, input([{ locationId: 'L1', recapIds: ['r1'] }]), 'a')).rejects.toThrow(/INV-LAMA/);
    await expect(createRecapInvoicesTx(tx, input([{ locationId: 'L1', recapIds: ['r4'] }]), 'a')).rejects.toBeInstanceOf(RecapInvoiceError);
    await expect(createRecapInvoicesTx(tx, input([{ locationId: 'L1', recapIds: ['nope'] }]), 'a')).rejects.toThrow(/tidak ditemukan/);
  });
});

describe('unbillRecapsTx', () => {
  it('lepas rekap belum lunas, lewati yang lunas, hapus invoice yang kosong', async () => {
    const [a] = await createRecapInvoicesTx(tx, input([{ locationId: 'L1', recapIds: ['r1', 'r2'] }]), 'admin');
    // r2 dilunasi setelah ditagih → tetap menyimpan invoice sebagai riwayat.
    st.recaps.find(r => r.id === 'r2')!.payment_status = 'lunas';
    const res = await unbillRecapsTx(tx, ['r1', 'r2']);
    expect(res).toEqual({ unbilled: ['r1'], skippedPaid: 1, deletedInvoices: [] });
    expect(st.recaps.find(r => r.id === 'r2')!.invoice_id).toBe(a.id);

    st.recaps.find(r => r.id === 'r2')!.payment_status = 'belum_lunas';
    const res2 = await unbillRecapsTx(tx, ['r2']);
    expect(res2.deletedInvoices).toEqual([a.id]);
    expect(st.invoices).toHaveLength(0);
  });

  it('tanpa rekap tertagih: tidak ada perubahan', async () => {
    expect(await unbillRecapsTx(tx, ['r1'])).toEqual({ unbilled: [], skippedPaid: 0, deletedInvoices: [] });
  });
});
