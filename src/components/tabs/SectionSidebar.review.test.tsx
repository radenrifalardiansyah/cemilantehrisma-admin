// @vitest-environment jsdom
// Tes review (Aisha): celah di tes sidebar isi menu. Beberapa tes SENGAJA gagal (membuktikan bug), lihat laporan review.
import { afterEach, describe, expect, it, vi } from 'vitest';
import CustomersTab from '@/components/tabs/CustomersTab';
import CategoriesTab from '@/components/tabs/CategoriesTab';
import SuppliersTab from '@/components/tabs/SuppliersTab';
import { setupKit, click, sec, secLabel, rowTexts, pickSelect, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

let kit: Kit;
afterEach(() => kit?.cleanup());

const cu = (id: string, name: string, p: Record<string, unknown> = {}) => ({ id, name, phone: '0812', code: `PLG${id}`, ...p });
const oldSec = Math.floor(new Date(2020, 0, 15, 12).getTime() / 1000);

describe('Pelanggan: kota & bulan (celah)', () => {
  it('maksimal 8 kota di sidebar; urut jumlah menurun lalu abjad; "Tanpa kota" hanya bila ada', async () => {
    const cities = ['K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7', 'K8', 'K9', 'K10'];
    const customers = cities.flatMap((c, i) => Array.from({ length: i === 9 ? 3 : 1 }, (_, j) => cu(`${i}-${j}`, `P${i}${j}`, { city: c })));
    kit = setupKit({ '/api/customers': { customers } });
    await kit.show(<CustomersTab creds="x" />, { label: 'Pelanggan' });
    const ids = [...document.querySelectorAll('[data-sec^="city:"]')].map(b => b.getAttribute('data-sec'));
    expect(ids).toHaveLength(8);
    expect(ids[0]).toBe('city:k10');                 // 3 pelanggan: paling atas
    expect(ids).not.toContain('city:');              // semua punya kota
    expect(secLabel('city:k10')).toBe('K10, 3');
  });

  it('"Baru bulan ini": detik pertama bulan ini dihitung, satu detik sebelumnya tidak', async () => {
    const n = new Date();
    const first = Math.floor(new Date(n.getFullYear(), n.getMonth(), 1, 0, 0, 0).getTime() / 1000);
    kit = setupKit({ '/api/customers': { customers: [cu('1', 'Awal', { createdAt: { seconds: first } }), cu('2', 'Lalu', { createdAt: { seconds: first - 1 } }), cu('3', 'Lama', { createdAt: { seconds: oldSec } })] } });
    await kit.show(<CustomersTab creds="x" />, { label: 'Pelanggan' });
    expect(secLabel('new:month')).toBe('Baru bulan ini, 1');
    await click(sec('new:month'));
    expect(rowTexts()).toHaveLength(1);
    expect(rowTexts()[0]).toContain('Awal');
  });

  // BUG: di jendela sempit select pengganti (kota) dan filter Jenis header tampil bersamaan; memilih Jenis tidak mereset kota,
  // sehingga dua filter aktif tetapi chip/select hanya menyebut Jenis -> baris tersembunyi tanpa petunjuk.
  it('jendela sempit: memilih Jenis di header setelah kota di select tidak boleh menyisakan filter kota tersembunyi', async () => {
    const customers = [cu('1', 'Andi', { city: 'Bandung' }), cu('2', 'CV Maju', { type: 'company', city: 'Jakarta' }), cu('3', 'Budi', { city: 'Jakarta' })];
    kit = setupKit({ '/api/customers': { customers } });
    await kit.show(<CustomersTab creds="x" />, { label: 'Pelanggan', width: 600 });
    await pickSelect(document.querySelector<HTMLSelectElement>('select[aria-label="Filter pelanggan"]')!, 'city:jakarta');
    expect(rowTexts()).toHaveLength(2);
    // buka filter Jenis header (FilterSelect) dan pilih Personal
    await click(document.querySelector<HTMLElement>('input[placeholder="Cari jenis…"]') ?? [...document.querySelectorAll('button')].find(b => /Semua Jenis/.test(b.textContent ?? ''))!);
    const opt = [...document.querySelectorAll<HTMLElement>('[role=option], li, button')].find(e => e.textContent?.trim() === 'Personal')!;
    await click(opt);
    const chip = document.querySelector('.dsk-chip')?.textContent ?? '';
    // Benar: hanya Jenis aktif -> Andi & Budi (2 baris), ATAU chip menyebut kota juga. Aktual: 1 baris (Budi), chip hanya "Personal".
    expect(rowTexts().length === 2 || /Jakarta/.test(chip)).toBe(true);
  });
});

describe('Kategori: select pengganti (celah)', () => {
  // BUG: SectionFilterControls tidak meneruskan `disabled` item ke <option>; sebelum productCounts valid (atau /api/products gagal)
  // user bisa memilih "Tanpa produk" -> semua kategori tampil "tanpa produk".
  it('jendela sempit + /api/products gagal: opsi filter berbasis produk harus disabled', async () => {
    kit = setupKit({ '/api/categories': { categories: [{ id: 'teh', name: 'Teh', emoji: 'x' }, { id: 'kopi', name: 'Kopi', emoji: 'x' }] }, '/api/products': { __status: 500 } });
    await kit.show(<CategoriesTab creds="x" />, { label: 'Kategori', width: 600 });
    const o = document.querySelector<HTMLOptionElement>('select[aria-label="Filter kategori"] option[value="prod:tanpa"]')!;
    expect(o).not.toBeNull();
    expect(o.disabled).toBe(true);
  });
});

describe('Supplier: beban baca endpoint hutang (celah)', () => {
  const routes = () => ({ '/api/suppliers': { suppliers: [{ id: 's1', name: 'UD Tani', code: 'S1', pic: '', phone: '1', address: 'a', note: '' }] }, '/api/material-purchases/payables': { summary: {}, suppliers: [] } });
  const payableCalls = () => vi.mocked(fetch).mock.calls.filter(c => String(c[0]).includes('/payables')).length;

  it('Klasik (tanpa jendela chrome): tidak perlu memuat /payables karena filter hutang tidak dipakai', async () => {
    kit = setupKit(routes());
    await kit.show(<SuppliersTab creds="x" />, { label: 'Supplier', chrome: false });
    expect(payableCalls()).toBe(0);
  });

  it('jendela chrome: /payables dimuat tepat sekali saat mount (tanpa polling)', async () => {
    kit = setupKit(routes());
    await kit.show(<SuppliersTab creds="x" />, { label: 'Supplier' });
    expect(payableCalls()).toBe(1);
  });
});

describe('Reseller: seleksi tidak hidup lagi setelah filter dilonggarkan (celah)', () => {
  it('pilih baris, saring sampai tersembunyi, lalu tampilkan semua: seleksi harus sudah kosong', async () => {
    const { default: ResellersTab } = await import('@/components/tabs/ResellersTab');
    const rs = (id: string, name: string, status: string) => ({ id, name, phone: '0812', status });
    kit = setupKit({ '/api/resellers': { resellers: [rs('r1', 'Reseller Alfa', 'pending'), rs('r2', 'Reseller Delta', 'rejected')] }, '/api/customers': { customers: [] }, '/api/master-banks': { banks: [] } });
    await kit.show(<ResellersTab creds="x" />, { label: 'Reseller' });
    const checkbox = () => (document.querySelector<HTMLElement>('.fl-row [aria-label^="Pilih reseller "]') ?? [...document.querySelectorAll<HTMLButtonElement>('button')].find(b => b.className.includes('w-[18px]') && b.closest('.card') && !b.closest('.card')!.textContent?.includes('di halaman ini')))!;
    await click(checkbox());
    expect(document.body.textContent).toContain('1 dipilih');
    await click(sec('status:rejected'));
    await click(sec('all'));
    expect(document.body.textContent).not.toContain('1 dipilih');
  });
});
