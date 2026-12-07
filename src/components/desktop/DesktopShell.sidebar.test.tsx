// @vitest-environment jsdom
import { createElement, memo, useEffect, type ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard, Receipt } from 'lucide-react';
import DesktopShell, { type DesktopActions } from './DesktopShell';
import { useWindowManager } from './use-window-manager';
import { sidebarCollapsedKey } from '@/lib/sidebar-prefs';
import type { DesktopGroup } from './types';
import { DEFAULT_APPEARANCE } from '@/lib/appearance';

vi.mock('next/image', () => ({ default: () => null }));
const counter = vi.hoisted(() => ({ renders: 0 }));
// Sidebar asli dibungkus penghitung render yang memo dengan aturan yang sama: terhitung hanya bila props benar-benar berubah.
vi.mock('./WindowSidebar', async importOriginal => {
  const mod = await importOriginal<typeof import('./WindowSidebar')>();
  const Real = mod.default as unknown as ComponentType<Record<string, unknown>>;
  const Counted = memo(function Counted(props: Record<string, unknown>) { counter.renders++; return createElement(Real, props); });
  return { ...mod, default: Counted };
});
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Grup dibuat BARU tiap render (seperti AppShell) dengan isi sama.
const makeGroups = (): DesktopGroup[] => [{
  id: 'm1', label: 'Utama', items: [
    { tab: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 },
    { tab: 'orders', label: 'Pesanan', Icon: Receipt, color: '#D4691E', windowed: true, badge: 0 },
  ],
}];

let dispatchRef: ReturnType<typeof useWindowManager>['dispatch'];
function Harness({ tick = 0, username = 'rifal' }: { tick?: number; username?: string }) {
  const { wm, dispatch } = useWindowManager({ enabled: true, skin: 'windows', activeTab: 'dashboard', navNonce: 0 });
  useEffect(() => { dispatchRef = dispatch; });
  const actions: DesktopActions = {
    open: t => dispatch({ type: 'open', tabId: t }), focus: t => dispatch({ type: 'focus', tabId: t }),
    minimize: t => dispatch({ type: 'minimize', tabId: t }), maximize: t => dispatch({ type: 'maximize', tabId: t }),
    close: t => dispatch({ type: 'close', tabId: t }), move: (t, x, y) => dispatch({ type: 'move', tabId: t, x, y }),
    resize: (t, r) => dispatch({ type: 'resize', tabId: t, ...r }), arrange: () => dispatch({ type: 'arrange' }), closeAll: () => dispatch({ type: 'closeAll' }),
  };
  const content: Record<string, ReactNode> = { dashboard: <div data-tick={tick}>dash</div>, orders: <div>ord</div> };
  return (
    <DesktopShell appearance={DEFAULT_APPEARANCE} skin="windows" layout="windows" wm={wm} groups={makeGroups()} content={content} username={username} avatar={null}
      roleLabel="Administrator" storeUrl="https://x" renderBell={() => <button aria-label="Notifikasi">bel</button>} actions={actions}
      onPickMenu={() => {}} onChangeLayout={() => {}} onEditProfile={() => {}} onAbout={() => {}} onLogout={() => {}} />
  );
}

let host: HTMLDivElement; let root: Root;
beforeEach(() => {
  localStorage.clear(); counter.renders = 0;
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  HTMLElement.prototype.getClientRects = function () { return [{}] as unknown as DOMRectList; };
  if (!window.matchMedia) window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });
// Dimaksimalkan: lebar viewport jsdom (1024) cukup untuk sidebar penuh.
const openDash = () => act(() => { dispatchRef({ type: 'open', tabId: 'dashboard' }); dispatchRef({ type: 'maximize', tabId: 'dashboard' }); });
const sbMode = () => document.querySelector<HTMLElement>('.dsk-win')!.dataset.sb;

describe('DesktopShell: kinerja sidebar', () => {
  it('induk dirender ulang dengan groups/actions baru (isi sama) dan jendela digeser: WindowSidebar tidak dirender ulang', () => {
    act(() => root.render(<Harness />)); openDash();
    expect(document.querySelector('.dsk-win nav')).not.toBeNull();
    const base = counter.renders;
    expect(base).toBeGreaterThan(0);
    act(() => root.render(<Harness tick={1} />));
    act(() => root.render(<Harness tick={2} />));
    act(() => dispatchRef({ type: 'move', tabId: 'dashboard', x: 40, y: 40 }));
    act(() => dispatchRef({ type: 'move', tabId: 'dashboard', x: 60, y: 50 }));
    expect(counter.renders).toBe(base);
  });
});

describe('DesktopShell: status lipat sidebar tersimpan per pengguna', () => {
  const toggle = () => document.querySelector<HTMLButtonElement>('.dsk-nav [aria-expanded]');
  it('tombol lipat menyimpan; mount berikutnya langsung terlipat (tanpa kedipan); pengguna lain tidak terpengaruh', () => {
    act(() => root.render(<Harness />)); openDash();
    if (!toggle()) throw new Error(`jendela terlalu sempit untuk tombol lipat (mode ${sbMode()})`);
    expect(sbMode()).toBe('full');
    act(() => toggle()!.click());
    expect(sbMode()).toBe('compact');
    expect(localStorage.getItem(sidebarCollapsedKey('rifal'))).toBe('1');
    expect(localStorage.getItem(sidebarCollapsedKey('lain'))).toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    act(() => root.render(<Harness />)); openDash();
    expect(sbMode()).toBe('compact');                       // sidebar sudah terlipat sejak jendela pertama muncul sudah terlipat
    act(() => root.render(<Harness username="lain" />));
    expect(sbMode()).toBe('full');
    act(() => root.render(<Harness username="rifal" />));
    expect(sbMode()).toBe('compact');
    act(() => toggle()!.click());
    expect(localStorage.getItem(sidebarCollapsedKey('rifal'))).toBe('0');
  });
  it('aman bila localStorage melempar (tetap bisa dilipat dalam sesi)', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blok'); });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blok'); });
    try {
      act(() => root.render(<Harness />)); openDash();
      expect(sbMode()).toBe('full');
      act(() => toggle()!.click());
      expect(sbMode()).toBe('compact');
    } finally { get.mockRestore(); set.mockRestore(); }
  });
});
