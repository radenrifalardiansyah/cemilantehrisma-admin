// @vitest-environment jsdom
// PO dan GR: daftar Finder/Explorer di jendela berchrome (tampilan Tabel); Klasik/Kartu tetap markup lama. Tab NYATA di WindowFrame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import PurchaseFlowTab from '@/components/tabs/PurchaseFlowTab';
import { setupKit, click, sec, rowTexts, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/PurchaseDocPDF', () => ({ default: () => null, PurchaseDocBundle: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const item = { materialId: 'm1', materialName: 'Gula Pasir', unit: 'kg', qty: 5, price: 1000, subtotal: 5000 };
const po = (n: number, status: string, extra: Record<string, unknown> = {}) => ({ id: `p${n}`, poNumber: `PO-${n}`, supplierId: null, supplierName: `UD Tani ${n}`, supplierPhone: '', items: [item], total: 5000, date: '2026-12-01', expectedDate: null, note: '', status, cancelNote: null, received: {}, ...extra });
const gr = (n: number, status: string, extra: Record<string, unknown> = {}) => ({ id: `g${n}`, grNumber: `GR-${n}`, doNumber: `DO-${n}`, poId: 'p1', poNumber: 'PO-1', supplierName: `CV Maju ${n}`, items: [], total: 5000, receivedDate: '2026-12-02', note: '', status, walletId: null, paymentStatus: null, purchaseId: null, cancelNote: null, ...extra });
const POS = [po(1, 'draft'), po(2, 'draft'), po(3, 'disetujui'), po(4, 'terkirim'), po(5, 'batal', { cancelNote: 'salah pesan' })];
const GRS = [gr(1, 'draft'), gr(2, 'approved'), gr(3, 'approved'), gr(4, 'dibatalkan', { cancelNote: 'rusak' })];
const ROUTES = { '/api/purchase-orders': { purchaseOrders: POS }, '/api/goods-receipts': { goodsReceipts: GRS }, '/api/materials': { materials: [] }, '/api/suppliers': { suppliers: [] }, '/api/wallets': { wallets: [] }, '/api/wallets/balances': { balances: {} } };
let kit: Kit;
beforeEach(() => { kit = setupKit(ROUTES); });
afterEach(() => kit.cleanup());
const tab = (view: 'po' | 'gr') => <PurchaseFlowTab creds="x" view={view} canApprove canApprovePo onGoto={() => {}} />;
const LP = { label: 'Purchase Order' };
const LG = { label: 'Penerimaan Barang' };
const table = (name: string) => document.querySelector(`[role="table"][aria-label="${name}"]`);
const rowOf = (text: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(text))!;
const heads = (t: Element) => [...t.querySelectorAll('[role="columnheader"]')].map(h => h.textContent);
const narrowText = (row: Element) => [...row.querySelectorAll('[role="cell"]')].filter(c => !c.className.includes('fl-hide-')).map(c => c.textContent).join(' ');
const btn = (root: ParentNode, label: string) => [...root.querySelectorAll<HTMLButtonElement>('button[aria-label]')].find(b => b.getAttribute('aria-label') === label)!;
const selectAll = () => btn(document, 'Pilih semua di halaman ini');
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 30)); });
const calls = (suffix: string) => vi.mocked(fetch).mock.calls.filter(c => String(c[0]).endsWith(suffix));
const confirmBtn = (re: RegExp) => click([...document.querySelectorAll('button')].filter(b => re.test(b.textContent ?? '')).pop()!);

describe('Halaman masih kosong', () => {
  const kosong = async (view: 'po' | 'gr') => {
    kit.cleanup(); kit = setupKit({ ...ROUTES, '/api/purchase-orders': { purchaseOrders: [] }, '/api/goods-receipts': { goodsReceipts: [] } });
    await kit.show(tab(view), view === 'po' ? LP : LG);
  };
  it('PO: template & impor Excel tersedia supaya PO pertama bisa diimpor; export tidak tampil', async () => {
    await kosong('po');
    expect(document.body.textContent).toContain('Buat Purchase Order');
    expect(btn(document, 'Unduh Template')).toBeTruthy();
    expect(btn(document, 'Upload Excel')).toBeTruthy();
    expect(document.querySelectorAll('input[type="file"]')).toHaveLength(1);
    expect(btn(document, 'Export Excel')).toBeUndefined();
  });
  it('GR: tidak punya impor Excel', async () => {
    await kosong('gr');
    expect(btn(document, 'Unduh Template')).toBeUndefined();
  });
});

describe('PO: daftar Finder/Explorer', () => {
  it('role=table, header kolom, satu baris per PO; info utama di sel dokumen', async () => {
    await kit.show(tab('po'), LP);
    const t = table('Daftar Purchase Order')!;
    expect(t).not.toBeNull();
    expect(heads(t)).toEqual(['Pilih', 'Purchase Order', 'Barang', 'Total', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(5);
    const a = rowOf('PO-3').textContent!;
    for (const x of ['Disetujui', 'UD Tani 3', 'Rp', 'Gula Pasir']) expect(a).toContain(x);
    expect(rowOf('PO-5').getAttribute('data-dim')).toBe('true');
    expect(rowOf('PO-5').textContent).toContain('Alasan batal: salah pesan');
  });
  it('jumlah baris mengikuti filter sidebar dan pencarian', async () => {
    await kit.show(tab('po'), LP);
    await click(sec('draft'));
    expect(document.querySelectorAll('.fl-row')).toHaveLength(2);
    await click(sec('semua'));
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari no. PO"]')!, 'PO-4');
    expect(rowTexts()).toHaveLength(1);
  });
  it('lebar sempit: nomor, status, supplier, tanggal, total tetap dikenali tanpa sel fl-hide-*', async () => {
    await kit.show(tab('po'), LP);
    const v = narrowText(rowOf('PO-3'));
    for (const x of ['PO-3', 'Disetujui', 'UD Tani 3', '2026', 'Rp']) expect(v).toContain(x);
    expect(v).not.toContain('Gula Pasir');   // satu-satunya info yang menyempit: ada di detail
  });
  it('aksi per baris tetap ada (ikon berlabel) dan detail dibuka dari baris', async () => {
    await kit.show(tab('po'), LP);
    const d = rowOf('PO-1');
    for (const l of ['Download PDF PO', 'Approve PO', 'Edit PO', 'Hapus PO', 'Batalkan PO', 'Riwayat perubahan', 'Lihat Detail']) expect(btn(d, l), l).toBeTruthy();
    const g = rowOf('PO-3');
    for (const l of ['Buat GR', 'Kirim PO ke supplier via WhatsApp', 'Rollback ke Draft (bisa diedit lagi)']) expect(btn(g, l), l).toBeTruthy();
    expect(document.querySelector('.fl-detail')).toBeNull();
    await click(btn(rowOf('PO-3'), 'Lihat Detail'));
    expect(document.querySelectorAll('.fl-detail')).toHaveLength(1);
    expect(document.querySelector('.fl-detail')!.textContent).toContain('Estimasi Tiba');
    await click(btn(rowOf('PO-3'), 'Lihat Detail'));
    expect(document.querySelector('.fl-detail')).toBeNull();
  });
  it('hapus satu PO draft dari baris memakai endpoint lama', async () => {
    await kit.show(tab('po'), LP);
    await click(btn(rowOf('PO-2'), 'Hapus PO'));
    await confirmBtn(/hapus/i);
    await settle();
    expect(calls('/api/purchase-orders/p2').filter(c => (c[1] as RequestInit).method === 'DELETE')).toHaveLength(1);
  });
  it('a11y: checkbox berlabel unik, pilih-semua berlabel khusus', async () => {
    await kit.show(tab('po'), LP);
    const labels = [...document.querySelectorAll('.fl-row [role="cell"] button[aria-label^="Pilih PO"]')].map(b => b.getAttribute('aria-label'));
    expect(labels).toEqual(['Pilih PO PO-1', 'Pilih PO PO-2', 'Pilih PO PO-3', 'Pilih PO PO-4', 'Pilih PO PO-5']);
    expect(selectAll()).toBeTruthy();
  });
  it('hapus massal = seleksi ∩ terfilter; ganti filter/cari mengosongkan seleksi (tak ada baris tersembunyi terkirim)', async () => {
    await kit.show(tab('po'), LP);
    await click(selectAll());
    expect(document.body.textContent).toContain('5 dipilih');
    await click(sec('draft'));
    expect(document.body.textContent).not.toContain('dipilih');
    await click(selectAll());
    expect(document.body.textContent).toContain('2 dipilih');
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari no. PO"]')!, 'PO-1');
    expect(document.body.textContent).not.toContain('dipilih');
    await click(selectAll());
    expect(document.body.textContent).toContain('1 dipilih');
    await click([...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!);
    await confirmBtn(/hapus/i);
    await settle();
    const c = calls('/api/purchase-orders/bulk-delete');
    expect(c).toHaveLength(1);
    expect(JSON.parse((c[0][1] as RequestInit).body as string).ids).toEqual(['p1']);
  });
  it('approve massal hanya mengirim seleksi terlihat', async () => {
    await kit.show(tab('po'), LP);
    await click(selectAll());
    await click(sec('disetujui'));
    await click(selectAll());
    await click([...document.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Approve')!);
    await confirmBtn(/approve/i);
    await settle();
    const c = calls('/api/purchase-orders/bulk-approve');
    expect(c).toHaveLength(1);
    expect(JSON.parse((c[0][1] as RequestInit).body as string).ids).toEqual(['p3']);
  });
  it('Klasik tanpa chrome dan Kartu: tanpa .fl-list; tombol bertulisan lama utuh', async () => {
    await kit.show(tab('po'), { ...LP, chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Buat GR');
    expect(document.body.textContent).toContain('Approve');
    expect(document.querySelector('[aria-label="Approve PO"]')).toBeNull();
    expect(document.querySelector('[aria-label="Pilih semua di halaman ini"]')).toBeNull();
    kit.cleanup(); kit = setupKit(ROUTES);
    localStorage.setItem('viewMode:purchase-orders', 'card');
    await kit.show(tab('po'), LP);
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('PO-3');
  });
});

describe('GR: daftar Finder/Explorer', () => {
  it('role=table, header, baris mengikuti filter; info utama di sel dokumen; sempit tetap dikenali', async () => {
    await kit.show(tab('gr'), LG);
    const t = table('Daftar Penerimaan Barang')!;
    expect(t).not.toBeNull();
    expect(heads(t)).toEqual(['Pilih', 'Penerimaan Barang', 'Barang', 'Total', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(4);
    const v = narrowText(rowOf('GR-2'));
    for (const x of ['GR-2', 'DO-2', 'Approved', 'CV Maju 2', 'dari PO-1', '2026', 'Rp']) expect(v).toContain(x);
    expect(rowOf('GR-4').getAttribute('data-dim')).toBe('true');
    await click(sec('approved'));
    expect(document.querySelectorAll('.fl-row')).toHaveLength(2);
  });
  it('aksi per baris (draft dan approved) tetap ada; detail dibuka', async () => {
    await kit.show(tab('gr'), LG);
    const d = rowOf('GR-1');
    for (const l of ['Periksa & Approve', 'Download PDF GR', 'Download PDF DO', 'Hapus GR draft', 'Batalkan GR', 'Lihat Detail']) expect(btn(d, l), l).toBeTruthy();
    expect(btn(rowOf('GR-2'), 'Rollback ke Draft (bisa diedit lagi)')).toBeTruthy();
    await click(btn(rowOf('GR-2'), 'Lihat Detail'));
    expect(document.querySelectorAll('.fl-detail')).toHaveLength(1);
  });
  it('hapus massal GR = seleksi ∩ terfilter', async () => {
    await kit.show(tab('gr'), LG);
    await click(selectAll());
    await click(sec('approved'));
    expect(document.body.textContent).not.toContain('dipilih');
    await click(selectAll());
    expect(document.body.textContent).toContain('2 dipilih');
    await click([...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!);
    await confirmBtn(/hapus/i);
    await settle();
    const c = calls('/api/goods-receipts/bulk-delete');
    expect(c).toHaveLength(1);
    expect(JSON.parse((c[0][1] as RequestInit).body as string).ids.sort()).toEqual(['g2', 'g3']);
  });
  it('Klasik tanpa .fl-list', async () => {
    await kit.show(tab('gr'), { ...LG, chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Periksa & Approve');
    kit.cleanup(); kit = setupKit(ROUTES);
    localStorage.setItem('viewMode:goods-receipts', 'card');
    await kit.show(tab('gr'), LG);
    expect(document.querySelector('.fl-list')).toBeNull();
  });
});

// Anggaran lebar kolom PurchaseFlowPanel (finderList.css.test.ts hanya memindai *Tab.tsx): sel+kolom+aksi + gap + padding <= 560 (md), 561 (lg), 761 (penuh).
// Kolom Aksi 220px = 7 tombol ikon 28px + 6 gap 4px (terbanyak: PO draft/disetujui, GR draft).
describe('PurchaseFlowPanel: anggaran lebar kolom Finder', () => {
  const css = readFileSync(join(__dirname, '..', 'desktop', 'desktop.css'), 'utf8');
  const base = css.match(/^\.dsk-win\[data-chrome="sidebar"\] \.fl-head, \.dsk-win\[data-chrome="sidebar"\] \.fl-row \{([^}]*)\}/m)![1];
  const GAP = Number(base.match(/column-gap:\s*(\d+)px/)![1]);
  const PAD = Number(base.match(/padding:\s*0\s+(\d+)px/)![1]);
  const src = readFileSync(join(__dirname, 'PurchaseFlowPanel.tsx'), 'utf8');
  const minOf = (w: string) => Number((w.match(/minmax\((\d+)px/) ?? w.match(/^(\d+)px$/))?.[1] ?? NaN);
  const sets = [...src.matchAll(/(poColumns|grColumns): FinderColumn<\w+>\[\] = \[/g)].map(m => {
    const body = src.slice(m.index! + m[0].length, src.indexOf('\n  ];', m.index!));
    return [m[1], [...body.matchAll(/\{ key: '(\w+)'[^\n]*?width: '([^']+)'(?:[^\n]*?hideBelow: '(\w+)')?/g)].map(c => ({ key: c[1], min: minOf(c[2]), hide: c[3] }))] as const;
  });
  it('mendeteksi poColumns dan grColumns dengan kolom aksi', () => {
    expect(sets.map(s => s[0])).toEqual(['poColumns', 'grColumns']);
    for (const [, cols] of sets) { expect(cols.map(c => c.key)).toEqual(['sel', 'doc', 'items', 'total', 'actions']); expect(cols.find(c => c.key === 'actions')!.min).toBeGreaterThanOrEqual(7 * 28 + 6 * 4); }
  });
  for (const [name, cols] of sets) {
    for (const [mode, w] of [['md', 560], ['lg', 561], ['full', 761]] as const) {
      it(`${name}, set ${mode}: muat di ${w}px`, () => {
        const vis = cols.filter(c => !(mode === 'md' && c.hide) && !(mode === 'lg' && c.hide === 'lg'));
        expect(vis.every(c => Number.isFinite(c.min))).toBe(true);
        expect(vis.reduce((s, c) => s + c.min, 0) + GAP * (vis.length - 1) + PAD * 2).toBeLessThanOrEqual(w);
      });
    }
  }
});
