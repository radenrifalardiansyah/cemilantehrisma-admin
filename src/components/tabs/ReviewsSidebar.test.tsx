// @vitest-environment jsdom
// Ulasan: filter Semua/Menunggu/Disetujui di sidebar jendela (daftar tidak dikonversi ke FinderList). Tab NYATA di WindowFrame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ReviewsTab from '@/components/tabs/ReviewsTab';
import { setupKit, click, sec, secLabel, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const rv = (id: string, customerName: string, approved: boolean) => ({ id, customerName, rating: 5, comment: `komentar ${customerName}`, approved });
const REVIEWS = [rv('a', 'Ani', false), rv('b', 'Bima', true), rv('c', 'Cici', true), rv('d', 'Dodi', false), rv('e', 'Edo', false)];
let kit: Kit;
beforeEach(() => { kit = setupKit({ '/api/reviews': { reviews: REVIEWS } }); });
afterEach(() => kit.cleanup());
const tab = <ReviewsTab creds="x" />;
const L = { label: 'Ulasan' };
const text = () => document.body.textContent ?? '';
const shown = () => ['Ani', 'Bima', 'Cici', 'Dodi', 'Edo'].filter(n => text().includes(`komentar ${n}`));
const pill = (label: string) => [...document.querySelectorAll('button')].find(b => b.textContent === label && !b.closest('nav'));

describe('Ulasan: sidebar jendela', () => {
  it('berisi Semua/Menunggu/Disetujui dengan jumlah dari data; pill header disembunyikan', async () => {
    await kit.show(tab, L);
    expect(document.querySelector('nav[aria-label="Filter Ulasan"]')).not.toBeNull();
    expect(secLabel('all')).toBe('Semua ulasan, 5');
    expect(secLabel('pending')).toBe('Menunggu, 3');
    expect(secLabel('approved')).toBe('Disetujui, 2');
    expect(pill('Menunggu')).toBeUndefined();
  });
  it('klik memfilter; chip dan judul; x menghapus', async () => {
    await kit.show(tab, L);
    await click(sec('approved'));
    expect(shown()).toEqual(['Bima', 'Cici']);
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Disetujui');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Ulasan / Disetujui');
    expect(document.querySelector('.dsk-status')!.textContent).toContain('2 dari 5 ulasan');
    await click(document.querySelector('.dsk-chip button')!);
    expect(shown()).toHaveLength(5);
  });
  it('seleksi dibersihkan saat filter dan pencarian berubah', async () => {
    await kit.show(tab, L);
    const box = () => [...document.querySelectorAll<HTMLButtonElement>('button')].filter(b => b.className.includes('w-[18px]'))[1];   // [0] = pilih semua
    await click(box());
    expect(text()).toContain('1 dipilih');
    await click(sec('pending'));
    expect(text()).not.toContain('1 dipilih');
    await click(box());
    expect(text()).toContain('1 dipilih');
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama"]')!, 'Ani');
    expect(text()).not.toContain('1 dipilih');
  });
  it('Klasik: pill header ada, tanpa sidebar/chip', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelector('.dsk-chip')).toBeNull();
    expect(pill('Menunggu')).toBeTruthy();
    expect(shown()).toHaveLength(5);
  });
  it('sidebar tersembunyi (600px): pill tampil lagi dan berfungsi', async () => {
    await kit.show(tab, { ...L, width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    await click(pill('Disetujui')!);
    expect(shown()).toEqual(['Bima', 'Cici']);
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Disetujui');
  });
});
