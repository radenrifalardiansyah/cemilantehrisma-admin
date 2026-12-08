// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard, Store, Send } from 'lucide-react';
import WindowSidebar from './WindowSidebar';
import type { RegisteredSections } from '@/lib/WindowSectionsContext';
import type { DesktopItem } from './types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ctxItem: DesktopItem = { tab: 'wallets', label: 'Dompet', Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 };
const menuGroups = [{ id: 'k', label: 'Keuangan', items: [ctxItem] }];
const onSelect = vi.fn();
const sections: RegisteredSections = {
  label: 'Filter Dompet', activeId: 'type:bank', onSelect,
  groups: [
    { id: 'all', items: [{ id: 'all', label: 'Semua dompet', Icon: Store, count: 6 }] },
    { id: 'type', label: 'Jenis', items: [
      { id: 'type:bank', label: 'Bank', Icon: Send, count: 3 },
      { id: 'type:ewallet', label: 'E-Wallet', Icon: Send, count: 0 },
      { id: 'type:x', label: 'Piutang', Icon: Send, badge: 2 },
    ] },
  ],
};
let host: HTMLDivElement; let root: Root;
beforeEach(() => { onSelect.mockClear(); host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const render = (s: RegisteredSections | null, mode: 'full' | 'compact' = 'full') => act(() => root.render(
  <WindowSidebar mode={mode} groups={menuGroups} openTabs={new Set()} activeTab="wallets" onPick={() => {}} bodyId="b" sections={s} ctxItem={ctxItem} />,
));
const sec = (id: string) => document.querySelector<HTMLButtonElement>(`[data-sec="${id}"]`)!;

describe('WindowSidebar: isi menu terdaftar vs fallback', () => {
  it('tanpa isi terdaftar: daftar menu (fallback) tetap tampil, termasuk pencarian menu', () => {
    render(null);
    expect(document.querySelector('nav')!.getAttribute('aria-label')).toBe('Menu');
    expect(document.querySelector('[data-menu-tab="wallets"]')).not.toBeNull();
    expect(document.querySelector('input[type="search"]')).not.toBeNull();
  });

  it('activeIds: beberapa item aktif sekaligus (filter gabungan) menggantikan activeId; tanpa activeIds tetap satu aktif', () => {
    render({ ...sections, activeIds: ['all', 'type:x'] });
    expect([...document.querySelectorAll('[data-sec][data-active="true"]')].map(b => b.getAttribute('data-sec'))).toEqual(['all', 'type:x']);
    expect(sec('type:x').getAttribute('aria-current')).toBe('true');
    expect(sec('type:bank').getAttribute('aria-current')).toBeNull();
    render(sections);
    expect([...document.querySelectorAll('[data-sec][data-active="true"]')].map(b => b.getAttribute('data-sec'))).toEqual(['type:bank']);
  });

  it('dengan isi terdaftar: nav berlabel isi, grup berlabel, tanpa daftar menu', () => {
    render(sections);
    const nav = document.querySelector('nav')!;
    expect(nav.getAttribute('aria-label')).toBe('Filter Dompet');
    expect(document.querySelector('[data-menu-tab]')).toBeNull();
    expect([...nav.querySelectorAll('.dsk-sb-h')].map(h => h.textContent)).toEqual(['Jenis']);
    expect(nav.querySelectorAll('[role="group"]')).toHaveLength(2);
  });

  it('item aktif ber-aria-current; jumlah tampil dan dibacakan ("Bank, 3"); badge dibacakan', () => {
    render(sections);
    expect(sec('type:bank').getAttribute('aria-current')).toBe('true');
    expect(sec('all').getAttribute('aria-current')).toBeNull();
    expect(sec('type:bank').getAttribute('aria-label')).toBe('Bank, 3');
    expect(sec('type:bank').querySelector('.dsk-sb-n')!.textContent).toBe('3');
    expect(sec('type:ewallet').dataset.zero).toBe('true');
    expect(sec('type:x').getAttribute('aria-label')).toBe('Piutang, 2 baru');
  });

  it('klik item memanggil onSelect(id)', () => {
    render(sections);
    act(() => sec('type:ewallet').click());
    expect(onSelect).toHaveBeenCalledWith('type:ewallet');
  });

  it('mode ringkas: ikon saja dengan aria-label lengkap, tanpa label/jumlah terlihat', () => {
    render(sections, 'compact');
    expect(sec('type:bank').querySelector('.lbl')).toBeNull();
    expect(sec('type:bank').querySelector('.dsk-sb-n')).toBeNull();
    expect(sec('type:bank').getAttribute('aria-label')).toBe('Bank, 3');
    expect(sec('type:bank').querySelector('svg')).not.toBeNull();
  });
});
