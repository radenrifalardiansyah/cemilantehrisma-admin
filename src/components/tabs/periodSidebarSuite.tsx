// Rangkaian tes bersama sidebar Periode (Laporan Produk / Penjualan Kasir Lapak / Penjualan Lapak). Bukan file tes.
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { ReactNode } from 'react';
import { SECTION_TAB_IDS } from '@/components/desktop/section-tabs';
import { setupKit, click, sec, type Kit } from '@/components/tabs/sectionTestKit';

const IDS = ['today', '7d', '30d', 'month', 'year', 'custom'];
const NAMES = ['Hari Ini', '7 Hari', '30 Hari', 'Bulan Ini', 'Tahun Ini', 'Custom'];

interface Opts { name: string; tabId: string; label: string; nav: string; defaultPeriod: string; path: string; routes: Record<string, unknown>; ui: ReactNode; extra?: () => void }

export function periodSidebarSuite(o: Opts) {
  let kit: Kit;
  beforeEach(() => {
    kit = setupKit(o.routes);
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  });
  afterEach(() => kit.cleanup());
  const L = { label: o.label, tab: o.tabId };
  const pills = (name: string) => [...document.querySelectorAll('button')].filter(b => b.textContent?.trim() === name && !b.closest('nav'));
  const reportUrls = () => (fetch as unknown as Mock).mock.calls.map(c => String(c[0])).filter(u => u.split('?')[0].endsWith(o.path));
  const lastRange = () => { const u = new URL(reportUrls().at(-1)!, 'http://x'); return `${u.searchParams.get('from')}..${u.searchParams.get('to')}`; };

  describe(`${o.name}: sidebar Periode`, () => {
    it('terdaftar di SECTION_TAB_IDS', () => { expect(SECTION_TAB_IDS.has(o.tabId)).toBe(true); });
    it('grup Periode, item = preset, aktif = periode saat ini, pill lama tersembunyi', async () => {
      await kit.show(o.ui, L);
      const nav = document.querySelector(`nav[aria-label="${o.nav}"]`)!;
      expect(nav).not.toBeNull();
      expect(nav.textContent).toContain('Periode');
      expect([...nav.querySelectorAll('.lbl')].map(l => l.textContent)).toEqual(NAMES);
      expect(sec(o.defaultPeriod).getAttribute('aria-current')).toBe('true');
      for (const id of IDS.filter(i => i !== o.defaultPeriod)) expect(sec(id).getAttribute('aria-current')).toBeNull();
      for (const n of NAMES) expect(pills(n)).toHaveLength(0);
      expect(document.querySelector('.dsk-title')!.textContent).toBe(`${o.label} / ${NAMES[IDS.indexOf(o.defaultPeriod)]}`);
    });
    it('klik mengganti periode: aria-current pindah, judul berubah, laporan dimuat ulang dengan rentang baru', async () => {
      await kit.show(o.ui, L);
      const before = lastRange();
      await click(sec('year'));
      expect(sec('year').getAttribute('aria-current')).toBe('true');
      expect(sec(o.defaultPeriod).getAttribute('aria-current')).toBeNull();
      expect(document.querySelector('.dsk-title')!.textContent).toBe(`${o.label} / Tahun Ini`);
      expect(lastRange()).not.toBe(before);
      expect(lastRange()).toMatch(/^\d{4}-01-01\.\.\d{4}-12-31$/);
    });
    it('Custom di sidebar memunculkan input tanggal di konten', async () => {
      await kit.show(o.ui, L);
      expect(document.body.textContent).not.toContain('s/d');
      await click(sec('custom'));
      expect(sec('custom').getAttribute('aria-current')).toBe('true');
      expect(document.body.textContent).toContain('s/d');
    });
    it('Klasik/tanpa chrome: pill lama tampil tanpa sidebar dan tetap berfungsi', async () => {
      await kit.show(o.ui, { ...L, chrome: false });
      expect(document.querySelector('[data-sec]')).toBeNull();
      for (const n of NAMES) expect(pills(n).length).toBeGreaterThan(0);
      await click(pills('Tahun Ini')[0]);
      expect(lastRange()).toMatch(/^\d{4}-01-01\.\.\d{4}-12-31$/);
    });
    it('sidebar tersembunyi (jendela sempit): pill lama kembali dan berfungsi', async () => {
      await kit.show(o.ui, { ...L, width: 600 });
      expect(document.querySelector('nav')).toBeNull();
      for (const n of NAMES) expect(pills(n)).toHaveLength(1);
      await click(pills('Tahun Ini')[0]);
      expect(lastRange()).toMatch(/^\d{4}-01-01\.\.\d{4}-12-31$/);
    });
    o.extra?.();
  });
}
