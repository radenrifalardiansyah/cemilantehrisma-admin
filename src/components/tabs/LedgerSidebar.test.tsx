// @vitest-environment jsdom
// Pemasukan dan Pengeluaran: filter sidebar jendela (grup Kategori dan Dompet) di atas state filter header. Tab NYATA di WindowFrame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentType } from 'react';
import IncomeTab from '@/components/tabs/IncomeTab';
import ExpensesTab from '@/components/tabs/ExpensesTab';
import { setupKit, click, sec, secLabel, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const WALLETS = [
  { id: 'w1', name: 'Kas', type: 'cash', icon: '', color: '', initialBalance: 0, isActive: true, order: 1 },
  { id: 'w2', name: 'BCA', type: 'bank', icon: '', color: '', initialBalance: 0, isActive: true, order: 2 },
  { id: 'w3', name: 'Lama', type: 'bank', icon: '', color: '', initialBalance: 0, isActive: false, order: 3 },
];
const row = (n: number, category: string, walletId: string | null) => ({ id: `r${n}`, category, description: `Baris${n}`, amount: 1000 * n, date: '2026-12-01', note: '', walletId });

interface Cfg { name: string; label: string; Tab: ComponentType<{ creds: string }>; listPath: string; listKey: string; noun: string; extra: Record<string, unknown>; cats: [string, string, string]; zeroCat: string }
const CFGS: Cfg[] = [
  { name: 'Pemasukan', label: 'Pemasukan', Tab: IncomeTab, listPath: '/api/income', listKey: 'income', noun: 'pemasukan', extra: { '/api/orders': { orders: [] }, '/api/consignment/recap': { recaps: [] } }, cats: ['Komisi', 'Bunga Bank', 'Lainnya'], zeroCat: 'Penjualan Lain' },
  { name: 'Pengeluaran', label: 'Pengeluaran', Tab: ExpensesTab, listPath: '/api/expenses', listKey: 'expenses', noun: 'pengeluaran', extra: {}, cats: ['Sewa', 'Gaji', 'Lainnya'], zeroCat: 'Listrik & Air' },
];

const statusText = () => document.querySelector('.dsk-status')!.textContent ?? '';
const title = () => document.querySelector('.dsk-title')!.textContent;
const chip = () => document.querySelector('.dsk-chip')?.textContent ?? '';
const boxes = () => [...document.querySelectorAll('button')].filter(b => b.className.includes('w-[18px]'));   // [0] = pilih semua, sisanya per baris
const headerFilter = (text: string) => [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === text && !b.closest('nav') && !b.closest('[data-popover-layer]'));
const pickHeader = async (trigger: string, option: string) => {
  await click(headerFilter(trigger)!);
  await click([...document.querySelectorAll<HTMLElement>('[data-popover-layer] button')].find(b => b.textContent?.trim() === option)!);
};

for (const cfg of CFGS) {
  describe(`${cfg.name}: sidebar jendela`, () => {
    let kit: Kit;
    const [A, B, C] = cfg.cats;
    // 5 baris: A x2 (Kas), B x1 (BCA), C x1 (tanpa dompet), tanpa kategori x1 (tanpa dompet)
    const ROWS = [row(1, A, 'w1'), row(2, A, 'w1'), row(3, B, 'w2'), row(4, C, null), row(5, '', null)];
    const routes = (rows: unknown[] = ROWS) => ({ [cfg.listPath]: { [cfg.listKey]: rows }, '/api/wallets': { wallets: WALLETS }, '/api/wallets/balances': { balances: {} }, ...cfg.extra });
    const L = { label: cfg.label };
    const tab = <cfg.Tab creds="x" />;
    beforeEach(() => { kit = setupKit(routes()); });
    afterEach(() => kit.cleanup());

    it('berisi grup Kategori dan Dompet dengan jumlah dari data termuat; nol redup tapi bisa diklik', async () => {
      await kit.show(tab, L);
      const nav = document.querySelector(`nav[aria-label="Filter ${cfg.label}"]`)!;
      expect([...nav.querySelectorAll('.dsk-sb-h')].map(h => h.textContent)).toEqual(['Kategori', 'Dompet']);
      expect(secLabel('all')).toBe(`Semua ${cfg.noun}, 5`);
      expect(secLabel(`cat:${A}`)).toBe(`${A}, 2`);
      expect(secLabel(`cat:${B}`)).toBe(`${B}, 1`);
      expect(secLabel('cat:__none')).toBe('Tanpa kategori, 1');
      expect(secLabel('wal:w1')).toBe('Kas, 2');
      expect(secLabel('wal:w2')).toBe('BCA, 1');
      expect(secLabel('wal:w3')).toBe('Lama (nonaktif), 0');
      expect(secLabel('wal:tanpa')).toBe('Tanpa dompet, 2');
      const zero = [...document.querySelectorAll<HTMLButtonElement>('[data-sec]')].find(b => b.dataset.sec === `cat:${cfg.zeroCat}`)!;   // id memuat '&': hindari selector atribut
      expect(zero.getAttribute('data-zero')).toBe('true');
      expect(zero.disabled).toBe(false);
      // urut jumlah menurun
      const ids = [...nav.querySelectorAll('[data-sec]')].map(b => b.getAttribute('data-sec'));
      expect(ids.indexOf(`cat:${A}`)).toBeLessThan(ids.indexOf(`cat:${B}`));
    });

    it('Kategori dibatasi 8 teratas menurut jumlah (kategori terpilih tetap ikut tampil)', async () => {
      kit.cleanup();
      // 12 kategori berbeda dengan jumlah berbeda (K1 terbanyak) + 'Rare' berjumlah 1 di antara yang terpotong
      const rows: ReturnType<typeof row>[] = [];
      let n = 0;
      for (let k = 1; k <= 12; k++) for (let j = 0; j < 13 - k; j++) rows.push(row(++n, `K${k}`, 'w1'));
      kit = setupKit(routes(rows));
      await kit.show(tab, L);
      const catIds = [...document.querySelectorAll('[data-sec^="cat:"]')].map(b => b.getAttribute('data-sec'));
      expect(catIds).toHaveLength(8);
      expect(catIds[0]).toBe('cat:K1');
      expect(catIds).not.toContain('cat:K12');
      expect(secLabel('cat:K8')).toBe('K8, 5');
    });

    it('klik memfilter; satu filter aktif (grup lain mereset); chip, judul, status; hapus lewat chip', async () => {
      await kit.show(tab, L);
      await click(sec(`cat:${A}`));
      expect(statusText()).toContain(`2 dari 5 ${cfg.noun}`);
      expect(title()).toBe(`${cfg.label} / Kategori ${A}`);
      expect(chip()).toContain(`Filter: Kategori ${A}`);
      expect(document.body.textContent).toContain('Baris1');
      expect(document.body.textContent).not.toContain('Baris3');
      await click(sec('wal:w2'));                       // grup lain: kategori lama direset
      expect(sec(`cat:${A}`).getAttribute('aria-current')).toBeNull();
      expect(sec('wal:w2').getAttribute('aria-current')).toBe('true');
      expect(statusText()).toContain(`1 dari 5 ${cfg.noun}`);
      expect(chip()).toContain('Filter: Dompet BCA');
      expect(document.body.textContent).toContain('Baris3');
      expect(document.body.textContent).not.toContain('Baris1');
      await click(sec('cat:__none'));
      expect(statusText()).toContain(`1 dari 5 ${cfg.noun}`);
      expect(document.body.textContent).toContain('Baris5');
      await click(sec('wal:tanpa'));
      expect(statusText()).toContain(`2 dari 5 ${cfg.noun}`);
      await click(document.querySelector('.dsk-chip button')!);
      expect(statusText()).toContain(`5 dari 5 ${cfg.noun}`);
      expect(document.querySelector('.dsk-chip')).toBeNull();
      expect(sec('all').getAttribute('aria-current')).toBe('true');
    });

    it('seleksi dibersihkan saat filter berubah; pilih semua hanya baris terfilter', async () => {
      await kit.show(tab, L);
      await click(boxes()[1]);
      expect(document.body.textContent).toContain('1 dipilih');
      await click(sec('wal:w1'));
      expect(document.body.textContent).not.toContain('1 dipilih');
      await click(boxes()[0]);                           // pilih semua di halaman terfilter (2 baris, bukan 5)
      expect(document.body.textContent).toContain('2 dipilih');
      await click(sec('wal:w2'));
      expect(document.body.textContent).not.toContain('dipilih');
    });

    it('filter header disembunyikan saat sidebar tampil', async () => {
      await kit.show(tab, L);
      expect(headerFilter('Semua Kategori')).toBeUndefined();
      expect(headerFilter('Semua Dompet')).toBeUndefined();
    });

    it('Klasik: tanpa sidebar, chip; kontrol filter lama utuh dan berfungsi', async () => {
      await kit.show(tab, { ...L, chrome: false });
      expect(document.querySelector('[data-sec]')).toBeNull();
      expect(document.querySelector('.dsk-chip')).toBeNull();
      expect(headerFilter('Semua Kategori')).toBeDefined();
      expect(headerFilter('Semua Dompet')).toBeDefined();
      expect(document.querySelector('select[aria-label="Filter"]')).toBeNull();
      await pickHeader('Semua Kategori', A);
      expect(document.body.textContent).toContain('Baris1');
      expect(document.body.textContent).not.toContain('Baris3');
    });

    it('sidebar tersembunyi (600px): kontrol header muncul lagi; chip menyebut kategori dan dompet bila keduanya aktif', async () => {
      await kit.show(tab, { ...L, width: 600 });
      expect(document.querySelector('nav')).toBeNull();
      expect(headerFilter('Semua Kategori')).toBeDefined();
      await pickHeader('Semua Kategori', A);
      expect(chip()).toContain(`Filter: Kategori ${A}`);
      await pickHeader('Semua Dompet', 'Kas');
      expect(chip()).toContain(`Kategori ${A} · Dompet Kas`);
      expect(document.body.textContent).toContain('Baris1');
      expect(document.body.textContent).not.toContain('Baris3');
      await click(document.querySelector('.dsk-chip button')!);          // hapus: keduanya dibersihkan
      expect(document.body.textContent).toContain('Baris3');
      expect(document.querySelector('.dsk-chip')).toBeNull();
    });

    it('tidak ada fetch tambahan: jumlah panggilan sama dengan Klasik', async () => {
      const count = () => vi.mocked(fetch).mock.calls.map(c => String(c[0]).split('?')[0]).sort().join(',');
      await kit.show(tab, L);
      const inChrome = count();
      kit.cleanup();
      kit = setupKit(routes());
      await kit.show(tab, { ...L, chrome: false });
      expect(inChrome).toBe(count());
      await click(headerFilter('Semua Kategori')!);                        // interaksi filter tidak memicu fetch
    });

    it('dompet gagal dimuat: grup Dompet tidak ada; daftar tetap penuh', async () => {
      kit.cleanup();
      kit = setupKit({ ...routes(), '/api/wallets': { __status: 500 } });
      await kit.show(tab, L);
      expect([...document.querySelectorAll('.dsk-sb-h')].map(h => h.textContent)).toEqual(['Kategori']);
      expect(statusText()).toContain(`5 dari 5 ${cfg.noun}`);
    });
  });
}
