// @vitest-environment jsdom
// Rekap Harian Mitra: daftar Finder/Explorer di jendela berchrome (tampilan Tabel); Klasik/Kartu tetap markup lama; aksi massal = seleksi ∩ terfilter.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MitraDailyReportTab from '@/components/tabs/MitraDailyReportTab';
import { setupKit, click, sec, rowTexts, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const sc = (id: string, name: string, isActive: boolean, totals: Record<string, number> = {}) => ({
  locationId: id, locationName: name, code: id.toUpperCase(), contactName: 'Budi', contactPhone: '0812', isActive, days: [], products: [],
  totals: { kirim: 0, nilaiKirim: 0, jual: 0, nilaiJual: 0, retur: 0, reject: 0, selisih: 0, transferMasuk: 0, transferKeluar: 0, ...totals },
  realisasiPct: null, stokAwalPeriode: 3, stokAkhirPeriode: 7, currentStock: 7, currentStockValue: 0,
});
const SECTIONS = [
  sc('m1', 'Alpha', true, { kirim: 12, nilaiKirim: 1200000, jual: 8, nilaiJual: 800000, retur: 2, reject: 1, transferMasuk: 4, transferKeluar: 5, selisih: 400000 }),
  sc('m2', 'Beta', true), sc('m3', 'Gamma', true), sc('m4', 'Delta', false),
];
const routes = () => ({ '/api/consignment/daily-report': { sections: SECTIONS } });
let kit: Kit;
beforeEach(() => { kit = setupKit(routes()); localStorage.setItem('viewMode:mitra-daily-report', 'table'); });
afterEach(() => kit.cleanup());
const tab = <MitraDailyReportTab creds="x" />;
const L = { label: 'Rekap Harian Mitra' };
const table = () => document.querySelector('[role="table"][aria-label="Daftar rekap harian mitra"]');
const boxes = () => [...document.querySelectorAll<HTMLButtonElement>('button')].filter(b => b.className.includes('w-[18px]'));
const rowOf = (t: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(t))!;
const narrowText = (row: Element) => [...row.querySelectorAll('[role="cell"]')].filter(c => !c.className.includes('fl-hide-')).map(c => c.textContent).join(' ');
const status = () => document.querySelector('.dsk-status')!.textContent ?? '';

describe('Rekap Harian Mitra: daftar Finder/Explorer', () => {
  it('role=table, header kolom, satu baris per mitra, baris total di bawah daftar', async () => {
    await kit.show(tab, L);
    const t = table()!;
    expect(t).not.toBeNull();
    expect([...t.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['Pilih', 'No', 'Mitra', 'Nilai Kirim', 'Nilai Terjual', 'Selisih', 'Stok', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(4);
    expect(document.body.textContent).toContain('Total (4 mitra)');
  });
  it('total di FOOTER dalam .fl-list (bukan teks lepas); Klasik tetap punya baris total lama', async () => {
    await kit.show(tab, L);
    const list = document.querySelector('.fl-list')!;
    const foot = list.querySelector('.fl-foot')!;
    expect(list.lastElementChild).toBe(foot);
    const t = foot.textContent!;
    for (const x of ['Total (4 mitra)', 'Stok 12→28', 'Kirim 12', 'Terjual 8', 'Retur 2', 'Reject 1', 'Transfer masuk 4', 'keluar 5', 'Selisih']) expect(t).toContain(x);
    expect(document.body.textContent!.split('Total (4 mitra)').length - 1).toBe(1);
    kit.cleanup(); kit = setupKit(routes());
    localStorage.setItem('viewMode:mitra-daily-report', 'table');
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('.fl-foot')).toBeNull();
    expect(document.body.textContent).toContain('Total (4 mitra)');
  });
  it('lebar sempit: kontak, stok, kirim, terjual, retur, reject, transfer, selisih tetap terlihat tanpa sel fl-hide-*', async () => {
    await kit.show(tab, L);
    const v = narrowText(rowOf('Alpha'));
    for (const x of ['Alpha', 'Budi · 0812', 'Stok 3→7', 'Kirim 12', 'Terjual 8', 'Retur 2', 'Reject 1', 'Transfer masuk 4 / keluar 5', 'Selisih']) expect(v).toContain(x);
    // Kolom Nilai Kirim/Nilai Terjual/Selisih/Stok memang disembunyikan di bawah 560/760px; semua angkanya sudah ada di sel Mitra (di atas).
    expect([...document.querySelectorAll('.fl-head [class*="fl-hide-"]')].map(h => h.textContent)).toEqual(['Nilai Kirim', 'Nilai Terjual', 'Selisih', 'Stok']);
    expect(rowOf('Alpha').querySelector('button[aria-label="Lihat laporan"]')).not.toBeNull();
    expect(rowOf('Alpha').querySelector('button[aria-label="PDF mitra ini"]')).not.toBeNull();
  });
  it('mitra nonaktif diredupkan (data-dim); checkbox berlabel saat finder aktif', async () => {
    await kit.show(tab, L);
    expect(rowOf('Delta').getAttribute('data-dim')).toBe('true');
    expect(rowOf('Alpha').getAttribute('data-dim')).toBeNull();
    expect(boxes()[0].getAttribute('aria-label')).toBe('Pilih semua di halaman ini');
    expect(boxes()[1].getAttribute('aria-label')).toBe('Pilih mitra Alpha');
  });
  it('seleksi menandai baris; aksi massal = seleksi ∩ terfilter; filter, pencarian, dan toggle aktivitas mengosongkan seleksi', async () => {
    await kit.show(tab, L);
    await click(boxes()[1]);
    expect(rowOf('Alpha').getAttribute('data-selected')).toBe('true');
    expect(status()).toContain('4 dari 4 mitra · 1 dipilih');
    await click(sec('aktif'));
    expect(document.body.textContent).not.toContain('dipilih');
    await click(boxes()[0]);
    expect(status()).toContain('3 dari 4 mitra · 3 dipilih');   // bukan 4
    await click(sec('nonaktif'));
    expect(document.body.textContent).not.toContain('dipilih');
    await click(boxes()[0]);
    expect(status()).toContain('1 dari 4 mitra · 1 dipilih');
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama mitra"]')!, 'zzz');
    expect(document.body.textContent).not.toContain('dipilih');
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama mitra"]')!, '');
    await click(sec('semua'));
    await click(boxes()[0]);
    expect(status()).toContain('4 dipilih');
    await click(document.querySelector<HTMLButtonElement>('button[aria-label="Hanya yang ada aktivitas"]')!);
    expect(document.body.textContent).not.toContain('dipilih');
    expect(rowTexts()).toHaveLength(0);
  });
  it('Klasik tanpa chrome dan Kartu: tanpa .fl-list dan checkbox tanpa label', async () => {
    kit.cleanup(); kit = setupKit(routes());
    localStorage.setItem('viewMode:mitra-daily-report', 'table');
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.querySelector('table')).not.toBeNull();
    expect(boxes().every(b => !b.hasAttribute('aria-label'))).toBe(true);
    kit.cleanup(); kit = setupKit(routes());
    localStorage.setItem('viewMode:mitra-daily-report', 'card');
    await kit.show(tab, L);
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Alpha');
    expect(boxes().every(b => !b.hasAttribute('aria-label'))).toBe(true);
  });
});
