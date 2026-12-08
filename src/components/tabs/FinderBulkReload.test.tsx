// @vitest-environment jsdom
// Review Finder Bahan Baku/PO/GR: jalur nyata di mana baris terpilih KELUAR dari daftar tanpa pencarian/filter berubah
// (data dimuat ulang setelah aksi per baris). Aksi massal tetap harus = seleksi ∩ terfilter. Juga paritas jalur Klasik dan highlight.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import PurchaseFlowTab from '@/components/tabs/PurchaseFlowTab';
import MaterialsTab from '@/components/tabs/MaterialsTab';
import { setupKit, click, sec, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/PurchaseDocPDF', () => ({ default: () => null, PurchaseDocBundle: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const item = { materialId: 'm1', materialName: 'Gula Pasir', unit: 'kg', qty: 5, price: 1000, subtotal: 5000 };
const po = (n: number, status: string) => ({ id: `p${n}`, poNumber: `PO-${n}`, supplierId: null, supplierName: `UD Tani ${n}`, supplierPhone: '', items: [item], total: 5000, date: '2026-12-01', expectedDate: null, note: '', status, cancelNote: null, received: {} });
const gr = (n: number, status: string) => ({ id: `g${n}`, grNumber: `GR-${n}`, doNumber: `DO-${n}`, poId: 'p1', poNumber: 'PO-1', supplierName: `CV Maju ${n}`, items: [], total: 5000, receivedDate: '2026-12-02', note: '', status, walletId: null, paymentStatus: null, purchaseId: null, cancelNote: null });

let kit: Kit;
afterEach(() => kit.cleanup());
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 40)); });
const calls = (suffix: string, method?: string) => vi.mocked(fetch).mock.calls.filter(c => String(c[0]).replace(/^https?:\/\/[^/]+/, '').endsWith(suffix) && (!method || (c[1] as RequestInit | undefined)?.method === method));
const path = (c: unknown[]) => String(c[0]).replace(/^https?:\/\/[^/]+/, '');
const rowOf = (text: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(text))!;
const btnIn = (root: ParentNode, label: string) => root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
const selectAll = () => document.querySelector<HTMLButtonElement>('[aria-label="Pilih semua di halaman ini"]')!;
const dialogBtn = (re: RegExp) => [...document.querySelectorAll('button')].filter(b => re.test(b.textContent?.trim() ?? '')).pop()!; // PurchaseFlow: dialog dirender setelah bar aksi massal
const dialogFirst = (re: RegExp) => [...document.querySelectorAll('button')].filter(b => re.test(b.textContent?.trim() ?? ''))[0]!; // MaterialsTab: dialog sebelum bar aksi massal
const bulkBtn = (re: RegExp) => [...document.querySelectorAll('button')].find(b => re.test(b.textContent?.trim() ?? ''))!;

describe('PO/GR: baris terpilih keluar dari filter lewat muat ulang data (bukan lewat filter) tidak ikut aksi massal', () => {
  it('PO: p1 di-approve dari baris saat filter Draft -> p1 hilang dari daftar; hapus massal hanya mengirim p2', async () => {
    const POS = [po(1, 'draft'), po(2, 'draft'), po(3, 'disetujui')];
    kit = setupKit({ '/api/purchase-orders': { purchaseOrders: POS }, '/api/goods-receipts': { goodsReceipts: [] }, '/api/materials': { materials: [] }, '/api/suppliers': { suppliers: [] }, '/api/wallets': { wallets: [] }, '/api/wallets/balances': { balances: {} } });
    await kit.show(<PurchaseFlowTab creds="x" view="po" canApprove canApprovePo onGoto={() => {}} />, { label: 'Purchase Order' });
    await click(sec('draft'));
    await click(selectAll());
    expect(document.body.textContent).toContain('2 dipilih');
    POS[0].status = 'disetujui'; // server: p1 disetujui; muat ulang setelah approve
    await click(btnIn(rowOf('PO-1'), 'Approve PO'));
    await click(dialogBtn(/^ya, lanjutkan$/i));
    await settle();
    expect(calls('/api/purchase-orders/p1/approve', 'POST')).toHaveLength(1);
    expect(document.querySelectorAll('.fl-row')).toHaveLength(1);
    expect(document.body.textContent).toContain('1 dipilih');
    await click(bulkBtn(/^hapus$/i));
    await click(dialogBtn(/^hapus$/i));
    await settle();
    const c = calls('/api/purchase-orders/bulk-delete', 'POST');
    expect(c).toHaveLength(1);
    expect(JSON.parse((c[0][1] as RequestInit).body as string).ids).toEqual(['p2']);
  });

  it('PO: approve massal setelah baris terpilih keluar dari filter hanya mengirim yang masih terlihat', async () => {
    const POS = [po(1, 'draft'), po(2, 'draft')];
    kit = setupKit({ '/api/purchase-orders': { purchaseOrders: POS }, '/api/goods-receipts': { goodsReceipts: [] }, '/api/materials': { materials: [] }, '/api/suppliers': { suppliers: [] }, '/api/wallets': { wallets: [] }, '/api/wallets/balances': { balances: {} } });
    await kit.show(<PurchaseFlowTab creds="x" view="po" canApprove canApprovePo onGoto={() => {}} />, { label: 'Purchase Order' });
    await click(sec('draft'));
    await click(selectAll());
    POS[0].status = 'disetujui';
    await click(btnIn(rowOf('PO-1'), 'Approve PO'));
    await click(dialogBtn(/^ya, lanjutkan$/i));
    await settle();
    await click(bulkBtn(/^approve$/i));
    await click(dialogBtn(/^approve$/i));
    await settle();
    const c = calls('/api/purchase-orders/bulk-approve', 'POST');
    expect(c).toHaveLength(1);
    expect(JSON.parse((c[0][1] as RequestInit).body as string).ids).toEqual(['p2']);
  });

  it('Klasik tanpa chrome: tombol bertulisan lama tanpa aria-label/title baru ("Buat GR", "Approve", "Periksa & Approve")', async () => {
    const POS = [po(1, 'draft'), po(3, 'disetujui')];
    kit = setupKit({ '/api/purchase-orders': { purchaseOrders: POS }, '/api/goods-receipts': { goodsReceipts: [gr(1, 'draft')] }, '/api/materials': { materials: [] }, '/api/suppliers': { suppliers: [] }, '/api/wallets': { wallets: [] }, '/api/wallets/balances': { balances: {} } });
    await kit.show(<PurchaseFlowTab creds="x" view="po" canApprove canApprovePo onGoto={() => {}} />, { label: 'Purchase Order', chrome: false });
    const txtBtns = (t: string) => [...document.querySelectorAll('button')].filter(b => b.textContent?.trim() === t);
    for (const t of ['Buat GR', 'Approve']) {
      const b = txtBtns(t);
      expect(b.length, t).toBeGreaterThan(0);
      for (const x of b) { expect(x.hasAttribute('aria-label'), t).toBe(false); expect(x.hasAttribute('title'), t).toBe(false); expect(x.className).toContain('btn-ghost'); }
    }
    kit.cleanup();
    kit = setupKit({ '/api/purchase-orders': { purchaseOrders: [] }, '/api/goods-receipts': { goodsReceipts: [gr(1, 'draft')] }, '/api/materials': { materials: [] }, '/api/suppliers': { suppliers: [] }, '/api/wallets': { wallets: [] }, '/api/wallets/balances': { balances: {} } });
    await kit.show(<PurchaseFlowTab creds="x" view="gr" canApprove canApprovePo onGoto={() => {}} />, { label: 'Penerimaan Barang', chrome: false });
    const g = txtBtns('Periksa & Approve');
    expect(g.length).toBeGreaterThan(0);
    expect(g[0].hasAttribute('aria-label')).toBe(false);
    expect(g[0].className).toContain('btn-ghost');
  });
});

describe('Bahan Baku > Pembelian/Stok: seleksi tidak membawa baris yang sudah hilang dari data', () => {
  const MATS = [{ id: 'M1', name: 'Gula Pasir', unit: 'kg', stockQty: 5, avgCost: 14000, minStock: 10 }, { id: 'M2', name: 'Teh Hitam', unit: 'kg', stockQty: 20, avgCost: 60000 }];
  const pitem = (name: string) => ({ materialId: 'M1', materialName: name, unit: 'kg', qty: 1, price: 14000, subtotal: 14000 });
  const mkP = (id: string, sup: string) => ({ id, supplierName: sup, items: [pitem('Gula Pasir')], total: 14000, date: '2026-12-01', paymentStatus: 'lunas', createdAt: { seconds: 1_760_000_000 } });
  const boot = (materials: unknown[], purchases: unknown[]) => {
    kit = setupKit({ '/api/materials': { materials }, '/api/material-purchases': { purchases }, '/api/suppliers': { suppliers: [] }, '/api/settings': { settings: {} }, '/api/wallets': { wallets: [] }, '/api/wallets/balances': { balances: {} } });
    localStorage.setItem('viewMode:materials', 'table');
    localStorage.setItem('viewMode:material-purchases', 'table');
  };
  const openSub = async (id: 'stok' | 'pembelian', props: Record<string, unknown> = {}) => {
    await kit.show(<MaterialsTab creds="x" {...props} />, { label: 'Bahan Baku' });
    const pill = sec(id) ?? [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === (id === 'stok' ? 'Stok' : 'Pembelian'))!;
    await click(pill); await settle();
  };

  it('Pembelian: hapus satu baris dari daftar (P2) saat semua dicentang -> hapus massal tidak mengirim P2 lagi', async () => {
    const PURCH = [mkP('P1', 'Toko A'), mkP('P2', 'Toko B'), mkP('P3', 'Toko C')];
    boot(MATS, PURCH);
    await openSub('pembelian');
    await click(selectAll());
    expect(document.body.textContent).toContain('3 dipilih');
    PURCH.splice(1, 1); // server sudah menghapus P2
    await click(btnIn(rowOf('Toko B'), 'Hapus'));
    await click(dialogFirst(/^hapus$/i));
    await settle();
    expect(document.querySelectorAll('.fl-row')).toHaveLength(2);
    expect(document.body.textContent).toContain('2 dipilih');
    await click(bulkBtn(/^hapus$/i));
    await click(dialogFirst(/^hapus$/i));
    await settle();
    const del = calls('', 'DELETE').map(path);
    expect(del.filter(p => p.endsWith('/P2'))).toHaveLength(1);
    expect(del.sort()).toEqual(['/api/material-purchases/P1', '/api/material-purchases/P2', '/api/material-purchases/P3']);
  });

  it('Stok: highlightMaterialId (dari notifikasi stock_low) menyorot & menggulir baris di daftar Finder, tetapi TIDAK dianggap terpilih untuk aksi massal', async () => {
    boot(MATS, []);
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const handled = vi.fn();
    await openSub('stok', { highlightMaterialId: 'M2', onHighlightHandled: handled });
    expect(rowOf('Teh Hitam').getAttribute('data-selected')).toBe('true'); // sorot visual
    expect(scroll).toHaveBeenCalled();
    expect(handled).toHaveBeenCalled();
    expect(document.body.textContent).not.toContain('dipilih');
    expect(bulkBtn(/^hapus$/i)).toBeUndefined();
  });
});
