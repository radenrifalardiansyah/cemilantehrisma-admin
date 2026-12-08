// @vitest-environment jsdom
// Pilot daftar Finder/Explorer: Dompet, Kategori, Pelanggan memakai tab NYATA (fetch di-mock). Aktif hanya bila jendela bergaya
// Finder/Explorer (ListChromeContext) DAN mode 'table'; di Klasik/mode 'card' markup lama tetap (tanpa header kolom).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import ToastProvider from '@/components/Toast';
import ConfirmProvider from '@/components/Confirm';
import { ListChromeContext, type ListChrome } from '@/lib/ListChromeContext';
import WalletsTab from '@/components/tabs/WalletsTab';
import CategoriesTab from '@/components/tabs/CategoriesTab';
import CustomersTab from '@/components/tabs/CustomersTab';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn() }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DATA: Record<string, unknown> = {
  '/api/wallets': { wallets: [{ id: 'w1', name: 'Kas Toko', type: 'cash', icon: 'Wallet', color: '#D4691E', isActive: true }, { id: 'w2', name: 'BCA', type: 'bank', bankName: 'BCA', icon: 'Wallet', color: '#0284C7', isActive: false }] },
  '/api/wallets/balances': { balances: { w1: 150000, w2: -5000 }, unassigned: 0 },
  '/api/wallet-transfers': { transfers: [] },
  '/api/master-banks': { banks: [] },
  '/api/categories': { categories: [{ id: 'keripik', name: 'Keripik', emoji: '🥔', description: 'Aneka keripik', order: 1 }] },
  '/api/products': { products: [{ category: 'keripik' }] },
  '/api/customers': { customers: [{ id: 'c1', name: 'Budi Santoso', phone: '0812', city: 'Bandung', type: 'personal', code: 'C-001', address: 'Jl. Merdeka 1' }] },
};

let host: HTMLDivElement; let root: Root;
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, json: async () => DATA[url.split('?')[0]] ?? {} })));
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

const show = async (chrome: ListChrome, ui: ReactNode) => {
  await act(async () => {
    root.render(<ToastProvider><ConfirmProvider><ListChromeContext.Provider value={chrome}>{ui}</ListChromeContext.Provider></ConfirmProvider></ToastProvider>);
  });
  await act(async () => { await new Promise(r => setTimeout(r, 30)); });
};
const heads = () => [...document.querySelectorAll('[role="columnheader"]')].map(h => h.textContent);
const btn = (label: string) => document.querySelector<HTMLButtonElement>(`.fl-row button[aria-label="${label}"]`)!;
const click = (el: Element) => act(async () => { (el as HTMLElement).click(); });

const TABS: { name: string; ui: () => ReactNode; key: string; headers: string[]; row: string }[] = [
  { name: 'Dompet', ui: () => <WalletsTab creds="x" />, key: 'wallets', headers: ['Pilih', 'No', 'Nama', 'Jenis', 'Saldo', 'Status', 'Aksi'], row: 'Kas Toko' },
  { name: 'Kategori', ui: () => <CategoriesTab creds="x" />, key: 'categories', headers: ['Pilih', 'Nama', 'ID', 'Deskripsi', 'Produk', 'Banner', 'Aksi'], row: 'Keripik' },
  { name: 'Pelanggan', ui: () => <CustomersTab creds="x" />, key: 'customers', headers: ['Pilih', 'Nama', 'Kode', 'Jenis', 'No. HP', 'Kota', 'Bergabung', 'Aksi'], row: 'Budi Santoso' },
];

describe.each(TABS)('daftar Finder/Explorer: $name', ({ ui, key, headers, row }) => {
  it.each(['finder', 'explorer'] as const)('chrome %s + tabel: header kolom + baris data, role tabel', async chrome => {
    await show(chrome, ui());
    expect(document.querySelector('[role="table"]')).not.toBeNull();
    expect(document.querySelector('.fl-list')!.getAttribute('data-style')).toBe(chrome);
    expect(heads()).toEqual(headers);
    expect(document.querySelector('.fl-row')!.textContent).toContain(row);
  });

  it('Klasik (tanpa chrome): tidak ada header kolom, markup lama', async () => {
    await show(null, ui());
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.querySelector('[role="columnheader"]')).toBeNull();
    expect(document.body.textContent).toContain(row);
  });

  it("chrome finder tetapi mode 'card': tanpa header kolom", async () => {
    localStorage.setItem(`viewMode:${key}`, 'card');
    await show('finder', ui());
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain(row);
  });
});

describe('aksi baris memanggil handler tab yang sama', () => {
  it('Dompet: Edit membuka dialog Edit Dompet; Nonaktifkan/Hapus tersedia per baris', async () => {
    await show('finder', <WalletsTab creds="x" />);
    expect(document.querySelectorAll('.fl-row')).toHaveLength(2);
    expect(document.querySelector('.fl-row[data-dim="true"]')!.textContent).toContain('BCA');
    await click(btn('Edit'));
    expect(document.body.textContent).toContain('Edit Dompet');
  });
  it('Kategori: Edit membuka dialog Edit Kategori; Hapus nonaktif karena ada produk', async () => {
    await show('explorer', <CategoriesTab creds="x" />);
    const del = document.querySelector<HTMLButtonElement>('.fl-row button[title^="Tidak bisa dihapus"]')!;
    expect(del.disabled).toBe(true);
    await click(btn('Edit'));
    expect(document.body.textContent).toContain('Edit Kategori');
  });
  it('Pelanggan: Edit membuka dialog; Lihat detail membuka/menutup detail selebar baris', async () => {
    await show('finder', <CustomersTab creds="x" />);
    expect(document.body.textContent).not.toContain('Jl. Merdeka 1');
    await click(btn('Lihat detail'));
    expect(document.querySelector('.fl-detail')!.textContent).toContain('Jl. Merdeka 1');
    await click(btn('Lihat detail'));
    expect(document.querySelector('.fl-detail')).toBeNull();
    await click(btn('Edit'));
    expect(document.body.textContent).toContain('Edit Pelanggan');
  });
  it('pilih massal: ceklis baris menyorot baris dan menampilkan jumlah dipilih', async () => {
    await show('finder', <CustomersTab creds="x" />);
    await click(document.querySelector('.fl-row [role="cell"] button')!);
    expect(document.querySelector('.fl-row')!.getAttribute('data-selected')).toBe('true');
    expect(document.body.textContent).toContain('1 dipilih');
  });
});
