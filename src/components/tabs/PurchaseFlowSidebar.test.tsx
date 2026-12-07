// @vitest-environment jsdom
// PO dan GR: filter status dokumen di sidebar jendela; aksi massal = seleksi ∩ terfilter. Tab NYATA di WindowFrame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import PurchaseFlowTab from '@/components/tabs/PurchaseFlowTab';
import { setupKit, click, sec, secLabel, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/PurchaseDocPDF', () => ({ default: () => null, PurchaseDocBundle: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const po = (n: number, status: string) => ({ id: `p${n}`, poNumber: `PO-${n}`, supplierId: null, supplierName: 'UD Tani', supplierPhone: '', items: [], total: 1000, date: '2026-12-01', expectedDate: null, note: '', status, cancelNote: null, received: {} });
const gr = (n: number, status: string) => ({ id: `g${n}`, grNumber: `GR-${n}`, doNumber: `DO-${n}`, poId: 'p1', poNumber: 'PO-1', supplierName: 'UD Tani', items: [], total: 1000, receivedDate: '2026-12-01', note: '', status, walletId: null, paymentStatus: null, purchaseId: null, cancelNote: null });
const POS = [po(1, 'draft'), po(2, 'draft'), po(3, 'disetujui'), po(4, 'terkirim'), po(5, 'batal')];
const GRS = [gr(1, 'draft'), gr(2, 'approved'), gr(3, 'approved'), gr(4, 'dibatalkan')];
const ROUTES = { '/api/purchase-orders': { purchaseOrders: POS }, '/api/goods-receipts': { goodsReceipts: GRS }, '/api/materials': { materials: [] }, '/api/suppliers': { suppliers: [] }, '/api/wallets': { wallets: [] }, '/api/wallets/balances': { balances: {} } };
let kit: Kit;
beforeEach(() => { kit = setupKit(ROUTES); });
afterEach(() => kit.cleanup());
const tab = (view: 'po' | 'gr') => <PurchaseFlowTab creds="x" view={view} canApprove canApprovePo onGoto={() => {}} />;
const text = () => document.body.textContent ?? '';
const shownPo = () => [1, 2, 3, 4, 5].filter(n => text().includes(`PO-${n}`) && !text().includes(`PO-${n}0`));
const shownGr = () => [1, 2, 3, 4].filter(n => text().includes(`GR-${n}`));
const chip = () => document.querySelector('.dsk-chip')?.textContent ?? '';
const checkboxes = () => [...document.querySelectorAll<HTMLButtonElement>('button')].filter(b => b.className.includes('w-[18px]'));

describe('PO: sidebar status', () => {
  it('Semua + semua status nyata dengan jumlah; nol tetap tampil dan bisa diklik', async () => {
    await kit.show(tab('po'), { label: 'Purchase Order' });
    const nav = document.querySelector('nav[aria-label="Filter PO"]')!;
    expect([...nav.querySelectorAll('.dsk-sb-h')].map(h => h.textContent)).toEqual(['Status']);
    expect(secLabel('semua')).toBe('Semua PO, 5');
    expect(secLabel('draft')).toBe('Draft, 2');
    expect(secLabel('disetujui')).toBe('Disetujui, 1');
    expect(secLabel('terkirim')).toBe('Terkirim, 1');
    expect(secLabel('batal')).toBe('Dibatalkan, 1');
    expect(secLabel('diterima')).toBe('Diterima Penuh, 0');
    expect(sec('diterima').disabled).toBe(false);
    expect(sec('semua').getAttribute('aria-current')).toBeTruthy();
  });
  it('klik memfilter daftar; chip dan judul; nol -> kosong; x menghapus', async () => {
    await kit.show(tab('po'), { label: 'Purchase Order' });
    expect(shownPo()).toEqual([1, 2, 3, 4, 5]);
    await click(sec('draft'));
    expect(shownPo()).toEqual([1, 2]);
    expect(chip()).toContain('Filter: Draft');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Purchase Order / Draft');
    await click(sec('diterima'));
    expect(text()).toContain('Tidak ada PO yang cocok');
    expect(sec('diterima').getAttribute('aria-current')).toBeTruthy();   // item aktif tetap tampil walau 0
    await click(document.querySelector('.dsk-chip button')!);
    expect(shownPo()).toEqual([1, 2, 3, 4, 5]);
    expect(document.querySelector('.dsk-chip')).toBeNull();
  });
  it('jumlah mengikuti pencarian; tanpa fetch tambahan dibanding Klasik', async () => {
    const calls = () => vi.mocked(fetch).mock.calls.map(c => String(c[0]).split('?')[0]).sort().join(',');
    await kit.show(tab('po'), { label: 'Purchase Order' });
    const inChrome = calls();
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari no. PO"]')!, 'PO-3');
    expect(secLabel('semua')).toBe('Semua PO, 1');
    expect(secLabel('draft')).toBe('Draft, 0');
    kit.cleanup();
    kit = setupKit(ROUTES);
    await kit.show(tab('po'), { label: 'Purchase Order', chrome: false });
    expect(inChrome).toBe(calls());
  });
  it('seleksi dibersihkan saat filter/pencarian berubah; hapus massal hanya mengirim id terlihat', async () => {
    await kit.show(tab('po'), { label: 'Purchase Order' });
    await click(sec('draft'));
    const all = checkboxes()[0];
    await click(all);
    expect(text()).toContain('2 dipilih');
    await click(sec('disetujui'));
    expect(text()).not.toContain('dipilih');
    await click(checkboxes()[0]);
    expect(text()).toContain('1 dipilih');
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari no. PO"]')!, 'PO-3x');
    expect(text()).not.toContain('1 dipilih');
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari no. PO"]')!, '');
    await click(sec('draft'));
    await click(checkboxes()[0]);
    const del = [...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!;
    await click(del);
    await click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const call = vi.mocked(fetch).mock.calls.find(c => String(c[0]).endsWith('/api/purchase-orders/bulk-delete'))!;
    expect(call).toBeTruthy();
    expect(JSON.parse((call[1] as RequestInit).body as string).ids.sort()).toEqual(['p1', 'p2']);
  });
  it('Klasik: tanpa sidebar/chip/select; daftar penuh', async () => {
    await kit.show(tab('po'), { label: 'Purchase Order', chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelector('.dsk-chip')).toBeNull();
    expect(document.querySelector('select[aria-label="Filter status"]')).toBeNull();
    expect(shownPo()).toEqual([1, 2, 3, 4, 5]);
  });
  it('sidebar tersembunyi (600px): select status muncul lagi, memfilter, dan memunculkan chip', async () => {
    await kit.show(tab('po'), { label: 'Purchase Order', width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    const select = document.querySelector<HTMLSelectElement>('select[aria-label="Filter status"]')!;
    expect(select).toBeTruthy();
    await act(async () => { select.value = 'disetujui'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(shownPo()).toEqual([3]);
    expect(chip()).toContain('Filter: Disetujui');
  });
});

describe('GR: sidebar status', () => {
  it('status GR nyata dengan jumlah (status PO tidak bocor); klik memfilter', async () => {
    await kit.show(tab('gr'), { label: 'Penerimaan Barang' });
    expect(document.querySelector('nav[aria-label="Filter GR"]')).toBeTruthy();
    expect(secLabel('semua')).toBe('Semua GR, 4');
    expect(secLabel('draft')).toBe('Draft, 1');
    expect(secLabel('approved')).toBe('Approved, 2');
    expect(secLabel('dibatalkan')).toBe('Dibatalkan, 1');
    expect(sec('batal')).toBeNull();
    await click(sec('approved'));
    expect(shownGr()).toEqual([2, 3]);
    expect(chip()).toContain('Filter: Approved');
  });
});
