// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard, Receipt } from 'lucide-react';
import DesktopShell, { type DesktopActions } from './DesktopShell';
import { useWindowManager } from './use-window-manager';
import type { DesktopGroup } from './types';
import { DEFAULT_APPEARANCE, type ToolbarStyleId } from '@/lib/appearance';
import { focusedTabId, type DesktopSkin } from './window-reducer';

vi.mock('next/image', () => ({ default: () => null }));
// Tab di tes ini tidak mendaftarkan isi menu: nonaktifkan kerangka "menunggu pendaftaran" agar daftar menu langsung tampil.
vi.mock('./section-tabs', () => ({ SECTION_TAB_IDS: new Set<string>(), SECTION_TABS_NEED_MENU: new Set<string>(), SECTIONS_GRACE_MS: 2500 }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const groups: DesktopGroup[] = [{
  id: 'm1', label: 'Utama', items: [
    { tab: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 },
    { tab: 'orders', label: 'Pesanan', Icon: Receipt, color: '#D4691E', windowed: true, badge: 3 },
  ],
}];
const picked: string[] = [];
const focusedNow = () => document.getElementById('probe')!.dataset.focused || null;

function Harness({ skin, toolbarStyle, nonce = 0 }: { skin: DesktopSkin; toolbarStyle: ToolbarStyleId; nonce?: number }) {
  const { wm, dispatch } = useWindowManager({ enabled: true, skin, activeTab: 'dashboard', navNonce: nonce });
  const actions: DesktopActions = {
    open: t => dispatch({ type: 'open', tabId: t }), focus: t => dispatch({ type: 'focus', tabId: t }),
    minimize: t => dispatch({ type: 'minimize', tabId: t }), maximize: t => dispatch({ type: 'maximize', tabId: t }),
    close: t => dispatch({ type: 'close', tabId: t }), move: (t, x, y) => dispatch({ type: 'move', tabId: t, x, y }),
    resize: (t, r) => dispatch({ type: 'resize', tabId: t, ...r }), arrange: () => dispatch({ type: 'arrange' }), closeAll: () => dispatch({ type: 'closeAll' }),
  };
  const content: Record<string, ReactNode> = { dashboard: <div>dash</div>, orders: <div>ord</div> };
  return (
    <>
      <div id="probe" data-focused={focusedTabId(wm) ?? ''} />
      <DesktopShell appearance={{ ...DEFAULT_APPEARANCE, toolbarStyle }} skin={skin} layout={skin} wm={wm} groups={groups} content={content} username="rifal" avatar={null}
        roleLabel="Administrator" storeUrl="https://x" renderBell={() => <button aria-label="Notifikasi">bel</button>} actions={actions}
        onPickMenu={i => { picked.push(i.tab); actions.open(i.tab); }} onChangeLayout={() => {}} onEditProfile={() => {}} onAbout={() => {}} onLogout={() => {}} />
    </>
  );
}

let host: HTMLDivElement; let root: Root;
beforeEach(() => {
  picked.length = 0;
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  HTMLElement.prototype.getClientRects = function () { return [{}] as unknown as DOMRectList; };
  if (!window.matchMedia) window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });
const mount = (skin: DesktopSkin, style: ToolbarStyleId) => {
  act(() => root.render(<Harness skin={skin} toolbarStyle={style} />));
  act(() => root.render(<Harness skin={skin} toolbarStyle={style} nonce={1} />));
};
const q = (sel: string) => document.querySelector<HTMLElement>(sel);
const click = (el: Element | null) => act(() => { (el as HTMLElement).click(); });

describe('DesktopShell: bingkai jendela bergaya Finder/Explorer', () => {
  it.each([['mac', 'skin'], ['windows', 'skin'], ['mac', 'explorer'], ['windows', 'finder']] as const)('skin %s + gaya %s: jendela berbingkai sidebar', (skin, style) => {
    mount(skin, style);
    expect(q('.dsk-win')!.dataset.chrome).toBe('sidebar');
    expect(q('.dsk-win nav[aria-label="Menu"]')).not.toBeNull();
    expect(q('.dsk-win .dsk-status')!.textContent).toBe('Dashboard · 1 jendela terbuka');
  });

  it('gaya klasik: bingkai lama tanpa sidebar di kedua skin', () => {
    for (const skin of ['mac', 'windows'] as const) {
      mount(skin, 'klasik');
      expect(q('.dsk-win')!.dataset.chrome).toBe('classic');
      expect(q('.dsk-win nav')).toBeNull();
      act(() => root.unmount()); root = createRoot(host);
    }
  });

  it('klik item sidebar membuka menu itu lewat onPickMenu (satu jendela per tab), dan mundur kembali ke menu sebelumnya', () => {
    mount('windows', 'skin');
    click(q('.dsk-win nav [data-menu-tab="orders"]'));
    expect(picked).toEqual(['orders']);
    expect(focusedNow()).toBe('orders');
    click(q('.dsk-win nav [data-menu-tab="orders"]'));
    expect(document.querySelectorAll('.dsk-win')).toHaveLength(2);
    const winOrders = q('.dsk-win[aria-label="Pesanan"]')!;
    expect(winOrders.querySelector('nav [aria-current="page"]')!.getAttribute('data-menu-tab')).toBe('orders');
    expect(winOrders.querySelector('nav [data-menu-tab="dashboard"]')!.getAttribute('data-open')).toBe('true');
    click(winOrders.querySelector('.dsk-nav [aria-label="Mundur"]'));
    expect(focusedNow()).toBe('dashboard');
    click(q('.dsk-win[aria-label="Dashboard"] .dsk-nav [aria-label="Maju"]'));
    expect(focusedNow()).toBe('orders');
  });
});
