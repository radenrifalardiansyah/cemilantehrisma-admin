// @vitest-environment jsdom
// PO Berperiode: filter Status (daftar) dan sub-tab (detail) di sidebar jendela. Tab NYATA di WindowFrame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PoPeriodsTab from '@/components/tabs/PoPeriodsTab';
import { setupKit, click, sec, secLabel, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const per = (id: string, name: string, status: string, effectiveOpen: boolean) =>
  ({ id, name, status, effectiveOpen, opensAt: '2026-01-01T00:00:00Z', closesAt: '2026-02-01T00:00:00Z', pickupDate: null, pickupNote: null, paymentNote: null, itemCount: 1, totalQuota: 10, totalOrdered: 2, orderCount: 1 });
const PERIODS = [per('a', 'Periode Alfa', 'draft', false), per('b', 'Periode Beta', 'open', true), per('c', 'Periode Gamma', 'closed', false), per('d', 'Periode Delta', 'draft', false)];
let kit: Kit;
beforeEach(() => {
  kit = setupKit({
    '/api/po-periods': { periods: PERIODS },
    '/api/po-periods/b': { period: { ...PERIODS[1], items: [] } },
  });
});
afterEach(() => kit.cleanup());
const tab = <PoPeriodsTab creds="x" can={() => true} />;
const L = { label: 'PO Berperiode' };
const text = () => document.body.textContent ?? '';
const shown = () => ['Alfa', 'Beta', 'Gamma', 'Delta'].filter(n => text().includes(`Periode ${n}`));
const fetchCount = () => vi.mocked(fetch).mock.calls.length;

describe('PO Berperiode: sidebar jendela', () => {
  it('daftar: grup Status dengan jumlah; Buka (lewat tanggal) tersembunyi bila 0', async () => {
    await kit.show(tab, L);
    const nav = document.querySelector('nav[aria-label="Filter PO Berperiode"]')!;
    expect([...nav.querySelectorAll('.dsk-sb-h')].map(h => h.textContent)).toEqual(['Status']);
    expect(secLabel('all')).toBe('Semua periode, 4');
    expect(secLabel('draft')).toBe('Draft, 2');
    expect(secLabel('open')).toBe('Buka, 1');
    expect(secLabel('closed')).toBe('Tutup, 1');
    expect(sec('lewat')).toBeNull();
    expect(sec('all').getAttribute('aria-current')).toBe('true');
  });
  it('klik memfilter; chip dan judul; x menghapus; tanpa fetch tambahan', async () => {
    await kit.show(tab, L);
    const before = fetchCount();
    await click(sec('draft'));
    expect(shown()).toEqual(['Alfa', 'Delta']);
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Draft');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('PO Berperiode / Draft');
    expect(document.querySelector('.dsk-status')!.textContent).toContain('2 dari 4 periode');
    await click(sec('closed'));
    expect(shown()).toEqual(['Gamma']);
    await click(document.querySelector('.dsk-chip button')!);
    expect(shown()).toHaveLength(4);
    expect(fetchCount()).toBe(before);
  });
  it('detail: sidebar berganti ke sub-tab, klik mengganti panel; kembali ke filter', async () => {
    await kit.show(tab, L);
    await click([...document.querySelectorAll('button')].find(b => b.textContent === 'Periode Beta')!);
    await kit.show(tab, L);
    const nav = document.querySelector('nav[aria-label="Sub-menu PO Berperiode"]')!;
    expect([...nav.querySelectorAll('.lbl')].map(l => l.textContent)).toEqual(['Produk & Kuota', 'Peserta', 'Rekap Produksi']);
    expect(document.querySelector('[role="tablist"]')).toBeNull();
    expect(sec('ringkasan').getAttribute('aria-current')).toBe('true');
    await click(sec('peserta'));
    expect(sec('peserta').getAttribute('aria-current')).toBe('true');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('PO Berperiode / Peserta');
    await click([...document.querySelectorAll('button')].find(b => /Semua periode/.test(b.textContent ?? '') && !b.closest('nav'))!);
    expect(document.querySelector('nav[aria-label="Filter PO Berperiode"]')).toBeTruthy();
  });
  it('Klasik: tanpa sidebar/chip/select status; daftar penuh', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelector('.dsk-chip')).toBeNull();
    expect(document.querySelector('select[aria-label="Filter status"]')).toBeNull();
    expect(shown()).toHaveLength(4);
  });
  it('Klasik detail: pill sub-tab tetap tampil', async () => {
    await kit.show(tab, { ...L, chrome: false });
    await click([...document.querySelectorAll('button')].find(b => b.textContent === 'Periode Beta')!);
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('[role="tablist"]')).toBeTruthy();
  });
  it('sidebar tersembunyi (600px): select status muncul dan memfilter', async () => {
    await kit.show(tab, { ...L, width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    const sel = document.querySelector<HTMLSelectElement>('select[aria-label="Filter status"]')!;
    expect(sel).toBeTruthy();
    const { pickSelect } = await import('@/components/tabs/sectionTestKit');
    await pickSelect(sel, 'closed');
    expect(shown()).toEqual(['Gamma']);
  });
});
