// @vitest-environment jsdom
// Riwayat Transfer di tab Dompet: daftar Finder/Explorer + toggle Tabel/Kartu gabungan di titlebar (tab NYATA, fetch di-mock).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import ToastProvider from '@/components/Toast';
import ConfirmProvider from '@/components/Confirm';
import { TopbarSlotContext } from '@/components/TopbarPortal';
import { ListChromeContext, type ListChrome } from '@/lib/ListChromeContext';
import WalletsTab from '@/components/tabs/WalletsTab';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn() }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const wal = (id: string, name: string) => ({ id, name, type: 'cash', icon: 'Wallet', color: '#D4691E', isActive: true });
const tr = (id: string, from: string, to: string, amount: number, note: string, closingLinks?: unknown[]) =>
  ({ id, fromWalletId: from, toWalletId: to, amount, date: '2026-11-12', note, closingLinks });
const DATA: Record<string, unknown> = {
  '/api/wallets': { wallets: [wal('w1', 'Kas Toko'), wal('w2', 'BCA Utama')] },
  '/api/wallets/balances': { balances: { w1: 500000, w2: 700000 }, unassigned: 0 },
  '/api/wallet-transfers': { transfers: [
    tr('t1', 'w1', 'w2', 125000, 'Setoran harian', [{ closingId: 'c1', amount: 125000, periodFrom: '2026-11-01', periodTo: '2026-11-07' }]),
    tr('t2', 'w2', 'w1', 40000, 'Ambil kas'),
  ] },
  '/api/master-banks': { banks: [] },
};

let host: HTMLDivElement; let slot: HTMLSpanElement; let root: Root; let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  localStorage.clear();
  fetchMock = vi.fn(async (url: string) => ({ ok: true, json: async () => DATA[url.split('?')[0]] ?? { deleted: 1 } }));
  vi.stubGlobal('fetch', fetchMock);
  host = document.createElement('div'); slot = document.createElement('span');
  document.body.append(host, slot); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); slot.remove(); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

const show = async (chrome: ListChrome, withSlot: boolean) => {
  const tree: ReactNode = <ToastProvider><ConfirmProvider><ListChromeContext.Provider value={chrome}><WalletsTab creds="x" /></ListChromeContext.Provider></ConfirmProvider></ToastProvider>;
  await act(async () => { root.render(withSlot ? <TopbarSlotContext.Provider value={slot}>{tree}</TopbarSlotContext.Provider> : tree); });
  await act(async () => { await new Promise(r => setTimeout(r, 30)); });
};
const click = (el: Element) => act(async () => { (el as HTMLElement).click(); });
const tables = () => [...document.querySelectorAll('.fl-list')];
const transferTable = () => document.querySelector('[role="table"][aria-label="Riwayat transfer antar dompet"]');
const heads = (t: Element) => [...t.querySelectorAll('[role="columnheader"]')].map(h => h.textContent);
const inlineToggles = () => document.querySelectorAll('div[role="group"][aria-label="Tampilan daftar"]');
const slotBtn = (label: string) => slot.querySelector<HTMLElement>(`[aria-label="${label}"]`)!;

describe('Riwayat Transfer: daftar Finder/Explorer', () => {
  it.each(['finder', 'explorer'] as const)('chrome %s + tabel: header kolom + baris, kolom data nyata', async chrome => {
    await show(chrome, true);
    const t = transferTable()!;
    expect(t).not.toBeNull();
    expect(t.getAttribute('data-style')).toBe(chrome);
    expect(heads(t)).toEqual(['Pilih', 'No', 'Tanggal', 'Dari → Ke', 'Catatan', 'Closing', 'Jumlah', 'Aksi']);
    const rows = t.querySelectorAll('.fl-row');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Kas Toko → BCA Utama');
    expect(rows[0].textContent).toContain('Setoran harian');
    expect(rows[0].textContent).toContain('Closing:');
  });

  it('aksi Edit dan Hapus memanggil handler yang sama dengan tampilan lama', async () => {
    await show('finder', true);
    await click(transferTable()!.querySelector('.fl-row button[aria-label="Edit"]')!);
    expect(document.body.textContent).toContain('Edit Transfer');
  });
  it('Hapus membuka konfirmasi dengan ringkasan transfer', async () => {
    await show('finder', true);
    await click(transferTable()!.querySelector('.fl-row button[aria-label="Hapus"]')!);
    expect(document.body.textContent).toContain('Hapus transfer Kas Toko → BCA Utama');
  });

  it('Klasik (tanpa chrome): tidak ada header kolom di daftar mana pun', async () => {
    await show(null, false);
    expect(tables()).toHaveLength(0);
    expect(document.querySelector('[role="columnheader"]')).toBeNull();
    expect(document.body.textContent).toContain('Setoran harian');
  });

  it("mode Kartu di chrome: kedua daftar tanpa header kolom", async () => {
    localStorage.setItem('viewMode:wallets', 'card');
    await show('finder', true);
    expect(tables()).toHaveLength(0);
    expect(document.body.textContent).toContain('Kas Toko → BCA Utama');
  });

  it('pilih massal: sorot baris; hapus massal hanya mengirim seleksi', async () => {
    await show('finder', true);
    const row = transferTable()!.querySelector('.fl-row')!;
    await click(row.querySelector('[role="cell"] button')!);
    expect(row.getAttribute('data-selected')).toBe('true');
    expect(document.body.textContent).toContain('1 dipilih');
    const bar = document.querySelector('.bulk-action-bar')!;
    await click([...bar.querySelectorAll('button')].find(b => b.textContent?.includes('Hapus'))!);
    await click([...document.querySelectorAll('button')].filter(b => b.textContent?.trim() === 'Hapus').pop()!);
    const call = fetchMock.mock.calls.find(c => String(c[0]).includes('/wallet-transfers/bulk-delete'))!;
    expect(JSON.parse((call[1] as { body: string }).body)).toEqual({ ids: ['t1'] });
  });

  it('mengubah pencarian membersihkan seleksi (seleksi selalu ⊆ terfilter)', async () => {
    await show('finder', true);
    await click(transferTable()!.querySelector('.fl-row [role="cell"] button')!);
    expect(document.querySelector('.bulk-action-bar')).not.toBeNull();
    const input = document.querySelector<HTMLInputElement>('input[placeholder^="Cari dompet asal"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'ambil');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(document.querySelector('.bulk-action-bar')).toBeNull();
    expect(transferTable()!.querySelectorAll('.fl-row')).toHaveLength(1);
  });
});

describe('toggle Tabel/Kartu gabungan', () => {
  it('di chrome: satu toggle titlebar, toggle inline kedua tidak ada, satu klik mengubah kedua daftar', async () => {
    await show('finder', true);
    expect(slot.querySelectorAll('.dsk-vt')).toHaveLength(1);
    expect(inlineToggles()).toHaveLength(0);
    expect(tables()).toHaveLength(2);
    await click(slotBtn('Tampilan kartu'));
    expect(tables()).toHaveLength(0);
    expect(document.body.textContent).toContain('Kas Toko → BCA Utama');   // kartu transfer
    await click(slotBtn('Tampilan tabel'));
    expect(tables()).toHaveLength(2);
  });

  it('di chrome: tidak menimpa pilihan localStorage milik transfer (hanya viewMode:wallets berubah)', async () => {
    localStorage.setItem('viewMode:wallet-transfers', 'card');
    await show('finder', true);
    expect(transferTable()).not.toBeNull();   // mengikuti toggle dompet (tabel), bukan 'card' tersimpan
    await click(slotBtn('Tampilan kartu'));
    expect(localStorage.getItem('viewMode:wallets')).toBe('card');
    expect(localStorage.getItem('viewMode:wallet-transfers')).toBe('card');
  });

  it('chrome tetapi tanpa slot titlebar: dua toggle inline terpisah (tidak ada kontrol hilang)', async () => {
    await show('finder', false);
    expect(inlineToggles()).toHaveLength(2);
    await click(inlineToggles()[1].querySelector('[aria-label="Tampilan kartu"]')!);
    expect(tables()).toHaveLength(1);   // hanya dompet yang masih Finder
    expect(transferTable()).toBeNull();
  });

  it('di luar chrome: dua toggle terpisah dengan penyimpanan terpisah', async () => {
    await show(null, false);
    expect(inlineToggles()).toHaveLength(2);
    await click(inlineToggles()[1].querySelector('[aria-label="Tampilan kartu"]')!);
    expect(localStorage.getItem('viewMode:wallet-transfers')).toBe('card');
    expect(localStorage.getItem('viewMode:wallets')).toBeNull();
  });
});
