// @vitest-environment jsdom
// Review batch 3: seleksi PO yang TERSEMBUNYI setelah data dimuat ulang (status berubah di luar tab ini) tidak boleh ikut aksi massal.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import PurchaseFlowTab from '@/components/tabs/PurchaseFlowTab';
import { setupKit, click, sec, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/PurchaseDocPDF', () => ({ default: () => null, PurchaseDocBundle: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const po = (n: number, status: string) => ({ id: `p${n}`, poNumber: `PO-${n}`, supplierId: null, supplierName: 'UD Tani', supplierPhone: '', items: [], total: 1000, date: '2026-12-01', expectedDate: null, note: '', status, cancelNote: null, received: {} });
const gr = (n: number, status: string) => ({ id: `g${n}`, grNumber: `GR-${n}`, doNumber: `DO-${n}`, poId: 'p1', poNumber: 'PO-1', supplierName: 'UD Tani', items: [], total: 1000, receivedDate: '2026-12-01', note: '', status, walletId: null, paymentStatus: null, purchaseId: null, cancelNote: null });
let pos = [po(1, 'draft'), po(2, 'draft'), po(3, 'draft')];
let kit: Kit;
const tab = (view: 'po' | 'gr') => <PurchaseFlowTab creds="x" view={view} canApprove canApprovePo onGoto={() => {}} />;
const checkboxes = () => [...document.querySelectorAll<HTMLButtonElement>('button')].filter(b => b.className.includes('w-[18px]'));
const btn = (re: RegExp) => [...document.querySelectorAll('button')].filter(b => re.test(b.textContent?.trim() ?? ''));
const text = () => document.body.textContent ?? '';
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 30)); });

beforeEach(() => {
  pos = [po(1, 'draft'), po(2, 'draft'), po(3, 'draft')];
  kit = setupKit({});
  // Ganti fetch dengan versi dinamis: daftar PO mengikuti variabel `pos`; mutasi massal dicatat.
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
    const body: Record<string, unknown> = {
      '/api/purchase-orders': { purchaseOrders: pos }, '/api/goods-receipts': { goodsReceipts: [gr(1, 'draft')] },
      '/api/materials': { materials: [] }, '/api/suppliers': { suppliers: [] }, '/api/wallets': { wallets: [] }, '/api/wallets/balances': { balances: {} },
      '/api/purchase-orders/bulk-delete': { deleted: 1, skipped: [] }, '/api/purchase-orders/bulk-approve': { approved: 1, skipped: [] },
    };
    return { ok: true, json: async () => body[path] ?? {} };
  }));
});
afterEach(() => kit.cleanup());

const bulkBody = (suffix: string) => {
  const call = vi.mocked(fetch).mock.calls.find(c => String(c[0]).endsWith(suffix));
  return call ? JSON.parse((call[1] as RequestInit).body as string) as { ids: string[] } : null;
};

/** Filter Draft, centang p1+p2, lalu p1 berubah jadi Disetujui di luar tab ini; pindah ke GR dan kembali memicu muat ulang PO. */
async function selectThenHideOne() {
  await kit.show(tab('po'), { label: 'Purchase Order' });
  await click(sec('draft'));
  await click(checkboxes()[0]);                       // header: semua baris halaman (p1,p2,p3)
  expect(text()).toContain('3 dipilih');
  pos = [po(1, 'disetujui'), po(2, 'draft'), po(3, 'draft')];
  await kit.show(tab('gr'), { label: 'Penerimaan Barang' });
  await kit.show(tab('po'), { label: 'Purchase Order' });
  await settle();
}

describe('PurchaseFlow: seleksi tersembunyi setelah muat ulang', () => {
  it('hitungan "dipilih" hanya baris yang masih lolos filter setelah status satu PO berubah', async () => {
    await selectThenHideOne();
    expect(text()).toContain('2 dipilih');
    expect(text()).not.toContain('PO-1');
  });
  it('hapus massal tidak mengirim id PO yang sudah tersembunyi oleh filter setelah muat ulang', async () => {
    await selectThenHideOne();
    await click(btn(/^hapus$/i)[0]);
    await click(btn(/hapus/i).pop()!);
    await settle();
    const b = bulkBody('/api/purchase-orders/bulk-delete');
    expect(b).not.toBeNull();
    expect(b!.ids.sort()).toEqual(['p2', 'p3']);
  });
  it('approve massal tidak mengirim id PO yang sudah tersembunyi oleh filter setelah muat ulang', async () => {
    await selectThenHideOne();
    await click(btn(/^approve$/i).find(b => b.className.includes('text-sm'))!);   // tombol bilah massal (bukan tombol per baris)
    await click(btn(/approve/i).pop()!);
    await settle();
    const b = bulkBody('/api/purchase-orders/bulk-approve');
    expect(b).not.toBeNull();
    expect(b!.ids.sort()).toEqual(['p2', 'p3']);
  });
  it('seleksi tidak "bangkit" lagi: pilih di Draft, pindah ke Disetujui lalu kembali ke Draft -> tidak ada yang tercentang', async () => {
    await kit.show(tab('po'), { label: 'Purchase Order' });
    await click(sec('draft'));
    await click(checkboxes()[0]);
    expect(text()).toContain('3 dipilih');
    await click(sec('disetujui'));
    await click(sec('draft'));
    expect(text()).not.toContain('dipilih');
  });
});
