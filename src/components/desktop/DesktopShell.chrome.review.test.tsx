// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard, Receipt } from 'lucide-react';
import DesktopShell, { type DesktopActions } from './DesktopShell';
import { useWindowManager } from './use-window-manager';
import type { DesktopGroup, DesktopItem } from './types';
import { DEFAULT_APPEARANCE } from '@/lib/appearance';
import { SECTIONS_GRACE_MS } from './section-tabs';

vi.mock('next/image', () => ({ default: () => null }));
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const groups: DesktopGroup[] = [{
  id: 'm1', label: 'Utama', items: [
    { tab: 'menus', label: 'Modul', Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 },
    { tab: 'orders', label: 'Pesanan', Icon: Receipt, color: '#D4691E', windowed: true, badge: 0 },
  ],
}];

function Harness({ onPick, nonce = 0 }: { onPick: (i: DesktopItem) => void; nonce?: number }) {
  const { wm, dispatch } = useWindowManager({ enabled: true, skin: 'windows', activeTab: 'menus', navNonce: nonce });
  const actions: DesktopActions = {
    open: t => dispatch({ type: 'open', tabId: t }), focus: t => dispatch({ type: 'focus', tabId: t }),
    minimize: t => dispatch({ type: 'minimize', tabId: t }), maximize: t => dispatch({ type: 'maximize', tabId: t }),
    close: t => dispatch({ type: 'close', tabId: t }), move: (t, x, y) => dispatch({ type: 'move', tabId: t, x, y }),
    resize: (t, r) => dispatch({ type: 'resize', tabId: t, ...r }), arrange: () => dispatch({ type: 'arrange' }), closeAll: () => dispatch({ type: 'closeAll' }),
  };
  const content: Record<string, ReactNode> = { menus: <div>mod</div>, orders: <div>ord</div> };
  return (
    <DesktopShell appearance={DEFAULT_APPEARANCE} skin="windows" layout="windows" wm={wm} groups={groups} content={content} username="rifal" avatar={null}
      roleLabel="Administrator" storeUrl="https://x" renderBell={() => <button aria-label="Notifikasi">bel</button>} actions={actions}
      onPickMenu={onPick} onChangeLayout={() => {}} onEditProfile={() => {}} onAbout={() => {}} onLogout={() => {}} />
  );
}

let host: HTMLDivElement; let root: Root;
beforeEach(() => {
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  HTMLElement.prototype.getClientRects = function () { return [{}] as unknown as DOMRectList; };
  if (!window.matchMedia) window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
});
afterEach(() => { vi.useRealTimers(); act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });

describe('DesktopShell: sidebar jendela memakai onPickMenu terbaru', () => {
  it('setelah prop onPickMenu berganti, klik sidebar memanggil handler yang baru (bukan yang lama)', () => {
    vi.useFakeTimers();
    const lama = vi.fn(); const baru = vi.fn();
    act(() => root.render(<Harness onPick={lama} />));
    act(() => root.render(<Harness onPick={lama} nonce={1} />));
    act(() => root.render(<Harness onPick={baru} nonce={1} />));
    // Konten contoh ('menus' di sini = <div> biasa) tidak mendaftar sidebar: setelah masa tunggu sidebar jatuh ke daftar menu.
    act(() => { vi.advanceTimersByTime(SECTIONS_GRACE_MS + 10); });
    act(() => { document.querySelector<HTMLElement>('.dsk-win nav [data-menu-tab="orders"]')!.click(); });
    expect(baru).toHaveBeenCalledTimes(1);
    expect(lama).not.toHaveBeenCalled();
  });
});
