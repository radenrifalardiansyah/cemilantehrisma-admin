// @vitest-environment jsdom
// Review Aisha: state Dompet Lapak/Opname diangkat ke TitipJualTab (tanpa key remount). Bukti perilaku yang berbeda dari versi key={journalStallId:journalSeq}.
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, useState } from 'react';
import TitipJualTab from '@/components/tabs/TitipJualTab';
import { setupKit, click, sec, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const stall = (id: string, name: string) => ({ id, code: `L-${id}`, name, address: '', warehouseId: '', note: '', isActive: true, invoicePrefix: 'X', usernames: [], balance: 150000, showOwnProducts: false, isStore: false, showInStorefront: true, logoUrl: '' });
const ROUTES = {
  '/api/stalls': { stalls: [stall('s1', 'Lapak Satu'), stall('s2', 'Lapak Dua')] },
  '/api/consignors': { consignors: [] }, '/api/consign/products': { products: [], stallItems: [] },
  '/api/warehouses': { warehouses: [] }, '/api/master-banks': { banks: [] }, '/api/stalls/assignable-users': { users: [] }, '/api/categories': { categories: [] },
  '/api/consign/settlements': { payables: [], settlements: [] },
  '/api/consign/adjustments': { hasAny: false, adjustments: [] },
  '/api/consign/wallet-journal': { summary: { openingBalance: 0, inflow: 0, outflow: 0, currentBalance: 0 }, entries: [] },
};

let kit: Kit;
beforeEach(() => { kit = setupKit(ROUTES); });
afterEach(() => kit.cleanup());

const urls = (path: string) => (fetch as unknown as Mock).mock.calls.map(c => String(c[0])).filter(u => u.split('?')[0] === path);
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 40)); });
const cur = (id: string) => sec(id)?.getAttribute('aria-current');
const L = { tab: 'consign-journal', label: 'Dompet Lapak' };

// Meniru page.tsx: membuka jurnal = setJournalStallId + naikkan journalSeq.
function Host({ initialStall = '' }: { initialStall?: string }) {
  const [stall, setStall] = useState(initialStall);
  const [seq, setSeq] = useState(0);
  return (<>
    <button id="reopen-s2" onClick={() => { setStall('s2'); setSeq(n => n + 1); }}>buka s2</button>
    <button id="reopen-same" onClick={() => setSeq(n => n + 1)}>buka lagi</button>
    <TitipJualTab creds="x" can={() => true} mode="journal" journalStallId={stall} journalSeq={seq} />
  </>);
}
const press = (id: string) => click(document.getElementById(id)!);

describe('Dompet Lapak: jurnal dibuka ulang (journalSeq) tanpa remount', () => {
  it('filter Jenis/Periode kembali ke bawaan saat jurnal dibuka ulang (setara remount)', async () => {
    await kit.show(<Host initialStall="s1" />, L);
    await click(sec('kind:sale'));
    await click(sec('period:today'));
    expect(cur('kind:sale')).toBe('true');
    await press('reopen-s2'); await settle();
    expect(cur('stall:s2')).toBe('true');
    expect(cur('kind:sale')).toBeNull();
    expect(cur('period:month')).toBe('true');
  });

  it('modal Catat Kas yang terbuka dari ringkasan tertutup saat jurnal dibuka ulang (versi remount menutupnya)', async () => {
    await kit.show(<Host />, L);
    await click(document.querySelector('[aria-label="Catat kas (tambah/ambil)"]')!);
    expect(document.body.textContent).toContain('Catat Kas Lapak');
    await press('reopen-s2'); await settle();
    // Kembali ke ringkasan lewat sidebar: modal lama (state adding milik WalletOverview yang tidak lagi di-remount) tidak boleh muncul kembali.
    await click(sec('overview')); await settle();
    expect(document.body.textContent).not.toContain('Catat Kas Lapak');
  });

  it('membuka ulang lapak yang sama memuat ulang jurnal dan hutang penitip (versi remount memuat ulang)', async () => {
    await kit.show(<Host initialStall="s1" />, L);
    const j0 = urls('/api/consign/wallet-journal').length;
    const o0 = urls('/api/consign/settlements').length;
    expect(j0).toBeGreaterThan(0);
    await press('reopen-same'); await settle();
    expect(urls('/api/consign/wallet-journal').length).toBeGreaterThan(j0);
    expect(urls('/api/consign/settlements').length).toBeGreaterThan(o0);
  });

  it('sidebar tidak dipasang ulang (nav sama) saat data tiba dan saat jurnal dibuka ulang', async () => {
    await kit.show(<Host initialStall="s1" />, L);
    const nav = document.querySelector('nav.dsk-sb');
    await press('reopen-s2'); await settle();
    expect(document.querySelector('nav.dsk-sb')).toBe(nav);
    expect(nav!.getAttribute('aria-label')).toBe('Filter Dompet Lapak');
  });
});
