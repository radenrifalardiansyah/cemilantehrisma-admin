// @vitest-environment jsdom
// Analitik (Dashboard): sub-view di sidebar jendela lewat DashboardSections; bar pill konten hanya bila sidebar tidak tampil.
import { resolveSubView } from '@/components/dashboard/DashboardSections';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LayoutDashboard, PieChart, Store, Globe } from 'lucide-react';
import DashboardSections from '@/components/dashboard/DashboardSections';
import { SECTION_TAB_IDS } from '@/components/desktop/section-tabs';
import { setupKit, click, sec, secLabel, type Kit } from '@/components/tabs/sectionTestKit';

const ITEMS = [
  { id: 'ringkasan', label: 'Ringkasan', Icon: LayoutDashboard },
  { id: 'analitik-bisnis', label: 'Analitik Bisnis', Icon: PieChart },
  { id: 'analitik-mitra', label: 'Analitik Mitra', Icon: Store },
  { id: 'analitik-web', label: 'Analitik Web', Icon: Globe },
];
// Meniru dashboard page.tsx: bar pill disembunyikan bila inSidebar.
function Demo() {
  const [v, setV] = useState('ringkasan');
  return (
    <DashboardSections items={ITEMS} active={v} onSelect={setV}>
      {inSidebar => (
        <div>
          {!inSidebar && <div data-testid="pills">{ITEMS.map(t => <button key={t.id} onClick={() => setV(t.id)}>{t.label}</button>)}</div>}
          <p data-testid="view">{v}</p>
        </div>
      )}
    </DashboardSections>
  );
}
let kit: Kit;
beforeEach(() => { kit = setupKit({}); });
afterEach(() => kit.cleanup());
const L = { label: 'Analitik', tab: 'dashboard' };
const view = () => document.querySelector('[data-testid="view"]')!.textContent;
const pill = (label: string) => [...document.querySelectorAll('[data-testid="pills"] button')].find(b => b.textContent === label);

describe('Analitik: sidebar jendela', () => {
  it('dashboard terdaftar di SECTION_TAB_IDS', () => { expect(SECTION_TAB_IDS.has('dashboard')).toBe(true); });
  it('berisi lima sub-view (di sini empat) dan aktif mengikuti sub-view; bar pill disembunyikan', async () => {
    await kit.show(<Demo />, L);
    expect(document.querySelector('nav[aria-label="Sub-menu Analitik"]')).not.toBeNull();
    expect(secLabel('ringkasan')).toContain('Ringkasan');
    expect(sec('ringkasan').getAttribute('aria-current')).toBeTruthy();
    expect(pill('Ringkasan')).toBeUndefined();
  });
  it('klik mengganti sub-view dan judul toolbar', async () => {
    await kit.show(<Demo />, L);
    await click(sec('analitik-web'));
    expect(view()).toBe('analitik-web');
    expect(sec('analitik-web').getAttribute('aria-current')).toBeTruthy();
    expect(sec('ringkasan').getAttribute('aria-current')).toBeFalsy();
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Analitik / Analitik Web');
  });
  it('Klasik/tanpa chrome: bar pill tampil, tanpa sidebar', async () => {
    await kit.show(<Demo />, { ...L, chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    await click(pill('Analitik Mitra')!);
    expect(view()).toBe('analitik-mitra');
  });
  it('sidebar tersembunyi (600px): bar pill kembali dan berfungsi', async () => {
    await kit.show(<Demo />, { ...L, width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    await click(pill('Analitik Bisnis')!);
    expect(view()).toBe('analitik-bisnis');
  });
  it('ganti sub-view lewat sidebar tidak me-remount isi (state anak dan node DOM tetap)', async () => {
    let mounts = 0;
    function Probe() { const [n] = useState(() => ++mounts); return <span data-testid="probe">{n}</span>; }
    function Host() {
      const [v, setV] = useState('ringkasan');
      return (
        <DashboardSections items={ITEMS} active={v} onSelect={setV}>
          {() => <div><Probe /><p data-testid="view">{v}</p></div>}
        </DashboardSections>
      );
    }
    await kit.show(<Host />, L);
    const node = document.querySelector('[data-testid="probe"]');
    await click(sec('analitik-mitra'));
    await click(sec('analitik-web'));
    expect(view()).toBe('analitik-web');
    expect(mounts).toBe(1);
    expect(document.querySelector('[data-testid="probe"]')).toBe(node);
  });
  it('sub-view aktif yang tidak ada di daftar (izin dicabut): tidak ada item bertanda aktif dan tidak error', async () => {
    function Host() {
      const [v] = useState('analitik-lapak');
      return <DashboardSections items={ITEMS} active={v} onSelect={() => {}}>{() => <p data-testid="view">{v}</p>}</DashboardSections>;
    }
    await kit.show(<Host />, L);
    expect(document.querySelectorAll('[data-sec][aria-current]').length).toBe(0);
    expect(view()).toBe('analitik-lapak');
  });
});

describe('resolveSubView: sub-view yang sudah tidak ada di daftar', () => {
  const items = [{ id: 'ringkasan' }, { id: 'analitik-bisnis' }, { id: 'analitik-web' }];
  it('tetap memakai sub-view aktif bila masih ada di daftar', () => {
    expect(resolveSubView('analitik-bisnis', items, 'ringkasan')).toBe('analitik-bisnis');
  });
  it('analitik-lapak yang izinnya dicabut kembali ke ringkasan', () => {
    expect(resolveSubView('analitik-lapak', items, 'ringkasan')).toBe('ringkasan');
  });
});
